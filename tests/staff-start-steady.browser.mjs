// While the console starts, a button must not move under a finger that is already on its way to it.
// The section may appear a moment later, but once it can be seen and tapped it stays where it is.
import assert from 'node:assert/strict';
import { launchStaffBrowser, staffPage } from './harness/staff-page.mjs';
import { cargoLoadsMock } from './harness/mock-supabase.mjs';

const browser = await launchStaffBrowser();
const pause = ms => new Promise(done => setTimeout(done, ms));
const overrides = { 'fn:cargo-loads': (url, req) => cargoLoadsMock(url, req) };
const isHeaderFile = url => url.pathname === '/app/staff-workspace.js';

async function open(width) {
  const opened = await staffPage(browser, { tab: 'loads', overrides, width });
  await opened.context.addInitScript(() => {
    const seen = window.gcSeen = [], start = performance.now();
    const look = () => {
      const button = document.querySelector('[data-receive]');
      if (button && getComputedStyle(button).visibility === 'visible') {
        const at = Math.round(button.getBoundingClientRect().top + scrollY);
        if (seen.at(-1)?.at !== at) seen.push({ at, ms: Math.round(performance.now() - start) });
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  return opened;
}

try {
  for (const width of [375, 1280]) {
    const { page, context, errors } = await open(width);
    await page.reload();
    await page.waitForFunction(() => window.__gcStaffEnhancementsLoaded === true);
    await page.waitForTimeout(500);
    const seen = await page.evaluate(() => window.gcSeen);
    assert.ok(seen.length, 'the receive button appears');
    const moved = Math.max(...seen.map(s => s.at)) - Math.min(...seen.map(s => s.at));
    assert.ok(moved <= 2, `the receive button moved ${moved}px at ${width}px wide: ${JSON.stringify(seen)}`);
    // Press as soon as it can be seen and lift the finger 90 ms later, without waiting for the page to settle.
    await page.reload();
    await page.waitForSelector('[data-receive]');
    const [x, y] = await page.locator('[data-receive]').first().evaluate(button => {
      button.scrollIntoView({ block: 'center' });
      const box = button.getBoundingClientRect();
      return [box.left + box.width / 2, box.top + box.height / 2];
    });
    await page.mouse.move(x, y);
    await page.mouse.down();
    await pause(90);
    await page.mouse.up();
    await page.locator('#glGc').waitFor({ timeout: 3000 });
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log('The receive button stays in place from the moment it appears, on a phone and a computer.');

  {
    let probes = 0;
    const { page, context, errors } = await staffPage(browser, { tab:'overview', overrides, width:390,
      beforeNavigate: p => p.route('**/api/ready*', async route => {
        probes++;
        await route.fulfill({json:{ok:true,status:'ready'}});
      }),
    });
    await page.locator('#wsList').waitFor();
    await page.waitForFunction(()=>document.querySelector('#systemStatus')?.dataset.health==='ready');
    assert.equal(probes,1,'header, dashboard and owner badge share one readiness request');
    const results=await page.evaluate(async()=>{
      window.dispatchEvent(new Event('online'));
      return await Promise.all([window.gcStaffReadiness(),window.gcStaffReadiness()]);
    });
    assert.equal(probes,2,'reconnection gets one fresh check');
    assert.ok(results.every(result=>result.ok));
    assert.deepEqual(errors,[]);
    await context.close();
  }
  // The counts on these buttons arrive by themselves, also while a finger is on one of them. Safari gives no click
  // when the pressed words are replaced by others before the finger leaves.
  for (const [tab, name, asked, answer] of [
    ['overview', '[data-biz=warehouse]', '?warehouse_count=1', { ok: true, count: 2 }],
    ['overview', '[data-open-care=list]', '?case_count=1', { ok: true, count: 3 }],
    ['overview', '[data-tool=assurance]', '/api/ready', { ok: false }],
    ['loads-erbil', '[data-tool=erbil-requests]', '?erbil_attention=1', { ok: true, review: 4 }],
  ]) {
    const { page, context, errors } = await staffPage(browser, { tab, overrides, width: 1280 });
    let arrive;
    const pressed = new Promise(done => { arrive = done; });
    await page.route(url => url.search === asked || url.pathname === asked, async route => {
      await pressed;
      await route.fulfill({ json: answer, headers: { 'access-control-allow-origin': '*' } });
    });
    await page.reload();
    await page.waitForFunction(() => window.__gcStaffEnhancementsLoaded === true);
    if (tab === 'overview') await page.locator('[data-ws-space=tools]').click();
    const button = page.locator(name).first();
    await button.scrollIntoViewIfNeeded();
    const words = await button.textContent(), box = await button.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    arrive();
    await page.waitForFunction(([target, before]) => document.querySelector(target).textContent !== before, [name, words]);
    await page.mouse.up();
    await page.locator('dialog[open]').waitFor({ timeout: 3000 })
      .catch(() => assert.fail(`${name}: nothing opened, its count came while it was pressed`));
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log('A button works when its count arrives under the finger.');

  // The console can be drawn before the script that talks to the server is there. The counts wait for it.
  const early = await staffPage(browser, { tab: 'overview', overrides, width: 1280 });
  const held = Promise.withResolvers();
  await early.page.route(url => url.pathname === '/gc-staff-cargo-loads-20261211.js', async route => {
    await held.promise;
    await route.fallback();
  });
  for (const [asked, count] of [['?warehouse_count=1', 2], ['?case_count=1', 3]]) {
    await early.page.route(url => url.search === asked, route => route.fulfill({ json: { ok: true, count }, headers: { 'access-control-allow-origin': '*' } }));
  }
  await early.page.reload({ waitUntil: 'commit' });
  // Chromium draws the console meanwhile. WebKit itself waits for every script: there the counts only have to arrive.
  if (browser.browserType().name() === 'chromium') await early.page.locator('[data-open-care=list]').waitFor({ state: 'attached' });
  held.resolve();
  for (const [name, count] of [['[data-biz=warehouse]', 2], ['[data-open-care=list]', 3]]) {
    await early.page.waitForFunction(([target, number]) => document.querySelector(target)?.textContent.endsWith(' · ' + number), [name, count], { timeout: 15000 })
      .catch(async () => assert.fail(`${name} says "${await early.page.locator(name).first().textContent()}": its count was not asked for again`));
  }
  assert.deepEqual(early.errors, []);
  await early.context.close();
  console.log('The counts arrive when the console is drawn before its last script.');

  // A header file that never arrives must not hide the section for long.
  const { page, context } = await open(375);
  await page.route(isHeaderFile, () => {});
  // The held file can keep the page's load event from ever firing, so do not wait for that event.
  // Without its own time limit the section would stay hidden until the loader gives up after 10 seconds.
  await page.reload({ waitUntil: 'commit' });
  await page.locator('[data-receive]').first().waitFor({ timeout: 8000 });
  await context.close();
  console.log('A header file that never arrives does not hide the section.');
} finally { await browser.close(); }
