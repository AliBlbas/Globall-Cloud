/* Globall Cloud — courier label reader (Staff Console · کارگۆ).
 *
 * One photo of a parcel label gives the receiving form three things:
 *   1. the carrier tracking number, read from the barcode (ZXing),
 *   2. the customer's GC code printed on the label, read with OCR (Tesseract),
 *   3. the photo itself, which is uploaded with the receipt and reaches the customer.
 *
 * Everything runs in the browser: the photo is not sent anywhere to be read.
 * Both libraries are vendored under /vendor and loaded only when a label is
 * scanned. The OCR and barcode workers compile WebAssembly. Only the worker
 * resources get a CSP that allows 'wasm-unsafe-eval' (see _headers and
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
 *   live({ onCode, onClose, title, hint, parcels }) → freezes each exposure and awaits onCode(code, info)
 *                       once for every new carton code it sees (format: "code_128", "qr_code"…);
 *                       parcels adds same-frame gcCodes and gcCertain. False or 'skip' declines a code,
 *                       'retry' resamples it, and true accepts it once. Resolves to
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
    const t = westernDigits(v).normalize('NFKC').toUpperCase().replace(/[\s\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]+/g, '');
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
  const ORDER_NO = /^(?:M\d{12,16}|C\d{13,17})$/;
  const isShopOrder = (v) => ORDER_NO.test(cleanTracking(v));
  const fixDigits = (s) => s.replace(/[^0-9]/g, (c) => DIGIT_FIX[c] || '');
  function trackingFromText(text) {
    const up = westernDigits(text).normalize('NFKC').toUpperCase();
    // iMile repeats the waybill under "Invoice Number". Require a caption
    // before accepting digits from printed text, never a phone or route number.
    const imile = /\b(?:INVOICE\s*(?:NUMBER|NO\.?|#)|WAYBILL|AWB|TRACKING(?:\s*(?:NUMBER|NO\.?))?)[ \t:#-]*(49\d{11,14})(?![A-Z0-9])/.exec(up);
    if (imile) return imile[1];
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

  // Keep optical recognition (which may contain guesses) separate from an
  // exact GC number. A guessed digit must never approve a parcel by itself.
  function customerCode(value) {
    const m = /^(?:GC[\s_–—−-]*)?0*([1-9]\d{0,7})$/i.exec(westernDigits(value).normalize('NFKC').trim());
    return m ? 'GC-' + m[1] : '';
  }
  function gcEvidence(text) {
    const raw = westernDigits(text).normalize('NFKC');
    const parsed = parseLabel(raw);
    const exact = [...raw.matchAll(/(?:^|[^A-Z0-9])GC[ \t]*[-–—−_]?[ \t]*([1-9]\d{1,7})(?![A-Z0-9])/gi)]
      .map(m => 'GC-' + m[1]);
    const codes = [...new Set([...exact, ...parsed.gc, ...parsed.loose])];
    return { codes, certain: codes.length === 1 && exact.includes(codes[0]) };
  }
  // Word confidence is checked on the GC itself. A clear address or brand
  // elsewhere on the parcel must never increase confidence in this number.
  function clearCustomerWord(data, code, area) {
    function complete(word) {
      if (!word.bbox || !(word.confidence >= 65) || !/^GC/i.test(word.text) || customerCode(word.text) !== code) return false;
      // Reject print cut off by a crop (GC-3401 must not become GC-340).
      const { x0, y0, x1, y1 } = word.bbox;
      const margin = Math.max(2, (y1 - y0) * 0.12);
      return x0 > margin && y0 > 1 && x1 < area.width - margin && y1 < area.height - 1;
    }
    return (data?.blocks || []).some(b => b.paragraphs?.some(p => p.lines?.some(l => l.words?.some(complete))));
  }
  function customerCheck(selected, info = {}) {
    const expected = customerCode(selected);
    const codes = [...new Set([...(info.gcCodes || []), info.gc].map(customerCode).filter(Boolean))];
    const reason = codes.length > 1 ? 'multiple' : !codes.length ? 'missing'
      : codes[0] !== expected ? 'other' : info.gcCertain === false || info.gcMethod === 'ocr-loose' ? 'uncertain' : '';
    return { expected, codes, reason };
  }

  // Normalize the names from BarcodeDetector, ZXing JS and ZXing-C++. Retail
  // symbols are decoded too, but are not automatically booked as parcels.
  function formatName(format) {
    const f = String(format || '').toLowerCase().replace(/[-_ ]/g, '');
    return f.replace(/^qrcode.*$/, 'qr_code').replace(/^code(39|93|128).*$/, 'code_$1')
      .replace(/^ean(8|13)$/, 'ean_$1').replace(/^upc([ae])$/, 'upc_$1')
      .replace(/^datamatrix$/, 'data_matrix');
  }
  const retailFormat = f => /^(?:ean|upc|isbn|databar|dxfilm)/.test(formatName(f));

  // A QR may contain a waybill and a GC, a customer code alone, or just an
  // order reference. Parse labelled fields as data. Never open a scanned URL.
  function withCustomers(code, values) {
    const gcCodes = [...new Set(values.map(customerCode).filter(Boolean))];
    return { code, gc: gcCodes.length === 1 ? gcCodes[0] : '', gcCodes };
  }
  function payload(value, gs1 = false) {
    const raw = westernDigits(value).normalize('NFKC').trim();
    if (!raw || raw.length > 2048) return {};
    const direct = cleanTracking(raw);
    const sticker = parseSticker(direct);
    if (sticker) return { code: direct, gc: sticker.gc, sticker: true };
    if (/^GC[\s_–—−-]*\d+$/i.test(raw)) return { gc: customerCode(raw) };
    // AI 00 identifies an 18-digit SSCC. A plain 20-digit courier number
    // may also start with 00. Only remove the prefix in a GS1 payload.
    const serial = gs1 ? /^00(\d{18})(?:\x1d|$)/.exec(raw)
      : /^(?:\](?:C1|d2|Q3)00|\(00\))(\d{18})$/i.exec(raw);
    if (serial) {
      const valid = [...serial[1]].reduce((sum, ch, i) => sum + Number(ch) * (i % 2 ? 1 : 3), 0) % 10 === 0;
      return { code: serial[1], sscc: valid };
    }
    // MaxiCode / PDF417 transport envelopes. Extract only an identifiable
    // carrier number, never join phone or destination fields into a waybill.
    if (/^\[\)>\x1e/.test(raw)) {
      const fields = raw.split(/[\x1d\x1e\x04]/);
      const code = fields.find(f => /^[A-Z]/i.test(f) && carrierOf(f));
      return withCustomers(cleanTracking(code), fields.filter(f => /^GC[-\s]?\d+$/i.test(f)));
    }
    let fields;
    if (raw.startsWith('{')) {
      try { fields = Object.entries(JSON.parse(raw)); } catch { return {}; }
    } else if (/^https?:/i.test(raw)) {
      try { fields = [...new URL(raw).searchParams]; } catch { return {}; }
    }
    if (fields) {
      let code = '';
      const owners = [];
      for (const [key, v] of fields) {
        if (typeof v !== 'string' && !Number.isSafeInteger(v)) continue;
        const k = key.toLowerCase().replace(/[\s_-]/g, '');
        if (/^(?:tracking|waybill|awb|parcel)(?:number|no|id)?$/.test(k)) code = cleanTracking(v);
        if (/^(?:gccode|gc|customercode)$/.test(k)) owners.push(v);
      }
      return withCustomers(code, owners);
    }
    const m = /(?:^|[\s,;|])(?:tracking|waybill|awb|parcel)(?:[ _-]?(?:number|no|id))?[\s:=#]+([A-Z0-9._/-]{4,60})(?=$|[\s,;|])/i.exec(raw);
    const matches = [...raw.matchAll(/(?:^|[\s,;|])GC[\s_–—−-]*([1-9]\d{1,7})(?=$|[\s,;|])/gi)];
    if (matches.length || m) {
      const rest = matches.reduce((s, match) => s.replace(match[0], ' '), raw).replace(/^[\s,;|]+|[\s,;|]+$/g, '');
      const code = m ? cleanTracking(m[1]) : /^[A-Z0-9._/-]+$/i.test(rest) ? cleanTracking(rest) : '';
      return withCustomers(code, matches.map(match => match[1]));
    }
    return { code: /\s/.test(raw) && !carrierOf(direct) ? '' : direct };
  }

  // Rank once per exposure, including duplicates at opposite ends of the
  // label. Two different courier numbers must be separated before intake.
  function selectBarcode(symbols, parcels = false) {
    const codes = new Map(), gcCodes = new Set();
    for (const b of symbols) {
      const format = formatName(b.format);
      // Codabar A–D start and stop guards are not part of its payload.
      let value = b.rawValue;
      if (format === 'codabar' && /^[A-D][0-9$:/.+-]+[A-D]$/i.test(value)) value = value.slice(1, -1);
      const { code, gc, gcCodes: owners, sticker, sscc } = payload(value, b.gs1);
      if (gc) gcCodes.add(gc);
      owners?.forEach(owner => gcCodes.add(owner));
      if (!code) continue;
      const rank = sticker ? (parcels ? 1 : 7) : isShopOrder(code) ? 1 : retailFormat(format) ? 2
        : carrierOf(code) ? 6 : sscc ? 5 : 3;
      const angle = Number(b.orientation) || 0;
      const rotate = (4 - Math.round(angle / 90)) & 3;
      const prev = codes.get(code);
      if (!prev || rank > prev.rank) codes.set(code, { code, rank, rotate, corners: b.corners, format, sscc: Boolean(sscc) });
    }
    const sorted = [...codes.values()].sort((a, b) => b.rank - a.rank);
    const top = sorted[0];
    return { ...top, regions: symbols.map(b => b.corners).filter(Boolean), gcCodes: [...gcCodes], multiple: sorted.filter(x => x.rank >= 5).length > 1,
      other: sorted.slice(1).filter(x => x.rank < 5) };
  }

  const api = { parseLabel, cleanTracking, carrierOf, parseSticker, trackingFromText, isShopOrder,
    customerCode, customerCheck, gcEvidence, selectBarcode, payload, retailFormat };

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
  // turns. The crop is taken from the turned label, so "the top
  // 45%" stays the recipient block however the parcel lay.
  function canvasOf(bmp, { crop = [0, 0, 1, 1], maxSide = MAX_SIDE, rotate = 0, enlarge = 1 } = {}) {
    const W = bmp.width, H = bmp.height, turn = ((rotate | 0) % 4 + 4) % 4;
    const [cx, cy, cw, ch] = cropOnPhoto(crop, turn);
    const sx = cx * W, sy = cy * H, sw = cw * W, sh = ch * H;
    const scale = Math.min(enlarge, maxSide / Math.max(sw, sh));
    const w = Math.max(1, Math.round(sw * scale)), h = Math.max(1, Math.round(sh * scale));
    const c = doc.createElement('canvas');
    c.width = turn % 2 ? h : w; c.height = turn % 2 ? w : h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    if (turn === 1) { g.translate(h, 0); g.rotate(Math.PI / 2); }
    else if (turn === 2) { g.translate(w, h); g.rotate(Math.PI); }
    else if (turn === 3) { g.translate(0, w); g.rotate(-Math.PI / 2); }
    g.drawImage(bmp, sx, sy, sw, sh, 0, 0, w, h);
    return c;
  }

  // The local OCR engine accepts binary grayscale (PGM). Supply the bytes
  // directly so it does not have to encode a PNG, wait for a canvas callback
  // and decode it again for every parcel. Keep the same contrast stretch.
  function ocrImage(image, options) {
    // Small camera frames benefit from larger letter strokes. Enlarge the
    // fast crop only, preserving original pixels for the full-label retry.
    const width = (options.rotate || 0) % 2 ? image.height : image.width;
    const enlarge = options.crop && width < 840 ? Math.min(2.3, 1200 / width) : 1;
    const c = canvasOf(image, { ...options, enlarge });
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    const header = new TextEncoder().encode('P5\n' + c.width + ' ' + c.height + '\n255\n');
    const bytes = new Uint8Array(header.length + c.width * c.height);
    bytes.set(header);
    let lo = 255, hi = 0;
    for (let i = 0, j = header.length; i < d.length; i += 4, j++) {
      const v = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) | 0;
      bytes[j] = v;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    const span = Math.max(1, hi - lo);
    for (let i = header.length; i < bytes.length; i++) bytes[i] = ((bytes[i] - lo) * 255 / span) | 0;
    return { bytes, width: c.width, height: c.height };
  }

  // ---------- barcode ----------
  // One small local worker per tab. There is never a backlog of camera
  // frames. On old phones or a failed load the JS decoder still works.
  let barcodeWorker = null, sequence = 0, barcodeIdle = 0;
  function getDecoder() {
    clearTimeout(barcodeIdle);
    barcodeIdle = setTimeout(() => barcodeWorker?.close(), WORKER_IDLE_MS);
    if (barcodeWorker) return barcodeWorker.ready;
    const worker = new Worker('/gc-barcode-worker-20261218.js');
    const jobs = new Map();
    const decoder = { ready: null, decode, close };
    barcodeWorker = decoder;
    let started, fail;
    decoder.ready = new Promise((resolve, reject) => { started = resolve; fail = reject; });
    const timer = setTimeout(close, 12000);
    function close() {
      clearTimeout(timer);
      if (barcodeWorker === decoder) barcodeWorker = null;
      worker.terminate();
      fail(new Error('label_reader_unavailable'));
      for (const finish of jobs.values()) finish(null);
      jobs.clear();
    }
    worker.onerror = close;
    worker.onmessageerror = close;
    worker.onmessage = ({ data }) => {
      if (data.ready === false) return close();
      if (data.ready) { clearTimeout(timer); started(decoder); return; }
      jobs.get(data.id)?.(data.codes);
    };
    function decode(canvas, thorough = true) {
      const { width, height } = canvas;
      const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data;
      const id = ++sequence;
      clearTimeout(barcodeIdle);
      barcodeIdle = setTimeout(close, WORKER_IDLE_MS);
      return new Promise((resolve, reject) => {
        const stalled = setTimeout(close, 5000);
        jobs.set(id, codes => {
          clearTimeout(stalled);
          jobs.delete(id);
          if (codes) resolve(codes); else reject(new Error('barcode_failed'));
        });
        worker.postMessage({ id, pixels, width, height, thorough }, [pixels.buffer]);
      });
    }
    return decoder.ready;
  }
  function decoded(raw, parcels) {
    const b = selectBarcode(raw, parcels);
    if (!b.code && !b.gcCodes.length) return null;
    return { ...b, tracking: b.code || '', rotate: b.rotate || 0, orderNo: isShopOrder(b.code) };
  }
  async function readBarcode(bmp, report, parcels) {
    report('barcode');
    let candidate = null;
    try {
      const decoder = await getDecoder();
      const image = canvasOf(bmp);
      candidate = decoded(await decoder.decode(image), parcels);
      if (candidate && candidate.rank >= 5) return candidate;
      // The smaller version smooths scratches on the bars.
      if (Math.max(image.width, image.height) > 1200) {
        const small = decoded(await decoder.decode(canvasOf(image, { maxSide: 1000 })), parcels);
        if (small && (!candidate || small.rank > (candidate.rank || 0))) candidate = small;
      }
      if (candidate?.tracking) return candidate;
    } catch { /* JS fallback */ }
    const lib = await loadZXing();
    const formats = liveFormats(lib);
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
        const r = reader.decodeFromCanvas(canvasOf(bmp, { ...t }));
        const v = r.getBarcodeFormat ? r.getBarcodeFormat() : r.format;
        const b = decoded([{ rawValue: r.getText ? r.getText() : r.text, format: lib.BarcodeFormat?.[v] || v }], parcels);
        const text = b?.tracking;
        if (!text) continue;
        b.rotate = t.rotate || 0;
        if (ORDER_NO.test(text)) { if (!orderNo) orderNo = b; continue; }
        if (b.rank >= 5) return b;
        if (!candidate || b.rank > (candidate.rank || 0)) candidate = b;
      } catch { /* not found at this size or angle: try the next */ }
    }
    return candidate || orderNo || { tracking: '', rotate: 0 };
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
    const checked = new Map(), strict = [], loose = [], clear = new Set();
    let allText = '';
    async function pass(p, turn, stage, step, of) {
      report(stage, step, of);
      await worker.setParameters({ tessedit_pageseg_mode: p.psm });
      let data;
      const area = ocrImage(bmp, { crop: p.crop, maxSide: p.maxSide || MAX_SIDE, rotate: turn });
      try { ({ data } = await deadline(worker.recognize(area.bytes,
        { debug_file: '/dev/null' }, { text: true, blocks: true }), RECOGNIZE_MS, 'ocr_timeout')); }
      catch (err) { dropWorker(); throw err; }
      allText += '\n' + (data && data.text || '');
      const found = parseLabel(data && data.text);
      for (const code of found.gc) {
        if (!strict.includes(code)) strict.push(code);
        if (clearCustomerWord(data, code, area)) clear.add(code);
      }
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
      return { gc: hits[0], gcCertain: clear.has(hits[0]), gcVerified: true, customer, gcMethod: method, nameMatch: nameScore(customer, allText) > 0, text: allText };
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
    return { gc: guess, gcCertain: clear.has(guess), gcVerified: false, customer: null, gcMethod: !guess ? '' : strict[0] ? 'ocr' : 'ocr-loose', nameMatch: false, text: allText };
  }

  // Use the two ends of the bars to level the print. The recipient usually
  // sits above the main barcode, or below the top waybill on iMile. These
  // regions only speed up the first pass. The second pass covers the label.
  function customerView(image, symbol) {
    const turn = symbol.rotate || 0;
    const view = canvasOf(image, { rotate: turn });
    const ctx = view.getContext('2d');
    const upright = ([x, y]) => {
      const [u, v] = [[x, y], [1 - y, x], [1 - x, 1 - y], [y, 1 - x]][turn];
      return [u * view.width, v * view.height];
    };
    const corners = symbol.corners?.map(upright);
    let tilt = 0;
    if (corners?.length === 4) {
      const [a, b, c, d] = corners;
      const dx = a[0] + b[0] - c[0] - d[0], dy = c[1] + d[1] - a[1] - b[1];
      if (dy > 48 && Math.abs(dx / dy) < 0.38) tilt = Math.atan2(dx, dy);
    }
    // Hide the bars in the OCR copy only. Large groups of bars can cause
    // the text engine to overlook the much smaller printed GC.
    ctx.fillStyle = '#fff';
    for (const region of symbol.regions || []) {
      ctx.beginPath();
      for (const point of region) ctx.lineTo(...upright(point));
      ctx.fill();
    }
    if (Math.abs(tilt) >= 0.024) {
      const copy = canvasOf(view);
      ctx.fillRect(0, 0, view.width, view.height);
      ctx.translate(view.width / 2, view.height / 2);
      ctx.rotate(-tilt);
      ctx.drawImage(copy, -view.width / 2, -view.height / 2);
      ctx.resetTransform();
    }
    const portrait = view.height > view.width;
    let crop = portrait ? [0.04, 0.29, 0.84, 0.17] : [0.04, 0.20, 0.9, 0.22];
    if (corners?.length === 4 && /^(?:code_|itf|codabar)/.test(symbol.format)) {
      const [a, b, c] = corners;
      const y = (a[1] + c[1]) / (2 * view.height);
      const width = Math.abs(b[0] - a[0]) / view.height;
      if (carrierOf(symbol.code) === 'IMILE' && width > 0.09) {
        const mid = y + (y < 0.5 ? 0.74 : -2.22) * width;
        const delta = Math.min(0.16, Math.max(0.05, width * 0.31));
        if (mid > delta && mid < 1 - delta) crop = [0.04, mid - delta, 0.68, delta * 2];
      } else if (a[1] > view.height * 0.19) {
        crop = [0.04, a[1] / view.height - 0.18, 0.86, 0.18];
      }
    }
    return { view, crop };
  }

  // Called only after a stable tracking read, on the exact canvas used for
  // decoding it. Never carry text from a previous label into the next one.
  async function readLiveCustomer(image, symbol) {
    const embedded = symbol.gcCodes || [];
    const found = new Set(embedded);
    let certain = Boolean(embedded.length);
    try {
      const worker = await deadline(getWorker(), 6500, 'ocr_starting');
      const { view, crop } = customerView(image, symbol);
      for (const pass of [{ crop, maxSide: 1450 }, { maxSide: 1750 }]) {
        const area = ocrImage(view, pass);
        const { data } = await deadline(worker.recognize(area.bytes,
          { tessedit_pageseg_mode: '11', debug_file: '/dev/null' }, { text: true, blocks: true }), 4000, 'ocr_timeout');
        const printed = gcEvidence(data?.text);
        printed.codes.forEach(code => found.add(code));
        if (printed.certain) certain ||= clearCustomerWord(data, printed.codes[0], area);
        if (found.size > 1 || (printed.codes.length && certain)) break;
      }
    } catch (e) {
      if (e.message === 'ocr_timeout') dropWorker();
      // A failed worker or missing text must lead to manual verification.
    } finally { releaseWorkerLater(); }
    const gcCodes = [...found];
    return { gcCodes, gc: gcCodes.length === 1 ? gcCodes[0] : '', gcCertain: gcCodes.length === 1 && certain };
  }

  // The parcel number printed under a barcode that could not be decoded; it
  // usually sits in the lower half of the label.
  async function readPrintedTracking(bmp, rotate, report) {
    const worker = await getWorker();
    try {
      report('tracking');
      await worker.setParameters({ tessedit_pageseg_mode: '11' });
      let data;
      const area = ocrImage(bmp, { crop: [0, 0.35, 1, 0.65], maxSide: 1600, rotate });
      try { ({ data } = await deadline(worker.recognize(area.bytes, { debug_file: '/dev/null' }), RECOGNIZE_MS, 'ocr_timeout')); }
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
      try { barcode = await readBarcode(bmp, report, !codeOnly); } catch { /* reader missing: carry on with the GC code */ }
      if (barcode.multiple) throw new Error('label_multiple_parcels');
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
        const codes = barcode.gcCodes || [];
        return { tracking: barcode.tracking, format: barcode.format, trackingMethod: 'barcode', carrier: carrierOf(barcode.tracking, ''),
          gc: codes.length === 1 ? codes[0] : '', gcCodes: codes, gcMethod: codes.length ? 'barcode' : '', gcVerified: false, customer: null, photo: file, text: '' };
      }
      let gc = { gc: '', gcVerified: false, customer: null, gcMethod: '', nameMatch: false, text: '' };
      try { gc = await readGc(bmp, barcode.rotate, verify, report, Boolean(barcode.tracking)); } catch { /* OCR unavailable on this device: staff type the code */ }
      const printed = gcEvidence(gc.text);
      const gcCodes = [...new Set([...(barcode.gcCodes || []), ...printed.codes, gc.gc].filter(Boolean))];
      if (!gc.gc && gcCodes.length === 1) {
        gc.gc = gcCodes[0];
        gc.gcMethod = barcode.gcCodes?.includes(gc.gc) ? 'barcode' : 'ocr-loose';
        if (verify) {
          try { gc.customer = await verify(gc.gc); gc.gcVerified = Boolean(gc.customer); } catch { /* confirm manually */ }
        }
      }
      let tracking = barcode.orderNo ? '' : barcode.tracking, trackingMethod = tracking ? 'barcode' : '', text = gc.text;
      if (!tracking) {
        // The parcel barcode could not be read: take the number printed under it.
        tracking = trackingFromText(text);
        if (!tracking) {
          try {
            const t = await readPrintedTracking(bmp, barcode.rotate, report);
            tracking = t.tracking;
            text += t.text;
            for (const code of gcEvidence(t.text).codes) if (!gcCodes.includes(code)) gcCodes.push(code);
          }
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
        gc: gc.gc, gcCodes,
        gcCertain: gcCodes.length === 1 && (Boolean(barcode.gcCodes?.length) || (printed.certain && gc.gcCertain === true)),
        format: barcode.format, sscc: barcode.sscc,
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
    try { getDecoder().catch(() => loadZXing().catch(() => {})); } catch { /* no worker support */ }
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

  // One decision belongs to one parcel. Server conflicts can arrive while
  // the next label is being read, so never stack one review on top of another.
  let reviewing = null, reviewTail = Promise.resolve();
  const warningTitles = {
    other: 'کۆدی کڕیار جیاوازە',
    missing: 'کۆدی GC نەخوێندرایەوە',
    multiple: 'چەند کۆدی GC دۆزرایەوە',
    uncertain: 'کۆدی GC بە ڕوونی نەخوێندرایەوە',
    prealert: 'پارسێلەکە پێشوەختە بۆ کڕیارێکی تر تۆمارکراوە',
    unknown: 'ژمارەی گەیاندن بپشکنە',
  };
  function confirmCustomer({ selected, name, tracking, info, anchor, onWarn, prealert, unknown, retry = true }) {
    const check = customerCheck(selected, info);
    const reason = prealert ? 'prealert' : check.reason || (unknown ? 'unknown' : '');
    if (!reason) return Promise.resolve('accept');
    const next = reviewTail.then(() => new Promise(resolve => {
      if (!anchor?.isConnected) { resolve('skip'); return; }
      const chosen = check.expected || selected || name || '—';
      const dialog = doc.createElement('dialog');
      dialog.className = 'gc-lr-review';
      dialog.dataset.reason = reason;
      dialog.setAttribute('role', 'alertdialog');
      dialog.setAttribute('aria-modal', 'true');
      dialog.setAttribute('aria-labelledby', 'gcLrWarning');
      dialog.setAttribute('aria-describedby', 'gcLrDetails gcLrQuestion');
      dialog.innerHTML = '<div class="gc-lr-panel"><h2 id="gcLrWarning"></h2>'
        + '<div id="gcLrDetails"><p class="gc-lr-number"><span>ژمارەی پارسێل</span><bdi dir="ltr" translate="no"></bdi></p>'
        + '<div class="gc-lr-pair"><div><span class="gc-lr-source"></span><bdi translate="no"></bdi></div>'
        + '<div><span>کڕیاری هەڵبژێردراو</span><bdi translate="no"></bdi></div></div></div>'
        + '<p class="gc-lr-unknown">دڵنیابە ئەمە ژمارەی گەیاندنە، ژمارەی داواکاری یان کاڵا نییە.</p>'
        + '<p id="gcLrQuestion"></p><div class="gc-lr-choices">'
        + '<button type="button" data-decision="skip" autofocus></button>'
        + '<button type="button" data-decision="retry">دووبارە سکان بکە</button>'
        + '<button type="button" data-decision="accept"></button></div></div>';
      const $ = s => dialog.querySelector(s);
      $('#gcLrWarning').textContent = warningTitles[reason];
      $('.gc-lr-number').hidden = !tracking;
      $('.gc-lr-number bdi').textContent = tracking || '';
      $('.gc-lr-source').textContent = prealert ? 'تۆماری پێشوەختە' : 'کۆدی سەر لیبڵ';
      $('.gc-lr-pair div:first-child bdi').textContent = check.codes.join(' / ') || prealert?.name || '—';
      $('.gc-lr-pair div:last-child bdi').textContent = chosen;
      $('.gc-lr-unknown').hidden = !unknown;
      $('#gcLrQuestion').textContent = 'دڵنیایت دەتەوێت ئەم پارسێلە بۆ ' + chosen + ' تۆمار بکەیت؟';
      $('[data-decision="skip"]').textContent = prealert ? 'دواتر بڕیار دەدەم' : 'تێپەڕاندن';
      $('[data-decision="retry"]').hidden = !retry || Boolean(prealert);
      $('[data-decision="accept"]').textContent = 'بەڵێ، بۆ ' + chosen;
      const previous = doc.activeElement;
      function finish(answer) {
        if (reviewing !== dialog) return;
        reviewing = null;
        observer.disconnect();
        doc.removeEventListener('keydown', escape, true);
        dialog.close?.();
        dialog.remove();
        if (previous?.isConnected) previous.focus({ preventScroll: true });
        resolve(answer);
      }
      function escape(event) {
        if (event.key !== 'Escape') return;
        event.preventDefault(); event.stopImmediatePropagation(); finish('skip');
      }
      const observer = new MutationObserver(() => {
        if (!dialog.isConnected || !anchor.isConnected) finish('skip');
      });
      dialog.addEventListener('click', event => {
        const button = event.target.closest('button[data-decision]');
        if (button && !button.hidden) finish(button.dataset.decision);
      });
      dialog.addEventListener('cancel', event => { event.preventDefault(); finish('skip'); });
      dialog.addEventListener('close', () => finish('skip'));
      reviewing = dialog;
      doc.body.appendChild(dialog);
      observer.observe(doc.body, { childList: true, subtree: true });
      doc.addEventListener('keydown', escape, true);
      if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open', '');
      $('[data-decision="skip"]').focus({ preventScroll: true });
      onWarn?.();
    }));
    reviewTail = next.catch(() => 'skip');
    return next;
  }

  // ---------- live camera: many cartons in a row ----------
  // The camera stays open and every new code is handed to onCode once, so a
  // customer with 150 cartons is scanned carton after carton without taking a
  // photo of each. Our stickers (QR or CODE128 with a fixed shape) count on the
  // first read. Linear waybills need two matching reads to reduce the risk
  // of a damaged bar registering the wrong number.
  let liveOpen = null;
  function liveFormats(lib) {
    const F = (lib && lib.BarcodeFormat) || {};
    return Object.values(F).filter(v => typeof v === 'number');
  }
  async function nativeDetector() {
    const BD = root.BarcodeDetector;
    if (typeof BD !== 'function') return null;
    try {
      const have = await BD.getSupportedFormats();
      const formats = have.filter(f => f && f !== 'unknown');
      return formats.length ? new BD({ formats }) : null;
    } catch { return null; }
  }
  function cameraError(e) {
    const name = e && e.name;
    if (name === 'SecurityError') return new Error('camera_restricted');
    if (name === 'NotAllowedError') return new Error('camera_denied');
    if (name === 'NotReadableError' || name === 'AbortError') return new Error('camera_busy');
    return new Error('camera_unavailable');
  }

  async function live({ onCode, onClose, parcels = false, capture = false, customerOnly = false, onManual, onOther, title = 'سکانی بەردەوام', hint = 'کامێرا بگرە سەر ستیکەر یان بارکۆدی کارتۆن.' } = {}) {
    if (liveOpen) throw new Error('camera_busy');
    if (!root.navigator || !root.navigator.mediaDevices || typeof root.navigator.mediaDevices.getUserMedia !== 'function') throw new Error('camera_unavailable');
    const el = doc.createElement('div');
    el.className = 'gc-lr-live';
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', title);
    el.innerHTML = '<div class="gc-lr-live-top"><b class="gc-lr-live-title"></b><span class="gc-lr-live-count" aria-live="polite"></span>'
      + '<button type="button" class="btn gc-lr-torch" hidden aria-pressed="false">🔦</button><button type="button" class="btn primary gc-lr-done">کۆتایی سکان</button></div>'
      + '<div class="gc-lr-live-view"><video playsinline muted autoplay></video><i class="gc-lr-live-frame" aria-hidden="true"></i><p class="gc-lr-live-hint"></p></div>'
      + '<div class="gc-lr-live-status" aria-live="polite"></div>';
    el.querySelector('.gc-lr-live-title').textContent = title;
    const hintEl = el.querySelector('.gc-lr-live-hint');
    hintEl.textContent = 'کامێرا دەکرێتەوە…';
    const video = el.querySelector('video'), frame = el.querySelector('.gc-lr-live-frame');
    const statusEl = el.querySelector('.gc-lr-live-status'), countEl = el.querySelector('.gc-lr-live-count');
    const torchBtn = el.querySelector('.gc-lr-torch');
    if (onManual) {
      const manual = doc.createElement('button');
      manual.type = 'button'; manual.className = 'btn'; manual.id = 'manualScan';
      manual.textContent = 'دابینکردنی دستی';
      manual.addEventListener('click', () => { stop(); onManual(); });
      torchBtn.before(manual);
    }
    doc.body.appendChild(el);

    let stopped = false, timer = 0, stream = null, track = null, torchOn = false, frameNo = 0;
    let detector = null, decoder = null, zx = null, zxLib = null, resumeAt = 0;
    const sent = new Set();          // codes handed to onCode in this session
    const declined = new Map();      // skipped while visible, eligible again after leaving the frame
    const lastSeen = new Map();      // code → when it was last in view
    let firstRead = null;            // linear codes need two matching exposures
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
    const setHint = text => {
      if (hintEl.textContent !== (root.GCLocale?.text(text) || text)) hintEl.textContent = text;
    };
    async function take(symbol) {
      const { code, format } = symbol;
      const now = Date.now();
      if (declined.has(code)) {
        const last = declined.get(code);
        declined.set(code, now);
        if (now - last < 1500) return;
        declined.delete(code);
      }
      if (sent.has(code)) {
        const last = lastSeen.get(code) || 0;
        lastSeen.set(code, now);
        if (now - last > 2500) { flash('again'); setHint(code + ' — پێشتر لەم سکانەدا خوێندراوەتەوە.'); }
        return;
      }
      const strong = STICKER_RE.test(code) || /^(?:qr_code|data_matrix|aztec|pdf417|microqr|rmqr)/.test(format);
      if (!strong && (firstRead?.code !== code || now - firstRead.at > 1500)) {
        firstRead = { code, at: now };
        return;
      }
      firstRead = null;
      const info = { ...symbol, anchor: el };
      const secondary = symbol.rank <= 2;
      if ((parcels && !secondary) || (customerOnly && !symbol.gcCodes.length && !parseSticker(code))) {
        setHint('کۆدی GC لەسەر لیبڵ دەخوێنرێتەوە…');
        Object.assign(info, await readLiveCustomer(canvas, symbol));
        await reviewTail;
      }
      if (stopped || doc.hidden || !el.isConnected) return;
      // A caller needing evidence can copy this exact frame before returning.
      if (capture) info.image = canvas;
      let wanted;
      try { wanted = onCode ? await onCode(code, info) : true; }
      catch { wanted = 'retry'; }
      if (stopped) return;
      if (wanted === 'retry') {
        resumeAt = Date.now() + 600;
        setHint('هەموو لیبڵەکە لە چوارچێوەکەدا دابنێ و دووبارە سکان بکە.');
        return;
      }
      if (wanted === false || wanted === 'skip') {
        declined.set(code, Date.now());
        if (!secondary) { flash('again'); setHint('تۆمار نەکرا. پارسێلی دواتر پیشان بدە.'); }
        return;
      }
      sent.add(code); lastSeen.set(code, Date.now());
      flash('hit');
      setHint(hint);
      try { root.navigator.vibrate?.(35); } catch { /* no vibration */ }
    }
    async function jsFallback() {
      if (zx || stopped) return;
      const lib = await loadZXing();
      zxLib = lib;
      const formats = liveFormats(lib);
      zx = new lib.BrowserMultiFormatReader(formats.length ? new Map([[2, formats]]) : undefined);
    }
    async function decodeFrame() {
      // Freeze before *any* async detector. A bag can be replaced while a
      // detector or OCR is busy. Do not take the GC from a subsequent frame.
      const W = video.videoWidth, H = video.videoHeight;
      const scale = Math.min(1, (parcels || customerOnly || capture ? 1920 : 1440) / Math.max(W, H));
      const w = Math.round(W * scale), h = Math.round(H * scale);
      if (!w || !h) return;
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      g.drawImage(video, 0, 0, w, h);
      const thorough = ++frameNo % 3 === 0 || Boolean(firstRead);
      let results = [];
      if (decoder) {
        try {
          const scan = !thorough && Math.max(w, h) > 1440 ? canvasOf(canvas, { maxSide: 1440 }) : canvas;
          results = await decoder.decode(scan, thorough);
        } catch { decoder = null; await jsFallback().catch(() => {}); }
      }
      if (detector && (!results.length || (parcels && !results.some(b => carrierOf(b.rawValue))))) {
        try {
          const found = await deadline(detector.detect(canvas), 900, 'detector_timeout');
          results.push(...found.map(b => ({ rawValue: b.rawValue, format: b.format,
            corners: b.cornerPoints?.map(p => [p.x / w, p.y / h]) })));
        } catch { detector = null; if (!decoder) await jsFallback(); }
      }
      if (!decoder && zx && !results.some(b => carrierOf(b.rawValue))) {
        try {
          const crop = frameNo % 2 ? [0.08, 0.19, 0.84, 0.62] : [0, 0, 1, 1];
          const r = zx.decodeFromCanvas(canvasOf(canvas, { crop, maxSide: 1280 }));
          if (r) {
            const format = r.getBarcodeFormat ? r.getBarcodeFormat() : r.format;
            results.push({ rawValue: r.getText ? r.getText() : r.text, format: zxLib.BarcodeFormat?.[format] || format });
          }
        } catch { /* no extra code, keep any native results */ }
      }
      if (stopped || reviewing || doc.hidden) return;
      const symbol = selectBarcode(results, parcels);
      if (symbol.multiple) {
        firstRead = null;
        setHint('زیاتر لە یەک ژمارەی گەیاندن هەیە. تەنها یەک پارسێل پیشان بدە.');
        return;
      }
      if (symbol.other.length && onOther) onOther(symbol.other);
      if (!symbol.code) {
        if (firstRead && Date.now() - firstRead.at > 1500) firstRead = null;
        if (symbol.gcCodes.length === 1 && !parcels) {
          await take({ code: symbol.gcCodes[0], format: 'qr_code', gcCodes: symbol.gcCodes });
        } else if (symbol.gcCodes.length) setHint('بارکۆد و کۆدی GC پێکەوە پیشان بدە.');
        return;
      }
      await take(symbol);
    }
    async function tick() {
      if (stopped) return;
      const t0 = Date.now();
      if (!reviewing && !doc.hidden && t0 >= resumeAt && video.readyState >= 2 && video.videoWidth) {
        try { await decodeFrame(); } catch { /* skip an unreadable exposure */ }
      }
      if (!stopped) timer = setTimeout(tick, Math.max(20, 95 - (Date.now() - t0)));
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
          video: { facingMode: { ideal: 'environment' }, width: { ideal: parcels ? 1920 : 1280 }, height: { ideal: parcels ? 1080 : 720 } },
        });
      } catch (e) { throw cameraError(e); }
      if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
      track = stream.getVideoTracks()[0] || null;
      video.muted = true;
      video.playsInline = true;
      // A live track can start without the video receiving its first
      // frame, particularly on WebKit when reopening the camera. Rebind
      // the same track without requesting permission or a new stream.
      for (let attempt = 0; attempt < 3; attempt++) {
        video.srcObject = stream;
        try {
          await deadline(video.play(), [2200, 2300, 3500][attempt], 'no_frame');
          break;
        } catch (err) {
          if (stopped || video.readyState >= 2) break;
          if (err.message !== 'no_frame' || track?.readyState !== 'live' || attempt === 2) throw cameraError(err);
          video.pause();
          video.srcObject = null;
          video.load();
        }
      }
      if (stopped) return;
      const caps = (track && typeof track.getCapabilities === 'function' && track.getCapabilities()) || {};
      if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
      torchBtn.hidden = !caps.torch;
      if (caps.torch && torchOn) track.applyConstraints({ advanced: [{ torch: true }] }).catch(() => {});
      track && track.addEventListener('ended', () => { if (!stopped) hintEl.textContent = 'کامێرا وەستا. «تەواو» دابگرە و دووبارە بیکەرەوە.'; });
      hintEl.textContent = hint;
    }
    function onKey(e) {
      if (reviewing || e.key !== 'Escape') return;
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
      video.pause();
      video.srcObject = null;
      el.remove();
      doc.removeEventListener('keydown', onKey, true);
      doc.removeEventListener('visibilitychange', onVisible);
      root.removeEventListener('pagehide', stop);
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
    root.addEventListener('pagehide', stop);
    liveOpen = ctl;

    try {
      const warming = Promise.resolve().then(getDecoder).then(engine => { decoder = engine; }, () => {});
      if (parcels || customerOnly) getWorker().then(releaseWorkerLater, () => {});
      const [native] = await Promise.all([deadline(nativeDetector(), 1500, 'detector_timeout').catch(() => null), start()]);
      detector = native;
      if (!detector) {
        // On a slow connection a small JS fallback may be ready first.
        await deadline(warming, 2000, 'warming').catch(() => {});
        if (!decoder) await jsFallback().catch(async err => {
          await warming;
          if (!decoder) throw err;
        });
      } else {
        warming.then(() => { if (!decoder) jsFallback().catch(() => {}); });
      }
    } catch (e) {
      stop();
      throw e && /^camera_/.test(e.message) ? e : new Error('label_reader_unavailable');
    }
    if (!stopped) timer = setTimeout(tick, 0);
    return ctl;
  }

  api.confirmCustomer = confirmCustomer;
  api.read = read;
  api.scan = scan;
  api.live = live;
  root.gcLabelReader = api;
})(typeof window !== 'undefined' ? window : null);
