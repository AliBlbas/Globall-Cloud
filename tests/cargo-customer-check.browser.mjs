// Real local decoding and OCR. A canvas supplies the camera frames. All
// identities, tracking numbers, labels and server replies are synthetic.
import assert from 'node:assert/strict';
import { launchStaffBrowser, staffPage } from './harness/staff-page.mjs';
import { cargoLoadsMock } from './harness/mock-supabase.mjs';

const browser = await launchStaffBrowser();
const posts = [], summaries = [];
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
        reason: field(body, 'scan_reason'), observed: field(body, 'label_gc'), decision: field(body, 'scan_decision'),
        carrier: field(body, 'carrier'), sentImage: body.includes('filename=') });
    }
    const result = cargoLoadsMock(url, req);
    if (req.method() === 'POST' && req.headers()['content-type']?.startsWith('application/json')) {
      const { action, data } = req.postDataJSON();
      if (action === 'receive_summary' || action === 'review_receive') {
        if (action==='receive_summary') summaries.push(data.trackings);
        const customer={...sampleCustomer,id:data.gc_code,gc_code:data.gc_code,has_account:true};
        return { ...result, parcels:data.trackings.length, customer, review_key:'3'.repeat(64),
          notification:{linked:true,queued:true}, photo_trackings:data.trackings.filter(code=>posts.findLast(p=>p.code===code)?.sentImage),
          item:{...result.item, id:data.item_id, load_id:data.load_id, gc_code:data.gc_code,
            directory_customer_id:customer.id,updated_at:'verified'} };
      }
    }
    return result;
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
const longLabel = (no, gc, angle, caption = false) => page.evaluate(args => window.paintLongLabel(...args), [no, gc, angle, caption]);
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
      window.markTrialFrame?.(ctx,tracking);
    };
    // A long waybill with lowercase print next to a table border, a full
    // sender block between recipient and barcode, and a smaller shop order.
    window.paintLongLabel = (tracking, customer, angle, caption) => {
      const label = document.createElement('canvas'), bar = document.createElement('canvas');
      label.width = 1368; label.height = 1824;
      const g = label.getContext('2d');
      g.fillStyle = '#ecebe4'; g.fillRect(108, 200, 1110, 1572);
      g.fillStyle = '#131316';
      for (const y of [208, 365, 502, 755, 1010, 1238, 1435, 1512, 1752]) g.fillRect(114, y, 1080, 3);
      g.fillRect(165, 502, 4, 508); g.fillRect(1191, 208, 3, 1546);
      g.font = 'bold 60px Arial'; g.fillText('J&T EXPRESS', 130, 330);
      g.font = 'bold 88px Arial'; g.fillText('DX01-XX000-000', 220, 465);
      if (caption) { g.font = 'bold 27px Arial'; g.fillText('RECIPIENT', 186, 546); }
      g.font = 'bold 40px Arial'; g.fillText(customer + ' SAMPLE-712', 176, caption ? 610 : 562);
      g.fillText('+000-000000000', 780, 560);
      g.font = '28px Arial'; g.fillText('TEST WAREHOUSE / SHIPPING', 181, 646);
      g.fillText('Parcel sorting centre - SAMPLE AREA', 181, 689);
      g.font = 'bold 39px Arial'; g.fillText('Sender', 183, 801);
      g.font = '31px Arial'; g.fillText('TEST DISTRIBUTION', 182, 890);
      g.fillText('ORIGIN', 181, 951);
      JsBarcode(bar, tracking, { format: 'CODE128', displayValue: false, width: 5, height: 110, margin: 0 });
      g.drawImage(bar, 204, 1021, 888, 155);
      g.font = '43px Arial'; g.fillText(tracking, 444, 1222);
      g.font = '23px Arial'; g.fillText('Client Order No.', 158, 1549);
      JsBarcode(bar, 'C26000000000000', { format: 'CODE128', displayValue: false, width: 5, height: 110, margin: 0 });
      g.drawImage(bar, 184, 1570, 310, 92);
      ctx.save();
      ctx.fillStyle = '#9ba5ac'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.translate(c.width / 2, c.height / 2);
      ctx.rotate(angle * Math.PI / 180);
      ctx.scale(c.width / label.width, c.width / label.width);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(label, -684, -912);
      ctx.restore();
      window.markTrialFrame?.(ctx,tracking);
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
  const trial = ['100','burst'].includes(process.env.GC_PARCEL_RUN);
  const selected = trial && process.env.GC_TRIAL_OWNER || 'GC-340';
  await page.locator('#glGc').fill(selected);
  await page.waitForFunction(code => document.querySelector('.gl-customer')?.textContent.includes(code), selected);
  await page.locator('#glModal [data-bulk-scan]').click();
  await page.locator('#glModal [data-live]').click();
  await page.waitForSelector('.gc-lr-live video');

  const intake = page.locator('.gc-lr-intake .gc-lr-live-top');
  assert.equal(await intake.locator('.gc-lr-live-title > bdi').textContent(), selected);
  assert.equal(await intake.locator('.gc-lr-route bdi').textContent(), '54');
  if (trial) {
    const {runLabels,runBurst,watchPhotos,verifyPhotos}=await import('./harness/parcel-run.mjs');
    await watchPhotos(page);
    const exercise = process.env.GC_PARCEL_RUN === 'burst' ? runBurst : runLabels;
    await exercise({page,posts,dialog,button,label,longLabel,errors,selected});
    await verifyPhotos(page,posts,selected);
    assert.deepEqual(summaries,[],'camera completion is not approval');
  } else {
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
    assert.ok(await intake.evaluate(el => el.scrollWidth <= el.clientWidth + 1 &&
      [...el.querySelectorAll('bdi, button:not([hidden])')].every(x => {
        const r = x.getBoundingClientRect();
        return r.width > 0 && r.left >= 0 && r.right <= innerWidth + 1 && x.scrollWidth <= x.clientWidth + 1;
      })), 'legible GC, load and controls at ' + width);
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
  assert.equal(await page.locator('.gc-lr-matched').count(), 0, 'do not show a label match for a manual override');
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
  for (const [lang, text] of [['ckb','کۆدی GC'],['ar','اسم المستلم'],['en','recipient']]) {
    await page.evaluate(language => window.GCLocale.set(language), lang);
    assert.ok((await dialog.locator('#gcLrGuidance').innerText()).includes(text));
    assert.ok(await dialog.evaluate(d => d.scrollWidth <= d.clientWidth + 1));
    await shot('guidance-' + lang);
  }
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
  assert.ok(posts.every(p => p.owner === 'GC-340'));
  assert.deepEqual(posts.map(p => p.sentImage), [true, false, true, true],
    'keep the accepted picture, never attach a frame from a different printed GC');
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
  // Simulate a delayed wedge. A short unconfirmed routing code must
  // not be turned into a manually accepted tracking number by timing.
  await page.locator('#gcbCode').focus();
  await page.keyboard.type('81234', { delay: 115 });
  await page.keyboard.press('Enter');
  await page.locator('#glModal [data-skip-add="81234"]').waitFor({state:'attached',timeout:3500});
  assert.equal(posts.length, 4, 'slow hardware cannot submit a short unknown code');
  assert.equal(await page.locator('#gcbGc').inputValue(), 'GC-340');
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
  await longLabel('JTE300000000012', 'gc-240', 2);
  await upload('#glModal [data-label-photo]');
  await waitWarning('other', 'JTE300000000012');
  assert.equal(await dialog.locator('.gc-lr-pair div:first-child bdi').textContent(), 'GC-240');
  await button('skip').click();
  assert.equal(posts.length, 4);
  console.log('✓ A photo with a lowercase recipient and two barcodes uses the courier number and flags the other GC');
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
  await longLabel('JTE300000000013', 'gc-340', 3);
  await received(2);
  assert.equal(posts[5].code, 'JTE300000000013');
  assert.equal(posts[5].owner, 'GC-340');
  assert.equal(posts[5].carrier, 'J&T');
  assert.equal(await page.locator('.gc-lr-matched bdi').innerText(), 'GC-340');
  await page.evaluate(() => window.GCLocale.set('ckb'));
  assert.match(await page.locator('.gc-lr-matched').innerText(), /کۆدی سەر لیبڵ/);
  await shot('long-matched');
  await longLabel('JTE300000000014', 'gc-3401', -3);
  await waitWarning('other', 'JTE300000000014');
  assert.equal(await dialog.locator('.gc-lr-pair div:first-child bdi').textContent(), 'GC-3401');
  assert.equal(posts.length, 6);
  await shot('long-mismatch');
  await page.evaluate(() => window.GCLocale.set('en'));
  await button('skip').click();
  console.log('✓ Lowercase print above a sender block matches exactly, never a longer GC or the shop barcode');

  // With a tilted label the decoder may return a thin horizontal slice
  // of bars. The number sits on a second line, below the recipient heading.
  for (const [number, tilt] of [['JTE900000000703', -8], ['JTE900000000704', 8]]) {
    await longLabel(number, 'gc-3401', tilt, true);
    await waitWarning('other', number);
    assert.equal(await dialog.locator('.gc-lr-pair div:first-child bdi').textContent(), 'GC-3401');
    await button('skip').click();
    assert.equal(posts.length, 6);
  }
  console.log('✓ Both directions of tilt keep the fourth GC digit below the recipient heading');
  const refocusHint = () => page.waitForFunction(() => document.querySelector('.gc-lr-live-hint')?.textContent.includes('Hold the same parcel'));
  await label('50000000000001', '');
  await refocusHint();
  await label('50000000000001', 'GC-340');
  await received(3);
  assert.equal(posts[6].code, '50000000000001');
  assert.ok(!posts[6].carrier);
  assert.equal(await page.locator('.gc-lr-matched bdi').innerText(), 'GC-340');
  assert.equal(posts.length, 7);
  await label('50000000000002', '');
  await refocusHint();
  await label('50000000000003', 'GC-340');
  await waitWarning('missing', '50000000000002');
  assert.equal(await dialog.locator('.gc-lr-pair div:first-child bdi').textContent(), '—');
  assert.equal(posts.length, 7, 'the replacement parcel cannot verify the previous waybill');
  await button('skip').click();
  await received(4);
  assert.equal(posts[7].code, '50000000000003');
  await label('50000000000004', 'GC-240');
  await waitWarning('other', '50000000000004');
  assert.equal(await dialog.locator('.gc-lr-unknown').isVisible(), false);
  await button('skip').click();
  await label('50000000000005', 'GC-340'); // Also a valid GTIN-14
  await waitWarning('unknown', '50000000000005');
  assert.ok(await dialog.locator('.gc-lr-unknown').isVisible());
  await button('skip').click();
  assert.equal(posts.length, 8);
  console.log('✓ Refocus requires the same barcode. A different GC, changed parcel and plausible product number still stop intake');
  await page.locator('.gc-lr-done').click();
  await page.locator('#glModal [data-close]').first().click();
  console.log('✓ Explicit approval overrides a server pre-alert exactly once');

  // The first label may choose the customer or confirm an existing choice.
  // Neither a split print nor punctuation should cause a second confirmation.
  await page.evaluate(() => window.GCLocale.set('ckb'));
  for (const [preset, tracking, print] of [[false, '49900000000143', '[GC-244]'], [true, '49900000000144', 'GC - 244']]) {
    await page.locator('[data-receive]').first().click();
    if (preset) {
      await page.locator('#glGc').fill('GC-244');
      await page.waitForFunction(() => document.querySelector('.gl-customer')?.textContent.includes('GC-244'));
    }
    await page.locator('#glModal [data-bulk-scan]').click();
    await page.locator('#glModal [data-bulk-photo]').uncheck();
    assert.equal(await page.locator('#gcbGc').inputValue(), preset ? 'GC-244' : '');
    await label(tracking, print);
    await upload('#glModal [data-label-photo]');
    await received(1);
    assert.equal(await dialog.count(), 0);
    assert.equal(await page.locator('#gcbGc').inputValue(), 'GC-244');
    assert.equal(posts.at(-1).code, tracking);
    if (!preset) await page.locator('#glModal [data-close]').first().click();
  }
  await label('49900000000145', 'GC-244,');
  await page.locator('#glModal [data-live]').click();
  await received(2);
  await page.waitForTimeout(600);
  assert.equal(await dialog.count(), 0);
  assert.equal(await page.locator('.gc-lr-matched bdi').innerText(), 'GC-244');
  assert.deepEqual(posts.slice(8).map(p => p.code), ['49900000000143', '49900000000144', '49900000000145']);
  assert.ok(posts.slice(8).every(p => p.owner === 'GC-244' && p.observed === 'GC-244' && p.reason === 'match'
    && p.decision === 'accepted' && !p.force && !p.sentImage));
  await shot('gc244-matched');
  // Level the recipient row once, even when the phone first reads the
  // bottom barcode and needs both a half turn and a small correction.
  // Hold two real scan requests in order. The live preview should show
  // the freshest waybill even while an earlier reply is still outstanding.
  const first = '49900000000153', second = '49900000000154';
  const gates = new Map([first, second].map(code => {
    let release;
    const until = new Promise(resolve => { release = resolve; });
    return [code, {until, release}];
  }));
  const endpoint = '**/functions/v1/cargo-loads**';
  const holdReply = async route => {
    const r = route.request();
    const gate = r.method() === 'POST' && gates.get(field(r.postData() || '', 'tracking_number'));
    if (gate) await gate.until;
    return route.fallback();
  };
  const pending = page.locator('.gc-lr-pending');
  const waitingFor = code => page.waitForFunction(code =>
    document.querySelector('.gc-lr-pending bdi')?.textContent === code, code, {timeout:12000});
  await page.route(endpoint, holdReply);
  try {
    await label(first, 'GC-244', {turn:173});
    await waitingFor(first);
    assert.equal(await page.locator('.gc-lr-matched,.gc-lr-live-status.ok,.gc-lr-live-frame.hit').count(),0);
    assert.equal(await dialog.count(),0);
    await label(second, 'GC-244', {turn:-12});
    await waitingFor(second);
    for (const [lang, text] of [['ckb','چاوەڕێی پشتڕاستکردنەوەی سێرڤەر'],['ar','بانتظار تأكيد الخادم'],['en','Awaiting server confirmation']]) {
      await page.evaluate(lang => window.GCLocale.set(lang), lang);
      await pending.getByText(text, {exact:true}).waitFor({timeout:3500});
      assert.equal(await pending.locator('bdi').innerText(), second);
      assert.ok(await pending.evaluate(e => e.scrollWidth <= e.clientWidth + 1));
      await shot('pending-' + lang);
    }
    await shot('pending');
    await page.evaluate(() => window.GCLocale.set('ckb'));
    await received(2);
    assert.equal(posts.length,11,'no receipt before confirmation');
    gates.get(first).release();
    await received(3);
    await waitingFor(second);
    assert.equal(await page.locator('.gc-lr-matched,.gc-lr-live-status.ok,.gc-lr-live-frame.hit').count(),0,'no stale green result');
    assert.equal(posts.at(-1).code,first);
    gates.get(second).release();
    await received(4);
    await pending.waitFor({state:'detached'});
    assert.ok((await page.locator('.gc-lr-live-status.ok').innerText()).includes(second));
    assert.deepEqual(posts.slice(-2).map(p => p.code),[first,second]);
    assert.ok(posts.slice(-2).every(p => p.reason==='match' && p.observed==='GC-244'));
    assert.equal(await dialog.count(),0);
    console.log('✓ A slow server never hides the newest tracking number or confirms a pending parcel in any language');
  } finally {
    for (const gate of gates.values()) gate.release();
    await page.unroute(endpoint, holdReply);
  }
  await label('49900000000146', 'GC-2441');
  await dialog.waitFor();
  assert.equal(await dialog.getAttribute('data-reason'), 'other');
  assert.deepEqual(await dialog.locator('.gc-lr-pair bdi').allTextContents(), ['GC-2441', 'GC-244']);
  assert.equal(posts.length, 13);
  await shot('gc244-other');
  await button('skip').click();
  await page.locator('.gc-lr-done').click();
  await page.locator('#glModal [data-close]').first().click();
  await page.evaluate(() => window.GCLocale.set('en'));
  console.log('✓ First-photo lookup, selected photo and live GC-244 matches post once with no prompt. GC-2441 stops before posting');

  // One answer covers every unreadable label of this scan. A readable code of
  // another customer, two codes or a doubtful number always asks again.
  const openRun = async () => {
    await page.locator('[data-receive]').first().click();
    await page.locator('#glGc').fill('GC-340');
    await page.waitForFunction(() => document.querySelector('.gl-customer')?.textContent.includes('GC-340'));
    await page.locator('#glModal [data-bulk-scan]').click();
    await page.locator('#glModal [data-live]').click();
    await page.waitForSelector('.gc-lr-live video');
  };
  const from = posts.length, covers = dialog.locator('#gcLrCovers');
  await label('', '');
  await openRun();
  await label('49000000000060', 'GC-240');
  await waitWarning('other', '49000000000060');
  assert.equal(await covers.isVisible(), false, 'an answer about another customer never covers later labels');
  await button('accept').click();
  await received(1);
  await label('49000000000061', '');
  await waitWarning('missing', '49000000000061');
  for (const [lang, width, text] of [['ckb', 320, 'هەموو لیبڵە نەخوێندراوەکانی'], ['ar', 390, 'كل الملصقات'], ['en', 390, 'every unreadable label']]) {
    await page.setViewportSize({ width, height: 700 });
    await page.evaluate(lang => window.GCLocale.set(lang), lang);
    assert.ok((await covers.innerText()).includes(text), await covers.innerText());
    if (lang !== 'ckb') assert.ok(!/[ەێۆڕڵ]/.test(await dialog.innerText()), await dialog.innerText());
    assert.ok(await dialog.evaluate(d => d.scrollWidth <= d.clientWidth + 1 && d.getBoundingClientRect().bottom <= innerHeight));
    await shot('covers-' + lang);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await button('accept').click();
  await received(2);
  for (const [i, code] of ['49000000000062', '49000000000063'].entries()) {
    await label(code, '');
    await received(3 + i);
    assert.equal(await dialog.count(), 0, 'the same question is not asked twice in one scan');
    assert.equal(await page.locator('.gc-lr-matched').count(), 0);
    assert.match(await page.locator('.gc-lr-live-status .gc-lr-unread').innerText(), /Could not read the GC code/);
  }
  await shot('unread');
  await label('49000000000064', 'GC-240');
  await waitWarning('other', '49000000000064');
  await button('skip').click();
  await label('49000000000065', 'GC-340', { qrValue: 'GC-240' });
  await waitWarning('multiple', '49000000000065');
  await button('skip').click();
  await label('50000000000005', '');
  await waitWarning('missing', '50000000000005');
  assert.equal(await covers.isVisible(), false, 'a doubtful number is decided one at a time');
  await button('skip').click();
  await label('49000000000066', 'GC-340');
  await received(5);
  assert.equal(await page.locator('.gc-lr-live-status .gc-lr-unread').count(), 0);
  assert.deepEqual(posts.slice(from).map(p => [p.code.slice(-2), p.reason, p.decision, p.owner].join()),
    ['60,other,accepted,GC-340', '61,missing,accepted,GC-340', '62,missing,accepted,GC-340', '63,missing,accepted,GC-340', '66,match,accepted,GC-340']);
  await page.locator('.gc-lr-done').click();
  const unread = page.locator('#glModal [data-list="unread"]');
  await unread.locator('summary').click();
  for (const [lang, text] of [['ckb', 'نەخوێندرایەوە'], ['ar', 'رمز'], ['en', 'code could not be read']]) {
    await page.evaluate(lang => window.GCLocale.set(lang), lang);
    const seen = await unread.innerText();
    assert.ok(seen.includes(text) && seen.includes('3') && /4900000000006[123]/.test(seen), seen);
    if (lang !== 'ckb') assert.ok(!/[ەێۆڕڵ]/.test(seen), seen);
    assert.match(await page.locator('#glModal [data-stats]').innerText(), /3/);
    await shot('unread-list-' + lang);
  }
  assert.equal(await unread.locator('.gcb-row').count(), 3);
  await page.locator('#glModal [data-finish]').click();
  await page.locator('#glModal [data-confirm-review]:enabled').click();
  const kept = page.locator('#glModal [data-summary] [data-list="unread"]');
  await kept.waitFor();
  assert.equal(await kept.locator('.gcb-row').count(), 3, 'the list is still there after the scan');
  assert.match(await page.locator('#glModal .gcb-done .muted').innerText(), /Total for this item type on this load/);
  assert.deepEqual(summaries.at(-1), posts.slice(from).map(p => p.code), 'only the five accepted parcels reach the summary');
  await shot('unread-summary');
  await page.locator('#glModal [data-close]').first().click();

  // A new scan starts with its own question.
  await label('49000000000067', '');
  await openRun();
  await waitWarning('missing', '49000000000067');
  assert.equal(posts.length, from + 5);
  await button('skip').click();
  await page.locator('.gc-lr-done').click();
  await page.locator('#glModal [data-close]').first().click();
  posts.length = from;   // the checks below count their own receipts
  console.log('✓ One yes covers the unreadable labels of one scan, and they stay in a list. Another customer’s code still stops it');

  // Check-in in Erbil uses the same preview but a different request
  // format. A refused carton must remain visible next to a queued carton.
  const refused = '49900000000172', accepted = '49900000000173';
  const arrivals = [];
  const otherLoadCode = '49900000000174', afterLoadCode = '49900000000175';
  const loadA={id:'11111111-1111-4111-8111-111111111111',load_code:'53'};
  const loadB={id:'22222222-2222-4222-8222-222222222222',load_code:'CN-SEA-1'};
  const cartonId='33333333-3333-4333-8333-333333333333';
  const decisions = [];
  let releaseFirst, releaseNext;
  const waitFirst = new Promise(resolve => { releaseFirst = resolve; });
  const waitNext = new Promise(resolve => { releaseNext = resolve; });
  const delayedArrival = async route => {
    const req = route.request();
    if (req.method() !== 'POST' || !req.headers()['content-type']?.includes('application/json')) return route.fallback();
    const {action,data} = req.postDataJSON();
    if (action !== 'erbil_scan') return route.fallback();
    arrivals.push(data.tracking);
    const headers = {'access-control-allow-origin':'*'};
    if (data.tracking===otherLoadCode || data.tracking===afterLoadCode) {
      decisions.push(data);
      if (data.tracking===otherLoadCode && !data.confirmed_load_id) {
        return route.fulfill({status:409,headers,json:{code:'load_confirmation_required',
          expected_load:loadA,actual_load:loadB,tracking_number:data.tracking,parcel_id:cartonId}});
      }
      const approved=data.tracking===otherLoadCode;
      return route.fulfill({headers,json:{
        ok:true,load:approved ? loadB : loadA,item:{id:'mock-line',gc_code:'GC-244',item_type:'fixture'},
        other_load:approved,confirmed_other_load:approved,
        scan:{first_scan:true,kind:'carrier',tracking_number:data.tracking},
        cartons:{expected:2,in_erbil:1,missing:1},load_cartons:{expected:2,in_erbil:1,lines:1,lines_complete:0,receipt_status:'partial'},
      }});
    }
    if (data.tracking === refused) {
      await waitFirst;
      return route.fulfill({status:400,headers,json:{error:'Not registered on any load'}});
    }
    await waitNext;
    return route.fulfill({headers,json:{
      ok:true, load:{id:'mock-load',load_code:'TEST'}, item:{id:'mock-item',gc_code:'GC-244',item_type:'sample'},
      scan:{first_scan:true,kind:'courier',tracking_number:data.tracking},
      cartons:{expected:2,in_erbil:1,missing:1}, load_cartons:{expected:2,in_erbil:1,lines:1,lines_complete:0},
    }});
  };
  await page.route(endpoint, delayedArrival);
  try {
    await page.evaluate(() => window.gcCargoOps.erbilScan());

    // Simulate a delayed camera permission request just after a full
    // scanner insertion. An idle timer cannot submit through an overlay.
    const leftover='GC-244-123456789ABC-C001';
    await page.evaluate(code=>{
      const media=navigator.mediaDevices;
      const original=media.getUserMedia;
      const waiting=new Promise((resolve,reject)=>{
        window.denyCamera=()=>{
          Object.defineProperty(media,'getUserMedia',{value:original, configurable:true});
          reject(new DOMException('Denied','NotAllowedError'));
        };
      });
      Object.defineProperty(media,'getUserMedia',{value:()=>waiting,configurable:true});
      const el=document.getElementById('gcoScanCode');
      el.value=code;
      el.dispatchEvent(new InputEvent('input',{inputType:'insertText',data:code,bubbles:true}));
      document.querySelector('#glModal [data-live]').click();
    },leftover);
    const background = page.locator('#glModal');
    await page.locator('.gc-lr-live video').waitFor();
    await page.waitForTimeout(350);
    assert.equal(await background.evaluate(el=>el.inert),true);
    assert.deepEqual(arrivals,[]);
    assert.equal(await page.locator('#gcoScanCode').inputValue(),leftover);
    await page.evaluate(()=>window.denyCamera());
    await page.locator('.gc-lr-live').waitFor({state:'detached'});
    assert.equal(await background.evaluate(el=>el.inert),false);
    await page.locator('#gcoScanCode').fill('');
    assert.deepEqual(arrivals,[]);
    console.log('✓ Camera permission suspends unfinished hardware input and a denial unlocks the Erbil dialog');
    await label(refused,'GC-244',{qrValue:''});
    await page.locator('#glModal [data-live]').click();
    await waitingFor(refused);
    await label(accepted,'GC-244',{qrValue:''});
    await waitingFor(accepted);
    releaseFirst();
    const refusal = page.locator('.gc-lr-live-status.bad');
    await refusal.waitFor({timeout:5000});
    assert.ok((await refusal.innerText()).includes(refused));
    assert.equal(await pending.locator('bdi').innerText(),accepted);
    for (const [lang, reason] of [['en','This code isn’t registered on any load.'], ['ckb','ئەم کۆدە لەسەر هیچ بارێک تۆمار نەکراوە.'], ['ar','هذا الرمز غير مسجّل في أي حمولة.']]) {
      await page.evaluate(lang => window.GCLocale.set(lang), lang);
      await refusal.getByText(reason, {exact:true}).waitFor({timeout:3500});
      assert.equal(await pending.locator('bdi').innerText(),accepted);
      await shot('refusal-' + lang);
    }
    await page.evaluate(() => window.GCLocale.set('en'));
    releaseNext();
    await page.locator('.gc-lr-live-status.ok').waitFor({timeout:5000});
    await pending.waitFor({state:'detached'});
    assert.ok((await page.locator('.gc-lr-live-status.ok').innerText()).includes(accepted));
    assert.deepEqual(arrivals,[refused,accepted]);
    await page.locator('.gc-lr-done').click();
    // Another look at the last carton after reopening must stay a
    // warning. Do not replay the success flash or restage a receipt.
    await page.locator('#glModal [data-live]').click();
    await page.locator('.gc-lr-live-status.warn').waitFor({timeout:7000});
    assert.equal(await page.locator('#glModal').evaluate(e=>e.inert),true);
    assert.equal(await page.locator('.gc-lr-live-frame.again').count(),1);
    assert.equal(await page.locator('.gc-lr-live-frame.hit').count(),0,'a warning is not a successful scan');
    assert.deepEqual(arrivals,[refused,accepted]);
    await page.locator('.gc-lr-done').click();
    assert.equal(await page.locator('#glModal').evaluate(e=>e.inert),false);
    assert.equal(await page.evaluate(() => window.fakeTrack.readyState), 'ended');
    console.log('✓ Reopening the camera on an already scanned carton gives a warning with no success flash or new receipt');
    await page.locator('#glModal [data-close]').first().click();
    console.log('✓ An earlier Erbil refusal and the latest pending carton are distinct until the next response');
    await page.evaluate(load => window.gcCargoOps.erbilScan(load), loadA);
    await label(otherLoadCode,'GC-244',{qrValue:''});
    await page.locator('#glModal [data-live]').click();
    await dialog.waitFor({timeout:10000});
    assert.equal(await dialog.getAttribute('data-reason'),'load');
    await label(afterLoadCode,'GC-244',{qrValue:''});
    await page.waitForTimeout(850);
    assert.deepEqual(decisions,[{tracking:otherLoadCode,load_id:loadA.id}]);
    assert.equal(await page.locator('.gc-lr-live-status.ok').count(),0);
    await button('accept').click();
    await page.waitForFunction(code=>document.querySelector('.gc-lr-live-status.ok')?.textContent.includes(code),afterLoadCode,{timeout:12000});
    assert.deepEqual(decisions.slice(1),[
      {tracking:otherLoadCode,load_id:loadA.id,confirmed_load_id:loadB.id,confirmed_parcel_id:cartonId},
      {tracking:afterLoadCode,load_id:loadA.id},
    ]);
    await page.locator('.gc-lr-done').click();
    await page.locator('#glModal [data-close]').first().click();
    console.log('✓ Erbil live camera pauses on a different load, confirms just that carton and resumes on the original load');
  } finally {
    releaseFirst(); releaseNext();
    await page.unroute(endpoint, delayedArrival);
  }

  // An unreadable first photo can wait while staff fill in the goods
  // type. A fresh scan of the same waybill can settle missing evidence,
  // but must retain a different code observed in the original photograph.
  for (const [tracking, original, freshPhoto, freshTracking = tracking] of [
    ['49900000000147', 'GC-245', false], ['49900000000148', 'GC-245', true],
    ['49900000000149', '', false], ['49900000000151', 'GC-245', true, '49900000000152'],
  ]) {
    const before = posts.length;
    await page.locator('[data-receive]').first().click();
    await page.locator('#glGc').fill('GC-244');
    await page.waitForFunction(() => document.querySelector('.gl-customer')?.textContent.includes('GC-244'));
    await page.locator('#glModal [data-bulk-scan]').click();
    await page.locator('#gcbType').fill('');
    await label(tracking, original);
    await upload('#glModal [data-label-photo]');
    await page.locator('[data-photo-add]').waitFor();
    assert.equal(posts.length, before);
    await page.locator('#gcbType').fill('GENERAL');
    await label(freshTracking, 'GC-244');
    if (freshPhoto) await upload('#glModal [data-label-photo]');
    else await page.locator('#glModal [data-live]').click();
    if (original && freshTracking === tracking) {
      await dialog.waitFor();
      assert.equal(await dialog.getAttribute('data-reason'), 'multiple');
      assert.match(await dialog.locator('.gc-lr-pair div:first-child bdi').textContent(), /GC-245.*GC-244/);
      await button('skip').click();
      assert.equal(posts.length, before);
    } else {
      await received(1);
      assert.equal(posts.length, before + 1);
      assert.equal(posts.at(-1).code, freshTracking);
      assert.equal(posts.at(-1).reason, 'match');
      assert.equal(await dialog.count(), 0);
      if (freshTracking !== tracking) {
        await page.locator('[data-photo-add]').click();
        await dialog.waitFor();
        assert.equal(await dialog.getAttribute('data-reason'), 'other');
        assert.equal(await dialog.locator('.gc-lr-number bdi').textContent(), tracking);
        await button('skip').click();
        assert.equal(posts.length, before + 1);
      }
    }
    if (!freshPhoto) await page.locator('.gc-lr-done').click();
    await page.locator('#glModal [data-close]').first().click();
  }
  console.log('✓ A fresh match settles a missing read, preserves conflicting evidence and never approves a waiting neighbour');

  // The same GC as the selected customer on a 49-series waybill
  // fills in the single receipt with its photo, ready for the staff review.
  await page.locator('[data-receive]').first().click();
  await page.locator('#glGc').fill('GC-244');
  await page.waitForFunction(() => document.querySelector('.gl-customer')?.textContent.includes('GC-244'));
  await label('49900000000155', 'GC - 244', { turn: -7 });
  const beforeSingle=posts.length;
  await upload('#glModal [data-scan]');
  await page.locator('#glModal [data-dubai-receipt]').filter({hasText:'49900000000155'}).waitFor();
  assert.equal(posts.length,beforeSingle);
  await page.locator('#glModal .gl-submit:enabled').click();
  await page.locator('#glModal .gl-done').waitFor();
  assert.equal(await dialog.count(), 0);
  assert.deepEqual(posts.at(-1), { code: '49900000000155', owner: 'GC-244', observed: 'GC-244', reason: 'match',
    force: undefined, decision: 'accepted', carrier: 'IMILE', sentImage: true });
  await page.locator('#glModal [data-close]:visible').first().click();
  console.log('✓ Single iMile photograph with a split, tilted GC-244 matches and posts once');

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
  await label('50000000000006', 'GC-340');
  await upload('#gcScanPhoto');
  await page.waitForFunction(() => document.querySelector('#gcScanTracking').value === '50000000000006');
  assert.equal(await page.locator('#gcScanCarrier').inputValue(), '', 'do not carry a guessed courier into a numeric label');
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
  assert.equal(posts.length, 16);
  assert.deepEqual(errors, []);
  console.log('✓ Customer lookup reads the GC separately from the tracking and page exit releases the camera');
  }
} catch (error) {
  await shot('failure');
  console.error({ posts, errors, status: await page.locator('#gcScanModal.open .gcs-status, .toast').allInnerTexts(), screen: await page.locator('.gc-lr-live, .gc-lr-review').allInnerTexts() });
  throw error;
} finally { await browser.close(); }
