// Exercise the real Staff scripts. All sessions, rows and writes are local fixtures.
import assert from 'node:assert/strict';
import { staffProfile } from './harness/mock-supabase.mjs';
import { launchStaffBrowser, staffPage } from './harness/staff-page.mjs';

const browser = await launchStaffBrowser();
const base = {
  customer_name: 'کڕیاری تاقیکردنەوە', customer_gc_code: 'GC-1001', status: 'in_transit',
  origin_warehouse: 'Dubai', destination_warehouse: 'Erbil', created_at: '2024-01-01T03:00:00Z',
  actual_weight_kg: 5, carton_count: 6, items_count: 25
};
const dispatch = '2026-11-21T22:51:32.197Z';
const shipments = [
  { ...base, id: 'a', updated_at:'2026-12-27T01:02:03.887788Z', tracking_id: 'GC-A', transport_mode: 'air', dispatched_at: dispatch,
    customer_goods_count: 2, cargo_item_count: 2, cargo_piece_count: 8, cargo_carton_count: 3,
    cargo_contents: ['Keyboard', 'Radio'], cargo_description: 'ئامێر' },
  { ...base, id: 'b', tracking_id: 'GC-B', type: 'land', status: 'customs' },
  { ...base, id: 'c', tracking_id: 'GC-C' + 'X'.repeat(84), transport_mode: 'sea', status: 'delivered',
    step_dates: { departed: '2026-11-22T00:10:00Z' }, cargo_description: 'A'.repeat(200) },
  { ...base, id: 'd', tracking_id: 'GC-D', transport_mode: 'air', status: 'received_origin' },
  { ...base, id: 'e', tracking_id: 'GC-E', transport_mode: 'land', status: 'on_hold' }
];
const cargo = [
  { id: 'line-1', item_name: 'Keyboard', customer_gc_code: 'GC-1001', quantity_pc: 5, box_count: 2, item_status: 'in_transit' },
  { id: 'line-2', item_name: 'Radio', customer_gc_code: 'GC-1002', quantity_pc: 3, box_count: 1, item_status: 'in_transit' }
];
const changes = [], creates = [];
let failed = true, mismatch = false, paged = false;
const overrides = {
  'fn:operations-v4/': url => {
    const params = url.searchParams;
    if (params.get('kind') === 'shipments') {
      if (failed) return { ok: true };
      if (paged) return params.get('page') === '1'
        ? { items: shipments.slice(0, 1), page: 1, page_size: 1, total: 2, has_more: true }
        : { items: shipments.slice(0, 2), page: 2, page_size: 1, total: 2, has_more: false };
      return { items: shipments, page: 1, total: shipments.length };
    }
    if (params.get('kind') === 'shipment') {
      const id = mismatch ? 'c' : params.get('id');
      return { shipment: shipments.find(row => row.id === id), cargo_items: id === 'a' ? cargo : [] };
    }
    return { items: [] };
  },
  'fn:staff-shipment-control/': (url, request) => {
    const data = request.postDataJSON().data;
    changes.push(data);
    const shipment = shipments.find(row => row.id === data.id);
    Object.assign(shipment, data);
    if (data.cargo_items) cargo.splice(0, cargo.length, ...data.cargo_items);
    return { shipment };
  },
  'fn:staff-shipment-v5/': (url, request) => {
    const data = request.postDataJSON().data;
    creates.push(data);
    shipments.push({ ...base, id: 'new', tracking_id: data.tracking_id, transport_mode: data.transport_mode, status: data.status });
    return { ok: true };
  }
};
try {
  const { context, page: p, errors } = await staffPage(browser, { tab: 'shipments', overrides });
  p.setDefaultTimeout(8500);
  const at = width => p.setViewportSize({ width, height: width <= 360 ? 600 : 844 });
  const list = p.locator('#shipmentCards');
  const control = name => p.locator('#shipEdit [name="' + name + '"]');
  const edit = async id => {
    await p.locator('[data-edit-ship="' + id + '"]').click();
    await p.locator('#shipEdit').waitFor();
  };
  const save = async () => {
    await p.locator('#saveShipEdit').click();
    await p.locator('#shipEdit').waitFor({ state: 'detached' });
    await list.waitFor();
  };
  const noOverflow = async label => {
    const clipped = await p.evaluate(() => [...document.querySelectorAll(
      'html,#view,.shipment-browser,.toolbar,.shipment-card,.shipment-summary,.modal,.modal-foot,.gc-modal-body,.shipment-command,#shipEdit,.cargo-item-row'
    )].filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
      .map(el => [el.className, el.clientWidth, el.scrollWidth]));
    assert.deepEqual(clipped, [], label);
  };
  // Only an explicit choice in the directory opens historical records.
  const openStatusReport = async page => {
    await page.locator('#view [data-place=erbil]').waitFor();
    assert.equal(await page.locator('[data-old-shipments]').count(),0);
    if (page.viewportSize().width <= 800) await page.locator('.gcs-filter .ws-fold').click();
    await page.locator('[data-directory-status]').selectOption('archive');
  };
  await openStatusReport(p);
  await p.locator('.shipment-browser [role="alert"]').waitFor();
  failed = false;
  await p.locator('.shipment-browser [data-retry]').click();
  await list.waitFor();
  await p.locator('#shipmentStatus').selectOption('dispatched');
  assert.equal(await p.locator('[data-view-ship]').count(), 3);
  assert.equal(await p.locator('.shipment-summary-customers strong').textContent(), '4');
  assert.equal(await p.locator('.shipment-summary-pieces strong').textContent(), '58');
  assert.equal(await p.locator('.shipment-summary-cartons strong').textContent(), '15');
  const card = id => p.locator('.shipment-card').filter({ has: p.locator('[data-view-ship="' + id + '"]') });
  assert.match(await card('a').textContent(), /Keyboard · Radio/);
  assert.match(await card('a').locator('[data-dispatch]').textContent(), /22 .* 2026 · 01:51/);
  assert.equal(await card('b').locator('[data-dispatch]').textContent(), 'تۆمار نەکراوە');
  assert.match(await card('c').locator('[data-dispatch]').textContent(), /03:10/);
  const widths = [320, 360, 375, 390, 430, 680, 760, 768, 900, 1024, 1200, 1440];
  for (const width of widths) {
    await at(width);
    await noOverflow('list ' + width);
  }
  await at(390);
  await p.locator('#shipmentMode').selectOption('land');
  assert.equal(await list.locator('.shipment-card').count(), 1);
  await p.locator('#shipmentStatus').selectOption('on_hold');
  assert.equal(await card('e').count(), 1);
  await p.locator('#shipmentSearch').fill('no matches');
  await p.locator('[data-clear-shipments]').click();
  assert.equal(await list.locator('.shipment-card').count(), 5);
  await p.locator('#shipmentStatus').selectOption('dispatched');
  await p.locator('#shipmentSearch').fill('Radio');
  assert.equal(await list.locator('.shipment-card').count(), 1);
  await p.locator('[data-view-ship="a"]').click();
  await p.locator('.shipment-command').waitFor();
  assert.match(await p.locator('.shipment-command [data-dispatch]').textContent(), /01:51/);
  assert.match(await p.locator('.shipment-command-kpis').textContent(), /ئاسمانی/);
  assert.equal(await p.locator('.package-row').count(), 2);
  assert.equal(await p.locator('.gc-modal-body').getAttribute('tabindex'), '0');
  await p.locator('#editFromDetail').click();
  await p.locator('#shipEdit').waitFor();
  assert.equal(await control('dispatched_at').inputValue(), '2026-11-22T01:51');
  assert.match(await p.locator('#dispatchZone').textContent(), /Asia\/Baghdad/);
  assert.equal(await control('carton_count').inputValue(), '3');
  assert.equal(await control('carton_count').isEditable(), false);
  for (const width of widths) {
    await at(width);
    await noOverflow('form ' + width);
    const rect = await p.locator('#saveShipEdit').boundingBox();
    assert.ok(rect.y > 0 && rect.height >= 44 && rect.y + rect.height <= p.viewportSize().height, 'save action at ' + width);
  }
  await at(390);
  await p.locator('#addCargoItem').click();
  assert.deepEqual(await p.locator('#shipEdit input:not([type=hidden]),#shipEdit select,#shipEdit textarea')
    .evaluateAll(fields => fields.filter(field => !field.labels?.length).map(el => el.name || el.dataset.cargoField)), []);
  await p.locator('#saveShipEdit').click();
  assert.equal(changes.length, 0, 'adding an empty row does not post cargo or generate an update');
  await p.locator('[data-remove-cargo-item]').last().click();
  await control('cargo_description').fill('کەرەستەی نوێ');
  await save();
  assert.deepEqual(changes.at(-1), { id: 'a', expected_updated_at:'2026-12-27T01:02:03.887788Z', cargo_description: 'کەرەستەی نوێ' });
  assert.equal(shipments[0].dispatched_at, dispatch);
  assert.equal(await p.locator('#shipmentSearch').inputValue(), 'Radio');
  assert.equal(await p.locator('[data-places-back]').count(), 1);
  await p.locator('#shipmentSearch').fill('');
  await edit('b');
  assert.equal(await control('transport_mode').inputValue(), 'land');
  assert.equal(await control('dispatched_at').inputValue(), '');
  await control('dispatched_at').fill('2026-12-02T01:28');
  await save();
  assert.deepEqual(changes.at(-1), { id: 'b', dispatched_at: '2026-12-01T22:28:00.000Z' });
  assert.equal(shipments[1].carton_count, 6);
  await edit('b');
  await control('dispatched_at').fill('');
  await save();
  assert.deepEqual(changes.at(-1), { id: 'b', dispatched_at: null });
  await edit('a');
  await p.locator('[data-cargo-field="box_count"]').first().fill('5');
  assert.equal(await control('carton_count').inputValue(), '6');
  await save();
  assert.equal(changes.at(-1).cargo_items[0].id, 'line-1');
  assert.equal(changes.at(-1).cargo_items[0].box_count, 5);
  assert.equal(changes.at(-1).cargo_items.length, 2);
  assert.deepEqual(changes.at(-1).deleted_cargo_item_ids, []);
  await edit('a');
  p.once('dialog', dialog => dialog.accept());
  await p.locator('[data-remove-cargo-item]').last().click();
  await save();
  assert.deepEqual(changes.at(-1).deleted_cargo_item_ids, ['line-2']);
  assert.equal(changes.at(-1).cargo_items.length, 1);
  mismatch = true;
  await p.locator('[data-edit-ship="b"]').click();
  await p.locator('#gcModal [data-retry]').waitFor();
  assert.equal(await p.locator('#saveShipEdit').count(), 0);
  mismatch = false;
  await p.locator('#gcModal [data-retry]').click();
  await p.locator('#shipEdit').waitFor();
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('#gcModal').count(), 0);
  assert.equal(await p.evaluate(() => document.activeElement.dataset.editShip), 'b');
  // The list shows the sent records and the last search; a new record is neither. Staff must still see what they saved.
  await p.locator('#shipmentSearch').fill('GC-B');
  await p.locator('#newShipmentBtn').click();
  await p.locator('#saveShip').click();
  assert.equal(creates.length, 0, 'incomplete form');
  await p.locator('#shipForm [name="customer_gc_code"]').fill('GC-1001');
  await p.locator('#shipForm [name="tracking_id"]').fill('GC-NEW');
  await p.locator('#saveShip').click();
  await p.locator('[data-view-ship="new"]').waitFor();
  assert.equal(creates.length, 1);
  assert.equal(creates[0].status, 'received_origin');
  assert.equal(await list.locator('.shipment-card').count(), shipments.length, 'the whole archive, with the new record in it');
  await p.locator('[data-places-back]').click();
  paged = true;
  await openStatusReport(p);
  await p.locator('#loadMoreShipments').click();
  await p.locator('[data-view-ship="b"]').waitFor();
  assert.equal(await list.locator('.shipment-card').count(), 2, 'no duplicate on paging');
  await p.locator('[data-places-back]').click();
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const isList = url => url.pathname.endsWith('/operations-v4/') && url.searchParams.get('kind') === 'shipments' && url.searchParams.has('page');
  await p.route(isList, async route => {
    await gate;
    await route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { items: shipments } });
  });
  const started = p.waitForRequest(req => isList(new URL(req.url())));
  await openStatusReport(p);
  await started;
  await p.evaluate(() => window.gcStaffLoadTab('alerts'));
  const finished = p.waitForResponse(res => isList(new URL(res.url())));
  release();
  await finished;
  await p.locator('.gc-staff-dubai-alert-center').waitFor();
  assert.equal(await p.locator('.shipment-browser,[data-places-back]').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();

  const limited = await staffPage(browser, { tab: 'shipments', overrides: {
    ...overrides, 'fn:staff-auth-verify': { authorized: true, staff: { ...staffProfile(), role: 'accountant' } }
  } });
  await openStatusReport(limited.page);
  await limited.page.locator('[data-view-ship]').first().click();
  await limited.page.locator('.shipment-command').waitFor();
  assert.equal(await limited.page.locator('#newShipmentBtn,[data-edit-ship],#advanceShipment,#holdShipment,#editFromDetail').count(), 0);
  assert.deepEqual(limited.errors, []);
  await limited.context.close();
  console.log('Staff individual shipments passed at twelve widths with isolated edits, timing, role and navigation checks.');
} finally {
  await browser.close();
}
