/*
 * Behavioural tests for the public (verify_jwt = false) website-analytics proxy:
 * origin gate, per-IP rate limit, response cache, in-flight de-duplication,
 * hourly provider budget and error masking. The provider is a fetch stub, so no
 * network or Deno runtime is needed. Run through `npm test`.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'gc-wa-test-'))
console.error = () => {} // the function logs provider failures on purpose

const env = { SIMILARWEB_API_KEY: 'sw-secret-key' }
let handler
globalThis.Deno = { env: { get: (k) => env[k] }, serve: (fn) => { handler = fn } }

let providerCalls = []
let providerMode = 'ok' // ok | fail | partial
globalThis.fetch = async (url) => {
  const u = new URL(String(url))
  providerCalls.push(u)
  const endpoint = u.pathname.split('/').slice(4).join('/')
  if (providerMode === 'fail') return new Response(JSON.stringify({ message: 'secret-detail api_key=sw-secret-key' }), { status: 401 })
  if (providerMode === 'partial' && !endpoint.startsWith('total-traffic-and-engagement/visits')) return new Response('{}', { status: 500 })
  return new Response(JSON.stringify({ data: [{ date: '2026-11', visits: 1200, share: 0.4, channel: 'Direct', country: 'IQ', unique_visitors: 800, bounce_rate: 0.5, global_rank: 99 }] }), { status: 200 })
}

const src = fs.readFileSync(path.join(ROOT, 'supabase/functions/website-analytics/index.ts'), 'utf8')
const out = ts.transpileModule(src, { reportDiagnostics: true, compilerOptions: { target: 'ES2022', module: 'ES2022' } })
if (out.diagnostics?.length) throw new Error('website-analytics syntax: ' + out.diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('; '))
const file = path.join(OUT, 'website-analytics.mjs')
fs.writeFileSync(file, out.outputText)
await import(pathToFileURL(file).href)

const SITE = 'https://globall-cloud.pages.dev'
let pass = 0
let failc = 0
const ok = (name, cond, extra = '') => { if (cond) pass++; else { failc++; console.log('FAIL', name, extra) } }
let ipn = 0
const nextIp = () => `10.0.${Math.floor(ipn / 250)}.${ipn++ % 250}`
async function call(q = 'domain=example.com', { origin = SITE, method = 'GET', ip = nextIp() } = {}) {
  const headers = { 'x-forwarded-for': ip }
  if (origin !== null) headers.origin = origin
  const res = await handler(new Request('https://x.test/functions/v1/website-analytics?' + q, { method, headers }))
  let body = null
  try { body = await res.json() } catch { /* empty body */ }
  return { status: res.status, body, headers: res.headers }
}

// origin / method gate
let r = await call('domain=a1.com', { origin: null })
ok('missing Origin rejected', r.status === 403)
r = await call('domain=a1.com', { origin: 'https://globall-cloud.netlify.app' })
ok('netlify origin rejected', r.status === 403 && !r.headers.get('access-control-allow-origin'))
r = await call('domain=a1.com', { origin: 'https://evil.example' })
ok('foreign origin rejected', r.status === 403)
ok('rejections made no provider calls', providerCalls.length === 0)
r = await call('', { method: 'OPTIONS' })
ok('preflight from site allowed', r.status === 204 && r.headers.get('access-control-allow-origin') === SITE)
r = await call('', { method: 'OPTIONS', origin: 'https://evil.example' })
ok('preflight from foreign origin rejected', r.status === 403)
r = await call('domain=a1.com', { method: 'POST' })
ok('POST rejected', r.status === 405)

// validation
for (const bad of ['', 'domain=localhost', 'domain=127.0.0.1', 'domain=a b.com', 'domain=http://', 'domain=x.com&country=../../x', 'domain=x.com&country=usa']) {
  r = await call(bad)
  ok(`invalid input rejected: ${bad}`, r.status === 400, JSON.stringify(r.body))
}
ok('validation made no provider calls', providerCalls.length === 0)

// no key -> unavailable, no provider traffic
delete env.SIMILARWEB_API_KEY
r = await call('domain=nokey.com')
ok('no key => 503 unavailable', r.status === 503 && r.body.status === 'unavailable')
ok('no key => no provider calls', providerCalls.length === 0)
env.SIMILARWEB_API_KEY = 'sw-secret-key'

// live lookup, caching, de-duplication
r = await call('domain=https://Example.com/path&country=IQ')
ok('live lookup ok', r.status === 200 && r.body.status === 'live' && r.body.domain === 'example.com' && r.headers.get('x-cache') === 'MISS', JSON.stringify(r.body))
ok('six provider calls per lookup', providerCalls.length === 6, String(providerCalls.length))
ok('provider key sent upstream only', providerCalls.every((u) => u.searchParams.get('api_key') === 'sw-secret-key') && !JSON.stringify(r.body).includes('sw-secret-key'))
ok('payload shaped', r.body.visits[0].value === 1200 && r.body.countries[0].country === 'IQ' && r.body.period.country === 'iq')
providerCalls = []
r = await call('domain=example.com&country=iq')
ok('second identical lookup served from cache', r.status === 200 && r.headers.get('x-cache') === 'HIT' && providerCalls.length === 0)

providerCalls = []
const parallel = await Promise.all([1, 2, 3, 4, 5].map(() => call('domain=parallel.com')))
ok('concurrent identical lookups share one fan-out', parallel.every((x) => x.status === 200) && providerCalls.length === 6, String(providerCalls.length))

// partial provider failure still returns live data
providerMode = 'partial'; providerCalls = []
r = await call('domain=partial.com')
ok('partial provider failure still live', r.status === 200 && r.body.status === 'live' && r.body.visits.length === 1 && r.body.uniqueVisitors.length === 0)

// total provider failure is masked and not cached
providerMode = 'fail'; providerCalls = []
r = await call('domain=broken.com')
ok('provider failure => 502', r.status === 502 && r.body.status === 'error')
ok('provider error text not leaked', !JSON.stringify(r.body).includes('secret-detail') && !JSON.stringify(r.body).includes('sw-secret-key'))
providerMode = 'ok'; providerCalls = []
r = await call('domain=broken.com')
ok('failures are not cached', r.status === 200 && r.headers.get('x-cache') === 'MISS' && providerCalls.length === 6)

// per-IP rate limit
const ip = nextIp()
let last
for (let i = 0; i < 20; i++) last = await call('domain=example.com&country=iq', { ip })
ok('20 requests per IP allowed', last.status === 200)
last = await call('domain=example.com&country=iq', { ip })
ok('21st request from one IP => 429 with Retry-After', last.status === 429 && Number(last.headers.get('retry-after')) > 0)
last = await call('domain=example.com&country=iq')
ok('other IPs unaffected', last.status === 200)

// hourly provider budget (40 uncached lookups per isolate)
providerCalls = []
const spent = 6 // example.com, parallel.com, partial.com, broken.com (x2: failed then ok) already used
let blocked = null
for (let i = 0; i < 60 && !blocked; i++) {
  const x = await call(`domain=budget${i}.com`)
  if (x.status === 429) blocked = x
}
ok('hourly budget stops uncached lookups', blocked && blocked.body.error.includes('capacity') && blocked.headers.get('retry-after') === '600')
ok('budget cap respected', providerCalls.length <= (40 - spent) * 6 + 6, String(providerCalls.length))
last = await call('domain=example.com&country=iq')
ok('cached lookups still served after budget is spent', last.status === 200 && last.headers.get('x-cache') === 'HIT')

// cache bound: waiters that share one lookup must not evict unrelated entries
const realNow = Date.now
let fake = realNow.call(Date) + 3600_000 + 1000
Date.now = () => fake
for (let w = 0; w < 6; w++) {
  for (let i = 0; i < 40; i++) {
    const x = await call(`domain=d${w * 40 + i}.com`)
    if (x.status !== 200) { ok(`fill cache d${w * 40 + i}`, false, JSON.stringify(x.body)); break }
  }
  fake += 3601_000
}
providerCalls = []
const burst = await Promise.all([1, 2, 3, 4, 5].map(() => call('domain=newdom.com')))
ok('burst for a new domain succeeds with one fan-out', burst.every((x) => x.status === 200) && providerCalls.length === 6, String(providerCalls.length))
r = await call('domain=d41.com')
ok('shared lookups evict only one old entry (d41 still cached)', r.status === 200 && r.headers.get('x-cache') === 'HIT')
r = await call('domain=d239.com')
ok('newest entries stay cached', r.headers.get('x-cache') === 'HIT')

// rate-limit map bound: rotating IPs cannot grow it without limit
const ipA = 'ip-oldest'
for (let i = 0; i < 20; i++) await call('domain=d100.com', { ip: ipA })
r = await call('domain=d100.com', { ip: ipA })
ok('oldest IP is rate limited before the flood', r.status === 429)
for (let i = 0; i < 5200; i++) await call('domain=d100.com', { ip: `flood-${i}` })
r = await call('domain=d100.com', { ip: ipA })
ok('IP map is bounded: oldest entry was evicted', r.status === 200)
r = await call('domain=d100.com', { ip: 'flood-5199' })
ok('recent IPs are still tracked', r.status === 200)
for (let i = 0; i < 20; i++) await call('domain=d100.com', { ip: 'flood-5199' })
r = await call('domain=d100.com', { ip: 'flood-5199' })
ok('recent IP limit still enforced after eviction', r.status === 429)
Date.now = realNow

console.log(`website-analytics behaviour: ${pass} checks passed`)
if (failc) { console.log(`${failc} check(s) failed`); process.exit(1) }
