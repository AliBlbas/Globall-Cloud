import fs from 'node:fs';

const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const index = read('index.html');
const notFound = read('404.html');
const portalCss = read('app/portal.css');
const redirects = read('_redirects');
const robots = read('robots.txt');
const manifest = JSON.parse(read('manifest.json'));
const portalJs = read('app/portal.js');

// Run the portal's own free-text helpers (esc, CODE_IN_TEXT, text, STATUS, statusInfo) outside the browser.
const pick = (pattern) => {
  const match = portalJs.match(pattern);
  if (!match) throw new Error(`app/portal.js no longer defines ${pattern}`);
  return match[0];
};
const helpers = new Function(`${[
  pick(/  const esc = .*\n/),
  pick(/  const CODE_IN_TEXT = .*\n/),
  pick(/  const text = .*\n/),
  pick(/  const STATUS = \{[\s\S]*?\n  \};\n/),
  pick(/  const statusInfo = .*\n/),
].join('')}return { text, statusInfo };`)();
const notice = helpers.text('بارەکەت GC-2026-4F7A21C9 گەیشت. INV-2026-0157 <img src=x onerror=alert(1)> GC-1005');

const checks = [
  ['portal is Sorani, right-to-left and mobile-ready', index.includes('<html lang="ckb" dir="rtl"') && index.includes('name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"')],
  ['portal is indexable with canonical and Open Graph preview metadata', !index.includes('name="robots" content="noindex"') && index.includes('<link rel="canonical" href="https://globall-cloud.pages.dev/">') && index.includes('property="og:image" content="https://globall-cloud.pages.dev/og-image.jpg"') && fs.existsSync(new URL('../og-image.jpg', import.meta.url))],
  ['workspace has a keyboard skip link to the main region', index.includes('class="skip-link" href="#main"') && index.includes('<main id="main" tabindex="-1">') && portalCss.includes('.skip-link:focus')],
  ['tracking input is bounded and spellcheck-safe', /id="trackId"[^>]*maxlength="128"[^>]*spellcheck="false"/.test(index)],
  ['sign-in fields expose autocomplete metadata for password managers', /id="loginId"[^>]*autocomplete="username"/.test(index) && /id="loginPassword"[^>]*autocomplete="current-password"/.test(index)],
  ['form feedback is announced to screen readers', index.includes('id="loginMsg" class="form-msg" role="alert"') && index.includes('id="trackMsg" class="form-msg" role="status" aria-live="polite"')],
  ['portal CSS protects reduced motion and provides the mobile layout', portalCss.includes('prefers-reduced-motion') && portalCss.includes('@media (max-width: 760px)') && portalCss.includes('.tabbar')],
  ['404 page points back to the portal and tracking', notFound.includes('href="/"') && notFound.includes('href="/#track"') && notFound.includes('name="robots" content="noindex"')],
  ['redirect file contains no escaped newline records', !redirects.includes('\\n')],
  ['Staff aliases serve the canonical V5 console', redirects.includes('/staff /staff-os-v5 200') && redirects.includes('/staff/ /staff-os-v5 200')],
  ['robots.txt keeps Staff routes out of search', robots.includes('Disallow: /staff')],
  ['codes inside notification and message text keep ASCII digits and left-to-right order', notice.includes('<bdi class="ltr">GC-2026-4F7A21C9</bdi>') && notice.includes('<bdi class="ltr">INV-2026-0157</bdi>') && notice.includes('<bdi class="ltr">GC-1005</bdi>')],
  ['free text stays escaped when codes are isolated', notice.includes('&lt;img src=x onerror=alert(1)&gt;') && !notice.includes('<img')],
  ['notifications, messages and the timeline render free text through the code-safe helper', ['${text(item.title', '${text(compact ?', '${text(message.body)}', '${text(event.note)}'].every((part) => portalJs.includes(part))],
  ['every status reads as words, never as a raw key', helpers.statusInfo('at_warehouse')[0] === 'لە کۆگایە' && helpers.statusInfo('loading_bay')[0] === 'loading bay' && helpers.statusInfo('')[0] === '—'],
  ['web app manifest describes the portal', manifest.start_url === '/' && manifest.lang === 'ckb' && manifest.dir === 'rtl' && manifest.icons.length > 0],
];

let failed = 0;
for (const [label, ok] of checks) {
  if (ok) console.log(`✓ ${label}`);
  else { console.error(`✗ ${label}`); failed += 1; }
}
if (failed) process.exit(1);
console.log(`Public release smoke: ${checks.length} checks passed`);
