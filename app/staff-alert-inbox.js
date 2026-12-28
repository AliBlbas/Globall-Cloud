// This list is independent of Dubai receipt delivery and customer notifications.
// Only a deliberate click marks one visible row. Failed writes are reconciled by reading.
const labels = {
  openQuote:['کردنەوەی داواکاری','فتح الطلب','Open request'],
  heading:['ئاگادارییەکانی ستاف','تنبيهات الموظفين','Staff alerts'],
  unread:['نەخوێندراوە','غير مقروءة','Unread'], all:['هەموو','الكل','All'],
  personal:['بۆ من','مخصصة لي','For me'],
  more:['کۆنتر','الأقدم','Older'], prev:['نوێتر','الأحدث','Newer'],
  refresh:['نوێکردنەوە','تحديث','Refresh'],
  read:['وەک خوێندراو نیشان بدە','تحديد كمقروء','Mark as read'],
  readOne:['خوێندراوەتەوە','مقروء','Read'],
  empty:['هیچ ئاگادارییەک لێرە نییە.','لا توجد تنبيهات هنا.','No alerts here.'],
  done:['هەموو ئاگادارییەکانی ستافت خوێندووەتەوە.','قرأت كل تنبيهات الموظفين.','You’ve read all staff alerts.'],
  busy:['بارکردن…','جارٍ التحميل…','Loading…'],
  saving:['پاشەکەوتکردن…','جارٍ الحفظ…','Saving…'],
  error:['ئاگادارییەکان بار نەبوون. دوبارە هەوڵ بدەوە.','تعذّر تحميل التنبيهات. أعد المحاولة.','Could not load alerts. Try again.'],
  uncertain:['دۆخی خوێندنەوە پشتڕاست نەکرایەوە. لیستەکە نوێ بکەرەوە.','لم يتأكد الحفظ. حدّث القائمة.','The change was not confirmed. Refresh the list.'],
  dubai:['وەرگرتنەکانی دوبەی','استلام دبي','Dubai receipts'],
  personalHint:['نوێترین 50 ئاگاداریی تایبەت بە تۆ','آخر 50 إشعارًا مخصصًا لك','Your latest 50 personal notifications'],
  page:['لاپەڕە','صفحة','Page'],
};
const t = k => labels[k][{ckb:0,ar:1,en:2}[window.GCLocale?.lang]??0];
const isId = value => typeof value==='string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
const bdi = n => '<bdi dir="ltr">'+n+'</bdi>';

export function mount({host, active, staff, ops, opsPost, account, changed, esc, date, uiText, focusId, openQuote}) {
  let filter='unread', stack=[null], list=[], next=null, totals=null, pending='', issue='', opened=focusId;
  const alive=()=>host.isConnected && active();
  const personal=staff.role!=='finance';
  const countText=key=>totals && key!=='personal' ? ' '+bdi(totals[key]) : '';
  const go=(key,disabled=false)=>'<button class="btn" type="button" data-staff-go="'+key+'" '+(disabled?'disabled':'')+'>'+t(key)+'</button>';
  function draw(){
    if(!alive())return;
    const tabs=['unread','all',...(personal?['personal']:[])].map(k=>
      '<button class="btn'+(filter===k?' primary':'')+'" type="button" aria-pressed="'+(k===filter)+'" data-staff-filter="'+k+'">'+t(k)+countText(k)+'</button>').join('');
    const rows=list.map(item=>{
      // Use the typed entity only. Never follow a URL from a notification.
      const jump=filter==='personal' && typeof openQuote==='function' && item.entity_type==='quote_request' && isId(item.entity_id)
        ? '<button type="button" class="btn" data-open-quote="'+item.entity_id+'">'+t('openQuote')+'</button>' : '';
      const read=item.unread && isId(item.id) ? '<button class="btn" type="button" data-staff-read="'+item.id+'">'+t('read')+'</button>' : !item.unread ? '<small>'+t('readOne')+'</small>' : '';
      return '<article class="gc-alert-record'+(item.unread?' pending':'')+(item.id===opened?' selected':'')+'" tabindex="-1">'+
        '<div><h3 dir="auto">'+esc(uiText(item.title)||t('heading'))+'</h3>'+
        (item.body?'<p dir="auto">'+esc(uiText(item.body))+'</p>':'')+
        '<small><bdi>'+esc(date(item.created_at))+'</bdi></small></div>'+(jump?'<div class="gc-alert-actions">'+jump+read+'</div>':read)+'</article>';
    }).join('');
    const controls=(stack.length>1||next) ? '<div class="gc-alert-actions">'+go('prev',stack.length<2)+
      '<span>'+t('page')+' '+bdi(stack.length)+'</span>'+go('more',!next)+'</div>' : '';
    host.setAttribute('aria-busy',String(!!pending));
    host.innerHTML='<div class="gc-alert-actions"><h2>'+t('heading')+'</h2>'+go('refresh')+go('dubai')+'</div>'+
      '<div class="gc-alert-actions" role="group" aria-label="'+t('heading')+'">'+tabs+'</div>'+
      (filter==='personal'?'<small>'+t('personalHint')+'</small>':'')+
      '<div role="status">'+(pending?t(pending):issue?t(issue):!rows?t(filter==='unread'&&!totals?.unread?'done':'empty'):'')+'</div>'+
      rows+controls;
    for(const b of host.querySelectorAll('button')) {
      if(b.dataset.staffGo!=='dubai' && (pending || (issue && b.dataset.staffRead))) b.disabled=true;
    }
  }
  function move(toRecord=false) {
    if(!alive())return;
    const target=toRecord&&host.querySelector('.selected') || host.querySelector(issue?'[data-staff-go="refresh"]':'[aria-pressed="true"]');
    target?.focus({preventScroll:true});
    target?.scrollIntoView({block:'nearest'});
  }
  async function get(which, cursors) {
    const before=cursors.at(-1);
    const result=which==='personal'?await account('notification'):
      await ops('alerts','inbox='+which+(before?'&before='+encodeURIComponent(before):''));
    if(!alive())return;
    if(!Array.isArray(result?.items))throw Error('incomplete');
    let rows=result.items;
    let older=null;
    if(which==='personal'){
      rows=rows.map(x=>({...x,unread:!x.read_at}));
    }else if(Object.hasOwn(result,'more')){
      if(result.filter!==which || result.before!==before || typeof result.more!=='boolean' ||
         !Number.isSafeInteger(result.unread)||!Number.isSafeInteger(result.total)||
         result.unread<0||result.unread>result.total||rows.length>8||
         rows.some(x=>!isId(x.id)||x.id===before||typeof x.unread!=='boolean'||(which==='unread'&&!x.unread))||
         new Set(rows.map(x=>x.id)).size!==rows.length || (result.more&&rows.length!==8)||
         (!before && rows.length!==Math.min(8,which==='unread'?result.unread:result.total)))throw Error('incomplete');
      older=result.more?rows.at(-1).id:null;
      if(older&&cursors.includes(older))throw Error('page');
      totals={all:result.total,unread:result.unread};
      changed(result.unread,rows);
    }else{
      // Compatibility during a rolling deployment. The old endpoint has no cursor.
      const all=rows.map(x=>({...x,unread:Array.isArray(x.read_by)?!x.read_by.includes(staff.id):!x.read_at}));
      const unread=all.filter(x=>x.unread);
      totals={all:all.length,unread:unread.length};
      changed(unread.length,unread);
      rows=which==='unread'?unread:all;
    }
    stack=cursors; filter=which; list=rows; next=older;
  }
  async function load(which,cursors,scroll=true) {
    if(pending||!alive())return;
    pending='busy';issue='';draw();
    try{await get(which,cursors)}catch{issue='error'}
    pending='';draw();
    if(scroll||opened)move(!!opened);
    opened='';
  }
  async function mark(id) {
    if(pending||issue||!alive()||!isId(id)||!list.some(x=>x.id===id&&x.unread))return;
    pending='saving';draw();
    try{
      if(filter==='personal'){
        const saved=await account('notification','update',{id});
        if(saved?.notification?.id!==id || !saved.notification.read_at)throw Error('unconfirmed');
      }else{
        const saved=await opsPost('alert_read',{id});
        if(saved?.ok!==true||saved.id!==id)throw Error('unconfirmed');
      }
      if(!alive())return;
      await get(filter,stack);
      if(alive()&&!list.length&&stack.length>1)await get(filter,[null]);
    }catch{issue='uncertain'}
    pending='';draw();move();
  }
  host.addEventListener('click',ev=>{
    const b=ev.target.closest('button');
    if(!b||b.disabled||!alive())return;
    const {staffGo:go,staffFilter:tab,staffRead:id}=b.dataset;
    if(b.dataset.openQuote && !pending && filter==='personal' && isId(b.dataset.openQuote) &&
        list.some(x=>x.entity_type==='quote_request'&&x.entity_id===b.dataset.openQuote)){
      openQuote?.(b.dataset.openQuote);
    }else if(go==='dubai'){
      const receipt=document.getElementById('gcDubaiAlertsSlot');
      receipt?.focus({preventScroll:true});
      receipt?.scrollIntoView({block:'start'});
    }else if(id)void mark(id);
    else if(tab)void load(tab,[null]);
    else if(go==='refresh')void load(filter,[null]);
    else if(go==='more'&&next)void load(filter,[...stack,next]);
    else if(go==='prev'&&stack.length>1)void load(filter,stack.slice(0,-1));
  });
  void load('unread',[null],false);
  return draw;
}
