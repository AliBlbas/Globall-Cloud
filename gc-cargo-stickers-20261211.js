/*
 * Globall Cloud — carton stickers (ستیکەری کارتۆن).
 *
 * Goods that arrive without a courier label (laptops, hand-marked cartons…)
 * get one sticker per carton when they are received: the customer's GC code
 * (or name), a CODE128 barcode and a QR code of the carton code
 * (GC-244-7F3A09C2-C001), the route and load, the item type, when and where
 * it was received, and "carton 1 / 3". Scanning either code later names the
 * customer, the load and the carton, and the same carton cannot be received
 * twice. The server registers the codes (cargo-loads); this file only draws
 * and prints them.
 *
 * Every registered code counts as a carton, so parcels that already have the
 * courier's barcode get name labels: the same paper with the customer's code
 * or name large, and no barcode. They are not registered and never counted.
 *
 * Printing happens in this page (no pop-up): the sheet is added to the page,
 * an @page rule sets the paper size, and print CSS hides everything else.
 * Safari does not know the size in @page: it lays the page out 1.25 times as
 * wide as the paper is in points and shrinks what is wider. So the rows have a
 * fixed width, nothing around them is clipped, a row is never split, and the
 * heights leave room for the date and address Safari prints on every page.
 *
 * window.gcCargoStickers = { SIZES, size(), setSize(id), mount(el, set), print(set, { size }),
 *   names(el, set, { count, place }) }
 * A set is what cargo-loads returns as sticker_set:
 *   { gc_code, name, item_type, load_code, origin, mode,
 *     stickers: [{ code, carton, total, created_at }] }
 */
(() => {
  'use strict';
  if (window.gcCargoStickers) return;

  const SIZES = {
    '100x150': { label: '\u2066100×150 mm\u2069 · پرینتەری لیبڵ \u20664×6\u2069', page: '100mm 150mm', margin: '0', perRow: 1 },
    '100x100': { label: '\u2066100×100 mm\u2069 · لیبڵی چوارگۆشە', page: '100mm 100mm', margin: '0', perRow: 1 },
    a4: { label: '\u2066A4\u2069 · 8 ستیکەر لە پەڕەیەک', page: 'A4 portrait', margin: '5mm', perRow: 2 },
  };
  const KEY = 'gcStickerSize';
  const ORIGIN = { dubai: ['DUBAI', 'Asia/Dubai', 'Dubai'], china: ['CHINA', 'Asia/Shanghai', 'China'], usa: ['USA', '', 'USA'], erbil: ['ERBIL', 'Asia/Baghdad', 'Erbil'] };
  const MODE = { land: 'LAND', air: 'AIR', sea: 'SEA' };
  const SVG = 'http://www.w3.org/2000/svg';

  const size = () => { try { const v = localStorage.getItem(KEY); return SIZES[v] ? v : '100x150'; } catch { return '100x150'; } };
  const setSize = (v) => { if (!SIZES[v]) return; try { localStorage.setItem(KEY, v); } catch { /* private mode */ } };

  // 2026-12-11 14:32, in the time zone of the warehouse that received the goods.
  function when(iso, origin) {
    const d = new Date(iso || Date.now());
    if (Number.isNaN(d.getTime())) return '';
    const tz = ORIGIN[origin]?.[1] || undefined;
    let parts;
    try { parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d); }
    catch { parts = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d); }
    const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day} ${p.hour === '24' ? '00' : p.hour}:${p.minute}`;
  }
  const routeLine = (set) => `${ORIGIN[set.origin]?.[0] || String(set.origin || '').toUpperCase()} → ERBIL · ${MODE[set.mode] || String(set.mode || '').toUpperCase()} · LOAD ${set.load_code || '—'}`;
  // A sticker made after its carton arrived was made in Erbil, for goods that the origin did not register.
  const madeAt = (set, s) => s.place ? s.place : s.erbil_scanned_at && new Date(s.erbil_scanned_at) <= new Date(s.created_at) ? 'erbil' : set.origin;
  const placeTime = (set, s) => `${when(s.created_at, madeAt(set, s))} · ${ORIGIN[madeAt(set, s)]?.[2] || ''}`.replace(/ · $/, '');

  function el(tag, cls, text, attrs) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    if (attrs) for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    return n;
  }

  function barcode(code) {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('class', 'gcs-barsvg');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Barcode ' + code);
    if (typeof window.JsBarcode !== 'function') return null;
    try {
      window.JsBarcode(svg, code, { format: 'CODE128', width: 2, height: 80, margin: 0, displayValue: false, background: '#ffffff', lineColor: '#000000' });
      svg.setAttribute('preserveAspectRatio', 'none');
      return svg;
    } catch { return null; }
  }
  // The QR library returns SVG text: parse it as SVG and keep only <svg> with its paths.
  function qr(code) {
    if (!/^[A-Z0-9][A-Z0-9._/-]{3,59}$/.test(code) || !window.QRCode || typeof window.QRCode.toString !== 'function') return null;
    try {
      // The local qrcode SVG renderer's callback runs synchronously. Keep a print tap
      // in its original event handler, including in embedded iPhone browsers.
      let text;
      window.QRCode.toString(code, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } },
        (error, result) => { if (!error) text = result; });
      if (!text) return null;
      const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
      const svg = doc.documentElement;
      if (!svg || svg.namespaceURI !== SVG || svg.localName !== 'svg' || doc.getElementsByTagName('parsererror').length) return null;
      for (const n of [...svg.querySelectorAll('*')]) if (!['path', 'rect'].includes(n.localName)) n.remove();
      for (const n of [svg, ...svg.querySelectorAll('*')]) for (const a of [...n.attributes]) if (/^on/i.test(a.name) || /href$/i.test(a.name)) n.removeAttribute(a.name);
      return document.importNode(svg, true);
    } catch { return null; }
  }

  // A name label has no barcode, so its text fills the width of the paper (in mm; the letters are about 0.68 em wide).
  const WIDE = { '100x150': 89.5, '100x100': 91.5, a4: 92 };
  function bigText(text, sizeId, isCode) {
    const n = Math.max(1, [...String(text)].length), a4 = sizeId === 'a4';
    if (isCode) return Math.max(a4 ? 18 : 22, Math.min(a4 ? 34 : 60, WIDE[sizeId] * 72 / 25.4 / (n * .68)));
    return (a4 ? [28, 22, 18] : [46, 32, 24])[n <= 10 ? 0 : n <= 24 ? 1 : 2];
  }

  // One sticker. Text is set with textContent; the QR markup comes from the QR library.
  function label(set, s, sizeId = size()) {
    const a = el('article', s.code ? 'gcs-label' : 'gcs-label gcs-plain', null, { translate: 'no' });
    const top = el('header', 'gcs-top');
    top.append(el('span', 'gcs-brand', 'GLOBALL CLOUD · WAREHOUSE'));
    const count = el('span', 'gcs-count', null, { dir: 'ltr' });
    if (s.parcel_count) {
      count.classList.add('gcs-packed');
      count.append(el('b','',s.parcel_count),document.createTextNode(s.parcel_count === 1 ? ' PARCEL' : ' PARCELS'));
    } else count.append(el('b', '', s.carton), document.createTextNode(' / ' + s.total));
    top.append(count);
    a.append(top);

    const who = el('div', 'gcs-who');
    const id = el('div', 'gcs-id');
    if (set.gc_code) {
      const gc = el('div', 'gcs-gc', set.gc_code, { dir: 'ltr' });
      // Reserve the QR and its quiet zone, even for longer customer numbers.
      if (s.code) {
        const [limit, mm] = { '100x150': [36, 54], '100x100': [28, 67], a4: [22, 73] }[sizeId];
        gc.style.fontSize = Math.min(limit, mm * 72 / 25.4 / (String(set.gc_code).length * .65)).toFixed(1) + 'pt';
      }
      id.append(gc);
      if (set.name && set.name !== set.gc_code) id.append(el('div', 'gcs-name', set.name, { dir: 'auto' }));
    } else {
      id.append(el('div', 'gcs-gc gcs-gc-name', set.name || '—', { dir: 'auto' }));
    }
    who.append(id);
    a.append(who);
    if (s.code) {
      const q = qr(s.code);
      if (q) { const box = el('div', 'gcs-qr'); box.append(q); who.append(box); }
      const bars = barcode(s.code);
      if (bars) { const box = el('div', 'gcs-bar'); box.append(bars); a.append(box); }
      const caption = el('div', 'gcs-code', s.code, { dir: 'ltr' });
      const limit = { '100x150': 13, '100x100': 12, a4: 10 }[sizeId];
      caption.style.fontSize = Math.min(limit, WIDE[sizeId] * 72 / 25.4 / (s.code.length * .65)).toFixed(1) + 'pt';
      a.append(caption);
    } else id.firstChild.style.fontSize = bigText(set.gc_code || set.name || '—', sizeId, !!set.gc_code).toFixed(1) + 'pt';
    a.append(el('div', 'gcs-route', routeLine(set), { dir: 'ltr' }));
    const meta = el('div', 'gcs-meta', null, { dir: 'ltr' });
    meta.append(el('span', 'gcs-type', set.item_type || ''), el('span', 'gcs-when', placeTime(set, s)));
    a.append(meta);
    return a;
  }

  // The staff page styles with id-level selectors (body:has(#app), #glModal b), so the
  // sticker rules use :not(#gcsNone) to outrank them on screen and on paper. The colour of the
  // page itself comes from a layer (app/staff-workspace.css), so only a rule in that layer changes it.
  const CSS = `
.gcs-label{box-sizing:border-box;background:#fff;color:#000;font-family:Vazirmatn,Arial,"Segoe UI",sans-serif;display:flex;flex-direction:column;overflow:hidden;direction:ltr;text-align:left;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.gcs-label *{box-sizing:border-box}
.gcs-top{display:flex;justify-content:space-between;align-items:center;border-bottom:.4mm solid #000;padding-bottom:1.5mm}
.gcs-brand{font-weight:800;letter-spacing:.06em;font-size:8pt}
.gcs-count{font-size:12pt;font-weight:700;line-height:1.2;white-space:nowrap;border:.4mm solid #000;border-radius:1.5mm;padding:.3mm 2mm}
.gcs-count b{font-size:17pt}
.gcs-count.gcs-packed{font-size:9pt}
.gcs-count.gcs-packed b{font-size:13pt}
.gcs-s-a4 .gcs-count.gcs-packed{font-size:8pt}
.gcs-who{display:flex;gap:3mm;align-items:center;justify-content:space-between;margin-top:2mm;min-height:0}
.gcs-id{min-width:0;flex:1}
.gcs-gc{font-weight:900;font-size:30pt;line-height:1.05;letter-spacing:.01em;overflow-wrap:anywhere}
.gcs-gc-name{font-size:20pt;line-height:1.3;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.gcs-name{font-size:13pt;line-height:1.35;font-weight:700;margin-top:1mm;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.gcs-qr{flex:none;width:24mm;height:24mm}
.gcs-qr svg{display:block;width:100%;height:100%}
.gcs-bar{margin:3mm 3mm 0;flex:none}
.gcs-barsvg{display:block;width:100%;height:26mm}
.gcs-code{font:700 12pt/1.2 ui-monospace,Menlo,Consolas,monospace;text-align:center;margin-top:1.2mm;letter-spacing:.04em}
.gcs-route{margin-top:auto;font-weight:800;font-size:11pt;line-height:1.3;border-top:.4mm solid #000;padding-top:1.5mm}
.gcs-meta{display:flex;justify-content:space-between;gap:2mm;font-size:9.5pt;line-height:1.3;margin-top:1mm}
.gcs-type{font-weight:800}
.gcs-s-100x150 .gcs-label{width:99.5mm;height:138mm;padding:5mm 5mm 4mm}
.gcs-s-100x150 .gcs-who{margin-top:5mm}
.gcs-s-100x150 .gcs-gc{font-size:36pt}
.gcs-s-100x150 .gcs-qr{width:32mm;height:32mm}
.gcs-s-100x150 .gcs-bar{margin-top:7mm}
.gcs-s-100x150 .gcs-barsvg{height:40mm}
.gcs-s-100x150 .gcs-code{font-size:13pt;margin-top:2mm}
.gcs-s-100x150 .gcs-route{font-size:12pt}
.gcs-s-100x150 .gcs-meta{font-size:11pt}
.gcs-s-100x100 .gcs-label{width:99.5mm;height:93mm;padding:4mm}
.gcs-s-100x100 .gcs-gc{font-size:28pt}
.gcs-s-100x100 .gcs-qr{width:21mm;height:21mm}
.gcs-s-100x100 .gcs-barsvg{height:20mm}
.gcs-s-a4 .gcs-label{width:99.5mm;height:66mm;padding:3mm 3.5mm;border:.3mm dashed #777}
.gcs-s-a4 .gcs-who{margin-top:1.5mm}
.gcs-s-a4 .gcs-gc{font-size:22pt}
.gcs-s-a4 .gcs-gc-name{font-size:15pt}
.gcs-s-a4 .gcs-name{font-size:10pt;margin-top:.5mm}
.gcs-s-a4 .gcs-qr{width:16mm;height:16mm}
.gcs-s-a4 .gcs-bar{margin-top:1.5mm}
.gcs-s-a4 .gcs-barsvg{height:12.5mm}
.gcs-s-a4 .gcs-code{font-size:10pt}
.gcs-s-a4 .gcs-route{font-size:9pt}
.gcs-s-a4 .gcs-meta{font-size:8.5pt}
.gcs-s-a4 .gcs-count b{font-size:14pt}
.gcs-plain .gcs-who{flex:1;margin:2mm 0}
.gcs-plain .gcs-id{text-align:center}
.gcs-plain .gcs-gc{line-height:1.1}
.gcs-plain .gcs-gc-name{-webkit-line-clamp:6}
.gcs-plain .gcs-name{font-size:24pt;margin-top:4mm;-webkit-line-clamp:4}
.gcs-s-100x100 .gcs-plain .gcs-name{font-size:18pt;margin-top:2mm;-webkit-line-clamp:3}
.gcs-s-a4 .gcs-plain .gcs-gc-name{-webkit-line-clamp:3}
.gcs-s-a4 .gcs-plain .gcs-name{font-size:14pt;margin-top:1.5mm;-webkit-line-clamp:2}
#gcStickerSheet{display:none;width:99.5mm;direction:ltr;color:#000;background:#fff}
#gcStickerSheet.gcs-s-a4{width:199mm}
.gcs-row{display:flex;break-inside:avoid;page-break-inside:avoid}
.gcs-s-100x150 .gcs-row:not(:last-child),.gcs-s-100x100 .gcs-row:not(:last-child){break-after:page;page-break-after:always}
@media print{
  html.gcs-printing:not(#gcsNone):not(#gcsNone),html.gcs-printing>body:not(#gcsNone):not(#gcsNone){color-scheme:light!important;direction:ltr!important;width:auto!important;min-width:0!important;max-width:none!important;height:auto!important;min-height:0!important;overflow:visible!important;position:static!important;background:#fff none!important;margin:0!important;padding:0!important;border:0!important}
  html.gcs-printing::before,html.gcs-printing::after,html.gcs-printing>body:not(#gcsNone)::before,html.gcs-printing>body:not(#gcsNone)::after{display:none!important;content:none!important;background:none!important}
  html.gcs-printing body>*:not(#gcStickerSheet){display:none!important}
  html.gcs-printing #gcStickerSheet{display:block!important;position:static!important;background:#fff!important;margin:0!important;padding:0!important}
}
@layer staff-workspace{@media print{html.gcs-printing>body:not(#gcsNone){background:#fff none!important}}}
.gcs-box{display:flex;flex-wrap:wrap;gap:14px;align-items:flex-start}
.gcs-preview{flex:none;overflow:hidden;border-radius:10px;box-shadow:0 2px 12px rgba(0,0,0,.18);background:#fff;direction:ltr}
/* The iOS compatibility sheet limits articles to 100% of their parent.
   Set a physical parent width before scaling, never a second 210px limit. */
.gcs-preview>div{transform-origin:0 0;max-width:none!important}
.gcs-preview,#gcStickerSheet{-webkit-text-size-adjust:100%;text-size-adjust:100%}
.gcs-preview .gcs-label,#gcStickerSheet .gcs-label{max-width:none!important;flex:none;display:flex!important;flex-direction:column}
.gcs-label .gcs-gc:not(.gcs-gc-name),.gcs-label .gcs-code{white-space:nowrap!important;overflow-wrap:normal!important}
@media(max-width:640px){.gcs-box .gcs-preview-wrap{align-self:center;max-width:100%}}
.gcs-preview .gcs-label,#gcStickerSheet .gcs-label{margin:0!important;direction:ltr!important;text-align:left!important;background:#fff!important}
.gcs-preview .gcs-label :not(#gcsNone),#gcStickerSheet .gcs-label :not(#gcsNone){color:#000!important;text-shadow:none!important;opacity:1!important;letter-spacing:inherit}
.gcs-preview .gcs-label .gcs-brand,#gcStickerSheet .gcs-label .gcs-brand{letter-spacing:.06em}
.gcs-side{flex:1;min-width:200px}
.gcs-side,.gcs-names{display:grid;gap:8px;align-content:start}
.gcs-side .gcs-title{font-weight:800}
.gcs-side select{width:100%}
.gcs-side small{line-height:1.6}
.gcs-files,.gcs-file-actions{display:grid;gap:8px;min-width:0}
.gcs-files>[hidden],.gcs-files>:empty{display:none!important}
.gcs-file-actions{grid-template-columns:repeat(2,minmax(0,1fr))}
.gcs-file-actions [data-sticker-share]{grid-column:1/-1}
.gcs-files .btn{min-height:44px;min-width:0;white-space:normal;text-align:center;justify-content:center;line-height:1.45;padding-inline:8px;text-decoration:none}
.gcs-files a.btn{display:flex;align-items:center}
.gcs-files>small{display:block}
`;
  function ensureCss() {
    if (document.getElementById('gcStickerCss')) return;
    const s = document.createElement('style');
    s.id = 'gcStickerCss';
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  const MM = 96 / 25.4;
  const DIM = { '100x150': [99.5, 138], '100x100': [99.5, 93], a4: [99.5, 66] };

  // A small picture of the first sticker, at the chosen size.
  function preview(box, set, sizeId) {
    ensureCss();
    const s = set.stickers?.[0];
    if (!s) return;
    const [w, h] = DIM[sizeId], k = 210 / (w * MM);
    const frame = el('div', 'gcs-preview');
    frame.style.width = Math.round(w * MM * k) + 'px';
    frame.style.height = Math.round(h * MM * k) + 'px';
    const inner = el('div', 'gcs-s-' + sizeId);
    inner.style.transform = 'scale(' + k.toFixed(4) + ')';
    inner.style.width = w + 'mm';
    inner.style.height = h + 'mm';
    inner.append(label(set, s, sizeId));
    frame.append(inner);
    box.replaceChildren(frame);
  }

  // Rows from the same registration can arrive in reverse order. Never assign new
  // numbers, mutate the server's list, or reorder separate registration batches.
  function inCartonOrder(set) {
    const list = set?.stickers;
    if (!list || list.length < 2 || !list[0].code) return set;
    const prefix = String(list[0].code).replace(/-C\d+$/, '');
    if (!list.every(s => s.code?.startsWith(prefix + '-C') && Number(s.carton) > 0)) return set;
    return { ...set, stickers: [...list].sort((a, b) => a.carton - b.carton) };
  }

  // One print at a time. An iPhone says that printing has ended while its print window is still open, and draws the page again
  // when the paper or the number of copies is changed there: the sheet stays in the page, unseen, until the page is touched.
  let turn = 0, cleanup = null;
  async function print(set, opts = {}) {
    const stickers = inCartonOrder(set)?.stickers || [];
    if (!stickers.length) return false;
    ensureCss();
    cleanup?.();
    const mine = ++turn, id = SIZES[opts.size] ? opts.size : size(), { page, margin, perRow } = SIZES[id];
    const sheet = el('div', 'gcs-s-' + id, null, { id: 'gcStickerSheet', 'aria-hidden': 'true' });
    for (let i = 0; i < stickers.length; i++) {
      if (i % perRow === 0) sheet.append(el('div', 'gcs-row'));
      const article = label(set, stickers[i], id);
      if (stickers[i].code && (!article.querySelector('.gcs-qr svg') || !article.querySelector('.gcs-barsvg'))) {
        opts.onBlocked?.();
        return false; // Never print a registered carton with a missing symbol.
      }
      sheet.lastChild.append(article);
    }
    if (mine !== turn) return false;
    const pageCss = el('style', '', `@page{size:${page};margin:${margin}}`, { id: 'gcStickerPage' });
    document.head.appendChild(pageCss);
    window.GCLocale?.apply(sheet);
    document.body.appendChild(sheet);
    document.documentElement.classList.add('gcs-printing');
    let observed = false, check;
    const stopWatching = () => {
      clearTimeout(check);
      window.removeEventListener('beforeprint', seen);
      window.removeEventListener('afterprint', seen);
    };
    const seen = () => { observed = true; stopWatching(); };
    const done = cleanup = () => {
      stopWatching();
      cleanup = null;
      window.removeEventListener('pointerdown', done, true);
      window.removeEventListener('keydown', done, true);
      document.documentElement.classList.remove('gcs-printing');
      sheet.remove(); pageCss.remove();
    };
    // Preserve batching for programmatic reprints. A real tap must reach print()
    // before the browser leaves the gesture, even if a font has not loaded.
    if (!opts.direct) {
      try { await document.fonts?.ready; } catch { /* no font API */ }
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      if (mine !== turn) return false;
    }
    if (opts.onBlocked) {
      window.addEventListener('beforeprint', seen);
      window.addEventListener('afterprint', seen);
    }
    try {
      void sheet.offsetHeight;
      window.print();
    } catch {
      if (cleanup === done) { done(); opts.onBlocked?.(); }
      return false;
    }
    // Some webviews implement print() as a silent no-op. There is no success
    // return value. Offer the same batch as a PDF, never start a second print.
    if (opts.onBlocked && !observed && cleanup === done) check = setTimeout(() => {
      stopWatching();
      if (cleanup === done && !observed) opts.onBlocked();
    }, 550);
    setTimeout(() => {
      if (cleanup !== done) return;
      window.addEventListener('pointerdown', done, true);
      window.addEventListener('keydown', done, true);
    }, 600);
    return true;
  }

  function fileTools(draw, sel) {
    const area = el('div', 'gcs-files');
    const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const pdf = el('button', 'btn', apple ? 'چاپ بە PDF' : 'داگرتنی PDF', { type: 'button', 'data-sticker-pdf': '' });
    const status = el('small', 'muted', '', { role: 'status', 'aria-live': 'polite', 'data-sticker-status': '' });
    const actions = el('div', 'gcs-file-actions');
    area.append(pdf, status, actions);
    let job, version = 0;
    const message = value => {
      status.textContent = value;
      window.GCLocale?.apply(area);
    };
    function reset() {
      version++;
      job?.abort();
      job = null;
      actions.replaceChildren();
      status.textContent = '';
      pdf.hidden = pdf.disabled = false;
    }
    async function prepare(manual = false) {
      const set = draw();
      if (!set?.stickers?.length || !area.isConnected) return;
      // A print button near the bottom of a phone can leave these options below
      // the fold. Reveal the controls without moving focus or opening a popup.
      if (job) { area.scrollIntoView({ block: 'nearest' }); return; }
      const id = sel.value, control = job = new AbortController();
      const { signal } = control;
      const observer = new MutationObserver(() => { if (!area.isConnected) reset(); });
      observer.observe(document.body, { childList: true, subtree: true });
      window.addEventListener('pagehide', reset, { once: true });
      let url;
      signal.addEventListener('abort', () => {
        observer.disconnect();
        window.removeEventListener('pagehide', reset);
        if (url) URL.revokeObjectURL(url);
      }, { once: true });
      pdf.disabled = true;
      message('ستیکەرەکان بۆ چاپ ئامادە دەکرێن…');
      try {
        const { cartonPdf } = await import('/app/carton-label-pdf.js?v=20261228-cartons-1');
        if (signal.aborted) return;
        const labels = set.stickers.map(s => ({
          code: s.code, count: s.parcel_count ? s.parcel_count + (s.parcel_count === 1 ? ' PARCEL' : ' PARCELS') : s.carton + ' / ' + s.total,
          who: set.gc_code || set.name || '—', name: set.gc_code && set.name !== set.gc_code ? set.name : '',
          route: routeLine(set), item: set.item_type, when: placeTime(set, s),
        }));
        const blob = await cartonPdf(labels, id, signal);
        if (signal.aborted || !area.isConnected) return;
        const filename = 'Globall-Cloud-' + (labels[0].code ? 'Cartons-' : 'Names-') + labels.length + '-' + id + '.pdf';
        url = URL.createObjectURL(blob);
        const open = el('a', 'btn', 'PDF بکەرەوە', { href: url, target: '_blank', rel: 'noopener noreferrer', 'data-sticker-open': '' });
        const save = el('a', 'btn', 'داگرتنی PDF', { href: url, download: filename, 'data-sticker-download': '' });
        let files;
        try {
          const file = new File([blob], filename, { type: 'application/pdf' });
          if (navigator.share && navigator.canShare?.({ files: [file] })) files = [file];
        } catch { /* The local links work without Web Share. */ }
        if (files) {
          const share = el('button', 'btn', 'هاوبەشکردن و چاپ', { type: 'button', 'data-sticker-share': '' });
          share.addEventListener('click', async () => {
            share.disabled = true;
            try { await navigator.share({ files }); }
            catch (error) {
              if (!signal.aborted && error?.name !== 'AbortError') message('PDF بکەرەوە و لە مینیوی هاوبەشکردن چاپکردن هەڵبژێرە.');
            } finally { share.disabled = false; }
          });
          actions.append(share);
        }
        actions.append(open, save);
        pdf.hidden = true;
        message(files ? 'لە مینیوی هاوبەشکردن، چاپکردن هەڵبژێرە.' : apple
          ? 'PDF بکەرەوە و لە مینیوی هاوبەشکردن چاپکردن هەڵبژێرە.'
          : 'ئەگەر پەنجەرەی چاپ نەکرایەوە، PDF بکەرەوە و چاپی بکە.');
        area.scrollIntoView({ block: 'nearest' });
        if (manual && !apple) save.click();
      } catch {
        if (signal.aborted) return;
        reset();
        message('PDF ئامادە نەبوو. پەیوەندیی ئینتەرنێت بپشکنە و دووبارە هەوڵ بدە.');
        area.scrollIntoView({ block: 'nearest' });
      }
    }
    pdf.addEventListener('click', () => prepare(true));
    const fallback = () => {
      const current = version;
      return () => { if (current === version && area.isConnected) prepare(); };
    };
    return { area, prepare, reset, fallback };
  }

  // The preview beside its controls. draw() revalidates the current quantity.
  function panel(root, title, draw) {
    ensureCss();
    root.textContent = '';
    const box = el('div', 'gcs-box');
    const pv = el('div', 'gcs-preview-wrap');
    const side = el('div', 'gcs-side');
    side.append(el('div', 'gcs-title', title));
    const lab = el('label', 'gcs-size-label', 'قەبارەی کاغەز');
    const sel = el('select', 'field', null, { 'data-sticker-size': '' });
    for (const [k, v] of Object.entries(SIZES)) { const o = el('option', '', v.label, { value: k }); if (k === size()) o.selected = true; sel.append(o); }
    lab.append(sel);
    box.append(pv, side);
    root.append(box);
    const files = fileTools(draw, sel);
    const show = () => {
      files.reset();
      const set = draw();
      if (set) preview(pv, set, sel.value);
      else pv.replaceChildren();
    };
    sel.addEventListener('change', () => { setSize(sel.value); show(); });
    const send = async (btn, set) => {
      const onBlocked = files.fallback();
      btn.disabled = true;
      try { await print(set, { size: sel.value, direct: true, onBlocked }); }
      catch { onBlocked(); }
      finally { btn.disabled = false; }
    };
    return { side, lab, show, send, files };
  }


  // Preview, paper size and the print button, for the receive panel and a load line.
  function mount(root, set, { title } = {}) {
    const n = set?.stickers?.length || 0;
    root.textContent = '';
    if (!n) return;
    set = inCartonOrder(set);
    const packed = !!set.stickers[0].parcel_count;
    const { side, lab, show, send, files } = panel(root, title || (n + ' ستیکەر · ' + (set.gc_code || set.name || '')), () => set);
    const btn = el('button', 'btn primary', packed ? 'چاپی ستیکەری کارتۆن' : 'چاپکردنی ' + n + ' ستیکەر', { type: 'button', 'data-sticker-print': '' });
    side.append(lab, btn, files.area, el('small', 'muted', packed ? 'ئەم ستیکەرە لە دەرەوەی کارتۆنەکە بلکێنە. لە هەولێر تەنها ئەمە سکان بکە.' : 'هەر کارتۆنێک ستیکەرێکی خۆی هەیە (' + n + ' کارتۆن). بە سکانکردنی بارکۆد یان QR، ناوی کڕیار و بار و ژمارەی کارتۆن دەردەکەوێت.'));
    show();
    btn.addEventListener('click', () => send(btn, set));
    return {
      pdf: files.prepare,
      // A different operator could have registered more labels during a refresh.
      // Only attach the fallback to the matching set of server-issued codes.
      fallbackFor(batch) {
        const requested = inCartonOrder(batch)?.stickers;
        if (requested?.length === n && requested.every((s, i) => s.code === set.stickers[i].code)) return files.fallback();
      },
    };
  }

  // Name labels for parcels that have their own barcode. Nothing is sent to the server.
  const MOST = 300;
  function names(root, set, { count = 1, place } = {}) {
    const many = (n) => ({ ...set, stickers: Array.from({ length: n }, (_, i) => ({ carton: i + 1, total: n, created_at: new Date().toISOString(), place })) });
    const n = el('input', 'field', null, { type: 'text', inputmode: 'numeric', maxlength: '4', autocomplete: 'off', dir: 'ltr', 'data-name-count': '' });
    n.value = String(Math.max(1, Math.min(MOST, count)));
    const wanted = () => {
      const v = Number(n.value.trim().replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (c) => String(c.charCodeAt(0) & 15)) || 0);
      return Number.isInteger(v) && v >= 1 && v <= MOST ? v : 0;
    };
    const { side, lab, show, send, files } = panel(root, 'ستیکەری ناو', () => {
      const v = wanted();
      if (v) return many(v);
      bad.hidden = false;
      return null;
    });
    const form = el('form', 'gcs-names', null, { novalidate: '' });
    const field = el('label', 'gcs-size-label', 'چەند ستیکەر؟');
    field.append(n);
    const bad = el('div', 'gl-dup', 'ژمارەی ستیکەر لە 1 تا 300 بێت', { role: 'alert' });
    const btn = el('button', 'btn primary', 'چاپکردن', { type: 'submit', 'data-name-print': '' });
    bad.hidden = true;
    form.append(field, lab, bad, btn, files.area, el('small', 'muted', 'ژمارەی کارتۆن ناگۆڕێت. بۆ سکانکردن بارکۆدی سەر پارسێلەکە خۆی بەکاربهێنە.'));
    side.append(form);
    show();
    n.addEventListener('input', () => { bad.hidden = true; show(); });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = wanted();
      if (v) send(btn, many(v)); else { bad.hidden = false; n.focus(); }
    });
    // The number is mostly right: on a phone the keyboard would only cover the print button.
    if (matchMedia('(pointer: coarse)').matches) btn.focus({ preventScroll: true }); else { n.focus({ preventScroll: true }); n.select(); }
    form.scrollIntoView({ block: 'nearest' });
  }

  window.gcCargoStickers = { SIZES, size, setSize, mount, names, print, when, routeLine };
})();
