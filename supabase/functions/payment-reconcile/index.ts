import { createClient } from 'npm:@supabase/supabase-js@2.120.1'
import { getProviderPayment, gatewayResult, paymentIdText, type PaymentProvider } from '../_shared/payment-providers.ts'

type Json = Record<string, unknown>
const response = (body: Json, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } })
const serviceClient = () => {
  const url = Deno.env.get('SUPABASE_URL')
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SECRET_KEY')
  if (!url || !key) throw new Error('Supabase service configuration is unavailable')
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return response({ error: 'Method not allowed' }, 405)
  try {
    const suppliedSecret = req.headers.get('x-payment-worker-secret') || ''
    if (!suppliedSecret || suppliedSecret.length>4096) return response({error:'unauthorized'},401)
    const service = serviceClient()
    const check = await service.rpc('verify_payment_reconcile_secret', { p_secret: suppliedSecret })
    if (check.error || check.data !== true) return response({ error: 'Unauthorized worker' }, 401)

    const payload = await req.json().catch(()=>({})) as Json
    const n=Number(payload?.limit)
    const limit=Number.isInteger(n)?Math.min(100,Math.max(1,n)):50
    const pending=await service.from('payment_sessions').select('id,provider,provider_payment_id,status,amount,currency')
      .eq('status','pending').not('provider_payment_id','is',null).order('last_checked_at',{ascending:true,nullsFirst:true})
      .order('created_at',{ascending:true}).limit(limit)
    if(pending.error) throw pending.error
    const summary={checked:0,succeeded:0,failed:0,pending:0,cancelled:0,expired:0,errors:0,review:0}
    const rows=pending.data||[]
    // Bounded concurrency avoids serial timeouts on slow bank lookups.
    let next=0
    await Promise.all(Array.from({length:Math.min(4,rows.length)},async()=>{
      while(next<rows.length){
        const row=rows[next++]
        summary.checked++
        try {
          const provider=row.provider as PaymentProvider
          if(provider!=='qicard'&&provider!=='fib') throw new Error('unsupported')
          const checked=await getProviderPayment(provider,paymentIdText(row.provider_payment_id))
          const result=await service.rpc('gc_gateway_result',gatewayResult(row,checked,'reconcile'))
          if(result.error) throw result.error
          const session=Array.isArray(result.data)?result.data[0]:result.data
          if(['REFUNDED','PARTIALLY_REFUNDED','REVERSED','CHARGEBACK'].includes(checked.providerStatus||'')) summary.review++
          else if (session?.status==='succeeded') summary.succeeded++
          else if (session?.status==='failed') summary.failed++
          else if (session?.status==='expired') summary.expired++
          else if (session?.status==='cancelled') summary.cancelled++
          else if (session?.status==='pending') summary.pending++
          else summary.errors++
        }catch{summary.errors++}
      }
    }))
    return response({ok:summary.errors===0,summary},summary.errors?503:200)
  } catch {
    return response({error:'reconciliation_unavailable'},503)
  }
})
