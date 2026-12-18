(() => {
  const uiText = value => window.GCLocale?.text(value) ?? value;
  const SUPABASE_URL = 'https://ahslifnthiwfkmaswjno.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_M4UtzEbCLwMCd9LanFWw5g_5b7-fWda';
  const ENDPOINT = `${SUPABASE_URL}/functions/v1/excel-import-control`;
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const text = (v) => String(v ?? '').trim();
  const category = (name) => {
    const n = String(name ?? '').normalize('NFKC').trim().toLowerCase();
    // Derived totals, dashboards and archived wide matrices are review-only;
    // they must never be treated as new business transactions.
    if (/baraurd|mangana|dashboard|start here|archive|monthly|rollup|summary/.test(n)) return 'reporting';
    if (/freight_entry|2026wshkani barekra|shipment_intake/.test(n)) return 'shipment_intake';
    if (/expense_entry|rozhana/.test(n)) return 'expenses';
    if (/te?chw?y[\\s_-]*bar|shipping[\\s_-]*cost/.test(n)) return 'expenses';
    if (/qasa|cash/.test(n)) return 'cash_ledger';
    if (/qard/.test(n)) return 'receivables';
    // Legacy "7isab dargul" sheets are now treated as shipping-cost expenses.
    if (/7isab[\\s_-]*dargul/.test(n)) return 'expenses';
    if (/7isab/.test(n)) return 'mixed_finance';
    if (/wshkani/.test(n)) return 'shipment_intake';
    return 'unclassified';
  };
  const api = async (path = '', options = {}) => {
    const session = (await window.gcSupabase?.auth.getSession())?.data?.session;
    if (!session?.access_token) throw new Error('Session ـی ستاف نەدۆزرایەوە');
    const response = await fetch(`${ENDPOINT}${path}`, { ...options, headers: { Authorization: `Bearer ${session.access_token}`, apikey: SUPABASE_KEY, 'Content-Type': 'application/json', ...(options.headers || {}) } });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || `Excel service ${response.status}`);
    return body;
  };
  const post = (action, data) => api('', { method: 'POST', body: JSON.stringify({ action, data }) });
  const hash = async (file) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()))).map((b) => b.toString(16).padStart(2, '0')).join('');
  // SheetJS is fetched only when a workbook is opened (gcMedia.loadXlsx).
  const excelLibrary = async () => {
    const XLSX = window.gcMedia?.loadXlsx ? await window.gcMedia.loadXlsx() : window.XLSX;
    if (!XLSX?.read) throw new Error('خوێنەری Excel بار نەبوو؛ ئینتەرنێت بپشکنە و دووبارە هەوڵ بدەرەوە.');
    return XLSX;
  };
  // `data` must be the file's bytes: SheetJS reads a File object as an empty sheet.
  const rowsFromWorkbook = (XLSX, data) => {
    const wb = XLSX.read(data, { type: 'array', cellDates: true });
    const rows = [];
    const sheets = [];
    const formulaError = (value) => /^#(?:REF!|DIV\/0!|VALUE!|NAME\?|N\/A|NUM!|NULL!)/i.test(String(value ?? '').trim());
    const columnIndex = (letters) => {
      let result = 0;
      for (const char of letters) result = result * 26 + char.charCodeAt(0) - 64;
      return result;
    };
    for (const wsName of wb.SheetNames) {
      const worksheet = wb.Sheets[wsName];
      const kind = category(wsName);
      const cells = Object.entries(worksheet).filter(([address, cell]) =>
        /^[A-Z]{1,3}\d+$/.test(address) && cell && typeof cell === 'object'
      );
      const formulaCells = cells.filter(([, cell]) => typeof cell.f === 'string' && cell.f.trim());
      const errorCells = cells.filter(([, cell]) => cell.t === 'e' || formulaError(cell.w) || formulaError(cell.v));
      const errorsByRow = new Map();
      const rowsByNumber = new Map();

      for (const [address, cell] of cells) {
        const match = /^([A-Z]{1,3})(\d+)$/.exec(address);
        if (!match) continue;
        const column = columnIndex(match[1]);
        const rowNumber = Number(match[2]);
        let value = cell.v;
        if (value instanceof Date) value = value.toISOString();
        if ((value === undefined || value === null || value === '') && cell.t === 'e') {
          value = cell.w || '#FORMULA_ERROR';
        }
        if (value === undefined || value === null || value === '') continue;

        const row = rowsByNumber.get(rowNumber) || { raw: [], values: [], cells: [], maxColumn: 0 };
        if (column <= 40) row.raw[column - 1] = value;
        row.values.push(value);
        row.cells.push({ column: match[1], value });
        row.maxColumn = Math.max(row.maxColumn, column);
        rowsByNumber.set(rowNumber, row);
      }

      for (const [address, cell] of errorCells) {
        const match = /^([A-Z]{1,3})(\d+)$/.exec(address);
        if (!match) continue;
        const rowNumber = Number(match[2]);
        const list = errorsByRow.get(rowNumber) || [];
        list.push(address + '=' + String(cell.w ?? cell.v ?? 'formula error'));
        errorsByRow.set(rowNumber, list);
      }

      const populated = [...rowsByNumber.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([sourceRow, row]) => ({ sourceRow, ...row }));
      const firstHeader = populated.find((row) => row.values.length >= 2);
      const header = (firstHeader?.raw || []).filter((v) => v !== null && v !== '').slice(0, 12).map((v) => text(v)).filter(Boolean);

      sheets.push({
        name: wsName,
        category: kind,
        rows: populated.length,
        formulas: formulaCells.length,
        formula_errors: errorCells.length,
        header
      });

      for (const source of populated) {
        if (source.values.length < 2) continue;
        const cleaned = source.maxColumn <= 40
          ? source.raw.map((v) => v instanceof Date ? v.toISOString() : v)
          : null;
        const gcCodes = source.values
          .map((v) => text(v).toUpperCase().replace(/\s+/g, ''))
          .filter((v) => /^GC-?[A-Z0-9-]{2,30}$/.test(v))
          .map((v) => v.startsWith('GC-') ? v : 'GC-' + v.slice(2));
        const warnings = [];
        if (['shipment_intake', 'receivables'].includes(kind) && !gcCodes.length) warnings.push('no_gc_code_candidate');
        if (kind === 'reporting') warnings.push('derived_report_do_not_import');
        if (kind === 'mixed_finance') warnings.push('mixed_finance_requires_manual_mapping');
        if (kind === 'unclassified') warnings.push('sheet_requires_manual_mapping');
        if (source.maxColumn > 40) warnings.push('wide_legacy_matrix_requires_manual_mapping');
        const rowErrors = errorsByRow.get(source.sourceRow) || [];
        if (rowErrors.length) warnings.push('formula_error:' + rowErrors.join('; '));
        rows.push({
          source_sheet: wsName,
          source_row: source.sourceRow,
          category: kind,
          raw_values: source.maxColumn > 40 ? {
            _format: 'sparse-cells-v1',
            cells: source.cells.map((cell) => ({
              column: cell.column,
              value: cell.value instanceof Date ? cell.value.toISOString() : cell.value
            }))
          } : cleaned,
          normalized_candidates: gcCodes.length ? { gc_codes: [...new Set(gcCodes)] } : {},
          warnings
        });
      }
    }
    return {
      rows,
      profile: {
        workbook_type: 'Globall Cloud operations workbook',
        sheet_count: sheets.length,
        total_rows: rows.length,
        total_formulas: sheets.reduce((n, sheet) => n + sheet.formulas, 0),
        total_formula_errors: sheets.reduce((n, sheet) => n + sheet.formula_errors, 0),
        sheets
      }
    };
  };
  const statusLabel = (status) => ({ unreviewed: 'پشکنین نەکراوە', accepted: 'پەسەندکراو', needs_mapping: 'پێویستی بە mapping ـە', rejected: 'ڕەتکراوە' }[status] || status);
  const statusClass = (status) => ({ unreviewed: 'warn', accepted: 'good', needs_mapping: 'danger', rejected: 'muted' }[status] || 'muted');
  let latest = 0;
  const render = async () => {
    const ticket = ++latest;
    const current = () => ticket === latest && view.isConnected &&
      document.querySelector('.nav-btn.active[data-tab]')?.dataset.tab === 'excel-review';
    const view = document.getElementById('view'); if (!view) return;
    if (!current()) return;
    view.innerHTML = '<div class="empty" role="status">داتای Excel بار دەکرێت…</div>';
    try {
      const { batches } = await api('?kind=batches');
      if (!current()) return;
      if (!Array.isArray(batches)) throw new Error('لیستی فایلەکان بە تەواوی نەگەیشت.');
      const active = batches.some(batch => batch.id === window.gcExcelActiveBatch) ? window.gcExcelActiveBatch : batches[0]?.id || '';
      if (window.gcExcelLastBatch !== active) { window.gcExcelLastBatch = active; window.gcExcelRowOffset = 0; }
      window.gcExcelActiveBatch = active;
      const profile = active ? (batches.find((b) => b.id === active)?.notes ? (() => { try { return JSON.parse(batches.find((b) => b.id === active).notes).workbook_profile || null; } catch (_) { return null; } })() : null) : null;
      view.innerHTML = `<div class="section-head"><div><div class="eyebrow">پشکنینی Excel</div><h1>بەڕێوەبردنی Excel</h1><p>داتا سەرەتا لە staging ـدا پشکنین دەکرێت؛ هیچ row ـێک بەخۆکارانە ناچێتە shipment یان finance.</p></div><div class="actions"><label class="btn primary gc-excel-upload">+ بارکردنی Excel<input id="gcExcelFile" type="file" accept=".xlsx,.xls,.csv" hidden></label><button class="btn" id="gcExcelRefresh">نوێکردنەوە</button></div></div><div class="grid-kpi gc-excel-kpis"><div class="kpi"><span>Batch ـەکان</span><strong>${batches.length}</strong></div><div class="kpi"><span>Rows</span><strong>${batches.reduce((n, x) => n + (x.review?.rows || 0), 0)}</strong></div><div class="kpi"><span>پێویستی بە پشکنین</span><strong>${batches.reduce((n, x) => n + (x.review?.unreviewed || 0) + (x.review?.needs_mapping || 0), 0)}</strong></div><div class="kpi"><span>Approved</span><strong>${batches.filter((x) => x.import_status === 'approved').length}</strong></div></div>${profile ? `<section class="card gc-excel-profile"><div class="card-head"><div><h3>${esc(profile.workbook_type || 'Workbook profile')}</h3><small class="muted">${profile.sheet_count || 0} sheets · ${profile.total_rows || 0} parsed rows · ${profile.total_formulas || 0} formulas · ${profile.total_formula_errors || 0} formula errors</small></div></div><div class="gc-excel-sheet-grid">${(profile.sheets || []).map((sheet) => `<div class="gc-excel-sheet"><b>${esc(sheet.name)}</b><span>${esc(sheet.category)} · ${sheet.rows || 0} rows</span><small>${sheet.formulas || 0} formulas · ${sheet.formula_errors || 0} formula errors</small><small>${esc((sheet.header || []).slice(0, 4).join(' · '))}</small></div>`).join('')}</div></section>` : ''}<section class="card gc-excel-workspace"><div class="card-head"><div><h3>Batch ـەکان</h3><small class="muted">هەر batch ـێک source hash و audit trail ـی خۆی هەیە.</small></div></div><div class="table-wrap" tabindex="0" role="region" aria-label="فایلەکانی Excel"><table class="table"><thead><tr><th>File</th><th>Status</th><th>Rows</th><th>Review</th><th>Created</th><th></th></tr></thead><tbody>${batches.map((b) => `<tr class="${b.id === active ? 'gc-excel-active' : ''}"><td><b>${esc(b.source_filename)}</b><small class="mono">${esc(String(b.source_sha256).slice(0, 16))}…</small></td><td><span class="pill ${b.import_status === 'approved' ? 'mint' : b.import_status === 'rejected' ? 'red' : 'warn'}">${esc(b.import_status)}</span></td><td class="mono">${b.review?.rows || 0}</td><td>${b.review?.accepted || 0} accepted · ${b.review?.unreviewed || 0} pending · ${b.review?.needs_mapping || 0} mapping</td><td>${esc(window.GCDate ? window.GCDate.dateTime(b.created_at) : new Date(b.created_at).toLocaleString('en-GB'))}</td><td><button class="btn tiny" data-excel-batch="${esc(b.id)}">بینین</button></td></tr>`).join('') || '<tr><td colspan="6"><div class="empty">هێشتا هیچ Excel batch ـێک نییە.</div></td></tr>'}</tbody></table></div></section><div id="gcExcelRows"></div>`;
      document.getElementById('gcExcelRefresh').onclick = render;
      document.querySelectorAll('[data-excel-batch]').forEach((button) => button.onclick = () => { window.gcExcelActiveBatch = button.dataset.excelBatch; window.gcExcelLastBatch = button.dataset.excelBatch; window.gcExcelRowOffset = 0; render(); });
      document.getElementById('gcExcelFile').onchange = upload;
      if (active) await renderRows(active);
    } catch (error) { if (!current()) return; view.innerHTML = `<div class="empty"><strong style="color:var(--red)">Excel service error</strong><div>${esc(error.message)}</div><button class="btn" id="gcExcelRetry">دووبارە هەوڵدان</button></div>`; document.getElementById('gcExcelRetry').onclick = render; }
  };
  const upload = async (event) => {
    const file = event.target.files?.[0]; if (!file) return;
    if (file.size > 25 * 1024 * 1024) return alert(uiText('Excel فایلەکە نابێت لە 25MB زیاتر بێت.'));
    const button = document.querySelector('.gc-excel-upload'); if (button) button.classList.add('is-loading');
    let parsed;
    try { parsed = rowsFromWorkbook(await excelLibrary(), await file.arrayBuffer()); }
    catch (error) { if (button) button.classList.remove('is-loading'); return alert(uiText(error.message || 'Excel فایلەکە نەخوێندرایەوە.')); }
    if (!parsed.rows.length) { if (button) button.classList.remove('is-loading'); return alert(uiText('هیچ row ـێکی بەکارهێنراو نەدۆزرایەوە.')); }
    try { const batch = await post('upload_batch', { source_filename: file.name, source_size_bytes: file.size, source_sha256: await hash(file), rows: parsed.rows, workbook_profile: parsed.profile }); if (!event.target.isConnected) return; window.gcExcelActiveBatch = batch.batch.id; window.gcExcelLastBatch = batch.batch.id; window.gcExcelRowOffset = 0; await render(); }
    catch (error) { alert(uiText(error.message)); if (button) button.classList.remove('is-loading'); }
  };
  const renderRows = async (batchId) => {
    const host = document.getElementById('gcExcelRows'); if (!host) return;
    const pageSize = 100;
    const offset = Math.max(0, Number(window.gcExcelRowOffset) || 0);
    const result = await api('?kind=rows&batch_id=' + encodeURIComponent(batchId) + '&offset=' + offset);
    if (!host.isConnected || window.gcExcelActiveBatch !== batchId || offset !== (Number(window.gcExcelRowOffset) || 0)) return;
    const rows = result.rows || [];
    const summary = result.summary || {};
    const total = Number(result.total_count || 0);
    const accepted = Number(summary.accepted || 0);
    const pending = Number(summary.unreviewed || 0) + Number(summary.needs_mapping || 0);
    const pageCount = Math.max(1, Math.ceil(total / pageSize));
    const pageNumber = Math.min(pageCount, Math.floor(offset / pageSize) + 1);
    const pageFrom = total ? offset + 1 : 0;
    const pageTo = Math.min(offset + rows.length, total);
    const preview = (raw) => {
      const values = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.cells)
        ? raw.cells.map((cell) => String(cell.column || '?') + ': ' + String(cell.value ?? ''))
        : []);
      return values.filter((value) => value !== null && value !== '').slice(0, 5).join(' · ');
    };

    host.innerHTML = '<section class="card gc-excel-rows">' +
      '<div class="card-head"><div><h3>Row review</h3><small class="muted">' +
        total + ' rows · ' + accepted + ' accepted · ' + pending + ' pending · ' + Number(summary.rejected || 0) + ' rejected</small></div>' +
      '<div class="actions"><button class="btn" id="gcExcelReject">ڕەتکردنەوەی batch</button>' +
      '<button class="btn primary" id="gcExcelApprove" ' + (pending ? 'disabled title="هەموو row ـەکان پشکنین بکە"' : '') + '>پەسەندکردنی batch</button></div></div>' +
      '<div class="toolbar"><span class="toolbar-note">پەڕە ' + pageNumber + ' / ' + pageCount + ' · ' + pageFrom + '-' + pageTo + ' لە ' + total + '</span>' +
      '<div class="actions"><button class="btn tiny" id="gcExcelPrev" ' + (offset <= 0 ? 'disabled' : '') + '>پێشوو</button>' +
      '<button class="btn tiny" id="gcExcelNext" ' + (offset + pageSize >= total ? 'disabled' : '') + '>دواتر</button></div></div>' +
      '<div class="table-wrap" tabindex="0" role="region" aria-label="ڕیزەکانی فایل"><table class="table"><thead><tr><th>Source</th><th>Category</th><th>Raw preview</th><th>Warnings</th><th>Status</th><th>Decision</th></tr></thead><tbody>' +
      (rows.map((row) => '<tr><td class="mono">' + esc(row.source_sheet) + ':' + row.source_row + '</td>' +
        '<td>' + esc(row.source_category) + '</td><td class="gc-excel-preview">' + esc(preview(row.raw_values)) + '</td>' +
        '<td>' + ((row.warnings || []).map((w) => '<span class="pill red">' + esc(w) + '</span>').join(' ') || '<span class="muted">—</span>') + '</td>' +
        '<td><span class="pill ' + statusClass(row.review_status) + '">' + esc(statusLabel(row.review_status)) + '</span></td>' +
        '<td class="gc-excel-decisions"><button class="btn tiny" data-row-status="accepted" data-row-id="' + row.id + '">پەسەند</button>' +
        '<button class="btn tiny" data-row-status="needs_mapping" data-row-id="' + row.id + '">Mapping</button>' +
        '<button class="btn tiny" data-row-status="rejected" data-row-id="' + row.id + '">ڕەت</button></td></tr>').join('')) +
      (rows.length ? '' : '<tr><td colspan="6"><div class="empty">row ـێک نییە.</div></td></tr>') +
      '</tbody></table></div></section>';

    const changePage = async target => {
      if (!host.isConnected || host.getAttribute('aria-busy') === 'true') return;
      host.setAttribute('aria-busy', 'true');
      window.gcExcelRowOffset = target;
      try { await renderRows(batchId); }
      catch (error) {
        if (!host.isConnected) return;
        window.gcExcelRowOffset = offset;
        alert(uiText(error.message));
      } finally { host.removeAttribute('aria-busy'); }
    };
    const previous = document.getElementById('gcExcelPrev');
    const next = document.getElementById('gcExcelNext');
    if (previous) previous.onclick = () => changePage(Math.max(0, offset - pageSize));
    if (next) next.onclick = () => changePage(offset + pageSize);

    document.querySelectorAll('[data-row-status]').forEach((button) => button.onclick = async () => {
      button.disabled = true;
      try {
        await post('review_row', { id: button.dataset.rowId, review_status: button.dataset.rowStatus });
        if (host.isConnected) await render();
      } catch (error) {
        alert(uiText(error.message));
        button.disabled = false;
      }
    });
    document.getElementById('gcExcelApprove').onclick = async () => {
      if (!confirm(uiText('ئەم batch ـە پەسەند بکرێت؟'))) return;
      try { await post('approve_batch', { batch_id: batchId }); if (host.isConnected) await render(); }
      catch (error) { alert(uiText(error.message)); }
    };
    document.getElementById('gcExcelReject').onclick = async () => {
      if (!confirm(uiText('ئەم batch ـە ڕەت بکرێتەوە؟'))) return;
      try { await post('reject_batch', { batch_id: batchId }); if (host.isConnected) await render(); }
      catch (error) { alert(uiText(error.message)); }
    };
  };
  window.gcStaffExcelRender = render;
})();
