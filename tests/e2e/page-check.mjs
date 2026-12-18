import { setTimeout as pause } from 'node:timers/promises'

// Only the unauthenticated public page suite calls this helper. Keep API,
// authenticated and mutating requests on their own single-attempt path.
// If Pages returns an empty edge 500 during propagation, require two
// consecutive full passes. Never retry an application error or assertion.
export async function checkPage(site, path, expected, shape, request, wait = pause, warn = console.warn) {
  const url = new URL(path, site)
  if (url.origin !== new URL(site).origin || url.username || url.password ||
    /^\/(?:api|rest|auth|functions)(?:\/|$)/.test(url.pathname)) throw Error('Expected a local page')
  const read = async () => {
    const response = await request(url.href, { method: 'GET', redirect: expected === 301 ? 'manual' : 'follow' })
    const raw = await response.text()
    const { status, headers } = response
    let body = raw
    try { if (raw) body = JSON.parse(raw) } catch { /* HTML and scripts */ }
    const ok = status === expected && (!shape || !!shape(body, headers))
    const edge = status === 500 && !raw && !headers.has('x-request-id')
    return { ok, edge, status, ray: headers.get('cf-ray') }
  }
  let check = await read()
  if (check.edge) {
    const ray = /^[a-f0-9]+-[A-Z]{3}$/.test(check.ray) ? ' ' + check.ray : ''
    warn(`::warning::Empty HTTP 500 on ${url.pathname}${ray}. Checking twice after propagation.`)
    await wait(1500)
    check = await read()
    if (check.ok) {
      await wait(500)
      check = await read()
    }
  }
  return { ok: check.ok, detail: `HTTP ${check.status}${!check.ok && check.status === expected ? ' (unexpected response)' : ''}` }
}
