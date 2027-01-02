(() => {
  'use strict';
  const uiText = value => window.GCLocale?.text(value) ?? value;

  /*
   * Staff Console — کارگۆ: باری وشکانی، ئاسمانی و دەریایی بۆ هەولێر.
   *   Dubai: land, air, sea · China: air, sea · USA: air (all sea loads use CBM)
   * Replaces the "barekra" workbook sheet and the per-customer WhatsApp groups:
   * receive goods at the origin with photos and the parcel's tracking number,
   * ship the load, photograph and weigh in Erbil, price per kg or CBM, deliver,
   * and send each step to the customer.
   * Every rule (roles, prices, branches, routes, duplicate parcels) is enforced
   * by the cargo-loads Edge Function; this module only shows what it returns.
   */
  if (window.__gcStaffCargoLoads20261211) return;

  const SUPABASE_URL = 'https://ahslifnthiwfkmaswjno.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_M4UtzEbCLwMCd9LanFWw5g_5b7-fWda';
  const ENDPOINT = SUPABASE_URL + '/functions/v1/cargo-loads';
  const MAX_PHOTOS = 8; // Per multipart request, also the limit for proof of delivery and arrival.
  const ORIGIN_PHOTOS = 1000;
  const PHOTO_PAGE = 12;
  const photoLimit = id => id === 'glPhotoIn' ? ORIGIN_PHOTOS : MAX_PHOTOS;

  const ROUTES = { dubai: ['land', 'air', 'sea'], china: ['air', 'sea'], usa: ['air'] };
  const ORIGIN = { dubai: ['دوبەی', 'DUBAI'], china: ['چین', 'CHINA'], usa: ['ئەمریکا', 'USA'] };
  const MODE = { land: ['باری وشکانی', '🚛', 'LAND', 'وشکانی'], air: ['باری ئاسمانی', '✈️', 'AIR', 'ئاسمانی'], sea: ['باری دەریایی', '🚢', 'SEA', 'دەریایی'] };
  const MODES = ['land', 'air', 'sea'];
  // RTL layout: China is the right card, then USA, then Dubai, matching the Staff Console reference.
  const REGION_ORDER = ['china', 'usa', 'dubai'];
  const REGION_MODES = { dubai: ['air', 'sea', 'land'], usa: ['air'], china: ['air', 'sea'] };
  const REGION_EMOJI = { dubai: '🇦🇪', china: '🇨🇳', usa: '🇺🇸' };
  const CODE_PREFIX = { 'dubai/air': 'DXB-AIR', 'dubai/sea': 'DXB-SEA', 'china/air': 'CN-AIR', 'china/sea': 'CN-SEA', 'usa/air': 'US-AIR' };
  const originsFor = (mode) => Object.keys(ROUTES).filter((o) => ROUTES[o].includes(mode));
  const allRoutes = () => MODES.flatMap((m) => originsFor(m).map((o) => ({ origin: o, mode: m })));
  const oName = (o) => ORIGIN[o]?.[0] || String(o || '');
  // Rows from before routes existed are Dubai land loads, billed per kg.
  const routeOf = (l) => { const mode = l?.mode || 'land'; return { origin: l?.origin || 'dubai', mode, unit: l?.billing_unit || (mode === 'sea' ? 'cbm' : 'kg') }; };
  const unitName = (u) => u === 'cbm' ? 'CBM' : 'kg';
  const originPhase = l => !l.registered_in_erbil && (l.status === 'receiving'
    || (l.status === 'shipped' && !Number(l.arrived_lines) && !Number(l.weight_kg)));
  const weightTitle = initial => initial ? 'کێشی سەرەتایی' : 'کێشی هەولێر';
  function lineWeight(item, initial) {
    const value = moneyNumber(initial ? item.dubai_weight_kg : item.weight_kg);
    return initial && !(value > 0) ? null : value;
  }
  // This is a visual check for two KG values on this exact row. Billing
  // still uses the Erbil measurement and the load's existing unit.
  function weightGap(item, measured) {
    if (item.registered_in_erbil || (Number(item.cartons_in_erbil) > 0 &&
        Number(item.cartons_in_erbil) < Number(item.cartons_expected))) return '';
    const from = Math.round(Number(item.dubai_weight_kg) * 100), to = Math.round(Number(measured) * 100);
    if (![from,to].every(n => Number.isSafeInteger(n) && n > 0) || from === to) return '';
    return '<span>' + esc(uiText('جیاوازیی کێش لەگەڵ سەرەتا')) + '</span> '
      + U((to > from ? '+' : '−') + num(Math.abs(to - from) / 100) + ' kg')
      + ' · <span>' + esc(uiText('کێشی هەمان ڕیز بپشکنە.')) + '</span>';
  }
  const canWeighAtOrigin = (l, i, can) => l.status === 'receiving' && !l.registered_in_erbil
    && !i.registered_in_erbil && !i.erbil_arrived_at && !i.delivered_at && i.updated_at
    && (can.rates || (can.origins || []).includes(routeOf(l).origin));
  const routeText = (r) => MODE[r.mode][3] + ' · ' + oName(r.origin) + ' ← هەولێر';
  const routeBadge = (l) => { const r = routeOf(l); return '<span class="gl-route gl-route-' + r.mode + '">' + esc(MODE[r.mode][3] + ' · ' + oName(r.origin)) + '</span>'; };
  const storedRoute = (() => {
    try {
      const mode = localStorage.getItem('gcLoadsMode');
      const origin = localStorage.getItem('gcLoadsOrigin');
      return MODES.includes(mode) ? { mode, origin: ROUTES[origin]?.includes(mode) ? origin : 'all' } : null;
    } catch { return null; }
  })();

  const S = { can: {}, loads: [], load: null, items: [], summary: null, typeCache: {}, mode: storedRoute?.mode || 'land', modeChosen: Boolean(storedRoute), origin: storedRoute?.origin || 'all', filter: 'all', q: '', selected: new Set(), loadId: null, want: null,
    // Set by gc-cargo-sections: the region a Cargo tab is locked to, where «back» returns, and the tab that owns this view.
    region: null, modeByRegion: {}, back: null, backLabel: '', ctx: null };

  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v, d = 2) => (v === null || v === undefined || v === '') ? '—' : Number(v).toLocaleString('en-US', { maximumFractionDigits: d });
  const usd = (v) => (v === null || v === undefined) ? '—' : Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '$';
  const iqd = (v) => (v === null || v === undefined) ? '—' : Math.round(Number(v)).toLocaleString('en-US') + ' IQD';
  // What the database will bill: whole cents. A plain product is now and then a cent off, and its dinars differ.
  const bill = (qty, rate) => Math.round(Number((qty * rate * 100).toFixed(6))) / 100;
  const ltr = (v) => '<bdi class="mono" dir="ltr">' + esc(v) + '</bdi>';
  // Numbers with a unit ("14.2 kg", "35,784 IQD") read backwards inside right-to-left text unless isolated.
  const U = (v) => '<bdi dir="ltr">' + esc(v) + '</bdi>';
  const kg = (v) => U(num(v) + ' kg');
  const cbm = (v) => U(num(v, 3) + ' CBM');
  // WhatsApp text: one line per element so each line takes its own direction.
  const waHtml = (t) => String(t || '').split('\n').map((line) => '<div dir="auto">' + (esc(line) || '&nbsp;') + '</div>').join('');
  const day = (v) => { if (!v) return '—'; const d = new Date(v); return Number.isNaN(d.getTime()) ? esc(v) : d.toLocaleDateString('en-GB'); };
  // Use the same device time zone as the Staff Console. Never infer a dispatch
  // time from the opening date, a missing value or a date-only import.
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const dispatchTime = (value) => {
    if (!value) return '—';
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '—';
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return esc(value.split('-').reverse().join('/'));
    const two = n => String(n).padStart(2, '0');
    const label = (window.GCDate?.short(date) || day(date)) + ' · ' + two(date.getHours()) + ':' + two(date.getMinutes());
    return '<time class="gl-dispatched" datetime="' + date.toISOString() + '" dir="ltr" title="' + esc(deviceZone) + '">' + esc(label) + '</time>';
  };

  // A single table keeps narrow and wide screens in sync, including columns
  // gated by permissions. Only the columns marked by the view can be folded.
  function fitTables(root, originalHeadings) {
    root.querySelectorAll('.table-wrap > table.gl-table:not(.gl-record-table)').forEach(table => {
      const head = table.tHead?.rows[0], body = table.tBodies[0];
      if (!head || !body) return;
      const headers = Array.from(head.cells);
      if (Array.from(body.rows).some(row => row.cells.length !== headers.length)) return;
      const fold = headers.some(th => th.hasAttribute('data-extra'));
      const toggleColumn = (row, tag) => {
        const cell = document.createElement(tag);
        cell.className = 'gl-expand-cell';
        row.append(cell);
        return cell;
      };
      const wrap = table.parentElement;
      wrap.classList.add('gl-record-wrap');
      wrap.tabIndex = 0;
      table.classList.add('gl-record-table');
      // Explicit roles keep the row and column associations in WebKit when
      // compact layouts switch the native table display to a grid.
      table.setAttribute('role', 'table');
      table.tHead.setAttribute('role', 'rowgroup');
      body.setAttribute('role', 'rowgroup');
      head.setAttribute('role', 'row');
      if (fold) toggleColumn(head, 'th').textContent = 'زانیاریی زیاتر';
      for (const th of head.cells) {
        th.setAttribute('role', 'columnheader');
        th.scope = 'col';
      }
      for (const row of body.rows) {
        row.setAttribute('role', 'row');
        const name = row.querySelector('.mono')?.textContent || row.cells[0].textContent;
        headers.forEach((th, i) => {
          const cell = row.cells[i];
          cell.setAttribute('role', 'cell');
          if (th.hasAttribute('data-extra')) cell.classList.add('gl-secondary');
          if (th.hasAttribute('data-wide')) cell.classList.add('gl-wide');
          if (th.textContent && cell.hasChildNodes()) cell.dataset.heading = originalHeadings?.[i] || th.textContent;
        });
        if (!fold) continue;
        const cell = toggleColumn(row, 'td');
        cell.setAttribute('role', 'cell');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn gl-expand';
        const setOpen = open => {
          row.classList.toggle('gl-expanded', open);
          button.setAttribute('aria-expanded', String(open));
          button.textContent = open ? 'کەمتر' : 'زانیاریی زیاتر';
          button.setAttribute('aria-label', button.textContent + ' · ' + name);
        };
        setOpen(false);
        button.addEventListener('click', event => {
          event.stopPropagation();
          setOpen(!row.classList.contains('gl-expanded'));
        });
        cell.append(button);
      }
    });
  }
  const today = () => { const d = new Date(Date.now() - new Date().getTimezoneOffset() * 60000); return d.toISOString().slice(0, 10); };
  const STATUS = {
    receiving: ['وەرگرتن لە دوبەی', 'warn'],
    shipped: ['لە ڕێگادایە', ''],
    arrived: ['گەیشتە هەولێر', 'mint'],
    closed: ['داخراو', 'red'],
  };
  // A load may have reached the warehouse while unloading is still in
  // progress. Never infer completion from a timestamp or a rounded percent.
  function receipt(l) {
    if (!l || l.cartons_expected == null || (l.registered_in_erbil && !l.lines)) return null;
    const expected = Number(l.cartons_expected), scanned = Number(l.cartons_in_erbil);
    const unknown = Number(l.carton_lines_unknown || 0);
    if (![expected,scanned,unknown].every(n => Number.isSafeInteger(n) && n >= 0) || scanned > expected) return null;
    const done = expected > 0 && scanned === expected && !unknown && l.receipt_status === 'complete';
    const state = done ? 'complete' : scanned ? 'partial' : 'pending';
    const label = done ? 'وەرگرتن تەواوە' : scanned ? 'بەشێکی گەیشتووە' : 'چاوەڕێی پشکنینی کارتۆنەکان';
    return { expected, scanned, missing:expected-scanned, unknown, state, label, done };
  }
  function receiptShort(l) {
    if (l?.registered_in_erbil) return '<span class="gl-receipt-short">لە هەولێر تۆمارکراوە</span>';
    const c = receipt(l);
    if (!c || l.status !== 'arrived') return '';
    return '<span class="gl-receipt-short" data-receipt="'+c.state+'">'
      + (c.expected ? U(num(c.scanned,0)+' / '+num(c.expected,0)) : '')
      + (c.missing ? ' · '+U(num(c.missing,0))+' <span>کارتۆن ماوە</span>' : ' <span>'+c.label+'</span>')+'</span>';
  }
  function receiptPanel(l, action = false) {
    const c = receipt(l);
    if (!c || l.status === 'receiving' || (c.done && l.registered_in_erbil)) return '';
    const percent = c.expected && (c.missing || c.done) ? Math.floor(c.scanned*100/c.expected) : null;
    return '<section class="gl-receipt" data-receipt="'+c.state+'">'
      + '<div class="gl-receipt-title"><b><span>وەرگرتنی بار</span> '+ltr(l.load_code)+'</b>'
      + '<span class="pill '+(c.done ? 'mint' : 'warn')+'">'+c.label+'</span></div>'
      + (c.expected ? '<div class="gl-receipt-count"><strong>'+U(num(c.scanned,0)+' / '+num(c.expected,0))+'</strong>'
        + (c.missing ? '<span>'+U(num(c.missing,0))+' <span>کارتۆن ماوە</span></span>' : '')
        + (percent == null ? '' : '<bdi dir="ltr">'+percent+'%</bdi>')+'</div>' : '')
      + (percent == null ? '' : '<progress aria-label="وەرگرتنی بار" max="'+c.expected+'" value="'+c.scanned+'"></progress>')
      + (c.unknown || (!c.missing && !c.done) ? '<span class="gl-receipt-note">ژمارەی کارتۆنی هەندێک ڕیز دیاری نەکراوە.</span>' : '')
      + (action && ops()?.receiptList && S.can?.erbil && ['shipped','arrived'].includes(l.status) ?
        '<button type="button" class="btn" data-open-receipts>لیستی وەرگرتنی هەولێر</button>' : '')
      + (action && !c.done && l.lines > 0 ? '<button type="button" class="btn" data-show-missing>پیشاندانی ڕیزە ناتەواوەکان</button>' : '')
      + '</section>';
  }
  const statusPill = (s, origin, load) => {
    const progress = s === 'arrived' && receipt(load);
    const toEnter = s === 'arrived' && load?.registered_in_erbil && Number(load.declared_cartons || 0) > Number(load.boxes || 0);
    const [label, cls] = toEnter ? ['تۆمارکردن ماوە', 'warn'] : progress ? [progress.label, progress.done ? 'mint' : 'warn'] : STATUS[s] || [s, ''];
    return '<span class="pill ' + cls + '">' + esc(s === 'receiving' && origin ? 'وەرگرتن لە ' + oName(origin) : label) + '</span>';
  };
  const PAY = { unpaid: ['نەدراوە', 'red'], partial: ['بەشێکی دراوە', 'warn'], paid: ['دراوە', 'mint'] };
  const payPill = (s) => { const [label, cls] = PAY[s] || PAY.unpaid; return '<span class="pill ' + cls + '">' + label + '</span>'; };
  const carrierName = (name) => {
    const n = String(name || '').trim();
    return (!n || /^dargul$/i.test(n)) ? 'تێچوی بار' : n;
  };

  const KU_ERRORS = [
    [/Check all cartons and the Erbil handover status|Check the Erbil handover list/i,'هەموو کارتۆنەکان و دۆخی گەیاندن لە هەولێر بپشکنە.'],
    [/The carton or its contents changed/i, 'لیستی پارسێلەکان گۆڕاوە. پێش داخستن دووبارە بیپشکنە.'],
    [/Check the selected waybills|Choose 1 to 5000 waybills/i, 'بۆ هەر کارتۆنێک لە 1 تا 5000 پارسێل هەڵبژێرە.'],
    [/Check the customer code and status|Choose a registered customer/i, 'کۆدی کڕیار و چالاکبوونی ئەکاونتەکە بپشکنە.'],
    [/The load has left the warehouse/i, 'بارەکە نێردراوە. تەنها دەتوانیت ستیکەرەکە چاپ بکەیتەوە.'],
    [/Resolve the hold or damage report/i, 'سەرەتا کێشەی ڕاگرتن یان زیانی کاڵاکە چارەسەر بکە.'],
    [/This label was cancelled/i, 'ئەم ستیکەرە بە کردنەوەی کارتۆنەکە هەڵوەشاوەتەوە.'],
    [/Reopen the carton before/i, 'پێش گۆڕینی ئەم پارسێلانە کارتۆنەکە بکەرەوە.'],
    [/Scan the outer carton label/i, 'لە هەولێر ستیکەری دەرەوەی کارتۆنەکە سکان بکە.'],
    [/label_multiple_parcels/, 'زیاتر لە یەک ژمارەی گەیاندن هەیە. تەنها یەک پارسێل پیشان بدە.'],
    [/no longer receiving/i, 'ئەم بارە ئیتر کاڵا وەرناگرێت. بارێکی نوێ بکەرەوە.'],
    [/load is closed/i, 'ئەم بارە داخراوە. سەرەتا بیکەرەوە.'],
    [/Customer (GC-[A-Z0-9-]+) was not found/i, (m) => 'کڕیاری ' + m[1] + ' نەدۆزرایەوە.'],
    [/GC customer code is not valid/i, 'کۆدی GC دروست نییە.'],
    [/Invalid photo tracking/i, 'تراک نەمبەری هەر وێنەیەک بپشکنە.'],
    [/Photo tracking belongs/i, 'ژمارەیەک سەر بە بار یان کڕیارێکی ترە. وێنەکان بپشکنە.'],
    [/Parcel counts changed/i, 'ڕیزەکە دووبارە بکەرەوە. بۆ تراک نەمبەر تەنها پێش بەستەبەندی دەتوانیت پارچە و بۆکس بگۆڕیت.'],
    [/Check photo quantities/i, 'ژمارەی پارچە و تراک نەمبەرەکان و ستیکەرەکان بپشکنە.'],
    [/Scan customer changed/i, 'کڕیارەکە گۆڕاوە یان ناچالاکە. کۆدی کڕیار دووبارە بپشکنە.'],
    [/Check photo customer/i, 'کۆدی GC یان ناوی کڕیاری بێ کۆد بپشکنە.'],
    [/Photo batch expired/i, 'ماوەی ناردنی وێنەکان تەواو بوو. دووبارە تۆمارکردن دابگرە.'],
    [/Photo batch incomplete/i, 'وێنەکان بە تەواوی نەگەیشتن. دووبارە تۆمارکردن دابگرە.'],
    [/Photo batch changed/i, 'زانیارییەکانی تۆمارەکە گۆڕاون. تکایە وێنەکان و کڕیارەکە بپشکنە.'],
    [/Photo upload failed/i, 'ناردنی وێنە سەرنەکەوت؛ هیچ تۆمار نەکرا. دووبارە هەوڵ بدە.'],
    [/Unsupported photo type/i, 'تەنها وێنەی JPEG، PNG، WebP یان HEIC.'],
    [/12 MB/i, 'هەر وێنەیەک دەبێت لە 12MB کەمتر بێت.'],
    [/At most \d+ photos/i, 'لە یەک جاردا زۆرترین ' + MAX_PHOTOS + ' وێنە.'],
    [/boxes or pieces/i, 'ژمارەی کارتۆن یان دانە بنووسە.'],
    [/arrive in Erbil before delivery/i, 'کاڵا دەبێت سەرەتا بگاتە هەولێر.'],
    [/weight or add photos/i, 'کێش بنووسە یان وێنە زیاد بکە.'],
    [/must be more than 0|must be a number/i, 'ژمارەیەکی دروست بنووسە.'],
    [/parcel was already received/i, 'ئەم پارسێلە پێشتر وەرگیراوە.'],
    [/Invalid replacement number/i, 'ژمارەی تراکینگ دروست نییە'],
    [/Tracking number must be/i, 'ژمارەی تراکینگ دروست نییە (4 تا 60 پیت یان ژمارە).'],
    [/loads go by|Origin must be/i, 'ئەم جۆرە بارە بۆ ئەو شوێنە نییە.'],
    [/Already exists/i, 'ئەم ژمارەی بارە پێشتر هەیە.'],
    [/300 numbers waiting/i, 'ئەم کڕیارە 300 ژمارەی چاوەڕوانکراوی هەیە؛ با هەندێکیان بگەن یان هەڵیانبوەشێنەوە.'],
    [/1 to 50 tracking numbers/i, 'لە یەک جاردا 1 تا 50 ژمارەی تراکینگ بنووسە.'],
    [/customer is not active/i, 'ئەم کڕیارە ناچالاکە.'],
    [/Only a waiting number/i, 'تەنها ژمارەی چاوەڕوانکراو هەڵدەوەشێتەوە؛ ئەمە پێشتر گەیشتووە یان هەڵوەشاوەتەوە.'],
    [/Expected cartons/i, 'ژمارەی کارتۆن 1 تا 9999 بێت.'],
    [/GC customer code is required/i, 'کۆدی GC ـی کڕیار بنووسە.'],
    [/Permission required|Forbidden|Only /i, 'ئەم کردارە بۆ ڕۆڵەکەت ڕێگەپێدراو نییە.'],
    [/Unauthorized/i, 'چوونەژوورەوە بەسەرچووە. پەڕەکە نوێ بکەرەوە.'],
    [/changed meanwhile/i, 'بارەکە لەم ماوەیەدا گۆڕاوە. نوێی بکەرەوە.'],
    [/At most \d+ stickers|how many stickers/i, 'ژمارەی ستیکەر لە 1 تا 300 بێت.'],
    [/registered in advance for another customer/i, 'ئەم پارسێلە پێشوەختە بۆ کڕیارێکی دیکە تۆمارکراوە.'],
    [/Scan session/i, 'سکانەکە دووبارە بکەرەوە (ژمارەی سکان نەناسرا).'],
    [/parcel numbers of this scan/i, 'هیچ پارسێلێک لەم سکانەدا تۆمار نەکرابوو.'],
    [/unique sticker codes/i, 'ستیکەرەکان دروست نەبوون؛ دووبارە هەوڵ بدە.'],
  ];
  KU_ERRORS.unshift(
    [/customer requested storage|On hold in Erbil/i,'بە داوای کڕیار لە کۆگای هەولێر هێڵدراوەتەوە.'],
    [/office pickup only/i,'تەنها لە ئۆفیسی هەولێر وەردەگیرێت.'],
    [/Erbil request/i,'داواکاریی هەولێر بپشکنە و لیستەکە نوێ بکەرەوە.'],
    [/Check the recipient and carrier/i,'ناوی وەرگر و گەیەنەر بپشکنە.'],
    // Loads and goods registered in Erbil
    [/arrival day must be/i,'ڕۆژی گەیشتن دەبێت لە ساڵی ڕابردوودا بێت و لە ئەمڕۆ تێنەپەڕێت.'],
    [/cannot leave after it arrived/i,'ڕۆژی بەڕێکەوتن ناکرێت لە دوای ڕۆژی گەیشتن بێت.'],
    [/Goods cannot be from after/i,'ڕۆژی کاڵا ناکرێت لە دوای ڕۆژی بەڕێکەوتن یان گەیشتنی بار بێت.'],
    [/goods days/i,'زۆرترین 62 ڕۆژ هەڵبژێرە.'],
    [/load number is already used/i,'ئەم ژمارەی بارە پێشتر هەیە.'],
    [/Load number may use/i,'ژمارەی بار تەنها پیتی ئینگلیزی، ژمارە، بۆشایی و ( ) / + - وەردەگرێت.'],
    [/origin registered this load/i,'ئەم بارە لە کۆگای نێرەر تۆمارکراوە و لێرە ناگۆڕدرێت.'],
    [/registered in Erbil and cannot go back/i,'ئەم بارە لە هەولێر تۆمارکراوە و ناگەڕێتەوە بۆ ڕێگا.'],
    [/already has goods, costs or requests/i,'ئەم بارە کاڵا، خەرجی یان داواکاریی تێدایە و ناسڕدرێتەوە.'],
    [/has not arrived in Erbil yet/i,'ئەم بارە هێشتا نەگەیشتووەتە هەولێر.'],
    [/weighed addition|line changed meanwhile/i,'ئەم کاڵایە لەم ساتەدا کێشرا یان گۆڕا. دووبارە تۆماری بکە.'],
    [/Check the cartons, weight and CBM/i,'کارتۆن، کێش و قەبارە بپشکنە.'],
    [/Goods type is required/i,'جۆری کاڵا بە پیتی ئینگلیزی بنووسە.'],
    [/Check the scanned labels/i,'لیبڵە سکانکراوەکان بپشکنە.'],
    [/Each scanned label is one piece/i,'هەر پارسێلێکی سکانکراو یەک دانەیە. ژمارەی دانە لە پارسێلەکان کەمترە.'],
    [/These parcels are already registered/i,'ئەم پارسێلانە پێشتر تۆمارکراون.'],
    [/Only (\d+) cartons have no code yet/i,m=>'تەنها '+m[1]+' کارتۆنی بێ بارکۆد هەیە. ئەگەر زیاترن، سەرەتا ژمارەی کارتۆن بگۆڕە.'],
    [/Every carton already has a code/i,'هەموو کارتۆنەکان بارکۆدیان هەیە.'],
    [/stickers of this line changed/i,'ستیکەرەکان گۆڕاون. ژمارە نوێیەکە ببینە.'],
    [/The load changed\. Refresh the loading list/i,'ئەم بارە دوای پشکنینی تەواو نێردراوە؛ ژمارەی کارتۆنەکانی ناگۆڕێت.'],
    [/Only managers can remove stickers/i,'دوای ڕۆیشتنی بار تەنها بەڕێوەبەر دەتوانێت ستیکەر لاببات.'],
  );
  KU_ERRORS.push([/must be a whole number from 0 to (\d+)/i,m=>'ژمارەکە دەبێت تەواو بێت و لە '+m[1]+' زیاتر نەبێت.']);
  const invalidKg = 'کێش دەبێت لە سفر زیاتر و لە 100000 کەمتر بێت، بە زۆرترین دوو ژمارە دوای خاڵ.';
  KU_ERRORS.push([/Invalid origin weight/i, invalidKg],
    [/Saved load exchange rate changed/i,'بار یان نرخەکەی گۆڕاوە. بارەکە دووبارە بکەرەوە و نرخەکە بپشکنە.'],
    [/Origin weight changed/i, 'ڕیزەکە گۆڕاوە. دووبارە بیکەرەوە و کێش بپشکنە.']);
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

  const api = (path, options) => path === '?view=loads' ? listAllLoads(options) : authorized(ENDPOINT + path,options);
  // The dashboard, branch list, manifest and journey filters all need the
  // same population. Never present a partial page as the whole operation.
  async function listAllLoads(options) {
    const actor = window.gcStaffIdentity;
    const invalid = () => new Error('لیستی بارەکان بە تەواوی نەگەیشت. دووبارە هەوڵ بدەرەوە.');
    const seen = new Set(), loads = [];
    let first;
    for (;;) {
      const path = '?view=loads' + (loads.length ? '&offset=' + loads.length : '');
      const page = await authorized(ENDPOINT + path, options);
      if (actor !== window.gcStaffIdentity || !Array.isArray(page?.loads) || page.ok === false) throw invalid();
      if (!first) first = page;
      const total = first.total_loads;
      if (total !== undefined && (!Number.isSafeInteger(total) || page.total_loads !== total || loads.length + page.loads.length > total ||
          (loads.length < total && !page.loads.length) || page.can?.money !== first.can?.money)) throw invalid();
      for (const row of page.loads) {
        if (!row?.id || !row.load_code || !Object.prototype.hasOwnProperty.call(STATUS,row.status) || seen.has(String(row.id)) ||
            (total !== undefined && (!Object.prototype.hasOwnProperty.call(ROUTES,row.origin) || !ROUTES[row.origin].includes(row.mode)))) throw invalid();
        seen.add(String(row.id)); loads.push(row);
      }
      if (total === undefined || loads.length === total) return { ...first, loads };
    }
  }
  const controls = (action,data,actorId) => ['warehouse_count','case_count','erbil_attention'].includes(action)
    ? authorized(SUPABASE_URL+'/functions/v1/business-controls?'+action+'=1',{actorId})
    : authorized(SUPABASE_URL + '/functions/v1/business-controls', {
    method:'POST',json:{action,data},actorId,
  });
  const groupPhotos = (data, actorId) => authorized(SUPABASE_URL + '/functions/v1/cargo-group-photos', {
    method: 'POST', json: data, actorId, timeout: 85000,
  });
  const backup = actorId => authorized(SUPABASE_URL + '/functions/v1/finance-control/?backup_status=1',{actorId});
  // The browser's own words for a lost connection ("Failed to fetch", "Load failed") say nothing to the staff.
  const OFFLINE = 'سێرڤەر وەڵامی نەدایەوە. پەیوەندی ئینتەرنێت بپشکنە.';
  async function authorized(url, { method = 'GET', json, form, actorId, timeout = 25000 } = {}) {
    const owner = actorId || window.gcStaffIdentity?.id;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    try {
      // Session renewal can itself wait on the network or another browser tab.
      // Once the deadline wins, a late session must never start the request.
      const expired = new Promise((_,reject) => ctrl.signal.addEventListener('abort',
        () => reject(new DOMException('Request expired','AbortError')), {once:true}));
      const session = (await Promise.race([window.gcSupabase?.auth.getSession(),expired]))?.data?.session;
      if (!session?.access_token || (owner && (session.user?.id !== owner || window.gcStaffIdentity?.id !== owner))) throw new Error('Unauthorized');
      const headers = { Authorization: 'Bearer ' + session.access_token, apikey: SUPABASE_KEY };
      if (json) headers['Content-Type'] = 'application/json';
      const res = await fetch(url, { method, headers, cache:'no-store', body: json ? JSON.stringify(json) : form, signal: ctrl.signal })
        .catch((e) => { throw e?.name === 'AbortError' ? e : new Error(OFFLINE); });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { const err = new Error(body.error || ('HTTP ' + res.status)); err.body = body; err.status = res.status; throw err; }
      return body;
    } catch (e) {
      if (e?.name === 'AbortError') throw new Error(OFFLINE);
      throw e;
    } finally { clearTimeout(timer); }
  }
  // The same request shape must survive a reload, including the original
  // selection. Never change the selection to silence a load warning.
  function checkedCarton(form, receipt) {
    const expected = form.confirmed_load_id || form.load_id;
    const valid = counts => Number.isSafeInteger(counts?.in_erbil) && counts.in_erbil > 0 &&
      Number.isSafeInteger(counts.expected) && counts.expected >= counts.in_erbil;
    if (!receipt?.load?.id || !receipt.item?.id || receipt.scan?.tracking_number !== form.tracking_number ||
        typeof receipt.scan.first_scan !== 'boolean' || !valid(receipt.cartons) || !valid(receipt.load_cartons) ||
        receipt.cartons.in_erbil > receipt.load_cartons.in_erbil ||
        (form.item_id && receipt.item.id !== form.item_id) ||
        (expected && receipt.load.id !== expected && !(receipt.other_load && !receipt.confirmed_other_load && !form.item_id && !form.confirmed_load_id)) ||
        Boolean(form.confirmed_load_id) !== Boolean(receipt.confirmed_other_load)) {
      throw new Error('Incomplete receipt');
    }
    return receipt;
  }
  async function postCarton(form, owner) {
    const data = {tracking:form.tracking_number, load_id:form.load_id || null};
    if (form.action === 'erbil_scan_line' || form.item_id || form.version) {
      // The strict selection must survive offline replay and mixed client versions.
      if (!data.load_id || !form.item_id || !form.version || form.confirmed_load_id || form.confirmed_parcel_id) {
        throw Object.assign(new Error('Receipt selection changed.'),{status:409,body:{code:'receipt_changed'}});
      }
      return checkedCarton(form, await post('erbil_scan_line',{ ...data,item_id:form.item_id,version:form.version },owner));
    }
    if (form.confirmed_load_id || form.confirmed_parcel_id) {
      data.confirmed_load_id = form.confirmed_load_id;
      data.confirmed_parcel_id = form.confirmed_parcel_id;
    }
    return checkedCarton(form, await post('erbil_scan', data, owner));
  }
  async function postCartons(forms, owner) {
    const first = forms[0];
    const strict = first.action === 'erbil_scan_line';
    const codes = forms.map(row => row.tracking_number);
    if (forms.length < 2 || forms.length > 6 || new Set(codes).size !== forms.length ||
        (strict ? !first.item_id || !first.version || !first.load_id : first.action !== 'erbil_scan' || first.item_id || first.version) ||
        forms.some(row => row.action !== first.action || row.load_id !== first.load_id || row.item_id !== first.item_id ||
          row.version !== first.version || row.session !== first.session || row.confirmed_load_id || row.confirmed_parcel_id)) {
      throw new Error('Receipt selection changed.');
    }
    const data = { codes, scope:strict ? 'line' : first.load_id ? 'load' : 'all', load_id:first.load_id || null,
      ...(strict ? {item_id:first.item_id, version:first.version} : {}) };
    const reply = await post('erbil_scan_batch', data, owner);
    const results = reply?.results;
    if (!reply?.ok || !Array.isArray(results) || !results.length || results.length > codes.length) throw new Error('Incomplete receipt');
    // Only a consecutive prefix can have been processed. Reject a mismatched
    // or partial record before removing anything from the on-device journal.
    for (const [i, row] of results.entries()) {
      if (row?.code !== codes[i]) throw new Error('Incomplete receipt');
      if (row.error) {
        if (row.receipt || i !== results.length - 1 || typeof row.error.error !== 'string' ||
            !Number.isInteger(row.status) || row.status < 400 || row.status > 599) throw new Error('Incomplete receipt');
      } else {
        if (row.status || row.receipt?.other_load) throw new Error('Incomplete receipt');
        checkedCarton(forms[i], row.receipt);
      }
    }
    return results;
  }
  function loadConflict(error, form) {
    const d = error?.body;
    if (form.action === 'erbil_scan_line' || form.item_id || error?.status !== 409 || d?.code !== 'load_confirmation_required' ||
      !form.load_id || form.confirmed_load_id || d.tracking_number !== form.tracking_number ||
      !d.parcel_id || d.expected_load?.id !== form.load_id || !d.actual_load?.id ||
      d.actual_load.id === form.load_id || !d.expected_load.load_code || !d.actual_load.load_code) return null;
    return { tracking_number:d.tracking_number, parcel_id:d.parcel_id,
      expected_load:d.expected_load, actual_load:d.actual_load };
  }
  function approvedCarton(form, conflict) {
    return { ...form, confirmed_load_id:conflict.actual_load.id, confirmed_parcel_id:conflict.parcel_id };
  }
  const post = (action, data, actorId) => api('', { method: 'POST', json: { action, data }, actorId });

  // Phone photos are 2–5 MB: gcMedia re-encodes them on the phone (1600 px, ~250 KB)
  // before upload and keeps the original whenever that fails. The code below is the
  // older fallback, used only if gc-media did not load.
  async function shrink(file) {
    if (window.gcMedia?.shrinkImage) return window.gcMedia.shrinkImage(file);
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
    return 'https://wa.me/' + (digits.length >= 8 ? digits : '') + '?text=' + encodeURIComponent(uiText(text || ''));
  };
  async function shareFiles(files, text) {
    text = uiText(text);
    try {
      if (files.length && navigator.canShare?.({ files })) { await navigator.share({ files, text }); return true; }
      if (navigator.share && !files.length) { await navigator.share({ text }); return true; }
    } catch (e) { if (e?.name === 'AbortError') return true; }
    return false;
  }
  // A weak connection can drop just the photo script. Retry only the
  // versioned, same-origin file from this page. Never repeat a receipt.
  let restoringPhotos;
  function ensurePhotos() {
    if (window.gcCargoPhotos?.snapshots) return Promise.resolve(true);
    if (restoringPhotos) return restoringPhotos;
    restoringPhotos = new Promise(resolve => {
      const tag = document.querySelector('script[defer][data-gc-cargo-photos="1"][src]');
      if (!tag) return resolve(false);
      const url = new URL(tag.src);
      if (url.origin !== location.origin || url.pathname !== '/gc-cargo-photos-20261230.js' ||
          url.username || url.password || url.hash || !/^\?v=[a-f0-9]{16}$/.test(url.search)) return resolve(false);
      url.searchParams.set('gc_asset_retry', '1');
      const retry = document.createElement('script');
      const finish = () => {
        clearTimeout(timer); retry.onload = retry.onerror = null;
        retry.remove();
        resolve(Boolean(window.gcCargoPhotos?.snapshots));
      };
      const timer = setTimeout(finish, 5000);
      retry.onload = retry.onerror = finish;
      if (tag.integrity) retry.integrity = tag.integrity;
      retry.src = url.href; document.head.appendChild(retry);
    }).finally(() => { restoringPhotos = null; });
    return restoringPhotos;
  }
  function photoReviewButton() {
    const label = {ar:'مراجعة الصور',en:'Review photos'}[document.documentElement.lang.split('-')[0]] || 'پشکنینی وێنەکان';
    return '<button type="button" class="btn" data-dubai-photo-review translate="no">' + label + '</button>';
  }
  function bindPhotoReview(root, loadId = null) {
    root.querySelector('[data-dubai-photo-review]')?.addEventListener('click', async e => {
      const actor = window.gcStaffIdentity?.id, button = e.currentTarget;
      if (!actor || button.disabled || !receivesAt('dubai')) return;
      button.disabled = true;
      try {
        await ensurePhotos();
        if (!window.gcCargoPhotos?.openReview) throw Error('photos');
        await window.gcCargoPhotos.openReview(actor, loadId, button);
      } catch {
        if (button.isConnected && actor === window.gcStaffIdentity?.id) toast('بەشی وێنەکان بار نەبوو. پەڕەکە نوێ بکەرەوە.', 'bad');
      } finally { button.disabled = false; }
    });
  }
  function sharePhotos(options) {
    if (!window.gcCargoPhotos?.share) { toast('بەشی وێنەکان بار نەبوو. پەڕەکە نوێ بکەرەوە.', 'bad'); return; }
    window.gcCargoPhotos.share(options);
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(uiText(text)); toast('کۆپی کرا'); } catch { toast('کۆپی نەکرا', 'bad'); }
  }

  // ---------- modal ----------
  function modal(title, bodyHtml, { wide = false } = {}) {
    closeModal();
    const back = document.createElement('div');
    back.className = 'modal-backdrop gl-backdrop';
    back.id = 'glModal';
    back.innerHTML = '<div class="modal gl-modal' + (wide ? ' wide' : '') + '" role="dialog" aria-modal="true" aria-labelledby="glModalTitle">'
      + '<div class="modal-head"><div><div class="eyebrow">بار</div><h2 id="glModalTitle">' + title + '</h2></div>'
      + '<button class="btn ghost" data-close aria-label="داخستن">✕</button></div><div class="gl-modal-body">' + bodyHtml + '</div></div>';
    document.body.appendChild(back);
    const owner = window.gcStaffIdentity?.id;
    const checkOwner = () => {
      if (owner && owner !== window.gcStaffIdentity?.id && back.isConnected) closeModal();
    };
    window.addEventListener('gc:staff-verified', checkOwner);
    const gone = new MutationObserver(() => {
      if (back.isConnected) return;
      gone.disconnect();
      window.removeEventListener('gc:staff-verified', checkOwner);
    });
    gone.observe(document.body, { childList:true });
    // Do not interrupt a count edit or a confirmed send. Programmatic logout
    // can still tear down the UI and unapproved Dubai drafts remain pending.
    const dismiss = () => {
      if (back.isConnected && !back.querySelector('[data-split-form][aria-busy="true"], .modal-head [data-close]:disabled')) closeModal();
    };
    back.addEventListener('click', (e) => { if (e.target === back || e.target.closest('[data-close]')) dismiss(); });
    // Escape closes from anywhere, not only while focus is inside the dialog
    // (after a save the focused button is gone and focus falls to <body>).
    escHandler = (e) => { if (e.key === 'Escape' && !e.defaultPrevented) dismiss(); };
    document.addEventListener('keydown', escHandler);
    // The first field gets focus, unless the dialog's own code has already put focus inside it
    // (the parcel scan chooses its field itself: a barcode scanner must not type into another one).
    setTimeout(() => { if (back.isConnected && !back.contains(document.activeElement)) back.querySelector('input:not([type=hidden]):not([type=file]),select,textarea,button:not([data-close])')?.focus(); }, 30);
    return back;
  }
  let escHandler = null;
  function closeModal() {
    if (escHandler) { document.removeEventListener('keydown', escHandler); escHandler = null; }
    const m = document.getElementById('glModal');
    if (!m) return;
    m.querySelectorAll('img[data-blob]').forEach((img) => URL.revokeObjectURL(img.src));
    m.remove();
  }

  const view = () => document.getElementById('view');
  // Only the view that started this request can paint its outcome. Switching
  // tabs or signing out detaches the marker, even if a reply is still pending.
  async function requestView(path) {
    const root = view();
    if (!root) return null;
    const pending = document.createElement('div');
    pending.className = 'empty';
    pending.setAttribute('role', 'status');
    pending.textContent = 'زانیاریی بارەکان بار دەکرێت…';
    root.replaceChildren(pending);
    try {
      const data = await api(path);
      if (!data) throw new Error('زانیاریی بارەکان بە تەواوی نەگەیشت.');
      return pending.isConnected ? data : null;
    } catch (error) {
      if (pending.isConnected) throw error;
      return null;
    }
  }

  // Goods types of a route's price list, for the type suggestions.
  // Single and continuous intake often open back to back. Share the
  // in-flight request and retain only type names, never customer prices.
  async function typesFor(origin, mode) {
    const key = origin + '/' + mode;
    if (!S.typeCache[key]) {
      const pending = api('?view=rates&origin=' + origin + '&mode=' + mode + '&names_only=1')
        .then(r => (r.types || []).map(t => t.item_type))
        .catch(() => {
          if (S.typeCache[key] === pending) delete S.typeCache[key];
          return [];
        });
      S.typeCache[key] = pending;
    }
    return S.typeCache[key];
  }
  // A route this person may open a load on: their own origin, or any for price managers.
  const canOpen = (origin) => Boolean(S.can.rates || (S.can.origins || []).includes(origin));
  const receivesAt = (origin) => (S.can.origins || []).includes(origin);

  // ---------- loads list ----------
  // After the origin: Erbil scan, delivery, accounts and the dashboard live in
  // gc-cargo-ops-20261212.js, which uses the kit this module exposes below.
  const ops = () => window.gcCargoOps;
  function opsBar(scope) {
    const can = S.can, erbilWork = scope !== 'origin';
    if (!ops()) return '';
    const b = [];
    b.push('<button class="btn gl-op" data-op="dashboard">داشبۆرد</button>');
    if (window.gcScanJournal && (can.erbil || can.origins?.length)) b.push('<button class="btn gl-op" data-op="pending" translate="no">' + esc(window.gcScanJournal.heading()) + '</button>');
    if (window.gcBusiness) b.push(window.gcBusiness.controls(['warehouse','transit','reviews','loads']));
    const tracking = can.erbil && scope === 'erbil' && ops().erbilActions;
    if (can.erbil && erbilWork) {
      if (!tracking) b.push('<button class="btn gl-op" data-op="erbilOwner">خاوەنی کاڵا بە تراک نەمبەر</button>');
      const carton = ({ar:'مسح ملصق الكرتون',en:'Scan carton label'})[window.GCLocale?.lang] || 'سکانی ستیکەری کارتۆن';
      b.push(tracking ? '<button class="btn gl-op" data-op="erbilScan" translate="no">' + carton + '</button>'
        : '<button class="btn gl-op" data-op="erbilScan">سکانی هەولێر</button>');
    }
    if ((can.deliver || can.rates) && erbilWork) b.push('<button class="btn gl-op" data-op="delivery">گەیاندن بە وێنە</button>');
    if (can.money) b.push('<button class="btn gl-op" data-op="accounts">حساب و قەرز</button>');
    return (tracking ? tracking() : '') + '<div class="gl-ops" role="group" aria-label="کارەکانی دوای گەیشتن">' + b.join('') + '</div>';
  }
  function bindOps(root) {
    window.gcScanJournal?.refresh();
    window.gcBusiness?.updateFlags();
    root.querySelectorAll('[data-op]').forEach((b) => b.addEventListener('click', () => {
      const run = ops()?.[b.dataset.op];
      if (typeof run !== 'function') return;
      Promise.resolve(run(b.dataset.op === 'erbilScan' ? (S.load && ['shipped', 'arrived'].includes(S.load.status) ? S.load : null) : undefined)).catch((e) => toast(kuError(e?.message), 'bad'));
    }));
  }

  async function renderList() {
    S.want = null; S.loadId = null; S.load = null; S.page = null;
    const list = await requestView('?view=loads');
    if (!list) return;
    if (!Array.isArray(list.loads)) throw new Error('لیستی بارەکان بە تەواوی نەگەیشت. دووبارە هەوڵ بدەرەوە.');
    S.can = list.can || {}; S.loads = list.loads; S.marketFx = list.market_fx || null;

    // A Cargo tab (China, Dubai, USA) shows only its own region; anyone may look,
    // the server still decides who can open or receive.
    if (S.region && ROUTES[S.region]) {
      S.origin = S.region;
      if (!ROUTES[S.region].includes(S.mode)) S.mode = ROUTES[S.region][0];
      S.modeByRegion[S.region] = S.mode;
    } else if (!S.modeChosen) {
      // Open the first route this staff member can receive on. The server remains
      // the authority for every permission; the cards only organise navigation.
      const mine = S.can.origins || [];
      const first = allRoutes().find((r) => mine.includes(r.origin)) || allRoutes()[0];
      S.origin = first.origin;
      S.mode = first.mode;
    }
    if (!S.region && (!ROUTES[S.origin]?.includes(S.mode) || (S.can.origins?.length && !canOpen(S.origin)))) {
      const first = allRoutes().find((r) => r.mode === S.mode && canOpen(r.origin))
        || allRoutes().find((r) => canOpen(r.origin)) || allRoutes()[0];
      S.origin = first.origin;
      S.mode = first.mode;
    }

    const origin = S.origin, mode = S.mode, money = S.can.money;
    const shown = S.loads.filter((l) => routeOf(l).origin === origin && routeOf(l).mode === mode);
    const open = shown.filter((l) => l.status === 'receiving' && receivesAt(routeOf(l).origin));
    const cbmMode = mode === 'sea';
    const rows = shown.map((l) => '<tr data-load="' + esc(l.id) + '" tabindex="0">'
      + '<td><b class="gl-code">' + ltr(l.load_code) + '</b>' + receiptShort(l) + '</td><td>' + esc(oName(routeOf(l).origin)) + '</td><td>' + statusPill(l.status, routeOf(l).origin, l) + '</td>'
      + '<td>' + day(l.opened_at) + '</td><td>' + dispatchTime(l.shipped_at) + '</td><td>' + day(l.arrived_at) + '</td>'
      + '<td>' + num(l.customers, 0) + '</td><td>' + num(l.lines, 0) + '</td><td>' + num(l.boxes, 0) + '</td>'
      + '<td>' + (cbmMode ? (Number(l.cbm) > 0 ? cbm(l.cbm) : '—') : listWeight(l)) + '</td>'
      + (money ? '<td>' + U(usd(l.amount_usd)) + '</td><td>' + num(l.paid_lines, 0) + '/' + num(l.lines, 0) + '</td>' : '')
      + '<td>' + U(num(l.arrived_lines, 0) + '/' + num(l.lines, 0) + ' · ' + num(l.delivered_lines, 0)) + '</td>'
      + '<td><button type="button" class="btn primary gl-view-load" aria-label="کردنەوەی بار ' + esc(l.load_code) + '">کردنەوەی بار</button></td></tr>').join('');

    const regions = '<div class="gl-regions' + (S.region ? ' gl-regions-one' : '') + '" aria-label="بەشەکانی بار">' + REGION_ORDER.filter((region) => !S.region || region === S.region).map((region) => {
      const regionLoads = S.loads.filter((l) => routeOf(l).origin === region);
      const routes = REGION_MODES[region] || [];
      const routeButtons = routes.map((routeMode) => {
        const routeLoads = regionLoads.filter((l) => routeOf(l).mode === routeMode);
        const waiting = routeLoads.filter((l) => l.status === 'receiving').length;
        const active = region === origin && routeMode === mode;
        return '<button type="button" class="gl-region-mode gl-route-' + routeMode + (active ? ' active' : '') + '" data-route-origin="' + region + '" data-route-mode="' + routeMode + '" aria-pressed="' + active + '">'
          + '<span class="gl-region-route-icon" aria-hidden="true">' + MODE[routeMode][1] + '</span>'
          + '<b>' + esc(MODE[routeMode][3]) + '</b><small>' + num(routeLoads.length, 0) + ' بار</small>'
          + (waiting ? '<em title="بار لە وەرگرتندا">' + num(waiting, 0) + '</em>' : '')
          + '</button>';
      }).join('');
      return '<section class="gl-region-card" aria-label="بەشی ' + esc(oName(region)) + '">'
        + '<header class="gl-region-head"><span class="gl-region-flag" aria-hidden="true">' + REGION_EMOJI[region] + '</span>'
        + '<div><h2>' + esc(oName(region)) + '</h2><small><bdi>' + num(regionLoads.length, 0) + ' بار</bdi> · <bdi>' + num(routes.length, 0) + ' شێوازی گواستنەوە</bdi></small></div></header>'
        + '<div class="gl-region-routes">' + routeButtons + '</div></section>';
    }).join('') + '</div>';

    const about = {
      dubai: {
        land: 'دوبەی ← هەولێر بە ڕێگای وشکانی. نرخ بە کیلۆ ژمێردرێت.',
        air: 'دوبەی ← هەولێر بە فڕۆکە. نرخ بە کیلۆ ژمێردرێت.',
        sea: 'دوبەی ← هەولێر بە کەشتی. نرخ بە CBM (مەتری سێجا) ژمێردرێت.',
      },
      usa: { air: 'ئەمریکا ← هەولێر بە فڕۆکە. نرخ بە کیلۆ ژمێردرێت.' },
      china: {
        air: 'چین ← هەولێر بە فڕۆکە. نرخ بە کیلۆ ژمێردرێت.',
        sea: 'چین ← هەولێر بە کەشتی. نرخ بە CBM (مەتری سێجا) ژمێردرێت.',
      },
    }[origin]?.[mode] || '';

    view().innerHTML = '<div class="gl">' + regions
      + '<div class="section-head"><div><div class="eyebrow">بارەکان · ' + esc(ORIGIN[origin][0]) + ' · ' + MODE[mode][3] + ' ← هەولێر</div><h1>' + esc(oName(origin)) + ' · ' + MODE[mode][0] + '</h1>'
      + '<p>' + esc(about) + '</p></div>'
      + '<div class="actions">' + (canOpen(origin) ? '<button class="btn primary" data-new-load>+ بارێکی نوێ</button>' : '')
      + (origin === 'dubai' && receivesAt('dubai') ? photoReviewButton() : '')
      + (origin === 'dubai' && ['admin', 'super_admin'].includes(S.can.role)
        ? '<button class="btn" data-wa-manage>' + ({ ar:'مجموعات واتساب', en:'WhatsApp groups' }[document.documentElement.lang.split('-')[0]] || 'گروپەکانی واتساپ') + '</button>' : '')
      + (S.can.manage ? '<button class="btn" data-prealerts>تراکینگی پێشوەختە</button>' : '')
      + (money ? '<button class="btn" data-rates>نرخەکان</button>' : '') + '<button class="btn" data-reload aria-label="نوێکردنەوە">↻</button></div></div>'
      + (origin === 'dubai' && receivesAt('dubai') && ops()?.startDubai ?
        '<button type="button" class="btn primary gcb-start-dubai" data-start-dubai translate="no">'+ops().startDubaiLabel()+'</button>' : '')
      + opsBar(S.region ? 'origin' : '')
      + (open.length ? '<div class="gl-open">' + open.map((l) => '<button class="gl-open-btn" data-receive="' + esc(l.id) + '"><span>وەرگرتنی کاڵا لە ' + esc(oName(routeOf(l).origin)) + '</span><b>بار ' + ltr(l.load_code) + '</b><small><bdi>' + num(l.customers, 0) + ' کڕیار</bdi> · <bdi>' + num(l.boxes, 0) + ' کارتۆن</bdi></small></button>').join('') + '</div>' : '')
      + (shown.length ? '<div class="table-wrap"><table class="table gl-table"><thead><tr><th>بار</th><th data-extra>لە</th><th>دۆخ</th><th data-extra>کرایەوە</th><th data-wide>نێردرا</th><th data-extra>گەیشت</th><th>کڕیار</th><th data-extra>ڕیز</th><th>کارتۆن</th><th data-extra>' + (cbmMode ? 'قەبارە' : 'کێش') + '</th>'
        + (money ? '<th data-extra>کۆی $</th><th data-extra>پارەدراو</th>' : '') + '<th data-extra>گەیشتوو · گەیەندراو</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>'
        : '<div class="empty"><strong>هێشتا هیچ باری ' + esc(oName(origin)) + ' · ' + esc(MODE[mode][3]) + ' نییە</strong><div style="margin-top:6px">' + (canOpen(origin) ? 'بە «بارێکی نوێ» یەکەم بار بکەرەوە، پاشان کاڵای کڕیاران وەربگرە.' : 'ئەم بەشە بۆ بینینە؛ مۆڵەتی کردنەوە و وەرگرتنی بار بۆ ڕۆڵەکەت نییە.') + '</div></div>')
      + '</div>';

    const root = view();
    fitTables(root);
    root.querySelector('[data-reload]')?.addEventListener('click', () => renderList().catch(fail));
    bindPhotoReview(root);
    root.querySelector('[data-start-dubai]')?.addEventListener('click', () => ops().startDubai().catch(e=>toast(kuError(e.message),'bad')));
    root.querySelector('[data-new-load]')?.addEventListener('click', () => newLoad());
    root.querySelector('[data-rates]')?.addEventListener('click', () => ratesModal().catch((e) => toast(kuError(e.message), 'bad')));
    root.querySelector('[data-wa-manage]')?.addEventListener('click', async e => {
      const entry = e.currentTarget, owner = window.gcStaffIdentity?.id;
      if (!owner) return;
      entry.disabled = true;
      await ensurePhotos().catch(() => false);
      entry.disabled = false;
      if (!entry.isConnected || owner !== window.gcStaffIdentity?.id) return;
      if (window.gcCargoPhotos?.groups) window.gcCargoPhotos.groups(owner);
      else toast('بەشی وێنەکان بار نەبوو. پەڕەکە نوێ بکەرەوە.', 'bad');
    });
    root.querySelector('[data-prealerts]')?.addEventListener('click', () => prealertsModal(origin).catch((e) => toast(kuError(e.message), 'bad')));
    bindOps(root);
    root.querySelectorAll('[data-route-origin][data-route-mode]').forEach((button) => button.addEventListener('click', () => {
      const nextOrigin = button.dataset.routeOrigin;
      const nextMode = button.dataset.routeMode;
      if (!ROUTES[nextOrigin]?.includes(nextMode)) return;
      S.origin = nextOrigin; S.mode = nextMode; S.modeChosen = true;
      if (S.region) S.modeByRegion[S.region] = nextMode;
      try {
        localStorage.setItem('gcLoadsMode', S.mode);
        localStorage.setItem('gcLoadsOrigin', S.origin);
      } catch { /* private mode */ }
      renderList().catch(fail);
    }));
    root.querySelectorAll('[data-receive]').forEach((b) => b.addEventListener('click', () => receiveModal(S.loads.find((l) => l.id === b.dataset.receive)).catch((e) => toast(kuError(e.message), 'bad'))));
    root.querySelectorAll('tr[data-load]').forEach((tr) => {
      const go = () => openLoad(tr.dataset.load).catch(fail);
      tr.addEventListener('click', go);
      tr.addEventListener('keydown', (e) => { if (e.target === tr && e.key === 'Enter') go(); });
    });
  }

  // The next number of a route, the same way the server numbers it: Dubai land
  // loads keep 54, 55, ...; the others are DXB-AIR-1, CN-AIR-1, CN-SEA-1, US-AIR-1.
  // Fetch one short count for every allowed route only when the rate sheet
  // or new-load form opens. A missing/failed answer is never a zero tariff.
  async function coverageFor(actor) {
    try {
      const r = await api('?view=rate_coverage', { actorId:actor });
      if (!r?.ok || !Array.isArray(r.routes)) return null;
      const out = new Map();
      for (const row of r.routes) {
        if (!row || !Number.isSafeInteger(row.types) || row.types < 0 || !ROUTES[row.origin]?.includes?.(row.mode)) return null;
        if (row.estimates != null && (!Number.isSafeInteger(row.estimates) || row.estimates < 0)) return null;
        const key = row.origin + '/' + row.mode;
        if (out.has(key)) return null;
        out.set(key, row);
      }
      return out;
    } catch { return null; }
  }

  const coverageFailed = 'نرخی ڕێگاکە نەپشکنرا. پێش دیاریکردنی کرێ، نرخەکان بپشکنە.';
  const noTariff = 'ئەم ڕێگایە نرخی باری نییە. بۆ دیاریکردنی نرخی کڕیار و کرێی گواستنەوە پەیوەندی بە دارایی بکە.';
  const estimateOnly = 'نرخی خەمڵاندن هەیە، بەڵام نرخی بار دانەنراوە.';

  function suggestCode(origin, mode) {
    const same = S.loads.filter((l) => routeOf(l).origin === origin && routeOf(l).mode === mode);
    const prefix = CODE_PREFIX[origin + '/' + mode];
    if (!prefix) return String(same.reduce((max, l) => {
      const m = /^(\d{1,12})(?:\s*-\s*(\d{1,12}))?$/.exec(String(l.load_code).trim());
      return m ? Math.max(max, Number(m[1]), Number(m[2] || 0)) : max;
    }, 0) + 1);
    const re = new RegExp('^' + prefix + '-(\\d+)$', 'i');
    return prefix + '-' + (same.reduce((m, l) => { const x = String(l.load_code).match(re); return x ? Math.max(m, Number(x[1])) : m; }, 0) + 1);
  }

  function iqdPerDollar(value) {
    const input = value.trim().replace(/[٠-٩۰-۹]/g, ch => String(ch.charCodeAt(0) & 15)).replace(/[٫,]/g, '.');
    return /^\d{3,4}(\.\d{1,2})?$/.test(input) && Number(input) >= 500 ? input : '';
  }
  // The input always means IQD for $1. Keep the $100 quote in step with
  // local digits and never attribute an override to the market provider.
  function bindLoadQuote(input, output, reference, source) {
    if (!input || !output) return;
    const draw = () => {
      const value = iqdPerDollar(input.value);
      const label = !value && (input.value.trim() || reference) ? 'نرخی یەک دۆلار بنووسە، وەک 1687.5.'
        : value && Number(value) !== reference ? 'نرخی دەستی تەنها بۆ ئەم بارە' : source;
      output.innerHTML = '<span>' + esc(label) + '</span>' + (value ? ' · ' + U('$100 = ' + num(Math.round(Number(value) * 100)) + ' IQD') : '');
    };
    input.addEventListener('input', draw);
    draw();
  }
  function newLoad() {
    const mine = allRoutes().filter((r) => canOpen(r.origin));
    const routes = S.region && mine.some((r) => r.origin === S.region) ? mine.filter((r) => r.origin === S.region) : mine;
    if (!routes.length) return;
    const first = routes.find((r) => r.mode === S.mode && (S.origin === 'all' || r.origin === S.origin)) || routes.find((r) => r.mode === S.mode) || routes[0];
    const key = (r) => r.origin + '/' + r.mode;
    const actor = window.gcStaffIdentity?.id, anchor = view()?.firstElementChild;
    const clientId = window.crypto?.randomUUID?.() || ops()?.newSession?.();
    const liveFx = S.marketFx, suggestedFx = Number(liveFx?.rate);
    const hasFx = suggestedFx >= 500 && suggestedFx < 10000;
    const showFx = S.can.rates && S.can.money;
    const lag = Date.now() - Date.parse(liveFx?.checked_at);
    const fxHelp = !hasFx ? 'نرخی ئێستا بەردەست نییە. پێش تۆمارکردن نرخەکە بپشکنە.'
      : liveFx.source === 'manual:fixed' ? 'نرخی دەستیی سیستەم'
      : !(lag >= -900000 && lag < 7200000) ? 'پشکنینی نرخ دوا کەوتووە. پێش وەرگرتنی دینار، نرخەکە بپشکنە.'
      : 'نرخی فرۆشتنی TNFX';
    const m = modal('کردنەوەی باری نوێ', '<div class="form-grid">'
      + '<div class="form-field full"><label for="glNewRoute">جۆری بار و شوێن</label><select id="glNewRoute" class="field">'
      + routes.map((r) => '<option value="' + key(r) + '"' + (key(r) === key(first) ? ' selected' : '') + '>' + esc(routeText(r)) + '</option>').join('') + '</select></div>'
      + '<div class="form-field"><label for="glNewCode">ژمارەی بار</label><input id="glNewCode" class="field" dir="ltr" value="' + esc(suggestCode(first.origin, first.mode)) + '" maxlength="40" aria-describedby="glNewUsed"><div class="gl-used" id="glNewUsed" data-used role="status"></div></div>'
      + '<div class="form-field"><label for="glNewNotes">تێبینی</label><input id="glNewNotes" class="field" maxlength="300"></div>'
      + (showFx ? '<div class="form-field full"><label for="glNewFx">نرخی 1 دۆلار بە دینار</label>'
        + '<input id="glNewFx" class="field" dir="ltr" inputmode="decimal" aria-describedby="glFxHelp" value="' + esc(hasFx ? String(suggestedFx) : '') + '">'
        + '<small id="glFxHelp" class="muted" aria-live="polite"></small></div>' : '')
      + '</div><p class="muted gl-hint" data-route-hint></p><p class="gl-coverage" data-route-coverage role="status"></p>'
      + '<div class="gl-dup" role="alert" data-create-error hidden></div>'
      + '<button class="btn" type="button" data-review-list hidden>نوێکردنەوەی لیستی بارەکان</button>'
      + '<div class="modal-foot"><button class="btn primary" data-save>کردنەوە</button><button class="btn primary" data-open-used hidden></button><button class="btn" data-close>پاشگەزبوونەوە</button></div>');
    const sel = m.querySelector('#glNewRoute'), code = m.querySelector('#glNewCode'), hint = m.querySelector('[data-route-hint]');
    // Two loads never share a number. A used one is answered with the load that has it.
    const taken = m.querySelector('[data-used]'), save = m.querySelector('[data-save]'), other = m.querySelector('[data-open-used]');
    let refused = null;
    const used = () => [refused, ...S.loads].find((l) => l && l.load_code === plain(code.value).trim());
    const checkCode = () => {
      const l = used();
      taken.innerHTML = l ? '<span>ئەم ژمارەی بارە پێشتر هەیە.</span> ' + statusPill(l.status, routeOf(l).origin, l) : '';
      other.innerHTML = l ? '<span>کردنەوەی بار</span> ' + ltr(l.load_code) : '';
      other.hidden = !l; save.hidden = Boolean(l);
      if (l) code.setAttribute('aria-invalid', 'true'); else code.removeAttribute('aria-invalid');
    };
    other.addEventListener('click', () => { const l = used(); closeModal(); if (l) openLoad(l.id).catch(fail); });
    let coverage;
    const routeInfo = m.querySelector('[data-route-coverage]');
    const showCoverage = () => {
      const row = coverage?.get(sel.value);
      routeInfo.hidden = Boolean(row?.types);
      routeInfo.textContent = uiText(row?.types ? '' : coverage === undefined ? 'نرخی ڕێگاکە دەپشکنرێت…'
        : !row ? coverageFailed : row.estimates ? estimateOnly : noTariff);
      routeInfo.classList.toggle('gl-rate-warning', coverage !== undefined && !row?.types);
    };
    void coverageFor(actor).then(result => {
      if (!m.isConnected || actor !== window.gcStaffIdentity?.id) return;
      coverage = result;
      showCoverage();
    });
    const sync = () => {
      const [origin, mode] = sel.value.split('/');
      code.value = suggestCode(origin, mode);
      hint.textContent = uiText(mode === 'sea' ? 'نرخی ئەم بارە بە CBM (مەتری سێجا) دەژمێردرێت.' : 'نرخی ئەم بارە بە کیلۆ دەژمێردرێت.');
      showCoverage();
      checkCode();
    };
    sync();
    sel.addEventListener('change', sync);
    const rate = m.querySelector('#glNewFx'), note = m.querySelector('#glNewNotes');
    bindLoadQuote(rate, m.querySelector('#glFxHelp'), hasFx ? suggestedFx : null, fxHelp);
    const issue = m.querySelector('[data-create-error]'), review = m.querySelector('[data-review-list]');
    const fields = [sel, code, note, rate].filter(Boolean);
    const digits = str => str.trim().replace(/[٠-٩۰-۹]/g, ch => String(ch.charCodeAt(0) & 15));
    const warn = (message, field) => {
      issue.textContent = message;
      issue.hidden = false;
      if (field) { field.setAttribute('aria-invalid', 'true'); field.focus(); }
      else issue.scrollIntoView({ block: 'nearest' });
    };
    fields.forEach(field => field.addEventListener('input', () => {
      field.removeAttribute('aria-invalid');
      issue.hidden = true;
      if (field === code) checkCode();
    }));
    review.addEventListener('click', () => { closeModal(); renderList().catch(fail); });
    const current = () => m.isConnected && anchor?.isConnected && actor === window.gcStaffIdentity?.id;
    save.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      if (btn.disabled || !current()) return;
      const [origin, mode] = sel.value.split('/');
      code.value = digits(code.value);
      if (!/^[0-9A-Za-z][0-9A-Za-z+()/ -]{0,39}$/.test(code.value)) {
        warn(kuError('Load number may use'), code);
        return;
      }
      const data = { origin, mode, load_code: code.value, notes: note.value.trim(), client_load_id: clientId };
      if (rate) {
        const amount = iqdPerDollar(rate.value);
        if (!amount) {
          warn(uiText('نرخی یەک دۆلار بنووسە، وەک 1687.5.'), rate);
          return;
        }
        rate.value = amount;
        if (Number(amount) === suggestedFx) data.expected_fx_iqd_per_usd = suggestedFx;
        else data.fx_iqd_per_usd = Number(amount);
      }
      issue.hidden = true;
      review.hidden = true;
      btn.disabled = true;
      fields.forEach(field => { field.disabled = true; });
      let r;
      try {
        r = await post('create_load', data, actor);
        if (!current()) return;
        if (!r?.ok || !r.load?.id || (clientId && r.load.id !== clientId)
            || r.load.load_code !== data.load_code || r.load.origin !== origin || r.load.mode !== mode
            || (rate && Number(r.load.fx_iqd_per_usd) !== Number(rate.value))) throw new Error('Incomplete save');
      } catch (error) {
        if (!current()) return;
        const reason = error.body?.code;
        const uncertain = !error.status || error.status >= 500;
        const check = reason === 'load_request_changed' || reason === 'load_fx_changed';
        review.hidden = !(check || uncertain || error.status === 409);
        // If the reply was lost, retry the identical form or inspect the
        // list. A different code must never turn a retry into a new load.
        fields.forEach(field => { field.disabled = uncertain || check; });
        btn.disabled = check;
        // Somebody else opened it a moment ago: the server names that load.
        refused = reason === 'load_exists' && error.body.load || null;
        if (used()) { review.hidden = true; checkCode(); code.focus(); code.select(); }
        else if (reason === 'load_exists' || reason === 'duplicate') warn('ئەم ژمارەی بارە پێشتر هەیە.', code);
        else if (reason === 'load_fx_changed') warn('نرخی دۆلار گۆڕاوە. لیستی بارەکان نوێ بکەرەوە و نرخی نوێ بپشکنە.');
        else if (check) warn('پێش بەردەوامبوون، باری تۆمارکراو لە لیستەکە بپشکنە.');
        else if (uncertain) warn('تۆمارکردن پشتڕاست نەکرایەوە. هەمان داواکاری دووبارە بنێرە یان لیستی بارەکان بپشکنە.');
        else warn(kuError(error.message));
        return;
      }
      closeModal();
      toast(r.already ? 'ئەم بارە پێشتر تۆمار کراوە. هەمان بار کرایەوە.' : 'باری ' + r.load.load_code + ' کرایەوە');
      S.mode = mode; S.origin = origin; S.modeChosen = true;
      try {
        localStorage.setItem('gcLoadsMode', mode);
        localStorage.setItem('gcLoadsOrigin', origin);
      } catch { /* private mode */ }
      openLoad(r.load.id).catch(fail);
    });
  }

  // ---------- one load ----------
  // S.want is the load staff asked for last. A slower answer for an earlier one is dropped, so the
  // page never jumps back to a load staff have already left.
  async function openLoad(id) {
    S.want = id;
    const r = await requestView('?view=load&id=' + encodeURIComponent(id));
    if (!r) return;
    if (S.want !== id) return;
    if (!r.load || !Array.isArray(r.items)) throw new Error('وردەکاریی بارەکە بە تەواوی نەگەیشت.');
    if (S.loadId !== id) { S.q = ''; S.filter = 'all'; }
    S.can = r.can || S.can; S.load = r.load; S.items = r.items || []; S.summary = r.summary; S.loadId = id; S.selected.clear(); S.page = null;
    S.mode = routeOf(r.load).mode;
    if (S.filter === 'missing' && (!receipt(S.load) || S.load.status === 'receiving' || receipt(S.load).done)) S.filter = 'all';
    if (['unpaid', 'pricing'].includes(S.filter) && !S.can.money) S.filter = 'all';
    S.checks = loadChecks();
    if (S.filter.startsWith('gap-') && !S.checks.some(g => g.id === S.filter)) S.filter = 'all';
    if (S.filter === 'all' && !S.q) S.filter = defaultFilter();
    drawLoad();
  }
  function defaultFilter() {
    const st = S.load?.status;
    if (S.can.erbil && !receivesAt(routeOf(S.load).origin) && (st === 'shipped' || st === 'arrived') && S.items.some(i=>!i.erbil_arrived_at)) return 'waiting';
    if (S.can.deliver && !S.can.erbil && st === 'arrived' && S.items.some(i=>i.handover_stage === 'ready')) return 'ready';
    return 'all';
  }
  const FILTERS = [['all', 'هەموو'], ['waiting', 'نەگەیشتوو'], ['ready', 'ئامادەی گەیاندن'], ['delivered', 'گەیەندراو']];
  // Each issue counts rows. One row with several issues counts just once in the summary.
  const stageText = {
    assigned: 'لە گەشتی گەیاندندایە', held: 'هێڵدراو لە کۆگا',
    incomplete: 'وەرگرتنی گروپ ناتەواوە', blocked: 'ڕاگیراو بۆ پشکنینی کۆگا',
    decision: 'چاوەڕێی بڕیاری کڕیار', manual: 'پشکنینی دەستی پێویستە', unknown: 'دۆخی گەیاندن بەردەست نییە',
  };
  function loadChecks() {
    if (!S.load || S.load.status === 'closed') return [];
    const volume = routeOf(S.load).unit === 'cbm';
    const rules = [
      ['owner','بێ پەیوەندی بە تۆماری کڕیار',i => !i.directory_customer_id],
      ['phone','ژمارەی تەلەفۆن نییە',i => i.contact_check?.needs_phone],
      ['portal','بێ هەژماری پۆرتاڵ',i => i.contact_check?.needs_portal],
      ['directory','پشکنینی پەیوەندی بەردەست نییە',i => i.contact_check === null],
    ];
    // Origin kg is optional and cannot settle an Erbil weight or change CBM.
    if (volume || !originPhase(S.load)) rules.push(['measure',volume ? 'بێ CBM' : 'بێ کێش',
      i => moneyNumber(volume ? i.cbm : i.weight_kg) == null]);
    if (S.can.money) rules.push(['rate','نرخی کڕیار دانەنراوە',i => moneyNumber(i.rate_usd_per_kg) == null]);
    for (const [key, label] of Object.entries(stageText)) {
      if (key !== 'assigned') rules.push([key, label, i => i.handover_stage === key]);
    }
    return rules.map(([key,label,test]) => ({
      id:'gap-' + key, label, ids:new Set(S.items.filter(i => !i.delivered_at && test(i)).map(i=>i.id)),
    })).filter(g=>g.ids.size);
  }
  function reviewPanel(checks) {
    if (!checks.length) return '';
    const count = new Set(checks.flatMap(g=>[...g.ids])).size;
    return '<details class="card gl-review"><summary><span>ڕیزی پێویست بە پشکنین</span> ' + U(num(count,0)) + '</summary>'
      + '<div>' + checks.map(g => '<button type="button" class="btn" data-gap="' + g.id + '" aria-pressed="' + (S.filter===g.id)
        + '"><span>' + g.label + '</span> ' + U(num(g.ids.size,0)) + '</button>').join('') + '</div></details>';
  }
  function filtered() {
    const gap = S.checks?.find(g=>g.id===S.filter);
    const q = S.q.toLowerCase(), byCbm = routeOf(S.load).unit === 'cbm';
    return S.items.filter((i) => {
      if (q && !(String(i.gc_code || '').toLowerCase().includes(q) || String(i.customer_label || '').toLowerCase().includes(q) || String(i.item_type).toLowerCase().includes(q))) return false;
      if (gap) return gap.ids.has(i.id);
      if (S.filter === 'missing') return !i.cartons_expected || Number(i.cartons_in_erbil || 0) < Number(i.cartons_expected);
      if (S.filter === 'waiting') return !i.erbil_arrived_at;
      if (S.filter === 'ready') return i.handover_stage === 'ready' && i.erbil_arrived_at && !i.delivered_at;
      if (S.filter === 'delivered') return Boolean(i.delivered_at);
      if (S.filter === 'pricing') return pendingPrice(i, byCbm);
      if (S.filter === 'unpaid') return !pendingPrice(i, byCbm) && Number(i.amount_usd) > 0 && i.payment_status !== 'paid';
      return true;
    });
  }

  // A real zero is a valid price. An absent rate or measurement has no
  // monetary value yet. Use the same inputs in the table, detail and export.
  function moneyNumber(v) {
    if (typeof v !== 'number' && (typeof v !== 'string' || !v.trim())) return null;
    return Number.isFinite(Number(v)) ? Number(v) : null;
  }
  const pendingPrice = (item, byCbm = item.billing_unit === 'cbm') =>
    moneyNumber(item.rate_usd_per_kg) == null || moneyNumber(item.amount_usd) == null
    || moneyNumber(byCbm ? item.cbm : item.weight_kg) == null;
  function pendingLabel(item, load) {
    if (moneyNumber(item.rate_usd_per_kg) != null && originPhase(load)) {
      if (routeOf(load).unit === 'cbm') return moneyNumber(item.cbm) == null ? 'چاوەڕێی پێوانی CBM' : 'چاوەڕێی نرخ';
      if (moneyNumber(item.weight_kg) == null) return 'چاوەڕێی کێشی هەولێر';
    }
    return 'چاوەڕێی نرخ';
  }
  function loadPrices(load, byCbm) {
    const rates = new Map();
    const keep = (type, raw) => {
      const rate = moneyNumber(raw);
      if (rate != null) rates.set(String(type || '').trim(), rate);
    };
    // Item details can open directly from an account, outside the current load.
    if (S.load === load || (load.id && S.load?.id === load.id)) {
      for (const t of S.summary?.types || []) keep(t.item_type, t.carrier_usd_per_kg);
    }
    for (const [type, value] of Object.entries(load.carrier_rates || {})) keep(type, value);
    const fx = moneyNumber(load.fx_iqd_per_usd);
    return (item) => {
      const amount = pendingPrice(item, byCbm) ? null : Number(item.amount_usd);
      const rate = rates.get(String(item.item_type || '').trim());
      const quantity = moneyNumber(byCbm ? item.cbm : item.weight_kg);
      const cost = rate != null && quantity != null ? bill(quantity, rate) : null;
      const profit = amount != null && cost != null ? (Math.round(amount * 100) - Math.round(cost * 100)) / 100 : null;
      const dinars = amount != null && fx > 0 ? Math.round(Number((amount * fx).toFixed(6))) : null;
      return { amount, rate, cost, profit, dinars };
    };
  }
  // Missing weights and missing rates may be on different rows. Counting
  // either column alone cannot distinguish an entirely pending load from a
  // legitimate zero. Once per render/export, index the actual priced lines.
  function pricedGroups(items, byCbm) {
    const seen = new Set();
    for (const item of items) if (!pendingPrice(item, byCbm)) seen.add(item.item_type);
    return group => group.lines > 0 && (group.item_type == null ? !seen.size : !seen.has(group.item_type));
  }
  const typeMargin = t => t.unpriced || t.unweighed || t.carrier_cost_usd == null || t.carrier_usd_per_kg == null
    ? null : t.profit_usd;

  function listWeight(load) {
    const initial = originPhase(load);
    const value = initial ? load.dubai_weight_kg : load.weight_kg;
    return Number(value) > 0 ? kg(value) + ' <small>' + weightTitle(initial) + '</small>' : '—';
  }
  // API aggregates coalesce an empty sum to zero. Count measured lines
  // instead, and keep the optional dispatch total out of pricing and profit.
  function weightSummary(load, items) {
    const initial = originPhase(load);
    let count = 0, hundredths = 0;
    for (const item of items) {
      const value = lineWeight(item, initial);
      if (value == null) continue;
      count++;
      hundredths += Math.round(value * 100);
    }
    const subtitle = !items.length ? '' : initial && !count && load.status === 'receiving' ? 'تۆمارکردنی کێش ئارەزوومەندانەیە'
      : initial ? num(count, 0) + ' لە ' + num(items.length, 0) + ' ڕیز کێشیان هەیە'
      : count === items.length ? 'هەموو کێشراون' : num(count, 0) + ' لە ' + num(items.length, 0) + ' ڕیز کێشراوە';
    return [weightTitle(initial), count ? num(hundredths / 100) + ' kg' : '—', subtitle];
  }

  function drawLoad() {
    const L = S.load, can = S.can, money = can.money, t = S.summary?.total || {};
    const st = L.status, R = routeOf(L), here = receivesAt(R.origin), byCbm = R.unit === 'cbm', u = unitName(R.unit);
    const carrier = carrierName(L.carrier_name);
    const awaitingCharge = money && pricedGroups(S.items, byCbm);
    const daily = []; // the everyday Erbil work comes first
    // Goods that the origin did not register. On a load registered here that is the work itself, until all are in.
    const register = can.register && st === 'arrived' && window.gcErbilRegister, own = Boolean(L.registered_in_erbil);
    const missingGoods = register && own && (!S.items.length || Number(t.boxes || 0) < Number(L.declared_cartons || 0));
    const goodsButton = '<button type="button" class="btn' + (missingGoods ? ' primary' : '') + '" data-er-goods-open>+ <span>تۆمارکردنی کاڵا</span></button>';
    if (missingGoods) daily.push(goodsButton);
    // Then the steps of the load. A phone keeps the tools, which are not needed every day, under one button.
    const acts = [], tools = [];
    if (st === 'receiving' && here) {
      const camera = typeof ops()?.bulkReceive === 'function';
      if (camera) acts.push('<button class="btn primary" data-bulk-scan>زۆر پارسێل · کامێرای بەردەوام</button>');
      acts.push('<button class="btn' + (camera ? '' : ' primary') + '" data-receive>+ وەرگرتنی کاڵا</button>');
    }
    if (R.origin === 'dubai' && here && !own && ['receiving','shipped','arrived'].includes(st)) acts.push(photoReviewButton());
    if (['dubai','china'].includes(R.origin)) {
      if (here && ops()?.loading && !own) (st === 'receiving' ? acts : tools).push('<button class="btn" data-loading-open>'
        +(st==='receiving'?'پشکنین و ناردن بۆ هەولێر':'تۆماری بارکردن')+'</button>');
    } else if (st==='receiving' && (here || can.rates)) acts.push('<button class="btn" data-status="shipped">داخستن و ناردن بۆ هەولێر</button>');
    if (st === 'shipped' && (here || can.rates)) tools.push('<button class="btn" data-status="receiving">گەڕانەوە بۆ وەرگرتن</button>');
    if (st === 'shipped' && (can.erbil || here || can.rates)) acts.push('<button class="btn" data-status="arrived">تۆمارکردنی گەیشتنی بار</button>');
    if (st === 'arrived' && can.rates) acts.push('<button class="btn" data-status="closed">داخستنی بار</button>');
    if (st === 'closed' && can.rates) tools.push('<button class="btn" data-status="arrived">کردنەوەی دووبارە</button>');
    if (ops() && can.erbil && (st === 'shipped' || st === 'arrived')) {
      const left = S.items.filter(ops().weighLeft).length;
      daily.push('<button class="btn' + (left && !missingGoods ? ' primary' : '') + '" data-weigh-open><span>کێشانی کاڵا</span>' + (left ? ' ' + U(num(left, 0)) : '') + '</button>',
        '<button class="btn' + (left || own ? '' : ' primary') + '" data-op="erbilScan">سکانی کارتۆن</button>');
    }
    if (ops() && (can.deliver || can.rates) && st === 'arrived') daily.push('<button class="btn" data-op="delivery">گەیاندن</button>');
    if (register && !missingGoods) daily.push(goodsButton);
    if (money && window.gcBusiness) tools.push(window.gcBusiness.button('expenses',L.id));
    if (window.gcBusiness && ['receiving','shipped'].includes(st)) tools.push(window.gcBusiness.button('transit',L.id));
    if (can.rates && st !== 'closed') tools.push('<button class="btn" data-settings>تێچوی بار و دۆلار</button>');
    if (can.rates && st !== 'closed' && (t.unpriced || 0) > 0) acts.push('<button class="btn" data-apply>دانانی نرخ بۆ ' + num(t.unpriced, 0) + ' ڕیز</button>');
    acts.push('<button type="button" class="btn gl-skip-items" data-show-items>ناوەڕۆکی بار</button>');
    tools.push('<button class="btn" data-export>داگرتنی Excel</button>');
    const kpis = [['کڕیار', num(t.customers, 0)], ['ڕیز', num(t.lines, 0)], ['کارتۆن', num(t.boxes, 0)], ['دانە', num(t.pieces, 0)]];
    if (byCbm) kpis.push(['قەبارە', S.items.some(i => moneyNumber(i.cbm) != null) ? num(t.cbm, 3) + ' CBM' : '—',
      !S.items.length ? '' : t.unweighed ? num(t.unweighed, 0) + ' ڕیز بێ CBM' : 'هەموو پێوراون']);
    kpis.push(weightSummary(L, S.items));
    const showReceipt = st !== 'receiving' && receipt(L);
    if (money) {
      const pending = t.unpriced || t.unweighed;
      const costMissing = t.missing_carrier_rates || (t.unweighed && L.final_cost_usd == null);
      kpis.push(
        [pending ? 'کۆی کاڵای نرخدراو' : 'کۆی پارە', usd(awaitingCharge(t) ? null : t.amount_usd), iqd(awaitingCharge(t) ? null : t.amount_iqd)],
        [carrier, usd(costMissing ? null : t.carrier_cost_usd), costMissing ? 'تێچوی بار کەمە' : t.margin_state === 'confirmed_cost' ? 'تێچووی گواستنەوە پشتڕاست کراوە' : 'تێچووی خەمڵێنراو'],
        // Keep the original Sorani copy so the site catalogue can switch in place.
        ['قازانج پێش خەرجیی تر', !t.lines || pending || costMissing || t.margin_state === 'incomplete' ? '—' : usd(t.profit_usd),
          !t.lines || pending || costMissing ? 'هێشتا کێش، قەبارە، نرخ یان تێچوو تەواو نییە.' : iqd(t.profit_iqd)]);
    }
    const measure = x => x.unweighed >= x.lines ? '—' : byCbm ? cbm(x.cbm) : kg(x.weight_kg);
    const types = (S.summary?.types || []).map((x) => '<tr><td><b>' + esc(x.item_type) + '</b></td><td>' + num(x.lines, 0) + '</td><td>' + num(x.boxes, 0) + '</td><td>' + measure(x) + (x.unweighed ? ' <span class="pill warn">' + x.unweighed + ' بێ ' + (byCbm ? 'CBM' : 'کێش') + '</span>' : '') + '</td>'
      + (money ? '<td>' + U(usd(awaitingCharge(x) ? null : x.amount_usd)) + '</td><td>' + (x.carrier_usd_per_kg == null ? '<span class="pill red">نییە</span>' : U(num(x.carrier_usd_per_kg) + '$')) + '</td><td>' + U(usd(x.unweighed ? null : x.carrier_cost_usd)) + '</td><td><b>' + U(usd(typeMargin(x))) + '</b></td>' : '') + '</tr>').join('');
    view().innerHTML = '<div class="gl">'
      + '<div class="section-head"><div><button class="btn ghost gl-back" data-back>→ ' + esc(S.back ? S.backLabel || 'گەڕانەوە' : MODE[R.mode][0]) + '</button>'
      + '<h1>بار ' + ltr(L.load_code) + ' ' + statusPill(st, R.origin, L) + ' ' + routeBadge(L) + '</h1>'
      + '<p>' + (own ? 'تۆمارکرا ' : 'کرایەوە ') + day(L.opened_at) + (L.shipped_at ? ' · نێردرا ' + dispatchTime(L.shipped_at) : '') + (L.arrived_at ? ' · گەیشت ' + day(L.arrived_at) : '') + (L.closed_at ? ' · داخرا ' + day(L.closed_at) : '')
      + ' · ' + esc(carrier) + ' · نرخ بە ' + u + (money ? ' · <span>نرخی تۆمارکراوی بار</span> ' + U('$1 = ' + num(L.fx_iqd_per_usd, 2) + ' IQD') : '') + (L.notes ? ' · ' + esc(L.notes) : '') + '</p></div>'
      + '<div class="actions" data-work-load="' + esc(L.id) + '">' + daily.concat(acts).join('')
      + '<button type="button" class="btn ws-more-tools" aria-expanded="false" aria-controls="gl-load-tools">زیاتر</button>'
      + '<div class="ws-extra" id="gl-load-tools">' + tools.join('') + '</div></div></div>'
      + reviewPanel(S.checks)
      + receiptPanel(L, true) + (window.gcErbilRegister?.card(L, S.items) || '')
      + '<div class="grid-kpi gl-kpi gl-load-kpi">' + kpis.map(([k, v, sub]) => '<div class="kpi"><span>' + esc(k) + '</span><strong dir="ltr">' + esc(v) + '</strong>' + (sub ? '<small dir="auto">' + esc(sub) + '</small>' : '') + '</div>').join('') + '</div>'
      + (types ? '<details class="card gl-types"' + (matchMedia('(min-width: 1366px)').matches ? ' open' : '') + '>'
        + '<summary>کورتەی جۆرەکان (' + num(S.summary.types.length, 0) + ')</summary>'
        + '<p class="muted">' + (byCbm ? 'CBM' : 'کیلۆ') + ' × نرخی جۆر' + (money ? ' · لە بەرامبەر نرخی ' + esc(carrier) : '') + '</p><div class="table-wrap"><table class="table gl-table compact"><thead><tr><th>جۆر</th><th>ڕیز</th><th>کارتۆن</th><th>' + (byCbm ? 'قەبارە' : weightTitle(false)) + '</th>' + (money ? '<th>پارەی کڕیاران</th><th>' + esc(carrier) + '/' + u + '</th><th>تێچوو</th><th>قازانج</th>' : '') + '</tr></thead><tbody>' + types + '</tbody></table></div></details>' : '')
      + '<div class="toolbar gl-toolbar"><input class="field" type="search" data-q placeholder="گەڕان: GC، ناو، جۆر" value="' + esc(S.q) + '" aria-label="گەڕان">'
      + '<div class="gl-filters" role="group" aria-label="فلتەر">' + FILTERS.concat(showReceipt && !showReceipt.done ? [['missing','سکانی ناتەواو']] : [], money ? [['unpaid', 'پارە نەدراو'], ['pricing', 'چاوەڕێی نرخ']] : []).map(([k, label]) => '<button class="btn ' + (S.filter === k ? 'primary' : '') + '" data-filter="' + k + '" aria-pressed="' + (S.filter === k) + '">' + label + '</button>').join('') + '</div></div>'
      + '<div class="gl-active-gap" role="status" hidden></div><div data-lines></div></div>';
    const root = view();
    fitTables(root);
    drawLines();
    root.querySelector('[data-back]').addEventListener('click', () => { S.q = ''; S.filter = 'all'; goBack().catch(fail); });
    root.querySelector('[data-receive]')?.addEventListener('click', () => receiveModal(S.load).catch((e) => toast(kuError(e.message), 'bad')));
    // data-bulk is the delivery toolbar of the lines (drawn above); this is the scan button only.
    root.querySelector('[data-bulk-scan]')?.addEventListener('click', () => ops().bulkReceive(S.load).catch((e) => toast(kuError(e?.message), 'bad')));
    root.querySelector('[data-settings]')?.addEventListener('click', () => loadSettings().catch((e) => toast(kuError(e.message), 'bad')));
    root.querySelector('[data-export]').addEventListener('click', (e) => exportLoad(e.currentTarget).catch((err) => toast(kuError(err?.message), 'bad')));
    bindOps(root);
    window.GCTools?.mount(root, 'loads');
    const more = root.querySelector('[data-work-load] > .ws-more-tools');
    if (more.nextElementSibling.children.length < 2) more.remove();
    else more.addEventListener('click', () => more.setAttribute('aria-expanded', String(more.getAttribute('aria-expanded') !== 'true')));
    root.querySelector('[data-apply]')?.addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      try { const r = await post('apply_rates', { id: S.load.id }); toast(r.updated + ' ڕیز نرخیان بۆ دانرا'); await openLoad(S.load.id); } catch (err) { e.currentTarget.disabled = false; toast(kuError(err.message), 'bad'); }
    });
    bindPhotoReview(root, L.id);
    root.querySelector('[data-open-receipts]')?.addEventListener('click',()=>ops().receiptList(L).catch(e=>toast(kuError(e.message),'bad')));
    root.querySelector('[data-weigh-open]')?.addEventListener('click',()=>ops().weigh(L).catch(e=>toast(kuError(e.message),'bad')));
    root.querySelector('[data-er-goods-open]')?.addEventListener('click',()=>window.gcErbilRegister.goods(L).catch(e=>toast(kuError(e.message),'bad')));
    root.querySelector('[data-er-edit]')?.addEventListener('click',()=>window.gcErbilRegister.load(L));
    root.querySelector('[data-loading-open]')?.addEventListener('click',()=>ops().loading(L).catch(e=>toast(kuError(e.message),'bad')));
    root.querySelectorAll('[data-status]').forEach((b) => b.addEventListener('click', () => setStatus(b.dataset.status, b)));
    const q = root.querySelector('[data-q]');
    root.querySelector('[data-show-items]').addEventListener('click', () => {
      const toolbar = root.querySelector('.gl-toolbar');
      toolbar.tabIndex = -1;
      toolbar.focus({ preventScroll: true });
      toolbar.scrollIntoView({ block: 'start' });
    });
    root.querySelector('[data-show-missing]')?.addEventListener('click', () => {
      S.q = ''; q.value = '';
      root.querySelector('[data-filter="missing"]').click();
      root.querySelector('[data-show-items]').click();
    });
    q.addEventListener('input', () => { S.q = q.value.trim(); S.selected.clear(); drawLines(); });
    root.querySelectorAll('[data-filter],[data-gap]').forEach((b) => b.addEventListener('click', () => {
      S.filter = b.dataset.filter || b.dataset.gap;
      S.selected.clear();
      if (b.dataset.gap) { S.q = ''; q.value = ''; }
      root.querySelectorAll('[data-filter],[data-gap]').forEach(x => {
        x.classList.toggle('primary', x === b);
        x.setAttribute('aria-pressed', String(x === b));
      });
      drawLines();
      if (b.dataset.gap) root.querySelector('[data-show-items]').click();
    }));
  }

  function drawLines() {
    const host = view().querySelector('[data-lines]');
    if (!host) return;
    const rows = filtered(), can = S.can, money = can.money;
    const filterName = view().querySelector('.gl-active-gap');
    const gap = S.checks?.find(g => g.id === S.filter);
    filterName.hidden = !gap;
    filterName.textContent = gap ? uiText(gap.label) + ' · ' + num(rows.length,0) : '';
    const R = routeOf(S.load), byCbm = R.unit === 'cbm';
    const prices = money && loadPrices(S.load, byCbm);
    const initial = originPhase(S.load);
    function weightCell(item) {
      const value = lineWeight(item, initial);
      if (value != null) return '<b dir="ltr">' + num(value) + ' kg</b>';
      if (initial && canWeighAtOrigin(S.load, item, can)) {
        return '<button type="button" class="btn small-btn" data-origin-kg="' + esc(item.id) + '">+ کێش</button>';
      }
      return initial || byCbm ? '<span class="muted">—</span>' : '<span class="pill warn">بێ کێش</span>';
    }
    function moneyCells(item) {
      const {amount, cost, profit, dinars} = prices(item);
      return '<td>' + (item.rate_usd_per_kg == null ? '<span class="pill red">بێ نرخ</span>' : U(num(item.rate_usd_per_kg))) + '</td>'
        + '<td><b>' + U(usd(amount)) + '</b></td><td>' + U(iqd(dinars)) + '</td>'
        + '<td>' + (cost == null ? '<span class="pill warn">نییە</span>' : U(usd(cost))) + '</td>'
        + '<td>' + (profit == null ? '<span class="muted">—</span>' : '<b class="' + (profit < 0 ? 'tower-number-alert' : '') + '">' + U(usd(profit)) + '</b>') + '</td>'
        + '<td>' + (amount == null ? '<span class="pill warn">' + pendingLabel(item, S.load) + '</span>' : payPill(item.payment_status)) + '</td>';
    }
    const selectable = (can.deliver || can.rates) && S.load.status === 'arrived';
    const weighs = (i) => can.erbil && ops() && ['shipped', 'arrived'].includes(S.load.status) && ops().weighLeft(i);
    const cartonPill = (i) => S.load.status === 'receiving' || i.cartons_expected == null ? ''
      : !Number(i.cartons_expected) ? ' <span class="pill warn">ژمارە دیاری نەکراوە</span>'
      : ' <span class="pill ' + (Number(i.cartons_in_erbil) >= Number(i.cartons_expected) ? 'mint' : 'warn') + '" title="کارتۆنی سکانکراو لە هەولێر"><span>کارتۆن</span> ' + U(num(i.cartons_in_erbil, 0) + '/' + num(i.cartons_expected, 0)) + '</span>';
    if (!rows.length) { host.innerHTML = '<div class="empty">' + (S.items.length ? 'هیچ ڕیزێک بەم فلتەرە نییە.' : 'هێشتا هیچ کاڵایەک لەم بارەدا وەرنەگیراوە.') + '</div>'; return; }
    host.innerHTML = (selectable ? '<div class="gl-bulk" data-bulk hidden><span data-count></span>'
      + (ops() ? '<button class="btn primary" data-deliver-photo>گەیاندن بە وێنە</button>' : '')
      + (can.rates ? '<input class="field small" data-driver placeholder="ناوی شۆفێر (وەک REBIN KIA)" maxlength="80"><button class="btn" data-deliver title="بێ وێنە: تەنها بۆ ڕاستکردنەوەی بەڕێوەبەر">گەیەندرا ✓ (بێ وێنە)</button>' : '') + '</div>' : '')
      + '<div class="table-wrap"><table class="table gl-table gl-lines"><thead><tr>' + (selectable ? '<th data-wide><span class="sr-only">هەڵبژاردن</span></th>' : '') + '<th>کڕیار</th><th>جۆر</th><th>کارتۆن</th><th>دانە</th><th data-extra>' + esc(oName(R.origin)) + '</th>' + (byCbm ? '<th>CBM</th><th data-extra>' : '<th>') + weightTitle(initial) + '</th>'
      + (money ? '<th data-extra>$/' + unitName(R.unit) + '</th><th data-extra>$</th><th data-extra>IQD</th><th data-extra>تێچوی بار</th><th data-extra>قازانج</th><th data-extra>پارە</th>' : '') + '<th>هەولێر</th><th data-extra>گەیاندن</th><th></th></tr></thead><tbody>'
      + rows.map((i) => '<tr data-item="' + esc(i.id) + '">'
        + (selectable ? '<td>' + (i.erbil_arrived_at && !i.delivered_at && ['ready','manual','decision'].includes(i.handover_stage) ? '<label class="gl-pick-area"><input type="checkbox" data-pick="' + esc(i.id) + '" aria-label="هەڵبژاردنی ' + esc(i.gc_code || i.customer_label) + '"' + (S.selected.has(i.id) ? ' checked' : '') + '></label>' : '') + '</td>' : '')
        + '<td><b>' + (i.gc_code ? ltr(i.gc_code) : '') + '</b><span class="gl-name" translate="no" dir="auto">' + esc(i.customer_label) + '</span></td>'
        + '<td>' + esc(i.item_type) + '</td><td>' + num(i.boxes, 0) + '</td><td>' + num(i.pieces, 0) + '</td>'
        + '<td><span class="gl-dates">' + (i.dubai_received_dates || []).map(day).join('، ') + '</span>' + (i.dubai_photo_count ? ' <span class="pill">' + num(i.dubai_photo_count, 0) + ' وێنە</span>' : '') + '</td>'
        + (byCbm ? '<td>' + (i.cbm == null ? '<span class="pill warn">بێ CBM</span>' : '<b dir="ltr">' + num(i.cbm, 3) + ' CBM</b>') + '</td>' : '')
        + '<td>' + weightCell(i) + '</td>'
        + (money ? moneyCells(i) : '')
        + '<td>' + (i.erbil_arrived_at ? '<span class="pill mint">✓ ' + day(i.erbil_arrived_at) + '</span>' + (i.erbil_photo_count ? ' <span class="pill">' + num(i.erbil_photo_count, 0) + ' وێنە</span>' : '') : '<span class="muted">—</span>') + cartonPill(i)
          + (stageText[i.handover_stage] ? ' <span class="pill warn">' + esc(stageText[i.handover_stage]) + '</span>' : '') + '</td>'
        + '<td>' + (i.delivered_at ? '<span class="pill mint">' + day(i.delivered_at) + '</span>' + (i.delivery_photo_count ? ' <span class="pill" title="وێنەی گەیاندن">' + num(i.delivery_photo_count, 0) + ' وێنە</span>' : '') : '') + (i.delivery_receiver ? '<span class="gl-name">وەرگر: ' + esc(i.delivery_receiver) + '</span>' : '') + (i.delivery_driver ? '<span class="gl-name">' + esc(i.delivery_driver) + '</span>' : '') + '</td>'
        + '<td>' + (weighs(i) ? '<button class="btn primary small-btn" data-weigh-line="' + esc(i.id) + '">کێش و وێنە</button>'
          : '<button class="btn primary small-btn" data-open="' + esc(i.id) + '">بینین</button>') + '</td></tr>').join('')
      + '</tbody></table></div>';
    fitTables(host);
    host.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); itemModal(b.dataset.open).catch(fail); }));
    host.querySelectorAll('[data-origin-kg]').forEach(b => b.addEventListener('click', () => itemModal(b.dataset.originKg, null, true).catch(fail)));
    host.querySelectorAll('[data-weigh-line]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); ops().weigh(S.load, b.dataset.weighLine).catch(fail); }));
    host.querySelectorAll('tr[data-item]').forEach((tr) => tr.addEventListener('click', (e) => { if (e.target.closest('input,button,.gl-pick-area')) return; itemModal(tr.dataset.item).catch(fail); }));
    const bulk = host.querySelector('[data-bulk]');
    const sync = () => { if (!bulk) return; bulk.hidden = !S.selected.size; bulk.querySelector('[data-count]').textContent = S.selected.size + ' ڕیز هەڵبژێردرا'; };
    host.querySelectorAll('[data-pick]').forEach((c) => c.addEventListener('change', () => { c.checked ? S.selected.add(c.dataset.pick) : S.selected.delete(c.dataset.pick); sync(); }));
    sync();
    bulk?.querySelector('[data-deliver-photo]')?.addEventListener('click', () => {
      const picked = S.items.filter((i) => S.selected.has(i.id));
      const keys = new Set(picked.map((i) => i.directory_customer_id || String(i.customer_label || '').trim().toUpperCase()));
      if (keys.size !== 1) { toast('لە یەک جاردا تەنها کاڵای یەک کڕیار هەڵبژێرە.', 'bad'); return; }
      ops().delivery({ items: picked }).catch((err) => toast(kuError(err?.message), 'bad'));
    });
    bulk?.querySelector('[data-deliver]')?.addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      try {
        const r = await post('mark_delivered', { item_ids: [...S.selected], delivery_driver: bulk.querySelector('[data-driver]').value.trim() });
        toast(r.delivered + ' ڕیز وەک گەیەندراو تۆمارکرا'); await openLoad(S.load.id);
      } catch (err) { e.currentTarget.disabled = false; toast(kuError(err.message), 'bad'); }
    });
  }

  // What staff read after a departure, with the number of customers who were told that their load left.
  const departedNote = (r) => 'بار نێردرا بۆ هەولێر و چووە مانیفێست' + (r?.notified > 0 ? ' · کڕیاری ئاگادارکراو: ' + r.notified : '');
  async function setStatus(status, btn) {
    const ask = { shipped: 'وەرگرتنی بارەکە دابخرێت و بنێردرێت بۆ هەولێر؟ دوای ئەمە کاڵای نوێ وەرناگیرێت و بارەکە دەچێتە مانیفێست.', closed: 'بارەکە دابخرێت؟ دوای داخستن کێش و نرخ ناگۆڕدرێن.', receiving: 'بارەکە بگەڕێتەوە بۆ وەرگرتن؟', arrived: 'بارەکە وەک گەیشتوو بە هەولێر تۆمار بکرێت؟' }[status];
    const extra = status === 'closed' && receipt(S.load) && !receipt(S.load).done
      ? 'وەرگرتنی کارتۆنەکان تەواو نییە. دوای داخستن سکان ڕادەگیرێت.'
      : status === 'arrived' && S.load.status === 'shipped' ? 'ئەم هەنگاوە هیچ کارتۆنێک وەک سکانکراو تۆمار ناکات.' : '';
    if (ask && !confirm([extra,ask].filter(Boolean).map(t=>uiText(t)).join('\n'))) return;
    btn.disabled = true;
    try { const r = await post('set_load_status', { id: S.load.id, status }); toast(status === 'shipped' ? departedNote(r) : 'دۆخی بار گۆڕدرا'); await openLoad(S.load.id); } catch (err) { btn.disabled = false; toast(kuError(err.message), 'bad'); }
  }

  // ---------- receipt at the origin (Dubai, China, USA) ----------
  function photoPicker(id) {
    const accept = ' accept="image/jpeg,image/png,image/webp,image/heic,image/heif" hidden>';
    const picker = id === 'glPhotoIn'
      ? '<label class="btn gl-camera" for="glPhotoInCamera">📷 وێنە گرتن</label><input id="glPhotoInCamera" type="file" capture="environment"' + accept
        + '<label class="btn gl-camera" for="glPhotoIn">هەڵبژاردنی وێنەکان</label><input id="glPhotoIn" type="file" multiple' + accept
      : '<label class="btn gl-camera" for="' + id + '">📷 وێنە گرتن / هەڵبژاردن</label><input id="' + id + '" type="file" capture="environment" multiple' + accept;
    return '<div class="gl-photos">' + picker + '<div class="photo-grid gl-thumbs" data-thumbs></div>'
      + '<div data-photo-pages hidden></div><small class="muted" data-photo-note role="status">زۆرترین ' + photoLimit(id) + ' وێنە.</small></div>';
  }
  function bindPhotos(root, id) {
    const files = [], max = photoLimit(id), origin = id === 'glPhotoIn';
    const input = root.querySelector('#' + id), thumbs = root.querySelector('[data-thumbs]'), note = root.querySelector('[data-photo-note]');
    const pages = root.querySelector('[data-photo-pages]');
    let page = 0, reading = Promise.resolve(), observer;
    const draw = (pickedFiles = false) => {
      thumbs.querySelectorAll('img[data-blob]').forEach((img) => URL.revokeObjectURL(img.src));
      const last = Math.max(0, Math.ceil(files.length / PHOTO_PAGE) - 1);
      page = Math.max(0, Math.min(page, last));
      const start = page * PHOTO_PAGE;
      thumbs.innerHTML = files.slice(start, start + PHOTO_PAGE).map((f, j) => {
        const i = j + start;
        return '<div class="photo gl-thumb"><img data-blob loading="lazy" alt="وێنەی ' + (i + 1) + '" src="' + URL.createObjectURL(f) + '"><button type="button" class="gl-x" data-rm="' + i + '" aria-label="لابردنی وێنەی ' + (i + 1) + '">✕</button></div>';
      }).join('');
      thumbs.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => { files.splice(Number(b.dataset.rm), 1); draw(); }));
      if (pages) {
        pages.hidden = last === 0;
        pages.innerHTML = last ? '<button type="button" class="btn small-btn" data-prev-photo' + (!page ? ' disabled' : '') + '>پێشوو</button> <bdi>'
          + (page + 1) + ' / ' + (last + 1) + '</bdi> <button type="button" class="btn small-btn" data-next-photo' + (page === last ? ' disabled' : '') + '>دواتر</button>' : '';
        pages.querySelector('[data-prev-photo]')?.addEventListener('click', () => { page--; draw(); });
        pages.querySelector('[data-next-photo]')?.addEventListener('click', () => { page++; draw(); });
      }
      observer?.({ start, pickedFiles });
      note.textContent = files.length ? files.length + ' / ' + max + ' وێنە' : 'زۆرترین ' + max + ' وێنە.';
    };
    function pickedFiles(event) {
      const field = event.currentTarget, picked = Array.from(field.files);
      field.value = '';
      if (origin) {
        // Keep the original File handles, not 1000 decoded images or re-encoded blobs.
        if (files.length + picked.length > max) {
          toast('زۆرترین ' + max + ' وێنە. ئەم کۆمەڵە زیاد نەکرا. ' + (max - files.length) + ' شوێن ماوە.', 'bad');
          return;
        }
        files.push(...picked);
        page = picked.length === 1 ? Math.floor((files.length - 1) / PHOTO_PAGE) : 0;
        draw(picked.length > 0);
        return;
      }
      reading = reading.then(async () => {
        for (const f of picked) {
          if (files.length >= max) { toast('زۆرترین ' + max + ' وێنە', 'bad'); break; }
          files.push(await shrink(f));
        }
        draw(picked.length > 0);
      });
    }
    input.addEventListener('change', pickedFiles);
    if (origin) root.querySelector('#glPhotoInCamera').addEventListener('change', pickedFiles);
    return {
      files,
      ready: () => reading,
      redraw: () => draw(),
      goTo: index => { page = Math.floor(index / PHOTO_PAGE); draw(); },
      observe: callback => { observer = callback; },
      reset: () => { files.splice(0); page = 0; draw(); },
      add: (file) => { if (files.length >= max) return false; files.push(file); page = Math.floor((files.length - 1) / PHOTO_PAGE); draw(); return true; },
    };
  }

  // A batch belongs to the current form, staff member and exact ordered file selection.
  // A failed part can be retried without resending the previous parts or booking the goods twice.
  function originPhotoSender(form, actorId) {
    let pending;
    const progress = form.querySelector('[data-photo-progress]');
    const meter = progress.querySelector('progress');
    const hint = progress.querySelector('span');
    const retryFinal = 'تۆمارکردن پشتڕاست نەکرایەوە. بەبێ گۆڕینی زانیارییەکان لێرە دووبارە تۆمارکردن دابگرە.';
    // A change to the receipt or its files may start a new batch. Do not
    // display the previous upload's count against a different selection.
    const clearProgress = () => { progress.hidden = true; };
    form.addEventListener('input', clearProgress);
    form.addEventListener('change', clearProgress);
    form.addEventListener('click', e => { if (e.target.closest('[data-rm]')) clearProgress(); });
    return async (fd, files, btn) => {
      const check = () => {
        if (!form.isConnected || !actorId || window.gcStaffIdentity?.id !== actorId) throw new Error('Unauthorized');
      };
      const request = body => {
        check();
        return api('', { method: 'POST', form: body, timeout: 120000, actorId });
      };
      const key = JSON.stringify([...fd.entries()]);
      const same = pending && pending.key === key && files.length === pending.files.length && files.every((f, n) => pending.files[n] === f);
      if (!same) {
        if (pending?.finalizing) throw new Error('سەرەتا لە لیستی بارەکاندا بپشکنە کە تۆمارەکە پاشەکەوت بووە یان نا.');
        pending = null;
      }
      if (files.length > ORIGIN_PHOTOS) throw new Error('زۆرترین ' + ORIGIN_PHOTOS + ' وێنە.');
      const mb = 1024 * 1024;
      if (!pending && (files.length > MAX_PHOTOS || files.reduce((n, f) => n + f.size, 0) > 48 * mb)) {
        pending = { id: crypto.randomUUID(), files, key, offset: 0 };
      }
      const batch = pending;
      clearProgress();
      if (batch) {
        fd.set('photo_batch', batch.id);
        fd.set('photo_total', String(files.length));
        meter.max = files.length;
        meter.value = batch.offset;
        hint.textContent = 'تا تەواوبوونی تۆمارکردن ئەم پەنجەرەیە مەداخە.';
        progress.hidden = false;
      }
      let offset = batch?.offset || 0;
      while (offset < files.length) {
        check();
        if (batch) btn.textContent = 'ناردنی وێنەکان ' + offset + ' / ' + files.length;
        // Reuse the exact multipart payload until confirmed. Re-encoding on
        // retry could give different byte sizes and shift the next offset.
        let part = batch?.unconfirmed;
        if (!part) {
          part = new FormData();
          for (const [name, value] of fd) part.append(name, value);
          let bytes = 0, count = 0;
          for (; count < MAX_PHOTOS && offset + count < files.length; count++) {
            check();
            const file = await shrink(files[offset + count]);
            if (!file?.size) throw new Error('وێنەی ' + (offset + count + 1) + ' بەتاڵە.');
            if (file.size > 12 * mb) throw new Error('وێنەی ' + (offset + count + 1) + ' لە 12 مێگابایت گەورەترە.');
            if (bytes + file.size > 48 * mb) break;
            part.append('photos', file, file.name);
            bytes += file.size;
          }
          if (!batch) {
            if (count !== files.length) throw new Error('قەبارەی وێنەکان زۆر گەورەیە.');
            // Offer only the same processed files in the existing share sheet.
            files.splice(0, files.length, ...part.getAll('photos'));
            return request(part);
          }
          part.set('action', 'receive_photo_batch');
          part.set('photo_offset', String(offset));
          batch.unconfirmed = part;
        }
        const count = part.getAll('photos').length;
        const ack = await request(part).catch(err => {
          if (err.body?.code === 'photo_expired') pending = null;
          if (pending && (!err.status || err.status >= 500 || err.status === 429)) {
            hint.textContent = offset + ' لە ' + files.length + ' وێنە پشتڕاست کرایەوە. بۆ بەردەوامبوون لێرە دووبارە تۆمارکردن دابگرە.';
          } else clearProgress();
          throw err;
        });
        if (!ack?.ok || ack.photo_batch !== batch.id || ack.next_offset !== offset + count) throw new Error('Photo batch incomplete');
        batch.unconfirmed = null;
        offset += count;
        batch.offset = offset;
        meter.value = offset;
      }
      btn.textContent = 'تۆمارکردن…';
      if (batch) batch.finalizing = true;
      try {
        const result = await request(fd);
        if (batch && result?.ok === true && result.item?.id) { pending = null; clearProgress(); }
        else if (batch) hint.textContent = retryFinal;
        return result;
      } catch (err) {
        if (batch && err.status >= 400 && err.status < 500) batch.finalizing = false;
        if (err.body?.code === 'photo_expired') pending = null;
        if (pending?.finalizing) hint.textContent = retryFinal;
        else clearProgress();
        throw err;
      }
    };
  }

  const parcelHtml = (p) => (p.kind === 'sticker'
    ? '⚠️ ئەم کارتۆنە پێشتر وەرگیراوە (ستیکەری کارتۆنی ' + U((p.carton_no || '?') + ' / ' + (p.carton_total || '?')) + '): بار '
    : '⚠️ ئەم پارسێلە پێشتر وەرگیراوە: بار ') + ltr(p.load_code || '—') + ' · ' + (p.gc_code ? ltr(p.gc_code) + ' ' : '') + esc(p.customer_label || '')
    + (p.item_type ? ' · ' + esc(p.item_type) : '') + (p.received_on ? ' · ' + day(p.received_on) : '');
  // Like the server: Kurdish keyboards type ٣٧٠ for 370, and text copied from chat
  // apps carries invisible direction marks.
  const plain = (v) => Array.from(String(v || '').normalize('NFKC'), (ch) => {
    const c = ch.codePointAt(0);
    if ((c >= 0x200B && c <= 0x200F) || (c >= 0x202A && c <= 0x202E) || (c >= 0x2060 && c <= 0x2069) || c === 0xFEFF) return '';
    return (c >= 0x0660 && c <= 0x0669) || (c >= 0x06F0 && c <= 0x06F9) ? String(c & 0xF) : ch;
  }).join('');
  // Match the server's exact, typed codes. A prefix is still being typed:
  // keep the prompt neutral and never send it, even on a scanner's Enter.
  function intakeCode(value) {
    const raw = String(value ?? '').normalize('NFKC').replace(/[\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]/g, '')
      .replace(/[٠-٩۰-۹]/g, c => String(c.charCodeAt(0) & 15)).toUpperCase().replace(/[‐‑‒–—−]/g, '-').replace(/\s+/g, '');
    if (!raw || /^(?:G[._-]*C?|C[G]?|GC)[._-]*$/.test(raw)) return '';
    const number = /^(?:G[^A-Z0-9]{0,2}C|CG)?[^A-Z0-9]{0,3}0*([1-9]\d{0,7})$/.exec(raw);
    if (number) return 'GC-' + number[1];
    const code = /^GC\d/.test(raw) ? 'GC-' + raw.slice(2) : /^\d{1,8}$/.test(raw) ? 'GC-' + raw : raw;
    return /^GC-[A-Z0-9-]{2,30}$/.test(code) && /[A-Z0-9]/.test(code.slice(3)) ? code : '';
  }
  const cleanTracking = (v) => plain(v).toUpperCase().replace(/\s+/g, '');
  // A number the customer (or staff for them) registered before it arrived. `chosen` is
  // the customer now in the form; a different one gets a warning, not a block.
  const prealertHtml = (p, chosen, origin) => {
    const owner = p.customer || {};
    const other = Boolean(chosen && String(chosen.id) !== String(owner.id));
    return '<div class="' + (other ? 'gl-dup' : 'gl-pre') + '" role="' + (other ? 'alert' : 'status') + '">'
      + (other ? '⚠️ ئەم تراکینگە پێشوەختە بۆ کڕیارێکی دیکە تۆمارکراوە: ' : '📦 پێشوەختە تۆمارکراوە بۆ ')
      + ltr(owner.gc_code || '—') + ' <b>' + esc(owner.name || '') + '</b>'
      + (p.description ? ' · ' + esc(p.description) : '') + (p.expected_boxes ? ' · ' + num(p.expected_boxes, 0) + ' کارتۆن' : '')
      + (p.origin && origin && p.origin !== origin ? ' · <span class="muted">کڕیار ' + esc(oName(p.origin)) + ' ـی هەڵبژاردبوو</span>' : '')
      + (other && chosen.gc_code ? '<br>ئەگەر لیبڵەکە هی ' + ltr(chosen.gc_code) + ' ـە، تۆماری بکە؛ ژمارەکە بۆ پشکنین لە لیستی پێشوەختە دەمێنێتەوە.' : '')
      + '</div>';
  };
  const stickersReady = () => typeof window.gcCargoStickers?.mount === 'function';
  // Sticker codes end in the print batch and the carton: GC-244-7F3A09C2-C001.
  const stickerBatch = (code) => String(code || '').split('-').slice(-2, -1)[0] || '';

  async function receiveModal(load) {
    if (!load) return;
    const operator = window.gcStaffIdentity?.id;
    if (!window.gcCargoPhotos?.snapshots) await ensurePhotos();
    if (operator !== window.gcStaffIdentity?.id) return;
    // A staff member explicitly opened a receipt. Warm local decoding
    // alongside the rate lookup, without opening the camera.
    window.gcLabelReader?.prepare?.({ print: true });
    const R = routeOf(load), byCbm = R.unit === 'cbm', place = oName(R.origin);
    const types = typesFor(R.origin, R.mode);
    const scanner = typeof window.gcLabelReader?.scan === 'function';
    const m = modal('وەرگرتنی کاڵا لە ' + esc(place) + ' · بار ' + ltr(load.load_code),
      '<form class="gl-form" data-form novalidate>'
      + '<div class="gl-scan">'
      + (scanner ? '<button type="button" class="btn primary gl-scan-btn" data-scan>📷 سکانی لیبڵ<small>' +
        (R.origin === 'dubai' ? 'سکانی خۆکار و پشکنین پێش تۆمار' : 'ئەگەر GC بگونجێت خۆکار تۆمار دەبێت') + '</small></button>' : '')
      + (typeof ops()?.bulkReceive === 'function' ? '<button type="button" class="btn gl-scan-btn gl-bulk-btn" data-bulk-scan>📦 زۆر پارسێل<small>یەک کڕیار · کامێرای بەردەوام</small></button>' : '')
      + '<div class="form-field"><label for="glTrack">ژمارەی تراکینگی پارسێل (بارکۆد)</label><input id="glTrack" class="field gl-big" dir="ltr" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="JTE300544429585" maxlength="2048"></div>'
      + '<div class="gl-track-note" data-track-note aria-live="polite"></div></div>'
      + '<div class="gl-who"><label class="gl-check gl-named"><input type="checkbox" data-nocode aria-controls="glLabel"> کڕیاری بێ کۆد (کۆمپانیا یان ناوی دیکە)</label>'
      + '<div class="form-field"><label for="glGc">کۆدی کڕیار (GC)</label><input id="glGc" class="field gl-big" dir="ltr" inputmode="text" autocomplete="off" placeholder="GC-1234" maxlength="34"></div>'
      + '<div class="gl-customer" data-customer aria-live="polite"><span class="muted">کۆد بنووسە، ناوی کڕیار دەردەکەوێت.</span></div>'
      + '<div class="form-field" data-label-wrap hidden><label for="glLabel">ناوی کڕیار</label><input id="glLabel" class="field" dir="auto" autocomplete="off" maxlength="120"></div></div>'
      + '<div class="form-grid gl-grid4">'
      + '<div class="form-field"><label for="glType">جۆری کاڵا</label><input id="glType" class="field" list="glTypes" dir="ltr" maxlength="40" required aria-busy="true"><datalist id="glTypes"></datalist></div>'
      + '<div class="form-field"><label for="glDate">بەرواری وەرگرتن</label><input id="glDate" class="field" type="date" value="' + today() + '"></div>'
      + '<div class="form-field"><label for="glBoxes">بۆکس (کارتۆن)</label><input id="glBoxes" aria-describedby="glQuantity" class="field gl-big" type="number" inputmode="numeric" min="0" max="9999" value="1"></div>'
      + '<div class="form-field"><label for="glPieces">پارچە</label><input id="glPieces" aria-describedby="glQuantity" class="field gl-big" type="number" inputmode="numeric" min="0" max="99999" value="0"></div>'
      + (byCbm ? '<div class="form-field"><label for="glCbm">قەبارە (CBM)</label><input id="glCbm" class="field" inputmode="decimal" dir="ltr" placeholder="0.000"></div>' : '')
      + '<div class="form-field"><label for="glDkg">کێش لە ' + esc(place) + ' (ئارەزوومەندانە)</label><input id="glDkg" class="field" inputmode="decimal" dir="ltr" placeholder="kg" aria-describedby="glDkgError">'
      + '<span id="glDkgError" class="gl-kg-error" role="alert"></span></div>'
      + '</div>'
      + '<small id="glQuantity" class="gcp-note" translate="no" role="status" hidden></small>'
      + (stickersReady() ? '<label class="gl-check gl-sticker-opt"><input type="checkbox" data-stickers checked> <span>🏷️ ستیکەر بۆ هەر کارتۆن <b data-sticker-count dir="ltr">1</b><small>بۆ کاڵای بێ لیبڵ (لاپتۆپ، کارتۆنی دەستنووس…): هەر کارتۆنێک ستیکەرێکی GC ـی خۆی بە بارکۆد، شوێن و کاتەوە.</small></span></label>' : '')
      + photoPicker('glPhotoIn')
      + '<button type="button" class="btn gcp-split" data-jump-count hidden></button>'
      + (R.origin === 'dubai' ? '<section data-dubai-receipt class="gl-dubai-check" tabindex="-1" hidden></section>' : '')
      + '<div data-photo-progress hidden><progress aria-label="ناردنی وێنەکان"></progress><span role="status"></span></div>'
      + '<div class="modal-foot"><button class="btn primary gl-submit" type="submit">تۆمارکردن</button><button class="btn" type="button" data-close>داخستن</button></div>'
      + '</form><div data-result hidden></div>', { wide: true });
    const form = m.querySelector('[data-form]'), result = m.querySelector('[data-result]');
    // Let staff enter a GC or start the reader while the list loads.
    // A late default must never replace a type the operator chose or cleared.
    const typeIn = m.querySelector('#glType'), originInput = m.querySelector('#glDkg');
    const readWeight = bindOriginKg(originInput);
    let typeEdited = false;
    typeIn.addEventListener('input', () => { typeEdited = true; });
    const typesReady = types.then(names => {
      if (!form.isConnected) return;
      m.querySelector('#glTypes').innerHTML = names.map(t => '<option value="' + esc(t) + '">').join('');
      if (!typeEdited && !typeIn.value) typeIn.value = names[0] || (R.mode === 'land' ? 'SHEIN' : 'GENERAL');
      typeIn.removeAttribute('aria-busy');
    });
    const photos = bindPhotos(m, 'glPhotoIn');
    const intakeActor = window.gcStaffIdentity?.id;
    const sendPhotos = originPhotoSender(form, intakeActor);
    let savingReceipt = false;
    const gc = m.querySelector('#glGc'), who = m.querySelector('[data-customer]');
    const track = m.querySelector('#glTrack'), trackNote = m.querySelector('[data-track-note]');
    let customer = null, lookupSeq = 0, readMethod = 'manual', carrier = '', trackSeq = 0, duplicate = null, prealert = null;
    let scannedLabel = null, checkedTracking = '';
    const labelOwners = new WeakMap();
    // Stickers are for goods without a courier label: on by default, off once a parcel number is
    // scanned or typed, unless staff chose themselves.
    const stickerBox = m.querySelector('[data-stickers]'), stickerCount = m.querySelector('[data-sticker-count]');
    const boxesField = m.querySelector('#glBoxes'), piecesField = m.querySelector('#glPieces');
    const nameField = m.querySelector('#glLabel');
    const jumpCount = m.querySelector('[data-jump-count]');
    let savedCounts = null, editedQuantity = false, stickersTouched = false, photoCodes = null, shownReceipt = '';
    const receiptCheck = form.querySelector('[data-dubai-receipt]');
    function reviewReceipt() {
      if (!receiptCheck || !form.isConnected || form.hidden || form.hasAttribute('aria-busy')) return;
      const code = cleanTracking(track.value);
      const recipient = selectedOwner();
      const count = photoCodes ?? (code ? 1 : 0);
      const pictures = photos.files.filter(f => !labelOwners.has(f) || labelOwners.get(f) === recipient).length;
      receiptCheck.hidden = !code && !pictures;
      // A delayed name lookup must not replace a button under a pointer.
      const caption = uiText(receiptCheck.hidden ? 'تۆمارکردن' : 'پشتڕاستکردنەوە و تۆمارکردن');
      if (save.textContent !== caption) save.textContent = caption;
      if (receiptCheck.hidden) {
        if (shownReceipt) { receiptCheck.replaceChildren(); shownReceipt=''; }
        return;
      }
      const match = !nocode.checked && customer && customer.gc_code === intakeCode(gc.value);
      const label = nocode.checked ? nameField.value.trim() : match ? customer.name : '';
      const name = '<bdi translate="no">' + esc(label) + '</bdi>';
      const html = '<strong>پشکنینی کۆتایی</strong><div>' +
        (nocode.checked ? '' : ltr(recipient)+' ') + name + ' · بار ' + ltr(load.load_code) + '</div>' +
        (count===1 && code ? '<div>'+ltr(code)+'</div>' : '') +
        '<div>'+U(count)+' <span>تراکی جیاواز</span> · '+U(pictures)+' <span>وێنە</span></div>' +
        '<div>' + U(boxesField.value || 0) + ' <span>بۆکس (کارتۆن)</span> · '+U(piecesField.value || 0)+' <span>پارچە</span></div>' +
        (match && customer.has_account ? '<small>دوای تۆمارکردن کڕیار لە پۆرتاڵ ئاگادار دەکرێتەوە.</small>' :
          nocode.checked || match ? '<small>هەژماری پۆرتاڵی نییە</small>' : '');
      if (shownReceipt !== html) { receiptCheck.innerHTML = html; shownReceipt = html; }
    }
    function syncDefault() {
      if (R.origin !== 'dubai' || savedCounts || editedQuantity) return;
      const tracked = Boolean(cleanTracking(track.value));
      boxesField.value = tracked ? '0' : '1';
      piecesField.value = tracked ? '1' : '0';
    }
    jumpCount.addEventListener('click', () => {
      boxesField.scrollIntoView({ block: 'center' });
      boxesField.focus({ preventScroll: true });
      boxesField.select();
    });
    const syncStickers = () => {
      syncDefault();
      if (!stickerBox || savedCounts) return;
      if (!stickersTouched) stickerBox.checked = !cleanTracking(track.value);
      const b = Number(m.querySelector('#glBoxes').value) || 0;
      stickerCount.textContent = String(b > 0 ? b : 1);
    };
    stickerBox?.addEventListener('change', () => { stickersTouched = true; });
    boxesField.addEventListener('input', () => { if (!savedCounts) editedQuantity = true; syncStickers(); });
    // note: what the label scan adds about how sure it is of the customer.
    const showCustomer = (c, note = '') => {
      customer = c || null;
      reviewReceipt();
      who.innerHTML = customer
        ? '<b translate="no" dir="auto">' + esc(customer.name || '') + '</b> ' + ltr(customer.gc_code) + (customer.whatsapp_group_name ? '<span class="muted"> · گروپ: ' + esc(customer.whatsapp_group_name) + '</span>' : '')
          + (customer.has_account ? ' <span class="pill mint">ئاگادارکردنەوە دەچێت بۆ پۆرتاڵ</span>' : ' <span class="pill warn">هەژماری پۆرتاڵی نییە</span>') + note
        : '<span class="pill red">ئەم کۆدە نەدۆزرایەوە</span>' + note;
      if (prealert) renderTrackNote();
      return customer;
    };
    const lookup = async (note = '') => {
      clearTimeout(timer);
      const code = intakeCode(gc.value), seq = ++lookupSeq;
      customer = null;
      if (!code) { who.innerHTML = '<span class="muted">کۆد بنووسە، ناوی کڕیار دەردەکەوێت.</span>'; if (prealert) renderTrackNote(); return null; }
      who.innerHTML = '<span class="muted">گەڕان…</span>';
      try {
        const r = await api('?view=customer&code=' + encodeURIComponent(code) + '&intake=1');
        if (seq !== lookupSeq || !m.isConnected || gc.disabled || code !== intakeCode(gc.value)) return null;
        return showCustomer(r.customer, note);
      } catch (err) { if (seq === lookupSeq) who.innerHTML = '<span class="pill red">' + esc(kuError(err.message)) + '</span>'; return null; }
    };
    let timer;
    gc.addEventListener('input', () => {
      clearTimeout(timer);
      ++lookupSeq; customer = null;
      const code = intakeCode(gc.value);
      if (!code) { void lookup(); return; }
      who.innerHTML = '<span class="muted">گەڕان…</span>';
      if (prealert) renderTrackNote();
      timer = setTimeout(lookup, /^GC-\d{3,}$/.test(code) ? 165 : 450);
    });
    const nocode = m.querySelector('[data-nocode]'), labelWrap = m.querySelector('[data-label-wrap]');
    gc.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      const code = intakeCode(gc.value);
      if (code && intakeCode(customer?.gc_code) === code) { track.focus(); return; }
      lookup().then(c => { if (c && document.activeElement === gc) track.focus(); });
    });
    nocode.addEventListener('change', () => {
      clearTimeout(timer); ++lookupSeq; customer = null;
      labelWrap.hidden = !nocode.checked;
      nameField.required = nocode.checked;
      gc.closest('.form-field').hidden = gc.disabled = who.hidden = nocode.checked;
      if (!nocode.checked) void lookup();
      if (prealert) renderTrackNote();
      (nocode.checked ? m.querySelector('#glLabel') : gc).focus();
    });
    // What the number says: already received, new, or registered in advance for someone.
    const selectedOwner = () => nocode.checked ? m.querySelector('#glLabel').value.trim()
      : window.gcLabelReader?.customerCode(gc.value) || gc.value.trim();
    const renderTrackNote = () => {
      if (!cleanTracking(track.value)) { trackNote.innerHTML = ''; return; }
      if (duplicate) { trackNote.innerHTML = '<div class="gl-dup" role="alert">' + parcelHtml(duplicate) + '</div>'; return; }
      const chosen = nocode.checked ? { id: 'typed-name', gc_code: '' } : customer;
      trackNote.innerHTML = '<span class="pill mint">✓ پارسێلی نوێیە</span>' + (prealert ? prealertHtml(prealert, chosen, R.origin) : '');
    };

    // A parcel can be received once: check the number as soon as it is scanned or typed.
    const findParcel = (tracking, actorId) => api('?view=parcel&tracking=' + encodeURIComponent(tracking), { actorId });
    const checkTracking = async (pending = null) => {
      const staff = window.gcStaffIdentity?.id;
      const seq = ++trackSeq;
      const emptyAt = !gc.value.trim() && !nocode.checked ? lookupSeq : null;
      checkedTracking = '';
      const lr = window.gcLabelReader;
      const raw = track.value;
      const data = lr?.payload?.(raw);
      if (data?.multiple || lr?.internalCode?.(data?.code || lr.cleanTracking(raw))) {
        duplicate = null; prealert = null;
        track.classList.add('gl-bad');
        const why = data?.multiple ? kuError('label_multiple_parcels') : 'تراک نەمبەری سەر پارسێلەکە سکان بکە.';
        trackNote.innerHTML = '<span class="pill red">' + esc(why) + '</span>';
        return;
      }
      // A hand-held reader can type a whole shipping QR into the field.
      // Compare any embedded customer before extracting the number.
      if (data?.code && !data.sticker && (data.gc || data.gcCodes?.length)) {
        const picked = selectedOwner();
        const selected = picked || (!nocode.checked ? data.gc : '');
        const answer = selected ? await lr.confirmCustomer({ selected, info: data, tracking: data.code,
          anchor: m, unknown: !lr.carrierOf(data.code) && !data.sscc, retry: false }) : 'accept';
        if (!m.isConnected || staff !== window.gcStaffIdentity?.id || seq !== trackSeq || track.value !== raw || picked !== selectedOwner()) return;
        if (answer !== 'accept') {
          track.value = ''; trackNote.innerHTML = ''; syncStickers();
          track.focus();
          return;
        }
        scannedLabel = { tracking: data.code, info: data, approved: selected };
        if (!picked && selected) { gc.value = selected; clearTimeout(timer); void lookup(); }
        readMethod = 'barcode';
        carrier = lr.carrierOf(data.code);
        track.value = data.code;
      } else if (data?.code && !data.sticker && data.code !== cleanTracking(raw)) {
        track.value = data.code;
      } else if (data?.gc && !data.code) {
        trackNote.innerHTML = '<span class="pill red">بارکۆد و کۆدی GC پێکەوە پیشان بدە.</span>';
        return;
      }
      const t = cleanTracking(track.value);
      if (t && track.value !== t) track.value = t;
      duplicate = null; prealert = null;
      track.classList.remove('gl-bad');
      if (!t) { trackNote.innerHTML = ''; return; }
      if (!/^[A-Z0-9][A-Z0-9._/-]{3,59}$/.test(t)) { trackNote.innerHTML = '<span class="pill red">ژمارەی تراکینگ دروست نییە</span>'; return; }
      trackNote.innerHTML = '<span class="muted">پشکنین…</span>';
      try {
        // A pending read belongs to this photo only. Keyboard input,
        // edits and manual reviews always use a fresh lookup.
        const result = pending?.tracking === t ? await pending.request : null;
        if (result?.error) throw result.error;
        const r = result ? result.data : await findParcel(t, staff);
        if (seq !== trackSeq || staff !== window.gcStaffIdentity?.id || t !== cleanTracking(track.value) || !m.isConnected) return;
        if (r?.ok !== true || !('parcel' in r || 'prealert' in r)) throw new Error('سکان سەرنەکەوت');
        checkedTracking = t;
        duplicate = r.parcel || null;
        if (duplicate) window.gcScanFeedback?.beep(false, 'duplicate');
        prealert = duplicate ? null : (r.prealert || null);
        track.classList.toggle('gl-bad', Boolean(duplicate));
        // Registered in advance: its owner goes into an empty GC field (and the cartons they announced).
        if (prealert && emptyAt === lookupSeq && !gc.value.trim() && !nocode.checked && prealert.customer?.gc_code) {
          gc.value = prealert.customer.gc_code;
          ++lookupSeq; clearTimeout(timer);
          showCustomer(prealert.customer, ' <span class="pill mint">✓ لە تراکینگی پێشوەختەوە</span>');
          const boxes = m.querySelector('#glBoxes');
          if (R.origin !== 'dubai' && prealert.expected_boxes && !savedCounts && !editedQuantity && boxes.value === '1') { boxes.value = String(prealert.expected_boxes); syncStickers(); }
        }
        renderTrackNote();
      } catch (err) { if (m.isConnected && staff === window.gcStaffIdentity?.id && seq === trackSeq) trackNote.innerHTML = '<span class="pill red">' + esc(kuError(err.message)) + '</span>'; }
    };
    let trackTimer, keyLookup, edits = 0;
    // A scanner's terminator can arrive after the debounce. Only join
    // an outstanding keyboard lookup for the same untouched form and
    // staff member. Never reuse a reply or a photo's pending verification.
    const checkTyped = () => {
      if (!m.isConnected || form.hidden) return Promise.resolve();
      const staff = window.gcStaffIdentity?.id;
      if (staff && keyLookup?.staff === staff && keyLookup.seq === trackSeq &&
          keyLookup.edits === edits && keyLookup.owner === selectedOwner() &&
          keyLookup.value === track.value) return keyLookup.promise;
      const promise = checkTracking();
      const request = {staff, seq:trackSeq, edits, owner:selectedOwner(), value:track.value, promise};
      keyLookup = request;
      const clear = () => { if (keyLookup === request) keyLookup = null; };
      promise.then(clear,clear);
      return promise;
    };
    track.addEventListener('input', () => {
      ++trackSeq; checkedTracking = ''; duplicate = null; prealert = null; readMethod = 'manual'; carrier = '';
      syncStickers();
      clearTimeout(trackTimer);
      trackNote.innerHTML = '';
      track.classList.remove('gl-bad');
      const code = cleanTracking(track.value);
      if (code) trackTimer = setTimeout(checkTyped, window.gcLabelReader?.carrierOf?.(code) ? 160 : 500);
    });
    piecesField.addEventListener('input', () => { if (!savedCounts) editedQuantity = true; });
    const linked = window.gcCargoPhotos?.linkCounts?.(boxesField, piecesField, m.querySelector('#glQuantity'), (total, ok) => {
      jumpCount.hidden = !total;
      jumpCount.textContent = ok ? uiText('بۆکس (کارتۆن)') + ' ' + boxesField.value + ' · ' + uiText('پارچە') + ' ' +
        piecesField.value + ' · ' + uiText('دەستکاری') : uiText('ژمارەی بۆکس و پارچە بپشکنە.');
    });
    const photoIntake = window.gcCargoPhotos?.intake({
      // A typed name is never a GC match, even if it resembles a code.
      root: form, photos, owner: () => nocode.checked ? 'NO-CODE' : selectedOwner(), main: track,
      suggest: code => {
        if (nocode.checked || gc.value.trim()) return;
        gc.value = code;
        gc.dispatchEvent(new Event('input', { bubbles: true }));
      },
      setMain: (code, row) => {
        track.value = code;
        track.dispatchEvent(new Event('input', { bubbles: true }));
        if (row.manual || !code) return;
        readMethod = row.evidence || 'barcode';
        carrier = row.carrier || '';
      },
      onCount: count => {
        if (receiptCheck) { photoCodes=count; queueMicrotask(reviewReceipt); }
        if (count !== null) {
          if (!savedCounts) savedCounts = [boxesField.value, piecesField.value, stickerBox?.checked];
          linked.set(count);
          if (stickerBox) { stickerBox.checked = false; stickerBox.disabled = true; stickerBox.closest('label').hidden = true; }
        } else if (savedCounts) {
          boxesField.value = savedCounts[0]; piecesField.value = savedCounts[1];
          linked.set(null);
          if (stickerBox) { stickerBox.checked = savedCounts[2]; stickerBox.disabled = false; stickerBox.closest('label').hidden = false; }
          savedCounts = null;
          syncStickers();
        }
        if (stickerCount) stickerCount.textContent = String(Number(boxesField.value) || 1);
      },
    });
    gc.addEventListener('input', () => photoIntake?.refresh());
    nocode.addEventListener('change', () => photoIntake?.refresh());
    nameField.addEventListener('input', () => photoIntake?.refresh());
    // Hand-held barcode scanners type the number and press Enter: check it and go on to the GC code.
    track.addEventListener('keydown', (e) => {
      if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
      // A keyboard-wedge scanner emits Latin courier prefixes even when
      // the phone's selected keyboard presents Arabic or Kurdish keys.
      if (/^[\u0600-\u06ff]+$/.test(e.key)) {
        const ch = ops()?.scannerCharacter?.(e);
        if (ch) {
          e.preventDefault();
          track.setRangeText(ch, track.selectionStart ?? track.value.length, track.selectionEnd ?? track.value.length, 'end');
          track.dispatchEvent(new Event('input', { bubbles:true }));
        }
        return;
      }
      if (e.key !== 'Enter' && e.code !== 'NumpadEnter') return;
      e.preventDefault(); window.gcScanFeedback?.primeAudio(); readMethod = 'barcode'; clearTimeout(trackTimer);
      checkTyped().then(() => {
        if (m.isConnected && checkedTracking && document.activeElement === track) (nocode.checked ? m.querySelector('#glLabel') : gc).focus();
      });
    });

    // Many parcels of one customer: the camera stays open and every parcel goes onto the same line.
    m.querySelector('[data-bulk-scan]')?.addEventListener('click', () => {
      const typed = intakeCode(gc.value) || gc.value.trim(), key = v => intakeCode(v);
      // Only the customer found for the code now in the field: one typed a moment ago is still being looked up.
      const known = customer && typed && key(customer.gc_code) === key(typed) ? customer : null;
      ops().bulkReceive(load, {
        gc: nocode.checked ? '' : typed, customer: known, nocode: nocode.checked, label: nameField.value.trim(),
        type: m.querySelector('#glType').value.trim(), date: m.querySelector('#glDate').value,
      }).catch((err) => toast(kuError(err?.message), 'bad'));
    });

    const save = form.querySelector('.gl-submit');
    form.addEventListener('input', () => { edits++; reviewReceipt(); });
    form.addEventListener('change', reviewReceipt);
    m.querySelector('[data-scan]')?.addEventListener('click', async (e) => {
      if (save.disabled || form.hidden) return;
      if (photoIntake?.enabled()) { toast('بۆ زیادکردنی پارچەی دیکە «وێنە گرتن» دابگرە.'); return; }
      window.gcScanFeedback?.primeAudio();
      if (nocode.checked && !nameField.value.trim()) { nameField.focus(); nameField.reportValidity(); return; }
      const btn = e.currentTarget, revision = edits;
      const previous = track.value.trim(), hadPhotos = photos.files.length > 0;
      const actorId = window.gcStaffIdentity?.id;
      const current = () => form.isConnected && !form.hidden && revision === edits && actorId === window.gcStaffIdentity?.id;
      let submitting = false, pending = null;
      btn.disabled = save.disabled = true;
      try {
        const out = await window.gcLabelReader.scan({
          verify: async (code, tracking) => {
            if (!current()) return null;
            const chosen = selectedOwner();
            if (tracking && !pending && !nocode.checked && (!chosen || chosen === code) &&
                (!previous || cleanTracking(previous) === tracking)) {
              // Read-only until the GC, parcel, pre-alert and form pass
              // the usual checks. No lookup survives a different scan.
              const request = findParcel(tracking, actorId).then(data => ({ data }), error => ({ error }));
              pending = { tracking, code, request, at: Date.now() };
            }
            try { return (await api('?view=customer&code=' + encodeURIComponent(code) + '&intake=1', { actorId })).customer || null; }
            catch { return null; }
          },
        });
        if (!out || !current()) return;
        const lr = window.gcLabelReader;
        const picked = selectedOwner();
        const selected = picked || (!nocode.checked ? out.gc : '');
        const info = { gc: out.gc, gcCodes: out.gcCodes, gcCertain: out.gcCertain, gcMethod: out.gcMethod };
        const unknown = Boolean(out.tracking && (lr.retailFormat(out.format) || lr.isShopOrder(out.tracking)
          || (!lr.carrierOf(out.tracking) && !out.sscc && !out.numericWaybill && !out.sticker)));
        if (selected && await lr.confirmCustomer({ selected, info, anchor: m, tracking: out.tracking, unknown, retry: false, onWarn: () => window.gcScanFeedback?.beep(false, 'conflict') }) !== 'accept') return;
        if (!current() || picked !== selectedOwner()) return;
        scannedLabel = { tracking: out.tracking, info, approved: selected };
        // Label photos reach the customer. Never attach one with another
        // customer's code, even when staff intentionally accept the tracking.
        const reason = lr.customerCheck(nocode.checked ? '' : selected, info).reason;
        const conflict = ['other', 'multiple'].includes(reason);
        // Compression is local. Overlap it with server validation, then
        // attach only to this unchanged form and the approved recipient.
        const photo = out.photo && !conflict ? shrink(out.photo) : null;
        let checking = null, resolving = null;
        if (out.tracking) {
          clearTimeout(trackTimer);
          track.value = out.tracking;
          readMethod = out.trackingMethod || 'barcode';
          carrier = out.carrier || '';
          syncStickers();
          const reuse = pending && !reason && !unknown && out.gcCertain && out.gcVerified &&
            pending.code === selected && pending.tracking === out.tracking && Date.now() - pending.at < 5000;
          checking = checkTracking(reuse ? pending : null);
        }
        if (out.gc && (!picked || (!reason && out.gcVerified)) && !nocode.checked) {
          gc.value = out.gc;
          // How sure the scan is: the name on the label matches, or the code was written loosely
          // (HaiderGC370, GC-0370, CG-370…) and staff should glance at the name.
          const note = (out.nameMatch ? ' <span class="pill mint">✓ ناوی سەر لیبڵ دەگونجێت</span>' : '')
            + (out.gcMethod === 'ocr-loose' ? '<div class="gl-loose" role="status">⚠️ کڕیار کۆدەکەی تێکەڵ نووسیبوو؛ سیستەم ' + ltr(out.gc) + ' ـی دۆزییەوە. ناوەکە بپشکنە.</div>' : '');
          // The scan already asked the server who owns the code: no second lookup.
          if (out.gcVerified && out.customer) { ++lookupSeq; clearTimeout(timer); showCustomer(out.customer, note); }
          else resolving = lookup(note);
        }
        // No GC code on the label: a number registered in advance still names the customer.
        const [file] = await Promise.all([photo, checking, resolving, typeIn.value.trim() ? null : typesReady]);
        if (!current()) return;
        if (file && (!selected || selectedOwner() === selected)) {
          if (photos.add(file) && selected) labelOwners.set(file, selected);
        }
        const boxes = Number(m.querySelector('#glBoxes').value), pieces = Number(m.querySelector('#glPieces').value);
        const confirmedCustomer = !nocode.checked && selected && selectedOwner() === selected
          && !reason && out.gcCertain === true && out.gcVerified
          && customer && customer.is_active !== false && lr.customerCode(customer.gc_code) === selected;
        const confirmedParcel = !unknown && !out.sticker && out.trackingMethod === 'barcode'
          && checkedTracking && checkedTracking === out.tracking && checkedTracking === cleanTracking(track.value)
          && (!previous || cleanTracking(previous) === checkedTracking) && !duplicate;
        const consistentAlert = !prealert || (prealert.customer?.gc_code === selected
          && (!prealert.origin || prealert.origin === R.origin)
          && (!prealert.expected_boxes || Number(prealert.expected_boxes) === boxes));
        const complete = Number.isInteger(boxes) && Number.isInteger(pieces) && boxes + pieces > 0
          && m.querySelector('#glType').value.trim()
          && m.querySelector('#glDate').value && form.checkValidity();
        const firstPhoto = !hadPhotos && file && photos.files.length === 1 && photos.files[0] === file;
        if (firstPhoto && confirmedParcel && consistentAlert && !editedQuantity && !stickersTouched && !prealert?.expected_boxes &&
            (R.origin === 'dubai' || (confirmedCustomer && boxes === 1 && pieces === 0))) {
          photoIntake?.adopt(file, out);
        }
        if (confirmedCustomer && confirmedParcel && consistentAlert && complete && firstPhoto
            && labelOwners.get(file) === selected) {
          // Dubai automatically fills a verified label, but only the operator
          // commits this single receipt. All normal ownership checks still run.
          if (receiptCheck) {
            reviewReceipt();
            receiptCheck.focus({preventScroll:true});
            receiptCheck.scrollIntoView({block:'center'});
            return;
          }
          submitting = true;
          save.disabled = false;
          save.click();
          return;
        }
        if (conflict) toast('وێنەی لیبڵی کڕیارێکی تر هاوپێچ نەکرا.', 'bad');
        const missing = [!out.tracking && 'بارکۆد', !nocode.checked && !out.gc && !gc.value.trim() && 'کۆدی GC'].filter(Boolean);
        if (!out.tracking && !conflict) window.gcScanFeedback?.beep(false);
        if (!conflict) toast(missing.length ? missing.join(' و ') + ' نەخوێندرایەوە؛ بە دەست بینووسە.' : 'لیبڵ خوێندرایەوە ✓', missing.length ? 'bad' : '');
        (missing.length ? (!out.tracking ? track : gc) : m.querySelector('#glBoxes')).focus();
      } catch (err) { window.gcScanFeedback?.beep(false); toast(kuError(err?.message || 'سکان سەرنەکەوت'), 'bad'); }
      finally {
        btn.disabled = false;
        if (!submitting) save.disabled = false;
      }
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = form.querySelector('.gl-submit');
      if (btn.disabled || savingReceipt || form.hidden || !form.isConnected) return;
      savingReceipt = true;
      try { await saveReceipt(btn); } finally { savingReceipt = false; }
    });
    async function saveReceipt(btn) {
      if (photos.files.length && !photoIntake) { toast('بەشی وێنەکان بار نەبوو. پەڕەکە نوێ بکەرەوە.', 'bad'); return; }
      const pickedCodes = photoIntake ? photoIntake.snapshot() : [];
      if (!pickedCodes) return;
      const originalOwner = selectedOwner(), named = nocode.checked;
      if (named && !nameField.value.trim()) {
        toast('ناوی کڕیار یان کۆمپانیا بنووسە.', 'bad'); nameField.focus(); return;
      }
      if (!nocode.checked && !intakeCode(gc.value)) { gc.focus(); void lookup(); return; }
      if (!typeIn.value.trim()) { typeIn.focus(); typeIn.reportValidity(); return; }
      // Enter can be followed by a submit before the debounce or lookup
      // finishes. Never book a received parcel ahead of its ownership check.
      if (cleanTracking(track.value) !== checkedTracking) {
        clearTimeout(trackTimer);
        btn.disabled = true;
        try { await checkTracking(); } finally { btn.disabled = false; }
        if (!m.isConnected || !checkedTracking || checkedTracking !== cleanTracking(track.value)) return;
      }
      if (duplicate) { window.gcScanFeedback?.beep(false, 'duplicate'); toast('ئەم پارسێلە پێشتر وەرگیراوە.', 'bad'); track.focus(); return; }
      // A very fast tap can beat the delayed GC lookup. Show that customer
      // first instead of turning a successful lookup into automatic consent.
      if (receiptCheck && !receiptCheck.hidden && !named && !customer) {
        btn.disabled=true;
        try { await lookup(); } finally { btn.disabled=false; }
        if (m.isConnected && originalOwner===selectedOwner()) {
          if (customer) { reviewReceipt(); receiptCheck.focus(); }
          else gc.focus();
        }
        return;
      }
      if (scannedLabel && scannedLabel.tracking === cleanTracking(track.value) && selectedOwner() && selectedOwner() !== scannedLabel.approved) {
        const selected = selectedOwner();
        const decision = await window.gcLabelReader.confirmCustomer({ selected, info: scannedLabel.info,
          tracking: scannedLabel.tracking, anchor: m, retry: false, onWarn: () => window.gcScanFeedback?.beep(false, 'conflict') });
        if (decision !== 'accept' || !m.isConnected || selectedOwner() !== selected) return;
        scannedLabel.approved = selected;
      }
      if (prealert && selectedOwner() && (named || selectedOwner() !== prealert.customer?.gc_code)) {
        if (pickedCodes.length || (named && photos.files.length)) { toast(kuError('Photo tracking belongs'), 'bad'); return; }
        const selected = selectedOwner(), registered = prealert.customer || {};
        if (window.gcLabelReader?.confirmCustomer) {
          const decision = await window.gcLabelReader.confirmCustomer({ selected: named ? '' : selected, name: named ? selected : '', named, tracking: checkedTracking,
            info: { gc: registered.gc_code }, prealert: registered, anchor: m, retry: false, onWarn: () => window.gcScanFeedback?.beep(false, 'conflict') });
          if (decision !== 'accept' || !m.isConnected || selectedOwner() !== selected || checkedTracking !== cleanTracking(track.value)) return;
        } else if (!window.confirm(uiText('ئەم تراکینگە پێشوەختە بۆ ' + (registered.gc_code || '') + ' تۆمارکراوە. بۆ ' + selected + ' تۆماری بکەم؟'))) return;
      }
      // The first parcel lookup may have yielded to an edit, removal or GC change.
      const confirmed = photoIntake ? photoIntake.snapshot() : [];
      if (!confirmed || confirmed.join(',') !== pickedCodes.join(',')) return;
      if (named && prealert && photos.files.length) { toast(kuError('Photo tracking belongs'), 'bad'); return; }
      if (named !== nocode.checked || originalOwner !== selectedOwner() ||
          (confirmed.length && (!selectedOwner() || confirmed[0] !== checkedTracking))) {
        toast(kuError('Check photo customer'), 'bad'); return;
      }
      const fd = new FormData();
      fd.append('action', 'receive');
      if (confirmed.length) {
        if (!linked?.valid() || Number(boxesField.value) + Number(piecesField.value) !== new Set(confirmed).size) {
          toast('ژمارەی بۆکس و پارچە بپشکنە.', 'bad'); boxesField.focus(); return;
        }
        fd.set('photo_pieces', '1');
        if (named) fd.set('photo_named', '1');
        if (Number(boxesField.value) > 0) fd.set('photo_split', '1');
        if (confirmed.length > 1) fd.set('photo_tracking', JSON.stringify(confirmed));
      }
      fd.append('load_id', load.id);
      if (nocode.checked) fd.append('customer_label', m.querySelector('#glLabel').value.trim());
      else {
        const code = intakeCode(gc.value);
        fd.append('gc_code', code);
        if (receiptCheck && customer) {
          if (customer.is_active===false || intakeCode(customer.gc_code)!==code) {
            toast(kuError('Scan customer changed'),'bad'); return;
          }
          if (customer.id) fd.set('expected_customer_id',customer.id);
        }
      }
      fd.append('item_type', m.querySelector('#glType').value.trim());
      fd.append('boxes', m.querySelector('#glBoxes').value || '0');
      fd.append('pieces', m.querySelector('#glPieces').value || '0');
      fd.append('received_on', m.querySelector('#glDate').value);
      const t = cleanTracking(track.value);
      if (t) window.gcScanFeedback?.primeAudio();
      if (t) { fd.append('tracking_number', t); fd.append('read_method', readMethod); if (carrier) fd.append('carrier', carrier); }
      if (t) {
        const info = scannedLabel?.tracking === t ? scannedLabel.info : null;
        if (info && window.gcLabelReader?.customerCheck) {
          const check = window.gcLabelReader.customerCheck(nocode.checked ? '' : selectedOwner(), info);
          fd.set('label_gc',check.codes.join(','));
          fd.set('scan_reason',check.reason || 'match');
          fd.set('scan_decision','accepted');
          fd.set('scan_source',readMethod === 'ocr' ? 'ocr' : 'barcode');
        }
        if (prealert && selectedOwner() && selectedOwner() !== prealert.customer?.gc_code) {
          fd.set('prealert_ok','1');
          fd.set('prealert_gc',prealert.customer?.gc_code || '');
        }
      }
      if (stickerBox?.checked) fd.append('stickers', '1');
      if (originInput.value.trim()) {
        const dkg = readWeight();
        if (dkg === null) return;
        fd.append('dubai_weight_kg', String(dkg));
      }
      const cbmIn = m.querySelector('#glCbm')?.value.trim(); if (cbmIn) fd.append('cbm', cbmIn);
      const sent = photos.files.filter(file => !labelOwners.has(file) || labelOwners.get(file) === selectedOwner());
      if (confirmed.length && sent.length !== confirmed.length) { toast(kuError('Photo tracking belongs'), 'bad'); return; }
      btn.disabled = true; btn.textContent = sent.length ? 'ناردنی ' + sent.length + ' وێنە…' : 'تۆمارکردن…';
      const lock = [...form.querySelectorAll('input:enabled, button:enabled:not([data-close])')];
      lock.forEach(el => { el.disabled = true; });
      form.setAttribute('aria-busy', 'true');
      try {
        await photos.ready();
        const r = await sendPhotos(fd, sent, btn);
        if (!form.isConnected) return;
        if (r?.ok !== true || !r.item?.id) throw new Error('سکان سەرنەکەوت');
        if (t) window.gcScanFeedback?.beep(true);
        photoIntake?.reset();
        photos.reset();
        showReceipt(r, sent, sent.length);
        form.hidden = true;
        refreshLoad(load.id).catch(() => {});
      } catch (err) {
        if (t) window.gcScanFeedback?.beep(false, err.body?.code === 'duplicate_parcel' ? 'duplicate' : '');
        if (err.body?.code === 'photo_conflict') photoIntake?.conflict(err.body.index, kuError(err.message));
        if (err.body?.code === 'duplicate_parcel') {
          duplicate = err.body.parcel || { load_code: '' };
          track.classList.add('gl-bad');
          trackNote.innerHTML = '<div class="gl-dup" role="alert">' + parcelHtml(duplicate) + '</div>';
          track.focus();
        }
        toast(kuError(err.message), 'bad');
      }
      finally {
        form.removeAttribute('aria-busy');
        lock.forEach(el => { el.disabled = false; });
        btn.disabled = false; btn.textContent = 'تۆمارکردن';
        reviewReceipt();
      }
    }

    function showReceipt(r, sent, savedPhotos) {
      const c = r.customer;
      const rows = sent.map((file, index) => ({ file, tracking: r.photo_tracking?.[index] || r.tracking_number || '' }));
      const message = window.gcCargoPhotos?.listText(r.whatsapp_text, rows) || r.whatsapp_text;
      result.hidden = false;
      result.innerHTML = '<div class="gl-done"><div class="gl-done-head">✅ تۆمارکرا · ' + (c ? ltr(c.gc_code) + ' ' + esc(c.name || '') : esc(r.item?.customer_label || '')) + '</div>'
        + '<div class="muted">' + esc(r.item?.item_type) + ' · کۆی ئەم کڕیارە لەم بارەدا: ' + num(r.item?.boxes, 0) + ' کارتۆن · ' + num(r.item?.pieces, 0) + ' دانە'
        + (savedPhotos ? ' · ' + savedPhotos + ' وێنە' : '')
        + (r.tracking_number ? ' · پارسێل ' + ltr(r.tracking_number) : '')
        + (r.notification?.queued ? ' · کڕیار لە پۆرتاڵ ئاگادار کرایەوە' : '') + '</div>'
        + (r.prealert ? (r.prealert.matched ? '<div class="gl-pre">📦 تراکینگی پێشوەختەی کڕیار گەیشت ✓</div>'
          : '<div class="gl-dup" role="alert">⚠️ ئەم تراکینگە بۆ ' + ltr(r.prealert.owner?.gc_code || '—') + ' ' + esc(r.prealert.owner?.name || '') + ' تۆمارکرابوو؛ لە لیستی تراکینگی پێشوەختە دەمێنێتەوە بۆ پشکنین.</div>') : '')
        + (r.photo_tracking?.length ? '<div class="gcp-tally">' + new Set(r.photo_tracking).size + ' تراک نەمبەر · ' + savedPhotos + ' وێنە</div>' : '')
        + (c && c.has_account === false ? '<small class="gcp-warn">تۆمارکرا. هێشتا هەژماری پۆرتاڵ بە کڕیارەکە نەبەستراوەتەوە.</small>' : '')
        + (r.tracking_number && !r.sticker_set ? window.gcCargoPhotos?.splitButton?.(r.item, load) || '' : '')
        + '<div class="gl-wa">' + waHtml(message) + '</div>'
        + (c?.whatsapp_group_name ? '<div class="muted">گروپی واتسەپ: <b>' + esc(c.whatsapp_group_name) + '</b></div>' : '')
        + (c?.id && r.item?.gc_code && track.value.trim() && ops()?.openPacking ? '<button type="button" class="btn gcp-shortcut" data-pack-one>خستنە ناو کارتۆن</button>' : '')
        + (r.sticker_set ? '<div class="gl-stickers" data-stickers-out></div>' : '')
        + (r.stickers_failed ? '<div class="gl-dup" role="alert">⚠️ کاڵاکە تۆمارکرا، بەڵام ستیکەرەکان دروست نەبوون. لە ڕیزی ئەم کڕیارەدا «دروستکردن و چاپکردن» دابگرە.</div>' : '')
        + '<div class="modal-foot"><button class="btn primary" data-share>ناردن بۆ واتسەپ' + (sent.length ? ' (لەگەڵ ' + sent.length + ' وێنە)' : '') + '</button>'
        + (m.querySelector('[data-scan]') ? '<button class="btn primary" data-next-scan>📷 سکان و تۆمارکردنی دواتر</button>' : '')
        + '<button class="btn" data-copy>کۆپی نووسین</button><button class="btn" data-next>+ کاڵای دیکە</button><button class="btn" data-close>داخستن</button></div></div>';
      bindQuantityEditor(result, intakeActor, r.item, load, saved => {
        // The split response describes the entire line. Only this receipt
        // knows which photos and waybills arrived in this particular intake.
        const numbers = new Set(r.photo_tracking?.length ? r.photo_tracking : [r.tracking_number].filter(Boolean));
        const whatsapp_text = [saved.whatsapp_text, numbers.size && ('ئەم وەرگرتنە · ' + numbers.size + ' پارسێل'),
          r.tracking_number && ('تراکینگ: \u2066' + r.tracking_number + '\u2069'), savedPhotos && (savedPhotos + ' وێنە')].filter(Boolean).join('\n');
        showReceipt({ ...r, item: saved.item, whatsapp_text }, sent, savedPhotos);
        refreshLoad(load.id).catch(() => {});
      });
      result.querySelector('[data-share]').addEventListener('click', async () => {
        if (rows.length) return sharePhotos({ actor: intakeActor, item: r.item, customer: c, rows, text: r.whatsapp_text, origin: routeOf(load).origin });
        if (!(await shareFiles([], message))) window.open(waLink(c?.whatsapp_phone, message), '_blank', 'noopener');
      });
      result.querySelector('[data-copy]').addEventListener('click', () => copy(message));
      result.querySelector('[data-pack-one]')?.addEventListener('click', () => ops().openPacking(r.item.id,[...new Set(r.photo_tracking || [cleanTracking(track.value)])]).catch(fail));
      const out = result.querySelector('[data-stickers-out]');
      if (out && stickersReady()) {
        window.gcCargoStickers.mount(out, r.sticker_set);
        setTimeout(() => out.querySelector('[data-sticker-print]')?.focus(), 60);
      }
      const nextItem = () => {
        result.hidden = true; result.replaceChildren(); form.hidden = false; photos.reset(); scannedLabel = null;
        ++trackSeq; clearTimeout(trackTimer); checkedTracking = '';
        ++lookupSeq; clearTimeout(timer);
        nocode.checked = nameField.required = false;
        gc.disabled = gc.closest('.form-field').hidden = who.hidden = false;
        nameField.value = ''; labelWrap.hidden = true;
        gc.value = ''; customer = null; who.innerHTML = '<span class="muted">کۆد بنووسە، ناوی کڕیار دەردەکەوێت.</span>';
        track.value = ''; trackNote.innerHTML = ''; duplicate = null; prealert = null; readMethod = 'manual'; carrier = ''; track.classList.remove('gl-bad');
        m.querySelector('#glBoxes').value = '1'; m.querySelector('#glPieces').value = '0'; m.querySelector('#glDkg').value = '';
        const c2 = m.querySelector('#glCbm'); if (c2) c2.value = '';
        editedQuantity = false; stickersTouched = false; syncStickers();
      };
      result.querySelector('[data-next]').addEventListener('click', () => { nextItem(); (m.querySelector('[data-scan]') || track).focus(); });
      // One tap for the next parcel: a clean form and the camera at once. The scan
      // is started inside this click, so the phone lets it open the camera.
      result.querySelector('[data-next-scan]')?.addEventListener('click', () => { nextItem(); m.querySelector('[data-scan]')?.click(); });
    }
  }

  // ---------- one line ----------
  // Keep errors at the field. A floating error can cover Save on a phone
  // and intercept the next tap even after the weight has been corrected.
  function bindOriginKg(input) {
    const error = input.form.querySelector('.gl-kg-error');
    input.addEventListener('input', () => {
      input.removeAttribute('aria-invalid');
      error.textContent = '';
    });
    return () => {
      const value = twoDecimals(input.value, 100000);
      if (value > 0) return value;
      error.textContent = uiText(invalidKg);
      input.setAttribute('aria-invalid', 'true');
      input.focus();
      return null;
    };
  }

  function originEditor(i, byCbm) {
    const hint = byCbm ? 'حسابی بارە دەریاییەکان بە CBM ـە.' : 'حسابی بار بە کێشی هەولێرە.';
    return '<details class="card gl-edit gl-origin" data-origin-editor><summary><span>کێشی سەرەتایی</span> '
      + '<bdi dir="ltr" data-origin-value>' + (Number(i.dubai_weight_kg) > 0 ? num(i.dubai_weight_kg) + ' kg' : '—') + '</bdi></summary>'
      + '<form novalidate><label for="glOriginKg">کۆی کێشی ئەم ڕیزە (kg)</label>'
      + '<div><input class="field" id="glOriginKg" inputmode="decimal" dir="ltr" aria-describedby="glKgHint glOriginKgError" required value="'
      + esc(i.dubai_weight_kg ?? '') + '"><button type="submit" class="btn primary">پاشەکەوتکردن</button></div>'
      + '<span id="glOriginKgError" class="gl-kg-error" role="alert"></span>'
      + '<small id="glKgHint" class="muted"><span>کێشی هەموو کارتۆنەکانی ئەم ڕیزە پێکەوە بنووسە.</span> <span>' + hint + '</span></small></form></details>';
  }

  function bindOriginEditor(m, i, load, focus, owner) {
    const editor = m.querySelector('[data-origin-editor]');
    if (!editor) return;
    const input = editor.querySelector('input'), save = editor.querySelector('button');
    let revision = i.updated_at;
    if (focus) { editor.open = true; input.focus(); }
    const readWeight = bindOriginKg(input);
    editor.querySelector('form').addEventListener('submit', async e => {
      e.preventDefault();
      if (save.disabled || !m.isConnected || !revision) return;
      const value = readWeight();
      if (value === null) return;
      if (value === Number(input.defaultValue)) { toast('هیچ گۆڕانکارییەک نییە'); return; }
      input.disabled = save.disabled = true;
      try {
        const result = await post('update_item', { id:i.id, dubai_weight_kg:value, expected_updated_at:revision }, owner);
        if (result?.ok !== true || result.item?.id !== i.id || Number(result.item.dubai_weight_kg) !== value || !result.item.updated_at)
          throw new Error('Origin weight changed');
        if (window.gcStaffIdentity?.id !== owner) return;
        revision = i.updated_at = result.item.updated_at;
        input.defaultValue = input.value = String(value);
        editor.querySelector('[data-origin-value]').textContent = num(value) + ' kg';
        editor.open = false;
        if (m.isConnected) { editor.querySelector('summary').focus(); toast('پاشەکەوت کرا'); }
        refreshLoad(load.id).catch(fail);
      } catch (err) {
        if (m.isConnected) toast(uiText(kuError(err.message)), 'bad');
      } finally { input.disabled = save.disabled = false; }
    });
  }

  // An interrupted edit may have committed. Do not send or copy an old
  // WhatsApp message, or resubmit that edit, until staff reopen the line.
  function bindQuantityEditor(container, actor, item, load, done) {
    const button = container.querySelector('[data-split-line]');
    if (!button) return;
    function uncertain() {
      button.removeAttribute('data-split-line');
      button.dataset.refreshLine = item.id;
      button.textContent = uiText('نوێکردنەوەی ژمارەکان');
      container.querySelectorAll('[data-share], [data-wa-text], [data-copy], [data-share-gallery]').forEach(b => { b.disabled = true; });
      const message = container.querySelector('.gl-wa');
      if (message) message.textContent = uiText('پێش ناردن ژمارەکان نوێ بکەرەوە.');
    }
    button.addEventListener('click', async () => {
      if (!button.isConnected || actor !== window.gcStaffIdentity?.id || button.disabled) return;
      if (!button.dataset.refreshLine) return window.gcCargoPhotos.split({ actor, item, load, uncertain,
        done: saved => { uncertain(); return done(saved); } });
      button.disabled = true;
      try { await itemModal(item.id, null, false, button); }
      catch (e) { if (button.isConnected && actor === window.gcStaffIdentity?.id) toast(kuError(e.message), 'bad'); }
      finally { button.disabled = false; }
    });
  }

  async function itemModal(id, createdSet, focusOrigin = false, previous = null, afterReview = null) {
    const owner = window.gcStaffIdentity?.id;
    const [r] = await Promise.all([
      api('?view=item&id=' + encodeURIComponent(id) + '&photo_map=1', {actorId:owner}),
      ensurePhotos(),
    ]);
    const i = r.item, can = r.can || S.can, L = r.load, c = r.customer;
    const R = routeOf(L), here = (can.origins || []).includes(R.origin), byCbm = R.unit === 'cbm', place = oName(R.origin), u = unitName(R.unit);
    const types = await typesFor(R.origin, R.mode);
    if (owner !== window.gcStaffIdentity?.id || (previous && !previous.isConnected)) return;
    const editOrigin = canWeighAtOrigin(L, i, can);
    const open = L.status !== 'closed';
    const canErbil = can.erbil && open && L.status !== 'receiving';
    // Photos for a Dubai receipt belong to the origin. Keep past evidence
    // and the independent weight entry, without a second photo intake.
    const dubaiReceipt = R.origin === 'dubai' && !i.registered_in_erbil;
    const galleries = [];
    const allLinks = [...(r.photo_map?.origin || []), ...(r.photo_map?.erbil || []), ...(r.parcels || []).map(p => ({ tracking: p.tracking_number }))];
    const waMessage = window.gcCargoPhotos?.listText(r.whatsapp_text, allLinks) || r.whatsapp_text || '';
    const gallery = (urls, label, stage) => {
      if (!urls.length) return '<div class="empty gl-small-empty">هیچ وێنەیەک نییە</div>';
      const key = galleries.push({ urls, label, stage }) - 1;
      return '<div data-gallery="' + key + '"></div>';
    };
    const { amount, dinars, rate: carrierRate, cost: lineCarrierCost, profit: lineProfit } = can.money ? loadPrices(L, byCbm)(i) : {};
    const carriers = (r.parcels || []).filter(p => !p.kind || p.kind === 'carrier');
    const split = here && carriers.length && !r.sticker_set
      ? window.gcCargoPhotos?.splitButton?.(i, L) || '' : '';
    const editRows = [];
    if ((here && L.status === 'receiving') || (can.rates && open)) {
      // A locked split must not reveal a second, unrestricted quantity editor.
      if (R.origin !== 'dubai' || !carriers.length) {
        editRows.push(['boxes', i.packed_parcels ? 'ژمارەی کارتۆن پێش بەستەبەندی' : 'کارتۆن', i.declared_boxes ?? i.boxes, 'numeric'], ['pieces', 'دانە', i.pieces, 'numeric']);
      }
      editRows.push(['item_type', 'جۆر', i.item_type, 'text']);
      if (!i.directory_customer_id) editRows.push(['customer_label', 'ناوی کڕیار', i.customer_label, 'text']);
    }
    if ((can.erbil || can.rates) && open && !canErbil) editRows.push(['weight_kg', 'کێشی هەولێر (kg)', i.weight_kg ?? '', 'decimal']);
    if (byCbm && (can.erbil || can.rates || here) && open && !canErbil) editRows.push(['cbm', 'قەبارە (CBM)', i.cbm ?? '', 'decimal']);
    if (can.rates && open) editRows.push(['rate_usd_per_kg', 'نرخی ' + (byCbm ? 'CBM' : 'کیلۆ') + ' ($)', i.rate_usd_per_kg ?? '', 'decimal']);
    if (can.deliver || can.rates) editRows.push(['delivery_driver', 'شۆفێر', i.delivery_driver ?? '', 'text']);
    editRows.push(['notes', 'تێبینی', i.notes ?? '', 'text']);
    const customer = String(i.customer_label || '').trim();
    const sameCode = i.gc_code && (!customer || customer.toUpperCase() === i.gc_code.toUpperCase());
    const m = modal(sameCode ? ltr(i.gc_code) : (i.gc_code ? ltr(i.gc_code) + ' · ' : '') + '<bdi translate="no">' + esc(customer) + '</bdi>',
      '<div class="gl-item-head"><span class="pill">' + esc(i.item_type) + '</span> <span>بار ' + ltr(L.load_code) + '</span> ' + statusPill(L.status, R.origin, L) + ' ' + routeBadge(L)
      + (c?.whatsapp_group_name ? ' <span class="muted">· گروپ: ' + esc(c.whatsapp_group_name) + '</span>' : '')
      + (c ? (c.has_account ? ' <span class="pill mint">پۆرتاڵ</span>' : ' <span class="pill warn">بێ پۆرتاڵ</span>') : '') + '</div>'
      + itemOpsBar(r, i, L, can, open)
      + (editOrigin ? originEditor(i, byCbm) : '')
      + cartonCard(r, L)
      + (canErbil && ops()?.receiptList ? '<button type="button" class="btn" data-line-receipts>لیستی وەرگرتنی ئەم ڕیزە</button>' : '')
      + split
      + packingCard(r, i, L, here)
      + stickerCard(r, i, L, can, here, open)
      + '<div class="grid-kpi gl-kpi small">'
      + '<div class="kpi"><span>کارتۆن · دانە</span><strong dir="ltr">' + num(i.boxes, 0) + ' · ' + num(i.pieces, 0) + '</strong></div>'
      + (byCbm ? '<div class="kpi"><span>قەبارە</span><strong dir="ltr">' + (i.cbm == null ? '—' : num(i.cbm, 3) + ' CBM') + '</strong></div>' : '')
      + '<div class="kpi"><span>کێشی هەولێر</span><strong dir="ltr">' + (i.weight_kg == null ? '—' : num(i.weight_kg) + ' kg') + '</strong>' + (!editOrigin && Number(i.dubai_weight_kg) > 0 ? '<small>' + esc(place) + ': ' + kg(i.dubai_weight_kg) + '</small>' : '')
      + (!canErbil && i.erbil_arrived_at ? '<small data-weight-gap>' + weightGap(i,i.weight_kg) + '</small>' : '') + '</div>'
      + (can.money ? '<div class="kpi"><span>پارە</span><strong dir="ltr">' + usd(amount) + '</strong><small>' + U(iqd(dinars)) + ' · ' + (i.rate_usd_per_kg == null ? 'بێ نرخ' : U(num(i.rate_usd_per_kg) + '$/' + u)) + '</small></div>'
        + '<div class="kpi"><span>تێچوی بار</span><strong dir="ltr">' + (lineCarrierCost == null ? '—' : usd(lineCarrierCost)) + '</strong><small>' + (carrierRate == null ? 'نرخی تێچوی بار دیاری نەکراوە' : U(num(carrierRate) + '$/' + u)) + '</small></div>'
        + '<div class="kpi"><span>قازانج</span><strong dir="ltr"' + (lineProfit != null && lineProfit < 0 ? ' class="tower-number-alert"' : '') + '>' + (lineProfit == null ? '—' : usd(lineProfit)) + '</strong><small>' + (lineProfit == null ? 'پارە/تێچوی بار پڕ نییە' : 'فرۆشتن − تێچوی بار') + '</small></div>'
        + '<div class="kpi"><span>پارەدان</span><strong class="gl-paytext ' + esc(amount == null ? '' : i.payment_status || 'unpaid') + '">'
        + (amount == null ? pendingLabel(i, L) : (PAY[i.payment_status] || PAY.unpaid)[0]) + '</strong></div>' : '')
      + '<div class="kpi"><span>گەیاندن</span><strong>' + (i.delivered_at ? day(i.delivered_at) : '—') + '</strong>' + (i.delivery_driver ? '<small>' + esc(i.delivery_driver) + '</small>' : '') + '</div></div>'
      + '<div class="two-col gl-two"><div class="card"><div class="card-head"><h3>وێنەکانی ' + esc(place) + '</h3><span class="muted">' + (i.dubai_received_dates || []).map(day).join('، ') + '</span></div>' + gallery(r.dubai_photos || [], 'وێنەی ' + esc(place), 'origin') + '</div>'
      + '<div class="card"><div class="card-head"><h3>' + (dubaiReceipt ? 'هەولێر' : 'وێنەکانی هەولێر') + '</h3><span class="muted">' + (i.erbil_arrived_at ? day(i.erbil_arrived_at) : 'هێشتا نەگەیشتووە') + '</span></div>'
      + (dubaiReceipt && can.erbil ? '<button type="button" class="btn gcp-shortcut" data-find-owner>سکانی تراک نەمبەر · خاوەنی کاڵا</button>' : '')
      + (!dubaiReceipt || r.erbil_photos?.length ? gallery(r.erbil_photos || [], 'وێنەی هەولێر', 'erbil') : '')
      + (canErbil ? (dubaiReceipt ? '<details class="gl-erbil-weight"' + (i.erbil_arrived_at ? ' open' : '') + '><summary>کێش و گەیشتنی هەولێر</summary>' : '') + '<form class="gl-erbil" data-erbil novalidate>'
        + (byCbm ? '<div class="form-field"><label for="glCbmE">قەبارەی کۆی کاڵاکانی ئەم کڕیارە (CBM)</label><input id="glCbmE" class="field gl-big" inputmode="decimal" dir="ltr" value="' + esc(i.cbm ?? '') + '" placeholder="0.000"></div>' : '')
        + '<div class="form-field"><label for="glKg">کێشی کۆی کاڵاکانی ئەم کڕیارە (kg)' + (byCbm ? ' · ئارەزوومەندانە' : '') + '</label><input id="glKg" class="field gl-big" inputmode="decimal" dir="ltr" value="' + esc(i.weight_kg ?? '') + '" placeholder="0.00"></div>'
        + '<div data-weight-gap role="status"></div>'
        + (dubaiReceipt ? '' : photoPicker('glErbilIn')) + '<button class="btn primary" type="submit">' + (i.erbil_arrived_at ? (dubaiReceipt ? 'نوێکردنەوەی کێش' : 'نوێکردنەوەی کێش و وێنە') : 'تۆمارکردنی گەیشتن') + '</button></form>'
        + (dubaiReceipt ? '</details>' : '') : '')
      + '</div></div>'
      + ((r.delivery_photos || []).length || i.delivered_at ? '<div class="card gl-proof"><div class="card-head"><h3>🚚 گەیاندن</h3><span class="muted">' + (i.delivered_at ? day(i.delivered_at) : '') + (i.delivery_receiver ? ' · وەرگر: ' + esc(i.delivery_receiver) : '') + (i.delivery_driver ? ' · ' + esc(i.delivery_driver) : '') + '</span></div>' + gallery(r.delivery_photos || [], 'وێنەی گەیاندن') + '</div>' : '')
      + '<div class="card gl-share"><div class="card-head"><h3>ناردن بۆ کڕیار</h3>' + (c?.whatsapp_phone ? '<span class="muted" dir="ltr">' + esc(c.whatsapp_phone) + '</span>' : '') + '</div>'
      + '<div class="gl-wa">' + waHtml(waMessage) + '</div><div class="actions"><button type="button" class="btn primary" data-share>واتسەپ لەگەڵ وێنە <bdi dir="ltr">(' + ((r.dubai_photos?.length || 0) + (r.erbil_photos?.length || 0)) + ')</bdi></button><button class="btn" data-wa-text>واتسەپ (تەنها نووسین)</button><button class="btn" data-copy>کۆپی</button></div></div>'
      + '<details class="card gl-edit"><summary>گۆڕینی زانیاری</summary><form data-edit class="form-grid" novalidate>'
      + editRows.map(([k, label, v, mode]) => '<div class="form-field"><label for="glE_' + k + '">' + label + '</label><input id="glE_' + k + '" class="field" name="' + k + '" value="' + esc(v) + '"' + (mode === 'text' ? '' : ' inputmode="' + mode + '" dir="ltr"') + (k === 'item_type' ? ' list="glTypes2" dir="ltr"' : '') + '></div>').join('')
      + '<datalist id="glTypes2">' + types.map((t) => '<option value="' + esc(t) + '">').join('') + '</datalist>'
      + (can.money ? '<div class="form-field"><label for="glE_pay">پارەدان</label><select id="glE_pay" class="field" name="payment_status">' + Object.entries(PAY).map(([k, [label]]) => '<option value="' + k + '"' + (i.payment_status === k ? ' selected' : '') + '>' + label + '</option>').join('') + '</select></div>' : '')
      + (can.rates && i.erbil_arrived_at ? '<label class="gl-check form-field full"><input type="checkbox" name="delivered"' + (i.delivered_at ? ' checked' : '') + '> گەیەندرا بە کڕیار (ڕاستکردنەوەی بەڕێوەبەر، بێ وێنە)</label>' : '')
      + '<div class="form-field full actions"><button class="btn primary" type="submit">پاشەکەوتکردن</button>'
      + (((here && L.status === 'receiving') || (can.rates && open)) ? '<button class="btn danger" type="button" data-delete>سڕینەوەی ئەم ڕیزە</button>' : '') + '</div></form></details>', { wide: true });

    bindQuantityEditor(m, owner, i, L, () => {
      refreshLoad(L.id).catch(() => {});
      return itemModal(id, null, false, m).catch(e => {
        if (m.isConnected && owner === window.gcStaffIdentity?.id) toast(kuError(e.message), 'bad');
      });
    });
    const showShare = stage => sharePhotos({ actor: owner, item: i, customer: c, source: r, stage });
    const needsNumbers = dubaiReceipt && here && r.photo_map?.origin?.some(p => !p.tracking && !p.booked);
    const openShare = stage => {
      if (stage === 'erbil' || !needsNumbers || !window.gcCargoPhotos?.review) return showShare(stage);
      // Existing attachments can predate parcel tracking. Read them locally
      // before WhatsApp and let staff correct the results before any change.
      window.gcCargoPhotos.review({ source: r, actor: owner, stage: 'origin', auto: true,
        skip: () => showShare(stage),
        done: () => itemModal(id, null, false, m, { stage }),
      });
    };
    galleries.forEach(({ urls, label, stage }, key) => {
      const links = r.photo_map?.[stage] || [];
      const container = m.querySelector('[data-gallery="' + key + '"]');
      const show = start => {
        const end = Math.min(start + PHOTO_PAGE, urls.length);
        container.innerHTML = '<div class="photo-grid gl-gallery">' + urls.slice(start, end).map((u, n) =>
          '<div class="gcp-saved"><a class="photo" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer"><img loading="lazy" alt="' + label + ' ' + (start + n + 1) + '" src="' + esc(u) + '"></a>'
          + (stage ? '<bdi dir="ltr" translate="no">' + esc(links[start + n]?.tracking || '—') + '</bdi>' : '') + '</div>').join('') + '</div>'
          + (urls.length > PHOTO_PAGE ? '<div class="actions"><button type="button" class="btn small-btn" data-prev' + (!start ? ' disabled' : '') + '>پێشوو</button><bdi>'
            + (start + 1) + '–' + end + ' / ' + urls.length + '</bdi><button type="button" class="btn small-btn" data-next' + (end === urls.length ? ' disabled' : '') + '>دواتر</button></div>' : '');
        if (stage && window.gcCargoPhotos) {
          const edit = stage === 'origin' ? here : can.erbil;
          const missing = links.filter(p => !p.tracking).length;
          container.insertAdjacentHTML('beforeend', '<div class="gcp-tally" data-photo-tally><bdi dir="ltr">' + (links.length - missing) + ' / ' + urls.length + '</bdi> وێنە بە تراک نەمبەرەوە</div>'
            + '<div class="gcp-gallery-actions"><button type="button" class="btn primary" data-share-gallery="' + stage + '">واتساپ · هەموو وێنەکان (' + urls.length + ')</button>'
            + (stage === 'origin' && needsNumbers ? '<button type="button" class="btn" data-scan-legacy>خوێندنەوەی تراک نەمبەر (' + missing + ')</button>' : '')
            + (edit && links.some(p => !p.booked) ? '<button type="button" class="btn" data-edit-links="' + stage + '">پشکنینی تراک نەمبەرەکان</button>' : '') + '</div>');
          const sendGallery = container.querySelector('[data-share-gallery]');
          sendGallery.disabled = Boolean(m.querySelector('[data-refresh-line]'));
          sendGallery.addEventListener('click', () => openShare(stage));
          container.querySelector('[data-scan-legacy]')?.addEventListener('click', () => window.gcCargoPhotos.review({
            source: r, actor: owner, stage, auto: true, done: () => itemModal(id, null, false, m),
          }));
          container.querySelector('[data-edit-links]')?.addEventListener('click', () => window.gcCargoPhotos.review({
            source: r, actor: owner, stage, done: () => itemModal(id, null, false, m),
          }));
        }
        container.querySelector('[data-prev]')?.addEventListener('click', () => show(start - PHOTO_PAGE));
        container.querySelector('[data-next]')?.addEventListener('click', () => show(end));
      };
      show(0);
    });
    bindOriginEditor(m, i, L, focusOrigin, owner);
    if (afterReview) showShare(afterReview.stage);
    m.querySelector('[data-track-manage]')?.addEventListener('click', () => trackingDialog(m, r, i, L, owner));
    const labels = bindStickers(m, r, i, L);
    if (createdSet) window.gcCargoStickers.print(createdSet, { onBlocked: labels?.fallbackFor(createdSet) });
    m.querySelector('[data-pack-item]')?.addEventListener('click', () => ops().openPacking(i.id).catch(fail));
    m.querySelector('[data-item-instruction]')?.addEventListener('click', () => {
      closeModal();
      window.GCTools?.open('erbil-requests',{item:i.id});
    });
    m.querySelector('[data-item-deliver]')?.addEventListener('click', () => ops().delivery({ items: [i] }).catch((err) => toast(kuError(err?.message), 'bad')));
    m.querySelector('[data-item-account]')?.addEventListener('click', () => { closeModal(); ops().account(i.directory_customer_id || String(i.customer_label || '').normalize('NFKC').trim().toUpperCase(), null, null, true).catch((err) => toast(kuError(err?.message), 'bad')); });
    const text = () => waMessage;
    m.querySelector('[data-share]').addEventListener('click', async () => {
      if (!window.gcCargoPhotos?.snapshots) await ensurePhotos();
      if (!m.isConnected || owner !== window.gcStaffIdentity?.id) return;
      if (!r.erbil_photos?.length && !r.dubai_photos?.length) { toast('هیچ وێنەیەک نییە', 'bad'); return; }
      openShare();
    });
    m.querySelector('[data-wa-text]').addEventListener('click', () => window.open(waLink(c?.whatsapp_phone, text()), '_blank', 'noopener'));
    m.querySelector('[data-copy]').addEventListener('click', () => copy(text()));

    m.querySelector('[data-line-receipts]')?.addEventListener('click',()=>ops().receiptList(L,i.id).catch(e=>toast(kuError(e.message),'bad')));
    m.querySelector('[data-find-owner]')?.addEventListener('click', () => ops().erbilOwner(true).catch(fail));
    const erbil = m.querySelector('[data-erbil]');
    if (erbil) {
      const photos = dubaiReceipt ? null : bindPhotos(erbil, 'glErbilIn');
      const arrivals = photos && window.gcCargoPhotos?.intake({ root: erbil, photos, owner: () => i.gc_code });
      const kgField = erbil.querySelector('#glKg');
      const compare = () => {
        erbil.querySelector('[data-weight-gap]').innerHTML = weightGap(i,twoDecimals(kgField.value,100000));
      };
      kgField.addEventListener('input',compare);
      compare();
      erbil.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = erbil.querySelector('button[type=submit]');
        btn.disabled = true;
        await photos?.ready();
        const fd = new FormData();
        fd.append('action', 'erbil_arrive'); fd.append('item_id', i.id);
        const codes = arrivals ? arrivals.snapshot() : [];
        if (!codes) { btn.disabled = false; return; }
        if (codes.length) fd.set('photo_tracking', JSON.stringify(codes));
        const kgIn = rateDigits(kgField.value.trim()).replace('٫','.'); if (kgIn) fd.append('weight_kg', kgIn);
        const cbmIn = erbil.querySelector('#glCbmE')?.value.trim(); if (cbmIn) fd.append('cbm', cbmIn);
        photos?.files.forEach((f) => fd.append('photos', f, f.name));
        try {
          const res = await api('', { method: 'POST', form: fd, actorId: owner, timeout: 120000 });
          toast('گەیشتن تۆمارکرا' + (res.notification?.queued ? ' · کڕیار ئاگادار کرایەوە' : ''));
          await openLoad(L.id).catch(() => {});
          await itemModal(i.id);
          // The refreshed gallery keeps both actions available: the full
          // Erbil set and the complete customer line, including older photos.
        } catch (err) { btn.disabled = false; toast(kuError(err.message), 'bad'); }
      });
    }

    const edit = m.querySelector('[data-edit]'), save = edit.querySelector('[type=submit]');
    edit.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (save.disabled || !m.isConnected) return;
      const data = { id: i.id };
      for (const [k, , v] of editRows) { const val = edit.elements[k].value.trim(); if (val !== String(v ?? '')) data[k] = val === '' ? null : val; }
      if (edit.elements.payment_status && edit.elements.payment_status.value !== i.payment_status) data.payment_status = edit.elements.payment_status.value;
      if (edit.elements.delivered && edit.elements.delivered.checked !== Boolean(i.delivered_at)) data.delivered = edit.elements.delivered.checked;
      if (Object.keys(data).length === 1) { toast('هیچ گۆڕانکارییەک نییە'); return; }
      save.disabled = true;
      try { await post('update_item', data); toast('پاشەکەوت کرا'); await openLoad(L.id).catch(() => {}); await itemModal(i.id); }
      catch (err) { save.disabled = false; toast(kuError(err.message), 'bad'); }
    });
    edit.querySelector('[data-delete]')?.addEventListener('click', async () => {
      if (!confirm(uiText('ئەم ڕیزە و وێنەکانی بسڕدرێنەوە؟'))) return;
      try { await post('delete_item', { id: i.id }); closeModal(); toast('سڕایەوە'); await openLoad(L.id); } catch (err) { toast(kuError(err.message), 'bad'); }
    });
  }

  // Delivery with a photo and the customer's account, from a line.
  function itemOpsBar(r, i, L, can, open) {
    if (!ops()) return '';
    const b = [];
    if (open && can.erbil && L.status==='arrived' && !i.delivered_at && window.GCTools)
      b.push('<button class="btn" data-item-instruction>داواکاریی کڕیار لە هەولێر</button>');
    if ((can.deliver || can.rates) && open && i.erbil_arrived_at && !i.delivered_at) b.push('<button class="btn primary" data-item-deliver>🚚 گەیاندن بە وێنە</button>');
    if (can.money) b.push('<button class="btn" data-item-account>💵 حسابی کڕیار</button>');
    return b.length ? '<div class="actions gl-item-ops">' + b.join('') + '</div>' : '';
  }
  const looseCarrier = p => p.id && p.tracking_number && p.kind === 'carrier' && !p.packed_carton_id
    && !p.packed_code && !p.erbil_scanned_at && !p.delivered_at;
  // Keep the saved list compact. A separate picker lets staff search long
  // manifests without putting a destructive target on every ordinary chip.
  function trackingDialog(m, r, i, L, owner) {
    if (!m.isConnected || m.querySelector('.gl-track-dialog') || owner !== window.gcStaffIdentity?.id) return;
    const rows = r.parcels.filter(looseCarrier);
    const n = rows.length;
    const adjust = n > 1 && n === r.parcels.length && !i.packed_parcels && !r.sticker_set &&
      (i.boxes === n && !i.pieces ? 'boxes' : i.pieces === n && !i.boxes ? 'pieces' : null);
    const dialog = document.createElement('dialog');
    dialog.className = 'gl-track-dialog';
    dialog.setAttribute('aria-labelledby','glTrackTitle');
    const context = '<div class="gl-track-who">' + (i.gc_code ? ltr(i.gc_code) + ' · ' : '')
      + '<bdi translate="no">' + esc(i.customer_label) + '</bdi> · <span>بار</span> ' + ltr(L.load_code) + '</div>';
    const cancel = '<button type="button" class="btn" data-track-cancel autofocus>پاشگەزبوونەوە</button>';
    dialog.innerHTML = '<h3 id="glTrackTitle">تراکینگی هەڵە هەڵبژێرە</h3>' + context
      + (n > 6 ? '<input type="search" class="field" dir="auto" autocomplete="off" spellcheck="false" data-track-search'
        + ' placeholder="گەڕان بە ژمارەی تراکینگ" aria-label="گەڕان بە ژمارەی تراکینگ">' : '')
      + '<div class="gl-track-list">' + rows.map((p,k) => '<button type="button" translate="no" data-track-pick="' + k + '">'
        + ltr(p.tracking_number) + '<span aria-hidden="true">✎</span></button>').join('')
      + '<span role="status" data-track-empty hidden>هیچ ژمارەیەک نەدۆزرایەوە.</span></div>' + cancel;
    m.querySelector('.gl-modal').appendChild(dialog);
    let busy = false, needsRefresh = false, camera = null, opening = false;
    const current = () => dialog.open && dialog.isConnected && owner === window.gcStaffIdentity?.id;
    dialog.addEventListener('keydown', e => { if (e.key === 'Escape') e.stopPropagation(); });
    dialog.addEventListener('cancel', e => { if (busy) e.preventDefault(); });
    dialog.addEventListener('close', () => {
      camera?.stop();
      dialog.remove();
      if (needsRefresh && m.isConnected) closeModal();
    });
    dialog.querySelector('[data-track-search]')?.addEventListener('input', e => {
      const query = cleanTracking(e.target.value);
      let matches = 0;
      dialog.querySelectorAll('[data-track-pick]').forEach((btn,k) => {
        btn.hidden = !rows[k].tracking_number.includes(query);
        if (!btn.hidden) matches++;
      });
      dialog.querySelector('[data-track-empty]').hidden = matches > 0;
    });
    const number = value => '<div class="gl-track-number" translate="no">' + ltr(value) + '</div>';
    function enterReplacement(p) {
      dialog.innerHTML = '<h3 id="glTrackTitle">گۆڕینی ژمارەی تراکینگ</h3>' + context + number(p.tracking_number)
        + '<label for="glTrackNext">ژمارەی دروست بنووسە یان سکانی بکە</label>'
        + '<input id="glTrackNext" class="field" data-track-next autocomplete="off" autocapitalize="characters" dir="ltr"'
        + ' spellcheck="false" translate="no" maxlength="90" aria-describedby="glTrackHelp">'
        + (window.gcLabelReader?.live ? '<button class="btn" type="button" data-track-camera>سکانی ژمارەی نوێ</button>' : '')
        + '<p data-track-note id="glTrackHelp" role="status">بڕی کاڵا ناگۆڕێت.</p>'
        + '<div class="gl-track-actions">' + cancel + '<button type="button" class="btn primary" data-track-review>پێداچوونەوە</button></div>';
      const input = dialog.querySelector('[data-track-next]'), note = dialog.querySelector('[data-track-note]');
      const scan = dialog.querySelector('[data-track-camera]'), reader = window.gcLabelReader;
      const warn = message => { note.textContent = uiText(message); note.classList.add('gl-track-warning'); };
      const validate = () => {
        const code = plain(input.value).trim().toUpperCase();
        if (reader?.joinedWaybills?.(code)) return warn(kuError('label_multiple_parcels'));
        if (!/^[A-Z0-9][A-Z0-9._/-]{3,59}$/.test(code) || /^(GCN?[-_]|GC[0-9]+$|GCBIN|M[0-9]{12,16}$|C[0-9]{13,17}$)/.test(code))
          return warn('تەنها ژمارەی تراکینگی پارسێل بنووسە.');
        if (code === p.tracking_number) return warn('ژمارەی نوێ و کۆن وەک یەکن.');
        if (r.parcels.some(x => x.tracking_number === code)) return warn('ئەم ژمارەیە پێشتر تۆمار کراوە.');
        input.value = code;
        return code;
      };
      input.oninput = () => {
        note.classList.remove('gl-track-warning');
        note.textContent = uiText('بڕی کاڵا ناگۆڕێت.');
      };
      input.onkeydown = e => {
        if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.key === 'Enter' || e.code === 'NumpadEnter') {
          e.preventDefault(); validate(); return;
        }
        if (/^[\u0600-\u06ff]+$/.test(e.key)) {
          const ch = ops()?.scannerCharacter?.(e);
          if (ch) {
            e.preventDefault();
            if (input.value.length - (input.selectionEnd - input.selectionStart) < input.maxLength) {
              input.setRangeText(ch,input.selectionStart,input.selectionEnd,'end');
              input.oninput();
            }
          }
        }
      };
      if (scan) scan.onclick = async () => {
        if (camera || opening || busy || !current()) return;
        opening = true;
        input.value = ''; input.oninput();
        try {
          const live = await reader.live({
            host:dialog, parcels:true, title:uiText('سکانی ژمارەی نوێ'), hint:uiText('ژمارەی دروست بنووسە یان سکانی بکە'),
            onCode:(code,info) => {
              if (!current() || !camera || !input.isConnected) return 'retry';
              const codes = [...(info?.gcCodes || []),info?.gc].filter(Boolean);
              if (codes.some(gc => gc !== i.gc_code)) warn('کۆدی کڕیار لەگەڵ ئەم پارسێلە ناگونجێت.');
              else if (reader.retailFormat?.(info?.format)) warn('تەنها ژمارەی تراکینگی پارسێل بنووسە.');
              else { input.value = code; validate(); }
              camera.stop();
              return true;
            },
            onClose:() => { camera = null; if (current() && input.isConnected) scan.focus(); }
          });
          if (!current() || !input.isConnected || !live.el.isConnected) live.stop();
          else { camera = live; live.el.querySelector('.gc-lr-done')?.focus({preventScroll:true}); }
        } catch { if (current()) warn('کامێرا نەکرایەوە. ژمارەکە بنووسە.'); }
        finally { opening = false; }
      };
      dialog.querySelector('[data-track-review]').onclick = () => {
        if (busy || camera || opening || !current()) return;
        const next = validate();
        if (next) review(p,next);
      };
      input.focus();
    }
    dialog.addEventListener('click', e => {
      if (busy || camera || opening || !current()) return;
      if (e.target.closest('[data-track-cancel]')) { dialog.close(); return; }
      const pick = e.target.closest('[data-track-pick]');
      if (!pick) return;
      const p = rows[Number(pick.dataset.trackPick)];
      dialog.innerHTML = '<h3 id="glTrackTitle">چاککردنی تراکینگ</h3>' + context + number(p.tracking_number)
        + '<button type="button" class="btn primary" data-track-replace>گۆڕینی ژمارەی تراکینگ</button>'
        + '<button type="button" class="btn" data-track-remove>سڕینەوەی تراکینگ</button>' + cancel;
      dialog.querySelector('[data-track-replace]').onclick = () => enterReplacement(p);
      dialog.querySelector('[data-track-remove]').onclick = () => review(p);
      dialog.querySelector('[data-track-cancel]').focus();
    });
    function review(p,next) {
      if (busy || !current()) return;
      dialog.innerHTML = next ? '<h3 id="glTrackTitle">ژمارەی تراکینگ بگۆڕیت؟</h3>' + context
        + '<p>ژمارەی کۆن</p>' + number(p.tracking_number) + '<p>ژمارەی نوێ</p>' + number(next)
        + '<p data-track-note role="status">تەنها ژمارەکە دەگۆڕێت. بڕ، کێش و وێنەکان دەمێننەوە.</p>'
        + '<div class="gl-track-actions">' + cancel + '<button type="button" class="btn primary" data-track-confirm>ژمارەکە بگۆڕە</button></div>'
        : '<h3 id="glTrackTitle">ئەم ژمارەی تراکینگە بسڕیتەوە؟</h3>' + context + number(p.tracking_number)
        + '<p>کاڵا، وێنەکان و تراکینگەکانی تر دەمێننەوە.</p>'
        + (adjust ? '<label class="gl-track-adjust"><input type="checkbox" data-track-adjust><span>'
          + (adjust === 'boxes' ? 'یەک کارتۆنیش کەم بکەرەوە' : 'یەک دانەش کەم بکەرەوە')
          + '</span><bdi dir="ltr" translate="no">' + n + ' → ' + (n-1) + '</bdi></label>' : '')
        + '<p data-track-note role="status">بڕی کاڵا ناگۆڕێت.</p>'
        + '<div class="gl-track-actions">' + cancel + '<button type="button" class="btn danger" data-track-confirm>سڕینەوە</button></div>';
      const check = dialog.querySelector('[data-track-adjust]'), note = dialog.querySelector('[data-track-note]');
      check?.addEventListener('change', () => { note.hidden = check.checked; });
      dialog.querySelector('[data-track-cancel]').focus();
      const confirm = dialog.querySelector('[data-track-confirm]');
      confirm.addEventListener('click', async () => {
        if (busy || !current()) return;
        const mode = check?.checked ? adjust : 'none';
        busy = true;
        dialog.querySelectorAll('button,input').forEach(b => { b.disabled = true; });
        note.hidden = false;
        note.textContent = uiText('تکایە چاوەڕێ بکە…');
        let saved = false;
        try {
          if (!needsRefresh) {
            const parcel = { load_id:L.id, item_id:i.id, parcel_id:p.id,
              tracking_number:p.tracking_number, expected_updated_at:i.updated_at };
            const result = next ? await post('replace_tracking', {...parcel,replacement:next}, owner)
              : await post('remove_tracking', {...parcel,adjust:mode}, owner);
            if (!current()) return;
            if (result?.ok !== true || (next ? result.replaced_id !== p.id || result.previous !== p.tracking_number
                || result.tracking_number !== next : result.removed_id !== p.id || result.tracking_number !== p.tracking_number) ||
                result.item_id !== i.id || result.load_id !== L.id ||
                result.boxes !== (i.declared_boxes ?? i.boxes) - Number(mode === 'boxes') ||
                result.pieces !== i.pieces - Number(mode === 'pieces')) throw new Error('Incomplete correction');
            saved = true;
            toast(uiText(next ? 'ژمارەی تراکینگ گۆڕا.' : 'ژمارەی تراکینگ سڕایەوە.'));
          }
          refreshLoad(L.id).catch(fail);
          await itemModal(i.id, null, false, m);
        } catch (err) {
          if (!current()) return;
          const code = err.body?.code;
          note.textContent = uiText(saved || needsRefresh ? 'لیستی پارسێلەکان نوێ نەکرایەوە.'
            : next && code === 'tracking_taken' ? 'ئەم ژمارەیە بەردەست نییە. لیبڵەکە بپشکنە.'
            : next && code === 'tracking_locked' ? 'ئەم پارسێلە پارێزراوە و ئێستا ناتوانیت ژمارەکەی بگۆڕیت.'
            : code === 'tracking_locked' ? 'ئەم پارسێلە پارێزراوە و ئێستا ناتوانیت بیسڕیتەوە.'
            : code === 'tracking_changed' ? 'زانیاریی پارسێلەکە گۆڕاوە. لیستەکە نوێ بکەرەوە.'
            : next && err.status === 403 ? 'دەسەڵاتی گۆڕینی ئەم ژمارەیەت نییە.'
            : next ? 'گۆڕینەکە پشتڕاست نەکرایەوە. لیستەکە نوێ بکەرەوە.'
            : err.status === 403 ? 'دەسەڵاتی سڕینەوەی ئەم ژمارەیەت نییە.'
            : 'سڕینەوە پشتڕاست نەکرایەوە. لیستەکە نوێ بکەرەوە.');
          // Never repeat a write after a missing or ambiguous acknowledgement.
          needsRefresh = true;
          busy = false;
          confirm.textContent = uiText('نوێکردنەوەی لیستی پارسێلەکان');
          confirm.classList.remove('danger');
          confirm.disabled = dialog.querySelector('[data-track-cancel]').disabled = false;
          confirm.focus();
        }
      });
    }
    dialog.showModal();
  }

  function packingCard(r, i, L, here) {
    const groups = new Map(), loose = [];
    for (const p of r.parcels || []) {
      if (!p.packed_code) { loose.push(p); continue; }
      if (!groups.has(p.packed_code)) groups.set(p.packed_code, { count:p.packed_count, rows:[] });
      groups.get(p.packed_code).rows.push(p);
    }
    const list = rows => rows.map(p => '<span class="pill" title="' + esc([p.carrier,p.received_on].filter(Boolean).join(' · '))
      + '">' + ltr(p.tracking_number) + '</span>').join(' ');
    const pack = here && i.gc_code && i.directory_customer_id && ops()?.openPacking;
    const correct = here && L.status === 'receiving' && !L.shipped_at && !L.arrived_at && !L.closed_at
      && !L.registered_in_erbil && !i.registered_in_erbil && !i.erbil_arrived_at && !i.delivered_at
      && i.updated_at && loose.some(looseCarrier);
    const allow = pack && L.status === 'receiving' && !L.shipped_at && loose.length;
    const cta = allow || (pack && groups.size) ? '<button type="button" class="btn ' + (allow ? 'primary' : '')
      + '" data-pack-item>' + (allow ? 'خستنە ناو کارتۆن' : 'کارتۆنە داخراوەکان') + '</button>' : '';
    const sealed = [...groups].map(([code,g]) => '<details class="gcp-members"><summary>' + ltr(code)
      + '<span>' + U(g.count) + ' <span>پارسێل لە ناو کارتۆن</span></span></summary>'
      + (g.rows.length !== g.count ? '<p class="muted"><span>پارسێلی ئەم جۆرە لە ناو کارتۆن</span> ' + U(g.rows.length) + '</p>' : '')
      + list(g.rows) + '</details>').join('');
    return (cta || sealed ? '<section class="gcp-card"><div class="gcp-card-top">'
      + (sealed ? '<b><span>کارتۆنە داخراوەکان</span> ' + U(groups.size) + '</b>' : '')
      + cta + '</div>' + sealed + '</section>' : '')
      + (loose.length ? '<div class="gl-parcels">' + (correct
        ? '<div class="gl-track-head"><span><span>پارسێلەکان:</span> ' + U(loose.length) + '</span>'
          + '<button type="button" class="btn" data-track-manage aria-haspopup="dialog">چاککردنی تراکینگ</button></div>'
        : '<span class="muted">پارسێلەکان:</span> ') + list(loose) + '</div>' : '');
  }

  // Cartons of the line scanned in at Erbil, and the codes still missing.
  function cartonCard(r, L) {
    const c = r.cartons;
    if (!c || L.status === 'receiving') return '';
    if (!c.expected) return '<div class="gl-cartons">ژمارەی کارتۆن دیاری نەکراوە.</div>';
    const done = c.complete && c.in_erbil === c.expected;
    // The live response is bounded. This view already has every code, so
    // expose all missing batches here without shortening ambiguous stickers.
    const outstanding = [...(r.parcels || []), ...(r.sticker_set?.stickers || [])]
      .filter(p=>!p.erbil_scanned_at).map(p=>p.packed_code || p.tracking_number || p.code).filter(Boolean);
    const codes = outstanding.length ? [...new Set(outstanding)] : (c.not_scanned || []).map(p=>p.code);
    const badges = list => list.map(code=>'<span class="pill">'+ltr(code)+'</span>').join(' ');
    return '<div class="gl-cartons ' + (done ? 'done' : '') + '"><b>📦 ' + U(num(c.in_erbil, 0) + ' / ' + num(c.expected, 0)) + ' کارتۆن لە هەولێر</b>'
      + (c.delivered ? ' <span class="pill mint">' + U(num(c.delivered, 0)) + ' گەیەندراو</span>' : '')
      + (c.unlabelled ? ' <span class="pill warn">' + U(num(c.unlabelled, 0)) + ' کارتۆن بێ کۆد</span>' : '')
      + (!done && codes.length ? '<div class="gl-missing"><span class="muted">هێشتا سکان نەکراون:</span> ' + badges(codes.slice(0,12))
        + (codes.length > 12 ? '<details><summary><span>پیشاندانی کۆدەکانی تر</span> '+U(codes.length-12)+'</summary>'+badges(codes.slice(12))+'</details>' : '') + '</div>' : '')
      + '</div>';
  }

  // ---------- carton stickers of a line ----------
  // The latest print batch is shown with a preview; older batches can be printed again.
  function stickerBatches(set) {
    const out = new Map();
    for (const st of set?.stickers || []) { const k = stickerBatch(st.code); if (!out.has(k)) out.set(k, []); out.get(k).push(st); }
    return [...out.values()];
  }
  // What the line needs: codes for cartons that have none, and name labels for parcels with their
  // own barcode. Every code is one carton, so the server says how many are missing or too many.
  function stickerCard(r, i, L, can, here, open) {
    if (!stickersReady()) return '';
    const batches = stickerBatches(r.sticker_set), have = (r.sticker_set?.stickers || []).length;
    const own = (r.parcels || []).filter((p) => !p.packed_code).length;      // a packed carton has its outer label
    const { room, extra } = r.labels || { room: r.cartons?.unlabelled || 0, extra: 0 };
    const make = open && !i.delivered_at && (here || can.rates) && room > 0;
    const spare = extra && open && (can.rates || (here && L.status === 'receiving'));
    const names = !i.delivered_at && (can.erbil || here || can.rates) && (own || (!have && !make && room));
    const old = extra < have ? batches : [];
    if (!old.length && !make && !spare && !names) return '';
    return '<div class="card gl-stickers"><div class="card-head"><h3>ستیکەر</h3><span class="muted">'
      + (have ? '<span>' + have + ' ستیکەر</span>' : own && !room ? 'هەموویان بارکۆدیان هەیە' : 'هێشتا ستیکەری نییە') + '</span></div>'
      + (spare ? '<div class="gl-dup" data-lb-extra><p>ژمارەی کارتۆن ' + r.cartons.registered + ' دەردەکەوێت، بەڵام کاڵاکە ' + (r.cartons.registered - extra) + 'ـە. ستیکەری زیادە: ' + extra
        + '</p><button type="button" class="btn" data-lb-remove>لابردنی ستیکەری زیادە</button></div>' : '')
      + (old.length ? '<div data-stk-latest></div>' : '')
      + (old.length > 1 ? '<div class="gl-stk-old"><span class="muted">چاپی پێشوو:</span> ' + old.slice(0, -1).map((b, n) => '<button type="button" class="btn small" data-stk-batch="' + n + '"><span>' + b.length + ' ستیکەر · ' + window.gcCargoStickers.when(b[0].created_at, routeOf(L).origin) + '</span></button>').join(' ') + '</div>' : '')
      + (make ? '<form class="gl-stk-new" data-stk-new novalidate><label for="glStkN">کارتۆنی بێ بارکۆد: ' + room + '</label><input id="glStkN" class="field" inputmode="numeric" maxlength="4" autocomplete="off" value="' + Math.min(300, room) + '" dir="ltr"><button class="btn primary" type="submit">دروستکردن و چاپکردن</button></form>' : '')
      + (names ? '<div class="gl-stk-names"><button type="button" class="btn" data-lb-names="' + Math.max(1, own ? (i.boxes > 1 ? Math.min(i.boxes, own) : own) : room) + '" aria-expanded="false">ستیکەری ناو چاپ بکە</button></div>' : '')
      + '</div>';
  }
  function bindStickers(m, r, i, L) {
    const card = m.querySelector('.gl-stickers');
    if (!card) return;
    const batches = stickerBatches(r.sticker_set);
    const latest = card.querySelector('[data-stk-latest]');
    const panel = latest && window.gcCargoStickers.mount(latest, { ...r.sticker_set, stickers: batches[batches.length - 1] });
    card.querySelectorAll('[data-stk-batch]').forEach((b) => b.addEventListener('click', () => {
      const previous = { ...r.sticker_set, stickers: batches[Number(b.dataset.stkBatch)] };
      card.querySelector('[data-stk-reprint]')?.remove();
      window.gcCargoStickers.print(previous, { direct: true, onBlocked() {
        if (!b.isConnected) return;
        const out = document.createElement('div');
        out.dataset.stkReprint = '';
        b.closest('.gl-stk-old').after(out);
        window.gcCargoStickers.mount(out, previous, { title: b.textContent })?.pdf();
        out.scrollIntoView({ block: 'nearest' });
      } });
    }));
    // One request at a time. When the numbers changed meanwhile, the page shows the new ones.
    const ask = async (btn, send, done) => {
      btn.disabled = true;
      try { const res = await send(); await itemModal(i.id, res.sticker_set); done(res); }
      catch (err) {
        btn.disabled = false;
        toast(kuError(err.message), 'bad');
        if (/^labels_/.test(err.body?.code || '')) itemModal(i.id).catch(() => {});
      }
    };
    const form = card.querySelector('[data-stk-new]');
    form?.addEventListener('submit', (e) => {
      e.preventDefault();
      const btn = form.querySelector('button'), n = Number(cleanTracking(form.querySelector('input').value)), room = r.labels?.room;
      if (!Number.isInteger(n) || n < 1 || n > 300) { toast('ژمارەی ستیکەر لە 1 تا 300 بێت', 'bad'); return; }
      if (n > room) { toast(kuError('Only ' + room + ' cartons have no code yet.'), 'bad'); return; }
      ask(btn, () => post('stickers', { item_id: i.id, count: n }), () => toast(n + ' ستیکەر دروست کرا'));
    });
    const remove = card.querySelector('[data-lb-remove]');
    remove?.addEventListener('click', () => {
      const n = r.labels.extra;
      if (!confirm(uiText(n + ' ستیکەری زیادە لاببرێن؟ بارکۆدی ئەو ستیکەرانە ئیتر کار ناکات؛ بارکۆدی سەر پارسێلەکە سکان بکە. ئەگەر کاڵاکە بەڕاستی زیاترە، ژمارەکەی لە «گۆڕینی زانیاری» ڕاست بکەرەوە.'))) return;
      ask(remove, () => post('remove_stickers', { item_id: i.id, count: n }), (res) => toast('ستیکەری زیادە لابرا (' + res.removed + ')'));
    });
    const names = card.querySelector('[data-lb-names]');
    names?.addEventListener('click', () => {
      const set = { gc_code: i.gc_code, name: i.customer_label, item_type: i.item_type, load_code: L.load_code, origin: L.origin, mode: L.mode };
      const box = names.parentElement;
      window.gcCargoStickers.names(box, set, { count: Number(names.dataset.lbNames), place: ['arrived', 'closed'].includes(L.status) ? 'erbil' : L.origin });
    });
    return panel;
  }

  // ---------- prices ----------
  // Each route (Dubai land/air/sea, China air/sea, USA air) has its own price list.
  // ---------- pre-alerts (تراکینگی پێشوەختە) ----------
  const PRE_RESULT = { added: ['تۆمارکرا', 'mint'], exists: ['پێشتر تۆمارکرابوو', ''], received: ['پێشتر گەیشتووە', 'mint'], taken: ['بۆ کڕیارێکی دیکەیە', 'red'], invalid: ['ژمارەی هەڵە', 'red'] };
  const preResultHtml = (out) => {
    const s = out.summary || {};
    const others = (out.results || []).filter((x) => x.result !== 'added');
    return '<div class="gl-pre" role="status">✅ ' + num(s.added || 0, 0) + ' ژمارە تۆمارکرا بۆ ' + ltr(out.customer?.gc_code || '') + ' ' + esc(out.customer?.name || '') + '</div>'
      + (others.length ? '<ul class="gl-pre-results">' + others.map((x) => {
        const [label, cls] = PRE_RESULT[x.result] || PRE_RESULT.invalid;
        return '<li>' + ltr(x.tracking_number) + ' <span class="pill ' + cls + '">' + esc(label) + '</span>'
          + (x.holder ? ' ' + ltr(x.holder.gc_code || '') + ' ' + esc(x.holder.name || '') : '') + '</li>';
      }).join('') + '</ul>' : '');
  };
  // Numbers expected at the warehouse; staff register numbers for customers
  // without a portal account, and cancel what will not come.
  async function prealertsModal(wanted, flash = '') {
    const mine = S.can.rates ? Object.keys(ROUTES) : (S.can.origins || []);
    const origin = mine.includes(wanted) ? wanted : (mine[0] || 'dubai');
    const r = await api('?view=prealerts&origin=' + encodeURIComponent(origin));
    const list = r.prealerts || [];
    const conflicts = list.filter((p) => p.received_for_other).length;
    const tabs = mine.length > 1 ? '<div class="gl-rate-routes" role="group" aria-label="شوێن">' + mine.map((o) => '<button type="button" class="btn' + (o === origin ? ' primary' : '') + '" data-pre-origin="' + esc(o) + '">' + esc(oName(o)) + '</button>').join('') + '</div>' : '';
    const row = (p) => '<tr data-pre-row data-search="' + esc([p.tracking_number, p.customer?.gc_code, p.customer?.name, p.description].filter(Boolean).join(' ').toUpperCase()) + '">'
      + '<td>' + ltr(p.tracking_number) + '</td>'
      + '<td>' + ltr(p.customer?.gc_code || '—') + ' ' + '<bdi translate="no">' + esc(p.customer?.name || '') + '</bdi></td>'
      + '<td>' + esc(p.description || '—') + (p.expected_boxes ? ' · ' + num(p.expected_boxes, 0) + ' کارتۆن' : '') + '</td>'
      + '<td>' + day(p.created_at) + ' <span class="muted">' + (p.added_by === 'staff' ? 'ستاف' : 'کڕیار') + '</span></td>'
      + '<td>' + (p.received_for_other ? '<span class="pill red">بۆ ' + ltr(p.received_for_other.gc_code || '—') + ' وەرگیرا · بار ' + ltr(p.received_for_other.load_code || '—') + '</span>' : '<span class="pill warn">چاوەڕوان</span>') + '</td>'
      + '<td><button type="button" class="btn danger" data-pre-cancel="' + esc(p.id) + '" data-pre-number="' + esc(p.tracking_number) + '">هەڵوەشاندنەوە</button></td></tr>';
    const m = modal('📦 تراکینگی پێشوەختە · ' + esc(oName(origin)),
      tabs
      + '<p class="muted">کڕیاران لە پۆرتاڵ (یان ستاف بۆیان) ژمارەی تراکینگی پارسێلەکانیان پێش گەیشتن تۆمار دەکەن. کاتێک بارکۆدەکە سکان دەکرێت، سیستەم خاوەنەکەی دەناسێتەوە، تەنانەت ئەگەر کۆدی GC لەسەر لیبڵ نەبێت.</p>'
      + '<form class="gl-form gl-pre-form" data-pre-add novalidate>'
      + '<div class="form-grid gl-grid4">'
      + '<div class="form-field"><label for="glPreGc">کۆدی کڕیار (GC)</label><input id="glPreGc" class="field" dir="ltr" autocomplete="off" placeholder="GC-1234" maxlength="34"></div>'
      + '<div class="form-field"><label for="glPreOrigin">لە</label><select id="glPreOrigin" class="field">' + Object.keys(ROUTES).map((o) => '<option value="' + o + '"' + (o === origin ? ' selected' : '') + '>' + esc(oName(o)) + '</option>').join('') + '</select></div>'
      + '<div class="form-field"><label for="glPreDesc">کاڵا (ئارەزوومەندانە)</label><input id="glPreDesc" class="field" maxlength="200" placeholder="SHEIN، جلوبەرگ…"></div>'
      + '<div class="form-field"><label for="glPreBoxes">کارتۆن (ئارەزوومەندانە)</label><input id="glPreBoxes" class="field" type="number" inputmode="numeric" min="1" max="9999"></div>'
      + '</div>'
      + '<div class="gl-customer" data-pre-who aria-live="polite"><span class="muted">کۆد بنووسە، ناوی کڕیار دەردەکەوێت.</span></div>'
      + '<div class="form-field"><label for="glPreNums">ژمارەکانی تراکینگ (هەر دێڕێک یەک ژمارە، تا 50)</label><textarea id="glPreNums" class="field" rows="4" dir="ltr" spellcheck="false" autocapitalize="characters" placeholder="JTE300544429585&#10;SH1234567890"></textarea></div>'
      + '<div class="modal-foot"><button class="btn primary" type="submit">تۆمارکردن</button></div>'
      + '<div data-pre-result aria-live="polite">' + flash + '</div></form>'
      + '<div class="gl-pre-head"><h3 class="gl-h3">چاوەڕوانن: ' + num(list.length, 0) + (conflicts ? ' <span class="pill red">' + num(conflicts, 0) + ' بۆ کەسێکی دیکە وەرگیراون</span>' : '') + '</h3>'
      + (list.length ? '<input class="field" data-pre-search type="search" placeholder="گەڕان: تراکینگ، GC، ناو…" aria-label="گەڕان لە تراکینگی پێشوەختە">' : '') + '</div>'
      + (list.length ? '<div class="table-wrap"><table class="table gl-table compact"><thead><tr><th>تراکینگ</th><th>کڕیار</th><th>کاڵا</th><th>تۆمارکرا</th><th>دۆخ</th><th></th></tr></thead><tbody>' + list.map(row).join('') + '</tbody></table></div>'
        : '<div class="empty gl-small-empty">هیچ تراکینگێکی چاوەڕوانکراو نییە.</div>'),
      { wide: true });
    m.querySelectorAll('[data-pre-origin]').forEach((b) => b.addEventListener('click', () => prealertsModal(b.dataset.preOrigin).catch((e) => toast(kuError(e.message), 'bad'))));
    const gcIn = m.querySelector('#glPreGc'), whoEl = m.querySelector('[data-pre-who]');
    let seq = 0, t;
    gcIn.addEventListener('input', () => {
      clearTimeout(t);
      t = setTimeout(async () => {
        const code = gcIn.value.trim(), mySeq = ++seq;
        if (!code) { whoEl.innerHTML = '<span class="muted">کۆد بنووسە، ناوی کڕیار دەردەکەوێت.</span>'; return; }
        try {
          const c = (await api('?view=customer&code=' + encodeURIComponent(code))).customer;
          if (mySeq !== seq) return;
          whoEl.innerHTML = c ? '<b translate="no" dir="auto">' + esc(c.name || '') + '</b> ' + ltr(c.gc_code) + (c.has_account ? ' <span class="pill mint">لە پۆرتاڵ دەیبینێت</span>' : ' <span class="pill warn">هەژماری پۆرتاڵی نییە</span>') : '<span class="pill red">ئەم کۆدە نەدۆزرایەوە</span>';
        } catch (err) { if (mySeq === seq) whoEl.innerHTML = '<span class="pill red">' + esc(kuError(err.message)) + '</span>'; }
      }, 450);
    });
    m.querySelector('[data-pre-add]').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = e.currentTarget.querySelector('[type=submit]');
      const numbers = m.querySelector('#glPreNums').value;
      if (!gcIn.value.trim()) { toast('کۆدی GC ـی کڕیار بنووسە.', 'bad'); gcIn.focus(); return; }
      if (!numbers.split(/[\r\n,;،]+/).map(cleanTracking).some(Boolean)) { toast('لانیکەم یەک ژمارەی تراکینگ بنووسە.', 'bad'); m.querySelector('#glPreNums').focus(); return; }
      btn.disabled = true;
      try {
        const out = await post('prealert_add', { gc_code: gcIn.value.trim(), origin: m.querySelector('#glPreOrigin').value, tracking_numbers: numbers,
          description: m.querySelector('#glPreDesc').value.trim(), expected_boxes: m.querySelector('#glPreBoxes').value || null });
        toast(num(out.summary?.added || 0, 0) + ' ژمارە تۆمارکرا');
        await prealertsModal(origin, preResultHtml(out));
      } catch (err) { toast(kuError(err.message), 'bad'); }
      finally { btn.disabled = false; }
    });
    m.querySelector('[data-pre-search]')?.addEventListener('input', (e) => {
      const q = cleanTracking(e.target.value);
      m.querySelectorAll('[data-pre-row]').forEach((tr) => { tr.hidden = Boolean(q) && !tr.dataset.search.replace(/\s+/g, '').includes(q); });
    });
    m.querySelectorAll('[data-pre-cancel]').forEach((b) => b.addEventListener('click', async () => {
      if (!window.confirm(uiText('ژمارەی ' + b.dataset.preNumber + ' هەڵبوەشێنرێتەوە؟'))) return;
      b.disabled = true;
      try { await post('prealert_cancel', { id: b.dataset.preCancel }); toast('هەڵوەشێنرایەوە'); b.closest('tr').remove(); }
      catch (err) { b.disabled = false; toast(kuError(err.message), 'bad'); }
    }));
  }

  // Rate entry shares the server's decimal rules. A blank or an extra
  // decimal place cannot silently become zero. Always subtract in cents.
  const rateDigits = v => String(v ?? '').replace(/[٠-٩۰-۹]/g, c => String(c.charCodeAt(0) & 15));
  const rateValue = value => twoDecimals(value, 10000);
  function twoDecimals(value, limit) {
    const raw = rateDigits(value).trim().replace(/[,٫]/, '.');
    return /^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(raw) && Number(raw) < limit ? Number(raw) : null;
  }
  function rateDifference(form, sell, cost) {
    const output = form.querySelector('[data-rate-margin]');
    const value = sell == null || cost == null ? null : Math.round(sell * 100) - Math.round(cost * 100);
    output.textContent = value == null ? '—' : usd(value / 100);
    output.classList.toggle('gl-loss', value < 0);
  }
  function rateRow(t, edit) {
    const type = esc(t?.item_type);
    const column = (label, key, price) => '<label><span>' + label + '</span>'
      + (edit ? '<input class="field" data-' + key + ' inputmode="decimal" dir="ltr" required value="' + esc(price) + '" aria-label="' + label + ' ' + type + '">'
        : U(usd(price))) + '</label>';
    return '<form class="gl-price" data-type="' + type + '" novalidate>'
      + (t ? '<b translate="no" dir="auto">' + type + '</b>' : '<label><span>جۆری نوێ</span><input class="field" data-new-type dir="ltr" required maxlength="40"></label>')
      + column('نرخی کڕیار','sell', t?.sell_usd_per_kg)
      + column('تێچوی بار','carrier', t?.carrier_usd_per_kg)
      + '<div><span>جیاوازیی نرخ</span><output data-rate-margin dir="ltr" translate="no" aria-live="polite"></output></div>'
      + (edit ? '<button type="submit" class="btn' + (t ? '' : ' primary') + '" data-save-type>' + (t ? 'پاشەکەوت' : 'زیادکردن') + '</button>' : '')
      + '</form>';
  }
  function rateSheet(r, edit) {
    const card = r.types, unit = unitName(r.billing_unit);
    const price = '<span class="gl-price-unit" dir="ltr" translate="no">USD / ' + unit + '</span>';
    const section = (name, title) => '<button type="button" data-price-tab="' + name + '" aria-controls="glPrice-' + name + '">' + title + '</button>';
    return '<div class="gl-price-switch">' + section('regular','نرخی گشتی') + section('special','نرخی تایبەت') + '</div>'
      + '<section id="glPrice-regular"><div class="gl-price-intro"><span>نرخ بەپێی جۆری کاڵا</span>' + price + '</div>'
      + (edit ? '<p class="muted">نرخی کڕیار و تێچوو پڕ بکەوە. تەنها ئەگەر بەخۆڕاییە سفر بنووسە.</p>' : '')
      + (card.length ? card.map(t => rateRow(t, edit)).join('') : '<p class="muted">هێشتا هیچ نرخێک بۆ ئەم ڕێگایە دانەنراوە</p>')
      + (edit ? rateRow(null, true) : '') + '</section>'
      + '<section id="glPrice-special" hidden><div class="gl-price-intro"><span>نرخی تایبەتی کڕیار</span>' + price + '</div>'
      + '<p class="muted">نرخی تایبەت لە کاتی وەرگرتنی کاڵای نوێ جێی نرخی گشتی دەگرێتەوە.</p>'
      + (edit && card.length ? '<form class="gl-price gl-special-form" data-cr novalidate>'
        + '<label><span>کۆدی کڕیار</span><input id="glCrGc" class="field" dir="ltr" required maxlength="40" placeholder="GC-1234"></label>'
        + '<label><span>جۆر</span><select id="glCrType" class="field" translate="no">' + card.map(t => '<option>' + esc(t.item_type) + '</option>').join('') + '</select></label>'
        + '<label><span>نرخی کڕیار</span><input id="glCrPrice" class="field" inputmode="decimal" dir="ltr" required placeholder="1.25"></label>'
        + '<div><span>جیاوازیی نرخ</span><output data-rate-margin dir="ltr" translate="no" aria-live="polite"></output></div>'
        + '<button class="btn primary" type="submit">دانانی نرخی کڕیار</button></form>' : '')
      + (r.customer_rates.length > 8 ? '<input type="search" class="field" data-special-search placeholder="گەڕان بە کۆدی GC، ناو یان جۆر" aria-label="گەڕان بە کۆدی GC، ناو یان جۆر">' : '')
      + r.customer_rates.map((x,i) => '<div class="gl-price gl-price-person" data-person="' + i + '"><div translate="no">' + ltr(x.gc_code || '') + '<span dir="auto">' + esc(x.name || '') + '</span></div>'
        + '<b translate="no" dir="auto">' + esc(x.item_type) + '</b>' + U(usd(x.sell_usd_per_kg))
        + (edit ? '<button class="btn danger" type="button" data-del-cr>لابردن</button>' : '') + '</div>').join('')
      + '<p class="muted" data-special-empty' + (r.customer_rates.length ? ' hidden' : '') + '>هیچ نرخێکی تایبەت نییە</p></section>';
  }

  async function ratesModal() {
    const actor = window.gcStaffIdentity?.id;
    const options = allRoutes().map(route => '<option value="' + route.origin + '/' + route.mode + '">' + esc(routeText(route)) + '</option>').join('');
    const m = modal('نرخەکان', '<div class="gl-rates">'
      + '<label class="gl-price-route"><span>ڕێگا</span><select class="field" data-rate-route>' + options + '</select></label>'
      + '<p class="gl-coverage" role="status" data-rates-coverage></p><p role="status" data-rate-status></p><div data-price-list></div></div>', { wide: true });
    const route = m.querySelector('[data-rate-route]'), list = m.querySelector('[data-price-list]');
    const message = m.querySelector('[data-rate-status]');
    const active = () => m.isConnected && actor === window.gcStaffIdentity?.id;
    let current, edit = false, busy = false, section = 'regular';
    const unitRoute = (origin, mode) => origin + '/' + mode;
    let coverage;
    const coverageNote = m.querySelector('[data-rates-coverage]');
    const updateCoverage = () => {
      if (coverage === undefined) return;
      let missing = 0;
      let complete = true;
      for (const opt of route.options) {
        const [origin,mode] = opt.value.split('/');
        const row = coverage?.get(opt.value);
        if (!row) complete = false;
        if (row?.types === 0) missing++;
        const short = !row ? '' : row.types ? ' · ' + row.types : ' · ' + uiText('بێ نرخی بار');
        opt.textContent = uiText(routeText({origin,mode})) + short;
      }
      const here = coverage?.get(route.value);
      const note = !complete ? coverageFailed : missing
        ? uiText('ڕێگای بێ نرخی بار') + ' · ' + missing + ' / ' + route.options.length
        : uiText('هەموو ڕێگاکان نرخی باریان هەیە.');
      coverageNote.textContent = uiText(note) + (here && !here.types && here.estimates ? ' · ' + uiText(estimateOnly) : '');
      coverageNote.classList.toggle('gl-rate-warning', !complete || here?.types === 0);
    };
    // A route sheet loaded or saved more recently is authoritative.
    const edits = new Map();
    const noteSheet = r => {
      const key = unitRoute(r.origin,r.mode);
      const types = r.types.filter(t=>t.is_active !== false).length;
      edits.set(key,types);
      if (coverage?.has(key)) coverage.get(key).types = types;
      updateCoverage();
    };
    void coverageFor(actor).then(result => {
      if (!active()) return;
      coverage = result;
      for (const [key,types] of edits) if (coverage?.has(key)) coverage.get(key).types = types;
      updateCoverage();
    });
    const report = (msg = '', bad = false) => {
      message.classList.toggle('gl-rate-warning', bad);
      message.textContent = uiText(msg);
    };
    function lock(value) {
      busy = route.disabled = value;
      list.inert = value;
      list.setAttribute('aria-busy', String(value));
    }
    function select(tab) {
      section = tab;
      list.querySelectorAll('[data-price-tab]').forEach(b => {
        const chosen = b.dataset.priceTab === tab;
        b.setAttribute('aria-pressed', String(chosen));
        list.querySelector('#' + b.getAttribute('aria-controls')).hidden = !chosen;
      });
    }
    function preview(form) {
      if (form.hasAttribute('data-cr')) {
        const type = form.querySelector('select').value;
        rateDifference(form, rateValue(form.querySelector('#glCrPrice').value), current.types.find(t => t.item_type === type)?.carrier_usd_per_kg);
      } else {
        const t = current.types.find(t => t.item_type === form.dataset.type);
        const value = (key, ro) => edit ? rateValue(form.querySelector('[data-' + key + ']').value) : ro;
        rateDifference(form, value('sell', t?.sell_usd_per_kg), value('carrier', t?.carrier_usd_per_kg));
      }
    }
    // The write already returns this route's updated sheet. Do not race a
    // second GET, or throw away another row's unfinished edits on refresh.
    function render(r, skip) {
      const drafts = new Map();
      if (skip) for (const f of list.querySelectorAll('form')) {
        if (f !== skip && f.dataset.edited) {
          // Keep the original price alongside a draft. Another staff
          // member may have edited this row while this sheet was open.
          drafts.set(f.dataset.type, Array.from(f.elements, x => [x.value, x.defaultValue]));
        }
      }
      const query = skip && list.querySelector('[data-special-search]')?.value;
      current = r;
      noteSheet(r);
      list.innerHTML = rateSheet(r, edit);
      select(section);
      for (const form of list.querySelectorAll('form')) {
        const draft = drafts.get(form.dataset.type);
        if (draft) {
          Array.from(form.elements).forEach((el,i) => {
            if (el.matches('input')) el.defaultValue = draft[i][1];
            if (el.matches('input,select')) el.value = draft[i][0];
          });
          form.dataset.edited = '1';
        }
        preview(form);
      }
      const search = list.querySelector('[data-special-search]');
      if (query && search) { search.value = query; search.dispatchEvent(new Event('input', {bubbles:true})); }
    }
    function valid(r, where) {
      const price = x => Number.isFinite(x) && rateValue(x) !== null;
      return r?.ok === true && r.origin === where.origin && r.mode === where.mode && r.billing_unit === (where.mode === 'sea' ? 'cbm' : 'kg')
        && Array.isArray(r.types) && r.types.every(x => x?.item_type && price(x.sell_usd_per_kg) && price(x.carrier_usd_per_kg))
        && Array.isArray(r.customer_rates) && r.customer_rates.every(x => x?.directory_customer_id && x.item_type && price(x.sell_usd_per_kg));
    }
    async function load(where) {
      lock(true);
      report('نرخەکان بار دەکرێن…');
      try {
        const r = await api('?view=rates&origin=' + where.origin + '&mode=' + where.mode, { actorId:actor });
        if (!active()) return;
        if (!valid(r, where) || !r.can?.money) throw new Error('Invalid rates');
        edit = r.can.rates === true;
        route.value = unitRoute(r.origin, r.mode);
        render(r);
        report();
      } catch {
        if (!active()) return;
        if (current) route.value = unitRoute(current.origin, current.mode);
        updateCoverage();
        report('نرخەکان بار نەکران. دووبارە هەوڵ بدە.', true);
        if (!current) list.innerHTML = '<button type="button" class="btn" data-retry>دووبارە هەوڵ بدە</button>';
      } finally { lock(false); }
    }
    function check(input, message) {
      input.setAttribute('aria-invalid','true');
      input.setCustomValidity(uiText(message));
      input.focus();
      input.reportValidity();
    }
    async function save(source, action, data, success) {
      const where = {origin: current.origin, mode: current.mode};
      lock(true); report('پاشەکەوت دەکرێت…');
      try {
        const r = await post(action, { ...where, ...data }, actor);
        delete S.typeCache[unitRoute(where.origin, where.mode)];
        if (!active()) return;
        if (!valid(r, where)) throw new Error('Incomplete rates');
        render(r, source);
        report(success);
      } catch (e) {
        if (!active()) return;
        const conflict = data.create_only ? 'ئەم جۆرە پێشتر نرخێکی هەیە.' : 'نرخەکە گۆڕاوە. دووبارە نرخەکان بکەرەوە.';
        report(e.status === 409 ? conflict : 'پاشەکەوتکردن پشتڕاست نەکرایەوە. پێش دووبارەکردنەوە نرخەکان بپشکنە.', true);
      } finally { lock(false); }
      if (active()) {
        const back = source.isConnected ? source : Array.from(list.querySelectorAll('form')).find(f => f.dataset.type === source.dataset.type);
        (back?.querySelector('button') || list.querySelector('[aria-pressed=true]'))?.focus({preventScroll:true});
        toast(message.textContent, message.classList.contains('gl-rate-warning') ? 'bad' : '');
      }
    }
    const invalid = 'نرخێک لە 0 تا 9999.99 بنووسە، زۆرترین دوو ژمارە دوای خاڵ.';
    const currentRoute = () => { const [origin,mode] = route.value.split('/'); return {origin,mode}; };
    route.addEventListener('change', () => {
      if (busy || !active()) return;
      if (list.querySelector('form[data-edited]') && !window.confirm(uiText('گۆڕانکارییەکان پاشەکەوت نەکراون. ڕێگا بگۆڕدرێت؟'))) {
        route.value = unitRoute(current.origin, current.mode); return;
      }
      load(currentRoute());
    });
    list.addEventListener('input', e => {
      if (e.target.matches('[data-special-search]')) {
        const q = rateDigits(e.target.value).trim().toUpperCase();
        let count = 0;
        for (const item of list.querySelectorAll('[data-person]')) {
          const x = current.customer_rates[Number(item.dataset.person)];
          item.hidden = !rateDigits([x.gc_code,x.name,x.item_type].join(' ')).toUpperCase().includes(q);
          if (!item.hidden) count++;
        }
        list.querySelector('[data-special-empty]').hidden = count > 0;
        return;
      }
      if (!e.target.form) return;
      e.target.setCustomValidity('');
      e.target.removeAttribute('aria-invalid');
      e.target.form.dataset.edited = '1';
      preview(e.target.form);
    });
    list.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b || busy || !active()) return;
      if (b.hasAttribute('data-retry')) return load(currentRoute());
      if (b.dataset.priceTab) return select(b.dataset.priceTab);
      if (!edit || !b.hasAttribute('data-del-cr')) return;
      const row = b.closest('[data-person]'), x = current.customer_rates[Number(row.dataset.person)];
      const details = [x.gc_code || x.name, x.item_type, usd(x.sell_usd_per_kg) + ' / ' + unitName(current.billing_unit)].join(' · ');
      if (!window.confirm([uiText('ئەم نرخە تایبەتەی کڕیار لاببرێت؟'), route.selectedOptions[0].text, details].join('\n'))) return;
      save(row, 'remove_customer_rate', { directory_customer_id:x.directory_customer_id, item_type:x.item_type, expected_price:x.sell_usd_per_kg }, 'لابرا');
    });
    list.addEventListener('submit', e => {
      e.preventDefault();
      if (busy || !active() || !edit) return;
      const form = e.target;
      if (form.hasAttribute('data-cr')) {
        const gc = form.querySelector('#glCrGc'), price = form.querySelector('#glCrPrice');
        if (!gc.value.trim()) return check(gc, 'کۆدی کڕیار بنووسە.');
        const sell = rateValue(price.value);
        if (sell === null) return check(price, invalid);
        const type = form.querySelector('select').value;
        const code = rateDigits(gc.value).toUpperCase().replace(/\s+/g,'').replace(/^(?:GC[-_]?)?0*(\d+)$/, 'GC-$1');
        const match = current.customer_rates.find(x => x.gc_code === code && x.item_type === type);
        if (match && match.sell_usd_per_kg !== sell) {
          const details = [code, type, usd(match.sell_usd_per_kg) + ' → ' + usd(sell)].join(' · ');
          if (!window.confirm([uiText('نرخی تایبەتی ئەم کڕیارە بگۆڕدرێت؟'), route.selectedOptions[0].text, details].join('\n'))) return;
        }
        return save(form, 'save_customer_rate', {
          gc_code:gc.value.trim(), item_type:type, sell_usd_per_kg:sell, expected_price:match?.sell_usd_per_kg ?? null,
          ...(match ? { directory_customer_id:match.directory_customer_id } : {})
        }, 'نرخی کڕیار دانرا');
      }
      const add = form.querySelector('[data-new-type]'), type = form.dataset.type || add.value.trim().toUpperCase();
      if (add && !/^[A-Z0-9][A-Z0-9 .&/+-]{0,39}$/.test(type)) return check(add, 'جۆری کاڵا بە پیتی ئینگلیزی بنووسە.');
      if (add && current.types.some(t => t.item_type === type)) return check(add, 'ئەم جۆرە پێشتر نرخێکی هەیە.');
      const sell = form.querySelector('[data-sell]'), cost = form.querySelector('[data-carrier]');
      const price = rateValue(sell.value), freight = rateValue(cost.value);
      if (price === null) return check(sell, invalid);
      if (freight === null) return check(cost, invalid);
      const condition = add ? {create_only:true} : { expected_price:rateValue(sell.defaultValue), expected_cost:rateValue(cost.defaultValue) };
      save(form, 'save_rate', { item_type:type, sell_usd_per_kg:price, carrier_usd_per_kg:freight, ...condition }, 'نرخ پاشەکەوت کرا');
    });
    route.value = unitRoute(ROUTES[S.origin]?.includes(S.mode) ? S.origin : originsFor(S.mode)[0], S.mode);
    await load(currentRoute());
  }

  async function loadSettings() {
    const L = S.load, R = routeOf(L), u = unitName(R.unit), actor = window.gcStaffIdentity?.id;
    const types = [...new Set([...Object.keys(L.carrier_rates || {}), ...(await typesFor(R.origin, R.mode))])];
    if (S.load !== L || window.gcStaffIdentity?.id !== actor || !view()?.querySelector('[data-work-load]')) return;
    // The translated fallback is a display label, never a carrier to write back.
    const carrier = carrierName(L.carrier_name);
    const m = modal('تێچووی بار و نرخی دۆلار · ' + ltr(L.load_code), '<form data-ls novalidate><div class="form-grid">'
      + '<div class="form-field"><label for="glFx">دینار بۆ 1 دۆلار</label><input id="glFx" class="field" inputmode="decimal" dir="ltr" aria-describedby="glSavedFx" value="' + esc(L.fx_iqd_per_usd) + '">'
      + '<small id="glSavedFx" class="muted" aria-live="polite"></small></div>'
      + '<div class="form-field"><label for="glFinalCost">تێچووی کۆتایی گواستنەوە بە دۆلار</label><input id="glFinalCost" type="number" min="0" step="0.01" max="99999999999" class="field" inputmode="decimal" dir="ltr" value="'+esc(L.final_cost_usd??'')+'"></div>'
      + '<div class="form-field"><label for="glCarrier">ناوی گواستەر</label><input id="glCarrier" class="field" dir="auto" placeholder="تێچوی بار" value="' + esc(carrier === 'تێچوی بار' ? '' : carrier) + '" maxlength="60"></div>'
      + '<div class="form-field"><label for="glNotes">تێبینی بار</label><input id="glNotes" class="field" dir="auto" value="' + esc(L.notes || '') + '" maxlength="2000"></div>'
      + (types.length ? '<details' + (matchMedia('(min-width: 901px)').matches ? ' open' : '') + '><summary>کرێی گواستنەوە بەپێی جۆری کاڵا · <bdi dir="ltr" translate="no">USD/' + u + '</bdi></summary>'
        + '<div class="gl-unit-fields">' + types.map((t, i) => '<div class="form-field">'
          + '<label translate="no" dir="auto" for="glRate' + i + '">' + esc(t) + '</label>'
          + '<input class="field" id="glRate' + i + '" data-cr-type="' + esc(t) + '" inputmode="decimal" dir="ltr" value="' + esc(L.carrier_rates?.[t] ?? '') + '"></div>').join('')
        + '</div></details>' : '')
      + '</div><p role="alert" class="gl-coverage gl-rate-warning" hidden></p><div class="modal-foot"><button class="btn primary" type="submit">پاشەکەوتکردن</button><button class="btn" type="button" data-close>داخستن</button></div></form>');
    const form = m.querySelector('[data-ls]'), save = form.querySelector('[type=submit]'), alert = form.querySelector('[role=alert]');
    bindLoadQuote(form.querySelector('#glFx'), form.querySelector('#glSavedFx'), Number(L.fx_iqd_per_usd), 'نرخی تۆمارکراوی بار');
    // Snapshot actual values, including blanks, before the first edit. Sending
    // untouched prices could overwrite a newer receipt rate from another tab.
    const inputs = [...form.querySelectorAll('input')];
    const original = new Map(inputs.map(x => [x, x.value]));
    const edited = x => x.value !== original.get(x);
    const active = () => m.isConnected && L === S.load && actor === window.gcStaffIdentity?.id;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (save.disabled || !active() || !form.reportValidity()) return;
      const changes = {};
      for (const [key, id] of [['fx_iqd_per_usd','glFx'], ['carrier_name','glCarrier'], ['notes','glNotes']]) {
        const input = form.querySelector('#' + id);
        if (!edited(input)) continue;
        if (id === 'glFx') {
          const value = iqdPerDollar(input.value);
          if (!value) {
            alert.textContent = uiText('نرخی یەک دۆلار بنووسە، وەک 1687.5.');
            alert.hidden = false;
            input.focus();
            return;
          }
          if (Number(value) === Number(L.fx_iqd_per_usd)) continue;
          changes[key] = value;
          changes.expected_fx_iqd_per_usd = Number(L.fx_iqd_per_usd);
        } else changes[key] = input.value;
      }
      const cost = form.querySelector('#glFinalCost');
      if (edited(cost)) changes.final_cost_usd = cost.value.trim() || null;
      // Carrier rates are one replacement map in the API, including deletions.
      const rates = inputs.filter(x => x.hasAttribute('data-cr-type'));
      if (rates.some(edited)) changes.carrier_rates = Object.fromEntries(rates
        .filter(x => x.value.trim()).map(x => [x.dataset.crType, x.value.trim()]));
      if (!Object.keys(changes).length) { closeModal(); return; }
      alert.hidden = true;
      save.disabled = true;
      for (const x of inputs) x.readOnly = true;
      try {
        const receipt = await post('update_load', {id:L.id, ...changes}, actor);
        if (!active()) return;
        if (receipt?.ok !== true || receipt.load?.id !== L.id ||
            (changes.fx_iqd_per_usd && Number(receipt.load.fx_iqd_per_usd) !== Number(changes.fx_iqd_per_usd))) throw new Error('Incomplete receipt');
        closeModal();
        toast('پاشەکەوت کرا');
      } catch (err) {
        if (!active()) return;
        alert.textContent = err.status && err.status < 500 ? kuError(err.message)
          : 'پاشەکەوتکردن پشتڕاست نەکرایەوە. پێش دووبارەکردنەوە نرخەکان بپشکنە.';
        alert.hidden = false;
        alert.scrollIntoView({block:'nearest'});
        return;
      } finally {
        save.disabled = false;
        for (const x of inputs) x.readOnly = false;
      }
      await openLoad(L.id).catch(fail);
    });
  }

  // ---------- export ----------
  // SheetJS is fetched on first use (gcMedia.loadXlsx); null means "fall back to CSV".
  async function excelLib() {
    if (window.XLSX?.utils) return window.XLSX;
    try { return window.gcMedia?.loadXlsx ? await window.gcMedia.loadXlsx() : null; } catch { return null; }
  }

  async function exportLoad(button) {
    const L = S.load, money = S.can.money, operator = window.gcStaffIdentity?.id;
    const R = routeOf(L), byCbm = R.unit === 'cbm', u = unitName(R.unit), place = oName(R.origin);
    const prices = money && loadPrices(L, byCbm);
    const awaitingCharge = money && pricedGroups(S.items, byCbm);
    const hasOrigin = S.items.some(i => lineWeight(i, true) != null);
    const rows = S.items.map((i) => {
      const row = { 'GC': i.gc_code || '', 'ناو': i.customer_label, ['بەرواری ' + place]: (i.dubai_received_dates || []).join(', '), 'جۆر': i.item_type, 'کارتۆن': i.boxes, 'دانە': i.pieces };
      if (byCbm) row.CBM = i.cbm ?? '';
      row['کێش kg'] = i.weight_kg ?? '';
      if (money) {
        const {amount, dinars, cost, profit} = prices(i);
        Object.assign(row, {
          ['$/' + u]: i.rate_usd_per_kg ?? '',
          '$': amount ?? '',
          'IQD': dinars ?? '',
          'تێچوی بار $': cost ?? '',
          'قازانج $': profit ?? '',
          'پارەدان': amount == null ? pendingLabel(i, L) : PAY[i.payment_status]?.[0] || ''
        });
      }
      Object.assign(row, { 'گەیشتنی هەولێر': i.erbil_arrived_at ? String(i.erbil_arrived_at).slice(0, 10) : '', 'شۆفێر': i.delivery_driver || '', 'گەیەندرا': i.delivered_at ? String(i.delivered_at).slice(0, 10) : '', 'تێبینی': i.notes || '' });
      if (hasOrigin) row['کێشی سەرەتایی (kg)'] = lineWeight(i, true) ?? '';
      return row;
    });
    const carrier = carrierName(L.carrier_name);
    const types = (S.summary?.types || []).map((t) => {
      const row = { 'ڕێگا': routeText(R), 'جۆر': t.item_type, 'ڕیز': t.lines, 'کارتۆن': t.boxes };
      if (byCbm) row.CBM = t.unweighed >= t.lines ? '' : t.cbm;
      row['کێش kg'] = (byCbm ? !Number(t.weight_kg) : t.unweighed >= t.lines) ? '' : t.weight_kg;
      if (money) Object.assign(row, { 'پارەی کڕیاران $': awaitingCharge(t) ? '' : t.amount_usd, [carrier + ' $/' + u]: t.carrier_usd_per_kg ?? '', ['تێچووی ' + carrier + ' $']: t.unweighed ? '' : t.carrier_cost_usd ?? '', 'قازانج $': typeMargin(t) ?? '' });
      return row;
    });
    const name = 'load-' + String(L.load_code).replace(/[^\w-]+/g, '_');
    if (button) button.disabled = true;
    let X = null;
    try { X = await excelLib(); } finally { if (button) button.disabled = false; }
    if (operator !== window.gcStaffIdentity?.id || S.load !== L || (money && !S.can?.money) || !button?.isConnected) return;
    if (X) {
      const wb = X.utils.book_new();
      X.utils.book_append_sheet(wb, X.utils.json_to_sheet(rows), 'بار ' + String(L.load_code).slice(0, 20));
      X.utils.book_append_sheet(wb, X.utils.json_to_sheet(types), 'کورتە');
      X.writeFile(wb, name + '.xlsx');
      return;
    }
    const cols = Object.keys(rows[0] || { GC: '' });
    // In CSV a quoted text cell can still be interpreted as a spreadsheet
    // formula. Preserve numeric cells, including legitimate negative margins.
    const cell = value => {
      const raw = String(value ?? '');
      const safe = typeof value === 'string' && /^[\s\u200B-\u200F\u202A-\u202E\u2066-\u2069]*[=+\-@]/.test(raw) ? "'" + raw : raw;
      return '"' + safe.replace(/"/g, '""') + '"';
    };
    const csv = '\uFEFF' + [cols.map(cell).join(','), ...rows.map(r => cols.map(k => cell(r[k])).join(','))].join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = name + '.csv'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  function fail(err) {
    const v = view();
    if (!v) return;
    v.innerHTML = '<div class="empty" role="alert"><strong style="color:var(--red)">کارگۆ نەکرایەوە</strong><div style="margin-top:6px">' + esc(kuError(err?.message)) + '</div><button class="btn" data-retry style="margin-top:10px">↻ دووبارە</button></div>';
    v.querySelector('[data-retry]')?.addEventListener('click', () => render().catch(fail));
  }

  async function render() {
    // Account pages retain an exact register key. A walk-in label can be only digits.
    if (S.page === 'account' && ops()?.account) return ops().account(S.pageArg, null, null, true);
    if (S.page && typeof ops()?.[S.page] === 'function') return ops()[S.page](S.pageArg);
    if (S.want || S.loadId) return openLoad(S.want || S.loadId);
    return renderList();
  }
  window.gcStaffLoadsRender = () => { S.region = null; S.back = null; S.ctx = 'loads'; return render().catch((e) => { fail(e); }); };
  // Where «back» goes from a load or an Erbil page: the section that opened it, else the loads list.
  const goBack = () => (S.back ? Promise.resolve(S.back()) : renderList());
  // One Cargo tab per region (China, Dubai, USA). A refresh keeps an open load or page of the same tab.
  async function renderRegion(origin, { force = false, tab = null } = {}) {
    if (!ROUTES[origin]) throw new Error('Unknown region');
    const keep = force && S.ctx === tab && S.region === origin && !S.back && (S.page || S.loadId);
    if (S.region !== origin) { S.q = ''; S.filter = 'all'; }
    S.region = origin; S.back = null; S.backLabel = ''; S.ctx = tab;
    const stored = (() => { try { return localStorage.getItem('gcLoadsOrigin') === origin ? localStorage.getItem('gcLoadsMode') : null; } catch { return null; } })();
    const mode = [S.modeByRegion[origin], stored].find((m) => ROUTES[origin].includes(m));
    S.mode = mode || ROUTES[origin][0]; S.origin = origin;
    if (keep) return render();
    return renderList();
  }
  // After work in a dialog: the load's page is drawn again only if staff are still on it (or opening it).
  const refreshLoad = (id) => (id && S.want === id ? openLoad(id) : Promise.resolve());
  // Open a load from another section (all loads, Erbil, a warehouse, the manifest); «back» returns there.
  function openLoadFrom(id, back, label) {
    S.back = typeof back === 'function' ? back : null; S.backLabel = label || '';
    S.q = ''; S.filter = 'all';
    return openLoad(id);
  }
  // Shared with gc-cargo-ops-20261212.js (Erbil scan, delivery, accounts, dashboard).
  window.gcCargoKit = Object.freeze({
    originPhase, lineWeight, weightSummary, weightTitle, listWeight, weightGap,
    api, groupPhotos, requestView, intakeCode, post, postCarton, postCartons, loadConflict, approvedCarton, controls, backup, modal, closeModal, toast, departedNote, kuError, esc, ltr, U, num, usd, iqd, bill, day, dispatchTime, fitTables, today, kg, cbm, waHtml, waLink, shareFiles, copy,
    pendingPrice, photoPicker, bindPhotos, ensurePhotos, shrink, routeOf, oName, MODE, routeBadge, statusPill, receiptPanel, receiptShort, payPill, PAY, state: S, view, fail,
    openLoad: (id) => openLoad(id), refreshLoad: (id) => refreshLoad(id), openItem: (id) => itemModal(id), backToLoads: () => goBack(),
    renderRegion, openLoadFrom, rerender: () => render(), opsBar, bindOps, receive: (load) => receiveModal(load), ROUTES, ORIGIN, STATUS,
    typesFor: (origin, mode) => typesFor(origin, mode), suggestCode, allRoutes, routeText,
  });
  window.__gcStaffCargoLoads20261211 = true;
})();
