// Exercise the built Staff modal against synthetic receipts. Delayed responses
// deliberately ignore aborts to exercise the identity guards independently.
import assert from 'node:assert/strict';
import { launchStaffBrowser, staffPage } from './harness/staff-page.mjs';
import { staffProfile } from './harness/mock-supabase.mjs';

const browser = await launchStaffBrowser();
try {
  const { page, errors } = await staffPage(browser, {
    tab: 'loads', width: 390, overrides: { 'rest:staff': [{ ...staffProfile(), branch: 'china' }] },
  });
  page.setDefaultTimeout(7000);
  await page.evaluate(() => {
    const get = window.fetch.bind(window);
    const customer = gc_code => ({ id: 'demo-' + gc_code, gc_code, name: 'Fixture', is_active: true });
    const demo = window.intakeDemo = {
      lookups: [], checks: [], posts: [], methods: [], attempts: [], preparing: 0, compressions: 0, held: {}, holds: new Set(),
      gc: 'GC-244', tracking: 'JTE300500000001', duplicate: false, unavailable: false,
    };
    const hold = async key => {
      if (!demo.holds.delete(key)) return;
      await new Promise(resolve => { demo.held[key] = resolve; });
      delete demo.held[key];
    };
    const json = data => new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } });
    window.fetch = async (input, options = {}) => {
      const url = new URL(input.url || input, location.href);
      if (url.pathname.endsWith('/account-admin/') && url.searchParams.get('kind') === 'customer_match') {
        const q = url.searchParams.get('q');
        demo.lookups.push(q);
        const selected = customer(q === 'name' ? 'GC-340' : q.toUpperCase());
        await hold('lookup:' + q);
        if (q === 'mixed') return json({customer: null, customers: [customer('GC-244'), customer('GC-340')], shipments: []});
        const exact = demo.badCode ? { ...selected, gc_code: 'GC-2441' } : selected;
        const shipment = { id: 'parcel-' + selected.id, directory_customer_id: selected.id,
          customer_gc_code: selected.gc_code, tracking_id: demo.tracking };
        return json({ customer: exact, customers: [selected], shipments: [shipment] });
      }
      if (url.pathname.endsWith('/warehouse-receiving')) {
        if (options.method === 'POST') {
          const form = options.body;
          demo.posts.push([form.get('tracking_number'), form.get('customer_code'), form.get('shipment_id'),
            form.get('photos').name, form.get('location'), form.get('total_packages')]);
          demo.methods.push(form.get('label_capture_method'));
          demo.attempts.push(form.get('idempotency_key'));
          await hold('post');
          if (demo.outcome === 'collision') {
            return new Response(JSON.stringify({code:'TRACKING_ALREADY_RECEIVED', error:'PRIVATE-SHOULD-NOT-RENDER'}), {status:409});
          }
          if (demo.outcome === 'retry') throw new TypeError('connection interrupted');
          if (demo.outcome === 'committed') {
            demo.duplicate = true;
            if (demo.delayReview) demo.holds.add('check:' + form.get('tracking_number'));
            return new Response('Failed response', {status:502});
          }
          return json({ receipt: { id: 'receipt-123' }, chain: { linked: true, shipment_id: form.get('shipment_id') } });
        }
        const code = url.searchParams.get('tracking_number');
        const items = demo.duplicate ? [{ id:'repeat', batch_code:'ALREADY-HERE' }] : [];
        demo.checks.push(code);
        await hold('check:' + code);
        return demo.unavailable ? json({error:'Invalid response'}) : json({items});
      }
      return get(input, options);
    };
    // Actual matching and confirmation stay enabled. The OCR and image codec
    // are exercised separately with real pixels by cargo-customer-check.
    window.gcLabelReader.prepare = () => { ++demo.preparing; };
    window.gcLabelReader.read = async () => {
      const result = { gc:demo.gc, tracking:demo.tracking, trackingMethod:demo.method, gcCertain:true, format:'Code128' };
      await hold('read');
      return result;
    };
    window.gcMedia = { ...window.gcMedia, shrinkImage: async file => {
      ++demo.compressions;
      await hold('compress');
      return file;
    } };
  });
  const box = id => page.locator('#gcScan' + id);
  const open = () => page.evaluate(() => window.gcOpenTrackingIntake());
  const demo = key => page.evaluate(k => window.intakeDemo[k], key);
  const settings = values => page.evaluate(v => Object.assign(window.intakeDemo, v) && true, values);
  const hold = key => page.evaluate(k => { window.intakeDemo.holds.add(k); }, key);
  const held = key => page.waitForFunction(k => !!window.intakeDemo.held[k], key);
  const release = key => page.evaluate(async k => {
    window.intakeDemo.held[k]();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, key);
  const search = async q => {
    await box('Query').fill(q);
    await box('Query').press('Enter');
  };
  const choose = code => page.locator('#gcScanCustomers [data-customer="demo-' + code + '"]').click();
  const upload = name => box('Photo').setInputFiles({ name, mimeType: 'image/jpeg', buffer: Buffer.from('demo') });
  const ready = () => page.waitForFunction(() => !document.querySelector('#gcScanSave').disabled);
  const trigger = () => box('Tracking').dispatchEvent('change');
  const localized = async messages => {
    for (const [lang, phrase] of Object.entries(messages)) {
      await page.evaluate(code => window.GCLocale.set(code), lang);
      await page.waitForFunction(text => document.querySelector('#gcScanSaveStatus').textContent.includes(text), phrase);
      assert.ok(await box('Modal').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    }
  };
  const tr = 'JTE300500000001', other = 'JTE300500000002';

  assert.equal(await demo('preparing'), 0);
  await open();
  assert.equal(await demo('preparing'), 1);
  assert.equal(await box('Location').inputValue(), 'China');
  await hold('lookup:GC-340');
  await search('GC-340');
  await held('lookup:GC-340');
  await search('gc-244');
  await release('lookup:GC-340');
  await choose('GC-244');
  assert.deepEqual(await demo('lookups'), ['GC-340','gc-244'], 'one read for an exact active selection');
  assert.equal(await box('Start').isEnabled(), true);
  assert.match(await box('Shipment').innerText(), /JTE300500000001/);

  await hold('check:' + tr);
  await upload('first.jpg');
  await held('check:' + tr);
  await trigger();
  assert.deepEqual(await demo('checks'), [tr], 'Enter and blur share the same pending check');
  assert.equal(await box('Save').isEnabled(), false);
  await settings({duplicate:true});
  await box('Tracking').fill(other);
  await trigger();
  await box('Duplicate').waitFor();
  await release('check:' + tr);
  assert.match(await box('Duplicate').innerText(), /ALREADY-HERE/);
  assert.equal(await box('Save').isEnabled(), false, 'a late clear cannot remove a duplicate');
  await settings({duplicate:false,unavailable:true});
  await upload('again.jpg');
  await page.waitForFunction(() => document.querySelector('#gcScanStatus').classList.contains('bad'));
  assert.equal(await box('Save').isEnabled(), false, 'do not trust a malformed duplicate response');
  await settings({unavailable:false});
  await box('Recheck').click();
  await ready();
  await box('Tracking').fill(other);
  await trigger();
  await page.waitForFunction(() => document.querySelector('#gcScanStatus').classList.contains('good'));
  assert.equal(await box('Save').isEnabled(), false, 'a different barcode cannot reuse the old evidence');
  console.log('✓ Exact customer selection uses one read. Slow searches, stale duplicate replies and changed labels cannot enable saving');

  await search('mixed');
  await hold('lookup:GC-340');
  await choose('GC-340');
  await held('lookup:GC-340');
  await search('GC-244');
  await choose('GC-244');
  await release('lookup:GC-340');
  assert.equal(await box('Query').inputValue(), 'GC-244');
  assert.equal(await box('Tracking').inputValue(), '');
  assert.equal(await box('Save').isEnabled(), false);
  await settings({badCode:true});
  await search('GC-244');
  await choose('GC-244');
  assert.equal(await box('Start').isEnabled(), false, 'matching ID alone is insufficient');
  await settings({badCode:false});
  await search('name');
  await choose('GC-340');
  assert.deepEqual((await demo('lookups')).slice(-2), ['name','GC-340'], 'partial match must recheck the code');
  await settings({gc:'GC-340'});
  await hold('read');
  await upload('stale.jpg');
  await held('read');
  await box('Close').click();
  await open();
  await search('GC-244');
  await choose('GC-244');
  await release('read');
  assert.equal(await box('Tracking').inputValue(), '', 'no old frame after reopening');
  assert.equal(await box('Save').isEnabled(), false);
  console.log('✓ A partial match must verify identity again. A stale customer response or camera frame cannot cross receipts');

  await settings({gc:'GC-244'});
  await upload('label.jpg');
  await ready();
  await hold('check:' + tr);
  await hold('compress');
  await box('Save').click();
  await held('check:' + tr);
  await held('compress');
  assert.deepEqual(await demo('posts'), []);
  await box('Save').dispatchEvent('click');
  await release('check:' + tr);
  await box('Query').fill('GC-340');
  await release('compress');
  assert.deepEqual(await demo('posts'), [], 'selecting a different customer while compressing cancels the save');
  assert.equal(await demo('compressions'), 1, 'ignore repeated submit');
  await search('GC-244');
  await choose('GC-244');
  await upload('current.jpg');
  await ready();
  await settings({duplicate:true});
  await box('Save').click();
  await box('Duplicate').waitFor();
  assert.deepEqual(await demo('posts'), [], 'the final read also protects against another device saving first');
  assert.equal(await box('Save').isEnabled(), false);

  await settings({duplicate:false,tracking:other});
  await upload('final.jpg');
  await ready();
  await hold('post');
  await box('Save').click();
  await held('post');
  await box('Save').dispatchEvent('click');
  await release('post');
  await box('Success').waitFor();
  assert.match(await box('Success').innerText(), /receipt-123/);
  assert.deepEqual(await demo('posts'), [[other,'GC-244','parcel-demo-GC-244','final.jpg','China','1']]);
  assert.equal(await box('Save').isEnabled(), false);
  assert.deepEqual(await demo('methods'), ['barcode']);

  // A second device can win after both preflight checks have completed.
  const lost = 'JTE300500000012', replay = 'JTE300500000013', late = 'JTE300500000014';
  await settings({tracking:tr, method:'ocr', outcome:'collision'});
  await upload('simultaneous.jpg');
  await ready();
  await box('Save').click();
  await box('Duplicate').waitFor();
  assert.equal(await box('Save').isEnabled(), false);
  assert.equal(await box('Success').isVisible(), false);
  assert.doesNotMatch(await box('Modal').innerText(), /PRIVATE-SHOULD-NOT-RENDER|undefined|ALREADY-HERE/);
  await localized({ en:'No duplicate was created', ar:'لم يُنشأ إيصال مكرر', ckb:'وەسڵی دووبارە دروست نەکرا' });
  const priorChecks = (await demo('checks')).length;
  await trigger();
  assert.equal((await demo('checks')).length, priorChecks, 'blur cannot erase a confirmed conflict');
  assert.equal(await box('Save').isEnabled(), false);
  assert.deepEqual(await demo('methods'), ['barcode','ocr']);

  await settings({tracking:lost, method:'barcode', outcome:'committed'});
  await upload('dropped.jpg');
  await ready();
  await box('Save').click();
  await box('Duplicate').waitFor();
  assert.match(await box('Duplicate').innerText(), /ALREADY-HERE/);
  assert.equal(await box('Save').isEnabled(), false);
  assert.equal((await demo('posts')).length, 3, 'lost response is reconciled with one GET, never an automatic POST');
  assert.equal((await demo('checks')).filter(x => x === lost).length, 3);
  console.log('✓ Two phones racing to save and a lost response after commit cannot issue another receipt');

  await settings({tracking:replay, outcome:'retry', duplicate:false});
  await upload('retry.jpg');
  await ready();
  await box('Save').click();
  await ready();
  assert.equal((await demo('posts')).length, 4);
  assert.ok(await box('SaveStatus').evaluate(el => el.classList.contains('bad')));
  await localized({ en:'whether the receipt was saved', ar:'تأكيد حفظ الإيصال', ckb:'تۆماربوونی وەسڵەکە' });
  await box('Recheck').click();
  await ready();
  await settings({outcome:''});
  await box('Save').click();
  await box('Success').waitFor();
  const keys = await demo('attempts');
  assert.equal(keys.length, 5);
  assert.equal(new Set(keys.slice(0,4)).size, 4);
  assert.ok(keys.at(-1) && keys.at(-1) === keys.at(-2), 'a manual retry keeps the original key');
  assert.equal((await demo('checks')).filter(x => x === replay).length, 5);

  await settings({tracking:late, outcome:'committed', delayReview:true});
  await upload('late.jpg');
  await ready();
  await box('Save').click();
  await held('check:' + late);
  await box('Close').click();
  await open();
  await search('GC-244');
  await choose('GC-244');
  await release('check:' + late);
  assert.equal(await box('Duplicate').isVisible(), false);
  assert.equal(await box('SaveStatus').textContent(), '');
  assert.equal(await box('Tracking').inputValue(), '');
  console.log('✓ A manual retry preserves the idempotency key. A delayed conflict cannot follow the operator into another receipt');

  await settings({gc:'GC-2441',duplicate:false,outcome:''});
  await upload('other-customer.jpg');
  await page.locator('.gc-lr-review[data-reason="other"]').waitFor();
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await page.locator('.gc-lr-review').waitFor({state:'detached'});
  await box('Modal').waitFor({state:'hidden'});
  assert.equal(await box('Selected').textContent(), '');
  assert.equal(await box('Success').textContent(), '');
  assert.deepEqual(errors, []);
  console.log('✓ Compression and final duplicate lookup overlap. A changed customer or duplicate blocks submission. Double-tapping submits once');
} finally {
  await browser.close();
}
