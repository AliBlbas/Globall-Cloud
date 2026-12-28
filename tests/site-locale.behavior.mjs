// Verify every message against the production matcher, including the variables
// in full sentences and the source languages of saved system notices.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const read = name => readFileSync(new URL('../app/' + name + '.js', import.meta.url), 'utf8');
const slots = value => [...value.matchAll(/\{(\d+)\}/g)].map(match => Number(match[1])).sort();
const sample = value => value.replace(/\{(\d+)\}/g, (_, n) => 'X' + n + 'Z');
let count = 0;
for (const surface of ['portal', 'staff']) {
  const store = new Map();
  const sandbox = {
    document: { documentElement: {}, nodeType: 9, addEventListener() {}, querySelectorAll() { return []; }, querySelector() { return null; } },
    localStorage: { getItem: key => store.get(key), setItem: (key, value) => store.set(key, value) },
    MutationObserver: class { observe() {} }, Event: class {}, CustomEvent: class {},
    addEventListener() {}, dispatchEvent() {},
  };
  sandbox.window = sandbox;
  runInNewContext(read('site-locale'), sandbox);
  const api = sandbox.GCLocale;
  const entries = [], unique = new Set();
  const register = (rows, options) => {
    api.register(rows, options);
    for (const row of rows) entries.push({ row, multilingual: options?.multilingual });
  };
  runInNewContext(read('messages-' + surface), { window: { GCLocale: { register } } });
  assert.ok(entries.length > 0);
  // Some short words have a message of their own with a separator ("کارتۆن ·").
  const own = new Set(entries.flatMap(({ row, multilingual }) => multilingual ? row : [row[0]]).map(text => text.trim()));
  for (const { row, multilingual } of entries) {
    const [key, ar, en, ckb = key] = row;
    assert.ok(!unique.has(key), 'Duplicate UI message: ' + key);
    unique.add(key);
    assert.doesNotMatch(en, /[\u0600-\u06ff]/, key);
    // The institute next to the Erbil office keeps its own name, گەشە, as on the invoices.
    assert.doesNotMatch(ar.replace('معهد گەشە', ''), /[پچڤڕڵۆێەکگژی]/, key);
    const ids = slots(key);
    assert.deepEqual(ids, ids.map((_, i) => i), key);
    for (const [code, target] of Object.entries({ en, ar, ckb })) {
      assert.ok(target.trim());
      assert.doesNotMatch(target, /[<>]/);
      assert.deepEqual(slots(target), ids, key);
      for (const source of multilingual ? [ckb, ar, en] : [key]) {
        assert.equal(api.text(sample(source), code).trim(), sample(target).trim(), code + ' · ' + source);
        // A title such as "Loading history · 54" has the number in an element of its own, so the words
        // arrive with a loose separator. They must read like the message, not like a part of another one.
        const plain = source.trim();
        if (/^·|·$/.test(plain)) continue;
        if (!own.has(plain + ' ·')) assert.equal(api.text(sample(source) + ' · ', code).trim(), sample(target).trim() + ' ·', code + ' · before a separator · ' + source);
        if (!own.has('· ' + plain)) assert.equal(api.text(' · ' + sample(source), code).trim(), '· ' + sample(target).trim(), code + ' · after a separator · ' + source);
      }
    }
    count++;
  }
  if (surface === 'portal') {
    // Text added to these pages stays Sorani for Arabic and English visitors
    // until messages-portal.js has a row for it. This only warns: pages are
    // edited directly on Product, and a missing translation must not stop a deploy.
    for (const page of ['index.html', '404.html']) {
      const html = readFileSync(new URL('../' + page, import.meta.url), 'utf8');
      const blank = part => part.replace(/[^\n]/g, ' ');
      const visible = html.replace(/<!--[\s\S]*?-->/g, blank)
        .replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/g, blank)
        .replace(/<([a-z]+)\b[^>]*translate="no"[^>]*>[\s\S]*?<\/\1>/g, blank);
      for (const match of visible.matchAll(/>([^<]+)<|\b(?:aria-label|placeholder|title|alt|data-label|data-heading)="([^"]+)"/g)) {
        const source = (match[1] ?? match[2]).replaceAll('&amp;', '&').trim();
        // Language names stay in their own language.
        if (!/[\u0600-\u06ff]/.test(source) || ['کوردی', 'العربية'].includes(source)) continue;
        if (api.text(source, 'ar') !== source && !/[\u0600-\u06ff]/.test(api.text(source, 'en'))) continue;
        const line = visible.slice(0, match.index + match[0].indexOf(match[1] ?? match[2])).split('\n').length;
        const notice = 'No Arabic/English version in app/messages-portal.js: ' + source;
        console.log(process.env.GITHUB_ACTIONS ? `::warning file=${page},line=${line}::${notice}` : `  ! ${page}:${line} ${notice}`);
      }
    }
  }
  if (surface === 'staff') {
    // The boot loader fetches static dependencies. These are never uploads.
    const asset = '/staff-os-v5-20261017.js?v=1';
    for (const [source, en] of [
      ['کاتی بارکردنی فایل تەواو بوو', 'File load timed out'],
      ['فایل بارکرا بەڵام خزمەتگوزاری چالاک نەبوو', 'The file loaded but the service did not start'],
      ['نەتوانرا فایل باربکرێت', 'Could not load the file'],
    ]) assert.equal(api.text(source + ': ' + asset, 'en'), en + ': ' + asset);
  }
  assert.equal(api.useProfile('unknown', 'ar'), 'ar');
  assert.equal(api.hasChoice, false);
  api.set('en');
  assert.equal(api.useProfile('ckb'), 'en');
  assert.equal(api.hasChoice, true);
  assert.equal(api.dir, 'ltr');
  assert.equal(store.get('gc-site-language'), 'en');
  api.set('invalid');
  assert.equal(api.lang, 'en');
  assert.equal(api.text('INV-2026-0157 · 1,340.58 USD'), 'INV-2026-0157 · 1,340.58 USD');
  assert.equal(api.text('کارتۆن: 3\nکێش: 5.5 kg'), surface === 'staff' ? 'Cartons: 3\nWeight: 5.5 kg' : 'Cartons: 3\nWeight 5.5 kg');
}
console.log(`Verified ${count} site messages in Sorani, Arabic and English.`);
