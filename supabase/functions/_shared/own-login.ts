// A customer's change of the own login, sent with the customer's own token. So Auth keeps its rules: it confirms a new
// address by mail, refuses a well known password, and signs the other devices out after a new password.
// supabase-js cannot do this here: updateUser() needs a session that the client stored itself. With the token alone it
// answers "Auth session missing!" and asks Auth nothing.
export async function changeOwnLogin(url: string, anonKey: string, authorization: string, change: { email?: string; password?: string }) {
  const response = await fetch(`${url}/auth/v1/user`, {
    method: 'PUT',
    headers: { apikey: anonKey, Authorization: authorization, 'Content-Type': 'application/json' },
    body: JSON.stringify(change),
  })
  const answer = await response.json().catch(() => ({})) as Record<string, unknown>
  if (response.ok) return null
  const message = String(answer.msg ?? answer.message ?? '')
  return {
    status: response.status,
    code: String(answer.error_code ?? answer.code ?? ''),
    message,
    // The password stands in the list of leaked ones, however long it is.
    known: /known to be weak/i.test(message),
  }
}
