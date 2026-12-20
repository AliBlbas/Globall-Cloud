// Shared helpers for the Cloudflare R2 backup system.
//
// Everything here is pure or close to it so tests/backup.behavior.mjs can
// exercise it without a network, a database or real credentials.

import { spawn } from 'node:child_process'
import { createHash, randomInt } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const PRODUCTION_REF = 'ahslifnthiwfkmaswjno'
export const DEFAULT_BUCKET = 'globall-cloud-backups'

export const BACKUP_KEYS = Object.freeze(['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'BACKUP_PASSPHRASE', 'SUPABASE_DB_URL', 'SUPABASE_SERVICE_ROLE_KEY'])

// These checks run before opening any connection. Messages must never contain
// a password, database URL, key, or account ID because this repo has public logs.
export function validateProductionSetting(name, value) {
  if (!value || !value.trim()) return 'a value is required'
  if (name === 'BACKUP_PASSPHRASE') {
    // GnuPG reads only the first line from --passphrase-fd.
    if (/[\r\n\0]/.test(value)) return 'use a single line, without a line break or NUL'
    if (value.length < 16) return 'use at least 16 characters'
    return ''
  }
  if (/[\s\0]/.test(value)) return 'remove whitespace'
  if (name === 'R2_ACCOUNT_ID' || name === 'R2_ACCESS_KEY_ID') {
    return /^[a-f0-9]{32}$/i.test(value) ? '' : 'use the 32-character hexadecimal ID'
  }
  if (name === 'R2_SECRET_ACCESS_KEY') {
    return /^[a-f0-9]{64}$/i.test(value) ? '' : 'use the S3 secret access key, not the Cloudflare API token'
  }
  if (name === 'SUPABASE_DB_URL') {
    try {
      const u = new URL(value)
      const password = decodeURIComponent(u.password)
      if (!/^postgres(ql)?:$/.test(u.protocol) || !password ||
          /\[(?:YOUR[-_ ]?)?PASSWORD\]/i.test(password) || /[\r\n\0]/.test(password)) return 'use the full Postgres URL with its URL-encoded password'
      if (u.username !== 'postgres.' + PRODUCTION_REF || u.pathname !== '/postgres' ||
          !/^[a-z0-9-]+\.pooler\.supabase\.com$/i.test(u.hostname) || (u.port && u.port !== '5432')) {
        return 'use the Session pooler for this project on port 5432'
      }
      if (u.hash || [...u.searchParams].some(([key,val]) => key !== 'sslmode' || !['require','verify-ca','verify-full'].includes(val))) {
        return 'use the original Session pooler URL without connection overrides'
      }
    } catch { return 'use a valid Postgres URL with a URL-encoded password' }
    return ''
  }
  if (name === 'SUPABASE_SERVICE_ROLE_KEY') {
    if (/^sb_secret_[A-Za-z0-9_-]{12,}$/.test(value)) return ''
    try {
      const pieces = value.split('.')
      const claims = JSON.parse(Buffer.from(pieces[1], 'base64url').toString('utf8'))
      if (pieces.length === 3 && pieces[2] && claims?.role === 'service_role' && claims.ref === PRODUCTION_REF) return ''
    } catch { /* Never echo malformed credentials. */ }
    return 'use a secret Storage key for this project'
  }
  return 'unknown backup setting'
}

// Schemas that `supabase db dump` (schema part) does not create. Their tables
// already exist in any fresh Supabase project, so a restore only loads rows
// into them. Mirrors the CLI's own exclusion list.
export const MANAGED_SCHEMAS = new Set([
  '_analytics', '_realtime', '_supavisor', 'auth', 'cron', 'dbdev', 'etl', 'extensions', 'graphql',
  'graphql_public', 'information_schema', 'net', 'pgbouncer', 'pgmq', 'pgsodium', 'pgsodium_masks',
  'pgtle', 'realtime', 'repack', 'storage', 'supabase_functions', 'supabase_migrations', 'tiger',
  'tiger_data', 'topology', 'vault',
])

export function sha256Hex(data) {
  return createHash('sha256').update(data).digest('hex')
}

// ---------------------------------------------------------------- naming

export function stampOf(date = new Date()) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
}

export function isStamp(value) {
  return /^\d{8}T\d{6}Z$/.test(String(value || ''))
}

export function datePath(stamp) {
  if (!isStamp(stamp)) throw new Error(`invalid backup stamp: ${stamp}`)
  return `${stamp.slice(0, 4)}/${stamp.slice(4, 6)}/${stamp.slice(6, 8)}`
}

// Every key is written once and never overwritten, so one bucket-wide lock
// rule can protect the whole bucket.
export const keys = {
  dbPrefix: (stamp) => `db/${datePath(stamp)}/${stamp}/`,
  dbFile: (stamp, name) => `db/${datePath(stamp)}/${stamp}/${name}`,
  storageManifest: (stamp) => `storage/manifests/${datePath(stamp)}/${stamp}.json.gpg`,
  legacyStorageManifest: (stamp) => `storage/manifests/${datePath(stamp)}/${stamp}.json`,
  blob: (sha) => `storage/blobs/sha256/${sha.slice(0, 2)}/${sha}.gpg`,
  run: (stamp, result) => `status/runs/${datePath(stamp)}/${stamp}-${result}.json`,
}

export const DB_FILES = ['roles.sql', 'schema.sql', 'data.sql', 'extras.sql', 'outbound.sql']

// ---------------------------------------------------------------- async helpers

export async function mapLimit(items, limit, fn) {
  if (!Number.isSafeInteger(limit) || limit <= 0) throw new Error('A positive concurrency limit is required')
  const results = new Array(items.length)
  let next = 0
  let failure
  async function worker() {
    while (!failure && next < items.length) {
      const index = next++
      try { results[index] = await fn(items[index], index) }
      catch (error) { failure ??= { error } }
    }
  }
  // Drain in-flight work before the caller closes GnuPG and its private
  // directory. After a failure no new object should start transferring.
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  if (failure) throw failure.error
  return results
}

export function sample(items, count) {
  if (count >= items.length) return [...items]
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy.slice(0, count)
}

// ---------------------------------------------------------------- encryption

// gpg symmetric AES-256 (OpenPGP, integrity-protected). The passphrase goes
// through a private pipe (fd 3), never argv or a file. Anyone with gpg and the
// passphrase can decrypt a file by hand: gpg --decrypt file.gpg
export function createGpg(passphrase) {
  if (!passphrase || String(passphrase).length < 16) throw new Error('BACKUP_PASSPHRASE must be at least 16 characters')
  if (/[\r\n\0]/.test(String(passphrase))) throw new Error('BACKUP_PASSPHRASE must use a single line')
  const home = mkdtempSync(join(tmpdir(), 'gc-backup-gnupg-'))
  function run(args, input) {
    return new Promise((resolve, reject) => {
      const child = spawn('gpg', ['--batch', '--quiet', '--no-tty', '--homedir', home, '--pinentry-mode', 'loopback', '--passphrase-fd', '3', ...args], { stdio: ['pipe', 'pipe', 'pipe', 'pipe'] })
      const out = []
      const err = []
      child.stdout.on('data', (d) => out.push(d))
      child.stderr.on('data', (d) => err.push(d))
      child.on('error', reject)
      child.on('close', (code) => {
        if (code === 0) resolve(Buffer.concat(out))
        else reject(new Error(`gpg exited ${code}: ${Buffer.concat(err).toString().split('\n')[0].slice(0, 200)}`))
      })
      child.stdio[3].on('error', () => {})
      child.stdin.on('error', () => {})
      child.stdio[3].end(`${passphrase}\n`)
      child.stdin.end(input)
    })
  }
  return {
    encrypt: (plain) => run(['--rfc4880', '--symmetric', '--cipher-algo', 'AES256', '--s2k-digest-algo', 'SHA512', '--compress-algo', 'zlib', '--output', '-'], plain),
    decrypt: (cipher) => run(['--decrypt', '--output', '-'], cipher),
    close: () => rmSync(home, { recursive: true, force: true }),
  }
}

// ---------------------------------------------------------------- data.sql parsing

// Parse `"schema"."table"` or `schema.table` into parts, honouring "" escapes.
export function parseQualifiedName(text) {
  const parts = []
  let i = 0
  const s = String(text).trim()
  while (i < s.length) {
    if (s[i] === '"') {
      let j = i + 1
      let value = ''
      while (j < s.length) {
        if (s[j] === '"' && s[j + 1] === '"') { value += '"'; j += 2; continue }
        if (s[j] === '"') break
        value += s[j++]
      }
      parts.push(value)
      i = j + 1
    } else {
      let j = i
      while (j < s.length && s[j] !== '.') j++
      parts.push(s.slice(i, j).trim())
      i = j
    }
    if (s[i] === '.') i++
  }
  return parts
}

export function quoteIdent(name) {
  return `"${String(name).replace(/"/g, '""')}"`
}

export function qualified(schema, table) {
  return `${quoteIdent(schema)}.${quoteIdent(table)}`
}

function splitColumnList(text) {
  const columns = []
  let current = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '"') {
      if (quoted && text[i + 1] === '"') { current += '"'; i++; continue }
      quoted = !quoted
      continue
    }
    if (ch === ',' && !quoted) { columns.push(current.trim()); current = ''; continue }
    current += ch
  }
  if (current.trim()) columns.push(current.trim())
  return columns
}

const COPY_RE = /^COPY (.+?)(?: \((.*)\))? FROM stdin;$/

// Find every COPY ... FROM stdin block. Row data is never returned, only
// positions and counts, so callers cannot leak it by accident.
export function scanCopyBlocks(lines) {
  const blocks = []
  for (let i = 0; i < lines.length; i++) {
    const m = COPY_RE.exec(lines[i])
    if (!m) continue
    const [schema, table] = parseQualifiedName(m[1])
    const columns = m[2] ? splitColumnList(m[2]) : null
    let end = i + 1
    while (end < lines.length && lines[end] !== '\\.') end++
    if (end >= lines.length) throw new Error(`COPY block for ${schema}.${table} has no end marker`)
    blocks.push({ schema, table, columns, start: i, end, rows: end - i - 1 })
    i = end
  }
  return blocks
}

export function rowCounts(text) {
  const counts = {}
  for (const b of scanCopyBlocks(String(text).split('\n'))) counts[`${b.schema}.${b.table}`] = (counts[`${b.schema}.${b.table}`] || 0) + b.rows
  return counts
}

// pg_cron owns the cron schema, so `supabase db dump --data-only` leaves its
// rows out, and on Supabase the postgres role may read cron.job but neither
// write it nor move pg_cron's sequences. Jobs therefore come back through
// pg_cron's own functions in extras.sql (switched off). Should a dump ever
// carry cron rows, they are left out here rather than failing the restore,
// and the report says so.
const NOT_LOADED_SCHEMAS = new Map([['cron', 'pg_cron rows: jobs are made again from extras.sql; run history stays in the backup file']])

// The line extras.sql uses for each pg_cron job (see managed-extras.sql).
export const CRON_JOB_LINE = /^SELECT cron\.alter_job\(cron\.schedule\(/gm

const SETVAL_RE = /^SELECT pg_catalog\.setval\('((?:[^']|'')+)', -?\d+, (?:true|false)\);$/

export const WORK_EVENTS = 'private.gc_work_events'
export const REVIEW_TABLES = ['private.gc_organization_owner', 'private.gc_access_history']

// Adapt data.sql to the database it is restored into.
// App schemas (public, private, ...) are created by schema.sql, so their rows
// are always loaded unchanged. Supabase-managed tables (auth.*, storage.*, ...)
// come from the target's own Supabase version, which can be older or newer
// than production. An empty managed table the target lacks is skipped; a
// managed column the target lacks is dropped from the COPY; a managed table
// that has rows but no home in the target is a hard error, because loading
// would lose data. pg_cron rows are left out, as described above.
//
// `target` maps "schema.table" -> Set(columns) for the target's managed tables.
export function planDataRestore(text, target, { managed = MANAGED_SCHEMAS } = {}) {
  const lines = String(text).split('\n')
  const blocks = scanCopyBlocks(lines)
  const skipped = []
  const droppedColumns = []
  const notRestored = []
  const errors = []
  const replace = new Map()
  const reviewBlocks = REVIEW_TABLES.map(t => blocks.some(b => `${b.schema}.${b.table}` === t))
  const hasReview = reviewBlocks.every(Boolean)
  const hasWork = blocks.some(b => `${b.schema}.${b.table}` === WORK_EVENTS)
  if (!hasReview && (hasWork || reviewBlocks.some(Boolean))) errors.push('Incomplete private review tables in the backup')
  for (const b of blocks) {
    if (!managed.has(b.schema)) continue
    const id = `${b.schema}.${b.table}`
    if (NOT_LOADED_SCHEMAS.has(b.schema)) {
      replace.set(b.start, { drop: true, block: b })
      notRestored.push({ table: id, rows: b.rows, reason: NOT_LOADED_SCHEMAS.get(b.schema) })
      continue
    }
    const have = target.get(id)
    if (!have) {
      if (b.rows === 0) { skipped.push(id); replace.set(b.start, { drop: true, block: b }) }
      else errors.push(`${id}: target has no such table but the backup has rows`)
      continue
    }
    if (!b.columns) continue
    const keep = b.columns.map((c) => have.has(c))
    if (keep.every(Boolean)) continue
    const missing = b.columns.filter((c, i) => !keep[i])
    droppedColumns.push({ table: id, columns: missing, rows: b.rows })
    replace.set(b.start, { keep, block: b })
  }
  if (errors.length) return { ok: false, errors, skipped, droppedColumns, notRestored, sql: null }

  const out = []
  for (let i = 0; i < lines.length; i++) {
    const change = replace.get(i)
    if (!change) {
      const sv = SETVAL_RE.exec(lines[i])
      if (sv && NOT_LOADED_SCHEMAS.has(parseQualifiedName(sv[1].replace(/''/g, "'"))[0])) continue
      out.push(lines[i])
      continue
    }
    const { block } = change
    if (change.drop) { i = block.end; continue }
    const cols = block.columns.filter((_, k) => change.keep[k]).map(quoteIdent).join(', ')
    out.push(`COPY ${qualified(block.schema, block.table)} (${cols}) FROM stdin;`)
    for (let r = block.start + 1; r < block.end; r++) {
      const fields = lines[r].split('\t')
      out.push(fields.filter((_, k) => change.keep[k]).join('\t'))
    }
    out.push('\\.')
    i = block.end
  }
  return { ok: true, hasReview, hasWork, errors, skipped, droppedColumns, notRestored, sql: out.join('\n') }
}

// Statements run inside the restore transaction, after the data load. A drill
// database must never call the outside world: pg_cron jobs and queued pg_net
// requests from production would otherwise fire against live services.
// extras.sql makes the backed-up jobs again already switched off; this also
// switches off any job the target had. pg_cron's own function is used because
// postgres cannot write cron.job on Supabase.
export const QUIET_OUTBOUND_SQL = `DO $gc_backup$
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    PERFORM cron.alter_job(jobid, active := false) FROM cron.job WHERE active AND username = current_user;
  END IF;
  IF to_regclass('net.http_request_queue') IS NOT NULL THEN DELETE FROM net.http_request_queue; END IF;
END
$gc_backup$;`

// ---------------------------------------------------------------- log safety

// The repository is public, so Actions logs are public. psql errors can quote
// row values (DETAIL: Key (phone)=(...), CONTEXT: COPY x, line 3: "..."), so
// only the error class, table and line number are allowed through.
export function sanitizePsqlOutput(text, { maxLines = 40 } = {}) {
  const out = []
  let hidden = 0
  for (const raw of String(text).split('\n')) {
    const line = raw.trimEnd()
    if (!line) continue
    const m = /^(?:psql:[^:]*:\d+:\s*)?(ERROR|WARNING|NOTICE|FATAL|DETAIL|HINT|CONTEXT|LINE \d+|QUERY):\s*(.*)$/.exec(line)
    if (!m) { hidden++; continue }
    const [, level, rest] = m
    if (level === 'ERROR' || level === 'WARNING' || level === 'FATAL' || level === 'NOTICE') {
      const safe = rest
        .replace(/:\s*".*$/, ': [value hidden]')
        .replace(/\([^()]*\)=\([^]*\)/, '[values hidden]')
        .replace(/'[^']*'/g, "'…'")
      out.push(`${level}: ${safe}`.slice(0, 300))
    } else if (level === 'CONTEXT') {
      const copy = /^(COPY [^,]+, line \d+)/.exec(rest)
      out.push(`CONTEXT: ${copy ? copy[1] : '[hidden]'}`)
    } else {
      out.push(`${level}: [hidden]`)
    }
    if (out.length >= maxLines) break
  }
  if (hidden) out.push(`(${hidden} other line(s) hidden)`)
  return out.join('\n')
}

// ---------------------------------------------------------------- targets

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', 'host.docker.internal'])

// Backups are never written back into production by these tools. A local
// database (the restore drill) is always allowed; any other host must be named
// exactly by the operator.
export function assertRestoreTarget(dbUrl, { confirmHost } = {}) {
  let url
  try { url = new URL(dbUrl) } catch { throw new Error('restore target is not a valid postgres URL') }
  if (!/^postgres(ql)?:$/.test(url.protocol)) throw new Error('restore target must be a postgres:// URL')
  const host = url.hostname.toLowerCase()
  if (!host || url.hash || [...url.searchParams].some(([k,v]) =>
    k !== 'sslmode' || !['disable','allow','prefer','require','verify-ca','verify-full'].includes(v))) {
    throw new Error('restore target cannot use connection overrides')
  }
  if (decodeURIComponent(String(dbUrl)).toLowerCase().includes(PRODUCTION_REF)) throw new Error('refusing to restore into the production project; restore into a new project or the local drill database instead')
  if (LOCAL_HOSTS.has(host)) return { host, local: true }
  if (!confirmHost || confirmHost.toLowerCase() !== host) throw new Error(`restore target ${host} is not local; repeat with --confirm-host ${host} to restore there`)
  return { host, local: false }
}

export function projectRefFromUrl(value) {
  const m = /^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/.exec(String(value || '').trim())
  return m ? m[1] : null
}

export function requireEnv(env, names) {
  const missing = names.filter((n) => !env[n] || !String(env[n]).trim())
  if (missing.length) {
    const error = new Error(`missing required settings: ${missing.join(', ')}`)
    error.missing = missing
    throw error
  }
}

export function formatBytes(n) {
  if (!Number.isFinite(n)) return '?'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let v = n
  let u = 0
  while (v >= 1024 && u < units.length - 1) { v /= 1024; u++ }
  return `${v.toFixed(u ? 1 : 0)} ${units[u]}`
}

// Compare today's row counts with the previous backup's and report tables
// that shrank sharply. Returns percentages only (counts stay private).
export function shrinkingTables(previous, current, { minDrop = 0.2, minRows = 10 } = {}) {
  const out = []
  for (const [table, before] of Object.entries(previous || {})) {
    const after = current[table] ?? 0
    if (before >= minRows && after < before * (1 - minDrop)) out.push({ table, dropPercent: Math.round((1 - after / before) * 100) })
  }
  return out.sort((a, b) => b.dropPercent - a.dropPercent)
}
