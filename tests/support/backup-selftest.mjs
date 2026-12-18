// Seeds and checks a local Supabase for .github/workflows/backup-selftest.yml.
//
//   node tests/support/backup-selftest.mjs seed  ENVFILE   files, buckets and a login in the "production" stand-in
//   node tests/support/backup-selftest.mjs check ENVFILE   the restored copy has the same files and the login works
//
// ENVFILE is the drill.env written by scripts/backup/local-supabase.sh.
// SELFTEST_PASSWORD (random per run) is the test login's password.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createStorageClient } from '../../scripts/backup/storage.mjs'

const [mode, envFile] = process.argv.slice(2)
const env = Object.fromEntries(readFileSync(envFile, 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
const api = env.DRILL_API_URL.replace(/\/+$/, '')
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(api)) throw new Error('Backup self-test requires a local Supabase')
const password = process.env.SELFTEST_PASSWORD
if (!password || password.length < 12) throw new Error('SELFTEST_PASSWORD must be set (12+ characters)')
const EMAIL = 'backup-selftest@example.invalid'

// Deterministic bytes so the check can recompute what was seeded.
function bytes(label, size) {
  const out = Buffer.alloc(size)
  let block = createHash('sha256').update(label).digest()
  for (let i = 0; i < size; i++) {
    if (i % 32 === 0 && i) block = createHash('sha256').update(block).digest()
    out[i] = block[i % 32]
  }
  return out
}

const BUCKETS = [{ id: 'selftest-photos', public: false }, { id: 'Globall Cloud', public: false }, { id: 'avatars-selftest', public: true }]
const FILES = [
  // Supabase Storage accepts only ASCII letters, digits and a few symbols
  // (spaces and brackets included) in object keys.
  { bucket: 'selftest-photos', path: 'GC-225/photo 1 (front).jpg', body: bytes('photo-1', 180_000), type: 'image/jpeg' },
  { bucket: 'selftest-photos', path: 'GC-225/nested/deeper/second photo.jpg', body: bytes('photo-2', 2_048), type: 'image/jpeg' },
  { bucket: 'Globall Cloud', path: 'docs/2026/invoice (1).pdf', body: bytes('invoice', 40_000), type: 'application/pdf' },
  { bucket: 'avatars-selftest', path: 'u1/me.png', body: bytes('avatar', 5_000), type: 'image/png' },
  { bucket: 'avatars-selftest', path: 'u2/me.png', body: bytes('avatar', 5_000), type: 'image/png' },
]
const sha = (b) => createHash('sha256').update(b).digest('hex')

const auth = (key) => (/^eyJ/.test(key) ? { apikey: key, authorization: `Bearer ${key}` } : { apikey: key })

async function call(method, path, key, body) {
  const res = await fetch(`${api}${path}`, { method, redirect: 'error', headers: { ...auth(key), 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
  const text = await res.text()
  return { status: res.status, json: (() => { try { return JSON.parse(text) } catch { return null } })() }
}

if (mode === 'seed') {
  const storage = createStorageClient({ url: api, key: env.DRILL_SERVICE_KEY })
  // Simulate legacy settings independently of the private restore client.
  for (const b of BUCKETS) {
    const created = await call('POST', '/storage/v1/bucket', env.DRILL_SERVICE_KEY, { name: b.id, ...b })
    if (created.status !== 200) throw new Error(`could not seed a local bucket: HTTP ${created.status}`)
  }
  const seeded = new Map((await storage.listBuckets()).map((b) => [b.id, b.public]))
  if (BUCKETS.some(b => seeded.get(b.id) !== b.public)) throw new Error('Local legacy bucket visibility fixture did not match')
  for (const f of FILES) await storage.upload(f.bucket, f.path, f.body, { contentType: f.type })
  const user = await call('POST', '/auth/v1/admin/users', env.DRILL_SERVICE_KEY, { email: EMAIL, password, email_confirm: true })
  if (user.status !== 200) throw new Error(`could not create the test login: HTTP ${user.status}`)
  console.log(`seeded ${BUCKETS.length} buckets, ${FILES.length} files and one login`)
} else if (mode === 'check') {
  const storage = createStorageClient({ url: api, key: env.DRILL_SERVICE_KEY })
  const problems = []
  for (const f of FILES) {
    const got = await storage.download(f.bucket, f.path).catch((e) => { problems.push(`${f.bucket}/${f.path}: ${e.message}`); return null })
    if (got && sha(got) !== sha(f.body)) problems.push(`${f.bucket}/${f.path}: bytes differ after restore`)
  }
  const buckets = new Map((await storage.listBuckets()).map((b) => [b.id, b]))
  for (const b of BUCKETS) if (buckets.get(b.id)?.public !== false) problems.push(`bucket ${b.id} missing or not private`)
  const login = await call('POST', '/auth/v1/token?grant_type=password', env.DRILL_ANON_KEY, { email: EMAIL, password })
  if (login.status !== 200 || !login.json?.access_token) problems.push(`the restored login could not sign in: HTTP ${login.status}`)
  if (problems.length) {
    console.error(`Restored copy differs from the original:\n - ${problems.join('\n - ')}`)
    process.exit(1)
  }
  console.log(`restored copy matches: ${FILES.length} files byte-for-byte, ${BUCKETS.length} private buckets, and the login signs in with its old password`)
} else {
  console.error('usage: backup-selftest.mjs seed|check ENVFILE')
  process.exit(2)
}
