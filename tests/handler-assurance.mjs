// Exercise the identity boundary locally. No real JWT, database, Auth,
// Storage, external service or operational action is used in this fixture.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {join} from 'node:path'
import ts from 'typescript'
const root = 'supabase/functions'
const methods = {
  'account-admin':['GET','POST'],
  'system-health':['GET'],
  'staff-directory':['GET','POST'],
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
const market = moduleAt('_shared/iqd-market.ts')
const phones = moduleAt('_shared/phone.ts')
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
      if(id==='../_shared/iqd-market.ts')return market
      if(id==='../_shared/assured-user.ts')return identity
      if(id==='../_shared/roles.ts')return permissions
      if(id==='../_shared/phone.ts')return phones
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

// Run the actual read-only invoice helper with the same identity boundary.
// The test double has no mutation methods, and uses only invented invoices.
{
  let handler, active, invoices, issue, calls
  const token='Bearer fixture.'+Buffer.from(JSON.stringify({sub:subject,aal:'aal2'})).toString('base64url')+'.fixture'
  const privateError='internal fixture details must stay private'
  const mock={from(table){
    const call={table,filters:{},order:[]}
    calls.push(call)
    return {
      select(names,opts){call.fields=names;call.count=opts?.count;return this},
      eq(name,value){call.filters[name]=value;return this},
      in(name,list){call.filters[name]=[...list];return this},
      order(name){call.order.push(name);return this},
      async maybeSingle(){
        if(issue==='lookup')return {data:null,error:{message:privateError}}
        return {data:active,error:null}
      },
      async range(start,end){
        call.start=start
        if(issue==='service')throw Error(privateError)
        if(issue==='page' && start)return {data:[],error:{message:privateError}}
        const rows=invoices.filter(r=>r.customer_user_id===call.filters.customer_user_id && call.filters.status?.includes(r.status))
        const count=issue==='missing'?null:issue==='limit'?5001:issue==='changed' && start?rows.length+1:rows.length
        return {data:issue==='empty' && start ? [] : rows.slice(start,end+1),count,error:null}
      },
    }
  }}
  moduleAt('customer-debt-assistant/index.ts',{
    Deno:{env:{get:key=>settings[key]},serve:f=>{handler=f}},
    require(id){
      if(id==='../_shared/iqd-market.ts')return market
      if(id==='../_shared/assured-user.ts')return identity
      if(id==='npm:@supabase/supabase-js@2')return {createClient:(_,key)=>key==='service-fixture'?mock:{auth:{
        async getUser(){return {data:{user:enrolled},error:null}}
      }}}
      throw Error('Unexpected dependency')
    },
  })
  let checked=0
  const ask=async (input,expected=200)=>{
    calls=[]
    const res=await handler(new Request('https://fixture.invalid/',{method:'POST',headers:{Authorization:token},body:JSON.stringify(input)}))
    const result=await res.json()
    assert.equal(res.headers.get('cache-control'),'no-store')
    assert.equal(res.status,expected)
    assert.ok(!JSON.stringify(result).includes(privateError))
    if(expected!==200)assert.deepEqual(Object.keys(result),['error'])
    for(const call of calls){
      if(call.table==='customer_directory'){
        assert.deepEqual(call.filters,{auth_user_id:subject})
        assert.doesNotMatch(call.fields,/email|phone|name/)
      } else {
        assert.equal(call.table,'shipment_invoices')
        assert.deepEqual(call.filters,{customer_user_id:subject,status:['issued','partially_paid','overdue']})
        assert.equal(call.count,'exact')
        assert.deepEqual(call.order,['issued_at','id'])
      }
    }
    checked++
    return result
  }
  const activeCustomer={code:'GC-100',gc_code:'GC-101',preferred_language:'ckb',is_active:true}
  const question={lang:'en-US',text:'How much do I owe?',gc_code:'GC-200',customer_user_id:'other'}
  const invoice=(id,props={})=>({id:String(id),invoice_number:'INV-'+id,shipment_id:'T'+id,customer_user_id:subject,status:'issued',total:0.3,paid_total:'0.20',currency:'usd',...props})
  active=activeCustomer
  invoices=[
    invoice(1),invoice(2,{status:'partially_paid',total:'0.4'}),invoice(3,{status:'overdue',total:2100,paid_total:100,currency:'IQD'}),
    invoice(4,{status:'paid'}),invoice(5,{status:'draft'}),invoice(6,{status:'void'}),invoice(7,{paid_total:0.30}),
    invoice(8,{customer_user_id:'other'}),invoice(9,{customer_user_id:null}),
  ]
  const en=await ask(question)
  assert.equal(en.lang,'en')
  assert.equal(en.gc_code,activeCustomer.gc_code)
  assert.equal(en.scope,'linked_shipment_invoices')
  assert.match(en.answer,/0\.3 USD.*2,000 IQD.*cargo balance is separate/)
  assert.deepEqual(en.outstanding,{USD:0.3,IQD:2000})
  assert.deepEqual(en.open_invoices.map(x=>x.id),['1','2','3'])
  assert.ok(en.open_invoices.every(x=>x.payment_url==='/#finance'))
  assert.equal(en.payment_url,'/#finance')
  for(const text of ['ما هو رصيدي؟','كَمْ عَلَيَّ؟','كم عليّ من الدين؟','كم ديوني؟','كم المتبقي على الفواتير؟']){
    const ar=await ask({locale:'ar-IQ',text})
    assert.equal(ar.intent,'debt',text)
    assert.match(ar.answer,/الشحن منفصل/)
  }
  for(const text of ['چەند قەرزارم؟','باڵانسم چەندە؟','پسوڵەکانم']){
    const ku=await ask({lang:'ku',text})
    assert.equal(ku.intent,'debt')
    assert.match(ku.answer,/حیسابی بارەکان/)
  }
  active={...activeCustomer,preferred_language:'ar',gc_code:null}
  const help=await ask({text:'المدينة'})
  assert.equal(help.lang,'ar')
  assert.equal(help.gc_code,activeCustomer.code)
  assert.equal(help.intent,'help')
  assert.deepEqual(calls.map(c=>c.table),['customer_directory'])
  for(const [lang,text,phrase] of [
    ['en','Where do I pay?',/cannot collect a payment/],
    ['ar','كيف أدفع؟',/قسم المالية/],
    ['ckb','چۆن پارە بدەم؟',/بەشی دارایی/],
  ]){
    const guide=await ask({lang,text})
    assert.equal(guide.lang,lang)
    assert.match(guide.answer,phrase)
    assert.equal(guide.payment_url,'/#finance')
    assert.deepEqual(calls.map(c=>c.table),['customer_directory'])
  }
  for(const text of [null,'   ',4,{},'x'.repeat(501)]){
    await ask({text},400)
    assert.equal(calls.length,0)
  }
  for(const user of [null,{...activeCustomer,is_active:false},{...activeCustomer,is_active:null}]){
    active=user
    await ask(question,403)
    assert.deepEqual(calls.map(c=>c.table),['customer_directory'])
  }
  active=activeCustomer
  invoices=[]
  const empty=await ask(question)
  assert.deepEqual(empty.outstanding,{})
  assert.equal(empty.payment_url,null)
  assert.match(empty.answer,/no unpaid amount on invoices.*cargo balance is separate/)
  invoices=Array.from({length:503},(_,i)=>invoice(i))
  const bulk=await ask(question)
  assert.deepEqual(bulk.outstanding,{USD:50.3})
  assert.equal(bulk.open_invoices.length,503)
  assert.deepEqual(calls.slice(1).map(c=>c.start),[0,250,500])
  for(issue of ['empty','page','changed','missing','lookup','service','limit'])await ask(question,503)
  issue=null
  invoices[500]=invoice(1)
  await ask(question,503)
  for(const bad of [{paid_total:null},{paid_total:4},{total:'0.009'},{currency:''},{currency:'__proto__'},{total:null}]){
    invoices=[invoice(11,bad)]
    await ask(question,503)
  }
  console.log('✓',checked,'read-only invoice responses including three languages, exact currency totals, pagination, scoped access and incomplete results.')
}

// Diagnostics are read-only, restricted to current super administrators after
// auth, and never expose an upstream exception or a row from a business table.
{
  let handler, staff, probes, authError, databaseError
  const token='Bearer fixture.'+Buffer.from(JSON.stringify({sub:subject,aal:'aal2'})).toString('base64url')+'.fixture'
  const privateError='only visible to the fixture'
  const db={
    from(table) {
      if (table==='staff') return {
        select(fields){assert.equal(fields,'id,role,is_active,active');return this},
        eq(key,id){assert.equal(key,'id');assert.equal(id,subject);return this},
        async maybeSingle(){return {data:staff,error:authError&&Error(privateError)}},
      }
      probes++
      return {select(field){
        assert.equal(field,'id')
        return {limit:async n=>{
          assert.equal(n,1)
          return {data:[{id:privateError}],error:table==='shipments'&&databaseError?Error(privateError):null}
        }}
      }}
    },
    storage:{from:()=>({list:async()=>({data:[],error:null})})},
  }
  moduleAt('system-health/index.ts',{
    Deno:{env:{get:name=>settings[name]},serve:fn=>{handler=fn}},
    require(id){
      if(id==='../_shared/iqd-market.ts')return market
      if(id==='../_shared/assured-user.ts')return identity
      if(id==='npm:@supabase/supabase-js@2')return {createClient:(_,key)=>key==='service-fixture'?db:
        {auth:{getUser:async()=>({data:{user:enrolled},error:null})}}}
      throw Error('Unexpected import '+id)
    },
    performance,fetch:async()=>{probes++;return Response.json({key:'usd_iqd_rate',value:1})},
  })
  const active={role:'super_admin',is_active:true,active:true}
  for(const [name,record,status] of [
    ['guest',null,403],['no staff row',null,403],['admin',{...active,role:'admin'},403],
    ['inactive',{...active,is_active:false},403],['deactivated',{...active,active:false},403],
    ['role lookup error',active,503],['database error',active,503],['permitted',active,200],
  ]){
    probes=0;staff=record;authError=name==='role lookup error';databaseError=name==='database error'
    const response=await handler(new Request('https://fixture.invalid/',{headers:name==='guest'?{}:{Authorization:token}}))
    assert.equal(response.status,status,name)
    assert.equal(response.headers.get('cache-control'),'no-store')
    const body=await response.json()
    assert.equal(JSON.stringify(body).includes(privateError),false,name)
    if(status===200||databaseError){
      assert.ok(probes>1)
      assert.equal(body.checks.shipments,!databaseError)
      assert.equal(body.status,databaseError?'degraded':'ok')
    }else{
      assert.equal(probes,0,name)
      assert.deepEqual(Object.keys(body),['error'],name)
    }
  }
  console.log('✓ Eight diagnostic access and readiness cases using only synthetic records.')
}
