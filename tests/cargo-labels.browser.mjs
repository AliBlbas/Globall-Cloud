// Printing labels never changes the number of cartons. Everything below is synthetic; nothing reaches the live system.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { launchStaffBrowser, openLoad, setSiteLanguage, staffPage } from './harness/staff-page.mjs';
import { cargoLoadsMock } from './harness/mock-supabase.mjs';
import { unreadableIn } from './harness/readable.mjs';

const browser = await launchStaffBrowser();
const L = '7a1f0000-0000-4000-8000-000000000053', ITEM = '7a1f0000-0000-4000-8000-000000000100';
const sticker = n => ({ code: 'GC-1005-0A1B2C3D-C' + String(n).padStart(3, '0'), carton: n, total: 25, created_at: '2026-12-20T09:00:00Z', erbil_scanned_at: null });
const many = (n, make) => Array.from({ length: n }, (_, i) => make(i + 1));
const pad = (n, w = 2) => String(n).padStart(w, '0');

async function open({ rows = null, boxes = 0, pieces = 0, courier = 0, stickers = 0, name = 'شیلان ئەحمەد', gc = 'GC-1005', packed = 0, status = 'arrived', can = {}, width = 390, delivered = false } = {}) {
  const s = { boxes, pieces, courier: many(courier, n => 'JTE4000000000' + pad(n)), stickers: rows || many(stickers, sticker), batches: 0 };
  const posts = [], dialogs = [];
  let refuse = null, hold = null, answer = true;
  // The rules of the server, in short.
  const labels = () => {
    const registered = s.courier.length - packed + (packed ? 1 : 0) + s.stickers.length;
    const expected = Math.max(s.boxes - packed + (packed ? 1 : 0), registered);
    return { registered, expected, room: s.boxes || packed ? expected - registered : Math.max(0, Math.max(1, s.pieces) - registered),
      extra: packed ? 0 : Math.min(s.stickers.length, Math.max(0, registered - s.boxes - s.pieces)) };
  };
  const set = list => ({ gc_code: gc, name, item_type: 'SHEIN', load_code: '53', origin: 'dubai', mode: 'land', stickers: list });
  const fixture = (url, req) => {
    const out = cargoLoadsMock(url, req);
    if (out.can) out.can = { ...out.can, ...can };
    if (url.searchParams.get('view') !== 'item') return out;
    const l = labels();
    return { ...out, load: { ...out.load, status }, item: { ...out.item, id: ITEM, load_id: L, gc_code: gc, customer_label: name, item_type: 'SHEIN', boxes: s.boxes, pieces: s.pieces,
        delivered_at: delivered ? '2026-12-21T09:00:00Z' : null, ...(packed ? { packed_parcels: packed, packed_cartons: 1, declared_boxes: s.boxes } : {}) },
      parcels: s.courier.map((tracking_number, i) => ({ tracking_number, kind: 'carrier', carrier: 'J&T', received_on: '2026-12-02',
        ...(i < packed ? { packed_code: 'GC-1005-3A5F6D70FF01-C001', packed_count: packed, packed_carton_id: 'b1' } : {}) })),
      sticker_set: s.stickers.length ? set(s.stickers) : null, labels: { room: l.room, extra: l.extra },
      cartons: { expected: l.expected, registered: l.registered, in_erbil: 0, delivered: 0, missing: l.expected, unlabelled: l.expected - l.registered, complete: false, not_scanned: [] },
      dubai_photos: [], erbil_photos: [], delivery_photos: [] };
  };
  const { page: p, errors, context } = await staffPage(browser, { tab: 'loads-dubai', width, overrides: { 'fn:cargo-loads': fixture }, beforeNavigate: x => x.addInitScript(() => {
    window.prints = [];
    window.print = () => {
      const sheet = document.querySelector('#gcStickerSheet');
      window.prints.push({ size: sheet.className, img: sheet.querySelectorAll('img').length, labels: [...sheet.querySelectorAll('article')].map(a => ({
        count: a.querySelector('.gcs-count').textContent, who: a.querySelector('.gcs-gc').textContent, name: a.querySelector('.gcs-name')?.textContent || '',
        bars: a.querySelectorAll('.gcs-barsvg').length, qr: a.querySelectorAll('.gcs-qr').length, code: a.querySelector('.gcs-code')?.textContent || '',
        route: a.querySelector('.gcs-route').textContent, when: a.querySelector('.gcs-when').textContent })) });
      if (!window.keepSheet) window.dispatchEvent(new Event('afterprint'));
    };
  }) });
  p.setDefaultTimeout(10000);
  p.on('dialog', d => { dialogs.push(d.message()); return answer ? d.accept() : d.dismiss(); });
  await p.route('**/functions/v1/cargo-loads**', async route => {
    const req = route.request();
    if (req.method() !== 'POST') return route.fallback();
    const { action, data } = req.postDataJSON();
    posts.push({ action, ...data });
    if (hold) await hold;
    const reply = (status, json) => route.fulfill({ status, json, headers: { 'access-control-allow-origin': '*' } });
    if (refuse) { const r = refuse; refuse = null; r.then?.(s); return reply(r.status, r.json); }
    if (action === 'stickers') {
      const batch = '0000000' + (++s.batches), made = many(data.count, n => ({ ...sticker(n), code: `GC-1005-${batch}-C${pad(n, 3)}`, total: data.count }));
      s.stickers.push(...made);
      return reply(200, { ok: true, sticker_set: set(made) });
    }
    if (action === 'remove_stickers') { s.stickers.splice(s.stickers.length - data.count); return reply(200, { ok: true, removed: data.count }); }
    if (action === 'update_item') { if ('boxes' in data) s.boxes = Number(data.boxes); return reply(200, { ok: true, item: {} }); }
    return reply(400, { error: 'Unknown action' });
  });
  await openLoad(p, L);
  await p.evaluate(id => { void window.gcCargoKit.openItem(id); }, ITEM);
  await p.locator('#glModal [data-edit]').waitFor({ state: 'attached' });
  assert.deepEqual(await p.evaluate(() => [...document.querySelector('#glModal .gl-modal-body').children].filter(n => n.getClientRects().length).flatMap((n, i, all) =>
    i && n.getBoundingClientRect().top < all[i - 1].getBoundingClientRect().bottom ? [(all[i - 1].className || all[i - 1].tagName) + ' < ' + (n.className || n.tagName)] : [])), [], 'no part lies on the one above it');
  const card = p.locator('#glModal .gl-stickers');
  return { p, s, errors, context, posts, dialogs, card, names: card.locator('[data-lb-names]'), make: card.locator('[data-stk-new]'), extra: card.locator('[data-lb-extra]'),
    prints: n => p.waitForFunction(x => window.prints.length === x, n).then(() => p.evaluate(() => window.prints.at(-1))),
    toast: text => p.locator('.gl-toast', { hasText: text }).last().waitFor(),
    refuseNext: r => { refuse = r; }, holdOn: x => { hold = x; }, dismiss: v => { answer = !v; } };
}
const staff = { warehouse_erbil: { role: 'warehouse_erbil', money: false, rates: false, origins: [], dubai: false, manage: false, erbil: true, deliver: true },
  warehouse_uae: { role: 'warehouse_uae', money: false, rates: false, origins: ['dubai'], dubai: true, manage: true, erbil: false, deliver: false },
  driver: { role: 'driver', money: false, rates: false, origins: [], dubai: false, manage: false, erbil: false, deliver: true } };

try {
  // iOS limits every article to its parent in browser-compat.css. Desktop WebKit
  // doesn't expose -webkit-touch-callout, so exercise the iOS rule explicitly.
  {
    const rows = many(4, n => ({ ...sticker(n), total: 4, code: 'GC-123-ABCDEF01-C' + pad(n, 3) }));
    const t = await open({ boxes: 4, rows: rows.slice().reverse(), gc: 'GC-123', name: 'GC-123', status: 'receiving' });
    const { p, card } = t;
    await p.addStyleTag({ content: 'article,header{min-width:0!important;max-width:100%!important}svg{max-width:100%!important}' });
    const preview = card.locator('.gcs-preview'), button = card.locator('[data-sticker-print]');
    const save = card.locator('[data-sticker-download]'), share = card.locator('[data-sticker-share]');
    await preview.locator('.gcs-qr svg').waitFor();
    assert.deepEqual((await p.locator('#glModalTitle').textContent()).match(/GC-123/g), ['GC-123']);
    await p.evaluate(() => {
      const print = window.print;
      window.keepSheet = true;
      window.print = () => { window.printFrom = window.event?.type; print(); }; // no beforeprint/afterprint
      Object.defineProperty(navigator, 'canShare', { value: ({ files }) => files.length === 1 && files[0].type === 'application/pdf' });
      Object.defineProperty(navigator, 'share', { value: async ({ files }) => {
        window.shared = [files[0].type, files[0].size, window.event?.type];
      } });
    });
    for (const paper of ['100x150', '100x100', 'a4']) {
      await card.locator('[data-sticker-size]').selectOption(paper);
      await preview.locator('.gcs-s-' + paper).waitFor();
      assert.equal(await save.count(), 0, 'no stale PDF after changing paper');
      const layout = await preview.evaluate(frame => {
        const box = selector => frame.querySelector(selector).getBoundingClientRect();
        const gc = box('.gcs-gc'), qr = box('.gcs-qr'), bar = box('.gcs-bar');
        return {
          full: Math.abs(box('article').width - frame.getBoundingClientRect().width) < 1,
          single: gc.width > gc.height * 2 && gc.right < qr.left && gc.top >= box('header').bottom && gc.bottom < bar.top,
          first: frame.querySelector('.gcs-count').textContent, code: frame.querySelector('.gcs-code').textContent,
        };
      });
      assert.deepEqual(layout, { full: true, single: true, first: '1 / 4', code: rows[0].code });
      if (paper === '100x100') await p.evaluate(() => { window.print = () => { throw Error('Not supported'); }; });
      if (paper === 'a4') await p.evaluate(() => { window.print = undefined; });
      await button.tap();
      if (paper === '100x150') {
        assert.deepEqual((await t.prints(1)).labels.map(x => x.code), rows.map(x => x.code));
        assert.equal(await p.evaluate(() => window.printFrom), 'click', 'no delay beyond user gesture');
      }
      await save.waitFor({ timeout: 20000 });
      assert.equal(await button.isEnabled(), true);
      assert.equal(await card.locator('[data-sticker-open]').getAttribute('href').then(x => x.startsWith('blob:')), true);
      // No sharing or downloading without a second, explicit tap.
      assert.equal(await p.evaluate(() => window.shared), undefined);
      const download = p.waitForEvent('download', { timeout: 15000 });
      await save.tap();
      const file = await download;
      assert.equal(file.suggestedFilename(), 'Globall-Cloud-Cartons-4-' + paper + '.pdf');
      const bytes = await readFile(await file.path());
      assert.equal(bytes.subarray(0, 5).toString(), '%PDF-');
      assert.equal((bytes.toString('latin1').match(/\/Type \/Page\b/g) || []).length, paper === 'a4' ? 1 : 4);
      if (paper === '100x150') {
        await share.tap();
        assert.deepEqual(await p.evaluate(() => window.shared), ['application/pdf', bytes.length, 'click']);
        await p.evaluate(() => { delete window.shared; });
      }
    }
    const href = await save.getAttribute('href');
    await p.evaluate(() => {
      window.revoked = [];
      const revoke = URL.revokeObjectURL.bind(URL);
      URL.revokeObjectURL = value => { window.revoked.push(value); revoke(value); };
      document.querySelector('#glModal [data-close]').click();
    });
    await p.waitForFunction(url => window.revoked.includes(url), href);
    assert.deepEqual(t.posts, [], 'reprinting and saving the PDF never register new cartons');
    assert.deepEqual(t.errors, []);
    await t.context.close();
  }


  // 25 parcels that have the courier's barcode: name labels, and nothing is counted.
  {
    const t = await open({ boxes: 1, pieces: 24, courier: 25, name: 'Shilan <img src=x>' }), { p, card, names, posts } = t;
    assert.match(await card.locator('.card-head').innerText(), /هەموویان بارکۆدیان هەیە/);
    assert.equal(await t.make.count(), 0, 'no new codes when every parcel has one');
    assert.equal(await t.extra.count(), 0);
    assert.equal(await card.locator('.gcs-preview').count(), 0, 'closed until it is wanted');
    await names.click();
    const count = card.locator('[data-name-count]'), print = card.locator('[data-name-print]');
    await count.waitFor();
    assert.equal(await count.inputValue(), '25', 'one for each parcel');
    assert.equal(await p.evaluate(() => document.activeElement?.closest('.gcs-names') !== null), true);
    // On a phone the button is on the screen at once, before the picture.
    const seen = await print.boundingBox();
    assert(seen.y >= 0 && seen.y + seen.height <= p.viewportSize().height, JSON.stringify(seen));
    assert(seen.y < (await card.locator('.gcs-preview').boundingBox()).y);
    await card.locator('.gcs-preview .gcs-count', { hasText: '1 / 25' }).waitFor();
    assert.match(await card.innerText(), /ژمارەی کارتۆن ناگۆڕێت/);
    await print.click();
    let sheet = await t.prints(1);
    assert.equal(sheet.labels.length, 25);
    assert.deepEqual([sheet.labels[0].count, sheet.labels[24].count], ['1 / 25', '25 / 25']);
    assert.deepEqual([...new Set(sheet.labels.map(x => x.who + '|' + x.name))], ['GC-1005|Shilan <img src=x>']);
    assert.equal(sheet.img, 0);
    assert(sheet.labels.every(x => !x.bars && !x.qr && !x.code), 'a name label has no code to scan');
    assert.match(sheet.labels[0].route, /DUBAI → ERBIL · LAND · LOAD 53/);
    assert.match(sheet.labels[0].when, /^\d{4}-\d\d-\d\d \d\d:\d\d · Erbil$/, 'printed where the goods are');
    // Any other number, also with Kurdish digits: 16 boxes that hold the parcels.
    await count.fill('\u0661\u0666');
    await card.locator('.gcs-preview .gcs-count', { hasText: '1 / 16' }).waitFor();
    await count.press('Enter');
    sheet = await t.prints(2);
    assert.deepEqual([sheet.labels.length, sheet.labels[15].count], [16, '16 / 16']);
    for (const wrong of ['', '0', '301', 'abc', '2.5']) {
      await count.fill(wrong); await print.click();
      await card.locator('[role=alert]', { hasText: '1 تا 300' }).waitFor();
      assert.equal(await p.evaluate(() => window.prints.length), 2, wrong);
    }
    await count.fill('2'); await print.click(); await t.prints(3);
    assert.equal(await card.locator('[role=alert]:visible').count(), 0, 'the message goes when the number is right');
    // The paper size is remembered.
    await card.locator('[data-sticker-size]').selectOption('a4'); await print.click();
    assert.match((await t.prints(4)).size, /a4/);
    await p.evaluate(id => { void window.gcCargoKit.openItem(id); }, ITEM);
    await count.waitFor({ state: 'detached' }); await names.click();
    assert.equal(await card.locator('[data-sticker-size]').inputValue(), 'a4');
    assert.deepEqual(posts, [], 'printing sends nothing');
    assert.deepEqual(t.errors, []); await t.context.close();
  }

  // Cartons without a barcode: a new code for each, once.
  {
    const t = await open({ boxes: 5, pieces: 10, status: 'receiving' }), { card, make, posts } = t;
    assert.match(await card.locator('.card-head').innerText(), /هێشتا ستیکەری نییە/);
    assert.match(await make.innerText(), /کارتۆنی بێ بارکۆد: 5/);
    assert.equal(await t.names.count(), 0, 'these cartons need a code, not only a name');
    const n = make.locator('input'), go = make.locator('button');
    assert.equal(await n.inputValue(), '5');
    await n.fill('6'); await go.click();
    await t.toast('تەنها 5 کارتۆنی بێ بارکۆد هەیە');
    for (const wrong of ['', '0', 'x']) { await n.fill(wrong); await go.click(); await t.toast('1 تا 300'); }
    assert.deepEqual(posts, []);
    // Another phone made one meanwhile: the answer of the server is understood.
    t.refuseNext({ status: 409, json: { error: 'Only 3 cartons have no code yet.', code: 'labels_full', room: 3 } });
    await n.fill('5'); await go.click();
    await t.toast('تەنها 3 کارتۆنی بێ بارکۆد هەیە');
    await n.fill('\u0665'); await go.dblclick();
    const sheet = await t.prints(1);
    assert.deepEqual(posts.map(x => [x.action, x.item_id, x.count]), [['stickers', ITEM, 5], ['stickers', ITEM, 5]]);
    assert.equal(sheet.labels.length, 5);
    assert(sheet.labels.every((x, i) => x.bars === 1 && x.qr === 1 && x.code === 'GC-1005-00000001-C00' + (i + 1) && x.count === (i + 1) + ' / 5'));
    // Now every carton has one: print them again as often as needed, the same codes.
    await card.locator('[data-sticker-print]').waitFor();
    assert.equal(await t.make.count(), 0);
    assert.equal(await t.names.count(), 0);
    assert.match(await card.locator('.card-head').innerText(), /5 ستیکەر/);
    await card.locator('[data-sticker-print]').click();
    assert.deepEqual((await t.prints(2)).labels.map(x => x.code), sheet.labels.map(x => x.code));
    assert.equal(posts.length, 2);
    // One more carton: change the number, then it gets its code.
    const edit = t.p.locator('#glModal [data-edit]');
    await t.p.locator('#glModal .gl-edit summary').click();
    await edit.locator('[name=boxes]').fill('6'); await edit.locator('[type=submit]').click();
    await make.waitFor();
    assert.match(await make.innerText(), /کارتۆنی بێ بارکۆد: 1/);
    await t.p.evaluate(() => { window.keepSheet = true; });
    await make.locator('button').click();
    assert.equal((await t.prints(3)).labels.length, 1);
    const latest = card.locator('[data-stk-latest] [data-sticker-download]');
    await latest.waitFor({ timeout: 20000 });
    assert.match(await latest.getAttribute('download'), /Cartons-1-/);
    assert.equal(await card.locator('[data-stk-batch]').count(), 1);
    await card.locator('[data-stk-batch]').click();
    assert.equal((await t.prints(4)).labels.length, 5);
    const earlier = card.locator('[data-stk-reprint] [data-sticker-download]');
    await earlier.waitFor({ timeout: 20000 });
    assert.match(await earlier.getAttribute('download'), /Cartons-5-/);
    assert.notEqual(await earlier.getAttribute('href'), await latest.getAttribute('href'));
    assert.equal(posts.length, 4, 'two original requests, one quantity edit, one new code');
    assert.deepEqual(t.errors, []); await t.context.close();
  }

  // The mistake of the first real load: 25 parcels, 25 stickers printed as name tags.
  {
    const t = await open({ boxes: 1, pieces: 24, courier: 25, stickers: 25 }), { card, extra, posts, dialogs } = t;
    assert.match(await extra.innerText(), /ژمارەی کارتۆن 50 دەردەکەوێت، بەڵام کاڵاکە 25ـە\. ستیکەری زیادە: 25/);
    assert.equal(await card.locator('[data-sticker-print],[data-stk-batch]').count(), 0, 'wrong stickers are not offered again');
    assert.equal(await t.names.count(), 1);
    const remove = extra.locator('[data-lb-remove]');
    t.dismiss(true); await remove.click();
    assert.deepEqual([dialogs.length, posts.length], [1, 0]);
    assert.match(dialogs[0], /25/);
    t.dismiss(false);
    // Someone scanned one of them a moment ago: nothing is removed, and the page shows the new number.
    t.refuseNext({ status: 409, json: { error: 'The stickers of this line changed.', code: 'labels_changed' }, then: s => { s.boxes = 2; } });
    await remove.click(); await t.toast('ستیکەرەکان گۆڕاون');
    await extra.locator('p', { hasText: 'ستیکەری زیادە: 24' }).waitFor();
    // A load that left after a full check keeps its numbers; the button can be used again.
    t.refuseNext({ status: 409, json: { error: 'The load changed. Refresh the loading list.', code: 'loading_changed' } });
    await remove.click(); await t.toast('دوای پشکنینی تەواو نێردراوە');
    await remove.dblclick(); await t.toast('ستیکەری زیادە لابرا (24)');
    await card.locator('[data-lb-extra]').waitFor({ state: 'detached' });
    assert.deepEqual(posts.map(x => [x.action, x.item_id, x.count]), [['remove_stickers', ITEM, 25], ['remove_stickers', ITEM, 24], ['remove_stickers', ITEM, 24]]);
    assert.deepEqual(t.errors, []); await t.context.close();
  }
  // Two cartons too many beside five right ones: the right ones can still be printed.
  {
    const t = await open({ boxes: 5, stickers: 7 });
    assert.match(await t.extra.innerText(), /ستیکەری زیادە: 2/);
    assert.equal(await t.card.locator('[data-sticker-print]').count(), 1);
    assert.equal(await t.names.count(), 0);
    await t.context.close();
  }

  // Who may do what.
  {
    const erbil = await open({ boxes: 1, pieces: 24, courier: 25, stickers: 25, can: staff.warehouse_erbil });
    assert.deepEqual([await erbil.names.count(), await erbil.make.count(), await erbil.extra.count()], [1, 0, 0]);
    await erbil.context.close();
    const bare = await open({ boxes: 5, can: staff.warehouse_erbil });
    assert.deepEqual([await bare.names.count(), await bare.make.count()], [1, 0], 'a name is better than nothing in Erbil');
    await bare.names.click();
    assert.equal(await bare.card.locator('[data-name-count]').inputValue(), '5');
    await bare.context.close();
    const dubai = await open({ boxes: 1, pieces: 24, courier: 25, stickers: 25, can: staff.warehouse_uae, status: 'receiving' });
    assert.deepEqual([await dubai.names.count(), await dubai.extra.count()], [1, 1]);
    await dubai.names.click(); await dubai.card.locator('[data-name-print]').click();
    assert.match((await dubai.prints(1)).labels[0].when, / · Dubai$/);
    await dubai.context.close();
    const left = await open({ boxes: 1, pieces: 24, courier: 25, stickers: 25, can: staff.warehouse_uae, status: 'shipped' });
    assert.equal(await left.extra.count(), 0, 'after the load has left only managers remove codes');
    await left.context.close();
    const big = await open({ boxes: 16, pieces: 97, courier: 113 });
    await big.names.click();
    assert.equal(await big.card.locator('[data-name-count]').inputValue(), '16', 'the cartons, not every small bag');
    await big.context.close();
    const driver = await open({ boxes: 1, pieces: 24, courier: 25, can: staff.driver });
    assert.equal(await driver.card.count(), 0);
    await driver.context.close();
    const done = await open({ boxes: 1, pieces: 24, courier: 25, delivered: true });
    assert.equal(await done.card.count(), 0, 'nothing to print for goods that are gone');
    await done.context.close();
    const gone = await open({ boxes: 5, delivered: true });
    assert.equal(await gone.card.count(), 0, 'no new codes either');
    await gone.context.close();
    const box = await open({ pieces: 25, courier: 25, packed: 5, stickers: 1 });
    assert.deepEqual([await box.extra.count(), await box.make.count(), await box.names.count()], [0, 0, 1]);
    await box.names.click();
    assert.equal(await box.card.locator('[data-name-count]').inputValue(), '20', 'a packed carton has its own label');
    await box.context.close();
  }

  // Two quick taps on "save" are one save.
  {
    const t = await open({ boxes: 5 });
    let go; t.holdOn(new Promise(r => { go = r; }));
    await t.p.locator('#glModal .gl-edit summary').click();
    const edit = t.p.locator('#glModal [data-edit]');
    await edit.locator('[name=boxes]').fill('4');
    await edit.locator('[type=submit]').dblclick();
    await edit.locator('[name=boxes]').press('Enter');
    await t.p.waitForTimeout(150);
    assert.equal(t.posts.length, 1);
    go(); await t.toast('پاشەکەوت کرا');
    // A refused save can be repeated.
    t.holdOn(null); t.refuseNext({ status: 409, json: { error: 'This load is closed. Reopen it first.' } });
    await t.p.locator('#glModal .gl-edit summary').click();
    await edit.locator('[name=boxes]').fill('3'); await edit.locator('[type=submit]').click();
    await t.toast('داخراوە');
    await edit.locator('[type=submit]').click(); await t.toast('پاشەکەوت کرا');
    assert.deepEqual(t.posts.map(x => x.boxes), ['4', '3', '3']);
    await t.context.close();
  }

  // Every label fits its paper: short and long codes, names without a code, 120 letters.
  {
    const t = await open({ boxes: 1, pieces: 2, courier: 3 }), { p } = t;
    await p.evaluate(() => { window.keepSheet = true; });
    await p.emulateMedia({ media: 'print' });
    const who = [['GC-1', 'Al'], ['GC-1005', 'شیلان ئەحمەد'], ['GC-123456', 'کۆمپانیای بازرگانی و گواستنەوەی نێودەوڵەتیی هەولێر و سلێمانی و دهۆک'], [null, 'HIPER CO'],
      [null, 'Yasr orange erbil'], [null, 'محەمەد ئەحمەد عەبدوڵڵا، بازاڕی گەورە، دوکانی 12'], [null, 'W'.repeat(120)], ['GC-1005', 'W'.repeat(120)], ['GC-1005', 'a b '.repeat(30)]];
    for (const size of ['100x150', '100x100', 'a4']) for (const [gc_code, name] of who) for (const kind of ['name', 'code', 'packed']) {
      const bad = await p.evaluate(async ([size, gc_code, name, kind]) => {
        const code = { code: (gc_code || 'GCN') + '-7F3A09C2-C300' }, own = kind === 'name' ? {} : kind === 'code' ? code : { ...code, parcel_count: 300 };
        void window.gcCargoStickers.print({ gc_code, name, item_type: 'CAR PART GAWRA', load_code: '18-11-2026', origin: 'dubai', mode: 'land', stickers: [{ carton: 300, total: 300, created_at: '2026-12-25T18:00:00Z', place: 'erbil', ...own }] }, { size });
        await new Promise(r => setTimeout(r, 60));
        const a = document.querySelector('#gcStickerSheet article'), box = a.getBoundingClientRect(), out = [];
        if (a.scrollHeight > a.clientHeight + 1 || a.scrollWidth > a.clientWidth + 1) out.push('label ' + a.scrollWidth + 'x' + a.scrollHeight + ' in ' + a.clientWidth + 'x' + a.clientHeight);
        const sheet = a.parentElement.getBoundingClientRect();
        if (Math.abs(box.top - sheet.top) > 1) out.push('the label starts ' + (box.top - sheet.top) + 'px below the edge of the paper');
        let last = box.top;
        for (const n of a.children) { const r = n.getBoundingClientRect(); if (r.top < last - 1) out.push(n.className + ' overlaps'); if (r.bottom > box.bottom + 1 || r.right > box.right + 1 || r.left < box.left - 1) out.push(n.className + ' outside'); last = r.bottom; }
        const big = a.querySelector('.gcs-gc'), lines = Math.round(big.getBoundingClientRect().height / parseFloat(getComputedStyle(big).lineHeight));
        if (gc_code && lines !== 1 && (kind === 'name' || gc_code.length < 8)) out.push('the code breaks into ' + lines + ' lines');
        if (a.querySelector('.gcs-id').getBoundingClientRect().height > a.querySelector('.gcs-who').getBoundingClientRect().height + 1) out.push('the text is higher than its place');
        const pt = parseFloat(getComputedStyle(big).fontSize) * .75;
        if (kind === 'name' && pt < (size === 'a4' ? 18 : 22)) out.push('small text ' + pt);
        return out;
      }, [size, gc_code, name, kind]);
      assert.deepEqual(bad, [], `${size} ${kind} ${gc_code || ''} ${name.slice(0, 20)}`);
    }
    await t.context.close();
  }

  // On paper every label is whole and no sheet stays empty. Safari does not know the size in @page: it lays the page out 1.25 times
  // as wide as the paper is in points, shrinks what is wider (to half at most), and prints its own date and address above and below.
  {
    const t = await open({ boxes: 1, pieces: 2, courier: 3 }), { p } = t, mm = n => n / 25.4 * 72;
    const PAPER = { // width, height, margin at the sides, margin above and below (mm)
      '100x150': [[100, 150, 0, 0], [100, 150, 3, 3], [101.6, 152.4, 0, 0], [101.6, 152.4, 4, 4], [101.6, 152.4, 3, 9], [105, 148, 0, 0], [105, 148, 4, 4], [210, 297, 6, 6]],
      '100x100': [[100, 100, 0, 0], [100, 100, 3, 3], [100, 100, 0, 3], [100, 150, 3, 3]],
      a4: [[210, 297, 0, 0], [210, 297, 3, 3], [210, 297, 5, 5], [210, 297, 8, 8], [210, 297, 12.7, 12.7], [210, 297, 6, 16], [215.9, 279.4, 6, 6]] };
    await p.emulateMedia({ media: 'print' });
    let n = 0;
    for (const [size, papers] of Object.entries(PAPER)) {
      await p.evaluate(size => { void window.gcCargoStickers.print({ gc_code: 'GC-1005', name: 'شیلان ئەحمەد', item_type: 'SHEIN', load_code: '53', origin: 'dubai', mode: 'land',
        stickers: Array.from({ length: 11 }, (_, i) => ({ code: 'GC-1005-7F3A09C2-C0' + String(i + 1).padStart(2, '0'), carton: i + 1, total: 11, created_at: '2026-12-25T18:00:00Z' })) }, { size }); }, size);
      await t.prints(++n);
      for (const [w, h, x, y] of papers) {
        const wide = mm(w - 2 * x), high = mm(h - 2 * y);
        await p.setViewportSize({ width: Math.floor(wide * 1.25), height: 800 });
        const [pages, bad] = await p.evaluate(([wide, high]) => {
          const root = document.documentElement, width = Math.max(root.scrollWidth, wide * 1.25), page = high * width / wide, bad = [], pages = [[]];
          if (width > wide * 2) bad.push('too wide to shrink');
          let used = 0;
          for (const row of document.querySelectorAll('#gcStickerSheet > *')) {
            const css = getComputedStyle(row), box = row.getBoundingClientRect(), all = [...row.querySelectorAll('article')];
            if (css.breakInside !== 'avoid') bad.push('a row may be split');
            if (box.height > page) bad.push('a row is higher than the page: ' + Math.round(box.height) + ' > ' + Math.round(page));
            if (used && used + box.height > page) { pages.push([]); used = 0; }
            used += box.height; pages.at(-1).push(...all.map(a => a.querySelector('.gcs-count b').textContent));
            if (Math.abs(box.left) > 1) bad.push('a row does not start at the left edge');
            if (css.breakAfter === 'page') { if (row.nextElementSibling) { pages.push([]); used = 0; } else bad.push('an empty page at the end'); }
            else if (row.nextElementSibling && !document.querySelector('#gcStickerSheet.gcs-s-a4')) bad.push('two labels may share a sheet');
            for (const a of all) {
              const r = a.getBoundingClientRect();
              if (r.left < -.5 || r.right > width + .5) bad.push('cut at the side: ' + Math.round(r.left) + ' to ' + Math.round(r.right) + ' of ' + Math.round(width));
              for (let up = a.parentElement; up; up = up.parentElement) if (getComputedStyle(up).overflowX !== 'visible' || getComputedStyle(up).overflowY !== 'visible') bad.push('cut by ' + up.tagName + ' ' + up.className);
            }
          }
          return [pages.map(p => p.length), [...new Set(bad)]];
        }, [wide, high]);
        assert.deepEqual(bad, [], `${size} on ${w}x${h}, margins ${x} and ${y}`);
        assert.deepEqual(pages, size !== 'a4' ? Array(11).fill(1) : h === 297 ? [8, 3] : [6, 5], `${size} on ${w}x${h}, margins ${x} and ${y}`);
      }
      // The same sheets, printed by Chromium itself.
      if (browser.browserType().name() === 'chromium') {
        await p.setViewportSize({ width: 390, height: 844 });
        const sheets = async options => (await p.pdf(options)).toString('latin1').match(/\/Type\s*\/Page\b/g).length;
        assert.equal(await sheets({ preferCSSPageSize: true }), size === 'a4' ? 2 : 11, size + ' as the page asks');
        if (size === '100x150') assert.equal(await sheets({ width: '101.6mm', height: '152.4mm' }), 11, 'on 4x6 inch paper');
      }
    }
    await t.context.close();
  }

  // An iPhone says that printing has ended while its print window is still open, and draws the page again when the paper
  // or the number of copies is changed there. The labels stay until the page is touched, and the screen shows nothing of them.
  for (const theme of ['dark', 'light']) {
    const t = await open({ boxes: 1, pieces: 24, courier: 25 }), { p } = t;
    await p.evaluate(x => { localStorage.setItem('gc-staff-theme', x); document.documentElement.dataset.gcTheme = x; }, theme);
    await p.waitForTimeout(60);
    const look = () => p.evaluate(() => [document.documentElement, document.body].map(n => { const c = getComputedStyle(n); return [c.backgroundColor, c.backgroundImage, c.color, c.direction, c.overflowX].join('|'); }));
    const paper = () => p.evaluate(() => ({ sheets: document.querySelectorAll('#gcStickerSheet').length, seen: [...document.body.children].filter(n => n.getBoundingClientRect().height).map(n => n.id),
      white: [document.documentElement, document.body].every(n => getComputedStyle(n).backgroundColor === 'rgb(255, 255, 255)' && getComputedStyle(n).backgroundImage === 'none') }));
    const screen = await look();
    await t.names.click(); await t.card.locator('[data-name-print]').click();
    assert.equal((await t.prints(1)).labels.length, 25);
    assert.deepEqual(await look(), screen, theme + ': the screen does not change');
    assert.equal(await p.locator('#gcStickerSheet').isVisible(), false);
    await p.emulateMedia({ media: 'print' });
    assert.deepEqual(await paper(), { sheets: 1, seen: ['gcStickerSheet'], white: true }, theme + ': the paper shows the labels only, on white');
    await p.emulateMedia({ media: 'screen' });
    await t.card.locator('[data-name-count]').fill('2'); await t.card.locator('[data-name-print]').click();
    assert.equal((await t.prints(2)).labels.length, 2);
    await p.waitForTimeout(700);
    assert.equal(await p.locator('#gcStickerSheet article').count(), 2, 'the next print replaces the sheet');
    // Two quick taps print once: the second comes while the labels are drawn, or just before the print window opens.
    for (const [n, late] of [[3, false], [4, true]]) {
      await p.evaluate(late => {
        const print = n => void window.gcCargoStickers.print({ gc_code: 'GC-1005', stickers: Array.from({ length: n }, (_, i) => ({ carton: i + 1, total: n })) });
        if (late) { const o = new MutationObserver(() => { if (document.querySelectorAll('#gcStickerSheet article').length === 5) { o.disconnect(); print(3); } }); o.observe(document.body, { childList: true }); }
        print(5); if (!late) print(3);
      }, late);
      assert.equal((await t.prints(n)).labels.length, 3);
      await p.waitForTimeout(700);
      assert.deepEqual(await p.evaluate(() => [window.prints.length, document.querySelectorAll('#gcStickerSheet').length, document.querySelectorAll('#gcStickerPage').length]), [n, 1, 1]);
    }
    await t.card.locator('.gcs-preview').click();
    await p.waitForFunction(() => !document.querySelector('#gcStickerSheet,#gcStickerPage,.gcs-printing'));
    assert.deepEqual(await look(), screen, theme + ': all is as before');
    await t.context.close();
  }

  // Three languages, both themes, small and large screens.
  for (const [width, line] of [[320, { boxes: 1, pieces: 24, courier: 25, stickers: 25 }], [390, { boxes: 5, pieces: 3, courier: 2 }], [1280, { boxes: 1, pieces: 24, courier: 25, stickers: 25 }]]) {
    const t = await open({ ...line, width }), { p, card } = t;
    await t.names.click(); await card.locator('.gcs-preview').waitFor();
    if (line.boxes === 5) assert.match(await card.locator('.card-head').innerText(), /هێشتا ستیکەری نییە/, 'two have a barcode, three do not');
    for (const lang of ['ckb', 'ar', 'en']) {
      await setSiteLanguage(p, lang);
      const text = await card.evaluate(n => { const c = n.cloneNode(true); c.querySelectorAll('[translate=no]').forEach(x => x.remove()); return c.innerText || c.textContent; });
      if (lang === 'en') assert.doesNotMatch(text, /[\u0600-\u06ff]/, lang + ' ' + text);
      if (lang === 'ar') assert.doesNotMatch(text, /[ڵڕێەکۆگڤچپژ]/, lang + ' ' + text);
      assert.doesNotMatch(text, /[\u0660-\u0669\u06f0-\u06f9]|[\u{1f300}-\u{1faff}]/u);
      for (const theme of ['dark', 'light']) {
        await p.evaluate(x => { localStorage.setItem('gc-staff-theme', x); document.documentElement.dataset.gcTheme = x; }, theme);
        await p.waitForTimeout(60);
        assert.deepEqual(await p.evaluate(unreadableIn, '#glModal .gl-stickers'), [], `${width} ${lang} ${theme}`);
      }
      const wide = await card.evaluate(n => [n, ...n.querySelectorAll('*')].filter(x => !x.closest('.gcs-preview') && x.offsetWidth && x.scrollWidth > x.clientWidth + 2 && getComputedStyle(x).display !== 'inline').map(x => x.className + ' ' + x.scrollWidth + '>' + x.clientWidth));
      assert.deepEqual(wide, [], `${width} ${lang}`);
      const small = await card.locator('button:visible,input:visible,select:visible').evaluateAll(a => a.filter(x => x.getBoundingClientRect().height < 40).map(x => x.outerHTML.slice(0, 80)));
      assert.deepEqual(small, [], 'large enough to touch');
    }
    assert.deepEqual(t.errors, []); await t.context.close();
  }
  console.log('PASS cargo labels: names print freely, codes are made once, extra codes can go');
} finally { await browser.close(); }
