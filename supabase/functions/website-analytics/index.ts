// website-analytics: read-only proxy to the SimilarWeb API for the public
// growth-voice and traffic-analytics pages.
//
// The function must stay callable without a login (verify_jwt = false), so the
// protections that keep provider credits from being drained live here:
//   * browser Origin must be the production site (no Origin = rejected)
//   * per-IP request limit
//   * 6 hour response cache per domain + country, with in-flight de-duplication
//   * hard hourly cap on uncached provider fan-outs (6 provider calls each)
//   * provider/internal error text is logged, never returned
// Limits are per Edge Function isolate (in memory); they bound abuse, they are
// not an exact global quota.

const ALLOWED_ORIGINS = new Set(['https://globallcloud.com', 'https://globall-cloud.pages.dev'])

const RATE_WINDOW_MS = 10 * 60 * 1000
const RATE_MAX_PER_IP = 20
const CACHE_TTL_MS = 6 * 60 * 60 * 1000
const CACHE_MAX_ENTRIES = 200
const HITS_MAX_ENTRIES = 5000
const BUDGET_WINDOW_MS = 60 * 60 * 1000
const BUDGET_MAX_LIVE_LOOKUPS = 40

type Json = Record<string, unknown>

const corsHeaders = (origin: string): Record<string, string> => ({
  ...(ALLOWED_ORIGINS.has(origin) ? { 'Access-Control-Allow-Origin': origin } : {}),
  'Access-Control-Allow-Headers': 'content-type,x-client-info',
  'Access-Control-Allow-Methods': 'GET,OPTIONS',
  'Cache-Control': 'no-store',
  'Vary': 'Origin',
  'X-Content-Type-Options': 'nosniff',
})

const json = (origin: string, body: Json, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders(origin), ...extra },
  })

const text = (value: unknown, max = 160) => String(value ?? '').trim().slice(0, max)
const safeNum = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}
const providerBase = () =>
  Deno.env.get('SIMILARWEB_API_BASE_URL')?.replace(/\/$/, '') || 'https://api.similarweb.com/v1/website'
const apiKey = () => Deno.env.get('SIMILARWEB_API_KEY')?.trim() || ''

const providerFetch = async (domain: string, path: string, params: Record<string, string>) => {
  const key = apiKey()
  if (!key) throw new Error('SIMILARWEB_API_KEY is not configured')
  const url = new URL(`${providerBase()}/${domain}/${path}`)
  url.searchParams.set('api_key', key)
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15000) })
  const raw = await response.text()
  let body: Json = {}
  try { body = raw ? JSON.parse(raw) : {} } catch { body = { raw: raw.slice(0, 300) } }
  if (!response.ok) throw new Error(`SimilarWeb ${path} failed (${response.status}): ${text(body.message, 200)}`)
  return body
}

const rows = (body: Json | null): any[] =>
  !body ? [] : Array.isArray(body.data) ? body.data : Array.isArray(body.results) ? body.results : []

const clientIp = (req: Request) =>
  text(req.headers.get('cf-connecting-ip') || (req.headers.get('x-forwarded-for') || '').split(',')[0], 64) || 'unknown'

// --- in-memory protections --------------------------------------------------
const hits = new Map<string, { count: number; resetAt: number }>()
const cache = new Map<string, { at: number; payload: Json }>()
const inflight = new Map<string, Promise<Json | null>>()
let budget = { count: 0, resetAt: 0 }

// Keeps the per-IP map bounded: drop expired entries first, and if rotating IPs
// still fill it, drop the oldest 10% so memory and scan cost cannot grow.
const makeRoomForNewIp = (now: number) => {
  for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k)
  let drop = hits.size >= HITS_MAX_ENTRIES ? Math.max(1, Math.floor(HITS_MAX_ENTRIES / 10)) : 0
  for (const k of hits.keys()) {
    if (drop-- <= 0) break
    hits.delete(k)
  }
}

const rateLimited = (ip: string, now: number) => {
  const entry = hits.get(ip)
  if (!entry || entry.resetAt <= now) {
    if (!entry && hits.size >= HITS_MAX_ENTRIES) makeRoomForNewIp(now)
    hits.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS })
    return 0
  }
  entry.count += 1
  return entry.count > RATE_MAX_PER_IP ? Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) : 0
}

const spendBudget = (now: number) => {
  if (budget.resetAt <= now) budget = { count: 0, resetAt: now + BUDGET_WINDOW_MS }
  if (budget.count >= BUDGET_MAX_LIVE_LOOKUPS) return false
  budget.count += 1
  return true
}

const remember = (key: string, payload: Json, now: number) => {
  if (!cache.has(key) && cache.size >= CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
  cache.set(key, { at: now, payload })
}

// --- provider fan-out -------------------------------------------------------
const lookup = async (domain: string, country: string): Promise<Json | null> => {
  const now = new Date()
  const ym = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
  const end = ym(now)
  const start = ym(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1)))
  const params = { start_date: start, end_date: end, country, granularity: 'monthly', main_domain_only: 'false' }

  const settled = await Promise.allSettled([
    providerFetch(domain, 'total-traffic-and-engagement/visits', params),
    providerFetch(domain, 'total-traffic-and-engagement/unique-visitors', params),
    providerFetch(domain, 'total-traffic-and-engagement/bounce-rate', params),
    providerFetch(domain, 'marketing-channels/visits-share', params),
    providerFetch(domain, 'geography/traffic-share', { start_date: start, end_date: end, limit: '10' }),
    providerFetch(domain, 'global-rank/global-rank', { start_date: start, end_date: end, granularity: 'monthly' }),
  ])
  for (const s of settled) if (s.status === 'rejected') console.error('website-analytics provider', domain, s.reason)
  const value = (x: PromiseSettledResult<Json>) => (x.status === 'fulfilled' ? x.value : null)
  const [visits, unique, bounce, sources, geo, rank] = settled.map(value)
  if (!visits && !unique && !bounce && !sources && !geo) return null

  return {
    status: 'live',
    estimated: false,
    domain,
    source: 'SimilarWeb',
    period: { start, end, country },
    updatedAt: new Date().toISOString(),
    visits: rows(visits).map((r) => ({ date: r.date || r.month || '', value: safeNum(r.visits ?? r.value ?? r.total_visits) })),
    uniqueVisitors: rows(unique).map((r) => ({ date: r.date || r.month || '', value: safeNum(r.unique_visitors ?? r.value) })),
    bounceRate: rows(bounce).map((r) => ({ date: r.date || r.month || '', value: safeNum(r.bounce_rate ?? r.value) })),
    trafficSources: rows(sources).map((r) => ({ channel: r.channel || r.name || 'Unknown', share: safeNum(r.share ?? r.visits_share ?? r.value) })),
    countries: rows(geo).map((r) => ({ country: r.country || r.name || 'Unknown', share: safeNum(r.share ?? r.traffic_share), visits: safeNum(r.visits), rank: safeNum(r.rank) })),
    globalRank: rows(rank).map((r) => ({ date: r.date || r.month || '', value: safeNum(r.global_rank ?? r.value) })),
  }
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin') || ''
  try {
    if (!ALLOWED_ORIGINS.has(origin)) return json(origin, { error: 'Origin not allowed' }, 403)
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(origin) })
    if (req.method !== 'GET') return json(origin, { error: 'Method not allowed' }, 405)

    const nowMs = Date.now()
    const retryAfter = rateLimited(clientIp(req), nowMs)
    if (retryAfter) return json(origin, { status: 'error', error: 'Too many requests, try again later' }, 429, { 'Retry-After': String(retryAfter) })

    const url = new URL(req.url)
    const domain = text(url.searchParams.get('domain'), 120).toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '')
    if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) return json(origin, { error: 'A valid domain is required' }, 400)
    const country = text(url.searchParams.get('country'), 20).toLowerCase() || 'world'
    if (country !== 'world' && !/^[a-z]{2}$/.test(country)) return json(origin, { error: 'Invalid country' }, 400)

    if (!apiKey()) {
      return json(origin, {
        status: 'unavailable', estimated: false, domain, source: 'SimilarWeb',
        error: 'Live provider is not configured. Add SIMILARWEB_API_KEY to the website-analytics Edge Function.',
      }, 503)
    }

    const key = `${domain}|${country}`
    const cached = cache.get(key)
    if (cached && nowMs - cached.at < CACHE_TTL_MS) return json(origin, cached.payload, 200, { 'X-Cache': 'HIT' })

    let pending = inflight.get(key)
    if (!pending) {
      if (!spendBudget(nowMs)) {
        return json(origin, { status: 'error', error: 'Analytics capacity reached, try again later' }, 429, { 'Retry-After': '600' })
      }
      pending = lookup(domain, country).finally(() => inflight.delete(key))
      inflight.set(key, pending)
    }
    const payload = await pending
    if (!payload) return json(origin, { status: 'error', domain, source: 'SimilarWeb', error: 'No analytics data was returned for this domain' }, 502)
    remember(key, payload, Date.now())
    return json(origin, payload, 200, { 'X-Cache': 'MISS' })
  } catch (error) {
    console.error('website-analytics', error)
    return json(origin, { status: 'error', source: 'SimilarWeb', error: 'Internal server error' }, 500)
  }
})
