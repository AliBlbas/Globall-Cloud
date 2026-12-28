// The customers page of the staff: the search first, short rows, and everything that can be done
// with a customer in one window. account-admin runs here with the local stub; all people are synthetic.
import assert from 'node:assert/strict';
import {edgeFunction, fixtures} from './harness/edge-function.mjs';
import {launchStaffBrowser, setSiteLanguage, staffPage} from './harness/staff-page.mjs';
import {staffProfile} from './harness/mock-supabase.mjs';
import {unreadableIn, wrongBadgesIn} from './harness/readable.mjs';

const admin = await edgeFunction('account-admin');
const id = i => '00000000-0000-4000-8000-' + String(i).padStart(12, '0');
const names = ['Shilan', 'Aras', 'Hemin', 'Rebin', 'Dilnya'];
const customer = (i, extra = {}) => ({id: id(i), code: 'GC-' + i, gc_code: 'GC-' + i, normalized_gc_code: 'GC-' + i, name: names[i % 5] + ' ' + i,
  phone: null, phone2: null, whatsapp_phone: null, whatsapp_group_id: null, email: null, city: null, auth_user_id: null, is_active: true,
  created_at: new Date(Date.UTC(2026, 11, 20) - i * 3600e3).toISOString(), ...extra});
const load = (i, code, status) => ({id: id(9000 + i), load_code: code, origin: 'dubai', mode: 'land', status, shipped_at: status === 'receiving' ? null : '2026-12-20T08:00:00Z'});

// 1,042 customers, 231 with a number and 65 with an account, as on the live site.
function people(count = 1042) {
  return Array.from({length: count}, (_, n) => customer(101 + n, {
    phone: n % 4 === 0 && n < 924 ? '+96475' + String(10000000 + n * 7919) : null,
    auth_user_id: n % 16 === 0 && n < 1040 ? 'u' + n : null,
  }));
}
let list, reads, broken, updates;
const person = i => list.find(c => c.id === id(i));
const goods = {ok: true, loads: [load(1, '0', 'arrived'), load(2, '2027', 'receiving')],
  activity: [{directory_customer_id: id(101), count: 2, recent: [id(9002), id(9001)]}, {directory_customer_id: id(102), count: 1, recent: [id(9001)]}],
  balances: [{directory_customer_id: id(101), due_usd: 128.5, unpriced_lines: 0}, {directory_customer_id: id(102), due_usd: 0, unpriced_lines: 1}]};
const overrides = {
  'fn:operations-v4/': url => {
    if (url.searchParams.get('kind') !== 'customers') return {items: [], count: 0};
    reads++;
    return broken ? {items: null} : {items: structuredClone(list), count: list.length};
  },
  'fn:cargo-loads': url => url.searchParams.get('view') === 'customer_activity' ? goods : {ok: true, loads: [], can: {money: true, rates: true, origins: ['dubai'], manage: true}},
  'fn:super-admin-control/': url => ({ok: true, customer: {id: url.searchParams.get('id'), gc_code: 'GC-103'}, history: {}, deletable: true}),
};
// The next reading of the customers waits for this, with the answer of the moment it was asked for.
let hold;
async function prepare(page) {
  await page.route(/\/functions\/v1\/operations-v4\/\?kind=customers/, async route => {
    if (!hold) return route.fallback();
    const wait = hold, json = {items: structuredClone(list), count: list.length};
    hold = null;
    wait.asked();
    await wait.gate;
    return route.fulfill({headers: {'access-control-allow-origin': new URL(page.url()).origin}, json});
  });
  await page.route(/\/functions\/v1\/account-admin\/?$/, async route => {
    const req = route.request();
    if (req.method() !== 'POST') return route.fallback();
    const {kind, action, data} = req.postDataJSON() || {};
    if (kind !== 'customer') return route.fallback();
    const headers = {'access-control-allow-origin': new URL(page.url()).origin};
    if (action === 'update') {
      updates.push(data);
      Object.assign(list.find(c => c.id === data.id), Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)));
      return route.fulfill({headers, json: {ok: true, customer: {id: data.id}}});
    }
    if (action === 'bind') {
      const who = list.find(c => c.id === data.id);
      who.auth_user_id = 'made-' + who.id;
      return route.fulfill({headers, json: {ok: true, gc_code: who.gc_code, login_email: 'test@example.invalid', temporary_password: 'Only-for-this-test', link_mode: 'created'}});
    }
    if (!['invite', 'invites', 'import_phones'].includes(action)) return route.fallback();
    fixtures.customer_directory = list;
    const result = await admin({kind, action, data});
    if (action === 'invite') for (const r of result.body.results || []) if (r.status === 'invited') list.find(c => c.id === r.id).auth_user_id = 'made-' + r.id;
    if (action === 'import_phones' && data.apply) for (const r of result.body.rows) if (['set', 'changed'].includes(r.status)) list.find(c => c.id === r.customer_id).phone = r.phone;
    return route.fulfill({status: result.status, headers, json: result.body});
  });
  await page.route('https://wa.me/**', r => r.abort());
  await page.addInitScript(() => {
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function() { if (!/^https:\/\/wa\.me\//.test(this.href)) return click.apply(this, arguments); };
  });
}

const browser = await launchStaffBrowser();
const shots = process.env.GC_WORK_SHOTS;
let page, errors;
const rows = () => page.locator('#customerRows tr');
const row = i => page.locator('#customerRows tr:has([data-customer="' + id(i) + '"])');
const hero = s => page.locator('.customer-control-hero ' + s);
const card = s => page.locator('#gcModal ' + s);
const words = async l => (await l.innerText()).replace(/\s+/g, ' ').trim();
const top = l => l.evaluate(e => Math.round(e.getBoundingClientRect().top + scrollY));
const codes = () => page.locator('#customerRows tr:has([data-customer])').evaluateAll(l => l.map(e => Number(/GC-(\d+)/.exec(e.textContent)?.[1])));
const headline = () => page.locator('[data-directory-count]');
const search = async text => { await page.locator('#customerSearch').fill(text); };
const closed = () => page.locator('#gcModal').waitFor({state: 'detached'});

async function started({role = 'super_admin', width = 390, people: count = 60, ...options} = {}) {
  for (const key of Object.keys(fixtures)) delete fixtures[key];
  list = people(count);
  reads = 0; broken = false; updates = [];
  Object.assign(fixtures, {staff: ['super_admin', 'admin'].map(r => ({id: r, role: r, branch: 'all', is_active: true, full_name: 'Test'})),
    customer_activation_links: [], cargo_loads: [], gc_erbil_receipt_lines: [], __authUsers: {}, __writes: [], __authAdmin: [], __authCreated: 0, __timeRanges: true});
  ({page, errors} = await staffPage(browser, {tab: 'customers', width, beforeNavigate: prepare, ...options,
    overrides: {...overrides, 'fn:staff-auth-verify': {authorized: true, staff: {...staffProfile(), role}}}}));
  page.setDefaultTimeout(9000);
  await page.waitForFunction(() => document.querySelector('#customerRows [data-customer-loads]')?.textContent.trim() !== '—');
}
const finish = async () => { assert.deepEqual(errors, []); await page.context().close(); };

async function firstScreen() {
  await started({people: 1042});
  assert.equal(await words(headline()), '1,042 کڕیار · 231 ژمارەیان هەیە · 65 هەژماریان هەیە');
  // Nothing is chosen: the number of customers is said once. A filter says how many it shows.
  const shown = page.locator('#customerResultCount');
  assert.equal(await words(shown), '');
  await page.selectOption('#customerStatusFilter', 'linked');
  assert.equal(await words(shown), '65 لە 1,042 کڕیار');
  await page.selectOption('#customerStatusFilter', 'all');
  assert.equal(await rows().count(), 40);
  const at = {search: await top(page.locator('#customerSearch')), first: await top(rows().first()), second: await top(rows().nth(3)), page: await page.evaluate(() => document.documentElement.scrollHeight)};
  assert.ok(at.search < 330, 'the search stands on the first screen: ' + at.search);
  assert.ok(at.first < 600, 'and the first customer below it: ' + at.first);
  assert.ok(at.page < 6500, 'forty short cards: ' + at.page);
  const height = await rows().nth(5).evaluate(e => e.offsetHeight);
  assert.ok(height <= 104, 'a customer without loads takes two lines: ' + height);
  // One coloured button; what is not needed every day waits in one group.
  assert.deepEqual(await hero('.btn.primary:visible').allInnerTexts(), ['+ کڕیاری نوێ']);
  const visible = async () => (await hero('button:visible').allInnerTexts()).map(t => t.trim());
  assert.deepEqual(await visible(), ['+ کڕیاری نوێ', '⌁ سکانی GC', 'هەژمار بۆ کڕیاران', 'ڕاپۆرت و ئامرازەکان']);
  const more = hero('.ws-fold');
  assert.equal(await more.getAttribute('aria-expanded'), 'false');
  await more.click();
  assert.equal(await more.getAttribute('aria-expanded'), 'true');
  const all = await visible();
  for (const tool of ['دابەزاندنی لیستی بێ هەژمار', 'هاوردەی ژمارەکان', 'هەڵسەنگاندنی گەیاندن']) assert.ok(all.some(t => t.includes(tool)), tool + ' in ' + all);
  await more.click();
  assert.equal((await visible()).length, 4);
  assert.equal(await page.locator('#view > [data-ops-entry]').count(), 0, 'no lonely button above the page');
  // The same on a computer: a table, and the tools beside the button that opens them.
  await page.setViewportSize({width: 1280, height: 844});
  assert.equal((await visible()).length, 4);
  await more.click();
  assert.equal((await visible()).length, 7);
  const line = await hero('button:visible').evaluateAll(all => new Set(all.map(e => Math.round(e.getBoundingClientRect().top))).size);
  assert.ok(line <= 2, 'the open tools take ' + line + ' rows (one, and two until the font is there)');
  await more.click();
  // The search row is as wide as the table below it.
  const [bar, table] = await Promise.all(['#customerSort', '.table-wrap:has(.customer-control-table)'].map(q => page.locator(q).evaluate(e => Math.round(e.getBoundingClientRect().left))));
  assert.equal(bar, table);
  assert.equal(await page.locator('.customer-control-table').evaluate(e => getComputedStyle(e).display), 'table');
  const wide = {first: await top(rows().first()), height: await rows().nth(5).evaluate(e => e.offsetHeight)};
  assert.ok(wide.first < 520 && wide.height <= 66, JSON.stringify(wide));
  await finish();
  console.log('The search and the first customers stand on the first screen; one coloured button; a table on a computer');
}

async function shortRows() {
  await started();
  Object.assign(person(104), {is_active: false});
  await page.evaluate(() => window.gcStaffLoadTab('customers'));
  await row(104).locator('.pill').first().waitFor();
  const [a, b, c, d] = await Promise.all([101, 102, 103, 104].map(i => words(row(i))));
  assert.match(a, /GC-101.*Aras 101|Aras 101.*GC-101/); assert.match(a, /\+9647510000000/); assert.match(a, /128\.50/); assert.match(a, /هەژمار بەستراوە/);
  assert.match(b, /GC-102/); assert.match(b, /بێ ژمارە/); assert.match(b, /نرخ/);
  assert.match(c, /GC-103/); assert.doesNotMatch(c, /بارەکان|ماوە|هەژمار|چالاک/, 'nothing is said about what a customer does not have');
  assert.match(d, /ناچالاک/);
  const told = i => row(i).locator('td:visible').evaluateAll(l => l.map(e => e.dataset.label));
  assert.deepEqual(await told(101), ['GC', 'ناو', 'پەیوەندی', 'بارەکان', 'ماوە', 'حالت', 'کۆنترۆڵ']);
  assert.deepEqual(await told(103), ['GC', 'ناو', 'پەیوەندی', 'کۆنترۆڵ'], 'no loads and no debt: neither is mentioned');
  assert.match(await words(headline()), /1 ناچالاک$/);
  for (const text of [a, b, c, d]) assert.doesNotMatch(text, /واتساپ|گرووپ|بەڕێوەبەر|سڕینەوە|QR/);
  // The whole row opens the customer, the button too, and only once.
  await row(103).locator('.customer-name').click();
  await card('h2').filter({hasText: 'GC-103'}).waitFor();
  assert.equal(await page.locator('#gcModal').count(), 1);
  await card('.modal-head [data-close]').click(); await closed();
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.customer), id(103), 'the cursor returns to the customer');
  await row(102).locator('[data-customer]').click();
  await card('h2').filter({hasText: 'GC-102'}).waitFor();
  await page.keyboard.press('Escape'); await closed();
  // A computer has the second button in the row. It opens the form, not the window behind it.
  await page.setViewportSize({width: 1280, height: 844});
  await row(103).locator('[data-customer-edit]').click();
  await page.locator('#editCustomer').waitFor();
  await card('.modal-head [data-close]').click(); await closed();
  // Marking a number to copy it does not open anything.
  await row(101).locator('[data-customer-phone]').evaluate(e => { getSelection().selectAllChildren(e); e.click(); });
  await page.waitForTimeout(150);
  assert.equal(await page.locator('#gcModal').count(), 0);
  await finish();
  console.log('A row says only what the customer has, and opens the customer wherever it is tapped');
}

const badges = async () => (await card('.gc-customer-lead .pill').allInnerTexts()).map(t => t.trim());
async function oneWindow() {
  await started();
  Object.assign(person(105), {is_active: false});
  Object.assign(person(103), {phone: '+9647509876543', phone2: '+971501112233', city: 'هەولێر', whatsapp_phone: '+9647509876000'});
  await page.evaluate(() => window.gcStaffLoadTab('customers'));
  await row(103).filter({hasText: '9876543'}).waitFor();
  const open = async i => { await row(i).locator('[data-customer]').click(); await card('h2').filter({hasText: 'GC-' + i}).waitFor(); await card('[data-profile-count]').waitFor(); };
  const close = async () => { await card('.modal-head [data-close]').click(); await closed(); };
  await open(103);
  const actions = async () => (await card('.gc-customer-profile :is(button,a):visible').allInnerTexts()).map(t => t.trim());
  assert.deepEqual((await actions()).slice(0, 3), ['دەستکاری', 'ناردنی بەستەری هەژمار', 'QR / بارکۆد']);
  const inSight = await card('.gc-customer-lead .btn').evaluateAll(l => l.map(e => { const r = e.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.bottom - 4) === e; }));
  assert.deepEqual(inSight, [true, true, true], 'the actions are in sight at once');
  assert.match(await words(card('.gc-customer-lead')), /\+9647509876543.*هەژمار پەیوەست نییە/);
  // A badge says what the customer has. What is missing must not look the same.
  assert.deepEqual(await badges(), []);
  const more = card('.gc-customer-more');
  assert.equal(await more.locator('[data-customer-delete]').isVisible(), false, 'the dangerous button is not in the way');
  await more.locator('summary').click();
  const rare = await words(more);
  for (const text of ['+971501112233', '+9647509876000', 'کۆنسۆڵی کڕیار', 'هەژمار بە وشەی نهێنیی کاتی', 'سڕینەوە']) assert.ok(rare.includes(text), text + ' in ' + rare);
  // The older way to give an account still knows which customer it is.
  await more.locator('[data-customer-bind]').click();
  const bind = await words(page.locator('.gc-customer-bind-identity'));
  assert.match(bind, /GC-103/); assert.match(bind, /Rebin 103/); assert.match(bind, /\+9647509876543/);
  await page.locator('[data-gc-bind-close]').first().click(); await closed();
  // Deleting asks for the code, as before.
  await open(103);
  await more.locator('summary').click();
  await more.locator('[data-customer-delete]').click();
  await page.locator('#deleteCustomerForm').waitFor();
  assert.equal(await page.locator('#confirmDeleteCustomer').isDisabled(), true);
  await close();
  // The link: the short list opens with this customer alone.
  await open(103);
  await card('[data-gco-find]').click();
  await page.locator('#gcoModal [data-gca]').first().waitFor();
  assert.equal(await page.locator('#gcModal').count(), 0);
  assert.deepEqual(await page.locator('#gcoModal [data-gca]').evaluateAll(l => l.map(e => e.dataset.gca)), [id(103)]);
  assert.equal(await page.locator('#gcoModal [data-gco-q]').inputValue(), 'GC-103');
  await page.locator('#gcoModal [data-gco-close]').click();
  await page.locator('#gcoModal').waitFor({state: 'detached'});
  // The code: the number reads from left to right.
  await open(103);
  await card('#customerQRBtn').click();
  await page.locator('#gcQr').waitFor();
  assert.equal(await page.locator('#gcModal .qr-wrap bdi[dir=ltr]').innerText(), '+9647509876543');
  await close();
  // Nothing is offered that the server would refuse.
  await open(105);
  assert.deepEqual(await badges(), ['ناچالاک']);
  assert.equal(await card('[data-gco-find],[data-customer-bind]').count(), 0, 'an inactive customer gets no account');
  await close();
  await open(101);
  assert.deepEqual(await badges(), ['هەژمار بەستراوە']);
  assert.equal(await card('[data-customer-bind]').count(), 0, 'nor a second one');
  await close();
  // An account with a temporary password marks its row as well, without loading the page again.
  person(106).name = 'ئاسۆ بۆ بازرگانی';
  await page.evaluate(() => { window.gcStays = true; return window.gcStaffLoadTab('customers'); });
  await row(106).filter({hasText: 'ئاسۆ'}).waitFor();
  await setSiteLanguage(page, 'en');
  await open(106);
  await more.locator('summary').click();
  await more.locator('[data-customer-bind]').click();
  assert.match(await words(page.locator('.gc-customer-bind-identity')), /ئاسۆ بۆ بازرگانی/, 'a name is not translated');
  await page.locator('#gcCustomerBindForm [name=confirmed_gc_code]').fill('gc-106');
  await page.locator('#gcCustomerBindForm [name=identity_verified]').check();
  await page.locator('#gcCustomerBindSubmit').click();
  assert.equal(await page.locator('#gcCustomerLinkPassword').innerText(), 'Only-for-this-test');
  await row(106).filter({hasText: 'Account linked'}).waitFor();
  await page.locator('.gc-customer-bind-footer .btn').click(); await closed();
  assert.equal(await page.evaluate(() => window.gcStays), true);
  await finish();
  for (const role of ['admin', 'customer_service']) {
    await started({role});
    await open(103);
    assert.deepEqual((await actions()).slice(0, 2), ['دەستکاری', 'QR / بارکۆد'], role);
    assert.equal(await card('[data-gco-find],[data-customer-bind],[data-customer-delete]').count(), 0, role);
    assert.equal(await hero('.ws-fold').count(), 0, role + ' has few tools: nothing to fold');
    assert.ok(await page.locator('#customerScanner').evaluate(e => e.getClientRects().length > 0), role);
    await finish();
  }
  console.log('Everything that can be done with a customer stands in one window, by role; the rare and the dangerous under "more"');
}

async function reviewFilters() {
  await started({width:320});
  Object.assign(person(107), {phone:'+9647501234567',phone2:'07501234567'});
  Object.assign(person(111), {whatsapp_phone:'٠٠٩٦٤ ٠٧٥٠ ١٢٣ ٤٥٦٧'});
  Object.assign(person(112), {phone:'+971501234567',phone2:'0501234567'});
  Object.assign(person(113), {phone2:'00971 050 123 45 67'});
  Object.assign(person(114), {phone:'+9647707654321',whatsapp_phone:'07707654321'});
  Object.assign(person(115), {phone:'0000'});
  Object.assign(person(116), {phone:'0000'});
  await page.evaluate(()=>window.gcStaffLoadTab('customers'));
  await page.waitForFunction(()=>document.querySelector('#customerStatusFilter [value="loads-unlinked"]')?.disabled===false);
  const calls=reads;
  await page.selectOption('#customerStatusFilter','loads-unlinked');
  assert.deepEqual(await codes(),[102]);
  await page.selectOption('#customerStatusFilter','shared-number');
  assert.deepEqual(await codes(),[107,111,112,113]);
  await search('GC-١١١');assert.deepEqual(await codes(),[111]);
  await search('');
  for(const lang of ['ar','en','ckb']){
    await setSiteLanguage(page,lang);
    assert.deepEqual(await codes(),[107,111,112,113]);
    assert.equal(await page.locator('#customerStatusFilter').inputValue(),'shared-number');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  }
  assert.equal(reads,calls);
  assert.equal(updates.length,0);
  await finish();
  console.log('✓ Contact review keeps country codes, identifies shared numbers once and excludes linked customers from the shipment follow-up');
}

async function numbers() {
  await started();
  Object.assign(person(107), {phone: '+9647501234567'});
  Object.assign(person(108), {phone: '07701239999'});
  Object.assign(person(109), {phone: null, phone2: '+971501234567'});
  Object.assign(person(110), {whatsapp_phone: '+9647809876543'});
  await page.evaluate(() => window.gcStaffLoadTab('customers'));
  await row(107).filter({hasText: '1234567'}).waitFor();
  const found = async text => { await search(text); return codes(); };
  for (const text of ['0750 123 4567', '750 123', '+964 750 123 4567', '009647501234567', '964750123', '٠٧٥٠١٢٣٤٥٦٧', '(0750) 123-45-67', '+964 0750 123 4567'])
    assert.deepEqual(await found(text), [107], text);
  for (const text of ['0770 123', '+964 770 123', '00964770123', '770 1239999']) assert.deepEqual(await found(text), [108], text);
  for (const text of ['050 123 45', '+971 50 123', '00971501234567', '971 050 123 4567']) assert.deepEqual(await found(text), [109], text);
  assert.deepEqual(await found('0780 987'), [110]);
  assert.deepEqual(await found('GC 107'), [107]);
  assert.deepEqual(await found('0750 999'), []);
  assert.match(await words(rows().first()), /هیچ کڕیارێک/);
  await finish();
  console.log('A phone number is found however it is written');
}

async function staysInPlace() {
  await started({people: 200});
  // Filling in missing numbers, one after the other: filter, order and page must stay.
  await page.selectOption('#customerStatusFilter', 'no-phone');
  await page.selectOption('#customerSort', 'name');
  await page.locator('[data-directory-next]').click();
  const before = await codes(), who = before[20];
  assert.equal(before.length, 40);
  await row(who).scrollIntoViewIfNeeded();
  const place = await page.evaluate(() => scrollY);
  const edit = async i => { await row(i).locator('[data-customer]').click(); await card('[data-customer-edit]').click(); await page.locator('#editCustomer').waitFor(); };
  await edit(who);
  await page.locator('#editCustomer [name=phone]').fill('+9647501112222');
  const readsBefore = reads;
  await page.locator('#saveCustomerEdit').click(); await closed();
  await row(who).waitFor({state: 'detached'});
  assert.equal(updates.at(-1).phone, '+9647501112222');
  assert.equal(reads, readsBefore + 1, 'the list is read once again');
  assert.equal(await page.locator('#customerStatusFilter').inputValue(), 'no-phone');
  assert.equal(await page.locator('#customerSort').inputValue(), 'name');
  assert.match(await words(page.locator('.gc-directory-pages')), /2 \/ 4/);
  assert.deepEqual((await codes()).slice(0, 20), before.slice(0, 20));
  assert.ok(Math.abs(await page.evaluate(() => scrollY) - place) < 30, 'and the page does not jump');
  assert.match(await words(headline()), /51 ژمارەیان هەیە/);
  // A new link marks its row at once, and the search stays.
  await page.selectOption('#customerStatusFilter', 'all');
  Object.assign(person(103), {phone: '+9647509876543'});
  await page.evaluate(() => window.gcStaffLoadTab('customers'));
  await row(103).waitFor();
  await search('0750 987');
  assert.deepEqual(await codes(), [103]);
  await row(103).locator('[data-customer]').click();
  await card('[data-gco-find]').click();
  await page.locator('#gcoModal [data-gca-send]').click();
  await page.locator('#gcoModal [data-gca-open]').waitFor();
  await page.locator('#gcoModal [data-gco-close]').click();
  await row(103).filter({hasText: 'هەژمار بەستراوە'}).waitFor();
  assert.equal(await page.locator('#customerSearch').inputValue(), '0750 987');
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.customer), id(103), 'the cursor stays on the customer');
  // A number saved in that window as well.
  await search('GC-106');
  await row(106).locator('[data-customer]').click();
  await card('[data-gco-find]').click();
  await page.locator('#gcoModal form[data-gca-phone] input').fill('0750 444 5566');
  await page.locator('#gcoModal form[data-gca-phone] button').click();
  await page.locator('#gcoModal [data-gca-send]').waitFor();
  await page.locator('#gcoModal [data-gco-close]').click();
  await row(106).filter({hasText: '+9647504445566'}).waitFor();
  // Two readings at the same time: the older answer comes last and undoes nothing.
  let release, asked;
  const waiting = new Promise(r => { asked = r; });
  hold = {gate: new Promise(r => { release = r; }), asked};
  await page.evaluate(() => { window.dispatchEvent(new CustomEvent('gc:accounts-changed')); });
  await waiting;
  Object.assign(person(106), {phone: '+9647508887777'});
  await page.evaluate(() => { window.dispatchEvent(new CustomEvent('gc:accounts-changed')); });
  await row(106).filter({hasText: '+9647508887777'}).waitFor();
  const older = page.waitForResponse(/operations-v4\/\?kind=customers/);
  release();
  await (await older).finished();
  await page.waitForTimeout(150);
  assert.match(await words(row(106)), /\+9647508887777/);
  // The list cannot be read again: what is on the screen stays, and it is said.
  broken = true;
  await edit(106);
  await page.locator('#editCustomer [name=city]').fill('دهۆک');
  await page.locator('#saveCustomerEdit').click(); await closed();
  await page.locator('.toast').filter({hasText: 'لیستی کڕیارەکان بە تەواوی نەگەیشت'}).waitFor();
  assert.deepEqual(await codes(), [106]);
  broken = false;
  // Another page was opened meanwhile: the late answer changes nothing there.
  await page.evaluate(() => { window.dispatchEvent(new CustomEvent('gc:accounts-changed')); void window.gcStaffLoadTab('requests'); });
  await page.waitForTimeout(600);
  assert.equal(await page.locator('#customerRows').count(), 0);
  await finish();
  console.log('After saving a number or making a link the list stays where it was');
}

async function turning() {
  await started({people: 200});
  const pager = page.locator('.gc-directory-pages');
  for (const [width, first] of [[390, 141], [1280, 181]]) {
    await page.setViewportSize({width, height: 844});
    assert.ok(await top(pager) > await top(rows().last()), 'the pages are turned where the reader is');
    await pager.scrollIntoViewIfNeeded();
    await page.locator('[data-directory-next]').click();
    assert.equal((await codes())[0], first);
    // The bar above has left the screen: the first customer stands at its top, with a little air.
    const seen = await page.locator('.table-wrap:has(#customerRows)').evaluate(e => ({top: Math.round(e.getBoundingClientRect().top), bar: Math.round(document.querySelector('.topbar').getBoundingClientRect().bottom)}));
    assert.ok(seen.bar <= 0 && seen.top >= 8 && seen.top <= 24, 'the next page starts at its top, ' + width + ': ' + JSON.stringify(seen));
  }
  await finish();
  console.log('The next page starts at its top');
}

async function looks() {
  for (const [lang, width, theme] of [['ckb', 320, 'dark'], ['ckb', 390, 'light'], ['ar', 390, 'dark'], ['en', 320, 'light'], ['en', 768, 'dark'], ['ar', 1024, 'light'], ['ckb', 1179, 'light'], ['ar', 1180, 'dark'], ['en', 1280, 'light'], ['ckb', 1280, 'dark'], ['en', 1600, 'light']]) {
    await started({width});
    Object.assign(person(102), {name: 'کۆمپانیای بازرگانیی ئاسۆی هەولێر بۆ گواستنەوە و دابەشکردن', phone: '+9647501234567', auth_user_id: 'u'});
    Object.assign(person(104), {is_active: false});
    await page.evaluate(() => window.gcStaffLoadTab('customers'));
    await row(102).filter({hasText: '1234567'}).waitFor();
    await page.waitForFunction(() => document.querySelector('#customerRows [data-customer-loads]')?.textContent.trim() !== '—');
    await setSiteLanguage(page, lang);
    await page.evaluate(t => { if (document.documentElement.dataset.gcTheme !== t) document.querySelector('button[data-staff-theme]').click(); }, theme);
    // The new colours arrive one frame later.
    await page.waitForFunction(() => !document.querySelector('#view').getAnimations({subtree: true}).some(a => a.effect.getComputedTiming().endTime !== Infinity));
    const where = lang + ' ' + width + ' ' + theme;
    const check = async (scope, name) => {
      await page.mouse.move(0, 0);
      const bad = await page.locator(scope).evaluate(el => ({
        spill: [el, ...el.querySelectorAll('*')].filter(e => e.clientWidth > 1 && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).display !== 'inline' && !e.closest('svg')).map(e => [e.className || e.tagName, e.scrollWidth, e.clientWidth]),
        small: [...el.querySelectorAll('button,select,input,summary,a.btn')].filter(e => e.offsetHeight && e.offsetHeight < 43.5).map(e => [e.className || e.id, e.offsetHeight]),
        broken: [...el.querySelectorAll('button,a,h2,th,td,p,strong,small,span,bdi')].flatMap(e => [...e.childNodes]).filter(n => n.nodeType === 3 && n.parentElement.clientWidth > 1).flatMap(n => [...n.data.matchAll(/\S+/g)].filter(m => {
          const word = document.createRange(); word.setStart(n, m.index); word.setEnd(n, m.index + m[0].length);
          return new Set([...word.getClientRects()].map(r => Math.round(r.top))).size > 1;
        }).map(m => m[0])),
        out: [...el.querySelectorAll('td,button,select,input')].filter(e => e.offsetWidth).map(e => e.getBoundingClientRect()).filter(r => r.left < -1 || r.right > innerWidth + 1).length,
      }));
      assert.deepEqual(bad, {spill: [], small: [], broken: [], out: 0}, where + ' ' + name);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), where + ' ' + name + ' page width');
      assert.deepEqual(await page.evaluate(unreadableIn, scope), [], where + ' ' + name + ' readable');
      const text = await page.locator(scope).evaluate(el => {
        const copy = el.cloneNode(true);
        for (const e of copy.querySelectorAll('.customer-name,[data-customer-phone],bdi')) e.remove();
        for (const e of copy.querySelectorAll('h2')) e.remove();
        return copy.textContent + ' ' + [...copy.querySelectorAll('[placeholder],[aria-label],[title]')].map(e => [e.placeholder, e.getAttribute('aria-label'), e.title].join(' ')).join(' ');
      });
      if (lang === 'ar') assert.doesNotMatch(text, /[پچڤڕڵۆێەکگژی]/, where + ' ' + name + ' still Kurdish: ' + text.replace(/\s+/g, ' '));
      if (lang === 'en') assert.doesNotMatch(text, /[\u0600-\u06ff]/, where + ' ' + name + ' still Arabic script: ' + text.replace(/\s+/g, ' '));
      assert.doesNotMatch(text, /[\u0660-\u0669\u06f0-\u06f9]/, where + ' digits');
      if (shots) await page.screenshot({path: shots + '/customers-' + name + '-' + lang + '-' + width + '-' + theme + '.png'});
    };
    await check('#view', 'list');
    assert.deepEqual(await page.evaluate(wrongBadgesIn, '#customerRows'), [], where + ' badges');
    assert.deepEqual(await page.locator('#customerRows [data-customer-due] bdi').evaluateAll(l => l.filter(e => e.getClientRects().length > 1).map(e => e.textContent)), [], where + ': an amount in one piece');
    if (await hero('.ws-fold').isVisible()) { await hero('.ws-fold').click(); await check('.customer-control-hero', 'tools'); }
    await row(102).locator('[data-customer]').click();
    await card('[data-profile-count]').waitFor();
    await card('.gc-customer-more summary').click();
    await check('#gcModal .modal', 'window');
    const line = await card('.gc-contact-loads .card-head').evaluate(e => Math.max(...getComputedStyle(e).borderBottomColor.match(/\d+/g).slice(0, 3)));
    assert.ok(theme === 'dark' ? line < 130 : line > 180, where + ': line under the heading ' + line);
    assert.equal(await words(card('h2')), 'GC-102 · ' + person(102).name, where + ': the name as it is written');
    await card('.modal-head [data-close]').click(); await closed();
    await row(104).locator('[data-customer]').click();
    assert.deepEqual(await badges(), {ckb: ['ناچالاک'], ar: ['غير نشط'], en: ['Inactive']}[lang], where);
    assert.deepEqual(await page.evaluate(wrongBadgesIn, '#gcModal'), [], where + ' badges of the window');
    await finish();
  }
  console.log('Three languages, two themes, 320 to 1,600 px: nothing spills, everything can be tapped and read');
}

try {
  const only = process.env.GC_ONLY;
  for (const part of [firstScreen, shortRows, oneWindow, reviewFilters, numbers, staysInPlace, turning, looks]) if (!only || only.split(',').includes(part.name)) await part();
} finally { await browser.close(); }
