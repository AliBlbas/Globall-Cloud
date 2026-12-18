import { createClient } from 'npm:@supabase/supabase-js@2.120.1'
import { cancelProviderPayment, checkoutEnabled, createProviderPayment, gatewayResult, getProviderPayment, paymentIdText, securePaymentUrl, type PaymentProvider } from '../_shared/payment-providers.ts'

type Json = Record<string,unknown>
const origins = new Set(['https://globallcloud.com','https://globall-cloud.pages.dev'])
const headers = (req:Request) => {
  const origin=req.headers.get('origin')||''
  return {
    'Content-Type':'application/json; charset=utf-8','Access-Control-Allow-Origin':origins.has(origin)?origin:'https://globall-cloud.pages.dev',
    'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info, x-idempotency-key',
    'Access-Control-Allow-Methods':'GET,POST,OPTIONS','Cache-Control':'no-store','Vary':'Origin','X-Content-Type-Options':'nosniff',
    'X-Frame-Options':'DENY','Referrer-Policy':'no-referrer',
  }
}
class Problem extends Error {
  constructor(public status:number, message:string){super(message)}
}
const uuid=(value:unknown)=>{
  if(typeof value!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)) throw new Problem(400,'invalid_id')
  return value.toLowerCase()
}
const providerOf=(value:unknown):PaymentProvider=>{
  if(value!=='qicard' && value!=='fib') throw new Problem(400,'invalid_provider')
  return value
}
const dbClient=()=>createClient(Deno.env.get('SUPABASE_URL')!, (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||Deno.env.get('SUPABASE_SECRET_KEY'))!,
  {auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
type Db=ReturnType<typeof dbClient>

async function authenticate(req:Request,db:Db) {
  const token=req.headers.get('authorization')?.match(/^Bearer\s+([^\s]+)$/i)?.[1]
  if(!token) throw new Problem(401,'unauthorized')
  const {data,error}=await db.auth.getUser(token)
  const user=data?.user
  if(error||!user?.id||user.is_anonymous) throw new Problem(401,'unauthorized')
  if(user.factors?.some(f=>f.status==='verified')){
    let ok=false
    try {
      const claims=JSON.parse(atob(token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')))
      ok=claims.sub===user.id && claims.aal==='aal2'
    } catch { /* deny unverified assurance */ }
    if(!ok) throw new Problem(403,'second_factor_required')
  }
  const staff=await db.from('staff').select('id,role,is_active').eq('id',user.id).maybeSingle()
  if(staff.error) throw staff.error
  if(staff.data){
    if(staff.data.is_active!==true||!['admin','super_admin','accountant'].includes(staff.data.role)) throw new Problem(403,'forbidden')
    return {id:user.id,finance:true}
  }
  const customer=await db.from('customer_directory').select('is_active').eq('auth_user_id',user.id).maybeSingle()
  if(customer.error) throw customer.error
  if(customer.data?.is_active!==true) throw new Problem(403,'forbidden')
  return {id:user.id,finance:false}
}
const sessionView=(row:Json)=>{
  const {id,invoice_id,provider,status,amount,currency,expires_at}=row
  const pending=status==='pending'&&(!expires_at||Date.parse(String(expires_at))>Date.now()) &&
    !['REFUNDED','PARTIALLY_REFUNDED','REVERSED','CHARGEBACK'].includes(String(row.provider_status))
  return {id,invoice_id,provider,status,amount,currency,expires_at,
    checkout_url:pending?row.checkout_url:null,qr_code:pending?row.qr_code:null,readable_code:pending?row.readable_code:null}
}
const gatewayRow=(data:unknown):Json=>{
  const row=Array.isArray(data)?data[0]:data
  if(!row?.id) throw new Problem(503,'service_unavailable')
  return row
}
const returnLink=()=>{
  const url=new URL(securePaymentUrl(Deno.env.get('PAYMENT_FINISH_URL')||'https://globallcloud.com/#finance'))
  if(!origins.has(url.origin)) throw new Problem(503,'checkout_unavailable')
  if(url.pathname.startsWith('/payment-checkout')) return url.origin+'/#finance'
  return url.href
}
const callback=(provider:PaymentProvider)=>securePaymentUrl(Deno.env.get(provider==='qicard'?'QICARD_WEBHOOK_URL':'FIB_CALLBACK_URL')?.trim() ||
  `${Deno.env.get('SUPABASE_URL')}/functions/v1/payment-webhook/${provider}`)
const createSession=async(req:Request,db:Db,actor:string,body:Json)=>{
  const provider=providerOf(body.provider)
  const invoice=uuid(body.invoice_id)
  if(!checkoutEnabled(provider)) throw new Problem(503,'checkout_unavailable')
  const finishPaymentUrl=returnLink(),notificationUrl=callback(provider)
  const header=req.headers.get('x-idempotency-key'),key=body.idempotency_key??header
  const amount=body.amount
  if((header && key!==header)||typeof key!=='string'||!/^[A-Za-z0-9._:-]{8,180}$/.test(key)||
     typeof amount!=='number'||!Number.isFinite(amount)||amount<=0||amount!==Math.round(amount*100)/100)
    throw new Problem(400,'invalid_payment')
  const opened=await db.rpc('gc_checkout_begin',{p_actor:actor,p_invoice:invoice,p_provider:provider,p_amount:amount,p_key:key})
  if(opened.error){
    if(opened.error.message==='gc_forbidden') throw new Problem(404,'not_found')
    if(['gc_invalid','gc_pending_checkout','gc_conflict'].includes(opened.error.message)) throw new Problem(409,'check_invoice')
    throw opened.error
  }
  const row=gatewayRow(opened.data?.session)
  if(opened.data.fresh!==true) return {session:sessionView(row),reused:true}
  const base={p_actor:actor,p_session:row.id,p_provider:provider}
  let attach:Json
  try {
    const payment=await createProviderPayment(provider,{requestId:String(row.id),amount:Number(row.amount),currency:String(row.currency),
      finishPaymentUrl,notificationUrl,description:'Globall Cloud'})
    if((payment.amount!=null&&payment.amount!==amount)||(payment.currency!=null&&payment.currency!=='IQD')||
        (provider==='qicard'&&payment.providerRequestId!==row.id)) throw new Error('Invalid payment')
    const link=payment.checkoutUrl?securePaymentUrl(payment.checkoutUrl):null
    const valid=payment.validUntil?new Date(payment.validUntil).toISOString():null
    const qr=payment.qrCode&&payment.qrCode.length<=300000&&/^data:image\/(png|jpeg);base64,[a-z0-9+/=]+$/i.test(payment.qrCode)?payment.qrCode:null
    const code=payment.readableCode?.trim()
    if((!link&&!qr&&!code)||(code&&code.length>128)||(valid&&Date.parse(valid)<=Date.now())) throw new Error('Invalid payment')
    attach={...base,p_payment:paymentIdText(payment.providerPaymentId),p_request:payment.providerRequestId||null,p_status:payment.providerStatus||null,
      p_link:link,p_qr:qr,p_code:code||null,p_until:valid,p_failed:false}
  } catch {
    await db.rpc('gc_checkout_attach',{...base,p_payment:null,p_request:null,p_status:null,p_link:null,p_qr:null,p_code:null,p_until:null,p_failed:true})
    throw new Problem(502,'provider_unavailable')
  }
  // Do not mark a working checkout failed on an ambiguous database timeout.
  const saved=await db.rpc('gc_checkout_attach',attach)
  if(saved.error) throw saved.error
  return {session:sessionView(gatewayRow(saved.data)),reused:false}
}

Deno.serve(async(req:Request)=>{
  const reply=(body:Json,status=200)=>new Response(JSON.stringify(body),{status,headers:headers(req)})
  const origin=req.headers.get('origin')
  if(origin&&!origins.has(origin)) return reply({error:'forbidden'},403)
  if(req.method==='OPTIONS') return new Response(null,{status:204,headers:headers(req)})
  if(!['GET','POST'].includes(req.method)) return reply({error:'method_not_allowed'},405)
  try {
    const db=dbClient(),actor=await authenticate(req,db)
    const params=new URL(req.url).searchParams
    if(req.method==='GET' && params.has('invoice_id')){
      const inv=await db.from('shipment_invoices').select('id,invoice_number,customer_user_id,total,paid_total,currency,status,due_at').eq('id',uuid(params.get('invoice_id'))).maybeSingle()
      if(inv.error) throw inv.error
      if(!inv.data||(!actor.finance&&inv.data.customer_user_id!==actor.id)||['draft','void'].includes(inv.data.status)) return reply({error:'not_found'},404)
      const {id,invoice_number,total,paid_total,currency,status,due_at}=inv.data
      return reply({invoice:{id,invoice_number,total,paid_total,currency,status,due_at},
        providers:{qicard:checkoutEnabled('qicard'),fib:checkoutEnabled('fib')}})
    }
    const body:Json=req.method==='GET'?{}:await (async()=>{
      const raw=await req.text()
      if(raw.length>8192) throw new Problem(413,'too_large')
      try {return JSON.parse(raw)||{}} catch {throw new Problem(400,'invalid_request')}
    })()
    const input=(body.data??body) as Json
    if(body.action==='create') return reply(await createSession(req,db,actor.id,input))
    if(req.method==='POST'&&body.action!=='status'&&body.action!=='cancel') return reply({error:'invalid_action'},400)
    const id=uuid(req.method==='GET'?params.get('session_id'):input.session_id)
    const {data:row,error}=await db.from('payment_sessions').select('id,invoice_id,customer_user_id,provider,provider_payment_id,provider_status,status,amount,currency,checkout_url,qr_code,readable_code,expires_at')
      .eq('id',id).maybeSingle()
    if(error) throw error
    if(!row||(!actor.finance&&row.customer_user_id!==actor.id)) return reply({error:'not_found'},404)
    if(req.method==='GET'||row.status!=='pending'||!row.provider_payment_id) return reply({session:sessionView(row)})
    const provider=providerOf(row.provider),payment=paymentIdText(row.provider_payment_id)
    if(body.action==='cancel') await cancelProviderPayment(provider,payment)
    // A successful HTTP cancellation request can race with payment. Always use
    // the fresh bank status, including a payment which won the race.
    const checked=await getProviderPayment(provider,payment)
    const cancelled=body.action==='cancel'&&['CANCELLED','CANCELED'].includes(checked.providerStatus||'')
    const result=await db.rpc('gc_gateway_result',gatewayResult(row,checked,cancelled?'cancel':'status'))
    if(result.error) throw result.error
    return reply({session:sessionView(gatewayRow(result.data))})
  } catch (error) {
    if(error instanceof Problem) return reply({error:error.message},error.status)
    return reply({error:'service_unavailable'},503)
  }
})
