/* Globall Cloud — Cloudflare Pages middleware.
 *
 * The site has two surfaces: the Customer Portal (/) and the Staff Console
 * (/staff). This middleware:
 *   1. answers /health and /release.json,
 *   2. redirects retired customer and staff URLs (Pages _redirects is bypassed
 *      for requests served by Pages Functions),
 *   3. sends old /track URLs to the portal's tracking tab (query string kept),
 *   4. serves the Staff Console for every staff alias without changing the URL,
 *   5. applies security headers to every response, including Function responses,
 *   6. sends www.globallcloud.com to the same page on globallcloud.com,
 *   7. lets browsers keep an asset for a year when its ?v= fingerprint matches,
 *   8. serves the public pages in Sorani, Arabic (/ar/) and English (/en/).
 * Keep CONTENT_SECURITY_POLICY identical to the one in _headers (tests check this).
 */
export const CONTENT_SECURITY_POLICY = "default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self'; connect-src 'self' https://ahslifnthiwfkmaswjno.supabase.co wss://ahslifnthiwfkmaswjno.supabase.co https://cloudflareinsights.com; frame-src https://www.openstreetmap.org; worker-src 'self' blob:; media-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests";

// Only the local OCR worker assets and barcode worker entry point can compile
// WebAssembly. Ordinary JS, HTML and other assets keep the page policy.
export const BARCODE_WORKER_PATH = '/gc-barcode-worker-20261218.js';
export const OCR_WORKER_PATH = '/vendor/tesseract-7.0.0/';
export const OCR_WORKER_CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; object-src 'none'; base-uri 'none'";

// Visitors who type www land on the one canonical address, so sign-in,
// browser storage and saved links all use a single origin.
const CANONICAL_ORIGIN = 'https://globallcloud.com';
const ALTERNATE_HOSTS = new Set(['www.globallcloud.com']);

const SECURITY_HEADERS = {
  'content-security-policy': CONTENT_SECURITY_POLICY,
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'permissions-policy': 'camera=(self), geolocation=(self), microphone=(), payment=()',
  'cross-origin-opener-policy': 'same-origin-allow-popups',
  'origin-agent-cluster': '?1',
};

const STAFF_ALIASES = new Set([
  '/staff', '/staff/', '/staff-os', '/staff-os/', '/staff-os.html',
  '/staff-portal', '/staff-portal/', '/staff-portal.html',
  '/staff-os-v5', '/staff-os-v5/', '/staff-os-v5.html',
  '/staff-login', '/staff-login/', '/staff-login.html',
]);

// Mirrors the retired customer-page patterns in _redirects.
const CUSTOMER_REDIRECT_PREFIXES = [
  '/login', '/register', '/dashboard', '/portal', '/customer-portal',
  '/customer-access', '/quote', '/request', '/about', '/services',
  '/contact', '/careers', '/shop', '/payment-checkout', '/growth-voice',
  '/status', '/system-status', '/elite-hub', '/design-library',
];

// Mirrors retired operations aliases in _redirects. Staff UI aliases above
// take precedence and continue to serve the canonical V5 login.
const STAFF_REDIRECT_PREFIXES = [
  '/management', '/accounts-console', '/admin', '/superadmin', '/super-admin',
  '/control-tower', '/control-plane', '/command-center', '/operations',
  '/logistics-os', '/warehouse-os', '/driver-', '/provider-setup',
  '/traffic-analytics',
];

// Old tracking URLs open the portal's tracking tab; ?id= / ?track= are kept.
const TRACK_ALIASES = new Set([
  '/track', '/track/', '/track.html', '/tracking', '/tracking/', '/tracking.html',
  '/tracking-integration', '/tracking-integration.html',
]);

const STAFF_HEADERS = {
  'cache-control': 'private, no-store, max-age=0, must-revalidate',
  'x-robots-tag': 'noindex, nofollow, noarchive',
};

const json = (body) => new Response(JSON.stringify(body), {
  status: 200,
  headers: { 'content-type': 'application/json; charset=UTF-8', 'cache-control': 'no-store' },
});

const NO_STORAGE = {
  'cache-control': 'private, no-store, max-age=0, must-revalidate',
  'cdn-cache-control': 'no-store',
  'cloudflare-cdn-cache-control': 'no-store',
};

export const withSecurityHeaders = (response, extra = {}) => {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) headers.set(name, value);
  for (const [name, value] of Object.entries(extra)) headers.set(name, value);
  // A missing asset during a Pages rollout must not become a cached 404 for
  // the rest of the release. Leave successful static asset caching unchanged.
  if (response.status >= 400) {
    for (const [name, value] of Object.entries(NO_STORAGE)) headers.set(name, value);
  }
  if (!headers.has('x-request-id')) headers.set('x-request-id', crypto.randomUUID());
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
};

// The build names every asset a page loads with ?v=<fingerprint of its content>
// and lists the fingerprints in /asset-versions.json (scripts/asset-versions.mjs).
// An asset may be cached for a year only when the fingerprint in its URL is the
// one this deployment serves. During a rollout a new page can request its
// scripts from an older deployment. Even the normal cache lifetime would
// keep the older bytes at the new URL after the rollout has finished.
export const ASSET_VERSIONS_PATH = '/asset-versions.json';
export const LONG_CACHE = 'public, max-age=31536000, immutable';
let assetVersions = null;
const readAssetVersions = (env, url) => {
  if (!env?.ASSETS?.fetch) return Promise.resolve({});
  if (!assetVersions) {
    assetVersions = (async () => {
      const response = await env.ASSETS.fetch(new URL(ASSET_VERSIONS_PATH, url).href);
      if (!response.ok) throw new Error(`asset versions: HTTP ${response.status}`);
      const versions = await response.json();
      if (!versions || typeof versions !== 'object' || Array.isArray(versions) || !Object.keys(versions).length) {
        throw new Error('Invalid asset version list');
      }
      return versions;
    })().catch(() => {
      assetVersions = null; // read the list again on the next request
      return {};
    });
  }
  return assetVersions;
};
const longCache = async (context, url, response) => {
  if (url.pathname === ASSET_VERSIONS_PATH) return NO_STORAGE;
  const method = context.request.method;
  if ((method !== 'GET' && method !== 'HEAD') || !url.searchParams.has('v')) return {};
  const requested = url.searchParams.getAll('v');
  if (requested.length !== 1 || !/^[0-9a-f]{16}$/.test(requested[0])) return NO_STORAGE;
  if (response.status !== 200 && response.status !== 304) return NO_STORAGE;
  const versions = await readAssetVersions(context.env, url);
  return versions[url.pathname] === requested[0] ? { 'cache-control': LONG_CACHE } : NO_STORAGE;
};

// During a Pages rollout a script can briefly return a gateway error, or a
// critical cargo file can be missing on the first request. Read
// one clean copy from this deployment's static binding. Never repeat a data
// request, follow a redirect, forward a cookie or serve a different version.
const recoverScript = async (context, url, failed) => {
  const cargo = url.pathname === '/gc-staff-cargo-loads-20261211.js' || url.pathname === '/gc-cargo-sections-20261213.js';
  if (!(cargo && failed.status === 404) && ![500,502,503,504].includes(failed.status)) return failed;
  if (context.request.headers.has('range') || !context.env?.ASSETS?.fetch) return failed;
  // Each manual cargo retry carries the next positive counter. Other scripts
  // only use the single automatic retry. Reject extra or duplicate parameters.
  const match = /^\?v=([0-9a-f]{16})(?:&gc_asset_retry=([1-9]\d{0,15}))?$/.exec(url.search);
  if (!match) return failed;
  const [,version,retry = '1'] = match;
  if (!Number.isSafeInteger(Number(retry)) || (!cargo && retry !== '1')) return failed;
  try {
    const versions = await readAssetVersions(context.env, url);
    if (versions[url.pathname] !== version) return failed;
    const asset = await context.env.ASSETS.fetch(new Request(url.origin + url.pathname, {
      redirect: 'manual', headers: { 'accept-encoding': 'identity' },
    }));
    if (asset.status !== 200 || !/^(?:text|application)\/javascript(?:\s*;|$)/i.test(asset.headers.get('content-type') || '') ||
        Number(asset.headers.get('content-length')) > 2097152) return failed;
    const bytes = await asset.arrayBuffer();
    if (bytes.byteLength > 2097152) return failed;
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const hex = [...digest.slice(0,8)].map(v => v.toString(16).padStart(2,'0')).join('');
    if (hex !== version) return failed;
    failed.body?.cancel().catch(() => {});
    return new Response(bytes, { headers: {
      'content-type': 'application/javascript; charset=utf-8', 'x-gc-asset-recovered': '1',
    }});
  } catch {
    return failed;
  }
};

const matchesPrefix = (path, prefixes) => prefixes.some((prefix) => path.startsWith(prefix));

// The public pages, written by scripts/public-pages: Sorani, Arabic under /ar/ and English under /en/.
const PUBLIC_SEO_PATHS = new Set(['', '/ar', '/en'].flatMap((language) => [
  '/services/', '/china-to-erbil/', '/dubai-to-iraq/', '/usa-to-erbil/', '/tracking/', '/pricing/',
].map((page) => language + page)));

const permanentRedirect = (url, pathname, hash = '') => {
  const destination = new URL(pathname, url);
  destination.search = url.search;
  destination.hash = hash;
  return withSecurityHeaders(new Response(null, {
    status: 301,
    headers: {
      location: destination.pathname + destination.search + destination.hash,
      'cache-control': 'public, max-age=3600',
    },
  }));

};

export async function onRequest(context) {
  const url = new URL(context.request.url);
  const path = url.pathname;

  if (ALTERNATE_HOSTS.has(url.hostname)) {
    // Set the path on a URL that already has the host, so a path such as
    // //other.example stays a path and never becomes another site.
    const destination = new URL(CANONICAL_ORIGIN);
    destination.pathname = path;
    destination.search = url.search;
    return withSecurityHeaders(new Response(null, {
      status: 301,
      headers: { location: destination.href, 'cache-control': 'public, max-age=3600' },
    }));
  }

  // Keep /health independent of route handlers. /api/health also checks that
  // Pages routed the request into its Functions bundle.
  if (path === '/api/health') return withSecurityHeaders(await context.next());
  if (path === '/health') {
    return withSecurityHeaders(json({ ok: true, service: 'globall-cloud', edge: 'ok', timestamp: new Date().toISOString() }));
  }
  if (path === '/release.json') {
    return withSecurityHeaders(json({
      service: 'globall-cloud',
      branch: context.env?.CF_PAGES_BRANCH || null,
      commit: context.env?.CF_PAGES_COMMIT_SHA || null,
      generated_at: new Date().toISOString(),
    }));
  }

  if (PUBLIC_SEO_PATHS.has(path)) {
    return withSecurityHeaders(await context.next());
  }

  if (TRACK_ALIASES.has(path) || path.startsWith('/tracking-integration')) {
    const destination = new URL('/', url);
    destination.search = url.search;
    destination.hash = 'track';
    return withSecurityHeaders(new Response(null, {
      status: 301,
      headers: { location: destination.pathname + destination.search + destination.hash, 'cache-control': 'public, max-age=3600' },
    }));
  }

  if (matchesPrefix(path, STAFF_REDIRECT_PREFIXES)) {
    return permanentRedirect(url, '/staff');
  }

  if (matchesPrefix(path, ['/login'])) {
    return permanentRedirect(url, '/', 'auth');
  }

  // The one public page that shares its name with a retired-page prefix.
  if (path === '/services') {
    return permanentRedirect(url, '/services/');
  }

  // A language on its own opens its overview.
  if (/^\/(?:ar|en)\/?$/.test(path)) {
    return permanentRedirect(url, path.slice(0, 3) + '/services/');
  }

  if (matchesPrefix(path, CUSTOMER_REDIRECT_PREFIXES)) {
    return permanentRedirect(url, '/');
  }

  if (STAFF_ALIASES.has(path)) {
    // Serve the extensionless asset: Pages would redirect a direct .html request.
    const destination = new URL('/staff-os-v5', url);
    destination.search = url.search;
    destination.searchParams.delete('staff_login');
    const response = await context.next(new Request(destination.toString(), context.request));
    return withSecurityHeaders(response, STAFF_HEADERS);
  }

  if (path.startsWith(OCR_WORKER_PATH) || path === BARCODE_WORKER_PATH) {
    const response = await context.next();
    // Our OCR bootstrap lives next to Tesseract for importScripts().
    // Override /vendor/*'s immutable default for stale or missing versions
    // of our own worker. Leave the version-pinned library assets untouched.
    const bootstrap = path.startsWith(OCR_WORKER_PATH + 'gc-');
    return withSecurityHeaders(response, {
      ...(bootstrap ? { 'cache-control': 'public, max-age=0, must-revalidate' } : {}),
      ...await longCache(context, url, response),
      'content-security-policy': OCR_WORKER_CSP,
    });
  }

  if (new URL(context.request.url).pathname === '/app/alerts/worker.js') {
    return withSecurityHeaders(await context.next(), {
      'cache-control': 'private, no-store, max-age=0',
      'service-worker-allowed': '/app/alerts/',
      'content-security-policy': "default-src 'none'; script-src 'self'; connect-src 'none'; object-src 'none'"
    });
  }
  if (context.request.method === 'GET' && /^\/(?:(?:app|bundles)\/)?[\w.-]+\.js$/.test(path)) {
    const initial = await context.next();
    const script = initial.status >= 500 || initial.status === 404 ? await recoverScript(context, url, initial) : initial;
    return withSecurityHeaders(script, await longCache(context, url, script));
  }
  const response = await context.next();
  return withSecurityHeaders(response, await longCache(context, url, response));
}
