/*
 * Globall Cloud — retired endpoint.
 *
 * rapid-responder was the unmodified Supabase "hello world" template. It has no
 * callers and no business logic. This stub is kept (instead of deleting the
 * function) so stale callers receive a clear 410 response. It can be removed
 * from the Supabase dashboard at any time.
 */
const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }

Deno.serve((req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  return new Response(JSON.stringify({ error: 'This endpoint has been retired.', code: 'endpoint_retired' }), { status: 410, headers })
})
