// Exercise the identity boundary locally. No real JWT, database, Auth,
// Storage, external service or operational action is used in this fixture.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {join} from 'node:path'
import ts from 'typescript'
const root = 'supabase/functions'
const methods = {
  'customer-debt-assistant':['POST'],
  'customer-receipt-evidence':['GET'],
}
const subject = '00000000-1111-4222-8333-000000000001'
const enrolled = {id:subject, factors:[{status:'verified'}]}
const cases = [
  ['verified', enrolled, 'aal2', true],
  ['no enrolled factor', {id:subject,factors:[]}, 'aal1', true],
  ['second factor required', enrolled, 'aal1', false],
  ['newly enrolled', {...enrolled, user_metadata:{aal:'aal2'}}, 'aal1', false],
  ['anonymous', {id:subject,is_anonymous:true}, 'aal1', false],
  ['no user', null, 'aal1', false],
  ['mismatched subject', {...enrolled,id:'someone-else'}, 'aal2', false],
  ['auth failure', enrolled, 'aal2', false, true],
]
const settings = {SUPABASE_URL:'https://fixture.invalid',SUPABASE_ANON_KEY:'public-fixture', SUPABASE_PUBLISHABLE_KEY:'public-fixture',
  SUPABASE_SECRET_KEY:'service-fixture',SUPABASE_SERVICE_ROLE_KEY:'service-fixture'}
function moduleAt(path, bindings = {}) {
  const src = readFileSync(join(root,path),'utf8')
  const code = ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
  const exports = {}
  const scope = {exports, Request, Response, Headers, URL, atob, console:{error(){},log(){},warn(){}}, ...bindings}
  runInNewContext(code,scope,{filename:path,timeout:2000})
  return exports
}
const permissions = moduleAt('_shared/roles.ts')
const identity = moduleAt('_shared/assured-user.ts')
let count=0, origins=0
for (const [slug, verbs] of Object.entries(methods)) {
  let handle, lookups, service, result, forwarded
  const createClient=(_,key,opts)=>{
    if(key==='service-fixture'){
      service++
      // Stop before the first operation, including for approved fixtures.
      throw Error('End of identity check')
    }
    assert.equal(key,'public-fixture')
    forwarded=opts.global?.headers?.Authorization || opts.global?.headers?.authorization
    return {auth:{async getUser(){lookups++;return result}}}
  }
  moduleAt(slug+'/index.ts',{
    Deno:{env:{get:name=>settings[name]},serve:handler=>{handle=handler}},
    require(id){
      if(id==='npm:@supabase/supabase-js@2')return {createClient}
      if(id==='../_shared/assured-user.ts')return identity
      if(id==='../_shared/roles.ts')return permissions
      throw Error('Unexpected fixture import '+id)
    },
  })
  assert.equal(typeof handle,'function',slug)
  if(slug!=='customer-debt-assistant') {
    // Only the two deployed web clients may read responses from the browser.
    for (const origin of ['https://globallcloud.com','https://globall-cloud.pages.dev','https://untrusted.invalid']) {
      lookups=service=0
      const response=await handle(new Request('https://fixture.invalid/',{method:'OPTIONS', headers:{origin}}))
      assert.ok(response.ok,slug+' preflight')
      assert.equal(lookups+service,0)
      const allowed=response.headers.get('access-control-allow-origin')
      if (origin.endsWith('.invalid')) {
        assert.notEqual(allowed,origin,slug)
        assert.notEqual(allowed,'*',slug)
      } else {
        assert.equal(allowed,origin,slug)
        assert.match(response.headers.get('access-control-allow-headers')||'',/authorization/i,slug)
      }
      origins++
    }
  }
  for(const method of verbs)for(const [name,user,aal,allowed,authError] of cases){
    const token='Bearer fixture.'+Buffer.from(JSON.stringify({sub:subject,aal})).toString('base64url')+'.fixture'
    const req=new Request('https://fixture.invalid/',{method,headers:{Authorization:token}})
    result={data:{user},error:authError?{message:'invalid'}:null}
    lookups=0;service=0;forwarded=null
    const response=await handle(req)
    const test=`${slug} ${method} (${name})`
    assert.equal(lookups,1,test)
    assert.equal(forwarded,token,test)
    assert.equal(service,allowed?1:0,test)
    if(!allowed) assert.ok([401,403].includes(response?.status),test)
    count++
  }
}
console.log('✓',count,'session checks and',origins,'browser origin checks passed across',Object.keys(methods).length,'staff and customer handlers.')
