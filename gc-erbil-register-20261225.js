/*
 * Globall Cloud — loads and goods registered in Erbil.
 * When the origin could not register them, a super admin or an admin enters them where they arrived: first the load
 * (where it came from, the days its goods are from, the totals), then the goods of each customer.
 * cargo-loads checks who may do this and every rule again.
 * window.gcErbilRegister = { load(existing, open), goods(load), card(load, items) }
 */
(() => {
  'use strict';
  const kit = window.gcCargoKit;
  if (!kit || window.gcErbilRegister) return;
  const { esc, ltr, U, num, usd, iqd } = kit;
  const uiText = value => window.GCLocale?.text(value) ?? value;
  const me = () => window.gcStaffIdentity?.id;
  const nameKey = v => String(v || '').trim().toUpperCase();
  const btn = (label, attr, style = '') => '<button type="button" class="btn ' + style + '" ' + attr + '>' + label + '</button>';
  const box = (id, label, control, style = '') => '<div class="form-field ' + style + '"><label for="' + id + '">' + label + '</label>' + control + '</div>';
  const input = (id, attrs, value = '') => '<input id="' + id + '" class="field" autocomplete="off" value="' + esc(value ?? '') + '" ' + attrs + '>';
  // "12 / 40 کارتۆن" is one text: every language puts its own form of the word, and the figures keep their order.
  const amountOf = (figures, word) => '<span>\u2066' + figures + '\u2069 ' + word + '</span>';
  const NUMBER = 'dir="ltr" inputmode="decimal" maxlength="12"', COUNT = NUMBER.replace('decimal', 'numeric') + ' enterkeyhint="next"';

  // Iraq keeps one time all year. The day of Erbil counts, wherever the phone is.
  const erbilDay = v => new Date(new Date(v).getTime() + 3 * 3600_000).toISOString().slice(0, 10);
  const short = d => Number(d.slice(8)) + '/' + Number(d.slice(5, 7));
  const dayList = days => days.map(d => U(short(d))).join(' · ');

  // Counts and totals: "1,250" is a thousand. null = nothing typed, NaN = not a number.
  const figure = (v, places) => {
    const t = String(v ?? '').normalize('NFKC').replace(/[\u0660-\u0669\u06F0-\u06F9]/g, c => String(c.charCodeAt(0) & 0xF)).replace(/\s/g, '')
      .replace(/[,\u060C\u066C](?=\d{3}(?!\d))/g, '').replace(/[,\u060C\u066B]/g, '.');
    const n = /^\d{0,7}(\.\d{0,3})?$/.test(t) ? Number(t) : NaN;
    return Number.isNaN(n) || (!places && !Number.isInteger(n)) ? NaN : Number(n.toFixed(places)) || null;
  };

  // "3 customers · 12 / 40 cartons · 310 / 1,250 kg": what is registered, beside what Erbil was told.
  function progress(L, items) {
    const byCbm = kit.routeOf(L).unit === 'cbm', places = byCbm ? 3 : 2;
    const sum = key => Number(items.reduce((s, i) => s + Number(i[key] || 0), 0).toFixed(3));
    const part = (have, want, digits, unit) => {
      const text = unit(num(have, digits) + (want ? ' / ' + num(want, digits) : ''));
      return want && have > Number(want) ? '<b class="gcwg-warn">' + text + '</b>' : text;
    };
    return amountOf(num(new Set(items.map(i => i.directory_customer_id || nameKey(i.customer_label))).size, 0), 'کڕیار') + ' · '
      + part(sum('boxes'), L.declared_cartons, 0, t => amountOf(t, 'کارتۆن')) + ' · '
      + part(sum(byCbm ? 'cbm' : 'weight_kg'), byCbm ? L.declared_cbm : L.declared_weight_kg, places, t => U(t + (byCbm ? ' CBM' : ' kg')));
  }
  const card = (L, items) => !L?.registered_in_erbil ? '' : '<section class="gcer-card" data-er-card><div><b>لە هەولێر تۆمارکراوە</b>'
    + (L.goods_dates?.length ? '<div><span>کاڵای ڕۆژانی</span> ' + dayList(L.goods_dates) + '</div>' : '') + '<div>' + progress(L, items) + '</div></div>'
    + (kit.state.can?.register && L.status !== 'closed' ? btn('گۆڕینی زانیاری', 'data-er-edit') : '') + '</section>';

  // A dialog belongs to the person who opened it. `gone` runs once, however it was closed.
  function watch(m, owner, gone = () => {}) {
    const other = () => { if (m.isConnected && me() !== owner) kit.closeModal(); };
    const observer = new MutationObserver(() => {
      if (m.isConnected) return;
      observer.disconnect(); window.removeEventListener('gc:staff-verified', other); gone();
    });
    window.addEventListener('gc:staff-verified', other);
    observer.observe(document.body, { childList: true });
  }
  const speaker = el => (html = '', tone = '', field = null) => {
    el.className = 'gcwg-note ' + tone; el.innerHTML = html;
    field?.focus();
  };
  const failed = e => esc(kit.kuError(e?.message));

  // The days of a month as a plain grid, because staff say "goods of the 17th, the 18th and the 19th".
  function dayPicker(root, chosen, until) {
    const q = s => root.querySelector(s), grid = q('[data-er-grid]');
    let month = (chosen.at(-1) || until()).slice(0, 7);
    const step = n => { const [y, mo] = month.split('-').map(Number); return new Date(Date.UTC(y, mo - 1 + n, 1)).toISOString().slice(0, 7); };
    function paint() {
      for (const b of grid.children) {
        const d = b.dataset.erDay, on = chosen.includes(d);
        b.setAttribute('aria-pressed', String(on)); b.classList.toggle('primary', on);
        b.disabled = !on && d > until();
      }
      q('[data-er-month="1"]').disabled = step(1) > until().slice(0, 7);
      q('[data-er-chosen]').innerHTML = chosen.length ? '<b>' + num(chosen.length, 0) + ' ڕۆژ</b>: ' + dayList(chosen)
        : '<span class="muted">ئەو ڕۆژانە هەڵبژێرە کە کاڵاکان تێیدا وەرگیراون.</span>';
    }
    function draw() {
      const [y, mo] = month.split('-').map(Number), last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
      q('[data-er-title]').innerHTML = '<span>مانگی</span> ' + U(mo + ' / ' + y);
      grid.innerHTML = Array.from({ length: last }, (_, i) => {
        const d = month + '-' + String(i + 1).padStart(2, '0');
        return btn(i + 1, 'data-er-day="' + d + '" aria-label="' + short(d) + '/' + y + '"');
      }).join('');
      paint();
    }
    root.addEventListener('click', e => {
      const b = e.target.closest('button'), d = b?.dataset.erDay;
      if (b?.dataset.erMonth) { month = step(Number(b.dataset.erMonth)); draw(); }
      if (!d) return;
      chosen.splice(0, chosen.length, ...(chosen.includes(d) ? chosen.filter(x => x !== d) : [...chosen, d].sort()));
      paint();
    });
    draw();
    return paint;
  }

  // ---------- the load ----------
  // open(id) shows a load page; the section that opened this form decides where «back» leads.
  function load(existing = null, open = kit.openLoad) {
    const owner = me();
    if (!owner || !kit.state.can?.register) return;
    const today = erbilDay(Date.now()), routes = kit.allRoutes(), key = r => r.origin + '/' + r.mode;
    const E = existing || {}, chosen = [...(E.goods_dates || [])].sort();
    const m = kit.modal(existing ? '<span>گۆڕینی زانیاریی بار</span> ' + ltr(E.load_code) : 'تۆمارکردنی بار لە هەولێر',
      '<form class="gcwg gcer" data-er-load novalidate><div class="gcer-grid">'
      + (existing ? '' : box('gcerRoute', 'لە کوێوە هاتووە؟', '<select id="gcerRoute" class="field">' + routes.map(r => '<option value="' + key(r) + '">' + esc(kit.routeText(r)) + '</option>').join('') + '</select>', 'gcer-wide'))
      + box('gcerCode', 'ژمارەی بار', input('gcerCode', 'dir="ltr" maxlength="40"', E.load_code))
      + box('gcerArrived', 'ڕۆژی گەیشتن بە هەولێر', input('gcerArrived', 'type="date" max="' + today + '"', E.arrived_at ? erbilDay(E.arrived_at) : today))
      + '</div><fieldset class="gcer-days" data-er-days><legend>کاڵای چەندی مانگی تێدایە؟</legend><div class="gcer-month">'
      + btn('‹', 'data-er-month="-1" aria-label="مانگی پێشوو"', 'ghost') + '<b data-er-title aria-live="polite"></b>' + btn('›', 'data-er-month="1" aria-label="مانگی داهاتوو"', 'ghost')
      + '</div><div class="gcer-week" data-er-grid></div><p data-er-chosen></p></fieldset><div class="gcer-grid">'
      + box('gcerCartons', 'کۆی کارتۆن', input('gcerCartons', COUNT, E.declared_cartons)) + box('gcerKg', 'کۆی کێش (kg)', input('gcerKg', NUMBER, E.declared_weight_kg))
      + '<div data-er-volume>' + box('gcerCbm', 'کۆی قەبارە (CBM)', input('gcerCbm', NUMBER, E.declared_cbm)) + '</div></div>'
      + '<details' + (E.shipped_at || E.notes ? ' open' : '') + '><summary>زیاتر</summary><div class="gcer-grid">'
      + box('gcerShipped', 'ڕۆژی بەڕێکەوتن', input('gcerShipped', 'type="date" max="' + today + '"', E.shipped_at ? erbilDay(E.shipped_at) : ''))
      + box('gcerNotes', 'تێبینی', input('gcerNotes', 'maxlength="300"', E.notes)) + '</div></details>'
      + '<div class="gcwg-note" data-er-note role="status"></div><div class="modal-foot"><button type="submit" class="btn primary">'
      + (existing ? 'پاشەکەوتکردن' : 'تۆمارکردن و دانانی کاڵاکان') + '</button><button type="button" class="btn" data-close>پاشگەزبوونەوە</button>'
      + (existing && !Number(E.lines) ? btn('سڕینەوەی ئەم بارە', 'data-er-delete', 'danger') : '') + '</div></form>');
    watch(m, owner);
    const form = m.querySelector('[data-er-load]'), q = s => form.querySelector(s), say = speaker(q('[data-er-note]'));
    const route = q('#gcerRoute'), code = q('#gcerCode'), arrived = q('#gcerArrived'), shipped = q('#gcerShipped');
    const R = () => existing ? kit.routeOf(existing) : routes.find(r => key(r) === route.value);
    const until = () => shipped.value || arrived.value || today;
    const paint = dayPicker(q('[data-er-days]'), chosen, until);
    const ids = {};               // one id for each route: a form sent again after a lost answer finds the load it saved
    let typedCode = Boolean(existing), busy = false;
    const sync = () => {
      if (!typedCode) code.value = kit.suggestCode(R().origin, R().mode);
      q('[data-er-volume]').hidden = R().mode !== 'sea';
    };
    sync();
    route?.addEventListener('change', sync);
    form.addEventListener('input', e => {
      if (e.target === code) typedCode = true;
      if (e.target === arrived || e.target === shipped) paint();
      say();
    });
    const lock = on => { busy = on; form.querySelectorAll('[type=submit],[data-er-delete]').forEach(b => { b.disabled = on; }); };
    async function run(work) {
      if (busy || me() !== owner) return;
      lock(true);
      try { await work(); } catch (e) {
        const other = e?.body?.code === 'load_exists' && e.body.load;
        say(failed(e) + (other ? ' ' + btn('<span>کردنەوەی بار</span> ' + ltr(other.load_code), 'data-er-open') : ''), 'bad');
        q('[data-er-open]')?.addEventListener('click', () => { kit.closeModal(); open(other.id).catch(kit.fail); });
      } finally { lock(false); }
    }
    form.addEventListener('submit', e => {
      e.preventDefault();
      const numbers = [['#gcerCartons', 0], ['#gcerKg', 2], ...(R().mode === 'sea' ? [['#gcerCbm', 3]] : [])].map(([s, places]) => [q(s), figure(q(s).value, places)]);
      const wrong = numbers.find(([, n]) => Number.isNaN(n)), late = chosen.filter(d => d > until());
      if (!arrived.value) return say('ڕۆژی گەیشتن بنووسە.', 'bad', arrived);
      if (wrong) return say('ژمارەیەکی دروست بنووسە.', 'bad', wrong[0]);
      if (late.length) return say('<span>ڕۆژی کاڵا ناکرێت لە دوای ڕۆژی بەڕێکەوتن یان گەیشتنی بار بێت:</span> ' + dayList(late), 'bad');
      const facts = { load_code: code.value.trim(), arrived_on: arrived.value, shipped_on: shipped.value || null, goods_dates: [...chosen],
        cartons: numbers[0][1], weight_kg: numbers[1][1], cbm: numbers[2]?.[1] ?? null, notes: q('#gcerNotes').value.trim() || null };
      const change = id => kit.post('update_load', { id, ...facts, load_code: facts.load_code || undefined }, owner);
      return run(async () => {
        if (existing) {
          await change(existing.id);
          kit.closeModal(); kit.toast('پاشەکەوت کرا');
          return kit.refreshLoad(existing.id);
        }
        const { origin, mode } = R(), id = ids[route.value] ||= crypto.randomUUID();
        let saved = await kit.post('erbil_register_load', { id, origin, mode, ...facts }, owner);
        // The first try was saved although its answer got lost: what was changed since then is saved now.
        if (saved.already) saved = await change(id);
        if (!m.isConnected || me() !== owner) return;
        kit.closeModal();
        await open(id).catch(kit.fail);
        if (kit.state.want === id) await goods(saved.load);
      });
    });
    q('[data-er-delete]')?.addEventListener('click', () => {
      if (!busy && confirm(uiText('ئەم بارە بسڕدرێتەوە؟'))) run(async () => {
        await kit.post('erbil_delete_load', { id: existing.id }, owner);
        kit.closeModal(); kit.toast('سڕایەوە');
        await kit.backToLoads();
      });
    });
  }

  // ---------- the goods, one customer and type at a time ----------
  const typeName = v => String(v || '').normalize('NFKC').toUpperCase().replace(/\s+/g, ' ').trim();
  const who = i => (i.gc_code ? ltr(i.gc_code) + ' · ' : '') + '<bdi translate="no">' + esc(i.customer_label) + '</bdi>';
  const count = (boxes, pieces) => Number(boxes) || !Number(pieces) ? amountOf(num(boxes || 0, 0), 'کارتۆن') : amountOf(num(pieces, 0), 'دانە');

  async function goods(load) {
    const owner = me();
    if (!owner || !load?.id || !kit.state.can?.register) return;
    const typed = window.gcCargoOps.typedNumber;
    const m = kit.modal('<span>کاڵاکانی بار</span> ' + ltr(load.load_code),
      '<section class="gcwg gcer" data-er-goods aria-busy="true"><p class="muted" role="status">زانیاریی بارەکان بار دەکرێت…</p></section>', { wide: true });
    const area = m.querySelector('[data-er-goods]'), path = '?view=load&id=' + encodeURIComponent(load.id);
    const shown = () => m.isConnected && me() === owner;
    let busy = false, changed = false;
    const finish = () => { if (changed && !busy && !m.isConnected && me() === owner) kit.refreshLoad(load.id).catch(() => {}); };
    watch(m, owner, finish);
    const read = async () => {
      const r = await kit.api(path, { actorId: owner });
      if (!r?.load?.id || !Array.isArray(r.items)) throw new Error('وردەکاریی بارەکە بە تەواوی نەگەیشت.');
      return r;
    };
    let data;
    try { data = await read(); } catch (e) {
      if (!shown()) return;
      area.removeAttribute('aria-busy');
      area.innerHTML = '<p class="gcwg-note bad" role="alert">' + failed(e) + '</p>' + btn('نوێکردنەوە', 'data-er-again');
      area.querySelector('button').onclick = () => goods(load);
      return;
    }
    if (!shown()) return;
    const L = data.load, R = kit.routeOf(L), byCbm = R.unit === 'cbm', unit = byCbm ? 'CBM' : 'kg', fx = Number(L.fx_iqd_per_usd || 1680), days = L.goods_dates || [];
    const measure = i => byCbm ? i.cbm : i.weight_kg, measured = i => i.measured ?? (Boolean(i.erbil_arrived_at) && measure(i) != null);
    let lines = data.items;       // the whole load: for the totals and for goods that are already on it
    // On a load that the origin registered, only what is entered now is listed.
    let entries = L.registered_in_erbil ? [...lines].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).map(item => ({ item })) : [];

    area.innerHTML = (L.registered_in_erbil ? '<p class="gcer-progress" data-er-progress role="status"></p>' : '') + '<div data-er-last></div>'
      + '<form class="gcer" data-er-form novalidate><div class="gl-who">' + box('gcerGc', 'کۆدی کڕیار (GC)', input('gcerGc', 'dir="ltr" placeholder="GC-1234" maxlength="34" enterkeyhint="next"'))
      + '<div class="gl-customer" data-er-customer aria-live="polite"></div>'
      + '<label class="gl-check"><input type="checkbox" data-er-nocode> کڕیاری بێ کۆد (کۆمپانیا یان ناوی دیکە)</label>'
      + '<div data-er-named hidden>' + box('gcerName', 'ناوی کڕیار', input('gcerName', 'maxlength="120" enterkeyhint="next"')) + '</div></div>'
      + '<div class="gcer-grid">' + box('gcerType', 'جۆری کاڵا', input('gcerType', 'dir="ltr" list="gcerTypes" maxlength="40" enterkeyhint="next"') + '<datalist id="gcerTypes"></datalist>', 'gcer-wide')
      + box('gcerBoxes', 'کارتۆن', input('gcerBoxes', COUNT)) + box('gcerPieces', 'دانە', input('gcerPieces', COUNT))
      + (byCbm ? box('gcerVolume', 'قەبارە (CBM)', input('gcerVolume', NUMBER + ' enterkeyhint="next"')) : '') + box('gcerWeight', 'کێش (kg)', input('gcerWeight', NUMBER))
      + box('gcerRate', '<span>نرخ</span> ' + U('$/' + unit), input('gcerRate', NUMBER)) + '</div>'
      + (days.length > 1 ? '<fieldset class="gcer-days"><legend>کاڵای چەندی مانگە؟</legend><div class="gcer-picks">'
        + days.map(d => btn(U(short(d)), 'data-er-pick="' + d + '" aria-pressed="false"')).join('') + '</div></fieldset>' : '')
      + '<div class="gcwg-sum" data-er-sum></div><div data-er-twin></div><div class="gcwg-note" data-er-note role="status"></div>'
      + '<div class="gcer-acts"><button type="submit" class="btn primary">تۆمارکردن</button>'
      + '<label class="btn gcwg-photo"><input type="file" id="gcerPhoto" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" capture="environment" multiple><span>وێنە</span></label>'
      + '<button type="button" class="btn" data-close>داخستن</button></div>'
      + '<div class="gl-thumbs gcwg-thumbs" data-thumbs></div><small data-photo-note hidden></small></form><div data-er-list></div>';
    area.removeAttribute('aria-busy');
    const form = area.querySelector('[data-er-form]'), q = s => form.querySelector(s), say = speaker(q('[data-er-note]'));
    const gc = q('#gcerGc'), owns = q('[data-er-customer]'), nocode = q('[data-er-nocode]'), name = q('#gcerName'), type = q('#gcerType'), boxes = q('#gcerBoxes'), pieces = q('#gcerPieces');
    const volume = q('#gcerVolume'), weight = q('#gcerWeight'), rate = q('#gcerRate'), first = volume || weight, twinBox = q('[data-er-twin]'), photos = kit.bindPhotos(form, 'gcerPhoto');
    let customer = null, asked = '', looking = null, timer = 0;       // who the code belongs to
    let prices = {}, sure = '', addTo = null, request = '', sent = '', usualType = '';

    kit.api('?view=rates&origin=' + R.origin + '&mode=' + R.mode, { actorId: owner }).then(r => {
      const types = r.types || [];
      prices = Object.fromEntries(types.map(t => [t.item_type, t.sell_usd_per_kg]));
      q('#gcerTypes').innerHTML = types.filter(t => t.is_active !== false).map(t => '<option value="' + esc(t.item_type) + '">').join('');
      amount();
    }).catch(() => {});           // the server knows the prices; here they are only shown earlier
    const listed = () => customer?.rates?.find(r => r.origin === R.origin && r.mode === R.mode && r.item_type === typeName(type.value))?.sell_usd_per_kg ?? prices[typeName(type.value)] ?? null;
    function amount() {
      const qty = typed(first.value, byCbm ? 3 : 2), price = typed(rate.value) || listed();
      rate.placeholder = listed() == null ? '' : num(listed());
      q('[data-er-sum]').innerHTML = !(qty > 0) || !type.value.trim() ? '' : price == null
        ? '<span class="muted">ئەگەر نرخ نەنووسیت، لە لیستی نرخەکان وەردەگیرێت.</span>'
        : U(num(qty, 3) + ' ' + unit + ' × ' + num(price) + '$ = ' + usd(qty * price) + ' · ' + iqd(qty * price * fx));
    }

    // The name of the customer is seen before anything is saved.
    function lookup() {
      clearTimeout(timer);
      const value = gc.value.trim(), current = () => asked === value;
      asked = value; customer = null;
      owns.innerHTML = '<span class="muted">' + (value ? 'گەڕان…' : 'کۆد بنووسە، ناوی کڕیار دەردەکەوێت.') + '</span>';
      looking = !value ? null : kit.api('?view=customer&code=' + encodeURIComponent(value), { actorId: owner }).then(r => {
        if (!current()) return;
        customer = r.customer || null;
        owns.innerHTML = customer ? '<b translate="no" dir="auto">' + esc(customer.name || '') + '</b> ' + ltr(customer.gc_code) : '<span class="pill red">ئەم کۆدە نەدۆزرایەوە</span>';
        amount();
      }, e => { if (current()) { asked = ''; owns.innerHTML = '<span class="pill red">' + failed(e) + '</span>'; } });
      return looking;
    }
    lookup();
    gc.addEventListener('input', () => { clearTimeout(timer); asked = ''; customer = null; owns.innerHTML = '<span class="muted">گەڕان…</span>'; timer = setTimeout(lookup, 300); });
    function named() {
      gc.disabled = owns.hidden = nocode.checked;
      q('[data-er-named]').hidden = !nocode.checked;
      amount();
    }
    nocode.addEventListener('change', () => { named(); (nocode.checked ? name : gc).focus(); });

    function draw() {
      const progressBox = area.querySelector('[data-er-progress]');
      if (progressBox) progressBox.innerHTML = progress(L, lines);
      const html = ({ item: i, reply: r }) => '<article class="gcer-line" data-er-line="' + esc(i.id) + '"><div class="gcwg-who"><b>' + who(i) + '</b><div class="muted"><bdi translate="no">'
        + esc(i.item_type) + '</bdi> · ' + count(i.boxes, i.pieces) + '</div></div><div class="gcwg-done"><span>'
        + (measure(i) == null ? '<span class="gcwg-warn">نەکێشراو</span>' : '<b>' + U(num(measure(i), 3) + ' ' + unit) + '</b>'
          + (i.rate_usd_per_kg == null ? ' · <span class="gcwg-warn">نرخی ئەم جۆرە دیاری نەکراوە.</span>' : ' · ' + U(usd(i.amount_usd) + ' · ' + iqd(Number(i.amount_usd || 0) * fx)))) + '</span>'
        + (r?.notification?.queued ? '<span class="gco-ok">کڕیار ئاگادار کرایەوە</span>' : r && !r.customer?.whatsapp_phone ? '<span class="gcwg-warn">ژمارەی مۆبایلی کڕیار تۆمار نەکراوە.</span>' : '')
        + '<div class="gcwg-acts">' + (r?.customer?.whatsapp_phone ? btn('ناردن بە واتسەپ', 'data-er-wa', r.notification?.queued ? '' : 'primary') : '')
        + (r?.sticker_set?.stickers?.length && window.gcCargoStickers ? btn('ستیکەر', 'data-er-stickers-open') : '')
        + (r ? '' : btn('بینین', 'data-er-item')) + (r && i.registered_in_erbil ? btn('سڕینەوە', 'data-er-remove', 'ghost') : '') + '</div></div><div class="gcer-stickers" data-er-stickers></div></article>';
      const fresh = entries[0]?.reply ? 1 : 0;       // the line saved last stands above the form
      area.querySelector('[data-er-last]').innerHTML = entries.slice(0, fresh).map(html).join('');
      area.querySelector('[data-er-list]').innerHTML = entries.slice(fresh).map(html).join('');
    }
    draw();
    area.addEventListener('click', async e => {
      const b = e.target.closest('[data-er-line] button[type=button]'), id = b?.closest('[data-er-line]').dataset.erLine, entry = entries.find(x => x.item.id === id), d = b?.dataset;
      if (!entry || !shown()) return;
      if ('erItem' in d) return kit.openItem(id).catch(kit.fail);
      if ('erStickersOpen' in d) { window.gcCargoStickers.mount(b.closest('[data-er-line]').querySelector('[data-er-stickers]'), entry.reply.sticker_set); b.hidden = true; }
      if ('erWa' in d) {
        const text = entry.reply.whatsapp_text || '';
        if (entry.files.length && await kit.shareFiles(entry.files, text)) return;
        window.open(kit.waLink(entry.reply.customer.whatsapp_phone, text), '_blank', 'noopener');
      }
      if ('erRemove' in d && confirm(uiText('ئەم ڕیزە و وێنەکانی بسڕدرێنەوە؟'))) {
        b.disabled = true;
        try {
          await kit.post('delete_item', { id }, owner);
          lines = lines.filter(i => i.id !== id); entries = entries.filter(x => x.item.id !== id); changed = true;
          if (shown()) draw(); else finish();
        } catch (err) { b.disabled = false; kit.toast(kit.kuError(err?.message), 'bad'); }
      }
    });

    // The same customer and type is already on the load. Staff add to it on purpose; goods that left cannot grow.
    function showTwin(line, v) {
      const extra = byCbm ? v.cbm : v.weight, has = measured(line);
      if (has && !extra && !line.locked && !line.delivered_at) return say('<span>کاڵای پێشووی ئەم کڕیارە کێشراوە.</span> <span>' + (byCbm ? 'قەبارە بنووسە.' : 'کێش بنووسە.') + '</span>', 'warn', first);
      const describe = (n, p, qty) => count(n, p) + (qty == null ? '' : ' · ' + U(num(qty, 3) + ' ' + unit));
      let html = '<div><span>ئەم کڕیارە پێشتر ئەم جۆرەی لەم بارەدا هەیە:</span> <b>' + describe(line.boxes, line.pieces, measure(line)) + '</b></div><div>';
      if (line.locked || line.delivered_at) {
        const used = lines.filter(i => i.customer_label === line.customer_label).map(i => i.item_type);
        let n = 2;
        while (used.includes(v.type + ' ' + n)) n++;
        html += (line.locked === 'out' ? 'بۆ گەیاندن دەرچووە و ناگۆڕدرێت.' : 'گەیەندراوە و ناگۆڕدرێت.') + '</div>'
          + btn('<span>تۆماری بکە وەک</span> ' + U(v.type + ' ' + n), 'data-er-as="' + esc(v.type + ' ' + n) + '"', 'primary');
      } else html += (has ? '<span>دوای زیادکردن:</span> <b>' + describe(Number(line.boxes) + (v.boxes || 0), Number(line.pieces) + (v.pieces || 0), Number(measure(line)) + extra) + '</b>'
        : 'هێشتا نەکێشراوە؛ تەنها کارتۆنەکان زیاد دەکرێن و هەمووی پێکەوە دەکێشرێت.') + '</div>' + btn('زیادی بکە', 'data-er-add', 'primary');
      twinBox.innerHTML = '<div class="gcer-twin">' + html + '</div>';
      twinBox.querySelector('[data-er-add]')?.addEventListener('click', () => { addTo = line.id; save(); });
      twinBox.querySelector('[data-er-as]')?.addEventListener('click', e => {
        usualType = v.type; type.value = e.currentTarget.dataset.erAs;
        if (!rate.value.trim() && line.rate_usd_per_kg != null) rate.value = String(line.rate_usd_per_kg);   // the new name has no price of its own
        save();
      });
    }

    const lock = on => { form.querySelectorAll('input,button:not([data-close])').forEach(x => { x.disabled = on; }); if (!on) gc.disabled = nocode.checked; };
    async function save() {
      if (busy || !shown()) return;
      say(); twinBox.innerHTML = '';
      const v = { label: name.value.trim(), type: typeName(type.value), boxes: figure(boxes.value, 0), pieces: figure(pieces.value, 0),
        weight: typed(weight.value), cbm: byCbm ? typed(volume.value, 3) : null, rate: typed(rate.value) };
      const code = gc.value.trim();
      let after = null, title = v.label, held = null;
      busy = true;
      try {
        if (nocode.checked) customer = null;
        else if (code) await (asked === code ? looking : lookup());
        if (!shown()) return;
        if (nocode.checked ? !v.label : !customer) return say(!nocode.checked && code ? 'ئەم کۆدە نەدۆزرایەوە' : 'کۆدی کڕیار یان ناوی کڕیار بنووسە.', 'bad', nocode.checked ? name : gc);
        if (!v.type) return say('جۆری کاڵا بنووسە.', 'bad', type);
        const wrong = [[boxes, v.boxes], [pieces, v.pieces], [volume, v.cbm], [weight, v.weight], [rate, v.rate]].find(([, n]) => Number.isNaN(n));
        if (wrong) return say('ژمارەیەکی دروست بنووسە.', 'bad', wrong[0]);
        if (!v.boxes && !v.pieces) return say('ژمارەی کارتۆن یان دانە بنووسە.', 'bad', boxes);
        if (byCbm && v.weight && !v.cbm) return say('قەبارە بنووسە.', 'bad', volume);
        // The customer hears the amount at once, so an unusual number needs a second press.
        const numbers = [v.boxes, v.cbm, v.weight, v.rate].join('/');
        if (((byCbm ? v.cbm : v.weight) / (v.boxes || 1) > (byCbm ? 5 : 100) || v.rate > (byCbm ? 1000 : 50)) && sure !== numbers) {
          sure = numbers;
          return say('ئەم ژمارەیە ئاسایی دیار نییە. ئەگەر ڕاستە، دووبارە پاشەکەوتی بکە.', 'warn');
        }
        const twin = lines.find(i => i.item_type === v.type && (customer ? i.directory_customer_id === customer.id : !i.directory_customer_id && nameKey(i.customer_label) === nameKey(v.label)));
        if (twin && (addTo !== twin.id || (measured(twin) && !measure({ cbm: v.cbm, weight_kg: v.weight })))) return showTwin(twin, v);
        if (twin && !measured(twin)) v.weight = v.cbm = null;       // weighed later, as a whole
        title = customer?.gc_code || v.label;
        held = document.activeElement; lock(true); say('دەنێردرێت…');
        await photos.ready();
        const files = [...photos.files], body = { action: 'erbil_register_line', load_id: L.id, gc_code: customer?.gc_code, customer_label: customer ? null : v.label, item_type: v.type,
          boxes: v.boxes, pieces: v.pieces, weight_kg: v.weight, cbm: v.cbm, rate_usd_per_kg: v.rate, add_to: twin?.id,
          dates: (days.length === 1 ? days : [...form.querySelectorAll('[data-er-pick][aria-pressed=true]')].map(b => b.dataset.erPick)).join(',') };
        // Sent again unchanged, it is the same request, so goods saved before a lost answer are not saved twice.
        const content = JSON.stringify([body, files.map(f => [f.name, f.size, f.lastModified])]);
        if (content !== sent) { sent = content; request = crypto.randomUUID(); }
        const data = new FormData();
        for (const [key, value] of Object.entries({ ...body, request })) if (value) data.append(key, String(value));
        files.forEach(f => data.append('photos', f, f.name));
        let reply;
        try {
          reply = await kit.api('', { method: 'POST', form: data, timeout: 120000, actorId: owner });
          if (!reply?.item?.id) throw new Error('وەرگرتن پشتڕاست نەکرایەوە. دووبارە هەوڵ بدەرەوە.');
        } catch (e) {
          const { code: why, line } = e?.body || {};
          if (!line && !['goods_out', 'already_delivered', 'register_weight', 'line_changed'].includes(why)) throw e;
          addTo = null;                // the goods are not as staff saw them, so staff are asked again
          if (line) lines = lines.filter(i => i.id !== line.id).concat(line);
          else if (why === 'goods_out' || why === 'already_delivered') twin.locked = why === 'goods_out' ? 'out' : 'delivered';
          else { lines = (await read()).items; throw e; }       // someone weighed or removed it a moment ago
          if (shown()) after = () => { say(); showTwin(line || twin, v); };
          return;
        }
        changed = true; sent = ''; sure = ''; addTo = null;
        lines = lines.filter(i => i.id !== reply.item.id).concat(reply.item);
        entries = [{ item: reply.item, reply, files }, ...entries.filter(x => x.item.id !== reply.item.id)];
        kit.toast(title + ' · ' + uiText('پاشەکەوت کرا'));
        if (!shown()) return;
        // The next customer often has the same type from the same days.
        for (const field of [gc, name, boxes, pieces, volume, weight, rate]) if (field) field.value = '';
        type.value = usualType || reply.item.item_type; usualType = '';
        nocode.checked = false; photos.reset();
        say(); draw();
        after = () => { named(); lookup(); gc.focus(); };
      } catch (e) {
        say(failed(e), 'bad');
        if (!m.isConnected && me() === owner) kit.toast(title + ' · ' + uiText(kit.kuError(e?.message)), 'bad');
      } finally {
        busy = false; lock(false);
        if (after) after(); else if (form.contains(held)) held.focus();
        finish();
      }
    }
    // A change after an answer is a new question.
    const edited = () => { addTo = null; say(); twinBox.innerHTML = ''; amount(); };
    form.addEventListener('input', e => { if (e.target === type) usualType = ''; if (e.target.type !== 'file') { sure = ''; edited(); } });
    form.addEventListener('submit', e => { e.preventDefault(); save(); });
    form.addEventListener('click', e => {
      const b = e.target.closest('[data-er-pick]');
      if (!b) return;
      const on = b.getAttribute('aria-pressed') !== 'true';
      b.setAttribute('aria-pressed', String(on)); b.classList.toggle('primary', on);
      edited();
    });
    // Enter goes to the next field that is still empty; after the weight it saves.
    form.addEventListener('keydown', e => {
      const fields = [nocode.checked ? name : gc, type, boxes, pieces, ...(volume ? [volume] : []), weight, rate], at = fields.indexOf(e.target);
      const next = at < 0 || e.key !== 'Enter' ? null : fields.slice(at + 1).find(f => f !== pieces && f !== rate && !f.value.trim());
      if (next) { e.preventDefault(); next.focus(); }
    });
    gc.focus();
  }

  window.gcErbilRegister = Object.freeze({ load, goods, card });
})();
