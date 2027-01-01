#!/usr/bin/env node
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join, relative } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const vendorIntegrity = name => 'sha384-' + createHash('sha384').update(readFileSync(join(ROOT, 'vendor', name))).digest('base64')
let failures = 0
const fail = (message) => { console.error(`  ✗ ${message}`); failures += 1 }
const ok = (message) => console.log(`  ✓ ${message}`)
const read = (path) => readFileSync(join(ROOT, path), 'utf8')
const exists = (path) => existsSync(join(ROOT, path))

function walk(dir, out = []) {
  if (!existsSync(dir)) return out
  for (const entry of readdirSync(dir)) {
    if (entry === '.git' || entry === 'node_modules' || entry === '.wrangler' || entry === '.pages-dist') continue
    const absolute = join(dir, entry)
    let stat
    try { stat = statSync(absolute) } catch { continue }
    if (stat.isDirectory()) walk(absolute, out)
    else out.push(absolute)
  }
  return out
}

console.log('Production contract validation')

const config = read('supabase/config.toml')
if (/^project_id\s*=\s*"ahslifnthiwfkmaswjno"$/m.test(config)) ok('Supabase production project is pinned')
else fail('Supabase project_id is not pinned to production')
// Legacy caching service workers are retired. Each old worker URL serves a kill switch that clears
// caches and unregisters, so returning visitors never stay on a cached interface.
for (const worker of ['sw.js', 'sw-v98.js', 'staff-sw.js']) {
  const source = read(worker)
  if (source.includes('self.skipWaiting()') && source.includes('caches.delete(key)') && source.includes('self.registration.unregister()') && !source.includes("addEventListener('fetch'")) ok(`${worker} is a kill switch that clears caches and unregisters itself`)
  else fail(`${worker} must stay a kill switch (skip waiting, delete caches, unregister, no fetch handler)`)
}
{
  const registering = walk(ROOT).filter((file) => /\.(?:js|html)$/.test(file) && !/\/(?:node_modules|public|Build|tests|scripts|supabase)\//.test(file)).filter((file) => readFileSync(file, 'utf8').includes('serviceWorker.register'))
  const worker=read('app/alerts/worker.js'),enrol=read('app/device-alerts.js')
  const valid=registering.length===1 && relative(ROOT,registering[0])==='app/device-alerts.js'
    && enrol.includes("const scope='/app/alerts/'") && enrol.includes("serviceWorker.register('/app/alerts/worker.js?lang='+lang,{scope,updateViaCache:'none'})")
    && enrol.match(/serviceWorker\.register\s*\(/g)?.length===1 && enrol.includes('userVisibleOnly:true')
    // The browser's question comes first, inside the customer's own tap: on the settings card or on the home offer.
    && enrol.match(/await subscribe\(/g)?.length===1 && enrol.match(/\benable\(link\)/g)?.length===2
    && enrol.includes("if(button.dataset.alertsOn!==undefined)void run(()=>enable(link),'done')") && enrol.includes('if(!button||busy)return;')
    && enrol.indexOf("if(await Notification.requestPermission()!=='granted')throw")>0
    && enrol.indexOf("if(await Notification.requestPermission()!=='granted')throw")<enrol.indexOf('await subscribe(settings.publicKey,lang)')
    && worker.includes("addEventListener('push'") && worker.includes("addEventListener('notificationclick'")
    && worker.includes("new URL('/#notifications',self.location.origin)") && !/fetch|caches|importScripts|clients\.claim|event\.data/.test(worker)
  valid ? ok('Only an opt-in, notification-only worker outside app page scopes may register') : fail('Unexpected service worker registration, cache or network handler')
}

const required = [
  'app/index.html','app/manifest.json','app/mobile.js','app/mobile.css',
  'app/privacy/index.html','app/delete/index.html','app/help.js','app/help.css',
  'index.html','404.html','app/portal.js','app/parcel-gallery.js', 'app/account-navigation.js','app/portal.css','app/portal-polish-20261216.css','staff-os-v5.html','_headers','_redirects','robots.txt','scripts/public-pages/facts.mjs','scripts/public-pages/text.mjs','scripts/public-pages/render.mjs','app/public-pages.css','app/public-pages.js','manifest.json','staff-manifest.json','og-image.jpg',
  'functions/_middleware.js','functions/api/health.js','functions/api/ready.js','sw.js','sw-v98.js','staff-sw.js','scripts/cloudflare-build.mjs',
  'gc-media-20261214.js','vendor/README.md','vendor/supabase-2.120.0.js','vendor/qrcode-1.5.1.js','vendor/JsBarcode-3.11.6.all.min.js','vendor/xlsx-0.20.3.full.min.js','vendor/zxing-browser-0.2.1.min.js','vendor/fonts/vazirmatn.css','vendor/fonts/vazirmatn-variable-33.0.3.woff2','vendor/fonts/Vazirmatn-OFL.txt',
  'staff-os-entry-loader-20261124.js','staff-os-boot-watchdog-20261124.js','gc-staff-branch-cash-20261211.js','staff-os-v5.css','staff-os-v5-20261017.js','staff-os-v5-enhancement-loader-20261017.js','staff-os-data-health-panel.js',
  'gc-staff-command-deck-20261023.css','gc-staff-customer-bridge-20261019.js','gc-staff-mobile-finance-fix-20261120.css','gc-staff-mobile-dock-20261016.js','gc-staff-mobile-dock-20261016.css',
  'gc-staff-invoice-system-20261116.js','gc-staff-tracking-intake.js','gc-staff-console-polish-20261216.css','gc-staff-excel-review.js','gc-staff-carton-tools-20261017.js','gc-staff-command-system-20261017.css','gc-accessibility-mobile-20261021.css','gc-realtime-notifications-20261003.js',
  'supabase/config.toml','package.json','supabase/functions/_shared/service-key.ts','supabase/functions/logistics-control-plane/index.ts',
  'supabase/functions/notification-dispatch/index.ts','supabase/functions/warehouse-receiving/index.ts','supabase/functions/warehouse-notify/index.ts',
  'supabase/functions/staff-ops-hub/index.ts','supabase/functions/staff-analytics/index.ts','supabase/functions/invoice-ai/index.ts',
  'supabase/functions/customer-debt-assistant/index.ts','supabase/functions/fx-refresh/index.ts','supabase/functions/public-config/index.ts',
  'supabase/functions/public-message/index.ts','supabase/functions/public-quote/index.ts','supabase/functions/public-pricing/index.ts',
  'supabase/functions/public-track/index.ts','supabase/functions/public-health/index.ts','supabase/functions/customer-self/index.ts','supabase/functions/customer-gc-login/index.ts','supabase/functions/customer-gc-register/index.ts','supabase/functions/payment-webhook/index.ts',
  'supabase/functions/payment-checkout/index.ts','supabase/functions/document-access/index.ts','supabase/functions/account-self-password/index.ts',
  'supabase/functions/_shared/payment-providers.ts','tests/validate.mjs','tests/e2e/run.mjs'
]
const missing = required.filter((path) => !exists(path))
if (missing.length) missing.forEach((path) => fail(`missing critical production file: ${path}`))
else ok(`${required.length} critical production files are present`)

const extensions = new Set(['.js','.mjs','.ts','.tsx','.html','.css','.json','.toml','.yml','.yaml'])
const files = walk(ROOT).filter((file) => extensions.has(file.slice(file.lastIndexOf('.'))))
const staleProjectRef = ['swptm', 'hhwhdtyrrfzetam'].join('')
let staleHits = 0
let secretHits = 0
const secretPatterns = [
  /SUPABASE_SERVICE_ROLE_KEY\s*[:=]\s*["'](?:eyJ|sb_secret_)[A-Za-z0-9._-]{10,}/i,
  /service[_-]?role[_-]?key\s*[:=]\s*["'](?:eyJ|sb_secret_)[A-Za-z0-9._-]{10,}/i,
  /CLOUDFLARE_API_TOKEN\s*[:=]\s*["'][A-Za-z0-9._-]{20,}/i,
]
for (const file of files) {
  const source = readFileSync(file, 'utf8')
  if (source.includes(staleProjectRef)) { staleHits += 1; fail(`stale Supabase project reference in ${relative(ROOT, file)}`) }
  if (secretPatterns.some((pattern) => pattern.test(source))) { secretHits += 1; fail(`secret-like credential literal detected in ${relative(ROOT, file)}`) }
}
if (!staleHits) ok('No stale Supabase project reference detected')
if (!secretHits) ok('No secret-like service credential detected in source')
console.log('Edge routing, headers and CSP')
const headers = read('_headers')
const redirects = read('_redirects')
const productionMiddleware = read('functions/_middleware.js')
const headerCsp = headers.match(/Content-Security-Policy:\s*(.+)/)?.[1]?.trim() || ''
const middlewareCsp = productionMiddleware.match(/export const CONTENT_SECURITY_POLICY = "([^"]+)"/)?.[1] || ''
const cspDirective = (name) => (headerCsp.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name} `)) || '')
const routingChecks = [
  ['_headers and the middleware enforce one identical CSP', Boolean(headerCsp) && headerCsp === middlewareCsp],
  ['scripts load only from this origin (plus the Cloudflare analytics beacon); no inline script, eval or CDN', cspDirective('script-src') === "script-src 'self' https://static.cloudflareinsights.com"],
  ['fonts and styles are same-origin; no Google Fonts or CDN stylesheets', cspDirective('font-src') === "font-src 'self'" && cspDirective('style-src') === "style-src 'self' 'unsafe-inline'"],
  ['connect-src is pinned to the production Supabase project (HTTPS and Realtime)', cspDirective('connect-src').includes('https://ahslifnthiwfkmaswjno.supabase.co') && cspDirective('connect-src').includes('wss://ahslifnthiwfkmaswjno.supabase.co') && !/\*\.supabase\.co/.test(headerCsp)],
  ['frames: only the OpenStreetMap embed may be framed; the site itself cannot be framed', cspDirective('frame-src') === 'frame-src https://www.openstreetmap.org' && headerCsp.includes("frame-ancestors 'none'") && headers.includes('X-Frame-Options: DENY')],
  ['object, base and form targets are locked down', headerCsp.includes("object-src 'none'") && headerCsp.includes("base-uri 'self'") && headerCsp.includes("form-action 'self'")],
  ['HSTS, nosniff and referrer policy are set', headers.includes('Strict-Transport-Security: max-age=31536000') && headers.includes('X-Content-Type-Options: nosniff') && headers.includes('Referrer-Policy: strict-origin-when-cross-origin')],
  ['Staff Console HTML is noindex and never cached', headers.includes('/staff-os-v5.html\n  X-Robots-Tag: noindex, nofollow, noarchive\n  Cache-Control: private, no-store, max-age=0, must-revalidate') && productionMiddleware.includes("'x-robots-tag': 'noindex, nofollow, noarchive'") && productionMiddleware.includes("'cache-control': 'private, no-store, max-age=0, must-revalidate'")],
  ['portal HTML and retired service workers are never cached; vendored files are immutable', headers.includes('/index.html\n  Cache-Control: no-store') && headers.includes('/sw.js\n  Cache-Control: no-store') && headers.includes('/vendor/*\n  Cache-Control: public, max-age=31536000, immutable')],
  ['middleware applies security headers to every response, including Function responses', productionMiddleware.includes('const response = await context.next();\n  return withSecurityHeaders(response, await longCache(context, url, response));') && productionMiddleware.includes("'content-security-policy': CONTENT_SECURITY_POLICY")],
  ['middleware never rewrites HTML or proxies a CDN', !/HTMLRewriter|\.replace\(\/<\\\/head>|cdn\.jsdelivr|unpkg\.com|addHeadAsset|addBodyAsset/.test(productionMiddleware)],
  ['every Staff alias serves the single canonical V5 console without a redirect', ['/staff', '/staff/', '/staff-os', '/staff-os.html', '/staff-portal', '/staff-portal.html', '/staff-os-v5', '/staff-os-v5.html', '/staff-login', '/staff-login.html'].every((alias) => productionMiddleware.includes(`'${alias}'`)) && productionMiddleware.includes("new URL('/staff-os-v5', url)") && productionMiddleware.includes("destination.searchParams.delete('staff_login')") && redirects.includes('/staff /staff-os-v5 200') && !redirects.includes('/staff-os-v5 /staff-os-v5.html 200')],
  ['old /track links open the portal tracking tab and keep their query string', ['/track', '/tracking', '/track.html', '/tracking.html'].every((alias) => productionMiddleware.includes(`'${alias}'`)) && productionMiddleware.includes('destination.search = url.search') && productionMiddleware.includes("destination.hash = 'track'") && !/^\/track/m.test(redirects)],
  ['health and release endpoints are answered at the edge', productionMiddleware.includes("path === '/health'") && productionMiddleware.includes("path === '/api/health') return withSecurityHeaders(await context.next())") && productionMiddleware.includes("path === '/release.json'")],
  ['retired customer pages redirect to the portal and retired operations pages to the Staff Console', ['/login* /#auth 301', '/register* / 301', '/customer-portal* / 301', '/customer-access* / 301', '/payment-checkout* / 301', '/dashboard* / 301', '/status* / 301', '/shop* / 301'].every((rule) => redirects.includes(rule) && productionMiddleware.includes("return permanentRedirect(url, '/', 'auth')")) && ['/management* /staff 301', '/accounts-console* /staff 301', '/control-plane* /staff 301', '/control-tower* /staff 301', '/warehouse-os* /staff 301', '/driver-* /staff 301', '/traffic-analytics* /staff 301'].every((rule) => redirects.includes(rule))],
  ['robots.txt keeps the Staff Console out of search results', read('robots.txt').includes('Disallow: /staff') && read('robots.txt').includes('Sitemap: https://globallcloud.com/sitemap.xml')],
  ['the build publishes an allowlist, never package files, and fails on a missing local reference', read('scripts/cloudflare-build.mjs').includes('const ROOT_FILES = [') && read('scripts/cloudflare-build.mjs').includes('package(?:-lock)?\\.json$') && read('scripts/cloudflare-build.mjs').includes('which is not published')],
]
for (const [label, passed] of routingChecks) passed ? ok(label) : fail(label)
const ready = read('functions/api/ready.js')
if (!ready.includes('/functions/v1/public-health')) fail('ready endpoint points at the wrong Supabase health function')
else ok('Readiness endpoint probes the production public-health function')

console.log('Customer Portal')
const portalHtml = read('index.html')
const portal = read('app/portal.js')
const portalCss = read('app/portal.css')
const portalPolish = read('app/portal-polish-20261216.css')
const executableInlineScript = /<script(?![^>]*\bsrc\s*=)[^>]*>[\s\S]*?<\/script>/i
const portalScripts = [...portalHtml.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map((match) => match[1])
const portalChecks = [
  ['portal pins the language runtime, messages, SDK, account navigation and controller with no inline script', portalScripts.length === 6 && portalScripts[0] === '/app/site-locale.js?v=20261218-fin-settings-2' && portalScripts[1] === '/app/messages-portal.js?v=20261221-load-1' && portalScripts[2] === '/app/locale-recovery.js?v=20261218-fin-settings-2' && portalScripts[3] === '/vendor/supabase-2.120.0.js' && portalScripts[4] === '/app/account-navigation.js?v=20270101-app-1' && portalScripts[5] === '/app/portal.js?v=20270101-app-1' && portal.includes('loadMediaHelper') && portal.includes("/gc-media-20261214.js?v=1") && !executableInlineScript.test(portalHtml)],
  ['portal HTML has no inline event handlers', !/\son(?:click|change|submit|input|load|error|keydown|keyup|focus|blur)\s*=/i.test(portalHtml)],
  ['portal styles and fonts are same-origin', !/https?:\/\/(?!globallcloud\.com|wa\.me|www\.w3\.org)/.test(portalHtml.replace(/<meta[^>]+>/g, '').replace(/<a\b[^>]*>/g, '').replace(/<link\b[^>]+rel="(?:preconnect|dns-prefetch)"[^>]*>/g, '')) && /url\(["']\/vendor\/fonts\/vazirmatn-variable-33\.0\.3\.woff2["']\)/.test(portalCss)],
  ['the portal has six pages, one page for a load and one for the warehouse addresses, with styles of their own and the polish layer', ['overview', 'shipments', 'load', 'address', 'requests', 'finance', 'messages', 'notifications', 'settings'].every((view) => portalHtml.includes(`<section class="view" data-view="${view}"`)) && (portalHtml.match(/<section class="view"/g) || []).length === 9 && portalHtml.includes('/app/portal-polish-20261216.css?v=1') && ['requests', 'finance', 'messages', 'notifications', 'settings'].every((view) => portalPolish.includes(`[data-view="${view}"]`)) && ['.load-card', '.load-steps', '.where-tiles', '.load-page', '.id-card', '.money-card', '.copy-row'].every((part) => portalCss.includes(part))],
  ['portal creates exactly one Supabase client, pinned to production, with PKCE', (portal.match(/createClient\(/g) || []).length === 1 && portal.includes("'https://ahslifnthiwfkmaswjno.supabase.co'") && portal.includes("flowType: 'pkce'")],
  ['GC-code sign-in uses customer-gc-login and stores the returned session; email sign-in uses Supabase Auth', portal.includes("fnUrl('customer-gc-login')") && portal.includes('sb.auth.setSession') && portal.includes('signInWithPassword')],
  ['the sign-in identifier accepts GC codes (plain text input, not type=email)', /id="loginId"[^>]*type="text"|type="text"[^>]*id="loginId"/.test(portalHtml)],
  ['every portal form has exactly one submit handler', ['loginForm', 'trackForm', 'requestForm', 'chatForm', 'profileForm', 'passwordForm', 'prefsForm'].every((id) => (portal.match(new RegExp(`byId\\('${id}'\\)\\.addEventListener\\('submit'`, 'g')) || []).length === 1)],
  ['public registration stays retired in the portal', !portal.includes('customer-gc-register') && !portal.includes('claim_account') && !portal.includes('signUp(')],
  ['guest tracking calls public-track and explains login_required for GC codes', portal.includes("callFn('public-track'") && portal.includes('login_required')],
  ['account data comes from the JWT-protected customer-self endpoint', portal.includes("callFn('customer-self'") && /^\[functions\.customer-self\]\s*verify_jwt\s*=\s*true$/m.test(config)],
  ['customer portal never displays zero finance balances when account access is blocked', portal.includes('accountBlocked: false') && portal.includes("state.accountBlocked = true") && portal.includes("byId('finBilled').textContent = '—'") && portal.includes("byId('finDue').textContent = '—'") && portal.includes("زانیاریی دارایی بەردەست نییە")],
  ['customer portal restores finance only after customer-self succeeds for the current session',
    /const readAccount = async \(workspace, read\) => \{\s*const incoming = await withDeadline\(workspace,read,15000,signal=>customerApi\(null,\{\},signal\)\);/.test(portal) &&
    portal.includes("['shipments','cargo_lines','invoices','payments','notifications'].every(key=>Array.isArray(incoming[key]))") &&
    portal.includes('const current = () => currentWorkspace(workspace) && workspace.read === read;') &&
    /const incoming = await readAccount\(workspace,read\);\s*if \(!current\(\) \|\| read\.signal\.aborted\) return false;\s*workspace\.retries = 0;\s*workspace\.stale = false;\s*state\.data = incoming;\s*state\.accountBlocked = false;\s*showAccountAlert\(''\);\s*renderAll\(\);/.test(portal)],
  ['customer portal distinguishes unavailable totals from zero in the actual invoice currencies', portal.includes("const formatBuckets = (buckets, hasRecords = Object.keys(buckets).length > 0)") && portal.includes("if (!hasRecords) return '—'") && portal.includes("currencies.map(currency => money(0, currency))") && portal.includes("renderAmount('finBilled', billed)") && portal.includes("renderAmount('finPaid', paid)") && portal.includes("renderAmount('finDue', due)") && portal.includes("formatBuckets(totals)") && portal.includes("if (!isBillable(row)) continue")],
  ['online checkout requires eligible IQD invoices and checks the session against the actual order', portal.includes("String(item.currency).toUpperCase() === 'IQD'") && portal.includes("session.invoice_id !== pay.invoiceId") && portal.includes("Number(session.amount) !== pay.amount") && portal.includes('!payableOnline(pay.invoice)')],
  ['customer finance follows Settings without a second language switcher',
    !/data-fin-lang|id="finLanguages"/.test(portalHtml + portal) &&
    portalHtml.includes('id="profLang"') && portal.includes('useProfile(data().profile?.preferred_language, legacyFinanceLanguage)') &&
    portal.includes("window.addEventListener('gc:languagechange', refreshSiteLanguage)") &&
    portal.includes('data-fin-detail') && portalHtml.includes('id="finFilter"')],

  ['realtime is scoped to the signed-in customer and removed on sign-out', portal.includes('filter: `customer_user_id=eq.${userId}`') && portal.includes('sb.removeChannel') && portal.includes("event === 'SIGNED_OUT'")],
  ['untrusted text is escaped and only https links are rendered', portal.includes("const esc = (value) =>") && portal.includes('const safeUrl = (value) =>') && portal.includes('/^https:\\/\\//i')],
  ['sea requests require CBM and air/land requests require weight before submission', portal.includes("mode !== 'sea' && volume === null") && portal.includes("mode === 'sea' ? volume > 0 : volume >= 0") && portal.includes("mode === 'sea' && weight === null") && portal.includes("Number.isFinite(weight) && weight > 0 && weight <= 50000")],
  ['cargo photos and MSDS files upload privately under the user folder and are cleaned up only on definite rejection', portal.includes("sb.storage.from('customer-request-photos').upload(") && portal.includes('customer-msds-documents') && portal.includes('cargo_image_path: attempt.imagePath') && portal.includes('msds_document_path: attempt.msdsPath') && portal.includes('const rejected = !replay') && portal.includes('if (!submitted || rejected)') && portal.includes('.remove([path])')],
  ['warehouse receipts show cartons, time and signed photos', portal.includes('receipt.cartons') && portal.includes('photo_taken_at')],
  ['notifications keep the detailed body line breaks and show the linked receipt photos', portal.includes('Array.isArray(item.receipt_photos) ? item.receipt_photos : []') && portal.includes(".replace(/\\\\n/g, '\\n')") && portalCss.includes('.row-item .body { white-space: pre-line;')],
  ['documents open through the JWT-protected document-access endpoint', portal.includes("callFn('document-access'") && /^\[functions\.document-access\][\s\S]*?verify_jwt\s*=\s*true/m.test(config)],
  ['online payment uses payment-checkout with an idempotency key', portal.includes("callFn('payment-checkout'") && portal.includes("'x-idempotency-key'")],
  ['password change re-authenticates first and enforces 12 characters', portal.includes("callFn('account-self-password'") && /length\s*<\s*12/.test(portal)],
  ['old portal hashes (#shipmentsSection, #newRequest, #payments, #support) still open the right view', portal.includes("shipmentsSection: 'shipments'") && portal.includes("newRequest: 'requests'") && portal.includes("payments: 'finance'") && portal.includes("support: 'messages'")],
  ['WhatsApp support uses the approved number', portalHtml.includes('https://wa.me/9647507577137')],
  ['portal is responsive, supports dark mode and respects reduced motion', portalCss.includes(':root[data-theme="dark"]') && portalCss.includes('@media (max-width: 760px)') && portalCss.includes('prefers-reduced-motion')],
]
for (const [label, passed] of portalChecks) passed ? ok(label) : fail(label)

const publicTrack = read('supabase/functions/public-track/index.ts')
if (!publicTrack.includes("code: 'login_required'") || !publicTrack.includes('customerAccountFor') || !publicTrack.includes('isActiveStaff') || !/^\[functions\.public-track\][\s\S]*?verify_jwt\s*=\s*false/m.test(config)) fail('public-track must require the signed-in owner or staff for GC-code lookups while tracking IDs stay public')
else ok('public-track: GC-code lookups need the signed-in owner or staff; guests track by tracking ID only')

console.log('Staff Console')
const staff = read('staff-os-v5.html')
const branchCashModule = read('gc-staff-branch-cash-20261211.js')
const branchCashAuditMigration = read('supabase/migrations/20261211021500_cash_ledger_audit_and_fx_integrity.sql')
const staffEntryLoader = read('staff-os-entry-loader-20261124.js')
const staffBootWatchdog = read('staff-os-boot-watchdog-20261124.js')
const staffLoader = read('staff-os-v5-enhancement-loader-20261017.js')
const authGatedStaffScripts = [
  '/gc-staff-navigation-groups-20261019.js?v=20261228-desk-1',
  '/gc-staff-excel-review.js?v=20261218-locale-1',
  '/gc-staff-traffic-intelligence.js?v=20261217-finance-view-1',
  '/gc-staff-customer-bridge-20261019.js?v=20261218-locale-1',
  '/gc-staff-land-manifest-20261018.js?v=20261218-locale-1',
  '/staff-ai-workspace-20260915.js?v=20261218-locale-1',
  '/staff-console-hardening-20260916.js?v=20261218-locale-1',
  '/gc-staff-final-20260922.js?v=20261214-clarity-1',
  '/gc-staff-admin-warehouse-finance-20260929.js?v=20261218-locale-1',
  '/gc-realtime-notifications-20261003.js?v=7',
  '/gc-staff-preferences-20261003.js?v=20261218-locale-1',
  '/staff-os-final-visibility-guard.js?v=20261004-1',
  '/gc-staff-carton-tools-20261017.js?v=20261218-locale-1',
  '/gc-staff-invoice-system-20261116.js?v=20261217-trilingual-1',
  '/gc-staff-tracking-intake.js?v=20261221-load-1'
];
if (authGatedStaffScripts.some((src) => !staffLoader.includes(`'${src}'`) && !read('staff-os-v5-enhancement-loader-20261017.js').includes(`'${src}'`)) ||
    authGatedStaffScripts.some((src) => staff.includes(src))) {
  fail('Staff feature runtimes must load only from the authenticated enhancement loader, never on the login page');
} else {
  ok('Staff UI portals and floating overlays are deferred until after authentication');
}
if (!/^\[functions\.customer-self\]\s*verify_jwt\s*=\s*true$/m.test(config)) fail('customer-self verify_jwt must remain true')
if (!/^\[functions\.public-health\]\s*verify_jwt\s*=\s*false$/m.test(config)) fail('public-health verify_jwt must remain false')
if (staff.includes('staff-reference-mobile-20260922.js?v=') || staff.includes('staff-premium-mobile-20260909.js?v=')) fail('Legacy competing Staff mobile navigation scripts are still loaded')
if (staffLoader.includes('staff-mobile-command-dock.js?v=')) fail('Legacy Staff mobile command dock is still dynamically loaded')
if (!staff.includes('gc-staff-mobile-elegance-20261106.css?v=3') || !staff.includes('gc-accessibility-mobile-20261021.css?v=1')) fail('Staff responsive CSS is not loaded')
if (!staff.includes('gc-staff-dashboard-final-20261103.css?v=2') || !staff.includes('gc-staff-blank-screen-fix-20261107.css?v=3')) fail('Staff production UI layer is not loaded')
if (!staff.includes('gc-staff-mobile-elegance-20261106.css?v=3') || !staff.includes('gc-staff-dashboard-final-20261103.css?v=2')) fail('Staff shell polish assets are not loaded')
if (staff.includes('YOUR_PROJECT_ID') || staff.includes('YOUR_ANON_KEY')) fail('Staff OS still contains placeholder Supabase configuration')

const publicFns = ['public-config','public-message','public-quote','public-pricing','public-track','public-health']
for (const fn of publicFns) {
  const block = new RegExp(`\\[functions\\.${fn}\\][\\s\\S]*?verify_jwt\\s*=\\s*(true|false)`).exec(config)
  if (!block) fail(`missing explicit verify_jwt setting for ${fn}`)
  else if (block[1] !== 'false') fail(`${fn} must be publicly callable`)
}
for (const fn of ['staff-directory','account-admin']) {
  if (!config.includes(`[functions.${fn}]\nverify_jwt = true`) ||
      !read(`supabase/functions/${fn}/index.ts`).includes('await assuredUser(')) {
    fail(`${fn} needs gateway authentication and current factor checks`)
  }
}
if (!failures) ok('Public and staff function JWT requirements are explicit')
const authRlsMigration = read('supabase/migrations/20261120174547_harden_auth_rls_and_shop_order_rpc.sql')
const shopStatusMigration = read('supabase/migrations/20261120174555_add_staff_only_shop_status_rpc.sql')
const shopAuthMigration = read('supabase/migrations/20261120175413_harden_shop_authenticated_order_creation_and_remove_unused_staff_rpc.sql')
const protectedAuthTables = ['chat_messages','excel_import_batches','excel_import_rows','financial_records','pricing_rates','shipment_customer_links','warehouse_items','warehouse_receipt_cartons','warehouse_receipts']
if (!protectedAuthTables.every(name => authRlsMigration.includes(name)) ||
    !authRlsMigration.includes('private.is_real_authenticated_session()') ||
    !authRlsMigration.includes('private.is_staff()') ||
    !authRlsMigration.includes('REVOKE ALL ON TABLE public.customer_gc_sequence')) {
  fail('Auth hardening migration must keep sensitive tables staff-only and the GC sequence server-only')
} else {
  ok('Sensitive RLS policies and server-only GC sequence migration are mirrored in source control')
}
if (!shopStatusMigration.includes('CREATE OR REPLACE FUNCTION public.gc_staff_update_shop_order_status') ||
    !shopStatusMigration.includes('Staff access required') ||
    !shopAuthMigration.includes('DROP FUNCTION IF EXISTS public.gc_staff_update_shop_order_status(uuid, text)')) {
  fail('Unused shop staff status RPC must be removed from the exposed Auth surface')
} else {
  ok('Unused and RLS-incompatible shop staff status RPC is retired')
}
if (!shopAuthMigration.includes('private.is_real_authenticated_session()') ||
    !shopAuthMigration.includes('Duplicate products must be combined') ||
    !shopAuthMigration.includes('GRANT EXECUTE ON FUNCTION public.shop_place_order')) {
  fail('Shop order RPC must reject anonymous sessions and duplicate product reservations')
} else {
  ok('Authenticated shop order RPC rejects anonymous sessions and duplicate stock reservation lines')
}

const staffV5Entry = read('staff-os-v5.html')
const staffV5Loader = read('staff-os-entry-loader-20261124.js')
if (!staffV5Entry.includes('staff-os-entry-loader-20261124.js?v=20270101-inbox-1') ||
    !staffV5Loader.includes('staff-os-v5-20261017.js') ||
    !productionMiddleware.includes("new URL('/staff-os-v5', url)") ||
    !read('supabase/functions/staff-auth-verify/index.ts').includes(".eq('id', user.id)")) {
  fail('Staff entry must use the single canonical V5 login and protected Staff identity verification')
} else {
  ok('Staff entry uses the single canonical V5 login and protected Staff identity verification')
}
if (!staffV5Loader.includes("const SDK_SOURCES = ['/vendor/supabase-2.120.0.js'];") || /cdn\.jsdelivr|unpkg\.com/.test(staffV5Loader)) {
  fail('Staff OS must load its pinned Supabase UMD SDK from the same origin with no CDN fallback')
} else {
  ok('Staff OS Supabase SDK is the pinned same-origin vendored file with no CDN fallback')
}
{
  const thirdParty = [...staff.matchAll(/<(?:script|link)\b[^>]*(?:src|href)="(https?:\/\/[^"]+)"/g)].map((match) => match[1])
  thirdParty.length ? fail(`Staff Console must not load third-party scripts or styles: ${thirdParty.join(', ')}`) : ok('Staff Console loads every script, stylesheet and font from this origin')
  // SheetJS is fetched on demand by gc-media, never as a startup <script>, and only the patched 0.20.3 build.
  const media = read('gc-media-20261214.js')
  if (!media.includes("const XLSX_SRC = '/vendor/xlsx-0.20.3.full.min.js'") || !staff.includes('/gc-media-20261214.js?v=') || staff.includes('/vendor/xlsx-')
    || [staff, media].some((text) => text.includes('xlsx@0.18.5'))) fail('Staff Excel tools must load the patched same-origin SheetJS 0.20.3 on demand through gc-media')
  else ok('Staff Excel tools load the patched same-origin SheetJS 0.20.3 on demand through gc-media')
  const reader = read('gc-label-reader-20261211.js')
  if (!reader.includes('/vendor/zxing-browser-0.2.1.min.js') || !/new Worker\('\/gc-barcode-worker-20261218\.js\?v=[A-Za-z0-9._-]+'\)/.test(reader)
    || !read('gc-barcode-worker-20261218.js').includes('/vendor/zxing-wasm-3.1.9/')
    || [reader, read('gc-staff-tracking-intake.js')].some(text => text.includes('unpkg.com'))) fail('Staff barcode scanner must load ZXing from /vendor')
  else ok('Staff barcode scanner loads ZXing from /vendor')
}
const staffV5Script = read('staff-os-v5-20261017.js')
{
  const access = read('gc-staff-access.js')
  const setup = read('gc-staff-mfa.js')
  if (!staffV5Script.includes("import('/gc-staff-access.js?v=20261221-delivery-1')") ||
      !staffV5Script.includes("import('/gc-staff-mfa.js?v=20261219-mfa-2')") ||
      !staffV5Entry.includes('/gc-staff-access.css?v=20261221-delivery-1') ||
      !staffV5Entry.includes('/gc-operations.css?v=20261219-mfa-2') ||
      !access.includes("client.rpc('gc_owner_control'") || !setup.includes('auth.mfa.verify(')) {
    fail('Staff settings must load the current server-verified access and authenticator modules')
  } else ok('Staff settings load the current access and authenticator modules')
  if ([access, setup].some(source => /\b(?:localStorage|sessionStorage|indexedDB|sendBeacon)\b|document\.cookie/.test(source))) {
    fail('Keep setup material and private reviews out of browser storage and analytics')
  }
}
if (!staffV5Script.includes('function clearStaffLoginOverlays()') || !staffV5Script.includes('gcStaffMobileBackdrop') || !staffV5Script.includes('mobileDock.hidden = true') || staffV5Script.includes("'#gcStaffMobileDock','.gc-staff-mobile-dock'") || !read('gc-staff-login-keyboard-20261127.css').includes('gc-staff-login-active')) fail('Staff login must close stale mobile backdrops while preserving the authenticated mobile dock');
else ok('Staff login closes stale mobile backdrops and preserves the five authenticated dock controls');
if (!staffV5Script.includes('login-hint') || !staffV5Script.includes('هەژماری چالاکی ستاف') || !staffV5Script.includes('invalid login credentials') || !staffV5Script.includes('if (!email)')) fail('Staff login must explain example email and show actionable authentication errors');
else ok('Staff login clarifies example email and surfaces actionable Auth errors')
const staffIdentityBlock = staffV5Script.match(/async function identify\(session\)\s*\{([\s\S]*?)\n  \}/)?.[1] || ''
if (!staffV5Script.includes("const STAFF_VERIFY_URL = `${SUPABASE_URL}/functions/v1/staff-auth-verify`;") ||
    !staffIdentityBlock.includes('fetch(STAFF_VERIFY_URL') ||
    !staffIdentityBlock.includes('payload?.authorized !== true') ||
    !staffIdentityBlock.includes('String(me.id) !== String(session.user.id)') ||
    !staffIdentityBlock.includes("me.is_active !== true") ||
    staffIdentityBlock.includes("account('staff')")) {
  fail('Staff V5 session restoration must verify the authenticated user through staff-auth-verify, not enumerate the staff directory')
} else {
  ok('Staff V5 session restoration uses the isolated current-user verifier')
};
const staffHandoffSuccessBlock = staffV5Script.match(/if \(restored\) \{([\s\S]*?)\n\s*\}/)?.[1] || ''
const staffLogoutBlock = staffV5Script.match(/document\.getElementById\('logoutBtn'\)[\s\S]*?addEventListener\('click', async \(\) => \{([\s\S]*?)\n\s*\}\);/)?.[1] || ''
if (!staffHandoffSuccessBlock.includes('Keep the handoff marker') ||
    staffHandoffSuccessBlock.includes('history.replaceState') ||
    !staffLogoutBlock.includes("location.replace('/staff')")) {
  fail('Verified Staff V5 handoff must survive refresh and logout must return to the isolated login route')
} else {
  ok('Verified Staff V5 session survives refresh while logout clears the handoff route')
}
const staffCustomerBridgeScript = read('gc-staff-customer-bridge-20261019.js')
const staffV5EnhancementLoader = read('staff-os-v5-enhancement-loader-20261017.js')
const staffMobileDock = read('gc-staff-mobile-dock-20261016.js')
const staffCommandDeckCss = read('gc-staff-command-deck-20261023.css')
const staffMobileFinanceFix = read('gc-staff-mobile-finance-fix-20261120.css')
if (!staff.includes('gc-staff-mobile-finance-fix-20261120.css?v=1') || !staffV5EnhancementLoader.includes("'\/gc-staff-mobile-finance-fix-20261120.css?v=1'")) fail('Staff mobile finance readability and drawer correction must load on both Staff entry points and after V5 bridges')
if (!staffMobileFinanceFix.includes('.gc-staff-more-grid > button') || !staffMobileFinanceFix.includes('finance-debt-card .empty') || !staffMobileFinanceFix.includes('gc-staff-mobile-module-group-items > button')) fail('Staff mobile finance and navigation corrective style contract is incomplete')
else ok('Staff finance tables, debt empty state, legacy More sheet, and V5 drawer have explicit responsive styles')

if (!staffCommandDeckCss.includes('GC-STAFF-COMMAND-DECK-20261023') ||
    !staffCommandDeckCss.includes('body.gc-staff-os-shell') ||
    !staffCommandDeckCss.includes('@media') ||
    !staffV5EnhancementLoader.includes("loadStyle('/gc-staff-command-deck-20261023.css?v=20261120-2')") ||
    !staffV5EnhancementLoader.includes("'/gc-staff-command-deck-20261023.css?v=20261120-2'")) {
  fail('Staff OS command-deck redesign must be present and loaded last on desktop and mobile')
} else {
  ok('Staff OS command-deck redesign is the single authoritative final CSS layer')
}
if (!staffCommandDeckCss.includes('GC-STAFF-COMMAND-DECK-20261023') ||
    !staffCommandDeckCss.includes('.gc-mobile-staff-dock') ||
    !staffCommandDeckCss.includes('.gc-staff-mobile-backdrop') ||
    !staffCommandDeckCss.includes('@media(max-width:900px)') ||
    !staffV5EnhancementLoader.includes("loadStyle('/gc-staff-command-deck-20261023.css?v=20261120-2')")) {
  fail('Staff OS must load the final responsive operations redesign and mobile tap repair after all legacy CSS')
} else {
  ok('Staff OS final operations redesign and mobile interaction repair override legacy CSS')
}
if (!staffCommandDeckCss.includes('[role="dialog"]') ||
    !staffCommandDeckCss.includes('z-index: 2147483000') ||
    !staffCommandDeckCss.includes('.gc-staff-mobile-dock') ||
    !staffCommandDeckCss.includes('position:') ||
    !staffV5EnhancementLoader.includes("loadStyle('/gc-staff-command-deck-20261023.css?v=20261120-2')")) {
  fail('Staff operation modals must layer above the mobile dock and keep save controls reachable')
} else {
  ok('Staff operation modals and sticky mobile save controls layer above the navigation dock')
}
if (!staffCommandDeckCss.includes('#gcToast') || !staffCommandDeckCss.includes('z-index: 2147483000') || !staffCommandDeckCss.includes('safe-area-inset-bottom')) {
  fail('Staff success/error feedback must remain visible above the mobile dock')
} else {
  ok('Staff success/error feedback remains visible above the mobile dock')
}
if (!staffCommandDeckCss.includes('.topbar .top-actions > .btn:not(.primary):not(.danger)') ||
    !staffCommandDeckCss.includes('background: var(--gcd-surface-alt) !important') ||
    !staffCommandDeckCss.includes('color-mix(in srgb, var(--gcd-muted) 80%, var(--gcd-ink) 20%)') ||
    !staffCommandDeckCss.includes('min-height: 44px !important') ||
    !staffCommandDeckCss.includes('#gcStaffAiButton') ||
    !staffCommandDeckCss.includes('calc(148px + env(safe-area-inset-bottom, 0px))')) {
  fail('Staff mobile dashboard controls must stay readable, tappable and clear of the AI/dock safe area')
} else {
  ok('Staff mobile dashboard controls keep strong contrast, 44px targets and AI/dock clearance')
}
if (!staffV5Script.includes("window.addEventListener('unhandledrejection'") ||
    !staffV5Script.includes('کردارەکە ئەنجام نەدرا') ||
    !staffV5Script.includes('lastStaffActionFailure')) {
  fail('Async staff actions must surface rejected click-handler errors to the operator')
} else {
  ok('Async staff action failures are visible instead of silent')
}
if (!staffV5Script.includes('window.gcStaffLoadTab = (tab, force=false)') ||
    !staffMobileDock.includes('const navigate = (tab)') ||
    !staffMobileDock.includes('window.gcStaffLoadTab(tab)') ||
    !staffMobileDock.includes("if (tab === 'land-manifests') return findNav(tab)?.click()")) {
  fail('Mobile Staff OS navigation must call the tab loader directly instead of proxying clicks to hidden sidebar buttons')
} else {
  ok('Mobile Staff OS navigation directly invokes the tab loader and preserves the land-manifest handler')
}
if (!staffV5Script.includes('staffTabClickDelegationInstalled') ||
    !staffV5Script.includes("#app .gc-side .nav-btn[data-tab]") ||
    !staffV5Script.includes("button.dataset.tab === 'land-manifests'") ||
    staffV5Script.includes("document.querySelectorAll('[data-tab]').forEach(btn => btn.addEventListener('click'")) {
  fail('Staff OS navigation must use a single resilient delegated handler without double binding')
} else {
  ok('Staff OS navigation uses a single delegated handler and leaves the manifest module in control')
}
if (!staffCommandDeckCss.includes('GC-STAFF-COMMAND-DECK-20261023') ||
    !staffCommandDeckCss.includes('font-family') ||
    !staffCommandDeckCss.includes('.tower-hero') ||
    !staffCommandDeckCss.includes('grid-template-columns:repeat(2') ||
    !staffV5EnhancementLoader.includes("loadStyle('/gc-staff-command-deck-20261023.css?v=20261120-2')")) {
  fail('Staff OS must load the final responsive operations redesign after all legacy CSS')
} else {
  ok('Staff OS final operations redesign overrides legacy CSS cascade')
}
if (!['billed_usd','paid_usd','due_usd'].every(field=>staffV5Script.includes(`<bdi dir="ltr">\${balances?money(balances.${field}):'—'}</bdi>`)) ||
    !staffV5Script.includes('<bdi dir="ltr">${number(x.count)}</bdi>') ||
    !staffV5Script.includes('class="mono" dir="ltr"><bdi dir="ltr">${esc(l.target_id')) {
  fail('Staff dashboard must isolate currencies, route totals and audit IDs from RTL text')
} else {
  ok('Staff dashboard values use explicit LTR/RTL isolation')
}
if (!staff.includes('gc-accessibility-mobile-20261021.css?v=1')) fail('Accessibility mobile viewport styles must be loaded by the Staff OS shell');
else ok('Staff OS loads the short-viewport accessibility repair');
if (!staffV5Script.includes('Globall Cloud Staff') || !staffV5Script.includes('document.title') || !read('gc-staff-land-manifest-20261018.js').includes("document.title='مانيفێستی دوبەی — Globall Cloud Staff'")) fail('Staff console document title must track the active view');
else ok('Staff document title follows the active panel and land manifest');

if (!staff.includes('gc-staff-mobile-elegance-20261106.css?v=3') || !staff.includes('gc-staff-dashboard-final-20261103.css?v=2') || !staff.includes('staff-os-entry-loader-20261124.js?v=20270101-inbox-1') || !staff.includes('data-gc-staff-entry-loader="1"></script>') || !staffEntryLoader.includes("const CONTROLLER = '/staff-os-v5-20261017.js?v=20270101-inbox-1'") || !staff.includes('staff-os-v5-enhancement-loader-20261017.js?v=20270101-inbox-1') || !staff.includes('<body class="gc-staff-os-shell') || !staffV5EnhancementLoader.includes("'/gc-staff-command-deck-20261023.css?v=20261120-2'")) fail('Staff OS entry loader, final responsive design layer, cache-busted mobile dock, or scoped shell is missing')
else ok('Staff OS loads the scoped command-system design layer')

if (!staff.includes(`<script src="/vendor/qrcode-1.5.1.js" integrity="${vendorIntegrity('qrcode-1.5.1.js')}" defer data-gc-qrcode="1"></script>`) || !staff.includes(`<script src="/vendor/JsBarcode-3.11.6.all.min.js" integrity="${vendorIntegrity('JsBarcode-3.11.6.all.min.js')}" defer data-gc-jsbarcode="1"></script>`)) fail('Staff QRCode and barcode libraries must be same-origin pinned vendor bundles with deterministic deferred loading')
else ok('Staff QRCode and barcode libraries are same-origin pinned deferred bundles')

const trackingIntake = read('gc-staff-tracking-intake.js');
const trackingCustomerSearch = read('supabase/functions/account-admin/index.ts');
const trackingReceiptBackend = read('supabase/functions/warehouse-receiving/index.ts');
if (!staffLoader.includes("'/gc-staff-tracking-intake.js?v=20261221-load-1'") ||
    !trackingIntake.includes('window.gcLabelReader.live(') || !trackingIntake.includes('window.gcLabelReader.read(file)') ||
    !trackingIntake.includes('reader.confirmCustomer(') || !read('gc-label-reader-20261211.js').includes('BrowserMultiFormatReader') ||
    !trackingIntake.includes("kind=customer_match") ||
    !trackingIntake.includes('tracking_number=') ||
    !trackingIntake.includes('warehouse-receiving') ||
    !trackingCustomerSearch.includes("kind === 'customer_match' && canReadOperations") ||
    !trackingCustomerSearch.includes('searchCustomerDirectory(serviceClient, query)') ||
    !trackingCustomerSearch.includes(".eq('is_active', true)") ||
    !trackingReceiptBackend.includes('findReceiptByTracking') ||
    !trackingReceiptBackend.includes(".eq('barcode',tracking)")) fail('Staff tracking barcode intake must scan, search active existing customers through the protected Staff API, prevent duplicate receipts, and link the warehouse receipt');
else ok('Staff tracking barcode intake is loaded with protected customer-first lookup and duplicate-safe receipt linking');
const staffVisualQuality = read('gc-visual-quality-20261124.css');
if (!staff.includes('<script async src="/staff-os-boot-watchdog-20261124.js?v=20261218-entry-retry-1" data-gc-staff-boot-watchdog="1"></script>') ||
    !staffVisualQuality.includes('.gc-boot-watchdog-actions') ||
    !staffBootWatchdog.includes('window.setTimeout(renderRecovery, 45000)') ||
    !staffBootWatchdog.includes('gc-boot-watchdog-actions')) fail('Staff OS boot watchdog must load independently, be styled and preserve existing recovery UI')
else ok("Staff OS has an independent 45-second boot recovery watchdog, longer than the entry loader's 40-second fail-safe")
const staffPreferences = read('gc-staff-preferences-20261003.js')
if (!staffLoader.includes("'/gc-staff-preferences-20261003.js?v=20261218-locale-1'") || !staffPreferences.includes('root.dataset.staffTheme = next') || !staffPreferences.includes('root.dataset.gcTheme = next') || !staffPreferences.includes("current === 'light' ? 'dark' : 'light'")) fail('Staff light/dark toggle must synchronize every theme selector and persist a reversible toggle')
else ok('Staff light/dark toggle synchronizes legacy and current theme selectors')
if (!staffPreferences.includes('if (button.textContent !== label) button.textContent = label') || /button\.textContent = next ===/.test(staffPreferences)) fail('Staff theme toggle must only write changed text: an unconditional write inside its body MutationObserver loops forever and freezes the console')
else ok('Staff theme toggle only writes changed text, so its MutationObserver cannot loop')
if (!staffV5Script.includes("storageKey: 'gc-staff-os-auth-v5-ahslifnthiwfkmaswjno'")) fail('Staff authentication storage must be isolated from customer portal sessions')
else ok('Staff and customer auth sessions use separate browser storage keys')
if (!staffV5Script.includes('async function getSessionSafely') || !staffV5Script.includes('await getSessionSafely()') || !staffV5Script.includes('const deadline =') || !staffV5Script.includes('await deadline(') || !staffV5Script.includes('TAB_TIMEOUT_MS')) fail('Staff session, API, and tab reads must be time-bounded to prevent an infinite dashboard loader')
else ok('Staff session, API, and tab reads are time-bounded and cannot leave the dashboard loading forever')
if (!staffV5Script.includes('for (const [key,,read] of feeds) Promise.resolve().then(read)') ||
    !staffV5Script.includes('if (!current()) return;\n      renderOverview(view, sections, feeds, results, financeAccess, canProcessInAppOutbox);') ||
    !staffV5Script.includes('view.replaceChildren();\n    paint();')) fail('Staff overview must paint before independent feeds and ignore stale responses')
else ok('Staff overview paints before independently settling feeds')
if (!staffV5Script.includes('const customerBridgePanel =') || !staffV5Script.includes('${customerBridgePanel}') || !staffV5Script.includes('کڕیاران · داتای هاوبەش')) fail('Staff overview must expose the live customer workspace integration panel')
else ok('Staff overview exposes customer account linkage and portal access')
if (!staffLoader.includes("'/gc-staff-customer-bridge-20261019.js?v=20261218-locale-1'") || !staffCustomerBridgeScript.includes("SUPABASE_URL + '/functions/v1/account-admin'") || !staffCustomerBridgeScript.includes('identity_verified: true') || !staffCustomerBridgeScript.includes('confirmed_gc_code: confirmedCode') || !staffCustomerBridgeScript.includes('existing_auth_email') || !staffCustomerBridgeScript.includes("result.link_mode === 'existing_auth'") || !staffCustomerBridgeScript.includes('gcCopyLinkEmail') || !staffCustomerBridgeScript.includes('ئیمەیلی تۆماری کڕیار تەنها بۆ پەیوەندییە') || !staffCustomerBridgeScript.includes('event.stopImmediatePropagation()')) fail('Staff customer-account bridge must verify identity and never assume the directory contact email is the Auth login')
else ok('Staff customer-account bridge supports verified existing Auth links and safe new GC logins')
if (!trackingCustomerSearch.includes('async function findAuthUserByEmail') || !trackingCustomerSearch.includes('email_confirmed_at') || !trackingCustomerSearch.includes('link_mode: linkMode') || !trackingCustomerSearch.includes("if (linkMode === 'new_auth' && userId)") || !trackingCustomerSearch.includes(".eq('is_active', true)") || !trackingCustomerSearch.includes('already linked to another customer record') || !trackingCustomerSearch.includes("email = code.toLowerCase() + '@customers.globall-cloud.internal'") || trackingCustomerSearch.includes('email = txt(customer.email)')) fail('Customer Auth binding must only attach a verified existing Auth account and never verify an unverified directory contact email as a login')
else ok('Customer Auth binding verifies existing email, blocks staff/cross-customer links, and preserves existing passwords')
const staffCommandSystemStylesForBridge = read('gc-staff-command-system-20261017.css')
if (!staffCommandSystemStylesForBridge.includes('.gc-customer-bridge-panel') || !staffCustomerBridgeScript.includes('gc-customer-bind-modal') || !staffCommandSystemStylesForBridge.includes('@media (max-width: 760px)')) fail('Staff and customer workspaces must share responsive bridge and identity-linking styles')
else ok('Staff and customer workspace bridge styling is responsive and unified')
if (!staffV5Script.includes('receiptGpsBtn') || !staffV5Script.includes('navigator.geolocation.getCurrentPosition') || !staffV5Script.includes('name="photo_taken_at"') || !staffV5Script.includes('name="location_captured_at"')) fail('Staff warehouse intake must capture photo and GPS evidence with user consent')
else ok('Staff warehouse intake captures consent-based GPS and evidence timestamps')
if (!staffV5Script.includes('r.account_linked') || !staffV5Script.includes('customerAccountLinked') || !staffV5Script.includes('openReceiptCustomer')) fail('Warehouse receipt details must show login-link state and open its owner record')
else ok('Warehouse receipt details show account state and open the owning customer record')
const staffHealthPanel = read('staff-os-data-health-panel.js');
const staffHealthFunction = read('supabase/functions/staff-data-health/index.ts');
if (!staffLoader.includes("'/staff-os-data-health-panel.js?v=20261218-ops-1'") || !staffHealthPanel.includes("/functions/v1/staff-data-health") || !staffHealthPanel.includes('data-gc-action-center') || !/req\.method\s*!==?\s*['"]GET['"]/.test(staffHealthFunction) || !staffHealthFunction.includes('Staff permission required')) fail('staff data-health panel must be loaded and backed by a read-only role-protected endpoint');
else ok('Staff Data Health is active with a read-only, role-protected backend');
const staffClarity = read('gc-staff-clarity-20261214.css')
const staffPolish = read('gc-staff-console-polish-20261216.css')
const workflowChain = read('staff-workflow-chain.js')
if (!staffLoader.includes("'/gc-staff-clarity-20261214.css?v=1'") || !staffLoader.includes("loadStyle('/gc-staff-clarity-20261214.css?v=1')") || !staffClarity.includes('.gc-action-center .gc-action-metric') || !staffClarity.includes('var(--gcd-surface-alt)') ||
    !staff.includes('gc-staff-console-polish-20261216.css?v=20261218-fin-settings-2') ||
    !staffPolish.includes('.topbar .top-actions > :is(.gc-customer-console-link, .gc-chain-top-btn, #gcScanOpen)') ||
    !trackingIntake.includes("$('.tower-hero-actions')") ||
    !workflowChain.includes("document.querySelector('.tower-hero-actions')") ||
    !staffPolish.includes('.gc-live-wh-workspace') ||
    !staffPolish.includes('.gc-notification-outbox-panel')) fail('Staff dashboard polish must hide the three shortcuts from the top bar, keep them in dashboard actions, and style dashboard alerts and notifications')
else ok('Staff top bar is simplified; dashboard actions, alert center and notification panel use the refreshed layout')
if (!staff.includes('/gc-staff-dates-20261214.js?v=1') || !staffV5Script.includes('window.GCDate') || /toLocale(?:Date|Time)?String\(\s*['"]ku/.test(staffV5Script)) fail('Staff dates must use the shared Sorani date helper (English digits), not the ku-IQ locale')
else ok('Staff dates use the shared Sorani date helper with English digits')

const warehouseReceivingSource = read('supabase/functions/warehouse-receiving/index.ts')
const warehouseNotifySource = read('supabase/functions/warehouse-notify/index.ts')
const warehouseReceiptCartonsMigration = read('supabase/migrations/20261017185000_warehouse_receipt_cartons.sql')
const warehousePhotoBucketMigration = read('supabase/migrations/20261017195000_harden_warehouse_receipt_photo_bucket.sql')
const staffCommandSystemStyles = read('gc-staff-command-system-20261017.css')
if (!warehouseReceivingSource.includes('MAX_RECEIPT_TOTAL_PHOTO_BYTES=48*1024*1024') || !warehouseReceivingSource.includes('photo_signing_warning:photoSigningWarning')) fail('Warehouse intake must bound uploads and report photo-link warnings without losing saved receipts')
else ok('Warehouse intake protects upload size and preserves saved receipts when signed-photo URLs fail')
if (!warehousePhotoBucketMigration.includes('file_size_limit = 12582912') || !warehousePhotoBucketMigration.includes('public IS FALSE') || !warehousePhotoBucketMigration.includes("'image/heic'")) fail('Private warehouse photo bucket safety migration is missing')
else ok('Private warehouse evidence storage enforces image type and size limits')
if (!staffCommandSystemStyles.includes('.gc-customer-bridge-panel') || !staffCommandSystemStyles.includes('@media (max-width: 760px)')) fail('Staff command UI must style the customer bridge and mobile controls')
else ok('Staff command UI includes the responsive customer integration panel')
if (!staffV5Script.includes('openReceiptCustomer') || !staffV5Script.includes('navigator.geolocation.getCurrentPosition')) fail('Staff receipt details must link the owning customer and support consent-based GPS capture')
else ok('Staff receipt management links to the owner record and supports consent-based GPS')
if (!staffV5Script.includes('const suffix=fullCode.match') || !staffV5Script.includes('fullCode.slice(0,suffix.index)') || !staffV5Script.includes('receipt.cartons||[]')) fail('Carton scanning must normalize the barcode to the owner GC code')
else ok('Carton scanning resolves the owning GC code before lookup')
if (!staffV5Script.includes('receipt-owner-routing-hint') || !staffCommandSystemStyles.includes('.receipt-owner-routing-hint')) fail('Warehouse intake must explain that every receipt belongs to one GC owner')
else ok('Warehouse intake UI makes per-GC owner assignment explicit')
if (!staffV5Script.includes("(['super_admin','admin'].includes(staffRole)?'':'Dubai')") || !staffV5Script.includes('یەکەم کۆگای وەرگرتن هەڵبژێرە')) fail('Admin and Super Admin must select the actual receiving warehouse explicitly')
else ok('Warehouse assignment cannot default silently for all-warehouse administrators')
const customerSelfWarehouseSource = read('supabase/functions/customer-self/index.ts')
const realtimeSource = read('gc-realtime-notifications-20261003.js')
if (!warehouseReceivingSource.includes('async function queueReceiptNotifications') || !warehouseReceivingSource.includes('submittedBatchCode') || !warehouseReceivingSource.includes('warehouse.receipt.created')) fail('Warehouse intake must link each GC receipt, use a unique batch, and audit the intake')
else ok('Warehouse intake has unique batches, customer linkage, and an audit record')
if (!warehouseNotifySource.includes('async function queueOutboxChannel') || !warehouseNotifySource.includes("['failed','cancelled'].includes") || !warehouseNotifySource.includes("timeZone: 'Asia/Baghdad'")) fail('Warehouse notifications must be idempotent, retry failed queue items, and use Erbil time')
else ok('Warehouse notification queue supports safe retries and local timestamps')
if (!customerSelfWarehouseSource.includes('secureWarehouseReceiptPhotos') || !customerSelfWarehouseSource.includes('createSignedUrls(paths, WAREHOUSE_RECEIPT_SIGNED_URL_TTL)') || !customerSelfWarehouseSource.includes('receipts:customerReceipts')) fail('Customer-self must sign private warehouse evidence URLs for the owner account')
else ok('Customer receipt evidence is owner-scoped and uses signed image URLs')
if (!/^\[functions\.warehouse-receiving\]\s*verify_jwt\s*=\s*true$/m.test(read('supabase/config.toml')) || !/^\[functions\.warehouse-notify\]\s*verify_jwt\s*=\s*true$/m.test(read('supabase/config.toml'))) fail('Warehouse endpoints must continue requiring authenticated JWTs')
else ok('Warehouse receipt and notification endpoints keep JWT verification enabled')
if (warehouseReceivingSource.includes('created_at:receivedAt') || warehouseReceivingSource.includes('receipt.received_at||receipt.created_at')) fail('Warehouse receipt intake must only write schema-backed receipt timestamp fields')
else ok('Warehouse receipt intake uses only schema-backed receipt timestamps')
if (warehouseNotifySource.includes('received_at,created_at')) fail('Warehouse notification query must not select non-existent warehouse receipt created_at')
else ok('Warehouse notification query matches the live receipt schema')
if (!realtimeSource.includes('client.auth.onAuthStateChange') || !realtimeSource.includes("event === 'SIGNED_OUT'")) fail('Realtime subscriptions must follow login and clean up after logout')
else ok('Realtime subscriptions follow authentication state changes')
if (!staffV5EnhancementLoader.includes("'/gc-staff-command-deck-20261023.css?v=20261120-2'") || !staffV5EnhancementLoader.includes("loadStyle('/gc-staff-command-deck-20261023.css?v=20261120-2')")) fail('Staff mobile icon script or final command layer is stale')
else ok('Staff enhancement loader applies the refreshed mobile navigation and final visual layer')
if (!staffMobileDock.includes("original.querySelector('.nav-icon svg')") || !staffMobileDock.includes('gc-staff-mobile-module-icon')) fail('Mobile staff module drawer must reuse the same SVG icons as the main navigation')
else ok('Mobile staff module drawer uses consistent SVG navigation icons')
const customerGcLogin = read('supabase/functions/customer-gc-login/index.ts')
if (!customerGcLogin.includes('consume_public_message_rate_limit') || !customerGcLogin.includes('MAX_LOGIN_REQUESTS_PER_IP = 40') || !customerGcLogin.includes('MAX_LOGIN_REQUESTS_PER_IP_CODE = 8') || !customerGcLogin.includes('MAX_LOGIN_REQUESTS_PER_GC_CODE = 12') || !customerGcLogin.includes('originAllowed(req)')) fail('GC-code login must apply network/code rate limits and origin validation')
else ok('GC-code login applies server-side attempt limits and origin validation')

const privateCargoPhotoBackend = read('supabase/functions/customer-self/index.ts')
const privateCargoPhotoAdmin = read('supabase/functions/account-admin/index.ts')
const privateCargoPhotoStaff = read('staff-os-v5-20261017.js')
const privateCargoPhotoMigration = read('supabase/migrations/20261017130000_restrict_customer_request_photo_uploads.sql')
if (!privateCargoPhotoBackend.includes("const CARGO_PHOTO_BUCKET = 'customer-request-photos'") || !privateCargoPhotoBackend.includes('cargo_image_path: cargoImagePath') || !privateCargoPhotoBackend.includes('pathParts[0] !== user.id') || !privateCargoPhotoBackend.includes('size > CARGO_PHOTO_MAX_BYTES')) fail('Customer backend must enforce cargo photo ownership and size')
else ok('Customer backend verifies private cargo photo ownership and size')
if (!privateCargoPhotoAdmin.includes('request_type,cargo_country,cargo_description,cargo_image_path') || !privateCargoPhotoStaff.includes('createSignedUrl(q.cargo_image_path, 300)') || !privateCargoPhotoStaff.includes('data-request-photo')) fail('Staff must see request metadata and preview private images through short-lived signed URLs')
else ok('Staff request inbox can preview private cargo photos through temporary URLs')
if (!privateCargoPhotoMigration.includes('file_size_limit = 10485760') || !privateCargoPhotoMigration.includes('allowed_mime_types')) fail('Private customer-photo bucket must enforce 10MB and image MIME limits')
else ok('Private customer-photo bucket enforces size and image MIME limits')

const customerGcRegister = read('supabase/functions/customer-gc-register/index.ts')
const supabaseConfig = read('supabase/config.toml')
if (customerGcRegister.includes('SUPABASE_SERVICE_ROLE_KEY') || customerGcRegister.includes('createUser(') || customerGcRegister.includes('register_customer_with_gc') || !customerGcRegister.includes('CUSTOMER_REGISTRATION_DISABLED')) fail('Public customer registration must be disabled and must not create Auth users')
else ok('Public customer registration endpoint is retired without service-role account creation')
if (!supabaseConfig.includes('[functions.customer-gc-register]\nverify_jwt = true')) fail('Retired customer registration endpoint must require a valid JWT at the gateway')
else ok('Retired customer registration requires JWT verification')
if (!supabaseConfig.includes('[functions.customer-gc-login]\nverify_jwt = false') || !read('supabase/functions/customer-gc-login/index.ts').includes('signInWithPassword')) fail('GC-code customer login must remain available through its rate-limited credential flow')
else ok('GC-code login remains available through the dedicated credential flow')
for (const rule of ['/login* /#auth 301', '/register* / 301', '/customer-access* / 301', '/customer-portal* / 301']) {
  if (!redirects.includes(rule)) fail(`Legacy auth redirect missing: ${rule}`)
}
if (!failures) ok('Legacy sign-in and registration URLs converge on the single portal sign-in')
if (!read('tests/validate.mjs').includes('public customer registration endpoint is retired')) fail('Repository validator must guard against reintroducing public customer registration')
else ok('Repository validation guards the retired public registration endpoint')

if (!branchCashAuditMigration.includes('branch is null') || !branchCashAuditMigration.includes('recorded_by is not null') || !branchCashAuditMigration.includes('source_ref is not null') || !branchCashAuditMigration.includes('recorded_by = (select auth.uid())')) fail('Branch cash ledger must enforce FX/audit completeness and self-attributed writes');
if (!branchCashModule.includes('recorded_by: user.id') || !branchCashModule.includes("source: 'staff_console'") || !branchCashModule.includes('fx_rate_to_usd: fxRate') || branchCashModule.includes(".from('ledger_cash_entries').update(") || branchCashModule.includes(".from('ledger_cash_entries').delete(")) fail('Branch cash UI must make audited append-only ledger writes');
if (!staff.includes('gc-staff-branch-cash-20261211.js?v=20261218-fin-2') || !branchCashModule.includes('ledger_cash_entries') || !branchCashModule.includes('finance-control')) fail('Branch cash ledger module is not wired to the protected Finance API');
if (!staffEntryLoader.includes("const CONTROLLER = '/staff-os-v5-20261017.js?v=20270101-inbox-1'") || !staffEntryLoader.includes('await loadSdk()') || !staffEntryLoader.includes('await loadScript(CONTROLLER, 10000, null)') || !staff.includes('staff-os-entry-loader-20261124.js?v=20270101-inbox-1" async')) fail('Staff structured cargo editor controller is not loaded through the deterministic independent async entry loader')

// Staff dialog modules must register after the shared helpers and before
// mounting. Keep those dependencies in order on a clean production build.
const staffToolsAt = staff.indexOf('src="/app/staff-tools.js?')
const staffControlsAt = staff.indexOf('src="/gc-business-controls.js?')
for (const part of ['assurance','management-report','finance-review','evidence','inventory','feedback','dispatch']) {
  const pos=staff.indexOf('src="/app/staff-'+part+'.js?')
  if (staffToolsAt<0||pos<=staffToolsAt||pos>=staffControlsAt) fail('Staff tool missing or loaded out of order '+part)
}
const mobileLoader = read('staff-os-v5-enhancement-loader-20261017.js')
const staffPhoto = read('staff-os-v5-profile.js')
const photoSource = read('app/profile-photo.js')
if (!mobileLoader.includes('/staff-os-v5-profile.js?v=20261218-private-1') ||
    ![staffPhoto,read('app/portal.js')].every(s=>s.includes('/app/profile-photo.js?v=20261218-private-1')) ||
    !photoSource.includes(".from('avatars').download(path)") || staffPhoto.includes('getPublicUrl(') ||
    staffPhoto.includes(".from('avatars').remove(")) fail('Use private, owner-scoped profile photos without deleting earlier files')

if (!mobileLoader.includes("'/gc-staff-mobile-dock-20261016.js?v=20261228-desk-1'")) fail('Staff V5 must load the single mobile dock from its authenticated-shell enhancement loader')
if (!staff.includes('/gc-scan-journal.js?v=20261231-piece-split-1')) fail('Staff offline queue cache-buster is stale')
if (!staff.includes('staff-os-v5-enhancement-loader-20261017.js?v=20270101-inbox-1')) fail('Staff enhancement loader cache-buster is stale')
if (!staff.includes('data-gc-mobile-dock-preload="1"') || !staff.includes('/gc-staff-mobile-dock-20261016.css?v=7')) fail('Mobile dock CSS must be preloaded before the app initializes')
if (mobileLoader.indexOf("'/gc-staff-mobile-dock-20261016.js?v=20261228-desk-1'") > mobileLoader.indexOf("'/staff-os-v5-shipment-create-fix.js?v=20260912-2'")) fail('Mobile navigation must initialize before optional staff bridges')
if (!mobileLoader.includes("'/gc-staff-command-deck-20261023.css?v=20261120-2'") || !mobileLoader.includes("loadStyle('/gc-staff-command-deck-20261023.css?v=20261120-2')") || !mobileLoader.includes("loadStyle('/gc-staff-mobile-elegance-20261106.css?v=3')") && !staff.includes('gc-staff-mobile-elegance-20261106.css?v=3')) fail('Staff responsive dock and final refinement cascade are missing')
const staffMobile = read('gc-staff-mobile-dock-20261016.css')
if (!staffMobile.includes('#app .customer-control-hero') || !staffMobile.includes('#app .customer-control-kpis') || !staffMobile.includes('#app .customer-control-toolbar')) fail('Staff Customer 360 workspace styles are incomplete')
if (!staffMobile.includes('#app .customer-control-table tbody>tr') || !staffMobile.includes('td:before{content:attr(data-label)')) fail('Staff customer rows must reflow into readable mobile cards')
if (!staffMobile.includes('@media (max-width: 760px)') || !staffMobile.includes('@media (max-width: 390px)')) fail('Staff customer responsive breakpoints are missing')

const operationsApi = read('supabase/functions/operations-v4/index.ts');
if (!operationsApi.includes(".range(offset,offset+safePageSize-1)") || !operationsApi.includes("{count:'exact'}") || !operationsApi.includes('page_size:safePageSize') || !operationsApi.includes('has_more:offset+items.length')) fail('Staff shipment API must provide a counted, bounded pagination contract');
if (!operationsApi.includes('pageRaw') || !operationsApi.includes('pageSizeRaw') || !operationsApi.includes("Math.min(500,pageSizeRaw)")) fail('Staff shipment API must validate requested page and cap page size');
const cargoUi = read('staff-os-v5-20261017.js')
if (!cargoUi.includes('limit = 100') || !cargoUi.includes('fetchPage(1, limit)') ||
    !cargoUi.includes("ops('shipments', `page=${page}&page_size=${size}`)") ||
    !cargoUi.includes('fetchPage(page + 1, pageSize)') || !cargoUi.includes('state.data.shipments.push(item)') ||
    !cargoUi.includes('loadMoreShipments') || !cargoUi.includes('shipmentPager') || !cargoUi.includes('next.has_more')) {
  fail('Staff shipment workspace must load more records without replacing previously loaded shipments');
}
const cargoControl = read('supabase/functions/staff-shipment-control/index.ts')
const cargoCreate = read('supabase/functions/staff-shipment-v5/index.ts')
const cargoCss = read('gc-shipment-detail-20261016.css')
if (!staff.includes('/gc-shipment-detail-20261016.css?v=20261217-shipment-1')) fail('Structured cargo editor CSS cache-buster is missing')
if (!cargoUi.includes('cargoItemEditorHTML') || !cargoUi.includes('collectCargoItems')) fail('Staff shipment editor must support structured cargo rows')
if (!cargoUi.includes('const hasStructuredCargo = Number(x.cargo_item_count || 0) > 0') || !cargoUi.includes('const cartonCount = hasStructuredCargo ? cargoCartons : Number(x.carton_count ?? x.box_count ?? x.items_count ?? 0)') || !cargoUi.includes('number(pieceCount)') || !cargoUi.includes('number(cartonCount)')) fail('Shipment cards must display structured cargo counts without treating zero as missing')
if (!cargoUi.includes('list="gcCargoCustomerCodes"') || !cargoUi.includes('ops(\'customers\').then')) fail('Shipment and cargo GC fields should suggest known customer codes')
if (!cargoUi.includes('if (!row.dataset.itemId && !itemName && !notes && quantity === 0 && boxes === 0 && weight === 0 && declared === 0) return;')) fail('Empty prefilled GC-code row must not block deleting all cargo items')
if (!cargoUi.includes("if (row.dataset.itemId) item.id = row.dataset.itemId;") || !cargoUi.includes("if (!itemName) throw new Error('ناوی کاڵا بۆ هەر ڕیزی پڕکراو پێویستە.');")) fail('Existing cargo rows must not silently disappear from updates when their names are cleared')
if (!cargoUi.includes('d.cargo_items = collectCargoItems') || !cargoUi.includes('deleted_cargo_item_ids')) fail('Staff shipment save must submit cargo edits and explicit removals')
if (!cargoCreate.includes('normalizeCargoRows') || !cargoCreate.includes("from('shipment_cargo_items').insert(cargoRows)")) fail('Shipment creation must persist structured cargo rows')
if (!cargoCreate.includes("A valid GC customer code is required") || !cargoCreate.includes('Invalid transport mode')) fail('Shipment creation must validate customer GC codes and transport mode')
if (!cargoCreate.includes('nonNegativeNumber') || !cargoCreate.includes("'actual weight'") || !cargoCreate.includes("'carton count'") || !cargoCreate.includes("'total amount'")) fail('Shipment creation must reject negative or invalid logistics measurements and amounts')
if (!cargoCreate.includes('const status=/unauthorized/i.test(message)?401') || !cargoCreate.includes('/required|requires|needs|invalid|at most|cannot|must be/i.test(message)?400:500')) fail('Shipment creation must return client validation errors as HTTP 400, not HTTP 500')
if (!cargoControl.includes('normalizeCargoRows') || !cargoControl.includes("from('shipment_cargo_items').update(record)") || !cargoControl.includes("from('shipment_cargo_items').delete()")) fail('Shipment control must safely update and remove structured cargo rows')
if (cargoControl.indexOf('Operational permission required') > cargoControl.indexOf('const hasCargoItems')) fail('Shipment control must authorize staff before loading cargo rows')
if (cargoControl.indexOf('Operational permission required') > cargoControl.indexOf("from('shipments').select('*')")) fail('Shipment control must authorize staff before reading shipment records')
if (!cargoControl.includes('requires|needs|Invalid|invalid|at most|cannot|must be|not found/i.test(message) ? 400 : 500')) fail('Shipment control must return cargo validation failures as HTTP 400')
if (!cargoControl.includes('patch.carton_count = totalBoxes') || cargoControl.includes('if (liveItems.length > 0) patch.carton_count = totalBoxes')) fail('Cargo carton aggregate must be set to zero when all cargo rows are removed')
if (!cargoControl.includes("GC customer code not found: ' + item.customer_gc_code")) fail('Cargo edits must reject unknown GC customer codes')
if (!cargoCreate.includes("GC customer code not found: '+item.customer_gc_code") || !cargoCreate.includes("if(!q.data)return out(req,{error:'Customer GC code not found'},404)")) fail('Shipment creation must reject customer codes that are not in the directory')
if (!cargoCreate.includes('/customer gc code not found/i.test(message)?404')) fail('Unknown customer GC codes must return HTTP 404')
if (!cargoCss.includes('.cargo-item-row') || !cargoCss.includes('@media (max-width: 390px)')) fail('Structured cargo editor responsive styles are missing')
if (!failures) ok('Structured cargo editor, server persistence, authorization and responsive contracts OK')

const customerWarehouseReceiving = read('supabase/functions/warehouse-receiving/index.ts')
const customerWarehouseNotify = read('supabase/functions/warehouse-notify/index.ts')
const dubaiOnlyWarehouseNotificationMigration = read('supabase/migrations/20261022183500_dubai_only_warehouse_customer_notifications.sql')
const customerSelfSourceForReceiptEvidence = read('supabase/functions/customer-self/index.ts')
if (!customerSelfSourceForReceiptEvidence.includes(".from('warehouse_receipts')") || !customerSelfSourceForReceiptEvidence.includes('secureWarehouseReceiptPhotos')) fail('Customer self API must return owner-scoped warehouse receipts with signed private photos')
if (!customerWarehouseReceiving.includes("const actionUrl='/#shipmentsSection'") || !customerWarehouseNotify.includes("const actionUrl = '/#shipmentsSection'")) fail('Warehouse alerts must link directly to the customer shipment/evidence section')
if (!dubaiOnlyWarehouseNotificationMigration.includes('ON CONFLICT (customer_user_id, event_key) DO NOTHING') || !dubaiOnlyWarehouseNotificationMigration.includes("'/#shipmentsSection'")) fail('Warehouse notification trigger must use the valid per-customer idempotency key and portal route')
else ok('Warehouse receipt notification trigger is idempotent and opens customer records')
if (!dubaiOnlyWarehouseNotificationMigration.includes("'/#shipmentsSection'") || !dubaiOnlyWarehouseNotificationMigration.includes('ON CONFLICT (customer_user_id, event_key) DO NOTHING')) fail('Final receipt notification route migration is missing or inconsistent')
else ok('Final database trigger route matches the customer portal router')
if (!dubaiOnlyWarehouseNotificationMigration.includes('COALESCE(p.in_app_enabled, TRUE)') || !dubaiOnlyWarehouseNotificationMigration.includes('v_in_app_enabled IS FALSE')) fail('Warehouse receipt trigger must respect customer in-app notification preferences')
else ok('Warehouse receipt trigger respects customer in-app notification preferences')
const dubaiGuardIndex = dubaiOnlyWarehouseNotificationMigration.indexOf('IF NOT v_is_dubai THEN')
const customerNotificationInsertIndex = dubaiOnlyWarehouseNotificationMigration.indexOf('INSERT INTO public.customer_notifications')
if (dubaiGuardIndex < 0 || customerNotificationInsertIndex < 0 || dubaiGuardIndex > customerNotificationInsertIndex || !dubaiOnlyWarehouseNotificationMigration.includes("v_title := 'کاڵاکەت لە کۆگای دوبەی وەرگیرا';") || dubaiOnlyWarehouseNotificationMigration.includes("v_title := 'کاڵاکەت لە کۆگا وەرگیرا';")) fail('Database trigger must exit before inserting alerts for non-Dubai warehouse receipts')
else ok('Database trigger creates customer warehouse alerts for Dubai receipts only')

const cartonManifestMigration = read('supabase/migrations/20261017185000_warehouse_receipt_cartons.sql')
const cartonManifestReceiving = read('supabase/functions/warehouse-receiving/index.ts')
const cartonManifestNotify = read('supabase/functions/warehouse-notify/index.ts')
const cartonManifestCustomerSelf = read('supabase/functions/customer-self/index.ts')
const cartonManifestStaff = read('staff-os-v5-20261017.js')
const cartonManifestStaffTools = read('gc-staff-carton-tools-20261017.js')
if (!cartonManifestMigration.includes('CREATE TABLE IF NOT EXISTS public.warehouse_receipt_cartons') || !cartonManifestMigration.includes('ENABLE ROW LEVEL SECURITY') || !cartonManifestMigration.includes('REVOKE ALL ON TABLE public.warehouse_receipt_cartons FROM PUBLIC, anon, authenticated')) fail('Individual carton manifest must be RLS-protected from direct public/authenticated table access')
else ok('Individual carton manifest schema and direct access restrictions are present')
if (!cartonManifestReceiving.includes('ensureReceiptCartons') || !cartonManifestReceiving.includes('carton_code') || !cartonManifestReceiving.includes('Shipment') || !cartonManifestReceiving.includes('cartons_linked')) fail('Warehouse intake must record per-carton codes and guard shipment ownership')
else ok('Warehouse intake records each carton and returns explicit shipment-link status')
if (!cartonManifestCustomerSelf.includes("from('warehouse_receipt_cartons')") || !cartonManifestCustomerSelf.includes(".eq('customer_directory_id', customer.id)") || !cartonManifestCustomerSelf.includes('cartonsByReceipt.get(String(receipt.id))')) fail('Customer self API must scope carton rows to the signed-in GC owner')
else ok('Customer self API scopes carton manifests to the owning customer directory')
if (!cartonManifestNotify.includes('carton_codes: cartonCodes') || !cartonManifestNotify.includes('cartonSummary') || !cartonManifestReceiving.includes('carton_codes:cartonCodes')) fail('Warehouse notification payload must include unique carton labels')
else ok('In-app and external notification payloads include individual carton codes')
if (!cartonManifestStaff.includes('warehouse-carton-manifest-card') || !cartonManifestStaffTools.includes('CODE128') || !staffLoader.includes("'/gc-staff-carton-tools-20261017.js?v=20261218-locale-1'")) fail('Staff carton detail and printable barcode tools are missing')
else ok('Staff console exposes carton details and Code 128 label printing')
if (!privateCargoPhotoStaff.includes('const roleLocation={warehouse_china:\'China\',warehouse_uae:\'Dubai\',warehouse_erbil:\'Erbil\'}') || !privateCargoPhotoStaff.includes('const branchScopedLocation=branchLocation[staffBranch]') || !privateCargoPhotoStaff.includes('roleLocation[staffRole]')) fail('Staff receipt form must limit branch-scoped warehouse staff to their authorized location')
else ok('Warehouse receipt location options respect branch-scoped staff roles')

const dubaiReceiptDispatch = read('supabase/functions/notification-dispatch/index.ts')
const dubaiReceiptReceiving = read('supabase/functions/warehouse-receiving/index.ts')
const dubaiReceiptNotify = read('supabase/functions/warehouse-notify/index.ts')
const dubaiReceiptStaff = read('staff-os-v5-20261017.js')
const dubaiReceiptCustomerSelf = read('supabase/functions/customer-self/index.ts')
if (!dubaiReceiptReceiving.includes('if(!isDubaiWarehouse){') || !dubaiReceiptReceiving.includes('not_applicable:true') || !dubaiReceiptReceiving.includes('body:detailedBodyText') || !dubaiReceiptReceiving.includes("notificationStatus=!isDubaiReceipt?'not_applicable'")) fail('Customer receipt alerts must only be created for Dubai warehouse receipts and show the detailed receipt summary')
else ok('Warehouse intake only notifies on Dubai receipts and stores a detailed in-app message')
if (!dubaiReceiptNotify.includes('if (!isDubaiLocation(receiptLocation))') || !dubaiReceiptNotify.includes('notification: { not_applicable: true') || !dubaiReceiptNotify.includes('body: bodyText')) fail('Manual notification retry must be Dubai-only and reuse the detailed receipt body')
else ok('Manual notification retries enforce Dubai-only delivery and detailed receipt content')
if (!dubaiReceiptDispatch.includes("startsWith('warehouse_received:')") || !dubaiReceiptDispatch.includes('!isDubaiLocation(sourceLocation)') || !dubaiReceiptDispatch.includes("status:'cancelled'") || !dubaiReceiptDispatch.includes('non_dubai_receipt')) fail('External dispatcher must cancel stale queued receipt messages for non-Dubai warehouses')
else ok('External dispatcher cancels old non-Dubai receipt messages before provider delivery')
if (!dubaiReceiptStaff.includes('const isDubaiReceipt = isDubaiLocation(r.location||r.source_warehouse||r.warehouse)') || !dubaiReceiptStaff.includes('disabled title="ئاگادارکردنەوە تەنها بۆ receipt ـی دوبەیە"') || !dubaiReceiptStaff.includes('result.notification?.not_applicable')) fail('Staff console must block non-Dubai retry and exclude non-Dubai receipts from pending notification counts')
else ok('Staff console shows not-applicable status and only counts Dubai notification work')
if (!dubaiReceiptCustomerSelf.includes('receiptsById.get(eventKey.slice(prefix.length))') || !dubaiReceiptCustomerSelf.includes('if (!isDubai) return []') || !dubaiReceiptCustomerSelf.includes('receipt_photos: photos') || !dubaiReceiptCustomerSelf.includes('hasDetailedBody ? existingBody : detailedBody')) fail('Customer self API must surface only owner-linked Dubai receipt notifications with private signed photos and detailed body text')
else ok('Customer self API links Dubai notifications only to owner-matched receipts and signed photos')
if (!staffV5Script.includes('data-process-in-app-outbox') || !staffV5Script.includes("action:'process_outbox'") || !staffV5Script.includes("item.channel === 'in_app'") || !staffV5Script.includes("action:'cancel_outbox'") || !staffV5Script.includes('ageHours(item) >= 24') || !staffV5Script.includes('gcOutboxConfirmProcess') || !read('supabase/functions/logistics-control-plane/index.ts').includes("action === 'cancel_outbox'") || !read('supabase/functions/logistics-control-plane/index.ts').includes("found.data.channel !== 'in_app'")) fail('Staff notification queue must provide a role-protected in-app-only manual processor')
if (!staffV5Script.includes('data-customer-status-filter="unlinked"') || !staffV5Script.includes("const target=button.dataset.jump;") || !staffV5Script.includes("await loadTab(target);") || !staffV5Script.includes("const filter=button.dataset.customerStatusFilter;") || !staffV5Script.includes("status.dispatchEvent(new Event('change',{bubbles:true}))")) fail('Staff customer bridge must open the unlinked-account filter from the command center')
if (!staffV5Script.includes('id="gcDubaiAlertSearch"') || !staffV5Script.includes('id="gcDubaiAlertFilter"') || !staffV5Script.includes('const statusFor = (item) =>')) fail('Dubai Receipt Notification Center must expose searchable status filters')
else ok('Dubai Receipt Notification Center has searchable status filters')
if (!staffV5Script.includes('id="gcDubaiAlertOpenWarehouse"') || !staffV5Script.includes('const roleLocation={warehouse_china:\'China\',warehouse_uae:\'Dubai\',warehouse_erbil:\'Erbil\'}') || !staffV5Script.includes('const availableLocations=')) fail('Warehouse notification center must route receipt creation through branch-scoped warehouse controls')
else ok('Warehouse notification center routes receipt creation through branch-scoped controls')
if (!staffV5Script.includes('data-dubai-alert-open-warehouse') || !staffV5Script.includes('gc-live-wh-empty')) fail('Warehouse notification center must provide a safe empty state and warehouse handoff')
else ok('Warehouse notification center provides safe empty and warehouse handoff states')
if (!staffV5Script.includes('notification_status') || !staffV5Script.includes('result.notification?.not_applicable') || !staffV5Script.includes('isDubaiLocation')) fail('Warehouse notification status must remain Dubai-scoped and idempotent')
else ok('Warehouse notification status remains Dubai-scoped and retry-safe')
if (!staffEntryLoader.includes("const CONTROLLER = '/staff-os-v5-20261017.js?v=20270101-inbox-1'") || !staff.includes('gc-staff-dashboard-final-20261103.css?v=2')) fail('Staff notification center release must use immutable-cache asset URLs')
else ok('Staff notification center assets use cache-busted URLs')
console.log('Invoice finance contract')
const invoiceSystem = read('gc-staff-invoice-system-20261116.js')
const invoiceControlPlane = read('supabase/functions/logistics-control-plane/index.ts')
const invoiceMigration = read('supabase/migrations/20261120000100_harden_invoice_template_and_previous_debt_v2.sql')
const invoiceChecks = [
  ['invoice selector reads only active shipments through the protected staff endpoint', invoiceControlPlane.includes("kind === 'invoice_options'") && invoiceControlPlane.includes(".is('archived_at', null)")],
  ['staff transaction, branch cash and invoice controls share the site language', [
    "const financeLangs = ['ckb','ar','en']", 'gc-staff-finance-language:', 'window.gcStaffFinanceLocale = Object.freeze(',
    "window.addEventListener('gc:languagechange',refreshLanguage)", 'locale?.useProfile(preferred,saved)', 'captureFinanceView(view)', 'window.gcStaffBranchCashMount?.(data,previous?.cash)', 'window.gcStaffInvoiceHistoryMount?.(previous?.history)'
  ].every(token => staffV5Script.includes(token)) && !/data-fin-lang|gc-fin-languages/.test(staffV5Script) &&
    [invoiceSystem,branchCashModule].every(source => source.includes('window.gcStaffFinanceLocale'))],
  ['invoice history and cash keep the same staff identity when switching languages',
    invoiceSystem.includes('old.owner === window.gcStaffIdentity') && invoiceSystem.includes('owner !== window.gcStaffIdentity') &&
    branchCashModule.includes('identity.user.id !== owner?.id') && branchCashModule.includes(".from('ledger_cash_entries').insert(row)")],
  ['invoice UI uses the active staff client and publishable API key', invoiceSystem.includes('window.gcSupabase || window.sb') && invoiceSystem.includes('apikey: SUPABASE_KEY')],
  ['invoice writes use the template RPC and include prior debt plus FX snapshot', invoiceControlPlane.includes("service.rpc('upsert_shipment_invoice_template'") && invoiceControlPlane.includes('p_previous_debt') && invoiceControlPlane.includes('p_iqd_exchange_rate')],
  ['invoice print window opens directly from the tap for mobile Safari', invoiceSystem.includes("const printWindow = window.open('', '_blank')") && invoiceSystem.includes('printInvoice({')],
  ['invoice totals include previous debt and additional charges', invoiceSystem.includes('subtotal + previousDebt + additional') && invoiceSystem.includes('name="previous_debt"')],
  ['classic invoice matches workbook fields for two phones, shipment description, and box count', invoiceSystem.includes('customer_mobile2') && invoiceSystem.includes('shipment_description') && invoiceSystem.includes('name="box_count"')],
  ['classic invoice print uses the workbook-style customer information grid and separate IQD balance rows', invoiceSystem.includes('customer-grid') && invoiceSystem.includes('TOTAL IN IQD') && invoiceSystem.includes('c-contacts')],
  ['invoice printout shows USD and IQD together without signature or payment-method fields', invoiceSystem.includes('currency-total') && invoiceSystem.includes('TOTAL USD') && invoiceSystem.includes('TOTAL IQD') && !invoiceSystem.includes('Customer Signature') && !invoiceSystem.includes('Stamp / Signature') && !invoiceSystem.includes('name="payment_method"')],
  ['invoice printout includes due date', invoiceSystem.includes("data.due_at || '—'")],
  ['invoice script is served with a fresh cache-busting version', staffLoader.includes("'/gc-staff-invoice-system-20261116.js?v=20261217-trilingual-1'")],
  ['saved invoices reopen in the same form for correction and keep their number and shipment', invoiceSystem.includes("const open = (existing = null, shipmentId = '')") && invoiceSystem.includes("if (!editing) void loadInvoiceOptions(form, shipmentId)") && invoiceSystem.includes("${editing ? 'readonly' : ''}")],
  ['lowering the amount paid refunds the difference before the corrected invoice is saved', invoiceSystem.indexOf("transaction_type: 'refund'") > -1 && invoiceSystem.indexOf("transaction_type: 'refund'") < invoiceSystem.indexOf("invoice = await post('upsert_invoice', data, owner)")],
  ['invoice repair tools (number, shipment, cancel, delete) are Super-Admin-only and need a reason', invoiceSystem.includes("role() === 'super_admin' ? `<button class=\"btn danger\" type=\"button\" data-gc-invoice-fix") && invoiceSystem.includes('why.length < 3') && invoiceSystem.includes('/functions/v1/super-admin-control')],
  ['Invoice History in Staff finance provides saved invoice search, status, view, and reprint controls', invoiceSystem.includes("panel.id = 'gcInvoiceHistoryPanel'") && invoiceSystem.includes('kind=invoices&limit=200') && invoiceSystem.includes('data-gc-invoice-search') && invoiceSystem.includes('data-gc-invoice-status') && invoiceSystem.includes('data-gc-invoice-view') && invoiceSystem.includes('data-gc-invoice-reprint')],
  ['Invoice print layout allows long invoices to paginate without clipping', invoiceSystem.includes('overflow:visible') && invoiceSystem.includes('display:table-header-group') && invoiceSystem.includes('break-inside:avoid') && invoiceSystem.includes('page-break-inside:avoid')],
  ['invoice migration persists IQD rate and total and restricts execution to service role', invoiceMigration.includes('add column if not exists previous_debt') && invoiceMigration.includes('add column if not exists total_iqd') && invoiceMigration.includes('to service_role') && !invoiceMigration.includes('to authenticated;')],
]
for (const [label, passed] of invoiceChecks) passed ? ok(label) : fail(label)

console.log('Excel source review contract')
const staffExcelReview = read('gc-staff-excel-review.js')
const excelImportControl = read('supabase/functions/excel-import-control/index.ts')
const staffRuntime = read('staff-os-v5-20261017.js')
const excelReviewChecks = [
  ['Excel review counts formulas from SheetJS cell metadata', staffExcelReview.includes('cell.f') && staffExcelReview.includes('formulaCells.length')],
  ['Excel review surfaces formula errors at sheet and row level', staffExcelReview.includes('total_formula_errors') && staffExcelReview.includes('formula_error:')],
  ['Excel review classifies upgraded freight/expense inputs and prevents summary or mixed-finance rows from becoming clean transactions', staffExcelReview.includes('/freight_entry|2026wshkani_barekra|shipment_intake/') && staffExcelReview.includes('/expense_entry|rozhana/') && staffExcelReview.includes("return 'cash_ledger'") && staffExcelReview.includes("return 'mixed_finance'") && staffExcelReview.includes("return 'reporting'") && staffExcelReview.includes('derived_report_do_not_import') && staffExcelReview.includes('mixed_finance_requires_manual_mapping')],
  ['Excel workbook parser is sparse and preserves legacy wide-matrix warnings', staffExcelReview.includes('Object.entries(worksheet)') && !staffExcelReview.includes('sheet_to_json') && staffExcelReview.includes('wide_legacy_matrix_requires_manual_mapping') && staffExcelReview.includes("_format: 'sparse-cells-v1'") && staffExcelReview.includes('raw.cells.map') && staffExcelReview.includes('if (column <= 40) row.raw[column - 1] = value;')],
  ['Excel row review is paginated and computes approval counts across the full batch', staffExcelReview.includes('pageSize = 100') && staffExcelReview.includes('gcExcelNext') && excelImportControl.includes('total_count: page.count || 0') && excelImportControl.includes(".range(offset, offset + pageSize - 1)")],
  ['Excel staging access is restricted to finance roles in both UI and API', excelImportControl.includes("const REVIEW_ROLES = new Set(['super_admin', 'admin', 'accountant', 'finance'])") && staffRuntime.includes("(tab === 'finance' || tab === 'excel-review') && !canViewFinance()") && staffRuntime.includes("[['finance','دارایی',''],['excel-review','Excel · پشکنین','']]")],
  ['Excel review script is served with a fresh cache-busting version', staffLoader.includes("'/gc-staff-excel-review.js?v=20261218-locale-1'")],
]
for (const [label, passed] of excelReviewChecks) passed ? ok(label) : fail(label)

// Supply chain: the Supabase browser SDK must come from the pinned same-origin proxy, never a
// floating CDN tag, and the CSP must only allow this project's Supabase host.
{
  const floating = []
  const scan = (dir) => {
    for (const entry of readdirSync(join(ROOT, dir || '.'))) {
      if (['.git', 'node_modules', '.wrangler', '.pages-dist', 'tests', 'scripts', 'supabase'].includes(entry)) continue
      const rel = dir ? join(dir, entry) : entry
      const stat = statSync(join(ROOT, rel))
      if (stat.isDirectory()) { scan(rel); continue }
      if (!/\.(html|js)$/.test(entry) || entry === '_middleware.js') continue
      if (/supabase-js@2(?![.\d])/.test(read(rel))) floating.push(rel)
    }
  }
  scan('')
  floating.length === 0 ? ok('Supabase SDK is never loaded from a floating CDN tag') : fail(`Floating supabase-js@2 reference in: ${floating.join(', ')}`)
  const cspSources = [read('functions/_middleware.js'), read('_headers')]
  const wildcard = cspSources.some((src) => /(?:https|wss):\/\/\*\.supabase\.co|https:\/\/api\.supabase\.co(?![\w.])/.test(src))
  wildcard ? fail('CSP must not allow wildcard Supabase hosts; pin https://ahslifnthiwfkmaswjno.supabase.co') : ok('CSP connect-src is pinned to the production Supabase project in the middleware and _headers')
}
// Netlify is no longer used. A dead hosting origin in a CORS or auth-redirect allowlist
// is a subdomain-takeover risk, so it must not come back.
{
  const dirs = ['supabase', 'app', 'functions']
  const offenders = []
  const walk = (dir) => {
    for (const entry of readdirSync(join(ROOT, dir))) {
      const rel = join(dir, entry)
      const stat = statSync(join(ROOT, rel))
      if (stat.isDirectory()) { if (entry !== 'node_modules' && entry !== 'migrations') walk(rel); continue }
      if (!/\.(ts|js|toml|json)$/.test(entry)) continue
      if (/netlify\.app/i.test(read(rel))) offenders.push(rel)
    }
  }
  for (const dir of dirs) walk(dir)
  offenders.length === 0 ? ok('No Netlify origin in function CORS allowlists, CSP scripts or Supabase auth config') : fail(`Netlify origin found in: ${offenders.join(', ')}`)
}

console.log('')
if (failures) { console.error(`${failures} production contract check(s) failed.`); process.exit(1) }
console.log('All production contract checks passed.')
