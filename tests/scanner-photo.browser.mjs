// Simulate a GC QR that only the full-size photo exposes. Real barcode
// formats/pixels are tested separately by barcode-formats.browser.mjs.
import assert from 'node:assert/strict';
import { launchStaffBrowser, staffPage } from './harness/staff-page.mjs';

const browser = await launchStaffBrowser();
try {
  const {page, errors} = await staffPage(browser,{tab:'loads'});
  await page.waitForFunction(() => window.gcLabelReader?.read);
  const runs = await page.evaluate(async () => {
    const original = window.Worker;
    let kind = 'separate';
    const courier = {rawValue:'49000000000077', format:'Code128', corners:[[.1,.68],[.4,.68],[.4,.77],[.1,.77]]};
    const qr = {rawValue:'GC-240',format:'QRCode'};
    window.Worker = class {
      constructor(url,options) {
        if (!String(url).includes('gc-barcode-worker-')) return new original(url,options);
        queueMicrotask(() => this.onmessage({data:{ready:true}}));
      }
      terminate() {}
      postMessage({id,height}) {
        const primary = height > 1200;
        const codes = primary
          ? kind === 'clear' || kind === 'obscured' ? [courier] : [qr]
          : kind === 'fallback' ? [] : [courier];
        this.onmessage({data:{id,codes}});
      }
    };
    window.Tesseract = {createWorker:async () => ({
      terminate(){},
      async recognize() {
        const words = [{text:'GC-244',confidence:95,bbox:{x0:20,y0:15,x1:150,y1:60}}];
        return {data:{text:'GC-244 TEST',blocks:[{paragraphs:[{lines:[{words}]}]}]}};
      },
    })};
    window.ZXingBrowser = {BarcodeFormat:{},BrowserMultiFormatReader:class {
      decodeFromCanvas() {return {text:courier.rawValue,format:courier.format};}
    }};
    const c = document.createElement('canvas');
    c.width = 960; c.height = 1440;
    const ctx = c.getContext('2d');
    const photo = () => new Promise(resolve=>c.toBlob(resolve,'image/png'));
    // The reader checks the grayscale pixels beside the mocked GC box.
    // Keep the original black frame for the obscured case. Use ruled paper
    // for the readable cases so contrast stretching preserves white space.
    ctx.fillRect(0,0,c.width,c.height);
    const obscured = await photo();
    ctx.fillStyle = '#fff';
    ctx.fillRect(0,0,c.width,c.height);
    ctx.fillStyle = '#222';
    for (let y = 0; y < c.height; y += 72) ctx.fillRect(0,y,c.width,1);
    const file = await photo();
    const originalCreate = document.createElement.bind(document);
    const working = [];
    document.createElement = (tag,opts) => {
      const el = originalCreate(tag,opts);
      if (tag === 'canvas') working.push(el);
      return el;
    };
    try {
      const records = [];
      for (kind of ['separate','fallback','clear','obscured']) {
        const queries = [];
        const out = await window.gcLabelReader.read(kind === 'obscured' ? obscured : file,{
          verify: async (gc,tracking) => { queries.push([gc,tracking]); return {gc_code:gc}; },
        });
        const check = window.gcLabelReader.customerCheck('GC-244',out);
        records.push({kind, tracking:out.tracking, reason:check.reason, codes:check.codes.sort(), queries,
          certain:out.gcCertain, reserved:working.reduce((n,c)=>n+c.width*c.height,0)});
      }
      return records;
    } finally { document.createElement = originalCreate; }
  });
  for (const {kind,tracking,reason,codes,queries,certain,reserved} of runs) {
    const clean = kind === 'clear';
    assert.equal(tracking,'49000000000077');
    assert.equal(reason,clean ? '' : kind === 'obscured' ? 'uncertain' : 'multiple');
    assert.deepEqual(codes,clean || kind === 'obscured' ? ['GC-244'] : ['GC-240','GC-244']);
    assert.deepEqual(queries,[['GC-244',clean ? tracking : '']]);
    assert.equal(certain,clean);
    assert.equal(reserved,0,'release the working canvases after each photo');
    console.log('✓ Independent GC evidence and released working canvases',kind);
  }
  assert.deepEqual(errors,[]);
} finally { await browser.close(); }
