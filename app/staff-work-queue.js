// One list for unresolved work. Only verified staff can read their server
// scope. Nothing is persisted on the device or written just by opening it.
const {actor,word,bdi,instant,card,amount,grid,tools,btn,info,title,field,select,save,table,esc}=window.GCTools;
const t=word({
  lines:['پشکنین بە پێی ڕیزی بار','مراجعة بنود الشحنات','Review by cargo line'],
  backToOpen:['گەڕانەوە بۆ کارە کراوەکان','العودة إلى المهام المفتوحة','Back to open items'],
  wd:['ڕۆژ','ي','d'], wh:['کاتژمێر','س','h'], wm:['خولەک','د','min'],
  underMinute:['کەمتر لە خولەکێک','أقل من دقيقة','under 1 min'],
  sourceAge:['تەمەنی تۆمار','عمر السجل','Record age'],lastStep:['لە دوا کردارەوە','منذ آخر إجراء','Since last action'],
  due:['دوا کات','الموعد','Due'],timeLeft:['ماوە','المتبقي','Time left'],lateBy:['دواکەوتووە بە','متأخرة بمقدار','Overdue by'],
  noOpen:['هیچ کارێک لەم هەڵبژاردنەدا نییە.','لا توجد مهام ضمن هذا الاختيار.','No tasks in this selection.'],
  uniqueLines:['ڕیزی جیاواز','بنود فريدة','Distinct lines'],lineChecks:['پشکنینی ڕیزەکان','فحوص البنود','Line checks'],
  moreTasks:['کارەکانی تر','مهام أخرى','Other tasks'],
  lineRef:['ناسنامەی ڕیز','معرّف البند','Line ID'],
  lineCount:['ڕیز','البنود','Lines'], loadCount:['بار','الشحنات','Loads'], checkCount:['کار','المهام','Tasks'],
  lineHint:['هەر ڕیزێک یەک جار پیشان دەدرێت. ژمارەکانی کارەکان مەکە بە یەکەوە، چونکە هەمان لیبڵ دەکرێت زیاتر لە پشکنینێکی پێویست بێت.',
    'يظهر كل بند مرة واحدة. لا تجمع الأعداد، فقد يحتاج الملصق نفسه إلى أكثر من فحص.',
    'Each line appears once. Keep the counts separate. One label can need several checks.'],
  cartonHint:['یەک کارتۆن دەکرێت چەند لیبڵێکی هەبێت. پێش گۆڕینی ژمارەی کارتۆنەکان ناوەڕۆک و پسوولەکە بپشکنە.',
    'قد يضم الصندوق عدة ملصقات. طابق المحتويات مع الوصل قبل تعديل عدد الصناديق.',
    'One carton can hold several labelled parcels. Check its contents against the receipt before changing the carton count.'],
  recordedBoxes:['کارتۆنی تۆمارکراو','الصناديق المسجلة','Declared cartons'],
  recordedLabels:['لیبڵی تۆمارکراو','الملصقات المسجلة','Recorded labels'],
  requiredScans:['سکانی پێویست','المسح المطلوب','Required scans'],
  doneScans:['سکانکراو','تم مسحها','Scanned'],
  noLines:['هیچ ڕیزێکی بار بۆ پشکنین نەماوە.','لا توجد بنود شحن بحاجة إلى مراجعة.','No cargo lines need checking.'],
  findLabel:['ژمارەی گەیاندن یان ستیکەر','رقم التتبع أو الملصق','Waybill or sticker number'],
  scanLabel:['سکانی لیبڵ','مسح الملصق','Scan label'],
  lookupHint:['تەنها یەک بارکۆد پیشان بدە. گەڕان هیچ کاڵایەک تۆمار ناکات.','وجّه الكاميرا إلى باركود واحد. البحث لا يسجّل استلام البضاعة.','Show one barcode. Searching does not receive goods.'],
  labelRequired:['ژمارەی تەواوی بارکۆدەکە بنووسە. کۆدی کڕیار بە تەنها بەس نییە.','أدخل رقم الباركود كاملاً. رمز العميل وحده لا يكفي.','Enter the full barcode number. A customer code alone is not enough.'],
  clearLookup:['لابردنی ژمارە','إزالة الرقم','Clear number'],
  notListed:['لە ئەنجامە هەڵبژێردراوەکاندا هیچ کارێک بۆ ئەم بارکۆدە نییە. ژمارە، لق و جۆری کار بپشکنە.',
    'لا توجد مهمة مطابقة لهذا الباركود ضمن الخيارات الحالية. تحقق من الرقم والفرع ونوع المهمة.',
    'No matching task in this selection. Check the number, branch and work type.'],
  matchedLabel:['لیبڵی دۆزراوە','الملصق المطابق','Matching label'],
  showLabel:['پیشاندانی لیبڵ','عرض الملصق','Show label'],
  openCount:['کاری کراوە','مهام مفتوحة','Open tasks'], shortMine:['هی من','لي','Mine'],
  needIdentity:['پارسێلی پێویست بە پشکنینی وەرگر','طرود لمراجعة المستلم','Labels needing recipient checks'],
  needScan:['سکانی ماوە','مسح متبقٍّ','Scans left'],
  extraLabel:['لیبڵی زیادە','ملصقات زائدة','Surplus labels'],
  byHand:['بەراوردکردن','مطابقة','Compare'],
  progress:['بەراوردکراو','تمت المطابقة','Compared'],
  remaining:['تەنها ماوەکان','المتبقي فقط','Still to check'],
  checkAgain:['پەیوەندیی لیبڵ و ئەم ڕیزە پشتڕاست نەکرایەوە. بگەڕێوە و لیبڵەکە دووبارە بپشکنە.',
    'تعذر تأكيد ارتباط الملصق بهذا البند. ارجع وتحقق من الملصق مجدداً.',
    'Could not confirm this label still belongs to this line. Go back and check it again.'],
  showAll:['هەموو ژمارەکان','كل الأرقام','All numbers'],
  checkedAll:['هەموو ژمارەکان بەراورد کران. پێش پێشکەشکردنی بەڵگە، وەرگر بپشکنە.',
    'تمت مطابقة كل الأرقام. تحقق من المستلم قبل تقديم الدليل.',
    'All numbers compared. Verify the recipient before submitting evidence.'],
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
    case 'shortage':case 'overage':return bdi(f.actual+' / '+f.expected,'ltr')+' · '+bdi(f.gc||'—','ltr')+
      '<small class="gw-gap">'+amount(Math.abs(f.expected-f.actual))+' '+t(r.kind==='shortage'?'needScan':'extraLabel')+'</small>';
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
const labelKinds=['recipient','mismatch','shortage','overage'];
const labelFilter=user=>!['finance','accountant'].includes(user.role);
const labelNumber=value=>{
  const normalized=window.gcLabelReader?.cleanTracking?.(value)||'';
  return /^GC-?[0-9]+$/.test(normalized)?'':normalized;
};
const searchForm=(compare=false,value='')=>'<form class="gw-find" method="dialog" role="search" '+(compare?'data-match-form':'data-find-form')+'>'+
  '<input type="search" name="tracking" inputmode="text" enterkeyhint="search" maxlength="120" dir="auto" spellcheck="false" '+
  'autocapitalize="characters" autocomplete="off" aria-label="'+t('findLabel')+'" placeholder="'+t('findLabel')+'" value="'+esc(value)+'">'+
  '<button type="submit" class="gb-button'+(compare?'':' gb-main')+'">'+t(compare?'byHand':'search')+'</button></form>';
const scanIcon='<svg width="21" height="21" viewBox="0 0 24 24" fill="none" aria-hidden="true" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+
  '<path d="M3 8V4h4m10 0h4v4M3 16v4h4m10 0h4v-4M7 8v8m3-8v8m4-8v8m3-8v8"/></svg>';
function shortcuts(r,filter){
  const metric=(key,caption,n)=>'<button type="button" data-work-filter="'+key+'" aria-pressed="'+(filter===key)+'">'+
    '<strong>'+amount(n)+'</strong><span>'+t(caption)+'</span></button>';
  const counts=r.counts;
  const actions=[['recipients','needIdentity',counts.recipient_labels],['shortage','needScan',counts.missing_scans],
    ['overage','extraLabel',counts.surplus_labels]].filter(([, ,n])=>n>0);
  return '<div class="gw-stats">'+[['active','openCount'],['mine','shortMine'],['late','late'],['unassigned','unassigned']]
    .map(([k,caption])=>metric(k,caption,counts[k])).join('')+'</div>'+
    (actions.length?'<div class="gw-checks">'+actions.map(row=>metric(...row)).join('')+'</div>':'');
}
// A server page contains whole lines, not fragments of a task page. Retain
// the original row index so a click opens exactly that branch's task.
function groupLines(data,r){
  const counts=r.counts;
  if(r.by_line!==true||r.total!==counts.line_count||!Number.isSafeInteger(r.total)||r.total<0||
     ![counts.line_checks,counts.line_loads].every(v=>Number.isSafeInteger(v)&&v>=0)||
     (r.total>0&&!counts.line_loads)||counts.line_loads>r.total||counts.line_checks<r.total||counts.line_checks>3*r.total)throw Error('invalid');
  const groups=new Map();
  for(const [i,row] of r.rows.entries()){
    const {kind,subject,load_id,scope,state,facts}=row;
    const gap=kind==='shortage'||kind==='overage';
    const values=gap?[facts.expected,facts.actual]:[facts.carriers,facts.stickers];
    if(!labelKinds.includes(kind)||!keyPattern.test(load_id)||
      !['new','changed','assigned','returned','pending'].includes(state)||
      !['dubai','hawler','china','usa','unassigned'].includes(scope)||
      !values.every(v=>Number.isSafeInteger(v)&&v>=0)||
      (gap&&facts.actual===facts.expected)||(kind==='shortage'&&facts.actual>facts.expected)||
      (kind==='overage'&&facts.actual<facts.expected)||
      (data.branch!=='all'&&data.branch!==scope)||(data.load_id&&load_id!==data.load_id))throw Error('invalid');
    const key=load_id+'/'+subject, group=groups.get(key)||[];
    if(group.some(entry=>entry.row.kind===kind||!gap&&['recipient','mismatch'].includes(entry.row.kind)))throw Error('invalid');
    group.push({i,row});
    groups.set(key,group);
  }
  if(groups.size!==Math.min(12,Math.max(0,r.total-12*r.page))||r.rows.length>counts.line_checks||
    (!r.page&&r.total<=12&&r.rows.length!==counts.line_checks))throw Error('invalid');
  const lines=[...groups.values()];
  if(lines.some(group=>group.some(({row})=>row.line_tasks!==group.length)))throw Error('invalid');
  return lines;
}
const pair=(key,value)=>t(key)+' '+amount(value);
function lineSwitch(r){
  const n=r.counts;
  if(!r.groups&&!n.line_count)return '';
  const {line_count:lines,line_checks:checks,line_loads:loads,active}=n;
  if(![lines,checks,loads].every(v=>Number.isSafeInteger(v)&&v>=0)||
    checks<lines||checks>3*lines||loads>lines||(lines>0&&!loads))return '';
  const totals=[pair('uniqueLines',lines),pair('loadCount',loads),pair('lineChecks',checks)];
  if(Number.isSafeInteger(active)&&active>checks&&!r.tracking)totals.push(pair('moreTasks',active-checks));
  return '<button type="button" class="gw-line-switch" data-by-line><span><strong>'+t(r.groups?'backToOpen':'lines')+'</strong>'+
    '<small data-line-counts>'+totals.join(' · ')+'</small></span><span class="gw-chevron" aria-hidden="true"></span></button>';
}
function lineAction({i,row:x},at){
  const f=x.facts;
  const receipt=x.kind==='shortage', surplus=x.kind==='overage';
  const n=receipt?f.expected-f.actual:surplus?f.actual-f.expected:f.stickers+f.carriers;
  const breakdown=receipt?[pair('requiredScans',f.expected),pair('doneScans',f.actual)]:
    surplus?[pair('recordedBoxes',f.expected),pair('recordedLabels',f.actual)]:
    [pair('parcels',f.carriers),pair('labels',f.stickers)];
  const owner=x.owner_name?' · '+bdi(x.owner_name):'';
  return '<button class="gw-line-action" type="button" data-work-row="'+i+'"><span class="gw-line-qty">'+amount(n)+'</span>'+
    '<span><strong>'+t(x.kind)+'</strong><small>'+breakdown.join(' · ')+'</small>'+
    '<small>'+place(x.scope)+' · '+status(x)+owner+'</small>'+workClock(x,at)+'</span>'+
    '<span class="gw-chevron" aria-hidden="true"></span></button>';
}
function groupedList(r){
  if(!r.groups.length)return info(t('noLines'));
  return info(t('lineHint'))+'<div class="gw-line-list">'+r.groups.map((items,index)=>{
    const x=items[0].row;
    const gap=items.find(e=>e.row.kind==='overage');
    const gc=items.find(e=>e.row.facts.gc)?.row.facts.gc;
    const code=gc&&!items.some(e=>e.row.kind==='mismatch')?bdi(gc,'ltr'):'';
    return '<article class="gw-line" data-cargo-line><h3><span>'+amount(r.page*12+index+1)+'</span>'+
      '<strong>'+label(x)+'</strong>'+(x.label?'<span>'+t('lineRef')+' '+bdi(x.subject.slice(0,8).toUpperCase(),'ltr')+'</span>':'')+code+'</h3>'+
      '<div class="gw-line-actions">'+items.map(entry=>lineAction(entry,r.checked_at)).join('')+'</div>'+
      (gap?'<p>'+t('cartonHint')+'</p>':'')+'</article>';
  }).join('')+'</div>';
}
// All relative times use the server's snapshot. A line can precede a
// discrepancy by days, so never call its creation time "overdue".
function elapsed(ms){
  if(ms<60000)return t('underMinute');
  const [span,key]=ms>=86400000?[86400000,'wd']:ms>=3600000?[3600000,'wh']:[60000,'wm'];
  const rest=ms%span, sub=span===86400000?3600000:60000;
  return amount(Math.floor(ms/span))+' '+t(key)+(rest>=sub?' '+amount(Math.floor(rest/sub))+' '+t(span===86400000?'wh':'wm'):'');
}
function workClock(x,at){
  const f=x.facts, now=Date.parse(at);
  const source=Date.parse(x.kind==='delay'?f.since:['inventory','stock'].includes(x.kind)?f.started:f.source_at);
  const last=Date.parse(f.last_action_at),due=Date.parse(x.deadline);
  const times=[];
  if(!Number.isFinite(now))return '';
  const text=(key,n)=>'<span data-work-time="'+key+'">'+t(key)+' '+n+'</span>';
  if(Number.isFinite(due)&&x.state!=='reviewed'){
    const diff=due-now;
    if(diff>0&&!x.late)times.push(text('timeLeft',elapsed(diff)));
    else if(diff<0&&x.late)times.push(text('lateBy',elapsed(-diff)));
    else times.push(text('due',instant(x.deadline)));
  }
  if(Number.isFinite(source)&&source<=now)times.push(text('sourceAge',elapsed(now-source)));
  if(Number.isFinite(last)&&last<=now)times.push(text('lastStep',elapsed(now-last)));
  return times.length?'<small class="gw-clock">'+times.join('')+'</small>':'';
}
function workList(r){
  if(!r.rows.length)return info(t('noOpen'));
  return '<div class="gw-rows">'+r.rows.map((x,i)=>{
    const person=x.owner_name?t('owner')+' · '+bdi(x.owner_name):t('unassigned');
    return '<button type="button" class="gw-task" data-work-row="'+i+'"'+(x.late?' data-work-late':'')+'>'+
      '<span class="gw-main"><strong>'+t(x.kind)+'</strong><small>'+place(x.scope)+' · '+label(x)+'</small>'+
      '<small>'+summary(x)+'</small></span>'+
      '<span class="gw-next">'+status(x)+'<span>'+person+'</span>'+
      workClock(x,r.checked_at)+'</span>'+
      '<span class="gw-link">'+t('open')+'<span class="gw-chevron" aria-hidden="true"></span></span></button>';
  }).join('')+'</div>';
}
function list(c,r){
  const f=c.params.filter||'active',scope=c.params.branch||'all';
  const tracking=c.params.tracking;
  const filters=['active','mine','late','pending','unassigned','recipients','shortage','overage','finance','warehouse','delivery','reviewed'];
  if(labelFilter(c.owner)&&Number.isSafeInteger(r.counts?.line_count))filters.splice(1,0,'lines');
  const finder=labelFilter(c.owner)?searchForm(false,tracking)+'<div data-find-message role="status"></div>':'';
  const scopeBar=c.params.load_id?tools(t('scope'),btn(t('release'),'data-all-loads')):'';
  const controls='<div class="gb-form gw-controls">'+select(t('category'),'filter',filters.map(x=>[x,t(x)]),f,'data-queue-filter')+
    select(t('branch'),'branch',['all','dubai','hawler','china','usa','unassigned'].map(x=>[x,place(x)]),scope,'data-queue-branch')+'</div>';
  const reset=tracking?tools(btn(t('clearLookup'),'data-clear-lookup'),bdi(tracking,'ltr')):'';
  if(r.failed)return finder+scopeBar+reset+info(t('error'),'gb-warn');
  const results=tracking&&!r.total?info(t('notListed'),'gb-warn'):r.groups?groupedList(r):
    workList(r);
  return finder+scopeBar+reset+'<div data-queue-results>'+
    (tracking||r.groups?'':shortcuts(r,f))+(labelFilter(c.owner)?lineSwitch(r):'')+controls+
    '<div class="gw-total" role="status">'+t(r.groups?'lineCount':'total')+' '+amount(r.total)+' · '+instant(r.checked_at)+'</div>'+
    results+pages(r,(r.page+1)*12<r.total)+'</div>';
}

// The camera compares the whole line. Keep the phone's document small
// and replace just this portion when changing pages so form drafts survive.
const unitPageSize=20;
const visibleUnits=r=>r.details.units.map((_,i)=>i).filter(i=>!r.pendingOnly||!r.compared.has(i));
function unitTable(r){
  const all=visibleUnits(r);
  if(!all.length)return info(t('checkedAll'),'gb-good');
  r.unitStart=Math.min(r.unitStart||0,Math.floor((all.length-1)/unitPageSize)*unitPageSize);
  const start=r.unitStart||0, end=Math.min(all.length,start+unitPageSize);
  const nav=all.length<=unitPageSize?'':tools(
    start?btn(t('prev'),'data-unit-step="-1"'):'',
    bdi((start+1)+'–'+end+' / '+all.length,'ltr'),
    end<all.length?btn(t('next'),'data-unit-step="1"'):'');
  return nav+table([t('category'),t('code'),'GC'],all.slice(start,end).map(i=>{
    const x=r.details.units[i];
    return [t(x.kind==='sticker'?'labels':'parcels'),bdi(x.tracking_number,'ltr')+
      '<small data-unit="'+i+'"'+(i===r.located?' data-located':'')+(r.compared.has(i)?' data-checked':'')+'>'+
      (r.compared.has(i)?'✓ '+t('compared'):i===r.located?t('matchedLabel'):'')+'</small>',bdi(x.gc_code,'ltr')];
  }));
}
const tally=r=>r.compared.size+' / '+r.details.units.length;
function units(r){
  if(!r.details||!r.details.units.length)return r.details?tools(bdi(r.details.name),bdi(r.details.code,'ltr')):'';
  r.compared||=new Set();
  if(!r.known){
    r.known=new Map();
    for(const [i,unit] of r.details.units.entries()){
      const code=labelNumber(unit.tracking_number);
      // Ambiguous source values can never count as a successful comparison.
      if(code)r.known.set(code,r.known.has(code)?null:i);
    }
    // A search points to the label but never counts it as evidence.
    const focus=r.known.get(r.tracking);
    if(Number.isInteger(focus)){
      r.located=focus;
      r.unitStart=Math.floor(focus/unitPageSize)*unitPageSize;
    }
  }
  return title(t('units'))+tools(bdi(r.details.name),bdi(r.details.code,'ltr'))+
    info(t('local'))+tools(btn(scanIcon+t('match'),'data-compare',true),
      '<span data-tally role="status">'+t('progress')+' '+bdi(tally(r),'ltr')+'</span>',
      btn(t(r.pendingOnly?'showAll':'remaining'),'data-pending-units aria-pressed="'+!!r.pendingOnly+'"'))+
    searchForm(true)+'<div role="status" data-comparison></div>'+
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
  const unitSection=units(r);
  const match=r.tracking?bdi(r.tracking,'ltr'):'';
  return title(t(x.kind)+' · '+label(x))+
    (Number.isInteger(r.located)?tools(btn(t('showLabel'),'data-show-label'),match):
      match?info(t('matchedLabel')+' · '+match):'')+
    grid(card(t('branch'),place(x.scope),status(x)),card(t('owner'),x.owner_name?bdi(x.owner_name):t('unassigned'),instant(x.deadline)))+
    info(summary(x)+(x.facts.item?' · '+bdi(x.facts.item):'')+workClock(x,r.now))+
    (['shortage','overage'].includes(x.kind)?info(t(x.kind==='shortage'?'compareShort':'compareExtra'),'gb-warn'):'')+
    (window.gcCargoKit && ['shortage','overage','recipient','mismatch','proof'].includes(x.kind)?tools(btn(t('compareLine'),'data-view-line',true),
      x.kind==='shortage' && x.load_id && window.gcCargoOps?.receiptList?btn(t('receiptList'),'data-receive-line'):''):'')+
    unitSection+(r.events.length?title(t('history'))+events(r.events):'')+actions(r)+
    info(t('subject')+' · '+bdi(x.subject,'ltr'));
}
function sourceOf(r){
  const f=r.facts||{};
  if(r.kind==='cash'||r.kind==='cost')return ['finance-review',{
    tab:r.kind==='cash'?'reconcile':'gaps',workSubject:r.subject,
    page:Number.isSafeInteger(f.review_page)&&f.review_page>=0&&f.review_page<=10000?f.review_page:0
  }];
  if(r.kind==='inventory'||r.kind==='stock')return ['inventory',['carrier','sticker'].includes(f.type)?
    {depot:r.scope,tab:'count',kind:f.type,session:r.subject}:{depot:r.scope,tab:'sessions'}];
  if(r.kind==='delay')return ['dispatch',keyPattern.test(f.trip)?
    {tab:'detail',trip:f.trip,workStop:r.subject}:{}];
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
  if(p.tracking&&action!=='history'){
    if(!labelFilter(c.owner)||labelNumber(p.tracking)!==p.tracking)throw Error('invalid');
    Object.assign(data,{tracking:p.tracking,load_id:p.load_id||null,branch:p.branch||'all'});
  }
  let r;
  try{
    r=await request(c.owner,{action,...data});
    if(data.tracking&&r.tracking!==data.tracking)throw Error('invalid');
    if(data.tracking){
      const rows=action==='detail'?[r.row]:r.rows;
      if(!Array.isArray(rows)||!rows.every(x=>valid(x)&&labelKinds.includes(x.kind)&&
        (data.branch==='all'||data.branch===x.scope)&&(!data.load_id||data.load_id===x.load_id)))throw Error('invalid');
    }
  }catch(e){
    if(data.tracking&&e.message!=='forbidden')return {action,failed:true};
    throw e;
  }
  const safe=action==='detail'?valid(r.row)&&Array.isArray(r.choices)&&Array.isArray(r.events)&&
    r.row.kind===p.kind&&r.row.subject===p.subject&&Number.isFinite(Date.parse(r.now))&&(!r.details||Array.isArray(r.details.units)):
    action==='history'?Array.isArray(r.events)&&r.page===data.page:
    Array.isArray(r.rows)&&r.rows.every(valid)&&r.page===data.page&&r.counts&&Number.isInteger(r.total);
  if(!safe){
    if(data.tracking)return {action,failed:true};
    throw Error('invalid');
  }
  if(action==='list'&&data.filter==='lines'){
    if(!labelFilter(c.owner))throw Error('forbidden');
    return {...r,action,groups:groupLines(data,r)};
  }
  return {...r,action};
}
export function draw(c,r){
  if(r.action==='detail')return r.failed?info(t('checkAgain'),'gb-warn'):detail(r);
  if(r.action==='history')return title(t('history'))+events(r.events.slice(0,12))+pages(r,r.events.length>12);
  return list(c,r);
}

// Only a search on the main list reaches the server. Within a task all
// comparisons, by keyboard or camera, stay local to the open dialog.
function matchNumber(c,r,code){
  const index=r.known.get(code),matches=Number.isInteger(index);
  const text=code?t(matches?'found':index===null?'ambiguous':'absent')+' · '+bdi(code,'ltr'):t('labelRequired');
  if(matches){
    r.compared.add(index);
    if(!r.pendingOnly)r.unitStart=Math.floor(index/unitPageSize)*unitPageSize;
    const cell=c.box.querySelector('[data-unit="'+index+'"]');
    if(cell){
      cell.setAttribute('data-checked','');
      cell.textContent='✓ '+t('compared');
    }
    c.box.querySelector('[data-tally]').innerHTML=t('progress')+' '+bdi(tally(r),'ltr');
  }
  c.box.querySelector('[data-comparison]').innerHTML=info(text,matches?'gb-good':'gb-warn');
  return {matches,text};
}
const lookup=(c,tracking)=>c.go({...c.params,tracking,page:0});
async function scan(c,r,button){
  if(!c.current()||c.camera||c.busy)return;
  const searching=r.action==='list', lr=window.gcLabelReader;
  const message=c.box.querySelector(searching?'[data-find-message]':'[data-comparison]');
  if(!lr?.live||!lr.cleanTracking){message.textContent=t('cameraFail');return}
  const ticket=c.ticket;
  let active=true,controller,last='';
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
      host:c.dialog,title:t(searching?'scanLabel':'match'),hint:t(searching?'lookupHint':'finder'),
      onCode(code){
        if(!current()||!controller)return 'retry';
        const value=labelNumber(code);
        if(searching){
          if(!value){controller.setStatus(t('labelRequired'),'bad');return 'skip'}
          controller.stop();
          if(c.current()&&ticket===c.ticket)lookup(c,value);
          return true;
        }
        // Returning to the same sticker after a different one should
        // replace the warning without increasing the count.
        if(last&&last!==code)controller.forget(last);
        last=code;
        const {matches,text}=matchNumber(c,r,value);
        controller.setCount(tally(r));
        controller.setStatus(text,matches?'ok':'bad');
        return matches || 'skip';
      },
      onClose(){
        if(!current())return;
        clear();
        if(!searching)c.box.querySelector('[data-unit-list]').innerHTML=unitTable(r);
        button.focus({preventScroll:true});
      },
    });
    if(!current()){controller.stop();return}
    c.camera=controller;
    const counter=controller.el?.querySelector('.gc-lr-live-count');
    if(counter)counter.dir='ltr';
    if(!searching)controller.setCount(tally(r));
    controller.el?.querySelector('.gc-lr-done')?.focus({preventScroll:true});
  }catch{
    // The real reader also invokes onClose on permission or startup failure.
    if(current()){clear();controller?.stop()}
    if(c.current()&&ticket===c.ticket&&message.isConnected)message.textContent=t('cameraFail');
  }
}
function bindFinder(c,r,form){
  const input=form.elements.tracking;
  const searching=r.action==='list';
  const message=c.box.querySelector(searching?'[data-find-message]':'[data-comparison]');
  const results=c.box.querySelector('[data-queue-results]');
  form.oninput=()=>{
    message.textContent='';
    // A newly typed code must not leave an old match actionable.
    const value=labelNumber(input.value);
    if(results)results.hidden=value!==(c.params.tracking||'')||!!input.value&&!value;
  };
  form.onsubmit=event=>{
    event.preventDefault();
    if(!c.current()||c.camera||c.busy||!form.isConnected)return;
    const value=labelNumber(input.value);
    if(!value){message.innerHTML=info(t('labelRequired'),'gb-warn');input.select();return}
    if(searching)return lookup(c,value);
    const {matches}=matchNumber(c,r,value);
    if(matches)c.box.querySelector('[data-unit-list]').innerHTML=unitTable(r);
    input.focus({preventScroll:true});
    input.select();
  };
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
  const bar=q('[data-work-refresh]').parentElement;
  if(r.action==='list'){
    // Resolve the same task after the server refresh. Its index may have changed.
    const anchor=c.lineAnchor;
    c.lineAnchor=null;
    if(anchor){
      const i=r.rows.findIndex(x=>x.kind===anchor.kind&&x.subject===anchor.subject);
      const button=q('[data-work-row="'+i+'"]');
      if(button)requestAnimationFrame(()=>{
        if(!button.isConnected||!c.current()||c.camera||c.model!==r)return;
        button.focus({preventScroll:true});
        button.scrollIntoView({block:'nearest'});
      });
    }
    if(labelFilter(c.owner))bar.insertAdjacentHTML('afterbegin',btn(scanIcon+t('scanLabel'),'data-find-scan',true));
    if(manage(c.owner))bar.insertAdjacentHTML('beforeend',btn(t('history'),'data-history'));
    click('[data-find-scan]',button=>scan(c,r,button));
    click('[data-clear-lookup]',()=>lookup(c,undefined));
    click('[data-by-line]',el=>{
      if(!el.closest('[hidden]'))c.go({...c.params,filter:r.groups?'active':'lines',page:0});
    });
    each('[data-work-filter]',el=>el.onclick=()=>{
      if(c.current()&&!c.camera&&!c.busy)c.go({...c.params,filter:el.dataset.workFilter,page:0});
    });
  }else{
    bar.insertAdjacentHTML('afterbegin',back());
    if(r.row)bar.insertAdjacentHTML('beforeend',sourceLink(r.row));
    click('[data-work-back]',()=>{
      if(c.params.back&&r.action==='detail')c.lineAnchor={kind:c.params.kind,subject:c.params.subject};
      c.go(c.params.back||{});
    });
  }
  each('[data-find-form],[data-match-form]',form=>bindFinder(c,r,form));
  click('[data-history]',()=>c.go({action:'history',back:c.params}));
  click('[data-all-loads]',()=>c.go({...c.params,load_id:null,page:0}));
  each('[data-page]',el=>el.onclick=()=>c.go({...c.params,page:r.page+Number(el.dataset.page)}));
  each('[data-queue-filter],[data-queue-branch]',el=>el.onchange=()=>c.go({...c.params,[el.name]:el.value,page:0}));
  each('[data-work-row]',el=>el.onclick=()=>{
    if(!c.current()||c.camera||c.busy||el.closest('[hidden]'))return;
    const {kind,subject}=r.rows[Number(el.dataset.workRow)];
    const {tracking,load_id,branch}=c.params;
    c.go({action:'detail',kind,subject,tracking,load_id,branch,back:c.params});
  });
  if(r.action!=='detail'||r.failed)return;
  const list=q('[data-unit-list]');
  if(list)list.onclick=e=>{
    const step=e.target.closest('[data-unit-step]');
    if(!step||!c.current()||c.camera||c.busy)return;
    const start=(r.unitStart||0)+unitPageSize*Number(step.dataset.unitStep);
    if(!Number.isInteger(start)||start<0||start>=visibleUnits(r).length)return;
    r.unitStart=start;
    list.innerHTML=unitTable(r);
    list.querySelector('[data-unit-step]')?.focus({preventScroll:true});
  };
  click('[data-compare]',button=>scan(c,r,button));
  const showUnits=(pending,start)=>{
    r.pendingOnly=pending;
    r.unitStart=start;
    const button=q('[data-pending-units]');
    button.setAttribute('aria-pressed',String(r.pendingOnly));
    button.textContent=t(r.pendingOnly?'showAll':'remaining');
    list.innerHTML=unitTable(r);
  };
  click('[data-pending-units]',()=>showUnits(!r.pendingOnly,0));
  click('[data-show-label]',()=>{
    showUnits(false,Math.floor(r.located/unitPageSize)*unitPageSize);
    const row=list.querySelector('[data-located]')?.closest('tr');
    if(!row)return;
    row.tabIndex=-1;
    row.focus({preventScroll:true});
    // Scrolling the native dialog itself can move its close button offscreen.
    const body=row.closest('.gb-body');
    const pane=body.getBoundingClientRect(),target=row.getBoundingClientRect();
    body.scrollTop+=target.top-pane.top-Math.max(0,(pane.height-target.height)/2);
  });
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
