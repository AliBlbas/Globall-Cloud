// Exercise the shipped Dubai form in the isolated staff fixture. Read File
// objects before the browser serializes them, so both engines check the same
// filenames and bytes even if their network debugger omits multipart files.
import assert from 'node:assert/strict';
import { launchStaffBrowser, setSiteLanguage, staffPage } from './harness/staff-page.mjs';

const browser = await launchStaffBrowser();
try {
  const { page, errors } = await staffPage(browser, { tab: 'loads-dubai', width: 390 });
  page.setDefaultTimeout(15000);
  const loadId = '7a1f0000-0000-4000-8000-000000000054';
  await page.locator('[data-receive="' + loadId + '"]').click();
  const modal = page.locator('#glModal');
  assert.match(await modal.locator('#glModalTitle').textContent(), /دوبەی.*54/);
  const gallery = modal.locator('#glPhotoIn');
  const camera = modal.locator('#glPhotoInCamera');
  const submit = modal.locator('.gl-submit');
  const previews = modal.locator('[data-thumbs] img');
  const progress = modal.locator('[data-photo-progress]');
  const done = modal.locator('[data-result] .gl-done');
  const prepare = async () => {
    await modal.locator('#glGc').fill('GC-1005');
    await modal.locator('#glType').fill('SHEIN');
    await modal.locator('[data-customer]').getByText('GC-1005', { exact: false }).first().waitFor();
  };
  await prepare();
  // These are unlabelled carton photos, not one courier parcel per image.
  await modal.locator('[data-photo-pieces]').uncheck();
  assert.equal(await gallery.evaluate(input => input.multiple && !input.hasAttribute('capture')), true);
  assert.equal(await camera.getAttribute('capture'), 'environment');
  assert.match(await modal.locator('[data-photo-note]').textContent(), /1000/);
  assert.ok(await progress.isHidden());

  await page.evaluate(() => {
    const fetchMock = window.fetch.bind(window);
    const probe = window.intakeProbe = { calls: [], fail: true };
    window.fetch = async (url, init) => {
      const body = init?.body;
      if (!(body instanceof FormData) || !new URL(url, location.href).pathname.endsWith('/functions/v1/cargo-loads')) {
        return fetchMock(url, init);
      }
      const files = body.getAll('photos');
      const call = {
        action: body.get('action'), batch: body.get('photo_batch'),
        total: body.get('photo_total'), offset: body.get('photo_offset'),
        names: files.map(f => f.name),
        valid: files.every(f => f instanceof File && f.size > 0 && f.type === 'image/png'),
        authenticated: init.method === 'POST' && !!new Headers(init.headers).get('authorization'),
        gc: body.get('gc_code'), load: body.get('load_id'), item: body.get('item_type'),
        boxes: body.get('boxes'), pieces: body.get('pieces'), day: body.get('received_on'),
      };
      probe.calls.push(call);
      // Let the existing Supabase fixture return its normal receipt.
      if (call.action !== 'receive_photo_batch') return fetchMock(url, init);
      if (probe.fail && call.offset === '8') {
        call.failed = true;
        if (!probe.release) await new Promise(resolve => { probe.release = resolve; });
        return Response.json({ ok: false, error: 'Photo upload failed' }, { status: 503 });
      }
      return Response.json({ ok: true, photo_batch: call.batch, next_offset: Number(call.offset) + files.length });
    };
  });
  const calls = () => page.evaluate(() => window.intakeProbe.calls);
  const pick = (locator, count, start = 0, save = false) => locator.evaluate((input, { count, start, save }) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const png = Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]), c => c.charCodeAt(0));
    const transfer = new DataTransfer();
    for (let i = start; i < start + count; i++) {
      transfer.items.add(new File([png], 'carton-' + i + '.png', { type: 'image/png' }));
    }
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    if (save) {
      // Race asynchronous photo preparation and a second tap.
      input.form.requestSubmit();
      input.form.requestSubmit();
    }
  }, { count, start, save });

  await pick(gallery, 1001);
  await page.locator('.gl-toast[role="alert"]').filter({ hasText: '1000' }).first().waitFor();
  assert.equal(await previews.count(), 0, 'Oversized selection must not silently keep a subset');
  assert.deepEqual(await calls(), []);

  await pick(gallery, 1, 42, true);
  await done.waitFor();
  const single = await calls();
  assert.equal(single.length, 1);
  assert.equal(single[0].action, 'receive');
  assert.equal(single[0].batch, null);
  assert.deepEqual(single[0].names, ['carton-42.png']);
  await modal.locator('[data-next]').click();
  await prepare();
  await pick(camera, 1);
  await previews.first().waitFor();
  await pick(gallery, 7, 1, true);
  await done.waitFor();
  const small = (await calls()).slice(1);
  assert.equal(small.length, 1);
  assert.equal(small[0].action, 'receive');
  assert.equal(small[0].batch, null);
  assert.deepEqual(small[0].names, Array.from({ length: 8 }, (_, i) => 'carton-' + i + '.png'));

  await modal.locator('[data-next]').click();
  await prepare();
  assert.equal(await previews.count(), 0);
  // Track only this selection. The same files must never be processed twice
  // after a lost acknowledgement, even if the second request is identical.
  await page.evaluate(() => {
    const media = window.gcMedia;
    const processed = window.intakeProbe.processed = [];
    window.gcMedia = { ...media, shrinkImage(file, ...args) {
      processed.push(file.name);
      return media.shrinkImage(file, ...args);
    } };
  });
  await pick(gallery, 1000);
  await previews.first().waitFor();
  assert.match(await modal.locator('[data-photo-note]').textContent(), /1000\s*\/\s*1000/);
  assert.ok(await previews.count() <= 12, 'Limit decoded previews on mobile');
  await modal.locator('[data-next-photo]').click();
  assert.equal(await modal.locator('[data-rm]').first().getAttribute('data-rm'), '12');
  await modal.locator('[data-prev-photo]').click();
  assert.equal(await modal.locator('[data-rm]').first().getAttribute('data-rm'), '0');
  assert.equal(await modal.evaluate(m => m.scrollWidth <= m.clientWidth + 2), true);
  await modal.locator('form[data-form]').evaluate(f => { f.requestSubmit(); f.requestSubmit(); });
  await page.waitForFunction(() => !!window.intakeProbe.release);
  assert.equal(await submit.isDisabled(), true);
  assert.match(await submit.textContent(), /\b8\s*\/\s*1000\b/);
  assert.ok(await progress.isVisible());
  assert.deepEqual(await progress.locator('progress').evaluate(el => [el.value, el.max]), [8, 1000]);
  assert.equal(await page.evaluate(() => window.intakeProbe.processed.length), 16,
    'Prepare only the first two chunks while the second is pending');
  await page.evaluate(() => { window.intakeProbe.release(); });
  await modal.locator('.gl-submit:enabled').waitFor({ timeout: 30000 });
  assert.equal(await done.isVisible(), false);
  assert.match(await progress.innerText(), /8 لە 1000/);
  assert.ok((await calls()).slice(2).every(c => c.action === 'receive_photo_batch'),
    'Partial progress must not record the goods');
  await page.evaluate(() => { window.intakeProbe.fail = false; });
  await submit.click();
  await done.waitFor({ timeout: 60000 });

  const requests = (await calls()).slice(2);
  const receipt = requests.pop();
  assert.equal(receipt.action, 'receive');
  assert.deepEqual(receipt.names, [], 'The final receipt contains no duplicate uploads');
  assert.match(receipt.batch, /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i);
  assert.equal(receipt.total, '1000');
  assert.equal(receipt.load, loadId);
  assert.equal(receipt.gc, 'GC-1005');
  assert.equal(receipt.item, 'SHEIN');
  assert.equal(receipt.boxes, '1');
  assert.equal(receipt.pieces, '0');
  assert.match(receipt.day, /^\d{4}-\d{2}-\d{2}$/);
  const stored = [];
  for (const part of requests) {
    assert.equal(part.action, 'receive_photo_batch');
    for (const key of ['batch', 'total', 'gc', 'load', 'item', 'boxes', 'pieces', 'day']) {
      assert.equal(part[key], receipt[key], 'The same receipt must own every batch and retry: ' + key);
    }
    assert.equal(part.offset, String(stored.length), 'Resume after the last confirmed photo');
    assert.ok(part.names.length > 0 && part.names.length <= 8);
    if (!part.failed) stored.push(...part.names);
  }
  assert.deepEqual(stored, Array.from({ length: 1000 }, (_, i) => 'carton-' + i + '.png'));
  assert.deepEqual(requests.filter(part => part.offset === '8').map(part => !!part.failed), [true, false]);
  const processed = await page.evaluate(() => window.intakeProbe.processed);
  assert.equal(processed.length, stored.length, 'Retry must reuse the previously prepared files');
  assert.deepEqual(processed, stored, 'Process each selected image exactly once');
  assert.equal(await previews.count(), 0, 'Receipt releases the last page of thumbnails');
  assert.ok(await progress.isHidden());
  assert.ok((await calls()).every(c => c.authenticated && c.valid));
  await modal.locator('[data-next]').click();
  for (const [lang, capture, select] of [['en', 'Take a photo', 'Choose photos'], ['ar', 'التقاط صورة', 'اختيار الصور']]) {
    await setSiteLanguage(page, lang);
    assert.equal(await modal.locator('label[for="glPhotoInCamera"]').innerText(), '📷 ' + capture);
    assert.equal(await modal.locator('label[for="glPhotoIn"]').innerText(), select);
  }
  assert.deepEqual(errors, []);
  console.log('Dubai intake passed at 390px with camera, gallery, 1, 8, 1000, 1001, retry and double submit');
} finally {
  await browser.close();
}
