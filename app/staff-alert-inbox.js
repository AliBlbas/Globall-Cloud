// This list is independent of Dubai receipt delivery and customer notifications.
// Only a deliberate click marks one visible row. Failed writes are reconciled by reading.
const labels = {
  openQuote:['کردنەوەی داواکاری','فتح الطلب','Open request'],
  heading:['ئاگادارییەکانی ستاف','تنبيهات الموظفين','Staff alerts'],
  unread:['نەخوێندراوە','غير مقروءة','Unread'], all:['هەموو','الكل','All'],
  personal:['بۆ من','مخصصة لي','For me'],
  more:['دواتر','التالي','Next'], prev:['پێشوو','السابق','Previous'],
  refresh:['نوێکردنەوە','تحديث','Refresh'],
  read:['وەک خوێندراو نیشان بدە','تحديد كمقروء','Mark as read'],
  readOne:['خوێندراوەتەوە','مقروء','Read'],
  priority:['گرنگ','مهمة','Priority'], personalTag:['تایبەت','شخصي','Personal'],
  priorityHint:['ئاگادارییە گرنگە نەخوێندراوەکان','التنبيهات المهمة غير المقروءة','Unread priority alerts'],
  priorityDone:['هیچ ئاگادارییەکی گرنگی نەخوێندراو نەماوە.','لا توجد تنبيهات مهمة غير مقروءة.','No unread priority alerts.'],
  update:['لیستەکە گۆڕاوە. بۆ بینینی نوێترین ئاگادارییەکان نوێی بکەرەوە.','تغيّرت القائمة. حدّثها لرؤية آخر التنبيهات.','Alerts changed. Refresh to see the latest list.'],
  offline:['ژمارەی تازە پشتڕاست نەکرایەوە.','تعذّر التحقق من العدد الحالي.','Could not verify the latest count.'],
  moved:['ئەم ئاگادارییە لەم لاپەڕەیەدا نییە. لە «هەموو» بیپشکنە.','هذا التنبيه غير موجود في هذه الصفحة. راجع «الكل».','This alert is no longer on this page. Check All.'],
  work:['کارە ماوەکان','المهام المتبقية','Open work'],
  late:['دواکەوتوو','متأخرة','Overdue'],
  mine:['سپێردراو بە من','مسندة إليّ','Assigned to me'],
  recipients:['پشکنینی خاوەنی کاڵا','مراجعة المستلم','Recipient checks'],
  shortage:['سکانی ماوە','مسح الاستلام المتبقي','Missing scans'],
  overage:['لیبڵی زیادە','ملصقات زائدة','Extra labels'],
  workHint:['کارەکان جیا لە ئاگادارییەکانن. خوێندنەوەیان کار داناخات.','المهام منفصلة عن التنبيهات. قراءة التنبيه لا تُغلق المهمة.','Work is separate. Reading an alert leaves the task open.'],
  workError:['ژمارەی کارەکان بەردەست نییە.','تعذّر جلب عدد المهام.','Work counts unavailable.'],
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


const keyOf = row => row?.source ? row.source+'/'+row.id : row?.id;
const count = n => Number.isSafeInteger(n)&&n>=0;
const timestamp = value => typeof value==='string'&&Number.isFinite(Date.parse(value));
export const signature = x => [x.total,x.unread,x.priority,x.personal,x.personal_unread,x.latest].join('/');

// Validate the envelope before changing the bell or enabling an acknowledgement.
// The dashboard, the inbox and foreground count checks all use this function.
export function checkedPage(result,owner,filter,before) {
  const invalid=()=>{throw Error('Invalid staff inbox')};
  if(!Array.isArray(result?.items))invalid();
  const {items,total,unread,priority,personal,personal_unread,latest,more}=result;
  const cursor=before?.id??null;
  if(result.version===undefined){
    // A pre-upgrade server has a separate personal tab and no combined counter.
    if(!['unread','all'].includes(filter)||result.staff_id||items.some(x=>x?.source))invalid();
    if(!Object.hasOwn(result,'more')){
      if(before)invalid();
      const all=items.map(x=>({...x,unread:Array.isArray(x.read_by)?!x.read_by.includes(owner.id):!x.read_at}));
      const pending=all.filter(x=>x.unread);
      return {total:all.length,unread:pending.length,items:filter==='unread'?pending:all,more:false};
    }
  }else{
    if(result.version!==2||result.staff_id!==owner.id||result.before_source!==(before?.source??null)||
       !count(priority)||!count(personal)||!count(personal_unread)||personal_unread>personal||
       personal>total||priority+personal_unread>unread||unread-personal_unread>total-personal||
       (owner.role==='finance'&&(personal||filter==='personal'))||
       (total===0?latest!==null:!timestamp(latest))||
       items.some(x=>!x||!['staff','personal'].includes(x.source)||typeof x.priority!=='boolean'||
         typeof x.title!=='string'||!timestamp(x.created_at)||
         (x.source==='personal'&&(owner.role==='finance'||x.priority))||
         (filter==='personal'&&x.source!=='personal')||(filter==='priority'&&(!x.priority||!x.unread))))invalid();
  }
  const available={unread,all:total,personal,priority,summary:0}[filter];
  if(result.filter!==filter||result.before!==cursor||typeof more!=='boolean'||
     !count(total)||!count(unread)||unread>total||!count(available)||
     items.length>8||items.length>available||(more&&(items.length!==8||available<=8))||
     (!before&&(items.length!==Math.min(8,available)||more!==(available>8)))||
     items.some(x=>!isId(x?.id)||keyOf(x)===keyOf(before)||typeof x.unread!=='boolean'||(filter==='unread'&&!x.unread))||
     new Set(items.map(keyOf)).size!==items.length)invalid();
  return result;
}

// Only aggregate numbers are displayed here. The existing work register
// independently verifies the staff member, role and branch on each drill-down.
function workSummary(host,owner,alive) {
  if(!['super_admin','admin','operations','accountant','finance','warehouse','warehouse_china','warehouse_uae','warehouse_erbil'].includes(owner.role)||
      !window.GCTools?.open)return null;
  let counts=null, busy=false, open=false;
  const draw=()=>{
    if(!alive())return;
    const stat=(key,n)=>'<span>'+t(key)+'</span>'+bdi(n);
    const metric=(filter,key,n)=>'<button type="button" class="btn" data-inbox-work="'+filter+'">'+stat(key,n)+'</button>';
    if(!counts){
      host.innerHTML=busy?'<small>'+t('work')+' · '+t('busy')+'</small>':
        '<div class="gc-alert-actions"><small>'+t('workError')+'</small><button class="btn" type="button" data-retry-work>'+t('refresh')+'</button></div>';
      return;
    }
    const c=counts;
    const checks=[['active','work',c.active],['mine','mine',c.mine],['late','late',c.late],
      ['recipients','recipients',c.recipients],['shortage','shortage',c.missing_scans],['overage','overage',c.surplus_labels]];
    host.innerHTML='<button type="button" class="gc-alert-work-head" aria-expanded="'+open+'" aria-controls="gcAlertWorkList">'+
      '<span>'+stat('work',c.active)+'</span>'+(c.late?'<span class="gc-alert-important">'+stat('late',c.late)+'</span>':'')+
      '<span class="gc-alert-chevron" aria-hidden="true"></span></button>'+
      '<div id="gcAlertWorkList" '+(open?'':'hidden')+'><div class="gc-alert-work-grid">'+
      checks.filter(([key,,n])=>key==='active'||n>0).map(x=>metric(...x)).join('')+'</div><small>'+t('workHint')+'</small></div>';
  };
  async function refresh(){
    if(!alive()||busy)return;
    busy=true;counts=null;draw();
    try{
      const mod=await import('/app/staff-work-queue.js?v=20261221-load-1');
      if(!alive())return;
      const response=await mod.load({owner},{filter:'active'});
      const c=response.counts;
      if(c&&timestamp(response.checked_at)&&response.total===c.active&&response.rows.length===Math.min(12,c.active)&&
        [c.active,c.mine,c.late,c.recipients,c.missing_scans,c.surplus_labels].every(count)&&
        Math.max(c.mine,c.late,c.recipients)<=c.active)counts=c;
    }catch{/* Keep a failed register independent of both message lists. */}
    finally{busy=false;draw()}
  }
  host.addEventListener('click',ev=>{
    const button=ev.target.closest('button');
    if(!button||busy||!alive())return;
    if(button.hasAttribute('data-retry-work'))return void refresh();
    if(button.matches('.gc-alert-work-head')){
      open=!open;
      button.setAttribute('aria-expanded',String(open));
      host.querySelector('#gcAlertWorkList').hidden=!open;
    }else if(button.dataset.inboxWork){
      window.GCTools.open('work-queue',{filter:button.dataset.inboxWork});
      document.querySelector('dialog[data-work="work-queue"][open]')?.addEventListener('close',refresh,{once:true});
    }
  });
  void refresh();
  return {draw,refresh};
}

export function mount(options) {
  // A console already open at release can fetch this module for the first time
  // after deployment. Keep that shell's v1 list and counter consistent.
  if(!options.owner && options.staff && options.ops) {
    const {staff,ops,account,opsPost,changed,active}=options;
    return mount({...options,owner:staff,
      async read(filter,cursor) {
        const data=await ops('alerts','inbox='+filter+(cursor?'&before='+encodeURIComponent(cursor.id):''));
        const page=checkedPage(data,staff,filter,cursor);
        if(active())changed(page.unread,page.items);
        return page;
      },
      legacyPersonal:()=>account('notification'),
      acknowledge:(id,source)=>source==='personal'?account('notification','update',{id}):opsPost('alert_read',{id})
    });
  }
  const {host,active,owner,read,acknowledge,legacyPersonal,esc,date,uiText,focusId,openQuote}=options;
  let filter='unread', stack=[null], list=[], next=null, totals=null, pending='', issue='', opened=focusId;
  let work, notice='', combined=false;
  const alive=()=>host.isConnected && active();
  const personal=owner.role!=='finance';
  const go=(key,disabled=false)=>'<button class="btn" type="button" data-staff-go="'+key+'" '+(disabled?'disabled':'')+'>'+t(key)+'</button>';
  host.innerHTML='<div data-alert-top></div><div data-alert-work></div><div data-alert-body></div>';
  const top=host.querySelector('[data-alert-top]'), body=host.querySelector('[data-alert-body]');
  function record(item){
    // Use the typed entity only. Never follow a URL from a notification.
    const own=item.source==='personal';
    const jump=own && typeof openQuote==='function' && item.entity_type==='quote_request' && isId(item.entity_id)
      ? '<button type="button" class="btn" data-open-quote="'+item.entity_id+'">'+t('openQuote')+'</button>' : '';
    const title=esc(uiText(item.title)||t('heading'));
    const mark=item.unread && isId(item.id) ? '<button class="btn" type="button" data-staff-read="'+item.id+
      '" data-source="'+(own?'personal':'staff')+'" aria-label="'+t('read')+' · '+title+'">'+t('read')+'</button>' : '';
    const important=item.priority||(!combined&&['high','urgent','critical'].includes(item.severity));
    return '<article class="gc-alert-record'+(item.unread?' pending':'')+(keyOf(item)===opened?' selected':'')+
      (important?' important':'')+'" tabindex="-1"><div>'+
      '<div class="gc-alert-meta">'+(important?'<span class="gc-alert-important">'+t('priority')+'</span>':'')+
      (own?'<span class="gc-alert-personal">'+t('personalTag')+'</span>':'')+
      (!item.unread?'<small>'+t('readOne')+'</small>':'')+
      '<small><bdi>'+esc(date(item.created_at))+'</bdi></small></div>'+
      '<h3 dir="auto">'+title+'</h3>'+(item.body?'<p dir="auto">'+esc(uiText(item.body))+'</p>':'')+'</div>'+
      (jump||mark?'<div class="gc-alert-actions">'+jump+mark+'</div>':'')+'</article>';
  }
  function drawNotice(){
    const status=body.querySelector('[role=status]');
    if(!status)return;
    const empty=filter==='unread'&&!totals?.unread?'done':filter==='priority'&&!totals?.priority?'priorityDone':'empty';
    const key=pending||issue||notice||(!list.length?empty:'');
    status.innerHTML=key?'<span>'+t(key)+'</span>'+(notice&&!pending&&!issue?go('refresh'):''):'';
    status.classList.toggle('gc-alert-warning',!!(issue||notice)&&!pending);
  }
  function draw(){
    if(!alive())return;
    const tabs=['unread',...(combined?['priority']:[]),...(personal?['personal']:[]),'all'].map(k=>{
      const n=k==='all'?totals?.total:totals?.[k];
      return '<button class="btn'+(filter===k?' primary':'')+'" type="button" aria-pressed="'+(k===filter)+'" data-staff-filter="'+k+'">'+
        '<span>'+t(k)+'</span>'+(count(n)?bdi(n):'')+'</button>';
    }).join('');
    const controls=(stack.length>1||next) ? '<div class="gc-alert-actions gc-alert-pages">'+go('prev',stack.length<2)+
      '<span>'+t('page')+' '+bdi(stack.length)+'</span>'+go('more',!next)+'</div>' : '';
    const hint=filter==='priority'?t('priorityHint'):filter!=='personal'?'':!combined?t('personalHint'):
      t('unread')+' '+bdi(totals.personal_unread);
    host.setAttribute('aria-busy',String(!!pending));
    top.innerHTML='<div class="gc-alert-actions"><h2>'+t('heading')+'</h2>'+go('refresh')+go('dubai')+'</div>';
    body.innerHTML='<div class="gc-alert-actions gc-alert-tabs" role="group" aria-label="'+t('heading')+'">'+tabs+'</div>'+
      (hint?'<small>'+hint+'</small>':'')+'<div role="status"></div>'+list.map(record).join('')+controls;
    drawNotice();
    for(const b of host.querySelectorAll('[data-alert-top] button,[data-alert-body] button')) {
      if(b.dataset.staffGo!=='dubai' && (pending || (issue && b.dataset.staffGo!=='refresh'))) b.disabled=true;
    }
  }
  function move(toRecord=false,index=-1) {
    if(!alive())return;
    const records=body.querySelectorAll('article');
    const target=issue?top.querySelector('[data-staff-go="refresh"]'):
      (toRecord&&body.querySelector('.selected')) || (index>=0&&records[Math.min(index,records.length-1)]) ||
      body.querySelector('[aria-pressed="true"]');
    target?.focus({preventScroll:true});
    target?.scrollIntoView({block:'nearest'});
  }
  async function get(which,cursors) {
    const before=cursors.at(-1);
    let rows,older=null;
    if(which==='personal'&&!combined){
      const result=await legacyPersonal();
      if(!alive())return;
      if(!Array.isArray(result?.items)||result.items.some(x=>!isId(x?.id)))throw Error('incomplete');
      rows=result.items.map(x=>({...x,source:'personal',unread:!x.read_at}));
    }else{
      const result=await read(which,before);
      if(!alive())return;
      if(combined&&result.version!==2)throw Error('incomplete');
      combined=result.version===2;
      rows=result.items;
      older=result.more?{id:rows.at(-1).id,source:rows.at(-1).source??null}:null;
      if(older&&cursors.some(c=>keyOf(c)===keyOf(older)))throw Error('page');
      totals=result;
      if(combined&&!work)work=workSummary(host.querySelector('[data-alert-work]'),owner,alive);
    }
    stack=cursors;filter=which;list=rows;next=older;
  }
  async function load(which,cursors,scroll=true) {
    if(pending||!alive())return;
    pending='busy';issue='';notice='';draw();
    try{
      await get(which,cursors);
      if(opened&&!list.some(row=>keyOf(row)===opened))notice='moved';
    }catch{issue='error'}
    pending='';draw();
    if(scroll||opened)move(!!opened);
    opened='';
  }
  async function mark(id,source) {
    if(pending||issue||!alive()||!isId(id))return;
    const index=list.findIndex(x=>x.id===id&&(x.source||'staff')===source&&x.unread);
    if(index<0)return;
    pending='saving';notice='';draw();
    try{
      const saved=await acknowledge(id,source,combined);
      if(!alive())return;
      if(!combined&&source==='personal'){
        if(saved?.notification?.id!==id || !saved.notification.read_at)throw Error('unconfirmed');
      }else if(saved?.ok!==true||saved.id!==id||
        (combined&&(saved.source!==source||saved.staff_id!==owner.id)))throw Error('unconfirmed');
      await get(filter,stack);
      if(alive()&&!list.length&&stack.length>1)await get(filter,[null]);
      if(list.some(x=>x.id===id&&(x.source||'staff')===source&&x.unread))throw Error('unconfirmed');
    }catch{issue='uncertain'}
    pending='';draw();move(false,index);
  }
  host.addEventListener('click',ev=>{
    const b=ev.target.closest('button');
    if(!b||b.disabled||!alive())return;
    const {staffGo:go,staffFilter:tab,staffRead:id,source}=b.dataset;
    if(b.dataset.openQuote&&!pending&&!issue&&isId(b.dataset.openQuote)&&
        list.some(x=>x.source==='personal'&&x.entity_type==='quote_request'&&x.entity_id===b.dataset.openQuote)){
      openQuote?.(b.dataset.openQuote);
    }else if(go==='dubai'){
      const receipt=document.getElementById('gcDubaiAlertsSlot');
      receipt?.focus({preventScroll:true});
      receipt?.scrollIntoView({block:'start'});
    }else if(id)void mark(id,source);
    else if(tab)void load(tab,[null]);
    else if(go==='refresh'){work?.refresh();void load(filter,[null])}
    else if(go==='more'&&next)void load(filter,[...stack,next]);
    else if(go==='prev'&&stack.length>1)void load(filter,stack.slice(0,-1));
  });
  void load('unread',[null],false);
  const localize=()=>{draw();work?.draw()};
  localize.summary=page=>{
    if(!alive()||!combined||pending||issue)return;
    notice=!page?'offline':signature(page)!==signature(totals)?'update':'';
    drawNotice();
  };
  return localize;
}
