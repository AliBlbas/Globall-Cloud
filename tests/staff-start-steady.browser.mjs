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
