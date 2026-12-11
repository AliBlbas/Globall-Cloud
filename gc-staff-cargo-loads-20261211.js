(() => {
  'use strict';

  /*
   * Staff Console — باری وشکانی (Dubai → Erbil loads).
   * Replaces the "barekra" workbook sheet and the per-customer WhatsApp groups:
   * receive goods in Dubai with photos, ship the load, photograph and weigh in
   * Erbil, price per kg, deliver, and send each step to the customer.
   * Every rule (roles, prices, branches) is enforced by the cargo-loads Edge
   * Function; this module only shows what the server returns.
   */
  if (window.__gcStaffCargoLoads20261211) return;
  window.__gcStaffCargoLoads20261211 = true;

  const SUPABASE_URL = 'https://ahslifnthiwfkmaswjno.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_M4UtzEbCLwMCd9LanFWw5g_5b7-fWda';
  const ENDPOINT = SUPABASE_URL + '/functions/v1/cargo-loads';
  const MAX_PHOTOS = 8;

  const S = { can: {}, loads: [], load: null, items: [], summary: null, types: [], filter: 'all', q: '', selected: new Set(), loadId: null };

  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v, d = 2) => (v === null || v === undefined || v === '') ? '—' : Number(v).toLocaleString('en-US', { maximumFractionDigits: d });
  const usd = (v) => (v === null || v === undefined) ? '—' : Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '$';
  const iqd = (v) => (v === null || v === undefined) ? '—' : Math.round(Number(v)).toLocaleString('en-US') + ' IQD';
  const ltr = (v) => '<bdi class="mono" dir="ltr">' + esc(v) + '</bdi>';
  // Numbers with a unit ("14.2 kg", "35,784 IQD") read backwards inside right-to-left text unless isolated.
  const U = (v) => '<bdi dir="ltr">' + esc(v) + '</bdi>';
  const kg = (v) => U(num(v) + ' kg');
  // WhatsApp text: one line per element so each line takes its own direction.
  const waHtml = (t) => String(t || '').split('\n').map((line) => '<div dir="auto">' + (esc(line) || '&nbsp;') + '</div>').join('');
  const day = (v) => { if (!v) return '—'; const d = new Date(v); return Number.isNaN(d.getTime()) ? esc(v) : d.toLocaleDateString('en-GB'); };
  const today = () => { const d = new Date(Date.now() - new Date().getTimezoneOffset() * 60000); return d.toISOString().slice(0, 10); };
  const STATUS = {
    receiving: ['وەرگرتن لە دوبەی', 'warn'],
    shipped: ['لە ڕێگادایە', ''],
    arrived: ['گەیشتە هەولێر', 'mint'],
    closed: ['داخراو', 'red'],
  };
  const statusPill = (s) => { const [label, cls] = STATUS[s] || [s, '']; return '<span class="pill ' + cls + '">' + esc(label) + '</span>'; };
  const PAY = { unpaid: ['نەدراوە', 'red'], partial: ['بەشێکی دراوە', 'warn'], paid: ['دراوە', 'mint'] };
  const payPill = (s) => { const [label, cls] = PAY[s] || PAY.unpaid; return '<span class="pill ' + cls + '">' + label + '</span>'; };

  const KU_ERRORS = [
    [/no longer receiving/i, 'ئەم بارە ئیتر کاڵا وەرناگرێت. بارێکی نوێ بکەرەوە.'],
    [/load is closed/i, 'ئەم بارە داخراوە. سەرەتا بیکەرەوە.'],
    [/Customer (GC-[A-Z0-9-]+) was not found/i, (m) => 'کڕیاری ' + m[1] + ' نەدۆزرایەوە.'],
    [/GC customer code is not valid/i, 'کۆدی GC دروست نییە.'],
    [/Photo upload failed/i, 'ناردنی وێنە سەرنەکەوت؛ هیچ تۆمار نەکرا. دووبارە هەوڵ بدە.'],
    [/Unsupported photo type/i, 'تەنها وێنەی JPEG، PNG، WebP یان HEIC.'],
    [/12 MB/i, 'هەر وێنەیەک دەبێت لە 12MB کەمتر بێت.'],
    [/At most \d+ photos/i, 'لە یەک جاردا زۆرترین ' + MAX_PHOTOS + ' وێنە.'],
    [/boxes or pieces/i, 'ژمارەی کارتۆن یان دانە بنووسە.'],
    [/arrive in Erbil before delivery/i, 'کاڵا دەبێت سەرەتا بگاتە هەولێر.'],
    [/weight or add photos/i, 'کێش بنووسە یان وێنە زیاد بکە.'],
    [/Already exists/i, 'ئەم ژمارەی بارە پێشتر هەیە.'],
    [/Permission required|Forbidden|Only /i, 'ئەم کردارە بۆ ڕۆڵەکەت ڕێگەپێدراو نییە.'],
    [/Unauthorized/i, 'چوونەژوورەوە بەسەرچووە. پەڕەکە نوێ بکەرەوە.'],
    [/changed meanwhile/i, 'بارەکە لەم ماوەیەدا گۆڕاوە. نوێی بکەرەوە.'],
  ];
  const kuError = (msg) => {
    const m = String(msg || '');
    for (const [re, out] of KU_ERRORS) { const hit = m.match(re); if (hit) return typeof out === 'function' ? out(hit) : out; }
    return m || 'هەڵەیەک ڕوویدا';
  };

  function toast(message, kind = '') {
    const el = document.createElement('div');
    el.className = 'toast gl-toast ' + kind;
    el.setAttribute('role', kind === 'bad' ? 'alert' : 'status');
    el.textContent = message;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 4200);
  }

  async function api(path, { method = 'GET', json, form, timeout = 25000 } = {}) {
    const session = (await window.gcSupabase?.auth.getSession())?.data?.session;
    if (!session?.access_token) throw new Error('Unauthorized');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    try {
      const headers = { Authorization: 'Bearer ' + session.access_token, apikey: SUPABASE_KEY };
      if (json) headers['Content-Type'] = 'application/json';
      const res = await fetch(ENDPOINT + path, { method, headers, body: json ? JSON.stringify(json) : form, signal: ctrl.signal });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || ('HTTP ' + res.status));
      return body;
    } catch (e) {
      if (e?.name === 'AbortError') throw new Error('سێرڤەر وەڵامی نەدایەوە. پەیوەندی ئینتەرنێت بپشکنە.');
      throw e;
    } finally { clearTimeout(timer); }
  }
  const post = (action, data) => api('', { method: 'POST', json: { action, data } });

  // Phone photos are large; send them at 1800px so a receipt uploads quickly.
  async function shrink(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 900 * 1024 || typeof createImageBitmap !== 'function') return file;
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const scale = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
      canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
      bmp.close?.();
      const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.82));
      if (!blob || blob.size >= file.size) return file;
      return new File([blob], String(file.name || 'photo').replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
    } catch { return file; }
  }

  const waLink = (phone, text) => {
    const digits = String(phone || '').replace(/[^\d]/g, '');
    return 'https://wa.me/' + (digits.length >= 8 ? digits : '') + '?text=' + encodeURIComponent(text || '');
  };
  async function shareFiles(files, text) {
    try {
      if (files.length && navigator.canShare?.({ files })) { await navigator.share({ files, text }); return true; }
      if (navigator.share && !files.length) { await navigator.share({ text }); return true; }
    } catch (e) { if (e?.name === 'AbortError') return true; }
    return false;
  }
  async function shareRemote(urls, text, phone) {
    let files = [];
    if (navigator.canShare && urls.length) {
      try {
        files = await Promise.all(urls.slice(0, 8).map(async (u, i) => {
          const r = await fetch(u); const b = await r.blob();
          return new File([b], 'globall-' + (i + 1) + '.' + (b.type.split('/')[1] || 'jpg'), { type: b.type || 'image/jpeg' });
        }));
      } catch { files = []; }
    }
    if (await shareFiles(files, text)) return;
    window.open(waLink(phone, text), '_blank', 'noopener');
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); toast('کۆپی کرا'); } catch { toast('کۆپی نەکرا', 'bad'); }
  }

  // ---------- modal ----------
  function modal(title, bodyHtml, { wide = false } = {}) {
    closeModal();
    const back = document.createElement('div');
    back.className = 'modal-backdrop gl-backdrop';
    back.id = 'glModal';
    back.innerHTML = '<div class="modal gl-modal' + (wide ? ' wide' : '') + '" role="dialog" aria-modal="true" aria-labelledby="glModalTitle">'
      + '<div class="modal-head"><div><div class="eyebrow">باری وشکانی</div><h2 id="glModalTitle">' + title + '</h2></div>'
      + '<button class="btn ghost" data-close aria-label="داخستن">✕</button></div><div class="gl-modal-body">' + bodyHtml + '</div></div>';
    document.body.appendChild(back);
    back.addEventListener('click', (e) => { if (e.target === back || e.target.closest('[data-close]')) closeModal(); });
    back.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });
    setTimeout(() => back.querySelector('input:not([type=hidden]):not([type=file]),select,textarea,button:not([data-close])')?.focus(), 30);
    return back;
  }
  function closeModal() {
    const m = document.getElementById('glModal');
    if (!m) return;
    m.querySelectorAll('img[data-blob]').forEach((img) => URL.revokeObjectURL(img.src));
    m.remove();
  }

  const view = () => document.getElementById('view');

  // ---------- loads list ----------
  async function renderList() {
    S.loadId = null; S.load = null;
    const [list, rates] = await Promise.all([api('?view=loads'), api('?view=rates')]);
    S.can = list.can || {}; S.loads = list.loads || []; S.types = (rates.types || []).map((t) => t.item_type);
    const open = S.loads.filter((l) => l.status === 'receiving');
    const money = S.can.money;
    const rows = S.loads.map((l) => '<tr data-load="' + esc(l.id) + '" tabindex="0">'
      + '<td><b class="gl-code">' + ltr(l.load_code) + '</b></td><td>' + statusPill(l.status) + '</td>'
      + '<td>' + day(l.opened_at) + '</td><td>' + day(l.arrived_at) + '</td>'
      + '<td>' + num(l.customers, 0) + '</td><td>' + num(l.lines, 0) + '</td><td>' + num(l.boxes, 0) + '</td>'
      + '<td>' + kg(l.weight_kg) + '</td>'
      + (money ? '<td>' + U(usd(l.amount_usd)) + '</td><td>' + num(l.paid_lines, 0) + '/' + num(l.lines, 0) + '</td>' : '')
      + '<td>' + num(l.arrived_lines, 0) + '/' + num(l.lines, 0) + ' · ' + num(l.delivered_lines, 0) + '</td></tr>').join('');
    view().innerHTML = '<div class="gl">'
      + '<div class="section-head"><div><div class="eyebrow">LOADS · DUBAI → ERBIL</div><h1>باری وشکانی</h1>'
      + '<p>هەر کڕیارێک بە کۆدی GC: وەرگرتن و وێنە لە دوبەی، وێنە و کێش لە هەولێر، نرخ و گەیاندن. کڕیار هەموو هەنگاوێک لە پۆرتاڵەکەی دەبینێت.</p></div>'
      + '<div class="actions">' + (S.can.manage ? '<button class="btn primary" data-new-load>+ باری نوێ</button>' : '')
      + (money ? '<button class="btn" data-rates>نرخی کیلۆ</button>' : '') + '<button class="btn" data-reload>↻</button></div></div>'
      + (open.length && S.can.dubai ? '<div class="gl-open">' + open.map((l) => '<button class="gl-open-btn" data-receive="' + esc(l.id) + '"><span>وەرگرتنی کاڵا لە دوبەی</span><b>بار ' + ltr(l.load_code) + '</b><small>' + num(l.customers, 0) + ' کڕیار · ' + num(l.boxes, 0) + ' کارتۆن</small></button>').join('') + '</div>' : '')
      + (S.loads.length ? '<div class="table-wrap"><table class="table gl-table"><thead><tr><th>بار</th><th>دۆخ</th><th>کرایەوە</th><th>گەیشت</th><th>کڕیار</th><th>ڕیز</th><th>کارتۆن</th><th>کێش</th>'
        + (money ? '<th>کۆی $</th><th>پارەدراو</th>' : '') + '<th>گەیشتوو · گەیەندراو</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
        : '<div class="empty"><strong>هێشتا هیچ بارێک نییە</strong><div style="margin-top:6px">' + (S.can.manage ? 'بە «باری نوێ» یەکەم بار بکەرەوە، پاشان کاڵای کڕیاران وەربگرە.' : 'کاتێک کارمەندی دوبەی بارێک دەکاتەوە لێرە دەردەکەوێت.') + '</div></div>')
      + '</div>';
    const root = view();
    root.querySelector('[data-reload]')?.addEventListener('click', () => renderList().catch(fail));
    root.querySelector('[data-new-load]')?.addEventListener('click', newLoad);
    root.querySelector('[data-rates]')?.addEventListener('click', ratesModal);
    root.querySelectorAll('[data-receive]').forEach((b) => b.addEventListener('click', () => receiveModal(S.loads.find((l) => l.id === b.dataset.receive))));
    root.querySelectorAll('tr[data-load]').forEach((tr) => {
      const go = () => openLoad(tr.dataset.load).catch(fail);
      tr.addEventListener('click', go);
      tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    });
  }

  function newLoad() {
    const next = S.loads.reduce((m, l) => Math.max(m, ...(String(l.load_code).match(/\d+/g) || ['0']).map(Number)), 0) + 1;
    const m = modal('کردنەوەی باری نوێ', '<div class="form-grid">'
      + '<div class="form-field"><label for="glNewCode">ژمارەی بار</label><input id="glNewCode" class="field" dir="ltr" value="' + next + '" maxlength="40"></div>'
      + '<div class="form-field"><label for="glNewNotes">تێبینی</label><input id="glNewNotes" class="field" maxlength="300"></div></div>'
      + '<p class="muted gl-hint">نرخی Dargul لە لیستی نرخەکانەوە بۆ ئەم بارە دادەنرێت و دواتر دەگۆڕدرێت.</p>'
      + '<div class="modal-foot"><button class="btn primary" data-save>کردنەوە</button><button class="btn" data-close>پاشگەزبوونەوە</button></div>');
    m.querySelector('[data-save]').addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      try {
        const r = await post('create_load', { load_code: m.querySelector('#glNewCode').value.trim(), notes: m.querySelector('#glNewNotes').value.trim() });
        closeModal(); toast('باری ' + r.load.load_code + ' کرایەوە');
        await openLoad(r.load.id);
      } catch (err) { e.currentTarget.disabled = false; toast(kuError(err.message), 'bad'); }
    });
  }

  // ---------- one load ----------
  async function openLoad(id) {
    const r = await api('?view=load&id=' + encodeURIComponent(id));
    S.can = r.can || S.can; S.load = r.load; S.items = r.items || []; S.summary = r.summary; S.loadId = id; S.selected.clear();
    if (!S.types.length) { try { S.types = ((await api('?view=rates')).types || []).map((t) => t.item_type); } catch { /* optional */ } }
    if (S.filter === 'all' && !S.q) S.filter = defaultFilter();
    drawLoad();
  }
  function defaultFilter() {
    const st = S.load?.status;
    if (S.can.erbil && !S.can.dubai && (st === 'shipped' || st === 'arrived')) return 'waiting';
    if (S.can.deliver && !S.can.erbil && st === 'arrived') return 'ready';
    return 'all';
  }
  const FILTERS = [['all', 'هەموو'], ['waiting', 'نەگەیشتوو'], ['ready', 'ئامادەی گەیاندن'], ['delivered', 'گەیەندراو']];
  function filtered() {
    const q = S.q.toLowerCase();
    return S.items.filter((i) => {
      if (q && !(String(i.gc_code || '').toLowerCase().includes(q) || String(i.customer_label || '').toLowerCase().includes(q) || String(i.item_type).toLowerCase().includes(q))) return false;
      if (S.filter === 'waiting') return !i.erbil_arrived_at;
      if (S.filter === 'ready') return i.erbil_arrived_at && !i.delivered_at;
      if (S.filter === 'delivered') return Boolean(i.delivered_at);
      if (S.filter === 'unpaid') return i.payment_status !== 'paid';
      return true;
    });
  }

  function drawLoad() {
    const L = S.load, can = S.can, money = can.money, t = S.summary?.total || {};
    const st = L.status;
    const acts = [];
    if (st === 'receiving' && can.dubai) acts.push('<button class="btn primary" data-receive>+ وەرگرتنی کاڵا</button>');
    if (st === 'receiving' && can.manage) acts.push('<button class="btn" data-status="shipped">ناردن بۆ هەولێر</button>');
    if (st === 'shipped' && can.manage) acts.push('<button class="btn ghost" data-status="receiving">گەڕانەوە بۆ وەرگرتن</button>');
    if (st === 'shipped' && (can.erbil || can.manage)) acts.push('<button class="btn" data-status="arrived">گەیشتە هەولێر</button>');
    if (st === 'arrived' && can.rates) acts.push('<button class="btn" data-status="closed">داخستنی بار</button>');
    if (st === 'closed' && can.rates) acts.push('<button class="btn ghost" data-status="arrived">کردنەوەی دووبارە</button>');
    if (can.rates && st !== 'closed') acts.push('<button class="btn" data-settings>نرخی Dargul و دۆلار</button>');
    if (can.rates && st !== 'closed' && (t.unpriced || 0) > 0) acts.push('<button class="btn" data-apply>دانانی نرخ بۆ ' + num(t.unpriced, 0) + ' ڕیز</button>');
    acts.push('<button class="btn" data-export>Excel ⬇</button>');
    const kpis = [
      ['کڕیار', num(t.customers, 0)], ['ڕیز', num(t.lines, 0)], ['کارتۆن', num(t.boxes, 0)], ['دانە', num(t.pieces, 0)],
      ['کێش', num(t.weight_kg) + ' kg', t.unweighed ? num(t.unweighed, 0) + ' ڕیز بێ کێش' : 'هەموو کێشراون'],
    ];
    if (money) kpis.push(['کۆی پارە', usd(t.amount_usd), iqd(t.amount_iqd)], ['Dargul', usd(t.carrier_cost_usd), t.missing_carrier_rates ? 'نرخی Dargul کەمە' : 'تێچووی گواستنەوە'], ['قازانج', usd(t.profit_usd), iqd(t.profit_iqd)]);
    const types = (S.summary?.types || []).map((x) => '<tr><td><b>' + esc(x.item_type) + '</b></td><td>' + num(x.lines, 0) + '</td><td>' + num(x.boxes, 0) + '</td><td>' + kg(x.weight_kg) + (x.unweighed ? ' <span class="pill warn">' + x.unweighed + ' بێ کێش</span>' : '') + '</td>'
      + (money ? '<td>' + U(usd(x.amount_usd)) + '</td><td>' + (x.carrier_usd_per_kg == null ? '<span class="pill red">نییە</span>' : U(num(x.carrier_usd_per_kg) + '$')) + '</td><td>' + U(usd(x.carrier_cost_usd)) + '</td><td><b>' + U(usd(x.profit_usd)) + '</b></td>' : '') + '</tr>').join('');
    view().innerHTML = '<div class="gl">'
      + '<div class="section-head"><div><button class="btn ghost gl-back" data-back>→ هەموو بارەکان</button>'
      + '<h1>بار ' + ltr(L.load_code) + ' ' + statusPill(st) + '</h1>'
      + '<p>کرایەوە ' + day(L.opened_at) + (L.shipped_at ? ' · نێردرا ' + day(L.shipped_at) : '') + (L.arrived_at ? ' · گەیشت ' + day(L.arrived_at) : '') + (L.closed_at ? ' · داخرا ' + day(L.closed_at) : '')
      + ' · ' + esc(L.carrier_name || 'DARGUL') + (money ? ' · ' + U('1$ = ' + num(L.fx_iqd_per_usd, 0) + ' IQD') : '') + (L.notes ? ' · ' + esc(L.notes) : '') + '</p></div>'
      + '<div class="actions">' + acts.join('') + '</div></div>'
      + '<div class="grid-kpi gl-kpi">' + kpis.map(([k, v, s]) => '<div class="kpi"><span>' + k + '</span><strong dir="ltr">' + esc(v) + '</strong>' + (s ? '<small dir="auto">' + esc(s) + '</small>' : '') + '</div>').join('') + '</div>'
      + (types ? '<div class="card gl-types"><div class="card-head"><h3>کورتەی جۆرەکان</h3><span class="muted">کیلۆ × نرخی جۆر' + (money ? ' · لە بەرامبەر نرخی Dargul' : '') + '</span></div><div class="table-wrap"><table class="table gl-table compact"><thead><tr><th>جۆر</th><th>ڕیز</th><th>کارتۆن</th><th>کێش</th>' + (money ? '<th>پارەی کڕیاران</th><th>Dargul/kg</th><th>تێچوو</th><th>قازانج</th>' : '') + '</tr></thead><tbody>' + types + '</tbody></table></div></div>' : '')
      + '<div class="toolbar gl-toolbar"><input class="field" type="search" data-q placeholder="گەڕان: GC، ناو، جۆر" value="' + esc(S.q) + '" aria-label="گەڕان">'
      + '<div class="gl-filters" role="group" aria-label="فلتەر">' + FILTERS.concat(money ? [['unpaid', 'پارە نەدراو']] : []).map(([k, label]) => '<button class="btn ' + (S.filter === k ? 'primary' : '') + '" data-filter="' + k + '">' + label + '</button>').join('') + '</div></div>'
      + '<div data-lines></div></div>';
    drawLines();
    const root = view();
    root.querySelector('[data-back]').addEventListener('click', () => { S.q = ''; S.filter = 'all'; renderList().catch(fail); });
    root.querySelector('[data-receive]')?.addEventListener('click', () => receiveModal(S.load));
    root.querySelector('[data-settings]')?.addEventListener('click', loadSettings);
    root.querySelector('[data-export]').addEventListener('click', exportLoad);
    root.querySelector('[data-apply]')?.addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      try { const r = await post('apply_rates', { id: S.load.id }); toast(r.updated + ' ڕیز نرخیان بۆ دانرا'); await openLoad(S.load.id); } catch (err) { e.currentTarget.disabled = false; toast(kuError(err.message), 'bad'); }
    });
    root.querySelectorAll('[data-status]').forEach((b) => b.addEventListener('click', () => setStatus(b.dataset.status, b)));
    const q = root.querySelector('[data-q]');
    q.addEventListener('input', () => { S.q = q.value.trim(); drawLines(); });
    root.querySelectorAll('[data-filter]').forEach((b) => b.addEventListener('click', () => { S.filter = b.dataset.filter; root.querySelectorAll('[data-filter]').forEach((x) => x.classList.toggle('primary', x === b)); drawLines(); }));
  }

  function drawLines() {
    const host = view().querySelector('[data-lines]');
    if (!host) return;
    const rows = filtered(), can = S.can, money = can.money;
    const fx = Number(S.load?.fx_iqd_per_usd || 1680);
    const selectable = can.deliver && (S.load.status === 'arrived' || S.load.status === 'closed');
    if (!rows.length) { host.innerHTML = '<div class="empty">' + (S.items.length ? 'هیچ ڕیزێک بەم فلتەرە نییە.' : 'هێشتا هیچ کاڵایەک لەم بارەدا وەرنەگیراوە.') + '</div>'; return; }
    host.innerHTML = (selectable ? '<div class="gl-bulk" data-bulk hidden><span data-count></span><input class="field small" data-driver placeholder="ناوی شۆفێر (وەک REBIN KIA)" maxlength="80"><button class="btn primary" data-deliver>گەیەندرا ✓</button></div>' : '')
      + '<div class="table-wrap"><table class="table gl-table gl-lines"><thead><tr>' + (selectable ? '<th><span class="sr-only">هەڵبژاردن</span></th>' : '') + '<th>کڕیار</th><th>جۆر</th><th>کارتۆن</th><th>دانە</th><th>دوبەی</th><th>کێش</th>'
      + (money ? '<th>$/kg</th><th>$</th><th>IQD</th><th>پارە</th>' : '') + '<th>هەولێر</th><th>گەیاندن</th><th></th></tr></thead><tbody>'
      + rows.map((i) => '<tr data-item="' + esc(i.id) + '">'
        + (selectable ? '<td>' + (i.erbil_arrived_at && !i.delivered_at ? '<input type="checkbox" data-pick="' + esc(i.id) + '" aria-label="هەڵبژاردنی ' + esc(i.gc_code || i.customer_label) + '"' + (S.selected.has(i.id) ? ' checked' : '') + '>' : '') + '</td>' : '')
        + '<td><b>' + (i.gc_code ? ltr(i.gc_code) : '') + '</b><span class="gl-name">' + esc(i.customer_label) + '</span></td>'
        + '<td>' + esc(i.item_type) + '</td><td>' + num(i.boxes, 0) + '</td><td>' + num(i.pieces, 0) + '</td>'
        + '<td><span class="gl-dates">' + (i.dubai_received_dates || []).map(day).join('، ') + '</span>' + (i.dubai_photo_count ? ' <span class="pill">📷 ' + i.dubai_photo_count + '</span>' : '') + '</td>'
        + '<td>' + (i.weight_kg == null ? '<span class="pill warn">بێ کێش</span>' : '<b dir="ltr">' + num(i.weight_kg) + ' kg</b>') + '</td>'
        + (money ? '<td>' + (i.rate_usd_per_kg == null ? '<span class="pill red">بێ نرخ</span>' : U(num(i.rate_usd_per_kg))) + '</td><td><b>' + U(usd(i.amount_usd)) + '</b></td><td>' + U(iqd(Number(i.amount_usd || 0) * fx)) + '</td><td>' + payPill(i.payment_status) + '</td>' : '')
        + '<td>' + (i.erbil_arrived_at ? '<span class="pill mint">✓ ' + day(i.erbil_arrived_at) + '</span>' + (i.erbil_photo_count ? ' <span class="pill">📷 ' + i.erbil_photo_count + '</span>' : '') : '<span class="muted">—</span>') + '</td>'
        + '<td>' + (i.delivered_at ? '<span class="pill mint">' + day(i.delivered_at) + '</span>' : '') + (i.delivery_driver ? '<span class="gl-name">' + esc(i.delivery_driver) + '</span>' : '') + '</td>'
        + '<td><button class="btn small-btn" data-open="' + esc(i.id) + '">' + (can.erbil && !i.erbil_arrived_at && S.load.status !== 'receiving' && S.load.status !== 'closed' ? 'کێش و وێنە' : 'بینین') + '</button></td></tr>').join('')
      + '</tbody></table></div>';
    host.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); itemModal(b.dataset.open).catch(fail); }));
    host.querySelectorAll('tr[data-item]').forEach((tr) => tr.addEventListener('click', (e) => { if (e.target.closest('input,button')) return; itemModal(tr.dataset.item).catch(fail); }));
    const bulk = host.querySelector('[data-bulk]');
    const sync = () => { if (!bulk) return; bulk.hidden = !S.selected.size; bulk.querySelector('[data-count]').textContent = S.selected.size + ' ڕیز هەڵبژێردرا'; };
    host.querySelectorAll('[data-pick]').forEach((c) => c.addEventListener('change', () => { c.checked ? S.selected.add(c.dataset.pick) : S.selected.delete(c.dataset.pick); sync(); }));
    sync();
    bulk?.querySelector('[data-deliver]').addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      try {
        const r = await post('mark_delivered', { item_ids: [...S.selected], delivery_driver: bulk.querySelector('[data-driver]').value.trim() });
        toast(r.delivered + ' ڕیز وەک گەیەندراو تۆمارکرا'); await openLoad(S.load.id);
      } catch (err) { e.currentTarget.disabled = false; toast(kuError(err.message), 'bad'); }
    });
  }

  async function setStatus(status, btn) {
    const ask = { shipped: 'بارەکە بنێردرێت بۆ هەولێر؟ دوای ئەمە کاڵای نوێ وەرناگیرێت.', closed: 'بارەکە دابخرێت؟ دوای داخستن کێش و نرخ ناگۆڕدرێن.', receiving: 'بارەکە بگەڕێتەوە بۆ وەرگرتن؟', arrived: 'بارەکە وەک گەیشتوو بە هەولێر تۆمار بکرێت؟' }[status];
    if (ask && !confirm(ask)) return;
    btn.disabled = true;
    try { await post('set_load_status', { id: S.load.id, status }); toast('دۆخی بار گۆڕدرا'); await openLoad(S.load.id); } catch (err) { btn.disabled = false; toast(kuError(err.message), 'bad'); }
  }

  // ---------- Dubai receipt ----------
  function photoPicker(id) {
    return '<div class="gl-photos"><label class="btn gl-camera" for="' + id + '">📷 وێنە گرتن / هەڵبژاردن</label>'
      + '<input id="' + id + '" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" capture="environment" multiple hidden>'
      + '<div class="photo-grid gl-thumbs" data-thumbs></div><small class="muted" data-photo-note>زۆرترین ' + MAX_PHOTOS + ' وێنە.</small></div>';
  }
  function bindPhotos(root, id) {
    const files = [];
    const input = root.querySelector('#' + id), thumbs = root.querySelector('[data-thumbs]'), note = root.querySelector('[data-photo-note]');
    const draw = () => {
      thumbs.querySelectorAll('img[data-blob]').forEach((img) => URL.revokeObjectURL(img.src));
      thumbs.innerHTML = files.map((f, i) => '<div class="photo gl-thumb"><img data-blob alt="وێنەی ' + (i + 1) + '" src="' + URL.createObjectURL(f) + '"><button type="button" class="gl-x" data-rm="' + i + '" aria-label="لابردنی وێنەی ' + (i + 1) + '">✕</button></div>').join('');
      thumbs.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => { files.splice(Number(b.dataset.rm), 1); draw(); }));
      note.textContent = files.length ? files.length + ' / ' + MAX_PHOTOS + ' وێنە' : 'زۆرترین ' + MAX_PHOTOS + ' وێنە.';
    };
    input.addEventListener('change', async () => {
      const picked = [...input.files];
      input.value = '';
      for (const f of picked) {
        if (files.length >= MAX_PHOTOS) { toast('زۆرترین ' + MAX_PHOTOS + ' وێنە', 'bad'); break; }
        files.push(await shrink(f));
      }
      draw();
    });
    return { files, reset: () => { files.splice(0); draw(); } };
  }

  function receiveModal(load) {
    if (!load) return;
    const typeOptions = S.types.map((t) => '<option value="' + esc(t) + '">').join('');
    const m = modal('وەرگرتنی کاڵا · بار ' + ltr(load.load_code),
      '<form class="gl-form" data-form novalidate>'
      + '<div class="gl-who"><div class="form-field"><label for="glGc">کۆدی کڕیار (GC)</label><input id="glGc" class="field gl-big" dir="ltr" inputmode="text" autocomplete="off" placeholder="GC-1234" maxlength="34"></div>'
      + '<div class="gl-customer" data-customer aria-live="polite"><span class="muted">کۆد بنووسە، ناوی کڕیار دەردەکەوێت.</span></div>'
      + '<label class="gl-check"><input type="checkbox" data-nocode> کڕیاری بێ کۆد (کۆمپانیا یان ناوی دیکە)</label>'
      + '<div class="form-field" data-label-wrap hidden><label for="glLabel">ناوی کڕیار</label><input id="glLabel" class="field" maxlength="120"></div></div>'
      + '<div class="form-grid gl-grid4">'
      + '<div class="form-field"><label for="glType">جۆری کاڵا</label><input id="glType" class="field" list="glTypes" dir="ltr" value="' + esc(S.types[0] || 'SHEIN') + '" maxlength="40"><datalist id="glTypes">' + typeOptions + '</datalist></div>'
      + '<div class="form-field"><label for="glBoxes">کارتۆن</label><input id="glBoxes" class="field gl-big" type="number" inputmode="numeric" min="0" max="9999" value="1"></div>'
      + '<div class="form-field"><label for="glPieces">دانە</label><input id="glPieces" class="field gl-big" type="number" inputmode="numeric" min="0" max="99999" value="0"></div>'
      + '<div class="form-field"><label for="glDate">بەرواری وەرگرتن</label><input id="glDate" class="field" type="date" value="' + today() + '"></div>'
      + '<div class="form-field"><label for="glDkg">کێش لە دوبەی (ئارەزوومەندانە)</label><input id="glDkg" class="field" inputmode="decimal" dir="ltr" placeholder="kg"></div>'
      + '</div>' + photoPicker('glPhotoIn')
      + '<div class="modal-foot"><button class="btn primary gl-submit" type="submit">تۆمارکردن</button><button class="btn" type="button" data-close>داخستن</button></div>'
      + '</form><div data-result hidden></div>', { wide: true });
    const form = m.querySelector('[data-form]'), result = m.querySelector('[data-result]');
    const photos = bindPhotos(m, 'glPhotoIn');
    const gc = m.querySelector('#glGc'), who = m.querySelector('[data-customer]');
    let customer = null, lookupSeq = 0;
    const lookup = async () => {
      const code = gc.value.trim();
      customer = null;
      if (!code) { who.innerHTML = '<span class="muted">کۆد بنووسە، ناوی کڕیار دەردەکەوێت.</span>'; return; }
      const seq = ++lookupSeq;
      who.innerHTML = '<span class="muted">گەڕان…</span>';
      try {
        const r = await api('?view=customer&code=' + encodeURIComponent(code));
        if (seq !== lookupSeq) return;
        customer = r.customer;
        who.innerHTML = customer
          ? '<b>' + esc(customer.name || '') + '</b> ' + ltr(customer.gc_code) + (customer.whatsapp_group_name ? '<span class="muted"> · گروپ: ' + esc(customer.whatsapp_group_name) + '</span>' : '')
            + (customer.has_account ? ' <span class="pill mint">ئاگادارکردنەوە دەچێت بۆ پۆرتاڵ</span>' : ' <span class="pill warn">هەژماری پۆرتاڵی نییە</span>')
          : '<span class="pill red">ئەم کۆدە نەدۆزرایەوە</span>';
      } catch (err) { if (seq === lookupSeq) who.innerHTML = '<span class="pill red">' + esc(kuError(err.message)) + '</span>'; }
    };
    let timer;
    gc.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(lookup, 450); });
    const nocode = m.querySelector('[data-nocode]'), labelWrap = m.querySelector('[data-label-wrap]');
    nocode.addEventListener('change', () => { labelWrap.hidden = !nocode.checked; gc.disabled = nocode.checked; who.hidden = nocode.checked; (nocode.checked ? m.querySelector('#glLabel') : gc).focus(); });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = form.querySelector('.gl-submit');
      const fd = new FormData();
      fd.append('action', 'dubai_receive');
      fd.append('load_id', load.id);
      if (nocode.checked) fd.append('customer_label', m.querySelector('#glLabel').value.trim());
      else fd.append('gc_code', gc.value.trim());
      fd.append('item_type', m.querySelector('#glType').value.trim());
      fd.append('boxes', m.querySelector('#glBoxes').value || '0');
      fd.append('pieces', m.querySelector('#glPieces').value || '0');
      fd.append('received_on', m.querySelector('#glDate').value);
      const dkg = m.querySelector('#glDkg').value.trim(); if (dkg) fd.append('dubai_weight_kg', dkg);
      const sent = [...photos.files];
      sent.forEach((f) => fd.append('photos', f, f.name));
      btn.disabled = true; btn.textContent = sent.length ? 'ناردنی ' + sent.length + ' وێنە…' : 'تۆمارکردن…';
      try {
        const r = await api('', { method: 'POST', form: fd, timeout: 120000 });
        showReceipt(r, sent);
        form.hidden = true;
        if (S.loadId === load.id) openLoad(load.id).catch(() => {});
      } catch (err) { toast(kuError(err.message), 'bad'); }
      finally { btn.disabled = false; btn.textContent = 'تۆمارکردن'; }
    });

    function showReceipt(r, sent) {
      const c = r.customer;
      result.hidden = false;
      result.innerHTML = '<div class="gl-done"><div class="gl-done-head">✅ تۆمارکرا · ' + (c ? ltr(c.gc_code) + ' ' + esc(c.name || '') : esc(r.item?.customer_label || '')) + '</div>'
        + '<div class="muted">' + esc(r.item?.item_type) + ' · کۆی ئەم کڕیارە لەم بارەدا: ' + num(r.item?.boxes, 0) + ' کارتۆن · ' + num(r.item?.pieces, 0) + ' دانە'
        + (r.notification?.queued ? ' · کڕیار لە پۆرتاڵ ئاگادار کرایەوە' : '') + '</div>'
        + '<div class="gl-wa">' + waHtml(r.whatsapp_text) + '</div>'
        + (c?.whatsapp_group_name ? '<div class="muted">گروپی واتسەپ: <b>' + esc(c.whatsapp_group_name) + '</b></div>' : '')
        + '<div class="modal-foot"><button class="btn primary" data-share>ناردن بۆ واتسەپ' + (sent.length ? ' (لەگەڵ ' + sent.length + ' وێنە)' : '') + '</button>'
        + '<button class="btn" data-copy>کۆپی نووسین</button><button class="btn" data-next>+ کاڵای دیکە</button><button class="btn" data-close>داخستن</button></div></div>';
      result.querySelector('[data-share]').addEventListener('click', async () => {
        if (!(await shareFiles(sent, r.whatsapp_text))) window.open(waLink(c?.whatsapp_phone, r.whatsapp_text), '_blank', 'noopener');
      });
      result.querySelector('[data-copy]').addEventListener('click', () => copy(r.whatsapp_text));
      result.querySelector('[data-next]').addEventListener('click', () => {
        result.hidden = true; form.hidden = false; photos.reset();
        gc.value = ''; customer = null; who.innerHTML = '<span class="muted">کۆد بنووسە، ناوی کڕیار دەردەکەوێت.</span>';
        m.querySelector('#glBoxes').value = '1'; m.querySelector('#glPieces').value = '0'; m.querySelector('#glDkg').value = '';
        (nocode.checked ? m.querySelector('#glLabel') : gc).focus();
      });
    }
  }

  // ---------- one line ----------
  async function itemModal(id) {
    const r = await api('?view=item&id=' + encodeURIComponent(id));
    const i = r.item, can = r.can || S.can, L = r.load, c = r.customer;
    const open = L.status !== 'closed';
    const canErbil = can.erbil && open && L.status !== 'receiving';
    const gallery = (urls, label) => urls.length
      ? '<div class="photo-grid gl-gallery">' + urls.map((u, n) => '<a class="photo" href="' + esc(u) + '" target="_blank" rel="noopener"><img loading="lazy" alt="' + label + ' ' + (n + 1) + '" src="' + esc(u) + '"></a>').join('') + '</div>'
      : '<div class="empty gl-small-empty">هیچ وێنەیەک نییە</div>';
    const fx = Number(L.fx_iqd_per_usd || 1680);
    const editRows = [];
    if ((can.dubai && L.status === 'receiving') || (can.rates && open)) {
      editRows.push(['boxes', 'کارتۆن', i.boxes, 'numeric'], ['pieces', 'دانە', i.pieces, 'numeric'], ['item_type', 'جۆر', i.item_type, 'text']);
      if (!i.directory_customer_id) editRows.push(['customer_label', 'ناوی کڕیار', i.customer_label, 'text']);
    }
    if ((can.erbil || can.rates) && open && !canErbil) editRows.push(['weight_kg', 'کێش (kg)', i.weight_kg ?? '', 'decimal']);
    if (can.rates && open) editRows.push(['rate_usd_per_kg', 'نرخی کیلۆ ($)', i.rate_usd_per_kg ?? '', 'decimal']);
    if (can.deliver || can.rates) editRows.push(['delivery_driver', 'شۆفێر', i.delivery_driver ?? '', 'text']);
    editRows.push(['notes', 'تێبینی', i.notes ?? '', 'text']);
    const m = modal((i.gc_code ? ltr(i.gc_code) + ' · ' : '') + esc(i.customer_label),
      '<div class="gl-item-head"><span class="pill">' + esc(i.item_type) + '</span> <span>بار ' + ltr(L.load_code) + '</span> ' + statusPill(L.status)
      + (c?.whatsapp_group_name ? ' <span class="muted">· گروپ: ' + esc(c.whatsapp_group_name) + '</span>' : '')
      + (c ? (c.has_account ? ' <span class="pill mint">پۆرتاڵ</span>' : ' <span class="pill warn">بێ پۆرتاڵ</span>') : '') + '</div>'
      + '<div class="grid-kpi gl-kpi small">'
      + '<div class="kpi"><span>کارتۆن · دانە</span><strong dir="ltr">' + num(i.boxes, 0) + ' · ' + num(i.pieces, 0) + '</strong></div>'
      + '<div class="kpi"><span>کێش</span><strong dir="ltr">' + (i.weight_kg == null ? '—' : num(i.weight_kg) + ' kg') + '</strong>' + (i.dubai_weight_kg != null ? '<small>دوبەی: ' + kg(i.dubai_weight_kg) + '</small>' : '') + '</div>'
      + (can.money ? '<div class="kpi"><span>پارە</span><strong dir="ltr">' + usd(i.amount_usd) + '</strong><small>' + U(iqd(Number(i.amount_usd || 0) * fx)) + ' · ' + (i.rate_usd_per_kg == null ? 'بێ نرخ' : U(num(i.rate_usd_per_kg) + '$/kg')) + '</small></div>'
        + '<div class="kpi"><span>پارەدان</span><strong class="gl-paytext ' + esc(i.payment_status || 'unpaid') + '">' + (PAY[i.payment_status] || PAY.unpaid)[0] + '</strong></div>' : '')
      + '<div class="kpi"><span>گەیاندن</span><strong>' + (i.delivered_at ? day(i.delivered_at) : '—') + '</strong>' + (i.delivery_driver ? '<small>' + esc(i.delivery_driver) + '</small>' : '') + '</div></div>'
      + '<div class="two-col gl-two"><div class="card"><div class="card-head"><h3>وێنەکانی دوبەی</h3><span class="muted">' + (i.dubai_received_dates || []).map(day).join('، ') + '</span></div>' + gallery(r.dubai_photos || [], 'وێنەی دوبەی') + '</div>'
      + '<div class="card"><div class="card-head"><h3>وێنەکانی هەولێر</h3><span class="muted">' + (i.erbil_arrived_at ? day(i.erbil_arrived_at) : 'هێشتا نەگەیشتووە') + '</span></div>' + gallery(r.erbil_photos || [], 'وێنەی هەولێر')
      + (canErbil ? '<form class="gl-erbil" data-erbil novalidate><div class="form-field"><label for="glKg">کێشی کۆی کاڵاکانی ئەم کڕیارە (kg)</label><input id="glKg" class="field gl-big" inputmode="decimal" dir="ltr" value="' + esc(i.weight_kg ?? '') + '" placeholder="0.00"></div>'
        + photoPicker('glErbilIn') + '<button class="btn primary" type="submit">' + (i.erbil_arrived_at ? 'نوێکردنەوەی کێش و وێنە' : 'تۆمارکردنی گەیشتن') + '</button></form>' : '')
      + '</div></div>'
      + '<div class="card gl-share"><div class="card-head"><h3>ناردن بۆ کڕیار</h3>' + (c?.whatsapp_phone ? '<span class="muted" dir="ltr">' + esc(c.whatsapp_phone) + '</span>' : '') + '</div>'
      + '<div class="gl-wa">' + waHtml(r.whatsapp_text) + '</div><div class="actions"><button class="btn primary" data-share>واتسەپ لەگەڵ وێنە</button><button class="btn" data-wa-text>واتسەپ (تەنها نووسین)</button><button class="btn" data-copy>کۆپی</button></div></div>'
      + '<details class="card gl-edit"><summary>گۆڕینی زانیاری</summary><form data-edit class="form-grid" novalidate>'
      + editRows.map(([k, label, v, mode]) => '<div class="form-field"><label for="glE_' + k + '">' + label + '</label><input id="glE_' + k + '" class="field" name="' + k + '" value="' + esc(v) + '"' + (mode === 'text' ? '' : ' inputmode="' + mode + '" dir="ltr"') + (k === 'item_type' ? ' list="glTypes2" dir="ltr"' : '') + '></div>').join('')
      + '<datalist id="glTypes2">' + S.types.map((t) => '<option value="' + esc(t) + '">').join('') + '</datalist>'
      + (can.money ? '<div class="form-field"><label for="glE_pay">پارەدان</label><select id="glE_pay" class="field" name="payment_status">' + Object.entries(PAY).map(([k, [label]]) => '<option value="' + k + '"' + (i.payment_status === k ? ' selected' : '') + '>' + label + '</option>').join('') + '</select></div>' : '')
      + ((can.deliver || can.rates) && i.erbil_arrived_at ? '<label class="gl-check form-field full"><input type="checkbox" name="delivered"' + (i.delivered_at ? ' checked' : '') + '> گەیەندرا بە کڕیار</label>' : '')
      + '<div class="form-field full actions"><button class="btn primary" type="submit">پاشەکەوتکردن</button>'
      + (((can.dubai && L.status === 'receiving') || (can.rates && open)) ? '<button class="btn danger" type="button" data-delete>سڕینەوەی ئەم ڕیزە</button>' : '') + '</div></form></details>', { wide: true });

    const text = () => r.whatsapp_text || '';
    m.querySelector('[data-share]').addEventListener('click', (e) => { e.currentTarget.disabled = true; shareRemote([...(r.erbil_photos || []), ...(r.dubai_photos || [])].slice(-8), text(), c?.whatsapp_phone).finally(() => { e.currentTarget.disabled = false; }); });
    m.querySelector('[data-wa-text]').addEventListener('click', () => window.open(waLink(c?.whatsapp_phone, text()), '_blank', 'noopener'));
    m.querySelector('[data-copy]').addEventListener('click', () => copy(text()));

    const erbil = m.querySelector('[data-erbil]');
    if (erbil) {
      const photos = bindPhotos(erbil, 'glErbilIn');
      erbil.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = erbil.querySelector('button[type=submit]');
        const fd = new FormData();
        fd.append('action', 'erbil_arrive'); fd.append('item_id', i.id);
        const kg = erbil.querySelector('#glKg').value.trim(); if (kg) fd.append('weight_kg', kg);
        const sent = [...photos.files]; sent.forEach((f) => fd.append('photos', f, f.name));
        btn.disabled = true;
        try {
          const res = await api('', { method: 'POST', form: fd, timeout: 120000 });
          toast('گەیشتن تۆمارکرا' + (res.notification?.queued ? ' · کڕیار ئاگادار کرایەوە' : ''));
          await openLoad(L.id).catch(() => {});
          await itemModal(i.id);
          const share = document.querySelector('#glModal [data-share]');
          if (share && sent.length) {
            share.textContent = 'واتسەپ لەگەڵ ' + sent.length + ' وێنەی نوێ';
            share.replaceWith(share.cloneNode(true));
            document.querySelector('#glModal [data-share]').addEventListener('click', async () => { if (!(await shareFiles(sent, res.whatsapp_text))) window.open(waLink(c?.whatsapp_phone, res.whatsapp_text), '_blank', 'noopener'); });
          }
        } catch (err) { btn.disabled = false; toast(kuError(err.message), 'bad'); }
      });
    }

    const edit = m.querySelector('[data-edit]');
    edit.addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = { id: i.id };
      for (const [k, , v] of editRows) { const val = edit.elements[k].value.trim(); if (val !== String(v ?? '')) data[k] = val === '' ? null : val; }
      if (edit.elements.payment_status && edit.elements.payment_status.value !== i.payment_status) data.payment_status = edit.elements.payment_status.value;
      if (edit.elements.delivered && edit.elements.delivered.checked !== Boolean(i.delivered_at)) data.delivered = edit.elements.delivered.checked;
      if (Object.keys(data).length === 1) { toast('هیچ گۆڕانکارییەک نییە'); return; }
      try { await post('update_item', data); toast('پاشەکەوت کرا'); await openLoad(L.id).catch(() => {}); await itemModal(i.id); }
      catch (err) { toast(kuError(err.message), 'bad'); }
    });
    edit.querySelector('[data-delete]')?.addEventListener('click', async () => {
      if (!confirm('ئەم ڕیزە و وێنەکانی بسڕدرێنەوە؟')) return;
      try { await post('delete_item', { id: i.id }); closeModal(); toast('سڕایەوە'); await openLoad(L.id); } catch (err) { toast(kuError(err.message), 'bad'); }
    });
  }

  // ---------- prices ----------
  async function ratesModal() {
    const r = await api('?view=rates');
    const can = r.can || S.can, edit = can.rates;
    const card = r.types || [];
    const m = modal('نرخی کیلۆ',
      '<p class="muted">نرخی کڕیار بۆ هەر کیلۆیەک بە جۆری کاڵا. نرخی Dargul تێچووی گواستنەوەیە و بۆ ژماردنی قازانج بەکاردێت. کاتێک کاڵا وەردەگیرێت نرخی تایبەتی کڕیار، ئەگەر نەبوو نرخی ئەم لیستە دادەنرێت.</p>'
      + '<div class="table-wrap"><table class="table gl-table compact"><thead><tr><th>جۆر</th><th>نرخی کڕیار $/kg</th><th>Dargul $/kg</th><th>قازانجی کیلۆ</th>' + (edit ? '<th></th>' : '') + '</tr></thead><tbody>'
      + card.map((t) => '<tr data-type="' + esc(t.item_type) + '"><td><b>' + esc(t.item_type) + '</b></td>'
        + (edit ? '<td><input class="field small" data-sell inputmode="decimal" dir="ltr" value="' + esc(t.sell_usd_per_kg) + '" aria-label="نرخی کڕیار ' + esc(t.item_type) + '"></td><td><input class="field small" data-carrier inputmode="decimal" dir="ltr" value="' + esc(t.carrier_usd_per_kg) + '" aria-label="نرخی Dargul ' + esc(t.item_type) + '"></td>'
          : '<td>' + num(t.sell_usd_per_kg) + '</td><td>' + num(t.carrier_usd_per_kg) + '</td>')
        + '<td>' + num(t.sell_usd_per_kg - t.carrier_usd_per_kg) + '$</td>' + (edit ? '<td><button class="btn" data-save-type>پاشەکەوت</button></td>' : '') + '</tr>').join('')
      + (edit ? '<tr data-type=""><td><input class="field small" data-new-type dir="ltr" placeholder="جۆری نوێ" maxlength="40" aria-label="جۆری نوێ"></td><td><input class="field small" data-sell inputmode="decimal" dir="ltr" aria-label="نرخی کڕیار"></td><td><input class="field small" data-carrier inputmode="decimal" dir="ltr" aria-label="نرخی Dargul"></td><td></td><td><button class="btn" data-save-type>زیادکردن</button></td></tr>' : '')
      + '</tbody></table></div>'
      + '<h3 class="gl-h3">نرخی تایبەتی کڕیار</h3>'
      + '<div class="table-wrap"><table class="table gl-table compact"><thead><tr><th>کڕیار</th><th>جۆر</th><th>$/kg</th>' + (edit ? '<th></th>' : '') + '</tr></thead><tbody>'
      + ((r.customer_rates || []).map((x) => '<tr><td>' + ltr(x.gc_code || '') + ' ' + esc(x.name || '') + '</td><td>' + esc(x.item_type) + '</td><td>' + num(x.sell_usd_per_kg) + '</td>'
        + (edit ? '<td><button class="btn danger" data-del-cr="' + esc(x.directory_customer_id) + '|' + esc(x.item_type) + '">لابردن</button></td>' : '') + '</tr>').join('') || '<tr><td colspan="4" class="muted">هیچ نرخێکی تایبەت نییە</td></tr>')
      + '</tbody></table></div>'
      + (edit ? '<form class="form-grid gl-cr" data-cr novalidate><div class="form-field"><label for="glCrGc">کۆدی کڕیار</label><input id="glCrGc" class="field" dir="ltr" placeholder="GC-1234"></div>'
        + '<div class="form-field"><label for="glCrType">جۆر</label><select id="glCrType" class="field">' + card.map((t) => '<option>' + esc(t.item_type) + '</option>').join('') + '</select></div>'
        + '<div class="form-field"><label for="glCrPrice">نرخ $/kg</label><input id="glCrPrice" class="field" inputmode="decimal" dir="ltr" placeholder="1.25"></div>'
        + '<div class="form-field"><label>&nbsp;</label><button class="btn primary" type="submit">دانانی نرخی کڕیار</button></div></form>' : ''), { wide: true });
    m.querySelectorAll('[data-save-type]').forEach((b) => b.addEventListener('click', async () => {
      const tr = b.closest('tr');
      const type = tr.dataset.type || tr.querySelector('[data-new-type]')?.value.trim();
      try { await post('save_rate', { item_type: type, sell_usd_per_kg: tr.querySelector('[data-sell]').value, carrier_usd_per_kg: tr.querySelector('[data-carrier]').value }); toast('نرخ پاشەکەوت کرا'); S.types = []; await ratesModal(); }
      catch (err) { toast(kuError(err.message), 'bad'); }
    }));
    m.querySelectorAll('[data-del-cr]').forEach((b) => b.addEventListener('click', async () => {
      const [cid, type] = b.dataset.delCr.split('|');
      try { await post('save_customer_rate', { directory_customer_id: cid, item_type: type, sell_usd_per_kg: '' }); toast('لابرا'); await ratesModal(); } catch (err) { toast(kuError(err.message), 'bad'); }
    }));
    m.querySelector('[data-cr]')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await post('save_customer_rate', { gc_code: m.querySelector('#glCrGc').value, item_type: m.querySelector('#glCrType').value, sell_usd_per_kg: m.querySelector('#glCrPrice').value }); toast('نرخی کڕیار دانرا'); await ratesModal(); }
      catch (err) { toast(kuError(err.message), 'bad'); }
    });
  }

  function loadSettings() {
    const L = S.load;
    const types = [...new Set([...Object.keys(L.carrier_rates || {}), ...S.types])];
    const m = modal('نرخی Dargul و دۆلار · بار ' + ltr(L.load_code), '<form data-ls novalidate><div class="form-grid">'
      + '<div class="form-field"><label for="glFx">1$ = ? IQD</label><input id="glFx" class="field" inputmode="decimal" dir="ltr" value="' + esc(L.fx_iqd_per_usd) + '"></div>'
      + '<div class="form-field"><label for="glCarrier">کۆمپانیای گواستنەوە</label><input id="glCarrier" class="field" dir="ltr" value="' + esc(L.carrier_name || 'DARGUL') + '" maxlength="60"></div>'
      + types.map((t) => '<div class="form-field"><label>Dargul · ' + esc(t) + ' ($/kg)</label><input class="field" data-cr-type="' + esc(t) + '" inputmode="decimal" dir="ltr" value="' + esc(L.carrier_rates?.[t] ?? '') + '"></div>').join('')
      + '<div class="form-field full"><label for="glNotes">تێبینی بار</label><input id="glNotes" class="field" value="' + esc(L.notes || '') + '" maxlength="2000"></div>'
      + '</div><div class="modal-foot"><button class="btn primary" type="submit">پاشەکەوتکردن</button><button class="btn" type="button" data-close>داخستن</button></div></form>');
    m.querySelector('[data-ls]').addEventListener('submit', async (e) => {
      e.preventDefault();
      const carrier_rates = {};
      m.querySelectorAll('[data-cr-type]').forEach((x) => { if (x.value.trim() !== '') carrier_rates[x.dataset.crType] = x.value.trim(); });
      try {
        await post('update_load', { id: L.id, fx_iqd_per_usd: m.querySelector('#glFx').value, carrier_name: m.querySelector('#glCarrier').value, carrier_rates, notes: m.querySelector('#glNotes').value });
        closeModal(); toast('پاشەکەوت کرا'); await openLoad(L.id);
      } catch (err) { toast(kuError(err.message), 'bad'); }
    });
  }

  // ---------- export ----------
  function exportLoad() {
    const L = S.load, money = S.can.money, fx = Number(L.fx_iqd_per_usd || 1680);
    const rows = S.items.map((i) => {
      const row = { 'GC': i.gc_code || '', 'ناو': i.customer_label, 'بەرواری دوبەی': (i.dubai_received_dates || []).join(', '), 'جۆر': i.item_type, 'کارتۆن': i.boxes, 'دانە': i.pieces, 'کێش kg': i.weight_kg ?? '' };
      if (money) Object.assign(row, { '$/kg': i.rate_usd_per_kg ?? '', '$': i.amount_usd ?? '', 'IQD': Math.round(Number(i.amount_usd || 0) * fx), 'پارەدان': PAY[i.payment_status]?.[0] || '' });
      Object.assign(row, { 'گەیشتنی هەولێر': i.erbil_arrived_at ? String(i.erbil_arrived_at).slice(0, 10) : '', 'شۆفێر': i.delivery_driver || '', 'گەیەندرا': i.delivered_at ? String(i.delivered_at).slice(0, 10) : '', 'تێبینی': i.notes || '' });
      return row;
    });
    const types = (S.summary?.types || []).map((t) => money
      ? { 'جۆر': t.item_type, 'ڕیز': t.lines, 'کارتۆن': t.boxes, 'کێش kg': t.weight_kg, 'پارەی کڕیاران $': t.amount_usd, 'Dargul $/kg': t.carrier_usd_per_kg ?? '', 'تێچووی Dargul $': t.carrier_cost_usd ?? '', 'قازانج $': t.profit_usd ?? '' }
      : { 'جۆر': t.item_type, 'ڕیز': t.lines, 'کارتۆن': t.boxes, 'کێش kg': t.weight_kg });
    const name = 'load-' + String(L.load_code).replace(/[^\w-]+/g, '_');
    if (window.XLSX?.utils) {
      const wb = window.XLSX.utils.book_new();
      window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.json_to_sheet(rows), 'بار ' + String(L.load_code).slice(0, 20));
      window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.json_to_sheet(types), 'کورتە');
      window.XLSX.writeFile(wb, name + '.xlsx');
      return;
    }
    const cols = Object.keys(rows[0] || { GC: '' });
    const csv = '﻿' + [cols.join(','), ...rows.map((r) => cols.map((k) => '"' + String(r[k] ?? '').replace(/"/g, '""') + '"').join(','))].join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = name + '.csv'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  function fail(err) {
    const v = view();
    if (!v) return;
    v.innerHTML = '<div class="empty" role="alert"><strong style="color:var(--red)">باری وشکانی نەکرایەوە</strong><div style="margin-top:6px">' + esc(kuError(err?.message)) + '</div><button class="btn" data-retry style="margin-top:10px">↻ دووبارە</button></div>';
    v.querySelector('[data-retry]')?.addEventListener('click', () => render().catch(fail));
  }

  async function render() {
    if (S.loadId) return openLoad(S.loadId);
    return renderList();
  }
  window.gcStaffLoadsRender = () => render().catch((e) => { fail(e); });
})();
