// The Staff Console must look exactly the same when its stylesheets load as bundles.
// Builds the site twice (GC_CSS_BUNDLES=off and the normal build), serves both, and checks:
//   1. the browser reads exactly the same rules from each bundle as from its separate files;
//   2. every element (with its ::before and ::after) has the same computed style, and each
//      screen is pixel-identical, signed out and on several tabs, at phone and desktop
//      widths, in the dark and the light theme.
// Run: PLAYWRIGHT_PACKAGE=… node tests/staff-css-bundles.browser.mjs (it builds and serves by itself).
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchStaffBrowser, staffPage, onlySiteGet } from './harness/staff-page.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TABS = ['overview', 'shipments', 'finance', 'loads', 'settings'];
const NOW = new Date('2026-12-20T09:00:00+03:00');

const build = (bundles) => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), `gc-css-${bundles ? 'on' : 'off'}-`));
  for (const entry of fs.readdirSync(ROOT)) {
    if (['public', 'Build', 'node_modules', '.git'].includes(entry)) continue;
    fs.symlinkSync(path.join(ROOT, entry), path.join(work, entry));
  }
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/cloudflare-build.mjs')], {
    cwd: work, stdio: 'pipe', env: { ...process.env, GC_CSS_BUNDLES: bundles ? 'on' : 'off' },
  });
  return work;
};
const freePort = () => new Promise((resolve) => {
  const probe = net.createServer();
  probe.listen(0, () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});
const serve = async (work) => {
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(ROOT, 'tests/harness/dev-server.mjs'), String(port)], { cwd: work, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('preview server did not start')), 15000);
    child.stdout.on('data', (data) => { if (String(data).includes('preview:')) { clearTimeout(timer); resolve(); } });
    child.on('exit', (code) => { clearTimeout(timer); reject(new Error(`preview server exited ${code}`)); });
  });
  return { url: `http://127.0.0.1:${port}`, child };
};

// One fingerprint per rendered element: its computed style and that of its ::before and ::after.
function snapshot() {
  const hash = (text) => {
    let h = 2166136261;
    for (let i = 0; i < text.length; i += 1) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36);
  };
  // Every property the element has, custom properties included. The browser may
  // list custom properties in a different order on each page, so they are sorted.
  // A url() is shown as a full address; the two builds are served from different
  // ports, so the page's own origin is left out.
  const styleOf = (element, pseudo) => {
    const style = getComputedStyle(element, pseudo);
    if (pseudo && (style.content === 'none' || style.content === 'normal')) return 'none';
    return [...style].sort().map((name) => `${name}:${style.getPropertyValue(name).replaceAll(location.origin, '')}`).join('\u0001');
  };
  // Every rendered element: <head> and the <link> tags themselves are left out,
  // because bundling is meant to change exactly those.
  const elements = [...document.querySelectorAll('*')].filter((element) => element.localName !== 'link' && !element.closest('head'));
  return elements.map((element) => [
    element.tagName.toLowerCase() + [...element.classList].map((name) => `.${name}`).join(''),
    hash(`${styleOf(element)}\u0002${styleOf(element, '::before')}\u0002${styleOf(element, '::after')}`),
  ]);
}
function styleAt(index) {
  const element = [...document.querySelectorAll('*')].filter((node) => node.localName !== 'link' && !node.closest('head'))[index];
  const read = (pseudo) => Object.fromEntries([...getComputedStyle(element, pseudo)].map((name) => [`${pseudo || ''}${name}`, getComputedStyle(element, pseudo).getPropertyValue(name).replaceAll(location.origin, '')]));
  return { ...read(), ...read('::before'), ...read('::after') };
}

// Wait until the page stops changing, then return its snapshot.
const settled = async (page) => {
  await page.waitForLoadState('networkidle');
  let previous = await page.evaluate(snapshot);
  for (let round = 0; round < 10; round += 1) {
    await page.waitForTimeout(700);
    const next = await page.evaluate(snapshot);
    if (JSON.stringify(next) === JSON.stringify(previous)) return next;
    previous = next;
  }
  throw new Error('the page kept changing');
};

const open = async (browser, site, { width, theme, tab }) => {
  const baseURL = 'https://globall-local.test';
  process.env.GC_SITE_URL = baseURL;
  const prepare = async (page) => {
    await page.clock.setFixedTime(NOW);
    await page.addInitScript((value) => { try { localStorage.setItem('gc-staff-theme', value); } catch {} }, theme);
  };
  if (tab) return staffPage(browser, { tab, width, beforeNavigate: prepare, fixture: site });
  const context = await browser.newContext({
    baseURL, viewport: { width, height: 844 }, hasTouch: true, isMobile: width <= 600,
    reducedMotion: 'reduce', serviceWorkers: 'block', timezoneId: 'Asia/Baghdad',
  });
  await context.route('**/*', onlySiteGet(baseURL, site));
  await context.routeWebSocket('**/*', () => {});
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await prepare(page);
  await page.goto('/staff-os-v5.html');
  await page.locator('#loginEmail').waitFor();
  await page.evaluate(() => document.fonts.ready);
  return { context, page, errors };
};

const works = [];
const servers = [];
// Chromium repaints only a part of a page that changed, and the rounded corner on the edge of that
// part can then be one step of colour different, depending on the timing. Two pictures can only be
// compared when each page is painted whole.
const browser = await launchStaffBrowser({ chromiumArgs: ['--disable-partial-raster'] });
try {
  const off = await serve(works[works.push(build(false)) - 1]);
  servers.push(off);
  const on = await serve(works[works.push(build(true)) - 1]);
  servers.push(on);

  // 1. Each bundle holds exactly the rules of its files, as the browser reads them.
  const html = await (await fetch(`${on.url}/staff-os-v5.html`)).text();
  const bundles = [...html.matchAll(/href="(\/bundles\/[^"?]+)\?v=([^"]+)" data-gc-css-bundle="([^"]+)"/g)];
  assert.ok(bundles.length >= 3, 'the Staff page loads stylesheet bundles');
  const unbundled = await (await fetch(`${off.url}/staff-os-v5.html`)).text();
  assert.equal(unbundled.includes('data-gc-css-bundle'), false, 'GC_CSS_BUNDLES=off builds separate stylesheets');
  const blank = await browser.newPage();
  let rules = 0;
  for (const [, file, version, members] of bundles) {
    const bundleText = await (await fetch(`${on.url}${file}?v=${version}`)).text();
    const memberTexts = await Promise.all(members.split(' ').map(async (member) => (await fetch(`${on.url}${member}`)).text()));
    const parsed = await blank.evaluate(({ bundleText, memberTexts }) => {
      // The browser keeps a value that uses var() or env(), and an @supports condition,
      // as written, so it still shows the space after a comma that minifying removes.
      // That space means nothing in CSS, so it is ignored outside quoted strings.
      // Custom properties are compared exactly, because a script can read their text.
      const read = (text) => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(text);
        const custom = [];
        const walk = (list) => {
          for (const rule of list) {
            if (rule.style) for (const name of rule.style) if (name.startsWith('--')) custom.push(`${rule.selectorText || rule.keyText || ''} { ${name}:${rule.style.getPropertyValue(name)} }`);
            if (rule.cssRules) walk(rule.cssRules);
          }
        };
        walk(sheet.cssRules);
        const rules = [...sheet.cssRules].map((rule) => rule.cssText.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|,\s+/g, (match) => (match[0] === ',' ? ',' : match)));
        return { rules, custom };
      };
      const bundle = read(bundleText);
      const separate = memberTexts.map(read);
      return { bundle, members: { rules: separate.flatMap((sheet) => sheet.rules), custom: separate.flatMap((sheet) => sheet.custom) } };
    }, { bundleText, memberTexts });
    assert.ok(parsed.bundle.rules.length > 0, `${file} has rules`);
    assert.deepEqual(parsed.bundle.rules, parsed.members.rules, `${file} has exactly the rules of ${members}`);
    assert.deepEqual(parsed.bundle.custom, parsed.members.custom, `${file} keeps every custom property exactly`);
    rules += parsed.bundle.rules.length;
  }
  await blank.close();
  console.log(`✓ ${bundles.length} bundles hold exactly the ${rules} rules of their files`);

  // 2. Every element looks the same, signed out and in, on phone and desktop, in both themes.
  let screens = 0;
  for (const width of [390, 1280]) {
    for (const theme of ['dark', 'light']) {
      for (const tab of [null, ...TABS]) {
        const label = `${tab || 'signed out'}, ${width}px, ${theme}`;
        const before = await open(browser, off.url, { width, theme, tab });
        const after = await open(browser, on.url, { width, theme, tab });
        try {
          const [a, b] = [await settled(before.page), await settled(after.page)];
          assert.deepEqual(b.map(([key]) => key), a.map(([key]) => key), `${label}: the same elements`);
          const different = a.map((entry, index) => (entry[1] === b[index][1] ? -1 : index)).filter((index) => index >= 0);
          if (different.length) {
            const index = different[0];
            const [x, y] = [await before.page.evaluate(styleAt, index), await after.page.evaluate(styleAt, index)];
            const changes = Object.keys(x).filter((name) => x[name] !== y[name]).slice(0, 8).map((name) => `${name}: ${x[name]} → ${y[name]}`);
            assert.fail(`${label}: ${different.length} elements look different, first ${a[index][0]} (${changes.join('; ') || 'no property differs when read again'})`);
          }
          const [shotA, shotB] = [
            await before.page.screenshot({ animations: 'disabled', caret: 'hide' }),
            await after.page.screenshot({ animations: 'disabled', caret: 'hide' }),
          ];
          if (!shotA.equals(shotB)) {
            const name = label.replace(/[^a-z0-9]+/gi, '-');
            const shots = fs.mkdtempSync(path.join(os.tmpdir(), 'gc-css-shots-'));
            fs.writeFileSync(path.join(shots, `${name}-separate.png`), shotA);
            fs.writeFileSync(path.join(shots, `${name}-bundled.png`), shotB);
            assert.fail(`${label}: the screen differs (screenshots in ${shots})`);
          }
          assert.deepEqual(after.errors, before.errors, `${label}: the same page errors`);
          screens += 1;
          console.log(`✓ ${label}: ${a.length} elements and the screen are identical`);
        } finally {
          await before.context.close();
          await after.context.close();
        }
      }
    }
  }
  console.log(`✓ ${screens} screens look exactly the same with stylesheet bundles.`);
} finally {
  await browser.close();
  for (const server of servers) server.child.kill();
  for (const work of works) fs.rmSync(work, { recursive: true, force: true });
}
