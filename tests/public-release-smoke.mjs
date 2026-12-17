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

// Run the request form's route guard against the real <select> markup from index.html.
// A fake select keeps only what the guard uses: options, value and innerHTML.
const decode = (value) => value.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const fakeSelect = (html) => {
  const select = { options: [], selectedValue: '' };
  Object.defineProperty(select, 'innerHTML', {
    set(markup) {
      select.options = [...markup.matchAll(/<option value="([^"]*)">([^<]*)<\/option>/g)].map(([, value, label]) => ({ value: decode(value), textContent: decode(label) }));
      select.selectedValue = select.options[0]?.value ?? '';
    },
  });
  Object.defineProperty(select, 'value', {
    get: () => select.selectedValue,
    set(value) { select.selectedValue = select.options.some((option) => option.value === value) ? value : ''; },
  });
  select.innerHTML = html;
  return select;
};
const selectHtml = (id) => {
  const match = index.match(new RegExp(`<select id="${id}"[^>]*>([\\s\\S]*?)</select>`));
  if (!match) throw new Error(`index.html has no #${id}`);
  return match[1].replace(/\s*\n\s*/g, '');
};
const routeForm = { reqCountry: fakeSelect(selectHtml('reqCountry')), reqMode: fakeSelect(selectHtml('reqMode')), reqProduct: fakeSelect(selectHtml('reqProduct')) };
const routeGuard = new Function('byId', `${[
  pick(/  const esc = .*\n/),
  pick(/  const REQUEST_MODES = .*\n/),
  pick(/  const DUBAI_PRODUCTS = \{[\s\S]*?\n  \};\n/),
  pick(/  const PROHIBITED_PRODUCT = .*\n/),
  pick(/  let requestChoices = .*\n/),
  pick(/  const requestProducts = [\s\S]*?\n  \};\n/),
  pick(/  const fillChoices = [\s\S]*?\n  \};\n/),
  pick(/  const syncRequestRoute = [\s\S]*?\n  \};\n/),
].join('')}return syncRequestRoute;`)((id) => routeForm[id]);
const routeOptions = (country, mode) => {
  routeForm.reqCountry.value = country;
  routeGuard();
  if (mode) { routeForm.reqMode.value = mode; routeGuard(); }
  return { modes: routeForm.reqMode.options.map((option) => option.value), products: routeForm.reqProduct.options.map((option) => option.value), product: routeForm.reqProduct.value };
};
const chinaAir = routeOptions('china', 'air');
const chinaSea = routeOptions('china', 'sea');
const usaAir = routeOptions('usa');
const dubaiAir = routeOptions('dubai', 'air');
const dubaiLand = routeOptions('dubai', 'land');
const backToChina = routeOptions('china');

// The MSDS rule must not read "No Battery" as a battery.
const withoutNegatedCargo = new Function(`${pick(/  const withoutNegatedCargo = [\s\S]*?;\n/)}return withoutNegatedCargo;`)();
const batteryWords = /battery|batteries|lithium|power\s?bank|باتری|پاتری/i;
const liquidWords = /liquid|perfume|fragrance|shampoo|\bgel\b|\boil\b|شلە|شلەمەنی|عەتر|پەرفیوم/i;
const complianceFields = { reqProduct: { value: 'General Cargo (No Battery/Screen)' }, reqDescription: { value: '' }, reqNotes: { value: '' } };
const compliance = new Function('byId', [
  pick(/  const withoutNegatedCargo = [\s\S]*?;\n/),
  pick(/  const compliance = [\s\S]*?\n  \};\n/),
  'return compliance;'
].join(''))((id) => complianceFields[id]);
const classifyDescription = (value) => { complianceFields.reqDescription.value = value; return compliance(); };


const checks = [
  ['portal is Sorani, right-to-left and mobile-ready', index.includes('<html lang="ckb" dir="rtl"') && index.includes('name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"')],
  ['portal is indexable with canonical and Open Graph preview metadata', !index.includes('name="robots" content="noindex"') && index.includes('<link rel="canonical" href="https://globallcloud.com/">') && index.includes('property="og:image" content="https://globallcloud.com/og-image.jpg"') && fs.existsSync(new URL('../og-image.jpg', import.meta.url))],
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
  ['quote requests from China offer air and sea with every product type', chinaAir.modes.join() === 'air,sea' && chinaSea.products.length === chinaAir.products.length && chinaAir.products.includes('General Cargo (No Battery/Screen)') && chinaAir.products.includes('Other')],
  ['quote requests from the USA offer air only', usaAir.modes.join() === 'air'],
  ['Dubai land offers only the priced land goods (clothes, cosmetics, perfume)', dubaiLand.modes.join() === 'air,land' && dubaiLand.products.join() === 'Shoes & Clothes,Cosmetics & Electronics,iHerb & Perfume,Medical Equipment (Prohibited)' && dubaiLand.product === 'Shoes & Clothes'],
  ['Dubai air offers only the priced air goods and never general cargo', dubaiAir.products.length === 9 && dubaiAir.products.includes('Laptop') && !dubaiAir.products.includes('General Cargo (No Battery/Screen)') && !dubaiAir.products.includes('Shoes & Clothes')],
  ['switching back to China restores sea and the full product list', backToChina.modes.join() === 'air,sea' && backToChina.products.length === chinaAir.products.length],
  ['general cargo "(No Battery/Screen)" does not ask for an MSDS file', !batteryWords.test(withoutNegatedCargo('General Cargo (No Battery/Screen) Clothes'))],
  ['"بێ باتری" and "non-liquid" are not battery or liquid cargo', !batteryWords.test(withoutNegatedCargo('جل بێ باتری')) && !liquidWords.test(withoutNegatedCargo('non-liquid powder'))],
  ['real battery or liquid cargo still asks for an MSDS file', batteryWords.test(withoutNegatedCargo('Battery')) && batteryWords.test(withoutNegatedCargo('General Cargo (No Battery/Screen) 10 power banks')) && liquidWords.test(withoutNegatedCargo('iHerb & Perfume'))],
  ['ordinary cargo with a negated battery label needs no MSDS', !classifyDescription('clothes (no battery)').needsMsds],
  ['a positive liquid inside a negated parenthesis is still detected', classifyDescription('(no battery, perfume)').liquid],
  ['a positive battery inside a negated parenthesis is still detected', classifyDescription('(no liquid, power bank)').battery],
  ['medical goods inside a negated parenthesis remain prohibited', classifyDescription('(no battery, medical equipment)').medical],
  ['the form checks battery and liquid words on the cleaned text', portalJs.includes('const scan = withoutNegatedCargo(text);') && portalJs.includes(".test(scan);")],
  ['the country select re-filters the form when it changes', portalJs.includes("['reqCountry', 'reqMode', 'reqProduct'].forEach((id) => byId(id).addEventListener('change', syncRequestForm))")],
  ['web app manifest describes the portal', manifest.start_url === '/' && manifest.lang === 'ckb' && manifest.dir === 'rtl' && manifest.icons.length > 0],
];

let failed = 0;
for (const [label, ok] of checks) {
  if (ok) console.log(`✓ ${label}`);
  else { console.error(`✗ ${label}`); failed += 1; }
}
if (failed) process.exit(1);
console.log(`Public release smoke: ${checks.length} checks passed`);
