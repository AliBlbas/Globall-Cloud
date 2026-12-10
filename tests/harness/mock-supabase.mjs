// Playwright network mock for visual checks of the Customer Portal and Staff Console.
// Nothing here reaches production: every Supabase request is answered locally with
// fixture data. Libraries are served from /vendor by the preview server, so any
// request to a third-party CDN is a regression and is answered with 404.

export const PROJECT_URL = 'https://ahslifnthiwfkmaswjno.supabase.co';
const USER_ID = '11111111-2222-4333-8444-555555555555';

const b64url = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const fakeJwt = (role) => `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({ sub: USER_ID, role: 'authenticated', email: role === 'staff' ? 'ops@example.com' : 'customer@example.com', exp: 4102444800, aud: 'authenticated' })}.signature`;

export const userFor = (role) => ({
  id: USER_ID, aud: 'authenticated', role: 'authenticated',
  email: role === 'staff' ? 'ops@example.com' : 'customer@example.com',
  user_metadata: { full_name: role === 'staff' ? 'ئارام کەریم' : 'شیلان ئەحمەد' },
  app_metadata: { provider: 'email' }, created_at: '2026-01-01T00:00:00Z',
});

export const sessionFor = (role) => ({
  access_token: fakeJwt(role), refresh_token: 'refresh-token', token_type: 'bearer',
  expires_in: 3600, expires_at: 4102444800, user: userFor(role),
});

const day = (offset) => new Date(Date.UTC(2026, 11, 10 + offset, 9, 30)).toISOString();

const shipments = [
  { id: 'a1000000-0000-4000-8000-000000000001', tracking_id: 'GC-2026-4F7A21C9', customer_gc_code: 'GC-1005', customer_name: 'شیلان ئەحمەد', origin_key: 'china', dest_key: 'erbil', origin: 'Guangzhou', destination: 'Erbil', type: 'air', transport_mode: 'air', status: 'in_transit', operational_status: 'in_transit', current_step_index: 3, current_location_label: 'Dubai hub', eta: day(4), items_count: 6, carton_count: 6, box_count: 6, weight_kg: 142.5, volume_cbm: 0.86, total_amount: 1240, paid_amount: 600, currency: 'USD', cargo_description: 'Electronics accessories', created_at: day(-9), updated_at: day(-1), tracking_updated_at: day(-1) },
  { id: 'a1000000-0000-4000-8000-000000000002', tracking_id: 'GC-2026-9B03D5E1', customer_gc_code: 'GC-1005', customer_name: 'شیلان ئەحمەد', origin_key: 'china', dest_key: 'erbil', origin: 'Yiwu', destination: 'Erbil', type: 'sea', transport_mode: 'sea', status: 'at_warehouse', operational_status: 'at_warehouse', current_step_index: 1, current_location_label: 'Yiwu warehouse', eta: day(31), items_count: 24, carton_count: 24, box_count: 24, weight_kg: 860, volume_cbm: 4.2, total_amount: 2150, paid_amount: 0, currency: 'USD', cargo_description: 'Home textiles', created_at: day(-3), updated_at: day(-2), tracking_updated_at: day(-2) },
  { id: 'a1000000-0000-4000-8000-000000000003', tracking_id: 'GC-2026-1C88E0A4', customer_gc_code: 'GC-1005', customer_name: 'شیلان ئەحمەد', origin_key: 'dubai', dest_key: 'erbil', origin: 'Dubai', destination: 'Erbil', type: 'land', transport_mode: 'land', status: 'delivered', operational_status: 'delivered', current_step_index: 5, current_location_label: 'Erbil', eta: day(-12), items_count: 3, carton_count: 3, box_count: 3, weight_kg: 54, volume_cbm: 0.3, total_amount: 380, paid_amount: 380, currency: 'USD', cargo_description: 'Cosmetics', created_at: day(-30), updated_at: day(-12), tracking_updated_at: day(-12) },
];

export const customerPayload = () => ({
  profile: { kind: 'customer', id: 'c1000000-0000-4000-8000-000000000001', gc_code: 'GC-1005', code: 'GC-1005', name: 'شیلان ئەحمەد', email: 'customer@example.com', phone: '+964 750 000 0000', preferred_language: 'ckb' },
  shipments,
  cargo_items: [],
  invoices: [
    { id: 'i1', invoice_number: 'INV-2026-0142', shipment_id: shipments[0].id, total: 1240, paid_total: 600, currency: 'USD', status: 'partially_paid', issued_at: day(-8), due_at: day(6), created_at: day(-8) },
    { id: 'i2', invoice_number: 'INV-2026-0157', shipment_id: shipments[1].id, total: 2150, paid_total: 0, currency: 'USD', status: 'issued', issued_at: day(-2), due_at: day(12), created_at: day(-2) },
  ],
  payments: [{ id: 'p1', invoice_id: 'i1', amount: 600, currency: 'USD', method: 'cash', status: 'succeeded', created_at: day(-6) }],
  customer_transactions: [],
  ledger: [],
  notifications: [
    { id: 'n1', title: 'بارەکەت گەیشتە دوبەی', body: 'GC-2026-4F7A21C9 ئێستا لە Dubai hub ـە.', created_at: day(-1), read_at: null, kind: 'shipment' },
    { id: 'n2', title: 'فاکتوری نوێ', body: 'INV-2026-0157 دەرچوو.', created_at: day(-2), read_at: null, kind: 'invoice' },
    { id: 'n3', title: 'بارەکەت گەیشت', body: 'GC-2026-1C88E0A4 گەیاندرا.', created_at: day(-12), read_at: day(-11), kind: 'shipment' },
  ],
  chat_threads: [],
  quotes: [{ id: 'q1', origin_key: 'china', dest_key: 'erbil', transport_mode: 'sea', status: 'quoted', quoted_amount: 940, currency: 'USD', weight_kg: 400, volume_cbm: 2.1, created_at: day(-4) }],
  documents: [],
  pods: [],
  receipts: [{ id: 'r1', batch_code: 'YW-2612-07', warehouse: 'Yiwu', stage: 'received', gc_code: 'GC-1005', carton_count: 24, weight_actual: 860, received_at: day(-3), photos: [] }],
  events: [
    { id: 'e1', shipment_id: shipments[0].id, status_key: 'departed', title: 'لە گوانگژۆوە ڕۆیشت', location_label: 'Guangzhou', occurred_at: day(-6) },
    { id: 'e2', shipment_id: shipments[0].id, status_key: 'arrived_hub', title: 'گەیشتە دوبەی', location_label: 'Dubai hub', occurred_at: day(-1) },
  ],
  packages: [],
  warehouse_addresses: [{ id: 'w1', name: 'Yiwu Warehouse', country: 'China', address: 'Yiwu, Zhejiang', phone: '+86 000 0000' }],
});

export const staffProfile = () => ({ id: USER_ID, role: 'super_admin', is_active: true, full_name: 'ئارام کەریم', email: 'ops@example.com', branch: 'all' });

const json = (route, body, status = 200, headers = {}) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

export async function installMocks(page, { role = 'anon', overrides = {} } = {}) {
  const seen = [];
  const thirdParty = [];
  await page.route(/https:\/\/(cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com|fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\.sheetjs\.com)\/.*/, (route) => { thirdParty.push(route.request().url()); return route.fulfill({ status: 404, body: '' }); });
  await page.route(/https:\/\/(static\.cloudflareinsights\.com|www\.openstreetmap\.org|[a-z]\.tile\.openstreetmap\.org).*/, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>map</title><body style="margin:0;background:#dfe9ef"></body>' }));
  await page.route(`${PROJECT_URL}/**`, (route) => {
    const request = route.request();
    const url = new URL(request.url());
    seen.push(`${request.method()} ${url.pathname}${url.search}`);
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    const key = url.pathname.replace(/^\/functions\/v1\//, 'fn:').replace(/^\/rest\/v1\//, 'rest:');
    if (overrides[key]) return json(route, typeof overrides[key] === 'function' ? overrides[key](url, request) : overrides[key]);
    if (url.pathname === '/auth/v1/user') return role === 'anon' ? json(route, { message: 'invalid' }, 401) : json(route, userFor(role));
    if (url.pathname === '/auth/v1/token') return json(route, sessionFor(role === 'anon' ? 'customer' : role));
    if (url.pathname.startsWith('/auth/v1/logout')) return route.fulfill({ status: 204 });
    if (key === 'fn:customer-self') return role === 'customer' ? json(route, customerPayload()) : json(route, { error: 'Unauthorized' }, 401);
    if (key === 'fn:customer-gc-login') return json(route, { session: sessionFor('customer') });
    if (key === 'fn:staff-auth-verify') return role === 'staff' ? json(route, { authorized: true, staff: staffProfile() }) : json(route, { error: 'Forbidden' }, 403);
    if (key === 'fn:staff-data-health') return role === 'staff'
      ? json(route, {
        generated_at: '2026-12-10T09:00:00Z',
        quality: { missing_gc: 2, missing_mode: 0, missing_operational_status: 1, missing_timeline: 3, stale_72h: 4, tasks_open: 5 },
        workflow: { excel_review_pending: 6, notifications_failed: 1, notifications_failed_by_channel: { email: 1, whatsapp: 0, sms: 0 }, shipments_on_hold: 2 },
      })
      : json(route, { error: 'Forbidden' }, 403);
    if (key === 'fn:public-track') {
      const id = (url.searchParams.get('id') || url.searchParams.get('tracking') || url.searchParams.get('tracking_id') || '').toUpperCase();
      if (/^GC-\d{1,6}$/.test(id) && role === 'anon') return json(route, { error: 'Login required', code: 'login_required', tracking_key: 'customer_code' }, 401);
      const match = shipments.find((s) => s.tracking_id === id) || (/^GC-\d{1,6}$/.test(id) ? shipments[0] : null);
      if (!match) return json(route, { error: 'Shipment not found', tracking_key: 'tracking_id' }, 404);
      const events = customerPayload().events.filter((e) => e.shipment_id === match.id);
      return json(route, { tracking_key: 'tracking_id', customer_code: null, matching_shipments_count: 1, shipment: { ...match, customer_name: null, total_amount: null, paid_amount: null }, events });
    }
    if (key.startsWith('rest:')) return json(route, [], 200, { 'content-range': '0-0/0' });
    if (key.startsWith('fn:')) return json(route, { ok: true, rows: [], items: [], data: [] });
    return json(route, {});
  });
  seen.thirdParty = thirdParty;
  return seen;
}

export async function seedSession(context, role) {
  if (role === 'anon') return;
  const session = sessionFor(role);
  const keys = role === 'staff'
    ? ['gc-staff-os-auth-v5-ahslifnthiwfkmaswjno']
    : ['sb-ahslifnthiwfkmaswjno-auth-token'];
  await context.addInitScript(({ keys, session }) => {
    for (const key of keys) localStorage.setItem(key, JSON.stringify(session));
  }, { keys, session });
}
