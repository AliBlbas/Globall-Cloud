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
  const dateLabel = (value) => {
    if (!value) return '—';
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? esc(value) : (window.GCDate ? window.GCDate.short(parsed) : parsed.toLocaleDateString('en-GB'));
  };
  const localDate = () => {
    const d = new Date(Date.now() - new Date().getTimezoneOffset() * 60000);
    return d.toISOString().slice(0, 10);
  };
  const branchLabel = (value) => value === 'hawler' ? 'هەولێر' : value === 'dubai' ? 'دوبەی' : 'لقی نادیار · تۆماری کۆن';
  const directionLabel = (value) => ({
    opening: 'باڵانسی دەستپێک', in: 'پارەی هاتوو', out: 'پارەی چوو'
  }[value] || value || '—');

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
    const balances = Array.isArray(data.cash_balances) ? data.cash_balances : [];
    const entries = Array.isArray(data.cash_entries) ? data.cash_entries : [];
    const loans = Array.isArray(data.loans) ? data.loans : [];
    const transfers = Array.isArray(data.transfers) ? data.transfers : [];
    const legacyCount = Number(data.cash_legacy_unassigned_count || 0);
    const cashConfigs = [
      { branch: 'hawler', currency: 'IQD', title: 'قاسەی هەولێر · دینار' },
      { branch: 'hawler', currency: 'USD', title: 'قاسەی هەولێر · دۆلار' },
      { branch: 'dubai', currency: 'AED', title: 'قاسەی دوبەی · دەرھەم' },
      { branch: 'dubai', currency: 'USD', title: 'قاسەی دوبەی · دۆلار' }
    ];
    const cards = cashConfigs.map((item) => {
      const row = balances.find((x) => x.branch === item.branch && x.currency === item.currency);
      const rows = Number(row && row.entry_count || 0);
      const balance = rows ? money(row.balance, item.currency) : '—';
      const sub = rows ? count(rows) + ' مامەڵە · دوا تۆمار: ' + dateLabel(row.last_entry_date) : 'هێشتا مامەڵەی branch ـدار نییە';
      return '<article class="gc-cash-balance"><span>' + esc(item.title) + '</span><strong>' + esc(balance) + '</strong><small>' + esc(sub) + '</small></article>';
    }).join('');
    const entryRows = entries.slice(0, 15).map((row) => {
      const branch = branchLabel(row.branch);
      const details = [row.kind, row.note].filter(Boolean).join(' · ');
      return '<tr><td>' + esc(dateLabel(row.entry_date || row.created_at)) + '</td><td>' + esc(branch) + '</td><td>' + esc(row.currency) + '</td><td>' + esc(directionLabel(row.direction)) + '</td><td><b>' + esc(money(row.amount, row.currency)) + '</b></td><td>' + esc(details || '—') + '</td></tr>';
    }).join('') || '<tr><td colspan="6">هێشتا هیچ مامەڵەیەکی قاسە تۆمار نەکراوە.</td></tr>';
    const openLoans = loans.filter((row) => row.status === 'open');
    const loanSummary = (side) => {
      const rows = openLoans.filter((row) => row.side === side);
      const totals = ['IQD', 'USD', 'AED'].map((currency) => {
        const column = 'amount_' + currency.toLowerCase();
        const total = rows.reduce((sum, row) => sum + Number(row[column] || 0), 0);
        return total > 0 ? money(total, currency) : null;
      }).filter(Boolean);
      return { count: rows.length, totals: totals.length ? totals.join(' · ') : 'بڕی تۆمارکراو نییە' };
    };
    const hawlerLoans = loanSummary('hawler');
    const dubaiLoans = loanSummary('dubai');
    const loanRows = loans.slice(0, 12).map((row) => {
      const amounts = [];
      if (Number(row.amount_iqd || 0)) amounts.push(money(row.amount_iqd, 'IQD'));
      if (Number(row.amount_usd || 0)) amounts.push(money(row.amount_usd, 'USD'));
      if (Number(row.amount_aed || 0)) amounts.push(money(row.amount_aed, 'AED'));
      return '<tr><td>' + esc(dateLabel(row.entry_date || row.created_at)) + '</td><td>' + esc(branchLabel(row.side)) + '</td><td>' + esc(row.party || '—') + '</td><td><b>' + esc(amounts.join(' · ') || '—') + '</b></td><td>' + esc(row.status || '—') + '</td><td>' + esc(row.reference || '—') + '</td></tr>';
    }).join('') || '<tr><td colspan="6">تۆماری قەرز نییە.</td></tr>';
    const transferRows = transfers.slice(0, 6).map((row) => {
      const from = branchLabel(row.from_branch).replace(' · تۆماری کۆن', '');
      const to = branchLabel(row.to_branch).replace(' · تۆماری کۆن', '');
      const amounts = [];
      if (Number(row.amount_iqd || 0)) amounts.push(money(row.amount_iqd, 'IQD'));
      if (Number(row.amount_usd || 0)) amounts.push(money(row.amount_usd, 'USD'));
      if (Number(row.amount_aed || 0)) amounts.push(money(row.amount_aed, 'AED'));
      return '<tr><td>' + esc(dateLabel(row.entry_date || row.created_at)) + '</td><td>' + esc(from) + ' → ' + esc(to) + '</td><td>' + esc(row.party || '—') + '</td><td>' + esc(amounts.join(' · ') || '—') + '</td><td>' + esc(row.status || '—') + '</td></tr>';
    }).join('') || '<tr><td colspan="5">هێشتا گواستنەوەیەک نییە.</td></tr>';

    return '<div class="gc-cash-head"><div><div class="gc-cash-eyebrow">قاسەی لق · IQD / USD / AED</div><h3>قاسەی هەولێر و دوبەی</h3><div class="gc-cash-muted">باڵانسەکان بە پێی لق و دراو جیاکراونەتەوە؛ هیچ دراوێک بە نرخێکی نەسەلمێنراو ناگۆڕدرێت.</div></div><button class="gc-cash-add" type="button" id="gcCashToggle" aria-expanded="false" aria-controls="gcCashForm">+ تۆمارکردنی مامەڵەی قاسە</button></div>' +
      '<div class="gc-cash-grid">' + cards + '</div>' +
      (legacyCount ? '<div class="gc-cash-warning">ئاگاداری: ' + count(legacyCount) + ' تۆماری کۆنی قاسە هەن کە لق و شوێنیان دیاری نەکراوە. ئەمانە لە باڵانسی هەولێر یان دوبەی هەژمار نەکراون تا پشکنین و دڵنیاییان لێبکرێتەوە.</div>' : '') +
      '<div class="gc-cash-subgrid"><div class="gc-cash-mini"><span class="gc-cash-muted">قەرزی کراوەی هەولێر · ' + count(hawlerLoans.count) + ' تۆمار</span><b style="font-size:12px;line-height:1.8">' + esc(hawlerLoans.totals) + '</b></div><div class="gc-cash-mini"><span class="gc-cash-muted">قەرزی کراوەی دوبەی · ' + count(dubaiLoans.count) + ' تۆمار</span><b style="font-size:12px;line-height:1.8">' + esc(dubaiLoans.totals) + '</b></div><div class="gc-cash-mini"><span class="gc-cash-muted">تۆماری گواستنەوە</span><b>' + count(transfers.length) + '</b></div></div>' +
      '<details style="margin-top:12px"><summary style="cursor:pointer;color:#8fe2e9;font-weight:800;padding:8px 2px">وردەکاری قەرزەکان · ' + count(loans.length) + '</summary><div class="gc-cash-table-wrap" tabindex="0" role="region" aria-label="وردەکاریی قەرزەکان"><table><thead><tr><th>بەروار</th><th>لق</th><th>لایەن</th><th>بڕ</th><th>دۆخ</th><th>Reference</th></tr></thead><tbody>' + loanRows + '</tbody></table></div></details>' +
      '<div class="gc-cash-muted">دوایین مامەڵەکانی قاسە</div><div class="gc-cash-table-wrap" tabindex="0" role="region" aria-label="دوایین مامەڵەکانی قاسە"><table><thead><tr><th>بەروار</th><th>لق</th><th>دراو</th><th>جۆر</th><th>بڕ</th><th>تێبینی</th></tr></thead><tbody>' + entryRows + '</tbody></table></div>' +
      '<details style="margin-top:12px"><summary style="cursor:pointer;color:#8fe2e9;font-weight:800;padding:8px 2px">گواستنەوە نێوان لقەکان · ' + count(transfers.length) + '</summary><div class="gc-cash-table-wrap" tabindex="0" role="region" aria-label="گواستنەوە نێوان لقەکان"><table><thead><tr><th>بەروار</th><th>ڕێڕەوی پارە</th><th>لایەن</th><th>بڕ</th><th>دۆخ</th></tr></thead><tbody>' + transferRows + '</tbody></table></div></details>' +
      '<form id="gcCashForm" class="gc-cash-form" hidden>' +
        '<div class="gc-cash-head"><div><h3>تۆمارکردنی مامەڵەی نوێ</h3><div class="gc-cash-muted">تۆمارەکان زیاد دەکرێن؛ مێژووی مامەڵەی کۆن دەستکاری یان ناسڕدرێتەوە.</div></div></div>' +
        '<div class="gc-cash-form-grid">' +
          '<label>لق<select name="branch" id="gcCashBranch"><option value="hawler">هەولێر</option><option value="dubai">دوبەی</option></select></label>' +
          '<label>دراو<select name="currency" id="gcCashCurrency"><option value="IQD">IQD · دینار</option><option value="USD">USD · دۆلار</option></select></label>' +
          '<label>جۆری مامەڵە<select name="direction"><option value="opening">باڵانسی دەستپێک</option><option value="in">پارەی هاتوو</option><option value="out">پارەی چوو</option></select></label>' +
          '<label>بڕ<input name="amount" type="number" min="0.01" step="0.01" inputmode="decimal" required placeholder="0.00"></label>' +
          '<label id="gcCashFxWrap">نرخ · 1 دۆلار = <span id="gcCashFxCurrency">IQD</span><input name="usd_to_local" id="gcCashFx" type="number" min="0.000001" step="0.000001" inputmode="decimal" placeholder="نرخی ڕاستەقینە بنووسە"></label>' +
          '<label>بەروار<input name="entry_date" type="date" value="' + localDate() + '" required></label>' +
          '<label>پۆل / جۆری خەرجی<input name="kind" maxlength="80" placeholder="وەک: گواستنەوە، خەرجی ئۆفیس..."></label>' +
          '<label style="grid-column:1/-1">تێبینی<textarea name="note" maxlength="1000" placeholder="وردەکاریی مامەڵە..."></textarea></label>' +
        '</div>' +
        '<div class="gc-cash-form-actions"><button class="gc-cash-save" type="submit" id="gcCashSave">پاشەکەوتکردنی مامەڵە</button><button class="gc-cash-cancel" type="button" id="gcCashCancel">هەڵوەشاندنەوە</button></div>' +
        '<div class="gc-cash-status" id="gcCashStatus" aria-live="polite"></div>' +
      '</form>';
  }

  function bindModule(section, view, data) {
    const toggle = section.querySelector('#gcCashToggle');
    const form = section.querySelector('#gcCashForm');
    const branch = section.querySelector('#gcCashBranch');
    const currency = section.querySelector('#gcCashCurrency');
    const fxWrap = section.querySelector('#gcCashFxWrap');
    const fxInput = section.querySelector('#gcCashFx');
    const fxCurrency = section.querySelector('#gcCashFxCurrency');
    const status = section.querySelector('#gcCashStatus');
    const save = section.querySelector('#gcCashSave');
    toggle.addEventListener('click', () => {
      form.hidden = !form.hidden;
      toggle.setAttribute('aria-expanded', String(!form.hidden));
      toggle.textContent = form.hidden ? '+ تۆمارکردنی مامەڵەی قاسە' : 'داخستنی فۆڕم';
    });
    section.querySelector('#gcCashCancel').addEventListener('click', () => {
      form.reset();
      form.querySelector('[name="entry_date"]').value = localDate();
      form.hidden = true;
      toggle.setAttribute('aria-expanded','false');
      toggle.focus();
      toggle.textContent = '+ تۆمارکردنی مامەڵەی قاسە';
      status.textContent = '';
      updateCurrency();
    });
    function updateCurrency() {
      const allowed = branch.value === 'dubai' ? ['AED', 'USD'] : ['IQD', 'USD'];
      const previous = currency.value;
      currency.innerHTML = allowed.map((code) => '<option value="' + code + '">' + code + '</option>').join('');
      currency.value = allowed.includes(previous) ? previous : allowed[0];
      const isUsd = currency.value === 'USD';
      fxWrap.hidden = isUsd;
      fxInput.required = !isUsd;
      fxInput.disabled = isUsd;
      fxInput.value = isUsd ? '1' : '';
      fxCurrency.textContent = currency.value;
    }
    branch.addEventListener('change', updateCurrency);
    currency.addEventListener('change', updateCurrency);
    updateCurrency();

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (save.disabled) return;
      const client = window.gcSupabase;
      if (!client) {
        status.textContent = 'پەیوەندی Supabase بەردەست نییە.';
        return;
      }
      const formData = new FormData(form);
      const selectedBranch = String(formData.get('branch') || '');
      const selectedCurrency = String(formData.get('currency') || '');
      const direction = String(formData.get('direction') || '');
      const amount = Number(formData.get('amount'));
      const usdToLocal = selectedCurrency === 'USD' ? 1 : Number(formData.get('usd_to_local'));
      if (!['hawler', 'dubai'].includes(selectedBranch)) {
        status.textContent = 'لقی هەڵبژێردراو دروست نییە.';
        return;
      }
      const validCurrency = selectedBranch === 'hawler' ? ['IQD', 'USD'].includes(selectedCurrency) : ['AED', 'USD'].includes(selectedCurrency);
      if (!validCurrency || !['opening', 'in', 'out'].includes(direction)) {
        status.textContent = 'لق، دراو یان جۆری مامەڵە نادروستە.';
        return;
      }
      if (!Number.isFinite(amount) || amount <= 0) {
        status.textContent = 'بڕی مامەڵە دەبێت لە سفر گەورەتر بێت.';
        return;
      }
      if (!Number.isFinite(usdToLocal) || usdToLocal <= 0) {
        status.textContent = 'نرخی گۆڕینی دراو دروست بنووسە.';
        return;
      }
      save.disabled = true;
      save.textContent = 'تۆمار دەکرێت...';
      status.textContent = 'پەسەندکردنی دەسەڵات و تۆمارکردن...';
      let committed = false;
      try {
        const userResult = await client.auth.getUser();
        const user = userResult && userResult.data && userResult.data.user;
        if (userResult.error || !user) throw new Error('Session ـی ستاف پشتڕاست نەکرایەوە.');
        const fxRate = selectedCurrency === 'USD' ? 1 : 1 / usdToLocal;
        const row = {
          branch: selectedBranch,
          currency: selectedCurrency,
          direction,
          amount,
          fx_rate_to_usd: fxRate,
          kind: String(formData.get('kind') || '').trim() || null,
          entry_date: String(formData.get('entry_date') || localDate()),
          note: String(formData.get('note') || '').trim() || null,
          recorded_by: user.id,
          source: 'staff_console',
          source_ref: 'gc-cash-' + (crypto.randomUUID ? crypto.randomUUID() : (Date.now() + '-' + Math.random().toString(16).slice(2)))
        };
        const result = await client.from('ledger_cash_entries').insert(row);
        if (result.error) throw result.error;
        committed = true;
        status.textContent = 'مامەڵەکە تۆمار کرا. باڵانسەکان نوێ دەکرێنەوە...';
        try {
          const refreshed = await getFinanceData();
          if (!refreshed) throw new Error('Session ـی ستاف پاش تۆمارکردن نەخوێندرایەوە.');
          if (!section.isConnected || !view.contains(section)) return;
          if (!hasLedger(refreshed)) throw new Error('زانیاریی قاسەکان بە تەواوی نەگەیشت.');
          section.innerHTML = makeMarkup(refreshed);
          bindModule(section, view, refreshed);
        } catch (refreshError) {
          status.textContent = 'مامەڵەکە بە سەرکەوتوویی پاشەکەوت کرا؛ بەڵام نوێکردنەوەی پیشاندان سەرکەوتوو نەبوو. تکایە پەڕەکە reload بکە. هۆکار: ' + (refreshError && refreshError.message ? refreshError.message : String(refreshError));
        }
      } catch (error) {
        status.textContent = (committed ? 'مامەڵەکە پاشەکەوت کرا، بەڵام نوێکردنەوەی داتا هەڵەی تێدا بوو: ' : 'تۆمارکردن سەرکەوتوو نەبوو: ') + (error && error.message ? error.message : String(error));
      }
      finally {
        save.disabled = false;
        save.textContent = 'پاشەکەوتکردنی مامەڵە';
      }
    });
  }

  // The main Finance response already contains the ledger snapshot. Only a
  // fallback response or a newly saved entry needs a separate ledger request.
  async function mountIfFinance(snapshot) {
    const view = document.getElementById('view');
    const search = view?.querySelector('#financeSearch');
    if (!search || view.querySelector('#' + MODULE_ID)) return;
    addStyle();
    const section = document.createElement('section');
    section.id = MODULE_ID;
    section.className = 'gc-branch-cash';
    section.innerHTML = '<div role="status">زانیاریی قاسەکان بار دەکرێن…</div>';
    const anchor = view.querySelector('.finance-debt-card') || view.querySelector('.grid-kpi');
    if (anchor) anchor.before(section);
    else view.prepend(section);
    const current = () => section.isConnected && search.isConnected && view.contains(search);
    try {
      const data = hasLedger(snapshot) ? snapshot : await getFinanceData();
      if (!current()) return;
      if (!hasLedger(data)) throw new Error('زانیاریی قاسەکان بە تەواوی نەگەیشت.');
      section.innerHTML = makeMarkup(data);
      bindModule(section, view, data);
    } catch (error) {
      if (!current()) return;
      section.innerHTML = '<div class="gc-cash-warning" role="alert">بەشی قاسەکان بار نەبوو. ' +
        esc(error.message || '') + ' <button type="button" class="btn" data-cash-retry>دووبارە هەوڵ بدەرەوە</button></div>';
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
