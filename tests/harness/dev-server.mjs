// Local preview server for the Cloudflare Pages build.
// Serves ./public through the real Pages middleware (public/functions/_middleware.js)
// so routing, rewrites and security headers behave as they do in production.
// Usage: npm run build && node tests/harness/dev-server.mjs [port]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(process.cwd(), 'public');
const port = Number(process.argv[2] || process.env.PORT || 8788);
const middlewarePath = path.join(root, 'functions', '_middleware.js');
// Node treats .js as CommonJS here; load the ES module source through a data URL.
const middlewareSource = fs.readFileSync(middlewarePath, 'utf8');
const { onRequest } = await import('data:text/javascript;base64,' + Buffer.from(middlewareSource).toString('base64'));

// Route Functions (functions/api/*.js) run after the middleware calls next(), as on Pages.
const apiRoutes = new Map();
const apiDir = path.join(root, 'functions', 'api');
for (const name of fs.existsSync(apiDir) ? fs.readdirSync(apiDir) : []) {
  if (!name.endsWith('.js')) continue;
  const source = fs.readFileSync(path.join(apiDir, name), 'utf8');
  apiRoutes.set(`/api/${name.slice(0, -3)}`, await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64')));
}
const nextHandler = (fallback) => async (incoming) => {
  const request = incoming || fallback;
  const handlerModule = apiRoutes.get(new URL(request.url).pathname);
  const handler = handlerModule && ((request.method === 'GET' && handlerModule.onRequestGet) || handlerModule.onRequest);
  if (handler) return handler({ request, env, next: () => serveAsset(request) });
  return serveAsset(request);
};
// Pages binds the deployment's static files as env.ASSETS; the middleware reads
// asset-versions.json through it to decide which assets may be cached for a year.
const env = { ASSETS: { fetch: async (input) => serveAsset(new Request(input instanceof Request ? input.url : String(input))) } };

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon',
  '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json',
};

const redirects = fs.existsSync(path.join(root, '_redirects'))
  ? fs.readFileSync(path.join(root, '_redirects'), 'utf8').split('\n')
    .map((line) => line.trim()).filter((line) => line && !line.startsWith('#'))
    .map((line) => line.split(/\s+/)).filter((parts) => parts.length >= 2)
  : [];

const matchRedirect = (pathname) => {
  for (const [from, to, status = '302'] of redirects) {
    if (from.endsWith('*') ? pathname.startsWith(from.slice(0, -1)) : pathname === from) return { to, status: Number(status) };
  }
  return null;
};

// Cloudflare Pages asset resolution: exact file, clean URL (.html), directory index, then SPA fallback.
const resolveAsset = (pathname) => {
  const clean = decodeURIComponent(pathname).replace(/\/+$/, '') || '/';
  const candidates = clean === '/' ? ['index.html'] : [clean.slice(1), `${clean.slice(1)}.html`, `${clean.slice(1)}/index.html`];
  for (const rel of candidates) {
    const file = path.join(root, rel);
    if (!file.startsWith(root)) continue;
    if (fs.existsSync(file) && fs.statSync(file).isFile()) return file;
  }
  return null;
};

const serveAsset = (request) => {
  const url = new URL(request.url);
  const file = resolveAsset(url.pathname);
  if (!file) {
    // Cloudflare Pages serves 404.html with status 404 when it exists (no SPA fallback).
    const notFound = path.join(root, '404.html');
    if (fs.existsSync(notFound)) return new Response(fs.readFileSync(notFound), { status: 404, headers: { 'content-type': TYPES['.html'] } });
    return new Response(fs.readFileSync(path.join(root, 'index.html')), { status: 200, headers: { 'content-type': TYPES['.html'] } });
  }
  return new Response(fs.readFileSync(file), { status: 200, headers: { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' } });
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://localhost:${port}`);
    const redirect = matchRedirect(url.pathname);
    let response;
    if (redirect && redirect.status === 200) {
      const target = new URL(redirect.to, url);
      response = await onRequest({ request: new Request(target, { headers: req.headers }), next: nextHandler(new Request(target)), env });
    } else if (redirect) {
      response = new Response(null, { status: redirect.status, headers: { location: redirect.to } });
    } else {
      const request = new Request(url, { method: req.method, headers: req.headers });
      response = await onRequest({ request, next: nextHandler(request), env });
    }
    const headers = {};
    response.headers.forEach((value, key) => { headers[key] = value; });
    res.writeHead(response.status, headers);
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    res.writeHead(500, { 'content-type': 'text/plain' });
    res.end(String(error?.stack || error));
  }
});

server.listen(port, () => console.log(`preview: http://localhost:${port}`));
