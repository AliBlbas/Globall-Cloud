// Backup system (scripts/backup): request signing against published AWS and
// botocore vectors, the pure helpers, and the whole CLI end to end against an
// in-memory R2 bucket, an in-memory Supabase Storage and a fake GitHub API.
// The real database dump and restore run in .github/workflows/backup-selftest.yml,
// which needs Docker.
import { execFile, spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createS3Client, signRequest, uriEncode, encodeKeyPath } from '../scripts/backup/s3.mjs'
import { createStorageClient, encodeObjectPath } from '../scripts/backup/storage.mjs'
import {
  BACKUP_KEYS, PRODUCTION_REF, validateProductionSetting,
  CRON_JOB_LINE, QUIET_OUTBOUND_SQL, assertRestoreTarget, createGpg, datePath, isStamp, keys, mapLimit, parseQualifiedName, planDataRestore,
  projectRefFromUrl, rowCounts, sanitizePsqlOutput, scanCopyBlocks, sha256Hex, shrinkingTables, stampOf,
} from '../scripts/backup/lib.mjs'
import { bundleDbdev, dbdevMeta, supplyLegacyDbdev } from '../scripts/backup/dbdev.mjs'
import { startFakeS3 } from './support/fake-s3.mjs'
import { startFakeStorage } from './support/fake-storage.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8')

let passed = 0
const failures = []
const check = (name, ok) => { if (ok) passed += 1; else failures.push(name) }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const throwsLike = (fn, re) => { try { fn(); return false } catch (e) { return re.test(e.message) } }

// ------------------------------------------------------------------ SigV4

const EMPTY = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
// AWS's own examples (S3 API reference, "Signature Calculations for the Authorization Header").
const awsCreds = { accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', region: 'us-east-1', date: new Date(Date.UTC(2013, 4, 24)) }
check('SigV4 matches the AWS documented GET object example',
  signRequest({ ...awsCreds, method: 'GET', host: 'examplebucket.s3.amazonaws.com', path: '/test.txt', headers: { range: 'bytes=0-9', 'x-amz-content-sha256': EMPTY, 'x-amz-date': '20130524T000000Z' }, payloadHash: EMPTY }).signature
    === 'f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41')
check('SigV4 matches the AWS documented list objects example',
  signRequest({ ...awsCreds, method: 'GET', host: 'examplebucket.s3.amazonaws.com', path: '/', query: { 'max-keys': '2', prefix: 'J' }, headers: { 'x-amz-content-sha256': EMPTY, 'x-amz-date': '20130524T000000Z' }, payloadHash: EMPTY }).signature
    === '34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7')

// The client's real requests, compared with botocore (the AWS SDK for Python)
// signing the same requests for an R2 endpoint.
const R2_ENDPOINT = 'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com'
const AUTH = 'AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE0000000001/20261214/auto/s3/aws4_request, SignedHeaders='
const botocore = {
  put: `${AUTH}content-type;host;if-none-match;x-amz-checksum-sha256;x-amz-content-sha256;x-amz-date;x-amz-meta-plain-sha256, Signature=2d55124a03e42ec34df6a2263a18622bc6ae6e8b89df078aa608d8936f22b2ae`,
  putOdd: `${AUTH}content-type;host;x-amz-checksum-sha256;x-amz-content-sha256;x-amz-date, Signature=cf18bf0d112e3e30de11ca06c0dc725ab880bf699015ac6d534e93325fa86d42`,
  list: `${AUTH}host;x-amz-content-sha256;x-amz-date, Signature=41a62731a377a535fdf1c2b33080989bdc26c3893a1c7f723054dcd2ab574ec7`,
  head: `${AUTH}host;x-amz-content-sha256;x-amz-date, Signature=121c3f9a9ba3e33fedd4f3800794708b53c41d261fddc5d6e9761e1989e03426`,
  get: `${AUTH}host;x-amz-content-sha256;x-amz-date, Signature=0558ac3a2e1b0740a6b4a9188fae1cbc8ff011291a0f42f9e414688e088b3699`,
}
const seen = []
const scripted = []
const fakeFetch = async (url, init) => {
  seen.push({ url, ...init })
  const next = scripted.shift()
  if (next) return next()
  return new Response(init.method === 'HEAD' ? null : '', { status: 200, headers: { 'content-length': '0' } })
}
const vectorClient = createS3Client({ endpoint: R2_ENDPOINT, bucket: 'globall-cloud-backups', accessKeyId: 'AKIDEXAMPLE0000000001', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY', fetchImpl: fakeFetch, now: () => new Date(Date.UTC(2026, 11, 14, 1, 23, 45)) })
await vectorClient.put('db/2026/12/14/20261214T012345Z/data.sql.gpg', 'hello backup \u0000\u0001 bytes', { ifNoneMatch: true, metadata: { 'plain-sha256': 'abc' } })
check('client PUT with checksum, If-None-Match and metadata is signed like botocore', seen.at(-1).headers.authorization === botocore.put)
await vectorClient.put('storage/test $file (1)+é/ملف.txt', 'x', { contentType: 'text/plain' })
check('client PUT of a key with spaces, brackets, plus and Arabic letters is signed like botocore', seen.at(-1).headers.authorization === botocore.putOdd)
check('the odd key is sent percent-encoded on the path', seen.at(-1).url === `${R2_ENDPOINT}/globall-cloud-backups/storage/test%20%24file%20%281%29%2B%C3%A9/%D9%85%D9%84%D9%81.txt`)
await vectorClient.head('storage/blobs/sha256/ab/abcdef.gpg')
check('client HEAD is signed like botocore', seen.at(-1).headers.authorization === botocore.head)
await vectorClient.get('status/runs/20261214T012345Z-ok.json')
check('client GET is signed like botocore', seen.at(-1).headers.authorization === botocore.get)
scripted.push(() => new Response('<ListBucketResult><IsTruncated>true</IsTruncated><NextContinuationToken>1/abc+def==~x y</NextContinuationToken><Contents><Key>a&amp;b</Key><Size>3</Size></Contents></ListBucketResult>'))
scripted.push(() => new Response('<ListBucketResult><IsTruncated>false</IsTruncated><Contents><Key>c</Key><Size>4</Size></Contents></ListBucketResult>'))
const listed = await vectorClient.list('db/2026/')
check('client list follows the continuation token, signed like botocore', seen.at(-1).headers.authorization === botocore.list)
check('client list decodes XML keys across pages', same(listed.map((i) => [i.key, i.size]), [['a&b', 3], ['c', 4]]))
check('URI encoding escapes the characters S3 needs escaped', uriEncode("a b!'()*~._-") === 'a%20b%21%27%28%29%2A~._-' && encodeKeyPath('a b/c+d') === 'a%20b/c%2Bd')
check('the R2 client has no delete method', !('delete' in vectorClient) && !/['"]DELETE['"]/.test(read('scripts/backup/s3.mjs')))

let attempts = 0
const flaky = createS3Client({ endpoint: R2_ENDPOINT, bucket: 'b', accessKeyId: 'a', secretAccessKey: 's', retryDelayMs: 1, fetchImpl: async () => (++attempts < 3 ? new Response('<Error><Code>SlowDown</Code></Error>', { status: 503 }) : new Response('ok')) })
check('the R2 client retries 503 and then succeeds', (await flaky.get('k')).toString() === 'ok' && attempts === 3)
attempts = 0
const denied = createS3Client({ endpoint: R2_ENDPOINT, bucket: 'b', accessKeyId: 'a', secretAccessKey: 's', retryDelayMs: 1, fetchImpl: async () => { attempts++; return new Response('<Error><Code>AccessDenied</Code></Error>', { status: 403 }) } })
check('the R2 client does not retry a 403 and names the error code', await denied.get('k').then(() => false, (e) => /403 AccessDenied/.test(e.message)) && attempts === 1)

// R2 checks bucket lock rules before If-None-Match: a locked key that already
// exists answers 409 ObjectLockedByBucketPolicy instead of 412.
for (const lock of [true, false]) {
  const creds = { bucket: 'lock-test', accessKeyId: 'AKIDLOCKTEST000000001', secretAccessKey: 'lock-test-secret' }
  const fake = await startFakeS3({ ...creds, lock })
  const client = createS3Client({ endpoint: fake.url, ...creds, retryDelayMs: 1 })
  const first = await client.put('db/k.gpg', 'original', { ifNoneMatch: true })
  const again = await client.put('db/k.gpg', 'replacement', { ifNoneMatch: true })
  const kept = (await client.get('db/k.gpg')).toString()
  check(`a write-once PUT on a key that exists reports "already there" and changes nothing (${lock ? 'locked bucket, 409' : 'no lock, 412'})`, first.created === true && again.created === false && kept === 'original')
  await fake.close()
}
const conflict = createS3Client({ endpoint: R2_ENDPOINT, bucket: 'b', accessKeyId: 'a', secretAccessKey: 's', retryDelayMs: 1, fetchImpl: async () => new Response('<Error><Code>OperationAborted</Code></Error>', { status: 409 }) })
check('any other 409 on a write-once PUT is still an error', await conflict.put('k', 'x', { ifNoneMatch: true }).then(() => false, (e) => /409 OperationAborted/.test(e.message)))

// ------------------------------------------------------------------ Storage client

const sentHeaders = []
const sc = (key) => createStorageClient({ url: 'https://abcdefghijklmnopqrst.supabase.co', key, fetchImpl: async (u, init) => { sentHeaders.push(init.headers); return new Response('[]') } })
await sc('sb_secret_abc').listBuckets()
await sc('eyJhbGciOi.fake.jwt').listBuckets()
check('a new-style secret key goes only in apikey; a JWT key is also sent as Bearer', !sentHeaders[0].authorization && sentHeaders[1].authorization === 'Bearer eyJhbGciOi.fake.jwt')
check('object paths are encoded per segment, bucket names with spaces included', encodeObjectPath('Globall Cloud', 'a b/ملف#1.jpg') === 'Globall%20Cloud/a%20b/%D9%85%D9%84%D9%81%231.jpg')

// Neither an R2 signature nor a Storage API key should follow an HTTP redirect.
// All traffic here stays on a throwaway loopback server using fake values.
let redirected = 0
const local = createServer((req,res) => {
  if (req.url === '/received') {
    redirected++
    res.writeHead(200);res.end('[]')
  } else { res.writeHead(307,{Location:'/received'});res.end() }
})
await new Promise(resolve=>local.listen(0,'127.0.0.1',resolve))
try {
  const url = 'http://127.0.0.1:'+local.address().port
  const r2 = createS3Client({endpoint:url,bucket:'b',accessKeyId:'a',secretAccessKey:'s',attempts:1})
  const storage = createStorageClient({url,key:'test-only',attempts:1})
  const settled = await Promise.allSettled([r2.get('k'),storage.listBuckets()])
  check('signed reads never follow redirects', redirected === 0 && settled.every(x=>x.status === 'rejected'))
} finally { await new Promise(resolve=>local.close(resolve)) }
const apiError = JSON.stringify({message:'path/PRIVATE-NAME.pdf'})
const privateStorage = createStorageClient({url:'https://example.invalid',key:'test-only',attempts:1,
  fetchImpl:async()=>new Response(apiError,{status:400})})
const privateR2 = createS3Client({endpoint:R2_ENDPOINT,bucket:'b',accessKeyId:'a',secretAccessKey:'s',attempts:1,
  fetchImpl:async()=>new Response('<Error><Code>PRIVATE-NAME</Code></Error>',{status:403})})
for (const [op,req] of [['read',privateStorage.download('b','PRIVATE-NAME.pdf')],['check',privateStorage.exists('b','PRIVATE-NAME.pdf')],['R2',privateR2.get('k')]]) {
  check(`${op} suppresses private data in provider error bodies`,await req.then(()=>false,e=>!e.message.includes('PRIVATE-NAME') && !!e.status))
}

const started = [], finished = []
const settledWorkers = await mapLimit([1,2,3,4],2,async value=>{
  started.push(value)
  if (value===1) throw new Error('transfer failed')
  await new Promise(resolve=>setTimeout(resolve,20))
  finished.push(value)
}).then(()=>false,e=>e.message==='transfer failed')
check('a failed transfer drains active workers and never starts a new one',
  settledWorkers && same(started,[1,2]) && same(finished,[2]))
check('zero workers cannot silently produce a partial result', await mapLimit([1],0,()=>null).then(()=>false,()=>true))

// ------------------------------------------------------------------ naming and parsing

const stamp = stampOf(new Date(Date.UTC(2026, 11, 14, 1, 23, 45, 678)))
check('backup stamps are compact UTC times', stamp === '20261214T012345Z' && isStamp(stamp) && !isStamp('2026-12-14') && datePath(stamp) === '2026/12/14')
check('backup keys are laid out by date', keys.dbFile(stamp, 'data.sql.gpg') === 'db/2026/12/14/20261214T012345Z/data.sql.gpg' && keys.storageManifest(stamp) === 'storage/manifests/2026/12/14/20261214T012345Z.json.gpg' && keys.legacyStorageManifest(stamp) === 'storage/manifests/2026/12/14/20261214T012345Z.json' && keys.blob('ab'.padEnd(64, '0')) === `storage/blobs/sha256/ab/${'ab'.padEnd(64, '0')}.gpg` && keys.run(stamp, 'ok') === 'status/runs/2026/12/14/20261214T012345Z-ok.json')
check('qualified names with quotes, dots and spaces parse', same(parseQualifiedName('"public"."Globall Cloud"'), ['public', 'Globall Cloud']) && same(parseQualifiedName('"a""b"."c.d"'), ['a"b', 'c.d']) && same(parseQualifiedName('auth.users'), ['auth', 'users']))

const dump = [
  'SET session_replication_role = replica;',
  'COPY "auth"."users" ("id", "email", "new_col") FROM stdin;',
  'u1\ta@example.invalid\tx',
  'u2\tb@example.invalid\t\\N',
  '\\.',
  'COPY "storage"."vector_indexes" ("id") FROM stdin;',
  '\\.',
  'COPY "public"."Globall Cloud" ("id", "note, with comma") FROM stdin;',
  '1\tSECRET-ROW-VALUE',
  '\\.',
  'COPY "public"."shipments" ("id", "code") FROM stdin;',
  '1\tGC-1',
  '\\.',
  'RESET ALL;',
].join('\n')
const blocks = scanCopyBlocks(dump.split('\n'))
check('COPY blocks are found with their columns and row counts', same(blocks.map((b) => [b.schema, b.table, b.columns, b.rows]), [['auth', 'users', ['id', 'email', 'new_col'], 2], ['storage', 'vector_indexes', ['id'], 0], ['public', 'Globall Cloud', ['id', 'note, with comma'], 1], ['public', 'shipments', ['id', 'code'], 1]]))
check('row counts never include row values', same(rowCounts(dump), { 'auth.users': 2, 'storage.vector_indexes': 0, 'public.Globall Cloud': 1, 'public.shipments': 1 }) && !JSON.stringify(blocks).includes('SECRET'))
check('a COPY block without its end marker is an error', throwsLike(() => scanCopyBlocks(['COPY "public"."t" ("a") FROM stdin;', '1']), /no end marker/))

const target = new Map([['auth.users', new Set(['id', 'email'])]])
const plan = planDataRestore(dump, target)
const emptyTable = name => `COPY "private"."${name}" ("id") FROM stdin;\n\\.\n`
const reviews = emptyTable('gc_organization_owner') + emptyTable('gc_access_history')
check('empty review tables still require checking privileges', planDataRestore(reviews, new Map()).hasReview === true)
const withWork = reviews + emptyTable('gc_work_events')
check('work reviews are additive, including empty history, and require both private review tables',
  planDataRestore(withWork, new Map()).hasWork && !planDataRestore(reviews, new Map()).hasWork &&
  !planDataRestore(emptyTable('gc_work_events'), new Map()).ok)
check('ordinary dumps do not trigger changes to access permissions', plan.hasReview === false && !plan.hasWork)
check('an incomplete private review cannot be loaded', !planDataRestore(emptyTable('gc_organization_owner'), new Map()).ok
  && !planDataRestore(emptyTable('gc_access_history'), new Map()).ok)
check('restore plan drops a managed column the target lacks and skips an empty managed table it lacks', plan.ok && same(plan.skipped, ['storage.vector_indexes']) && same(plan.droppedColumns, [{ table: 'auth.users', columns: ['new_col'], rows: 2 }]))
check('restore plan rewrites only that COPY and keeps app rows unchanged', plan.sql.includes('COPY "auth"."users" ("id", "email") FROM stdin;\nu1\ta@example.invalid\nu2\tb@example.invalid\n\\.') && plan.sql.includes('COPY "public"."Globall Cloud" ("id", "note, with comma") FROM stdin;\n1\tSECRET-ROW-VALUE\n\\.') && !plan.sql.includes('vector_indexes') && plan.sql.startsWith('SET session_replication_role = replica;') && plan.sql.endsWith('RESET ALL;'))
const lossy = planDataRestore(dump, new Map())
check('restore plan refuses when a managed table with rows has no home in the target', !lossy.ok && lossy.sql === null && lossy.errors.some((e) => e.startsWith('auth.users:')))
const withCron = [
  'SET session_replication_role = replica;',
  'COPY "cron"."job" ("jobid", "schedule", "command", "jobname", "active") FROM stdin;',
  '3\t0 3 * * *\tselect 1\tnightly\tt',
  '\\.',
  'COPY "cron"."job_run_details" ("runid", "jobid") FROM stdin;',
  '1\t3',
  '2\t3',
  '\\.',
  'COPY "public"."shipments" ("id", "code") FROM stdin;',
  '1\tGC-1',
  '\\.',
  `SELECT pg_catalog.setval('"cron"."jobid_seq"', 3, true);`,
  `SELECT pg_catalog.setval('"cron"."runid_seq"', 2, true);`,
  `SELECT pg_catalog.setval('"public"."shipments_id_seq"', 1, true);`,
  'RESET ALL;',
].join('\n')
const cronPlan = planDataRestore(withCron, new Map([['cron.job', new Set(['jobid'])]]))
check('restore plan never writes pg_cron tables or sequences (postgres may not on Supabase) and says what it left out', cronPlan.ok && !/"cron"/.test(cronPlan.sql) && cronPlan.sql.includes(`setval('"public"."shipments_id_seq"', 1, true)`) && cronPlan.sql.includes('COPY "public"."shipments" ("id", "code") FROM stdin;\n1\tGC-1\n\\.') && same(cronPlan.notRestored.map((n) => [n.table, n.rows]), [['cron.job', 1], ['cron.job_run_details', 2]]))
check('restore plan leaves a dump unchanged when the target matches', planDataRestore(dump, new Map([['auth.users', new Set(['id', 'email', 'new_col'])], ['storage.vector_indexes', new Set(['id'])]])).sql === dump)

const psqlErr = [
  'psql:/tmp/x/data.planned.sql:42: ERROR:  duplicate key value violates unique constraint "customers_phone_key"',
  'DETAIL:  Key (phone)=(07501234567) already exists.',
  'CONTEXT:  COPY customers, line 3: "17\tAhmad Karim\t07501234567"',
  'ERROR:  invalid input syntax for type uuid: "Ahmad Karim"',
  'some other noise with 07501234567',
].join('\n')
const clean = sanitizePsqlOutput(psqlErr)
check('psql errors keep the error and table but hide every value', clean.includes('duplicate key value violates unique constraint') && clean.includes('CONTEXT: COPY customers, line 3') && !/0750|Ahmad|Karim/.test(clean))

check('restore refuses the production project', throwsLike(() => assertRestoreTarget('postgresql://postgres.ahslifnthiwfkmaswjno:pw@aws-0-eu-central-1.pooler.supabase.com:5432/postgres'), /production/) && throwsLike(() => assertRestoreTarget('postgresql://postgres:pw@db.ahslifnthiwfkmaswjno.supabase.co:5432/postgres', { confirmHost: 'db.ahslifnthiwfkmaswjno.supabase.co' }), /production/))
check('restore allows the local drill database', assertRestoreTarget('postgresql://postgres:postgres@127.0.0.1:54322/postgres').local === true)
check('restore into another host needs that host named exactly', throwsLike(() => assertRestoreTarget('postgresql://u:p@db.newproject.example:5432/postgres'), /--confirm-host db\.newproject\.example/) && assertRestoreTarget('postgresql://u:p@db.newproject.example:5432/postgres', { confirmHost: 'db.newproject.example' }).local === false)
check('restore refuses something that is not a postgres URL', throwsLike(() => assertRestoreTarget('https://example.com'), /postgres/) && throwsLike(() => assertRestoreTarget('not a url'), /valid/))
check('project refs are read only from real Supabase URLs', projectRefFromUrl('https://abcdefghijklmnopqrst.supabase.co') === 'abcdefghijklmnopqrst' && projectRefFromUrl('https://evil.example/abcdefghijklmnopqrst.supabase.co') === null)
check('sharp shrinks are reported as percentages only', same(shrinkingTables({ 'public.a': 100, 'public.b': 100, 'public.c': 5, 'public.d': 50 }, { 'public.a': 70, 'public.b': 90, 'public.c': 0 }), [{ table: 'public.d', dropPercent: 100 }, { table: 'public.a', dropPercent: 30 }]))
check('a restore drill switches off pg_cron jobs through pg_cron and drops queued HTTP calls', /cron\.alter_job\(jobid, active := false\)/.test(QUIET_OUTBOUND_SQL) && !/UPDATE cron\.job/i.test(QUIET_OUTBOUND_SQL) && /DELETE FROM net\.http_request_queue/.test(QUIET_OUTBOUND_SQL))

check('local targets cannot change the destination through libpq options',
  ['host','hostaddr','user','service','options','dbname'].every(key => throwsLike(() => assertRestoreTarget('postgresql://u:p@localhost/test?'+key+'=other'), /overrides/)))
check('a production ref cannot be hidden with URL encoding', throwsLike(() => assertRestoreTarget('postgresql://postgres.%61hslifnthiwfkmaswjno:pw@localhost/postgres'), /production/))

// A TLE package is missing from a normal Supabase schema-only dump. The
// restored script must supply the right package privately and transactionally.
const dbdevDecl = 'CREATE EXTENSION IF NOT EXISTS "supabase-dbdev" WITH SCHEMA "public";'
const dbdevSchema = ['CREATE EXTENSION IF NOT EXISTS "pg_tle";',dbdevDecl,'CREATE TABLE "public"."demo" (id integer);'].join('\n')
const packageSource = `SELECT $_pgtle_i_$create schema dbdev;
create function dbdev.local_marker() returns text language sql as $$select 'PRIVATE-PACKAGE-BODY'::text$$;
$_pgtle_i_$`
const dbdevRecord = {schema:'public',version:'0.0.5',source:Buffer.from(packageSource).toString('hex')}
const packaged = bundleDbdev(dbdevSchema,JSON.stringify(dbdevRecord))
check('without a database package the schema is untouched', bundleDbdev('CREATE TABLE test(id int);','') === 'CREATE TABLE test(id int);')
check('the installer loads before the exact extension version and application DDL',
  packaged.indexOf('pgtle.install_extension(')>0 && packaged.indexOf('pgtle.install_extension(')<packaged.indexOf('CREATE EXTENSION IF NOT EXISTS "supabase-dbdev"') &&
  packaged.indexOf("VERSION '0.0.5'")<packaged.indexOf('CREATE TABLE') && !packaged.includes('PRIVATE-PACKAGE-BODY') && !/https?:|http_get|dbdev\.install\(/i.test(packaged))
check('the installed package carries a version and SHA-256 of the original wrapper',
  same(dbdevMeta(packaged),{version:'0.0.5',sha256:sha256Hex(packageSource)}) && dbdevMeta(dbdevSchema) === null)
const extensionsDecl = dbdevDecl.replace('"public"','"extensions"')
const migratedSchema = dbdevSchema.replace(dbdevDecl,extensionsDecl)
const extensionsRecord = {...dbdevRecord,schema:'extensions'}
const migratedBundle = bundleDbdev(migratedSchema,JSON.stringify(extensionsRecord))
check('the extension retains its exact schema with a consistent package before and after the move',
  same(dbdevMeta(migratedBundle),{...dbdevMeta(packaged),schema:'extensions'}) &&
  migratedBundle.includes('WITH SCHEMA "extensions" VERSION') &&
  migratedBundle.includes("AND extnamespace = 'extensions'::pg_catalog.regnamespace") &&
  !migratedBundle.includes('PRIVATE-PACKAGE-BODY'))
check('a schema change while dumping or a second unexpected declaration stops the backup',
  throwsLike(()=>bundleDbdev(migratedSchema,JSON.stringify(dbdevRecord)),/schema changed/) &&
  throwsLike(()=>bundleDbdev(dbdevSchema,JSON.stringify(extensionsRecord)),/schema changed/) &&
  throwsLike(()=>bundleDbdev(dbdevSchema+'\n'+extensionsDecl,JSON.stringify(dbdevRecord)),/matching/) &&
  throwsLike(()=>bundleDbdev(migratedSchema+'\n'+dbdevDecl.replace('public','anything'),JSON.stringify(extensionsRecord)),/matching/))
check('legacy recovery copies only the package, never the new namespace into an old set',
  supplyLegacyDbdev(dbdevSchema,migratedBundle,'0.0.5')===packaged &&
  supplyLegacyDbdev(migratedSchema,packaged,'0.0.5')===migratedBundle &&
  throwsLike(()=>supplyLegacyDbdev(migratedSchema,migratedBundle,'0.0.6'),/version/) &&
  throwsLike(()=>bundleDbdev(migratedSchema,JSON.stringify({...extensionsRecord,schema:'extensions;--'})),/metadata/))
check('missing, damaged and duplicate declarations are not silently skipped',
  [packaged,dbdevSchema+'\n'+dbdevDecl,dbdevDecl.replace('public','other'),''].every(schema=>
    throwsLike(()=>bundleDbdev(schema,JSON.stringify(dbdevRecord)),/matching/)) && throwsLike(()=>bundleDbdev(dbdevSchema,''),/matching/))
check('invalid package wrappers, schemas and versions never become SQL',
  [{schema:'other'},{source:null},{source:'abc'},{source:'5351'},{source:'0000'},{version:"0.0.5'; select 1"}].every(
    patch=>throwsLike(()=>bundleDbdev(dbdevSchema,JSON.stringify({...dbdevRecord,...patch})),/metadata|format/)))
check('a legacy set gets just the same verified version from the second dump',
  supplyLegacyDbdev(dbdevSchema,packaged+'\nCREATE TABLE donor_only(id int);','0.0.5')===packaged)
check('the legacy path refuses mismatched or damaged packages',
  throwsLike(()=>supplyLegacyDbdev(dbdevSchema,packaged,'0.0.4'),/version/) &&
  throwsLike(()=>supplyLegacyDbdev(dbdevSchema,packaged.replace(sha256Hex(packageSource),'0'.repeat(64)),'0.0.5'),/checksum/))
check('the dump reads only extension catalogs and the self-test checks the restored function',
  /pg_catalog\.pg_proc/.test(read('scripts/backup/dbdev.sql')) && !/\bfrom\s+(auth|public|storage|pgtle)\./i.test(read('scripts/backup/dbdev.sql')) &&
  read('scripts/backup/dump-db.sh').includes('"$here/dbdev.mjs"') &&
  read('tests/support/backup-selftest-check.sql').includes('dbdev.gc_selftest()'))

const reviewMetadata = read('scripts/backup/restored-access.sql')
check('restore authorization checks inspect metadata only and emit a single boolean',
  reviewMetadata.includes('pg_catalog.pg_class') && reviewMetadata.includes('pg_catalog.pg_proc') &&
  !/\b(?:from|join)\s+(?:auth|private|public|storage)\./i.test(reviewMetadata) &&
  reviewMetadata.match(/^\\echo .*$/gm)?.join('') === '\\echo :gc_private_access_ok')
const extrasSql = read('scripts/backup/managed-extras.sql')
const outboundSql = read('scripts/backup/outbound.sql')
check('extras.sql generator reads only catalogs (policies, triggers), never rows', /from pg_policy/.test(extrasSql) && /from pg_trigger/.test(extrasSql) && !/from\s+(auth|storage|public)\./i.test(extrasSql))
check('extras.sql makes pg_cron jobs again through pg_cron, switched off, only when pg_cron is there', /\\if :gc_has_cron/.test(extrasSql) && /'SELECT cron\.alter_job\(cron\.schedule\(%s\), database := nullif\(%L, current_database\(\)\), active := false\);/.test(extrasSql) && !/(insert into|update)\s+cron\./i.test(extrasSql) && extrasSql.trimEnd().endsWith("select '-- end of extras';"))
check('backed-up pg_cron jobs are counted by their extras.sql line, comments aside', ("SELECT cron.alter_job(cron.schedule('a', '* * * * *', 'select 1'), database := nullif('postgres', current_database()), active := false);\nSELECT cron.alter_job(cron.schedule('0 4 * * *', 'select 2'), database := nullif('postgres', current_database()), active := false);\n-- SELECT cron.alter_job(cron.schedule(".match(CRON_JOB_LINE) || []).length === 2)
check('extras.sql leaves database webhooks out', /fn\.nspname not in \('auth', 'storage', 'supabase_functions'\)/.test(extrasSql))
check('outbound.sql never reads Vault secret values and comments out every line', !/decrypted_secret|s\.secret\b/.test(outboundSql) && /E'\\n', E'\\n-- '/.test(outboundSql))

// ------------------------------------------------------------------ gpg

const hasGpg = spawnSync('gpg', ['--version']).status === 0
if (!hasGpg) {
  console.warn('Backup: gpg is not installed here; the encryption and CLI checks were SKIPPED (the backup workflow installs nothing: GitHub runners ship gpg).')
} else {
  check('a short passphrase is refused', throwsLike(() => createGpg('short'), /16 characters/))
  const gpg = createGpg('correct horse battery staple')
  const plain = Buffer.from('SECRET-ROW-VALUE '.repeat(500))
  const sealed = await gpg.encrypt(plain)
  check('gpg encrypts (no plaintext left) and decrypts back exactly', !sealed.includes(Buffer.from('SECRET-ROW-VALUE')) && sealed.length < plain.length && (await gpg.decrypt(sealed)).equals(plain))
  const tampered = Buffer.from(sealed)
  tampered[tampered.length - 5] ^= 0xff
  check('gpg refuses a tampered file', await gpg.decrypt(tampered).then(() => false, () => true))
  gpg.close()
  const other = createGpg('a different passphrase!!')
  check('gpg refuses the wrong passphrase', await other.decrypt(sealed).then(() => false, () => true))
  other.close()

  await runCliChecks()
}

// ------------------------------------------------------------------ CLI end to end

async function runCliChecks() {
  const work = mkdtempSync(join(tmpdir(), 'gc-backup-test-'))
  const R2 = { bucket: 'globall-cloud-backups', accessKeyId: 'AKIDTEST00000000000001', secretAccessKey: 'test-secret-key/with+chars' }
  const PASSPHRASE = 'test-passphrase-0123456789'
  const SERVICE_KEY = 'sb_secret_TESTKEY_0001'
  const s3 = await startFakeS3({ ...R2, pageSize: 3 })
  const storage = await startFakeStorage({
    key: SERVICE_KEY,
    buckets: [{ id: 'avatars', public: true }, { id: 'Globall Cloud' }, { id: 'customer-request-photos' }],
    files: [
      { bucket: 'avatars', path: 'u1/me.png', body: 'PNG-BYTES-1', contentType: 'image/png' },
      { bucket: 'avatars', path: 'u2/me.png', body: 'PNG-BYTES-1', contentType: 'image/png' },
      { bucket: 'Globall Cloud', path: 'docs/2026/invoice-ahmad.pdf', body: 'PDF SECRET-FILE-CONTENT', contentType: 'application/pdf' },
      { bucket: 'customer-request-photos', path: 'GC-225/صورة 1.jpg', body: Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]), contentType: 'image/jpeg' },
    ],
  })
  const restoreTarget = await startFakeStorage({ key: 'sb_secret_TARGET', buckets: [] })
  const issues = []
  const github = await startFakeGitHub(issues)
  const summaryFile = join(work, 'summary.md')
  const outputFile = join(work, 'output.txt')
  const baseEnv = {
    PATH: process.env.PATH, HOME: process.env.HOME || work, TMPDIR: tmpdir(),
    R2_ENDPOINT: s3.url, R2_BUCKET: R2.bucket, R2_ACCESS_KEY_ID: R2.accessKeyId, R2_SECRET_ACCESS_KEY: R2.secretAccessKey,
    BACKUP_PASSPHRASE: PASSPHRASE, SUPABASE_URL: storage.url, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY, SUPABASE_PROJECT_REF: 'testprojectref000000',
    GITHUB_STEP_SUMMARY: summaryFile, GITHUB_OUTPUT: outputFile, GITHUB_REPOSITORY: 'owner/repo', GITHUB_RUN_ID: '42', GITHUB_SERVER_URL: 'https://github.com',
    GITHUB_API_URL: github.url, GITHUB_TOKEN: 'ghs_TESTTOKEN',
  }
  let allLogs = ''
  const cli = (args, env = {}) => new Promise((resolve) => {
    execFile(process.execPath, [join(ROOT, 'scripts/backup/cli.mjs'), ...args], { env: { ...baseEnv, ...env }, timeout: 60000 }, (error, stdout, stderr) => {
      allLogs += stdout + stderr
      resolve({ code: error ? (error.code ?? 1) : 0, stdout, stderr })
    })
  })
  const objectKeys = (prefix) => [...s3.objects.keys()].filter((k) => k.startsWith(prefix)).sort()

  try {
    // ---- database sets
    const dir1 = join(work, 'dump1')
    writeDumpSet(dir1, { shipments: 12, outbox: 20 })
    const S1 = '20261210T002300Z'
    let r = await cli(['db-upload', '--dir', dir1, '--stamp', S1, '--anomaly-out', join(work, 'anomaly1.json')])
    check('db-upload succeeds', r.code === 0)
    const set1 = objectKeys(`db/2026/12/10/${S1}/`)
    check('db-upload writes five encrypted files, SHA256SUMS and the manifest', same(set1.map((k) => k.split('/').at(-1)), ['SHA256SUMS', 'data.sql.gpg', 'extras.sql.gpg', 'manifest.json', 'outbound.sql.gpg', 'roles.sql.gpg', 'schema.sql.gpg']))
    check('nothing readable is stored: no row values or SQL in R2', set1.filter((k) => k.endsWith('.gpg')).every((k) => { const b = s3.objects.get(k).body; return !b.includes(Buffer.from('SECRET-ROW-VALUE')) && !b.includes(Buffer.from('CREATE TABLE')) }))
    const manifest1 = JSON.parse(s3.objects.get(keys.dbFile(S1, 'manifest.json')).body)
    check('the manifest records row counts, managed policies and triggers, and no secrets', manifest1.row_counts['public.shipments'] === 12 && manifest1.managed.policies === 1 && manifest1.managed.triggers === 1 && manifest1.managed.cron_jobs === 1 && !JSON.stringify(manifest1).includes(PASSPHRASE) && !JSON.stringify(manifest1).includes('SECRET-ROW-VALUE'))
    check('db-upload reports the set to later steps', readFileSync(outputFile, 'utf8').includes(`db_set=${S1}`))
    r = await cli(['db-upload', '--dir', dir1, '--stamp', S1])
    check('a backup set is write-once: uploading the same stamp again fails', r.code !== 0 && /already exists/.test(r.stderr))

    const dir2 = join(work, 'dump2')
    writeDumpSet(dir2, { shipments: 3, outbox: 0 })
    const S2 = '20261211T002300Z'
    s3.failNext(2, 503)
    r = await cli(['db-upload', '--dir', dir2, '--stamp', S2, '--anomaly-out', join(work, 'anomaly2.json')])
    check('db-upload rides out two R2 503 errors', r.code === 0)
    const anomaly = JSON.parse(readFileSync(join(work, 'anomaly2.json'), 'utf8'))
    check('a table that lost most of its rows is flagged, as a percentage only', same(anomaly.tables, [{ table: 'public.shipments', dropPercent: 75 }]) && anomaly.previous === S1 && readFileSync(outputFile, 'utf8').includes('db_anomaly=true'))
    check('an outbox emptying itself is not flagged', !JSON.stringify(anomaly).includes('outbox'))

    // ---- storage sets
    const A = '20261211T002301Z'
    r = await cli(['storage-backup', '--stamp', A])
    check('storage-backup succeeds over buckets with spaces, folders and Arabic names', r.code === 0)
    const openManifest = async code => {
      const crypt = createGpg(PASSPHRASE)
      try {
        const item = s3.objects.get(keys.storageManifest(code))
        const plain = await crypt.decrypt(item.body)
        return JSON.parse(plain.toString('utf8'))
      } finally { crypt.close() }
    }
    const manifestA = await openManifest(A)
    const secured = s3.objects.get(keys.storageManifest(A))
    check('the Storage manifest hides file names, paths, customer identifiers and media types',
      secured.contentType === 'application/pgp-encrypted' && manifestA.version===2 &&
      !['GC-225','invoice-ahmad','avatars','image/png','صورة'].some(word=>secured.body.includes(word)) &&
      !s3.objects.has(keys.legacyStorageManifest(A)))
    check('an encrypted manifest is read back before success is reported',
      s3.requests.some(x=>x.method === 'GET' && x.path === '/' + R2.bucket + '/' + keys.storageManifest(A)))
    r = await cli(['storage-backup','--stamp',A])
    check('the same Storage set cannot be overwritten',r.code!==0 && /already exists/.test(r.stderr))

    const old = '20261211T002300Z'
    const legacy = {...manifestA,version:1,set:old}
    const addLegacy = manifest => s3.objects.set(keys.legacyStorageManifest(manifest.set),{
      ...secured,contentType:'application/json',body:Buffer.from(JSON.stringify(manifest))})
    addLegacy(legacy)
    r = await cli(['verify','--storage-set',old,'--blobs','all'])
    check('an old plaintext Storage manifest still verifies without modification', r.code===0)
    r = await cli(['restore-storage','--set',old,'--to-url',restoreTarget.url],{RESTORE_SUPABASE_KEY:'sb_secret_TARGET'})
    check('a legacy set can still be opened for restore', r.code===0 && /4 would be restored/.test(r.stdout))
    r = await cli(['storage-backup','--stamp',old])
    check('a new encrypted set cannot shadow an existing legacy set with the same stamp',r.code!==0 && /already exists/.test(r.stderr))
    const badOld = '20261211T002259Z'
    addLegacy({...legacy,set:badOld,objects:legacy.objects.map((o,i)=>i===0 ? {...o,path:'../PRIVATE-NAME.pdf'} : o)})
    r = await cli(['restore-storage','--set',badOld,'--to-url',restoreTarget.url,'--apply'],{RESTORE_SUPABASE_KEY:'sb_secret_TARGET'})
    check('unsafe paths in legacy metadata cannot trigger restore writes or appear in logs',
      r.code!==0 && !r.stderr.includes('PRIVATE-NAME') && restoreTarget.store.size===0)
    r = await cli(['verify','--storage-set',A,'--blobs','none'],{BACKUP_PASSPHRASE:'deliberately-wrong-private-passphrase'})
    check('the wrong passphrase fails even when blob sampling is off',r.code!==0 && /validation or decryption/.test(r.stderr))
    check('every file is in the Storage manifest', manifestA.objects.length === 4 && manifestA.totals.objects === 4 && manifestA.objects.some((o) => o.bucket === 'customer-request-photos' && o.path === 'GC-225/صورة 1.jpg'))
    check('identical files are stored once (content-addressed)', objectKeys('storage/blobs/').length === 3 && manifestA.totals.uploaded === 3)
    check('stored files are encrypted', objectKeys('storage/blobs/').every((k) => !s3.objects.get(k).body.includes(Buffer.from('SECRET-FILE-CONTENT'))))
    const B = '20261211T002302Z'
    r = await cli(['storage-backup', '--stamp', B])
    const manifestB = await openManifest(B)
    check('the next run uploads nothing when no file changed', r.code === 0 && manifestB.totals.uploaded === 0 && manifestB.totals.reused === 4 && objectKeys('storage/blobs/').length === 3)
    storage.put('Globall Cloud', 'docs/2026/invoice-ahmad.pdf', 'PDF SECRET-FILE-CONTENT v2', 'application/pdf')
    const C = '20261211T002303Z'
    r = await cli(['storage-backup', '--stamp', C])
    const manifestC = await openManifest(C)
    check('a changed file is uploaded as a new copy; the old copy stays', r.code === 0 && manifestC.totals.uploaded === 1 && objectKeys('storage/blobs/').length === 4)

    // ---- integrity
    r = await cli(['verify', '--db-set', 'latest', '--storage-set', 'latest', '--blobs', 'all'])
    check('verify downloads, decrypts and checks the latest sets', r.code === 0 && readFileSync(summaryFile, 'utf8').includes(`Database set ${S2}`) && readFileSync(summaryFile, 'utf8').includes(`Storage set ${C}`))
    r = await cli(['verify', '--db-set', S1, '--storage-set', A, '--blobs', 'sample:2'])
    check('verify can check an older set by its stamp', r.code === 0)

    // ---- fetch and restore
    const fetched = join(work, 'fetched')
    r = await cli(['fetch-db', '--set', 'latest', '--out', fetched])
    check('fetch-db restores the exact dump files', r.code === 0 && ['roles.sql', 'schema.sql', 'data.sql', 'extras.sql', 'outbound.sql'].every((f) => readFileSync(join(fetched, f)).equals(readFileSync(join(dir2, f)))))
    check('fetched files are private to the runner user', (statSync(fetched).mode & 0o077) === 0 && (statSync(join(fetched, 'data.sql')).mode & 0o077) === 0)

    r = await cli(['restore-db', '--dir', fetched, '--db-url', 'postgresql://postgres.ahslifnthiwfkmaswjno:pw@aws-0-eu-central-1.pooler.supabase.com:5432/postgres'])
    check('restore-db refuses the production database', r.code !== 0 && /production/.test(r.stderr))
    r = await cli(['restore-db', '--dir', fetched, '--db-url', 'postgresql://u:p@db.other.example:5432/postgres'])
    check('restore-db refuses another host unless it is confirmed', r.code !== 0 && /--confirm-host db\.other\.example/.test(r.stderr))

    // A stand-in psql: answers the column lookup and, with FAKE_EXTRAS_FAIL=1,
    // fails on extras.sql the way a dropped connection does (exit 2, no ERROR line).
    const fakeBin = join(work, 'fake-bin')
    mkdirSync(fakeBin)
    writeFileSync(join(fakeBin, 'psql'), [
      '#!/bin/sh',
      'case "$*" in',
      `  *--single-transaction*restored-access.sql*)`,
      `    case "$FAKE_WORK:$*" in`,
      `      1:*'private.gc_work_events'*'Private review already installed'*'schema.sql'*'REVOKE EXECUTE ON FUNCTION public.gc_owner_control(text,uuid,timestamptz,text), public.gc_work_queue(jsonb) FROM PUBLIC, anon, service_role'*) ;;`,
      `      1:*|*'schema.sql'*'public.gc_work_queue(jsonb)'*) exit 96 ;;`,
      `    esac`,
      `    case "$*" in *'Private review already installed'*'schema.sql'*'REVOKE EXECUTE ON FUNCTION public.gc_owner_control'*'gc_applying_restore=1'*'/scripts/backup/restored-access.sql'*'data.planned.sql'*) exit 0 ;; *) exit 98 ;; esac ;;`,
      `  *--single-transaction*) if [ "$FAKE_REQUIRE_REVIEW" = 1 ]; then exit 97; fi ;;`,
      `  *restored-access.sql*)`,
      `    case "$*" in *'BEGIN READ ONLY; SET LOCAL search_path=pg_catalog'*'/scripts/backup/restored-access.sql'*'ROLLBACK'*) ;; *) exit 99 ;; esac`,
      `    if [ "$FAKE_ACCESS" = failed ]; then echo 'ERROR: INTERNAL-COPY-DETAIL' >&2; exit 1; fi`,
      `    echo "$FAKE_ACCESS" ;;`,
      `  *pg_policy*) if [ "$FAKE_SHORT" = 1 ]; then echo 0; else printf '0\\t0\\t0\\t0\\n'; fi ;;`,
      `  *'count(*) from'*) printf 'public.shipments\\t1\\nprivate.gc_organization_owner\\t0\\nprivate.gc_access_history\\t1\\n' ;;`,
      `  *information_schema.columns*) printf 'auth.users\\tid\\nauth.users\\temail\\n' ;;`,
      `  *extras.sql*) if [ "$FAKE_EXTRAS_FAIL" = 1 ]; then echo 'psql: error: connection to server at "127.0.0.1", port 54322 failed: FATAL:  the database system is shutting down' >&2; exit 2; fi ;;`,
      'esac',
      'exit 0',
      '',
    ].join('\n'), { mode: 0o755 })
    const localDb = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
    const restoreDir = join(work, 'restore-copy')
    cpSync(fetched, restoreDir, { recursive: true })
    const restoreReport = () => JSON.parse(readFileSync(join(restoreDir, 'restore-report.json'), 'utf8'))
    r = await cli(['restore-db', '--dir', restoreDir, '--db-url', localDb], { PATH: `${fakeBin}:${process.env.PATH}` })
    check('restore-db succeeds when every psql step succeeds (stand-in psql)', r.code === 0 && restoreReport().extras_failed === false)
    r = await cli(['restore-db', '--dir', restoreDir, '--db-url', localDb], { PATH: `${fakeBin}:${process.env.PATH}`, FAKE_EXTRAS_FAIL: '1' })
    check('restore-db fails when extras.sql could not run to the end, even without an ERROR line', r.code !== 0 && existsSync(join(restoreDir,'restore-report.json')) && restoreReport().extras_failed === true
      && r.stderr.includes('extras.sql could not run to the end (psql exit 2)') && !r.stderr.includes('127.0.0.1'))

    const controlsDir = join(work, 'review-fixture')
    cpSync(fetched, controlsDir, { recursive:true })
    writeFileSync(join(controlsDir,'data.sql'),reviews)
    r = await cli(['restore-db','--dir',controlsDir,'--db-url',localDb], { FAKE_REQUIRE_REVIEW:'1', PATH: `${fakeBin}:${process.env.PATH}` })
    check('new review permissions are checked before importing rows in the same transaction',r.code === 0)
    writeFileSync(join(controlsDir,'data.sql'),withWork)
    r = await cli(['restore-db','--dir',controlsDir,'--db-url',localDb], { FAKE_WORK:'1', FAKE_REQUIRE_REVIEW:'1', PATH: `${fakeBin}:${process.env.PATH}` })
    check('only a work backup also strips template grants from the new queue wrapper before checking and copying',r.code === 0)
    const compareDir = join(work, 'check-copy')
    mkdirSync(compareDir)
    const compare = async (row_counts, access, report = {}, options = {}) => {
      writeFileSync(join(compareDir,'manifest.json'),JSON.stringify({set:'fixture',row_counts}))
      writeFileSync(join(compareDir,'restore-report.json'),JSON.stringify(report))
      return cli(['check-restore','--dir',compareDir,'--db-url',localDb],
        { PATH: `${fakeBin}:${process.env.PATH}`, FAKE_ACCESS: access, ...options })
    }
    const comparison = () => JSON.parse(readFileSync(join(compareDir,'check-report.json'),'utf8'))
    const both = {'private.gc_organization_owner':0,'private.gc_access_history':1}
    r = await compare({...both,'private.gc_work_events':0}, 't', {skipped:['private.gc_work_events']})
    check('a missing or skipped work register cannot pass the private comparison', r.code !== 0 && comparison().private_access === false)
    const earlier = {'public.shipments':1}
    r = await compare(earlier,'failed')
    check('old backups without the review tables remain verifiable', r.code === 0 && comparison().private_access === null)
    r = await compare(both,'t')
    check('check-restore validates privileges even with an empty appointment table', r.code === 0
      && comparison().private_access === true && r.stdout.includes('restored private access controls verified'))
    for (const state of ['f','failed','','t extra']) {
      r = await compare(both,state)
      check('closed restore result for an invalid access check ('+state+')',r.code !== 0 && comparison().private_access === false
        && r.stderr.includes('Private access controls') && !r.stdout.includes('restore check ok')
        && ![r.stdout,r.stderr,readFileSync(summaryFile,'utf8'),JSON.stringify(comparison())].join('').includes('INTERNAL-COPY-DETAIL'))
    }
    r = await compare({'private.gc_access_history':1},'t')
    check('a partial review schema cannot be counted as a legacy backup', r.code !== 0 && comparison().private_access === false)
    r = await compare(both,'t',{skipped:['private.gc_organization_owner']})
    check('skipped private tables cannot pass the review', r.code !== 0 && comparison().private_access === false)
    r = await compare(earlier,'t',{extras_failed:true})
    check('a previous failure to load extras prevents a successful comparison', r.code !== 0 && r.stderr.includes('applying policies'))
    r = await compare(earlier,'t',{},{FAKE_SHORT:'1'})
    check('incomplete managed-schema output cannot pass silently', r.code !== 0 && r.stderr.includes('incomplete policy'))

    const toTarget = ['restore-storage', '--set', 'latest', '--to-url', restoreTarget.url]
    r = await cli(toTarget, { RESTORE_SUPABASE_KEY: 'sb_secret_TARGET' })
    check('restore-storage without --apply only reports what it would do', r.code === 0 && /4 would be restored/.test(r.stdout) && restoreTarget.store.size === 0)
    restoreTarget.buckets.set('avatars', { id: 'avatars', public: true })
    restoreTarget.put('avatars', 'u1/me.png', 'NEWER-FILE-KEEP-ME', 'image/png')
    r = await cli([...toTarget, '--apply'], { RESTORE_SUPABASE_KEY: 'sb_secret_TARGET' })
    check('a public destination blocks the whole restore before any write', r.code !== 0 && r.stderr.includes('public bucket') &&
      restoreTarget.buckets.size === 1 && restoreTarget.buckets.get('avatars').public && restoreTarget.store.size === 1)
    restoreTarget.buckets.get('avatars').public = false
    r = await cli([...toTarget, '--apply'], { RESTORE_SUPABASE_KEY: 'sb_secret_TARGET' })
    const restored = (b, p) => restoreTarget.store.get(`${b}/${p}`)?.body.toString()
    check('restore-storage --apply puts back every missing file with its bytes and bucket', r.code === 0 && restoreTarget.store.size === 4 && restored('Globall Cloud', 'docs/2026/invoice-ahmad.pdf') === 'PDF SECRET-FILE-CONTENT v2' && restoreTarget.buckets.has('customer-request-photos'))
    check('restore-storage never overwrites a file that is already there', restored('avatars', 'u1/me.png') === 'NEWER-FILE-KEEP-ME')
    r = await cli([...toTarget, '--apply'], { RESTORE_SUPABASE_KEY: 'sb_secret_TARGET' })
    check('running restore-storage again changes nothing', r.code === 0 && /4 already present, 0 restored/.test(r.stdout))
    r = await cli(['restore-storage', '--set', 'latest', '--to-url', 'https://abcdefghijklmnopqrst.supabase.co', '--apply'], { RESTORE_SUPABASE_KEY: 'k' })
    check('restore-storage into a hosted project needs --confirm-target <ref>', r.code !== 0 && /--confirm-target abcdefghijklmnopqrst/.test(r.stderr))

    r = await cli(['restore-storage', '--set', 'latest', '--to-url', 'https://'+PRODUCTION_REF+'.supabase.co',
      '--confirm-target', PRODUCTION_REF, '--apply', '--after-db-restore'], { RESTORE_SUPABASE_KEY: 'k' })
    check('a database drill can never apply to production Storage', r.code !== 0 && /cannot target production/.test(r.stderr))

    const fresh = await startFakeStorage({ key: 'sb_secret_PRIVATE' })
    try {
      const freshRestore = (...extra) => cli(['restore-storage', '--set', 'latest', '--to-url', fresh.url, '--apply', '--bucket','avatars', ...extra], { RESTORE_SUPABASE_KEY: 'sb_secret_PRIVATE' })
      fresh.faults.leavePublic = true
      r = await freshRestore()
      check('a successful bucket create is verified before any upload',r.code !== 0 && r.stderr.includes('private restore destination') && !fresh.store.size)
      r = await freshRestore('--after-db-restore')
      check('a local privacy failure also prevents uploads',r.code !== 0 && r.stderr.includes('private restore destination') && !fresh.store.size)
      fresh.faults.leavePublic = false
      r = await freshRestore('--after-db-restore')
      check('a restored local legacy bucket is made private before copying anything',r.code === 0 && fresh.buckets.get('avatars').public === false && fresh.store.size === 2)
    } finally {
      await fresh.close()
    }

    // ---- restore-storage writes a file only once Storage has said it is missing
    const t2 = await startFakeStorage({ key: 'sb_secret_T2', buckets: [] })
    try {
      const toT2 = (...extra) => cli(['restore-storage', '--set', 'latest', '--to-url', t2.url, '--apply', ...extra], { RESTORE_SUPABASE_KEY: 'sb_secret_T2' })
      const t2File = (id) => t2.store.get(id)?.body.toString()
      const AVATAR = 'avatars/u1/me.png'
      const INVOICE = 'Globall Cloud/docs/2026/invoice-ahmad.pdf'
      t2.put('avatars', 'u1/me.png', 'NEWER-FILE-KEEP-ME', 'image/png')
      t2.faults.failGets.add(AVATAR)
      r = await toT2()
      check('when Storage cannot say whether a file is there, restore-storage leaves it untouched and fails', r.code !== 0
        && t2File(AVATAR) === 'NEWER-FILE-KEEP-ME' && r.stderr.includes('left untouched') && r.stdout.includes('1 file(s) could not be checked')
        && t2File(INVOICE) === 'PDF SECRET-FILE-CONTENT v2')
      check('old public bucket settings never recreate public access on a fresh target', t2.buckets.get('avatars').public === false)
      t2.faults.failGets.clear()

      // A file row without its file, as right after restore-db. Hosted Supabase answers "not found".
      t2.store.delete(INVOICE)
      t2.faults.rowsOnly.add(INVOICE)
      r = await toT2()
      check('a file row whose file Storage says is missing is filled in from the backup', r.code === 0 && t2File(INVOICE) === 'PDF SECRET-FILE-CONTENT v2' && t2File(AVATAR) === 'NEWER-FILE-KEEP-ME')

      // Supabase's local file backend answers 500 for the same case.
      t2.store.delete(INVOICE)
      t2.faults.rowsOnly.add(INVOICE)
      t2.faults.rowOnlyAnswer = 500
      r = await toT2()
      check('without --after-db-restore, a 500 is not taken for "missing"', r.code !== 0 && !t2.store.has(INVOICE) && t2.faults.rowsOnly.has(INVOICE) && r.stdout.includes('--after-db-restore'))
      const getsBefore = t2.gets.get(INVOICE)
      r = await toT2('--after-db-restore')
      check('a local drill restores the row and reads the new bytes back without overwriting an existing file', r.code !== 0
        && t2File(INVOICE) === 'PDF SECRET-FILE-CONTENT v2' && t2File(AVATAR) === 'NEWER-FILE-KEEP-ME'
        && r.stdout.includes(', 1 restored') && t2.gets.get(INVOICE) - getsBefore === 3
        && r.stderr.includes('a different existing file was left untouched'))
      t2.store.delete(AVATAR)
      r = await toT2('--after-db-restore')
      check('every file in the drill is downloaded from the restored copy and checksum matched',
        r.code === 0 && r.stdout.includes('4 file(s) matched SHA-256'))
      t2.store.delete(INVOICE)
      t2.faults.corruptReadBack.add(INVOICE)
      r = await toT2('--after-db-restore')
      check('a successful upload followed by a damaged download fails the drill without exposing a file name or content',
        r.code !== 0 && r.stderr.includes('restored file checksum mismatch') && !/ahmad|SIMULATED BAD COPY|SECRET-FILE-CONTENT/.test(r.stderr+r.stdout))
      t2.faults.corruptReadBack.clear()
    } finally {
      await t2.close()
    }

    // ---- history and alerts
    s3.failNext(1, 500)
    r = await cli(['record', '--stamp', S2, '--result', 'ok', '--db-set', S2, '--storage-set', C, '--backup', 'success', '--drill', 'success'])
    check('a run record is written to R2 history', r.code === 0 && s3.objects.has(keys.run(S2, 'ok')) && JSON.parse(s3.objects.get(keys.run(S2, 'ok')).body).run_url === 'https://github.com/owner/repo/actions/runs/42')
    r = await cli(['record', '--stamp', S2, '--result', 'ok', '--db-set', S2, '--storage-set', C, '--backup', 'success', '--drill', 'success'])
    check('a repeated status write confirms the original run', r.code===0 && r.stdout.includes('verified it'))
    r = await cli(['record', '--stamp', S2, '--result', 'ok', '--db-set', S1, '--storage-set', C, '--backup', 'success', '--drill', 'success'])
    check('a different run cannot claim a locked history record as its own',
      r.code!==0 && r.stderr.includes('Could not confirm') && JSON.parse(s3.objects.get(keys.run(S2, 'ok')).body).db_set===S2)
    r = await cli(['record','--stamp',S1,'--result','ok'],{R2_ACCESS_KEY_ID:''})
    check('a positive result requires confirmation from R2', r.code!==0 && !r.stdout.includes('recorded'))
    r = await cli(['record','--stamp',S1,'--result','failed'],{R2_ACCESS_KEY_ID:''})
    check('on a backup failure the separate alert step stays reachable even when R2 is off', r.code===0 && r.stderr.includes('Could not confirm'))
    r = await cli(['history'])
    check('history lists recorded runs', r.code === 0 && r.stdout.includes(`${S2}  ok`))

    r = await cli(['alert', '--result', 'failed', '--stage', 'restore-drill'])
    check('a failed run opens one labelled issue with the run link', r.code === 0 && issues.length === 1 && issues[0].labels.includes('backup-failure') && issues[0].body.includes('actions/runs/42') && issues[0].body.includes('_Generated by [Claude Code](https://claude.ai/code)_'))
    check('the failure issue is assigned to the repository owner, so GitHub notifies them', same(issues[0].assignees, ['owner']))
    r = await cli(['alert', '--result', 'failed'])
    check('a second failure comments on the open issue instead of opening another', r.code === 0 && issues.length === 1 && issues[0].comments.length === 1)
    r = await cli(['alert', '--result', 'ok', '--anomaly-file', join(work, 'anomaly2.json')])
    check('a success comments and closes the failure issue', r.code === 0 && issues[0].state === 'closed' && issues[0].comments.length === 2)
    check('a data shrink opens a separate warning issue with percentages only', issues.length === 2 && issues[1].labels.includes('backup-anomaly') && issues[1].body.includes('`public.shipments`: −75%') && !/\b12\b.*\b3\b/.test(issues[1].body))
    check('the data-shrink issue is assigned to the repository owner too', same(issues[1].assignees, ['owner']))
    r = await cli(['alert', '--result', 'failed'], { GITHUB_REPOSITORY_OWNER: 'an-organisation' })
    check('when the owner cannot be assigned, the failure issue still opens', r.code === 0 && issues.length === 3 && issues[2].labels.includes('backup-failure') && !issues[2].assignees && /could not assign issue #3/.test(r.stdout + r.stderr))

    // ---- settings check
    rmSync(summaryFile, { force: true })
    r = await cli(['preflight'], { R2_ACCOUNT_ID: '', SUPABASE_DB_URL: '', BACKUP_PASSPHRASE: 'short' })
    const pre = readFileSync(summaryFile, 'utf8')
    check('preflight names every missing secret and a weak passphrase', r.code !== 0 && pre.includes('`R2_ACCOUNT_ID`') && pre.includes('`SUPABASE_DB_URL`') && pre.includes('shorter than 16'))
    r = await cli(['preflight'], { R2_ACCOUNT_ID: '0123', SUPABASE_DB_URL: 'postgresql://postgres.ref:[YOUR-PASSWORD]@h:5432/postgres' })
    check('preflight catches the placeholder password', r.code !== 0 && /YOUR-PASSWORD/.test(r.stderr))
    r = await cli(['preflight'], { R2_ACCOUNT_ID: '0123', SUPABASE_DB_URL: 'postgresql://postgres.ref:pw@h:5432/postgres' })
    check('preflight passes with every setting present', r.code === 0)
    const slipEnv = { R2_ENDPOINT: '', R2_ACCOUNT_ID: '0123456789abcdef0123456789abcdef', SUPABASE_DB_URL: 'postgresql://postgres.abcdefghijklmnopqrst:pw@aws-0-eu-central-1.pooler.supabase.com:5432/postgres' }
    rmSync(summaryFile, { force: true })
    r = await cli(['preflight'], { ...slipEnv, R2_ACCOUNT_ID: 'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com', SUPABASE_DB_URL: 'postgresql://postgres:pw@db.abcdefghijklmnopqrst.supabase.co:5432/postgres', SUPABASE_SERVICE_ROLE_KEY: 'sb_publishable_PUBLICKEY01', R2_SECRET_ACCESS_KEY: `${R2.secretAccessKey}\n` })
    const slips = readFileSync(summaryFile, 'utf8')
    check('preflight names copy-paste slips without repeating the values', r.code !== 0
      && slips.includes('R2_ACCOUNT_ID must be only the 32-character account ID') && slips.includes('is the direct connection')
      && slips.includes('is a public (publishable/anon) key') && slips.includes('R2_SECRET_ACCESS_KEY contains a space or a line break')
      && !/0123456789abcdef|PUBLICKEY01|abcdefghijklmnopqrst/.test(slips + r.stdout + r.stderr) && !(slips + r.stderr).includes(R2.secretAccessKey))
    const anonJwt = [{ alg: 'HS256', typ: 'JWT' }, { iss: 'supabase', role: 'anon' }].map((part) => Buffer.from(JSON.stringify(part)).toString('base64url')).join('.') + '.signature'
    r = await cli(['preflight'], { ...slipEnv, SUPABASE_DB_URL: slipEnv.SUPABASE_DB_URL.replace(':5432/', ':6543/'), SUPABASE_SERVICE_ROLE_KEY: anonJwt })
    check('preflight asks for the Session pooler and refuses an anon key', r.code !== 0 && r.stderr.includes('Transaction pooler (port 6543)') && r.stderr.includes('publishable/anon'))
    const serviceJwt = [{ alg: 'HS256', typ: 'JWT' }, { iss: 'supabase', role: 'service_role' }].map((part) => Buffer.from(JSON.stringify(part)).toString('base64url')).join('.') + '.signature'
    r = await cli(['preflight'], slipEnv)
    check('preflight passes with a real-shaped account ID, the Session pooler and a secret key', r.code === 0)
    r = await cli(['preflight'], { ...slipEnv, SUPABASE_SERVICE_ROLE_KEY: serviceJwt })
    check('preflight still accepts a legacy service_role key', r.code === 0)

    const prodShape = { ...slipEnv, SUPABASE_PROJECT_REF: PRODUCTION_REF, SUPABASE_URL: `https://${PRODUCTION_REF}.supabase.co`,
      SUPABASE_DB_URL: slipEnv.SUPABASE_DB_URL.replace('abcdefghijklmnopqrst',PRODUCTION_REF).replace(':pw@',':local%23test@'),
      SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY, R2_ACCESS_KEY_ID:'a'.repeat(32), R2_SECRET_ACCESS_KEY:'b'.repeat(64) }
    r = await cli(['preflight'],prodShape)
    check('preflight accepts the correct project and credential formats without connecting',r.code === 0)
    const incorrect = {
      SUPABASE_DB_URL: [slipEnv.SUPABASE_DB_URL,prodShape.SUPABASE_DB_URL+'?host=elsewhere',prodShape.SUPABASE_DB_URL.replace('local%23test','%5BPASSWORD%5D'),
        prodShape.SUPABASE_DB_URL.replace('pooler.supabase.com','example.invalid'),prodShape.SUPABASE_DB_URL.replace('/postgres.','/admin.')],
      R2_SECRET_ACCESS_KEY: ['cfat_'+'x'.repeat(40), 'b'.repeat(63)],
      R2_ACCESS_KEY_ID: ['bad-id'],
      SUPABASE_SERVICE_ROLE_KEY: [serviceJwt,anonJwt,'sb_publishable_TEST'],
      BACKUP_PASSPHRASE: ['tiny\n'+'x'.repeat(32),'x'.repeat(30)+'\r','a\0b'+'y'.repeat(20)]
    }
    for (const [name,samples] of Object.entries(incorrect)) {
      check('unsafe '+name+' is rejected without echoing the supplied value',BACKUP_KEYS.includes(name) && samples.every(value => {
        const problem = validateProductionSetting(name,value)
        return problem && !problem.includes(value)
      }))
    }
    check('GnuPG cannot silently truncate a multiline encryption passphrase',throwsLike(()=>createGpg('tiny\n'+'d'.repeat(22)),/single line/))
    rmSync(summaryFile,{force:true})
    r = await cli(['preflight'],{...prodShape,SUPABASE_DB_URL:slipEnv.SUPABASE_DB_URL,BACKUP_PASSPHRASE:'unsafe\n'+'p'.repeat(28),R2_SECRET_ACCESS_KEY:'cfat_'+'m'.repeat(32)})
    const problem = readFileSync(summaryFile,'utf8') + r.stdout + r.stderr
    check('the production runner stops before dumping for an unrelated project, a multi-line secret or the wrong R2 token',
      r.code !== 0 && problem.includes('Session pooler for this project') && problem.includes('single line') && problem.includes('S3 secret access key') &&
      !/abcdefghijklmnopqrst|unsafe|pppppppp|cfat_|mmmmmmmmm/.test(problem))

    // A corrupt read-back fails the run, without an output claiming success.
    const damaged = '20261211T002304Z'
    s3.corruptNextPut(keys.storageManifest(damaged))
    r = await cli(['storage-backup','--stamp',damaged])
    check('read-back catches an altered Storage index before announcing success',
      r.code !== 0 && /read-back check/.test(r.stderr) && !readFileSync(outputFile,'utf8').includes('storage_set='+damaged))
    const recovered = '20261211T002305Z'
    r = await cli(['storage-backup','--stamp',recovered])
    check('a new run can safely rebuild a damaged previous index from source files',
      r.code===0 && /Rechecking all files/.test(r.stdout) && (await openManifest(recovered)).objects.length===4)
    const attempt = '20261211T002306Z'
    r = await cli(['storage-backup','--stamp',attempt],{BACKUP_PASSPHRASE:'incorrect-private-passphrase'})
    check('a wrong passphrase cannot silently reuse previous file blobs',
      r.code!==0 && !s3.objects.has(keys.storageManifest(attempt)) && !r.stderr.includes('incorrect-private-passphrase'))

    // ---- corruption is caught
    s3.corrupt(keys.dbFile(S1, 'data.sql.gpg'))
    r = await cli(['verify', '--db-set', S1, '--storage-set', 'none'])
    check('verify catches a damaged database file', r.code !== 0 && /data\.sql: encrypted file does not match its checksum/.test(r.stderr))
    const blobA = manifestA.objects.find((o) => o.bucket === 'customer-request-photos').blob
    s3.corrupt(blobA)
    r = await cli(['verify', '--db-set', 'none', '--storage-set', A, '--blobs', 'all'])
    check('verify catches a damaged Storage file', r.code !== 0 && /customer-request-photos failed decryption/.test(r.stderr))

    addLegacy({...legacy,set:B})
    s3.corrupt(keys.storageManifest(B))
    r = await cli(['verify','--storage-set',B,'--blobs','none'])
    check('a damaged encrypted manifest never falls back to plaintext', r.code!==0 && /validation or decryption/.test(r.stderr))
    const copy = s3.objects.get(keys.storageManifest(recovered))
    s3.objects.set(keys.storageManifest(recovered),secured)
    r = await cli(['verify','--storage-set','latest','--blobs','none'])
    check('a correctly encrypted manifest from the wrong date is rejected', r.code!==0 && /validation or decryption/.test(r.stderr))
    s3.objects.set(keys.storageManifest(recovered),copy)

    // ---- safety of the logs and the bucket
    check('the R2 bucket never received a DELETE', s3.requests.every((q) => q.method !== 'DELETE'))
    check('no log line shows a secret, a row value or a file name', ![PASSPHRASE, SERVICE_KEY, R2.secretAccessKey, 'SECRET-ROW-VALUE', 'SECRET-FILE-CONTENT', 'invoice-ahmad', 'صورة', 'ghs_TESTTOKEN'].some((s) => allLogs.includes(s)))
  } finally {
    await Promise.all([s3.close(), storage.close(), restoreTarget.close(), github.close()])
    rmSync(work, { recursive: true, force: true })
  }
}

function writeDumpSet(dir, { shipments, outbox }) {
  mkdirSync(dir, { recursive: true })
  const rows = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1)).join('\n') + (n ? '\n' : '')
  writeFileSync(join(dir, 'roles.sql'), 'SET default_transaction_read_only = off;\nRESET ALL;\n')
  writeFileSync(join(dir, 'schema.sql'), 'CREATE TABLE IF NOT EXISTS "public"."shipments" ("id" integer PRIMARY KEY, "code" text);\nCREATE TABLE IF NOT EXISTS "public"."notification_outbox" ("id" integer);\n')
  writeFileSync(join(dir, 'data.sql'), [
    'SET session_replication_role = replica;',
    'COPY "auth"."users" ("id", "email") FROM stdin;',
    'u1\tSECRET-ROW-VALUE@example.invalid',
    '\\.',
    'COPY "public"."shipments" ("id", "code") FROM stdin;',
    rows(shipments, (i) => `${i}\tGC-${i}`) + '\\.',
    'COPY "public"."notification_outbox" ("id") FROM stdin;',
    rows(outbox, (i) => `${i}`) + '\\.',
    'RESET ALL;',
    '',
  ].join('\n'))
  writeFileSync(join(dir, 'extras.sql'), `DROP POLICY IF EXISTS "p" ON "storage"."objects";\nCREATE POLICY "p" ON "storage"."objects" AS PERMISSIVE FOR SELECT TO "authenticated" USING (true);\n\nDROP TRIGGER IF EXISTS "t" ON "auth"."users";\nCREATE TRIGGER t AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION private.link();\n\n-- pg_cron jobs, made again SWITCHED OFF.\nSELECT cron.alter_job(cron.schedule('nightly', '0 3 * * *', 'select 1'), database := nullif('postgres', current_database()), active := false);\n-- end of extras\n`)
  writeFileSync(join(dir, 'outbound.sql'), '-- reference only\n')
}

function startFakeGitHub(issues) {
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null
    const json = (status, value) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)) }
    if (req.headers.authorization !== 'Bearer ghs_TESTTOKEN') return json(401, {})
    const url = new URL(req.url, 'http://x')
    if (url.pathname === '/repos/owner/repo/labels' && req.method === 'POST') return json(issues.labels?.has(body.name) ? 422 : 201, ((issues.labels ||= new Set()).add(body.name), {}))
    if (url.pathname === '/repos/owner/repo/issues' && req.method === 'GET') return json(200, issues.filter((i) => i.state === 'open' && i.labels.includes(url.searchParams.get('labels'))))
    if (url.pathname === '/repos/owner/repo/issues' && req.method === 'POST') { const issue = { number: issues.length + 1, state: 'open', comments: [], ...body }; issues.push(issue); return json(201, issue) }
    let m = /^\/repos\/owner\/repo\/issues\/(\d+)\/comments$/.exec(url.pathname)
    if (m && req.method === 'POST') { issues[m[1] - 1].comments.push(body.body); return json(201, {}) }
    m = /^\/repos\/owner\/repo\/issues\/(\d+)\/assignees$/.exec(url.pathname)
    if (m && req.method === 'POST') {
      // Like GitHub for a login that can't be assigned here: the call fails.
      if (!body.assignees.every((a) => a === 'owner')) return json(500, {})
      const issue = issues[m[1] - 1]
      issue.assignees = [...new Set([...(issue.assignees || []), ...body.assignees])]
      return json(201, issue)
    }
    m = /^\/repos\/owner\/repo\/issues\/(\d+)$/.exec(url.pathname)
    if (m && req.method === 'PATCH') { Object.assign(issues[m[1] - 1], body); return json(200, issues[m[1] - 1]) }
    return json(404, {})
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => server.close(r)) })))
}

// A fresh runner can already have outbound connections using Docker's
// default Supabase ports. Simulate the CLI contract, without using Docker.
{
  const work = mkdtempSync(join(tmpdir(), 'gc-drill-runner-'))
  try {
    writeFileSync(join(work, 'npx'), `#!/usr/bin/env bash
set -eu
echo "$3 \${SUPABASE_API_PORT:-default} \${SUPABASE_DB_PORT:-default}" >> attempts
case "$3" in
  init) mkdir supabase ;;
  start)
    echo "private-local-output"
    case "$CASE" in
      other) echo "container failed health check" >&2; exit 1 ;;
      busy-api) if [ "$SUPABASE_API_PORT" = 15421 ]; then echo "Bind for 0.0.0.0:$SUPABASE_API_PORT failed: port is already allocated" >&2; exit 1; fi ;;
      busy-db|busy-all)
        if [ "$SUPABASE_DB_PORT" != 17422 ] || [ "$CASE" = busy-all ]; then
          echo "failed to bind host port for 0.0.0.0:$SUPABASE_DB_PORT:172.18.0.2:5432/tcp: address already in use" >&2
          exit 1
        fi ;;
    esac ;;
  stop) [ "$4" = --no-backup ] ;;
  status)
    db="127.0.0.1:\${SUPABASE_DB_PORT:-54322}"
    api="127.0.0.1:\${SUPABASE_API_PORT:-54321}"
    if [ "$CASE" = wrong-db ]; then db="remote.example:5432"; fi
    if [ "$CASE" = wrong-api ]; then api="127.0.0.1:54321"; fi
    echo "DRILL_API_URL=\\"http://$api\\""
    echo "DRILL_DB_URL=\\"postgresql://postgres:postgres@$db/postgres\\""
    echo 'DRILL_SERVICE_KEY="local.mock-service"'
    if [ "$CASE" != missing ]; then echo 'DRILL_ANON_KEY="local.mock-anon"'; fi
    if [ "$CASE" = duplicate ]; then echo 'DRILL_API_URL=http://remote.example'; fi
    if [ "$CASE" = unsafe ]; then echo 'DRILL_ANON_KEY=$(false)'; fi ;;
  *) exit 1 ;;
esac
`, { mode: 0o700 })
    const run = (mode, action = 'start-ci') => {
      const dir = join(work, mode, 'drill')
      const result = spawnSync('bash', [join(ROOT, 'scripts/backup/local-supabase.sh'), action, dir], {
        encoding: 'utf8', timeout: 10000, env: { PATH: `${work}:${process.env.PATH}`, CASE: mode, RUNNER_TEMP: join(work, mode) },
      })
      const file = join(dir, 'drill.env')
      return { status: result.status, output: result.stdout + result.stderr,
        calls: readFileSync(join(dir, 'attempts'), 'utf8').trim().split('\n'),
        env: existsSync(file) ? readFileSync(file, 'utf8') : '', mode: existsSync(file) ? statSync(file).mode & 0o777 : 0 }
    }
    const clean = run('free')
    check('the drill uses a matched pair outside the common ephemeral range', clean.status === 0 &&
      clean.env.includes('@127.0.0.1:15422/postgres') && clean.env.includes('DRILL_API_URL=http://127.0.0.1:15421'))
    check('runner keys stay out of the log and status file is private', clean.mode === 0o600 && !/private-local-output|local\.mock/.test(clean.output))
    check('a second runner start refuses to replace an existing project', run('free').status === 1)
    const dbBusy = run('busy-db')
    check('database bind failures restart only the empty stack, then use the last pair', dbBusy.status === 0 &&
      dbBusy.env.includes('@127.0.0.1:17422/postgres') && dbBusy.env.includes('DRILL_API_URL=http://127.0.0.1:17421') &&
      same(dbBusy.calls.map(s => s.split(' ')[0]), ['init','start','stop','start','stop','start','status']))
    const apiBusy = run('busy-api')
    check('API bind failures also move the database and its check to the same pair', apiBusy.status === 0 &&
      apiBusy.env.includes('127.0.0.1:16421') && apiBusy.env.includes('127.0.0.1:16422'))
    const full = run('busy-all')
    check('bounded attempts leave no drill URL on failure', full.status === 1 && !full.env && full.calls.filter(s => s.startsWith('start ')).length === 3)
    const other = run('other')
    check('an unrelated startup error is not retried', other.status === 1 && !other.env && other.calls.length === 2)
    for (const mode of ['wrong-db','wrong-api','missing','duplicate','unsafe']) {
      const bad = run(mode)
      check(`invalid or mismatched CLI status is refused (${mode})`, bad.status === 1 && !bad.env && !bad.output.includes('local.mock'))
    }
    const manual = run('manual', 'start')
    check('manually started stacks keep their configured ports', manual.status === 0 && manual.env.includes('127.0.0.1:54322'))
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

// ------------------------------------------------------------------ workflow wiring

const wf = existsSync(join(ROOT, '.github/workflows/backup.yml')) ? read('.github/workflows/backup.yml') : ''
const selftest = existsSync(join(ROOT, '.github/workflows/backup-selftest.yml')) ? read('.github/workflows/backup-selftest.yml') : ''
check('the backup workflow exists and runs daily and on demand', /schedule:\s*\n\s*- cron: '\d+ \d+ \* \* \*'/.test(wf) && wf.includes('workflow_dispatch:'))
check('backup runs never overlap', /concurrency:\s*\n\s*group: backup-r2\s*\n\s*cancel-in-progress: false/.test(wf))
check('every action in the backup workflows is pinned to a commit', [...(wf + selftest).matchAll(/uses:\s*(\S+)/g)].every((m) => /@[0-9a-f]{40}$/.test(m[1])))
check('the workflow masks the database password before any step can print it', wf.includes('::add-mask::') && wf.indexOf('::add-mask::') < wf.indexOf('dump-db.sh') && wf.indexOf('::add-mask::') < wf.indexOf('preflight'))
check('only the backup job holds production credentials; the drill can only read the backup', (() => {
  const drill = wf.slice(wf.indexOf('  restore-drill:'), wf.indexOf('  report:'))
  const report = wf.slice(wf.indexOf('  report:'))
  return drill.length > 100 && !/SUPABASE_DB_URL|SUPABASE_SERVICE_ROLE_KEY/.test(drill + report) && !/BACKUP_PASSPHRASE/.test(report)
})())
check('no workflow step puts event text straight into a shell command', ![...(wf + selftest).matchAll(/run: [^\n]*\$\{\{/g)].length && !/\$\{\{ *github\.event\.(issue|pull_request|comment|head_commit)/.test(wf + selftest))
check('the workflow never echoes commands (set -x)', !/set -[a-z]*x/.test(wf + selftest))
check('both drills fill in the file rows that restore-db brought back (--after-db-restore)', /restore-storage[^\n]*--after-db-restore/.test(wf) && /restore-storage[^\n]*--after-db-restore/.test(selftest))
check('both drills restore and compare only on the confirmed runner database', [wf, selftest].every(text => {
  const target = text.slice(text.indexOf('local-supabase.sh start-ci "$RUNNER_TEMP/drill"'))
  return target.includes('. "$RUNNER_TEMP/drill/drill.env"') && !text.includes(':54322/') &&
    ['restore-db', 'check-restore'].every(cmd => target.includes(`cli.mjs ${cmd} --dir "$RUNNER_TEMP/restore" --db-url "$DRILL_DB_URL"`)) &&
    !/restore-db[^\n]*SUPABASE_DB_URL/.test(text)
}))
check('failures open a GitHub issue and every run is recorded', /alert --result/.test(wf) && /record --stamp/.test(wf) && /issues: write/.test(wf))
check('the self-test runs on backup changes without any secrets', /pull_request:/.test(selftest) && selftest.includes('scripts/backup/**') && !/secrets\./.test(selftest))
const ls = readdirSync(join(ROOT, 'scripts/backup')).sort()
check('the backup scripts are all in place', same(ls, ['check-dbdev-access.sql', 'cli.mjs', 'dbdev.mjs', 'dbdev.sql', 'dump-db.sh', 'lib.mjs', 'local-supabase.sh', 'managed-extras.sql', 'outbound.sql', 'restored-access.sql', 's3.mjs', 'setup.mjs', 'storage.mjs']))
const dbdevAccess = read('scripts/backup/check-dbdev-access.sql').replace(/--.*$/gm, '').trim()
check('the documented dbdev check is a single metadata query covering all four API roles',
  /^with\s/i.test(dbdevAccess) && /^[^;]+;$/.test(dbdevAccess)
  && !/\b(?:alter|create|drop|revoke|grant|delete|insert|update|truncate|prosrc|pg_get_functiondef)\b/i.test(dbdevAccess)
  && ["'anon'", "'authenticated'", "'authenticator'", "'service_role'", 'has_schema_privilege', 'has_function_privilege', 'installer_invoker', 'operator_has_owner_rights'].every(k => dbdevAccess.includes(k))
  && read('docs/BACKUP-RUNBOOK.md').includes('../scripts/backup/check-dbdev-access.sql'))
check('the dump uses the official Supabase CLI and checks its output', /db dump --remote="\$SUPABASE_DB_URL" --role-only/.test(read('scripts/backup/dump-db.sh')) && /--data-only --use-copy/.test(read('scripts/backup/dump-db.sh')) && /set -euo pipefail/.test(read('scripts/backup/dump-db.sh')) && /umask 077/.test(read('scripts/backup/dump-db.sh')))
check('the runbook explains setup, restore and failures', existsSync(join(ROOT, 'docs/BACKUP-RUNBOOK.md')) && ['## Setup', '## Restore', 'When a backup fails'].every((h) => read('docs/BACKUP-RUNBOOK.md').includes(h)))

if (failures.length) {
  console.error(`Backup: ${failures.length} check(s) failed:\n - ${failures.join('\n - ')}`)
  process.exit(1)
}
console.log(`Backup: ${passed} checks passed${hasGpg ? '' : ' (encryption and CLI checks skipped: no gpg)'}`)
