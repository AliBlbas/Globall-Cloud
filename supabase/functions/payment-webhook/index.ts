import { createClient } from 'npm:@supabase/supabase-js@2.120.1'
import { getProviderPayment, gatewayResult, paymentIdText } from '../_shared/payment-providers.ts'

type Json = Record<string, unknown>
const WINDOW_SECONDS = 10 * 60
const MAX_WEBHOOKS_PER_WINDOW = 100
const RATE_LIMIT_PREFIX = 'globall-cloud:payment-webhook:v1:'
const json = (body: Json, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY' } })
const serviceClient = () => {
  const url = Deno.env.get('SUPABASE_URL')
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SECRET_KEY')
  if (!url || !key) throw new Error('Supabase service configuration is unavailable')
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
}
const decodeBase64 = (value: string) => {
  const binary = atob(value.replace(/\s+/g, ''))
  return Uint8Array.from(binary, (char) => char.charCodeAt(0))
}
const pemToDer = (pem: string) => decodeBase64(pem.replace(/-----BEGIN PUBLIC KEY-----/g, '').replace(/-----END PUBLIC KEY-----/g, '').replace(/\s+/g, ''))
const verifyQiCardSignature = async (payload: Json, signature: string) => {
  const publicKeyPem = Deno.env.get('QICARD_WEBHOOK_PUBLIC_KEY')?.trim()
  if (!publicKeyPem || !signature) return false
  const amount = payload.amount === undefined || payload.amount === null ? '-' : `${Number(payload.amount).toFixed(3)}`
  const data = [payload.paymentId || '-', amount, payload.currency || '-', payload.creationDate || '-', payload.status || '-'].join('|')
  const key = await crypto.subtle.importKey('spki', pemToDer(publicKeyPem), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])
  return crypto.subtle.verify({ name: 'RSASSA-PKCS1-v1_5' }, key, decodeBase64(signature), new TextEncoder().encode(data))
}
const clientKey = (req: Request) => (req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip') || 'unknown').split(',')[0].trim().slice(0, 80) || 'unknown'
const sha256Hex = async (value: string) => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

Deno.serve(async (req:Request) => {
  if(req.method!=='POST') return json({error:'method_not_allowed'},405)
  const provider=new URL(req.url).pathname.split('/').filter(Boolean).pop()?.toLowerCase()
  if(provider!=='qicard'&&provider!=='fib') return json({error:'invalid_provider'},400)
  try {
    const service=serviceClient()
    const rate=await service.rpc('consume_public_message_rate_limit',{
      p_key_hash:await sha256Hex(RATE_LIMIT_PREFIX+provider+':'+clientKey(req)),
      p_window_seconds:WINDOW_SECONDS,p_max_requests:MAX_WEBHOOKS_PER_WINDOW,
    })
    if(rate.error) throw rate.error
    if(rate.data!==true) return json({error:'rate_limit'},429)
    const raw=await req.text()
    if(raw.length>256000) return json({error:'too_large'},413)
    let body:Json,paymentId:string
    try{
      body=JSON.parse(raw)
      paymentId=paymentIdText(provider==='qicard'?body.paymentId:body.paymentId??body.id)
      if(typeof body.status!=='string'||!/^[a-z0-9_-]{1,80}$/i.test(body.status)) throw new Error('invalid_status')
    }catch{return json({error:'invalid_request'},400)}
    const signed=provider==='qicard'&&await verifyQiCardSignature(body,req.headers.get('x-signature')||'').catch(()=>false)
    if(provider==='qicard'&&!signed) return json({error:'invalid_signature'},401)
    const {data:row,error}=await service.from('payment_sessions').select('id,provider,provider_payment_id,amount,currency')
      .eq('provider',provider).eq('provider_payment_id',paymentId).maybeSingle()
    if(error) throw error
    // Unknown IDs have no effect. Do not echo existence or financial state.
    if(!row) return json({ok:true})
    const checked=await getProviderPayment(provider,paymentId)
    // FIB callbacks are unsigned. Varying callback fields must not create
    // unbounded events for one verified provider payment and status.
    const event=await sha256Hex(JSON.stringify([provider,paymentId,signed?body.status:'',signed?body.creationDate:'']))
    const saved=await service.rpc('gc_gateway_result',gatewayResult(row,checked,'webhook',event,signed))
    if(saved.error) throw saved.error
    return json({ok:true})
  }catch{
    // Provider outages and transaction rollbacks are retryable. The SQL
    // transaction inserts its deduplication key together with the settlement.
    return json({error:'verification_unavailable'},503)
  }
})
