import { assuredUser } from '../_shared/assured-user.ts'
import { changeOwnLogin } from '../_shared/own-login.ts'
import { createClient } from 'npm:@supabase/supabase-js@2'

const ALLOWED_ORIGINS = new Set([
  'https://globallcloud.com', 'https://globall-cloud.pages.dev',
])

function cors(req: Request) {
  const origin = req.headers.get('origin') || ''
  return {
    ...(ALLOWED_ORIGINS.has(origin) ? { 'Access-Control-Allow-Origin': origin } : {}),
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-supabase-auth-token',
    'Access-Control-Allow-Methods': 'POST,OPTIONS',
    'Cache-Control': 'no-store',
    'Vary': 'Origin',
  }
}

function json(req: Request, body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors(req) },
  })
}

function env(name: string) {
  const value = Deno.env.get(name)
  if (!value) throw new Error(`${name} is not configured`)
  return value
}

const CUSTOMER_MIN = 8
const STAFF_MIN = 12
const CUSTOMER_LOGIN = '@customers.globall-cloud.internal'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) })
  if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405)

  const auth = req.headers.get('authorization') || ''
  if (!auth.toLowerCase().startsWith('bearer ')) return json(req, { error: 'Unauthorized' }, 401)

  try {
    const payload = (await req.json().catch(() => ({}))) as Record<string, unknown>
    // A password is never trimmed: the sign-in form sends what was typed.
    const password = typeof payload.password === 'string' ? payload.password : ''
    if (password.length < CUSTOMER_MIN) return json(req, { error: `Password must be at least ${CUSTOMER_MIN} characters.`, code: 'short_password' }, 400)
    if (password.length > 128) return json(req, { error: 'Password is too long.' }, 400)

    const client = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { Authorization: auth } },
    })

    const { data: userData, error: userError } = await assuredUser(req, client.auth.getUser())
    if (userError || !userData.user) return json(req, { error: 'Unauthorized' }, 401)

    // A staff login answers here too, and keeps the longer password.
    if (password.length < STAFF_MIN) {
      const { data: staff, error } = await client.from('staff').select('id').eq('id', userData.user.id).maybeSingle()
      if (error) throw error
      if (staff) return json(req, { error: `Password must be at least ${STAFF_MIN} characters.` }, 400)
    }
    const login = String(userData.user.email || '').toLowerCase()
    if (login.endsWith(CUSTOMER_LOGIN) && password.trim().toLowerCase() === login.slice(0, -CUSTOMER_LOGIN.length)) {
      return json(req, { error: 'Choose a password that is not your GC code.', code: 'weak_password' }, 400)
    }

    const refused = await changeOwnLogin(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), auth, { password })
    if (refused) {
      console.error('account-self-password refused', refused.status, refused.code, refused.message)
      if (refused.known) return json(req, { error: 'This password is well known and easy to guess. Choose another one.', code: 'weak_password', reason: 'known' }, 400)
      if (refused.code === 'weak_password') return json(req, { error: 'Choose a stronger password.', code: 'weak_password' }, 400)
      return json(req, { error: 'Password change was not completed.' }, refused.status < 500 ? 400 : 502)
    }

    return json(req, { ok: true, message: 'Password updated successfully.' })
  } catch (error) {
    console.error('account-self-password error', error)
    return json(req, { error: 'Password change was not completed.' }, 500)
  }
})
