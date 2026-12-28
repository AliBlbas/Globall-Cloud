// npm run build, then serve the build using tests/harness/dev-server.mjs on port 8788.
// Every page and window of the customer portal, on a phone and on a computer, by day and by
// night: every text and icon button is readable, the main text is strong, and the night shows
// only its own navy and gold. On a phone the controls customers use most are big enough to tap.
// An invoice printed from the night colours is just as readable on white paper.
import assert from 'node:assert/strict';
import { launchStaffBrowser } from './harness/staff-page.mjs';
import { eachCustomerScreen, eachGuestScreen, portalPage } from './harness/portal-screens.mjs';
import { brokenKurdishType, faintPlaceholdersIn, tealIn, unreadableIn, weakInk } from './harness/readable.mjs';

const baseURL = new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8788').origin;

// WCAG and Apple both treat 44px as a comfortable touch target. Checkboxes and radios sit in
// a larger label, and links inside a sentence follow the line height.
function smallTargets() {
  const out = [];
  for (const el of document.querySelectorAll('#appView :is(button,summary,select,a.btn,a.link,input:not([type=hidden],[type=checkbox],[type=radio],[type=file]))')) {
    if (!el.checkVisibility({ checkOpacity:true, checkVisibilityCSS:true })) continue;
    const box = el.getBoundingClientRect();
    if (box.right <= 0 || box.left >= innerWidth) continue;
    if (box.height < 43.5 || box.width < 40) {
      const text = (el.getAttribute('aria-label') || el.innerText || '').trim().replace(/\s+/g,' ').slice(0,40);
      out.push(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''} «${text}» ${Math.round(box.width)}x${Math.round(box.height)}`);
    }
  }
  return out;
}

// A page title of one word that breaks into two lines reads like a mistake.
function brokenTitle() {
  const title = document.querySelector('#viewTitle'), words = document.createRange();
  if (!title.checkVisibility()) return [];
  words.selectNodeContents(title);
  const lines = new Set([...words.getClientRects()].map(box => Math.round(box.top))).size;
  return lines > 1 ? [`the title «${title.textContent}» takes ${lines} lines`] : [];
}

const browser = await launchStaffBrowser();
const problems = new Set(), looks = [];
let seen = 0;
for (const width of [390, 1360]) for (const theme of ['light','dark']) for (const signedIn of [false, true]) looks.push({ width, theme, signedIn });

async function walk({ width, theme, signedIn }) {
  const { context, page, errors } = await portalPage(browser, { baseURL, width, theme, signedIn });
  const look = async name => {
    await page.waitForTimeout(150);
    const add = list => { for (const problem of list) problems.add(`${width} ${theme} ${name}: ${problem}`); };
    add(await page.evaluate(unreadableIn, 'body'));
    add(await page.evaluate(faintPlaceholdersIn, 'body'));
    if (theme === 'dark') add(await page.evaluate(tealIn, 'body'));
    if (theme === 'light' && width === 390) {
      add((await page.evaluate(smallTargets)).map(item => 'too small: ' + item));
      add(await page.evaluate(brokenKurdishType, 'body'));
      add(await page.evaluate(brokenTitle));
    }
    if (name === 'one invoice') {
      await page.emulateMedia({ media:'print' });
      add((await page.evaluate(unreadableIn, '#finDetail')).map(item => 'printed: ' + item));
      await page.emulateMedia({ media:null });
    }
    seen++;
  };
  await (signedIn ? eachCustomerScreen : eachGuestScreen)(page, look);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), theme);
  assert.equal(await page.locator('meta[name="color-scheme"]').getAttribute('content'), theme);
  // WebKit can make the body transparent when it propagates its canvas to the root.
  // Check the actual root colour against the selected palette on both sizes.
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor),
    theme==='dark'?'rgb(10, 18, 36)':'rgb(238, 243, 246)', 'overscroll paper matches the theme');
  for (const weak of await page.evaluate(weakInk, { inks:['--text','--text-2','--muted','--brand-strong'], papers:['--bg','--surface','--surface-2'] }))
    problems.add(`${theme}: ${weak}`);
  for (const message of errors) problems.add(`${width} ${theme} page error: ${message}`);
  await context.close();
}

try {
  await Promise.all([0, 1].map(async () => { while (looks.length) await walk(looks.shift()); }));
} finally { await browser.close(); }
assert.deepEqual([...problems], []);
assert.ok(seen > 100, `only ${seen} screens were seen`);
console.log(`Customer portal text, icons, night colours and touch targets passed on ${seen} screens.`);
