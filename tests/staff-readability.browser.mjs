// npm run build, then serve the build using tests/harness/dev-server.mjs on port 8788.
// Text stays readable where one theme's text colour met a surface drawn for the other theme:
// - dark theme: every view of the old Excel manifest page (white panels under light text),
//   the retry button on the cream cash and finance warnings, the kicker above dialog titles,
//   the optional-fields title of the receive dialog and a customer's «بارەکان» heading;
// - light theme: the title of the error a section shows when it cannot open, and the error
//   of the AI invoice dialog.
// Every check runs, and all problems are reported together.
import assert from 'node:assert/strict';
import { launchStaffBrowser, staffPage } from './harness/staff-page.mjs';

// Every visible text inside the matched elements whose contrast with what is behind it is
// below WCAG AA: 4.5:1, or 3:1 for large text. A semi-transparent background is composited
// over the one beneath it, and a gradient counts as each of its colour stops.
function unreadableIn(rootsSelector) {
  // Computed colours come as rgb()/rgba(), or as color(srgb …) where a colour was mixed.
  // Any other form is reported, never guessed.
  const parse = c => {
    const s = String(c);
    let m = s.match(/^rgba?\(([^)]+)\)$/);
    if (m) {
      const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
      return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
    }
    m = s.match(/^color\(srgb ([^)]+)\)$/);
    if (m) {
      const p = m[1].split(/[\s/]+/).filter(Boolean).map(Number);
      return { r: p[0] * 255, g: p[1] * 255, b: p[2] * 255, a: p.length > 3 ? p[3] : 1 };
    }
    throw new Error('colour not understood: ' + s);
  };
  const over = (top, bottom) => {
    const a = top.a + bottom.a * (1 - top.a);
    const mix = k => (top[k] * top.a + bottom[k] * bottom.a * (1 - top.a)) / a;
    return { r: mix('r'), g: mix('g'), b: mix('b'), a };
  };
  const lum = c => {
    const f = v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; };
    return .2126 * f(c.r) + .7152 * f(c.g) + .0722 * f(c.b);
  };
  const ratio = (x, y) => (Math.max(lum(x), lum(y)) + .05) / (Math.min(lum(x), lum(y)) + .05);
  const layers = img => {
    const out = []; let depth = 0, cur = '';
    for (const ch of img) {
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (ch === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
    }
    out.push(cur);
    return out.map(l => (l.match(/(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^)]+\)/g) || []).map(parse)).filter(stops => stops.length);
  };
  const behind = el => {
    const stack = [];
    for (let e = el; e; e = e.parentElement) {
      const cs = getComputedStyle(e);
      const base = parse(cs.backgroundColor);
      const images = cs.backgroundImage !== 'none' && !/url\(/.test(cs.backgroundImage) ? layers(cs.backgroundImage) : [];
      if (images.length || (base && base.a > 0)) stack.push({ base: base && base.a > 0 ? base : null, images });
      if ((base && base.a >= .999) || images.some(stops => stops.every(s => s.a >= .999))) break;
    }
    let colours = [parse(getComputedStyle(document.body).backgroundColor) || { r: 255, g: 255, b: 255, a: 1 }];
    if (colours[0].a < .999) colours = [{ r: 255, g: 255, b: 255, a: 1 }];
    for (let i = stack.length - 1; i >= 0; i--) {
      let next = colours.map(c => (stack[i].base ? over(stack[i].base, c) : c));
      for (let j = stack[i].images.length - 1; j >= 0; j--) next = next.flatMap(c => stack[i].images[j].map(s => over(s, c)));
      colours = next;
    }
    return colours;
  };
  const visible = el => el.checkVisibility
    ? el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
    : el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const roots = [...document.querySelectorAll(rootsSelector)];
  if (!roots.length) return ['nothing matches ' + rootsSelector];
  const problems = [];
  for (const root of roots) {
    for (const el of [root, ...root.querySelectorAll('*')]) {
      const text = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.nodeValue.trim()).join(' ').trim();
      if (!text || el.closest('svg') || el.disabled || !visible(el)) continue;
      const cs = getComputedStyle(el);
      const size = parseFloat(cs.fontSize), bold = Number(cs.fontWeight) >= 700;
      const need = size >= 24 || (size >= 18.66 && bold) ? 3 : 4.5;
      const name = `«${text.slice(0, 40)}» ${el.tagName.toLowerCase()}.${String(el.className).trim().split(/\s+/).join('.')}`;
      try {
        const ink = parse(cs.color);
        const worst = Math.min(...behind(el).map(bg => ratio(ink.a < 1 ? over(ink, bg) : ink, bg)));
        if (worst < need) problems.push(`${name} ${worst.toFixed(2)}:1`);
      } catch (error) { problems.push(`${name} ${error.message}`); }
    }
  }
  return problems;
}

const failures = [];
const check = async (name, run) => {
  try { await run(); } catch (error) { failures.push(name + ': ' + String(error.message).split('\n').slice(0, 12).join('\n')); }
};
const expectReadable = async (page, rootsSelector, label) => {
  const problems = await page.evaluate(unreadableIn, rootsSelector);
  if (problems.length) failures.push(label + ':\n    ' + problems.join('\n    '));
};
const setTheme = theme => page => page.addInitScript(t => { try { localStorage.setItem('gc-staff-theme', t); } catch {} }, theme);
const press = (page, name) => page.getByRole('button', { name, exact: true }).first().click();
const failWith500 = (page, fn, when = () => true) => page.route('**/functions/v1/' + fn + '**', route => {
  if (route.request().method() === 'OPTIONS' || !when()) return route.fallback();
  return route.fulfill({ status: 500, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"error":"down"}' });
});

// Two synthetic Dubai → Erbil manifests, one still a draft with one linked and one unlinked line.
let land = 'list';
const landManifest = (id, status, extra = {}) => ({
  id, manifest_number: 'DXB-EBL-' + id, status, currency: 'USD', created_at: '2026-12-20T08:00:00Z', row_count: 2,
  total_packages: 7, total_pieces: 43, total_weight_kg: 118.5, total_sell_price: 640, linked_rows: 1, unlinked_rows: 1, ...extra,
});
const landLines = [
  { id: 's1', customer_name: 'شیلان ئەحمەد', gc_code: 'GC-1005', shipment_date: '2026-12-20', cargo_type: 'SHEIN', tracking_id: 'GC-2026-4F7A21C9',
    box_count: 4, quantity_pc: 31, weight_kg: 63.5, sell_price: 380, currency: 'USD', gc_linked: true },
  { id: 's2', customer_name: 'کڕیاری تاقیکردنەوە', gc_code: '', shipment_date: '2026-12-20', cargo_type: 'iHerb', tracking_id: null,
    box_count: 3, quantity_pc: 12, weight_kg: 55, sell_price: 260, currency: 'USD', gc_linked: false },
];
const landOverrides = {
  'fn:land-manifests': url => url.searchParams.get('kind') === 'detail'
    ? { manifest: landManifest(url.searchParams.get('id'), 'draft'), lines: landLines }
    : { items: land === 'empty' ? [] : [landManifest('2026-0007', 'draft'), landManifest('2026-0006', 'departed', { linked_rows: 2, unlinked_rows: 0 })] },
};
// One synthetic customer, so the customers page has a «بینین» button.
const operations = url => url.searchParams.get('kind') === 'customers'
  ? { items: [{ id: 'c1000000-0000-4000-8000-000000000001', gc_code: 'GC-1005', code: 'GC-1005', name: 'شیلان ئەحمەد', phone: '+9647500000000',
    whatsapp_phone: '+9647500000000', city: 'هەولێر', is_active: true, shipment_count: 3, outstanding_amount: 0, created_at: '2026-11-10T08:00:00Z' }] }
  : url.searchParams.get('kind') === 'pricing' ? { rates: [], exchange_rates: [], rules: [] } : { ok: true, rows: [], items: [], data: [] };
// A finance reply without the cash ledger: the cash section then shows its warning and retry button.
const noLedger = { kind: 'finance', transactions: [], summary: {}, company_costs: [], customers: [] };
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

const browser = await launchStaffBrowser();
try {
  await check('dark theme, old Excel manifest page', async () => {
    const { page, errors, context } = await staffPage(browser, {
      tab: 'manifest', width: 1280, overrides: landOverrides,
      beforeNavigate: async page => { await setTheme('dark')(page); await failWith500(page, 'land-manifests', () => land === 'error'); },
    });
    try {
      assert.equal(await page.evaluate(() => document.documentElement.dataset.gcTheme), 'dark');
      // The manifest tab offers the old page once its module has loaded.
      await page.waitForFunction(() => typeof window.gcLandManifestOpen === 'function');
      await page.evaluate(() => window.gcStaffLoadTab('manifest'));
      await press(page, 'مانیفێستی Excel (کۆن)');
      await page.locator('.gc-land-manifest-card').first().waitFor();
      await expectReadable(page, '.gc-land-manifest', 'dark manifest list');
      const kurdish = await page.locator('.gc-land-manifest').innerText();
      assert.doesNotMatch(kurdish, /Boxes|pieces/);
      assert.match(kurdish, /کۆگای دوبەی\s*←\s*کۆگای هەولێر/);

      await press(page, 'بینینی وردەکاری');
      await page.locator('.gc-land-saved-line').first().waitFor();
      await press(page, 'دەستکاری');
      await page.locator('#gc-land-edit-row-form').waitFor();
      await expectReadable(page, '.gc-land-manifest', 'dark manifest detail, editing a line');
      await page.setViewportSize({ width: 390, height: 844 });
      await expectReadable(page, '.gc-land-manifest', 'dark manifest detail on a phone');
      await page.setViewportSize({ width: 1280, height: 844 });

      await press(page, '← هەموو مانيفێستەکان');
      await press(page, '＋ مانيفێستی نوێ');
      await page.locator('#gc-land-create-form .gc-land-line').first().waitFor();
      await expectReadable(page, '.gc-land-manifest', 'dark new-manifest form');

      land = 'empty';
      await page.evaluate(() => window.gcLandManifestOpen());
      await page.locator('.gc-land-empty h3').waitFor();
      // Latin codes read left to right inside a Kurdish page, so this arrow must not be turned.
      assert.equal(await page.locator('.gc-land-empty-mark').innerText(), 'DXB → EBL');
      await expectReadable(page, '.gc-land-manifest', 'dark manifest page with no manifests');

      land = 'error';
      await page.evaluate(() => window.gcLandManifestOpen());
      await page.locator('.gc-land-error h3').waitFor();
      await expectReadable(page, '.gc-land-manifest', 'dark manifest page that cannot load');
      assert.deepEqual(errors, []);
    } finally { land = 'list'; await context.close(); }
  });

  await check('dark theme, cash warning', async () => {
    const { page, errors, context } = await staffPage(browser, {
      tab: 'finance', width: 1280, overrides: { 'fn:finance-control': noLedger, 'fn:finance-control/': noLedger }, beforeNavigate: setTheme('dark'),
    });
    try {
      await page.locator('.gc-cash-warning [data-cash-retry]').waitFor();
      await expectReadable(page, '.gc-cash-warning', 'dark cash warning');
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });

  // When the finance report cannot load, the page falls back to the ledger alone and says so.
  await check('dark theme, limited finance warning', async () => {
    const hub = url => url.searchParams.get('kind') === 'finance' ? { transactions: [] } : { ok: true, rows: [], items: [], data: [] };
    const { page, errors, context } = await staffPage(browser, {
      tab: 'finance', width: 1280, overrides: { 'fn:staff-ops-hub': hub, 'fn:staff-ops-hub/': hub },
      beforeNavigate: async page => { await setTheme('dark')(page); await failWith500(page, 'finance-control'); },
    });
    try {
      await page.locator('.gc-fin-warn [data-retry]').waitFor();
      await expectReadable(page, '.gc-fin-warn', 'dark limited finance warning');
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });

  await check('dark theme, dialog kickers and titles', async () => {
    const { page, errors, context } = await staffPage(browser, {
      tab: 'loads-china', width: 1280, overrides: { 'fn:operations-v4': operations, 'fn:operations-v4/': operations }, beforeNavigate: setTheme('dark'),
    });
    // Close the open dialog with its own close button, or Escape where it has none.
    const close = async dialog => {
      const button = page.locator(dialog + ' [data-close]').first();
      if (await button.isVisible()) await button.click();
      else await page.keyboard.press('Escape');
      await page.locator(dialog).waitFor({ state: 'hidden' });
    };
    try {
      await press(page, 'تراکینگی پێشوەختە');
      await page.locator('#glModal .eyebrow').waitFor();
      await expectReadable(page, '#glModal .eyebrow', 'dark loads dialog kicker');
      await close('#glModal');

      await page.evaluate(() => window.gcStaffLoadTab('customers'));
      await press(page, '☎ هاوردەی ژمارەکان');
      await page.locator('#gcoModal .eyebrow').waitFor();
      await expectReadable(page, '#gcoModal .eyebrow', 'dark import dialog kicker');
      await close('#gcoModal');
      await press(page, 'بینین');
      await page.locator('#gcModal .card-head h3').first().waitFor();
      await expectReadable(page, '#gcModal .card-head', 'dark customer details headings');
      await close('#gcModal');

      await page.evaluate(() => window.gcStaffLoadTab('warehouses'));
      await press(page, 'AI فاتورە');
      await page.locator('#gcV5IntModal .eyebrow').waitFor();
      await expectReadable(page, '#gcV5IntModal .eyebrow', 'dark AI invoice dialog kicker');
      await close('#gcV5IntModal');
      await page.locator('#view button').filter({ hasText: 'لە وەرگرتندا' }).filter({ hasText: 'دوبەی' }).first().click();
      await page.locator('#view button').filter({ hasText: 'مێژووی وەرگرتن' }).first().click();
      await page.locator('#newReceipt').click();
      await page.locator('#gcModal .gc-rl-extra-title').waitFor();
      await expectReadable(page, '#gcModal .gc-rl-extra-title', 'dark receive dialog optional fields title');
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });

  // Every section error title is written in the inline red of the dark theme.
  await check('light theme, section and dialog errors', async () => {
    const { page, context } = await staffPage(browser, {
      tab: 'loads-dubai', width: 1280,
      beforeNavigate: async page => {
        await setTheme('light')(page);
        await failWith500(page, 'cargo-loads');
        await failWith500(page, 'invoice-ai');
      },
    });
    const error = async (title, label) => {
      const box = page.locator('#view .empty').filter({ has: page.locator('strong', { hasText: title }) }).first();
      await box.waitFor();
      await expectReadable(page, '#view .empty', label);
    };
    try {
      await error('ئەم بەشە بار نەبوو', 'light error of a section that cannot load');
      await page.evaluate(() => window.gcStaffLoadsRender());
      await error('کارگۆ نەکرایەوە', 'light cargo loads error');
      await page.evaluate(() => window.gcStaffLoadTab('manifest'));
      await error('ئەم بەشە نەکرایەوە', 'light cargo section error');

      // The AI invoice dialog writes its error in the same red.
      await page.evaluate(() => window.gcStaffLoadTab('warehouses'));
      await press(page, 'AI فاتورە');
      await page.locator('#gcAiFile').setInputFiles({ name: 'invoice.png', mimeType: 'image/png', buffer: png });
      await page.locator('#gcAiRun').click();
      await page.locator('#gcAiResult span[style]').waitFor();
      await expectReadable(page, '#gcAiResult', 'light AI invoice error');
    } finally { await context.close(); }
  });
} finally {
  await browser.close();
}
assert.deepEqual(failures, [], '\n' + failures.join('\n'));
console.log('Staff text stays readable on the manifest page, cash warning, dialogs and section errors.');
