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
    rpc:(name:string,args:Row)=>{calls.push({name,args});return {data:name==='gc_management_report'?
      {period:args.p_period,day:args.p_day,totals:{through:args.p_day}}:name==='gc_finance_document'?
      {type:args.p_kind,record:{id:args.p_id}}:name==='calculate_logistics_price'?
      {ok:true,rate_key:route.rate_key,rate_usd:12,exchange_rate:1500,usd:3.33,iqd:5000,minimum_applied:true}:null}},
  }
  const req=new Request('https://example.org',{method:'POST',headers:{origin:'https://globallcloud.com',
    'Content-Type':'application/json',authorization:'Bearer synthetic'},body:JSON.stringify({action,data})})
  const res=await handle(req,()=>db)
  return {status:res.status,body:await res.json(),calls}
}
Deno.test('Carrier cash is private to money roles, with separate posting and correction rights',async()=>{
  const entry={key:rate,shipment:rate,kind:'received',iqd:70000,revision:2,delivery:'delivered',reference:'RC-٠١',confirmed:true}
  for(const role of ['warehouse_erbil','warehouse','operations','driver','customer','disabled']) {
    for(const action of ['carrier_cash_board','carrier_cash_event']){
      const r=await call(action,role,entry)
      check(r.status===403&&!r.calls.length)
    }
  }
  const read=await call('carrier_cash_board','finance',{p_actor:rate,find:'  GC-340 ',tab:'due',carrier:' Fast ',page:1})
  const args=read.calls[0].args
  check(read.status===200&&read.calls[0].name==='gc_carrier_cash_board_v1'&&args.p_actor===user&&args.p_find==='GC-340'&&
    args.p_carrier==='Fast'&&args.p_tab==='due'&&args.p_page===1&&args.p_shipment===null)
  check((await call('carrier_cash_event','finance',entry)).status===403)
  check((await call('carrier_cash_board','admin',{page:-1})).status===400)
  check((await call('carrier_cash_board','admin',{tab:'invented'})).status===400)
  const posted=await call('carrier_cash_event','accountant',entry)
  check(posted.status===200&&posted.calls.length===1&&posted.calls[0].name==='gc_carrier_cash_event_v1')
  const p=posted.calls[0].args
  check(p.p_actor===user&&p.p_key===rate&&p.p_kind==='received'&&p.p_iqd===70000&&p.p_reference==='RC-01'&&
    p.p_delivery==='delivered'&&p.p_revision===2&&p.p_reverses===null)
  const copied=await call('carrier_cash_event','accountant',{...entry,reference:'\u200fRC-\u200b۰۱\u061c'})
  check(copied.status===200&&copied.calls[0].args.p_reference===p.p_reference)
  const spaced=await call('carrier_cash_event','accountant',{...entry,reference:'RC\u202f-01'})
  check(spaced.status===200&&spaced.calls[0].args.p_reference==='RC -01')
  for(const invalid of [{confirmed:false},{iqd:1.01},{iqd:0},{iqd:1e10},{iqd:'12'},{fee:10},{currency:'USD'},
    {p_actor:rate},{revision:-1},{revision:1.1},{reference:'x'},{reference:'A\nB'},{delivery:'settled'},{kind:'charge'},
    {shipment:'x'},{reverses:rate},{reference:'\u200b\u200fx'}]) {
    const bad=await call('carrier_cash_event','admin',{...entry,...invalid})
    check(bad.status===400&&!bad.calls.length)
  }
  const undo={...entry,kind:'void',reverses:rate,iqd:null,reference:'Receipt incorrect'}
  check((await call('carrier_cash_event','accountant',undo)).status===403)
  check((await call('carrier_cash_event','admin',{...undo,reference:'bad'})).status===400)
  const corrected=await call('carrier_cash_event','super_admin',undo)
  check(corrected.status===200&&corrected.calls[0].args.p_reverses===rate&&corrected.calls[0].args.p_iqd===null)
})
Deno.test('Erbil instruction handlers bind staff identity to the session and restrict the queue',async()=>{
  const payload={key:rate,item:rate,value:{source:'phone',confirmed:true,mode:'hold'},p_actor:rate,p_customer:rate}
  for(const action of ['erbil_board','erbil_choice','erbil_request','erbil_attention']){
    for(const role of ['customer','warehouse_china','warehouse_uae','finance','driver','accountant','disabled']){
      const r=await call(action,role,payload)
      check(r.status===403 && r.calls.length===0)
    }
    for(const role of ['super_admin','admin','warehouse_erbil','operations']){
      const r=await call(action,role,payload),rpc=r.calls[0]
      check(r.status===200 && rpc.args.p_actor===user)
      if(action==='erbil_board')check(rpc.name==='gc_erbil_board_v2' && rpc.args.p_tab==='all' && rpc.args.p_days===0)
      else if(action==='erbil_attention')check(rpc.name==='gc_erbil_attention_v1')
      else check(rpc.name==='gc_erbil_choice_v2' && rpc.args.p_user===null && rpc.args.p_customer===null &&
        rpc.args.p_item===rate && rpc.args.p_key===(action==='erbil_request'?rate:null))
    }
  }
  for(const data of [{tab:'invalid'},{days:-1},{days:4},{days:'3'},{skip:0.1},{skip:-1},{city:'a'.repeat(43)},{find:123}]){
    check((await call('erbil_board','warehouse_erbil',data)).status===400)
  }
  for(const tab of ['review','unsent']){
    const r=await call('erbil_board','warehouse_erbil',{tab,days:14})
    check(r.status===200&&r.calls[0].args.p_days===14&&r.calls[0].args.p_tab===tab)
  }
  const res=await call('erbil_board','warehouse_erbil',{tab:'next',skip:20,find:' GC-340 ',city:'دهوك'})
  check(res.calls[0].args.p_find==='GC-340' && res.calls[0].args.p_city==='دهوك' && res.calls[0].args.p_skip===20)
  for(const value of [{source:'portal',confirmed:true},{source:'phone',confirmed:false},null]){
    check((await call('erbil_request','warehouse_erbil',{...payload,value})).status===400)
  }
  const route={day:'2026-12-21',driver:user,key:rate,route:'Test',stops:[
    {kind:'cargo',id:rate,reference:'A',code:'GC-340',destination:'دهوك',instruction:user}]}
  const trip=await call('trip_plan','admin',route)
  check(trip.status===200 && trip.calls[0].args.p_stops[0].instruction===user)
})
Deno.test('Owner dashboard and writes use the verified principal only',async()=>{
  for (const role of ['customer','admin','accountant','warehouse_uae','disabled','driver']) {
    const r=await call('owner',role,{role:'super_admin',id:user})
    check(r.status===403 && !r.calls.length)
  }
  const ok=await call('owner','super_admin',{p_actor:rate})
  check(ok.status===200 && ok.calls[0].args.p_actor===user)
  for (const action of ['aging','loads','cash','close_cash','sign_day','add_expense','reviews','set_transit']) {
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
Deno.test('Erbil follow-up count is a read-only GET scoped to verified Erbil staff',async()=>{
  const calls:Row[]=[]
  const get=(role:string,branch='hawler',path='?erbil_attention=1',authenticated=true)=>{
    const headers=new Headers({origin:'https://globallcloud.com'})
    if(authenticated)headers.set('authorization','Bearer synthetic')
    return handle(new Request('https://example.org/'+path,{headers}),()=>({
      auth:{getUser:()=>({data:{user:{id:user}}})},
      from:(table:string)=>{
        check(table==='staff')
        return {select:()=>({eq:()=>({maybeSingle:()=>({data:role==='customer'?null:
          {id:user,is_active:role!=='disabled',role,branch}})})})}
      },
      rpc:(name:string,args:Row)=>{calls.push({name,args});return {data:{review:3}}},
    }))
  }
  const out=await get('warehouse_erbil')
  check(out.status===200 && out.headers.get('Cache-Control')==='no-store' && (await out.text())==='{"ok":true,"review":3}')
  check(calls.length===1 && calls[0].name==='gc_erbil_attention_v1' && JSON.stringify(calls[0].args)===JSON.stringify({p_actor:user}))
  for(const role of ['customer','disabled','driver','finance','warehouse_china','warehouse_uae'])
    check((await get(role)).status===403)
  check((await get('operations','dubai')).status===403)
  check((await get('warehouse_erbil','china')).status===403)
  check((await get('warehouse_erbil','hawler',undefined,false)).status===401)
  for(const path of ['?erbil_board=1','?erbil_request=1','?iraq_event=1','?erbil_attention=0','?erbil_attention=1&actor='+rate])
    check((await get('warehouse_erbil','hawler',path)).status===405)
  check(calls.length===1)
})
Deno.test('Customers can only read and file their own reports and cannot send staff status changes',async()=>{
  const tracks=['arrivals','cases','case_thread','new_case','case_reply']
  const valid={key:rate,kind:'short',source:'shipment',item_id:rate,message:'Missing one box',customer_id:rate}
  for (const action of [...tracks,'case_update']) check((await call(action,'warehouse_china',valid)).status===403)
  for (const action of ['new_case','case_reply']) check((await call(action,'admin',valid)).status===403)
  check((await call('case_update','customer',{...valid,id:rate,revision:2,status:'resolved'})).status===403)
  check((await call('case_reply','customer',{...valid,id:rate,revision:2,status:'resolved'})).status===400)
  for (const bad of [{source:'other'},{item_id:null},{message:' '},{kind:'credit'},{message:'x'.repeat(1501)}])
    check((await call('new_case','customer',{...valid,...bad})).status===400)
  const log:Row[]=[],calls:Row[]=[]
  const who={id:user,directory:rate,role:'customer',branch:''}
  const stub={
    from:(name:string)=>{
      const entry:Row={name,where:{}}
      log.push(entry)
      const builder:Row={
        select:(cols:string)=>{entry.columns=cols;return builder},
        eq:(k:string,v:unknown)=>{entry.where[k]=v;return builder},
        order:()=>builder,in:()=>builder,lte:()=>builder,
        range:()=>({data:[]}),maybeSingle:()=>({data:null}),
      }
      return builder
    },
    rpc:(name:string,args:Row)=>{calls.push({name,args});return {data:rate}},
  }
  for(const action of ['arrivals','cases','case_thread']){
    try{await dispatch(stub,who,action,{id:rate,customer_id:user})}catch(e){check(action==='case_thread' && (e as Row).status===404)}
    const logRow=log.at(-1)!
    check(logRow.where.customer_id===rate && logRow.where.customer_user_id===user)
    check(!/actor|phone|email|staff|gc_code/.test(logRow.columns))
  }
  check(!log.some(x=>x.name==='gc_case_changes'))
  const done=await dispatch(stub,who,'new_case',{...valid,actor:rate,p_customer:user,reference:'forged',status:'closed',id:user})
  const args=calls[0].args
  check(done.saved===rate && args.p_actor===user && args.p_customer===rate && args.p_status==='opened' &&
    args.p_reference===null && args.p_case===null && args.p_revision===0)
  await dispatch(stub,{id:user,role:'admin',branch:'all'},'case_update',{...valid,id:rate,revision:5,status:'resolved'})
  check(calls[1].args.p_customer===null && calls[1].args.p_actor===user && calls[1].args.p_revision===5)
})
Deno.test('Financial exports are customer-only and the request cannot select a different owner or send a total',async()=>{
  const action='financial_document'
  for (const role of ['super_admin','finance','staff','disabled']) {
    const r=await call(action,role,{kind:'statement'})
    check(r.status===403 && !r.calls.length)
  }
  for(const data of [{kind:'statement',id:rate},{kind:'payment',id:user},{kind:'receipt',id:'*'},{kind:'invoice'}]){
    const r=await call(action,'customer',data)
    check(r.status===400 && !r.calls.length)
  }
  for(const kind of ['statement','invoice','receipt','cargo_receipt']){
    const id=kind==='statement'?null:rate
    const r=await call(action,'customer',{kind,id,p_actor:rate,p_customer:rate,amount:10000})
    const {name,args}=r.calls[0]
    check(r.status===200 && name==='gc_finance_document' && args.p_actor===user &&
      args.p_customer===user && args.p_id===id && !('amount' in args) && r.body.document.type===kind)
  }
})

Deno.test('Financial review binds the verified actor, rejects spoofed decisions and checks the exact cutoff month',async()=>{
  const version='a'.repeat(32)
  const sample={cash_id:rate,key:rate,currency:'IQD',amount:12000,branch:'hawler',units:1500,
    evidence:'Invoice 123',version,p_actor:rate,approve:true,role:'super_admin'}
  for(const action of ['finance_review','propose_cash','propose_company','decide_finance','cash_period']){
    for(const role of ['customer','warehouse','driver','disabled']){
      const bad=await call(action,role,sample)
      check(bad.status===403&&!bad.calls.length)
    }
  }
  const r=await call('propose_cash','accountant',sample)
  check(r.status===200&&r.calls[0].args.p_actor===user&&r.calls[0].args.p_kind==='reconcile'&&!r.calls[0].args.p_approve)
  for(const patch of [{version:'changed'},{evidence:'   '},{units:0},{amount:'34.1'},{amount:99999999999999},{branch:'china'}]){
    const bad=await call('propose_cash','accountant',{...sample,...patch})
    check(bad.status===400&&!bad.calls.length)
  }
  const dec={key:rate,request_id:user,approve:false,reason:'Missing invoice',confirm:true}
  check((await call('decide_finance','admin',dec)).calls[0].args.p_approve===false)
  check((await call('decide_finance','finance',dec)).status===403)
  check((await call('decide_finance','admin',{...dec,approve:'true'})).status===400)
  check((await call('decide_finance','admin',{...dec,confirm:false})).status===400)
  const close={key:rate,day:'2026-11-30',version,reason:'Month complete',month:'2026-11',confirm:true,change:'lock'}
  check((await call('cash_period','super_admin',close)).calls[0].args.p_reopens===null)
  check((await call('cash_period','admin',close)).status===403)
  check((await call('cash_period','super_admin',{...close,month:'2026-12'})).status===400)
  check((await call('cash_period','super_admin',{...close,change:'reopen'})).status===400)
  check((await call('finance_review','finance',{page:0.1})).status===400)
  const expense=await call('add_expense','accountant',{key:rate,load_id:user,description:'Storage',currency:'USD',amount:20,rate:1})
  check(expense.body.pending===true&&expense.calls[0].name==='gc_add_load_expense')
})
Deno.test('Private timeline and post-delivery ratings require the correct session and scope',async()=>{
  const payload={key:rate,item:rate,source:'cargo',score:4,comment:'Sample',p_actor:rate,customer:rate}
  for (const role of ['admin','super_admin','driver','accountant','disabled']){
    for (const action of ['give_rating','my_activity'])check((await call(action,role,payload)).status===403)
  }
  for (const role of ['customer','driver','warehouse_uae','finance']){
    for(const action of ['review_rating','rating_queue'])check((await call(action,role,{rating:rate,key:user,note:'ok!'})).status===403)
  }
  for(const score of [0,1.5,6,'bad'])check((await call('give_rating','customer',{...payload,score})).status===400)
  for(const key of [{item:user},{source:'shipment'},{tab:'money',item:user,source:'cargo'},{page:.5},{tab:'secret'}])
    check((await call('my_activity','customer',key)).status===400)
  const out=await call('give_rating','customer',payload)
  check(out.status===200&&out.calls[0].args.p_actor===user&&out.calls[0].args.p_customer===user)
  check((await call('rating_queue','admin',{view:'low'})).calls[0].args.p_view==='low')
})
Deno.test('Device consent must be explicit and identity comes from Auth',async()=>{
  const payload={key:rate,consent:'device-v1',signer:'B'+'a'.repeat(86),language:'ar',endpoint:'https://web.push.apple.com/'+'w'.repeat(60),enable:true}
  for(const role of ['admin','super_admin','disabled','viewer'])check((await call('push_consent',role,payload)).status===403)
  for(const edit of [{consent:0},{enable:1},{endpoint:'http://example.org'},{language:'es'},{key:undefined}]){
    const r=await call('push_consent','customer',{...payload,...edit});check(r.status===400&&!r.calls.length)
  }
  const r=await call('push_consent','customer',{...payload,p_actor:rate})
  check(r.calls[0].args.p_actor===user&&r.calls[0].args.p_action==='enable')
  check((await call('push_status','customer',payload)).calls[0].args.p_action==='get')
  check((await call('push_consent','customer',{key:rate,enable:false})).calls[0].args.p_action==='disable')
})

Deno.test('Period trends require a verified owner and a valid Erbil date',async()=>{
  const input={period:'month',day:'2020-02-29',p_actor:rate,role:'super_admin'}
  for(const role of ['accountant','customer','admin','disabled','driver','warehouse_uae']){
    const r=await call('management_report',role,input)
    check(r.status===403 && !r.calls.length)
  }
  for(const invalid of [{period:'weekly'},{day:'2021-02-29'},{day:'2199-01-01'},{period:undefined}]){
    const r=await call('management_report','super_admin',{...input,...invalid})
    check(r.status===400 && !r.calls.length)
  }
  for(const period of ['day','month','year']){
    const r=await call('management_report','super_admin',{...input,period})
    check(r.status===200 && r.body.report.period===period && r.calls[0].args.p_actor===user)
  }
})

Deno.test('Day sign-off requires a manager, a complete version and an explicit confirmation',async()=>{
  const args={version:'b'.repeat(64),day:'2026-12-17',key:user,confirm:true}
  for(const who of ['accountant','finance','driver'])check((await call('sign_day',who,args)).status===403)
  check((await call('sign_day','admin',{...args,confirm:false})).status===400)
  check((await call('sign_day','admin',{...args,version:'stale'})).status===400)
  const yes=await call('sign_day','admin',{...args,actor:'someone else'})
  check(yes.calls[0]?.args.p_actor===user&&yes.calls[0]?.args.p_version===args.version)
})
