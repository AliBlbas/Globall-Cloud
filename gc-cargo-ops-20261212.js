(() => {
  'use strict';
  const uiText = value => window.GCLocale?.text(value) ?? value;

  /*
   * Staff Console — loads (بار), after the origin:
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
  const pending = () => window.gcScanJournal?.show();
  const localState = journal => journal?.durable ? window.gcScanJournal.offline(journal.dubai) : window.gcScanJournal?.unsafe();
  const retryNote = journal => '<p translate="no" role="status">' + esc(localState(journal) || '') + '</p>';
  const esc = (v) => K().esc(v);
  const U = (v) => K().U(v);
  const ltr = (v) => K().ltr(v);
  const num = (v, d) => K().num(v, d);
  const usd = (v) => K().usd(v);
  const iqd = (v) => K().iqd(v);
  const day = (v) => K().day(v);

  // One GC code written in different ways: GC-1005, gc 1005, GC1005.
  const gcKey = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const KU = [
    [/Incomplete receipt/i, 'وەرگرتن پشتڕاست نەکرایەوە. دووبارە هەوڵ بدەرەوە.'],
    [/Not on the selected receipt line/i, 'ئەم بارکۆدە هی ڕیزە هەڵبژێردراوەکە نییە. تۆمار نەکرا.'],
    [/Receipt selection changed/i, 'زانیاریی بار گۆڕاوە، لیستەکە دووبارە بکەرەوە.'],
    [/Invalid or expired receipt code/i, 'کۆدەکە هەڵەیە یان کاتەکەی بەسەرچووە. لە کڕیار کۆدی نوێ بخوازە.'],
    [/needs the customer receipt code/i, 'کۆدی وەرگرتنی کڕیار پێویستە. تەنها ئەو ڕیزە هەڵبژێرە.'],
    [/Use one line with its 8-digit/i, 'تەنها یەک ڕیز هەڵبژێرە و 8 ژمارەی کۆدی وەرگرتن بنووسە.'],
    [/load or carton changed/i, 'بار یان کارتۆنەکە گۆڕاوە. دووبارە سکان بکە.'],
    [/carton belongs to another load/i, 'ئەم کارتۆنە هی بارێکی ترە'],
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
    [/no cargo yet/i, 'ئەم کڕیارە هیچ بارێکی نییە.'],
    [/Scan a carton or enter/i, 'کارتۆنێک سکان بکە یان کۆدی GC بنووسە.'],
    [/Currency must be|Payment method must/i, 'دراو یان شێوازی پارەدان دروست نییە.'],
    [/without a photo/i, 'گەیاندن بێ وێنە تەنها بۆ بەڕێوەبەرە؛ «گەیاندن بە وێنە» بەکاربهێنە.'],
    [/Choose 1 to 200 lines/i, 'لانیکەم یەک ڕیز هەڵبژێرە.'],
    [/Received date must be/i, 'بەروار دروست نییە.'],
    [/Only Erbil warehouse staff can scan/i, 'سکانی هەولێر تەنها بۆ کارمەندانی کۆگای هەولێرە.'],
    [/Only finance staff/i, 'ئەمە تەنها بۆ بەشی دارایی و ژمێریارییە.'],
    [/Only managers and accountants can void/i, 'هەڵوەشاندنەوەی پارەدان تەنها بۆ بەڕێوەبەر و ژمێریارە.'],
    [/Customer not found/i, 'کڕیار نەدۆزرایەوە.'],
    [/camera_restricted/, 'وێبگەڕ دەستگەیشتن بە کامێرا سنووردار دەکات. بەستەرەکە ڕاستەوخۆ لە Safari یان Chrome بکەرەوە، یان بارکۆدەکە بنووسە.'],
    [/camera_denied/, 'ڕێگە بە کامێرا نەدراوە. لە ڕێکخستنی وێبگەڕ ڕێگەی کامێرا بدە، یان بارکۆدەکە بە دەست بنووسە.'],
    [/camera_busy/, 'کامێرا لەلایەن بەرنامەیەکی ترەوە بەکاردێت. ئەو بەرنامەیە دابخە و دووبارە هەوڵ بدە.'],
    [/camera_unavailable/, 'کامێرای ڕاستەوخۆ لەم ئامێرەدا نییە؛ «📸 وێنە» یان سکانەری بارکۆد بەکاربهێنە.'],
    [/label_multiple_parcels/, 'زیاتر لە یەک ژمارەی گەیاندن هەیە. تەنها یەک پارسێل پیشان بدە.'],
    [/label_reader_unavailable/, 'خوێنەری بارکۆد بار نەبوو. پەڕەکە نوێ بکەرەوە.'],
    [/customer notice could not be saved/i, 'ئاگادارکردنەوەی کڕیار پاشەکەوت نەکرا؛ کورتەکە دووبارە بنێرەوە.'],
  ];
  const err = (e) => {
    const m = String(e?.message || e || '');
    for (const [re, t] of KU) if (re.test(m)) return t;
    return K().kuError(m);
  };
  const bad = (e) => K().toast(err(e), 'bad');

  // Unlock during the operator's gesture, including on iOS. A sound
  // delayed by a suspended context might be mistaken for the next parcel.
  let audio = null, unlocking = null, nextTone = 0;
  function primeAudio() {
    try {
      if (!audio || audio.state === 'closed') {
        audio = new (window.AudioContext || window.webkitAudioContext)();
        unlocking = null;
        nextTone = 0;
      }
      if (audio.state !== 'running' && !unlocking) {
        const ctx = audio;
        const unlock = ctx.createBufferSource();
        unlock.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
        unlock.connect(ctx.destination); unlock.start();
        unlocking = ctx.resume().catch(() => {}).finally(() => { if (ctx === audio) unlocking = null; });
      }
      return audio;
    } catch { return null; }
  }
  function sound(ok, reason = '') {
    const ctx = primeAudio();
    if (!ctx) return false;
    const started = Date.now();
    const play = () => {
      if (ctx !== audio || ctx.state !== 'running' || Date.now() - started > 300) return false;
      try {
        const at = Math.max(ctx.currentTime, Math.min(nextTone, ctx.currentTime + 0.18));
        const pulse = (hz, begin, length, type) => {
          const o = ctx.createOscillator(), g = ctx.createGain();
          o.type = type;
          o.frequency.value = hz;
          g.gain.setValueAtTime(0.0001, begin);
          g.gain.linearRampToValueAtTime(0.22, begin + 0.008);
          g.gain.setValueAtTime(0.20, begin + length * 0.70);
          g.gain.exponentialRampToValueAtTime(0.0001, begin + length);
          o.connect(g).connect(ctx.destination);
          o.start(begin); o.stop(begin + length + 0.005);
        };
        if (ok) pulse(1320, at, 0.135, 'sine');
        else {
          const low = reason === 'duplicate' ? 580 : reason === 'conflict' ? 430 : 340;
          pulse(low, at, 0.115, 'triangle');
          pulse(low * 0.75, at + 0.175, 0.145, 'triangle');
        }
        nextTone = at + (ok ? 0.155 : 0.345);
        return true;
      } catch { return false; }
    };
    return ctx.state === 'running' ? play() : unlocking?.then(play) ?? false;
  }
  function beep(ok, reason = '') {
    try { navigator.vibrate?.(ok ? 40 : [90,65,115]); } catch { /* no vibration */ }
    sound(ok, reason);
  }
  const testSound = '<button type="button" class="btn ghost gcp-test" data-test-sound>'
    + '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">'
    + '<path d="M3 9h4l5-4v14l-5-4H3zM16 8q4 4 0 8M19 5q7 7 0 14"/></svg><span>تاقیکردنەوەی دەنگ</span></button>';
  function bindSound(m) {
    m.addEventListener('keydown', primeAudio, { capture:true });
    m.addEventListener('click', primeAudio, { capture:true });
    m.addEventListener('click', async e => {
      const btn = e.target.closest('[data-test-sound]');
      if (!btn || btn.disabled) return;
      btn.disabled = true;
      const played = await Promise.race([sound(true), new Promise(resolve => setTimeout(() => resolve(false), 600))]);
      if (!m.isConnected) return;
      K().toast(played ? 'دەنگێکی بەرز بۆ سەرکەوتن، دوو دەنگی نزم بۆ هەڵە.' : 'دەنگ بەردەست نییە. دەنگ و ڕێگەپێدانی مۆبایلەکەت بپشکنە.', played ? '' : 'bad');
      setTimeout(() => {
        if (played && btn.isConnected) sound(false);
        btn.disabled = false;
      }, 500);
    });
  }
  window.gcScanFeedback = Object.freeze({ primeAudio, beep });
  const cleanCode = (v) => String(v || '').normalize('NFKC').toUpperCase().replace(/\s+/g, '');
  // "244", "gc244" or "GC-244" is a customer; anything else is a carton code.
  const latinDigits = v => String(v).replace(/[٠-٩۰-۹]/g, ch => String(ch.charCodeAt(0) & 15));
  const asGc = (v) => { const m = latinDigits(cleanCode(v)).match(/^(?:GC-?)?(\d{1,6})$/); return m ? 'GC-' + m[1] : null; };
  const bar = (part, whole) => '<span class="gco-bar' + (whole && part >= whole ? ' done' : '') + '"><i style="width:' + (whole ? Math.min(100, Math.round(part / whole * 100)) : 0) + '%"></i></span>';
  const who = (x) => (x?.gc_code ? ltr(x.gc_code) + ' · ' : '') + '<bdi translate="no">' + esc(x?.customer_label || x?.name || '') + '</bdi>';
  const pad3 = (n) => String(n).padStart(3, '0');

  const STICKER_CODE = /^(?:GC-[1-9]\d{1,5}|GCN)-[0-9A-F]{8,12}-C\d{3}$/;
  // Each print run starts at C001, even on the same customer's line.
  // Only compress consecutive stickers from the same run. Keep the complete
  // prefix even when every other batch was scanned or paged off the list.
  function missingHtml(c, limit = 10) {
    const list = c?.not_scanned || [];
    if (!list.length || c.complete) return '';
    const runs = new Map(), other = [];
    for (const p of list) {
      const n = Number(p.carton_no);
      if (p.kind !== 'sticker' || !STICKER_CODE.test(p.code) || n !== Number(p.code.slice(-3))) {
        other.push(p.code);
        continue;
      }
      const prefix = p.code.slice(0, -3);
      if (!runs.has(prefix)) runs.set(prefix, []);
      runs.get(prefix).push(n);
    }
    const parts = [];
    for (const [prefix, numbers] of runs) {
      numbers.sort((a, b) => a - b);
      for (let i = 0; i < numbers.length; i++) {
        const start = numbers[i];
        while (numbers[i + 1] === numbers[i] + 1) i++;
        parts.push(prefix + pad3(start) + (numbers[i] > start ? '–C' + pad3(numbers[i]) : ''));
      }
    }
    parts.push(...other);
    const notScanned = Math.max(list.length, Number(c.registered || 0) - Number(c.in_erbil || 0));
    const more = parts.length > limit || notScanned > list.length;
    return '<p class="gco-left"><span class="muted">کۆدی سکان نەکراو</span> ' + parts.slice(0, limit).map((p) => '<span class="pill">' + ltr(p) + '</span>').join(' ') + (more ? ' <span class="muted">…</span>' : '') + '</p>';
  }

  // A USB or Bluetooth scanner types like a keyboard. With the Kurdish or Arabic
  // layout switched on, "GC-244" would arrive as Arabic letters, so the physical
  // key is read instead of the typed character. Scanners that send no Enter are
  // caught by their speed: a fast burst of keys followed by a pause is one code.
  const KEY_CHAR = (e) => {
    const c = e.code || '';
    // Preserve separators in labelled QR/URL fields from a keyboard wedge.
    if (e.shiftKey && /^[?&:_#|{}"+]$/.test(e.key)) return e.key;
    let m = /^Key([A-Z])$/.exec(c); if (m) return m[1];
    m = /^(?:Digit|Numpad)(\d)$/.exec(c); if (m) return m[1];
    return { Minus: '-', NumpadSubtract: '-', Period: '.', NumpadDecimal: '.', Slash: '/', NumpadDivide: '/' }[c] || '';
  };
  // submit(code, { scanned }): scanned is false when a person typed the code (slow keys, a phone
  // keyboard), so Enter then does what the form's button does.
  function scannerInput(input, submit) {
    let times = [], idle = 0, injected = false;
    const cartons = input.hasAttribute('data-carton-scanner');
    // The last n keys (at least min of them) came less than ms apart on average: no person types that fast.
    const fast = (n, min, ms) => { const t = times.slice(-n); return t.length >= min && (t[t.length - 1] - t[0]) / (t.length - 1) < ms; };
    // On a busy phone two or more hardware scans can reach the field
    // before its idle timer runs. Accept a run only if the whole field was
    // appended by the device and every part is a complete, numbered sticker.
    // Do not interpret pasted lists, partial text or carrier IDs as a batch.
    let appended = 0;
    const cartonRun = () => {
      const raw = input.value;
      if (!cartons || raw.length !== appended || !/-C\d{3}$/i.test(raw)) return null;
      const parts = raw.toUpperCase().split(/(?=GCN?-)/);
      return parts.length > 1 && parts.every(c => STICKER_CODE.test(c) && !c.endsWith('-C000')) ? parts : null;
    };
    const fire = () => {
      clearTimeout(idle);
      // A scanner: the code ends in a fast burst of keys (4 is the shortest code taken; keys a person
      // typed before it do not count), or the device put the whole code in at once.
      const scanned = fast(8, 4, 80) || injected;
      const sequence = cartons && (injected || fast(64, 6, 40)) && cartonRun();
      times = []; injected = false; appended = 0;
      if (sequence) {
        for (const code of sequence) submit(code, { scanned: true, raw: code });
        return;
      }
      const raw = input.value;
      const v = cleanCode(raw);
      if (v) submit(v, { scanned, raw });
    };
    const defer = delay => {
      const original = input.value;
      idle = setTimeout(() => {
        // A correction, replacing the dialog or opening the camera must
        // never send a partially edited number left by the previous burst.
        if (input.isConnected && !input.disabled && !input.closest('[inert]') && original === input.value) fire();
        else { times = []; injected = false; appended = 0; }
      }, delay);
    };
    input.addEventListener('keydown', (e) => {
      if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter' || (e.key === 'Tab' && cleanCode(input.value))) { e.preventDefault(); fire(); return; }
      const ch = KEY_CHAR(e);
      if (!ch) return;                       // phone keyboards and other keys type as usual
      e.preventDefault();
      const atEnd = input.selectionStart === input.value.length;
      const append = atEnd && (!input.value || input.value.length === appended);
      input.setRangeText(ch, input.selectionStart ?? input.value.length, input.selectionEnd ?? input.value.length, 'end');
      appended = append ? input.value.length : 0;
      // Measure when the input happened. Rendering a long list can delay
      // delivery of one key and make a hardware scan look hand-typed.
      const now = Number.isFinite(e.timeStamp) && e.timeStamp > 0 ? e.timeStamp : performance.now();
      if (times.length && now < times[times.length - 1]) times = [];
      times.push(now);
      if (times.length > 64) times.shift();
      clearTimeout(idle);
      const v = cleanCode(input.value);
      const quick = fast(64, 6, 40);
      // An internal carton ID ends in exactly three digits. Variable-length
      // courier numbers still need the longer pause or a terminator.
      if (STICKER_CODE.test(v) || (quick && cartonRun())) defer(cartons && quick ? 75 : 160);
      else if (quick && !(cartons && /^(?:GC-\d{1,6}|GCN)-[0-9A-F]/.test(v))) defer(320);
    });
    input.addEventListener('input', (e) => {
      // Physical keys handled above use setRangeText without an input
      // event. Native edits and IME changes cancel any prior timer.
      clearTimeout(idle);
      times = [];
      injected = !e.isComposing && e.inputType === 'insertText' && (e.data || '').length > 3;
      const sticker = cartons && injected && STICKER_CODE.test(e.data.toUpperCase());
      const append = sticker && input.value.endsWith(e.data) &&
        (input.value === e.data || input.value.length === appended + e.data.length);
      appended = append ? input.value.length : 0;
      if (append && (input.value === e.data || cartonRun())) defer(75);
    });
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
    if (!out.tracking) { beep(false); K().toast('بارکۆد نەخوێندرایەوە؛ نزیکتر وێنە بگرە یان بە دەست بینووسە.', 'bad'); return null; }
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
  function setPage(page, arg) { const S = K().state; S.page = page; S.pageArg = arg; S.want = null; S.loadId = null; S.load = null; }
  // After work in a dialog, the load's page is drawn again only if staff are still on it (or opening it).
  const refreshLoad = (id) => { const kit = K(); return (kit.refreshLoad ? kit.refreshLoad(id) : kit.state.loadId === id ? kit.openLoad(id) : Promise.resolve()).catch(() => {}); };
  const backBar = (title, eyebrow) => '<div class="section-head"><div><button class="btn ghost gl-back" data-back>→ ' + esc((K().state.back && K().state.backLabel) || 'بارەکان') + '</button><div class="eyebrow">' + esc(eyebrow) + '</div><h1>' + title + '</h1></div><div class="actions" data-head-actions></div></div>';
  function bindBack(root) { root.querySelector('[data-back]')?.addEventListener('click', () => K().backToLoads().catch(K().fail)); }

  // ---------- 📥 Erbil check-in ----------
  // Built for big customers (150+ cartons): every scan goes into a queue and is
  // sent in order, so a fast scanner never loses a carton; one that does not
  // reach the server stays listed with a "send again" button.
  // The loading list is always tied to one origin, load, operator and pass.
  // Dispatch and scanner replies are checked against the server, never local counters.
  // The ready reasons of a manager are shown in the language of the reader. Own words stay as they were written.
  const REASONS=['بارەکە پێشتر ڕۆیشتووە','هەموو کارتۆنەکان بارکراون، بەڵام سکان نەکراون','بارکۆدی هەندێک کارتۆن ناخوێندرێتەوە'];
  async function loading(load) {
    const kit=K(), actor=window.gcStaffIdentity?.id;
    if (!actor || !load?.id || !['dubai','china'].includes(load.origin)) return;
    const edit=load.status==='receiving';
    const manager=['super_admin','admin'].includes(kit.state.can?.role);
    const btn=(label,attr,cls='ghost')=>'<button type="button" class="btn '+cls+'" '+attr+'>'+label+'</button>';
    const choice=(value,label)=>'<label><input type="radio" name="gcLdReason" value="'+value+'"><span>'+label+'</span></label>';
    const m=kit.modal((edit?'پشکنین و ناردن بۆ هەولێر':'تۆماری بارکردن')+' · '+ltr(load.load_code),'<div class="gcld" data-loading>'
      +'<div class="gcld-state" data-ld-state aria-live="polite"></div>'
      +(edit?'<form data-ld-form class="gco-scan-row"><label for="gcLdCode" class="sr-only">بارکۆدی دەرەوەی کارتۆن</label>'
        +'<input class="field" dir="ltr" id="gcLdCode" data-carton-scanner disabled autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="بارکۆدی دەرەوەی کارتۆن">'
        +'<button class="btn primary" type="submit">تۆمار</button></form>'
        +'<div class="gcp-cams">'+cameraButtons('📷 کامێرای بەردەوام')+testSound+'</div>':'')
      +'<div role="status" aria-live="polite" data-ld-status hidden></div>'
      +'<details class="gcld-warn" data-ld-alerts hidden><summary><span>سکانە پێویست بە پشکنینەکان</span> · <bdi></bdi></summary><ul></ul></details>'
      +'<div class="gcld-tabs">'+btn('<span>سکان نەکراو</span> <b></b>','data-ld-tab="missing"')+btn('<span>بارکراو</span> <b></b>','data-ld-tab="checked"')
      +btn('<span>پێویستی بە چارەسەرە</span> <b></b>','data-ld-tab="issues" hidden')+'</div>'
      +'<div data-ld-list class="gcld-list"></div>'
      +'<div class="gcld-tools">'+btn('پێشوو','data-ld-prev hidden')+btn('نوێکردنەوە','data-ld-refresh')
      +btn('دواتر','data-ld-next hidden')+'</div>'
      // The page of the reason takes the place of the scanning.
      +(edit&&manager?'<form class="gcld-why" data-ld-why novalidate hidden><h3 id="gcLdWhyTitle" tabindex="-1"></h3>'
        +'<div role="radiogroup" aria-labelledby="gcLdWhyTitle">'+REASONS.map((r,n)=>choice(n,r)).join('')+choice('own','هۆکارێکی تر')+'</div>'
        +'<textarea data-ld-own class="field" rows="3" maxlength="500" dir="auto" aria-label="هۆکار" hidden></textarea></form>':'')
      // Always on the screen: what is left, and the one button that sends the load.
      +(edit?'<div class="gcp-foot gcld-foot" data-ld-foot hidden><p data-ld-left role="status"></p>'+btn('ناردن بۆ هەولێر','data-ld-ship disabled','primary')
        +(manager?btn('ناردنی بار بۆ هەولێر','data-ld-send hidden','primary')+btn('گەڕانەوە بۆ سکان','data-ld-back hidden'):'')+'</div>':'')+'</div>');
    bindSound(m);
    m.querySelector('.gl-modal').classList.add('gcp-dialog');
    const $=s=>m.querySelector(s), input=$('#gcLdCode'), ship=$('[data-ld-ship]'), why=$('[data-ld-why]'), own=$('[data-ld-own]');
    const focus=()=>{if(!m.inert && input && !input.disabled) input.focus({preventScroll:true});};
    // After a tap: the field is ready for a handheld scanner a moment later. An iPhone opens its keyboard
    // only for a field that gets the cursor within the tap, and the keyboard would cover the button.
    const ready=()=>setTimeout(focus);
    const active=()=>m.isConnected && window.gcStaffIdentity?.id===actor;
    const queue=[];
    let cam, board, tab=edit?'missing':'checked', skip=0, stamp=0, sending=false, posting=false, timer=0, fresh=false, asking=false;
    const words={
      other:'ئەم کارتۆنە هی بارێکی ترە. باری مەکە.',
      inner:'بارکۆدی دەرەوەی ئەم کارتۆنە سکان بکە.',
      unknown:'ئەم بارکۆدە لە لیستی بارکردندا نییە.',
      duplicate:'ئەم کارتۆنە پێشتر بارکراوە.',
      held:'کارتۆن ڕاگیراوە یان زیانی پێگەیشتووە.',
      unloaded:'کارتۆن لە لیستی بارکراوەکان دەرهێنرا.',
      loaded:'کارتۆن بارکرا',
      extra:'ژمارەی بارکۆدەکان زیاترە لە کارتۆن و دانەی تۆمارکراو.',
      unlabelled:'ستیکەر بۆ کارتۆنە بێ بارکۆدەکان چاپ بکە.',
      moved:'ئەم کاڵایە گەیشتووە یان گەیەنراوە.',
      missing:'هەموو بارکۆدە تۆمارکراوەکان سکان کراون.',
      issues:'ژمارەی کارتۆن و بارکۆدەکان یەکسانە.',
      checked:'هێشتا هیچ کارتۆنێک بار نەکراوە.',
      retry:'سکان پشتڕاست نەکرایەوە. لیستەکە نوێ بکەرەوە و کارتۆنەکە بپشکنە.',
      changed:'دۆخی بارەکە گۆڕاوە. لیستەکە نوێ بکەرەوە.',
      reason:'هۆکارەکە بنووسە (لانیکەم 5 پیت).',
      choose:'هۆکارەکە هەڵبژێرە.',
      kept:'ناوت، کات و هۆکارەکە لە تۆماری بارەکەدا دەمێننەوە.',
    };
    const tell=(label,good=false,code='',more='')=>{
      const el=$('[data-ld-status]');
      el.className='gcp-status '+(good?'good':'bad');
      el.hidden=false;
      el.innerHTML='<span>'+esc(label)+'</span>'+(code?' '+ltr(code):'')+(more?' · '+ltr(more):'');
      cam?.setStatus(el.innerHTML,good?'ok':'bad');
    };
    function progress(){
      if(!active())return;
      const b=board, working=posting||sending||queue.length>0, open=edit && b?.status==='receiving' && !posting, accept=open && !asking;
      if(input)input.disabled=!accept;
      m.querySelectorAll('[data-live],[data-camera],[data-ld-form] button').forEach(el=>el.disabled=!accept);
      m.querySelectorAll('[data-ld-undo],[data-ld-tab],[data-ld-prev],[data-ld-next],[data-ld-refresh],[data-ld-item]').forEach(el=>el.disabled=working);
      if(ship)foot(b,open && fresh && !working);
      if(!b){$('[data-ld-state]').innerHTML='<span>لیستی بارکردن</span>';return;}
      const ratio=b.checked+' / '+b.expected;
      const history=b.status!=='receiving';
      $('.gcld-tabs').hidden=history;
      if(history){
        $('[data-ld-state]').innerHTML=b.departure?'<div><strong>تۆماری بارکردن</strong><bdi dir="ltr">'+ratio+'</bdi></div>'
          +'<small><bdi translate="no">'+esc(b.dispatcher||'—')+'</bdi> · '+kit.dispatchTime(b.departure)+'</small>'
          +(b.reason?'<small data-ld-reason><span>سکان نەکراو</span> '+Math.max(0,b.expected-b.checked)+' · <span>هۆکار</span>: <bdi'+(REASONS.includes(b.reason)?'':' translate="no"')+'>'+esc(b.reason)+'</bdi></small>':'')
          :'<strong>تۆماری بارکردن</strong>';
        return;
      }
      $('[data-ld-state]').innerHTML='<div><strong>کارتۆنی بارکراو</strong><bdi dir="ltr">'+ratio+'</bdi></div>'
        +bar(b.checked,b.expected)+(queue.length?'<small>⏳ '+queue.length+'</small>':'');
      cam?.setCount(ratio+(queue.length?' · ⏳ '+queue.length:''),queue[0]?.code||'');
      const sizes={missing:unscanned(b),checked:b.checked,issues:b.problems};
      m.querySelectorAll('[data-ld-tab]').forEach(el=>{
        const key=el.dataset.ldTab;
        el.setAttribute('aria-pressed',String(key===tab));
        el.querySelector('b').textContent=sizes[key];
        if(key==='issues')el.hidden=!b.problems && tab!=='issues';
      });
    }
    const unscanned=b=>Math.max(0,b.registered-b.checked);
    // One line that says what is left, and one button. Staff of the warehouse send when every carton is scanned;
    // a manager can also send before that, and is asked for the reason first. The server checks both again.
    function foot(b,free){
      $('[data-ld-foot]').hidden=b?.status!=='receiving';
      if(b?.status!=='receiving')return;
      const goods=Boolean(b.expected||b.problems), rest=Math.max(0,b.expected-b.checked), wrong=[
        b.problems?b.problems+' ڕیز پێویستی بە چارەسەرە':'', b.held?b.held+' کارتۆن ڕاگیراوە':''].filter(Boolean);
      const left=!goods?['هیچ کاڵایەک لەم بارەدا نییە.']:b.ready?['هەموو کارتۆنەکان بارکران. بارەکە ئامادەی ناردنە.']
        :(unscanned(b)?[unscanned(b)+' کارتۆن ماوە سکان بکرێت']:[]).concat(wrong);
      // Right after the last scan nothing is left but the list is still being checked: the line waits for it.
      if(!left.length && fresh)left.push(rest+' کارتۆن سکان نەکراون');
      ship.disabled=!free || !(b.ready || manager&&goods);
      if(why){
        $('[data-ld-send]').disabled=!free;
        $('#gcLdWhyTitle').textContent=rest?rest+' کارتۆن سکان نەکراون':wrong[0]||'';
      }
      if(asking)answered();
      else if(left.length)$('[data-ld-left]').innerHTML=left.map(x=>'<span>'+x+'</span>').join('')
        +(goods&&!b.ready&&!manager?'<small>بەڕێوەبەر دەتوانێت بارەکە بەبێ سکانی تەواو بنێرێت.</small>':'');
    }
    // The reason of a manager. The line at the foot says what is missing; pressing the button points at it.
    const written=()=>own.value.replace(/\s+/g,' ').trim();
    function answered(pressed=false){
      const pick=why.querySelector(':checked')?.value;
      const missing=pick===undefined?words.choose:pick==='own'&&written().length<5?words.reason:'';
      $('[data-ld-left]').innerHTML='<span'+(missing&&pressed?' class="gcld-miss"':'')+'>'+(missing||words.kept)+'</span>';
      if(!missing)return pick==='own'?written():REASONS[pick];
      if(pressed)(pick==='own'?own:why.querySelector('input')).focus();
      return '';
    }
    function ask(on){
      asking=on;
      why.hidden=!on;
      $('[data-loading]').classList.toggle('asking',on);
      for(const [s,shown] of [['[data-ld-ship]',!on],['[data-ld-send]',on],['[data-ld-back]',on]])$(s).hidden=!shown;
      why.reset();own.hidden=true;
      $('[data-ld-status]').hidden=true;
      progress();
      m.querySelector('.gl-modal').scrollTop=0;
      if(on)$('#gcLdWhyTitle').focus({preventScroll:true});else ready();
    }
    function rows(){
      const b=board, list=$('[data-ld-list]');
      const historical=b.status!=='receiving';
      list.innerHTML=b.rows.map((x,n)=>{
        const code=x.tracking?ltr(x.tracking):'<bdi translate="no">'+esc(x.item_type)+'</bdi>';
        const warn=x.issue==='unknown'?words.unlabelled:x.issue?words[x.issue]:x.blocked?words.held:'';
        return '<article><div><strong>'+code+'</strong><small>'+who(x)
          +(x.member_count>1?' · '+x.member_count+' <span>پارسێل لە ناو کارتۆن</span>':'')+'</small>'
          +(warn?'<small class="gcld-warn"><span>'+esc(warn)+'</span>'+(x.issue?' '+ltr(x.registered+' / '+(x.boxes||x.expected)):'')+'</small>':'')
          +(x.scanned_at?'<small><bdi translate="no">'+esc(x.operator||'—')+'</bdi> · '+kit.dispatchTime(x.scanned_at)+'</small>':'')
          +'</div>'+(!historical && edit && x.mark?btn('داگرتنەوە','data-ld-undo="'+n+'"','small-btn ghost')
            :x.issue?btn('پشکنین','data-ld-item="'+n+'"','small-btn ghost'):'')+'</article>';
      }).join('') || '<p class="muted">'+(historical?'بۆ ئەم بارە تۆماری سکانی پێش ناردن نییە.':!b.registered&&!b.problems?'هیچ کاڵایەک لەم بارەدا نییە.':words[tab])+'</p>';
      $('[data-ld-prev]').hidden=!skip;
      $('[data-ld-next]').hidden=!b.more;
    }
    async function refresh(auto=false){
      if(!active() || sending || posting || queue.length)return;
      clearTimeout(timer);
      const token=++stamp;
      fresh=false;progress();
      try {
        const r=await kit.api('?view=loading&id='+encodeURIComponent(load.id)+'&tab='+tab+'&skip='+skip,{actorId:actor});
        if(!active()||token!==stamp)return;
        const b=r?.board;
        if(!r.ok || !b || b.tab!==tab || b.skip!==skip || !Array.isArray(b.rows) || !Number.isInteger(b.pass)
          || ![b.registered,b.checked,b.expected,b.held,b.problems].every(x=>Number.isSafeInteger(x)&&x>=0))throw new Error();
        const changed=board && (board.pass!==b.pass || board.status!==b.status);
        board=b; fresh=true;
        // Somebody else finished the scans, or sent the load, while the reasons were open.
        if(asking && (b.ready || b.status!=='receiving'))ask(false);
        if(b.status!=='receiving' && tab!=='checked'){tab='checked';skip=0;return refresh(auto);}
        if(changed || (edit && b.status!=='receiving'))tell(words.changed);
        else if(!auto)$('[data-ld-status]').hidden=true;
        if(skip && !board.rows.length){skip=Math.max(0,skip-50);return refresh(auto);}
        if(!auto)$('[data-ld-list]').scrollTop=0;
        rows();progress();
        if(!auto)focus();
      }catch(e){if(active()&&token===stamp){tell(e?.message?err(e):words.retry);progress();}}
    }
    // Post the first scan immediately. Only combine scans that actually waited on the network.
    // A separate "undo" request always targets one saved mark. Do not replay ambiguous writes.
    const warnings=new Map();
    const warningList=()=>{
      const control=$('[data-ld-alerts]');
      control.hidden=!warnings.size;
      control.querySelector('bdi').textContent=String(warnings.size);
      control.querySelector('ul').innerHTML=[...warnings].map(([code,label])=>'<li>'+ltr(code)+' · <span>'+esc(label)+'</span></li>').join('');
    };
    function remember(code,label){
      warnings.set(code,label);
      if(warnings.size>100)warnings.delete(warnings.keys().next().value);
    }
    async function drain(){
      if(sending)return;
      sending=true;
      while(queue.length && active()){
        const {code,mark,pass}=queue[0];
        const group=[queue[0]];
        if(!mark)for(let i=1;i<Math.min(queue.length,16);i++){
          if(queue[i].mark||queue[i].pass!==pass)break;
          group.push(queue[i]);
        }
        progress();
        const ok=new Set();
        try{
          if(navigator.onLine===false)throw new Error('offline');
          const batch=group.length>1;
          const response=batch?
            await kit.post('check_loading_batch',{load_id:load.id,codes:group.map(t=>t.code),pass},actor):
            await kit.post(mark?'undo_loading':'check_loading',{load_id:load.id,tracking:code,pass,mark},actor);
          if(!active())break;
          const results=batch?response?.results:[{code,scan:response?.scan}];
          if(!response?.ok || !Array.isArray(results) || results.length!==group.length)throw new Error();
          for(const [i,task] of group.entries()){
            const s=results[i]?.scan;
            if(results[i]?.code!==task.code||!['loaded','unloaded','duplicate','other','unknown','inner','held'].includes(s?.result))throw new Error();
            if(['loaded','unloaded','duplicate'].includes(s.result)){
              if(s.code!==task.code || s.pass!==pass || !Number.isSafeInteger(s.checked) || s.checked<0 || !s.mark ||
                (mark?s.result!=='unloaded':s.result==='unloaded'))throw new Error();
            }
          }
          let failed;
          for(const [i,task] of group.entries()){
            const s=results[i].scan;
            if(['loaded','unloaded','duplicate'].includes(s.result))board.checked=s.checked;
            if(s.result===(mark?'unloaded':'loaded')){
              ok.add(task);warnings.delete(task.code);
            }else{
              failed??=results[i];
              if(s.result!=='duplicate'){
                remember(task.code,words[s.result]);
                cam?.forget?.(task.code);
              }
            }
          }
          const last=failed||results.at(-1), s=last.scan;
          tell(words[s.result],!failed,s.outer||last.code,s.gc);
          beep(!failed,s.result==='duplicate'?'duplicate':'conflict');
        }catch(e){
          if(active()){
            const label=e?.body?.code==='loading_changed'?words.changed:words.retry;
            for(const task of group){remember(task.code,label);cam?.forget?.(task.code);}
            tell(label,false,code);beep(false);
          }
        }finally{
          queue.splice(0,group.length);
          for(const task of group)task.resolve(ok.has(task));
          if(active())warningList();
        }
      }
      sending=false;
      progress();
      if(active()){
        timer=setTimeout(()=>refresh(true),board?.checked>=board?.registered?0:380);
        if(!queue.length)focus();
      }
    }
    function enqueue(raw,mark){
      const code=cleanCode(raw).replace(/[\u0660-\u0669\u06f0-\u06f9]/g,c=>String(c.charCodeAt(0)&15));
      if(!active() || !edit || !board || board.status!=='receiving' || posting || !code)return false;
      input.value='';
      if(queue.some(t=>t.code===code))return false;
      if(navigator.onLine===false || queue.length>=100){remember(code,words.retry);warningList();tell(words.retry,false,code);beep(false);return false;}
      clearTimeout(timer);stamp++;fresh=false;board.ready=false;
      return new Promise(resolve=>{ queue.push({code,mark,pass:board.pass,resolve});drain();progress(); });
    }
    input?.form.addEventListener('submit',e=>{e.preventDefault();enqueue(input.value);});
    if(input)scannerInput(input,code=>enqueue(code));
    $('[data-live]')?.addEventListener('click',async()=>{
      if(cam || m.inert || input.disabled)return;
      try{
        m.inert=true;
        const ctl=await reader().live({
          title:uiText('پشکنینی بارکردن')+' · '+load.load_code,hint:uiText('تەنها بارکۆدی دەرەوەی کارتۆن سکان بکە.'),
          // A pending label is amber, never a successful scan. Keep reading while the server checks it.
          onCode:code=>enqueue(code)!==false,
          onClose:()=>{cam=null;m.inert=false;ready();refresh(true);},
        });
        if(!active()){ctl.stop();return;}
        cam=ctl.el.isConnected?ctl:null;
        if(!cam)m.inert=false;
        progress();
      }catch(e){m.inert=false;cam=null;if(active())bad(e);}
    });
    $('[data-camera]')?.addEventListener('click',async()=>{
      try{const code=await cameraCode();if(code)enqueue(code);}catch(e){if(active()){beep(false);bad(e);}}
    });
    m.addEventListener('click',async e=>{
      const b=e.target.closest('button');
      if(!b || b.disabled || !active() || posting || sending)return;
      const d=b.dataset;
      if('ldTab' in d){tab=d.ldTab;skip=0;return refresh();}
      if('ldPrev' in d || 'ldNext' in d){skip=Math.max(0,skip+('ldNext' in d?50:-50));return refresh();}
      if('ldRefresh' in d)return refresh();
      if('ldItem' in d && board?.rows[d.ldItem])return kit.openItem(board.rows[d.ldItem].item_id).catch(bad);
      if('ldUndo' in d){
        const row=board.rows[d.ldUndo];
        if(row?.mark && confirm(uiText('ئەم کارتۆنە لە بارەکە دابەزێنرایەوە؟')+'\n'+row.tracking)){
          await enqueue(row.tracking,row.mark);refresh(true);
        }
      }
      if('ldBack' in d)return ask(false);
      if('ldSend' in d && fresh && !queue.length && !board.ready){
        const reason=answered(true);
        if(reason)await send({reason});
        return;
      }
      if('ldShip' in d && edit && fresh && !queue.length){
        if(!board.ready)return why && ask(true);
        if(confirm(uiText('هەموو کارتۆنەکان بارکران. بارەکە بنێردرێت بۆ هەولێر؟')+'\n'+load.load_code+' · '+board.checked+'/'+board.expected))await send();
      }
    });
    async function send(extra={}){
      posting=true;progress();
      try{
        const r=await kit.post('set_load_status',{id:load.id,status:'shipped',pass:board.pass,...extra},actor);
        if(!r?.ok || r.load?.status!=='shipped'||r.load?.id!==load.id)throw new Error();
        if(!active())return;
        kit.closeModal();kit.toast(kit.departedNote(r));
        await refreshLoad(load.id).catch(bad);
      }catch(e){
        if(active()){beep(false);tell(e?.body?.code==='reason_required'?words.reason:e?.body||!e?.message?words.changed:err(e));posting=false;await refresh(true);}
      }
    }
    why?.addEventListener('input',e=>{
      if(e.target.type==='radio')own.hidden=e.target.value!=='own';
      $('[data-ld-status]').hidden=true;
      answered();
      // Within the tap, or a phone shows no keyboard. And once more: some browsers give the cursor back to the circle after it.
      if(e.target.value==='own'){own.focus();setTimeout(()=>own.focus());}
    });
    // Only the button sends. A barcode scanner ends every code with Enter, which would submit the form.
    why?.addEventListener('submit',e=>e.preventDefault());
    const cleanup=new MutationObserver(()=>{
      if(m.isConnected)return;
      cleanup.disconnect();clearTimeout(timer);cam?.stop();
      if(queue.length && window.gcStaffIdentity?.id===actor)kit.toast(words.retry,'bad');
      queue.forEach(task=>task.resolve(false)); queue.length=0;
    });
    cleanup.observe(document.body,{childList:true});
    await refresh();
  }

  // A read-only checklist. Looking up a waybill (including one inside a
  // sealed carton) never calls the receiving endpoint. Scanning is explicit.
  async function receiptList(load, itemId = null) {
    const kit=K(), owner=window.gcStaffIdentity?.id;
    if (!owner || !load?.id) return;
    const button=(label,attr,style='ghost')=>'<button type="button" class="btn '+style+'" '+attr+'>'+label+'</button>';
    const m=kit.modal('لیستی وەرگرتنی هەولێر · '+ltr(load.load_code),'<section class="gcrx" data-receipt-list>'
      +'<div data-rx-summary></div>'
      +'<form class="gcrx-search" data-rx-search><label class="sr-only" for="gcrxFind">بارکۆد یان کۆدی GC</label>'
      +'<input class="field" id="gcrxFind" type="search" dir="ltr" placeholder="بارکۆد یان کۆدی GC" autocomplete="off" maxlength="100" autocapitalize="characters" enterkeyhint="search">'
      +'<button class="btn" type="submit">گەڕان</button></form>'
      +'<div class="gcrx-tabs" data-rx-tabs></div>'
      +'<p class="muted" role="status" data-rx-status></p>'
      +'<div data-rx-rows></div><div class="gcrx-foot" data-rx-pager></div></section>',{wide:true});
    const q=s=>m.querySelector(s), area=q('[data-receipt-list]'), summary=q('[data-rx-summary]'),
      field=q('#gcrxFind'), tabs=q('[data-rx-tabs]'), msg=q('[data-rx-status]'), list=q('[data-rx-rows]'), nav=q('[data-rx-pager]');
    let tab='missing', term='', skip=0, ticket=0, data=null;
    const selected=()=>m.isConnected && window.gcStaffIdentity?.id===owner;
    const integer=n=>U(num(n,0));
    const name=r=>who(r)+' · <bdi translate="no">'+esc(r.item_type||'—')+'</bdi>';
    const tag=(key,v)=>'<span><span>'+key+'</span> <b>'+integer(v)+'</b></span>';
    const time=s=>ltr(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Baghdad',day:'2-digit',month:'2-digit',
      year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(s)));
    const issueText={unknown:'ژمارەی کارتۆن دیاری نەکراوە.',extra:'بارکۆد لە ژمارەی کارتۆن و دانەی تۆمارکراو زیاترە.',
      unlabelled:'کارتۆن بەبێ بارکۆد ماوەتەوە.',handed_over:'گەیەنراوە، بەڵام سکان تەواو نییە.'};
    function row(r,index) {
      const kind=r.kind==='packed'?'ستیکەری دەرەوە':r.kind==='sticker'?'ستیکەری ناوخۆیی':'ژمارەی گەیاندن';
      const what=r.tracking?'<div class="gcrx-code"><strong>'+ltr(r.tracking)+'</strong><span>'+kind+'</span>'
        +(r.kind==='packed'?tag('پارسێلی ناو کارتۆن',r.members):'')+'</div>':'';
      const status=r.stamp?'<div class="gcrx-done"><span>وەرگیرا لە هەولێر</span> · '+time(r.stamp)
        +' · <bdi translate="no">'+esc(r.operator||'—')+'</bdi></div>':r.tracking?'<span class="gcrx-pending">هێشتا سکان نەکراوە</span>':'';
      const extra=r.issue && (tab==='issues'||tab==='find')?'<div class="gcrx-note"><span>'+issueText[r.issue]+'</span><div>'
        +tag('کارتۆنی تۆمارکراو',r.boxes)+tag('دانە',r.pieces)+tag('بارکۆد',r.registered)
        +(r.unlabelled?tag('بێ بارکۆد',r.unlabelled):'')+'</div></div>':'';
      return '<article class="gcrx-row" data-rx-row="'+index+'"><div>'+what+'<div class="gcrx-name">'+name(r)+'</div>'
        +(r.loaded_at?'<div class="muted"><span>سکانی بارکردن</span> · '+time(r.loaded_at)+'</div>':'')
        +status+extra+'</div><div class="gcrx-links">'
        +(!itemId && r.tracking?button('بینینی ئەم ڕیزە','data-rx-open="'+index+'"'):'')
        +(!itemId && !r.stamp && r.scannable && r.registered>r.scanned?button('سکانی تەنها ئەم ڕیزە','data-rx-start="'+index+'"','primary'):'')
        +(tab==='issues'?button('پشکنینی کاڵا','data-rx-item="'+index+'"'):'')+'</div></article>';
    }
    function draw(b) {
      const left=b.registered-b.scanned, f=b.focus;
      summary.innerHTML=(f?'<div class="gcrx-selected"><b>'+name(f)+'</b>'+button('هەموو بارەکە','data-rx-all')+'</div>':'')
        +'<div class="gcrx-head"><b><span>سکانی وەرگرتن</span> '+ltr(b.scanned+' / '+b.expected)+'</b>'
        +button('نوێکردنەوە','data-rx-refresh')+'</div>'
        +(b.expected?'<progress max="'+b.expected+'" value="'+b.scanned+'" aria-label="سکانی وەرگرتن"></progress>':'')
        +'<div class="gcrx-types">'+tag('ژمارەی گەیاندن',b.units.carriers)+tag('ستیکەری ناوخۆیی',b.units.stickers)
        +tag('کارتۆنی داخراو',b.units.cartons)+(b.units.inside?tag('پارسێلی ناو کارتۆن',b.units.inside):'')+'</div>'
        +(b.units.inside?'<p class="muted">بە ژمارەی ناوەوە بگەڕێ، تەنها ستیکەری دەرەوە سکان بکە.</p>':'')
        +(b.unlabelled||b.unknown?'<div class="gcrx-note">'+tag('بێ بارکۆد',b.unlabelled)+tag('ڕیزی بێ ژمارە',b.unknown)+'</div>':'')
        +(f?.scannable&&left?button('سکانی تەنها ئەم ڕیزە','data-rx-start="focus"','primary'):'');
      const labels={missing:'سکانی ماوە',received:'وەرگیراو',issues:'پێویستی بە پشکنینە'};
      tabs.innerHTML=Object.entries({missing:left,received:b.scanned,issues:b.issues}).map(([key,n])=>
        button('<span>'+labels[key]+'</span> '+integer(n),'data-rx-tab="'+key+'" aria-pressed="'+(key===tab)+'"')).join('');
      msg.innerHTML=tab==='find'?'<span>ئەنجامی گەڕان</span> · '+ltr(term)+' · '+integer(b.total)
        :tab==='issues'?'<span>ژمارەی کارتۆن و بارکۆد بە بەڵگەی بارەکە بپشکنە.</span>':'';
      list.innerHTML=b.rows.length?b.rows.map(row).join(''):'<p class="gcrx-empty">'
        +(tab==='find'?'هیچ بارکۆد یان کۆدێکی هاوتا نەدۆزرایەوە.':tab==='issues'?'هیچ جیاوازییەک نییە.':
          tab==='received'?'هێشتا هیچ سکانێک تۆمار نەکراوە.':b.unlabelled||b.unknown?'بارکۆدی ماوە نییە. ڕیزە ناتەواوەکان بپشکنە.':
          b.registered?'هەموو بارکۆدەکان سکان کران.':'هیچ بارکۆدێک تۆمار نەکراوە.')+'</p>';
      nav.innerHTML=(skip?button('پێشوو','data-rx-page="-1"'):'')
        +(b.total>25?ltr((skip+1)+'–'+(skip+b.rows.length)+' / '+b.total):'')
        +(skip+b.rows.length<b.total?button('دواتر','data-rx-page="1"'):'');
    }
    async function refresh(next=tab, query=term, offset=skip) {
      if(!selected())return;
      const seq=++ticket;
      tab=next;term=query;skip=offset;data=null;
      area.setAttribute('aria-busy','true');
      msg.textContent=uiText('لیستی وەرگرتن بار دەکرێت…');
      list.replaceChildren();nav.replaceChildren();
      try {
        const {board:b}=await kit.post('receipt_manifest',{load_id:load.id,item_id:itemId,tab,find:term,skip},owner);
        if(seq!==ticket||!selected())return;
        if(!b||!Array.isArray(b.rows)||b.tab!==tab||b.load_id!==load.id||b.item_id!==itemId||b.skip!==skip
          ||(itemId && b.focus?.item_id!==itemId))throw Error('Incomplete receipt list');
        if(skip && !b.rows.length)return refresh(tab,term,0);
        draw(b); data=b;
      } catch(e) {
        if(seq!==ticket||!selected())return;
        summary.replaceChildren();tabs.replaceChildren();
        msg.innerHTML='<span>'+(e?.body?.code==='receipt_changed'?uiText('زانیاریی بار گۆڕاوە، لیستەکە دووبارە بکەرەوە.'):
          uiText('لیستی وەرگرتن بار نەبوو.'))+'</span> '+button('نوێکردنەوە','data-rx-refresh');
      } finally {
        if(seq===ticket&&selected())area.removeAttribute('aria-busy');
      }
    }
    area.addEventListener('click',e=>{
      const b=e.target.closest('button[type=button]');
      if(!b||!selected())return;
      const d=b.dataset;
      if('rxRefresh' in d)return refresh();
      if('rxTab' in d){field.value='';return refresh(d.rxTab,'',0);}
      if(!data)return;
      if('rxPage' in d){m.querySelector('.gl-modal').scrollTop=0;return refresh(tab,term,skip+25*Number(d.rxPage));}
      if('rxAll' in d)return receiptList(load).catch(bad);
      const r=d.rxStart==='focus'?data.focus:data.rows[Number(d.rxOpen??d.rxStart??d.rxItem)];
      if(!r)return;
      if('rxOpen' in d)return receiptList(load,r.item_id).catch(bad);
      if('rxItem' in d)return kit.openItem(r.item_id).catch(bad);
      if('rxStart' in d&&r.scannable&&!r.stamp)erbilScan(load,r).catch(bad);
    });
    q('[data-rx-search]').onsubmit=e=>{
      e.preventDefault();
      const code=field.value.trim();
      refresh(code?'find':'missing',code,0);
    };
    area.tabIndex=-1;
    area.focus({preventScroll:true});
    await refresh();
  }

  // ---------- weighing in Erbil ----------
  // One row per line of the load. One save records the arrival and the weight (CBM for sea loads); the server
  // prices the line and tells the customer. Rows are never drawn again, so a typed weight cannot get lost.
  const typedNumber = (v, places = 2) => {
    const t = String(v ?? '').normalize('NFKC').replace(/[\u0660-\u0669\u06F0-\u06F9]/g, c => String(c.charCodeAt(0) & 0xF))
      .replace(/[,\u060C\u066B]/g, '.').replace(/\s/g, '');
    const n = /^\d{0,5}(\.\d{0,3})?$/.test(t) ? Number(Number(t).toFixed(places)) : NaN;
    return !t ? null : n > 0 ? n : NaN;
  };
  const byVolume = i => i.billing_unit === 'cbm';
  const weighLeft = i => !i.erbil_arrived_at || (byVolume(i) ? i.cbm : i.weight_kg) == null;
  async function weigh(load, itemId = null, back = null) {
    const kit = K(), owner = window.gcStaffIdentity?.id;
    if (!owner || !load?.id) return;
    const btn = (label, attr, style = '') => '<button type="button" class="btn ' + style + '" ' + attr + '>' + label + '</button>';
    const m = kit.modal('<span>کێشانی کاڵا</span> · <span>بار</span> ' + ltr(load.load_code),
      '<section class="gcwg" data-weigh-list aria-busy="true"><p class="muted" role="status">زانیاریی بارەکان بار دەکرێت…</p></section>', { wide: true });
    const area = m.querySelector('[data-weigh-list]');
    const active = () => window.gcStaffIdentity?.id === owner;
    const shown = () => m.isConnected && active();
    let sending = 0, changed = false, tab = 'left', find = '';
    const finish = () => { if (!m.isConnected && !sending && changed && active()) kit.refreshLoad(load.id).catch(() => {}); };
    const personChanged = () => { if (m.isConnected && !active()) kit.closeModal(); };
    window.addEventListener('gc:staff-verified', personChanged);
    const observer = new MutationObserver(() => {
      if (m.isConnected) return;
      observer.disconnect(); window.removeEventListener('gc:staff-verified', personChanged); finish();
    });
    observer.observe(document.body, { childList: true });

    let data;
    try {
      data = await kit.api('?view=load&id=' + encodeURIComponent(load.id), { actorId: owner });
      if (!data?.load?.id || !Array.isArray(data.items)) throw new Error('وردەکاریی بارەکە بە تەواوی نەگەیشت.');
    } catch (e) {
      if (!shown()) return;
      area.removeAttribute('aria-busy');
      area.innerHTML = '<p class="gcwg-note bad" role="alert">' + esc(err(e)) + '</p>' + btn('نوێکردنەوە', 'data-wg-again');
      area.querySelector('button').onclick = () => weigh(load, itemId, back).catch(bad);
      return;
    }
    if (!shown()) return;
    const can = data.can || {}, L = data.load, money = Boolean(can.money), fx = Number(L.fx_iqd_per_usd || 1680);
    const rows = data.items.map(item => ({ item, open: weighLeft(item), here: weighLeft(item), sure: '', busy: false }));
    const unit = i => byVolume(i) ? 'CBM' : 'kg';
    const box = (kind, label, after, value = '', need = false) => '<label class="gcwg-field"><span class="sr-only">' + label + '</span>'
      + '<input class="field gl-big" data-wg-' + kind + ' inputmode="decimal" autocomplete="off" dir="ltr" maxlength="12" enterkeyhint="next" value="' + esc(value) + '"' + (need ? ' required' : '') + '>'
      + U(after) + '</label>';
    const amount = i => usd(i.amount_usd) + ' · ' + iqd(Number(i.amount_usd || 0) * fx);

    area.removeAttribute('aria-busy');
    area.innerHTML = (back ? btn('سکانی کارتۆن', 'data-wg-back', 'ghost') : '') + '<div class="gcrx-tabs gcwg-tabs"><button type="button" class="btn" data-wg-tab="left"><span>نەکێشراو</span> <b></b></button>'
      + '<button type="button" class="btn" data-wg-tab="done"><span>کێشراو</span> <b></b></button></div>'
      + (rows.length > 8 ? '<label class="sr-only" for="gcwgFind">کۆدی GC یان ناو</label><input class="field" id="gcwgFind" type="search" placeholder="کۆدی GC یان ناو" autocomplete="off">' : '')
      + rows.map(({ item: i }, n) => {
        const some = Number(i.cartons_in_erbil) > 0 && Number(i.cartons_in_erbil) < Number(i.cartons_expected);
        return '<form class="gcwg-row" data-wg-row="' + esc(i.id) + '" novalidate><div class="gcwg-who"><b>' + who(i) + '</b><div class="muted"><bdi translate="no">' + esc(i.item_type) + '</bdi> · '
          + (Number(i.boxes) || !Number(i.pieces) ? U(num(i.boxes, 0)) + ' <span>کارتۆن</span>' : U(num(i.pieces, 0)) + ' <span>دانە</span>')
          + (some ? ' · <span class="gcwg-warn"><span>گەیشتوو</span> ' + U(num(i.cartons_in_erbil, 0) + ' / ' + num(i.cartons_expected, 0)) + '</span>' : '')
          + (Number(i.dubai_weight_kg) > 0 ? ' · <span>' + esc(kit.oName(kit.routeOf(L).origin)) + '</span> ' + kit.kg(i.dubai_weight_kg) : '') + '</div></div>'
          + '<div class="gcwg-in">' + (byVolume(i) ? box('cbm', 'قەبارە (CBM)', 'CBM', i.cbm ?? '', true) : '') + box('kg', 'کێش (kg)', 'kg', i.weight_kg ?? '', !byVolume(i))
          + (can.rates && i.rate_usd_per_kg == null ? box('rate', 'نرخ', '$/' + unit(i)) : '')
          + '<label class="btn gcwg-photo"><input type="file" id="gcwgPhoto' + n + '" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" capture="environment" multiple><span>وێنە</span></label>'
          + '<button type="submit" class="btn primary">پاشەکەوتکردن</button></div>'
          + '<div class="gl-thumbs gcwg-thumbs" data-thumbs></div><small data-photo-note hidden></small>'
          + '<div data-weight-gap role="status"></div>'
          + (money ? '<div class="gcwg-sum" data-wg-sum></div>' : '')
          + '<div data-wg-result></div><div class="gcwg-note" data-wg-note role="status"></div></form>';
      }).join('') + '<p class="gcrx-empty" data-wg-empty hidden></p>';
    const forms = [...area.querySelectorAll('[data-wg-row]')];
    const end = document.createElement('div');
    end.className = 'gcp-foot gcld-foot'; end.dataset.wgEnd = '';
    end.innerHTML = '<p role="status">هەموو کاڵاکان کێشراون.</p>' + btn('داخستن', 'data-close');
    rows.forEach((row, n) => { row.el = forms[n]; row.$ = s => forms[n].querySelector(s); row.photos = kit.bindPhotos(forms[n], 'gcwgPhoto' + n); });

    const kgIn = row => row.$('[data-wg-kg]'), cbmIn = row => row.$('[data-wg-cbm]'), rateIn = row => row.$('[data-wg-rate]');
    const first = row => cbmIn(row) || kgIn(row);
    const measured = row => typedNumber(first(row).value, byVolume(row.item) ? 3 : 2);
    const typedRate = row => rateIn(row) ? typedNumber(rateIn(row).value) : null;
    function note(row, text = '', tone = '') {
      const el = row.$('[data-wg-note]');
      el.className = 'gcwg-note ' + tone; el.textContent = uiText(text);
    }
    function sum(row) {
      const el = row.$('[data-wg-sum]'), i = row.item, qty = measured(row), rate = typedRate(row) || i.rate_usd_per_kg;
      row.$('[data-weight-gap]').innerHTML = kit.weightGap?.(i,row.open ? typedNumber(kgIn(row).value) : i.weight_kg) || '';
      if (!el) return;
      el.innerHTML = !row.open ? '' : rate == null
        ? (!rateIn(row) ? '' : row.reply ? '<span class="gcwg-warn">نرخی ئەم جۆرە دیاری نەکراوە.</span>' : '<span class="muted">ئەگەر نرخ نەنووسیت، لە لیستی نرخەکان وەردەگیرێت.</span>')
        : !(qty > 0) ? '' : U(num(qty, 3) + ' ' + unit(i) + ' × ' + num(rate) + '$ = ' + usd(K().bill(qty, Number(rate))));
    }
    // What the customer owes and whether they know. Contact details come only with a save.
    function result(row) {
      const i = row.item, r = row.reply, c = r?.customer, unpriced = money && i.rate_usd_per_kg == null;
      row.$('.gcwg-in').hidden = !row.open;
      row.$('[data-wg-result]').innerHTML = row.open ? '' : '<div class="gcwg-done"' + (r ? ' data-wg-saved' : '') + '><span><b>'
        + (byVolume(i) ? U(num(i.cbm, 3) + ' CBM') + (i.weight_kg != null ? ' · ' : '') : '') + (i.weight_kg != null ? kit.kg(i.weight_kg) : '') + '</b>'
        + (money && !unpriced ? ' · ' + U(amount(i)) : '') + '</span>'
        + (unpriced ? '<span class="gcwg-warn">نرخی ئەم جۆرە دیاری نەکراوە.</span>' : '')
        + (r?.notification?.queued ? '<span class="gco-ok">کڕیار ئاگادار کرایەوە</span>'
          : r && !c?.whatsapp_phone ? '<span class="gcwg-warn">ژمارەی مۆبایلی کڕیار تۆمار نەکراوە.</span>' : '')
        + '<div class="gcwg-acts">' + (unpriced && rateIn(row) ? btn('دانانی نرخ', 'data-wg-price', 'primary') : '')
        + (c?.whatsapp_phone ? btn('ناردن بە واتسەپ', 'data-wg-wa', r.notification?.queued ? '' : 'primary') : '')
        + btn('گۆڕین', 'data-wg-edit', 'ghost') + '</div></div>';
      sum(row);
    }
    function filter() {
      const left = rows.filter(r => weighLeft(r.item)).length, key = gcKey(find), text = find.toLowerCase();
      for (const b of area.querySelectorAll('[data-wg-tab]')) {
        b.setAttribute('aria-pressed', String(b.dataset.wgTab === tab));
        b.querySelector('b').innerHTML = U(b.dataset.wgTab === 'left' ? left : rows.length - left);
      }
      let any = false;
      for (const r of rows) {
        // A line saved a moment ago stays where it is until staff change the list.
        const mine = tab === 'left' ? r.here : !weighLeft(r.item);
        const hit = !text || (key && gcKey(r.item.gc_code).includes(key)) || String(r.item.customer_label || '').toLowerCase().includes(text);
        r.el.hidden = !(mine && hit);
        any ||= !r.el.hidden;
      }
      const empty = area.querySelector('[data-wg-empty]');
      empty.hidden = finished() || any;
      empty.textContent = uiText(find ? 'هیچ ڕیزێک نەدۆزرایەوە.' : tab === 'left' && rows.length ? 'هەموو کاڵاکان کێشراون.' : 'هیچ ڕیزێک نییە.');
    }
    // The last line is saved: say so at the foot of the window and offer the way out.
    // While a line still offers a price or a message, that button is the coloured one.
    function finished() {
      const done = changed && !rows.some(r => r.open || weighLeft(r.item));
      if (!done) { end.remove(); return false; }
      if (!end.isConnected) area.append(end);
      end.querySelector('button').classList.toggle('primary', !area.querySelector('.gcwg-acts .btn.primary'));
      return true;
    }
    function select(next) {
      tab = next;
      rows.forEach(r => { r.here = weighLeft(r.item); });
      filter();
    }
    const focusRow = (row, f = first(row)) => { f.focus({ preventScroll: true }); f.select(); row.el.scrollIntoView({ block: 'center' }); };
    function focusNext(row) {
      const at = rows.indexOf(row);
      const next = rows.slice(at + 1).concat(rows.slice(0, at)).find(r => r.open && !r.busy && !r.el.hidden && weighLeft(r.item));
      if (next) focusRow(next);
    }

    async function save(row) {
      if (row.busy || !shown()) return;
      const i = row.item, need = measured(row), other = cbmIn(row) ? typedNumber(kgIn(row).value) : null, rate = typedRate(row);
      note(row);
      if (!(need > 0) || Number.isNaN(other) || Number.isNaN(rate)) {
        row.sure = '';
        note(row, need === null ? (byVolume(i) ? 'قەبارە بنووسە.' : 'کێش بنووسە.') : 'ژمارەیەکی دروست بنووسە.', 'bad');
        (!(need > 0) ? first(row) : Number.isNaN(other) ? kgIn(row) : rateIn(row)).focus();
        return;
      }
      // The customer hears the amount at once, so an unusual number needs a second press.
      const origin = byVolume(i) ? 0 : Number(i.dubai_weight_kg || 0), typed = [need, other, rate].join('/');
      const odd = need / Math.max(1, Number(i.boxes) || 1) > (byVolume(i) ? 5 : 100) || (origin > 0 && (need > origin * 2 || need < origin / 2))
        || rate > (byVolume(i) ? 1000 : 50);
      if (odd && row.sure !== typed) {
        row.sure = typed;
        note(row, 'ئەم ژمارەیە ئاسایی دیار نییە. ئەگەر ڕاستە، دووبارە پاشەکەوتی بکە.', 'warn');
        return;
      }
      const form = new FormData(), weight = byVolume(i) ? other : need;
      form.append('action', 'erbil_arrive'); form.append('item_id', i.id);
      if (weight !== null) form.append('weight_kg', String(weight));
      if (byVolume(i)) form.append('cbm', String(need));
      if (rate !== null) form.append('rate_usd_per_kg', String(rate));
      const controls = [...row.el.querySelectorAll('.gcwg-in input,.gcwg-in button')];
      row.busy = true; sending++;
      controls.forEach(x => { x.disabled = true; });
      note(row, 'دەنێردرێت…');
      focusNext(row);
      try {
        await row.photos.ready();
        const files = [...row.photos.files];
        files.forEach(f => form.append('photos', f, f.name));
        const reply = await kit.api('', { method: 'POST', form, timeout: 120000, actorId: owner });
        if (reply?.item?.id !== i.id || weighLeft({ ...i, ...reply.item })) throw new Error('وەرگرتن پشتڕاست نەکرایەوە. دووبارە هەوڵ بدەرەوە.');
        row.item = { ...i, ...reply.item }; row.reply = reply; row.sent = files;
        row.photos.reset(); row.open = false; row.sure = ''; changed = true;
        if (row.item.rate_usd_per_kg != null) rateIn(row)?.closest('label').remove();
        if (m.isConnected) { note(row); result(row); filter(); }
      } catch (e) {
        // Staff are already typing the next weight, so the message also names the line.
        note(row, err(e), 'bad');
        if (active()) kit.toast((i.gc_code || i.customer_label) + ' · ' + err(e), 'bad');
      } finally {
        row.busy = false; sending--;
        controls.forEach(x => { x.disabled = false; });
        finish();
      }
    }

    rows.forEach(row => {
      row.el.addEventListener('submit', e => { e.preventDefault(); save(row); });
      row.el.addEventListener('input', e => { if (e.target.type !== 'file') { row.sure = ''; note(row); sum(row); } });
      row.el.addEventListener('click', async e => {
        const d = e.target.closest('button[type=button]')?.dataset;
        if (!d || !shown()) return;
        if ('wgEdit' in d) { row.open = true; result(row); finished(); focusRow(row); }
        if ('wgPrice' in d) { row.open = true; result(row); finished(); focusRow(row, rateIn(row)); }
        if ('wgWa' in d) {
          const text = row.reply.whatsapp_text || '';
          if (row.sent.length && await kit.shareFiles(row.sent, text)) return;
          window.open(kit.waLink(row.reply.customer.whatsapp_phone, text), '_blank', 'noopener');
        }
      });
      result(row);
    });
    area.querySelector('[data-wg-back]')?.addEventListener('click', () => back());
    area.querySelectorAll('[data-wg-tab]').forEach(b => b.addEventListener('click', () => select(b.dataset.wgTab)));
    area.querySelector('#gcwgFind')?.addEventListener('input', e => { find = e.target.value.trim(); filter(); });
    const wanted = rows.find(r => r.item.id === itemId);
    if (wanted && !weighLeft(wanted.item)) { tab = 'done'; wanted.open = true; result(wanted); }
    filter();
    const start = wanted || rows.find(r => r.open);
    if (start) focusRow(start);
  }

  function erbilActions() {
    return '<div class="gct-start" translate="no">'
      + '<button class="btn primary" type="button" data-op="startErbil" data-start-erbil>'
      + scanText('وەرگرتن بە تراک نەمبەر','استلام برقم التتبع','Receive by tracking number') + '</button>'
      + '<button class="btn" type="button" data-op="erbilOwner">'
      + scanText('تەنها پشکنین','استعلام فقط','Check only') + '</button></div>';
  }
  const startErbil = () => erbilScan(null, null, true);
  const trackCode = /^[A-Z0-9][A-Z0-9._/-]{3,59}$/;
  // Use the same waybill parser for a handheld reader and the live camera.
  // Never derive ownership from a customer code printed beside the barcode.
  function erbilWaybill(raw, unclear) {
    const label = reader()?.payload?.(raw);
    if (label?.multiple) return unclear('multiple');
    const code = cleanCode(latinDigits(label?.code ?? raw));
    if ((label && !label.code) || (!label && /\s/.test(String(raw).trim()))
        || !trackCode.test(code) || reader()?.internalCode?.(code)
        || /^(?:GCN?[-_]|GC[0-9]+$|GCBIN)/.test(code)) return unclear();
    return code;
  }
  const erbilUnclear = reason => reason === 'multiple'
    ? scanText('دوو تراک یان زیاتر دەبینرێت. تەنها یەک پارسێل پیشان بدە.','ظهر أكثر من رقم تتبع. أظهر طرداً واحداً فقط.','Several numbers detected. Show just one parcel.')
    : scanText('تەنها تراک نەمبەری سەر پارسێلەکە سکان بکە.','امسح رقم التتبع على الطرد فقط.','Scan only the parcel tracking number.');
  const trackingOwner = r => '<div class="gco-who"><b>' + who(r) + '</b><span class="pill"><bdi translate="no">' + esc(r.item_type)
    + '</bdi></span></div><div>' + esc(K().oName(r.origin)) + ' · ' + scanText('بار','شحنة','Load') + ' ' + ltr(r.load_code) + '</div>';
  const trackingDone = r => !r.missing && !r.unknown && !r.unlabelled && r.status !== 'receiving';
  function trackingCamera(r) {
    const remaining = r.rows.slice(0, 2).map(x => ltr(x.code)).join(' · ');
    return '<div translate="no">' + trackingOwner(r) + ltr(r.tracking) + ' · '
      + (r.received_at ? scanText('گەیشتووە','مستلم','Received') : scanText('سکان نەکراوە','غير ممسوح','Not scanned'))
      + '<div>' + ltr(r.scanned + ' / ' + r.total) + ' · '
      + (trackingDone(r) ? scanText('هەموو تراکەکان گەیشتن','استُلمت كل الأرقام','All labels received')
        : r.missing ? scanText('ماوە','متبقي','Remaining') + ' ' + U(r.missing)
        : scanText('پشکنین پێویستە','يلزم التحقق','Review needed'))
      + '</div>' + (r.outer_code && !r.received_at ? scanText('ستیکەری دەرەوە','الملصق الخارجي','Outer label') + ' ' + ltr(r.outer_code)
        : remaining + (r.matches > 2 ? ' …' : '')) + '</div>';
  }

  // This view never submits a scan. Each mounted list owns its own request
  // sequence. A new scan, staff change or dialog close invalidates all pages.
  function trackingReport(host, { actor, tracking, expected, initial, current, onReady, openManifest, outer }) {
    const kit = K(), t = scanText;
    const panel = document.createElement('section');
    panel.className = 'gct-report';
    panel.setAttribute('translate','no');
    panel.setAttribute('data-erbil-remaining','');
    panel.setAttribute('aria-label',t('تراکەکانی ئەم بارە','أرقام هذه الشحنة','Tracking for this load'));
    host.replaceChildren(panel);
    const active = () => panel.isConnected && actor === window.gcStaffIdentity?.id && current();
    let last = null, ticket = 0;
    const action = (label, attr) => '<button type="button" class="btn ghost" ' + attr + '>' + label + '</button>';
    const metric = (key,label,n) => '<div data-track-' + key + '><strong>' + U(num(n,0)) + '</strong><span>' + label + '</span></div>';
    const same = (a,b) => ['gc_code','customer_label','item_type','origin','load_code','load_id','item_id','scope'].every(
      k => !(k in a) || String(a[k] ?? '') === String(b[k] ?? ''));
    function valid(r, skip, find) {
      return r && r.tracking === tracking && r.load_id && r.item_id && r.load_code && (r.customer_label || r.gc_code)
        && (!expected || (same(expected,r) && (!expected.received || r.received_at))) && (!last || same(last,r))
        && (!outer || r.outer_code === outer) && ['line','customer'].includes(r.scope)
        && r.skip === skip && r.find === find && Array.isArray(r.rows)
        && [r.total,r.scanned,r.missing,r.matches,r.unlabelled,r.unknown].every(n=>Number.isSafeInteger(n) && n>=0)
        && r.total && r.total === r.missing + r.scanned && r.matches <= r.missing && (find || r.matches === r.missing)
        && (r.received_at === null ? r.missing : r.scanned && Number.isFinite(Date.parse(r.received_at)))
        && Number.isFinite(Date.parse(r.checked_at)) && ['receiving','shipped','arrived','closed'].includes(r.status)
        && r.rows.length === Math.max(0,Math.min(25,r.matches-skip))
        && r.rows.every(x => x && trackCode.test(x.code) && x.item_type && (!x.outer_code || STICKER_CODE.test(x.outer_code))
          && ['carrier','sticker'].includes(x.kind) && (!r.received_at || (x.code !== tracking && x.outer_code !== tracking))
          && (!find || x.code.includes(find) || x.outer_code?.includes(find)))
        && new Set(r.rows.map(x=>x.code)).size === r.rows.length;
    }
    function draw(r, changed) {
      const time = new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Baghdad',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(new Date(r.checked_at));
      const attention = r.status === 'receiving' ? t('ئەم بارە هێشتا نەنێردراوە.','لم تُرسل هذه الشحنة بعد.','This load has not departed.')
        : r.status === 'closed' ? t('ئەم بارە داخراوە.','هذه الشحنة مغلقة.','This load is closed.') : '';
      const findLabel = t('گەڕان لە تراکە ماوەکان','بحث في الأرقام المتبقية','Find a remaining label');
      const search = r.missing > 25 || r.find ? '<form data-track-search class="gcrx-search" novalidate>'
        + '<input type="search" dir="ltr" class="field" maxlength="60" autocomplete="off" autocapitalize="characters" enterkeyhint="search"'
        + ' aria-label="' + findLabel + '" placeholder="' + findLabel + '" value="' + esc(r.find) + '"><button type="submit" class="btn">'
        + t('گەڕان','بحث','Search') + '</button></form>' : '';
      const pages = r.matches > 25 ? '<div class="gct-pages">'
        + action(t('پێشوو','السابق','Previous'),'data-track-prev' + (!r.skip?' disabled':''))
        + U((r.skip+1) + '–' + (r.skip+r.rows.length) + ' / ' + r.matches)
        + action(t('دواتر','التالي','Next'),'data-track-next' + (r.skip+r.rows.length >= r.matches?' disabled':'')) + '</div>' : '';
      panel.innerHTML = '<div class="gct-top"><div><strong>' + (r.scope === 'line'
          ? t('تراکەکانی تەنها ئەم ڕیزە','أرقام هذا الصف فقط','Labels on this line only')
          : t('تراکەکانی کڕیار لەم بارەدا','أرقام العميل في هذه الشحنة','Customer labels on this load'))
        + '</strong><small class="muted">' + t('کاتی هەولێر','توقيت أربيل','Erbil time') + ' ' + U(time) + '</small></div>'
        + action(t('نوێکردنەوە','تحديث','Refresh'),'data-track-refresh') + '</div>'
        + '<div data-track-state role="status" class="' + (r.received_at?'gco-ok':'gco-miss') + '">'
        + (r.received_at ? t('ئەم تراکە لە هەولێر وەرگیراوە.','استُلم هذا الرقم في أربيل.','This label was received in Erbil.')
          : t('گەیشتنی ئەم تراکە تۆمار نەکراوە.','لم يُسجّل وصول هذا الرقم.','No receipt recorded for this label.')) + '</div>'
        + (attention ? '<div class="gct-alert">' + attention + '</div>' : '')
        + (r.outer_code && !r.received_at ? '<div class="gct-alert">' + t('ستیکەری دەرەوەی کارتۆن سکان بکە','امسح الملصق الخارجي للكرتون','Scan the outer carton label') + ' ' + ltr(r.outer_code) + '</div>' : '')
        + '<div class="gct-totals">' + metric('total',t('کۆی تراک','المجموع','Total'),r.total)
        + metric('scanned',t('گەیشتوو','مستلم','Received'),r.scanned)
        + metric('missing',t('ماوە','متبقي','Remaining'),r.missing) + '</div>'
        + (r.unlabelled || r.unknown ? '<div class="gct-alert" data-track-incomplete>'
          + (r.unlabelled ? U(r.unlabelled) + ' ' + t('کارتۆن بێ بارکۆدە.','كرتون بلا رمز.','carton(s) without labels.') + ' ' : '')
          + (r.unknown ? U(r.unknown) + ' ' + t('ڕیز پێویستی بە پشکنینی ژمارە هەیە.','صف يحتاج إلى التحقق من العدد.','line(s) need a quantity check.') + ' ' : '')
          + t('بە دەست بیانپشکنە.','تحقق يدوياً.','Check manually.') + '</div>' : '')
        + (changed ? '<small role="status">' + t('لیست گۆڕا. لە سەرەتاوە پیشان دەدرێت.','تغيّرت القائمة. نعرضها من البداية.','List changed. Showing the first page.') + '</small>' : '')
        + (r.missing ? '<strong>' + t('ئەو تراکانەی هێشتا سکان نەکراون','أرقام لم تُمسح بعد','Labels still to scan') + '</strong>' : '')
        + search + (r.find ? action(t('هەموو ماوەکان','كل المتبقي','All remaining'),'data-track-clear') : '')
        + (r.rows.length ? '<ul class="gct-labels" tabindex="0">' + r.rows.map(x=>'<li data-track-row><div><b>' + ltr(x.code) + '</b>'
          + '<span><bdi>' + esc(x.item_type) + '</bdi>' + (x.kind === 'sticker' ? ' · ' + t('ستیکەر','ملصق','Sticker') : '') + '</span></div>'
          + (x.outer_code ? '<small>' + t('لە کارتۆنی','داخل الكرتون','Inside carton') + ' ' + ltr(x.outer_code) + '</small>' : '') + '</li>').join('') + '</ul>'
          : r.find && r.missing ? '<div role="status">' + t('ئەم ژمارەیە لە لیستی ماوەکاندا نییە.','لا يوجد رقم مطابق ضمن المتبقي.','No remaining labels match.') + '</div>' : '')
        + pages
        + (trackingDone(r) ? '<strong class="gco-ok" data-track-complete>✓ ' + t('هەموو تراکە تۆمارکراوەکان گەیشتن.','استُلمت كل الأرقام المسجّلة.','All registered labels received.') + '</strong>' : '')
        + (openManifest && ['shipped','arrived'].includes(r.status) ? action(t('ماوەکانی هەموو بارەکە','المتبقي لكل الشحنة','Remaining for the whole load'),'data-track-manifest') : '');
    }
    async function read(skip = 0, find = '', snapshot = null, changed = false) {
      if (!active()) return;
      const request = ++ticket;
      panel.innerHTML = '<div role="status">' + t('پشکنینی تراکە ماوەکان…','جارٍ التحقق من المتبقي…','Checking remaining labels…') + '</div>';
      try {
        const scope = last || expected;
        const ids = scope?.load_id && scope.item_id ? {load_id:scope.load_id,item_id:scope.item_id} : {};
        const response = snapshot ? {ok:true,progress:snapshot}
          : await kit.post('erbil_tracking',{tracking,...ids,skip,find},actor);
        if (request !== ticket || !active()) return;
        const r = response?.progress;
        if (response?.ok !== true || !valid(r,skip,find)) throw new Error('Incomplete list');
        if (skip && (!last || !r.rows.length || r.scanned !== last.scanned || r.total !== last.total || r.matches !== last.matches))
          return read(0,find,null,true);
        last = r;
        draw(r,changed);
        if (!skip && !find) onReady?.(r);
      } catch {
        if (request !== ticket || !active()) return;
        panel.innerHTML = '<span role="alert">' + t('لیستی ماوەکان پشتڕاست نەکرایەوە. تەنها لیستەکە نوێ بکەرەوە.',
          'تعذر تأكيد القائمة. حدّث القائمة فقط.','Could not verify remaining labels. Refresh the list only.')
          + '</span>' + action(t('نوێکردنەوەی لیست','تحديث القائمة','Refresh list'),'data-track-refresh');
      }
    }
    panel.addEventListener('submit',e=>{
      e.preventDefault();
      const input = e.target.querySelector('input');
      const find = cleanCode(latinDigits(input.value));
      if (!/^[A-Z0-9._/-]{0,60}$/.test(find)) {
        kit.toast(t('ژمارەکە بپشکنە.','تحقق من الرقم.','Check the number.'),'bad');
        return;
      }
      read(0,find);
    });
    panel.addEventListener('click',e=>{
      const button = e.target.closest('button');
      if (!active() || !button || button.disabled) return;
      const d = button.dataset;
      if ('trackRefresh' in d || 'trackClear' in d) read();
      if ('trackPrev' in d) read(Math.max(0,last.skip-25),last.find);
      if ('trackNext' in d) read(last.skip+25,last.find);
      if ('trackManifest' in d) openManifest?.({id:last.load_id,load_code:last.load_code,status:last.status});
    });
    read(0,'',initial);
  }

  // Identification is independent from the receipt queue. This read-only
  // camera sends a number, never a frame, contact data or a receipt action.
  async function erbilOwner(inside = false) {
    const kit = K(), actor = window.gcStaffIdentity?.id;
    if (!actor || !kit.state.can?.erbil) { kit.toast('تەنها بۆ کارمەندانی هەولێرە.', 'bad'); return; }
    const title = scanText('تەنها پشکنین · هەولێر','استعلام فقط · أربيل','Check only · Erbil');
    const content = '<div class="gco-scan gct-screen" translate="no" data-owner-finder>'
      + '<p class="gco-hint">' + scanText('بە تراک نەمبەر خاوەن و پارچە ماوەکان ببینە. گەیشتن تۆمار ناکرێت.', 'اعرض المالك والطرود المتبقية برقم التتبع دون تسجيل الاستلام.', 'See the owner and remaining parcels. Checking does not register a receipt.') + '</p>'
      + '<form class="gco-scan-row" novalidate><label for="gcoOwnerCode" class="sr-only">' + scanText('تراک نەمبەر','رقم التتبع','Tracking number') + '</label>'
      + '<input id="gcoOwnerCode" class="field gl-big" dir="ltr" autocomplete="off" autocapitalize="characters" maxlength="90" spellcheck="false" enterkeyhint="search" placeholder="JTE… / 50…">'
      + '<button class="btn" type="submit">' + scanText('گەڕان','بحث','Search') + '</button>'
      + (liveReady() ? '<button type="button" class="btn primary gco-cam" data-owner-live>' + scanText('سکانی تراک نەمبەر','مسح رقم التتبع','Scan tracking number') + '</button>' : '')
      + '</form><div data-owner-result role="status"></div><div data-owner-list></div><div class="gcp-owner-history" data-owner-history></div></div>';
    const box = inside ? window.gcCargoPhotos?.panel?.(actor,title,content) : null;
    if (inside && !box) { kit.toast('بەشی سکان بار نەبوو. پەڕەکە نوێ بکەرەوە.', 'bad'); return; }
    const dialog = box?.wrap || kit.modal(title, content);
    const root = dialog.querySelector('[data-owner-finder]');
    const current = () => !box?.signal.aborted && root.isConnected && actor === window.gcStaffIdentity?.id;
    const field = root.querySelector('input'), result = root.querySelector('[data-owner-result]');
    const details = root.querySelector('[data-owner-list]');
    const history = root.querySelector('[data-owner-history]');
    let camera = null, opening = false, latest = 0, chain = Promise.resolve();
    const focus = () => { if (current() && !camera && !opening) field.focus({ preventScroll: true }); };
    const display = (html, tone, source = camera) => {
      details.replaceChildren();
      if (history.firstElementChild) history.firstElementChild.hidden = false;
      result.innerHTML = '<div class="gco-result ' + tone + '">' + html + '</div>';
      if (source === camera) camera?.setStatus(html, tone);
    };
    function unclear(reason) {
      if (!current()) return false;
      ++latest;
      display(erbilUnclear(reason), 'warn');
      return false;
    }
    function identify(raw) {
      if (!current()) return false;
      const code = erbilWaybill(raw, unclear);
      if (!code) return false;
      const order = ++latest, source = camera;
      display(scanText('گەڕان… ','بحث… ','Searching… ') + ltr(code), '');
      // Process hardware bursts in order. A late reply for an earlier
      // number can appear in history but cannot replace the current owner.
      chain = chain.then(async () => {
        if (!current()) return false;
        let answer, tone, match;
        try {
          const r = await kit.post('erbil_owner', { tracking: code }, actor);
          if (!current()) return false;
          if (r.ok !== true || r.tracking !== code || (r.owner !== null && !r.owner?.customer_label && !r.owner?.gc_code)) throw Error('سکان سەرنەکەوت');
          const x = r.owner;
          tone = x ? 'ok' : 'warn';
          if (x?.booked && r.progress) match = r;
          answer = (x ? trackingOwner(x) + (x.booked ? '' : '<div>' + scanText('تەنها لە وێنەدا پشتڕاست کراوەتەوە. تۆماری گەیشتنی نییە.',
            'مؤكد من الصورة فقط، لا يوجد سجل استلام.', 'Verified from a photo only. No receipt record.') + '</div>')
            : '<b>' + scanText('خاوەن نەدۆزرایەوە. تراک نەمبەر و تۆماری کۆگا بپشکنە.', 'لم يُعثر على المالك. تحقق من الرقم وسجل المخزن.', 'No owner found. Check the tracking number and warehouse record.') + '</b>') + ltr(code);
        } catch (e) {
          if (!current()) return false;
          tone = 'bad'; answer = '<b>' + esc(err(e)) + '</b> ' + ltr(code);
        }
        if (order === latest) {
          display(answer, tone, source);
          if (match) trackingReport(details,{actor, tracking:code, expected:match.owner, initial:match.progress,
            current:()=>current() && order === latest,
            onReady:r=>{ if (camera && camera === source) camera.setStatus(trackingCamera(r), tone); },
            openManifest:inside ? null : load=>{ if (!camera && !opening) receiptList(load).catch(bad); }});
          beep(tone === 'ok');
        }
        const card = document.createElement('div');
        card.innerHTML = answer;
        card.hidden = order === latest;
        history.prepend(card);
        while (history.children.length > 12) history.lastElementChild.remove();
        return tone !== 'bad';
      });
      return chain;
    }
    const enter = raw => { field.value = ''; identify(raw); focus(); };
    scannerInput(field, (value, how) => enter(how?.raw || value));
    root.querySelector('form').addEventListener('submit', e => { e.preventDefault(); enter(field.value); });
    root.querySelector('[data-owner-live]')?.addEventListener('click', async () => {
      if (camera || opening || !current()) return;
      opening = true;
      primeAudio();
      root.inert = true;
      try {
        const ctl = await reader().live({ title, parcels: true, waybillOnly: true, capture: false,
          hint: 'تراک نەمبەر پیشان بدە بۆ بینینی خاوەنی کاڵا.',
          onUnclear: unclear,
          onCode: (code, info) => info?.rank <= 2 ? unclear() : identify(code),
          onClose: () => { root.inert = false; camera = null; focus(); },
        });
        if (!current()) { ctl.stop(); return; }
        camera = ctl.el.isConnected ? ctl : null;
      } catch (e) { if (current()) bad(e); }
      finally { opening = false; if (!camera) { root.inert = false; focus(); } }
    });
    const cleanup = () => {
      if (current()) return;
      observer.disconnect();
      window.removeEventListener('gc:staff-verified',cleanup);
      camera?.stop();
      history.replaceChildren(); result.replaceChildren(); details.replaceChildren();
    };
    const observer = new MutationObserver(cleanup);
    observer.observe(document.body, { childList:true });
    box?.signal.addEventListener('abort',cleanup,{once:true});
    window.addEventListener('gc:staff-verified',cleanup);
    if (!matchMedia('(pointer: coarse)').matches) focus();
  }

  function erbilEntry() {
    const t = scanText;
    return '<div class="gct-entry" translate="no" data-track-receive>'
      + '<p>' + t('تراک نەمبەر سکان بکە. گەیشتن تۆمار دەکرێت و خاوەن و پارچە ماوەکان دەردەکەون.',
        'امسح رقم التتبع لتسجيل الاستلام وعرض المالك والطرود المتبقية.',
        'Scan a tracking number to record receipt and see the owner and remaining parcels.') + '</p>'
      + '<form class="gco-scan-row" data-scan-form novalidate>'
      + '<label class="sr-only" for="gcoScanCode">' + t('تراک نەمبەر','رقم التتبع','Tracking number') + '</label>'
      + '<input class="field gl-big" id="gcoScanCode" data-code dir="ltr" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go" placeholder="JTE… / 50…">'
      + '<button type="submit" class="btn' + (liveReady()?'':' primary') + '">' + t('وەرگرتن','استلام','Receive') + '</button>'
      + (liveReady()?'<button type="button" class="btn primary gco-cam" data-live>'
        + t('سکانی بەردەوام بە کامێرا','مسح متواصل بالكاميرا','Continuous camera scan') + '</button>':'') + '</form>'
      + '<button type="button" class="btn ghost" data-owner-only>' + t('تەنها پشکنین · بەبێ وەرگرتن','استعلام فقط دون استلام','Check only · no receipt') + '</button></div>';
  }

  async function erbilScan(load, selectedLine = null, trackingOnly = false) {
    const kit = K();
    // The checklist may open directly from Alerts before a load tab mounts.
    // Server checks access separately for the list and each scan.
    const strict=selectedLine && load?.id && selectedLine.item_id && /^[a-f0-9]{64}$/.test(selectedLine.version);
    if (trackingOnly && (selectedLine || load || !window.gcStaffIdentity?.id)) throw new Error('Receipt selection changed.');
    if (selectedLine && !strict) throw new Error('Receipt selection changed.');
    if (!strict && !kit.state.can?.erbil) { kit.toast('سکانی هەولێر تەنها بۆ کارمەندانی کۆگای هەولێرە.', 'bad'); return; }
    if (liveReady() || photoReady()) reader()?.prepare?.();
    const title = scanText('وەرگرتن لە هەولێر','الاستلام في أربيل','Receive in Erbil');
    const m = kit.modal(trackingOnly ? title : '📥 سکانی کارتۆن لە هەولێر' + (load ? ' · بار ' + ltr(load.load_code) : ''),
      '<div class="gco-scan">'
      + (trackingOnly ? erbilEntry() : (!strict ? '<button type="button" class="btn" data-owner-only>تەنها دۆزینەوەی خاوەن بە تراک نەمبەر</button>' : '')
      + (strict?'<div class="gcrx-selected" data-rx-locked><span>سکانی تەنها ئەم ڕیزە</span> <b>'+who(selectedLine)+' · <bdi translate="no">'+esc(selectedLine.item_type)+'</bdi></b></div>':'')
      + (load?.id?'<button type="button" class="btn ghost gcrx-back" data-rx-back>لیستی وەرگرتنی هەولێر</button>':'')
      + (load ? '' : '<p class="muted gco-hint">بۆ پشکنینی ژمارەی بار، سکان لە ناو بارەکەوە بکەرەوە. لێرە هەموو بارەکان وەردەگیرێن.</p>')
      + '<form class="gco-scan-row" data-scan-form novalidate><label class="sr-only" for="gcoScanCode">کۆدی کارتۆن</label>'
      + '<input id="gcoScanCode" class="field gl-big" data-code data-carton-scanner dir="ltr" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go" placeholder="بارکۆدی کارتۆن سکان بکە…">'
      + '<button class="btn primary" type="submit">تۆمار</button>' + cameraButtons('📷 کامێرای بەردەوام') + '</form>'
      + '<p class="muted gco-hint">سکانەری بارکۆد (USB یان Bluetooth) ڕاستەوخۆ دەنووسێت؛ دەتوانیت خێرا یەک لە دوای یەک سکان بکەیت، هیچ کارتۆنێک ون نابێت. بە مۆبایل «کامێرای بەردەوام» بەکاربهێنە: کامێرا کراوە دەمێنێتەوە و هەر ستیکەرێک خۆکار دەخوێنێتەوە. هەر کارتۆنێک یەک جار سکان بکە: ستیکەری GC یان بارکۆدی کۆمپانیای گەیاندن (J&amp;T، Aramex…).</p>'
      + testSound)
      + '<div class="gco-queue" data-queue hidden></div>'
      + '<div data-result aria-live="polite"></div><div data-track-reports></div><div data-progress></div>'
      + '<div class="gco-custs" data-custs hidden><h4>کڕیارەکانی ئەم سکانە</h4><div data-cust-list></div></div>'
      + '<div class="gco-log-wrap" hidden data-log-wrap><h4>سکانەکانی ئێستا <span class="muted" data-log-count></span></h4><ol class="gco-log" data-log></ol></div></div>', { wide: true });
    bindSound(m);
    const ownerOnly = m.querySelector('[data-owner-only]');
    ownerOnly?.addEventListener('click', async () => {
      if (cam || m.inert || !activeOperator()) return;
      try {
        if (!window.gcCargoPhotos?.panel) await kit.ensurePhotos?.();
        if (m.isConnected && activeOperator() && !m.inert) await erbilOwner(true);
      } catch (e) { if (m.isConnected && activeOperator()) bad(e); }
    });
    const input = m.querySelector('[data-code]'), result = m.querySelector('[data-result]'), progress = m.querySelector('[data-progress]');
    const log = m.querySelector('[data-log]'), logWrap = m.querySelector('[data-log-wrap]'), qEl = m.querySelector('[data-queue]');
    const custs = m.querySelector('[data-custs]'), custList = m.querySelector('[data-cust-list]');

    const queue = [];             // codes waiting for the server, in scan order
    const done = new Map();       // code → { it, c } for cartons the server checked in
    const failed = new Map();     // code → reason: never reached the server, can be sent again
    const refused = new Map();    // code → reason: the server said no (not registered, load closed…)
    const lines = new Map();      // line id → { it, c, loadCode, at }: per-customer progress
    const touched = new Set();
    const session = newSession(), staged = new Map(), forms = new Map();
    const operator = window.gcStaffIdentity?.id;
    const activeOperator = () => !operator || operator === window.gcStaffIdentity?.id;
    const checkOperator = () => {
      if (m.isConnected && !activeOperator()) kit.closeModal();
    };
    const journal = window.gcScanJournal?.start(session, () => {
      if (!running && m.isConnected) [...failed.keys()].forEach(k => enqueue(k,source));
    });
    let running = false, count = 0, source = 'keys', cam = null, refusedOpen = false;
    let batchSize = 1;
    const back=m.querySelector('[data-rx-back]');
    back?.addEventListener('click',()=>{
      if(queue.length||failed.size||cam||running||!activeOperator())return;
      receiptList(load,selectedLine?.item_id||null).catch(bad);
    });

    const show = (html, cls) => { result.innerHTML = '<div class="gco-result ' + cls + '">' + html + '</div>'; };
    const counter = (c) => U(num(c.in_erbil, 0) + ' / ' + num(c.expected, 0));
    const camStatus = (html, tone) => { try { cam?.setStatus(html, tone); } catch { /* camera closed */ } };
    const keepFocus = () => {
      if (m.isConnected && !cam && source === 'keys' && !input.closest('[hidden]') &&
          !(trackingOnly && matchMedia('(pointer: coarse)').matches)) input.focus({preventScroll:true});
    };

    const reports = m.querySelector('[data-track-reports]');
    let latest = '', pendingReview = null, reviewTimer = 0, revision = 0, requiredOuter = '';
    const sealed = new Map();
    function focusCode(code) {
      requiredOuter = '';
      latest = code;
      ++revision;
      pendingReview = null;
      clearTimeout(reviewTimer);
      reports.replaceChildren();
      result.replaceChildren();
      progress.replaceChildren();
    }
    function unclear(reason) {
      if (!m.isConnected || !activeOperator()) return false;
      focusCode('');
      const note = erbilUnclear(reason);
      show(note,'warn');
      camStatus(note,'warn');
      return false;
    }
    function showChecked(entry, note) {
      const html = '<div translate="no">' + trackingOwner(entry.expected)
        + '<div>' + ltr(entry.code) + ' · ' + note + '</div></div>';
      show(html,'warn');
      camStatus(html,'warn');
    }
    // Keep the write queue independent. Only read the final selected owner's
    // current list once a burst settles. No list error can retry a receipt.
    function reviewWhenIdle() {
      if (!pendingReview || running || queue.length || !m.isConnected || !activeOperator()) return;
      const {code,expected,refusedCode,outer,tone} = pendingReview, version = revision;
      pendingReview = null;
      const current = () => m.isConnected && activeOperator() && latest === code && version === revision && !queue.length;
      const openManifest = strict ? null : target=>{
        if (!current() || cam || running) return;
        if (failed.size) { kit.toast(localState(journal),'bad'); return; }
        receiptList(target).catch(bad);
      };
      reviewTimer = setTimeout(async () => {
        if (!current()) return;
        if (refusedCode) {
          // A sealed parcel, an unshipped load or a reviewed photo may
          // identify the owner even though receipt was explicitly refused.
          try {
            const info = await kit.post('erbil_owner',{tracking:code},operator);
            if (!current() || !info?.ok || info.tracking !== code || !info.owner ||
                (!info.owner.customer_label && !info.owner.gc_code) || (outer && info.progress?.outer_code !== outer)) return;
            const identity = '<div class="gco-result warn" translate="no">' + trackingOwner(info.owner)
              + (info.owner.booked ? '' : scanText('تەنها لە وێنەدا پشتڕاست کراوەتەوە.','مؤكد من الصورة فقط.','Verified from a photo only.')) + '</div>';
            result.insertAdjacentHTML('beforeend',identity);
            camStatus(identity + ltr(code) + ' · ' + scanText('وەرنەگیرا','لم يُستلم','Not received'),'warn');
            if (info.owner.booked && info.progress) trackingReport(reports,{actor:operator, tracking:code,
              expected:info.owner, initial:info.progress, current, openManifest, outer,
              onReady:r=>{
                // Only the separately scanned, server-verified outer label
                // can check in a sealed carton. Never substitute it here.
                requiredOuter = outer && !r.received_at && ['shipped','arrived'].includes(r.status) ? outer : '';
                if (requiredOuter) {
                  sealed.set(code,requiredOuter);
                  show(trackingOwner(r) + ltr(code),'warn');
                }
                camStatus(trackingCamera(r),'warn');
              }});
          } catch { /* Keep the original refusal visible. */ }
          return;
        }
        trackingReport(reports,{ actor:operator, tracking:code, expected, current, openManifest,
          onReady:r=>camStatus(trackingCamera(r),tone) });
      }, cam ? 350 : 120);
    }

    function drawQueue() {
      if (ownerOnly) ownerOnly.disabled = !!(queue.length || cam || running);
      if(back)back.disabled=!!(queue.length||failed.size||cam);
      const parts = [];
      if (queue.length) parts.push('<span class="pill">⏳ ' + U(queue.length) + ' سکان دەنێردرێت…</span>');
      if (failed.size) parts.push('<span class="gco-miss">⚠️ <span>سکانی پشتڕاستنەکراوە</span> · ' + U(failed.size) + '</span> <button type="button" class="btn small-btn" data-retry>دووبارە ناردن</button>');
      if (failed.size) parts.push(retryNote(journal));
      if (refused.size) parts.push('<details class="gco-refused"' + (refusedOpen ? ' open' : '') + '><summary>✕ ' + U(refused.size) + ' کۆد وەرنەگیرا</summary>'
        + [...refused].slice(-40).reverse().map(([k, why]) => '<div>' + ltr(k) + ' <small class="muted">' + esc(why) + '</small></div>').join('') + '</details>');
      qEl.hidden = !parts.length;
      qEl.innerHTML = parts.join(' ');
      qEl.querySelector('details')?.addEventListener('toggle', (e) => { refusedOpen = e.currentTarget.open; });
      qEl.querySelector('[data-retry]')?.addEventListener('click', () => { if (navigator.onLine === false) return; const codes = [...failed.keys()]; failed.clear(); codes.forEach((k) => enqueue(k, source)); });
      try { cam?.setCount(count + (trackingOnly ? scanText(' تراک',' رقم تتبع',' labels') : ' کارتۆن') + (queue.length ? ' · ⏳' + queue.length : '') + (failed.size ? ' · ⚠️' + failed.size : ''), queue[queue.length - 1]); } catch { /* camera closed */ }
    }
    function drawCusts() {
      const rows = [...lines.values()].sort((a, b) => b.at - a.at).slice(0, 40);
      custs.hidden = !rows.length;
      custList.innerHTML = rows.map(({ it, c, loadCode, review },index) => '<div class="gco-cust-row' + (!trackingOnly && c.complete ? ' done' : '') + '">'
        + '<div class="gco-cust-head"><span>' + who(it) + ' <small class="muted">' + esc(it.item_type) + ' · بار ' + ltr(loadCode) + '</small></span>'
        + (trackingOnly ? '' : '<b>' + counter(c) + (c.complete ? ' ✓' : '') + '</b>') + '</div>'
        + (trackingOnly ? '' : bar(c.in_erbil, c.expected) + missingHtml(c, 8))
        + (review ? '<button type="button" translate="no" class="btn ghost" data-track-show="' + index + '">'
          + scanText('پشکنینی ماوەکان','عرض المتبقي','Check remaining') + '</button>' : '') + '</div>').join('');
      custList.querySelectorAll('[data-track-show]').forEach(button=>button.addEventListener('click',()=>{
        if (running || queue.length || cam || !activeOperator() || !button.isConnected) return;
        const entry = rows[Number(button.dataset.trackShow)]?.review;
        if (!entry) return;
        focusCode(entry.code);
        showChecked(entry,scanText('پشکنین','استعلام','Checking'));
        pendingReview = entry;
        reviewWhenIdle();
        result.scrollIntoView({block:'nearest'});
      }));
    }
    function addLog(html) {
      logWrap.hidden = false;
      log.insertAdjacentHTML('afterbegin', html);
      while (log.children.length > 80) log.lastElementChild.remove();
      m.querySelector('[data-log-count]').textContent = '(' + count + ')';
    }

    function enqueue(raw, from) {
      checkOperator();
      if (!m.isConnected) return;
      const code = cleanCode(raw);
      if (!code) return;
      source = from;
      if (latest === code && queue.includes(code)) return;
      focusCode(code);
      if (queue.includes(code) && !done.has(code)) {
        show(ltr(code) + ' · ' + scanText('لە چاوەڕوانیدایە','قيد الانتظار','Pending'),'warn');
        return;
      }
      if (navigator.onLine === false && journal?.durable && failed.has(code)) {
        show(retryNote(journal), 'warn'); camStatus(retryNote(journal), 'warn');
        return;
      }
      const seen = done.get(code);
      if (seen) {
        // Already checked in during this session. Never resubmit the scan.
        beep(false, 'duplicate');
        if (seen.review) {
          showChecked(seen.review,scanText('پێشتر سکان کراوە.','ممسوح مسبقاً.','Already scanned.'));
          pendingReview = {...seen.review,tone:'warn'};
          reviewWhenIdle();
          return;
        }
        const html = '<div class="gco-who"><b>' + who(seen.it) + '</b><span class="pill">' + esc(seen.it.item_type) + '</span></div><p class="gco-warn">⚠️ ئەم کارتۆنە ئێستا سکان کرا. ' + ltr(code) + '</p>';
        show(html, 'warn'); camStatus(html, 'warn');
        return;
      }
      if (trackingOnly) {
        const pending = ltr(code) + ' · ' + scanText('چاوەڕێی پشتڕاستکردنەوە…','بانتظار التأكيد…','Waiting for confirmation…');
        show(pending,''); camStatus(pending,'');
      }
      failed.delete(code); refused.delete(code);
      if (!forms.has(code)) forms.set(code,{tracking_number:code,load_id:load?.id || '',session,
        ...(strict?{action:'erbil_scan_line',item_id:selectedLine.item_id,version:selectedLine.version}:{action:'erbil_scan'})});
      staged.set(code,journal?.stage(Object.entries(forms.get(code))));
      queue.push(code);
      drawQueue();
      pump();
    }
    // Never delay a single scan to fill a batch. A successful single receipt
    // negotiates support, so older servers and offline replay still work.
    async function sendWaiting() {
      if (batchSize < 2 || queue.length < 2 || navigator.onLine === false || !activeOperator()) return [];
      const waiting = [];
      for (const code of queue.slice(0,batchSize)) {
        const form = forms.get(code);
        if (!form || form.confirmed_load_id || form.confirmed_parcel_id || !/^[A-Z0-9][A-Z0-9._/-]{3,59}$/.test(code)) break;
        waiting.push(form);
      }
      if (waiting.length < 2) return [];
      await Promise.all(waiting.map(form => staged.get(form.tracking_number)));
      if (navigator.onLine === false || !activeOperator()) return [];
      try {
        return await kit.postCartons(waiting,journal?.owner);
      } catch (e) {
        // Some labels may already have committed. Keep all unverified scans
        // for the same operator instead of treating a batch error as a refusal.
        batchSize = 1;
        if (e?.status === 400 && e.body?.error === 'Unknown action') return [];
        return waiting.map(form => ({code:form.tracking_number, unanswered:true}));
      }
    }
    async function pump() {
      if (running) return;
      running = true;
      let replies = [];
      try {
        while (queue.length) {
          const code = queue[0];
          await staged.get(code);
          if (!replies.length) replies = await sendWaiting();
          staged.delete(code);
          let held = false;
          try { held = await sendOne(code,replies.shift()) === 'held'; }
          catch (e) { failed.set(code, err(e)); camStatus(ltr(code) + ' ' + esc(err(e)), 'bad'); }
          if (failed.has(code)) journal?.schedule();
          else {
            forms.delete(code);
            if (!held) await journal?.mark(code,refused.has(code) && !m.isConnected ? 'review' : 'remove');
          }
          queue.shift();
          drawQueue();
          if (held) {
            // The journal owns this decision and the rest of this queue.
            // Never leave an earlier operator's results open for a new one.
            if (m.isConnected) kit.closeModal();
            break;
          }
        }
      } finally {
        running = false;
        if (ownerOnly) ownerOnly.disabled = !!(cam || queue.length);
        reviewWhenIdle();
        if (!m.isConnected) {
          journal?.close();
          if (activeOperator() && touched.has(kit.state.loadId)) refreshLoad(kit.state.loadId);
        }
        keepFocus();
      }
    }
    async function checkIn(code, reply) {
      const form = forms.get(code);
      try {
        if (reply) {
          if (reply.code !== code || reply.unanswered) throw new Error('Incomplete receipt');
          if (reply.error) throw Object.assign(new Error(reply.error.error), {status:reply.status,body:reply.error});
          return reply.receipt;
        }
        const receipt = await kit.postCarton(form,journal?.owner);
        batchSize = kit.postCartons && Number.isInteger(receipt.receipt_batch) ? Math.min(6,receipt.receipt_batch) : 1;
        return receipt;
      }
      catch (e) {
        const conflict = kit.loadConflict(e,form);
        if (!conflict) throw e;
        // Save the hold before waiting. Closing the page or switching staff
        // cannot implicitly authorize the carton when the queue resumes.
        await journal?.holdLoad(code,conflict);
        if (!m.isConnected || !activeOperator() || !reader()?.confirmLoad) return 'held';
        const answer = await reader().confirmLoad({conflict,anchor:m,onWarn:()=>beep(false,'conflict')});
        if (!m.isConnected || !activeOperator()) return 'held';
        if (answer !== 'accept') {
          const skipped = '<b>کارتۆنەکە تۆمار نەکرا.</b> ' + ltr(code);
          show(skipped, 'warn'); camStatus(skipped,'warn');
          addLog('<li class="bad">' + skipped + '</li>');
          return 'skipped';
        }
        const approved = kit.approvedCarton(form,conflict);
        forms.set(code,approved);
        await journal?.stage(Object.entries(approved));
        if (!activeOperator() || navigator.onLine === false) throw new Error('Offline');
        return kit.postCarton(approved,journal?.owner);
      }
    }
    async function sendOne(code, reply) {
      let r;
      try {
        if (!activeOperator()) return 'held';
        if (!reply && navigator.onLine === false) {
          beep(false); failed.set(code,localState(journal));
          if (code === latest) { show(retryNote(journal),'warn'); camStatus(retryNote(journal),'warn'); }
          return;
        }
        r = await checkIn(code,reply);
        if (!activeOperator()) return 'held';
        if (r === 'held' || r === 'skipped') return r;
        if (r?.scan?.tracking_number !== code || !r.item?.id || !r.load?.id || !r.cartons || !r.load_cartons
            || (strict && (r.item.id!==selectedLine.item_id||r.load.id!==load.id))) throw new Error('Incomplete receipt');
      } catch (e) {
        // No answer, a server error or a lost login: keep the code to send again.
        // A clear "no" (not registered, load closed…) is listed instead.
        if (!activeOperator()) return 'held';
        const retry = !e?.status || e.status >= 500 || [401,408,425,429].includes(e.status);
        const why = err(e);
        const outer = e?.body?.code === 'outer_required' && e.body.outer_code ? '<div class="gcp-outer">' + ltr(e.body.outer_code) + '</div>' : '';
        (retry ? failed : refused).set(code, why);
        if (retry) { try { cam?.forget(code); } catch { /* camera closed */ } }
        beep(false);
        const html = '<b><span aria-hidden="true">✕</span> <span>' + esc(why) + '</span></b>' + outer + '<div class="muted" dir="ltr">' + esc(code) + '</div>' + (retry ? '<p class="muted">لە لیستی «دووبارە ناردن» ماوەتەوە.</p>' : '');
        // A refusal is always shown, also when the next label is already waiting. Only the newest code opens its own page.
        show(html, 'bad'); camStatus(html, 'bad');
        const refusedCode = e?.body?.code;
        if (code === latest && trackingOnly && !retry && ['outer_required','parcel_not_found','load_not_shipped','load_closed'].includes(refusedCode))
          pendingReview = {code,refusedCode,outer:e.body.outer_code};
        addLog('<li class="bad"><span>' + ltr(code) + '</span><span class="muted">' + esc(why) + '</span><b>✕</b></li>');
        if (!m.isConnected) kit.toast('سکانی ' + code + ' تۆمار نەکرا: ' + why, 'bad');
        return;
      }
      const c = r.cartons, it = r.item, sc = r.scan;
      if (sc.kind === 'packed') {
        for (const [inner,box] of sealed) {
          if (box === code) { refused.delete(inner); sealed.delete(inner); }
        }
      }
      touched.add(r.load.id);
      const review = (trackingOnly || r.tracking_review === true) && !strict && operator ? { code, tone:sc.first_scan?'ok':'warn',
        expected:{item_id:it.id,load_id:r.load.id,load_code:r.load.load_code,gc_code:it.gc_code,
          customer_label:it.customer_label,item_type:it.item_type,origin:r.load.origin,received:true} } : null;
      done.set(code, { it, c, review });
      // Only deduplicate shortcuts when the server supplies a directory identity.
      const group = trackingOnly && it.directory_customer_id ? r.load.id + '/' + it.directory_customer_id : String(it.id);
      lines.set(group, { it, c, review, loadCode: r.load.load_code, at: Date.now() });
      const ok = sc.first_scan && (!r.other_load || r.confirmed_other_load);
      beep(ok, sc.first_scan ? '' : 'duplicate');
      if (code === latest) {
        if (review) pendingReview = review;
        if (trackingOnly && review) {
          const summary = '<div class="gct-received" translate="no">' + trackingOwner(review.expected)
            + '<div>' + ltr(code) + ' · ' + (ok ? scanText('وەرگیرا','تم الاستلام','Received')
              : scanText('پێشتر وەرگیراوە','مستلم مسبقاً','Already received')) + '</div></div>';
          show(summary, ok ? 'ok' : 'warn');
          camStatus(summary, ok ? 'ok' : 'warn');
        } else {
          const warn = [];
          if (!sc.first_scan) warn.push('ئەم کارتۆنە پێشتر سکان کراوە (' + day(sc.scanned_at) + ').');
          if (r.other_load && !r.confirmed_other_load) warn.push('ئەم کارتۆنە سەر بە باری ' + ltr(r.load.load_code) + ' ـە، نەک ئەم بارە.');
          // A batch ordinal (e.g. 1 / 1) is not progress for a multi-batch line.
          const carton = sc.kind === 'sticker' && sc.carton_no && Number(sc.carton_total) === Number(c.expected) ? '<span class="pill">کارتۆنی ' + U(sc.carton_no + ' / ' + (sc.carton_total || '?')) + '</span>' : '<span class="pill">' + ltr(sc.tracking_number) + '</span>';
          const head = (r.confirmed_other_load ? '<p class="gco-ok"><span>وەرگرتن لە باری</span> ' + ltr(r.load.load_code) + '</p>' : '')
            + '<div class="gco-who"><b>' + who(it) + '</b><span class="pill">' + esc(it.item_type) + '</span>' + carton + '</div>'
            + (sc.kind === 'packed' ? '<div class="gcp-received"><span>یەک کارتۆن</span> · ' + U(sc.parcel_count) + ' <span>پارسێل لە ناو کارتۆن</span></div>' : '')
            + '<div class="gco-count">' + (review ? '<span translate="no">' + scanText('ئەم ڕیزە','هذا الصف','This line') + ' · </span>' : '') + '<strong>' + counter(c) + '</strong> کارتۆن گەیشتووە' + (c.complete ? ' · <b class="gco-ok">✓ هەمووی گەیشت</b>' : ' · <b class="gco-miss">' + U(num(c.missing, 0)) + ' <span>کارتۆن ماوە</span></b>') + '</div>'
            + bar(c.in_erbil, c.expected)
            + (warn.length ? '<p class="gco-warn">⚠️ ' + warn.join(' ') + '</p>' : '');
          show(head + '<span class="muted">بار ' + ltr(r.load.load_code) + '</span>'
            + missingHtml(c, 12)
            + (c.unlabelled ? '<p class="muted">' + U(num(c.unlabelled, 0)) + ' کارتۆن بێ کۆدە، بە دەست بیانپشکنە.</p>' : '')
            + (r.notification?.queued ? '<p class="gco-ok">کڕیار ئاگادار کرایەوە کە هەموو کارتۆنەکانی گەیشتوون.</p>' : '')
            + '<div class="actions">' + (r.weigh_needed ? '<button type="button" class="btn primary" data-weigh="' + esc(it.id) + '">کێش و وێنە</button>' : '<span class="pill mint">کێشراوە</span>') + '</div>',
            ok ? 'ok' : 'warn');
          camStatus(head, ok ? 'ok' : 'warn');
          result.querySelector('[data-weigh]')?.addEventListener('click', (e) => {
            if (queue.length) { kit.toast('چاوەڕێ بکە تا ' + queue.length + ' سکانی ماوە دەنێردرێن.', 'bad'); return; }
            weigh(r.load, e.currentTarget.dataset.weigh, () => strict ? receiptList(load).catch(bad) : erbilScan(load)).catch(bad);
          });
          const lc = r.load_cartons;
          progress.innerHTML = kit.receiptPanel({ ...r.load, receipt_status:lc.receipt_status,
            cartons_in_erbil:lc.in_erbil, cartons_expected:lc.expected,
            carton_lines_unknown:lc.lines_unknown ?? (lc.in_erbil===lc.expected && lc.lines_complete<lc.lines ? 1 : 0) });
        }
      }
      drawCusts();
      if (sc.first_scan) {
        count++;
        addLog('<li><span>' + who(it) + '</span>' + (trackingOnly ? ltr(code) :
          '<span class="muted">' + esc(it.item_type) + '</span><b>' + U(num(c.in_erbil, 0) + '/' + num(c.expected, 0)) + '</b>') + '</li>');
      }
    }

    function accept(raw, from) {
      if (!m.isConnected || !activeOperator() || (from === 'keys' && (m.inert || input.closest('[hidden]')))) return false;
      const match = requiredOuter && cleanCode(latinDigits(raw)) === requiredOuter;
      const code = match ? requiredOuter : trackingOnly ? erbilWaybill(raw,unclear) : raw;
      if (!code) return false;
      if (trackingOnly && reader()?.isShopOrder?.(code)) return unclear();
      enqueue(code,from);
      return true;
    }
    scannerInput(input, (v,how) => { input.value = ''; accept(trackingOnly ? how.raw : v,'keys'); });
    m.querySelector('[data-scan-form]').addEventListener('submit', (e) => {
      e.preventDefault(); primeAudio();
      const v = input.value; input.value = ''; accept(v,'keys');
    });
    m.querySelector('[data-camera]')?.addEventListener('click', async () => {
      primeAudio();
      try { const code = await cameraCode(); if (code) enqueue(code, 'photo'); } catch (e) { bad(e); }
    });
    m.querySelector('[data-live]')?.addEventListener('click', async () => {
      primeAudio();
      if (cam || m.inert) return;
      try {
        // Keep keyboard scans and their pending timers out of the
        // background form while the camera is starting or running.
        m.inert = true;
        const ctl = await reader().live({
          title: trackingOnly ? title : '📥 سکانی هەولێر' + (load ? ' · ' + load.load_code : '')
            + (strict?' · '+(selectedLine.gc_code||selectedLine.customer_label||'')+' · '+selectedLine.item_type:''),
          hint: trackingOnly ? scanText('یەک تراک پیشان بدە. گەیشتن تۆمار دەکرێت.','أظهر رقم تتبع واحداً لتسجيل الاستلام.','Show one tracking number to record receipt.')
            : 'کامێرا بگرە سەر ستیکەری کارتۆن؛ هەر کارتۆنێک خۆکار دەخوێندرێتەوە.',
          ...(trackingOnly ? {parcels:true, waybillOnly:true, capture:false, onUnclear:unclear,
            onCode:(code,info)=>info?.rank <= 2 && code !== requiredOuter ? unclear() : accept(code,'camera')}
            : {onCode: (code) => enqueue(code, 'camera')}),
          onClose: () => { cam = null; m.inert = false; drawQueue(); keepFocus(); },
        });
        if (!m.isConnected || !activeOperator()) { ctl.stop(); return; }
        cam = ctl.el.isConnected ? ctl : null;
        drawQueue();
      } catch (e) { cam = null; m.inert = false; if (m.isConnected) bad(e); }
    });
    // When the dialog closes: stop the camera, refresh the open load, and say if scans are still on their way.
    const observer = new MutationObserver(() => {
      if (document.getElementById('glModal') === m) return;
      observer.disconnect();
      clearTimeout(reviewTimer);
      window.removeEventListener('gc:staff-verified',checkOperator);
      try { cam?.stop(); } catch { /* already closed */ }
      if (activeOperator()) {
        if (queue.length) kit.toast(queue.length + ' سکان هێشتا دەنێردرێن…');
        else if (failed.size) kit.toast(localState(journal), 'bad');
      }
      if (!running) journal?.close();
      const S = kit.state;
      if (!running && S.loadId && touched.has(S.loadId) && activeOperator()) refreshLoad(S.loadId);
    });
    observer.observe(document.body, { childList: true });
    window.addEventListener('gc:staff-verified',checkOperator);
    keepFocus();
  }

  // ---------- 📦 many parcels of one customer at the origin ----------
  // One customer can send 200+ parcels at once (courier bags packed in a few
  // big cartons). The customer is chosen once; then every parcel number read by
  // the camera (it stays open) or a barcode scanner joins a queue and is received
  // in order onto that customer's line. Only courier numbers are taken: the shop's
  // order number and other barcodes on the same label are skipped. The customer
  // gets one portal notice at the end (receive_summary), not one per parcel.
  const UNIT_KEY = 'gcBulkUnit';
  const UNREAD = { missing: 'کۆدی GC نەخوێندرایەوە', uncertain: 'کۆدی GC بە ڕوونی نەخوێندرایەوە' };
  const SKIP = { order: 'ژمارەی داواکاری فرۆشگا', sticker: 'ستیکەری کارتۆنی خۆمان', product: 'بارکۆدی کاڵا', unknown: 'کۆدی نەناسراو' };
  const newSession = () => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16)));
  // Pack previously received carrier labels. An add here only selects a
  // waybill. The only write is a deliberate seal with a stable request id.
  async function openPacking(itemId, initial = []) {
    const kit = K(), operator = window.gcStaffIdentity?.id;
    const m = kit.modal('کارتۆنی کڕیار', '<div class="gcp" data-packing><p role="status">لیستی پارسێلەکان بار دەکرێت…</p></div>');
    m.querySelector('.gl-modal').classList.add('gcp-dialog');
    bindSound(m);
    const root = m.querySelector('[data-packing]'), $ = sel => root.querySelector(sel);
    const active = () => m.isConnected && window.gcStaffIdentity?.id === operator;
    const path = '?view=packing&id=' + encodeURIComponent(itemId);
    const chosen = new Set(), available = new Map(), packed = new Map();
    let r, cam, busy = false, changed = false, intent = null, selectedOnly = false, shown = 36;
    const observer = new MutationObserver(() => {
      if (m.isConnected) return;
      observer.disconnect();
      cam?.stop();
      if (changed && r && window.gcStaffIdentity?.id === operator) kit.refreshLoad(r.load.id).catch(() => {});
    });
    observer.observe(document.body, { childList:true });
    const button = (label,attr,style='') => '<button type="button" class="btn ' + style + '" ' + attr + '>' + label + '</button>';
    const wrapCode = code => '<bdi class="mono" translate="no" dir="ltr">' + esc(code) + '</bdi>';
    const msg = (label,good=false,code='') => {
      const box = $('[data-pack-status]');
      if (!box) return;
      box.className = 'gcp-status ' + (good ? 'good' : 'bad');
      box.innerHTML = '<span>' + esc(label) + '</span>' + (code ? ' ' + wrapCode(code) : '');
      cam?.setStatus(box.innerHTML,good ? 'ok' : 'bad');
    };
    const top = () => '<div class="gcp-who"><div>' + wrapCode(r.customer.gc_code)
      + '<span translate="no" dir="auto">' + esc(r.customer.name || '') + '</span></div>'
      + '<div class="gcp-route"><span>بار</span> ' + wrapCode(r.load.load_code) + '</div></div>';
    function status() { return '<div data-pack-status role="status" aria-live="polite"></div>'; }
    function busyState(on) {
      busy = on;
      root.setAttribute('aria-busy', String(on));
      for (const ctrl of root.querySelectorAll('input,button')) {
        if (on && !ctrl.disabled) { ctrl.dataset.packWait = ''; ctrl.disabled = true; }
        if (!on && ctrl.hasAttribute('data-pack-wait')) { delete ctrl.dataset.packWait; ctrl.disabled = false; }
      }
    }
    const title = (name, n) => '<span>' + name + '</span> ' + U(n);
    function report(e) {
      if (!active()) return;
      const connection = !e?.status || e.status >= 500 || [408,425,429].includes(e.status);
      if (!$('[data-pack-status]')) root.innerHTML = status();
      msg(connection && r ? 'پەیوەندی وەستا. لیستەکە ماوەتەوە. هەمان داواکاری دووبارە بنێرە.' : err(e));
      if (!$('[data-pack-refresh]')) $('[data-pack-status]').insertAdjacentHTML('afterend',button('نوێکردنەوەی لیستی پارسێلەکان','data-pack-refresh','ghost'));
      $('[data-pack-status]').scrollIntoView({ block:'nearest' });
    }
    async function load(codes, focusBox = '', reopened = false) {
      if (!active() || busy) return;
      busyState(true);
      try {
        const data = await kit.api(path,{ actorId:operator });
        if (!active()) return;
        if (!data?.ok || !data.load?.id || !data.customer?.id || !data.customer.gc_code || !Array.isArray(data.available) || !Array.isArray(data.cartons)) {
          throw new Error('لیستی پارسێلەکان گۆڕاوە. پێش داخستن دووبارە بیپشکنە.');
        }
        if (r && (r.customer.id !== data.customer.id || r.customer.gc_code !== data.customer.gc_code || r.load.id !== data.load.id)) {
          root.innerHTML = status();
          msg('لیستی پارسێلەکان گۆڕاوە. پێش داخستن دووبارە بیپشکنە.');
          return;
        }
        r = data;
        available.clear(); packed.clear(); chosen.clear();
        for (const b of r.cartons) for (const t of b.trackings) packed.set(t,b.code);
        for (const p of r.available) if (!packed.has(p.tracking_number)) available.set(p.tracking_number,p);
        const requested = new Set(codes);
        const matched = [...requested].filter(v => available.has(v));
        // Never preselect a partial remainder after a concurrent pack.
        if (matched.length === requested.size && requested.size <= 5000) matched.forEach(v => chosen.add(v));
        intent = null;
        const saved = focusBox && r.cartons.find(b => b.id === focusBox);
        if (saved) return preview(saved, false);
        draw();
        if (reopened) msg('کارتۆن کرایەوە. ستیکەرە کۆنەکە فڕێ بدە.',true);
        else if (focusBox || requested.size !== chosen.size) msg('لیستی پارسێلەکان گۆڕاوە. پێش داخستن دووبارە بیپشکنە.');
      } catch(e) { report(e); }
      finally { busyState(false); }
    }
    function history() {
      return r.cartons.length ? '<section class="gcp-history"><h3>' + title('کارتۆنە داخراوەکان',r.cartons.length) + '</h3>'
        + r.cartons.map(b => '<div class="gcp-box"><div>' + wrapCode(b.code)
          + '<small>' + title('پارسێل لە ناو کارتۆن', b.parcel_count) + '</small></div>'
          + button('بینین و چاپکردنەوە','data-packed-id="' + esc(b.id) + '"','small') + '</div>').join('') + '</section>' : '';
    }
    function draw() {
      selectedOnly = false; shown = 36;
      const canPack = r.verified && r.editable && available.size;
      root.innerHTML = top() + status() + (canPack ?
        '<p class="gcp-hint">تراکینگ سکان بکە یان پارسێلەکان لە لیستەکە هەڵبژێرە.</p>'
        + '<form class="gcp-search" data-pack-form><input data-pack-code class="field" dir="ltr" maxlength="80" autocomplete="off" autocapitalize="characters"'
        + ' spellcheck="false" placeholder="تراکینگ یان بەشێک لە ژمارەکە" aria-label="تراکینگ یان بەشێک لە ژمارەکە">'
        + '<button class="btn" type="submit">زیادکردنی تراکینگ</button></form>'
        + '<div class="gcp-cams">' + cameraButtons('📷 کامێرای بەردەوام') + testSound + '</div>'
        + '<div class="gcp-tools"><strong data-pack-total></strong>' + button('هەمووی هەڵبژێرە','data-pack-all','ghost')
        + button('هەڵبژاردن لاببە','data-pack-clear','ghost') + '</div>'
        + '<div class="gcp-list" data-pack-list></div>'
        + '<div class="gcp-foot"><div><button type="button" data-pack-picked><strong dir="ltr" data-pack-count></strong>'
        + '<span>پارسێلی هەڵبژێردراو</span></button></div>' + button('داخستنی کارتۆن','data-pack-seal','primary') + '</div>'
        : '<p class="gcp-empty"><span>' + (!r.editable ? 'بارەکە نێردراوە. تەنها دەتوانیت ستیکەرەکە چاپ بکەیتەوە.' : !r.verified ? 'کۆدی کڕیار و چالاکبوونی ئەکاونتەکە بپشکنە.' : 'هیچ پارسێلێکی بەردەست نەماوە.') + '</span></p>')
        + history();
      root.closest('.gl-modal').scrollTop = 0;
      const input = $('[data-pack-code]');
      if (!input) return;
      scannerInput(input,v => add(v));
      input.addEventListener('input',() => { shown=36; list(); });
      $('[data-pack-form]').addEventListener('submit',e => { e.preventDefault(); add(input.value); });
      $('[data-live]')?.addEventListener('click',camera);
      $('[data-camera]')?.addEventListener('click',async () => {
        if (busy) return;
        try {
          const out = await reader().scan({codeOnly:true});
          if (out && input.isConnected) add(out.tracking,out);
        } catch(e) { beep(false); if (active()) msg(err(e)); }
      });
      list();
    }
    const normalize = v => cleanCode(v).replace(/[\u0660-\u0669\u06f0-\u06f9]/g,c=>String(c.charCodeAt(0) & 15));
    const query = () => normalize($('[data-pack-code]')?.value);
    function clearNotice() {
      const note = $('[data-pack-status]');
      if (note) note.textContent = '';
      $('[data-pack-refresh]')?.remove();
    }
    function matches() {
      const q = query();
      return [...(selectedOnly ? chosen : available.keys())].filter(code => code.includes(q));
    }
    function count() {
      $('[data-pack-count]').textContent = chosen.size + ' / ' + available.size;
      $('[data-pack-seal]').disabled = !chosen.size || chosen.size > 5000;
      $('[data-pack-clear]').disabled = !chosen.size;
      const picked = $('[data-pack-picked]');
      picked.setAttribute('aria-pressed',String(selectedOnly));
      picked.querySelector('span').textContent = selectedOnly ? 'هەموو پارسێلەکان ببینە' : chosen.size ? 'هەڵبژێردراوەکان ببینە' : 'پارسێلی هەڵبژێردراو';
      picked.disabled = !chosen.size && !selectedOnly;
      cam?.setCount(String(chosen.size));
    }
    function list() {
      const rows = matches(), all = $('[data-pack-all]');
      $('[data-pack-total]').innerHTML = title(selectedOnly ? 'پارسێلی هەڵبژێردراو' : 'پارسێلی بەردەست',rows.length);
      all.textContent = query() ? 'هەڵبژاردنی ئەنجامەکان' : 'هەمووی هەڵبژێرە';
      all.hidden = selectedOnly;
      all.disabled = !rows.length;
      $('[data-pack-list]').innerHTML = rows.slice(0,shown).map(code => {
        const p = available.get(code);
        return '<label class="gcp-row"><input type="checkbox" data-pack-check value="' + esc(code) + '"'
          + (chosen.has(code) ? ' checked' : '') + '>' + wrapCode(code)
          + '<small translate="no" dir="auto">' + esc(p.item_type || p.carrier || '') + '</small></label>';
      }).join('') + (rows.length > shown ? button('پارسێلی زیاتر پیشان بدە','data-pack-more','ghost') : '')
        + (!rows.length ? '<p class="gcp-empty">' + (query() ? 'ئەم تراکینگە لە لیستی ئەم کڕیارە و ئەم بارەدا نییە.' : 'هیچ پارسێلێکی بەردەست نەماوە.') + '</p>' : '');
      count();
    }
    function add(raw, info = {}) {
      if (!active() || busy || !$('[data-pack-code]')) return false;
      const code = normalize(raw), customer = gcKey(r.customer.gc_code);
      const different = [info?.gc, ...(info?.gcCodes || [])].some(g => g && gcKey(g) !== customer);
      const why = !code ? 'بارکۆد نەخوێندرایەوە. دووبارە سکان بکە.' : different ? 'کۆدی GC لەگەڵ کڕیارەکە ناگونجێت.' : packed.has(code) ? 'ئەم پارسێلە لە ناو کارتۆنێکدایە.'
        : !available.has(code) ? 'ئەم تراکینگە لە لیستی ئەم کڕیارە و ئەم بارەدا نییە.' : chosen.has(code) ? 'ئەم پارسێلە پێشتر هەڵبژێردراوە.' : chosen.size >= 5000 ? 'بۆ هەر کارتۆنێک لە 1 تا 5000 پارسێل هەڵبژێرە.' : '';
      const input = $('[data-pack-code]');
      input.value = '';
      if (!why) { intent = null; chosen.add(code); }
      beep(!why, different ? 'conflict' : chosen.has(code) && why ? 'duplicate' : '');
      msg(why || 'پارسێل زیاد کرا', !why, packed.get(code) || code);
      list();
      if (!m.inert && !cam) input.focus({preventScroll:true});
      return !why;
    }
    async function camera() {
      if (cam || busy || !active()) return;
      try {
        m.inert = true;
        const ctl = await reader().live({
          parcels:true, title:r.customer.gc_code + ' · ' + r.load.load_code,
          hint:uiText('تراکینگ سکان بکە یان پارسێلەکان لە لیستەکە هەڵبژێرە.'),
          onCode:add,
          onClose:() => { cam=null; m.inert=false; },
        });
        if (!active()) { ctl.stop(); return; }
        cam = ctl.el.isConnected ? ctl : null;
        if (cam) cam.setCount(String(chosen.size)); else m.inert = false;
      } catch(e) { m.inert = false; cam = null; if (active()) msg(err(e)); }
    }
    function preview(b, fresh) {
      const set = { gc_code:r.customer.gc_code, name:r.customer.name, load_code:r.load.load_code,
        origin:r.load.origin, mode:r.load.mode, item_type:'SEALED CARTON',
        stickers:[{code:b.code, carton:1, total:1, parcel_count:b.parcel_count, created_at:b.sealed_at}] };
      root.innerHTML = top() + status()
        + '<div class="gcp-sealed"><div><span>' + (fresh ? 'کارتۆن داخرا' : 'کارتۆنی داخراو') + '</span>'
        + '<strong>' + U(b.parcel_count) + ' <span>پارسێل لە ناو کارتۆن</span></strong></div>' + wrapCode(b.code) + '</div>'
        + '<div data-pack-label></div><details class="gcp-contents"><summary>ناوەڕۆکی کارتۆن</summary><ol>'
        + b.trackings.map(t => '<li>' + wrapCode(t) + '</li>').join('') + '</ol></details>'
        + '<div class="gcp-actions">' + button(r.editable && r.verified && available.size ? 'کارتۆنێکی تر' : 'کارتۆنە داخراوەکان','data-pack-new')
        + button('تەواوکردنی بەستەبەندی','data-close','primary') + '</div>'
        + (r.editable && !b.received ? '<details class="gcp-reopen"><summary>کردنەوەی کارتۆن</summary>'
          + '<p>بارکۆدە کۆنەکە هەڵدەوەشێتەوە و پارسێلەکان دەگەڕێنەوە بۆ لیستەکە.</p><div class="gcp-actions">' + button('داخراو بمێنێتەوە','data-pack-keep')
          + button('بەڵێ، بیکەرەوە','data-pack-reopen="' + esc(b.id) + '"','danger') + '</div></details>' : '');
      root.closest('.gl-modal').scrollTop = 0;
      if (!window.gcCargoStickers?.mount) { msg('چاپکەر ئامادە نییە. پەڕەکە نوێ بکەرەوە و هەمان ستیکەر چاپ بکەرەوە.'); return; }
      window.gcCargoStickers.mount($('[data-pack-label]'), set,{title:'چاپی ستیکەری کارتۆن'});
    }
    async function seal() {
      if (!active() || busy || !chosen.size || !r.editable || !r.verified) return;
      // Keep the same payload and id if the server commits but its reply is lost.
      intent ||= { load_id:r.load.id, customer_id:r.customer.id, gc_code:r.customer.gc_code,
        item_id:available.get(chosen.values().next().value).item_id, trackings:[...chosen], request_id:newSession() };
      busyState(true);
      const btn = $('[data-pack-seal]');
      btn.textContent = '…';
      try {
        const res = await kit.post('seal_carton',intent,operator);
        if (!res?.ok || !res.carton?.id || !res.carton.code || res.carton.parcel_count !== chosen.size ||
            res.carton.trackings?.length !== chosen.size || !res.carton.trackings.every(t => chosen.has(t))) throw new Error('لیستی پارسێلەکان گۆڕاوە. پێش داخستن دووبارە بیپشکنە.');
        changed = true;
        if (!active()) { if (!m.isConnected && window.gcStaffIdentity?.id === operator) kit.refreshLoad(r.load.id).catch(() => {}); return; }
        const b = res.carton;
        for (const t of b.trackings) { available.delete(t); packed.set(t,b.code); }
        chosen.clear(); intent = null;
        r.cartons.unshift(b);
        beep(true);
        preview(b,true);
      } catch(e) {
        if (active()) { beep(false); report(e); }
      } finally { btn.textContent='داخستنی کارتۆن'; busyState(false); }
    }
    async function reopen(id) {
      const box = r.cartons.find(b => b.id === id);
      if (busy || !active() || !box || !r.editable || box.received) return;
      busyState(true);
      try {
        const res = await kit.post('reopen_carton',{load_id:r.load.id,carton_id:id,code:box.code},operator);
        if (!res?.ok || typeof res.reopened !== 'boolean') throw new Error('لیستی پارسێلەکان گۆڕاوە. پێش داخستن دووبارە بیپشکنە.');
        changed = true;
        if (!active()) { if (!m.isConnected && window.gcStaffIdentity?.id === operator) kit.refreshLoad(r.load.id).catch(() => {}); return; }
        // Even if the refresh fails, never leave a retired print button on screen.
        root.innerHTML = status();
        busyState(false);
        await load([], '', true);
      } catch(e) { report(e); }
      finally { busyState(false); }
    }
    root.addEventListener('change',e => {
      const c = e.target;
      if (!active() || busy || !c.matches('[data-pack-check]') || !available.has(c.value)) return;
      if (c.checked && chosen.size >= 5000) { c.checked = false; msg('بۆ هەر کارتۆنێک لە 1 تا 5000 پارسێل هەڵبژێرە.'); return; }
      intent = null; clearNotice();
      if (c.checked) chosen.add(c.value); else chosen.delete(c.value);
      if (selectedOnly) { if (!chosen.size) selectedOnly = false; list(); } else count();
    });
    root.addEventListener('click', e => {
      const btn = e.target.closest('button');
      if (!active() || !btn || busy || btn.disabled) return;
      const d = btn.dataset;
      if ('packRefresh' in d) return load(r ? [...chosen] : initial);
      if ('packedId' in d) return load([...chosen],d.packedId);
      if ('packReopen' in d) return reopen(d.packReopen);
      if ('packNew' in d) return load([...chosen]);
      if ('packKeep' in d) { btn.closest('details').open = false; return; }
      if ('packSeal' in d) return seal();
      if ('packAll' in d) {
        const next = new Set([...chosen,...matches()]);
        if (next.size > 5000) { msg('بۆ هەر کارتۆنێک لە 1 تا 5000 پارسێل هەڵبژێرە.'); return; }
        next.forEach(t=>chosen.add(t)); intent = null; clearNotice();
      } else if ('packClear' in d) { chosen.clear(); intent = null; selectedOnly = false; clearNotice(); }
      else if ('packMore' in d) shown += 60;
      else if ('packPicked' in d) {
        selectedOnly = !selectedOnly;
        $('[data-pack-code]').value = ''; shown = 36; $('[data-pack-list]').scrollTop = 0;
      } else return;
      list();
    });
    await load(initial);
  }

  // What a read code is: a courier parcel number (with its carrier), or another barcode to skip.
  function parcelCode(raw, format, typed) {
    const LR = reader();
    const code = LR?.cleanTracking ? LR.cleanTracking(raw) : cleanCode(raw);
    if (!code) return { code: '' };
    if (/^GC-?\d+$/.test(code)) return { code: '' };
    if (LR?.parseSticker?.(code) || LR?.internalCode?.(code)) return { code, skip: 'sticker' };
    if (LR?.joinedWaybills?.(code)) return { code: '' };
    // A reader that failed to load cannot vouch for a barcode.
    if (!LR?.carrierOf) return typed ? { code, carrier: '' } : { code, skip: 'unknown' };
    const carrier = LR.carrierOf(code, '');
    if (typed) return { code, carrier };                         // typed by hand on purpose
    if (LR.isShopOrder?.(code)) return { code, skip: 'order' };
    if (LR.retailFormat?.(format) || /^(?:ean|upc)/.test(String(format || ''))) return { code, skip: 'product' };
    return carrier ? { code, carrier } : { code, skip: 'unknown' };
  }

  const whoHtml = (c) => c ? (c.gc_code ? ltr(c.gc_code) + ' ' : '') + '<b translate="no" dir="auto">' + esc(c.name || '') + '</b>' : '';

  function renderScanResults({ m, actor, load, sums, perLine, photographed, notes, unread, retry = null, again, lines = null }) {
    const kit = K(), R = kit.routeOf(load);
    const summaryEl = m.querySelector('[data-summary]');
    const current = () => m.isConnected && window.gcStaffIdentity?.id === actor;
    if (!current()) return;
    summaryEl.hidden = false;
    const blocks = [...perLine.keys()].map((id) => {
      const x = sums.get(id) || { error: 'هێشتا نەنێردراوە', item: lines?.get(id) };
      if (x.review) return '<div class="gl-dup gcb-unsent" role="alert" data-summary-issue>' + ltr(x.item?.gc_code || '') + ' <span>'
        + (x.error === 'missing' ? 'ڕیزی بارەکە نەدۆزرایەوە. کورتەکە بپشکنە.' : 'ژمارەی پارسێلەکان لەگەڵ کورتەکە ناگونجێت.')
        + '</span> <button type="button" class="btn small-btn" data-resend="' + esc(id) + '">ناردنەوەی کورتە</button></div>';
      if (x.error) return '<div class="gl-dup gcb-unsent" role="alert">✕ کورتەی ' + esc(x.item?.gc_code || x.item?.customer_label || '') + ' نەنێردرا: ' + esc(x.error)
        + ' <button type="button" class="btn small-btn" data-resend="' + esc(id) + '">↻ دووبارە ناردن</button></div>';
      const c = x.customer, it = x.item || {};
      const numbers = [...perLine.get(id)];
      const message = window.gcCargoPhotos?.listText(x.whatsapp_text, numbers.map(tracking => ({ tracking }))) || x.whatsapp_text;
      const photoCount = numbers.filter(code => photographed.has(code)).length;
      const cartons = Number(it.boxes || 0) + Number(it.shared_cartons || 0);
      const total = [cartons && num(cartons, 0) + ' کارتۆن', Number(it.pieces) && num(it.pieces, 0) + ' دانە'].filter(Boolean);
      return '<div class="gl-done gcb-done"><div class="gl-done-head">✅ ' + U(num(x.parcels, 0)) + ' پارسێل تۆمارکرا · ' + (c ? whoHtml(c) : esc(it.customer_label || '')) + '</div>'
        + '<div class="muted">' + esc(it.item_type || '') + (total.length ? ' · کۆی ئەم جۆرە لەم بارەدا · ' + esc(total.join(' · ')) : '')
        + (x.notification?.queued ? ' · پوختەکە لە پۆرتاڵی کڕیار تۆمار کرا' : (c && !c.has_account ? ' · هەژماری پۆرتاڵی نییە' : '')) + '</div>'
        + (it.gc_code && it.directory_customer_id && x.parcels ? '<button type="button" class="btn gcp-shortcut" data-pack-line="' + esc(id) + '"><span>خستنە ناو کارتۆن</span> ' + U(x.parcels) + '</button>' : '')
        + (x.prealerts_waiting ? '<div class="gl-pre">📦 ' + U(x.prealerts_waiting) + ' تراکینگی پێشوەختەی ئەم کڕیارە هێشتا نەگەیشتوون.</div>' : '')
        + (x.whatsapp_text ? '<div class="gl-wa">' + kit.waHtml(message) + '</div>'
          + '<div class="actions"><button type="button" class="btn' + (R.origin === 'dubai' ? '' : ' primary') + '" data-share="' + esc(id) + '">ناردن بۆ واتسەپ' + (photoCount ? ' (' + photoCount + ' وێنە)' : '') + '</button><button type="button" class="btn" data-copy="' + esc(id) + '">کۆپی نووسین</button></div>' : '')
        + '</div>';
    });
    summaryEl.innerHTML = blocks.join('') + (notes.length ? '<div class="gco-warn">' + notes.join('<br>') + '</div>' : '')
      + unread
      + '<div class="modal-foot"><button type="button" class="btn primary" data-again>📦 کڕیارێکی تر</button><button type="button" class="btn" data-close>داخستن</button></div>';
    summaryEl.querySelectorAll('[data-pack-line]').forEach(b => b.addEventListener('click',() => {
      if (!current()) return;
      const id = b.dataset.packLine;
      openPacking(id,[...perLine.get(id)]).catch(bad);
    }));
    summaryEl.querySelectorAll('[data-resend]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true; b.textContent = 'ناردن…';
      if (current() && retry) await retry(b.dataset.resend);
    }));
    summaryEl.querySelectorAll('[data-share]').forEach((b) => b.addEventListener('click', async () => {
      if (!current()) return;
      const x = sums.get(b.dataset.share); if (!x?.whatsapp_text) return;
      const numbers = [...perLine.get(b.dataset.share)];
      const selected = new Set(numbers.filter(n => photographed.has(n)));
      const message = window.gcCargoPhotos?.listText(x.whatsapp_text, numbers.map(tracking => ({ tracking }))) || x.whatsapp_text;
      if (selected.size && window.gcCargoPhotos) {
        return window.gcCargoPhotos.share({ actor, source:x, item:x.item, customer:x.customer, text:message,
          stage:'origin', origin:R.origin, select:selected });
      }
      if (!(await kit.shareFiles([], message)) && current()) window.open(kit.waLink(x.customer?.whatsapp_phone, message), '_blank', 'noopener');
    }));
    summaryEl.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', () => {
      if (!current()) return;
      const x = sums.get(b.dataset.copy);
      if (x?.whatsapp_text) kit.copy(window.gcCargoPhotos?.listText(x.whatsapp_text,
        [...perLine.get(b.dataset.copy)].map(tracking => ({ tracking }))) || x.whatsapp_text);
    }));
    summaryEl.querySelector('[data-again]').addEventListener('click', () => { if (current()) again(); });
    const next = summaryEl.querySelector('[data-resend]') || summaryEl.querySelector('[data-again]');
    next.focus({ preventScroll: true });
    if (R.origin === 'dubai') m.querySelector('.gl-modal-body').scrollTop = 0;
  }

  const scanText = (ku, ar, en) => ({ ar, en })[window.GCLocale?.lang] || ku;
  const startDubaiLabel = () => scanText('دەستپێکردنی سکانی دوبەی','بدء مسح دبي','Start Dubai scan');
  async function startDubai() {
    const kit=K(), actor=window.gcStaffIdentity?.id, state=kit.state;
    if (!actor || !state.can?.origins?.includes('dubai')) return;
    const choices=state.loads.filter(l=>l.origin==='dubai' && l.status==='receiving' && !l.registered_in_erbil);
    if (choices.length===1) return bulkReceive(choices[0]);
    const msg=choices.length ? scanText('بۆ کام بار سکان دەکەیت؟','لأي شحنة تريد المسح؟','Choose a receiving load') :
      scanText('لە دوبەی هیچ بارێک ئێستا کاڵا وەرناگرێت. لە بەشی بارەکان بارێکی نوێ بکەرەوە.',
        'لا توجد شحنة مفتوحة للاستلام في دبي. افتح شحنة جديدة من قسم الشحنات.',
        'No Dubai load is receiving goods. Open a new load from Cargo.');
    const m=kit.modal(startDubaiLabel(),'<div class="gcb-choices"><b translate="no">'+msg+'</b>'+
      choices.map((l,i)=>'<button type="button" class="btn" data-dubai-load="'+i+'"><strong>'+ltr(l.load_code)+
        '</strong> · '+esc(kit.MODE[l.mode]?.[3] || l.mode)+'</button>').join('')+'</div>');
    m.querySelectorAll('[data-dubai-load]').forEach(b=>b.onclick=()=>{
      if (m.isConnected && actor===window.gcStaffIdentity?.id) bulkReceive(choices[Number(b.dataset.dubaiLoad)]).catch(bad);
    });
  }
  const reviewTitle = () => scanText('پشکنینی کۆتایی', 'المراجعة النهائية', 'Final review');
  const laterLabel = () => scanText('پاشەکەوتکردن بۆ دواتر', 'حفظ لوقت لاحق', 'Save for later');
  const checkAgain = () => scanText('پشکنینەوە', 'إعادة المراجعة', 'Review again');
  const pendingNote = () => scanText('بۆ بەردەوامبوون لەم ئامێرە «سکانە چاوەڕوانەکان» بکەرەوە.',
    'للمتابعة افتح «المسحات المعلّقة» على هذا الجهاز.', 'Resume from Pending scans on this device.');
  // UUIDv8 application tag matches cargo-loads. Older open tabs cannot
  // accidentally confirm one of these scans via the legacy summary action.
  function reviewSession() {
    const id = newSession();
    return id.slice(0,14) + '8dba' + id.slice(18);
  }

  // The same component handles both the current scanner and an encrypted draft
  // reopened after a reload. The review can never enqueue a receive operation.
  function reviewDubai({ m, actor, session, rows, stats, acknowledge, edit = null, again, changed = null, durable, unread = '' }) {
    const kit = K(), t = scanText;
    const groups = new Map(), replies = new Map(), previews = new Map(), photographed = new Set();
    for (const {item,form,dubai} of rows) {
      if (!groups.has(item)) groups.set(item, { item_id:item, session, load_id:form.load_id, item_type:form.item_type,
        gc_code:form.gc_code || null, customer_label:form.customer_label || null, directory_customer_id:dubai.directoryId || null, trackings:[] });
      groups.get(item).trackings.push(form.tracking_number);
      if (dubai.photographed) photographed.add(form.tracking_number);
    }
    const perLine = new Map([...groups].map(([id,g])=>[id,g.trackings]));
    const title = m.querySelector('#glModalTitle');
    const oldTitle = title.innerHTML;
    const host = document.createElement('div');
    host.className = 'gcb-review';
    host.dataset.dubaiReview = '';
    host.setAttribute('translate','no');
    host.tabIndex = -1;
    m.querySelector('[data-summary]').before(host);
    const active = () => host.isConnected && actor && actor === window.gcStaffIdentity?.id;
    let busy = '', attempted = false, error = '', writing = Promise.resolve();
    let end;
    const done = new Promise(resolve=>{end=resolve;});
    const observer = new MutationObserver(() => { if (!m.isConnected) finish(); });
    observer.observe(document.body, {childList:true});
    function finish() {
      observer.disconnect();
      window.removeEventListener('gc:languagechange', paint);
      host.remove();
      title.removeAttribute('translate');
      title.innerHTML = oldTitle;
      // Do not release the journal lock ahead of a confirmed summary write.
      end(writing);
    }
    function top() {
      if (!active()) return;
      host.focus({preventScroll:true});
      m.querySelector('.gl-modal-body').scrollTop = 0;
      m.querySelector('.gl-modal').scrollTop = 0;
    }
    function matches(x,g) {
      const row=x?.item, c=x?.customer, load=x?.load;
      const same = g.gc_code ? row?.gc_code===g.gc_code && c?.gc_code===g.gc_code &&
        c.id && c.id===row.directory_customer_id && (!g.directory_customer_id || c.id===g.directory_customer_id) &&
        typeof c.has_account==='boolean' : !row?.gc_code && !row?.directory_customer_id && !c && g.customer_label &&
          row?.customer_label?.trim().toUpperCase()===g.customer_label.trim().toUpperCase();
      const unique=new Set(g.trackings);
      const photos=new Set(Array.isArray(x?.photo_trackings) ? x.photo_trackings : []);
      return x?.ok===true && same && row?.id===g.item_id && row.updated_at && row.load_id===g.load_id &&
        load?.id===g.load_id && load.origin==='dubai' && load.status==='receiving' &&
        /^[0-9a-f]{64}$/.test(x.review_key) && [row.boxes,row.pieces].every(n=>Number.isSafeInteger(n) && n>=0) &&
        unique.size===g.trackings.length && x.parcels===unique.size && Array.isArray(x.photo_trackings) &&
        photos.size===x.photo_trackings.length && [...photos].every(code=>unique.has(code)) &&
        g.trackings.every(code=>photos.has(code)===photographed.has(code));
    }
    // Only mount one small page of labels, including on thousand-photo scans.
    const pageSize=20;
    function showCodes(details, page=0) {
      const id=details.closest('[data-review-line]').dataset.reviewLine;
      const query=details.querySelector('[data-review-find]')?.value.trim().toUpperCase() || '';
      const codes=groups.get(id).trackings.filter(n=>n.includes(query));
      const start=page*pageSize;
      const view=t('وێنە ببینە','عرض الصورة','View photo');
      const list=details.querySelector('ol');
      list.innerHTML=codes.slice(start,start+pageSize).map(code=>{
        const photo=photographed.has(code);
        const image=photo && previews.has(id) && !busy && !error && window.gcCargoPhotos?.panel;
        return '<li>'+ltr(code)+(image ? '<button type="button" class="btn" data-review-image="'+esc(code)+
          '" aria-label="'+view+' '+esc(code)+'">'+view+'</button>' :
          '<span>'+(photo ? t('وێنە هەیە','مع صورة','Photo') : t('بێ وێنە','بلا صورة','No photo'))+'</span>')+'</li>';
      }).join('') || '<li>'+t('ئەم تراکە نەدۆزرایەوە','لم يتم العثور على الرقم','No matching number')+'</li>';
      list.scrollTop=0;
      const nav=details.querySelector('.gcb-check-pages');
      nav.innerHTML=codes.length<=pageSize ? '' : '<button type="button" class="btn" data-review-page="'+(page-1)+'"'+
        (page ? '' : ' disabled')+'>'+t('پێشوو','السابق','Previous')+'</button><bdi dir="ltr">'+(start+1)+'–'+
        Math.min(codes.length,start+pageSize)+' / '+codes.length+'</bdi><button type="button" class="btn" data-review-page="'+
        (page+1)+'"'+(start+pageSize>=codes.length ? ' disabled':'')+'>'+t('دواتر','التالي','Next')+'</button>';
    }
    host.addEventListener('toggle', e=>{
      if (e.target.matches('[data-review-codes]') && e.target.open) showCodes(e.target);
    },true);
    host.addEventListener('input', e=>{
      if (e.target.matches('[data-review-find]')) showCodes(e.target.closest('details'));
    });
    async function viewLabel(id,code) {
      const g=groups.get(id), x=previews.get(id);
      if (!x || !g?.trackings.includes(code) || !x.photo_trackings.includes(code) || error || busy) return;
      const panel=window.gcCargoPhotos?.panel?.(actor,code,
        '<div class="gcb-proof"><strong>'+ (x.customer ? whoHtml(x.customer) : esc(x.item.customer_label))+
        '</strong><p role="status">'+t('وێنەکە دەکرێتەوە…','جارٍ فتح الصورة…','Opening photo…')+'</p></div>');
      if (!panel) return;
      const valid=()=>panel.current() && active() && previews.get(id)===x;
      const status=panel.wrap.querySelector('[role="status"]');
      const failed=()=>{
        if (valid()) status.textContent=t('وێنەکە نەکرایەوە. بگەڕێوە و دووبارە هەوڵ بدەرەوە.',
          'تعذّر فتح الصورة. ارجع وحاول مجددًا.', 'Could not open photo. Go back and try again.');
      };
      try {
        const file=await kit.post('review_receive',{...g,review_key:x.review_key,photo_tracking:code},actor);
        if (!valid()) return;
        if (file?.ok!==true || file.review_key!==x.review_key || file.item_id!==id ||
            file.photo_tracking!==code || new URL(file.photo_url).protocol!=='https:') throw Error('photo');
        const image=new Image();
        image.alt=code;
        image.referrerPolicy='no-referrer';
        image.onload=()=>{ if (valid()) status.replaceWith(image); };
        image.onerror=failed;
        image.src=file.photo_url;
      } catch (e) {
        if (!valid()) return;
        if (problem(e,'read')==='changed') {
          panel.close(); error='changed'; previews.clear(); paint(); top();
        } else failed();
      }
    }
    function card(id, x) {
      const row=x.item, customer=x.customer, load=x.load;
      const codes=groups.get(id).trackings;
      const approved=replies.has(id);
      const name=customer ? whoHtml(customer) : '<bdi>'+esc(row.customer_label)+'</bdi>';
      const split=!approved && !attempted && window.gcCargoPhotos?.splitButton?.(row,load);
      const search=t('گەڕان بە تراک نەمبەر','ابحث برقم التتبع','Find tracking number');
      const status=approved ? (x.notification?.queued ? t('پوختەکە لە پۆرتاڵ تۆمار کرا','حُفظ الملخص في البوابة','Portal notice saved') :
        t('پشتڕاست کرایەوە','تم التأكيد','Confirmed')) :
        customer?.has_account ? t('دوای پشتڕاستکردنەوە، پوختەکە بۆ پۆرتاڵی ئەم کڕیارە دەنێردرێت.',
          'بعد التأكيد يُرسل الملخص إلى بوابة هذا العميل.', 'Confirmation sends a summary to this customer’s portal.') :
          t('هەژماری پۆرتاڵی نییە. تەنها تۆمارەکە پشتڕاست دەکرێتەوە.',
            'لا يوجد حساب في البوابة. سيتم تأكيد السجل فقط.', 'No portal account. Confirmation only records the review.');
      return '<article class="gcb-check-card" data-review-line="'+esc(id)+'"><header><strong>'+name+'</strong><small>'+
        t('بار','شحنة','Load')+' '+ltr(load.load_code)+' · <bdi>'+esc(row.item_type)+'</bdi></small></header>'+
        '<div class="gcb-check-status'+(customer?.has_account ? ' linked' : '')+'">'+status+'</div>'+
        '<details data-review-codes><summary>'+t('تراک نەمبەرەکان','أرقام التتبع','Tracking numbers')+' · '+U(codes.length)+' <span>'+
        t('وێنە','صور','Photos')+' '+U(x.photo_trackings.length)+'</span></summary>'+
        (codes.length>pageSize ? '<input class="field" data-review-find type="search" autocomplete="off" dir="auto" placeholder="'+search+'" aria-label="'+search+'">' : '')+
        '<ol></ol><div class="gcb-check-pages"></div></details>'+
        '<div class="gcb-check-totals"><span>'+t('کۆی ئەم جۆرە کاڵایە لەم بارەدا','إجمالي هذا النوع في الشحنة','This goods type in the entire load')+
        '</span><strong><bdi data-review-boxes dir="ltr">'+(row.boxes+Number(row.shared_cartons || 0))+'</bdi> '+t('بۆکس','صناديق','boxes')+
        ' · <bdi data-review-pieces dir="ltr">'+row.pieces+'</bdi> '+t('پارچە','قطع','pieces')+'</strong>'+(split || '')+'</div></article>';
    }
    function paint() {
      if (!active()) return;
      title.setAttribute('translate','no');
      title.textContent=reviewTitle();
      const metric = (key,label,n) => '<div><strong dir="ltr" data-review-'+key+'>'+n+'</strong><span>'+label+'</span></div>';
      const checking=busy==='read', sending=busy==='send';
      const verified=!busy && !error && groups.size && [...groups.keys()].every(id=>replies.has(id) || previews.has(id));
      const linked=[...previews.values()].filter(x=>x.customer?.has_account).length;
      const detail=[...groups.keys()].map(id=>{
        const x=replies.get(id) || previews.get(id);
        return x ? card(id,x) : '';
      }).join('');
      const issue=error==='changed' ? t('زانیاریی بار، کڕیار، وێنە یان تراک نەمبەرەکان ناگونجێن. دووبارە بیپشکنە.',
        'تغيّرت الشحنة أو العميل أو الصور أو أرقام التتبع. راجعها مجددًا.', 'Load, customer, photos or tracking numbers changed. Review them again.') :
        error==='send' ? t('ئەنجامی ناردن پشتڕاست نەکرایەوە. پێش هەوڵدانەوە دووبارە بیپشکنە.',
          'تعذر تأكيد الإرسال. راجع مجددًا قبل المحاولة.', 'Sending was not confirmed. Review again before retrying.') :
        t('نەتوانرا لە سێرڤەر بپشکنرێت. پەیوەندیی ئینتەرنێت بپشکنە و دووبارە هەوڵ بدەرەوە.',
          'تعذرت المراجعة مع الخادم. تحقق من الاتصال وأعد المحاولة.', 'Could not verify with the server. Check your connection and retry.');
      const waiting=checking ? t('پشکنین لەگەڵ سێرڤەر…','جارٍ التحقق مع الخادم…','Checking with the server…') :
        t('پشتڕاست دەکرێتەوە…','جارٍ التأكيد…','Confirming…');
      const sendText=linked ? t('پشتڕاستکردنەوە و ناردن','تأكيد وإرسال','Confirm and send') :
        t('پشتڕاستکردنەوە','تأكيد السجل','Confirm receipt');
      const d=stats.duplicates || 0;
      const blocked=stats.omitted || 0;
      host.innerHTML='<div class="gcb-check-head">'+t('ئەم جارەی سکان','جلسة المسح الحالية','This scan')+'</div>'+
        '<div class="gcb-check-numbers">'+metric('parcels',t('تۆمارکراو','المسجل','Registered'),rows.length)+
        metric('photos',t('وێنە','صور','Photos'),photographed.size)+
        metric('trackings',t('تراکی جیاواز','تتبع فريد','Unique codes'),new Set(rows.map(r=>r.form.tracking_number)).size)+
        metric('duplicates',t('دووبارە','مكرر','Duplicates'),d)+'</div>'+
        (d || blocked ? '<div class="gcb-check-alert">'+t('لە ژمارەی تۆمارکراودا نەژمێردراون','مستبعد من العدد المسجل','Excluded from registered count')+
          ' · '+U(d)+' '+t('دووبارە','مكرر','duplicates')+' · '+U(blocked)+' '+t('تۆمارنەکراو','غير مسجل','unregistered')+'</div>' : '')+
        (groups.size>1 ? '<div class="gcb-check-alert">'+t('چەند کڕیارێک هەن. هەر کڕیارێک تەنها پوختەی خۆی وەردەگرێت.',
          'يوجد أكثر من عميل. يستلم كل عميل ملخصه فقط.', 'Multiple customers. Each receives only their own summary.')+'</div>' : '')+
        (error ? '<div class="gcb-check-alert" role="alert" data-review-issue>'+issue+'</div>' : '')+
        (busy ? '<p role="status">'+waiting+'</p>' : '')+detail+unread+
        '<div class="gcb-review-actions">'+(error ? '<button class="btn primary" type="button" data-review-reload>'+checkAgain()+'</button>' :
          '<button class="btn primary" type="button" data-confirm-review'+(verified?'':' disabled')+'>'+(busy?waiting:sendText)+'</button>')+
        (edit && !attempted ? '<button class="btn" type="button" data-review-edit>'+t('گەڕانەوە بۆ سکان','العودة للمسح','Back to scan')+'</button>' : '')+
        '<button class="btn" type="button" data-save-review'+(sending || !durable() ? ' disabled' : '')+'>'+laterLabel()+'</button></div>'+
        '<small class="gcb-later-note">'+(durable() ? pendingNote() :
          t('پاشەکەوتکردن لەم ئامێرە بەردەست نییە. پێش پشتڕاستکردنەوە پەڕەکە دامەخە.',
            'لا يمكن الحفظ على الجهاز. أبق الصفحة مفتوحة حتى التأكيد.', 'Device storage unavailable. Keep this page open until you confirm.'))+'</small>';
      host.querySelectorAll('[data-split-line]').forEach(b=>{b.disabled=Boolean(busy || error);});
      host.setAttribute('aria-busy',String(Boolean(busy)));
    }
    function problem(e, fallback) {
      return e?.body?.code==='scan_changed' || [404,409].includes(e?.status) ? 'changed' : fallback;
    }
    async function read() {
      if (busy || !active()) return;
      error=''; busy='read'; previews.clear(); paint();
      try {
        if (navigator.onLine===false) throw Error('offline');
        if (!groups.size || groups.size>rows.length || new Set(rows.map(r=>r.form.tracking_number)).size!==rows.length) {
          error='changed'; return;
        }
        for (const [id,g] of groups) {
          if (!active()) return;
          if (replies.has(id)) continue;
          const reply=await kit.post('review_receive',g,actor);
          if (!active()) return;
          if (!matches(reply,g)) { error='changed'; return; }
          previews.set(id,reply);
          changed?.(reply.item);
        }
      } catch(e) { error=problem(e,'read'); }
      finally { busy=''; paint(); }
    }
    async function approve() {
      if (busy || error || !active() || !previews.size || previews.size+replies.size!==groups.size) return;
      busy='send'; attempted=true; paint();
      const dismiss=m.querySelector('.modal-head [data-close]');
      if (dismiss) dismiss.disabled=true;
      try {
        for (const [id,g] of groups) {
          if (!active()) return;
          if (replies.has(id)) continue;
          const preview=previews.get(id);
          const reply=await kit.post('receive_summary',{ ...g, review_key:preview.review_key },actor);
          if (!matches(reply,g) || reply.review_key!==preview.review_key ||
              Boolean(preview.customer?.has_account)!==reply.notification?.queued) {
            error='send'; return;
          }
          replies.set(id,reply);
          previews.delete(id);
          // A confirmed portal notice cannot be undone by a local storage
          // error. Never ask staff to send it again to clear the queue.
          try { await acknowledge(id); }
          catch {
            if (active()) kit.toast(t('پشتڕاست کرایەوە. نەکرا لە ڕیزی ئامێر لاببرێت. دووبارە مەینێرە.',
              'تم التأكيد وتعذرت إزالة السجل من قائمة الجهاز. لا تعد الإرسال.',
              'Confirmed. Could not clear the device queue. Do not resend.'),'bad');
          }
        }
      } catch(e) { error=problem(e,'send'); }
      finally {
        busy='';
        if (dismiss) dismiss.disabled=false;
        if (active() && replies.size===groups.size) {
          const load=replies.values().next().value.load;
          finish();
          refreshLoad(load.id);
          renderScanResults({m,actor,load,sums:replies,perLine,photographed,notes:[],unread,again:()=>again(load)});
        } else if (active()) {
          if (error==='changed' && !replies.size) attempted=false;
          previews.clear();
          paint(); top();
        }
      }
    }
    host.addEventListener('click', e=>{
      const b=e.target.closest('button');
      if (!b || b.disabled || !active() || m.querySelector('.gl-modal-body').hidden) return;
      if (b.hasAttribute('data-review-page')) { showCodes(b.closest('details'),Number(b.dataset.reviewPage)); return; }
      if (b.hasAttribute('data-review-image')) {
        void viewLabel(b.closest('[data-review-line]').dataset.reviewLine,b.dataset.reviewImage); return;
      }
      if (b.hasAttribute('data-save-review') && busy!=='send' && durable()) { kit.closeModal(); return; }
      if (b.hasAttribute('data-review-edit') && !attempted && edit) { finish(); edit(); return; }
      if (busy) return;
      if (b.hasAttribute('data-review-reload')) { void read(); return; }
      if (b.hasAttribute('data-confirm-review')) { writing=approve(); return; }
      const selected=previews.get(b.dataset.splitLine);
      if (selected && !attempted && !error) window.gcCargoPhotos?.split({
        actor, item:selected.item, load:selected.load, done:read, uncertain:read,
      });
    });
    window.addEventListener('gc:languagechange', paint);
    void read(); top();
    return done;
  }

  function unreadCodes(rows) {
    const flagged=rows.filter(r=>UNREAD[r.dubai?.unread]);
    if (!flagged.length) return '';
    return '<details class="gcb-list" data-list="unread"><summary>'+U(flagged.length)+' '+
      esc(uiText('پارسێل تۆمارکران، بەڵام کۆدی سەر لیبڵەکەیان نەخوێندرایەوە'))+'</summary>'+
      flagged.map(r=>'<div class="gcb-row"><span>'+ltr(r.form.tracking_number)+'</span><small>'+
        esc(uiText(UNREAD[r.dubai.unread]))+'</small></div>').join('')+'</details>';
  }

  function resumeDubai(rows, acknowledge) {
    const {owner:actor, session, form} = rows[0];
    if (actor!==window.gcStaffIdentity?.id) return;
    const m=K().modal(reviewTitle(),'<div data-summary hidden></div>',{wide:true});
    // A draft may be the very first cargo screen after signing in. Refresh
    // permissions and open loads before starting a different customer.
    async function again(load) {
      if (actor!==window.gcStaffIdentity?.id || !m.isConnected) return;
      K().closeModal();
      const opened=await window.gcStaffLoadTab('loads-dubai',true);
      if (!opened || actor!==window.gcStaffIdentity?.id || K().view()?.dataset.gcView!=='loads-dubai') return;
      const current=K().state.loads.find(l=>l.id===load.id && l.origin==='dubai' && !l.registered_in_erbil);
      if (current) await bulkReceive(current,{type:form.item_type});
    }
    const stats=rows.find(r=>r.stats)?.stats || {};
    return reviewDubai({m,actor,session,rows,acknowledge,durable:()=>true,stats,
      unread:unreadCodes(rows),again:load=>again(load).catch(bad)});
  }

  async function bulkReceive(load, preset = {}) {
    const kit = K();
    if (!load) return;
    const R = kit.routeOf(load), place = kit.oName(R.origin);
    const operator = window.gcStaffIdentity?.id;
    const dubai = R.origin === 'dubai';
    if (!window.gcCargoPhotos?.snapshots) await kit.ensurePhotos?.();
    if (operator !== window.gcStaffIdentity?.id) return;
    if (!(kit.state.can?.origins || []).includes(R.origin)) { kit.toast('وەرگرتنی کاڵا لە ' + place + ' تەنها بۆ کارمەندانی کۆگای ' + place + 'یە.', 'bad'); return; }
    if (load.status !== 'receiving') { kit.toast('ئەم بارە ئێستا کاڵا وەرناگرێت؛ بارێکی نوێ بکەرەوە.', 'bad'); return; }
    if (liveReady() || photoReady()) reader()?.prepare?.({ print: true });
    const types = typeof kit.typesFor === 'function' ? kit.typesFor(R.origin, R.mode) : Promise.resolve([]);
    let unit = 'piece';
    // A Dubai waybill defaults to one piece even on a shared phone
    // previously used to scan whole cartons. A deliberate choice still wins.
    try { if (R.origin !== 'dubai' && localStorage.getItem(UNIT_KEY) === 'box') unit = 'box'; } catch { /* private mode */ }
    if (R.origin !== 'dubai' && (preset.unit === 'box' || preset.unit === 'piece')) unit = preset.unit;
    const m = kit.modal('📦 سکانی بەردەوام · بار ' + ltr(load.load_code) + ' · ' + esc(place),
      '<div class="gcb' + (dubai ? ' gcb-dubai' : '') + '" data-gcb>'
      + (dubai ? '<div class="gcb-customer" data-current-customer hidden></div>' : '')
      + '<section class="gcb-setup" aria-label="کڕیار و جۆر">'
      + '<label class="gl-check gl-named"><input type="checkbox" data-nocode aria-controls="gcbLabel"' + (preset.nocode ? ' checked' : '') + '> کڕیاری بێ کۆد (کۆمپانیا یان ناوی دیکە)</label>'
      + '<div class="form-field"><label for="gcbGc">کۆدی کڕیار (GC) · هەموو پارسێلەکان بۆ ئەم کڕیارەن</label><div class="gco-inline">'
      + '<input id="gcbGc" class="field gl-big" dir="ltr" autocomplete="off" placeholder="GC-1234" maxlength="34" value="' + esc(preset.gc || '') + '">'
      + (photoReady() ? '<button type="button" class="btn" data-label-photo>📸 لیبڵی یەکەم</button>' : '') + '</div></div>'
      + '<div class="gl-customer" data-customer aria-live="polite"><span class="muted">کۆدی کڕیار بنووسە، یان وێنەی لیبڵی یەکەم پارسێل بگرە.</span></div>'
      + '<div class="form-field" data-label-wrap' + (preset.nocode ? '' : ' hidden') + '><label for="gcbLabel">ناوی کڕیار</label><input id="gcbLabel" class="field" dir="auto" autocomplete="off" maxlength="120" value="' + esc(preset.label || '') + '"></div>'
      + '<div class="gcb-grid">'
      + '<div class="form-field"><label for="gcbType">جۆری کاڵا</label><input id="gcbType" class="field" list="gcbTypes" dir="ltr" maxlength="40" value="' + esc(preset.type || '') + '" aria-busy="true"><datalist id="gcbTypes"></datalist></div>'
      + '<fieldset class="gcb-unit"><legend>هەر پارسێلێک دەژمێردرێت بە</legend>'
      + '<label><input type="radio" name="gcbUnit" value="piece"' + (unit === 'piece' ? ' checked' : '') + '> 1 پارچە</label>'
      + '<label><input type="radio" name="gcbUnit" value="box"' + (unit === 'box' ? ' checked' : '') + '> 1 بۆکس</label></fieldset>'
      + '<div class="form-field"><label for="gcbDate">بەرواری وەرگرتن</label><input id="gcbDate" class="field" type="date" value="' + esc(preset.date || kit.today()) + '"></div>'
      + '</div></section>'
      + '<div class="gcp-auto" data-bulk-setting>'
      + '<label class="gl-check"><input type="checkbox" data-bulk-photo checked> سکان و وێنەی خۆکار · تا 1000 وێنە</label>'
      + '<small data-bulk-hint></small></div>'
      + '<form class="gco-scan-row" data-scan-form novalidate><label class="sr-only" for="gcbCode">ژمارەی پارسێل</label>'
      + '<input id="gcbCode" class="field gl-big" data-code dir="ltr" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go" placeholder="بارکۆدی پارسێل سکان بکە…">'
      + '<button class="btn" type="submit">تۆمار</button>'
      + (liveReady() ? '<button type="button" class="btn primary gco-cam gcb-live" data-live>📷 کامێرای بەردەوام</button>' : '') + '</form>'
      + '<p class="muted gco-hint" data-gc-hint>بارکۆد و کۆدی GC لە هەمان کاتدا پیشان بدە. ئەگەر کۆدی کڕیارێکی تر دیار بێت، پێش تۆمارکردن دەپرسێت. بۆ لیبڵی نەخوێندراو تەنها یەک جار دەپرسێت.</p>'
      + '<div class="gcb-board" data-board><div class="gcb-total"><strong data-count>0</strong><span>پارسێل تۆمارکرا</span></div><div class="gcb-stats" data-stats></div></div>'
      + testSound
      + '<div class="gco-queue" data-queue hidden></div>'
      + '<div data-result aria-live="polite"></div>'
      + '<div class="gcp-film" data-snapshots hidden></div>'
      + '<div class="gcb-lists" data-lists></div>'
      + '<div class="gco-log-wrap" hidden data-log-wrap><h4>پارسێلە تۆمارکراوەکان <span class="muted" data-log-count></span></h4><ol class="gco-log" data-log></ol></div>'
      + '<div data-bulk-split hidden></div>'
      + '<div class="modal-foot"><button type="button" class="btn primary" data-finish>✓ تەواو · ناردنی کورتە بۆ کڕیار</button>'
      + (dubai ? '<button type="button" class="btn" data-save-scan translate="no" hidden>'+laterLabel()+'</button>' : '')
      + '<button type="button" class="btn" data-close>داخستن</button></div>'
      + '</div><div data-summary hidden></div>', { wide: true });

    const $ = (s) => m.querySelector(s);
    bindSound(m);
    const gc = $('#gcbGc'), who = $('[data-customer]'), nocodeBox = $('[data-nocode]'), labelIn = $('#gcbLabel'), typeIn = $('#gcbType'), dateIn = $('#gcbDate');
    const input = $('[data-code]'), result = $('[data-result]'), qEl = $('[data-queue]'), lists = $('[data-lists]');
    const log = $('[data-log]'), logWrap = $('[data-log-wrap]'), countEl = $('[data-count]'), stats = $('[data-stats]');
    const finishBtn = $('[data-finish]'), bulkEl = $('[data-gcb]'), summaryEl = $('[data-summary]');

    let customer = null, lookupSeq = 0, timer = 0, started = false, running = false, cam = null, finished = false, closed = false, count = 0;
    let fixed = null;            // { owner, type, unit, date }: set with the first parcel; every parcel is sent with these
    const session = dubai ? reviewSession() : newSession();
    const reviewRows = [], repeats = new Set();
    let reviewing, approved = 0, omitted = 0;
    const scanStats = () => ({ duplicates:new Set([...repeats, ...dup.keys()]).size, omitted:omitted + refused.size });
    const journal = window.gcScanJournal?.start(session,() => {
      if (!running && !closed && !finished) for (const {job,blocked} of [...failed.values()]) {
        if (!blocked) push({ ...job, retry:true });
      }
    }, dubai ? String(load.load_code || '—') : null);
    const queue = [];            // { code, carrier, method, force, gc, retry } waiting for the server, in scan order
    const saved = new Map();     // code → { at, prealert }: received in this scan
    const dup = new Map();       // code → { parcel, ours }: received before
    const unread = new Map();    // code → why: received here without a readable GC on the label
    let covered = false;         // staff said yes once for the unreadable labels of this scan
    const held = new Map();      // code → { owner, job }: registered in advance for someone else, waiting for staff
    const failed = new Map();    // code → { why, job }: did not reach the server, can be sent again
    const photo = new Map();     // First label, pending the customer's approval.
    const photographed = new Set();
    const actor = window.gcStaffIdentity?.id;
    const shots = window.gcCargoPhotos?.snapshots?.(m, actor);
    const captureLabels = () => $('[data-bulk-photo]').checked;
    const captureAvailable = () => Boolean(shots && window.gcCargoPhotos?.capture && reader()?.previewCapture);
    const updateHint = () => {
      const hint = $('[data-bulk-hint]');
      hint.textContent = !captureLabels() ? 'تەنها تراک نەمبەر تۆمار دەکرێت.' :
        !captureAvailable() ? 'بەشی وێنەکان بار نەبوو. پەڕەکە نوێ بکەرەوە.' :
        nocode() ? 'هەر سکانێک بە وێنە و تراک نەمبەرەوە بە ناوی کڕیار تۆمار دەکرێت. هەژماری پۆرتاڵ دروست ناکرێت.' :
        'کامێرای بەردەوام بکەرەوە. هەر سکانێک وێنەی کاڵاکە و تراک نەمبەرەکەی پێکەوە پاشەکەوت دەکات. بە دەست یان USB تەنها ژمارە تۆمار دەکرێت.';
    };
    $('[data-bulk-photo]').addEventListener('change', updateHint);
    const refused = new Map();   // code → why: the server said no
    const skipped = new Map();   // code → kind: another barcode on the label
    const lines = new Map();     // line id → line: what this scan added to
    const perLine = new Map();   // line id → numbers saved onto it (the summary counts exactly these)
    const keep = (id, code) => { const k = String(id); if (!perLine.has(k)) perLine.set(k, new Set()); perLine.get(k).add(code); };
    const opened = { held: false, dup: false, refused: false, skipped: false };

    const nocode = () => nocodeBox.checked;
    const label = () => labelIn.value.trim();
    const owner = () => fixed ? fixed.owner : nocode() ? (label() ? { name: label() } : null) : customer;
    const show = (html, cls) => { result.innerHTML = '<div class="gco-result ' + cls + '">' + html + '</div>'; };
    const camStatus = (html, tone) => { try { cam?.setStatus(html, tone); } catch { /* camera closed */ } };
    const mobileCamera = () => dubai && window.matchMedia?.('(pointer: coarse)').matches && $('[data-live]');
    const keepFocus = () => {
      if (m.isConnected && !cam && started && !finished && !m.querySelector('.gcp-panel') && !mobileCamera()) input.focus({preventScroll:true});
    };

    // ---- the customer, chosen once ----
    const showCustomer = (c, note = '') => {
      if (started) return owner();   // the scan has begun: its customer does not change
      if (dubai && c && (c.is_active===false || !kit.intakeCode(c.gc_code) || kit.intakeCode(c.gc_code)!==kit.intakeCode(gc.value))) {
        customer=null;
        who.innerHTML='<span class="pill red">'+esc(kit.kuError('Scan customer changed'))+'</span>';
        sync();
        return null;
      }
      customer = c || null;
      who.innerHTML = customer
        ? whoHtml(customer) + (dubai ? ' <span class="pill '+(customer.has_account?'mint':'warn')+'" translate="no">'+
          (customer.has_account ? scanText('پۆرتاڵی چالاک','بوابة نشطة','Portal linked') :
            scanText('هەژماری پۆرتاڵی نییە','لا يوجد حساب في البوابة','No portal account'))+'</span>' :
          customer.has_account ? ' <span class="pill mint">کورتەیەک دەچێت بۆ پۆرتاڵ</span>' : ' <span class="pill warn">هەژماری پۆرتاڵی نییە؛ واتسەپ بەکاربهێنە</span>') + note
        : '<span class="pill red">ئەم کۆدە نەدۆزرایەوە</span>' + note;
      sync();
      return customer;
    };
    const lookup = async (note = '') => {
      if (started) return owner();
      clearTimeout(timer);
      const code = kit.intakeCode(gc.value), seq = ++lookupSeq;
      customer = null; sync();
      if (!code) { who.innerHTML = '<span class="muted">کۆدی کڕیار بنووسە، یان وێنەی لیبڵی یەکەم پارسێل بگرە.</span>'; return null; }
      who.innerHTML = '<span class="muted">گەڕان…</span>';
      try {
        const r = await kit.api('?view=customer&code=' + encodeURIComponent(code) + '&intake=1');
        if (seq !== lookupSeq || started || closed || !m.isConnected || nocode() || code !== kit.intakeCode(gc.value)) return null;
        return showCustomer(r.customer, note);
      } catch (e) { if (seq === lookupSeq) who.innerHTML = '<span class="pill red">' + esc(err(e)) + '</span>'; return null; }
    };
    // A changed code drops the customer at once: nothing is scanned for the old one while the new one is looked up.
    gc.addEventListener('input', () => {
      clearTimeout(timer);
      if (started) return;
      ++lookupSeq; customer = null; sync();
      const code = kit.intakeCode(gc.value);
      if (!code) { void lookup(); return; }
      who.innerHTML = '<span class="muted">گەڕان…</span>';
      timer = setTimeout(lookup, /^GC-\d{3,}$/.test(code) ? 165 : 450);
    });
    gc.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      if (ready() && customer && kit.intakeCode(customer.gc_code) === kit.intakeCode(gc.value)) { input.focus(); return; }
      lookup().then(c => { if (c && ready() && document.activeElement === gc) input.focus(); });
    });
    nocodeBox.addEventListener('change', () => {
      if (started) return;
      clearTimeout(timer); ++lookupSeq; customer = null;
      sync();
      if (!nocode()) void lookup();
      (nocode() ? labelIn : gc).focus();
    });
    labelIn.addEventListener('input', sync);
    let typeEdited = false;
    typeIn.addEventListener('input', () => { typeEdited = true; sync(); });
    const typesReady = types.then(names => {
      if (closed || !m.isConnected || finished) return;
      $('#gcbTypes').innerHTML = names.map(t => '<option value="' + esc(t) + '">').join('');
      if (!started && !typeEdited && !typeIn.value) typeIn.value = names[0] || (R.mode === 'land' ? 'SHEIN' : 'GENERAL');
      typeIn.removeAttribute('aria-busy');
      sync();
    });
    m.querySelectorAll('input[name="gcbUnit"]').forEach((r) => r.addEventListener('change', () => {
      unit = r.value === 'box' ? 'box' : 'piece';
      try { localStorage.setItem(UNIT_KEY, unit); } catch { /* private mode */ }
    }));

    // Ready to scan: a customer (or a typed name) and a goods type.
    function ready() { return Boolean(owner()) && Boolean(typeIn.value.trim()); }
    const blockFinish = () => finished || (dubai &&
      Boolean(queue.length || (!saved.size && !held.size && !photo.size && !failed.size)));
    function sync() {
      const ok = ready();
      if (!started) {
        $('[data-label-wrap]').hidden = !nocode();
        gc.hidden = gc.disabled = who.hidden = labelIn.required = nocode();
        $('label[for="gcbGc"]').hidden = $('[data-gc-hint]').hidden = nocode();
        if (dubai) finishBtn.setAttribute('translate','no');
        finishBtn.textContent = dubai ? reviewTitle() : nocode() ? 'تەواو · ئامادەکردنی کورتە' : '✓ تەواو · ناردنی کورتە بۆ کڕیار';
      }
      updateHint();
      input.disabled = !ok || finished;
      m.querySelectorAll('[data-scan-form] button').forEach((b) => { b.disabled = !ok || finished; });
      input.placeholder = ok ? 'بارکۆدی پارسێل سکان بکە…' : nocode() ? 'ناوی کڕیار یان کۆمپانیا بنووسە.' : 'سەرەتا کۆدی کڕیار بنووسە…';
      finishBtn.disabled = blockFinish();
      if (photo.size) drawQueue();
      // Finished: the summary is on its way or sent, so no control may add a parcel to it any more.
      if (finished) m.querySelectorAll('[data-queue] button, [data-lists] button').forEach((b) => { b.disabled = true; });
    }
    // Once the first parcel is on its way, the customer, type, count and date stay as they are.
    function lock() {
      if (started) return;
      clearTimeout(timer); ++lookupSeq;   // a lookup still on its way is ignored
      fixed = { owner: owner(), type: typeIn.value.trim(), unit, date: dateIn.value };
      started = true;
      [gc, nocodeBox, labelIn, typeIn, dateIn, ...m.querySelectorAll('input[name="gcbUnit"]'), $('[data-label-photo]'), $('[data-bulk-photo]')].forEach((x) => { if (x) x.disabled = true; });
      bulkEl.classList.add('gcb-started');
      if (dubai) {
        const heading=$('[data-current-customer]');
        heading.innerHTML='<div>'+whoHtml(fixed.owner)+'</div><span><bdi translate="no">'+esc(fixed.type)+'</bdi> · '+
          '<bdi translate="no">'+(unit==='box' ? scanText('هەر سکان 1 بۆکس','صندوق لكل مسح','1 box per scan') :
            scanText('هەر سکان 1 پارچە','قطعة لكل مسح','1 piece per scan'))+'</bdi> · '+ltr(fixed.date)+'</span>';
        heading.hidden=false;
      }
    }

    // ---- the counter and the lists ----
    const off = () => (finished ? ' disabled' : '');   // controls that add parcels are off once the scan is finished
    const splits = $('[data-bulk-split]');
    // A retry can prove the label was received without returning a current
    // line. Never increment the old snapshot: another staff member may have
    // changed its box count, too. A newer receipt always wins a late read.
    async function refreshCounts(item) {
      if (R.origin !== 'dubai' || finished || closed || !m.isConnected || !actor || actor !== window.gcStaffIdentity?.id) return;
      const id = String(item.id);
      const pending = { ...item, needsCounts: true, readingCounts: true };
      lines.set(id, pending);
      drawStats();
      const current = () => !finished && !closed && m.isConnected && actor === window.gcStaffIdentity?.id && lines.get(id) === pending;
      try {
        const r = await kit.api('?view=item&id=' + encodeURIComponent(id) + '&intake_counts=1', { actorId: actor, timeout: 12000 });
        if (!current()) return;
        const row = r?.item;
        const sameOwner = item.gc_code ? row?.gc_code === item.gc_code :
          !row?.gc_code && !row?.directory_customer_id && item.customer_label &&
          String(row?.customer_label || '').trim().toUpperCase() === item.customer_label.trim().toUpperCase();
        if (!r?.ok || !sameOwner || r.load?.id !== load.id || row?.id !== id || row.load_id !== load.id ||
            (item.directory_customer_id && item.directory_customer_id !== row.directory_customer_id) ||
            (item.item_type && item.item_type !== row.item_type) || !row.updated_at ||
            ![row.boxes, row.pieces].every(n => Number.isSafeInteger(n) && n >= 0)) return;
        lines.set(id, { ...row, readOnly: r.load.status !== 'receiving' || r.load.registered_in_erbil || Number(row.scanned) > 0 });
      } catch { /* The operator can retry a read without sending the label again. */ }
      finally {
        pending.readingCounts = false;
        if (!finished && !closed && m.isConnected && actor === window.gcStaffIdentity?.id) drawStats();
      }
    }
    splits.addEventListener('click', e => {
      const button = e.target.closest('[data-split-line], [data-refresh-line]');
      const item = button && lines.get(button.dataset.splitLine || button.dataset.refreshLine);
      if (!item || finished || closed || queue.length || cam || !m.isConnected || item.readingCounts || item.readOnly) return;
      if (item.needsCounts) return void refreshCounts(item);
      window.gcCargoPhotos.split({ actor, item, load, uncertain: () => refreshCounts(item), done: result => {
        lines.set(String(item.id), result.item);
        drawStats();
        refreshLoad(load.id);
      } });
    });
    function drawStats() {
      if (dubai) {
        const defer=$('[data-save-scan]');
        defer.hidden=!started || finished || (!saved.size && !failed.size && !held.size);
        defer.disabled=Boolean(queue.length || !journal?.durable || photo.size);
        $('.gcb .modal-foot [data-close]').hidden=!defer.hidden && !defer.disabled;
        finishBtn.disabled=blockFinish();
        finishBtn.textContent=reviewTitle()+(count?' · '+count:'');
      }
      // Offer the final totals once the queue has drained. Nothing is
      // rebooked, and the summary will read the saved mix from the server.
      splits.hidden = finished || closed || Boolean(queue.length || cam || m.inert) || !lines.size;
      if (!splits.hidden) {
        splits.innerHTML = [...lines.values()].map(item => {
          if (item.needsCounts) return '<div><b dir="auto" translate="no">' + esc(item.gc_code || item.customer_label) +
            '</b><button type="button" class="btn gcp-split" data-refresh-line="' + esc(item.id) + '"' +
            (item.readingCounts ? ' disabled aria-busy="true"' : '') + '>نوێکردنەوەی ژمارەکان</button></div>';
          const button = !item.readOnly && window.gcCargoPhotos?.splitButton?.(item, load);
          return button ? '<div><span><b dir="auto" translate="no">' + esc(item.gc_code || item.customer_label) + '</b>' +
            ' · ' + U(num(item.boxes, 0)) + ' بۆکس · ' + U(num(item.pieces, 0)) + ' پارچە</span>' + button + '</div>' : '';
        }).join('');
        splits.hidden = !splits.childElementCount;
      }
      if (countEl.textContent !== String(count)) countEl.textContent = String(count);
      const parts = [];
      if (photographed.size) parts.push('<span class="gcb-chip ok" data-image-count>' + U(photographed.size) + ' وێنەی تۆمارکراو</span>');
      if (queue.length) parts.push('<span class="gcb-chip">⏳ ' + U(queue.length) + ' دەنێردرێت</span>');
      if (held.size) parts.push('<span class="gcb-chip warn">⚠️ ' + U(held.size) + ' چاوەڕێی بڕیار</span>');
      const duplicates = dubai ? scanStats().duplicates : dup.size;
      if (duplicates) parts.push('<span class="gcb-chip warn">↺ ' + U(duplicates) + ' پێشتر وەرگیراوە</span>');
      if (failed.size + refused.size) parts.push('<span class="gcb-chip bad">✕ ' + U(failed.size + refused.size) + ' تۆمار نەکرا</span>');
      if (skipped.size) parts.push('<span class="gcb-chip">⏭ ' + U(skipped.size) + ' بارکۆدی تر</span>');
      if (unread.size) parts.push('<span class="gcb-chip warn">' + U(unread.size) + ' کۆدی نەخوێندراو</span>');
      const line = [...lines.values()].pop();
      if (dubai && photographed.size) parts.push('<span class="gcb-chip ok" translate="no">'+U(photographed.size)+' '+scanText('وێنە','صور','Photos')+'</span>');
      if (line && !line.needsCounts && dubai) parts.push('<span class="gcb-chip ok" translate="no">'+
        scanText('کۆی ڕیز','إجمالي السطر','Line total')+' · '+U(num(Number(line.boxes || 0)+Number(line.shared_cartons || 0),0))+' '+
        scanText('بۆکس','صناديق','boxes')+' · '+U(num(line.pieces,0))+' '+scanText('پارچە','قطع','pieces')+'</span>');
      else if (line && !line.needsCounts) parts.push('<span class="gcb-chip ok">کۆی ڕیز: ' + U(num(line.boxes, 0)) + ' کارتۆن · ' + U(num(line.pieces, 0)) + ' دانە</span>');
      stats.innerHTML = parts.join('');
      try { cam?.setCount(count + ' پارسێل' + (queue.length ? ' · ⏳' + queue.length : '') + (held.size ? ' · ⚠️' + held.size : '') + (failed.size ? ' · ✕' + failed.size : ''), queue[queue.length - 1]?.code); } catch { /* camera closed */ }
    }
    function drawQueue() {
      if (cam?.el?.isConnected && m.inert) { drawStats(); return; }
      const parts = [];
      if (photo.size) parts.push('<div class="gcb-photo" role="status">📷 ' + [...photo.keys()].map(ltr).join(' ')
        + ' <span>لە وێنەی لیبڵ خوێندرایەوە و هێشتا تۆمار نەکراوە' + (ready() ? '' : '؛ سەرەتا کۆدی کڕیار بنووسە') + '.</span> '
        + '<button type="button" class="btn small-btn" data-photo-add' + (ready() && !finished ? '' : ' disabled') + '>تۆماری بکە</button> '
        + '<button type="button" class="btn ghost small-btn" data-photo-drop aria-label="لابردن"' + off() + '>✕</button></div>');
      if (failed.size) parts.push('<span class="gco-miss">⚠️ ' + U(failed.size) + ' پارسێل نەگەیشتە سێرڤەر</span> <button type="button" class="btn small-btn" data-retry' + off() + '>دووبارە ناردن</button>');
      if (failed.size) parts.push([...failed.values()].some(f => f.blocked) ?
        '<p translate="no">'+esc(window.gcScanJournal?.changed() || '')+'</p>' : retryNote(journal));
      qEl.hidden = !parts.length;
      qEl.innerHTML = parts.join(' ');
      qEl.querySelector('[data-retry]')?.addEventListener('click', () => {
        if (finished || navigator.onLine === false) return;
        const jobs = [...failed.values()].map((f) => f.job);
        failed.clear();
        jobs.forEach((j) => push({ ...j, retry: true }));
      });
      qEl.querySelector('[data-photo-add]')?.addEventListener('click', () => addPhoto().catch(bad));
      qEl.querySelector('[data-photo-drop]')?.addEventListener('click', () => { if (finished) return; photo.clear(); drawQueue(); });
      drawStats();
    }
    const details = (key, title, rows, cls = '') => rows.length
      ? '<details class="gcb-list ' + cls + '" data-list="' + key + '"' + (opened[key] ? ' open' : '') + '><summary>' + title + '</summary>' + rows.reverse().join('') + '</details>' : '';
    // Received without a readable GC on the label: listed, so staff can look at those parcels again.
    const unreadList = () => details('unread', U(unread.size) + ' پارسێل تۆمارکران، بەڵام کۆدی سەر لیبڵەکەیان نەخوێندرایەوە',
      [...unread].map(([code, why]) => '<div class="gcb-row"><span>' + ltr(code) + '</span><small>' + esc(UNREAD[why]) + '</small></div>'));
    function drawLists() {
      // Only the camera and its live count are interactive during a run.
      // Rebuild the underlying details once when the operator returns.
      if (cam?.el?.isConnected && m.inert) { drawStats(); return; }
      const chosen = owner();
      const heldRows = [...held].map(([code, h]) => '<div class="gcb-row"><span>' + ltr(code) + '</span><small>پێشوەختە بۆ ' + whoHtml(h.owner)
        + (h.job.file ? ' · تەنها ژمارەکە، بەبێ وێنە' : '') + '</small><span class="gcb-acts">'
        + '<button type="button" class="btn small-btn" data-held-mine="' + esc(code) + '"' + off() + '>بۆ ' + (chosen?.gc_code ? ltr(chosen.gc_code) : esc(chosen?.name || 'ئەم کڕیارە')) + '</button>'
        + (h.owner?.gc_code ? '<button type="button" class="btn small-btn" data-held-owner="' + esc(code) + '"' + off() + '>بۆ ' + ltr(h.owner.gc_code) + '</button>' : '')
        + '<button type="button" class="btn ghost small-btn" data-held-drop="' + esc(code) + '" aria-label="لابردن"' + off() + '>✕</button></span></div>');
      const dupRows = [...dup].slice(-60).map(([code, d]) => '<div class="gcb-row"><span>' + ltr(code) + '</span><small>' + (d.ours ? '✓ پێشتر لەسەر هەمان کڕیار تۆمارکراوە' : '')
        + (d.parcel ? (d.ours ? ' · ' : '') + 'بار ' + ltr(d.parcel.load_code || '—') + (d.parcel.gc_code ? ' · ' + ltr(d.parcel.gc_code) : '') + (d.parcel.customer_label ? ' ' + esc(d.parcel.customer_label) : '') + (d.parcel.received_on ? ' · ' + day(d.parcel.received_on) : '') : '') + '</small></div>');
      const refusedRows = [...refused].slice(-60).map(([code, why]) => '<div class="gcb-row"><span>' + ltr(code) + '</span><small>' + esc(why) + '</small></div>');
      const skipRows = [...skipped].slice(-60).map(([code, kind]) => '<div class="gcb-row"><span>' + ltr(code)
        + '</span><small>' + esc(SKIP[kind] || '') + '</small>'
        + (kind === 'sticker' ? '' : '<span class="gcb-acts"><button type="button" class="btn small-btn" data-skip-add="' + esc(code) + '"' + off() + '>وەک پارسێل تۆماری بکە</button></span>') + '</div>');
      lists.innerHTML = (heldRows.length ? '<div class="gcb-held"><b>⚠️ ' + U(held.size) + ' پارسێل پێشوەختە بۆ کڕیارێکی دیکە تۆمارکراون؛ بڕیار بدە بۆ کێ تۆمار بکرێن:</b>' + heldRows.join('') + '</div>' : '')
        + unreadList()
        + details('refused', '✕ ' + U(refused.size) + ' پارسێل وەرنەگیرا', refusedRows, 'bad')
        + details('dup', '↺ ' + U(dup.size) + ' پارسێل پێشتر وەرگیرابوو', dupRows)
        + details('skipped', '⏭ ' + U(skipped.size) + ' بارکۆدی تری سەر لیبڵ پشتگوێ خران', skipRows, 'muted');
      lists.querySelectorAll('details[data-list]').forEach((d) => d.addEventListener('toggle', () => { opened[d.dataset.list] = d.open; }));
      lists.querySelectorAll('[data-held-mine]').forEach((b) => b.addEventListener('click', () => { const h = held.get(b.dataset.heldMine); if (!h || finished) return; held.delete(b.dataset.heldMine); push({ ...h.job, force:true, registered:h.owner.gc_code }); drawLists(); }));
      lists.querySelectorAll('[data-held-owner]').forEach((b) => b.addEventListener('click', () => { const h = held.get(b.dataset.heldOwner); if (!h || finished) return; held.delete(b.dataset.heldOwner); push({ ...h.job, force: false, gc: h.owner.gc_code }); drawLists(); }));
      lists.querySelectorAll('[data-held-drop]').forEach((b) => b.addEventListener('click', () => { if (finished) return; held.delete(b.dataset.heldDrop); journal?.mark(b.dataset.heldDrop,'remove'); drawLists(); drawStats(); }));
      lists.querySelectorAll('[data-skip-add]').forEach(b => b.addEventListener('click', async () => {
        const code = b.dataset.skipAdd;
        if (finished || !skipped.has(code)) return;
        try {
          if (await checkedScan(code, {}, 'barcode', m, false, true) === true) drawLists();
        } catch (e) { bad(e); }
      }));
      drawStats();
    }
    function addLog(html) {
      logWrap.hidden = false;
      log.insertAdjacentHTML('afterbegin', html);
      while (log.children.length > 120) log.lastElementChild.remove();
      $('[data-log-count]').textContent = '(' + count + ')';
    }

    // ---- the queue ----
    function enqueue(raw, { format = '', method = 'barcode', typed = false, labelGc = '', evidence = null, file = null } = {}) {
      if (finished || closed || !m.isConnected) return false;
      if (!ready()) { show('<b>سەرەتا کۆدی کڕیار بنووسە.</b>', 'warn'); camStatus('<b>سەرەتا کۆدی کڕیار بنووسە.</b>', 'warn'); return false; }
      const c = parcelCode(raw, format, typed);
      if (!c.code) return false;
      if (c.skip) {
        // Another barcode on the same label: listed, so it can still be added by hand.
        if (method !== 'secondary') beep(false);
        if (!skipped.has(c.code)) { skipped.set(c.code, c.skip); drawLists(); }
        if (method === 'camera') {
          camStatus(ltr(c.code) + ' <b>' + esc(SKIP[c.skip]) + '</b> · <span>تۆمار نەکرا</span>', 'warn');
        } else if (method !== 'secondary') {
          show(ltr(c.code) + ' <span class="muted">· ' + esc(SKIP[c.skip]) + '، ژمارەی پارسێل نییە؛ تۆمار نەکرا.</span>', 'warn');
        }
        return false;
      }
      const code = c.code;
      if (queue.some((q) => q.code === code)) {
        if (dubai) { repeats.add(code); drawStats(); }
        return true;
      }
      // Re-reading a locally queued waybill while offline must not
      // move it behind newer parcels or rewrite its original evidence.
      if (navigator.onLine === false && journal?.durable && failed.has(code)) {
        show(retryNote(journal), 'warn'); camStatus(retryNote(journal), 'warn');
        return true;
      }
      if (saved.has(code) || dup.has(code)) {
        if (dubai) { repeats.add(code); drawStats(); }
        beep(false,'duplicate');
        const html = '<b>↺ ئەم پارسێلە پێشتر سکان کرا.</b> ' + ltr(code);
        show(html, 'warn'); camStatus(html, 'warn');
        return true;
      }
      if (held.has(code)) { beep(false); camStatus('<b>⚠️ ئەم پارسێلە چاوەڕێی بڕیارە (پێشوەختە بۆ کڕیارێکی دیکە).</b>', 'warn'); return true; }
      skipped.delete(code);
      // Read again after it failed: send the same job again (its customer and any decision on a
      // pre-alert). The first try may have reached the server; a "received before" answer for
      // that customer then counts it once.
      const before = failed.get(code)?.job;
      push(before ? { ...before, retry: true } : { code, labelGc, evidence, file, source: method, carrier: c.carrier || '', method: method === 'camera' || method === 'keys' ? 'barcode' : method, force: false, gc: null, retry: false });
      return true;
    }
    function push(job) {
      // Finished: the summary was counted, so a parcel added now would never reach the customer's summary.
      if (finished) return false;
      failed.delete(job.code); refused.delete(job.code);
      lock();
      // A photo waiting for a GC decision cannot ride along with the next scan.
      photo.delete(job.code);
      // Persist before sending, including while a previous request is in flight.
      // A pre-alert override/reassignment can move the tracking number.
      // The original photo must not follow it to a different customer.
      if (job.gc || job.force) job.file = null;
      job.form = receiptForm(job);
      if (job.file) job.form.set('photos', job.file, job.file.name);
      if (job.file || job.gc || job.force) shots?.add(job.code, job.file);
      const directoryId = job.gc ? null : fixed.owner.id || null;
      if (dubai && directoryId) job.form.set('expected_customer_id',directoryId);
      job.staged = journal?.stage(job.form, directoryId);
      if (dubai) {
        const form = Object.fromEntries(job.form);
        delete form.photos;
        job.review = { form, dubai:{ directoryId, photographed:Boolean(job.file) } };
      }
      queue.push(job);
      drawQueue();
      pump();
      return true;
    }
    async function pump() {
      if (running) return;
      running = true;
      try {
        while (queue.length) {
          const job = queue[0];
          await job.staged;
          try { await sendOne(job); }
          catch (e) { failed.set(job.code, { why: err(e), job }); camStatus(ltr(job.code) + ' ' + esc(err(e)), 'bad'); }
          if (job.file) shots?.update(job.code, saved.has(job.code) ? 'saved' : held.has(job.code) ? 'held' :
            failed.has(job.code) ? 'failed' : 'refused');
          if (held.has(job.code)) await journal?.mark(job.code,'held',null,held.get(job.code).owner?.gc_code || '');
          else if (failed.has(job.code)) {
            if (failed.get(job.code).blocked) await journal?.mark(job.code,'review');
            else journal?.schedule();
          } else if (saved.has(job.code)) {
            if (job.file) photographed.add(job.code);
            if (dubai) {
              job.review.dubai.unread=unread.get(job.code);
              reviewRows.push({ item:saved.get(job.code).item, ...job.review });
            }
            await journal?.mark(job.code,'received',saved.get(job.code).item,null,unread.get(job.code));
          }
          else if (!queue.slice(1).some(next => next.code === job.code)) await journal?.mark(job.code,closed ? 'review' : 'remove');
          queue.shift();
          drawQueue();
          if (!cam?.el?.isConnected || !m.inert) drawLists();
        }
      } finally {
        running = false;
        drawQueue();
        if (closed) finishQuietly();
        keepFocus();
      }
    }
    function receiptForm(job) {
      const fd = new FormData();
      fd.append('action', 'receive');
      fd.append('load_id', load.id);
      const o = fixed.owner;
      if (job.gc) fd.append('gc_code', job.gc);
      else if (o.gc_code) fd.append('gc_code', o.gc_code);
      else fd.append('customer_label', o.name);
      fd.append('item_type', fixed.type);
      fd.append('boxes', fixed.unit === 'box' ? '1' : '0');
      fd.append('pieces', fixed.unit === 'box' ? '0' : '1');
      fd.append('received_on', fixed.date);
      fd.append('tracking_number', job.code);
      fd.append('read_method', job.method);
      if (job.carrier) fd.append('carrier', job.carrier);
      fd.append('bulk', '1');
      fd.append('session', session);
      if (job.force) { fd.append('prealert_ok','1'); fd.append('prealert_gc',job.registered || ''); }
      if (o.gc_code) fd.set('scan_selected',o.gc_code);
      fd.set('scan_source',job.source || job.method);
      if (job.evidence) {
        fd.set('label_gc',job.evidence.codes.join(','));
        fd.set('scan_reason',job.evidence.reason || 'match');
        fd.set('scan_decision','accepted');
      }
      return fd;
    }
    // A decision or a pre-alert for this customer already settles whose parcel it is.
    function noteUnread(job, prealert) {
      const why = job.evidence?.reason;
      if (!fixed.owner.gc_code || !UNREAD[why] || job.force || job.gc || prealert?.matched) return '';
      unread.set(job.code, why);
      return why;
    }
    async function sendOne(job) {
      const fd = job.form, o = fixed.owner;
      if (navigator.onLine === false) {
        beep(false);
        failed.set(job.code,{why:localState(journal),job});
        show(retryNote(journal),'warn'); camStatus(retryNote(journal),'warn');
        return;
      }
      let r;
      try {
        r = await kit.api('', { method: 'POST', form: fd, actorId:journal?.owner, timeout: 30000 });
        if (r?.ok !== true || !r.item?.id || (r.item.load_id && r.item.load_id !== load.id)) throw new Error('سکان سەرنەکەوت');
      } catch (e) {
        const kind = e?.body?.code;
        if (kind === 'duplicate_parcel') {
          const p = e.body.parcel || null;
          const mine = owner();
          const ours = Boolean(p && String(p.load_id) === String(load.id)
            && (job.gc ? p.gc_code === job.gc : mine?.gc_code ? p.gc_code === mine.gc_code : !p.gc_code && mine?.name && String(p.customer_label || '').toUpperCase() === mine.name.toUpperCase()));
          if (ours && job.retry && p.this_scan === true) {
            // The first try reached the server after all (its answer was lost): the server says the
            // parcel was received in this scan, so it is counted once. One received before is not.
            saved.set(job.code, { at: Date.now(), item:p.item_id, prealert: null });
            if (p.item_id) {
              keep(p.item_id, job.code);
              const previous = lines.get(String(p.item_id));
              if (R.origin === 'dubai') void refreshCounts(previous || {
                id: p.item_id, gc_code: p.gc_code || null, customer_label: p.customer_label, item_type: p.item_type || fixed.type,
              });
              else if (!previous) lines.set(String(p.item_id), { id: p.item_id });
            }
            noteUnread(job);
            count++;
            beep(true);
            camStatus('<div class="gco-who"><b>✓ ' + U(count) + '</b>' + ltr(job.code) + '</div>', 'ok');
            addLog('<li><span>' + ltr(job.code) + '</span><span class="muted">' + esc(job.carrier || '') + '</span><b>#' + count + '</b></li>');
            return;
          }
          dup.set(job.code, { parcel: p, ours });
          beep(false, ours ? 'duplicate' : 'conflict');
          const html = '<b>↺ ' + (ours ? 'ئەم پارسێلە پێشتر لەسەر هەمان کڕیار تۆمارکراوە.' : 'ئەم پارسێلە پێشتر وەرگیراوە') + '</b> ' + ltr(job.code)
            + (p && !ours ? ' <span class="muted">· بار ' + ltr(p.load_code || '—') + (p.gc_code ? ' · ' + ltr(p.gc_code) : '') + '</span>' : '');
          show(html, 'warn'); camStatus(html, 'warn');
          return;
        }
        if (kind === 'prealert_other_customer') {
          held.set(job.code, { owner: e.body.owner || {}, job });
          beep(false);
          const html = '<b>⚠️ ئەم پارسێلە پێشوەختە بۆ ' + whoHtml(e.body.owner || {}) + ' تۆمارکراوە.</b> ' + ltr(job.code);
          show(html, 'warn'); camStatus(html, 'warn');
          // The server has not recorded anything. Never treat approval for a
          // printed label as permission to override a different pre-alert.
          const active = cam?.el;
          if (active?.isConnected && !job.force) {
            const decision = await reader().confirmCustomer({
              selected: o.gc_code, name: o.name, tracking: job.code, anchor: active,
              info: { gc: e.body.owner?.gc_code }, prealert: e.body.owner || {}, withPhoto: Boolean(job.file),
            });
            if (decision === 'accept' && active.isConnected && !closed && !finished && held.has(job.code)) {
              held.delete(job.code);
              push({ ...job, force:true, registered:e.body.owner?.gc_code });
            }
          }
          return;
        }
        // No answer, a server error or a lost login: keep it to send again. A clear "no" is listed.
        const retry = !e?.status || e.status >= 500 || [401,408,425,429].includes(e.status) || kind === 'load_not_receiving' || kind === 'prealert_changed';
        const why = err(e);
        if (retry) { failed.set(job.code, { why, job, blocked:kind === 'load_not_receiving' }); try { cam?.forget(job.code); } catch { /* camera closed */ } }
        else refused.set(job.code, why);
        beep(false);
        const html = '<b><span aria-hidden="true">✕</span> <span>' + esc(why) + '</span></b> <span class="muted" dir="ltr">' + esc(job.code) + '</span>' + (retry ? '<p class="muted">لە لیستی «دووبارە ناردن» ماوەتەوە.</p>' : '');
        show(html, 'bad'); camStatus(html, 'bad');
        if (kind === 'load_not_receiving') {
          // The load was closed meanwhile: hold everything still waiting and stop the camera.
          for (const j of queue.slice(1)) {
            failed.set(j.code,{why,job:j,blocked:true});
            if (j.file) shots?.update(j.code, 'failed');
            journal?.mark(j.code,'review');
          }
          queue.splice(1);
          try { cam?.stop(); } catch { /* already closed */ }
        }
        if (!m.isConnected) kit.toast('پارسێلی ' + job.code + ' تۆمار نەکرا: ' + why, 'bad');
        return;
      }
      saved.set(job.code, { at: Date.now(), item:r.item?.id, prealert: r.prealert || null });
      if (r.item?.id) { lines.delete(String(r.item.id)); lines.set(String(r.item.id), r.item); keep(r.item.id, job.code); }
      const unclear = noteUnread(job, r.prealert);
      count++;
      beep(true);
      const pre = r.prealert ? (r.prealert.matched ? ' <span class="pill mint">📦 پێشوەختە</span>' : ' <span class="pill warn">پێشوەختە بۆ ' + ltr(r.prealert.owner?.gc_code || '—') + '</span>') : '';
      const html = '<div class="gco-who"><b>✓ ' + U(count) + '</b>' + ltr(job.code) + (job.carrier ? '<span class="pill">' + esc(job.carrier) + '</span>' : '') + pre + '</div>'
        + (job.gc ? '<span class="muted">بۆ ' + ltr(job.gc) + '</span>' : '');
      // Show the code actually read, only after the server accepts it.
      // A staff override or reassignment must not look like a label match.
      const match = job.labelGc && job.labelGc === (job.gc || o.gc_code) && !job.force
        ? '<p class="gc-lr-matched"><span>کۆدی سەر لیبڵ</span> <bdi dir="ltr" translate="no">' + esc(job.labelGc) + '</bdi> ✓</p>' : '';
      const note = unclear ? '<p class="gc-lr-unread">' + esc(UNREAD[unclear]) + '</p>' : '';
      show(html + note, 'ok'); camStatus(html + match + note, 'ok');
      addLog('<li><span>' + ltr(job.code) + '</span><span class="muted">' + esc(job.carrier || '') + (job.gc ? ' · ' + esc(job.gc) : '') + '</span><b>#' + U(count) + '</b></li>');
    }

    // ---- inputs: barcode scanner, typing, the first label's photo, the live camera ----
    // Keep any disagreement from a pending photo, but let a fresh, clear
    // read of this waybill settle an earlier uncertain or missing code.
    function withPhotoEvidence(code, info) {
      const original = photo.get(code);
      if (!original || original === info) return info;
      const codes = [original.gc, ...(original.gcCodes || []), info.gc, ...(info.gcCodes || [])].filter(Boolean);
      return { ...info, photo: info.photo || (!info.image && original.photo), gcCodes: [...new Set(codes)] };
    }
    // Automatic intake compares GC before touching the queue. Neither a
    // warning nor a retry changes the customer for the rest of the batch.
    async function checkedScan(code, info, method, anchor, retry = false, manualOverride = false) {
      const chosen = owner();
      if (!chosen || !anchor?.isConnected || closed || finished || !ready()) return false;
      const item = parcelCode(code, info.format, false);
      if (!item.code) return false;
      if (item.skip && item.skip !== 'unknown' && !manualOverride) return enqueue(code, { format: info.format, method });
      info = withPhotoEvidence(item.code, info);
      if (saved.has(code) || dup.has(code) || held.has(code) || queue.some(q => q.code === code)) {
        return enqueue(code, { typed: true, method });
      }
      // One yes covers every label of this scan whose code cannot be read. A
      // different or second GC, a doubtful number and a pre-alert always ask,
      // and so does a label seen before the text reader has loaded.
      const unknown = manualOverride || (item.skip === 'unknown' && !info.sscc && !info.numericWaybill);
      const covers = !unknown && Boolean(UNREAD[reader().customerCheck(chosen.gc_code, info).reason]) && info.ocrIssue !== 'starting';
      const withPhoto = Boolean(captureLabels() && (method === 'camera' || info.image || info.photo));
      if (!(covers && covered)) {
        const decision = await reader().confirmCustomer({
          selected: chosen.gc_code, name: chosen.name, tracking: code, info, anchor, withPhoto,
          unknown, retry, covers, named: nocode(), onWarn: () => beep(false,'conflict'),
        });
        if (decision !== 'accept') return decision;
        if (covers) covered = true;
      }
      const current = owner();
      if (!anchor.isConnected || closed || finished || !current || current.gc_code !== chosen.gc_code || current.name !== chosen.name) return false;
      const evidence = reader().customerCheck(chosen.gc_code, info);
      if (!evidence.reason && unknown) evidence.reason = 'unknown';
      const labelGc = method === 'camera' && info.gcCertain === true && !evidence.reason ? info.gc : '';
      let file = null;
      if (withPhoto && !['multiple','other'].includes(evidence.reason)) {
        // A failed request can still be the queue head until the journal
        // finishes writing. Reserve each original photo exactly once.
        const pending = new Set();
        for (const job of queue) if (job.file && !photographed.has(job.code)) pending.add(job.code);
        for (const [code, x] of failed) if (x.job.file) pending.add(code);
        for (const [code, x] of held) if (x.job.file) pending.add(code);
        if (!failed.has(item.code) && photographed.size + pending.size >= 1000) {
          const msg = '1000 وێنە. ئەم کۆمەڵە تەواو بکە و کۆمەڵێکی تازە دەست پێ بکە.';
          show(msg, 'warn'); camStatus(msg, 'warn'); return 'skip';
        }
        try {
          if (!captureAvailable() || !(info.image || info.photo)) throw Error('capture');
          file = await window.gcCargoPhotos.capture(info.image, info.photo);
        }
        catch {
          const msg = 'وێنەکە نەگیرا. دووبارە سکان بکە.';
          show(msg, 'bad'); camStatus(msg, 'bad');
          return 'retry';
        }
        if (!anchor.isConnected || actor !== window.gcStaffIdentity?.id || closed || finished ||
            owner()?.gc_code !== chosen.gc_code || owner()?.name !== chosen.name) return false;
      }
      return enqueue(code, { format: info.format, method, typed: true, labelGc, evidence, file });
    }
    async function addPhoto(code = photo.keys().next().value) {
      const info = photo.get(code);
      if (!code || !info || !ready() || finished || closed) return false;
      const result = await checkedScan(code, info, info.method, m);
      if (result === 'skip' || result === false) { photo.delete(code); drawQueue(); }
      return result === true;
    }
    // A USB reader cannot see printed text. A GC in a structured payload
    // gets the same review as the camera. Plain numbers retain server checks.
    function fromInput(raw, scanned, explicit = false) {
      const data = reader()?.payload?.(raw);
      if (data?.multiple) {
        beep(false);
        show(err('label_multiple_parcels'), 'warn');
        return;
      }
      const method = scanned ? 'keys' : 'manual';
      if ((data?.gc || data?.gcCodes?.length) && data.code && !data.sticker) {
        checkedScan(data.code, data, method, m).catch(bad);
      } else if (data?.code && photo.has(data.code)) {
        addPhoto(data.code).catch(bad);
      } else {
        // A short routing code plus Enter is ambiguous on slow Bluetooth
        // readers. Only an explicit button press can override that check.
        // Recognized carriers and complete hand-typed numbers still go through.
        const value = data?.code || raw;
        const length = (reader()?.cleanTracking?.(value) || cleanCode(value)).length;
        enqueue(value, { method, typed: !scanned && (explicit || length >= 8) });
      }
    }
    scannerInput(input, (v, how) => { input.value = ''; primeAudio(); fromInput(how?.raw || v, how?.scanned); });
    $('[data-scan-form]').addEventListener('submit', (e) => { e.preventDefault(); primeAudio(); const v = input.value; input.value = ''; fromInput(v, false, true); input.focus(); });
    $('[data-label-photo]')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      primeAudio();
      btn.disabled = true;
      try {
        const out = await reader().scan({ verify: async (code) => { try { return (await kit.api('?view=customer&code=' + encodeURIComponent(code) + '&intake=1')).customer || null; } catch { return null; } } });
        if (!out || started || closed || finished || !m.isConnected) return;
        // A first photo can fill an empty field only from a clear, single GC.
        const clearGC = out.gc && out.gcCertain === true && out.gcMethod !== 'ocr-loose' && !(out.gcCodes?.length > 1);
        if (clearGC && !nocode() && !gc.value.trim()) {
          gc.value = out.gc;
          const note = out.nameMatch ? ' <span class="pill mint">✓ ناوی سەر لیبڵ دەگونجێت</span>' : (out.gcMethod === 'ocr-loose' ? ' <span class="pill warn">کۆدەکە تێکەڵ نووسرابوو؛ ناوەکە بپشکنە</span>' : '');
          if (out.gcVerified && out.customer) { ++lookupSeq; clearTimeout(timer); showCustomer(out.customer, note); } else await lookup(note);
        }
        let scanned = '';
        if (out.tracking && !started) {
          const c = parcelCode(out.tracking, out.format, true);
          if (c.code && !c.skip) {
            scanned = c.code;
            photo.set(scanned, withPhotoEvidence(scanned, {
              photo: out.photo, gc: out.gc, gcCodes: out.gcCodes, gcCertain: out.gcCertain, gcMethod: out.gcMethod,
              format: out.format, sscc: out.sscc, numericWaybill: out.numericWaybill, method: out.trackingMethod === 'ocr' ? 'ocr' : 'barcode',
            }));
          }
        }
        if (!ready()) {
          // The parcel number waits on screen; it is received once the customer is chosen.
          drawQueue();
          const why = owner() ? 'جۆری کاڵا بنووسە.' : nocode() ? 'ناوی کڕیار یان کۆمپانیا بنووسە.' : clearGC ? 'ئەم کۆدە نەدۆزرایەوە؛ کۆدی کڕیار بنووسە.' : 'کۆدی GC نەخوێندرایەوە؛ بە دەست بینووسە.';
          kit.toast(why + (photo.size ? ' پاشان پارسێلی وێنەکە تۆمار بکە.' : ''), 'bad');
          (owner() ? typeIn : nocode() ? labelIn : gc).focus();
          return;
        }
        // Never book a different, older photo just because this scan resolved a customer.
        if (scanned && !await addPhoto(scanned)) return;
        kit.toast('کڕیار هەڵبژێردرا ✓ ئێستا «کامێرای بەردەوام» بکەرەوە.');
        ($('[data-live]') || input).focus();
      } catch (x) { bad(x); }
      finally { btn.disabled = started; }
    });
    $('[data-live]')?.addEventListener('click', async () => {
      primeAudio();
      if (cam || !ready()) return;
      try {
        const who0 = owner();
        if (captureLabels() && !captureAvailable()) {
          kit.toast('بەشی وێنەکان بار نەبوو. پەڕەکە نوێ بکەرەوە.', 'bad');
          return;
        }
        m.inert = true;
        const ctl = await reader().live({
          parcels: true, capture: captureLabels(),
          title: (who0?.gc_code || who0?.name || '') + ' · بار ' + load.load_code,
          intake: { customer: who0?.gc_code || who0?.name || '', load: load.load_code },
          hint: captureLabels() ? 'کاڵا و بارکۆدەکەی پیشان بدە. وێنە خۆکار دەگیرێت.' :
            nocode() ? 'بارکۆدی پارسێل سکان بکە…' : 'بارکۆد و کۆدی GC پێکەوە پیشان بدە.',
          onOther: symbols => {
            for (const s of symbols) {
              const item = parcelCode(s.code, s.format, false);
              if (item.skip && !skipped.has(s.code)) enqueue(s.code, { format: s.format, method: 'secondary' });
            }
          },
          onCode: (code, info) => checkedScan(code, info, 'camera', info.anchor, true),
          onClose: () => {
            cam = null; m.inert = false; drawQueue(); drawLists(); keepFocus();
            if (mobileCamera() && !closed && !finished && m.isConnected) {
              $('[data-live]').focus({preventScroll:true});
              if (started) m.querySelector('.gl-modal').scrollTop=0;
            }
          },
        });
        if (closed || finished || !m.isConnected) { ctl.stop(); return; }
        cam = ctl.el.isConnected ? ctl : null;
        if (captureLabels()) shots?.attach(cam?.el);
        drawQueue();
      } catch (e) { cam = null; m.inert = false; bad(e); }
    });

    // ---- the end: one notice and one WhatsApp text per line ----
    // Each line's answer is kept. A summary that did not go out (no connection, a server error)
    // can be sent again with the same scan session and numbers; the notice has one key per scan,
    // so one that did reach the server is never shown to the customer twice.
    const sums = new Map();      // line id → the receive_summary answer, or { error }
    const sending = new Set();   // line ids whose summary is on its way
    const unsent = () => [...perLine.keys()].filter((id) => !sending.has(id) && !sums.get(id)?.review && (!sums.has(id) || sums.get(id).error));
    async function sendSummaries(ids) {
      if (dubai) return; // Dubai requires a fresh review and the explicit approval action.
      for (const id of ids) {
        if (sending.has(id) || !perLine.has(id)) continue;
        sending.add(id);
        try {
          let answer, failure;
          try { answer = await kit.post('receive_summary', { item_id: id, session, trackings: [...perLine.get(id)].slice(0, 5000) },journal?.owner); }
          catch (e) { failure = e; }
          const count = perLine.get(id).size;
          const issue = window.gcScanJournal?.summaryIssue
            ? window.gcScanJournal.summaryIssue(count,answer,failure)
            : answer?.ok && answer.parcels === count ? null : 'retry';
          if (!issue) {
            sums.set(id,answer);
            await journal?.summarized(id);
          } else if (issue === 'retry') {
            sums.set(id,{ error: failure ? err(failure) : 'کورتەکە پشتڕاست نەکرایەوە.', item: lines.get(id) });
          } else {
            // Staff can retry here or later from Pending scans. An unresolved
            // count must never expose a partial message for sharing.
            sums.set(id,{ review:true, error: issue, item: lines.get(id) });
            await journal?.holdSummary(id,issue);
          }
        }
        catch (e) { sums.set(id, { error: err(e), item: lines.get(id) }); }
        finally { sending.delete(id); }
      }
    }
    // Closing a Dubai receipt saves the review only. Other origins keep their existing retries.
    let quiet = false;
    async function finishQuietly() {
      if (quiet || sending.size) return;
      if (dubai) {
        quiet = true;
        await reviewing;
        if (approved < perLine.size) await journal?.remember?.(scanStats());
        await journal?.close();
        if (actor !== window.gcStaffIdentity?.id) return;
        if (saved.size) refreshLoad(load.id);
        if (approved < perLine.size || failed.size || held.size) {
          if (journal?.durable) kit.toast(pendingNote());
          else kit.toast(scanText('پشکنین لەم ئامێرە پاشەکەوت نەکرا. ڕیزی کڕیار لە بارەکەدا بپشکنە.',
            'تعذّر حفظ المراجعة على الجهاز. تحقق من سجل العميل في الشحنة.',
            'Review was not saved on this device. Check the customer’s load line.'),'bad');
        }
        return;
      }
      if (journal?.durable && (failed.size || held.size)) {
        kit.toast(held.size ? window.gcScanJournal.changed() : localState(journal),'bad');
        await journal.close();
        return;
      }
      if (!unsent().length) { await journal?.close(); return; }
      quiet = true; finished = true;
      const ids = unsent();
      try {
        for (const wait of [0, 4000, 15000]) {
          if (wait) await new Promise((r) => setTimeout(r, wait));
          await sendSummaries(unsent());
          if (!unsent().length) break;
        }
      } finally { quiet = false; await journal?.close(); }
      const n = ids.reduce((s, id) => s + (sums.get(id)?.parcels || 0), 0);
      if (unsent().length) kit.toast('کورتەی سکانەکە بۆ کڕیار نەنێردرا؛ لە ڕیزی کڕیارەکەدا بیپشکنە.', 'bad');
      else if (n) kit.toast(n + (ids.some(id => sums.get(id)?.notification?.queued)
        ? ' پارسێل تۆمارکرا؛ کورتەیەک بۆ کڕیار نێردرا.' : ' پارسێل تۆمارکرا'));
      refreshLoad(load.id);
    }
    $('[data-save-scan]')?.addEventListener('click', () => {
      if (!finished && !queue.length && !photo.size && journal?.durable) kit.closeModal();
    });
    function finalReview() {
      const stats = scanStats();
      journal?.remember?.(stats);
      bulkEl.hidden=true;
      reviewing = reviewDubai({m,actor,session,rows:reviewRows,stats,unread:unreadCodes(reviewRows),
        durable:()=>Boolean(journal?.durable),
        changed:row=>lines.set(String(row.id),row),
        acknowledge:async id=>{ await journal?.summarized(id); approved++; },
        again:nextCustomer, edit:()=>{
          bulkEl.hidden=false;
          finished=false;
          sync(); drawQueue(); drawLists();
          (mobileCamera() || input).focus();
        },
      });
    }
    let decidingFinish = false;
    finishBtn.addEventListener('click', async () => {
      if (closed || finished || decidingFinish) return;
      if (queue.length) { kit.toast('چاوەڕێ بکە تا ' + queue.length + ' پارسێلی ماوە دەنێردرێن.', 'bad'); return; }
      if (dubai && failed.size) {
        kit.toast(scanText('سەرەتا سکانە چاوەڕوانەکان یەکلایی بکەوە یان بۆ دواتر پاشەکەوتی بکە.',
          'عالج المسحات المعلقة أولاً أو احفظها لوقت لاحق.', 'Resolve pending scans first or save them for later.'),'bad');
        qEl.scrollIntoView({ block:'center' }); return;
      }
      if (failed.size && journal?.durable) { kit.closeModal(); return; }
      if (held.size || photo.size) {
        if (!reader()?.confirmFinish) {
          kit.toast('سەرەتا پارسێلە ماوەکان بپشکنە.', 'bad');
          return;
        }
        const pending = [held, photo, saved, failed].map(group => [group, new Map(group)]);
        decidingFinish = true;
        let answer;
        try {
          answer = await reader().confirmFinish({ held: held.size, photos: photo.size, anchor: m });
        } finally { decidingFinish = false; }
        if (answer !== 'accept' || closed || finished || !m.isConnected) return;
        // A delayed response or background retry may have changed the list
        // while the dialog was open. Confirm only the exact set staff saw.
        if (queue.length || pending.some(([now, before]) => now.size !== before.size ||
            [...before].some(([code, value]) => now.get(code) !== value))) {
          kit.toast('لیستی پارسێلەکان گۆڕا. دووبارە بیپشکنە.', 'bad');
          return;
        }
      }
      try { cam?.stop(); } catch { /* already closed */ }
      for (const code of held.keys()) journal?.mark(code,'remove');
      if (dubai) { omitted+=held.size+photo.size; photo.clear(); }
      held.clear();
      if (!saved.size) { kit.closeModal(); return; }
      finished = true; sync();
      if (dubai) { finalReview(); return; }
      finishBtn.disabled = true; finishBtn.textContent = 'ناردنی کورتە…';
      await sendSummaries(unsent());
      refreshLoad(load.id);
      // Closed while the summaries were on their way: one that failed is tried again in the background.
      if (m.isConnected) drawSummary(); else finishQuietly();
    });
    function drawSummary() {
      bulkEl.hidden = true;
      renderScanResults({ m, actor, load, sums, perLine, photographed, lines, notes: scanNotes(), unread:unreadList(), again:nextCustomer,
        retry: async id => {
          await sendSummaries([id]);
          if (m.isConnected) drawSummary(); else finishQuietly();
        } });
    }
    function nextCustomer() {
      bulkReceive(load, { type: fixed?.type || typeIn.value.trim(), unit: fixed?.unit || unit, date: fixed?.date || dateIn.value }).catch(bad);
    }
    function scanNotes() {
      return [held.size && '⚠️ ' + U(held.size) + ' پارسێل بێ بڕیار مانەوە و تۆمار نەکران.', failed.size && '✕ ' + U(failed.size) + ' پارسێل نەگەیشتنە سێرڤەر؛ دووبارە سکانیان بکە.',
        refused.size && '✕ ' + U(refused.size) + ' پارسێل وەرنەگیران.', dup.size && '↺ ' + U(dup.size) + ' پارسێل پێشتر وەرگیرابوون.'].filter(Boolean);
    }

    // Let outstanding receipts finish. Closing a Dubai scan never approves a notice.
    const observer = new MutationObserver(() => {
      if (document.getElementById('glModal') === m) return;
      observer.disconnect();
      closed = true;
      shots?.close();
      try { cam?.stop(); } catch { /* already closed */ }
      if (photo.size) kit.toast(photo.size + ' پارسێلی وێنەی لیبڵ تۆمار نەکرا.', 'bad');
      if (queue.length) kit.toast(queue.length + ' پارسێل هێشتا دەنێردرێن…');
      else finishQuietly();
    });
    observer.observe(document.body, { childList: true });

    sync(); drawStats();
    // A customer from the receive form is used only if it is the one for the code now in the field.
    if (preset.customer && !preset.nocode && kit.intakeCode(gc.value) && kit.intakeCode(preset.customer.gc_code) === kit.intakeCode(gc.value)) { ++lookupSeq; showCustomer(preset.customer); }
    else if (gc.value.trim() && !preset.nocode) await lookup();
    if (!typeIn.value) await typesReady;
    if (closed || !m.isConnected || finished || started || cam) return;
    if (m.contains(document.activeElement) && (document.activeElement !== gc || gc.value !== (preset.gc || ''))) return;
    // Ready: a phone goes to the camera button; a computer to the parcel field, where a barcode
    // scanner types (on the camera button, the scanner's Enter would open the camera).
    const touch = Boolean(window.matchMedia?.('(pointer: coarse)').matches);
    (ready() ? ((touch && $('[data-live]')) || input) : (preset.nocode ? labelIn : gc)).focus();
  }

  // ---------- 🚚 delivery with a photo ----------
  async function delivery(opts = {}) {
    const kit = K();
    const can = kit.state.can || {};
    if (!can.deliver && !can.rates) { kit.toast('گەیاندن بۆ کارمەندانی هەولێر، گەیاندن و شۆفێرە.', 'bad'); return; }
    const m = kit.modal('🚚 گەیاندن بە کڕیار', '<div class="gco-del" data-del></div>', { wide: true });
    const host = m.querySelector('[data-del]');
    const pick = new Set((opts.items || []).map((i) => i.id));
    let erbil;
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
        const rows = [...(r.ready||[]),...(r.waiting||[])];
        if (rows.some(i=>i.erbil_choice?.city)) erbil=await import('/app/erbil-choices.js?v=20261221-delivery-1');
        beep(!r.scanned || (r.ready||[]).some(i=>i.id===r.scanned.item_id));
        draw(r);
      } catch (e) { beep(false); askCode(err(e)); }
    }
    function draw(r) {
      const ready = r.ready || [], waiting = r.waiting || [], c = r.customer || {};
      const selected = () => ready.filter(i=>pick.has(i.id));
      const mixed = rows => new Set(rows.map(i=>i.erbil_choice?.request||'')).size>1;
      // Scanning a held or already delivered label must not select other loads.
      if (opts.request) {
        const requested=opts.request;
        delete opts.request;
        const lines=ready.filter(i=>i.erbil_choice?.request===requested);
        if (!lines.some(i=>pick.has(i.id))) {
          pick.clear();
          kit.toast('داواکاریی هەولێر بپشکنە و لیستەکە نوێ بکەرەوە.','bad');
        } else if (!lines.some(i=>i.receipt_required)) {
          lines.forEach(i=>pick.add(i.id));
        }
      } else if (r.scanned?.item_id || r.scanned?.kind==='packed') {
        pick.clear();
        const ids = new Set(r.scanned.item_ids || [r.scanned.item_id]);
        ready.filter(i=>ids.has(i.id)).forEach(i=>pick.add(i.id));
      } else if (!pick.size) {
        if (ready.length===1) pick.add(ready[0].id);
        else if(!mixed(ready)) ready.filter(i=>!i.receipt_required).forEach(i=>pick.add(i.id));
      } else for (const id of [...pick]) if (!ready.some((i) => i.id === id)) pick.delete(id);
      if (mixed(selected())) pick.clear();
      const unavailable = { blocked:'ڕاگیراو بۆ پشکنینی کۆگا', unknown:'دۆخی گەیاندن بەردەست نییە', incomplete:'وەرگرتنی گروپ ناتەواوە', held:'هێڵدراو لە کۆگا', assigned:'لە گەشتی گەیاندندایە' };
      const status = choice => !choice ? '' :
        choice.mode==='restricted' ? 'پەیوەندی بە ئۆفیسی هەولێر بکە' :
        choice.assigned ? 'لە گەشتی گەیاندندایە' :
        choice.mode==='hold' ? 'هێڵدراو لە کۆگا' : 'چاوەڕێی تەواوبوونی وەرگرتن';
      const summary = choice => choice?.mode==='forward'
        ? '<span>ناردن بۆ</span> <bdi translate="no">'+esc(erbil?.cityText(choice.city)||choice.city)+'</bdi> · <span>کرێ لەسەر کڕیارە</span>'
        : choice?.mode==='pickup' ? '<span>وەرگرتن لە ئۆفیسی هەولێر</span>' : '';
      const line = (i, on) => '<label class="gco-line' + (on ? '' : ' off') + '">' + (on ? '<input type="checkbox" data-line="' + esc(i.id) + '"' + (pick.has(i.id) ? ' checked' : '') + '>' : '<span class="gco-dot">⏳</span>')
        + '<span class="gco-line-main"><b>' + esc(i.item_type) + '</b><small>بار ' + ltr(i.load_code || '—') + ' · ' + U(num(i.boxes, 0)) + ' کارتۆن'
        + (i.receipt_required ? ' · <strong>کۆدی وەرگرتن پێویستە</strong>' : '')
        + (summary(i.erbil_choice) ? '<br><strong>'+summary(i.erbil_choice)+'</strong>' : '')
        + (Number(i.cartons_registered) ? ' · 📦 ' + U(num(i.cartons_in_erbil, 0) + '/' + num(i.cartons_expected, 0)) + ' لە هەولێر' : '')
        + (i.weight_kg != null ? ' · ' + U(num(i.weight_kg) + ' kg') : '') + '</small></span>'
        + (on ? '' : '<span class="pill warn">' + (unavailable[i.handover_stage] || status(i.erbil_choice) || (i.load_status === 'receiving' ? 'هێشتا نەنێردراوە' : i.load_status === 'shipped' ? 'لە ڕێگادایە' : 'نەکێشراوە')) + '</span>') + '</label>';
      host.innerHTML = '<div class="gco-cust"><div><b>' + (c.gc_code ? ltr(c.gc_code) + ' · ' : '') + esc(c.name || r.customer_key) + '</b>'
        + (c.whatsapp_phone ? '<span class="muted" dir="ltr">' + esc(c.whatsapp_phone) + '</span>' : '') + '</div><button type="button" class="btn ghost" data-other>کڕیارێکی تر</button></div>'
        + (r.scanned?.kind === 'packed' ? '<div class="gcp-received">' + ltr(r.scanned.tracking_number) + ' · ' + U(r.scanned.parcel_count) + ' <span>پارسێل لە ناو کارتۆن</span></div>' : '')
        + (r.scanned?.delivered_at ? '<p class="gco-warn">⚠️ ئەم کارتۆنە پێشتر گەیەندراوە (' + day(r.scanned.delivered_at) + ').</p>' : '')
        + (ready.length ? '<h4>ئامادەی گەیاندن (' + ready.length + ')</h4><div class="gco-lines">' + ready.map((i) => line(i, true)).join('') + '</div>'
          : '<div class="empty">هیچ کاڵایەکی ئەم کڕیارە ئامادەی گەیاندن نییە.</div>')
        + (waiting.length ? '<h4 class="muted">هێشتا ئامادە نییە (' + waiting.length + ')</h4><div class="gco-lines">' + waiting.map((i) => line(i, false)).join('') + '</div>' : '')
        + (can.erbil && [...ready,...waiting].some(i=>i.erbil_choice) ?
          '<div class="gco-request-info"><p>پێش ڕادەستکردن، وردەکاریی داواکاریی کڕیار بپشکنە.</p>'+
          [...new Map([...ready,...waiting].filter(i=>i.erbil_choice).map(i=>[i.load_id,i])).values()].map(i=>
            '<button type="button" class="btn" data-gco-order="'+esc(i.id)+'"><span>داواکاریی کڕیار لە هەولێر</span> · '+ltr(i.load_code)+'</button>').join('')+'</div>' : '')
        + (ready.length ? '<form class="gco-del-form" data-send novalidate><p class="gco-warn" data-choice-note hidden></p><div class="form-grid">'
          + '<div class="form-field"><label for="gcoReceiver">وەرگر (ناوی ئەو کەسەی وەریگرت)</label><input id="gcoReceiver" class="field" maxlength="120" placeholder="' + esc(c.name || '') + '"></div>'
          + (can.rates || can.erbil ? '<div class="form-field"><label for="gcoDriver">شۆفێر</label><input id="gcoDriver" class="field" maxlength="80" placeholder="REBIN KIA"></div>' : '')
          + '<div class="form-field"><label for="gcoReceiptCode">کۆدی وەرگرتن، ئەگەر کڕیار داوای کردووە</label>'
          + '<input id="gcoReceiptCode" class="field" type="password" inputmode="numeric" autocomplete="off" maxlength="8" dir="ltr" placeholder="••••••••"></div>'
          + '</div><div class="form-field"><label>وێنەی گەیاندن (پێویستە)</label>' + kit.photoPicker('gcoDelPh') + '</div>'
          + '<button class="btn primary gl-big" type="submit" data-go>گەیاندن ✓</button></form>' : '');
      host.querySelector('[data-other]').addEventListener('click', () => { pick.clear(); askCode(); });
      host.querySelectorAll('[data-gco-order]').forEach(b=>b.onclick=()=>window.GCTools?.open('erbil-requests',{item:b.dataset.gcoOrder}));
      host.querySelectorAll('[data-line]').forEach((x) => x.addEventListener('change', () => {
        if(x.checked) pick.add(x.dataset.line); else pick.delete(x.dataset.line);
        if(mixed(selected())){
          pick.delete(x.dataset.line);x.checked=false;
          beep(false);kit.toast('تەنها کاڵاکانی یەک داواکاری هەڵبژێرە.','bad');
        }
        sync();
      }));
      const form = host.querySelector('[data-send]');
      if (!form) return;
      host.querySelectorAll('[data-line]').forEach(x=>x.addEventListener('change',()=>{form.querySelector('#gcoReceiptCode').value=''}));
      const photos = kit.bindPhotos(form, 'gcoDelPh');
      const go = form.querySelector('[data-go]');
      const sync = () => {
        const choice=selected()[0]?.erbil_choice;
        const note=form.querySelector('[data-choice-note]'),driver=form.querySelector('#gcoDriver');
        note.hidden=!choice;
        note.innerHTML=summary(choice);
        if(driver){
          driver.closest('.form-field').hidden=choice?.mode==='pickup';
          driver.disabled=choice?.mode==='pickup';
          if(driver.disabled) driver.value='';
          driver.previousElementSibling.textContent=choice?.mode==='forward' ? 'ناوی کۆمپانیای گەیاندن یان شۆفێر' : 'شۆفێر';
        }
        go.textContent = 'گەیاندنی ' + pick.size + ' جۆر ✓';
        go.disabled = !pick.size || mixed(selected());
      };
      sync();
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!pick.size) { kit.toast('لانیکەم یەک ڕیز هەڵبژێرە.', 'bad'); return; }
        if (!photos.files.length) { kit.toast('وێنەیەکی گەیاندن پێویستە.', 'bad'); form.querySelector('.gl-photos')?.scrollIntoView({ block: 'center' }); return; }
        const codeInput = form.querySelector('#gcoReceiptCode');
        const pin = codeInput.value.trim().replace(/[۰-۹٠-٩]/g,ch=>String(ch.charCodeAt(0)&15));
        if ((pin||ready.some(i=>i.receipt_required&&pick.has(i.id))) && (pick.size!==1 || !/^[0-9]{8}$/.test(pin))) {
          beep(false); kit.toast('تەنها یەک ڕیز هەڵبژێرە و 8 ژمارەی کۆدی وەرگرتن بنووسە.', 'bad');
          codeInput.focus(); return;
        }
        const fd = new FormData();
        const chosen=selected(),choice=chosen[0]?.erbil_choice;
        if(choice){
          const receiver=form.querySelector('#gcoReceiver'),driver=form.querySelector('#gcoDriver');
          if(receiver.value.trim().length<2){kit.toast('ناوی وەرگر بنووسە.','bad');receiver.focus();return}
          if(choice.mode==='forward' && (!driver || driver.value.trim().length<2)){
            kit.toast('ناوی کۆمپانیای گەیاندن یان شۆفێر بنووسە.','bad');driver?.focus();return;
          }
          fd.set('instructions',JSON.stringify(Object.fromEntries(chosen.map(i=>[i.id,i.erbil_choice.request]))));
        }
        if(pin) fd.append('receipt_code',pin);
        codeInput.value='';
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
          if (kit.state.loadId) refreshLoad(kit.state.loadId);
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
    if (opts.request && opts.code) find({ code:opts.code });
    else if (first) find({ key: first.directory_customer_id || first.customer_label });
    else if (opts.code) find({ code: opts.code });
    else askCode();
  }

  // ---------- 💵 accounts, payments, debts ----------
  const METHOD = { cash: 'نەختینە', transfer: 'حەواڵە', card: 'کارت', other: 'تر' };
  // A missing or truncated report is not an empty book. Keep retry on
  // the same screen, and drop late results when staff switch sections.
  const incomplete = 'زانیاریی ڕاپۆرتەکە تەواو نییە. دووبارە هەوڵ بدەرەوە.';
  const finiteFields = (row, keys) => keys.every(k => Number.isFinite(row?.[k]));
  async function report(path, valid) {
    const kit = K();
    try {
      const data = await kit.requestView(path);
      if (data === null) return null;
      if (!data?.ok || !valid(data)) throw new Error(incomplete);
      return data;
    } catch (e) {
      kit.fail(e.body?.code === 'report_incomplete' ? new Error(incomplete) : e);
      return null;
    }
  }
  function completeDebts(r) {
    const rows = r.debtors;
    return Array.isArray(rows) && Number.isFinite(r.total_due_usd)
      && rows.every(d => d?.key && finiteFields(d, ['lines', 'billed_usd', 'paid_usd', 'due_usd']) && d.due_usd > 0)
      && new Set(rows.map(d => d.key)).size === rows.length
      && rows.reduce((n, d) => n + Math.round(d.due_usd * 100), 0) === Math.round(r.total_due_usd * 100);
  }
  // Only the visible rows belong in the DOM. All totals, receipts and print
  // actions use the original report. Filtering and paging never fetch data.
  const historySize = 15;
  // Match cargo_customer_balances. An unmeasured or unpriced line may
  // arrive as 0.00. A measured line with a deliberate zero rate is valid.
  const pendingPrice = l => K().pendingPrice(l);
  const cents = n => Math.round(Number(n) * 100);
  function receiptRate(value) {
    const rate = Number(value);
    return rate > 0 && rate < 99999 ? rate : null;
  }
  // Old account responses have no market_fx key. A present but null quote
  // means unavailable and may never borrow an old load's conversion.
  const accountRate = a => receiptRate('market_fx' in a ? a.market_fx?.rate : a.fx_iqd_per_usd);
  const rateSource = a => {
    if (!('market_fx' in a)) return '';
    const market = a.market_fx, age = Date.now() - Date.parse(market?.checked_at);
    const label = !market ? 'نرخی ئێستا بەردەست نییە. پێش تۆمارکردن نرخەکە بپشکنە.'
      : market.source === 'manual:fixed' ? 'نرخی دەستیی سیستەم'
      : !(age >= -900000 && age < 7200000) ? 'پشکنینی نرخ دوا کەوتووە. پێش وەرگرتنی دینار، نرخەکە بپشکنە.'
      : 'نرخی فرۆشتنی TNFX';
    return '<span>' + label + '</span>' + (accountRate(a) ? ' · ' + U('$100 = ' + num(Math.round(accountRate(a)*100)) + ' IQD') : '');
  };
  // Only estimates are rounded to whole dinars. A stored receipt keeps its
  // original precision and its own recorded USD equivalent and rate.
  const dinarEstimate = (amount, rate) => Math.round(Number((amount * rate).toFixed(6)));
  const receiptValue = p => p.currency === 'IQD' ? num(p.amount) + ' IQD' : usd(p.amount);
  function receiptCell(p) {
    const original = '<b>' + U(receiptValue(p)) + '</b>';
    if (p.currency !== 'IQD') return original;
    const equivalent = p.amount_usd == null ? '' : '<small class="gco-conversion"><span>بە دۆلار</span> ' + U(usd(p.amount_usd)) + '</small>';
    const rate = receiptRate(p.fx_iqd_per_usd);
    return original + equivalent + (rate ? '<small class="gco-conversion">' + U('1$ = ' + num(rate) + ' IQD') + '</small>' : '');
  }
  function chargeSummary(lines, balance) {
    const pending = lines.filter(pendingPrice).length;
    const waiting = pending > 0 && pending === lines.length;
    const credit = balance.due_usd < 0;
    return {
      pending, waiting,
      billedLabel: waiting ? 'چاوەڕێی نرخ' : pending ? 'کۆی کاڵای نرخدراو' : 'کۆی نرخ',
      dueLabel: credit ? 'باڵانسی زیادە' : pending ? 'ماوەی ئێستا' : 'ماوە',
      due: waiting && !balance.due_usd ? null : Math.abs(balance.due_usd),
    };
  }

  function accountLoads(lines) {
    const loads = new Map();
    for (const l of lines) {
      if (!loads.has(l.load_id)) loads.set(l.load_id, { id: l.load_id, code: l.load_code });
    }
    return [...loads.values()];
  }

  function accountTable(view, kind, rows, columns, rowHtml, fields, label) {
    const host = view.querySelector('[data-history="' + kind + '"]');
    const paged = rows.length > historySize;
    const missing = kind === 'goods' ? rows.filter(pendingPrice).length : 0;
    host.innerHTML = (missing ? '<button class="btn gco-missing" type="button" aria-pressed="false" data-unpriced-only>'
      + '<span>تەنها کاڵای بێ نرخ</span>' + U(num(missing, 0)) + '</button>' : '')
      + (paged && label
      ? '<input class="field" type="search" dir="auto" data-history-search placeholder="' + esc(label) + '" aria-label="' + esc(label) + '">' : '')
      + (paged ? '<div class="gco-pages" data-history-pages>'
        + '<button type="button" class="btn" data-history-prev>پێشوو</button>'
        + '<select class="field" dir="ltr" data-history-page aria-label="هەڵبژاردنی لاپەڕە"></select>'
        + '<button type="button" class="btn" data-history-next>دواتر</button></div>' : '')
      + '<div class="muted" role="status" aria-atomic="true" data-history-range></div>'
      + '<div class="table-wrap"><table class="table gl-table' + (kind === 'debts' ? '' : ' compact') + '"><thead><tr>'
      + columns.map((title,i) => '<th scope="col"' + (i===0 && kind==='debts' ? ' data-wide' : '') + '>' + esc(title) + '</th>').join('')
      + '</tr></thead><tbody></tbody></table></div>';
    const body = host.querySelector('tbody'), range = host.querySelector('[data-history-range]');
    const pages = host.querySelector('[data-history-pages]'), select = host.querySelector('[data-history-page]');
    const prev = host.querySelector('[data-history-prev]'), next = host.querySelector('[data-history-next]');
    const search = kind === 'debts' ? view.querySelector('[data-q]') : host.querySelector('[data-history-search]');
    let page = 0, matches = rows;
    function show(index) {
      const count = matches.length, last = Math.max(0, Math.ceil(count / historySize) - 1);
      page = Math.max(0, Math.min(last, index));
      const start = page * historySize, end = Math.min(start + historySize, count);
      if (pages) {
        pages.hidden = !last;
        if (last && select.length !== last + 1) {
          select.innerHTML = Array.from({ length: last + 1 }, (_, i) =>
            '<option value="' + i + '">' + (i + 1) + ' / ' + (last + 1) + '</option>').join('');
        }
        select.value = String(page);
        prev.disabled = !page;
        next.disabled = page >= last;
      }
      range.innerHTML = !count && matches !== rows ? 'هیچ تۆمارێک بەم گەڕانە نەدۆزرایەوە.'
        : paged || matches !== rows ? U(num(start + 1, 0) + '–' + num(end, 0) + ' / ' + num(count, 0)) : '';
      host.querySelector('.table-wrap').hidden = !count && matches !== rows;
      body.innerHTML = matches.slice(start, end).map(rowHtml).join('');
      // Replace the row labels on every page, including a search after a
      // language switch. The same rows stay native table cells on desktop.
      body.closest('table').classList.remove('gl-record-table');
      K().fitTables(host, columns);
    }
    const fold = s => latinDigits(s.normalize('NFKC')).replace(/[,٬]/g, '').replace(/٫/g, '.').trim().toLowerCase();
    const toggle = host.querySelector('[data-unpriced-only]');
    let cache;
    function filter() {
      const term = fold(search?.value || '');
      const pendingOnly = toggle?.getAttribute('aria-pressed') === 'true';
      if (term && !cache) cache = rows.map(row => fold(fields(row).join(' ')));
      matches = term || pendingOnly ? rows.filter((row, i) =>
        (!term || cache[i].includes(term)) && (!pendingOnly || pendingPrice(row))) : rows;
      show(0);
    }
    search?.addEventListener('input', filter);
    toggle?.addEventListener('click', () => {
      toggle.setAttribute('aria-pressed', String(toggle.getAttribute('aria-pressed') !== 'true'));
      filter();
    });
    prev?.addEventListener('click', () => show(page - 1));
    next?.addEventListener('click', () => show(page + 1));
    select?.addEventListener('change', () => show(Number(select.value)));
    show(0);
    return body;
  }

  async function accounts() {
    const kit = K();
    if (!kit.state.can?.money) { kit.toast('ئەمە تەنها بۆ بەشی دارایی و ژمێریارییە.', 'bad'); return; }
    setPage('accounts');
    const r = await report('?view=debts', completeDebts);
    if (!r) return;
    const rows = r.debtors.slice().sort((a, b) => b.due_usd - a.due_usd);
    const ageDays = (v) => v ? Math.max(0, Math.floor((Date.now() - Date.parse(v)) / 86400000)) : null;
    const v = kit.view();
    v.innerHTML = '<div class="gl gco">' + backBar('حساب و قەرز', 'بارەکان')
      + '<div class="grid-kpi gl-kpi"><div class="kpi"><span>کۆی قەرزی ماوە</span><strong dir="ltr">' + esc(usd(r.total_due_usd)) + '</strong></div><div class="kpi"><span>کڕیاری قەرزدار</span><strong dir="ltr">' + esc(num(rows.length, 0)) + '</strong></div></div>'
      + '<div class="toolbar gl-toolbar"><form class="gco-scan-row" data-open-acc novalidate><input class="field" data-acc-code dir="auto" aria-describedby="gcAccStatus" placeholder="کۆدی GC (244) یان ناو" aria-label="کردنەوەی حسابی کڕیار"><button class="btn primary" type="submit">کردنەوەی حساب</button></form>'
      + '<input class="field" type="search" dir="auto" data-q placeholder="گەڕان لە لیستی قەرزداران" aria-label="گەڕان"></div>'
      + '<div id="gcAccStatus" data-account-status role="status" aria-live="polite" aria-atomic="true"></div>'
      + (rows.length ? '<div class="gco-history" data-history="debts"></div>' : '<div class="empty"><strong>هیچ کڕیارێک قەرزدار نییە</strong></div>')
      + '</div>';
    bindBack(v);
    const field = v.querySelector('[data-acc-code]'), status = v.querySelector('[data-account-status]');
    const clear = () => { ++accountRequest; status.replaceChildren(); };
    field.addEventListener('input', clear);
    const lookup = (ref, exactKey=false) => {
      clear();
      status.textContent = 'حسابی کڕیار دەکرێتەوە…';
      account(ref, null, status, exactKey).catch(e => {
        if (!status.isConnected) return;
        const gc = exactKey ? null : asGc(ref);
        const empty = gc && e.status === 404 && e.body?.code === 'no_cargo';
        const message = empty ? 'ئەم کڕیارە هێشتا هیچ بارێکی تۆمارکراوی نییە.'
          : e.status === 404 ? 'کڕیار نەدۆزرایەوە.' : err(e);
        status.innerHTML = '<p class="gco-hint" ' + (empty ? '' : 'role="alert"') + '>'
          + (gc ? ltr(gc) + ' · ' : '') + '<span>' + esc(message) + '</span></p>';
      });
    };
    if (rows.length) {
      const body = accountTable(v, 'debts', rows,
        ['کڕیار', 'ڕیز', 'کۆی نرخ', 'دراوە', 'ماوە', 'دوایین پارەدان', 'کۆنترین قەرز'],
        d => '<tr data-acc="' + esc(d.key) + '" tabindex="0"><td><b>' + (d.gc_code ? ltr(d.gc_code) : 'بێ کۆدی GC') + '</b><span class="gl-name" translate="no">' + esc(d.name || '') + '</span></td>'
          + '<td>' + num(d.lines, 0) + '</td><td>' + U(usd(d.billed_usd)) + '</td><td>' + U(usd(d.paid_usd)) + '</td><td><b class="gco-due">' + U(usd(d.due_usd)) + '</b></td>'
          + '<td>' + (d.last_payment_on ? day(d.last_payment_on) : '<span class="muted">—</span>') + '</td><td>' + (d.oldest_unpaid_at ? U(num(ageDays(d.oldest_unpaid_at), 0)) + ' ڕۆژ' : '—') + '</td></tr>',
        d => [d.gc_code, d.name]);
      const open = e => {
        const row = e.target.closest('tr[data-acc]');
        if (row) lookup(row.dataset.acc,true);
      };
      body.addEventListener('click', open);
      body.addEventListener('keydown', e => { if (e.key === 'Enter') open(e); });
    }
    v.querySelector('[data-open-acc]').addEventListener('submit', (e) => {
      e.preventDefault();
      const raw = field.value.trim();
      if (raw) lookup(raw);
      else { clear(); field.focus(); }
    });
  }

  let accountRequest = 0;
  async function account(ref, given, marker, exactKey=false) {
    const kit = K();
    const seq = ++accountRequest, owner = window.gcStaffIdentity?.id;
    const anchor = marker || kit.view()?.firstElementChild;
    const current = () => seq === accountRequest && owner === window.gcStaffIdentity?.id && anchor?.isConnected;
    const gc = exactKey ? null : asGc(ref);
    const query = gc ? 'code=' + encodeURIComponent(gc) : 'key=' + encodeURIComponent(String(ref || ''));
    let a = given;
    if (!given) {
      try { a = await kit.api('?view=account&' + query); }
      catch (e) { if (current()) throw e; return; }
      if (!current()) return;
      if (!a?.ok || !a.customer?.key || (exactKey && a.customer.key !== ref) || !Array.isArray(a.lines) || !Array.isArray(a.payments)
          || !finiteFields(a.balance, ['billed_usd', 'paid_usd', 'due_usd', 'payments'])) throw new Error(incomplete);
    }
    setPage('account', a.customer.key);
    const can = kit.state.can || {};
    const b = a.balance, fx = accountRate(a);
    const charges = chargeSummary(a.lines, b);
    const loads = accountLoads(a.lines);
    const jump = a.lines.length > historySize && a.payments.length > 0;
    const unit = (l) => l.billing_unit === 'cbm' ? (l.cbm == null ? '—' : num(l.cbm, 3) + ' CBM') : (l.weight_kg == null ? '—' : num(l.weight_kg) + ' kg');
    const v = kit.view();
    v.innerHTML = '<div class="gl gco gco-account">' + backBar((a.customer.gc_code ? ltr(a.customer.gc_code) + ' · ' : '') + '<bdi translate="no">' + esc(a.customer.name) + '</bdi>', 'بارەکان · هەژماری کڕیار')
      + '<div class="gco-account-totals">'
      + '<div class="gco-metric"><span>' + charges.billedLabel + '</span><strong dir="ltr">' + esc(usd(charges.waiting ? null : b.billed_usd)) + '</strong>'
      + (fx && !charges.waiting ? '<small>' + U(iqd(dinarEstimate(b.billed_usd, fx))) + '</small>' : '') + '</div>'
      + '<div class="gco-metric"><span>دراوە</span><strong dir="ltr">' + esc(usd(b.paid_usd)) + '</strong><small>' + esc(num(b.payments, 0)) + ' پارەدان</small></div>'
      + '<div class="gco-metric gco-balance ' + (charges.due == null ? '' : b.due_usd > 0 ? 'gco-kpi-due' : 'gco-kpi-clear') + '"><span>' + charges.dueLabel + '</span><strong dir="ltr">' + esc(usd(charges.due)) + '</strong>'
      + (fx && loads.length && charges.due != null ? '<small>' + U(iqd(dinarEstimate(charges.due, fx))) + '</small>' : '') + '</div>'
      + (charges.pending ? '<div class="gco-metric gco-pending"><span>بێ کێش یان نرخ</span><strong dir="ltr">' + esc(num(charges.pending, 0)) + '</strong><small>دواتر دەخرێتە سەر حساب</small></div>' : '')
      + '</div>'
      + ('market_fx' in a && !charges.waiting ? '<div class="gco-small-note" data-account-rate>' + rateSource(a) + '</div>' : '')
      + (a.lines.length || a.payments.some(p=>!p.voided_at) ? '<div class="gco-doc-actions">'
      + (loads.length ? '<select class="field gco-inv-load" data-inv-load aria-label="پسوولە بۆ"><option value="">هەموو بارەکان</option>' + loads.map((l) => '<option value="' + esc(l.id) + '">بار ' + esc(l.code) + '</option>').join('') + '</select>' : '')
      + '<button class="btn" type="button" data-print><svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round">'
      + '<path d="M6 9V3h12v6M6 17H3V9h18v8h-3M6 14h12v7H6zM16 11.5h2"/></svg><span>چاپی کەشف</span></button></div>' : '')
      + (b.payments === 0 && b.billed_usd > 0 ? '<p class="muted gco-hint">هێشتا هیچ پارەدانێک لێرە تۆمار نەکراوە: «ماوە» لە دۆخی پارەدانی ڕیزەکانەوە دەژمێردرێت. لە یەکەم پارەدانەوە، دۆخی هەموو ڕیزەکان بە پێی پارەدانەکان (کۆنترین بار یەکەم) خۆکار دەگۆڕێت.</p>' : '')
      + (a.lines.length ? '<div class="card"><div class="card-head"><h3>کاڵاکان</h3>'
      + (jump ? '<button type="button" data-jump-payments>بینینی پارەدانەکان</button>' : '<span class="muted">' + esc(num(a.lines.length, 0)) + ' ڕیز</span>') + '</div>'
      + '<div class="gco-history" data-history="goods"></div></div>' : '')
      + '<div class="card"><div class="card-head"><h3 tabindex="-1" data-payments-title>پارەدانەکان</h3></div>'
      + (a.payments.length ? '<div class="gco-history" data-history="payments"></div>' : '<div class="empty gl-small-empty">هێشتا هیچ پارەدانێک نییە</div>') + '</div>'
      + '</div>';
    if (a.lines.length) accountTable(v, 'goods', a.lines,
      ['بار', 'جۆر', 'کارتۆن', 'کێش / CBM', 'نرخ', 'کۆ', 'پارەدان', 'گەیاندن'],
      l => {
        const pending = pendingPrice(l);
        return '<tr><td>' + ltr(l.load_code || '—') + '</td><td><bdi translate="no">' + esc(l.item_type) + '</bdi></td><td>' + num(l.boxes, 0) + '</td><td>' + U(unit(l)) + '</td>'
          + '<td>' + (l.rate_usd_per_kg == null ? '<span class="pill red">بێ نرخ</span>' : U(num(l.rate_usd_per_kg) + '$')) + '</td>'
          + '<td><b>' + U(usd(pending ? null : l.amount_usd)) + '</b></td><td>' + (pending ? '<span class="pill gco-wait">چاوەڕێی نرخ</span>' : kit.payPill(l.payment_status)) + '</td>'
          + '<td>' + (l.delivered_at ? day(l.delivered_at) : '<span class="muted">—</span>') + '</td></tr>';
      },
      l => [l.load_code, l.item_type, l.delivered_at, ...(pendingPrice(l) ? [] : [l.payment_status, l.amount_usd])], 'گەڕان بە بار یان جۆری کاڵا');
    if (a.payments.length) {
      const body = accountTable(v, 'payments', a.payments,
        ['بەروار', 'بڕی پارەدان', 'شێواز', 'بار', 'تۆمارکەر', 'تێبینی', ''],
        p => '<tr class="' + (p.voided_at ? 'gco-void' : '') + '"><td>' + day(p.received_on) + '</td><td>' + receiptCell(p) + '</td>'
          + '<td>' + esc(METHOD[p.method] || p.method) + (p.in_cash_book ? ' <span class="pill mint" title="لە دەفتەری نەختینەی هەولێر تۆمارکرا">صندوق</span>' : '') + '</td><td>' + (p.load_code ? ltr(p.load_code) : '—') + '</td><td>' + esc(p.created_by || '') + '</td>'
          + '<td><bdi translate="no">' + esc(p.note || '') + '</bdi>' + (p.voided_at ? '<span class="gl-name">هەڵوەشێنراوە: ' + esc(p.void_reason || '') + (p.voided_by ? ' · ' + esc(p.voided_by) : '') + '</span>' : '') + '</td>'
          + '<td>' + (!p.voided_at && can.rates ? '<button class="btn small-btn danger" data-void="' + esc(p.id) + '">هەڵوەشاندنەوە</button>' : (p.voided_at ? '<span class="pill red">هەڵوەشێنراوە</span>' : '')) + '</td></tr>',
        p => [p.load_code, p.received_on, p.amount, p.currency, p.amount_usd, p.method, METHOD[p.method], p.created_by,
          p.note, p.void_reason, p.voided_by], 'گەڕان بە بار، بڕ یان تێبینی');
      body.addEventListener('click', e => {
        const btn = e.target.closest('[data-void]');
        if (btn && can.rates) voidModal(a, a.payments.find(p => p.id === btn.dataset.void && !p.voided_at));
      });
    }
    v.querySelector('[data-jump-payments]')?.addEventListener('click', () => {
      const title = v.querySelector('[data-payments-title]');
      title.focus({ preventScroll: true });
      title.scrollIntoView({ block: 'start' });
    });
    const head = v.querySelector('[data-head-actions]');
    head.innerHTML = (a.lines.length ? '<button class="btn primary" data-pay>+ وەرگرتنی پارە</button>' : '')
      + '<button class="btn ghost" data-accounts>لیستی قەرزداران</button>';
    bindBack(v);
    head.querySelector('[data-accounts]').addEventListener('click', () => accounts().catch(bad));
    head.querySelector('[data-pay]')?.addEventListener('click', () => payModal(a));
    const choice = v.querySelector('[data-inv-load]'), print = v.querySelector('[data-print]');
    choice?.addEventListener('change', () => {
      print.querySelector('span').textContent = choice.value ? 'چاپی پسووڵە' : 'چاپی کەشف';
    });
    print?.addEventListener('click', () => printInvoice(a, choice?.value || null));
  }

  // Keep actionable payment errors beside the button and preserve the form.
  function paymentError(btn, error) {
    btn.disabled = false;
    const code = error?.body?.code;
    const reason = code === 'period_locked' ? 'سندوق بۆ ئەم ماوەیە داخراوە. هیچ گۆڕانکارییەک تۆمار نەکرا.'
      : code === 'payment_fx_changed' ? 'نرخی دۆلار گۆڕاوە. وەسڵێک تۆمار نەکرا. حیسابی کڕیارەکە دووبارە بکەرەوە و نرخەکە بپشکنە.'
      : code === 'payment_request_changed' ? 'بەم فۆڕمە پێشتر پارە تۆمار کراوە. لیستی وەسڵەکان بپشکنە.'
      : btn.form?.hasAttribute('data-pay-form') && (!error?.status || error.status >= 500)
        ? 'تۆمارکردنی پارە پشتڕاست نەکرایەوە. هەمان فۆڕم دووبارە بنێرەوە یان وەسڵەکان بپشکنە.' : '';
    if (!reason || !btn.isConnected) return bad(error);
    const message = document.createElement('p');
    message.className = 'gco-warn';
    message.setAttribute('role', 'alert');
    message.dataset.paymentError = code || 'unconfirmed';
    message.textContent = reason;
    const actions = btn.closest('.modal-foot');
    actions.before(message);
    const reveal = () => requestAnimationFrame(() => {
      if (message.isConnected) actions.scrollIntoView({ block: 'end', behavior: 'instant' });
    });
    reveal();
    // A language change in another tab can reflow the open dialog. Keep the
    // warning and action together unless the clerk is editing a field.
    new MutationObserver(() => {
      if (!btn.form?.querySelector('input:focus,select:focus,textarea:focus')) reveal();
    }).observe(message, { childList: true, characterData: true, subtree: true });
  }

  function payModal(a) {
    const kit = K();
    // All submits from this dialog refer to the same receipt, even when the
    // connection drops after the database commits. A new dialog gets a new ID.
    const requestId = newSession(), operator = window.gcStaffIdentity?.id;
    const fx = accountRate(a);
    const charges = chargeSummary(a.lines, a.balance);
    // Before the first receipt, legacy paid flags can reduce the reported
    // debt. Once a receipt exists only non-void receipts reduce the bill.
    const billingCents = cents(a.balance.billed_usd) - cents(a.balance.paid_usd);
    const reconciles = billingCents === cents(a.balance.due_usd);
    const loads = accountLoads(a.lines);
    // A reference on a receipt does not change oldest-first allocation.
    // Compare it with the entered conversion without silently changing either.
    const loadRates = new Map();
    for (const line of a.lines) {
      const value = receiptRate(line.fx_iqd_per_usd);
      const key = String(line.load_id || '');
      if (key) loadRates.set(key, loadRates.has(key) && loadRates.get(key) !== value ? null : value);
    }
    const m = kit.modal('وەرگرتنی پارە · ' + (a.customer.gc_code ? ltr(a.customer.gc_code) + ' · ' : '') + '<bdi translate="no">' + esc(a.customer.name) + '</bdi>',
      '<form class="gl-form" data-pay-form novalidate>'
      + '<div class="gco-current"><span>' + charges.dueLabel + '</span><div><b dir="ltr">' + esc(usd(charges.due)) + '</b><bdi dir="ltr" data-due-iqd></bdi></div></div>'
      + (charges.pending ? '<p class="gco-small-note">کاڵای بێ کێش، قەبارە یان نرخ لە کۆی ئێستادا نییە.</p>' : '')
      + '<div class="gco-receipt-grid">'
      + '<div class="form-field gco-currency"><label for="gcoCur">جۆری دراو</label><select id="gcoCur" class="field" name="currency"><option value="USD">دۆلار ($)</option><option value="IQD">دینار (IQD)</option></select></div>'
      + '<div class="form-field" data-fx-row hidden><label for="gcoFx">دینار بۆ 1 دۆلار</label><input id="gcoFx" class="field" name="fx_iqd_per_usd" inputmode="decimal" dir="ltr" value="' + esc(fx ?? '') + '"></div>'
      + ('market_fx' in a ? '<div class="gco-wide gco-small-note" data-current-fx hidden>' + rateSource(a) + '</div>' : '')
      + '<div class="form-field gco-wide"><label for="gcoAmt">بڕ</label><div class="gco-inline"><input id="gcoAmt" class="field gl-big" name="amount" inputmode="decimal" dir="ltr" autocomplete="off" aria-describedby="gcoReceiptHint" required><button type="button" class="btn" data-all>کۆی ماوە</button></div></div>'
      + '<div class="gco-wide" role="status" aria-atomic="true"><p class="gco-receipt-hint" id="gcoReceiptHint" data-usd-hint></p>'
      + '<div class="gco-estimate" data-estimate hidden><div><span>بڕی پارەدان</span><bdi dir="ltr" data-received-usd></bdi></div>'
      + '<div><span data-result-label></span><bdi dir="ltr" data-result-usd></bdi></div></div></div>'
      + '<div class="gco-wide gco-check" data-confirm-box hidden>'
      + (reconciles ? '' : '<p>کاتێک یەکەم پارەدان تۆمار دەکەیت، تەنها وەسڵە تۆمارکراوەکان لە کۆی نرخ کەم دەکرێنەوە. کاڵاکانی پێشتر بە دراو دانراو بپشکنە.</p>')
      + '<label><input type="checkbox" data-confirm-balance><span data-confirm-text></span></label></div>'
      + '<div class="form-field"><label for="gcoMethod">شێواز</label><select id="gcoMethod" class="field" name="method">' + Object.entries(METHOD).map(([k, t]) => '<option value="' + k + '">' + t + '</option>').join('') + '</select></div>'
      + '<div class="form-field"><label for="gcoDate">بەروار</label><input id="gcoDate" class="field" type="date" name="received_on" value="' + esc(kit.today()) + '"></div>'
      + '<div class="form-field"><label for="gcoLoad">بۆ بار (ئارەزوومەندانە)</label><select id="gcoLoad" class="field" name="load_id"><option value="">—</option>' + loads.map((l) => '<option value="' + esc(l.id) + '">بار ' + esc(l.code) + '</option>').join('') + '</select></div>'
      + '<div class="form-field"><label for="gcoNote">تێبینی</label><input id="gcoNote" class="field" name="note" maxlength="500"></div></div>'
      + '<div class="gco-check" data-fx-mismatch hidden>'
      + '<div class="gco-rate-pair" id="gcoRatePair" role="status" aria-atomic="true">'
      + '<div><span>نرخی باری هەڵبژێردراو</span><bdi dir="ltr" data-load-rate></bdi></div>'
      + '<div><span>نرخی ئەم وەسڵە</span><bdi dir="ltr" data-receipt-rate></bdi></div></div>'
      + '<button class="btn" type="button" data-use-load-rate>نرخی بارەکە بەکاربهێنە</button>'
      + '<label><input type="checkbox" data-confirm-rate aria-describedby="gcoRatePair"><span>جیاوازییەکەم پشکنیوە و نرخی وەسڵەکە پەسەند دەکەم.</span></label></div>'
      + '<p class="gco-small-note">پارەی نەختینە خۆکار لە دەفتەری نەختینەی هەولێر تۆمار دەکرێت. پارەکە لەسەر کۆنترین بارەکان دادەنرێت.</p>'
      + '<div class="modal-foot"><button class="btn primary" type="submit">تۆمارکردنی پارە</button><button class="btn" type="button" data-close>پاشگەزبوونەوە</button></div></form>');
    m.classList.add('gco-receipt-dialog');
    const f = m.querySelector('[data-pay-form]');
    const cur = f.elements.currency, amt = f.elements.amount, fxIn = f.elements.fx_iqd_per_usd, hint = f.querySelector('[data-usd-hint]');
    // A comma is also a decimal separator. Never silently post e.g. 24,000 as 24.
    const decimalText = (x) => {
      const s = x.trim().replace(/[٠-٩۰-۹]/g, d => String(d.charCodeAt(0) & 15)).replace(/[٫,]/g, '.');
      return /^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(s) && Number.isFinite(Number(s)) ? s : '';
    };
    const fullDinars = f.querySelector('[data-due-iqd]'), all = f.querySelector('[data-all]');
    const estimate = f.querySelector('[data-estimate]'), confirmBox = f.querySelector('[data-confirm-box]');
    const acknowledge = f.querySelector('[data-confirm-balance]');
    const reference = f.elements.load_id, compare = f.querySelector('[data-fx-mismatch]');
    const approveRate = compare.querySelector('[data-confirm-rate]');
    const selectedRate = () => loadRates.get(reference.value);
    let full = false, lastInput;
    const sync = () => {
      const dinars = cur.value === 'IQD';
      const inputRate = Number(decimalText(fxIn.value));
      const rate = dinars ? (inputRate >= 500 && inputRate < 10000 ? inputRate : null) : fx;
      const converted = rate && charges.due != null ? dinarEstimate(charges.due, rate) : null;
      const currentFx = f.querySelector('[data-current-fx]');
      if (currentFx) currentFx.hidden = !dinars || Boolean(rate && fx && rate !== fx);
      f.querySelector('[data-fx-row]').hidden = !dinars;
      f.querySelector('.gco-currency').classList.toggle('gco-wide', !dinars);
      fullDinars.textContent = converted == null ? '' : iqd(converted);
      // Full balance is never a prepayment or a guess at a legacy balance.
      all.hidden = !reconciles || a.balance.due_usd <= 0;
      all.disabled = dinars && !converted;
      if (full) amt.value = dinars ? String(converted ?? '') : String(a.balance.due_usd);
      const amount = Number(decimalText(amt.value));
      const key = [cur.value, amt.value, fxIn.value, reference.value].join('|');
      if (key !== lastInput) {
        acknowledge.checked = false;
        approveRate.checked = false;
      }
      const savedRate = selectedRate();
      const different = dinars && savedRate != null && rate !== savedRate;
      compare.hidden = !different;
      if (different) {
        compare.querySelector('[data-load-rate]').textContent = num(savedRate) + ' IQD';
        compare.querySelector('[data-receipt-rate]').textContent = rate == null ? '—' : num(rate) + ' IQD';
        approveRate.disabled = rate == null;
      }
      lastInput = key;
      const amountError = !amount && amt.value.trim() && !decimalText(amt.value)
        ? 'ژمارەکە بەبێ جیاکەرەوەی هەزار بنووسە، وەک 24000 یان 12.50.'
        : amount <= 0 ? 'بڕی پارە بنووسە.' : amount >= 999999999 ? 'بڕی پارە زۆر گەورەیە.' : '';
      let error = dinars && !rate ? (fxIn.value.trim() ? uiText('نرخی یەک دۆلار بنووسە، وەک 1687.5.') : 'نرخی دۆلار بە دینار بنووسە.') : amountError;
      const field = dinars && !rate ? fxIn : amt;
      let received;
      if (!error) {
        // Both inputs have at most two decimals. Work in hundredths so an
        // exact half cent rounds up like PostgreSQL round(amount / fx, 2).
        const divisor = dinars ? cents(rate) : 100;
        received = Math.floor((cents(amount) * 100 + Math.floor(divisor / 2)) / divisor);
        if (!received) error = 'بڕەکە دوای گۆڕین بۆ دۆلار دەبێتە سفر.';
        else if (received >= 1e12) error = 'بڕی پارە زۆر گەورەیە.';
      }
      hint.textContent = error && (field === fxIn || amt.value.trim()) ? error : '';
      estimate.hidden = true;
      confirmBox.hidden = true;
      if (error) return { field, error };
      const projected = billingCents - received;
      estimate.dataset.state = projected < 0 ? 'credit' : projected > 0 ? 'due' : 'paid';
      estimate.querySelector('[data-received-usd]').textContent = usd(received / 100);
      estimate.querySelector('[data-result-label]').textContent = projected < 0 ? 'باڵانسی زیادە دوای پارەدان'
        : projected > 0 || charges.pending ? 'ماوە دوای پارەدان' : 'هەژمارەکە پاک دەبێتەوە';
      estimate.querySelector('[data-result-usd]').textContent = usd(Math.abs(projected) / 100);
      estimate.hidden = false;
      if (projected < 0 || !reconciles) {
        confirmBox.querySelector('[data-confirm-text]').textContent = projected < 0
          ? 'پشتڕاستی دەکەمەوە کە بڕی زیادە بۆ کڕیار بمێنێتەوە.' : 'هەژمارەکەم پشکنیوە و بڕی ماوە پشتڕاست دەکەمەوە.';
        confirmBox.hidden = false;
        if (!acknowledge.checked) return { field: acknowledge, error: 'تکایە باڵانسە نوێیەکە پشتڕاست بکەرەوە.' };
      }
      if (different && !approveRate.checked) {
        return { field: approveRate, error: 'نرخی بارەکە هەڵبژێرە یان نرخی وەسڵەکە پشتڕاست بکەرەوە.' };
      }
      return {};
    };
    // Only an explicit full-balance choice can move between currencies.
    cur.addEventListener('change', () => {
      const manual = !full && amt.value.trim();
      if (manual) amt.value = '';
      sync();
      if (manual) hint.textContent = 'جۆری دراو گۆڕا. بڕەکە دووبارە بنووسە.';
    });
    amt.addEventListener('input', () => { full = false; sync(); });
    fxIn.addEventListener('input', sync);
    reference.addEventListener('change', sync);
    compare.querySelector('[data-use-load-rate]').addEventListener('click', () => {
      const savedRate = selectedRate();
      if (cur.value !== 'IQD' || savedRate == null) return;
      fxIn.value = String(savedRate);
      sync();
      fxIn.focus();
    });
    f.querySelector('[data-all]').addEventListener('click', () => { full = true; sync(); });
    sync();
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = f.querySelector('button[type=submit]');
      if (btn.disabled) return;
      f.querySelector('[data-payment-error]')?.remove();
      const dinars = cur.value === 'IQD';
      const { field, error } = sync();
      if (error) {
        hint.textContent = error;
        field.focus();
        return;
      }
      const data = { customer_key: a.customer.key, currency: cur.value, amount: decimalText(amt.value), method: f.elements.method.value, received_on: f.elements.received_on.value, note: f.elements.note.value.trim() };
      if (dinars) {
        data.fx_iqd_per_usd = decimalText(fxIn.value);
        // Explicit historical/negotiated conversions stay with the signed
        // receipt. The default market rate must still be current on submit.
        if (a.market_fx?.id && Number(data.fx_iqd_per_usd) === fx) data.market_rate_id = a.market_fx.id;
      }
      if (f.elements.load_id.value) data.load_id = f.elements.load_id.value;
      btn.disabled = true;
      try {
        const r = await kit.post('record_payment', { ...data, request_id: requestId }, operator);
        if (!f.isConnected) return;
        kit.closeModal();
        kit.toast(r.payment.replayed ? 'پارەکە پێشتر تۆمار کراوە. دووبارە حیساب نەکرا.'
          : 'پارە تۆمارکرا: ' + usd(r.payment.amount_usd) + (r.payment.in_cash_book ? ' · لە صندوقی هەولێر' : ''));
        await account(r.account.customer.key, r.account);
      } catch (x) { paymentError(btn, x); }
    });
  }

  function voidModal(a, p) {
    const kit = K();
    const operator = window.gcStaffIdentity?.id;
    if (!p) return;
    const m = kit.modal('هەڵوەشاندنەوەی پارەدان', '<form class="gl-form" data-void-form novalidate>'
      + '<p>' + day(p.received_on) + ' · <b>' + U(receiptValue(p)) + '</b> · ' + esc(METHOD[p.method] || p.method) + '</p>'
      + '<p class="muted">پارەدانەکە ناسڕێتەوە؛ وەک هەڵوەشێنراوە دەمێنێتەوە' + (p.in_cash_book ? ' و لە صندوقی هەولێر بڕێکی پێچەوانە تۆمار دەکرێت' : '') + '.</p>'
      + '<div class="form-field"><label for="gcoReason">هۆکار</label><input id="gcoReason" class="field" maxlength="300" required placeholder="بۆ نموونە: دووجار تۆمارکرا"></div>'
      + '<div class="modal-foot"><button class="btn danger" type="submit">هەڵوەشاندنەوە</button><button class="btn" type="button" data-close>پاشگەزبوونەوە</button></div></form>');
    m.querySelector('[data-void-form]').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = e.currentTarget.querySelector('button[type=submit]');
      if (btn.disabled) return;
      e.currentTarget.querySelector('[data-payment-error]')?.remove();
      btn.disabled = true;
      try {
        const r = await kit.post('void_payment', { id: p.id, reason: m.querySelector('#gcoReason').value.trim() }, operator);
        if (!m.isConnected) return;
        kit.closeModal(); kit.toast('پارەدان هەڵوەشێنرایەوە');
        await account(r.account.customer.key, r.account);
      } catch (x) { paymentError(btn, x); }
    });
  }

  // A4 invoice (one load) or statement (every load) of a customer, printed from the page itself.
  let printCleanup = null;
  function printInvoice(a, loadId) {
    const kit = K();
    const lines = a.lines.filter((l) => !loadId || l.load_id === loadId);
    if (!lines.length && (loadId || !a.payments.some(p=>!p.voided_at))) { kit.toast('هیچ ڕیزێک نییە', 'bad'); return; }
    // The complete statement and current balance use the account's rate.
    // A single load keeps its own rate and never includes another load's debt.
    const fx = loadId ? receiptRate(lines[0]?.fx_iqd_per_usd ?? a.fx_iqd_per_usd) : accountRate(a);
    const charges = chargeSummary(lines, a.balance);
    const total = charges.waiting ? null : lines.reduce((sum, l) => sum + (pendingPrice(l) ? 0 : cents(l.amount_usd)), 0) / 100;
    const pays = a.payments.filter((p) => !p.voided_at && (!loadId || p.load_id === loadId));
    const loadCode = loadId ? lines[0].load_code : null;
    const no = 'GC-INV-' + (a.customer.gc_code || 'X').replace(/^GC-/, '') + '-' + (loadCode ? String(loadCode).replace(/[^\w-]+/g, '') : 'ALL') + '-' + kit.today().replace(/-/g, '');
    const unit = (l) => l.billing_unit === 'cbm' ? (l.cbm == null ? '—' : num(l.cbm, 3) + ' CBM') : (l.weight_kg == null ? '—' : num(l.weight_kg) + ' kg');
    const route = (l) => (kit.MODE[l.mode]?.[3] || '') + ' · ' + kit.oName(l.origin);
    printSheet('<div class="gco-inv">'
      + '<header><div class="gco-inv-brand"><img src="/invoice-logo.png" alt=""><div><b>Globall Cloud</b><small>بار و گواستنەوە · هەولێر</small></div></div>'
      + '<div class="gco-inv-title"><h2>' + (loadId ? 'پسووڵەی بار' : 'کەشفی هەژماری بارەکان') + '</h2><span dir="ltr" translate="no">' + esc(no) + '</span><span>' + day(new Date().toISOString()) + '</span></div></header>'
      + '<section class="gco-inv-to"><div><small>بۆ</small><b>' + (a.customer.gc_code ? '<bdi dir="ltr">' + esc(a.customer.gc_code) + '</bdi> · ' : '') + '<bdi translate="no">' + esc(a.customer.name) + '</bdi>' + '</b>' + (a.customer.whatsapp_phone ? '<span dir="ltr">' + esc(a.customer.whatsapp_phone) + '</span>' : '') + '</div>'
      + (loadId ? '<div><small>بار</small><b dir="ltr">' + esc(loadCode) + '</b><span>' + esc(route(lines[0])) + '</span></div>' : '') + (lines.length && fx && total != null ? '<div><small>نرخی دۆلار</small><b dir="ltr">1$ = ' + esc(num(fx)) + ' IQD</b></div>' : '') + '</section>'
      + (lines.length ? '<table><thead><tr><th>#</th>' + (loadId ? '' : '<th>بار</th>') + '<th>جۆری کاڵا</th><th>کارتۆن</th><th>کێش / قەبارە</th><th>نرخی یەکە</th><th>کۆ ($)</th><th>دۆخ</th></tr></thead><tbody>'
      + lines.map((l, n) => '<tr><td>' + (n + 1) + '</td>' + (loadId ? '' : '<td dir="ltr">' + esc(l.load_code || '') + '</td>') + '<td dir="ltr">' + esc(l.item_type) + '</td><td>' + esc(num(l.boxes, 0)) + '</td><td dir="ltr">' + esc(unit(l)) + '</td>'
        + '<td dir="ltr">' + (l.rate_usd_per_kg == null ? '—' : esc(num(l.rate_usd_per_kg)) + '$') + '</td><td dir="ltr"><b>' + esc(usd(pendingPrice(l) ? null : l.amount_usd)) + '</b></td><td>' + (pendingPrice(l) ? 'چاوەڕێی نرخ' : esc((kit.PAY[l.payment_status] || kit.PAY.unpaid)[0])) + '</td></tr>').join('')
      + '</tbody></table>' : '')
      + '<section class="gco-inv-sum"><div><span>' + (charges.pending ? charges.billedLabel : 'کۆی گشتی') + '</span><b dir="ltr">' + esc(usd(total)) + '</b></div>' + (lines.length && fx && total != null ? '<div><span>بە دینار</span><b dir="ltr">' + esc(iqd(dinarEstimate(total, fx))) + '</b></div>' : '')
      + (loadId ? '' : '<div><span>دراوە</span><b dir="ltr">' + esc(usd(a.balance.paid_usd)) + '</b></div><div class="due" data-balance="' + (a.balance.due_usd > 0 ? 'due' : a.balance.due_usd < 0 ? 'credit' : 'clear') + '"><span>' + charges.dueLabel + '</span><b dir="ltr">' + esc(usd(charges.due)) + '</b></div>')
      + '</section>'
      + (pays.length ? '<section class="gco-inv-pay"><h3>پارەدانەکان</h3><table><thead><tr>'
        + '<th scope="col">بەروار</th>' + (loadId ? '' : '<th scope="col">بار</th>')
        + '<th scope="col">بڕی پارەدان</th><th scope="col">شێواز</th></tr></thead><tbody>'
        + pays.map(p => '<tr><td>' + U(day(p.received_on)) + '</td>' + (loadId ? '' : '<td>' + U(p.load_code || '—') + '</td>')
          + '<td>' + receiptCell(p) + '</td><td>' + esc(METHOD[p.method] || '—') + '</td></tr>').join('') + '</tbody></table></section>' : '')
      + (charges.pending ? '<p class="gco-inv-note">کاڵای بێ کێش، قەبارە یان نرخ لە کۆی ئێستادا نییە.</p>' : '')
      + '<footer>سوپاس بۆ متمانەتان · Globall Cloud · globallcloud.com</footer></div>');
  }

  // Print one A4 sheet from the page itself (no pop-up). An iPhone says that printing has ended while its print window is still open,
  // and draws the page again when the paper is changed there: the sheet stays in the page, unseen, until the page is touched.
  function printSheet(html, { landscape = false } = {}) {
    printCleanup?.();
    const sheet = document.createElement('div');
    sheet.id = 'gcoPrintSheet';
    sheet.setAttribute('aria-hidden', 'true');
    sheet.innerHTML = html;
    const pageCss = document.createElement('style');
    pageCss.id = 'gcoPrintPage';
    pageCss.textContent = '@page{size:A4' + (landscape ? ' landscape' : '') + ';margin:12mm}';
    document.head.appendChild(pageCss);
    window.GCLocale?.apply(sheet);
    document.body.appendChild(sheet);
    document.documentElement.classList.add('gco-printing');
    const done = printCleanup = () => {
      printCleanup = null;
      window.removeEventListener('pointerdown', done, true);
      window.removeEventListener('keydown', done, true);
      document.documentElement.classList.remove('gco-printing');
      sheet.remove(); pageCss.remove();
    };
    const img = sheet.querySelector('img');
    const go = () => requestAnimationFrame(() => requestAnimationFrame(() => {
      if (printCleanup !== done) return;
      window.print();
      setTimeout(() => {
        if (printCleanup !== done) return;
        window.addEventListener('pointerdown', done, true);
        window.addEventListener('keydown', done, true);
      }, 600);
    }));
    if (img && !img.complete) { img.addEventListener('load', go, { once: true }); img.addEventListener('error', go, { once: true }); } else go();
  }

  // ---------- 📊 dashboard ----------
  // The dashboard API sums known charges and carrier rates even when
  // other lines have no measurements or price. A subtotal is useful, but
  // subtracting two partial sums cannot establish a profit or a loss.
  function marginRow(l, loadRow) {
    const hasLines = l.lines > 0;
    const missingMeasure = l.unweighed > 0;
    const partial = missingMeasure || l.unpriced > 0;
    const unknownCost = missingMeasure || l.missing_carrier_rates > 0;
    const agreed = cents(l.amount_usd) - cents(l.carrier_cost_usd) === cents(l.profit_usd);
    const ready = hasLines && !partial && !unknownCost && agreed && l.margin_state !== 'incomplete';
    const note = text => text ? '<small class="gco-margin-note">' + esc(text) + '</small>' : '';
    const amount = hasLines && (!partial || l.amount_usd > 0) ? l.amount_usd : null;
    const cost = hasLines && !unknownCost ? l.carrier_cost_usd : null;
    const measure = l.mode === 'sea' ? 'قەبارەی بار دیاری نەکراوە' : 'کێشی بار دیاری نەکراوە';
    const saleNote = hasLines && partial ? (amount == null ? 'چاوەڕێی نرخ' : 'کۆی کاڵای نرخدراو') : '';
    const costNote = missingMeasure ? measure : l.missing_carrier_rates ? 'نرخی گواستنەوە کەمە' : '';
    const status = !hasLines ? 'هیچ کاڵایەک لەم بارەدا نییە.' : partial || unknownCost ? 'قازانج هێشتا دیار نییە'
      : !agreed || !ready ? 'کۆی بڕەکان بپشکنە' : l.margin_state === 'confirmed_cost' ? 'تێچووی گواستنەوە پشتڕاست کراوە' : 'خەمڵاندن پێش خەرجیی تر';
    const tone = !ready || !l.profit_usd ? '' : l.profit_usd < 0 ? 'gco-due' : 'gco-ok';
    // paid_usd here is the value of rows with payment_status = paid.
    // Today's actual receipts, including partial payments, are above.
    return loadRow(l, '<td>' + U(usd(amount)) + note(saleNote) + '</td>'
      + '<td>' + U(usd(cost)) + note(costNote) + '</td>'
      + '<td data-margin="' + (ready ? 'ready' : 'pending') + '"><b class="' + tone + '">' + U(usd(ready ? l.profit_usd : null)) + '</b>' + note(status) + '</td>'
      + '<td>' + U(usd(hasLines && (!partial || l.paid_usd > 0) ? l.paid_usd : null)) + '</td>');
  }

  function marginPanel(rows, loadRow) {
    const intro = '<section class="card gco-margins"><div class="card-head"><h3>قازانج پێش خەرجیی تر</h3>'
      + '<button type="button" class="btn small-btn" data-margin-only aria-controls="gcoMargins" aria-pressed="false" hidden>'
      + '<span>تەنها بارە ناتەواوەکان</span> <bdi dir="ltr"></bdi></button></div>';
    if (!rows.length) return intro + '<div class="empty gl-small-empty">هێشتا هیچ بارێک نەنێردراوە</div></section>';
    return intro + '<p class="muted gco-margin-rule">کرێی کڕیاران دوای کەمکردنەوەی تێچووی گواستنەوە. بۆ وردەکاری بارەکە بکەرەوە.</p>'
      + '<div class="table-wrap"><table id="gcoMargins" class="table gl-table compact"><thead><tr>'
      + '<th>بار</th><th>ڕێگا</th><th>پارەی کڕیاران</th><th>تێچوو</th><th>قازانج</th><th>بەهای ڕیزە پارەدراوەکان</th></tr></thead><tbody>'
      + rows.map(l => marginRow(l, loadRow)).join('') + '</tbody></table></div>'
      + '<p class="muted gco-margin-rule">بەهای ڕیزە پارەدراوەکان تەنها کاڵای تەواو پارەدراو دەگرێتەوە. پارەدانی بەشەکی لە ڕۆژی وەرگرتندا هەژمار دەکرێت.</p></section>';
  }

  function bindMarginFilter(v, state) {
    const filter = v.querySelector('[data-margin-only]');
    if (!filter) return;
    const rows = Array.from(v.querySelectorAll('#gcoMargins [data-margin]'));
    const pending = rows.filter(cell => cell.dataset.margin === 'pending').length;
    if (!pending || pending === rows.length) return;
    filter.querySelector('bdi').textContent = num(pending, 0);
    filter.hidden = false;
    const apply = active => {
      state.pendingOnly = active;
      filter.setAttribute('aria-pressed', String(active));
      for (const cell of rows) cell.closest('tr').hidden = active && cell.dataset.margin === 'ready';
    };
    filter.addEventListener('click', () => apply(!state.pendingOnly));
    apply(state.pendingOnly);
  }

  function completeDashboard(r) {
    const t = r.totals, m = r.money;
    return r.can && Array.isArray(r.received) && r.received.length === 7
      && r.received.every(d => d?.date && finiteFields(d, ['lines', 'customers', 'parcels', 'cartons']))
      && Array.isArray(r.arrived) && Array.isArray(r.in_transit) && Array.isArray(r.receiving)
      && finiteFields(t, ['received_today_lines','received_today_cartons','received_today_parcels','receiving_loads',
        'in_transit_loads','in_transit_boxes','in_transit_kg','awaiting_weigh'])
      && (r.can.money ? Array.isArray(m?.loads) && Array.isArray(m.top_debtors)
        && m.loads.every(l => l?.id && l.load_code
          && ['lines','unpriced','unweighed','missing_carrier_rates'].every(k => Number.isSafeInteger(l[k]) && l[k] >= 0)
          && finiteFields(l, ['amount_usd','carrier_cost_usd','profit_usd','paid_usd']))
        && new Set(m.loads.map(l => l.id)).size === m.loads.length
        && finiteFields(m, ['total_due_usd','debtors','paid_today_usd','paid_month_usd']) : !m);
  }
  async function dashboard(options, focusLoad) {
    const kit = K();
    const state = { pendingOnly: options?.pendingOnly === true };
    setPage('dashboard', state);
    const r = await report('?view=dashboard', completeDashboard);
    if (!r) return;
    kit.state.can = r.can || kit.state.can;
    const can = kit.state.can, t = r.totals, money = r.money;
    const maxDay = Math.max(1, ...r.received.map((d) => d.lines));
    // The API sums only recorded origin weights, using 0 for no measurements.
    const originKg = v => Number.isFinite(Number(v)) && Number(v) > 0 ? kit.kg(v) : '—';
    const transit = U(num(t.in_transit_boxes, 0)) + ' <span>کارتۆن</span>'
      + (t.in_transit_loads ? ' · <span>کێشی سەرەتایی تۆمارکراو</span> <span data-transit-weight>' + originKg(t.in_transit_kg) + '</span>' : '');
    // Never fall back to the legacy count of weighed but undelivered rows.
    const known = n => Number.isSafeInteger(n) && n >= 0;
    const allReady = r.arrived.length === 0 ? 0 : r.arrived.every(l => known(l.ready_lines))
      && t.ready_lines === r.arrived.reduce((n,l) => n + l.ready_lines, 0) ? t.ready_lines : null;
    const progress = v => allReady == null ? '<span>پشکنینی ڕادەستکردن بەردەست نییە</span>' :
      [['decision_lines','چاوەڕێی بڕیاری کڕیار'],['held_lines','بە داوای کڕیار ڕاگیراوە'],
       ['assigned_lines','سپێردراوە بۆ گەیاندن'],['review_lines','پێویستی بە پشکنینە']]
        .filter(([key]) => known(v[key]) && v[key] > 0)
        .map(([key,label]) => U(num(v[key],0)) + ' <span>' + esc(uiText(label)) + '</span>').join(' · ');
    const readyCell = l => {
      const note = progress(l);
      return (allReady == null ? '—' : l.ready_lines ? '<span class="pill">' + U(num(l.ready_lines,0)) + '</span>' : '0')
        + (note ? '<div class="muted gco-release-note">' + note + '</div>' : '');
    };
    const units = (parcels, cartons) => '<span data-parcels>' + U(num(parcels, 0)) + ' <span>پارسێلەکان</span></span> · <span data-cartons>' + U(num(cartons, 0)) + ' <span>کارتۆن</span></span>';
    const tile = (label, value, sub, cls = '') => '<div class="kpi ' + cls + '"><span>' + esc(label) + '</span><strong dir="ltr">' + esc(value) + '</strong>' + (sub ? '<small>' + sub + '</small>' : '') + '</div>';
    const loadRow = (l, cells) => '<tr data-load="' + esc(l.id) + '" tabindex="0"><td><b>' + ltr(l.load_code) + '</b></td><td>' + kit.routeBadge(l) + '</td>' + cells + '</tr>';
    const v = kit.view();
    v.innerHTML = '<div class="gl gco">' + backBar('📊 داشبۆردی بارەکان', 'بارەکان · داشبۆرد · ' + r.today)
      + '<div class="grid-kpi gl-kpi">'
      + tile('ڕیزی وەرگیراوی ئەمڕۆ', num(t.received_today_lines, 0), units(t.received_today_parcels, t.received_today_cartons))
      + tile('بار لە وەرگرتندا', num(t.receiving_loads, 0))
      + tile('بار لە ڕێگا', num(t.in_transit_loads, 0), transit)
      + tile('ڕیزی چاوەڕێی کێشان لە هەولێر', num(t.awaiting_weigh, 0), '', t.awaiting_weigh ? 'gco-kpi-due' : '')
      + tile('ڕیزی ئامادەی گەیاندن', allReady == null ? '—' : num(allReady, 0), progress(t), allReady ? 'gco-kpi-warn' : '')
      + (money ? tile('قەرزی ماوەی کڕیاران', usd(money.total_due_usd), U(num(money.debtors, 0)) + ' کڕیار', money.total_due_usd > 0 ? 'gco-kpi-due' : '')
        + tile('پارەی وەرگیراوی ئەمڕۆ', usd(money.paid_today_usd), 'ئەم مانگە: ' + U(usd(money.paid_month_usd))) : '')
      + '</div>'
      + '<div class="two-col gl-two">'
      + '<div class="card"><div class="card-head"><h3>وەرگرتنی 7 ڕۆژی ڕابردوو</h3><span class="muted">ڕیزی کاڵا · کڕیار · پارسێل · کارتۆن</span></div><p class="muted gco-hint" data-days-explained>پارسێل بە ڕۆژی وەرگرتن دەژمێردرێت. کارتۆن بە ڕۆژی داخستن یان تۆمارکردنی ستیکەری کۆگا دەژمێردرێت.</p><div class="gco-days">'
      + r.received.map((d) => '<div class="gco-day"><span>' + day(d.date) + '</span><span class="gco-daybar"><i style="width:' + Math.round(d.lines / maxDay * 100) + '%"></i></span><b>' + U(num(d.lines, 0)) + '</b><small>' + U(num(d.customers, 0)) + ' <span>کڕیار</span> · ' + units(d.parcels, d.cartons) + '</small></div>').join('')
      + '</div></div>'
      + '<div class="card"><div class="card-head"><h3>🚚 بار لە ڕێگا</h3></div>' + (r.in_transit.length ? '<div class="table-wrap"><table class="table gl-table compact"><thead><tr><th>بار</th><th>ڕێگا</th><th>نێردرا</th><th>ڕۆژ</th><th>کارتۆن</th><th>کێشی سەرەتایی</th></tr></thead><tbody>'
        + r.in_transit.map((l) => loadRow(l, '<td>' + kit.dispatchTime(l.shipped_at) + '</td><td><b>' + U(num(l.days_on_way, 0)) + '</b></td><td>' + num(l.boxes, 0) + '</td><td>' + originKg(l.dubai_weight_kg) + '</td>')).join('') + '</tbody></table></div>' : '<div class="empty gl-small-empty">هیچ بارێک لە ڕێگا نییە</div>') + '</div>'
      + '</div>'
      + '<div class="two-col gl-two">'
      + '<div class="card"><div class="card-head"><h3>📍 لە هەولێر</h3>' + (can.erbil ? '<button class="btn small-btn" data-op-scan>📥 سکان</button>' : '') + '</div>' + (r.arrived.length ? '<div class="table-wrap"><table class="table gl-table compact"><thead><tr><th>بار</th><th>ڕێگا</th><th>گەیشت</th><th>چاوەڕێی کێشان</th><th>ئامادەی گەیاندن</th><th>گەیەندراو</th></tr></thead><tbody>'
        + r.arrived.map((l) => loadRow(l, '<td>' + kit.statusPill(l.status, null, l) + kit.receiptShort(l) + day(l.arrived_at) + '</td><td>' + (l.awaiting_weigh ? '<span class="pill warn">' + l.awaiting_weigh + '</span>' : '0') + '</td><td>' + readyCell(l) + '</td><td>' + num(l.delivered_lines, 0) + '/' + num(l.lines, 0) + '</td>')).join('') + '</tbody></table></div>' : '<div class="empty gl-small-empty">هیچ بارێک لە هەولێر چاوەڕێ ناکات</div>') + '</div>'
      + '<div class="card"><div class="card-head"><h3>📦 لە وەرگرتندا</h3></div>' + (r.receiving.length ? '<div class="table-wrap"><table class="table gl-table compact"><thead><tr><th>بار</th><th>ڕێگا</th><th>کرایەوە</th><th>کڕیار</th><th>کارتۆن</th></tr></thead><tbody>'
        + r.receiving.map((l) => loadRow(l, '<td>' + day(l.opened_at) + '</td><td>' + num(l.customers, 0) + '</td><td>' + num(l.boxes, 0) + '</td>')).join('') + '</tbody></table></div>' : '<div class="empty gl-small-empty">هیچ بارێک لە وەرگرتندا نییە</div>') + '</div>'
      + '</div>'
      + (money ? '<div class="two-col gl-two gco-finance-grid">' + marginPanel(money.loads, loadRow)
        + '<div class="card"><div class="card-head"><h3>🧾 زۆرترین قەرز</h3><button class="btn small-btn" data-op-accounts>هەموو قەرزداران</button></div>' + (money.top_debtors.length ? '<div class="table-wrap"><table class="table gl-table compact"><thead><tr><th>کڕیار</th><th>ماوە</th><th>دوایین پارەدان</th></tr></thead><tbody>'
          + money.top_debtors.map((d) => '<tr data-acc="' + esc(d.key) + '" tabindex="0"><td><b>' + (d.gc_code ? ltr(d.gc_code) : 'بێ کۆدی GC') + '</b><span class="gl-name">' + esc(d.name || '') + '</span></td><td><b class="gco-due">' + U(usd(d.due_usd)) + '</b></td><td>' + (d.last_payment_on ? day(d.last_payment_on) : '—') + '</td></tr>').join('') + '</tbody></table></div>' : '<div class="empty gl-small-empty">هیچ قەرزێک نییە</div>') + '</div>'
        + '</div>' : '')
      + '</div>';
    const head = v.querySelector('[data-head-actions]');
    kit.fitTables(v);
    bindMarginFilter(v, state);
    head.innerHTML = (can.erbil ? '<button class="btn" data-op-scan>📥 سکانی هەولێر</button>' : '') + (can.deliver || can.rates ? '<button class="btn" data-op-deliver>🚚 گەیاندن</button>' : '') + '<button class="btn" data-op-reload aria-label="نوێکردنەوە">↻</button>';
    bindBack(v);
    v.querySelectorAll('[data-op-scan]').forEach((b) => b.addEventListener('click', () => erbilScan(null).catch(bad)));
    v.querySelector('[data-op-deliver]')?.addEventListener('click', () => delivery().catch(bad));
    v.querySelector('[data-op-reload]').addEventListener('click', () => dashboard(state).catch(kit.fail));
    v.querySelector('[data-op-accounts]')?.addEventListener('click', () => accounts().catch(bad));
    const { back, backLabel } = kit.state;
    const rows = Array.from(v.querySelectorAll('tr[data-load]'));
    for (const row of rows) {
      const id = row.dataset.load;
      const fromMargins = Boolean(row.closest('#gcoMargins'));
      const go = () => kit.openLoadFrom(id, () => {
        // Restore the original branch, not a chain of dashboard callbacks.
        Object.assign(kit.state, { back, backLabel });
        return dashboard(state, fromMargins ? id : null);
      }, 'داشبۆرد').catch(kit.fail);
      row.addEventListener('click', go);
      row.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.repeat) go(); });
    }
    if (focusLoad) {
      const current = rows.find(row => row.closest('#gcoMargins') && !row.hidden && row.dataset.load === focusLoad);
      (current || v.querySelector('[data-margin-only]:not([hidden])') || head.querySelector('[data-op-reload]')).focus();
    }
    v.querySelectorAll('tr[data-acc]').forEach((tr) => { const go = () => account(tr.dataset.acc,null,tr,true).catch(bad); tr.addEventListener('click', go); tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); }); });
  }

  window.gcCargoOps = Object.freeze({ loading, erbilScan, bulkReceive, erbilActions, startErbil, resumeDubai, startDubai, startDubaiLabel, newSession, receiptList, erbilOwner, openPacking, pending, delivery, accounts, account, dashboard, printInvoice, printSheet, scannerInput, scannerCharacter: KEY_CHAR, parcelCode, SKIP, UNREAD, errorText: err, weigh, weighLeft, typedNumber });
})();
