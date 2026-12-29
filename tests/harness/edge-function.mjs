// Run a Supabase Edge Function itself in Node, with the local client stub instead of the
// real project. Nothing here can reach a server.
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { fixtures } from '../support/supabase-client-stub.mjs';
import { linkAssurance } from '../support/assurance.mjs';

export { fixtures };
const env = { SUPABASE_URL: 'https://example.invalid', SUPABASE_ANON_KEY: 'anon-key', SUPABASE_SERVICE_ROLE_KEY: 'service-key' };
let handler;
globalThis.Deno = { env: { get: key => env[key] }, serve: fn => { handler = fn; } };

export async function edgeFunction(name) {
  const source = readFileSync(new URL('../../supabase/functions/' + name + '/index.ts', import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { target: 'ES2022', module: 'ES2022' } });
  const stub = new URL('../support/supabase-client-stub.mjs', import.meta.url);
  const js = linkAssurance(outputText).replace('npm:@supabase/supabase-js@2', stub.href);
  assert(!js.includes('npm:'));
  handler = null;
  await import('data:text/javascript;base64,' + Buffer.from(js + '\n//# sourceURL=' + name + '-fixture.mjs').toString('base64'));
  assert(handler);
  const own = handler;
  // One request as the given person; the stub reads who it is from the token.
  const ask = async (actor, query, init) => {
    globalThis.__token = actor;
    const res = await own(new Request('https://example.invalid/functions/v1/' + name + query, {
      ...init, headers: { origin: 'https://globallcloud.com', authorization: 'Bearer ' + actor, 'content-type': 'application/json' },
    }));
    return { status: res.status, body: await res.json() };
  };
  const post = (body, actor = 'super_admin') => ask(actor, '', { method: 'POST', body: JSON.stringify(body) });
  post.get = (query, actor = 'super_admin') => ask(actor, query);
  post.worker = async (secret, body) => {
    globalThis.__token = null;
    const res = await own(new Request('https://example.invalid/functions/v1/' + name, {
      method: 'POST', body: JSON.stringify(body),
      headers: { 'content-type': 'application/json', 'x-fx-worker-secret': secret },
    }));
    return { status: res.status, body: await res.json() };
  };
  return post;
}
