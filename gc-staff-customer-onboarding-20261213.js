/* Globall Cloud Staff Console — bring customers onto the portal.
 *
 *   Accounts: the customers who have goods and never used an account, one button
 *     each. The server creates the portal account where missing and a single-use
 *     activation link (30 days); WhatsApp opens with the message ready.
 *   Phone import: an Excel/CSV file or a pasted list of GC code + mobile is
 *     previewed by the server, then saved to the customers that have no phone
 *     (or, when asked, replaces a different one).
 *   All customers: the same links for chosen groups.
 *
 * Super Admin only. Every rule is enforced by the account-admin Edge Function;
 * this module never writes to tables. A link is kept in memory only, until the
 * page is reloaded or somebody else signs in, and never stands in the page.
 */
(() => {
  'use strict';
  const uiText = value => window.GCLocale?.text(value) ?? value;
  if (window.__gcStaffCustomerOnboarding20261213) return;
  window.__gcStaffCustomerOnboarding20261213 = true;

  const SUPABASE_URL = 'https://ahslifnthiwfkmaswjno.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_M4UtzEbCLwMCd9LanFWw5g_5b7-fWda';
  const ACCOUNT_API = SUPABASE_URL + '/functions/v1/account-admin';
  const PORTAL_URL = 'https://globallcloud.com';
  const XLSX_SRC = '/vendor/xlsx-0.20.3.full.min.js';
  const MAX_ROWS = 2000;      // account-admin import_phones limit
  const SMALL_GROUP = 5;
  const INVITE_CHUNK = 25;    // account-admin invite limit
  const PHONE_PAGE = 50;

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

  async function call(action, data, timeout = 60000, current = () => true) {
    const client = window.gcSupabase || window.sb;
    const owner = window.gcStaffIdentity?.id;
    const session = (await client?.auth?.getSession())?.data?.session;
    const authorised = () => current() && isSuperAdmin() && owner && owner === session?.user?.id &&
      owner === window.gcStaffIdentity?.id && client === (window.gcSupabase || window.sb);
    if (!authorised()) throw new Error('کاتی چوونەژوورەوەی ستاف بەسەرچووە؛ دووبارە بچۆ ژوورەوە.');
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
      if (!authorised()) throw new Error('کاتی چوونەژوورەوەی ستاف بەسەرچووە؛ دووبارە بچۆ ژوورەوە.');
      if (!res.ok || body.ok === false) throw Object.assign(new Error(body.error || ('هەڵەی سێرڤەر · HTTP ' + res.status)), { status: res.status });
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
  let onDispose = null;
  let lastFocus = null;

  function closeModal(force) {
    const shell = document.getElementById('gcoModal');
    if (!shell) return;
    if (!force && closeGuard) {
      const warning = closeGuard();
      if (warning && !window.confirm(uiText(warning))) return;
    }
    closeGuard = null;
    onDispose?.();
    onDispose = null;
    shell.remove();
    document.removeEventListener('keydown', onKey, true);
    // The page under the window may have drawn its buttons again in the meantime.
    (lastFocus?.isConnected ? lastFocus : document.querySelector('[data-gco-open="' + lastFocus?.dataset.gcoOpen + '"]'))?.focus();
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
    shell.innerHTML = '<section class="modal gco-modal" role="dialog" aria-modal="true" aria-labelledby="gcoTitle">' +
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
      const otherCode = m && GC_TOKEN.test(line.slice(m.index + m[0].length));
      if (m) { gc = m[0]; rest = line.slice(0, m.index) + ' ' + line.slice(m.index + m[0].length); }
      else {
        const lead = /^\s*(\d{1,6})(?:\s*[,;|\t:]\s*|\s+)(.+)$/.exec(line);
        if (lead && digitCount(lead[2]) >= 9) { gc = lead[1]; rest = lead[2]; }
      }
      const runs = rest.match(PHONE_RUN) || [];
      if (otherCode || runs.length > 1) {
        rows.push({ line: i + 1, gc_code: otherCode ? '' : gc.trim(), phone: '', multiple_values: true });
      } else rows.push({ line: i + 1, gc_code: gc.trim(), phone: (runs[0] || '').trim() });
    });
    return rows;
  }

  // A table (from a file or pasted from Excel): find the GC and phone columns.
  function guessColumns(grid) {
    const width = Math.min(40, grid.reduce((w, r) => Math.max(w, r.length), 0));
    const sample = grid.slice(0, 400);
    const head = (grid[0] || []).map(cellText);
    const hasHeader = head.some((h) => HEAD_GC.test(h) || HEAD_PHONE.test(h)) && !head.some(looksPhone) && !head.some(looksGc);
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
    // A header beats a guess from cell values. Ambiguous columns stay
    // unselected until an operator maps them explicitly.
    const pick = (field, heading, except = -1) => {
      const columns = score.filter(s => s.j !== except);
      let matches = hasHeader ? columns.filter(s => heading.test(head[s.j] || '')) : [];
      if (!matches.length) matches = columns.filter(s => s[field]);
      if (!matches.length && field === 'gc') matches = columns.filter(s => s.code);
      return matches.length === 1 ? matches[0].j : -1;
    };
    const gcCol = pick('gc', HEAD_GC);
    const phoneCol = pick('phone', HEAD_PHONE, gcCol);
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
      if (cols.phoneCol >= 0 && !phone) return;
      rows.push({ line: r.lineNumber || i + 1, gc_code: gc, phone });
    });
    return rows;
  }
  // A code whose number is not written yet: nothing to save, and no mistake. The page only says how many there are.
  const unfilledRows = (grid, cols) => cols.gcCol < 0 || cols.phoneCol < 0 ? 0 :
    grid.filter((r, i) => !(cols.hasHeader && i === 0) && cellText(r[cols.gcCol]) && !cellText(r[cols.phoneCol])).length;

  function loadXlsx() {
    if (window.XLSX?.read) return Promise.resolve(window.XLSX);
    // Shared loader (gc-media): one download per page, retried after a failure.
    if (window.gcMedia?.loadXlsx) return window.gcMedia.loadXlsx();
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.integrity = 'sha384-EnyY0/GSHQGSxSgMwaIPzSESbqoOLSexfnSMN2AP+39Ckmn92stwABZynq1JyzdT';
      s.src = XLSX_SRC;
      s.async = true;
      s.onload = () => window.XLSX?.read ? resolve(window.XLSX) : reject(new Error('خوێنەری Excel ئامادە نەبوو.'));
      s.onerror = () => reject(new Error('خوێنەری Excel بار نەبوو؛ ئینتەرنێت بپشکنە.'));
      document.head.appendChild(s);
    });
  }

  // Quoted CSV fields can contain commas, doubled quotes and line breaks.
  // Never shift a contact into the phone column on a malformed record.
  function splitDelimited(text, delim = '') {
    const input = ascii(text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const grid = [];
    let row = [], cell = '', quoted = false, closed = false;
    let line = 1, start = 1;
    const invalid = () => { throw new Error(invitationText('csvError').replace('{line}', String(start))); };
    for (let i = 0; i <= input.length; i++) {
      const c = input[i] ?? '\n';
      if (quoted) {
        if (c === '"') {
          if (input[i + 1] === '"') { cell += '"'; i++; }
          else { quoted = false; closed = true; }
        } else {
          if (c === '\n') line++;
          cell += c;
        }
        continue;
      }
      if (!delim && /[,\t;]/.test(c)) delim = c;
      if (c === '\n' || c === delim) {
        row.push(cell.trim());
        cell = '';
        closed = false;
        if (c === '\n') {
          if (row.some(Boolean)) {
            if (grid.length && row.length !== grid[0].length) invalid();
            row.lineNumber = start;
            grid.push(row);
          }
          start = ++line;
          row = [];
        }
      } else if (c === '"') {
        if (closed || cell.trim()) invalid();
        quoted = true;
      } else if (closed) {
        if (!/\s/.test(c)) invalid();
      } else cell += c;
    }
    if (quoted) invalid();
    return grid;
  }

  async function readFile(file) {
    if (file.size > 15 * 1024 * 1024) throw new Error('فایلەکە زۆر گەورەیە (زیاتر لە 15MB).');
    if (/\.(xlsx|xlsm|xls|ods)$/i.test(file.name)) {
      const XLSX = await loadXlsx();
      const book = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false, cellStyles: false });
      return book.SheetNames.map((name) => {
        const sheet = book.Sheets[name];
        if (!sheet?.['!ref']) return { name, grid: [] };
        const range = XLSX.utils.decode_range(sheet['!ref']);
        range.e.c = Math.min(range.e.c, range.s.c + 39);
        const header = Array.from({ length: range.e.c - range.s.c + 1 }, (_, i) => String(i));
        // Named columns keep the original row number even after blank rows
        // are skipped. Staff can go straight back to the cell in Excel.
        const rows = XLSX.utils.sheet_to_json(sheet, { header, range, raw: true, defval: '', blankrows: false });
        const grid = rows.map(row => Object.assign(header.map(key => row[key]), { lineNumber: row.__rowNum__ + 1 }));
        return { name, grid, offset: range.s.c };
      });
    }
    return [{ name: file.name, grid: splitDelimited(await file.text()) }];
  }

  // ---------- ☎ phone import ----------
  const IMPORT_STATUS = {
    get multiple_values() { return [invitationText('multiple'), 'red']; },
    get ambiguous_gc() { return [invitationText('ambiguous'), 'red']; },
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
  const STATUS_ORDER = ['new', 'change', 'set', 'changed', 'different', 'same', 'not_found', 'ambiguous_gc', 'multiple_values', 'invalid_gc', 'invalid_phone', 'conflict', 'duplicate', 'changed_meanwhile', 'failed'];

  // Both tools contain private contact information. An old modal cannot outlive
  // its operator or accept the result of an earlier signed-in session.
  function watchOperator(m, localize, dispose) {
    const actor = window.gcStaffIdentity?.id;
    const client = window.gcSupabase || window.sb;
    const current = () => m.isConnected && isSuperAdmin() && actor && actor === window.gcStaffIdentity?.id &&
      client === (window.gcSupabase || window.sb) && !!document.getElementById('logoutBtn');
    const verify = () => { if (m.isConnected && !current()) closeModal(true); };
    const observer = new MutationObserver(verify);
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    window.addEventListener('gc:staff-verified', verify);
    window.addEventListener('gc:languagechange', localize);
    onDispose = () => {
      observer.disconnect();
      window.removeEventListener('gc:staff-verified', verify);
      window.removeEventListener('gc:languagechange', localize);
      dispose();
    };
    return current;
  }

  function renderPager(pager, page, total, size) {
    const start = page * size;
    pager.hidden = total <= size;
    pager.innerHTML = '<button type="button" class="btn" data-gco-page="-1"' + (!page ? ' disabled' : '') + '>' + invitationText('prev') + '</button>' +
      '<bdi dir="ltr" role="status">' + num(start + 1) + '–' + num(Math.min(start + size, total)) + ' / ' + num(total) + '</bdi>' +
      '<button type="button" class="btn" data-gco-page="1"' + (start + size >= total ? ' disabled' : '') + '>' + invitationText('next') + '</button>';
  }

  async function phoneRequest(rows, overwrite, current, preview = null) {
    const apply = !!preview;
    const result = await call('import_phones', { rows, overwrite, apply, review_id: preview?.review_id }, 90000, current);
    if (result?.ok !== true || result.applied !== apply || result.overwrite !== overwrite ||
        !/^[0-9a-f]{64}$/.test(result.review_id) || (apply && result.review_id !== preview.review_id) ||
        !result.summary || !Array.isArray(result.rows) || result.rows.length !== rows.length) throw new Error();
    const totals = new Map();
    const saved = new Map([['new', 'set'], ['change', 'changed']]);
    for (const [index, row] of result.rows.entries()) {
      const before = preview?.rows[index];
      if (!row || row.line !== rows[index].line || !Object.hasOwn(IMPORT_STATUS, row.status) ||
          (apply && (row.customer_id !== before.customer_id || row.gc_code !== before.gc_code || row.phone !== before.phone))) {
        throw new Error();
      }
      if (apply) {
        const target = saved.get(before.status);
        if (target ? ![target, 'failed', 'changed_meanwhile'].includes(row.status) : row.status !== before.status) throw new Error();
      } else if (['failed', 'changed_meanwhile', 'set', 'changed'].includes(row.status)) throw new Error();
      totals.set(row.status, (totals.get(row.status) || 0) + 1);
    }
    if (Object.keys(result.summary).length !== totals.size ||
        [...totals].some(([status, count]) => result.summary[status] !== count)) throw new Error();
    return result;
  }

  function openPhones() {
    if (!window.gcStaffIdentity?.id || !isSuperAdmin()) return;
    const P = { sheets: [], sheet: 0, cols: null, source: 'paste', result: null, filter: 'all',
      page: 0, revision: 0, reading: false, busy: false, saving: false };
    const m = openModal('هاوردەی ژمارەی مۆبایلی کڕیاران', 'کڕیاران · هاوردەی ژمارە',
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
        '<p class="muted gco-count" data-gco-read hidden></p>' +
        '<p class="muted gco-count" data-gco-unfilled hidden></p>' +
      '</section>' +
      '<section class="gco-result" data-gco-result aria-live="polite"></section>');

    const $ = (s) => m.querySelector(s);
    const paste = $('[data-gco-paste]');
    m.classList.add('gco-onboarding', 'gco-phones');
    let sent = null;
    let fileVersion = 0;
    const current = watchOperator(m, () => {
      if (current() && !P.saving) { updateCount(); drawResult(); }
    }, () => {
      fileVersion++;
      P.revision++;
      sent = P.result = P.cols = null;
      P.sheets = [];
      paste.value = '';
    });
    closeGuard = () => P.saving ? invitationText('phoneBusy') : '';
    const invalidate = () => {
      P.revision++;
      P.result = sent = null;
      $('[data-gco-result]').replaceChildren();
    };
    const setLocked = (lock) => {
      $('.gco-card').querySelectorAll('input,textarea,select,button').forEach(el => { el.disabled = lock; });
    };
    const reading = flag => {
      P.reading = flag;
      $('[data-gco-preview]').disabled = flag || P.busy;
    };

    // The rows of the list and, for a pasted table, the columns they were read from.
    const currentList = () => {
      if (P.source === 'file' && P.sheets.length && P.cols) {
        const grid = P.sheets[P.sheet].grid;
        return { rows: gridToRows(grid, P.cols), unfilled: unfilledRows(grid, P.cols) };
      }
      const text = paste.value;
      if (!text.trim()) return { rows: [] };
      // Mixed delimiters are common when typing a list. Only treat it as
      // a table when every nonempty line is tabular or quoted.
      if (text.includes('\t') && (text.includes('"') || text.split(/\r?\n/).every(l => !l.trim() || l.includes('\t')))) {
        const grid = splitDelimited(text, '\t');
        const cols = guessColumns(grid);
        if (cols.gcCol >= 0 && cols.phoneCol >= 0) return { rows: gridToRows(grid, cols), unfilled: unfilledRows(grid, cols), first: grid[cols.hasHeader ? 1 : 0] || [], cols };
      }
      return { rows: linesToRows(text) };
    };
    const updateCount = () => {
      const read = $('[data-gco-read]'), unfilled = $('[data-gco-unfilled]');
      read.hidden = unfilled.hidden = true;
      let list;
      try { list = currentList(); }
      catch (err) { $('[data-gco-count]').textContent = err.message; return; }
      const n = list.rows.length;
      if (list.unfilled) {
        unfilled.textContent = invitationText('unfilled').replace('{n}', num(list.unfilled));
        unfilled.hidden = false;
      }
      if (list.cols && n) {
        const column = (title, j) => '<span>' + title + '</span> <bdi translate="no">' + (j + 1) + ': ' + esc(cellText(list.first[j]).slice(0, 40)) + '</bdi>';
        read.innerHTML = column('ستوونی GC', list.cols.gcCol) + ' · ' + column('ستوونی مۆبایل', list.cols.phoneCol);
        read.hidden = false;
      }
      $('[data-gco-count]').textContent = n ? num(n) + ' دێڕ ئامادەیە' + (n > MAX_ROWS ? ' — زۆرترین ' + num(MAX_ROWS) + ' دێڕ لە یەک جاردا' : '') : '';
    };

    const drawColumns = () => {
      const box = $('[data-gco-columns]');
      if (P.source !== 'file' || !P.sheets.length) { box.hidden = true; box.innerHTML = ''; return; }
      const sheet = P.sheets[P.sheet];
      const cols = P.cols;
      const short = text => text.length > 12 ? text.slice(0, 11) + '…' : text;
      const label = (j) => {
        const head = cols.hasHeader ? cellText(cols.head[j]).replace(/[\u202a-\u202e\u2066-\u2069]/g, '') : '';
        return 'ستوونی ' + (j + 1 + (sheet.offset || 0)) + (head ? ' · ' + short(head) : '');
      };
      const showExamples = () => {
        const sample = sheet.grid[cols.hasHeader ? 1 : 0] || [];
        for (const select of box.querySelectorAll('[data-gco-col]')) {
          const el = select.parentElement.querySelector('[data-gco-example]') || document.createElement('bdi');
          el.dataset.gcoExample = select.dataset.gcoCol;
          el.dir = 'ltr';
          el.translate = false;
          el.textContent = cellText(sample[Number(select.value)]).slice(0, 40).replace(/[\u202a-\u202e\u2066-\u2069]/g, '');
          el.hidden = !el.textContent;
          if (!el.isConnected) select.after(el);
        }
      };
      const opts = (sel) => Array.from({ length: cols.width }, (_, j) => '<option value="' + j + '"' + (j === sel ? ' selected' : '') + '>' + esc(label(j)) + '</option>').join('');
      box.hidden = false;
      box.innerHTML =
        (P.sheets.length > 1 ? '<label><span>شیت</span><select class="field" data-gco-sheet>' + P.sheets.map((s, i) => '<option value="' + i + '"' + (i === P.sheet ? ' selected' : '') + '>' + esc(s.name) + ' (' + num(s.grid.length) + ')</option>').join('') + '</select></label>' : '') +
        '<label><span>ستوونی GC</span><select class="field" data-gco-col="gc"><option value="-1">—</option>' + opts(cols.gcCol) + '</select></label>' +
        '<label><span>ستوونی مۆبایل</span><select class="field" data-gco-col="phone"><option value="-1">—</option>' + opts(cols.phoneCol) + '</select></label>' +
        '<label class="gco-check"><input type="checkbox" data-gco-header' + (cols.hasHeader ? ' checked' : '') + '> دێڕی یەکەم ناونیشانە</label>' +
        (cols.gcCol < 0 || cols.phoneCol < 0 ? '<p class="gco-warn" role="alert">ستوونی GC یان مۆبایل نەدۆزرایەوە؛ بە دەست هەڵیبژێرە.</p>' : '');
      showExamples();
      box.querySelector('[data-gco-sheet]')?.addEventListener('change', (e) => {
        invalidate();
        P.sheet = Number(e.target.value);
        P.cols = guessColumns(P.sheets[P.sheet].grid);
        drawColumns(); updateCount();
      });
      box.querySelectorAll('[data-gco-col]').forEach((sel) => sel.addEventListener('change', () => {
        invalidate();
        P.cols[sel.dataset.gcoCol === 'gc' ? 'gcCol' : 'phoneCol'] = Number(sel.value);
        showExamples(); updateCount();
      }));
      box.querySelector('[data-gco-header]').addEventListener('change', (e) => { invalidate(); P.cols.hasHeader = e.target.checked; drawColumns(); updateCount(); });
    };

    $('[data-gco-file]').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file || !current() || P.saving) return;
      invalidate();
      const version = ++fileVersion;
      reading(true);
      P.sheets = []; P.source = 'paste'; P.cols = null;
      drawColumns(); updateCount();
      $('[data-gco-file-name]').textContent = 'خوێندنەوەی ' + file.name + '…';
      try {
        const sheets = (await readFile(file)).filter((s) => s.grid.length);
        if (!current() || fileVersion !== version) return;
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
        if (!current() || fileVersion !== version) return;
        P.sheets = []; P.source = 'paste';
        $('[data-gco-file-name]').textContent = 'هیچ فایلێک هەڵنەبژێردراوە';
        drawColumns(); updateCount();
        toast(err?.message || 'فایلەکە نەخوێندرایەوە.', 'bad');
      } finally {
        if (current() && fileVersion === version) reading(false);
      }
    });
    paste.addEventListener('input', () => {
      if (!current() || P.saving) return;
      invalidate();
      fileVersion++;
      if (P.reading || (paste.value.trim() && P.source === 'file')) {
        reading(false);
        P.source = 'paste'; P.sheets = [];
        $('[data-gco-file-name]').textContent = 'هیچ فایلێک هەڵنەبژێردراوە';
        drawColumns();
      }
      updateCount();
    });

    const drawResult = (scroll = false) => {
      const box = $('[data-gco-result]');
      const r = P.result;
      if (!r) { box.innerHTML = ''; return; }
      const sum = r.summary || {};
      const todo = (sum.new || 0) + (sum.change || 0);
      const shared = r.rows.filter(x => x.shared_with?.length);
      const rows = P.filter === 'all' ? r.rows : P.filter === 'shared' ? shared : r.rows.filter(x => x.status === P.filter);
      const start = P.page * PHONE_PAGE;
      const sharedChip = shared.length ? '<button type="button" class="gco-chip is-warn' + (P.filter === 'shared' ? ' is-on' : '') +
        '" data-gco-filter="shared" aria-pressed="' + (P.filter === 'shared') + '">' + invitationText('shared') + ' <b>' + num(shared.length) + '</b></button>' : '';
      const chips = STATUS_ORDER.filter((s) => sum[s]).map((s) =>
        '<button type="button" class="gco-chip is-' + (IMPORT_STATUS[s][1] || 'plain') + (P.filter === s ? ' is-on' : '') + '" data-gco-filter="' + s + '" aria-pressed="' + (P.filter === s) + '">' + esc(IMPORT_STATUS[s][0]) + ' <b>' + num(sum[s]) + '</b></button>').join('');
      box.innerHTML =
        '<div class="gco-card">' +
          '<div class="gco-result-head"><h3>' + (r.applied ? 'ئەنجامی پاشەکەوتکردن' : 'پێشبینین — هێشتا هیچ شتێک پاشەکەوت نەکراوە') + '</h3>' +
          (r.applied
            ? '<button type="button" class="btn primary" data-gco-to-accounts>هەژمار بۆ کڕیاران</button>'
            : '<button type="button" class="btn primary" data-gco-apply' + (todo ? '' : ' disabled') + '>پاشەکەوتکردنی ' + num(todo) + ' ژمارە</button>') +
          '</div>' +
          '<div class="gco-chips"><button type="button" class="gco-chip' + (P.filter === 'all' ? ' is-on' : '') + '" data-gco-filter="all" aria-pressed="' + (P.filter === 'all') + '">هەموو <b>' + num(r.rows.length) + '</b></button>' + sharedChip + chips + '</div>' +
          (!r.applied && sum.different && !r.overwrite ? '<p class="gco-note">' + num(sum.different) + ' کڕیار ژمارەیەکی تریان هەیە؛ بۆ گۆڕینیان، خانەی «بە ژمارەی نوێ بیگۆڕە» نیشان بکە و دووبارە پشکنین بکە.</p>' : '') +
          '<div class="gco-pages" data-gco-pages></div>' +
          '<div class="gco-list" role="list">' +
            rows.slice(start, start + PHONE_PAGE).map((x) => {
              const st = IMPORT_STATUS[x.status] || [x.status, ''];
              return '<div class="gco-row" role="listitem">' +
                '<span class="gco-line mono">' + esc(x.line) + '</span>' +
                '<span class="gco-who"><b>' + ltr(x.gc_code || '—') + '</b><small><span translate="no">' + esc(x.name || '') + '</span>' + (x.inactive ? ' · ناچالاک' : '') + '</small></span>' +
                '<span class="gco-phone">' + ltr(x.phone || '—') + (!r.applied && x.current_phone && x.current_phone !== x.phone ? '<small>ئێستا: ' + ltr(x.current_phone) + '</small>' : '') + '</span>' +
                '<span class="gco-state"><span class="pill ' + st[1] + '">' + esc(st[0]) + '</span>' +
                (x.separate_whatsapp ? '<small class="gco-shared">' + invitationText('preferred') + '</small>' : '') +
                (x.shared_with?.length ? '<small class="gco-shared">هەمان ژمارە لای: ' + x.shared_with.map((g) => ltr(g)).join('، ') + '</small>' : '') + '</span>' +
              '</div>';
            }).join('') +
          '</div>' +
          '</div>';
      const pager = box.querySelector('[data-gco-pages]');
      renderPager(pager, P.page, rows.length, PHONE_PAGE);
      pager.querySelectorAll('[data-gco-page]').forEach(b => b.addEventListener('click', () => {
        if (P.busy || !current()) return;
        P.page += Number(b.dataset.gcoPage);
        drawResult(true);
      }));
      if (scroll) box.scrollIntoView({ block: 'start', behavior: 'instant' });
      box.querySelectorAll('[data-gco-filter]').forEach((b) => b.addEventListener('click', () => {
        if (P.busy || !current()) return;
        P.page = 0; P.filter = b.dataset.gcoFilter; drawResult(true);
      }));
      box.querySelector('[data-gco-apply]')?.addEventListener('click', () => run(true));
      box.querySelector('[data-gco-to-accounts]')?.addEventListener('click', () => openAccounts());
    };

    async function run(apply) {
      if (P.busy || P.reading || !current()) return;
      let rows;
      try { rows = currentList().rows; }
      catch (err) { invalidate(); toast(err.message, 'bad'); return; }
      const overwrite = $('[data-gco-overwrite]').checked;
      if (apply && (!sent || sent.overwrite !== overwrite || sent.source !== JSON.stringify(rows))) {
        invalidate();
        toast(invitationText('phoneAgain'), 'bad');
        return;
      }
      if (!rows.length) { toast('هیچ دێڕێک نییە؛ فایل هەڵبژێرە یان لیستەکە بنووسە.', 'bad'); return; }
      if (rows.length > MAX_ROWS) { toast('زۆرترین ' + num(MAX_ROWS) + ' دێڕ لە یەک جاردا؛ لیستەکە بەش بکە.', 'bad'); return; }
      const check = sent?.preview;
      if (apply) {
        const shared = check.rows.filter(x => x.shared_with?.length && ['new', 'change'].includes(x.status)).length;
        const totals = invitationText('phoneTotals').replace('{add}', num(check.summary.new))
          .replace('{replace}', num(check.summary.change)).replace('{shared}', num(shared));
        if (!window.confirm(invitationText('phoneConfirm') + '\n\n' + totals) || !current()) return;
      }
      const revision = P.revision;
      const valid = () => current() && revision === P.revision;
      P.busy = true;
      P.saving = apply;
      sent = null;
      const btn = $(apply ? '[data-gco-apply]' : '[data-gco-preview]');
      const label = btn?.textContent;
      if (apply) setLocked(true);
      else { P.result = null; drawResult(); }
      if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); btn.textContent = uiText(apply ? 'پاشەکەوتکردن…' : 'پشکنین…'); }
      try {
        const result = await phoneRequest(rows, overwrite, valid, apply ? check : null);
        if (!valid()) return;
        if (!apply) sent = { source: JSON.stringify(rows), overwrite, preview: result };
        P.result = result;
        P.filter = 'all';
        P.page = 0;
        drawResult(true);
        if (apply) {
          const s = result.summary;
          const issue = s.failed || s.changed_meanwhile;
          toast(issue ? invitationText('phoneIssue') : num((s.set || 0) + (s.changed || 0)) + ' ژمارە پاشەکەوت کرا', issue ? 'bad' : 'ok');
        }
      } catch (err) {
        if (!valid()) return;
        invalidate();
        toast(invitationText(err?.status === 409 ? 'phoneAgain' : apply ? 'phoneUnconfirmed' : 'phoneRead'), 'bad');
      } finally {
        P.busy = P.saving = false;
        if (apply) {
          setLocked(false);
          window.dispatchEvent(new CustomEvent('gc:accounts-changed'));
        }
        if (btn?.isConnected) { btn.disabled = false; btn.removeAttribute('aria-busy'); btn.textContent = label; }
        $('[data-gco-preview]').disabled = P.reading;
      }
    }
    $('[data-gco-preview]').addEventListener('click', () => run(false));
    $('[data-gco-overwrite]').addEventListener('change', invalidate);
  }

  // ---------- ✉ invites ----------
  const INVITE_FILTERS = [
    ['ready', 'ئامادە بۆ بانگهێشت'],
    ['session', 'بەستەری ئێستا'],
    ['invited', 'چاوەڕێی چالاککردن'],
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
    if (!c.gc_code) return 'no_gc';
    if (c.shared_phone) return 'shared';
    if (c.invite?.open && Date.parse(c.invite.expires_at) > Date.now()) return 'invited';
    if (c.invite) return Date.parse(c.invite.expires_at) <= Date.now() ? 'expired' : 'closed';
    if (c.has_account) return 'account';
    return 'ready';
  }
  const canInvite = (c) => c.is_active && c.phone && c.gc_code && !c.invite?.activated_at;

  function inviteMessage(x) {
    const day = new Date(x.expires_at).toLocaleDateString('en-GB', { timeZone: 'Asia/Baghdad' });
    const fill = (text, value) => uiText(text).replace('{0}', () => value);
    return [
      x.name ? fill('سڵاو {0}،', x.name) : uiText('سڵاو،'),
      ...(x.renewed ? [uiText('ئەم بەستەرەی Globall Cloud بکەرەوە و وشەی نهێنیی نوێ دابنێ:')] : [
        uiText('لە هەژماری Globall Cloud وێنە، تراک‌نەمبەر، دۆخی گەیشتنی پارچەکان و حیسابەکەت ببینە.'),
        '',
        uiText('ئەم بەستەرە بکەرەوە و وشەی نهێنیی خۆت دابنێ:'),
      ]),
      x.link,
      '',
      fill('کۆدی تۆ: {0}', x.gc_code),
      fill('بەستەرەکە تا {0} کار دەکات و تەنها بۆ تۆیە.', day),
    ].join('\n');
  }
  const waUrl = (x) => 'https://wa.me/' + String(x.phone || '').replace(/\D/g, '') + '?text=' + encodeURIComponent(inviteMessage(x));

  // Opening another application cannot prove that a message was sent. The address is
  // built only for this click, so that the link never stands in the page.
  function handToWhatsapp(shell, link) {
    if (Date.parse(link.expires_at) <= Date.now()) { toast(invitationText('failure'), 'bad'); return false; }
    const holder = document.createElement('template');
    holder.innerHTML = '<a target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer"></a>';
    const a = holder.content.firstElementChild;
    a.href = waUrl(link);
    a.hidden = true;
    shell.appendChild(a);
    try { a.click(); } finally { a.remove(); }
    return true;
  }

  // Links made since this page was opened. The server keeps only their hashes: a link that
  // is lost here can only be replaced. They outlive a closed window, never another sign-in.
  let made = { actor: undefined, links: new Map(), busy: '' };
  function madeBy(actor) {
    if (made.actor !== actor) made = { actor, links: new Map(), busy: '' };
    return made;
  }
  const forgetOthers = () => { madeBy(window.gcStaffIdentity?.id); };
  window.addEventListener('gc:staff-verified', forgetOthers);
  // The link of this customer, while the server still counts it as the open one. It was made
  // for one number and one code: a corrected customer needs a new one.
  function keptLink(c) {
    const link = made.links.get(c.id);
    return link && link.phone === c.phone && link.gc_code === c.gc_code &&
      c.invite?.open && Date.parse(link.expires_at) > Date.now() &&
      Date.parse(link.expires_at) === Date.parse(c.invite.expires_at) ? link : null;
  }

  // What was on the screen when the link was asked for. The server refuses it when it changed.
  const reviewOf = (c) => ({
    id: c.id, gc_code: c.gc_code, phone: c.phone, has_account: c.has_account,
    last_link_at: c.invite?.last_sent_at ?? null,
  });

  // The link in the server's answer, only when it is for exactly this customer and number.
  function takeLink(c, results, store, renewed = false) {
    const own = (Array.isArray(results) ? results : []).filter(r => r?.id === c.id);
    const r = own.length === 1 ? own[0] : null;
    if (r?.status !== 'invited') return { status: r?.status, reason: r?.reason };
    if (r.gc_code !== c.gc_code || r.phone !== c.phone ||
        !/^https:\/\/globallcloud\.com\/#activate=[A-Za-z0-9_-]{43}$/.test(r.link) ||
        !(Date.parse(r.expires_at) > Date.now())) return { reason: 'recipient_changed' };
    const link = { link: r.link, expires_at: r.expires_at, phone: r.phone, gc_code: r.gc_code, name: r.name, renewed, opened: false, sent: false };
    store.links.set(c.id, link);
    c.has_account = true;
    c.invite = { links: (c.invite?.links || 0) + 1, last_sent_at: new Date().toISOString(), expires_at: r.expires_at, open: true };
    return { link };
  }

  // One search for both lists: the exact code, or a part of the code, the name or the number.
  function finder(text) {
    const q = ascii(text).trim().toLowerCase();
    const gc = /^gc[\s-]*(\d+)$/.exec(q);
    // The same number however it is written: 0750…, 750…, +964 750…, 00964 0750…, also of the Emirates.
    const local = (value) => value.replace(/\D/g, '').replace(/^(?:00)?(?:964|971)0?|^0(?=[1-9])/, '');
    const digits = local(q);
    return (c) => !q || (gc ? c.gc_code === 'GC-' + gc[1]
      : String(c.gc_code || '').toLowerCase().includes(q) || String(c.name || '').toLowerCase().includes(q) ||
        (digits.length >= 3 && local(String(c.phone || c.raw_phone || '')).includes(digits)));
  }

  const inviteWords = {
    groupAll:['هەموویان','الكل','Everyone'],
    groupNew:['یەکەم بەستەر','أول رابط','First link'],
    groupFollow:['بەدواداچوون','متابعة','Follow up'],
    groupCheck:['پشکنینی ژمارە','مراجعة الرقم','Check contact'],
    groupStart:['پشکنینی {n} لە {total} کڕیاری ئامادە','مراجعة {n} من أصل {total} جاهزين','Review {n} of {total} ready'],
    groupSelected:['گەڕان لە کڕیارانی هەڵبژێردراو','ابحث ضمن العملاء المحددين','Search this selection'],
    groupHint:['تەنها کڕیارانی بە کاڵا و ژمارەی جیاواز کە هەموو وێنەکانی وەرگرتنیان بە پارچەوە بەستراون. هەر بەستەرێک بە جیا بۆ خاوەنەکەی بنێرە.',
      'عملاء لديهم بضاعة ورقم مستقل وكل صور الاستلام مرتبطة بطرودهم. أرسل الرابط لكل عميل على انفراد.',
      'Customers with current goods, an unshared number and all origin photos matched to parcels. Send each link privately.'],
    groupConsent:['کۆد و ژمارەکەت پشکنیوە و کڕیار ڕازییە بەستەری تایبەتی بۆ دروست بکرێت؟',
      'هل تحققت من الرمز والرقم ووافق العميل على إنشاء رابط خاص به؟',
      'Have you checked the code and phone number and confirmed the customer wants a private link?'],
    groupChanged:['دۆخی کڕیارەکە گۆڕاوە. لیستەکە نوێ بکەرەوە.','تغيرت حالة العميل. حدّث القائمة.','Customer status changed. Refresh this list.'],
    groupEmpty:['لەم بەشەدا هیچ کڕیارێک نییە.','لا يوجد عملاء في هذا القسم.','No customers in this section.'],
    groupCount:['کڕیارانی بە کاڵا کە هێشتا هەژماریان بەکار نەهێناوە','عملاء لديهم بضاعة ولم يستخدموا حساباتهم بعد','Customers with goods who have not used their accounts'],
    groupReload:['نوێکردنەوە','تحديث','Refresh'],
    groupSaved:['هەژمار دروست کراوە و هێشتا بەکار نەهاتووە.','أُنشئ الحساب ولم يُستخدم بعد.','Account created but not yet used.'],
    groupPhotos:['وێنەی وەرگرتن بە تراکەوە','صور الاستلام المرتبطة بالتتبع','Origin photos matched'],
    groupMissing:['پشکنینی وێنەکان بەردەست نییە.','تعذّر التحقق من الصور.','Photo check unavailable.'],
    readyPage: ['هەڵبژاردنی لاپەڕە', 'تحديد الصفحة', 'Select page'],
    readyNone: ['لابردنی هەڵبژاردن', 'إلغاء تحديد الصفحة', 'Deselect page'],
    smallGroup: ['تا 5 کڕیار', 'حتى 5 عملاء', 'Up to 5 customers'],
    fullList: ['گەڕانەوە بۆ لیست', 'العودة إلى القائمة', 'Back to list'],
    pickSmall: ['تا 5 کڕیار هەڵبژێرە کە ڕازین بانگهێشت بکرێن. تەنها کڕیاری بێ هەژمار و بێ بەستەری پێشوو دەردەکەوێت.',
      'اختر حتى 5 عملاء وافقوا على الدعوة. تظهر فقط الأسماء التي ليس لها حساب أو رابط سابق.',
      'Choose up to 5 customers who agreed to an invitation. Only customers without an account or a previous link appear.'],
    confirmSmall: ['کۆدی GC و ژمارەکە بپشکنە. بۆ هەر کڕیارێک ڕەزامەندییەکەی پشتڕاست بکەرەوە. ئەم نیشانانە تەنها لەم پەنجەرەیەدا دەمێننەوە.',
      'راجع رمز GC والرقم وأكّد موافقة كل عميل. تبقى هذه العلامات في هذه النافذة فقط.',
      'Check each GC code and number, then confirm consent for each customer. These checks last only in this window.'],
    confirmed: ['کڕیار ڕازییە بانگهێشت بۆ ئەم ژمارەیە بنێردرێت.',
      'وافق العميل على استلام الدعوة على هذا الرقم.', 'This customer agreed to receive an invite at this number.'],
    createSmall: ['دروستکردنی هەژمار و بەستەر', 'إنشاء الحسابات والروابط', 'Create accounts and links'],
    askSmall: ['هەژمار و بەستەری ڕاستەقینە دروست دەکرێت. نامەی واتساپ خۆکارانە نانێردرێت.',
      'سيتم إنشاء حسابات وروابط فعلية. لن تُرسل رسائل واتساب تلقائياً.',
      'This creates real accounts and links. WhatsApp messages are sent manually.'],
    refreshLinks: ['نوێکردنەوەی دۆخ', 'تحديث الحالة', 'Refresh status'],
    refreshingLinks: ['دۆخەکان دەپشکنرێن…', 'جارٍ التحقق من الحالات…', 'Checking status…'],
    failedLinks: ['نوێکردنەوە سەرکەوتوو نەبوو. دۆخی پێشووت پیشان دەدرێت. دووبارە هەوڵ بدە.',
      'تعذر التحديث. تظهر الحالات السابقة. أعد المحاولة.',
      'Refresh failed. The list still shows the previous status. Try again.'],
    pendingHint: ['ئەو بەستەرانەی زووتر بەسەردەچن لە سەرەوەن. ئەمە نیشان نادات نامەکە گەیشتووە. بەستەری نوێ کۆنەکە هەڵدەوەشێنێتەوە.',
      'تظهر الروابط الأقرب لانتهاء الصلاحية أولاً. لا تثبت هذه القائمة وصول الرسائل. إنشاء رابط جديد يلغي السابق.',
      'The earliest expiry comes first. This list cannot confirm delivery. Creating a new link cancels the previous one.'],
    expires: ['بەسەردەچێت', 'ينتهي في', 'Expires'],
    closed: ['بەستەر بەردەست نییە', 'الرابط غير متاح', 'Link unavailable'],
    baghdad: ['بە کاتی بەغدا', 'بتوقيت بغداد', 'Baghdad time'],
    checked: ['پشکنین', 'آخر تحقق', 'Checked'],
    newlyActive: ['چالاککراوی نوێ', 'تفعيلات جديدة', 'New activations'],
    waiting: ['چاوەڕێی چالاککردن', 'بانتظار التفعيل', 'Pending activation'],
    soon: ['کەمتر لە 24 کاتژمێر ماوە', 'بقي أقل من 24 ساعة', 'Less than 24 hours left'],
    phoneAgain: ['لیست یان زانیاریی کڕیار گۆڕاوە. دووبارە پشکنینی لیست بکە.', 'تغيّرت القائمة أو بيانات العميل. راجع القائمة مرة أخرى.', 'The list or customer details changed. Review the list again.'],
    phoneRead: ['پشکنین تەواو نەبوو. پەڕەکە نوێ بکەرەوە و لیستەکە دووبارە بپشکنە.', 'لم تكتمل المراجعة. حدّث الصفحة وراجع القائمة مرة أخرى.', 'Review incomplete. Refresh the page and review the list again.'],
    phoneUnconfirmed: ['پاشەکەوتکردن پشتڕاست نەکرایەوە. پێش هەوڵدانەوە ژمارەکان بپشکنە.', 'تعذر تأكيد الحفظ. راجع الأرقام قبل المحاولة مجددًا.', 'Save unconfirmed. Review the numbers before trying again.'],
    phoneBusy: ['پاشەکەوتکردن بەردەوامە. بە داخستن ئەنجامەکە نابینیت. دایبخەیت؟', 'الحفظ جارٍ. لن ترى النتيجة عند الإغلاق. هل تريد الإغلاق؟', 'Saving is in progress. Closing hides the result. Close anyway?'],
    csvError: ['لە دێڕی {line} ژمارەی ستوونەکان و نیشانەکانی دەق ("…") بپشکنە.', 'راجع علامات الاقتباس وعدد الأعمدة في السطر {line}.', 'Check the quotation marks and number of columns on line {line}.'],
    multiple: ['یەک کۆد و یەک ژمارە لە هەر دێڕێک بنووسە', 'اكتب رمزًا واحدًا ورقمًا واحدًا في كل سطر', 'Use one code and one number per line'],
    ambiguous: ['کۆد بۆ زیاتر لە کڕیارێکە', 'الرمز يطابق أكثر من عميل', 'Code matches multiple customers'],
    preferred: ['ژمارەی واتساپ جیاوازە و ناگۆڕێت.', 'رقم واتساب مختلف وسيبقى كما هو.', 'The separate WhatsApp number stays unchanged.'],
    phoneConfirm: ['هەموو ژمارە پشکنراوە گونجاوەکان پاشەکەوت بکرێن؟', 'حفظ كل الأرقام الصالحة في القائمة المراجَعة؟', 'Save all eligible numbers in the reviewed list?'],
    phoneTotals: ['نوێ {add}، گۆڕین {replace}، ڕیز بە ژمارەی هاوبەش {shared}', 'جديد {add}، استبدال {replace}، صفوف برقم مشترك {shared}', 'New {add}, replacements {replace}, rows with shared numbers {shared}'],
    unfilled: ['{n} دێڕ ژمارەی تێدا نەنووسراوە و وەرناگیرێت.', 'عدد الصفوف بلا رقم: {n}. لن تُقرأ.', 'Rows without a number: {n}. They are left out.'],
    phoneIssue: ['هەندێک ژمارە پاشەکەوت نەکران. ئەنجامەکان بپشکنە.', 'لم تُحفظ بعض الأرقام. راجع النتائج.', 'Some numbers were not saved. Check the results.'],
    status: ['دۆخی بانگهێشت', 'حالة الدعوة', 'Invitation status'],
    check: ['پێویستی بە پشکنینە', 'بحاجة إلى مراجعة', 'Needs review'],
    shared: ['ژمارەی هاوبەش', 'رقم مشترك', 'Shared number'],
    sharedHint: ['ئەم ژمارەیە لای چەند کڕیارێکە. وەرگر بپشکنە و بە تەنها هەڵیبژێرە.',
      'الرقم مسجل لأكثر من عميل. تحقق من المستلم واختره بمفرده.',
      'Several customers share this number. Verify the recipient and select them individually.'],
    no_gc: ['کۆدی GC نییە', 'رمز GC مفقود', 'Missing GC code'],
    selectPage: ['هەڵبژاردنی ئامادەکانی ئەم لاپەڕەیە', 'تحديد الجاهزين في هذه الصفحة', 'Select ready customers on this page'],
    deselectPage: ['لابردنی هەڵبژاردنی ئەم لاپەڕەیە', 'إلغاء تحديد هذه الصفحة', 'Deselect this page'],
    review: ['پشکنینی هەڵبژێردراوەکان', 'مراجعة المحددين', 'Review selection'],
    clear: ['لابردنی هەڵبژاردن', 'إلغاء التحديد', 'Clear selection'],
    edit: ['گۆڕینی هەڵبژاردن', 'تعديل التحديد', 'Edit selection'],
    reviewHint: ['پێش دروستکردنی بەستەر، کۆدی GC و ژمارەی هەر کڕیارێک بپشکنە و دڵنیا بە کە ڕازییە بانگهێشت بکرێت.',
      'تحقق من رمز GC ورقم الهاتف وموافقة كل عميل قبل إنشاء الروابط.',
      'Check each GC code, phone number and customer’s consent before creating links.'],
    lifetime: ['بەستەری یەکجارە بۆ {n} ڕۆژ.', 'رابط لمرة واحدة صالح لمدة {n} يوماً.', 'Single-use link valid for {n} days.'],
    readyHint: ['تەنها کڕیارانی ئامادەی ئەم لاپەڕەیە بەکۆمەڵ هەڵدەبژێردرێن. هیچ نامەیەک خۆکارانە نانێردرێت.',
      'التحديد الجماعي يشمل الجاهزين في هذه الصفحة فقط. لا تُرسل الرسائل تلقائياً.',
      'Bulk selection includes only ready customers on this page. Messages are sent manually.'],
    next: ['دواتر', 'التالي', 'Next'],
    prev: ['پێشوو', 'السابق', 'Previous'],
    open: ['کردنەوەی واتساپ', 'فتح واتساب', 'Open WhatsApp'],
    mark: ['نامەکەم نارد', 'أرسلت الرسالة', 'I sent it'],
    undo: ['ناردنم پشتڕاست کردەوە · هەڵوەشاندنەوە', 'أكدت الإرسال · تراجع', 'Marked sent · Undo'],
    confirm: ['دوای ناردنی نامەکە لە واتساپ، لێرە «نامەکەم نارد» دابگرە. بەستەرەکان و نیشانەکان تا نوێکردنەوەی پەڕەکە دەمێننەوە.',
      'بعد الإرسال في واتساب اضغط «أرسلت الرسالة» هنا. تبقى الروابط والعلامات حتى تحديث الصفحة.',
      'After sending in WhatsApp, choose “I sent it” here. Links and marks stay until the page is reloaded.'],
    created: ['بەستەری ئامادە', 'روابط جاهزة', 'Links ready'],
    left: ['ناردن پشتڕاست نەکراوەتەوە', 'لم تؤكد الإرسال', 'Sending unconfirmed'],
    busy: ['هێشتا بەستەر دروست دەکرێت. بە داخستن ئەوانەی ماون دروست ناکرێن. دایبخەیت؟',
      'ما زال إنشاء الروابط مستمراً. عند الإغلاق لن تُنشأ الروابط المتبقية. هل تريد الإغلاق؟',
      'Links are still being made. If you close now, the remaining ones will not be made. Close this window?'],
    changed: ['زانیاریی وەرگر گۆڕاوە. لیستەکە دووبارە بکەرەوە و بپشکنە.',
      'تغيرت بيانات المستلم. أعد فتح القائمة وتحقق منها.', 'Recipient details changed. Reopen the list and check again.'],
    failure: ['بەستەرەکە پشتڕاست نەکرایەوە. پێش هەوڵدانەوە لیستەکە دووبارە بکەرەوە.',
      'تعذر تأكيد الرابط. أعد فتح القائمة قبل المحاولة مجدداً.', 'Link unconfirmed. Reopen the list before retrying.'],
    existing: ['بۆ ئەم کڕیارانە هەژمار یان بەستەری پێشوو هەیە. بەستەری نوێ جێگەی کۆنەکە دەگرێتەوە.',
      'لدى هؤلاء العملاء حساب أو رابط سابق. سيحل الرابط الجديد محل القديم.',
      'These customers already have an account or invitation. A new link replaces the old one.'],
    sharedConfirm: ['ئەم ژمارەیە هاوبەشە. دڵنیایت خاوەن ژمارەکە ڕێگەی هەیە بچێتە ناو ئەم هەژمارە؟',
      'هذا رقم مشترك. هل تحققت من أن صاحب الرقم مخوّل بدخول هذا الحساب؟',
      'This is a shared number. Have you verified that its owner may access this account?'],
    ask: ['بەستەر بۆ کڕیارە هەڵبژێردراوەکان دروست بکرێت؟', 'إنشاء روابط للعملاء المحددين؟', 'Create links for these customers?'],
  };
  const invitationText = key => inviteWords[key][{ ckb: 0, ar: 1, en: 2 }[window.GCLocale?.lang] ?? 0];

  // A second check for the phone editor and consoles updated before the server.
  // The server also compares both directory phone fields before issuing links.
  function locateSharedNumbers(customers) {
    const owners = new Set(), shared = new Set();
    for (const c of customers) {
      if (!c.phone) continue;
      if (owners.has(c.phone) || c.shared_phone) shared.add(c.phone);
      owners.add(c.phone);
    }
    for (const c of customers) c.shared_phone = shared.has(c.phone);
  }

  // Save the number of one customer after the server's preview of it. A number that changed
  // meanwhile is never overwritten. Null when the window has moved on.
  async function savePhone(c, value, fresh, open) {
    let applying = false;
    try {
      const rows = [{ line: 1, gc_code: c.gc_code, phone: value }];
      const preview = await phoneRequest(rows, true, fresh);
      if (!fresh()) return null;
      const match = preview.rows[0];
      if (match.status === 'invalid_phone') return { problem: uiText(IMPORT_STATUS.invalid_phone[0]) };
      if (match.customer_id !== c.id || match.inactive || match.gc_code !== c.gc_code ||
          match.separate_whatsapp || (match.current_phone ?? '').trim() !== (c.raw_phone ?? '').trim() ||
          !['new', 'change', 'same'].includes(match.status)) return { problem: invitationText('changed') };
      applying = match.status !== 'same';
      const res = applying ? await phoneRequest(rows, true, fresh, preview) : preview;
      if (!open()) return null;
      const row = res.rows[0];
      if (!['set', 'changed', 'same'].includes(row.status)) {
        return { problem: invitationText(row.status === 'changed_meanwhile' ? 'changed' : 'phoneIssue') };
      }
      c.phone = c.raw_phone = row.phone;
      c.shared_phone = !!row.shared_with?.length;
      return { saved: 'ژمارەی ' + c.gc_code + ' پاشەکەوت کرا' +
        (row.shared_with?.length ? ' · هەمان ژمارە لای ' + row.shared_with.join('، ') + ' یش هەیە' : '') };
    } catch (err) {
      return open() ? { problem: invitationText(err?.status === 409 ? 'changed' : applying ? 'phoneUnconfirmed' : 'phoneRead') } : null;
    }
  }

  async function openInvites() {
    const actorId = window.gcStaffIdentity?.id;
    if (!actorId || !isSuperAdmin()) return;
    const say = invitationText;
    const store = madeBy(actorId);
    const I = { customers: [], links: new Map(), sent: new Set(), blocked: new Set(), selected: new Set(), filter: 'ready',
      page: 0, q: '', reviewing: false, busy: false, days: 30, errors: [],
      small: false, confirmed: new Set(), refreshing: false, stale: false, activated: null };
    const m = openModal('بانگهێشتی کڕیاران بۆ پۆرتاڵ', 'کڕیاران · بانگهێشتی پۆرتاڵ',
      '<div class="gco-loading" data-gco-body><span class="gco-spinner" aria-hidden="true"></span> بارکردنی لیستی کڕیاران…</div>');
    const body = m.querySelector('[data-gco-body]');
    m.classList.add('gco-onboarding');
    const current = watchOperator(m, () => {
      if (current() && body.querySelector('[data-gco-list]')) drawAll();
    }, () => {
      I.links.clear();
      I.confirmed.clear();
      I.selected.clear();
      I.customers = [];
    });
    closeGuard = () => I.busy ? say('busy') : '';

    // Refresh the customer list without requesting or replacing any links. A link made
    // since the page was opened stays here for as long as the server counts it as open.
    const readInvites = async () => {
      const res = await call('invites', {}, 60000, current);
      if (!current()) return;
      if (!Array.isArray(res.customers) || res.customers.some(c => !c?.id) ||
          new Set(res.customers.map(c => c.id)).size !== res.customers.length) throw new Error(say('failedLinks'));
      locateSharedNumbers(res.customers);
      I.customers = res.customers;
      I.links.clear();
      I.sent.clear();
      for (const c of I.customers) {
        const link = keptLink(c);
        if (link) I.links.set(c.id, link);
        if (link?.sent) I.sent.add(c.id);
      }
      I.days = res.expires_in_days || 30;
      I.checkedAt = Date.now();
    };
    try {
      await readInvites();
    } catch (err) {
      if (!current()) return;
      body.className = 'gco-card';
      body.innerHTML = '<p class="gco-warn" role="alert">' + esc(err?.message || 'لیستی کڕیاران بار نەبوو.') + '</p>';
      return;
    }
    if (!current()) return;
    // Links that nobody handed over yet come first.
    if ([...I.links.values()].some(link => !link.opened && !link.sent)) I.filter = 'session';
    body.className = 'gco-invites';
    body.innerHTML =
      '<p class="gco-lead" data-gco-hint></p>' +
      '<div class="gco-chips" data-gco-chips></div>' +
      '<label class="gco-status" data-gco-status translate="no"><span></span><select class="field" data-gco-categories></select></label>' +
      '<div class="gco-toolbar" data-gco-tools>' +
        '<input class="field" type="search" data-gco-q placeholder="گەڕان بە GC / ناو / ژمارە" aria-label="گەڕان بە کڕیار" autocomplete="off" dir="auto">' +
        '<button type="button" class="btn" data-gco-small aria-pressed="false" hidden></button>' +
        '<button type="button" class="btn" data-gco-select></button>' +
        '<button type="button" class="btn" data-gco-link-refresh hidden></button>' +
      '</div>' +
      '<div class="gco-link-status" data-gco-link-status role="status" translate="no" hidden></div>' +
      '<div class="gco-review" data-gco-review hidden>' +
        '<button type="button" class="btn" data-gco-clear></button>' +
        '<button type="button" class="btn primary" data-gco-create disabled></button>' +
      '</div>' +
      '<div class="gco-progress" data-gco-progress hidden><div class="gco-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span></span></div><b data-gco-progress-text></b></div>' +
      '<div class="gco-sendbar" data-gco-sendbar hidden></div>' +
      '<div class="gco-errors" data-gco-errors hidden role="alert"></div>' +
      '<div class="gco-list gco-invite-list" data-gco-list role="list"></div>' +
      '<div class="gco-pages" data-gco-pages hidden></div>';

    const $ = (s) => body.querySelector(s);
    const find = (id) => I.customers.find(c => c.id === id);
    const state = c => I.blocked.has(c.id) ? 'check' : stateOf(c);
    const smallCandidate = c => !!c && state(c) === 'ready' && c.has_account === false &&
      !c.invite && !c.shared_phone && /^GC-[A-Z0-9-]{2,30}$/.test(c.gc_code) && /^\+[1-9]\d{7,14}$/.test(c.phone);
    const eligible = c => !!c && canInvite(c) && !I.links.has(c.id) && !I.blocked.has(c.id) &&
      (!I.small || smallCandidate(c));
    const groupConfirmed = () => !I.small || (I.selected.size <= SMALL_GROUP &&
      [...I.selected].every(id => I.confirmed.has(id) && smallCandidate(find(id))));
    const canRefresh = () => I.filter === 'invited' && !I.selected.size && !I.reviewing && !I.small;
    const baghdadClock = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Baghdad', day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    });
    const when = value => baghdadClock.format(new Date(value));
    const expires = c => Date.parse(c.invite?.expires_at);
    const visible = () => {
      if (I.reviewing) return I.customers.filter(c => I.selected.has(c.id));
      const found = finder(I.q);
      const rows = I.customers.filter((c) => {
        if (I.small && !smallCandidate(c)) return false;
        if (I.filter === 'session') { if (!I.links.has(c.id)) return false; }
        else if (I.filter !== 'all' && state(c) !== I.filter) return false;
        return found(c);
      });
      if (I.filter === 'invited') rows.sort((a, b) => expires(a) - expires(b));
      return rows;
    };

    const drawChips = () => {
      const counts = { all: I.customers.length, session: I.links.size };
      for (const c of I.customers) { const s = state(c); counts[s] = (counts[s] || 0) + 1; }
      const options = [...INVITE_FILTERS];
      for (const key of ['shared', 'no_gc', 'check', 'closed']) {
        if (counts[key] || I.filter === key) options.splice(2, 0, [key, say(key)]);
      }
      $('[data-gco-chips]').hidden = I.reviewing || I.small;
      const filters = options.filter(([k]) => k !== 'session' || I.links.size);
      $('[data-gco-status]').hidden = I.reviewing || I.small;
      $('[data-gco-status] span').textContent = say('status');
      $('[data-gco-categories]').innerHTML = filters.map(([k, label]) =>
        '<option value="' + k + '"' + (I.filter === k ? ' selected' : '') + '>' + esc(uiText(label)) + ' (' + num(counts[k] || 0) + ')</option>').join('');
      $('[data-gco-chips]').innerHTML = filters.map(([k, label]) =>
        '<button type="button" class="gco-chip' + (I.filter === k ? ' is-on' : '') + '" data-gco-filter="' + k + '" aria-pressed="' + (I.filter === k) + '">' + esc(label) + ' <b>' + num(counts[k] || 0) + '</b></button>').join('');
    };

    const drawSendbar = () => {
      const bar = $('[data-gco-sendbar]');
      bar.hidden = !I.links.size || I.reviewing || I.filter !== 'session';
      if (bar.hidden) return;
      const id = body.querySelector('[data-gco-sent][aria-pressed=false]')?.dataset.gcoSent;
      const next = I.links.get(id);
      bar.innerHTML = '<div><b role="status">' + say('created') + ' ' + num(I.links.size) + ' · ' + say('left') + ' ' + num(I.links.size - I.sent.size) + '</b>' +
        '<small>' + say('confirm') + '</small></div>' +
        (next ? '<button type="button" class="btn primary" data-gco-next>' + say('open') + ' ' + ltr(next.gc_code) + '</button>' : '');
      if (next) bar.querySelector('[data-gco-next]').onclick = () => sendWhatsapp(id);
    };

    const rowHtml = (c) => {
      const st = state(c);
      const pill = STATE_PILL[st] || [say(st), 'warn'];
      const link = I.links.get(c.id);
      const selectable = !(I.small && I.reviewing) && eligible(c);
      const info = st === 'invited'
        ? '<small class="gco-expiry" translate="no">' + say('expires') + ' ' + ltr(when(c.invite.expires_at)) +
          (I.filter === 'invited' ? '' : ' ' + say('baghdad')) + '</small>' +
          (expires(c) - Date.now() < 86400000 ? '<small class="gco-soon" translate="no">' + say('soon') + '</small>' : '')
        : c.invite ? '<small>' + (c.invite.activated_at
        ? 'چالاک کرا: ' + ltr(new Date(c.invite.activated_at).toLocaleDateString('en-GB'))
        : 'دوایین بەستەر: ' + ltr(new Date(c.invite.last_sent_at).toLocaleDateString('en-GB')) + (c.invite.links > 1 ? ' · ' + num(c.invite.links) + ' جار' : '')) + '</small>' : '';
      let actions = '';
      if (I.small && I.reviewing) {
        actions = '<label class="gco-consent" translate="no"><input type="checkbox" data-gco-confirm="' + esc(c.id) + '"' +
          ' aria-label="' + esc(c.gc_code + ' · ' + say('confirmed')) + '"' +
          (I.confirmed.has(c.id) ? ' checked' : '') + (I.busy ? ' disabled' : '') +
          '><span>' + say('confirmed') + '</span></label>';
      } else if (link) {
        actions = '<button type="button" class="btn primary gco-wa" data-gco-wa="' + esc(c.id) + '">WhatsApp</button>' +
          '<button type="button" class="btn" data-gco-copy="' + esc(c.id) + '">کۆپی نامە</button>' +
          '<button type="button" class="btn' + (I.sent.has(c.id) ? ' is-sent' : '') + '" data-gco-sent="' + esc(c.id) + '" aria-pressed="' + I.sent.has(c.id) + '">' + say(I.sent.has(c.id) ? 'undo' : 'mark') + '</button>';
      } else if (st === 'no_phone' && c.gc_code) {
        actions = '<form class="gco-inline" data-gco-phone="' + esc(c.id) + '"><input class="field" type="tel" inputmode="tel" dir="ltr" placeholder="07xx xxx xxxx" aria-label="ژمارەی مۆبایلی ' + esc(c.gc_code) + '" value="' + esc(c.raw_phone || '') + '"><button type="submit" class="btn">پاشەکەوت</button></form>';
      }
      return '<div class="gco-row' + (link ? ' has-link' : '') + '" role="listitem">' +
        '<label class="gco-pick">' + (selectable ? '<input type="checkbox" data-gco-pick="' + esc(c.id) + '"' + (I.selected.has(c.id) ? ' checked' : '') + (I.busy ? ' disabled' : '') + ' aria-label="هەڵبژاردنی ' + esc(c.gc_code || '') + '">' : '') + '</label>' +
        '<span class="gco-who" translate="no"><b>' + ltr(c.gc_code || '—') + '</b><small>' + esc(c.name || '—') + '</small></span>' +
        '<span class="gco-phone">' + (c.phone ? ltr(c.phone) : (c.raw_phone ? '<small>ژمارەی نادروست: ' + ltr(c.raw_phone) + '</small>' : '<span class="muted">—</span>')) + '</span>' +
        '<span class="gco-state"><span class="pill ' + pill[1] + '">' + esc(pill[0]) + '</span>' + info + '</span>' +
        '<span class="gco-acts">' + actions + '</span>' +
      '</div>';
    };

    // Never select a row outside the current page, nor a reissue or a shared
    // destination via the group button. Manual selections survive searches.
    const pageReady = () => [...body.querySelectorAll('[data-gco-pick]')].map(el => find(el.dataset.gcoPick))
      .filter(c => eligible(c) && stateOf(c) === 'ready');
    const drawButtons = () => {
      const ready = pageReady();
      const all = ready.length && ready.every(c => I.selected.has(c.id));
      const pick = $('[data-gco-select]');
      const inactive = I.busy || I.refreshing || I.stale;
      for (const el of body.querySelectorAll('[data-gco-filter],[data-gco-categories]')) el.disabled = inactive;
      const small = $('[data-gco-small]');
      small.hidden = I.reviewing || I.filter !== 'ready' || I.selected.size > 0 || I.sent.size < I.links.size;
      small.disabled = inactive;
      small.setAttribute('aria-pressed', String(I.small));
      small.textContent = say(I.small ? 'fullList' : 'smallGroup');
      pick.hidden = I.small || !ready.length;
      pick.disabled = inactive || [...I.selected].some(id => find(id)?.shared_phone);
      const pageLabel = I.filter === 'ready' ? (all ? 'readyNone' : 'readyPage') : (all ? 'deselectPage' : 'selectPage');
      pick.textContent = say(pageLabel) + ' (' + num(ready.length) + ')';
      for (const el of body.querySelectorAll('[data-gco-pick]')) {
        el.disabled = inactive || (I.small && !el.checked && I.selected.size >= SMALL_GROUP);
      }
      const refresh = $('[data-gco-link-refresh]');
      refresh.hidden = !canRefresh();
      refresh.disabled = I.refreshing;
      refresh.textContent = say('refreshLinks');
      $('[data-gco-review]').hidden = !I.selected.size;
      $('[data-gco-clear]').textContent = say(I.reviewing ? 'edit' : 'clear');
      $('[data-gco-clear]').disabled = I.busy;
      const create = $('[data-gco-create]');
      create.disabled = inactive || !I.selected.size || (I.reviewing && !groupConfirmed());
      const action = I.small ? say('createSmall') : uiText('دروستکردنی بەستەر');
      const count = I.small ? num(I.reviewing ? I.confirmed.size : I.selected.size) + '/' +
        num(I.reviewing ? I.selected.size : SMALL_GROUP) : num(I.selected.size);
      create.textContent = (I.reviewing ? action : say('review')) + ' (' + count + ')';
    };
    const drawStatus = () => {
      const box = $('[data-gco-link-status]');
      box.hidden = I.filter !== 'invited' || I.reviewing;
      if (box.hidden) return;
      const count = I.customers.filter(c => state(c) === 'invited').length;
      const activated = I.activated === null ? '' : ' · ' + say('newlyActive') + ' ' + num(I.activated);
      box.classList.toggle('gco-soon', I.stale);
      box.innerHTML = I.refreshing ? say('refreshingLinks') : (I.stale ? say('failedLinks') + ' ' : '') +
        say('checked') + ' ' + ltr(when(I.checkedAt)) + ' ' + say('baghdad') + '<br>' +
        say('waiting') + ' ' + num(count) + activated;
    };
    const drawList = () => {
      const rows = visible();
      const pageCount = Math.ceil(rows.length / INVITE_CHUNK);
      I.page = Math.max(0, Math.min(I.page, pageCount - 1));
      const start = I.page * INVITE_CHUNK;
      const page = rows.slice(start, start + INVITE_CHUNK);
      $('[data-gco-tools]').hidden = I.reviewing;
      const hint = I.small ? (I.reviewing ? 'confirmSmall' : 'pickSmall') :
        I.reviewing ? 'reviewHint' : I.filter === 'shared' ? 'sharedHint' : I.filter === 'invited' ? 'pendingHint' : 'readyHint';
      $('[data-gco-hint]').textContent = say(hint) + (hint === 'pendingHint' ? '' : ' ' + say('lifetime').replace('{n}', num(I.days)));
      drawStatus();
      $('[data-gco-hint]').hidden = !I.reviewing && I.filter === 'session';
      $('[data-gco-list]').innerHTML = page.map(rowHtml).join('') ||
        '<div class="empty">هیچ کڕیارێک لەم بەشەدا نییە.</div>';
      renderPager($('[data-gco-pages]'), I.page, rows.length, INVITE_CHUNK);
      drawButtons();
      drawSendbar();
    };
    const drawErrors = () => {
      const box = $('[data-gco-errors]');
      box.hidden = !I.errors.length;
      box.innerHTML = I.errors.map(({ gc, reason }) => '<div>' + ltr(gc || '—') + ' · ' +
        esc(SKIP_REASON[reason] || say(reason === 'shared_phone' ? 'sharedHint' :
          ['already_activated', 'recipient_changed'].includes(reason) ? 'changed' : 'failure')) + '</div>').join('');
    };
    const drawAll = () => { drawChips(); drawList(); drawErrors(); };
    const resetPage = () => {
      I.page = 0;
      drawAll();
      m.querySelector('.gco-body').scrollTop = 0;
    };

    async function refreshStatus() {
      if (!canRefresh() || I.busy || I.refreshing || !current()) return;
      const waiting = new Set(I.customers.filter(c => state(c) === 'invited').map(c => c.id));
      I.refreshing = true;
      body.setAttribute('aria-busy', 'true');
      drawStatus();
      drawButtons();
      try {
        await readInvites();
        if (!current()) return;
        I.activated = I.customers.filter(c => waiting.has(c.id) && c.invite?.activated_at).length;
        I.stale = false;
      } catch {
        I.stale = true;
      } finally {
        I.refreshing = false;
        if (current()) {
          body.removeAttribute('aria-busy');
          drawAll();
        }
      }
    }

    function sendWhatsapp(id) {
      const link = I.links.get(id);
      if (current() && link && !I.busy && handToWhatsapp(m, link)) link.opened = true;
    }

    body.addEventListener('click', async (e) => {
      const t = e.target.closest('button');
      if (!t || !current() || I.busy || I.refreshing || t.disabled) return;
      if (t.hasAttribute('data-gco-link-refresh')) { await refreshStatus(); return; }
      if (I.stale && !t.dataset.gcoPage) return;
      if (t.hasAttribute('data-gco-small') && !t.hidden && !I.selected.size && I.filter === 'ready') {
        I.small = !I.small;
        I.confirmed.clear();
        resetPage();
        return;
      }
      if (t.dataset.gcoFilter && !I.reviewing && !I.small) { I.filter = t.dataset.gcoFilter; resetPage(); return; }
      if (t.dataset.gcoPage) {
        I.page += Number(t.dataset.gcoPage);
        drawList();
        const list = $('[data-gco-list]');
        list.tabIndex = -1;
        list.focus({preventScroll: true});
        const pane = m.querySelector('.gco-body');
        pane.scrollTop += list.getBoundingClientRect().top - pane.getBoundingClientRect().top -
          $('[data-gco-review]').offsetHeight;
        return;
      }
      if (t.dataset.gcoWa) { sendWhatsapp(t.dataset.gcoWa); return; }
      if (t.dataset.gcoCopy) {
        const link = I.links.get(t.dataset.gcoCopy);
        if (!link || Date.parse(link.expires_at) <= Date.now()) { toast(say('failure'), 'bad'); return; }
        const copied = await copyText(inviteMessage(link));
        if (current()) toast(copied ? uiText('نامەکە کۆپی کرا؛ لە WhatsApp بینێرە.') : uiText('کۆپیکردن سەرکەوتوو نەبوو.'), copied ? 'ok' : 'bad');
        return;
      }
      if (t.dataset.gcoSent && I.links.has(t.dataset.gcoSent)) {
        const id = t.dataset.gcoSent;
        if (I.sent.has(id)) I.sent.delete(id); else I.sent.add(id);
        I.links.get(id).sent = I.sent.has(id);
        t.setAttribute('aria-pressed', String(I.sent.has(id)));
        t.classList.toggle('is-sent', I.sent.has(id));
        t.textContent = say(I.sent.has(id) ? 'undo' : 'mark');
        drawSendbar();
        return;
      }
      if (t.hasAttribute('data-gco-select') && !I.reviewing && !I.small) {
        const pick = pageReady();
        const all = pick.length && pick.every(c => I.selected.has(c.id));
        for (const c of pick) { if (all) I.selected.delete(c.id); else I.selected.add(c.id); }
        drawList();
        return;
      }
      if (t.hasAttribute('data-gco-clear')) {
        if (!I.reviewing) I.selected.clear();
        I.confirmed.clear();
        I.reviewing = false;
        resetPage();
        return;
      }
      if (t.hasAttribute('data-gco-create') && I.selected.size) {
        if (!I.reviewing) {
          I.reviewing = true;
          resetPage();
          $('[data-gco-clear]').focus({preventScroll: true});
        } else createLinks();
      }
    });
    body.addEventListener('change', (e) => {
      if (!current() || I.busy || I.refreshing || I.stale) return;
      const consent = e.target.closest('[data-gco-confirm]');
      if (consent && I.small && I.reviewing) {
        const id = consent.dataset.gcoConfirm;
        if (!I.selected.has(id) || !smallCandidate(find(id))) return;
        if (consent.checked) I.confirmed.add(id); else I.confirmed.delete(id);
        drawButtons();
        return;
      }
      if (e.target.matches('[data-gco-categories]') && !I.reviewing && !I.small) {
        I.filter = e.target.value;
        resetPage();
        return;
      }
      const box = e.target.closest('[data-gco-pick]');
      if (!box) return;
      const c = find(box.dataset.gcoPick);
      if (!eligible(c) || (I.small && box.checked && !I.selected.has(c.id) && I.selected.size >= SMALL_GROUP)) {
        box.checked = I.selected.has(box.dataset.gcoPick);
        return;
      }
      I.confirmed.delete(c.id);
      if (box.checked && I.selected.size && (c.shared_phone || [...I.selected].some(id => find(id)?.shared_phone))) {
        box.checked = false;
        toast(say('sharedHint'), 'bad');
        return;
      }
      if (box.checked) I.selected.add(c.id); else I.selected.delete(c.id);
      if (I.reviewing) {
        if (!I.selected.size) I.reviewing = false;
        drawAll();
      } else drawButtons();
    });
    body.addEventListener('submit', async (e) => {
      const form = e.target.closest('[data-gco-phone]');
      if (!form) return;
      e.preventDefault();
      if (I.busy || I.reviewing || !current()) return;
      const c = I.customers.find((x) => x.id === form.dataset.gcoPhone);
      const input = form.querySelector('input');
      const btn = form.querySelector('button');
      const value = input.value.trim();
      if (!c || !value) { input.focus(); return; }
      btn.disabled = input.disabled = true;
      const result = await savePhone(c, value, () => current() && form.isConnected && !I.busy && !I.reviewing, current);
      if (result?.saved) {
        locateSharedNumbers(I.customers);
        for (const id of I.selected) if (find(id)?.shared_phone) I.selected.delete(id);
        toast(result.saved);
        drawAll();
      } else if (result) toast(result.problem, 'bad');
      if (form.isConnected) btn.disabled = input.disabled = false;
    });
    $('[data-gco-q]').addEventListener('input', e => {
      if (I.reviewing || I.busy || !current()) return;
      I.q = e.target.value;
      I.page = 0;
      drawList();
    });

    async function createLinks() {
      if (!current() || I.busy || I.stale || I.refreshing || !I.reviewing || !I.selected.size || !groupConfirmed()) return;
      const selected = visible();
      if (selected.length !== I.selected.size || !selected.every(eligible)) {
        toast(say('changed'), 'bad');
        return;
      }
      const shared = selected.find(c => c.shared_phone);
      if (shared && selected.length !== 1) { toast(say('sharedHint'), 'bad'); return; }
      const existing = selected.filter(c => c.invite || c.has_account);
      const question = [say('ask') + ' ' + num(selected.length)];
      if (I.small) question.unshift(say('askSmall'));
      if (existing.length) question.push(say('existing') + ' (' + num(existing.length) + ')');
      if (shared) question.push(shared.gc_code + ' · ' + shared.phone, say('sharedConfirm'));
      if (!window.confirm(question.join('\n\n')) || !current()) return;
      I.busy = true;
      I.errors = [];
      const progress = $('[data-gco-progress]');
      const bar = progress.querySelector('[role="progressbar"]');
      const text = $('[data-gco-progress-text]');
      progress.hidden = false;
      drawAll();
      let done = 0;
      const step = () => {
        const pct = Math.round((done / selected.length) * 100);
        bar.setAttribute('aria-valuenow', String(pct));
        bar.querySelector('span').style.width = pct + '%';
        text.textContent = num(done) + ' / ' + num(selected.length);
      };
      const refuse = (c, reason) => {
        I.selected.delete(c.id);
        I.blocked.add(c.id);
        I.errors.push({gc: c.gc_code, reason});
      };
      step();
      try {
        for (let i = 0; i < selected.length && current(); i += INVITE_CHUNK) {
          const chunk = selected.slice(i, i + INVITE_CHUNK);
          let res;
          try {
            // Not tied to this window: when it is closed meanwhile the links are still kept.
            res = await call('invite', { ids: chunk.map(c => c.id), review: chunk.map(reviewOf), confirm_shared: !!shared }, 150000);
          } catch {
            // A lost response might already have created a link. Never retry blindly.
            chunk.forEach(c => refuse(c, 'unconfirmed'));
            break;
          }
          for (const c of chunk) {
            const { link, reason } = takeLink(c, res?.results, store);
            if (!link) { refuse(c, reason); continue; }
            I.selected.delete(c.id);
            I.links.set(c.id, link);
          }
          done += chunk.length;
          step();
          if (I.errors.length) break;
        }
      } finally {
        I.busy = false;
        window.dispatchEvent(new CustomEvent('gc:accounts-changed'));
        if (current()) {
          progress.hidden = true;
          I.confirmed.clear();
          I.small = false;
          I.reviewing = false;
          I.q = $('[data-gco-q]').value = '';
          if (I.links.size) I.filter = 'session';
          resetPage();
        }
      }
    }

    drawAll();
  }

  // ---------- customers who have goods: one list, one button each ----------
  const PLACE_NAMES = { erbil: 'کۆگای هەولێر', way: 'لە ڕێگا', dubai: 'کۆگای دوبەی', china: 'کۆگای چین', usa: 'کۆگای ئەمریکا', delivered: 'گەیەندراوە' };
  const FOUND_LIMIT = 20;

  // `wanted`: a customer's code. The window then opens with this customer alone.
  async function openAccounts(wanted = '') {
    const actorId = window.gcStaffIdentity?.id;
    if (!actorId || !isSuperAdmin()) return;
    const store = madeBy(actorId);
    const A = { short: [], all: wanted ? [] : null, q: wanted, page: 0, reading: false,
      filter:'groupAll', batch:null, checking:false };
    const loading = '<span class="gco-spinner" aria-hidden="true"></span> بارکردنی لیستی کڕیاران…';
    const m = openModal('هەژمار بۆ کڕیاران', 'کڕیاران', '<div data-gco-body></div>');
    m.classList.add('gco-onboarding');
    const body = m.querySelector('[data-gco-body]');
    const $ = (s) => body.querySelector(s);
    const rowOf = (id) => $('[data-gca="' + id + '"]');
    // A request that began in a window that was closed meanwhile has made a link.
    const changed = async () => {
      if (!current()) return;
      try { await load(); } catch { /* the rows on the screen stay */ }
      if (current() && $('[data-gca-list]')) draw();
    };
    window.addEventListener('gc:accounts-changed', changed);
    // The page under this window reads its list again once, when the window is closed.
    let news = false;
    const tell = () => {
      if (current()) news = true;
      else window.dispatchEvent(new CustomEvent('gc:accounts-changed'));
    };
    const current = watchOperator(m, () => {
      if (!current() || !$('[data-gca-list]')) return;
      drawn.clear();
      $('[data-gca-list]').replaceChildren();
      draw();
    }, () => {
      window.removeEventListener('gc:accounts-changed', changed);
      A.short = [];
      A.all = null;
      if (news) window.dispatchEvent(new CustomEvent('gc:accounts-changed'));
    });

    const read = async (data) => {
      const res = await call('invites', data, 60000, current);
      const rows = res.customers;
      if (!Array.isArray(rows) || rows.some(c => !c?.id) || new Set(rows.map(c => c.id)).size !== rows.length ||
          (data.with_goods && rows.some(c => !Array.isArray(c.goods)))) throw new Error('لیستی کڕیاران بار نەبوو.');
      locateSharedNumbers(rows);
      return rows;
    };
    const load = async () => {
      const [short, all] = await Promise.all([read({ with_goods: true, with_photos: true }), A.all ? read({}) : null]);
      A.short = short;
      if (all) A.all = all;
    };
    const everyone = () => {
      const own = new Map(A.short.map(c => [c.id, c]));
      return (A.all || A.short).map(c => own.get(c.id) || c);
    };
    const find = (id) => everyone().find(c => c.id === id);
    // An account that was used: its password is known, or the staff made it without a link.
    const used = (c) => !!c.invite?.activated_at || (c.has_account && !c.invite && !c.goods);
    const groupOf = c => !canInvite(c) || c.shared_phone ? 'groupCheck' :
      c.has_account || c.invite ? 'groupFollow' : 'groupNew';
    const inHand = c => c.goods?.some(g => g.place !== 'delivered');
    const coverage = c => inHand(c) && Number.isSafeInteger(c.gallery?.photos) && c.gallery.photos >= 0 &&
      Number.isSafeInteger(c.gallery.booked) && c.gallery.booked >= 0 && c.gallery.booked <= c.gallery.photos;
    const first = c => groupOf(c)==='groupNew' && c.has_account===false && !c.invite && coverage(c) &&
      c.gallery.photos > 0 && c.gallery.photos===c.gallery.booked;
    const say = (text) => {
      const note = $('[data-gca-note]');
      note.textContent = text;
      note.hidden = !text;
    };

    const amount = (g) => [g.cartons ? num(g.cartons) + ' کارتۆن' : '', g.pieces ? num(g.pieces) + ' دانە' : ''].filter(Boolean).join(' · ');
    const rowHtml = (c) => {
      const link = keptLink(c);
      const day = (value) => new Date(value).toLocaleDateString('en-GB', { timeZone: 'Asia/Baghdad' });
      const button = (name, text, look = '') => '<button type="button" class="btn' + look + '" data-gca-' + name + '>' + text + '</button>';
      let state = '', act = '';
      if (!c.is_active) state = 'ناچالاک';
      else if (!c.gc_code) state = 'کۆدی GC نییە';
      else if (!c.phone) {
        state = c.raw_phone ? 'ژمارەی نادروست: ' + c.raw_phone : 'ژمارەی مۆبایلی نییە.';
        act = '<form data-gca-phone><input class="field" type="tel" inputmode="tel" dir="ltr" autocomplete="off" placeholder="07xx xxx xxxx" aria-label="ژمارەی مۆبایلی ' + esc(c.gc_code) + '" value="' + esc(c.raw_phone || '') + '"><button type="submit" class="btn primary">پاشەکەوت</button></form>';
      } else if (link) {
        state = link.opened || link.sent ? 'لە WhatsApp کرایەوە. ئەگەر نەتناردووە، دووبارە بیکەرەوە.' : 'بەستەرەکە ئامادەیە. لە WhatsApp خۆت ناردن دابگرە.';
        act = button('open', 'کردنەوەی WhatsApp', ' primary gco-wa') + button('copy', 'کۆپی نامە');
      } else {
        const waiting = store.busy === c.id;
        const again = c.invite && !c.invite.activated_at;
        if (used(c)) state = 'هەژماری هەیە';
        else if (again) state = 'بەستەری ' + day(c.invite.last_sent_at) + (c.invite.open ? ' هێشتا بەکار نەهاتووە.' : ' چیتر کار ناکات.');
        else if (c.shared_phone) state = 'ئەم ژمارەیە لای کڕیارێکی تریشە.';
        else if (c.has_account) state = invitationText('groupSaved');
        act = button('send', waiting ? 'چاوەڕێ بە…' : used(c) ? 'بەستەری نوێ' : again ? 'ناردنەوە' : 'ناردنی بەستەر',
          used(c) || c.invite?.open ? '' : ' primary');
      }
      return '<div class="gca-row' + (link ? ' has-link' : '') + '" role="listitem" data-gca="' + esc(c.id) + '">' +
        '<div class="gca-who" translate="no"><b>' + ltr(c.gc_code || '—') + '</b><span><bdi>' + esc(c.name || '—') + '</bdi></span></div>' +
        '<div class="gca-number">' + (c.phone ? ltr(c.phone) : '') + '</div>' +
        '<div class="gca-goods">' + (c.goods || []).map(g => '<div><span>' + PLACE_NAMES[g.place] + '</span> <b>' + amount(g) + '</b></div>').join('') +
          (coverage(c) && c.gallery.photos ? '<div class="gca-coverage" translate="no">' + invitationText('groupPhotos') +
            ' ' + ltr(num(c.gallery.booked)+' / '+num(c.gallery.photos)) + '</div>' : '') + '</div>' +
        '<p class="gca-state" data-gca-state>' + esc(state) + '</p>' +
        '<div class="gca-act">' + act + '</div></div>';
    };

    // A row is replaced only when it changed, so that a number typed in another one stays.
    const drawn = new Map();
    const drawRows = (rows) => {
      const list = $('[data-gca-list]');
      rows.forEach((c, i) => {
        const html = rowHtml(c);
        let node = drawn.get(c.id);
        if (node?.html !== html) {
          const holder = document.createElement('template');
          holder.innerHTML = html;
          node?.el.remove();
          drawn.set(c.id, node = { html, el: holder.content.firstElementChild });
        }
        if (list.children[i] !== node.el) list.insertBefore(node.el, list.children[i] || null);
      });
      while (list.children.length > rows.length) list.lastElementChild.remove();
      for (const el of list.querySelectorAll('button,input')) el.disabled = !!store.busy || A.checking;
    };
    const draw = () => {
      const searching = !!A.q.trim();
      const code = (c) => Number(/\d+/.exec(c.gc_code || '')?.[0] ?? Infinity);
      const groups = ['groupAll','groupNew','groupFollow','groupCheck'];
      const pilot = A.short.filter(first);
      const batch = A.batch;
      // Keep the same people on screen while links are being handed over.
      // Never substitute a new destination underneath the operator's finger.
      const short = batch ? batch.map(id=>A.short.find(c=>c.id===id)).filter(Boolean) :
        A.short.filter(c => A.filter==='groupAll' || A.filter===groupOf(c) || A.kept?.has(c.id));
      const found = !searching ? short : batch ? short.filter(finder(A.q)) :
        everyone().filter(finder(A.q)).sort((a, b) => !!b.goods - !!a.goods || code(a) - code(b));
      if (!searching) A.page = Math.max(0, Math.min(A.page, Math.ceil(found.length / PHONE_PAGE) - 1));
      const rows = searching ? found.slice(0, A.reading ? 0 : FOUND_LIMIT) : found.slice(A.page * PHONE_PAGE, (A.page + 1) * PHONE_PAGE);
      const n = A.short.length;
      const controls = $('[data-gca-groups]');
      controls.hidden = searching || !n;
      const search = $('[data-gco-q]');
      const prompt = batch ? invitationText('groupSelected') : uiText('گەڕان بە GC / ناو / ژمارە');
      if (search.placeholder !== prompt) search.placeholder = prompt;
      const disabled = store.busy || A.checking ? ' disabled' : '';
      controls.innerHTML = groups.map(key => {
        const size = key==='groupAll' ? n : A.short.filter(c=>groupOf(c)===key).length;
        return '<button type="button" data-gca-filter="'+key+'" aria-pressed="'+(!batch && A.filter===key)+'"'+disabled+'>'+
          '<b>'+num(size)+'</b> '+invitationText(key)+'</button>';
      }).join('');
      const suggested = $('[data-gca-start]');
      suggested.hidden = searching || !!batch || !pilot.length || !['groupAll','groupNew'].includes(A.filter);
      suggested.disabled = !!disabled;
      suggested.textContent = invitationText('groupStart').replace('{n}',num(Math.min(SMALL_GROUP,pilot.length))).replace('{total}',num(pilot.length));
      const refresh = $('[data-gca-refresh]');
      refresh.textContent = A.checking ? '…' : invitationText('groupReload');
      refresh.disabled = !!disabled || A.reading;
      search.disabled = A.checking;
      const hint = $('[data-gca-hint]');
      hint.textContent = batch ? invitationText('groupHint') :
        !pilot.length && A.short.some(c=>inHand(c) && groupOf(c)==='groupNew' && !coverage(c)) ? invitationText('groupMissing') : '';
      hint.hidden = searching || !hint.textContent;
      $('[data-gca-lead]').textContent = !searching
        ? !n ? 'هەموو ئەو کڕیارانەی کاڵایان هەیە هەژماریان هەیە.'
          : !found.length ? invitationText('groupEmpty') : batch ? '' : invitationText('groupCount')
        : A.reading ? 'هەموو کڕیاران دەخوێندرێنەوە…'
          : !found.length && (A.all || batch) ? 'هیچ کڕیارێک نەدۆزرایەوە.'
            : found.length > FOUND_LIMIT ? num(FOUND_LIMIT) + ' لە ' + num(found.length) + ' کڕیار پیشان دراون. گەڕانەکە وردتر بکە.' : '';
      $('[data-gca-lead]').hidden = !$('[data-gca-lead]').textContent;
      drawRows(rows);
      renderPager($('[data-gco-pages]'), A.page, searching ? 0 : found.length, PHONE_PAGE);
    };
    // The button that was tapped is gone; the next one of the same row takes its place.
    const focusRow = (id) => rowOf(id)?.querySelector('.gca-act button')?.focus({ preventScroll: true });

    async function sendLink(id) {
      const c = find(id);
      if (!c || store.busy || A.checking || !current()) return;
      const starter = A.batch;
      if (starter && (!starter.includes(id) || !first(c))) {
        say(invitationText('groupChanged'));
        return;
      }
      const renew = used(c);
      const ask = [
        starter ? c.gc_code + ' · ' + c.phone + '\n' + invitationText('groupConsent') : '',
        renew ? uiText('{0} هەژماری هەیە. بە بەستەری نوێ دەتوانێت وشەی نهێنیی نوێ دابنێت. بەستەرەکە دروست بکرێت؟').replace('{0}', () => c.gc_code) : '',
        c.shared_phone ? c.gc_code + ' · ' + c.phone + '\n' + invitationText('sharedConfirm') : '',
      ].filter(Boolean);
      if (ask.length && (!window.confirm(ask.join('\n\n')) || !current())) return;
      A.kept?.add(id);
      store.busy = id;
      say('');
      draw();
      let result = {}, answered = false;
      try {
        // Not tied to this window: when it is closed meanwhile the link is still kept.
        const res = await call('invite', { ids: [id], review: [reviewOf(c)], confirm_shared: !!c.shared_phone, ...(renew ? { renew } : {}) });
        answered = true;
        result = takeLink(c, res?.results, store, renew);
      } catch { /* the link may exist: the list is read again below */ }
      store.busy = '';
      tell();
      if (!current()) return;
      const { link, status, reason } = result;
      if (link) {
        draw();
        focusRow(id);
        // Only while the browser still counts the tap. Otherwise the green button opens it.
        if (navigator.userActivation?.isActive) {
          const left = () => { if (document.hidden) { link.opened = true; if (current()) draw(); } };
          document.addEventListener('visibilitychange', left, { once: true });
          setTimeout(() => document.removeEventListener('visibilitychange', left), 3000);
          handToWhatsapp(m, link);
        }
        return;
      }
      let fresh = true;
      try { await load(); } catch { fresh = false; }
      if (!current()) return;
      draw();
      focusRow(id);
      say((!answered && !fresh ? 'وەڵام نەگەیشت. ئینتەرنێتەکەت بپشکنە و دووبارە هەوڵ بدە.'
        : !answered ? 'وەڵام نەگەیشت. ڕەنگە بەستەری {0} دروست بووبێت؛ لە خوارەوە دەردەکەوێت.'
          : status === 'failed' ? 'بەستەری {0} دروست نەبوو. دووبارە هەوڵ بدە.'
            : SKIP_REASON[reason] ? '{0} · ' + SKIP_REASON[reason]
              : 'زانیاریی {0} گۆڕابوو. لیستەکە نوێ کرایەوە؛ بیپشکنە و دووبارە هەوڵ بدە.').replace('{0}', () => c.gc_code));
    }

    body.addEventListener('click', async (e) => {
      const t = e.target.closest('button');
      if (!t || t.disabled || !current()) return;
      if (t.hasAttribute('data-gca-retry')) { start(); return; }
      if (t.hasAttribute('data-gca-refresh')) {
        if (A.checking || store.busy || A.reading) return;
        A.checking = true;
        say('');
        draw();
        try {
          await load();
          A.kept?.clear();
          if (A.batch) {
            A.batch = null;
            A.q = $('[data-gco-q]').value = '';
          }
          A.page = 0;
        } catch { if (current()) say('لیستی کڕیاران بار نەبوو.'); }
        A.checking = false;
        if (current()) draw();
        return;
      }
      if (t.dataset.gcaFilter || t.hasAttribute('data-gca-start')) {
        if (A.checking || store.busy) return;
        A.page = 0;
        A.filter = t.dataset.gcaFilter || 'groupAll';
        A.kept = new Set();
        A.batch = t.hasAttribute('data-gca-start') ? A.short.filter(first).slice(0,SMALL_GROUP).map(c=>c.id) : null;
        say('');
        draw();
        const target = A.batch ? $('[data-gca-list] button') : $('[data-gca-filter][aria-pressed="true"]');
        target?.focus({preventScroll:true});
        return;
      }
      if (t.dataset.gcoPage) { A.page += Number(t.dataset.gcoPage); draw(); m.querySelector('.gco-body').scrollTop = 0; return; }
      const id = t.closest('[data-gca]')?.dataset.gca;
      if (t.hasAttribute('data-gca-send')) { sendLink(id); return; }
      const link = id && keptLink(find(id));
      if (!link) return;
      if (t.hasAttribute('data-gca-open') && handToWhatsapp(m, link)) {
        link.opened = true;
        draw();
        focusRow(id);
      }
      if (t.hasAttribute('data-gca-copy')) {
        const copied = await copyText(inviteMessage(link));
        if (current()) toast(uiText(copied ? 'نامەکە کۆپی کرا؛ لە WhatsApp بینێرە.' : 'کۆپیکردن سەرکەوتوو نەبوو.'), copied ? 'ok' : 'bad');
      }
    });
    body.addEventListener('submit', async (e) => {
      const form = e.target.closest('[data-gca-phone]');
      if (!form) return;
      e.preventDefault();
      const id = form.closest('[data-gca]').dataset.gca;
      const c = find(id), input = form.querySelector('input'), button = form.querySelector('button');
      if (!c || store.busy || A.checking || !current()) return;
      if (!input.value.trim()) { input.focus(); return; }
      input.disabled = button.disabled = true;
      const result = await savePhone(c, input.value.trim(), () => current() && form.isConnected, current);
      if (!result) return;
      if (form.isConnected) input.disabled = button.disabled = false;
      toast(result.saved || result.problem, result.saved ? 'ok' : 'bad');
      if (!result.saved) return;
      tell();
      A.kept?.add(id);
      for (const rows of [A.short, A.all]) if (rows) locateSharedNumbers(rows);
      draw();
      focusRow(id);
    });
    body.addEventListener('input', async (e) => {
      if (!e.target.matches('[data-gco-q]') || !current()) return;
      A.q = e.target.value;
      const first = A.q.trim() && !A.batch && !A.all && !A.reading;
      if (first) A.reading = true;
      draw();
      if (!first) return;
      say('');
      // All customers are read once, at the first letter.
      try { A.all = await read({}); } catch { if (current()) say('لیستی کڕیاران بار نەبوو.'); }
      A.reading = false;
      if (current()) draw();
    });

    async function start() {
      body.className = 'gco-loading';
      body.innerHTML = loading;
      try { await load(); } catch {
        if (!current()) return;
        body.className = 'gco-invites gco-accounts';
        body.innerHTML = '<p class="gca-note" role="alert">لیستی کڕیاران بار نەبوو.</p><button type="button" class="btn" data-gca-retry>دووبارە هەوڵ بدە</button>';
        return;
      }
      if (!current()) return;
      body.className = 'gco-invites gco-accounts';
      body.innerHTML =
        '<div class="gco-toolbar"><input class="field" type="search" data-gco-q placeholder="گەڕان بە GC / ناو / ژمارە" aria-label="گەڕان بە کڕیار" autocomplete="off" dir="auto" value="' + esc(A.q) + '">' +
          '<button type="button" class="btn" data-gco-open="invites">هەموو کڕیاران</button>' +
          '<button type="button" class="btn" data-gca-refresh translate="no"></button></div>' +
        '<p class="gca-note" data-gca-note role="alert" hidden></p>' +
        '<p class="gca-lead" data-gca-lead aria-live="polite"></p>' +
        '<div class="gca-groups" data-gca-groups translate="no"></div>' +
        '<button type="button" class="btn gca-start" data-gca-start translate="no" hidden></button>' +
        '<p class="gca-lead" data-gca-hint translate="no" hidden></p>' +
        '<div class="gca-list" data-gca-list role="list"></div>' +
        '<div class="gco-pages" data-gco-pages hidden></div>';
      draw();
    }
    start();
  }

  // ---------- entry points in the Customers tab ----------
  function inject() {
    if (!isSuperAdmin()) return;
    const bar = document.querySelector('.customer-control-hero .actions');
    if (!bar || bar.querySelector('[data-gco-open]')) return;
    const tools = bar.querySelector('.gc-more-tools');
    if (!tools) return;
    bar.querySelector('#customerScanner').insertAdjacentHTML('afterend', '<button class="btn" type="button" data-gco-open="accounts">هەژمار بۆ کڕیاران</button>');
    tools.insertAdjacentHTML('beforeend', '<button class="btn" type="button" data-gco-open="phones" title="هاوردەی ژمارەی مۆبایل لە Excel یان لیست">هاوردەی ژمارەکان</button>');
  }

  document.addEventListener('click', (e) => {
    const b = e.target?.closest?.('[data-gco-open]');
    if (!b) return;
    e.preventDefault();
    if (!isSuperAdmin()) { toast('تەنها Super Admin دەتوانێت کڕیاران بانگهێشت بکات.', 'bad'); return; }
    ({ accounts: openAccounts, phones: openPhones, invites: openInvites })[b.dataset.gcoOpen]?.(b.dataset.gcoFind);
  });

  let queued = false;
  new MutationObserver(() => {
    forgetOthers();
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; inject(); });
  }).observe(document.body, { childList: true, subtree: true });
  inject();

  window.gcCustomerOnboarding = Object.freeze({ openAccounts, openPhones, openInvites, _test: { linesToRows, guessColumns, gridToRows, splitDelimited, stateOf, inviteMessage } });
})();
