// A test-only encoder independent of the reader. Run after npm run build
// with Playwright and bwip-js@4.11.4 available to Node (or BWIP_JS_PACKAGE).
// The generated symbols and the encoder never ship to the site.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { launchStaffBrowser, staffPage } from './harness/staff-page.mjs';
const bwip = createRequire(import.meta.url)(process.env.BWIP_JS_PACKAGE || 'bwip-js');
const waybill = '49000000000027';
const fixtures = [
  ['code128'], ['code39'], ['code39ext','GcAB0123','GCAB0123'], ['code93',waybill,waybill,{ includecheck: true }], ['interleaved2of5'], ['itf14','09521234543213'],
  ['rationalizedCodabar','A0123456789B','0123456789'], ['telepen','TEST0123'], ['telepennumeric','01234567'],
  ['code32','01234567','A012345676'], ['ean8','95200002'], ['ean13','9520123456788'],
  ['upca','012345000058','0012345000058'], ['upce','01234558','0012345000058'],
  ['isbn','978-1-56581-231-4','9781565812314'],
  ...['gs1-128','gs1datamatrix','gs1datamatrixrectangular','gs1qrcode']
    .map(name => [name,'(00)000000000000000017','000000000000000017']),
  ...['databaromni','databarstacked','databarstackedomni','databarlimited','databartruncated']
    .map(name => [name,'(01)09521234543213','0109521234543213']),
  ...['databarexpanded','databarexpandedstacked'].map(name => [name,'(01)09521234543213(3103)000123','01095212345432133103000123']),
  ['qrcode'], ['microqrcode'], ['rectangularmicroqrcode','1234','1234',{ version: 'R17x139' }],
  ['datamatrix'], ['datamatrixrectangular','1234'], ['datamatrixrectangularextension','1234','1234',{ version: '8x96' }],
  ['azteccode'], ['azteccodecompact'], ['maxicode',waybill,waybill,{ mode: 4 }],
  ['pdf417'], ['pdf417compact'], ['micropdf417'],
];
const browser = await launchStaffBrowser();
try {
  const { page, errors } = await staffPage(browser, { tab: 'loads' });
  const shots = [];
  for (const [bcid, text = waybill, expected = text, opts = {}] of fixtures) {
    const file = await bwip.toBuffer({ bcid, text, ...opts, scale: 4, padding: 14, backgroundcolor: 'ffffff' });
    shots.push({ bcid, expected, encoded: file.toString('base64') });
  }
  const results = await page.evaluate(async images => {
    const reader = window.gcLabelReader;
    const out = [];
    const stress = [];
    for (const { bcid, encoded, expected } of images) {
      const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
      const file = new File([bytes], 'barcode.png', { type: 'image/png' });
      const start = performance.now();
      const result = await reader.read(file, { codeOnly: true });
      out.push({ bcid, code: result.tracking, format: result.format, method: result.trackingMethod, ms: Math.round(performance.now() - start) });
      if (['code128', 'qrcode', 'datamatrix', 'pdf417'].includes(bcid)) {
        const img = await createImageBitmap(file);
        const canvas = document.createElement('canvas');
        canvas.width = img.height; canvas.height = img.width;
        const g = canvas.getContext('2d');
        g.translate(canvas.width, 0);
        g.rotate(Math.PI / 2);
        g.drawImage(img, 0, 0);
        img.close();
        g.globalCompositeOperation = 'difference';
        g.fillStyle = 'white';
        g.fillRect(0, 0, canvas.height, canvas.width);
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        const turned = await reader.read(new File([blob], 'turned.png', { type: 'image/png' }), { codeOnly: true });
        stress.push({ bcid, ok: turned.tracking === expected && turned.trackingMethod === 'barcode' });
      }
    }
    return { out, stress };
  }, shots);
  const { out, stress } = results;
  for (const result of out) console.log(result.bcid, result.method, result.code, result.ms + ' ms');
  assert.deepEqual(errors, []);
  assert.deepEqual(stress.filter(x => !x.ok), []);
  console.log('✓ Inverted and rotated Code 128, QR, Data Matrix and PDF417');
  assert.deepEqual(out.filter((r, i) => r.code !== shots[i].expected || r.method !== 'barcode'), []);
  console.log('✓ ' + out.length + ' synthetic barcode variants decoded by the shipped reader');
  // Different formats often encode the same test value. Alternate numbers
  // so a still-visible frame can never pass as the next test, even on a slow
  // device. The production camera normally suppresses repeats for a session.
  const groups = new Map();
  shots.forEach((shot, i) => {
    if (!groups.has(shot.expected)) groups.set(shot.expected, []);
    groups.get(shot.expected).push({ ...shot, format: out[i].format });
  });
  const feed = [];
  while (feed.length < shots.length) {
    const group = [...groups.values()].filter(g => g.length && g[0].expected !== feed.at(-1)?.expected)
      .sort((a, b) => b.length - a.length)[0];
    assert.ok(group, 'Alternate different tracking numbers in the video fixture');
    feed.push(group.shift());
  }
  const video = await page.evaluate(async images => {
    const canvas = document.createElement('canvas');
    canvas.width = 1280; canvas.height = 800;
    const g = canvas.getContext('2d');
    g.fillStyle = 'white';
    g.fillRect(0, 0, canvas.width, canvas.height);
    const stream = canvas.captureStream(15);
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => stream } });
    const refresh = setInterval(() => {
      g.fillStyle = Date.now() % 2 ? '#fff' : '#eee';
      g.fillRect(0, 0, 2, 2);
    }, 90);
    let done;
    const reader = await window.gcLabelReader.live({
      onCode(code, info) {
        done?.({ code, format: info.format });
        return true;
      },
    });
    const results = [];
    try {
      for (const { bcid, encoded, expected } of images) {
        const img = new Image();
        img.src = 'data:image/png;base64,' + encoded;
        await img.decode();
        g.fillStyle = 'white';
        g.fillRect(0, 0, canvas.width, canvas.height);
        const ratio = Math.min(1, canvas.width / img.width, canvas.height / img.height);
        const w = Math.round(img.width * ratio), h = Math.round(img.height * ratio);
        const hit = await new Promise(resolve => {
          const timeout = setTimeout(() => resolve({ code: null }), 6000);
          done = result => { clearTimeout(timeout); resolve(result); };
          reader.forget(expected);
          g.drawImage(img, (canvas.width - w) >> 1, (canvas.height - h) >> 1, w, h);
        });
        done = null;
        results.push({ bcid, ...hit });
      }
    } finally { clearInterval(refresh); reader.stop(); }
    return results;
  }, feed);
  assert.deepEqual(video.filter((v, i) => v.code !== feed[i].expected || v.format !== feed[i].format), []);
  assert.deepEqual(errors, []);
  console.log('✓ All ' + video.length + ' variants read from a continuous camera feed');
} finally { await browser.close(); }
