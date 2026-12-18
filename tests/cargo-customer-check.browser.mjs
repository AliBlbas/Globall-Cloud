// Real local decoding and OCR. A canvas supplies the camera frames. All
// identities, tracking numbers, labels and server replies are synthetic.
import assert from 'node:assert/strict';
import { launchStaffBrowser, staffPage } from './harness/staff-page.mjs';
import { cargoLoadsMock } from './harness/mock-supabase.mjs';

const browser = await launchStaffBrowser();
const posts = [];
const field = (body, name) => body.match(new RegExp('name="' + name + '"\\r\\n\\r\\n([^\\r]*)\\r\\n'))?.[1];
const sampleCustomer = { id: 'c0000000-0000-4000-8000-000000000340', name: 'Test', gc_code: 'GC-340', is_active: true };
const overrides = {
  'rest:staff': [{ id: sampleCustomer.id, role: 'admin', branch: 'all', is_active: true }],
  'fn:operations-v4/': url => url.searchParams.get('kind') === 'customers'
    ? { items: [sampleCustomer] } : { items: [], rates: [], exchange_rates: [], rules: [] },
  'fn:account-admin/': { customer: sampleCustomer, customers: [sampleCustomer], shipments: [] },
  'fn:cargo-loads': (url, req) => {
    if (url.searchParams.get('view') === 'customer') {
      const code = url.searchParams.get('code');
      return { ok: true, customer: { id: code, gc_code: code, name: 'Test', is_active: true } };
    }
    if (req.method() === 'POST' && req.headers()['content-type']?.startsWith('multipart/')) {
      const body = req.postData() || '';
      posts.push({ code: field(body, 'tracking_number'), owner: field(body, 'gc_code'), force: field(body, 'prealert_ok'),
        carrier: field(body, 'carrier'), sentImage: body.includes('filename=') });
    }
    return cargoLoadsMock(url, req);
  },
};

const { page, errors } = await staffPage(browser, { tab: 'loads', overrides, width: 390 });
const shot = async name => {
  if (process.env.GC_SCAN_SHOTS) await page.screenshot({ path: process.env.GC_SCAN_SHOTS + '/' + name + '.png' });
};
const dialog = page.locator('.gc-lr-review[open]');
const button = decision => dialog.locator('[data-decision="' + decision + '"]');
const received = n => page.waitForFunction(count => Number(document.querySelector('#glModal [data-count]')?.textContent) === count, n, { timeout: 12000 });
const label = (no, gc, opts = {}) => page.evaluate(args => window.paintLabel(...args), [no, gc, opts]);
const waitWarning = async (reason, code) => {
  await dialog.waitFor({ timeout: 15000 });
  assert.equal(await dialog.getAttribute('data-reason'), reason, await dialog.innerText());
  assert.equal(await dialog.locator('.gc-lr-number bdi').textContent(), code);
  assert.equal(await dialog.locator('.gc-lr-pair div:last-child bdi').textContent(), 'GC-340');
  assert.match(await button('accept').innerText(), /GC-340/);
};
try {
  page.setDefaultTimeout(12000);
  await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 864; c.height = 1536;
    const ctx = c.getContext('2d');
    window.samplePhoto = () => c.toDataURL('image/png').split(',')[1];
    window.paintLabel = async (tracking, customer, { turn = 0, qrValue = 'C26000000000000', second = '' } = {}) => {
      const bar = document.createElement('canvas'), qr = document.createElement('canvas');
      if (qrValue) await QRCode.toCanvas(qr, qrValue, { width: 155, margin: 2 });
      ctx.save();
      ctx.fillStyle = '#9ba5ac'; ctx.fillRect(0, 0, c.width, c.height);
      if (tracking) {
        ctx.translate(c.width / 2, c.height / 2); ctx.rotate(turn * Math.PI / 180); ctx.translate(-c.width / 2, -c.height / 2);
        ctx.fillStyle = 'white'; ctx.fillRect(84, 257, 692, 1015);
        ctx.fillStyle = '#121212'; ctx.font = 'bold 42px Arial'; ctx.fillText('iMile', 124, 365);
        ctx.font = '18px Arial'; ctx.fillText('RefNo C26000000000000', 122, 295);
        ctx.fillText('Shipper   SAMPLE', 115, 463);
        ctx.font = 'bold 25px Arial'; ctx.fillText(customer + ' TEST', 171, 558);
        ctx.font = '19px Arial'; ctx.fillText('Parcel sorting centre', 170, 608);
        ctx.fillText('Invoice Number ' + tracking, 130, 981);
        for (const y of [310, 435, 514, 728, 957, 1000]) ctx.fillRect(91, y, 675, 2);
        const print = (code, x, y) => {
          JsBarcode(bar, code, { format: 'CODE128', height: 98, width: 3, fontSize: 24, margin: 9 });
          ctx.drawImage(bar, x, y, 306, 117);
        };
        print(tracking, 421, 314);
        print(second || tracking, 166, 1116);
        if (qrValue) ctx.drawImage(qr, 604, 528, 132, 132);
      }
      ctx.restore();
    };
    const media = {};
    Object.defineProperty(media, 'getUserMedia', { configurable: true, value: async () => {
      // Each camera acquisition has an independent source. Reusing one
      // stopped canvas stream can leave WebKit waiting for its first frame.
      const sensor = document.createElement('canvas');
      sensor.width = c.width; sensor.height = c.height;
      const camera = sensor.getContext('2d');
      camera.drawImage(c, 0, 0);
      const stream = sensor.captureStream(15);
      window.fakeTrack = stream.getVideoTracks()[0];
      // Simulate a real feed with a changing pixel. WebKit waits for a
      // fresh frame after play() on every newly acquired stream.
      const track = window.fakeTrack;
      let count = 0;
      const timer = setInterval(() => {
        if (track.readyState === 'ended') { clearInterval(timer); return; }
        camera.drawImage(c, 0, 0);
        camera.fillStyle = ++count % 2 ? '#9aa5ac' : '#9ba5ac';
        camera.fillRect(0, 0, 2, 2);
      }, 100);
      return stream;
    } });
    Object.defineProperty(navigator, 'mediaDevices', { value: media, configurable: true });
  });
  await page.locator('[data-receive]').first().click();
  await page.locator('#glGc').fill('GC-340');
  await page.waitForFunction(() => document.querySelector('.gl-customer')?.textContent.includes('GC-340'));
  await page.locator('#glModal [data-bulk-scan]').click();
  await page.locator('#glModal [data-live]').click();
  await page.waitForSelector('.gc-lr-live video');

  await label('49000000000027', 'GC-240', { turn: 2 });
  await waitWarning('other', '49000000000027');
  assert.equal(await dialog.locator('.gc-lr-pair div:first-child bdi').textContent(), 'GC-240');
  assert.equal(await button('skip').evaluate(b => b === document.activeElement), true);
  assert.equal(posts.length, 0);
  for (const [language, width, expected] of [['ckb', 390, 'کۆدی کڕیار جیاوازە'], ['ar', 320, 'رمز العميل مختلف'], ['en', 430, 'Customer codes do not match'], ['en', 1280, 'Customer codes do not match']]) {
    await page.setViewportSize({ width, height: width === 1280 ? 800 : 844 });
    await page.evaluate(lang => window.GCLocale.set(lang), language);
    assert.ok((await dialog.innerText()).includes(expected), await dialog.innerText());
    assert.ok(await dialog.evaluate(d => d.scrollWidth <= d.clientWidth + 1 && d.getBoundingClientRect().bottom <= innerHeight));
    await shot(language + width);
  }
  console.log('✓ A printed GC mismatch blocks the first write and offers a safe default in all three languages');
  await page.setViewportSize({ width: 390, height: 844 });
  await label('49000000000028', 'GC-340');
  await page.waitForTimeout(400);
  assert.equal(posts.length, 0, 'the next parcel must wait for a decision');
  await button('skip').click();
  await received(1);
  assert.deepEqual(posts.map(p => p.code), ['49000000000028']);
  await page.waitForTimeout(550);
  assert.equal(posts.length, 1, 'same tracking printed twice or kept in view');
  await shot('accepted');
  assert.equal(posts[0].carrier, 'IMILE');
  console.log('✓ The next matching parcel resumes automatically and is counted once despite two barcodes and a shop QR');
  await label('49000000000029', 'GC-240');
  await waitWarning('other', '49000000000029');
  assert.equal(posts.length, 1);
  await button('accept').click();
  await received(2);
  assert.equal(posts[1].code, '49000000000029');
  assert.ok(!posts[1].force, 'a label override is not an override of a server pre-alert');
  await label('49000000000030', 'GC-240');
  await waitWarning('other', '49000000000030');
  await label('49000000000030', 'GC-340');
  await button('retry').click();
  await received(3);
  assert.equal(posts[2].code, '49000000000030');
  assert.equal(await page.locator('#gcbGc').inputValue(), 'GC-340');
  console.log('✓ An override applies to one parcel only. A rescan verifies the new frame for the same tracking');
  await label('49000000000031', '');
  await waitWarning('missing', '49000000000031');
  assert.equal(posts.length, 3);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  assert.ok(await page.locator('.gc-lr-live').isVisible());
  await label('49000000000032', 'GC-340', { qrValue: 'GC-240' });
  await waitWarning('multiple', '49000000000032');
  assert.equal(posts.length, 3);
  await button('skip').click();
  console.log('✓ Missing print and conflicting codes in the same frame never go straight into the queue');
  await label('49000000000033', 'GC-340', { second: '49000000000034' });
  await page.waitForSelector('.gc-lr-live-hint:has-text("Multiple tracking numbers")');
  assert.equal(posts.length, 3);
  await label('49000000000035', 'GC-340');
  await received(4);
  assert.ok(posts.every(p => p.owner === 'GC-340' && !p.sentImage));
  assert.deepEqual(posts.map(p => p.code), ['49000000000028','49000000000029','49000000000030','49000000000035']);
  await label('49000000000036', 'GC-240');
  await waitWarning('other', '49000000000036');
  await page.evaluate(() => window.gcCargoKit.closeModal());
  await dialog.waitFor({ state: 'detached' });
  await page.waitForFunction(() => window.fakeTrack.readyState === 'ended');
  assert.equal(posts.length, 4);
  assert.deepEqual(errors, []);
  console.log('✓ Multiple waybills are blocked. Closing while a decision is pending stops the camera with no late write');

  // The same safety check also covers selecting an image from a phone.
  const upload = async selector => {
    const file = { name: 'label-test.png', mimeType: 'image/png', buffer: Buffer.from(await page.evaluate(() => window.samplePhoto()), 'base64') };
    const pick = page.waitForEvent('filechooser');
    await page.locator(selector).click();
    await (await pick).setFiles(file);
  };
  await page.locator('[data-receive]').first().click();
  await page.locator('#glGc').fill('GC-340');
  await page.waitForFunction(() => document.querySelector('.gl-customer')?.textContent.includes('GC-340'));
  // A scanner may type the full QR instead of just the tracking number.
  await page.locator('#glTrack').fill('AWB:49000000000043 GC-240');
  await page.locator('#glTrack').press('Enter');
  await waitWarning('other','49000000000043');
  await button('skip').click();
  assert.equal(await page.locator('#glTrack').inputValue(), '');
  await page.locator('#glTrack').fill('SHEIN2026120001');
  await page.locator('#glModal form[data-form]').evaluate(f => f.requestSubmit());
  await waitWarning('prealert', 'SHEIN2026120001');
  assert.match(await dialog.innerText(), /GC-1012/);
  assert.equal(posts.length, 4);
  await button('skip').click();
  await page.locator('#glTrack').fill('');
  console.log('✓ Single-parcel input checks the GC in a shipping QR and waits for pre-alerts even on immediate submission');
  await upload('#glModal [data-scan]');
  await waitWarning('other','49000000000036');
  await button('skip').click();
  assert.equal(await page.locator('#glTrack').inputValue(), '');
  assert.equal(await page.locator('#glGc').inputValue(), 'GC-340');
  await upload('#glModal [data-scan]');
  await waitWarning('other','49000000000036');
  await button('accept').click();
  await page.waitForFunction(() => document.querySelector('#glTrack').value === '49000000000036');
  assert.equal(await page.locator('#glGc').inputValue(), 'GC-340');
  assert.equal(await page.locator('#glModal [data-thumbs] img').count(), 0);
  assert.equal(posts.length, 4);
  await page.locator('#glModal [data-bulk-scan]').click();
  await upload('#glModal [data-label-photo]');
  await waitWarning('other','49000000000036');
  assert.equal(await page.locator('#gcbGc').inputValue(), 'GC-340');
  await button('skip').click();
  await page.locator('#gcbCode').fill('AWB:49000000000037|GC-340|GC-240');
  await page.locator('#gcbCode').press('Enter');
  await waitWarning('multiple','49000000000037');
  assert.match(await dialog.locator('.gc-lr-pair div:first-child bdi').innerText(), /GC-340.*GC-240/);
  await button('skip').click();
  await page.locator('#gcbCode').fill('AWB:49000000000037 GC-240');
  await page.locator('#gcbCode').press('Enter');
  await waitWarning('other','49000000000037');
  await button('skip').click();
  assert.equal(posts.length, 4);
  console.log('✓ A photo never swaps a selected customer or attaches another customer’s label. Encoded keyboard input is checked too');

  let prealerts = 0;
  await page.route('**/functions/v1/cargo-loads**', route => {
    const request = route.request(), body = request.postData() || '';
    if (request.method() !== 'POST' || field(body,'tracking_number') !== '49000000000038' || field(body,'prealert_ok')) return route.fallback();
    prealerts++;
    return route.fulfill({ status: 409, headers: { 'access-control-allow-origin': '*' },
      json: { code: 'prealert_other_customer', owner: { gc_code: 'GC-241' }, error: 'Pre-alert conflict' } });
  });
  await label('49000000000038', 'GC-340');
  await page.locator('#glModal [data-live]').click();
  await waitWarning('prealert','49000000000038');
  assert.match(await dialog.innerText(), /GC-241/);
  assert.equal(posts.length, 4);
  await button('accept').click();
  await received(1);
  assert.equal(prealerts, 1);
  assert.equal(posts.length, 5);
  assert.equal(posts[4].force, '1');
  assert.equal(posts[4].owner, 'GC-340');
  await page.locator('.gc-lr-done').click();
  await page.locator('#glModal [data-close]').first().click();
  console.log('✓ Explicit approval overrides a server pre-alert exactly once');

  await page.evaluate(() => window.gcOpenTrackingIntake());
  await page.locator('#gcScanQuery').fill('GC-340');
  await page.locator('#gcScanSearch').click();
  await page.locator('#gcScanCustomers .gcs-customer').first().click();
  await label('49000000000039', 'GC-240');
  await page.locator('#gcScanStart').click();
  await waitWarning('other','49000000000039');
  await button('skip').click();
  assert.equal(await page.locator('#gcScanTracking').inputValue(), '');
  await label('49000000000040', 'GC-340');
  await page.waitForFunction(() => document.querySelector('#gcScanTracking').value === '49000000000040');
  await page.locator('.gc-lr-live').waitFor({ state: 'detached' });
  assert.equal(await page.locator('#gcScanCarrier').inputValue(), 'IMILE');
  assert.equal(await page.locator('#gcScanSave').isEnabled(), true);
  await label('49000000000041', 'GC-240');
  await upload('#gcScanPhoto');
  await waitWarning('other','49000000000041');
  await button('skip').click();
  assert.equal(await page.locator('#gcScanTracking').inputValue(), '49000000000040');
  assert.equal(await page.locator('#gcScanSave').isEnabled(), false);
  await page.locator('#gcScanClose').click();
  assert.deepEqual(errors, []);
  console.log('✓ Warehouse receipt intake checks live and uploaded labels before staging evidence');

  await page.evaluate(() => window.gcStaffLoadTab('customers'));
  await label('49000000000042', 'GC-340');
  await page.locator('#customerScanner').click();
  await page.locator('#gcModalTitle').waitFor();
  assert.match(await page.locator('#gcModalTitle').innerText(), /GC-340/);
  assert.equal(await page.locator('.gc-lr-live').count(), 0);
  await page.locator('#gcModal [data-close]').first().click();
  await label('', '');
  await page.locator('#customerScanner').click();
  await page.waitForFunction(() => window.fakeTrack.readyState === 'live');
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await page.waitForFunction(() => window.fakeTrack.readyState === 'ended');
  assert.equal(await page.locator('.gc-lr-live').count(), 0);
  assert.equal(posts.length, 5);
  assert.deepEqual(errors, []);
  console.log('✓ Customer lookup reads the GC separately from the tracking and page exit releases the camera');
} catch (error) {
  await shot('failure');
  console.error({ posts, errors, status: await page.locator('#gcScanModal.open .gcs-status, .toast').allInnerTexts(), screen: await page.locator('.gc-lr-live, .gc-lr-review').allInnerTexts() });
  throw error;
} finally { await browser.close(); }
