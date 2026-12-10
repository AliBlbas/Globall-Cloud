#!/usr/bin/env node
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join, relative } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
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

const sw = read('sw.js')
const cacheName = sw.match(/const CACHE_NAME\s*=\s*['"]([^'"]+)['"]/)?.[1]
if (cacheName && /^globall-cloud-v\d+-\d{8,}$/.test(cacheName)) ok(`Service-worker cache is versioned: ${cacheName}`)
else fail('sw.js does not use a versioned Globall Cloud cache name')
if (sw.includes("fetch(request, { cache: 'no-store' })") && sw.includes('self.skipWaiting()') && sw.includes('self.clients.claim()')) ok('Service worker is network-first and self-updating')
else fail('Service Worker network-first/lifecycle contract is incomplete')

const required = [
  'index.html','system-status.html','status-page.js','gc-accessibility-mobile-20261021.css','gc-customer-experience-signature-20261017.css','login.html','register.html','customer-access.html','sw.js','gc-production-ui-20260927.css','production-bridge.js','runtime-guard.js','_headers','_redirects','functions/api/health.js','functions/api/ready.js','public-route-bootstrap.js','public-runtime-guarantee.js',
  'public-staff-guard-20260909.js','public-premium-mobile-20260909.css','public-premium-mobile-20260909.js','tracking-integration.html','tracking-intelligence.js','gc-tracking-page.js',
  'tracking-intelligence.css','customer-portal.html','warehouse-os.html','driver-workspace.html','staff-os.html','staff-os-refresh.css','gc-staff-mobile-finance-fix-20261120.css','staff-os-v5.html','staff-os-entry-loader-20261124.js','staff-os-boot-watchdog-20261124.js','staff-os-v5.css','gc-staff-ui-refinement-20261019-v4.css','gc-staff-live-workspace-20261019.css','gc-staff-operations-redesign-20261022.css','gc-staff-command-deck-20261023.css','gc-staff-customer-bridge-20261019.js','staff-os-v5.js','staff-os-v5-20261017.js',
  'staff-os-v5-rescue.js','staff-logistics-intelligence.css','staff-logistics-intelligence.js','staff-mobile-command-dock.css','staff-mobile-command-dock.js',
  'staff-os-pro-20260909.css','staff-os-pro-20260909.js','staff-shell-polish-20260909.css','staff-shell-polish-20260909.js',
  'staff-premium-mobile-20260909.css','staff-premium-mobile-20260909.js','warehouse-offline-sync.js','production-mobile-ux-v2026.css','gc-platform-vnext.js',
  'gc-platform-vnext-plus.js','gc-runtime-safety-v2026.js','production-brand-repair.js','gc-csp-scripts/logistics-pricing-ui.js','supabase/config.toml',
  'package.json','gc-account-entry.js','gc-csp-scripts/customer-portal-inline-1.js','gc-csp-scripts/customer-portal-inline-20261017.js','gc-unified-customer-experience-20261016.js','supabase/functions/_shared/service-key.ts','supabase/functions/logistics-control-plane/index.ts',
  'supabase/functions/notification-dispatch/index.ts','supabase/functions/warehouse-receiving/index.ts','supabase/functions/warehouse-notify/index.ts',
  'supabase/functions/staff-ops-hub/index.ts','supabase/functions/staff-analytics/index.ts','supabase/functions/invoice-ai/index.ts',
  'supabase/functions/customer-debt-assistant/index.ts','supabase/functions/fx-refresh/index.ts','supabase/functions/public-config/index.ts',
  'supabase/functions/public-message/index.ts','supabase/functions/public-quote/index.ts','supabase/functions/public-pricing/index.ts',
  'supabase/functions/public-track/index.ts','supabase/functions/public-health/index.ts','supabase/functions/customer-self/index.ts','supabase/functions/customer-gc-login/index.ts','supabase/functions/customer-gc-register/index.ts','supabase/functions/payment-webhook/index.ts',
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

const headers = read('_headers')
const redirects = read('_redirects')
const trackingPage = read('track/index.html')
const trackingController = read('gc-tracking-page.js')
const executableInlineScript = /<script(?![^>]*\bsrc\s*=)[^>]*>[\s\S]*?<\/script>/i
if (!trackingPage.includes('<script src="/gc-tracking-page.js?v=20261204-1" defer></script>') || executableInlineScript.test(trackingPage)) fail('Tracking page must load the CSP-safe external controller without executable inline JavaScript')
else ok('Tracking page uses the versioned external controller and has no executable inline script')
if (!trackingController.includes('functions/v1/public-track') || !trackingController.includes("/^GC-\\d{1,6}$/") || !trackingController.includes('openstreetmap.org/export/embed.html')) fail('External Tracking controller contract is incomplete')
else ok('External Tracking controller preserves validation, API, and map behavior')
if (!headers.includes("frame-src 'self' https://www.google.com https://www.openstreetmap.org;")) fail('CSP must allow the OpenStreetMap tracking iframe')
else ok('CSP allows the OpenStreetMap tracking iframe without enabling inline scripts')
if (!headers.includes('Content-Security-Policy:') || /script-src[^\n;]*unsafe-inline/.test(headers) || !headers.includes('Strict-Transport-Security:') || !headers.includes('X-Content-Type-Options: nosniff')) fail('security header contract is incomplete')
else ok('Security headers are present')
const headerGuards = [
  ['Supabase Auth and Realtime are allowed by CSP', headers.includes('https://ahslifnthiwfkmaswjno.supabase.co') && headers.includes('wss://ahslifnthiwfkmaswjno.supabase.co')],
  ['Quote submission and route estimation origins are allowed by CSP', headers.includes('https://formsubmit.co') && headers.includes('https://router.project-osrm.org')],
  ['Cloudflare Web Analytics is allowed by CSP', headers.includes('https://static.cloudflareinsights.com') && headers.includes('https://cloudflareinsights.com')],
  ['WhatsApp links and the CSP form destination are allowed', headers.includes('https://wa.me') && headers.includes("form-action 'self' https://formsubmit.co")],
  ['CSP blocks inline scripts while allowing worker assets', !/script-src[^\n;]*unsafe-inline/.test(headers) && headers.includes("worker-src 'self' blob:")],
  ['Staff consoles are noindex and use private no-store caching', headers.includes('/accounts-console.html\n  X-Robots-Tag: noindex, nofollow, noarchive\n  Cache-Control: private, no-store, max-age=0, must-revalidate') && headers.includes('/staff-os.html\n  X-Robots-Tag: noindex, nofollow, noarchive\n  Cache-Control: private, no-store, max-age=0, must-revalidate')],
  ['Service worker and release marker remain uncacheable', headers.includes('/sw.js\n  Cache-Control: no-cache, no-store, must-revalidate') && headers.includes('/release.json\n  Cache-Control: no-store, max-age=0, must-revalidate')],
  ['JavaScript and CSS use a bounded cache lifetime', headers.includes('/*.css\n  Cache-Control: public, max-age=3600') && headers.includes('/*.js\n  Cache-Control: public, max-age=3600')],
]
for (const [label, passed] of headerGuards) if (!passed) fail(label)
if (headerGuards.every(([, passed]) => passed)) ok('CSP service allowlist and private/static cache contracts are aligned')
for (const route of ['/track /track/index.html 200','/track/ /track/index.html 200','/tracking /track/index.html 200','/tracking/ /track/index.html 200','/tracking-integration /track/index.html 200','/staff /staff-os-v5.html 200','/staff/ /staff-os-v5.html 200','/status /system-status.html 302','/status/ /system-status.html 302']) if (!redirects.includes(route)) fail(`route contract missing: ${route}`)
if (redirects.includes('/staff-os-v5 /staff-os-v5.html 200')) fail('canonical Staff V5 route must not rewrite back to .html; it is served by the middleware extensionless clean URL')
else ok('Canonical Staff V5 clean URL is not trapped in a Pages rewrite loop')
if (redirects.includes('/tracking-integration.html /track 301') || redirects.includes('/tracking /track 301') || redirects.includes('/tracking-integration /tracking-integration.html 200')) fail('tracking aliases must not redirect back into another tracking alias')
else ok('Tracking aliases are loop-free and serve one canonical static page')
if (redirects.includes('/staff-os.html /staff-os-v5.html 302!') || redirects.includes('/staff-os /staff-os-v5.html 200') || redirects.includes('/staff-os/ /staff-os-v5.html 200')) fail('legacy Staff OS entry must not redirect back to V5');
else ok('Legacy Staff OS entry is reachable without a redirect loop');
const productionMiddleware = read('functions/_middleware.js');
const staffV5Matcher = productionMiddleware.split('\n').find((line) => line.startsWith('const STAFF_V5 = ')) || '';
if (!staffV5Matcher.includes('staff-os-v5') || staffV5Matcher.includes('staff|') || staffV5Matcher.includes('staff-os|')) fail('V5-only middleware route scope is incorrect');
else ok('V5 middleware assets are isolated to V5 routes');
if (!productionMiddleware.includes("const staffEntryAlias = [") ||
    !productionMiddleware.includes("'/staff-os', '/staff-os/', '/staff-os.html'") ||
    !productionMiddleware.includes("new URL('/staff-os-v5', requestUrl)") ||
    !productionMiddleware.includes("path = '/staff-os-v5'") ||
    !productionMiddleware.includes("pageRequest = new Request(destination.toString(), context.request)") ||
    !productionMiddleware.includes('destination.search = requestUrl.search') ||
    !productionMiddleware.includes("destination.searchParams.delete('staff_login')")) fail('all Staff routes must internally rewrite to the single canonical V5 login');
else ok('All Staff routes use the single canonical V5 login and shell');
const staffFallbackRoutes = ['/staff /staff-os-v5.html 200','/staff/ /staff-os-v5.html 200','/staff-portal /staff-os-v5.html 200','/staff-portal/ /staff-os-v5.html 200','/staff-portal.html /staff-os-v5.html 200'];
if (!staffFallbackRoutes.every((route) => redirects.includes(route))) fail('All Staff entry fallback routes must open the canonical V5 login');
else ok('All Staff entry fallback routes use the canonical V5 login');
const publicStaffNavigation = read('site-navigation-20260909.js');
const publicStaffGuard = read('public-staff-guard-20260909.js');
if (!publicStaffNavigation.includes("staff:   { href: '/staff'") || !publicStaffGuard.includes("location.replace('/staff')") || !publicStaffGuard.includes("location.assign('/staff')")) fail('All public Staff navigation must enter through the canonical V5 login route');
else ok('Public Staff navigation consistently enters through the canonical V5 login');
const legacyStaffHtml = read('staff-os.html')
const staffHealthPanel = read('staff-os-data-health-panel.js');
const staffHealthFunction = read('supabase/functions/staff-data-health/index.ts');
if (!legacyStaffHtml.includes('<script src="/staff-os-data-health-panel.js?v=20261028-1" defer></script>') || !staffHealthPanel.includes("/functions/v1/staff-data-health") || !staffHealthPanel.includes('data-gc-action-center') || !/req\.method\s*!==?\s*['"]GET['"]/.test(staffHealthFunction) || !staffHealthFunction.includes('Staff permission required')) fail('staff data-health panel must be loaded and backed by a read-only role-protected endpoint');
else ok('Staff Data Health is active with a read-only, role-protected backend');
const retiredLegacyAssets = ["accounts-console-script.js","staff-os-enhancements.js","staff-os-enhancements-v2.js","staff-os-production.js","staff-os-production-layer.js","staff-os-production-fix.js","staff-os-ultimate-control.js","staff-os-ultimate-fix.js","staff-os-v2-compat.js","staff-os-v5-enhancement-loader.js","staff-mobile-final-polish-20260919.css","staff-mobile-smart-enhancement-20260919.css","staff-mobile-smart-enhancement-20260919.js","staff-mobile-ultimate-20260919.css","staff-mobile-ultimate-20260919.js","gc-staff-ui-refinement-20261019-v2.css","gc-staff-ui-refinement-20261019-v3.css","gc-customer-dashboard-polish-20260929.css","gc-customer-dashboard-polish-20260929.js","gc-customer-dashboard-v2-20260929.css","gc-customer-dashboard-v2-20260929.js","gc-command-nav-polish-2026.css"];
if (!productionMiddleware.includes('const RETIRED_LEGACY_ASSETS = new Set([') || !productionMiddleware.includes('RETIRED_LEGACY_ASSETS.has(requestPath.slice(1))') || !productionMiddleware.includes('status:410') || !productionMiddleware.includes('no-store, max-age=0, must-revalidate') || !retiredLegacyAssets.every((asset) => productionMiddleware.includes(`'${asset}'`))) fail('retired legacy assets must return non-cacheable 410 responses');
else ok('All removed legacy assets are explicitly retired with no-store 410 responses');

const launcherJs = read('gc-platform-vnext-plus.js');
const launcherCss = read('gc-platform-vnext-plus.css');
const brandRepair = read('production-brand-repair.js');
const launcherChecks = [
  ['command palette labels and descriptions isolate their own text direction', (launcherJs.match(/dir="auto"/g) || []).length >= 4],
  ['command palette text containers can shrink and wrap on narrow screens', launcherCss.includes('.gc-vx-item>.gc-vx-copy') && launcherCss.includes('min-width:0') && launcherCss.includes('overflow-wrap:anywhere')],
  ['launcher script and stylesheet cache keys are current and consistent', launcherJs.includes('/gc-platform-vnext-plus.css?v=20261113-1') && brandRepair.includes('/gc-platform-vnext-plus.css?v=20261113-1') && brandRepair.includes('/gc-platform-vnext-plus.js?v=20261113-1')],
  ['shared injected asset version invalidates the launcher bootstrap', productionMiddleware.includes("const VERSION = '20261120-authfix2'") && productionMiddleware.includes('src="/production-brand-repair.js?v=${VERSION}')]
]
for (const [label, passed] of launcherChecks) passed ? ok(label) : fail(label)
if (!failures) ok('Core public/staff routes are wired')

const bridge = read('production-bridge.js')
const staff = read('staff-os-v5.html')
const staffEntryLoader = read('staff-os-entry-loader-20261124.js')
const staffBootWatchdog = read('staff-os-boot-watchdog-20261124.js')
const staffLoader = read('staff-os-v5-enhancement-loader-20261017.js')
const authGatedStaffScripts = [
  '/gc-staff-navigation-groups-20261019.js?v=2',
  '/gc-staff-excel-review.js?v=20261120-2',
  '/gc-staff-traffic-intelligence.js?v=20261101-1',
  '/gc-staff-customer-bridge-20261019.js?v=1',
  '/gc-staff-land-manifest-20261018.js?v=4',
  '/staff-ai-workspace-20260915.js?v=20260915-1',
  '/staff-console-hardening-20260916.js?v=20260916-1',
  '/gc-staff-final-20260922.js?v=1',
  '/gc-staff-admin-warehouse-finance-20260929.js?v=1',
  '/gc-realtime-notifications-20261003.js?v=7',
  '/gc-staff-preferences-20261003.js?v=3',
  '/staff-os-final-visibility-guard.js?v=20261004-1',
  '/gc-staff-carton-tools-20261017.js?v=2',
  '/gc-staff-invoice-system-20261116.js?v=6',
  '/gc-staff-tracking-intake.js?v=20261127-3'
];
if (authGatedStaffScripts.some((src) => !staffLoader.includes(`'${src}'`) && !read('staff-os-v5-enhancement-loader-20261017.js').includes(`'${src}'`)) ||
    authGatedStaffScripts.some((src) => staff.includes(src))) {
  fail('Staff feature runtimes must load only from the authenticated enhancement loader, never on the login page');
} else {
  ok('Staff UI portals and floating overlays are deferred until after authentication');
}

const publicShell = read('index.html')
// Customer assets are deliberately absent from the initial public HTML and
// declared by the route-gated loader instead.
const customerRuntimeSurface = `${publicShell}\n${read('gc-customer-runtime-loader-20261209.js')}`
const brandSystem = read('gc-brand-system-20260929.css')
const brandRoot = brandSystem.match(/:root\s*\{([^}]+)\}/)?.[1] || ''
if (!publicShell.includes('/gc-brand-system-20260929.css?v=2')) fail('Homepage brand token stylesheet cache-buster is stale')
if (/--gc-(?:ink|navy|navy-2|muted|line)\s*:/.test(brandRoot)) fail('Brand accent stylesheet must not override shared public UI color and border tokens')
else ok('Brand accents stay isolated from shared UI text, muted and border tokens')
if (!['--gc-gold:', '--gc-gold-bright:', '--gc-gold-soft:'].every(token => brandRoot.includes(token))) fail('Premium brand gold tokens are incomplete')
const publicIndex = read('gc-csp-scripts/index-inline-2.js')
const publicBootstrap = read('public-route-bootstrap.js')
const publicRuntime = read('public-runtime-guarantee.js')
const prepaintBootstrap = read('gc-csp-scripts/index-inline-1.js')
const sharedSupabaseModule = read('assets/js/supabase.js')
const runtimeGuard = read('runtime-guard.js')
const authBridgeVersion = '20261120-authfix2'
const authBridgePath = `/production-bridge.js?v=${authBridgeVersion}`
if (!publicShell.includes(`gc-csp-scripts/index-inline-1.js?v=${authBridgeVersion}`) ||
    !productionMiddleware.includes(`const VERSION = '${authBridgeVersion}'`) ||
    !productionMiddleware.includes('src="/production-bridge.js?v=${VERSION}') ||
    !prepaintBootstrap.includes(`script.src = '${authBridgePath}'`) ||
    !sharedSupabaseModule.includes(`const BRIDGE_SRC = '${authBridgePath}'`) ||
    !runtimeGuard.includes(`const BRIDGE = '${authBridgePath}'`)) {
  fail('Production Supabase bridge cache versions must stay aligned across public bootstrap, middleware and operational guards')
} else {
  ok('Supabase Auth bridge uses one fresh cache-busted asset across all application entry points')
}
if (!bridge.includes('https://ahslifnthiwfkmaswjno.supabase.co')) fail('production bridge points at the wrong Supabase project')
if (!/^\[functions\.customer-self\]\s*verify_jwt\s*=\s*true$/m.test(config)) fail('customer-self verify_jwt must remain true')
if (!/^\[functions\.public-health\]\s*verify_jwt\s*=\s*false$/m.test(config)) fail('public-health verify_jwt must remain false')
if (!read('functions/api/ready.js').includes('/functions/v1/public-health')) fail('ready endpoint points at the wrong Supabase health function')

const statusPage = read('system-status.html')
const statusController = read('status-page.js')
if (!statusPage.includes('status-page.js?v=20261022-2') || !['id="overall"', 'id="supabaseHttp"', 'id="refresh"'].every(marker => statusPage.includes(marker))) fail('System Status live health UI/controller is not wired')
if (!statusController.includes("fetch('/api/ready?status='") || !statusController.includes('setInterval(load, 60000)') || !statusController.includes("$('refresh')?.addEventListener('click', load)")) fail('System Status readiness refresh contract is incomplete')
if (statusPage.includes('Verified production stack') || statusPage.includes('<h2>Verified pieces</h2>') || !statusPage.includes('not live-verified')) fail('System Status still presents source notes as live-verified facts')
else ok('System Status distinguishes live readiness from unverified source notes')
if (!bridge.includes('SUPABASE_PUBLISHABLE_KEY')) fail('production bridge publishable key marker missing')
if (!staffLoader.includes("'/gc-staff-final-20260922.js?v=1'")) fail('Staff final mobile navigation JS is not loaded from the authenticated feature loader')
if (staff.includes('staff-reference-mobile-20260922.js?v=') || staff.includes('staff-premium-mobile-20260909.js?v=')) fail('Legacy competing Staff mobile navigation scripts are still loaded')
if (staffLoader.includes('staff-mobile-command-dock.js?v=')) fail('Legacy Staff mobile command dock is still dynamically loaded')
if (!staff.includes('gc-staff-mobile-elegance-20261106.css?v=3') || !staff.includes('gc-accessibility-mobile-20261021.css?v=1')) fail('Staff responsive CSS is not loaded')
if (!publicShell.includes('/gc-production-ui-20260927.css?v=1')) fail('Public production UI layer is not loaded')
if (!staff.includes('gc-staff-dashboard-final-20261103.css?v=2') || !staff.includes('gc-staff-blank-screen-fix-20261107.css?v=3')) fail('Staff production UI layer is not loaded')
if (!customerRuntimeSurface.includes('gc-customer-workspace-elite-20261014.css?v=23')) fail('Unified customer workspace UI layer is not loaded')
if (!customerRuntimeSurface.includes('gc-customer-experience-signature-20261017.css?v=3') || !read('gc-public-customer-style-loader-20261014.js').includes('gc-customer-experience-signature-20261017.css?v=3')) fail('Signature customer experience layer is not loaded last')
if (!read('index.html').includes('gc-homepage-signature-20261016.css?v=12') || !read('index.html').includes('gc-live-mobile-v3.css?v=20261017-2')) fail('Premium mobile homepage style layer is not loaded')
const homeMobileRefinement = read('gc-homepage-signature-20261016.css')
if (!homeMobileRefinement.includes('#gcApp .gc-announcement { display:none!important; }') || !homeMobileRefinement.includes('body .gc-whatsapp-float {display:none!important;}') || !homeMobileRefinement.includes('#gcApp {padding-bottom:0!important;}')) fail('Public mobile UX must compact the header and avoid fixed controls covering content')
else ok('Public mobile UX keeps the header compact and prevents WhatsApp/dock overlap')
if (!customerRuntimeSurface.includes('gc-customer-mobile-dock-20261016.css?v=5') || !customerRuntimeSurface.includes('gc-public-customer-style-loader-20261014.js?v=27')) fail('Customer mobile navigation stylesheet cache-busters are stale')
const premiumHomeStyles = read('gc-homepage-signature-20261016.css')
const premiumCustomerStyles = read('gc-customer-workspace-elite-20261014.css')
const premiumDockStyles = read('gc-customer-mobile-dock-20261016.css')
if (!premiumHomeStyles.includes('body:not(.gc-customer-app) .gc-mobile-dock-v3{display:none!important') || !premiumHomeStyles.includes("url('/assets/gc-air-freight-hero-1440.webp')")) fail('Public mobile layout should avoid overlapping navigation and use the freight hero art')
if (!['gc-air-freight-hero-640.webp','gc-sea-freight-hero-640.webp','gc-land-freight-hero-640.webp'].every(asset => premiumCustomerStyles.includes(asset))) fail('Customer service cards must feature real air, sea and land images')
if (!premiumDockStyles.includes('grid-template-columns:repeat(5,minmax(0,1fr))') || !premiumDockStyles.includes('padding-bottom:calc(136px + env(safe-area-inset-bottom))')) fail('Customer dock must keep five clear icons without covering page content')
else ok('Unified customer workspace UI layer is loaded')
if (!staff.includes('gc-staff-mobile-elegance-20261106.css?v=3') || !staff.includes('gc-staff-dashboard-final-20261103.css?v=2')) fail('Staff shell polish assets are not loaded')
if (!publicShell.includes('/globall-redesign-20260922.js')) fail('active public shell does not load the current experience script')
if (publicShell.includes('gc-csp-scripts/index-inline-2.js')) fail('legacy monolithic public script is still loaded by the active homepage')
if (!publicIndex.includes('functions/v1/public-quote')) fail('active public quote endpoint is not wired')
if (!publicIndex.includes('functions/v1/public-message')) fail('active public message endpoint is not wired')
if (!publicBootstrap.includes('/public-runtime-guarantee.js')) fail('public runtime guarantee is not loaded')
if (!publicRuntime.includes('renderEmergencyShell')) fail('public emergency shell is missing')
if (staff.includes('YOUR_PROJECT_ID') || staff.includes('YOUR_ANON_KEY')) fail('Staff OS still contains placeholder Supabase configuration')

const publicFns = ['public-config','public-message','public-quote','public-pricing','public-track','public-health','staff-directory']
for (const fn of publicFns) {
  const block = new RegExp(`\\[functions\\.${fn}\\][\\s\\S]*?verify_jwt\\s*=\\s*(true|false)`).exec(config)
  if (!block) fail(`missing explicit verify_jwt setting for ${fn}`)
  else if (block[1] !== 'false') fail(`${fn} must be publicly callable`)
}
if (!failures) ok('Public function JWT posture is explicit')
const customerPortalLogin = read('gc-csp-scripts/customer-portal-inline-20261017.js')
const customerAccountEntry = read('gc-account-entry.js')
if (!customerPortalLogin.includes('/functions/v1/customer-gc-login') || !customerPortalLogin.includes('sb.auth.setSession')) fail('Customer portal must authenticate GC codes via customer-gc-login and persist the returned session')
else ok('GC-code sign-in uses the dedicated Edge Function and stores the Supabase session')
const customerClientBootstrap = customerPortalLogin.slice(0, customerPortalLogin.indexOf('const customerApi'))
if (!customerClientBootstrap.includes('window.gcSupabase?.auth') ||
    !customerClientBootstrap.includes('window.sb?.auth') ||
    !customerClientBootstrap.includes('window.supabase.createClient') ||
    (customerClientBootstrap.match(/createClient\(/g) || []).length !== 1) {
  fail('Customer Portal must reuse the shared production Supabase client instead of creating a parallel Auth session')
} else {
  ok('Customer Portal reuses one shared Supabase Auth client')
}
if (!bridge.includes('window.__gcSupabaseAuthStateListenerInstalled') ||
    !bridge.includes('window.gcSupabase.auth.onAuthStateChange((event,session)=>publishAuthState(event,session))')) {
  fail('Production bridge must subscribe to Auth state even when another script created the shared client first')
} else {
  ok('Production bridge installs one Auth-state listener after shared client bootstrap')
}
if (!customerAccountEntry.includes("email.setAttribute('type', 'text')")) fail('Customer login identifier must accept GC codes without email-type validation')
else ok('Customer login input accepts GC codes')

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
if (!staffV5Entry.includes('staff-os-entry-loader-20261124.js?v=20261205-tab-watchdog-2') ||
    !staffV5Loader.includes('staff-os-v5-20261017.js') ||
    !productionMiddleware.includes("new URL('/staff-os-v5', requestUrl)") ||
    !read('supabase/functions/staff-auth-verify/index.ts').includes(".eq('id', user.id)")) {
  fail('Staff entry must use the single canonical V5 login and protected Staff identity verification')
} else {
  ok('Staff entry uses the single canonical V5 login and protected Staff identity verification')
}
if (!productionMiddleware.includes("requestPath === '/vendor/supabase.js'") ||
    !productionMiddleware.includes('@supabase/supabase-js@2.120.0/dist/umd/supabase.js') ||
    !staffV5Loader.includes("'/vendor/supabase.js?v=20261203-staff-local-sdk-1'")) {
  fail('Staff OS must load its pinned Supabase UMD SDK from the same origin before using external CDN fallbacks')
} else {
  ok('Staff OS Supabase SDK has a pinned same-origin runtime path and CDN fallbacks')
}
const staffV5Script = read('staff-os-v5-20261017.js')
if (!staffV5Script.includes('function clearStaffLoginOverlays()') || !staffV5Script.includes('gcStaffMobileBackdrop') || !staffV5Script.includes('mobileDock.hidden = true') || staffV5Script.includes("'#gcStaffMobileDock','.gc-staff-mobile-dock'") || !read('gc-staff-login-keyboard-20261127.css').includes('gc-staff-login-active')) fail('Staff login must close stale mobile backdrops while preserving the authenticated mobile dock');
else ok('Staff login closes stale mobile backdrops and preserves the five authenticated dock controls');
if (!staffV5Script.includes('login-hint') || !staffV5Script.includes('هەژماری چالاکی Staff') || !staffV5Script.includes('invalid login credentials') || !staffV5Script.includes('if (!email)')) fail('Staff login must explain example email and show actionable authentication errors');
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
const staffUnifiedStyles = read('gc-staff-ui-refinement-20261019-v4.css')
const staffV5EnhancementLoader = read('staff-os-v5-enhancement-loader-20261017.js')
const staffMobileDock = read('gc-staff-mobile-dock-20261016.js')
const staffWorkspaceCss = read('gc-staff-live-workspace-20261019.css')
const staffRedesignCss = read('gc-staff-operations-redesign-20261022.css')
const staffCommandDeckCss = read('gc-staff-command-deck-20261023.css')
const staffMobileFinanceFix = read('gc-staff-mobile-finance-fix-20261120.css')
if (!legacyStaffHtml.includes('gc-staff-mobile-finance-fix-20261120.css?v=1') || !staff.includes('gc-staff-mobile-finance-fix-20261120.css?v=1') || !staffV5EnhancementLoader.includes("'\/gc-staff-mobile-finance-fix-20261120.css?v=1'")) fail('Staff mobile finance readability and drawer correction must load on both Staff entry points and after V5 bridges')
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
if (!staffWorkspaceCss.includes('unicode-bidi: isolate') ||
    !staffCommandDeckCss.includes('grid-template-columns:repeat(2') ||
    !staff.includes('gc-staff-dashboard-final-20261103.css?v=2') ||
    !staff.includes('gc-staff-mobile-elegance-20261106.css?v=3')) {
  fail('Staff mobile dashboard must use the final compact card layout as the last-loaded workspace layer')
} else {
  ok('Staff mobile dashboard final layout is pinned after legacy CSS layers')
}
if (!staffV5Script.includes('<bdi dir="ltr">${money(income)}</bdi>') ||
    !staffV5Script.includes('<bdi dir="ltr">${number(x.count)} shipment') ||
    !staffV5Script.includes('class="mono" dir="ltr"><bdi dir="ltr">${esc(l.target_id')) {
  fail('Staff dashboard must isolate currencies, route totals and audit IDs from RTL text')
} else {
  ok('Staff dashboard values use explicit LTR/RTL isolation')
}
if (!publicShell.includes('gc-accessibility-mobile-20261021.css?v=1') || !staff.includes('gc-accessibility-mobile-20261021.css?v=1')) fail('Accessibility mobile viewport styles must be loaded by public and Staff OS shells');
else ok('Public and Staff OS load the short-viewport accessibility repair');
if (!publicShell.includes('id="gcMobileMenu"') || !publicShell.includes('aria-controls="gcMobileMenu"') || !publicShell.includes('aria-expanded="false"') || !publicShell.includes('role="navigation"') || !read('globall-redesign-20260922.js').includes("event.key === 'Escape'") || !read('globall-redesign-20260922.js').includes("setMobileMenuOpen(false, true)")) fail('Public mobile navigation needs accessible state, landmark, Escape close and focus restoration');
else ok('Public mobile navigation exposes state and keyboard dismissal');
if (!staffV5Script.includes('Globall Cloud Staff') || !staffV5Script.includes('document.title') || !read('gc-staff-land-manifest-20261018.js').includes("document.title='مانيفێستی دوبەی — Globall Cloud Staff'")) fail('Staff console document title must track the active view');
else ok('Staff document title follows the active panel and land manifest');

if (!staff.includes('gc-staff-mobile-elegance-20261106.css?v=3') || !staff.includes('gc-staff-dashboard-final-20261103.css?v=2') || !staff.includes('staff-os-entry-loader-20261124.js?v=20261205-tab-watchdog-2') || !staff.includes('data-gc-staff-entry-loader="1"></script>') || !staffEntryLoader.includes("const CONTROLLER = '/staff-os-v5-20261017.js?v=20261205-tab-watchdog-2'") || !staff.includes('staff-os-v5-enhancement-loader-20261017.js?v=20261203-asset-timeout-priority-1') || !staff.includes('<body class="gc-staff-os-shell') || !staffV5EnhancementLoader.includes("'/gc-staff-command-deck-20261023.css?v=20261120-2'")) fail('Staff OS entry loader, final responsive design layer, cache-busted mobile dock, or scoped shell is missing')
else ok('Staff OS loads the scoped command-system design layer')

if (!staff.includes('<script src="https://cdn.jsdelivr.net/npm/qrcode@1.5.1/build/qrcode.min.js" defer data-gc-qrcode="1"></script>') || !staff.includes('<script src="https://cdn.jsdelivr.net/npm/jsbarcode@3.11.6/dist/JsBarcode.all.min.js" defer data-gc-jsbarcode="1"></script>')) fail('Staff QRCode and barcode libraries must use valid browser bundles and deterministic deferred loading')
else ok('Staff QRCode and barcode libraries use valid deferred browser bundles')

const trackingIntake = read('gc-staff-tracking-intake.js');
const trackingCustomerSearch = read('supabase/functions/account-admin/index.ts');
const trackingReceiptBackend = read('supabase/functions/warehouse-receiving/index.ts');
if (!staffLoader.includes("'/gc-staff-tracking-intake.js?v=20261127-3'") ||
    !legacyStaffHtml.includes('gc-staff-tracking-intake.js?v=20261127-3') ||
    !trackingIntake.includes('BrowserMultiFormatReader') ||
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
if (!staff.includes('<script async src="/staff-os-boot-watchdog-20261124.js?v=3" data-gc-staff-boot-watchdog="1"></script>') ||
    !staffVisualQuality.includes('.gc-boot-watchdog-actions') ||
    !staffBootWatchdog.includes('window.setTimeout(renderRecovery, 45000)') ||
    !staffBootWatchdog.includes('gc-boot-watchdog-actions')) fail('Staff OS boot watchdog must load independently, be styled and preserve existing recovery UI')
else ok("Staff OS has an independent 45-second boot recovery watchdog, longer than the entry loader's 40-second fail-safe")
const staffPreferences = read('gc-staff-preferences-20261003.js')
if (!staffLoader.includes("'/gc-staff-preferences-20261003.js?v=3'") || !staffPreferences.includes('root.dataset.staffTheme = next') || !staffPreferences.includes('root.dataset.gcTheme = next') || !staffPreferences.includes("current === 'light' ? 'dark' : 'light'")) fail('Staff light/dark toggle must synchronize every theme selector and persist a reversible toggle')
else ok('Staff light/dark toggle synchronizes legacy and current theme selectors')
if (!read('gc-staff-live-workspace-20261019.css').includes('Locale-safe operations data and consistent dark/light workspace surfaces (v3).') || !read('gc-staff-live-workspace-20261019.css').includes('unicode-bidi: isolate') || !read('gc-staff-live-workspace-20261019.css').includes('html[data-gc-theme="dark"] body.gc-staff-os-shell #app .table-wrap') || !read('gc-staff-live-workspace-20261019.css').includes('html[data-gc-theme="dark"] body.gc-staff-os-shell .modal') || !read('gc-staff-live-workspace-20261019.css').includes('GC-STAFF-CONTROL-TOWER-PREMIUM-LAYER-V4')) fail('Staff workspace must support dark tables/dialogs and RTL/LTR data');
else ok('Staff workspace supports dark table/dialog surfaces and RTL/LTR data')
if (!staffV5Script.includes("storageKey: 'gc-staff-os-auth-v5-ahslifnthiwfkmaswjno'")) fail('Staff authentication storage must be isolated from customer portal sessions')
else ok('Staff and customer auth sessions use separate browser storage keys')
if (!staffV5Script.includes('async function getSessionSafely') || !staffV5Script.includes('await getSessionSafely()') || !staffV5Script.includes('const deadline =') || !staffV5Script.includes('await deadline(') || !staffV5Script.includes('TAB_TIMEOUT_MS')) fail('Staff session, API, and tab reads must be time-bounded to prevent an infinite dashboard loader')
else ok('Staff session, API, and tab reads are time-bounded and cannot leave the dashboard loading forever')
if (!staffV5Script.includes('const dashboardFeeds =') || !staffV5Script.includes('const settledFeeds = await Promise.allSettled') || !staffV5Script.includes('settledFeeds.slice(0, dashboardFeeds.length)')) fail('Staff overview feeds and optional outbox probe must resolve in one parallel batch')
else ok('Staff overview data feeds and optional outbox probe load in parallel')
if (!staffV5Script.includes('const customerBridgePanel =') || !staffV5Script.includes('${customerBridgePanel}') || !staffV5Script.includes('CUSTOMER WORKSPACE · SHARED DATA')) fail('Staff overview must expose the live customer workspace integration panel')
else ok('Staff overview exposes customer account linkage and portal access')
if (!staffLoader.includes("'/gc-staff-customer-bridge-20261019.js?v=1'") || !staffCustomerBridgeScript.includes("SUPABASE_URL + '/functions/v1/account-admin'") || !staffCustomerBridgeScript.includes('identity_verified: true') || !staffCustomerBridgeScript.includes('confirmed_gc_code: confirmedCode') || !staffCustomerBridgeScript.includes('event.stopImmediatePropagation()')) fail('Staff customer-account bridge must call the protected Super Admin binding workflow with explicit identity checks')
else ok('Staff customer-account bridge delegates to the protected account-admin workflow with explicit identity checks')
if (!staffUnifiedStyles.includes('.gc-customer-bridge-panel') || !staffUnifiedStyles.includes('.gc-customer-bind-modal') || !staffUnifiedStyles.includes('@media (max-width: 760px)')) fail('Staff and customer workspaces must share responsive bridge and identity-linking styles')
else ok('Staff and customer workspace bridge styling is responsive and unified')
if (!staffV5Script.includes('receiptGpsBtn') || !staffV5Script.includes('navigator.geolocation.getCurrentPosition') || !staffV5Script.includes('name="photo_taken_at"') || !staffV5Script.includes('name="location_captured_at"')) fail('Staff warehouse intake must capture photo and GPS evidence with user consent')
else ok('Staff warehouse intake captures consent-based GPS and evidence timestamps')
if (!staffV5Script.includes('r.account_linked') || !staffV5Script.includes('customerAccountLinked') || !staffV5Script.includes('openReceiptCustomer')) fail('Warehouse receipt details must show login-link state and open its owner record')
else ok('Warehouse receipt details show account state and open the owning customer record')

const warehouseReceivingSource = read('supabase/functions/warehouse-receiving/index.ts')
const warehouseNotifySource = read('supabase/functions/warehouse-notify/index.ts')
const warehouseReceiptCartonsMigration = read('supabase/migrations/20261017185000_warehouse_receipt_cartons.sql')
const warehousePhotoBucketMigration = read('supabase/migrations/20261017195000_harden_warehouse_receipt_photo_bucket.sql')
const customerCartonManifestScript = read('gc-customer-carton-manifest-20261017.js')
const customerCartonManifestStyles = read('gc-customer-carton-manifest-20261017.css')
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
const customerReceiptUiSource = read('gc-csp-scripts/customer-portal-inline-20261017.js')
const realtimeSource = read('gc-realtime-notifications-20261003.js')
if (!warehouseReceivingSource.includes('async function queueReceiptNotifications') || !warehouseReceivingSource.includes('submittedBatchCode') || !warehouseReceivingSource.includes('warehouse.receipt.created')) fail('Warehouse intake must link each GC receipt, use a unique batch, and audit the intake')
else ok('Warehouse intake has unique batches, customer linkage, and an audit record')
if (!warehouseNotifySource.includes('async function queueOutboxChannel') || !warehouseNotifySource.includes("['failed','cancelled'].includes") || !warehouseNotifySource.includes("timeZone: 'Asia/Baghdad'")) fail('Warehouse notifications must be idempotent, retry failed queue items, and use Erbil time')
else ok('Warehouse notification queue supports safe retries and local timestamps')
if (!customerSelfWarehouseSource.includes('secureWarehouseReceiptPhotos') || !customerSelfWarehouseSource.includes('createSignedUrls(paths, WAREHOUSE_RECEIPT_SIGNED_URL_TTL)') || !customerSelfWarehouseSource.includes('receipts:customerReceipts')) fail('Customer-self must sign private warehouse evidence URLs for the owner account')
else ok('Customer receipt evidence is owner-scoped and uses signed image URLs')
if (!customerReceiptUiSource.includes('warehouse-receipt-evidence') || !customerReceiptUiSource.includes('notification-open-action') || !customerReceiptUiSource.includes('item.photo_taken_at')) fail('Customer portal must show receipt evidence details and the notification action')
else ok('Customer portal displays warehouse location, timestamp, image evidence, and action links')
if (!customerRuntimeSurface.includes('gc-realtime-notifications-20261003.js?v=7') || !realtimeSource.includes("page === '/' && Boolean(document.querySelector('#gcCustomerWorkspace'))")) fail('Root customer workspace must load the real-time notification bridge')
else ok('Root customer workspace subscribes to real-time account notifications')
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
if (!read('customer-portal.html').includes("window.location.replace('/#auth')") || read('customer-portal.html').includes('gc-csp-scripts/customer-portal-inline-1.js')) fail('Legacy customer portal must redirect to the unified customer entry')
else ok('Legacy customer portal redirects to the unified customer entry')
if (!read('functions/_middleware.js').includes('gc-account-entry.js?v=20261014-1')) fail('Customer GC login helper cache-buster is stale')
const customerGcLogin = read('supabase/functions/customer-gc-login/index.ts')
if (!customerGcLogin.includes('consume_public_message_rate_limit') || !customerGcLogin.includes('MAX_LOGIN_REQUESTS_PER_IP = 40') || !customerGcLogin.includes('MAX_LOGIN_REQUESTS_PER_IP_CODE = 8') || !customerGcLogin.includes('MAX_LOGIN_REQUESTS_PER_GC_CODE = 12') || !customerGcLogin.includes('originAllowed(req)')) fail('GC-code login must apply network/code rate limits and origin validation')
else ok('GC-code login applies server-side attempt limits and origin validation')
const unifiedCustomerAuth = read('gc-csp-scripts/customer-portal-inline-20261017.js')
const unifiedCustomerController = read('gc-unified-customer-experience-20261016.js')
if (!customerRuntimeSurface.includes('gc-unified-customer-experience-20261016.js?v=20261017-1') || !unifiedCustomerController.includes("const normalizeHash =") || !unifiedCustomerController.includes("hash = hash || '#auth'") || !unifiedCustomerController.includes("verifyExistingSession(hash === '#auth'")) fail('Unified root must open customer mode and normalize its starting route')
else ok('Root opens the unified customer workspace and guards authenticated sections')
if (!unifiedCustomerController.includes("const legacyRoutes = {") || !unifiedCustomerController.includes("'#public':'#overview'") || !unifiedCustomerController.includes("'#services':'#gcCustomerRouteOverview'") || !unifiedCustomerController.includes("'#request':'#newRequest'") || !unifiedCustomerController.includes("'#track':'#shipmentsSection'") || !unifiedCustomerController.includes("'#contact':'#support'")) fail('Legacy marketing routes must map into customer console views')
else ok('Legacy homepage actions map into the customer console')
if (unifiedCustomerController.includes('const syncPublicPageRoute =') || unifiedCustomerController.includes('setPublicMode')) fail('Obsolete public homepage route controller must be removed')
else ok('Legacy public home mode is not rendered by the unified shell')
if (!customerRuntimeSurface.includes('gc-csp-scripts/customer-portal-inline-20261017.js?v=20261128-mobile-global-scope-fix1')) fail('Unified customer login cache-buster is stale')
if (!customerPortalLogin.includes("if (billedKpi) billedKpi.textContent = formatBuckets(billed);") || !customerPortalLogin.includes("$('trackBtn')?.addEventListener") || !customerPortalLogin.includes("$('quoteBtn')?.addEventListener")) fail('Customer dashboard loading must tolerate optional finance and home-action elements')
else ok('Customer dashboard loading tolerates optional finance and home-action elements')
const customerSubmitHandlers = unifiedCustomerAuth.match(/\$\('authForm'\)\??\.addEventListener\('submit'/g) || []
if (customerSubmitHandlers.length !== 1 || !unifiedCustomerAuth.includes("$('authForm').addEventListener('submit', async (event) => {") || !unifiedCustomerAuth.includes('event.preventDefault();') || unifiedCustomerAuth.includes("$('signIn').click();")) fail('Customer login must use exactly one submit handler without programmatic resubmission')
else ok('Customer login form submits once and prevents native navigation')
const unifiedShell = read('index.html')
const unifiedController = read('gc-unified-customer-experience-20261016.js')
const customerStyleLoader = read('gc-public-customer-style-loader-20261014.js')
if (!unifiedShell.includes('<body class="gc-public-site"') || !unifiedShell.includes('<div class="gc-app" id="gcApp">') || !unifiedShell.includes('<div id="gcCustomerWorkspace" data-gc-unified-customer="1">') || !unifiedShell.includes('<div id="auth" class="app-modal">') || unifiedShell.includes('<nav class="gc-mobile-dock-v3"')) fail('Root must expose the public-first unified customer workspace without the obsolete public dock')
else ok('Root exposes the public-first unified customer workspace without a duplicate public dock')
const customerShellToolbarStart = unifiedShell.indexOf('<section class="workspace-toolbar"')
const customerShellToolbarEnd = unifiedShell.indexOf('</section>', customerShellToolbarStart)
const customerShellToolbar = customerShellToolbarStart >= 0 && customerShellToolbarEnd >= 0 ? unifiedShell.slice(customerShellToolbarStart, customerShellToolbarEnd) : ''
const customerSettingsHub = read('gc-settings-hub.js')
if (!customerShellToolbar || customerShellToolbar.includes('data-dashboard-theme') || customerShellToolbar.includes('data-dashboard-language') || !customerSettingsHub.includes('id="gcSettingsTheme"') || !customerSettingsHub.includes('id="gcSettingsLanguage"')) fail('Language and appearance preferences must live only inside the dedicated Settings section')
else ok('Personal language and appearance preferences are available only inside Settings')
const customerPreferencesRuntime = read('gc-dashboard-preferences-20261003.js')
const mobileDockTabs = (unifiedShell.match(/data-dock-tab="(home|shipments|requests|notifications|settings)"/g) || [])
if (mobileDockTabs.length !== 5 || !customerRuntimeSurface.includes('gc-dashboard-preferences-20261003.js?v=20261017-5') || !customerPreferencesRuntime.includes("'#support':'requests'") || !customerPreferencesRuntime.includes("requestedKey === 'support' ? 'requests'") || customerPreferencesRuntime.includes("support: ['support']")) fail('Customer navigation must keep exactly five tabs and open support as a Requests subview')
else ok('Customer navigation keeps five primary tabs with a focused Support subview')
const customerRequestUi = read('gc-customer-request-20261003.js')
const customerQuoteController = read('gc-csp-scripts/customer-portal-inline-20261017.js')
const requestFormStart = unifiedShell.indexOf('id="newRequest"')
const requestFieldsHtml = requestFormStart >= 0 ? unifiedShell.slice(requestFormStart, unifiedShell.indexOf('</form>', requestFormStart)) : ''
if (!customerRequestUi.includes("const form = $('customerRequestForm')") || !customerRequestUi.includes('volumeInput.required = isSea') || !customerRequestUi.includes('volume_cbm: volume') || !customerRequestUi.includes("const volumeValid = mode === 'sea'")) fail('Customer shipment requests must collect CBM for sea freight and submit valid measurement units')
else ok('Customer shipment requests handle sea CBM and air/land kilograms')
if (!customerRuntimeSurface.includes('gc-csp-scripts/customer-portal-inline-20261017.js?v=20261128-mobile-global-scope-fix1') || !customerQuoteController.includes('const syncQuoteMeasurements = () =>') || !customerQuoteController.includes('volume.required = isSea') || !customerQuoteController.includes('volume_cbm: volume') || !customerQuoteController.includes("const quantityValid = transportMode === 'sea'")) fail('Customer quotes must enforce the server quantity rule and submit null-safe weight/volume values')
else ok('Customer quotes enforce sea CBM versus air/land weight before submission')

const privateCargoPhotoRequest = read('gc-customer-request-20261003.js')
const privateCargoPhotoBackend = read('supabase/functions/customer-self/index.ts')
const privateCargoPhotoAdmin = read('supabase/functions/account-admin/index.ts')
const privateCargoPhotoStaff = read('staff-os-v5-20261017.js')
const privateCargoPhotoMigration = read('supabase/migrations/20261017130000_restrict_customer_request_photo_uploads.sql')
if (!privateCargoPhotoRequest.includes("storage?.from?.('customer-request-photos')") || !privateCargoPhotoRequest.includes('cargo_image_path: uploadedPath') || !privateCargoPhotoRequest.includes("remove?.([uploadedPath])")) fail('Customer shipment photos must upload privately, attach their path, and clean up rejected uploads')
else ok('Customer shipment requests upload optional private cargo photos')
if (!privateCargoPhotoBackend.includes("const CARGO_PHOTO_BUCKET = 'customer-request-photos'") || !privateCargoPhotoBackend.includes('cargo_image_path: cargoImagePath') || !privateCargoPhotoBackend.includes('pathParts[0] !== user.id') || !privateCargoPhotoBackend.includes('size > CARGO_PHOTO_MAX_BYTES')) fail('Customer backend must enforce cargo photo ownership and size')
else ok('Customer backend verifies private cargo photo ownership and size')
if (!privateCargoPhotoAdmin.includes('request_type,cargo_country,cargo_description,cargo_image_path') || !privateCargoPhotoStaff.includes('createSignedUrl(q.cargo_image_path, 300)') || !privateCargoPhotoStaff.includes('data-request-photo')) fail('Staff must see request metadata and preview private images through short-lived signed URLs')
else ok('Staff request inbox can preview private cargo photos through temporary URLs')
if (!privateCargoPhotoMigration.includes('file_size_limit = 10485760') || !privateCargoPhotoMigration.includes('allowed_mime_types')) fail('Private customer-photo bucket must enforce 10MB and image MIME limits')
else ok('Private customer-photo bucket enforces size and image MIME limits')



if (!unifiedController.includes("'#public':'#overview'") || !unifiedController.includes("'#services':'#gcCustomerRouteOverview'") || !unifiedController.includes("'#request':'#newRequest'") || !unifiedController.includes("'#contact':'#support'")) fail('Legacy marketing routes must map into customer console views')
if (!customerStyleLoader.includes('function ensureHomeDock() { return; }') || customerStyleLoader.includes('dock.innerHTML')) fail('Legacy public dock injector must remain disabled')
if (!read('gc-customer-workspace-elite-20261014.css').includes('body.gc-customer-app #gcWhatsAppFloat') || !read('gc-customer-workspace-elite-20261014.css').includes('body.gc-customer-app .gc-whatsapp-float')) fail('Floating marketing WhatsApp bubble must not overlap customer app navigation')
if (!customerRuntimeSurface.includes('gc-unified-customer-experience-20261016.js?v=20261017-1') || !customerRuntimeSurface.includes('gc-customer-workspace-elite-20261014.css?v=23') || !customerRuntimeSurface.includes('gc-customer-experience-signature-20261017.css?v=3') || !customerRuntimeSurface.includes('gc-public-customer-style-loader-20261014.js?v=27') || !customerRuntimeSurface.includes('gc-csp-scripts/customer-portal-inline-20261017.js?v=20261128-mobile-global-scope-fix1')) fail('Customer-first app shell cache references are stale')
else ok('Customer-first app shell loads current assets')
if (!customerStyleLoader.includes('document.head.appendChild(link)') || customerStyleLoader.includes('document.body.appendChild(link)')) fail('Public override stylesheets must remain in document.head for WebKit compatibility')
else ok('Public and customer override stylesheets stay in document.head for WebKit compatibility')
const customerGcRegister = read('supabase/functions/customer-gc-register/index.ts')
const supabaseConfig = read('supabase/config.toml')
const legacyLoginPage = read('login.html')
const legacyRegisterPage = read('register.html')
const legacyAccessPage = read('customer-access.html')
const legacyPortalPage = read('customer-portal.html')
const legacyAuthRedirects = read('_redirects')
if (customerGcRegister.includes('SUPABASE_SERVICE_ROLE_KEY') || customerGcRegister.includes('createUser(') || customerGcRegister.includes('register_customer_with_gc') || !customerGcRegister.includes('CUSTOMER_REGISTRATION_DISABLED')) fail('Public customer registration must be disabled and must not create Auth users')
else ok('Public customer registration endpoint is retired without service-role account creation')
if (!supabaseConfig.includes('[functions.customer-gc-register]\nverify_jwt = true')) fail('Retired customer registration endpoint must require a valid JWT at the gateway')
else ok('Retired customer registration requires JWT verification')
if (!supabaseConfig.includes('[functions.customer-gc-login]\nverify_jwt = false') || !read('supabase/functions/customer-gc-login/index.ts').includes('signInWithPassword')) fail('GC-code customer login must remain available through its rate-limited credential flow')
else ok('GC-code login remains available through the dedicated credential flow')
for (const [label, page] of [['login.html', legacyLoginPage], ['register.html', legacyRegisterPage], ['customer-access.html', legacyAccessPage], ['customer-portal.html', legacyPortalPage]]) {
  if (!page.includes("window.location.replace('/#auth')") || page.includes('customer-gc-register')) fail(`Legacy ${label} must route to the unified customer entry without a separate auth flow`)
  else ok(`Legacy ${label} routes to the unified customer entry`)
}
for (const route of ['/login /#auth 302','/login/ /#auth 302','/login.html /#auth 302','/register /#auth 302','/register/ /#auth 302','/register.html /#auth 302','/customer-access /#auth 302','/customer-access/ /#auth 302','/customer-access.html /#auth 302']) {
  if (!legacyAuthRedirects.includes(route)) fail(`Legacy auth redirect missing: ${route}`)
}
if (!failures) ok('Legacy auth routes converge on the single customer page')
if (!read('tests/validate.mjs').includes('public customer registration endpoint is retired')) fail('Repository validator must guard against reintroducing public customer registration')
else ok('Repository validation guards the retired public registration endpoint')



if (!staffEntryLoader.includes("const CONTROLLER = '/staff-os-v5-20261017.js?v=20261205-tab-watchdog-2'") || !staffEntryLoader.includes('await loadSdk()') || !staffEntryLoader.includes('await loadScript(CONTROLLER, 10000, null)') || !staff.includes('staff-os-entry-loader-20261124.js?v=20261205-tab-watchdog-2" defer')) fail('Staff structured cargo editor controller is not loaded through the deterministic deferred entry loader')

const mobileLoader = read('staff-os-v5-enhancement-loader-20261017.js')
if (!mobileLoader.includes("'/gc-staff-mobile-dock-20261016.js?v=8'")) fail('Staff V5 must load the single mobile dock from its authenticated-shell enhancement loader')
if (!staff.includes('staff-os-v5-enhancement-loader-20261017.js?v=20261203-asset-timeout-priority-1')) fail('Staff enhancement loader cache-buster is stale')
if (!staff.includes('data-gc-mobile-dock-preload="1"') || !staff.includes('/gc-staff-mobile-dock-20261016.css?v=5')) fail('Mobile dock CSS must be preloaded before the app initializes')
if (mobileLoader.indexOf("'/gc-staff-mobile-dock-20261016.js?v=8'") > mobileLoader.indexOf("'/staff-os-v5-shipment-create-fix.js?v=20260912-2'")) fail('Mobile navigation must initialize before optional staff bridges')
if (!mobileLoader.includes("'/gc-staff-command-deck-20261023.css?v=20261120-2'") || !mobileLoader.includes("loadStyle('/gc-staff-command-deck-20261023.css?v=20261120-2')") || !mobileLoader.includes("loadStyle('/gc-staff-mobile-elegance-20261106.css?v=3')") && !staff.includes('gc-staff-mobile-elegance-20261106.css?v=3')) fail('Staff responsive dock and final refinement cascade are missing')
const staffMobile = read('gc-staff-mobile-dock-20261016.css')
if (!staffMobile.includes('#app .customer-control-hero') || !staffMobile.includes('#app .customer-control-kpis') || !staffMobile.includes('#app .customer-control-toolbar')) fail('Staff Customer 360 workspace styles are incomplete')
if (!staffMobile.includes('#app .customer-control-table tbody>tr') || !staffMobile.includes('td:before{content:attr(data-label)')) fail('Staff customer rows must reflow into readable mobile cards')
if (!staffMobile.includes('@media (max-width: 760px)') || !staffMobile.includes('@media (max-width: 390px)')) fail('Staff customer responsive breakpoints are missing')

const operationsApi = read('supabase/functions/operations-v4/index.ts');
if (!operationsApi.includes(".range(offset,offset+safePageSize-1)") || !operationsApi.includes("{count:'exact'}") || !operationsApi.includes('page_size:safePageSize') || !operationsApi.includes('has_more:offset+items.length')) fail('Staff shipment API must provide a counted, bounded pagination contract');
if (!operationsApi.includes('pageRaw') || !operationsApi.includes('pageSizeRaw') || !operationsApi.includes("Math.min(500,pageSizeRaw)")) fail('Staff shipment API must validate requested page and cap page size');
const cargoUi = read('staff-os-v5.js')
if (!cargoUi.includes("ops('shipments', 'page=1&page_size=100')") || !cargoUi.includes('loadMoreShipments') || !cargoUi.includes('shipmentPager') || !cargoUi.includes('next.has_more')) fail('Staff shipment workspace must load more records without replacing previously loaded shipments');
const cargoControl = read('supabase/functions/staff-shipment-control/index.ts')
const cargoCreate = read('supabase/functions/staff-shipment-v5/index.ts')
const cargoCss = read('gc-shipment-detail-20261016.css')
if (!staff.includes('/gc-shipment-detail-20261016.css?v=3')) fail('Structured cargo editor CSS cache-buster is missing')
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

const customerWarehouseHtml = read('index.html')
const customerWarehouseCss = read('gc-customer-warehouse-evidence-20261017.css')
const customerWarehouseReceiving = read('supabase/functions/warehouse-receiving/index.ts')
const customerWarehouseNotify = read('supabase/functions/warehouse-notify/index.ts')
const dubaiOnlyWarehouseNotificationMigration = read('supabase/migrations/20261022183500_dubai_only_warehouse_customer_notifications.sql')
const customerSelfSourceForReceiptEvidence = read('supabase/functions/customer-self/index.ts')
if (!customerWarehouseHtml.includes('id="receipts"') || !customerRuntimeSurface.includes('gc-customer-warehouse-evidence-20261017.css?v=6')) fail('Customer portal must render a dedicated warehouse receipt evidence panel')
else ok('Customer portal has a styled warehouse receipt evidence destination')
if (!customerWarehouseCss.includes('.warehouse-receipt-evidence') || !customerWarehouseCss.includes('.receipt-photo')) fail('Customer warehouse evidence responsive styles are incomplete')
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
const cartonManifestCustomerUi = read('gc-customer-carton-manifest-20261017.js')
const cartonManifestStaffTools = read('gc-staff-carton-tools-20261017.js')
if (!cartonManifestMigration.includes('CREATE TABLE IF NOT EXISTS public.warehouse_receipt_cartons') || !cartonManifestMigration.includes('ENABLE ROW LEVEL SECURITY') || !cartonManifestMigration.includes('REVOKE ALL ON TABLE public.warehouse_receipt_cartons FROM PUBLIC, anon, authenticated')) fail('Individual carton manifest must be RLS-protected from direct public/authenticated table access')
else ok('Individual carton manifest schema and direct access restrictions are present')
if (!cartonManifestReceiving.includes('ensureReceiptCartons') || !cartonManifestReceiving.includes('carton_code') || !cartonManifestReceiving.includes('Shipment') || !cartonManifestReceiving.includes('cartons_linked')) fail('Warehouse intake must record per-carton codes and guard shipment ownership')
else ok('Warehouse intake records each carton and returns explicit shipment-link status')
if (!cartonManifestCustomerSelf.includes("from('warehouse_receipt_cartons')") || !cartonManifestCustomerSelf.includes(".eq('customer_directory_id', customer.id)") || !cartonManifestCustomerSelf.includes('cartonsByReceipt.get(String(receipt.id))')) fail('Customer self API must scope carton rows to the signed-in GC owner')
else ok('Customer self API scopes carton manifests to the owning customer directory')
if (!cartonManifestNotify.includes('carton_codes: cartonCodes') || !cartonManifestNotify.includes('cartonSummary') || !cartonManifestReceiving.includes('carton_codes:cartonCodes')) fail('Warehouse notification payload must include unique carton labels')
else ok('In-app and external notification payloads include individual carton codes')
if (!cartonManifestCustomerUi.includes('gc:customer-loaded') || !cartonManifestCustomerUi.includes('warehouse-carton-manifest') || !cartonManifestCustomerUi.includes('textContent')) fail('Customer portal must render the per-carton manifest safely')
else ok('Customer portal renders individual carton codes from its customer-scoped payload')
if (!cartonManifestStaff.includes('warehouse-carton-manifest-card') || !cartonManifestStaffTools.includes('CODE128') || !staffLoader.includes("'/gc-staff-carton-tools-20261017.js?v=2'")) fail('Staff carton detail and printable barcode tools are missing')
else ok('Staff console exposes carton details and Code 128 label printing')
if (!customerRuntimeSurface.includes('gc-customer-carton-manifest-20261017.css?v=1') || !customerRuntimeSurface.includes('gc-customer-carton-manifest-20261017.js?v=1')) fail('Public customer page must load the individual carton manifest UI and styles')
else ok('Customer portal loads the carton manifest UI and responsive styles')
if (!customerRuntimeSurface.includes('gc-customer-experience-signature-20261017.css?v=3') || !customerRuntimeSurface.includes('gc-csp-scripts/customer-portal-inline-20261017.js?v=20261128-mobile-global-scope-fix1')) fail('Dubai receipt alert CSS/JS assets must use fresh immutable-cache URLs')
else ok('Dubai receipt alert assets use cache-busted URLs')
if (!privateCargoPhotoStaff.includes('const roleLocation={warehouse_china:\'China\',warehouse_uae:\'Dubai\',warehouse_erbil:\'Erbil\'}') || !privateCargoPhotoStaff.includes('const branchScopedLocation=branchLocation[staffBranch]') || !privateCargoPhotoStaff.includes('roleLocation[staffRole]')) fail('Staff receipt form must limit branch-scoped warehouse staff to their authorized location')
else ok('Warehouse receipt location options respect branch-scoped staff roles')

const dubaiReceiptDispatch = read('supabase/functions/notification-dispatch/index.ts')
const dubaiReceiptReceiving = read('supabase/functions/warehouse-receiving/index.ts')
const dubaiReceiptNotify = read('supabase/functions/warehouse-notify/index.ts')
const dubaiReceiptStaff = read('staff-os-v5-20261017.js')
const dubaiReceiptCustomerUi = read('gc-csp-scripts/customer-portal-inline-20261017.js')
const dubaiReceiptCustomerSelf = read('supabase/functions/customer-self/index.ts')
const dubaiReceiptCustomerStyles = read('gc-customer-experience-signature-20261017.css')
if (!dubaiReceiptReceiving.includes('if(!isDubaiWarehouse){') || !dubaiReceiptReceiving.includes('not_applicable:true') || !dubaiReceiptReceiving.includes('body:detailedBodyText') || !dubaiReceiptReceiving.includes("notificationStatus=!isDubaiReceipt?'not_applicable'")) fail('Customer receipt alerts must only be created for Dubai warehouse receipts and show the detailed receipt summary')
else ok('Warehouse intake only notifies on Dubai receipts and stores a detailed in-app message')
if (!dubaiReceiptNotify.includes('if (!isDubaiLocation(receiptLocation))') || !dubaiReceiptNotify.includes('notification: { not_applicable: true') || !dubaiReceiptNotify.includes('body: bodyText')) fail('Manual notification retry must be Dubai-only and reuse the detailed receipt body')
else ok('Manual notification retries enforce Dubai-only delivery and detailed receipt content')
if (!dubaiReceiptDispatch.includes("startsWith('warehouse_received:')") || !dubaiReceiptDispatch.includes('!isDubaiLocation(sourceLocation)') || !dubaiReceiptDispatch.includes("status:'cancelled'") || !dubaiReceiptDispatch.includes('non_dubai_receipt')) fail('External dispatcher must cancel stale queued receipt messages for non-Dubai warehouses')
else ok('External dispatcher cancels old non-Dubai receipt messages before provider delivery')
if (!dubaiReceiptStaff.includes('const isDubaiReceipt = isDubaiLocation(r.location||r.source_warehouse||r.warehouse)') || !dubaiReceiptStaff.includes('disabled title="ئاگادارکردنەوە تەنها بۆ receipt ـی دوبەیە"') || !dubaiReceiptStaff.includes('result.notification?.not_applicable')) fail('Staff console must block non-Dubai retry and exclude non-Dubai receipts from pending notification counts')
else ok('Staff console shows not-applicable status and only counts Dubai notification work')
if (!dubaiReceiptCustomerUi.includes("String(item.body || '').trim()") || !dubaiReceiptCustomerUi.includes('style="white-space:pre-line"') || !dubaiReceiptCustomerUi.includes('const receiptPhotos =')) fail('Customer alerts must display the detailed notification body with readable line breaks')
else ok('Customer activity feed renders the detailed receipt message accessibly')
if (!dubaiReceiptCustomerSelf.includes('receiptsById.get(eventKey.slice(prefix.length))') || !dubaiReceiptCustomerSelf.includes('if (!isDubai) return []') || !dubaiReceiptCustomerSelf.includes('receipt_photos: photos') || !dubaiReceiptCustomerSelf.includes('hasDetailedBody ? existingBody : detailedBody')) fail('Customer self API must surface only owner-linked Dubai receipt notifications with private signed photos and detailed body text')
else ok('Customer self API links Dubai notifications only to owner-matched receipts and signed photos')
if (!dubaiReceiptCustomerUi.includes('item.receipt_photos') || !dubaiReceiptCustomerUi.includes('gc-notification-photo-strip') || !dubaiReceiptCustomerUi.includes('gc-notification-photo-thumb')) fail('Customer notification cards must render the linked receipt photo thumbnails')
else ok('Customer notification cards display receipt photo thumbnails')
if (!dubaiReceiptCustomerStyles.includes('.gc-notification-photo-strip') || !dubaiReceiptCustomerStyles.includes('.gc-notification-photo-thumb') || !dubaiReceiptCustomerStyles.includes('.gc-notification-photo-more')) fail('Customer notification receipt-photo strip requires responsive accessible styles')
else ok('Customer notification photo strip has responsive styling and a high-contrast keyboard focus state')
if (!staffV5Script.includes('data-process-in-app-outbox') || !staffV5Script.includes("action:'process_outbox'") || !staffV5Script.includes("item.channel === 'in_app'") || !staffV5Script.includes("action:'cancel_outbox'") || !staffV5Script.includes('ageHours(item) >= 24') || !staffV5Script.includes('gcOutboxConfirmProcess') || !read('supabase/functions/logistics-control-plane/index.ts').includes("action === 'cancel_outbox'") || !read('supabase/functions/logistics-control-plane/index.ts').includes("found.data.channel !== 'in_app'")) fail('Staff notification queue must provide a role-protected in-app-only manual processor')
if (!staffV5Script.includes('data-customer-status-filter="unlinked"') || !staffV5Script.includes("await loadTab(x.dataset.jump)") || !staffV5Script.includes("status.dispatchEvent(new Event('change',{bubbles:true}))")) fail('Staff customer bridge must open the unlinked-account filter from the command center')
if (!staffV5Script.includes('id="gcDubaiAlertSearch"') || !staffV5Script.includes('id="gcDubaiAlertFilter"') || !staffV5Script.includes('const statusFor = (item) =>')) fail('Dubai Receipt Notification Center must expose searchable status filters')
else ok('Dubai Receipt Notification Center has searchable status filters')
if (!staffV5Script.includes('id="gcDubaiAlertOpenWarehouse"') || !staffV5Script.includes('const roleLocation={warehouse_china:\'China\',warehouse_uae:\'Dubai\',warehouse_erbil:\'Erbil\'}') || !staffV5Script.includes('const availableLocations=')) fail('Warehouse notification center must route receipt creation through branch-scoped warehouse controls')
else ok('Warehouse notification center routes receipt creation through branch-scoped controls')
if (!staffV5Script.includes('data-dubai-alert-open-warehouse') || !staffV5Script.includes('gc-live-wh-empty')) fail('Warehouse notification center must provide a safe empty state and warehouse handoff')
else ok('Warehouse notification center provides safe empty and warehouse handoff states')
if (!staffV5Script.includes('notification_status') || !staffV5Script.includes('result.notification?.not_applicable') || !staffV5Script.includes('isDubaiLocation')) fail('Warehouse notification status must remain Dubai-scoped and idempotent')
else ok('Warehouse notification status remains Dubai-scoped and retry-safe')
if (!staffEntryLoader.includes("const CONTROLLER = '/staff-os-v5-20261017.js?v=20261205-tab-watchdog-2'") || !staff.includes('gc-staff-dashboard-final-20261103.css?v=2')) fail('Staff notification center release must use immutable-cache asset URLs')
else ok('Staff notification center assets use cache-busted URLs')
console.log('Invoice finance contract')
const invoiceSystem = read('gc-staff-invoice-system-20261116.js')
const invoiceControlPlane = read('supabase/functions/logistics-control-plane/index.ts')
const invoiceMigration = read('supabase/migrations/20261120000100_harden_invoice_template_and_previous_debt_v2.sql')
const invoiceChecks = [
  ['invoice selector reads only active shipments through the protected staff endpoint', invoiceControlPlane.includes("kind === 'invoice_options'") && invoiceControlPlane.includes(".is('archived_at', null)")],
  ['invoice UI uses the active staff client and publishable API key', invoiceSystem.includes('window.gcSupabase || window.sb') && invoiceSystem.includes('apikey: SUPABASE_KEY')],
  ['invoice writes use the template RPC and include prior debt plus FX snapshot', invoiceControlPlane.includes("service.rpc('upsert_shipment_invoice_template'") && invoiceControlPlane.includes('p_previous_debt') && invoiceControlPlane.includes('p_iqd_exchange_rate')],
  ['invoice print window opens directly from the tap for mobile Safari', invoiceSystem.includes("const printWindow = window.open('', '_blank')") && invoiceSystem.includes('printInvoice({')],
  ['invoice totals include previous debt and additional charges', invoiceSystem.includes('subtotal + previousDebt + additional') && invoiceSystem.includes('name="previous_debt"')],
  ['classic invoice matches workbook fields for two phones, shipment description, and box count', invoiceSystem.includes('customer_mobile2') && invoiceSystem.includes('shipment_description') && invoiceSystem.includes('name="box_count"')],
  ['classic invoice print uses the workbook-style customer information grid and separate IQD balance rows', invoiceSystem.includes('customer-grid') && invoiceSystem.includes('TOTAL IN IQD') && invoiceSystem.includes('c-contacts')],
  ['invoice printout shows USD and IQD together without signature or payment-method fields', invoiceSystem.includes('currency-total') && invoiceSystem.includes('TOTAL USD') && invoiceSystem.includes('TOTAL IQD') && !invoiceSystem.includes('Customer Signature') && !invoiceSystem.includes('Stamp / Signature') && !invoiceSystem.includes('name="payment_method"')],
  ['invoice printout includes due date', invoiceSystem.includes("data.due_at || '—'")],
  ['invoice script is served with a fresh cache-busting version', staffLoader.includes("'/gc-staff-invoice-system-20261116.js?v=6'") && read('control-plane.js').includes("/gc-staff-invoice-system-20261116.js?v=6")],
  ['Invoice History provides saved invoice search, status, view, and reprint controls', read('control-plane.html').includes('Invoice History') && read('control-plane.html').includes('invoiceHistorySearch') && read('control-plane.html').includes('invoiceHistoryStatus') && read('control-plane.js').includes('data-invoice-view') && read('control-plane.js').includes('data-invoice-reprint')],
  ['Invoice print layout allows long invoices to paginate without clipping', invoiceSystem.includes('overflow:visible') && invoiceSystem.includes('display:table-header-group') && invoiceSystem.includes('break-inside:avoid') && invoiceSystem.includes('page-break-inside:avoid')],
  ['invoice migration persists IQD rate and total and restricts execution to service role', invoiceMigration.includes('add column if not exists previous_debt') && invoiceMigration.includes('add column if not exists total_iqd') && invoiceMigration.includes('to service_role') && !invoiceMigration.includes('to authenticated;')],
]
for (const [label, passed] of invoiceChecks) passed ? ok(label) : fail(label)

console.log('Excel source review contract')
const staffExcelReview = read('gc-staff-excel-review.js')
const excelReviewChecks = [
  ['Excel review counts formulas from SheetJS cell metadata', staffExcelReview.includes('cell.f') && staffExcelReview.includes('formulaCells.length')],
  ['Excel review surfaces formula errors at sheet and row level', staffExcelReview.includes('total_formula_errors') && staffExcelReview.includes('formula_error:')],
  ['Excel review classifies 7ISAB debts and monthly rollup sheets', staffExcelReview.includes('/7isab|qard/') && staffExcelReview.includes('/mangana/') && staffExcelReview.includes("'rollup'")],
  ['Excel review script is served with a fresh cache-busting version', staffLoader.includes("'/gc-staff-excel-review.js?v=20261120-2'")],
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
  const dirs = ['supabase', 'gc-csp-scripts']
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
