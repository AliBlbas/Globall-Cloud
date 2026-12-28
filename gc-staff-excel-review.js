(() => {
  const uiText = value => window.GCLocale?.text(value) ?? value;
  const SUPABASE_URL = 'https://ahslifnthiwfkmaswjno.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_M4UtzEbCLwMCd9LanFWw5g_5b7-fWda';
  const ENDPOINT = `${SUPABASE_URL}/functions/v1/excel-import-control`;
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const text = (v) => String(v ?? '').trim();
  // Keep the browser preview, server staging and legacy importer in agreement.
  const category = (name) => {
    const n = String(name ?? '').normalize('NFKC').trim().toLowerCase()
      .replace(/[\s_\u2010-\u2015-]+/g, '_');
    if (n === '_' || /baraurd|mangana|dashboard|start_here|archive|monthly|roll_?up|summary/.test(n)) return 'reporting';
    if (/freight_entry|2026wshkani_barekra|shipment_intake/.test(n)) return 'shipment_intake';
    if (/expense_entry|rozhana/.test(n)) return 'expenses';
    if (/te?chw?y_*bar|shipping_*cost|7isab_*dargul/.test(n)) return 'expenses';
    if (/qasa|cash/.test(n)) return 'cash_ledger';
    if (/qard/.test(n)) return 'receivables';
    if (/7isab/.test(n)) return 'mixed_finance';
    if (/wshkani/.test(n)) return 'shipment_intake';
    return 'unclassified';
  };
  const customerCandidate = (value) => {
    const code = String(value ?? '').normalize('NFKC').trim().toUpperCase()
      .replace(/[٠-٩۰-۹]/g, d => String(d.charCodeAt(0) & 15))
      .replace(/[\u200e\u200f\u061c]/g, '').replace(/[\u2010-\u2015]/g, '-')
      .match(/^GC\s*-?\s*([0-9]{1,12})$/);
    return code ? 'GC-' + code[1] : '';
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
        const gcCodes = [...new Set(source.values.map(customerCandidate).filter(Boolean))];
        const warnings = [];
        if (['shipment_intake', 'receivables'].includes(kind) && !gcCodes.length) warnings.push('no_gc_code_candidate');
        if (gcCodes.length > 1) warnings.push('multiple_gc_candidates');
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
  const categoryName = kind => uiText(({
    receivables:'قەرزەکان', cash_ledger:'تۆماری سندوق', expenses:'خەرجییەکان',
    shipment_intake:'هاوردەی بار', cargo_import:'هاوردەی بار', mixed_finance:'داراییی تێکەڵ',
    reporting:'ڕیزی پوختە یان ڕاپۆرت'
  })[kind] || 'پەڕەی بێ پۆل');
  const statusLabel = status => uiText(({
    unreviewed:'پشکنین نەکراوە', accepted:'پەسەندکراو', needs_mapping:'پۆل دیاری بکە', rejected:'ڕەتکراوە',
    approved:'پەسەندکراو', committed:'هاوردەکراو'
  })[status] || 'لە پێداچوونەوەدایە');
  const statusClass = status => ({accepted:'good', approved:'good', needs_mapping:'danger', rejected:'muted'}[status] || 'warn');
  const warningName = code => uiText(({
    no_gc_code_candidate:'کۆدی GC دیار نییە', multiple_gc_candidates:'چەند کۆدی GC هەیە',
    sheet_header:'سەرپەڕەی خشتە', formula_error:'هەڵەی فۆرمولا',
    derived_report_do_not_import:'ڕیزی پوختە یان ڕاپۆرت', sheet_requires_manual_mapping:'پەڕەی بێ پۆل',
    mixed_finance_requires_manual_mapping:'داراییی تێکەڵ', wide_legacy_matrix_requires_manual_mapping:'خشتەی فراوان'
  })[String(code).split(':')[0]] || 'پێویستی بە پشکنینە');
  const editable = batch => ['prepared','uploaded','reviewing'].includes(batch?.import_status);
  const safeRow = row => {
    if (row.mapped_record_id || !Array.isArray(row.warnings) || row.warnings.length) return false;
    if (['cash_ledger','expenses'].includes(row.source_category)) return true;
    const codes = row.normalized_candidates?.gc_codes;
    return ['receivables','shipment_intake'].includes(row.source_category) &&
      Array.isArray(codes) && codes.length === 1 && /^GC-[0-9]{1,12}$/.test(codes[0]);
  };
  const number = input => Number.isSafeInteger(Number(input)) && Number(input) >= 0 ? Number(input) : 0;
  const flag = 'هەمان ناوەڕۆک لە فایلێکی تردا هەیە. پێش پەسەندکردن هەردووکیان بپشکنە.';
  const blockedText = 'پێش پەسەندکردن هەموو ڕیزەکان بپشکنە و کێشەکان چارەسەر بکە.';
  const invalid = 'فایلێکی دروست هەڵبژێرە. زۆرترین 10,000 ڕیز.';
  const unsaved = 'دۆخی تۆمارکردن پشتڕاست نەکرایەوە. لیستەکە نوێ بکەرەوە.';
  const changed = 'دۆخی فایل گۆڕاوە. دووبارە بیکەرەوە.';
  const needsReview = 'پێش پەسەندکردن پۆل یان زانیاریی ڕیزەکە پێویستی بە پشکنینە.';
  const errorText = reason => uiText(({
    excel_duplicate:flag, excel_pending:blockedText, excel_invalid:invalid, 'Invalid Excel batch':invalid,
    'Invalid Excel row':invalid, excel_closed:changed, excel_changed:changed, excel_mapping_required:needsReview
  })[reason] || unsaved);
  const openable = batches => batches.filter(editable);
  const fileList = (batches,active) => batches.map(b => {
    const review = b.review || {};
    const pending = number(review.unreviewed) + number(review.needs_mapping) + number(review.blocked);
    const stamp = window.GCDate ? window.GCDate.dateTime(b.created_at) : new Date(b.created_at).toLocaleString('en-GB');
    return `<button class="gc-file-button" type="button" data-excel-batch="${esc(b.id)}" aria-pressed="${b.id===active}">
      <span class="gc-file-name"><b translate="no" dir="auto">${esc(b.source_filename)}</b>
      <small>${esc(stamp)} · <bdi class="mono" translate="no">${esc(String(b.source_sha256 || '').slice(0,12))}</bdi></small></span>
      <span class="gc-file-status"><span class="pill ${statusClass(b.import_status)}">${esc(statusLabel(b.import_status))}</span>
        ${b.duplicate_active ? '<span class="pill red">وێنەی دووبارە</span>' : ''}</span>
      <span class="gc-file-amount"><span>کۆی ڕیزەکان</span> <b>${number(review.rows)}</b>
        ${editable(b) ? '<span>ڕیزی چاوەڕوان</span> <b>'+pending+'</b>' : ''}
      </span></button>`;
  }).join('') || '<div class="empty">هێشتا فایلێک بار نەکراوە.</div>';
  const sheetProfile = batch => {
    let sheets;
    try { sheets = JSON.parse(batch?.notes || '{}').workbook_profile?.sheets; } catch { return ''; }
    if (!Array.isArray(sheets) || !sheets.length) return '';
    return `<details class="card gc-excel-profile"><summary>پوختەی پەڕەکان</summary>
      <div class="gc-excel-sheet-grid">${sheets.filter(Boolean).map(sheet =>
        `<div class="gc-excel-sheet"><b translate="no" dir="auto">${esc(sheet.name)}</b>
         <span>${esc(categoryName(sheet.category))} · ${number(sheet.rows)}</span>
         ${number(sheet.formula_errors)?'<span class="pill red">هەڵەی فۆرمولا · '+number(sheet.formula_errors)+'</span>':''}
         <small translate="no">${esc(Array.isArray(sheet.header)? sheet.header.slice(0,4).join(' · '):'')}</small></div>`).join('')}
      </div></details>`;
  };
  let latest = 0;
  let activeFile = null;
  let saving = false;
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
      activeFile = batches.find(b=>b.id === window.gcExcelActiveBatch) || openable(batches)[0] || batches[0];
      const active = activeFile?.id || '';
      if (window.gcExcelLastBatch !== active) { window.gcExcelLastBatch = active; window.gcExcelRowOffset = 0; }
      window.gcExcelActiveBatch = active;
      view.innerHTML = `<div class="section-head"><div><h1>پێداچوونەوەی Excel</h1>
        <p>فایلەکان تەنها بۆ پشکنینن. پەسەندکردن هیچ بار یان پارەیەک تۆمار ناکات.</p></div>
        <div class="actions"><button class="btn primary gc-excel-upload" id="gcExcelChoose">+ <span>فایلی نوێ</span></button>
        <input id="gcExcelFile" type="file" accept=".xlsx,.xls,.csv" hidden>
        <button class="btn" id="gcExcelRefresh">نوێکردنەوە</button></div></div>
        <section class="card gc-excel-workspace"><div class="card-head"><h3>فایلەکان</h3><b>${batches.length}</b></div>
        <div class="gc-file-list">${fileList(batches,active)}</div></section>
        ${sheetProfile(activeFile)}<div id="gcExcelRows"></div>`;
      document.getElementById('gcExcelRefresh').onclick = render;
      document.querySelectorAll('[data-excel-batch]').forEach(button => button.onclick = async () => {
        if (saving) return;
        window.gcExcelActiveBatch = button.dataset.excelBatch;
        window.gcExcelRowOffset = 0;
        await render();
        if (activeFile?.id === button.dataset.excelBatch) document.getElementById('gcExcelRows')?.scrollIntoView({block:'start'});
      });
      document.getElementById('gcExcelChoose').onclick=()=>document.getElementById('gcExcelFile').click();
      document.getElementById('gcExcelFile').onchange = upload;
      if (active) await renderRows(active);
    } catch (error) {
      if (!current()) return;
      view.innerHTML='<div class="empty" role="alert">ڕیزەکان تەواو نەگەیشتن. دووبارە هەوڵ بدەرەوە.</div><button class="btn" id="gcExcelRefresh">نوێکردنەوە</button>';
      document.getElementById('gcExcelRefresh').onclick = render;
    }
  };
  const upload = async event => {
    const input=event.target, file=input.files?.[0];
    if (!file || saving) return;
    input.value='';
    if (file.size > 25 * 1024 * 1024) return alert(uiText('Excel فایلەکە نابێت لە 25MB زیاتر بێت.'));
    const button = document.getElementById('gcExcelChoose');
    button.disabled=true; button.classList.add('is-loading'); saving=true;
    try {
      const parsed = rowsFromWorkbook(await excelLibrary(), await file.arrayBuffer());
      if (!parsed.rows.length || parsed.rows.length>10000) return alert(uiText(invalid));
      const digest = await hash(file);
      if (!input.isConnected) return;
      const result = await post('upload_batch', { source_filename: file.name, source_size_bytes: file.size, source_sha256:digest, rows:parsed.rows, workbook_profile:parsed.profile });
      if (!input.isConnected) return;
      if (!result.batch?.id) throw new Error(unsaved);
      if (result.duplicate) alert(uiText('ئەم فایلە پێشتر بارکراوە. ڕیزەکان دووبارە نەکرانەوە.'));
      window.gcExcelActiveBatch = result.batch.id;
      window.gcExcelRowOffset = 0;
      await render();
    } catch (error) {
      if (input.isConnected) alert(errorText(error.message));
    } finally {
      saving=false; button.disabled=false; button.classList.remove('is-loading');
    }
  };
  const renderRows = async batchId => {
    const host = document.getElementById('gcExcelRows'); if (!host) return;
    const pageSize = 100;
    const offset = Math.max(0, Number(window.gcExcelRowOffset) || 0);
    const result = await api('?kind=rows&batch_id='+encodeURIComponent(batchId)+'&offset='+offset);
    if (!host.isConnected || activeFile?.id!==batchId || offset!==(Number(window.gcExcelRowOffset)||0)) return;
    const { rows,summary }=result;
    const total=number(result.total_count);
    if (!Array.isArray(rows) || !summary || result.total_count==null ||
        rows.length!==Math.min(pageSize, Math.max(total-offset,0)) ||
        ['accepted','unreviewed','rejected','needs_mapping'].reduce((n,key)=>n+number(summary[key]),0)!==total)
      throw new Error('Incomplete Excel response');
    const canReview=editable(activeFile);
    const mismatch=total!==activeFile.source_row_count;
    const pending=number(summary.unreviewed)+number(summary.needs_mapping);
    const blocked=number(activeFile.review?.blocked);
    const duplicate=activeFile.duplicate_active;
    const canApprove=canReview && !duplicate && !mismatch && !pending && !blocked && number(summary.accepted)>0;
    const controls=(row,status,label,disabled=false)=>
      `<button class="btn tiny" type="button" data-row-status="${status}" data-before="${esc(row.review_status)}"
        data-row-id="${esc(row.id)}" ${disabled||row.review_status===status?'disabled':''}>${label}</button>`;
    const rowPanel = row => {
      const raw=row.raw_values;
      const cells=Array.isArray(raw)? raw : Array.isArray(raw?.cells)
        ? raw.cells.map(cell=>String(cell?.column||'?')+': '+String(cell?.value??'')) : [];
      const visible=cells.filter(c=>c!==null && c!=='');
      const flags=[...new Set((Array.isArray(row.warnings)?row.warnings:[]).map(warningName))];
      const eligible=safeRow(row);
      if (!eligible && !flags.length && !row.mapped_record_id) flags.push(uiText(needsReview));
      const body=visible.map(esc).join(' · ');
      return `<article class="gc-file-row">
        <div class="gc-row-info"><div>
          <bdi dir="auto" translate="no">${esc(row.source_sheet)} · ${number(row.source_row)}</bdi>
          <span class="pill ${statusClass(row.review_status)}">${esc(statusLabel(row.review_status))}</span>
          <span class="muted">${esc(categoryName(row.source_category))}</span></div>
        ${visible.length>5 ? '<details><summary>وردەکاری ڕیز</summary><span translate="no" dir="auto">'+body+'</span></details>' :
          '<span translate="no" dir="auto">'+body+'</span>'}
        ${flags.length ? '<div class="gc-excel-note">'+flags.map(esc).join(' · ')+'</div>':''}</div>
        ${canReview && !row.mapped_record_id ? '<div class="gc-excel-decisions">' +
          controls(row,'accepted','پەسەند',!eligible) + controls(row,'needs_mapping','پۆل دیاری بکە') +
          controls(row,'rejected','ڕەت')+'</div>' : ''}
        </article>`;
    };
    host.innerHTML=`<section class="card gc-excel-rows">
      <div class="card-head"><div><h3>پشکنینی ڕیزەکان</h3>
        <bdi translate="no" class="gc-current-file">${esc(activeFile.source_filename)}</bdi></div>
        ${canReview ? '<div class="actions"><button class="btn" id="gcExcelReject">ڕەتکردنەوەی فایل</button>'+
          '<button class="btn primary" id="gcExcelApprove" '+(canApprove?'':'disabled')+'>دوایین پەسەندکردن</button></div>':'<span class="pill">تەنها بۆ خوێندنەوە</span>'}
      </div>
      ${duplicate ? '<p role="status" class="gc-excel-note">'+flag+'</p>':''}
      ${mismatch ? '<p class="gc-excel-note">ڕیزەکان تەواو نەگەیشتن. دووبارە هەوڵ بدەرەوە.</p>':''}
      ${blocked?'<p class="gc-excel-note"><span>ڕیزی بێ پۆل یان کێشەدار</span> · '+blocked+'</p>':''}
      ${canReview && !canApprove && !duplicate && !mismatch ? '<p class="muted">'+blockedText+'</p>':''}
      <div class="gc-file-totals"><span><span>کۆی ڕیزەکان</span> <b>${total}</b></span>
        <span><span>ڕیزی چاوەڕوان</span> <b>${pending}</b></span>
        <span><span>پەسەندکراو</span> <b>${number(summary.accepted)}</b></span>
        <span><span>ڕەتکراوە</span> <b>${number(summary.rejected)}</b></span></div>
      <div class="gc-excel-pager">
        <button class="btn tiny" id="gcExcelPrev" ${offset ? '' : 'disabled'}>پێشوو</button>
        <bdi dir="ltr">${total ? offset+1 : 0}–${offset+rows.length} / ${total}</bdi>
        <button class="btn tiny" id="gcExcelNext" ${offset+pageSize>=total?'disabled':''}>دواتر</button>
      </div>
      <div class="gc-file-rows">${rows.map(rowPanel).join('')}</div></section>`;
    const changePage = async target => {
      if (!host.isConnected || saving || host.getAttribute('aria-busy')==='true') return;
      host.setAttribute('aria-busy','true');
      window.gcExcelRowOffset=target;
      try { await renderRows(batchId); if(host.isConnected) host.scrollIntoView({block:'start'}); }
      catch {
        if (host.isConnected) {
          window.gcExcelRowOffset=offset;
          alert(uiText('ڕیزەکان تەواو نەگەیشتن. دووبارە هەوڵ بدەرەوە.'));
        }
      } finally { host.removeAttribute('aria-busy'); }
    };
    const save = async (button,action,data) => {
      if (!host.isConnected || !canReview || button.disabled || saving || host.hasAttribute('aria-busy')) return;
      saving=true; button.disabled=true;
      try {
        const result=await post(action,data);
        if (action==='review_row' ? String(result.row?.id)!==String(data.id) : result.batch?.id!==batchId) throw new Error(unsaved);
        if (host.isConnected) await render();
      } catch (error) {
        if (host.isConnected) { alert(errorText(error.message)); button.disabled=false; }
      } finally { saving=false; }
    };
    host.querySelector('#gcExcelPrev').onclick=()=>changePage(Math.max(0,offset-pageSize));
    host.querySelector('#gcExcelNext').onclick=()=>changePage(offset+pageSize);
    if(!canReview) return;
    host.querySelectorAll('[data-row-status]').forEach(button=>button.onclick=()=>save(button,'review_row',{
      id:button.dataset.rowId, review_status:button.dataset.rowStatus, expected_status:button.dataset.before
    }));
    host.querySelector('#gcExcelApprove').onclick=event=>{
      if (canApprove && confirm(uiText('ئەم فایلە پەسەند دەکەیت؟'))) void save(event.currentTarget,'approve_batch',{batch_id:batchId});
    };
    host.querySelector('#gcExcelReject').onclick=event=>{
      if (confirm(uiText('ئەم فایلە ڕەت دەکەیتەوە؟'))) void save(event.currentTarget,'reject_batch',{batch_id:batchId});
    };
  };
  window.gcStaffExcelRender = render;
})();
