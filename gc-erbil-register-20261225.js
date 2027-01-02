/*
 * Globall Cloud — loads and goods registered in Erbil.
 * When the origin could not register them, a super admin or an admin enters them where they arrived: first the load
 * (where it came from, the days its goods are from, the totals), then the goods of each customer. Parcels with the
 * label of a courier are scanned once: the save registers and receives them under their own numbers.
 * cargo-loads checks who may do this and every rule again.
 * window.gcErbilRegister = { load(existing, open), goods(load), card(load, items) }
 */
(() => {
  'use strict';
  const kit = window.gcCargoKit;
  if (!kit || window.gcErbilRegister) return;
  const { esc, ltr, U, num, usd, iqd, bill } = kit;
  const uiText = value => window.GCLocale?.text(value) ?? value;
  const me = () => window.gcStaffIdentity?.id;
  const nameKey = v => String(v || '').trim().toUpperCase();
  const btn = (label, attr, style = '') => '<button type="button" class="btn ' + style + '" ' + attr + '>' + label + '</button>';
  const box = (id, label, control, style = '') => '<div class="form-field ' + style + '"><label for="' + id + '">' + label + '</label>' + control + '</div>';
  const input = (id, attrs, value = '') => '<input id="' + id + '" class="field" autocomplete="off" value="' + esc(value ?? '') + '" ' + attrs + '>';
  // "12 / 40 کارتۆن" is one text: every language puts its own form of the word ("1 carton"), and two figures keep their order.
  const amountOf = (figures, word) => '<span>' + (figures.includes('/') ? '\u2066' + figures + '\u2069' : figures) + ' ' + word + '</span>';
  const SCAN = '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'
    + '<path d="M3.5 8V5A1.5 1.5 0 0 1 5 3.5h3M16 3.5h3A1.5 1.5 0 0 1 20.5 5v3M20.5 16v3a1.5 1.5 0 0 1-1.5 1.5h-3M8 20.5H5A1.5 1.5 0 0 1 3.5 19v-3M8 8.5v7M12 8.5v7M16 8.5v7"/></svg>';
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
    const packages = items.reduce((s, i) => s + Number(i.cartons_expected ?? i.boxes ?? 0), 0);   // cartons, and parcels with their own label
    const part = (have, want, digits, unit) => {
      const text = unit(num(have, digits) + (want ? ' / ' + num(want, digits) : ''));
      return want && have > Number(want) ? '<b class="gcwg-warn">' + text + '</b>' : text;
    };
    return amountOf(num(new Set(items.map(i => i.directory_customer_id || nameKey(i.customer_label))).size, 0), 'کڕیار') + ' · '
      + part(packages, L.declared_cartons, 0, t => amountOf(t, 'کارتۆن')) + ' · '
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
  const count = (boxes, pieces) => [...(Number(boxes) || !Number(pieces) ? [amountOf(num(boxes || 0, 0), 'کارتۆن')] : []), ...(Number(pieces) ? [amountOf(num(pieces, 0), 'دانە')] : [])].join(' · ');

  const MOST = 300;        // parcels in one save; the server takes no more
  // Parcels that were scanned and not saved yet stay on this phone, for this person and load. Closing the form or a
  // reload of the page loses none of them.
  function shelf(owner, id) {
    const key = 'gc-erbil-labels/' + owner + '/' + id, week = 7 * 86400_000;
    const load = () => {
      let list = [];
      try { list = JSON.parse(localStorage.getItem(key)); } catch { /* nothing readable was kept */ }
      return new Map((Array.isArray(list) ? list : []).filter(s => s?.code && Array.isArray(s.guess) && Date.now() - s.at < week).map(s => [s.code, s]));
    };
    const store = scans => {
      try { if (scans.size) localStorage.setItem(key, JSON.stringify([...scans.values()])); else localStorage.removeItem(key); }
      catch { /* private mode: they last as long as the form */ }
    };
    const scans = load();
    // The form of a save may be closed by now and the load open again with newer scans, so only what was saved leaves.
    return { scans, keep: () => store(scans), saved(codes) {
      const kept = load();
      for (const code of codes) { scans.delete(code); kept.delete(code); }
      store(kept);
    } };
  }
  async function goods(load) {
    const owner = me();
    if (!owner || !load?.id || !kit.state.can?.register) return;
    const ops = window.gcCargoOps, typed = ops.typedNumber, { scans, keep, saved } = shelf(owner, load.id);
    const m = kit.modal('<span>کاڵاکانی بار</span> ' + ltr(load.load_code),
      '<section class="gcwg gcer" data-er-goods aria-busy="true"><p class="muted" role="status">زانیاریی بارەکان بار دەکرێت…</p></section>', { wide: true });
    const area = m.querySelector('[data-er-goods]'), path = '?view=load&id=' + encodeURIComponent(load.id);
    const shown = () => m.isConnected && me() === owner;
    let busy = false, changed = false, cam = null;
    const finish = () => { if (changed && !busy && !m.isConnected && me() === owner) kit.refreshLoad(load.id).catch(() => {}); };
    watch(m, owner, () => {
      cam?.stop();
      if (scans.size && !busy && me() === owner) kit.toast('پارسێلی سکانکراوی تۆمارنەکراو: ' + num(scans.size, 0), 'bad');
      finish();
    });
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
    let entries = [];
    const relist = () => {
      if (L.registered_in_erbil) entries = [...lines].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).map(item => entries.find(x => x.item.id === item.id) || { item });
    };
    relist();

    area.innerHTML = (L.registered_in_erbil ? '<p class="gcer-progress" data-er-progress role="status"></p>' : '') + '<div data-er-last></div>'
      + '<form class="gcer" data-er-form novalidate><div class="gcer-scan">'
      + (window.gcLabelReader?.live && navigator.mediaDevices?.getUserMedia ? btn(SCAN + '<span>سکانی لیبڵەکان</span>', 'data-er-camera') : '')
      + box('gcerTrack', 'ژمارەی تراکینگ', input('gcerTrack', 'dir="ltr" maxlength="80" enterkeyhint="done" autocapitalize="characters" spellcheck="false"'))
      + '</div><div class="gcer-labels" data-er-labels></div><div class="gl-who">' + box('gcerGc', 'کۆدی کڕیار (GC)', input('gcerGc', 'dir="ltr" placeholder="GC-1234" maxlength="34" enterkeyhint="next"'))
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
    const sure = new Set();          // questions that staff answered with a second press
    let prices = {}, addTo = null, request = '', sent = '', usualType = '';
    // Scanned parcels: in this form, sent with a save, known to the server already, not asked about yet.
    const hand = new Set(), tried = new Set(), refused = new Map(), unasked = new Set(scans.keys());
    const track = q('#gcerTrack'), labelBox = q('[data-er-labels]'), boxWord = q('label[for=gcerBoxes]');
    let opened = {}, doubt = null, asking = false, waited = false;
    const own = () => [...hand].map(code => scans.get(code));
    const mine = () => nocode.checked ? '' : customer?.gc_code || window.gcLabelReader?.customerCode(gc.value) || gc.value.trim().toUpperCase();
    const started = () => nocode.checked || hand.size > 0 || Boolean(gc.value.trim());
    // The label or an advance notice names the customer (gc), else the person who put the parcel into a form (by).
    const whose = s => s.gc || s.by || '';
    const strangers = s => [...new Set([s.gc, s.other])].filter(c => c && (nocode.checked || c !== customer?.gc_code));
    const stranger = s => strangers(s)[0];
    // The question before parcels of someone else are saved. It names every such customer, so one more is a new question.
    const foreign = () => {
      const others = own().filter(stranger), by = {};
      for (const s of others) (by[strangers(s).join(' · ')] ??= []).push(s.code);
      return others.length && [JSON.stringify(by), '<span>' + (others.length > 1 ? 'ئەم پارسێلانە بە ناوی کڕیاری ترن:' : 'ئەم پارسێلە بە ناوی کڕیارێکی ترە:') + '</span> '
        + Object.entries(by).map(([names, codes]) => (codes.length > 1 ? [names, codes.length] : [codes[0], names]).map(ltr).join(' · ')).join('<br>')
        + '<br><span>ئەگەر ڕاستە، دووبارە پاشەکەوتی بکە.</span>'];
    };
    const waiting = () => [...scans.values()].find(whose) || [...scans.values()][0];     // who comes next: customers before parcels without a code
    const tell = (html, tone) => { if (cam) cam.setStatus(html, tone); else say(html, tone); };
    const place = t => ltr(t.code) + ' · <span>بار</span> ' + ltr(t.load_code) + ' · ' + who(t);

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
        : U(num(qty, 3) + ' ' + unit + ' × ' + num(price) + '$ = ' + usd(bill(qty, price)) + ' · ' + iqd(bill(qty, price) * fx));
    }

    // The name of the customer is seen before anything is saved.
    function lookup() {
      clearTimeout(timer);
      const value = gc.value.trim(), current = () => asked === value;
      asked = value; customer = null; paint();
      owns.innerHTML = '<span class="muted">' + (value ? 'گەڕان…' : 'کۆد بنووسە، ناوی کڕیار دەردەکەوێت.') + '</span>';
      looking = !value ? null : kit.api('?view=customer&code=' + encodeURIComponent(value), { actorId: owner }).then(r => {
        if (!current()) return;
        customer = r.customer || null;
        owns.innerHTML = customer ? '<b translate="no" dir="auto">' + esc(customer.name || '') + '</b> ' + ltr(customer.gc_code) : '<span class="pill red">ئەم کۆدە نەدۆزرایەوە</span>';
        gather(); amount();
      }, e => { if (current()) { asked = ''; owns.innerHTML = '<span class="pill red">' + failed(e) + '</span>'; } });
      return looking;
    }
    gc.addEventListener('input', () => { clearTimeout(timer); asked = ''; customer = null; paint(); owns.innerHTML = '<span class="muted">گەڕان…</span>'; timer = setTimeout(lookup, 300); });
    function named() {
      gc.disabled = owns.hidden = nocode.checked;
      q('[data-er-named]').hidden = !nocode.checked;
      amount();
    }
    nocode.addEventListener('change', () => { named(); paint(); (nocode.checked ? name : gc).focus(); });

    // ---------- parcels with the label of a courier ----------
    function paint() {
      const list = own(), rest = [...scans.values()].filter(s => !hand.has(s.code)), loose = rest.filter(s => !whose(s));
      const picks = html => '<div class="gcer-picks">' + html.join('') + '</div>';
      const tally = (from, key, attr) => {
        const sums = new Map();
        for (const s of from) if (key(s)) sums.set(key(s), (sums.get(key(s)) || 0) + 1);
        return sums.size ? { size: U(num(sums.size, 0)), picks: picks([...sums].map(([code, n]) => btn(ltr(code) + ' · ' + U(num(n, 0)), attr + '="' + esc(code) + '"'))) } : null;
      };
      const next = tally(rest, whose, 'data-er-turn'), away = customer || nocode.checked ? tally(list, stranger, 'data-er-away') : null;
      const guess = gc.value.trim() || nocode.checked ? [] : [...new Set(list.flatMap(s => s.guess))];
      const fold = (key, title, body) => '<details data-er-fold="' + key + '"' + (opened[key] ? ' open' : '') + '><summary>' + title + '</summary>' + body + '</details>';
      labelBox.innerHTML = (list.length ? fold('own', amountOf(num(list.length, 0), 'پارسێلی ئەم کڕیارە'),
          picks(list.map(s => btn(ltr(s.code) + ' <span aria-hidden="true">✕</span>', 'data-er-drop="' + esc(s.code) + '" aria-label="لابردنی پارسێلی ' + esc(s.code) + '"')))) : '')
        + (list.length === MOST && rest.some(s => whose(s) === mine()) ? '<p class="muted">لە یەک تۆمارکردندا 300 پارسێل دەچێت. ئەوانی تر دوای ئەمە تۆمار بکە.</p>' : '')
        + (away ? '<div class="gcwg-warn"><span>بە ناوی کڕیارێکی ترن. بۆ گواستنەوە دایبگرە.</span>' + away.picks + '</div>' : '')
        + (guess.length ? '<div><span>کۆدی سەر لیبڵ ڕوون نییە. کامیانە؟</span>' + picks(guess.map(g => btn(ltr(g), 'data-er-guess="' + esc(g) + '"'))) + '</div>' : '')
        + (next ? fold('next', '<span>کڕیارەکانی دواتر</span> ' + next.size, next.picks) : '')
        + (loose.length ? fold('loose', '<span>بێ کۆدی GC</span> ' + U(num(loose.length, 0)), '<p>ئەگەر هی ئەم کڕیارەیە، دایبگرە.</p>'
          + picks([...loose.map(s => btn(ltr(s.code) + (s.guess.length ? ' · ' + ltr(s.guess.join(' / ') + '?') : ''), 'data-er-join="' + esc(s.code) + '"')),
            ...(loose.length > 1 ? [btn('هەموویان', 'data-er-join=""')] : [])])) : '')
        + (refused.size ? '<div class="gcwg-note bad" role="alert"><b>پێشتر تۆمارکراون</b><ul>' + [...refused.values()].map(t => '<li>' + place(t) + '</li>').join('') + '</ul></div>' : '');
    }
    // Every scanned parcel is one piece. A number that staff typed themselves stays.
    function move(work) {
      const before = [...hand].join(), follows = !pieces.value.trim() || figure(pieces.value, 0) === hand.size;
      work();
      for (const code of hand) if (scans.has(code)) scans.get(code).by = mine(); else hand.delete(code);
      if (follows) pieces.value = hand.size || '';
      boxWord.textContent = hand.size ? 'کارتۆنی بێ لیبڵ' : 'کارتۆن';
      if (shown()) keep();
      paint();
      if ([...hand].join() !== before) edited();
    }
    const join = fits => move(() => { for (const s of scans.values()) if (hand.size < MOST && fits(s)) hand.add(s.code); });
    // The parcels of the customer in the form belong to the form.
    const gather = () => { const code = mine(); join(s => code && whose(s) === code); };
    function turn(label, focus = true) {
      nocode.checked = false; opened = {};
      gc.value = whose(label);
      lookup(); named();
      move(() => hand.clear());
      join(s => s === label || (whose(label) && whose(s) === whose(label)));
      if (focus) (!gc.value ? gc : type.value.trim() ? first : type).focus();
    }

    // Returns what the camera is told, with the words for staff. Only a courier number of a parcel is kept.
    function add(raw, info, method, certain) {
      const { code, carrier, skip } = ops.parcelCode(raw, info.format, certain || method === 'manual');
      doubt = null;
      if (!code) return [false, 'ژمارەی تراکینگ دروست نییە', 'bad'];
      if (scans.has(code)) return [true, ltr(code) + ' · <span>پێشتر سکان کراوە.</span>', 'warn'];
      if (skip && !(skip === 'unknown' && (info.sscc || info.numericWaybill))) {
        if (skip === 'unknown') doubt = [raw, info, method];
        return ['skip', ltr(code) + ' · <span>' + ops.SKIP[skip] + '</span>' + (doubt ? ' ' + btn('ئەمە ژمارەی تراکینگە', 'data-er-doubt') : ''), 'warn'];
      }
      if (info.ocrIssue === 'starting' && !waited) {         // the text reader loads once; the first label waits for it
        waited = true;
        return ['retry', 'خوێنەری نووسین هێشتا ئامادە نییە. کەمێک چاوەڕێ بکە و دووبارە سکان بکە.', 'warn'];
      }
      // Only one clearly read code names the customer. A label that cannot be read waits for staff. A number that was
      // typed or came from a hand scanner belongs to the customer in the form.
      const seen = Boolean(info.gcCodes), { codes, reason } = window.gcLabelReader?.customerCheck(info.gc, info) || { codes: [], reason: 'missing' };
      const scan = { code, gc: reason ? '' : codes[0], by: '', guess: reason ? codes : [], carrier: carrier || '', method, at: Date.now() };
      const joins = scan.gc ? scan.gc === mine() : codes.length ? codes.every(c => c === mine()) : !seen && (nocode.checked || Boolean(gc.value.trim()));
      move(() => { scans.set(code, scan); if (joins && hand.size < MOST) hand.add(code); });
      unasked.add(code);
      const owner = whose(scan), n = [...scans.values()].filter(s => whose(s) === owner).length;
      return [true, '<b>✓</b> ' + (owner ? ltr(owner) + ' · ' + amountOf(num(n, 0), 'پارسێل') + ' · ' : '') + ltr(code)
        + (seen && reason ? '<p class="gc-lr-unread">' + (ops.UNREAD[reason] || ops.UNREAD.uncertain) + '</p>' : ''), 'ok'];
    }
    function take(raw, info = {}, method = 'manual', certain = false) {
      const [answer, html, tone] = add(raw, info, method, certain);
      if (!cam && !started() && scans.size) turn(waiting(), false);
      tell(html, tone);
      window.gcScanFeedback?.beep(tone === 'ok', answer === true && tone === 'warn' ? 'duplicate' : '');
      cam?.setCount(num(scans.size, 0) + ' پارسێل');
      check();
      return answer;
    }
    const trust = () => { if (doubt) take(...doubt, true); };
    function refuse(list) {
      for (const t of list) refused.set(t.code, t);
      move(() => list.forEach(t => scans.delete(t.code)));
      tell('<span>پێشتر تۆمارکراون</span>: ' + place(list.at(-1)), 'bad');
      window.gcScanFeedback?.beep(false, 'duplicate');
    }
    function heard(owners) {
      let news = false;
      for (const { code, gc_code: announced } of owners) {
        const s = scans.get(code);
        if (!s || (s.other || s.gc) === announced) continue;
        if (!s.gc) { s.gc = announced; s.guess = []; } else s.other = s.gc === announced ? undefined : announced;
        news = true;
      }
      return news;
    }
    // The server knows which of them are registered already, and which customer announced one in advance. Without an
    // answer nothing is lost: the save refuses a known parcel and asks about an announced one. What a save sent is
    // answered by that save alone.
    async function check() {
      const codes = [...unasked].filter(code => scans.has(code) && !tried.has(code)).slice(0, 300);
      if (asking || !codes.length || !shown()) return;
      asking = true;
      const r = await kit.post('erbil_check_labels', { codes }, owner).catch(e => e?.status ? {} : null);
      asking = false;
      if (!r || !shown()) return;          // no network: asked again with the next parcel
      codes.forEach(code => unasked.delete(code));
      const news = heard((r.owners || []).filter(o => !tried.has(o.code)));
      const taken = (r.taken || []).filter(t => scans.has(t.code) && !tried.has(t.code)), known = own().find(s => s.gc);
      if (taken.length) refuse(taken);
      if (news && !busy) {
        if (known && !gc.value.trim() && !nocode.checked) { gc.value = known.gc; lookup(); }
        gather();
      }
      check();
    }
    async function camera() {
      if (cam || busy || !shown()) return;
      window.gcScanFeedback?.primeAudio();
      const title = uiText('سکانی لیبڵەکان');
      refused.clear(); paint();
      m.inert = true;
      try {
        const live = await window.gcLabelReader.live({ parcels: true, title, intake: { customer: title, load: L.load_code }, hint: 'بارکۆد و کۆدی GC پێکەوە پیشان بدە.',
          onCode: (code, info) => take(code, info, 'barcode'),
          onClose: () => {
            cam = null; m.inert = false;
            if (!shown()) return;
            if (!started() && scans.size) turn(waiting()); else if (hand.size) (type.value.trim() ? first : type).focus();
          } });
        if (!shown()) return live.stop();
        if (!live.el.isConnected) return;
        cam = live;
        live.el.addEventListener('click', e => { if (e.target.closest('[data-er-doubt]')) trust(); });
      } catch (e) { cam = null; m.inert = false; say(e?.message === 'camera_unavailable' ? 'کامێرا بەردەست نییە. ژمارەی تراکینگ بنووسە.' : esc(ops.errorText(e)), 'bad'); }
    }
    ops.scannerInput(track, (code, { scanned, raw }) => { track.value = ''; take(raw || code, {}, scanned ? 'barcode' : 'manual'); track.focus(); });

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
      const number = track.value.trim(), begun = started();
      track.value = '';
      // Typed, and saved without Enter. In an empty form it brings its customer, whom staff see before anything is saved.
      if (number && (take(number) !== true || !begun)) return;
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
        const parcels = own();
        if (!v.pieces && parcels.length) v.pieces = parcels.length;
        if (!v.boxes && !v.pieces) return say('ژمارەی کارتۆن یان دانە بنووسە.', 'bad', boxes);
        if (v.pieces < parcels.length) return say('هەر پارسێلێکی سکانکراو یەک دانەیە. ژمارەی دانە لە پارسێلەکان کەمترە.', 'bad', pieces);
        if (byCbm && v.weight && !v.cbm) return say('قەبارە بنووسە.', 'bad', volume);
        // The customer hears the amount at once, so an unusual number needs a second press.
        // So does a parcel whose label or advance notice names someone else.
        const units = (v.boxes || 0) + parcels.length || 1, other = foreign();
        const questions = [other,
          ((byCbm ? v.cbm : v.weight) / units > (byCbm ? 5 : 100) || v.rate > (byCbm ? 1000 : 50)) && ['numbers', 'ئەم ژمارەیە ئاسایی دیار نییە. ئەگەر ڕاستە، دووبارە پاشەکەوتی بکە.']];
        const ask = questions.find(x => x && !sure.has(x[0]));
        if (ask) { sure.add(ask[0]); return say(ask[1], 'warn'); }
        const twin = lines.find(i => i.item_type === v.type && (customer ? i.directory_customer_id === customer.id : !i.directory_customer_id && nameKey(i.customer_label) === nameKey(v.label)));
        if (twin && addTo !== twin.id) return showTwin(twin, v);
        if (twin && !measured(twin)) v.weight = v.cbm = null;       // weighed later, as a whole
        title = customer?.gc_code || v.label;
        held = document.activeElement; lock(true); say('دەنێردرێت…');
        await photos.ready();
        const files = [...photos.files], body = { action: 'erbil_register_line', load_id: L.id, gc_code: customer?.gc_code, customer_label: customer ? null : v.label, item_type: v.type,
          boxes: v.boxes, pieces: v.pieces, weight_kg: v.weight, cbm: v.cbm, rate_usd_per_kg: v.rate, add_to: twin?.id,
          // For a parcel of someone else the server hears whose name staff saw.
          labels: parcels.length ? JSON.stringify(parcels.map(s => ({ code: s.code, carrier: s.carrier, method: s.method, owner: stranger(s) ? s.other || s.gc : undefined }))) : null,
          dates: (days.length === 1 ? days : [...form.querySelectorAll('[data-er-pick][aria-pressed=true]')].map(b => b.dataset.erPick)).join(',') };
        // Sent again unchanged, it is the same request, so goods saved before a lost answer are not saved twice.
        const content = JSON.stringify([body, files.map(f => [f.name, f.size, f.lastModified])]);
        if (content !== sent) { sent = content; request = crypto.randomUUID(); }
        const data = new FormData();
        for (const [key, value] of Object.entries({ ...body, request })) if (value) data.append(key, String(value));
        files.forEach(f => data.append('photos', f, f.name));
        parcels.forEach(s => tried.add(s.code));
        let reply;
        try {
          reply = await kit.api('', { method: 'POST', form: data, timeout: 120000, actorId: owner });
          if (!reply?.item?.id) throw new Error('وەرگرتن پشتڕاست نەکرایەوە. دووبارە هەوڵ بدەرەوە.');
        } catch (e) {
          const { code: why, line, taken, owners } = e?.body || {};
          if (!shown()) throw e;       // nobody is left to answer a question, so the reason is told
          if (why === 'labels_taken' && taken?.length) {
            await read().then(r => { lines = r.items; relist(); }, () => {});
            if (shown()) after = () => { draw(); refuse(taken); };
            return;
          }
          if (why === 'labels_announced' && heard(owners || [])) {
            after = () => { move(() => {}); const ask = foreign(); if (ask) { sure.add(ask[0]); say(ask[1], 'warn'); } };
            return;
          }
          if (!line && !['goods_out', 'already_delivered', 'register_weight', 'line_changed'].includes(why)) throw e;
          addTo = null;                // the goods are not as staff saw them, so staff are asked again
          if (line) lines = lines.filter(i => i.id !== line.id).concat(line);
          else if (why === 'goods_out' || why === 'already_delivered') twin.locked = why === 'goods_out' ? 'out' : 'delivered';
          else { lines = (await read()).items; throw e; }       // someone weighed or removed it a moment ago
          if (shown()) after = () => { say(); showTwin(line || twin, v); };
          return;
        }
        changed = true; sent = ''; addTo = null;
        saved(parcels.map(s => s.code));
        refused.clear();
        reply.item.cartons_expected ??= Number(twin?.cartons_expected ?? twin?.boxes ?? 0) + units;
        lines = lines.filter(i => i.id !== reply.item.id).concat(reply.item);
        entries = [{ item: reply.item, reply, files }, ...entries.filter(x => x.item.id !== reply.item.id)];
        kit.toast(title + ' · ' + uiText('پاشەکەوت کرا'));
        if (!shown()) return;
        // The next customer often has the same type from the same days.
        for (const field of [gc, name, boxes, pieces, volume, weight, rate]) if (field) field.value = '';
        type.value = usualType || reply.item.item_type; usualType = '';
        nocode.checked = false; photos.reset();
        say(); draw();
        after = () => {
          move(() => hand.clear());
          if (scans.size) turn(waiting()); else { named(); lookup(); gc.focus(); }
        };
      } catch (e) {
        say(failed(e), 'bad');
        if (!m.isConnected && me() === owner) kit.toast(title + ' · ' + uiText(kit.kuError(e?.message)), 'bad');
      } finally {
        busy = false; lock(false);
        if (after) after(); else if (form.contains(held)) held.focus();
        finish(); check();
      }
    }
    // A change after an answer is a new question.
    const edited = () => { addTo = null; sure.clear(); say(); twinBox.innerHTML = ''; amount(); };
    form.addEventListener('input', e => { if (e.target === type) usualType = ''; if (e.target.type !== 'file' && e.target !== track) edited(); });
    form.addEventListener('submit', e => { e.preventDefault(); save(); });
    form.addEventListener('click', e => {
      const b = e.target.closest('button'), d = b?.dataset || {}, folded = e.target.closest('summary')?.parentElement;
      if (folded?.dataset.erFold) opened[folded.dataset.erFold] = !folded.open;
      if ('erCamera' in d) camera();
      if ('erDoubt' in d) trust();
      if (d.erDrop) move(() => scans.delete(d.erDrop));
      if ('erJoin' in d) join(s => d.erJoin ? s.code === d.erJoin : !whose(s));
      if (d.erAway) move(() => { for (const s of own()) if (stranger(s) === d.erAway) { s.gc = d.erAway; hand.delete(s.code); } });
      if (d.erGuess) { gc.value = d.erGuess; lookup(); gather(); (type.value.trim() ? first : type).focus(); }
      if (d.erTurn) {
        const typedIn = [name, boxes, volume, weight, rate].filter(f => f?.value.trim());
        if ((typedIn.length || photos.files.length) && !confirm(uiText('ئەوەی نووسیوتە هێشتا تۆمار نەکراوە. دەچیتە سەر کڕیارێکی تر؟'))) return;
        typedIn.forEach(f => { f.value = ''; });
        pieces.value = ''; photos.reset();
        turn([...scans.values()].find(s => whose(s) === d.erTurn));
      }
      if (!d.erPick) return;
      const on = b.getAttribute('aria-pressed') !== 'true';
      b.setAttribute('aria-pressed', String(on)); b.classList.toggle('primary', on);
      edited();
    });
    // Enter goes to the next field that is still empty; after the weight it saves.
    form.addEventListener('keydown', e => {
      const fields = [nocode.checked ? name : gc, type, boxes, pieces, ...(volume ? [volume] : []), weight, rate], at = fields.indexOf(e.target);
      const next = at < 0 || e.key !== 'Enter' ? null : fields.slice(at + 1).find(f => f !== pieces && f !== rate && !(f === boxes && hand.size) && !f.value.trim());
      if (next) { e.preventDefault(); next.focus(); }
    });
    if (scans.size) { turn(waiting()); check(); }          // what was scanned before the form was closed
    else { lookup(); gc.focus(); }
  }

  window.gcErbilRegister = Object.freeze({ load, goods, card });
})();
