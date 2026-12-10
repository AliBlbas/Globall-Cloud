/*
 * Globall Cloud — retired endpoint.
 *
 * staff-v5-data was a read-only subset of staff-command-v5 (pricing, finance,
 * warehouse receipts) and returned the finance ledger to every staff role,
 * including warehouse and delivery. Use staff-command-v5, which gates finance
 * to finance roles, instead. This stub is kept so stale callers receive a clear
 * 410 response; it can be removed from the Supabase dashboard at any time.
 */
const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }

Deno.serve((req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  return new Response(JSON.stringify({ error: 'This endpoint has been retired. Use staff-command-v5.', code: 'endpoint_retired' }), { status: 410, headers })
})
