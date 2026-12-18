import { assuredUser } from '../_shared/assured-user.ts'
import { createClient } from 'npm:@supabase/supabase-js@2'

const ORIGINS = new Set(['https://globallcloud.com', 'https://globall-cloud.pages.dev'])
const cors = (req: Request) => ({
  ...(ORIGINS.has(req.headers.get('origin') || '') ? {'Access-Control-Allow-Origin': req.headers.get('origin') || ''} : {}),
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-supabase-auth-token',
  'Access-Control-Allow-Methods': 'GET,OPTIONS',
  'Cache-Control': 'no-store', 'Vary': 'Origin'
})
const json = (req: Request, body: Record<string, unknown>, status=200) => new Response(JSON.stringify(body), {status, headers:{'Content-Type':'application/json; charset=utf-8', ...cors(req)}})
const env = (n: string) => { const v = Deno.env.get(n); if (!v) throw new Error(`${n} is not configured`); return v }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', {headers:cors(req)})
  if (req.method !== 'GET') return json(req, {error:'Method not allowed'}, 405)
  const auth = req.headers.get('authorization') || ''
  if (!auth.toLowerCase().startsWith('bearer ')) return json(req, {error:'Unauthorized'}, 401)
  try {
    const url = env('SUPABASE_URL')
    const publicKey = env('SUPABASE_ANON_KEY')
    const serviceKey = env('SUPABASE_SERVICE_ROLE_KEY')
    const authClient = createClient(url, publicKey, {auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{headers:{Authorization:auth}}})
    const {data:userData,error:userError} = await assuredUser(req, authClient.auth.getUser())
    const user = userData.user
    if (userError || !user) return json(req, {error:'Unauthorized'}, 401)
    const service = createClient(url, serviceKey, {auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})

    const {data:staff} = await service.from('staff').select('id,full_name,role,branch,is_active').eq('id',user.id).maybeSingle()
    if (staff) {
      if (staff.is_active !== true) return json(req,{error:'Forbidden'},403)
      return json(req,{profile:{kind:'staff',full_name:staff.full_name || user.user_metadata?.full_name || '',email:user.email || null,role:staff.role,branch:staff.branch,code:null,gc_code:null}})
    }

    const {data:customer,error:customerError} = await service.from('customer_directory').select('id,code,gc_code,name,email,auth_user_id,is_active').eq('auth_user_id',user.id).maybeSingle()
    if (customerError) throw customerError
    if (!customer || customer.is_active !== true) return json(req,{error:'Forbidden'},403)
    return json(req,{profile:{kind:'customer',full_name:customer.name || user.user_metadata?.full_name || '',email:customer.email || user.email || null,role:'customer',branch:null,code:customer.code || null,gc_code:customer.gc_code || null}})
  } catch (error) {
    console.error('account-self-profile error', error)
    return json(req,{error:'Profile could not be loaded.'},500)
  }
})
