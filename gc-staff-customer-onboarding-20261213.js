/* Globall Cloud Staff Console — bring customers onto the portal in bulk.
 *
 *   ☎ Phone import: an Excel/CSV file or a pasted list of GC code + mobile is
 *     previewed by the server, then saved to the customers that have no phone
 *     (or, when asked, replaces a different one).
 *   ✉ Invites: for the chosen customers the server creates the portal account
 *     where missing and a single-use activation link (7 days). Links are shown
 *     only in this window and sent one by one through WhatsApp.
 *
 * Super Admin only. Every rule is enforced by the account-admin Edge Function;
 * this module never writes to tables and never stores a link.
 */
(() => {
  'use strict';
  if (window.__gcStaffCustomerOnboarding20261213) return;
  window.__gcStaffCustomerOnboarding20261213 = true;

  const SUPABASE_URL = 'https://ahslifnthiwfkmaswjno.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_M4UtzEbCLwMCd9LanFWw5g_5b7-fWda';
  const ACCOUNT_API = SUPABASE_URL + '/functions/v1/account-admin';
  const PORTAL_URL = 'https://globall-cloud.pages.dev';
  const XLSX_SRC = '/vendor/xlsx-0.20.3.full.min.js';
  const MAX_ROWS = 2000;      // account-admin import_phones limit
  const INVITE_CHUNK = 25;    // account-admin invite limit
  const SHOW_ROWS = 400;

  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ltr = (v) => '<bdi dir="ltr" class="mono">' + esc(v) + '</bdi>';
  const num = (v) => Number(v || 0).toLocaleString('en-US');
  // Arabic-Indic and Persian digits, as typed on Kurdish and Arabic keyboards.
  const ascii = (v) => Array.from(String(v ?? ''), (ch) => {
    const c = ch.codePointAt(0) || 0;
    if (c >= 0x660 && c <= 0x669) return String(c - 0x660);
    if (c >= 0x6F0 && c <= 0x6F9) return String(c - 0x6F0);
    return ch;
  }).join('');
  const isSuperAdmin = () => document.body.classList.contains('gc-staff-os-shell') &&
    String(window.gcStaffIdentity?.role || '') === 'super_admin';

  function toast(message, kind) {
    document.getElementById('gcToast')?.remove();
    const item = document.createElement('div');
    item.id = 'gcToast';
    item.className = 'toast gco-toast';
    item.dataset.kind = kind || 'ok';
    item.setAttribute('role', kind === 'bad' ? 'alert' : 'status');
    item.textContent = message;
    document.body.appendChild(item);
    setTimeout(() => item.remove(), 4200);
  }

  async function call(action, data, timeout = 60000) {
    const client = window.gcSupabase || window.sb;
    const session = (await client?.auth?.getSession())?.data?.session;
    if (!session?.access_token) throw new Error('کاتی چوونەژوورەوەی ستاف بەسەرچووە؛ دووبارە بچۆ ژوورەوە.');
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeout);
    try {
      const res = await fetch(ACCOUNT_API, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + session.access_token, apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'customer', action, data }),
        cache: 'no-store',
        signal: ctl.signal,
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || body.ok === false) throw new Error(body.error || ('هەڵەی سێرڤەر · HTTP ' + res.status));
      return body;
    } catch (e) {
      if (e?.name === 'AbortError') throw new Error('وەڵامی سێرڤەر درەنگ بوو؛ دووبارە هەوڵ بدە.');
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }

  // ---------- dialog ----------
  let closeGuard = null;
  let lastFocus = null;

  function closeModal(force) {
    const shell = document.getElementById('gcoModal');
    if (!shell) return;
    if (!force && closeGuard) {
      const warning = closeGuard();
      if (warning && !window.confirm(warning)) return;
    }
    closeGuard = null;
    shell.remove();
    document.removeEventListener('keydown', onKey, true);
    if (lastFocus?.isConnected) lastFocus.focus();
  }

  function onKey(e) {
    if (e.key === 'Escape' && document.getElementById('gcoModal')) { e.preventDefault(); e.stopPropagation(); closeModal(); }
  }

  function openModal(title, eyebrow, html) {
    closeModal(true);
    lastFocus = document.activeElement;
    const shell = document.createElement('div');
    shell.id = 'gcoModal';
    shell.className = 'modal-backdrop gco-backdrop';
    shell.setAttribute('role', 'presentation');
    shell.innerHTML = '<section class="modal gco-modal" role="dialog" aria-modal="true" aria-labelledby="gcoTitle" dir="rtl">' +
      '<header class="modal-head"><div><div class="eyebrow">' + esc(eyebrow) + '</div><h2 id="gcoTitle">' + esc(title) + '</h2></div>' +
      '<button type="button" class="btn gco-x" data-gco-close aria-label="داخستن">×</button></header>' +
      '<div class="gco-body">' + html + '</div></section>';
    shell.addEventListener('mousedown', (e) => { shell._downOnBackdrop = e.target === shell; });
    shell.addEventListener('click', (e) => {
      if ((e.target === shell && shell._downOnBackdrop) || e.target.closest('[data-gco-close]')) closeModal();
    });
    document.body.appendChild(shell);
    document.addEventListener('keydown', onKey, true);
    setTimeout(() => shell.querySelector('[data-gco-autofocus]')?.focus(), 30);
    return shell;
  }

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* fall back below */ }
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.cssText = 'position:fixed;inset-inline-start:-9999px;top:0;opacity:0';
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    area.remove();
    return ok;
  }

  // ---------- reading a phone list ----------
  const GC_TOKEN = /(?:G\s*[-_.]?\s*C|C\s*G)\s*[-_.:#]?\s*\d{1,8}(?!\d)/i;
  const PHONE_RUN = /\+?\d[\d\s().\-]{6,}\d/g;
  const HEAD_GC = /(^|\b)(gc|code|kod|customer)(\b|$)|کۆد|كود|کڕیار/i;
  const HEAD_PHONE = /phone|mobile|tel|whats|ژمارە|ژماره|مۆبایل|موبايل|رقم|هاتف/i;
  const looksGc = (v) => GC_TOKEN.test(ascii(v));
  const digitCount = (v) => (ascii(v).match(/\d/g) || []).length;
  const looksPhone = (v) => { const d = digitCount(v); return d >= 9 && d <= 15 && !looksGc(v); };
  const looksCodeNumber = (v) => /^\s*0*\d{1,6}\s*$/.test(ascii(v));

  function cellText(v) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number') return Number.isSafeInteger(v) ? String(v) : String(v);
    return String(v).trim();
  }

  // Free text: one customer per line, the GC code and the phone anywhere on it.
  function linesToRows(text) {
    const rows = [];
    ascii(text).split(/\r?\n/).forEach((raw, i) => {
      const line = raw.trim();
      if (!line) return;
      let gc = '';
      let rest = line;
      const m = GC_TOKEN.exec(line);
      if (m) { gc = m[0]; rest = line.slice(0, m.index) + ' ' + line.slice(m.index + m[0].length); }
      else {
        const lead = /^\s*(\d{1,6})(?:\s*[,;|\t:]\s*|\s+)(.+)$/.exec(line);
        if (lead && digitCount(lead[2]) >= 9) { gc = lead[1]; rest = lead[2]; }
      }
      const runs = rest.match(PHONE_RUN) || [];
      const phone = runs.sort((a, b) => digitCount(b) - digitCount(a))[0] || '';
      rows.push({ line: i + 1, gc_code: gc.trim(), phone: phone.trim() });
    });
    return rows;
  }

  // A table (from a file or pasted from Excel): find the GC and phone columns.
  function guessColumns(grid) {
    const width = Math.min(40, grid.reduce((w, r) => Math.max(w, r.length), 0));
    const sample = grid.slice(0, 400);
    const head = (grid[0] || []).map(cellText);
    const hasHeader = head.some((h) => HEAD_GC.test(h) || HEAD_PHONE.test(h)) && !head.some(looksPhone);
    const body = hasHeader ? sample.slice(1) : sample;
    const score = [];
    for (let j = 0; j < width; j++) {
      let gc = 0, code = 0, phone = 0;
      for (const r of body) {
        const v = cellText(r[j]);
        if (!v) continue;
        if (looksGc(v)) gc++;
        else if (looksPhone(v)) phone++;
        else if (looksCodeNumber(v)) code++;
      }
      if (hasHeader && HEAD_GC.test(head[j] || '')) gc += body.length;
      if (hasHeader && HEAD_PHONE.test(head[j] || '')) phone += body.length;
      score.push({ j, gc, code, phone });
    }
    const byGc = [...score].sort((a, b) => (b.gc - a.gc) || (b.code - a.code));
    const gcCol = byGc[0] && (byGc[0].gc || byGc[0].code) ? byGc[0].j : -1;
    const byPhone = score.filter((s) => s.j !== gcCol).sort((a, b) => b.phone - a.phone);
    const phoneCol = byPhone[0] && byPhone[0].phone ? byPhone[0].j : -1;
    const fit = gcCol >= 0 && phoneCol >= 0 ? (score[gcCol].gc + score[gcCol].code + score[phoneCol].phone) : 0;
    return { width, hasHeader, gcCol, phoneCol, fit, head };
  }

  function gridToRows(grid, cols) {
    const rows = [];
    grid.forEach((r, i) => {
      if (cols.hasHeader && i === 0) return;
      const gc = cellText(r[cols.gcCol]);
      const phone = cellText(r[cols.phoneCol]);
      if (!gc && !phone) return;
      rows.push({ line: i + 1, gc_code: gc, phone });
    });
    return rows;
  }

  function loadXlsx() {
    if (window.XLSX?.read) return Promise.resolve(window.XLSX);
    // Shared loader (gc-media): one download per page, retried after a failure.
    if (window.gcMedia?.loadXlsx) return window.gcMedia.loadXlsx();
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = XLSX_SRC;
      s.async = true;
      s.onload = () => window.XLSX?.read ? resolve(window.XLSX) : reject(new Error('خوێنەری Excel ئامادە نەبوو.'));
      s.onerror = () => reject(new Error('خوێنەری Excel بار نەبوو؛ ئینتەرنێت بپشکنە.'));
      document.head.appendChild(s);
    });
  }

  function splitDelimited(text) {
    const lines = ascii(text).split(/\r?\n/).filter((l) => l.trim());
    const delim = lines.some((l) => l.includes('\t')) ? '\t' : (lines.some((l) => l.includes(';')) ? ';' : ',');
    return lines.map((l) => l.split(delim).map((c) => c.replace(/^\s*"|"\s*$/g, '').trim()));
  }

  async function readFile(file) {
    if (file.size > 15 * 1024 * 1024) throw new Error('فایلەکە زۆر گەورەیە (زیاتر لە 15MB).');
    if (/\.(xlsx|xlsm|xls|ods)$/i.test(file.name)) {
      const XLSX = await loadXlsx();
      const book = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false, cellStyles: false });
      return book.SheetNames.map((name) => ({
        name,
        grid: XLSX.utils.sheet_to_json(book.Sheets[name], { header: 1, raw: true, defval: '', blankrows: false }),
      }));
    }
    return [{ name: file.name, grid: splitDelimited(await file.text()) }];
  }

  // ---------- ☎ phone import ----------
  const IMPORT_STATUS = {
    new: ['نوێ — زیاد دەکرێت', 'mint'],
    change: ['ژمارەی کۆن دەگۆڕدرێت', 'warn'],
    different: ['ژمارەیەکی تری هەیە — ناگۆڕدرێت', 'warn'],
    same: ['هەمان ژمارە', ''],
    not_found: ['GC نەدۆزرایەوە', 'red'],
    invalid_gc: ['کۆدی GC هەڵەیە', 'red'],
    invalid_phone: ['ژمارە هەڵەیە', 'red'],
    duplicate: ['دووبارە', ''],
    conflict: ['دوو ژمارەی جیاواز بۆ یەک GC', 'red'],
    set: ['پاشەکەوت کرا', 'mint'],
    changed: ['گۆڕدرا', 'mint'],
    changed_meanwhile: ['لەم ماوەیەدا لە شوێنێکی تر گۆڕدرا', 'warn'],
    failed: ['سەرکەوتوو نەبوو', 'red'],
  };
  const previewReady = (result) => result?.preview_version === 1;
  const previewRowCanSave = (row) => ['new', 'change'].includes(row?.status);
  const snapshotRow = (row) => ({
    line: row.line, gc_code: row.gc_code, phone: row.phone,
    expected_customer_id: String(row.customer_id), expected_phone: row.current_phone ?? null,
  });
  const PREVIEW_NEEDED = 'پێش پاشەکەوتکردن، لیستەکە دووبارە پشکنە.';
  const STATUS_ORDER = ['new', 'change', 'set', 'changed', 'different', 'same', 'not_found', 'invalid_gc', 'invalid_phone', 'conflict', 'duplicate', 'changed_meanwhile', 'failed'];

  function openPhones() {
    const P = { sheets: [], sheet: 0, cols: null, source: 'paste', result: null, filter: 'all', busy: false };
    const m = openModal('هاوردەی ژمارەی مۆبایلی کڕیاران', 'CUSTOMERS · PHONE IMPORT',
      '<section class="gco-card">' +
        '<p class="gco-lead">فایلی Excel یان CSV هەڵبژێرە، یان لیستەکە لێرە بنووسە. هەر دێڕێک: <b>کۆدی GC</b> و <b>ژمارەی مۆبایل</b>. ژمارەی عێراقی بە 07… یان 7… دەخوێندرێتەوە؛ ژمارەی وڵاتی تر بە کۆدی وڵاتەوە بنووسە (+971…).</p>' +
        '<div class="gco-source">' +
          '<label class="btn gco-file"><input type="file" accept=".xlsx,.xlsm,.xls,.ods,.csv,.txt" data-gco-file hidden>📄 هەڵبژاردنی فایل</label>' +
          '<span class="gco-file-name muted" data-gco-file-name>هیچ فایلێک هەڵنەبژێردراوە</span>' +
        '</div>' +
        '<div class="gco-columns" data-gco-columns hidden></div>' +
        '<label class="gco-label" for="gcoPaste">یان لیستەکە لێرە paste بکە</label>' +
        '<textarea id="gcoPaste" class="field gco-paste" data-gco-paste data-gco-autofocus rows="6" dir="ltr" spellcheck="false" placeholder="GC-370   0750 123 4567&#10;GC-371, +971 50 123 4567&#10;372	07701234567"></textarea>' +
        '<label class="gco-check"><input type="checkbox" data-gco-overwrite> ئەگەر کڕیار ژمارەیەکی تری هەبوو، بە ژمارەی نوێ بیگۆڕە</label>' +
        '<div class="gco-actions"><button type="button" class="btn primary" data-gco-preview>پشکنینی لیست</button><span class="muted gco-count" data-gco-count></span></div>' +
      '</section>' +
      '<section class="gco-result" data-gco-result aria-live="polite"></section>');

    const $ = (s) => m.querySelector(s);
    const paste = $('[data-gco-paste]');

    const currentRows = () => {
      if (P.source === 'file' && P.sheets.length && P.cols) return gridToRows(P.sheets[P.sheet].grid, P.cols);
      const text = paste.value;
      if (!text.trim()) return [];
      if (text.includes('\t')) {
        const grid = splitDelimited(text);
        const cols = guessColumns(grid);
        if (cols.gcCol >= 0 && cols.phoneCol >= 0) return gridToRows(grid, cols);
      }
      return linesToRows(text);
    };
    let sent = null;
    let inputRevision = 0;
    const invalidatePreview = () => {
      inputRevision++;
      sent = null;
      if (P.result && !P.result.applied) { P.result = null; drawResult(); }
    };
    const updateCount = () => {
      invalidatePreview();
      const n = currentRows().length;
      $('[data-gco-count]').textContent = n ? num(n) + ' دێڕ ئامادەیە' + (n > MAX_ROWS ? ' — زۆرترین ' + num(MAX_ROWS) + ' دێڕ لە یەک جاردا' : '') : '';
    };

    const drawColumns = () => {
      const box = $('[data-gco-columns]');
      if (P.source !== 'file' || !P.sheets.length) { box.hidden = true; box.innerHTML = ''; return; }
      const sheet = P.sheets[P.sheet];
      const cols = P.cols;
      const label = (j) => {
        const head = cols.hasHeader ? cellText(cols.head[j]) : '';
        const sample = cellText((sheet.grid[cols.hasHeader ? 1 : 0] || [])[j]);
        return 'ستوونی ' + (j + 1) + (head ? ' · ' + head : '') + (sample ? ' — ' + sample.slice(0, 24) : '');
      };
      const opts = (sel) => Array.from({ length: cols.width }, (_, j) => '<option value="' + j + '"' + (j === sel ? ' selected' : '') + '>' + esc(label(j)) + '</option>').join('');
      box.hidden = false;
      box.innerHTML =
        (P.sheets.length > 1 ? '<label><span>شیت</span><select class="field" data-gco-sheet>' + P.sheets.map((s, i) => '<option value="' + i + '"' + (i === P.sheet ? ' selected' : '') + '>' + esc(s.name) + ' (' + num(s.grid.length) + ')</option>').join('') + '</select></label>' : '') +
        '<label><span>ستوونی GC</span><select class="field" data-gco-col="gc"><option value="-1">—</option>' + opts(cols.gcCol) + '</select></label>' +
        '<label><span>ستوونی مۆبایل</span><select class="field" data-gco-col="phone"><option value="-1">—</option>' + opts(cols.phoneCol) + '</select></label>' +
        '<label class="gco-check"><input type="checkbox" data-gco-header' + (cols.hasHeader ? ' checked' : '') + '> دێڕی یەکەم ناونیشانە</label>' +
        (cols.gcCol < 0 || cols.phoneCol < 0 ? '<p class="gco-warn" role="alert">ستوونی GC یان مۆبایل نەدۆزرایەوە؛ بە دەست هەڵیبژێرە.</p>' : '');
      box.querySelector('[data-gco-sheet]')?.addEventListener('change', (e) => {
        P.sheet = Number(e.target.value);
        P.cols = guessColumns(P.sheets[P.sheet].grid);
        drawColumns(); updateCount();
      });
      box.querySelectorAll('[data-gco-col]').forEach((sel) => sel.addEventListener('change', () => {
        P.cols[sel.dataset.gcoCol === 'gc' ? 'gcCol' : 'phoneCol'] = Number(sel.value);
        updateCount();
      }));
      box.querySelector('[data-gco-header]').addEventListener('change', (e) => { P.cols.hasHeader = e.target.checked; updateCount(); });
    };

    $('[data-gco-file]').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      invalidatePreview();
      const readRevision = inputRevision;
      $('[data-gco-file-name]').textContent = 'خوێندنەوەی ' + file.name + '…';
      try {
        const sheets = (await readFile(file)).filter((s) => s.grid.length);
        if (readRevision !== inputRevision) return;
        if (!sheets.length) throw new Error('هیچ دێڕێک لە فایلەکەدا نییە.');
        const ranked = sheets.map((s, i) => ({ i, cols: guessColumns(s.grid) })).sort((a, b) => b.cols.fit - a.cols.fit);
        P.sheets = sheets;
        P.sheet = ranked[0].i;
        P.cols = ranked[0].cols;
        P.source = 'file';
        paste.value = '';
        $('[data-gco-file-name]').textContent = file.name;
        drawColumns(); updateCount();
        if (!ranked[0].cols.fit) toast('لەم فایلەدا ژمارەی مۆبایل نەدۆزرایەوە؛ ستوونەکان بپشکنە.', 'bad');
      } catch (err) {
        if (readRevision !== inputRevision) return;
        P.sheets = []; P.source = 'paste';
        $('[data-gco-file-name]').textContent = 'هیچ فایلێک هەڵنەبژێردراوە';
        drawColumns(); updateCount();
        toast(err?.message || 'فایلەکە نەخوێندرایەوە.', 'bad');
      }
    });
    paste.addEventListener('input', () => {
      if (paste.value.trim() && P.source === 'file') {
        P.source = 'paste'; P.sheets = [];
        $('[data-gco-file-name]').textContent = 'هیچ فایلێک هەڵنەبژێردراوە';
        drawColumns();
      }
      updateCount();
    });

    const drawResult = () => {
      const box = $('[data-gco-result]');
      const r = P.result;
      if (!r) { box.innerHTML = ''; return; }
      const sum = r.summary || {};
      const todo = (sum.new || 0) + (sum.change || 0);
      const rows = P.filter === 'all' ? r.rows : r.rows.filter((x) => x.status === P.filter);
      const chips = STATUS_ORDER.filter((s) => sum[s]).map((s) =>
        '<button type="button" class="gco-chip is-' + (IMPORT_STATUS[s][1] || 'plain') + (P.filter === s ? ' is-on' : '') + '" data-gco-filter="' + s + '" aria-pressed="' + (P.filter === s) + '">' + esc(IMPORT_STATUS[s][0]) + ' <b>' + num(sum[s]) + '</b></button>').join('');
      box.innerHTML =
        '<div class="gco-card">' +
          '<div class="gco-result-head"><h3>' + (r.applied ? 'ئەنجامی پاشەکەوتکردن' : 'پێشبینین — هێشتا هیچ شتێک پاشەکەوت نەکراوە') + '</h3>' +
          (r.applied
            ? '<button type="button" class="btn primary" data-gco-to-invites>✉ بڕۆ بۆ بانگهێشتی کڕیاران</button>'
            : '<button type="button" class="btn primary" data-gco-apply' + (todo ? '' : ' disabled') + '>پاشەکەوتکردنی ' + num(todo) + ' ژمارە</button>') +
          '</div>' +
          '<div class="gco-chips"><button type="button" class="gco-chip' + (P.filter === 'all' ? ' is-on' : '') + '" data-gco-filter="all" aria-pressed="' + (P.filter === 'all') + '">هەموو <b>' + num(r.rows.length) + '</b></button>' + chips + '</div>' +
          (!r.applied && sum.different && !r.overwrite ? '<p class="gco-note">' + num(sum.different) + ' کڕیار ژمارەیەکی تریان هەیە؛ بۆ گۆڕینیان، خانەی «بە ژمارەی نوێ بیگۆڕە» نیشان بکە و دووبارە پشکنین بکە.</p>' : '') +
          '<div class="gco-list" role="list">' +
            rows.slice(0, SHOW_ROWS).map((x) => {
              const st = IMPORT_STATUS[x.status] || [x.status, ''];
              return '<div class="gco-row" role="listitem">' +
                '<span class="gco-line mono">' + esc(x.line) + '</span>' +
                '<span class="gco-who"><b>' + ltr(x.gc_code || '—') + '</b><small>' + esc(x.name || '') + (x.inactive ? ' · ناچالاک' : '') + '</small></span>' +
                '<span class="gco-phone">' + ltr(x.phone || '—') + (x.current_phone && x.current_phone !== x.phone ? '<small>ئێستا: ' + ltr(x.current_phone) + '</small>' : '') + '</span>' +
                '<span class="gco-state"><span class="pill ' + st[1] + '">' + esc(st[0]) + '</span>' +
                (x.shared_with?.length ? '<small class="gco-shared">هەمان ژمارە لای: ' + x.shared_with.map((g) => ltr(g)).join('، ') + '</small>' : '') + '</span>' +
              '</div>';
            }).join('') +
          '</div>' +
          (rows.length > SHOW_ROWS ? '<p class="muted gco-note">' + num(SHOW_ROWS) + ' دێڕی یەکەم پیشان دراون لە ' + num(rows.length) + '.</p>' : '') +
        '</div>';
      box.querySelectorAll('[data-gco-filter]').forEach((b) => b.addEventListener('click', () => { P.filter = b.dataset.gcoFilter; drawResult(); }));
      box.querySelector('[data-gco-apply]')?.addEventListener('click', () => run(true));
      box.querySelector('[data-gco-to-invites]')?.addEventListener('click', () => { closeModal(true); openInvites(); });
    };

    async function run(apply) {
      if (P.busy) return;
      if (apply && !sent) { toast(PREVIEW_NEEDED, 'bad'); return; }
      const rows = apply ? sent.rows : currentRows();
      if (!rows.length) { toast('هیچ دێڕێک نییە؛ فایل هەڵبژێرە یان لیستەکە بنووسە.', 'bad'); return; }
      if (rows.length > MAX_ROWS) { toast('زۆرترین ' + num(MAX_ROWS) + ' دێڕ لە یەک جاردا؛ لیستەکە بەش بکە.', 'bad'); return; }
      const overwrite = apply ? sent.overwrite : $('[data-gco-overwrite]').checked;
      if (apply && !window.confirm('ژمارەکان لەسەر تۆماری کڕیاران پاشەکەوت بکرێن؟')) return;
      if (!apply) invalidatePreview();
      const revision = inputRevision;
      P.busy = true;
      const btn = $(apply ? '[data-gco-apply]' : '[data-gco-preview]');
      const label = btn?.textContent;
      if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); btn.textContent = apply ? 'پاشەکەوتکردن…' : 'پشکنین…'; }
      try {
        const result = await call('import_phones', { rows, apply, overwrite }, 90000);
        if (!apply && inputRevision !== revision) return;
        if (!previewReady(result)) throw new Error(PREVIEW_NEEDED);
        sent = apply ? null : { rows: (result.rows || []).filter(previewRowCanSave).map(snapshotRow), overwrite };
        P.result = result;
        P.filter = 'all';
        drawResult();
        if (apply) {
          const s = result.summary || {};
          toast(num((s.set || 0) + (s.changed || 0)) + ' ژمارە پاشەکەوت کرا' +
            (s.failed ? ' · ' + num(s.failed) + ' سەرکەوتوو نەبوو' : '') +
            (s.changed_meanwhile ? ' · ' + num(s.changed_meanwhile) + ' ' + PREVIEW_NEEDED : ''),
            s.failed || s.changed_meanwhile ? 'bad' : 'ok');
        }
      } catch (err) {
        toast(err?.message || 'هەڵەیەک ڕوویدا.', 'bad');
      } finally {
        P.busy = false;
        if (btn?.isConnected) { btn.disabled = false; btn.removeAttribute('aria-busy'); btn.textContent = label; }
      }
    }
    $('[data-gco-preview]').addEventListener('click', () => run(false));
    $('[data-gco-overwrite]').addEventListener('change', invalidatePreview);
  }

  // ---------- ✉ invites ----------
  const INVITE_FILTERS = [
    ['ready', 'ئامادە بۆ بانگهێشت'],
    ['session', 'بەستەری ئێستا'],
    ['invited', 'بانگهێشت کراو'],
    ['expired', 'بەسەرچوو'],
    ['activated', 'چالاککراو'],
    ['account', 'هەژماری هەیە'],
    ['no_phone', 'بێ ژمارە'],
    ['inactive', 'ناچالاک'],
    ['all', 'هەموو'],
  ];
  const STATE_PILL = {
    ready: ['ئامادە', 'mint'], invited: ['چاوەڕێی چالاککردن', 'warn'], expired: ['بەستەر بەسەرچوو', 'red'],
    activated: ['چالاک کراوە', 'mint'], account: ['هەژماری هەیە', ''], no_phone: ['بێ ژمارە', 'red'], inactive: ['ناچالاک', 'red'],
  };
  const SKIP_REASON = {
    not_found: 'کڕیار نەدۆزرایەوە', inactive: 'کڕیار ناچالاکە', no_gc: 'کۆدی GC نییە',
    no_phone: 'ژمارەی مۆبایل نییە', staff_account: 'ئەم هەژمارە هی ستافە',
  };

  function stateOf(c) {
    if (!c.is_active) return 'inactive';
    if (c.invite?.activated_at) return 'activated';
    if (!c.phone) return 'no_phone';
    if (c.invite?.open && Date.parse(c.invite.expires_at) > Date.now()) return 'invited';
    if (c.invite) return 'expired';
    if (c.has_account) return 'account';
    return 'ready';
  }
  const canInvite = (c) => c.is_active && c.phone && c.gc_code && !c.invite?.activated_at;

  function inviteMessage(x) {
    const date = new Date(x.expires_at).toLocaleDateString('en-GB', { timeZone: 'Asia/Baghdad' });
    return [
      'سڵاو ' + (x.name ? x.name : 'بەڕێز') + ' 🌿',
      'بەخێربێیت بۆ پۆرتاڵی کڕیارانی Globall Cloud.',
      'کۆدی کڕیاری تۆ:',
      x.gc_code,
      '',
      'بۆ چالاککردنی هەژمارەکەت و دانانی وشەی نهێنیی خۆت، ئەم بەستەرە بکەرەوە:',
      x.link,
      '',
      '⏳ بەستەرەکە تا ' + date + ' کار دەکات و تەنها یەک جار بەکاردێت. تکایە بۆ کەسی تری مەنێرە.',
      '',
      'لە پۆرتاڵەکەدا بارەکانت و شوێنیان، کارتۆنەکانت، پسوولە و حسابەکەت دەبینیت، و دەتوانیت پێشوەختە ئاگادارمان بکەیتەوە لە بارە نوێیەکانت.',
      'دواتر بە کۆدی GC و وشەی نهێنییەکەت دەچیتە ژوورەوە:',
      PORTAL_URL,
    ].join('\n');
  }
  const waUrl = (x) => 'https://wa.me/' + String(x.phone || '').replace(/\D/g, '') + '?text=' + encodeURIComponent(inviteMessage(x));

  async function openInvites() {
    const I = { customers: [], links: new Map(), sent: new Set(), selected: new Set(), filter: 'ready', q: '', busy: false, days: 7, errors: [] };
    const m = openModal('بانگهێشتی کڕیاران بۆ پۆرتاڵ', 'CUSTOMERS · PORTAL INVITES',
      '<div class="gco-loading" data-gco-body><span class="gco-spinner" aria-hidden="true"></span> بارکردنی لیستی کڕیاران…</div>');
    const body = m.querySelector('[data-gco-body]');
    closeGuard = () => {
      const unsent = [...I.links.keys()].filter((id) => !I.sent.has(id)).length;
      return unsent ? unsent + ' بەستەر هێشتا نەنێردراون. ئەگەر دایبخەیت، بەستەرەکان نامێنن و دەبێت بەستەری نوێ دروست بکەیتەوە. دایبخەیت؟' : '';
    };

    try {
      const res = await call('invites', {}, 60000);
      I.customers = res.customers || [];
      I.days = res.expires_in_days || 7;
    } catch (err) {
      body.className = 'gco-card';
      body.innerHTML = '<p class="gco-warn" role="alert">' + esc(err?.message || 'لیستی کڕیاران بار نەبوو.') + '</p>';
      return;
    }
    if (!m.isConnected) return;
    body.className = 'gco-invites';
    body.innerHTML =
      '<p class="gco-lead">کڕیارانی هەڵبژێردراو هەژماری پۆرتاڵیان بۆ دروست دەکرێت (ئەگەر نەیانبێت) و بەستەرێکی تایبەتیان بۆ دەکرێتەوە کە ' + num(I.days) + ' ڕۆژ کار دەکات و تەنها یەک جار بەکاردێت. کڕیار خۆی وشەی نهێنی دادەنێت — هیچ وشەیەکی نهێنی بە WhatsApp نانێردرێت.</p>' +
      '<div class="gco-chips" data-gco-chips></div>' +
      '<div class="gco-toolbar">' +
        '<input class="field" type="search" data-gco-q placeholder="گەڕان بە GC / ناو / ژمارە" aria-label="گەڕان بە کڕیار" data-gco-autofocus>' +
        '<button type="button" class="btn" data-gco-select>هەڵبژاردنی هەموو ئەوانەی پیشان دراون</button>' +
        '<button type="button" class="btn primary" data-gco-create disabled>دروستکردنی بەستەر</button>' +
      '</div>' +
      '<div class="gco-progress" data-gco-progress hidden><div class="gco-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-label="دروستکردنی بەستەر"><span></span></div><b data-gco-progress-text></b></div>' +
      '<div class="gco-sendbar" data-gco-sendbar hidden></div>' +
      '<div class="gco-errors" data-gco-errors hidden role="alert"></div>' +
      '<div class="gco-list gco-invite-list" data-gco-list role="list"></div>' +
      '<p class="muted gco-note" data-gco-more></p>';

    const $ = (s) => body.querySelector(s);
    const visible = () => {
      const q = ascii(I.q).trim().toLowerCase();
      const qDigits = q.replace(/\D/g, '');
      return I.customers.filter((c) => {
        if (I.filter === 'session') { if (!I.links.has(c.id)) return false; }
        else if (I.filter !== 'all' && stateOf(c) !== I.filter) return false;
        if (!q) return true;
        return String(c.gc_code || '').toLowerCase().includes(q) || String(c.name || '').toLowerCase().includes(q) ||
          (qDigits.length >= 3 && String(c.phone || c.raw_phone || '').replace(/\D/g, '').includes(qDigits));
      });
    };

    const drawChips = () => {
      const counts = { all: I.customers.length, session: I.links.size };
      for (const c of I.customers) { const s = stateOf(c); counts[s] = (counts[s] || 0) + 1; }
      $('[data-gco-chips]').innerHTML = INVITE_FILTERS.filter(([k]) => k !== 'session' || I.links.size).map(([k, label]) =>
        '<button type="button" class="gco-chip' + (I.filter === k ? ' is-on' : '') + '" data-gco-filter="' + k + '" aria-pressed="' + (I.filter === k) + '">' + esc(label) + ' <b>' + num(counts[k] || 0) + '</b></button>').join('');
    };

    const drawSendbar = () => {
      const bar = $('[data-gco-sendbar]');
      if (!I.links.size) { bar.hidden = true; return; }
      const unsent = [...I.links.keys()].filter((id) => !I.sent.has(id)).length;
      bar.hidden = false;
      bar.innerHTML = '<div><b>' + num(I.links.size) + ' بەستەر دروست کرا · ' + num(unsent) + ' ماوە بنێردرێت</b>' +
        '<small>بەستەرەکان تەنها لەم پەنجەرەیەدا پیشان دەدرێن. پێش داخستن هەموویان بنێرە؛ ئەگەر نا، بەستەری نوێ دروست بکەرەوە (بەستەری کۆن هەڵدەوەشێتەوە).</small></div>' +
        '<button type="button" class="btn primary" data-gco-next' + (unsent ? '' : ' disabled') + '>ناردنی دانەی داهاتوو بە WhatsApp</button>';
      bar.querySelector('[data-gco-next]').addEventListener('click', () => {
        const id = [...I.links.keys()].find((k) => !I.sent.has(k));
        if (id) sendWhatsapp(id);
      });
    };

    const rowHtml = (c) => {
      const st = stateOf(c);
      const pill = STATE_PILL[st] || [st, ''];
      const link = I.links.get(c.id);
      const selectable = canInvite(c) && !link;
      const info = c.invite ? '<small>' + (c.invite.activated_at
        ? 'چالاک کرا: ' + ltr(new Date(c.invite.activated_at).toLocaleDateString('en-GB'))
        : 'دوایین بەستەر: ' + ltr(new Date(c.invite.last_sent_at).toLocaleDateString('en-GB')) + (c.invite.links > 1 ? ' · ' + num(c.invite.links) + ' جار' : '')) + '</small>' : '';
      let actions = '';
      if (link) {
        actions = '<a class="btn primary gco-wa" href="' + esc(waUrl(link)) + '" target="_blank" rel="noopener noreferrer" data-gco-wa="' + esc(c.id) + '">' + (I.sent.has(c.id) ? '↻ دووبارە ناردن' : 'WhatsApp') + '</a>' +
          '<button type="button" class="btn" data-gco-copy="' + esc(c.id) + '">کۆپی نامە</button>' +
          '<button type="button" class="btn' + (I.sent.has(c.id) ? ' is-sent' : '') + '" data-gco-sent="' + esc(c.id) + '" aria-pressed="' + I.sent.has(c.id) + '">' + (I.sent.has(c.id) ? '✓ نێردرا' : 'نیشانکردن وەک نێردراو') + '</button>';
      } else if (st === 'no_phone' && c.gc_code) {
        actions = '<form class="gco-inline" data-gco-phone="' + esc(c.id) + '"><input class="field" type="tel" inputmode="tel" dir="ltr" placeholder="07xx xxx xxxx" aria-label="ژمارەی مۆبایلی ' + esc(c.gc_code) + '" value="' + esc(c.raw_phone || '') + '"><button type="submit" class="btn">پاشەکەوت</button></form>';
      }
      return '<div class="gco-row' + (link ? ' has-link' : '') + '" role="listitem">' +
        '<span class="gco-pick">' + (selectable ? '<input type="checkbox" data-gco-pick="' + esc(c.id) + '"' + (I.selected.has(c.id) ? ' checked' : '') + ' aria-label="هەڵبژاردنی ' + esc(c.gc_code || '') + '">' : '') + '</span>' +
        '<span class="gco-who"><b>' + ltr(c.gc_code || '—') + '</b><small>' + esc(c.name || '—') + '</small></span>' +
        '<span class="gco-phone">' + (c.phone ? ltr(c.phone) : (c.raw_phone ? '<small>ژمارەی نادروست: ' + ltr(c.raw_phone) + '</small>' : '<span class="muted">—</span>')) + '</span>' +
        '<span class="gco-state"><span class="pill ' + pill[1] + '">' + esc(pill[0]) + '</span>' + info + '</span>' +
        '<span class="gco-acts">' + actions + '</span>' +
      '</div>';
    };

    const drawList = () => {
      const rows = visible();
      $('[data-gco-list]').innerHTML = rows.slice(0, SHOW_ROWS).map(rowHtml).join('') ||
        '<div class="empty">هیچ کڕیارێک لەم بەشەدا نییە.</div>';
      $('[data-gco-more]').textContent = rows.length > SHOW_ROWS ? num(SHOW_ROWS) + ' کڕیاری یەکەم پیشان دراون لە ' + num(rows.length) + '؛ بۆ ئەوانی تر گەڕان بەکاربهێنە.' : '';
      const create = $('[data-gco-create]');
      create.disabled = I.busy || !I.selected.size;
      create.textContent = I.selected.size ? 'دروستکردنی بەستەر بۆ ' + num(I.selected.size) + ' کڕیار' : 'دروستکردنی بەستەر';
    };
    const drawAll = () => { drawChips(); drawSendbar(); drawList(); };

    const markSent = (id) => { I.sent.add(id); drawSendbar(); drawList(); };
    function sendWhatsapp(id) {
      const link = I.links.get(id);
      if (!link) return;
      // window.open with "noopener" always returns null, so cut the opener by hand.
      const win = window.open(waUrl(link), '_blank');
      if (!win) { toast('پەنجەرەی WhatsApp ڕێگری لێکرا؛ دوگمەی WhatsApp ـی ناو لیستەکە بەکاربهێنە.', 'bad'); return; }
      try { win.opener = null; } catch { /* cross-origin already */ }
      markSent(id);
    }

    body.addEventListener('click', async (e) => {
      const wa = e.target.closest('a[data-gco-wa]');
      // The link opens WhatsApp itself; only remember that it was sent.
      if (wa) { setTimeout(() => markSent(wa.dataset.gcoWa), 0); return; }
      const t = e.target.closest('button');
      if (!t || (I.busy && !t.dataset.gcoCopy && !t.dataset.gcoSent)) return;
      if (t.dataset.gcoFilter) { I.filter = t.dataset.gcoFilter; drawChips(); drawList(); return; }
      if (t.dataset.gcoCopy) {
        const link = I.links.get(t.dataset.gcoCopy);
        if (link && await copyText(inviteMessage(link))) toast('نامەکە کۆپی کرا؛ لە WhatsApp بینێرە.');
        else toast('کۆپیکردن سەرکەوتوو نەبوو.', 'bad');
        return;
      }
      if (t.dataset.gcoSent) {
        const id = t.dataset.gcoSent;
        if (I.sent.has(id)) I.sent.delete(id); else I.sent.add(id);
        drawSendbar(); drawList();
        return;
      }
      if (t.hasAttribute('data-gco-select')) {
        const pick = visible().filter((c) => canInvite(c) && !I.links.has(c.id));
        const all = pick.length && pick.every((c) => I.selected.has(c.id));
        for (const c of pick) { if (all) I.selected.delete(c.id); else I.selected.add(c.id); }
        drawList();
        return;
      }
      if (t.hasAttribute('data-gco-create')) createLinks();
    });
    body.addEventListener('change', (e) => {
      const box = e.target.closest('[data-gco-pick]');
      if (!box) return;
      if (box.checked) I.selected.add(box.dataset.gcoPick); else I.selected.delete(box.dataset.gcoPick);
      drawList();
    });
    body.addEventListener('submit', async (e) => {
      const form = e.target.closest('[data-gco-phone]');
      if (!form) return;
      e.preventDefault();
      const c = I.customers.find((x) => x.id === form.dataset.gcoPhone);
      const input = form.querySelector('input');
      const btn = form.querySelector('button');
      const value = input.value.trim();
      if (!c || !value) { input.focus(); return; }
      btn.disabled = true;
      try {
        const res = await call('import_phones', { rows: [{ line: 1, gc_code: c.gc_code, phone: value }], apply: false, overwrite: true }, 30000);
        if (!previewReady(res)) throw new Error(PREVIEW_NEEDED);
        let row = res.rows?.[0] || {};
        if (previewRowCanSave(row)) {
          if (String(row.customer_id) !== String(c.id) || String(row.current_phone ?? '').trim() !== String(c.raw_phone ?? '').trim()) {
            throw new Error('ژمارەی کڕیار لە شوێنێکی تر گۆڕدراوە؛ لیستی کڕیاران نوێ بکەرەوە.');
          }
          const saved = await call('import_phones', { rows: [snapshotRow(row)], apply: true, overwrite: true }, 30000);
          if (!previewReady(saved)) throw new Error(PREVIEW_NEEDED);
          row = saved.rows?.[0] || {};
        }
        if (['set', 'changed', 'same'].includes(row.status)) {
          c.phone = row.phone; c.raw_phone = row.phone;
          toast('ژمارەی ' + c.gc_code + ' پاشەکەوت کرا' + (row.shared_with?.length ? ' · هەمان ژمارە لای ' + row.shared_with.join('، ') + ' یش هەیە' : ''));
          drawChips(); drawList();
        } else {
          toast((IMPORT_STATUS[row.status] || ['پاشەکەوت نەکرا'])[0] + (row.status === 'invalid_phone' ? ' — بۆ ژمارەی دەرەوە کۆدی وڵات بنووسە (+…)' : ''), 'bad');
          btn.disabled = false;
          input.focus();
        }
      } catch (err) {
        toast(err?.message || 'پاشەکەوت نەکرا.', 'bad');
        btn.disabled = false;
      }
    });
    let typing = null;
    $('[data-gco-q]').addEventListener('input', (e) => {
      clearTimeout(typing);
      typing = setTimeout(() => { I.q = e.target.value; drawList(); }, 120);
    });

    async function createLinks() {
      const ids = [...I.selected].filter((id) => { const c = I.customers.find((x) => x.id === id); return c && canInvite(c) && !I.links.has(id); });
      if (!ids.length) return;
      const already = ids.filter((id) => { const c = I.customers.find((x) => x.id === id); return c && ['invited', 'account'].includes(stateOf(c)); }).length;
      const question = 'بەستەری چالاککردن بۆ ' + num(ids.length) + ' کڕیار دروست بکرێت؟' +
        (already ? '\n' + num(already) + ' لەوانە پێشتر بەستەریان هەبووە یان هەژماریان هەیە؛ بەستەرە کۆنەکانیان هەڵدەوەشێتەوە.' : '');
      if (!window.confirm(question)) return;
      I.busy = true;
      I.errors = [];
      const progress = $('[data-gco-progress]');
      const bar = progress.querySelector('[role="progressbar"]');
      const text = $('[data-gco-progress-text]');
      progress.hidden = false;
      drawList();
      let done = 0;
      const step = () => {
        const pct = Math.round((done / ids.length) * 100);
        bar.setAttribute('aria-valuenow', String(pct));
        bar.querySelector('span').style.width = pct + '%';
        text.textContent = num(done) + ' / ' + num(ids.length);
      };
      step();
      try {
        for (let i = 0; i < ids.length; i += INVITE_CHUNK) {
          if (!m.isConnected) break;
          const chunk = ids.slice(i, i + INVITE_CHUNK);
          const res = await call('invite', { ids: chunk }, 150000);
          const nowIso = new Date().toISOString();
          for (const r of res.results || []) {
            const c = I.customers.find((x) => x.id === r.id);
            I.selected.delete(r.id);
            if (r.status === 'invited' && r.link) {
              I.links.set(r.id, { link: r.link, expires_at: r.expires_at, phone: r.phone, gc_code: r.gc_code, name: r.name });
              if (c) {
                c.has_account = true;
                c.invite = { links: (c.invite?.links || 0) + 1, last_sent_at: nowIso, expires_at: r.expires_at, open: true, activated_at: c.invite?.activated_at || null };
              }
            } else {
              I.errors.push((r.gc_code || r.id) + ': ' + (SKIP_REASON[r.reason] || r.reason || 'سەرکەوتوو نەبوو'));
            }
          }
          done += chunk.length;
          step();
          drawChips(); drawSendbar();
        }
      } catch (err) {
        I.errors.push(err?.message || 'پەیوەندی بە سێرڤەرەوە پچڕا.');
      } finally {
        I.busy = false;
        progress.hidden = true;
        const errBox = $('[data-gco-errors]');
        errBox.hidden = !I.errors.length;
        errBox.innerHTML = I.errors.length ? '<b>' + num(I.errors.length) + ' کڕیار بەستەریان بۆ دروست نەکرا:</b><ul>' + I.errors.slice(0, 30).map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '';
        if (I.links.size) I.filter = 'session';
        drawAll();
        toast(num(I.links.size) + ' بەستەر ئامادەیە؛ ئێستا بە WhatsApp بیاننێرە.', I.errors.length ? 'bad' : 'ok');
      }
    }

    drawAll();
  }

  // ---------- entry points in the Customers tab ----------
  function inject() {
    if (!isSuperAdmin()) return;
    const bar = document.querySelector('.customer-control-hero .actions');
    if (!bar || bar.querySelector('[data-gco-open]')) return;
    bar.insertAdjacentHTML('beforeend',
      '<button class="btn" type="button" data-gco-open="phones" title="هاوردەی ژمارەی مۆبایل لە Excel یان لیست">☎ هاوردەی ژمارەکان</button>' +
      '<button class="btn primary" type="button" data-gco-open="invites" title="دروستکردنی هەژمار و ناردنی بەستەری چالاککردن بە WhatsApp">✉ بانگهێشتی کڕیاران</button>');
  }

  document.addEventListener('click', (e) => {
    const b = e.target?.closest?.('[data-gco-open]');
    if (!b) return;
    e.preventDefault();
    if (!isSuperAdmin()) { toast('تەنها Super Admin دەتوانێت کڕیاران بانگهێشت بکات.', 'bad'); return; }
    if (b.dataset.gcoOpen === 'phones') openPhones(); else openInvites();
  });

  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; inject(); });
  }).observe(document.body, { childList: true, subtree: true });
  inject();

  window.gcCustomerOnboarding = Object.freeze({ openPhones, openInvites, _test: { linesToRows, guessColumns, gridToRows, splitDelimited, stateOf, inviteMessage } });
})();
