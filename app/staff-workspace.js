/* Staff workspace. Enhance the verified shell only. The existing controller owns
   authentication, navigation, permissions, load details and every write. */
(() => {
  'use strict';
  const labels = {
    find: ['گەڕان بەدوای بەش یان کۆدی بار', 'ابحث عن قسم أو رمز شحنة', 'Search sections or load codes'],
    search: ['گەڕان', 'بحث', 'Search'],
    findShort: ['گەڕان بەدوای بەش و بار','ابحث عن قسم أو شحنة','Find loads or tabs'],
    moreTools: ['ڕاپۆرت و ئامرازەکان','التقارير والأدوات','Reports & tools'],
    tools: ['ئامرازەکان', 'الأدوات', 'Tools'],
    sections: ['بەشەکان', 'الأقسام', 'Sections'],
    close: ['داخستن', 'إغلاق', 'Close'],
    clear: ['لابردنی پاڵاوتن', 'إلغاء التصفية', 'Clear filters'],
    noMatch: ['هیچ ئەنجامێک نەدۆزرایەوە.', 'لم يتم العثور على نتائج.', 'No results found.'],
    manifest: ['مانیفێست','بيان الشحن','Manifest'],
    action: ['کارەکانی پێویست بە بەدواداچوون','مسائل تحتاج إلى متابعة','Items to follow up'],
    review: ['پشکنین','مراجعة','Review'],
    office: ['ئامرازەکانی ستاف','أدوات الموظفين','Staff tools'],
    cargo: ['بارەکانی کارگۆ', 'شحنات البضائع', 'Cargo loads'],
    individual: ['بارە تاکەکانی کڕیاران', 'شحنات العملاء الفردية', 'Individual customer shipments'],
    credits: ['سەرچاوەی وێنەکان', 'مصادر الصور', 'Photo credits'],
    hello: ['بەخێربێیت', 'أهلًا', 'Welcome'],
    loads: ['بینینی بارەکان', 'عرض الشحنات', 'View loads'],
    depot: ['کۆگاکان', 'المستودعات', 'Warehouses'],
    alerts: ['ئاگادارییەکان', 'التنبيهات', 'Alerts'],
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
    inScope: ['لە نێو نوێترین ٢٠٠ باردا', 'ضمن آخر ٢٠٠ شحنة', 'Within the latest 200 loads'],
    seeMore: ['زیاتر پیشان بدە', 'عرض المزيد', 'Show more'],
    seeLess: ['کەمتر پیشان بدە', 'عرض أقل', 'Show less'],
    none: ['ئێستا هیچ بارێکی چالاک نییە.', 'لا توجد شحنات نشطة حاليًا.', 'No active loads right now.'],
    empty: ['هیچ بارێک بەم هەڵبژاردنە نییە.', 'لا توجد شحنات مطابقة.', 'No loads match this filter.'],
    error: ['لیستی بارەکان بار نەبوو.', 'تعذّر تحميل الشحنات.', 'Could not load cargo.'],
    retry: ['دووبارە هەوڵ بدە', 'إعادة المحاولة', 'Try again'],
    loading: ['بارەکان بار دەکرێن…', 'جارٍ تحميل الشحنات…', 'Loading cargo…'],
    choose: ['بۆ بینینی بارەکان لقێک هەڵبژێرە.', 'اختر فرعًا لعرض شحناته.', 'Select a branch to see its loads.'],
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
    search:'M19 10.5a8 8 0 1 1-16 0 8 8 0 0 1 16 0ZM17 16.5 22 21.5',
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
    return {
      id:String(row.id), code:String(row.load_code), status:row.status,
      origin:places.includes(row.origin) ? row.origin : 'other',
      mode:modes.includes(row.mode) ? row.mode : 'other',
      date:row.shipped_at || null,
      boxes:field(row.boxes), people:field(row.customers),
      waiting:diff(field(row.lines),arrived), ready:diff(arrived,field(row.delivered_lines)),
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
        ${stamp?`<small title="${t('dispatch')} · ${t('today')}"><span class="ws-sr">${t('dispatch')} </span><bdi>${esc(stamp)}</bdi></small>`:''}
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
      host.innerHTML = `<div class="ws-stats">${statsMarkup(active,status)}</div>
        ${rows?.length>=200?`<p class="ws-limit">${t('inScope')}</p>`:''}
        ${!rows ? message : `<div class="ws-focus">
          <section class="ws-list ws-panel" id="wsList" aria-labelledby="wsListName">
            <div class="ws-panel-head">
              <h2 id="wsListName" aria-live="polite" aria-atomic="true">${listTitle} <bdi>${count(filtered.length)}</bdi></h2>
              ${filters.length ? `<button type="button" data-ws-clear>${t('clear')}${icon('close')}</button>` :
                `<button type="button" data-ws-go="manifest">${t('manifest')}${icon('arrow')}</button>`}
            </div>
            ${shown.map((row,i)=>rowMarkup(row,i,status)).join('')||`<div class="ws-empty">${icon('cargo')}${t(filters.length?'empty':'none')}</div>`}
            ${filtered.length>4 ? `<button type="button" class="ws-more" data-ws-more>${t(filtered.length>limit?'seeMore':'seeLess')}</button>` : ''}
          </section>
          ${chartMarkup(active,mode)}
        </div>`}`;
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

  // Search the actual controls of this session, including dynamically mounted
  // tools. Keyboard activation uses exactly the same handlers as a tap.
  function finder(shell,actor,read,trigger) {
    const dialog = document.createElement('dialog');
    dialog.className = 'ws-finder';
    dialog.setAttribute('translate','no');
    dialog.setAttribute('aria-label',t('search'));
    dialog.innerHTML = `<div class="ws-find-head">${icon('search')}
      <input type="search" maxlength="90" autocomplete="off" spellcheck="false" autofocus aria-label="${t('find')}" placeholder="${t('find')}">
      <button type="button" data-ws-close aria-label="${t('close')}">${icon('close')}</button>
    </div><div class="ws-results"></div>`;
    const input = dialog.querySelector('input');
    const results = dialog.querySelector('.ws-results');
    let rows, fetching=false, failed=false, actions=[];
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
        if (rows?.length>=200) html += `<p class="ws-limit">${t('inScope')}</p>`;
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
        close();
        return;
      }
      if (event.key==='Enter' && event.target===input) {
        event.preventDefault();
        // Enter never opens an unrelated tab while the matching load is pending.
        if (input.value.trim() && !fetching) run(0);
      }
      if (!['ArrowDown','ArrowUp'].includes(event.key)) return;
      event.preventDefault();
      const entries = [input,...results.querySelectorAll('button')];
      const at = Math.max(0,entries.indexOf(document.activeElement));
      entries[(at+(event.key==='ArrowDown'?1:-1)+entries.length)%entries.length].focus();
    });
    input.addEventListener('input',render);
    dialog.addEventListener('close',()=>{
      dialog.remove();
      if (trigger.isConnected && document.activeElement===document.body) trigger.focus({preventScroll:true});
    },{once:true});
    shell.append(dialog);
    dialog.showModal();
    render();
    input.focus();
  }

  function photoCredits(section) {
    let link=section.querySelector(':scope > .ws-photo-source');
    if (!link) {
      link=document.createElement('a');
      link.className='ws-photo-source';
      link.href='/app/staff-photos/credits.html?v=20261219-branch-images-1';
      link.target='_blank';
      link.rel='noopener noreferrer';
      link.setAttribute('translate','no');
      section.append(link);
    }
    link.textContent=t('credits');
  }

  function banner(hero,actor,stamp) {
    photoCredits(hero.parentElement);
    const name=(actor.fullName||'').trim().split(/\s+/)[0];
    hero.setAttribute('translate','no');
    hero.innerHTML = `<div class="ws-welcome">
      <div class="ws-stamp tower-meta-date">${icon('time')}<bdi dir="${lang()==='en'?'ltr':'rtl'}">${esc(dateText(stamp,true))}</bdi><span> · ${t('today')}</span></div>
      <h1>${t('hello')}${name?(lang()==='en'?', ':'، ')+`<bdi>${esc(name)}</bdi>`:''}</h1>
      <div class="ws-start">
        <button type="button" data-ws-go="shipments">${icon('cargo')}${t('loads')}</button>
        <button type="button" data-ws-go="warehouses">${icon('depot')}${t('depot')}</button>
      </div>
    </div>`;
  }

  function branchCards(hub,rows) {
    photoCredits(hub);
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
      const snippet = warehouse ? '' : `<span class="ws-branch-tally">${rows && rows.length<200 ? `<bdi>${count(loads.length)}</bdi> ${unitText('active',loads.length)}` : ''}</span>`;
      const desc = btn.dataset.warehouseOrigin ? `<small>${route({origin:key})}</small>` : warehouse ? `<small>${key==='erbil'?t('arrived'):t('receiving')}</small>` : '';
      btn.setAttribute('translate','no');
      btn.innerHTML=`<span class="ws-branch-graphic ws-city-${key}" aria-hidden="true"></span>
        <strong>${t(key)}${icon('arrow')}</strong>
        ${snippet}<span class="ws-routes">${routes.map(mode=>`<span>${icon(mode)}${t(mode)}</span>`).join('')}</span>`;
      if (desc) btn.insertAdjacentHTML('beforeend',desc);
    }
  }

  function cargoLabels(root) {
    if (root.querySelector('.ws-region-photo')) photoCredits(root);
    const more = root.querySelector('.ws-more-tools');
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
    for (const button of root.querySelectorAll('.gl-open-btn')) button.insertAdjacentHTML('beforeend',icon('next'));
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
      group.append(...extra);
      bar.append(more,group);
    }
    cargoLabels(root);
  }

  // A new session or a tab refresh receives a new reader. An in-flight request
  // may be shared by the board and search, but never by different staff.
  function makeReader(actor,surface) {
    let pending;
    return () => {
      if (!matches(actor,surface)) return Promise.reject(new Error('Stale workspace'));
      if (!pending) {
        pending = (async()=>{
          const data = await window.gcCargoKit.api('?view=loads');
          if (!matches(actor,surface) || !Array.isArray(data?.loads)) throw new Error('Unavailable');
          return data.loads.map(cargoRow);
        })().catch(error=>{pending=null;throw error;});
      }
      return pending;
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
    const canRead = !!window.gcCargoKit?.api;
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
      dot.hidden=!n;
      dot.textContent=n>99?'99+':String(n);
      alertButton.title=t('alerts')+(n?' · '+count(n):'');
      alertButton.setAttribute('aria-label',alertButton.title);
    };
    const badgeObserver = new MutationObserver(notify);
    if (badge) badgeObserver.observe(badge,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['class']});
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
    let board, read, renderBoard, stamp, branch, branchRows;
    function arrangeTools() {
      const quick=view.querySelector('.gc-dashboard-quick');
      const tools=view.querySelector('[data-biz-tools]');
      if (!quick || !tools) return;
      if (quick.nextElementSibling!==tools) quick.after(tools);
      tools.setAttribute('role','group');
      tools.setAttribute('aria-label',t('office'));
    }
    const localize = () => {
      if (!matches(actor,shell)) return;
      notify();
      search.innerHTML=`${icon('search')}<span>${t(canRead?'find':'sections')}</span><span class="ws-search-short">${t(canRead?'findShort':'sections')}</span><kbd dir="ltr">${/Mac|iPhone|iPad/.test(navigator.platform)?'⌘':'Ctrl'} K</kbd>`;
      search.setAttribute('aria-label',t(canRead?'find':'sections'));
      const ai = shell.querySelector('#gcStaffAiButton');
      if (ai) { ai.title=t('assistant'); ai.setAttribute('aria-label',ai.title); }
      if (board?.isConnected) {
        banner(view.querySelector('.tower-hero'),actor,stamp);
        renderBoard?.();
        arrangeTools();
        const warning=view.querySelector('.ws-notice');
        if (warning) warning.innerHTML=`${icon('bell')}<span>${t('action')}</span>${t('review')}${icon('arrow')}`;
        const label=view.querySelector('.ws-individual');
        if (label) label.textContent=t('individual');
      }
      if (branch?.isConnected) branchCards(branch,branchRows);
      const cargo=view.querySelector(':scope > .ws-cargo');
      if (cargo) cargoLabels(cargo);
      shell.querySelector('.ws-finder')?.close();
    };
    function sync() {
      if (!matches(actor,view)) return;
      const hero=view.querySelector(':scope > .tower-hero');
      const hub=view.querySelector(':scope > .gcs > .gcs-places')?.parentElement;
      if (!board?.isConnected) { board=null;renderBoard=null;read=null; }
      if (!branch?.isConnected) { branch=null;branchRows=null; }
      const cargo=view.querySelector(':scope > .gl:not(.ws-cargo)');
      if (cargo) enhanceCargo(cargo);
      if (hero) arrangeTools();
      if (hero && !board) {
        stamp=Date.now();
        banner(hero,actor,stamp);
        board=document.createElement('div');
        board.className='ws-board';
        board.setAttribute('translate','no');
        (view.querySelector('.gc-dashboard-health') || hero).after(board);
        if (canRead) {
          read=makeReader(actor,board);
          renderBoard=cargoBoard(board,actor,read);
        } else board.hidden=true;
        const old=view.querySelector('.tower-kpis');
        if (old) old.insertAdjacentHTML('beforebegin',`<h2 class="ws-individual" translate="no">${t('individual')}</h2>`);
      }
      if (hero && board?.isConnected) {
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
            makeReader(actor,hub)().then(rows=>{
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
