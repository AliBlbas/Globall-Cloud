// Fewer stylesheet downloads without changing a single rule.
// The build joins adjacent Staff stylesheets into bundles in the same cascade
// order, and keeps every stylesheet that a script looks up by name on its own.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { restoreToolTags } from './harness/tool-tags.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundleStylesheets, checkStylesheet, minifyStylesheet } from '../scripts/css-bundles.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let passed = 0;
const check = async (label, run) => { await run(); passed += 1; console.log(`✓ ${label}`); };
const link = (file, extra = '') => `<link rel="stylesheet" href="${file}?v=1"${extra}>`;
const bundleLink = (n, files) => `<link rel="stylesheet" href="/bundles/staff-${n}.css?v=bundle" data-gc-css-bundle="${files.join(' ')}">`;
const keep = (text) => text;
const anyCss = () => '.x{color:red}';

await check('adjacent stylesheets become one bundle, in place and in the same order', () => {
  const html = [
    '<head>',
    link('/vendor/fonts/font.css'),
    link('/a.css'),
    link('/b.css', ' data-gc-b="1"'),
    '<script src="/x.js?v=1" defer></script>',
    link('/c.css'),
    '<style id="inline">.z{color:blue}</style>',
    link('/d.css'),
    '<meta name="color-scheme" content="dark light">',
    '<!-- a note -->',
    link('/e.css'),
    link('/named.css'),
    link('/f.css'),
    '</head><body>',
    link('/g.css'),
    link('/h.css'),
    '</body>',
  ].join('\n');
  const result = bundleStylesheets(html, { page: 'staff', read: anyCss, minify: keep, scripts: "loadStyle('/named.css')" });
  assert.deepEqual(result.bundles.map((bundle) => [bundle.path, bundle.files]), [
    ['/bundles/staff-1.css', ['/a.css', '/b.css', '/c.css']],
    ['/bundles/staff-2.css', ['/d.css', '/e.css']],
    ['/bundles/staff-3.css', ['/g.css', '/h.css']],
  ]);
  assert.equal(result.html, [
    '<head>',
    link('/vendor/fonts/font.css'),
    bundleLink(1, ['/a.css', '/b.css', '/c.css']),
    '<script src="/x.js?v=1" defer></script>',
    '<style id="inline">.z{color:blue}</style>',
    bundleLink(2, ['/d.css', '/e.css']),
    '<meta name="color-scheme" content="dark light">',
    '<!-- a note -->',
    link('/named.css'),
    link('/f.css'),
    '</head><body>',
    bundleLink(3, ['/g.css', '/h.css']),
    '</body>',
  ].join('\n'));
});

await check('a stylesheet a script names keeps its own link, also by file name alone or from the page itself', () => {
  const html = [
    link('/a.css'), link('/b.css'),
    link('/app/by-name.css'),
    link('/c.css'), link('/d.css'),
    link('/inline-named.css'),
    link('/e.css'), link('/f.css'),
    link('/old-d.css'), link('/g.css'),
    '<script>document.querySelector(\'link[href*="inline-named.css"]\')</script>',
  ].join('\n');
  const result = bundleStylesheets(html, { page: 'p', read: anyCss, minify: keep, scripts: "find('by-name.css'); load(\"/old-d.css\")" });
  assert.deepEqual(result.bundles.map((bundle) => bundle.files), [['/a.css', '/b.css'], ['/c.css', '/d.css'], ['/e.css', '/f.css']]);
  for (const kept of [link('/app/by-name.css'), link('/inline-named.css'), link('/old-d.css'), link('/g.css')]) {
    assert.ok(result.html.includes(kept), `${kept} keeps its own link`);
  }
});

await check('a classic or inline script, an unusual link or any other element ends a bundle', () => {
  const html = [
    link('/a.css'), link('/b.css'),
    '<script src="/blocking.js?v=1"></script>',
    link('/c.css'), link('/d.css'),
    '<script>window.ready = true</script>',
    link('/e.css'), link('/f.css'),
    '<link rel="stylesheet" href="/print.css?v=1" media="print">',
    link('/g.css'), link('/h.css'),
    '<link rel="stylesheet" href="/unversioned.css">',
    link('/i.css'), link('/j.css'),
    '<div></div>',
    link('/k.css'), link('/l.css'),
    '<link rel="preload" as="script" href="/p.js">',
    link('/m.css'), link('/n.css'),
    '<link rel="stylesheet" href="https://cdn.example/x.css?v=1">',
    link('/o.css'), link('/p.css'),
  ].join('\n');
  const result = bundleStylesheets(html, { page: 'p', read: anyCss, minify: keep });
  assert.deepEqual(result.bundles.map((bundle) => bundle.files), [
    ['/a.css', '/b.css'], ['/c.css', '/d.css'], ['/e.css', '/f.css'], ['/g.css', '/h.css'],
    ['/i.css', '/j.css'], ['/k.css', '/l.css'], ['/m.css', '/n.css'], ['/o.css', '/p.css'],
  ]);
  for (const kept of ['<script src="/blocking.js?v=1"></script>', '<script>window.ready = true</script>',
    '<link rel="stylesheet" href="/print.css?v=1" media="print">', '<link rel="stylesheet" href="/unversioned.css">',
    '<div></div>', '<link rel="preload" as="script" href="/p.js">', '<link rel="stylesheet" href="https://cdn.example/x.css?v=1">']) {
    assert.ok(result.html.includes(kept), `${kept} stays where it was`);
  }
});

await check('a page with nothing to join is returned unchanged', () => {
  const html = `<head>${link('/a.css')}<style>.b{}</style>${link('/c.css')}</head>`;
  const result = bundleStylesheets(html, { page: 'p', read: anyCss, minify: keep });
  assert.equal(result.html, html);
  assert.deepEqual(result.bundles, []);
});

await check('a bundle holds each file, minified, in order, one file per line', () => {
  const sources = { '/a.css': ' .a { color : red } ', '/b.css': '.b{}' };
  const result = bundleStylesheets(link('/a.css') + link('/b.css'), {
    page: 'p', read: (file) => sources[file], minify: (text, file) => `/*${file}*/${text.trim()}`,
  });
  assert.equal(result.bundles[0].content, '/*/a.css*/.a { color : red }\n/*/b.css*/.b{}\n');
});

await check('a missing or unsafe stylesheet stops the build and names the file', () => {
  const options = { page: 'p', minify: keep };
  assert.throws(() => bundleStylesheets(link('/a.css') + link('/gone.css'), { ...options, read: (file) => (file === '/a.css' ? '.a{}' : undefined) }), /\/gone\.css/);
  assert.throws(() => bundleStylesheets(link('/a.css') + link('/open.css'), { ...options, read: (file) => (file === '/a.css' ? '.a{}' : '.b{color:red') }), /\/open\.css/);
});

await check('a stylesheet that could change meaning when joined to the next one is refused', () => {
  const refused = [
    ['an unclosed block', '.a{color:red', /not closed/],
    ['an extra closing brace', '.a{}}', /unmatched/],
    ['an unclosed comment', '.a{} /* note', /comment/],
    ['an unclosed string', '.a{content:"x}', /string/],
    ['a selector after the last rule', '.a{} .b', /after the last rule/],
    ['a stray semicolon', '.a{};', /stray/],
    ['an @import', '@import url(/x.css);', /@import/],
    ['an @charset', '@charset "utf-8";', /@charset/],
    ['an @namespace', '@namespace svg url(http://www.w3.org/2000/svg);', /@namespace/],
    ['a relative url', '.a{background:url(img/x.png)}', /relative url/],
    ['a quoted relative url', '.a{background:url("../x.png")}', /relative url/],
  ];
  for (const [label, css, reason] of refused) {
    assert.throws(() => checkStylesheet('/t.css', css), (error) => reason.test(error.message) && error.message.includes('/t.css'), label);
  }
  const accepted = [
    '.a{background:url(/x.png)}.b{background:url("data:image/png;base64,AA==")}.c{fill:url(#g)}.d{background:url(https://x.test/a.png)}',
    '.a::before{content:"{ } ; /*"} /* } { ; */ .b{}',
    '.a\\{b{color:red}',
    '@layer one, two; @layer one{.a{}} @media (min-width:1px){.b{}} @supports (display:grid){.c{}} @keyframes k{from{opacity:0}to{opacity:1}}',
    '.a{color:red;}\n\n/* a trailing comment */\n',
    '',
  ];
  for (const css of accepted) assert.doesNotThrow(() => checkStylesheet('/ok.css', css), css);
});

await check('minifying removes only whitespace and comments', () => {
  const source = '/* header */\n@layer gcOwnerPrint {\n  .a  .b ,\n  .c > .d {\n    width : calc( 100% - 2px ) ;\n    content : "  keep  spaces  " ;\n  }\n}\n.e {}\n@media (max-width: 600px) {\n  .f:hover { color : red }\n}\n.g :is(.h, .i) { background: url( "/x.png?v=1" ) }\n.k::after { content: "بار دەکرێت" }\n';
  assert.equal(minifyStylesheet(source, '/t.css'),
    '@layer gcOwnerPrint{.a .b,.c>.d{width:calc(100% - 2px);content:"  keep  spaces  "}}.e{}@media(max-width:600px){.f:hover{color:red}}.g :is(.h,.i){background:url(/x.png?v=1)}.k::after{content:"بار دەکرێت"}');
  assert.throws(() => minifyStylesheet('.a{color:red', '/broken.css'), /\/broken\.css/);
});

// The real build, run in a scratch copy so the repository's public/ is untouched.
await check('the real Staff page loads the same stylesheets in the same order from fewer files', () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'gc-bundles-'));
  try {
    for (const entry of fs.readdirSync(ROOT)) {
      if (['public', 'Build', 'node_modules', '.git'].includes(entry)) continue;
      fs.symlinkSync(path.join(ROOT, entry), path.join(work, entry));
    }
    execFileSync(process.execPath, [path.join(ROOT, 'scripts/cloudflare-build.mjs')], { cwd: work, stdio: 'pipe' });
    const out = path.join(work, 'public');
    const source = fs.readFileSync(path.join(ROOT, 'staff-os-v5.html'), 'utf8');
    const built = fs.readFileSync(path.join(out, 'staff-os-v5.html'), 'utf8');
    const sheets = (html) => [...html.matchAll(/<link rel="stylesheet" href="(\/[^"?]+)\?v=[^"]*"([^>]*)>/g)]
      .map(([, file, rest]) => ({ file, members: rest.match(/data-gc-css-bundle="([^"]+)"/)?.[1].split(' ') }));
    const expand = (html) => sheets(html).flatMap(({ file, members }) => members || [file]);
    assert.deepEqual(expand(built), sheets(source).map(({ file }) => file), 'the same stylesheets in the same order');
    assert.ok(sheets(source).length >= 40 && sheets(built).length <= 12, `${sheets(source).length} stylesheets load from ${sheets(built).length} files`);
    for (const file of ['/vendor/fonts/vazirmatn.css', '/gc-care.css', '/gc-staff-mobile-finance-fix-20261120.css', '/app/languages.css', '/app/staff-workspace.css']) {
      assert.ok(sheets(built).some((sheet) => sheet.file === file && !sheet.members), `${file} keeps its own link`);
    }
    const versions = JSON.parse(fs.readFileSync(path.join(out, 'asset-versions.json'), 'utf8'));
    for (const { file, members } of sheets(built).filter((sheet) => sheet.members)) {
      const expected = members.map((member) => minifyStylesheet(fs.readFileSync(path.join(out, member), 'utf8'), member)).join('\n') + '\n';
      assert.equal(fs.readFileSync(path.join(out, file), 'utf8'), expected, `${file} is its files, minified, in order`);
      assert.ok(built.includes(`${file}?v=${versions[file]}`), `${file} is named by its fingerprint`);
    }
    for (const { file } of sheets(source)) assert.ok(fs.existsSync(path.join(out, file)), `${file} is still published`);
    // The messages loader stands for the catalogue it splits (scripts/locale-split.mjs).
    const loader = /<script src="\/app\/messages-loader\.js\?v=[^"]+"(?: data-gc-messages-(?:ckb|ar|en)="[^"]+")+><\/script>/;
    const rest = (html) => html.replace(loader, '<script src="/app/messages-staff.js?v=" defer></script>')
      .replace(/\s*<link rel="stylesheet"[^>]*>/g, '').replace(/\?v=[A-Za-z0-9._-]+/g, '?v=');
    assert.equal(rest(restoreToolTags(built)), rest(source), 'nothing else on the page changes');
    assert.equal(fs.readFileSync(path.join(work, 'Build', 'staff-os-v5.html'), 'utf8'), built, 'the legacy Build copy matches public');
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
});

console.log(`✓ ${passed} stylesheet bundle checks passed: fewer downloads, the same cascade.`);
