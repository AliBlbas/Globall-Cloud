// Label reader: the pure parts (GC code and tracking parsing, carrier detection)
// and the security wiring of the OCR worker. The camera and OCR themselves run
// only in a browser; tests/harness covers them with a real label photo locally.
import { createRequire } from 'node:module'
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

// Tracking numbers from the barcode.
check('tracking numbers are upper-cased and spaces removed', reader.cleanTracking(' jte 3005 44429585 ') === 'JTE300544429585')
check('too short or invalid tracking numbers are rejected', reader.cleanTracking('ab') === '' && reader.cleanTracking('JT E<script>') === '' && reader.cleanTracking('') === '')
check('the server and the reader accept the same tracking format', read('supabase/functions/cargo-loads/index.ts').includes('[A-Z0-9][A-Z0-9._/-]{3,59}') && read('gc-label-reader-20261211.js').includes('/^[A-Z0-9][A-Z0-9._/-]{3,59}$/'))

// Carrier names.
check('J&T is known from its tracking number', reader.carrierOf('JTE300544429585', '') === 'J&T')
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

// Our own carton stickers carry the GC code inside the barcode.
check('a GC sticker barcode names its customer and carton', same(reader.parseSticker('GC-244-7F3A09C2-C003'), { code: 'GC-244-7F3A09C2-C003', gc: 'GC-244', batch: '7F3A09C2', carton: 3 }))
check('a sticker for a customer without a code has no GC code', reader.parseSticker('GCN-7F3A09C2-C012')?.gc === '')
check('stickers from the warehouse receipts screen are understood too', reader.parseSticker('GC-338-73BD05256FD3-C001')?.gc === 'GC-338')
check('a carrier parcel number is not a sticker', reader.parseSticker('JTE300544596345') === null && reader.parseSticker('GC-0-7F3A09C2-C001') === null)

// Carton stickers are drawn and printed by their own module, in the page.
const stickers = read('gc-cargo-stickers-20261211.js')
const stickerCode = stickers.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
check('the Staff Console loads the sticker module before the cargo screen', staff.includes('/gc-cargo-stickers-20261211.js?v=') && staff.indexOf('gc-cargo-stickers-20261211.js') < staff.indexOf('gc-staff-cargo-loads-20261211.js'))
check('stickers are printed in the page, not in a pop-up, and tidy up after printing', !stickerCode.includes('window.open') && stickerCode.includes('window.print()') && stickerCode.includes("addEventListener('afterprint'") && stickerCode.includes('@page{size:'))
check('sticker text is set as text; the QR code is parsed as SVG, never as HTML', !stickerCode.includes('innerHTML') && !stickerCode.includes('insertAdjacentHTML') && stickerCode.includes("parseFromString(text, 'image/svg+xml')"))
check('stickers carry a CODE128 barcode and a QR code of the carton code', stickerCode.includes("format: 'CODE128'") && stickerCode.includes("window.QRCode.toString(code, { type: 'svg'"))
check('stickers show the time in the receiving warehouse time zone', stickerCode.includes("'Asia/Dubai'") && stickerCode.includes("'Asia/Shanghai'"))
check('stickers are offered for 100x150, 100x100 and A4', ['100x150', '100x100', 'a4'].every((k) => stickerCode.includes(k)))
check('the receive form asks for stickers and sends the choice', cargo.includes('data-stickers') && cargo.includes("fd.append('stickers', '1')") && cargo.includes("post('stickers', { item_id: i.id, count: n })"))
check('a scanned sticker of a carton already received is named in the warning', cargo.includes("p.kind === 'sticker'") && cargo.includes('carton_total'))
check('the Staff Console loads the reader before the cargo screen', staff.indexOf('gc-label-reader-20261211.js') > 0 && staff.indexOf('gc-label-reader-20261211.js') < staff.indexOf('gc-staff-cargo-loads-20261211.js'))
check('the receive form offers the scan button only when the reader is there', cargo.includes("typeof window.gcLabelReader?.scan === 'function'") && cargo.includes('window.gcLabelReader.scan({'))
check('the label photo is attached to the receipt (it reaches the customer)', cargo.includes('photos.add(await shrink(out.photo))'))
check('pages keep the strict CSP: no WebAssembly or eval', pageCsp && !pageCsp.includes('unsafe-eval'))
check('only the OCR worker folder may compile WebAssembly', workerCsp === "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; object-src 'none'; base-uri 'none'" && middleware.includes("export const OCR_WORKER_PATH = '/vendor/tesseract-7.0.0/'") && middleware.includes("if (path.startsWith(OCR_WORKER_PATH))"))
check('_headers detaches the page CSP for the worker folder and sets the same worker policy', headerWorkerBlock.includes('! Content-Security-Policy') && headerWorkerBlock.includes(`Content-Security-Policy: ${workerCsp}`) && headers.indexOf('/vendor/tesseract-7.0.0/*') > headers.indexOf('/vendor/*\n'))
const src = read('gc-label-reader-20261211.js')
check('the reader loads only vendored files from this origin', !/https?:\/\//.test(src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')) && src.includes("const TESS_DIR = '/vendor/tesseract-7.0.0/'") && src.includes('workerBlobURL: false'))
check('the vendored OCR files are listed in vendor/README.md', ['tesseract.min.js', 'worker.min.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-lstm.wasm.js', 'eng.traineddata.gz'].every((f) => read('vendor/README.md').includes(f)))

if (failures.length) {
  console.error(`Label reader: ${failures.length} check(s) failed:\n - ${failures.join('\n - ')}`)
  process.exit(1)
}
console.log(`Label reader: ${passed} checks passed`)
