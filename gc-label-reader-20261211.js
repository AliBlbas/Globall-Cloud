/* Globall Cloud — courier label reader (Staff Console · کارگۆ).
 *
 * One photo of a parcel label gives the receiving form three things:
 *   1. the carrier tracking number, read from the barcode (ZXing),
 *   2. the customer's GC code printed on the label, read with OCR (Tesseract),
 *   3. the photo itself, which is uploaded with the receipt and reaches the customer.
 *
 * Everything runs in the browser: the photo is not sent anywhere to be read.
 * Both libraries are vendored under /vendor and loaded only when a label is
 * scanned. The OCR worker compiles WebAssembly, so its own files are served
 * with a worker-only CSP that allows 'wasm-unsafe-eval' (see _headers and
 * functions/_middleware.js); the page CSP stays unchanged.
 *
 * API: window.gcLabelReader
 *   scan({ verify, codeOnly }) → opens the camera / photo picker. Must be called straight
 *                       from a click. Resolves to null if cancelled, else
 *                       { tracking, trackingMethod, carrier, gc, gcMethod, gcVerified, nameMatch, customer, photo }.
 *                       verify(code) → customer|null is asked which GC codes exist.
 *                       gcMethod 'ocr-loose': the customer wrote the code loosely (HaiderGC370,
 *                       GC-0370, CG-370…); nameMatch: their name is on the label too.
 *   read(file, { verify }) → the same, for a photo already in hand.
 *   live({ onCode, onClose, title, hint }) → keeps the camera open and calls onCode(code, { format })
 *                       once for every new carton code it sees (format: "code_128", "qr_code"…);
 *                       onCode returning false turns the code down without a flash. Resolves to
 *                       { setStatus(html, tone), setCount(text), forget(code), stop() };
 *                       rejects with camera_denied / camera_busy / camera_unavailable.
 *   parseLabel(text)  → { gc: [...clean codes], loose: [...loosely written codes], carrier }   (pure, unit-tested)
 *   cleanTracking(v)  → normalised tracking number or ''   (pure, unit-tested)
 */
(function (root) {
  'use strict';

  const ZXING_SRC = '/vendor/zxing-browser-0.2.1.min.js';
  const TESS_DIR = '/vendor/tesseract-7.0.0/';
  const MAX_SIDE = 2000;          // px; enough for barcodes and print, light on phone memory
  const WORKER_IDLE_MS = 4 * 60 * 1000;
  const WORKER_START_MS = 60 * 1000;   // first use downloads ~7 MB; slow mobile data needs time
  const RECOGNIZE_MS = 30 * 1000;

  // ---------- pure parsing (no DOM) ----------
  const TRACKING = /^[A-Z0-9][A-Z0-9._/-]{3,59}$/;
  function cleanTracking(v) {
    const t = String(v == null ? '' : v).normalize('NFKC').toUpperCase().replace(/\s+/g, '');
    return TRACKING.test(t) ? t : '';
  }

  // Carriers seen on parcels received in Dubai, China and the USA.
  const CARRIERS = [
    [/^JT[A-Z]?\d{9,}/, /\bJ\s*&\s*T\b|\bJT\s*EXPRESS\b/, 'J&T'],
    [/^(?:(?:AAE|AE|SA)\d{10,12}|(?:AE|SA)?\d{10,12})$/, /\bARAMEX\b/, 'ARAMEX'],
    [/^SMS?A?\d{8,}/, /\bSMSA\b/, 'SMSA'],
    [/^(?:JD|JJD)\d{10,}/, /\bDHL\b/, 'DHL'],
    [/^1Z[0-9A-Z]{16}$/, /\bUPS\b/, 'UPS'],
    [null, /\bFED\s*EX\b/, 'FEDEX'],
    [/^(?:(?:IM|IMILE)\d{8,}|49\d{11,14})$/, /\bI\s*MILE\b/, 'IMILE'],
    [/^(?:SF)\d{10,}/, /\bSF\s*EXPRESS\b/, 'SF EXPRESS'],
    [/^(?:YT)\d{10,}/, /\bYUNEXPRESS\b|\bYUN\s*EXPRESS\b/, 'YUNEXPRESS'],
    [null, /\bEMIRATES\s*POST\b/, 'EMIRATES POST'],
    [null, /\bNOON\b/, 'NOON'],
    [null, /\bAMAZON\b/, 'AMAZON'],
    [null, /\bSHEIN\b/, 'SHEIN'],
  ];
  function carrierOf(tracking, text) {
    const t = cleanTracking(tracking), up = String(text || '').toUpperCase();
    for (const [byNumber, , name] of CARRIERS) if (byNumber && t && byNumber.test(t)) return name;
    for (const [, byText, name] of CARRIERS) if (byText.test(up)) return name;
    return '';
  }

  // Arabic-Indic and Persian digits (٣٧٠, ۳۷۰), as typed on Kurdish and Arabic phones.
  const EASTERN_DIGITS = /[\u0660-\u0669\u06F0-\u06F9]/g;
  const westernDigits = (s) => String(s == null ? '' : s).replace(EASTERN_DIGITS, (c) => String(c.charCodeAt(0) & 0xF));

  // OCR misreads we accept around a GC code: G→6 or S (a real J&T label read as
  // "[SC-225"), C→( or €; up to two separators of any kind (GC--370, GC #370);
  // O/I/l/S/Z/B inside the number when the rest of it is digits.
  const DIGIT_FIX = { O: '0', D: '0', Q: '0', I: '1', L: '1', '|': '1', '!': '1', S: '5', Z: '2', B: '8', G: '6', T: '7' };
  const GC_RE = /(^|[^A-Z0-9])([G6S][C(€])\s{0,2}(?:[-–—_.:~=#/\\+*]\s{0,2}){0,2}([0-9OIlLSZBDQ|!]{1,6})(?![0-9])/gi;
  // Customers type their own code into the shop's name field, and some write it
  // loosely. These shapes are only offered after the clean ones, and only a code
  // that exists (verify) is taken: HaiderGC370 · G.C-370 · CG-370 · GC-0370 ·
  // GC 3 7 0 · GC NO. 370 · 370 GC. Real digits only, 3–4 of them, like every
  // code in the directory (GC-101 … GC-6263).
  const SEP = '(?:[-–—_.:~=#/\\\\+*]\\s{0,2}){0,2}';
  const LOOSE_RE = [
    new RegExp('[A-Z]GC\\s{0,2}' + SEP + '(\\d{3,4})(?!\\d)', 'gi'),                              // glued to the name
    new RegExp('(?:^|[^A-Z0-9])G\\s{0,2}[-–—_.:~=#/\\\\+* ]\\s{0,2}C\\s{0,2}' + SEP + '(\\d{3,4})(?!\\d)', 'gi'), // G.C-370
    new RegExp('(?:^|[^A-Z0-9])CG\\s{0,2}' + SEP + '(\\d{3,4})(?!\\d)', 'gi'),                    // letters swapped
    new RegExp('(?:^|[^A-Z0-9])[G6S][C(€]\\s{0,2}' + SEP + '0+(\\d{3,4})(?!\\d)', 'gi'),          // leading zeros
    // Digits spaced out (GC 3 7 0, GC-37 0); a whole code followed by other
    // numbers (GC-370 1/1) is not one of these.
    new RegExp('(?:^|[^A-Z0-9])GC\\s{0,2}' + SEP + '(\\d{1,2}[ .]\\d(?:[ .]?\\d){0,2})(?!\\d)', 'gi'),
    new RegExp('(?:^|[^A-Z0-9])GC\\s{0,2}N[O0]\\.?\\s{0,2}' + SEP + '(\\d{3,4})(?!\\d)', 'gi'),    // GC NO. 370
    new RegExp('(?:^|[^A-Z0-9])(\\d{3,4})\\s{0,2}' + SEP + 'GC(?![A-Z])', 'gi'),                  // number first
  ];
  function parseLabel(text) {
    const src = westernDigits(String(text || '').normalize('NFKC'));
    const seen = new Set(), gc = [], loose = [];
    let m;
    GC_RE.lastIndex = 0;
    while ((m = GC_RE.exec(src))) {
      const raw = m[3].toUpperCase();
      const realDigits = (raw.match(/\d/g) || []).length;
      if (!realDigits || realDigits < raw.length - 1) continue;        // "GC-OIL" is a word, not a code
      const digits = raw.replace(/[^0-9]/g, (c) => DIGIT_FIX[c] || '');
      // Customer codes are GC-101 … GC-6263 today: 2–5 digits, never a leading zero.
      if (!/^[1-9]\d{1,4}$/.test(digits)) continue;
      const code = 'GC-' + digits;
      if (!seen.has(code)) { seen.add(code); gc.push(code); }
    }
    for (const re of LOOSE_RE) {
      re.lastIndex = 0;
      while ((m = re.exec(src))) {
        const digits = m[1].replace(/\D/g, '');
        if (!/^[1-9]\d{2,3}$/.test(digits)) continue;
        const code = 'GC-' + digits;
        if (!seen.has(code)) { seen.add(code); loose.push(code); }
      }
    }
    return { gc, loose, carrier: carrierOf('', src) };
  }

  // Our own carton sticker: GC-244-7F3A09C2-C001 (or GCN-… for a customer
  // without a code). The barcode itself carries the GC code, so no OCR is needed.
  const STICKER_RE = /^(GC-([1-9]\d{1,5})|GCN)-([0-9A-F]{8,12})-C(\d{3})$/;
  function parseSticker(code) {
    const m = STICKER_RE.exec(cleanTracking(code));
    if (!m) return null;
    return { code: m[0], gc: m[2] ? 'GC-' + m[2] : '', batch: m[3], carton: Number(m[4]) };
  }

  // When the barcode is torn or smudged, the number printed under it is read
  // instead. Only numbers with a carrier prefix are taken: a bare run of digits
  // on a label is as likely a phone number as a parcel.
  const PRINTED_TRACKING = [
    /\b1Z[0-9A-Z]{16}\b/,                      // UPS
    /\bSF\s?\d{10,15}\b/,                      // SF Express
    /\bYT\s?\d{10,18}\b/,                      // YunExpress
    /\bJJ?D\s?\d{10,20}\b/,                    // DHL eCommerce
    /\bSMSA?\s?\d{8,14}\b/,                    // SMSA
  ];
  // The shop's order number in J&T's second barcode ("Client Order No.", M26112400117357).
  const ORDER_NO = /^M\d{12,16}$/;
  const isShopOrder = (v) => ORDER_NO.test(cleanTracking(v));
  const fixDigits = (s) => s.replace(/[^0-9]/g, (c) => DIGIT_FIX[c] || '');
  function trackingFromText(text) {
    const up = String(text || '').normalize('NFKC').toUpperCase();
    // J&T (JTE300544596345): OCR often splits the digits once ("JTE30054459 6345").
    // The second part is joined only while the whole stays a J&T length, so a
    // weight or price printed next to it is never swallowed.
    // OCR also reads the J as | or ] ("|TE300544829104" on a real label).
    const jt = /(?:^|[^0-9A-Z])[J|\]]T([A-Z]?) ?([0-9OISZB]{3,13})(?: ([0-9OISZB]{1,10}))?(?![0-9A-Z.,])/.exec(up);
    if (jt) {
      let digits = fixDigits(jt[2]);
      if (jt[3] && digits.length + jt[3].length <= 13) digits += fixDigits(jt[3]);
      if (digits.length >= 10 && digits.length <= 13) return 'JT' + jt[1] + digits;
    }
    for (const re of PRINTED_TRACKING) {
      const m = re.exec(up);
      if (!m) continue;
      const t = cleanTracking(m[0].replace(/\s+/g, ''));
      if (t && t.length >= 10) return t;
    }
    return '';
  }

  const api = { parseLabel, cleanTracking, carrierOf, parseSticker, trackingFromText, isShopOrder };

  // Node (unit tests) stops here: everything below needs a browser.
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }
  if (!root || !root.document) return;
  const doc = root.document;

  // ---------- lazy library loading ----------
  const loading = {};
  function loadScript(src, globalName) {
    if (root[globalName]) return Promise.resolve(root[globalName]);
    if (loading[src]) return loading[src];
    loading[src] = new Promise((resolve, reject) => {
      const s = doc.createElement('script');
      s.src = src; s.async = true; s.dataset.gcLabelReader = '1';
      s.onload = () => (root[globalName] ? resolve(root[globalName]) : reject(new Error('label_reader_unavailable')));
      s.onerror = () => { delete loading[src]; s.remove(); reject(new Error('label_reader_unavailable')); };
      doc.head.appendChild(s);
    });
    return loading[src];
  }
  const loadZXing = () => loadScript(ZXING_SRC, 'ZXingBrowser');
  const loadTesseract = () => loadScript(TESS_DIR + 'tesseract.min.js', 'Tesseract');

  // The SIMD build is ~2x faster; very old phones get the plain build.
  function simdSupported() {
    try {
      return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
    } catch { return false; }
  }

  // Tesseract never settles when its worker dies (blocked WebAssembly, out of
  // memory), so every step has a deadline and a dead worker is thrown away.
  function deadline(promise, ms, code) {
    let timer = 0;
    return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(code)), ms); })])
      .finally(() => clearTimeout(timer));
  }
  let workerPromise = null, idleTimer = 0;
  function dropWorker() {
    const p = workerPromise; workerPromise = null;
    if (p) p.then((w) => w.terminate()).catch(() => {});
  }
  function getWorker() {
    clearTimeout(idleTimer);
    if (!workerPromise) {
      const starting = loadTesseract().then((T) => T.createWorker('eng', 1, {
        workerPath: TESS_DIR + 'worker.min.js',
        corePath: TESS_DIR + (simdSupported() ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js'),
        langPath: TESS_DIR.replace(/\/$/, ''),
        workerBlobURL: false,
        gzip: true,
        errorHandler: () => {},
      }));
      workerPromise = starting;
      deadline(starting, WORKER_START_MS, 'ocr_timeout').catch(() => { if (workerPromise === starting) dropWorker(); });
    }
    return deadline(workerPromise, WORKER_START_MS, 'ocr_timeout');
  }
  function releaseWorkerLater() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(dropWorker, WORKER_IDLE_MS);
  }

  // ---------- image helpers ----------
  async function bitmapOf(file) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch {
      const url = URL.createObjectURL(file);
      try {
        const img = new Image();
        img.decoding = 'async'; img.src = url;
        await img.decode();
        return img;
      } finally { URL.revokeObjectURL(url); }
    }
  }
  // A crop of the turned label ([x, y, w, h] as fractions) mapped back onto the photo.
  function cropOnPhoto([x, y, w, h], turn) {
    if (turn === 1) return [y, 1 - x - w, h, w];
    if (turn === 2) return [1 - x - w, 1 - y - h, w, h];
    if (turn === 3) return [1 - y - h, x, h, w];
    return [x, y, w, h];
  }
  // Draws (part of) the photo, scaled, turned clockwise by `rotate` quarter
  // turns and in grey. The crop is taken from the turned label, so "the top
  // 45%" stays the recipient block however the parcel lay.
  function canvasOf(bmp, { crop = [0, 0, 1, 1], maxSide = MAX_SIDE, rotate = 0, gray = true } = {}) {
    const W = bmp.width, H = bmp.height, turn = ((rotate | 0) % 4 + 4) % 4;
    const [cx, cy, cw, ch] = cropOnPhoto(crop, turn);
    const sx = cx * W, sy = cy * H, sw = cw * W, sh = ch * H;
    const scale = Math.min(1, maxSide / Math.max(sw, sh));
    const w = Math.max(1, Math.round(sw * scale)), h = Math.max(1, Math.round(sh * scale));
    const c = doc.createElement('canvas');
    c.width = turn % 2 ? h : w; c.height = turn % 2 ? w : h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    if (turn === 1) { g.translate(h, 0); g.rotate(Math.PI / 2); }
    else if (turn === 2) { g.translate(w, h); g.rotate(Math.PI); }
    else if (turn === 3) { g.translate(0, w); g.rotate(-Math.PI / 2); }
    g.drawImage(bmp, sx, sy, sw, sh, 0, 0, w, h);
    if (gray) {
      const im = g.getImageData(0, 0, c.width, c.height), d = im.data;
      let lo = 255, hi = 0;
      for (let i = 0; i < d.length; i += 4) {
        const v = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) | 0;
        d[i] = v; if (v < lo) lo = v; if (v > hi) hi = v;
      }
      const span = Math.max(1, hi - lo);
      for (let i = 0; i < d.length; i += 4) { const v = ((d[i] - lo) * 255 / span) | 0; d[i] = d[i + 1] = d[i + 2] = v; }
      g.putImageData(im, 0, 0);
    }
    return c;
  }

  // ---------- barcode ----------
  async function readBarcode(bmp, report) {
    report('barcode');
    const lib = await loadZXing();
    // TRY_HARDER (hint 3) scans more rows of a torn or smudged barcode; the
    // formats (hint 2) are the ones found on parcels and on our own stickers.
    const F = lib.BarcodeFormat || {};
    const formats = ['CODE_128', 'CODE_39', 'CODE_93', 'EAN_13', 'EAN_8', 'ITF', 'UPC_A', 'CODABAR', 'QR_CODE', 'DATA_MATRIX']
      .map((k) => F[k]).filter((v) => v !== undefined);
    const hints = new Map([[3, true]]);
    if (formats.length) hints.set(2, formats);
    const reader = new lib.BrowserMultiFormatReader(hints);
    // A smaller copy smooths scratches and pen marks across the bars, so the
    // small sizes come first; each try takes well under half a second.
    const tries = [
      { maxSide: 900 }, { maxSide: 1400 }, { maxSide: 900, crop: [0, 0.3, 1, 0.45] }, { maxSide: 900, crop: [0, 0.4, 1, 0.6] },
      { maxSide: 900, crop: [0, 0, 1, 0.6] }, { maxSide: MAX_SIDE, crop: [0, 0.3, 1, 0.45] }, { maxSide: MAX_SIDE },
      { maxSide: 900, rotate: 1 }, { maxSide: 1400, rotate: 1 },
    ];
    let orderNo = null;
    for (const t of tries) {
      try {
        const r = reader.decodeFromCanvas(canvasOf(bmp, { ...t, gray: false }));
        const text = cleanTracking(r && (r.getText ? r.getText() : r.text));
        if (!text) continue;
        // J&T labels carry a second barcode, the shop's order number: keep
        // looking for the parcel number and fall back to the order number last.
        if (ORDER_NO.test(text)) { if (!orderNo) orderNo = { tracking: text, rotate: t.rotate || 0, orderNo: true }; continue; }
        return { tracking: text, rotate: t.rotate || 0 };
      } catch { /* not found at this size or angle: try the next */ }
    }
    return orderNo || { tracking: '', rotate: 0 };
  }

  // ---------- GC code ----------
  // The GC code sits in the recipient block, in the upper half of the label.
  // Each pass stops the search as soon as a code is confirmed. Measured on real
  // J&T labels, the recipient block read as sparse text (psm 11) found the code
  // on every label and is the fastest pass, so it comes first.
  const OCR_PASSES = [
    { crop: [0, 0, 1, 0.45], psm: '11' },
    { crop: [0, 0, 1, 1], psm: '11', maxSide: 1600 },
    { crop: [0, 0, 1, 0.45], psm: '6' },
  ];
  const TURN_PASS = { crop: [0, 0, 1, 1], psm: '11', maxSide: 1600 };
  const latin = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toUpperCase();
  function nameScore(customer, text) {
    const words = latin(customer && customer.name).split(/[^A-Z]+/).filter((w) => w.length >= 3);
    const up = latin(text);
    return words.filter((w) => up.includes(w)).length;
  }
  async function readGc(bmp, rotate, verify, report, barcodeFound) {
    const worker = await getWorker();
    const checked = new Map(), strict = [], loose = [];
    let allText = '';
    async function pass(p, turn, stage, step, of) {
      report(stage, step, of);
      await worker.setParameters({ tessedit_pageseg_mode: p.psm });
      let data;
      try { ({ data } = await deadline(worker.recognize(canvasOf(bmp, { crop: p.crop, maxSide: p.maxSide || MAX_SIDE, rotate: turn })), RECOGNIZE_MS, 'ocr_timeout')); }
      catch (err) { dropWorker(); throw err; }
      allText += '\n' + (data && data.text || '');
      const found = parseLabel(data && data.text);
      for (const code of found.gc) if (!strict.includes(code)) strict.push(code);
      for (const code of found.loose) if (!strict.includes(code) && !loose.includes(code)) loose.push(code);
      if (!verify) return;
      // Every new code is checked in one round, the clean and the loose ones together.
      const fresh = [...found.gc, ...found.loose].filter((code) => !checked.has(code));
      const results = await Promise.all(fresh.map((code) => Promise.resolve(verify(code)).catch(() => null)));
      fresh.forEach((code, k) => checked.set(code, results[k] || null));
    }
    function best(codes, method) {
      const hits = codes.filter((code) => checked.get(code));
      if (!hits.length) return null;
      hits.sort((a, b) => nameScore(checked.get(b), allText) - nameScore(checked.get(a), allText));
      const customer = checked.get(hits[0]);
      return { gc: hits[0], gcVerified: true, customer, gcMethod: method, nameMatch: nameScore(customer, allText) > 0, text: allText };
    }
    // A clean code that exists wins. A loosely written one counts at once only
    // when the customer's name is on the label too; without the name it is
    // taken at the end, and only when no clean code was read at all.
    function decide(final) {
      const clean = best(strict, 'ocr');
      if (clean) return clean;
      const l = best(loose, 'ocr-loose');
      return l && (l.nameMatch || (final && !strict.length)) ? l : null;
    }
    try {
      for (let i = 0; i < OCR_PASSES.length; i++) {
        await pass(OCR_PASSES[i], rotate, 'ocr', i + 1, OCR_PASSES.length);
        if (!verify) { if (strict.length) break; continue; }
        const hit = decide(false);
        if (hit) return hit;
      }
      // Nothing that looks like a code: the parcel may lie upside down. The
      // barcode already told which axis the label lies on.
      if (barcodeFound && !strict.length && !loose.length) {
        await pass(TURN_PASS, (rotate + 2) % 4, 'turn', 1, 1);
      }
      const hit = verify ? decide(true) : null;
      if (hit) return hit;
    } finally { releaseWorkerLater(); }
    const guess = strict[0] || (!verify && loose[0]) || '';
    return { gc: guess, gcVerified: false, customer: null, gcMethod: !guess ? '' : strict[0] ? 'ocr' : 'ocr-loose', nameMatch: false, text: allText };
  }

  // The parcel number printed under a barcode that could not be decoded; it
  // usually sits in the lower half of the label.
  async function readPrintedTracking(bmp, rotate, report) {
    const worker = await getWorker();
    try {
      report('tracking');
      await worker.setParameters({ tessedit_pageseg_mode: '11' });
      let data;
      try { ({ data } = await deadline(worker.recognize(canvasOf(bmp, { crop: [0, 0.35, 1, 0.65], maxSide: 1600, rotate })), RECOGNIZE_MS, 'ocr_timeout')); }
      catch (err) { dropWorker(); throw err; }
      const text = (data && data.text) || '';
      return { tracking: trackingFromText(text), text: '\n' + text };
    } finally { releaseWorkerLater(); }
  }

  // ---------- read one photo ----------
  // codeOnly: only the code on the carton matters (Erbil check-in, delivery):
  // stop after a readable barcode instead of reading the label text.
  async function read(file, { verify, onProgress, codeOnly = false } = {}) {
    const report = (stage, step, of) => { try { onProgress && onProgress(stage, step, of); } catch { /* ignore */ } };
    report('open');
    const bmp = await bitmapOf(file);
    try {
      let barcode = { tracking: '', rotate: 0 };
      try { barcode = await readBarcode(bmp, report); } catch { /* reader missing: carry on with the GC code */ }
      // One of our own carton stickers: the barcode already names the customer.
      const sticker = parseSticker(barcode.tracking);
      if (sticker) {
        let customer = null;
        if (sticker.gc && verify) { try { customer = (await verify(sticker.gc)) || null; } catch { customer = null; } }
        return {
          tracking: sticker.code, trackingMethod: 'barcode', carrier: 'GLOBALL CLOUD',
          gc: sticker.gc, gcMethod: sticker.gc ? 'sticker' : '', gcVerified: Boolean(customer), customer,
          sticker, photo: file, text: '',
        };
      }
      if (codeOnly && barcode.tracking) {
        return { tracking: barcode.tracking, trackingMethod: 'barcode', carrier: carrierOf(barcode.tracking, ''), gc: '', gcMethod: '', gcVerified: false, customer: null, photo: file, text: '' };
      }
      let gc = { gc: '', gcVerified: false, customer: null, gcMethod: '', nameMatch: false, text: '' };
      try { gc = await readGc(bmp, barcode.rotate, verify, report, Boolean(barcode.tracking)); } catch { /* OCR unavailable on this device: staff type the code */ }
      let tracking = barcode.orderNo ? '' : barcode.tracking, trackingMethod = tracking ? 'barcode' : '', text = gc.text;
      if (!tracking) {
        // The parcel barcode could not be read: take the number printed under it.
        tracking = trackingFromText(text);
        if (!tracking) {
          try { const t = await readPrintedTracking(bmp, barcode.rotate, report); tracking = t.tracking; text += t.text; }
          catch { /* OCR unavailable: staff type the number */ }
        }
        if (tracking) trackingMethod = 'ocr';
        // Only the shop's order number was readable: better than nothing.
        else if (barcode.orderNo) { tracking = barcode.tracking; trackingMethod = 'barcode'; }
      }
      return {
        tracking,
        trackingMethod,
        carrier: carrierOf(tracking, text),
        gc: gc.gc,
        gcMethod: gc.gcMethod || '',     // 'ocr', or 'ocr-loose' when the customer wrote the code loosely
        gcVerified: gc.gcVerified,
        nameMatch: Boolean(gc.nameMatch), // the customer's name is on the label too
        customer: gc.customer,
        photo: file,
        text,                          // what OCR saw; for support when a code is missed
      };
    } finally { if (bmp && typeof bmp.close === 'function') bmp.close(); }
  }

  // ---------- UI: pick a photo, show progress ----------
  const STAGE_TEXT = {
    open: 'وێنەکە ئامادە دەکرێت…',
    barcode: 'بارکۆد دەخوێنرێتەوە…',
    ocr: 'کۆدی GC لەسەر لیبڵ دەخوێنرێتەوە…',
    tracking: 'ژمارەی پارسێل لە ژێر بارکۆدەکە دەخوێنرێتەوە…',
    turn: 'لیبڵەکە سەرەوژێرە؛ دەسوڕێنرێت و دووبارە دەخوێنرێتەوە…',
  };
  function overlay(file) {
    const el = doc.createElement('div');
    el.className = 'gc-lr-backdrop';
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'خوێندنەوەی لیبڵ');
    const url = URL.createObjectURL(file);
    el.innerHTML = '<div class="gc-lr-card"><img class="gc-lr-img" alt="وێنەی لیبڵ"><div class="gc-lr-bar"><i></i></div>'
      + '<p class="gc-lr-msg" aria-live="polite"></p><button type="button" class="btn gc-lr-cancel">هەڵوەشاندنەوە</button></div>';
    el.querySelector('img').src = url;
    doc.body.appendChild(el);
    const msg = el.querySelector('.gc-lr-msg'), bar = el.querySelector('.gc-lr-bar i');
    return {
      el,
      set(stage, step, of) {
        msg.textContent = (STAGE_TEXT[stage] || '') + (stage === 'ocr' && of > 1 ? ' (' + step + '/' + of + ')' : '');
        const pct = stage === 'open' ? 8 : stage === 'barcode' ? 22 : stage === 'tracking' || stage === 'turn' ? 92 : 30 + Math.round(60 * (step - 1) / Math.max(1, of));
        bar.style.width = pct + '%';
      },
      close() { URL.revokeObjectURL(url); el.remove(); },
    };
  }
  function pickPhoto() {
    return new Promise((resolve) => {
      const input = doc.createElement('input');
      input.type = 'file'; input.accept = 'image/*'; input.setAttribute('capture', 'environment');
      input.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      doc.body.appendChild(input);
      let done = false;
      const finish = (file) => {
        if (done) return; done = true;
        root.removeEventListener('focus', onFocus);
        input.remove(); resolve(file || null);
      };
      const onFocus = () => setTimeout(() => { if (!input.files || !input.files.length) finish(null); }, 1200);
      input.addEventListener('change', () => finish(input.files && input.files[0]));
      input.addEventListener('cancel', () => finish(null));
      root.addEventListener('focus', onFocus);
      input.click();
    });
  }

  async function scan({ verify, codeOnly = false } = {}) {
    const picked = pickPhoto();          // must open inside the click that called scan()
    loadZXing().catch(() => {});        // warm up while the camera is open
    getWorker().then(releaseWorkerLater, () => {});
    const file = await picked;
    if (!file) return null;
    if (!/^image\//.test(file.type || 'image/')) throw new Error('label_not_image');
    const ui = overlay(file);
    let cancelled = false;
    const cancel = new Promise((resolve) => ui.el.querySelector('.gc-lr-cancel').addEventListener('click', () => { cancelled = true; resolve(null); }));
    try {
      const out = await Promise.race([read(file, { verify, codeOnly, onProgress: (s, a, b) => ui.set(s, a, b) }), cancel]);
      return cancelled ? null : out;
    } finally { ui.close(); }
  }

  // ---------- live camera: many cartons in a row ----------
  // The camera stays open and every new code is handed to onCode once, so a
  // customer with 150 cartons is scanned carton after carton without taking a
  // photo of each. Our stickers (QR or CODE128 with a fixed shape) count on the
  // first read; any other barcode must be read twice in a row, so a smudged
  // bar is never sent as a wrong code.
  let liveOpen = null;
  function liveFormats(lib) {
    const F = (lib && lib.BarcodeFormat) || {};
    return ['QR_CODE', 'CODE_128', 'CODE_39', 'CODE_93', 'EAN_13', 'EAN_8', 'ITF', 'UPC_A', 'CODABAR', 'DATA_MATRIX']
      .map((k) => F[k]).filter((v) => v !== undefined);
  }
  async function nativeDetector() {
    const BD = root.BarcodeDetector;
    if (typeof BD !== 'function') return null;
    try {
      const have = await BD.getSupportedFormats();
      const formats = ['qr_code', 'code_128', 'code_39', 'code_93', 'ean_13', 'ean_8', 'itf', 'upc_a', 'codabar', 'data_matrix'].filter((f) => have.includes(f));
      return formats.includes('qr_code') && formats.includes('code_128') ? new BD({ formats }) : null;
    } catch { return null; }
  }
  function cameraError(e) {
    const name = e && e.name;
    if (name === 'SecurityError') return new Error('camera_restricted');
    if (name === 'NotAllowedError') return new Error('camera_denied');
    if (name === 'NotReadableError' || name === 'AbortError') return new Error('camera_busy');
    return new Error('camera_unavailable');
  }

  async function live({ onCode, onClose, title = 'سکانی بەردەوام', hint = 'کامێرا بگرە سەر ستیکەر یان بارکۆدی کارتۆن.' } = {}) {
    if (liveOpen) return liveOpen;
    if (!root.navigator || !root.navigator.mediaDevices || typeof root.navigator.mediaDevices.getUserMedia !== 'function') throw new Error('camera_unavailable');
    const el = doc.createElement('div');
    el.className = 'gc-lr-live';
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', title);
    el.innerHTML = '<div class="gc-lr-live-top"><b class="gc-lr-live-title"></b><span class="gc-lr-live-count" aria-live="polite"></span>'
      + '<button type="button" class="btn gc-lr-torch" hidden aria-pressed="false">🔦</button><button type="button" class="btn primary gc-lr-done">تەواو</button></div>'
      + '<div class="gc-lr-live-view"><video playsinline muted autoplay></video><i class="gc-lr-live-frame" aria-hidden="true"></i><p class="gc-lr-live-hint"></p></div>'
      + '<div class="gc-lr-live-status" aria-live="polite"></div>';
    el.querySelector('.gc-lr-live-title').textContent = title;
    const hintEl = el.querySelector('.gc-lr-live-hint');
    hintEl.textContent = 'کامێرا دەکرێتەوە…';
    const video = el.querySelector('video'), frame = el.querySelector('.gc-lr-live-frame');
    const statusEl = el.querySelector('.gc-lr-live-status'), countEl = el.querySelector('.gc-lr-live-count');
    const torchBtn = el.querySelector('.gc-lr-torch');
    doc.body.appendChild(el);

    let stopped = false, timer = 0, stream = null, track = null, torchOn = false, frameNo = 0;
    let detector = null, zx = null, zxQr = null, zxLib = null;
    const sent = new Set();          // codes handed to onCode in this session
    const declined = new Set();      // codes onCode turned down (another barcode on the same label)
    const lastSeen = new Map();      // code → when it was last in view
    const firstRead = new Map();     // weak codes waiting for a second, matching read
    const canvas = doc.createElement('canvas');
    const g = canvas.getContext('2d', { willReadFrequently: true });

    const ctl = {
      el,
      // html is built by the caller from escaped values.
      setStatus(html, tone) { statusEl.className = 'gc-lr-live-status' + (tone ? ' ' + tone : ''); statusEl.innerHTML = html; },
      setCount(textValue) { countEl.textContent = textValue || ''; },
      // Let a code be read again (its upload failed, so the carton must be scanned again).
      forget(code) { sent.delete(code); declined.delete(code); lastSeen.delete(code); },
      stop,
    };

    function flash(tone) {
      frame.classList.remove('hit', 'again');
      void frame.offsetWidth;            // restart the animation
      frame.classList.add(tone);
    }
    // The barcode type as a lower-case name ("code_128", "ean_13"), from the
    // phone's detector or from ZXing's numbered list.
    function formatName(format) {
      if (typeof format === 'string') return format.toLowerCase();
      const names = zxLib && zxLib.BarcodeFormat;
      return names && typeof format === 'number' && typeof names[format] === 'string' ? names[format].toLowerCase() : '';
    }
    function take(textValue, format) {
      const code = cleanTracking(textValue);
      if (!code) return;                 // a web link or text in a QR code: not a carton code
      if (declined.has(code)) return;    // turned down once: no reminders while it stays in view
      const now = Date.now();
      if (sent.has(code)) {
        // Still in view, or shown again: remind once every few seconds, without a new upload.
        const last = lastSeen.get(code) || 0;
        lastSeen.set(code, now);
        if (now - last > 2500) { flash('again'); hintEl.textContent = code + ' — پێشتر لەم سکانەدا خوێندراوەتەوە.'; }
        return;
      }
      const strong = STICKER_RE.test(code) || format === 'qr_code' || (zxQr !== null && format === zxQr);
      if (!strong) {
        const first = firstRead.get(code);
        if (!first || now - first > 1500) { firstRead.set(code, now); return; }
      }
      firstRead.delete(code);
      sent.add(code); lastSeen.set(code, now);
      // onCode may answer false: not a code it wants (a shop order number next
      // to the parcel number), so there is no flash or buzz for it.
      let wanted = true;
      try { wanted = !onCode || onCode(code, { format: formatName(format) }) !== false; } catch { /* the caller shows its own errors */ }
      if (!wanted) { sent.delete(code); declined.add(code); return; }
      flash('hit');
      hintEl.textContent = hint;
      try { root.navigator.vibrate && root.navigator.vibrate(35); } catch { /* no vibration */ }
    }
    async function decodeFrame() {
      if (detector) {
        const found = await detector.detect(video);
        for (const b of found) take(b.rawValue, b.format);
        return;
      }
      if (!zx) return;
      // ZXing: the guide frame first, then the whole picture, in turn.
      const W = video.videoWidth, H = video.videoHeight;
      const centre = frameNo++ % 2 === 0;
      const sw = centre ? W * 0.84 : W, sh = centre ? H * 0.62 : H;
      const scale = Math.min(1, 960 / Math.max(sw, sh));
      canvas.width = Math.max(1, Math.round(sw * scale)); canvas.height = Math.max(1, Math.round(sh * scale));
      g.drawImage(video, (W - sw) / 2, (H - sh) / 2, sw, sh, 0, 0, canvas.width, canvas.height);
      try {
        const r = zx.decodeFromCanvas(canvas);
        if (r) take(r.getText ? r.getText() : r.text, r.getBarcodeFormat ? r.getBarcodeFormat() : r.format);
      } catch { /* nothing readable in this frame */ }
    }
    async function tick() {
      if (stopped) return;
      const t0 = Date.now();
      try { if (video.readyState >= 2 && video.videoWidth) await decodeFrame(); } catch { /* skip this frame */ }
      if (!stopped) timer = setTimeout(tick, Math.max(30, 110 - (Date.now() - t0)));
    }
    let opening = null;
    function start() {
      if (!opening) opening = openCamera().finally(() => { opening = null; });
      return opening;
    }
    async function openCamera() {
      try {
        stream = await root.navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
      } catch (e) { throw cameraError(e); }
      if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
      track = stream.getVideoTracks()[0] || null;
      video.srcObject = stream;
      try { await video.play(); } catch { /* autoplay starts it once the video is ready */ }
      if (stopped) return;
      const caps = (track && typeof track.getCapabilities === 'function' && track.getCapabilities()) || {};
      if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
      torchBtn.hidden = !caps.torch;
      if (caps.torch && torchOn) track.applyConstraints({ advanced: [{ torch: true }] }).catch(() => {});
      track && track.addEventListener('ended', () => { if (!stopped) hintEl.textContent = 'کامێرا وەستا. «تەواو» دابگرە و دووبارە بیکەرەوە.'; });
      hintEl.textContent = hint;
    }
    function onKey(e) {
      if (e.key !== 'Escape') return;
      e.preventDefault(); e.stopPropagation();   // close the camera only, not the dialog under it
      stop();
    }
    function onVisible() {
      // Phones stop the camera in the background; start it again on return.
      if (stopped || doc.visibilityState !== 'visible') return;
      if (!track || track.readyState === 'ended') {
        if (stream) stream.getTracks().forEach((t) => t.stop());
        start().catch(() => { hintEl.textContent = 'کامێرا نەکرایەوە. «تەواو» دابگرە و دووبارە هەوڵ بدە.'; });
      }
    }
    function stop() {
      if (stopped) return;
      stopped = true;
      clearTimeout(timer);
      if (stream) stream.getTracks().forEach((t) => t.stop());
      video.srcObject = null;
      el.remove();
      doc.removeEventListener('keydown', onKey, true);
      doc.removeEventListener('visibilitychange', onVisible);
      liveOpen = null;
      try { onClose && onClose(); } catch { /* ignore */ }
    }
    el.querySelector('.gc-lr-done').addEventListener('click', stop);
    torchBtn.addEventListener('click', () => {
      if (!track) return;
      torchOn = !torchOn;
      torchBtn.setAttribute('aria-pressed', String(torchOn));
      track.applyConstraints({ advanced: [{ torch: torchOn }] }).catch(() => { torchOn = false; torchBtn.setAttribute('aria-pressed', 'false'); });
    });
    doc.addEventListener('keydown', onKey, true);
    doc.addEventListener('visibilitychange', onVisible);
    liveOpen = ctl;

    try {
      const [native] = await Promise.all([nativeDetector(), start()]);
      detector = native;
      if (!detector) {
        const lib = await loadZXing();
        zxLib = lib;
        const formats = liveFormats(lib);
        // No TRY_HARDER here: a quick pass on every frame finds more codes than a slow one.
        zx = new lib.BrowserMultiFormatReader(formats.length ? new Map([[2, formats]]) : undefined);
        zxQr = lib.BarcodeFormat && lib.BarcodeFormat.QR_CODE !== undefined ? lib.BarcodeFormat.QR_CODE : null;
      }
    } catch (e) {
      stop();
      throw e && /^camera_/.test(e.message) ? e : new Error('label_reader_unavailable');
    }
    if (!stopped) tick();
    return ctl;
  }

  api.read = read;
  api.scan = scan;
  api.live = live;
  root.gcLabelReader = api;
})(typeof window !== 'undefined' ? window : null);
