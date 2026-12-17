/* Globall Cloud — production invoice workflow with selectable themes. */
(() => {
  'use strict';

  const SUPABASE_URL = 'https://ahslifnthiwfkmaswjno.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_M4UtzEbCLwMCd9LanFWw5g_5b7-fWda';
  const API = `${SUPABASE_URL}/functions/v1/logistics-control-plane`;
  const SUPER_API = `${SUPABASE_URL}/functions/v1/super-admin-control`;
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]));
  const n = (value) => Number.isFinite(Number(value)) ? Number(value) : 0;
  const money = (value, currency = 'USD') => `${n(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
  const localDay = (value) => {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '';
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
  };
  const today = () => localDay(Date.now());
  const authClient = () => window.gcSupabase || window.sb || null;
  const session = async () => {
    const client = authClient();
    if (!client?.auth?.getSession) throw new Error('Staff session ـی بەردەست نییە؛ تکایە دووبارە بچۆ ژوورەوە.');
    return (await client.auth.getSession())?.data?.session || null;
  };

  const request = async (url, options = {}) => {
    const current = await session();
    if (!current?.access_token) throw new Error('تکایە دووبارە بچۆ ژوورەوەی Staff Console.');
    const response = await fetch(url, {
      ...options,
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${current.access_token}`,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {})
      },
      cache: 'no-store'
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `Invoice HTTP ${response.status}`);
    return result;
  };
  const get = (url) => request(url);
  const post = async (action, data) => {
    const result = await request(API, { method: 'POST', body: JSON.stringify({ action, data }) });
    return result.item || result;
  };
  const superPost = (action, data) => request(SUPER_API, { method: 'POST', body: JSON.stringify({ action, data }) });
  const SUPER_ERRORS = [
    [/Only the Super Admin/i, 'تەنها Super Admin دەتوانێت ئەم گۆڕانکارییە بکات.'],
    [/Another invoice already has this number/i, 'ئەم ژمارەیە پێشتر بۆ فاتورەیەکی تر بەکارهاتووە.'],
    [/Refund the payments/i, 'ئەم فاتورەیە پارەی لەسەر دراوە؛ سەرەتا لە «دەستکاری» پارەی دراو بکە بە 0.'],
    [/payment records/i, 'ئەم فاتورەیە تۆماری پارەدانی هەیە؛ لە جیاتی سڕینەوە هەڵیبوەشێنەوە.'],
    [/Type the invoice number exactly/i, 'ژمارەی فاتورەکە بە تەواوی بنووسە بۆ دڵنیابوونەوە.'],
    [/Write a short reason/i, 'هۆکارێکی کورت بنووسە (لانیکەم 3 پیت).'],
    [/Nothing to change/i, 'هیچ گۆڕانکارییەک نییە.'],
    [/Shipment not found/i, 'بارەکە نەدۆزرایەوە.'],
    [/Invoice not found/i, 'فاتورەکە نەدۆزرایەوە؛ لیستەکە نوێ بکەرەوە.'],
    [/changed meanwhile/i, 'فاتورەکە لەم کاتەدا گۆڕا؛ لیستەکە نوێ بکەرەوە و دووبارە هەوڵ بدە.'],
    [/Only a cancelled invoice/i, 'تەنها فاتورەی هەڵوەشێنراوە دەگەڕێتەوە.'],
    [/An invoice number is/i, 'ژمارەی فاتورە تەنها پیت، ژمارە، بۆشایی و . / _ # - وەردەگرێت.'],
  ];
  // Same toast element the Staff Console uses, so the confirmation looks the same.
  const notify = (message) => {
    let el = document.getElementById('gcToast');
    if (!el) { el = document.createElement('div'); el.id = 'gcToast'; el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.textContent = message;
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.remove(), 3400);
  };
  const superError = (error) => { const message = String(error?.message || error || ''); const hit = SUPER_ERRORS.find(([pattern]) => pattern.test(message)); return hit ? hit[1] : (message || 'کردارەکە سەرکەوتوو نەبوو.'); };

  const styles = `
    @page { size: A4; margin: 0; }
    :root { --navy:#0b2748; --navy2:#123b62; --teal:#0bb4ad; --gold:#e1b52b; --ink:#14243a; --muted:#6a7787; --line:#d8e2ea; --paper:#f5f9fc; }
    * { box-sizing: border-box; }
    body { margin:0; background:var(--paper); color:var(--ink); font-family:Inter,"Noto Sans",Arial,sans-serif; }
    .invoice { width:210mm; min-height:297mm; margin:0 auto; background:var(--paper); overflow:visible; }
    .invoice-header { min-height:52mm; padding:10mm 14mm 8mm; background:linear-gradient(120deg,var(--navy),var(--navy2)); color:#fff; position:relative; overflow:hidden; }
    .invoice-header:after { content:""; position:absolute; width:70mm; height:70mm; right:-25mm; top:-43mm; border-radius:50%; background:rgba(11,180,173,.16); }
    .brand { display:flex; align-items:center; gap:5mm; position:relative; z-index:1; }
    .brand img { width:22mm; height:22mm; border-radius:50%; background:#fff; object-fit:cover; }
    .brand h1 { margin:0; font-size:9mm; line-height:1; letter-spacing:.4px; }
    .brand p { margin:2.5mm 0 0; color:#c6dfeb; font-size:3mm; font-weight:700; letter-spacing:.45px; }
    .brand small { display:block; margin-top:1.5mm; color:#d6e9ef; font-size:2.7mm; }
    .invoice-badge { position:absolute; z-index:2; right:14mm; top:9mm; width:44mm; padding:5mm; text-align:center; color:var(--navy); background:#fff; border-radius:3mm; box-shadow:0 5px 18px rgba(0,0,0,.16); }
    .invoice-badge b { display:block; font-size:4mm; letter-spacing:1px; }
    .invoice-badge strong { display:block; margin-top:1.8mm; color:var(--teal); font-size:4mm; }
    .invoice-badge span { display:block; margin-top:1.5mm; color:var(--muted); font-size:2.5mm; }
    .accent { height:1mm; background:linear-gradient(90deg,var(--gold),#ff9e5a,var(--teal)); }
    .body { padding:6mm 14mm 9mm; }
    .contact { padding-bottom:5mm; color:var(--navy); font-size:2.9mm; font-weight:750; }
    .contact span:not(:last-child):after { content:"•"; margin:0 3.5mm; color:var(--teal); }
    .card { background:#fff; border:1px solid var(--line); border-radius:3mm; box-shadow:0 3px 12px rgba(16,40,68,.06); }
    .customer { display:grid; grid-template-columns:1.1fr 2fr; gap:5mm; padding:5mm; align-items:center; }
    .label { color:var(--teal); text-transform:uppercase; letter-spacing:.6px; font-size:2.8mm; font-weight:850; }
    .bill h2 { margin:2mm 0 2.5mm; color:var(--navy); font-size:6mm; }
    .bill p { margin:0; color:var(--muted); font-size:2.8mm; }
    .meta { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:2.5mm; }
    .meta-box { min-height:20mm; padding:3.5mm 2.5mm; text-align:center; background:#f1f7fa; border:1px solid #dbe7ed; border-radius:2mm; }
    .meta-box label,.meta-box em { display:block; color:var(--muted); font-size:2.6mm; font-weight:750; }
    .meta-box em { margin-top:1mm; color:var(--teal); font-style:normal; }
    .meta-box strong { display:block; margin-top:2mm; color:var(--ink); font-size:3.5mm; }
    .status { display:flex; justify-content:space-between; margin-top:4mm; padding:3.5mm 5mm; border-radius:2.5mm; background:linear-gradient(100deg,var(--navy),#183c62); color:#fff; font-size:3mm; font-weight:850; }
    .status .total { color:var(--gold); }
    .items { margin-top:4mm; overflow:hidden; }
    .items-head,.item-row { display:grid; grid-template-columns:2fr .8fr .9fr 1fr .9fr; align-items:center; }
    .items-head { padding:3.5mm 4mm; border-radius:2.5mm 2.5mm 0 0; background:var(--navy); color:#fff; font-size:2.8mm; font-weight:850; }
    .items-head small { display:block; margin-top:1mm; color:var(--gold); font-size:2.4mm; }
    .item-row { min-height:14mm; padding:4mm; border:1px solid var(--line); border-top:0; background:#fff; font-size:3.2mm; }
    .item-row .item { border-left:2mm solid var(--teal); margin-left:-4mm; padding-left:4mm; font-weight:850; }
    .item-row .muted { color:var(--muted); }
    .item-row .amount { color:var(--navy); font-weight:850; }
    .financial { display:grid; grid-template-columns:1fr 1.05fr; gap:7mm; margin-top:6mm; padding:5mm; }
    .payment { padding-right:4mm; border-right:1px solid var(--line); }
    .payment .paid { margin:5mm 0 4mm; color:var(--navy); font-size:5mm; font-weight:900; }
    .mini { color:var(--muted); font-size:2.8mm; line-height:1.55; }
    .balance { display:inline-block; padding:3mm 4mm; border-radius:2mm; background:linear-gradient(100deg,var(--teal),#088fb8); color:#fff; font-size:2.7mm; font-weight:850; }
    .summary .sumline { display:flex; justify-content:space-between; padding:1.8mm 0; color:var(--muted); font-size:2.9mm; font-weight:750; }
    .summary .sumline b { color:var(--ink); font-size:3.3mm; }
    .bottom { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:5mm; margin-top:5mm; }
    .bottom .card { min-height:20mm; padding:4mm 5mm; display:flex; justify-content:space-between; align-items:center; gap:4mm; }
    .currency-total .mini { max-width:78mm; }
    .currency-total .value { color:var(--navy); font-size:5mm; font-weight:950; white-space:nowrap; }
    .theme-dark .currency-total .value,.theme-gold .currency-total .value { color:#f2f8ff; }
    .footer { margin-top:5mm; padding-top:4mm; border-top:1px solid var(--line); color:var(--muted); font-size:2.6mm; }
    .footer strong { color:var(--navy); font-size:2.9mm; }
    .thanks { margin-top:2mm; color:var(--teal); font-weight:850; }
    .theme-dark { --navy:#071426; --navy2:#122554; --teal:#19e6d2; --gold:#ffd45a; --ink:#f2f8ff; --muted:#a5b7c9; --line:#294563; --paper:#091523; }
    .theme-dark .card,.theme-dark .item-row { background:#10263c; }
    .theme-dark .meta-box { background:#142d3d; border-color:#3e6384; }
    .theme-dark .bill h2,.theme-dark .item-row .amount,.theme-dark .payment .paid,.theme-dark .iqd,.theme-dark .summary .sumline b,.theme-dark .footer strong { color:#f2f8ff; }
    .theme-dark .contact { color:#dcecff; }
    .theme-gold { --navy:#111; --navy2:#26231d; --teal:#c7a44a; --gold:#e4bf5b; --ink:#f4efe3; --muted:#b8b0a0; --line:#4a4130; --paper:#151515; }
    .theme-gold .card,.theme-gold .item-row { background:#1a1a18; }
    .theme-gold .meta-box { background:#172a3a; border-color:#675832; }
    .theme-gold .bill h2,.theme-gold .item-row .amount,.theme-gold .payment .paid,.theme-gold .iqd,.theme-gold .summary .sumline b,.theme-gold .footer strong { color:#f4efe3; }
    .theme-sky { --navy:#28546b; --navy2:#6d9db0; --teal:#52b7a4; --gold:#a9a35c; --ink:#294253; --muted:#718590; --line:#d4e5e6; --paper:#f8fcfc; }
    .theme-sky .invoice-header { background:linear-gradient(120deg,#dff0f5,#e8f4ef); color:var(--navy); }
    .theme-sky .brand h1 { color:var(--navy); }.theme-sky .brand p,.theme-sky .brand small { color:#527386; }
    .theme-sky .card,.theme-sky .item-row { background:#fff; }.theme-sky .meta-box { background:#eff8f5; }
    @media print { body { background:var(--paper); } .invoice { margin:0; } }
  `;

  // title is HTML: callers escape what they put in it.
  const openModal = (body, footer, title = 'دروستکردنی Invoice') => {
    document.getElementById('gcInvoiceModal')?.remove();
    const modal = document.createElement('div');
    modal.id = 'gcInvoiceModal';
    modal.className = 'gc-invoice-modal';
    const trigger = document.activeElement;
    modal.innerHTML = `<div class="gc-invoice-modal-card" role="dialog" aria-modal="true" aria-labelledby="gcInvoiceTitle">
      <div class="gc-invoice-modal-head"><div><span>GLOBALL CLOUD · FINANCE</span><h2 id="gcInvoiceTitle">${title}</h2></div>
        <button type="button" aria-label="داخستن" data-invoice-close>×</button></div>
      <div class="gc-invoice-modal-body" tabindex="0">${body}</div>
      <div class="gc-invoice-modal-foot">${footer}</div></div>`;
    document.body.appendChild(modal);
    const close = () => {
      modal.remove();
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
    modal.addEventListener('click', event => { if (event.target === modal || event.target.closest('[data-invoice-close]')) close(); });
    modal.addEventListener('keydown', event => {
      if (event.isComposing || event.defaultPrevented) return;
      if (event.key === 'Escape') { event.preventDefault(); close(); return; }
      if (event.key !== 'Tab') return;
      const targets = [...modal.querySelectorAll('button,input,textarea,select,[tabindex]')].filter(el =>
        !el.disabled && el.tabIndex >= 0 && el.getClientRects().length);
      const first = targets[0], last = targets[targets.length - 1];
      if (first && document.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    });
    modal.querySelector('[data-invoice-close]').focus({ preventScroll: true });
    return modal;
  };

  const line = (item = {}) => `<div class="gc-invoice-line" data-invoice-line>
    <label><span>ناوی کاڵا</span><input name="description" placeholder="Item / Description" value="${esc(item.description ?? '')}"></label>
    <label><span>بڕ</span><input name="quantity" type="number" min="0" step="any" value="${esc(item.quantity ?? 1)}" placeholder="Qty"></label>
    <label><span>یەکە</span><input name="basis" placeholder="Basis" value="${esc(item.basis ?? '')}"></label>
    <label><span>نرخی یەکە</span><input name="unit_price" type="number" min="0" step="any" value="${esc(item.unit_price ?? 0)}" placeholder="Unit price"></label>
    <label><span>کۆ</span><output dir="ltr" data-line-amount>0.00</output></label>
    <button type="button" data-remove-line aria-label="لابردنی کاڵا">×</button>
  </div>`;
  const role = () => String(window.gcStaffIdentity?.role || '');
  const FINANCE_EDITORS = ['admin', 'super_admin', 'accountant'];
  // Date columns are calendar days. Timestamps need the same local day as GCDate in the history.
  const dateOnly = (value) => {
    const raw = String(value || '');
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
    return /^\d{4}-\d{2}-\d{2}[T ]/.test(raw) ? localDay(raw) : '';
  };


  const loadInvoiceOptions = async (form, shipmentId = '') => {
    const select = form.elements.shipment_id;
    const message = form.closest('.gc-invoice-modal').querySelector('#gcInvoiceMsg');
    const contextualSave = form.closest('.gc-invoice-modal').querySelector('#gcSaveInvoice');
    if (shipmentId) contextualSave.disabled = true;
    select.innerHTML = '<option value="">بارەکان بارکردنە…</option>';
    try {
      const result = await get(`${API}?kind=invoice_options&limit=200`);
      const available = Array.isArray(result.items) ? result.items : [];
      const shipments = shipmentId ? available.filter(item => String(item.id) === shipmentId) : available;
      if (!shipments.length) {
        select.innerHTML = '<option value="">هیچ بارێکی چالاک لەم لقەدا نییە</option>';
        message.textContent = shipmentId ? 'ئەم بارە لە لیستی بارە ڕێپێدراوەکاندا نییە. فاتورە بۆ بارێکی تر لێرە دروست ناکرێت.' : 'بارێکی چالاک نەدۆزرایەوە؛ پێش دروستکردنی فاتورە بارێک تۆمار بکە.';
        return;
      }
      select.innerHTML = '<option value="">بارێک هەڵبژێرە…</option>' + shipments.map((item) => {
        const code = item.customer_gc_code || item.tracking_number || item.id;
        const name = item.customer_name || 'بێ ناو';
        const status = item.operational_status || item.status || '';
        const label = [code, name, status].filter(Boolean).join(' · ');
        return `<option value="${esc(item.id)}" data-name="${esc(name)}" data-date="${esc(item.created_at || '')}" data-label="${esc(code)}">${esc(label)}</option>`;
      }).join('');
      if (Number(result.exchange_rate_usd_iqd) > 0) form.elements.iqd_exchange_rate.value = String(result.exchange_rate_usd_iqd);
      select.addEventListener('change', () => {
        const option = select.options[select.selectedIndex];
        form.elements.bill_to_name.value = option?.dataset.name || '';
        form.elements.shipment_date.value = dateOnly(option?.dataset.date);
        form.elements.shipment_label.value = option?.dataset.label || '';
      });
      if (shipmentId) {
        select.value = shipmentId;
        if (select.value !== shipmentId) return;
        select.dispatchEvent(new Event('change', {bubbles:true}));
        contextualSave.disabled = false;
      }
      message.textContent = shipmentId ? 'فاتورە بۆ هەمان بار ئامادە دەکرێت؛ هێشتا پاشەکەوت نەکراوە.' : `${shipments.length} بار ئامادەی هەڵبژاردنن. زانیاریی کڕیار لە بارەکەوە دەهێنرێت.`;
    } catch (error) {
      select.innerHTML = '<option value="">بارەکان نەهاتن</option>';
      message.textContent = error.message || 'بارەکان نەهاتن.';
    }
  };


  const nonIssuedLabel = data => {
    const status = String(data.status || '').toLowerCase();
    if (/cancel|void/.test(status)) return 'VOID • هەڵوەشاوەتەوە';
    return status === 'draft' ? 'DRAFT • ڕەشنووس' : '';
  };
  const printClassicInvoice = (data, win) => {
    if (!win) { alert('پەنجەرەی چاپ نەکرایەوە؛ تکایە پاپ-ئەپ چالاک بکە.'); return; }
    win.opener = null;
    const formatDate = (value) => {
      const raw = String(value || '').trim().slice(0, 40);
      return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw.slice(8, 10) + '.' + raw.slice(5, 7) + '.' + raw.slice(0, 4) : esc(raw || '—');
    };
    const formatNumber = (value, digits = 2) => n(value).toLocaleString('en-US', {
      minimumFractionDigits: digits, maximumFractionDigits: digits
    });
    const items = Array.isArray(data.line_items) ? data.line_items : [];
    const subtotal = n(data.subtotal);
    const previousDebt = n(data.previous_debt);
    const additional = n(data.additional_charges);
    const discount = n(data.discount), tax = n(data.tax);
    const total = data.total == null ? Math.max(0, subtotal + previousDebt + additional - discount + tax) : n(data.total);
    const paid = n(data.paid_total);
    const balance = Math.max(0, total - paid);
    const rate = n(data.iqd_exchange_rate);
    const totalIqd = data.total_iqd == null ? (rate > 0 ? Math.round(total * rate) : null) : n(data.total_iqd);
    const boxCount = n(data.box_count);
    const pcsCount = n(data.pcs_count);
    // Quantities print as entered (0.9, 10.4); money always has two decimals and a leading $ ($16.60).
    const formatQty = (value) => n(value).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
    const usd = (value) => '$' + formatNumber(value, 2);
    // Like the workbook, the shipment line lists the goods when no description was typed (E.L.C • SHEIN).
    const shipmentText = String(data.shipment_description || '').trim()
      || items.map((item) => String(item.description || '').trim()).filter(Boolean).join(' • ');
    const state = nonIssuedLabel(data) || (total > 0 && balance <= 0 ? 'PAID • دراوە'
      : paid > 0 ? 'PARTIALLY PAID • بەشێک دراوە'
      : 'UNPAID • نەدراوە');
    const classicStyles = [
      '@page{size:A4;margin:0}',
      ':root{--navy:#0b2035;--teal:#0d8582;--gold:#d8a900;--ink:#152334;--line:#d4d9dc;--pale:#fff7d8;--soft:#eef2f5}',
      '*{box-sizing:border-box}',
      'html,body{margin:0;padding:0;background:#fff;color:var(--ink);font-family:Arial,"Noto Sans Arabic",sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}',
      '.gc-classic{width:210mm;min-height:297mm;margin:0 auto;background:#fff;overflow:visible;font-size:9pt}',
      '.topline{height:8mm;background:var(--navy);color:var(--gold);display:flex;align-items:center;justify-content:center;font-size:10pt;font-weight:900;letter-spacing:.4px}',
      '.brand{height:30mm;padding:2mm 5mm;display:grid;grid-template-columns:27mm 1fr;gap:3mm;align-items:center;direction:ltr;border-bottom:1px solid var(--line);border-top:0}',
      '.brand img{width:24mm;height:24mm;object-fit:contain;display:block}',
      '.brand-copy{direction:ltr;text-align:left;min-width:0}',
      '.brand h1{margin:0;color:var(--navy);font-size:22pt;line-height:1.05;font-weight:950;letter-spacing:.5px}',
      '.brand .sub{margin-top:1.6mm;color:var(--teal);font-size:12pt;font-weight:850}',
      '.brand .trade{margin-top:1.8mm;color:#607181;font-size:10pt;font-weight:800}',
      '.invoice-bar{height:11mm;padding:0 3mm;background:var(--navy);color:#fff;display:flex;align-items:center;justify-content:space-between;direction:ltr;font-size:14pt;font-weight:900}',
      '.invoice-bar strong{color:var(--gold);font-size:12pt}',
      '.status{height:8mm;display:grid;grid-template-columns:1.6fr 1fr;border-bottom:1px solid var(--line);font-size:11pt;font-weight:900}',
      '.status .label{padding:1.4mm 2mm;color:var(--teal);background:#fff}',
      '.status .value{display:flex;align-items:center;justify-content:center;background:var(--pale);color:#c20d0d;border-left:1px solid var(--line)}',
      '.customer-grid{border:1px solid var(--gold);border-bottom:0}',
      '.c-row{display:grid;grid-template-columns:1.6fr 1fr;min-height:7.8mm;border-bottom:1px solid var(--gold)}',
      '.c-left{min-width:0;border-right:1px solid var(--gold);display:flex;align-items:center;padding:1mm 2mm;background:var(--soft);font-weight:850;font-size:10pt}',
      '.c-title{color:var(--teal);font-weight:900}',
      '.c-name{color:var(--navy);font-size:11pt;font-weight:900}',
      '.c-meta{display:grid;grid-template-columns:1fr 1.05fr;min-width:0;font-size:9.5pt;font-weight:800}',
      '.c-meta span{padding:1.2mm 1.5mm;display:flex;align-items:center;color:var(--teal);background:var(--soft);min-width:0}',
      '.c-meta b{padding:1mm;display:flex;align-items:center;justify-content:center;text-align:center;color:#111;background:var(--pale);border-left:1px solid var(--gold);min-width:0;font-size:10pt}',
      '.shipment-left{display:grid;grid-template-columns:2fr .62fr .62fr;min-width:0}',
      '.shipment-description{display:flex;align-items:center;padding:1mm 2mm;background:var(--soft);color:#111;font-size:10pt;font-weight:900;min-width:0;overflow-wrap:anywhere}',
      '.box-count,.pcs-count{display:flex;align-items:center;justify-content:center;background:var(--soft);border-left:1px solid var(--gold);color:var(--teal);font-size:11pt;font-weight:900}',
      '.c-contacts{display:grid;grid-template-columns:1fr 1.1fr 1.1fr;min-height:9mm;border-bottom:1px solid var(--gold);direction:ltr}',
      '.c-contacts span{display:flex;align-items:center;justify-content:center;gap:1mm;padding:1.2mm 1.5mm;background:var(--soft);border-right:1px solid var(--gold);font-size:9.5pt;font-weight:900;min-width:0;overflow-wrap:anywhere;text-align:center}',
      '.c-contacts span:last-child{border-right:0}',
      '.items{width:100%;border-collapse:collapse;table-layout:fixed;direction:ltr;page-break-inside:auto}',
      '.items thead{display:table-header-group}',
      '.items tr{break-inside:avoid;page-break-inside:avoid}',
      '.items th{height:11mm;padding:1.2mm 1mm;background:var(--navy);color:#fff;border:1px solid #d8e0e5;font-size:8.1pt;font-weight:900;text-align:center}',
      '.items td{height:8.2mm;padding:1mm 1.5mm;border:1px solid var(--line);font-size:9.5pt;font-weight:800;text-align:center;color:#111}',
      '.items tbody tr:nth-child(even) td{background:var(--pale)}',
      '.items td:first-child{text-align:center}',
      '.items td:last-child{text-align:right;padding-right:3mm}',
      '.totals{width:100%;border-collapse:collapse;table-layout:fixed;break-inside:avoid;page-break-inside:avoid}',
      '.totals td{height:6.4mm;padding:1mm 2mm;border:1px solid var(--line);font-size:9.3pt;font-weight:850;color:#111}',
      '.totals td:first-child{text-align:left}',
      '.totals td:last-child{text-align:right;background:var(--pale);width:20%}',
      '.totals .grand td{height:9.5mm;background:var(--teal);color:#fff;font-size:10.5pt;font-weight:950}',
      '.totals .grand td:last-child{background:var(--teal)}',
      '.exchange{display:grid;grid-template-columns:1fr .72fr 1.55fr .8fr;border:1px solid var(--line);direction:ltr}',
      '.exchange div{min-height:9mm;padding:1.3mm 1.5mm;border-right:1px solid var(--line);display:flex;align-items:center;justify-content:center;text-align:center;font-size:9.2pt;font-weight:900;min-width:0}',
      '.exchange .rate-label,.exchange .rate-value{background:var(--pale)}',
      '.exchange .rate-value{font-weight:900}',
      '.exchange .paid-label{color:var(--teal)}',
      '.exchange .paid-value{background:var(--pale)}',
      '.balance-row{display:grid;grid-template-columns:1.72fr 1.45fr .83fr;direction:ltr}',
      '.balance-row div{min-height:8.5mm;padding:1.2mm 1.5mm;border:1px solid var(--line);display:flex;align-items:center;justify-content:space-between;font-size:9.5pt;font-weight:900;min-width:0}',
      '.balance-row .spacer{border-top:0;border-bottom:0;border-left:0;background:#fff}',
      '.balance-row .label{color:var(--teal);justify-content:center;text-align:center}',
      '.balance-row .value{color:#c20d0d;background:#fff;justify-content:center}',
      '.balance-row .iqd{color:#c20d0d;font-size:11.5pt}',
      '.signatures{min-height:10mm;display:grid;grid-template-columns:1fr 1fr;gap:8mm;padding:2mm 5mm;break-inside:avoid;page-break-inside:avoid}',
      '.signatures span{border-bottom:1px solid #63717d}',
      '.footer{border-top:1px solid var(--line);padding:2mm 2mm 1mm;text-align:center;color:#111;font-size:8.1pt;font-weight:850;line-height:1.55}',
      '.footer .contact{color:#00e;text-decoration:underline;font-size:10pt;font-weight:900}',
      '.footer .thanks{color:var(--teal);font-size:9pt;font-weight:900;margin-top:1mm}',
      '@media screen{body{background:#e9eef2;padding:12px}.gc-classic{box-shadow:0 8px 32px #10283d22}}',
      '@media print{html,body{width:210mm;min-height:297mm}.gc-classic{margin:0;box-shadow:none;min-height:297mm;overflow:visible}.customer-grid,.invoice-bar,.status,.exchange,.balance-row,.footer{break-inside:avoid;page-break-inside:avoid}}'
    ].join('');
    const rowHtml = (item) => '<tr><td>' + esc(item.description || '') + '</td><td>' +
      esc(formatQty(item.quantity)) + '</td><td>' + esc(item.basis || item.unit || '') +
      '</td><td>' + esc(usd(item.unit_price)) + '</td><td>' + esc(usd(item.amount)) + '</td></tr>';
    const rows = items.map(rowHtml).join('') + Array.from({ length: Math.max(0, 10 - items.length) }, () =>
      '<tr><td>&nbsp;</td><td></td><td></td><td></td><td>$0.00</td></tr>'
    ).join('');
    const html = [
      '<!doctype html><html lang="ckb" dir="ltr"><head><meta charset="utf-8">',
      '<meta name="viewport" content="width=device-width,initial-scale=1">',
      '<title>' + esc(data.invoice_number || 'Globall Cloud Invoice') + '</title><style>' + classicStyles + '</style></head><body>',
      '<main class="gc-classic">',
      '<div class="topline">★• INVOICE _ GLOBALL CLOUD •★</div>',
      '<header class="brand"><img src="/invoice-logo.png" alt="Globall Cloud"><div class="brand-copy">',
      '<h1>GLOBALL CLOUD</h1><div class="sub">لوجستیکی جیهانی • GLOBAL LOGISTICS</div>',
      '<div class="trade">FOR GENERAL TRADING - IMPORT &amp; EXPORT • بۆ بازرگانی گشتی</div>',
      '</div></header>',
      '<div class="invoice-bar"><span>INVOICE • فاتورە</span><strong>' + esc(data.invoice_number || '') + '</strong></div>',
      '<div class="status"><div class="label">STATUS / دۆخ:</div><div class="value">' + state + '</div></div>',
      '<section class="customer-grid">',
      '<div class="c-row"><div class="c-left c-title">BILL TO / CUSTOMER • بۆ کڕیار</div><div class="c-meta"><span>Invoice Date:</span><b>' + formatDate(data.invoice_date) + '</b></div></div>',
      '<div class="c-row"><div class="c-left c-name">Customer: ' + esc(data.bill_to_name || '—') + '</div><div class="c-meta"><span>Shipment Date:</span><b>' + formatDate(data.shipment_date) + '</b></div></div>',
      '<div class="c-row"><div class="shipment-left"><div class="shipment-description">Shipment: ' + esc(shipmentText || '—') + '</div><div class="box-count">BOX: ' + (boxCount ? formatNumber(boxCount, 0) : '—') + '</div><div class="pcs-count">PCS: ' + (pcsCount ? formatNumber(pcsCount, 0) : '—') + '</div></div><div class="c-meta"><span>Receipt No.:</span><b>' + esc(data.receipt_no || '—') + '</b></div></div>',
      '<div class="c-contacts"><span>LOCATION: ' + esc(data.bill_to_address || '—') + '</span><span>MOBILE : ' + esc(data.customer_mobile || '—') + '</span><span>Phone : ' + esc(data.customer_mobile2 || '—') + '</span></div>',
      '</section>',
      '<table class="items"><colgroup><col style="width:25%"><col style="width:17%"><col style="width:16%"><col style="width:18%"><col style="width:24%"></colgroup>',
      '<thead><tr><th>ITEM / DESCRIPTION • کاڵا</th><th>QUANTITY • بڕ</th><th>BASIS • بنەما</th><th>UNIT PRICE • نرخی یەکە</th><th>AMOUNT • بڕی پارە</th></tr></thead>',
      '<tbody>' + rows + '</tbody></table>',
      '<table class="totals"><tbody>',
      '<tr><td>SUBTOTAL • کۆی کاڵا</td><td>' + usd(subtotal) + '</td></tr>',
      discount ? '<tr><td>DISCOUNT • داشکاندن</td><td>−' + usd(discount) + '</td></tr>' : '',
      tax ? '<tr><td>TAX • باج</td><td>' + usd(tax) + '</td></tr>' : '',
      '<tr><td>QERZ / DEBT (from before) • قەرزی پێشوو</td><td>' + usd(previousDebt) + '</td></tr>',
      '<tr><td>ADDITIONAL CHARGES • خەرجی زیادە</td><td>' + usd(additional) + '</td></tr>',
      '<tr class="grand"><td>TOTAL USD • کۆی گشتی بە دۆلار</td><td>' + usd(total) + '</td></tr>',
      '</tbody></table>',
      '<div class="exchange"><div class="rate-label">RATE (1$) • نرخی</div><div class="rate-value">' + (rate ? 'IQD' + formatNumber(rate, 0) : '—') + '</div>',
      '<div class="paid-label">AMOUNT PAID • پارەی دراو</div><div class="paid-value"><b>' + usd(paid) + '</b></div></div>',
      '<div class="balance-row"><div class="spacer"></div><div class="label">BALANCE DUE • ماوە دەبێتە قەرز</div><div class="value"><b>' + usd(balance) + '</b></div></div>',
      '<div class="balance-row"><div class="spacer"></div><div class="label">TOTAL IN IQD • کۆی بە دینار</div><div class="value iqd"><b>' + (totalIqd != null ? 'IQD ' + totalIqd.toLocaleString('en-US') : '—') + '</b></div></div>',
      '<div class="signatures"><span></span><span></span></div>',
      '<footer class="footer"><div>GLOBALL CLOUD • ERBIL - HAWLERI NWE, NEXT TO GASHA INSTITUTE • هەولێر - هەولێری نوێ، تەنیشت پەیمانگای گەشە</div>',
      '<div class="contact">globallcloud@gmail.com • 0772 944 1884 • 0750 768 1884 • 0750 429 1341</div>',
      '<div class="thanks">Thank you for your business with Globall Cloud. • سوپاس بۆ مامەڵەکردنت لەگەڵ گڵۆباڵ کڵاود.</div>',
      '</footer></main><script>setTimeout(function(){window.print()},350)<\/script></body></html>'
    ].join('');
    win.document.open();
    win.document.write(html);
    win.document.close();
  };

  const printInvoice = (data, win) => {
    // Saved invoices carry no theme, so reprints from Invoice History use the same classic layout as the first print.
    // The classic layout is a USD invoice ($ amounts plus an IQD conversion), so a saved invoice in another currency
    // (for example a GC-SHOP invoice in IQD) keeps the currency-aware modern layout.
    const isUsd = String(data.currency || 'USD').trim().toUpperCase() === 'USD';
    if (isUsd && (!data.theme || data.theme === 'classic')) { printClassicInvoice(data, win); return; }
    const theme = data.theme || 'modern';
    const currency = esc(String(data.currency || 'USD').trim().toUpperCase());
    const totalHeading = isUsd ? 'TOTAL USD' : 'TOTAL ' + currency;
    const paid = n(data.paid_total);
    const total = n(data.total);
    const status = nonIssuedLabel(data) || (paid >= total && total > 0 ? 'PAID' : paid > 0 ? 'PARTIALLY PAID' : 'ISSUED');
    const items = (data.line_items || []).map((item) => `<div class="item-row"><div class="item">${esc(item.description || '')}</div><div>${esc(item.quantity || '')} ${esc(item.unit || '')}</div><div class="muted">${esc(item.basis || '')}</div><div>${money(item.unit_price, currency)}</div><div class="amount">${money(item.amount, currency)}</div></div>`).join('');
    if (!win) { alert('پەنجەرەی چاپ نەکرایەوە؛ تکایە پاپ-ئەپ چالاک بکە.'); return; }
    win.opener = null;
    win.document.open();
    win.document.write(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(data.invoice_number || 'Invoice')}</title><style>${styles}</style></head><body><main class="invoice ${theme === 'dark' ? 'theme-dark' : theme === 'gold' ? 'theme-gold' : theme === 'sky' ? 'theme-sky' : ''}"><header class="invoice-header"><div class="brand"><img src="/invoice-logo.png" alt="Globall Cloud logo"><div><h1>GLOBAL CLOUD</h1><p>GLOBAL LOGISTICS • FOR GENERAL TRADING</p><small>IMPORT &amp; EXPORT • ERBIL</small></div></div><div class="invoice-badge"><b>INVOICE</b><strong>${esc(data.invoice_number || '')}</strong><span>Receipt • ${esc(data.receipt_no || '—')}</span></div></header><div class="accent"></div><section class="body"><div class="contact"><span>0772 944 1884</span><span>0750 768 1884</span><span>0750 429 1341</span><span>globallcloud@gmail.com</span></div><section class="card customer"><div class="bill"><div class="label">Bill to / کڕیار</div><h2>${esc(data.bill_to_name || '—')}</h2><p>Shipment: ${esc(data.shipment_id || '—')} • Address: ${esc(data.bill_to_address || '—')}</p></div><div class="meta"><div class="meta-box"><label>Invoice Date</label><em>بەرواری فاتورە</em><strong>${esc(data.invoice_date || '—')}</strong></div><div class="meta-box"><label>Shipment Date</label><em>بەرواری بار</em><strong>${esc(data.shipment_date || '—')}</strong></div><div class="meta-box"><label>Due Date</label><em>بەرواری پارەدان</em><strong>${esc(data.due_at || '—')}</strong></div><div class="meta-box"><label>Receipt No.</label><em>ژمارەی وەسڵ</em><strong>${esc(data.receipt_no || '—')}</strong></div></div></section><div class="status"><span>INVOICE STATUS • ${status}</span><span class="total">${totalHeading} • ${money(total, currency)}</span></div><section class="card items"><div class="items-head"><div>ITEM<small>جۆری کاڵا</small></div><div>QUANTITY<small>کێش</small></div><div>BASIS<small>بنەما</small></div><div>UNIT PRICE<small>نرخی یەکە</small></div><div>AMOUNT<small>بڕی پارە</small></div></div>${items || '<div class="item-row"><div class="item">—</div><div>—</div><div>—</div><div>—</div><div class="amount">—</div></div>'}</section><section class="card financial"><div class="payment"><div class="label">Payment / پارەدان</div><div class="mini">Amount Paid / پارەی دراو</div><div class="paid">${money(paid, currency)}</div><span class="balance">BALANCE • ${money(Math.max(0,total-paid), currency)}</span></div><div class="summary"><div class="sumline"><span>SUBTOTAL</span><b>${money(data.subtotal, currency)}</b></div>${n(data.discount) ? `<div class="sumline"><span>DISCOUNT</span><b>− ${money(data.discount, currency)}</b></div>` : ''}${n(data.tax) ? `<div class="sumline"><span>TAX</span><b>${money(data.tax, currency)}</b></div>` : ''}<div class="sumline"><span>PREVIOUS DEBT</span><b>${money(data.previous_debt, currency)}</b></div><div class="sumline"><span>ADDITIONAL CHARGES</span><b>${money(data.additional_charges, currency)}</b></div></div></section><section class="bottom"${isUsd ? '' : ' style="grid-template-columns:1fr"'}><div class="card currency-total"><div><div class="label">${totalHeading}</div><div class="mini">${isUsd ? 'کۆی گشتی بە دۆلار' : 'کۆی گشتی'}</div></div><strong class="value">${money(total, currency)}</strong></div>${isUsd ? `<div class="card currency-total"><div><div class="label">TOTAL IQD</div><div class="mini">نرخی گۆڕین: 1 USD = ${n(data.iqd_exchange_rate).toLocaleString('en-US')} IQD</div></div><strong class="value">${n(data.total_iqd) ? `${n(data.total_iqd).toLocaleString('en-US')} IQD` : '—'}</strong></div>` : ''}</section><footer class="footer"><strong>GLOBAL CLOUD • ERBIL - HAWLERI NWE, NEXT TO GASHA INSTITUTE</strong><br>Hawler - Hawleri Nwe, Tanisht Paymangay Gasha • globalcloud@gmail.com<div class="thanks">Thank you for your business with Globall Cloud.</div></footer></section></main><script>setTimeout(()=>window.print(),300)<\/script></body></html>`);
    win.document.close();
  };

  const open = (existing = null, shipmentId = '') => {
    // Editing keeps the invoice number and shipment (the Super Admin tools change those) and saves through the same upsert.
    const editing = Boolean(existing && existing.id);
    const currency = String(existing?.currency || 'USD').trim().toUpperCase();
    if (!['USD', 'IQD', 'AED', 'CNY', 'EUR'].includes(currency)) {
      notify('دراوی ئەم پسوولەیە بۆ دەستکاری پشتگیری ناکرێت.');
      return;
    }
    const isUsd = currency === 'USD';
    const discount = n(existing?.discount), tax = n(existing?.tax);
    const superAdmin = role() === 'super_admin';
    const v = (key) => esc(existing?.[key] ?? '');
    const paidBefore = n(existing?.paid_total);
    const shipmentField = editing
      ? `<label>Shipment / GC code<input type="hidden" name="shipment_id" value="${v('shipment_id')}"><input value="${esc(existing.shipment_label || existing.bill_to_name || existing.shipment_id || '')}" readonly title="${v('shipment_id')}"></label>`
      : '<label>Shipment / GC code<select name="shipment_id" required><option value="">بارەکان بارکردنە…</option></select></label>';
    const paidField = !editing
      ? '<label>Amount paid<input name="amount_paid" type="number" min="0" step="0.01" value="0"></label>'
      : superAdmin
        ? `<label>کۆی پارەی دراو · ڕاستکردنەوە<input name="paid_correct" type="number" min="0" step="0.01" value="${paidBefore.toFixed(2)}"></label>`
        : `<label>پارەی نوێی وەرگیراو (پێشتر ${money(paidBefore, currency)})<input name="amount_paid" type="number" min="0" step="0.01" value="0"></label>`;
    const modal = openModal(`<form id="gcInvoiceForm" class="gc-invoice-form">
      ${editing ? `<p class="gc-invoice-msg" role="note">دەستکاریی فاتورەی <b dir="ltr">${v('invoice_number')}</b>: هەڵەکان ڕاست بکەرەوە و پاشەکەوت بکە؛ هەموو گۆڕانکارییەک لە تۆماری چالاکیدا دەنووسرێت.</p>` : ''}
      <div class="gc-invoice-grid">
        <label>Invoice number<input name="invoice_number" required value="${editing ? v('invoice_number') : `INVOICE-${new Date().getFullYear()}-`}" ${editing ? 'readonly' : ''}></label>
        ${shipmentField}
        <label>Invoice date<input name="invoice_date" type="date" value="${editing ? (dateOnly(existing.invoice_date) || today()) : today()}"></label>
        <label>Shipment date<input name="shipment_date" type="date" value="${editing ? dateOnly(existing.shipment_date) : ''}" ${editing ? '' : 'readonly'}></label>
        <label>Due date<input name="due_at" type="date" value="${editing ? dateOnly(existing.due_at) : ''}"></label>
        <label>Receipt No.<input name="receipt_no" placeholder="Receipt reference" value="${v('receipt_no')}"></label>
        <input type="hidden" name="currency" value="${currency}">
        <label>Bill to / Customer<input name="bill_to_name" placeholder="Customer name" value="${v('bill_to_name')}"></label>
        <label>Location / شوێن<input name="bill_to_address" placeholder="HAWLER" value="${v('bill_to_address')}"></label>
        <label>Customer mobile / مۆبایلی کڕیار<input name="customer_mobile" type="tel" inputmode="tel" autocomplete="tel" placeholder="07xx xxx xxxx" value="${v('customer_mobile')}"></label>
        <label>Phone / تەلەفۆن<input name="customer_mobile2" type="tel" inputmode="tel" autocomplete="tel" placeholder="07xx xxx xxxx" value="${v('customer_mobile2')}"></label>
        <label>Shipment description / جۆری بار<input name="shipment_description" placeholder="بەتاڵی بهێڵە بۆ ناوی کاڵاکان (E.L.C • SHEIN)" value="${v('shipment_description')}"></label>
        <label>Box count / ژمارەی کارتۆن<input name="box_count" type="number" min="0" step="1" inputmode="numeric" placeholder="1" value="${v('box_count')}"></label>
        <label>PCS / ژمارەی پارچە<input name="pcs_count" type="number" min="0" step="1" inputmode="numeric" placeholder="2" value="${v('pcs_count')}"></label>
        <input type="hidden" name="shipment_label" value="${v('shipment_label')}">
        ${isUsd ? `<label>USD → IQD rate<input name="iqd_exchange_rate" type="number" min="0.0001" step="0.0001" required placeholder="نرخی ڕۆژی فاتورە" value="${v('iqd_exchange_rate')}"></label>` : `<label>دراوی پسوولە<input value="${currency}" readonly></label>`}
        <label>Invoice design<select name="theme">${isUsd ? '<option value="classic" selected>Globall Classic • شێوازی وەسڵ</option>' : ''}<option value="modern">Modern Formal</option><option value="light">Light Simple</option><option value="dark">Dark Vivid</option><option value="sky">Sky &amp; Mint</option><option value="gold">Classic Black &amp; Gold</option></select></label>
      </div>
      <div class="gc-invoice-lines-head"><strong>ITEM / DESCRIPTION</strong><strong>QTY</strong><strong>BASIS</strong><strong>UNIT PRICE</strong><strong>AMOUNT</strong><span></span></div>
      <div id="gcInvoiceLines">${editing && Array.isArray(existing.line_items) && existing.line_items.length ? existing.line_items.map(line).join('') : line()}</div>
      <button type="button" class="btn" id="gcAddInvoiceLine">+ زیادکردنی item</button>
      <div class="gc-invoice-totals">
        <label>Subtotal<input name="subtotal" type="number" step="0.01" value="0" readonly></label>
        <label>Previous debt<input name="previous_debt" type="number" min="0" step="0.01" value="${editing ? n(existing.previous_debt) : 0}"></label>
        <label>Additional charges<input name="additional_charges" type="number" min="0" step="0.01" value="${editing ? n(existing.additional_charges) : 0}"></label>
        ${paidField}
        ${discount ? `<label>داشکاندن<input value="${discount}" readonly></label>` : ''}
        ${tax ? `<label>باج<input value="${tax}" readonly></label>` : ''}
        <strong>Total ${currency} <output id="gcInvoiceTotal">0.00</output></strong>
        ${isUsd ? '<strong>Total IQD <output id="gcInvoiceTotalIQD">—</output></strong>' : ''}
      </div>
      <div class="gc-invoice-grid">
        <label>Internal notes<textarea name="notes" rows="2" placeholder="تێبینیی ناوخۆیی">${v('notes')}</textarea></label>
      </div>
      <p id="gcInvoiceMsg" class="gc-invoice-msg" role="status"></p>
    </form>`, `<button type="button" class="btn" data-invoice-close>هەڵوەشاندنەوە</button><button type="button" class="btn primary" id="gcSaveInvoice">${editing ? 'پاشەکەوتکردنی گۆڕانکاری و چاپ' : 'پاشەکەوتکردن و چاپکردن'}</button>`, editing ? `دەستکاری فاتورە · <bdi dir="ltr">${v('invoice_number')}</bdi>` : 'دروستکردنی Invoice');
    const form = modal.querySelector('#gcInvoiceForm');
    const lines = modal.querySelector('#gcInvoiceLines');
    const calc = () => {
      let subtotal = 0;
      lines.querySelectorAll('[data-invoice-line]').forEach((row) => {
        const amount = n(row.querySelector('[name=quantity]').value) * n(row.querySelector('[name=unit_price]').value);
        subtotal += amount;
        row.querySelector('[data-line-amount]').textContent = amount.toFixed(2);
      });
      form.elements.subtotal.value = subtotal.toFixed(2);
      const previousDebt = n(form.elements.previous_debt.value);
      const additional = n(form.elements.additional_charges.value);
      const total = Math.max(0, subtotal + previousDebt + additional - discount + tax);
      const rate = isUsd ? n(form.elements.iqd_exchange_rate.value) : null;
      modal.querySelector('#gcInvoiceTotal').textContent = total.toFixed(2);
      if (isUsd) modal.querySelector('#gcInvoiceTotalIQD').textContent = rate > 0 ? Math.round(total * rate).toLocaleString('en-US') + ' IQD' : '—';
      return { subtotal, previousDebt, total, totalIqd: rate > 0 ? Math.round(total * rate) : null, rate };
    };
    form.addEventListener('input', calc);
    form.addEventListener('change', calc);
    if (!editing) void loadInvoiceOptions(form, shipmentId);
    modal.querySelector('#gcAddInvoiceLine').onclick = () => { lines.insertAdjacentHTML('beforeend', line()); calc(); };
    lines.addEventListener('click', (event) => {
      if (event.target.closest('[data-remove-line]')) {
        event.target.closest('[data-invoice-line]').remove();
        calc();
      }
    });
    calc();
    modal.querySelector('#gcSaveInvoice').onclick = async () => {
      const button = modal.querySelector('#gcSaveInvoice');
      const message = modal.querySelector('#gcInvoiceMsg');
      if (button.disabled || !form.reportValidity()) return;
      // Open synchronously from the tap so Safari/iOS does not block the print window after the network request.
      const printWindow = window.open('', '_blank');
      if (!printWindow) {
        message.textContent = 'پەنجەرەی چاپ نەکرایەوە؛ پاپ-ئەپ لە Safari ڕێگەپێبدە و دووبارە هەوڵ بدە.';
        return;
      }
      printWindow.document.write('<!doctype html><html><body style="font:16px sans-serif;padding:24px;direction:rtl">فاتورەکە خەریکی ئامادەکردنە…</body></html>');
      button.disabled = true;
      message.textContent = 'خەریکی پاشەکەوتکردنی فاتورە…';
      let invoice = null;
      let paidTotal = 0;
      let paymentWarning = '';
      let detailsWarning = '';
      let values;
      let data;
      try {
        values = calc();
        const formData = new FormData(form);
        const items = [...lines.querySelectorAll('[data-invoice-line]')].map((row) => ({
          description: row.querySelector('[name=description]').value.trim(),
          quantity: n(row.querySelector('[name=quantity]').value),
          basis: row.querySelector('[name=basis]').value.trim(),
          unit_price: n(row.querySelector('[name=unit_price]').value),
          amount: n(row.querySelector('[data-line-amount]').textContent)
        })).filter((item) => item.description || item.amount);
        if (!formData.get('shipment_id') || (shipmentId && formData.get('shipment_id') !== shipmentId)) throw new Error('تکایە هەمان باری ڕێپێدراو هەڵبژێرە.');
        if (!items.length || items.some((item) => !item.description || item.quantity <= 0)) throw new Error('لانیکەم یەک Item بە ناو و ژمارەی دروست پێویستە.');
        const paidTarget = editing && superAdmin ? n(formData.get('paid_correct')) : paidBefore + n(formData.get('amount_paid'));
        if (paidTarget < 0 || n(formData.get('amount_paid')) < 0 || paidTarget > values.total + 0.001) throw new Error('پارەی دراو نابێت لە کۆی فاتورە زیاتر بێت.');
        const paid = Math.max(0, Math.round((paidTarget - paidBefore) * 100) / 100);
        const refund = Math.max(0, Math.round((paidBefore - paidTarget) * 100) / 100);
        if (isUsd && !(values.rate > 0)) throw new Error('نرخی دۆلار بە دینار بنووسە.');
        data = {
          invoice_number: formData.get('invoice_number'),
          shipment_id: formData.get('shipment_id'),
          invoice_date: formData.get('invoice_date') || today(),
          shipment_date: formData.get('shipment_date') || null,
          due_at: editing && formData.get('due_at') === dateOnly(existing.due_at)
            ? existing.due_at || null : formData.get('due_at') || null,
          receipt_no: formData.get('receipt_no'),
          bill_to_name: formData.get('bill_to_name'),
          bill_to_address: formData.get('bill_to_address'),
          customer_mobile: formData.get('customer_mobile') || '',
          customer_mobile2: formData.get('customer_mobile2') || '',
          shipment_description: formData.get('shipment_description') || '',
          box_count: n(formData.get('box_count')),
          pcs_count: n(formData.get('pcs_count')),
          shipment_label: formData.get('shipment_label') || '',
          currency,
          discount,
          payment_method: existing?.payment_method || null,
          notes: formData.get('notes'),
          line_items: items,
          subtotal: values.subtotal,
          previous_debt: values.previousDebt,
          additional_charges: n(formData.get('additional_charges')),
          iqd_exchange_rate: values.rate,
          total_iqd: values.totalIqd,
          tax,
          status: editing && ['void', 'draft'].includes(String(existing.status)) ? String(existing.status) : 'issued'
        };
        const paymentKey = form.dataset.paymentKey || (form.dataset.paymentKey = (crypto.randomUUID ? crypto.randomUUID() : `gc-${Date.now()}-${Math.random().toString(36).slice(2)}`));
        // A lower total than what was paid is refused, so the refund is posted before the corrected invoice.
        if (refund > 0) {
          await post('record_payment', {
            invoice_id: existing.id,
            amount: refund,
            transaction_type: 'refund',
            status: 'succeeded',
            provider: 'manual',
            method: 'correction',
            idempotency_key: `invoice-${existing.id}-refund-${paymentKey}`
          });
        }
        invoice = await post('upsert_invoice', data);
        // The invoice save does not carry the print-only fields (shipment date/description, BOX, PCS, mobile, phone).
        // Save them on the invoice too, so a reprint from Invoice History shows the same sheet. If this step fails the
        // invoice itself is already saved and this print still uses the form values; staff get a warning.
        if (invoice?.id) {
          try {
            const client = authClient();
            if (!client?.rpc) throw new Error('Supabase client unavailable');
            const whole = (value) => (Number.isFinite(value) && value > 0 ? Math.round(value) : null);
            const saved = await client.rpc('set_shipment_invoice_print_details', {
              p_invoice_id: invoice.id,
              p_shipment_date: data.shipment_date || null,
              p_shipment_description: data.shipment_description || null,
              p_box_count: whole(data.box_count),
              p_pcs_count: whole(data.pcs_count),
              p_customer_mobile: data.customer_mobile || null,
              p_customer_mobile2: data.customer_mobile2 || null
            });
            if (saved?.error) throw saved.error;
            if (saved?.data?.id) invoice = { ...invoice, ...saved.data };
          } catch (error) {
            detailsWarning = 'BOX / PCS / مۆبایل لەگەڵ فاتورەکە پاشەکەوت نەکران؛ ئەم چاپە تەواوە بەڵام لە دووبارە چاپدا دەرناکەون.';
          }
        }
        paidTotal = n(invoice?.paid_total);
        if (paid > 0 && invoice?.id) {
          try {
            await post('record_payment', {
              invoice_id: invoice.id,
              amount: paid,
              transaction_type: 'payment',
              status: 'succeeded',
              provider: 'manual',
              method: data.payment_method || 'manual',
              idempotency_key: `invoice-${invoice.id}-${paymentKey}`
            });
            paidTotal += paid;
          } catch (error) {
            paymentWarning = error.message || 'پارەدان تۆمار نەکرا.';
          }
        }
        const historyPanel = document.getElementById('gcInvoiceHistoryPanel');
        if (historyPanel) void loadHistory(historyPanel);
        // Both problems can happen on one save; staff must see each of them.
        const warnings = [
          paymentWarning ? `پارەدان تۆمار نەکرا: ${paymentWarning}` : '',
          detailsWarning
        ].filter(Boolean);
        message.textContent = warnings.length
          ? `فاتورە پاشەکەوت کرا؛ بەڵام ${warnings.join(' — ')}`
          : 'فاتورە پاشەکەوت کرا و ئامادەی چاپە.';
        printInvoice({
          ...data,
          ...invoice,
          // The saved row may predate these columns or have them empty; this print always shows what staff typed.
          shipment_date: data.shipment_date,
          shipment_description: data.shipment_description,
          box_count: data.box_count,
          pcs_count: data.pcs_count,
          customer_mobile: data.customer_mobile,
          customer_mobile2: data.customer_mobile2,
          paid_total: paidTotal,
          total: invoice?.total == null ? values.total : n(invoice.total),
          currency,
          total_iqd: isUsd ? invoice?.total_iqd ?? values.totalIqd : null,
          iqd_exchange_rate: values.rate,
          theme: formData.get('theme')
        }, printWindow);
      } catch (error) {
        printWindow.close();
        message.textContent = error.message || 'Invoice دروست نەکرا.';
      } finally {
        button.disabled = false;
      }
    };
  };

  // Super Admin repair kit for one saved invoice: number, shipment, cancel/bring back, delete.
  const invoiceTools = (item, panel) => {
    const paid = n(item.paid_total);
    const isVoid = String(item.status) === 'void';
    const number = esc(item.invoice_number || '');
    const modal = openModal(`<div class="gc-invoice-form" id="gcInvoiceTools">
      <p class="gc-invoice-msg" role="note">هەموو گۆڕانکارییەک هۆکاری دەوێت و لە تۆماری چالاکیدا دەنووسرێت. پارەی دراو: <b>${money(paid, item.currency || 'USD')}</b>${paid > 0 ? ' — گۆڕینی بار، هەڵوەشاندنەوە و سڕینەوە تەنها کاتێک دەکرێت کە پارەی دراو 0 بێت (لە «دەستکاری» ڕاستی بکەرەوە).' : ''}</p>
      <div class="gc-invoice-grid">
        <label>هۆکار (پێویستە)<input name="reason" maxlength="300" placeholder="بۆ نموونە: ژمارەکە بە هەڵە نووسرابوو"></label>
      </div>
      <h3>ڕاستکردنەوەی ژمارە و بار</h3>
      <div class="gc-invoice-grid">
        <label>ژمارەی فاتورە<input name="invoice_number" dir="ltr" maxlength="120" value="${number}"></label>
        <label>بار / GC code<select name="shipment_id"><option value="">— هەمان بار —</option></select></label>
      </div>
      <div class="actions"><button type="button" class="btn primary" data-tool="correct">پاشەکەوتکردنی ڕاستکردنەوە</button></div>
      <h3>${isVoid ? 'گەڕاندنەوەی فاتورە' : 'هەڵوەشاندنەوەی فاتورە'}</h3>
      <p class="muted">${isVoid ? 'فاتورەکە دەگەڕێتەوە دۆخی Issued.' : 'فاتورەکە دەمێنێتەوە بەڵام وەک هەڵوەشێنراوە (Cancelled) نیشان دەدرێت.'}</p>
      <div class="actions"><button type="button" class="btn ${isVoid ? '' : 'danger'}" data-tool="${isVoid ? 'restore' : 'void'}">${isVoid ? 'گەڕاندنەوە' : 'هەڵوەشاندنەوە'}</button></div>
      <h3>سڕینەوەی هەمیشەیی</h3>
      <p class="muted">تەنها بۆ فاتورەی هەڵە کە هیچ پارەدانێکی لەسەر تۆمار نەکراوە. وێنەیەکی تەواوی فاتورەکە لە تۆماری چالاکیدا دەمێنێتەوە.</p>
      <div class="gc-invoice-grid"><label>بۆ دڵنیابوون ژمارەی فاتورە بنووسە<input name="confirm_number" dir="ltr" autocomplete="off" placeholder="${number}"></label></div>
      <div class="actions"><button type="button" class="btn danger" data-tool="delete" disabled>سڕینەوەی فاتورە</button></div>
      <p class="gc-invoice-msg" id="gcInvoiceToolsMsg" role="status" aria-live="polite"></p>
    </div>`, '<button type="button" class="btn" data-invoice-close>داخستن</button>', `چاککردنی فاتورە · <bdi dir="ltr">${number}</bdi>`);
    const root = modal.querySelector('#gcInvoiceTools');
    const field = (name) => root.querySelector(`[name="${name}"]`);
    const message = root.querySelector('#gcInvoiceToolsMsg');
    const key = (value) => String(value || '').normalize('NFKC').toUpperCase().replace(/\s+/g, ' ').trim();
    const deleteButton = root.querySelector('[data-tool="delete"]');
    field('confirm_number').addEventListener('input', () => { deleteButton.disabled = key(field('confirm_number').value) !== key(item.invoice_number); });
    // Shipments to move to: the same list the new-invoice form offers.
    get(`${API}?kind=invoice_options&limit=200`).then((result) => {
      const select = field('shipment_id');
      const rows = (Array.isArray(result.items) ? result.items : []).filter((row) => String(row.id) !== String(item.shipment_id));
      select.insertAdjacentHTML('beforeend', rows.map((row) => `<option value="${esc(row.id)}">${esc([row.customer_gc_code || row.tracking_number || row.id, row.customer_name || ''].filter(Boolean).join(' · '))}</option>`).join(''));
    }).catch(() => { message.textContent = 'لیستی بارەکان نەهات؛ گۆڕینی ژمارە هێشتا دەکرێت.'; });
    const run = async (button, action, data, done) => {
      const why = field('reason').value.trim();
      if (why.length < 3) { message.textContent = 'هۆکارێکی کورت بنووسە (لانیکەم 3 پیت).'; field('reason').focus(); return; }
      root.querySelectorAll('[data-tool]').forEach((b) => { b.disabled = true; });
      message.textContent = 'خەریکە…';
      try {
        await superPost(action, { id: item.id, reason: why, ...data });
        void loadHistory(panel);
        modal.remove();
        notify(done);
      } catch (error) {
        message.textContent = superError(error);
        root.querySelectorAll('[data-tool]').forEach((b) => { b.disabled = false; });
        deleteButton.disabled = key(field('confirm_number').value) !== key(item.invoice_number);
      }
    };
    root.addEventListener('click', (event) => {
      const button = event.target.closest('[data-tool]');
      if (!button || button.disabled) return;
      const tool = button.dataset.tool;
      if (tool === 'correct') {
        const data = {};
        if (key(field('invoice_number').value) !== key(item.invoice_number)) data.invoice_number = field('invoice_number').value;
        if (field('shipment_id').value) data.shipment_id = field('shipment_id').value;
        if (!Object.keys(data).length) { message.textContent = 'هیچ گۆڕانکارییەک نییە.'; return; }
        void run(button, 'invoice_correct', data, 'فاتورەکە ڕاست کرایەوە.');
      } else if (tool === 'void') {
        void run(button, 'invoice_void', {}, 'فاتورەکە هەڵوەشێنرایەوە.');
      } else if (tool === 'restore') {
        void run(button, 'invoice_restore', {}, 'فاتورەکە گەڕایەوە.');
      } else if (tool === 'delete') {
        void run(button, 'invoice_delete', { confirm_number: field('confirm_number').value }, 'فاتورەکە سڕایەوە.');
      }
    });
  };

  window.gcInvoiceCreate = open;
  window.gcInvoiceForShipment = (shipmentId) => {
    if (!FINANCE_EDITORS.includes(role()) || !String(shipmentId || '').trim()) throw new Error('Finance permission required');
    return open(null, String(shipmentId));
  };
  window.gcInvoicePrint = printInvoice;
  // An invoice list belongs to one Finance screen, not to a later visit or staff session.
  const histories = new WeakMap();
  const historyStatus = (item) => {
    const total = n(item.total), paid = n(item.paid_total);
    const status = String(item.status || 'issued').toLowerCase().replace(/\s+/g, '_');
    if (/cancel|void/.test(status)) return 'cancelled';
    if (total > 0 && paid >= total) return 'paid';
    if (paid > 0) return 'partially_paid';
    if (item.due_at && new Date(item.due_at).getTime() < Date.now()) return 'overdue';
    return status;
  };
  const historyLabels = {
    issued: 'دەرچووە', partially_paid: 'بەشێکی دراوە', paid: 'دراوە',
    overdue: 'کاتی تێپەڕیوە', cancelled: 'هەڵوەشاوەتەوە'
  };
  const historyRender = panel => {
    const items = histories.get(panel)?.items;
    if (!items || !panel.isConnected) return;
    const query = String(panel.querySelector('[data-gc-invoice-search]').value).trim().toLowerCase();
    const wanted = panel.querySelector('[data-gc-invoice-status]').value;
    const rows = items.filter(item => {
      const values = [item.invoice_number, item.bill_to_name, item.shipment_id, item.receipt_no, item.shipment_description];
      return (!query || values.some(value => String(value || '').toLowerCase().includes(query))) &&
        (wanted === 'all' || historyStatus(item) === wanted);
    });
    panel.querySelector('[data-gc-invoice-count]').textContent = `${rows.length} / ${items.length}`;
    panel.querySelector('tbody').innerHTML = rows.length ? rows.map(item => {
      const total = n(item.total), paid = n(item.paid_total);
      const balance = Math.max(0, total - paid), status = historyStatus(item);
      const due = item.due_at ? (window.GCDate?.date(item.due_at) || item.due_at) : '—';
      return `<tr>
        <td data-label="پسوولە"><bdi dir="auto" class="mono">${esc(item.invoice_number || '—')}</bdi></td>
        <td data-label="کڕیار"><bdi>${esc(item.bill_to_name || '—')}</bdi></td>
        <td data-label="بار"><bdi dir="ltr" class="mono">${esc(item.shipment_id || '—')}</bdi></td>
        <td data-label="کۆ"><bdi dir="ltr">${esc(money(total, item.currency || 'USD'))}</bdi></td>
        <td data-label="دۆخ"><span class="pill ${status === 'paid' ? 'mint' : balance > 0 ? 'warn' : ''}">${esc(historyLabels[status] || status)}</span></td>
        <td data-label="وادەی پارەدان"><span>${esc(due)}</span></td>
        <td><div class="actions">
          <button class="btn" type="button" data-gc-invoice-view="${esc(item.id)}">بینین</button>
          <button class="btn" type="button" data-gc-invoice-reprint="${esc(item.id)}">چاپ</button>
          ${FINANCE_EDITORS.includes(role()) ? `<button class="btn" type="button" data-gc-invoice-edit="${esc(item.id)}">دەستکاری</button>` : ''}
          ${role() === 'super_admin' ? `<button class="btn danger" type="button" data-gc-invoice-fix="${esc(item.id)}" title="ژمارە، بار، هەڵوەشاندنەوە یان سڕینەوە">چاککردن</button>` : ''}
        </div></td></tr>`;
    }).join('') : `<tr><td colspan="7"><div class="empty">${items.length ? 'هیچ پسوولەیەک بەم فلتەرە نەدۆزرایەوە.' : 'هێشتا هیچ پسوولەیەک تۆمار نەکراوە.'}</div></td></tr>`;
  };
  const historyReprint = (item) => { const printWindow = window.open('', '_blank'); if (!printWindow) { alert('پەنجەرەی چاپ نەکرایەوە؛ پاپ-ئەپ چالاک بکە.'); return; } printInvoice(item, printWindow); };
  const historyView = item => {
    const total = n(item.total), paid = n(item.paid_total), currency = item.currency || 'USD';
    const amount = value => `<bdi dir="ltr">${esc(money(value, currency))}</bdi>`;
    const status = historyStatus(item);
    const lines = Array.isArray(item.line_items) ? item.line_items : [];
    const modal = openModal(`<div class="gc-history-detail">
      <dl>
        <div><dt>دۆخ</dt><dd>${esc(historyLabels[status] || status)}</dd></div>
        <div><dt>کۆی گشتی</dt><dd>${amount(total)}</dd></div>
        <div><dt>دراوە</dt><dd>${amount(paid)}</dd></div>
        <div><dt>ماوە</dt><dd>${amount(Math.max(0, total - paid))}</dd></div>
      </dl>
      <dl>
        <div><dt>بار</dt><dd><bdi dir="ltr">${esc(item.shipment_id || '—')}</bdi></dd></div>
        <div><dt>ژمارەی وەسڵ</dt><dd>${esc(item.receipt_no || '—')}</dd></div>
        <div><dt>بەروار</dt><dd><bdi dir="ltr">${esc(item.invoice_date || '—')}</bdi></dd></div>
        <div><dt>ناونیشان</dt><dd>${esc(item.bill_to_address || '—')}</dd></div>
      </dl>
      <section><h3>ناوەڕۆکی پسوولە</h3>${lines.length ? `<ul>${lines.map(line =>
        `<li><bdi>${esc(line.description || '—')}</bdi> × ${esc(line.quantity ?? 0)}</li>`
      ).join('')}</ul>` : '<p>هیچ کاڵایەک تۆمار نەکراوە.</p>'}</section>
    </div>`, '<button class="btn" data-invoice-close>داخستن</button><button class="btn primary" id="gcInvoiceHistoryReprint">دووبارە چاپکردن</button>',
    `<bdi dir="ltr">${esc(item.invoice_number || 'پسوولە')}</bdi> · ${esc(item.bill_to_name || '—')}`);
    modal.querySelector('#gcInvoiceHistoryReprint').onclick = () => historyReprint(item);
  };
  const loadHistory = async panel => {
    if (!panel?.isConnected || !FINANCE_EDITORS.includes(role())) return;
    histories.get(panel)?.controller?.abort();
    const controller = new AbortController();
    const entry = { controller, owner: window.gcStaffIdentity };
    histories.set(panel, entry);
    const current = () => panel.isConnected && histories.get(panel) === entry &&
      window.gcStaffIdentity === entry.owner && FINANCE_EDITORS.includes(role());
    const refresh = panel.querySelector('[data-gc-invoice-refresh]');
    const body = panel.querySelector('tbody');
    refresh.disabled = true;
    body.setAttribute('aria-busy', 'true');
    panel.querySelector('[data-gc-invoice-count]').textContent = '—';
    body.innerHTML = '<tr><td colspan="7"><div class="empty" role="status">پسوولەکان بار دەکرێن…</div></td></tr>';
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const result = await request(`${API}?kind=invoices&limit=200`, { signal: controller.signal });
      if (!current()) return;
      if (!Array.isArray(result?.items)) throw new Error('لیستی پسوولەکان بە تەواوی نەگەیشت.');
      entry.items = result.items;
      historyRender(panel);
    } catch (error) {
      if (!current()) return;
      const message = controller.signal.aborted ? 'وەڵامی سێرڤەر دواکەوت.' : error.message;
      body.innerHTML = `<tr><td colspan="7"><div class="empty" role="alert">پسوولەکان بار نەبوون. ${esc(message || '')}
        <button type="button" class="btn" data-gc-history-retry>دووبارە هەوڵ بدەرەوە</button></div></td></tr>`;
      body.querySelector('[data-gc-history-retry]').onclick = () => loadHistory(panel);
    } finally {
      clearTimeout(timeout);
      if (current()) {
        refresh.disabled = false;
        body.removeAttribute('aria-busy');
        delete entry.controller;
      }
    }
  };
  const mount = () => {
    const view = document.getElementById('view');
    // The protected invoices endpoint only accepts admin, super_admin and accountant.
    if (!view?.querySelector('#financeSearch') || !FINANCE_EDITORS.includes(role())) return;
    const actions = view.querySelector('.section-head .actions');
    if (actions && !document.getElementById('gcInvoiceTemplateBtn')) {
      const button = document.createElement('button');
      button.id = 'gcInvoiceTemplateBtn'; button.className = 'btn primary';
      button.textContent = '+ پسوولەی نوێ'; button.onclick = () => open(); actions.prepend(button);
    }
    if (view.querySelector('#gcInvoiceHistoryPanel')) return;
    const panel = document.createElement('section');
    panel.id = 'gcInvoiceHistoryPanel';
    panel.className = 'card gc-invoice-history-wrap';
    panel.innerHTML = `<div class="card-head"><div><h3>مێژووی پسوولەکان</h3>
      <p class="muted">گەڕان لە دوایین ٢٠٠ پسوولەدا</p></div>
      <bdi dir="ltr" class="pill" aria-live="polite" data-gc-invoice-count>—</bdi></div>
      <div class="toolbar"><input class="field" type="search" data-gc-invoice-search aria-label="گەڕان لە پسوولەکان" placeholder="پسوولە، کڕیار، بار یان وەسڵ">
      <select class="field" data-gc-invoice-status aria-label="دۆخی پسوولە"><option value="all">هەموو دۆخەکان</option>
        ${Object.entries(historyLabels).map(([key,label]) => `<option value="${key}">${label}</option>`).join('')}
      </select><button class="btn" type="button" data-gc-invoice-refresh>نوێکردنەوە</button></div>
      <div class="table-wrap" tabindex="0" role="region" aria-label="مێژووی پسوولەکان"><table class="table"><thead>
        <tr><th>پسوولە</th><th>کڕیار</th><th>بار</th><th>کۆ</th><th>دۆخ</th><th>وادەی پارەدان</th><th>کردارەکان</th></tr>
      </thead><tbody></tbody></table></div>`;
    view.appendChild(panel);
    panel.querySelector('[data-gc-invoice-search]').oninput = () => historyRender(panel);
    panel.querySelector('[data-gc-invoice-status]').onchange = () => historyRender(panel);
    panel.querySelector('[data-gc-invoice-refresh]').onclick = () => loadHistory(panel);
    panel.addEventListener('click', (event) => {
      const button = event.target.closest('[data-gc-invoice-view],[data-gc-invoice-reprint],[data-gc-invoice-edit],[data-gc-invoice-fix]');
      if (!button) return;
      const id = button.dataset.gcInvoiceView || button.dataset.gcInvoiceReprint || button.dataset.gcInvoiceEdit || button.dataset.gcInvoiceFix;
      const item = histories.get(panel)?.items?.find(invoice => String(invoice.id) === String(id));
      if (!item) return;
      if ('gcInvoiceView' in button.dataset) historyView(item);
      else if ('gcInvoiceReprint' in button.dataset) historyReprint(item);
      else if ('gcInvoiceEdit' in button.dataset) open(item);
      else invoiceTools(item, panel);
    });
    void loadHistory(panel);
  };
  window.gcStaffInvoiceHistoryMount = mount;
  mount();
})();
