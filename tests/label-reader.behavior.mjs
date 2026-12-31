// Label reader: the pure parts (GC code and tracking parsing, carrier detection)
// and the security wiring of the OCR worker. The camera and OCR themselves run
// only in a browser; tests/harness covers them with a real label photo locally.
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)
const reader = require(join(ROOT, 'gc-label-reader-20261211.js'))
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8')

let passed = 0
const failures = []
const check = (name, ok) => { if (ok) passed += 1; else failures.push(name) }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const gcOf = (text) => reader.parseLabel(text).gc

// Check the fast recipient-row geometry against a direct scan of the
// same columns. Keep the original rounding and first-best tie breaking.
function directRule(px) {
  const contrast = new Uint8Array(320 * 206);
  for (let i = 6 * 320; i < contrast.length - 6 * 320; i++) {
    const p = 4 * i + 1, gap = 4 * 6 * 320;
    const d = Math.min(px[p - gap], px[p + gap]) - px[p];
    if (d > 25) contrast[i] = Math.min(d, 120);
  }
  let best = { score: 0, row: 103, rise: 0 };
  for (let row = 49; row <= 157; row++) {
    for (let rise = -48; rise <= 48; rise++) {
      let score = 0;
      for (let x = 8; x < 320; x += 8) {
        const p = (row + Math.round(rise * (2 * x / 320 - 1))) * 320 + x;
        score += Math.max(contrast[p - 320], contrast[p], contrast[p + 320]);
      }
      if (score > best.score) best = { score, row, rise };
    }
  }
  return best;
}
{
  const px = new Uint8ClampedArray(320 * 206 * 4);
  for (const [row, rise] of [[49,-48],[157,48],[153,-25],[83,7],[115,0],[57,38],[95,-1]]) {
    px.fill(255);
    for (let x = 0; x < 320; x++) {
      const y = row + Math.round(rise * (2 * x / 320 - 1));
      px[(y * 320 + x) * 4 + 1] = (x * 91) % 150;
      if (x % 5 === 0) px[((y + 1) * 320 + x) * 4 + 1] = 0;
    }
    check('J&T separator retains row, tilt and strength at ' + row + '/' + rise,
      same(reader.recipientRule(px), directRule(px)));
  }
  px.fill(255);
  check('row detection carries no pixels over to a blank label',
    same(reader.recipientRule(px), { score: 0, row: 103, rise: 0 }));
}

// GC codes as OCR returns them from real labels.
check('reads a clean GC code with the name after it', same(gcOf('GC-225 Kwestan'), ['GC-225']))
check('reads 6C as GC (OCR confuses G and 6)', same(gcOf('6C-225 Kwestan'), ['GC-225']))
check('reads SC as GC, as OCR read the real J&T label', same(gcOf('§ [SC-225 Kwestan TET'), ['GC-225']))
check('a word ending in SC is not a code', same(gcOf('DISC-123 MUSC 450'), []))
check('reads a code with a space instead of a dash', same(gcOf('GC 1005'), ['GC-1005']))
check('reads long dashes and lower case', same(gcOf('gc—338 Parez'), ['GC-338']) && same(gcOf('Gc-338'), ['GC-338']))
check('reads a colon after GC', same(gcOf('Tel 0750 GC:77'), ['GC-77']))
check('fixes a letter inside the number (Z→2, O→0)', same(gcOf('GC-2Z5'), ['GC-225']) && same(gcOf('GC-1O05'), ['GC-1005']))
check('keeps every distinct code, in reading order, once', same(gcOf('GC-338\nnoise GC-225 GC-338'), ['GC-338', 'GC-225']))
check('ignores GC inside a longer word', same(gcOf('LOGC-55 BIGC 1234'), []))
check('ignores words that only look like a code', same(gcOf('GC-OIL'), []))
check('ignores codes with a leading zero, a single digit or too many digits', same(gcOf('GC-0012 GC-7 GC-123456'), []))
check('ignores an empty or missing text', same(gcOf(''), []) && same(gcOf(null), []))

// Codes customers wrote loosely into the shop's name field. Clean shapes stay in
// `gc`; the loose ones are offered separately and only taken once verified.
const parsed = (text) => reader.parseLabel(text)
const looseOf = (text) => parsed(text).loose
check('the real GC-370 label: name and code written twice', same(gcOf('Haider GC-370 GC-370'), ['GC-370']) && same(looseOf('Haider GC-370 GC-370'), []))
check('Kurdish/Arabic digits are read as digits', same(gcOf('GC-٣٧٠'), ['GC-370']) && same(gcOf('GC ۳۷۰'), ['GC-370']))
check('any separator, once or twice, between GC and the number', ['GC--370', 'GC #370', 'GC/370', 'gc_370', 'GC - 370', 'GC370GC370', 'GC-370Haider'].every((t) => same(gcOf(t), ['GC-370'])))
check('a code glued to the name is a loose code', same(gcOf('HaiderGC370'), []) && same(looseOf('HaiderGC370'), ['GC-370']) && same(looseOf('HAIDERGC-370'), ['GC-370']))
check('G.C, CG, leading zeros, spaced digits, "No" and number-first are loose codes',
  ['Haider G.C-370', 'G C 370', 'CG-370', 'cg370', 'GC-0370', 'GC 00370', 'GC 3 7 0', 'GC-37 0', 'GC NO. 370', 'Gc no:370', '370 GC', '370-GC'].every((t) => same(looseOf(t), ['GC-370'])))
check('a whole code followed by other numbers is not re-read as a longer code', same(gcOf('GC-370 1/1'), ['GC-370']) && same(looseOf('GC-370 1/1'), []))
check('phones, weights, prices and sort codes on a J&T label give no code at all',
  ['+971-507206201 8602586707811', 'DB01-DB002-004', 'X1 Crossbody Bag 0.37 KG 96.53AED', 'Weight 370 kg', 'DX-AE-JT02CVM26112400117357', 'DISC-123 MUSC 450', 'GC-0012 GC-7'].every((t) => same(gcOf(t), []) && same(looseOf(t), [])))
check('loose codes have 3–4 real digits and never repeat a clean code', same(looseOf('GC 1 2'), []) && same(looseOf('GC 12345'), []) && same(looseOf('GC-370 370 GC'), []))
check("J&T's second barcode (the shop's order number) is recognised", reader.isShopOrder('M26112400117357') && !reader.isShopOrder('JTE300544829104') && !reader.isShopOrder('GC-370-7F3A09C2-C001'))

// Tracking numbers from the barcode.
check('tracking numbers are upper-cased and spaces removed', reader.cleanTracking(' jte 3005 44429585 ') === 'JTE300544429585')
check('too short or invalid tracking numbers are rejected', reader.cleanTracking('ab') === '' && reader.cleanTracking('JT E<script>') === '' && reader.cleanTracking('') === '')
check('the server and the reader accept the same tracking format', read('supabase/functions/cargo-loads/index.ts').includes('[A-Z0-9][A-Z0-9._/-]{3,59}') && read('gc-label-reader-20261211.js').includes('/^[A-Z0-9][A-Z0-9._/-]{3,59}$/'))

// Carrier names.
check('J&T is known from its tracking number', reader.carrierOf('JTE300544429585', '') === 'J&T')
check('Aramex AAE labels are known from their tracking number', reader.carrierOf('AAE2033501905', '') === 'ARAMEX')
check('iMile numeric labels are known from their tracking number', reader.carrierOf('49935514065950', '') === 'IMILE')
check('a carrier is found in the label text when the number does not say', reader.carrierOf('', 'Shipped by ARAMEX Express') === 'ARAMEX' && reader.parseLabel('J&T EXPRESS UAE').carrier === 'J&T')
check('an unknown carrier is left empty', reader.carrierOf('XY12345678', 'random text') === '')

// Wiring and security.
const staff = read('staff-os-v5.html')
const cargo = read('gc-staff-cargo-loads-20261211.js')
const middleware = read('functions/_middleware.js')
const headers = read('_headers')
const pageCsp = middleware.match(/export const CONTENT_SECURITY_POLICY = "([^"]+)"/)?.[1] || ''
const workerCsp = middleware.match(/export const OCR_WORKER_CSP = "([^"]+)"/)?.[1] || ''
const headerWorkerBlock = headers.split('/vendor/tesseract-7.0.0/*\n')[1]?.split('\n\n')[0] || ''
// The number printed under a torn barcode, as OCR returns it from real J&T labels.
const tr = (text) => reader.trackingFromText(text)
check('printed J&T number split by OCR is joined', tr('JTE30054459 6345') === 'JTE300544596345')
check('printed J&T number with O for 0 is fixed', tr('JTE3OO544596345') === 'JTE300544596345')
check('a weight on the next line is not joined to the number', tr('JTE300544596345\n2.08 KG') === 'JTE300544596345' && tr('JTE30054459 6345 2.08') === 'JTE300544596345')
check('a price next to the number is not joined', tr('xx JTE300544596345 142 AED') === 'JTE300544596345')
check('phone numbers and the J&T logo are not parcel numbers', tr('+971-507206201 8602586707811') === '' && tr('J&T EXPRESS JTEXPRESS 1/1') === '')
check('a UPS number keeps its letters', tr('1Z999AA10123456784') === '1Z999AA10123456784')
check('a J read as | or ] is still a J&T number (the real GC-370 label)', tr('Pale |TE300544829104 Sade') === 'JTE300544829104' && tr(']TE30054482 9104') === 'JTE300544829104')
check('words ending in JT or |T are not parcel numbers', tr('ADJT300544829104') === '' && tr('|T 12') === '')

// Our own carton stickers carry the GC code inside the barcode.
check('a GC sticker barcode names its customer and carton', same(reader.parseSticker('GC-244-7F3A09C2-C003'), { code: 'GC-244-7F3A09C2-C003', gc: 'GC-244', batch: '7F3A09C2', carton: 3 }))
check('a short delivery batch identifies the customer and the numbered carton',
  same(reader.parseSticker('gc-907-b02-c014'), {code:'GC-907-B02-C014',gc:'GC-907',batch:'B02',carton:14}))
check('the two Erbil label formats carry a customer in the barcode payload',
  ['GC-907-B02-C014','GC-907-B29DAC45590-C001'].every(code=>reader.payload(code).gc==='GC-907'&&reader.payload(code).sticker))
check('do not parse partial or unnumbered delivery labels',
  ['GC-907-B2-C001','GC-907-B72-C000','GC-907-BXX-C001','GCN-B02-C003'].every(code=>!reader.parseSticker(code)))
check('a sticker for a customer without a code has no GC code', reader.parseSticker('GCN-7F3A09C2-C012')?.gc === '')
check('stickers from the warehouse receipts screen are understood too', reader.parseSticker('GC-338-73BD05256FD3-C001')?.gc === 'GC-338')
check('a carrier parcel number is not a sticker', reader.parseSticker('JTE300544596345') === null && reader.parseSticker('GC-0-7F3A09C2-C001') === null)

// Carton stickers are drawn and printed by their own module, in the page.
const stickers = read('gc-cargo-stickers-20261211.js')
const stickerCode = stickers.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
check('the Staff Console loads the sticker module before the cargo screen', staff.includes('/gc-cargo-stickers-20261211.js?v=') && staff.indexOf('gc-cargo-stickers-20261211.js') < staff.indexOf('gc-staff-cargo-loads-20261211.js'))
check('stickers are printed in the page, not in a pop-up, and leave it at the next touch', !stickerCode.includes('window.open') && stickerCode.includes('window.print()') && stickerCode.includes("window.addEventListener('pointerdown', done, true)") && stickerCode.includes('@page{size:'))
check('sticker text is set as text; the QR code is parsed as SVG, never as HTML', !stickerCode.includes('innerHTML') && !stickerCode.includes('insertAdjacentHTML') && stickerCode.includes("parseFromString(text, 'image/svg+xml')"))
check('stickers carry a CODE128 barcode and a QR code of the carton code', stickerCode.includes("format: 'CODE128'") && stickerCode.includes("window.QRCode.toString(code, { type: 'svg'"))
check('stickers show the time in the receiving warehouse time zone', stickerCode.includes("'Asia/Dubai'") && stickerCode.includes("'Asia/Shanghai'"))
check('stickers are offered for 100x150, 100x100 and A4', ['100x150', '100x100', 'a4'].every((k) => stickerCode.includes(k)))
check('the receive form asks for stickers and sends the choice', cargo.includes('data-stickers') && cargo.includes("fd.append('stickers', '1')") && cargo.includes("post('stickers', { item_id: i.id, count: n })"))
check('a scanned sticker of a carton already received is named in the warning', cargo.includes("p.kind === 'sticker'") && cargo.includes('carton_total'))
check('the Staff Console loads the reader before the cargo screen', staff.indexOf('gc-label-reader-20261211.js') > 0 && staff.indexOf('gc-label-reader-20261211.js') < staff.indexOf('gc-staff-cargo-loads-20261211.js'))
check('the receive form offers the scan button only when the reader is there', cargo.includes("typeof window.gcLabelReader?.scan === 'function'") && cargo.includes('window.gcLabelReader.scan({'))
check('the label photo is attached to the receipt (it reaches the customer)', cargo.includes('out.photo && !conflict ? shrink(out.photo) : null')
  && cargo.includes('const [file] = await Promise.all([photo, checking, resolving,')
  && cargo.includes('if (file && (!selected || selectedOwner() === selected))') && cargo.includes('photos.add(file)') && cargo.includes('labelOwners.get(file) === selectedOwner()'))
const lrSrc = read('gc-label-reader-20261211.js')
check('the reader reads the recipient block as sparse text first (fastest pass that found every real label)', /const OCR_PASSES = \[\s*\{ crop: \[0, 0, 1, 0\.45\], psm: '11' \}/.test(lrSrc))
check('a loose code counts at once only with the name on the label, else only when no clean code was read', lrSrc.includes("return l && (l.nameMatch || (final && !strict.length)) ? l : null") && lrSrc.includes("best(loose, 'ocr-loose')"))
check('an upside-down label is turned and read again when nothing was found', lrSrc.includes('await pass(TURN_PASS, (rotate + 2) % 4') && lrSrc.includes('function cropOnPhoto('))
check("the parcel barcode wins over the shop's order barcode, which is taken last", lrSrc.includes('if (ORDER_NO.test(text)) { if (!orderNo)') && lrSrc.includes("else if (barcode.orderNo) { tracking = barcode.tracking"))
check('the receive form uses the customer the scan found, without a second lookup', cargo.includes('if (out.gcVerified && out.customer) { ++lookupSeq; clearTimeout(timer); showCustomer(out.customer, note); }'))
check('the receive form flags a loosely written code and a matching name', cargo.includes("out.gcMethod === 'ocr-loose'") && cargo.includes('gl-loose') && cargo.includes('out.nameMatch'))
check('after saving, one tap scans the next label', cargo.includes('data-next-scan') && cargo.includes("nextItem(); m.querySelector('[data-scan]')?.click();"))
check('pages keep the strict CSP: no WebAssembly or eval', pageCsp && !pageCsp.includes('unsafe-eval'))
check('only OCR assets and the barcode worker entry point may compile WebAssembly', workerCsp === "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; object-src 'none'; base-uri 'none'" && middleware.includes("export const OCR_WORKER_PATH = '/vendor/tesseract-7.0.0/'") && middleware.includes("if (path.startsWith(OCR_WORKER_PATH) || path === BARCODE_WORKER_PATH)") && middleware.includes("export const BARCODE_WORKER_PATH = '/gc-barcode-worker-20261218.js'"))
check('_headers detaches the page CSP for the worker folder and sets the same worker policy', headerWorkerBlock.includes('! Content-Security-Policy') && headerWorkerBlock.includes(`Content-Security-Policy: ${workerCsp}`) && headers.indexOf('/vendor/tesseract-7.0.0/*') > headers.indexOf('/vendor/*\n'))
const src = read('gc-label-reader-20261211.js')
check('the reader loads only vendored files from this origin', !/https?:\/\//.test(src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')) && src.includes("const TESS_DIR = '/vendor/tesseract-7.0.0/'") && src.includes('workerBlobURL: false'))
check('the vendored OCR files are listed in vendor/README.md', ['tesseract.min.js', 'worker.min.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-lstm.wasm.js', 'eng.traineddata.gz'].every((f) => read('vendor/README.md').includes(f)))

const barcodeHeaders = headers.split('/gc-barcode-worker-20261218.js\n')[1]?.split('\n\n')[0] || ''
const scanWorker = read('gc-barcode-worker-20261218.js')
const printPath = 'vendor/tesseract-7.0.0/gc-ocr-worker-20261220.js'
const printWorker = read(printPath)
check('the OCR entry point runs in the existing worker-only directory and has a fingerprinted local URL',
  headerWorkerBlock.includes(`Content-Security-Policy: ${workerCsp}`) &&
  src.includes(`open('/${printPath}?v=`) && src.includes("open(TESS_DIR + 'worker.min.js')"))
check('the print helper loads only the pinned model and local Tesseract worker',
  printWorker.includes("const base = '/vendor/tesseract-7.0.0/'") && printWorker.includes("model = new URL(base + 'eng.traineddata.gz'") &&
  printWorker.includes("importScripts(base + 'worker.min.js')") && !/https?:\/\//.test(printWorker))
check('worker receives its own CSP without giving WASM compilation to pages', barcodeHeaders.includes('! Content-Security-Policy') && barcodeHeaders.includes(workerCsp))
check('worker uses only local files and requests every readable format', scanWorker.includes("const base = '/vendor/zxing-wasm-3.1.9/'")
  && scanWorker.includes("locateFile: () => base + 'zxing_reader.wasm'") && scanWorker.includes('formats: []') && !/https?:\/\//.test(scanWorker))
for (const [file, digest] of [
  ['zxing_reader.wasm', '98354cd653ca45dd875673c34ab4b0e995672f3eda758d6ab79a1ed8b77811f1'],
  ['reader.js', '456a27a109cfc6019695f19de634e8aac9e92b0b984757036de467a3c4f31057'],
]) check('pinned local barcode reader ' + file, createHash('sha256').update(readFileSync(join(ROOT,'vendor/zxing-wasm-3.1.9', file))).digest('hex') === digest)
const reason = info => reader.customerCheck('GC-340', info).reason
check('an exact GC matches after Eastern numeral and dash normalization', !reason({gc:'gc–٣٤٠'}) && !reason({gc:'GC ۳۴۰'}))
check('a different customer, missing print and conflicting evidence all require review',
  reason({gc:'GC-240'}) === 'other' && reason({}) === 'missing' && reason({gc:'GC-340',gcCodes:['GC-240']}) === 'multiple')
check('a fuzzy match cannot approve intake automatically', reason({gc:'GC-340',gcCertain:false}) === 'uncertain'
  && reason({gc:'GC-340',gcMethod:'ocr-loose'}) === 'uncertain' && !reader.gcEvidence('GC-34O Summer').certain)
check('no prefix matching or leading digit confusion', reason({gc:'GC-3401'}) === 'other' && reason({gc:'GC-34'}) === 'other')
check('a lowercase recipient code stays separate from an adjacent order suffix across reads',
  same(reader.gcEvidence('gc-340 TEST-712\ngc-340 TEST-712'), { codes: ['GC-340'], certain: true })
  && !reader.gcEvidence('9c-340 TEST-712').certain && !reader.gcEvidence('6c-340 TEST-712').certain)
// Build the word boxes Tesseract supplies alongside the plain text. A
// confidence value on the rest of the address cannot stand in for the GC.
function observePrint(tokens, { scores = [], width = 500, height = 100, gap = 4, split = false, bytes } = {}, state = reader.printEvidence()) {
  let x = 16
  const words = tokens.map((text, i) => {
    const x0 = x, x1 = x0 + 10 * text.length
    x = x1 + gap
    return { text, confidence: scores[i] ?? 90, bbox: { x0, x1, y0: 12, y1: 32 } }
  })
  const lines = split ? words.map(w => ({ words: [w] })) : [{ words }]
  const text = tokens.join(' ')
  state.observe({ text, blocks: [{ paragraphs: [{ lines }] }] }, { width, height, bytes }, reader.gcEvidence(text))
  return state
}
const clears244 = (tokens, opts) => observePrint(tokens, opts).clear.has('GC-244')
check('complete literal recipient codes with adjacent punctuation pass once', [
  ['GC-244,'], ['[GC-244]'], ['gc‑٢٤٤'], ['GC−۲۴۴'], ['GC', '-', '244'], ['GC-', '244'], ['GC', '244'], ['\u200fGC-244،', 'TEST'],
].every(t => clears244(t)))
check('partial, fuzzy and conflicting prints cannot confirm GC-244', [
  ['GC-2441'], ['GC-244', '1'], ['GC-24', '4'], ['GC-24A'], ['6C-244'], ['GC-244', 'GC-245'], ['GC-2441', 'GC-244'],
].every(t => !clears244(t)))
check('the full code must be on one line, in one column, inside the crop',
  !clears244(['GC', '244'], { split: true }) && !clears244(['GC', '244'], { gap: 120 })
  && !clears244(['GC-244'], { width: 77 }) && !clears244(['GC-244'], { height: 33 }))
check('clear customer name or adjacent text alone cannot confirm the print',
  !clears244(['GC-', '244', 'TEST'], { scores: [90, 37, 99] }) && !clears244(['GC', '244'], { scores: [21, 99] }))
// At an angle, OCR can omit the final 0 of GC-340 while assigning high
// confidence to GC-34. The retained grayscale image still shows a stroke.
{
  const pgm = new Uint8Array(15 + 500 * 100).fill(255)
  const mark = (dx, n) => {
    for (let y = 13; y < 13 + n; y++) {
      const x = 15 + y * 500 + 16 + 'GC-34'.length * 10 + dx
      pgm.fill(20, x, x + 2)
    }
  }
  mark(2, 2)
  mark(13, 15)
  check('a speck or a separated word does not prevent a complete two-digit code',
    observePrint(['GC-34'], { bytes: pgm }).clear.has('GC-34'))
  mark(2, 15)
  const clipped = observePrint(['GC-34'], { bytes: pgm, scores: [93] })
  check('ink beside a clipped code prevents confident or repeated prefix confirmation',
    !clipped.clear.size && !clipped.seen.size)
}
const medium = observePrint(['GC-244'], { scores: [55] })
observePrint(['GC-244'], { scores: [55] }, medium)
check('the same crop repeated is not independent confirmation', !medium.clear.size)
observePrint(['GC-244'], { scores: [59], width: 720 }, medium)
check('two complete consistent reads from separate crops confirm GC-244', medium.clear.has('GC-244'))
const faint = observePrint(['GC-244'], { scores: [39] })
observePrint(['GC-244'], { scores: [39], width: 720 }, faint)
check('two very weak readings still require review', !faint.clear.size)
check('a printed 50-series number requires its shipping caption',
  tr('Invoice Number: 50000000000001') === '50000000000001'
  && tr('Order Number 50000000000001') === '' && tr('Tel 50000000000001') === '')
check('iMile accepts labelled invoice text only', tr('Invoice Number: 49000000000027') === '49000000000027'
  && tr('Tel 49000000000027') === '' && tr('RefNo C26000000000000') === '')
const waybill = { rawValue:'49000000000027', format:'Code128' }
const order = { rawValue:'C26000000000000', format:'QRCode' }
const jt = { rawValue: 'JTE300000000154', format: 'Code128', orientation: -90 }
const sortTag = { rawValue: '177000000000828', format: 'QRCode' }
const clientOrder = { rawValue: 'M26000000000123', format: 'Code128' }
const routeTag = { rawValue: 'DX-AE-JT02CVM26000000000123', format: 'Code128' }
check('sideways J&T waybill wins over sorting QR, route tag and shop barcode regardless of scan order',
  [[sortTag, routeTag, clientOrder, jt], [jt, clientOrder, sortTag], [clientOrder, jt, routeTag, sortTag]].every(symbols => {
    const picked = reader.selectBarcode(symbols, true)
    return !picked.multiple && picked.code === jt.rawValue && picked.rotate === 1 && reader.carrierOf(picked.code) === 'J&T'
  }))
check('repeated GC on a J&T recipient line is one customer and the route cannot supply the tracking',
  same(reader.gcEvidence('TEST GC-370 GC-370'), {codes:['GC-370'],certain:true})
  && !tr(routeTag.rawValue + '\nClient Order No. ' + clientOrder.rawValue)
  && tr(routeTag.rawValue + '\n' + jt.rawValue + '\nClient Order No. ' + clientOrder.rawValue) === jt.rawValue)
const numericLabel = { rawValue: '50000000000001', format: 'Code128' }
const numericRead = reader.selectBarcode([order, numericLabel], true)
check('50-series Code 128 waybills are distinct from retail codes, order QR and the GC',
  numericRead.numericWaybill && numericRead.code === numericLabel.rawValue && reason(numericRead) === 'missing'
  && !reader.carrierOf(numericRead.code) && reader.selectBarcode([numericLabel, waybill], true).multiple)
check('plain digits, GS1, GTIN-14, incompatible formats and plain shop QR do not establish a 50-series waybill',
  [{format:''},{format:'ITF14'},{format:'QRCode'},{gs1:true},{rawValue:'50000000000005'},
    {rawValue:'5000000000000'},{rawValue:'500000000000011'},{rawValue:'AWB:50000000000001 GC-340'}]
    .every(patch => !reader.selectBarcode([{...numericLabel,...patch}],true).numericWaybill))
const selection = reader.selectBarcode([order, waybill, { ...waybill, format:'ITF' }, {rawValue:'GC-240',format:'QRCode'}], true)
check('the two identical iMile waybills win once over an order QR, with GC separate', selection.code === waybill.rawValue && !selection.multiple
  && selection.other.length === 1 && selection.other[0].code === order.rawValue && reason(selection) === 'other')
check('two distinct waybills prevent intake', reader.selectBarcode([waybill,{ ...waybill, rawValue:'JTE900000000000' }],true).multiple)
{
  const a = 'JTE300590000101', b = 'JTE300590000102', c = '50079349810121'
  check('internal customer, sticker and shelf codes stay separate from carrier codes',
    ['GC-340','GC340','GC_340','GCBIN01','GCN-ABCDEF12-C003'].every(reader.internalCode)
      && [a,c,'GCTA577200668'].every(t=>!reader.internalCode(t)))
  const select = rawValue => reader.selectBarcode([{rawValue, format:'QRCode'}],true)
  for (const [source, raw] of [
    ['consecutive scanner labels',a+b], ['two printed lines',a+'\n'+b],
    ['J&T then numeric',a+c], ['numeric then J&T',c+a], ['two numeric labels',waybill.rawValue+c],
    ['two labelled fields','AWB:'+a+'|tracking:'+b+'|GC-340'],
    ['JSON fields',JSON.stringify({tracking:a,awb:b,gc:340})],
    ['QR repeated parameter','https://example.invalid/?tracking='+a+'&tracking='+b],
    ['transport envelope','[)>\x1e06\x1d'+a+'\x1d'+b+'\x1e\x04'],
  ]) {
    const parsed = reader.payload(raw)
    check(source+' must not select a single number', parsed.multiple && !parsed.code && select(raw).multiple)
  }
  const repeat = select('AWB:'+a+'|tracking:'+a.toLowerCase()+'|GC-340')
  check('duplicate fields with the same number yield one label',repeat.code===a&&!repeat.multiple&&repeat.gcCodes[0]==='GC-340')
  check('a concurrent readable barcode cannot override two conflicting fields',
    reader.selectBarcode([waybill,{rawValue:'AWB:'+a+'|tracking:'+b,format:'QRCode'}],true).multiple)
  check('Arabic letter mark pasted from a chat is harmless',reader.cleanTracking('\u061C'+c)===c)
  check('ordinary longer single codes survive', !reader.payload('00345678001123998877').multiple && !reader.payload('XY/'+a+'/20').multiple)
}
check('product codes are recognized in the decoder-specific spelling', ['EAN13','ean_8','UPC_A','UPCE','DataBarStk'].every(reader.retailFormat))
check('a customer-only QR is not a tracking', !reader.payload('GC-340').code && !reader.selectBarcode([{rawValue:'GC-340'}],true).code)
check('structured shipping QR handles GC separately', reader.payload('{"gc_code":"GC-240","tracking_number":"49000000000027"}').code === waybill.rawValue
  && reader.payload('AWB:49000000000027|GC-240').gc === 'GC-240'
  && reader.payload('https://example.invalid/?tracking=49000000000027&gc=340').gc === 'GC-340')
check('two customer fields in one QR cannot be silently reduced to the matching one',
  reason(reader.payload('AWB:49000000000027|GC-340|GC-240')) === 'multiple'
  && reason(reader.payload('https://example.invalid/?tracking=49000000000027&gc=240&gc=340')) === 'multiple'
  && reason(reader.selectBarcode([{ rawValue:'{"gc_code":"GC-240","gc":340,"tracking_number":"49000000000027"}' }], true)) === 'multiple')
check('a GS1 SSCC uses a valid check digit and a plain number keeps its 00 prefix',
  reader.payload('00000000000000000017', true).sscc === true
  && reader.payload('00000000000000000018', true).sscc === false
  && reader.payload('(00)000000000000000017').code === '000000000000000017'
  && reader.payload('00000000000000000017').code === '00000000000000000017')
check('Codabar guards are stripped only in Codabar format',
  reader.selectBarcode([{ rawValue:'A0123456789B', format:'Codabar' }]).code === '0123456789'
  && reader.selectBarcode([{ rawValue:'A0123456789B', format:'Code128' }]).code === 'A0123456789B')
check('unrelated links, raw script and bogus tracking fields cannot become shipments',
  !reader.payload('https://example.invalid/49000000000027').code && !reader.payload('javascript:alert(0)').code && !reader.payload('{"tracking":"<img>"}').code)
check('Arabic tracking digits and direction marks match the server', reader.cleanTracking('\u2066٤۹۰۰۰۰۰۰۰۰۰۰۲۷\u2069') === waybill.rawValue)

if (failures.length) {
  console.error(`Label reader: ${failures.length} check(s) failed:\n - ${failures.join('\n - ')}`)
  process.exit(1)
}
console.log(`Label reader: ${passed} checks passed`)
