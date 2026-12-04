(() => {
  'use strict';
  if (window.__gcReceiptLabelStudio20261203) return;
  window.__gcReceiptLabelStudio20261203 = true;

  const SUPABASE_URL = 'https://ahslifnthiwfkmaswjno.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_M4UtzEbCLwMCd9LanFWw5g_5b7-fWda';
  const API = SUPABASE_URL + '/functions/v1/warehouse-receiving';
  const $ = (selector, root = document) => root.querySelector(selector);
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[char]));
  const num = (value) => Number.isFinite(Number(value)) ? Number(value) : 0;
  const fmt = (value, fallback = '—') => {
    const output = String(value ?? '').trim();
    return output || fallback;
  };
  const date = (value) => {
    if (!value) return '—';
    const parsed = new Date(value);
    return Number.isFinite(parsed.getTime()) ? parsed.toLocaleString('ku-IQ', { dateStyle:'medium', timeStyle:'short' }) : '—';
  };
  const metadata = (row) => row && row.label_metadata && typeof row.label_metadata === 'object' ? row.label_metadata : {};
  const tracking = (row) => fmt(row.barcode || row.scan_code || row.tracking_number || row.tracking_id || metadata(row).tracking_number || metadata(row).carrier_tracking_number, '');
  const gcCode = (row) => fmt(row.gc_code_detected || row.gc_code || row.customer_gc_code || row.customer_code || row.customer?.gc_code || metadata(row).gc_code);
  const packageCount = (row) => Math.max(1, Math.min(999, Math.floor(num(row.carton_count || metadata(row).total_packages || row.cartons?.length || 1))));
  const cartonsFor = (row) => {
    const rows = Array.isArray(row.cartons) ? row.cartons.slice() : [];
    if (rows.length) return rows.sort((a,b) => num(a.carton_index)-num(b.carton_index));
    const total = packageCount(row);
    return Array.from({ length: total }, (_, index) => ({
      carton_index:index+1,
      carton_total:total,
      carton_code:total > 1 ? (fmt(row.batch_code, gcCode(row)) + '-C' + String(index+1).padStart(2,'0')) : fmt(row.batch_code || tracking(row) || gcCode(row))
    }));
  };
  const customerName = (row) => fmt(row.customer_name || row.customer?.name || row.customer?.full_name || row.directory_customer_name || row.directory_name);
  const phone = (row) => fmt(row.directory_phone || row.customer_phone || row.customer?.phone || row.customer?.phone2 || row.customer?.mobile || row.phone || metadata(row).customer_phone);
  const warehouse = (row) => fmt(row.location || row.source_warehouse || row.warehouse);
  const itemSummary = (row) => fmt(row.product_type || row.item_summary || metadata(row).item_summary || row.description, '');
  const weight = (row) => row.weight_actual ?? metadata(row).gross_weight_kg ?? row.gross_weight_kg ?? null;
  const origin = (row) => fmt(metadata(row).origin || row.origin);
  const destination = (row) => fmt(metadata(row).destination || row.destination);
  const carrier = (row) => fmt(metadata(row).carrier || row.carrier, '');
  const invoiceNo = (row) => fmt(metadata(row).invoice_number || row.invoice_number, '');
  const declared = (row) => {
    const value = metadata(row).declared_value ?? row.declared_value;
    if (value === null || value === undefined || value === '') return '—';
    return num(value).toLocaleString('en-US', { maximumFractionDigits:2 }) + ' ' + fmt(metadata(row).declared_currency || row.declared_currency, 'USD');
  };

  let records = [];
  let selectedId = '';
  let modal = null;
  let previousBodyOverflow = '';
  let studioTrigger = null;

  async function getSession() {
    const client = window.gcSupabase || window.sb;
    if (!client?.auth?.getSession) throw new Error('پەیوەندیی Staff OS بەردەست نییە؛ دووبارە بچۆ ژوورەوە.');
    const result = await client.auth.getSession();
    const session = result?.data?.session;
    if (!session?.access_token) throw new Error('Session ـی Staff OS بەسەرچووە؛ دووبارە بچۆ ژوورەوە.');
    return session;
  }

  async function loadReceipts() {
    const session = await getSession();
    const response = await fetch(API + '/', {
      method:'GET',
      headers:{ apikey:SUPABASE_KEY, Authorization:'Bearer ' + session.access_token },
      cache:'no-store'
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || ('Warehouse receipts HTTP ' + response.status));
    records = Array.isArray(payload.items) ? payload.items : [];
    records.sort((a,b) => new Date(b.received_at || b.created_at || 0) - new Date(a.received_at || a.created_at || 0));
    return records;
  }

  function notify(message, kind) {
    const toast = $('#gcToast');
    if (toast) {
      toast.textContent = message;
      toast.dataset.kind = kind || 'ok';
      return;
    }
    const status = $('#gcReceiptLabelStatus', modal || document);
    if (status) status.textContent = message;
  }

  function openStudio() {
    if (modal) modal.remove();
    modal = document.createElement('div');
    modal.id = 'gcReceiptLabelStudio';
    modal.className = 'gc-rl-backdrop';
    modal.innerHTML =
      '<section class="gc-rl-panel" role="dialog" aria-modal="true" aria-labelledby="gcRlTitle">' +
        '<header class="gc-rl-head"><div><span class="gc-rl-kicker">GLOBALL CLOUD · DOCUMENT STUDIO</span><h2 id="gcRlTitle">سیستەمی وەسڵ و ستیکەر</h2><p>وەسڵی تۆمارکراوی کۆگا هەڵبژێرە، پێشبینین بکە و بە A4 یان Thermal چاپی بکە.</p></div><button class="gc-rl-close" type="button" data-gc-rl-close aria-label="داخستن">×</button></header>' +
        '<div class="gc-rl-content"><aside class="gc-rl-list"><div class="gc-rl-list-head"><b>وەسڵە تۆمارکراوەکان</b><span id="gcRlCount">—</span><button class="gc-rl-refresh" id="gcRlRefresh" type="button">↻ نوێکردنەوە</button></div><input id="gcRlSearch" type="search" placeholder="گەڕان بە GC / Batch / Tracking / ناو" autocomplete="off"><div id="gcRlRecords" class="gc-rl-records"><div class="gc-rl-empty">داتا بار دەکرێت…</div></div></aside>' +
        '<main class="gc-rl-work"><div id="gcRlSelected" class="gc-rl-selected"><div class="gc-rl-empty">یەک وەسڵ هەڵبژێرە بۆ بینینی پێشبینین و چاپ.</div></div><div id="gcReceiptLabelStatus" class="gc-rl-status" role="status" aria-live="polite">چاپکردن تەنها وەسڵە هەڵبژێردراوەکە بەکاردەهێنێت؛ هیچ داتایەکی نوێ لە داتابەیس زیاد ناکات.</div></main></div>' +
      '</section>';
    studioTrigger = document.activeElement;
    previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.body.appendChild(modal);
    modal.addEventListener('click', (event) => {
      if (event.target === modal || event.target.closest('[data-gc-rl-close]')) closeStudio();
    });
    document.addEventListener('keydown', onEscape, { once:false });
    $('#gcRlSearch', modal).addEventListener('input', renderRecordList);
    $('#gcRlRefresh', modal).addEventListener('click', () => void refreshList());
    void refreshList();
    // Do not summon the iPhone/iPad keyboard merely by opening the studio.
    if (window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) {
      setTimeout(() => { if (modal?.isConnected) $('#gcRlSearch', modal)?.focus(); }, 80);
    }
  }

  function onEscape(event) {
    if (event.key === 'Escape' && modal) closeStudio();
  }

  function closeStudio() {
    if (modal) modal.remove();
    modal = null;
    document.removeEventListener('keydown', onEscape);
    if (document.body) document.body.style.overflow = previousBodyOverflow;
    previousBodyOverflow = '';
    const trigger = studioTrigger;
    studioTrigger = null;
    if (trigger?.isConnected) trigger.focus();
  }

  async function refreshList() {
    const list = $('#gcRlRecords', modal);
    if (!list) return;
    const refreshButton = $('#gcRlRefresh', modal);
    if (refreshButton) refreshButton.disabled = true;
    list.innerHTML = '<div class="gc-rl-empty">وەسڵەکان لە Supabase وەردەگیرێن…</div>';
    try {
      await loadReceipts();
      if (!modal || !modal.isConnected) return;
      $('#gcRlCount', modal).textContent = records.length + ' وەسڵ';
      renderRecordList();
      if (selectedId && records.some(row => String(row.id) === selectedId)) selectRecord(selectedId);
      else if (records[0]) selectRecord(String(records[0].id));
      else {
        selectedId = '';
        $('#gcRlSelected', modal).innerHTML = '<div class="gc-rl-empty">هێشتا هیچ وەسڵێکی کۆگا تۆمار نەکراوە.</div>';
      }
    } catch (error) {
      if (modal?.isConnected) list.innerHTML = '<div class="gc-rl-empty is-error">' + esc(error.message || 'وەرگرتنی وەسڵەکان سەرکەوتوو نەبوو.') + '</div>';
    } finally {
      if (refreshButton?.isConnected) refreshButton.disabled = false;
    }
  }

  function renderRecordList() {
    if (!modal) return;
    const search = String($('#gcRlSearch', modal)?.value || '').trim().toLowerCase();
    const visible = records.filter(row => !search || [
      row.gc_code_detected, row.gc_code, row.customer_gc_code, row.customer_code,
      row.batch_code, row.barcode, row.scan_code, row.tracking_number, row.tracking_id,
      metadata(row).gc_code, metadata(row).tracking_number, metadata(row).carrier_tracking_number,
      row.customer_name, row.customer?.name, row.customer?.full_name,
      row.directory_phone, row.customer_phone, row.customer?.phone, row.phone,
      row.location, row.source_warehouse, row.origin, row.destination
    ].filter(Boolean).join(' ').toLowerCase().includes(search));
    const target = $('#gcRlRecords', modal);
    if (!visible.length) {
      target.innerHTML = '<div class="gc-rl-empty">هیچ وەسڵێک بەم گەڕانە نەدۆزرایەوە.</div>';
      return;
    }
    target.innerHTML = visible.map(row => {
      const id = String(row.id);
      const active = id === selectedId ? ' is-active' : '';
      return '<button type="button" class="gc-rl-record' + active + '" data-gc-rl-record="' + esc(id) + '">' +
        '<span class="gc-rl-record-top"><b>' + esc(gcCode(row)) + '</b><small>' + esc(warehouse(row)) + '</small></span>' +
        '<strong>' + esc(row.batch_code || 'Batch بەردەست نییە') + '</strong>' +
        '<span>' + esc(tracking(row) || 'Tracking تۆمار نەکراوە') + '</span>' +
        '<small>' + esc(date(row.received_at || row.created_at)) + '</small>' +
      '</button>';
    }).join('');
    target.querySelectorAll('[data-gc-rl-record]').forEach(button => {
      button.addEventListener('click', () => selectRecord(button.dataset.gcRlRecord));
    });
  }

  function selectRecord(id) {
    const row = records.find(item => String(item.id) === String(id));
    if (!row || !modal) return;
    selectedId = String(row.id);
    renderRecordList();
    const count = packageCount(row);
    const detail = $('#gcRlSelected', modal);
    detail.innerHTML =
      '<div class="gc-rl-detail-head"><div><span class="gc-rl-kicker">SELECTED WAREHOUSE RECEIPT</span><h3>' + esc(gcCode(row)) + '</h3><p>' + esc(customerName(row)) + ' · ' + esc(warehouse(row)) + '</p></div><span class="gc-rl-verified">' + esc(row.verification_status || 'received') + '</span></div>' +
      '<div class="gc-rl-facts">' +
        fact('Batch Code', row.batch_code) + fact('Tracking Number', tracking(row)) +
        fact('Cartons', count) + fact('Weight', weight(row) == null ? '—' : num(weight(row)).toLocaleString('en-US') + ' KG') +
        fact('Phone', phone(row)) + fact('Received', date(row.received_at || row.created_at)) +
        fact('Origin', origin(row)) + fact('Destination', destination(row)) +
        fact('Carrier', carrier(row)) + fact('Invoice No.', invoiceNo(row)) +
        fact('Declared Value', declared(row)) + fact('Received By', row.created_by_name || '—') +
      '</div>' +
      '<div class="gc-rl-items"><b>کاڵا / تێبینی</b><p>' + esc(itemSummary(row) || row.notes || 'وردەکاریی کاڵا تۆمار نەکراوە.') + '</p></div>' +
      '<div class="gc-rl-print-options">' +
        '<label>قەبارەی وەسڵ<select id="gcRlReceiptPaper"><option value="a4">A4 ـی ئاسایی</option><option value="thermal">Thermal Receipt · 80mm</option></select></label>' +
        '<label>قەبارەی ستیکەر<select id="gcRlLabelPaper"><option value="a4">A4 ـی ئاسایی</option><option value="thermal">Thermal Label · 100 × 150mm</option></select></label>' +
      '</div>' +
      '<div class="gc-rl-actions">' +
        '<button type="button" class="gc-rl-button is-primary" id="gcRlPrintReceipt">چاپی وەسڵ</button>' +
        '<button type="button" class="gc-rl-button" id="gcRlPrintLabel">چاپی ستیکەرەکان (' + count + ')</button>' +
        '<button type="button" class="gc-rl-button is-soft" id="gcRlPrintBoth">هەردووکیان لە یەک چاپی A4</button>' +
      '</div>' +
      '<p class="gc-rl-note">ستیکەر بۆ هەر کارتۆنێک بە GC Code، کۆدی کارتۆن، Barcode و QR دروست دەبێت. چاپکردنی A4 بۆ وەسڵ و ستیکەر، و Thermal بۆ وەسڵی 80mm و ستیکەری 100×150mm جیاوازە.</p>';
    $('#gcRlPrintReceipt', detail).addEventListener('click', () => printSelected('receipt', $('#gcRlReceiptPaper', detail).value));
    $('#gcRlPrintLabel', detail).addEventListener('click', () => printSelected('label', $('#gcRlLabelPaper', detail).value));
    $('#gcRlPrintBoth', detail).addEventListener('click', () => printSelected('both', 'a4'));
    $('#gcReceiptLabelStatus', modal).textContent = 'ئامادەی چاپە · ' + gcCode(row) + ' · ' + count + ' کارتۆن';
  }

  function fact(label, value) {
    return '<div><small>' + esc(label) + '</small><b>' + esc(fmt(value)) + '</b></div>';
  }

  async function qrData(value) {
    const qr = window.QRCode;
    if (!qr || typeof qr.toDataURL !== 'function') return '';
    try {
      return await new Promise(resolve => qr.toDataURL(String(value), { width:160, margin:1, errorCorrectionLevel:'M' }, (error, url) => resolve(error ? '' : url)));
    } catch (_) { return ''; }
  }

  function receiptMarkup(row, qrUrl, compact) {
    const trackingCode = tracking(row) || row.batch_code || gcCode(row);
    const qrPayload = qrUrl ? '<img class="qr" src="' + esc(qrUrl) + '" alt="Receipt QR">' : '<div class="qr-fallback">GC<br>' + esc(gcCode(row)) + '</div>';
    const details = [
      ['GC Code',gcCode(row)],['کڕیار',customerName(row)],['مۆبایل',phone(row)],
      ['Batch',row.batch_code],['Tracking',tracking(row)],['کۆگا',warehouse(row)],
      ['کارتۆن',packageCount(row)],['کێش',weight(row) == null ? '—' : num(weight(row)).toLocaleString('en-US') + ' KG'],
      ['Carrier',carrier(row)],['Invoice No.',invoiceNo(row)],['بەهای ڕاگەیەندراو',declared(row)],
      ['شوێنی سەرچاوە',origin(row)],['شوێنی گەیاندن',destination(row)],
      ['بەرواری وەرگرتن',date(row.received_at || row.created_at)],['وەرگری کۆگا',row.created_by_name]
    ].filter(([,value]) => value !== '' && value !== null && value !== undefined);
    if (compact) {
      return '<article class="receipt receipt-thermal">' +
        '<header><img src="https://globall-cloud.pages.dev/logo-icon.png" alt="GC"><div><b>GLOBALL CLOUD</b><small>WAREHOUSE RECEIPT</small></div></header>' +
        '<div class="receipt-code">' + esc(gcCode(row)) + '</div>' +
        '<div class="receipt-row"><span>Batch</span><b>' + esc(fmt(row.batch_code)) + '</b></div>' +
        '<div class="receipt-row"><span>Customer</span><b>' + esc(customerName(row)) + '</b></div>' +
        '<div class="receipt-row"><span>Phone</span><b>' + esc(phone(row)) + '</b></div>' +
        '<div class="receipt-row"><span>Warehouse</span><b>' + esc(warehouse(row)) + '</b></div>' +
        '<div class="receipt-row"><span>Tracking</span><b>' + esc(tracking(row) || '—') + '</b></div>' +
        '<div class="receipt-row"><span>Cartons</span><b>' + packageCount(row) + '</b></div>' +
        '<div class="receipt-row"><span>Weight</span><b>' + esc(weight(row) == null ? '—' : num(weight(row)).toLocaleString('en-US') + ' KG') + '</b></div>' +
        '<div class="receipt-row"><span>Carrier</span><b>' + esc(carrier(row) || '—') + '</b></div>' +
        '<div class="receipt-row"><span>Received</span><b>' + esc(date(row.received_at || row.created_at)) + '</b></div>' +
        '<p class="receipt-items">' + esc(itemSummary(row) || row.notes || '—') + '</p>' +
        '<svg class="barcode" data-barcode="' + esc(trackingCode) + '"></svg>' +
        '<div class="receipt-qr">' + qrPayload + '</div><footer>globall-cloud.pages.dev · Erbil, Iraq</footer>' +
      '</article>';
    }
    return '<article class="receipt receipt-a4">' +
      '<header><div class="receipt-brand"><img src="https://globall-cloud.pages.dev/logo-icon.png" alt="GC"><div><b>GLOBALL CLOUD</b><small>GLOBAL LOGISTICS · WAREHOUSE RECEIPT</small><small>China · UAE · USA · Erbil</small></div></div><div class="receipt-number"><span>WAREHOUSE RECEIPT</span><b>' + esc(fmt(row.batch_code)) + '</b><small>' + esc(date(row.received_at || row.created_at)) + '</small></div></header>' +
      '<div class="receipt-accent"></div><div class="receipt-customer"><div><small>CUSTOMER / کڕیار</small><h2>' + esc(customerName(row)) + '</h2><b class="gc-code">' + esc(gcCode(row)) + '</b><p>' + esc(phone(row)) + '</p></div><div class="receipt-qr">' + qrPayload + '</div></div>' +
      '<div class="receipt-grid">' + details.map(([label,value]) => '<div><small>' + esc(label) + '</small><b>' + esc(fmt(value)) + '</b></div>').join('') + '</div>' +
      '<section class="receipt-description"><small>ITEMS / NOTES</small><p>' + esc(itemSummary(row) || row.notes || 'وردەکاریی کاڵا تۆمار نەکراوە.') + '</p></section>' +
      '<div class="receipt-scan"><div><small>TRACKING BARCODE</small><b>' + esc(trackingCode) + '</b><svg class="barcode" data-barcode="' + esc(trackingCode) + '"></svg></div><div class="receipt-status"><small>VERIFICATION</small><b>' + esc(fmt(row.verification_status, 'received')) + '</b><small>Prepared by ' + esc(fmt(row.created_by_name)) + '</small></div></div>' +
      '<div class="receipt-sign"><span>Received / Authorized by</span><span>Customer signature</span></div><footer>GLOBALL CLOUD · ERBIL, IRAQ · Thank you for choosing us.</footer>' +
    '</article>';
  }

  function labelMarkup(row, carton, index, total, qrUrl) {
    const code = fmt(carton.carton_code || row.batch_code || tracking(row) || gcCode(row));
    const route = [origin(row), destination(row)].filter(value => value && value !== '—').join(' → ');
    const qr = qrUrl ? '<img class="qr" src="' + esc(qrUrl) + '" alt="Carton QR">' : '<div class="qr-fallback">GC<br>' + esc(gcCode(row)) + '</div>';
    return '<article class="shipping-label">' +
      '<header><img src="https://globall-cloud.pages.dev/logo-icon.png" alt="GC"><div><b>GLOBALL CLOUD</b><small>INTERNATIONAL LOGISTICS</small></div><span>WAREHOUSE</span></header>' +
      '<div class="label-route"><small>SHIP TO / DESTINATION</small><strong>' + esc(destination(row) || warehouse(row)) + '</strong><span>' + esc(route || warehouse(row)) + '</span></div>' +
      '<div class="label-customer"><div><small>CONSIGNEE / کڕیار</small><b>' + esc(customerName(row)) + '</b><span>' + esc(phone(row)) + '</span></div><strong class="label-gc">' + esc(gcCode(row)) + '</strong></div>' +
      '<div class="label-meta"><div><small>BATCH</small><b>' + esc(fmt(row.batch_code)) + '</b></div><div><small>CARTON</small><b>' + index + ' / ' + total + '</b></div><div><small>WEIGHT</small><b>' + esc(weight(row) == null ? '—' : num(weight(row)).toLocaleString('en-US') + ' KG') + '</b></div><div><small>WAREHOUSE</small><b>' + esc(warehouse(row)) + '</b></div></div>' +
      '<div class="label-code"><svg class="barcode" data-barcode="' + esc(code) + '"></svg><b>' + esc(code) + '</b></div>' +
      '<div class="label-bottom"><div>' + qr + '</div><div><b>' + esc(tracking(row) || code) + '</b><small>TRACKING / CARTON REFERENCE</small><small>' + esc(carrier(row)) + '</small></div></div>' +
      '<footer>GLOBALL CLOUD · HANDLE WITH CARE · ' + esc(date(row.received_at || row.created_at)) + '</footer>' +
    '</article>';
  }

  const waitForPrintAssets = async (doc) => {
    const images = Array.from(doc.images || []);
    const imageWaits = images.map((image) => {
      if (image.complete) return Promise.resolve();
      return new Promise((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          image.removeEventListener('load', finish);
          image.removeEventListener('error', finish);
          resolve();
        };
        const timer = setTimeout(finish, 3200);
        image.addEventListener('load', finish, { once:true });
        image.addEventListener('error', finish, { once:true });
      });
    });
    await Promise.race([Promise.all(imageWaits), new Promise(resolve => setTimeout(resolve, 3600))]);
    if (doc.fonts?.ready) {
      await Promise.race([doc.fonts.ready.catch(() => {}), new Promise(resolve => setTimeout(resolve, 1000))]);
    }
  };

  async function printSelected(kind, paper) {
    const row = records.find(item => String(item.id) === selectedId);
    if (!row) { notify('سەرەتا وەسڵێک هەڵبژێرە.', 'bad'); return; }
    const popup = window.open('', '_blank');
    if (!popup) { notify('Popup لە Safari داخراوە؛ ڕێگە بە pop-up بدە و دووبارە هەوڵ بدە.', 'bad'); return; }
    popup.opener = null;
    if (modal?.isConnected) modal.querySelectorAll('.gc-rl-button').forEach(button => { button.disabled = true; });
    notify('پێشبینینی چاپ ئامادە دەکرێت…', 'loading');
    try {
      const cartons = cartonsFor(row);
      const labels = await Promise.all(cartons.map(async (carton, index) => {
        const code = fmt(carton.carton_code || row.batch_code || tracking(row) || gcCode(row));
        const qr = await qrData('GLOBALL CLOUD|GC=' + gcCode(row) + '|BATCH=' + fmt(row.batch_code) + '|CARTON=' + code + '|TRACKING=' + tracking(row));
        const cartonIndex = Math.max(1, Math.floor(num(carton.carton_index)) || index + 1);
        const cartonTotal = Math.max(cartonIndex, Math.floor(num(carton.carton_total)) || cartons.length);
        return labelMarkup(row, carton, cartonIndex, cartonTotal, qr);
      }));
      const receiptQr = await qrData('GLOBALL CLOUD|RECEIPT=' + fmt(row.id) + '|GC=' + gcCode(row) + '|BATCH=' + fmt(row.batch_code) + '|TRACKING=' + tracking(row));
      const content = kind === 'receipt'
        ? receiptMarkup(row, receiptQr, paper === 'thermal')
        : kind === 'label' ? labels.join('')
        : receiptMarkup(row, receiptQr, false) + '<div class="page-break"></div><div class="label-sheet">' + labels.join('') + '</div>';
      const modeClass = kind === 'receipt' ? (paper === 'thermal' ? 'mode-receipt-thermal' : 'mode-a4') : kind === 'label' ? (paper === 'thermal' ? 'mode-label-thermal' : 'mode-a4-label') : 'mode-a4';
      const title = kind === 'receipt' ? 'Globall Cloud Warehouse Receipt' : kind === 'label' ? 'Globall Cloud Shipping Labels' : 'Globall Cloud Receipt and Labels';
      const html = '<!doctype html><html lang="ckb" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + title + '</title><style>' +
        '*,*:before,*:after{box-sizing:border-box}html,body{margin:0;padding:0;background:#fff;color:#152b3d;font-family:Arial,"Vazirmatn",sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}.receipt,.shipping-label{background:#fff;color:#152b3d;break-inside:avoid}.receipt header,.shipping-label header{display:flex;align-items:center;justify-content:space-between;gap:8px}.receipt header img,.shipping-label header img{width:46px;height:46px;object-fit:contain}.receipt header b,.shipping-label header b{display:block;color:#0b3555;font-size:18px;letter-spacing:.5px}.receipt header small,.shipping-label header small{display:block;color:#648092;font-size:9px;margin-top:3px}.receipt-a4{padding:12mm;min-height:260mm}.receipt-a4>header{padding-bottom:7mm;border-bottom:1px solid #c9d8df}.receipt-brand{display:flex;align-items:center;gap:10px}.receipt-number{text-align:left;display:grid;gap:4px}.receipt-number span{font-size:10px;color:#087f89;font-weight:800}.receipt-number b{font:800 12px monospace}.receipt-number small{font-size:9px;color:#697f8e}.receipt-accent{height:3px;background:linear-gradient(90deg,#d8a63a,#0b9da7,#0b3555);margin-bottom:8mm}.receipt-customer{display:flex;justify-content:space-between;gap:10mm;align-items:center;padding:6mm;background:#f1f7f9;border:1px solid #d5e3e8;border-radius:10px}.receipt-customer h2{margin:3mm 0;font-size:22px}.receipt-customer p{margin:4px 0;color:#526b7d}.gc-code{font:900 19px monospace;color:#087f89}.receipt-customer small,.receipt-grid small,.receipt-description small,.receipt-scan small{display:block;color:#087f89;font-size:9px;font-weight:800;letter-spacing:.5px}.receipt-qr{width:88px;height:88px;display:grid;place-items:center;flex:0 0 auto}.receipt-qr img,.qr{width:100%;height:100%;object-fit:contain}.qr-fallback{border:1px dashed #8caab8;padding:10px;text-align:center;font:bold 11px monospace}.receipt-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;margin-top:7mm}.receipt-grid>div{padding:4mm;border:1px solid #d6e2e7;border-radius:7px;min-width:0}.receipt-grid b{display:block;margin-top:5px;font-size:12px;overflow-wrap:anywhere}.receipt-description{margin-top:7mm;padding:5mm;border:1px solid #d6e2e7;border-radius:8px;min-height:22mm}.receipt-description p{line-height:1.7;margin:6px 0 0;white-space:pre-wrap}.receipt-scan{display:grid;grid-template-columns:1.5fr .8fr;align-items:center;gap:10mm;margin-top:7mm;padding:5mm;background:#f6fafb;border-radius:8px}.receipt-scan b{display:block;margin-top:3px;font:800 12px monospace}.barcode{width:100%;height:58px;display:block;margin-top:4px}.receipt-status{border-inline-start:1px solid #d3e0e4;padding-inline-start:7mm;display:grid;gap:4px}.receipt-sign{display:flex;justify-content:space-between;gap:20mm;margin-top:15mm}.receipt-sign span{width:42%;padding-top:8mm;border-top:1px solid #8fa5b1;font-size:10px;color:#617b8b}.receipt-a4 footer,.receipt-thermal footer{border-top:1px solid #d7e2e6;margin-top:10mm;padding-top:5mm;text-align:center;font-size:9px;color:#607c8d}.receipt-thermal{width:76mm;margin:0 auto;padding:2mm 1mm;font-size:10px}.receipt-thermal header{justify-content:flex-start;border-bottom:1px dashed #333;padding-bottom:3mm}.receipt-thermal header img{width:34px;height:34px}.receipt-thermal header b{font-size:15px}.receipt-thermal header small{font-size:8px}.receipt-code{text-align:center;font:900 20px monospace;padding:4mm 0;border-bottom:1px dashed #777}.receipt-row{display:flex;justify-content:space-between;gap:3mm;padding:2mm 0;border-bottom:1px dotted #ccc}.receipt-row b{text-align:left;max-width:52%;overflow-wrap:anywhere}.receipt-items{padding:3mm 0;border-bottom:1px dashed #888;line-height:1.5}.receipt-thermal .barcode{height:42px}.receipt-thermal .receipt-qr{margin:2mm auto;width:65px;height:65px}.receipt-thermal footer{margin-top:3mm;font-size:8px}.shipping-label{border:1px solid #a9bac3;border-radius:7px;padding:5mm;display:flex;flex-direction:column;gap:3mm;min-width:0}.shipping-label header{border-bottom:2px solid #0b3555;padding-bottom:3mm}.shipping-label header img{width:38px;height:38px}.shipping-label header b{font-size:15px}.shipping-label header span{font-size:8px;color:#087f89;font-weight:900;letter-spacing:1px}.label-route{background:#0b3555;color:#fff;padding:4mm;border-radius:5px}.label-route small,.label-customer small,.label-meta small{display:block;font-size:8px;letter-spacing:.5px;color:#b9d6df;font-weight:800}.label-route strong{display:block;font-size:18px;margin-top:2mm}.label-route span{display:block;font-size:9px;margin-top:2mm;color:#d6e7ec}.label-customer{display:flex;align-items:center;justify-content:space-between;gap:4mm;padding:2mm 0}.label-customer b{display:block;font-size:15px;margin-top:1mm}.label-customer span{display:block;font-size:10px;margin-top:2px}.label-gc{font:900 20px monospace;color:#087f89;white-space:nowrap}.label-meta{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:2mm}.label-meta>div{border:1px solid #cbd9df;padding:2.5mm;border-radius:4px;min-width:0}.label-meta small{color:#087f89}.label-meta b{display:block;font-size:10px;margin-top:2px;overflow-wrap:anywhere}.label-code{text-align:center;border-top:1px dashed #9daeb7;padding-top:2mm}.label-code b{font:800 11px monospace;overflow-wrap:anywhere}.label-code .barcode{height:48px;margin:0}.label-bottom{display:flex;align-items:center;gap:4mm;border-top:1px dashed #9daeb7;padding-top:2mm;min-height:24mm}.label-bottom>div:first-child{width:22mm;height:22mm;flex:0 0 auto}.label-bottom img{width:100%;height:100%}.label-bottom>div:last-child{min-width:0}.label-bottom b{display:block;font:800 9px monospace;overflow-wrap:anywhere}.label-bottom small{display:block;font-size:8px;margin-top:2px;color:#607786}.shipping-label footer{margin-top:auto;padding-top:2mm;border-top:1px solid #d8e2e6;text-align:center;font-size:7px;color:#617987}.label-sheet{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5mm}.label-sheet .shipping-label{min-height:68mm}.page-break{break-before:page;page-break-before:always;height:0}.mode-a4 .receipt-a4{page:receipt}.mode-a4-label .shipping-label{page:labels}.mode-receipt-thermal .receipt-thermal{page:thermalreceipt}.mode-label-thermal .shipping-label{page:thermallabel;min-height:144mm;height:144mm}.mode-label-thermal .shipping-label:not(:last-child){break-after:page;page-break-after:always}.mode-label-thermal .shipping-label:last-child{break-after:auto}.mode-label-thermal .shipping-label{padding:2mm;gap:2mm;border:0}.mode-label-thermal .label-route strong{font-size:16px}.mode-label-thermal .label-meta{gap:1mm}.mode-label-thermal .label-meta>div{padding:2mm}.mode-label-thermal .label-bottom{min-height:20mm}.mode-label-thermal .label-bottom>div:first-child{width:18mm;height:18mm}.mode-label-thermal .label-code .barcode{height:40px}@page{size:A4;margin:10mm}@page receipt{size:A4;margin:10mm}@page labels{size:A4;margin:10mm}@page thermalreceipt{size:80mm 220mm;margin:2mm}@page thermallabel{size:100mm 150mm;margin:3mm}@media screen{body{background:#eef3f6}.receipt,.shipping-label{max-width:190mm;margin:12px auto;box-shadow:0 2px 16px #10263818}.mode-receipt-thermal .receipt-thermal{max-width:76mm}.mode-label-thermal .shipping-label{max-width:94mm}.label-sheet{max-width:190mm;margin:auto}}@media print{html,body{background:#fff!important}.receipt,.shipping-label{box-shadow:none!important}.page-break{display:block}}' + '</style></head><body class="' + modeClass + '">' + content + '</body></html>';
      popup.document.open();
      popup.document.write(html);
      popup.document.close();
      const barcodeNodes = popup.document.querySelectorAll('[data-barcode]');
      barcodeNodes.forEach(node => {
        const value = node.getAttribute('data-barcode') || '';
        try {
          if (typeof window.JsBarcode === 'function') {
            window.JsBarcode(node, value, { format:'CODE128', displayValue:false, height:42, margin:2, lineColor:'#152b3d', width:1.5 });
          } else {
            node.outerHTML = '<b class="barcode-fallback">' + esc(value) + '</b>';
          }
        } catch (_) {
          node.outerHTML = '<b class="barcode-fallback">' + esc(value) + '</b>';
        }
      });
      popup.focus();
      await waitForPrintAssets(popup.document);
      if (popup.closed) throw new Error('پەنجەرەی پێشبینینی چاپ داخرا.');
      setTimeout(() => {
        try {
          if (!popup.closed) popup.print();
        } catch (_) {
          notify('پەنجەرەی چاپ ئامادەیە؛ لە menu ـی وێبگەڕ Print هەڵبژێرە.', 'info');
        }
      }, 140);
      notify('پێشبینین ئامادەیە · ' + (kind === 'both' ? 'Receipt + labels · A4' : kind + ' · ' + paper), 'ok');
    } catch (error) {
      try { popup.close(); } catch (_) {}
      notify(error.message || 'دروستکردنی پێشبینینی چاپ سەرکەوتوو نەبوو.', 'bad');
    } finally {
      if (modal?.isConnected) {
        modal.querySelectorAll('.gc-rl-button').forEach(button => { button.disabled = false; });
      }
    }
  }

  function enhanceReceiptForm() {
    const form = $('#receiptForm');
    if (!form || $('#gcRlExtraFields', form)) return;
    form.insertAdjacentHTML('beforeend',
      '<div id="gcRlExtraFields" class="gc-rl-extra-fields full">' +
        '<div class="gc-rl-extra-title">زانیاریی زیاتر بۆ وەسڵ و ستیکەر · ئارەزوومەندانە</div>' +
        '<div class="gc-rl-extra-grid">' +
          '<div class="form-field"><label>Invoice Number</label><input class="field" name="invoice_number" maxlength="100" placeholder="INV/2026/0001"></div>' +
          '<div class="form-field"><label>Carrier / کۆمپانیای گواستنەوە</label><input class="field" name="carrier" maxlength="100" placeholder="DHL / J&T / TAG Express"></div>' +
          '<div class="form-field"><label>Shipper / نێرەر</label><input class="field" name="shipper" maxlength="160" placeholder="ناوی فرۆشیار یان نێرەر"></div>' +
          '<div class="form-field"><label>Origin / شوێنی سەرچاوە</label><input class="field" name="origin" maxlength="160" placeholder="China"></div>' +
          '<div class="form-field"><label>Destination / شوێنی گەیاندن</label><input class="field" name="destination" maxlength="160" placeholder="Erbil, Iraq"></div>' +
          '<div class="form-field"><label>Service Level</label><input class="field" name="service_level" maxlength="80" placeholder="Air / Land / Sea"></div>' +
          '<div class="form-field"><label>ژمارەی مۆبایلی کڕیار (backup)</label><input class="field" name="customer_phone" type="tel" maxlength="40" placeholder="+964..."></div>' +
        '</div>' +
      '</div>'
    );
  }

  function attach() {
    enhanceReceiptForm();
    const view = $('#view');
    const actions = view?.querySelector('.section-head .actions');
    if (!view || !actions || !$('#newReceipt', actions) || $('#gcReceiptLabelStudioBtn', actions)) return;
    const button = document.createElement('button');
    button.id = 'gcReceiptLabelStudioBtn';
    button.type = 'button';
    button.className = 'btn';
    button.textContent = '▤ وەسڵ و ستیکەر';
    button.setAttribute('aria-label', 'کردنەوەی سیستەمی وەسڵ و ستیکەر');
    button.addEventListener('click', openStudio);
    actions.appendChild(button);
  }

  const observer = new MutationObserver(attach);
  observer.observe(document.body, { childList:true, subtree:true });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', attach, { once:true });
  else attach();
})();