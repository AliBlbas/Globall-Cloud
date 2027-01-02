// A new customer: name and number are enough. What the server refuses is said in the form, nothing that was
// typed is lost, and a customer who exists already is shown instead of being replaced or made twice.
// account-admin itself runs here with the local stub; all people are synthetic.
import assert from 'node:assert/strict';
import {edgeFunction, fixtures} from './harness/edge-function.mjs';
import {launchStaffBrowser, setSiteLanguage, staffPage} from './harness/staff-page.mjs';
import {staffProfile} from './harness/mock-supabase.mjs';
import {unreadableIn} from './harness/readable.mjs';

const admin = await edgeFunction('account-admin');
const id = i => '00000000-0000-4000-8000-' + String(i).padStart(12, '0');
const customer = (i, name, created, extra = {}) => ({id: id(i), code: 'GC-' + i, gc_code: 'GC-' + i, normalized_gc_code: 'GC-' + i, name,
  phone: null, phone2: null, whatsapp_phone: null, whatsapp_group_id: null, email: null, city: null, auth_user_id: null, is_active: true, created_at: created, ...extra});

let page, errors, list, asked, lost, hold;
const overrides = {
  'fn:operations-v4/': url => url.searchParams.get('kind') === 'customers' ? {items: structuredClone(list), count: list.length} : {items: [], count: 0},
  'fn:cargo-loads': url => url.searchParams.get('view') === 'customer_activity' ? {ok: true, loads: [], activity: [], balances: []} : {ok: true, loads: [], can: {money: true, rates: true, origins: ['dubai'], manage: true}},
  'fn:super-admin-control/': url => ({ok: true, customer: {id: url.searchParams.get('id'), gc_code: 'GC-1170'}, history: {}, deletable: true}),
  'fn:customer-requests/': () => ({ok: true, can: {decide: true, reopen: true}, counts: {pending: 1}, items: [{id: id(9), status: 'pending', request_type: 'quote', customer_name: 'Hemin',
    customer_phone: '0750 123 4567', customer_email: 'hemin@example.invalid', origin_key: 'dubai', dest_key: 'erbil', transport_mode: 'land', created_at: '2027-01-02T09:00:00Z'}]}),
};
async function prepare(page) {
  await page.route(/\/functions\/v1\/account-admin\/?$/, async route => {
    const req = route.request();
    const {kind, action, data} = req.method() === 'POST' ? req.postDataJSON() || {} : {};
    if (kind !== 'customer' || action !== 'create') return route.fallback();
    asked.push(data);
    fixtures.customer_directory = structuredClone(list);
    const result = await admin({kind, action, data});
    if (result.status === 200) {
      result.body.customer.id = id(2000 + asked.length);
      list.unshift({...customer(0, '', new Date().toISOString()), ...result.body.customer});
    }
    if (hold) await hold;
    if (lost) { lost = false; return route.abort('connectionreset'); }
    return route.fulfill({status: result.status, headers: {'access-control-allow-origin': new URL(page.url()).origin}, json: result.body});
  });
}

const browser = await launchStaffBrowser();
const shots = process.env.GC_WORK_SHOTS;
const card = s => page.locator('#gcModal ' + s);
const field = name => card('#customerForm [name="' + name + '"]');
const save = () => page.locator('#saveCustomer');
const words = async l => (await l.innerText()).replace(/\s+/g, ' ').trim();
const problem = async pattern => { await card('[data-customer-problem]').filter({hasText: pattern}).waitFor(); };
const marked = () => card('#customerForm [aria-invalid="true"]').evaluateAll(l => l.map(e => e.name).join());
const access = async () => { await card('#newCustomerAccessGc').waitFor(); return {code: await words(card('#newCustomerAccessGc')), password: await words(card('#newCustomerAccessPassword'))}; };
const open = async () => { await page.locator('#newCustomer').click(); await field('name').waitFor(); };
const close = async () => { await card('.modal-head [data-close]').click(); await page.locator('#gcModal').waitFor({state: 'detached'}); };

async function started({width = 390, tab = 'customers'} = {}) {
  for (const key of Object.keys(fixtures)) delete fixtures[key];
  // Newest first, as the site gets them. GC-1552 is older than GC-1170, so the staff's own counting goes on at GC-1171.
  list = [customer(1170, 'Shilan', '2027-01-02T12:00:00Z', {phone: '+9647501112233', note: 'Fragile'}), customer(1169, 'Rebin', '2027-01-02T09:00:00Z'), customer(1552, 'Aras', '2026-12-21T08:00:00Z')];
  asked = []; lost = false; hold = null;
  Object.assign(fixtures, {staff: [{id: 'super_admin', role: 'super_admin', branch: 'all', is_active: true, full_name: 'Test'}], __authUsers: {}, __writes: [], __authAdmin: [], __authCreated: 0});
  ({page, errors} = await staffPage(browser, {tab, width, beforeNavigate: prepare, overrides: {...overrides, 'fn:staff-auth-verify': {authorized: true, staff: {...staffProfile(), role: 'super_admin'}}}}));
  page.setDefaultTimeout(9000);
  await page.locator(tab === 'customers' ? '#customerRows [data-customer]' : '[data-request-account]').first().waitFor();
}
const finish = async () => { assert.deepEqual(errors, []); await page.context().close(); };

async function shortForm() {
  await started();
  await open();
  const seen = () => card('#customerForm').evaluate(f => [...f.querySelectorAll('input,select,textarea')].filter(e => e.checkVisibility()).map(e => e.name));
  assert.deepEqual(await seen(), ['name', 'phone', 'gc_code', 'city'], 'four fields are enough');
  assert.ok((await save().boundingBox()).y + 40 < 844, 'the whole form stands on the first screen of a phone');
  await card('#customerForm summary').click();
  assert.deepEqual(await seen(), ['name', 'phone', 'gc_code', 'city', 'delivery_location', 'whatsapp_phone', 'email', 'send_invite', 'password', 'whatsapp_group_id', 'note']);
  assert.deepEqual(await card('#customerForm').evaluate(f => [...f.querySelectorAll('input,select,textarea')].filter(e => !e.labels?.[0]?.textContent.trim()).map(e => e.name)), [], 'every field says what it is');
  await finish();
  console.log('Four fields are enough, and the rest is one tap away');
}

async function saved() {
  await started();
  await open();
  await field('name').fill('Hemin');
  await field('phone').fill('0750 123 4567');
  // The key "Go" of the phone's keyboard saves as well.
  await field('phone').press('Enter');
  const made = await access();
  assert.equal(made.code, 'GC-1171', 'the number after the newest customer');
  assert.ok(made.password.length >= 12 && /[A-Za-z]/.test(made.password) && /[0-9]/.test(made.password));
  assert.equal(asked.length, 1);
  await close();
  const row = page.locator('#customerRows tr:has([data-customer="' + id(2001) + '"])');
  await row.filter({hasText: 'GC-1171'}).filter({hasText: '123 4567'}).or(row.filter({hasText: '+9647501234567'})).first().waitFor();
  assert.equal(list[0].phone, '+9647501234567');
  await finish();
  console.log('Name and number: the customer has a code, a login and stands in the list');
}

async function refused() {
  await started();
  await open();
  await save().click();
  await problem('ناوی کڕیار بنووسە.');
  assert.equal(await marked(), 'name');
  assert.equal(asked.length, 0, 'nothing is sent without a name');
  await field('name').fill('Hemin');
  assert.equal(await card('[data-customer-problem]').isVisible(), false, 'the message leaves as soon as something is typed');
  assert.equal(await marked(), '');
  await field('phone').fill('0750 123 45');
  await field('city').fill('Koya');
  await save().click();
  await problem('0750 123 4567');
  assert.match(await words(card('[data-customer-problem]')), /ژمارەی مۆبایلەکە تەواو نییە/);
  // In a line from right to left the parts of a number would change their places.
  assert.ok(await card('[data-customer-problem] p').evaluate(p => {
    const at = part => { const r = document.createRange(), text = p.firstChild, i = text.data.indexOf(part); r.setStart(text, i); r.setEnd(text, i + part.length); return r.getBoundingClientRect().left; };
    return at('0750') < at('4567');
  }), 'the number is read as it is dialled');
  assert.equal(await marked(), 'phone');
  assert.deepEqual([await field('name').inputValue(), await field('phone').inputValue(), await field('city').inputValue()], ['Hemin', '0750 123 45', 'Koya'], 'nothing that was typed is lost');
  await field('phone').fill('0750 123 4567');
  await field('gc_code').fill('GC-ABC');
  await save().click();
  await problem('کۆدی GC ژمارەیە، وەک GC-1088.');
  assert.equal(await marked(), 'gc_code');
  await field('gc_code').fill('');
  await card('#customerForm summary').click();
  await field('password').fill('abcdefghijkl');
  // A closed fold never hides the field that has to be corrected.
  await card('#customerForm summary').click();
  await save().click();
  await problem('وشەی نهێنی لانیکەم 12 پیتی دەوێت');
  assert.equal(await marked(), 'password');
  assert.ok(await field('password').isVisible());
  assert.equal(list.length, 3, 'nothing was saved until now');
  await field('password').fill('Hawler2027abc');
  await save().click();
  assert.deepEqual(await access(), {code: 'GC-1171', password: 'Hawler2027abc'});
  assert.equal(list[0].city, 'Koya');
  await finish();
  console.log('What is wrong is said in the form, next to everything that was typed');
}

async function knownCode() {
  await started();
  await open();
  await field('name').fill('Hemin');
  await field('gc_code').fill('1170');
  await save().click();
  await problem('ئەم کۆدە هی کڕیارێکی ترە');
  assert.match(await words(card('[data-customer-problem]')), /GC-1170 · Shilan/);
  assert.equal(await card('[data-customer-anyway]').count(), 0, 'a code belongs to one customer');
  await card('[data-customer-known]').click();
  await page.locator('#gcModalTitle').filter({hasText: 'GC-1170 · Shilan'}).waitFor();
  assert.deepEqual(list.map(c => [c.gc_code, c.name, c.note]), [['GC-1170', 'Shilan', 'Fragile'], ['GC-1169', 'Rebin', undefined], ['GC-1552', 'Aras', undefined]], 'nobody was replaced');
  await finish();
  console.log('A code that belongs to somebody shows that customer');
}

async function knownNumber() {
  await started();
  await open();
  await field('name').fill('Hemin');
  await field('phone').fill('0750 111 2233');
  await save().click();
  await problem('ئەم ژمارەیە بۆ کڕیارێکی تر تۆمار کراوە');
  assert.match(await words(card('[data-customer-problem]')), /GC-1170 · Shilan/);
  await card('[data-customer-anyway]').click();
  assert.equal((await access()).code, 'GC-1171');
  assert.deepEqual(asked.map(a => a.confirmed), [undefined, true]);
  assert.deepEqual(list.map(c => [c.gc_code, c.phone]), [['GC-1171', '+9647501112233'], ['GC-1170', '+9647501112233'], ['GC-1169', null], ['GC-1552', null]]);
  await finish();
  console.log('Two customers can share a number, after a question');
}

async function once() {
  await started();
  await open();
  await field('name').fill('Hemin');
  let go; hold = new Promise(r => { go = r; });
  await save().dblclick();
  await page.waitForFunction(() => document.querySelector('#saveCustomer').disabled);
  assert.equal(await words(save()), 'تۆمار دەکرێت…');
  await field('name').press('Enter');
  go();
  await access();
  assert.equal(asked.length, 1, 'one customer, however often it is tapped');
  await finish();
  console.log('Two taps make one customer');
}

async function noAnswer() {
  await started();
  await open();
  await field('name').fill('Hemin');
  lost = true;
  await save().click();
  await problem('وەڵامی سێرڤەر نەگەیشت');
  assert.equal(await field('name').inputValue(), 'Hemin');
  await save().click();
  await problem('کڕیارێک بەم ناوە چەند خولەکێک لەمەوبەر تۆمار کراوە');
  assert.match(await words(card('[data-customer-problem]')), /GC-1171 · Hemin/);
  await card('[data-customer-known]').click();
  await page.locator('#gcModalTitle').filter({hasText: 'GC-1171 · Hemin'}).waitFor();
  assert.equal(list.length, 4, 'the customer was not made twice');
  await finish();
  console.log('A lost answer does not make a customer twice');
}

async function fromRequest() {
  await started({tab: 'requests'});
  await page.locator('[data-request-account]').click();
  await page.waitForFunction(() => document.querySelector('#customerForm [name=phone]')?.value);
  assert.deepEqual([await field('name').inputValue(), await field('phone').inputValue(), await field('email').inputValue()], ['Hemin', '0750 123 4567', 'hemin@example.invalid']);
  assert.ok(await field('email').isVisible(), 'what was filled in can be seen');
  await save().click();
  await access();
  await close();
  assert.ok(await page.locator('[data-request-id]').first().isVisible(), 'the page of the requests stays open');
  assert.equal(await page.locator('#customerRows').count(), 0);
  await finish();
  console.log('A customer made from a request, and the requests stay open');
}

async function looks() {
  for (const [lang, width, theme] of [['ckb', 320, 'dark'], ['ckb', 390, 'light'], ['ar', 390, 'dark'], ['en', 320, 'light'], ['en', 768, 'dark'], ['ar', 1180, 'light'], ['ckb', 1440, 'dark']]) {
    await started({width});
    await setSiteLanguage(page, lang);
    await page.evaluate(t => { if (document.documentElement.dataset.gcTheme !== t) document.querySelector('button[data-staff-theme]').click(); }, theme);
    const where = lang + ' ' + width + ' ' + theme;
    const check = async name => {
      await page.mouse.move(0, 0);
      await page.waitForFunction(() => !document.querySelector('#gcModal').getAnimations({subtree: true}).some(a => a.effect.getComputedTiming().endTime !== Infinity));
      const bad = await card('.modal').evaluate(el => ({
        spill: [el, ...el.querySelectorAll('*')].filter(e => e.clientWidth > 1 && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).display !== 'inline' && !e.closest('svg') && !e.matches('input,select')).map(e => [e.className || e.tagName, e.scrollWidth, e.clientWidth]),
        small: [...el.querySelectorAll('button,select,input,summary,textarea')].filter(e => e.offsetHeight && e.offsetHeight < 43.5).map(e => [e.name || e.className || e.id, e.offsetHeight]),
        zoom: innerWidth <= 600 ? [...el.querySelectorAll('input,select,textarea')].filter(e => e.offsetHeight && parseFloat(getComputedStyle(e).fontSize) < 16).map(e => e.name) : [],
      }));
      assert.deepEqual(bad, {spill: [], small: [], zoom: []}, where + ' ' + name);
      assert.deepEqual(await page.evaluate(unreadableIn, '#gcModal .modal'), [], where + ' ' + name + ' readable');
      const text = await card('.modal').evaluate(el => {
        const copy = el.cloneNode(true);
        for (const e of copy.querySelectorAll('[translate=no]')) e.remove();
        return copy.textContent + ' ' + [...copy.querySelectorAll('[placeholder],[aria-label]')].map(e => (e.placeholder || '') + ' ' + (e.getAttribute('aria-label') || '')).join(' ');
      });
      if (lang === 'ar') assert.doesNotMatch(text, /[پچڤڕڵۆێەکگژی]/, where + ' ' + name + ' still Kurdish: ' + text.replace(/\s+/g, ' '));
      if (lang === 'en') assert.doesNotMatch(text, /[\u0600-\u06ff]/, where + ' ' + name + ' still Arabic script: ' + text.replace(/\s+/g, ' '));
      if (lang === 'ckb') assert.doesNotMatch(text.replace(/Globall Cloud|WhatsApp/g, ''), /[A-Za-z]{3}/, where + ' ' + name + ' still English: ' + text.replace(/\s+/g, ' '));
      assert.doesNotMatch(text, /[\u0660-\u0669\u06f0-\u06f9]/, where + ' digits');
      if (shots) await page.screenshot({path: shots + '/new-' + name + '-' + lang + '-' + width + '-' + theme + '.png'});
    };
    await open();
    await check('form');
    await card('#customerForm summary').click();
    await check('more');
    await card('#customerForm summary').click();
    await field('name').fill('Hemin');
    await field('phone').fill('0750 111 2233');
    await save().click();
    await card('[data-customer-anyway]').waitFor();
    await check('question');
    for (const [name, value] of [['phone', '12345'], ['gc_code', 'GC-ABC'], ['password', 'short']]) {
      if (name === 'password') await card('#customerForm details').evaluate(e => { e.open = true; });
      await field(name).fill(value);
      await save().click();
      await card('[data-customer-problem]:not([hidden])').waitFor();
      assert.equal(await marked(), name, where);
      await check('wrong-' + name);
      await field(name).fill('');
    }
    await finish();
  }
  console.log('Three languages, two themes, 320 to 1,440 px: nothing spills, everything can be tapped and read');
}

try {
  const only = process.env.GC_ONLY;
  for (const part of [shortForm, saved, refused, knownCode, knownNumber, once, noAnswer, fromRequest, looks]) if (!only || only.split(',').includes(part.name)) await part();
} finally { await browser.close(); }
