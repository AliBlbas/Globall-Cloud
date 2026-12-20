import { assuredUser } from '../_shared/assured-user.ts'
import { createClient } from 'npm:@supabase/supabase-js@2'

const ROLES = new Set([
  'super_admin', 'admin', 'accountant', 'finance', 'warehouse',
  'warehouse_china', 'warehouse_uae', 'warehouse_erbil',
  'operations', 'delivery', 'driver'
])
const ORIGINS = new Set([
  'https://globallcloud.com', 'https://globall-cloud.pages.dev',
])
const headers = (req: Request) => ({
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': ORIGINS.has(req.headers.get('origin') || '')
    ? (req.headers.get('origin') || '')
    : 'https://globall-cloud.pages.dev',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET,OPTIONS',
  'Access-Control-Max-Age': '86400',
  'Cache-Control': 'no-store',
  'Vary': 'Origin'
})
const out = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: headers(req) })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: headers(req) })
  try {
    if (req.method !== 'GET') return out(req, { error: 'Method not allowed' }, 405)

    const url = Deno.env.get('SUPABASE_URL') || ''
    const anon = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY') || ''
    const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SECRET_KEY') || ''
    const authorization = req.headers.get('authorization') || ''
    if (!url || !anon || !service || !/^Bearer\s+/i.test(authorization)) {
      return out(req, { error: 'Unauthorized' }, 401)
    }

    const userClient = createClient(url, anon, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    })
    const user = await assuredUser(req, userClient.auth.getUser())
    if (user.error || !user.data.user) return out(req, { error: 'Unauthorized' }, 401)

    const db = createClient(url, service, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    })
    // Auth has accepted the caller, so the staff row and the counts are read
    // together. The counts are sent only after the staff check below passes,
    // and the database function refuses anyone but active staff by itself.
    const staffRead = Promise.resolve(db.from('staff')
      .select('id,full_name,role,branch,is_active')
      .eq('id', user.data.user.id)
      .maybeSingle())
    // Database aggregation respects the caller's branch, the active batch
    // state and the shipment lifecycle, including datasets above REST limits.
    const countsRead = Promise.resolve(db.rpc('gc_operational_counts',{p_actor:user.data.user.id}))
    countsRead.catch(() => {}) // a 403 or a failed staff read leaves it unawaited

    const staffResult = await staffRead
    if (staffResult.error) throw staffResult.error
    if (!staffResult.data?.is_active || !ROLES.has(String(staffResult.data.role))) {
      return out(req, { error: 'Staff permission required' }, 403)
    }

    const counts = await countsRead
    if (counts.error || !counts.data?.quality || !counts.data?.workflow) throw Error('status')
    return out(req, {ok:true, generated_at:new Date().toISOString(), staff:staffResult.data,
      quality:counts.data.quality, workflow:counts.data.workflow})
  } catch {
    return out(req, { error: 'Data health unavailable' }, 503)
  }
})
