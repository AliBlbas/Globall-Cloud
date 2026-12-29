(() => {
  'use strict';

  const SUPABASE_URL = 'https://ahslifnthiwfkmaswjno.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_M4UtzEbCLwMCd9LanFWw5g_5b7-fWda';
  const FINANCE_URL = SUPABASE_URL + '/functions/v1/finance-control';
  const MODULE_ID = 'gc-branch-cash-module';
  const hasLedger = data => Array.isArray(data?.cash_balances) && Array.isArray(data?.cash_entries);

  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
  const money = (value, currency) => Number(value || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2, maximumFractionDigits: 2
  }) + ' ' + currency;
  const count = (value) => Number(value || 0).toLocaleString('en-US');
  const words = {
    lockedPeriod: ['ئەم ماوەیە داخراوە. بۆ ڕاستکردنەوە پەیوەندی بە خاوەنکار بکە.','هذه الفترة مقفلة. راجع المالك للتصحيح.','Cash is locked for that date. Contact the owner for corrections.'],
    submitted: ['ئەم داواکارییە پێشتر تۆمار کراوە. باڵانس نوێ بکەرەوە.','سُجل هذا الطلب سابقاً. حدّث الرصيد.','This entry was already submitted. Refresh balances.'],
    opening: ['باڵانسی دەستپێک', 'الرصيد الافتتاحي', 'Opening balance'],
    in: ['پارەی هاتوو', 'قبض', 'Cash in'],
    out: ['پارەی چوو', 'صرف', 'Cash out'],
    unknown: ['لق دیاری نەکراوە', 'الفرع غير محدد', 'Unassigned branch'],
    last: ['دوا تۆمار', 'آخر حركة', 'Last entry'],
    none: ['هێشتا مامەڵە نییە', 'لا توجد حركات بعد', 'No entries yet'],
    heading: ['قاسەی هەولێر و دوبەی', 'صندوقا أربيل ودبي', 'Erbil and Dubai cash balances'],
    hint: ['باڵانسی هەر لقێک بە دراوی خۆی پیشان دەدرێت.', 'يُعرض رصيد كل فرع بعملته الأصلية.', 'Each balance is shown in its original currency.'],
    add: ['تۆمارکردنی مامەڵەی قاسە', 'تسجيل حركة صندوق', 'New cash entry'],
    hide: ['داخستنی فۆڕم', 'إغلاق النموذج', 'Close form'],
    legacy: ['تۆماری کۆن لقەکەیان دیاری نەکراوە و لە باڵانسی لقەکاندا نین.', 'حركة قديمة بلا فرع، غير محسوبة ضمن أرصدة الفروع.', 'older entries have no branch and are excluded from branch balances.'],
    openLoans: ['قەرزی کراوە', 'الديون المفتوحة', 'Open loans'],
    loans: ['وردەکاریی قەرزەکان', 'تفاصيل الديون', 'Loan details'],
    transfers: ['گواستنەوەی نێوان لقەکان', 'التحويلات بين الفروع', 'Interbranch transfers'],
    recent: ['دوایین مامەڵەکانی قاسە', 'أحدث حركات الصندوق', 'Recent cash entries'],
    party: ['لایەن', 'الطرف', 'Counterparty'],
    newHint: ['مامەڵەیەکی نوێ زیاد دەکرێت. مێژووی مامەڵەکان بەجێ دەمێنێت.', 'تُضاف حركة جديدة مع الاحتفاظ بالسجل السابق.', 'A new entry is added and earlier records are preserved.'],
    fx: ['نرخی گۆڕینەوە', 'سعر الصرف', 'Exchange rate'],
    kind: ['پۆل یان جۆری خەرجی', 'الفئة أو نوع المصروف', 'Category or expense type'],
    kindHint: ['گواستنەوە یان خەرجی ئۆفیس', 'نقل أو مصاريف المكتب', 'Transport or office expenses'],
    noteHint: ['وردەکاریی مامەڵە', 'تفاصيل الحركة', 'Entry details'],
    invalid: ['لق، دراو، بەروار یان جۆری مامەڵە نادروستە.', 'تحقق من الفرع والعملة والتاريخ ونوع الحركة.', 'Check branch, currency, date and entry type.'],
    rateBad: ['نرخی گۆڕینەوە بە دروستی بنووسە.', 'أدخل سعر صرف صحيحاً.', 'Enter a valid exchange rate.'],
    refreshing: ['مامەڵەکە تۆمار کرا. باڵانس نوێ دەکرێتەوە…', 'تم التسجيل. جارٍ تحديث الرصيد…', 'Entry saved. Refreshing balances…'],
    savedStale: ['مامەڵەکە تۆمار کرا. پەڕەکە نوێ بکەرەوە بۆ بینینی باڵانس. دووبارە تۆماری مەکە.', 'تم التسجيل. حدّث الصفحة لرؤية الرصيد ولا تسجّل الحركة مجدداً.', 'Entry saved. Reload to see the balance. Do not enter it again.'],
    loadingCash: ['زانیاریی قاسەکان بار دەکرێت…', 'جارٍ تحميل الصناديق…', 'Loading cash balances…'],
    cashError: ['بەشی قاسەکان بار نەبوو.', 'تعذّر تحميل أرصدة الصناديق.', 'Cash balances could not be loaded.'],
    noSession: ['تکایە دووبارە بچۆ ژوورەوە.', 'يرجى تسجيل الدخول مجدداً.', 'Please sign in again.'],
    open: ['کراوە', 'مفتوح', 'Open'],
    closed: ['داخراو', 'مغلق', 'Closed'],
    settled: ['یەکلاییکراوە', 'تمت التسوية', 'Settled'],
    confirmed: ['پشتڕاستکراوە', 'مؤكد', 'Confirmed'],
    pending: ['چاوەڕوان', 'قيد الانتظار', 'Pending'],
    completed: ['تەواوبوو', 'مكتمل', 'Completed'],
    repaid: ['دراوەتەوە', 'مُسدّد', 'Repaid'],
    recorded: ['تۆمارکراو', 'مسجل', 'Recorded'],
    unassigned: ['دیاری نەکراو', 'غير محدد', 'Unassigned'],
    retryBalance: ['نوێکردنەوەی باڵانس', 'تحديث الرصيد', 'Refresh balances'],
    searchCash: ['گەڕان لە قاسە بە لق، دراو یان تێبینی', 'البحث في الصندوق بالفرع أو العملة أو الملاحظة', 'Search cash by branch, currency or note'],
  };
  const locale = () => window.gcStaffFinanceLocale;
  const t = key => Object.hasOwn(words,key) ? (locale()?.pick(...words[key]) || words[key][0]) : locale()?.t(key) || '';
  const dateLabel = value => locale()?.date(value,false) || '—';
  const localDate = () => new Date(Date.now()+3*3600000).toISOString().slice(0,10);
  const branchLabel = value => ['hawler','dubai'].includes(value) ? t(value) : t('unknown');
  const snapshots = new WeakMap();
  const fmt = (value,currency) => `<bdi dir="ltr">${esc(money(value,currency))}</bdi>`;
  const amounts = row => ['IQD','USD','AED'].map(currency => {
    const value = Number(row['amount_'+currency.toLowerCase()] || 0);
    return value ? fmt(value,currency) : '';
  }).filter(Boolean).join(' · ') || '—';
  const cell = text => `<bdi>${esc(text || '—')}</bdi>`;
  const table = (key,columns) => `<div class="gc-cash-table-wrap" tabindex="0" role="region" aria-label="${t(key)}">
    <table class="gc-fin-grid"><thead><tr>${columns.map(k => `<th scope="col">${t(k)}</th>`).join('')}</tr></thead><tbody data-cash-rows="${key}"></tbody></table></div>
    <div class="gc-fin-pages" data-cash-pages="${key}" hidden>
      <button class="btn" type="button" data-prev>${t('prevPage')}</button>
      <bdi dir="ltr" aria-live="polite"></bdi>
      <button class="btn" type="button" data-next>${t('nextPage')}</button>
    </div>`;
  const entryCols = ['date','branch','currency','type','amount','note'];
  const loanCols = ['date','branch','party','amount','status','reference'];
  const transferCols = ['date','route','party','amount','status'];
  function cashRows(section,key,columns,rows,render) {
    const body = section.querySelector(`[data-cash-rows="${key}"]`);
    const nav = section.querySelector(`[data-cash-pages="${key}"]`);
    let page = 0;
    const search = key === 'recent' && section.querySelector('[data-cash-search]');
    const draw = () => {
      const q = search ? search.value.trim().toLowerCase() : '';
      const visible = q ? rows.filter(x => [branchLabel(x.branch),x.branch,x.currency,t(x.direction),x.kind,x.note,x.amount].some(v => String(v || '').toLowerCase().includes(q))) : rows;
      const pages = Math.ceil(visible.length/15);
      body.innerHTML = visible.slice(page*15,(page+1)*15).map(row => `<tr>${render(row).map((value,i) =>
        `<td data-label="${t(columns[i])}"><div>${value}</div></td>`).join('')}</tr>`).join('') ||
        `<tr><td colspan="${columns.length}">${t(rows.length ? 'noResults' : 'noRows')}</td></tr>`;
      nav.hidden = pages < 2;
      nav.querySelector('bdi').textContent = `${page+1} / ${pages}`;
      nav.querySelector('[data-prev]').disabled = page === 0;
      nav.querySelector('[data-next]').disabled = page >= pages-1;
    };
    nav.querySelector('[data-prev]').onclick = () => { page--; draw(); };
    nav.querySelector('[data-next]').onclick = () => { page++; draw(); };
    if (search) search.oninput = () => { page = 0; draw(); };
    draw();
  }

  const addStyle = () => {
    if (document.getElementById('gc-branch-cash-style')) return;
    const style = document.createElement('style');
    style.id = 'gc-branch-cash-style';
    style.textContent = [
      '#gc-branch-cash-module{margin:14px 0 18px;padding:16px;border:1px solid rgba(91,139,171,.34);border-radius:18px;background:linear-gradient(145deg,rgba(12,38,58,.98),rgba(5,20,35,.98));color:#edf7ff;box-shadow:0 12px 36px rgba(0,0,0,.16)}',
      '#gc-branch-cash-module .gc-cash-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px}',
      '#gc-branch-cash-module .gc-cash-eyebrow{font:800 10px/1.6 system-ui,sans-serif;letter-spacing:1.3px;color:#62dce7}',
      '#gc-branch-cash-module h3{margin:2px 0 4px;font-size:18px}',
      '#gc-branch-cash-module .gc-cash-muted{color:#9eb7ca;font-size:12px;line-height:1.7}',
      '#gc-branch-cash-module .gc-cash-add{border:0;border-radius:11px;padding:11px 15px;background:linear-gradient(135deg,#4edbe5,#00adbf);color:#05202d;font-weight:900;cursor:pointer;min-height:42px}',
      '#gc-branch-cash-module .gc-cash-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px}',
      '#gc-branch-cash-module .gc-cash-balance{padding:12px;border:1px solid rgba(104,151,181,.26);border-radius:13px;background:rgba(21,53,75,.68);min-width:0}',
      '#gc-branch-cash-module .gc-cash-balance span{display:block;color:#a9c1d2;font-size:11px;line-height:1.6}',
      '#gc-branch-cash-module .gc-cash-balance strong{display:block;font-size:clamp(15px,2.7vw,21px);margin:7px 0;overflow-wrap:anywhere}',
      '#gc-branch-cash-module .gc-cash-balance small{color:#83cbd3;font-size:10px}',
      '#gc-branch-cash-module .gc-cash-warning{margin:12px 0;padding:11px 13px;border:1px solid rgba(242,181,91,.45);border-radius:11px;background:rgba(117,75,20,.18);color:#ffd79d;font-size:12px;line-height:1.8}',
      '#gc-branch-cash-module .gc-cash-subgrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px;margin:12px 0}',
      '#gc-branch-cash-module .gc-cash-mini{padding:10px 12px;border-radius:11px;background:rgba(17,47,67,.75);border:1px solid rgba(104,151,181,.22)}',
      '#gc-branch-cash-module .gc-cash-mini b{display:block;font-size:18px;margin-top:4px}',
      '#gc-branch-cash-module .gc-cash-table-wrap{overflow:auto;margin-top:13px;border:1px solid rgba(104,151,181,.2);border-radius:12px}',
      '#gc-branch-cash-module table{width:100%;min-width:620px;border-collapse:collapse;font-size:12px}',
      '#gc-branch-cash-module th,#gc-branch-cash-module td{padding:10px 11px;border-bottom:1px solid rgba(104,151,181,.16);text-align:right;vertical-align:middle}',
      '#gc-branch-cash-module th{color:#8fe2e9;font-weight:800;background:rgba(20,55,77,.8)}',
      '#gc-branch-cash-module td{color:#d6e5ee}',
      '#gc-branch-cash-module .gc-cash-form{margin-top:14px;padding:13px;border:1px solid rgba(78,219,229,.4);border-radius:13px;background:rgba(4,22,37,.78)}',
      '#gc-branch-cash-module .gc-cash-form[hidden]{display:none!important}',
      '#gc-branch-cash-module .gc-cash-form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}',
      '#gc-branch-cash-module label{display:grid;gap:5px;color:#bbcedc;font-size:11px;font-weight:700}',
      '#gc-branch-cash-module input,#gc-branch-cash-module select,#gc-branch-cash-module textarea{width:100%;min-width:0;min-height:42px;padding:9px 10px;border:1px solid rgba(115,159,188,.38);border-radius:9px;background:#0a2134;color:#f4fbff;font:inherit;font-size:13px;box-sizing:border-box}',
      '#gc-branch-cash-module textarea{min-height:70px;resize:vertical}',
      '#gc-branch-cash-module .gc-cash-form-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}',
      '#gc-branch-cash-module .gc-cash-save{background:#38d0db;color:#05202d;border:0;border-radius:9px;padding:10px 16px;font-weight:900;min-height:42px}',
      '#gc-branch-cash-module .gc-cash-cancel{background:#17354d;color:#e5f0f7;border:1px solid #34566f;border-radius:9px;padding:10px 16px;min-height:42px}',
      '#gc-branch-cash-module .gc-cash-status{margin-top:9px;color:#a8dce2;font-size:12px;line-height:1.7}',
      '@media(max-width:720px){#gc-branch-cash-module{padding:12px}.gc-cash-grid{grid-template-columns:repeat(2,minmax(0,1fr))!important}.gc-cash-subgrid{grid-template-columns:1fr 1fr!important}}',
      '@media(max-width:430px){#gc-branch-cash-module .gc-cash-form-grid{grid-template-columns:1fr}.gc-cash-subgrid{grid-template-columns:1fr!important}.gc-cash-head{align-items:stretch!important}.gc-cash-add{width:100%}}'
    ].join('');
    document.head.appendChild(style);
  };

  async function getFinanceData() {
    const client = window.gcSupabase;
    if (!client) throw new Error('پەیوەندی Supabase ئامادە نییە.');
    const sessionResult = await client.auth.getSession();
    const session = sessionResult && sessionResult.data && sessionResult.data.session;
    if (!session || !session.access_token) return null;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(FINANCE_URL, {
        signal: controller.signal,
        method: 'GET',
        cache: 'no-store',
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: 'Bearer ' + session.access_token
        }
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || ('Finance API ' + response.status));
      return payload;
    } finally { clearTimeout(timeout); }
  }

  function makeMarkup(data) {
    const balances = data.cash_balances, loans = data.loans || [], transfers = data.transfers || [];
    const legacyCount = Number(data.cash_legacy_unassigned_count || 0);
    const configs = [['hawler','IQD'],['hawler','USD'],['dubai','AED'],['dubai','USD']];
    const cards = configs.map(([branch,currency]) => {
      const row = balances.find(x => x.branch === branch && x.currency === currency);
      const rows = Number(row?.entry_count || 0);
      const label = rows ? `${count(rows)} · ${t('last')} ${dateLabel(row.last_entry_date)}` : t('none');
      return `<article class="gc-cash-balance"><span>${t(branch)} · ${currency}</span><strong>${rows ? fmt(row.balance,currency) : '—'}</strong><small>${esc(label)}</small></article>`;
    }).join('');
    const loanCard = side => {
      const open = loans.filter(row => row.status === 'open' && row.side === side);
      const sums = {};
      for (const key of ['amount_iqd','amount_aed','amount_usd']) sums[key] = open.reduce((n,row) => n + Number(row[key] || 0),0);
      return `<div class="gc-cash-mini"><span class="gc-cash-muted">${t('openLoans')} · ${t(side)} (${count(open.length)})</span><b>${amounts(sums)}</b></div>`;
    };
    return `<div class="gc-cash-head"><div><div class="gc-cash-eyebrow">${t('cashHeading')}</div>
      <h3>${t('heading')}</h3><div class="gc-cash-muted">${t('hint')}</div></div>
      <button class="gc-cash-add" type="button" id="gcCashToggle" aria-expanded="false" aria-controls="gcCashForm">+ ${t('add')}</button></div>
      <form id="gcCashForm" class="gc-cash-form" hidden novalidate>
        <div class="gc-cash-head"><div><h3>${t('add')}</h3><div class="gc-cash-muted">${t('newHint')}</div></div></div>
        <div class="gc-cash-form-grid">
          <label>${t('branch')}<select name="branch" id="gcCashBranch"><option value="hawler">${t('hawler')}</option><option value="dubai">${t('dubai')}</option></select></label>
          <label>${t('currency')}<select name="currency" id="gcCashCurrency"></select></label>
          <label>${t('type')}<select name="direction">${['opening','in','out'].map(key => `<option value="${key}">${t(key)}</option>`).join('')}</select></label>
          <label>${t('amount')}<input name="amount" type="number" min="0.01" step="0.01" dir="ltr" inputmode="decimal" required placeholder="0.00"></label>
          <label id="gcCashFxWrap">${t('fx')} <bdi dir="ltr">1 USD = <span id="gcCashFxCurrency">IQD</span></bdi><input name="usd_to_local" id="gcCashFx" type="number" min="0.000001" step="0.000001" dir="ltr" inputmode="decimal" required></label>
          <label>${t('date')}<input name="entry_date" type="date" value="${localDate()}" required></label>
          <label>${t('kind')}<input name="kind" dir="auto" maxlength="80" placeholder="${t('kindHint')}"></label>
          <label style="grid-column:1/-1">${t('note')}<textarea name="note" dir="auto" maxlength="1000" placeholder="${t('noteHint')}"></textarea></label>
        </div>
        <div class="gc-cash-form-actions"><button class="gc-cash-save" type="submit" id="gcCashSave">${t('save')}</button>
          <button class="gc-cash-cancel" type="button" id="gcCashCancel">${t('cancel')}</button></div>
        <div class="gc-cash-status" id="gcCashStatus" role="status" aria-live="polite"></div>
      </form>
      <div class="gc-cash-grid">${cards}</div>
      ${legacyCount ? `<div class="gc-cash-warning">${count(legacyCount)} ${t('legacy')}</div>` : ''}
      <div class="gc-cash-subgrid">${loanCard('hawler')}${loanCard('dubai')}
        <div class="gc-cash-mini"><span class="gc-cash-muted">${t('transfers')}</span><b>${count(transfers.length)}</b></div></div>
      <details data-cash-group="loans"><summary>${t('loans')} · ${count(loans.length)}</summary>${table('loans',loanCols)}</details>
      <details data-cash-group="transfers"><summary>${t('transfers')} · ${count(transfers.length)}</summary>${table('transfers',transferCols)}</details>
      <div class="gc-cash-head"><h3>${t('recent')}</h3><input class="field" type="search" data-cash-search placeholder="${t('searchCash')}" aria-label="${t('searchCash')}"></div>
      ${table('recent',entryCols)}`;
  }

  function bindModule(section, view, data, previous) {
    const owner = window.gcStaffIdentity;
    const snapshot = {owner,data};
    snapshots.set(section,snapshot);
    const current = () => section.isConnected && view.contains(section) && owner === window.gcStaffIdentity && snapshots.get(section) === snapshot;
    const find = selector => section.querySelector(selector);
    const toggle = find('#gcCashToggle'), form = find('#gcCashForm'), branch = find('#gcCashBranch'), currency = find('#gcCashCurrency');
    const fxWrap = find('#gcCashFxWrap'), fxInput = find('#gcCashFx'), fxCurrency = find('#gcCashFxCurrency');
    const status = find('#gcCashStatus'), save = find('#gcCashSave'), cancel = find('#gcCashCancel');
    const entryDate = row => esc(dateLabel(row.entry_date || row.created_at));
    const stateLabel = row => cell(t(row.status) || row.status);
    cashRows(section,'loans',loanCols,data.loans || [],row =>
      [entryDate(row),branchLabel(row.side),cell(row.party),amounts(row),stateLabel(row),cell(row.reference)]);
    cashRows(section,'transfers',transferCols,data.transfers || [],row => [
      entryDate(row),[branchLabel(row.from_branch),branchLabel(row.to_branch)].join(locale()?.dir === 'ltr' ? ' → ' : ' ← '),
      cell(row.party),amounts(row),stateLabel(row),
    ]);
    cashRows(section,'recent',entryCols,data.cash_entries,row => [
      entryDate(row),branchLabel(row.branch),cell(row.currency),cell(t(row.direction) || row.direction),
      fmt(row.amount,row.currency),cell([row.kind,row.note].filter(Boolean).join(' · ')),
    ]);
    const expand = open => {
      form.hidden = !open;
      toggle.setAttribute('aria-expanded',String(open));
      toggle.textContent = open ? t('hide') : '+ '+t('add');
    };
    toggle.onclick = () => expand(form.hidden);
    cancel.onclick = () => {
      form.reset();
      branch.value = 'hawler';
      currency.value = 'IQD';
      form.elements.entry_date.value = localDate();
      expand(false);
      toggle.focus();
      status.textContent = '';
      snapshot.errorKey = '';
      updateCurrency();
    };
    function updateCurrency() {
      const allowed = branch.value === 'dubai' ? ['AED','USD'] : ['IQD','USD'];
      const oldValue = currency.value;
      currency.innerHTML = allowed.map(code => `<option value="${code}">${code}</option>`).join('');
      currency.value = allowed.includes(oldValue) ? oldValue : allowed[0];
      const usd = currency.value === 'USD';
      fxWrap.hidden = usd;
      fxInput.required = !usd;
      fxInput.disabled = usd;
      const localRate = data.conversion_rates?.[currency.value] || (currency.value === 'IQD' && data.exchange_rate_usd_iqd);
      fxInput.value = usd ? '1' : Number(localRate) > 0 ? String(localRate) : '';
      fxCurrency.textContent = currency.value;
    }
    branch.onchange = currency.onchange = updateCurrency;
    const draft = previous?.querySelector('#gcCashForm');
    if (draft) branch.value = draft.elements.branch.value;
    updateCurrency();
    if (draft) {
      currency.value = draft.elements.currency.value;
      updateCurrency();
      for (const field of draft.elements) if (field.name) form.elements[field.name].value = field.value;
      expand(!draft.hidden);
      for (const detail of previous.querySelectorAll('[data-cash-group][open]')) find(`[data-cash-group="${detail.dataset.cashGroup}"]`).open = true;
      const search = find('[data-cash-search]');
      search.value = previous.querySelector('[data-cash-search]')?.value || '';
      search.oninput();
    }
    const busy = on => {
      form.setAttribute('aria-busy',String(on));
      toggle.disabled = on;
      for (const el of form.elements) el.disabled = on;
      if (!on) fxInput.disabled = currency.value === 'USD';
      save.textContent = t(on ? 'saving' : 'save');
    };
    const fail = (key,field) => {
      snapshot.errorKey = key;
      status.textContent = t(key);
      if (field) { field.setAttribute('aria-invalid','true'); field.focus(); }
    };
    // A language change may recreate the finance cards. Keep a recorded entry
    // locked when the subsequent balance request failed.
    const savedStale = () => {
      snapshot.stale = true;
      busy(true);
      form.setAttribute('aria-busy','false');
      save.textContent = t('saved');
      status.textContent = t('savedStale');
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'btn';
      retry.textContent = t('retryBalance');
      retry.onclick = () => { if (current()) window.gcStaffLoadTab('finance',true); };
      status.append(' ',retry);
    };
    const prior = snapshots.get(previous);
    if (prior?.owner===owner && prior.request) snapshot.request=prior.request;
    if (prior?.stale) savedStale();
    else if (prior?.errorKey) fail(prior.errorKey);
    form.oninput = event => { event.target.removeAttribute('aria-invalid'); snapshot.errorKey = ''; status.textContent = ''; };
    form.onsubmit = async event => {
      event.preventDefault();
      if (!current() || save.disabled) return;
      const client = window.gcSupabase;
      if (!client) return fail('noSession');
      const values = Object.fromEntries(new FormData(form));
      const amount = Number(values.amount), usdToLocal = values.currency === 'USD' ? 1 : Number(values.usd_to_local);
      const allowed = values.branch === 'hawler' ? ['IQD','USD'] : values.branch === 'dubai' ? ['AED','USD'] : [];
      if (!allowed.includes(values.currency) || !['opening','in','out'].includes(values.direction)) return fail('invalid',branch);
      if (!form.elements.entry_date.validity.valid) return fail('invalid',form.elements.entry_date);
      if (!Number.isFinite(amount) || amount <= 0 || !form.elements.amount.validity.valid || !Number.isSafeInteger(Math.round(amount*100))) return fail('invalidAmount',form.elements.amount);
      if (!Number.isFinite(usdToLocal) || usdToLocal <= 0 || !fxInput.validity.valid ||
          (values.currency === 'IQD' && (usdToLocal < 500 || usdToLocal >= 10000 || Math.round(usdToLocal * 100) / 100 !== usdToLocal))) {
        return fail('rateBad',fxInput);
      }
      busy(true);
      status.textContent = t('saving');
      let committed = false;
      try {
        const {data:identity,error} = await client.auth.getUser();
        if (!current()) return;
        if (error || !identity?.user?.id || identity.user.id !== owner?.id) { busy(false); return fail('noSession'); }
        const user = identity.user, fxRate = 1 / usdToLocal;
        if (!Number.isFinite(fxRate) || fxRate <= 0) { busy(false); return fail('rateBad',fxInput); }
        const row = {
          branch:values.branch, currency:values.currency, direction:values.direction, amount,
          fx_rate_to_usd: fxRate, kind:values.kind.trim() || null, entry_date:values.entry_date,
          note:values.note.trim() || null, recorded_by: user.id, source: 'staff_console',
        };
        // An interrupted reply may follow a successful insert. Reuse the unique
        // source reference only for the same person and the same draft.
        const identityKey=JSON.stringify(row);
        if(snapshot.request?.identityKey!==identityKey) snapshot.request={identityKey,ref:'gc-cash-'+crypto.randomUUID()};
        row.source_ref=snapshot.request.ref;
        const result = await client.from('ledger_cash_entries').insert(row);
        if (result.error) throw result.error;
        committed = true;
        if (!current()) return;
        status.textContent = t('refreshing');
        const refreshed = await getFinanceData();
        if (!current()) return;
        if (!hasLedger(refreshed)) throw new Error('Cash unavailable');
        section.innerHTML = makeMarkup(refreshed);
        bindModule(section,view,refreshed);
        const message = document.createElement('p');
        message.setAttribute('role','status');
        message.textContent = t('saved');
        section.prepend(message);
      } catch (issue) {
        if (!current()) return;
        if (committed) return savedStale();
        busy(false);
        fail(issue?.message==='gc_period_locked'?'lockedPeriod':issue?.code==='23505'?'submitted':'saveFailed');
      } finally {
        if (snapshot.relabel && current()) {
          section.remove();
          void mountIfFinance(data,section);
        }
      }
    };
  }

  // The main Finance response already contains the ledger snapshot. Only a
  // fallback response or a newly saved entry needs a separate ledger request.
  async function mountIfFinance(snapshot,previous) {
    const view = document.getElementById('view');
    const search = view?.querySelector('#financeSearch');
    if (!search || view.querySelector('#' + MODULE_ID)) return;
    addStyle();
    const owner = window.gcStaffIdentity;
    const prior = snapshots.get(previous);
    const reuse = prior && owner && prior.owner === owner;
    // Keep the customer register directly below its balance shortcuts.
    // On a partial response, keep the warning and the section links above cash.
    const anchor = view.querySelector('#financeCard') || view.querySelector('.finance-debt-card') || view.querySelector('.grid-kpi');
    // Preserve the one live submit handler until its write and read-back finish.
    if (reuse && previous.querySelector('#gcCashForm[aria-busy="true"]')) {
      prior.relabel = true;
      if (anchor) anchor.before(previous);
      else view.prepend(previous);
      return;
    }
    const section = document.createElement('section');
    section.id = MODULE_ID;
    section.className = 'gc-branch-cash';
    section.innerHTML = '<div role="status">'+t('loadingCash')+'</div>';
    if (anchor) anchor.before(section);
    else view.prepend(section);
    const current = () => section.isConnected && search.isConnected && view.contains(search) && owner === window.gcStaffIdentity;
    try {
      const data = reuse ? prior.data : hasLedger(snapshot) ? snapshot : await getFinanceData();
      if (!current()) return;
      if (!hasLedger(data)) throw new Error('زانیاریی قاسەکان بە تەواوی نەگەیشت.');
      section.innerHTML = makeMarkup(data);
      bindModule(section,view,data,reuse ? previous : null);
    } catch (error) {
      if (!current()) return;
      section.innerHTML = `<div class="gc-cash-warning" role="alert">${t('cashError')}
        <button type="button" class="btn" data-cash-retry>${t('retry')}</button></div>`;
      section.querySelector('[data-cash-retry]').onclick = () => {
        if (!current()) return;
        section.remove();
        void mountIfFinance();
      };
    }
  }
  window.gcStaffBranchCashMount = mountIfFinance;
  void mountIfFinance();
})();
