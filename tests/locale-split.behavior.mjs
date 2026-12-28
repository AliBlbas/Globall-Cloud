// The build splits the Staff messages into one file per language (scripts/locale-split.mjs).
// A page that loads one of them must translate every text exactly as the whole file does.
import assert from 'node:assert/strict';
import { restoreToolTags } from './harness/tool-tags.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { LANGUAGES, messagesScript, readCatalogue, splitCatalogue, useLanguageFiles } from '../scripts/locale-split.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');
const FILES = { ckb: '/app/messages-staff-ckb.js', ar: '/app/messages-staff-ar.js', en: '/app/messages-staff-en.js' };

let passed = 0;
async function check(name, run) {
  await run();
  passed += 1;
  console.log(`✓ ${name}`);
}

// The language runtime, as a page without the split or with one language per file has it.
function runtime() {
  const sandbox = {
    document: { documentElement: {}, nodeType: 9, addEventListener() {}, querySelectorAll() { return []; }, querySelector() { return null; } },
    localStorage: { getItem: () => null, setItem() {} }, URL, location: { href: 'https://globallcloud.com/staff', origin: 'https://globallcloud.com' },
    MutationObserver: class { observe() {} }, Event: class {}, CustomEvent: class {}, addEventListener() {}, dispatchEvent() {},
  };
  sandbox.window = sandbox;
  runInNewContext(read('app/site-locale.js'), sandbox);
  return sandbox.GCLocale;
}

await check('the catalogue is read as the browser runs it, and anything the split cannot reproduce stops the build', () => {
  assert.deepEqual(readCatalogue('// note\nwindow.GCLocale?.register([\n  ["a", "b", "c"],\n  ["d", "e", "f", "g"],\n]);\n', '/m.js'),
    [['a', 'b', 'c'], ['d', 'e', 'f', 'g']]);
  assert.deepEqual(readCatalogue('window.GCLocale?.register([["a","b","c"]]);\nwindow.GCLocale?.register([["d","e","f"]]);', '/m.js'),
    [['a', 'b', 'c'], ['d', 'e', 'f']], 'later calls add their rows in order');
  for (const [label, text, message] of [
    ['no messages', '// empty', /\/m\.js registers no messages/],
    ['messages in every source language', 'window.GCLocale?.register([["a","b","c"]], { multilingual: true });', /\/m\.js: only rows without options can be split/],
    ['a row with two fields', 'window.GCLocale?.register([["a","b"]]);', /\/m\.js row 1: expected 3 or 4 texts/],
    ['a row with an empty text', 'window.GCLocale?.register([["a","","c"]]);', /\/m\.js row 1: expected 3 or 4 texts/],
    ['a row that is not text', 'window.GCLocale?.register([["a",2,"c"]]);', /\/m\.js row 1: expected 3 or 4 texts/],
    ['a script that fails', 'window.GCLocale.missing();', /\/m\.js could not be read/],
  ]) assert.throws(() => readCatalogue(text, '/m.js'), message, label);
});

await check('each language gets its rows; Sorani keeps only what changes text, and what keeps matching the same', () => {
  const rows = [
    ['سڵاو', 'مرحبا', 'Hello'],
    ['Finance', 'المالية', 'Finance', 'دارایی'],
    ['کۆگای Finance', 'مستودع المالية', 'Finance store'],
    ['ئەمڕۆ — دوێنێ', 'اليوم — أمس', 'Today — yesterday'],
    ['{0} پارسێل', '{0} طرود', '{0} parcels'],
    ['Loaded {0}', 'تم تحميل {0}', 'Loaded {0}', 'بارکرا {0}'],
    ['Loaded بار', 'حمولة محملة', 'Loaded cargo'],
  ];
  const split = splitCatalogue(rows);
  assert.deepEqual(Object.keys(split), LANGUAGES);
  assert.deepEqual(split.ar, rows.map(([source, ar]) => [source, ar]));
  assert.deepEqual(split.en, rows.map(([source, , en]) => [source, en]));
  assert.deepEqual(split.ckb, [
    ['Finance', 'دارایی'],
    ['کۆگای Finance'],
    ['ئەمڕۆ — دوێنێ'],
    ['Loaded {0}', 'بارکرا {0}'],
    ['Loaded بار'],
  ]);
});

await check('a language file registers its rows, or leaves them for the runtime if it runs first', () => {
  const rows = [['Finance', 'دارایی'], ['کۆگای Finance']];
  const script = messagesScript(rows, 'ckb', '/app/messages-staff.js');
  assert.match(script, /^\/\/ Generated from \/app\/messages-staff\.js by scripts\/locale-split\.mjs/);
  const calls = [];
  runInNewContext(script, { window: { GCLocale: { register: (...args) => calls.push(args) } } });
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [[rows, { lang: 'ckb' }]]);
  const early = { window: {} };
  runInNewContext(script, early);
  assert.deepEqual(JSON.parse(JSON.stringify(early.window.GCLocaleRows)), [[rows, { lang: 'ckb' }]]);
  assert.throws(() => messagesScript(rows, 'fr', '/m.js'), /unknown language fr/);
});

await check('the page loads its messages through the loader, which names a file per language', () => {
  const page = '<head>\n  <script src="/app/site-locale.js?v=1" defer></script>\n  <script src="/app/messages-staff.js?v=2" defer></script>\n  <script src="/x.js" defer></script>\n</head>';
  assert.equal(useLanguageFiles(page, { catalogue: '/app/messages-staff.js', files: FILES }),
    '<head>\n  <script src="/app/site-locale.js?v=1" defer></script>\n' +
    '  <script src="/app/messages-loader.js?v=locale" data-gc-messages-ckb="/app/messages-staff-ckb.js?v=locale" data-gc-messages-ar="/app/messages-staff-ar.js?v=locale" data-gc-messages-en="/app/messages-staff-en.js?v=locale"></script>\n' +
    '  <script src="/x.js" defer></script>\n</head>');
  assert.throws(() => useLanguageFiles('<head></head>', { catalogue: '/app/messages-staff.js', files: FILES }), /loads \/app\/messages-staff\.js 0 times/);
  assert.throws(() => useLanguageFiles(page + page, { catalogue: '/app/messages-staff.js', files: FILES }), /loads \/app\/messages-staff\.js 2 times/);
});

await check('the loader writes the deferred script of the saved language while the page is read', () => {
  const loader = read('app/messages-loader.js');
  const names = { 'data-gc-messages-ckb': '/app/messages-staff-ckb.js?v=1', 'data-gc-messages-ar': '/app/messages-staff-ar.js?v=2', 'data-gc-messages-en': '/app/messages-staff-en.js?v=3' };
  const run = ({ stored = null, blocked = false, readyState = 'loading', attributes = names } = {}) => {
    const written = [];
    const sandbox = {
      document: { readyState, currentScript: { getAttribute: (name) => attributes[name] ?? null }, write: (html) => written.push(html) },
      localStorage: { getItem: (key) => { if (blocked) throw new Error('blocked'); return key === 'gc-site-language' ? stored : null; } },
    };
    sandbox.window = sandbox;
    runInNewContext(loader, sandbox);
    return written;
  };
  const tag = (code, src) => `<script src="${src}" defer data-gc-messages="${code}"></script>`;
  assert.deepEqual(run(), [tag('ckb', names['data-gc-messages-ckb'])]);
  assert.deepEqual(run({ stored: 'ar' }), [tag('ar', names['data-gc-messages-ar'])]);
  assert.deepEqual(run({ stored: 'en' }), [tag('en', names['data-gc-messages-en'])]);
  assert.deepEqual(run({ stored: 'fr' }), [tag('ckb', names['data-gc-messages-ckb'])]);
  assert.deepEqual(run({ blocked: true }), [tag('ckb', names['data-gc-messages-ckb'])]);
  assert.deepEqual(run({ readyState: 'interactive' }), [], 'after the page is read, writing would replace it');
  for (const src of ['https://example.com/app/messages-staff-ckb.js?v=1', '/app/messages-staff-ckb.js?v=1"><script>', '/app/other.js?v=1', '/app/messages-staff-ckb.js']) {
    assert.deepEqual(run({ attributes: { ...names, 'data-gc-messages-ckb': src } }), [], src);
  }
});

// Every text of the catalogue and the shapes the matcher takes apart: joined with
// separators, numbered, with icons, arrows, dates and isolates.
function corpus(rows, extra) {
  const strings = new Set(extra);
  const sample = (value) => value.replace(/\{(\d+)\}/g, (_, n) => `X${n}Z`);
  const fields = rows.flat().map(sample);
  for (const value of rows.flat()) { strings.add(value); strings.add(sample(value)); }
  fields.forEach((value, i) => {
    const next = fields[(i * 7 + 3) % fields.length];
    for (const shape of [`${value} 7`, `${value} · ${next}`, `${value} — ${next}`, `${value} (1,2)`]) strings.add(shape);
  });
  let seed = 11;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const pick = () => fields[Math.floor(random() * fields.length)];
  for (let i = 0; i < 2500; i += 1) {
    const [a, b] = [pick(), pick()];
    for (const shape of [`${a}: ${b}`, `→ ${a}`, `· ${a}`, `${a} ·`, `🚚 ${a}`, `\u2068${a}\u2069`, `${a} — Globall Cloud Staff`,
      `${(i % 28) + 1} ئایار 2026 · ${a}`, `${a}\n${b}`, `  ${a} `]) strings.add(shape);
  }
  return [...strings];
}

await check('one language per file translates every text of the Staff catalogue exactly as the whole file does', () => {
  const rows = readCatalogue(read('app/messages-staff.js'), '/app/messages-staff.js');
  const whole = runtime();
  whole.register(rows);
  const split = runtime();
  const parts = splitCatalogue(rows);
  for (const code of LANGUAGES) split.register(parts[code], { lang: code });
  const staff = read('staff-os-v5.html');
  const page = [...staff.matchAll(/>([^<>]+)</g)].map((match) => match[1])
    .concat([...staff.matchAll(/(?:title|placeholder|aria-label|alt|content)="([^"]+)"/g)].map((match) => match[1]));
  const strings = corpus(rows, page);
  for (const value of strings) {
    for (const code of LANGUAGES) assert.equal(split.text(value, code), whole.text(value, code), `${code}: ${JSON.stringify(value)}`);
  }
  assert.ok(strings.length > 30000, `${strings.length} texts in 3 languages`);
  assert.ok(parts.ckb.length < rows.length / 3, `Sorani needs ${parts.ckb.length} of ${rows.length} rows`);
});

// The real build, run in a scratch copy so the repository's public/ is untouched.
function build(environment = {}) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'gc-locale-'));
  for (const entry of fs.readdirSync(ROOT)) {
    if (['public', 'Build', 'node_modules', '.git'].includes(entry)) continue;
    fs.symlinkSync(path.join(ROOT, entry), path.join(work, entry));
  }
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/cloudflare-build.mjs')], { cwd: work, stdio: 'pipe', env: { ...process.env, ...environment } });
  return work;
}
// One default build serves the checks that read it; it is removed when the run ends.
let defaultBuild;
const builtSite = () => (defaultBuild ??= build());
process.on('exit', () => { if (defaultBuild) fs.rmSync(defaultBuild, { recursive: true, force: true }); });
const stylesheets = (html) => html.replace(/\s*<link rel="stylesheet"[^>]*>/g, '');
const versionless = (html) => html.replace(/\?v=[A-Za-z0-9._-]+/g, '?v=');

await check('the real Staff page loads the messages of one language from fingerprinted files', () => {
  const work = builtSite();
  {
    const out = path.join(work, 'public');
    const source = read('staff-os-v5.html');
    const built = fs.readFileSync(path.join(out, 'staff-os-v5.html'), 'utf8');
    const versions = JSON.parse(fs.readFileSync(path.join(out, 'asset-versions.json'), 'utf8'));
    const loader = built.match(/<script src="\/app\/messages-loader\.js\?v=([^"]+)" data-gc-messages-ckb="([^"]+)" data-gc-messages-ar="([^"]+)" data-gc-messages-en="([^"]+)"><\/script>/);
    assert.ok(loader, 'the page loads the messages loader');
    assert.equal(loader[1], versions['/app/messages-loader.js']);
    assert.ok(!built.includes('/app/messages-staff.js?v='), 'the page no longer loads every language');
    const rows = readCatalogue(fs.readFileSync(path.join(out, 'app/messages-staff.js'), 'utf8'), '/app/messages-staff.js');
    const parts = splitCatalogue(rows);
    LANGUAGES.forEach((code, i) => {
      const [file, version] = loader[i + 2].split('?v=');
      assert.equal(file, FILES[code]);
      assert.equal(version, versions[file], `${file} is named by its fingerprint`);
      const calls = [];
      runInNewContext(fs.readFileSync(path.join(out, file.slice(1)), 'utf8'), { window: { GCLocale: { register: (...args) => calls.push(args) } } });
      assert.deepEqual(JSON.parse(JSON.stringify(calls)), [[parts[code], { lang: code }]], `${file} registers the ${code} rows`);
    });
    const restored = restoreToolTags(built).replace(loader[0], '<script src="/app/messages-staff.js?v=" defer></script>');
    assert.equal(versionless(stylesheets(restored)), versionless(stylesheets(source)), 'nothing else on the page changes');
    assert.ok(fs.existsSync(path.join(out, 'app/messages-staff.js')), 'the whole catalogue is still published');
    assert.equal(fs.readFileSync(path.join(work, 'Build', 'staff-os-v5.html'), 'utf8'), built, 'the legacy Build copy matches public');
    const sizes = Object.fromEntries(LANGUAGES.map((code) => [code, fs.statSync(path.join(out, FILES[code].slice(1))).size]));
    const whole = fs.statSync(path.join(out, 'app/messages-staff.js')).size;
    assert.ok(sizes.ckb < whole / 5 && sizes.ar < whole * 0.75 && sizes.en < whole * 0.7, `bytes: ${JSON.stringify(sizes)} of ${whole}`);
  }
});

// The loader stops the page from being read until it arrives, so it must not wait behind
// the big script preloads or the stylesheets: it is the first file the head asks for,
// after the language runtime.
await check('the Staff page asks for its messages loader before the preloads and the stylesheets', () => {
  const built = fs.readFileSync(path.join(builtSite(), 'public', 'staff-os-v5.html'), 'utf8');
  const head = built.slice(0, built.indexOf('</head>'));
  const at = (pattern) => head.search(pattern);
  const runtime = at(/<script src="\/app\/site-locale\.js\?v=[^"]+" defer><\/script>/);
  const loader = at(/<script src="\/app\/messages-loader\.js\?v=/);
  assert.ok(runtime > 0 && loader > runtime, 'the language runtime comes first, then its loader');
  assert.equal(head.slice(0, runtime).search(/<script|<link rel="(?:preload|stylesheet|modulepreload)"/), -1, 'nothing is requested before the language runtime');
  const preload = at(/<link rel="(?:preload|modulepreload)"/);
  const stylesheet = at(/<link rel="stylesheet"/);
  assert.ok(preload > loader, 'the preloads come after the loader');
  assert.ok(stylesheet > loader, 'the stylesheets come after the loader');
});

await check('GC_LOCALE_SPLIT=off builds the page with the whole catalogue', () => {
  const work = build({ GC_LOCALE_SPLIT: 'off' });
  try {
    const out = path.join(work, 'public');
    const built = fs.readFileSync(path.join(out, 'staff-os-v5.html'), 'utf8');
    assert.match(built, /<script src="\/app\/messages-staff\.js\?v=[0-9a-f]{16}" defer><\/script>/);
    assert.ok(!built.includes('messages-loader'));
    for (const file of Object.values(FILES)) assert.ok(!fs.existsSync(path.join(out, file.slice(1))), `${file} is not built`);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
});

console.log(`✓ ${passed} language split checks passed: one language per download, the same text.`);
