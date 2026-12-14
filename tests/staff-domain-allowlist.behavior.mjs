// Exercise the actual handlers with isolated Supabase stubs. No live origin or account is contacted.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'gc-staff-origin-'))
const stub = new URL('./support/supabase-client-stub.mjs', import.meta.url).href
const config = {
  SUPABASE_URL: 'https://fixture.invalid',
  SUPABASE_ANON_KEY: 'anon-key',
  SUPABASE_SERVICE_ROLE_KEY: 'service-key',
}
const valid = ['https://globall-cloud.pages.dev','https://globallcloud.com']
const invalid = ['https://not-on-the-list.example.invalid','http://globallcloud.com','https://www.globallcloud.com','null']
let handler
globalThis.Deno = { env: { get: key => config[key] }, serve: fn => { handler = fn } }
globalThis.fetch = async () => { throw new Error('Origin tests must not use the network') }

try {
  for (const [slug, method] of [['staff-auth-verify','GET'],['staff-command-v5','GET'],['cargo-loads','POST']]) {
    const src = fs.readFileSync(new URL(`../supabase/functions/${slug}/index.ts`, import.meta.url), 'utf8')
    const js = ts.transpileModule(src,{ compilerOptions:{ target:'ES2022', module:'ES2022' } }).outputText
      .replace('npm:@supabase/supabase-js@2', stub)
    assert.ok(js.includes(stub), slug)
    const file = path.join(out,slug+'.mjs')
    fs.writeFileSync(file,js)
    handler = undefined
    await import(pathToFileURL(file).href)
    assert.equal(typeof handler,'function',slug)
    const req = (method,origin) => new Request('https://fixture.invalid/functions/v1/'+slug, {
      method,
      headers: { origin, ...(method === 'OPTIONS' ? {
        'access-control-request-method': slug === 'cargo-loads' ? 'POST' : 'GET',
        'access-control-request-headers': 'authorization,apikey,content-type',
      } : {}) },
    })
    for (const origin of valid) {
      const res=await handler(req('OPTIONS',origin))
      assert.ok([200,204].includes(res.status),slug)
      assert.equal(res.headers.get('access-control-allow-origin'),origin,slug)
      assert.ok(res.headers.get('access-control-allow-methods').includes(method),slug)
      assert.ok(res.headers.get('vary')?.toLowerCase().split(',').some(x => x.trim() === 'origin'), slug)
      assert.match(res.headers.get('access-control-allow-headers') || '',/authorization/i,slug)
      const unauthenticated=await handler(req(method,origin))
      assert.equal(unauthenticated.status,401,slug+' authentication')
      assert.equal(unauthenticated.headers.get('access-control-allow-origin'),origin,slug)
    }
    for (const origin of invalid) {
      const res=await handler(req('OPTIONS',origin))
      const allowed=res.headers.get('access-control-allow-origin')
      assert.notEqual(allowed,'*',slug)
      assert.notEqual(allowed,origin,slug)
    }
    console.log('PASS '+slug+': both known hosts, auth still required, other origins not granted')
  }
} finally {
  fs.rmSync(out,{recursive:true,force:true})
}
