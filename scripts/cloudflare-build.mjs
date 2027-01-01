/* Globall Cloud — Cloudflare Pages production build.
 *
 * Builds ./public from an allowlist: the two surfaces (Customer Portal and Staff
 * Console), the assets they load, and Pages config. Nothing else in the
 * repository (docs, reports, tooling output, package files) is ever published.
 * The build then checks that every local file an HTML, CSS or JS file names is
 * present in the bundle, so a deleted asset fails the build instead of the site.
 */
import fs from 'node:fs';
import path from 'node:path';
import { versionAssets } from './asset-versions.mjs';
import { bundleStylesheets, minifyStylesheet } from './css-bundles.mjs';
import { LANGUAGES, messagesScript, readCatalogue, splitCatalogue, useLanguageFiles } from './locale-split.mjs';
import { publicFiles } from './public-pages/render.mjs';

const root = process.cwd();
const out = path.join(root, 'public');

// Root files published as-is.
const ROOT_FILES = [
  'index.html', '404.html', 'staff-os-v5.html',
  '_headers', '_redirects', 'robots.txt',
  'manifest.json', 'staff-manifest.json',
  'sw.js', 'sw-v98.js', 'staff-sw.js',
];
// Root-level staff runtime assets (stylesheets and scripts) and root images are published by pattern.
const ROOT_ASSET = /^(?:(?:gc-|staff-|browser-compat|safari-compat|logo-fix)[\w.-]*\.(?:css|js)|[\w.-]+\.(?:png|jpe?g|svg|webp|ico))$/;
// Directories published whole.
const DIRECTORIES = ['app', 'vendor', '.well-known'];
// Never published, even if a pattern above matches.
const DENY = /(?:^|\/)(?:\.env|.*\.map$|.*\.md$|.*\.txt$|package(?:-lock)?\.json$|trufflehog-results\.json$|.*-failure-.*\.png$)/;
const DENY_ALLOW = new Set(['robots.txt', 'vendor/fonts/Vazirmatn-OFL.txt']);

const published = [];
const copyFile = (relative) => {
  if (DENY.test(relative) && !DENY_ALLOW.has(relative)) return;
  const target = path.join(out, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(path.join(root, relative), target);
  published.push(relative);
};
const copyTree = (relative) => {
  const source = path.join(root, relative);
  if (!fs.existsSync(source)) return;
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    const child = path.posix.join(relative, entry.name);
    if (entry.isDirectory()) copyTree(child);
    else if (entry.isFile()) copyFile(child);
  }
};

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

for (const name of ROOT_FILES) {
  if (fs.existsSync(path.join(root, name))) copyFile(name);
}
for (const name of fs.readdirSync(root)) {
  if (ROOT_ASSET.test(name) && fs.statSync(path.join(root, name)).isFile()) copyFile(name);
}
for (const directory of DIRECTORIES) copyTree(directory);

// The public pages and the site map are written from one set of facts and
// words, in three languages (scripts/public-pages).
for (const [relative, content] of publicFiles()) {
  fs.mkdirSync(path.dirname(path.join(out, relative)), { recursive: true });
  fs.writeFileSync(path.join(out, relative), content, 'utf8');
  published.push(relative);
}

// Keep the registry and the seven deferred tools that depend on it in a
// single, ordered download. A temporary outage cannot leave the page running
// six clients without their registry. Only join these reviewed, self-contained
// scripts. A moved script, an extra attribute or a new dependency fails closed.
{
  const page = path.join(out, 'staff-os-v5.html');
  const html = fs.readFileSync(page, 'utf8');
  const tools = ['tools','management-report','assurance','finance-review','evidence','inventory','feedback','dispatch']
    .map(name => 'app/staff-' + name + '.js');
  const tags = [...html.matchAll(/<script src="\/(app\/staff-[a-z-]+\.js)\?v=[\w.-]+" defer><\/script>/g)]
    .filter(m => tools.includes(m[1]));
  if (tags.length !== tools.length || tags.some((tag, i) =>
    tag[1] !== tools[i] || (i && html.slice(tags[i-1].index + tags[i-1][0].length, tag.index).trim()))) {
    throw new Error('Staff tools must be adjacent, deferred and in dependency order');
  }
  const code = tools.map(file => {
    const source = fs.readFileSync(path.join(out, file), 'utf8');
    if (!source.includes('(() => {') || !source.trimEnd().endsWith('})();') ||
        /document\.currentScript|^\s*(?:export|import)\s|\bimport\(\s*['"]\./m.test(source)) {
      throw new Error('Review staff tool before bundling ' + file);
    }
    return source;
  }).join('\n;\n');
  const group = 'bundles/staff-tools.js';
  fs.mkdirSync(path.join(out,'bundles'), { recursive:true });
  fs.writeFileSync(path.join(out,group), code, 'utf8');
  published.push(group);
  const tag = '<script src="/'+group+'?v=1" defer data-gc-staff-tools="'+tools.map(file=>'/'+file).join(' ')+'"></script>';
  fs.writeFileSync(page, html.slice(0,tags[0].index)+tag+html.slice(tags.at(-1).index+tags.at(-1)[0].length));
}

// Join each run of adjacent Staff stylesheets into one file, in the same order
// (scripts/css-bundles.mjs). A stylesheet that any published script, or a script
// in the page, names keeps its own link, because that script may look for it.
// The separate files stay published. GC_CSS_BUNDLES=off builds the page with its
// separate stylesheets.
if (process.env.GC_CSS_BUNDLES !== 'off') {
  const scripts = published.filter((relative) => relative.endsWith('.js')).map((relative) => fs.readFileSync(path.join(out, relative), 'utf8')).join('\n');
  const readPublished = (file) => {
    const target = path.join(out, file.slice(1));
    return fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : undefined;
  };
  for (const [page, name] of [['staff-os-v5.html', 'staff']]) {
    const { html, bundles } = bundleStylesheets(fs.readFileSync(path.join(out, page), 'utf8'), {
      page: name, read: readPublished, scripts, minify: minifyStylesheet,
    });
    fs.writeFileSync(path.join(out, page), html, 'utf8');
    for (const bundle of bundles) {
      const relative = bundle.path.slice(1);
      fs.mkdirSync(path.dirname(path.join(out, relative)), { recursive: true });
      fs.writeFileSync(path.join(out, relative), bundle.content, 'utf8');
      published.push(relative);
    }
  }
}

// Load the Staff messages of one language at a time (scripts/locale-split.mjs).
// The build writes a file per language from the one catalogue people edit, and
// the page loads the chosen language through app/messages-loader.js. The whole
// catalogue stays published. GC_LOCALE_SPLIT=off builds the page with it.
if (process.env.GC_LOCALE_SPLIT !== 'off') {
  for (const [page, catalogue] of [['staff-os-v5.html', 'app/messages-staff.js']]) {
    const rows = readCatalogue(fs.readFileSync(path.join(out, catalogue), 'utf8'), `/${catalogue}`);
    const parts = splitCatalogue(rows);
    const files = {};
    for (const code of LANGUAGES) {
      const relative = catalogue.replace(/\.js$/, `-${code}.js`);
      fs.writeFileSync(path.join(out, relative), messagesScript(parts[code], code, `/${catalogue}`), 'utf8');
      published.push(relative);
      files[code] = `/${relative}`;
    }
    const html = fs.readFileSync(path.join(out, page), 'utf8');
    fs.writeFileSync(path.join(out, page), useLanguageFiles(html, { catalogue: `/${catalogue}`, files }), 'utf8');
  }
}

// Name every asset a page loads by a fingerprint of its content (see
// scripts/asset-versions.mjs). functions/_middleware.js reads asset-versions.json
// and allows a one-year browser cache only when the fingerprint matches.
const assets = new Map(published.map((relative) => [relative, fs.readFileSync(path.join(out, relative))]));
const { changed, versions } = versionAssets(assets);
for (const [relative, content] of changed) fs.writeFileSync(path.join(out, relative), content);
fs.writeFileSync(path.join(out, 'asset-versions.json'), `${JSON.stringify(versions)}\n`, 'utf8');

// Pages Functions must stay at the deploy root.
fs.cpSync(path.join(root, 'functions'), path.join(out, 'functions'), { recursive: true });

const commit = process.env.CF_PAGES_COMMIT_SHA || process.env.CF_PAGES_GIT_COMMIT_SHA || 'unknown';
const branch = process.env.CF_PAGES_BRANCH || 'local';
fs.writeFileSync(path.join(out, 'release.json'), `${JSON.stringify({ service: 'globall-cloud', commit, ref: branch })}\n`, 'utf8');

// Some Pages preview settings still point at `Build`; keep both output names.
const legacyOut = path.join(root, 'Build');
fs.rmSync(legacyOut, { recursive: true, force: true });
fs.cpSync(out, legacyOut, { recursive: true });

const failures = [];
for (const required of ['index.html', '404.html', 'staff-os-v5.html', '_headers', '_redirects', 'app/portal.js', 'app/parcel-gallery.js', 'app/dubai-photo-review.js', 'app/staff-alert-inbox.js', 'app/staff-work-queue.js', 'app/portal.css', 'app/account-navigation.js',
  'gc-staff-mfa.js', 'gc-staff-access.js', 'gc-staff-access.css', 'gc-barcode-worker-20261218.js', 'vendor/tesseract-7.0.0/gc-ocr-worker-20261220.js', 'vendor/zxing-wasm-3.1.9/reader.js', 'vendor/zxing-wasm-3.1.9/zxing_reader.wasm',
  'vendor/supabase-2.120.0.js', 'asset-versions.json', 'functions/_middleware.js', 'functions/api/health.js', 'functions/api/ready.js']) {
  if (!fs.existsSync(path.join(out, required))) failures.push(`missing required file ${required}`);
}

// Every same-origin file referenced by a published HTML/CSS/JS file must be published too.
const REFERENCE = /(?:src|href)\s*=\s*["']([^"'#?]+)|url\(\s*["']?([^"')#?]+)|["'`](\/[\w./-]+\.(?:js|css|png|svg|jpe?g|webp|woff2|json|webmanifest|ico))(?:[?#][^"'`]*)?["'`]/g;
const exists = (relative) => fs.existsSync(path.join(out, relative)) || fs.existsSync(path.join(out, `${relative}.html`));
for (const relative of published.filter((file) => /\.(?:html|css|js)$/.test(file) && !file.startsWith('vendor/'))) {
  const text = fs.readFileSync(path.join(out, relative), 'utf8');
  for (const match of text.matchAll(REFERENCE)) {
    const ref = (match[1] || match[2] || match[3] || '').trim();
    if (!ref || /^(?:[a-z][\w+.-]*:|\/\/|data:)/i.test(ref) || ref.includes('${')) continue;
    if (!/\.(?:js|css|png|svg|jpe?g|webp|woff2|json|webmanifest|ico)$/i.test(ref)) continue;
    const resolved = ref.startsWith('/') ? ref.slice(1) : path.posix.normalize(path.posix.join(path.posix.dirname(relative), ref));
    if (!exists(resolved)) failures.push(`${relative} references /${resolved}, which is not published`);
  }
}

if (failures.length) {
  console.error(`Cloudflare build failed:\n  ${[...new Set(failures)].join('\n  ')}`);
  process.exit(1);
}
console.log(`Cloudflare Pages: public bundle created (${published.length} files + Pages Functions)`);
