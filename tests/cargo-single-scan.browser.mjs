// Single-receipt scanner. Only synthetic parcels and customers are used.
// staffPage intercepts every backend request including photo uploads.
import assert from 'node:assert/strict';
import { launchStaffBrowser, staffPage } from './harness/staff-page.mjs';
import { cargoLoadsMock } from './harness/mock-supabase.mjs';

const browser = await launchStaffBrowser();
const posts = [], lookups = [];
const customer = gc => ({ id: gc, gc_code: gc, name: 'TEST', is_active: true });
const overrides = {
  'rest:staff': [{ id: 'c0000000-0000-4000-8000-000000000244', role: 'admin', branch: 'all', is_active: true }],
  'fn:cargo-loads': (url, req) => {
    const view = url.searchParams.get('view'), t = url.searchParams.get('tracking');
    if (view === 'parcel') lookups.push(t);
    if (view === 'parcel' && t === 'JTE300000000169') return {ok:true};
    if (view === 'customer') return { ok: true, customer: customer(url.searchParams.get('code')) };
    if (view === 'parcel' && t === 'JTE300000000162') return { ok: true, prealert: { expected_boxes: 3, customer: customer('GC-244') } };
    if (view === 'parcel' && t === 'JTE300000000163') return { ok: true, prealert: { origin: 'china', customer: customer('GC-244') } };
    if (view === 'parcel' && t === 'JTE300000000156') return { ok: true, prealert: { tracking_number: t, customer: customer('GC-240') } };
    if (view === 'parcel' && t === 'JTE300000000157') return { ok: true, parcel: { tracking_number: t, load_code: '88', gc_code: 'GC-244' } };
    if (req.method() === 'POST' && req.headers()['content-type']?.startsWith('multipart/')) {
      const body = req.postData() || '';
      const value = name => body.match(new RegExp('name="' + name + '"\\r\\n\\r\\n([^\\r]*)\\r\\n'))?.[1];
      const row = { code: value('tracking_number'), owner: value('gc_code'), label: value('label_gc'), reason: value('scan_reason'),
        carrier: value('carrier'), boxes: value('boxes'), pieces: value('pieces'), onePerCode: value('photo_pieces') === '1', photo: body.includes('filename='), bulk: value('bulk') === '1' };
      posts.push(row);
      return { ...cargoLoadsMock(url, req), customer: customer(row.owner), tracking_number: row.code,
        item: { id: '00000000-0000-4000-8000-000000000953', item_type: 'TEST', boxes: Number(row.boxes), pieces: Number(row.pieces) },
        notification: { queued: false }, whatsapp_text: 'TEST' };
    }
    return cargoLoadsMock(url, req);
  },
};
const { page, errors } = await staffPage(browser, { tab: 'loads', overrides, width: 390 });
const q = selector => page.locator(selector).first();
const shot = async name => {
  if (process.env.GC_SCAN_SHOTS) await page.screenshot({ path: process.env.GC_SCAN_SHOTS + '/' + name + '.png' });
};
const dialog = q('.gc-lr-review[open]');
const open = async gc => {
  await q('[data-receive]').click();
  if (gc) {
    await q('#glGc').fill(gc);
    await page.waitForFunction(selected => document.querySelector('#glModal .gl-customer')?.textContent.includes(selected), gc);
  }
};
const close = async () => {
  await q('#glModal [data-close]:visible').click();
  await page.locator('#glModal').waitFor({ state: 'detached' });
};
const paint = async (tracking, gc, layout) =>
  page.evaluate(async ([code, owner, style]) => {
    const card = document.createElement('canvas');
    const sideways = style === 'sideways';
    card.width = sideways ? 1280 : 1152;
    card.height = sideways ? 960 : 2048;
    const g = card.getContext('2d');
    const bar = (number, x, y, width, height) => {
      const img = document.createElement('canvas');
      JsBarcode(img, number, { format: 'CODE128', displayValue: false, width: 4, height: 100, margin: 0 });
      g.drawImage(img, x, y, width, height);
    };
    const print = (font, text, x, y) => { g.font = font + ' Arial'; g.fillText(text, x, y); };
    g.fillStyle = sideways ? '#a1896e' : '#ddd';
    g.fillRect(0, 0, card.width, card.height);
    if (sideways) {
      // A quarter turn. A separate sorting QR on the carton is not a waybill.
      g.translate(0, 960); g.rotate(-Math.PI / 2);
      const qr = document.createElement('canvas');
      await QRCode.toCanvas(qr, '177000000000828', { width: 166, margin: 3 });
      g.fillStyle = '#fff'; g.fillRect(182, 96, 392, 256);
      g.drawImage(qr, 365, 137);
      g.fillStyle = '#111'; print('bold 21px', 'SORT  828', 201, 176);
      print('bold 21px', '177,000,000,000,828', 296, 334);
      g.translate(127, 386); g.scale(0.73, 0.73);
    } else {
      // Repeated recipient code, angled print, shop reference at both ends.
      g.translate(124, 394); g.rotate(0.066);
    }
    g.fillStyle = '#faf9f6'; g.fillRect(0, 0, 920, 1325);
    g.fillStyle = '#161719';
    for (const y of [94, 202, 316, 516, 716, 920, 1160]) g.fillRect(3, y, 909, 2);
    g.fillRect(49, 316, 3, 400);
    print('bold 34px', 'DX-AE-JT02CVM26000000000123', 12, 76);
    print('bold 66px', 'J&T EXPRESS', 20, 180);
    print('bold 27px', 'STANDARD', 660, 150);
    print('bold 62px', 'DB01-DB002-004', 112, 287);
    // The second GC extends past the centre of the label. A narrow
    // recipient crop can turn GC-370 into a spurious GC-37 or hide a conflict.
    const recipient = (style === 'repeat' || style === 'compressed') ? 'TEST CUSTOMER ' + owner + ' ' + owner
      : style === 'conflict' ? 'TEST CUSTOMER ' + owner + ' GC-338' : owner + ' TEST';
    print('bold 31px', recipient, 60, 361);
    print('bold 30px', '+000-000000000', 642, 361);
    print('22px', 'SAMPLE DISTRIBUTION CENTRE', 63, 430);
    print('bold 31px', 'SENDER', 63, 573);
    print('26px', 'Warehouse / TEST', 63, 636);
    bar(code, 68, 732, 773, 130);
    print('36px', code, 248, 904);
    print('25px', 'TEST ITEMS', 70, 990);
    print('24px', 'Client Order No.', 53, 1198);
    bar('M26000000000123', 52, 1212, 309, 76);
    print('20px', 'M26000000000123', 76, 1314);
    if (style !== 'compressed') return card.toDataURL();
    // A small JPEG at a combined tilt of ~12°. No horizontal scan
    // line intersects every bar before levelling the code.
    const tilted = document.createElement('canvas'), ctx = tilted.getContext('2d');
    const angle = 8 * Math.PI / 180, scale = 0.64, a = Math.cos(angle), b = Math.sin(angle);
    tilted.width = Math.round(scale * (a * card.width + b * card.height));
    tilted.height = Math.round(scale * (b * card.width + a * card.height));
    ctx.fillStyle = '#91857e'; ctx.fillRect(0, 0, tilted.width, tilted.height);
    ctx.translate(tilted.width / 2, tilted.height / 2);
    ctx.rotate(angle); ctx.scale(scale, scale);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(card, -card.width / 2, -card.height / 2);
    return tilted.toDataURL('image/jpeg', 0.66);
  }, [tracking, gc, layout]);
const upload = async (tracking, gc, layout) => {
  const [header, data] = (await paint(tracking, gc, layout)).split(',');
  const jpeg = header.startsWith('data:image/jpeg');
  const picked = page.waitForEvent('filechooser');
  await q('#glModal [data-scan]').click();
  await (await picked).setFiles({ name: jpeg ? 'synthetic.jpg' : 'synthetic.png', mimeType: jpeg ? 'image/jpeg' : 'image/png', buffer: Buffer.from(data, 'base64') });
};
const camera = data => page.evaluate(async url => {
  const image = new Image();
  image.src = url;
  await image.decode();
  const view = document.createElement('canvas');
  view.width = image.width; view.height = image.height;
  const g = view.getContext('2d');
  g.drawImage(image, 0, 0);
  // As the operator moves to the next carton the secondary QR can
  // remain in view by itself. It must not interrupt an accepted waybill.
  window.onlySortingSticker = () => {
    g.fillStyle = '#a1896e';
    g.fillRect(375, 0, view.width - 375, view.height);
    window.extraPrompt = false;
    const observer = new MutationObserver(() => {
      if (document.querySelector('.gc-lr-review[open]') ||
          document.querySelector('.gc-lr-live-hint')?.textContent.includes('دەخوێنرێتەوە')) window.extraPrompt = true;
    });
    observer.observe(document.querySelector('.gc-lr-live'), { childList: true, subtree: true });
  };
  const media = { getUserMedia: async () => {
    const stream = view.captureStream(15), track = stream.getVideoTracks()[0];
    let tick = 0;
    const timer = setInterval(() => {
      if (track.readyState === 'ended') return clearInterval(timer);
      g.fillStyle = ++tick % 2 ? '#aaa' : '#999';
      g.fillRect(0, 0, 2, 2);
    }, 90);
    return stream;
  } };
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: media });
}, data);
try {
  page.setDefaultTimeout(18000);
  await page.evaluate(() => window.GCLocale.set('ckb'));
  for (const [tracking, gc, layout, preset] of [
    ['JTE300000000153', 'GC-244', 'plain', true],
    ['JTE300000000154', 'GC-338', 'sideways', false],
    ['JTE300000000155', 'GC-370', 'repeat', true],
  ]) {
    await open(preset ? gc : '');
    const before = posts.length;
    if (!before) {
      for (const [lang, phrase] of [['ar', 'مسح تلقائي'], ['en', 'Auto-scan'], ['ckb', 'خۆکار']]) {
        await page.evaluate(code => window.GCLocale.set(code), lang);
        await page.waitForFunction(text => document.querySelector('#glModal [data-scan] small')?.textContent.includes(text), phrase);
        for (const width of [320, 375, 430, 768, 820, 1366, 390]) {
          await page.setViewportSize({ width, height: 844 });
          // WebKit can deliver the viewport resize before the grid relayout.
          await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
          const readable = await page.locator('#glModal .gl-scan-btn').evaluateAll(nodes => nodes.map(button => {
            const sub = button.querySelector('small');
            return getComputedStyle(button).color === getComputedStyle(sub).color
              && button.scrollWidth <= button.clientWidth + 1 && button.scrollHeight <= button.clientHeight + 1
              && button.getBoundingClientRect().left >= 0 && button.getBoundingClientRect().right <= innerWidth;
          }));
          assert.deepEqual(readable, [true, true], lang + ' at ' + width);
        }
        await shot('intake-' + lang);
      }
    }
    if (preset) await q('#glBoxes').fill('2');
    await upload(tracking, gc, layout);
    await q('[data-dubai-receipt]:visible').waitFor();
    await q('.gl-submit:enabled').waitFor();
    assert.equal(posts.length,before,'verified label waits for review');
    const check = await q('[data-dubai-receipt]').innerText();
    assert.ok(check.includes(tracking) && check.includes(gc),check);
    await shot('before-confirm-'+gc);
    await q('.gl-submit').click();
    await q('#glModal [data-result] .gl-done').waitFor();
    assert.equal(posts.length, before + 1);
    assert.equal(lookups.filter(t => t === tracking).length,1,'one waybill lookup per confirmed receipt');
    assert.equal(await dialog.count(), 0);
    assert.deepEqual(posts.at(-1), { code: tracking, owner: gc, label: gc, reason: 'match', carrier: 'J&T',
      boxes: preset ? '2' : '0', pieces: preset ? '0' : '1', onePerCode: !preset, photo: true, bulk: false });
    assert.match(await q('.gl-done-head').innerText(), new RegExp(gc));
    await shot('single-' + gc);
    // A delayed key event after the receipt is already open cannot repeat it.
    await q('#glModal [data-form]').evaluate(f => f.requestSubmit());
    await page.waitForTimeout(100);
    assert.equal(posts.length, before + 1);
    console.log('✓ Single receipt auto-filled, reviewed and explicitly approved', layout, gc);
    await close();
  }
  // A regular camera picture, with a different GC only in the printed
  // recipient row, must never be attached to this customer's account.
  await open('GC-244');
  {
    const before = posts.length;
    const [header, data] = (await paint('JTE300000000158', 'GC-370', 'repeat')).split(',');
    await q('#glPhotoInCamera').setInputFiles({name:'other.png', mimeType:header.split(/[;:]/)[1], buffer:Buffer.from(data,'base64')});
    await page.waitForFunction(()=>document.querySelector('[data-code-note]')?.innerText.includes('ناگونجێت'),null,{timeout:23000});
    assert.equal(await q('#glTrack').inputValue(),'JTE300000000158');
    await q('.gl-submit').click();
    assert.equal(posts.length,before);
    await q('[data-rm]').click();
    assert.equal(await q('#glTrack').inputValue(),'');
    assert.equal(await q('#glPieces').inputValue(),'0');
    assert.equal(await q('#glBoxes').inputValue(),'1');
    console.log('✓ The ordinary camera checks printed recipient GC and removal clears the matched number and count');
  }
  await close();
  await open('GC-244');
  await upload('JTE300000000158', 'GC-370', 'repeat');
  await dialog.waitFor();
  assert.equal(await dialog.getAttribute('data-reason'), 'other');
  assert.deepEqual(await dialog.locator('.gc-lr-pair bdi').allTextContents(), ['GC-370', 'GC-244']);
  assert.equal(posts.length, 3);
  await shot('single-mismatch');
  // Arabic used to split GC-244 at the hyphen at iPhone width.
  // Switching languages during review must keep the same owner and decision.
  for (const [lang, start] of [['ar', 'هل أنت'], ['en', 'Are you sure'], ['ckb', 'دڵنیایت']]) {
    await page.evaluate(code => window.GCLocale.set(code), lang);
    const question = dialog.locator('#gcLrQuestion');
    assert.ok((await question.innerText()).startsWith(start));
    const codes = await dialog.locator('#gcLrQuestion bdi, [data-decision=accept] bdi').evaluateAll(nodes =>
      nodes.map(node => {
        const range = document.createRange();
        range.selectNodeContents(node);
        const lines = new Set(Array.from(range.getClientRects(), r => Math.round(r.top)));
        return [node.textContent, lines.size];
      }));
    assert.deepEqual(codes, [['GC-244', 1], ['GC-244', 1]], lang);
    assert.equal(posts.length, 3);
  }
  await q('[data-decision="skip"]').click();
  await close();
  await open('GC-370');
  await upload('JTE300000000168', 'GC-370', 'conflict');
  await dialog.waitFor();
  assert.equal(await dialog.getAttribute('data-reason'), 'multiple');
  assert.match(await dialog.locator('.gc-lr-pair div:first-child bdi').textContent(), /GC-370.*GC-338/);
  assert.equal(posts.length, 3);
  await q('[data-decision="skip"]').click();
  await close();
  for (const [tracking, kind] of [
    ['JTE300000000156', 'prealert'], ['JTE300000000157', 'duplicate'], ['JTE300000000159', 'empty'],
    ['JTE300000000162', 'carton mismatch'], ['JTE300000000163', 'origin mismatch'],
    ['JTE300000000164', 'fraction'], ['JTE300000000165', 'previous tracking'],
    ['JTE300000000169', 'incomplete response'],
  ]) {
    await open('GC-244');
    if (kind === 'empty') await q('#glBoxes').fill('0');
    if (kind === 'fraction') await q('#glBoxes').fill('1.5');
    if (kind === 'previous tracking') {
      await q('#glTrack').fill('JTE300000000167');
      assert.equal(await q('#glBoxes').inputValue(),'0');
      assert.equal(await q('#glPieces').inputValue(),'1');
    }
    await upload(tracking, 'GC-244', 'plain');
    await page.waitForFunction(number => document.querySelector('#glTrack')?.value === number
      && !document.querySelector('#glModal [data-scan]')?.disabled, tracking);
    if (kind === 'prealert') {
      await q('.gl-submit').click();
      await dialog.waitFor();
      assert.equal(await dialog.getAttribute('data-reason'), 'prealert');
      await q('[data-decision="skip"]').click();
    }
    if (kind === 'duplicate') await q('.gl-dup').waitFor();
    if (kind === 'incomplete response') await q('[data-track-note] .red').waitFor();
    assert.equal(await q('#glModal [data-form]').isVisible(), true);
    assert.equal(posts.length, 3, kind + ' must not auto-submit');
    await close();
  }
  assert.deepEqual(errors, []);
  console.log('✓ A different customer, competing pre-alert, duplicate, previous tracking and invalid quantity stop automatic receipt');

  // A pre-alert may fill an untouched empty field, never one a person
  // has intentionally cleared while this lookup was in flight.
  await open('GC-244');
  let finishAlert;
  const alertGate = new Promise(resolve => { finishAlert = resolve; });
  const alertRequest = page.waitForRequest(req => req.url().includes('tracking=JTE300000000156'));
  await page.route('**/*tracking=JTE300000000156*', async route => { await alertGate; await route.fallback(); }, { times: 1 });
  await q('#glTrack').fill('JTE300000000156');
  await alertRequest;
  await q('#glGc').fill('');
  finishAlert();
  await q('[data-track-note] .mint').waitFor();
  assert.equal(await q('#glGc').inputValue(),'');
  assert.equal(posts.length,3);
  await close();
  console.log('✓ A delayed pre-alert never restores a cleared customer');

  // A customer can change after OCR while the server is checking the number.
  // The old response must not submit the operator's newly edited form.
  await open('GC-244');
  await page.evaluate(() => {
    const media = window.gcMedia;
    window.gcMedia = { ...media, shrinkImage: async file => {
      await new Promise(resolve => { window.finishCompression = resolve; });
      window.gcMedia = media;
      return media.shrinkImage(file);
    }};
  });
  let unblock;
  const gate = new Promise(resolve => { unblock = resolve; });
  const waiting = page.waitForRequest(req => req.url().includes('tracking=JTE300000000166'));
  await page.route('**/*tracking=JTE300000000166*', async route => { await gate; await route.fallback(); }, { times: 1 });
  let lookupDone;
  const holdCustomer = new Promise(resolve => { lookupDone = resolve; });
  const scannedOwner = page.waitForRequest(req => req.url().includes('view=customer&code=GC-244'));
  await page.route('**/*view=customer&code=GC-244*', async route => { await holdCustomer; await route.fallback(); }, { times: 1 });
  await upload('JTE300000000166', 'GC-244', 'plain');
  // No reply is released until both reads have started.
  await Promise.all([waiting, scannedOwner]);
  assert.equal(posts.length, 3);
  lookupDone();
  await page.waitForFunction(() => typeof window.finishCompression === 'function');
  console.log('✓ The GC and waybill requests overlap, then the photo is compressed while the waybill is still pending');
  assert.equal(await q('.gl-submit').isDisabled(), true);
  await q('#glGc').fill('GC-370');
  unblock();
  await page.evaluate(() => window.finishCompression());
  await page.waitForFunction(() => !document.querySelector('#glModal [data-scan]')?.disabled);
  assert.equal(await q('#glGc').inputValue(), 'GC-370');
  assert.equal(await page.locator('#glModal .gl-photos [data-rm]').count(),0,'Old photo discarded after customer change');
  assert.equal(posts.length, 3);
  await close();
  console.log('✓ Editing a customer during the ownership check discards the previous photo');

  await open('GC-370');
  await upload('JTE900000000921', 'GC-370', 'compressed');
  await q('[data-dubai-receipt]').filter({hasText:'JTE900000000921'}).waitFor();
  assert.equal(posts.length,3);
  await q('.gl-submit:enabled').click();
  await q('#glModal [data-result] .gl-done').waitFor();
  assert.equal(posts.length, 4);
  assert.equal(posts.at(-1).code, 'JTE900000000921');
  assert.equal(posts.at(-1).reason, 'match');
  assert.equal(posts.at(-1).label, 'GC-370');
  await close();
  console.log('✓ A small tilted JPEG is levelled before barcode and recipient checks');

  // The same parcel formats must work in the continuous stream. Leaving
  // one label in view must not register it or the secondary code twice.
  for (const [tracking, gc, layout] of [
    ['JTE300000000160', 'GC-338', 'sideways'], ['JTE300000000161', 'GC-370', 'repeat'],
    ['JTE900000000922', 'GC-370', 'compressed'],
  ]) {
    const before = posts.length;
    await open(gc);
    await q('#glModal [data-bulk-scan]').click();
    await camera(await paint(tracking, gc, layout));
    await q('#glModal [data-live]').click();
    await page.waitForFunction(() => document.querySelector('#glModal [data-count]')?.textContent.trim() === '1');
    await page.waitForTimeout(550);
    assert.equal(await dialog.count(), 0);
    assert.equal(posts.length, before + 1);
    assert.equal(posts.at(-1).label, gc);
    assert.equal(posts.at(-1).owner, gc);
    assert.equal(posts.at(-1).code, tracking);
    assert.equal(posts.at(-1).reason, 'match');
    assert.equal(posts.at(-1).photo, true, 'the confirmed frame stays with its waybill');
    assert.equal(posts.at(-1).pieces, '1');
    assert.equal(posts.at(-1).bulk, true);
    await shot('live-' + gc);
    if (layout === 'sideways') {
      await page.evaluate(() => window.onlySortingSticker());
      await page.waitForTimeout(1850);
      assert.equal(await page.evaluate(() => window.extraPrompt), false, 'Only a secondary QR remains');
      assert.equal(await dialog.count(), 0);
      assert.equal(posts.length, before + 1);
    }
    await q('.gc-lr-done').click();
    await close();
    console.log('✓ Continuous camera selects the J&T waybill exactly once', layout, gc);
  }
  assert.deepEqual(errors, []);
} catch (error) {
  await shot('single-failure');
  console.error({ posts, errors, status: await page.locator('.gc-lr-review,.toast,#glModal [data-track-note],#glModal .gl-customer').allTextContents() });
  throw error;
} finally { await browser.close(); }
