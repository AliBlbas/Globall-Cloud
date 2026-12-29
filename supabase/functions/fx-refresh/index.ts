import { applyMarket, marketQuote, MarketError } from '../_shared/iqd-market.ts'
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
const env = (name: string) => {
  const v = Deno.env.get(name)
  if (!v) throw new Error(`${name} is not configured`)
  return v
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
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) })
  if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405)
  try {
    const db = await dbClient()
    const worker = await workerAuthorized(req, db)
    const staff = worker ? null : await staffAuthorized(req, db)
    if (!worker && !staff) return json(req, { error: 'Unauthorized' }, 401)
    const body = await req.json().catch(() => ({}))
    const apply = body?.apply === true
    // A fresh server-side reading is mandatory even after a staff preview.
    // Neither the caller nor a previous browser tab supplies the price.
    const quote = await marketQuote()
    const info = { ok: true, provider: quote.source, ...quote }
    if (!apply) return json(req, { ...info, applied: false, row: null })
    if (!worker && (!body.expected_id || !Number.isFinite(body.expected_rate))) {
      return json(req, { error: 'fx_preview_required' }, 409)
    }
    const result = await applyMarket(db, quote, staff, worker ? undefined : {
      id: String(body.expected_id), rate: body.expected_rate,
    })
    const row = result.row
    return json(req, {
      ...info, applied: result.applied, changed: result.changed, reason: result.reason,
      row: { id: row.id, rate: row.rate, source: row.source, market_checked_at: row.market_checked_at },
    })
  } catch (e) {
    if (e instanceof MarketError) return json(req, { error: e.code }, e.status)
    return json(req, { error: 'Rate update unavailable' }, 500)
  }
})
