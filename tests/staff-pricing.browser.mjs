// Runs the production bundle with isolated login, pricing, quote and save responses.
import assert from 'node:assert/strict';
import { launchStaffBrowser, staffPage } from './harness/staff-page.mjs';
import { staffProfile } from './harness/mock-supabase.mjs';

const rates = Array.from({ length: 24 }, (_, i) => ({
  id: 'r' + i, origin_key: ['china','dubai','usa'][i % 3], destination_key: 'erbil',
  transport_mode: ['air','land','sea'][i % 3], product_type: 'Parcel ' + i + (i ? '' : 'X'.repeat(72)),
  unit: i % 3 === 2 ? 'cbm' : 'kg', amount: i + 1.25, currency: i === 1 ? 'IQD' : 'USD',
  is_active: i !== 3, transit_min_days: 3, transit_max_days: 9
}));
rates[4].effective_to = '2021-01-01';
rates[6].effective_from = '2099-01-01';
rates[7].currency = 'AED';
const exchange_rates = [{ id: 'fx', source: 'M'.repeat(80), usd_to_iqd: 1500, effective_on: '2026-10-01' }];
exchange_rates.push(...[1505,1690,1505].map(usd_to_iqd=>({source:'test',base_currency:'USD',quote_currency:'IQD',usd_to_iqd,is_active:true})),
  {rate:9876,base_currency:'USD',quote_currency:'IQD',is_active:false},
  {rate:9988,base_currency:'AED',quote_currency:'IQD',is_active:true});
const quotes = [], edits = [];
let incomplete = true, invalidQuote = false, invalidSave = false;
const api = (url, request) => {
  if (request.method() === 'GET') return url.searchParams.get('kind') !== 'pricing'
    ? { items: [] } : incomplete ? {} : { rates, exchange_rates };
  const { action, data } = request.postDataJSON();
  if (action === 'quote_calculate') {
    quotes.push(data);
    if (invalidQuote) return { ok: true };
    const actual = Number(data.actual_weight);
    const volume = data.length_cm * data.width_cm * data.height_cm / 6000;
    const weight = Math.max(actual, volume);
    return { actual_weight: actual, volumetric_weight: volume, chargeable_weight: weight,
      currency: data.currency, total: weight * Number(data.rate), rate: Number(data.rate) };
  }
  edits.push({ action, data });
  return invalidSave ? {} : { rate: { id: data.id || 'new-row' } };
};
const overrides = { 'fn:operations-v4/': api, 'fn:staff-ops-hub/': api };
const browser = await launchStaffBrowser();
try {
  const { context, page: p, errors } = await staffPage(browser, { tab: 'pricing', overrides });
  p.setDefaultTimeout(8500);
  await p.locator('#view [data-retry]').waitFor();
  assert.equal(await p.locator('#rateCards').count(), 0);
  incomplete = false;
  await p.locator('#view [data-retry]').click();
  const cards = p.locator('#rateCards .rate-card');
  const resize = width => p.setViewportSize({ width, height: width < 375 ? 568 : 844 });
  const fit = async width => {
    const clipped = await p.locator('html, #view, #pricingWorkspace, #activeFxWarning, .rate-card, .rate-line, .rate-filters, .rate-inputs, .exchange-rows, .gc-modal-body, .rate-form, .modal-foot')
      .evaluateAll(nodes => nodes.filter(n => n.clientWidth && n.scrollWidth > n.clientWidth + 1)
        .map(el => [el.id || el.className || el.tagName, el.scrollWidth, el.clientWidth]));
    assert.deepEqual(clipped, [], 'Clipping at width ' + width + ': ' + JSON.stringify(clipped));
  };
  await cards.first().waitFor();
  assert.equal(await p.locator('#activeFxWarning bdi').count(),2);
  await p.locator('#checkFxHistory').click();
  assert.equal(await p.evaluate(()=>document.activeElement?.id),'exchangeHeading');
  assert.equal(edits.length,0);
  assert.equal(await cards.count(), 24);
  assert.equal(await p.locator('[data-edit-rate]').evaluateAll(nodes => new Set(nodes.map(n => n.dataset.editRate)).size), 24);
  for (const i of [2, 3, 4, 6, 7]) assert.equal(await cards.nth(i).locator('[data-use-rate]').count(), 0);
  const widths = [320,360,375,390,430,600,768,900,1024,1280,1366,1440];
  for (const width of widths) { await resize(width); await fit(width); }
  await resize(390);
  await p.locator('#rateSearch').fill('Parcel 23');
  assert.equal(await cards.count(), 1, 'Rows beyond the first fifteen remain searchable');
  await p.locator('#rateMode').selectOption('land');
  assert.equal(await cards.count(), 0);
  await p.locator('#resetRates').click();
  await p.locator('#rateOrigin').selectOption('china');
  assert.equal(await cards.count(), 8);
  await p.locator('#rateState').selectOption('active');
  assert.equal(await cards.count(), 6);
  await p.locator('#resetRates').click();
  const value = key => p.locator('#calcForm [name="' + key + '"]');
  const run = p.locator('#runCalc'), result = p.locator('#calcResult');
  await p.locator('[data-use-rate="r1"]').click();
  assert.equal(await value('rate').inputValue(), '2.25');
  assert.equal(await value('currency').inputValue(), 'IQD');
  assert.equal(await value('transport_mode').inputValue(), 'land');
  await value('actual_weight').fill('-1');
  await run.click();
  assert.equal(quotes.length, 0);
  await value('actual_weight').fill('3');
  await value('length_cm').fill('60');
  await run.click();
  assert.equal(quotes.length, 0, 'Partial dimensions need correction');
  await value('width_cm').fill('20');
  await value('height_cm').fill('30');
  await value('height_cm').press('Enter');
  await result.locator('strong').waitFor();
  assert.equal(await result.locator('strong').innerText(), '13.50 IQD');
  assert.deepEqual(await result.locator('dd').allInnerTexts(), ['3 kg','6 kg','6 kg']);
  assert.equal(quotes.length, 1);
  assert.equal(quotes[0].origin_key, undefined, 'Manual estimates do not invent a route');
  await value('currency').selectOption('USD');
  assert.equal(await value('rate').inputValue(), '');
  assert.equal(await result.innerText(), '');
  await value('rate').fill('4');
  invalidQuote = true;
  await run.click();
  await result.filter({ hasText: 'دووبارە' }).waitFor();
  assert.equal(await result.locator('strong').count(), 0, 'Missing total cannot be displayed as zero');
  invalidQuote = false;
  // A slow answer must not overwrite a calculation for a newer set of inputs.
  const calcRequest = r => r.method() === 'POST' && r.url().endsWith('/operations-v4/') &&
    r.postDataJSON()?.action === 'quote_calculate';
  let release, waiting = true;
  const hold = new Promise(resolve => { release = resolve; });
  const handler = async route => {
    if (waiting && calcRequest(route.request())) { waiting = false; await hold; }
    await route.fallback();
  };
  await p.route('**/operations-v4/', handler);
  const start = p.waitForRequest(calcRequest);
  await run.click();
  const delayed = await start;
  assert.ok(await run.isDisabled());
  await value('actual_weight').fill('10');
  await run.click();
  await result.locator('strong').waitFor();
  assert.equal(await result.locator('strong').innerText(), '40.00 USD');
  release();
  await (await delayed.response()).finished();
  await p.unroute('**/operations-v4/', handler);
  await p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await result.locator('strong').innerText(), '40.00 USD');
  await p.locator('#newRate').click();
  assert.equal(await p.locator('#gcStaffAiButton').isVisible(), false);
  const save = p.locator('#saveRate');
  for (const width of widths) {
    await resize(width); await fit(width);
    const box = await save.boundingBox();
    assert.ok(box && box.y >= 0 && box.y + box.height <= p.viewportSize().height + 1, 'Visible save at ' + width);
  }
  await resize(390);
  await save.click();
  assert.equal(edits.length, 0);
  const input = name => p.locator('#rateForm [name="' + name + '"]');
  for (const [name, text] of Object.entries({ origin_key: 'china', product_type: 'Fixture', amount: '3.20', transit_min_days: '7', transit_max_days: '2' })) {
    await input(name).fill(text);
  }
  await save.click();
  assert.equal(edits.length, 0, 'Reversed transit times are invalid');
  await input('transit_max_days').fill('10');
  await save.evaluate(button => { button.click(); button.click(); });
  await p.locator('#rateForm').waitFor({ state: 'detached' });
  assert.equal(edits.length, 1);
  assert.equal(edits[0].action, 'pricing_create');
  // A second price for the same goods is refused with a reason in the language of the page. What was typed stays.
  const refusal = route => route.request().method() === 'POST' ? route.fulfill({ status: 409, headers: { 'access-control-allow-origin': '*' },
    json: { error: 'This route already has a price for these goods. Change that price instead.' } }) : route.fallback();
  await p.route('**/staff-ops-hub/', refusal);
  await p.locator('#newRate').click();
  for (const [name, text] of Object.entries({ origin_key: 'china', product_type: 'Fixture', amount: '3.20' })) await input(name).fill(text);
  await save.click();
  for (const [lang, reason] of [['ckb', /نرخی ئەم جۆرە کاڵایەی هەیە/], ['ar', /عدّل السعر الحالي/], ['en', /Change that price instead/]]) {
    await p.evaluate(lang => window.GCLocale.set(lang), lang);
    await p.locator('#rateForm [role=alert]').filter({ hasText: reason }).waitFor();
  }
  assert.deepEqual([await input('product_type').inputValue(), await input('amount').inputValue()], ['Fixture', '3.20']);
  await p.evaluate(() => window.GCLocale.set('ckb'));
  await p.locator('.modal [data-close]').first().click();
  await p.locator('#rateForm').waitFor({ state: 'detached' });
  await p.unroute('**/staff-ops-hub/', refusal);
  await p.locator('[data-edit-rate="r23"]').click();
  await p.locator('#editRate [name=amount]').fill('11');
  await p.locator('#saveEditRate').click();
  await p.locator('#editRate').waitFor({ state: 'detached' });
  assert.equal(edits[1].action, 'pricing_update');
  assert.equal(edits[1].data.id, 'r23');
  assert.equal(edits[1].data.amount, 11);
  await p.locator('#newFx').click();
  await p.locator('#fxForm [name=usd_to_iqd]').fill('0');
  await p.locator('#saveFx').click();
  assert.equal(edits.length, 2);
  invalidSave = true;
  await p.locator('#fxForm [name=usd_to_iqd]').fill('1500');
  await p.locator('#saveFx').click();
  await p.locator('#fxForm [role=alert]').filter({ hasText: 'پشتڕاست' }).waitFor();
  assert.equal(edits[2].action, 'fx_update');
  assert.deepEqual(errors, []);
  await context.close();
  for (const role of ['operations','accountant']) {
    const scope = await staffPage(browser, { tab: 'pricing', overrides: {
      ...overrides, 'fn:staff-auth-verify': { authorized: true, staff: { ...staffProfile(), role } }
    } });
    await scope.page.locator('#rateCards').waitFor();
    assert.equal(await scope.page.locator('#newFx,[data-edit-rate]').count(), 0);
    assert.equal(await scope.page.locator('#newRate').count(), role === 'accountant' ? 1 : 0);
    assert.equal(await scope.page.locator('.rate-card').count(), 24);
    assert.deepEqual(scope.errors, []);
    await scope.context.close();
  }
  console.log('Pricing passed for 24 rates, 12 widths, three roles, isolated saves, validation and out-of-order estimates.');
} finally {
  await browser.close();
}
