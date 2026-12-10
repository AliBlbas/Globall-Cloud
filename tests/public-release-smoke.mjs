import fs from 'node:fs';

const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const index = read('index.html');
const notFound = read('404.html');
const portalCss = read('app/portal.css');
const redirects = read('_redirects');
const robots = read('robots.txt');
const manifest = JSON.parse(read('manifest.json'));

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
  ['web app manifest describes the portal', manifest.start_url === '/' && manifest.lang === 'ckb' && manifest.dir === 'rtl' && manifest.icons.length > 0],
];

let failed = 0;
for (const [label, ok] of checks) {
  if (ok) console.log(`✓ ${label}`);
  else { console.error(`✗ ${label}`); failed += 1; }
}
if (failed) process.exit(1);
console.log(`Public release smoke: ${checks.length} checks passed`);
