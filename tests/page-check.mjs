import assert from 'node:assert/strict'
import { checkPage } from './e2e/page-check.mjs'

const site = 'https://example.org'
const empty = [500, '']
const good = [200, 'ok']
const run = async (sequence, expected = 200, shape = body => body === 'ok', path = '/staff?test=PRIVATE') => {
  const events = []
  let count = 0
  const request = async (url, options) => {
    assert.equal(url, site + path)
    assert.deepEqual(options, { method:'GET', redirect:expected === 301 ? 'manual' : 'follow' })
    const [status, body, headers] = sequence[count++]
    return new Response(body, { status, headers })
  }
  const result = await checkPage(site, path, expected, shape, request, async ms => events.push(ms), text => events.push(text))
  assert.equal(count, sequence.length)
  assert.ok(!JSON.stringify(events).includes('PRIVATE'))
  if (count > 1) assert.match(events[0], /warning.*HTTP 500/)
  return result.ok
}
assert.equal(await run([good]), true)
assert.equal(await run([empty, good, good]), true)
assert.equal(await run([empty, empty]), false)
assert.equal(await run([empty, good, empty]), false)
assert.equal(await run([empty, [200, 'wrong']]), false)
assert.equal(await run([empty, good, [200, 'wrong']]), false)
for (const failure of [[500, 'server error'], [500, '', {'x-request-id':'1'}], [200,'bad'], [401,''], [404,''], [403,''], [429,''], [503,'']]) {
  assert.equal(await run([failure]), false)
}
const redirect = [301, '', {location:'/staff'}]
const target = (_,h) => h.get('location') === '/staff'
assert.equal(await run([empty, redirect, redirect], 301, target), true)
assert.equal(await run([empty, redirect, [301,'',{location:'/'}]], 301, target), false)
const missing = [404, '']
assert.equal(await run([empty, missing, missing], 404, () => true), true)
assert.equal(await run([empty, good], 404, () => true), false)
for (const path of ['//other.example/', '/functions/v1/test', '/auth/v1', '/rest/', '/api/health']) {
  await assert.rejects(() => run([], 200, null, path), /Expected a local page/)
}
console.log('✓ Edge checks require two full successes following an empty proxy 500, with no retries for application failures')
