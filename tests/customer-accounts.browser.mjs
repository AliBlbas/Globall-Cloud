// The list of customers who have goods but never used an account. account-admin itself runs
// here with the local Supabase stub; every customer, number and link is synthetic.
import assert from 'node:assert/strict';
import {edgeFunction, fixtures} from './harness/edge-function.mjs';
import {launchStaffBrowser, setSiteLanguage, staffPage} from './harness/staff-page.mjs';
import {staffProfile} from './harness/mock-supabase.mjs';
import {unreadableIn} from './harness/readable.mjs';

const admin = await edgeFunction('account-admin');
const id = i => '00000000-0000-4000-8000-' + String(i).padStart(12, '0');
const time = days => new Date(Date.now() - days * 86400000).toISOString();
const day = iso => new Date(iso).toLocaleDateString('en-GB', {timeZone: 'Asia/Baghdad'});
const phone = i => '+964750000' + String(i).padStart(4, '0');
const customer = (i, extra = {}) => ({id: id(i), code: 'GC-' + i, gc_code: 'GC-' + i, normalized_gc_code: 'GC-' + i,
  name: 'Customer ' + i, phone: phone(i), whatsapp_phone: null, auth_user_id: null, is_active: true, ...extra});
const dir = i => fixtures.customer_directory.find(c => c.id === id(i));
const linkOf = (i, made, extra) => ({id: 'link-' + i, directory_customer_id: id(i), phone: phone(i), created_at: time(made), expires_at: time(made - 30), used_at: null, revoked_at: null, ...extra});
const line = (n, who, load, age, extra) => ({id: id(8000 + n), directory_customer_id: id(who), load_id: id(9000 + load), pieces: 0,
  physical_boxes: extra.boxes ?? 0, shared: 0, expected: 0, scanned: 0, erbil_arrived_at: null, delivered_at: null, created_at: time(age), ...extra});

function setup() {
  for (const key of Object.keys(fixtures)) delete fixtures[key];
  fixtures.staff = ['super_admin', 'admin'].map(role => ({id: role, role, branch: 'all', is_active: true, full_name: 'Test'}));
  fixtures.customer_directory = [
    customer(501), customer(502, {auth_user_id: 'u502'}), customer(503, {phone: null}), customer(504, {phone: '+9647500000509'}),
    customer(505, {auth_user_id: 'u505'}), customer(506, {auth_user_id: 'u506'}), customer(507), customer(508, {is_active: false}),
    customer(509), customer(510, {auth_user_id: 'u510'}), customer(511, {phone: '12345'}), customer(512, {gc_code: null, code: 'x'}),
    ...Array.from({length: 30}, (_, i) => customer(600 + i, {name: 'Trader ' + (600 + i)})),
  ];
  // Newest first, as the real query answers.
  fixtures.customer_activation_links = [linkOf(502, 1), linkOf(505, 40), linkOf(506, 20, {used_at: time(19)})];
  fixtures.__authUsers = {u502: {id: 'u502'}, u505: {id: 'u505'}, u506: {id: 'u506', last_sign_in_at: time(2)}, u510: {id: 'u510', last_sign_in_at: time(5)}};
  fixtures.cargo_loads = [['receiving', 'dubai'], ['shipped', 'dubai'], ['arrived', 'dubai'], ['receiving', 'china'], ['closed', 'dubai']]
    .map(([status, origin], i) => ({id: id(9001 + i), status, origin}));
  fixtures.gc_erbil_receipt_lines = [
    line(1, 501, 3, 1, {boxes: 129, erbil_arrived_at: time(1)}), line(2, 501, 2, 1, {boxes: 12}),
    line(3, 502, 3, 2, {boxes: 4, scanned: 1}), line(4, 503, 1, 3, {boxes: 1}), line(5, 504, 1, 4, {pieces: 7}),
    line(6, 505, 4, 5, {boxes: 6, pieces: 40}), line(7, 505, 4, 5, {pieces: 1}), line(8, 506, 3, 1, {boxes: 9}),
    line(9, 511, 5, 2, {boxes: 2, delivered_at: time(1)}),
  ];
  Object.assign(fixtures, {__timeRanges: true, __writes: [], __authAdmin: [], __authCreated: 0});
}
// The stub only records writes. Keep what an invitation or a saved number changes, so that
// the next reading of the list sees it.
function keep(action, data, body) {
  const writes = fixtures.__writes;
  fixtures.__writes = [];
  if (action === 'invite') for (const r of body.results || []) {
    if (r.status !== 'invited') continue;
    const {v: link} = writes.find(w => w.table === 'customer_activation_links' && w.op === 'insert' && w.v.directory_customer_id === r.id);
    fixtures.customer_directory.find(x => x.id === r.id).auth_user_id = link.auth_user_id;
    for (const l of fixtures.customer_activation_links) if (l.directory_customer_id === r.id && !l.used_at) l.revoked_at ??= time(0);
    fixtures.customer_activation_links.unshift({id: 'made', used_at: null, revoked_at: null, ...link});
  }
  if (action === 'import_phones' && data.apply) for (const r of body.rows) if (['set', 'changed'].includes(r.status)) {
    fixtures.customer_directory.find(x => x.id === r.customer_id).phone = r.phone;
  }
}

const calls = [];
const asked = action => calls.filter(c => c.action === action);
// What happens to the next requests of one kind: a gate to wait for, a lost answer, another answer.
const next = {};
async function prepare(page) {
  await page.route(/\/functions\/v1\/account-admin\/?(\?.*)?$/, async route => {
    const req = route.request();
    const headers = {'access-control-allow-origin': new URL(page.url()).origin};
    const {search, searchParams} = new URL(req.url());
    if (req.method() === 'GET' && searchParams.has('with_goods')) {
      calls.push({action: 'waiting', data: search});
      const {status, body} = await admin.get(search);
      return route.fulfill({status, headers, json: body});
    }
    if (req.method() !== 'POST') return route.fallback();
    const {kind, action, data} = req.postDataJSON() || {};
    if (kind !== 'customer' || !['invite', 'invites', 'import_phones'].includes(action)) return route.fallback();
    calls.push({action, data});
    const plan = next[action] || {};
    if (plan.gate) await plan.gate;
    if (plan.offline) return route.abort('internetdisconnected');
    const result = await admin({kind, action, data});
    keep(action, data, result.body);
    if (plan.lost) return route.abort('internetdisconnected');
    return route.fulfill({status: plan.status || result.status, headers, json: plan.json || result.body});
  });
  await page.route('https://wa.me/**', r => r.abort());
  await page.addInitScript(() => {
    window.handoffs = [];
    window.copied = [];
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function() {
      const url = new URL(this.href, location.href);
      if (url.hostname !== 'wa.me') return click.apply(this, arguments);
      window.handoffs.push({to: url.pathname.slice(1), text: url.searchParams.get('text'), rel: this.rel});
    };
    Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {writeText: async text => { window.copied.push(text); }}});
  });
}

const browser = await launchStaffBrowser();
const shots = process.env.GC_WORK_SHOTS;
let page, errors;
const q = s => page.locator('#gcoModal ' + s);
const row = i => q('[data-gca="' + id(i) + '"]');
const words = async l => (await l.innerText()).replace(/\s+/g, ' ').trim();
const send = i => row(i).locator('[data-gca-send]');
const whatsapp = i => row(i).locator('[data-gca-open]');
const handoffs = () => page.evaluate(() => window.handoffs);
const hero = name => page.locator('.customer-control-hero [data-gco-open=' + name + ']');
const list = async () => (await q('[data-gca]').evaluateAll(l => l.map(e => e.dataset.gca))).map(v => Number(v.slice(-12)));
const openList = async () => { await hero('accounts').click(); await q('[data-gca]').first().waitFor(); };
const closeList = async () => { await q('[data-gco-close]').click(); await page.locator('#gcoModal').waitFor({state: 'detached'}); };
// The browser counts the tap for a moment. After a slow answer it no longer does.
const gesture = active => page.evaluate(value => {
  Object.defineProperty(navigator, 'userActivation', {configurable: true, value: {isActive: value}});
}, active);
// Answer the question of the page; without a question the step fails.
const answer = async (yes, tap) => {
  const text = page.waitForEvent('dialog').then(async d => { const t = d.message(); await (yes ? d.accept() : d.dismiss()); return t; });
  await tap();
  return text;
};
const gate = action => { let open; next[action] = {gate: new Promise(r => { open = r; })}; return () => { delete next[action]; open(); }; };

const started = async (options = {}) => {
  setup();
  calls.length = 0;
  for (const key of Object.keys(next)) delete next[key];
  const opened = await staffPage(browser, {tab: 'customers', width: 390, beforeNavigate: prepare, ...options});
  ({page, errors} = opened);
  page.setDefaultTimeout(9000);
  page.on('dialog', d => { dialogs.push(d.message()); });
  dialogs.length = 0;
  return opened;
};
const dialogs = [];
const finish = async () => { assert.deepEqual(errors, []); await page.context().close(); };

async function theList() {
  await started();
  await openList();
  assert.equal(asked('invites').length, 1);
  assert.deepEqual(asked('invites')[0].data, {with_goods: true, with_photos: true});
  assert.deepEqual(await list(), [501, 502, 503, 504, 505, 511], 'customers with goods, what is with us first');
  assert.equal(await words(q('#gcoTitle')), 'هەژمار بۆ کڕیاران');
  assert.equal(await words(q('[data-gca-lead]')), 'کڕیارانی بە کاڵا کە هێشتا هەژماریان بەکار نەهێناوە');
  assert.equal(await words(row(501)), 'GC-501 Customer 501 +9647500000501 کۆگای هەولێر 129 کارتۆن لە ڕێگا 12 کارتۆن ناردنی بەستەر');
  assert.equal(await words(row(502)), 'GC-502 Customer 502 +9647500000502 کۆگای هەولێر 4 کارتۆن بەستەری ' + day(time(1)) + ' هێشتا بەکار نەهاتووە. ناردنەوە');
  assert.equal(await words(row(503)), 'GC-503 Customer 503 کۆگای دوبەی 1 کارتۆن ژمارەی مۆبایلی نییە. پاشەکەوت');
  assert.equal(await words(row(504)), 'GC-504 Customer 504 +9647500000509 کۆگای دوبەی 7 دانە ئەم ژمارەیە لای کڕیارێکی تریشە. ناردنی بەستەر');
  assert.equal(await words(row(505)), 'GC-505 Customer 505 +9647500000505 کۆگای چین 6 کارتۆن · 41 دانە بەستەری ' + day(time(40)) + ' چیتر کار ناکات. ناردنەوە');
  assert.equal(await words(row(511)), 'GC-511 Customer 511 گەیەندراوە 2 کارتۆن ژمارەی نادروست: 12345 پاشەکەوت');
  assert.equal(await row(511).locator('input').inputValue(), '12345');
  // The colour stands where there is something to do, not where a link is still valid.
  assert.deepEqual(await Promise.all([501, 502, 504, 505].map(async i => (await send(i).getAttribute('class')).split(' ').includes('primary'))), [true, false, true, true]);
  assert.equal(asked('invite').length, 0, 'reading the list makes nothing');
  await finish();
  console.log('The list has customers with goods and no used account, each with the exact place and one button');
}

async function starter() {
  await started();
  fixtures.gc_erbil_receipt_lines.push(...Array.from({length:10}, (_,i)=>line(40+i,600+i,1,7+i,{boxes:5,pieces:15})));
  dir(603).auth_user_id='u603';
  fixtures.__authUsers.u603={id:'u603'};
  fixtures.__rpcResults={gc_invite_photo_counts_v1: ({p_customers}) => Object.fromEntries(
    p_customers.map(k=>[k,k===id(601)?{photos:20,booked:19}:k===id(602)?{photos:0,booked:0}:{photos:20,booked:20}]))};
  await openList();
  const start=q('[data-gca-start]'), reload=q('[data-gca-refresh]'), query=q('[data-gco-q]');
  const select=key=>q('[data-gca-filter=group'+key+']').click();
  assert.equal((await list()).length,16);
  assert.match(await words(start),/5.*8/);
  assert.match(await words(row(600)),/5 کارتۆن · 15 دانە/);
  assert.match(await words(row(601)),/19 \/ 20/);
  assert.deepEqual(await page.evaluate(unreadableIn,'#gcoModal'),[]);
  const snap=async name=>{ if(process.env.TEST_ARTIFACTS) await page.screenshot({path:process.env.TEST_ARTIFACTS+'/accounts-'+name+'.png'}); };
  await snap('ready');
  await select('Follow');
  assert.deepEqual(await list(),[502,505,603]);
  assert.equal(await start.isVisible(),false);
  await select('Check');
  assert.deepEqual(await list(),[503,504,511]);
  await select('New');
  assert.deepEqual(await list(),[501,600,601,602,604,605,606,607,608,609]);
  await start.click();
  const group=[501,600,604,605,606];
  assert.deepEqual(await list(),group);
  assert.equal(asked('invite').length,0);
  await snap('pilot');
  // A search in this group must not bring an unreviewed recipient into view.
  await query.fill('GC-601');
  assert.deepEqual(await list(),[]);
  await query.fill('GC-600');
  assert.deepEqual(await list(),[600]);
  assert.equal(asked('invites').length,1);
  await gesture(false);
  const question=await answer(false,()=>send(600).click());
  assert(question.includes('GC-600') && question.includes(phone(600)));
  assert.equal(asked('invite').length,0);
  assert.deepEqual(await handoffs(),[]);
  await query.fill('');
  await answer(true,()=>send(600).click());
  await whatsapp(600).waitFor();
  assert.deepEqual(await list(),group,'the next customer is never substituted');
  assert.deepEqual(asked('invite').map(r=>r.data.ids),[[id(600)]]);
  assert.deepEqual(await handoffs(),[]);
  assert(!await q('[data-gca-list]').evaluate(el=>el.innerHTML.includes('#activate=')));
  await reload.click();
  await start.waitFor();
  await select('Follow');
  assert((await list()).includes(600));
  await select('All');
  await start.click();
  assert.deepEqual(await list(),[501,604,605,606,607]);
  fixtures.__rpcErrors={gc_invite_photo_counts_v1:{message:'unavailable'}};
  await reload.click();
  await q('[data-gca-hint]').filter({hasText:'بەردەست نییە'}).waitFor();
  assert.equal(await start.isVisible(),false);
  assert.equal((await list()).length,16);
  assert.equal(asked('invite').length,1);
  assert.deepEqual(await handoffs(),[]);
  await finish();
  console.log('Review up to five first links, verified contact & photo coverage, scoped search, cancel, no auto-send or substitutions');
}

async function oneTap() {
  await started();
  await openList();
  await send(501).click();
  await whatsapp(501).waitFor();
  assert.deepEqual(asked('invite').map(c => c.data), [{ids: [id(501)], confirm_shared: false,
    review: [{id: id(501), gc_code: 'GC-501', phone: phone(501), has_account: false, last_link_at: null}]}]);
  const [first, ...more] = await handoffs();
  assert.equal(more.length, 0, 'WhatsApp opens once');
  assert.equal(first.to, '9647500000501');
  assert.match(first.rel, /noopener/); assert.match(first.rel, /noreferrer/);
  const link = first.text.match(/https:\/\/globallcloud\.com\/#activate=[A-Za-z0-9_-]{43}/)?.[0];
  assert(link);
  assert.equal(first.text, ['سڵاو Customer 501،',
    'لە هەژماری Globall Cloud وێنە، تراک‌نەمبەر، دۆخی گەیشتنی پارچەکان و حیسابەکەت ببینە.', '',
    'ئەم بەستەرە بکەرەوە و وشەی نهێنیی خۆت دابنێ:', link, '',
    'کۆدی تۆ: GC-501', 'بەستەرەکە تا ' + day(time(-30)) + ' کار دەکات و تەنها بۆ تۆیە.'].join('\n'));
  // The page cannot know whether WhatsApp really opened: the button stays until it is seen to be left.
  assert.equal(await words(row(501).locator('[data-gca-state]')), 'بەستەرەکە ئامادەیە. لە WhatsApp خۆت ناردن دابگرە.');
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', {configurable: true, value: true}); document.dispatchEvent(new Event('visibilitychange')); });
  assert.equal(await words(row(501).locator('[data-gca-state]')), 'لە WhatsApp کرایەوە. ئەگەر نەتناردووە، دووبارە بیکەرەوە.');
  await row(501).locator('[data-gca-copy]').click();
  await page.locator('#gcToast').waitFor();
  assert.deepEqual(await page.evaluate(() => window.copied), [first.text]);
  await whatsapp(501).click();
  assert.equal((await handoffs()).length, 2);
  assert.equal((await handoffs())[1].text, first.text);
  assert.equal(asked('invite').length, 1, 'opening again makes no second link');
  // The link stands nowhere in the page, the address or the storage.
  const places = () => page.evaluate(() => [location.href, document.documentElement.outerHTML, JSON.stringify(localStorage), JSON.stringify(sessionStorage)]);
  assert((await places()).every(text => !text.includes('activate=') || text.includes('#activate=') === false));
  // Closing the window does not lose the link, and asks nothing.
  await closeList();
  await openList();
  assert.equal(await words(whatsapp(501)), 'کردنەوەی WhatsApp');
  await whatsapp(501).click();
  assert.equal((await handoffs()).at(-1).text, first.text);
  assert.equal(asked('invite').length, 1);
  assert((await places()).every(text => !text.includes(link.slice(-43))));
  assert.deepEqual(dialogs, []);
  // Whoever signs in next gets neither the links of the person before nor one that was still on its way.
  const own = await page.evaluate(() => window.gcStaffIdentity.id), release = gate('invite');
  await send(505).click();
  await row(505).getByText('چاوەڕێ بە…').waitFor();
  await page.evaluate(() => { window.gcStaffIdentity = {...window.gcStaffIdentity, id: '99999999-0000-4000-8000-000000000000'}; window.dispatchEvent(new Event('gc:staff-verified')); });
  await page.locator('#gcoModal').waitFor({state: 'detached'});
  const answered = page.waitForResponse(r => r.url().includes('account-admin') && r.request().postDataJSON()?.action === 'invite');
  release();
  await answered;
  await page.evaluate(real => { window.gcStaffIdentity = {...window.gcStaffIdentity, id: real}; window.dispatchEvent(new Event('gc:staff-verified')); }, own);
  await openList();
  assert.equal(await words(send(501)), 'ناردنەوە', 'a link of an earlier sign-in is not kept');
  assert.equal(await words(send(505)), 'ناردنەوە', 'nor one that arrived after it');
  await finish();
  console.log('One tap makes one link and opens WhatsApp once with the right number and text; the link survives closing, but not another sign-in');
}

// Word for word, because this text goes to customers.
async function theMessage() {
  await started();
  const link = 'https://globallcloud.com/#activate=' + 'x'.repeat(43);
  const all = {
    ckb: [['سڵاو Dana،', 'لە هەژماری Globall Cloud وێنە، تراک‌نەمبەر، دۆخی گەیشتنی پارچەکان و حیسابەکەت ببینە.', '', 'ئەم بەستەرە بکەرەوە و وشەی نهێنیی خۆت دابنێ:'],
      ['سڵاو،', 'ئەم بەستەرەی Globall Cloud بکەرەوە و وشەی نهێنیی نوێ دابنێ:'], ['کۆدی تۆ: GC-7', 'بەستەرەکە تا 01/01/2027 کار دەکات و تەنها بۆ تۆیە.']],
    ar: [['مرحباً Dana،', 'شاهد الصور وأرقام التتبع وحالة وصول الطرود ورصيدك في حساب Globall Cloud.', '', 'افتح هذا الرابط واختر كلمة المرور:'],
      ['مرحباً،', 'افتح رابط Globall Cloud هذا واختر كلمة مرور جديدة:'], ['رمزك: GC-7', 'الرابط صالح حتى 01/01/2027 ومخصص لك وحدك.']],
    en: [['Hello Dana,', 'See your photos, tracking numbers, parcel arrivals and balance in your Globall Cloud account.', '', 'Open this link and choose your password:'],
      ['Hello,', 'Open this Globall Cloud link and choose a new password:'], ['Your code: GC-7', 'The link works until 01/01/2027 and is only for you.']],
  };
  for (const [lang, [first, renewed, end]] of Object.entries(all)) {
    await setSiteLanguage(page, lang);
    const [one, two] = await page.evaluate(x => [x, {...x, name: null, renewed: true}].map(window.gcCustomerOnboarding._test.inviteMessage),
      {gc_code: 'GC-7', name: 'Dana', link, expires_at: '2026-12-31T22:30:00Z'});
    assert.equal(one, [...first, link, '', ...end].join('\n'));
    assert.equal(two, [...renewed, link, '', ...end].join('\n'));
    assert.doesNotMatch(one + two, /\p{Extended_Pictographic}/u);
  }
  await finish();
  console.log('The message is short, in three languages, with the day in Erbil');
}

async function withoutGesture() {
  await started();
  await openList();
  await gesture(false);
  await send(501).click();
  await whatsapp(501).waitFor();
  assert.deepEqual(await handoffs(), []);
  assert.equal(await words(row(501).locator('[data-gca-state]')), 'بەستەرەکە ئامادەیە. لە WhatsApp خۆت ناردن دابگرە.');
  assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-gca-open')), true, 'the next tap is at hand');
  await whatsapp(501).click();
  assert.equal((await handoffs()).length, 1);
  assert.equal(await words(row(501).locator('[data-gca-state]')), 'لە WhatsApp کرایەوە. ئەگەر نەتناردووە، دووبارە بیکەرەوە.');
  // Two quick taps and a tap on another row while the first is waiting.
  const release = gate('invite');
  await row(502).evaluate(el => { const b = el.querySelector('[data-gca-send]'); b.click(); b.click(); });
  await row(502).getByText('چاوەڕێ بە…').waitFor();
  await send(505).evaluate(b => b.click());
  assert.equal(await send(505).isDisabled(), true);
  assert.equal(await whatsapp(501).isDisabled(), true);
  // Closed while it waits: the answer still counts.
  await closeList();
  await openList();
  assert.equal(await words(send(502)), 'چاوەڕێ بە…');
  release();
  await whatsapp(502).waitFor();
  assert.equal(asked('invite').length, 2);
  assert.equal(fixtures.customer_activation_links.filter(l => l.directory_customer_id === id(502) && !l.revoked_at).length, 1, 'one open link');
  await whatsapp(502).click();
  assert.equal((await handoffs()).at(-1).to, '9647500000502');
  assert.deepEqual(dialogs, []);
  await finish();
  console.log('Without a counted tap the green button opens WhatsApp; quick taps make one link; closing meanwhile loses nothing');
}

// A link belongs to the number and the code it was made for.
async function correctedContact() {
  await started();
  await openList();
  await gesture(false);
  for (const i of [501, 502]) { await send(i).click(); await whatsapp(i).waitFor(); }
  await closeList();
  // Meanwhile the customer's window corrects one number; the other customer stays as they are.
  dir(501).phone = '+9647500000999';
  await openList();
  await send(501).waitFor();
  assert.equal(await whatsapp(501).count(), 0, 'the link made for the old number is not offered');
  assert.match(await words(row(501).locator('[data-gca-state]')), /چیتر کار ناکات/, 'and it opens nothing any more');
  await whatsapp(502).click();
  assert.deepEqual((await handoffs()).map(h => h.to), ['9647500000502'], 'an unchanged customer keeps the link');
  await send(501).click();
  await whatsapp(501).waitFor();
  await whatsapp(501).click();
  assert.equal((await handoffs()).at(-1).to, '9647500000999');
  assert.equal(fixtures.customer_activation_links.filter(l => l.directory_customer_id === id(501) && !l.revoked_at).length, 1, 'the old link is closed');
  await closeList();
  // The message names the code: a link for another code is not sent either.
  Object.assign(dir(502), {code: 'GC-9502', gc_code: 'GC-9502', normalized_gc_code: 'GC-9502'});
  await openList();
  await send(502).waitFor();
  assert.equal(await whatsapp(502).count(), 0, 'the link made for the old code is not offered');
  await finish();
  console.log('A corrected number or code gets a new link; the old one is never sent again');
}

async function refusals() {
  await started();
  await openList();
  await gesture(false);
  const note = q('[data-gca-note]');
  // The answer is lost after the link was made.
  next.invite = {lost: true};
  await send(501).click();
  await note.filter({hasText: 'وەڵام نەگەیشت'}).waitFor();
  delete next.invite;
  assert.equal(await words(note), 'وەڵام نەگەیشت. ڕەنگە بەستەری GC-501 دروست بووبێت؛ لە خوارەوە دەردەکەوێت.');
  assert.equal(await words(send(501)), 'ناردنەوە');
  assert.equal(await whatsapp(501).count(), 0, 'a link that never arrived is not offered');
  await send(501).click();
  await whatsapp(501).waitFor();
  assert.equal(await note.isVisible(), false, 'an old warning goes away');
  assert.equal(asked('invite').length, 2);
  // No connection at all: nothing was made and the list cannot be read again.
  next.invite = next.invites = {offline: true};
  await send(505).click();
  await note.filter({hasText: 'ئینتەرنێت'}).waitFor();
  delete next.invite; delete next.invites;
  assert.equal(await words(note), 'وەڵام نەگەیشت. ئینتەرنێتەکەت بپشکنە و دووبارە هەوڵ بدە.');
  assert.equal(await send(505).isEnabled(), true);
  assert.equal(await words(whatsapp(501)), 'کردنەوەی WhatsApp', 'the ready link is still there');
  // The number changed elsewhere since the list was read.
  dir(505).phone = '+9647500000777';
  await send(505).click();
  await note.filter({hasText: 'گۆڕابوو'}).waitFor();
  assert.equal(await words(note), 'زانیاریی GC-505 گۆڕابوو. لیستەکە نوێ کرایەوە؛ بیپشکنە و دووبارە هەوڵ بدە.');
  assert.match(await words(row(505)), /\+9647500000777/);
  assert.equal(fixtures.customer_activation_links.filter(l => l.directory_customer_id === id(505)).length, 1, 'no link for the old number');
  await send(505).click();
  await whatsapp(505).waitFor();
  await whatsapp(505).click();
  assert.equal((await handoffs()).at(-1).to, '9647500000777');
  // The customer used the older link, or was switched off, since the list was read.
  fixtures.customer_activation_links.find(l => l.directory_customer_id === id(502)).used_at = time(0);
  await send(502).click();
  await note.filter({hasText: 'GC-502'}).waitFor();
  assert.equal(await words(note), 'زانیاریی GC-502 گۆڕابوو. لیستەکە نوێ کرایەوە؛ بیپشکنە و دووبارە هەوڵ بدە.');
  assert.equal((await list()).includes(502), false, 'whoever used an account leaves the list');
  // An answer about somebody else, or with another address, number or day, is never offered.
  fixtures.customer_activation_links = fixtures.customer_activation_links.filter(l => l.directory_customer_id !== id(501));
  dir(501).auth_user_id = null;
  await closeList(); await openList();
  const right = {id: id(501), gc_code: 'GC-501', name: 'x', phone: phone(501), status: 'invited', link: 'https://globallcloud.com/#activate=' + 'b'.repeat(43), expires_at: time(-7)};
  for (const [what, results] of [
    ['another customer', [{...right, id: id(505)}]], ['another code', [{...right, gc_code: 'GC-505'}]], ['another number', [{...right, phone: phone(1)}]],
    ['another address', [{...right, link: 'https://example.com/#activate=' + 'b'.repeat(43)}]], ['an expired link', [{...right, expires_at: time(1)}]],
    ['two answers', [right, right]], ['no answer', undefined],
  ]) {
    next.invite = {json: {ok: true, results}};
    await send(501).click();
    await note.filter({hasText: 'زانیاریی GC-501 گۆڕابوو.'}).waitFor();
    assert.equal(await whatsapp(501).count(), 0, what);
    assert(await send(501).isEnabled(), what);
  }
  // The server could not make the link, or refuses the customer. Its own words stay hidden.
  for (const [answer, text] of [
    [{status: 'failed', reason: 'relation secret does not exist'}, 'بەستەری GC-501 دروست نەبوو. دووبارە هەوڵ بدە.'],
    [{status: 'skipped', reason: 'inactive'}, 'GC-501 · کڕیار ناچالاکە'],
    [{status: 'skipped', reason: 'staff_account'}, 'GC-501 · ئەم هەژمارە هی ستافە'],
  ]) {
    next.invite = {json: {ok: true, results: [{id: id(501), gc_code: 'GC-501', ...answer}]}};
    await send(501).click();
    await note.filter({hasText: text}).waitFor();
    assert.equal(await words(note), text);
  }
  delete next.invite;
  assert.equal((await handoffs()).length, 1, 'WhatsApp opened only for the good link');
  await finish();
  console.log('A lost answer, no connection, changed details and a wrong answer are said in words and never offer a link');
}

async function numbers() {
  await started();
  await openList();
  await gesture(false);
  const field = row(503).locator('input'), save = row(503).locator('button');
  await field.fill('12');
  await save.click();
  await page.locator('#gcToast[data-kind=bad]').waitFor();
  assert.equal(asked('import_phones').at(-1).data.apply, false);
  assert.equal(await field.inputValue(), '12');
  // What is typed in one row survives what happens in another.
  await field.fill('0750 000 0503');
  await send(501).click();
  await whatsapp(501).waitFor();
  assert.equal(await field.inputValue(), '0750 000 0503');
  await save.click();
  await send(503).waitFor();
  assert.deepEqual(asked('import_phones').slice(-2).map(c => c.data.apply), [false, true]);
  assert.equal(dir(503).phone, '+9647500000503');
  assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-gca-send')), true, 'the send button is next');
  await send(503).click();
  await whatsapp(503).waitFor();
  await whatsapp(503).click();
  assert.equal((await handoffs()).at(-1).to, '9647500000503');
  // Changed elsewhere meanwhile: never overwritten.
  dir(511).phone = '+9647500000888';
  await row(511).locator('input').fill('0750 000 0511');
  await row(511).locator('button').click();
  await page.locator('#gcToast').filter({hasText: 'گۆڕاوە'}).waitFor();
  assert.equal(dir(511).phone, '+9647500000888');
  // A number of two customers: one question that names it.
  assert.deepEqual(dialogs, []);
  const count = asked('invite').length;
  const question = await answer(false, () => send(504).click());
  assert(question.includes('GC-504') && question.includes('+9647500000509'), question);
  assert.equal(asked('invite').length, count);
  assert(await send(504).isEnabled());
  await answer(true, () => send(504).click());
  await whatsapp(504).waitFor();
  assert.equal(asked('invite').at(-1).data.confirm_shared, true);
  await finish();
  console.log('A missing number is saved in its row, a changed one is never overwritten and a shared one is asked about by name');
}

// From the saved phone list one tap goes on to the accounts.
async function fromPhones() {
  await started();
  await page.locator('.customer-control-hero .ws-fold').click();
  await hero('phones').click();
  await q('[data-gco-paste]').fill('GC-503 0750 000 0503');
  await q('[data-gco-preview]').click();
  await q('[data-gco-apply]').waitFor();
  await answer(true, () => q('[data-gco-apply]').click());
  await q('[data-gco-to-accounts]').click();
  await row(503).waitFor();
  assert.equal(await q('[data-gco-q]').inputValue(), '');
  assert.equal(await send(503).count(), 1, 'the number that was just saved');
  await finish();
  console.log('After the phone list the accounts open with every customer who has goods');
}

async function search() {
  await started();
  // The server answers in the order of registration, not of the GC numbers.
  fixtures.customer_directory.reverse();
  dir(509).phone = '+971501234567';
  await openList();
  await gesture(false);
  const field = q('[data-gco-q]');
  const found = async (text, expected) => { await field.fill(text); await page.waitForFunction(n => document.querySelectorAll('#gcoModal [data-gca]').length === n, expected); return list(); };
  const release = gate('invites');
  await field.pressSequentially('60');
  await q('[data-gca-lead]').filter({hasText: 'هەموو کڕیاران دەخوێندرێنەوە'}).waitFor();
  release();
  await row(600).waitFor();
  assert.deepEqual(asked('invites').map(c => c.data), [{with_goods: true, with_photos: true}, {}], 'the whole list is read once, at the first letter');
  assert.equal((await list()).length, 10);
  assert.deepEqual(await found('trader', 20), Array.from({length: 20}, (_, i) => 600 + i));
  assert.equal(await words(q('[data-gca-lead]')), '20 لە 30 کڕیار پیشان دراون. گەڕانەکە وردتر بکە.');
  assert.deepEqual(await found('gc ٥٠٧', 1), [507]);
  assert.equal(await words(row(507)), 'GC-507 Customer 507 +9647500000507 ناردنی بەستەر');
  assert.deepEqual(await found('gc 50', 0), [], 'a GC number is the whole number');
  for (const text of ['0750 000 0501', '+964 750 000 0501', '00964 0750 000 0501', '750 000 0501', '0000501']) assert.deepEqual(await found(text, 1), [501], text);
  for (const text of ['050 123 4567', '+971 50 123 4567', '009710501234567']) assert.deepEqual(await found(text, 1), [509], text);
  assert.deepEqual(await found('75', 0), [], 'two digits are not looked for in the phone numbers');
  assert.deepEqual(await found('customer 51', 3), [511, 510, 512], 'whoever has goods comes first, the others by number');
  await found('0750 000 0501', 1);
  assert.equal(await words(row(501)), 'GC-501 Customer 501 +9647500000501 کۆگای هەولێر 129 کارتۆن لە ڕێگا 12 کارتۆن ناردنی بەستەر');
  assert.deepEqual(await found('GC-508', 1), [508]);
  assert.equal(await words(row(508)), 'GC-508 Customer 508 +9647500000508 ناچالاک');
  assert.deepEqual(await found('Customer 512', 1), [512]);
  assert.equal(await words(row(512)), '— Customer 512 +9647500000512 کۆدی GC نییە');
  await field.fill('nobody');
  await q('[data-gca-lead]').filter({hasText: 'هیچ کڕیارێک نەدۆزرایەوە.'}).waitFor();
  // A forgotten password: one question, then a link that says "new password".
  await found('GC-506', 1);
  assert.equal(await words(row(506)), 'GC-506 Customer 506 +9647500000506 هەژماری هەیە بەستەری نوێ');
  assert.doesNotMatch(await send(506).getAttribute('class'), /primary/);
  const question = await answer(false, () => send(506).click());
  assert.equal(question, 'GC-506 هەژماری هەیە. بە بەستەری نوێ دەتوانێت وشەی نهێنیی نوێ دابنێت. بەستەرەکە دروست بکرێت؟');
  assert.equal(asked('invite').length, 0);
  await answer(true, () => send(506).click());
  await whatsapp(506).waitFor();
  assert.equal(asked('invite')[0].data.renew, true);
  await whatsapp(506).click();
  const text = (await handoffs()).at(-1).text.split('\n');
  assert.deepEqual([text[0], text[1], text[2].slice(0, 37), text[3], text[4]],
    ['سڵاو Customer 506،', 'ئەم بەستەرەی Globall Cloud بکەرەوە و وشەی نهێنیی نوێ دابنێ:', 'https://globallcloud.com/#activate=' + text[2].slice(35, 37), '', 'کۆدی تۆ: GC-506']);
  // An account the staff made without a link counts as used as well.
  await found('GC-510', 1);
  assert.equal(await words(send(510)), 'بەستەری نوێ');
  // A customer without goods gets a first link without a question.
  await found('GC-507', 1);
  await send(507).click();
  await whatsapp(507).waitFor();
  assert.equal('renew' in asked('invite').at(-1).data, false);
  await field.fill('');
  await page.waitForFunction(() => document.querySelectorAll('#gcoModal [data-gca]').length === 6);
  assert.deepEqual(await list(), [501, 502, 503, 504, 505, 511]);
  assert.equal(asked('invites').length, 2);
  // Reading fails: say it, keep the short list, try again with the next letter.
  await closeList(); await openList();
  next.invites = {status: 503, json: {ok: false}};
  await q('[data-gco-q]').fill('trader');
  await q('[data-gca-note]').filter({hasText: 'لیستی کڕیاران بار نەبوو.'}).waitFor();
  delete next.invites;
  await q('[data-gco-q]').fill('trader 6');
  await row(600).waitFor();
  assert.equal(await q('[data-gca-note]').isVisible(), false);
  await finish();
  console.log('Search reads all customers once; a used account gets a new link only after a question');
}

async function edges() {
  await started();
  // The list of all customers opens from here and stays as it was.
  await openList();
  await q('[data-gco-open=invites]').click();
  await q('[data-gco-categories]').waitFor();
  assert.equal(await page.locator('#gcoModal').count(), 1);
  await closeList();
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.gcoOpen), 'accounts');
  assert.deepEqual(await page.locator('.customer-control-hero [data-gco-open]').evaluateAll(l => l.map(e => e.textContent)), ['هەژمار بۆ کڕیاران', 'هاوردەی ژمارەکان']);
  // Nobody left to give an account.
  const lines = fixtures.gc_erbil_receipt_lines;
  fixtures.gc_erbil_receipt_lines = [];
  await hero('accounts').click();
  await q('[data-gca-lead]').filter({hasText: 'هەموو ئەو کڕیارانەی کاڵایان هەیە هەژماریان هەیە.'}).waitFor();
  assert.equal(await q('[data-gca]').count(), 0);
  await closeList();
  fixtures.gc_erbil_receipt_lines = lines.slice(0, 1);
  await openList();
  assert.equal(await words(q('[data-gca-lead]')), 'کڕیارانی بە کاڵا کە هێشتا هەژماریان بەکار نەهێناوە');
  await closeList();
  // More than one page.
  fixtures.gc_erbil_receipt_lines = Array.from({length: 60}, (_, i) => line(100 + i, 700 + i, 3, i + 1, {boxes: 1}));
  fixtures.customer_directory.push(...Array.from({length: 60}, (_, i) => customer(700 + i)));
  await openList();
  assert.equal(await q('[data-gca]').count(), 50);
  await q('[data-gco-page="1"]').click();
  assert.deepEqual(await list(), Array.from({length: 10}, (_, i) => 750 + i));
  await closeList();
  // A server that is older than the page answers with every customer and no goods.
  const everyone = (await admin({kind: 'customer', action: 'invites', data: {}})).body;
  next.invites = {json: everyone};
  await hero('accounts').click();
  await q('[role=alert]').filter({hasText: 'لیستی کڕیاران بار نەبوو.'}).waitFor();
  assert.equal(await q('[data-gca]').count(), 0);
  delete next.invites;
  await q('[data-gca-retry]').click();
  await q('[data-gca]').first().waitFor();
  // Admin has no button, and the window closes when the role is lost.
  await page.evaluate(() => { window.gcStaffIdentity = {...window.gcStaffIdentity, role: 'admin'}; window.dispatchEvent(new Event('gc:staff-verified')); });
  await page.locator('#gcoModal').waitFor({state: 'detached'});
  await page.evaluate(() => window.gcCustomerOnboarding.openAccounts());
  assert.equal(await page.locator('#gcoModal').count(), 0);
  await finish();
  console.log('Empty, single and long lists, an old server, all customers and a lost role');
}

// Many customers at once: the links must not be lost with the window, not even while they are made.
async function allCustomers() {
  await started();
  await setSiteLanguage(page, 'en');
  const openAll = async () => { await hero('accounts').click(); await q('[data-gco-open=invites]').click(); await q('[data-gco-categories]').waitFor(); };
  const pick = async (...who) => { for (const i of who) await q('[data-gco-pick="' + id(i) + '"]').check(); await q('[data-gco-create]').click(); };
  // How long a link lasts, as the server says it.
  for (const [lang, life] of [['ckb', 'بەستەری یەکجارە بۆ 30 ڕۆژ.'], ['ar', 'رابط لمرة واحدة صالح لمدة 30 يوماً.'], ['en', 'Single-use link valid for 30 days.']]) {
    await setSiteLanguage(page, lang);
    await openAll();
    await q('[data-gco-hint]').filter({hasText: life}).waitFor();
    await q('[data-gco-close]').click();
    await page.locator('#gcoModal').waitFor({state: 'detached'});
  }
  await openAll();
  await pick(600, 601);
  const release = gate('invite');
  const count = await answer(true, () => q('[data-gco-create]').click());
  assert.match(count, /2/);
  await q('[role=progressbar]').waitFor();
  const warning = await answer(true, () => q('[data-gco-close]').click());
  assert.equal(warning, 'Links are still being made. If you close now, the remaining ones will not be made. Close this window?');
  await page.locator('#gcoModal').waitFor({state: 'detached'});
  const arrived = page.waitForResponse(r => r.url().includes('account-admin') && r.request().postDataJSON()?.action === 'invite');
  release();
  await arrived;
  await openAll();
  assert.equal(await q('[data-gco-wa]').count(), 2, 'both links are there after closing');
  assert.equal(await q('[data-gco-categories]').inputValue(), 'session', 'and come first');
  await q('[data-gco-wa="' + id(600) + '"]').click();
  await q('[data-gco-sent="' + id(600) + '"]').click();
  await closeList();
  // The short list knows them too, and the other way round.
  await openList();
  await q('[data-gco-q]').fill('gc 601');
  await whatsapp(601).waitFor();
  assert.equal(await words(row(601).locator('[data-gca-state]')), 'The link is ready. Press send in WhatsApp yourself.');
  await gesture(false);
  await q('[data-gco-q]').fill('');
  await send(501).click();
  await whatsapp(501).waitFor();
  await q('[data-gco-open=invites]').click();
  await q('[data-gco-categories]').waitFor();
  assert.equal(await q('[data-gco-wa]').count(), 3);
  assert.equal(await q('[data-gco-sent][aria-pressed=true]').count(), 1);
  for (const i of [601, 501]) await q('[data-gco-wa="' + id(i) + '"]').click();
  await closeList();
  // Everything was handed over: the window starts with whoever has no link yet.
  await openAll();
  assert.equal(await q('[data-gco-categories]').inputValue(), 'ready');
  assert.equal(asked('invite').length, 2);
  await finish();
  console.log('Links made for many customers survive closing, also while they are being made, and both lists know them');
}

// The home page of the console says who still needs a link, and only to Super Admin.
async function home() {
  const priority = () => page.locator('.gc-dashboard-priority');
  const line = () => priority().locator('[data-gco-open=accounts]');
  const notice = () => page.locator('.ws-notice');
  await started({tab: 'overview'});
  // The first screen says that something waits, and one tap leads to it.
  await notice().click();
  await line().waitFor();
  // Everybody with goods and no used account, without 502: that link is still valid.
  assert.equal(await words(line()), 'هەژمار بۆ کڕیاران 5 کڕیار کاڵایان هەیە و بەستەری چالاککردنی کارایان نییە. ←');
  assert.deepEqual(calls, [{action: 'waiting', data: '?kind=customer&with_goods=1'}], 'opening the page only reads, and only once');
  assert.equal(await page.getByText('پەیوەستکردنی هەژماری کڕیار').count(), 0);
  assert.equal(await page.locator('.gc-customer-bridge-panel .pill.red').count(), 0);
  // One tap: the list opens over the page and nothing else changes.
  await line().click();
  await q('[data-gca]').first().waitFor();
  assert.equal(await page.evaluate(() => new URL(location.href).searchParams.get('tab') || 'overview'), 'overview');
  await gesture(false);
  await send(501).click();
  await whatsapp(501).waitFor();
  await whatsapp(501).click();
  await closeList();
  await page.waitForFunction(() => /4 کڕیار/.test(document.querySelector('.gc-dashboard-priority [data-gco-open=accounts]')?.textContent));
  assert.equal(asked('waiting').length, 2, 'read once more, when the window closes, and not the whole page');
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.gcoOpen), 'accounts', 'the cursor comes back to the line');
  // A link that was still on its way when its window was closed arrives while the list is open again: the
  // page below draws its line anew, and closing brings the cursor back to the new one.
  await line().click();
  const release = gate('invite');
  await send(505).click();
  await row(505).getByText('چاوەڕێ بە…').waitFor();
  await closeList();
  await line().click();
  await q('[data-gca]').first().waitFor();
  release();
  await whatsapp(505).waitFor();
  await page.waitForFunction(() => /3 کڕیار/.test(document.querySelector('.gc-dashboard-priority [data-gco-open=accounts]')?.textContent));
  await closeList();
  assert.equal(await line().evaluate(e => e === document.activeElement), true, 'the cursor comes back to the new line');
  // Nobody is left: the line goes by itself.
  await line().click();
  await q('[data-gca]').first().waitFor();
  fixtures.gc_erbil_receipt_lines = fixtures.gc_erbil_receipt_lines.filter(l => l.directory_customer_id === id(504));
  await answer(true, () => send(504).click());
  await whatsapp(504).waitFor();
  await closeList();
  await priority().getByText('لە داتای ئێستا هیچ کاری فۆری نەدۆزرایەوە.').waitFor();
  assert.equal(await line().count(), 0);
  await notice().waitFor({state: 'detached'});
  await finish();
  // Nobody else is asked, and nobody else sees it.
  await started({tab: 'overview', overrides: {'fn:staff-auth-verify': {authorized: true, staff: {...staffProfile(), role: 'admin'}}}});
  await page.locator('[data-ws-space=follow]').click();
  await priority().getByText('لە داتای ئێستا هیچ کاری فۆری نەدۆزرایەوە.').waitFor();
  assert.equal(await notice().count(), 0);
  assert.deepEqual(calls, []);
  assert.equal(await line().count(), 0);
  const appeared = await page.evaluate(async () => {
    const added = [], watch = new MutationObserver(list => added.push(...list.flatMap(r => [...r.addedNodes].map(n => n.id))));
    watch.observe(document.body, {childList: true});
    await window.gcCustomerOnboarding.openAccounts();
    await new Promise(r => setTimeout(r, 100));
    return added.includes('gcoModal');
  });
  assert.equal(appeared, false, 'the list opens for Super Admin only, not even for a moment for others');
  assert.deepEqual(calls, []);
  await finish();
  console.log('The home page says how many customers still need a link; one tap opens the list and the number follows');
}

async function looks() {
  for (const [lang, width, theme] of [['ckb', 320, 'dark'], ['ckb', 390, 'light'], ['ar', 390, 'dark'], ['ar', 1280, 'light'], ['en', 320, 'light'], ['en', 1280, 'dark'], ['en', 768, 'light']]) {
    await started({width});
    await setSiteLanguage(page, lang);
    await page.evaluate(t => { if (document.documentElement.dataset.gcTheme !== t) document.querySelector('button[data-staff-theme]').click(); }, theme);
    dir(501).name = 'کۆمپانیای بازرگانیی ئاسۆی هەولێر بۆ گواستنەوە و دابەشکردن';
    await openList();
    await gesture(false);
    await send(501).click();
    await whatsapp(501).waitFor();
    await send(502).click(); await whatsapp(502).waitFor(); await whatsapp(502).click();
    next.invite = {json: {ok: true, results: []}};
    await send(505).click();
    await q('[data-gca-note]').waitFor();
    delete next.invite;
    await page.mouse.move(0, 0);
    const where = lang + ' ' + width + ' ' + theme;
    const spill = await page.locator('#gcoModal').evaluate(el => [el, ...el.querySelectorAll('.gco-modal,.gco-body,.gco-accounts *')]
      .filter(e => e.clientWidth && e.scrollWidth > e.clientWidth + 2).map(e => [e.className || e.tagName, e.scrollWidth, e.clientWidth]));
    assert.deepEqual(spill, [], where);
    const small = await page.locator('#gcoModal').evaluate(el => [...el.querySelectorAll('button,input')].filter(e => e.offsetHeight && e.offsetHeight < 43.5).map(e => [e.className, e.offsetHeight]));
    assert.deepEqual(small, [], where + ' buttons to tap');
    assert.deepEqual(await page.evaluate(unreadableIn, '#gcoModal'), [], where + ' readable');
    // The window looks like the page it opens from: one colour for the main button, no white boxes in the dark.
    const paint = l => l.evaluate(e => { const c = getComputedStyle(e); return [c.backgroundImage, c.backgroundColor, c.color]; });
    const main = page.locator('.customer-control-hero .btn.primary'), other = page.locator('#customerScanner');
    assert.deepEqual(await paint(send(504)), await paint(main), where + ' main button');
    for (const plain of [q('[data-gco-close]'), q('[data-gca-send]:not(.primary)').first(), q('[data-gco-open=invites]')]) assert.deepEqual(await paint(plain), await paint(other), where + ' other buttons');
    const text = await q('.gco-modal').evaluate(el => {
      const copy = el.cloneNode(true);
      copy.querySelectorAll('[translate=no]').forEach(e => e.remove());
      return copy.textContent + ' ' + [...copy.querySelectorAll('[placeholder],[aria-label]')].map(e => (e.placeholder || '') + ' ' + (e.getAttribute('aria-label') || '')).join(' ');
    });
    if (lang === 'ar') assert.doesNotMatch(text, /[پچڤڕڵۆێەکگژی]/, where + ' still Kurdish: ' + text);
    if (lang === 'en') assert.doesNotMatch(text, /[\u0600-\u06ff]/, where + ' still Arabic script: ' + text);
    assert.doesNotMatch(text, /[\u0660-\u0669\u06f0-\u06f9]/, where + ' digits');
    if (shots) await page.screenshot({path: shots + '/accounts-' + lang + '-' + width + '-' + theme + '.png'});
    // The message is in the language of the page, and so are the questions.
    await whatsapp(501).click();
    const message = (await handoffs()).at(-1).text.replace(/^.*\n/, '');
    if (lang === 'ar') assert.doesNotMatch(message, /[پچڤڕڵۆێەکگژی]/, message);
    if (lang === 'en') assert.doesNotMatch(message, /[\u0600-\u06ff]/, message);
    assert.match((await handoffs()).at(-1).text, {ckb: /^سڵاو /, ar: /^مرحباً /, en: /^Hello /}[lang]);
    const question = await answer(false, () => send(504).click());
    if (lang === 'en') assert.doesNotMatch(question, /[\u0600-\u06ff]/, question);
    if (lang === 'ar') assert.doesNotMatch(question, /[پچڤڕڵۆێەکگژی]/, question);
    await finish();
  }
  console.log('Three languages, two themes, 320 to 1,280 px: nothing spills, every button is large enough and every text is readable');
}

try {
  const only = process.env.GC_ONLY;
  for (const part of [theList, starter, oneTap, theMessage, withoutGesture, correctedContact, refusals, numbers, fromPhones, search, edges, allCustomers, home, looks]) if (!only || only.split(',').includes(part.name)) await part();
} finally { await browser.close(); }
