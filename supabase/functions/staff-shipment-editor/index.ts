import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { assuredUser } from '../_shared/assured-user.ts'
/*
 * Globall Cloud — staff shipment operational-details editor.
 *
 * Gateway: verify_jwt = true. Authenticates in code too (getUser + active
 * staff row + role) and enforces branch scope; delivery accounts may only edit
 * shipments assigned to them. Every change is written to staff_activity_log. Validation problems return 400 with a clear message;
 * unexpected failures are logged and returned as a generic 500.
 */
import { createClient } from 'npm:@supabase/supabase-js@2'

type Json = Record<string, unknown>
const ORIGINS = new Set(['https://globallcloud.com', 'https://globall-cloud.pages.dev'])
const cors = (req: Request) => { const origin=req.headers.get('origin')||''; return {'Content-Type':'application/json; charset=utf-8','Access-Control-Allow-Origin':ORIGINS.has(origin)?origin:'https://globall-cloud.pages.dev','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST,OPTIONS','Cache-Control':'no-store','Vary':'Origin','X-Content-Type-Options':'nosniff'} }
const out=(req:Request,body:Json,status=200)=>new Response(JSON.stringify(body),{status,headers:cors(req)})
const txt=(v:unknown,max=1600)=>{if(v===null||v===undefined||v==='')return null;const s=String(v).trim();return s?s.slice(0,max):null}
const num=(v:unknown,fallback:number|null=null)=>{if(v===null||v===undefined||v==='')return fallback;const n=Number(v);if(!Number.isFinite(n))throw new Error('Invalid numeric value');return n}
const int=(v:unknown,fallback:number|null=null)=>{const n=num(v,fallback);if(n!==null&&(!Number.isInteger(n)||n<0))throw new Error('Invalid non-negative integer');return n}
const anon=()=>Deno.env.get('SUPABASE_ANON_KEY')||Deno.env.get('SUPABASE_PUBLISHABLE_KEY')
const secret=()=>{const direct=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');if(direct)return direct;const raw=Deno.env.get('SUPABASE_SECRET_KEYS');if(!raw)return null;try{const p=JSON.parse(raw);if(typeof p==='string')return p;if(p?.default)return String(p.default);const first=Object.values(p||{})[0];return first?String(first):null}catch{return null}}
const fail=(req:Request,status:number,error:string)=>new Response(JSON.stringify({error}),{status,headers:cors(req)})
// Same rule as operations-v4.staffShipmentBranch: null means every branch. The warehouse_* roles have a fixed branch
// whatever the staff row says, and a branch-limited user cannot edit a shipment that has no branch.
const NO_BRANCH_LIMIT=['super_admin','admin','accountant','finance']
const FIXED_BRANCH:Record<string,string>={warehouse_china:'china',warehouse_uae:'dubai',warehouse_erbil:'erbil'}
function staffBranch(staff:any):string|null{const role=String(staff?.role||'').toLowerCase();if(NO_BRANCH_LIMIT.includes(role))return null;if(FIXED_BRANCH[role])return FIXED_BRANCH[role];const branch=String(staff?.branch||'all').normalize('NFKC').trim().toLowerCase();return branch&&branch!=='all'?branch:null}
async function authenticate(req:Request){const url=Deno.env.get('SUPABASE_URL'),publicKey=anon(),authorization=req.headers.get('authorization')||'';if(!url||!publicKey||!authorization.toLowerCase().startsWith('bearer '))throw fail(req,401,'Unauthorized');const authClient=createClient(url,publicKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{headers:{Authorization:authorization}}});const user=await assuredUser(req, authClient.auth.getUser());if(user.error||!user.data.user)throw fail(req,401,'Unauthorized');const serviceKey=secret();if(!serviceKey)throw new Error('Supabase service configuration is unavailable');const service=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});const staff=await service.from('staff').select('id,full_name,role,branch,is_active').eq('id',user.data.user.id).maybeSingle();if(staff.error)throw staff.error;if(!staff.data?.is_active)throw fail(req,403,'Active staff account required');const allowed=['admin','super_admin','warehouse','warehouse_china','warehouse_uae','warehouse_erbil','operations','delivery'];if(!allowed.includes(String(staff.data.role||'')))throw fail(req,403,'Shipment edit permission required');return {service,staff:staff.data}}
async function updateShipment(req:Request,service:SupabaseClient,staff:any,data:Json){const id=txt(data.id,128);if(!id)throw fail(req,400,'Shipment id is required');const current=await service.from('shipments').select('id,branch,assigned_staff_id,archived_at,transport_mode,priority,current_location_label,eta,service_level,incoterm,items_count,carton_count,weight_kg,volume_cbm,cargo_description,notes,updated_at').eq('id',id).maybeSingle();if(current.error)throw current.error;if(!current.data||current.data.archived_at)throw fail(req,404,'Shipment not found');const branch=staffBranch(staff);if(branch&&String(current.data.branch??'').trim().toLowerCase()!==branch)throw fail(req,403,'Shipment is outside your branch scope');if(String(staff.role)==='delivery'&&String(current.data.assigned_staff_id??'')!==String(staff.id))throw fail(req,403,'Shipment is not assigned to you');const transport=txt(data.transport_mode,20);if(transport&&!['air','sea','land'].includes(transport))throw fail(req,400,'transport_mode must be air, sea, or land');const priority=txt(data.priority,20);if(priority&&!['low','normal','high','critical'].includes(priority))throw fail(req,400,'Invalid priority');const items=int(data.items_count,current.data.items_count??0),cartons=int(data.carton_count,current.data.carton_count??0),weight=num(data.weight_kg,current.data.weight_kg??null),volume=num(data.volume_cbm,current.data.volume_cbm??null);if(weight!==null&&weight<0)throw fail(req,400,'Weight cannot be negative');if(volume!==null&&volume<0)throw fail(req,400,'Volume cannot be negative');const has=(k:string)=>Object.prototype.hasOwnProperty.call(data,k);const keep=(k:string,cur:unknown,max:number)=>has(k)?txt(data[k],max):(cur===undefined?null:cur);const etaRaw=txt(data.eta,80);const eta=etaRaw?new Date(etaRaw):null;if(etaRaw&&eta&&Number.isNaN(eta.getTime()))throw fail(req,400,'Invalid ETA');const updates:Json={transport_mode:transport||current.data.transport_mode||'air',priority:priority||current.data.priority||'normal',current_location_label:keep('current_location_label',current.data.current_location_label,200),eta:has('eta')?(eta?eta.toISOString():null):(current.data.eta??null),service_level:keep('service_level',current.data.service_level,80),incoterm:keep('incoterm',current.data.incoterm,40),items_count:items,carton_count:cartons,weight_kg:weight,volume_cbm:volume,cargo_description:keep('cargo_description',current.data.cargo_description,1200),notes:keep('notes',current.data.notes,1600),updated_at:new Date().toISOString()};const result=await service.from('shipments').update(updates).eq('id',id).select('id,tracking_id,tracking_number,customer_name,customer_gc_code,batch_code,transport_mode,operational_status,current_step_index,items_count,carton_count,cargo_description,weight_kg,volume_cbm,current_location_label,eta,priority,service_level,incoterm,notes,step_dates,origin_key,dest_key,origin_hub,transit_hub,destination_hub,updated_at').single();if(result.error)throw result.error;const audit=await service.from('staff_activity_log').insert({staff_id:staff.id,staff_name:staff.full_name,action:'update_shipment_operational_details',target_id:id,details:{changed_by_role:staff.role,previous:current.data,next:result.data}});if(audit.error)console.error('shipment edit audit failed',audit.error.message);return result.data}
Deno.serve(async(req)=>{
  if(req.method==='OPTIONS')return new Response('ok',{headers:cors(req)})
  try{
    const {service,staff}=await authenticate(req)
    if(req.method!=='POST')return out(req,{error:'Method not allowed'},405)
    const body=await req.json().catch(()=>({})) as Json
    const action=txt(body.action,40)||'update'
    if(action!=='update')return out(req,{error:'Unsupported action'},400)
    const data=body.data&&typeof body.data==='object'?body.data as Json:body
    return out(req,{item:await updateShipment(req,service,staff,data)})
  }catch(error){
    if(error instanceof Response)return error
    // num()/int() raise plain Errors that start with "Invalid": those are client mistakes.
    if(error instanceof Error&&/^Invalid /.test(error.message))return out(req,{error:error.message},400)
    console.error('staff-shipment-editor error',error instanceof Error?error.message:JSON.stringify(error))
    return out(req,{error:'Internal server error'},500)
  }
})
