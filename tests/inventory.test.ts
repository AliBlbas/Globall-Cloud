import { handle } from '../supabase/functions/business-controls/rules.ts'
import { attach, jpeg, preview } from '../supabase/functions/business-controls/evidence.ts'

const actor='88888888-0000-4000-8000-000000000001',key='88888888-0000-4000-8000-000000000002',parcel='88888888-0000-4000-8000-000000000003'
const check=(c:unknown,m='Assertion failed')=>{if(!c)throw Error(m)}
const fails=async(f:()=>Promise<unknown>,msg:string)=>{
  try{await f()}catch(e){check((e as Error).message===msg);return}
  throw Error('Expected failure '+msg)
}
// These bytes exercise only the JPEG envelope, not a photo of a parcel.
const frame=(side=90,tag=0xe0)=>btoa(String.fromCharCode(255,216,255,tag,0,4,0,0,255,192,0,8,8,0,12,
  side>>8,side&255,0,255,218,0,6,1,0,0,0,...Array(160).fill(123),255,217))
type Row=Record<string,any>
const mock=(role='warehouse_uae')=>{
 const log:Row[]=[],files=new Map<string,Uint8Array>(),intents=new Map<string,Row>()
 let bucket:Row|undefined
 const db={
   auth:{getUser:()=>({data:{user:{id:actor}}})},
   from:(name:string)=>{
     const api:Row={select:()=>api,eq:(col:string,v:string)=>{api[col]=v;return api},in:()=>api,
       maybeSingle:()=>({data:name==='staff'?{id:actor,role,is_active:true}:name==='gc_stock_events'?
         {parcel_id:parcel,id:key,photo:key,depot:'dubai'}:intents.get(api.id)}),
       insert:(v:Row)=>{if(intents.has(v.id))return {error:{code:'23505'}}
         intents.set(v.id,v);return {error:null}}
     };return api
   },
   rpc:(name:string,x:Row)=>{
     log.push({name,x})
     return name==='gc_stock_board'?x.p_depot==='china'?{error:{message:'gc_forbidden'}}:
        {data:{meta:{parcel_id:parcel,depot:'dubai',movement_id:null,condition_id:null}}}:
        {data:name==='gc_depots'?['dubai']:key}
   },
   storage:{
     getBucket:()=>({data:bucket}),createBucket:(id:string,x:Row)=>{bucket={...x,id}},
     from:()=>({
       upload:(path:string,b:Uint8Array,opts:Row)=>{
         check(opts.upsert===false&&opts.contentType==='image/jpeg')
         if(files.has(path))return {error:'duplicate'}
         files.set(path,b);return {data:{path}}
       },
       download:(path:string)=>files.has(path)?{data:new Blob([new Uint8Array(files.get(path)!)])}:{error:'missing'}
     })
   }
 }
 const call=async(action:string,data:Row={})=>{
   const r=await handle(new Request('https://example.org',{method:'POST',headers:{authorization:'Bearer mock','content-type':'application/json'},body:JSON.stringify({action,data})}),()=>db)
   return {status:r.status,body:await r.json()}
 }
 return {db,log,files,intents,call}
}
Deno.test('No non-warehouse write, unscoped access or zoom into an extra number',async()=>{
 for(const action of ['stock','stock_event','stocktake','stock_photo']){
   for(const role of ['driver','accountant','finance','viewer']){
     const m=mock(role);check((await m.call(action,{key,role:'admin'})).status===403);check(m.log.length===0)
   }
 }
 const m=mock()
 check((await m.call('stock',{depot:'china'})).status===403)
 check((await m.call('stock',{page:0.4})).status===400)
 check((await m.call('stocktake',{event:'scan',key,session:parcel,depot:'dubai',tracking:'<>xx'})).status===400)
 check((await m.call('stocktake',{event:'begin',depot:'dubai',kind:'carrier',key,p_actor:parcel,session:parcel})).status===200)
 const last=m.log.at(-1)!.x
 check(last.p_actor===actor&&last.p_id===key&&last.p_key===key)
 check((await m.call('stock',{other:'x'.repeat(14000)})).status===400)
})
Deno.test('Damage image privacy, server only paths, correct actor, duplicate, checksum, metadata and size rejection',async()=>{
 const m=mock()
 for(const value of [frame(5800),frame(130,0xe1),btoa('not a photo'),'a'.repeat(1500000),'data:image/jpeg;base64,'+frame()]){
   await fails(async()=>jpeg(value),'invalid_photo')
 }
 const damage={key,parcel,kind:'damage',depot:'dubai',reason:'Bad seal',photo:frame(),actor:key,path:'untrusted'}
 check((await m.call('stock_event',{...damage,depot:'china'})).status===403);check(!m.files.size)
 check((await m.call('stock_event',damage)).body.saved===key);check((await m.call('stock_event',damage)).body.saved===key)
 check(m.files.size===1&&m.intents.get(key)?.actor===actor)
 const path=m.intents.get(key)?.path
 check(path?.startsWith('damage/'+key+'/')&&!path?.includes('untrusted'))
 const img=(await m.call('stock_photo',{event:key})).body
 check(img.image==='data:image/jpeg;base64,'+damage.photo)
 await fails(()=>attach(m.db,actor,key,parcel,'damage',frame(70)),'conflict')
 await fails(()=>preview(m.db,key,actor,'damage'),'photo_unavailable')
 m.files.set(path,new Uint8Array([1,2,3]));await fails(()=>preview(m.db,key,parcel,'damage'),'photo_unavailable')
 m.db.storage.getBucket=()=>({data:{id:'gc-operations-evidence',public:true}})
 await fails(()=>attach(m.db,actor,key,parcel,'damage',frame()),'photo_unavailable')
})

Deno.test('Domestic carrier requires verified Erbil access before proof upload and checks the same request at commit',async()=>{
 const event={kind:'send',key,request:parcel,actor:parcel,version:'a'.repeat(64),carrier:'Courier',
   tracking:'local-234',photo:frame(),confirmed:true}
 for(const role of ['warehouse_china','warehouse_uae','driver','accountant','finance','viewer']){
   const x=mock(role)
   for(const action of ['iraq_log','iraq_proof','iraq_event'])check((await x.call(action,event)).status===403)
   check(!x.files.size&&!x.log.length)
 }
 const x=mock('warehouse_erbil')
 for(const patch of [{confirmed:false},{tracking:'%'},{version:'old'},{kind:'invalid'},{kind:'send',pin:'01234567'}]){
   check((await x.call('iraq_event',{...event,...patch})).status===400)
 }
 check(!x.log.length&&!x.files.size)
 const db=x.db as unknown as Row
 db.storage.getBucket=()=>({data:{id:'warehouse-receipts',public:false}})
 db.rpc=()=>({error:{message:'gc_choice_changed'}})
 check((await x.call('iraq_event',event)).status===409&&!x.files.size)
 const calls:Row[]=[]
 db.rpc=(name:string,a:Row)=>{
   check(name==='gc_iraq_event_v1');calls.push(a)
   check(a.p_actor===actor&&a.p_tracking==='LOCAL-234'&&a.p_request===parcel&&!a.p_note&&!a.photo)
   if(!a.p_commit)return {data:{ready:true}}
   check(x.files.size===1&&x.intents.get(key)?.subject===parcel)
   return {data:{saved:key,remaining:1}}
 }
 check((await x.call('iraq_event',event)).body.saved===key&&calls.length===2)
 db.rpc=(name:string,a:Row)=>{
   check(name==='gc_iraq_proof_v1'&&a.p_actor===actor&&a.p_request===parcel)
   return {data:{purpose:'delivery'}}
 }
 check((await x.call('iraq_proof',{request:parcel,key})).body.image==='data:image/jpeg;base64,'+event.photo)
 db.rpc=()=>({data:{replayed:true,saved:key}})
 check((await x.call('iraq_event',event)).body.replayed&&x.files.size===1)
})
