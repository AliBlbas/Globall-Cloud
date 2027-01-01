/* Staff workspace. Enhance the verified shell only. The existing controller owns
   authentication, navigation, permissions, load details and every write. */
(() => {
  'use strict';
  const labels = {
    find: ['گەڕان بەدوای بەش یان کۆدی بار', 'ابحث عن قسم أو رمز شحنة', 'Search sections or load codes'],
    search: ['گەڕان', 'بحث', 'Search'],
    stockFind: ['گەڕان لە کۆگا','بحث في المخزون','Find in stock'],
    stockInput: ['تراکینگ، GC، بار یان بەش','تتبع، GC، شحنة أو قسم','Tracking, GC, load or section'],
    stockHint: ['تراکینگ یان کۆدی GC','رقم التتبع أو رمز GC','Tracking number or GC code'],
    stockEmpty: ['لەم کۆگایانەدا کاڵای بەردەست بەو کۆدە نەدۆزرایەوە.','لا توجد بضاعة متاحة بهذا الرمز في مستودعاتك.','No matching stock in your warehouses.'],
    stockError: ['شوێنی کاڵا پشتڕاست نەکرایەوە. دووبارە هەوڵ بدە.','تعذر التحقق من مكان البضاعة. أعد المحاولة.','Could not verify the location. Try again.'],
    stockOnly: ['تەنها گەڕانە. هیچ سکانێک تۆمار ناکرێت.','للبحث فقط. لا يتم تسجيل أي مسح.','Lookup only. Scans are not recorded.'],
    stockPacked: ['لەناو ئەم کارتۆنەدایە','داخل هذا الكرتون','Inside this carton'],
    stockSearching: ['لە کۆگا دەگەڕێم…','جارٍ البحث في المخزون…','Checking stock…'],
    stockCamera: ['سکان','مسح','Scan'],
    dubaiScan: ['دەستپێکردنی سکانی دوبەی','بدء مسح دبي','Start Dubai scan'],
    dubaiShort: ['سکانی دوبەی','مسح دبي','Dubai scan'],
    erbilScan: ['سکانی هەولێر','مسح أربيل','Erbil scan'],
    stockCameraError: ['کامێرا نەکرایەوە. کۆدەکە بنووسە.','تعذر فتح الكاميرا. اكتب الرمز.','Camera unavailable. Type the code.'],
    stockBin: ['ڕەف','الرف','Bin'],
    stockNoBin: ['ڕەف دیاری نەکراوە','لم يُحدّد رف','No bin assigned'],
    stockHold: ['ڕاگیراو','موقوف','On hold'],
    stockDamage: ['زیان‌لێکەوتوو','متضرر','Damaged'],
    stockNext: ['دواتر','التالي','Next'],
    stockPrev: ['پێشوو','السابق','Previous'],
    findShort: ['گەڕان بەدوای بەش و بار','ابحث عن قسم أو شحنة','Find loads or tabs'],
    options: ['هەڵبژاردەی زیاتر','خيارات إضافية','More options'],
    filters: ['پاڵاوتن','تصفية','Filters'],
    dashboard: ['بەشەکانی داشبۆرد','أقسام لوحة التحكم','Dashboard sections'],
    brief: ['پوختە','ملخّص','Overview'],
    follow: ['بەدواداچوون','متابعة','Follow-up'],
    reports: ['ڕاپۆرت','التقارير','Reports'],
    moreTools: ['ڕاپۆرت و ئامرازەکان','التقارير والأدوات','Reports & tools'],
    tools: ['ئامرازەکان', 'الأدوات', 'Tools'],
    sections: ['بەشەکان', 'الأقسام', 'Sections'],
    close: ['داخستن', 'إغلاق', 'Close'],
    clear: ['لابردنی پاڵاوتن', 'إلغاء التصفية', 'Clear filters'],
    noMatch: ['هیچ ئەنجامێک نەدۆزرایەوە.', 'لم يتم العثور على نتائج.', 'No results found.'],
    manifest: ['مانیفێست','بيان الشحن','Manifest'],
    action: ['کار هەیە بۆ بەدواداچوون','مسائل تحتاج إلى متابعة','Items to follow up'],
    review: ['پشکنین','مراجعة','Review'],
    operations: ['کۆگا و کارەکان','المستودع والمهام','Warehouse & tasks'],
    delivery: ['گەیاندن و کڕیاران','التوصيل والعملاء','Delivery & customers'],
    management: ['بەڕێوەبردن','الإدارة','Management'],
    office: ['ئامرازەکانی ستاف','أدوات الموظفين','Staff tools'],
    cargo: ['بارەکانی کارگۆ', 'شحنات البضائع', 'Cargo loads'],
    hello: ['بەخێربێیت', 'أهلًا', 'Welcome'],
    loads: ['بینینی بارەکان', 'عرض الشحنات', 'View loads'],
    depot: ['کۆگاکان', 'المستودعات', 'Warehouses'],
    alerts: ['ئاگادارییەکان', 'التنبيهات', 'Alerts'],
    unreadAlerts: ['نەخوێندراوە','غير مقروءة','Unread'],
    importantAlerts: ['گرنگ','مهمة','Priority'],
    alertsUnknown: ['ژمارەی تازە پشتڕاست نەکرایەوە','تعذّر التحقق من العدد الحالي','Count unavailable'],
    today: ['کاتی هەولێر', 'توقيت أربيل', 'Erbil time'],
    dubai: ['دوبەی', 'دبي', 'Dubai'],
    china: ['چین', 'الصين', 'China'],
    usa: ['ئەمریکا', 'أمريكا', 'USA'],
    erbil: ['هەولێر', 'أربيل', 'Erbil'],
    mode: ['شێوازی گواستنەوە', 'طرق النقل', 'Transport modes'],
    land: ['وشکانی', 'برّي', 'Land'],
    air: ['ئاسمانی', 'جوّي', 'Air'],
    sea: ['دەریایی', 'بحري', 'Sea'],
    other: ['هی تر', 'أخرى', 'Other'],
    receiving: ['لە وەرگرتندا', 'قيد الاستلام', 'Receiving'],
    shipped: ['لە ڕێگادا', 'في الطريق', 'In transit'],
    arrived: ['گەیشتووەتە هەولێر', 'وصلت إلى أربيل', 'In Erbil'],
    closed: ['داخراو', 'مغلقة', 'Closed'],
    waiting: ['چاوەڕێی کێشان', 'بانتظار الوزن', 'Awaiting weight'],
    ready: ['ئامادەی گەیاندن', 'جاهزة للتسليم', 'Ready to deliver'],
    rows: ['ڕیزی کاڵا', 'بنود بضائع', 'Item rows'],
    unit: ['بار', 'شحنات', 'Loads'],
    boxes: ['کارتۆن', 'كراتين', 'Cartons'],
    people: ['کڕیار', 'عملاء', 'Customers'],
    active: ['باری چالاک', 'شحنات نشطة', 'Active loads'],
    activeList: ['بارە چالاکەکان', 'الشحنات النشطة', 'Active loads'],
    inScope: ['لە نێو نوێترین 200 باردا', 'ضمن آخر 200 شحنة', 'Within the latest 200 loads'],
    seeMore: ['زیاتر پیشان بدە', 'عرض المزيد', 'Show more'],
    seeLess: ['کەمتر پیشان بدە', 'عرض أقل', 'Show less'],
    none: ['ئێستا هیچ بارێکی چالاک نییە.', 'لا توجد شحنات نشطة حاليًا.', 'No active loads right now.'],
    empty: ['هیچ بارێک بەم هەڵبژاردنە نییە.', 'لا توجد شحنات مطابقة.', 'No loads match this filter.'],
    error: ['لیستی بارەکان بار نەبوو.', 'تعذّر تحميل الشحنات.', 'Could not load cargo.'],
    retry: ['دووبارە هەوڵ بدە', 'إعادة المحاولة', 'Try again'],
    loading: ['بارەکان بار دەکرێن…', 'جارٍ تحميل الشحنات…', 'Loading cargo…'],
    choose: ['کارەکانی لقەکان', 'عمليات الفروع', 'Branch operations'],
    directRegistration: ['لە هەولێر تۆمار کراوە', 'سُجّلت في أربيل', 'Registered in Erbil'],
    dispatch: ['بەڕێکرا', 'أُرسلت', 'Dispatched'],
    assistant: ['یاریدەدەری ستاف', 'مساعد الموظفين', 'Staff assistant'],
  };
  const lang = () => window.GCLocale?.lang || document.documentElement.lang || 'ckb';
  const t = key => labels[key]?.[({ ckb:0, ar:1, en:2 })[lang()] ?? 0] || '';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
  })[c]);
  const unitText = (key,n) => {
    if (lang()==='en') return n===1 ? t(key).slice(0,-1) : t(key);
    if (lang()==='ar' && n===1) return {unit:'شحنة',people:'عميل',boxes:'كرتون',rows:'بند',active:'شحنة نشطة'}[key] || t(key);
    return t(key);
  };
  const count = n => n == null ? '—' : n.toLocaleString('en-US');
  const paths = {
    more:'M4 12a1 1 0 1 0 2 0 1 1 0 0 0-2 0ZM11 12a1 1 0 1 0 2 0 1 1 0 0 0-2 0ZM18 12a1 1 0 1 0 2 0 1 1 0 0 0-2 0Z',
    grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
    tasks:'m3 6 2 2 4-4M12 6h9M3 16l2 2 4-4m3 2h9',
    chart:'M3 3v18h18M8 16v-4m5 4V6m5 10V9',
    sliders:'M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Zm7 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z',
    search:'M19 10.5a8 8 0 1 1-16 0 8 8 0 0 1 16 0ZM17 16.5 22 21.5',
    scan:'M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5M6 8v8m4-8v8m3-8v8m4-8v8',
    bell:'M18.5 10a6.5 6.5 0 0 0-13 0C5.5 15 3 15 3 17h18c0-2-2.5-2-2.5-7ZM10 20a2.4 2.4 0 0 0 4 0M12 2v1',
    close:'m6 6 12 12M18 6 6 18',
    cargo:'M12 2 2.8 7v10l9.2 5 9.2-5V7ZM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5',
    depot:'M2.5 21V8L12 3l9.5 5v13Zm4.5 0V11h10v10M7 14.5h10M7 18h10',
    next:'m9 5 7 7-7 7',
    arrow:'M3 12h17m-6-6 6 6-6 6',
    air:'m21 3-2 .25-5.5 5.5-9.2-2L2 9l8 4-4.5 4.5-3-.25-.75 1 4 1.95L7.6 23l1.2-1-.3-3.2 4.6-4.6 4.2 7.4 2.05-2.25-2.1-8.75 4-4L22 4Z',
    land:'M2 17V5h12v12h-4m-5 0H2m12-9h4l4 5v4h-2m-4 0h-2M10 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Zm10 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
    sea:'M3 18l-1-5 10-4 10 4-1 5M5 11V6h14v5M9 6V3h6v3M12 9v8M2 21q3 0 5-2 5 4 10 0 2 2 5 2',
    waiting:'M4 4h16q2 0 2 2l-2 14H4L2 6q0-2 2-2ZM7 9q5-4 10 0M12 13l2-4',
    ready:'M21 11a9 9 0 1 1-5-7M8 11l4 4L22 4',
    spark:'M10 4c1 6 2 7 8 8-6 1-7 2-8 8-1-6-2-7-8-8 6-1 7-2 8-8ZM19 2v6m-3-3h6',
    refresh:'M20.5 10A8.5 8.5 0 1 0 19 17M21 4v6h-6',
    person:'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21q0-6 8-6t8 6',
    time:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2',
    logout:'M11 4H4v16h7m-1-8h12m-5-5 5 5-5 5',
  };
  const icon = name => `<svg class="ws-icon ws-icon-${name}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name] || paths.cargo}"/></svg>`;

  // Only the fields actually displayed are retained. Money, notes and customer
  // information never enter the index. Missing data is not a zero.
  const field = v => v != null && v !== '' && Number.isSafeInteger(+v) && +v >= 0 ? +v : null;
  const diff = (a,b) => a === null || b === null ? null : Math.max(0, a-b);
  const states = ['shipped', 'receiving', 'arrived', 'closed'];
  const modes = ['air','land','sea'];
  const places = ['dubai','china','usa','erbil'];
  function cargoRow(row) {
    if (!row?.id || !row.load_code || !states.includes(row.status)) throw new Error('Incomplete load');
    const arrived = field(row.arrived_lines);
    const ready = field(row.ready_lines), remaining = diff(arrived,field(row.delivered_lines));
    return {
      id:String(row.id), code:String(row.load_code), status:row.status,
      origin:places.includes(row.origin) ? row.origin : 'other',
      mode:modes.includes(row.mode) ? row.mode : 'other',
      date:row.shipped_at || null, direct:row.registered_in_erbil === true,
      boxes:field(row.boxes), people:field(row.customers),
      waiting:diff(field(row.lines),arrived),
      ready:remaining != null && ready != null && ready <= remaining ? ready : null,
    };
  }
  const total = (rows,key) => rows.some(r=>r[key] == null) ? null : rows.reduce((a,r)=>a+r[key],0);
  const route = row => `<bdi>${t(row.origin)}</bdi>${icon('arrow')}<bdi>${t('erbil')}</bdi>`;
  const dateText = (d,day=false) => {
    if (!d || !Number.isFinite(+new Date(d))) return '';
    const opts = {timeZone:'Asia/Baghdad', numberingSystem:'latn', month:'short', day:'numeric',
      hour:'2-digit', minute:'2-digit', hourCycle:'h23', ...(day ? {weekday:'long',year:'numeric'} : {})};
    if (lang()==='ckb') {
      // Chrome does not ship Sorani month names. Keep dispatch times in Erbil.
      const months=['کانوونی دووەم','شوبات','ئازار','نیسان','ئایار','حوزەیران','تەمووز','ئاب','ئەیلوول','تشرینی یەکەم','تشرینی دووەم','کانوونی یەکەم'];
      const f=new Intl.DateTimeFormat('en-GB',{...opts,month:'numeric'});
      const p=Object.fromEntries(f.formatToParts(new Date(d)).map(x=>[x.type,x.value]));
      return `\u200f${Number(p.day)} ${months[Number(p.month)-1]}${day?' '+p.year:''} · ${p.hour}:${p.minute}`;
    }
    return new Intl.DateTimeFormat(lang(),opts).format(new Date(d));
  };
  const matches = (actor,el) => actor && actor === window.gcStaffIdentity && el?.isConnected;

  // Route into the existing load reader with its own guards, edit permissions
  // and Back handler. Do not let a slow result replace a different tab.
  async function openLoad(row,actor) {
    const view = document.querySelector('#view');
    if (!matches(actor,view)) return;
    await window.gcStaffLoadTab('shipments');
    const kit = window.gcCargoKit;
    if (!kit || !matches(actor,view) || !view.querySelector('[data-place]') || view.dataset.gcView !== 'shipments') return;
    try {
      await kit.openLoadFrom(row.id,()=>window.gcStaffLoadTab('shipments'),t('loads'));
    } catch (error) {
      if (matches(actor,view) && view.dataset.gcView === 'shipments') kit.fail(error);
    }
  }
  const metrics = [
    ['receiving','depot','unit'], ['shipped','land','unit'],
    ['waiting','waiting','rows'], ['ready','ready','rows']
  ];
  const byStatus = (row,status) => !status || (status === 'waiting' || status === 'ready'
    ? row.status === 'arrived' && row[status] > 0 : row.status === status);
  function statsMarkup(active,selected) {
    return metrics.map(([key,glyph,unit])=>{
      const rows = active?.filter(row=>row.status === (unit === 'unit' ? key : 'arrived'));
      const value = !rows ? null : unit === 'unit' ? rows.length : total(rows,key);
      return `<button type="button" class="ws-stat" data-ws-filter="${key}" aria-pressed="${key===selected}" aria-controls="wsList" ${value==null?'disabled':''}>
        <span class="ws-mark">${icon(glyph)}</span>
        <span class="ws-stat-label">${t(key)}</span>
        <span class="ws-value"><bdi dir="ltr">${count(value)}</bdi><small>${unitText(unit,value)}</small></span>
      </button>`;
    }).join('');
  }

  function chartMarkup(active,selected) {
    const breakdown = [...modes, ...(active.some(row=>row.mode==='other') ? ['other']:[])];
    let offset = 0;
    const groups = breakdown.map(mode=>{
      const size = active.filter(row=>row.mode===mode).length;
      const share = active.length ? 100 * size / active.length : 0;
      const at = offset;
      offset += share;
      return { mode, size, share, at };
    });
    const arcs = groups.filter(x=>x.size).map(({mode,share,at})=>{
      // A small separator is drawn inside the slice, even for very small fleets.
      const gap = share===100 ? 0 : Math.min(1.25, share/3);
      return `<circle class="ws-${mode}" cx="60" cy="60" r="51" pathLength="100" stroke="currentColor" stroke-dasharray="${share-gap} ${100-share+gap}" stroke-dashoffset="${-at}" />`;
    }).join('');
    return `<section class="ws-modes ws-panel" aria-labelledby="wsModes">
      <h2 id="wsModes">${t('mode')}</h2>
      <div class="ws-modes-body">
        <div class="ws-donut">
          <svg viewBox="0 0 120 120" fill="none" stroke-width="13" aria-hidden="true">
            <circle cx="60" cy="60" r="51" stroke="var(--ws-track)"/>${arcs}
          </svg>
          <div><bdi>${count(active.length)}</bdi><span>${unitText('active',active.length)}</span></div>
        </div>
        <div class="ws-legend">${groups.map(({mode,size})=>
          `<button type="button" class="ws-${mode}" data-ws-mode="${mode}" aria-pressed="${selected===mode}" aria-controls="wsList">
            <i></i>${icon(mode)}<span>${t(mode)}</span><bdi>${count(size)}</bdi>
          </button>`).join('')}
        </div>
      </div>
    </section>`;
  }
  function rowMarkup(row,index,filter) {
    const stamp = dateText(row.date);
    const pending=filter==='waiting'||filter==='ready';
    const key=pending?filter:'boxes', quantity=pending?'rows':'boxes';
    return `<button type="button" class="ws-row" data-ws-row="${index}">
      <span class="ws-mark ws-${row.mode}" title="${t(row.mode)}">${icon(row.mode)}<span class="ws-sr">${t(row.mode)}</span></span>
      <span class="ws-route"><bdi class="ws-code" dir="ltr">${esc(row.code)}</bdi>
        <span>${route(row)}</span>
      </span>
      <span class="ws-pieces"><span><bdi>${count(row[key])}</bdi> ${unitText(quantity,row[key])}</span>
        <small><bdi>${count(row.people)}</bdi> ${unitText('people',row.people)}</small></span>
      <span class="ws-state">
        <span class="ws-badge ws-${row.status}">${t(row.status)}</span>
        ${stamp?`<small title="${t('dispatch')} · ${t('today')}"><span class="ws-sr">${t('dispatch')} </span><bdi>${esc(stamp)}</bdi></small>`:row.direct?`<small>${t('directRegistration')}</small>`:''}
      </span>
      ${icon('next')}
    </button>`;
  }
  function cargoBoard(host,actor,read) {
    let rows, failed=false, status='', mode='', limit=4, shown=[], more=false;
    const current = () => matches(actor,host);
    const paint = () => {
      if (!current()) return;
      const active = rows?.filter(row=>row.status!=='closed').sort((a,b)=>states.indexOf(a.status)-states.indexOf(b.status));
      const filtered = active?.filter(row=>byStatus(row,status) && (!mode || mode===row.mode)) || [];
      shown = filtered.slice(0,limit);
      more = filtered.length > shown.length;
      const filters = [status,mode].filter(Boolean);
      const listTitle = filters.length ? filters.map(t).join(' · ') : t('activeList');
      const message = failed ? `<div class="ws-message" role="alert">${t('error')} <button type="button" data-ws-retry>${icon('refresh')}${t('retry')}</button></div>` :
        `<div class="ws-message" role="status">${t('loading')}</div>`;
      host.setAttribute('aria-busy', String(!rows && !failed));
      const scan=rows?.canScanDubai || rows?.canScanErbil ? `<div class="ws-dubai">
        ${rows.canScanDubai?`<button type="button" data-ws-dubai>${icon('scan')}${t(rows.canScanErbil?'dubaiShort':'dubaiScan')}</button>`:''}
        ${rows.canScanErbil?`<button type="button" data-ws-erbil>${icon('scan')}${t('erbilScan')}</button>`:''}
        ${window.gcScanJournal?`<button type="button" data-op="pending" data-pending-count="0">${esc(window.gcScanJournal.heading())}</button>`:''}
      </div>` : '';
      host.innerHTML = scan+`<div class="ws-stats">${statsMarkup(active,status)}</div>
        ${rows?.limited?`<p class="ws-limit">${t('inScope')}</p>`:''}
        ${!rows ? message : `<div class="ws-focus">
          <section class="ws-list ws-panel" id="wsList" aria-labelledby="wsListName">
            <div class="ws-panel-head">
              <h2 id="wsListName" aria-live="polite" aria-atomic="true">${listTitle} <bdi>${count(filtered.length)}</bdi></h2>
              ${filters.length ? `<button type="button" data-ws-clear>${t('clear')}${icon('close')}</button>` :
                `<span class="ws-start"><button type="button" data-ws-go="shipments">${t('loads')}${icon('arrow')}</button></span>`}
            </div>
            ${shown.map((row,i)=>rowMarkup(row,i,status)).join('')||`<div class="ws-empty">${icon('cargo')}${t(filters.length?'empty':'none')}</div>`}
            ${filtered.length>4 ? `<button type="button" class="ws-more" data-ws-more>${t(filtered.length>limit?'seeMore':'seeLess')}</button>` : ''}
          </section>
          ${chartMarkup(active,mode)}
        </div>`}`;
      if (scan) window.gcScanJournal?.refresh();
    };
    async function update() {
      failed=false;
      paint();
      try {
        rows = await read();
      } catch {
        failed=true;
      }
      paint();
    }
    host.addEventListener('click',event=>{
      const hit = event.target.closest('button')?.dataset;
      if (!hit || !current()) return;
      if (hit.op==='pending') return void window.gcScanJournal?.show();
      if ('wsDubai' in hit || 'wsErbil' in hit) {
        // Let the destination refresh capabilities before opening its scanner.
        const erbil='wsErbil' in hit, tab=erbil?'loads-erbil':'loads-dubai';
        const view=host.closest('#view'), button=event.target.closest('button');
        if (button.disabled) return;
        button.disabled=true;
        void window.gcStaffLoadTab(tab).then(opened=>{
          if (opened && matches(actor,view) && view.dataset.gcView===tab) {
            view.querySelector(erbil?'[data-start-erbil]':'[data-start-dubai]')?.click();
          }
        }).finally(()=>{button.disabled=false;});
        return;
      }
      if ('wsRow' in hit) return void openLoad(shown[+hit.wsRow],actor);
      if ('wsRetry' in hit) return void update();
      let focus = '';
      if (hit.wsFilter) {
        status = status===hit.wsFilter ? '' : hit.wsFilter;
        mode = '';
        focus = `[data-ws-filter="${hit.wsFilter}"]`;
      } else if (hit.wsMode) {
        mode = mode===hit.wsMode ? '' : hit.wsMode;
        status = '';
        focus = `[data-ws-mode="${hit.wsMode}"]`;
      } else if ('wsClear' in hit) {
        focus = status ? `[data-ws-filter="${status}"]` : `[data-ws-mode="${mode}"]`;
        status=mode='';
      } else if ('wsMore' in hit) {
        limit = more ? limit+8 : 4;
        focus = '[data-ws-more]';
      } else return;
      if (!('wsMore' in hit)) limit=4;
      paint();
      host.querySelector(focus)?.focus({preventScroll:true});
      const list=host.querySelector('#wsList');
      if (list && (hit.wsFilter || hit.wsMode || ('wsMore' in hit && limit === 4))) {
        const bounds=list.getBoundingClientRect();
        if (bounds.top<0 || bounds.top>innerHeight-250) list.scrollIntoView({block:'start'});
      }
    });
    void update();
    return paint;
  }
  function normalize(text) {
    return String(text).normalize('NFKC').toLowerCase().replace(/[يى]/g,'ی').replace(/ك/g,'ک')
      .replace(/[أإآ]/g,'ا').replace(/[٠-٩۰-۹]/g,ch=>String(ch.charCodeAt(0)&15)).replace(/[-_\s\u200b-\u200f]/g,'');
  }

  function stockCode(value) {
    if (/[\r\n]/.test(value) || value.length>90) return '';
    const code=value.normalize('NFKC').toUpperCase().replace(/[٠-٩۰-۹]/g,d=>String(d.charCodeAt(0)&15))
      .replace(/[\s\u200b-\u200f\u202a-\u202e\u2060-\u2069]/g,'');
    const gc=/^GC[-_]?0*([1-9]\d{0,7})$/.exec(code);
    return gc ? 'GC-'+gc[1] : /^[A-Z0-9][A-Z0-9._/-]{3,59}$/.test(code) ? code : '';
  }
  // Keep locations out of the shared dashboard index. A lookup is explicit,
  // read-only and belongs to just this input, staff identity and open dialog.
  function stockFinder(dialog,actor,input,results,render,close) {
    if (!['super_admin','admin','warehouse','operations','warehouse_uae','warehouse_china','warehouse_erbil'].includes(actor.role)
        || !window.gcCargoKit?.post || !window.GCTools?.open) return;
    const tools=document.createElement('div');
    tools.className='ws-stock-tools';
    tools.innerHTML='<button type="button" data-ws-stock>'+icon('depot')+'<span>'+t('stockFind')+'</span></button>'+
      '<button type="button" data-ws-camera>'+icon('scan')+'<span>'+t('stockCamera')+'</span></button>';
    results.before(tools);
    input.placeholder=t('stockInput');
    input.setAttribute('aria-label',t('stockInput'));
    const find=tools.querySelector('[data-ws-stock]'),scan=tools.querySelector('[data-ws-camera]');
    const current=()=>matches(actor,dialog)&&dialog.open;
    let ticket=0, data=null, busy=false, camera=null, starting=false, note='', active=false;
    function clear(){
      ticket++;data=null;busy=false;note='';active=false;
    }
    function draw(){
      const code=stockCode(input.value);
      find.disabled=(!!input.value.trim()&&!code)||busy;
      if(!active)return false;
      const message=key=>'<p role="status">'+t(key)+'</p>';
      results.scrollTop=0;
      if(note||busy||!data){
        results.innerHTML=message(note||'stockSearching');
        return true;
      }
      const move=(n,k)=>'<button type="button" data-ws-stock-page="'+n+'">'+t(k)+'</button>';
      const status=data.packed?'stockPacked':data.units.length?'stockOnly':'stockEmpty';
      results.innerHTML=message(status)+data.units.map((row,i)=>{
        const flag=row.condition==='damage'?'stockDamage':row.condition==='hold'?'stockHold':'';
        const parts=[t(row.depot==='hawler'?'erbil':row.depot),row.gc,row.load].filter(Boolean);
        const bin=row.bin?t('stockBin')+' '+row.bin:t('stockNoBin');
        return '<button type="button" data-ws-unit="'+i+'">'+icon('cargo')+
          '<span><bdi dir="ltr">'+esc(row.tracking)+'</bdi><small>'+parts.map(x=>'<bdi>'+esc(x)+'</bdi>').join(' · ')+
          '</small><strong>'+esc(bin)+'</strong>'+(flag?'<b class="ws-stock-flag">'+t(flag)+'</b>':'')+
          '</span>'+icon('next')+'</button>';
      }).join('')+(data.page?move(data.page-1,'stockPrev'):'')+(data.more?move(data.page+1,'stockNext'):'');
      return true;
    }
    async function search(page=0){
      if(!current()||busy)return;
      const code=stockCode(input.value), id=++ticket;
      active=true;data=null;note='';
      if(!code){note='stockHint';render();input.focus();return}
      busy=true;render();
      try {
        const r=await window.gcCargoKit.post('locate_stock',{code,page},actor.id);
        if(!current()||id!==ticket)return;
        if(r?.ok!==true || r.code!==code || r.page!==page || !Array.isArray(r.units) || r.units.length>12 ||
            typeof r.more!=='boolean' || typeof r.packed!=='boolean' ||
            r.units.some(x=>!x?.id || !x.tracking || !x.load || !['dubai','china','usa','hawler'].includes(x.depot) ||
              !['carrier','sticker'].includes(x.kind) || (r.packed ? x.kind!=='sticker' : x.tracking!==code&&x.gc!==code)))
          throw Error('Incomplete stock response');
        data=r;
      }catch{
        if(current()&&id===ticket)note='stockError';
      }finally{
        if(current()&&id===ticket){
          busy=false;render();
          if(document.activeElement===input)input.select();
        }
      }
    }
    find.onclick=()=>search();
    // Only treat Tab as a scanner suffix after a burst of printable keys.
    // A person tabbing through the dialog retains normal keyboard navigation.
    let lastKey=-Infinity,burst=0;
    input.addEventListener('keydown',event=>{
      const gap=event.timeStamp-lastKey;
      if(event.isComposing||event.ctrlKey||event.metaKey||event.altKey){burst=0;return}
      if(event.key.length===1){
        burst=gap<90?burst+1:1;
        lastKey=event.timeStamp;
        return;
      }
      if(event.key==='Tab'&&!event.shiftKey&&burst>=4&&gap<100&&stockCode(input.value)){
        event.preventDefault();void search();
      }
      if(event.key!=='Shift')burst=0;
    });
    input.addEventListener('paste',event=>{
      if(!/[\r\n]/.test(event.clipboardData?.getData('text/plain')?.trim()||''))return;
      event.preventDefault();clear();input.value='';active=true;note='stockHint';render();
    });
    results.addEventListener('click',event=>{
      if(!current()||!data||data.code!==stockCode(input.value))return;
      const button=event.target.closest('button');
      if(!button)return;
      if(button.hasAttribute('data-ws-stock-page'))return void search(Number(button.dataset.wsStockPage));
      const row=data.units[Number(button.dataset.wsUnit)];
      if(!row)return;
      close();
      // Stock detail verifies that the unit is still at the selected depot.
      window.GCTools.open('inventory',{tab:'unit',kind:row.kind,depot:row.depot,parcel:row.id});
    });
    scan.onclick=async()=>{
      if(!current()||camera||starting)return;
      clear();render();starting=true;scan.disabled=true;
      try{
        const cam=await window.gcLabelReader.live({host:dialog,title:t('stockFind'),hint:t('stockHint'),parcels:true,
          onCode:code=>{
            if(!current()||!camera||!stockCode(code))return 'retry';
            camera.stop();
            input.value=stockCode(code);
            void search();
            return true;
          },
          onClose:()=>{camera=null;if(current())scan.focus({preventScroll:true})}
        });
        if(current()){camera=cam;cam.el.querySelector('.gc-lr-done')?.focus({preventScroll:true})}
        else cam.stop();
      }catch{
        if(current()){active=true;note='stockCameraError';render();input.focus()}
      }finally{starting=false;scan.disabled=false}
    };
    dialog.addEventListener('close',()=>{clear();camera?.stop()},{once:true});
    return {clear,draw,search,active:()=>active,stop:()=>{if(!camera)return false;camera.stop();return true}};
  }

  // Search the actual controls of this session, including dynamically mounted
  // tools. Keyboard activation uses exactly the same handlers as a tap.
  function finder(shell,actor,read,trigger) {
    const dialog = document.createElement('dialog');
    dialog.className = 'ws-finder';
    dialog.setAttribute('translate','no');
    dialog.setAttribute('aria-label',t('search'));
    dialog.innerHTML = `<div class="ws-find-head">${icon('search')}
      <input type="search" maxlength="90" autocomplete="off" enterkeyhint="search" spellcheck="false" autofocus aria-label="${t('find')}" placeholder="${t('find')}">
      <button type="button" data-ws-close aria-label="${t('close')}">${icon('close')}</button>
    </div><div class="ws-results"></div>`;
    const input = dialog.querySelector('input');
    const results = dialog.querySelector('.ws-results');
    let rows, fetching=false, failed=false, actions=[];
    const stock=stockFinder(dialog,actor,input,results,render,close);
    function close() {
      dialog.close();
      dialog.remove();
    }
    function run(index) {
      const action = actions[index];
      if (!action || !matches(actor,shell)) return;
      close();
      action();
    }
    function render() {
      if (!matches(actor,dialog) || !dialog.open) return;
      const q = normalize(input.value);
      actions = [];
      if(stock?.draw())return;
      const result = (name,subtitle,glyph,go) =>
        `<button type="button" data-ws-result="${actions.push(go)-1}">${icon(glyph)}
        <span><bdi>${esc(name)}</bdi>${subtitle?`<small>${esc(subtitle)}</small>`:''}</span>${icon('next')}</button>`;
      const group = (key,entries) => entries ? `<h3>${t(key)}</h3>${entries}` : '';
      let html = '';
      if (q) {
        if (!rows && !fetching && !failed) {
          fetching = true;
          read().then(data=>{ rows=data; }).catch(()=>{ failed=true; }).finally(()=>{ fetching=false;render(); });
        }
        const found = rows?.filter(row=>normalize(row.code).includes(q)) || [];
        found.sort((a,b)=>Number(normalize(b.code)===q)-Number(normalize(a.code)===q));
        if (rows?.limited) html += `<p class="ws-limit">${t('inScope')}</p>`;
        html += group('cargo',found.map(row=>result(row.code, [t(row.origin),t(row.mode),t(row.status)].join(' · '),row.mode,()=>openLoad(row,actor))).join(''));
      }
      const controls = (selector,glyph) => [...shell.querySelectorAll(selector)].map(el=>{
        if (el.disabled || el.hidden || getComputedStyle(el).display==='none') return '';
        const label = (el.querySelector(':scope > span:nth-child(2)') || el).textContent.trim();
        if (!label || !normalize(label+' '+(el.dataset.tab || '')).includes(q)) return '';
        return result(label,'',glyph,()=>{ if (el.isConnected) el.click(); });
      }).join('');
      html += group('sections',controls('.gc-side .nav-btn[data-tab]','depot'));
      html += group('tools',controls('#view [data-biz-tools] button, #view .tower-hero-actions button:not([data-jump])','spark'));
      const note = q && (fetching || failed) ? t(failed?'error':'loading') : (!actions.length ? t('noMatch') : '');
      results.innerHTML = html+(note ? `<p role="status">${note}</p>` : '');
    }
    dialog.addEventListener('click',event=>{
      const hit = event.target.closest('[data-ws-result]');
      if (hit) run(+hit.dataset.wsResult);
      else if (event.target===dialog || event.target.closest('[data-ws-close]')) close();
    });
    dialog.addEventListener('keydown',event=>{
      if (event.isComposing) return;
      if (event.key==='Escape') {
        event.preventDefault();
        event.stopPropagation();
        if(stock?.stop())return;
        close();
        return;
      }
      if (event.key==='Enter' && event.target===input) {
        event.preventDefault();
        const code=stockCode(input.value);
        if(stock&&code&&(stock.active()||(/\d/.test(code)&&!rows?.some(r=>normalize(r.code)===normalize(code))))){
          void stock.search();return;
        }
        // Enter never opens an unrelated tab while the matching load is pending.
        if (input.value.trim() && !fetching) run(0);
      }
      if (!['ArrowDown','ArrowUp'].includes(event.key)) return;
      event.preventDefault();
      const entries = [input,...results.querySelectorAll('button')];
      const at = Math.max(0,entries.indexOf(document.activeElement));
      entries[(at+(event.key==='ArrowDown'?1:-1)+entries.length)%entries.length].focus();
    });
    input.addEventListener('input',()=>{stock?.clear();render()});
    dialog.addEventListener('close',()=>{
      dialog.remove();
      if (trigger.isConnected && document.activeElement===document.body) trigger.focus({preventScroll:true});
    },{once:true});
    shell.append(dialog);
    dialog.showModal();
    render();
    input.focus();
  }

  function banner(hero,actor,stamp) {
    const name=(actor.fullName||'').trim().split(/\s+/)[0];
    hero.setAttribute('translate','no');
    hero.innerHTML = `<div class="ws-welcome">
      <div class="ws-stamp tower-meta-date">${icon('time')}<bdi dir="${lang()==='en'?'ltr':'rtl'}">${esc(dateText(stamp,true))}</bdi><span> · ${t('today')}</span></div>
      <h1>${t('hello')}${name?(lang()==='en'?', ':'، ')+`<bdi>${esc(name)}</bdi>`:''}</h1>
    </div>`;
  }

  function branchCards(hub,rows) {
    const warehouse = hub.classList.contains('gcs-warehouse-hub');
    const heading = hub.querySelector('h1');
    if (!warehouse && heading) {
      heading.setAttribute('translate','no');
      heading.textContent=t('choose');
    }
    for (const btn of hub.querySelectorAll('[data-place],[data-warehouse-place],[data-warehouse-origin]')) {
      const key = btn.dataset.place || btn.dataset.warehousePlace || btn.dataset.warehouseOrigin;
      if (!places.includes(key)) continue;
      const routesByOrigin = window.gcCargoKit?.ROUTES || {};
      const available = key==='erbil' ? [...new Set(Object.values(routesByOrigin).flat())] : routesByOrigin[key] || [];
      const routes = available.filter(mode=>modes.includes(mode));
      const loads = rows?.filter(row=>key==='erbil' ? ['shipped','arrived'].includes(row.status) : row.origin===key && row.status!=='closed');
      const snippet = warehouse ? '' : `<span class="ws-branch-tally">${rows && !rows.limited ? `<bdi>${count(loads.length)}</bdi> ${unitText('active',loads.length)}` : ''}</span>`;
      const desc = btn.dataset.warehouseOrigin ? `<small>${route({origin:key})}</small>` : warehouse ? `<small>${key==='erbil'?t('arrived'):t('receiving')}</small>` : '';
      btn.setAttribute('translate','no');
      btn.innerHTML=`<span class="ws-branch-graphic ws-city-${key}" aria-hidden="true"></span>
        <strong>${t(key)}${icon('arrow')}</strong>
        ${snippet}<span class="ws-routes">${routes.map(mode=>`<span>${icon(mode)}${t(mode)}</span>`).join('')}</span>`;
      if (desc) btn.insertAdjacentHTML('beforeend',desc);
    }
  }

  function cargoLabels(root) {
    const more = root.querySelector('.gl-ops > .ws-more-tools');
    if (more) more.innerHTML = `${t('moreTools')}${icon('next')}`;
  }

  // Work only with the controls the cargo controller has already authorized.
  // Move the original nodes so their event handlers and live counts survive.
  function enhanceCargo(root) {
    root.classList.add('ws-cargo');
    // Erbil groups loads by arrival status, so it has no mode selector.
    if (root.querySelector(':scope > .gcs-seg [data-eb]')) {
      const title=root.querySelector(':scope > .section-head > div:first-child');
      if (title) {
        title.classList.add('ws-arrival-title');
        title.insertAdjacentHTML('afterbegin','<span class="ws-region-photo ws-city-erbil" aria-hidden="true"></span>');
      }
    }
    for (const card of root.querySelectorAll('.gl-region-card')) {
      const origin=card.querySelector('[data-route-origin]')?.dataset.routeOrigin;
      const flag=card.querySelector('.gl-region-flag');
      if (flag && places.includes(origin)) {
        flag.textContent='';
        flag.classList.add('ws-region-photo','ws-city-'+origin);
      }
      for (const button of card.querySelectorAll('[data-route-mode]')) {
        const mode=button.dataset.routeMode;
        const slot=button.querySelector('.gl-region-route-icon');
        if (slot && modes.includes(mode)) slot.innerHTML=icon(mode);
      }
    }
    for (const badge of root.querySelectorAll('.gl-route')) {
      const mode=modes.find(key=>badge.classList.contains('gl-route-'+key));
      if (mode) badge.insertAdjacentHTML('afterbegin',icon(mode));
    }
    for (const button of root.querySelectorAll('[data-sec-reload][aria-label],[data-reload][aria-label]')) {
      button.innerHTML=icon('refresh');
    }
    for (const button of root.querySelectorAll('.gl-open-btn,[data-work-load] > .ws-more-tools')) button.insertAdjacentHTML('beforeend',icon('next'));
    const bar=root.querySelector(':scope > .gl-ops');
    const extra=bar ? [...bar.querySelectorAll(':scope > :is([data-op="dashboard"],[data-op="accounts"],[data-biz="transit"],[data-biz="reviews"],[data-biz="loads"])')] : [];
    if (extra.length>=3) {
      const more=document.createElement('button');
      more.type='button';
      more.className='btn ws-more-tools';
      more.setAttribute('translate','no');
      more.setAttribute('aria-expanded','false');
      const group=document.createElement('div');
      group.className='ws-extra';
      group.id='ws-cargo-extra';
      more.setAttribute('aria-controls',group.id);
      more.addEventListener('click',()=>{
        more.setAttribute('aria-expanded',String(more.getAttribute('aria-expanded')!=='true'));
      });
      // The warehouse keeps a direct inventory entry. On a load list,
      // diagnostics and stock reports share the existing reports disclosure.
      const stock=root.querySelectorAll(':scope > .section-head .actions > :is([data-tool="inventory"],[data-tool="scan-test"])');
      // Match GCTools.mount when the inventory scripts register after the
      // disclosure is built. Keep the same visual order and keyboard order.
      group.append(...extra,...stock);
      bar.append(more,group);
    }
    cargoLabels(root);
  }

  // A new session or a tab refresh receives a new reader. An in-flight request
  // may be shared by the board and search, but never by different staff.
  function makeReader(actor,surface,sharedRead) {
    let pending, failed=false;
    return () => {
      if (!matches(actor,surface)) return Promise.reject(new Error('Stale workspace'));
      if (!pending) {
        pending = (async()=>{
          const data = await (sharedRead ? sharedRead(failed) : window.gcCargoKit.api('?view=loads'));
          if (!matches(actor,surface) || !Array.isArray(data?.loads)) throw new Error('Unavailable');
          const rows = data.loads.map(cargoRow);
          rows.canScanDubai=Boolean(data.can?.origins?.includes('dubai'));
          rows.canScanErbil=Boolean(data.can?.erbil);
          rows.limited = rows.length >= 200 && data.total_loads === undefined;
          return rows;
        })().catch(error=>{failed=true;pending=null;throw error;});
      }
      return pending;
    };
  }

  // Reuse the mounted controls, including late-loading preferences and the
  // assistant. Keeping the group inside .top-actions preserves their bindings.
  function headerOptions(actions) {
    const toggle = document.createElement('button');
    toggle.type='button';
    toggle.className='ws-options-button';
    toggle.setAttribute('translate','no');
    toggle.setAttribute('aria-expanded','false');
    toggle.setAttribute('aria-controls','wsOptions');
    toggle.innerHTML=icon('more');
    const panel = document.createElement('div');
    panel.id='wsOptions';
    panel.className='ws-options';
    panel.setAttribute('role','group');
    panel.setAttribute('aria-labelledby','wsOptionsButton');
    toggle.id='wsOptionsButton';
    panel.hidden=true;
    actions.append(toggle,panel);
    function collect() {
      const controls = actions.querySelectorAll(':scope > :is(#refreshBtn,[data-staff-theme],.gc-customer-console-link,#gcStaffAiButton)');
      for (const control of controls) panel.append(control);
    }
    collect();
    const observer=new MutationObserver(collect);
    observer.observe(actions,{childList:true});
    const close = (restore=false) => {
      if (panel.hidden) return;
      panel.hidden=true;
      toggle.setAttribute('aria-expanded','false');
      if (restore) toggle.focus({preventScroll:true});
    };
    const outside = event => {
      if (!toggle.contains(event.target) && !panel.contains(event.target)) close();
    };
    const escape = event => {
      if (event.key!=='Escape' || panel.hidden) return;
      event.preventDefault();
      close(true);
    };
    toggle.addEventListener('click',()=>{
      if (!panel.hidden) return close(true);
      panel.hidden=false;
      toggle.setAttribute('aria-expanded','true');
      panel.querySelector('button,a')?.focus({preventScroll:true});
    });
    panel.addEventListener('click',event=>{
      if (event.target.closest('button,a')) close(panel.contains(document.activeElement));
    });
    document.addEventListener('pointerdown',outside);
    document.addEventListener('focusin',outside);
    document.addEventListener('keydown',escape);
    return {
      localize() { toggle.title=t('options'); toggle.setAttribute('aria-label',toggle.title); },
      destroy() {
        observer.disconnect();
        document.removeEventListener('pointerdown',outside);
        document.removeEventListener('focusin',outside);
        document.removeEventListener('keydown',escape);
      },
    };
  }

  // Enhance each view once. The controllers keep their own buttons, inputs,
  // handlers and permission checks, including actions added after first paint.
  function setFold(scope,button,value) {
    button.setAttribute('aria-expanded',String(value));
    scope.dataset.wsOpen=String(value);
  }
  function foldButton(scope,label,expanded=false) {
    const button=document.createElement('button');
    button.type='button';
    button.className='btn ws-fold';
    button.dataset.wsLabel=label;
    button.setAttribute('translate','no');
    button.innerHTML=`<span>${t(label)}</span>${icon('next')}`;
    button.addEventListener('click',()=>setFold(scope,button,scope.dataset.wsOpen!=='true'));
    setFold(scope,button,expanded);
    return button;
  }

  function enhanceSections(view,expanded) {
    const extra=view.querySelector(':scope > [data-ops-entry]');
    const ops=view.querySelector(':scope > .gl > .gl-ops');
    if (ops && extra) ops.insertBefore(extra,ops.querySelector(':scope > .ws-more-tools'));
    const directory=view.querySelector(':scope > .gcs [data-load-directory]');
    if (directory) {
      const bar=directory.querySelector('.gcs-directory-actions');
      if (extra && bar) bar.append(extra);
      const filters=directory.querySelector('.gcs-filter');
      if (filters && !filters.querySelector('.ws-fold')) {
        const fields=[...filters.querySelectorAll('select')];
        const active=()=>fields.filter(el=>el.value).length;
        const toggle=foldButton(filters,'filters',!!active());
        const number=document.createElement('bdi');
        const sync=()=>{
          const n=active();
          number.hidden=!n;
          number.textContent=String(n);
        };
        toggle.prepend(number);
        filters.querySelector('input').after(toggle);
        filters.addEventListener('change',sync);
        // Report links preselect a filter after the directory has mounted.
        directory.addEventListener('gc:directoryfilters',()=>{
          setFold(filters,toggle,!!active());
          sync();
        });
        sync();
      }
    }

    // Staff who may not manage accounts have one or two tools here: nothing to fold.
    const customers=view.querySelector(':scope > .customer-control-hero');
    if (customers?.querySelector('#exportUnlinkedCustomers') && !customers.querySelector('.ws-fold')) {
      const tools=customers.querySelector('.gc-more-tools'), button=foldButton(customers,'moreTools');
      button.setAttribute('aria-controls',tools.id);
      tools.before(button);
    }
    const finance=view.querySelector(':scope > #financeTop .actions');
    if (finance && !finance.querySelector('.ws-fold')) {
      const entry=finance.querySelector('#newFinance');
      const first=finance.querySelector('#finBackupBtn,#monthlyReportBtn');
      if (entry && first) {
        // Finance repaints its controls on a language change. Keep the
        // disclosure open through that repaint, within this session only.
        const button=foldButton(finance,'moreTools',expanded.finance);
        button.addEventListener('click',()=>{ expanded.finance=finance.dataset.wsOpen==='true'; });
        first.before(entry,button);
      }
    }
    // Keep the requests/alerts switch and personal inbox ahead of the
    // supporting tools. The Dubai alert centre stays immediately below them.
    const inbox=view.querySelector(':scope > #gcStaffInbox');
    if (inbox && extra && inbox.nextElementSibling!==extra) inbox.after(extra);
  }

  // All feeds and their controllers stay mounted. Only the staff member's
  // chosen group changes, so filters, focus and in-flight reads survive.
  const homeGroups = [
    ['daily','brief','grid'],
    ['follow','follow','tasks'],
    ['reports','reports','chart'],
    ['tools','tools','sliders'],
  ];
  function homeNavigation(view,hero,canRead) {
    // A delayed or unavailable cargo bundle must never leave an empty homepage.
    const initial=canRead?'daily':'follow';
    const bar=document.createElement('div');
    bar.className='ws-spaces';
    bar.setAttribute('translate','no');
    bar.setAttribute('role','group');
    bar.innerHTML=homeGroups.map(([key,,glyph])=>
      `<button type="button" data-ws-space="${key}">${icon(glyph)}<span></span></button>`
    ).join('');
    hero.after(bar);
    const button = key => bar.querySelector(`[data-ws-space="${key}"]`);
    const choose = key => {
      if (!bar.isConnected || !button(key) || button(key).hidden) return;
      view.dataset.wsHome=key;
      for (const [id] of homeGroups) button(id).setAttribute('aria-pressed',String(id===key));
    };
    const localize = () => {
      bar.setAttribute('aria-label',t('dashboard'));
      for (const [key,label] of homeGroups) button(key).querySelector('span').textContent=t(label);
    };
    const sync = () => {
      const available=!!view.querySelector(':scope > [data-biz-tools], :scope > .gc-action-center');
      button('tools').hidden=!available;
      if (!available && view.dataset.wsHome==='tools') choose(initial);
      button('follow').classList.toggle('ws-pending',!!view.querySelector('.gc-dashboard-priority .gc-followup-action'));
    };
    bar.addEventListener('click',event=>{
      const hit=event.target.closest('[data-ws-space]');
      if (hit) choose(hit.dataset.wsSpace);
    });
    localize();
    button('daily').hidden=!canRead;
    choose(initial);
    return {choose, sync, localize};
  }

  // Keep each tool's original text node and listeners intact. Some labels
  // include counts that change even while a finger is resting on the button.
  function groupTools(root) {
    const groups=new Map();
    for (const [key,glyph] of [['operations','depot'],['delivery','land'],['management','chart']]) {
      const group=document.createElement('section');
      group.className='ws-tool-set';
      group.setAttribute('aria-labelledby','ws-'+key);
      group.innerHTML=`<h2 id="ws-${key}" translate="no">${icon(glyph)}<span></span></h2>`;
      root.append(group);
      groups.set(key,group);
    }
    function organize() {
      for (const b of root.querySelectorAll(':scope > button')) {
        const key=b.matches('[data-biz="owner"],[data-tool="management"],[data-tool="assurance"]') ? 'management'
          : b.matches('[data-tool="dispatch"],[data-tool="feedback"],[data-open-care]') ? 'delivery' : 'operations';
        groups.get(key).append(b);
      }
    }
    organize();
    const observer=new MutationObserver(organize);
    observer.observe(root,{childList:true});
    return {
      root,
      localize() {
        root.setAttribute('role','group');
        root.setAttribute('aria-label',t('office'));
        for (const [key,group] of groups) group.querySelector('h2 span').textContent=t(key);
      },
      destroy() { observer.disconnect(); },
    };
  }

  let currentShell, dispose;
  function attach() {
    // Keep the existing console intact if both stylesheet attempts fail.
    if (!getComputedStyle(document.documentElement).getPropertyValue('--gc-workspace-ready').trim()) return;
    const shell=document.querySelector('#app > .gc-shell');
    const actor=window.gcStaffIdentity;
    if (!shell || !actor?.id || currentShell===shell) return;
    dispose?.();
    currentShell=shell;
    const view=shell.querySelector('#view'), top=shell.querySelector('.topbar');
    const actions=top?.querySelector('.top-actions');
    if (!view || !actions) return;
    let canRead = !!window.gcCargoKit?.api;
    shell.dataset.workspace='1';
    document.body.classList.add('ws-staff');
    const search = document.createElement('button');
    search.type='button';
    search.className='ws-search';
    search.setAttribute('translate','no');
    search.setAttribute('aria-keyshortcuts','Control+K Meta+K');
    search.setAttribute('aria-haspopup','dialog');
    top.insertBefore(search,actions);
    const alertButton = document.createElement('button');
    alertButton.type='button';
    alertButton.className='ws-alert';
    alertButton.dataset.wsGo='alerts';
    alertButton.setAttribute('translate','no');
    alertButton.innerHTML = icon('bell')+'<bdi hidden></bdi>';
    actions.append(alertButton);
    const badge=shell.querySelector('#alertsBadge');
    const notify = () => {
      const n = badge && !badge.classList.contains('hidden') ? parseInt(badge.textContent,10) || 0 : 0;
      const dot=alertButton.querySelector('bdi');
      const unavailable=badge?.textContent==='!';
      const priority=Number(badge?.dataset.priority)||0;
      dot.hidden=!n&&!unavailable;
      dot.textContent=unavailable?'!':n>99?'99+':String(n);
      alertButton.title=[t('alerts'),unavailable?t('alertsUnknown'):n?t('unreadAlerts')+' '+count(n):'',
        priority&&!unavailable?t('importantAlerts')+' '+count(priority):''].filter(Boolean).join(' · ');
      alertButton.setAttribute('aria-label',alertButton.title);
    };
    const badgeObserver = new MutationObserver(notify);
    if (badge) badgeObserver.observe(badge,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['class','data-priority']});
    const foot=shell.querySelector('.side-foot');
    if (foot) {
      const avatar=document.createElement('bdi');
      avatar.className='ws-initials';
      avatar.setAttribute('translate','no');
      avatar.setAttribute('aria-hidden','true');
      avatar.innerHTML=icon('person');
      foot.prepend(avatar);
      const logout=foot.querySelector('#logoutBtn');
      if (logout) logout.insertAdjacentHTML('afterbegin',icon('logout'));
    }
    const refresh=actions.querySelector('#refreshBtn');
    if (refresh) refresh.insertAdjacentHTML('afterbegin',icon('refresh'));
    const options=headerOptions(actions);
    // Dock the assistant with the other tools, away from forms and list rows.
    const placeAssistant = () => {
      const ai = document.querySelector('body > #gcStaffAiButton');
      if (ai) {
        ai.innerHTML=icon('spark');
        ai.title=t('assistant');
        ai.setAttribute('aria-label',ai.title);
        actions.insertBefore(ai,alertButton);
      }
    };
    const assistantObserver = new MutationObserver(placeAssistant);
    assistantObserver.observe(document.body,{childList:true});
    placeAssistant();
    let board, home, read, renderBoard, stamp, branch, branchRows;
    const expanded={finance:false};
    let toolGroups;
    function arrangeTools() {
      const quick=view.querySelector('.gc-dashboard-quick');
      const tools=view.querySelector('[data-biz-tools]');
      if (!quick || !tools) return;
      if (quick.nextElementSibling!==tools) quick.after(tools);
      if (toolGroups?.root!==tools) {
        toolGroups?.destroy();
        toolGroups=groupTools(tools);
        toolGroups.localize();
      }
    }
    const labelSearch = () => {
      search.innerHTML=`${icon('search')}<span>${t(canRead?'find':'sections')}</span><span class="ws-search-short">${t(canRead?'findShort':'sections')}</span><kbd dir="ltr">${/Mac|iPhone|iPad/.test(navigator.platform)?'⌘':'Ctrl'} K</kbd>`;
      search.setAttribute('aria-label',t(canRead?'find':'sections'));
    };
    const localize = () => {
      if (!matches(actor,shell)) return;
      notify();
      options.localize();
      home?.localize();
      toolGroups?.localize();
      for (const button of view.querySelectorAll('.ws-fold')) {
        button.querySelector('span').textContent=t(button.dataset.wsLabel);
      }
      labelSearch();
      const ai = shell.querySelector('#gcStaffAiButton');
      if (ai) { ai.title=t('assistant'); ai.setAttribute('aria-label',ai.title); }
      if (board?.isConnected) {
        banner(view.querySelector('.tower-hero'),actor,stamp);
        renderBoard?.();
        arrangeTools();
        const warning=view.querySelector('.ws-notice');
        if (warning) warning.innerHTML=`${icon('bell')}<span>${t('action')}</span>${t('review')}${icon('arrow')}`;
      }
      if (branch?.isConnected) branchCards(branch,branchRows);
      const cargo=view.querySelector(':scope > .ws-cargo');
      if (cargo) cargoLabels(cargo);
      shell.querySelector('.ws-finder')?.close();
    };
    function sync() {
      if (!matches(actor,view)) return;
      if (view.dataset.gcView!=='finance') expanded.finance=false;
      enhanceSections(view,expanded);
      const hero=view.querySelector(':scope > .tower-hero');
      const hub=view.querySelector(':scope > .gcs > .gcs-places')?.parentElement;
      // The dashboard reader can recover a missing script. Keep the summary
      // and its own retry control available while that download is in flight.
      const available = typeof hero?.readCargo === 'function' || !!window.gcCargoKit?.api;
      if (canRead !== available) { canRead = available; labelSearch(); }
      if (!board?.isConnected) {
        board=null; renderBoard=null; home=null;
        delete view.dataset.wsHome;
      }
      if (!branch?.isConnected) { branch=null;branchRows=null; }
      if (!board && !branch) read=null;
      const cargo=view.querySelector(':scope > .gl:not(.ws-cargo)');
      if (cargo) enhanceCargo(cargo);
      if (hero) arrangeTools();
      else if (toolGroups) { toolGroups.destroy(); toolGroups=null; }
      if (hero && !board) {
        stamp=Date.now();
        banner(hero,actor,stamp);
        board=document.createElement('div');
        board.className='ws-board';
        board.setAttribute('translate','no');
        home=homeNavigation(view,hero,canRead);
        (view.querySelector('.gc-dashboard-health') || view.querySelector('.ws-spaces')).after(board);
        if (canRead) {
          read=makeReader(actor,board,hero.readCargo);
          renderBoard=cargoBoard(board,actor,read);
        } else board.hidden=true;
      }
      if (hero && board?.isConnected) {
        home.sync();
        const hasAction = view.querySelector('.gc-dashboard-priority .gc-followup-action');
        const existing = view.querySelector('.ws-notice');
        if (!hasAction) existing?.remove();
        else if (!existing) {
          const warning=document.createElement('button');
          warning.type='button';
          warning.className='ws-notice';
          warning.setAttribute('translate','no');
          warning.setAttribute('aria-controls','gcDashboardPriorityTitle');
          warning.innerHTML=`${icon('bell')}<span>${t('action')}</span>${t('review')}${icon('arrow')}`;
          warning.addEventListener('click',()=>{
            home.choose('follow');
            const priority=view.querySelector('.gc-dashboard-priority');
            priority?.scrollIntoView({block:'start'});
            priority?.querySelector('[data-jump]')?.focus({preventScroll:true});
          });
          board.before(warning);
        }
      }
      if (hub && branch!==hub) {
        branch=hub;
        branch.classList.add('ws-hub');
        branchCards(branch);
        if (canRead && !hub.classList.contains('gcs-warehouse-hub')) {
          // Direct links briefly pass through the branch chooser. Skip the
          // extra list request if the chosen detail is already opening.
          requestAnimationFrame(()=>{
            if (!matches(actor,hub)) return;
            read=makeReader(actor,hub,hub.readCargo);
            read().then(rows=>{
              if (!matches(actor,hub)) return;
              branchRows=rows;
              branchCards(hub,rows);
            }).catch(()=>{/* The branch links remain usable without totals. */});
          });
        }
      }
    }
    // Only observe direct view replacements. Never watch the entire document
    // for chart, language, form, scanner or realtime updates.
    const observer = new MutationObserver(sync);
    observer.observe(view,{childList:true});
    shell.addEventListener('click',event=>{
      const go = event.target.closest('[data-ws-go]')?.dataset.wsGo;
      if (go && matches(actor,shell)) void window.gcStaffLoadTab(go);
    });
    const open = () => {
      if (!matches(actor,shell) || document.querySelector('dialog[open]')) return;
      finder(shell,actor,canRead ? (read || makeReader(actor,shell)) : async()=>[],search);
    };
    const shortcut = event => {
      if (event.defaultPrevented || event.altKey || !(event.ctrlKey || event.metaKey) || String(event.key).toLowerCase()!=='k') return;
      if (!matches(actor,shell) || document.querySelector('dialog[open], .modal.open, [aria-modal="true"]:not([hidden]).open, #gcStaffMobileDrawer:not([hidden])')) return;
      event.preventDefault();
      open();
    };
    search.addEventListener('click',open);
    document.addEventListener('keydown',shortcut);
    window.addEventListener('gc:languagechange',localize);
    const lifetime=new MutationObserver(()=>{ if (!shell.isConnected) dispose(); });
    lifetime.observe(shell.parentElement,{childList:true});
    dispose=()=>{
      options.destroy();
      toolGroups?.destroy();
      lifetime.disconnect();observer.disconnect();badgeObserver.disconnect();assistantObserver.disconnect();
      document.removeEventListener('keydown',shortcut);
      window.removeEventListener('gc:languagechange',localize);
      document.body.classList.remove('ws-staff');
      currentShell=null;
      dispose=null;
    };
    localize();
    sync();
  }
  document.querySelector('link[href^="/app/staff-workspace.css?"]')?.addEventListener('load',attach);
  window.addEventListener('gc:staff-verified',attach);
  attach();
})();
