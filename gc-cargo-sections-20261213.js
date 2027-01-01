(() => {
  'use strict';
  if (window.gcCargoSections) return;

  /*
   * Staff Console — the cargo sections built on the Loads module (gc-staff-cargo-loads-20261211.js):
   *   بارەکان              a single directory with shortcuts to branch operations
   *   کارگۆی چین/دوبەی/ئەمریکا  one tab per origin, locked to that region
   *   بارەکانی هەولێر          loads on the way to and arrived in Erbil, with scan, delivery and accounts
   *   کۆگای چین/دوبەی/ئەمریکا   goods received at that warehouse and not shipped yet
   *   کۆگای هەولێر           goods in Erbil waiting for delivery
   *   مانیفێست              shipped loads (China, Dubai, USA tabs) with a printable manifest per load
   * The cargo-loads Edge Function stays the only authority for data and permissions.
   */
  const K = () => window.gcCargoKit;
  const OPS = () => window.gcCargoOps;
  const ORIGINS = ['china', 'dubai', 'usa'];
  const PLACE = {
    china: ['چین', 'CHINA', '🇨🇳', 'China'],
    dubai: ['دوبەی', 'DUBAI', '🇦🇪', 'Dubai'],
    usa: ['ئەمریکا', 'USA', '🇺🇸', 'USA'],
    erbil: ['هەولێر', 'ERBIL', '📍', 'Erbil'],
  };
  const SHIPPED = ['shipped', 'arrived', 'closed'];
  const STATUS_TABS = [['receiving', 'لە وەرگرتندا'], ['shipped', 'لە ڕێگادا'], ['arrived', 'گەیشتە هەولێر'], ['closed', 'داخراو']];
  const F = { erbil: '', manifest: '', manifestMode: 'all' };
  let renderReceiptHistory;

  const mem = {
    get: (k, d) => { try { return sessionStorage.getItem('gcSections:' + k) || d; } catch { return d; } },
    set: (k, v) => { try { sessionStorage.setItem('gcSections:' + k, v); } catch { /* private mode */ } },
  };
  const view = () => document.getElementById('view');
  const esc = (v) => K().esc(v);
  const n0 = (v) => K().num(v, 0);
  const sea = (l) => K().routeOf(l).mode === 'sea';
  const measure = l => sea(l) ? (Number(l.cbm) > 0 ? K().cbm(l.cbm) : '—') : K().listWeight(l);
  const stamp = (l) => String(l.shipped_at || l.opened_at || '');

  async function fetchLoads(isCurrent = () => true) {
    const kit = K(), r = await kit.api('?view=loads');
    if (!Array.isArray(r.loads)) throw new Error('وەڵامی بارەکان تەواو نییە؛ دووبارە هەوڵ بدە.');
    if (isCurrent()) {
      kit.state.can = r.can || kit.state.can || {};
      kit.state.loads = r.loads || [];
    }
    return r.loads || [];
  }
  async function scopedSectionLoads(tab, retry) {
    const root = view(), pending = document.createElement('div');
    pending.className = 'empty'; pending.setAttribute('role', 'status');
    pending.textContent = 'بارەکان بار دەکرێن…';
    root.replaceChildren(pending);
    const current = () => pending.isConnected && K().state.ctx === tab;
    const loads = await fetchLoads(current).catch(error => {
      if (current()) fail(error, retry);
      return null;
    });
    return current() ? loads : null;
  }
  // Commit the result only when the last page for this actor and source
  // has arrived. An incomplete or mixed reply must never look like empty stock.
  async function fetchStock(place, origin, current) {
    const kit = K(), erbil = place === 'erbil';
    const groups = new Map(), seen = new Set();
    const base = '?view=warehouse&place=' + place + (erbil ? '&origin=' + origin : '');
    const incomplete = () => { throw new Error('وەڵامی بارەکان تەواو نییە؛ دووبارە هەوڵ بدە.'); };
    const validLoad = l => l?.id && ORIGINS.includes(l.origin) && (erbil
      ? ['shipped', 'arrived'].includes(l.status) && kit.routeOf(l).origin === origin
      : l.status === 'receiving' && kit.routeOf(l).origin === place);
    let after = '', line = '', batch, can, hasDispatched = false;
    while (current()) {
      const page = await kit.api(base + (after ? '&after=' + encodeURIComponent(after) : '') + (line ? '&line=' + encodeURIComponent(line) : ''));
      if (!current()) return;
      if (!page?.ok || page.place !== place || page.origin !== (erbil ? origin : place) ||
          !Array.isArray(page.loads) || !Array.isArray(page.items) || !Array.isArray(page.can?.origins) ||
          typeof page.can.money !== 'boolean' || (can && JSON.stringify(can) !== JSON.stringify(page.can))) incomplete();
      can = page.can;
      hasDispatched ||= page.has_dispatched === true;
      // A continuation must refer to the same set of loads, in the same
      // states. If a truck has left in the meantime, offer a fresh read.
      if (line && batch !== JSON.stringify(page.loads)) incomplete();
      if (!line) {
        batch = JSON.stringify(page.loads);
        for (const load of page.loads) {
          if (!validLoad(load) || groups.has(load.id)) incomplete();
          groups.set(load.id, { load, items: [] });
        }
      }
      const ids = new Set(page.loads.map(l => l.id));
      for (const item of page.items) {
        if (!item?.id || !ids.has(item.load_id) || seen.has(item.id)) incomplete();
        const group = groups.get(item.load_id);
        if (erbil && ![item.cartons_in_erbil, item.cartons_delivered, group.load.stock_cartons]
          .every(n => Number.isSafeInteger(n) && n >= 0)) incomplete();
        seen.add(item.id);
        group.items.push(item);
      }
      const next = page.next;
      if (next === null) return { groups: Array.from(groups.values()), can, hasDispatched };
      if (typeof next?.after !== 'string' || typeof next.line !== 'string' ||
          !(next.line ? next.after === after && next.line > line : next.after > after && next.after === page.loads.at(-1)?.id)) incomplete();
      ({ after, line } = next);
    }
  }

  // Normalize only for matching. Keep the customer's spelling and all
  // identifiers unchanged for display, labels, and operations.
  const fold = value => String(value ?? '').normalize('NFKC').toLowerCase()
    .replace(/[٠-٩۰-۹]/g, c => String(c.charCodeAt(0) & 15))
    .replace(/[\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069\u0640\u064b-\u065f]/g, '')
    .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/[‐‑‒–—−]/g, '-').trim().replace(/\s+/g, ' ');
  function gcKey(text) {
    const m = /^(?:g[._-]?c|cg)[._-]?([a-z0-9][a-z0-9-]*)$/.exec(text.replace(/\s/g, ''));
    return m ? m[1].replace(/^0+(?=\d+$)/, '') : '';
  }
  const warehouseSearch = Object.freeze({
    index(code, values, load = '') {
      const label = fold(code);
      return { gc: gcKey(label), label, load: fold(load), text: values.map(fold).join('\n') };
    },
    matcher(value) {
      const query = fold(value), gc = gcKey(query);
      if (!query) return () => true;
      if (gc) return row => row.gc === gc;
      if (/^\d+$/.test(query)) {
        const digits = query.replace(/^0+(?=\d)/, '');
        // Digits alone identify a GC or a load number in stock. In receipt
        // history (no load) they can also be the courier's tracking number.
        return row => row.gc === digits || (row.load ? row.load.split(/[-/ ]/).includes(query) : row.text.includes(query));
      }
      return row => row.label.includes(query) || row.load.includes(query) || row.text.includes(query);
    },
  });
  // Keep navigation memory within a single login, including on shared devices.
  const stockQueries = new WeakMap();

  const head = (eyebrow, title, text, actions) => '<div class="section-head"><div><div class="eyebrow">' + esc(eyebrow) + '</div><h1>' + title + '</h1>'
    + (text ? '<p>' + esc(text) + '</p>' : '') + '</div><div class="actions">' + (actions || '') + '<button class="btn" data-sec-reload aria-label="نوێکردنەوە">↻</button></div></div>';
  const seg = (name, items, active, label) => '<div class="gcs-seg" role="tablist" aria-label="' + esc(label) + '">' + items.map(([key, text, count]) =>
    '<button type="button" role="tab" class="gcs-seg-btn' + (key === active ? ' active' : '') + '" aria-selected="' + (key === active) + '" data-' + name + '="' + esc(key) + '">'
    + '<span>' + text + '</span>' + (count === undefined ? '' : '<em>' + n0(count) + '</em>') + '</button>').join('') + '</div>';
  const kpis = (rows) => '<div class="grid-kpi gl-kpi gcs-kpi">' + rows.map(([k, v, sub]) => '<div class="kpi"><span>' + esc(k) + '</span><strong dir="ltr">' + esc(v) + '</strong>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</div>').join('') + '</div>';
  const empty = (title, text) => '<div class="empty gcs-empty"><strong>' + esc(title) + '</strong>' + (text ? '<div style="margin-top:6px">' + esc(text) + '</div>' : '') + '</div>';

  function fail(err, retry) {
    const v = view();
    if (!v) return;
    const warehouseContext = String(K()?.state.ctx || '').startsWith('wh-');
    v.innerHTML = (warehouseContext ? '<div class="gcs-warehouse-back"><button class="btn" type="button" data-warehouses-back>کۆگاکان</button>'
      + (K().state.ctx === 'wh-erbil' ? '<button class="btn" type="button" data-erbil-sources-back>سەرچاوەکانی هەولێر</button>' : '') + '</div>' : '')
      + '<div class="empty" role="alert"><strong style="color:var(--red)">ئەم بەشە نەکرایەوە</strong><div style="margin-top:6px">' + esc(K()?.kuError?.(err?.message) || err?.message || 'هەڵە') + '</div><button class="btn" data-retry style="margin-top:10px">↻ دووبارە</button></div>';
    v.querySelector('[data-warehouses-back]')?.addEventListener('click', () => window.gcStaffLoadTab('warehouses'));
    v.querySelector('[data-erbil-sources-back]')?.addEventListener('click', erbilSources);
    v.querySelector('[data-retry]')?.addEventListener('click', () => Promise.resolve(retry()).catch((e) => fail(e, retry)));
  }
  // «Back» from a load, a line or an Erbil page returns to the section that opened it.
  function own(tab, back, label) {
    const S = K().state;
    S.ctx = tab; S.region = null; S.back = back; S.backLabel = label; S.loadId = null; S.load = null; S.page = null;
  }
  function bindRows(root, back, label) {
    root.querySelectorAll('tr[data-load]').forEach((tr) => {
      const go = () => K().openLoadFrom(tr.dataset.load, back, label).catch((e) => K().fail(e));
      tr.addEventListener('click', go);
      tr.addEventListener('keydown', (e) => { if (e.target === tr && e.key === 'Enter') go(); });
    });
  }

  // Branches and the full load directory share a single permission-scoped read.
  // Opening a stage always starts with the dashboard selection, independent of
  // the most recent warehouse, mode or search in another tab.
  async function allLoads(history, initial = {}) {
    const root = view(), actor = window.gcStaffIdentity, kit = K();
    const filters = {status:'',mode:'',origin:'',query:'',size:12,...initial};
    const back = () => allLoads(history, filters);
    own('shipments',back,'بارەکان');
    root.innerHTML = '<div class="gcs"><section class="gcs-directory" data-load-directory></section>'
      + '<h1 tabindex="-1" id="gcBranchOperations">کارەکانی لقەکان</h1><div class="gcs-places">'
      + ['dubai','china','usa','erbil'].map(place => '<button type="button" class="btn" data-place="' + place + '">' + PLACE[place][2] + ' ' + PLACE[place][0] + '</button>').join('')
      + '</div></div>';
    const hub = root.firstElementChild, box = hub.querySelector('[data-load-directory]');
    const current = () => box.isConnected && window.gcStaffIdentity === actor && kit.state.ctx === 'shipments';
    const options = pairs => pairs.map(([value,label])=>'<option value="'+esc(value)+'">'+esc(label)+'</option>').join('');
    box.innerHTML = `<header><h2 tabindex="-1">لیستی بارەکان</h2>
        <div class="gcs-directory-actions">
          <button type="button" class="btn" data-directory-branches aria-controls="gcBranchOperations">لقەکان</button>
          <button type="button" class="btn" data-directory-account hidden>حساب و قەرز</button>
        </div></header>
      <div class="gcs-filter">
        <input type="search" class="field" dir="auto" data-directory-q aria-label="گەڕان بە کۆدی بار" placeholder="گەڕان بە کۆدی بار">
        <select class="field" data-directory-status aria-label="دۆخی بار"><option value="">هەموو قۆناغەکان</option>${options(STATUS_TABS)}
          ${history ? '<option value="archive">ئەرشیفی بارە کۆنەکان</option>' : ''}</select>
        <select class="field" data-directory-mode aria-label="جۆری گواستنەوە"><option value="">هەموو جۆرەکان</option>${options(['air','land','sea'].map(mode=>[mode,kit.MODE[mode][3]]))}</select>
        <select class="field" data-directory-origin aria-label="سەرچاوە"><option value="">هەموو سەرچاوەکان</option>${options(ORIGINS.map(origin=>[origin,PLACE[origin][0]]))}</select>
      </div>
      <div class="gcs-result"><span role="status"></span><button type="button" class="btn" data-directory-reset hidden>پاککردنەوەی فلتەرەکان</button></div>
      <div data-directory-rows></div>
      <button type="button" class="btn" data-directory-more hidden>زیاتر پیشان بدە</button>`;
    const find = key=>box.querySelector('[data-directory-'+key+']');
    const input = find('q'), account = find('account'), output = find('rows'), reset = find('reset'), more = find('more');
    const note = box.querySelector('[role=status]'), keys=['status','mode','origin'];
    let rows, request, page = [], capped = false, failed = false;
    function fill() {
      input.value=filters.query;
      for (const key of keys) find(key).value=filters[key];
      box.dispatchEvent(new Event('gc:directoryfilters'));
    }
    function draw() {
      if (!current()) return;
      const needle=fold(filters.query);
      reset.hidden=!needle && !keys.some(key=>filters[key]);
      if (!rows) return;
      const matching=rows.filter(row=>keys.every(key=>!filters[key] || row[key]===filters[key]) &&
        (!needle || fold(row.load_code).includes(needle)));
      page=matching.slice(0,filters.size);
      note.innerHTML='<span>ئەنجامەکان</span> <bdi dir="ltr">'+n0(matching.length)+' / '+n0(rows.length)+'</bdi>'+(capped ? ' · <span>تەنها نوێترین 200 بار</span>' : '');
      output.innerHTML=page.map((row,i)=>{
        const r=kit.routeOf(row);
        const status=STATUS_TABS.find(([key])=>key===row.status)?.[1];
        return `<button type="button" data-directory-index="${i}" class="gcs-load-row">
          <span><b class="gl-code" dir="ltr" translate="no">${esc(row.load_code)}</b>
          <small><span>${esc(kit.oName(r.origin))}</span> · <span>${esc(kit.MODE[r.mode]?.[3] || '—')}</span></small></span>
          <span><b class="gcs-state" data-stage="${esc(row.status)}">${esc(status)}</b>
          <small class="gcs-quantities">
            <span><span>کڕیاران</span> <bdi dir="ltr">${row.customers==null?'—':n0(row.customers)}</bdi></span>
            <span><span>کارتۆن</span> <bdi dir="ltr">${row.boxes==null?'—':n0(row.boxes)}</bdi></span>
          </small></span>
          ${row.shipped_at?`<small class="gcs-sent"><span>کاتی ناردن</span> ${kit.dispatchTime(row.shipped_at)}</small>`:''}
        </button>`;
      }).join('') || '<div class="empty">'+(rows.length?'هیچ بارێک بەم فلتەرە نەدۆزرایەوە.':'هێشتا هیچ بارێک نییە.')+'</div>';
      more.hidden=page.length>=matching.length;
    }
    function read(allowRetry = false) {
      if (!current()) return Promise.reject(new Error('Stale load directory'));
      // A late branch tally must see the same failure as the directory.
      // Retry rebuilds the hub. An explicit search can also retry a failed read.
      if (!request || (failed && allowRetry)) {
        failed = false;
        note.textContent='بارەکان بار دەکرێن…';
        request=kit.api('?view=loads').then(reply=>{
          if (!current() || !Array.isArray(reply?.loads)) throw new Error('Load list unavailable');
          rows=reply.loads;
          capped=rows.length>=200 && reply.total_loads===undefined;
          kit.state.can=reply.can || {};
          kit.state.loads=rows;
          account.hidden=!(reply.can?.money && OPS()?.accounts);
          draw();
          return reply;
        }).catch(error=>{
          failed = true;
          if (current()) {
            note.innerHTML='<span role="alert">لیستی بارەکان بار نەبوو.</span> <button type="button" class="btn" data-directory-retry>دووبارە هەوڵ بدەوە</button>';
            find('retry').onclick=back;
          }
          throw error;
        });
      }
      return request;
    }
    hub.readCargo=read;
    box.applyFilters = (next) => {
      Object.assign(filters,next,{query:'',size:12});
      fill();
      draw();
      box.querySelector('h2').focus({preventScroll:true});
      box.scrollIntoView({block:'start'});
    };
    box.openAccounts=async (key) => {
      if (account.disabled) return;
      account.disabled=true;
      try {
        const reply=await read(true);
        if (!current()) return;
        if (!reply.can?.money || !OPS()?.accounts) return kit.toast('ئەمە تەنها بۆ بەشی دارایی و ژمێریارییە.', 'bad');
        if (typeof key==='string' && key) await OPS().account(key,null,box,true);
        else await OPS().accounts();
      } catch(error) { if (current() && rows) kit.toast(kit.kuError(error?.message),'bad'); }
      finally { account.disabled=false; }
    };
    account.onclick=()=>box.openAccounts();
    for (const key of keys) find(key).onchange = event=>{
      if (key==='status' && event.target.value==='archive' && history) {
        fill();
        return history().catch(e=>{ if (kit.state.ctx==='shipments' && actor===window.gcStaffIdentity) fail(e,back); });
      }
      filters[key]=event.target.value;
      filters.size=12;
      draw();
    };
    input.oninput=()=>{ filters.query=input.value; filters.size=12; draw(); };
    reset.onclick=()=>{ Object.assign(filters,{status:'',origin:'',mode:'',query:'',size:12}); fill(); draw(); input.focus(); };
    more.onclick=()=>{ const start=page.length; filters.size+=12; draw(); output.querySelector('[data-directory-index="'+start+'"]')?.focus(); };
    output.onclick=event=>{
      const hit=event.target.closest('[data-directory-index]');
      if (!hit || !current()) return;
      const row=page[Number(hit.dataset.directoryIndex)];
      if (!row) return;
      kit.openLoadFrom(row.id,back,'بارەکان').catch(e=>{ if (actor===window.gcStaffIdentity && kit.state.ctx==='shipments') kit.fail(e); });
    };
    root.querySelectorAll('[data-place]').forEach(button => button.onclick = () => {
      const open = () => window.gcStaffLoadTab('loads-' + button.dataset.place);
      open().catch(error => fail(error, open));
    });
    fill();
    find('branches').onclick=()=>{
      const heading=hub.querySelector('#gcBranchOperations');
      heading.focus({preventScroll:true});
      heading.scrollIntoView({block:'start'});
    };
    // Direct detail links briefly mount the hub. Do not download every load
    // when the user is already going straight to a known ID.
    requestAnimationFrame(()=>{ if (current()) read().catch(()=>{}); });
  }
  function bindSwitch(root, name, key, again) {
    root?.querySelectorAll('[data-' + name + ']').forEach((b) => b.addEventListener('click', () => {
      if (mem.get(key, '') === b.dataset[name]) return;
      mem.set(key, b.dataset[name]);
      Promise.resolve(again()).catch((e) => fail(e, again));
    }));
  }

  // ---------- بارەکانی هەولێر: inbound and arrived loads ----------
  async function erbilCargo() {
    const kit = K();
    own('loads-erbil', erbilCargo, 'بارەکانی هەولێر');
    const loaded = await scopedSectionLoads('loads-erbil', erbilCargo);
    if (!loaded) return;
    const all = loaded.filter((l) => SHIPPED.includes(l.status));
    const can = kit.state.can, money = can.money;
    const count = (s) => all.filter((l) => l.status === s).length;
    if (!['shipped', 'arrived', 'closed'].includes(F.erbil)) F.erbil = count('shipped') ? 'shipped' : count('arrived') ? 'arrived' : 'shipped';
    const shown = all.filter((l) => l.status === F.erbil).sort((a, b) => stamp(b).localeCompare(stamp(a)));
    const rows = shown.map((l) => '<tr data-load="' + esc(l.id) + '" tabindex="0"><td><b class="gl-code">' + kit.ltr(l.load_code) + '</b>' + kit.receiptShort(l) + '</td><td>' + kit.routeBadge(l) + '</td>'
      + '<td>' + kit.statusPill(l.status, null, l) + '</td><td>' + kit.dispatchTime(l.shipped_at) + '</td><td>' + kit.day(l.arrived_at) + '</td><td>' + n0(l.customers) + '</td><td>' + n0(l.boxes) + '</td><td>' + measure(l) + '</td>'
      + (money ? '<td>' + kit.U(kit.usd(l.amount_usd)) + '</td><td>' + n0(l.paid_lines) + '/' + n0(l.lines) + '</td>' : '')
      + '<td>' + kit.U(n0(l.arrived_lines) + '/' + n0(l.lines) + ' · ' + n0(l.delivered_lines)) + '</td>'
      + '<td><button type="button" class="btn primary gl-view-load" aria-label="کردنەوەی بار ' + esc(l.load_code) + '">کردنەوەی بار</button></td></tr>').join('');
    view().innerHTML = '<div class="gl gcs">'
      + head('هەولێر · ناوەندی کارگۆ', 'بارەکانی هەولێر', 'ئەو بارانەی لە چین، دوبەی و ئەمریکاوە بۆ هەولێر نێردراون. لێرەوە کارتۆن سکان دەکرێت، کاڵا بە وێنە دەگەیەنرێت و حساب وەردەگیرێت.',
        can.register && window.gcErbilRegister ? '<button type="button" class="btn primary" data-er-new>+ <span>تۆمارکردنی بار لە هەولێر</span></button>' : '')
      + kit.opsBar('erbil')
      + seg('eb', [['shipped', 'لە ڕێگادا', count('shipped')], ['arrived', 'لە هەولێر', count('arrived')], ['closed', 'داخراو', count('closed')]], F.erbil, 'دۆخی بار')
      + (shown.length ? '<div class="table-wrap"><table class="table gl-table"><thead><tr><th>بار</th><th>ڕێگا</th><th data-wide>دۆخ</th><th data-wide>نێردرا</th><th data-extra>گەیشت</th><th>کڕیار</th><th>کارتۆن</th><th data-extra>کێش / قەبارە</th>'
        + (money ? '<th data-extra>کۆی $</th><th data-extra>پارەدراو</th>' : '') + '<th data-extra>گەیشتوو · گەیەندراو</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>'
        : empty({ shipped: 'هیچ بارێک لە ڕێگادا نییە', arrived: 'هیچ بارێک لە هەولێر چاوەڕێی کار نییە', closed: 'هێشتا هیچ بارێک دانەخراوە' }[F.erbil],
          F.erbil === 'shipped' ? 'کاتێک کۆگای چین، دوبەی یان ئەمریکا بارێک دەنێرێت، لێرە دەردەکەوێت.' : ''))
      + '</div>';
    const root = view();
    kit.fitTables(root);
    kit.bindOps(root);
    root.querySelectorAll('[data-eb]').forEach((b) => b.addEventListener('click', () => { F.erbil = b.dataset.eb; erbilCargo().catch((e) => fail(e, erbilCargo)); }));
    root.querySelector('[data-sec-reload]')?.addEventListener('click', () => erbilCargo().catch((e) => fail(e, erbilCargo)));
    root.querySelector('[data-er-new]')?.addEventListener('click', () => window.gcErbilRegister.load(null, (id) => {
      F.erbil = 'arrived';
      return kit.openLoadFrom(id, erbilCargo, 'بارەکانی هەولێر');
    }));
    bindRows(root, erbilCargo, 'بارەکانی هەولێر');
  }

  // ---------- کۆگاکان: what is in each warehouse now ----------
  const whTab = (place) => 'wh-' + place;
  const WAREHOUSE_ORDER = ['dubai', 'china', 'usa', 'erbil'];
  let warehouseRenderId = 0;
  const warehouseNav = place => window.gcStaffLoadTab(whTab(place));
  function warehousePlaces() {
    warehouseRenderId++;
    own('warehouses', warehousePlaces, 'کۆگاکان');
    const root = view();
    root.innerHTML = '<div class="gl gcs gcs-warehouse-hub">'
      + head('کۆگاکان', 'کۆگا', 'کۆگا هەڵبژێرە؛ هەر بەشێک تەنها کاڵا و زانیاریی کۆگای خۆی پیشان دەدات.')
      + '<div class="gcs-places" aria-label="چوار کۆگای Globall Cloud">'
      + WAREHOUSE_ORDER.map(place => '<button type="button" class="btn gcs-place-card" data-warehouse-place="' + place + '"><strong>' + PLACE[place][0]
        + '</strong><small>' + (place === 'erbil' ? 'گەیشتووەکان لە دوبەی، چین و ئەمریکا' : 'کاڵای ناو کۆگای ' + PLACE[place][0]) + '</small></button>').join('')
      + '</div></div>';
    root.querySelectorAll('[data-warehouse-place]').forEach(button => button.onclick = () => warehouseNav(button.dataset.warehousePlace));
    root.querySelector('[data-sec-reload]').onclick = warehousePlaces;
  }
  function erbilSources() {
    warehouseRenderId++;
    mem.set('wh:erbil:origin', '');
    mem.set('wh:erbil', 'stock');
    own('wh-erbil', erbilSources, 'کۆگای هەولێر');
    const root = view();
    root.innerHTML = '<div class="gl gcs gcs-warehouse-hub"><button class="btn" type="button" data-warehouses-back>کۆگاکان</button>'
      + head('کۆگا · هەولێر', 'کۆگای هەولێر', 'سەرچاوەی بار هەڵبژێرە؛ تەنها کاڵای گەیشتووی ئەو سەرچاوەیە پیشان دەدرێن.')
      + '<div class="gcs-places gcs-origin-places" aria-label="سێ سەرچاوەی کۆگای هەولێر">'
      + ['dubai', 'china', 'usa'].map(origin => '<button type="button" class="btn gcs-place-card" data-warehouse-origin="' + origin + '"><strong>' + PLACE[origin][0]
        + '</strong><small>' + PLACE[origin][0] + ' ← هەولێر</small></button>').join('')
      + '</div><button type="button" class="btn ghost" data-erbil-history>مێژووی گشتی وەرگرتنی هەولێر</button></div>';
    root.querySelector('[data-warehouses-back]').onclick = () => window.gcStaffLoadTab('warehouses');
    root.querySelectorAll('[data-warehouse-origin]').forEach(button => button.onclick = () => {
      mem.set('wh:erbil:origin', button.dataset.warehouseOrigin);
      mem.set('wh:erbil', 'stock');
      const open = () => warehouse('erbil', button.dataset.warehouseOrigin);
      open().catch(error => fail(error, open));
    });
    root.querySelector('[data-sec-reload]').onclick = erbilSources;
    root.querySelector('[data-erbil-history]').onclick = () => {
      mem.set('wh:erbil', 'receipts');
      const open = () => warehouse('erbil', '', true);
      open().catch(error => fail(error, open));
    };
  }
  async function warehouse(place, origin = '', historyOnly = false) {
    if (!PLACE[place]) throw new Error('Unknown warehouse');
    const erbil = place === 'erbil';
    if (erbil && !ORIGINS.includes(origin) && !historyOnly) return erbilSources();
    const label = 'کۆگای ' + PLACE[place][0] + (erbil && origin ? ' · ' + PLACE[origin][0] : '');
    const again = () => warehouse(place, origin, historyOnly);
    own(whTab(place), again, label);
    const renderId = ++warehouseRenderId;
    const root = view();
    root.innerHTML = '<div class="empty" data-warehouse-loading role="status">زانیاریی ' + esc(label) + ' بار دەکرێت…</div>';
    const pending = root.querySelector('[data-warehouse-loading]');
    const actor = window.gcStaffIdentity;
    const active = () => renderId === warehouseRenderId && K().state.ctx === whTab(place) && actor === window.gcStaffIdentity;
    const current = () => active() && pending.isConnected;
    const back = '<div class="gcs-warehouse-back"><button type="button" class="btn" data-warehouses-back>کۆگاکان</button>'
      + (erbil ? '<button type="button" class="btn" data-erbil-sources-back>سەرچاوەکانی هەولێر</button>' : '') + '</div>';
    const bindBack = () => {
      root.querySelector('[data-warehouses-back]').onclick = () => window.gcStaffLoadTab('warehouses');
      const sources = root.querySelector('[data-erbil-sources-back]');
      if (sources) sources.onclick = erbilSources;
    };
    if (mem.get('wh:' + place, 'stock') === 'receipts' && typeof renderReceiptHistory === 'function') {
      await renderReceiptHistory(PLACE[place][3], origin, current).catch(error => { if (current()) fail(error, again); });
      if (!active() || !root.querySelector('[data-warehouse-history="' + place + '"]')) return;
      root.insertAdjacentHTML('afterbegin', back + '<div class="gcs-legacy-bar">' + seg('wv', [['stock', 'کاڵای ناو کۆگا'], ['receipts', 'مێژووی وەرگرتن']], 'receipts', 'جۆری لیست') + '</div>');
      bindBack();
      bindSwitch(root, 'wv', 'wh:' + place, () => historyOnly ? erbilSources() : again());
      return;
    }
    const kit = K();
    const stock = await fetchStock(place, origin, current).catch(error => { if (current()) fail(error, again); });
    if (!current() || !stock) return;
    const { can, groups: opened } = stock, money = can.money;
    kit.state.can = can;
    const loads = opened.map(g => g.load);
    const remaining = (i) => Math.max(0, Number(i.cartons_in_erbil || 0) - Number(i.cartons_delivered || 0));
    const here = (i) => erbil ? (i.erbil_arrived_at || Number(i.cartons_in_erbil) > 0) && !i.delivered_at && remaining(i) > 0 : true;
    const groups = opened.map((d) => ({ load: d.load, items: (d.items || []).filter(here) })).filter((g) => g.items.length)
      .sort((a, b) => String(b.load.opened_at || '').localeCompare(String(a.load.opened_at || '')));
    const searchKey = 'wh:query:' + place + ':' + origin;
    // Discard any previous version's unscoped search, without reading it.
    try { sessionStorage.removeItem('gcSections:' + searchKey); } catch { /* private mode */ }
    const owner = actor || kit;
    if (!stockQueries.has(owner)) stockQueries.set(owner, new Map());
    const queries = stockQueries.get(owner);
    const sort = new Intl.Collator(undefined, { numeric: true });
    const index = new Map();
    for (const { load, items } of groups) {
      items.sort((a, b) => sort.compare(a.customer_label, b.customer_label) || sort.compare(a.item_type, b.item_type));
      for (const i of items) index.set(i.id, warehouseSearch.index(i.gc_code, [i.customer_label, i.item_type], load.load_code));
    }
    const lines = groups.flatMap((g) => g.items);
    const customers = new Set(lines.map((i) => i.directory_customer_id || i.gc_code || i.customer_label)).size;
    const cartons = erbil ? groups.reduce((sum, g) => sum + g.load.stock_cartons, 0)
      : lines.reduce((sum, i) => sum + Number(i.boxes || 0), 0);
    const weight = i => kit.lineWeight(i, !erbil);
    const weights = lines.map(weight).filter(w => w != null);
    const volume = lines.reduce((s, i) => s + Number(i.cbm || 0), 0);
    const card = (L, rows, count) => {
      const R = kit.routeOf(L), cbmMode = R.unit === 'cbm';
      const acts = ['<button class="btn" data-open-load="' + esc(L.id) + '">کردنەوەی بار</button>'];
      if (!erbil && (can.origins || []).includes(place) && L.status === 'receiving') acts.unshift('<button class="btn primary" data-receive-load="' + esc(L.id) + '">+ وەرگرتنی کاڵا</button>');
      return '<section class="card gcs-wh-load" data-wh-load="' + esc(L.id) + '"><div class="card-head"><div><h3>بار ' + kit.ltr(L.load_code) + ' ' + kit.routeBadge(L) + ' ' + kit.statusPill(L.status, R.origin, L) + '</h3>'
        + '<span class="muted">' + (erbil ? L.arrived_at ? 'گەیشت ' + kit.day(L.arrived_at) : 'بەشێکی گەیشتووە' : 'کرایەوە ' + kit.day(L.opened_at)) + ' · ' + n0(count) + ' ڕیز</span></div><div class="actions">' + acts.join('') + '</div></div>'
        + '<div class="table-wrap"><table class="table gl-table compact"><thead><tr><th>GC</th><th>کڕیار</th><th>جۆر</th><th>' + (erbil ? 'کارتۆن لە هەولێر' : 'کارتۆن') + '</th><th>دانە</th><th>' + (cbmMode ? 'قەبارە' : kit.weightTitle(!erbil)) + '</th>'
        + '<th>' + (erbil ? 'گەیشت' : 'وەرگیرا') + '</th>' + (erbil && money ? '<th>پارەدان</th>' : '<th>وێنە</th>') + '</tr></thead><tbody>'
        + rows.map((i) => '<tr data-item="' + esc(i.id) + '" tabindex="0"><td>' + (i.gc_code ? kit.ltr(i.gc_code) : '—') + '</td><td><bdi translate="no">' + esc(i.customer_label || '') + '</bdi></td><td dir="auto">' + esc(i.item_type || '') + '</td>'
          + '<td><bdi dir="ltr">' + (erbil ? n0(remaining(i)) + ' / ' + n0(i.cartons_expected || i.boxes) : n0(Number(i.boxes) + Number(i.shared_cartons || 0))) + '</bdi>'
          + (i.shared_cartons ? ' <small class="gcs-shared">کارتۆنی هاوبەش</small>' : '') + '</td><td>' + n0(i.pieces) + '</td>'
          + '<td>' + (cbmMode ? (i.cbm == null ? '—' : kit.cbm(i.cbm)) : weight(i) == null ? '—' : kit.kg(weight(i))) + '</td>'
          + '<td>' + kit.day(erbil ? i.erbil_arrived_at : i.received_at) + '</td>'
          + (erbil && money ? '<td>' + kit.payPill(i.payment_status) + '</td>' : '<td>' + n0(erbil ? i.erbil_photo_count : i.dubai_photo_count) + '</td>') + '</tr>').join('')
        + '</tbody></table></div></section>';
    };
    // The inbound list is origin-scoped and independent of stock. Only
    // cartons actually present and still undelivered contribute to the KPIs.
    const onWay = erbil ? loads.filter(l => l.status === 'shipped')
      .sort((a, b) => stamp(b).localeCompare(stamp(a))) : [];
    const inbound = onWay.length
      ? '<section class="gcs-onway" aria-label="بارەکانی ڕێگای هەولێر">'
        + '<strong>لە ڕێگای هەولێر · ' + n0(onWay.length) + ' بار</strong>'
        + onWay.map(l => '<button class="gcs-chip" type="button" data-open-load="' + esc(l.id) + '">'
          + '<span>بار ' + kit.ltr(l.load_code) + ' · ' + esc(kit.MODE[kit.routeOf(l).mode]?.[3] || '') + '</span>'
          + (l.shipped_at ? '<span>نێردرا ' + kit.dispatchTime(l.shipped_at) + '</span>' : '') + '</button>').join('')
        + '</section>' : '';
    const about = erbil ? 'کاڵای ناو کۆگای هەولێر بە پێی بار. کاڵا دوای سپاردن بە گەیەنەر لەم لیستە دەردەچێت و ئەگەر بگەڕێتەوە دووبارە دەردەکەوێت.'
      : 'ئەو کاڵایانەی ئێستا لە کۆگای ' + PLACE[place][0] + 'ن و هێشتا نەنێردراون. کاتێک بار دەنێردرێت، لێرە دەردەچێت و دەچێتە مانیفێست.';
    const k = [['بار', n0(groups.length)], ['کڕیار', n0(customers)], ['ڕیز', n0(lines.length)], ['کارتۆن', n0(cartons)], [kit.weightTitle(!erbil), weights.length ? kit.num(weights.reduce((s, w) => s + Number(w), 0)) + ' kg' : '—']];
    if (volume > 0) k.push(['قەبارە', kit.num(volume, 3) + ' CBM']);
    root.innerHTML = '<div class="gl gcs gcs-stock"><div class="gcs-stock-nav">' + back
      + '<div class="gcs-legacy-bar">' + seg('wv', [['stock', 'کاڵای ناو کۆگا', lines.length], ['receipts', 'مێژووی وەرگرتن']], 'stock', 'جۆری لیست') + '</div></div>'
      + head('کۆگا · ' + PLACE[place][0], esc(label), about)
      + (erbil ? seg('warehouse-origin', ['dubai', 'china', 'usa'].map(o => [o, PLACE[o][0]]), origin, 'سەرچاوەی بار لە هەولێر') : '')
      + kpis(k) + inbound
      + (lines.length ? '<div class="gcs-stock-find"><div class="gcs-stock-field">'
        + '<input class="field" type="search" dir="auto" data-wh-q autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" maxlength="120" placeholder="گەڕان بە GC، ناو، جۆر یان ژمارەی بار" aria-label="گەڕان لە کۆگا" aria-controls="whResults">'
        + '<button type="button" class="btn" data-wh-clear aria-label="پاککردنەوەی گەڕان" hidden>×</button></div>'
        + '<div class="gcs-stock-count" role="status" aria-live="polite" aria-atomic="true"><span>ڕیزی دۆزراوە</span> <bdi dir="ltr" data-wh-count></bdi>'
        + '<span data-wh-shown hidden><span>پیشاندراوە</span> <bdi dir="ltr"></bdi></span></div></div>'
        + '<div id="whResults"></div><button class="btn" type="button" data-wh-more aria-controls="whResults" hidden>پیشاندانی ڕیزی زیاتر</button>'
        : erbil ? empty('هیچ کاڵایەکی ' + PLACE[origin][0] + ' لە کۆگای هەولێر نییە')
        : empty('هیچ کاڵایەکی نەنێردراو لە کۆگای ' + PLACE[place][0] + ' نییە', stock.hasDispatched ? 'بارە نێردراو یان گەیشتووەکان هەن؛ لە «بارەکانی ' + PLACE[place][0] + '» بیانبینە. ئەمە بە مانای نەبوونی بار نییە.' : 'ئەمە تەنها کاڵای ناو کۆگا پیشان دەدات، نەک هەموو بارەکان.'))
      + '</div>';
    kit.fitTables(root);
    bindBack();
    root.querySelectorAll('[data-warehouse-origin]').forEach(button => button.onclick = () => {
      mem.set('wh:erbil:origin', button.dataset.warehouseOrigin);
      const open = () => warehouse('erbil', button.dataset.warehouseOrigin);
      open().catch(error => fail(error, open));
    });
    bindSwitch(root, 'wv', 'wh:' + place, again);
    root.querySelector('[data-sec-reload]')?.addEventListener('click', () => again().catch((e) => fail(e, again)));
    const section = root.querySelector('.gcs');
    const showItem = id => Promise.resolve(kit.openItem(id)).catch(e => kit.toast(kit.kuError(e?.message), 'bad'));
    section.addEventListener('click', e => {
      if (!active()) return;
      const button = e.target.closest('[data-open-load],[data-receive-load],tr[data-item]');
      if (!button) return;
      const { item, openLoad, receiveLoad } = button.dataset;
      if (item) return showItem(item);
      if (openLoad) return kit.openLoadFrom(openLoad, again, 'کۆگای ' + PLACE[place][0]).catch(e => kit.fail(e));
      const load = loads.find(l => l.id === receiveLoad);
      if (load && !erbil && can.origins.includes(place)) Promise.resolve(kit.receive(load)).catch(e => kit.toast(kit.kuError(e?.message), 'bad'));
    });
    section.addEventListener('keydown', e => {
      if (active() && e.key === 'Enter' && e.target.matches('tr[data-item]')) showItem(e.target.dataset.item);
    });
    const input = section.querySelector('[data-wh-q]');
    if (!input) return;
    const results = section.querySelector('#whResults'), more = section.querySelector('[data-wh-more]');
    const clear = section.querySelector('[data-wh-clear]'), shown = section.querySelector('[data-wh-shown]');
    let lastQuery, filtered, total, visible, groupIndex, rowIndex;
    // Format the next screenful only. All rows, including those not yet in the
    // DOM, take part in the search. A long load keeps a single table header.
    const append = () => {
      let budget = 50, html = '';
      while (budget > 0 && groupIndex < filtered.length) {
        const { load, items } = filtered[groupIndex];
        const part = items.slice(rowIndex, rowIndex + budget);
        html += card(load, part, items.length);
        visible += part.length;
        budget -= part.length;
        rowIndex += part.length;
        if (rowIndex === items.length) { groupIndex++; rowIndex = 0; }
      }
      const fragment = document.createElement('template');
      fragment.innerHTML = html;
      kit.fitTables(fragment.content);
      const first = fragment.content.firstElementChild;
      const nextRow = first?.querySelector('tr[data-item]');
      const previous = results.lastElementChild;
      if (first && previous?.dataset.whLoad === first.dataset.whLoad) {
        previous.querySelector('tbody').append(...first.querySelectorAll('tbody tr'));
        first.remove();
      }
      results.append(fragment.content);
      more.hidden = visible >= total;
      shown.hidden = more.hidden;
      shown.querySelector('bdi').textContent = n0(visible);
      return nextRow;
    };
    const filter = () => {
      if (!active() || input.value === lastQuery) return;
      lastQuery = input.value;
      queries.set(searchKey, lastQuery);
      clear.hidden = !lastQuery;
      const match = warehouseSearch.matcher(lastQuery);
      filtered = groups.map(g => ({ load: g.load, items: g.items.filter(i => match(index.get(i.id))) })).filter(g => g.items.length);
      total = filtered.reduce((sum, g) => sum + g.items.length, 0);
      section.querySelector('[data-wh-count]').textContent = n0(total) + ' / ' + n0(lines.length);
      visible = groupIndex = rowIndex = 0;
      results.innerHTML = total ? '' : empty('هیچ ڕیزێک بەم گەڕانە نییە', '');
      append();
    };
    more.onclick = () => { if (active()) append()?.focus(); };
    clear.onclick = () => { input.value = ''; filter(); input.focus(); };
    input.addEventListener('input', filter);
    input.addEventListener('change', filter);
    input.value = queries.get(searchKey) || '';
    filter();
  }

  // ---------- مانیفێست: shipped loads by origin ----------
  async function manifest() {
    const kit = K();
    own('manifest', manifest, 'مانیفێست');
    const loaded = await scopedSectionLoads('manifest', manifest);
    if (!loaded) return;
    const shipped = loaded.filter((l) => SHIPPED.includes(l.status));
    const count = (o) => shipped.filter((l) => kit.routeOf(l).origin === o).length;
    if (!ORIGINS.includes(F.manifest)) F.manifest = mem.get('manifest', '') || (count('dubai') || !shipped.length ? 'dubai' : ORIGINS.find(count));
    if (!ORIGINS.includes(F.manifest)) F.manifest = 'dubai';
    const origin = F.manifest, modes = kit.ROUTES[origin] || [];
    if (F.manifestMode !== 'all' && !modes.includes(F.manifestMode)) F.manifestMode = 'all';
    const mine = shipped.filter((l) => kit.routeOf(l).origin === origin);
    const shown = mine.filter((l) => F.manifestMode === 'all' || kit.routeOf(l).mode === F.manifestMode).sort((a, b) => stamp(b).localeCompare(stamp(a)));
    const money = kit.state.can.money;
    const rows = shown.map((l) => '<tr data-manifest="' + esc(l.id) + '" tabindex="0"><td><b class="gl-code">' + kit.ltr(l.load_code) + '</b>' + kit.receiptShort(l) + '</td><td>' + kit.routeBadge(l) + '</td><td>' + kit.statusPill(l.status, null, l) + '</td>'
      + '<td>' + kit.dispatchTime(l.shipped_at) + '</td><td>' + kit.day(l.arrived_at) + '</td><td>' + n0(l.customers) + '</td><td>' + n0(l.lines) + '</td><td>' + n0(l.boxes) + '</td><td>' + measure(l) + '</td>'
      + (money ? '<td>' + kit.U(kit.usd(l.amount_usd)) + '</td>' : '') + '<td><button type="button" class="btn primary gcs-sheet-btn" data-manifest-open="' + esc(l.id) + '">مانیفێست</button></td></tr>').join('');
    const old = typeof window.gcLandManifestOpen === 'function' ? '<button class="btn ghost" data-old-manifest>مانیفێستی Excel (کۆن)</button>' : '';
    view().innerHTML = '<div class="gl gcs">'
      + head('مانیفێست · بارە نێردراوەکان ← هەولێر', 'مانیفێستی بارە نێردراوەکان', 'هەر بارێک کە وەرگرتنی داخرا و «داخستن و ناردن بۆ هەولێر»ی بۆ کرا، خۆکارانە دێتە ئێرە. مانیفێستی هەر بار چاپ دەکرێت یان بە Excel دادەبەزێت.', old)
      + seg('mo', ORIGINS.map((o) => [o, PLACE[o][0], count(o)]), origin, 'شوێنی ناردن')
      + (modes.length > 1 ? seg('mm', [['all', 'هەموو', mine.length], ...modes.map((m) => [m, kit.MODE[m][3], mine.filter((l) => kit.routeOf(l).mode === m).length])], F.manifestMode, 'شێوازی گواستنەوە') : '')
      + (shown.length ? '<div class="table-wrap"><table class="table gl-table"><thead><tr><th>بار</th><th>ڕێگا</th><th data-wide>دۆخ</th><th data-wide>نێردرا</th><th data-extra>گەیشت</th><th>کڕیار</th><th data-extra>ڕیز</th><th>کارتۆن</th><th data-extra>کێش / قەبارە</th>'
        + (money ? '<th data-extra>کۆی $</th>' : '') + '<th></th></tr></thead><tbody>' + rows + '</tbody></table></div>'
        : empty('هێشتا هیچ بارێکی ' + PLACE[origin][0] + ' نەنێردراوە', 'بارەکانی ' + PLACE[origin][0] + ' کە هێشتا لە وەرگرتندان لە «کۆگای ' + PLACE[origin][0] + '» دەبینرێن. دوای «داخستن و ناردن بۆ هەولێر» لێرە دەردەکەون.'))
      + '</div>';
    const root = view();
    kit.fitTables(root);
    root.querySelectorAll('[data-mo]').forEach((b) => b.addEventListener('click', () => { F.manifest = b.dataset.mo; F.manifestMode = 'all'; mem.set('manifest', F.manifest); manifest().catch((e) => fail(e, manifest)); }));
    root.querySelectorAll('[data-mm]').forEach((b) => b.addEventListener('click', () => { F.manifestMode = b.dataset.mm; manifest().catch((e) => fail(e, manifest)); }));
    root.querySelector('[data-sec-reload]')?.addEventListener('click', () => manifest().catch((e) => fail(e, manifest)));
    root.querySelector('[data-old-manifest]')?.addEventListener('click', () => window.gcLandManifestOpen?.());
    root.querySelectorAll('tr[data-manifest]').forEach((tr) => {
      const go = () => manifestSheet(tr.dataset.manifest).catch((e) => fail(e, manifest));
      tr.addEventListener('click', go);
      tr.addEventListener('keydown', (e) => { if (e.target === tr && e.key === 'Enter') go(); });
    });
  }

  // One load's manifest: customers, goods, cartons and weight, ready to print or export.
  async function manifestSheet(id) {
    const kit = K();
    const r = await kit.requestView('?view=load&id=' + encodeURIComponent(id));
    if (!r) return;
    if (!r.load || !Array.isArray(r.items)) throw new Error('مانیفێستی بار بە تەواوی نەگەیشت.');
    kit.state.can = r.can || kit.state.can;
    const L = r.load, R = kit.routeOf(L), byCbm = R.unit === 'cbm', t = r.summary?.total || {};
    const items = [...(r.items || [])].sort((a, b) => String(a.gc_code || a.customer_label || '').localeCompare(String(b.gc_code || b.customer_label || ''), 'en', { numeric: true }) || String(a.item_type).localeCompare(String(b.item_type)));
    const arrived = ['arrived', 'closed'].includes(L.status);
    // Use one measurement basis for a whole manifest, including partial
    // arrivals. Never fill gaps in Erbil with a different warehouse's kg.
    const initial = kit.originPhase(L);
    const unit = i => byCbm ? kit.num(i.cbm, 3) : kit.num(kit.lineWeight(i, initial));
    const route = kit.MODE[R.mode][3] + ' · ' + kit.oName(R.origin) + ' ← هەولێر';
    const carrier = L.carrier_name || 'DARGUL';
    const totals = [['کڕیار', n0(t.customers)], ['ڕیز', n0(t.lines)], ['کارتۆن', n0(t.boxes)], ['دانە', n0(t.pieces)], kit.weightSummary(L, items)];
    if (byCbm) totals.push(['قەبارە', items.some(i => i.cbm != null) ? kit.num(t.cbm, 3) + ' CBM' : '—']);
    if (arrived && Number(L.cartons_expected) > 0) totals.push(['کارتۆن لە هەولێر', n0(L.cartons_in_erbil) + ' / ' + n0(L.cartons_expected)]);
    const tableRows = items.map((i, n) => '<tr><td>' + (n + 1) + '</td><td dir="ltr">' + esc(i.gc_code || '—') + '</td><td><bdi translate="no">' + esc(i.customer_label || '') + '</bdi></td><td dir="auto">' + esc(i.item_type || '') + '</td>'
      + '<td>' + n0(i.boxes) + '</td><td>' + n0(i.pieces) + '</td><td dir="ltr">' + esc(unit(i)) + '</td>' + (arrived ? '<td>' + n0(i.cartons_in_erbil) + '/' + n0(i.cartons_expected || i.boxes) + '</td>' : '') + '</tr>').join('');
    const thead = '<tr><th>#</th><th>GC</th><th>کڕیار</th><th>جۆری کاڵا</th><th>کارتۆن</th><th>دانە</th><th>' + (byCbm ? 'CBM' : kit.weightTitle(initial) + ' (kg)') + '</th>' + (arrived ? '<th>لە هەولێر</th>' : '') + '</tr>';
    const back = () => manifest().catch((e) => fail(e, manifest));
    own('manifest', manifest, 'مانیفێست');
    view().innerHTML = '<div class="gl gcs">'
      + '<div class="section-head"><div><button class="btn ghost gl-back" data-back>→ مانیفێستی ' + esc(PLACE[R.origin]?.[0] || '') + '</button><div class="eyebrow">مانیفێستی کارگۆ · ' + esc(PLACE[R.origin]?.[0] || '') + ' ← هەولێر</div>'
      + '<h1>مانیفێستی بار ' + kit.ltr(L.load_code) + ' ' + kit.statusPill(L.status, null, L) + ' ' + kit.routeBadge(L) + '</h1>'
      + '<p>کرایەوە ' + kit.day(L.opened_at) + (L.shipped_at ? ' · نێردرا ' + kit.dispatchTime(L.shipped_at) : '') + (L.arrived_at ? ' · گەیشت ' + kit.day(L.arrived_at) : '') + ' · ' + esc(carrier) + '</p></div>'
      + '<div class="actions"><button class="btn primary" data-print>چاپکردن</button><button class="btn" data-xlsx>داگرتنی Excel</button><button class="btn" data-open-load>کردنەوەی بار</button></div></div>'
      + kpis(totals)
      + (items.length ? '<div class="table-wrap"><table class="table gl-table compact gcs-manifest-table"><thead>' + thead + '</thead><tbody>' + tableRows + '</tbody></table></div>' : empty('ئەم بارە هیچ ڕیزێکی تێدا نییە', ''))
      + '</div>';
    const root = view();
    kit.fitTables(root);
    root.querySelector('[data-back]').addEventListener('click', back);
    root.querySelector('[data-open-load]').addEventListener('click', () => kit.openLoadFrom(L.id, () => manifestSheet(L.id), 'مانیفێستی بار ' + L.load_code).catch((e) => kit.fail(e)));
    root.querySelector('[data-print]').addEventListener('click', () => {
      const print = OPS()?.printSheet;
      if (typeof print !== 'function') { kit.toast('چاپکردن ئامادە نییە؛ پەڕەکە نوێ بکەرەوە', 'bad'); return; }
      print('<div class="gco-inv gcs-manifest-print">'
        + '<header><div class="gco-inv-brand"><img src="/invoice-logo.png" alt=""><div><b>Globall Cloud</b><small>کارگۆ و گواستنەوە · هەولێر</small></div></div>'
        + '<div class="gco-inv-title"><h2>مانیفێستی بار</h2><small dir="ltr">CARGO MANIFEST</small><span dir="ltr">' + esc(L.load_code) + '</span><span>' + kit.day(new Date().toISOString()) + '</span></div></header>'
        + '<section class="gco-inv-to"><div><small>ڕێگا</small><b>' + esc(route) + '</b></div><div><small>گواستنەوە</small><b dir="ltr">' + esc(carrier) + '</b></div>'
        + '<div><small>نێردرا</small><b>' + kit.dispatchTime(L.shipped_at) + '</b></div>' + (L.arrived_at ? '<div><small>گەیشت</small><b>' + kit.day(L.arrived_at) + '</b></div>' : '') + '</section>'
        + '<table><thead>' + thead + '</thead><tbody>' + tableRows + '</tbody></table>'
        + '<section class="gco-inv-sum">' + totals.map(([k, v, sub]) => '<div><span>' + esc(k) + '</span><b dir="ltr">' + esc(v) + '</b>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</div>').join('') + '</section>'
        + '<section class="gcs-sign"><div><span>نێرەر</span><i></i></div><div><span>گواستنەوە</span><i></i></div><div><span>وەرگر لە هەولێر</span><i></i></div></section>'
        + '<footer>Globall Cloud · globallcloud.com</footer></div>');
    });
    root.querySelector('[data-xlsx]').addEventListener('click', (e) => exportManifest(e.currentTarget).catch((err) => kit.toast(kit.kuError(err?.message), 'bad')));
    async function exportManifest(button) {
      const hasOrigin = initial || items.some(i => kit.lineWeight(i, true) != null);
      const rows = items.map((i, n) => {
        const row = { '#': n + 1, GC: i.gc_code || '', 'کڕیار': i.customer_label || '', 'جۆر': i.item_type || '', 'کارتۆن': Number(i.boxes || 0), 'دانە': Number(i.pieces || 0) };
        row['کێش kg'] = kit.lineWeight(i, false) ?? '';
        if (byCbm) row.CBM = i.cbm ?? '';
        if (arrived) row['لە هەولێر'] = Number(i.cartons_in_erbil || 0);
        if (hasOrigin) row['کێشی سەرەتایی (kg)'] = kit.lineWeight(i, true) ?? '';
        return row;
      });
      const name = 'manifest-' + String(L.load_code).replace(/[^\w-]+/g, '_');
      // SheetJS is fetched on first use (gcMedia.loadXlsx); without it the manifest is a CSV.
      let X = window.XLSX?.utils ? window.XLSX : null;
      if (!X && window.gcMedia?.loadXlsx) {
        if (button) button.disabled = true;
        try { X = await window.gcMedia.loadXlsx(); } catch { X = null; } finally { if (button) button.disabled = false; }
      }
      if (X?.utils) {
        const wb = X.utils.book_new();
        X.utils.book_append_sheet(wb, X.utils.json_to_sheet(rows), ('مانیفێست ' + L.load_code).slice(0, 30));
        X.writeFile(wb, name + '.xlsx');
        return;
      }
      const cols = Object.keys(rows[0] || { GC: '' });
      const csv = '﻿' + [cols.join(','), ...rows.map((x) => cols.map((c) => '"' + String(x[c] ?? '').replace(/"/g, '""') + '"').join(','))].join('\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      a.download = name + '.csv'; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }
  }

  // ---------- entry ----------
  const REGION_TABS = { 'loads-china': 'china', 'loads-dubai': 'dubai', 'loads-usa': 'usa' };
  const WAREHOUSE_TABS = { 'wh-china': 'china', 'wh-dubai': 'dubai', 'wh-usa': 'usa', 'wh-erbil': 'erbil' };
  const TABS = ['shipments', 'warehouses', 'loads-china', 'loads-dubai', 'loads-usa', 'loads-erbil', 'wh-china', 'wh-dubai', 'wh-usa', 'wh-erbil', 'manifest'];

  async function render(tab, { force = false, warehouses, history } = {}) {
    if (!K()) throw new Error('بەشی کارگۆ بار نەبوو. پەڕەکە نوێ بکەرەوە.');
    renderReceiptHistory = warehouses;
    const kit = K(), S = kit.state;
    // A refresh keeps the load or Erbil page this tab had open.
    if (force && S.ctx === tab && (S.loadId || S.page) && !REGION_TABS[tab]) return kit.rerender();
    if (REGION_TABS[tab]) return kit.renderRegion(REGION_TABS[tab], { force, tab });
    const run = tab === 'shipments' ? () => allLoads(history) : tab === 'warehouses' ? warehousePlaces : tab === 'loads-erbil' ? erbilCargo : tab === 'manifest' ? manifest
      : WAREHOUSE_TABS[tab] ? () => warehouse(WAREHOUSE_TABS[tab], force && S.ctx === 'wh-erbil' ? mem.get('wh:erbil:origin', '') : '', force && S.ctx === 'wh-erbil' && mem.get('wh:erbil', 'stock') === 'receipts') : null;
    if (!run) throw new Error('Unknown section');
    return run();
  }

  window.gcCargoSections = Object.freeze({ render, tabs: TABS, places: PLACE, warehouseSearch });
})();
