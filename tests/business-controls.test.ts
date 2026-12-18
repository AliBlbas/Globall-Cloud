// Run with deno test --no-lock tests/business-controls.test.ts
import { handle, dispatch, published } from '../supabase/functions/business-controls/rules.ts'
const user='11111111-2222-4333-8444-555555555555'
const rate='22222222-2222-4333-8444-555555555555'
const route={id:rate,origin_key:'dubai',destination_key:'erbil',transport_mode:'air',unit:'kg',is_active:true,
  currency:'USD',amount:12,product_type:'example',rate_key:'private-key',carrier_usd_per_kg:6}
const check=(condition:unknown)=>{ if (!condition) throw Error('Assertion failed') }
type Row=Record<string,any>
const call=async (action:string, role='super_admin',data:Row={},meta:Row={})=>{
  const calls:Row[]=[]
  const db={
    auth:{getUser:()=>({data:{user:{id:user,...meta}}})},
    from:(table:string)=>{
      const api:Row={select:()=>api,eq:()=>api,order:()=>api,limit:()=>({data:[route]}),
        maybeSingle:()=>({data:table==='staff'?(role==='customer'?null:{id:user,is_active:role!=='disabled',role}):
          table==='customer_directory'?{id:user,is_active:true}:table==='pricing_rates'?route:null})}
      return api
    },
    rpc:(name:string,args:Row)=>{calls.push({name,args});return {data:name==='calculate_logistics_price'?
      {ok:true,rate_key:route.rate_key,rate_usd:12,exchange_rate:1500,usd:3.33,iqd:5000,minimum_applied:true}:null}},
  }
  const req=new Request('https://example.org',{method:'POST',headers:{origin:'https://globallcloud.com',
    'Content-Type':'application/json',authorization:'Bearer synthetic'},body:JSON.stringify({action,data})})
  const res=await handle(req,()=>db)
  return {status:res.status,body:await res.json(),calls}
}
Deno.test('Owner dashboard and writes use the verified principal only',async()=>{
  for (const role of ['customer','admin','accountant','warehouse_uae','disabled','driver']) {
    const r=await call('owner',role,{role:'super_admin',id:user})
    check(r.status===403 && !r.calls.length)
  }
  const ok=await call('owner','super_admin',{p_actor:rate})
  check(ok.status===200 && ok.calls[0].args.p_actor===user)
  for (const action of ['aging','loads','cash','close_cash','add_expense','reviews','set_transit']) {
    check((await call(action,'warehouse_uae')).status===403)
    check((await call(action,'customer')).status===403)
  }
  check((await call('add_expense','finance')).status===403)
  check((await call('owner','super_admin',{}, {is_anonymous:true})).status===401)
  check((await call('owner','super_admin',{}, {factors:[{status:'verified'}]})).status===403)
})
Deno.test('The pricing catalog exposes sell prices only and uses server-side quantities and minimum charges',async()=>{
  for (const patch of [{is_active:false},{effective_from:'2035-02-18'},{effective_to:'2024-02-19'},{amount:0},
    {transport_mode:'sea'},{currency:'IQD'},{destination_key:'Other'},{unit:'piece'}]) check(!published({...route,...patch},'2026-02-18'))
  check(published({...route,origin_key:'china',transport_mode:'sea',unit:'cbm'},'2026-02-18'))
  const c=await call('catalog','customer')
  check(c.status===200 && c.body.rates[0].usd===12 && !/carrier|private-key/.test(JSON.stringify(c.body)))
  for (const role of ['customer','accountant']) {
    const q=await call('quote',role,{rate_id:rate,quantity:0.25,rate_key:'spoof',origin_key:'spoof',price:1})
    check(q.status===200 && q.body.minimum && q.body.iqd===5000 && q.calls[0].args.p_weight_kg===0.25 &&
      q.calls[0].args.p_rate_key===route.rate_key && q.calls[0].args.p_origin_key==='dubai')
  }
  for (const input of [null,'',0,-1,'Infinity',100001]) check((await call('quote','customer',{rate_id:rate,quantity:input})).status===400)
})
Deno.test('Closing protects branch, date, count and actor. Bad requests and cross-origin calls are rejected',async()=>{
  const data={branch:'hawler',currency:'USD',day:'2026-12-10',version:'abc',key:rate,counted:0,revision:0,p_actor:rate}
  const ok=await call('close_cash','accountant',data)
  check(ok.status===200 && ok.calls[0].args.p_actor===user && ok.calls[0].args.p_counted===0)
  for (const patch of [{day:'2026-02-31'},{counted:null},{counted:-1},{counted:' '},{key:'none'}]) {
    const r=await call('close_cash','accountant',{...data,...patch})
    check(r.status===400 && !r.calls.length)
  }
  const bad=await handle(new Request('https://example.org',{method:'OPTIONS',headers:{origin:'https://example.org'}}),()=>{throw Error()})
  check(bad.status===403)
  const no=await handle(new Request('https://example.org',{method:'POST',body:'{"action":"owner"}',headers:{'Content-Type':'application/json'}}),()=>({}))
  check(no.status===401)
  let denied=false
  try{await dispatch({}, {id:user,role:'warehouse_uae',branch:'dubai'},'transit',{})}catch{denied=true}
  check(denied)
})
Deno.test('Warehouse badge requests send a branch-filtered count only',async()=>{
  const get=(role:string,path='?warehouse_count=1')=>{
    const headers={authorization:'Bearer synthetic',origin:'https://globall-cloud.pages.dev'}
    const req=new Request('https://example.org/'+path,{headers})
    return handle(req,()=>({
      auth:{getUser:()=>({data:{user:{id:user}}})},
      from:(table:string)=>table==='staff'?{select:()=>({eq:()=>({maybeSingle:()=>({data:{id:user,is_active:true,role}})})})}:
        {select:(column:string,opts:Row)=>{
          check(table==='gc_warehouse_flags'&&column==='kind'&&opts.head===true&&opts.count==='exact')
          return {in:(key:string,values:string[])=>{
            check(key==='origin'&&values.join()==='dubai')
            return {count:14,data:null}
          }}
        }}
    }))
  }
  const out=await get('warehouse_uae')
  check(out.status===200 && (await out.text())==='{"ok":true,"count":14}' && out.headers.get('Cache-Control')==='no-store')
  check((await get('finance')).status===403)
  check((await get('warehouse_uae','?owner=1')).status===405)
})
