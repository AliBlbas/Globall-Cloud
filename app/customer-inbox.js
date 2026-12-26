// Private, on-demand inbox. The dashboard supplies page one. Keep only one
// additional page and a stack of cursors in the current portal session.
const words = {
  all:['هەموو','الكل','All'],
  unread:['نەخوێندراوە','غير مقروءة','Unread'],
  cargo:['بارەکان','الشحنات','Shipments'],
  filter:['پاڵاوتنی ئاگادارکردنەوەکان','تصفية الإشعارات','Filter notifications'],
  refresh:['نوێکردنەوە','تحديث','Refresh'],
  page:['لاپەڕە','صفحة','Page'],
  newer:['نوێتر','الأحدث','Newer'],
  older:['کۆنتر','الأقدم','Older'],
  readPage:['نیشانکردنی ئەم لاپەڕەیە وەک خوێندراو','تحديد هذه الصفحة كمقروءة','Mark this page as read'],
  loading:['بارکردن…','جارٍ التحميل…','Loading…'],
  saving:['پاشەکەوتکردن…','جارٍ الحفظ…','Saving…'],
  saved:['وەک خوێندراو نیشان کرا','تم التحديد كمقروءة','Marked as read'],
  empty:['هیچ ئاگادارکردنەوەیەک نییە.','لا توجد إشعارات.','No notifications yet.'],
  caughtUp:['هەموو ئاگادارکردنەوەکانت خوێندووەتەوە.','قرأت كل الإشعارات.','You’ve read all your notifications.'],
  noCargo:['هێشتا ئاگادارکردنەوەی بارت نییە.','لا توجد إشعارات شحن بعد.','No shipment notifications yet.'],
  end:['لەو لاپەڕەیەدا هیچ نەماوە.','لم يتبق شيء في هذه الصفحة.','No more notifications on this page.'],
  retry:['دووبارە هەوڵ بدەوە','إعادة المحاولة','Try again'],
  loadFailed:['پەڕەکە بار نەبوو.','تعذّر تحميل الصفحة.','Could not load this page.'],
  uncertain:['نیشانکردنەکە پشتڕاست نەکرایەوە. دۆخەکە نوێ بکەرەوە.','تعذّر تأكيد الحفظ. حدّث الحالة.','Could not confirm the change. Refresh to check.'],
  changed:['لیستەکە گۆڕاوە. لە نوێترینەوە دەست پێ بکە.','تغيّرت القائمة. ابدأ من الأحدث.','The list changed. Start from the latest notifications.'],
};
const t = key => words[key][{ckb:0,ar:1,en:2}[window.GCLocale?.lang] ?? 0];
const num = n => '<bdi dir="ltr">' + n + '</bdi>';
const filters = ['all','unread','cargo'];
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;

function checked(account,customer,filter,before) {
  const {inbox:meta,notifications:rows} = account;
  if (!meta || meta.customer!==customer || meta.filter!==filter || meta.before!==before ||
      !Array.isArray(rows) || rows.length>30 ||
      rows.some(r=>typeof r?.id!=='string'||!uuid.test(r.id)||r.id===before||
        !Number.isFinite(Date.parse(r.created_at)) || (filter==='unread' && r.read_at)) ||
      new Set(rows.map(r=>r.id)).size!==rows.length ||
      ![meta.total,meta.unread,meta.cargo].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=meta.total) ||
      (meta.next!==null && (rows.length!==30 || meta.next!==rows[29].id))) return null;
  const counts = {all:meta.total,unread:meta.unread,cargo:meta.cargo};
  if (rows.length>counts[filter] || rows.filter(r=>!r.read_at).length>counts.unread ||
      (before===null && (rows.length!==Math.min(30,counts[filter]) || !!meta.next!==(counts[filter]>30)))) return null;
  return {rows,meta};
}

export function mount({host,account,customer,active,call,changed,renderRow}) {
  const tools = host.querySelector('#inboxTools');
  const list = host.querySelector('#notificationList');
  const pages = host.querySelector('#inboxPages');
  const status = host.querySelector('#inboxStatus');
  let snapshot, page, busy='', notice='', saved=0, retry=null, operation=null;
  let stack=[null], filter='all', disposed=false, refreshPending=false;
  const current = () => !disposed && active();
  const unread = () => page ? page.rows.filter(r=>!r.read_at) : [];
  const count = key => key==='all' ? page.meta.total : page.meta[key];
  const button = (action,label,attrs='') => '<button type="button" class="btn ghost sm" data-inbox-action="'+action+'" '+attrs+'>'+label+'</button>';

  function draw() {
    if (!current()) return;
    const pending = unread().length;
    const locked = busy || notice==='uncertain' || notice==='changed';
    host.setAttribute('aria-busy',String(!!busy));
    const group = filters.map(key=>'<button type="button" data-inbox-filter="'+key+'" aria-pressed="'+(key===filter)+'">'+
      '<span>'+t(key)+'</span>'+num(page ? count(key) : '—')+'</button>').join('');
    tools.innerHTML = '<div class="inbox-tabs" role="group" aria-label="'+t('filter')+'">'+group+'</div>'+
      '<div class="inbox-controls">'+button('refresh',t('refresh'))+
      (pending?button('mark',t('readPage')+' '+num(pending),'data-read-all'):'')+'</div>';
    status.classList.toggle('has-error',!!retry);
    status.innerHTML = busy ? t(busy) : notice ? '<span>'+t(notice)+(notice==='saved'?' '+num(saved):'')+'</span>'+
      (retry ? button('retry',t(notice==='loadFailed'?'retry':'refresh')) : '') : '';
    const empty = stack.length>1 ? 'end' : filter==='unread' ? 'caughtUp' : filter==='cargo' ? 'noCargo' : 'empty';
    list.innerHTML = !page ? '' : page.rows.length ? page.rows.map(renderRow).join('') :
      '<div class="inbox-empty">'+t(empty)+'</div>';
    pages.hidden = !page || (!page.meta.next && stack.length===1);
    pages.innerHTML = pages.hidden ? '' : button('newer',t('newer'),stack.length>1?'':'disabled')+
      '<span>'+t('page')+' '+num(stack.length)+'</span>'+button('older',t('older'),page.meta.next?'':'disabled');
    for (const button of host.querySelectorAll('[data-inbox-filter],[data-inbox-action],[data-read]')) {
      if (busy || (locked && !['retry','refresh'].includes(button.dataset.inboxAction)) ||
          (!page && button.hasAttribute('data-inbox-filter'))) button.disabled = true;
    }
  }

  function focusTop(scroll) {
    if (!current()) return;
    const target = host.querySelector('[data-inbox-action="retry"]') || tools.querySelector('[aria-pressed="true"]');
    target?.focus({preventScroll:true});
    if (scroll) tools.scrollIntoView({block:'start',behavior:'instant'});
  }

  // A read error keeps the previous confirmed rows. An uncertain write offers
  // a read-only check, never an automatic or implicit second submission.
  async function run(task,kind) {
    if (busy || !current()) return;
    busy=kind;
    notice='';
    retry=null;
    const controller=operation=new AbortController();
    draw();
    try {
      await task(controller);
    } finally {
      busy='';
      operation=null;
      if (current()) {
        draw();
        if (refreshPending) {
          refreshPending=false;
          sync();
        }
      }
    }
  }

  async function show(nextFilter, cursors, scroll=true, checking=false) {
    let moved=false;
    await run(async controller=>{
      const before = cursors[cursors.length-1];
      try {
        const result = await call('notification_page',{customer,filter:nextFilter,before},controller);
        if (!current()) return;
        const value = checked(result,customer,nextFilter,before);
        if (!value || (value.meta.next && cursors.includes(value.meta.next))) throw Error('page');
        page=value;
        filter=nextFilter;
        stack=cursors;
        moved=true;
        if (!refreshPending) changed(page,[]);
      } catch(error) {
        if (!current()) return;
        const reset = error.status===409 || error.status===403;
        notice = reset ? 'changed' : checking ? 'uncertain' : 'loadFailed';
        retry = () => reset ? show('all',[null],true,true) : show(nextFilter,cursors,scroll,checking);
      }
    },'loading');
    if (current() && !busy && (scroll || retry)) focusTop(scroll && moved);
  }

  async function mark(id) {
    if (!page || busy || !current() || notice==='uncertain' || notice==='changed') return;
    const ids = unread().filter(r=>!id || r.id===id).map(r=>r.id);
    if (!ids.length) return;
    const index = page.rows.findIndex(r=>r.id===id);
    await run(async controller=>{
      try {
        const response = await call('mark_notifications_read',{customer,ids},controller);
        if (!current()) return;
        if (response?.customer!==customer || !Array.isArray(response.ids) || response.ids.length!==ids.length ||
            !ids.every((value,i)=>response.ids[i]===value) || !Number.isFinite(Date.parse(response.at))) throw Error('ack');
        for (const row of page.rows) if (ids.includes(row.id)) row.read_at=response.at;
        page.meta.unread=Math.max(0,page.meta.unread-ids.length);
        if (filter==='unread') page.rows=unread();
        saved=ids.length;
        notice='saved';
        if (!refreshPending) changed(page,ids,response.at);
      } catch {
        if (!current()) return;
        notice='uncertain';
        retry=()=>show(filter,stack,false,true);
      }
    },'saving');
    if (!current() || busy) return;
    if (notice==='uncertain') return focusTop(true);
    if (filter==='unread' && page && !page.rows.length && page.meta.unread>0) {
      return show('unread',[null]);
    }
    const next = index>=0 && list.children[Math.min(index,list.children.length-1)];
    if (next) next.focus({preventScroll:true});
    else focusTop(false);
  }

  function click(event) {
    const el=event.target.closest('button');
    if (!current() || !el || !host.contains(el) || el.disabled || busy) return;
    const {inboxAction:action,inboxFilter:tab,read} = el.dataset;
    if (tab && filters.includes(tab)) {
      if (tab!==filter || stack.length>1) void show(tab,[null]);
    } else if (action==='refresh') void show(notice==='changed'?'all':filter,[null],true,notice==='uncertain'||notice==='changed');
    else if (action==='retry') void retry?.();
    else if (action==='newer' && stack.length>1) void show(filter,stack.slice(0,-1));
    else if (action==='older' && page?.meta.next) void show(filter,[...stack,page.meta.next]);
    else if (action==='mark' || read) void mark(read);
  }

  function sync() {
    if (!current()) return;
    const next=account();
    if (snapshot===next) return draw(); // Redraw language changes without resetting the page.
    if (busy) {refreshPending=true;return;}
    snapshot=next;
    if (filter!=='all' || stack.length!==1) {
      // Keep the current position if a realtime update refreshes the dashboard.
      void show(filter,stack,false,notice==='uncertain');
      return;
    }
    page=checked(next,customer,'all',null);
    notice=page?'':'loadFailed';
    retry=page?null:()=>show('all',[null],false);
    draw();
  }
  host.addEventListener('click',click);
  return {sync,close(){
    disposed=true;
    operation?.abort();
    host.removeEventListener('click',click);
    host.removeAttribute('aria-busy');
    snapshot=page=retry=null;
  }};
}
