import { assuredUser } from '../_shared/assured-user.ts'
import { createClient } from 'npm:@supabase/supabase-js@2'
const ORIGINS = new Set(['https://globallcloud.com', 'https://globall-cloud.pages.dev'])
const STAFF = new Set(['super_admin', 'admin', 'accountant'])
const cors = (req: Request) => ({
  'Access-Control-Allow-Origin': ORIGINS.has(req.headers.get('origin') || '')
    ? req.headers.get('origin')!
    : 'https://globall-cloud.pages.dev',
  'Access-Control-Allow-Headers':
    'authorization, apikey, content-type, x-client-info, x-supabase-auth-token, x-fx-worker-secret',
  'Access-Control-Allow-Methods': 'POST,OPTIONS',
  'Cache-Control': 'no-store',
  'Vary': 'Origin',
})
const json = (req: Request, b: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(b), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors(req) },
  })
const text = (v: unknown) => v == null ? '' : String(v).trim()
const env = (name: string) => {
  const v = Deno.env.get(name)
  if (!v) throw new Error(`${name} is not configured`)
  return v
}
function errorText(e: unknown) {
  if (e instanceof Error) return e.message
  try {
    return JSON.stringify(e)
  } catch {
    return String(e)
  }
}
async function dbClient() {
  const url = env('SUPABASE_URL')
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SECRET_KEY')
  if (!service) throw new Error('Supabase service key is not configured')
  return createClient(url, service, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}
async function workerAuthorized(req: Request, db: Awaited<ReturnType<typeof dbClient>>) {
  const provided = req.headers.get('x-fx-worker-secret') || ''
  if (!provided) return false
  const { data, error } = await db.rpc('verify_fx_worker_secret', { p_secret: provided })
  return !error && data === true
}
async function staffAuthorized(req: Request, db: Awaited<ReturnType<typeof dbClient>>) {
  const url = env('SUPABASE_URL')
  const anon = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY')
  const authHeader = req.headers.get('Authorization') || ''
  if (!anon || !/^Bearer\s+/i.test(authHeader)) return null
  const ac = createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: authHeader } },
  })
  const { data, error } = await assuredUser(req, ac.auth.getUser())
  if (error || !data.user) return null
  const { data: staff } = await db.from('staff').select('id,full_name,role,is_active').eq('id', data.user.id)
    .maybeSingle()
  if (!staff?.is_active || !STAFF.has(String(staff.role))) return null
  return staff
}
// Keep the existing central-bank source. A failed update must never
// silently switch to a provider using a different exchange rate.
async function fetchCBI() {
  const r = await fetch('https://api.frankfurter.dev/v2/rate/USD/IQD?providers=CBI', {
    headers: { Accept: 'application/json', 'User-Agent': 'Globall-Cloud-FX/1.1' },
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  })
  if (!r.ok) throw new Error(`CBI FX provider returned HTTP ${r.status}`)
  const d = await r.json()
  const rate = Number(d?.rate)
  if ((d?.base && d.base !== 'USD') || (d?.quote && d.quote !== 'IQD') || !Number.isFinite(rate) || rate <= 0) {
    throw new Error('CBI FX provider returned no valid USD/IQD rate')
  }
  return { rate, source: 'Frankfurter/CBI', provider_updated_at: d?.date || null, next_update_at: null }
}
async function applyRate(db: any, result: any, staff: any) {
  const effectiveDate = new Date().toISOString().slice(0, 10)
  const old = await db.from('exchange_rates').update({
    is_active: false,
    effective_to: effectiveDate,
    updated_at: new Date().toISOString(),
  }).eq('base_currency', 'USD').eq('quote_currency', 'IQD').eq('is_active', true)
  if (old.error) throw old.error
  const row = await db.from('exchange_rates').insert({
    usd_to_iqd: result.rate,
    rate: result.rate,
    base_currency: 'USD',
    quote_currency: 'IQD',
    source: `auto:${result.source}`,
    effective_on: effectiveDate,
    effective_from: effectiveDate,
    effective_to: null,
    is_active: true,
    updated_by: staff?.id || null,
    updated_at: new Date().toISOString(),
  }).select('*').single()
  if (row.error) throw row.error
  const setting = await db.from('app_settings').update({
    value: String(result.rate),
    updated_at: new Date().toISOString(),
  }).eq('key', 'usd_iqd_rate')
  if (setting.error) throw setting.error
  const audit = await db.from('staff_activity_log').insert({
    staff_id: staff?.id || null,
    staff_name: staff?.full_name || 'FX worker',
    action: 'exchange_rate.auto_update',
    target_id: String(row.data.id),
    details: JSON.stringify({
      usd_to_iqd: result.rate,
      source: result.source,
      provider_updated_at: result.provider_updated_at,
      worker: !staff,
    }),
  })
  if (audit.error) throw audit.error
  return row.data
}
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) })
  if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405)
  try {
    const db = await dbClient()
    const worker = await workerAuthorized(req, db)
    const staff = worker ? null : await staffAuthorized(req, db)
    if (!worker && !staff) return json(req, { error: 'Unauthorized' }, 401)
    const body = await req.json().catch(() => ({}))
    const apply = body.apply === true
    const result = await fetchCBI()
    let row = null
    if (apply) row = await applyRate(db, result, staff)
    return json(req, {
      ok: true,
      provider: result.source,
      rate: result.rate,
      source: result.source,
      provider_updated_at: result.provider_updated_at,
      next_update_at: result.next_update_at,
      applied: apply,
      row,
    })
  } catch (e) {
    const message = errorText(e)
    const status = /Unauthorized/i.test(message)
      ? 401
      : /permission/i.test(message)
      ? 403
      : /CBI|valid/i.test(message)
      ? 502
      : 500
    return json(req, { error: status === 500 ? 'Rate update unavailable' : message }, status)
  }
})
