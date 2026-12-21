// One list for unresolved work. Only verified staff can read their server
// scope. Nothing is persisted on the device or written just by opening it.
const {actor,word,bdi,instant,card,amount,grid,tools,btn,info,title,field,select,save,table}=window.GCTools;
const t=word({
  receiptList:['لیستی وەرگرتنی هەولێر','قائمة الاستلام في أربيل','Erbil receiving list'],
  shortage:['سکانی وەرگرتنی ماوە','مسح الاستلام المتبقي','Outstanding receipt scans'],
  overage:['بارکۆدی زیادە','باركودات زائدة','Surplus labels'],
  compareLine:['پشکنینی کاڵا','مراجعة البند','Check line'],
  compareShort:['ستیکەری دەرەوە و ژمارەی بار بپشکنە. تەنها کارتۆنی بەڕاستی گەیشتوو سکان بکە.','طابق الملصق الخارجي ورقم الشحنة. امسح فقط الكراتين التي وصلت بالفعل.','Match the outside label and load number. Scan only the cartons physically received.'],
  compareExtra:['ژمارەی بارکۆدەکان بە ژمارەی کارتۆنەکان بەراورد بکە. پێش ڕاستکردنەوە بەڵگەی وەرگرتن بپشکنە.','قارن عدد الباركودات بعدد الكراتين. تحقق من مستند الاستلام قبل التصحيح.','Compare labels with physical cartons. Verify the original receipt before correcting quantities.'],
  active:['کارە کراوەکان','المهام المفتوحة','All open items'], mine:['کارەکانم','مهامي','My work'],
  category:['جۆری کار','نوع المهمة','Work type'], history:['مێژووی گۆڕانکاری','سجل التغييرات','Review history'],
  unassigned:['بێ بەرپرس','بلا مسؤول','Unassigned'], unknownPlace:['لق دیاری نەکراوە','الفرع غير محدد','No branch recorded'],
  late:['دواکەوتوو','متأخرة','Overdue'], pending:['چاوەڕێی پەسەندکردن','بانتظار المراجعة','Awaiting review'],
  assigned:['سپێردراو','مُسندة','Assigned'], reviewed:['پشکنراو','تمت المراجعة','Reviewed'],
  changed:['زانیاری گۆڕاوە','تغيّرت البيانات','Details changed'], new:['نوێ','جديدة','New'],
  returned:['پێویستی بە چاککردنە','بحاجة إلى تصحيح','Correction requested'],
  recipients:['ناسنامەی وەرگر','هوية المستلم','Recipient checks'],finance:['دارایی','المالية','Finance'],
  delivery:['گەیاندن','التوصيل','Delivery'],warehouse:['کۆگا و جەرد','المخزن والجرد','Warehouse and stock'],
  recipient:['وەرگری بێ کۆدی GC','مستلم بلا رمز GC','Recipient without a GC code'],
  mismatch:['ناسنامەی وەرگر ناگونجێت','تعارض في بيانات المستلم','Conflicting recipient details'],
  cost:['زانیاریی تێچوو ناتەواوە','تكلفة غير مكتملة','Incomplete costing'],
  cash:['پسوڵەی بێ لق','إيصال بلا فرع','Receipt without a branch'],
  inventory:['جەردی ناتەواو','جرد غير مكتمل','Unfinished stocktake'],
  stock:['جیاوازیی جەرد','فرق في الجرد','Stock discrepancy'],
  proof:['بەڵگەی گەیاندن ناتەواوە','إثبات تسليم غير مكتمل','Incomplete handover evidence'],
  delay:['گەیاندنی دواکەوتوو','توصيل متأخر','Delayed delivery'],
  quantity:['کێش یان قەبارە','الوزن أو الحجم','Weight or volume'],price:['نرخ','السعر','Price'],
  carrier:['تێچووی گواستنەوە','تكلفة النقل','Transport cost'],receiver:['وەرگر','المستلم','Receiver'],
  photo:['وێنە','الصورة','Photo'], missing:['کەم','ناقص','Missing'], extra:['زیادە','زائد','Extra'],
  labels:['ستیکەر','ملصق','Stickers'],parcels:['بارکۆدی گواستنەوە','رمز النقل','Carrier codes'],
  owner:['بەرپرس','المسؤول','Responsible staff'], deadline:['دوا کات بە کاتی هەولێر','الموعد بتوقيت أربيل','Due in Erbil time'],
  assign:['سپاردن','إسناد المهمة','Assign'],claim:['کارەکە وەردەگرم','استلام المهمة','Take this task'],
  propose:['پێشکەشکردنی بەڵگە','تقديم الدليل','Submit evidence'],
  approve:['پەسەندکردنی بەڵگە','اعتماد الدليل','Approve evidence'], return:['گەڕاندنەوە بۆ چاککردن','إعادة للتصحيح','Return for correction'],
  reopen:['کردنەوەی دووبارە','إعادة فتح','Reopen review'],
  open:['وردەکاری','التفاصيل','Details'], reference:['ژمارەی بەڵگە','مرجع المستند','Document reference'],
  action:['کردار','الإجراء','Action'], auditBy:['ئەنجامدەر','المنفذ','Performed by'],
  summary:['بەرپرسیارێتی و دوا کات','المسؤول والموعد','Responsibility and due date'],
  scope:['تەنها ئەم بارە','هذه الشحنة فقط','This load only'],
  release:['هەموو بارەکان','جميع الشحنات','All loads'],start:['چوون بۆ کارەکە','فتح المهمة الأصلية','Open source'],
  confirm:['بەڵگە و زانیارییەکانم بەراورد کردووە','قارنت المستند بالبيانات','I compared the evidence with these records'],
  noPrivate:['تەنها ژمارەی بەڵگە و هۆکار بنووسە. ناو، ژمارەی مۆبایل، نهێنی یان بەستەر مەنووسە.',
    'اكتب مرجع المستند والسبب فقط. تجنب الأسماء وأرقام الهواتف والأسرار والروابط.',
    'Use a document reference and reason. Omit names, phone numbers, secrets and links.'],
  format:['5 تا 48 پیت و ژمارەی ئینگلیزی، وەک DOC-182','من 5 إلى 48 حرفاً ورقماً لاتينياً، مثل DOC-182','Use 5–48 Latin letters and digits, e.g. DOC-182'],
  note:['هۆکار و ئەنجامی پشکنین','السبب ونتيجة التحقق','Reason and findings'],
  checkName:['وەرگر و هەموو ستیکەرەکان لەگەڵ پسوڵەی ڕەسەن بەراورد بکە. ژمارەی تایبەتی ئەم مامەڵەیە تۆمار بکە. کەسێکی دووەم پەسەندی دەکات. کۆدی GC دروست ناکرێت.',
    'طابق المستلم وجميع الملصقات بالإيصال الأصلي. أدخل مرجعاً فريداً لهذه المعاملة ليعتمده شخص ثانٍ. لن يُنشأ رمز GC.',
    'Match the recipient and all labels to the original receipt. Use a unique reference for this consignment. A second person must approve it. This will not create a GC code.'],
  checkStock:['جەرد دووبارە بکە و ژمارەی بەڵگەی لێکۆڵینەوە بنووسە. ژمارەی جەردی پێشوو ناگۆڕێت.',
    'أعد العدّ وسجّل مرجع التحقيق. تبقى أعداد الجرد الأصلية كما هي.','Recount and record the investigation reference. Original counts stay unchanged.'],
  checkProof:['بەڵگەی ڕەسەنی گەیاندن بپشکنە. پەسەندکردن وێنە یان واژۆ بۆ تۆماری کۆن زیاد ناکات.',
    'تحقق من مستند التسليم الأصلي. لن يضيف الاعتماد صورة أو توقيعاً إلى السجل السابق.',
    'Check the original handover record. Review does not add a photo or signature to the old delivery.'],
  original:['ئەم کارە تەنها بە چاککردنی تۆمارە سەرەکییەکە لە لیستەکە دەردەچێت.',
    'تختفي المهمة عند تصحيح السجل الأصلي فقط.','This task leaves the list when its source record is corrected.'],
  readOnly:['بەڕێوەبەرێکی تری خاوەن 2FA پێویستە بەڵگەکە بپشکنێت.','يلزم أن يراجع المستند مسؤول آخر مفعّل للتحقق بخطوتين.','Another admin using 2FA must review this evidence.'],
  used:['ئەم بەڵگەیە بۆ ڕیزێکی تر بەکارهاتووە.','استُخدم المرجع لسطر آخر.','This document reference is already used on a different line.'],
  window:['دوا کات دەبێت لە 31 ڕۆژی داهاتوودا بێت.','اختر موعداً خلال الـ31 يوماً القادمة.','Choose a future time within 31 days.'],
  historic:['بەڵگەی پێش گۆڕانکاری','قبل تغيير السجل','Before the record changed'],
  units:['ستیکەر و ژمارەی گەیاندن','الملصقات وأرقام التتبع','Stickers and waybills'],
  subject:['ناسنامەی تۆمار','معرف السجل','Record ID'], finder:['یەک لیبڵ بگرە بەرامبەر کامێرا. تەنها لەم لیستەدا دەگەڕێت.','ضع ملصقاً واحداً أمام الكاميرا للبحث في هذه القائمة فقط.','Show a single label to find it on this list.'],
  compared:['بەراورد کرا','تمت المطابقة','Compared'],
  found:['لەو ڕیزەدا هەیە','موجود في هذا البند','On this line'],
  absent:['لەو ڕیزەدا نییە','غير موجود في هذا البند','Not on this line'],
  match:['بەراوردکردن بە سکان','مطابقة بالمسح','Check by scanning'],
  local:['ئەم سکانە تەنها بۆ پشکنینە. هیچ تۆمارێک ناگۆڕێت.','هذا المسح للمقارنة فقط ولا يغيّر أي سجل.','This scan only compares codes. It makes no changes.'],
  cameraFail:['کامێرا نەکرایەوە. ژمارەکان بە دەست بەراورد بکە.','تعذّر فتح الكاميرا. طابق الأرقام يدوياً.','Camera unavailable. Compare the numbers manually.'],
  ambiguous:['ژمارەکە دووبارەیە. بە دەست بیپشکنە.','الرقم مكرر. تحقق منه يدوياً.','Repeated number. Check it manually.']
});
const manage=a=>['super_admin','admin'].includes(a?.role);
const allow=a=>manage(a)||['accountant','finance','warehouse','warehouse_uae','warehouse_china','warehouse_erbil','operations'].includes(a?.role);
const bySource=['recipient','mismatch','stock','inventory','delay','proof','cash','cost','shortage','overage'];
const reviewable=k=>['recipient','stock','proof'].includes(k);
const place=b=>t(b==='unassigned'?'unknownPlace':b);
const keyPattern=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const valid=r=>keyPattern.test(r?.subject)&&bySource.includes(r.kind)&&Number.isInteger(r.revision)&&
  typeof r.version==='string'&&r.version.length>0&&r.facts&&typeof r.facts==='object';
async function request(owner,payload){
  const client=window.gcSupabase;
  const current=()=>client===window.gcSupabase&&owner===actor()&&!!document.getElementById('logoutBtn');
  if(!current()||!allow(owner))throw Error('forbidden');
  const session=await client.auth.getSession();
  if(!current()||session.error||session.data?.session?.user?.id!==owner.id)throw Error('forbidden');
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),16000);
  let response;
  try {
    response=await client.rpc('gc_work_queue',{p_request:payload}).abortSignal(controller.signal);
  } finally { clearTimeout(timer); }
  const {data,error}=response;
  if(!current())throw Error('forbidden');
  if(error||!data){
    const key={gc_conflict:'conflict',gc_unavailable:'conflict',gc_source_only:'original',gc_reference_used:'used',gc_forbidden:'forbidden',gc_invalid:'invalid'}[error?.message];
    throw Error(typeof key==='string'?key:'error');
  }
  return data;
}
const label=r=>bdi(r.label||r.subject.slice(0,8).toUpperCase());
const summary=r=>{
  const f=r.facts;
  const flags=keys=>keys.filter(x=>f[x]).map(t).join(' · ');
  switch(r.kind){
    case 'recipient':case 'mismatch':return t('labels')+' '+amount(f.stickers)+' · '+t('parcels')+' '+amount(f.carriers);
    case 'cash':return bdi(f.day,'ltr')+' · '+amount(f.amount,f.currency);
    case 'cost':return flags(['quantity','price','carrier']);
    case 'inventory':return instant(f.started);
    case 'stock':return t('missing')+' '+amount(f.missing)+' · '+t('extra')+' '+amount(f.extra);
    case 'shortage':case 'overage':return bdi(f.actual+' / '+f.expected,'ltr')+' · '+bdi(f.gc||'—','ltr');
    case 'proof':return bdi(f.day,'ltr')+' · '+flags(['photo','receiver']);
    case 'delay':return instant(f.since);
  }
};
const status=r=>'<span class="gb-badge '+(r.late?'gb-warn':r.state==='reviewed'?'gb-good':'')+'">'+t(r.state)+(r.late?' · '+t('late'):'')+'</span>';
const pages=(r,more)=>tools(r.page?btn(t('prev'),'data-page="-1"'):'',more?btn(t('next'),'data-page="1"'):'');
const back=()=>btn(t('back'),'data-work-back');
const events=rows=>table([t('action'),t('auditBy'),t('summary'),t('reference'),t('note')],rows.map(e=>[
  t(e.action)+(e.applicable===false?'<small>'+t('historic')+'</small>':'')+(e.kind?'<small>'+t(e.kind)+' · '+place(e.scope)+' · '+bdi(e.subject.slice(0,8))+'</small>':''),
  bdi(e.author)+'<small>'+instant(e.recorded_at)+'</small>',bdi(e.owner_name)+'<small>'+instant(e.deadline)+'</small>',
  bdi(e.document_ref),bdi(e.note)]));
function list(c,r){
  const f=c.params.filter||'active',scope=c.params.branch||'all';
  const filters=['active','mine','late','pending','unassigned','recipients','finance','warehouse','delivery','reviewed'];
  const stats=k=>card(t(k),amount(r.counts[k]),'',r.counts[k]&&['late','unassigned'].includes(k)?'gb-warn':'');
  return (c.params.load_id?tools(btn(t('release'),'data-all-loads'))+info(t('scope')):'')+
    grid(...['active','mine','late','unassigned'].map(stats))+
    '<div class="gb-form">'+select(t('category'),'filter',filters.map(x=>[x,t(x)]),f,'data-queue-filter')+
    select(t('branch'),'branch',['all','dubai','hawler','china','usa','unassigned'].map(x=>[x,place(x)]),scope,'data-queue-branch')+'</div>'+
    tools(manage(c.owner)?btn(t('history'),'data-history'):'',t('total')+' '+amount(r.total)+' · '+instant(r.checked_at))+
    table([t('category'),t('branch'),t('owner'),t('status'),t('open')],r.rows.map((x,i)=>[
      '<strong>'+t(x.kind)+'</strong><small>'+summary(x)+'</small>',place(x.scope)+'<small>'+label(x)+'</small>',
      (x.owner_name?bdi(x.owner_name):t('unassigned'))+'<small>'+instant(x.deadline)+'</small>',status(x),
      btn(t('open'),'data-work-row="'+i+'"',true)]))+
    pages(r,(r.page+1)*12<r.total);
}

// The camera compares the whole line. Keep the phone's document small
// and replace just this portion when changing pages so form drafts survive.
const unitPageSize=20;
function unitTable(r){
  const all=r.details.units;
  const start=r.unitStart||0, end=Math.min(all.length,start+unitPageSize);
  const nav=all.length<=unitPageSize?'':tools(
    start?btn(t('prev'),'data-unit-step="-1"'):'',
    bdi((start+1)+'–'+end+' / '+all.length,'ltr'),
    end<all.length?btn(t('next'),'data-unit-step="1"'):'');
  return nav+table([t('category'),t('code'),'GC'],all.slice(start,end).map((x,i)=>[
    t(x.kind==='sticker'?'labels':'parcels'),bdi(x.tracking_number,'ltr')+
      '<small data-unit="'+(start+i)+'">'+(r.compared.has(start+i)?'✓ '+t('compared'):'')+'</small>',bdi(x.gc_code,'ltr')]));
}
function units(r){
  if(!r.details)return '';
  r.compared||=new Set();
  return title(t('units'))+tools(bdi(r.details.name),bdi(r.details.code,'ltr'))+
    (r.details.units.length?info(t('local'))+tools(btn(t('match'),'data-compare',true))+
      '<div role="status" data-comparison></div>':'')+
    '<div data-unit-list>'+unitTable(r)+'</div>';
}
const form=(op,body,caption=t(op))=>'<form class="gb-form" data-work-action="'+op+'">'+body+save(caption)+'</form>';
const reason=(required=true)=>field(t('note'),'note','text','',(required?'required ':'')+'minlength="5" maxlength="300" dir="auto" autocomplete="off"');
const confirm=()=>'<label class="gb-wide"><input type="checkbox" name="confirmed" required> '+t('confirm')+'</label>';
const atErbil=ms=>new Date(ms+10800000).toISOString().slice(0,16);
function actions(r){
  const x=r.row;
  const review=reviewable(x.kind);
  const guidance=review?t({recipient:'checkName',proof:'checkProof',stock:'checkStock'}[x.kind]):t('original');
  let body='';
  if(x.state==='pending'){
    body=r.can_review?form('approve',reason()+confirm())+
      '<details><summary>'+t('return')+'</summary>'+form('return',reason()+confirm())+'</details>':info(t('readOnly'),'gb-warn');
  }else if(x.state==='reviewed'){
    if(r.can_reopen)body='<details><summary>'+t('reopen')+'</summary>'+form('reopen',reason()+confirm())+'</details>';
  }else{
    if(review && r.mine && ['assigned','returned'].includes(x.state)){
      const document=field(t('reference'),'document_ref','text','',
        'required minlength="5" maxlength="48" dir="ltr" autocapitalize="characters" autocomplete="off"');
      body+=info(t('format'))+form('propose',document+reason()+confirm());
    }
    if((r.manage||!x.responsible)&&r.choices.length){
      const options=[['',t('choose')],...r.choices.map(y=>[y.id,y.name||y.id.slice(0,8)])];
      const selector=r.manage?select(t('owner'),'responsible',options,x.responsible||'','required'):'';
      const now=Date.parse(r.now);
      const due=field(t('deadline'),'deadline','datetime-local',x.deadline?atErbil(Date.parse(x.deadline)):'',
        'required dir="ltr" min="'+atErbil(now)+'" max="'+atErbil(now+31*86400000)+'"');
      const assign=form('assign',selector+due+reason(false),t(r.manage?'assign':'claim'));
      body+=x.responsible?'<details><summary>'+t('assign')+'</summary>'+assign+'</details>':assign;
    }
  }
  return info(guidance)+(body?info(t('noPrivate'))+body:'');
}
function detail(r){
  const x=r.row;
  return title(t(x.kind)+' · '+label(x))+
    grid(card(t('branch'),place(x.scope),status(x)),card(t('owner'),x.owner_name?bdi(x.owner_name):t('unassigned'),instant(x.deadline)))+
    info(summary(x)+(x.facts.item?' · '+bdi(x.facts.item):''))+
    (['shortage','overage'].includes(x.kind)?info(t(x.kind==='shortage'?'compareShort':'compareExtra'),'gb-warn'):'')+
    (window.gcCargoKit && ['shortage','overage','recipient','mismatch'].includes(x.kind)?tools(btn(t('compareLine'),'data-view-line',true),
      x.kind==='shortage' && x.load_id && window.gcCargoOps?.receiptList?btn(t('receiptList'),'data-receive-line'):''):'')+
    units(r)+(r.events.length?title(t('history'))+events(r.events):'')+actions(r)+
    info(t('subject')+' · '+bdi(x.subject,'ltr'));
}
function sourceOf(r){
  if(r.kind==='cash'||r.kind==='cost')return ['finance-review',{tab:r.kind==='cash'?'reconcile':'gaps'}];
  if(r.kind==='inventory'||r.kind==='stock')return ['inventory',{depot:r.scope,tab:'sessions'}];
  if(r.kind==='delay')return ['dispatch',{}];
  return null;
}
const sourceLink=x=>sourceOf(x)?btn(t('start'),'data-source'):'';
export function error(code){
  return ['invalid','forbidden','conflict','used','original','window'].includes(code)?t(code):t('error');
}
export async function load(c,p){
  const action=p.action||'list';
  if(!['list','history','detail'].includes(action))throw Error('invalid');
  const data=action==='detail'?{kind:p.kind,subject:p.subject}:action==='history'?{page:p.page||0}:
    {filter:p.filter||'active',branch:p.branch||'all',load_id:p.load_id||null,page:p.page||0};
  const r=await request(c.owner,{action,...data});
  const safe=action==='detail'?valid(r.row)&&Array.isArray(r.choices)&&Array.isArray(r.events)&&
    r.row.kind===p.kind&&r.row.subject===p.subject&&Number.isFinite(Date.parse(r.now))&&(!r.details||Array.isArray(r.details.units)):
    action==='history'?Array.isArray(r.events)&&r.page===data.page:
    Array.isArray(r.rows)&&r.rows.every(valid)&&r.page===data.page&&r.counts&&Number.isInteger(r.total);
  if(!safe)throw Error('invalid');
  return {...r,action};
}
export function draw(c,r){
  if(r.action==='detail')return detail(r);
  if(r.action==='history')return title(t('history'))+events(r.events.slice(0,12))+pages(r,r.events.length>12);
  return list(c,r);
}

async function compare(c,r,button){
  if(!c.current()||c.camera||c.busy)return;
  // This session can only compare numbers from the currently open row.
  // The acceptance path for goods and its offline journal are never called.
  const lr=window.gcLabelReader, message=c.box.querySelector('[data-comparison]');
  if(!lr?.live||!lr?.cleanTracking){message.textContent=t('cameraFail');return}
  const known=new Map();
  // Mark exact numbers only. Duplicate values in a bad source record
  // cannot be used to check off several stickers in one scan.
  for(const [i,unit] of r.details.units.entries()){
    const code=lr.cleanTracking(unit.tracking_number);
    if(code)known.set(code,known.has(code)?null:i);
  }
  if(!known.size){message.textContent=t('cameraFail');return}
  const ticket=c.ticket;
  let active=true,controller,last='',lastMatch;
  const progress=()=>controller.setCount(r.compared.size+' / '+r.details.units.length);
  const current=()=>active&&c.current()&&ticket===c.ticket;
  const clear=()=>{
    active=false;
    c.camera=null;
    button.disabled=false;
    c.cleanup=null;
  };
  c.camera={};
  c.cleanup=()=>{const existing=controller;clear();existing?.stop()};
  button.disabled=true;
  message.textContent='';
  try{
    controller=await lr.live({
      host:c.dialog, title:t('match'), hint:t('finder'),
      onCode(code){
        if(!current()||!controller)return 'retry';
        const value=lr.cleanTracking(code);
        const index=known.get(value),matches=Number.isInteger(index);
        // Returning to the same sticker after a different one should
        // immediately replace the warning, without increasing the count.
        if(last&&last!==code)controller.forget(last);
        last=code;
        if(matches){
          lastMatch=index;
          r.compared.add(index);
          const cell=c.box.querySelector('[data-unit="'+index+'"]');
          if(cell)cell.textContent='✓ '+t('compared');
          progress();
        }
        const text=t(matches?'found':index===null?'ambiguous':'absent')+' · '+bdi(value,'ltr');
        controller.setStatus(text,matches?'ok':'bad');
        message.innerHTML=info(text,matches?'gb-good':'gb-warn');
        return matches || 'skip';
      },
      onClose(){
        if(!current())return;
        clear();
        if(lastMatch!==undefined){
          r.unitStart=Math.floor(lastMatch/unitPageSize)*unitPageSize;
          c.box.querySelector('[data-unit-list]').innerHTML=unitTable(r);
        }
        button.focus({preventScroll:true});
      },
    });
    if(!current()){controller.stop();return}
    c.camera=controller;
    const counter=controller.el?.querySelector('.gc-lr-live-count');
    if(counter)counter.dir='ltr';
    progress();
    controller.el?.querySelector('.gc-lr-done')?.focus({preventScroll:true});
  }catch{
    if(current()){clear();controller?.stop();message.textContent=t('cameraFail')}
  }
}
function payload(c,x,op,data,key){
  const p={action:op,kind:x.kind,subject:x.subject,revision:x.revision,version:x.version,
    request_id:key,note:data.note?.trim()||null};
  if(op==='assign'){
    const ms=Date.parse(data.deadline+'+03:00');
    if(!Number.isFinite(ms))throw Error('window');
    p.deadline=new Date(ms).toISOString();
    p.responsible=data.responsible||c.owner.id;
  }else{
    p.confirmed=data.confirmed==='on';
    if(op==='propose')p.document_ref=data.document_ref?.trim().toUpperCase();
  }
  return p;
}
export function bind(c,r){
  const q=s=>c.box.querySelector(s),each=(s,fn)=>c.box.querySelectorAll(s).forEach(fn);
  const click=(s,handler)=>{const el=q(s);if(el)el.onclick=()=>{if(c.current()&&!c.busy&&!c.camera)handler(el)}};
  if(r.action!=='list'){
    const bar=q('[data-work-refresh]').parentElement;
    bar.insertAdjacentHTML('afterbegin',back());
    if(r.row)bar.insertAdjacentHTML('beforeend',sourceLink(r.row));
    click('[data-work-back]',()=>c.go(c.params.back||{}));
  }
  click('[data-history]',()=>c.go({action:'history',back:c.params}));
  click('[data-all-loads]',()=>c.go({}));
  each('[data-page]',el=>el.onclick=()=>c.go({...c.params,page:r.page+Number(el.dataset.page)}));
  each('[data-queue-filter],[data-queue-branch]',el=>el.onchange=()=>c.go({...c.params,[el.name]:el.value,page:0}));
  each('[data-work-row]',el=>el.onclick=()=>{
    const {kind,subject}=r.rows[Number(el.dataset.workRow)];
    c.go({action:'detail',kind,subject,back:c.params});
  });
  if(r.action!=='detail')return;
  const list=q('[data-unit-list]');
  if(list)list.onclick=e=>{
    const step=e.target.closest('[data-unit-step]');
    if(!step||!c.current()||c.camera||c.busy)return;
    const start=(r.unitStart||0)+unitPageSize*Number(step.dataset.unitStep);
    if(!Number.isInteger(start)||start<0||start>=r.details.units.length)return;
    r.unitStart=start;
    list.innerHTML=unitTable(r);
    list.querySelector('[data-unit-step]')?.focus({preventScroll:true});
  };
  click('[data-compare]',button=>compare(c,r,button));
  click('[data-receive-line]',()=>{
    if(!c.current()||c.busy||c.camera)return;
    c.dialog.close();
    window.gcCargoOps.receiptList({id:r.row.load_id,load_code:r.row.label},r.row.subject)
      .catch(()=>window.gcCargoKit.toast(t('error'),'bad'));
  });
  click('[data-view-line]',()=>{
    if(!c.current()||c.busy||c.camera)return;
    c.dialog.close();
    window.gcCargoKit.openItem(r.row.subject).catch(()=>window.gcCargoKit.toast(t('error'),'bad'));
  });
  click('[data-source]',()=>window.GCTools.open(...sourceOf(r.row)));
  each('[data-work-action]',f=>c.form(f,async(data,key)=>{
    if(c.camera)throw Error('invalid');
    const p=payload(c,r.row,f.dataset.workAction,data,key);
    const reply=await request(c.owner,p);
    if(!reply?.saved||reply.revision!==r.row.revision+1)throw Error('conflict');
    return reply;
  }));
}
