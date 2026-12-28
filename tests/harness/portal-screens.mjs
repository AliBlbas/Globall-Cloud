// Opens every page and window of the customer portal with synthetic data, so that a test
// can look at each one. All sessions, replies and codes are invented and stay in the browser.
import { onlySiteGet } from './staff-page.mjs';
import { customerPayload, customerSelfPost, installMocks, seedSession } from './mock-supabase.mjs';
import { device, fakeAlertService, fakePhone } from './phone-alerts.mjs';

export const PORTAL_VIEWS = ['overview','shipments','requests','finance','messages','notifications','settings'];

const uuid = n => '00000000-0000-4000-8000-0000000000' + n;
const TIME = '2026-12-19T14:01:00Z';
const ACTIVATION = 'qa_link_'.repeat(5) + 'xyz';

function account() {
  const data = customerPayload();
  const [sea, waiting, arrived, delivered] = data.cargo_lines;
  const here = { ...arrived, id:uuid('61'), erbil_arrived_at:TIME, delivered_at:null, boxes:1,
    packed_parcels:7, packed_cartons:1, cartons:{ in_erbil:1, labelled:1, expected:1, available:true } };
  // Load 54 has two kinds of goods, one of them without a weight.
  const other = { ...waiting, id:uuid('63'), item_type:'Cosmetics', boxes:3, pieces:40, dubai_weight_kg:null, amount_usd:null, amount_iqd:null };
  data.cargo_lines = [here, { ...sea, id:uuid('62') }, waiting, delivered, other];
  data.invoices[0].line_items = [{ description:'Phone cases', quantity:2, unit_price:620, amount:1240 }];
  // The payment window opens for dinars only.
  data.invoices.push({ ...data.invoices[1], id:'iq', invoice_number:'INV-2026-0163', currency:'IQD', total:215000 });
  data.cargo_account = { billed_usd:125, paid_usd:40, due_usd:85, unpriced_lines:1,
    payments:[{ amount:40, currency:'USD', received_on:'2026-12-05', method:'cash' }] };
  data.chat_threads = [{ id:'t1', subject:'INV-2026-0142', status:'open', created_at:TIME, updated_at:TIME, last_message_at:TIME }];
  data.documents = [{ id:'d1', title:'Invoice', file_name:'invoice.pdf', document_type:'invoice', created_at:TIME }];
  data.pods = [{ id:'o1', shipment_id:data.shipments[2].id, receiver_name:'Test', delivered_at:TIME, photos:[] }];
  data.notification_preferences = { in_app_enabled:true };
  return data;
}

function replies() {
  const data = account();
  const self = (_, request) => {
    if (request.method() !== 'POST') return data;
    const { action, data:sent } = request.postDataJSON();
    if (action === 'parcel_journey') return { ok:true, journey:{ item:sent.item, protected:true, can_issue:true, more:false,
      shipped_at:TIME, arrived_at:TIME, rows:[1,2].map(n => ({ selected:true, item_type:'SHEIN', tracking:'JTE30000000' + n,
        carton:'GCC-AAA-0001', received_on:'2026-12-18', sealed_at:TIME, loaded_at:TIME, received_at:TIME })) } };
    if (action === 'receipt_code') return { ok:true, pin:'01239876', expires_at:new Date(Date.now() + 600000).toISOString(), lifetime:600 };
    if (action === 'erbil_choice') return { ok:true, available:true, ready:true, item:sent.item, goods:'SHEIN', lines:1, code:'53',
      version:'a'.repeat(64), scanned:1, expected:1, assigned:false, saved_slots:[], current:null, held:[] };
    if (action === 'delivery_preferences') return { ok:true, preferences:{ version:'new', enabled:true,
      addresses:{ home:{ city:'السليمانية', address:'Test Road 27' } } } };
    return customerSelfPost(request.postDataJSON());
  };
  const shipment = data.shipments[0].id;
  const record = { id:uuid('90'), case_no:'CS-ABC123DEF456', reference:'GC-2026-4F7A21C9', source:'shipment', item_id:shipment,
    status:'needs_info', kind:'short', revision:1, created_at:TIME, updated_at:TIME };
  const help = (_, request) => {
    if (request.method() === 'GET') return { ok:true, count:1 };
    const { action } = request.postDataJSON();
    if (action === 'arrivals') return { ok:true, page:0, more:false, rows:[
      { source:'shipment', item_id:shipment, eta_day:'2026-12-16', reason:'customs', days_left:-2 },
      { source:'cargo', item_id:waiting(data), eta_day:'2026-12-23', days_left:5, reason:'weather' }] };
    if (action === 'cases') return { ok:true, rows:[record], page:0, more:false };
    if (action === 'case_thread') return { ok:true, record, page:0, more:false, rows:[
      { revision:1, status:'opened', message:'One carton is missing.', created_at:TIME, sender:'customer' },
      { revision:2, status:'needs_info', message:'Please send a photo.', created_at:TIME, sender:'staff' }] };
    return { ok:false };
  };
  return { 'fn:customer-self':self, 'fn:business-controls':help,
    'fn:payment-checkout':(url, request) => request.method() === 'POST'
      ? { session:{ id:'s1', invoice_id:'iq', provider:request.postDataJSON().data.provider, amount:215000, currency:'IQD', readable_code:'TEST-CODE',
        checkout_url:'https://example.invalid/checkout', expires_at:new Date(Date.now() + 600000).toISOString(), status:'pending' } }
      : { invoice:data.invoices.find(i => i.id === url.searchParams.get('invoice_id')), providers:{ qicard:true, fib:true } },
    'rest:customer_chat_messages':[
      { id:'m1', thread_id:'t1', sender_type:'customer', body:'When does it arrive?', created_at:TIME },
      { id:'m2', thread_id:'t1', sender_type:'staff', body:'Tomorrow.', created_at:TIME }],
    'fn:customer-activate':{ ok:true, gc_code:'GC-1005', name:'New customer' } };
}
const waiting = data => data.cargo_lines[2].id;

export async function portalPage(browser, { baseURL, theme, width = 390, signedIn = true, language = 'ckb' }) {
  const phone = width <= 760;
  const context = await browser.newContext({ baseURL, viewport:{ width, height:844 }, isMobile:phone, hasTouch:phone,
    reducedMotion:'reduce', serviceWorkers:'block', timezoneId:'Asia/Baghdad' });
  await context.route('**/*', onlySiteGet(baseURL));
  await context.routeWebSocket('**/*', () => {});
  await context.addInitScript(([theme, language]) => {
    localStorage.setItem('gc-portal-theme', theme);
    localStorage.setItem('gc-site-language', language);
  }, [theme, language]);
  if (signedIn) await seedSession(context, 'customer');
  const page = await context.newPage(), errors = [];
  page.setDefaultTimeout(13000);
  page.on('pageerror', error => errors.push(error.message));
  await installMocks(page, { role:signedIn ? 'customer' : 'anon', overrides:replies() });
  // Alerts are off on this phone and on for another one, so that the offer and the button are there to look at.
  if (signedIn) { await fakePhone(page); await fakeAlertService(page, { devices:[device(2)] }); }
  return { context, page, errors };
}

// Before signing in. `look` is called with a name while each screen is open.
export async function eachGuestScreen(page, look) {
  await page.goto('/');
  await page.locator('#loginForm:visible').waitFor();
  await look('sign in');
  await page.locator('#loginId').fill('GC-1005');
  await page.locator('#loginSubmit').click();
  await look('sign in without a password');
  const about = page.locator('.public-about summary');
  if (await about.isVisible()) { await about.click(); await look('about'); await about.click(); }
  await page.locator('#tabTrack').click();
  await page.locator('#trackId').fill('GC-2026-4F7A21C9');
  await page.locator('#trackForm button[type=submit]').click();
  await page.locator('#trackResult h3').waitFor();
  await look('tracking');
  await page.locator('#trackId').fill('GC-2026-00000000');
  await page.locator('#trackForm button[type=submit]').click();
  await page.locator('#trackMsg.is-error').waitFor();
  await look('nothing found');
  await page.goto('/?link=1#activate=' + ACTIVATION);
  await page.locator('#activateFields').waitFor();
  await page.locator('#activatePassword').fill('Synthetic-only-1');
  await look('choose a password');
}

// Every page, then every window that opens from one.
export async function eachCustomerScreen(page, look) {
  const q = selector => page.locator(selector);
  const turn = async (address, view = address) => {
    await page.evaluate(value => { location.hash = value; }, address);
    await q(`#appView [data-view="${view}"]:visible`).waitFor();
  };
  // A card opens its own page. There every row that opens in place is opened too.
  const open = async kind => {
    await turn('shipments');
    await q(`#shipmentList [data-load^="${kind}"] .load-open`).first().click();
    await q('#loadBody .load-card').waitFor();
    for (const row of await q('#loadBody .fold > summary').all()) if (await row.isVisible()) await row.click();
  };
  await page.goto('/');
  await q('#appView:visible').waitFor();
  for (const view of PORTAL_VIEWS) { await turn(view); await look(view); }
  // A form to fill in, a text for a seller, a place to ask for, and the office.
  for (const place of ['dubai', 'china-air', 'usa', 'erbil']) {
    await turn('address/' + place, 'address');
    await q(`#addressBook [data-address="${place}"]`).waitFor();
    if (place === 'dubai') { await q('#addressBook [data-line="first"]').click(); await q('#addressBook .fold > summary').click(); }
    await look('address ' + place);
  }

  if (await q('.menu-btn').isVisible()) {
    await q('.menu-btn').click();
    await q('#sidebar.is-open').waitFor();
    await look('menu');
    await q('.side-close').click();
  }

  await open('load/L53');
  await look('one load');
  await open('load/L54');
  await look('a load with several goods');
  await open('receipt/');
  await look('a warehouse receipt');
  await open('shipment/');
  await look('one shipment');
  await q('#loadBody [data-open-care=new]').click();
  await q('dialog.gc-care[open] select[name=target]').waitFor();
  await look('report a problem');
  await q('dialog.gc-care[open] [data-close-care]').click();
  await turn('load/not-here', 'load');
  await q('#loadBody .empty').waitFor();
  await look('a load that is not there');
  await turn('messages');
  await q('[data-view=messages] [data-open-care=list]').click();
  await q('dialog.gc-care[open] [data-case]').click();
  await q('dialog.gc-care[open] .cr-staff').waitFor();
  await look('one problem');
  await q('dialog.gc-care[open] [data-close-care]').click();

  await turn('overview');
  await q('#homeLoads [data-erbil-open]').first().click();
  await q('.gc-erbil form').waitFor();
  await q('.gc-erbil input[value=forward]').check();
  await look('how to receive');
  await q('.gc-erbil button[type=submit]').click();
  await look('how to receive, not finished');
  await q('[data-onward]').first().click();
  await q('[data-journey]').first().click();
  await q('[data-journey-body]:visible [data-jump=issue]').click();
  await q('[data-pin] strong').waitFor();
  await q('[data-journey-body]:visible summary').first().click();
  await look('one parcel');

  await turn('requests');
  await q('[data-request-mode="track"]').click();
  await q('#preNums').fill('JTE111222333\nSHEIN2026120077\nJTE000111222');
  await q('#prealertForm button[type=submit]').click();
  await q('.prealert-result li').first().waitFor();
  await look('new tracking numbers');

  await turn('settings');
  await q('[data-alerts-on]').click();
  await q('[data-alerts-off]').waitFor();
  await q('#deviceAlerts summary').click();
  for (const row of ['quietHours', 'profileFold', 'passwordFold']) await q(`#${row} > summary`).click();
  await q('#passwordForm [type=submit]').click();
  await look('alerts on and every row open');
  await q('#deliverySettings > summary').click();
  await q('[data-address-slot=home]').click();
  await q('#deliveryBook [name=address]').waitFor();
  await look('address book');
  // The longest page title, together with the note that live updates have stopped.
  await q('#liveStatus.is-offline').waitFor();
  await look('connection lost');

  await turn('finance');
  await q('#invoiceList .fin-link').first().click();
  await q('#finDetail[open]').waitFor();
  await look('one invoice');
  await q('#finDetail [value=close]').click();
  await q('#invoiceList [data-pay-invoice]').first().click();
  await q('#payForm').waitFor();
  await look('payment');
  await q('#paySubmit').click();
  await q('#payBody [data-pay-refresh]').waitFor();
  await look('payment waiting');
  await q('#payDialog [value=close]').click();
}
