// Camera failures, missing local workers and partial native support. No
// physical camera, customer account, backend or production writes involved.
import assert from 'node:assert/strict';
import { launchStaffBrowser, setSiteLanguage, staffPage } from './harness/staff-page.mjs';

const browser = await launchStaffBrowser();
try {
  const { page, errors, seen } = await staffPage(browser, { tab: 'loads' });
  await page.route('**/vendor/tesseract-7.0.0/tesseract.min.js', r => r.abort('failed'));
  await page.evaluate(() => {
    // An older device where the WebAssembly worker cannot be started.
    const WorkerClass = window.Worker;
    window.Worker = class extends WorkerClass {
      constructor(url, opts) {
        if (String(url).includes('gc-barcode-worker')) throw new Error('worker_unavailable');
        super(url, opts);
      }
    };
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: {} });
    Object.defineProperty(window, 'BarcodeDetector', { configurable: true, writable: true, value: undefined });
  });
  const failures = await page.evaluate(async () => {
    const result = [];
    for (const name of ['NotAllowedError','NotReadableError','SecurityError','NotFoundError']) {
      navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('test', name); };
      try { await window.gcLabelReader.live(); }
      catch (err) { result.push(err.message); }
    }
    return result;
  });
  assert.deepEqual(failures, ['camera_denied','camera_busy','camera_restricted','camera_unavailable']);
  assert.equal(await page.locator('.gc-lr-live').count(), 0);
  console.log('✓ Permission denied, busy, restricted and unavailable cameras release the overlay');
  const result = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    JsBarcode(c, '49000000000071', { format:'CODE128', width:3, height:160, margin:25 });
    const file = await new Promise(resolve => c.toBlob(resolve, 'image/png'));
    const r = await window.gcLabelReader.read(file, { codeOnly: true });
    return [r.tracking, r.trackingMethod];
  });
  assert.deepEqual(result, ['49000000000071','barcode']);
  console.log('✓ A local JS reader can decode the parcel photo without WebAssembly');
  await page.evaluate(() => {
    window.calls = [];
    window.requests = 0;
    window.attempts = 0;
    // Simulate WebKit receiving a live track without its first video frame.
    // The reader should recover using that track, without a permission prompt.
    const play = HTMLVideoElement.prototype.play;
    HTMLVideoElement.prototype.play = function () {
      if (++window.attempts === 1) {
        this.pause();
        this.srcObject = null;
        return new Promise(() => {});
      }
      return play.call(this);
    };
    const c = document.createElement('canvas'), g = c.getContext('2d');
    c.width = 720; c.height = 480;
    navigator.mediaDevices.getUserMedia = async () => {
      window.requests++;
      const stream = c.captureStream(12);
      const track = stream.getVideoTracks()[0];
      const timer = setInterval(() => {
        if (track.readyState === 'ended') { clearInterval(timer); return; }
        g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
        g.fillStyle = '#000'; g.fillRect((Date.now() % 50) | 0, 0, 1, 1);
      }, 100);
      return stream;
    };
    window.BarcodeDetector = class {
      static async getSupportedFormats() { return ['aztec','pdf417','upc_e','unknown']; }
      constructor({formats}) { window.requestedFormats = formats; }
      async detect(frame) {
        if (frame.tagName !== 'CANVAS') throw new Error('exposure was not frozen');
        return [{ format: 'aztec', rawValue: '49000000000072' }];
      }
    };
  });
  await page.evaluate(async () => {
    const lr = window.gcLabelReader;
    window.ctl = await lr.live({ parcels: true, onCode: async (code, info) => {
      const decision = await lr.confirmCustomer({ selected: 'GC-340', tracking: code, info, anchor: info.anchor });
      window.calls.push({ decision, code, gc: info.gc, format: info.format });
      return decision;
    }});
  });
  const review = page.locator('.gc-lr-review[open][data-reason="missing"]');
  await review.waitFor({ timeout: 13000 });
  for (const lang of ['ar', 'ckb', 'en']) {
    await setSiteLanguage(page, lang);
    assert.ok(await review.isVisible(), 'Missing GC still requires a decision in ' + lang);
    assert.deepEqual(await page.evaluate(() => window.calls), []);
  }
  assert.match(await page.locator('#gcLrGuidance').innerText(), /text reader is unavailable/i);
  assert.deepEqual(await page.evaluate(() => [window.requests, window.attempts >= 2]), [1, true]);
  console.log('✓ A stalled first frame recovers on the same camera stream');
  assert.deepEqual(await page.evaluate(() => window.requestedFormats), ['aztec','pdf417','upc_e']);
  await page.evaluate(() => window.ctl.stop());
  await page.waitForFunction(() => window.calls.length > 0);
  assert.deepEqual(await page.evaluate(() => window.calls), [{ decision: 'skip', code:'49000000000072', gc:'', format:'aztec' }]);
  assert.deepEqual(seen.filter(x => x.includes('POST /functions/v1/cargo-loads')), []);
  assert.deepEqual(errors, []);
  console.log('✓ Partial native support still works and unavailable OCR requires confirmation. Closing abandons the decision');
} finally { await browser.close(); }
