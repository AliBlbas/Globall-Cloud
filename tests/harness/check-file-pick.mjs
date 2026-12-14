// Checks the Customer Portal's Kurdish file pickers against the local preview:
// a chosen file's name shows, a form reset clears it, and the native "Choose File"
// text is never visible. Usage: node tests/harness/check-file-pick.mjs [baseUrl]
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium, devices } = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright');
import { installMocks, seedSession } from './mock-supabase.mjs';

const base = process.argv[2] || 'http://localhost:8788';
const browser = await chromium.launch();
const context = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' });
await seedSession(context, 'customer');
const page = await context.newPage();
await installMocks(page, { role: 'customer' });
await page.goto(`${base}/#requests`, { waitUntil: 'load' });
await page.waitForSelector('#reqImage', { state: 'attached', timeout: 20000 });
let failed = 0;
const check = (name, cond, extra = '') => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`); if (!cond) failed++; };
const name = () => page.locator('#reqImage').locator('xpath=..').locator('.file-pick-name').textContent();
check('starts with the Kurdish "no photo" text', (await name()) === 'هیچ وێنەیەک هەڵنەبژێردراوە', await name());
check('native input is transparent', (await page.locator('#reqImage').evaluate((el) => getComputedStyle(el).opacity)) === '0');
const box = await page.locator('#reqImage').boundingBox();
const pick = await page.locator('#reqImage').locator('xpath=..').boundingBox();
check('input covers the whole picker box (inside its 1px border)', box && pick && Math.abs(box.width - pick.width) <= 2 && Math.abs(box.height - pick.height) <= 2, JSON.stringify({ box, pick }));
// Tap the screen where the Kurdish button is drawn, as a person would: the
// transparent input on top must take the tap and open the file chooser.
await page.locator('#reqImage').evaluate((el) => el.scrollIntoView({ block: 'center' }));
await page.waitForTimeout(300);
const btn = await page.locator('.file-pick-btn').first().boundingBox();
const top = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.id || '', [btn.x + btn.width / 2, btn.y + btn.height / 2]);
check('the input is what sits under the Kurdish button', top === 'reqImage', top);
const chooser = page.waitForEvent('filechooser', { timeout: 5000 }).catch(() => null);
await page.touchscreen.tap(btn.x + btn.width / 2, btn.y + btn.height / 2);
check('tapping the Kurdish button opens the file chooser', !!(await chooser));
await page.locator('#reqImage').setInputFiles({ name: 'goods-photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) });
check('shows the chosen file name', (await name()) === 'goods-photo.jpg', await name());
check('marks the picker as filled', await page.locator('#reqImage').locator('xpath=..').evaluate((el) => el.classList.contains('has-file')));
await page.evaluate(() => document.getElementById('requestForm').reset());
await page.waitForTimeout(50);
check('form reset brings back the empty text', (await name()) === 'هیچ وێنەیەک هەڵنەبژێردراوە', await name());
check('no "Choose File" text is visible on the page', !(await page.evaluate(() => document.body.innerText.includes('Choose File') || document.body.innerText.includes('No file chosen'))));
await browser.close();
console.log(failed ? `${failed} check(s) failed` : 'All file picker checks passed');
process.exit(failed ? 1 : 0);
