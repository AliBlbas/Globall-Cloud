// No external calls. Supabase Auth has already checked the supplied JWT in
// these fixtures. Only a current, verified factor changes the required level.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'
import {assuranceUrl,linkAssurance} from './support/assurance.mjs'

const {assuredUser} = await import(assuranceUrl)
const id = '00000000-1111-4222-8333-000000000001'
const valid = {id, factors:[{status:'verified',factor_type:'totp'}]}
const userResult = user => ({data:{user},error:null})
const jwt = payload => 'Bearer fixture.' + Buffer.from(JSON.stringify(payload)).toString('base64url') + '.test'
const request = authorization => new Request('https://example.org/',{headers:{authorization}})
const check = (authorization, user) => assuredUser(request(authorization), Promise.resolve(userResult(user)))
const low = jwt({sub:id,aal:'aal1',user_metadata:{aal:'aal2'}})
const high = jwt({sub:id,aal:'aal2'})
for (const token of [low, '', 'Bearer bad', jwt({sub:id}), 'Bearer fixture.xx.test',
    jwt({sub:id,aal:'aal2',is_anonymous:true}), jwt({sub:id+'2',aal:'aal2'})]) {
  const result = await check(token,valid)
  assert.equal(result.data.user,null)
  assert.equal(result.error.code,'mfa_required')
}
for (const user of [null, {id,is_anonymous:true}, {...valid,is_anonymous:true},{id,factors:{}}])
  assert.equal((await check(high,user)).error.code,'unauthorized')
assert.equal((await check(high,valid)).data.user,valid)
for (const user of [{id},{id,factors:[]},{id,factors:[{status:'unverified'}]}])
  assert.equal((await check(low,user)).data.user,user)
assert.equal((await assuredUser(request(high),Promise.resolve({data:{user:valid},error:Error('invalid')}))).data.user,null)
assert.equal((await check(low,{id,factors:[{status:'unverified'},...valid.factors]})).data.user,null)

const root = new URL('../supabase/functions/',import.meta.url)
const read = slug => fs.readFileSync(new URL(slug+'/index.ts',root),'utf8')
// Explicit inventory of the authenticated handlers using this shared guard.
const staffEndpoints = [
  'account-admin',
  'account-self-password',
  'account-self-profile',
  'cargo-loads',
  'control-tower',
  'customer-debt-assistant',
  'customer-receipt-evidence',
  'customer-requests',
  'document-access',
  'driver-gps',
  'excel-import-control',
  'finance-control',
  'global-cloud-operations',
  'logistics-control-plane',
  'logistics-control-tower',
  'public-track',
  'staff-analytics',
  'staff-auth-verify',
  'staff-command-v5',
  'staff-data-health',
  'staff-ops-hub',
  'staff-production-api',
  'fx-refresh',
  'operations-v4',
  'staff-shipment-control',
  'invoice-ai',
  'discord-notify',
  'staff-shipment-editor',
  'warehouse-notify',
]
for (const name of staffEndpoints) {
  const code = read(name)
  assert.match(code,/import \{ assuredUser \} from '\.\.\/_shared\/assured-user\.ts'/,name)
  assert.equal((code.match(/await assuredUser\(req, \w+\.auth\.getUser\(\)\)/g)||[]).length,
    (code.match(/\.auth\.getUser\(\)/g)||[]).length,name)
}
assert.ok(staffEndpoints.includes('staff-auth-verify') && staffEndpoints.includes('account-admin') && staffEndpoints.includes('finance-control'))

let handler, user = valid, reads = 0
const client = () => ({
  auth:{getUser:async()=>userResult(user)},
  from(table) {
    assert.equal(table,'staff')
    reads++
    return {select(){return this},eq(){return this},maybeSingle(){return {data:{id,is_active:true,role:'admin'}}}}
  },
})
const code = ts.transpileModule(read('staff-auth-verify'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText
globalThis.__testAssurance={client}
globalThis.Deno = {env:{get:()=> 'fixture'},serve:f=>{handler=f}}
const moduleText = linkAssurance(code).replace(/import \{ createClient \} from 'npm:@supabase\/supabase-js@2';?/, 'const createClient = globalThis.__testAssurance.client')
await import('data:text/javascript;base64,'+Buffer.from(moduleText).toString('base64'))
const denied = await handler(request(low))
assert.equal(denied.status,403)
assert.deepEqual(await denied.json(),{authorized:false,code:'mfa_required',error:'Additional verification required'})
assert.equal(reads,0,'AAL1 must not read a staff profile when a code is required')
assert.equal((await handler(request(high))).status,200)
user = {id,is_anonymous:true}
assert.equal((await handler(request(high))).status,401)
assert.equal(reads,1)
user = {id}
assert.equal((await handler(request(low))).status,200)
assert.equal(reads,2)
console.log('✓ Current factor, user binding, anonymous denial, server challenge before profile read and '+staffEndpoints.length+' protected staff and customer routes')
