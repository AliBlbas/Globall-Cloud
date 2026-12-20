// Cold startup against the built assets only. This server accepts no uploads.
// Hold paired requests until both arrive to test concurrency independently
// of processor speed. Use real pixels, the WASM decoder and the OCR model.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { launchStaffBrowser } from './harness/staff-page.mjs';

const assets = new Map();
const reader = '/gc-label-reader-20261211.js', barcode = '/gc-barcode-worker-20261218.js';
const startup = '/vendor/tesseract-7.0.0/gc-ocr-worker-20261220.js', paint = '/vendor/JsBarcode-3.11.6.all.min.js';
const tess = '/vendor/tesseract-7.0.0/', zxing = '/vendor/zxing-wasm-3.1.9/';
const lang = tess + 'eng.traineddata.gz', runtime = tess + 'worker.min.js';
const binary = zxing + 'zxing_reader.wasm', loader = zxing + 'reader.js';
for (const file of [reader, barcode, startup, paint, lang, runtime, loader, binary,
  tess + 'tesseract.min.js', tess + 'tesseract-core-simd-lstm.wasm.js', tess + 'tesseract-core-lstm.wasm.js']) {
  assets.set(file,readFileSync(resolve('public',file.slice(1))));
}
const workerPolicy = readFileSync('public/functions/_middleware.js','utf8').match(/export const OCR_WORKER_CSP = "([^"]+)"/)[1];
const pagePolicy = "default-src 'none'; worker-src 'self'; script-src 'self'; connect-src 'self'; img-src blob: data:";
const reads = [], blocked = [], stalled = [], gates = new Map();
let mode;
const attempts = file => reads.filter(path => path === file).length;
function together(pair, file, respond) {
  if (gates.has(pair)) {
    const first = gates.get(pair);
    clearTimeout(first.timer);
    gates.delete(pair);
    first.respond();
    respond();
  } else {
    const timer = setTimeout(() => {
      stalled.push(file);
      gates.delete(pair);
      respond();
    }, 3000);
    gates.set(pair, {timer,respond});
  }
}
const server = createServer((req, res) => {
  const file = new URL(req.url,'http://127.0.0.1').pathname;
  if (req.method !== 'GET' || !(file === '/' || assets.has(file))) {
    if (file !== '/favicon.ico') blocked.push(file);
    res.writeHead(404).end();
    return;
  }
  if (file === '/') {
    res.writeHead(200,{'Content-Type':'text/html','Content-Security-Policy':pagePolicy,'Cache-Control':'no-store'});
    res.end(`<!doctype html><meta charset=utf-8><title>Reader test</title><script src="${paint}"></script><script src="${reader}"></script>`);
    return;
  }
  reads.push(file);
  const send = () => {
    if ((mode === 'retry' && (file === lang || file === binary) && attempts(file) === 1) ||
        (mode === 'old' && file === startup)) {
      res.writeHead(503, {'Cache-Control':'no-store'}).end();
      return;
    }
    const type = file.endsWith('.js') ? 'application/javascript' : file === lang ? 'application/gzip' : 'application/wasm';
    res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store',
      'Content-Security-Policy':file === barcode || file === startup || file.startsWith(tess) ? workerPolicy : pagePolicy});
    res.end(assets.get(file));
  };
  if (mode === 'first' && (file === binary || file === loader)) together('barcode',file,send);
  else if (mode === 'first' && (file === runtime || file === lang)) together('print',file,send);
  else send();
});
const browser = await launchStaffBrowser();
try {
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  for (const sequence of [['first','again'],['retry'],['old'],['restricted'],['barcode']]) {
    const context = await browser.newContext({serviceWorkers:'block'});
    try {
      for (mode of sequence) {
        reads.length = 0;
        const page = await context.newPage();
        await page.goto(origin);
        assert.deepEqual([...reads].sort(),[reader,paint].sort(), 'opening a page must not warm scanner engines');
        const result = await page.evaluate(async mode => {
          if (mode === 'restricted') Object.defineProperty(window,'localStorage',{get(){throw Error('unavailable')}});
          const c = document.createElement('canvas'), b = document.createElement('canvas');
          c.width = 1024; c.height = 1200;
          const g = c.getContext('2d');
          g.fillStyle = '#fff'; g.fillRect(0,0,c.width,c.height);
          g.fillStyle = '#000'; g.font = 'bold 56px Arial'; g.fillText('GC-340',160,240);
          JsBarcode(b,'49000000000072',{format:'CODE128',displayValue:false,width:4,height:100,margin:0});
          g.drawImage(b,106,770,812,162);
          const file = await new Promise(resolve => c.toBlob(resolve,'image/png'));
          const codeOnly = mode === 'barcode';
          for (let i=0; i<3; i++) window.gcLabelReader.prepare({print:!codeOnly});
          const output = await Promise.race([
            window.gcLabelReader.read(file,{codeOnly,verify:code=>code==='GC-340'?{gc_code:code}:null}),
            new Promise((_,reject)=>setTimeout(()=>reject(Error('Reader startup timed out')),20000)),
          ]);
          return [output.tracking,output.gc || '',Boolean(output.gcVerified)];
        },mode);
        await page.close();
        assert.deepEqual(result,['49000000000072',mode === 'barcode' ? '' : 'GC-340',mode !== 'barcode'],mode);
        assert.equal(attempts(barcode),1,mode);
        assert.equal(attempts(binary),mode === 'retry' ? 2 : 1,mode);
        assert.equal(attempts(startup),['first','retry','old'].includes(mode) ? 1 : 0,mode);
        assert.equal(attempts(lang),mode === 'retry' ? 2 : ['again','barcode'].includes(mode) ? 0 : 1,mode);
        assert.equal(attempts(runtime),mode === 'barcode' ? 0 : 1,mode);
        if (mode === 'barcode') assert.equal(reads.some(x => x.startsWith(tess)),false);
        assert.deepEqual(stalled,[], 'the model and barcode decoder must download in parallel with their respective scripts');
        assert.deepEqual(blocked,[]);
        console.log('✓ Local scanner startup passed',mode);
      }
    } finally { await context.close(); }
  }
} finally {
  await browser.close();
  server.close();
}
