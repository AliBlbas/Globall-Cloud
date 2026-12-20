// A page can load the messages of one language at a time (scripts/locale-split.mjs).
// Switching to another language then loads its file once, and switches only when the
// messages are there: the page never shows a language it cannot translate.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const siteLocale = readFileSync(new URL('../app/site-locale.js', import.meta.url), 'utf8');
const FILES = {
  'data-gc-messages-ckb': '/app/messages-staff-ckb.js?v=c1',
  'data-gc-messages-ar': '/app/messages-staff-ar.js?v=a1',
  'data-gc-messages-en': '/app/messages-staff-en.js?v=e1',
};
const full = [
  ['سڵاو', 'مرحبا', 'Hello'],
  ['Finance', 'المالية', 'Finance', 'دارایی'],
  ['{0} پارسێل', '{0} طرود', '{0} parcels'],
];
const rows = {
  ckb: [['Finance', 'دارایی']],
  ar: [['سڵاو', 'مرحبا'], ['Finance', 'المالية'], ['{0} پارسێل', '{0} طرود']],
  en: [['سڵاو', 'Hello'], ['Finance', 'Finance'], ['{0} پارسێل', '{0} parcels']],
};

// A browser page with just enough DOM for the language runtime.
function page({ stored, files = false, queued } = {}) {
  const store = new Map(stored ? [['gc-site-language', stored]] : []);
  const events = [];
  const scripts = [];
  const selects = [];
  const element = () => ({
    attributes: {},
    setAttribute(name, value) { this.attributes[name] = String(value); },
    getAttribute(name) { return this.attributes[name] ?? null; },
    remove() { this.removed = true; },
  });
  const tag = files ? { getAttribute: (name) => FILES[name] ?? null } : null;
  const document = {
    documentElement: {}, nodeType: 9, head: { appendChild: (script) => { scripts.push(script); return script; } },
    addEventListener() {},
    querySelectorAll: () => selects,
    querySelector: (selector) => (selector.startsWith('script[data-gc-messages-ckb]') ? tag : null),
    createElement: () => element(),
  };
  const sandbox = {
    document, URL, location: { href: 'https://globallcloud.com/staff', origin: 'https://globallcloud.com' },
    localStorage: { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) },
    MutationObserver: class { observe() {} },
    Event: class { constructor(type) { this.type = type; } },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    addEventListener() {}, dispatchEvent: (event) => { events.push(event); return true; },
  };
  sandbox.window = sandbox;
  if (queued) sandbox.GCLocaleRows = queued;
  runInNewContext(siteLocale, sandbox);
  const api = sandbox.GCLocale;
  const changes = () => events.filter((event) => event.type === 'gc:languagechange').map((event) => event.detail.lang);
  // What a messages file does when it runs: register its rows, then the browser fires load.
  const arrive = (script, code) => { api.register(rows[code], { lang: code }); script.onload(); };
  return { api, store, scripts, selects, changes, arrive };
}

// A failed or finished file is handled in a promise continuation.
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
let passed = 0;
async function check(name, run) {
  await run();
  passed += 1;
  console.log(`✓ ${name}`);
}

await check('a page that loads every language at once still switches at once', async () => {
  const { api, scripts, changes } = page();
  api.register(full);
  const switching = api.set('en');
  assert.equal(api.lang, 'en');
  assert.equal(await switching, 'en');
  assert.equal(api.text('سڵاو'), 'Hello');
  assert.equal(api.text('3 پارسێل'), '3 parcels');
  assert.equal(api.text('Finance', 'ckb'), 'دارایی');
  assert.deepEqual(changes(), ['en']);
  assert.equal(scripts.length, 0);
});

await check('messages that ran before the runtime are registered when it starts', async () => {
  const { api, scripts } = page({ files: true, queued: [[rows.ckb, { lang: 'ckb' }]] });
  assert.equal(api.lang, 'ckb');
  assert.equal(api.hasMessages, true);
  assert.equal(api.text('Finance'), 'دارایی');
  assert.equal(api.text('سڵاو'), 'سڵاو');
  assert.equal(scripts.length, 0, 'the page already asked for the chosen language');
});

await check('switching loads the new language once and switches when its messages are there', async () => {
  const { api, store, scripts, changes, arrive } = page({ files: true });
  api.register(rows.ckb, { lang: 'ckb' });
  const switching = api.set('en');
  assert.equal(api.lang, 'ckb', 'the page keeps its language while the file loads');
  assert.equal(store.get('gc-site-language'), 'en', 'the choice is saved at once');
  assert.equal(scripts.length, 1);
  assert.equal(scripts[0].src, 'https://globallcloud.com/app/messages-staff-en.js?v=e1');
  assert.deepEqual(changes(), []);
  arrive(scripts[0], 'en');
  assert.equal(await switching, 'en');
  assert.equal(api.lang, 'en');
  assert.deepEqual(changes(), ['en']);
  assert.equal(api.text('سڵاو'), 'Hello');
  assert.equal(api.text('3 پارسێل'), '3 parcels');
  const back = api.set('ckb');
  assert.equal(api.lang, 'ckb', 'a language that is already loaded switches at once');
  assert.equal(await back, 'ckb');
  assert.equal(api.text('Finance'), 'دارایی');
  assert.equal(scripts.length, 1, 'no second download');
  assert.deepEqual(changes(), ['en', 'ckb']);
});

await check('a file that fails is asked once more; if it fails again the page keeps its language', async () => {
  const { api, scripts, selects, changes, arrive } = page({ files: true });
  const select = { value: 'ckb', hasAttribute: () => false };
  selects.push(select);
  api.register(rows.ckb, { lang: 'ckb' });
  const switching = api.set('ar');
  assert.equal(select.value, 'ar', 'the picker shows the choice while it loads');
  scripts[0].onerror();
  await settle();
  assert.equal(scripts.length, 2);
  assert.equal(scripts[0].removed, true);
  assert.equal(scripts[1].src, 'https://globallcloud.com/app/messages-staff-ar.js?v=a1&gc_asset_retry=1');
  scripts[1].onerror();
  assert.equal(await switching, 'ckb');
  assert.equal(api.lang, 'ckb');
  assert.equal(select.value, 'ckb', 'the picker shows the language the page is in');
  assert.deepEqual(changes(), []);
  assert.equal(api.text('سڵاو', 'ar'), 'سڵاو', 'a language that is not loaded leaves text as it is');
  const again = api.set('ar');
  assert.equal(scripts.length, 3, 'a later choice tries again');
  arrive(scripts[2], 'ar');
  assert.equal(await again, 'ar');
  assert.equal(api.text('سڵاو'), 'مرحبا');
});

await check('a file that loads without its messages counts as failed', async () => {
  const { api, scripts, arrive } = page({ files: true });
  api.register(rows.ckb, { lang: 'ckb' });
  const switching = api.set('en');
  scripts[0].onload();
  await settle();
  assert.equal(scripts.length, 2);
  assert.match(scripts[1].src, /gc_asset_retry=1$/);
  arrive(scripts[1], 'en');
  assert.equal(await switching, 'en');
});

await check('a newer choice wins over a file still loading', async () => {
  const { api, scripts, changes, arrive } = page({ files: true });
  api.register(rows.ckb, { lang: 'ckb' });
  const first = api.set('en');
  const second = api.set('ckb');
  assert.equal(await second, 'ckb');
  arrive(scripts[0], 'en');
  assert.equal(await first, 'ckb');
  assert.equal(api.lang, 'ckb');
  assert.deepEqual(changes(), []);
});

await check('a profile language loads its file and then applies, unless the visitor chose one', async () => {
  const { api, scripts, arrive } = page({ files: true });
  api.register(rows.ckb, { lang: 'ckb' });
  assert.equal(api.useProfile('en'), 'ckb', 'the language in effect is returned');
  assert.equal(scripts.length, 1);
  arrive(scripts[0], 'en');
  await settle();
  assert.equal(api.lang, 'en');
  assert.equal(api.hasChoice, false);
});

await check('the page has its messages only when the language it shows is loaded', async () => {
  const { api, scripts } = page({ files: true, stored: 'en' });
  assert.equal(api.lang, 'en');
  assert.equal(api.hasMessages, false);
  api.register(rows.ckb, { lang: 'ckb' });
  assert.equal(api.hasMessages, false);
  api.register(rows.en, { lang: 'en' });
  assert.equal(api.hasMessages, true);
  assert.equal(api.text('سڵاو'), 'Hello');
  assert.equal(scripts.length, 0);
});

await check('recovery asks once for the shown language with the retry mark', async () => {
  const { api, scripts, arrive } = page({ files: true, stored: 'ar' });
  const restoring = api.restore();
  assert.equal(scripts.length, 1);
  assert.equal(scripts[0].src, 'https://globallcloud.com/app/messages-staff-ar.js?v=a1&gc_asset_retry=1');
  arrive(scripts[0], 'ar');
  assert.equal(await restoring, true);
  assert.equal(api.hasMessages, true);
  assert.equal(api.text('سڵاو'), 'مرحبا');
});

console.log(`✓ ${passed} one-language message checks passed.`);
