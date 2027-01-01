// Dubai archive review. Each edit belongs to a particular photo, not to its
// position in the filtered results. No draft, signed URL or receipt is cached.
const photosPerPage = 12;
const linesPerPage = 8;
const stamp = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const count = value => Number.isSafeInteger(value) && value >= 0;
const totals = value => value && ['linked','missing','refs','total','matches','blocked'].every(k => count(value[k]))
  && value.total === value.linked + value.missing + value.refs + value.blocked && value.matches <= value.refs;
const sameLine = (a,b) => a && b && ['id','load_id','load_code','name','gc_code','item_type','mode','status']
  .every(k => a[k] === b[k]);

export function openReview({ actor, loadId, trigger, kit, txt:t, esc, number, valid, active, trackingText,
  readOne, imageFile, recordLabel, hasConflict, wrongText, multiText, missingText, needsReview, reviewText }) {
  const title = t('پشکنینی وێنەکانی دوبەی','مراجعة صور دبي','Dubai photo review');
  const back = kit.modal('<span translate="no">' + title + '</span>',
    '<div class="gpr" data-photo-review translate="no"><div class="gpr-scroll" tabindex="-1"></div>' +
    '<div class="gpr-foot"><div role="status" aria-live="polite"></div><div class="gpr-actions"></div></div></div>', {wide:true});
  const dialog = back.querySelector('.gl-modal'), root = back.querySelector('[data-photo-review]');
  const $ = selector => root.querySelector(selector);
  const pane = $('.gpr-scroll'), status = $('[role="status"]'), actions = $('.gpr-actions');
  const close = back.querySelector('[data-close]');
  dialog.classList.add('gpr-dialog');
  close.setAttribute('aria-label',t('داخستن','إغلاق','Close'));
  close.focus({preventScroll:true});

  let board, group = 'missing', filter = '', offset = 0, page, rows = [], stage = '', busy = false, scan;
  let selection, zoom, refreshLoad = false, lastSaved = '';
  const live = () => active(root,actor);
  const askDiscard = () => !rows.some(changed) || window.confirm(t(
    'گۆڕانکارییەکان پاشەکەوت نەکراون. وازیان لێ دەهێنیت؟',
    'هناك تغييرات غير محفوظة. هل تريد تجاهلها؟','Discard the unsaved tracking changes?'));
  function dismiss(e) {
    if (e.type === 'keydown' && (e.key !== 'Escape' || e.defaultPrevented)) return;
    if (e.type === 'click' && e.target !== back && !e.target.closest('[data-close]')) return;
    if (!live()) return;
    if (zoom || close.disabled || !askDiscard()) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (zoom) shrink();
    }
  }
  back.addEventListener('click',dismiss,true);
  document.addEventListener('keydown',dismiss,true);
  const gone = new MutationObserver(() => {
    if (back.isConnected) return;
    gone.disconnect();
    document.removeEventListener('keydown',dismiss,true);
    scan?.abort();
    if (active(trigger,actor)) {
      trigger.focus({preventScroll:true});
      if (refreshLoad && loadId && kit.state.load?.id === loadId) kit.refreshLoad(loadId).catch(kit.fail);
    }
  });
  gone.observe(document.body,{childList:true});

  const btn = (action,label,primary=false,attrs='') =>
    `<button type="button" class="btn${primary?' primary':''}" data-pr="${action}" ${attrs}>${label}</button>`;
  const label = () => group === 'refs' ? t('ژمارەی سەر وێنە','أرقام على الصور','Photo references') :
    t('وێنەی بێ ژمارە','صور بلا رقم','Missing numbers');
  const refresh = () => btn('reload',t('نوێکردنەوە','تحديث','Refresh'));
  const photo = i => t('وێنە','صورة','Photo') + ' ' + (i+1);
  const linked = () => t('بە پارسێل بەستراوەتەوە','مرتبطة بطرد','Linked to parcel');
  const reference = () => t('تەنها ژمارەی سەر وێنە','رقم على الصورة فقط','Photo reference only');
  const noReceipt = () => t('تەنها ژمارەی سەر وێنەکان دەگۆڕێت. پارچە، بۆکس، گەیشتن و کرێ وەک خۆیان دەمێنن.',
    'يتغير ربط الصور فقط. لا يتغير عدد القطع أو الصناديق أو الوصول أو الرسوم.',
    'Only photo links change. Pieces, boxes, arrivals and charges stay the same.');
  const stateName = v => ({receiving:t('وەرگرتن','استلام','Receiving'),shipped:t('لە ڕێگایە','في الطريق','In transit'),
    arrived:t('گەیشتووە','وصلت','Arrived')})[v];
  const badge = line => `<bdi class="gpr-code">${esc(line.gc_code || t('بێ کۆد','بلا رمز','No code'))}</bdi>`;
  const identity = line => `<div class="gpr-id"><strong><bdi>${esc(line.name)}</bdi> ${badge(line)}</strong>
    <span>${t('بار','شحنة','Load')} <bdi>${esc(line.load_code)}</bdi> · ${stateName(line.status)} · <bdi>${esc(line.item_type)}</bdi></span></div>`;
  const updates = () => rows.filter(changed);
  const ready = row => !!row.url && !row.failed && !row.conflict && !row.multiple;
  const acceptable = code => valid(code) && !/^(GCN?[-_]|GC[0-9]+$|GCBIN)/.test(code);
  function changed(row) {
    return Boolean(row.attach || row.code !== (row.tracking || ''));
  }
  function say(text = '', warning = false) {
    status.textContent = text;
    $('.gpr-foot').hidden = !text && !actions.childElementCount;
    status.classList.toggle('gpr-error',warning);
  }
  function render(next,html,foot = '') {
    stage = next;
    root.dataset.stage = next;
    pane.innerHTML = html;
    actions.innerHTML = foot;
    say();
    pane.scrollTop = 0;
    pane.focus({preventScroll:true});
  }
  function working(on, saving = false) {
    busy = on;
    root.setAttribute('aria-busy',String(on));
    close.disabled = on && saving;
    pane.inert = on;
    actions.inert = on;
  }
  async function request(data) {
    const result = await kit.post('dubai_photo_review',data,actor);
    if (!live() || result?.ok !== true || !result.review) throw Error('incomplete');
    return result.review;
  }
  function unavailable(error, saving = false) {
    if (!live()) return;
    working(false);
    const auth = [401,403].includes(error?.status);
    const changed = error?.body?.code === 'photo_changed';
    const message = auth ? t('مۆڵەتی پشکنینی دوبەیت نییە یان پێویستە دووبارە بچیتە ژوورەوە.',
      'تحقق من صلاحية مراجعة دبي أو سجل الدخول مجدداً.','Check your Dubai access or sign in again.') :
      changed ? t('تۆمارەکە گۆڕاوە. لیستەکە نوێ بکەرەوە و وێنەکان بپشکنە.',
        'تغير السجل. حدّث القائمة وراجع الصور.','This record changed. Refresh the list and check the photos.') :
      saving ? t('پاشەکەوتکردن پشتڕاست نەبووەوە. لیستەکە نوێ بکەرەوە و ئەنجامەکە بپشکنە. داواکارییەکە دووبارە نانێردرێت.',
        'لم يتأكد الحفظ. حدّث القائمة وتحقق من النتيجة. لن نعيد الإرسال.',
        'Save unconfirmed. Refresh the list to check the result. No automatic retry.') :
        t('پشکنین تەواو نەبوو. پەیوەندییەکە بپشکنە و لیستەکە نوێ بکەرەوە.',
          'تعذر إكمال المراجعة. تحقق من الاتصال وحدّث القائمة.','Review unavailable. Check your connection and refresh the list.');
    rows = []; page = selection = board = null;
    render('error','<p class="gpr-empty" role="alert">' + message + '</p>',auth?'':refresh());
    if (lastSaved) say(lastSaved);
  }
  function pager(from,size,total) {
    return `<div class="gpr-pager">${btn('prev',t('پێشوو','السابق','Previous'),false,from?'':'disabled')}
      <bdi dir="ltr">${total?from+1:0}–${Math.min(from+size,total)} / ${total}</bdi>
      ${btn('next',t('دواتر','التالي','Next'),false,from+size<total?'':'disabled')}</div>`;
  }
  async function overview(resume) {
    working(true);
    rows = []; page = selection = null;
    render('loading','<p class="gpr-empty">' + t('لیستەکە بار دەبێت…','جارٍ تحميل القائمة…','Loading the list…') + '</p>');
    try {
      board = await request({mode:'list',load_id:loadId});
      if (!totals(board) || !Array.isArray(board.lines) || board.lines.some(l => !totals(l) || !l.id ||
        !l.load_id || !l.name || !stateName(l.status) || (loadId && loadId !== l.load_id))) throw Error('board');
      if (resume) {
        const current = board.lines.find(l=>sameLine(l,resume.line));
        if (current?.[group]) return openLine(current,Math.min(resume.skip, Math.floor((current[group]-1)/photosPerPage)*photosPerPage));
      }
      if (!board[group]) group = board.missing ? 'missing' : board.refs ? 'refs' : 'missing';
      showBoard();
    } catch (error) { unavailable(error); }
  }
  function showBoard() {
    rows = []; page = selection = null;
    working(false);
    const detail = group === 'missing'
      ? t('کڕیارێک هەڵبژێرە و بارکۆدی وێنەکانی بخوێنەوە.','اختر عميلاً لقراءة الباركود من الصور.','Choose a customer to read barcodes from photos.')
      : t('ژمارە لەسەر وێنەکە هەیە. هێشتا بە پارسێل نەبەستراوەتەوە.',
          'الرقم على الصورة ولم يُربط بطرد بعد.','These photos have numbers but no linked parcel yet.');
    const tabs = ['missing','refs'].map(k => btn(k,`<b>${board[k]}</b>${k === 'missing'
      ? t('بێ ژمارە','بلا رقم','Missing numbers') : t('ژمارەی سەر وێنە','رقم على الصورة','Photo references')}`,false,
      'aria-pressed="' + (group === k) + '"')).join('');
    const search = t('گەڕان بە GC، ناو یان بار','بحث بالرمز أو الاسم أو الشحنة','Find GC, customer or load');
    render('list',`<div class="gpr-bar"><strong>${loadId?t('ئەم بارە','هذه الشحنة','This load'):t('بارەکانی دوبەی','شحنات دبي','Dubai loads')}</strong>${refresh()}</div>
      <div class="gpr-score"><bdi dir="ltr">${board.linked} / ${board.total}</bdi> ${linked()}</div>
      <div class="gpr-tabs">${tabs}</div>
      <div class="gpr-hint">${detail}${group === 'refs' && board.matches ? ' · ' +
        t('ئامادەی بەستنەوە','متاحة للربط','Ready to link') + ' ' + board.matches : ''}</div>
      ${board.blocked?'<div class="gpr-error">'+board.blocked+' '+t('وێنە بۆ پاراستنی خاوەنەکەی جیا کراوەتەوە. بەڕێوەبەر بیپشکنێت.',
        'صور تحتاج تحقق الإدارة من الملكية.','photos need an ownership check by an administrator.')+'</div>':''}
      <input class="field" type="search" data-pr-filter autocomplete="off" aria-label="${search}" placeholder="${search}" value="${esc(filter)}">
      <div data-pr-lines></div>`);
    showLines();
    if (lastSaved) say(lastSaved);
  }
  function showLines() {
    const query = number(filter).replace(/^GC-?(?=\d)/,'GC');
    const lines = board.lines.filter(l=>l[group] && [l.gc_code,l.name,l.item_type,l.load_code]
      .some(value=>number(value).replace(/^GC-?(?=\d)/,'GC').includes(query)));
    offset = Math.max(0,Math.min(offset,Math.floor((lines.length-1)/linesPerPage)*linesPerPage));
    $('[data-pr-lines]').innerHTML = lines.length ? lines.slice(offset,offset+linesPerPage).map(l =>
      `<button type="button" class="gpr-line" data-pr="open" data-line="${esc(l.id)}">${identity(l)}
        <span class="gpr-count">${l[group]}</span></button>`).join('') +
      (lines.length>linesPerPage ? pager(offset,linesPerPage,lines.length) : '') :
      '<div class="gpr-empty">' + (filter ? t('هیچ ئەنجامێک نەدۆزرایەوە.','لا توجد نتائج.','No matches.') :
        t('هیچ وێنەیەک لەم بەشەدا نییە.','لا صور في هذا القسم.','No photos in this group.')) + '</div>';
  }

  const details = () => ({load_id:page.line.load_id,item_id:page.line.id,group,skip:page.skip});
  async function openLine(line,skip) {
    working(true);
    rows = []; page = selection = null;
    render('loading',identity(line) + '<p class="gpr-empty">' +
      t('وێنەکان بار دەبن…','جارٍ تحميل الصور…','Loading photos…') + '</p>');
    try {
      const data = await request({mode:'page',load_id:line.load_id,item_id:line.id,group,skip});
      if (!sameLine(data.line,line) || !totals(data.line) || data.skip !== skip || data.group !== group ||
          !stamp(data.version) || !Array.isArray(data.rows) || !data.rows.length ||
          data.rows.length !== Math.min(data.line[group]-skip,photosPerPage) ||
          data.rows.some((r,i) => !count(r?.index) || r.index>=data.line.total || (i && data.rows[i-1].index>=r.index) ||
            (group==='missing' ? r.tracking!==null || r.match : typeof r.tracking!=='string' || !r.tracking) ||
            typeof r.match!=='boolean' || !(r.url===null || (typeof r.url==='string' && r.url.startsWith('https://'))))) {
        throw {body:{code:'photo_changed'}};
      }
      page = data;
      rows = data.rows.map(r=>({...r,code:r.tracking || '',failed:!r.url}));
      working(false);
      editor();
      if (lastSaved) say(lastSaved);
    } catch (error) { unavailable(error); }
  }
  function thumb(r) {
    const text = t('گەورەکردنی وێنە','تكبير الصورة','Enlarge photo') + ' ' + (r.index+1);
    return r.url && !r.failed ?
      `<button class="gpr-photo" type="button" data-pr="zoom" aria-label="${text}">
        <img data-preview="${r.index}" src="${esc(r.url)}" referrerpolicy="no-referrer" alt="${photo(r.index)}"></button>` :
      '<div class="gpr-photo">—</div>';
  }
  function explain(r) {
    if (r.failed) return t('وێنەکە بار نەبوو. نوێی بکەرەوە.','تعذر تحميل الصورة. حدّث الصفحة.','Photo unavailable. Refresh to retry.');
    if (r.conflict) return wrongText();
    if (r.multiple) return multiText();
    if (r.other) return t('ئەم ژمارەیە هی ڕیز یان کڕیارێکی ترە.','الرقم يخص سطراً أو عميلاً آخر.','This number belongs to another line or customer.');
    if (r.code && !acceptable(r.code)) return t('ژمارەی گواستنەوە بپشکنە.','تحقق من رقم البوليصة.','Check the waybill number.');
    if (r.tracking && !r.code) return t('ژمارەی نوێ بنووسە یان بگەڕێوە.','أدخل الرقم البديل أو تراجع.','Enter a replacement or undo.');
    if (needsReview(r) && !r.confirmed && r.code) return reviewText(r);
    if (r.retry) return missingText();
    return '';
  }
  function card(r) {
    const title = photo(r.index);
    return `<article class="gpr-card" data-index="${r.index}">
      <div class="gpr-image">${thumb(r)}<span>${title}</span></div>
      <div class="gpr-form">
        <label>${trackingText()}<input type="text" class="field" dir="ltr" data-pr-code aria-label="${trackingText()} ${r.index+1}"
          autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" maxlength="80"
          value="${esc(r.code)}" placeholder="JTE… / 50…" aria-describedby="pr-msg-${r.index}"></label>
        <div class="gpr-mini">
          ${btn('read',t('خوێندنەوە','قراءة','Read label'))}
          ${r.match?btn('link',t('بەستنەوە','ربط','Link parcel')):''}
          ${btn('undo',t('پاشگەزبوونەوە','تراجع','Undo'))}
        </div>
      </div>
      <div class="gpr-info" id="pr-msg-${r.index}"></div>
      <label class="gpr-check"><input type="checkbox" data-pr-confirm>${t('لیبڵ و کڕیارم پشکنی','راجعت الملصق والعميل','I checked the label and customer')}</label>
    </article>`;
  }
  const node = r => $('[data-index="'+r.index+'"]');
  function paint(r) {
    const wrap = node(r), input = wrap.querySelector('input[data-pr-code]');
    const message = explain(r), warn = Boolean(message);
    input.disabled = !ready(r);
    if (input.value !== r.code && input !== document.activeElement) input.value = r.code;
    input.setAttribute('aria-invalid',String(!!(changed(r) && warn)));
    wrap.classList.toggle('gpr-active',changed(r));
    wrap.querySelector('[data-pr="read"]').disabled = !ready(r);
    wrap.querySelector('[data-pr="undo"]').hidden = !changed(r);
    const link = wrap.querySelector('[data-pr="link"]');
    if (link) link.hidden = changed(r) || !ready(r);
    const checkbox = wrap.querySelector('[data-pr-confirm]');
    checkbox.checked = !!r.confirmed;
    checkbox.parentElement.hidden = !ready(r) || !needsReview(r) || !r.code || !changed(r);
    const info = wrap.querySelector('.gpr-info');
    info.classList.toggle('gpr-error',warn);
    info.textContent = message || (r.attach ? t('ئامادەی بەستنەوە','جاهزة للربط','Ready to link') :
      changed(r) && r.tracking ? t('پێشتر','سابقاً','Before')+' · '+r.tracking :
      !changed(r) && r.tracking ? (r.match?t('پارسێل دۆزرایەوە','تم العثور على الطرد','Parcel found'):reference()) : '');
    info.hidden = !info.textContent;
  }
  function tally() {
    const modified = updates(), preview = $('[data-pr="preview"]');
    preview.disabled = !modified.length || modified.some(r=>!ready(r) || explain(r) || !acceptable(r.code));
    preview.textContent = t('پشکنینی کۆتایی','المراجعة النهائية','Final check')+' · '+modified.length;
  }
  function editor(focus) {
    selection = null;
    const count = page.line[group];
    render('edit',`<div class="gpr-bar">${identity(page.line)}${btn('back',t('لیست','القائمة','List'))}</div>
      <div class="gpr-bar"><strong>${label()} · ${count}</strong>
      ${group==='missing' ? btn('batch',t('خوێندنەوەی ئەم پەڕەیە','قراءة هذه الصفحة','Read this page')):''}</div>
      <p class="gpr-hint">${group==='refs'?t('تەنها ژمارەی هەڵە بگۆڕە. ئەگەر پارسێل دۆزرایەوە، «بەستنەوە» هەڵبژێرە.',
          'صحح الرقم الخطأ فقط. اختر «ربط» عند العثور على الطرد.','Correct only wrong numbers. Choose Link parcel if a match is found.') :
          t('وێنەکە دابگرە بۆ گەورەکردن. ژمارەکان لەگەڵ لیبڵ بپشکنە.',
            'اضغط على الصورة لتكبيرها. طابق الأرقام مع الملصقات.','Tap a photo to enlarge it. Check each number against its label.')}</p>
      <div class="gpr-grid">${rows.map(card).join('')}</div>
      ${count>photosPerPage?pager(page.skip,photosPerPage,count):''}`,refresh()+btn('preview','',true,'disabled'));
    rows.forEach(paint);
    tally();
    if (focus) node(focus)?.scrollIntoView({block:'center'});
  }
  async function read(target) {
    const batch = !target;
    const todo = target ? [target] : rows.filter(r=>!r.code && ready(r));
    if (!todo.length) return say(t('وێنەی بەتاڵ نەماوە.','لا صور فارغة.','No blank entries to read.'));
    if (target && changed(target) && !window.confirm(t('ژمارەی نوێ بە خوێندنەوە بگۆڕدرێت؟',
      'استبدال التعديل بقراءة جديدة؟','Replace this edit with a new reading?'))) return;
    const controller = new AbortController();
    scan = controller;
    working(true);
    const current = () => live() && !controller.signal.aborted && scan === controller;
    const stop = document.createElement('button');
    stop.type = 'button'; stop.className = 'btn'; stop.dataset.prStop = '';
    stop.textContent = t('وەستان','إيقاف','Stop');
    stop.addEventListener('click',()=>{ stop.disabled = true; controller.abort(); });
    $('.gpr-foot').appendChild(stop);
    actions.hidden = true;
    let done = 0;
    for (const r of todo) {
      if (!current()) break;
      say(t('خوێندنەوە','قراءة','Reading')+' · '+(done+1)+' / '+todo.length);
      let out;
      try {
        const file = await imageFile(r,controller.signal);
        if (!current()) break;
        out = await readOne(file,current,!batch);
      } catch { out = {}; }
      if (!current()) break;
      recordLabel(r,out);
      r.conflict = hasConflict(r,page.line.gc_code || 'NO-CODE');
      r.confirmed = false;
      r.retry = !out.code && !r.code;
      if (ready(r) && out.code && acceptable(out.code)) {
        r.check = out.check;
        r.code = out.code;
        r.other = r.attach = false;
      } else if (!ready(r)) {
        r.code = r.tracking || ''; r.attach = false;
      }
      done++;
      paint(r);
    }
    if (!live()) return;
    stop.remove();
    actions.hidden = false;
    scan = null;
    working(false);
    tally();
    say(t('پشکنرا','تم الفحص','Checked') + ' · ' + done + ' / ' + todo.length);
  }

  function enlarge(r,button) {
    if (!r.url || r.failed || zoom) return;
    const large = document.createElement('div');
    large.className = 'gpr-zoom';
    large.innerHTML = `<div class="gpr-bar"><bdi>${esc(r.code || photo(r.index))}</bdi>
      ${btn('shrink',t('گەڕانەوە','رجوع','Back'))}</div>
      <div class="gpr-pan"><button type="button" data-pr="magnify" aria-pressed="false" aria-label="${t('گەورەکردن','تكبير','Zoom')}">
        <img referrerpolicy="no-referrer" src="${esc(r.url)}" alt="${photo(r.index)}"></button></div>`;
    zoom = {large,button};
    root.appendChild(large);
    pane.hidden = $('.gpr-foot').hidden = true;
    large.querySelector('button').focus({preventScroll:true});
  }
  function shrink() {
    if (!zoom) return;
    const {large,button} = zoom;
    zoom = null;
    large.remove();
    pane.hidden = $('.gpr-foot').hidden = false;
    button.focus({preventScroll:true});
  }
  function allowSave() {
    if (stage !== 'preview' || !selection || busy) return;
    const ack = $('[data-pr-ack]');
    const images = Array.from(pane.querySelectorAll('img[data-preview]'));
    const visible = images.length === selection.preview.length && images.every(img=>img.complete && img.naturalWidth>0);
    $('[data-pr="save"]').disabled = !visible || (ack && !ack.checked) || updates().some(r=>!ready(r));
  }
  function showPreview() {
    const booked = selection.preview.filter(p=>p.booked).length;
    const refs = selection.preview.length - booked;
    const willLink = t('بە پارسێل دەبەسترێتەوە','سيُربط بطرد','Will link to parcel');
    const acknowledgement = refs ? '<div class="gpr-disclosure"><p>'+t(
      'ژمارەی سەر وێنە بۆ ناسینەوەی خاوەنی کاڵای پێشتر وەرگیراوە. دووبارە سکان ناکرێتەوە وەک پارچەی نوێ. بۆ کاڵای نوێ «سکانی دوبەی» بەکاربهێنە.',
      'الرقم على الصورة يحدد صاحب بضاعة مستلمة ولا يمكن تسجيله ثانية كقطعة جديدة. للبضاعة الجديدة استخدم مسح دبي.',
      'Photo references identify goods already received. The number cannot be scanned again as a new piece. Use Dubai scan for new arrivals.')+
      '</p><label class="gpr-check"><input type="checkbox" data-pr-ack>'+t('دڵنیام ئەم کاڵایانە پێشتر وەرگیراون',
        'أؤكد أن هذه البضائع مستلمة مسبقاً','These goods were already received')+'</label></div>' : '';
    const edit = btn('edit',t('دەستکاری','تعديل','Edit'));
    const confirm = btn('save',t('پشتڕاستکردنەوە و پاشەکەوت','تأكيد وحفظ','Confirm and save')+' · '+selection.preview.length,true,'disabled');
    render('preview',`<div class="gpr-bar">${identity(page.line)}</div>
      <h3>${t('پشکنینی کۆتایی','المراجعة النهائية','Final check')}</h3>
      <div class="gpr-hint">${noReceipt()}</div>
      <div class="gpr-summary"><span>${willLink} · ${booked}</span><span>${reference()} · ${refs}</span></div>
      ${selection.preview.map(p=>{
        const r = rows.find(r=>r.index===p.index);
        return `<article class="gpr-result" data-index="${p.index}">${thumb(r)}
          <div><span>${photo(p.index)} · ${p.booked?willLink:reference()}</span>
          ${r.tracking && r.tracking!==p.tracking ? '<del dir="ltr">'+esc(r.tracking)+'</del>':''}
          <strong dir="ltr">${esc(p.tracking)}</strong>
          ${p.repeated ? '<span class="gpr-warn">'+t('ژمارەی دووبارە، پارچە زیاد ناکات','رقم مكرر، لن تضاف قطعة','Repeated number, no piece added')+'</span>':''}</div>
        </article>`;
      }).join('')}${acknowledgement}`,edit+confirm);
    allowSave();
  }
  async function check(saving) {
    if (saving) {
      allowSave();
      if ($('[data-pr="save"]').disabled) return;
    }
    const changedRows = updates();
    if (!changedRows.length || changedRows.some(r=>!ready(r) || explain(r) || !acceptable(r.code))) return;
    const changes = changedRows.map(r=>({index:r.index,tracking:r.code}));
    working(true,saving);
    say(saving?t('پاشەکەوت دەکرێت…','جارٍ الحفظ…','Saving…'):t('پشکنین…','جارٍ الفحص…','Checking…'));
    try {
      const result = await request({...details(),version:page.version,changes,
        ...(saving?{mode:'save',approval:selection.approval}:{mode:'preview'})});
      if (result.version !== page.version || !stamp(result.approval) || !Array.isArray(result.preview) ||
        result.preview.length !== changes.length || result.preview.some((p,i)=>p?.index!==changes[i].index ||
          p.tracking!==changes[i].tracking || typeof p.booked!=='boolean' || typeof p.repeated!=='boolean' ||
          (saving && (p.booked!==selection.preview[i].booked || p.repeated!==selection.preview[i].repeated))) ||
        (saving && (result.saved!==changes.length || result.approval!==selection.approval))) throw Error('incomplete');
      working(false);
      if (!saving) {
        selection = result;
        showPreview();
        return;
      }
      refreshLoad = true;
      const booked = result.preview.filter(p=>p.booked).length;
      lastSaved = t('پاشەکەوت کرا','تم الحفظ','Saved') + ' · ' + result.saved + '   ' + linked() + ' · ' + booked;
      return overview(page);
    } catch (error) {
      if (!live()) return;
      working(false);
      const offending = changedRows.find(r=>r.index===error?.body?.index);
      if (error?.body?.code === 'photo_other' && offending) {
        offending.other = true;
        editor(offending);
        say(explain(offending),true);
      } else if (!saving && ![401,403,409].includes(error?.status)) {
        say(t('پشکنین تەواو نەبوو. ژمارەکان و پەیوەندییەکەت بپشکنە.',
          'تعذر الفحص. تحقق من الأرقام والاتصال.','Check the numbers and connection, then preview again.'),true);
      } else {
        if (saving) refreshLoad = true;
        unavailable(error,saving);
      }
    }
  }
  const findRow = el => rows.find(r=>String(r.index) === el.closest('[data-index]')?.dataset.index);
  root.addEventListener('load',e=>{
    if (live() && e.target.matches?.('img[data-preview]')) allowSave();
  },true);
  root.addEventListener('error',e=>{
    const image = e.target;
    if (!live() || !image.matches?.('img[data-preview]') || !root.contains(image)) return;
    const r = findRow(image);
    if (!r) return;
    r.failed = true;
    if (stage==='edit') { paint(r); tally(); }
    if (stage==='preview' && !busy) {
      $('[data-pr="save"]').disabled = true;
      say(explain(r),true);
    }
  },true);
  root.addEventListener('input',e=>{
    if (!live() || busy || zoom) return;
    const field = e.target;
    if (stage==='preview' && field.matches('[data-pr-ack]')) { allowSave(); return; }
    if (stage==='list' && field.matches('[data-pr-filter]')) {
      filter = field.value; offset = 0; showLines();
      return;
    }
    const r = findRow(field);
    if (!r || stage!=='edit' || !ready(r)) return;
    lastSaved = ''; say();
    if (field.matches('[data-pr-code]')) {
      const code = number(field.value);
      if (code !== r.code) {
        r.code = code;
        r.confirmed = r.check = r.attach = r.other = r.retry = false;
      }
    } else if (field.matches('[data-pr-confirm]')) r.confirmed = field.checked;
    paint(r); tally();
  });
  root.addEventListener('focusout',e=>{
    if (live() && stage==='edit' && e.target.matches('[data-pr-code]')) {
      const r = findRow(e.target);
      if (r) e.target.value = r.code;
    }
  });
  root.addEventListener('click',e=>{
    const button = e.target.closest('button[data-pr]');
    if (!live() || !button || button.disabled || busy || !root.contains(button)) return;
    const action = button.dataset.pr, r = findRow(button);
    if (zoom) {
      if (action==='shrink') shrink();
      if (action==='magnify') button.setAttribute('aria-pressed',String(button.getAttribute('aria-pressed')!=='true'));
      return;
    }
    lastSaved = '';
    if (action==='reload') {
      if (askDiscard()) overview(page);
    } else if (stage==='list') {
      if (['missing','refs'].includes(action)) { group=action; offset=0; showBoard(); }
      if (action==='open') {
        const line = board.lines.find(l=>l.id===button.dataset.line);
        if (line) openLine(line,0);
      }
      if (action==='next' || action==='prev') {
        offset += linesPerPage * (action==='next'?1:-1);
        showLines(); pane.scrollTop = 0; pane.focus({preventScroll:true});
      }
    } else if (action==='zoom' && r) enlarge(r,button);
    else if (stage==='preview') {
      if (action==='edit') editor();
      if (action==='save' && selection) check(true);
    } else if (stage==='edit') {
      if (action==='back' && askDiscard()) showBoard();
      if ((action==='next' || action==='prev') && askDiscard())
        openLine(page.line,page.skip+photosPerPage*(action==='next'?1:-1));
      if (action==='batch' && group==='missing') read();
      if (action==='preview') check(false);
      if (r && action==='read' && ready(r)) read(r);
      if (r && (action==='undo' || (action==='link' && r.match && ready(r)))) {
        r.code = r.tracking || '';
        r.attach = action==='link';
        r.check = r.confirmed = r.other = r.retry = false;
        say(); paint(r); tally();
      }
    }
  });
  overview();
}
