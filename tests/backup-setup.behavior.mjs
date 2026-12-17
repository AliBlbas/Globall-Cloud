// No network, CLI credentials or live backup. The fake GitHub API records call
// shapes, never the values passed through stdin.
import assert from 'node:assert/strict'
import { BACKUP_KEYS, PRODUCTION_REF } from '../scripts/backup/lib.mjs'
import { configure, github, checkProviders, normalizeInput } from '../scripts/backup/setup.mjs'

const fakeStorageKey = 'sb_secret_' + 'fixture'.repeat(5)
const fixture = {
  R2_ACCOUNT_ID: '1'.repeat(32), R2_ACCESS_KEY_ID: '2'.repeat(32), R2_SECRET_ACCESS_KEY: '3'.repeat(64),
  SUPABASE_DB_URL: `postgresql://postgres.${PRODUCTION_REF}:only%23test@aws-0-test.pooler.supabase.com:5432/postgres`,
  SUPABASE_SERVICE_ROLE_KEY: fakeStorageKey, BACKUP_PASSPHRASE: 'test-only-in-memory-backup-password'
}
const endpoint = `https://${fixture.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`
assert.equal(normalizeInput('R2_ACCOUNT_ID',endpoint),fixture.R2_ACCOUNT_ID)
assert.notEqual(normalizeInput('R2_ACCOUNT_ID',endpoint+'.example.org'),fixture.R2_ACCOUNT_ID)
assert.notEqual(normalizeInput('R2_ACCOUNT_ID',endpoint+'/other-bucket'),fixture.R2_ACCOUNT_ID)
const calls = []
await checkProviders(fixture,async (url,options)=>{
  assert.equal(options.redirect,'error')
  assert.equal(options.method,'GET')
  calls.push(new URL(url).origin)
  if (url.startsWith(endpoint+'/globall-cloud-backups?')) {
    assert.ok(options.headers.authorization.startsWith('AWS4-HMAC-SHA256 '))
    assert.ok(!JSON.stringify(options).includes(fixture.R2_SECRET_ACCESS_KEY))
    assert.ok(!options.headers.apikey)
    return new Response('<ListBucketResult></ListBucketResult>',{status:200})
  }
  assert.equal(url,`https://${PRODUCTION_REF}.supabase.co/storage/v1/bucket`)
  assert.equal(options.headers.apikey,fixture.SUPABASE_SERVICE_ROLE_KEY)
  return Response.json([])
})
assert.deepEqual(calls,[endpoint,`https://${PRODUCTION_REF}.supabase.co`])
await assert.rejects(checkProviders(fixture,async ()=>new Response(fixture.R2_SECRET_ACCESS_KEY,{status:403})),
  err=>err.message.includes('Cannot read') && !err.message.includes(fixture.R2_SECRET_ACCESS_KEY))

const probe = (args,exec)=>github(args,fixture.BACKUP_PASSPHRASE,exec)
assert.throws(()=>probe(['api','repos/AliBlbas/Globall-Cloud/actions/secrets'],(command,args,opts)=>{
  assert.equal(command,'gh')
  assert.ok(!JSON.stringify(args).includes(fixture.BACKUP_PASSPHRASE))
  assert.equal(opts.shell,false)
  assert.equal(opts.input,fixture.BACKUP_PASSPHRASE)
  assert.equal(opts.env.GH_HOST,'github.com')
  assert.ok(!opts.env.GH_DEBUG)
  return {status:1,stderr:'403 '+fixture.BACKUP_PASSPHRASE}
}),err=>err.message.includes('403') && !err.message.includes(fixture.BACKUP_PASSPHRASE))

function model({configured=[],active=true,drill='success',changeOnRead=false}={}) {
  const names = new Set(configured), added = [], questions = [], logs = []
  let dispatches = 0, reads = 0, checks = 0
  const gh = (args,stdin) => {
    if (args[0]==='secret') {
      assert.equal(args[1],'set')
      assert.equal(args[4],'AliBlbas/Globall-Cloud')
      const key = args[2]
      assert.equal(stdin,fixture[key])
      assert.ok(!names.has(key) && BACKUP_KEYS.includes(key))
      assert.equal(checks,1)
      for (const value of Object.values(fixture)) assert.ok(!args.join(' ').includes(value))
      names.add(key)
      added.push(key)
      return ''
    }
    assert.equal(stdin,undefined)
    if (args[0]==='workflow') {
      assert.deepEqual(args,['workflow','run','backup.yml','--repo','AliBlbas/Globall-Cloud','--ref','Product','-f','restore_drill=true','-f','verify_all_files=true'])
      assert.ok(BACKUP_KEYS.every(key=>names.has(key)))
      dispatches++
      return ''
    }
    assert.equal(args[0],'api')
    const path = args[1]
    if (path.includes('/actions/secrets')) {
      if (++reads > 1 && changeOnRead) names.add('R2_ACCOUNT_ID')
      return [...names].join('\n')
    }
    if (path.includes('/contents/.github/workflows/cloudflare-pages-deploy.yml')) return Buffer.from('CLOUDFLARE_ACCOUNT_ID: "'+fixture.R2_ACCOUNT_ID+'"').toString('base64')
    if (path.endsWith('workflows/backup.yml')) return active ? 'active' : 'disabled'
    if (path==='user') return 'owner'
    if (path.includes('commits/Product')) return 'verified'
    if (path.includes('backup.yml/runs?')) return JSON.stringify([
      {id:104,head_sha:'verified',actor:'owner'},
      ...(dispatches ? [{id:105,head_sha:'unrelated',actor:'owner'},{id:106,head_sha:'verified',actor:'owner'}] : [])
    ])
    if (path.endsWith('runs/106')) return JSON.stringify({status:'completed',conclusion:'success'})
    if (path.endsWith('runs/106/jobs')) return JSON.stringify([
      {name:'Back up the database and every file',conclusion:'success'},
      {name:'Restore drill on a throwaway database',conclusion:drill},
      {name:'Record the result and alert on failure',conclusion:'success'}
    ])
    throw new Error('Unexpected endpoint')
  }
  const options = {apply:true,gh,check:async()=>{checks++},
    ask:async key=>{questions.push(key);return fixture[key.replace('Repeat ','')]},
    log:text=>logs.push(text),wait:async()=>{}}
  return {options,added,questions,logs,dispatched:()=>dispatches}
}
{
  const test = model()
  assert.deepEqual(await configure({...test.options,apply:false}),{missing:BACKUP_KEYS})
  assert.deepEqual(test.questions,[])
  assert.equal(test.dispatched(),0)
  assert.deepEqual(await configure(test.options),{run:106})
  assert.deepEqual(test.added,BACKUP_KEYS)
  assert.ok(!test.questions.includes('R2_ACCOUNT_ID'))
  assert.ok(test.questions.includes('Repeat BACKUP_PASSPHRASE'))
  assert.equal(test.dispatched(),1)
  for (const value of Object.values(fixture)) assert.ok(!test.logs.join(' ').includes(value))
}
{
  const test=model({configured:['BACKUP_PASSPHRASE','R2_ACCOUNT_ID','UNRELATED']})
  await configure(test.options)
  assert.deepEqual(test.added,BACKUP_KEYS.filter(key=>!['R2_ACCOUNT_ID','BACKUP_PASSPHRASE'].includes(key)))
  assert.ok(!test.questions.includes('BACKUP_PASSPHRASE'))
}
{
  const test=model({drill:'skipped',configured:BACKUP_KEYS})
  await assert.rejects(configure(test.options),/restore drill was not confirmed/)
  assert.deepEqual(test.added,[])
}
for (const mode of ['changed','typo','redirect','inactive','bad-service','no-access']) {
  const test=model({active:mode!=='inactive',changeOnRead:mode==='changed'})
  const {ask} = test.options
  if (mode==='typo') test.options.ask=key=>key.startsWith('Repeat') ? 'different' : ask(key)
  if (mode==='redirect') test.options.ask=key=>key==='SUPABASE_DB_URL' ? fixture[key]+'?host=malicious.invalid' : ask(key)
  if (mode==='bad-service') test.options.check=async()=>{throw new Error('Storage denied')}
  if (mode==='no-access') test.options.gh=()=>{throw new Error('GitHub denied')}
  await assert.rejects(configure(test.options))
  assert.equal(test.dispatched(),0)
  assert.deepEqual(test.added,[])
  if (['inactive','no-access'].includes(mode)) assert.deepEqual(test.questions,[])
}
console.log('Backup setup passed: hidden inputs, fixed service destinations, resumable installation and restore verification.')
