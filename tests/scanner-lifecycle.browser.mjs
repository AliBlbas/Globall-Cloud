// Exercise preparation, frame boundaries and cancellation independently of the
// actual OCR/decoder suite. No identity, parcel or remote camera is used here.
import assert from 'node:assert/strict';
import { launchStaffBrowser, staffPage } from './harness/staff-page.mjs';

const browser = await launchStaffBrowser();
try {
  const { page, errors } = await staffPage(browser, {
    tab: 'loads',
    beforeNavigate: async page => page.addInitScript(() => {
      const WorkerClass = window.Worker;
      const stats = window.scanStats = { starts: 0, cameras: 0, ocr: 0, probes: 0, full: 0, calls: [] };
      const courier = rawValue => ({rawValue, format:'Code128'});
      window.scanMode = 'blocked';
      window.Worker = class {
        constructor(url, options) {
          if (!String(url).includes('/gc-barcode-worker-')) return new WorkerClass(url, options);
          stats.starts++;
          queueMicrotask(() => this.onmessage({data: {ready: true}}));
        }
        terminate() {}
        postMessage({id, probe, thorough, width, height}) {
          if (probe) window.scanProbeSize = [width, height];
          if (thorough) window.scanFullSize = [width, height];
          const reply = codes => this.onmessage({data: {id, codes}});
          if (probe) {
            stats.probes++;
            if (['matrix','sort-only'].includes(window.scanMode)) return reply([]);
            return reply([courier('49000000000041')]);
          }
          if (thorough) stats.full++;
          if (['blank','focused'].includes(window.scanMode)) return reply([courier('49000000000041')]);
          if (window.scanMode === 'matrix') return reply([
            {rawValue:'49000000000045',format:'QRCode'}, {rawValue:'GC-340',format:'QRCode'}
          ]);
          // A quick linear pass sees only a single waybill. The full scan
          // can still find a second, a different bag, or an extra QR.
          if (['frozen','legacy'].includes(window.scanMode)) return reply([courier('49000000000041'), {rawValue:'GC-340',format:'QRCode'}]);
          if (window.scanMode === 'blocked') return reply([courier('49000000000041'), courier('49000000000042')]);
          if (window.scanMode === 'other') return reply([courier('49000000000042'), {rawValue:'GC-240',format:'QRCode'}]);
          if (window.scanMode === 'paused') return reply([courier('49000000000043'), {rawValue:'GC-340',format:'QRCode'}]);
          const sorting = {rawValue:'177000000000828',format:'QRCode'};
          if (window.scanMode === 'waybill-and-sort') return reply([
            courier('49000000000041'), {rawValue:'GC-340',format:'QRCode'}, sorting
          ]);
          if (window.scanMode === 'sort-only') {
            // The preview is still showing the same sticker when a slow
            // phone finally finishes decoding the first QR-only frame.
            window.sortReads++;
            if (window.sortReads === 1) return setTimeout(() => {
              window.sortSeenAt = performance.now();
              reply([sorting]);
            }, 1800);
            return reply([sorting]);
          }
          if (window.scanMode === 'done') return reply([courier('49000000000044'), {rawValue:'GC-340',format:'QRCode'}]);
          reply([]);
        }
      };
      window.Tesseract = { createWorker: async () => {
        stats.ocr++;
        return {
          recognize: async () => {
            if (['blank','focused'].includes(window.scanMode)) {
              const count = ++window.reads;
              // Preserve the full first sweep. Only change pixels after it.
              if (count === 2 && window.scanMode === 'focused') window.focusPatch = true;
              return {data:{text: count > 2 ? 'GC-240' : ''}};
            }
            if (window.scanMode === 'paused') await new Promise(resolve => { window.releaseRead = resolve; });
            return {data: {text: 'GC-340'}};
          },
          terminate() {},
        };
      }};
      Object.defineProperty(window,'BarcodeDetector',{configurable:true,value:undefined});
      Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async () => {
        stats.cameras++;
        const sensor = document.createElement('canvas'), ctx = sensor.getContext('2d');
        sensor.width = 720; sensor.height = 1280;
        const staticCamera = ['legacy', 'matrix', 'blank', 'focused'].includes(window.scanMode);
        if (staticCamera) {
          ctx.fillStyle = window.testShade;
          ctx.fillRect(0, 0, sensor.width, sensor.height);
        }
        const stream = sensor.captureStream(15);
        const track = window.testTrack = stream.getVideoTracks()[0];
        let i = 0;
        const timer = setInterval(() => {
          if (track.readyState === 'ended') { clearInterval(timer); return; }
          ctx.fillStyle = staticCamera ? window.testShade : (++i % 2 ? '#fff' : '#fefefe');
          ctx.fillRect(0, 0, sensor.width, sensor.height);
          if (window.focusPatch) {
            ctx.fillStyle = '#111';
            ctx.fillRect(150, 418, 30, 24);
          }
        }, 70);
        return stream;
      }}});
      window.toggleVisibility = hidden => {
        Object.defineProperty(document, 'hidden', {configurable:true,value:hidden});
        Object.defineProperty(document, 'visibilityState', {configurable:true,value:hidden ? 'hidden' : 'visible'});
        document.dispatchEvent(new Event('visibilitychange'));
      };
    }),
  });
  const metrics = () => page.evaluate(() => window.scanStats);
  await page.waitForFunction(() => typeof window.gcLabelReader?.prepare === 'function');
  const untouched = { starts: 0, cameras: 0, ocr: 0, probes: 0, full: 0, calls: [] };
  assert.deepEqual(await metrics(), untouched);
  await page.evaluate(() => {
    const prepare = () => window.gcLabelReader.prepare({print:true});
    const network = {};
    Object.defineProperty(navigator,'connection',{configurable:true,value:network});
    network.saveData = true; prepare();
    network.saveData = false; network.effectiveType = 'slow-2g'; prepare();
    network.effectiveType = '2g'; prepare();
    network.effectiveType = '4g'; window.toggleVisibility(true); prepare(); window.toggleVisibility(false);
    Object.defineProperty(navigator,'onLine',{configurable:true,value:false}); prepare();
    Object.defineProperty(navigator,'onLine',{configurable:true,value:true});
  });
  assert.deepEqual(await metrics(), untouched);
  await page.evaluate(() => { window.gcLabelReader.prepare(); window.gcLabelReader.prepare(); });
  assert.deepEqual(await metrics(), {...untouched,starts:1});
  let releaseRates, rateCalls = 0;
  const delayed = new Promise(resolve => { releaseRates = resolve; });
  await page.route('**/functions/v1/cargo-loads**', async route => {
    const req = route.request(), query = new URL(req.url()).searchParams;
    if (req.method() !== 'GET' || query.get('view') !== 'rates') return route.fallback();
    rateCalls++;
    assert.equal(query.get('names_only'), '1');
    await delayed;
    return route.fulfill({json:{ok:true,types:[{item_type:'DELAYED'}]},headers:{'access-control-allow-origin':'*'}});
  });
  await page.locator('[data-receive]').first().click();
  await page.waitForFunction(() => window.scanStats.ocr === 1);
  assert.deepEqual(await metrics(), {...untouched,starts:1,ocr:1});
  await page.locator('#glType').fill('CHOSEN');
  await page.locator('#glModal [data-bulk-scan]').click();
  const bulkType = page.locator('#gcbType');
  await bulkType.waitFor();
  assert.equal(await bulkType.inputValue(),'CHOSEN');
  await bulkType.fill('STAFF CHOICE');
  releaseRates();
  await page.waitForFunction(() => document.querySelector('#gcbTypes option')?.value === 'DELAYED');
  assert.equal(await bulkType.inputValue(),'STAFF CHOICE');
  assert.equal(rateCalls,1);
  assert.deepEqual(await metrics(), {...untouched,starts:1,ocr:1});
  await page.evaluate(() => window.gcCargoKit.closeModal());
  console.log('✓ Single and continuous intake open before type names arrive and keep edits while sharing a single lookup');
  console.log('✓ No camera or OCR on initial load. Data saver, slow networks, hidden and offline tabs skip preparation');
  await page.evaluate(async () => {
    // A phone can keep advancing currentTime while the camera has delivered
    // only one exposure. The watchdog must never count that image twice.
    const proto = HTMLVideoElement.prototype;
    const quality = proto.getVideoPlaybackQuality;
    proto.getVideoPlaybackQuality = function () {
      if (['blank','focused'].includes(window.scanMode)) return {totalVideoFrames: Math.floor(performance.now()/70)+1};
      if (window.scanMode === 'frozen') return {totalVideoFrames: 1, droppedVideoFrames: 0};
      return quality?.call(this);
    };
    window.nativeFinished = false;
    Object.defineProperty(window, 'BarcodeDetector', {configurable:true, value:class {
      static getSupportedFormats() {
        return new Promise(resolve => {
          window.resumeDetector = () => { window.nativeFinished = true; resolve([]); };
          setTimeout(window.resumeDetector, 1300);
        });
      }
    }});
    window.scanMode = 'frozen';
    window.scanControl = await window.gcLabelReader.live({parcels:true,onCode: (code,info) => {
      window.scanStats.calls.push({code,reason:window.gcLabelReader.customerCheck('GC-340',info).reason});
      return true;
    }});
  });
  assert.equal(await page.evaluate(() => window.nativeFinished),false, 'a ready reader can start before the native format query finishes');
  await page.evaluate(() => window.resumeDetector());
  console.log('✓ A slow native capability check does not delay a ready local reader');
  await page.waitForFunction(() => window.scanStats.probes > 0);
  await page.waitForTimeout(550);
  assert.deepEqual((await metrics()).calls, [], 'a frozen frame is not a second exposure');
  assert.equal((await metrics()).probes, 1, 'the watchdog must not decode frozen pixels repeatedly');
  await page.evaluate(() => { window.scanMode = 'blocked'; });
  console.log('✓ A single stalled linear barcode is not accepted as two exposures');
  await page.waitForFunction(() => window.scanStats.probes >= 2 && window.scanStats.full >= 2);
  assert.deepEqual((await metrics()).calls, []);
  assert.deepEqual(await page.evaluate(() => window.scanProbeSize), [720,400], 'the portrait probe keeps the full barcode width');
  assert.deepEqual(await page.evaluate(() => window.scanFullSize), [720,1280], 'independent confirmation keeps every row');
  await page.evaluate(() => { window.scanMode = 'other'; });
  await page.waitForFunction(() => window.scanStats.calls.length > 0);
  assert.deepEqual((await metrics()).calls,[{code:'49000000000042',reason:'multiple'}]);
  console.log('✓ A quick reading cannot submit two waybills or hide a conflicting GC in the full exposure');
  await page.evaluate(() => { window.scanMode = 'paused'; });
  await page.waitForFunction(() => typeof window.releaseRead === 'function');
  await page.evaluate(() => {
    window.toggleVisibility(true);
    const preview = document.querySelector('.gc-lr-live video');
    const original = preview.play.bind(preview);
    window.resumeCalls = 0;
    // First playback request resolves without actually resuming the preview.
    preview.play = () => ++window.resumeCalls === 1 ? Promise.resolve() : original();
    preview.pause();
    window.toggleVisibility(false);
    window.scanMode = 'done';
    window.releaseRead();
  });
  await page.waitForFunction(() => window.scanStats.calls.some(row => row.code === '49000000000044'));
  assert.equal(await page.locator('.gc-lr-live video').evaluate(v => v.paused), false);
  assert.equal(await page.evaluate(() => window.resumeCalls), 2, 'rebind once if the first resume stalls');
  await page.evaluate(() => window.scanControl.stop());
  const result = await metrics();
  assert.equal(result.ocr,1);
  assert.equal(result.starts,1);
  assert.equal(result.cameras,1);
  assert.deepEqual(result.calls,[{code:'49000000000042',reason:'multiple'},{code:'49000000000044',reason:''}]);
  assert.equal(await page.evaluate(() => window.testTrack.readyState), 'ended');
  assert.deepEqual(errors, []);
  console.log('✓ A hidden and reopened tab ignores the outstanding OCR result and reads the current parcel exactly once');
  // Even if the second reading of a strip could return a spurious GC, a
  // frozen, empty recipient region stays missing. A focus change must still
  // reach OCR after a fresh waybill decode, including on the next session.
  for (const mode of ['blank', 'focused']) {
    await page.evaluate(async mode => {
      window.scanMode = mode;
      window.testShade = '#fff';
      window.focusPatch = false;
      window.reads = 0;
      window.scanStats.full = 0;
      window.scanStats.calls.length = 0;
      window.scanControl = await window.gcLabelReader.live({parcels:true,onCode(code, info) {
        window.scanStats.calls.push({code, ...window.gcLabelReader.customerCheck('GC-340',info), reads:window.reads});
        return true;
      }});
    },mode);
    await page.waitForFunction(() => window.scanStats.calls.length > 0, null, {timeout:6000});
    await page.evaluate(() => window.scanControl.stop());
    const { calls, full } = await metrics();
    assert.ok(full >= 2, 'two complete barcode reads precede a blank refocus result');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].code, '49000000000041');
    assert.equal(calls[0].reason, mode === 'blank' ? 'missing' : 'other');
    if (mode === 'blank') assert.equal(calls[0].reads, 2, 'identical empty crop only goes through OCR once');
    else assert.deepEqual(calls[0].codes, ['GC-240']);
    await page.evaluate(() => { window.focusPatch = false; });
  }
  console.log('✓ A repeated blank stays missing, and changed recipient pixels get a fresh reading');
  await page.evaluate(async () => {
    window.scanMode = 'waybill-and-sort';
    window.sortReads = 0;
    window.scanStats.calls.length = 0;
    window.scanControl = await window.gcLabelReader.live({parcels:true,onCode(code) {
      window.scanStats.calls.push(code);
      return true;
    }});
  });
  await page.waitForFunction(() => window.scanStats.calls.length === 1);
  await page.evaluate(() => { window.scanMode = 'sort-only'; });
  await page.waitForFunction(() => window.sortReads >= 6 && performance.now() - window.sortSeenAt > 950);
  assert.deepEqual((await metrics()).calls, ['49000000000041']);
  const seen = await page.evaluate(() => {
    window.toggleVisibility(true);
    window.toggleVisibility(false);
    window.returnedAt = performance.now();
    return window.sortReads;
  });
  await page.waitForFunction(n => window.sortReads >= n + 6 && performance.now() - window.returnedAt > 1800, seen);
  assert.deepEqual((await metrics()).calls, ['49000000000041'], 'same sorting QR after a background round trip');
  await page.evaluate(() => { window.scanMode = 'done'; });
  await page.waitForFunction(() => window.scanStats.calls.includes('49000000000044'));
  await page.evaluate(() => window.scanControl.stop());
  assert.deepEqual((await metrics()).calls, ['49000000000041','49000000000044']);
  console.log('✓ A slowly decoded sorting QR cannot become a second parcel or hide the following waybill');

  // Some live streams report zero counters for the entire session.
  // A timer firing, or a stalled frame callback, cannot be the second
  // sighting of a linear code. Verify recovery on a genuine pixel change.
  for(const stalled of [false,true]){
    await page.evaluate(async stalled=>{
      const proto=HTMLVideoElement.prototype;
      proto.getVideoPlaybackQuality=()=>({totalVideoFrames:0,droppedVideoFrames:0});
      Object.defineProperty(proto,'webkitDecodedFrameCount',{value:0,configurable:true});
      Object.defineProperty(proto,'requestVideoFrameCallback',{value:stalled?()=>470:undefined,configurable:true});
      Object.defineProperty(proto,'cancelVideoFrameCallback',{value:()=>{},configurable:true});
      window.scanMode='legacy';
      window.testShade='#fff';
      window.scanStats.calls.length=0;
      window.scanStats.probes=0;
      window.scanControl=await window.gcLabelReader.live({parcels:true,onCode(code){
        window.scanStats.calls.push(code);return true;
      }});
    },stalled);
    await page.waitForFunction(()=>window.scanStats.probes>0);
    await page.waitForTimeout(550);
    assert.deepEqual((await metrics()).calls,[]);
    assert.equal((await metrics()).probes,1);
    await page.evaluate(()=>{window.testShade='#222'});
    await page.waitForFunction(()=>window.scanStats.calls.length>0);
    assert.deepEqual((await metrics()).calls,['49000000000041']);
    await page.evaluate(()=>window.scanControl.stop());
    assert.equal(await page.evaluate(()=>window.testTrack.readyState),'ended');
    assert.deepEqual(errors,[]);
    console.log('✓ Zero frame counters and '+(stalled?'a stalled callback':'no callback')+' cannot confirm a frozen camera. Changed pixels resume scanning');
  }
  // A linear-only probe cannot read a QR. Give the complete reader
  // one pass even if a legacy sensor reports no subsequent exposure.
  await page.evaluate(async () => {
    window.scanMode = 'matrix';
    window.testShade = '#fff';
    window.scanStats.calls.length = 0;
    window.scanStats.probes = 0;
    window.scanStats.full = 0;
    window.scanControl = await window.gcLabelReader.live({parcels:true,onCode(code) {
      window.scanStats.calls.push(code);
      return true;
    }});
  });
  await page.waitForFunction(() => window.scanStats.calls.length > 0, null, {timeout:4500});
  assert.deepEqual((await metrics()).calls,['49000000000045']);
  assert.equal((await metrics()).probes,1);
  assert.equal((await metrics()).full,1);
  await page.evaluate(() => window.scanControl.stop());
  assert.deepEqual(errors,[]);
  console.log('✓ A legacy, static QR still reaches the full reader once after an empty linear probe');
} finally { await browser.close(); }
