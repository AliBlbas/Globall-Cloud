// Public liveness only. Dependency checks belong to /api/ready and detailed
// diagnostics require the authenticated system-health function.
export function onRequest({ request }) {
  const started = performance.now();
  const requestId = crypto.randomUUID();
  const headers = {
    'cache-control': 'no-store, max-age=0, must-revalidate',
    'x-request-id': requestId,
    'x-content-type-options': 'nosniff',
    'allow': 'GET, HEAD, OPTIONS',
  };
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, { status: 405, headers });
  }
  const body = {
    ok: true,
    service: 'globall-cloud',
    edge: 'ok',
    request_id: requestId,
    timestamp: new Date().toISOString(),
    latency_ms: Math.round(performance.now() - started),
  };
  return new Response(request.method === 'HEAD' ? null : JSON.stringify(body), {
    headers: { ...headers, 'content-type': 'application/json; charset=UTF-8' },
  });
}
