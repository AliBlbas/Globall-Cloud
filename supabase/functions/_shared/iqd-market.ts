// TNFX's Kurdish page labels x-hi as the dollar selling price. Its script
// renders x-hi from d.buy * 100 (the customer buys USD). The separate
// Kurdistan bourse feed instead quotes r.sell directly per 100 dollars.
// https://tnfx.co/ku/dollar-price-iraq/ · public prices only, no account data.
const DESK = 'https://tnfx.co/data/iqd-rate.json'
const BOURSE = 'https://tnfx.co/data/kurdistan-market.json'
const HOUR = 3600000
const SKEW = 15 * 60000
export const MARKET_SOURCE = 'auto:TNFX/IQD'
export const MANUAL_SOURCE = 'manual:fixed'

export type Quote = {
  rate: number
  sell_100: number
  buy_100: number
  source: string
  provider_updated_at: string
  published_at: string
  erbil: { sell_100: number; read_at: string } | null
}

export class MarketError extends Error {
  constructor(readonly code: string, readonly status = 502) {
    super(code)
  }
}

function at(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value)) return NaN
  return Date.parse(value)
}
function hundred(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 50000 && value <= 999999
}
export function validRate(value: unknown): value is number {
  return typeof value === 'number' && value >= 500 && value < 10000 && Math.round(value * 100) / 100 === value
}

// Reject excess precision or a price per hundred. Do not round an
// unverified text input into a different, valid-looking exchange rate.
export function parseRate(input: unknown): number {
  return typeof input === 'number' ? input :
    typeof input === 'string' && /^\d{3,4}(?:\.\d{1,2})?$/.test(input.trim()) ? Number(input) : NaN
}

async function publicJson(url: typeof DESK | typeof BOURSE, timeout: number) {
  try {
    const r = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'Globall-Cloud-FX/2.0' },
      signal: AbortSignal.timeout(timeout), redirect: 'error', cache: 'no-store', credentials: 'omit',
    })
    if (!r.ok || !/^application\/json\b/i.test(r.headers.get('content-type') || '') ||
        Number(r.headers.get('content-length') || 0) > 262144) throw new MarketError('market_unavailable')
    const raw = await r.text()
    if (raw.length > 262144) throw new MarketError('market_unavailable')
    return { data: JSON.parse(raw), modified: r.headers.get('last-modified') }
  } catch {
    throw new MarketError('market_unavailable')
  }
}
function erbilReading(data: any, now: number): Quote['erbil'] {
  const local = data?.km?.usd100?.erbil
  const readAt = at(local?.at)
  if (!hundred(local?.sell) || !Number.isFinite(readAt) || readAt < now - 24 * HOUR || readAt > now + SKEW ||
      (local.buy != null && (!hundred(local.buy) || local.buy > local.sell))) return null
  return { sell_100: local.sell, read_at: new Date(readAt).toISOString() }
}

export async function marketQuote(): Promise<Quote> {
  const [file, local] = await Promise.all([
    publicJson(DESK, 6500),
    publicJson(BOURSE, 3200).catch(() => null),
  ])
  const d = file.data, now = Date.now()
  // "updated" is when the price last changed. A market can publish a
  // fresh file with the same value for days. Never use the HTTP Date or
  // our own clock as proof that a stale file is fresh.
  const set = at(d?.updated)
  const published = file.modified ? Date.parse(file.modified) : set
  if (!Number.isFinite(set) || !Number.isFinite(published) || published > now + SKEW ||
      set > now + SKEW || set > published + SKEW || published < now - 36 * HOUR) {
    throw new MarketError('market_stale')
  }
  if (d?.pair !== 'USDIQD' || !validRate(d.buy) || !validRate(d.sell) || d.buy < d.sell ||
      d.buy > d.sell * 1.05 || typeof d.mid !== 'number' || !Number.isFinite(d.mid) ||
      Math.abs(d.buy + d.sell - 2 * d.mid) > 0.001) throw new MarketError('market_invalid')
  return {
    rate: d.buy, sell_100: Math.round(d.buy * 100), buy_100: Math.round(d.sell * 100),
    source: MARKET_SOURCE, provider_updated_at: new Date(set).toISOString(),
    published_at: new Date(published).toISOString(), erbil: erbilReading(local?.data, now),
  }
}

const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
type Actor = { id: string } | null
async function commit(db: any, actor: Actor, rate: number, expected: string | null,
                      market: Quote | null, note: string | null, resume = false) {
  if (!validRate(rate) || (expected !== null && !idPattern.test(expected)) || (note && note.length > 120)) {
    throw new MarketError('invalid_rate', 400)
  }
  const { data, error } = await db.rpc('gc_apply_usd_iqd', {
    p_rate: rate, p_source: market ? MARKET_SOURCE : MANUAL_SOURCE, p_actor: actor?.id || null,
    p_note: note, p_expected: expected, p_set_at: market?.provider_updated_at || null,
    p_published_at: market?.published_at || null, p_resume: resume,
    p_erbil_sell_100: market?.erbil?.sell_100 ?? null, p_erbil_at: market?.erbil?.read_at || null,
  })
  if (error?.message === 'FX quote changed') throw new MarketError('fx_changed', 409)
  if (error?.message === 'FX change needs review') throw new MarketError('fx_review', 409)
  if (error?.code === '42501') throw new MarketError('FX permission required', 403)
  if (error || !data?.row?.id || data.row.is_active !== true ||
      (data.applied !== true && !(data.applied === false && data.reason === 'manual' && data.row.source === MANUAL_SOURCE)) ||
      (data.applied && (Number(data.row.usd_to_iqd) !== rate || Number(data.row.rate) !== rate ||
       data.row.source !== (market ? MARKET_SOURCE : MANUAL_SOURCE)))) throw new MarketError('fx_save_failed', 503)
  return data
}

export async function manualRate(db: any, actor: NonNullable<Actor>, input: unknown, note: unknown, expected?: unknown) {
  const value = parseRate(input)
  const raw = typeof note === 'string' ? note.trim() : ''
  const result = await commit(db, actor, value, expected == null ? null : String(expected),
    null, raw && raw !== 'manual' ? raw : null)
  if (!result.applied) throw new MarketError('fx_save_failed', 503)
  return result.row
}

export async function applyMarket(db: any, quote: Quote, actor: Actor, resume?: { id: string; rate: number }) {
  if (resume && (!actor || !idPattern.test(resume.id) || quote.rate !== resume.rate)) {
    throw new MarketError('fx_changed', 409)
  }
  return await commit(db, actor, quote.rate, resume?.id ?? null, quote, null, Boolean(resume))
}
