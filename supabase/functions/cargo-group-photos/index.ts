import { createClient } from 'npm:@supabase/supabase-js@2'
import { assuredUser } from '../_shared/assured-user.ts'
import { Stop, WhatsApp } from './groups.ts'
import { directory, photos } from './service.ts'
import type { Store } from './service.ts'

const origins = new Set(['https://globallcloud.com', 'https://globall-cloud.pages.dev'])
const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }

function provider() {
  const mode = Deno.env.get('GC_WA_GROUP_MODE')
  const id = Deno.env.get('GC_WA_PHONE_ID') || ''
  const token = Deno.env.get('GC_WA_GROUP_TOKEN') || ''
  return new WhatsApp(id && token && (mode === 'check' || mode === 'send') ? mode : 'off', id, token)
}

async function parse(req: Request) {
  if (req.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') throw new Stop('invalid')
  const reader = req.body?.getReader()
  if (!reader) throw new Stop('invalid')
  const decoder = new TextDecoder()
  let n = 0, raw = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    n += value.length
    if (n > 2_000_000) {
      await reader.cancel()
      throw new Stop('invalid')
    }
    raw += decoder.decode(value, { stream: true })
  }
  try {
    const body = JSON.parse(raw + decoder.decode())
    if (typeof body?.action === 'string') return body
  } catch { /* never reflect request bodies */ }
  throw new Stop('invalid')
}

export async function handler(req: Request) {
  const origin = req.headers.get('origin') || ''
  const headers = {
    'Access-Control-Allow-Origin': origins.has(origin) ? origin : 'https://globallcloud.com',
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-supabase-auth-token',
    'Access-Control-Allow-Methods': 'POST,OPTIONS',
    'Cache-Control': 'no-store', 'Vary': 'Origin',
  }
  const json = (payload: unknown, status = 200) => Response.json(payload, { status, headers })
  if (origin && !origins.has(origin)) return json({ error: 'forbidden' }, 403)
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (req.method !== 'POST') return json({ error: 'method' }, 405)
  try {
    const authorization = req.headers.get('Authorization') || ''
    if (!/^Bearer\s+\S+$/i.test(authorization)) return json({ error: 'unauthorized' }, 401)
    const url = Deno.env.get('SUPABASE_URL')!
    const key = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY')!
    const client = createClient(url, key, { auth, global: { headers: { Authorization: authorization } } })
    const result = await assuredUser(req, client.auth.getUser())
    if (result.error || !result.data.user) return json({ error: 'unauthorized' }, 401)
    const actor = result.data.user.id
    const body = await parse(req)
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth })
    // All invoker RPCs are service-role only. They recheck the active
    // actor and scope before any data read, provider request or mutation.
    const db: Store = {
      async rpc(fn, args) {
        const { data, error } = await admin.rpc(fn, args)
        if (error) {
          if (/gc_forbidden|cargo_invalid_staff/.test(error.message)) throw new Stop('forbidden')
          if (/wa_changed|cargo_load_not_receiving/.test(error.message) || error.code === '23505') throw new Stop('changed')
          throw new Stop('unavailable')
        }
        return data
      },
      async download(path) {
        const { data, error } = await admin.storage.from('warehouse-receipts').download(path)
        if (error || !data) throw new Stop('unavailable')
        return data
      },
    }
    if (['review','approve','send'].includes(body.action)) return json(await photos(db, provider(), actor, body))
    if (['directory','preview','bind','unlink'].includes(body.action)) return json(await directory(db, provider(), actor, body))
    throw new Stop('invalid')
  } catch (err) {
    const code = err instanceof Stop ? err.message : 'unavailable'
    return json({ error: code }, code === 'forbidden' ? 403 : code === 'invalid' ? 400 : code === 'unavailable' ? 503 : 409)
  }
}

if (import.meta.main) Deno.serve(handler)
