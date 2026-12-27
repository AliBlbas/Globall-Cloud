// The warehouse addresses a customer copies into a shop's form or sends to a seller, with their own GC code inside.
// The browser, the page files and the taps are real; the account and the rows behind them are samples.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { launchStaffBrowser, onlySiteGet, setSiteLanguage } from './harness/staff-page.mjs';
import { customerPayload, installMocks, seedSession, warehouseAddresses } from './harness/mock-supabase.mjs';

const baseURL = new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8788').origin;
const browser = await launchStaffBrowser();
const contexts = [];

// clipboard: 'works' keeps what was copied in window.copied, 'refuses' answers no, 'missing' has none at all.
async function portal({ data = customerPayload(), profile, rows, width = 390, hash = '#address', signedIn = true, clipboard = 'works', before } = {}) {
  const context = await browser.newContext({
    baseURL, viewport: { width, height: 844 }, hasTouch: true, isMobile: width <= 600,
    reducedMotion: 'reduce', serviceWorkers: 'block', timezoneId: 'Asia/Baghdad',
  });
  contexts.push(context);
  await context.route('**/*', onlySiteGet(baseURL));
  await context.routeWebSocket('**/*', () => {});
  await context.addInitScript(mode => {
    window.copied = [];
    const writeText = mode === 'works' ? async value => { window.copied.push(value); } : async () => { throw new DOMException('Refused', 'NotAllowedError'); };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: mode === 'missing' ? undefined : { writeText } });
    document.addEventListener('copy', () => { window.copied.push('by hand: ' + (document.activeElement?.value ?? getSelection().toString())); });
  }, clipboard);
  if (signedIn) await seedSession(context, 'customer');
  const page = await context.newPage(), errors = [];
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
  if (profile) data.profile = { ...data.profile, ...profile };
  const live = { data, rows: rows || warehouseAddresses(), reads: 0, asked: [] };
  await installMocks(page, { role: 'customer', overrides: {
    'fn:customer-self': (_, request) => request.method() === 'POST' ? { ok: true } : (live.reads += 1, live.data),
    'rest:gc_warehouse_addresses': url => { live.asked.push(url.search); return live.rows; },
  } });
  await before?.(page, live);
  await page.goto('/' + hash);
  await page.locator(signedIn ? '.view:visible' : '#authView:visible').waitFor();
  return { context, page, live, errors };
}
const done = async ({ context, errors }) => { assert.deepEqual(errors, []); await context.close(); };
const book = page => page.locator('#addressBook');
const shown = async (page, place) => { await book(page).locator(`[data-address="${place}"]`).waitFor(); };
const pick = async (page, place) => { await book(page).locator(`[data-place="${place}"]`).click(); await shown(page, place); };
const clean = value => value.replace(/[\u2066-\u2069\u200e\u200f]/g, '').replace(/\s+/g, ' ').trim();
const words = async locator => clean(await locator.textContent());
const row = (page, key) => book(page).locator(`[data-line="${key}"]`);
const copied = page => page.evaluate(() => window.copied);
const last = async page => (await copied(page)).at(-1);
const view = page => page.evaluate(() => document.querySelector('.view:not([hidden])')?.dataset.view);
const fits = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
// The portal reads the account again when the customer comes back from the shop's app.
const readAgain = async (page, live) => {
  const before = live.reads;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForFunction(() => true);
  for (let i = 0; i < 100 && live.reads === before; i += 1) await page.waitForTimeout(50);
  assert.ok(live.reads > before, 'the account was read again');
  await page.waitForTimeout(150);
};

const FORM = ['Location', 'First Name', 'Family Name', 'Phone Number', 'Emirates', 'City', 'District',
  'Street Name/Street Number/Nearby Landmark', 'Building Number/Apartment Number', 'Detailed address(optional)', 'Postcode'];
const VALUES = { country: 'United Arab Emirates', first: 'GC-1005', family: 'شیلان ئەحمەد', phone: '507206201', emirate: 'Dubai', city: 'Dubai',
  district: 'Al Qusais Industrial Area 1', street: 'Street 5th Al mulla warehouses-Al Qusais Ind.1', building: 'Warehouse B-24',
  detail: 'Global cloud company-GCX point shipping', postcode: '0000' };

try {
  // --- The sample is what the database will hold ----------------------------------------------------------------
  {
    const folder = new URL('../supabase/migrations/', import.meta.url);
    const name = readdirSync(folder).find(file => file.endsWith('_customer_warehouse_addresses.sql'));
    const sql = readFileSync(new URL(name, folder), 'utf8');
    // A map link can be corrected by a later file: what counts is the last one.
    const later = readdirSync(folder).filter(file => file > name).sort().map(file => readFileSync(new URL(file, folder), 'utf8'));
    const lastMap = id => [sql, ...later].flatMap(text => text.split('update public.')).filter(text => text.includes(`where id = '${id}'`))
      .map(text => text.match(/map_url = '([^']+)'/)?.[1]).filter(Boolean).at(-1);
    for (const { id, fields, supplier_note: note, phones, map_url: map } of warehouseAddresses().filter(place => place.fields.length)) {
      const part = sql.split('update public.').find(text => text.includes(`where id = '${id}'`));
      assert.deepEqual(JSON.parse(part.match(/fields = '(\[[\s\S]*?\])',?\n/)[1]), fields, id);
      for (const value of [note, ...phones].filter(Boolean)) assert.ok(part.includes(value), `${id}: ${value}`);
      assert.equal(map || undefined, lastMap(id), id + ': the map');
    }
    console.log('✓ the sample rows are the rows of the migration');
  }

  // --- Ways in, and the way back --------------------------------------------------------------------------------
  {
    const run = await portal({ hash: '#overview' }), { page, live } = run;
    assert.equal(live.asked.length, 0, 'nothing is read before the page is opened');
    await page.locator('.id-card a[href="#address"]').click();
    await shown(page, 'dubai');
    assert.equal(await view(page), 'address');
    assert.equal(await words(page.locator('#viewTitle')), 'ناونیشانی کۆگاکان');
    assert.match(live.asked[0], /is_active=eq\.true/);
    assert.equal(await page.locator('#sidebar [data-nav="requests"]').getAttribute('aria-current'), 'page', 'it belongs to a new load');
    assert.equal(await page.locator('#sidebar .side-nav a').count(), 6);
    assert.equal(await words(page.locator('#addressBack')), 'سەرەکی');
    await page.locator('#addressBack').click();
    await page.locator('.view[data-view="overview"]:visible').waitFor();
    await page.evaluate(() => { location.hash = 'requests'; });
    await page.locator('.view[data-view="requests"]:visible').waitFor();
    assert.equal(await page.locator('.view[data-view="requests"] > :not([hidden])').first().getAttribute('href'), '#address', 'the address comes before the forms');
    await page.locator('.view[data-view="requests"] a[href="#address"]').click();
    await shown(page, 'dubai');
    assert.equal(await words(page.locator('#addressBack')), 'باری نوێ');
    await book(page).locator('a[href="#requests"]').click();
    await page.locator('.view[data-view="requests"]:visible').waitFor();
    await done(run);
    console.log('✓ the page opens from the code card and from a new load, and leads back to where the customer was');
  }

  // --- Dubai: the form, line by line ---------------------------------------------------------------------------
  {
    const run = await portal(), { page, live } = run;
    await shown(page, 'dubai');
    assert.deepEqual(await book(page).locator('[data-place]').evaluateAll(all => all.map(node => [node.dataset.place, node.getAttribute('aria-pressed')])),
      [['dubai', 'true'], ['china-air', 'false'], ['china-sea', 'false'], ['usa', 'false'], ['erbil', 'false']]);
    assert.deepEqual(await book(page).locator('[data-line]').evaluateAll(all => all.map(node => node.dataset.line)), Object.keys(VALUES));
    assert.deepEqual(await book(page).locator('[data-line] [lang="en"]').evaluateAll(all => all.map(node => node.textContent.trim())), FORM, 'the words of the form, in its order');
    for (const [key, value] of Object.entries(VALUES)) {
      assert.equal(clean(await row(page, key).locator('.copy-value').textContent()), key === 'phone' ? '+971 507206201' : value);
      await row(page, key).click();
      assert.equal(await last(page), value, key);
      assert.equal(await row(page, key).evaluate(node => node.classList.contains('is-copied')), true);
      assert.match(await words(row(page, key)), /کۆپی کرا/);
    }
    assert.match(await words(row(page, 'first')), /کۆدەکەت/);
    assert.match(await words(row(page, 'district')), /لە لیستەکە هەڵیبژێرە/);
    assert.match(await words(row(page, 'district')), /القصيص منطقة صناعية 1/, 'the name of the list when the shop is in Arabic');
    assert.doesNotMatch(await words(row(page, 'street')), /لە لیستەکە/);
    // Somebody who uses the keyboard sees which line is chosen: the ring lies inside the list, which cuts off what stands out.
    await page.keyboard.press('Tab');
    await row(page, 'street').focus();
    assert.deepEqual(await row(page, 'street').evaluate(node => { const style = getComputedStyle(node); return [style.outlineStyle, style.outlineWidth, style.outlineOffset]; }), ['solid', '2px', '-2px']);
    // Back from the shop's app: the marks, the place and the focus are where they were.
    await readAgain(page, live);
    assert.equal(await book(page).locator('.is-copied').count(), 11);
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.line), 'street');
    // Everything at once.
    await book(page).locator('[data-copy-address]').click();
    assert.equal(await last(page), ['Location: United Arab Emirates', 'First Name: GC-1005', 'Family Name: شیلان ئەحمەد', 'Phone Number: +971 507206201',
      'Emirates: Dubai', 'City: Dubai', 'District: Al Qusais Industrial Area 1', 'Street Name/Street Number/Nearby Landmark: Street 5th Al mulla warehouses-Al Qusais Ind.1',
      'Building Number/Apartment Number: Warehouse B-24', 'Detailed address(optional): Global cloud company-GCX point shipping', 'Postcode: 0000'].join('\n'));
    assert.equal(await words(page.locator('#toast')), 'هەموو ناونیشانەکە کۆپی کرا.');
    // The map, the phones and the hours.
    await book(page).locator('details summary').click();
    const about = await words(book(page).locator('details'));
    assert.match(about, /10:30–19:30/);
    assert.match(about, /یەکشەممە داخراوە/);
    assert.deepEqual(await book(page).locator('details a').evaluateAll(all => all.map(a => a.getAttribute('href'))),
      ['https://maps.app.goo.gl/vbaY2AGZgQGQ3XNR9', 'tel:+971507206201', 'tel:+971504511341']);
    assert.match(await book(page).locator('details a').first().getAttribute('rel'), /noopener noreferrer/);
    await done(run);
    console.log('✓ Dubai has the eleven lines of the form, each copied exactly, and the marks stay when the customer returns');
  }

  // --- What stands for the customer's name ---------------------------------------------------------------------
  for (const [name, wanted] of [['customer@example.com', 'GC-1005'], ['Customer', 'GC-1005'], ['', 'GC-1005'], ['  Shilan Ahmed ', 'Shilan Ahmed'], ['{code} <b>x</b>', '{code} <b>x</b>']]) {
    const run = await portal({ profile: { name } }), { page } = run;
    await shown(page, 'dubai');
    await row(page, 'family').click();
    assert.equal(await last(page), wanted, name || 'no name');
    assert.equal(await row(page, 'family').locator('b').count(), 0);
    await done(run);
  }
  console.log('✓ an e-mail address or a missing name never becomes the family name; the code stands there');

  // --- China by air: a text for the seller ---------------------------------------------------------------------
  {
    const run = await portal(), { page } = run;
    await shown(page, 'dubai');
    await pick(page, 'china-air');
    assert.deepEqual(await book(page).locator('[data-line]').evaluateAll(all => all.map(node => node.dataset.line)), ['receiver', 'phone', 'address']);
    await row(page, 'address').click();
    assert.equal(await last(page), '广东省佛山市南海区里水镇草场海南州工业区32号 B区 212号-2459 (GC-1005)');
    await book(page).locator('[data-copy-address]').click();
    const note = warehouseAddresses()[1].supplier_note;
    assert.equal(await last(page), `收货人: GC-1005\n电话: 18128741185\n地址: 广东省佛山市南海区里水镇草场海南州工业区32号 B区 212号-2459 (GC-1005)\n\n${note}`);
    const text = await words(book(page));
    assert.match(text, /کۆپیکردن بۆ فرۆشیار/);
    assert.match(text, /是否带内置电池或者液体或者膏体/, 'the customer sees what is sent');
    assert.match(text, /باتری/, 'and reads in their own language what it asks');
    assert.equal(await book(page).locator('a[href^="tel:"]').getAttribute('href'), 'tel:+8618128741185');
    await done(run);
    console.log('✓ China by air is one text for the seller, with the code and the question about the goods');
  }

  // --- Places the owner has not confirmed ----------------------------------------------------------------------
  {
    const run = await portal(), { page } = run;
    await shown(page, 'dubai');
    for (const place of ['china-sea', 'usa']) {
      await pick(page, place);
      assert.equal(await book(page).locator('[data-line], [data-copy-address]').count(), 0, place);
      assert.match(await words(book(page).locator('[data-ask]')), /پێش کڕین پرسیارمان لێ بکە/);
      assert.deepEqual(await book(page).locator('[data-ask] a').evaluateAll(all => all.map(a => a.getAttribute('href'))), ['#messages', 'https://wa.me/9647507577137']);
      assert.equal(await book(page).locator('a[href="#requests"]').count(), 0, 'nothing to register yet');
    }
    // After a look at the messages the way back is still the page before the addresses.
    await book(page).locator('[data-ask] a[href="#messages"]').click();
    await page.locator('.view[data-view="messages"]:visible').waitFor();
    await page.goBack();
    await shown(page, 'usa');
    assert.equal(await words(page.locator('#addressBack')), 'سەرەکی');
    await done(run);
    console.log('✓ a place without a confirmed address asks the customer to write first');
  }

  // --- Erbil: where a load is collected ------------------------------------------------------------------------
  {
    const run = await portal({ hash: '#address/erbil' }), { page, live } = run;
    await shown(page, 'erbil');
    const text = await words(book(page).locator('[data-address="erbil"]'));
    assert.match(text, /شەقامی 120 مەتری، هەولێری نوێ، تەنیشت پەیمانگای گەشە/);
    assert.match(text, /09:00–17:00/);
    assert.match(text, /هەینی داخراوە/);
    assert.doesNotMatch(text, /پێش هاتن پەیوەندی بکە/);
    assert.deepEqual(await book(page).locator('[data-address="erbil"] a').evaluateAll(all => all.map(a => a.getAttribute('href'))),
      ['https://maps.app.goo.gl/voDBiX3PwevoDjWJ8', 'tel:+9647517271686', 'tel:+9647504291341', 'tel:+9647507681884']);
    assert.equal(await book(page).locator('a[href="#requests"]').count(), 0, 'purchases are not sent to Erbil');
    await done(run);
    // Without hours nobody should stand before a closed door.
    const rows = warehouseAddresses();
    Object.assign(rows[4], { pickup_hours: null, closed_days: [] });
    const unknown = await portal({ hash: '#address/erbil', rows });
    await shown(unknown.page, 'erbil');
    const call = await words(book(unknown.page).locator('[data-address="erbil"]'));
    assert.match(call, /پێش هاتن پەیوەندی بکە/);
    assert.doesNotMatch(call, /09:00|داخراوە/);
    await done(unknown);
    console.log('✓ Erbil shows where and when to collect, and asks to call first when the hours are not known');
  }

  // --- No code, no address for purchases -----------------------------------------------------------------------
  {
    const run = await portal({ profile: { code: null } }), { page } = run;
    await shown(page, 'dubai');
    assert.equal(await book(page).locator('[data-line], [data-copy-address]').count(), 0);
    assert.match(await words(book(page).locator('[data-ask]')), /کۆدی GC/);
    await pick(page, 'erbil');
    assert.equal(await row(page, 'address').count(), 1, 'the office can still be found');
    await done(run);

    const blocked = await portal(), p = blocked.page;
    await shown(p, 'dubai');
    await p.route('**/functions/v1/customer-self*', route => route.fulfill({ status: 403, json: { ok: false, error: 'blocked' } }));
    await p.locator('[data-reload]').first().evaluate(button => button.click());
    await p.locator('#accountAlert:visible').waitFor();
    await book(p).locator('[data-ask]').waitFor();
    assert.equal(await book(p).locator('[data-line]').count(), 0);
    assert.doesNotMatch(await words(book(p)), /GC-1005/);
    await done(blocked);
    console.log('✓ an account without a GC code, or a blocked one, is sent to the staff instead of getting an address');
  }

  // --- Its own address in the browser --------------------------------------------------------------------------
  {
    const run = await portal({ hash: '#address/china-air', signedIn: false }), { page, live } = run;
    assert.equal(live.asked.length, 0);
    await page.locator('#loginId').fill('customer@example.com');
    await page.locator('#loginPassword').fill('a-long-test-password');
    await page.locator('#loginForm [type="submit"]').click();
    await shown(page, 'china-air');
    const depth = await page.evaluate(() => history.length);
    await pick(page, 'erbil');
    assert.equal(new URL(page.url()).hash, '#address/erbil');
    assert.equal(await page.evaluate(() => history.length), depth, 'changing the place adds no step to the back button');
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.place), 'erbil', 'the tapped place keeps the focus');
    assert.equal(await words(page.locator('#addressBack')), 'سەرەکی', 'without a page before it, back means home');
    for (const hash of ['address/nowhere', 'address/%E0%A4%A', 'address/']) {
      await page.evaluate(value => { location.hash = value; }, hash);
      await book(page).locator('[data-ask]').waitFor();
      assert.equal(await book(page).locator('[data-address], [data-line], [data-copy-address], [aria-pressed="true"]').count(), 0, hash);
      await pick(page, 'erbil');
    }
    for (const [hash, place] of [['address/usa?from=whatsapp', 'usa'], ['address', 'dubai']]) {
      await page.evaluate(value => { location.hash = value; }, hash);
      await shown(page, place);
    }
    await done(run);
    console.log('✓ only the address overview selects a default warehouse, including after sign-in');
  }

  // When a route is withdrawn, a link from the shop must never copy a different destination.
  for (const id of ['china-air', 'erbil', 'dubai']) {
    const run = await portal({ hash: '#address/' + id, rows: warehouseAddresses().filter(row => row.id !== id) });
    const { page } = run;
    await book(page).locator('[data-ask]').waitFor();
    assert.equal(new URL(page.url()).hash, '#address/' + id);
    assert.equal(await book(page).locator('[data-address], [data-line], [data-copy-address], [aria-pressed="true"]').count(), 0);
    assert.deepEqual(await book(page).locator('[data-ask] a').evaluateAll(all => all.map(a => a.getAttribute('href'))), ['#messages', 'https://wa.me/9647507577137']);
    if (id === 'erbil') {
      for (const [lang, title] of [['en', 'The requested address is unavailable'], ['ar', 'العنوان المطلوب غير متاح'], ['ckb', 'ناونیشانی داواکراو بەردەست نییە']]) {
        await setSiteLanguage(page, lang);
        assert.equal(await words(book(page).locator('[data-ask] h3')), title);
        assert.equal(await fits(page), true);
      }
    }
    await pick(page, id === 'dubai' ? 'china-air' : 'dubai');
    await done(run);
  }
  console.log('✓ a missing warehouse offers staff contact and a manual choice, never the first address');

  {
    const run = await portal({ hash: '#address/china-air' }), { page, live } = run;
    await shown(page, 'china-air');
    await page.evaluate(() => { location.hash = 'overview'; });
    await page.locator('.view[data-view="overview"]:visible').waitFor();
    live.rows = live.rows.filter(row => row.id !== 'china-air');
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    await page.route('**/rest/v1/gc_warehouse_addresses*', async route => { await gate; await route.fallback(); });
    await page.evaluate(() => { location.hash = 'address/china-air'; });
    try {
      await book(page).locator('[role="status"]').waitFor();
      assert.equal(await book(page).locator('[data-line], [data-copy-address]').count(), 0);
    } finally { release(); }
    await book(page).locator('[data-ask]').waitFor();
    assert.equal(await book(page).locator('[data-address], [data-line], [data-copy-address]').count(), 0);
    await done(run);
    console.log('✓ a withdrawn address is not offered during a slow read or replaced when it finishes');
  }

  // --- A weak connection ---------------------------------------------------------------------------------------
  {
    const run = await portal({ before: (page, live) => page.route('**/rest/v1/gc_warehouse_addresses*', route =>
      live.down ? route.abort() : route.fallback()).then(() => { live.down = true; }) }), { page, live } = run;
    await book(page).locator('[data-address-retry]').waitFor();
    assert.match(await words(book(page).locator('[role="alert"]')), /بار نەبوون/);
    assert.equal(await book(page).locator('[data-line]').count(), 0);
    live.down = false;
    await book(page).locator('[data-address-retry]').click();
    await shown(page, 'dubai');
    await row(page, 'first').click();
    // Re-entering must not offer a previously cached address if it cannot be verified.
    live.down = true;
    await page.evaluate(() => { location.hash = 'overview'; });
    await page.locator('.view[data-view="overview"]:visible').waitFor();
    await page.evaluate(() => { location.hash = 'address'; });
    await page.locator('.view[data-view="address"]:visible').waitFor();
    await book(page).locator('[data-address-retry]').waitFor();
    assert.equal(await book(page).locator('[data-line], [data-copy-address]').count(), 0);
    // A changed address is taken over the next time the page is opened.
    live.down = false;
    live.rows[0].fields[8].value = 'Warehouse C-1';
    await page.evaluate(() => { location.hash = 'overview'; });
    await page.locator('.view[data-view="overview"]:visible').waitFor();
    await page.evaluate(() => { location.hash = 'address'; });
    await page.waitForFunction(() => document.querySelector('[data-line="building"]')?.textContent.includes('C-1'));
    // Nothing in use: a list without places is not an error.
    live.rows = [];
    await page.evaluate(() => { location.hash = 'overview'; });
    await page.locator('.view[data-view="overview"]:visible').waitFor();
    await page.evaluate(() => { location.hash = 'address'; });
    await book(page).locator('[data-ask]').waitFor();
    assert.equal(await book(page).locator('[data-line]').count(), 0);
    await done(run);

    // The page's own file does not arrive at first.
    let hold = true;
    const slow = await portal({ before: page => page.route('**/app/warehouse-addresses.js*', route => hold ? route.abort() : route.fallback()) });
    await book(slow.page).locator('[data-address-retry]').waitFor();
    hold = false;
    await book(slow.page).locator('[data-address-retry]').click();
    await shown(slow.page, 'dubai');
    await done(slow);

    // The answer comes after the customer has left the page.
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const late = await portal({ before: page => page.route('**/rest/v1/gc_warehouse_addresses*', async route => { await gate; await route.fallback(); }) });
    await book(late.page).locator('[role="status"]').waitFor();
    await late.page.evaluate(() => { location.hash = 'finance'; });
    await late.page.locator('.view[data-view="finance"]:visible').waitFor();
    release();
    await late.page.waitForTimeout(300);
    assert.equal(await view(late.page), 'finance');
    assert.equal(new URL(late.page.url()).hash, '#finance');
    await done(late);
    console.log('✓ a failed reading offers to try again without a cached destination');
  }

  // --- A row that is not as it should be -----------------------------------------------------------------------
  {
    const rows = warehouseAddresses().slice(0, 1);
    Object.assign(rows[0], { map_url: 'javascript:alert(1)', phones: ['+971 50 720 6201', '<img src=x>', ''], closed_days: null, pickup_hours: '<i>now</i>' });
    rows[0].fields[7].value = '<img src=x onerror="window.broken=1"> & "street"';
    rows[0].fields.push({ key: 'constructor', label: '<b>Extra</b>', value: '{code} {code} {other}' }, { key: 'broken' }, null);
    rows.push({ id: 'dubai-2', label: 'Second <b>door</b>', fields: [{ key: 'address', label: 'Address', value: { en: 'Only English' } }], phones: null, map_url: null, pickup_hours: null, closed_days: [], supplier_note: null });
    const run = await portal({ rows }), { page } = run;
    await shown(page, 'dubai');
    await row(page, 'street').click();
    assert.equal(await last(page), '<img src=x onerror="window.broken=1"> & "street"');
    await row(page, 'constructor').click();
    assert.equal(await last(page), 'GC-1005 GC-1005 {other}');
    assert.equal(await book(page).locator('[data-line]').count(), 12);
    assert.equal(await book(page).locator('img, i, a[href^="javascript"]').count(), 0);
    assert.equal(await book(page).locator('details a').count(), 1);
    assert.equal(await page.evaluate(() => window.broken), undefined);
    assert.match(await words(book(page).locator('[data-place="dubai-2"]')), /Second <b>door<\/b>/, 'a new place shows the name staff gave it');
    await pick(page, 'dubai-2');
    assert.match(await words(row(page, 'address')), /Only English/);
    await done(run);
    console.log('✓ text from the database stays text, and a line that is not complete is left out');
  }

  // --- Copying where the browser does not allow it --------------------------------------------------------------
  for (const clipboard of ['refuses', 'missing']) {
    const run = await portal({ clipboard }), { page } = run;
    await shown(page, 'dubai');
    await row(page, 'street').click();
    await page.locator('#toast:visible').waitFor();
    assert.deepEqual(await copied(page), ['by hand: Street 5th Al mulla warehouses-Al Qusais Ind.1'], clipboard);
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.line), 'street', 'the focus returns to the line');
    assert.equal(await page.locator('body > textarea').count(), 0);
    // Neither way works: the value is shown so that it can be written down, and the line gets no mark.
    await page.evaluate(() => { document.execCommand = () => false; });
    await row(page, 'building').click();
    await page.waitForFunction(() => document.getElementById('toast').textContent === 'Warehouse B-24');
    assert.equal(await row(page, 'building').evaluate(node => node.classList.contains('is-copied')), false);
    await done(run);
  }
  console.log('✓ copying works in browsers inside other apps, and never claims what did not happen');

  // --- From a load that waits in Erbil -------------------------------------------------------------------------
  {
    const run = await portal({ hash: '#load/L53' }), { page } = run;
    await page.locator('#loadBody a[href="#address/erbil"]').click();
    await shown(page, 'erbil');
    await page.locator('#addressBack').click();
    await page.locator('#loadBody [data-cargo-line="cl2"]').waitFor();
    assert.equal(new URL(page.url()).hash, '#load/L53');
    await page.evaluate(() => { location.hash = 'load/L54'; });
    await page.locator('#loadBody [data-cargo-line="cl1"]').waitFor();
    assert.equal(await page.locator('#loadBody a[href="#address/erbil"]').count(), 0, 'a load in Dubai is not collected yet');
    await done(run);
    const data = customerPayload();
    data.cargo_lines = data.cargo_lines.filter(line => line.load_id === 'L53').map(line => ({ ...line, stage: 'erbil', delivered_at: null, erbil_choice: 'forward' }));
    const sent = await portal({ hash: '#load/L53', data });
    await sent.page.locator('#loadBody [data-cargo-line]').first().waitFor();
    assert.equal(await sent.page.locator('#loadBody a[href="#address/erbil"]').count(), 0, 'goods that are sent on are not collected at the office');
    await done(sent);
    console.log('✓ a load that waits in Erbil leads to the office');
  }

  // --- Three languages, small and wide screens -----------------------------------------------------------------
  for (const width of [320, 390, 1280]) {
    const run = await portal({ width }), { page } = run;
    await shown(page, 'dubai');
    await row(page, 'first').click();
    for (const lang of ['en', 'ar', 'ckb']) {
      await setSiteLanguage(page, lang);
      assert.equal(await page.evaluate(() => document.querySelector('[data-line="first"]').classList.contains('is-copied')), true, 'the mark stays');
      for (const place of ['dubai', 'china-air', 'china-sea', 'usa', 'erbil']) {
        await pick(page, place);
        const text = clean(await page.locator('.view[data-view="address"]').textContent()).replace(VALUES.family, '').replaceAll('دبي', '').replace('القصيص منطقة صناعية 1', '');
        if (lang === 'en') assert.doesNotMatch(text, /[\u0600-\u06ff]/, place);
        if (lang === 'ar') assert.doesNotMatch(text.replace('گەشە', ''), /[ەێۆڕڵڤگچپژ]/, place);
        assert.doesNotMatch(text, /کارگۆ|تڕێلە|گومرگ|سنوور|undefined|null|\{code\}|\{name\}/, place);
        assert.doesNotMatch(text, /[\u{1F300}-\u{1FAFF}\u{2700}-\u{27BF}]/u, place);
        assert.equal(await fits(page), true, `${place} ${lang} ${width}`);
        assert.deepEqual(await book(page).locator('button:visible, a:visible, summary:visible').evaluateAll(all =>
          all.filter(node => node.getBoundingClientRect().height < 44).map(node => node.textContent.trim())), [], 'everything is large enough for a finger');
      }
      await pick(page, 'dubai');
    }
    await page.evaluate(() => { location.hash = 'overview'; });
    await page.locator('.id-card a[href="#address"]').waitFor();
    assert.equal(await fits(page), true, 'home ' + width);
    await done(run);
  }
  console.log('✓ every place reads completely in Kurdish, Arabic and English and fits from 320px up');
} finally {
  for (const context of contexts) await context.close().catch(() => {});
  await browser.close();
}
