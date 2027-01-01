// Staff cargo photos. Local decoding, review and explicit device sharing.
// No camera frames or private URLs are sent to an external recognition service.
(() => {
  'use strict';
  if (window.gcCargoPhotos?.snapshots) return;
  const kit = () => window.gcCargoKit;
  const reader = () => window.gcLabelReader;
  const txt = (ku, ar, en) => ({ ar, en }[document.documentElement.lang.split('-')[0]] || ku);
  const esc = s => kit().esc(String(s ?? ''));
  const number = value => String(value || '').normalize('NFKC').toUpperCase()
    .replace(/[\u0660-\u0669\u06f0-\u06f9]/g, c => String(c.charCodeAt(0) & 15))
    .replace(/[\s\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]/g, '');
  const valid = n => /^[A-Z0-9][A-Z0-9._/-]{3,59}$/.test(n) && !/^GCN?-/.test(n) &&
    !reader()?.internalCode?.(n) && !reader()?.isShopOrder?.(n) && !reader()?.joinedWaybills?.(n);
  const active = (node, actor) => Boolean(node.isConnected && actor && actor === window.gcStaffIdentity?.id);
  const duplicateText = () => txt('ژمارە دووبارەیە، تەنها یەک پارچە حساب دەکرێت', 'رقم مكرر، تُحسب قطعة واحدة فقط', 'Repeated number, counted once');
  const missingText = () => txt('ژمارەکە بنووسە یان دووبارە سکان بکە', 'اكتب الرقم أو أعد المسح', 'Enter the number or scan again');
  const wrongText = () => txt('کۆدی کڕیار ناگونجێت. وێنەکە بپشکنە.', 'رمز العميل غير مطابق. تحقق من الصورة.', 'Customer code mismatch. Check this photo.');
  const multiText = () => txt('چەند بارکۆدێک هەیە. یەک لیبڵ وێنە بگرە.', 'أكثر من بوليصة. صوّر ملصقاً واحداً.', 'Multiple waybills. Photograph a single label.');
  const retryText = () => txt('خوێندنەوەی ژمارە', 'قراءة الرقم', 'Read number');
  const needsReview = row => row.check || row.checkOwner;
  const reviewText = row => row?.checkOwner
    ? txt('کۆدی GC ناڕوونە. لەگەڵ لیبڵ بیپشکنە.', 'رمز GC غير واضح. راجعه على الملصق.', 'GC unclear. Check the label.')
    : txt('ژمارەکە بپشکنە', 'راجع الرقم', 'Check number');
  const trackingText = () => txt('تراک نەمبەر', 'رقم التتبع', 'Tracking number');
  const loading = () => txt('خوێندنەوەی لیبڵ…', 'قراءة الملصق…', 'Reading label…');
  const piecesText = () => txt('پارچە', 'قطعة', 'pieces');
  const sameGC = (a, b) => (reader()?.customerCode?.(a) || number(a)) === (reader()?.customerCode?.(b) || number(b));
  const hasConflict = (row, owner) => row.owners?.length > 1 || Boolean(owner && row.owners?.some(code => !sameGC(code, owner)));
  // Every retry is the same photo. A timeout or a partial read cannot
  // clear a conflicting customer or make two parcels into one parcel.
  function recordLabel(row, out) {
    row.owners = [...new Set([...(row.owners || []), ...(out.owners || [])])];
    row.multiple = row.multiple || out.multiple === true;
    // Correcting a tracking number cannot approve uncertain GC print.
    if (out.owners?.length) row.checkOwner = !out.certain;
  }
  const scanRead = async (file, full = false) => {
    const lr = reader();
    if (!lr?.read) return {};
    const out = await lr.read(file, { photoOnly: !full });
    const parsed = number(out?.tracking);
    const allowed = valid(parsed) && !out.sticker && !lr.retailFormat?.(out.format);
    const strong = allowed && (lr.carrierOf?.(parsed) || out.sscc || out.numericWaybill);
    // A weak or OCR-only result remains a suggestion until the operator reviews it.
    return { code: allowed ? parsed : '', evidence: out.trackingMethod || 'barcode',
      check: Boolean(allowed && (!strong || out.trackingMethod === 'ocr')),
      owners: [...new Set([...(out.gcCodes || []), out.gc].filter(Boolean))],
      certain: out.gcCertain === true && out.gcMethod !== 'ocr-loose', carrier: out.carrier || '' };
  };
  // One decoder at a time, including a retry while another photo is queued.
  let decoding = Promise.resolve();
  function readOne(file, current, full = false, fallback = false) {
    const job = decoding.then(async () => {
      if (!current()) return {};
      let out;
      try {
        out = await scanRead(file, full);
        if (fallback && !full && !out.code && current()) {
          const extra = await scanRead(file, true);
          out = { ...extra, owners: [...new Set([...(out.owners || []), ...(extra.owners || [])])] };
        }
        return out;
      } catch (err) {
        return { ...out, multiple: err?.message === 'label_multiple_parcels' };
      }
    });
    decoding = job.catch(() => {});
    return job;
  }

  function inputHtml(i, code, locked = false) {
    const name = trackingText() + ' ' + (i + 1);
    return '<div class="gcp-waybill" translate="no"><label>' + esc(name) +
      '<input class="field" data-photo-code="' + i + '" aria-label="' + esc(name) + '" dir="ltr" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="64" placeholder="JTE… / 50…" value="' +
      esc(code) + '"' + (locked ? ' readonly' : '') + '></label><small role="status" data-code-note></small>' +
      (locked ? '' : '<button type="button" class="btn small-btn" data-read-code="' + i + '">' + retryText() +
        '</button><button type="button" class="btn small-btn" data-confirm-code="' + i + '" hidden>' +
        txt('پشتڕاستە', 'تأكيد', 'Confirm') + '</button>') + '</div>';
  }

  // Entering boxes reclassifies units, it never adds to the parcel count.
  // A later photo can add another piece without undoing a deliberate split.
  function linkCounts(boxes, pieces, note, onChange) {
    let total = null;
    const read = input => /^\d+$/.test(input.value) ? Number(input.value) : NaN;
    const allowed = (b, p) => b >= 0 && p >= 0 && b <= 9999 && p <= 99999 && b + p === total;
    const valid = () => total === null || (total > 0 && allowed(read(boxes), read(pieces)));
    const paint = () => {
      const problem = Boolean(total && !valid());
      note.hidden = !total;
      note.classList.toggle('gcp-warn', problem);
      note.textContent = !total ? '' : problem
        ? txt('کۆی بۆکس و پارچە دەبێت بکاتە ', 'يجب أن يكون مجموع الصناديق والقطع ', 'Boxes and pieces must add up to ') + total
        : txt('کۆی گشتی ', 'المجموع ', 'Total ') + total + ' · ' +
          txt('یەک ژمارە بگۆڕە، ئەوی تر خۆکار هەژمار دەکرێت.', 'غيّر أحد العددين وسيُحسب الآخر تلقائياً.', 'Edit either count and the other adjusts automatically.');
      for (const input of [boxes, pieces]) {
        if (problem) input.setAttribute('aria-invalid', 'true');
        else input.removeAttribute('aria-invalid');
      }
      onChange?.(total, valid());
    };
    for (const input of [boxes, pieces]) input.addEventListener('input', () => {
      if (!total) return;
      const value = read(input);
      if (value >= 0 && value <= total) {
        const other = input === boxes ? pieces : boxes;
        other.value = String(total - value);
      }
      paint();
    });
    const maxima = [boxes.max, pieces.max];
    return {
      valid,
      set(count, initial = 0) {
        if (count === total) return;
        const b = total === null || count === 0 ? initial : read(boxes);
        total = count;
        [boxes, pieces].forEach((input, i) => {
          input.max = total === null ? maxima[i] : String(Math.min(Number(maxima[i]), total));
        });
        if (count !== null) {
          boxes.value = Number.isFinite(b) ? String(b) : '';
          pieces.value = b <= count ? String(count - b) : '';
        }
        paint();
      },
    };
  }

  const splitTitle = () => txt('گۆڕینی پارچە و بۆکس', 'تعديل القطع والصناديق', 'Adjust pieces and boxes');
  function canSplit(item, load) {
    return Boolean(item?.id && item.updated_at && item.load_id === load?.id &&
      kit().routeOf(load).origin === 'dubai' && load.status === 'receiving' &&
      !load.registered_in_erbil && !item.registered_in_erbil && !item.erbil_arrived_at &&
      !item.delivered_at && !Number(item.packed_parcels) && !Number(item.scanned) && Number(item.boxes) + Number(item.pieces) > 0);
  }
  function splitButton(item, load) {
    return canSplit(item, load) ? '<button type="button" class="btn gcp-split" translate="no" data-split-line="' +
      esc(item.id) + '">' + splitTitle() + '</button>' : '';
  }

  function split({ actor, item, load, done, uncertain }) {
    if (!canSplit(item, load)) return;
    const label = [item.gc_code, item.customer_label, item.item_type].filter(Boolean).map(esc).join(' · ');
    const ui = panel(actor, splitTitle(),
      '<b dir="auto">' + label + '</b><small>' +
      txt('ئەم گۆڕانکارییە بۆ هەموو ئەم ڕیزەیە لە بارەکەدا. وێنە و تراک نەمبەرەکان دەمێننەوە.',
        'يسري التعديل على السطر بأكمله في هذه الشحنة. تبقى الصور وأرقام التتبع محفوظة.',
        'This changes the whole line in this load. Photos and tracking numbers stay linked.') +
      '</small><form data-split-form novalidate><div class="gcp-counts">' +
      '<label for="gcpBoxes">' + txt('بۆکس (کارتۆن)', 'صناديق', 'Boxes') +
      '<input id="gcpBoxes" class="field" type="number" inputmode="numeric" min="0" max="9999" required aria-describedby="gcpSplitNote"></label>' +
      '<label for="gcpPieces">' + piecesText() +
      '<input id="gcpPieces" class="field" type="number" inputmode="numeric" min="0" max="99999" required aria-describedby="gcpSplitNote"></label></div>' +
      '<small class="gcp-note" id="gcpSplitNote" role="status"></small><small class="gcp-warn" role="alert"></small>' +
      '<button type="submit" class="btn primary">' + txt('پاشەکەوتکردن', 'حفظ', 'Save counts') + '</button></form>');
    if (!ui) return;
    const { wrap, current, close } = ui;
    const form = wrap.querySelector('form'), save = form.querySelector('button');
    const boxes = form.querySelector('#gcpBoxes'), pieces = form.querySelector('#gcpPieces');
    const error = form.querySelector('[role=alert]');
    const counts = linkCounts(boxes, pieces, form.querySelector('[role=status]'), (_, ok) => {
      save.disabled = !ok || Number(boxes.value) === item.boxes;
    });
    counts.set(Number(item.boxes) + Number(item.pieces), Number(item.boxes));
    boxes.focus(); boxes.select();
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (!current() || save.disabled || !counts.valid()) return;
      const b = Number(boxes.value), p = Number(pieces.value);
      const back = wrap.querySelector('[data-photo-back]');
      const dismiss = wrap.closest('.gl-modal').querySelector('.modal-head [data-close]');
      form.setAttribute('aria-busy', 'true');
      if (dismiss) dismiss.disabled = true;
      save.disabled = boxes.disabled = pieces.disabled = back.disabled = true;
      error.textContent = '';
      let result;
      try {
        result = await kit().post('split_units', { id: item.id, load_id: load.id,
          expected_updated_at: item.updated_at, boxes: b, pieces: p }, actor);
        const row = result?.item;
        if (!result?.ok || row?.id !== item.id || row.load_id !== load.id || row.boxes !== b || row.pieces !== p ||
            row.directory_customer_id !== item.directory_customer_id || row.customer_label !== item.customer_label ||
            row.gc_code !== item.gc_code || !row.updated_at) throw Error('split_changed');
      } catch {
        if (!current()) return;
        // The response may have been lost after a successful write.
        // Never repeat a stale change; fetch the line again first.
        error.textContent = txt('گۆڕانەکە پشتڕاست نەکرایەوە. ڕیزەکە دووبارە بکەرەوە و ژمارەکان بپشکنە.',
          'لم يتم تأكيد التعديل. افتح السطر مجدداً وتحقق من الأعداد.',
          'Change not confirmed. Reopen the line and check the counts.');
        back.disabled = false;
        void uncertain?.();
        return;
      } finally {
        form.removeAttribute('aria-busy');
        if (dismiss) dismiss.disabled = false;
      }
      if (!current()) return;
      close();
      kit().toast(txt('ژمارەکان پاشەکەوت کران', 'تم حفظ الأعداد', 'Counts saved'));
      await done(result);
    });
  }

  function intake({ root, photos, owner, main, setMain, onCount, suggest }) {
    const actor = window.gcStaffIdentity?.id;
    const origin = Boolean(main);
    const host = root.querySelector('.gl-photos');
    const bar = document.createElement('div');
    bar.className = 'gcp-auto';
    bar.setAttribute('translate', 'no');
    bar.innerHTML = '<label class="gl-check"><input type="checkbox" data-photo-pieces' + (origin ? ' checked' : '') + '><span>' +
      (origin ? txt('وێنە و تراک نەمبەر · هەر ژمارەیەک یەک پارچەیە', 'صورة ورقم تتبع · كل رقم قطعة واحدة', 'Photo and tracking · one piece per number') :
        txt('خوێندنەوەی تراک نەمبەری وێنەکان', 'قراءة أرقام التتبع من الصور', 'Read tracking numbers from photos')) +
      '</span></label><small data-count role="status"></small><button class="btn small-btn" type="button" data-issue hidden>' +
      txt('پشکنینی وێنە', 'مراجعة الصورة', 'Review photo') + '</button>' +
      '<button class="btn small-btn" type="button" data-photo-end hidden>' +
      txt('چوون بۆ دوگمەی تۆمارکردن', 'الانتقال إلى زر الحفظ', 'Go to save button') + '</button>';
    const jump = bar.querySelector('[data-photo-end]');
    jump.addEventListener('click', () => root.querySelector('.gl-submit')?.scrollIntoView({ block: 'center' }));
    host.prepend(bar);
    const mode = bar.querySelector('input'), note = bar.querySelector('[data-count]'), issue = bar.querySelector('[data-issue]');
    const rows = new Map(), files = photos.files;
    const thumbs = host.querySelector('[data-thumbs]');
    let generation = 0, first = null, assigned = '', editing = false, syncing = false, problem = -1, picked = false;
    const enabled = () => Boolean(mode.checked && picked && files.length);
    const codes = () => files.map(f => number(rows.get(f)?.code));
    const ownerNow = () => owner?.() || '';
    const belongs = file => files.includes(file) && active(root, actor) && !root.hidden;
    const sync = () => {
      const row = enabled() ? rows.get(files[0]) : null;
      if (!main) return;
      if (!row) {
        if (assigned && number(main.value) === assigned) { syncing = true; setMain('', {}); syncing = false; }
        first = null; assigned = '';
        return;
      }
      if (first !== files[0]) {
        if (!first && main.value.trim() && !row.code) {
          row.code = number(main.value);
          row.manual = true;
        }
        first = files[0];
      }
      const next = number(row.code);
      if (!editing && number(main.value) !== next) { syncing = true; setMain(next, row); syncing = false; }
      assigned = next;
    };
    function status(row, seen, selected) {
      if (row.pending) return loading();
      if (hasConflict(row, selected)) return wrongText();
      if (row.multiple) return multiText();
      if (!valid(number(row.code))) return missingText();
      if (needsReview(row)) return reviewText(row);
      if (seen.get(number(row.code)) > 1) return duplicateText();
      return '✓ ' + (row.manual ? txt('بە دەست', 'يدوي', 'Manual') : row.evidence === 'ocr' ? 'OCR' : txt('بارکۆد', 'باركود', 'Barcode'));
    }
    function refresh() {
      if (!active(root, actor)) return;
      sync();
      thumbs.classList.toggle('gcp-mapped', enabled());
      if (!enabled()) {
        note.textContent = origin && !mode.checked ? txt('وێنەکان وەک هاوپێچ پاشەکەوت دەبن.', 'تُحفظ الصور كمرفقات.', 'Photos will be saved as attachments.') : '';
        issue.hidden = jump.hidden = true;
        onCount?.(null);
        return;
      }
      const unique = new Map(), selected = ownerNow();
      let pending = 0, problems = 0;
      problem = -1;
      files.forEach((file, i) => {
        const row = rows.get(file), code = number(row.code);
        if (row.pending) pending++;
        if (valid(code)) unique.set(code, (unique.get(code) || 0) + 1);
        if (row.multiple || needsReview(row) || hasConflict(row, selected) || (!row.pending && !valid(code))) {
          if (problem < 0) problem = i;
          problems++;
        }
      });
      onCount?.(unique.size);
      note.textContent = [files.length + ' ' + txt('وێنە', 'صور', 'photos'),
        unique.size + ' ' + trackingText(),
        pending ? loading() + ' ' + (files.length - pending) + '/' + files.length : '',
        problems ? reviewText() + ' ' + problems : '',
        [...unique.values()].some(n => n > 1) ? duplicateText() : ''].filter(Boolean).join(' · ');
      issue.hidden = problem < 0;
      jump.hidden = !origin || pending > 0 || problems > 0 || files.length < 3;
      thumbs.querySelectorAll('[data-photo-code]').forEach(input => {
        const row = rows.get(files[Number(input.dataset.photoCode)]);
        if (!row) return;
        if (input !== document.activeElement && input.value !== row.code) input.value = row.code;
        const card = input.closest('.gcp-waybill');
        const msg = status(row, unique, selected);
        card.querySelector('small').textContent = msg;
        card.classList.toggle('gcp-warn', !row.pending && !msg.startsWith('✓'));
        card.querySelector('[data-confirm-code]').hidden = !needsReview(row) || !valid(number(row.code))
          || row.pending || row.multiple || hasConflict(row, selected);
        card.querySelector('[data-read-code]').disabled = row.pending;
      });
    }
    function scan(file, full = false) {
      const row = rows.get(file), gen = generation, seq = ++row.seq;
      row.pending = true;
      const current = () => gen === generation && enabled() && belongs(file) && row.seq === seq;
      // Keep typed corrections through late camera results; still use GC evidence.
      readOne(file, current, full, files.length <= 24).then(out => {
        if (!current()) return;
        row.pending = false;
        recordLabel(row, out);
        if (out.code && !row.manual) Object.assign(row, { code: out.code, evidence: out.evidence, carrier: out.carrier, check: out.check });
        else if (row.manual && out.code && number(row.code) !== out.code) row.check = true;
        if (out.certain && !row.multiple && row.owners.length === 1 && !ownerNow()) suggest?.(row.owners[0]);
        refresh();
      });
    }
    function paint({ start, pickedFiles }) {
      if (pickedFiles) picked = true;
      for (const file of rows.keys()) if (!files.includes(file)) rows.delete(file);
      if (!files.length) { picked = false; ++generation; }
      if (enabled()) {
        for (const file of files) if (!rows.has(file)) {
          rows.set(file, { code: '', seq: 0 });
          scan(file);
        }
        thumbs.querySelectorAll('.gl-thumb').forEach((image, offset) => {
          const i = start + offset;
          const block = document.createElement('div');
          block.className = 'gcp-photo-row';
          image.replaceWith(block);
          const preview = document.createElement('button'), img = image.querySelector('img');
          preview.type = 'button'; preview.className = 'gcp-expand';
          preview.setAttribute('aria-label', txt('گەورەکردنی وێنە','تكبير الصورة','Enlarge photo') + ' ' + (i + 1));
          preview.appendChild(img);
          image.prepend(preview);
          preview.addEventListener('click', () => {
            if (!active(root, actor) || !files[i]) return;
            const ui = panel(actor, number(rows.get(files[i])?.code) || trackingText() + ' ' + (i + 1),
              '<div class="gcp-zoom" dir="ltr"><img alt="' + esc(img.alt) + '"></div>' +
              '<button type="button" class="btn" data-zoom aria-pressed="false">' + txt('گەورەکردنی وێنە','تكبير الصورة','Enlarge photo') + '</button>');
            if (!ui) return;
            const canvas = ui.wrap.querySelector('.gcp-zoom'), zoom = ui.wrap.querySelector('[data-zoom]');
            canvas.querySelector('img').src = img.src;
            const toggle = () => {
              const big = canvas.classList.toggle('gcp-large');
              zoom.setAttribute('aria-pressed', String(big));
              zoom.textContent = big ? txt('بچووککردنەوە','تصغير','Zoom out') : txt('گەورەکردنی وێنە','تكبير الصورة','Enlarge photo');
            };
            zoom.addEventListener('click', toggle);
            canvas.addEventListener('click', toggle);
          });
          block.appendChild(image);
          block.insertAdjacentHTML('beforeend', inputHtml(i, rows.get(files[i]).code));
        });
      }
      refresh();
    }
    mode.addEventListener('change', () => {
      if (!mode.checked && new Set(codes().filter(Boolean)).size > 1) {
        mode.checked = true;
        kit().toast(txt('چەند تراک نەمبەرێکی جیاواز هەیە.', 'توجد أرقام تتبع مختلفة.', 'These photos have different tracking numbers.'), 'bad');
        return;
      }
      ++generation; rows.clear();
      photos.redraw();
    });
    main?.addEventListener('input', () => {
      if (syncing || !enabled() || !rows.has(files[0])) return;
      const row = rows.get(files[0]);
      row.manual = true; row.check = false; row.code = number(main.value);
      editing = true; refresh(); editing = false;
    });
    thumbs.addEventListener('input', e => {
      const i = e.target.dataset.photoCode;
      if (i === undefined) return;
      const row = rows.get(files[i]);
      if (!row) return;
      row.code = e.target.value; row.manual = true; row.check = false;
      refresh();
    });
    thumbs.addEventListener('click', e => {
      const b = e.target.closest('[data-read-code],[data-confirm-code]');
      if (!b) return;
      const file = files[b.dataset.readCode ?? b.dataset.confirmCode], row = rows.get(file);
      if (!row) return;
      if (b.hasAttribute('data-read-code')) { row.manual = false; scan(file, true); }
      else { row.check = false; row.checkOwner = false; }
      refresh();
    });
    function focusIssue() {
      if (problem < 0) return;
      photos.goTo(problem);
      thumbs.querySelector('[data-photo-code="' + problem + '"]')?.focus();
    }
    issue.addEventListener('click', focusIssue);
    photos.observe(paint);
    return {
      enabled, refresh,
      // A confirmed single label already went through the full camera reader.
      // Use its exact result without a second read or a second lookup.
      adopt(file, result) {
        const code = number(result.tracking);
        if (!mode.checked || !origin || files.length !== 1 || files[0] !== file || !valid(code) || !belongs(file)) return;
        picked = true;
        rows.set(file, { code, seq: 0, owners: [...new Set([...(result.gcCodes || []), result.gc].filter(Boolean))],
          carrier: result.carrier || '', evidence: result.trackingMethod || 'barcode' });
        photos.redraw();
      },
      conflict(index, message) {
        if (!enabled() || !Number.isInteger(index) || !files[index]) return;
        photos.goTo(index);
        const input = thumbs.querySelector('[data-photo-code="' + index + '"]');
        if (!input) return;
        input.closest('.gcp-waybill').classList.add('gcp-warn');
        input.closest('.gcp-waybill').querySelector('small').textContent = message;
        input.scrollIntoView({ block: 'center' });
      },
      reset: () => { ++generation; rows.clear(); picked = false; first = null; assigned = ''; refresh(); },
      snapshot() {
        if (!enabled()) return [];
        refresh();
        if ([...rows.values()].some(row => row.pending)) { kit().toast(loading(), 'bad'); return null; }
        if (problem >= 0) { focusIssue(); kit().toast(reviewText(), 'bad'); return null; }
        return codes();
      },
    };
  }

  // Show a temporary step inside the current dialog. Returning must preserve
  // the original gallery page, form values and scroll position.
  function panel(actor, title, content) {
    const modal = document.querySelector('#glModal .gl-modal');
    if (!modal || !active(modal, actor) || modal.querySelector('.gcp-panel')) return null;
    const body = modal.querySelector('.gl-modal-body');
    const wrap = document.createElement('section');
    wrap.className = 'gl-modal-body gcp-panel';
    wrap.setAttribute('translate', 'no');
    wrap.innerHTML = '<div class="gcp-header"><h3>' + esc(title) + '</h3><button type="button" class="btn small-btn" data-photo-back>' +
      txt('گەڕانەوە', 'رجوع', 'Back') + '</button></div>' + content;
    const pos = modal.scrollTop, before = document.activeElement;
    body.hidden = true;
    modal.appendChild(wrap);
    modal.scrollTop = 0;
    wrap.querySelector('[data-photo-back]').focus({ preventScroll: true });
    const stop = new AbortController();
    const watcher = new MutationObserver(() => { if (!wrap.isConnected) close(); });
    watcher.observe(document.body, { childList: true });
    const current = () => !stop.signal.aborted && active(wrap, actor);
    function close() {
      watcher.disconnect();
      stop.abort();
      wrap.remove();
      body.hidden = false;
      if (before?.isConnected) before.focus?.({ preventScroll: true });
      modal.scrollTop = pos;
    }
    wrap.querySelector('[data-photo-back]').addEventListener('click', close);
    modal.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !wrap.querySelector('[data-photo-back]')?.disabled) { e.preventDefault(); close(); }
    }, { signal: stop.signal });
    return { wrap, signal: stop.signal, current, close };
  }

  const unavailable = () => txt('وێنەکان بە تەواوی نەهاتن. نوێی بکەرەوە.', 'لم تكتمل الصور. أعد التحميل.', 'Some photos are unavailable. Refresh the line.');
  const stageInfo = (r, stage) => {
    const key = stage === 'origin' ? 'dubai' : 'erbil';
    const links = r.photo_map?.[stage] || [], urls = r[key + '_photos'] || [];
    const count = Number(r.item[key + '_photo_count'] ?? urls.length);
    if (urls.length !== count || links.length !== count) throw Error(unavailable());
    return urls.map((url, i) => {
      const link = links[i];
      if (link.index !== i || !url) throw Error(unavailable());
      return { url, stage, tracking: link.tracking || '', booked: link.booked === true, index: i };
    });
  };
  async function reloadItem(r, actor) {
    const fresh = await kit().api('?view=item&id=' + encodeURIComponent(r.item.id) + '&photo_map=1', { actorId: actor });
    if (fresh.item?.id !== r.item.id || fresh.item.load_id !== r.item.load_id ||
      fresh.item.directory_customer_id !== r.item.directory_customer_id || fresh.item.gc_code !== r.item.gc_code ||
      fresh.item.customer_label !== r.item.customer_label || fresh.item.updated_at !== r.item.updated_at ||
      (fresh.customer?.id || '') !== (r.customer?.id || '') ||
      (fresh.customer?.whatsapp_phone || '') !== (r.customer?.whatsapp_phone || '')) throw Error(unavailable());
    return fresh;
  }

  async function imageFile(row, signal) {
    if (row.file) return row.file;
    // A dropped connection can leave fetch pending, including after the
    // response headers arrive. Abort just this transfer so the same set can
    // be retried. Closing the panel still cancels it immediately.
    if (signal.aborted) throw Error('cancel');
    const download = new AbortController();
    const cancel = () => download.abort();
    signal.addEventListener('abort', cancel, { once: true });
    const timer = setTimeout(cancel, 25000);
    try {
      const res = await fetch(row.url, { signal: download.signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' });
      if (!res.ok) throw Error('image');
      const blob = await res.blob();
      if (!blob.size || blob.size > 12 * 1024 * 1024 || !/^image\/(jpe?g|webp|png|heic|heif)$/i.test(blob.type)) throw Error('image');
      return new File([blob], 'photo', { type: blob.type });
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
    }
  }

  // On a static page after a resize, Chromium can wait a full second for
  // an idle task per image. Keep a few frames available for the encoder.
  // Never wait on a frame (background tab) or start an unbounded loop.
  async function encodeJpeg(canvas, quality) {
    let frame, left = 6;
    const tick = () => {
      if (left-- > 0) frame = window.requestAnimationFrame?.(tick);
    };
    tick();
    try {
      return await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
    } finally { window.cancelAnimationFrame?.(frame); }
  }

  // Caption a new JPEG below the original pixels. Some share targets discard
  // the accompanying text, or shuffle images without preserving filenames.
  async function caption(row, n, count, gc, signal, compact = false) {
    const file = await imageFile(row, signal);
    if (signal.aborted) throw Error('cancel');
    const source = URL.createObjectURL(file);
    const image = new Image(), canvas = document.createElement('canvas');
    try {
      await new Promise((resolve, reject) => {
        image.onload = resolve; image.onerror = reject; image.src = source;
      });
      if (signal.aborted || !image.naturalWidth || !image.naturalHeight) throw Error('image');
      const scale = Math.min(1, (compact ? 960 : 1600) / Math.max(image.naturalWidth, image.naturalHeight));
      const w = Math.round(image.naturalWidth * scale), h = Math.round(image.naturalHeight * scale);
      const width = canvas.width = Math.max(760, w), band = Math.round(width * 0.139);
      canvas.height = h + band;
      const ctx = canvas.getContext('2d', { alpha: false });
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, width, h);
      ctx.drawImage(image, Math.round((width - w) / 2), 0, w, h);
      ctx.fillStyle = '#08253a'; ctx.fillRect(0, h, width, band);
      ctx.direction = 'ltr'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.font = 'bold ' + Math.round(width * .025) + 'px sans-serif';
      ctx.fillStyle = '#87eee2';
      ctx.fillText('GLOBALL CLOUD' + (gc ? '     ' + gc : ''), width * .032, h + band * .26, width * .72);
      ctx.textAlign = 'right';
      ctx.fillText(n + ' / ' + count, width * .968, h + band * .26);
      ctx.textAlign = 'center'; ctx.fillStyle = '#fff';
      ctx.font = 'bold ' + Math.round(width * .054) + 'px monospace';
      const code = row.tracking || '';
      ctx.fillText(code || '—', width / 2, h + band * .67, width * .94);
      const jpeg = await encodeJpeg(canvas, compact ? .74 : .88);
      if (!jpeg?.size) throw Error('image');
      return new File([jpeg], 'Globall-' + String(n).padStart(4, '0') +
        (code ? '-' + code.replace(/[^A-Z0-9_-]/g, '_') : '') + '.jpg', { type: 'image/jpeg' });
    } finally {
      canvas.width = canvas.height = 0;
      URL.revokeObjectURL(source);
    }
  }
  function pdfFile(rows, signal, from, total) {
    return new Promise((resolve, reject) => {
      const worker = new Worker('/app/cargo-photos-pdf-worker.js?v=20261230-photos-1');
      const timer = setTimeout(fail, 60000);
      function stop() {
        worker.terminate(); clearTimeout(timer);
        signal.removeEventListener('abort', fail);
      }
      function fail() { stop(); reject(Error('pdf')); }
      worker.onmessage = ({ data }) => {
        if (!data?.file?.size || data.file.type !== 'application/pdf') return fail();
        stop();
        resolve(new File([data.file], 'Globall-' + (from + 1) + '-' + (from + rows.length) + '.pdf', { type: 'application/pdf' }));
      };
      worker.onerror = worker.onmessageerror = fail;
      signal.addEventListener('abort', fail, { once: true });
      try { worker.postMessage({ rows, from, total }); } catch { fail(); }
    });
  }
  function listText(text, rows) {
    const distinct = [...new Set(rows.map(row => row.tracking).filter(Boolean))];
    const included = new Set(String(text || '').split(/[^A-Z0-9._\/-]+/));
    const extra = distinct.filter(code => !included.has(code));
    return [text, extra.length && (trackingText() + '\n' + extra.join('\n'))].filter(Boolean).join('\n\n');
  }

  const groupTitle = () => txt('گروپەکانی واتساپ', 'مجموعات واتساب', 'WhatsApp groups');
  const checkTitle = () => txt('ناوی گروپ کۆپی بکە. لە واتساپ بیگەڕێ و کۆدی تەواو بپشکنە.', 'انسخ الاسم وابحث عنه في واتساب وتحقق من الرمز بالكامل.', 'Copy the group name and search WhatsApp. Check the entire code.');
  const groupFail = () => txt('پشکنین تەواو نەبوو. لیستەکە نوێ بکەرەوە.', 'لم يكتمل التحقق. حدّث القائمة.', 'Check incomplete. Refresh the list.');

  // Preserve the exact subject, even if it contains a translated UI label.
  async function copyGroupName(name, current) {
    if (!current() || !name) return;
    try {
      await navigator.clipboard.writeText(name);
      if (current()) kit().toast(txt('ناوی گروپ کۆپی کرا', 'تم نسخ الاسم', 'Group name copied'));
    } catch {
      if (current()) kit().toast(txt('ناوەکە دیاری بکە و کۆپی بکە', 'حدّد الاسم وانسخه', 'Select and copy the name'), 'bad');
    }
  }

  // The phone app exposes no group directory to a contact link. Save search
  // names separately. Only provider discovery can produce a delivery target.
  function groups(actor) {
    const t = {
      list: txt('گروپەکانی GC', 'مجموعات GC', 'GC groups'),
      auto: txt('ناوی گەڕان بە کۆد', 'بحث بالرمز', 'Search by code'),
      app: txt('ناوەکانی مۆبایل', 'أسماء من الهاتف', 'Phone names'),
      cloud: txt('دۆزینەوە لە Meta', 'بحث في Meta', 'Find on Meta'),
      ready: txt('ئامادەیە', 'جاهز', 'Ready'),
      same: txt('بەستراوەتەوە', 'مرتبط', 'Linked'),
      duplicate: txt('کۆدی دووبارە', 'رمز مكرر', 'Duplicate code'),
      missing: txt('کڕیار نەدۆزرایەوە', 'العميل غير موجود', 'Customer not found'),
      invalid: txt('ناوی نادروست', 'اسم غير صالح', 'Invalid name'),
      conflict: txt('پێشتر بەستراوەتەوە', 'ارتباط مختلف', 'Different link'),
      unlink: txt('جیاکردنەوە', 'فصل', 'Unlink'),
      cancel: txt('پاشگەزبوونەوە', 'إلغاء', 'Cancel'),
      search: txt('گەڕان بە کۆد یان ناوی گروپ', 'البحث بالرمز أو الاسم', 'Filter by code or name'),
      saved: txt('پاشەکەوت کرا', 'تم الحفظ', 'Saved'),
      phone: txt('گەڕان لە مۆبایل', 'بحث هاتفي', 'Phone search'),
    };
    const button = (id, text, primary = false) => '<button type="button" class="btn' +
      (primary ? ' primary' : '') + '" data-wa-' + id + '>' + esc(text) + '</button>';
    const root = kit().modal(groupTitle(), '<section class="gcwa" data-wa-book translate="no">' +
      '<div class="gcwa-tabs">' + button('list', t.list) + button('app', t.app) + button('cloud', t.cloud) + '</div>' +
      '<div data-wa-editor hidden><p>' +
      txt('ناوی هەر گروپێک لە دێڕێک بنووسە. دەبێت بە کۆدی GC دەست پێ بکات. تەنها بۆ گەڕانە. لینک و نامە دانەنێ.', 'اكتب اسم كل مجموعة في سطر يبدأ برمز GC للبحث اليدوي فقط. لا تلصق روابط أو رسائل.', 'One name per line starting with its GC code. For phone search only. Leave out links and messages.') +
      '</p><textarea dir="ltr" rows="4" spellcheck="false" aria-label="' + t.app + '" placeholder="GC-21&#10;GC-211 Line Express"></textarea>' +
      button('preview', txt('پشکنینی ناوەکان', 'فحص الأسماء', 'Review names'), true) + '</div>' +
      '<p role="status" data-wa-status></p><div data-wa-results hidden>' +
      '<div class="gcwa-bar"><input type="search" dir="auto" placeholder="' + t.search + '" aria-label="' + t.search + '">' +
      '<label><input type="checkbox"> ' + txt('تەنها کێشەکان', 'المشكلات فقط', 'Issues only') + '</label></div>' +
      '<div class="gcwa-list"></div><div class="gcwa-nav">' +
      button('prev', txt('پێشوو', 'السابق', 'Previous')) + '<bdi dir="ltr"></bdi>' + button('next', txt('دواتر', 'التالي', 'Next')) +
      '</div>' + button('save', txt('بەستنی هەموو ناوە ئامادەکان', 'ربط كل الأسماء الجاهزة', 'Link all ready names'), true) +
      '</div></section>').querySelector('[data-wa-book]');
    const $ = s => root.querySelector(s), get = id => $('[data-wa-' + id + ']');
    const editor = get('editor'), names = $('textarea'), results = get('results'), status = get('status');
    const search = $('input[type=search]'), issues = $('input[type=checkbox]'), list = $('.gcwa-list');
    let rows = [], mode = 'list', review = null, pos = 0, confirmId = null, busy = false, connected = false;
    const current = () => active(root, actor);
    const pageSize = 25;
    function show() {
      const filter = search.value.trim().toLowerCase().replace(/[٠-٩۰-۹]/g, c => String(c.charCodeAt(0) & 15));
      const exact = /^(?:gc-)?[0-9]+$/.test(filter) ? 'GC-' + filter.replace(/^gc-/, '') : '';
      const visible = rows.filter(row => (!issues.checked || !['ready','same'].includes(row.status)) &&
        (!filter || (exact ? row.code === exact : (row.code + ' ' + row.title).toLowerCase().includes(filter))));
      list.innerHTML = visible.slice(pos, pos + pageSize).map(row => {
        const title = row.title || ('#' + row.line);
        const pending = row.id && row.id === confirmId;
        const label = row.id && row.status !== 'conflict' ? (row.official ? 'Meta' : t.phone) : t[row.status];
        return '<div class="gcwa-row" data-kind="' + esc(row.status || 'same') + '"><div><bdi dir="ltr">' + esc(title) +
          '</bdi><small>' + (row.line ? '#' + row.line + ' · ' : '') + esc(label) + '</small></div>' +
          (!pending && mode === 'list' && ['auto','same'].includes(row.status) ?
          '<button type="button" class="btn" data-copy-name="' + esc(row.code) + '">' + txt('کۆپی','نسخ','Copy') + '</button>' : '') +
          (row.id ? '<button type="button" class="btn" data-unlink="' + esc(row.id) + '">' +
          (pending ? txt('دڵنیام، جیای بکەرەوە', 'تأكيد الفصل', 'Confirm unlink') : t.unlink) + '</button>' +
          (pending ? button('cancel', t.cancel) : '') : '') + '</div>';
      }).join('') || '<p>' + (exact && mode === 'list' ? t.missing :
        txt('هیچ ناوێک نەدۆزرایەوە', 'لا توجد نتائج', 'No matching names')) + '</p>';
      list.scrollTop = 0;
      get('prev').disabled = pos === 0;
      get('next').disabled = pos + pageSize >= visible.length;
      $('.gcwa-nav').hidden = visible.length <= pageSize;
      $('.gcwa-nav bdi').textContent = (pos + 1) + '–' + Math.min(pos + pageSize, visible.length) + ' / ' + visible.length;
    }
    function reset() {
      review = null; results.hidden = true; status.textContent = '';
      pos = 0; confirmId = null; search.value = ''; issues.checked = false;
      editor.hidden = mode !== 'app'; get('cloud').hidden = !connected;
      for (const name of ['list','app','cloud']) get(name).setAttribute('aria-pressed', String(mode === name));
    }
    async function run(task) {
      if (!current() || busy) return;
      busy = true; root.inert = true;
      status.textContent = txt('پشکنین…', 'جارٍ التحقق…', 'Checking…');
      try { await task(); }
      catch {
        if (!current()) return;
        results.hidden = true; review = null; status.textContent = groupFail();
      } finally { busy = false; root.inert = false; }
    }
    const invoke = data => kit().groupPhotos(data, actor);
    async function saved(message = '') {
      const data = await invoke({ action: 'directory' });
      if (!current()) return;
      if (!Array.isArray(data.rows)) throw Error('directory');
      connected = data.connected === true; mode = 'list'; reset();
      rows = data.rows;
      status.textContent = message + t.list + ' · \u2066' + rows.length + ' / ' + data.customers + '\u2069' +
        (connected ? '' : ' · ' + txt('خزمەتی گروپی Meta پەیوەست نییە. ناوەکان بۆ گەڕانن.', 'خدمة مجموعات Meta غير متصلة. الأسماء للبحث فقط.', 'Meta groups are not connected. Names are for search only.'));
      get('save').hidden = true; issues.parentElement.hidden = true; results.hidden = false; show();
    }
    async function preview(source) {
      mode = source; reset();
      const payload = source === 'app' ? { source, names: names.value.split(/\r?\n/).map(s => s.trim()).filter(Boolean) } : { source };
      if (payload.names && (!payload.names.length || payload.names.some(s => /https?:|wa\.me|whatsapp\.com/i.test(s)))) {
        status.textContent = txt('تەنها ناوی گروپ بنووسە، بەبێ لینک.', 'أدخل أسماء المجموعات فقط دون روابط.', 'Enter group names only, without links.');
        return;
      }
      const data = await invoke({ ...payload, action: 'preview' });
      if (!current()) return;
      if (!data.key || !Array.isArray(data.rows)) throw Error('preview');
      review = { ...payload, key: data.key }; rows = data.rows;
      results.hidden = false; issues.parentElement.hidden = false; get('save').hidden = !data.count;
      status.textContent = [t.ready + ' ' + data.count, t.same + ' ' + rows.filter(r => r.status === 'same').length,
        txt('پێویستی بە پشکنینە', 'تحتاج للمراجعة', 'Check') + ' ' + rows.filter(r => !['same','ready'].includes(r.status)).length].join(' · ');
      show();
    }
    get('list').onclick = () => run(() => saved());
    get('app').onclick = () => { mode = 'app'; reset(); names.focus(); };
    get('cloud').onclick = () => run(() => preview('cloud'));
    get('preview').onclick = () => run(() => preview('app'));
    names.oninput = reset;
    search.oninput = issues.onchange = () => { pos = 0; confirmId = null; show(); };
    get('prev').onclick = () => { pos = Math.max(0, pos-pageSize); show(); };
    get('next').onclick = () => { pos += pageSize; show(); };
    get('save').onclick = () => run(async () => {
      if (!review) return;
      const result = await invoke({ ...review, action:'bind' });
      if (!current() || !result.saved) throw Error('save');
      names.value = ''; await saved(t.saved + ' ' + result.saved + ' · ');
    });
    list.onclick = e => {
      if (!current() || busy) return;
      const copy = e.target.closest('[data-copy-name]');
      if (copy) return copyGroupName(copy.closest('.gcwa-row').querySelector('bdi').textContent, current);
      const id = e.target.closest('[data-unlink]')?.dataset.unlink;
      if (id && id === confirmId) {
        run(async () => {
          const result = await invoke({ action:'unlink', binding:id });
          if (!current() || !result.removed) throw Error('unlink');
          await saved();
        });
      } else if (id || e.target.closest('[data-wa-cancel]')) {
        const top = list.scrollTop; confirmId = id || null; show(); list.scrollTop = top;
      }
    };
    reset(); run(() => saved());
  }

  // Manual sharing and direct delivery are separate actions. Loading a
  // receipt, listing groups or changing the split never sends a photo.
  function groupCard(ui, actor, item, customer, origin, stage, isBusy, lock) {
    const code = item?.gc_code, id = customer?.id;
    if (origin !== 'dubai' || stage === 'erbil' || !/^GC-\d{1,20}$/.test(code) || code !== customer?.gc_code ||
      !id || id !== item?.directory_customer_id || typeof kit().groupPhotos !== 'function') return;
    const { current, wrap } = ui;
    const box = document.createElement('section');
    box.className = 'gcwa gcwa-card';
    box.innerHTML = '<div class="gcwa-row"><div><small></small><bdi dir="ltr"></bdi></div>' +
      '<button type="button" class="btn" data-wa-copy>' + txt('کۆپی', 'نسخ', 'Copy') + '</button></div>' +
      '<small role="status"></small><button type="button" class="btn primary" data-wa-send hidden></button>';
    wrap.querySelector('.gcp-recipient').after(box);
    const label = box.querySelector('.gcwa-row small'), title = box.querySelector('bdi');
    const status = box.querySelector('[role=status]'), action = box.querySelector('[data-wa-send]');
    const device = wrap.querySelector('.gcwa-device');
    const usePhone = document.createElement('button');
    usePhone.type = 'button'; usePhone.className = 'btn'; usePhone.hidden = true;
    usePhone.setAttribute('data-wa-device', '');
    usePhone.textContent = txt('هاوبەشکردنی دەستی بە مۆبایل', 'مشاركة يدوية عبر الهاتف', 'Share manually by phone');
    device.before(usePhone);
    usePhone.onclick = () => {
      if (!current() || isBusy()) return;
      started = true; serial++; action.hidden = true;
      usePhone.hidden = true; device.hidden = false; hidePreview();
      status.textContent = checkTitle() + ' ' + hold;
    };
    const manual = txt('گەڕان لە واتساپ', 'بحث في واتساب', 'Search WhatsApp');
    const line = { item: item.id, load: item.load_id, customer: id, code, updated: item.updated_at };
    const changed = txt('پەیوەندیی گروپ پشتڕاست نەبووەوە. پێش ناردن گروپەکە بپشکنە.', 'تعذر تأكيد الربط. تحقق من المجموعة قبل الإرسال.', 'Group link unconfirmed. Check the group before sharing.');
    const hold = txt('پێش هەوڵدانەوە، نامەکانی گروپ بپشکنە.', 'تحقق من رسائل المجموعة قبل أي محاولة أخرى.', 'Check the group chat before any further attempt.');
    const accepted = txt('واتساپ وەریگرت', 'قبلها واتساب', 'Accepted by WhatsApp');
    let serial = 0, started = false;
    let local = '';
    const release = () => {
      if (local) URL.revokeObjectURL(local);
      local = '';
    };
    ui.signal.addEventListener('abort', release, { once:true });
    function preview(entries) {
      // One image at a time even when a thousand labels have been reviewed.
      // A phone share sheet's smaller batch must not hide the remaining numbers.
      const node = document.createElement('div');
      node.className = 'gcwa-pending';
      node.innerHTML = '<img alt="" referrerpolicy="no-referrer"><bdi dir="ltr"></bdi><div class="gcwa-nav">' +
        '<button type="button" class="btn" data-wa-before>' + txt('پێشوو','السابق','Previous') + '</button>' +
        '<bdi dir="ltr"></bdi><button type="button" class="btn" data-wa-after>' + txt('دواتر','التالي','Next') + '</button></div>';
      const before = node.querySelector('[data-wa-before]'), after = node.querySelector('[data-wa-after]');
      const img = node.querySelector('img'), nav = node.querySelector('.gcwa-nav');
      nav.hidden = entries.length < 2;
      let pos = 0;
      const show = index => {
        if (!current() || !entries[index]) return;
        pos = index;
        const entry = entries[pos]; release();
        img.alt = entry.tracking;
        img.src = entry.file ? (local = URL.createObjectURL(entry.file)) : entry.url;
        node.querySelector('bdi').textContent = entry.tracking;
        nav.querySelector('bdi').textContent = (pos + 1) + ' / ' + entries.length;
        before.disabled = !pos; after.disabled = pos + 1 >= entries.length;
      };
      before.onclick = () => show(pos - 1); after.onclick = () => show(pos + 1);
      action.before(node); show(0);
    }
    function hidePreview() {
      release(); box.querySelector('.gcwa-pending')?.remove();
    }
    function clear() {
      serial++; hidePreview();
      box.querySelector('.gcwa-proof')?.remove();
      if (started) return;
      title.textContent = code; label.textContent = manual; status.textContent = checkTitle();
      usePhone.hidden = true; device.hidden = false;
      action.hidden = true; action.onclick = null;
    }
    clear();
    box.querySelector('[data-wa-copy]').onclick = () => copyGroupName(title.textContent, current);
    async function check(rows) {
      if (started || !current() || !line.updated || !line.load || !rows.length ||
        rows.length > 1000 || rows.some(p => p.stage && p.stage !== 'origin')) return;
      const call = ++serial;
      const same = () => current() && call === serial && !started;
      const offset = Number(item.dubai_photo_count) - rows.length;
      const photos = rows.map((p, i) => ({ index: p.index ?? offset + i, tracking: p.tracking || '' }));
      if (!photos.every(p => Number.isInteger(p.index) && p.index >= 0)) return;
      try {
        const r = await kit().groupPhotos({ action:'review', line, photos }, actor);
        if (!same() || isBusy()) return;
        if (!['manual','check','send','approval'].includes(r.mode) || !r.title) throw Error('link');
        title.textContent = r.title;
        if (r.mode === 'approval') {
          label.textContent = groupTitle();
          if (!r.canApprove || !r.key || !r.expires || !r.hints?.length) {
            status.textContent = txt('ژمارەی کڕیار نییە. ئەدمین دەبێت گروپەکە بپشکنێت.', 'لا يوجد رقم. يلزم تحقق المسؤول من المجموعة.', 'No phone saved. An administrator must verify the group.');
            return;
          }
          status.textContent = txt('ژمارەی کڕیار تۆمار نەکراوە. لە واتساپ دڵنیا بە هەموو ئەندامەکان ڕێگەیان هەیە وێنەکانی ئەم کڕیارە ببینن. پاشان کۆدی تەواو بنووسە.', 'لا يوجد رقم محفوظ. تأكد في واتساب أن جميع الأعضاء مخولون برؤية الصور ثم اكتب الرمز الكامل.', 'No phone saved. Check WhatsApp to confirm every member can see this customer’s photos. Then type the full GC code.');
          const proof = document.createElement('div');
          proof.className = 'gcwa-proof';
          proof.innerHTML = '<small>' + txt('کۆتا چوار ژمارەی ئەندامان', 'آخر أربعة أرقام للأعضاء', 'Last four digits of members') +
            '</small><bdi dir="ltr"></bdi><label><span>' + txt('کۆدی کڕیار','رمز العميل','Customer code') +
            '</span><input type="text" dir="ltr" autocomplete="off" spellcheck="false" maxlength="23" placeholder="GC-"></label>' +
            '<button type="button" class="btn" data-wa-approve disabled>' +
            txt('پەسەندکردنی گروپ بەبێ ناردن', 'تأكيد المجموعة بلا إرسال', 'Approve group without sending') + '</button>';
          proof.querySelector('bdi').textContent = r.hints.join(' · ');
          box.append(proof);
          const input = proof.querySelector('input'), approve = proof.querySelector('button');
          input.oninput = () => { approve.disabled = number(input.value) !== code; };
          approve.onclick = async () => {
            if (!same() || isBusy() || number(input.value) !== code) return;
            approve.disabled = true; lock(true);
            try {
              const result = await kit().groupPhotos({action:'approve',line,photos,key:r.key,expires:r.expires,confirm:number(input.value)},actor);
              if (!same() || !result.approved) throw Error('review');
              proof.remove(); status.textContent = txt('پشکنین…','جارٍ التحقق…','Checking…');
              lock(false); await check(rows);
            } catch {
              if (same()) { proof.remove(); status.textContent = changed; }
            } finally { lock(false); }
          };
          return;
        }
        if (r.mode === 'manual') {
          if (r.linked) label.textContent = groupTitle();
          return;
        }
        if (!Array.isArray(r.keys) || r.keys.length !== photos.length || !r.members || !r.expires) throw Error('check');
        const pending = photos.map((p,i) => ({ ...p, key:r.keys[i] })).filter(p => !!p.key);
        if (pending.length + r.held + r.accepted !== photos.length) throw Error('summary');
        label.textContent = 'WhatsApp · ' + txt('ئەندام', 'الأعضاء', 'Members') + ' ' + r.members;
        if (r.held || r.mode === 'send') {
          device.hidden = true; usePhone.hidden = false;
        }
        if (r.held) { status.textContent = r.held + ' · ' + hold; return; }
        if (r.mode !== 'send') {
          status.textContent = txt('تەنها پشکنین. ناردنی ڕاستەوخۆ ناچالاکە.', 'فحص فقط. الإرسال المباشر متوقف.', 'Check only. Direct delivery is disabled.');
          return;
        }
        const progress = n => accepted + ' · \u2066' + n + ' / ' + photos.length + '\u2069';
        status.textContent = progress(r.accepted);
        if (!pending.length) return;
        preview(rows.filter((_, i) => r.keys[i]));
        status.textContent += ' · ' + txt('هەر وێنەیەک نامەیەکە. تێچووی Meta هەیە.', 'كل صورة رسالة. تطبّق رسوم Meta.', 'One message per photo. Meta fees apply.');
        action.hidden = false;
        action.textContent = txt('ناردن بۆ گروپ', 'إرسال إلى المجموعة', 'Send to group') + ' · ' + code + ' (' + pending.length + ')';
        action.onclick = async () => {
          if (!same() || isBusy()) return;
          started = true; lock(true); action.hidden = true; hidePreview();
          usePhone.disabled = true;
          let n = r.accepted;
          try {
            for (const { key, index, tracking } of pending) {
              if (!current()) return;
              status.textContent = progress(n) + ' · ' + txt('پەڕەکە بە کراوەیی بهێڵەوە', 'اترك الصفحة مفتوحة', 'Keep this open');
              const result = await kit().groupPhotos({ action:'send', line, photos:[{ index, tracking }], key, expires:r.expires }, actor);
              if (!current()) return;
              if (result.state !== 'accepted') {
                status.textContent = progress(n) + ' · ' + tracking + ' · ' + (result.state === 'rejected' ?
                  txt('واتساپ ڕەتی کردەوە.', 'رفض واتساب الرسالة.', 'WhatsApp rejected this message.') : hold);
                return;
              }
              n++;
            }
            if (current()) status.textContent = progress(n) + ' · ' +
              txt('گەیشتن لە واتساپ بپشکنە.', 'تحقق من الوصول في واتساب.', 'Check delivery in WhatsApp.');
          } catch {
            if (current()) status.textContent = progress(n) + ' · ' + hold;
          } finally {
            lock(false);
            usePhone.disabled = false;
          }
        };
      } catch (error) {
        if (!same()) return;
        const failure = error?.body?.error;
        status.textContent = failure === 'tracking' ? txt('پەیوەندیی وێنە و تراک نەمبەر بپشکنە.', 'تحقق من تطابق الصور وأرقام التتبع.', 'Check the photo and tracking links.') :
          failure === 'membership' ? txt('ئەندامانی گروپ یان ژمارەی کڕیار بپشکنە.', 'تحقق من الأعضاء ورقم العميل.', 'Check the members and customer number.') : changed;
      }
    }
    return { clear, check, manual() {
      serial++; started = true; action.hidden = true; box.querySelector('.gcwa-proof')?.remove(); status.textContent = checkTitle();
    } };
  }

  function recipient(customer, item) {
    const name = customer?.name || item?.customer_label || '', gc = customer?.gc_code || item?.gc_code || '';
    return '<div class="gcp-recipient"><bdi>' + esc(name) + '</bdi> <bdi dir="ltr">' + esc(gc) + '</bdi>' +
      (customer?.whatsapp_phone ? '<small dir="ltr">' + esc(customer.whatsapp_phone) + '</small>' : '') + '</div>';
  }

  // A second, explicit tap is necessary on iOS after async downloads.
  // The cursor only moves after the operator chooses the next group.
  function share({ actor, item, customer, text = '', rows, source, stage, select, origin }) {
    const ui = panel(actor, txt('وێنە و تراک نەمبەر', 'الصور وأرقام التتبع', 'Photos and tracking'), recipient(customer, item) +
      '<div class="gcwa-device"><small>' + txt('لە لیستی هاوبەشکردندا واتساپ هەڵبژێرە و ناوی کڕیار بپشکنە.', 'اختر واتساب من قائمة المشاركة وتحقق من اسم العميل.', 'Choose WhatsApp in the share sheet and check the recipient.') +
      '</small><div class="gcp-batch" role="status"></div><progress max="1" value="0"></progress>' +
      '<div class="gcp-note" role="alert"></div><div class="gcp-samples"></div><div class="gcp-share-actions">' +
      '<button type="button" class="btn primary" data-files hidden></button>' +
      '<button type="button" class="btn" data-pdf hidden>' + txt('ئامادەکردنی PDF', 'تجهيز PDF', 'Prepare PDF') + '</button>' +
      '<a class="btn" data-download data-receipt-share hidden>PDF</a><button type="button" class="btn" data-pdf-share hidden>' + txt('هاوبەشکردنی PDF', 'مشاركة PDF', 'Share PDF') + '</button>' +
      '<button type="button" class="btn" data-smaller hidden>' + txt('کۆمەڵی بچووکتر', 'دفعة أصغر', 'Smaller batch') + '</button>' +
      '<button type="button" class="btn" data-retry hidden>' + txt('دووبارە هەوڵدان', 'إعادة المحاولة', 'Retry') + '</button>' +
      '<button type="button" class="btn primary" data-next-group hidden></button></div>' +
      '<details hidden><summary>' +
      txt('دەق و ژمارەکان', 'النص والأرقام', 'Text and numbers') +
      '</summary><div class="gl-wa"></div><div class="actions"><button type="button" class="btn" data-copy-group>' +
      txt('کۆپی', 'نسخ', 'Copy') + '</button><a data-text-group class="btn" target="_blank" rel="noopener noreferrer">' +
      txt('تەنها دەق لە واتساپ', 'النص فقط في واتساب', 'WhatsApp text only') + '</a></div></details></div>');
    if (!ui) return;
    const { wrap, signal, current } = ui;
    const $ = s => wrap.querySelector(s);
    const status = $('.gcp-batch'), note = $('.gcp-note'), meter = $('progress'), samples = $('.gcp-samples');
    const send = $('[data-files]'), pdf = $('[data-pdf]'), download = $('[data-download]'), sendPdf = $('[data-pdf-share]');
    const retry = $('[data-retry]'), smaller = $('[data-smaller]'), next = $('[data-next-group]');
    const urls = [];
    let at = 0, max = 25, prepared = [], doc = null, docLength = 0, busy = false, message = '', step = 0;
    const card = groupCard(ui, actor, item, customer, origin || source?.load?.origin, stage, () => busy, value => { busy = value; });
    let identity = '';
    const revoke = () => { urls.splice(0).forEach(url => URL.revokeObjectURL(url)); };
    const localUrl = file => { const url = URL.createObjectURL(file); urls.push(url); return url; };
    signal.addEventListener('abort', () => { revoke(); prepared = []; doc = null; }, { once: true });
    function supports(files) {
      if (!files.length || typeof navigator.share !== 'function') return false;
      try { return navigator.canShare?.({ files }) === true; } catch { return false; }
    }
    const group = n => (at + 1) + '–' + (at + n) + ' / ' + rows.length;
    // A bulk receipt may list a thousand numbers. Attach the full note
    // only when it fits and the files cover the whole receipt. Otherwise
    // pair this group's labels with this group's text, even on small phones.
    const textLimit = 950;
    function shareText(batch) {
      if (batch.length === rows.length) {
        const full = listText(text, batch);
        if (full.length <= textLimit || !batch.some(row => row.tracking)) return full;
      }
      const who = customer?.gc_code || item?.gc_code || customer?.name || item?.customer_label;
      const header = ['Globall Cloud', who, '\u2066' + group(batch.length) + '\u2069'].filter(Boolean).join(' · ');
      return listText(header, batch);
    }
    const ready = () => {
      const files = prepared.map(p => p.file);
      let count = files.length;
      while (count && !supports(files.slice(0, count))) count--;
      // Long carrier identifiers can reach the caption limit before the
      // file limit. Keep every number alongside its own image.
      while (count > 1 && prepared.slice(0, count).some(p => p.tracking)
        && shareText(prepared.slice(0, count)).length > textLimit) count--;
      if (count && count < prepared.length) {
        // Once we know the device's limit, don't download the same tail
        // for every remaining group on a metered connection.
        max = count;
        prepared = prepared.slice(0, count);
      }
      status.textContent = txt('وێنە', 'الصور', 'Photos') + '  \u2066' + group(prepared.length) + '\u2069';
      meter.value = meter.max;
      const missing = prepared.filter(p => !p.tracking).length;
      note.textContent = [
        missing ? missing + ' ' + txt('وێنە تراک نەمبەریان نییە. بۆ زیادکردن بگەڕێوە بۆ وێنەکان.', 'صورة بلا رقم. ارجع إلى الصور لإضافة الأرقام.', 'without tracking. Go back to the gallery to add numbers.') : '',
        !count ? txt('ئەم وێبگەڕە ناتوانێت فایل هاوبەش بکات. PDF دابگرە و لە واتساپ هاوپێچی بکە.', 'حمّل PDF وأرفقه في واتساب. هذا المتصفح لا يدعم مشاركة الملفات.', 'This browser cannot share files. Download the PDF and attach it in WhatsApp.') : '',
        at + prepared.length < rows.length ? txt('دوای ناردن، کۆمەڵی دواتر ئامادە بکە. بۆ ناردنی وێنەکان پێکەوە PDF هەڵبژێرە.', 'جهّز الدفعة التالية بعد الإرسال، أو اختر PDF لجمع الصور.', 'After sharing, prepare the next group. Choose PDF to combine the photos.') : '',
      ].filter(Boolean).join(' ');
      for (const p of prepared) {
        const img = document.createElement('img');
        img.src = localUrl(p.file); img.alt = p.tracking || p.file.name; img.loading = 'lazy';
        samples.appendChild(img);
      }
      send.hidden = !count;
      send.textContent = txt('ناردن بۆ واتساپ', 'إرسال عبر واتساب', 'Share to WhatsApp') + ' (\u2066' +
        (rows.length === count ? count : group(count)) + '\u2069)';
      pdf.hidden = false;
      pdf.textContent = txt('ئامادەکردنی PDF', 'تجهيز PDF', 'Prepare PDF') + ' · ' + Math.min(1000, rows.length - at) +
        ' ' + txt('وێنە', 'صور', 'photos');
      smaller.hidden = prepared.length <= 1;
      smaller.textContent = txt('کۆمەڵی بچووکتر', 'دفعة أصغر', 'Smaller batch') + ' (' + smallerCount() + ')';
      message = shareText(prepared);
      $('.gl-wa').textContent = message;
      $('details').hidden = !message;
      const link = $('[data-text-group]');
      link.hidden = message.length > 1500;
      if (!link.hidden) link.href = kit().waLink(customer?.whatsapp_phone, message);
    };
    async function prepare() {
      if (busy || !current()) return;
      card?.clear();
      busy = true; prepared = []; doc = null; docLength = 0; step = 0;
      revoke(); samples.replaceChildren();
      note.textContent = ''; meter.value = 0;
      for (const button of [send, pdf, download, sendPdf, retry, next, smaller, $('details')]) button.hidden = true;
      status.textContent = txt('ئامادەکردنی وێنەکان…', 'تجهيز الصور…', 'Preparing photos…');
      try {
        if (source) {
          const fresh = await reloadItem(source, actor);
          if (!current()) return;
          rows = (stage ? [stage] : ['origin', 'erbil']).flatMap(s => stageInfo(fresh, s));
          if (select) {
            rows = rows.filter(p => select.has(p.tracking));
            if (new Set(rows.map(p => p.tracking)).size !== select.size) throw Error(unavailable());
          }
          // Keep one ordered set even when another operator reviews
          // historic numbers without updating the cargo line timestamp.
          const signature = JSON.stringify(rows.map(r => [r.stage, r.index, r.tracking, r.booked]));
          if (identity && signature !== identity) throw Error(unavailable());
          identity = signature;
          text = text || fresh.whatsapp_text || '';
        }
        if (!rows?.length || at >= rows.length) throw Error(unavailable());
        let bytes = 0;
        meter.max = Math.min(max, rows.length - at);
        for (let i = at; i < Math.min(at + max, rows.length); i++) {
          if (!current()) return;
          const row = rows[i];
          status.textContent = txt('ئامادەکردن', 'تجهيز', 'Preparing') + ' ' + (i + 1) + ' / ' + rows.length;
          const file = await caption(row, i + 1, rows.length, customer?.gc_code || item?.gc_code, signal);
          if (!current()) return;
          if (prepared.length && bytes + file.size > 24 * 1024 * 1024) break;
          prepared.push({ file, tracking: row.tracking }); bytes += file.size;
          meter.value = prepared.length;
        }
        ready();
        if (at === 0) void card?.check(rows);
      } catch {
        if (!current()) return;
        note.textContent = unavailable();
        retry.hidden = false;
      } finally { busy = false; }
    }
    function advanceAfter(n) {
      card?.manual();
      step = n;
      next.hidden = at + n >= rows.length;
      next.textContent = txt('کۆمەڵی دواتر', 'الدفعة التالية', 'Next group') + ' · ' + (at + n + 1) + ' / ' + rows.length;
      note.textContent = next.hidden ? txt('هەموو وێنەکان ئامادەکران. لە واتساپ ناردنەکە بپشکنە.', 'جميع الصور جاهزة. تحقق من الإرسال في واتساب.', 'All photos prepared. Check delivery in WhatsApp.') :
        (rows.length - at - n) + ' ' + txt('وێنە ماوە. دوای پشکنینی واتساپ، کۆمەڵی دواتر هەڵبژێرە.', 'صور متبقية. تحقق من واتساب ثم اختر الدفعة التالية.', 'photos left. Check WhatsApp, then choose Next group.');
    }
    async function shareNow(files, length = prepared.length, body = message) {
      if (busy || !current() || !files.length || !supports(files)) return;
      busy = true;
      try {
        const payload = { files };
        // Avoid a plain-text-only share on platforms that reject combined payloads.
        if (body && body.length <= textLimit) {
          try { if (navigator.canShare({ files, text: body })) payload.text = body; }
          catch { /* Some phones only support file checks. The number is on every image. */ }
        }
        await navigator.share(payload);
        if (current()) advanceAfter(length);
      } catch (error) {
        if (current() && error?.name !== 'AbortError') note.textContent = txt('هاوبەشکردن سەرنەکەوت. کۆمەڵێکی بچووکتر یان PDF هەڵبژێرە.', 'جرّب دفعة أصغر أو PDF.', 'Sharing failed. Try a smaller group or PDF.');
      } finally { busy = false; }
    }
    send.addEventListener('click', () => shareNow(prepared.map(p => p.file)));
    retry.addEventListener('click', prepare);
    // A share target can accept fewer attachments than the browser.
    const smallerCount = () => prepared.length > 8 ? 8 : Math.max(1, Math.floor(prepared.length / 2));
    smaller.addEventListener('click', () => {
      if (busy) return;
      max = smallerCount(); prepare();
    });
    next.addEventListener('click', () => { if (!busy && step) { at += step; prepare(); } });
    $('[data-copy-group]').addEventListener('click', () => { if (current()) kit().copy(message); });
    pdf.addEventListener('click', async () => {
      if (busy || !current()) return;
      busy = true;
      pdf.disabled = true;
      const limit = Math.min(1000, rows.length - at);
      const bundle = [];
      let bytes = 0;
      meter.value = 0; meter.max = limit;
      const before = status.textContent;
      note.textContent = '';
      try {
        // A single PDF can carry all twenty photos on a phone accepting
        // only eight separate attachments. Bound memory for long runs:
        // reduce large sets and start another volume at the exact next row.
        for (let i = 0; i < limit; i++) {
          if (!current()) return;
          const row = rows[at+i];
          status.textContent = 'PDF · ' + (i + 1) + ' / ' + limit;
          const file = (limit <= 25 && prepared[i]?.file) ||
            await caption(row, at+i+1, rows.length, customer?.gc_code || item?.gc_code, signal, limit > 25);
          if (!current()) return;
          if (i && bytes + file.size > 32 * 1024 * 1024) break;
          bundle.push({ file, tracking: row.tracking });
          bytes += file.size;
          meter.value = i + 1;
        }
        doc = await pdfFile(bundle, signal, at, rows.length);
        if (!current()) return;
        docLength = bundle.length;
        download.href = localUrl(doc); download.download = doc.name; download.hidden = false;
        download.textContent = txt('داگرتنی PDF', 'تنزيل PDF', 'Download PDF') + ' (' + docLength + ')';
        pdf.hidden = true; sendPdf.hidden = !supports([doc]);
        sendPdf.textContent = txt('واتساپ بە PDF', 'واتساب بصيغة PDF', 'Share PDF') + ' (' + docLength + ')';
        const more = at + docLength < rows.length;
        note.textContent = 'PDF · \u2066' + group(docLength) + '\u2069' +
          (more ? txt(' · بۆ پاراستنی بیرگەی مۆبایل، دوای ئەم بەشە کۆمەڵی دواتر هەڵبژێرە.', ' · تابع بالدفعة التالية بعد هذا الملف.', ' · Use Next group after this file.') : '');
      } catch {
        if (current()) note.textContent = txt('PDF ئامادە نەبوو. دووبارە هەوڵ بدە.', 'تعذر إنشاء PDF. حاول مجدداً.', 'Could not create the PDF. Please retry.');
      } finally {
        busy = false; pdf.disabled = false;
        if (current()) { status.textContent = before; meter.value = meter.max; }
      }
    });
    sendPdf.addEventListener('click', () => {
      if (doc) shareNow([doc], docLength, shareText(rows.slice(at, at + docLength)));
    });
    download.addEventListener('click', e => {
      if (e.defaultPrevented || !current() || !doc || busy) { e.preventDefault(); return; }
      if (!window.__gcReceiptHandler) { advanceAfter(docLength); return; }
      // In the app a blob download opens a system chooser, which the user
      // can cancel. Share the existing file with no extra message or retry.
      e.preventDefault();
      if (supports([doc])) return shareNow([doc], docLength, '');
      note.textContent = txt('فایلەکە لە ئەپەکەدا ناکرێتەوە. لە وێبگەڕ دووبارە هەوڵ بدە.', 'تعذر فتح الملف في التطبيق. حاول من المتصفح.', 'Cannot open this file in the app. Try your browser.');
    });
    prepare();
  }

  async function review({ source, actor, stage, done, auto = false, skip }) {
    const ui = panel(actor, txt('تراک نەمبەری وێنەکان', 'تتبع الصور', 'Photo tracking'), recipient(source.customer, source.item) +
      '<small>' + txt('ژمارەی سەر وێنەکان بپشکنە. پارچە، کارتۆن و حیساب ناگۆڕێن.', 'راجع أرقام الصور. لن تتغير الكميات أو الحساب.', 'Review photo numbers. Quantities and charges stay unchanged.') +
      '</small><button class="btn" type="button" data-batch-read disabled>' +
      txt('خوێندنەوەی وێنە بێ ژمارەکان', 'قراءة الصور بلا رقم', 'Scan unassigned photos') +
      '</button><span data-review-progress role="status"></span>' +
      (skip ? '<button type="button" class="btn small-btn" data-share-saved>' +
        txt('بەردەوامبوون بۆ واتساپ بەبێ گۆڕانکاری', 'المتابعة إلى واتساب بدون تعديل', 'Continue to WhatsApp without edits') + '</button>' : '') +
      '<div class="gcp-edit-grid"></div>' +
      '<div class="actions" data-review-pages></div><div class="modal-foot"><button class="btn primary" type="button" data-save-links disabled>' +
      (skip ? txt('پاشەکەوتکردن و ئامادەکردنی واتساپ', 'حفظ وتجهيز واتساب', 'Save and prepare WhatsApp') :
        txt('پاشەکەوتکردنی ژمارەکان', 'حفظ الأرقام', 'Save numbers')) + '</button></div>');
    if (!ui) return;
    const { wrap, current, close, signal } = ui, $ = s => wrap.querySelector(s);
    const grid = $('.gcp-edit-grid'), scan = $('[data-batch-read]'), save = $('[data-save-links]'), status = $('[data-review-progress]');
    const error = e => { if (current()) status.textContent = e?.message === unavailable() ? unavailable() : kit().kuError(e.message); };
    const pageSize = 12;
    let rows, first = 0, busy = false;
    const update = () => {
      if (!current()) return;
      save.disabled = busy || !rows.some(r => r.code !== r.tracking);
      scan.disabled = busy || !rows.some(r => !r.code && !r.booked);
      grid.querySelectorAll('[data-photo-code]').forEach(field => {
        const row = rows[field.dataset.photoCode];
        const card = field.closest('.gcp-waybill');
        if (field !== document.activeElement) field.value = row.code;
        field.disabled = busy;
        const retry = card.querySelector('[data-read-code]');
        if (retry) retry.disabled = busy;
        const approve = card.querySelector('[data-confirm-code]');
        if (approve) approve.hidden = busy || !needsReview(row) || !row.code || row.conflict || row.multiple;
        card.querySelector('small').textContent = row.conflict ? wrongText() : row.multiple ? multiText() :
          needsReview(row) ? reviewText(row) : row.booked ? txt('تۆمارکراوی پارسێل', 'مسجل للطرد', 'Registered parcel') :
            row.code ? '✓' : missingText();
        card.classList.toggle('gcp-warn', Boolean(row.conflict || row.multiple || needsReview(row)));
      });
      if (!busy) {
        const missing = rows.filter(r => !r.code).length;
        const corrections = rows.filter(r => needsReview(r) || r.multiple || r.conflict).length;
        status.textContent = [rows.length - missing + ' / ' + rows.length,
          missing ? missing + ' ' + missingText() : '', corrections ? corrections + ' ' + reviewText() : ''].filter(Boolean).join(' · ');
      }
    };
    const show = start => {
      first = start;
      const end = Math.min(rows.length, first + pageSize);
      grid.innerHTML = rows.slice(first, end).map((row, i) => '<div class="gcp-photo-row"><a href="' + esc(row.url) +
        '" class="photo" target="_blank" rel="noopener noreferrer"><img alt="' + (first + i + 1) + '" loading="lazy" src="' + esc(row.url) +
        '"></a>' + inputHtml(first + i, row.code, row.booked) + '</div>').join('');
      $('[data-review-pages]').innerHTML = '<button type="button" class="btn small-btn" data-back-page' + (!first ? ' disabled' : '') + '>' +
        txt('پێشوو','السابق','Previous') + '</button><bdi>' + (first + 1) + '–' + end + ' / ' + rows.length +
        '</bdi><button type="button" class="btn small-btn" data-forward-page' + (end === rows.length ? ' disabled' : '') + '>' +
        txt('دواتر','التالي','Next') + '</button>';
      $('[data-back-page]').onclick = () => show(first - pageSize);
      $('[data-forward-page]').onclick = () => show(end);
      update();
    };
    async function read(list, full) {
      if (busy || !current()) return;
      busy = true; update();
      let failures = 0;
      try {
        for (let i = 0; i < list.length; ++i) {
          if (!current()) return;
          status.textContent = loading() + ' ' + (i + 1) + ' / ' + list.length;
          const row = list[i];
          if (row.booked) continue;
          try {
            const file = await imageFile(row, signal);
            const out = await readOne(file, current, full, list.length <= 24);
            recordLabel(row, out);
            row.conflict = hasConflict(row, source.item.gc_code || (source.item.directory_customer_id ? '' : 'NO-CODE'));
            if (out.code && !row.conflict && !row.multiple) {
              row.code = out.code; row.check = out.check;
            }
          } catch { failures++; }
          update();
        }
      } finally {
        busy = false;
        update();
        if (current() && failures) status.textContent = unavailable();
      }
    }
    try {
      status.textContent = loading();
      const fresh = await reloadItem(source, actor);
      if (!current()) return;
      rows = stageInfo(fresh, stage).map(row => ({ ...row, code: row.tracking }));
      show(0);
    } catch (e) { error(e); return; }
    const unassigned = () => rows.filter(r => !r.code && !r.booked);
    const shareSaved = $('[data-share-saved]');
    shareSaved?.addEventListener('click', () => {
      if (!current() || shareSaved.disabled) return;
      close(); skip();
    });
    scan.addEventListener('click', () => read(unassigned(), false));
    grid.addEventListener('input', e => {
      const row = rows[e.target.dataset.photoCode];
      if (!row || row.booked || busy) return;
      row.code = number(e.target.value); row.check = false; update();
    });
    grid.addEventListener('click', e => {
      const button = e.target.closest('[data-read-code],[data-confirm-code]');
      if (!button || busy) return;
      const row = rows[button.dataset.readCode ?? button.dataset.confirmCode];
      if (button.hasAttribute('data-read-code')) read([row], true);
      else { row.check = false; row.checkOwner = false; update(); }
    });
    save.addEventListener('click', async () => {
      if (!current() || busy) return;
      const changes = rows.filter(r => r.code !== r.tracking);
      const bad = changes.find(r => r.booked || (r.code && (!valid(r.code) || r.conflict || r.multiple || needsReview(r))));
      if (bad) {
        show(Math.floor(bad.index / pageSize) * pageSize);
        grid.querySelector('[data-photo-code="' + bad.index + '"]')?.focus();
        status.textContent = bad.conflict ? wrongText() : bad.multiple ? multiText() : reviewText(bad);
        return;
      }
      if (!changes.length) return;
      busy = true;
      if (shareSaved) shareSaved.disabled = true;
      update();
      try {
        for (let offset = 0; offset < changes.length; offset += 1000) {
          if (!current()) return;
          const saved = await kit().post('tag_photos', { item_id: source.item.id, updated_at: source.item.updated_at,
            customer_id: source.item.directory_customer_id ?? null, stage,
            changes: changes.slice(offset, offset + 1000).map(row => ({
              index: row.index, before: row.tracking || null, tracking: row.code || null,
            })) }, actor);
          if (!saved?.ok || saved.tagged !== Math.min(1000, changes.length - offset)) throw Error(unavailable());
        }
        if (!current()) return;
        close();
        kit().toast(txt('ژمارەکان پاشەکەوت کران.', 'تم حفظ الأرقام.', 'Numbers saved.'));
        await done();
      } catch (e) {
        if (current()) { busy = false; if (shareSaved) shareSaved.disabled = false; update(); error(e); }
        else if (active(document.body, actor)) kit().toast(unavailable(), 'bad');
      }
    });
    if (auto && unassigned().length) await read(unassigned(), false);
    else if (auto && skip) { close(); skip(); }
  }

  // Keep at most three full-resolution previews, even during a 1,000
  // parcel run. They point at the exact JPEG staged in the scan journal.
  // Earlier replies can update their own card, never another parcel's.
  function snapshots(root, actor) {
    const strip = root.querySelector('[data-snapshots]');
    const recent = new Map();
    let live = null;
    const states = {
      queued: () => txt('وێنە گیرا · چاوەڕێی تۆمارکردن', 'التُقطت الصورة · بانتظار الحفظ', 'Captured · saving'),
      saved: () => txt('وێنە و ژمارە تۆمار کران', 'حُفظت الصورة والرقم', 'Photo and number saved'),
      held: () => txt('چاوەڕێی پشکنین', 'بانتظار المراجعة', 'Needs review'),
      failed: () => txt('تۆمارکردن پشتڕاست نەکراوە', 'لم يتأكد الحفظ', 'Save unconfirmed'),
      refused: () => txt('وێنە تۆمار نەکرا', 'لم تحفظ الصورة', 'Photo not saved'),
    };
    function remove(code) {
      const shot = recent.get(code);
      if (!shot) return;
      URL.revokeObjectURL(shot.url);
      recent.delete(code);
    }
    function card(shot, anchor) {
      const button = document.createElement('button');
      button.className = 'gcp-capture';
      button.type = 'button';
      button.setAttribute('translate', 'no');
      button.dataset.snapshot = shot.code;
      button.innerHTML = '<img alt=""><span><bdi dir="ltr"></bdi><small></small></span>';
      button.querySelector('img').src = shot.url;
      button.querySelector('bdi').textContent = shot.code;
      button.setAttribute('aria-label', txt('بینینی وێنە', 'عرض الصورة', 'View photo') + ' ' + shot.code);
      button.onclick = () => {
        if (!active(anchor, actor) || !recent.has(shot.code)) return;
        reader()?.previewCapture?.({ anchor: button, file: shot.file, code: shot.code, back: txt('گەڕانەوە', 'رجوع', 'Back') });
      };
      return button;
    }
    function paint() {
      if (!active(root, actor)) return;
      const all = [...recent.values()].reverse();
      strip.hidden = !all.length;
      strip.replaceChildren(...all.map(shot => card(shot, root)));
      if (live?.isConnected) {
        live.replaceChildren(...(all[0] ? [card(all[0], live)] : []));
        live.hidden = !all.length;
      }
      update();
    }
    function update(code, state) {
      if (code && recent.has(code)) recent.get(code).state = state;
      if (!active(root, actor)) return;
      for (const view of [strip, live]) view?.querySelectorAll('[data-snapshot]').forEach(el => {
        const shot = recent.get(el.dataset.snapshot);
        if (!shot) return;
        el.dataset.state = shot.state;
        el.querySelector('small').textContent = states[shot.state]();
      });
    }
    function clear() {
      for (const code of recent.keys()) remove(code);
      strip.replaceChildren(); strip.hidden = true;
      live?.remove(); live = null;
    }
    function operator() { if (!active(root, actor)) clear(); }
    window.addEventListener('gc:staff-verified', operator);
    return {
      attach(el) {
        const status = el?.querySelector('.gc-lr-live-status');
        if (!status || !active(root, actor)) return;
        live = document.createElement('div');
        live.className = 'gcp-live-last';
        status.before(live);
        paint();
      },
      add(code, file) {
        if (!active(root, actor)) return;
        remove(code);
        if (file) recent.set(code, { code, file, url: URL.createObjectURL(file), state: 'queued' });
        while (recent.size > 3) remove(recent.keys().next().value);
        paint();
      },
      update,
      close() { window.removeEventListener('gc:staff-verified', operator); clear(); },
    };
  }

  // The live reader holds this exact exposure until onCode resolves.
  // Copy it before the next frame. The journal only accepts bounded JPEGs.
  async function capture(frame, photo) {
    const canvas = document.createElement('canvas');
    let url;
    try {
      let image = frame;
      if (photo) {
        image = new Image();
        url = URL.createObjectURL(photo);
        await new Promise((ok, fail) => { image.onload = ok; image.onerror = fail; image.src = url; });
      }
      if (!image?.width || !image.height) throw Error('image');
      const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
      canvas.width = Math.round(image.width * scale); canvas.height = Math.round(image.height * scale);
      const ctx = canvas.getContext('2d', { alpha: false });
      ctx.fillStyle = 'white'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const jpeg = await encodeJpeg(canvas, .84);
      if (!jpeg?.size || jpeg.size > 2500000) throw Error('image');
      return new File([jpeg], 'label.jpg', { type: 'image/jpeg' });
    } finally {
      canvas.width = canvas.height = 0;
      if (url) URL.revokeObjectURL(url);
    }
  }
  async function openReview(actor, loadId, trigger) {
    const panel = await import('/app/dubai-photo-review.js?v=20270101-review-1');
    if (active(trigger, actor) && !document.getElementById('glModal')) {
      panel.openReview({actor, loadId, trigger, kit:kit(), txt, esc, number, valid, active,
        trackingText, readOne, imageFile, recordLabel, hasConflict, wrongText, multiText, missingText, needsReview, reviewText});
    }
  }

  window.gcCargoPhotos = Object.freeze({ intake, share, groups, review, openReview, listText, capture, snapshots, panel, linkCounts, splitButton, split });
})();
