// Each caller supplies auth.getUser() with the Authorization header on this
// same Request. Only after Auth validates the token may we inspect its claims.
// Factor status comes from the current Auth response, never user metadata or
// the client-side session cache. This also blocks pre-enrollment AAL1 tokens.
type AuthResult = {
  data: { user: { id: string; is_anonymous?: boolean; factors?: {status:string}[] } | null }
  error: unknown
}
const denied = (code: 'unauthorized' | 'mfa_required') => ({
  data: {user: null},
  error: {code, message: 'Unauthorized', status: code === 'mfa_required' ? 403 : 401},
})

export async function assuredUser<T extends AuthResult>(request: Request, lookup: PromiseLike<T>) {
  const result = await lookup
  const user = result?.data?.user
  if (result?.error || !user?.id || user.is_anonymous) return denied('unauthorized')
  if (user.factors != null && !Array.isArray(user.factors)) return denied('unauthorized')
  if (!user.factors?.some(f => f.status === 'verified')) return result
  const match = /^Bearer [\w-]+\.([\w-]+)\.[\w-]+$/i.exec(request.headers.get('authorization') || '')
  if (match) {
    try {
      const part = match[1].replace(/-/g, '+').replace(/_/g, '/')
      const claims = JSON.parse(atob(part))
      if (claims.aal === 'aal2' && claims.sub === user.id && claims.is_anonymous !== true) return result
    } catch { /* An unrecognized factor proof is insufficient. */ }
  }
  return denied('mfa_required')
}
