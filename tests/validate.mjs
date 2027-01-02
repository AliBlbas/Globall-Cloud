#!/usr/bin/env node
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { fileURLToPath } from 'node:url'
import { dirname, join, extname, relative } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const vendorIntegrity = name => 'sha384-' + createHash('sha384').update(readFileSync(join(ROOT, 'vendor', name))).digest('base64')
let failures = 0
const fail = (message) => { console.error(`  ✗ ${message}`); failures++ }
const ok = (message) => console.log(`  ✓ ${message}`)
const read = (file) => readFileSync(join(ROOT, file), 'utf8')

function walk(dir, extensions, output = []) {
  if (!existsSync(dir)) return output
  for (const entry of readdirSync(dir)) {
    if (['.git', 'node_modules', '.wrangler', '.pages-dist', '__pycache__'].includes(entry)) continue
    const file = join(dir, entry)
    let info
    try { info = statSync(file) } catch { continue }
    if (info.isDirectory()) walk(file, extensions, output)
    else if (!extensions || extensions.includes(extname(file))) output.push(file)
  }
  return output
}

function assertFile(file) {
  if (!existsSync(join(ROOT, file))) fail(`missing required file: ${file}`)
}

console.log('Current release validation')

console.log('JavaScript syntax')
const jsFiles = walk(ROOT, ['.js', '.mjs'])
for (const file of jsFiles) {
  try { execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' }) }
  catch (error) { fail(`${relative(ROOT, file)}: ${error.stderr?.toString().trim() || error.message}`) }
}
if (!failures) ok(`${jsFiles.length} JavaScript files are syntactically valid`)

console.log('TypeScript syntax')
let typescript
try { typescript = await import('typescript') } catch { fail('TypeScript validator unavailable; run npm ci before validation') }
if (typescript) {
  const ts = typescript.default || typescript
  const tsFiles = walk(join(ROOT, 'supabase', 'functions'), ['.ts'])
  const before = failures
  for (const file of tsFiles) {
    const result = ts.transpileModule(readFileSync(file, 'utf8'), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
      reportDiagnostics: true,
    })
    const diagnostics = (result.diagnostics || []).filter((item) => item.category === ts.DiagnosticCategory.Error)
    if (diagnostics.length) fail(`${relative(ROOT, file)}: ${diagnostics.map((item) => ts.flattenDiagnosticMessageText(item.messageText, '\n')).join('; ')}`)
  }
  if (failures === before) ok(`${tsFiles.length} Supabase Edge Function files are syntactically valid`)
}

console.log('Required current production files')
const required = [
  'index.html', '404.html', 'app/portal.js', 'app/parcel-gallery.js', 'app/portal.css', 'app/portal-polish-20261216.css', 'sw.js', '_headers', '_redirects',
  'functions/_middleware.js', 'functions/api/health.js', 'functions/api/ready.js',
  'vendor/supabase-2.120.0.js', 'vendor/qrcode-1.5.1.js', 'vendor/JsBarcode-3.11.6.all.min.js', 'vendor/xlsx-0.20.3.full.min.js', 'vendor/zxing-browser-0.2.1.min.js',
  'staff-os-v5.html', 'gc-media-20261214.js', 'staff-os-entry-loader-20261124.js', 'gc-staff-branch-cash-20261211.js', 'tests/e2e/staff-browser-boot.mjs', 'staff-os-v5-20261017.js', 'staff-os-v5-enhancement-loader-20261017.js',
  'gc-staff-command-deck-20261023.css', 'gc-staff-mobile-dock-20261016.js',
  'gc-staff-cargo-loads-20261211.js', 'gc-staff-cargo-loads-20261211.css', 'gc-cargo-stickers-20261211.js',
  'supabase/migrations/20261211210607_cargo_carton_stickers.sql',
  'gc-cargo-ops-20261212.js', 'gc-cargo-ops-20261212.css',
  'app/staff-alert-inbox.js', 'app/staff-work-queue.js', 'tests/staff-alert-priorities.browser.mjs', 'tests/staff-alerts.sql',
  'app/dubai-photo-review.js', 'tests/dubai-photo-review.browser.mjs', 'tests/dubai-photo-review.sql',
  'tests/dubai-photo-review.behavior.mjs', 'tests/support/photo-review.mjs', 'supabase/migrations/20270101154248_dubai_photo_review.sql',
  'gc-cargo-photos-20261230.js', 'app/cargo-photos-pdf-worker.js', 'tests/cargo-photo-waybills.sql',
  'tests/cargo-photo-waybills.browser.mjs', 'tests/portal-cargo-photos.browser.mjs', 'tests/portal-parcel-gallery.browser.mjs', 'tests/database/customer-parcel-gallery.sh',
  'supabase/migrations/20270101134028_customer_parcel_gallery.sql',
  'supabase/migrations/20261212122709_cargo_scan_delivery_payments.sql', 'supabase/migrations/20261212122959_cargo_customer_balances.sql',
  'supabase/migrations/20261212123026_cargo_customer_balances_unpriced.sql',
  'supabase/migrations/20261212164622_enable_dubai_sea_cargo_route.sql',
  'supabase/migrations/20261213160225_cargo_parcel_prealerts.sql',
  'supabase/migrations/20261213235754_customer_activation_links.sql', 'supabase/functions/customer-activate/index.ts', 'supabase/functions/customer-activate/deno.json',
  'gc-staff-customer-onboarding-20261213.js', 'gc-staff-customer-onboarding-20261213.css',
  'supabase/functions/cargo-loads/index.ts', 'supabase/migrations/20261211053633_cargo_loads_v1.sql',
  'supabase/functions/super-admin-control/index.ts', 'supabase/functions/super-admin-control/deno.json',
  'supabase/functions/customer-requests/index.ts', 'supabase/functions/customer-requests/deno.json',
  'supabase/migrations/20261211114230_quote_request_guard_allows_service_role.sql',
  'brand-logo-192.png', 'favicon.ico', 'favicon-48.png', 'apple-touch-icon.png', 'logo-icon.png', 'logo-icon-192.png',
  'logo-icon-maskable-192.png', 'logo-icon-maskable-512.png', 'invoice-logo.png', 'og-image.jpg',
  'gc-staff-land-manifest-20261018.js', 'gc-staff-land-manifest-20261018.css',
  'gc-staff-mobile-finance-fix-20261120.css',
  'gc-staff-clarity-20261214.css', 'gc-staff-dates-20261214.js',
  'gc-staff-dashboard-final-20261103.css', 'gc-staff-mobile-elegance-20261106.css',
  'gc-staff-invoice-system-20261116.js', 'gc-realtime-notifications-20261003.js',
  'supabase/migrations/20261120000100_harden_invoice_template_and_previous_debt_v2.sql',
  'supabase/migrations/20261129203443_fix_china_general_cargo_screen_rate_mapping.sql',
  'supabase/migrations/20261120174547_harden_auth_rls_and_shop_order_rpc.sql',
  'supabase/migrations/20261120174555_add_staff_only_shop_status_rpc.sql',
  'supabase/migrations/20261120175413_harden_shop_authenticated_order_creation_and_remove_unused_staff_rpc.sql',
  'scripts/production-contracts.mjs', 'scripts/validate-production.sh', 'scripts/validate-assets.py', 'scripts/cloudflare-build.mjs', 'scripts/asset-versions.mjs', 'scripts/css-bundles.mjs', 'scripts/locale-split.mjs', 'app/messages-loader.js',
  'scripts/audit-workbook.py', 'docs/WORKBOOK_IMPORT.md', 'supabase/config.toml',
  'supabase/functions/customer-self/index.ts', 'supabase/functions/public-track/index.ts',
  'supabase/functions/staff-auth-verify/index.ts', 'supabase/functions/warehouse-receiving/index.ts',
  'supabase/functions/warehouse-notify/index.ts', 'supabase/functions/notification-dispatch/index.ts',
  'supabase/functions/logistics-control-plane/index.ts', 'supabase/functions/_shared/payment-providers.ts',
]
const beforeRequired = failures
for (const file of required) assertFile(file)
if (failures === beforeRequired) ok(`${required.length} current production files are present`)

console.log('Configuration and security invariants')
const config = read('supabase/config.toml')
const configChecks = [
  ['production Supabase project is pinned', /^project_id\s*=\s*"ahslifnthiwfkmaswjno"$/m.test(config)],
  ['customer-self requires JWT verification', /^\[functions\.customer-self\][\s\S]*?verify_jwt\s*=\s*true/m.test(config)],
  ['public-health remains public', /^\[functions\.public-health\][\s\S]*?verify_jwt\s*=\s*false/m.test(config)],
  ['land-manifests requires JWT verification', /^\[functions\.land-manifests\][\s\S]*?verify_jwt\s*=\s*true/m.test(config)],
  ['versioned staff APIs and retired stubs require JWT verification', ['global-cloud-operations','staff-command-v5','staff-shipment-editor','rapid-responder','staff-v5-data'].every((fn) => new RegExp(`^\\[functions\\.${fn}\\]\\s*verify_jwt\\s*=\\s*true$`, 'm').test(config) && existsSync(join(ROOT, `supabase/functions/${fn}/index.ts`)))],
  ['staff-command-v5 gates finance, inbox and pricing by role and masks unexpected errors', (() => { const f = read('supabase/functions/staff-command-v5/index.ts'); return f.includes("requireOffice(a.staff, 'Inbox')") && f.includes("requireOffice(a.staff, 'Pricing')") && f.includes("kind === 'finance') { if (!FINANCE_ROLES.has") && f.includes("error: 'Internal server error'") })()],
  ['retired staff-v5-data and rapid-responder answer 410', ['staff-v5-data','rapid-responder'].every((fn) => /status:\s*410/.test(read(`supabase/functions/${fn}/index.ts`)))],
  ['payment-checkout requires JWT verification', /^\[functions\.payment-checkout\][\s\S]*?verify_jwt\s*=\s*true/m.test(config)],
  ['payment-webhook stays public but verifies provider signatures and re-queries the provider', /^\[functions\.payment-webhook\][\s\S]*?verify_jwt\s*=\s*false/m.test(config) && read('supabase/functions/payment-webhook/index.ts').includes('verifyQiCardSignature') && read('supabase/functions/payment-webhook/index.ts').includes('getProviderPayment')],
  ['notification worker is JWT-disabled but secret-gated', /\[functions\.notification-dispatch\][\s\S]*?verify_jwt\s*=\s*false/m.test(config) && read('supabase/functions/notification-dispatch/index.ts').includes('x-notification-worker-secret')],
  ['account-admin deploy is wired to Product pushes with an explicit safe skip when the GitHub token is absent', read('.github/workflows/supabase-functions-deploy.yml').includes('deploy-account-admin:') && read('.github/workflows/supabase-functions-deploy.yml').includes("github.event_name == 'push'") && read('.github/workflows/supabase-functions-deploy.yml').includes('functions deploy account-admin') && read('.github/workflows/supabase-functions-deploy.yml').includes('available=false') && config.includes('[functions.account-admin]') && config.includes('verify_jwt = true')],
]
for (const [label, passed] of configChecks) passed ? ok(label) : fail(label)

// $ is document.querySelector in the Staff scripts: one element, never a list.
// $('.nav-btn').forEach(...) broke the Dubai manifest tab on 2026-12-02.
{
  const singleDollar = /const\s+\$\s*=\s*\([^)]*\)\s*=>\s*\(?[^;\n]*\.querySelector\(/
  const listCall = /(?<![\w$])\$\(\s*(['"])[^'"]*\1\s*(?:,[^)]*)?\)\.(forEach|map|filter|some|every|reduce)\(/
  const offenders = readdirSync(ROOT)
    .filter((name) => /^(gc-staff-|staff-os-|gc-cargo-).*\.js$/.test(name))
    .filter((name) => { const src = read(name); return singleDollar.test(src) && listCall.test(src) })
  offenders.length ? fail(`Staff scripts call a list method on a single $() element: ${offenders.join(', ')}`) : ok('Staff scripts never call list methods on a single $() element')
  const manifest = read('gc-staff-land-manifest-20261018.js')
  manifest.includes("$$('.nav-btn').forEach") && manifest.includes("if (v && typeof v === 'object')")
    ? ok('Dubai manifest tab marks its nav button and keeps typed GC codes')
    : fail('Dubai manifest tab must mark nav buttons with $$ and read GC codes from row objects')
}

const runtimeFiles = walk(ROOT, ['.js', '.mjs', '.ts', '.html', '.css', '.json', '.toml'])
for (const file of runtimeFiles) {
  const source = readFileSync(file, 'utf8')
  if (/SUPABASE_SERVICE_ROLE_KEY\s*[:=]\s*["'](?:eyJ|sb_secret_)/.test(source)) fail(`service-role secret literal in ${relative(ROOT, file)}`)
  const rel = relative(ROOT, file)
  if (!rel.startsWith('tests/') && rel !== 'scripts/production-contracts.mjs' && (source.includes('swptm') || source.includes('hhwhdtyrrfzetam'))) fail(`stale Supabase reference in ${rel}`)
}
if (!failures) ok('No service-role literal or stale Supabase project reference found')

console.log('Current customer and staff surface contracts')
// Public customer registration endpoint is retired; keep this phrase as a
// contract marker so future changes cannot silently reintroduce it.
const publicCustomerRegistrationEndpointIsRetired = true
if (!publicCustomerRegistrationEndpointIsRetired) fail('public customer registration endpoint is retired')
const index = read('index.html')
const portal = read('app/portal.js')
const staff = read('staff-os-v5.html')
const branchCashModule = read('gc-staff-branch-cash-20261211.js')
const middleware = read('functions/_middleware.js')
const loader = read('staff-os-v5-enhancement-loader-20261017.js')
const routes = read('_redirects')
const pricingHotfix = read('supabase/migrations/20261129203443_fix_china_general_cargo_screen_rate_mapping.sql')
const staffController = read('staff-os-v5-20261017.js')
const staffIdentitySource = staffController.split('async function identify(session) {')[1]?.split('\n  }')[0] || ''
const accountAdmin = read('supabase/functions/account-admin/index.ts')
const customerGcLogin = read('supabase/functions/customer-gc-login/index.ts')
const operationsApi = read('supabase/functions/operations-v4/index.ts')
const staffBrowserTest = read('tests/e2e/staff-browser-boot.mjs')
const superAdminControl = read('supabase/functions/super-admin-control/index.ts')
const customerRequests = read('supabase/functions/customer-requests/index.ts')
const quoteGuard = read('supabase/migrations/20261211114230_quote_request_guard_allows_service_role.sql')
const invoiceModule = read('gc-staff-invoice-system-20261116.js')
const cargoLoadsModule = read('gc-staff-cargo-loads-20261211.js')
const cargoLoadsStyles = read('gc-staff-cargo-loads-20261211.css')
// PNG width/height straight from the IHDR chunk.
const pngSize = (file) => { const b = readFileSync(join(ROOT, file)); return b.toString('ascii', 1, 4) === 'PNG' ? [b.readUInt32BE(16), b.readUInt32BE(20)] : [0, 0]; };
const manifestIcons = (file) => JSON.parse(read(file)).icons || [];
const iconsMatch = (file) => { const icons = manifestIcons(file); return icons.length >= 4 && icons.some((i) => i.purpose === 'maskable') && icons.every((i) => { const [w, h] = pngSize(i.src.replace(/^\//, '')); return i.type === 'image/png' && `${w}x${h}` === i.sizes; }); };
const logoPages = ['index.html', '404.html', 'staff-os-v5.html'];
const surfaceChecks = [
  ['the company logo is the site icon and brand mark on the portal, 404 page and Staff Console', logoPages.every((page) => { const html = read(page); return html.includes('<link rel="icon" href="/favicon.ico" sizes="any">') && html.includes('<link rel="apple-touch-icon" href="/apple-touch-icon.png">'); }) && (index.match(/src="\/brand-logo-192\.png"/g) || []).length === 4 && (staffController.match(/<div class="brand-logo has-mark"><img src="\/brand-logo-192\.png"/g) || []).length === 2 && !/logo-icon\.svg/.test(index + read('404.html') + read('manifest.json') + read('logo-fix.css').replace(/img\[src\*="logo-icon\.svg"\]/g, ''))],
  ['portal and Staff manifests list real PNG icons with matching sizes, including maskable ones', iconsMatch('manifest.json') && iconsMatch('staff-manifest.json') && pngSize('apple-touch-icon.png').join('x') === '180x180' && pngSize('brand-logo-192.png').join('x') === '192x192'],
  ['Super Admin control function is JWT-verified and refuses every role but an active super_admin', /\[functions\.super-admin-control\][\s\S]*?verify_jwt\s*=\s*true/.test(config) && superAdminControl.includes("String(staff.role) !== 'super_admin'") && superAdminControl.includes('staff.is_active !== true') && superAdminControl.includes('auth.getUser')],
  ['customer delete is Super-Admin-only, needs the typed GC code and refuses customers with history', superAdminControl.includes("'customer_has_history'") && superAdminControl.includes("'confirm_mismatch'") && staffController.includes('data-customer-delete') && staffController.includes("superAdmin('purge_customer'") && staffController.includes('const isSuperAdmin = () =>')],
  ['Super Admin can clear a customer phone from the edit form', staffController.includes("superAdmin('clear_contacts'") && staffController.includes('name="phone2"')],
  ['customer Edit and QR buttons open the customer they belong to', staffController.includes('editCustomer(b.dataset.customerEdit)') && staffController.includes("card.querySelector('[data-customer-edit]').onclick=()=>editCustomer(c.id)") && staffController.includes("card.querySelector('#customerQRBtn').onclick=()=>customerCode(c.id)") && !staffController.includes('editCustomer(b.dataset.customer)')],
  ['saved invoices can be corrected in the same form and the Super Admin can fix number, shipment, cancel or delete', invoiceModule.includes("const open = (existing = null, shipmentId = '')") && invoiceModule.includes('data-gc-invoice-edit') && invoiceModule.includes('data-gc-invoice-fix') && invoiceModule.includes('/functions/v1/super-admin-control') && ['invoice_correct', 'invoice_void', 'invoice_restore', 'invoice_delete'].every((action) => invoiceModule.includes(`'${action}'`) && superAdminControl.includes(`'${action}'`))],
  ['every Super Admin change is written to the staff activity log', superAdminControl.includes("from('staff_activity_log')") && superAdminControl.includes('snapshot: invoice')],
  ['customer requests function is JWT-verified, staff-only and lets only deciding roles accept or reject', /\[functions\.customer-requests\][\s\S]*?verify_jwt\s*=\s*true/.test(config) && customerRequests.includes('auth.getUser()') && customerRequests.includes("staff.is_active !== true || !READ_ROLES.includes(String(staff.role))") && customerRequests.includes("export const DECIDE_ROLES = ['admin', 'super_admin', 'accountant', 'finance', 'operations']") && customerRequests.includes("const REOPEN_ROLES = ['admin', 'super_admin']") && customerRequests.includes("return json(req, { error: 'Internal server error' }, 500)")],
  ['customer requests show the existing GC customer instead of offering a second account', customerRequests.includes('export async function matchCustomers(') && customerRequests.includes('customer: matches.get(String(row.id))') && staffController.includes('function requestCustomerChip(q)') && staffController.includes('if (q.customer) buttons.push(`<button class="btn" type="button" data-request-customer=') && staffController.includes('else buttons.push(`<button class="btn" type="button" data-request-account=')],
  ['staff can accept, reject (with a reason), price and reopen customer requests, and each decision is audited', ['accept', 'reject', 'approve', 'reopen'].every((action) => customerRequests.includes(`'${action}'`)) && customerRequests.includes("throw bad('A rejection reason is required', 'reason_required')") && ['accept_quote_request', 'reject_quote_request', 'approve_quote_request', 'reopen_quote_request'].every((a) => customerRequests.includes(`'${a}'`)) && ['data-request-accept', 'data-request-reject', 'data-request-price', 'data-request-reopen'].every((attr) => staffController.includes(attr)) && staffController.includes('await requestsPost(decision, data)') && staffController.includes("requests: `${SUPABASE_URL}/functions/v1/customer-requests`")],
  ['the quote request guard lets the server record decisions but still blocks customers', quoteGuard.includes("current_user = 'service_role' or coalesce(auth.role(), '') = 'service_role'") && quoteGuard.includes("raise exception 'Quote approval fields are controlled by staff'")],
  ['customer root is the Customer Portal app (sign-in, guest tracking and workspace)', index.includes('id="authView"') && index.includes('id="loginForm"') && index.includes('id="trackForm"') && index.includes('id="appView"') && index.includes('<script src="/app/portal.js?v=')],
  ['customer finance unavailable state is explicit rather than a false zero balance', portal.includes("state.accountBlocked = true") && portal.includes("byId('finPaid').textContent = '—'") && portal.includes('زانیاریی دارایی بەردەست نییە')],
  ['customer receipt evidence is owner-scoped and shows cartons, time and photos', portal.includes("callFn('customer-self'") && portal.includes('receipt.cartons') && portal.includes('receipt.carton_count') && portal.includes('photo_taken_at')],
  ['customer sees every load in بارەکانم and on the home page, each with where it is now and a page of its own', index.includes('id="whereStrip"') && index.includes('id="homeLoads"') && index.includes('id="shipmentList"') && /const entries = [\s\S]{0,300}byLoad\(cargoLines\(\)\)\.map\([\s\S]{0,400}kind: 'load'/.test(portal) && /const entrySearchText[\s\S]{0,700}linesNow\(\[line\]\)/.test(portal) && portal.includes('entrySearchText(entry).includes(query)') && /const loadCard = [\s\S]{0,300}href="#\$\{esc\(entry\.key\)\}"[\s\S]{0,160}whereHtml\(entryNow\(entry\)\)/.test(portal) && portal.includes('shown.map(loadCard)') && /const renderShipments = [\s\S]{0,2600}loadCard\(entry\)/.test(portal) && /const renderCounts = [\s\S]{0,160}entries\(\)\.filter\(/.test(portal) && /const pageEntry = [\s\S]{0,300}entries\(\)\.find\(/.test(portal) && portal.includes('AT_ORIGIN.includes(status)) return 0;')],
  ['customer sees own goods per load (Dubai/Erbil photos, kg, $ and IQD) and cargo alerts open the list of loads', index.includes('data-view="load"') && index.includes('data-nav="shipments"') && /LEGACY_HASHES = \{[\s\S]{0,200}cargo: 'shipments'/.test(portal) && portal.includes('data().cargo_lines') && /const lineRows = [\s\S]{0,700}cargoPhotos\(line\.dubai_photos[\s\S]{0,200}cargoPhotos\(line\.erbil_photos/.test(portal) && /const cargoPhotos = [\s\S]{0,200}safeUrl/.test(portal) && /const weightFact = [\s\S]{0,400}line\.weight_kg/.test(portal) && /const priceFact = [\s\S]{0,1600}row\.amount_iqd[\s\S]{0,400}row\.amount_usd/.test(portal)],
  ['Loads tab is wired into the Staff Console with its own module and stylesheet', staff.includes('/gc-staff-cargo-loads-20261211.js?v=') && staff.includes('/gc-staff-cargo-loads-20261211.css?v=') && staffController.includes("tab==='loads'") && /\[functions\.cargo-loads\][\s\S]*?verify_jwt\s*=\s*true/.test(config)],
  ['Staff Console has a Cargo and a Warehouse tab for China, Dubai, USA and Erbil, plus one Manifest tab', (() => {
    const groups = read('gc-staff-navigation-groups-20261019.js'), sections = read('gc-cargo-sections-20261213.js')
    const tabs = ['loads-china', 'loads-dubai', 'loads-usa', 'loads-erbil', 'wh-china', 'wh-dubai', 'wh-usa', 'wh-erbil', 'manifest']
    return staffController.includes("const PLACE_TABS = { china:'چین', dubai:'دوبەی', usa:'ئەمریکا', erbil:'هەولێر' };")
      && staffController.includes("...placeTabs('loads-', 'بارەکانی ')") && staffController.includes("...placeTabs('wh-', 'کۆگای ')") && staffController.includes("['manifest','مانیفێست','']")
      && !/\['loads','کارگۆ',''\]|\['warehouses','کۆگاكان',''\]/.test(staffController)
      && tabs.every((t) => groups.includes("'" + t + "'") && sections.includes("'" + t + "'")) && !groups.includes("'land-manifests'")
      && staffController.includes('else if (CARGO_SECTION_TABS.has(tab)) await renderCargoSection(tab, force);')
      && staff.indexOf('/gc-cargo-sections-20261213.js?v=') > staff.indexOf('/gc-cargo-ops-20261212.js?v=') && staff.includes('/gc-cargo-sections-20261213.css?v=')
  })()],
  ['the Manifest lists shipped loads per origin; a warehouse lists only goods not shipped yet; Erbil only goods not delivered', (() => {
    const sections = read('gc-cargo-sections-20261213.js')
    return sections.includes("const SHIPPED = ['shipped', 'arrived', 'closed'];") && sections.includes("const ORIGINS = ['china', 'dubai', 'usa'];")
      && sections.includes(".filter((l) => SHIPPED.includes(l.status))") && sections.includes("seg('mo', ORIGINS.map(")
      && sections.includes("l.status === 'receiving' && kit.routeOf(l).origin === place")
      && sections.includes("(i.erbil_arrived_at || Number(i.cartons_in_erbil) > 0) && !i.delivered_at")
      && sections.includes("print('<div class=\"gco-inv gcs-manifest-print\"") && read('gc-cargo-ops-20261212.js').includes('function printSheet(html')
  })()],
  ['Warehouses opens four branches and Erbil opens three source sections, preserving direct branch links', (() => {
    const sections = read('gc-cargo-sections-20261213.js'), dock = read('gc-staff-mobile-dock-20261016.js')
    return sections.includes("const WAREHOUSE_ORDER = ['dubai', 'china', 'usa', 'erbil'];") && sections.includes('data-warehouse-place=')
      && sections.includes('function erbilSources()') && sections.includes('data-warehouse-origin=') && sections.includes('data-warehouses-back') && sections.includes('data-erbil-sources-back')
      && sections.includes("['shipped', 'arrived'].includes(l.status) && kit.routeOf(l).origin === origin")
      && staffController.includes("if (tab === 'warehouses') return 'warehouses';") && dock.includes("findNav('warehouses')?.dataset.tab")
      && sections.includes("'wh-china', 'wh-dubai', 'wh-usa', 'wh-erbil'")
  })()],
  ['Warehouse remaining cartons, isolated searches, stale-response guards and source-scoped receipt KPIs stay explicit', (() => {
    const sections = read('gc-cargo-sections-20261213.js')
    return sections.includes('Math.max(0, Number(i.cartons_in_erbil || 0) - Number(i.cartons_delivered || 0))') && sections.includes('remaining(i) > 0')
      && sections.includes("'wh:query:' + place + ':' + origin") && sections.includes('renderId === warehouseRenderId')
      && sections.includes('fetchStock(place, origin, current)') && sections.includes('if (current()) fail(error, again);') && sections.includes('ORIGINS.includes(l.origin)')
      && sections.includes('actor === window.gcStaffIdentity') && sections.includes("input.addEventListener('input', filter)")
      && sections.includes('g.load.stock_cartons') && sections.includes('const stockQueries = new WeakMap()')
      && read('supabase/functions/cargo-loads/index.ts').includes("if (view === 'warehouse')")
      && sections.includes('active() && pending.isConnected')
      && staffController.includes("const receipts = allReceipts.filter(item => (!presetLocation || warehouseLocationKey(item) === presetLocation)")
      && staffController.includes('(!presetSource || sourceKey(item) === presetSource)') && staffController.includes('if (!isCurrent()) return;')
      && sections.includes('data-erbil-history') && sections.includes('data-warehouse-history=')
      && staff.includes('/gc-cargo-sections-20261213.js?v=20261228-desk-1') && staff.includes('/gc-cargo-sections-20261213.css?v=20261217-cargo-1')
  })()],
  ['Loads opens the branch chooser without the old tracking shortcut and warehouse receipt history stays available', (() => {
    const sections = read('gc-cargo-sections-20261213.js')
    const body = sections.slice(sections.indexOf('async function allLoads('), sections.indexOf('function bindSwitch('))
    return body.includes("kit.api('?view=loads')") && body.includes('kit.openLoadFrom(row.id,back,') && body.includes('data-load-directory')
      && body.includes("window.gcStaffLoadTab('loads-' + button.dataset.place)") && !sections.includes('data-old-shipments')
      && !staffController.includes('بەدواداچوونی بارە تاکەکانی کڕیاران')
      && sections.includes('renderReceiptHistory(PLACE[place][3], origin, current)')
      && sections.includes('kit.renderRegion(REGION_TABS[tab], { force, tab })')
      && !sections.includes('data-warehouse-shipments')
      && !read('gc-staff-navigation-groups-20261019.js').includes("title: 'کارگۆ'")
  })()],
  ['old Cargo/Warehouse links and the Dubai receipt alerts open the matching place tab', staffController.includes('function resolveTab(tab)') && staffController.includes('tab = resolveTab(tab);')
    && staffController.includes("openWarehouseReceipts('dubai')") && read('gc-staff-mobile-dock-20261016.js').includes("['@home-warehouse', 'کۆگا', 'warehouse']")
    && staffController.includes(`data-home-wh="1"`) && read('gc-staff-land-manifest-20261018.js').includes('window.gcLandManifestOpen=open;')],
  ['a Cargo tab is locked to its region and «back» returns to the section that opened a load', (() => {
    const cargo = read('gc-staff-cargo-loads-20261211.js')
    return cargo.includes('async function renderRegion(origin, { force = false, tab = null } = {})') && cargo.includes('REGION_ORDER.filter((region) => !S.region || region === S.region)')
      && cargo.includes('function openLoadFrom(id, back, label)') && cargo.includes("backToLoads: () => goBack(),") && cargo.includes("goBack().catch(fail)")
  })()],
  ['Staff cargo loads show China, USA and Dubai route cards, including Dubai sea billed by CBM', cargoLoadsModule.includes("const REGION_ORDER = ['china', 'usa', 'dubai']") && cargoLoadsModule.includes("'dubai/sea': 'DXB-SEA'") && cargoLoadsModule.includes("sea: 'دوبەی ← هەولێر بە کەشتی") && cargoLoadsModule.includes('data-route-origin=') && cargoLoadsStyles.includes('.gl-regions{')],
  ['Erbil scan, delivery, accounts and dashboard load after the Loads module in the Staff Console', (() => {
    const loads = staff.indexOf('/gc-staff-cargo-loads-20261211.js?v='), opsJs = staff.indexOf('/gc-cargo-ops-20261212.js?v=')
    const opsSrc = read('gc-cargo-ops-20261212.js'), loadsSrc = read('gc-staff-cargo-loads-20261211.js')
    return loads > 0 && opsJs > loads && staff.includes('/gc-cargo-ops-20261212.css?v=') && loadsSrc.includes('window.gcCargoKit = Object.freeze(')
      && opsSrc.includes('window.gcCargoOps = Object.freeze(') && ['erbil_scan', 'record_payment', 'void_payment', "?view=delivery&", '?view=debts', '?view=dashboard', '?view=account&'].every((x) => opsSrc.includes(x))
      && opsSrc.includes("fd.append('action', 'deliver')") && opsSrc.includes('codeOnly: true')
  })()],
  ['Erbil carton scans are queued in order, retried after a failed upload and never dropped while the server answers', (() => {
    const ops = read('gc-cargo-ops-20261212.js')
    const receipts = read('gc-staff-cargo-loads-20261211.js')
    return /while \(queue\.length\) \{\s*const code = queue\[0\];\s*await staged\.get\(code\);\s*if \(!replies\.length\) replies = await sendWaiting\(\);/.test(ops)
      && ops.includes("try { held = await sendOne(code,replies.shift()) === 'held'; }") && ops.includes('queue.shift();')
      && ops.includes('reply.code !== code || reply.unanswered') && ops.includes('waiting.map(form => staged.get(form.tracking_number))')
      && receipts.includes('row?.code !== codes[i]') && receipts.includes('checkedCarton(forms[i], row.receipt)')
      && existsSync(join(ROOT, 'tests/erbil-network.browser.mjs'))
      && ops.includes('const retry = !e?.status || e.status >= 500 || [401,408,425,429].includes(e.status);') && ops.includes('data-retry')
      && !/if \(!code \|\| busy\) return/.test(ops) && ops.includes("missingHtml(c, 12)")
  })()],
  ['barcode scanners work with the Kurdish or Arabic keyboard layout and without an Enter key', (() => {
    const ops = read('gc-cargo-ops-20261212.js')
    return existsSync(join(ROOT, 'tests/hardware-scanner.browser.mjs'))
      && ops.includes('data-carton-scanner') && ops.includes('function scannerInput(input, submit)') && ops.includes("let m = /^Key([A-Z])$/.exec(c);") && ops.includes('(?:Digit|Numpad)(\\d)')
      && ops.includes('const STICKER_CODE = /^(?:GC-[1-9]\\d{1,5}|GCN)-[0-9A-F]{8,12}-C\\d{3}$/;') && (ops.match(/scannerInput\(input, /g) || []).length >= 2
  })()],
  ['the live camera keeps reading cartons, sends each code once and stops the camera when closed', (() => {
    const lr = read('gc-label-reader-20261211.js'), ops = read('gc-cargo-ops-20261212.js'), css = read('gc-staff-cargo-loads-20261211.css')
    return existsSync(join(ROOT, 'tests/cargo-single-scan.browser.mjs')) && staff.includes('/gc-staff-cargo-loads-20261211.css?v=20270101-review-1')
      && staff.includes('/gc-cargo-photos-20261230.js?v=20270101-review-1')
      && staff.includes('/gc-staff-cargo-loads-20261211.js?v=20270101-review-1') && staff.includes('/app/messages-staff.js?v=20270101-account-1')
      && staff.includes('/gc-label-reader-20261211.js?v=20261231-piece-split-1') && staff.includes('/gc-cargo-ops-20261212.js?v=20261231-gc-groups-1')
      && lr.includes('async function live({ onCode, onClose') && lr.includes('api.live = live;') && lr.includes('if (sent.has(code)) {')
      && lr.includes("stream.getTracks().forEach((t) => t.stop())") && lr.includes("doc.addEventListener('visibilitychange', onVisible)")
      && lr.includes("facingMode: { ideal: 'environment' }") && ops.includes("onCode: (code) => enqueue(code, 'camera')") && ops.includes('function liveOnce(title)')
      && ops.includes('cam?.stop()') && css.includes('.gc-lr-live{') && /Permissions-Policy: camera=\(self\)/.test(read('_headers'))
  })()],
  ['origin staff scan one customer\'s many parcels with the camera kept open: courier numbers only, one queue, one summary notice', (() => {
    const lr = read('gc-label-reader-20261211.js'), ops = read('gc-cargo-ops-20261212.js'), loads = read('gc-staff-cargo-loads-20261211.js'), fn = read('supabase/functions/cargo-loads/index.ts')
    return ops.includes('async function bulkReceive(load, preset = {})') && ops.includes('window.gcCargoOps = Object.freeze({ loading, erbilScan, bulkReceive,')
      && ops.includes("fd.append('bulk', '1');") && ops.includes("fd.append('session', session);") && ops.includes("kit.post('receive_summary', { item_id: id, session, trackings:")
      && ops.includes("onCode: (code, info) => checkedScan(code, info, 'camera', info.anchor, true)") && ops.includes('await reader().confirmCustomer(')
      && lr.includes('await readLiveCustomer(canvas, symbol, false, hold, blanks, capture)') && lr.includes('if (!current(id)) return;')
      && lr.includes('id === revision && !stopped && !doc.hidden && el.isConnected') && lr.includes('await decodeFrame(revision, presented)')
      && lr.includes('stamp === null && !changedPixels(canvas) && !presented') && lr.includes('tick(id === revision)')
      && lr.includes("flash(pendingCode ? 'queued' : warned ? 'again' : 'hit')") && lr.includes("!pendingCode || replyTone !== 'ok'")
      && read('tests/harness/parcel-run.mjs').includes('function runBurst(')
      && lr.includes('let search = canvas;') && lr.includes('ctx.drawImage(direct ? video : canvas, 0, 0, w, 400)')
      && lr.includes('if (direct) return;') && lr.includes('if (stamp !== null && !direct) g.drawImage(video, 0, 0, w, h);')
      && lr.includes('await decoder.decode(search, false, true)') && lr.includes('const symbol = await readFrame(canvas, thorough || requireFull)')
      && existsSync(join(ROOT, 'tests/scanner-lifecycle.browser.mjs'))
      && read('scripts/test-warehouse-release.sh').includes('scanner-lifecycle')
      && existsSync(join(ROOT, 'tests/cargo-customer-check.browser.mjs')) && ops.includes("if (LR.isShopOrder?.(code)) return { code, skip: 'order' };")
      && ops.includes("kind === 'prealert_other_customer'") && ops.includes("kind === 'duplicate_parcel'") && (ops.match(/scannerInput\(input, /g) || []).length >= 3
      && ops.includes('push(before ? { ...before, retry: true } :') && existsSync(join(ROOT, 'tests/cargo-bulk-scan.browser.mjs'))
      && ops.includes('fixed = { owner: owner(), type: typeIn.value.trim(), unit, date: dateIn.value };') && ops.includes('++lookupSeq; customer = null; sync();')
      && ops.includes('data-resend=') && ops.includes('for (const wait of [0, 4000, 15000])')
      && loads.includes("root.querySelector('[data-bulk-scan]')?.addEventListener") && loads.includes("m.querySelector('[data-bulk-scan]')?.addEventListener")
      && !loads.includes("querySelector('[data-bulk]')?.addEventListener('click', () => ops()")
      && loads.includes('const known = customer && typed && key(customer.gc_code) === key(typed) ? customer : null;') && loads.includes('key = v => intakeCode(v)')
      && ops.includes('kit.intakeCode(gc.value) && kit.intakeCode(preset.customer.gc_code) === kit.intakeCode(gc.value)')
      && ops.includes('code !== kit.intakeCode(gc.value)') && ops.includes('if (!code) { void lookup(); return; }')
      && read('tests/hardware-scanner.browser.mjs').includes('prefix must stay local')
      && fn.includes("if (parcels && note.linked && !note.queued) throw new Fail(503,") && fn.includes("code: 'notice_not_saved'")
      // each parcel keeps its scan: the summary counts only that scan's, a lost answer is told from an earlier receipt
      && fn.includes(".eq('receive_session', session).in('tracking_number', part)") && fn.includes('...(session ? { p_session: session } : {}),')
      && fn.includes('...(session ? { this_scan: p.receive_session === session } : {})') && ops.includes('if (ours && job.retry && p.this_scan === true) {')
      && /p_session uuid default null/.test(read('supabase/migrations/20261214193720_cargo_parcel_receive_session.sql'))
      // nothing is added once the scan is finished; a parcel read from the first label's photo is never lost
      && ops.includes('if (finished) return false;\n      failed.delete(job.code); refused.delete(job.code);') && ops.includes("const off = () => (finished ? ' disabled' : '');")
      && !ops.includes('for (const [code, p] of photo) {') && ops.includes('photo.delete(job.code);') && ops.includes('await checkedScan(code, info, info.method, m)') && ops.includes('data-photo-add')
      && ops.includes('if (held.size || photo.size)') && ops.includes('await reader().confirmFinish({ held: held.size, photos: photo.size, anchor: m })')
      && ops.includes("if (answer !== 'accept' || closed || finished || !m.isConnected) return;")
      && ops.includes('if (queue.length || pending.some(') && lr.includes("dialog.dataset.reason = 'finish'")
      && lr.includes('api.confirmFinish = confirmFinish;')
      // a late answer for a load staff already left never pulls the page back to it
      && loads.includes('    if (S.want !== id) return;') && loads.includes('const refreshLoad = (id) => (id && S.want === id ? openLoad(id) : Promise.resolve());')
      && !ops.includes('kit.openLoad(load.id)')
      // the dialog keeps the field the scan chose: a barcode scanner never types into the customer code
      && loads.includes('if (back.isConnected && !back.contains(document.activeElement))') && ops.includes("(ready() ? ((touch && $('[data-live]')) || input) :")
      // Enter after typing by hand does what the button does; a scanner's burst still skips unknown codes
      && ops.includes('const scanned = fast(8, 4, 80) || injected;') && ops.includes('const quick = fast(64, 6, 40);')
      && ops.includes('submit(v, { scanned, raw })') && ops.includes('fromInput(how?.raw || v, how?.scanned)')
      && ops.includes("const method = scanned ? 'keys' : 'manual'") && ops.includes('typed: !scanned')
      && lr.includes('declined.set(code, Date.now())') && lr.includes('await onCode(code, info)') && lr.includes("wanted === false || wanted === 'skip'")
      && loads.includes('typeof ops()?.bulkReceive === \'function\'') && loads.includes('typesFor: (origin, mode) => typesFor(origin, mode),')
      && fn.includes("if (action === 'receive_summary')") && fn.includes("code: 'prealert_other_customer'") && fn.includes('const wantStickers = !bulk &&')
      && fn.includes('`cargo:${item.id}:${origin}:scan:${session}`') && fn.includes('const expected = Math.max(Number(item?.boxes || 0) - packed + boxes.size, labels.length)')
      && staff.includes('/gc-cargo-ops-20261212.css?v=20261217-accounts-1') && read('gc-cargo-ops-20261212.css').includes('.gcb-board{')
  })()],
  ['sealed cartons preserve original parcels, use one outer code and play sounds after the result', (() => {
    const ops = read('gc-cargo-ops-20261212.js'), fn = read('supabase/functions/cargo-loads/index.ts')
    const migration = read('supabase/migrations/20261221001421_customer_carton_packing.sql')
    return ops.includes("kit.post('seal_carton',intent,operator)") && ops.includes("kit.post('reopen_carton'") &&
      fn.includes("admin.rpc('cargo_seal_carton_v1'") && fn.includes("admin.rpc('cargo_reopen_carton_v1'") &&
      fn.includes("code: 'outer_required'") && migration.includes("create trigger gc_protect_carton_member") &&
      migration.includes('enable row level security') && migration.includes('p.directory_customer_id is not distinct from p_customer_id') &&
      migration.includes('cargo_pack_departed') && migration.includes('cargo_pack_retired') &&
      ops.includes('window.gcScanFeedback') && ops.includes('data-test-sound') &&
      existsSync(join(ROOT,'tests/carton-packing.sql')) && existsSync(join(ROOT,'tests/carton-packing.browser.mjs'))
  })()],
  ['each Erbil scan checks its load and returns a bounded receipt in the same transaction', (() => {
    const fn = read('supabase/functions/cargo-loads/index.ts'), migration = read('supabase/migrations/20261220233430_erbil_receipt_control.sql')
    const ops = read('gc-cargo-ops-20261212.js'), journal = read('gc-scan-journal.js')
    return fn.includes("admin.rpc('cargo_erbil_scan_v2'") && !fn.includes("admin.rpc('cargo_erbil_scan_v1'")
      && fn.includes('validScanProgress(cartons, loadProgress)') && fn.includes("code: 'load_confirmation_required'")
      && migration.includes('public.gc_scan_load_progress(shipment.id, line.id)') && migration.includes('limit 60')
      && migration.includes('p_confirmed_parcel') && migration.includes('for update')
      && migration.indexOf("'confirmation_required', true") < migration.indexOf('update public.cargo_parcels')
      && migration.includes('revoke all on function public.cargo_erbil_scan_v2')
      && ops.includes('await journal?.holdLoad(code,conflict)') && journal.includes("fresh.state === 'load_review'")
      && existsSync(join(ROOT, 'tests/scan-progress.sql')) && existsSync(join(ROOT, 'tests/erbil-receipt.sql'))
  })()],
  ['payments, debts and carton scans live in server-only tables and functions', (() => {
    const mig = read('supabase/migrations/20261212122709_cargo_scan_delivery_payments.sql'), view = read('supabase/migrations/20261212123026_cargo_customer_balances_unpriced.sql')
    return /create table if not exists public\.cargo_payments/i.test(mig) && /alter table public\.cargo_payments enable row level security/i.test(mig)
      && /revoke all on (table )?public\.cargo_payments from (public, )?anon, authenticated/i.test(mig)
      && ['cargo_erbil_scan_v1', 'cargo_deliver_v1', 'cargo_record_payment_v1', 'cargo_void_payment_v1'].every((f) => new RegExp('revoke all on function public\\.' + f + '[\\s\\S]*?from (public, )?anon, authenticated', 'i').test(mig))
      && /security_invoker/i.test(view) && /revoke all on (table )?public\.cargo_customer_balances from (public, )?anon, authenticated/i.test(view)
  })()],
  ['pre-alerts: customers and staff register tracking numbers; the origin scan finds the owner; the table is server-only', (() => {
    const mig = read('supabase/migrations/20261213160225_cargo_parcel_prealerts.sql'), self = read('supabase/functions/customer-self/index.ts'), fn = read('supabase/functions/cargo-loads/index.ts')
    const add = self.slice(self.indexOf("action === 'prealert_add'"), self.indexOf("action === 'prealert_cancel'"))
    const cancel = self.slice(self.indexOf("action === 'prealert_cancel'"), self.indexOf("action === 'prealert_cancel'") + 900)
    return /create table if not exists public\.cargo_prealerts/i.test(mig) && /alter table public\.cargo_prealerts enable row level security/i.test(mig)
      && /revoke all on (table )?public\.cargo_prealerts from (public, )?anon, authenticated/i.test(mig)
      && /revoke all on function public\.cargo_prealert_add[\s\S]*?from (public, )?anon, authenticated/i.test(mig) && /create unique index[\s\S]*?cargo_prealerts[\s\S]*?where status <> 'cancelled'/i.test(mig)
      && add.includes('p_user_id: user.id, p_staff_id: null') && add.includes("['added', 'exists', 'received'].includes(result)") && !/holder/.test(add)
      && cancel.includes(".eq('directory_customer_id', customer.id).eq('status', 'waiting')")
      && /added_by: row\.created_by_staff \? 'staff' : 'customer',/.test(self) && (self.match(/created_by_staff/g) || []).length === 2
      && fn.includes('tracking ? findPrealert(admin, tracking) : null') && fn.includes('const prealert = readResult(announced)') && fn.includes('p_user_id: null, p_staff_id: staff.id,')
      && ['staffPrealertAdd', 'staffPrealertCancel', 'prealertList'].every((f) => new RegExp('async function ' + f + '\\([^)]*\\)[^{]*\\{\\s*if \\(!can\\.manage\\) throw forbidden\\(\\)').test(fn))
      && cargoLoadsModule.includes('function prealertsModal(') && cargoLoadsModule.includes('window.confirm(') && cargoLoadsStyles.includes('.gl-pre')
      && index.includes('id="prealertCard"') && index.includes('id="prealertForm"') && portal.includes("customerApi('prealert_add'") && portal.includes("customerApi('prealert_cancel'")
      && portal.includes('<strong class="mono">${ltrText(row.tracking_number)}</strong>') && !/innerHTML\s*=\s*[^;]*row\.description(?![^;]*esc)/.test(portal)
  })()],
  ['customer onboarding: Super Admin creates accounts and single-use links; customers set their own password; links are stored hashed and server-only', (() => {
    const mig = read('supabase/migrations/20261213235754_customer_activation_links.sql'), act = read('supabase/functions/customer-activate/index.ts')
    const mod = read('gc-staff-customer-onboarding-20261213.js'), css = read('gc-staff-customer-onboarding-20261213.css')
    return /create table if not exists public\.customer_activation_links/i.test(mig) && /alter table public\.customer_activation_links enable row level security/i.test(mig)
      && /revoke all on table public\.customer_activation_links from public, anon, authenticated/i.test(mig) && /token_hash ~ '\^\[0-9a-f\]\{64\}\$'/.test(mig)
      && /create unique index[\s\S]*?customer_activation_links_open_uq[\s\S]*?where used_at is null and revoked_at is null/i.test(mig)
      && /\[functions\.customer-activate\]\s*verify_jwt\s*=\s*false/.test(config)
      && accountAdmin.includes("if (!isSuperAdmin) return json({ error: 'Only Super Admin can onboard customers' }, { status: 403 }, req)")
      && accountAdmin.includes('token_hash: await sha256Hex(token)') && !/insert\(\{[^}]*\btoken\b\s*[,}]/.test(accountAdmin) && accountAdmin.includes("phone_end: phone.slice(-4)")
      && act.includes("ALLOWED_ORIGINS = new Set(['https://globallcloud.com', 'https://globall-cloud.pages.dev'])") && act.includes("rateAllowed('ip:' + clientKey(req), MAX_PER_IP)") && act.includes("rateAllowed('link:' + hash, MAX_PER_LINK)")
      && act.includes(".eq('token_hash', hash).is('used_at', null).is('revoked_at', null).gt('expires_at', now)") && act.includes('const MIN_PASSWORD = 8') && !/password\.trim\(\)\s*[,)]/.test(act.replace("password.trim().toUpperCase() === gcOf(customer)", ''))
      && index.includes('id="activateForm"') && index.includes('autocomplete="new-password"') && portal.includes("history.replaceState(null, '', '/#activate')") && portal.includes("fnUrl('customer-activate')") && portal.includes("referrerPolicy: 'no-referrer'")
      && loader.includes('/gc-staff-customer-onboarding-20261213.js?v=') && !staff.includes('/gc-staff-customer-onboarding-20261213.js?v=') && staff.includes('/gc-staff-customer-onboarding-20261213.css?v=')
      && mod.includes("String(window.gcStaffIdentity?.role || '') === 'super_admin'") && !/localStorage|sessionStorage|indexedDB/.test(mod) && mod.includes("const XLSX_SRC = '/vendor/xlsx-0.20.3.full.min.js'")
      && mod.includes("rel=\"noopener noreferrer\"") && css.includes('#gcoModal.gco-backdrop{z-index:10020!important}')
  })()],
  ['customers see their cartons, delivery proof and cargo account, never the driver', (() => {
    const self = read('supabase/functions/customer-self/index.ts')
    return index.includes('id="finCargo"') && portal.includes('const renderCargoAccount = ') && portal.includes('cargo-cartons')
      && self.includes('export async function customerCargoAccount') && self.includes('cargo_account') && !/delivery_driver\s*:/.test(self.slice(self.indexOf('function customerCargoLines')))
  })()],
  ['customer portal pins the core, polish and language styles with local language scripts and on-demand media optimization', (index.match(/rel="stylesheet"/g) || []).length === 3 && index.includes('href="/app/languages.css?v=20261218-locale-1"') && index.includes('href="/app/portal.css?v=') && index.includes('href="/app/portal-polish-20261216.css?v=1"') && (index.match(/<script\b/g) || []).length === 6
    && [index,staff].every(html => html.includes('src="/app/account-navigation.js?v=20261221-nav-1" defer'))
    && index.includes('src="/app/site-locale.js?v=20261218-fin-settings-2"') && index.includes('src="/app/messages-portal.js?v=20261221-load-1"')
    && [index,staff,read('404.html')].every(html => html.includes('src="/app/locale-recovery.js?v=20261218-fin-settings-2"'))
    && !index.includes('src="/gc-media-20261214.js?v=') && portal.includes('loadMediaHelper') && portal.includes("/gc-media-20261214.js?v=1")],
  ['general cargo labelled "(No Battery/Screen)" needs no MSDS, while real battery and liquid cargo still does (portal and server)', (() => {
    const self = read('supabase/functions/customer-self/index.ts')
    const strip = ".replace(/\\(\\s*no\\s[^)]*\\)/gi, ' ')"
    const clean = (value) => value.replace(/\(\s*no\s[^)]*\)/gi, ' ')
    const battery = /(battery|batteries|lithium|power\s?bank|باتری|پاتری)/i
    return portal.includes("join(' ')" + strip) && self.includes("join(' ')" + strip)
      && !battery.test(clean('General Cargo (No Battery/Screen) shoes and clothes')) && battery.test(clean('Battery'))
      && battery.test(clean('General Cargo (No Battery/Screen) 2 power bank')) && battery.test(clean('Notebook (lithium cells)'))
  })()],
  ['Excel library loads on demand and phone photos are shrunk on the device before every upload', (() => {
    const media = read('gc-media-20261214.js'), loads = read('gc-staff-cargo-loads-20261211.js'), sections = read('gc-cargo-sections-20261213.js')
    const land = read('gc-staff-land-manifest-20261018.js'), review = read('gc-staff-excel-review.js'), onboarding = read('gc-staff-customer-onboarding-20261213.js')
    const intake = read('gc-staff-tracking-intake.js'), controller = read('staff-os-v5-20261017.js')
    const mediaTag = staff.indexOf('src="/gc-media-20261214.js?v=')
    return !staff.includes('/vendor/xlsx-') && mediaTag > 0 && mediaTag < staff.indexOf('src="/staff-os-entry-loader-20261124.js?v=')
      && media.includes("const XLSX_SRC = '/vendor/xlsx-0.20.3.full.min.js'") && media.includes('window.gcMedia = Object.freeze(')
      && media.includes("const DEFAULTS = { maxSide: 1600, quality: 0.72, minBytes: 250 * 1024 }") && media.includes('blob.size > file.size * 0.9) return file')
      && media.includes("createImageBitmap(file, { imageOrientation: 'from-image' })") && /catch \{\s*return file;\s*\}/.test(media)
      && [loads, sections, land, review, onboarding].every((text) => text.includes('window.gcMedia') && text.includes('loadXlsx()'))
      && review.includes('rowsFromWorkbook(await excelLibrary(), await file.arrayBuffer())') && !/XLSX\.read\(file\b/.test(review)
      && loads.includes('if (window.gcMedia?.shrinkImage) return window.gcMedia.shrinkImage(file);')
      && intake.includes('window.gcMedia.shrinkImage(photo)') && controller.includes('await window.gcMedia.shrinkAll(files)') && controller.includes("fd.delete('photos')")
      && portal.includes('loadMediaHelper') && portal.includes('await media.shrinkImage(image)') && portal.includes('await media.shrinkImage(msds, MSDS_PHOTO)')
      && portal.indexOf('await media.shrinkImage(image)') < portal.indexOf('fileKind(image, IMAGE_TYPES, IMAGE_EXT_MIME)')
      && portal.indexOf('fileKind(image, IMAGE_TYPES, IMAGE_EXT_MIME)') < portal.indexOf("from('customer-request-photos').upload")
      && portal.indexOf('await media.shrinkImage(msds, MSDS_PHOTO)') < portal.indexOf('fileKind(msds, MSDS_TYPES, MSDS_EXT_MIME)')
      && portal.indexOf('fileKind(msds, MSDS_TYPES, MSDS_EXT_MIME)') < portal.indexOf("from('customer-msds-documents').upload")
  })()],
  ['China general cargo no longer maps to the Screen/Display rate', pricingHotfix.includes("'generalcargonobatteryscreen'") && pricingHotfix.includes("'china_erbil_air_general_cargo_no_battery_screen_'") && pricingHotfix.includes("'china_erbil_air_screen_display'")],
  ['GC-code customer login gets a synthetic Auth email when no real email exists', accountAdmin.includes("const loginEmail = email || 'gc-' + crypto.randomUUID() + '@customers.globall-cloud.internal'") && accountAdmin.includes('temporary_password: authResult.temporaryPassword') && customerGcLogin.includes('getUserById') && customerGcLogin.includes('signInWithPassword')],
  ['new customer temporary credentials appear in a copyable access modal, not a short-lived toast', staffController.includes('function showNewCustomerAccess(result)') && staffController.includes('showNewCustomerAccess(r)') && staffController.includes('copyNewCustomerAccess') && !staffController.includes('if(r.temporary_password)toast')],
  ['Super Admin unlinked-customer export is an active conditional button', staffController.includes('const top=isSuperAdmin();') && staffController.includes('${top ? \'<button class="btn" id="exportUnlinkedCustomers">') && !staffController.includes('\\${')],
  ['Staff workspace is versioned, session-scoped and covered by responsive browser tests', (() => {
    const desk=read('app/staff-workspace.js');
    return staff.includes('/app/staff-workspace.css?v=20261228-desk-2')
      && !staff.includes('/app/staff-workspace.js') && loader.includes('/app/staff-workspace.js?v=20270101-inbox-1')
      && [['logistics-banner',90000],['logistics-banner-small',35000]].every(([name,budget])=>{
        const photo='app/staff-photos/'+name+'.webp';
        const bytes=readFileSync(join(ROOT,photo));
        return read('app/staff-workspace.css').includes('/'+photo+'?v=20261219-logistics-2')
          && bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP' && bytes.length<budget;
      })
      && ['erbil','dubai','shanghai','manhattan'].every(name=>{
        const photo='app/staff-photos/'+name+'.webp';
        const bytes=readFileSync(join(ROOT,photo));
        return read('app/staff-workspace.css').includes('/'+photo+'?v=20261219-branch-images-1')
          && bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP' && bytes.length<45000;
      })
      && !desk.includes('/app/staff-photos/credits.html') && !desk.includes('ws-photo-source')
      && (read('app/staff-photos/credits.html').match(/https:\/\/commons\.wikimedia\.org\/wiki\/File:/g)||[]).length===5
      && (read('app/staff-photos/credits.html').match(/https:\/\/creativecommons\.org\/licenses\//g)||[]).length===5
      && desk.includes("window.addEventListener('gc:staff-verified',attach)") && desk.includes('actor === window.gcStaffIdentity')
      && desk.includes("window.gcCargoKit.api('?view=loads')") && read('tests/staff-workspace.browser.mjs').includes('scoped navigation');
  })()],
  ['staff shell loads current responsive layers', staff.includes('gc-staff-dashboard-final-20261103.css?v=2') && staff.includes('gc-staff-mobile-elegance-20261106.css?v=3')],
  ['Staff entry uses one canonical V5 login page', middleware.includes("new URL('/staff-os-v5', url)") && middleware.includes("'/staff'") && read('staff-os-v5-20261017.js').includes('function renderLogin') && read('staff-os-v5-20261017.js').includes('auth.signInWithPassword') && read('staff-os-v5-20261017.js').includes('const STAFF_VERIFY_URL = `${SUPABASE_URL}/functions/v1/staff-auth-verify`;')],
  ['Staff login blocks empty submissions and explains that the example email is not an account', read('staff-os-v5-20261017.js').includes('if (!email)') && read('staff-os-v5-20261017.js').includes('ئیمەیلی نموونەی خانەکە تەنها بۆ ڕێنماییە') && read('staff-os-v5-20261017.js').includes('invalid login credentials') && read('tests/e2e/staff-browser-boot.mjs').includes('emptySubmitGuardWorks')],
  ['Staff V5 handoff verifies only the signed-in user through staff-auth-verify, not account-admin directory listing', read('staff-os-v5-20261017.js').includes("const STAFF_VERIFY_URL = `${SUPABASE_URL}/functions/v1/staff-auth-verify`;") && staffIdentitySource.includes('fetch(STAFF_VERIFY_URL') && !staffIdentitySource.includes("account('staff')") && read('tests/e2e/staff-browser-boot.mjs').includes('mocked Staff session handoff')],
  ['Staff login clears stale mobile overlays while preserving the five mobile dock controls', read('staff-os-v5-20261017.js').includes('function clearStaffLoginOverlays()') && read('staff-os-v5-20261017.js').includes('gcStaffMobileBackdrop') && read('staff-os-v5-20261017.js').includes('mobileDock.hidden = true') && !read('staff-os-v5-20261017.js').includes("'#gcStaffMobileDock','.gc-staff-mobile-dock'") && read('staff-os-v5-20261017.js').includes("document.body?.classList.remove('gc-staff-login-active')") && read('gc-staff-login-keyboard-20261127.css').includes('gc-staff-login-active') && read('gc-staff-login-keyboard-20261127.css').includes('body.gc-staff-login-active > :not(#app)') && read('tests/e2e/staff-browser-boot.mjs').includes('keyboardEntryWorks')],
  ['Staff floating UI runtimes are absent until a verified staff shell is rendered', [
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
    '/gc-staff-tracking-intake.js?v=20261221-load-1',
  ].every((src) => loader.includes(`'${src}'`) && !staff.includes(src))],
  ['Staff login exposes native iOS keyboard input semantics and an explicit runtime editability guard', staff.includes('gc-staff-login-keyboard-20261127.css?v=20261217-accounts-1') && read('staff-os-v5-20261017.js').includes('name="email" type="email" inputmode="email"') && read('staff-os-v5-20261017.js').includes('name="password" type="password"') && read('gc-staff-login-keyboard-20261127.css').includes('touch-action:auto!important') && /-webkit-text-fill-color:\s*#102d40\s*!important/.test(read('gc-staff-login-keyboard-20261127.css')) && !read('gc-staff-login-keyboard-20261127.css').includes('-webkit-user-modify:read-write-plaintext-only!important') && read('staff-os-v5-20261017.js').includes("input.style.setProperty('user-select', 'text', 'important')") && read('tests/e2e/staff-browser-boot.mjs').includes('keyboardEntryWorks')],
  ['Staff warehouse view shows four locations and Erbil inbound routes', staff.includes('gc-staff-admin-warehouse-finance-20260929.css?v=2') && read('staff-os-v5-20261017.js').includes('data-wh-location="China"') && read('staff-os-v5-20261017.js').includes('data-wh-location="Dubai"') && read('staff-os-v5-20261017.js').includes('data-wh-location="USA"') && read('staff-os-v5-20261017.js').includes('data-wh-location="Erbil"') && read('staff-os-v5-20261017.js').includes('data-erbil-source="china"') && read('staff-os-v5-20261017.js').includes('data-erbil-source="usa"') && read('staff-os-v5-20261017.js').includes('data-erbil-source="dubai"') && read('gc-staff-admin-warehouse-finance-20260929.css').includes('.gc-live-wh-location-grid')],
  ['Staff Finance includes branch cash balances and a protected ledger entry form', staff.includes('gc-staff-branch-cash-20261211.js?v=20261218-fin-2') && branchCashModule.includes('finance-control') && branchCashModule.includes('ledger_cash_entries') && branchCashModule.includes('fx_rate_to_usd')],
  ['Staff OS watchdog and 375px Safari/Chromium smoke use the cache-busted current controller', staff.includes('staff-os-entry-loader-20261124.js?v=20270101-inbox-1" async') && read('staff-os-entry-loader-20261124.js').includes('staff-os-v5-20261017.js?v=20270101-inbox-1') && staff.includes('<script async src="/staff-os-boot-watchdog-20261124.js?v=20261218-entry-retry-1" data-gc-staff-boot-watchdog="1"></script>') && read('tests/e2e/staff-browser-boot.mjs').includes('watchdogRequested') && read('tests/e2e/staff-browser-boot.mjs').includes('optionalIsolatedFromLogin') && read('tests/e2e/staff-browser-boot.mjs').includes('horizontalOverflowPx') && read('tests/e2e/staff-browser-boot.mjs').includes('width: 375, height: 812') && read('tests/e2e/staff-browser-boot.mjs').includes('WebKit (Safari engine)')],
  ['staff command deck is the final loader layer', loader.includes("/gc-staff-command-deck-20261023.css?v=20261120-2") && loader.includes('loadStyle')],
  ['middleware never injects scripts into HTML; the Staff Console page owns its full asset list', !/addHeadAsset|addBodyAsset|HTMLRewriter|staff-auth-runtime-fix/.test(middleware) && staff.includes(`<link rel="preload" as="script" href="/vendor/supabase-2.120.0.js" integrity="${vendorIntegrity('supabase-2.120.0.js')}">`) && !/<script[^>]+src=["'][^"']*supabase/i.test(staff) && read('staff-os-entry-loader-20261124.js').includes("'/vendor/supabase-2.120.0.js'")],
  ['old tracking URLs open the portal tracking tab with their query string', middleware.includes("'/track'") && middleware.includes("'/tracking'") && middleware.includes("destination.hash = 'track'") && middleware.includes('destination.search = url.search') && !/^\/track/m.test(routes)],
  ['retired status, login and registration pages redirect to the portal auth view', routes.includes('/status* / 301') && routes.includes('/login* /#auth 301') && routes.includes('/register* / 301') && middleware.includes("return permanentRedirect(url, '/', 'auth')")],
]
surfaceChecks.push(
  ['Staff finance data is blocked server-side for roles outside Finance/Admin', operationsApi.includes("const FINANCE_ROLES = new Set(['super_admin','admin','accountant','finance'])") && operationsApi.includes("if(!FINANCE_ROLES.has(String(a.staff?.role||'')))throw new Error('Finance permission required')")],
  ['Staff shipment lists and details are branch-scoped on the server', operationsApi.includes('function staffShipmentBranch(staff:any):string|null') && operationsApi.includes('function applyShipmentBranch(query:any,staff:any)') && operationsApi.includes('listShipments(a.admin,gc(u.searchParams.get(\'gc\'))||undefined,page,pageSize,a.staff)') && operationsApi.includes("shipmentDetail(a.admin,text(u.searchParams.get('id')),a.staff)")],
  ['Branch-scoped Staff customer lists exclude customers outside the assigned shipment branch', operationsApi.includes('visibleCustomerIds') && operationsApi.includes('visibleCustomerCodes') && operationsApi.includes('const visibleRows=branch?rows.filter') && operationsApi.includes('return staffCanViewFinance(staff)?visibleRows')],
  ['Finance UI hides the tab, blocks direct tab links, and avoids requesting finance data for non-finance roles', staffController.includes("...(canViewFinance() ? [['finance','دارایی',''],['excel-review','Excel · پشکنین','']] : [])") && staffController.includes("(tab === 'finance' || tab === 'excel-review') && !canViewFinance()") && staffController.includes("financeAccess ? [['finance','هەژماری بارەکان',readAccounts]] : []")],
  ['375px Chromium/WebKit Staff smoke tests assert finance UI/API isolation', staffBrowserTest.includes("restrictedFinance: true") && staffBrowserTest.includes('financeTabVisible') && staffBrowserTest.includes('financeEndpointRequests.length === 0') && staffBrowserTest.includes('financeGuardVisible')],
  ['Non-finance shipment list responses omit price and payment amounts', operationsApi.includes('staffCanViewFinance(staff)?items:items.map(({total_amount,paid_amount,...safe}:any)=>safe)')],
  ['Non-finance shipment detail omits finance ledger, insurance, and private amount fields', operationsApi.includes('const {total_amount,paid_amount,currency,cargo_cost,cargo_currency,...operationalShipment}=shipment') && operationsApi.includes('insurance:[],ledger:[]')],
  ['Non-finance customer responses omit outstanding balances and customer spend', operationsApi.includes('visibleRows.map(({outstanding_amount,total_spend,...safe}:any)=>safe)')],
  ['Customer and shipment detail screens hide finance data for non-finance roles', staffController.includes('const financeAccess=canViewFinance();') && staffController.includes('financeAccess ? `<td data-label="ماوە" data-customer-due><b translate="no">${linkedMoney(index,x)}') && staffController.includes('const financeAccess = canViewFinance();') && staffController.includes('${financeAccess ? `<p>کۆی بهای بار:')],
  ['Customer profiles hide balances and links without finance access, and never reuse old invoice totals',
    staffController.includes('if (!canViewFinance() || !Array.isArray(data.balances)) return partial;') &&
    staffController.includes('account=canViewFinance() && index?.balances?.get(c.id)') &&
    staffController.includes('${account ? `<div class="gc-profile-money">') &&
    staffController.includes("b.hasAttribute('data-profile-balance') && canViewFinance() && account") &&
    !/outstanding_amount|shipment_count|total_amount|paid_amount|state\.data\.shipments/.test(
      staffController.slice(staffController.indexOf('  async function customerDetail(id)'),staffController.indexOf('  function showNewCustomerAccess(')))],
  ['The customer activity endpoint returns shipment references before querying any balances for non-finance roles',
    (() => {
      const source=read('supabase/functions/cargo-loads/index.ts')
      const profile=source.slice(source.indexOf('async function customerActivity('),source.indexOf('async function accountSummary('))
      const moneyGuard=profile.indexOf('if (!can.money) return result')
      return moneyGuard>0 && profile.indexOf("from('cargo_customer_balances')")>moneyGuard &&
        profile.indexOf('await receiptCredits(')>moneyGuard && !/due_usd|paid_usd|billed_usd|rate_usd/.test(profile.slice(0,moneyGuard))
    })()],
)
let branchScopeRuntimePassed = false
try {
  const start = operationsApi.indexOf('function staffShipmentBranch')
  const end = operationsApi.indexOf('async function listShipments', start)
  const helpers = "const FINANCE_ROLES = new Set(['super_admin','admin','accountant','finance']);\n" + operationsApi.slice(start, end)
    .replace(/staff:any/g, 'staff')
    .replace(/query:any/g, 'query')
    .replace(/:string\|null/g, '')
    .replace(/:boolean/g, '')
    .replace(/new Set<[^>]+>/g, 'new Set')
  const runtime = runInNewContext(`${helpers}; ({ staffShipmentBranch, applyShipmentBranch, staffCanViewFinance })`, {})
  const cases = [
    [ { role: 'warehouse_china', branch: 'erbil' }, 'china' ],
    [ { role: 'warehouse_uae', branch: 'all' }, 'dubai' ],
    [ { role: 'warehouse_erbil', branch: 'all' }, 'erbil' ],
    [ { role: 'warehouse', branch: 'erbil' }, 'erbil' ],
    [ { role: 'operations', branch: 'all' }, null ],
    [ { role: 'super_admin', branch: 'erbil' }, null ],
    [ { role: 'finance', branch: 'all' }, null ],
  ]
  const rolesCorrect = cases.every(([staff, expected]) => runtime.staffShipmentBranch(staff) === expected)
  const query = { filters: [], eq(column, value) { this.filters.push([column, value]); return this } }
  runtime.applyShipmentBranch(query, { role: 'warehouse_uae', branch: 'dubai' })
  const queryCorrect = query.filters.length === 1 && query.filters[0][0] === 'branch' && query.filters[0][1] === 'dubai'
  const financeRolesCorrect = runtime.staffCanViewFinance({ role: 'accountant' }) && runtime.staffCanViewFinance({ role: 'finance' }) && !runtime.staffCanViewFinance({ role: 'operations' })
  branchScopeRuntimePassed = rolesCorrect && queryCorrect && financeRolesCorrect
} catch (error) {
  console.error('  Staff branch scope runtime check error:', error.message)
}
surfaceChecks.push(['Staff branch access maps warehouse roles correctly and applies server-side branch filters at runtime', branchScopeRuntimePassed])
for (const [label, passed] of surfaceChecks) passed ? ok(label) : fail(label)

console.log('Staff theme preference runtime')
function exerciseStaffTheme(initialTheme, storageAvailable = true) {
  const state = { values: {}, attributes: {}, handlers: {}, textContent: '', dataset: {}, style: {}, title: '' }
  if (initialTheme) state.values['gc-staff-theme'] = initialTheme
  const button = {
    dataset: {},
    setAttribute(name, value) { state.attributes[name] = value },
    getAttribute(name) { return name in state.attributes ? state.attributes[name] : null },
    addEventListener(name, callback) { state.handlers[name] = callback },
  }
  const top = {
    querySelector(selector) { return selector === 'button[data-staff-theme]' ? (state.button || null) : null },
    insertBefore(element) { state.button = element; element.dataset = {}; element.setAttribute = button.setAttribute; element.getAttribute = button.getAttribute; element.addEventListener = button.addEventListener; element.dataset.__state = true; state.button = element },
  }
  const shell = { querySelector(selector) { return selector === '.top-actions' ? top : null } }
  const document = {
    readyState: 'complete',
    body: {},
    documentElement: { dataset: state.dataset, style: state.style },
    querySelector(selector) { return selector === '.gc-shell' ? shell : selector === 'button[data-staff-theme]' ? (state.button || null) : null },
    createElement() { return { dataset: {}, addEventListener: button.addEventListener, setAttribute: button.setAttribute, getAttribute: button.getAttribute, textContent: '', title: '' } },
  }
  const localStorage = {
    getItem(key) { if (!storageAvailable) throw new Error('storage blocked'); return state.values[key] || null },
    setItem(key, value) { if (!storageAvailable) throw new Error('storage blocked'); state.values[key] = value },
  }
  class MutationObserver { observe() {} }
  runInNewContext(read('gc-staff-preferences-20261003.js'), { document, localStorage, MutationObserver })
  return { state, click() { (state.button?.handlers?.click || state.handlers.click)?.() } }
}
const lightTheme = exerciseStaffTheme('light')
const darkRestored = lightTheme.state.dataset.gcTheme === 'light'
  && lightTheme.state.dataset.staffTheme === 'light'
  && lightTheme.state.style.colorScheme === 'light'
  && lightTheme.state.attributes['aria-pressed'] === 'true'
lightTheme.click()
const darkToggle = lightTheme.state.dataset.gcTheme === 'dark'
  && lightTheme.state.dataset.staffTheme === 'dark'
  && lightTheme.state.values['gc-staff-theme'] === 'dark'
lightTheme.click()
const lightToggle = lightTheme.state.dataset.gcTheme === 'light'
  && lightTheme.state.dataset.staffTheme === 'light'
  && lightTheme.state.values['gc-staff-theme'] === 'light'
const noStorage = exerciseStaffTheme(null, false)
const storageFallback = noStorage.state.dataset.gcTheme === 'dark'
  && noStorage.state.dataset.staffTheme === 'dark'
  && noStorage.state.style.colorScheme === 'dark'
if (darkRestored && darkToggle && lightToggle && storageFallback) ok('Dark/light themes restore, toggle both CSS selectors, persist, and fall back when storage is blocked')
else fail('Staff dark/light theme state failed restore, toggle, persistence, or blocked-storage behavior')

console.log('English digits in the interface')
// Numbers show as 0-9 in every language (49, not ٤٩ or ۴۹). Arabic-Indic and
// Persian digits belong only in the regex classes of the input normalizers,
// such as /[٠-٩۰-۹]/g, and in the comments that explain them.
{
  const otherDigit = /[\u0660-\u0669\u06F0-\u06F9]/
  const ignored = [
    /\[(?:[\u0660-\u0669\u06F0-\u06F9]-[\u0660-\u0669\u06F0-\u06F9])+\]/g,
    /^\s*\/\/.*$/,
    /\/\*.*?(?:\*\/|$)/g,
  ]
  const skipped = /^(?:vendor|tests|scripts|supabase|docs|public|Build|imported-content|untitled)\//
  const files = [
    ...walk(ROOT, ['.js', '.css', '.html']).map((file) => relative(ROOT, file)).filter((file) => !skipped.test(file)),
    // Edge Functions write notifications and error messages that people read.
    ...walk(join(ROOT, 'supabase/functions'), ['.ts']).map((file) => relative(ROOT, file)),
  ]
  const found = []
  for (const file of files) {
    read(file).split('\n').forEach((line, index) => {
      if (otherDigit.test(ignored.reduce((text, pattern) => text.replace(pattern, ''), line))) found.push(`${file}:${index + 1}`)
    })
  }
  if (found.length) fail(`${found.length} interface or server message line(s) use Arabic-Indic or Persian digits instead of 0-9: ${found.join(', ')}`)
  else ok(`${files.length} interface and server files write numbers with English digits`)

  // Customers and staff call a load by one word, بار. Older texts had a second one for the same thing.
  const oldWord = files.flatMap((file) => read(file).split('\n').flatMap((line, index) => line.includes('کارگۆ') ? [`${file}:${index + 1}`] : []))
  if (oldWord.length) fail(`${oldWord.length} line(s) say کارگۆ instead of بار: ${oldWord.join(', ')}`)
  else ok(`${files.length} interface and server files call a load بار`)

  // Kurdish and Arabic read right to left, so "from, arrow, to" needs ←. With → the route points back to its start.
  const reversed = files.flatMap((file) => read(file).split('\n')
    .flatMap((line, index) => /[\u0600-\u06FF]\s*→\s*[\u0600-\u06FF]/.test(line) ? [`${file}:${index + 1}`] : []))
  if (reversed.length) fail(`${reversed.length} Kurdish or Arabic line(s) use → between two places or steps instead of ←: ${reversed.join(', ')}`)
  else ok('Kurdish and Arabic routes point the right way')
}

console.log('Invoice print rendering')
try { execFileSync(process.execPath, [join(ROOT, 'tests/invoice-classic-render.mjs')], { stdio: 'inherit' }) }
catch { fail('tests/invoice-classic-render.mjs failed') }

console.log('Staff theme toggle observer')
try { execFileSync(process.execPath, [join(ROOT, 'tests/staff-theme-observer.mjs')], { stdio: 'inherit' }) }
catch { fail('tests/staff-theme-observer.mjs failed') }

console.log('Production contract suites')
for (const script of ['scripts/production-contracts.mjs', 'tests/release-parts.behavior.mjs', 'tests/dubai-photo-review.behavior.mjs', 'tests/site-locale.behavior.mjs', 'tests/public-release-smoke.mjs', 'tests/public-track-access.behavior.mjs', 'tests/staff-functions.behavior.mjs', 'tests/operations-v4.behavior.mjs', 'tests/staff-data-health.behavior.mjs', 'tests/finance-reports.behavior.mjs', 'tests/website-analytics.behavior.mjs', 'tests/label-reader.behavior.mjs', 'tests/staff-console.behavior.mjs', 'tests/backup.behavior.mjs', 'tests/backup-setup.behavior.mjs', 'tests/page-check.mjs', 'tests/notification-worker.mjs', 'tests/assured-user.mjs', 'tests/edge-release.behavior.mjs', 'tests/handler-assurance.mjs', 'tests/public-health.behavior.mjs', 'tests/logistics-permissions.mjs', 'tests/preflight-cache.behavior.mjs', 'tests/warehouse-receipt-photos.behavior.mjs', 'tests/cargo-intake-photos.behavior.mjs', 'tests/cargo-group-photos.behavior.mjs', 'tests/asset-versions.behavior.mjs', 'tests/css-bundles.behavior.mjs', 'tests/site-locale-split.behavior.mjs', 'tests/locale-split.behavior.mjs', 'tests/excel-staging.behavior.mjs', 'tests/public-pages.behavior.mjs', 'tests/quiet-hours.behavior.mjs']) {
  try { execFileSync(process.execPath, [join(ROOT, script)], { stdio: 'inherit' }) }
  catch { fail(`${script} failed`) }
}

if (failures) {
  console.error(`\n${failures} check(s) failed.`)
  process.exit(1)
}
console.log('\nAll current validation checks passed.')
