// One-time installer for the owner's computer. No dependency installation.
// --check only inspects names. --apply adds missing secrets and runs the existing
// backup workflow once. Never pass a value on the command line, commit it, or
// print a subprocess response: this repository and its Actions logs are public.
import { spawnSync } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { BACKUP_KEYS, DEFAULT_BUCKET, PRODUCTION_REF, validateProductionSetting } from './lib.mjs'
import { createS3Client } from './s3.mjs'
import { createStorageClient } from './storage.mjs'

const repo = 'AliBlbas/Globall-Cloud'
const branch = 'Product'
const workflow = 'backup.yml'
const workflowUrl = `https://github.com/${repo}/actions/workflows/${workflow}`
const api = `repos/${repo}`
class SetupError extends Error {}

export function github(args, input, execute = spawnSync) {
  const env = { ...process.env, GH_HOST: 'github.com', GH_PROMPT_DISABLED: '1', NO_COLOR: '1' }
  for (const key of ['GH_DEBUG', 'DEBUG', 'GITHUB_DEBUG', 'GH_PAGER', ...BACKUP_KEYS]) delete env[key]
  const result = execute('gh', args, { env, input: input ?? '', encoding:'utf8', shell:false,
    windowsHide:true, timeout: 45000, stdio:['pipe','pipe','pipe'] })
  if (result.error?.code === 'ENOENT') throw new SetupError('GitHub CLI is required. Install it from https://cli.github.com/.')
  if (result.status !== 0) {
    const denied = /403|resource not accessible/i.test(result.stderr || '')
    if (args.includes('secret') || args.some(arg => arg.startsWith(api+'/actions/secrets'))) {
      throw new SetupError(`${denied ? 'GitHub 403. ' : ''}Run this on a trusted computer signed in to GitHub CLI with repository Actions secrets access. No secret values were printed.`)
    }
    throw new SetupError(`GitHub CLI could not complete this step. Check repository access and ${workflowUrl}`)
  }
  return result.stdout.trim()
}

function accountFromPages(gh) {
  try {
    const body = gh(['api',api+'/contents/.github/workflows/cloudflare-pages-deploy.yml?ref='+branch,'--jq','.content'])
    const source = Buffer.from(body,'base64').toString('utf8')
    const ids = new Set([...source.matchAll(/^\s*CLOUDFLARE_ACCOUNT_ID:\s*["']([a-f0-9]{32})["']\s*$/gmi)].map(match=>match[1]))
    if (ids.size === 1) return [...ids][0]
  } catch { /* Standalone bundles can take the R2 endpoint at the prompt. */ }
  return ''
}

export function normalizeInput(name, value) {
  if (name !== 'R2_ACCOUNT_ID') return value
  return /^https:\/\/([a-f0-9]{32})\.r2\.cloudflarestorage\.com\/?$/i.exec(value)?.[1] || value
}

async function hidden(name) {
  if (!process.stdin.isTTY || !process.stderr.isTTY || process.env.CI) {
    throw new SetupError('Use a private interactive terminal. Piped input, CI and log files are not supported.')
  }
  const output = new Writable({ write(_data,_encoding,callback) { callback() } })
  const terminal = createInterface({input:process.stdin,output,terminal:true,historySize:0})
  const abort = new AbortController()
  terminal.on('SIGINT',()=>abort.abort())
  terminal.on('close',()=>abort.abort())
  process.stderr.write(`${name} (hidden) > `)
  try {
    return await terminal.question('',{signal:abort.signal})
  } catch {
    throw new SetupError('Setup cancelled.')
  } finally {
    terminal.close()
    process.stderr.write('\n')
  }
}

// Only the designated providers receive signed reads. Never follow redirects
// with a credential, and never include remote responses in failure messages.
export async function checkProviders(values, fetchImpl = globalThis.fetch) {
  const send = (url,options) => fetchImpl(url,{...options,signal:AbortSignal.timeout(15000),redirect:'error'})
  if (values.R2_ACCOUNT_ID && values.R2_ACCESS_KEY_ID && values.R2_SECRET_ACCESS_KEY) {
    try {
      const s3 = createS3Client({endpoint:`https://${values.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,bucket:DEFAULT_BUCKET,
        accessKeyId:values.R2_ACCESS_KEY_ID,secretAccessKey:values.R2_SECRET_ACCESS_KEY,fetchImpl:send,attempts:1})
      await s3.list('status/setup-check/')
    } catch {
      throw new SetupError(`Cannot read ${DEFAULT_BUCKET}. Check the bucket and the new S3 access key pair. No settings changed.`)
    }
  }
  if (values.SUPABASE_SERVICE_ROLE_KEY) {
    try {
      const storage = createStorageClient({url:`https://${PRODUCTION_REF}.supabase.co`,key:values.SUPABASE_SERVICE_ROLE_KEY,
        fetchImpl:send,attempts:1})
      await storage.listBuckets()
    } catch {
      throw new SetupError('Cannot read Storage for this Supabase project. Check the dedicated secret key. No settings changed.')
    }
  }
}

const secretList = gh => new Set(gh(['api',api+'/actions/secrets?per_page=100','--paginate','--jq','.secrets[].name']).split(/\s+/))
const recent = gh => JSON.parse(gh(['api',`${api}/actions/workflows/${workflow}/runs?branch=${branch}&event=workflow_dispatch&per_page=10`,
  '--jq','[.workflow_runs[]|{id,status,conclusion,head_sha,actor:.actor.login}]']))

// Do not confuse a successful manual run without a restore drill, or a
// coincidental scheduled run, with the one we just requested.
async function runAndVerify(gh, log, wait) {
  const actor = gh(['api','user','--jq','.login'])
  const head = gh(['api',`${api}/commits/${branch}`,'--jq','.sha'])
  const existing = new Set(recent(gh).map(run => run.id))
  gh(['workflow','run',workflow,'--repo',repo,'--ref',branch,'-f','restore_drill=true','-f','verify_all_files=true'])
  log(`Requested one encrypted backup with full verification. ${workflowUrl}`)
  let id
  for (let i=0; i<30 && !id; i++) {
    await wait(3000)
    const found = recent(gh).filter(run=>!existing.has(run.id) && run.head_sha===head && run.actor===actor)
    if (found.length > 1) break
    id = found[0]?.id
  }
  if (!Number.isSafeInteger(id)) throw new SetupError(`The run could not be identified. Check existing runs before retrying. ${workflowUrl}`)
  const url = `https://github.com/${repo}/actions/runs/${id}`
  log(url)
  for (let i=0; i<400; i++) {
    const run = JSON.parse(gh(['api',`${api}/actions/runs/${id}`,'--jq','{status,conclusion}']))
    if (run.status === 'completed') {
      const jobs = JSON.parse(gh(['api',`${api}/actions/runs/${id}/jobs`,'--jq','[.jobs[]|{name,conclusion}]']))
      const required = ['Back up the database and every file','Restore drill on a throwaway database','Record the result and alert on failure']
      if (run.conclusion !== 'success' || !required.every(name=>jobs.some(job=>job.name===name && job.conclusion==='success'))) {
        throw new SetupError(`The backup or restore drill was not confirmed. Review ${url}`)
      }
      log('Backup, integrity checks and restore drill succeeded. The existing daily schedule is active.')
      return id
    }
    await wait(15000)
  }
  throw new SetupError(`Still waiting for a final result. Track ${url} before starting another run.`)
}

export async function configure({
  apply = false, gh = github, ask = hidden, check = checkProviders, account, log = console.log, wait = delay
} = {}) {
  const configured = secretList(gh)
  const needed = BACKUP_KEYS.filter(name=>!configured.has(name))
  const active = gh(['api',`${api}/actions/workflows/${workflow}`,'--jq','.state'])
  if (active !== 'active') throw new SetupError(`The daily workflow is not active. Review ${workflowUrl}`)
  log(`${repo} · ${branch} · ${DEFAULT_BUCKET} · 03:23 Erbil`)
  log(needed.length ? 'Missing settings · '+needed.join(', ') : 'All setting names are present. A full run is still required to verify them.')
  if (!apply) return {missing:needed}
  if (needed.includes('R2_ACCOUNT_ID') && account === undefined) account = accountFromPages(gh)
  const values = Object.create(null)
  for (const key of needed) {
    if (key === 'BACKUP_PASSPHRASE') {
      log('Keep a long, random passphrase in your password manager. For existing backups, use the original passphrase.')
    }
    const input = key === 'R2_ACCOUNT_ID' && account ? account : await ask(key)
    const value = normalizeInput(key,input)
    const error = validateProductionSetting(key,value)
    if (error) throw new SetupError(`${key} · ${error}. No settings changed.`)
    if (key === 'BACKUP_PASSPHRASE' && value !== await ask('Repeat BACKUP_PASSPHRASE')) {
      throw new SetupError('Passphrases differ. No settings changed.')
    }
    values[key] = value
  }
  if (needed.length) {
    await check(values)
    // An interrupted install can resume. Do not rotate an existing encryption
    // key, or replace any settings another administrator already supplied.
    for (const name of needed) {
      if (secretList(gh).has(name)) throw new SetupError(`${name} has just changed. Check the settings before resuming.`)
      gh(['secret','set',name,'--repo',repo],values[name])
      delete values[name]
      log(`Added ${name}`)
    }
  }
  const saved = secretList(gh)
  if (!BACKUP_KEYS.every(name=>saved.has(name))) throw new SetupError('Setup is incomplete. Run --check before retrying.')
  return {run:await runAndVerify(gh,log,wait)}
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  if (args.length > 1 || (args.length && !['--check','--apply'].includes(args[0]))) {
    console.error('Usage: node scripts/backup/setup.mjs [--check | --apply]')
    process.exitCode = 2
  } else {
    try {
      const result = await configure({apply:args[0] === '--apply'})
      if (result.missing?.length) process.exitCode = 1
    } catch (error) {
      console.error(error instanceof SetupError ? error.message : 'Setup could not finish. No private error details were printed.')
      process.exitCode = 1
    }
  }
}
