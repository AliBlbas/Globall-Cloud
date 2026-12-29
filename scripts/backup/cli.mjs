#!/usr/bin/env node
// Globall Cloud backup system: Supabase database + Storage -> Cloudflare R2.
//
//   preflight        check settings and tools before a run
//   db-upload        encrypt, upload and re-check one database dump set
//   storage-backup   copy every Storage file (incremental, content-addressed)
//   verify           re-download and prove a backup set is intact
//   fetch-db         download + decrypt a database set for a restore
//   restore-db       load a fetched set into a NON-production database
//   check-restore    compare a restored database with the backup's manifest
//   restore-storage  put missing Storage files back from a backup
//   record           append a run record to the history in R2
//   history          print recent runs
//   alert            open / close the GitHub issue that reports failures
//
// docs/BACKUP-RUNBOOK.md explains each step in plain words.

import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { appendFile, chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createS3Client } from './s3.mjs'
import { dbdevMeta, supplyLegacyDbdev } from './dbdev.mjs'
import { createStorageClient } from './storage.mjs'
import {
  BACKUP_KEYS, PRODUCTION_REF, validateProductionSetting,
  DB_FILES, DEFAULT_BUCKET, MANAGED_SCHEMAS, QUIET_OUTBOUND_SQL, REVIEW_TABLES, WORK_EVENTS, assertRestoreTarget, createGpg, CRON_JOB_LINE,
  formatBytes, isStamp, keys, mapLimit, planDataRestore, projectRefFromUrl, qualified, requireEnv, rowCounts,
  sample, sanitizePsqlOutput, sha256Hex, shrinkingTables, stampOf,
} from './lib.mjs'

const env = process.env

function parseArgs(argv) {
  const out = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) { out._.push(a); continue }
    const [k, v] = a.slice(2).split('=', 2)
    if (v !== undefined) out[k] = v
    else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) out[k] = argv[++i]
    else out[k] = true
  }
  return out
}

const log = (...parts) => console.log(...parts)

async function output(name, value) {
  if (env.GITHUB_OUTPUT) await appendFile(env.GITHUB_OUTPUT, `${name}=${value}\n`)
}

async function summary(markdown) {
  if (env.GITHUB_STEP_SUMMARY) await appendFile(env.GITHUB_STEP_SUMMARY, `${markdown}\n`)
}

function r2() {
  requireEnv(env, ['R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'])
  const endpoint = env.R2_ENDPOINT || (env.R2_ACCOUNT_ID ? `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com` : '')
  if (!endpoint) requireEnv(env, ['R2_ACCOUNT_ID'])
  return createS3Client({ endpoint, bucket: env.R2_BUCKET || DEFAULT_BUCKET, accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY })
}

function gpg() {
  requireEnv(env, ['BACKUP_PASSPHRASE'])
  return createGpg(env.BACKUP_PASSPHRASE)
}

function projectRef() {
  return env.SUPABASE_PROJECT_REF || projectRefFromUrl(env.SUPABASE_URL) || 'unknown'
}

function runInfo() {
  const server = env.GITHUB_SERVER_URL || 'https://github.com'
  return {
    git_sha: env.GITHUB_SHA || null,
    run_id: env.GITHUB_RUN_ID || null,
    run_url: env.GITHUB_RUN_ID && env.GITHUB_REPOSITORY ? `${server}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}` : null,
  }
}

async function latestKey(s3, prefix, suffix) {
  const items = (await s3.list(prefix)).map((i) => i.key).filter((k) => k.endsWith(suffix)).sort()
  return items.at(-1) || null
}

async function resolveDbSet(s3, value) {
  if (isStamp(value)) return value
  if (value && value !== 'latest') throw new Error(`--set must be a stamp like 20261214T012345Z or "latest"`)
  const key = await latestKey(s3, 'db/', '/manifest.json')
  if (!key) throw new Error('no database backup found in R2')
  return key.split('/')[4]
}

// The file list contains private object paths and names. Version 2 is encrypted
// as one OpenPGP object. Keep version 1 readable for disaster recovery, never
// downgrade to a plaintext manifest when the encrypted one is corrupt.
async function storageSets(s3) {
  const dates = new Set()
  for (const {key} of await s3.list('storage/manifests/')) {
    const stamp = key.split('/').at(-1).replace(/\.json(?:\.gpg)?$/, '')
    if (isStamp(stamp) && (key === keys.storageManifest(stamp) || key === keys.legacyStorageManifest(stamp))) dates.add(stamp)
  }
  return [...dates].sort()
}

async function resolveStorageSet(s3, value) {
  if (isStamp(value)) return value
  if (value && value !== 'latest') throw new Error('--storage-set must be a stamp or "latest"')
  const stamp = (await storageSets(s3)).at(-1)
  if (!stamp) throw new Error('no Storage backup found in R2')
  return stamp
}

function validStorageManifest(m, stamp, version) {
  if (m?.kind !== 'globall-storage-backup' || m.version !== version || m.set !== stamp ||
      !Array.isArray(m.objects) || !Array.isArray(m.buckets) ||
      m.totals?.objects !== m.objects.length || m.totals.buckets !== m.buckets.length) return false
  const segment = part => typeof part === 'string' && !!part && !['.','..'].includes(part) && !/[/\0\r\n]/.test(part)
  const buckets = new Set(m.buckets.map(b=>b?.id))
  if (buckets.size !== m.buckets.length || ![...buckets].every(segment)) return false
  const paths = new Set()
  let bytes = 0
  for (const item of m.objects) {
    if (!buckets.has(item?.bucket) || typeof item.path !== 'string' || !item.path.split('/').every(segment) ||
        typeof item.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(item.sha256) || item.blob !== keys.blob(item.sha256) ||
        !Number.isSafeInteger(item.bytes) || item.bytes < 0) return false
    const key = item.bucket+'/'+item.path
    if (paths.has(key)) return false
    paths.add(key)
    bytes += item.bytes
  }
  return bytes === m.totals.bytes
}

async function readStorageManifest(s3, crypt, stamp) {
  const encrypted = await s3.get(keys.storageManifest(stamp))
  const legacy = encrypted === null ? await s3.get(keys.legacyStorageManifest(stamp)) : null
  if (!encrypted && !legacy) throw new Error(`missing Storage manifest ${stamp}`)
  try {
    const plain = encrypted ? await crypt.decrypt(encrypted) : legacy
    const manifest = JSON.parse(plain.toString('utf8'))
    if (validStorageManifest(manifest, stamp, encrypted ? 2 : 1)) return manifest
  } catch { /* Never echo gpg output or a JSON parse error containing private names. */ }
  throw new Error(`Storage manifest ${stamp} failed validation or decryption`)
}

async function saveStorageManifest(s3, crypt, manifest) {
  const stamp = manifest.set
  if (!validStorageManifest(manifest, stamp, 2)) throw new Error('Invalid Storage listing. No manifest saved.')
  const key = keys.storageManifest(stamp)
  const plain = Buffer.from(JSON.stringify(manifest))
  const encrypted = await crypt.encrypt(plain)
  const put = await s3.put(key, encrypted, { contentType: 'application/pgp-encrypted', ifNoneMatch: true })
  if (!put.created) throw new Error(`Storage manifest ${stamp} already exists`)
  // Check the exact bytes and the passphrase before announcing this set.
  const back = await s3.get(key)
  const check = back && back.equals(encrypted) && await crypt.decrypt(back).catch(() => null)
  if (!check || !check.equals(plain)) throw new Error(`Storage manifest ${stamp} failed its read-back check`)
}

async function getJson(s3, key) {
  const body = await s3.get(key)
  if (!body) throw new Error(`missing backup object ${key}`)
  return JSON.parse(body.toString('utf8'))
}

function run(cmd, argv, { input, env: extraEnv } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, argv, { env: { ...env, ...extraEnv }, stdio: ['pipe', 'pipe', 'pipe'] })
    const out = []
    const err = []
    child.stdout.on('data', (d) => out.push(d))
    child.stderr.on('data', (d) => err.push(d))
    child.on('error', reject)
    child.on('close', (code) => resolve({ code, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') }))
    child.stdin.on('error', () => {})
    child.stdin.end(input)
  })
}

function psql(dbUrl, argv, opts) {
  return run('psql', ['-X', '--no-psqlrc', `--dbname=${dbUrl}`, ...argv], { ...opts, env: { PGCONNECT_TIMEOUT: '20', ...(opts?.env || {}) } })
}

// ------------------------------------------------------------------ preflight

const NEEDS = {
  backup: BACKUP_KEYS,
  drill: ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'BACKUP_PASSPHRASE'],
}

// The role a legacy Supabase key (a JWT) was made for, or null for any other
// kind of key. Only the payload is read; the signature does not matter here.
function jwtRole(token) {
  const payload = token.split('.')[1]
  if (!payload) return null
  try { return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')).role || null } catch { return null }
}

async function preflight(args) {
  const mode = args.for || 'backup'
  const need = NEEDS[mode]
  if (!need) throw new Error(`unknown --for ${mode}`)
  const missing = need.filter((n) => !env[n] || !String(env[n]).trim())
  const problems = []
  if (env.BACKUP_PASSPHRASE && env.BACKUP_PASSPHRASE.length < 16) problems.push('BACKUP_PASSPHRASE is shorter than 16 characters')
  // Copy-paste slips that would otherwise fail later with a less clear error.
  // The messages name the secret but never repeat its value.
  for (const name of need) {
    if (name !== 'BACKUP_PASSPHRASE' && env[name] && /\s/.test(env[name])) problems.push(`${name} contains a space or a line break; paste the value again without it`)
  }
  if (!env.R2_ENDPOINT && env.R2_ACCOUNT_ID && !/^[0-9a-f]{32}$/.test(env.R2_ACCOUNT_ID.trim())) {
    problems.push('R2_ACCOUNT_ID must be only the 32-character account ID: the part before .r2.cloudflarestorage.com, without https://')
  }
  if (mode === 'backup' && env.SUPABASE_SERVICE_ROLE_KEY) {
    const key = env.SUPABASE_SERVICE_ROLE_KEY.trim()
    if (key.startsWith('sb_publishable_') || jwtRole(key) === 'anon') problems.push('SUPABASE_SERVICE_ROLE_KEY is a public (publishable/anon) key; use a secret key (sb_secret_…)')
  }
  if (mode === 'backup' && env.SUPABASE_DB_URL) {
    try {
      const url = new URL(env.SUPABASE_DB_URL)
      if (!/^postgres(ql)?:$/.test(url.protocol)) problems.push('SUPABASE_DB_URL must start with postgresql://')
      if (/\[YOUR-PASSWORD\]/i.test(env.SUPABASE_DB_URL)) problems.push('SUPABASE_DB_URL still contains [YOUR-PASSWORD]')
      if (!url.password) problems.push('SUPABASE_DB_URL has no password')
      if (/^db\.[a-z0-9]+\.supabase\.co$/i.test(url.hostname)) problems.push('SUPABASE_DB_URL is the direct connection, which GitHub runners cannot reach (IPv6 only); use the Session pooler address (…pooler.supabase.com, port 5432)')
      if (/\.pooler\.supabase\.com$/i.test(url.hostname) && url.port === '6543') problems.push('SUPABASE_DB_URL is the Transaction pooler (port 6543); use the Session pooler (port 5432)')
    } catch { problems.push('SUPABASE_DB_URL is not a valid connection string') }
  }
  if (projectRef() === PRODUCTION_REF) {
    for (const name of need) {
      if (!env[name]) continue
      const problem = validateProductionSetting(name, env[name])
      if (problem) problems.push(`${name} · ${problem}`)
    }
    if (mode === 'backup' && projectRefFromUrl(env.SUPABASE_URL) !== PRODUCTION_REF) problems.push('SUPABASE_URL must match this project')
    if (env.R2_ENDPOINT || (env.R2_BUCKET && env.R2_BUCKET !== DEFAULT_BUCKET)) problems.push('Check the production R2 endpoint and bucket')
  } else if (/[\r\n\0]/.test(env.BACKUP_PASSPHRASE || '')) {
    problems.push('BACKUP_PASSPHRASE must use a single line')
  }
  const gpgCheck = await run('gpg', ['--version']).catch(() => ({ code: 1 }))
  if (gpgCheck.code !== 0) problems.push('gpg is not installed')
  if (missing.length || problems.length) {
    const lines = [
      '### ⚠️ Backup settings are incomplete · ڕێکخستنی باکئەپ تەواو نییە',
      '',
      ...missing.map((n) => `- Missing GitHub secret · نهێنی نییە: \`${n}\``),
      ...problems.map((p) => `- ${p}`),
      '',
      'See docs/BACKUP-RUNBOOK.md, section "Setup".',
    ]
    await summary(lines.join('\n'))
    console.error(lines.join('\n'))
    process.exitCode = 1
    return
  }
  log(`preflight ok for ${mode}`)
}

// ------------------------------------------------------------------ database

// Tables that empty themselves by design (sessions, queues, delivery logs).
// A sharp drop there is normal, so it does not raise a data-shrink warning.
const VOLATILE = /^(auth\.(sessions|refresh_tokens|flow_state|one_time_tokens|mfa_challenges|mfa_amr_claims|audit_log_entries)|cron\.job_run_details|net\..+|supabase_functions\.hooks|public\.(customer_activation_links|payment_sessions))$|_(outbox|inbox|rate_limits?)$/

async function dbUpload(args) {
  const stamp = args.stamp
  const dir = args.dir
  if (!isStamp(stamp)) throw new Error('--stamp is required (format 20261214T012345Z)')
  if (!dir) throw new Error('--dir is required')
  const s3 = r2()
  const crypt = gpg()
  try {
    const plain = {}
    for (const name of DB_FILES) {
      const path = join(dir, name)
      if (!existsSync(path)) throw new Error(`dump file ${name} is missing`)
      plain[name] = await readFile(path)
    }
    const dataText = plain['data.sql'].toString('utf8')
    const schemaText = plain['schema.sql'].toString('utf8')
    const counts = rowCounts(dataText)
    if (!Object.keys(counts).length) throw new Error('data.sql has no COPY blocks; the dump is empty or broken')
    if (!/CREATE TABLE/.test(schemaText)) throw new Error('schema.sql has no CREATE TABLE; the dump is empty or broken')
    const extrasText = plain['extras.sql'].toString('utf8')
    const managed = {
      dbdev: dbdevMeta(schemaText),
      policies: (extrasText.match(/^CREATE POLICY /gm) || []).length,
      triggers: (extrasText.match(/^CREATE (?:CONSTRAINT )?TRIGGER /gm) || []).length,
      cron_jobs: (extrasText.match(CRON_JOB_LINE) || []).length,
    }

    const prevKey = await latestKey(s3, 'db/', '/manifest.json')
    const previous = prevKey ? await getJson(s3, prevKey).catch(() => null) : null

    const files = []
    for (const name of DB_FILES) {
      const encrypted = await crypt.encrypt(plain[name])
      const key = keys.dbFile(stamp, `${name}.gpg`)
      const put = await s3.put(key, encrypted, { contentType: 'application/pgp-encrypted', ifNoneMatch: true })
      if (!put.created) throw new Error(`backup set ${stamp} already exists in R2 (${name})`)
      const back = await s3.get(key)
      if (!back || sha256Hex(back) !== sha256Hex(encrypted)) throw new Error(`re-download of ${name} does not match what was uploaded`)
      files.push({ name, object: key, plain_sha256: sha256Hex(plain[name]), plain_bytes: plain[name].length, stored_sha256: sha256Hex(encrypted), stored_bytes: encrypted.length })
      log(`uploaded ${name}: ${formatBytes(plain[name].length)} -> ${formatBytes(encrypted.length)} encrypted, re-checked`)
    }
    const sums = files.map((f) => `${f.stored_sha256}  ${f.name}.gpg`).join('\n') + '\n'
    await s3.put(keys.dbFile(stamp, 'SHA256SUMS'), Buffer.from(sums), { contentType: 'text/plain', ifNoneMatch: true })
    const manifest = {
      kind: 'globall-db-backup',
      version: 1,
      set: stamp,
      created_at: new Date().toISOString(),
      project_ref: projectRef(),
      source: runInfo(),
      tools: { supabase_cli: env.SUPABASE_CLI_VERSION || null, pg_server: args['pg-version'] || null },
      encryption: { tool: 'gpg', format: 'OpenPGP symmetric', cipher: 'AES256' },
      files,
      row_counts: counts,
      managed,
      previous_set: previous?.set || null,
    }
    // The manifest goes last: its presence marks a complete set.
    await s3.put(keys.dbFile(stamp, 'manifest.json'), Buffer.from(JSON.stringify(manifest, null, 1)), { contentType: 'application/json', ifNoneMatch: true })

    const shrinking = shrinkingTables(previous?.row_counts, counts).filter((t) => !VOLATILE.test(t.table))
    if (args['anomaly-out']) await writeFile(args['anomaly-out'], JSON.stringify({ set: stamp, previous: previous?.set || null, tables: shrinking }))
    const totalRows = Object.values(counts).reduce((a, b) => a + b, 0)
    await output('db_set', stamp)
    await output('db_anomaly', shrinking.length ? 'true' : 'false')
    // Table names and percentages only: the report job turns this into a warning issue.
    if (shrinking.length) await output('anomaly_json', JSON.stringify({ set: stamp, previous: previous?.set || null, tables: shrinking }))
    await summary([
      `### ✅ Database backup ${stamp}`,
      `- Tables: ${Object.keys(counts).length} · Files: ${files.length} (encrypted, re-downloaded and checked)`,
      `- Size: ${formatBytes(files.reduce((a, f) => a + f.plain_bytes, 0))} → ${formatBytes(files.reduce((a, f) => a + f.stored_bytes, 0))} in R2`,
      `- Storage rules kept: ${managed.policies} policies, ${managed.triggers} triggers on auth/storage · scheduled jobs (pg_cron): ${managed.cron_jobs}`,
      shrinking.length ? `- ⚠️ ${shrinking.length} table(s) shrank sharply since the last backup (see the anomaly issue)` : '- No table shrank sharply since the last backup',
    ].join('\n'))
    log(`database set ${stamp}: ${Object.keys(counts).length} tables, ${totalRows > 0 ? 'rows present' : 'no rows'}`)
  } finally {
    crypt.close()
  }
}

// ------------------------------------------------------------------ storage

// One listing of storage/blobs/ tells which encrypted files R2 holds and
// their sizes, without a request per file.
async function blobIndex(s3) {
  return new Map((await s3.list('storage/blobs/')).map((i) => [i.key, i.size]))
}

function blobOk(index, entry) {
  const size = index.get(entry.blob)
  return size !== undefined && (!entry.stored_bytes || size === entry.stored_bytes)
}

async function storageBackup(args) {
  const stamp = args.stamp
  if (!isStamp(stamp)) throw new Error('--stamp is required')
  requireEnv(env, ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'])
  const s3 = r2()
  const crypt = gpg()
  const storage = createStorageClient({ url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_ROLE_KEY })
  try {
    const buckets = await storage.listBuckets()
    const sets = await storageSets(s3)
    if (sets.includes(stamp)) throw new Error(`Storage manifest ${stamp} already exists`)
    const last = sets.at(-1)
    // A damaged index should not block tomorrow's backup. Rebuild it from
    // Storage and check every reused ciphertext when there is no trusted index.
    let previous = null
    if (last) {
      try { previous = await readStorageManifest(s3, crypt, last) }
      catch { log('Previous Storage index unavailable. Rechecking all files from the source.') }
    }
    if (previous && previous.project_ref !== projectRef()) throw new Error('Previous Storage backup belongs to another project')
    const prevIndex = new Map((previous?.version === 2 ? previous.objects : []).map((o) => [`${o.bucket}\n${o.path}`, o]))
    const stored = await blobIndex(s3)

    const listed = []
    for (const bucket of buckets) {
      for (const f of await storage.listAll(bucket.id)) listed.push({ bucket: bucket.id, ...f })
    }
    log(`Storage: ${buckets.length} bucket(s), ${listed.length} file(s) listed`)

    let reused = 0
    let uploaded = 0
    let uploadedBytes = 0
    const inFlight = new Map()
    const objects = await mapLimit(listed, Number(args.concurrency || 6), async (o, index) => {
      const prev = prevIndex.get(`${o.bucket}\n${o.path}`)
      if (prev && prev.etag && prev.etag === o.etag && prev.bytes === o.size && prev.updated_at === o.updated_at && blobOk(stored, prev)) {
        reused++
        return { ...prev, content_type: o.content_type, cache_control: o.cache_control }
      }
      const data = await storage.download(o.bucket, o.path)
      if (o.size !== null && data.length !== o.size) throw new Error(`bucket ${o.bucket} file #${index + 1}: downloaded ${data.length} bytes, Storage says ${o.size}`)
      const sha = sha256Hex(data)
      const blob = keys.blob(sha)
      const known = inFlight.get(blob)
      if (!known) {
        const checked = (async () => {
          let created = false
          if (!stored.has(blob)) {
            const encrypted = await crypt.encrypt(data)
            const put = await s3.put(blob, encrypted, { contentType: 'application/pgp-encrypted', ifNoneMatch: true, metadata: { 'plain-sha256': sha } })
            created = put.created
          }
          // A matching key alone does not prove the blob can be restored
          // with this passphrase, including on the first encrypted index.
          const back = await s3.get(blob)
          if (!back) throw new Error('A Storage file could not be read back from R2')
          const check = await crypt.decrypt(back).catch(() => null)
          if (!check || sha256Hex(check) !== sha) throw new Error('A Storage file failed its read-back check in R2')
          if (created) { uploaded++; uploadedBytes += data.length } else reused++
          return back.length
        })()
        inFlight.set(blob, checked)
      } else reused++
      const storedBytes = await inFlight.get(blob)
      return { bucket: o.bucket, path: o.path, bytes: data.length, sha256: sha, content_type: o.content_type, cache_control: o.cache_control, etag: o.etag, updated_at: o.updated_at, blob, stored_bytes: storedBytes }
    })

    const totals = { buckets: buckets.length, objects: objects.length, bytes: objects.reduce((a, o) => a + o.bytes, 0), uploaded, uploaded_bytes: uploadedBytes, reused }
    const manifest = { kind: 'globall-storage-backup', version: 2, set: stamp, created_at: new Date().toISOString(), project_ref: projectRef(), source: runInfo(), buckets, objects, totals, previous_set: previous?.set || null }
    await saveStorageManifest(s3, crypt, manifest)
    await output('storage_set', stamp)
    await summary([
      `### ✅ Storage backup ${stamp}`,
      `- Buckets: ${totals.buckets} · Files: ${totals.objects} · Size: ${formatBytes(totals.bytes)}`,
      `- New or changed files uploaded: ${uploaded} (${formatBytes(uploadedBytes)}) · Unchanged files already safe in R2: ${reused}`,
    ].join('\n'))
    log(`storage set ${stamp}: ${totals.objects} files in ${totals.buckets} buckets; ${uploaded} uploaded, ${reused} unchanged`)
  } finally {
    crypt.close()
  }
}

// ------------------------------------------------------------------ verify / fetch

async function loadDbSet(s3, crypt, stamp, { writeTo } = {}) {
  const manifest = await getJson(s3, keys.dbFile(stamp, 'manifest.json'))
  const sumsBody = await s3.get(keys.dbFile(stamp, 'SHA256SUMS'))
  if (!sumsBody) throw new Error(`SHA256SUMS missing for set ${stamp}`)
  const sums = new Map(sumsBody.toString('utf8').trim().split('\n').map((l) => { const [h, n] = l.split(/\s+/); return [n, h] }))
  if (writeTo) { await mkdir(writeTo, { recursive: true, mode: 0o700 }); await chmod(writeTo, 0o700) }
  for (const f of manifest.files) {
    const enc = await s3.get(f.object)
    if (!enc) throw new Error(`${f.name}: object missing from R2`)
    const storedSha = sha256Hex(enc)
    if (storedSha !== f.stored_sha256 || storedSha !== sums.get(`${f.name}.gpg`)) throw new Error(`${f.name}: encrypted file does not match its checksum`)
    const plain = await crypt.decrypt(enc)
    if (sha256Hex(plain) !== f.plain_sha256) throw new Error(`${f.name}: decrypted file does not match its checksum`)
    if (f.name === 'data.sql') {
      const counts = rowCounts(plain.toString('utf8'))
      const a = JSON.stringify(Object.entries(counts).sort())
      const b = JSON.stringify(Object.entries(manifest.row_counts).sort())
      if (a !== b) throw new Error('data.sql row counts differ from the manifest')
    }
    if (writeTo) await writeFile(join(writeTo, f.name), plain, { mode: 0o600 })
  }
  if (writeTo) await writeFile(join(writeTo, 'manifest.json'), JSON.stringify(manifest, null, 1), { mode: 0o600 })
  return manifest
}

async function verify(args) {
  const s3 = r2()
  const crypt = gpg()
  const lines = []
  try {
    if (args['db-set'] && args['db-set'] !== 'none') {
      const stamp = await resolveDbSet(s3, args['db-set'])
      const manifest = await loadDbSet(s3, crypt, stamp)
      lines.push(`- Database set ${stamp}: ${manifest.files.length} files decrypted, all checksums and row counts match`)
      log(`verified database set ${stamp}`)
    }
    if (args['storage-set'] && args['storage-set'] !== 'none') {
      const stamp = await resolveStorageSet(s3, args['storage-set'])
      const manifest = await readStorageManifest(s3, crypt, stamp)
      const unique = [...new Map(manifest.objects.map((o) => [o.blob, o])).values()]
      const stored = await blobIndex(s3)
      const missing = unique.filter((o) => !blobOk(stored, o))
      if (missing.length) throw new Error(`${missing.length} backed-up file(s) are missing or the wrong size in R2 (buckets: ${[...new Set(missing.map((o) => o.bucket))].join(', ')})`)
      const mode = String(args.blobs || 'sample:25')
      const chosen = mode === 'all' ? unique : mode === 'none' ? [] : sample(unique, Number(mode.split(':')[1] || 25))
      await mapLimit(chosen, 4, async (o) => {
        const enc = await s3.get(o.blob)
        const plain = enc && await crypt.decrypt(enc).catch(() => null)
        if (!plain || sha256Hex(plain) !== o.sha256) throw new Error(`a backed-up file from bucket ${o.bucket} failed decryption or its checksum`)
      })
      lines.push(`- Storage set ${stamp}: ${unique.length} files present in R2; ${chosen.length} downloaded, decrypted and checksum-matched`)
      log(`verified storage set ${stamp}: ${unique.length} present, ${chosen.length} fully checked`)
    }
    await summary(['### ✅ Integrity check · پشکنینی سەلامەتی', ...lines].join('\n'))
  } finally {
    crypt.close()
  }
}

async function fetchDb(args) {
  if (!args.out) throw new Error('--out is required')
  const s3 = r2()
  const crypt = gpg()
  try {
    const stamp = await resolveDbSet(s3, args.set || 'latest')
    await loadDbSet(s3, crypt, stamp, { writeTo: args.out })
    await output('db_set', stamp)
    log(`fetched and verified database set ${stamp}`)
  } finally {
    crypt.close()
  }
}

// ------------------------------------------------------------------ restore

async function targetManagedColumns(dbUrl) {
  const schemas = [...MANAGED_SCHEMAS].map((s) => `'${s}'`).join(',')
  const q = `select table_schema || '.' || table_name, column_name from information_schema.columns where table_schema in (${schemas})`
  const res = await psql(dbUrl, ['-At', '-F', '\t', '-v', 'ON_ERROR_STOP=1', '-c', q])
  if (res.code !== 0) throw new Error(`could not read the target database: ${sanitizePsqlOutput(res.stderr)}`)
  const map = new Map()
  for (const line of res.stdout.split('\n')) {
    if (!line) continue
    const [table, column] = line.split('\t')
    if (!map.has(table)) map.set(table, new Set())
    map.get(table).add(column)
  }
  return map
}

const reviewCheck = fileURLToPath(new URL('./restored-access.sql', import.meta.url))

async function restoreDb(args) {
  const dir = args.dir
  const dbUrl = args['db-url'] || env.RESTORE_DB_URL
  if (!dir || !dbUrl) throw new Error('--dir and --db-url are required')
  const target = assertRestoreTarget(dbUrl, { confirmHost: args['confirm-host'] })
  let schemaPath = join(dir, 'schema.sql')
  const schema = await readFile(schemaPath, 'utf8')
  let dbdev = dbdevMeta(schema)
  if (args['dbdev-from'] || args['dbdev-version']) {
    const donorDir = args['dbdev-from'], version = args['dbdev-version']
    if (typeof donorDir !== 'string' || typeof version !== 'string' || dbdev) {
      throw new Error('For an older set, provide both --dbdev-from DIR and --dbdev-version X.Y.Z')
    }
    const donor = await readFile(join(donorDir, 'schema.sql'), 'utf8')
    const manifest = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'))
    const other = JSON.parse(await readFile(join(donorDir, 'manifest.json'), 'utf8'))
    const digest = m => m.files?.find(f => f.name === 'schema.sql')?.plain_sha256
    if (!manifest.project_ref || manifest.project_ref !== other.project_ref ||
        sha256Hex(schema) !== digest(manifest) || sha256Hex(donor) !== digest(other) ||
        other.managed?.dbdev?.sha256 !== dbdevMeta(donor)?.sha256) {
      throw new Error('Restore requires two verified schema files from the same project')
    }
    const prepared = supplyLegacyDbdev(schema, donor, version)
    dbdev = dbdevMeta(prepared)
    schemaPath = join(dir,'schema.planned.sql')
    await writeFile(schemaPath, prepared, {mode:0o600})
  }
  const data = await readFile(join(dir, 'data.sql'), 'utf8')
  const plan = planDataRestore(data, await targetManagedColumns(dbUrl))
  if (!plan.ok) {
    console.error('The target database cannot hold this backup:')
    for (const e of plan.errors) console.error(`- ${e}`)
    process.exitCode = 1
    return
  }
  const planned = join(dir, 'data.planned.sql')
  await writeFile(planned, plan.sql, { mode: 0o600 })
  const argv = ['-q', '--single-transaction', '-v', 'ON_ERROR_STOP=1']
  if (plan.hasReview) {
    // The dump uses CREATE OR REPLACE. A restore may only set the permissions
    // of a NEW review, never replace a review already installed on the target.
    argv.push('-c', `do $gc_fresh$ begin
      if pg_catalog.to_regprocedure('public.gc_owner_control(text,uuid,timestamptz,text)') is not null
         or pg_catalog.to_regprocedure('private.gc_owner_control(text,uuid,timestamptz,text)') is not null
         or pg_catalog.to_regprocedure('private.gc_appoint_owner(uuid,text,text)') is not null
         or pg_catalog.to_regprocedure('private.gc_withdraw_owner(uuid,text)') is not null
         or pg_catalog.to_regprocedure('private.gc_owner_state()') is not null
         or pg_catalog.to_regclass('private.gc_access_history_id_seq') is not null
         or pg_catalog.to_regclass('private.gc_organization_owner') is not null
         or pg_catalog.to_regclass('private.gc_access_history') is not null
         or pg_catalog.to_regclass('private.gc_work_events') is not null
         or pg_catalog.to_regprocedure('public.gc_owner_day_v1()') is not null
         or pg_catalog.to_regprocedure('private.gc_owner_day_v1()') is not null
         or pg_catalog.to_regclass('public.gc_loading_checks') is not null
         or pg_catalog.to_regclass('public.gc_receipt_codes') is not null
         or pg_catalog.to_regclass('public.gc_cash_day_reviews') is not null
         or pg_catalog.to_regprocedure('public.gc_work_queue(jsonb)') is not null
         or exists (select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
              where n.nspname='private' and p.proname in ('gc_work_queue','gc_work_permitted','gc_work_assignable',
                'gc_work_code','gc_work_recipients','gc_work_sources','gc_work_rows')) then
        raise exception 'Private review already installed. Restore to a fresh database.';
      end if;
    end $gc_fresh$;`)
  }
  argv.push('-f', join(dir, 'roles.sql'), '-f', schemaPath)
  // dbdev is an extension-owned installer outside the application's schemas.
  // Do not rely on the target cluster's function defaults, even for an old backup.
  argv.push('-c', `do $gc_restrict_installer$
begin
  if to_regprocedure('dbdev.install(text,text,text)') is not null then
    revoke execute on function dbdev.install(text,text,text) from public,anon,authenticated,service_role;
    if exists (select from pg_catalog.pg_roles r where r.rolname in ('anon','authenticated','service_role')
        and has_function_privilege(r.oid,'dbdev.install(text,text,text)','EXECUTE'))
      then raise exception 'Installer permission still granted'; end if;
  end if;
end
$gc_restrict_installer$;`)
  if (plan.hasReview) {
    // pg_dump omits revocations for roles without a source grant. Supabase
    // templates may grant EXECUTE directly to anon and service_role on new
    // public functions. Preserve the review migration's authenticated-only
    // wrappers. Older backups have no work register. Use only these fixed
    // signatures, then check the whole boundary before copying private rows.
    const wrappers = ['public.gc_owner_control(text,uuid,timestamptz,text)']
    if (plan.hasWork) wrappers.push('public.gc_work_queue(jsonb)')
    argv.push('-c', `REVOKE EXECUTE ON FUNCTION ${wrappers.join(', ')} FROM PUBLIC, anon, service_role`,
      '-c', `do $gc_day_acl$ begin
        if to_regprocedure('public.gc_owner_day_v1()') is not null then
          revoke execute on function public.gc_owner_day_v1() from public,anon,service_role;
        end if;
      end $gc_day_acl$;`, '-v', 'gc_applying_restore=1', '-f', reviewCheck)
  }
  argv.push('-c', 'SET session_replication_role = replica', '-f', planned)
  if (!args['keep-outbound']) argv.push('-c', QUIET_OUTBOUND_SQL)
  const started = Date.now()
  const res = await psql(dbUrl, argv)
  if (res.code !== 0) {
    console.error('Restore failed and was rolled back:')
    if (!dbdev && res.stderr.includes('extension "supabase-dbdev" is not available')) {
      console.error('This older set needs a matching verified package. See --dbdev-from in the backup runbook.')
    }
    console.error(sanitizePsqlOutput(res.stderr))
    process.exitCode = 1
    return
  }
  const extras = await psql(dbUrl, ['-q', '-v', 'ON_ERROR_STOP=0', '-f', join(dir, 'extras.sql')])
  const extrasErrors = (extras.stderr.match(/ERROR:/g) || []).length
  // With ON_ERROR_STOP=0 a failed statement leaves the exit code at 0, so
  // those are counted above. A non-zero exit means psql could not run the
  // file to the end at all (no connection, or the server closed it), which
  // can happen without a single ERROR line.
  const extrasStopped = extras.code !== 0
  if (extrasStopped) console.error(`extras.sql could not run to the end (psql exit ${extras.code}); auth/storage policies, triggers and pg_cron jobs may be missing:\n${sanitizePsqlOutput(extras.stderr)}`)
  else if (extrasErrors) console.error(`extras.sql: ${extrasErrors} statement(s) failed:\n${sanitizePsqlOutput(extras.stderr)}`)
  const report = { dbdev, target: target.local ? 'local' : target.host, seconds: Math.round((Date.now() - started) / 1000), skipped: plan.skipped, dropped_columns: plan.droppedColumns.map((d) => ({ table: d.table, columns: d.columns })), extras_errors: extrasErrors, extras_failed: extrasStopped || extrasErrors > 0, outbound_quieted: !args['keep-outbound'], not_restored: plan.notRestored.map((n) => ({ table: n.table, rows: n.rows })) }
  await writeFile(join(dir, 'restore-report.json'), JSON.stringify(report, null, 1))
  log(`restored into ${report.target} in ${report.seconds}s; skipped empty managed tables: ${plan.skipped.length}; managed columns dropped: ${plan.droppedColumns.length}`)
  for (const d of plan.droppedColumns) log(`  note: target lacks ${d.table} column(s) ${d.columns.join(', ')} (older Supabase version)`)
  for (const n of plan.notRestored) log(`  not loaded on purpose: ${n.table}, ${n.rows} row(s): ${n.reason}`)
  if (report.extras_failed) process.exitCode = 1
}

async function checkRestore(args) {
  const dir = args.dir
  const dbUrl = args['db-url'] || env.RESTORE_DB_URL
  if (!dir || !dbUrl) throw new Error('--dir and --db-url are required')
  assertRestoreTarget(dbUrl, { confirmHost: args['confirm-host'] })
  const manifest = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'))
  const report = existsSync(join(dir, 'restore-report.json')) ? JSON.parse(await readFile(join(dir, 'restore-report.json'), 'utf8')) : { skipped: [] }
  const skipped = new Set(report.skipped || [])
  const notRestored = new Set((report.not_restored || []).map((n) => n.table))
  const tables = Object.keys(manifest.row_counts).filter((t) => !skipped.has(t) && !notRestored.has(t))
  const parts = tables.map((t) => {
    const dot = t.indexOf('.')
    return `select ${sqlLiteral(t)}, count(*) from ${qualified(t.slice(0, dot), t.slice(dot + 1))}`
  })
  const actual = new Map()
  for (let i = 0; i < parts.length; i += 200) {
    const res = await psql(dbUrl, ['-At', '-F', '\t', '-v', 'ON_ERROR_STOP=1', '-c', parts.slice(i, i + 200).join(' union all ')])
    if (res.code !== 0) throw new Error(`row count query failed: ${sanitizePsqlOutput(res.stderr)}`)
    for (const line of res.stdout.split('\n')) { if (line) { const [t, n] = line.split('\t'); actual.set(t, Number(n)) } }
  }
  // A drill empties the queue of outgoing HTTP calls on purpose (QUIET_OUTBOUND_SQL).
  const emptied = new Set(report.outbound_quieted === false ? [] : ['net.http_request_queue'])
  const mismatched = tables.filter((t) => actual.get(t) !== (emptied.has(t) ? 0 : manifest.row_counts[t]))
  const managedQ = `select
    (select count(*) from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('auth','storage')),
    (select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace join pg_proc f on f.oid = t.tgfoid join pg_namespace fn on fn.oid = f.pronamespace
       where n.nspname in ('auth','storage') and not t.tgisinternal and fn.nspname not in ('auth','storage','supabase_functions')),
    (select case when to_regclass('cron.job') is null then 0 else (select count(*) from cron.job where active) end),
    (select case when to_regclass('cron.job') is null then 0 else (select count(*) from cron.job) end)`
  const m = await psql(dbUrl, ['-At', '-F', '\t', '-v', 'ON_ERROR_STOP=1', '-c', managedQ])
  if (m.code !== 0) throw new Error(`managed-schema check failed: ${sanitizePsqlOutput(m.stderr)}`)
  const counters = m.stdout.trimEnd().split('\t')
  if (counters.length !== 4 || counters.some(n => !/^\d+$/.test(n) || !Number.isSafeInteger(Number(n)))) {
    throw new Error('The restored database returned incomplete policy, trigger or scheduler counts')
  }
  const [policies, triggers, activeCron, cronJobs] = counters.map(Number)
  const problems = []
  if (report.extras_failed || report.extras_errors > 0) problems.push('Restore reported errors applying policies, triggers or jobs')
  // A row count cannot show whether the restored permissions still protect
  // private reviews. Earlier sets predate both tables and can still be checked.
  let privateAccess = null
  const protectedTables = Object.hasOwn(manifest.row_counts, WORK_EVENTS)
    ? [...REVIEW_TABLES, WORK_EVENTS] : REVIEW_TABLES
  if (protectedTables.some(t => Object.hasOwn(manifest.row_counts, t))) {
    privateAccess = false
    if (protectedTables.every(t => tables.includes(t) && actual.has(t))) {
      // Use only the reviewed query beside this CLI, never SQL in the backup.
      // Keep all raw output private, including errors from a changed destination.
      const check = await psql(dbUrl, ['-qAt', '-v', 'ON_ERROR_STOP=1',
        '-c', 'BEGIN READ ONLY; SET LOCAL search_path=pg_catalog',
        '-f', reviewCheck, '-c', 'ROLLBACK'])
      privateAccess = check.code === 0 && check.stdout.trim() === 't'
    }
    if (!privateAccess) problems.push('Private access controls could not be verified in the restored copy')
  }
  const dbdev = manifest.managed?.dbdev || report.dbdev
  if (dbdev) {
    const installed = await psql(dbUrl, ['-At', '-F', '\t', '-v', 'ON_ERROR_STOP=1', '-c', `select e.extversion,
        pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p.prosrc, 'UTF8')), 'hex'), n.nspname
      from pg_catalog.pg_extension e
      join pg_catalog.pg_namespace n on n.oid=e.extnamespace
      join pg_catalog.pg_proc p on p.pronamespace='pgtle'::regnamespace
        and p.proname='supabase-dbdev--' || e.extversion || '.sql' and p.pronargs=0
      where e.extname='supabase-dbdev' and n.nspname in ('public','extensions')`])
    const namespace = dbdev.schema ?? 'public'
    if (installed.code !== 0 || installed.stdout.trim() !== [dbdev.version,dbdev.sha256,namespace].join('\t')) {
      problems.push('The restored supabase-dbdev namespace, version or checksum does not match the backup')
    }
  }
  if (mismatched.length) problems.push(`${mismatched.length} table(s) have a different row count than the backup: ${mismatched.slice(0, 10).join(', ')}`)
  if (policies < (manifest.managed?.policies || 0)) problems.push(`only ${policies} of ${manifest.managed.policies} auth/storage policies were restored`)
  if (triggers < (manifest.managed?.triggers || 0)) problems.push(`only ${triggers} of ${manifest.managed.triggers} auth/storage triggers were restored`)
  if (cronJobs < (manifest.managed?.cron_jobs || 0)) problems.push(`only ${cronJobs} of ${manifest.managed.cron_jobs} pg_cron jobs were restored`)
  if (report.outbound_quieted !== false && activeCron > 0) problems.push(`${activeCron} cron job(s) are still active in the restored database`)
  const result = { dbdev, private_access: privateAccess, tables: tables.length, matched: tables.length - mismatched.length, skipped: skipped.size, not_restored: [...notRestored], policies, triggers, cron_jobs: cronJobs, active_cron: activeCron, problems }
  await writeFile(join(dir, 'check-report.json'), JSON.stringify(result, null, 1))
  const ok = !problems.length
  await summary([
    `### ${ok ? '✅' : '❌'} Restore drill · تاقیکردنەوەی گەڕاندنەوە (set ${manifest.set})`,
    `- Tables compared: ${tables.length} · Row counts identical: ${tables.length - mismatched.length}`,
    `- auth/storage policies: ${policies} · triggers: ${triggers} · pg_cron jobs: ${cronJobs} (switched on: ${activeCron})`,
    dbdev ? '- supabase-dbdev package namespace, version and checksum checked' : '',
    privateAccess ? '- Private review tables, row security and function privileges checked' : '',
    skipped.size ? `- Empty Supabase-internal tables this Supabase version lacks (skipped): ${skipped.size}` : '',
    notRestored.size ? `- Not loaded on purpose (history only, kept in the backup): ${[...notRestored].join(', ')}` : '',
    ...problems.map((p) => `- ❌ ${p}`),
  ].filter(Boolean).join('\n'))
  if (!ok) { for (const p of problems) console.error(`- ${p}`); process.exitCode = 1; return }
  if (privateAccess) log('restored private access controls verified')
  log(`restore check ok: ${tables.length} tables identical, ${policies} policies, ${triggers} triggers, ${cronJobs} pg_cron job(s), ${activeCron} switched on`)
}

function sqlLiteral(value) {
  return `'${String(value).replace(/'/g, "''")}'`
}

async function restoreStorage(args) {
  const url = args['to-url']
  const key = env.RESTORE_SUPABASE_KEY
  if (!url || !key) throw new Error('--to-url and the RESTORE_SUPABASE_KEY environment variable are required')
  const local = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(url)
  const ref = projectRefFromUrl(url)
  const afterDbRestore = Boolean(args['after-db-restore'])
  if (afterDbRestore && ref === PRODUCTION_REF) throw new Error('A restore drill cannot target production Storage')
  if (!local && (!ref || args['confirm-target'] !== ref)) throw new Error(`repeat with --confirm-target ${ref || '<project-ref>'} to restore files into ${url}`)
  const s3 = r2()
  const crypt = gpg()
  const storage = createStorageClient({ url, key })
  try {
    const stamp = await resolveStorageSet(s3, args.set || 'latest')
    const manifest = await readStorageManifest(s3, crypt, stamp)
    const wanted = manifest.objects.filter((o) => (!args.bucket || o.bucket === args.bucket) && (!args.prefix || o.path.startsWith(args.prefix)))
    const apply = Boolean(args.apply)
    if (apply && wanted.length) {
      // Inspect every selected target before writing any files. Only a local
      // throwaway copy may have visibility changed for a legacy DB snapshot.
      const ids = new Set(wanted.map(o => o.bucket))
      const catalog = new Map(manifest.buckets.map(b => [b.id, b]))
      const buckets = async () => new Map((await storage.listBuckets()).map(b => [b.id, b]))
      const target = await buckets()
      for (const id of ids) {
        if (!catalog.has(id)) throw new Error('Backup bucket settings are incomplete')
        if (target.get(id)?.public && !(local && afterDbRestore)) {
          throw new Error('Restore target contains a public bucket. Make the selected destination private before retrying.')
        }
      }
      for (const id of ids) {
        if (!target.has(id)) await storage.createBucket(catalog.get(id))
        else if (target.get(id).public) await storage.makeDrillBucketPrivate(target.get(id))
      }
      // Check what Storage actually created. A target may have changed since
      // the first read, or a concurrent creator may have won the race.
      const verified = await buckets()
      for (const id of ids) {
        if (verified.get(id)?.public !== false) throw new Error('Could not verify a private restore destination')
      }
      log(`Restore target: ${ids.size} bucket(s) verified private`)
    }
    // --after-db-restore: the target's file rows came from restore-db, so a
    // row whose file Storage cannot serve is a file to put back. Without it,
    // a file is only ever written once Storage has said it is missing.
    // A local drill must prove that Supabase can serve the restored bytes.
    // A separate manual recovery may encounter a newer, unrelated file.
    let checked = 0
    const readBack = async (o, existing) => {
      if (!apply || (existing && !(local && afterDbRestore))) return
      const body = await storage.download(o.bucket, o.path)
      if (sha256Hex(body) !== o.sha256) {
        throw new Error(existing ? 'a different existing file was left untouched' : 'restored file checksum mismatch')
      }
      checked++
    }
    let present = 0
    let restored = 0
    let wouldRestore = 0
    let unchecked = 0
    const failed = []
    const isThere = async (o) => {
      try {
        return await storage.exists(o.bucket, o.path, { serverErrorMeansMissing: local && afterDbRestore })
      } catch (error) {
        unchecked++
        throw new Error(`could not check whether the file is there, so it was left untouched (${String(error.message).slice(0, 60)})`)
      }
    }
    await mapLimit(wanted, 4, async (o, i) => {
      try {
        if (await isThere(o)) { await readBack(o, true); present++; return }
        if (!apply) { wouldRestore++; return }
        const enc = await s3.get(o.blob)
        const plain = enc && await crypt.decrypt(enc).catch(() => null)
        if (!plain || sha256Hex(plain) !== o.sha256) throw new Error('backup copy failed decryption or its checksum')
        const put = (upsert) => storage.upload(o.bucket, o.path, plain, { contentType: o.content_type, cacheControl: o.cache_control, upsert })
        try {
          await put(false)
        } catch (error) {
          if (error.status !== 409 && !/duplicate|already exists/i.test(error.message)) throw error
          // A row for this path exists. Fill it in only if Storage says again
          // that the file itself is missing (a row without its file, as after
          // restore-db); a file that turned up in the meantime is kept.
          if (await isThere(o)) { await readBack(o, true); present++; return }
          await put(true)
        }
        await readBack(o, false)
        restored++
      } catch (error) {
        failed.push(`${o.bucket} #${i + 1}: ${String(error.message).slice(0, 140)}`)
      }
    })
    log(`Storage set ${stamp}: ${wanted.length} selected, ${present} already present, ${apply ? `${restored} restored` : `${wouldRestore} would be restored (dry run; add --apply)`}, ${failed.length} failed`)
    if (apply) log(`Restored Storage read-back: ${checked} file(s) matched SHA-256`)
    for (const f of failed.slice(0, 20)) console.error(`  failed: ${f}`)
    if (unchecked && !afterDbRestore) log(`  ${unchecked} file(s) could not be checked and were not touched. Run again later; if this project's file rows came from restore-db, add --after-db-restore.`)
    if (apply) {
      await summary([
        `### ${failed.length ? '❌' : '✅'} File restore · گەڕاندنەوەی فایلەکان (set ${stamp})`,
        `- Files in the backup: ${wanted.length} · Already there: ${present} · Put back: ${restored} · Failed: ${failed.length}`,
        `- Downloaded from the restore target and matched SHA-256: ${checked}`,
      ].join('\n'))
    }
    if (failed.length) process.exitCode = 1
  } finally {
    crypt.close()
  }
}

// ------------------------------------------------------------------ history and alerts

async function record(args) {
  const stamp = isStamp(args.stamp) ? args.stamp : stampOf()
  const result = args.result === 'ok' ? 'ok' : 'failed'
  const entry = {
    stamp, result, recorded_at: new Date().toISOString(), ...runInfo(),
    db_set: args['db-set'] || null, storage_set: args['storage-set'] || null,
    stages: { backup: args.backup || null, restore_drill: args.drill || null },
  }
  try {
    const s3 = r2()
    const path = keys.run(stamp, result)
    await s3.put(path, Buffer.from(JSON.stringify(entry)), { contentType: 'application/json', ifNoneMatch: true })
    // A retry can find a write-once record. Verify which run and which
    // stages were recorded before reporting that a backup succeeded.
    const stored = await getJson(s3, path)
    if (!stored || ['stamp','result','git_sha','run_id','db_set','storage_set'].some(k => stored[k] !== entry[k]) ||
        stored.stages?.backup !== entry.stages.backup || stored.stages?.restore_drill !== entry.stages.restore_drill) {
      throw new Error('Unverified history record')
    }
    log(`recorded ${result} run ${stamp} in R2 history and verified it`)
  } catch {
    console.error('Could not confirm the run record in R2')
    // Existing backup/restore failures still need the following alert step.
    // Never close a failure as recovered if the record did not persist.
    if (result === 'ok') process.exitCode = 1
  }
}

async function history(args) {
  const s3 = r2()
  const items = (await s3.list('status/runs/')).map((i) => i.key).sort().slice(-Number(args.limit || 30))
  for (const key of items) {
    const name = key.split('/').at(-1).replace(/\.json$/, '')
    log(name.replace('-', '  '))
  }
  if (!items.length) log('no runs recorded yet')
}

async function gh(method, path, body) {
  requireEnv(env, ['GITHUB_TOKEN', 'GITHUB_REPOSITORY'])
  const res = await fetch(`${env.GITHUB_API_URL || 'https://api.github.com'}${path}`, {
    method, redirect: 'error',
    headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'globall-cloud-backup', ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!res.ok && res.status !== 422) throw new Error(`GitHub ${method} ${path.split('?')[0]} failed: ${res.status}`)
  return res.status === 204 ? null : res.json().catch(() => null)
}

const FOOTER = '\n\n---\n_Generated by [Claude Code](https://claude.ai/code)_'

async function openIssues(repo, label) {
  const list = await gh('GET', `/repos/${repo}/issues?labels=${encodeURIComponent(label)}&state=open&per_page=20`)
  return (list || []).filter((i) => !i.pull_request)
}

// GitHub tells an assignee about a new issue whatever their watch settings
// are, so an alert reaches the owner by email and in the app. If the
// assignment fails (for example when the owner is an organisation), the
// issue is still there.
async function assignOwner(repo, number) {
  const owner = env.GITHUB_REPOSITORY_OWNER || repo.split('/')[0]
  if (!number || !owner) return
  try {
    await gh('POST', `/repos/${repo}/issues/${number}/assignees`, { assignees: [owner] })
    log(`assigned issue #${number} to the repository owner`)
  } catch (error) {
    log(`warning: could not assign issue #${number} (${error.message}); the issue is open all the same`)
  }
}

async function alert(args) {
  const repo = env.GITHUB_REPOSITORY
  const label = 'backup-failure'
  const { run_url } = runInfo()
  const when = new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC'
  await gh('POST', `/repos/${repo}/labels`, { name: label, color: 'B60205', description: 'Daily backup to Cloudflare R2 failed' })
  const open = await openIssues(repo, label)
  if (args.result === 'failed') {
    const stage = args.stage || 'backup'
    const body = [
      `**باکئەپی ڕۆژانە شکستی هێنا · The daily backup failed** (${when})`,
      '',
      `- Stage · قۆناغ: \`${stage}\``,
      run_url ? `- Run log · تۆماری کارەکە: ${run_url}` : '',
      '',
      'What to do · چی بکەین: open the run log, read the first red step, and follow docs/BACKUP-RUNBOOK.md ("When a backup fails").',
      'This issue closes by itself after the next successful backup · ئەم کێشەیە خۆی دادەخرێت دوای باکئەپێکی سەرکەوتوو.',
    ].filter(Boolean).join('\n') + FOOTER
    if (open.length) {
      await gh('POST', `/repos/${repo}/issues/${open[0].number}/comments`, { body })
      log(`added a failure note to issue #${open[0].number}`)
    } else {
      const issue = await gh('POST', `/repos/${repo}/issues`, { title: `⚠️ Backup failed · باکئەپ شکستی هێنا — ${when}`, body, labels: [label] })
      log(`opened issue #${issue?.number}`)
      await assignOwner(repo, issue?.number)
    }
  } else {
    for (const issue of open) {
      await gh('POST', `/repos/${repo}/issues/${issue.number}/comments`, { body: `✅ Backup succeeded again · باکئەپ دووبارە سەرکەوتوو بوو (${when})${run_url ? `\n\n${run_url}` : ''}${FOOTER}` })
      await gh('PATCH', `/repos/${repo}/issues/${issue.number}`, { state: 'closed', state_reason: 'completed' })
      log(`closed issue #${issue.number}`)
    }
  }
  if (args['anomaly-file'] && existsSync(args['anomaly-file'])) {
    const anomaly = JSON.parse(await readFile(args['anomaly-file'], 'utf8'))
    if (anomaly.tables?.length) {
      const aLabel = 'backup-anomaly'
      await gh('POST', `/repos/${repo}/labels`, { name: aLabel, color: 'FBCA04', description: 'A table shrank sharply between two backups' })
      const body = [
        `**ئاگاداری: هەندێک خشتە لە دوای باکئەپی پێشووەوە زۆر کەمیان کردووە · Some tables shrank sharply since the previous backup** (${when})`,
        '',
        'This can be normal (a big clean-up) or a sign of accidental deletion. Both backups are kept, so nothing is lost yet.',
        'ئەگەر ئەمە بە ئەنقەست نەبووبێت، داتاکە لە باکئەپی پێشوو دەگەڕێندرێتەوە (docs/BACKUP-RUNBOOK.md).',
        '',
        ...anomaly.tables.slice(0, 20).map((t) => `- \`${t.table}\`: −${t.dropPercent}%`),
        '',
        `Previous set: \`${anomaly.previous}\` · New set: \`${anomaly.set}\`${run_url ? ` · ${run_url}` : ''}`,
      ].join('\n') + FOOTER
      const issue = await gh('POST', `/repos/${repo}/issues`, { title: `🔎 Data shrank sharply · داتا زۆر کەم بووەتەوە — ${when}`, body, labels: [aLabel] })
      log('opened a data-shrink anomaly issue')
      await assignOwner(repo, issue?.number)
    }
  }
}

// ------------------------------------------------------------------ main

const COMMANDS = { preflight, 'db-upload': dbUpload, 'storage-backup': storageBackup, verify, 'fetch-db': fetchDb, 'restore-db': restoreDb, 'check-restore': checkRestore, 'restore-storage': restoreStorage, record, history, alert }

const args = parseArgs(process.argv.slice(2))
const command = COMMANDS[args._[0]]
if (!command) {
  console.error(`usage: node scripts/backup/cli.mjs <${Object.keys(COMMANDS).join('|')}> [options]`)
  process.exit(2)
}
try {
  await command(args)
} catch (error) {
  console.error(`✗ ${error.message}`)
  process.exitCode = 1
}
