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
 *                       { tracking, trackingMethod, carrier, gc, gcVerified, customer, photo }.
 *                       verify(code) → customer|null is asked which GC codes exist.
 *   read(file, { verify }) → the same, for a photo already in hand.
 *   parseLabel(text)  → { gc: [...candidates], carrier }   (pure, unit-tested)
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
    [/^(?:AE|SA)?\d{10,12}$/, /\bARAMEX\b/, 'ARAMEX'],
    [/^SMS?A?\d{8,}/, /\bSMSA\b/, 'SMSA'],
    [/^(?:JD|JJD)\d{10,}/, /\bDHL\b/, 'DHL'],
    [/^1Z[0-9A-Z]{16}$/, /\bUPS\b/, 'UPS'],
    [null, /\bFED\s*EX\b/, 'FEDEX'],
    [/^(?:IM|IMILE)\d{8,}/, /\bI\s*MILE\b/, 'IMILE'],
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

  // OCR misreads we accept around a GC code: G→6 or S (a real J&T label read as
  // "[SC-225"), C→( or €; dashes of any kind;
  // O/I/l/S/Z/B inside the number when the rest of it is digits.
  const DIGIT_FIX = { O: '0', D: '0', Q: '0', I: '1', L: '1', '|': '1', '!': '1', S: '5', Z: '2', B: '8', G: '6', T: '7' };
  const GC_RE = /(^|[^A-Z0-9])([G6S][C(€])\s{0,2}[-–—_.:~=]?\s{0,2}([0-9OIlLSZBDQ|!]{1,6})(?![0-9])/gi;
  function parseLabel(text) {
    const src = String(text || '').normalize('NFKC');
    const seen = new Set(), gc = [];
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
    return { gc, carrier: carrierOf('', src) };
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
  const fixDigits = (s) => s.replace(/[^0-9]/g, (c) => DIGIT_FIX[c] || '');
  function trackingFromText(text) {
    const up = String(text || '').normalize('NFKC').toUpperCase();
    // J&T (JTE300544596345): OCR often splits the digits once ("JTE30054459 6345").
    // The second part is joined only while the whole stays a J&T length, so a
    // weight or price printed next to it is never swallowed.
    const jt = /\b(JT[A-Z]?) ?([0-9OISZB]{3,13})(?: ([0-9OISZB]{1,10}))?(?![0-9A-Z.,])/.exec(up);
    if (jt) {
      let digits = fixDigits(jt[2]);
      if (jt[3] && digits.length + jt[3].length <= 13) digits += fixDigits(jt[3]);
      if (digits.length >= 10 && digits.length <= 13) return jt[1] + digits;
    }
    for (const re of PRINTED_TRACKING) {
      const m = re.exec(up);
      if (!m) continue;
      const t = cleanTracking(m[0].replace(/\s+/g, ''));
      if (t && t.length >= 10) return t;
    }
    return '';
  }

  const api = { parseLabel, cleanTracking, carrierOf, parseSticker, trackingFromText };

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
  // Draws (part of) the photo, scaled and optionally turned 90°, in grey.
  function canvasOf(bmp, { crop = [0, 0, 1, 1], maxSide = MAX_SIDE, rotate = 0, gray = true } = {}) {
    const W = bmp.width, H = bmp.height;
    const sx = crop[0] * W, sy = crop[1] * H, sw = crop[2] * W, sh = crop[3] * H;
    const scale = Math.min(1, maxSide / Math.max(sw, sh));
    const w = Math.max(1, Math.round(sw * scale)), h = Math.max(1, Math.round(sh * scale));
    const c = doc.createElement('canvas');
    c.width = rotate ? h : w; c.height = rotate ? w : h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    if (rotate) { g.translate(h, 0); g.rotate(Math.PI / 2); }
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
    for (const t of tries) {
      try {
        const r = reader.decodeFromCanvas(canvasOf(bmp, { ...t, gray: false }));
        const text = cleanTracking(r && (r.getText ? r.getText() : r.text));
        if (text) return { tracking: text, rotate: t.rotate || 0 };
      } catch { /* not found at this size or angle: try the next */ }
    }
    return { tracking: '', rotate: 0 };
  }

  // ---------- GC code ----------
  // The GC code sits in the recipient block, usually in the upper half of the
  // label. Each pass stops the search as soon as a code is confirmed.
  const OCR_PASSES = [
    { crop: [0, 0, 1, 0.45], psm: '6' },
    { crop: [0, 0, 1, 1], psm: '11', maxSide: 1600 },
    { crop: [0, 0.35, 1, 0.65], psm: '6' },
  ];
  const latin = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toUpperCase();
  function nameScore(customer, text) {
    const words = latin(customer && customer.name).split(/[^A-Z]+/).filter((w) => w.length >= 3);
    const up = latin(text);
    return words.filter((w) => up.includes(w)).length;
  }
  async function readGc(bmp, rotate, verify, report) {
    const worker = await getWorker();
    const checked = new Map(), candidates = [];
    let allText = '';
    try {
      for (let i = 0; i < OCR_PASSES.length; i++) {
        const p = OCR_PASSES[i];
        report('ocr', i + 1, OCR_PASSES.length);
        await worker.setParameters({ tessedit_pageseg_mode: p.psm });
        let data;
        try { ({ data } = await deadline(worker.recognize(canvasOf(bmp, { crop: p.crop, maxSide: p.maxSide || MAX_SIDE, rotate })), RECOGNIZE_MS, 'ocr_timeout')); }
        catch (err) { dropWorker(); throw err; }
        allText += '\n' + (data && data.text || '');
        const found = parseLabel(data && data.text).gc;
        for (const code of found) if (!candidates.includes(code)) candidates.push(code);
        if (!verify) { if (candidates.length) break; continue; }
        const fresh = found.filter((code) => !checked.has(code));
        const results = await Promise.all(fresh.map((code) => Promise.resolve(verify(code)).catch(() => null)));
        fresh.forEach((code, k) => checked.set(code, results[k] || null));
        const hits = candidates.filter((code) => checked.get(code));
        if (hits.length) {
          hits.sort((a, b) => nameScore(checked.get(b), allText) - nameScore(checked.get(a), allText));
          return { gc: hits[0], gcVerified: true, customer: checked.get(hits[0]), text: allText };
        }
      }
    } finally { releaseWorkerLater(); }
    return { gc: candidates[0] || '', gcVerified: false, customer: null, text: allText };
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
      let gc = { gc: '', gcVerified: false, customer: null, text: '' };
      try { gc = await readGc(bmp, barcode.rotate, verify, report); } catch { /* OCR unavailable on this device: staff type the code */ }
      let tracking = barcode.tracking, trackingMethod = tracking ? 'barcode' : '', text = gc.text;
      if (!tracking) {
        // The barcode could not be read: take the number printed under it.
        tracking = trackingFromText(text);
        if (!tracking) {
          try { const t = await readPrintedTracking(bmp, barcode.rotate, report); tracking = t.tracking; text += t.text; }
          catch { /* OCR unavailable: staff type the number */ }
        }
        if (tracking) trackingMethod = 'ocr';
      }
      return {
        tracking,
        trackingMethod,
        carrier: carrierOf(tracking, text),
        gc: gc.gc,
        gcMethod: gc.gc ? 'ocr' : '',
        gcVerified: gc.gcVerified,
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
        const pct = stage === 'open' ? 8 : stage === 'barcode' ? 22 : stage === 'tracking' ? 92 : 30 + Math.round(60 * (step - 1) / Math.max(1, of));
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

  api.read = read;
  api.scan = scan;
  root.gcLabelReader = api;
})(typeof window !== 'undefined' ? window : null);
