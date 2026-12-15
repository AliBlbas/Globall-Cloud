(() => {
  'use strict';
  if (window.gcCargoSections) return;

  /*
   * Staff Console — the cargo sections built on the Loads module (gc-staff-cargo-loads-20261211.js):
   *   بارەکان              every load of every route in one list (the old per-shipment list stays one tap away)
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
  const STATUS_TABS = [['receiving', 'لە کۆگا'], ['shipped', 'لە ڕێگا'], ['arrived', 'گەیشتووە'], ['closed', 'داخراو']];
  const F = { erbil: '', manifest: '', manifestMode: 'all', whQ: '' };
  let legacy = {};

  const mem = {
    get: (k, d) => { try { return sessionStorage.getItem('gcSections:' + k) || d; } catch { return d; } },
    set: (k, v) => { try { sessionStorage.setItem('gcSections:' + k, v); } catch { /* private mode */ } },
  };
  const view = () => document.getElementById('view');
  const esc = (v) => K().esc(v);
  const n0 = (v) => K().num(v, 0);
  const sea = (l) => K().routeOf(l).mode === 'sea';
  const measure = (l) => sea(l) ? K().cbm(l.cbm) : K().kg(l.weight_kg);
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
  // Full lines of a few loads at once (a warehouse holds the open loads of one place).
  async function details(loads, isCurrent = () => true) {
    const kit = K(), out = [];
    for (let i = 0; i < loads.length; i += 4) {
      if (!isCurrent()) return [];
      const part = await Promise.all(loads.slice(i, i + 4).map((l) => kit.api('?view=load&id=' + encodeURIComponent(l.id))));
      out.push(...part);
    }
    if (isCurrent() && out[0]?.can) kit.state.can = out[0].can;
    return out;
  }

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
      tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    });
  }

  // Staff select a branch before opening its load list.
  async function allLoads() {
    own('shipments', allLoads, 'بارەکان');
    const root = view();
    root.innerHTML = '<div class="gcs"><h1>بارەکان</h1><div class="gcs-places">'
      + ['dubai', 'china', 'usa', 'erbil'].map(place => '<button type="button" class="btn" data-place="' + place + '">' + PLACE[place][2] + ' ' + PLACE[place][0] + '</button>').join('')
      + '</div><button type="button" class="btn" data-old-shipments>بەدواداچوونی بارە تاکەکانی کڕیاران</button></div>';
    root.querySelectorAll('[data-place]').forEach(button => button.onclick = () => {
      const open = () => branchLoads(button.dataset.place);
      open().catch(error => fail(error, open));
    });
    root.querySelector('[data-old-shipments]').onclick = async () => {
      try {
        await legacy.shipments();
        root.insertAdjacentHTML('afterbegin', '<button class="btn" data-places-back>‹ لقەکان</button>');
        root.querySelector('[data-places-back]').onclick = allLoads;
      } catch (error) { fail(error, allLoads); }
    };
  }
  const shipmentPlace = (value) => {
    const raw = String(value || '').normalize('NFKC').trim().toLowerCase();
    if (/^(dubai|uae|united arab emirates|دوبەی|دوبی)$/.test(raw)) return 'dubai';
    if (/^(china|cn|چین|چين)$/.test(raw)) return 'china';
    if (/^(usa|us|america|united states|united states of america|ئەمریکا|امریکا)$/.test(raw)) return 'usa';
    if (/^(erbil|hawler|هەولێر)$/.test(raw)) return 'erbil';
    return '';
  };
  const shipmentOrigin = s => shipmentPlace(String(s.origin_key || '').trim() ? s.origin_key : s.origin_warehouse);
  const shipmentDestination = s => shipmentPlace(String(s.dest_key || '').trim() ? s.dest_key : s.destination_warehouse);
  const shipmentState = s => ({received_origin:'receiving',in_transit:'shipped',at_transit_hub:'shipped',customs:'shipped',out_for_delivery:'arrived',delivered:'closed'})[s.status] || s.status;
  const shipmentStatus = s => ({received_origin:'لە بنکە وەرگیراوە',in_transit:'لە ڕێگایە',at_transit_hub:'لە ناوەندی گواستنەوە',customs:'گومرک',out_for_delivery:'بۆ گەیاندن',delivered:'گەیەندراوە',cancelled:'هەڵوەشێنراوە',on_hold:'وەستێنراوە'})[s.status] || s.status || '—';
  async function branchLoads(place, status = 'all', query = '', cachedLoads = null, cachedShipments = null) {
    const kit = K(), label = PLACE[place][0];
    const again = () => branchLoads(place, status, query);
    own('shipments', again, label);
    const root = view(), inbound = place === 'erbil';
    root.innerHTML = '<div class="gl gcs"><button type="button" class="btn" data-places-back>‹ لقەکان</button>'
      + head('', 'بارەکانی ' + label, 'بار و کارگۆ هەمان بەشن؛ تۆمارەکان بە دۆخی ڕاستەقینەیان پیشان دەدرێن.')
      + '<div class="gcs-branch-actions"><button class="btn" data-manage-place="' + place + '">بەڕێوەبردنی بارەکانی ' + label + '</button><button class="btn" data-branch-tab="wh-' + place + '">کۆگای ' + label + '</button>'
      + (inbound ? '' : '<button class="btn" data-branch-tab="manifest">مانیفێستی ' + label + '</button>') + '</div>'
      + '<div data-branch-list role="region" aria-label="بارەکان"><p role="status">بارەکان بار دەکرێن…</p></div></div>';
    root.querySelector('[data-places-back]').onclick = allLoads;
    root.querySelector('[data-manage-place]').onclick = () => {
      const manage = () => inbound ? erbilCargo() : kit.renderRegion(place, { tab: 'loads-' + place });
      Promise.resolve(manage()).catch(error => fail(error, manage));
    };
    root.querySelectorAll('[data-branch-tab]').forEach(button => button.onclick = () => {
      if (button.dataset.branchTab === 'manifest') { F.manifest = place; F.manifestMode = 'all'; }
      window.gcStaffLoadTab(button.dataset.branchTab);
    });
    root.querySelector('[data-sec-reload]').onclick = again;
    const marker = root.querySelector('[data-branch-list]'), current = () => marker.isConnected && kit.state.ctx === 'shipments';
    const results = await Promise.allSettled([
      cachedLoads || fetchLoads(current),
      cachedShipments || (typeof legacy.shipmentData === 'function' ? legacy.shipmentData(1) : Promise.resolve({items:[],has_more:false}))
    ]);
    if (!current()) return;
    const loads = results[0].status === 'fulfilled' ? results[0].value : [];
    let pageData = results[1].status === 'fulfilled' ? results[1].value : {items:[],has_more:false};
    if (!Array.isArray(pageData.items)) pageData = {items:[],has_more:false,error:'وەڵامی داتای بارەکانی کڕیاران تەواو نییە'};
    const inRegion = loads.filter(l => inbound ? SHIPPED.includes(l.status) : kit.routeOf(l).origin === place);
    const ships = pageData.items.filter(s => inbound ? shipmentDestination(s) === 'erbil' : shipmentOrigin(s) === place);
    const money = kit.state.can.money, q = query.toLowerCase();
    const matching = r => !q || JSON.stringify(r).toLowerCase().includes(q);
    const shown = inRegion.filter(l => (status === 'all' || l.status === status) && matching(l));
    const shownShips = ships.filter(s => (status === 'all' || shipmentState(s) === status) && matching(s));
    const byStatus = key => inRegion.filter(l => l.status === key).length + ships.filter(s => shipmentState(s) === key).length;
    const rows = shown.map((l) => '<tr data-load="' + esc(l.id) + '" tabindex="0"><td><b class="gl-code">' + kit.ltr(l.load_code) + '</b></td><td>' + kit.routeBadge(l) + '</td>'
      + '<td>' + kit.statusPill(l.status, kit.routeOf(l).origin) + '</td><td>' + kit.day(l.opened_at) + '</td><td>' + kit.day(l.shipped_at) + '</td><td>' + kit.day(l.arrived_at) + '</td>'
      + '<td>' + n0(l.customers) + '</td><td>' + n0(l.boxes) + '</td><td>' + measure(l) + '</td>'
      + (money ? '<td>' + kit.U(kit.usd(l.amount_usd)) + '</td>' : '')
      + '<td>' + n0(l.arrived_lines) + '/' + n0(l.lines) + ' · ' + n0(l.delivered_lines) + '</td></tr>').join('');
    const shipmentRows = shownShips.map(s => {
      const origin = shipmentOrigin(s), mode = ['air','land','sea'].includes(s.transport_mode || s.type) ? (s.transport_mode || s.type) : '';
      const cartons = Number(s.cargo_item_count || 0) > 0 ? s.cargo_carton_count : s.carton_count;
      const route = (origin ? PLACE[origin][0] : '—') + ' ← ' + (PLACE[shipmentDestination(s)]?.[0] || '—');
      return '<tr data-shipment="' + esc(s.id) + '" tabindex="0"><td><b class="gl-code">' + kit.ltr(s.tracking_id || s.customer_gc_code || s.id) + '</b></td><td>' + esc(route) + '</td>'
        + '<td><span class="pill">' + esc(shipmentStatus(s)) + '</span></td><td>' + kit.day(s.created_at) + '</td><td>' + kit.day(s.dispatched_at || s.step_dates?.departed) + '</td><td>—</td>'
        + '<td>' + kit.num(s.customer_goods_count ?? (s.customer_gc_code ? 1 : null)) + '</td><td>' + kit.num(cartons) + '</td><td>' + (mode === 'sea' ? kit.cbm(s.volume_cbm) : kit.kg(s.chargeable_weight_kg ?? s.weight_kg)) + '</td>'
        + (money ? '<td>' + (s.total_amount == null ? '—' : kit.U(kit.usd(s.total_amount))) + '</td>' : '') + '<td>' + esc(s.cargo_description || '') + '</td></tr>';
    }).join('');
    const failures = results.flatMap((r,i) => r.status === 'rejected' ? ['داتای ' + (i ? 'بارەکانی کڕیاران' : 'بارە گشتییەکان') + ' بار نەبوو: ' + String(r.reason?.message || 'هەڵە')] : []);
    if (pageData.error) failures.push(pageData.error);
    const states = [['receiving','وەرگرتن'],['shipped','لە ڕێگا'],['arrived','گەیشتوو / گەیاندن'],['closed','گەیەندراو / داخراو'],['cancelled','هەڵوەشێنراو'],['on_hold','وەستێنراو']];
    marker.innerHTML = (failures.length ? '<div role="alert" class="empty">' + failures.map(esc).join('<br>') + '<br>ئەمانە بە سفر حساب مەکە؛ نوێکردنەوە دابگرە.</div>' : '')
      + '<p class="muted">ژمارەکان بۆ تۆمارە بارکراوەکانن؛ بار و تراکینگ لە هەمان لیستدان.</p>'
      + seg('st', [['all', 'هەموو تۆمارەکان', inRegion.length + ships.length], ...states.map(([key,title]) => [key,title,byStatus(key)])], status, 'دۆخی بار')
      + '<div class="toolbar gcs-toolbar"><input class="field" type="search" data-sec-q placeholder="گەڕان بە ژمارەی بار، GC یان کڕیار" value="' + esc(query) + '" aria-label="گەڕان لە بارەکان"></div>'
      + ((shown.length || shownShips.length) ? '<div class="table-wrap"><table class="table gl-table"><thead><tr><th>بار / تراکینگ</th><th>ڕێگا</th><th>دۆخ</th><th>کرایەوە</th><th>نێردرا</th><th>گەیشت</th><th>کڕیار</th><th>کارتۆن</th><th>کێش / قەبارە</th>'
        + (money ? '<th>کۆی $</th>' : '') + '<th>گەیاندن / ناوەڕۆک</th></tr></thead><tbody>' + rows + shipmentRows + '</tbody></table></div>'
        : failures.length ? '' : empty(inRegion.length + ships.length ? 'هیچ بارێک بەم فلتەرە نییە' : 'هیچ بارێکی بارکراو بۆ ' + label + ' نییە', ''))
      + (pageData.has_more ? '<p>گەڕان و ژمارەکان تەنها بۆ تۆمارە بارکراوەکانن.</p><button class="btn" data-more-shipments>بارکردنی بارە زیاترەکان</button>' : '');
    const redraw = (nextStatus, nextQuery) => branchLoads(place, nextStatus, nextQuery, loads, pageData).catch(error => fail(error, again));
    root.querySelectorAll('[data-st]').forEach(button => button.onclick = () => redraw(button.dataset.st, query));
    root.querySelector('[data-sec-q]').onchange = event => redraw(status, event.target.value.trim());
    root.querySelector('[data-more-shipments]')?.addEventListener('click', async e => {
      const button = e.currentTarget;
      button.disabled = true;
      try {
        const next = await legacy.shipmentData(Number(pageData.page || 1) + 1);
        if (!current()) return;
        if (!Array.isArray(next.items)) throw new Error('وەڵامی داتای بارەکان تەواو نییە');
        const unique = new Map([...pageData.items,...next.items].map(s => [s.id,s]));
        await branchLoads(place,status,query,loads,{...next,items:[...unique.values()]});
      } catch(error) { if (current()) { button.disabled = false; kit.toast('بارە زیاترەکان بار نەبوون: ' + String(error.message),'bad'); } }
    });
    bindRows(root, again, label);
    root.querySelectorAll('[data-shipment]').forEach(row => {
      const open = () => Promise.resolve().then(() => {
        if (typeof legacy.shipmentOpen !== 'function') throw new Error('کردنەوەی بار ئامادە نییە؛ پەڕەکە نوێ بکەرەوە');
        return legacy.shipmentOpen(row.dataset.shipment);
      }).catch(e => kit.toast(String(e.message),'bad'));
      row.onclick = open; row.onkeydown = e => { if (e.key === 'Enter') open(); };
    });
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
    const rows = shown.map((l) => '<tr data-load="' + esc(l.id) + '" tabindex="0"><td><b class="gl-code">' + kit.ltr(l.load_code) + '</b></td><td>' + kit.routeBadge(l) + '</td>'
      + '<td>' + kit.statusPill(l.status) + '</td><td>' + kit.day(l.shipped_at) + '</td><td>' + kit.day(l.arrived_at) + '</td><td>' + n0(l.customers) + '</td><td>' + n0(l.boxes) + '</td><td>' + measure(l) + '</td>'
      + (money ? '<td>' + kit.U(kit.usd(l.amount_usd)) + '</td><td>' + n0(l.paid_lines) + '/' + n0(l.lines) + '</td>' : '')
      + '<td>' + n0(l.arrived_lines) + '/' + n0(l.lines) + ' · ' + n0(l.delivered_lines) + '</td></tr>').join('');
    view().innerHTML = '<div class="gl gcs">'
      + head('هەولێر · ناوەندی کارگۆ', PLACE.erbil[2] + ' بارەکانی هەولێر', 'ئەو بارانەی لە چین، دوبەی و ئەمریکاوە بۆ هەولێر نێردراون. لێرەوە کارتۆن سکان دەکرێت، کاڵا بە وێنە دەگەیەنرێت و حساب وەردەگیرێت.')
      + kit.opsBar('')
      + seg('eb', [['shipped', '🚚 لە ڕێگان', count('shipped')], ['arrived', '📥 گەیشتوونەتە هەولێر', count('arrived')], ['closed', '✅ داخراو', count('closed')]], F.erbil, 'دۆخی بار')
      + (shown.length ? '<div class="table-wrap"><table class="table gl-table"><thead><tr><th>بار</th><th>ڕێگا</th><th>دۆخ</th><th>نێردرا</th><th>گەیشت</th><th>کڕیار</th><th>کارتۆن</th><th>کێش / قەبارە</th>'
        + (money ? '<th>کۆی $</th><th>پارەدراو</th>' : '') + '<th>گەیشتوو · گەیەندراو</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
        : empty({ shipped: 'هیچ بارێک لە ڕێگادا نییە', arrived: 'هیچ بارێک لە هەولێر چاوەڕێی کار نییە', closed: 'هێشتا هیچ بارێک دانەخراوە' }[F.erbil],
          F.erbil === 'shipped' ? 'کاتێک کۆگای چین، دوبەی یان ئەمریکا بارێک دەنێرێت، لێرە دەردەکەوێت.' : ''))
      + '</div>';
    const root = view();
    kit.bindOps(root);
    root.querySelectorAll('[data-eb]').forEach((b) => b.addEventListener('click', () => { F.erbil = b.dataset.eb; erbilCargo().catch((e) => fail(e, erbilCargo)); }));
    root.querySelector('[data-sec-reload]')?.addEventListener('click', () => erbilCargo().catch((e) => fail(e, erbilCargo)));
    bindRows(root, erbilCargo, 'بارەکانی هەولێر');
  }

  // ---------- کۆگاکان: what is in each warehouse now ----------
  const whTab = (place) => 'wh-' + place;
  const WAREHOUSE_ORDER = ['dubai', 'china', 'usa', 'erbil'];
  let warehouseRenderId = 0;
  const warehouseNav = (place) => {
    F.whQ = '';
    return window.gcStaffLoadTab(whTab(place));
  };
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
      + head('کۆگا · هەولێر', 'کۆگای هەولێر', 'سەرچاوەی بار هەڵبژێرە؛ تەنها کاڵای گەیشتووی ئەو سەرچاوەیە و بارەکانی لە ڕێگا پیشان دەدرێن.')
      + '<div class="gcs-places gcs-origin-places" aria-label="سێ سەرچاوەی کۆگای هەولێر">'
      + ['dubai', 'china', 'usa'].map(origin => '<button type="button" class="btn gcs-place-card" data-warehouse-origin="' + origin + '"><strong>' + PLACE[origin][0]
        + '</strong><small>' + PLACE[origin][0] + ' ← هەولێر</small></button>').join('')
      + '</div><button type="button" class="btn ghost" data-erbil-history>مێژووی گشتی وەرگرتنی هەولێر</button></div>';
    root.querySelector('[data-warehouses-back]').onclick = () => window.gcStaffLoadTab('warehouses');
    root.querySelectorAll('[data-warehouse-origin]').forEach(button => button.onclick = () => {
      F.whQ = '';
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
    const active = () => renderId === warehouseRenderId && K().state.ctx === whTab(place);
    const current = () => active() && pending.isConnected;
    const back = '<div class="gcs-warehouse-back"><button type="button" class="btn" data-warehouses-back>کۆگاکان</button>'
      + (erbil ? '<button type="button" class="btn" data-erbil-sources-back>سەرچاوەکانی هەولێر</button>' : '') + '</div>';
    const bindBack = () => {
      root.querySelector('[data-warehouses-back]').onclick = () => window.gcStaffLoadTab('warehouses');
      const sources = root.querySelector('[data-erbil-sources-back]');
      if (sources) sources.onclick = erbilSources;
    };
    if (mem.get('wh:' + place, 'stock') === 'receipts' && typeof legacy.warehouses === 'function') {
      await legacy.warehouses(PLACE[place][3], origin, current).catch(error => { if (current()) fail(error, again); });
      if (!active() || !root.querySelector('[data-warehouse-history="' + place + '"]')) return;
      root.insertAdjacentHTML('afterbegin', back + '<div class="gcs-legacy-bar">' + seg('wv', [['stock', 'کاڵای ناو کۆگا'], ['receipts', 'مێژووی وەرگرتن']], 'receipts', 'جۆری لیست') + '</div>');
      bindBack();
      bindSwitch(root, 'wv', 'wh:' + place, () => historyOnly ? erbilSources() : again());
      return;
    }
    const kit = K();
    // The API classifies pre-route records as Dubai; malformed client payloads must not inherit that display fallback.
    const all = await fetchLoads(current).catch(error => { if (current()) fail(error, again); return []; });
    const related = all.filter(l => ORIGINS.includes(l.origin) && kit.routeOf(l).origin === (erbil ? origin : place));
    const loads = all.filter((l) => erbil
      ? ['shipped', 'arrived'].includes(l.status) && kit.routeOf(l).origin === origin && ORIGINS.includes(l.origin)
      : l.status === 'receiving' && kit.routeOf(l).origin === place && ORIGINS.includes(l.origin));
    if (!current()) return;
    const opened = await details(erbil ? loads.filter((l) => l.status === 'arrived' || Number(l.arrived_lines) > 0) : loads, current)
      .catch(error => { if (current()) fail(error, again); return []; });
    if (!current()) return;
    const can = kit.state.can, money = can.money;
    const remaining = (i) => Math.max(0, Number(i.cartons_in_erbil || 0) - Number(i.cartons_delivered || 0));
    const here = (i) => erbil ? (i.erbil_arrived_at || Number(i.cartons_in_erbil) > 0) && !i.delivered_at && remaining(i) > 0 : true;
    const groups = opened.map((d) => ({ load: d.load, items: (d.items || []).filter(here) })).filter((g) => g.items.length)
      .sort((a, b) => String(b.load.opened_at || '').localeCompare(String(a.load.opened_at || '')));
    const searchKey = 'wh:query:' + place + ':' + origin;
    const query = mem.get(searchKey, '');
    const q = query.toLowerCase();
    const match = (i) => !q || String(i.gc_code || '').toLowerCase().includes(q) || String(i.customer_label || '').toLowerCase().includes(q) || String(i.item_type || '').toLowerCase().includes(q);
    const lines = groups.flatMap((g) => g.items);
    const customers = new Set(lines.map((i) => i.directory_customer_id || i.gc_code || i.customer_label)).size;
    const cartons = lines.reduce((s, i) => s + (erbil ? remaining(i) : Number(i.boxes || 0)), 0);
    const weight = lines.reduce((s, i) => s + Number((erbil ? i.weight_kg : i.weight_kg ?? i.dubai_weight_kg) || 0), 0);
    const volume = lines.reduce((s, i) => s + Number(i.cbm || 0), 0);
    const onWay = erbil ? loads.filter((l) => l.status === 'shipped') : [];
    const received = (i) => { const d = (i.dubai_received_dates || []).slice(-1)[0] || i.created_at; return d ? kit.day(d) : '—'; };
    const card = (g) => {
      const L = g.load, R = kit.routeOf(L), cbmMode = R.unit === 'cbm', rows = g.items.filter(match);
      if (!rows.length) return '';
      const acts = ['<button class="btn" data-open-load="' + esc(L.id) + '">کردنەوەی بار</button>'];
      if (!erbil && (can.origins || []).includes(place) && L.status === 'receiving') acts.unshift('<button class="btn primary" data-receive-load="' + esc(L.id) + '">+ وەرگرتنی کاڵا</button>');
      return '<section class="card gcs-wh-load"><div class="card-head"><div><h3>بار ' + kit.ltr(L.load_code) + ' ' + kit.routeBadge(L) + ' ' + kit.statusPill(L.status, R.origin) + '</h3>'
        + '<span class="muted">' + (erbil ? 'گەیشت ' + kit.day(L.arrived_at || L.shipped_at) : 'کرایەوە ' + kit.day(L.opened_at)) + ' · ' + n0(rows.length) + ' ڕیز</span></div><div class="actions">' + acts.join('') + '</div></div>'
        + '<div class="table-wrap"><table class="table gl-table compact"><thead><tr><th>GC</th><th>کڕیار</th><th>جۆر</th><th>' + (erbil ? 'کارتۆن لە هەولێر' : 'کارتۆن') + '</th><th>دانە</th><th>' + (cbmMode ? 'قەبارە' : 'کێش') + '</th>'
        + '<th>' + (erbil ? 'گەیشت' : 'وەرگیرا') + '</th>' + (erbil && money ? '<th>پارەدان</th>' : '<th>وێنە</th>') + '</tr></thead><tbody>'
        + rows.map((i) => '<tr data-item="' + esc(i.id) + '" tabindex="0"><td>' + (i.gc_code ? kit.ltr(i.gc_code) : '—') + '</td><td>' + esc(i.customer_label || '') + '</td><td dir="auto">' + esc(i.item_type || '') + '</td>'
          + '<td>' + (erbil ? n0(remaining(i)) + ' / ' + n0(i.cartons_expected || i.boxes) : n0(i.boxes)) + '</td><td>' + n0(i.pieces) + '</td>'
          + '<td>' + (cbmMode ? (i.cbm == null ? '—' : kit.cbm(i.cbm)) : (i.weight_kg ?? i.dubai_weight_kg) == null ? '—' : kit.kg(i.weight_kg ?? i.dubai_weight_kg)) + '</td>'
          + '<td>' + (erbil ? kit.day(i.erbil_arrived_at) : received(i)) + '</td>'
          + (erbil && money ? '<td>' + kit.payPill(i.payment_status) + '</td>' : '<td>' + n0(erbil ? i.erbil_photo_count : i.dubai_photo_count) + '</td>') + '</tr>').join('')
        + '</tbody></table></div></section>';
    };
    const cards = groups.map(card).join('');
    const about = erbil ? 'ئەو کاڵایانەی گەیشتوونەتە کۆگای هەولێر و هێشتا نەگەیەندراون، بە پێی بار. دوای گەیاندن لێرە دەردەچن.'
      : 'ئەو کاڵایانەی ئێستا لە کۆگای ' + PLACE[place][0] + 'ن و هێشتا نەنێردراون. کاتێک بار دەنێردرێت، لێرە دەردەچێت و دەچێتە مانیفێست.';
    const k = [['بار', n0(groups.length)], ['کڕیار', n0(customers)], ['ڕیز', n0(lines.length)], ['کارتۆن', n0(cartons)], ['کێش', kit.num(weight) + ' kg']];
    if (volume > 0) k.push(['قەبارە', kit.num(volume, 3) + ' CBM']);
    const acts = erbil ? kit.opsBar('') : '';
    root.innerHTML = '<div class="gl gcs">' + back
      + '<div class="gcs-legacy-bar">' + seg('wv', [['stock', 'کاڵای ناو کۆگا', lines.length], ['receipts', 'مێژووی وەرگرتن']], 'stock', 'جۆری لیست') + '</div>'
      + head('کۆگا · ' + PLACE[place][0], esc(label), about)
      + (erbil ? seg('warehouse-origin', ['dubai', 'china', 'usa'].map(o => [o, PLACE[o][0]]), origin, 'سەرچاوەی بار لە هەولێر') : '')
      + acts + '<div class="gcs-onway"><button type="button" class="btn" data-warehouse-shipments>بارەکانی ' + PLACE[erbil ? origin : place][0] + '</button><span>کاڵای ناو کۆگا جیاوازە لە هەموو بارەکان؛ بارە نێردراو و گەیشتووەکان لە لیستی بارەکان بەردەستن.</span></div>' + kpis(k)
      + (onWay.length ? '<div class="gcs-onway"><span>🚚 لە ڕێگان بۆ هەولێر:</span>' + onWay.map((l) => '<button type="button" class="gcs-chip" data-open-load="' + esc(l.id) + '">' + kit.ltr(l.load_code) + ' · ' + esc(kit.oName(kit.routeOf(l).origin)) + ' · ' + n0(l.boxes) + ' کارتۆن</button>').join('') + '</div>' : '')
      + (lines.length ? '<div class="toolbar gcs-toolbar"><input class="field" type="search" data-wh-q placeholder="گەڕان: GC، ناو، جۆر" value="' + esc(query) + '" aria-label="گەڕان لە کۆگا"></div>' : '')
      + (cards || (lines.length ? empty('هیچ ڕیزێک بەم گەڕانە نییە', '') : erbil ? empty('کۆگای هەولێر بەتاڵە', 'هیچ کاڵایەک لە هەولێر چاوەڕێی گەیاندن نییە.')
        : empty('هیچ کاڵایەکی نەنێردراو لە کۆگای ' + PLACE[place][0] + ' نییە', related.some(l => SHIPPED.includes(l.status)) ? 'بارە نێردراو یان گەیشتووەکان هەن؛ لە «بارەکانی ' + PLACE[place][0] + '» بیانبینە. ئەمە بە مانای نەبوونی بار نییە.' : 'ئەمە تەنها کاڵای ناو کۆگا پیشان دەدات، نەک هەموو بارەکان.')))
      + '</div>';
    bindBack();
    root.querySelector('[data-warehouse-shipments]').onclick = async () => {
      await window.gcStaffLoadTab('shipments');
      branchLoads(erbil ? origin : place).catch(error => fail(error, () => branchLoads(erbil ? origin : place)));
    };
    root.querySelectorAll('[data-warehouse-origin]').forEach(button => button.onclick = () => {
      mem.set('wh:erbil:origin', button.dataset.warehouseOrigin);
      const open = () => warehouse('erbil', button.dataset.warehouseOrigin);
      open().catch(error => fail(error, open));
    });
    bindSwitch(root, 'wv', 'wh:' + place, again);
    if (erbil) kit.bindOps(root);
    root.querySelector('[data-sec-reload]')?.addEventListener('click', () => again().catch((e) => fail(e, again)));
    const input = root.querySelector('[data-wh-q]');
    input?.addEventListener('change', () => { mem.set(searchKey, input.value.trim()); again().catch((e) => fail(e, again)); });
    root.querySelectorAll('[data-open-load]').forEach((b) => b.addEventListener('click', () => kit.openLoadFrom(b.dataset.openLoad, again, 'کۆگای ' + PLACE[place][0]).catch((e) => kit.fail(e))));
    root.querySelectorAll('[data-receive-load]').forEach((b) => b.addEventListener('click', () => {
      const L = loads.find((l) => l.id === b.dataset.receiveLoad);
      if (L) Promise.resolve(kit.receive(L)).catch((e) => kit.toast(kit.kuError(e?.message), 'bad'));
    }));
    root.querySelectorAll('tr[data-item]').forEach((tr) => {
      const go = () => Promise.resolve(kit.openItem(tr.dataset.item)).catch((e) => kit.toast(kit.kuError(e?.message), 'bad'));
      tr.addEventListener('click', go);
      tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    });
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
    const rows = shown.map((l) => '<tr data-manifest="' + esc(l.id) + '" tabindex="0"><td><b class="gl-code">' + kit.ltr(l.load_code) + '</b></td><td>' + kit.routeBadge(l) + '</td><td>' + kit.statusPill(l.status) + '</td>'
      + '<td>' + kit.day(l.shipped_at) + '</td><td>' + kit.day(l.arrived_at) + '</td><td>' + n0(l.customers) + '</td><td>' + n0(l.lines) + '</td><td>' + n0(l.boxes) + '</td><td>' + measure(l) + '</td>'
      + (money ? '<td>' + kit.U(kit.usd(l.amount_usd)) + '</td>' : '') + '<td><button type="button" class="btn gcs-sheet-btn" data-manifest-open="' + esc(l.id) + '">📄 مانیفێست</button></td></tr>').join('');
    const old = typeof window.gcLandManifestOpen === 'function' ? '<button class="btn ghost" data-old-manifest>📄 مانیفێستی Excel (کۆن)</button>' : '';
    view().innerHTML = '<div class="gl gcs">'
      + head('مانیفێست · بارە نێردراوەکان ← هەولێر', 'مانیفێستی بارە نێردراوەکان', 'هەر بارێک کە وەرگرتنی داخرا و «داخستن و ناردن بۆ هەولێر»ی بۆ کرا، خۆکارانە دێتە ئێرە. مانیفێستی هەر بار چاپ دەکرێت یان بە Excel دادەبەزێت.', old)
      + seg('mo', ORIGINS.map((o) => [o, PLACE[o][2] + ' ' + PLACE[o][0], count(o)]), origin, 'شوێنی ناردن')
      + (modes.length > 1 ? seg('mm', [['all', 'هەموو', mine.length], ...modes.map((m) => [m, kit.MODE[m][1] + ' ' + kit.MODE[m][3], mine.filter((l) => kit.routeOf(l).mode === m).length])], F.manifestMode, 'شێوازی گواستنەوە') : '')
      + (shown.length ? '<div class="table-wrap"><table class="table gl-table"><thead><tr><th>بار</th><th>ڕێگا</th><th>دۆخ</th><th>نێردرا</th><th>گەیشت</th><th>کڕیار</th><th>ڕیز</th><th>کارتۆن</th><th>کێش / قەبارە</th>'
        + (money ? '<th>کۆی $</th>' : '') + '<th></th></tr></thead><tbody>' + rows + '</tbody></table></div>'
        : empty('هێشتا هیچ بارێکی ' + PLACE[origin][0] + ' نەنێردراوە', 'بارەکانی ' + PLACE[origin][0] + ' کە هێشتا لە وەرگرتندان لە «کۆگای ' + PLACE[origin][0] + '» دەبینرێن. دوای «داخستن و ناردن بۆ هەولێر» لێرە دەردەکەون.'))
      + '</div>';
    const root = view();
    root.querySelectorAll('[data-mo]').forEach((b) => b.addEventListener('click', () => { F.manifest = b.dataset.mo; F.manifestMode = 'all'; mem.set('manifest', F.manifest); manifest().catch((e) => fail(e, manifest)); }));
    root.querySelectorAll('[data-mm]').forEach((b) => b.addEventListener('click', () => { F.manifestMode = b.dataset.mm; manifest().catch((e) => fail(e, manifest)); }));
    root.querySelector('[data-sec-reload]')?.addEventListener('click', () => manifest().catch((e) => fail(e, manifest)));
    root.querySelector('[data-old-manifest]')?.addEventListener('click', () => window.gcLandManifestOpen?.());
    root.querySelectorAll('tr[data-manifest]').forEach((tr) => {
      const go = () => manifestSheet(tr.dataset.manifest).catch((e) => fail(e, manifest));
      tr.addEventListener('click', go);
      tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    });
  }

  // One load's manifest: customers, goods, cartons and weight, ready to print or export.
  async function manifestSheet(id) {
    const kit = K();
    const r = await kit.api('?view=load&id=' + encodeURIComponent(id));
    kit.state.can = r.can || kit.state.can;
    const L = r.load, R = kit.routeOf(L), byCbm = R.unit === 'cbm', t = r.summary?.total || {};
    const items = [...(r.items || [])].sort((a, b) => String(a.gc_code || a.customer_label || '').localeCompare(String(b.gc_code || b.customer_label || ''), 'en', { numeric: true }) || String(a.item_type).localeCompare(String(b.item_type)));
    const arrived = ['arrived', 'closed'].includes(L.status);
    const unit = (i) => byCbm ? (i.cbm == null ? '—' : kit.num(i.cbm, 3)) : (i.weight_kg ?? i.dubai_weight_kg) == null ? '—' : kit.num(i.weight_kg ?? i.dubai_weight_kg);
    const route = kit.MODE[R.mode][1] + ' ' + kit.MODE[R.mode][3] + ' · ' + kit.oName(R.origin) + ' ← هەولێر';
    const carrier = L.carrier_name || 'DARGUL';
    const totals = [['کڕیار', n0(t.customers)], ['ڕیز', n0(t.lines)], ['کارتۆن', n0(t.boxes)], ['دانە', n0(t.pieces)], ['کێش', kit.num(t.weight_kg) + ' kg']];
    if (byCbm) totals.push(['قەبارە', kit.num(t.cbm, 3) + ' CBM']);
    if (arrived && Number(L.cartons_expected) > 0) totals.push(['کارتۆن لە هەولێر', n0(L.cartons_in_erbil) + ' / ' + n0(L.cartons_expected)]);
    const tableRows = items.map((i, n) => '<tr><td>' + (n + 1) + '</td><td dir="ltr">' + esc(i.gc_code || '—') + '</td><td>' + esc(i.customer_label || '') + '</td><td dir="auto">' + esc(i.item_type || '') + '</td>'
      + '<td>' + n0(i.boxes) + '</td><td>' + n0(i.pieces) + '</td><td dir="ltr">' + esc(unit(i)) + '</td>' + (arrived ? '<td>' + n0(i.cartons_in_erbil) + '/' + n0(i.cartons_expected || i.boxes) + '</td>' : '') + '</tr>').join('');
    const thead = '<tr><th>#</th><th>GC</th><th>کڕیار</th><th>جۆری کاڵا</th><th>کارتۆن</th><th>دانە</th><th>' + (byCbm ? 'CBM' : 'کێش kg') + '</th>' + (arrived ? '<th>لە هەولێر</th>' : '') + '</tr>';
    const back = () => manifest().catch((e) => fail(e, manifest));
    own('manifest', manifest, 'مانیفێست');
    view().innerHTML = '<div class="gl gcs">'
      + '<div class="section-head"><div><button class="btn ghost gl-back" data-back>→ مانیفێستی ' + esc(PLACE[R.origin]?.[0] || '') + '</button><div class="eyebrow">مانیفێستی کارگۆ · ' + esc(PLACE[R.origin]?.[0] || '') + ' ← هەولێر</div>'
      + '<h1>مانیفێستی بار ' + kit.ltr(L.load_code) + ' ' + kit.statusPill(L.status) + ' ' + kit.routeBadge(L) + '</h1>'
      + '<p>کرایەوە ' + kit.day(L.opened_at) + (L.shipped_at ? ' · نێردرا ' + kit.day(L.shipped_at) : '') + (L.arrived_at ? ' · گەیشت ' + kit.day(L.arrived_at) : '') + ' · ' + esc(carrier) + '</p></div>'
      + '<div class="actions"><button class="btn primary" data-print>🖨 چاپکردن</button><button class="btn" data-xlsx>Excel ⬇</button><button class="btn" data-open-load>کردنەوەی بار</button></div></div>'
      + kpis(totals)
      + (items.length ? '<div class="table-wrap"><table class="table gl-table compact gcs-manifest-table"><thead>' + thead + '</thead><tbody>' + tableRows + '</tbody></table></div>' : empty('ئەم بارە هیچ ڕیزێکی تێدا نییە', ''))
      + '</div>';
    const root = view();
    root.querySelector('[data-back]').addEventListener('click', back);
    root.querySelector('[data-open-load]').addEventListener('click', () => kit.openLoadFrom(L.id, () => manifestSheet(L.id), 'مانیفێستی بار ' + L.load_code).catch((e) => kit.fail(e)));
    root.querySelector('[data-print]').addEventListener('click', () => {
      const print = OPS()?.printSheet;
      if (typeof print !== 'function') { kit.toast('چاپکردن ئامادە نییە؛ پەڕەکە نوێ بکەرەوە', 'bad'); return; }
      print('<div class="gco-inv gcs-manifest-print" dir="rtl">'
        + '<header><div class="gco-inv-brand"><img src="/invoice-logo.png" alt=""><div><b>Globall Cloud</b><small>کارگۆ و گواستنەوە · هەولێر</small></div></div>'
        + '<div class="gco-inv-title"><h2>مانیفێستی بار</h2><small dir="ltr">CARGO MANIFEST</small><span dir="ltr">' + esc(L.load_code) + '</span><span>' + kit.day(new Date().toISOString()) + '</span></div></header>'
        + '<section class="gco-inv-to"><div><small>ڕێگا</small><b>' + esc(route) + '</b></div><div><small>گواستنەوە</small><b dir="ltr">' + esc(carrier) + '</b></div>'
        + '<div><small>نێردرا</small><b>' + kit.day(L.shipped_at) + '</b></div>' + (L.arrived_at ? '<div><small>گەیشت</small><b>' + kit.day(L.arrived_at) + '</b></div>' : '') + '</section>'
        + '<table><thead>' + thead + '</thead><tbody>' + tableRows + '</tbody></table>'
        + '<section class="gco-inv-sum">' + totals.map(([k, v]) => '<div><span>' + esc(k) + '</span><b dir="ltr">' + esc(v) + '</b></div>').join('') + '</section>'
        + '<section class="gcs-sign"><div><span>نێرەر</span><i></i></div><div><span>گواستنەوە</span><i></i></div><div><span>وەرگر لە هەولێر</span><i></i></div></section>'
        + '<footer>Globall Cloud · globallcloud.com</footer></div>');
    });
    root.querySelector('[data-xlsx]').addEventListener('click', (e) => exportManifest(e.currentTarget).catch((err) => kit.toast(kit.kuError(err?.message), 'bad')));
    async function exportManifest(button) {
      const rows = items.map((i, n) => {
        const row = { '#': n + 1, GC: i.gc_code || '', 'کڕیار': i.customer_label || '', 'جۆر': i.item_type || '', 'کارتۆن': Number(i.boxes || 0), 'دانە': Number(i.pieces || 0) };
        row['کێش kg'] = (i.weight_kg ?? i.dubai_weight_kg) ?? '';
        if (byCbm) row.CBM = i.cbm ?? '';
        if (arrived) row['لە هەولێر'] = Number(i.cartons_in_erbil || 0);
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

  async function render(tab, { force = false, shipments, warehouses, shipmentData, shipmentOpen } = {}) {
    if (!K()) throw new Error('بەشی کارگۆ بار نەبوو. پەڕەکە نوێ بکەرەوە.');
    legacy = { shipments, warehouses, shipmentData, shipmentOpen };
    const kit = K(), S = kit.state;
    // A refresh keeps the load or Erbil page this tab had open.
    if (force && S.ctx === tab && (S.loadId || S.page) && !REGION_TABS[tab]) return kit.rerender();
    if (REGION_TABS[tab]) return typeof shipmentData === 'function' ? branchLoads(REGION_TABS[tab]) : kit.renderRegion(REGION_TABS[tab], { force, tab });
    const run = tab === 'shipments' ? allLoads : tab === 'warehouses' ? warehousePlaces : tab === 'loads-erbil' ? (typeof shipmentData === 'function' ? () => branchLoads('erbil') : erbilCargo) : tab === 'manifest' ? manifest
      : WAREHOUSE_TABS[tab] ? () => warehouse(WAREHOUSE_TABS[tab], force && S.ctx === 'wh-erbil' ? mem.get('wh:erbil:origin', '') : '', force && S.ctx === 'wh-erbil' && mem.get('wh:erbil', 'stock') === 'receipts') : null;
    if (!run) throw new Error('Unknown section');
    return run();
  }

  window.gcCargoSections = Object.freeze({ render, tabs: TABS, places: PLACE });
})();
