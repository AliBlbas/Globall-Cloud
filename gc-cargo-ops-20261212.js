(() => {
  'use strict';

  /*
   * Staff Console — کارگۆ, after the origin:
   *   📥 Erbil check-in: scan every carton (courier label or GC sticker) with a
   *      barcode scanner, the live camera or by typing: "GC-244 · 37 / 150 کارتۆن".
   *      Scans are queued and sent in order, so a fast scanner never loses one.
   *   🚚 Delivery: scan any carton of the customer (or type the GC code), see
   *      what is ready and what is still on the way, photograph the hand-over.
   *   💵 Accounts: what each customer owes, payments (USD or IQD, cash goes to
   *      the Erbil cash book), voiding with a reason, a printable A4 invoice.
   *   📊 Dashboard: receipts per day, loads on the way, work waiting in Erbil
   *      and, for money roles, profit per load and debts.
   * The cargo-loads Edge Function enforces every rule; this module shows what
   * it returns. It uses the helpers of gc-staff-cargo-loads-20261211.js
   * (window.gcCargoKit), which also places its buttons.
   */
  if (window.__gcCargoOps20261212) return;
  window.__gcCargoOps20261212 = true;

  const K = () => window.gcCargoKit;
  const esc = (v) => K().esc(v);
  const U = (v) => K().U(v);
  const ltr = (v) => K().ltr(v);
  const num = (v, d) => K().num(v, d);
  const usd = (v) => K().usd(v);
  const iqd = (v) => K().iqd(v);
  const day = (v) => K().day(v);

  const KU = [
    [/not registered on any load/i, 'ئەم کۆدە لەسەر هیچ بارێک تۆمار نەکراوە.'],
    [/has not left the origin/i, 'ئەم بارە هێشتا لە شوێنی وەرگرتن نەنێردراوە.'],
    [/one customer at a time/i, 'لە یەک جاردا تەنها کاڵای یەک کڕیار بگەیەنە.'],
    [/already delivered/i, 'ئەم کاڵایانە پێشتر گەیەندراون.'],
    [/At least one photo/i, 'وێنەیەکی گەیاندن پێویستە (کاڵا لە دەستی کڕیار یان لە شوێنی گەیاندن).'],
    [/Exchange rate is required/i, 'نرخی دۆلار بە دینار بنووسە.'],
    [/Enter the amount/i, 'بڕی پارە بنووسە.'],
    [/Payment not found/i, 'پارەدانەکە نەدۆزرایەوە.'],
    [/already voided/i, 'ئەم پارەدانە پێشتر هەڵوەشێنراوەتەوە.'],
    [/Write why/i, 'هۆکاری هەڵوەشاندنەوە بنووسە.'],
    [/no cargo yet/i, 'ئەم کڕیارە هیچ کارگۆیەکی نییە.'],
    [/Scan a carton or enter/i, 'کارتۆنێک سکان بکە یان کۆدی GC بنووسە.'],
    [/Currency must be|Payment method must/i, 'دراو یان شێوازی پارەدان دروست نییە.'],
    [/without a photo/i, 'گەیاندن بێ وێنە تەنها بۆ بەڕێوەبەرە؛ «گەیاندن بە وێنە» بەکاربهێنە.'],
    [/Choose 1 to 200 lines/i, 'لانیکەم یەک ڕیز هەڵبژێرە.'],
    [/Received date must be/i, 'بەروار دروست نییە.'],
    [/Only Erbil warehouse staff can scan/i, 'سکانی هەولێر تەنها بۆ کارمەندانی کۆگای هەولێرە.'],
    [/Only finance staff/i, 'ئەمە تەنها بۆ بەشی دارایی و ژمێریارییە.'],
    [/Only managers and accountants can void/i, 'هەڵوەشاندنەوەی پارەدان تەنها بۆ بەڕێوەبەر و ژمێریارە.'],
    [/Customer not found/i, 'کڕیار نەدۆزرایەوە.'],
    [/camera_denied/, 'ڕێگە بە کامێرا نەدراوە. لە ڕێکخستنی وێبگەڕ ڕێگەی کامێرا بدە، یان «📸 وێنە» بەکاربهێنە.'],
    [/camera_busy/, 'کامێرا لەلایەن بەرنامەیەکی ترەوە بەکاردێت. ئەو بەرنامەیە دابخە و دووبارە هەوڵ بدە.'],
    [/camera_unavailable/, 'کامێرای ڕاستەوخۆ لەم ئامێرەدا نییە؛ «📸 وێنە» یان سکانەری بارکۆد بەکاربهێنە.'],
    [/label_reader_unavailable/, 'خوێنەری بارکۆد بار نەبوو. پەڕەکە نوێ بکەرەوە.'],
  ];
  const err = (e) => {
    const m = String(e?.message || e || '');
    for (const [re, t] of KU) if (re.test(m)) return t;
    return K().kuError(m);
  };
  const bad = (e) => K().toast(err(e), 'bad');

  // A short beep and a buzz on each scan, so the warehouse hears it without looking.
  let audio = null;
  // iPhone keeps sound off until a tap: every scan button calls this first.
  function primeAudio() {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume().catch(() => {});
    } catch { /* no audio */ }
  }
  function beep(ok) {
    try { navigator.vibrate?.(ok ? 40 : [80, 60, 80]); } catch { /* no vibration */ }
    try {
      primeAudio();
      const o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = ok ? 1320 : 260; o.type = ok ? 'sine' : 'square';
      g.gain.setValueAtTime(0.08, audio.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + (ok ? 0.12 : 0.35));
      o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + (ok ? 0.13 : 0.36));
    } catch { /* no audio */ }
  }
  const cleanCode = (v) => String(v || '').normalize('NFKC').toUpperCase().replace(/\s+/g, '');
  // "244", "gc244" or "GC-244" is a customer; anything else is a carton code.
  const asGc = (v) => { const m = cleanCode(v).match(/^(?:GC-?)?(\d{1,6})$/); return m ? 'GC-' + m[1] : null; };
  const bar = (part, whole) => '<span class="gco-bar' + (whole && part >= whole ? ' done' : '') + '"><i style="width:' + (whole ? Math.min(100, Math.round(part / whole * 100)) : 0) + '%"></i></span>';
  const who = (x) => (x?.gc_code ? ltr(x.gc_code) + ' · ' : '') + esc(x?.customer_label || x?.name || '');
  const pad3 = (n) => String(n).padStart(3, '0');

  // Cartons not scanned yet, as ranges: "C004–C020 · C045" instead of 17 separate pills.
  // The server lists the first 60; the count line says how many are missing in all.
  function missingHtml(c, limit = 10) {
    const list = c?.not_scanned || [];
    if (!list.length || c.complete) return '';
    const nums = list.filter((p) => p.kind === 'sticker' && p.carton_no).map((p) => Number(p.carton_no)).sort((a, b) => a - b);
    const ranges = [];
    for (const n of nums) { const last = ranges[ranges.length - 1]; if (last && n === last[1] + 1) last[1] = n; else if (!last || n !== last[1]) ranges.push([n, n]); }
    const parts = ranges.map(([a, b]) => 'C' + pad3(a) + (b > a ? '–C' + pad3(b) : ''))
      .concat(list.filter((p) => !(p.kind === 'sticker' && p.carton_no)).map((p) => p.code));
    const notScanned = Math.max(list.length, Number(c.registered || 0) - Number(c.in_erbil || 0));
    const more = parts.length > limit || notScanned > list.length;
    return '<p class="gco-left"><span class="muted">ماوە:</span> ' + parts.slice(0, limit).map((p) => '<span class="pill">' + ltr(p) + '</span>').join(' ') + (more ? ' <span class="muted">…</span>' : '') + '</p>';
  }

  // A USB or Bluetooth scanner types like a keyboard. With the Kurdish or Arabic
  // layout switched on, "GC-244" would arrive as Arabic letters, so the physical
  // key is read instead of the typed character. Scanners that send no Enter are
  // caught by their speed: a fast burst of keys followed by a pause is one code.
  const KEY_CHAR = (e) => {
    const c = e.code || '';
    let m = /^Key([A-Z])$/.exec(c); if (m) return m[1];
    m = /^(?:Digit|Numpad)(\d)$/.exec(c); if (m) return m[1];
    return { Minus: '-', NumpadSubtract: '-', Period: '.', NumpadDecimal: '.', Slash: '/', NumpadDivide: '/' }[c] || '';
  };
  const STICKER_CODE = /^(?:GC-[1-9]\d{1,5}|GCN)-[0-9A-F]{8,12}-C\d{3}$/;
  function scannerInput(input, submit) {
    let times = [], idle = 0;
    const fire = () => { clearTimeout(idle); times = []; const v = cleanCode(input.value); if (v) submit(v); };
    input.addEventListener('keydown', (e) => {
      if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter' || (e.key === 'Tab' && cleanCode(input.value))) { e.preventDefault(); fire(); return; }
      const ch = KEY_CHAR(e);
      if (!ch) return;                       // phone keyboards and other keys type as usual
      e.preventDefault();
      input.setRangeText(ch, input.selectionStart ?? input.value.length, input.selectionEnd ?? input.value.length, 'end');
      const now = performance.now();
      times.push(now);
      if (times.length > 64) times.shift();
      clearTimeout(idle);
      const v = cleanCode(input.value);
      const quick = times.length >= 6 && (times[times.length - 1] - times[0]) / (times.length - 1) < 40;
      if (STICKER_CODE.test(v) || quick) idle = setTimeout(fire, STICKER_CODE.test(v) ? 160 : 320);
    });
    input.addEventListener('input', () => { if (!input.value) times = []; });
  }

  const reader = () => window.gcLabelReader;
  const liveReady = () => typeof reader()?.live === 'function' && Boolean(navigator.mediaDevices?.getUserMedia);
  const photoReady = () => typeof reader()?.scan === 'function';
  // 📷 keeps the camera open (many cartons); 📸 takes one photo (older phones, or no camera permission).
  const cameraButtons = (liveLabel) => (liveReady() ? '<button type="button" class="btn gco-cam" data-live>' + liveLabel + '</button>' : '')
    + (photoReady() ? '<button type="button" class="btn ghost gco-cam" data-camera>' + (liveReady() ? '📸 وێنە' : '📷 کامێرا') + '</button>' : '');
  async function cameraCode() {
    const out = await reader().scan({ codeOnly: true });
    if (!out) return null;
    if (!out.tracking) { K().toast('بارکۆد نەخوێندرایەوە؛ نزیکتر وێنە بگرە یان بە دەست بینووسە.', 'bad'); return null; }
    return out.tracking;
  }
  // One code from the live camera, then the camera closes (delivery).
  function liveOnce(title) {
    return new Promise((resolve, reject) => {
      let got = null, ctl = null;
      reader().live({
        title, hint: 'کامێرا بگرە سەر هەر کارتۆنێکی کڕیار.',
        onCode: (code) => { if (got) return; got = code; ctl?.stop(); },
        onClose: () => resolve(got),
      }).then((c) => { ctl = c; if (got) c.stop(); }).catch(reject);
    });
  }
  function setPage(page, arg) { const S = K().state; S.page = page; S.pageArg = arg; S.loadId = null; S.load = null; }
  const backBar = (title, eyebrow) => '<div class="section-head"><div><button class="btn ghost gl-back" data-back>→ ' + esc((K().state.back && K().state.backLabel) || 'بارەکان') + '</button><div class="eyebrow">' + esc(eyebrow) + '</div><h1>' + title + '</h1></div><div class="actions" data-head-actions></div></div>';
  function bindBack(root) { root.querySelector('[data-back]')?.addEventListener('click', () => K().backToLoads().catch(K().fail)); }

  // ---------- 📥 Erbil check-in ----------
  // Built for big customers (150+ cartons): every scan goes into a queue and is
  // sent in order, so a fast scanner never loses a carton; one that does not
  // reach the server stays listed with a "send again" button.
  async function erbilScan(load) {
    const kit = K();
    if (!kit.state.can?.erbil) { kit.toast('سکانی هەولێر تەنها بۆ کارمەندانی کۆگای هەولێرە.', 'bad'); return; }
    const m = kit.modal('📥 سکانی کارتۆن لە هەولێر' + (load ? ' · بار ' + ltr(load.load_code) : ''),
      '<div class="gco-scan">'
      + '<form class="gco-scan-row" data-scan-form novalidate><label class="sr-only" for="gcoScanCode">کۆدی کارتۆن</label>'
      + '<input id="gcoScanCode" class="field gl-big" data-code dir="ltr" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go" placeholder="بارکۆدی کارتۆن سکان بکە…">'
      + '<button class="btn primary" type="submit">تۆمار</button>' + cameraButtons('📷 کامێرای بەردەوام') + '</form>'
      + '<p class="muted gco-hint">سکانەری بارکۆد (USB یان Bluetooth) ڕاستەوخۆ دەنووسێت؛ دەتوانیت خێرا یەک لە دوای یەک سکان بکەیت، هیچ کارتۆنێک ون نابێت. بە مۆبایل «کامێرای بەردەوام» بەکاربهێنە: کامێرا کراوە دەمێنێتەوە و هەر ستیکەرێک خۆکار دەخوێنێتەوە. هەر کارتۆنێک یەک جار سکان بکە: ستیکەری GC یان بارکۆدی کۆمپانیای گەیاندن (J&amp;T، Aramex…).</p>'
      + '<div class="gco-queue" data-queue hidden></div>'
      + '<div data-result aria-live="polite"></div><div data-progress></div>'
      + '<div class="gco-custs" data-custs hidden><h4>کڕیارەکانی ئەم سکانە</h4><div data-cust-list></div></div>'
      + '<div class="gco-log-wrap" hidden data-log-wrap><h4>سکانەکانی ئێستا <span class="muted" data-log-count></span></h4><ol class="gco-log" data-log></ol></div></div>', { wide: true });
    const input = m.querySelector('[data-code]'), result = m.querySelector('[data-result]'), progress = m.querySelector('[data-progress]');
    const log = m.querySelector('[data-log]'), logWrap = m.querySelector('[data-log-wrap]'), qEl = m.querySelector('[data-queue]');
    const custs = m.querySelector('[data-custs]'), custList = m.querySelector('[data-cust-list]');

    const queue = [];             // codes waiting for the server, in scan order
    const done = new Map();       // code → { it, c } for cartons the server checked in
    const failed = new Map();     // code → reason: never reached the server, can be sent again
    const refused = new Map();    // code → reason: the server said no (not registered, load closed…)
    const lines = new Map();      // line id → { it, c, loadCode, at }: per-customer progress
    const touched = new Set();
    let running = false, count = 0, source = 'keys', cam = null, refusedOpen = false;

    const show = (html, cls) => { result.innerHTML = '<div class="gco-result ' + cls + '">' + html + '</div>'; };
    const counter = (c) => U(num(c.in_erbil, 0) + ' / ' + num(c.expected, 0));
    const camStatus = (html, tone) => { try { cam?.setStatus(html, tone); } catch { /* camera closed */ } };
    const keepFocus = () => { if (m.isConnected && !cam && source === 'keys') input.focus(); };

    function drawQueue() {
      const parts = [];
      if (queue.length) parts.push('<span class="pill">⏳ ' + U(queue.length) + ' سکان دەنێردرێت…</span>');
      if (failed.size) parts.push('<span class="gco-miss">⚠️ ' + U(failed.size) + ' سکان نەگەیشتە سێرڤەر</span> <button type="button" class="btn small-btn" data-retry>دووبارە ناردن</button>');
      if (refused.size) parts.push('<details class="gco-refused"' + (refusedOpen ? ' open' : '') + '><summary>✕ ' + U(refused.size) + ' کۆد وەرنەگیرا</summary>'
        + [...refused].slice(-40).reverse().map(([k, why]) => '<div>' + ltr(k) + ' <small class="muted">' + esc(why) + '</small></div>').join('') + '</details>');
      qEl.hidden = !parts.length;
      qEl.innerHTML = parts.join(' ');
      qEl.querySelector('details')?.addEventListener('toggle', (e) => { refusedOpen = e.currentTarget.open; });
      qEl.querySelector('[data-retry]')?.addEventListener('click', () => { const codes = [...failed.keys()]; failed.clear(); codes.forEach((k) => enqueue(k, source)); });
      try { cam?.setCount(count + ' کارتۆن' + (queue.length ? ' · ⏳' + queue.length : '') + (failed.size ? ' · ⚠️' + failed.size : '')); } catch { /* camera closed */ }
    }
    function drawCusts() {
      const rows = [...lines.values()].sort((a, b) => b.at - a.at).slice(0, 40);
      custs.hidden = !rows.length;
      custList.innerHTML = rows.map(({ it, c, loadCode }) => '<div class="gco-cust-row' + (c.complete ? ' done' : '') + '">'
        + '<div class="gco-cust-head"><span>' + who(it) + ' <small class="muted">' + esc(it.item_type) + ' · بار ' + ltr(loadCode) + '</small></span><b>' + counter(c) + (c.complete ? ' ✓' : '') + '</b></div>'
        + bar(c.in_erbil, c.expected) + missingHtml(c, 8) + '</div>').join('');
    }
    function addLog(html) {
      logWrap.hidden = false;
      log.insertAdjacentHTML('afterbegin', html);
      while (log.children.length > 80) log.lastElementChild.remove();
      m.querySelector('[data-log-count]').textContent = '(' + count + ')';
    }

    function enqueue(raw, from) {
      const code = cleanCode(raw);
      if (!code) return;
      source = from;
      if (queue.includes(code)) return;
      const seen = done.get(code);
      if (seen) {
        // Already checked in during this session: say so at once, without asking the server again.
        beep(false);
        const html = '<div class="gco-who"><b>' + who(seen.it) + '</b><span class="pill">' + esc(seen.it.item_type) + '</span></div><p class="gco-warn">⚠️ ئەم کارتۆنە ئێستا سکان کرا. ' + ltr(code) + '</p>';
        show(html, 'warn'); camStatus(html, 'warn');
        return;
      }
      failed.delete(code); refused.delete(code);
      queue.push(code);
      drawQueue();
      pump();
    }
    async function pump() {
      if (running) return;
      running = true;
      try {
        while (queue.length) {
          try { await sendOne(queue[0]); } catch (e) { failed.set(queue[0], err(e)); }
          queue.shift();
          drawQueue();
        }
      } finally { running = false; keepFocus(); }
    }
    async function sendOne(code) {
      let r;
      try {
        r = await kit.post('erbil_scan', { tracking: code, load_id: load?.id || null });
      } catch (e) {
        // No answer, a server error or a lost login: keep the code to send again.
        // A clear "no" (not registered, load closed…) is listed instead.
        const retry = !e?.status || e.status >= 500 || e.status === 429 || e.status === 401;
        const why = err(e);
        (retry ? failed : refused).set(code, why);
        if (retry) { try { cam?.forget(code); } catch { /* camera closed */ } }
        beep(false);
        const html = '<b>✕ ' + esc(why) + '</b><div class="muted" dir="ltr">' + esc(code) + '</div>' + (retry ? '<p class="muted">لە لیستی «دووبارە ناردن» ماوەتەوە.</p>' : '');
        show(html, 'bad'); camStatus(html, 'bad');
        addLog('<li class="bad"><span>' + ltr(code) + '</span><span class="muted">' + esc(why) + '</span><b>✕</b></li>');
        if (!m.isConnected) kit.toast('سکانی ' + code + ' تۆمار نەکرا: ' + why, 'bad');
        return;
      }
      const c = r.cartons, it = r.item, sc = r.scan;
      touched.add(r.load.id);
      done.set(code, { it, c });
      lines.set(String(it.id), { it, c, loadCode: r.load.load_code, at: Date.now() });
      const ok = sc.first_scan && !r.other_load;
      beep(ok);
      const warn = [];
      if (!sc.first_scan) warn.push('ئەم کارتۆنە پێشتر سکان کراوە (' + day(sc.scanned_at) + ').');
      if (r.other_load) warn.push('ئەم کارتۆنە سەر بە باری ' + ltr(r.load.load_code) + ' ـە، نەک ئەم بارە.');
      const carton = sc.kind === 'sticker' && sc.carton_no ? '<span class="pill">کارتۆنی ' + U(sc.carton_no + ' / ' + (sc.carton_total || '?')) + '</span>' : '<span class="pill">' + ltr(sc.tracking_number) + '</span>';
      const head = '<div class="gco-who"><b>' + who(it) + '</b><span class="pill">' + esc(it.item_type) + '</span>' + carton + '</div>'
        + '<div class="gco-count"><strong>' + counter(c) + '</strong> کارتۆن گەیشتووە' + (c.complete ? ' · <b class="gco-ok">✓ هەمووی گەیشت</b>' : ' · <b class="gco-miss">' + U(num(c.missing, 0)) + ' ماوە</b>') + '</div>'
        + bar(c.in_erbil, c.expected)
        + (warn.length ? '<p class="gco-warn">⚠️ ' + warn.join(' ') + '</p>' : '');
      show(head + '<span class="muted">بار ' + ltr(r.load.load_code) + '</span>'
        + missingHtml(c, 12)
        + (c.unlabelled ? '<p class="muted">' + U(num(c.unlabelled, 0)) + ' کارتۆن بێ کۆد هاتووە؛ بە چاو بیانژمێرە.</p>' : '')
        + (r.notification?.queued ? '<p class="gco-ok">کڕیار ئاگادار کرایەوە کە هەموو کارتۆنەکانی گەیشتوون.</p>' : '')
        + '<div class="actions">' + (r.weigh_needed ? '<button type="button" class="btn primary" data-weigh="' + esc(it.id) + '">⚖️ کێش و وێنە</button>' : '<span class="pill mint">کێشراوە</span>') + '</div>',
        ok ? 'ok' : 'warn');
      camStatus(head, ok ? 'ok' : 'warn');
      result.querySelector('[data-weigh]')?.addEventListener('click', (e) => {
        if (queue.length) { kit.toast('چاوەڕێ بکە تا ' + queue.length + ' سکانی ماوە دەنێردرێن.', 'bad'); return; }
        const id = e.currentTarget.dataset.weigh; kit.closeModal(); kit.openItem(id).catch(bad);
      });
      const lc = r.load_cartons;
      progress.innerHTML = '<div class="gco-loadbar"><span>بار ' + ltr(r.load.load_code) + ': <b>' + U(num(lc.in_erbil, 0) + ' / ' + num(lc.expected, 0)) + '</b> کارتۆن · ' + U(num(lc.lines_complete, 0) + ' / ' + num(lc.lines, 0)) + ' کڕیار تەواو</span>' + bar(lc.in_erbil, lc.expected) + '</div>'
        + (sc.load_arrived ? '<p class="gco-ok">بار ' + ltr(r.load.load_code) + ' وەک «گەیشتە هەولێر» تۆمار کرا.</p>' : '');
      drawCusts();
      if (sc.first_scan) {
        count++;
        addLog('<li><span>' + who(it) + '</span><span class="muted">' + esc(it.item_type) + '</span><b>' + U(num(c.in_erbil, 0) + '/' + num(c.expected, 0)) + '</b></li>');
      }
    }

    scannerInput(input, (v) => { input.value = ''; enqueue(v, 'keys'); });
    m.querySelector('[data-scan-form]').addEventListener('submit', (e) => { e.preventDefault(); primeAudio(); const v = input.value; input.value = ''; enqueue(v, 'keys'); });
    m.querySelector('[data-camera]')?.addEventListener('click', async () => {
      primeAudio();
      try { const code = await cameraCode(); if (code) enqueue(code, 'photo'); } catch (e) { bad(e); }
    });
    m.querySelector('[data-live]')?.addEventListener('click', async () => {
      primeAudio();
      if (cam) return;
      try {
        const ctl = await reader().live({
          title: '📥 سکانی هەولێر' + (load ? ' · ' + load.load_code : ''),
          hint: 'کامێرا بگرە سەر ستیکەری کارتۆن؛ هەر کارتۆنێک خۆکار دەخوێندرێتەوە.',
          onCode: (code) => enqueue(code, 'camera'),
          onClose: () => { cam = null; drawQueue(); },
        });
        cam = ctl.el.isConnected ? ctl : null;
        drawQueue();
      } catch (e) { cam = null; bad(e); }
    });
    // When the dialog closes: stop the camera, refresh the open load, and say if scans are still on their way.
    const observer = new MutationObserver(() => {
      if (document.getElementById('glModal') === m) return;
      observer.disconnect();
      try { cam?.stop(); } catch { /* already closed */ }
      if (queue.length) kit.toast(queue.length + ' سکان هێشتا دەنێردرێن…');
      else if (failed.size) kit.toast(failed.size + ' سکان نەگەیشتنە سێرڤەر؛ دووبارە سکانیان بکە.', 'bad');
      const S = kit.state;
      if (S.loadId && touched.has(S.loadId)) kit.openLoad(S.loadId).catch(() => {});
    });
    observer.observe(document.body, { childList: true });
    input.focus();
  }

  // ---------- 🚚 delivery with a photo ----------
  async function delivery(opts = {}) {
    const kit = K();
    const can = kit.state.can || {};
    if (!can.deliver && !can.rates) { kit.toast('گەیاندن بۆ کارمەندانی هەولێر، گەیاندن و شۆفێرە.', 'bad'); return; }
    const m = kit.modal('🚚 گەیاندن بە کڕیار', '<div class="gco-del" data-del></div>', { wide: true });
    const host = m.querySelector('[data-del]');
    const pick = new Set((opts.items || []).map((i) => i.id));
    function askCode(message) {
      host.innerHTML = '<form class="gco-scan-row" data-find novalidate><label class="sr-only" for="gcoDelCode">کارتۆن یان کۆدی GC</label>'
        + '<input id="gcoDelCode" class="field gl-big" data-code dir="ltr" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="search" placeholder="کارتۆنێک سکان بکە یان کۆدی GC (244)">'
        + '<button class="btn primary" type="submit">دۆزینەوە</button>' + cameraButtons('📷 کامێرا') + '</form>'
        + '<p class="muted gco-hint">هەر کارتۆنێکی کڕیار سکان بکە: هەموو کاڵاکانی کە لە هەولێرن دەردەکەون.</p>'
        + (message ? '<div class="gco-result bad"><b>✕ ' + esc(message) + '</b></div>' : '');
      const input = host.querySelector('[data-code]');
      const go = (v) => { v = cleanCode(v); if (v) find(asGc(v) ? { code: asGc(v) } : { tracking: v }); };
      scannerInput(input, (v) => { input.value = ''; primeAudio(); go(v); });
      host.querySelector('[data-find]').addEventListener('submit', (e) => { e.preventDefault(); primeAudio(); go(input.value); });
      host.querySelector('[data-live]')?.addEventListener('click', async () => { primeAudio(); try { const code = await liveOnce('🚚 گەیاندن · کارتۆنێکی کڕیار سکان بکە'); if (code) go(code); } catch (e) { bad(e); } });
      host.querySelector('[data-camera]')?.addEventListener('click', async () => { primeAudio(); try { const code = await cameraCode(); if (code) go(code); } catch (e) { bad(e); } });
      setTimeout(() => input.focus(), 30);
    }
    async function find(q) {
      host.innerHTML = '<div class="gco-loading">…</div>';
      try {
        const qs = Object.entries(q).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
        const r = await kit.api('?view=delivery&' + qs);
        beep(true);
        draw(r);
      } catch (e) { beep(false); askCode(err(e)); }
    }
    function draw(r) {
      const ready = r.ready || [], waiting = r.waiting || [], c = r.customer || {};
      if (!pick.size) ready.forEach((i) => pick.add(i.id));
      else for (const id of [...pick]) if (!ready.some((i) => i.id === id)) pick.delete(id);
      const line = (i, on) => '<label class="gco-line' + (on ? '' : ' off') + '">' + (on ? '<input type="checkbox" data-line="' + esc(i.id) + '"' + (pick.has(i.id) ? ' checked' : '') + '>' : '<span class="gco-dot">⏳</span>')
        + '<span class="gco-line-main"><b>' + esc(i.item_type) + '</b><small>بار ' + ltr(i.load_code || '—') + ' · ' + U(num(i.boxes, 0)) + ' کارتۆن'
        + (Number(i.cartons_registered) ? ' · 📦 ' + U(num(i.cartons_in_erbil, 0) + '/' + num(i.cartons_expected, 0)) + ' لە هەولێر' : '')
        + (i.weight_kg != null ? ' · ' + U(num(i.weight_kg) + ' kg') : '') + '</small></span>'
        + (on ? '' : '<span class="pill warn">' + (i.load_status === 'receiving' ? 'هێشتا نەنێردراوە' : i.load_status === 'shipped' ? 'لە ڕێگادایە' : 'نەکێشراوە') + '</span>') + '</label>';
      host.innerHTML = '<div class="gco-cust"><div><b>' + (c.gc_code ? ltr(c.gc_code) + ' · ' : '') + esc(c.name || r.customer_key) + '</b>'
        + (c.whatsapp_phone ? '<span class="muted" dir="ltr">' + esc(c.whatsapp_phone) + '</span>' : '') + '</div><button type="button" class="btn ghost" data-other>کڕیارێکی تر</button></div>'
        + (r.scanned?.delivered_at ? '<p class="gco-warn">⚠️ ئەم کارتۆنە پێشتر گەیەندراوە (' + day(r.scanned.delivered_at) + ').</p>' : '')
        + (ready.length ? '<h4>ئامادەی گەیاندن (' + ready.length + ')</h4><div class="gco-lines">' + ready.map((i) => line(i, true)).join('') + '</div>'
          : '<div class="empty">هیچ کاڵایەکی ئەم کڕیارە ئامادەی گەیاندن نییە.</div>')
        + (waiting.length ? '<h4 class="muted">هێشتا ئامادە نییە (' + waiting.length + ')</h4><div class="gco-lines">' + waiting.map((i) => line(i, false)).join('') + '</div>' : '')
        + (ready.length ? '<form class="gco-del-form" data-send novalidate><div class="form-grid">'
          + '<div class="form-field"><label for="gcoReceiver">وەرگر (ناوی ئەو کەسەی وەریگرت)</label><input id="gcoReceiver" class="field" maxlength="120" placeholder="' + esc(c.name || '') + '"></div>'
          + (can.rates || can.erbil ? '<div class="form-field"><label for="gcoDriver">شۆفێر</label><input id="gcoDriver" class="field" maxlength="80" placeholder="REBIN KIA"></div>' : '')
          + '</div><div class="form-field"><label>وێنەی گەیاندن (پێویستە)</label>' + kit.photoPicker('gcoDelPh') + '</div>'
          + '<button class="btn primary gl-big" type="submit" data-go>گەیاندن ✓</button></form>' : '');
      host.querySelector('[data-other]').addEventListener('click', () => { pick.clear(); askCode(); });
      host.querySelectorAll('[data-line]').forEach((x) => x.addEventListener('change', () => { x.checked ? pick.add(x.dataset.line) : pick.delete(x.dataset.line); sync(); }));
      const form = host.querySelector('[data-send]');
      if (!form) return;
      const photos = kit.bindPhotos(form, 'gcoDelPh');
      const go = form.querySelector('[data-go]');
      const sync = () => { go.textContent = 'گەیاندنی ' + pick.size + ' جۆر ✓'; go.disabled = !pick.size; };
      sync();
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!pick.size) { kit.toast('لانیکەم یەک ڕیز هەڵبژێرە.', 'bad'); return; }
        if (!photos.files.length) { kit.toast('وێنەیەکی گەیاندن پێویستە.', 'bad'); form.querySelector('.gl-photos')?.scrollIntoView({ block: 'center' }); return; }
        const fd = new FormData();
        fd.append('action', 'deliver');
        fd.append('item_ids', [...pick].join(','));
        fd.append('receiver', form.querySelector('#gcoReceiver').value.trim());
        const d = form.querySelector('#gcoDriver'); if (d && d.value.trim()) fd.append('delivery_driver', d.value.trim());
        const sent = [...photos.files];
        sent.forEach((f) => fd.append('photos', f, f.name));
        go.disabled = true; go.textContent = 'دەنێردرێت…';
        try {
          const res = await kit.api('', { method: 'POST', form: fd, timeout: 120000 });
          beep(true);
          done(res, c, sent);
          const S = kit.state;
          if (S.loadId) kit.openLoad(S.loadId).catch(() => {});
        } catch (x) { beep(false); go.disabled = false; sync(); bad(x); }
      });
    }
    function done(res, c, sent) {
      host.innerHTML = '<div class="gco-result ok"><b>✓ ' + U(num(res.delivered, 0)) + ' جۆر گەیەندرا</b><span class="muted">کڕیار لە پۆرتاڵ ئاگادار کرایەوە.</span></div>'
        + '<div class="gl-wa">' + kit.waHtml(res.whatsapp_text) + '</div>'
        + '<div class="actions"><button class="btn primary" data-share>واتسەپ لەگەڵ وێنە</button><button class="btn" data-copy>کۆپی</button><button class="btn" data-next>گەیاندنی کڕیارێکی تر</button></div>';
      host.querySelector('[data-share]').addEventListener('click', async () => { if (!(await kit.shareFiles(sent, res.whatsapp_text))) window.open(kit.waLink(c?.whatsapp_phone, res.whatsapp_text), '_blank', 'noopener'); });
      host.querySelector('[data-copy]').addEventListener('click', () => kit.copy(res.whatsapp_text));
      host.querySelector('[data-next]').addEventListener('click', () => { pick.clear(); askCode(); });
    }
    const first = (opts.items || [])[0];
    if (first) find({ key: first.directory_customer_id || first.customer_label });
    else if (opts.code) find({ code: opts.code });
    else askCode();
  }

  // ---------- 💵 accounts, payments, debts ----------
  const METHOD = { cash: 'نەختینە', transfer: 'حەواڵە', card: 'کارت', other: 'تر' };
  async function accounts() {
    const kit = K();
    if (!kit.state.can?.money) { kit.toast('ئەمە تەنها بۆ بەشی دارایی و ژمێریارییە.', 'bad'); return; }
    setPage('accounts');
    const r = await kit.api('?view=debts');
    const rows = (r.debtors || []).slice().sort((a, b) => b.due_usd - a.due_usd);
    const ageDays = (v) => v ? Math.max(0, Math.floor((Date.now() - Date.parse(v)) / 86400000)) : null;
    const v = kit.view();
    v.innerHTML = '<div class="gl gco">' + backBar('💵 حساب و قەرزی کڕیارانی کارگۆ', 'CARGO · ACCOUNTS')
      + '<div class="grid-kpi gl-kpi"><div class="kpi"><span>کۆی قەرزی ماوە</span><strong dir="ltr">' + esc(usd(r.total_due_usd)) + '</strong></div><div class="kpi"><span>کڕیاری قەرزدار</span><strong dir="ltr">' + esc(num(rows.length, 0)) + '</strong></div></div>'
      + '<div class="toolbar gl-toolbar"><form class="gco-scan-row" data-open-acc novalidate><input class="field" data-acc-code dir="ltr" placeholder="کۆدی GC (244) یان ناو" aria-label="کردنەوەی حسابی کڕیار"><button class="btn primary" type="submit">کردنەوەی حساب</button></form>'
      + '<input class="field" type="search" data-q placeholder="گەڕان لە لیستی قەرزداران" aria-label="گەڕان"></div>'
      + (rows.length ? '<div class="table-wrap"><table class="table gl-table"><thead><tr><th>کڕیار</th><th>ڕیز</th><th>کۆی نرخ</th><th>دراوە</th><th>ماوە</th><th>دوایین پارەدان</th><th>کۆنترین قەرز</th></tr></thead><tbody>'
        + rows.map((d) => '<tr data-acc="' + esc(d.key) + '" tabindex="0" data-text="' + esc(((d.gc_code || '') + ' ' + (d.name || '')).toLowerCase()) + '"><td><b>' + (d.gc_code ? ltr(d.gc_code) : '') + '</b><span class="gl-name">' + esc(d.name || '') + '</span></td>'
          + '<td>' + num(d.lines, 0) + '</td><td>' + U(usd(d.billed_usd)) + '</td><td>' + U(usd(d.paid_usd)) + '</td><td><b class="gco-due">' + U(usd(d.due_usd)) + '</b></td>'
          + '<td>' + (d.last_payment_on ? day(d.last_payment_on) : '<span class="muted">—</span>') + '</td><td>' + (d.oldest_unpaid_at ? U(num(ageDays(d.oldest_unpaid_at), 0)) + ' ڕۆژ' : '—') + '</td></tr>').join('')
        + '</tbody></table></div>' : '<div class="empty"><strong>هیچ کڕیارێک قەرزدار نییە</strong></div>')
      + '</div>';
    bindBack(v);
    const q = v.querySelector('[data-q]');
    q?.addEventListener('input', () => { const t = q.value.trim().toLowerCase(); v.querySelectorAll('tr[data-acc]').forEach((tr) => { tr.hidden = Boolean(t) && !tr.dataset.text.includes(t); }); });
    v.querySelectorAll('tr[data-acc]').forEach((tr) => {
      const go = () => account(tr.dataset.acc).catch(bad);
      tr.addEventListener('click', go); tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    });
    v.querySelector('[data-open-acc]').addEventListener('submit', (e) => {
      e.preventDefault();
      const raw = v.querySelector('[data-acc-code]').value.trim();
      if (raw) account(raw).catch(bad);
    });
  }

  async function account(ref, given) {
    const kit = K();
    const query = typeof ref === 'string' && asGc(ref) ? 'code=' + encodeURIComponent(asGc(ref)) : 'key=' + encodeURIComponent(String(ref || ''));
    const a = given || await kit.api('?view=account&' + query);
    setPage('account', a.customer.key);
    const can = kit.state.can || {};
    const b = a.balance, fx = Number(a.fx_iqd_per_usd || 1680);
    const loads = [];
    for (const l of a.lines) if (!loads.some((x) => x.id === l.load_id)) loads.push({ id: l.load_id, code: l.load_code, opened: l.opened_at });
    const unit = (l) => l.billing_unit === 'cbm' ? (l.cbm == null ? '—' : num(l.cbm, 3) + ' CBM') : (l.weight_kg == null ? '—' : num(l.weight_kg) + ' kg');
    const v = kit.view();
    v.innerHTML = '<div class="gl gco">' + backBar((a.customer.gc_code ? ltr(a.customer.gc_code) + ' · ' : '') + esc(a.customer.name), 'CARGO · CUSTOMER ACCOUNT')
      + '<div class="grid-kpi gl-kpi">'
      + '<div class="kpi"><span>کۆی نرخ</span><strong dir="ltr">' + esc(usd(b.billed_usd)) + '</strong><small>' + U(iqd(b.billed_usd * fx)) + '</small></div>'
      + '<div class="kpi"><span>دراوە</span><strong dir="ltr">' + esc(usd(b.paid_usd)) + '</strong><small>' + esc(num(b.payments, 0)) + ' پارەدان</small></div>'
      + '<div class="kpi ' + (b.due_usd > 0 ? 'gco-kpi-due' : 'gco-kpi-clear') + '"><span>ماوە</span><strong dir="ltr">' + esc(usd(b.due_usd)) + '</strong><small>' + U(iqd(Math.max(0, b.due_usd) * fx)) + '</small></div>'
      + (b.unpriced_lines ? '<div class="kpi"><span>بێ کێش یان نرخ</span><strong dir="ltr">' + esc(num(b.unpriced_lines, 0)) + '</strong><small>دواتر دەخرێتە سەر حساب</small></div>' : '')
      + '</div>'
      + (b.payments === 0 && b.billed_usd > 0 ? '<p class="muted gco-hint">هێشتا هیچ پارەدانێک لێرە تۆمار نەکراوە: «ماوە» لە دۆخی پارەدانی ڕیزەکانەوە دەژمێردرێت. لە یەکەم پارەدانەوە، دۆخی هەموو ڕیزەکان بە پێی پارەدانەکان (کۆنترین بار یەکەم) خۆکار دەگۆڕێت.</p>' : '')
      + '<div class="card"><div class="card-head"><h3>کاڵاکان</h3><span class="muted">' + esc(num(a.lines.length, 0)) + ' ڕیز</span></div><div class="table-wrap"><table class="table gl-table compact"><thead><tr><th>بار</th><th>جۆر</th><th>کارتۆن</th><th>کێش / CBM</th><th>نرخ</th><th>کۆ</th><th>پارەدان</th><th>گەیاندن</th></tr></thead><tbody>'
      + a.lines.map((l) => '<tr><td>' + ltr(l.load_code || '—') + '</td><td>' + esc(l.item_type) + '</td><td>' + num(l.boxes, 0) + '</td><td>' + U(unit(l)) + '</td><td>' + (l.rate_usd_per_kg == null ? '<span class="pill red">بێ نرخ</span>' : U(num(l.rate_usd_per_kg) + '$')) + '</td><td><b>' + U(usd(l.amount_usd)) + '</b></td><td>' + kit.payPill(l.payment_status) + '</td><td>' + (l.delivered_at ? day(l.delivered_at) : '<span class="muted">—</span>') + '</td></tr>').join('')
      + '</tbody></table></div></div>'
      + '<div class="card"><div class="card-head"><h3>پارەدانەکان</h3></div>' + (a.payments.length ? '<div class="table-wrap"><table class="table gl-table compact"><thead><tr><th>بەروار</th><th>بڕ</th><th>بە دۆلار</th><th>شێواز</th><th>بار</th><th>تۆمارکەر</th><th>تێبینی</th><th></th></tr></thead><tbody>'
        + a.payments.map((p) => '<tr class="' + (p.voided_at ? 'gco-void' : '') + '"><td>' + day(p.received_on) + '</td><td><b>' + U(p.currency === 'IQD' ? iqd(p.amount) : usd(p.amount)) + '</b>' + (p.currency === 'IQD' ? '<span class="gl-name" dir="ltr">1$ = ' + esc(num(p.fx_iqd_per_usd, 0)) + '</span>' : '') + '</td><td>' + U(usd(p.amount_usd)) + '</td>'
          + '<td>' + esc(METHOD[p.method] || p.method) + (p.in_cash_book ? ' <span class="pill mint" title="لە دەفتەری نەختینەی هەولێر تۆمارکرا">صندوق</span>' : '') + '</td><td>' + (p.load_code ? ltr(p.load_code) : '—') + '</td><td>' + esc(p.created_by || '') + '</td>'
          + '<td>' + esc(p.note || '') + (p.voided_at ? '<span class="gl-name">هەڵوەشێنراوە: ' + esc(p.void_reason || '') + (p.voided_by ? ' · ' + esc(p.voided_by) : '') + '</span>' : '') + '</td>'
          + '<td>' + (!p.voided_at && can.rates ? '<button class="btn small-btn danger" data-void="' + esc(p.id) + '">هەڵوەشاندنەوە</button>' : (p.voided_at ? '<span class="pill red">هەڵوەشێنراوە</span>' : '')) + '</td></tr>').join('')
        + '</tbody></table></div>' : '<div class="empty gl-small-empty">هێشتا هیچ پارەدانێک نییە</div>') + '</div>'
      + '</div>';
    const head = v.querySelector('[data-head-actions]');
    head.innerHTML = '<button class="btn primary" data-pay>+ وەرگرتنی پارە</button>'
      + '<select class="field gco-inv-load" data-inv-load aria-label="پسوولە بۆ"><option value="">هەموو بارەکان</option>' + loads.map((l) => '<option value="' + esc(l.id) + '">بار ' + esc(l.code) + '</option>').join('') + '</select>'
      + '<button class="btn" data-print>🖨️ پسوولە</button><button class="btn ghost" data-accounts>لیستی قەرزداران</button>';
    bindBack(v);
    head.querySelector('[data-accounts]').addEventListener('click', () => accounts().catch(bad));
    head.querySelector('[data-pay]').addEventListener('click', () => payModal(a));
    head.querySelector('[data-print]').addEventListener('click', () => printInvoice(a, head.querySelector('[data-inv-load]').value || null));
    v.querySelectorAll('[data-void]').forEach((btn) => btn.addEventListener('click', () => voidModal(a, a.payments.find((p) => p.id === btn.dataset.void))));
  }

  function payModal(a) {
    const kit = K();
    const due = Math.max(0, Number(a.balance.due_usd) || 0), fx = Number(a.fx_iqd_per_usd || 1680);
    const loads = [];
    for (const l of a.lines) if (!loads.some((x) => x.id === l.load_id)) loads.push({ id: l.load_id, code: l.load_code });
    const m = kit.modal('وەرگرتنی پارە · ' + (a.customer.gc_code ? ltr(a.customer.gc_code) + ' · ' : '') + esc(a.customer.name),
      '<form class="gl-form" data-pay-form novalidate><p class="gco-hint">ماوە: <b dir="ltr">' + esc(usd(due)) + '</b> · ' + U(iqd(due * fx)) + '</p><div class="form-grid">'
      + '<div class="form-field"><label for="gcoCur">دراو</label><select id="gcoCur" class="field" name="currency"><option value="USD">دۆلار ($)</option><option value="IQD">دینار (IQD)</option></select></div>'
      + '<div class="form-field"><label for="gcoAmt">بڕ</label><div class="gco-inline"><input id="gcoAmt" class="field gl-big" name="amount" inputmode="decimal" dir="ltr" required><button type="button" class="btn" data-all>هەمووی</button></div></div>'
      + '<div class="form-field" data-fx-row hidden><label for="gcoFx">نرخی دۆلار (1$ = ? IQD)</label><input id="gcoFx" class="field" name="fx_iqd_per_usd" inputmode="decimal" dir="ltr" value="' + esc(fx) + '"></div>'
      + '<div class="form-field"><label for="gcoMethod">شێواز</label><select id="gcoMethod" class="field" name="method">' + Object.entries(METHOD).map(([k, t]) => '<option value="' + k + '">' + t + '</option>').join('') + '</select></div>'
      + '<div class="form-field"><label for="gcoDate">بەروار</label><input id="gcoDate" class="field" type="date" name="received_on" value="' + esc(kit.today()) + '"></div>'
      + '<div class="form-field"><label for="gcoLoad">بۆ بار (ئارەزوومەندانە)</label><select id="gcoLoad" class="field" name="load_id"><option value="">—</option>' + loads.map((l) => '<option value="' + esc(l.id) + '">بار ' + esc(l.code) + '</option>').join('') + '</select></div>'
      + '<div class="form-field full"><label for="gcoNote">تێبینی</label><input id="gcoNote" class="field" name="note" maxlength="500"></div></div>'
      + '<p class="muted" data-usd-hint></p><p class="muted">پارەی نەختینە خۆکار لە دەفتەری نەختینەی هەولێر تۆمار دەکرێت. پارەکە لەسەر کۆنترین بارەکان دادەنرێت.</p>'
      + '<div class="modal-foot"><button class="btn primary" type="submit">تۆمارکردن</button><button class="btn" type="button" data-close>پاشگەزبوونەوە</button></div></form>');
    const f = m.querySelector('[data-pay-form]');
    const cur = f.elements.currency, amt = f.elements.amount, fxIn = f.elements.fx_iqd_per_usd, hint = f.querySelector('[data-usd-hint]');
    const val = (x) => Number(String(x || '').replace(/,/g, '.').replace(/[^\d.]/g, ''));
    const sync = () => {
      f.querySelector('[data-fx-row]').hidden = cur.value !== 'IQD';
      const n = val(amt.value), r = val(fxIn.value);
      hint.textContent = cur.value === 'IQD' && n > 0 && r > 0 ? 'بەرامبەر: ' + usd(Math.round(n / r * 100) / 100) : '';
    };
    cur.addEventListener('change', sync); amt.addEventListener('input', sync); fxIn.addEventListener('input', sync); sync();
    f.querySelector('[data-all]').addEventListener('click', () => { amt.value = cur.value === 'IQD' ? String(Math.round(due * val(fxIn.value || fx))) : String(due); sync(); });
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = f.querySelector('button[type=submit]');
      const data = { customer_key: a.customer.key, currency: cur.value, amount: amt.value.trim(), method: f.elements.method.value, received_on: f.elements.received_on.value, note: f.elements.note.value.trim() };
      if (cur.value === 'IQD') data.fx_iqd_per_usd = fxIn.value.trim();
      if (f.elements.load_id.value) data.load_id = f.elements.load_id.value;
      btn.disabled = true;
      try {
        const r = await kit.post('record_payment', data);
        kit.closeModal();
        kit.toast('پارە تۆمارکرا: ' + usd(r.payment.amount_usd) + (r.payment.in_cash_book ? ' · لە صندوقی هەولێر' : ''));
        await account(r.account.customer.key, r.account);
      } catch (x) { btn.disabled = false; bad(x); }
    });
  }

  function voidModal(a, p) {
    const kit = K();
    if (!p) return;
    const m = kit.modal('هەڵوەشاندنەوەی پارەدان', '<form class="gl-form" data-void-form novalidate>'
      + '<p>' + day(p.received_on) + ' · <b>' + U(p.currency === 'IQD' ? iqd(p.amount) : usd(p.amount)) + '</b> · ' + esc(METHOD[p.method] || p.method) + '</p>'
      + '<p class="muted">پارەدانەکە ناسڕێتەوە؛ وەک هەڵوەشێنراوە دەمێنێتەوە' + (p.in_cash_book ? ' و لە صندوقی هەولێر بڕێکی پێچەوانە تۆمار دەکرێت' : '') + '.</p>'
      + '<div class="form-field"><label for="gcoReason">هۆکار</label><input id="gcoReason" class="field" maxlength="300" required placeholder="بۆ نموونە: دووجار تۆمارکرا"></div>'
      + '<div class="modal-foot"><button class="btn danger" type="submit">هەڵوەشاندنەوە</button><button class="btn" type="button" data-close>پاشگەزبوونەوە</button></div></form>');
    m.querySelector('[data-void-form]').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = e.currentTarget.querySelector('button[type=submit]');
      btn.disabled = true;
      try {
        const r = await kit.post('void_payment', { id: p.id, reason: m.querySelector('#gcoReason').value.trim() });
        kit.closeModal(); kit.toast('پارەدان هەڵوەشێنرایەوە');
        await account(r.account.customer.key, r.account);
      } catch (x) { btn.disabled = false; bad(x); }
    });
  }

  // A4 invoice (one load) or statement (every load) of a customer, printed from the page itself.
  let printCleanup = null;
  function printInvoice(a, loadId) {
    const kit = K();
    const lines = a.lines.filter((l) => !loadId || l.load_id === loadId);
    if (!lines.length) { kit.toast('هیچ ڕیزێک نییە', 'bad'); return; }
    const fx = Number(lines[0].fx_iqd_per_usd || a.fx_iqd_per_usd || 1680);
    const total = Math.round(lines.reduce((s, l) => s + Number(l.amount_usd || 0), 0) * 100) / 100;
    const pays = a.payments.filter((p) => !p.voided_at && (!loadId || p.load_id === loadId));
    const loadCode = loadId ? lines[0].load_code : null;
    const no = 'GC-INV-' + (a.customer.gc_code || 'X').replace(/^GC-/, '') + '-' + (loadCode ? String(loadCode).replace(/[^\w-]+/g, '') : 'ALL') + '-' + kit.today().replace(/-/g, '');
    const unit = (l) => l.billing_unit === 'cbm' ? (l.cbm == null ? '—' : num(l.cbm, 3) + ' CBM') : (l.weight_kg == null ? '—' : num(l.weight_kg) + ' kg');
    const route = (l) => (kit.MODE[l.mode]?.[3] || '') + ' · ' + kit.oName(l.origin);
    printSheet('<div class="gco-inv" dir="rtl">'
      + '<header><div class="gco-inv-brand"><img src="/invoice-logo.png" alt=""><div><b>Globall Cloud</b><small>کارگۆ و گواستنەوە · هەولێر</small></div></div>'
      + '<div class="gco-inv-title"><h2>' + (loadId ? 'پسوولەی کارگۆ' : 'کەشفی حسابی کارگۆ') + '</h2><small dir="ltr">' + esc(loadId ? 'CARGO INVOICE' : 'CARGO STATEMENT') + '</small><span dir="ltr">' + esc(no) + '</span><span>' + day(new Date().toISOString()) + '</span></div></header>'
      + '<section class="gco-inv-to"><div><small>بۆ</small><b>' + (a.customer.gc_code ? '<bdi dir="ltr">' + esc(a.customer.gc_code) + '</bdi> · ' : '') + esc(a.customer.name) + '</b>' + (a.customer.whatsapp_phone ? '<span dir="ltr">' + esc(a.customer.whatsapp_phone) + '</span>' : '') + '</div>'
      + (loadId ? '<div><small>بار</small><b dir="ltr">' + esc(loadCode) + '</b><span>' + esc(route(lines[0])) + '</span></div>' : '') + '<div><small>نرخی دۆلار</small><b dir="ltr">1$ = ' + esc(num(fx, 0)) + ' IQD</b></div></section>'
      + '<table><thead><tr><th>#</th>' + (loadId ? '' : '<th>بار</th>') + '<th>جۆری کاڵا</th><th>کارتۆن</th><th>کێش / قەبارە</th><th>نرخی یەکە</th><th>کۆ ($)</th><th>دۆخ</th></tr></thead><tbody>'
      + lines.map((l, n) => '<tr><td>' + (n + 1) + '</td>' + (loadId ? '' : '<td dir="ltr">' + esc(l.load_code || '') + '</td>') + '<td dir="ltr">' + esc(l.item_type) + '</td><td>' + esc(num(l.boxes, 0)) + '</td><td dir="ltr">' + esc(unit(l)) + '</td>'
        + '<td dir="ltr">' + (l.rate_usd_per_kg == null ? '—' : esc(num(l.rate_usd_per_kg)) + '$') + '</td><td dir="ltr"><b>' + esc(usd(l.amount_usd)) + '</b></td><td>' + esc((kit.PAY[l.payment_status] || kit.PAY.unpaid)[0]) + '</td></tr>').join('')
      + '</tbody></table>'
      + '<section class="gco-inv-sum"><div><span>کۆی گشتی</span><b dir="ltr">' + esc(usd(total)) + '</b></div><div><span>بە دینار</span><b dir="ltr">' + esc(iqd(total * fx)) + '</b></div>'
      + (loadId ? '' : '<div><span>دراوە</span><b dir="ltr">' + esc(usd(a.balance.paid_usd)) + '</b></div><div class="due"><span>ماوە</span><b dir="ltr">' + esc(usd(a.balance.due_usd)) + '</b></div>')
      + (loadId ? '<div class="due"><span>کۆی قەرزی حساب</span><b dir="ltr">' + esc(usd(a.balance.due_usd)) + '</b></div>' : '') + '</section>'
      + (pays.length ? '<section class="gco-inv-pay"><h3>پارەدانەکان</h3><table><tbody>' + pays.map((p) => '<tr><td>' + day(p.received_on) + '</td><td dir="ltr">' + esc(p.currency === 'IQD' ? iqd(p.amount) : usd(p.amount)) + '</td><td dir="ltr">' + esc(usd(p.amount_usd)) + '</td><td>' + esc(METHOD[p.method] || '') + '</td></tr>').join('') + '</tbody></table></section>' : '')
      + (lines.some((l) => l.rate_usd_per_kg == null || (l.billing_unit === 'cbm' ? l.cbm == null : l.weight_kg == null)) ? '<p class="gco-inv-note">تێبینی: ئەو ڕیزانەی بێ کێش یان نرخن، دوای کێشان دەخرێنە سەر حساب.</p>' : '')
      + '<footer>سوپاس بۆ متمانەتان · Globall Cloud · globall-cloud.pages.dev</footer></div>');
  }

  // Print one A4 sheet from the page itself (no pop-up); the console comes back after printing.
  function printSheet(html, { landscape = false } = {}) {
    if (printCleanup) printCleanup();
    const sheet = document.createElement('div');
    sheet.id = 'gcoPrintSheet';
    sheet.setAttribute('aria-hidden', 'true');
    sheet.innerHTML = html;
    const pageCss = document.createElement('style');
    pageCss.id = 'gcoPrintPage';
    pageCss.textContent = '@page{size:A4' + (landscape ? ' landscape' : '') + ';margin:12mm}';
    document.head.appendChild(pageCss);
    document.body.appendChild(sheet);
    document.documentElement.classList.add('gco-printing');
    let finished = false;
    printCleanup = () => {
      if (finished) return;
      finished = true; printCleanup = null;
      document.documentElement.classList.remove('gco-printing');
      sheet.remove(); pageCss.remove();
      window.removeEventListener('afterprint', printCleanup);
    };
    window.addEventListener('afterprint', printCleanup);
    const img = sheet.querySelector('img');
    const go = () => requestAnimationFrame(() => requestAnimationFrame(() => {
      window.print();
      setTimeout(() => {
        const tidy = () => { if (printCleanup) printCleanup(); };
        window.addEventListener('pointerdown', tidy, { once: true, capture: true });
        window.addEventListener('keydown', tidy, { once: true, capture: true });
      }, 600);
    }));
    if (img && !img.complete) { img.addEventListener('load', go, { once: true }); img.addEventListener('error', go, { once: true }); } else go();
  }

  // ---------- 📊 dashboard ----------
  async function dashboard() {
    const kit = K();
    setPage('dashboard');
    const r = await kit.api('?view=dashboard');
    kit.state.can = r.can || kit.state.can;
    const can = kit.state.can, t = r.totals, money = r.money;
    const maxDay = Math.max(1, ...r.received.map((d) => d.lines));
    const tile = (label, value, sub, cls = '') => '<div class="kpi ' + cls + '"><span>' + esc(label) + '</span><strong dir="ltr">' + esc(value) + '</strong>' + (sub ? '<small>' + sub + '</small>' : '') + '</div>';
    const loadRow = (l, cells) => '<tr data-load="' + esc(l.id) + '" tabindex="0"><td><b>' + ltr(l.load_code) + '</b></td><td>' + kit.routeBadge(l) + '</td>' + cells + '</tr>';
    const v = kit.view();
    v.innerHTML = '<div class="gl gco">' + backBar('📊 داشبۆردی کارگۆ', 'CARGO · DASHBOARD · ' + r.today)
      + '<div class="grid-kpi gl-kpi">'
      + tile('ڕیزی وەرگیراوی ئەمڕۆ', num(t.received_today_lines, 0), U(num(t.received_today_cartons, 0)) + ' کارتۆنی کۆددار')
      + tile('بار لە وەرگرتندا', num(t.receiving_loads, 0))
      + tile('بار لە ڕێگا', num(t.in_transit_loads, 0), U(num(t.in_transit_boxes, 0)) + ' کارتۆن · ' + U(num(t.in_transit_kg) + ' kg'))
      + tile('ڕیزی چاوەڕێی کێشان لە هەولێر', num(t.awaiting_weigh, 0), '', t.awaiting_weigh ? 'gco-kpi-due' : '')
      + tile('ڕیزی ئامادەی گەیاندن', num(t.awaiting_delivery, 0), '', t.awaiting_delivery ? 'gco-kpi-warn' : '')
      + (money ? tile('قەرزی ماوەی کڕیاران', usd(money.total_due_usd), U(num(money.debtors, 0)) + ' کڕیار', money.total_due_usd > 0 ? 'gco-kpi-due' : '')
        + tile('پارەی وەرگیراوی ئەمڕۆ', usd(money.paid_today_usd), 'ئەم مانگە: ' + U(usd(money.paid_month_usd))) : '')
      + '</div>'
      + '<div class="two-col gl-two">'
      + '<div class="card"><div class="card-head"><h3>وەرگرتنی ٧ ڕۆژی ڕابردوو</h3><span class="muted">ڕیزی کاڵا · کڕیار · کارتۆنی کۆددار</span></div><div class="gco-days">'
      + r.received.map((d) => '<div class="gco-day"><span>' + day(d.date) + '</span><span class="gco-daybar"><i style="width:' + Math.round(d.lines / maxDay * 100) + '%"></i></span><b>' + U(num(d.lines, 0)) + '</b><small>' + U(num(d.customers, 0)) + ' کڕیار · ' + U(num(d.cartons, 0)) + ' کارتۆن</small></div>').join('')
      + '</div></div>'
      + '<div class="card"><div class="card-head"><h3>🚚 بار لە ڕێگا</h3></div>' + (r.in_transit.length ? '<div class="table-wrap"><table class="table gl-table compact"><thead><tr><th>بار</th><th>ڕێگا</th><th>نێردرا</th><th>ڕۆژ</th><th>کارتۆن</th><th>کێش</th></tr></thead><tbody>'
        + r.in_transit.map((l) => loadRow(l, '<td>' + day(l.shipped_at) + '</td><td><b>' + U(num(l.days_on_way, 0)) + '</b></td><td>' + num(l.boxes, 0) + '</td><td>' + U(num(l.dubai_weight_kg) + ' kg') + '</td>')).join('') + '</tbody></table></div>' : '<div class="empty gl-small-empty">هیچ بارێک لە ڕێگا نییە</div>') + '</div>'
      + '</div>'
      + '<div class="two-col gl-two">'
      + '<div class="card"><div class="card-head"><h3>📍 لە هەولێر</h3>' + (can.erbil ? '<button class="btn small-btn" data-op-scan>📥 سکان</button>' : '') + '</div>' + (r.arrived.length ? '<div class="table-wrap"><table class="table gl-table compact"><thead><tr><th>بار</th><th>ڕێگا</th><th>گەیشت</th><th>چاوەڕێی کێشان</th><th>ئامادەی گەیاندن</th><th>گەیەندراو</th></tr></thead><tbody>'
        + r.arrived.map((l) => loadRow(l, '<td>' + day(l.arrived_at) + '</td><td>' + (l.awaiting_weigh ? '<span class="pill warn">' + l.awaiting_weigh + '</span>' : '0') + '</td><td>' + (l.awaiting_delivery ? '<span class="pill">' + l.awaiting_delivery + '</span>' : '0') + '</td><td>' + num(l.delivered_lines, 0) + '/' + num(l.lines, 0) + '</td>')).join('') + '</tbody></table></div>' : '<div class="empty gl-small-empty">هیچ بارێک لە هەولێر چاوەڕێ ناکات</div>') + '</div>'
      + '<div class="card"><div class="card-head"><h3>📦 لە وەرگرتندا</h3></div>' + (r.receiving.length ? '<div class="table-wrap"><table class="table gl-table compact"><thead><tr><th>بار</th><th>ڕێگا</th><th>کرایەوە</th><th>کڕیار</th><th>کارتۆن</th></tr></thead><tbody>'
        + r.receiving.map((l) => loadRow(l, '<td>' + day(l.opened_at) + '</td><td>' + num(l.customers, 0) + '</td><td>' + num(l.boxes, 0) + '</td>')).join('') + '</tbody></table></div>' : '<div class="empty gl-small-empty">هیچ بارێک لە وەرگرتندا نییە</div>') + '</div>'
      + '</div>'
      + (money ? '<div class="two-col gl-two">'
        + '<div class="card"><div class="card-head"><h3>💰 قازانجی بارەکان</h3><span class="muted">پارەی کڕیاران لە بەرامبەر تێچووی گواستنەوە</span></div>' + (money.loads.length ? '<div class="table-wrap"><table class="table gl-table compact"><thead><tr><th>بار</th><th>ڕێگا</th><th>پارەی کڕیاران</th><th>تێچوو</th><th>قازانج</th><th>وەرگیراو</th></tr></thead><tbody>'
          + money.loads.map((l) => loadRow(l, '<td>' + U(usd(l.amount_usd)) + (l.unpriced || l.unweighed ? ' <span class="pill warn" title="ڕیزی بێ نرخ یان بێ کێش">' + ((l.unpriced || 0) + (l.unweighed || 0)) + '</span>' : '') + '</td><td>' + U(usd(l.carrier_cost_usd)) + (l.missing_carrier_rates ? ' <span class="pill red" title="نرخی گواستنەوە کەمە">!</span>' : '') + '</td><td><b class="' + (l.profit_usd < 0 ? 'gco-due' : 'gco-ok') + '">' + U(usd(l.profit_usd)) + '</b></td><td>' + U(usd(l.paid_usd)) + '</td>')).join('') + '</tbody></table></div>' : '<div class="empty gl-small-empty">هێشتا هیچ بارێک نەنێردراوە</div>') + '</div>'
        + '<div class="card"><div class="card-head"><h3>🧾 زۆرترین قەرز</h3><button class="btn small-btn" data-op-accounts>هەموو قەرزداران</button></div>' + (money.top_debtors.length ? '<div class="table-wrap"><table class="table gl-table compact"><thead><tr><th>کڕیار</th><th>ماوە</th><th>دوایین پارەدان</th></tr></thead><tbody>'
          + money.top_debtors.map((d) => '<tr data-acc="' + esc(d.key) + '" tabindex="0"><td><b>' + (d.gc_code ? ltr(d.gc_code) : '') + '</b><span class="gl-name">' + esc(d.name || '') + '</span></td><td><b class="gco-due">' + U(usd(d.due_usd)) + '</b></td><td>' + (d.last_payment_on ? day(d.last_payment_on) : '—') + '</td></tr>').join('') + '</tbody></table></div>' : '<div class="empty gl-small-empty">هیچ قەرزێک نییە</div>') + '</div>'
        + '</div>' : '')
      + '</div>';
    const head = v.querySelector('[data-head-actions]');
    head.innerHTML = (can.erbil ? '<button class="btn" data-op-scan>📥 سکانی هەولێر</button>' : '') + (can.deliver || can.rates ? '<button class="btn" data-op-deliver>🚚 گەیاندن</button>' : '') + '<button class="btn" data-op-reload aria-label="نوێکردنەوە">↻</button>';
    bindBack(v);
    v.querySelectorAll('[data-op-scan]').forEach((b) => b.addEventListener('click', () => erbilScan(null).catch(bad)));
    v.querySelector('[data-op-deliver]')?.addEventListener('click', () => delivery().catch(bad));
    v.querySelector('[data-op-reload]').addEventListener('click', () => dashboard().catch(kit.fail));
    v.querySelector('[data-op-accounts]')?.addEventListener('click', () => accounts().catch(bad));
    v.querySelectorAll('tr[data-load]').forEach((tr) => { const go = () => kit.openLoad(tr.dataset.load).catch(kit.fail); tr.addEventListener('click', go); tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); }); });
    v.querySelectorAll('tr[data-acc]').forEach((tr) => { const go = () => account(tr.dataset.acc).catch(bad); tr.addEventListener('click', go); tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); }); });
  }

  window.gcCargoOps = Object.freeze({ erbilScan, delivery, accounts, account, dashboard, printInvoice, printSheet });
})();
