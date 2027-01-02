/* Globall Cloud — courier label reader (Staff Console · loads).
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
 *                       { setStatus(html, tone), setCount(text, pendingCode), forget(code), stop() };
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
    const t = westernDigits(v).normalize('NFKC').toUpperCase().replace(/[\s\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]+/g, '');
    return TRACKING.test(t) ? t : '';
  }

  // Two complete Dubai labels can reach a keyboard wedge before its idle
  // timer fires. Never infer an owner, split the run or book it as one ID.
  // Limit the test to whole, recognisable labels, not arbitrary long IDs.
  const joinedWaybills = code => /^(?:JT[A-Z]?\d{9,13}|(?:49|50)\d{12}|(?:YT|SF|JJ?D)\d{10,18}|1Z[A-Z0-9]{16}){2,}$/.test(code);
  // Internal customer, carton and shelf codes keep their own scan paths.
  const internalCode = code => /^(?:GCN?[-_]|GC[0-9]+$|GCBIN)/.test(code);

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
    if (joinedWaybills(t)) return '';
    for (const [byNumber, , name] of CARRIERS) if (byNumber && t && byNumber.test(t)) return name;
    for (const [, byText, name] of CARRIERS) if (byText.test(up)) return name;
    return '';
  }

  // Arabic-Indic and Persian digits (٣٧٠, ۳۷۰), as typed on Kurdish and Arabic phones.
  const EASTERN_DIGITS = /[\u0660-\u0669\u06F0-\u06F9]/g;
  const westernDigits = (s) => String(s == null ? '' : s).replace(EASTERN_DIGITS, (c) => String(c.charCodeAt(0) & 0xF));

  // Mobile keyboards and print engines use several different hyphens.
  const gcText = value => westernDigits(value).normalize('NFKC')
    .replace(/[\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]/g, '').replace(/[‐‑‒–—−]/g, '-');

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
    new RegExp('(?:^|[^A-Z0-9])(\\d{3,4})[ \\t]{0,2}' + SEP + 'GC(?![A-Z0-9])', 'gi'),                  // number first
  ];
  function parseLabel(text) {
    const src = gcText(text);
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
  // The Erbil delivery label and its QR both encode this carton identifier.
  // A short, numeric B batch is also printed on older intercity consignments.
  const DELIVERY_STICKER_RE = /^(GC-([1-9]\d{0,7}))-(B(?:[0-9A-F]{10}|\d{2,6}))-C(?!000)(\d{3})$/;
  function parseSticker(code) {
    const value = cleanTracking(code);
    const m = STICKER_RE.exec(value) || DELIVERY_STICKER_RE.exec(value);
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
    const waybill = /\b(?:INVOICE\s*(?:NUMBER|NO\.?|#)|WAYBILL|AWB|TRACKING(?:\s*(?:NUMBER|NO\.?))?)[ \t:#-]*(49\d{11,14}|50\d{12})(?![A-Z0-9])/.exec(up);
    if (waybill) return waybill[1];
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
    const m = /^(?:GC[\s_-]*)?0*([1-9]\d{0,7})$/i.exec(gcText(value).trim());
    return m ? 'GC-' + m[1] : '';
  }
  function gcEvidence(text, parsed = parseLabel(text)) {
    const raw = gcText(text);
    const exact = [...raw.matchAll(/(?:^|[^A-Z0-9])GC[ \t]*[-_]?[ \t]*([1-9]\d{1,7})(?![A-Z0-9])/gi)]
      .map(m => 'GC-' + m[1]);
    const codes = [...new Set([...exact, ...parsed.gc, ...parsed.loose])];
    return { codes, certain: codes.length === 1 && exact.includes(codes[0]) };
  }
  // A slanted last digit may sit just beyond the OCR word box. Tesseract
  // can still report high confidence in that shorter code. A vertical ink
  // stroke beside the word warrants review, never guessing the missing digit.
  function adjacentInk(area, box) {
    const { bytes, width, height } = area;
    if (!bytes) return false;
    const h = box.y1 - box.y0;
    const end = Math.min(width, box.x1 + Math.max(3, Math.ceil(h * 0.24)));
    const offset = bytes.length - width * height; // skip PGM header
    let prev = false;
    for (let x = box.x1; x < end; x++) {
      let dark = 0;
      for (let y = box.y0; y < box.y1; y++) {
        if (bytes[offset + y * width + x] < 140) dark++;
      }
      const stroke = dark >= Math.max(3, h * 0.35);
      if (stroke && prev) return true;
      prev = stroke;
    }
    return false;
  }
  // OCR may return "[GC-244]," as one word, or "GC", "-", "244" as
  // separate words. Only literal letters and digits on one line can verify
  // the code. A name, a guessed digit or a number from another column cannot.
  function printConfidence(data, code, area) {
    let best = 0;
    const lines = (data?.blocks || []).flatMap(b => (b.paragraphs || []).flatMap(p => p.lines || []));
    for (const { words = [] } of lines) {
      const tokens = words.map(word => gcText(word.text).trim());
      for (let i = 0; i < words.length; i++) {
        if (!/GC/i.test(tokens[i])) continue;
        for (let j = i; j < words.length && j < i + 3; j++) {
          const text = tokens.slice(i, j + 1).join(' ');
          const exact = /^[([{<"'“‘«#]*GC[ \t]*[-_]?[ \t]*([1-9]\d{1,7})[)\]}>"'”’».,:;،؛]*$/i.exec(text);
          if (!exact || 'GC-' + exact[1] !== code) continue;
          const first = words[i].bbox, last = words[j].bbox;
          if (!first || !last) continue;
          const height = Math.max(first.y1 - first.y0, last.y1 - last.y0);
          const margin = Math.max(2, height * 0.12);
          // GC-2441 must not turn into GC-244 at a crop or word boundary.
          if (height <= 0 || first.x0 <= margin || last.x1 >= area.width - margin
              || Math.min(first.y0, last.y0) <= 1 || Math.max(first.y1, last.y1) >= area.height - 1) continue;
          if (i !== j && (last.x0 <= first.x0 || last.x0 - first.x1 > height * 2
              || first.y1 <= last.y0 || first.y0 >= last.y1)) continue;
          const next = words[j + 1];
          if (next && /^\d/.test(tokens[j + 1]) && (!next.bbox || next.bbox.x0 - last.x1 < height * 0.7)) continue;
          if (adjacentInk(area, last)) continue;
          const score = Math.min(words[i].confidence, words[j].confidence);
          if (Number.isFinite(score)) best = Math.max(best, score);
        }
      }
    }
    return best;
  }

  // Keep the evidence within a single parcel. A clear code needs one pass.
  // For less distinct print require two complete, consistent readings from
  // different crops or exposures. A repeat of a fuzzy guess is never enough.
  function printEvidence() {
    const seen = new Map(), clear = new Set();
    function observe(data, area, evidence) {
      if (!evidence.certain) return;
      const code = evidence.codes[0];
      const score = printConfidence(data, code, area);
      if (score < 50) return;
      const size = area.width + 'x' + area.height;
      if (score >= 65 || (seen.has(code) && seen.get(code) !== size)) clear.add(code);
      seen.set(code, size);
    }
    return { observe, clear, seen };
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

  // GTIN-14 product codes and 18-digit SSCCs use the same check digit.
  const validCheckDigit = digits => [...digits].reduce((sum, ch, i) => sum + Number(ch) * (i % 2 ? 1 : 3), 0) % 10 === 0;
  // These 14-digit waybills have no reliable carrier name. Only recognize
  // a plain Code 128, never a shop QR, GS1 payload or plausible GTIN-14.
  function isNumericWaybill(code, format, gs1) {
    return !gs1 && format === 'code_128' && /^50\d{12}$/.test(code) && !validCheckDigit(code);
  }

  // A QR may contain a waybill and a GC, a customer code alone, or just an
  // order reference. Parse labelled fields as data. Never open a scanned URL.
  function withCustomers(code, values) {
    const gcCodes = [...new Set(values.map(customerCode).filter(Boolean))];
    return { code, gc: gcCodes.length === 1 ? gcCodes[0] : '', gcCodes };
  }
  function labelledWaybills(values, owners) {
    const codes = [...new Set(values.map(cleanTracking).filter(Boolean))];
    if (codes.length > 1 || joinedWaybills(codes[0])) return { multiple: true };
    return withCustomers(codes[0] || '', owners);
  }
  function payload(value, gs1 = false) {
    const raw = westernDigits(value).normalize('NFKC').trim();
    if (!raw || raw.length > 2048) return {};
    if (/^GCBIN:/i.test(raw)) return {}; // A shelf label is never a parcel or customer.
    const direct = cleanTracking(raw);
    if (joinedWaybills(direct)) return { multiple: true };
    const sticker = parseSticker(direct);
    if (sticker) return { code: direct, gc: sticker.gc, sticker: true };
    if (/^GC[\s_–—−-]*\d+$/i.test(raw)) return { gc: customerCode(raw) };
    // AI 00 identifies an 18-digit SSCC. A plain 20-digit courier number
    // may also start with 00. Only remove the prefix in a GS1 payload.
    const serial = gs1 ? /^00(\d{18})(?:\x1d|$)/.exec(raw)
      : /^(?:\](?:C1|d2|Q3)00|\(00\))(\d{18})$/i.exec(raw);
    if (serial) {
      return { code: serial[1], sscc: validCheckDigit(serial[1]) };
    }
    // MaxiCode / PDF417 transport envelopes. Extract only an identifiable
    // carrier number, never join phone or destination fields into a waybill.
    if (/^\[\)>\x1e/.test(raw)) {
      const fields = raw.split(/[\x1d\x1e\x04]/);
      const numbers = fields.filter(f => /^[A-Z]/i.test(f) && (carrierOf(f) || joinedWaybills(cleanTracking(f))));
      return labelledWaybills(numbers, fields.filter(f => /^GC[-\s]?\d+$/i.test(f)));
    }
    let fields;
    if (raw.startsWith('{')) {
      try { fields = Object.entries(JSON.parse(raw)); } catch { return {}; }
    } else if (/^https?:/i.test(raw)) {
      try { fields = [...new URL(raw).searchParams]; } catch { return {}; }
    }
    if (fields) {
      const numbers = [], owners = [];
      for (const [key, v] of fields) {
        if (typeof v !== 'string' && !Number.isSafeInteger(v)) continue;
        const k = key.toLowerCase().replace(/[\s_-]/g, '');
        if (/^(?:tracking|waybill|awb|parcel)(?:number|no|id)?$/.test(k)) numbers.push(v);
        if (/^(?:gccode|gc|customercode)$/.test(k)) owners.push(v);
      }
      return labelledWaybills(numbers, owners);
    }
    const numbers = [...raw.matchAll(/(?:^|[\s,;|])(?:tracking|waybill|awb|parcel)(?:[ _-]?(?:number|no|id))?[\s:=#]+([A-Z0-9._/-]{4,60})(?=$|[\s,;|])/gi)].map(m => m[1]);
    const matches = [...raw.matchAll(/(?:^|[\s,;|])GC[\s_–—−-]*([1-9]\d{1,7})(?=$|[\s,;|])/gi)];
    if (matches.length || numbers.length) {
      const rest = matches.reduce((s, match) => s.replace(match[0], ' '), raw).replace(/^[\s,;|]+|[\s,;|]+$/g, '');
      if (!numbers.length && /^[A-Z0-9._/-]+$/i.test(rest)) numbers.push(rest);
      return labelledWaybills(numbers, matches.map(match => match[1]));
    }
    return { code: /\s/.test(raw) && !carrierOf(direct) ? '' : direct };
  }

  // Rank once per exposure, including duplicates at opposite ends of the
  // label. Two different courier numbers must be separated before intake.
  function selectBarcode(symbols, parcels = false) {
    const codes = new Map(), gcCodes = new Set();
    let ambiguous = false;
    for (const b of symbols) {
      const format = formatName(b.format);
      // Codabar A–D start and stop guards are not part of its payload.
      let value = b.rawValue;
      if (format === 'codabar' && /^[A-D][0-9$:/.+-]+[A-D]$/i.test(value)) value = value.slice(1, -1);
      const { code, gc, gcCodes: owners, sticker, sscc, multiple } = payload(value, b.gs1);
      if (multiple) ambiguous = true;
      if (gc) gcCodes.add(gc);
      owners?.forEach(owner => gcCodes.add(owner));
      if (!code) continue;
      const numericWaybill = isNumericWaybill(code, format, b.gs1) && cleanTracking(value) === code;
      const rank = sticker ? (parcels ? 1 : 7) : isShopOrder(code) ? 1 : retailFormat(format) ? 2
        : carrierOf(code) ? 6 : sscc || numericWaybill ? 5 : 3;
      const angle = Number(b.orientation) || 0;
      const rotate = (4 - Math.round(angle / 90)) & 3;
      const prev = codes.get(code);
      if (!prev || rank > prev.rank) codes.set(code, { code, rank, rotate, corners: b.corners, format, sscc: Boolean(sscc), numericWaybill });
    }
    const sorted = [...codes.values()].sort((a, b) => b.rank - a.rank);
    const top = sorted[0];
    return { ...top, regions: symbols.map(b => b.corners).filter(Boolean), gcCodes: [...gcCodes], multiple: ambiguous || sorted.filter(x => x.rank >= 5).length > 1,
      other: sorted.slice(1).filter(x => x.rank < 5) };
  }

  // Fixed sampling grid for the separator above a J&T recipient. Only
  // geometry is reused between frames, never camera data or recognized text.
  const RULE = { width: 320, height: 206, stride: 8, samples: 39, rise: 48, range: 54 };
  let ruleOffsets;
  function recipientRule(px) {
    const { width, height, stride, samples, rise: limit, range } = RULE;
    if (!ruleOffsets) {
      ruleOffsets = new Int16Array((limit * 2 + 1) * samples);
      let i = 0;
      for (let rise = -limit; rise <= limit; rise++) {
        for (let x = stride; x < width; x += stride) {
          ruleOffsets[i++] = Math.round(rise * (2 * x / width - 1)) * samples + x / stride - 1;
        }
      }
    }
    // Only the sampled columns contribute to a score. Calculate contrast
    // and its three-row maximum once, instead of for every possible tilt.
    const peaks = new Uint8Array(height * samples);
    const gap = 6 * width * 4;
    for (let y = 6; y < height - 6; y++) {
      let index = y * samples;
      for (let x = stride; x < width; x += stride, index++) {
        const p = (y * width + x) * 4 + 1;
        const d = Math.min(px[p - gap], px[p + gap]) - px[p];
        if (d <= 25) continue;
        const contrast = Math.min(d, 120);
        peaks[index - samples] = Math.max(peaks[index - samples], contrast);
        peaks[index] = Math.max(peaks[index], contrast);
        peaks[index + samples] = contrast;
      }
    }
    // Preserve the scan order so tied scores choose the same row and angle.
    let score = 0, row = height / 2, rise = 0;
    for (let y = height / 2 - range; y <= height / 2 + range; y++) {
      const base = y * samples;
      let i = 0;
      for (let r = -limit; r <= limit; r++) {
        let sum = 0;
        const end = i + samples;
        while (i < end) sum += peaks[base + ruleOffsets[i++]];
        if (sum > score) { score = sum; row = y; rise = r; }
      }
    }
    return { score, row, rise };
  }

  const api = { parseLabel, cleanTracking, joinedWaybills, internalCode, carrierOf, parseSticker, trackingFromText, isShopOrder,
    customerCode, customerCheck, gcEvidence, selectBarcode, payload, retailFormat };

  // Node (unit tests) stops here: everything below needs a browser.
  if (typeof module === 'object' && module.exports) { module.exports = { ...api, printEvidence, recipientRule }; return; }
  if (!root || !root.document) return;
  const doc = root.document;

  // ---------- lazy library loading ----------
  const loading = {};
  function loadScript(src, globalName) {
    if (root[globalName]) return Promise.resolve(root[globalName]);
    if (loading[src]) return loading[src];
    loading[src] = new Promise((resolve, reject) => {
      const s = doc.createElement('script');
      if (src === ZXING_SRC) s.integrity = 'sha384-HRtzk9lZgkbSgvUyQrnfC/GxiXZgwaNyD7hC9wcXlsBpDhkS80ISl73juef2FRuf';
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
  let hasModel = false;
  const modelFlag = 'gc-ocr-eng-7-ready';
  function canPrepare() {
    const connection = root.navigator?.connection;
    return !doc.hidden && root.navigator?.onLine !== false && !connection?.saveData &&
      !/^(slow-)?2g$/.test(connection?.effectiveType || '');
  }
  function firstModelLoad() {
    if (hasModel || !canPrepare()) return false;
    // A public model version hint only. Storage restrictions or a stale
    // hint just select Tesseract's regular, offline-capable loader.
    try { return root.localStorage.getItem(modelFlag) !== '1'; } catch { return false; }
  }
  function getWorker() {
    clearTimeout(idleTimer);
    if (!workerPromise) {
      const starting = loadTesseract().then(async T => {
        const open = workerPath => T.createWorker('eng', 1, {
          workerPath,
          corePath: TESS_DIR + (simdSupported() ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js'),
          langPath: TESS_DIR.replace(/\/$/, ''),
          workerBlobURL: false,
          gzip: true,
          errorHandler: () => {},
        });
        if (firstModelLoad()) {
          try { return await open('/vendor/tesseract-7.0.0/gc-ocr-worker-20261220.js?v=20261220-model-1'); }
          catch { /* An older deployment may not have the startup worker yet. */ }
        }
        return open(TESS_DIR + 'worker.min.js');
      });
      starting.then(() => {
        hasModel = true;
        try { root.localStorage.setItem(modelFlag, '1'); } catch { /* private browsing */ }
      }, () => {});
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
  function canvasOf(bmp, { crop = [0, 0, 1, 1], maxSide = MAX_SIDE, rotate = 0, enlarge = 1, tilt = 0 } = {}) {
    const W = bmp.width, H = bmp.height, turn = ((rotate | 0) % 4 + 4) % 4;
    const [cx, cy, cw, ch] = cropOnPhoto(crop, turn);
    const sx = cx * W, sy = cy * H, sw = cw * W, sh = ch * H;
    const scale = Math.min(enlarge, maxSide / Math.max(sw, sh));
    const w = Math.max(1, Math.round(sw * scale)), h = Math.max(1, Math.round(sh * scale));
    const c = doc.createElement('canvas');
    c.width = turn % 2 ? h : w; c.height = turn % 2 ? w : h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    if (tilt && !turn) {
      // The masked view is already upright. Project just the requested
      // strip, about the centre of the full frame, into its final size.
      // A wider retry always has the untouched source pixels available.
      g.fillStyle = '#fff';
      g.fillRect(0, 0, w, h);
      g.scale(w / sw, h / sh);
      g.translate(W / 2 - sx, H / 2 - sy);
      g.rotate(-tilt);
      g.drawImage(bmp, -W / 2, -H / 2);
      return c;
    }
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
    // The first pass for an isolated recipient line is already a canvas
    // at the requested size. Keep it intact for a possible larger retry.
    const direct = !options.crop && !options.rotate && !options.tilt && (options.enlarge || enlarge) === 1
      && image.getContext && Math.max(image.width,image.height) <= (options.maxSide || MAX_SIDE);
    const c = direct ? image : canvasOf(image, { enlarge, ...options });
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
    const { width: pixelsWide, height } = c;
    if (!direct) c.width = 0; // Release the backing store promptly on phones during long batches.
    return { bytes, width: pixelsWide, height };
  }

  // ---------- barcode ----------
  // One small local worker per tab. There is never a backlog of camera
  // frames. On old phones or a failed load the JS decoder still works.
  let barcodeWorker = null, sequence = 0, barcodeIdle = 0;
  function getDecoder() {
    clearTimeout(barcodeIdle);
    barcodeIdle = setTimeout(() => barcodeWorker?.close(), WORKER_IDLE_MS);
    if (barcodeWorker) return barcodeWorker.ready;
    const worker = new Worker('/gc-barcode-worker-20261218.js?v=20261220-quick-1');
    const jobs = new Map();
    const decoder = { ready: null, decode, close, closed: false };
    barcodeWorker = decoder;
    let started, fail;
    decoder.ready = new Promise((resolve, reject) => { started = resolve; fail = reject; });
    const timer = setTimeout(close, 12000);
    function close() {
      if (decoder.closed) return;
      decoder.closed = true;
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
    function decode(canvas, thorough = true, probe = false) {
      // A phone can leave the camera open beyond the worker idle timer.
      if (decoder.closed) return getDecoder().then(engine => engine.decode(canvas, thorough, probe));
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
        worker.postMessage({ id, pixels, width, height, thorough, probe }, [pixels.buffer]);
      });
    }
    return decoder.ready;
  }

  // Start the same two local workers while a staff member is setting up
  // a scan. No camera permission, frames or receipt data are involved.
  // Avoid speculative requests on metered/saver or very slow networks.
  function prepare({ print = false } = {}) {
    if (!canPrepare()) return;
    try { getDecoder().catch(() => {}); } catch { /* the normal scanner has fallbacks */ }
    if (print) getWorker().then(releaseWorkerLater, () => {});
  }

  // A sideways or sloping long barcode may have no scan line that
  // crosses every bar. Estimate the direction only after a missed read.
  // Project the strongest Sobel edges onto a 90-degree period, so both
  // the label's horizontal rules and its vertical bars agree on the tilt.
  function labelAngle(image) {
    const small = canvasOf(image, { maxSide: 800 });
    const { width, height } = small, stride = width * 4;
    const px = small.getContext('2d').getImageData(0, 0, width, height).data;
    small.width = 0;
    let cos = 0, sin = 0, total = 0;
    for (let y = 1; y < height - 1; y += 3) {
      for (let i = y * stride + 5; i < (y + 1) * stride - 4; i += 12) {
        const top = i - stride, bottom = i + stride;
        const a = px[bottom + 4] - px[top - 4], b = px[top + 4] - px[bottom - 4];
        const dx = a + b + 2 * (px[i + 4] - px[i - 4]);
        const dy = a - b + 2 * (px[bottom] - px[top]);
        const mag = dx * dx + dy * dy;
        if (mag < 16000) continue;
        const x = dx * dx - dy * dy, z = 2 * dx * dy;
        cos += (x * x - z * z) / mag;
        sin += 2 * x * z / mag;
        total += mag;
      }
    }
    // Ignore blank, mixed-direction and nearly level frames (< 3.5°).
    const angle = Math.atan2(sin, cos) / 4;
    return total > 1e7 && Math.hypot(cos, sin) > total * 0.35 && Math.abs(angle) > 0.06 ? angle : 0;
  }
  async function scanSymbols(decoder, image, parcels, thorough = true) {
    const original = await decoder.decode(image, thorough);
    if (!thorough || (original.length && (!parcels || selectBarcode(original, true).rank >= 5))) return original;
    const angle = labelAngle(image);
    if (!angle) return original;
    const { width: w, height: h } = image;
    const c = Math.cos(angle), s = Math.sin(angle);
    const w2 = w * c + h * Math.abs(s), h2 = h * c + w * Math.abs(s);
    const scale = Math.min(1, MAX_SIDE / Math.max(w2, h2));
    const level = doc.createElement('canvas');
    level.width = Math.ceil(scale * w2); level.height = Math.ceil(scale * h2);
    const ctx = level.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, level.width, level.height);
    ctx.translate(level.width / 2, level.height / 2);
    ctx.rotate(-angle);
    ctx.scale(scale, scale);
    ctx.drawImage(image, -w / 2, -h / 2);
    try {
      const extra = await decoder.decode(level, false);
      // Keep every code and map its corners back to the *same* exposure.
      // OCR, evidence photos and checks for two waybills share one frame.
      for (const b of extra) {
        const corners = b.corners?.map(([x, y]) => {
          const dx = (x - 0.5) * level.width / scale, dy = (y - 0.5) * level.height / scale;
          return [0.5 + (dx * c - dy * s) / w, 0.5 + (dx * s + dy * c) / h];
        });
        original.push({ ...b, corners });
      }
    } catch { /* retain the original symbols if the retry failed */ }
    finally { level.width = 0; }
    return original;
  }
  function decoded(raw, parcels) {
    const b = selectBarcode(raw, parcels);
    if (!b.multiple && !b.code && !b.gcCodes.length) return null;
    return { ...b, tracking: b.code || '', rotate: b.rotate || 0, orderNo: isShopOrder(b.code) };
  }
  async function readBarcode(bmp, report, parcels) {
    report('barcode');
    let candidate = null, image;
    // A different scale can reveal a tracking number while losing the
    // customer QR. Preserve every GC decoded from this photograph.
    const owners = new Set();
    function seen(raw) {
      const next = decoded(raw, parcels);
      for (const code of next?.gcCodes || []) owners.add(code);
      if (next) next.gcCodes = [...owners];
      if (candidate) candidate.gcCodes = [...owners];
      return next;
    }
    try {
      const decoder = await getDecoder();
      image = canvasOf(bmp);
      candidate = seen(await scanSymbols(decoder, image, parcels));
      if (candidate?.multiple || candidate?.rank >= 5) return candidate;
      // The smaller version smooths scratches on the bars.
      if (Math.max(image.width, image.height) > 1200) {
        const scaled = canvasOf(image, { maxSide: 1000 });
        try {
          const small = seen(await decoder.decode(scaled));
          if (small?.multiple) return small;
          if (small && (!candidate || small.rank > (candidate.rank || 0))) candidate = small;
        } finally { scaled.width = 0; }
      }
      if (candidate?.tracking) return candidate;
    } catch { /* JS fallback */ }
    finally { if (image) image.width = 0; }
    const lib = await loadZXing().catch(err => {
      if (candidate) return null;
      throw err;
    });
    if (!lib) return candidate;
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
      let scaled;
      try {
        scaled = canvasOf(bmp, t);
        const r = reader.decodeFromCanvas(scaled);
        const v = r.getBarcodeFormat ? r.getBarcodeFormat() : r.format;
        const b = seen([{ rawValue: r.getText ? r.getText() : r.text, format: lib.BarcodeFormat?.[v] || v }]);
        if (b?.multiple) return b;
        const text = b?.tracking;
        if (!text) continue;
        b.rotate = t.rotate || 0;
        if (ORDER_NO.test(text)) { if (!orderNo) orderNo = b; continue; }
        if (b.rank >= 5) return b;
        if (!candidate || b.rank > (candidate.rank || 0)) candidate = b;
      } catch { /* not found at this size or angle: try the next */ }
      finally { if (scaled) scaled.width = 0; }
    }
    return candidate || orderNo || { tracking: '', rotate: 0 };
  }

  // ---------- GC code ----------
  // Try a recognizable recipient row first, then look across the whole
  // label for other layouts, missing geometry, and rotated photos.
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
  async function readGc(bmp, barcode, verify, report) {
    const { rotate } = barcode;
    const worker = await getWorker();
    // Give photos the same levelled recipient crop as the continuous camera.
    const prepared = hasRecipientRow(barcode) || (barcode.corners?.length === 4 &&
      (carrierOf(barcode.code) === 'IMILE' || barcode.numericWaybill)) ? customerView(bmp, barcode) : null;
    const passes = prepared ? [...prepared.passes, ...OCR_PASSES] : OCR_PASSES;
    const checked = new Map(), strict = [], loose = [], codes = new Set();
    const { observe, clear } = printEvidence();
    let allText = '';
    async function pass(p, turn, stage, step, of) {
      report(stage, step, of);
      let data;
      const area = ocrImage(p.image || bmp, { ...p, rotate: p.image ? 0 : turn });
      try { ({ data } = await deadline(worker.recognize(area.bytes,
        { tessedit_pageseg_mode: p.psm, debug_file: '/dev/null' }, { text: true, blocks: true }), RECOGNIZE_MS, 'ocr_timeout')); }
      catch (err) { dropWorker(); throw err; }
      allText += '\n' + (data && data.text || '');
      // Keep observations independent. A name ending in digits in one
      // pass must not become a second code with the GC in the next pass.
      const found = parseLabel(data?.text);
      const evidence = gcEvidence(data?.text, found);
      evidence.codes.forEach(code => codes.add(code));
      observe(data, area, evidence);
      for (const code of found.gc) if (!strict.includes(code)) strict.push(code);
      for (const code of found.loose) if (!strict.includes(code) && !loose.includes(code)) loose.push(code);
      if (!verify) return;
      // Every new code is checked in one round, the clean and the loose ones together.
      const fresh = [...found.gc, ...found.loose].filter((code) => !checked.has(code));
      // An unambiguous courier number and a clear, single GC can be
      // checked together. Both still need independent server responses.
      const tracking = barcode.rank >= 5 && codes.size === 1 && clear.size === 1 &&
        !barcode.gcCodes?.some(c => !clear.has(c)) ? barcode.tracking : '';
      const results = await Promise.all(fresh.map(code => Promise.resolve(verify(code,
        clear.has(code) ? tracking : '')).catch(() => null)));
      fresh.forEach((code, k) => checked.set(code, results[k] || null));
    }
    function best(candidates, method) {
      const hits = candidates.filter((code) => checked.get(code));
      if (!hits.length) return null;
      hits.sort((a, b) => nameScore(checked.get(b), allText) - nameScore(checked.get(a), allText));
      const customer = checked.get(hits[0]);
      return { gc: hits[0], gcCodes: [...codes], gcCertain: clear.has(hits[0]), gcVerified: true, customer, gcMethod: method, nameMatch: nameScore(customer, allText) > 0, text: allText };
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
      for (let i = 0; i < passes.length; i++) {
        if (passes[i].confirmOnly && (codes.size !== 1 || clear.size)) continue;
        await pass(passes[i], rotate, 'ocr', i + 1, passes.length);
        if (!verify) { if (clear.size) break; continue; }
        const hit = decide(false);
        // A name match alone cannot certify the number. Let the next crop
        // confirm the print before interrupting the operator.
        if (hit?.gcCertain || (hit && codes.size > 1)) return hit;
      }
      // Nothing that looks like a code: the parcel may lie upside down. The
      // barcode already told which axis the label lies on.
      if (barcode.tracking && !strict.length && !loose.length) {
        await pass(TURN_PASS, (rotate + 2) % 4, 'turn', 1, 1);
      }
      const hit = verify ? decide(true) : null;
      if (hit) return hit;
    } finally {
      releaseCrops(prepared);
      releaseWorkerLater();
    }
    const guess = strict[0] || (!verify && loose[0]) || '';
    return { gc: guess, gcCodes: [...codes], gcCertain: clear.has(guess), gcVerified: false, customer: null, gcMethod: !guess ? '' : strict[0] ? 'ocr' : 'ocr-loose', nameMatch: false, text: allText };
  }

  // On long J&T labels the recipient starts under the route heading,
  // separated from the waybill by the whole sender block. Locate that
  // heading's horizontal rule in a small band, in units of barcode width.
  // This works at different zoom levels even when the camera is tilted.
  function recipientLine(view, cx, guide, span) {
    const { width: w, height: h } = RULE, mid = h / 2, scale = 480 / span;
    const scan = doc.createElement('canvas');
    scan.width = w; scan.height = h;
    const g = scan.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
    g.drawImage(view, w / 2 - cx * scale, mid - guide * scale, view.width * scale, view.height * scale);
    const px = g.getImageData(0, 0, w, h).data;
    scan.width = 0;
    const { score, rise, row } = recipientRule(px);
    if (score < RULE.samples * 47) return null;
    const slope = rise * 2 / w, shift = (row - mid) / scale;
    // Straighten just the recipient row at a constant print size. Exclude
    // the rule and the address below it without touching the evidence photo.
    const line = doc.createElement('canvas');
    // The recipient can repeat GC after their name. Read the full row:
    // ending halfway through a second GC-370 produces a false GC-37.
    line.width = 1240; line.height = 109;
    const ctx = line.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, line.width, line.height);
    ctx.translate(620 - slope * 667, -8);
    ctx.rotate(-Math.atan(slope));
    ctx.scale(1000 / span, 1000 / span);
    ctx.drawImage(view, -cx, -guide - shift);
    ctx.resetTransform();
    // The left table border can touch a small lowercase g. Mask only
    // columns extending through most of the row, well beyond letter height.
    const d = ctx.getImageData(0, 0, line.width, line.height).data;
    let edge = -1;
    // Only search the left margin for the table border.
    for (let x = 0; x < 170; x++) {
      let count = 0;
      for (let y = 0; y < line.height; y += 2) if (d[(y * line.width + x) * 4 + 1] < 140) count++;
      if (count > 37) edge = x;
    }
    if (edge >= 0) ctx.fillRect(0, 0, edge + 5, line.height);
    return { image: line, tilt: Math.atan(slope), strong: score >= RULE.samples * 53 };
  }

  function hasRecipientRow(symbol) {
    if (symbol.corners?.length !== 4 || !/^(?:code_|itf|codabar)/.test(symbol.format)) return false;
    // Narrow duplicate bars at the top and bottom use the iMile layout.
    const axis = (symbol.rotate || 0) % 2;
    const longBar = Math.abs(symbol.corners[1][axis] - symbol.corners[0][axis]) > 0.45;
    return carrierOf(symbol.code) === 'J&T' || (symbol.numericWaybill && longBar);
  }
  function recipientPasses(view, corners, tilt) {
    const span = Math.abs(corners[1][0] - corners[0][0]);
    const cx = corners.reduce((s, p) => s + p[0], 0) / 4;
    const cy = corners.reduce((s, p) => s + p[1], 0) / 4;
    const guide = cy - 0.667 * span;
    if (span < 140 || guide < -0.13 * span) return { rows: [], tilt };
    const line = recipientLine(view, cx, guide, span);
    const passes = line ? [{ image: line.image, psm: '7', maxSide: 900 }, { image: line.image, psm: '7', enlarge: 1.35 }] : [];
    // A narrow strip decoded across a slanted barcode may have two
    // horizontal edges. In that case the long rule above the recipient
    // gives a better angle for the rest of the OCR copy of this frame.
    const stripHeight = Math.abs(corners[2][1] + corners[3][1] - corners[0][1] - corners[1][1]) / 2;
    if (line?.strong && stripHeight < span * 0.1 && Math.abs(line.tilt - tilt) > 0.024) tilt = line.tilt;
    // The first row can just be a RECIPIENT heading. Include the next
    // line of print in this pass, with room for the full customer number.
    const { width: w, height: h } = view;
    const x = w / 2 + (cx - w / 2) * Math.cos(tilt) + (cy - h / 2) * Math.sin(tilt);
    const y = h / 2 + (cy - h / 2) * Math.cos(tilt) - (cx - w / 2) * Math.sin(tilt);
    if (y > span * 0.618) {
      const crop = [(x - span * 0.61) / w, (y - span * 0.714) / h, span * 1.22 / w, span * 0.31 / h];
      passes.push({ image: view, crop, psm: '11', maxSide: 1200, enlarge: 3 });
    }
    return { rows: passes, tilt };
  }

  // Use the two ends of the bars to level the print. The recipient usually
  // sits above the main barcode, or below the top waybill on iMile. These
  // regions speed up the first passes. The last pass covers the label.
  function customerView(image, symbol, reusable = false) {
    const turn = symbol.rotate || 0;
    // In continuous intake the full decoder has already consumed this
    // exposure and no photo is saved. Mask that scratch canvas in place
    // instead of allocating and copying a second full-size camera frame.
    // Uploaded photos, rotations and capture requests keep their own copy.
    const view = reusable && !turn ? image : canvasOf(image, { rotate: turn });
    const ctx = view.getContext('2d');
    // canvasOf already applied the quarter turn to the pixels. Draw the
    // masks and fine rotation in the resulting canvas coordinates once.
    ctx.resetTransform();
    const upright = ([x, y]) => {
      const [u, v] = [[x, y], [1 - y, x], [1 - x, 1 - y], [y, 1 - x]][turn];
      return [u * view.width, v * view.height];
    };
    const corners = symbol.corners?.map(upright);
    const longLabel = hasRecipientRow(symbol);
    const regions = (symbol.regions || []).map(region => region.map(upright));
    const numeric = carrierOf(symbol.code) === 'IMILE' || symbol.numericWaybill;
    // ZXing may only return a narrow slice across the waybill. On numeric
    // labels a taller symbol (often the adjacent QR) gives a steadier angle.
    // Only use its geometry. Its content is never used to infer a GC here.
    let tilt = 0, guideHeight = longLabel ? 12 : 48;
    const guides = numeric && !longLabel ? [corners, ...regions] : [corners];
    for (const points of guides) {
      if (points?.length !== 4) continue;
      const [a, b, c, d] = points;
      const dx = a[0] + b[0] - c[0] - d[0], dy = c[1] + d[1] - a[1] - b[1];
      if (Math.abs(dy) > guideHeight && Math.abs(dx / dy) < 0.38) {
        guideHeight = Math.abs(dy);
        tilt = Math.atan(dx / dy);
      }
    }
    // For a thin decoder slice the two end points can be several degrees
    // off. Level the text from the label's edges before masking the bars.
    // Keep the original exposure for both the stored photo and the waybill.
    const thin = numeric && !longLabel && corners?.length === 4 &&
      guideHeight < Math.abs(corners[1][0] - corners[0][0]) * 0.35;
    const edges = thin ? labelAngle(view) : 0;
    const levelByEdges = edges && Math.abs(edges) < Math.PI / 6;
    if (levelByEdges) tilt = edges;
    // Hide the bars in the OCR copy only. Large groups of bars can cause
    // the text engine to overlook the much smaller printed GC.
    ctx.fillStyle = '#fff';
    for (const region of regions) {
      ctx.beginPath();
      for (const point of region) ctx.lineTo(...point);
      ctx.fill();
    }
    if (Math.abs(tilt) < 0.024) tilt = 0;
    let rows = [];
    if (longLabel) ({ rows, tilt } = recipientPasses(view, corners, tilt));
    const portrait = view.height > view.width;
    let above;
    let crop = portrait ? [0.04, 0.29, 0.84, 0.17] : [0.04, 0.20, 0.9, 0.22];
    if (corners?.length === 4 && /^(?:code_|itf|codabar)/.test(symbol.format)) {
      const [a, b, c] = corners;
      // The barcode is usually off-centre. Locate it on the same levelled
      // canvas used for OCR so a tilted waybill cannot clip its GC row.
      const xOffset = (a[0] + c[0] - view.width) / 2;
      const yOffset = (a[1] + c[1] - view.height) / 2;
      const y = 0.5 + (yOffset * Math.cos(tilt) - xOffset * Math.sin(tilt)) / view.height;
      const width = Math.hypot(b[0] - a[0], b[1] - a[1]) / view.height;
      if (levelByEdges && y > 0.15) {
        // Include the recipient strip just above a single central barcode.
        const top = Math.max(0, y - 0.32);
        above = [0.03, top, 0.94, y - top - 0.06];
      }
      if (numeric && width > 0.09) {
        const mid = y + (y < 0.5 ? 0.74 : -2.22) * width;
        const delta = Math.min(0.16, Math.max(0.05, width * 0.31));
        if (mid > delta && mid < 1 - delta) crop = [0.04, mid - delta, 0.68, delta * 2];
      } else if (a[1] > view.height * 0.19) {
        crop = [0.04, a[1] / view.height - 0.18, 0.86, 0.18];
      }
    }
    const passes = [...rows, { image: view, crop, maxSide: 1450, psm: '11' }];
    // Only reached if the first read could not settle the number. A second
    // scale helps small type. The final pass uses the whole levelled label.
    if (corners?.length === 4 && !longLabel && view.width * crop[2] < 1100) {
      passes.push({ image: view, crop, maxSide: 1450, enlarge: 2.4, psm: '11' });
      // Confirm marginal digits without another full image pass. Skip this
      // step when the enlarged strip was blank or already conclusive.
      passes.push({ image: view, crop, maxSide: 1200, enlarge: 1.85, psm: '11', confirmOnly: true });
    }
    if (above) passes.push({ image: view, crop: above, maxSide: 1450, psm: '6' });
    passes.push({ image: view, maxSide: 1750, psm: '11' });
    for (const pass of passes) if (pass.image === view) pass.tilt = tilt;
    return { view, passes, original: image };
  }

  // Several passes can share a recipient row. Release both the row and
  // the full working copy when done, never the caller's evidence frame.
  function releaseCrops(prepared) {
    if (!prepared) return;
    for (const pass of prepared.passes) {
      if (pass.image !== prepared.original && pass.image.width) pass.image.width = 0;
    }
  }

  // Blank-only memo for a single waybill's refocus. Compare the actual
  // normalized OCR input (including the PGM dimensions), never a thumbnail,
  // hash or previous GC. A single changed pixel gets a fresh reading.
  function sameStrip(a, b) {
    if (a.length !== b.length || !a.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  // Called only after a stable tracking read, on the exact canvas used for
  // decoding it. Never carry text from a previous label into the next one.
  async function readLiveCustomer(image, symbol, retryBlank, onWidePass, blanks, capture) {
    let remaining = 1536 * 1024;
    const embedded = symbol.gcCodes || [];
    const found = new Set(embedded);
    const { observe, clear, seen } = printEvidence();
    let certain = Boolean(embedded.length), ocrIssue = '', prepared;
    try {
      const worker = await deadline(getWorker(), 9000, 'ocr_starting');
      prepared = customerView(image, symbol, !capture);
      const { view } = prepared;
      for (const pass of prepared.passes) {
        // The first exposure has already had a complete sweep. On a blank
        // label refocus on the recipient regions, including both scales.
        // If any code appears, keep the normal confidence and conflict checks.
        if (!pass.crop && pass.image === view) {
          if (retryBlank && !found.size) break;
          onWidePass?.();
        }
        if (pass.confirmOnly && (found.size !== 1 || certain)) continue;
        const area = ocrImage(pass.image, pass);
        if (retryBlank && !found.size &&
            blanks.some(row => row.psm === pass.psm && sameStrip(row.bytes, area.bytes))) continue;
        const { data } = await deadline(worker.recognize(area.bytes,
          { tessedit_pageseg_mode: pass.psm || '11', debug_file: '/dev/null' }, { text: true, blocks: true }), 4000, 'ocr_timeout');
        const printed = gcEvidence(data?.text);
        printed.codes.forEach(code => found.add(code));
        if (!retryBlank && !found.size && (pass.crop || pass.image !== view) && area.bytes.length <= remaining) {
          blanks.push({ psm: pass.psm, bytes: area.bytes });
          remaining -= area.bytes.length;
        }
        observe(data, area, printed);
        certain ||= clear.size > 0;
        if (found.size > 1 || (printed.codes.length && certain)) break;
      }
    } catch (e) {
      ocrIssue = e?.message === 'ocr_starting' ? 'starting' : 'unavailable';
      if (e?.message === 'ocr_timeout') dropWorker();
      // A failed worker or missing text must lead to manual verification.
    } finally {
      releaseCrops(prepared);
      releaseWorkerLater();
    }
    const gcCodes = [...found];
    const gc = gcCodes.length === 1 ? gcCodes[0] : '';
    return { gcCodes, gc, gcCertain: !!gc && certain, gcLiteral: !!gc && seen.has(gc), ocrIssue };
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
  async function read(file, { verify, onProgress, codeOnly = false, photoOnly = false } = {}) {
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
          gc: sticker.gc, gcCodes: barcode.gcCodes || [], gcMethod: sticker.gc ? 'sticker' : '',
          gcVerified: Boolean(customer), customer, sticker, photo: file, text: '',
        };
      }
      // The same local recipient check used for continuous intake can
      // detect a different printed GC on a photographed iMile/J&T label.
      // Isolated barcode strips have no surrounding recipient area.
      if (photoOnly) {
        const codes = barcode.gcCodes || [];
        const label = barcode.tracking && !barcode.orderNo &&
          Math.min(bmp.width, bmp.height) > .42 * Math.max(bmp.width, bmp.height);
        const owner = label ? await readLiveCustomer(bmp, barcode, false, null, [], true) : {
          gc: codes.length === 1 ? codes[0] : '', gcCodes: codes, gcCertain: codes.length === 1 };
        return { tracking: barcode.orderNo ? '' : barcode.tracking || '', format: barcode.format, trackingMethod: 'barcode',
          carrier: carrierOf(barcode.tracking, ''), sscc: barcode.sscc, numericWaybill: barcode.numericWaybill,
          ...owner, gcMethod: codes.length ? 'barcode' : owner.gc ? 'ocr' : '', photo: file };
      }
      if (codeOnly && barcode.tracking) {
        const codes = barcode.gcCodes || [];
        return { tracking: barcode.tracking, format: barcode.format, trackingMethod: 'barcode', carrier: carrierOf(barcode.tracking, ''),
          gc: codes.length === 1 ? codes[0] : '', gcCodes: codes, gcMethod: codes.length ? 'barcode' : '', gcVerified: false, customer: null, photo: file, text: '' };
      }
      let gc = { gc: '', gcVerified: false, customer: null, gcMethod: '', nameMatch: false, text: '' };
      try { gc = await readGc(bmp, barcode, verify, report); } catch { /* OCR unavailable on this device: staff type the code */ }
      const gcCodes = [...new Set([...(barcode.gcCodes || []), ...(gc.gcCodes || []), gc.gc].filter(Boolean))];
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
        gcCertain: gcCodes.length === 1 && (Boolean(barcode.gcCodes?.length) || gc.gcCertain === true),
        format: barcode.format, sscc: barcode.sscc, numericWaybill: barcode.numericWaybill,
        gcMethod: barcode.gcCodes?.includes(gc.gc) ? 'barcode' : gc.gcMethod || '',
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
    if (!codeOnly) getWorker().then(releaseWorkerLater, () => {});
    const file = await picked;
    if (!file) return null;
    if (!/^image\//.test(file.type || 'image/')) throw new Error('label_not_image');
    const ui = overlay(file);
    let cancelled = false;
    const cancel = new Promise((resolve) => ui.el.querySelector('.gc-lr-cancel').addEventListener('click', () => { cancelled = true; resolve(null); }));
    try {
      const out = await Promise.race([read(file, {
        verify: verify && ((...args) => cancelled ? null : verify(...args)),
        codeOnly, onProgress: (s, a, b) => ui.set(s, a, b),
      }), cancel]);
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
  function confirmCustomer({ selected, name, tracking, info, anchor, onWarn, prealert, unknown, retry = true, covers = false, withPhoto = false, named = false }) {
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
      dialog.setAttribute('aria-describedby', 'gcLrDetails gcLrGuidance gcLrCovers gcLrQuestion');
      dialog.innerHTML = '<div class="gc-lr-panel"><h2 id="gcLrWarning"></h2>'
        + '<div id="gcLrDetails"><p class="gc-lr-number"><span>ژمارەی پارسێل</span><bdi dir="ltr" translate="no"></bdi></p>'
        + '<div class="gc-lr-pair"><div><span class="gc-lr-source"></span><bdi translate="no"></bdi></div>'
        + '<div><span>کڕیاری هەڵبژێردراو</span><bdi translate="no"></bdi></div></div></div>'
        + '<p id="gcLrGuidance" hidden></p>'
        + '<p id="gcLrCovers" hidden><span>وەڵامی «بەڵێ» بۆ هەموو لیبڵە نەخوێندراوەکانی ئەم سکانەیە.</span> <span>ئەگەر کۆدی کڕیارێکی تر دیار بێت، دیسان دەپرسێت.</span></p>'
        + '<p class="gc-lr-unknown">دڵنیابە ئەمە ژمارەی گەیاندنە، ژمارەی داواکاری یان کاڵا نییە.</p>'
        + '<p id="gcLrQuestion"></p><div class="gc-lr-choices">'
        + '<button type="button" data-decision="skip" autofocus></button>'
        + '<button type="button" data-decision="retry">دووبارە سکان بکە</button>'
        + '<button type="button" data-decision="accept"></button></div></div>';
      const $ = s => dialog.querySelector(s);
      // Missing GC is expected only when the operator explicitly picked
      // a name. Preserve every conflicting code, OCR and pre-alert warning.
      const byName = named && !selected && name && reason === 'missing' && !unknown && !info?.ocrIssue;
      $('#gcLrWarning').textContent = byName ? 'پشتڕاستکردنەوەی کڕیاری بێ کۆد' : warningTitles[reason];
      $('.gc-lr-number').hidden = !tracking;
      $('.gc-lr-number bdi').textContent = tracking || '';
      $('.gc-lr-source').textContent = prealert ? 'تۆماری پێشوەختە' : 'کۆدی سەر لیبڵ';
      // Keep each identifier together, even when several are printed or
      // the rest of a right-to-left sentence wraps on a narrow screen.
      const printed = $('.gc-lr-pair div:first-child bdi');
      if (!check.codes.length) printed.textContent = prealert?.name || '—';
      check.codes.forEach((code, i) => {
        const token = doc.createElement('span');
        token.textContent = code;
        if (i) printed.append(' / ');
        printed.append(token);
      });
      $('.gc-lr-pair div:last-child bdi').textContent = chosen;
      if ([...check.codes, check.expected].some(code => code.length > 7)) $('.gc-lr-pair').classList.add('gc-lr-wide');
      $('.gc-lr-unknown').hidden = !unknown;
      $('#gcLrCovers').hidden = !covers;
      // Without the text reader nothing can notice another customer's code.
      $('#gcLrCovers span:last-child').hidden = Boolean(info?.ocrIssue);
      if (byName) {
        const tip = $('#gcLrGuidance');
        tip.hidden = false;
        tip.textContent = 'ناوی کڕیار و تراک نەمبەرەکە بپشکنە. پارسێلەکە بە هەژماری پۆرتاڵەوە نابەسترێتەوە.';
        if (covers) $('#gcLrCovers span:first-child').textContent = 'پارسێلە بێ‌کۆدەکانی ئەم سکانە بە هەمان ناو تۆمار دەکرێن.';
      } else if (retry && (reason === 'missing' || reason === 'uncertain')) {
        const tip = $('#gcLrGuidance');
        tip.hidden = false;
        tip.textContent = info?.ocrIssue === 'starting' ? 'خوێنەری نووسین هێشتا ئامادە نییە. کەمێک چاوەڕێ بکە و دووبارە سکان بکە.'
          : info?.ocrIssue ? 'خوێنەری نووسین بەردەست نییە. پێش تۆمارکردن کۆدی GC لەسەر لیبڵ بپشکنە.'
          : 'با کۆدی GC لە تەنیشت ناوی وەرگر و بارکۆدەکە پێکەوە بە ڕوونی دیار بن. پاشان دووبارە سکان بکە.';
      }
      if (withPhoto && ['other','multiple','prealert'].includes(reason)) {
        const tip = $('#gcLrGuidance');
        tip.hidden = false;
        tip.textContent = 'بۆ پاراستنی زانیاریی کڕیار، ئەگەر تۆماری بکەیت تەنها ژمارەکە پاشەکەوت دەکرێت. وێنەکە زیاد ناکرێت.';
      }
      // Translate the whole sentence first. A customer name must stay
      // literal and a GC code must not split at its hyphen.
      function withCustomer(node, template) {
        const [before, after] = (root.GCLocale?.text(template) || template).split('{0}');
        const value = doc.createElement('bdi');
        value.textContent = chosen;
        if (check.expected) value.className = 'gc-lr-code';
        node.translate = false;
        node.replaceChildren(before, value, after || '');
      }
      function renderChoice() {
        withCustomer($('#gcLrQuestion'), 'دڵنیایت دەتەوێت ئەم پارسێلە بۆ {0} تۆمار بکەیت؟');
        withCustomer($('[data-decision="accept"]'), 'بەڵێ، بۆ {0}');
      }
      renderChoice();
      root.addEventListener('gc:languagechange', renderChoice);
      $('[data-decision="skip"]').textContent = prealert ? 'دواتر بڕیار دەدەم' : 'تێپەڕاندن';
      $('[data-decision="retry"]').hidden = !retry || Boolean(prealert);
      showReview(dialog, anchor, renderChoice, resolve, onWarn);
    }));
    reviewTail = next.catch(() => 'skip');
    return next;
  }

  function showReview(dialog, anchor, renderChoice, resolve, onWarn) {
    const $ = s => dialog.querySelector(s);
    const previous = doc.activeElement;
    function finish(answer) {
      if (reviewing !== dialog) return;
      reviewing = null;
      if (renderChoice) root.removeEventListener('gc:languagechange', renderChoice);
      observer.disconnect();
      doc.removeEventListener('keydown', escape, true);
      dialog.close?.();
      dialog.remove();
      if (previous?.isConnected) previous.focus({ preventScroll: true });
      resolve(answer);
    }
    let scannerUntil = 0;
    function escape(event) {
      // A keyboard scanner may append Enter or Tab while the warning is
      // opening. Its suffix must never press a decision button.
      if (dialog.dataset.reason === 'load' || dialog.dataset.reason === 'finish') {
        if (event.key.length === 1 && event.key !== ' ') scannerUntil = Date.now() + 250;
        if (Date.now() < scannerUntil && ['Enter', 'Tab', ' '].includes(event.key)) {
          event.preventDefault(); event.stopImmediatePropagation(); return;
        }
      }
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
  }

  // Use the same pause as a label decision. Never read the next parcel
  // behind an enlarged snapshot, or replace the picture being checked.
  function previewCapture({ anchor, file, code, back }) {
    const next = reviewTail.then(() => new Promise(resolve => {
      if (!anchor?.isConnected || !file) return resolve('skip');
      const dialog = doc.createElement('dialog');
      dialog.className = 'gc-lr-review gcp-capture-dialog';
      dialog.setAttribute('aria-label', code);
      dialog.innerHTML = '<div class="gc-lr-panel"><bdi dir="ltr" translate="no"></bdi>' +
        '<img><button type="button" class="btn primary" data-decision="skip" autofocus></button></div>';
      dialog.querySelector('bdi').textContent = code;
      dialog.querySelector('button').textContent = back;
      const image = dialog.querySelector('img');
      image.alt = code;
      image.src = URL.createObjectURL(file);
      showReview(dialog, anchor, null, decision => {
        URL.revokeObjectURL(image.src);
        resolve(decision);
      });
    }));
    reviewTail = next.catch(() => 'skip');
    return reviewTail;
  }

  // Share the modal and the scanner pause with customer/load decisions. An
  // Enter suffix from a reader must never silently discard an unresolved label.
  function confirmFinish({ held, photos, anchor }) {
    const next = reviewTail.then(() => new Promise(resolve => {
      if (!anchor?.isConnected) return resolve('skip');
      const dialog = doc.createElement('dialog');
      dialog.className = 'gc-lr-review';
      dialog.dataset.reason = 'finish';
      dialog.setAttribute('role', 'alertdialog');
      dialog.setAttribute('aria-modal', 'true');
      dialog.setAttribute('aria-labelledby', 'gcLrWarning');
      dialog.setAttribute('aria-describedby', 'gcLrDetails gcLrQuestion');
      dialog.innerHTML = '<div class="gc-lr-panel"><h2 id="gcLrWarning">هەندێک پارسێل تۆمار نەکراون</h2>'
        + '<div id="gcLrDetails"></div>'
        + '<p id="gcLrQuestion">تەنها پارسێلە تۆمارکراوەکان دەچنە ناو کورتەکە. سکان تەواو بکەیت؟</p>'
        + '<div class="gc-lr-choices"><button type="button" data-decision="skip" autofocus>گەڕانەوە بۆ سکان</button>'
        + '<button type="button" data-decision="accept">تەواوکردن و تێپەڕاندنی ئەمانە</button></div></div>';
      for (const [count, label] of [[held, 'پارسێلی چاوەڕوانی بڕیار'], [photos, 'پارسێلی وێنەی تۆمارنەکراو']]) {
        if (!count) continue;
        const row = doc.createElement('p');
        row.className = 'gc-lr-number';
        row.innerHTML = '<span></span><bdi translate="no" dir="ltr"></bdi>';
        row.firstElementChild.textContent = label;
        row.lastElementChild.textContent = String(count);
        dialog.querySelector('#gcLrDetails').appendChild(row);
      }
      showReview(dialog, anchor, null, resolve);
    }));
    reviewTail = next.catch(() => 'skip');
    return reviewTail;
  }

  // A load warning shares the reader's review lock so the live camera waits
  // and the controls remain above both the camera and the pending-scan view.
  function confirmLoad({ conflict, anchor, onWarn }) {
    const next = reviewTail.then(() => new Promise(resolve => {
      if (!anchor?.isConnected) return resolve('skip');
      const actual = conflict.actual_load.load_code, selected = conflict.expected_load.load_code;
      const dialog = doc.createElement('dialog');
      dialog.className = 'gc-lr-review';
      dialog.dataset.reason = 'load';
      dialog.setAttribute('role','alertdialog');
      dialog.setAttribute('aria-modal','true');
      dialog.setAttribute('aria-labelledby','gcLrWarning');
      dialog.setAttribute('aria-describedby','gcLrDetails gcLrQuestion');
      dialog.innerHTML = '<div class="gc-lr-panel"><h2 id="gcLrWarning">ئەم کارتۆنە هی بارێکی ترە</h2>'
        + '<div id="gcLrDetails"><p class="gc-lr-number"><span>کۆدی کارتۆن</span><bdi translate="no" dir="ltr"></bdi></p>'
        + '<div class="gc-lr-pair"><div><span>باری کارتۆنەکە</span><bdi translate="no" dir="ltr"></bdi></div>'
        + '<div><span>باری هەڵبژێردراو</span><bdi translate="no" dir="ltr"></bdi></div></div></div>'
        + '<p id="gcLrQuestion">ئەم سکانە ڕاگیراوە. کارتۆنەکە لە باری خۆیدا وەربگرم؟</p>'
        + '<div class="gc-lr-choices"><button type="button" data-decision="skip" autofocus>تێپەڕاندن</button>'
        + '<button type="button" data-decision="accept"><span>وەرگرتن لە باری</span> <bdi translate="no" dir="ltr"></bdi></button></div></div>';
      const codes = [conflict.tracking_number, actual, selected, actual];
      dialog.querySelectorAll('bdi').forEach((el, index) => { el.textContent = codes[index]; });
      if (Math.max(actual.length,selected.length)>10) dialog.querySelector('.gc-lr-pair').classList.add('gc-lr-wide');
      showReview(dialog, anchor, null, resolve, onWarn);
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

  async function live({ onCode, onClose, host, intake, parcels = false, capture = false, waybillOnly = false, customerOnly = false, binOnly = false, onManual, onOther, onUnclear, title = 'سکانی بەردەوام', hint = 'کامێرا بگرە سەر ستیکەر یان بارکۆدی کارتۆن.' } = {}) {
    if (liveOpen) throw new Error('camera_busy');
    if (!root.navigator || !root.navigator.mediaDevices || typeof root.navigator.mediaDevices.getUserMedia !== 'function') throw new Error('camera_unavailable');
    const el = doc.createElement('div');
    el.className = 'gc-lr-live';
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', title);
    el.innerHTML = '<div class="gc-lr-live-top"><b class="gc-lr-live-title"></b><span class="gc-lr-live-count" aria-live="polite"></span>'
      + '<button type="button" class="btn gc-lr-torch" hidden aria-pressed="false"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3h14v5l-4 4v9H9v-9L5 8zM6 7h12M12 13v2"/></svg></button><button type="button" class="btn primary gc-lr-done">کۆتایی سکان</button></div>'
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
    const lightLabel = () => {
      torchBtn.setAttribute('aria-label', ({ar:'ضوء الكاميرا', en:'Camera light'})[root.GCLocale?.lang] || 'چرای کامێرا');
    };
    lightLabel();
    root.addEventListener('gc:languagechange', lightLabel);
    if (intake && parcels && !onManual) {
      el.classList.add('gc-lr-intake');
      const heading = el.querySelector('.gc-lr-live-title');
      const owner = doc.createElement('bdi'), route = doc.createElement('span'), load = doc.createElement('bdi');
      owner.translate = load.translate = false;
      owner.textContent = intake.customer;
      load.dir = 'ltr';
      load.textContent = intake.load;
      route.className = 'gc-lr-route';
      route.append('بار ', load);
      heading.replaceChildren(owner, route);
      const controls = doc.createElement('div');
      controls.className = 'gc-lr-controls';
      controls.append(torchBtn, el.querySelector('.gc-lr-done'));
      heading.parentNode.append(controls);
    }
    const inDialog=host?.matches?.('dialog[open]') && host.isConnected;
    const local=text=>root.GCLocale?.text(text)||text;
    if (inDialog) {
      el.querySelector('.gc-lr-done').textContent=local('کۆتایی سکان');
      hintEl.textContent=local(hintEl.textContent);
      host.appendChild(el);
      host.addEventListener('close',stop,{once:true});
    } else doc.body.appendChild(el);

    let stopped = false, timer = 0, stream = null, track = null, torchOn = false, frameNo = 0;
    let detector = null, decoder = null, zx = null, zxLib = null, resumeAt = 0;
    const sent = new Set();          // codes handed to onCode in this session
    const declined = new Map();      // skipped while visible, eligible again after leaving the frame
    const lastSeen = new Map();      // code → when it was last in view
    let firstRead = null;            // linear codes need two matching exposures
    let requireFull = false;         // after a quick search, always confirm independently
    let checkedFrame = 0;
    // Avoid sending a second full camera buffer to the worker while the
    // same finished label is still in front of the lens. A changed sample
    // resumes normal detection immediately. Bound the pause even if two
    // bags look alike. Never use this sample as a barcode or a GC reading.
    let restUntil = 0, restPixels = null, readingScene = null, monitor;
    let stripes;
    function sampleScene(source) {
      if (!monitor) {
        const tile = doc.createElement('canvas');
        tile.width = 128; tile.height = 112;
        monitor = tile.getContext('2d', { willReadFrequently: true });
      }
      monitor.drawImage(source, 0, 0, 128, 112);
      return monitor.getImageData(0, 0, 128, 112).data;
    }
    function restOnLabel(){
      if (!parcels) return;
      restPixels = readingScene;
      restUntil = Date.now() + 220;
    }
    function stillVisible() {
      if (!restPixels || Date.now() >= restUntil) return false;
      const frame = sampleScene(video);
      // A change in a small part of the label is enough, e.g. the bars
      // on two packages with the same return address and layout.
      let n = 0;
      for (let i=1;i<frame.length;i+=4) {
        if (Math.abs(frame[i]-restPixels[i])>20 && ++n>=4) return false;
      }
      return true;
    }
    let revision = 0, frameCallback = 0, lastExposure = null, resumeTimer = 0;
    // MediaStream.currentTime advances even when a camera is frozen. Count
    // presented frames, not timer callbacks. Older players may have no
    // counters at all, or may return zero for every live stream.
    function exposure() {
      try {
        const q = video.getVideoPlaybackQuality?.();
        const total = q?.totalVideoFrames || video.webkitDecodedFrameCount;
        if (total > 0) return total - (q?.droppedVideoFrames || 0);
      } catch { /* camera quality metrics are optional */ }
      return null;
    }
    // On some live streams both quality counters stay at zero. In that
    // case a watchdog tick or a timer alone cannot count a frozen image
    // as a second linear read. Keep only a small change indicator in
    // memory for this camera. It never supplies barcode or GC evidence.
    let sample, lastSample = null;
    function changedPixels(source) {
      if (!sample) {
        const tiny = doc.createElement('canvas');
        tiny.width = 32; tiny.height = 24;
        sample = tiny.getContext('2d', { willReadFrequently: true });
      }
      sample.drawImage(source, 0, 0, 32, 24);
      const px = sample.getImageData(0, 0, 32, 24).data;
      sample.clearRect(0, 0, 32, 24);
      let mark = 2166136261;
      for (let i = 0; i < px.length; i += 4) {
        mark = Math.imul(mark ^ (px[i] << 16 | px[i + 1] << 8 | px[i + 2]), 16777619);
      }
      const changed = mark !== lastSample;
      lastSample = mark;
      return changed;
    }
    function canCapture() {
      return video.readyState >= 2 && video.videoWidth && !video.paused &&
        !track?.muted && track?.readyState !== 'ended';
    }
    const current = id => id === revision && !stopped && !doc.hidden && el.isConnected;
    // A sorting sticker or shop reference may outlast the courier barcode
    // in the frame. Keep only the companions of the most recent waybill.
    const companions = new Set();
    let waybill = '', companionsMissingSince = 0;
    const canvas = doc.createElement('canvas');
    const g = canvas.getContext('2d', { willReadFrequently: true });

    // The camera can be ahead of the network. Keep the most recent
    // unsaved number visible even when an earlier request completes.
    const pendingEl = doc.createElement('div'), replyEl = doc.createElement('div');
    pendingEl.className = 'gc-lr-pending';
    replyEl.className = 'gc-lr-reply';
    pendingEl.innerHTML = '<bdi dir="ltr" translate="no"></bdi><span>چاوەڕێی پشتڕاستکردنەوەی سێرڤەر</span>';
    let pendingCode = '', replyTone = '';
    function paintStatus() {
      // Keep failures and holds alongside the new scan. A green result
      // from the previous parcel must never look like this one succeeded.
      const showReply = !pendingCode || replyTone !== 'ok';
      statusEl.className = 'gc-lr-live-status' + (showReply && replyTone ? ' ' + replyTone : '');
      if (pendingCode) {
        pendingEl.firstElementChild.textContent = pendingCode;
        statusEl.replaceChildren(pendingEl, ...(showReply ? [replyEl] : []));
      } else statusEl.replaceChildren(replyEl);
    }
    const ctl = {
      el,
      // html is built by the caller from escaped values.
      setStatus(html, tone) { replyEl.innerHTML = html; replyTone = tone; paintStatus(); },
      setCount(textValue, awaiting = '') {
        if (countEl.textContent !== (textValue || '')) countEl.textContent = textValue || '';
        if (awaiting === pendingCode) return;
        pendingCode = awaiting;
        paintStatus();
        if (!pendingCode) {
          if (replyTone) flash(replyTone === 'ok' ? 'hit' : 'again');
          else frame.classList.remove('queued');
        }
      },
      // Let a code be read again (its upload failed, so the carton must be scanned again).
      forget(code) { restUntil = 0; sent.delete(code); declined.delete(code); lastSeen.delete(code); },
      stop,
    };

    function flash(tone) {
      frame.classList.remove('hit', 'again', 'queued');
      if (tone !== 'queued') void frame.offsetWidth; // queued is a steady border
      frame.classList.add(tone);
    }
    const setHint = text => {
      if (hintEl.textContent !== local(text)) hintEl.textContent = local(text);
    };
    // The read-only owner finder debounces the label currently in view.
    // Once another parcel is shown, A → B → A needs three fresh lookups.
    // Receipt cameras retain their session-wide duplicate protection.
    let emptySince = 0, lastWarning = '';
    function resetLookup(warning = '') {
      if (!waybillOnly) return;
      sent.clear(); lastSeen.clear(); declined.clear();
      if (warning && warning !== lastWarning) onUnclear?.(warning);
      lastWarning = warning;
    }
    async function take(symbol, id) {
      const { code, format } = symbol;
      const now = Date.now();
      if (declined.has(code)) {
        const last = declined.get(code);
        declined.set(code, now);
        if (now - last < 1500) { restOnLabel(); return; }
        declined.delete(code);
      }
      if (sent.has(code)) {
        const last = lastSeen.get(code) || 0;
        lastSeen.set(code, now);
        restOnLabel();
        if (now - last > 2500) { flash('again'); setHint(code + ' — پێشتر لەم سکانەدا خوێندراوەتەوە.'); }
        return;
      }
      const strong = STICKER_RE.test(code) || /^(?:qr_code|data_matrix|aztec|pdf417|microqr|rmqr)/.test(format);
      // A plain, unidentified QR often comes into focus first on a J&T
      // carton. Look for its main barcode at full resolution before asking.
      const unmarkedQr = parcels && symbol.rank === 3 && format === 'qr_code';
      if ((!strong || unmarkedQr) && (firstRead?.code !== code || now - firstRead.at > 1500)) {
        firstRead = { code, at: now };
        return;
      }
      if (unmarkedQr && now - firstRead.at < 400) return;
      const identifiedAt = firstRead?.code === code ? firstRead.at : now;
      firstRead = null;
      const info = { ...symbol, anchor: el };
      let exposure = canvas;
      const secondary = symbol.rank <= 2;
      if ((parcels && !waybillOnly && !secondary) || (customerOnly && !symbol.gcCodes.length && !parseSticker(code))) {
        setHint('کۆدی GC لەسەر لیبڵ دەخوێنرێتەوە…');
        let holdUntil = 0;
        const hold = () => {
          if (!holdUntil && current(id) && !reviewing) {
            setHint('هەمان پارسێل ڕابگرە و کۆدی GC و بارکۆدەکە پێکەوە پیشان بدە.');
            holdUntil = Date.now() + 340;
          }
        };
        // Let the camera focus while the text worker reads the wide
        // fallback. Capture a fresh exposure only if that also fails.
        const blanks = [];
        Object.assign(info, await readLiveCustomer(canvas, symbol, false, hold, blanks, capture));
        if (!info.gcCertain && info.gcCodes.length <= 1 && !info.ocrIssue && current(id) && !reviewing) {
          hold();
          exposure = await refocus(info, holdUntil, id, blanks).catch(() => null) || canvas;
        }
        blanks.length = 0;
        await reviewTail;
      }
      if (!current(id)) return;
      // A caller needing evidence can copy this exact frame before returning.
      if (capture) info.image = exposure;
      info.processingMs = Math.max(0, Date.now()-identifiedAt);
      if (waybillOnly) resetLookup();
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
        if (!secondary) restOnLabel();
        if (!secondary) {
          flash('again');
          // A full photo batch needs to be closed before the next parcel.
          // Keep the rejected number visible with the operator's warning.
          setHint(replyTone === 'warn' || replyTone === 'bad'
            ? code + ' — تۆمار نەکرا' : 'تۆمار نەکرا. پارسێلی دواتر پیشان بدە.');
        }
        return;
      }
      sent.add(code); lastSeen.set(code, Date.now());
      restOnLabel();
      // A reopened camera starts with a fresh set of codes. A carton
      // already received in this session is still a warning, not a save.
      const warned = replyTone === 'warn' || replyTone === 'bad';
      flash(pendingCode ? 'queued' : warned ? 'again' : 'hit');
      setHint(hint);
      if (pendingCode || !warned) {
        try { root.navigator.vibrate?.(35); } catch { /* no vibration */ }
      }
    }
    async function jsFallback() {
      if (zx || stopped) return;
      const lib = await loadZXing();
      zxLib = lib;
      const formats = liveFormats(lib);
      zx = new lib.BrowserMultiFormatReader(formats.length ? new Map([[2, formats]]) : undefined);
    }
    async function readFrame(snapshot, thorough) {
      const { width: w, height: h } = snapshot;
      let results = [];
      if (decoder) {
        try {
          // Most phone previews are near 1440px already. Always confirm
          // on full pixels. Repainting a second canvas costs more than
          // scanning the modest extra area on these devices.
          const scan = !thorough && Math.max(w, h) > 1680 ? canvasOf(snapshot, { maxSide: 1440 }) : snapshot;
          try { results = await scanSymbols(decoder, scan, parcels, thorough); }
          finally { if (scan !== snapshot) scan.width = 0; }
        } catch { decoder = null; await jsFallback().catch(() => {}); }
      }
      if (detector && (!results.length || (parcels && !results.some(b => carrierOf(b.rawValue))))) {
        try {
          const found = await deadline(detector.detect(snapshot), 900, 'detector_timeout');
          results.push(...found.map(b => ({ rawValue: b.rawValue, format: b.format,
            corners: b.cornerPoints?.map(p => [p.x / w, p.y / h]) })));
        } catch { detector = null; if (!decoder) await jsFallback(); }
      }
      if (!decoder && zx && !results.some(b => carrierOf(b.rawValue))) {
        try {
          const crop = frameNo % 2 ? [0.08, 0.19, 0.84, 0.62] : [0, 0, 1, 1];
          const scaled = canvasOf(snapshot, { crop, maxSide: 1280 });
          let r;
          try { r = zx.decodeFromCanvas(scaled); }
          finally { scaled.width = 0; }
          if (r) {
            const format = r.getBarcodeFormat ? r.getBarcodeFormat() : r.format;
            results.push({ rawValue: r.getText ? r.getText() : r.text, format: zxLib.BarcodeFormat?.[format] || format });
          }
        } catch { /* no extra code, keep any native results */ }
      }
      if (binOnly) {
        const labels = new Set(results.filter(b => formatName(b.format) === 'qr_code' &&
          typeof b.rawValue === 'string' && /^GCBIN:/i.test(b.rawValue) && b.rawValue.length <= 52).map(b => b.rawValue));
        // Pass the complete payload to the selected depot's form. Never
        // guess between two different shelves in the same exposure.
        return {code:labels.size === 1 ? [...labels][0] : '', format:'qr_code', rank:3, gcCodes:[], other:[]};
      }
      return selectBarcode(results, parcels);
    }

    // If the camera locks onto the bars before the print is in focus,
    // give it one more exposure. Decode that entire frame independently.
    // Never reuse a GC from the previous or next parcel, even on a retry.
    async function refocus(info, holdUntil, id, blanks) {
      const wait = Math.min(340, holdUntil - Date.now());
      if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
      if (!current(id) || reviewing || !canCapture()) return;
      const next = exposure();
      if (next !== null && next === lastExposure) return;
      const fresh = doc.createElement('canvas');
      fresh.width = canvas.width; fresh.height = canvas.height;
      fresh.getContext('2d', { willReadFrequently: true }).drawImage(video, 0, 0, fresh.width, fresh.height);
      let used = false;
      try {
        const symbol = await readFrame(fresh, true);
        if (!current(id) || reviewing || symbol.multiple || symbol.code !== info.code || symbol.format !== info.format) return;
        const result = await readLiveCustomer(fresh, symbol, !info.gcCodes.length, null, blanks, capture);
        if (!result.gcCodes.length) return;
        const codes = [...new Set([...info.gcCodes, ...result.gcCodes])];
        if (codes.length > 1) {
          Object.assign(info, { gc: '', gcCodes: codes, gcCertain: false });
          return;
        }
        // Both frames were decoded independently with the same waybill.
        if (next !== null && lastExposure !== null && info.gcLiteral && result.gcLiteral &&
            info.gc === result.gc && !result.ocrIssue) result.gcCertain = true;
        Object.assign(info, symbol, result);
        used = capture;
        if (used) return fresh;
      } finally {
        if (!used) fresh.width = 0;
      }
    }

    async function decodeFrame(id, presented) {
      // Freeze before *any* async detector. A bag can be replaced while a
      // detector or OCR is busy. Do not take the GC from a subsequent frame.
      const stamp = exposure();
      if (stamp !== null && stamp === lastExposure) return;
      const W = video.videoWidth, H = video.videoHeight;
      const scale = Math.min(1, (parcels || customerOnly || capture ? 1920 : 1440) / Math.max(W, H));
      const w = Math.round(W * scale), h = Math.round(H * scale);
      if (!w || !h) return;
      // The short duplicate hold needs only a scene-change sample.
      // Avoid copying a full camera frame until it can actually be used.
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      else if (!firstRead && !requireFull && stillVisible()) {
        lastExposure = stamp;
        return;
      }
      restPixels = null;
      if (stamp === null) g.drawImage(video, 0, 0, w, h);
      // A timer can complete a missed probe on the same image (e.g. a
      // QR-only label), but cannot confirm a prior linear sighting. If a
      // counter appears or disappears mid-stream, start a new pair.
      if (!presented && (stamp === null) !== (lastExposure === null)) firstRead = null;
      if (stamp === null && !changedPixels(canvas) && !presented && (!requireFull || firstRead)) return;
      lastExposure = stamp;
      frameNo++;
      const thorough = frameNo - checkedFrame >= 3 || Boolean(firstRead) || requireFull;
      requireFull = false;
      // A cheap first pass may only identify a candidate linear waybill.
      // It cannot post, suppress a conflicting GC, pick a QR, or supply
      // evidence. The next exposure uses every format at full accuracy.
      const probe = !thorough && parcels && decoder;
      const direct = probe && stamp !== null && h > 650 && h > w;
      if (stamp !== null && !direct) g.drawImage(video, 0, 0, w, h);
      if (probe) {
        requireFull = true;
        try {
          // Keep every column of a waybill. Only the search pass can
          // sample fewer rows. Never use it for OCR or the final read.
          let search = canvas;
          if (h > 650 && h > w) {
            stripes ||= doc.createElement('canvas');
            if (stripes.width !== w || stripes.height !== 400) {
              stripes.width = w; stripes.height = 400;
            }
            const ctx = stripes.getContext('2d', { willReadFrequently: true });
            // A counted camera frame can be sampled directly. The legacy
            // change test still needs a full canvas. Neither is evidence.
            ctx.drawImage(direct ? video : canvas, 0, 0, w, 400);
            search = stripes;
          }
          const hint = selectBarcode(await decoder.decode(search, false, true), true);
          if (!current(id) || reviewing) return;
          if (hint.multiple) {
            setHint('زیاتر لە یەک ژمارەی گەیاندن هەیە. تەنها یەک پارسێل پیشان بدە.');
          } else if (sent.has(hint.code) || declined.has(hint.code)) {
            requireFull = false;
          } else if (hint.rank >= 5 && /^(?:code_|itf|codabar)/.test(hint.format)) {
            firstRead = { code: hint.code, at: Date.now() };
          }
          return;
        } catch {
          // There is no full canvas for a direct probe. Require the next
          // complete physical exposure instead of reading stale pixels.
          if (direct) return;
        }
      }
      // Use the same sampling path as stillVisible. The browser can
      // resample a canvas and a video differently even at the same size.
      if (parcels) readingScene = sampleScene(video);
      if (thorough || requireFull) checkedFrame = frameNo;
      const symbol = await readFrame(canvas, thorough || requireFull);
      if (!current(id) || reviewing) return;
      if (waybillOnly) {
        if (symbol.code || symbol.multiple || symbol.gcCodes.length) emptySince = 0;
        else if (!emptySince) emptySince = Date.now();
        else if (Date.now() - emptySince >= 900 && (sent.size || declined.size || lastWarning)) {
          resetLookup();
          ctl.setStatus('', '');
          setHint(hint);
        }
      }
      if (symbol.multiple) {
        firstRead = null;
        resetLookup('multiple');
        setHint('زیاتر لە یەک ژمارەی گەیاندن هەیە. تەنها یەک پارسێل پیشان بدە.');
        return;
      }
      if (symbol.other.length && onOther) onOther(symbol.other);
      // A slow decoder is not evidence that a sorting QR left the
      // picture. Only full reads can establish that the label is gone.
      // A real waybill always wins, even if it spells the same number.
      if (parcels && symbol.rank >= 5) {
        if (waybill !== symbol.code) { waybill = symbol.code; companions.clear(); }
        for (const other of symbol.other) companions.add(other.code);
        companionsMissingSince = 0;
      } else if (companions.size) {
        if (companions.has(symbol.code)) {
          companionsMissingSince = 0;
          firstRead = null;
          restOnLabel();
          return;
        }
        if (symbol.other.some(other => companions.has(other.code))) companionsMissingSince = 0;
        else if (!companionsMissingSince) companionsMissingSince = Date.now();
        else if (Date.now() - companionsMissingSince >= 900) companions.clear();
      }
      if (!symbol.code) {
        if (firstRead && Date.now() - firstRead.at > 1500) firstRead = null;
        if (waybillOnly && symbol.gcCodes.length) {
          resetLookup('customer');
          setHint(hint);
          return;
        }
        if (symbol.gcCodes.length === 1 && !parcels) {
          await take({ code: symbol.gcCodes[0], format: 'qr_code', gcCodes: symbol.gcCodes }, id);
        } else if (symbol.gcCodes.length) setHint('بارکۆد و کۆدی GC پێکەوە پیشان بدە.');
        return;
      }
      await take(symbol, id);
    }
    async function tick(presented = false) {
      if (stopped) return;
      const t0 = Date.now();
      if (!reviewing && !doc.hidden && t0 >= resumeAt && canCapture()) {
        try { await decodeFrame(revision, presented); } catch { /* skip an unreadable exposure */ }
      }
      if (stopped) return;
      // When a candidate needs confirmation, take the next proven frame
      // immediately. Keep idle polling bounded, including in stalled tabs.
      // Work on the latest frame immediately when a new one was presented
      // during decoding. Otherwise wait for the camera, with a watchdog on
      // players where the frame callback occasionally stops firing.
      const waiting = firstRead || requireFull || restPixels;
      const remaining = () => Math.max(0, (waiting ? 32 : 66) - (Date.now() - t0));
      const latest = exposure();
      const fresh = latest !== null && latest !== lastExposure;
      if (!doc.hidden && !reviewing && !fresh && video.requestVideoFrameCallback) {
        const id = revision;
        const ticket = video.requestVideoFrameCallback(() => {
          if (stopped || ticket !== frameCallback) return;
          frameCallback = 0;
          clearTimeout(timer);
          timer = setTimeout(() => tick(id === revision), firstRead ? 0 : remaining());
        });
        frameCallback = ticket;
        timer = setTimeout(() => {
          if (stopped || ticket !== frameCallback) return;
          video.cancelVideoFrameCallback?.(ticket);
          frameCallback = 0;
          tick();
        }, 145);
      } else timer = setTimeout(tick, fresh && firstRead ? 0 : Math.max(fresh ? 0 : 8, remaining()));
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
      lastExposure = null;
      video.muted = true;
      video.playsInline = true;
      // Yield to the preview's first layout before binding a fast stream.
      // WebKit can otherwise leave the new video at HAVE_NOTHING until a
      // second play attempt. The timeout covers suspended frame callbacks.
      await new Promise(resolve => {
        const timeout = setTimeout(resolve, 80);
        root.requestAnimationFrame?.(() => { clearTimeout(timeout); resolve(); });
      });
      if (stopped) return;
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
      track?.addEventListener('unmute', resumePreview);
      track && track.addEventListener('ended', () => { if (!stopped) hintEl.textContent = 'کامێرا وەستا. «تەواو» دابگرە و دووبارە بیکەرەوە.'; });
      hintEl.textContent = hint;
    }
    function onKey(e) {
      if (reviewing || e.key !== 'Escape') return;
      e.preventDefault(); e.stopPropagation();   // close the camera only, not the dialog under it
      stop();
    }
    function resumePreview() {
      // A live WebKit stream can dispatch "playing" with a moving clock
      // but never present a new frame after returning from another app.
      if (stopped || doc.hidden || opening || video.srcObject !== stream || track?.readyState !== 'live') return;
      clearTimeout(resumeTimer);
      const id = revision, source = stream, before = exposure(), count = frameNo;
      const active = () => current(id) && source === stream && track?.readyState === 'live';
      if (video.paused) video.play().catch(() => {});
      resumeTimer = setTimeout(async () => {
        if (!active() || reviewing || frameNo !== count) return;
        if (canCapture() && (before === null || exposure() !== before)) return;
        // Rebind once, using the same permission and track. Discard any old
        // candidate rather than matching the same barcode across a restart.
        firstRead = null;
        requireFull = false;
        lastExposure = null;
        video.pause();
        video.srcObject = null;
        video.load();
        video.srcObject = source;
        try { await deadline(video.play(), 2200, 'no_frame'); }
        catch {
          if (active() && !reviewing) setHint('کامێرا وەستا. «تەواو» دابگرە و دووبارە بیکەرەوە.');
        }
      }, 1100);
    }
    function onVisible() {
      // Phones stop the camera in the background; start it again on return.
      if (stopped) return;
      // A background/foreground round trip can finish before a worker
      // returns. Discard its previous read even if the page is visible now.
      revision++;
      clearTimeout(resumeTimer);
      firstRead = null;
      // The same label may be in front of the camera on return. Hidden
      // time is not evidence that its sorting QR has left the frame.
      companionsMissingSince = 0;
      restPixels = null;
      requireFull = false;
      // Do not process the last frame presented before leaving the tab.
      lastExposure = exposure();
      if (doc.visibilityState !== 'visible') return;
      if (!reviewing) setHint(hint);
      if (!track || track.readyState === 'ended') {
        track?.removeEventListener('unmute', resumePreview);
        if (stream) stream.getTracks().forEach((t) => t.stop());
        start().catch(() => { hintEl.textContent = 'کامێرا نەکرایەوە. «تەواو» دابگرە و دووبارە هەوڵ بدە.'; });
      } else if (!opening) resumePreview();
    }
    function stop() {
      if (stopped) return;
      stopped = true;
      clearTimeout(timer);
      clearTimeout(resumeTimer);
      if (frameCallback) video.cancelVideoFrameCallback?.(frameCallback);
      track?.removeEventListener('unmute', resumePreview);
      if (stream) stream.getTracks().forEach((t) => t.stop());
      video.pause();
      video.srcObject = null;
      if (sample) sample.canvas.width = 0;
      if (monitor) monitor.canvas.width = 0;
      if (stripes) stripes.width = 0;
      restPixels = null;
      el.remove();
      if(inDialog) host.removeEventListener('close',stop);
      doc.removeEventListener('keydown', onKey, true);
      doc.removeEventListener('visibilitychange', onVisible);
      root.removeEventListener('pagehide', stop);
      root.removeEventListener('gc:languagechange', lightLabel);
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
      if ((parcels && !waybillOnly) || customerOnly) getWorker().then(releaseWorkerLater, () => {});
      // A native format query can stall even with the local reader ready.
      // Use the first available decoder, and keep supplementary formats
      // when the other one finishes. A failed probe isn't a usable decoder.
      const probing = deadline(nativeDetector(), 1500, 'detector_timeout')
        .then(found => { if (!stopped) detector = found; }, () => {});
      await start();
      if (!stopped && !decoder && !detector) await Promise.race([warming, probing]);
      if (!stopped && !decoder && !detector) {
        await deadline(Promise.all([warming, probing]), 2000, 'warming').catch(() => {});
      }
      if (!stopped && !detector && !decoder) {
        await jsFallback().catch(async err => {
          await warming;
          if (!decoder && !detector && !stopped) throw err;
        });
      } else if (!stopped && detector && !decoder) {
        warming.then(() => { if (!stopped && !decoder) jsFallback().catch(() => {}); });
      }
    } catch (e) {
      stop();
      throw e && /^camera_/.test(e.message) ? e : new Error('label_reader_unavailable');
    }
    if (!stopped) timer = setTimeout(tick, 0);
    return ctl;
  }

  api.prepare = prepare;
  api.confirmCustomer = confirmCustomer;
  api.confirmLoad = confirmLoad;
  api.confirmFinish = confirmFinish;
  api.previewCapture = previewCapture;
  api.read = read;
  api.scan = scan;
  api.live = live;
  root.gcLabelReader = api;
})(typeof window !== 'undefined' ? window : null);
