import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

// Erbil time in Sorani with English digits, e.g. "14 کانوونی یەکەم 2026 · 12:30".
// Built by hand: the ku-IQ locale prints Kurmanji ("2026 M12 14 12:22 PM").
const CKB_MONTHS = ['کانوونی دووەم', 'شوبات', 'ئازار', 'نیسان', 'ئایار', 'حوزەیران', 'تەمووز', 'ئاب', 'ئەیلوول', 'تشرینی یەکەم', 'تشرینی دووەم', 'کانوونی یەکەم']
const ERBIL_PARTS = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Baghdad' })
function erbilTime(value: Date): string {
  if (Number.isNaN(value.getTime())) return '—'
  const part = Object.fromEntries(ERBIL_PARTS.formatToParts(value).map(({ type, value: v }) => [type, v]))
  return `${Number(part.day)} ${CKB_MONTHS[Number(part.month) - 1]} ${part.year} · ${part.hour}:${part.minute}`
}
const ALLOWED_ORIGINS=new Set(['https://globallcloud.com', 'https://globall-cloud.pages.dev'])
const ALLOWED_ROLES=new Set(['admin','super_admin','warehouse','warehouse_china','warehouse_uae','warehouse_erbil','operations','delivery'])
const BUCKET='warehouse-receipts'
const MSDS_BUCKET='customer-msds-documents'
const MAX_MSDS_BYTES=10*1024*1024
const MSDS_MIME_BY_EXTENSION:Record<string,string[]>={pdf:['application/pdf'],jpg:['image/jpeg','image/jpg','image/pjpeg'],jpeg:['image/jpeg','image/jpg','image/pjpeg'],png:['image/png'],webp:['image/webp']}
const SIGNED_URL_TTL=60*60*24
const MAX_RECEIPT_PHOTOS=8
const MAX_RECEIPT_PHOTO_BYTES=12*1024*1024
const MAX_RECEIPT_TOTAL_PHOTO_BYTES=48*1024*1024
const PHOTO_MIME_BY_EXTENSION:Record<string,string[]> = {
 jpg:['image/jpeg','image/jpg','image/pjpeg'],jpeg:['image/jpeg','image/jpg','image/pjpeg'],
 png:['image/png'],webp:['image/webp'],heic:['image/heic','image/heif'],heif:['image/heif','image/heic']
}
function photoMimeType(file:File){
 const extension=String(file.name||'').split('.').pop()?.toLowerCase()||''
 const allowed=PHOTO_MIME_BY_EXTENSION[extension]
 if(!allowed)return null
 const supplied=String(file.type||'').split(';')[0].trim().toLowerCase()
 if(supplied&&!allowed.includes(supplied))return null
 return supplied==='image/pjpeg'||supplied==='image/jpg'?'image/jpeg':(supplied||allowed[0])
}
function coordinate(value:FormDataEntryValue|null,min:number,max:number){
 if(typeof value!=='string'||!value.trim())return null
 const parsed=Number(value)
 return Number.isFinite(parsed)&&parsed>=min&&parsed<=max?parsed:null
}
function timestampIso(value:string|null,fallback:string){
 if(!value)return fallback
 const parsed=new Date(value)
 return Number.isFinite(parsed.getTime())?parsed.toISOString():fallback
}
function cors(req:Request){const origin=req.headers.get('origin')||'';return{'Access-Control-Allow-Origin':ALLOWED_ORIGINS.has(origin)?origin:'https://globall-cloud.pages.dev','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info, x-supabase-auth-token, x-idempotency-key','Access-Control-Allow-Methods':'GET,POST,OPTIONS',...(req.method==='OPTIONS'&&ALLOWED_ORIGINS.has(origin)?{'Access-Control-Max-Age':'600'}:{}),'Cache-Control':'no-store','Vary':'Origin'}}
function json(req:Request,body:unknown,status=200){return new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8',...cors(req)}})}
function text(v:FormDataEntryValue|null){if(typeof v!=='string')return null;const s=v.trim();return s||null}
const WAYBILL=/^[A-Z0-9._/-]{5,160}$/;
function normalizeWaybill(value:string|null){
 if(!value)return null;
 const normalized=value.normalize('NFKC').toUpperCase().replace(/\s+/g,'');
 if(/^LDEL-[0-9]{42}$/.test(normalized))throw new Error('Local delivery label is not a warehouse tracking number');
 // Preserve any non-standard references submitted through legacy forms.
 return WAYBILL.test(normalized)?normalized:value;
}
class TrackingConflict extends Error {
 constructor(){super('Tracking number already received.')}
}
function captureMethod(value:string|null,barcode:boolean){
 if(value==='camera_barcode')return 'barcode';
 return value&&['barcode','ocr','manual','import'].includes(value)?value:barcode?'barcode':'manual';
}
function num(v:FormDataEntryValue|null){const s=text(v);if(!s)return null;const n=Number(s);return Number.isFinite(n)&&n>=0?n:null}
function gcCode(v:string|null){if(!v)return null;const n=v.normalize('NFKC').toUpperCase().replace(/[–—−]/g,'-').replace(/\s+/g,'');return/^GC-[A-Z0-9-]{2,30}$/.test(n)?n:null}
function stageForLocation(location:string|null){const v=String(location||'').toLowerCase();if(v==='china')return'china_received';if(v==='dubai'||v==='uae')return'uae_arrived';if(v==='erbil')return'erbil_arrived';return'received'}
function isDubaiLocation(location:unknown){const v=String(location??'').normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ');return /^(dubai|uae|united arab emirates|دوبەی|دوبی)$/.test(v)}
function hubForLocation(location:string|null){const v=String(location||'').toLowerCase();if(v==='china')return'china';if(v==='dubai'||v==='uae')return'dubai';if(v==='erbil')return'erbil';return v||'warehouse'}
function locationAllowed(staff:Record<string,any>,location:string){
 const role=String(staff.role||'');
 const target=hubForLocation(location);
 if(role==='super_admin'||role==='admin')return true;
 if(role==='warehouse_china'&&target!=='china')return false;
 if(role==='warehouse_uae'&&target!=='dubai')return false;
 if(role==='warehouse_erbil'&&target!=='erbil')return false;
 const branch=String(staff.branch||'all').toLowerCase();
 const branchHub=hubForLocation(branch);
 if(branch!=='all'&&branchHub&&branchHub!=='all'&&target!==branchHub)return false;
 return true;
}
function safeName(name:string){return name.normalize('NFKC').replace(/[^A-Za-z0-9._-]+/g,'_').slice(-120)||'package.jpg'}
async function ensureReceiptCartons(admin:SupabaseClient,staff:Record<string,any>,receipt:Record<string,any>,code:string,location:string,cartonCount:number){
 if(!receipt?.id||!receipt?.directory_customer_id)throw new Error('Receipt is missing its customer link');
 if(!Number.isInteger(cartonCount)||cartonCount<1||cartonCount>999)throw new Error('Carton count must be between 1 and 999');
 const normalized=gcCode(code);
 if(!normalized)throw new Error('Valid GC code is required for every carton');
 const receiptToken=String(receipt.id).replace(/-/g,'').slice(0,12).toUpperCase();
 const receivedAt=receipt.received_at?new Date(receipt.received_at).toISOString():new Date().toISOString();
 const now=new Date().toISOString();
 const rows=Array.from({length:cartonCount},(_,index)=>{
  const cartonIndex=index+1;
  const cartonLabel=String(cartonIndex).padStart(3,'0');
  return{
   receipt_id:receipt.id,
   customer_directory_id:receipt.directory_customer_id,
   gc_code:normalized,
   carton_index:cartonIndex,
   carton_total:cartonCount,
   carton_code:`${normalized}-${receiptToken}-C${cartonLabel}`,
   warehouse_location:location,
   received_at:receivedAt,
   created_by:staff.id,
   created_by_name:staff.full_name||null,
   notes:receipt.notes||receipt.description||null,
   updated_at:now
  };
 });
 const saved=await admin.from('warehouse_receipt_cartons').upsert(rows,{onConflict:'receipt_id,carton_index',ignoreDuplicates:true});
 if(saved.error)throw saved.error;
 const result=await admin.from('warehouse_receipt_cartons')
  .select('id,receipt_id,customer_directory_id,gc_code,carton_index,carton_total,carton_code,warehouse_location,received_at,status,package_id,created_by_name,notes,created_at')
  .eq('receipt_id',receipt.id)
  .eq('customer_directory_id',receipt.directory_customer_id)
  .order('carton_index',{ascending:true});
 if(result.error)throw result.error;
 const cartons=result.data||[];
 if(cartons.length!==cartonCount)throw new Error(`Carton manifest incomplete: expected ${cartonCount}, found ${cartons.length}`);
 return cartons;
}
function storagePath(value:unknown){const raw=String(value||'').trim();if(!raw)return null;if(!raw.startsWith('http'))return raw.replace(/^\/+/, '');const markers=[`/storage/v1/object/public/${BUCKET}/`,`/storage/v1/object/sign/${BUCKET}/`,`/storage/v1/object/authenticated/${BUCKET}/`];for(const marker of markers){const index=raw.indexOf(marker);if(index>=0)return decodeURIComponent(raw.slice(index+marker.length).split('?')[0])}return null}
async function signedPhotos(admin:SupabaseClient,photos:unknown){const values=Array.isArray(photos)?photos:[];const paths=values.map(storagePath).filter((v):v is string=>Boolean(v));if(!paths.length)return[];const{data,error}=await admin.storage.from(BUCKET).createSignedUrls(paths,SIGNED_URL_TTL);if(error)throw error;return(data||[]).map(item=>item.signedUrl).filter((v):v is string=>Boolean(v))}
function nextDeliveryTimeOutsideQuietHours(quietStart:unknown,quietEnd:unknown,now=new Date()){
 const parse=(value:unknown)=>{const match=String(value||'').match(/^(\d{1,2}):(\d{2})/);if(!match)return null;const h=Number(match[1]),m=Number(match[2]);return h>=0&&h<24&&m>=0&&m<60?h*60+m:null};
 const start=parse(quietStart),end=parse(quietEnd);
 if(start===null||end===null||start===end)return now.toISOString();
 const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Baghdad',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now);
 const hour=Number(parts.find(p=>p.type==='hour')?.value||0),minute=Number(parts.find(p=>p.type==='minute')?.value||0),current=hour*60+minute;
 const quiet=start<end?(current>=start&&current<end):(current>=start||current<end);
 if(!quiet)return now.toISOString();
 let delay=(end-current+1440)%1440;if(delay===0)delay=1440;
 return new Date(now.getTime()+delay*60000+1000).toISOString();
}
async function cancelQueuedReceiptChannel(admin:SupabaseClient,eventKey:string,channel:'email'|'whatsapp',reason:string){
 const {data,error}=await admin.from('notification_outbox')
  .update({status:'cancelled',last_error:reason,updated_at:new Date().toISOString()})
  .eq('event_key',eventKey).eq('channel',channel).in('status',['pending','processing','retry','queued'])
  .select('id');
 if(error)throw error;
 return (data||[]).length;
}
async function queueReceiptNotifications(admin:SupabaseClient,receipt:Record<string,any>,knownCustomer?:Record<string,any>,signedPhotoUrls?:string[]){
 const errors:string[]=[];
 let customer=knownCustomer||null;
 if(!customer&&receipt.directory_customer_id){
  const r=await admin.from('customer_directory').select('id,code,gc_code,name,phone,phone2,whatsapp_phone,email,auth_user_id,preferred_language').eq('id',receipt.directory_customer_id).maybeSingle();
  if(r.error)errors.push('customer_lookup: '+r.error.message);else customer=r.data;
 }
 if(!customer)return{ok:false,account_linked:false,in_app_queued:false,whatsapp_queued:false,email_queued:false,whatsapp_opted_in:false,email_opted_in:false,photo_count:0,errors:[...errors,'Customer directory record was not found.']};
 const metadata=receipt.label_metadata&&typeof receipt.label_metadata==='object'?receipt.label_metadata:{};
 const gc=String(customer.gc_code||customer.code||receipt.gc_code_detected||receipt.gc_code||'').normalize('NFKC').trim().toUpperCase();
 const warehouse=String(receipt.location||receipt.source_warehouse||receipt.warehouse||'warehouse');
 const isDubaiWarehouse=isDubaiLocation(warehouse);
 if(!isDubaiWarehouse){
  const eventKey=`warehouse_received:${String(receipt.id)}`;
  for(const channel of ['whatsapp','email'] as const){
   try{await cancelQueuedReceiptChannel(admin,eventKey,channel,'Customer notifications are only sent for Dubai warehouse receipts.')}catch(error){errors.push(`${channel}_cancel: `+(error instanceof Error?error.message:String(error)))}
  }
  return{ok:errors.length===0,account_linked:Boolean(customer.auth_user_id),in_app_queued:false,whatsapp_queued:false,email_queued:false,whatsapp_opted_in:false,email_opted_in:false,external_opt_in:false,not_applicable:true,photo_count:Array.isArray(signedPhotoUrls)?signedPhotoUrls.length:Array.isArray(receipt.photos)?receipt.photos.length:0,errors};
 }
 const cartons=Math.max(1,Number(receipt.carton_count??metadata.total_packages??1)||1);
 const weight=Number(receipt.weight_actual??metadata.gross_weight_kg??0)||0;
 const photos=Array.isArray(signedPhotoUrls)?signedPhotoUrls:await signedPhotos(admin,receipt.photos);
 let cartonRows:Array<Record<string,any>>=Array.isArray(receipt.cartons)?receipt.cartons:[];
 if(!cartonRows.length&&receipt.id&&receipt.directory_customer_id){
  const cartonResult=await admin.from('warehouse_receipt_cartons')
   .select('carton_index,carton_total,carton_code,warehouse_location,received_at,status')
   .eq('receipt_id',receipt.id).eq('customer_directory_id',receipt.directory_customer_id)
   .order('carton_index',{ascending:true});
  if(cartonResult.error)errors.push('cartons: '+cartonResult.error.message);
  else cartonRows=cartonResult.data||[];
 }
 const cartonCodes=cartonRows.map(x=>String(x.carton_code||'')).filter(Boolean);
 const cartonLine=cartonCodes.length
  ? `کۆدی کارتۆنەکان: ${cartonCodes.slice(0,15).join(', ')}${cartonCodes.length>15?` و ${cartonCodes.length-15} دانەی تر`:''}`
  : 'کۆدی تاکەکارتۆن: لە تۆماری وەرگرتندا بەردەست نییە';
 const eventKey=`warehouse_received:${String(receipt.id)}`;
 const actionUrl='/#shipmentsSection';
 const receivedAt=receipt.received_at||new Date().toISOString();
 const localTime=erbilTime(new Date(receivedAt));
 const title='کاڵاکەت لە کۆگای دوبەی وەرگیرا';
 const detailedBodyText = [
  `GC: ${gc}`,
  `کۆگا: ${warehouse}`,
  `کارتۆن: ${cartons}`,
  cartonLine,
  `کێش: ${weight>0?`${weight} kg`:'تۆمارنەکراوە'}`,
  `بەروار و کات (هەولێر): ${localTime}`,
  `ژمارەی وێنەکان: ${photos.length}`,
  `Batch: ${String(receipt.batch_code||'—')}`,
 ].join('\n');
 const payloadBase={title,body:detailedBodyText,action_url:actionUrl,gc_code:gc,warehouse,carton_count:cartons,carton_codes:cartonCodes,weight_kg:weight||null,receipt_id:String(receipt.id),batch_code:String(receipt.batch_code||''),received_at:String(receivedAt),photo_count:photos.length,media_url:photos[0]||null};
 let preferences:Record<string,any>|null=null;
 if(customer.auth_user_id){
  const result=await admin.from('customer_notification_preferences').select('email_enabled,whatsapp_enabled,in_app_enabled,quiet_hours_start,quiet_hours_end').eq('customer_user_id',customer.auth_user_id).maybeSingle();
  if(result.error)errors.push('preferences: '+result.error.message);else preferences=result.data;
 }
 // In-app notifications default on for linked customers; external channels require explicit opt-in.
 const inAppAllowed=Boolean(customer.auth_user_id)&&preferences?.in_app_enabled!==false;
 const whatsappOptedIn=preferences?.whatsapp_enabled===true;
 const emailOptedIn=preferences?.email_enabled===true;
 const nextAttemptAt=nextDeliveryTimeOutsideQuietHours(preferences?.quiet_hours_start,preferences?.quiet_hours_end);
 let inAppQueued=false,whatsappQueued=false,emailQueued=false;
 if(inAppAllowed){
  const r=await admin.from('customer_notifications').upsert({
   customer_user_id:customer.auth_user_id,shipment_id:receipt.shipment_id?String(receipt.shipment_id):null,
   kind:'warehouse_received',event_key:eventKey,title,body:detailedBodyText,action_url:actionUrl
  },{onConflict:'customer_user_id,event_key',ignoreDuplicates:true});
  if(r.error)errors.push('in_app: '+r.error.message);else inAppQueued=true;
 }
 const whatsappRecipient=String(customer.whatsapp_phone||customer.phone||customer.phone2||'').trim();
 if(whatsappOptedIn&&whatsappRecipient){
  const r=await admin.from('notification_outbox').upsert({
   customer_user_id:customer.auth_user_id||null,shipment_id:receipt.shipment_id?String(receipt.shipment_id):null,
   channel:'whatsapp',event_key:eventKey,recipient:whatsappRecipient,next_attempt_at:nextAttemptAt,
   payload:{...payloadBase,template_name:Deno.env.get('WHATSAPP_TEMPLATE_NAME')||'globall_warehouse_received',template_language:String(customer.preferred_language||'ckb')}
  },{onConflict:'event_key,channel',ignoreDuplicates:true});
  if(r.error)errors.push('whatsapp: '+r.error.message);else whatsappQueued=true;
 }else{
  try{await cancelQueuedReceiptChannel(admin,eventKey,'whatsapp','Customer has not opted in to WhatsApp notifications.')}catch(error){errors.push('whatsapp_cancel: '+(error instanceof Error?error.message:String(error)))}
 }
 const emailRecipient=String(customer.email||'').trim();
 if(emailOptedIn&&emailRecipient){
  const r=await admin.from('notification_outbox').upsert({
   customer_user_id:customer.auth_user_id||null,shipment_id:receipt.shipment_id?String(receipt.shipment_id):null,
   channel:'email',event_key:eventKey,recipient:emailRecipient,next_attempt_at:nextAttemptAt,payload:{...payloadBase,subject:title}
  },{onConflict:'event_key,channel',ignoreDuplicates:true});
  if(r.error)errors.push('email: '+r.error.message);else emailQueued=true;
 }else{
  try{await cancelQueuedReceiptChannel(admin,eventKey,'email','Customer has not opted in to email notifications.')}catch(error){errors.push('email_cancel: '+(error instanceof Error?error.message:String(error)))}
 }
 return{ok:errors.length===0,account_linked:Boolean(customer.auth_user_id),in_app_queued:inAppQueued,whatsapp_queued:whatsappQueued,email_queued:emailQueued,whatsapp_opted_in:whatsappOptedIn,email_opted_in:emailOptedIn,external_opt_in:whatsappOptedIn||emailOptedIn,photo_count:photos.length,next_external_attempt_at:nextAttemptAt,errors};
}

async function actor(req:Request){const url=Deno.env.get('SUPABASE_URL')!;const anon=Deno.env.get('SUPABASE_ANON_KEY')||Deno.env.get('SUPABASE_PUBLISHABLE_KEY')!;const service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;const auth=req.headers.get('Authorization')||'';if(!auth.toLowerCase().startsWith('bearer '))throw new Error('Unauthorized');const authClient=createClient(url,anon,{global:{headers:{Authorization:auth}},auth:{persistSession:false}});const{data,error}=await authClient.auth.getUser();if(error||!data.user)throw new Error('Unauthorized');const admin=createClient(url,service,{auth:{persistSession:false}});const{data:staff,error:staffError}=await admin.from('staff').select('id,full_name,role,branch,is_active').eq('id',data.user.id).maybeSingle();if(staffError)throw staffError;if(!staff?.is_active||!ALLOWED_ROLES.has(String(staff.role)))throw new Error('Warehouse permission required');return{admin,staff}}
async function linkShipmentChain(
 admin:SupabaseClient,
 staff:Record<string,any>,
 receiptId:string,
 customerAuthUserId:string|null,
 code:string,
 batchCode:string,
 location:string,
 stage:string,
 metadata:Record<string,unknown>,
 explicitShipmentId:string|null,
 idempotency:string
){
 let shipmentId=explicitShipmentId;
 if(!shipmentId){
  const lookup=await admin.from('shipments')
   .select('id,customer_user_id,directory_customer_id,customer_gc_code,current_step_index,operational_status,current_location_label')
   .eq('external_reference',batchCode).maybeSingle();
  if(lookup.error)throw lookup.error;
  shipmentId=lookup.data?.id||null;
 }
 const receiptResult=await admin.from('warehouse_receipts')
  .select('id,directory_customer_id,gc_code,gc_code_detected,received_at,carton_count,weight_actual,photos,location,source_warehouse,warehouse')
  .eq('id',receiptId).maybeSingle();
 if(receiptResult.error)throw receiptResult.error;
 const receipt=receiptResult.data;
 if(!receipt)throw new Error('Warehouse receipt not found for carton linking');
 const cartonResult=await admin.from('warehouse_receipt_cartons')
  .select('id,customer_directory_id,gc_code,carton_index,carton_total,carton_code,warehouse_location,received_at,status,package_id')
  .eq('receipt_id',receiptId).eq('customer_directory_id',receipt.directory_customer_id)
  .order('carton_index',{ascending:true});
 if(cartonResult.error)throw cartonResult.error;
 const cartons=cartonResult.data||[];
 if(!cartons.length)return{linked:false,reason:'carton_manifest_empty',cartons_linked:0};
 const wantedCode=gcCode(code);
 const activeShipment=(row:Record<string,any>)=>!['delivered','completed','cancelled'].includes(String(row.status||row.operational_status||'').toLowerCase());
 // If the batch reference does not explicitly identify a shipment, auto-link only
 // when exactly one active shipment belongs to this verified customer. Never guess
 // between multiple shipments: receipt manifest + owner notification still succeed.
 if(!shipmentId&&receipt.directory_customer_id){
  const directoryResult=await admin.from('shipments')
   .select('id,customer_user_id,directory_customer_id,customer_gc_code,current_step_index,operational_status,current_location_label,status,created_at')
   .eq('directory_customer_id',receipt.directory_customer_id)
   .order('created_at',{ascending:false}).limit(30);
  if(directoryResult.error)throw directoryResult.error;
  const activeDirectoryShipments=(directoryResult.data||[]).filter(activeShipment);
  if(activeDirectoryShipments.length===1)shipmentId=String(activeDirectoryShipments[0].id);
  else if(activeDirectoryShipments.length>1)return{linked:false,reason:'multiple_matching_shipments',cartons_linked:cartons.length,carton_codes:cartons.map((x:any)=>x.carton_code),candidate_count:activeDirectoryShipments.length};
 }
 if(!shipmentId&&wantedCode){
  const gcResult=await admin.from('shipments')
   .select('id,customer_user_id,directory_customer_id,customer_gc_code,current_step_index,operational_status,current_location_label,status,created_at')
   .eq('customer_gc_code',wantedCode)
   .order('created_at',{ascending:false}).limit(30);
  if(gcResult.error)throw gcResult.error;
  const activeGcShipments=(gcResult.data||[]).filter(activeShipment);
  if(activeGcShipments.length===1)shipmentId=String(activeGcShipments[0].id);
  else if(activeGcShipments.length>1)return{linked:false,reason:'multiple_matching_shipments',cartons_linked:cartons.length,carton_codes:cartons.map((x:any)=>x.carton_code),candidate_count:activeGcShipments.length};
 }
 if(!shipmentId)return{linked:false,reason:'no_shipment_id',cartons_linked:cartons.length,carton_codes:cartons.map((x:any)=>x.carton_code)};
 const shipmentResult=await admin.from('shipments')
  .select('id,customer_user_id,directory_customer_id,customer_gc_code,current_step_index,operational_status,current_location_label,status')
  .eq('id',shipmentId).maybeSingle();
 if(shipmentResult.error)throw shipmentResult.error;
 const shipment=shipmentResult.data;
 if(!shipment)throw new Error(`Shipment ${shipmentId} was not found`);
 const shipmentCode=gcCode(String(shipment.customer_gc_code||''));
 let ownerMatched=false;
 if(shipment.directory_customer_id){
  if(String(shipment.directory_customer_id)!==String(receipt.directory_customer_id))throw new Error(`Shipment ${shipmentId} belongs to a different customer directory account`);
  ownerMatched=true;
 }
 if(shipment.customer_gc_code){
  if(!shipmentCode||!wantedCode||shipmentCode!==wantedCode)throw new Error(`Shipment ${shipmentId} GC code does not match ${code}`);
  ownerMatched=true;
 }
 if(shipment.customer_user_id){
  if(customerAuthUserId&&String(shipment.customer_user_id)!==String(customerAuthUserId))throw new Error(`Shipment ${shipmentId} login account does not match ${code}`);
  if(customerAuthUserId&&String(shipment.customer_user_id)===String(customerAuthUserId))ownerMatched=true;
  if(!customerAuthUserId&&!shipment.directory_customer_id&&!shipment.customer_gc_code)throw new Error(`Shipment ${shipmentId} owner cannot be verified for ${code}`);
 }
 if(!ownerMatched)throw new Error(`Shipment ${shipmentId} owner cannot be verified for ${code}; link the correct customer GC account first`);
 const now=new Date().toISOString();
 const packageIds:string[]=[];
 for(const carton of cartons){
  // A batch weight must not be copied to every carton. Keep individual package
  // weight only when the receipt contains exactly one carton.
  const packageWeight=cartons.length===1?(metadata.gross_weight_kg??null):null;
  const packageResult=await admin.rpc('upsert_shipment_package',{
   p_actor_id:staff.id,
   p_shipment_id:String(shipmentId),
   p_package_code:String(carton.carton_code),
   p_weight_kg:packageWeight,
   p_length_cm:null,p_width_cm:null,p_height_cm:null,
   p_hub_code:hubForLocation(location),
   p_status:'received',
   p_metadata:{
    gc_code:wantedCode,
    customer_directory_id:receipt.directory_customer_id,
    batch_code:batchCode,
    receipt_id:receiptId,
    carton_code:carton.carton_code,
    carton_index:carton.carton_index,
    carton_total:carton.carton_total,
    stage,
    warehouse_location:location,
    received_at:carton.received_at,
    evidence_photo_count:Array.isArray(receipt.photos)?receipt.photos.length:0
   }
  });
  if(packageResult.error)throw packageResult.error;
  const packageId=packageResult.data?.id?String(packageResult.data.id):null;
  if(!packageId)throw new Error(`Package registration did not return an ID for ${carton.carton_code}`);
  const attach=await admin.from('warehouse_receipt_cartons')
   .update({package_id:packageId,status:'received',updated_at:now})
   .eq('id',carton.id).eq('receipt_id',receiptId).eq('customer_directory_id',receipt.directory_customer_id);
  if(attach.error)throw attach.error;
  const movementResult=await admin.rpc('record_warehouse_movement',{
   p_actor_id:staff.id,p_shipment_id:String(shipmentId),p_package_id:packageId,p_receipt_id:receiptId,
   p_from_hub:shipment.current_location_label||null,p_to_hub:hubForLocation(location),
   p_movement_type:'intake',p_scan_code:String(carton.carton_code),
   p_notes:`Carton ${carton.carton_index}/${carton.carton_total} received for ${wantedCode} at ${location}`,
   p_metadata:{
    stage,batch_code:batchCode,gc_code:wantedCode,carton_code:carton.carton_code,
    carton_index:carton.carton_index,carton_total:carton.carton_total
   },
   p_idempotency_key:`${idempotency}:carton:${carton.carton_index}:movement`
  });
  if(movementResult.error)throw movementResult.error;
  packageIds.push(packageId);
 }
 const target=stage==='china_received'?{status:'received_origin',step:0}:stage==='uae_arrived'?{status:'at_transit_hub',step:2}:null;
 let transition=null;
 if(target&&Number(shipment.current_step_index||0)<target.step){
  const transitionResult=await admin.rpc('record_shipment_transition',{
   p_actor_id:staff.id,p_shipment_id:String(shipmentId),p_to_status:target.status,p_to_step:target.step,
   p_location_code:hubForLocation(location),
   p_note:`Warehouse receipt ${receiptId} linked to ${wantedCode} (${cartons.length} cartons)`,
   p_metadata:{receipt_id:receiptId,batch_code:batchCode,gc_code:wantedCode,carton_codes:cartons.map((x:any)=>x.carton_code)},
   p_idempotency_key:`${idempotency}:transition:${target.status}`
  });
  if(transitionResult.error)throw transitionResult.error;
  transition=transitionResult.data;
 }
 return{
  linked:true,shipment_id:shipmentId,package_id:packageIds[0]||null,
  package_ids:packageIds,cartons_linked:packageIds.length,
  carton_codes:cartons.map((x:any)=>x.carton_code),transition
 };
}
async function retryExistingChain(admin:SupabaseClient,staff:Record<string,unknown>,existing:Record<string,any>){const directoryId=existing.directory_customer_id?String(existing.directory_customer_id):null;let customerAuthUserId:string|null=null;if(directoryId){const{data,error}=await admin.from('customer_directory').select('auth_user_id').eq('id',directoryId).maybeSingle();if(error)throw error;customerAuthUserId=data?.auth_user_id||null}const metadata=existing.label_metadata&&typeof existing.label_metadata==='object'?{...existing.label_metadata,gross_weight_kg:existing.weight_actual??existing.label_metadata.gross_weight_kg,tracking_number:existing.barcode??existing.label_metadata.tracking_number,carrier_tracking_number:existing.barcode??existing.label_metadata.carrier_tracking_number}: {gross_weight_kg:existing.weight_actual??null,tracking_number:existing.barcode??null,carrier_tracking_number:existing.barcode??null};const location=String(existing.location||existing.warehouse||'Dubai');return linkShipmentChain(admin,staff,String(existing.id),customerAuthUserId,String(existing.gc_code||''),String(existing.batch_code||''),location,String(existing.stage||stageForLocation(location)),metadata,existing.shipment_id?String(existing.shipment_id):null,String(existing.idempotency_key||'retry'))}
async function createReceipt(req:Request){const{admin,staff}=await actor(req);const form=await req.formData();const code=gcCode(text(form.get('customer_code')));const location=text(form.get('location'))||'Dubai';if(!['china','dubai','uae','erbil','usa'].includes(location.toLowerCase()))throw new Error('Unsupported warehouse location');const submittedBatchCode=text(form.get('batch_code'));const batchCode=submittedBatchCode||`${code}-${new Date().toISOString().replace(/[^0-9]/g,'').slice(0,14)}-${crypto.randomUUID().slice(0,8).toUpperCase()}`;if(!code)throw new Error('Valid GC customer code is required');if(!batchCode)throw new Error('Batch code is required');if(!locationAllowed(staff,location))throw new Error('Warehouse branch is not authorized for this location');
 const tracking=normalizeWaybill(text(form.get('tracking_number')));const grossWeight=num(form.get('gross_weight_kg'));const declaredValue=num(form.get('declared_value'));const totalPackages=num(form.get('total_packages'));if(totalPackages!==null&&(!Number.isInteger(totalPackages)||totalPackages<1||totalPackages>999))throw new Error('Carton count must be between 1 and 999');const itemSummary=text(form.get('item_summary'));const notes=text(form.get('notes'));const cargoText=[itemSummary||'',notes||'',String((form.get('label_metadata')||''))].join(' ');const hasBattery=text(form.get('has_battery'))==='true'||/(battery|batteries|lithium|power\s?bank|باتری|پاتری)/i.test(cargoText);const hasLiquid=text(form.get('has_liquid'))==='true'||/(liquid|perfume|fragrance|shampoo|\bgel\b|\boil\b|شلە|شلەمەنی|عەتری|پەرفیوم)/i.test(cargoText);const medicalDevice=text(form.get('medical_device'))==='true'||/(medical|medicine|medication|surgical|clinic|hospital|پزیشک|دەرمان|نەشتەرگەری)/i.test(cargoText);const msdsCandidate=form.get('msds_document');const msdsFile=msdsCandidate instanceof File&&msdsCandidate.size>0?msdsCandidate:null;let msdsExtension='';let msdsContentType='';if(text(form.get('latitude'))&&coordinate(form.get('latitude'),-90,90)===null)throw new Error('Latitude must be between -90 and 90');if(text(form.get('longitude'))&&coordinate(form.get('longitude'),-180,180)===null)throw new Error('Longitude must be between -180 and 180');const receivedAt=new Date().toISOString();const labelMetadata={invoice_number:text(form.get('invoice_number')),quantity:num(form.get('quantity')),gross_weight_kg:grossWeight,declared_value:declaredValue,declared_currency:text(form.get('declared_currency'))||'USD',total_packages:totalPackages,carrier:text(form.get('carrier')),service_level:text(form.get('service_level')),tracking_number:tracking,carrier_tracking_number:tracking,shipper:text(form.get('shipper')),origin:text(form.get('origin')),destination:text(form.get('destination')),item_summary:itemSummary,location_captured_at:text(form.get('location_captured_at'))?timestampIso(text(form.get('location_captured_at')),receivedAt):null,source:'warehouse_receiving'};const idempotency=text(form.get('idempotency_key'))||req.headers.get('x-idempotency-key')||crypto.randomUUID();
 // Independent reads begin only after the actor and branch checks.
 // Complete them before sending photos or performing any mutation.
 const [directory,replay,duplicateTracking]=await Promise.all([
  admin.from('customer_directory').select('id,code,gc_code,normalized_gc_code,name,phone,phone2,whatsapp_phone,email,auth_user_id,preferred_language').or(`gc_code.eq.${code},normalized_gc_code.eq.${code},code.eq.${code}`).maybeSingle(),
  admin.from('warehouse_receipts').select('*').eq('idempotency_key',idempotency).maybeSingle(),
  tracking?admin.from('warehouse_receipts').select('id').eq('barcode',tracking).limit(1).maybeSingle():null,
 ]);
 if(directory.error)throw directory.error;
 const customer=directory.data;
 if(!customer)throw new Error(`Customer ${code} was not found`);
 if(replay.error)throw replay.error;
 const existing=replay.data;
 if(existing){
 const priorLocation=String(existing.location||existing.source_warehouse||existing.warehouse||'');
 if(!priorLocation||!locationAllowed(staff,priorLocation)||hubForLocation(priorLocation)!==hubForLocation(location))
  throw new Error('Warehouse branch mismatch on retry');
 if(normalizeWaybill(existing.barcode||null)!==tracking)throw new Error('Tracking number must be the same as on the original receipt');
 const existingCode=gcCode(String(existing.gc_code_detected||existing.gc_code||''));
 if(existingCode!==code||(existing.directory_customer_id&&existing.directory_customer_id!==customer.id))
  throw new Error('Customer must be the same as on the original receipt');
 const existingCartonCount=Math.max(1,Number(existing.carton_count??existing.label_metadata?.total_packages??1)||1);
 const cartons=await ensureReceiptCartons(admin,staff,existing,existingCode,String(existing.location||existing.source_warehouse||existing.warehouse||location),existingCartonCount);
 let chain;try{chain=await retryExistingChain(admin,staff,existing)}catch(error){const message=error instanceof Error?error.message:String(error);console.error('[warehouse-receiving] retry existing chain failed',message);chain={linked:false,reason:'retry_failed',error:message}}
 let signed:string[]=[];
 let photoSigningWarning:string|null=null;
 try{signed=await signedPhotos(admin,existing.photos)}catch(error){
  photoSigningWarning='Private photo links could not be refreshed; evidence remains stored.';
  console.error('[warehouse-receiving] duplicate receipt photo signing failed',{receipt_id:String(existing.id),error:error instanceof Error?error.message:'unknown'});
 }
 const receiptWithCartons={...existing,cartons};
 let notification:any=await queueReceiptNotifications(admin,receiptWithCartons,undefined,signed).catch(error=>({ok:false,account_linked:Boolean(existing.directory_customer_id),in_app_queued:false,whatsapp_queued:false,email_queued:false,photo_count:signed.length,errors:[error instanceof Error?error.message:String(error)]}));
 if(photoSigningWarning)notification={...notification,ok:false,errors:[...(Array.isArray(notification.errors)?notification.errors:[]),photoSigningWarning]};
 return{receipt:{...receiptWithCartons,photos:signed},duplicate:true,chain,notification,photo_signing_warning:Boolean(photoSigningWarning)}
}
 if(duplicateTracking?.error)throw duplicateTracking.error;
 if(duplicateTracking?.data)throw new TrackingConflict();
 if(medicalDevice)throw new Error('MEDICAL_EQUIPMENT_PROHIBITED: Medical equipment is not accepted');if((hasBattery||hasLiquid)&&!msdsFile)throw new Error('MSDS_REQUIRED: Battery or liquid cargo requires an MSDS document');if(msdsFile){const extension=String(msdsFile.name||'').split('.').pop()?.toLowerCase()||'';const allowed=MSDS_MIME_BY_EXTENSION[extension];const supplied=String(msdsFile.type||'').split(';')[0].trim().toLowerCase();if(!allowed||msdsFile.size>MAX_MSDS_BYTES||msdsFile.size<1||(supplied&&!allowed.includes(supplied)))throw new Error('Invalid MSDS document. Use PDF/JPG/PNG/WebP up to 10 MB');msdsExtension=extension;msdsContentType=supplied==='image/jpg'||supplied==='image/pjpeg'?'image/jpeg':(supplied||allowed[0])}
const files=form.getAll('photos').filter((x):x is File=>x instanceof File&&x.size>0);
if(!files.length)throw new Error('At least one package photo is required');
if(files.length>MAX_RECEIPT_PHOTOS)throw new Error(`A receipt may contain at most ${MAX_RECEIPT_PHOTOS} photos`);
const photoTypes=files.map(photoMimeType);
if(photoTypes.some(type=>!type))throw new Error('Unsupported photo type. Use JPEG, PNG, WebP or HEIC/HEIF images.');
if(files.some(file=>file.size>MAX_RECEIPT_PHOTO_BYTES))throw new Error('Each photo must be 12 MB or smaller');
if(files.reduce((sum,file)=>sum+file.size,0)>MAX_RECEIPT_TOTAL_PHOTO_BYTES)throw new Error('All receipt photos together must be 48 MB or smaller');
const photoPaths:string[]=[];
const receiptKey=`${code}/${new Date().toISOString().slice(0,10)}/${crypto.randomUUID()}`;
try{
 for(let index=0;index<files.length;index++){
  const file=files[index],contentType=photoTypes[index]!;
  // Camera compression and filename sanitization can give different photos the same name.
  const objectPath=`${receiptKey}/photo-${index+1}-${safeName(file.name)}`;
  const{error}=await admin.storage.from(BUCKET).upload(objectPath,file,{contentType,upsert:false});
  if(error)throw error;
  photoPaths.push(objectPath);
 }
}catch(uploadError){
 if(photoPaths.length){
  const cleanup=await admin.storage.from(BUCKET).remove(photoPaths);
  if(cleanup.error)console.error('[warehouse-receiving] partial photo cleanup failed',cleanup.error.message);
 }
 console.error('[warehouse-receiving] photo upload failed',{count:files.length,uploaded:photoPaths.length,error:uploadError instanceof Error?uploadError.message:'unknown'});
 throw new Error('Photo upload failed; no warehouse receipt was recorded.');
}
let msdsDocumentPath:string|null=null;
if(msdsFile){
 const msdsObjectPath=`warehouse/${code}/${new Date().toISOString().slice(0,10)}/${crypto.randomUUID()}.${msdsExtension}`;
 const{error:msdsUploadError}=await admin.storage.from(MSDS_BUCKET).upload(msdsObjectPath,msdsFile,{contentType:msdsContentType,upsert:false});
 if(msdsUploadError){const cleanup=await admin.storage.from(BUCKET).remove(photoPaths);if(cleanup.error)console.error('[warehouse-receiving] photo cleanup after MSDS upload failure failed',cleanup.error.message);throw new Error('MSDS upload failed; no receipt was recorded.');}
 msdsDocumentPath=msdsObjectPath;
}
const stage=stageForLocation(location);const cartonCount=totalPackages!=null?totalPackages:1;const whatsappMessage=[`Globall Cloud | ${code}`,`وەرگیرا: ${location} · ${stage}`,`Batch: ${batchCode}`,labelMetadata.invoice_number?`Invoice: ${labelMetadata.invoice_number}`:null,labelMetadata.carrier?`Carrier: ${labelMetadata.carrier}`:null,tracking?`Tracking: ${tracking}`:null,grossWeight!=null?`Weight: ${grossWeight} kg`:null,declaredValue!=null?`Declared: ${declaredValue} ${labelMetadata.declared_currency}`:null,`Packages: ${cartonCount}`,`${photoPaths.length} وێنەی بەڵگەی وەرگرتن`].filter(Boolean).join('\n');const payload={gc_code:code,batch_code:batchCode,warehouse:location,carton_count:cartonCount,weight_actual:grossWeight,received_at:receivedAt,photos:photoPaths,product_type:itemSummary,description:notes,has_battery:hasBattery,has_liquid:hasLiquid,medical_device:medicalDevice,msds_provided:Boolean(msdsDocumentPath),msds_document_path:msdsDocumentPath,compliance_status:'pending',barcode:tracking,source_warehouse:location,customer_name:customer.name,notes,idempotency_key:idempotency,location,created_by:staff.id,created_by_name:staff.full_name,directory_customer_id:customer.id,directory_phone:customer.phone||customer.phone2||text(form.get('customer_phone')),scan_code:code,scan_type:text(form.get('scan_type'))==='barcode'?'barcode':'qr',scanned_at:receivedAt,verified_at:receivedAt,verification_status:'verified',stage,photo_taken_at:timestampIso(text(form.get('photo_taken_at')),receivedAt),latitude:coordinate(form.get('latitude'),-90,90),longitude:coordinate(form.get('longitude'),-180,180),gc_code_detected:code,ocr_text:text(form.get('ocr_text')),ocr_confidence:num(form.get('ocr_confidence')),ai_detected_items:itemSummary?[{summary:itemSummary}]:[],auto_assigned:true,label_metadata:labelMetadata,label_captured_at:receivedAt,label_capture_method:captureMethod(text(form.get('label_capture_method')),text(form.get('scan_type'))==='barcode'),whatsapp_message:whatsappMessage,evidence_version:1,shipment_id:text(form.get('shipment_id')),consolidated:false};const{data:receipt,error}=await admin.from('warehouse_receipts').insert(payload).select('*').single();
 if(error){
  // Only this attempt's private, randomly named uploads are eligible for cleanup.
  await admin.storage.from(BUCKET).remove(photoPaths);
  if(msdsDocumentPath)await admin.storage.from(MSDS_BUCKET).remove([msdsDocumentPath]);
  if(error.code==='23505'&&error.message?.includes('warehouse_receipts_waybill_uidx'))throw new TrackingConflict();
  throw error;
 }
 let cartonManifest:Array<Record<string,any>>;
 try{
  cartonManifest=await ensureReceiptCartons(admin,staff,receipt,code,location,cartonCount);
 }catch(error){
  const message=error instanceof Error?error.message:String(error);
  await admin.from('warehouse_receipts').delete().eq('id',receipt.id);
  await admin.storage.from(BUCKET).remove(photoPaths);
  if(msdsDocumentPath)await admin.storage.from(MSDS_BUCKET).remove([msdsDocumentPath]);
  throw new Error('Receipt saved but carton manifest failed; receipt was rolled back: '+message);
 }
 let chain;
 try{chain=await linkShipmentChain(admin,staff,receipt.id,customer.auth_user_id||null,code,batchCode,location,stage,labelMetadata,text(form.get('shipment_id')),idempotency)}
 catch(error){const message=error instanceof Error?error.message:String(error);console.error('[warehouse-receiving] chain link failed',message);chain={linked:false,reason:'chain_link_failed',error:message,cartons_linked:0};}
 let securedPhotos:string[]=[];
 let photoSigningWarning:string|null=null;
 try{securedPhotos=await signedPhotos(admin,receipt.photos)}catch(error){
  photoSigningWarning='Private photo links could not be refreshed; receipt and carton evidence remain stored.';
  console.error('[warehouse-receiving] saved receipt photo signing failed',{receipt_id:String(receipt.id),error:error instanceof Error?error.message:'unknown'});
 }
 const receiptWithCartons={...receipt,cartons:cartonManifest};
 let notification:any=await queueReceiptNotifications(admin,receiptWithCartons,customer,securedPhotos).catch(error=>({ok:false,account_linked:Boolean(customer.auth_user_id),in_app_queued:false,whatsapp_queued:false,email_queued:false,photo_count:securedPhotos.length,errors:[error instanceof Error?error.message:String(error)]}));
 if(photoSigningWarning)notification={...notification,ok:false,errors:[...(Array.isArray(notification.errors)?notification.errors:[]),photoSigningWarning]};
 try{
  await admin.from('staff_activity_log').insert({
   staff_id:staff.id,staff_name:staff.full_name,action:'warehouse.receipt.created',target_id:String(receipt.id),
   details:JSON.stringify({gc_code:code,warehouse:location,batch_code:batchCode,cartons:cartonCount,carton_codes:cartonManifest.map(x=>x.carton_code),photos:securedPhotos.length,notification_ok:notification.ok,shipment_linked:chain.linked===true})
  });
 }catch{}
 const securedReceipt={...receiptWithCartons,photos:securedPhotos};
 return{receipt:securedReceipt,customer:{id:customer.id,code:customer.gc_code||customer.code,name:customer.name,phone:customer.whatsapp_phone||customer.phone||customer.phone2,account_linked:Boolean(customer.auth_user_id)},chain,whatsapp_message:whatsappMessage,notification,duplicate:false}}

async function findReceiptByTracking(req:Request){
 const{admin,staff}=await actor(req);
 const tracking=normalizeWaybill(new URL(req.url).searchParams.get('tracking_number'));
 if(!tracking||!WAYBILL.test(tracking))throw new Error('Valid tracking number is required');
 const [byBarcode,byTracking,byCarrierTracking]=await Promise.all([
  admin.from('warehouse_receipts').select('id,batch_code,directory_customer_id,gc_code,barcode,location,received_at,label_metadata,shipment_id').eq('barcode',tracking).order('received_at',{ascending:false}).limit(10),
  admin.from('warehouse_receipts').select('id,batch_code,directory_customer_id,gc_code,barcode,location,received_at,label_metadata,shipment_id').contains('label_metadata',{tracking_number:tracking}).order('received_at',{ascending:false}).limit(10),
  admin.from('warehouse_receipts').select('id,batch_code,directory_customer_id,gc_code,barcode,location,received_at,label_metadata,shipment_id').contains('label_metadata',{carrier_tracking_number:tracking}).order('received_at',{ascending:false}).limit(10)
 ]);
 for(const result of [byBarcode,byTracking,byCarrierTracking])if(result.error)throw result.error;
 const unique=new Map<string,Record<string,any>>();
 for(const result of [byBarcode,byTracking,byCarrierTracking])for(const row of result.data||[])unique.set(String(row.id),row);
 const visible=[...unique.values()].filter(row=>locationAllowed(staff,String(row.location||'')));
 const ids=[...new Set(visible.map(row=>String(row.directory_customer_id||'')).filter(Boolean))];
 const customerMap=new Map<string,Record<string,any>>();
 if(ids.length){
  const customers=await admin.from('customer_directory').select('id,name,code,gc_code,phone,phone2,is_active').in('id',ids);
  if(customers.error)throw customers.error;
  for(const customer of customers.data||[])customerMap.set(String(customer.id),customer);
 }
 return{items:visible.map(row=>({...row,customer:customerMap.get(String(row.directory_customer_id||''))||null}))};
}
async function listReceipts(req:Request){
 const{admin,staff}=await actor(req);
 const{data,error}=await admin.from('warehouse_receipts').select('*').order('received_at',{ascending:false}).limit(500);
 if(error)throw error;
 const visible=(data||[]).filter(item=>locationAllowed(staff,String(item.location||item.source_warehouse||item.warehouse||''))).slice(0,100);
 if(!visible.length)return{items:[]};
 const ids=visible.map(item=>String(item.id));
 const cartonResult=await admin.from('warehouse_receipt_cartons')
  .select('id,receipt_id,customer_directory_id,gc_code,carton_index,carton_total,carton_code,warehouse_location,received_at,status,package_id,created_by_name,notes,created_at')
  .in('receipt_id',ids).order('carton_index',{ascending:true});
 if(cartonResult.error)throw cartonResult.error;
 const byReceipt=new Map<string,Array<Record<string,any>>>();
 for(const carton of cartonResult.data||[]){
  const list=byReceipt.get(String(carton.receipt_id))||[];
  list.push(carton);byReceipt.set(String(carton.receipt_id),list);
 }
 const customerIds=[...new Set(visible.map(item=>String(item.directory_customer_id||'')).filter(Boolean))];
 const customerLinks=new Map<string,boolean>();
 const customerAuthIds=new Map<string,string>();
 if(customerIds.length){
  const customers=await admin.from('customer_directory').select('id,auth_user_id,is_active').in('id',customerIds);
  if(customers.error)throw customers.error;
  for(const customer of customers.data||[]){
   const directoryId=String(customer.id);
   const authId=String(customer.auth_user_id||'');
   const linked=Boolean(authId&&customer.is_active);
   customerLinks.set(directoryId,linked);
   if(linked)customerAuthIds.set(directoryId,authId);
  }
 }
 // Report notification delivery only when the receipt event belongs to this exact owner's Auth user.
 // Return a status, never an Auth user ID, to the warehouse UI.
 const receiptEventKeys=visible.map(item=>'warehouse_received:'+String(item.id));
 const authIds=[...new Set(customerAuthIds.values())];
 const notificationOwners=new Map<string,Set<string>>();
 if(receiptEventKeys.length){
  const {data:alerts,error:alertsError}=await admin.from('customer_notifications')
   .select('event_key,customer_user_id')
   .eq('kind','warehouse_received')
   .in('event_key',receiptEventKeys)
   .limit(500);
  if(alertsError)throw alertsError;
  for(const alert of alerts||[]){
   const key=String(alert.event_key||'');
   const owners=notificationOwners.get(key)||new Set<string>();
   owners.add(String(alert.customer_user_id||''));
   notificationOwners.set(key,owners);
  }
 }
 const inAppDisabledUsers=new Set<string>();
 if(authIds.length){
  const {data:preferences,error:preferencesError}=await admin.from('customer_notification_preferences')
   .select('customer_user_id,in_app_enabled')
   .in('customer_user_id',authIds);
  if(preferencesError)throw preferencesError;
  for(const preference of preferences||[]){
   if(preference.in_app_enabled===false)inAppDisabledUsers.add(String(preference.customer_user_id));
  }
 }
 const items=await Promise.all(visible.map(async item=>{
  let photos:string[]=[];
  let photoSigningWarning=false;
  try{photos=await signedPhotos(admin,item.photos)}catch(error){
   photoSigningWarning=true;
   console.error('[warehouse-receiving] list photo signing failed',{receipt_id:String(item.id),error:error instanceof Error?error.message:'unknown'});
  }
  const directoryId=String(item.directory_customer_id||'');
  const linked=customerLinks.get(directoryId)===true;
  const authId=customerAuthIds.get(directoryId)||'';
  const eventKey='warehouse_received:'+String(item.id);
  const delivered=Boolean(authId&&notificationOwners.get(eventKey)?.has(authId));
  const isDubaiReceipt=isDubaiLocation(item.location||item.source_warehouse||item.warehouse);
  const notificationStatus=!isDubaiReceipt?'not_applicable'
   :!linked?'account_unlinked'
   :delivered?'notified'
   :inAppDisabledUsers.has(authId)?'in_app_disabled'
   :'pending';
  return{
   ...item,
   account_linked:linked,
   notification_status:notificationStatus,
   photos,photo_signing_warning:photoSigningWarning,
   cartons:(byReceipt.get(String(item.id))||[]).filter(carton=>String(carton.customer_directory_id)===String(item.directory_customer_id))
  };
 }));
 return{items}
}
Deno.serve(async(req)=>{
 if(req.method==='OPTIONS')return new Response(null,{headers:cors(req)});
 if(req.method!=='POST'&&req.method!=='GET')return json(req,{error:'Method not allowed'},405);
 try{
  if(req.method==='POST')return json(req,await createReceipt(req));
  const trackingNumber=new URL(req.url).searchParams.get('tracking_number');
  if(trackingNumber)return json(req,await findReceiptByTracking(req));
  return json(req,await listReceipts(req));
 }catch(error){
  const message=error instanceof Error?error.message:String(error);
  if(error instanceof TrackingConflict)return json(req,{code:'TRACKING_ALREADY_RECEIVED',error:message},409);
  const status=/Unauthorized/i.test(message)?401:/MEDICAL_EQUIPMENT_PROHIBITED/.test(message)?422:/Forbidden|permission|branch/i.test(message)?403:/MSDS_REQUIRED|not found|required|must be|belong|unsupported photo|unsupported warehouse|Invalid MSDS|12 MB|at most/i.test(message)?400:500;
  console.error('[warehouse-receiving] request failed',JSON.stringify({
   request_id:req.headers.get('x-request-id'),
   method:req.method,
   path:new URL(req.url).pathname,
   error_name:error instanceof Error?error.name:'UnknownError',
   error:message.slice(0,240)
  }));
  return json(req,{error:status===500?'Warehouse request failed. Check the request ID with an administrator.':message,request_id:req.headers.get('x-request-id')||null},status);
 }
})
