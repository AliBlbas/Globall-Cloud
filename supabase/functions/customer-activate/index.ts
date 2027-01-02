/*
 * Globall Cloud — customer activation link.
 *
 * Super Admin sends a customer a single-use link (account-admin, action
 * "invite") on WhatsApp. The portal opens /#activate=<token> and calls:
 *   { action: 'peek', token }            -> GC code and name, if the link is valid
 *   { action: 'set', token, password }   -> sets the password, returns a session
 *
 * The token is never stored: only its SHA-256 (customer_activation_links).
 * A link is claimed atomically, works once, and expires (30 days after it is made).
 * It also ends when the number it was sent to is no longer the customer's.
 * Public endpoint (verify_jwt = false, like customer-gc-login) with rate limits
 * per IP and per link.
 */
import { isNumberOf } from '../_shared/phone.ts'
import { createClient } from 'npm:@supabase/supabase-js@2'

type Json = Record<string, unknown>
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || ''
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY') || ''
const ALLOWED_ORIGINS = new Set(['https://globallcloud.com', 'https://globall-cloud.pages.dev'])
const TOKEN = /^[A-Za-z0-9_-]{40,64}$/
const RATE_WINDOW_SECONDS = 10 * 60
const MAX_PER_IP = 30
const MAX_PER_LINK = 10
const RATE_LIMIT_PREFIX = 'globall-cloud:customer-activate:v1:'
const MIN_PASSWORD = 8
const MAX_PASSWORD = 128

function headers(req: Request) {
  const origin = req.headers.get('origin') || ''
  return {
    'Content-Type': 'application/json; charset=utf-8',
    ...(ALLOWED_ORIGINS.has(origin) ? { 'Access-Control-Allow-Origin': origin } : {}),
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST,OPTIONS',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    Vary: 'Origin',
  }
}
const json = (req: Request, body: Json, status = 200) => new Response(JSON.stringify(body), { status, headers: headers(req) })

const service = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } })
const auth = createClient(SUPABASE_URL, ANON_KEY, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } })

const clientKey = (req: Request) =>
  (req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip') || 'unknown')
    .split(',')[0].trim().slice(0, 80) || 'unknown'

async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

async function rateAllowed(value: string, maximum: number) {
  const { data, error } = await service.rpc('consume_public_message_rate_limit', {
    p_key_hash: await sha256Hex(RATE_LIMIT_PREFIX + value), p_window_seconds: RATE_WINDOW_SECONDS, p_max_requests: maximum,
  })
  if (error) throw error
  return data === true
}

// Why a link cannot be used. The customer sees one Kurdish message per code.
function linkState(link: any, now = Date.now()) {
  if (!link) return 'link_invalid'
  if (link.used_at) return 'link_used'
  if (link.revoked_at) return 'link_replaced'
  if (Date.parse(String(link.expires_at)) <= now) return 'link_expired'
  return null
}

async function customerOf(link: any): Promise<{ customer?: any, bad?: string }> {
  const { data, error } = await service.from('customer_directory')
    .select('id,code,gc_code,name,phone,phone2,whatsapp_phone,auth_user_id,is_active').eq('id', String(link.directory_customer_id)).maybeSingle()
  if (error) throw error
  // The customer must still be active and still own the account the link was made for.
  if (!data || data.is_active !== true || String(data.auth_user_id || '') !== String(link.auth_user_id)) return { bad: 'link_invalid' }
  // A number that was corrected or removed since may belong to someone else, who still has the message.
  if (!isNumberOf(data, link.phone)) return { bad: 'link_expired' }
  return { customer: data }
}

const LINK_COLUMNS = 'id,directory_customer_id,auth_user_id,phone,expires_at,used_at,revoked_at'
const gcOf = (c: any) => String(c?.gc_code || c?.code || '').toUpperCase()
const refuse = (req: Request, code: string) => json(req, { error: 'This link cannot be used.', code }, code === 'link_invalid' ? 404 : 410)

async function peek(req: Request, hash: string) {
  const { data: link, error } = await service.from('customer_activation_links').select(LINK_COLUMNS).eq('token_hash', hash).maybeSingle()
  if (error) throw error
  const state = linkState(link)
  if (state) return refuse(req, state)
  const { customer, bad } = await customerOf(link)
  if (bad) return refuse(req, bad)
  return json(req, { ok: true, gc_code: gcOf(customer), name: customer.name ?? null, expires_at: link.expires_at })
}

async function setPassword(req: Request, hash: string, password: string) {
  // Claim the link first, in one statement: two tabs cannot both use it.
  const now = new Date().toISOString()
  const { data: link, error } = await service.from('customer_activation_links').update({ used_at: now })
    .eq('token_hash', hash).is('used_at', null).is('revoked_at', null).gt('expires_at', now)
    .select(LINK_COLUMNS).maybeSingle()
  if (error) throw error
  if (!link) {
    const { data: seen, error: seenError } = await service.from('customer_activation_links').select(LINK_COLUMNS).eq('token_hash', hash).maybeSingle()
    if (seenError) throw seenError
    return refuse(req, linkState(seen) ?? 'link_used')
  }
  const release = async () => {
    const r = await service.from('customer_activation_links').update({ used_at: null }).eq('id', String(link.id)).eq('used_at', now)
    if (r.error) console.error('customer-activate release failed', r.error.message)
  }
  const { customer, bad } = await customerOf(link)
  if (bad) {
    await release()
    return refuse(req, bad)
  }
  if (password.trim().toUpperCase() === gcOf(customer)) {
    await release()
    return json(req, { error: 'Choose a password that is not your GC code.', code: 'weak_password' }, 400)
  }
  const updated = await service.auth.admin.updateUserById(String(link.auth_user_id), { password })
  if (updated.error) {
    await release()
    console.error('customer-activate password update failed', updated.error.message)
    const weak = /password/i.test(updated.error.message)
    // A password from the list of leaked ones is refused however long it is. The page has to say so.
    const known = /known to be weak/i.test(updated.error.message)
    return json(req, weak ? { error: 'Choose a stronger password.', code: 'weak_password', ...(known ? { reason: 'known' } : {}) } : { error: 'Unable to set the password right now', code: 'server_error' }, weak ? 400 : 500)
  }
  const { data: user, error: userError } = await service.auth.admin.getUserById(String(link.auth_user_id))
  const email = user?.user?.email
  // The password is set; if the session cannot be made, the customer signs in with GC code + password.
  if (userError || !email) return json(req, { ok: true, session: null, gc_code: gcOf(customer) })
  const { data: signed, error: signError } = await auth.auth.signInWithPassword({ email, password })
  if (signError || !signed.session) return json(req, { ok: true, session: null, gc_code: gcOf(customer) })
  return json(req, {
    ok: true, gc_code: gcOf(customer), name: customer.name ?? null,
    session: {
      access_token: signed.session.access_token, refresh_token: signed.session.refresh_token,
      expires_in: signed.session.expires_in, expires_at: signed.session.expires_at, token_type: signed.session.token_type,
    },
  })
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin')
  if (origin && !ALLOWED_ORIGINS.has(origin)) return json(req, { error: 'Origin not allowed' }, 403)
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers(req) })
  if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405)
  try {
    if (!(await rateAllowed('ip:' + clientKey(req), MAX_PER_IP))) {
      return json(req, { error: 'Too many attempts. Please try again in 10 minutes.', code: 'rate_limited' }, 429)
    }
    const body = await req.json().catch(() => ({})) as Json
    const token = typeof body.token === 'string' ? body.token : ''
    if (!TOKEN.test(token)) return refuse(req, 'link_invalid')
    const hash = await sha256Hex(token)
    if (!(await rateAllowed('link:' + hash, MAX_PER_LINK))) {
      return json(req, { error: 'Too many attempts. Please try again in 10 minutes.', code: 'rate_limited' }, 429)
    }
    const action = String(body.action || 'peek')
    if (action === 'peek') return await peek(req, hash)
    if (action !== 'set') return json(req, { error: 'Unknown action' }, 400)
    // Passwords are opaque: never trimmed or normalised.
    const password = typeof body.password === 'string' ? body.password : ''
    if (password.length < MIN_PASSWORD) return json(req, { error: `Password must be at least ${MIN_PASSWORD} characters.`, code: 'short_password' }, 400)
    if (password.length > MAX_PASSWORD) return json(req, { error: 'Password is too long.', code: 'long_password' }, 400)
    return await setPassword(req, hash, password)
  } catch (error) {
    console.error('customer-activate error', error instanceof Error ? error.message : 'unknown error')
    return json(req, { error: 'Unable to continue right now' }, 500)
  }
})
