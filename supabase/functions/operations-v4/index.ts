import { manualRate, MarketError } from '../_shared/iqd-market.ts'
import { assuredUser } from '../_shared/assured-user.ts'
import { createClient } from 'npm:@supabase/supabase-js@2'

const ORIGINS = new Set(['https://globallcloud.com', 'https://globall-cloud.pages.dev'])
const STAFF_ROLES = new Set(['super_admin','admin','accountant','warehouse','warehouse_china','warehouse_uae','warehouse_erbil','operations','delivery','finance'])
const WRITE_ROLES = new Set(['super_admin','admin'])
const FINANCE_ROLES = new Set(['super_admin','admin','accountant','finance'])
const cors=(req:Request)=>({
 'Access-Control-Allow-Origin':ORIGINS.has(req.headers.get('origin')||'')?req.headers.get('origin')!:'https://globall-cloud.pages.dev',
 'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info, x-supabase-auth-token',
 'Access-Control-Allow-Methods':'GET,POST,OPTIONS','Access-Control-Max-Age':'86400','Cache-Control':'no-store','Vary':'Origin'
})
const json=(req:Request,b:unknown,status=200)=>new Response(JSON.stringify(b),{status,headers:{'Content-Type':'application/json; charset=utf-8',...cors(req)}})
const text=(v:unknown)=>v==null?'':String(v).trim()
const gc=(v:unknown)=>{const s=text(v).normalize('NFKC').toUpperCase().replace(/[–—−]/g,'-').replace(/\s+/g,'');return /^GC-[A-Z0-9-]{2,30}$/.test(s)?s:null}
const STAFF_FIELDS='id,full_name,role,branch,is_active,email'
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
// The user id a JWT says it belongs to, read without checking the signature.
// It only lets actor() start the staff read while Auth checks the token.
function claimedUserId(auth:string):string|null{
 try{
  const part=auth.replace(/^Bearer\s+/i,'').split('.')[1];if(!part)return null;
  const b64=part.replace(/-/g,'+').replace(/_/g,'/');
  const sub=JSON.parse(atob(b64+'='.repeat((4-b64.length%4)%4)))?.sub;
  return typeof sub==='string'&&UUID.test(sub)?sub:null;
 }catch(_){return null}
}
async function actor(req:Request){
 const url=Deno.env.get('SUPABASE_URL')!, anon=Deno.env.get('SUPABASE_ANON_KEY')||Deno.env.get('SUPABASE_PUBLISHABLE_KEY')!, service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
 const auth=req.headers.get('Authorization')||''; if(!/^Bearer\s+/i.test(auth)) throw new Error('Unauthorized')
 const authClient=createClient(url,anon,{global:{headers:{Authorization:auth}},auth:{persistSession:false,autoRefreshToken:false}})
 const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}})
 const staffRow=(id:string)=>admin.from('staff').select(STAFF_FIELDS).eq('id',id).maybeSingle()
 // Read the staff row while Auth checks the token, not after it. The row is used
 // only when Auth returns the same user id; otherwise it is read again by Auth's id.
 const claimed=claimedUserId(auth)
 const early=claimed?Promise.resolve(staffRow(claimed)):null
 early?.catch(()=>{}) // a refused token leaves this read unawaited
 const {data,error}=await assuredUser(req, authClient.auth.getUser()); if(error||!data.user) throw new Error('Unauthorized')
 const {data:staff}=early&&data.user.id===claimed?await early:await staffRow(data.user.id)
 return {admin,user:data.user,staff}
}
async function requireStaff(req:Request,write=false){const a=await actor(req);if(!a.staff?.is_active||!STAFF_ROLES.has(String(a.staff.role)))throw new Error('Staff permission required');if(write&&!WRITE_ROLES.has(String(a.staff.role)))throw new Error('Admin permission required');return a}
function staffShipmentBranch(staff:any):string|null{
 const role=String(staff?.role||'').toLowerCase();
 if(['admin','super_admin','accountant','finance'].includes(role))return null;
 if(role==='warehouse_china')return 'china';
 if(role==='warehouse_uae')return 'dubai';
 if(role==='warehouse_erbil')return 'erbil';
 const branch=String(staff?.branch||'all').normalize('NFKC').trim().toLowerCase();
 return branch&&branch!=='all'?branch:null;
}
function applyShipmentBranch(query:any,staff:any){
 const branch=staffShipmentBranch(staff);
 return branch?query.eq('branch',branch):query;
}
function staffCanViewFinance(staff:any):boolean{return FINANCE_ROLES.has(String(staff?.role||''))}
async function listShipments(admin:any, gcCode?:string, page=1, pageSize=500,staff:any=null){
 const safePage=Number.isInteger(page)?Math.min(10000,Math.max(1,page)):1;
 const safePageSize=Number.isInteger(pageSize)?Math.min(500,Math.max(1,pageSize)):500;
 const offset=(safePage-1)*safePageSize;
 let q=admin.from('shipments').select('id,tracking_id,route,type,status,created_at,customer_name,customer_phone,customer_user_id,directory_customer_id,customer_gc_code,origin_key,dest_key,branch,total_amount,paid_amount,current_step_index,step_dates,eta,items_count,weight_kg,volume_cbm,transport_mode,origin_warehouse,destination_warehouse,cargo_description,carton_count,actual_weight_kg,length_cm,width_cm,height_cm,volumetric_weight_kg,chargeable_weight_kg,dispatched_at,updated_at', {count:'exact'}).order('created_at',{ascending:false}).range(offset,offset+safePageSize-1)
 q=applyShipmentBranch(q,staff);
 if(gcCode) q=q.or(`customer_gc_code.eq.${gcCode},tracking_id.eq.${gcCode}`)
 const {data,error,count}=await q;if(error)throw error;
 const rows=data||[];
 if(!rows.length)return {items:[],page:safePage,page_size:safePageSize,total:count??0,has_more:offset<(count??0)};

 const ids=rows.map((x:any)=>x.id).filter(Boolean);
 // Packages and cargo items are read together; a failed read leaves only its own list empty.
 const rowsOrEmpty=async(read:()=>any):Promise<any[]>=>{try{const r=await read();return r.error?[]:r.data||[]}catch(_){return []}};
 const [packages,cargoItems]=await Promise.all([
  rowsOrEmpty(()=>admin.from('shipment_packages').select('shipment_id,package_code,package_type,description,weight_kg,metadata').in('shipment_id',ids)),
  rowsOrEmpty(()=>admin.from('shipment_cargo_items').select('shipment_id,customer_gc_code,item_name,quantity_pc,box_count,weight_kg,notes').in('shipment_id',ids))
 ]);

 const packagesByShipment=new Map<string,any[]>();
 const cargoByShipment=new Map<string,any[]>();
 for(const p of packages){
  const key=String(p.shipment_id);
  if(!packagesByShipment.has(key))packagesByShipment.set(key,[]);
  packagesByShipment.get(key)!.push(p);
 }
 for(const item of cargoItems){
  const key=String(item.shipment_id);
  if(!cargoByShipment.has(key))cargoByShipment.set(key,[]);
  cargoByShipment.get(key)!.push(item);
 }
 const items = rows.map((s:any)=>{
  const ps=packagesByShipment.get(String(s.id))||[];
  const cis=cargoByShipment.get(String(s.id))||[];
  const customers=new Set<string>();
  const contents:string[]=[];
  for(const p of ps){
   const meta=p.metadata&&typeof p.metadata==='object'?p.metadata:{};
   const customerCode=meta.customer_gc_code||meta.gc_code||meta.customer_code;
   if(customerCode)customers.add(String(customerCode).normalize('NFKC').trim().toUpperCase());
   const desc=p.description||meta.contents||meta.description;
   if(desc)contents.push(String(desc));
  }
  let pieces=0;
  let cartons=0;
  for(const item of cis){
   if(item.customer_gc_code)customers.add(String(item.customer_gc_code).normalize('NFKC').trim().toUpperCase());
   const name=String(item.item_name||'').trim();
   const qty=Number(item.quantity_pc||0);
   const boxes=Number(item.box_count||0);
   if(Number.isFinite(qty))pieces+=Math.max(0,qty);
   if(Number.isFinite(boxes))cartons+=Math.max(0,boxes);
   if(name){
    const details:string[]=[];
    if(Number.isFinite(qty)&&qty>0)details.push(`${qty} pc`);
    if(Number.isFinite(boxes)&&boxes>0)details.push(`${boxes} box`);
    if(item.weight_kg!=null&&Number.isFinite(Number(item.weight_kg)))details.push(`${Number(item.weight_kg)} kg`);
    contents.push(details.length?`${name} (${details.join(', ')})`:name);
   }else if(item.notes)contents.push(String(item.notes));
  }
  const uniqueContents=[...new Set(contents.map((value:string)=>value.trim()).filter(Boolean))].slice(0,12);
  return {
   ...s,
   package_count:ps.length,
   cargo_item_count:cis.length,
   cargo_piece_count:pieces,
   cargo_carton_count:cartons,
   customer_goods_count:customers.size||((s.customer_gc_code)?1:0),
   cargo_contents:uniqueContents
  };
 });
 const visibleItems=staffCanViewFinance(staff)?items:items.map(({total_amount,paid_amount,...safe}:any)=>safe);
 return {items:visibleItems,page:safePage,page_size:safePageSize,total:count??items.length,has_more:offset+items.length<(count??offset+items.length)};
}
async function shipmentDetail(admin:any,id:string,staff:any=null){
 const scopedQuery=applyShipmentBranch(admin.from('shipments').select('*').eq('id',id),staff);
 const {data:shipment,error}=await scopedQuery.maybeSingle();if(error)throw error;if(!shipment)throw new Error('Shipment not found')
 const [packages,cargoItems,events,receipts,insurance,ledger]=await Promise.all([
  admin.from('shipment_packages').select('*').eq('shipment_id',id).order('created_at',{ascending:false}),
  admin.from('shipment_cargo_items').select('id,shipment_id,customer_directory_id,customer_gc_code,item_name,quantity_pc,box_count,weight_kg,declared_value,currency,item_status,notes,created_at,updated_at').eq('shipment_id',id).order('created_at',{ascending:false}),
  admin.from('shipment_tracking_events').select('*').eq('shipment_id',id).order('created_at',{ascending:false}),
  admin.from('warehouse_receipts').select('*').eq('shipment_id',id).order('received_at',{ascending:false}),
  admin.from('shipment_insurance').select('*').eq('shipment_id',id).order('purchased_at',{ascending:false}),
  admin.from('shipment_financial_ledger').select('*').eq('shipment_id',id).order('created_at',{ascending:false})
 ]);
 if(cargoItems.error)throw cargoItems.error;
 if(staffCanViewFinance(staff))return {shipment,packages:packages.data||[],cargo_items:cargoItems.data||[],events:events.data||[],receipts:receipts.data||[],insurance:insurance.data||[],ledger:ledger.data||[]};
 const {total_amount,paid_amount,currency,cargo_cost,cargo_currency,...operationalShipment}=shipment;
 return {shipment:operationalShipment,packages:packages.data||[],cargo_items:cargoItems.data||[],events:events.data||[],receipts:receipts.data||[],insurance:[],ledger:[]};
}
async function customers(admin:any,staff:any=null){
 const pageSize=1000;
 const shipmentPage=(start:number)=>applyShipmentBranch(admin.from('shipments')
   .select('id,directory_customer_id,customer_gc_code,total_amount,paid_amount,operational_status,status,archived_at,created_at')
   .is('archived_at',null)
   .order('created_at',{ascending:true})
   .order('id',{ascending:true})
   .range(start,start+pageSize-1),staff);
 // The directory and the first shipments page do not depend on each other: read them together.
 const directory=async()=>{
  const records:any[]=[];
  const seen=new Set<string>();
  // PostgREST may cap a response even if the caller asks for 2,000 rows.
  // A deterministic order handles imports whose created_at values are equal.
  for(let offset=0;offset<100000;){
   const {data,error}=await admin.from('customer_directory').select('*')
     .order('created_at',{ascending:false}).order('id',{ascending:false})
     .range(offset,offset+pageSize-1);
   if(error)throw error;
   if(!Array.isArray(data))throw new Error('Customer directory unavailable');
   for(const row of data){
    if(!row?.id||seen.has(row.id))throw new Error('Customer directory changed, refresh the list');
    seen.add(row.id);
    records.push(row);
   }
   if(data.length<pageSize)return records;
   offset+=data.length;
  }
  throw new Error('Customer directory exceeded the report size');
 };
 const [rows,firstPage]=await Promise.all([directory(),shipmentPage(0)]);
 const byId=new Map<string,any>();
 const byCode=new Map<string,any>();
 const normalizeCode=(value:any)=>String(value??'').normalize('NFKC').trim().toUpperCase().replace(/\s+/g,'');
 const finiteMoney=(value:any)=>{const n=Number(value??0);return Number.isFinite(n)?n:0};
 for(const row of rows){
  row.shipment_count=0;
  row.outstanding_amount=0;
  byId.set(String(row.id),row);
  for(const value of [row.gc_code,row.code,row.normalized_gc_code]){
   const key=normalizeCode(value);
   if(key&&!byCode.has(key))byCode.set(key,row);
  }
 }
 const branch=staffShipmentBranch(staff);
 const visibleCustomerIds=new Set<string>(),visibleCustomerCodes=new Set<string>();
 for(let start=0;start<100000;start+=pageSize){
  const page=start===0?firstPage:await shipmentPage(start);
  if(page.error)throw page.error;
  const shipmentRows:any[]=page.data||[];
  for(const shipment of shipmentRows){
   if(shipment.directory_customer_id)visibleCustomerIds.add(String(shipment.directory_customer_id));
   const visibleCode=normalizeCode(shipment.customer_gc_code);if(visibleCode)visibleCustomerCodes.add(visibleCode);
   let customer=shipment.directory_customer_id?byId.get(String(shipment.directory_customer_id)):null;
   if(!customer&&shipment.customer_gc_code)customer=byCode.get(normalizeCode(shipment.customer_gc_code))||null;
   if(!customer)continue;
   customer.shipment_count+=1;
   const status=String(shipment.operational_status||shipment.status||'').trim().toLowerCase();
   if(!['cancelled','canceled','void','voided'].includes(status)){
    customer.outstanding_amount+=Math.max(0,finiteMoney(shipment.total_amount)-finiteMoney(shipment.paid_amount));
   }
  }
  if(shipmentRows.length<pageSize){
   const visibleRows=branch?rows.filter((row:any)=>visibleCustomerIds.has(String(row.id))||[row.gc_code,row.code,row.normalized_gc_code].some((value:any)=>visibleCustomerCodes.has(normalizeCode(value)))):rows;
   return staffCanViewFinance(staff)?visibleRows:visibleRows.map(({outstanding_amount,total_spend,...safe}:any)=>safe);
  }
 }
 throw new Error('Customer summary reached the shipment safety limit; use a paginated report for more than 100,000 shipments');
}
// The caller supplies only a page anchor or an alert ID. Audience and staff
// identity are checked again next to the row in the database.
async function staffInbox(a:any,filter:string,before:string|null,mark:string|null=null){
 if(!a.staff?.is_active||!STAFF_ROLES.has(String(a.staff.role)))throw new Error('Staff permission required')
 if(!['all','unread'].includes(filter)||(before!==null&&!UUID.test(before))||
    (mark!==null&&!UUID.test(mark)))throw new Error('Invalid alert request')
 const {data,error}=await a.admin.rpc('gc_staff_alerts_v1',{
   p_staff:a.staff.id,p_filter:filter,p_before:before,p_mark:mark
 })
 if(error?.message==='gc_forbidden')throw new Error('Staff permission required')
 if(error?.message==='gc_alert_changed')throw new Error('Alert not found')
 if(error?.message==='gc_invalid')throw new Error('Invalid alert request')
 if(error||!data)throw new Error('Alert service unavailable')
 if(mark!==null){
  if(data.ok!==true||data.id!==mark)throw new Error('Unconfirmed alert acknowledgement')
 }else if(!Array.isArray(data.items)||data.items.length>8||
   !Number.isSafeInteger(data.unread)||!Number.isSafeInteger(data.total)||data.total<data.unread||
   data.unread<0||data.filter!==filter||data.before!==before||typeof data.more!=='boolean'){
  throw new Error('Alert service unavailable')
 }
 return data
}
// Version two combines role and personal rows without exposing other readers,
// notification URLs or message text to the lightweight bell refresh.
async function staffAlertCenter(a:any,filter:string,before:string|null,source:string|null,mark:string|null=null){
 const staff=a.staff
 if(!staff?.is_active||!STAFF_ROLES.has(staff.role)||staff.id!==a.user.id)throw new Error('Staff permission required')
 if(!['summary','unread','priority','personal','all'].includes(filter)||
    (before!==null&&(!UUID.test(before)||filter==='summary'))||
    (mark!==null&&(!UUID.test(mark)||before!==null||filter!=='unread'))||
    (source===null)!==(before===null&&mark===null)||
    (source!==null&&!['staff','personal'].includes(source)))throw new Error('Invalid alert request')
 if(staff.role==='finance'&&(filter==='personal'||source==='personal'))throw new Error('Staff permission required')
 const {data,error}=await a.admin.rpc('gc_staff_alerts_v2',{
  p_staff:staff.id,p_filter:filter,p_before:before,p_source:source,p_mark:mark
 })
 if(error?.message==='gc_forbidden')throw new Error('Staff permission required')
 if(error?.message==='gc_alert_changed')throw new Error('Alert not found')
 if(error?.message==='gc_invalid')throw new Error('Invalid alert request')
 const unavailable=()=>new Error('Alert service unavailable')
 if(error||data?.staff_id!==staff.id)throw unavailable()
 if(mark!==null){
  if(data.ok!==true||data.id!==mark||data.source!==source)throw new Error('Unconfirmed alert acknowledgement')
  return {ok:true,id:mark,source,staff_id:staff.id}
 }
 const {total,unread,priority,personal,personal_unread,latest,items,more}=data
 if(data.version!==2||data.filter!==filter||data.before!==before||data.before_source!==source||
    ![total,unread,priority,personal,personal_unread].every(n=>Number.isSafeInteger(n)&&n>=0)||
    unread>total||personal>total||personal_unread>personal||priority+personal_unread>unread||
    unread-personal_unread>total-personal||(staff.role==='finance'&&personal!==0)||
    (total===0?latest!==null:!Number.isFinite(Date.parse(latest)))||
    typeof more!=='boolean'||!Array.isArray(items)||items.length>8||(more&&items.length!==8)||
    (filter==='summary'&&items.length))throw unavailable()
 const rows=items.map((row:any)=>{
  if(!row||!UUID.test(row.id)||!['staff','personal'].includes(row.source)||typeof row.unread!=='boolean'||
     typeof row.priority!=='boolean'||typeof row.title!=='string'||!Number.isFinite(Date.parse(row.created_at))||
     (row.source==='personal'&&(staff.role==='finance'||row.priority))||
     (filter==='personal'&&row.source!=='personal')||(filter==='priority'&&!row.priority)||
     ((filter==='priority'||filter==='unread')&&!row.unread))throw unavailable()
  const {id,source,priority,unread,title,body,created_at}=row
  const quote=source==='personal'&&row.entity_type==='quote_request'&&UUID.test(row.entity_id)
  return {id,source,priority,unread,title,body:typeof body==='string'?body:null,created_at,
   ...(quote?{entity_type:'quote_request',entity_id:row.entity_id}:{})}
 })
 return {version:2,staff_id:staff.id,filter,before,before_source:source,
  total,unread,priority,personal,personal_unread,latest,more,items:rows}
}
async function alerts(admin:any,staff:any){const {data,error}=await admin.from('staff_alerts').select('*').order('created_at',{ascending:false}).limit(200);if(error)throw error;const role=String(staff?.role||'');return (data||[]).filter((x:any)=>!x.audience_role||x.audience_role===role)}
async function pricing(admin:any){const [rates,fx,rules]=await Promise.all([admin.from('pricing_rates').select('*').order('origin_key').order('transport_mode').order('product_type'),admin.from('exchange_rates').select('*').order('created_at',{ascending:false}).limit(20),admin.from('pricing_rules').select('*').order('created_at',{ascending:false})]);if(rates.error)throw rates.error;if(fx.error)throw fx.error;if(rules.error)throw rules.error;return {rates:rates.data||[],exchange_rates:fx.data||[],rules:rules.data||[]}}
async function finance(admin:any){
 const [tx,summary]=await Promise.all([admin.from('finance_transactions').select('*').order('created_at',{ascending:false}).limit(1000),admin.from('v_financial_summary').select('*').limit(1000)]);if(tx.error)throw tx.error;return {transactions:tx.data||[],summary:summary.data||[]}
}
async function chat(req:Request, a:any){
 const isStaff=!!a.staff?.is_active&&STAFF_ROLES.has(String(a.staff.role));
 const url=new URL(req.url);const threadId=url.searchParams.get('thread_id')
 let q=a.admin.from('customer_chat_threads').select('*').order('last_message_at',{ascending:false}).limit(100)
 if(!isStaff)q=q.eq('customer_user_id',a.user.id)
 if(threadId)q=q.eq('id',threadId)
 const {data:threads,error}=await q;if(error)throw error
 const ids=(threads||[]).map((x:any)=>x.id);let messages:any[]=[];if(ids.length){let mq=a.admin.from('customer_chat_messages').select('*').in('thread_id',ids).order('created_at',{ascending:true});const r=await mq;if(r.error)throw r.error;messages=r.data||[]}
 return {threads:threads||[],messages}
}
async function post(req:Request,a:any){
 const body=await req.json();const action=text(body.action);const data=body.data||{};const isStaff=!!a.staff?.is_active&&STAFF_ROLES.has(String(a.staff.role));
 if(['customer_create','customer_update','customer_delete','pricing_update','fx_update','alert_create','shipment_update'].includes(action)&&(!isStaff||!WRITE_ROLES.has(String(a.staff.role))))throw new Error('Admin permission required')
 if(action==='quote_calculate'){
  if(!isStaff) throw new Error('Staff permission required');
  const actual=Number(data.actual_weight??data.actual_weight_kg??0);
  const length=Number(data.length_cm??0);
  const width=Number(data.width_cm??0);
  const height=Number(data.height_cm??0);
  const rate=Number(data.rate??0);
  const inputs=[actual,length,width,height,rate];
  if(!inputs.every(Number.isFinite)||inputs.some((value)=>value<0)) throw new Error('Invalid quote calculation input');
  const volumetric=length*width*height/6000;
  const chargeable=Math.max(actual,volumetric);
  const total=chargeable*rate;
  if(![volumetric,chargeable,total].every(Number.isFinite)) throw new Error('Invalid quote calculation input');
  const round=(value:number)=>Math.round((value+Number.EPSILON)*100)/100;
  const submittedCurrency=text(data.currency).toUpperCase();
  const currency=['USD','IQD'].includes(submittedCurrency)?submittedCurrency:'USD';
  return {actual_weight:round(actual),volumetric_weight:round(volumetric),chargeable_weight:round(chargeable),rate:round(rate),total:round(total),currency};
 }
 if(action==='customer_create'){
  const code=gc(data.gc_code||data.code)||`GC-${String(Math.floor(1000+Math.random()*9000))}`;const password=text(data.password)||crypto.randomUUID().slice(0,12)+'Aa!';
  const email=text(data.email)||`${code.toLowerCase()}@globall-cloud.local`;const {data:u,error:ue}=await a.admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{full_name:text(data.name),gc_code:code,phone:text(data.phone)}});if(ue)throw ue
  const {data:row,error}=await a.admin.from('customer_directory').insert({code,gc_code:code,normalized_gc_code:code,name:text(data.name)||'Customer',phone:text(data.phone),email,auth_user_id:u.user.id,is_active:true,city:text(data.city),delivery_location:text(data.delivery_location),preferred_language:text(data.preferred_language)||'ckb',preferred_contact_channel:text(data.preferred_contact_channel)||'whatsapp'}).select('*').single();if(error)throw error
  return {customer:row,temporary_password:password}
 }
 if(action==='customer_update'){const id=text(data.id);const patch={name:text(data.name),phone:text(data.phone),phone2:text(data.phone2),email:text(data.email),city:text(data.city),delivery_location:text(data.delivery_location),note:text(data.note),is_active:data.is_active!==false,preferred_language:text(data.preferred_language)||'ckb',preferred_contact_channel:text(data.preferred_contact_channel)||'whatsapp',updated_at:new Date().toISOString()};const {data:row,error}=await a.admin.from('customer_directory').update(patch).eq('id',id).select('*').single();if(error)throw error;return {customer:row}}
 if(action==='customer_delete'){const id=text(data.id);const {data:row,error}=await a.admin.from('customer_directory').update({is_active:false,updated_at:new Date().toISOString()}).eq('id',id).select('id,gc_code,name,is_active').single();if(error)throw error;return {customer:row}}
 if(action==='pricing_update'){const id=text(data.id);const patch:any={amount:Number(data.amount),transit_min_days:data.transit_min_days==null?null:Number(data.transit_min_days),transit_max_days:data.transit_max_days==null?null:Number(data.transit_max_days),is_active:data.is_active!==false,notes:text(data.notes),updated_by:a.staff.id,updated_at:new Date().toISOString()};const {data:row,error}=await a.admin.from('pricing_rates').update(patch).eq('id',id).select('*').single();if(error)throw error;await a.admin.from('staff_activity_log').insert({staff_id:a.staff.id,staff_name:a.staff.full_name,action:'pricing.update',target_id:id,details:JSON.stringify({amount:patch.amount})});return {rate:row}}
 if(action==='fx_update'){
   return {rate:await manualRate(a.admin,a.staff,data.usd_to_iqd,data.source,data.expected_id)}
 }
 if(action==='alert_create'){const {data:row,error}=await a.admin.from('staff_alerts').insert({kind:text(data.kind)||'info',title:text(data.title)||'Alert',body:text(data.body),entity_type:text(data.entity_type),entity_id:text(data.entity_id),action_url:text(data.action_url),severity:text(data.severity)||'normal',audience_role:text(data.audience_role)||null}).select('*').single();if(error)throw error;return {alert:row}}
 if(action==='staff_inbox_read')return await staffAlertCenter(a,'unread',null,text(data.source),text(data.id).toLowerCase())
 if(action==='alert_read')return await staffInbox(a,'unread',null,text(data.id).toLowerCase())
 if(action==='shipment_update'){const id=text(data.id);const patch:any={status:text(data.status),operational_status:text(data.operational_status||data.status),transport_mode:text(data.transport_mode),origin_warehouse:text(data.origin_warehouse),destination_warehouse:text(data.destination_warehouse),cargo_description:text(data.cargo_description),carton_count:Number(data.carton_count||0),actual_weight_kg:data.actual_weight_kg==null?null:Number(data.actual_weight_kg),length_cm:data.length_cm==null?null:Number(data.length_cm),width_cm:data.width_cm==null?null:Number(data.width_cm),height_cm:data.height_cm==null?null:Number(data.height_cm),volumetric_weight_kg:data.length_cm&&data.width_cm&&data.height_cm?Number(data.length_cm)*Number(data.width_cm)*Number(data.height_cm)/6000:null,chargeable_weight_kg:data.chargeable_weight_kg==null?null:Number(data.chargeable_weight_kg),updated_at:new Date().toISOString()};if(patch.chargeable_weight_kg==null)patch.chargeable_weight_kg=Math.max(Number(patch.actual_weight_kg||0),Number(patch.volumetric_weight_kg||0));const {data:row,error}=await a.admin.from('shipments').update(patch).eq('id',id).select('*').single();if(error)throw error;const ev=await a.admin.from('shipment_tracking_events').insert({shipment_id:id,status_key:patch.status||row.status||'received_origin',title:'Shipment نوێکرایەوە',note:text(data.note)||`دۆخی بار لەلایەن ${a.staff.full_name} نوێکرایەوە.`,location_label:row.current_location_label||row.origin_warehouse||null,created_by:a.staff.id,created_by_name:a.staff.full_name,is_public:true}).select('id').single();if(ev.error)throw ev.error;await a.admin.from('staff_activity_log').insert({staff_id:a.staff.id,staff_name:a.staff.full_name,action:'shipment.update',target_id:id,details:JSON.stringify({...patch,tracking_event_id:ev.data.id})});return {shipment:row,tracking_event_id:ev.data.id}}
 if(action==='chat_send'){
  const bodyText=text(data.body); if(!bodyText||bodyText.length>4000)throw new Error('Message must be between 1 and 4000 characters');
  let threadId=text(data.thread_id); let thread:any=null;
  if(threadId){const tr=await a.admin.from('customer_chat_threads').select('id,customer_user_id,status').eq('id',threadId).maybeSingle();if(tr.error)throw tr.error;thread=tr.data;if(!thread)throw new Error('Chat thread not found');if(!isStaff&&String(thread.customer_user_id)!==String(a.user.id))throw new Error('Forbidden');if(isStaff&&thread.status==='closed')throw new Error('Chat thread is closed');}
  if(!threadId){
    const customerId=isStaff?text(data.customer_user_id):a.user.id;if(!customerId)throw new Error('Customer is required');
    const r=await a.admin.from('customer_chat_threads').insert({customer_user_id:customerId,gc_code:gc(data.gc_code),subject:text(data.subject)||'Support',status:'open',priority:text(data.priority)||'normal',assigned_staff_id:isStaff?a.staff.id:null}).select('id').single();if(r.error)throw r.error;threadId=r.data.id;
  }
  const r=await a.admin.from('customer_chat_messages').insert({thread_id:threadId,sender_user_id:a.user.id,sender_type:isStaff?'staff':'customer',body:bodyText,attachments:Array.isArray(data.attachments)?data.attachments:[]}).select('*').single();if(r.error)throw r.error;
  const update:any={last_message_at:new Date().toISOString(),updated_at:new Date().toISOString()};if(isStaff)update.assigned_staff_id=a.staff.id;await a.admin.from('customer_chat_threads').update(update).eq('id',threadId);
  return {message:r.data,thread_id:threadId}
 }
 throw new Error('Unsupported action')
}
Deno.serve(async(req)=>{if(req.method==='OPTIONS')return new Response(null,{headers:cors(req)});try{const a=await actor(req);if(req.method==='POST')return json(req,await post(req,a));const u=new URL(req.url);const kind=text(u.searchParams.get('kind'))||'overview';const staffOnly=['shipments','shipment','customers','alerts','pricing','finance','chat'];if(staffOnly.includes(kind)&&(!a.staff?.is_active||!STAFF_ROLES.has(String(a.staff.role))))throw new Error('Staff permission required');if(kind==='shipments'){const pageRaw=Number(u.searchParams.get('page'));const pageSizeRaw=Number(u.searchParams.get('page_size'));const page=Number.isInteger(pageRaw)&&pageRaw>0?Math.min(10000,pageRaw):1;const pageSize=Number.isInteger(pageSizeRaw)&&pageSizeRaw>0?Math.min(500,pageSizeRaw):500;return json(req,await listShipments(a.admin,gc(u.searchParams.get('gc'))||undefined,page,pageSize,a.staff))}if(kind==='shipment')return json(req,await shipmentDetail(a.admin,text(u.searchParams.get('id')),a.staff));if(kind==='customers')return json(req,{items:await customers(a.admin,a.staff)});if(kind==='alerts'&&u.searchParams.has('inbox')){
   const before=u.searchParams.get('before');
   if(u.searchParams.get('v')==='2')return json(req,await staffAlertCenter(a,text(u.searchParams.get('inbox')),before?.toLowerCase()??null,u.searchParams.get('source')));
   return json(req,await staffInbox(a,text(u.searchParams.get('inbox')),before===null?null:text(before).toLowerCase()));
 }
 if(kind==='alerts')return json(req,{items:await alerts(a.admin,a.staff)});if(kind==='pricing')return json(req,await pricing(a.admin));if(kind==='finance'){if(!FINANCE_ROLES.has(String(a.staff?.role||'')))throw new Error('Finance permission required');return json(req,await finance(a.admin))}if(kind==='chat')return json(req,await chat(req,a));return json(req,{ok:true,service:'operations-v4',time:new Date().toISOString()})}catch(e){if(e instanceof MarketError)return json(req,{error:e.code},e.status);const m=e instanceof Error?e.message:String(e);const s=/Unauthorized/i.test(m)?401:/permission|Forbidden/i.test(m)?403:/not found|required|Invalid|Unsupported action/i.test(m)?400:500;return json(req,{error:m},s)}})