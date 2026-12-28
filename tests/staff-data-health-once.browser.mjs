// npm run build, then serve the build using tests/harness/dev-server.mjs on port 8788.
//
// The overview's system-status card (staff-os-data-health-panel.js) redraws when
// the overview changes. The overview paints in several steps as each feed
// arrives, so the card is asked to redraw several times within a few
// milliseconds. It must read staff-data-health once for that, not once per step.
import assert from 'node:assert/strict';
import { launchStaffBrowser, staffPage } from './harness/staff-page.mjs';

const browser = await launchStaffBrowser();
try {
  let reads = 0;
  const { page, context, errors } = await staffPage(browser, {
    tab: 'overview',
    beforeNavigate: page => page.route(
      url => url.pathname === '/functions/v1/staff-data-health',
      async route => {
        if (route.request().method() === 'GET') reads++;
        return route.fallback();
      },
    ),
  });
  page.setDefaultTimeout(8000);
  await page.locator('[data-ws-space=tools]').click();
  const card = page.locator('[data-gc-action-center]');
  await card.waitFor();
  await page.waitForLoadState('networkidle');
  assert.equal(reads, 1, 'the first overview paint reads the status once');

  // Reading the session is slow on a busy phone. Several overview steps arrive
  // during that wait; together they must still cause one read.
  await page.evaluate(async () => {
    const auth = window.gcSupabase.auth;
    const getSession = auth.getSession.bind(auth);
    auth.getSession = async () => { await new Promise(r => setTimeout(r, 300)); return getSession(); };
    const view = document.getElementById('view');
    document.querySelector('[data-gc-action-center]').remove();
    for (let step = 0; step < 3; step++) {
      view.append(Object.assign(document.createElement('div'), { className: 'fixture-step' }));
      await new Promise(r => setTimeout(r, 40));
    }
  });
  await card.waitFor();
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(400);
  assert.equal(reads, 2, `overview steps during one slow session read share one status read (saw ${reads - 1})`);
  assert.equal(await card.count(), 1, 'one status card is shown');

  // The refresh button on the card still asks the server again.
  await page.locator('[data-gc-action-refresh]').click();
  await card.waitFor();
  await page.waitForLoadState('networkidle');
  assert.equal(reads, 3, 'refresh reads the status again');
  assert.deepEqual(errors, []);
  await context.close();
  console.log('PASS the system-status card reads staff-data-health once per overview change, and refresh still reads again');
} finally {
  await browser.close();
}
