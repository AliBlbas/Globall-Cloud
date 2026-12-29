// The Staff Console calls these Edge Functions from the browser with an
// Authorization header, so the browser first sends a CORS preflight (OPTIONS).
// Access-Control-Max-Age lets the browser reuse one preflight answer for later
// calls instead of asking again before each one (Chrome keeps it for up to two
// hours, Firefox for a day).
// Each function's real index.ts runs here with Supabase stubbed out: nothing
// reaches the network, the database or Auth.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'supabase', 'functions')
const MAX_AGE = '86400'
const FUNCTIONS = ['operations-v4', 'staff-data-health', 'staff-auth-verify', 'finance-control']
const ORIGINS = ['https://globallcloud.com', 'https://globall-cloud.pages.dev']
const settings = {
  SUPABASE_URL: 'https://fixture.invalid', SUPABASE_ANON_KEY: 'public-fixture', SUPABASE_PUBLISHABLE_KEY: 'public-fixture',
  SUPABASE_SECRET_KEY: 'service-fixture', SUPABASE_SERVICE_ROLE_KEY: 'service-fixture',
}

function moduleAt(path, bindings = {}) {
  const src = readFileSync(join(ROOT, path), 'utf8')
  const code = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const exports = {}
  const scope = { exports, Request, Response, Headers, URL, atob, console: { error() {}, log() {}, warn() {} }, ...bindings }
  runInNewContext(code, scope, { filename: path, timeout: 2000 })
  return exports
}

const identity = moduleAt('_shared/assured-user.ts')
const market = moduleAt('_shared/iqd-market.ts')
const credits = moduleAt('_shared/receipt-credits.ts')
let checks = 0
for (const slug of FUNCTIONS) {
  let handle
  let clients = 0
  moduleAt(`${slug}/index.ts`, {
    Deno: { env: { get: (name) => settings[name] }, serve: (handler) => { handle = handler } },
    require(id) {
      if (id === 'npm:@supabase/supabase-js@2') return { createClient() { clients++; throw Error('A preflight must not reach Supabase') } }
      if (id === '../_shared/iqd-market.ts') return market
      if (id === '../_shared/assured-user.ts') return identity
      if (slug === 'finance-control' && id === '../_shared/receipt-credits.ts') return credits
      throw Error(`Unexpected import in ${slug}: ${id}`)
    },
  })
  assert.equal(typeof handle, 'function', `${slug} registers a request handler`)
  for (const origin of ORIGINS) {
    const response = await handle(new Request(`https://fixture.invalid/functions/v1/${slug}`, {
      method: 'OPTIONS',
      headers: { origin, 'access-control-request-method': 'GET', 'access-control-request-headers': 'authorization, apikey, content-type' },
    }))
    assert.ok(response.ok, `${slug} answers the preflight from ${origin}`)
    assert.equal(response.headers.get('access-control-allow-origin'), origin, `${slug} allows ${origin}`)
    assert.equal(response.headers.get('access-control-max-age'), MAX_AGE, `${slug} lets the browser reuse its preflight answer`)
    checks++
  }
  assert.equal(clients, 0, `${slug} answers preflights without Supabase`)
}
console.log(`✓ ${checks} preflight checks passed: ${FUNCTIONS.join(', ')} let the browser reuse one preflight answer.`)
