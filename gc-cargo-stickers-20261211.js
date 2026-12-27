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
 * Printing happens in this page (no pop-up): the sheet is added to the page,
 * an @page rule sets the paper size, and print CSS hides everything else.
 *
 * window.gcCargoStickers = { SIZES, size(), setSize(id), mount(el, set), print(set, { size }) }
 * A set is what cargo-loads returns as sticker_set:
 *   { gc_code, name, item_type, load_code, origin, mode,
 *     stickers: [{ code, carton, total, created_at }] }
 */
(() => {
  'use strict';
  if (window.gcCargoStickers) return;

  const SIZES = {
    '100x150': { label: '\u2066100×150 mm\u2069 · پرینتەری لیبڵ \u20664×6\u2069', page: '100mm 150mm', margin: '0', perPage: 1 },
    '100x100': { label: '\u2066100×100 mm\u2069 · لیبڵی چوارگۆشە', page: '100mm 100mm', margin: '0', perPage: 1 },
    a4: { label: '\u2066A4\u2069 · 6 ستیکەر لە پەڕەیەک', page: 'A4 portrait', margin: '8mm', perPage: 6 },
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
  const madeAt = (set, s) => s.erbil_scanned_at && new Date(s.erbil_scanned_at) <= new Date(s.created_at) ? 'erbil' : set.origin;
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
      window.JsBarcode(svg, code, { format: 'CODE128', width: 2, height: 80, margin: 20, displayValue: false, background: '#ffffff', lineColor: '#000000' });
      svg.setAttribute('preserveAspectRatio', 'none');
      return svg;
    } catch { return null; }
  }
  // The QR library returns SVG text: parse it as SVG and keep only <svg> with its paths.
  async function qr(code) {
    if (!/^[A-Z0-9][A-Z0-9._/-]{3,59}$/.test(code) || !window.QRCode || typeof window.QRCode.toString !== 'function') return null;
    try {
      const text = await window.QRCode.toString(code, { type: 'svg', margin: 4, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } });
      const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
      const svg = doc.documentElement;
      if (!svg || svg.namespaceURI !== SVG || svg.localName !== 'svg' || doc.getElementsByTagName('parsererror').length) return null;
      for (const n of [...svg.querySelectorAll('*')]) if (!['path', 'rect'].includes(n.localName)) n.remove();
      for (const n of [svg, ...svg.querySelectorAll('*')]) for (const a of [...n.attributes]) if (/^on/i.test(a.name) || /href$/i.test(a.name)) n.removeAttribute(a.name);
      return document.importNode(svg, true);
    } catch { return null; }
  }

  // One sticker. Text is set with textContent; the QR markup comes from the QR library.
  async function label(set, s) {
    const a = el('article', 'gcs-label', null, { translate: 'no' });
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
      id.append(el('div', 'gcs-gc', set.gc_code, { dir: 'ltr' }));
      if (set.name && set.name !== set.gc_code) id.append(el('div', 'gcs-name', set.name, { dir: 'auto' }));
    } else {
      id.append(el('div', 'gcs-gc gcs-gc-name', set.name || '—', { dir: 'auto' }));
    }
    who.append(id);
    const q = await qr(s.code);
    if (q) { const box = el('div', 'gcs-qr'); box.append(q); who.append(box); }
    a.append(who);

    const bars = barcode(s.code);
    if (bars) { const box = el('div', 'gcs-bar'); box.append(bars); a.append(box); }
    a.append(el('div', 'gcs-code', s.code, { dir: 'ltr' }));
    a.append(el('div', 'gcs-route', routeLine(set), { dir: 'ltr' }));
    const meta = el('div', 'gcs-meta', null, { dir: 'ltr' });
    meta.append(el('span', 'gcs-type', set.item_type || ''), el('span', 'gcs-when', placeTime(set, s)));
    a.append(meta);
    return a;
  }

  // The staff page styles with id-level selectors (body:has(#app), #glModal b), so the
  // sticker rules use :not(#gcsNone) to outrank them on screen and on paper.
  const CSS = `
.gcs-label{box-sizing:border-box;background:#fff;color:#000;font-family:Vazirmatn,Arial,"Segoe UI",sans-serif;display:flex;flex-direction:column;overflow:hidden;direction:ltr;text-align:left;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.gcs-label *{box-sizing:border-box}
.gcs-top{display:flex;justify-content:space-between;align-items:center;border-bottom:.4mm solid #000;padding-bottom:1.5mm}
.gcs-brand{font-weight:800;letter-spacing:.06em;font-size:8pt}
.gcs-count{font-size:12pt;font-weight:700;white-space:nowrap;border:.4mm solid #000;border-radius:1.5mm;padding:.3mm 2mm}
.gcs-count b{font-size:17pt}
.gcs-count.gcs-packed{font-size:9pt}
.gcs-count.gcs-packed b{font-size:13pt}
.gcs-s-a4 .gcs-count.gcs-packed{font-size:8pt}
.gcs-who{display:flex;gap:3mm;align-items:center;justify-content:space-between;margin-top:2mm;min-height:0}
.gcs-id{min-width:0;flex:1}
.gcs-gc{font-weight:900;font-size:30pt;line-height:1.05;letter-spacing:.01em;overflow-wrap:anywhere}
.gcs-gc-name{font-size:20pt;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.gcs-name{font-size:13pt;font-weight:700;margin-top:1mm;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.gcs-qr{flex:none;width:24mm;height:24mm}
.gcs-qr svg{display:block;width:100%;height:100%}
.gcs-bar{margin:3mm 3mm 0;flex:none}
.gcs-barsvg{display:block;width:100%;height:26mm}
.gcs-code{font:700 12pt/1.2 ui-monospace,Menlo,Consolas,monospace;text-align:center;margin-top:1.2mm;letter-spacing:.04em}
.gcs-route{margin-top:auto;font-weight:800;font-size:11pt;border-top:.4mm solid #000;padding-top:1.5mm}
.gcs-meta{display:flex;justify-content:space-between;gap:2mm;font-size:9.5pt;margin-top:1mm}
.gcs-type{font-weight:800}
.gcs-s-100x150 .gcs-label{width:99.5mm;height:149mm;padding:5mm 5mm 4mm}
.gcs-s-100x150 .gcs-who{margin-top:5mm}
.gcs-s-100x150 .gcs-gc{font-size:36pt}
.gcs-s-100x150 .gcs-qr{width:32mm;height:32mm}
.gcs-s-100x150 .gcs-bar{margin-top:7mm}
.gcs-s-100x150 .gcs-barsvg{height:40mm}
.gcs-s-100x150 .gcs-code{font-size:13pt;margin-top:2mm}
.gcs-s-100x150 .gcs-route{font-size:12pt}
.gcs-s-100x150 .gcs-meta{font-size:11pt}
.gcs-s-100x100 .gcs-label{width:99.5mm;height:99mm;padding:4mm}
.gcs-s-100x100 .gcs-gc{font-size:28pt}
.gcs-s-100x100 .gcs-qr{width:21mm;height:21mm}
.gcs-s-100x100 .gcs-barsvg{height:20mm}
.gcs-s-a4 .gcs-label{width:94mm;height:67mm;padding:3mm 3.5mm;border:.3mm dashed #777}
.gcs-s-a4 .gcs-gc{font-size:22pt}
.gcs-s-a4 .gcs-gc-name{font-size:15pt}
.gcs-s-a4 .gcs-name{font-size:10.5pt}
.gcs-s-a4 .gcs-qr{width:16mm;height:16mm}
.gcs-s-a4 .gcs-bar{margin-top:2mm}
.gcs-s-a4 .gcs-barsvg{height:13mm}
.gcs-s-a4 .gcs-code{font-size:10pt}
.gcs-s-a4 .gcs-route{font-size:9pt}
.gcs-s-a4 .gcs-meta{font-size:8.5pt}
.gcs-s-a4 .gcs-count b{font-size:14pt}
#gcStickerSheet{display:none;direction:ltr;color:#000;background:#fff}
.gcs-page{break-after:page;page-break-after:always;overflow:hidden}
.gcs-label{break-inside:avoid;page-break-inside:avoid}
.gcs-s-100x150 .gcs-page{height:149mm}
.gcs-s-100x100 .gcs-page{height:99mm}
.gcs-page{background:#fff}
.gcs-s-a4 .gcs-page{height:auto;align-content:start}
.gcs-page:last-child{break-after:auto;page-break-after:auto}
.gcs-s-a4 .gcs-page{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-rows:67mm;gap:3mm 4mm;justify-content:start}
@media print{
  html.gcs-printing{color-scheme:light!important}
  html.gcs-printing,html.gcs-printing>body:not(#gcsNone){height:auto!important;min-height:0!important;overflow:visible!important;position:static!important;background:#fff none!important;margin:0!important;padding:0!important;border:0!important}
  html.gcs-printing::before,html.gcs-printing::after,html.gcs-printing>body:not(#gcsNone)::before,html.gcs-printing>body:not(#gcsNone)::after{display:none!important;content:none!important;background:none!important}
  html.gcs-printing,html.gcs-printing>body:not(#gcsNone){width:100%!important;max-width:none!important;min-width:0!important;display:block!important;transform:none!important;direction:ltr!important}
  html.gcs-printing #gcStickerSheet{width:100%!important;max-width:100%!important;min-width:0!important;transform:none!important}
  html.gcs-printing #gcStickerSheet .gcs-page{width:100%!important;max-width:100%!important;min-width:0!important;margin:0!important;break-inside:avoid;page-break-inside:avoid}
  html.gcs-printing #gcStickerSheet.gcs-s-a4 .gcs-page{display:flex!important;flex-wrap:wrap;justify-content:flex-start;align-content:flex-start;gap:0!important}
  html.gcs-printing #gcStickerSheet.gcs-s-a4 .gcs-label{width:48%!important;min-width:0!important;max-width:48%!important;margin:0 1% 3mm!important;flex:none!important}
  html.gcs-printing body>*:not(#gcStickerSheet){display:none!important}
  html.gcs-printing #gcStickerSheet{display:block!important;position:static!important;background:#fff!important;margin:0!important;padding:0!important;direction:ltr}
}
.gcs-box{display:flex;flex-wrap:wrap;gap:14px;align-items:flex-start}
.gcs-preview{flex:none;overflow:hidden;border-radius:10px;box-shadow:0 2px 12px rgba(0,0,0,.18);background:#fff;direction:ltr}
.gcs-preview>div{transform-origin:0 0}
.gcs-preview .gcs-label,#gcStickerSheet .gcs-label{direction:ltr!important;text-align:left!important;background:#fff!important}
.gcs-preview .gcs-label :not(#gcsNone),#gcStickerSheet .gcs-label :not(#gcsNone){color:#000!important;text-shadow:none!important;opacity:1!important;letter-spacing:inherit}
.gcs-preview .gcs-label .gcs-brand,#gcStickerSheet .gcs-label .gcs-brand{letter-spacing:.06em}
.gcs-side{flex:1;min-width:200px;display:grid;gap:8px;align-content:start}
.gcs-side .gcs-title{font-weight:800}
.gcs-side select{width:100%}
.gcs-side small{line-height:1.6}
`;
  function ensureCss() {
    if (document.getElementById('gcStickerCss')) return;
    const s = document.createElement('style');
    s.id = 'gcStickerCss';
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  const MM = 96 / 25.4;
  const DIM = { '100x150': [99.5, 149], '100x100': [99.5, 99], a4: [94, 67] };

  // A small picture of the first sticker, at the chosen size.
  async function preview(box, set, sizeId) {
    ensureCss();
    const s = set.stickers?.[0];
    box.textContent = '';
    if (!s) return;
    const [w, h] = DIM[sizeId], k = 210 / (w * MM);
    const frame = el('div', 'gcs-preview');
    frame.style.width = Math.round(w * MM * k) + 'px';
    frame.style.height = Math.round(h * MM * k) + 'px';
    const inner = el('div', 'gcs-s-' + sizeId);
    inner.style.transform = 'scale(' + k.toFixed(4) + ')';
    inner.append(await label(set, s));
    frame.append(inner);
    box.append(frame);
  }

  let cleanup = null;
  async function print(set, opts = {}) {
    const stickers = set?.stickers || [];
    if (!stickers.length) return false;
    ensureCss();
    if (cleanup) cleanup();
    const id = SIZES[opts.size] ? opts.size : size();
    const sheet = el('div', 'gcs-s-' + id, null, { id: 'gcStickerSheet', 'aria-hidden': 'true' });
    const per = SIZES[id].perPage;
    let page = null;
    for (let i = 0; i < stickers.length; i++) {
      if (i % per === 0) { page = el('section', 'gcs-page'); sheet.append(page); }
      page.append(await label(set, stickers[i]));
    }
    const pageCss = el('style', '', `@page{size:${SIZES[id].page};margin:${SIZES[id].margin}}`, { id: 'gcStickerPage' });
    document.head.appendChild(pageCss);
    window.GCLocale?.apply(sheet);
    document.body.appendChild(sheet);
    document.documentElement.classList.add('gcs-printing');
    // An inline !important background outranks every page rule while the stickers print.
    const bodyBg = [document.body.style.getPropertyValue('background'), document.body.style.getPropertyPriority('background')];
    document.body.style.setProperty('background', '#fff', 'important');
    let done = false;
    cleanup = () => {
      if (done) return;
      done = true; cleanup = null;
      document.documentElement.classList.remove('gcs-printing');
      if (bodyBg[0]) document.body.style.setProperty('background', bodyBg[0], bodyBg[1]); else document.body.style.removeProperty('background');
      sheet.remove(); pageCss.remove();
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    // Fonts and the barcode must be laid out before the print dialog takes its picture.
    try { await document.fonts?.ready; } catch { /* no font API */ }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    window.print();
    // Some phones do not send afterprint: tidy up at the next touch or key after the dialog.
    const tidy = () => { if (cleanup) cleanup(); };
    setTimeout(() => {
      window.addEventListener('pointerdown', tidy, { once: true, capture: true });
      window.addEventListener('keydown', tidy, { once: true, capture: true });
    }, 600);
    return true;
  }

  // Preview, paper size and the print button, for the receive panel and a load line.
  function mount(root, set, { title } = {}) {
    ensureCss();
    const n = set?.stickers?.length || 0;
    root.textContent = '';
    if (!n) return;
    const box = el('div', 'gcs-box');
    const pv = el('div', 'gcs-preview-wrap');
    const side = el('div', 'gcs-side');
    side.append(el('div', 'gcs-title', title || ('🏷️ ' + n + ' ستیکەر · ' + (set.gc_code || set.name || ''))));
    const lab = el('label', 'gcs-size-label', 'قەبارەی کاغەز');
    const sel = el('select', 'field', null, { 'data-sticker-size': '' });
    for (const [k, v] of Object.entries(SIZES)) { const o = el('option', '', v.label, { value: k }); if (k === size()) o.selected = true; sel.append(o); }
    lab.append(sel);
    const btn = el('button', 'btn primary', set.stickers[0]?.parcel_count ? 'چاپی ستیکەری کارتۆن' : '🖨️ چاپکردنی ' + n + ' ستیکەر', { type: 'button', 'data-sticker-print': '' });
    side.append(lab, btn, el('small', 'muted', set.stickers[0]?.parcel_count ? 'ئەم ستیکەرە لە دەرەوەی کارتۆنەکە بلکێنە. لە هەولێر تەنها ئەمە سکان بکە.' : 'هەر کارتۆنێک ستیکەرێکی خۆی هەیە (' + n + ' کارتۆن). بە سکانکردنی بارکۆد یان QR، ناوی کڕیار و بار و ژمارەی کارتۆن دەردەکەوێت.'));
    box.append(pv, side);
    root.append(box);
    preview(pv, set, size()).catch(() => {});
    sel.addEventListener('change', () => { setSize(sel.value); preview(pv, set, sel.value).catch(() => {}); });
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try { await print(set, { size: sel.value }); } finally { btn.disabled = false; }
    });
  }

  window.gcCargoStickers = { SIZES, size, setSize, mount, print, when, routeLine };
})();
