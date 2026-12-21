import {handle} from '../supabase/functions/business-controls/rules.ts'
const [actor,key,trip,stop,signature_key]=[1,2,3,4,5].map(n=>'00000000-0000-4000-8000-00000000000'+n)
const assert=(x:unknown)=>{if(!x)throw Error('Assertion failed')}
type Row=Record<string,any>
function testClient(role:string,allowed=true) {
  const calls:Row[]=[],uploads:Row[]=[]
  const db={
    auth:{getUser:()=>({data:{user:{id:actor}}})},
    from:(name:string)=>{
      const r:Row={select:()=>r,eq:()=>r,maybeSingle:()=>({data:{id:actor,is_active:true,role}}),
        insert:(row:Row)=>{assert(name==='gc_evidence_intents');uploads.push(row);return {}}}
      return r
    },
    storage:{
      getBucket:(id:string)=>({data:{id,public:false}}),
      from:(id:string)=>({upload:(path:string)=>{assert(id===(path.startsWith('cargo/')?'warehouse-receipts':'gc-operations-evidence'));return {data:{path}}}})
    },
    rpc:(name:string,args:Row)=>{
      if(name==='gc_receipt_deliver_v1'){calls.push({name,args});return {data:args.p_pin==='00112233'?{saved:key}:{mismatch:true}}}
      calls.push({name,args});return allowed?{data:name==='gc_trip_board'?{rows:[]}:key}:{error:{message:'gc_forbidden'}}
    },
  }
  const call=async(action:string,data:Row={})=>(await handle(new Request('https://example.org',{method:'POST',
    headers:{authorization:'Bearer example','content-type':'application/json'},body:JSON.stringify({action,data})}),()=>db)).status
  return {call,calls,uploads}
}
Deno.test('Route authorization, stop identity, explicit location consent and bounded coordinates',async()=>{
  for(const role of ['warehouse','operations','accountant','support']){
    const m=testClient(role)
    for(const name of ['trips','trip_plan','trip_event','trip_proof'])assert(await m.call(name,{role:'super_admin'})===403)
    assert(m.calls.length===0)
  }
  const d=testClient('driver'),m=testClient('super_admin')
  assert(await d.call('trip_plan')===403)
  assert(await d.call('trips',{tab:'plan'})===403)
  assert(await d.call('trips',{tab:'detail',trip,driver:actor})===403)
  assert(await d.call('trip_event',{key,trip,kind:'cost'})===403)
  const data={key,trip,kind:'position',share:true,lat:-30.5,lng:0,accuracy:12,at:new Date().toISOString(),p_actor:key}
  assert(await m.call('trip_event',data)===403)
  for(const x of [{lat:'5'},{lat:null},{lng:181},{lat:-91},{accuracy:0},{at:'yesterday'},{share:1},{share:false}])
    assert(await d.call('trip_event',{...data,...x})===400)
  assert(await d.call('trip_event',data)===200)
  assert(d.calls[0].args.p_actor===actor&&d.calls[0].args.p_fields.lat===-30.5)
  const line={kind:'cargo',id:stop,code:'GC-340',reference:'TEST',address:'ignored'}
  const plan={day:'2026-12-03',key,driver:actor,route:'test',stops:[line]}
  assert(await m.call('trip_plan',{...plan,stops:[line,line]})===400)
  assert(await m.call('trip_plan',plan)===200)
  assert(m.calls[0].args.p_stops[0].address===undefined)
})
Deno.test('Proof checked before upload, private signature, delivery photo path, no user-selected URL',async()=>{
  const photo=btoa(String.fromCharCode(255,216,255,192,0,8,8,0,12,0,12,0,255,218,0,6,1,0,0,0)+'s'.repeat(17000)+String.fromCharCode(255,217))
  const data={key,trip,stop,revision:2,kind:'delivered',photo,signature:photo,signature_key,receiver:'Test',confirmed:true,path:'ignored'}
  const denied=testClient('driver',false),m=testClient('delivery')
  assert(await denied.call('trip_event',data)===403&&denied.uploads.length===0)
  assert(await m.call('trip_event',{...data,confirmed:false})===400)
  assert(await m.call('trip_event',{...data,signature:'wrong'})===400&&m.uploads.length===0)
  assert(await m.call('trip_event',data)===200)
  assert(m.calls.map(r=>r.name).join(',')==='gc_trip_check,gc_trip_update')
  const locked=testClient('driver')
  assert(await locked.call('trip_event',{...data,receipt_code:'1234'})===400&&!locked.uploads.length)
  assert(await locked.call('trip_event',{...data,receipt_code:'12345678'})===409)
  assert(await locked.call('trip_event',{...data,receipt_code:'00112233'})===200)
  assert(locked.calls.every(c=>!JSON.stringify(c.args.p_fields).includes('00112233')&&c.name!=='gc_trip_update'))
  assert(locked.calls.at(-1)?.args.p_stop===stop&&locked.calls.at(-1)?.args.p_pin==='00112233')
  assert(m.uploads.length===2&&m.uploads[0].path.startsWith('cargo/delivery/'+key+'/')&&m.uploads[1].path.startsWith('signature/'+signature_key+'/'))
  const fields=m.calls[1].args.p_fields
  assert(!fields.path&&fields.photo===key&&fields.signature===signature_key)
  assert(await m.call('trip_event',{...data,other:photo})===400)
  assert(await m.call('trips',{photo})===400)
})
