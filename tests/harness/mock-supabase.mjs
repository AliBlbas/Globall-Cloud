// Playwright network mock for visual checks of the Customer Portal and Staff Console.
// Nothing here reaches production: every Supabase request is answered locally with
// fixture data. Libraries are served from /vendor by the preview server, so any
// request to a third-party CDN is a regression and is answered with 404.

export const PROJECT_URL = 'https://ahslifnthiwfkmaswjno.supabase.co';
const USER_ID = '11111111-2222-4333-8444-555555555555';

const b64url = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
// The MFA helper decodes all three base64url parts, including the dummy signature.
const fakeJwt = (role) => `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({ sub: USER_ID, role: 'authenticated', email: role === 'staff' ? 'ops@example.com' : 'customer@example.com', exp: 4102444800, aud: 'authenticated' })}.${b64url('fixture')}`;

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
    { id: 'n0', title: 'کاڵاکانت گەیشتنە هەولێر', body: 'بار \u206653\u2069 · جۆر: \u2066SHEIN\u2069 · کێش: \u206614.2 kg\u2069', action_url: '/#cargo', event_key: 'cargo:cl2:erbil', created_at: day(0), read_at: null, kind: 'cargo_erbil_arrived' },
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
  // Goods in the loads to Erbil, shaped like customer-self's cargo_lines.
  cargo_lines: [
    { id: 'cl0', load_id: 'LCN1', load_code: 'CN-SEA-1', load_status: 'arrived', origin: 'china', mode: 'sea', billing_unit: 'cbm', stage: 'erbil', gc_code: 'GC-1005', item_type: 'GENERAL', boxes: 12, pieces: 0, dubai_weight_kg: null, weight_kg: 410, cbm: 1.5, rate_usd_per_kg: 180, amount_usd: 270, amount_iqd: 453600, fx_iqd_per_usd: 1680, payment_status: 'unpaid', dubai_received_dates: ['2026-11-20'], shipped_at: '2026-11-22T06:00:00Z', erbil_arrived_at: '2026-12-09T08:00:00Z', delivered_at: null, dubai_photos: [SIGNED_PHOTO], erbil_photos: [SIGNED_PHOTO], dubai_photo_count: 1, erbil_photo_count: 1, created_at: day(1) },
    { id: 'cl1', load_id: 'L54', load_code: '54', load_status: 'receiving', stage: 'dubai', gc_code: 'GC-1005', item_type: 'SHEIN', boxes: 2, pieces: 12, dubai_weight_kg: null, weight_kg: null, rate_usd_per_kg: null, amount_usd: null, amount_iqd: null, fx_iqd_per_usd: null, payment_status: 'unpaid', dubai_received_dates: ['2026-12-10'], shipped_at: null, erbil_arrived_at: null, delivered_at: null, dubai_photos: [SIGNED_PHOTO, SIGNED_PHOTO], erbil_photos: [], dubai_photo_count: 2, erbil_photo_count: 0, created_at: day(0) },
    { id: 'cl2', load_id: 'L53', load_code: '53', load_status: 'arrived', stage: 'erbil', gc_code: 'GC-1005', item_type: 'SHEIN', boxes: 4, pieces: 31, dubai_weight_kg: 13.9, weight_kg: 14.2, rate_usd_per_kg: 1.5, amount_usd: 21.3, amount_iqd: 35784, fx_iqd_per_usd: 1680, payment_status: 'unpaid', dubai_received_dates: ['2026-12-02', '2026-12-04'], shipped_at: '2026-12-05T06:00:00Z', erbil_arrived_at: '2026-12-09T08:00:00Z', delivered_at: null, dubai_photos: [SIGNED_PHOTO, SIGNED_PHOTO, SIGNED_PHOTO], erbil_photos: [SIGNED_PHOTO, SIGNED_PHOTO], dubai_photo_count: 11, erbil_photo_count: 2, created_at: day(-8) },
    { id: 'cl3', load_id: 'L53', load_code: '53', load_status: 'arrived', stage: 'delivered', gc_code: 'GC-1005', item_type: 'IHERB', boxes: 1, pieces: 6, dubai_weight_kg: null, weight_kg: 2.1, rate_usd_per_kg: 10, amount_usd: 21, amount_iqd: 35280, fx_iqd_per_usd: 1680, payment_status: 'paid', dubai_received_dates: ['2026-12-03'], shipped_at: '2026-12-05T06:00:00Z', erbil_arrived_at: '2026-12-09T08:00:00Z', delivered_at: '2026-12-10T12:00:00Z', dubai_photos: [SIGNED_PHOTO], erbil_photos: [SIGNED_PHOTO], dubai_photo_count: 1, erbil_photo_count: 1, created_at: day(-8) },
  ],
  // Tracking numbers registered before the parcels reached the warehouse, shaped like customer-self's prealerts.
  prealerts: customerPrealerts(),
});
// The rows of gc_warehouse_addresses that are in use, as the migration customer_warehouse_addresses leaves them.
export const warehouseAddresses = () => [
  { id: 'dubai', label: 'Dubai Main Gateway warehouse', supplier_note: null, phones: ['+971 50 720 6201', '+971 50 451 1341'],
    map_url: 'https://maps.app.goo.gl/vbaY2AGZgQGQ3XNR9', pickup_hours: '10:30–19:30', closed_days: [0], fields: [
      { key: 'country', label: 'Location', value: 'United Arab Emirates', pick: true },
      { key: 'first', label: 'First Name', value: '{code}' },
      { key: 'family', label: 'Family Name', value: '{name}' },
      { key: 'phone', label: 'Phone Number', prefix: '+971', value: '507206201' },
      { key: 'emirate', label: 'Emirates', value: 'Dubai', alt: 'دبي', pick: true },
      { key: 'city', label: 'City', value: 'Dubai', alt: 'دبي', pick: true },
      { key: 'district', label: 'District', value: 'Al Qusais Industrial Area 1', alt: 'القصيص منطقة صناعية 1', pick: true },
      { key: 'street', label: 'Street Name/Street Number/Nearby Landmark', value: 'Street 5th Al mulla warehouses-Al Qusais Ind.1' },
      { key: 'building', label: 'Building Number/Apartment Number', value: 'Warehouse B-24' },
      { key: 'detail', label: 'Detailed address(optional)', value: 'Global cloud company-GCX point shipping' },
      { key: 'postcode', label: 'Postcode', value: '0000' }] },
  { id: 'china-air', label: 'China Foshan Air warehouse', phones: ['+86 181 2874 1185'], map_url: null, pickup_hours: null, closed_days: [],
    supplier_note: '发货时务必请备注以下信息：\n产品名称：\n数量：\n是否带内置电池或者液体或者膏体？\n\n如不清楚填写，发货前请提前联系填好入仓资料，如货物资料不清晰，会导致拒收。谢谢合作。\n如有不清楚的，请致电咨询或者直接添加微信咨询（手机微信同号）', fields: [
      { key: 'receiver', label: '收货人', value: '{code}' },
      { key: 'phone', label: '电话', value: '18128741185' },
      { key: 'address', label: '地址', value: '广东省佛山市南海区里水镇草场海南州工业区32号 B区 212号-2459 ({code})' }] },
  { id: 'china-sea', label: 'China Foshan General / Sea warehouse', supplier_note: null, phones: [], map_url: null, pickup_hours: null, closed_days: [], fields: [] },
  { id: 'usa', label: 'USA warehouse', supplier_note: null, phones: [], map_url: null, pickup_hours: null, closed_days: [], fields: [] },
  { id: 'erbil', label: 'Erbil pickup office', supplier_note: null, phones: ['+964 751 727 1686', '+964 750 429 1341', '+964 750 768 1884'],
    map_url: 'https://maps.app.goo.gl/voDBiX3PwevoDjWJ8', pickup_hours: '09:00–17:00', closed_days: [5], fields: [
      { key: 'address', label: 'Address', value: {
        ckb: 'هەولێر، شەقامی 120 مەتری، هەولێری نوێ، تەنیشت پەیمانگای گەشە',
        ar: 'أربيل، شارع 120 متري، هوليري نوي، بجوار معهد گەشە',
        en: '120m Road, Hawleri Nwe, next to Gasha Institute, Erbil, Iraq' } }] },
];
const customerPrealerts = () => [
  { id: 'pc000000-0000-4000-8000-000000000001', tracking_number: 'SHEIN2026120077', origin: 'dubai', description: 'SHEIN · جلوبەرگ', expected_boxes: 2, status: 'waiting', received_at: null, load_code: null, load_status: null, item_id: null, added_by: 'customer', created_at: day(-1) },
  { id: 'pc000000-0000-4000-8000-000000000002', tracking_number: 'AMZ5550001112', origin: 'dubai', description: null, expected_boxes: null, status: 'waiting', received_at: null, load_code: null, load_status: null, item_id: null, added_by: 'staff', created_at: day(-2) },
  { id: 'pc000000-0000-4000-8000-000000000003', tracking_number: 'JTE300544429585', origin: 'dubai', description: 'iHerb', expected_boxes: 1, status: 'received', received_at: day(-3), load_code: '54', load_status: 'receiving', item_id: 'cl1', added_by: 'customer', created_at: day(-6) },
];
// customer-self POST actions the portal sends while a test runs.
export function customerSelfPost(posted) {
  if (posted.action === 'prealert_add') {
    const numbers = (Array.isArray(posted.data?.tracking_numbers) ? posted.data.tracking_numbers : []).map((t) => String(t).toUpperCase());
    const mine = new Set(customerPrealerts().map((p) => p.tracking_number));
    const results = numbers.map((t) => t === 'JTE111222333' ? { tracking_number: t, result: 'taken' }
      : mine.has(t) ? { tracking_number: t, result: 'exists', id: customerPrealerts().find((p) => p.tracking_number === t).id }
      : /^[A-Z0-9][A-Z0-9._/-]{3,59}$/.test(t) && !/^GCN?-/.test(t) ? { tracking_number: t, result: 'added', id: `pn-${t}` } : { tracking_number: t, result: 'invalid' });
    const summary = { added: 0, exists: 0, received: 0, taken: 0, invalid: 0 };
    results.forEach((r) => { summary[r.result] += 1; });
    const added = results.filter((r) => r.result === 'added').map((r) => ({ id: r.id, tracking_number: r.tracking_number, origin: posted.data?.origin || 'dubai', description: posted.data?.description || null, expected_boxes: posted.data?.expected_boxes ?? null, status: 'waiting', received_at: null, load_code: null, load_status: null, item_id: null, added_by: 'customer', created_at: new Date().toISOString() }));
    return { ok: true, results, summary, prealerts: [...added, ...customerPrealerts()] };
  }
  if (posted.action === 'prealert_cancel') return { ok: true, id: posted.data?.id, prealerts: customerPrealerts().filter((p) => p.id !== posted.data?.id) };
  return { ok: true };
}

// Loads (کارگۆ: land, air, sea) sample data for the Staff Console. Names and codes are invented.
const CARGO_L1 = '7a1f0000-0000-4000-8000-000000000054', CARGO_L0 = '7a1f0000-0000-4000-8000-000000000053';
const cargoLines = () => [
  ['GC-1005', 'شیلان ئەحمەد', 'SHEIN', 4, 31, 14.2, 1.5, true], ['GC-1012', 'ڕێبین عومەر', 'SHEIN', 2, 12, 6.8, 1.25, true],
  ['GC-1012', 'ڕێبین عومەر', 'IHERB', 1, 6, 2.1, 10, true], ['GC-1031', 'دلنیا کەریم', 'E.L.C', 3, 9, 8.4, 3.75, false],
  ['GC-1044', 'ئاراس حەسەن', 'C.O.S', 2, 5, null, 4, false], [null, 'HIPER CO', 'CAR PART', 6, 0, 41.5, 4, false],
].map(([gc, name, type, boxes, pieces, kg, rate, delivered], i) => ({
  id: `7a1f0000-0000-4000-8000-0000000001${String(i).padStart(2, '0')}`, load_id: CARGO_L0, directory_customer_id: gc ? `c0000000-0000-4000-8000-0000000010${i}` : null,
  handover_stage: delivered ? undefined : kg == null ? 'incomplete' : gc ? 'ready' : 'decision',
  contact_check: delivered || !gc ? undefined : { needs_phone:i===3, needs_portal:true },
  gc_code: gc, customer_label: name, item_type: type, boxes, pieces, dubai_weight_kg: null, weight_kg: kg, rate_usd_per_kg: rate,
  amount_usd: kg == null ? 0 : Math.round(kg * rate * 100) / 100, dubai_received_dates: ['2026-12-02', ...(i % 2 ? ['2026-12-04'] : [])],
  dubai_photo_count: 3, erbil_photo_count: kg == null ? 0 : 2, erbil_arrived_at: kg == null ? null : '2026-12-09T08:00:00Z',
  delivery_driver: delivered ? 'REBIN KIA' : null, delivered_at: delivered ? '2026-12-10T12:00:00Z' : null, payment_status: delivered ? 'paid' : 'unpaid', notes: null,
}));
const cargoCan = { role: 'super_admin', money: true, rates: true, origins: ['dubai', 'china', 'usa'], dubai: true, erbil: true, deliver: true, manage: true };
const CARGO_SEA = '7a1f0000-0000-4000-8000-0000000000c1', CARGO_AIR = '7a1f0000-0000-4000-8000-0000000000a1';
const cargoLoad = (id, code, status, extra = {}) => ({ id, load_code: code, status, origin: 'dubai', mode: 'land', billing_unit: 'kg', carrier_name: 'DARGUL', notes: null, opened_at: '2026-12-01T06:00:00Z', shipped_at: status === 'receiving' ? null : '2026-12-05T06:00:00Z', arrived_at: status === 'arrived' ? '2026-12-09T06:00:00Z' : null, closed_at: null, fx_iqd_per_usd: 1680, carrier_rates: { SHEIN: 1.25, 'E.L.C': 3, 'C.O.S': 3, IHERB: 8, 'CAR PART': 3 }, ...extra });
// The portal only renders https photo links, like the signed URLs customer-self returns.
const SIGNED_PHOTO = `${PROJECT_URL}/storage/v1/object/sign/warehouse-receipts/cargo/sample.svg?token=mock`;
const PIXEL = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="#c9b38f"/><rect x="40" y="70" width="220" height="160" fill="#a7845a" stroke="#6d5233" stroke-width="6"/><path d="M40 120h220" stroke="#6d5233" stroke-width="5"/><text x="150" y="190" font-size="28" text-anchor="middle" fill="#3b2b17" font-family="monospace">GC-1005</text></svg>');
// Tracking numbers customers registered before their parcels arrived.
const CARGO_PREALERTS = [
  { id: 'pa000000-0000-4000-8000-000000000001', tracking_number: 'SHEIN2026120001', origin: 'dubai', description: 'SHEIN · جلوبەرگ', expected_boxes: 3, created_at: '2026-12-12T08:00:00Z', added_by: 'customer', customer: { id: 'c0000000-0000-4000-8000-000000000012', gc_code: 'GC-1012', name: 'ڕێبین عومەر', has_account: true }, received_for_other: null },
  { id: 'pa000000-0000-4000-8000-000000000002', tracking_number: 'AMZ7781234500', origin: 'dubai', description: null, expected_boxes: null, created_at: '2026-12-11T08:00:00Z', added_by: 'staff', customer: { id: 'c0000000-0000-4000-8000-000000000015', gc_code: 'GC-1015', name: 'هێمن جەلال', has_account: false }, received_for_other: null },
  { id: 'pa000000-0000-4000-8000-000000000003', tracking_number: 'JTE111222333', origin: 'dubai', description: 'iHerb', expected_boxes: 1, created_at: '2026-12-10T08:00:00Z', added_by: 'customer', customer: { id: 'c0000000-0000-4000-8000-000000000012', gc_code: 'GC-1012', name: 'ڕێبین عومەر', has_account: true }, received_for_other: { gc_code: 'GC-1005', load_code: '53', received_on: '2026-12-02' } },
];
export function cargoLoadsMock(url, request) {
  const view = url.searchParams.get('view');
  const items = cargoLines();
  if (request.method() === 'POST') {
    const type = request.headers()['content-type'] || '';
    const posted = type.startsWith('application/json') ? (request.postDataJSON() || {}) : {};
    if (posted.action === 'prealert_add') {
      const numbers = String(posted.data?.tracking_numbers || '').split(/[\r\n,;]+/).map((t) => t.trim().toUpperCase()).filter(Boolean);
      const results = numbers.map((t) => t === 'JTE111222333' ? { tracking_number: t, result: 'taken', id: null, holder: { gc_code: 'GC-1005', name: 'شیلان ئەحمەد' } }
        : /^[A-Z0-9][A-Z0-9._/-]{3,59}$/.test(t) ? { tracking_number: t, result: 'added', id: 'new-' + t } : { tracking_number: t, result: 'invalid', id: null });
      const summary = { added: 0, exists: 0, received: 0, taken: 0, invalid: 0 };
      results.forEach((r) => { summary[r.result] += 1; });
      return { ok: true, results, summary, customer: { id: 'c0000000-0000-4000-8000-000000000012', gc_code: 'GC-1012', name: 'ڕێبین عومەر', has_account: false } };
    }
    if (posted.action === 'prealert_cancel') return { ok: true, cancelled: posted.data?.id };
    if (type.startsWith('multipart/')) return { ok: true, item: { ...items[0], load_id: CARGO_L1, boxes: 2, pieces: 12 }, load: cargoLoad(CARGO_L1, '54', 'receiving'), customer: { id: items[0].directory_customer_id, gc_code: 'GC-1005', name: 'شیلان ئەحمەد', whatsapp_phone: '+9647500000000', whatsapp_group_name: 'GC-1005 شیلان', has_account: true }, notification: { linked: true, queued: true }, whatsapp_text: 'Globall Cloud | GC-1005 · شیلان ئەحمەد\n✅ کاڵاکانت لە دوبەی وەرگیران · بار \u206654\u2069\nجۆر: \u2066SHEIN\u2069\nکارتۆن: 2 · دانە: 12\n2 وێنە' };
    return { ok: true, load: cargoLoad(CARGO_L1, '54', 'receiving'), item: items[0], updated: 0, delivered: 0 };
  }
  if (view === 'account_summary') return {ok:true, summary:{billed_usd:91,paid_usd:12,due_usd:80,credit_usd:1,debtors:2,unpriced_lines:1}};
  if (view === 'warehouse') {
    const place = url.searchParams.get('place'), erbil = place === 'erbil';
    const origin = erbil ? url.searchParams.get('origin') : place;
    const body = { ok:true, can:cargoCan, place, origin, has_dispatched:false, next:null, loads:[], items:[] };
    if (origin !== 'dubai') return body;
    const load = erbil ? cargoLoad(CARGO_L0, '53', 'arrived', {stock_cartons:11}) : cargoLoad(CARGO_L1, '54', 'receiving');
    const loads = erbil ? [load, cargoLoad(CARGO_AIR, 'DXB-AIR-1', 'shipped', {mode:'air', stock_cartons:0})] : [load];
    return { ...body, loads, items:items.filter(i => !erbil || !i.delivered_at).map(i => ({
      id:i.id, load_id:load.id, directory_customer_id:i.directory_customer_id, gc_code:i.gc_code,
      customer_label:i.customer_label, item_type:i.item_type, boxes:i.boxes, pieces:i.pieces, weight_kg:i.weight_kg,
      ...(erbil ? {cartons_in_erbil:i.boxes, cartons_expected:i.boxes, cartons_delivered:0, payment_status:i.payment_status,
        erbil_arrived_at:i.erbil_arrived_at} : {received_at:i.dubai_received_dates.at(-1), dubai_photo_count:i.dubai_photo_count}),
    })) };
  }
  if (view === 'prealerts') return { ok: true, origins: [url.searchParams.get('origin') || 'dubai'], prealerts: CARGO_PREALERTS };
  if (view === 'parcel') {
    const t = String(url.searchParams.get('tracking') || '').toUpperCase();
    const pre = CARGO_PREALERTS.find((p) => p.tracking_number === t && !p.received_for_other);
    if (pre) return { ok: true, parcel: null, prealert: { id: pre.id, tracking_number: t, origin: pre.origin, description: pre.description, expected_boxes: pre.expected_boxes, created_at: pre.created_at, added_by: pre.added_by, customer: { ...pre.customer, whatsapp_phone: null } } };
    return { ok: true, prealert: null, parcel: t === 'JTE111222333' ? { tracking_number: t, carrier: 'J&T', load_id: CARGO_L0, load_code: '53', origin: 'dubai', mode: 'land', item_id: items[0].id, gc_code: 'GC-1005', customer_label: 'شیلان ئەحمەد', item_type: 'SHEIN', received_on: '2026-12-02' } : null };
  }
  if (view === 'rate_coverage') return {ok:true, routes:[
    {origin:'dubai',mode:'land',types:6,estimates:3},
    {origin:'dubai',mode:'air',types:0,estimates:8},
    {origin:'dubai',mode:'sea',types:0,estimates:0},
    {origin:'china',mode:'air',types:0,estimates:3},
    {origin:'china',mode:'sea',types:0,estimates:1},
    {origin:'usa',mode:'air',types:0,estimates:1},
  ]};
  if (view === 'rates' && url.searchParams.get('mode') === 'sea') return { ok: true, can: cargoCan, origin: 'china', mode: 'sea', billing_unit: 'cbm', types: [{ item_type: 'GENERAL', sell_usd_per_kg: 180, carrier_usd_per_kg: 120, sort_order: 1, is_active: true }, { item_type: 'FURNITURE', sell_usd_per_kg: 210, carrier_usd_per_kg: 140, sort_order: 2, is_active: true }], customer_rates: [] };
  if (view === 'rates' && url.searchParams.get('mode') === 'air') return { ok: true, can: cargoCan, origin: url.searchParams.get('origin') || 'dubai', mode: 'air', billing_unit: 'kg', types: [], customer_rates: [] };
  if (view === 'rates') return { ok: true, can: cargoCan, origin: 'dubai', mode: 'land', billing_unit: 'kg', types: [['SHEIN', 1.5, 1.25], ['E.L.C', 3.75, 3], ['C.O.S', 4, 3], ['IHERB', 10, 8], ['CAR PART', 4, 3], ['CAR PART GAWRA', 4, 3.5]].map(([t, s, c], i) => ({ item_type: t, sell_usd_per_kg: s, carrier_usd_per_kg: c, sort_order: i, is_active: true })), customer_rates: [{ directory_customer_id: items[1].directory_customer_id, gc_code: 'GC-1012', name: 'ڕێبین عومەر', item_type: 'SHEIN', sell_usd_per_kg: 1.25 }] };
  if (view === 'customer') return { ok: true, customer: { id: items[0].directory_customer_id, gc_code: 'GC-1005', name: 'شیلان ئەحمەد', whatsapp_phone: '+9647500000000', whatsapp_group_name: 'GC-1005 شیلان', has_account: true, is_active: true } };
  if (view === 'item') return { ok: true, can: cargoCan, load: cargoLoad(CARGO_L0, '53', 'arrived'), item: items[0], customer: { id: items[0].directory_customer_id, gc_code: 'GC-1005', name: 'شیلان ئەحمەد', whatsapp_phone: '+9647500000000', whatsapp_group_name: 'GC-1005 شیلان', has_account: true }, dubai_photos: [PIXEL, PIXEL, PIXEL], erbil_photos: [PIXEL, PIXEL], whatsapp_text: 'Globall Cloud | GC-1005 · شیلان ئەحمەد\n📦 کاڵاکانت گەیشتنە هەولێر · بار \u206653\u2069\nجۆر: \u2066SHEIN\u2069 · کارتۆن: 4\nکێش: \u206614.2 kg\u2069\nنرخ: \u206614.2 kg × 1.5$ = 21.3$\u2069\nبە دینار: \u206635,784 IQD\u2069' };
  if (view === 'load' && url.searchParams.get('id') === CARGO_SEA) {
    const sea = [['GC-1005', 'شیلان ئەحمەد', 'GENERAL', 12, 410, 1.5, 180], ['GC-1012', 'ڕێبین عومەر', 'FURNITURE', 30, 980, 4.25, 210], [null, 'HIPER CO', 'GENERAL', 8, 300, null, 180]]
      .map(([gc, name, type, boxes, kg, cbm, rate], i) => ({ id: `7a1f0000-0000-4000-8000-0000000002${String(i).padStart(2, '0')}`, load_id: CARGO_SEA, directory_customer_id: gc ? `c0000000-0000-4000-8000-0000000020${i}` : null, gc_code: gc, customer_label: name, item_type: type, boxes, pieces: 0, dubai_weight_kg: null, weight_kg: kg, cbm, billing_unit: 'cbm', rate_usd_per_kg: rate, amount_usd: cbm == null ? 0 : Math.round(cbm * rate * 100) / 100, dubai_received_dates: ['2026-11-20'], dubai_photo_count: 2, erbil_photo_count: cbm == null ? 0 : 1, erbil_arrived_at: cbm == null ? null : '2026-12-09T08:00:00Z', delivery_driver: null, delivered_at: null, payment_status: 'unpaid', notes: null }));
    return { ok: true, can: cargoCan, load: { ...cargoLoad(CARGO_SEA, 'CN-SEA-1', 'arrived', { origin: 'china', mode: 'sea', billing_unit: 'cbm', carrier_name: 'SEA FREIGHT', carrier_rates: { GENERAL: 120, FURNITURE: 140 } }), lines: 3, customers: 3, boxes: 50, pieces: 0, weight_kg: 1690, cbm: 5.75, amount_usd: 1162.5 }, items: sea,
      summary: { types: [{ item_type: 'FURNITURE', lines: 1, boxes: 30, pieces: 0, weight_kg: 980, cbm: 4.25, amount_usd: 892.5, unweighed: 0, unpriced: 0, carrier_usd_per_kg: 140, carrier_cost_usd: 595, profit_usd: 297.5 }, { item_type: 'GENERAL', lines: 2, boxes: 20, pieces: 0, weight_kg: 710, cbm: 1.5, amount_usd: 270, unweighed: 1, unpriced: 0, carrier_usd_per_kg: 120, carrier_cost_usd: 180, profit_usd: 90 }],
        total: { lines: 3, customers: 3, boxes: 50, pieces: 0, weight_kg: 1690, cbm: 5.75, billing_unit: 'cbm', unweighed: 1, amount_usd: 1162.5, amount_iqd: 1953000, carrier_cost_usd: 775, profit_usd: 387.5, profit_iqd: 651000, unpriced: 0, missing_carrier_rates: 0, paid_usd: 0, fx_iqd_per_usd: 1680 } } };
  }
  if (view === 'load') {
    const kg = items.reduce((s, i) => s + (i.weight_kg || 0), 0), amount = items.reduce((s, i) => s + i.amount_usd, 0);
    const types = ['SHEIN', 'CAR PART', 'E.L.C', 'IHERB', 'C.O.S'].map((t) => { const rows = items.filter((i) => i.item_type === t); const w = rows.reduce((s, i) => s + (i.weight_kg || 0), 0); const a = rows.reduce((s, i) => s + i.amount_usd, 0); const c = cargoLoad(CARGO_L0, '53', 'arrived').carrier_rates[t]; return { item_type: t, lines: rows.length, boxes: rows.reduce((s, i) => s + i.boxes, 0), pieces: rows.reduce((s, i) => s + i.pieces, 0), weight_kg: Math.round(w * 100) / 100, amount_usd: Math.round(a * 100) / 100, unweighed: rows.filter((i) => i.weight_kg == null).length, unpriced: 0, carrier_usd_per_kg: c, carrier_cost_usd: Math.round(w * c * 100) / 100, profit_usd: Math.round((a - w * c) * 100) / 100 }; });
    const carrier = types.reduce((s, t) => s + t.carrier_cost_usd, 0);
    return { ok: true, can: cargoCan, load: { ...cargoLoad(CARGO_L0, '53', 'arrived'), lines: items.length, customers: 5, boxes: 18, pieces: 63, weight_kg: kg, amount_usd: amount }, items, summary: { types, total: { lines: items.length, customers: 5, boxes: 18, pieces: 63, weight_kg: Math.round(kg * 100) / 100, unweighed: 1, amount_usd: Math.round(amount * 100) / 100, amount_iqd: Math.round(amount * 1680), carrier_cost_usd: Math.round(carrier * 100) / 100, profit_usd: Math.round((amount - carrier) * 100) / 100, profit_iqd: Math.round((amount - carrier) * 1680), unpriced: 0, missing_carrier_rates: 0, paid_usd: 0, fx_iqd_per_usd: 1680 } } };
  }
  return { ok: true, can: cargoCan, market_fx:{id:'fixture-market',rate:1680,source:'auto:TNFX/IQD',checked_at:new Date().toISOString()}, loads: [
    { ...cargoLoad(CARGO_L1, '54', 'receiving'), lines: 23, customers: 17, boxes: 61, pieces: 402, weight_kg: 0, amount_usd: 0, arrived_lines: 0, delivered_lines: 0, paid_lines: 0 },
    { ...cargoLoad(CARGO_L0, '53', 'arrived'), lines: 6, customers: 5, boxes: 18, pieces: 63, weight_kg: 73, amount_usd: 247.3, arrived_lines: 5, delivered_lines: 3, ready_lines: 1, decision_lines: 1, paid_lines: 3 },
    { ...cargoLoad('7a1f0000-0000-4000-8000-000000000052', '48-52', 'closed'), lines: 88, customers: 61, boxes: 240, pieces: 1810, weight_kg: 912.4, amount_usd: 2211.6, arrived_lines: 88, delivered_lines: 88, paid_lines: 85 },
    { ...cargoLoad(CARGO_SEA, 'CN-SEA-1', 'arrived', { origin: 'china', mode: 'sea', billing_unit: 'cbm', carrier_name: 'SEA FREIGHT' }), lines: 3, customers: 3, boxes: 50, pieces: 0, weight_kg: 1690, cbm: 5.75, amount_usd: 1162.5, arrived_lines: 2, delivered_lines: 0, ready_lines: 2, decision_lines: 0, paid_lines: 0 },
    { ...cargoLoad(CARGO_AIR, 'CN-AIR-1', 'receiving', { origin: 'china', mode: 'air', carrier_name: 'AIR CARGO' }), lines: 4, customers: 3, boxes: 7, pieces: 40, weight_kg: 0, cbm: 0, amount_usd: 0, arrived_lines: 0, delivered_lines: 0, paid_lines: 0 },
    { ...cargoLoad('7a1f0000-0000-4000-8000-0000000000a2', 'DXB-AIR-1', 'shipped', { mode: 'air', carrier_name: 'AIR CARGO' }), lines: 9, customers: 8, boxes: 12, pieces: 70, weight_kg: 0, cbm: 0, amount_usd: 0, arrived_lines: 0, delivered_lines: 0, paid_lines: 0 },
  ], routes: { dubai: ['land', 'air'], china: ['air', 'sea'], usa: ['air'] } };
}

export const staffProfile = () => ({ id: USER_ID, role: 'super_admin', is_active: true, full_name: 'ئارام کەریم', email: 'ops@example.com', branch: 'all' });

const json = (route, body, status = 200, headers = {}) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });

export async function installMocks(page, { role = 'anon', overrides = {} } = {}) {
  const seen = [];
  const thirdParty = [];
  await page.route(/https:\/\/(cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com|fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\.sheetjs\.com)\/.*/, (route) => { thirdParty.push(route.request().url()); return route.fulfill({ status: 404, body: '' }); });
  // Never emit production analytics from fixtures. A synthetic empty response
  // would violate the integrity check on the Pages-injected script in WebKit.
  await page.route('https://static.cloudflareinsights.com/**', route => route.abort('blockedbyclient'));
  await page.route(/https:\/\/(www\.openstreetmap\.org|[a-z]\.tile\.openstreetmap\.org).*/, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>map</title><body style="margin:0;background:#dfe9ef"></body>' }));
  await page.route(`${PROJECT_URL}/**`, (route) => {
    const request = route.request();
    const url = new URL(request.url());
    seen.push(`${request.method()} ${url.pathname}${url.search}`);
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    const key = url.pathname.replace(/^\/functions\/v1\//, 'fn:').replace(/^\/rest\/v1\//, 'rest:');
    if (overrides[key]) return json(route, typeof overrides[key] === 'function' ? overrides[key](url, request) : overrides[key]);
    if (url.pathname.startsWith('/storage/v1/object/sign/')) return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: decodeURIComponent(PIXEL.slice(PIXEL.indexOf(',') + 1)) });
    if (url.pathname === '/auth/v1/user') return role === 'anon' ? json(route, { message: 'invalid' }, 401) : json(route, userFor(role));
    if (url.pathname === '/auth/v1/token') return json(route, sessionFor(role === 'anon' ? 'customer' : role));
    if (url.pathname.startsWith('/auth/v1/logout')) return route.fulfill({ status: 204 });
    if (key === 'fn:business-controls' && request.method()==='GET' && url.search==='?warehouse_count=1')
      return role==='staff' ? json(route,{ok:true,count:0}) : json(route,{error:'Forbidden'},403);
    if (key === 'fn:business-controls' && request.method()==='GET' && url.search==='?erbil_attention=1')
      return role==='staff' ? json(route,{ok:true,review:0}) : json(route,{error:'Forbidden'},403);
    if(key==='fn:business-controls' && role!=='anon' && request.method()==='GET' && url.search==='?case_count=1')
      return json(route,{ok:true,count:0});
    if(key==='fn:business-controls' && role==='customer' && request.method()==='POST' && request.postDataJSON()?.action==='arrivals')
      return json(route,{ok:true,rows:[],more:false,page:0});
    if(key==='fn:business-controls' && role==='customer' && request.method()==='POST' && request.postDataJSON()?.action==='wa_status')
      return json(route,{ok:true,ready:false,settings:{channel:false,eligible:false,history:[]}});
    if (key === 'fn:customer-self') {
      if (role !== 'customer') return json(route, { error: 'Unauthorized' }, 401);
      return json(route, request.method() === 'POST' ? customerSelfPost(request.postDataJSON() || {}) : customerPayload());
    }
    if (key === 'fn:customer-gc-login') return json(route, { session: sessionFor('customer') });
    if (key === 'fn:operations-v4/' && url.searchParams.get('kind') === 'pricing') return role === 'staff'
      ? json(route, { rates: [], exchange_rates: [], rules: [] })
      : json(route, { error: 'Forbidden' }, 403);
    if (key === 'fn:finance-control/' || key === 'fn:finance-control') return role === 'staff'
      ? json(route, { kind: 'finance', transactions: [], summary: {}, company_costs: [], customers: [], cash_entries: [], cash_balances: [] })
      : json(route, { error: 'Forbidden' }, 403);
    if (key === 'fn:cargo-loads') return role === 'staff' ? json(route, cargoLoadsMock(url, request)) : json(route, { error: 'Unauthorized' }, 401);
    // Excel review lists import batches as { batches: [...] }, like excel-import-control.
    if (key === 'fn:excel-import-control') return role === 'staff' ? json(route, request.method() === 'GET' ? { batches: [] } : { ok: true }) : json(route, { error: 'Forbidden' }, 403);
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
    if (key === 'rest:gc_warehouse_addresses' && role === 'customer') return json(route, warehouseAddresses());
    if (key.startsWith('rest:')) return json(route, [], 200, { 'content-range': '0-0/0' });
    if (key.startsWith('fn:')) return json(route, { ok: true, rows: [], items: [], data: [] });
    return json(route, {});
  });
  seen.thirdParty = thirdParty;
  return seen;
}

export async function seedSession(context, role, fixture) {
  if (role === 'anon') return;
  const session = fixture || sessionFor(role);
  const keys = role === 'staff'
    ? ['gc-staff-os-auth-v5-ahslifnthiwfkmaswjno']
    : ['sb-ahslifnthiwfkmaswjno-auth-token'];
  await context.addInitScript(({ keys, session }) => {
    for (const key of keys) localStorage.setItem(key, JSON.stringify(session));
  }, { keys, session });
}
