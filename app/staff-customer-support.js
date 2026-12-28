// Conversation drafts are memory-only and scoped to one signed-in staff
// identity. The thread and customer are captured together for every send.
const sessions = new WeakMap();
const copy = {
  desk:['پشتگیری کڕیاران','دعم العملاء','Customer support'],
  inbox:['گفتوگۆکان','المحادثات','Conversations'],
  all:['هەموو','الكل','All'],
  open:['کراوە','مفتوحة','Open'],
  waiting:['چاوەڕێی وەڵام','بانتظار الرد','Awaiting reply'],
  free:['بێ بەرپرس','دون مسؤول','Unassigned'],
  mine:['هی من','مسندة إليّ','Mine'],
  assigned:['بەرپرسی هەیە','لها مسؤول','Assigned'],
  longest:['درێژترین چاوەڕوانی','أطول انتظار','Longest wait'],
  latest:['تەنها گفتوگۆ نوێکان پیشان دراون.','تظهر المحادثات الأخيرة فقط.','Only recent conversations are shown.'],
  partial:['هەموو پەیامەکان نەگەیشتوون. پێش وەڵامدانەوە نوێی بکەرەوە.','لم تصل كل الرسائل. حدّث القائمة قبل الرد.','Some messages are missing. Refresh before replying.'],
  staff:['ستاف','الموظف','Staff'],
  customer:['کڕیار','العميل','Customer'],
  saved:['ڕەشنووس','مسودة','Draft'],
  closed:['داخراوە','مغلقة','Closed'],
  reply:['وەڵام بنووسە…','اكتب ردًا…','Write a reply…'],
  send:['ناردن','إرسال','Send'],
  sending:['دەنێردرێت…','جارٍ الإرسال…','Sending…'],
  refresh:['نوێکردنەوە','تحديث','Refresh'],
  check:['ناردن پشتڕاست نەکرایەوە. نوێی بکەرەوە و پەیامی کۆتا بپشکنە.','لم يتأكد الإرسال. حدّث القائمة وتحقّق من آخر رسالة.','Delivery not confirmed. Refresh and check the last message.'],
  empty:['لێرە هیچ گفتوگۆیەک نییە.','لا توجد محادثات هنا.','No conversations here.'],
  select:['گفتوگۆیەک هەڵبژێرە.','اختر محادثة.','Select a conversation.'],
  none:['هیچ پەیامێک نییە.','لا توجد رسائل.','No messages yet.'],
  showAll:['هەموو گفتوگۆکان','كل المحادثات','All conversations'],
  back:['گەڕانەوە بۆ داواکارییەکان','العودة إلى الطلبات','Back to requests'],
  unmatched:['گفتوگۆیەکی پەیوەست بەم هەژمارە لە لیستەکەدا نەدۆزرایەوە.','لم نعثر في القائمة على محادثة مرتبطة بهذا الحساب.','No conversation linked to this account was found in the list.'],
  linked:['گفتوگۆکانی خاوەنی داواکاری','محادثات صاحب الطلب','Request owner’s conversations'],
  today:['کەمتر لە خولەکێک','أقل من دقيقة','Under a minute'],
  day:['ڕۆژ','يوم','d'], hour:['کاتژمێر','ساعة','h'], min:['خولەک','دقيقة','min'],
};
const t = key => copy[key][({ar:1,en:2})[window.GCLocale?.lang] || 0];
const stamp = x => Date.parse(x || '') || 0;
const age = since => {
  const m = Math.floor(Math.max(0,Date.now()-since) / 60000);
  return m<1?t('today'):m<60?m+' '+t('min'):m<1440?Math.floor(m/60)+' '+t('hour')+' '+m%60+' '+t('min')
    :Math.floor(m/1440)+' '+t('day')+' '+Math.floor(m/60)%24+' '+t('hour');
};
export function mount({host,owner,staff,data,linkedUser,active,send,reload,back,showAll,esc,date,initial,choose}) {
  if (!Array.isArray(data?.threads) || !Array.isArray(data?.messages)) throw Error('Incomplete conversation list');
  const session = sessions.get(owner) || {drafts:new Map(),pending:new Set(),check:new Map()};
  sessions.set(owner,session);
  const {drafts,pending,check} = session;
  const threadMap = new Map();
  const capped = data.messages.length >= 1000;
  for (const row of data.threads) {
    if (!row?.id || threadMap.has(String(row.id))) throw Error('Incomplete conversation');
    if (linkedUser && String(row.customer_user_id)!==String(linkedUser)) continue;
    const id=String(row.id);
    threadMap.set(id,{id,row,messages:[],key:JSON.stringify([id,row.customer_user_id || ''])});
  }
  for (const m of data.messages) threadMap.get(String(m.thread_id))?.messages.push(m);
  const threads = Array.from(threadMap.values());
  function update(item) {
    const {row,messages} = item;
    messages.sort((a,b)=>stamp(a.created_at)-stamp(b.created_at));
    item.active = row.status !== 'closed';
    item.mine = !!row.assigned_staff_id && String(row.assigned_staff_id)===String(staff.id);
    item.free = item.active && !row.assigned_staff_id;
    const last = messages.at(-1);
    item.partial = capped && (!last || stamp(row.last_message_at)>stamp(last.created_at)+10000);
    item.since=0;
    if (!item.active || item.partial || last?.sender_type!=='customer') return;
    // Consecutive follow-ups do not reset a customer's waiting time.
    for (let i=messages.length-1;i>=0 && messages[i].sender_type==='customer';i--)
      item.since = stamp(messages[i].created_at) || item.since;
  }
  threads.forEach(update);
  let selected = threadMap.has(String(initial)) ? String(initial) : threads[0]?.id;
  if (linkedUser) selected = (threads.find(x=>x.active) || threads[0])?.id;
  let filter='all';
  const visible = x => filter==='open'?x.active:filter==='free'?x.free:filter==='waiting'?x.since:
    filter==='mine'?x.active&&x.mine:true;
  const root = document.createElement('section');
  root.className='gc-support';
  root.setAttribute('translate','no');
  host.replaceChildren(root);
  const alive=()=>root.isConnected && active();
  const label = x => x.active ? (x.free ? t('free') : x.mine ? t('mine') : t('assigned')) : t('closed');
  const title = x => (x.row.gc_code ? '<bdi dir="ltr">'+esc(x.row.gc_code)+'</bdi> · ' : '') +
    '<bdi dir="auto">'+esc(x.row.subject || t('desk'))+'</bdi>';
  const render = (jump=false) => {
    if(!alive())return;
    const oldInput=root.querySelector('#customerMessage');
    const caret=oldInput && !jump && document.activeElement===oldInput ? [oldInput.selectionStart,oldInput.selectionEnd] : null;
    const waiting=threads.filter(x=>x.since).sort((a,b)=>a.since-b.since);
    const n={all:threads.length,open:threads.filter(x=>x.active).length,free:threads.filter(x=>x.free).length,
      waiting:waiting.length,mine:threads.filter(x=>x.mine&&x.active).length};
    const rows = filter==='waiting'?waiting:threads.filter(visible);
    const current=rows.find(x=>x.id===selected);
    const key=current?.key;
    const reply=!!current?.active && !current.partial;
    const busy=pending.has(key);
    const blocked=busy || check.has(key);
    const button=(attr,key)=>'<button type="button" class="btn" '+attr+'>'+t(key)+'</button>';
    const room=x=>'<button type="button" class="gc-support-room" data-thread="'+esc(x.id)+'" aria-pressed="'+(x===current)+'">'+
      '<strong>'+title(x)+'</strong><span>'+esc(label(x))+(drafts.has(x.key)?' · '+t('saved'):'')+'</span>'+
      (x.since?'<small>'+t('waiting')+' · '+age(x.since)+'</small>':'')+'</button>';
    root.innerHTML='<div class="gc-support-top"><h2>'+t(linkedUser?'linked':'inbox')+'</h2>'+
      (linkedUser?button('data-back','back')+button('data-show-all','showAll'):'')+button('data-refresh','refresh')+'</div>'+
      (data.threads.length>=100 || capped ? '<p role="status">'+t('latest')+'</p>' : '')+
      (threads.length?'<div class="gc-support-filters" role="group" aria-label="'+t('inbox')+'">'+
      Object.entries(n).map(([k,v])=>'<button type="button" class="btn" data-scope="'+k+'" aria-pressed="'+(filter===k)+'">'+t(k)+' <bdi>'+v+'</bdi></button>').join('')+'</div>'+
      (waiting.length?'<button type="button" class="gc-support-wait" data-oldest>'+t('longest')+' · '+age(waiting[0].since)+' · '+title(waiting[0])+'</button>':''):'')+
      (!threads.length?'<p class="empty" role="status">'+t(linkedUser?'unmatched':'empty')+'</p>':
      '<div class="gc-support-body"><div class="gc-support-list" id="customerRooms">'+(rows.map(room).join('')||'<p class="empty">'+t('empty')+'</p>')+'</div>'+
      '<section class="gc-support-detail">'+(current?'<h3 tabindex="-1" id="customerChatTitle">'+title(current)+'</h3><span id="customerChatDesc">'+label(current)+'</span>'+
        '<div id="customerMessages" role="log" aria-labelledby="customerChatTitle" tabindex="0">'+
        (current.messages.map(m=>'<article class="gc-support-note'+(m.sender_type==='staff'?' is-staff':'')+'"><strong>'+t(m.sender_type==='staff'?'staff':'customer')+'</strong>'+
          '<p translate="no" dir="auto">'+esc(m.body)+'</p><time>'+esc(date(m.created_at))+'</time></article>').join('') || '<p>'+t('none')+'</p>')+'</div>'+
        (current.partial?'<p role="status">'+t('partial')+'</p>':'')+
        (reply?'<form id="customerChatForm" aria-busy="'+busy+'"><input class="field" dir="auto" id="customerMessage" maxlength="4000" aria-label="'+t('reply')+'" placeholder="'+t('reply')+'" '+(busy?'readonly':'')+'>'+
          '<button class="btn primary" type="submit" '+(blocked?'disabled':'')+'>'+t(busy?'sending':'send')+'</button></form>'+
          (check.has(key)?'<p role="alert">'+t('check')+'</p>':''):''):'<p class="empty">'+t('select')+'</p>')+'</section></div>');
    const q=s=>root.querySelector(s);
    const input=q('#customerMessage');
    if(current)choose(current.id);
    if(input){
      input.value=drafts.get(key)||'';
      if(caret && !blocked){ input.focus({preventScroll:true});input.setSelectionRange(...caret); }
      input.oninput=()=>input.value?drafts.set(key,input.value):drafts.delete(key);
      q('#customerChatForm').onsubmit=async event=>{
        event.preventDefault();
        const body=input.value.trim();
        if(!alive() || !input.isConnected || !body || current.id!==selected || pending.has(key)||check.has(key))return;
        drafts.set(key,input.value);
        pending.add(key);
        render();
        try{
          const sent=await send({thread_id:current.row.id,body});
          if(!sent?.message?.id || String(sent.thread_id)!==current.id || String(sent.message.thread_id)!==current.id)throw Error('Unconfirmed');
          drafts.delete(key);
          if(!current.messages.some(m=>m.id===sent.message.id))current.messages.push(sent.message);
          current.row.assigned_staff_id=staff.id;
          current.row.last_message_at=sent.message.created_at;
          update(current);
          if(selected===current.id&&!visible(current))filter='all';
        }catch{check.set(key,{body,seen:new Set(current.messages.map(m=>m.id))})}
        finally{pending.delete(key);if(alive())render();}
      };
    }
    const log=q('#customerMessages');
    if(log) log.scrollTop=log.scrollHeight;
    const activeRoom=q('[data-thread][aria-pressed="true"]');
    if(activeRoom) {
      const list=q('#customerRooms');
      list.scrollTop=Math.max(0,activeRoom.offsetTop-list.offsetTop-8);
    }
    if(jump) {
      const title=q('#customerChatTitle'); title?.focus({preventScroll:true}); title?.scrollIntoView({block:'nearest'});
    }
  };
  root.addEventListener('click',e=>{
    if(!alive())return;
    const btn=e.target.closest('button');
    if(!btn || btn.disabled)return;
    if(btn.hasAttribute('data-back'))return back();
    if(btn.hasAttribute('data-show-all'))return showAll();
    if(btn.hasAttribute('data-refresh'))return reload();
    if(btn.hasAttribute('data-scope')){
      filter=btn.dataset.scope;
      // Selecting a filter is not consent to send a draft to another person.
      if (!threads.some(x=>x.id===selected&&visible(x))) selected=null;
      render();
      root.querySelector('[data-scope][aria-pressed="true"]')?.focus({preventScroll:true});
    }else if(btn.hasAttribute('data-thread') || btn.hasAttribute('data-oldest')){
      if(btn.hasAttribute('data-oldest')){
        filter='waiting';
        selected=threads.filter(x=>x.since).sort((a,b)=>a.since-b.since)[0]?.id;
      }else selected=btn.dataset.thread;
      render(true);
    }
  });
  // An unsuccessful write is unlockable only after a fresh server read.
  for(const {key,partial,messages} of threads) {
    const lost=check.get(key);
    if (partial || !lost) continue;
    const confirmed=messages.some(m=>m.id && !lost.seen.has(m.id) && m.sender_type==='staff' &&
      String(m.sender_user_id)===String(staff.id) && m.body===lost.body);
    if (confirmed && drafts.get(key)?.trim()===lost.body) drafts.delete(key);
    check.delete(key);
  }
  render();
  return render;
}
