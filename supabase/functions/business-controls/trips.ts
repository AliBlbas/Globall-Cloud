import {attach,preview,jpeg} from './evidence.ts'

type Row=Record<string,any>
type Checks={
  guard:(v:unknown)=>void; reject:()=>never; id:(v:unknown)=>string; day:(v:unknown)=>string
  text:(v:unknown,max:number)=>string; number:(n:unknown,positive?:boolean)=>number
  result:(r:Row)=>any
}
export async function tripAction(db:any,who:{role:string;id:string},action:string,input:Row,checks:Checks) {
  const {guard,reject,id,day,text,number,result}=checks
  const boss=who.role==='super_admin'||who.role==='admin'
  guard(boss||who.role==='driver'||who.role==='delivery')
  const actor=who.id
  const phrase=(v:unknown,max:number,min=2)=>{
    const s=text(v,max)
    if(s.length<min)reject()
    return s
  }
  const integer=(value:unknown,max=10000)=>{
    const n=number(value)
    if(n>max||!Number.isInteger(n))reject()
    return n
  }
  if(action==='trips') {
    const tab=input.tab??'active'
    if(!['active','all','delayed','plan','detail','times'].includes(tab))reject()
    if(['plan','times'].includes(tab)||input.driver)guard(boss)
    return result(await db.rpc('gc_trip_board',{p_actor:actor,p_tab:tab,p_trip:tab==='detail'?id(input.trip):null,
      p_day:input.day?day(input.day):null,p_driver:input.driver?id(input.driver):null,p_filter:input.search?text(input.search,100):null,
      p_page:integer(input.page??0)}))
  }
  if(action==='trip_plan'){
    guard(boss)
    if(!Array.isArray(input.stops)||input.stops.length<1||input.stops.length>40)reject()
    const seen=new Set<string>()
    const stops=input.stops.map((s:Row)=>{
      if(!s||!['cargo','shipment'].includes(s.kind))reject()
      const value=id(s.id).toLowerCase()
      if(seen.has(s.kind+value))reject()
      seen.add(s.kind+value)
      return {kind:s.kind,id:value,code:s.code==null?null:text(s.code,80),reference:phrase(s.reference,140,1),
        destination:s.destination?text(s.destination,120):null,...(s.instruction?{instruction:id(s.instruction)}:{})}
    })
    return {saved:result(await db.rpc('gc_plan_trip',{p_actor:actor,p_key:id(input.key),p_day:day(input.day),
      p_driver:id(input.driver),p_route:phrase(input.route,100),p_stops:stops}))}
  }
  const trip=id(input.trip)
  if(action==='trip_proof'){
    if(!['signature','photo'].includes(input.file))reject()
    const file=result(await db.rpc('gc_trip_file',{p_actor:actor,p_trip:trip,p_event:id(input.event),p_signature:input.file==='signature'}))
    return await preview(db,file.id,file.subject,file.purpose)
  }
  if(action!=='trip_event')reject()
  const key=id(input.key),kind=input.kind
  if(!['out','delayed','returned','delivered','cancelled','cost','position'].includes(kind))reject()
  if(['cost','cancelled'].includes(kind))guard(boss)
  if(['delivered','position','out'].includes(kind))guard(!boss)
  const leg=!['cost','position'].includes(kind)
  const pin = typeof input.receipt_code==='string'?input.receipt_code.trim():''
  if ((input.receipt_code!=null&&typeof input.receipt_code!=='string')||(pin&&(kind!=='delivered'||!/^[0-9]{8}$/.test(pin))))reject()
  const fields:Row={},args={p_trip:trip,p_key:key,p_actor:actor,p_kind:kind,p_fields:fields,
    p_stop:leg?id(input.stop):null,p_revision:leg?integer(input.revision,100000):null}
  if(kind==='position'){
    if(input.share!==true)reject()
    const coordinate=(n:unknown,min:number,max:number)=>{
      if(typeof n!=='number'||!Number.isFinite(n)||n<min||n>max)return reject()
      return n
    }
    fields.lat=coordinate(input.lat,-90,90)
    fields.lng=coordinate(input.lng,-180,180)
    fields.accuracy=coordinate(input.accuracy,0.01,5000)
    const ms=Date.parse(input.at)
    if(typeof input.at!=='string'||!Number.isFinite(ms)||new Date(ms).toISOString()!==input.at)reject()
    fields.at=input.at
  }else if(kind==='cost'){
    if(!['IQD','USD'].includes(input.currency))reject()
    Object.assign(fields,{description:phrase(input.description,120),day:day(input.day),
      evidence:phrase(input.evidence,300,4),amount:number(input.amount,true),currency:input.currency})
  }else if(kind==='delivered'){
    fields.receiver=phrase(input.receiver,100)
    if(input.confirmed!==true||(!input.photo&&!input.signature))reject()
    if(input.signature)fields.signature=id(input.signature_key)
  }else if(['returned','cancelled','delayed'].includes(kind)){
    fields.reason=phrase(input.reason,300,3)
  }
  if(input.photo){
    if(!['delivered','returned'].includes(kind))reject()
    fields.photo=key
  }
  if(input.signature&&!fields.signature)reject()
  if(fields.photo||fields.signature){
    if(fields.photo)jpeg(input.photo)
    if(fields.signature)jpeg(input.signature)
    result(await db.rpc('gc_trip_check',args))
    if(fields.photo)await attach(db,actor,key,args.p_stop!,kind==='returned'?'returned':'delivery',input.photo)
    if(fields.signature)await attach(db,actor,fields.signature,args.p_stop!,'signature',input.signature)
  }
  if(pin){
    // Keep the code out of trip fields, photos, idempotency fingerprints and audit details.
    const response=result(await db.rpc('gc_receipt_deliver_v1',{
      p_actor:actor,p_pin:pin,p_item:null,p_driver:null,p_receiver:null,p_photos:null,
      p_trip:trip,p_key:key,p_stop:args.p_stop,p_revision:args.p_revision,p_fields:fields,
    }))
    if(response?.mismatch)result({error:{message:'gc_receipt_mismatch'}})
    if(response?.saved!==key)reject()
    return {saved:key}
  }
  return {saved:result(await db.rpc('gc_trip_update',args))}
}
