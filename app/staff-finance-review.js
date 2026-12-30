// Review before posting. Amounts come from the server in their original currency.
(() => {
  'use strict';
  const {register,word,bdi,esc,amount,day,instant,grid,tools,info,title,btn,field,select,card,table,save}=window.GCTools;
  const t=word({
    allRows:['گەڕانەوە بۆ لیست','العودة إلى القائمة','Back to list'],
    moved:['ئەم تۆمارە لەم پەڕەیەدا نەماوە. لیستی کارەکان نوێ بکەرەوە.','هذا السجل لم يعد في هذه الصفحة. حدّث قائمة المهام.','This record is no longer on this page. Refresh the work queue.'],
    name:['پێداچوونەوەی دارایی','مراجعة الحسابات','Financial review'],
    carrierCash:['پارەی کۆمپانیای گەیاندن','تحصيل شركات التوصيل','Carrier remittances'],
    pending:['چاوەڕوانی پەسەندکردن','بانتظار الموافقة','Awaiting approval'],
    history:['بڕیارەکان','سجل القرارات','Decisions'],
    reconcile:['سندوقی بێ لق','نقد غير منسوب لفرع','Unassigned cash'],
    gaps:['کەموکوڕیی بار','نواقص الشحنات','Incomplete load lines'],
    month:['داخستنی مانگانەی سندوق','إقفال الصندوق الشهري','Month-end cash close'],
    company:['خەرجیی کۆمپانیا','مصروف الشركة','Company expense'],
    expense:['خەرجیی بار','مصروف الشحنة','Load expense'],
    margins:['قازانج بە پێی ڕێگا','ربح كل مسار','Profit by route'],
    loans:['قەرزە کراوەکان','الديون المفتوحة','Open loans'],
    tab:['بەش','القسم','Section'],
    view:['پیشاندان','عرض','View'],
    value:['بڕ','المبلغ','Amount'],
    currency:['دراو','العملة','Currency'],
    proposed:['داواکاری لەلایەن','مقدم الطلب','Requested by'],
    reviewed:['بڕیار لەلایەن','صاحب القرار','Reviewed by'],
    evidence:['ژمارەی پسوڵە یان بەڵگە','رقم الإيصال أو المستند','Receipt or document reference'],
    units:['یەکەی دراو بۆ 1 دۆلار لەو ڕۆژەدا','وحدات العملة لكل دولار في ذلك اليوم','Currency units per USD on that day'],
    fx:['یەکە بۆ 1 دۆلار','وحدات لكل دولار','Units per USD'],
    reference:['سەرچاوە','المرجع','Reference'],
    request:['ناردن بۆ پەسەندکردن','إرسال للموافقة','Submit for approval'],
    approval:['بڕیار','القرار','Decision'],
    approve:['پەسەندکردن','موافقة','Approve'],
    decline:['ڕەتکردنەوە','رفض','Decline'],
    accepted:['پەسەند کرا','تمت الموافقة','Approved'],
    declined:['ڕەت کرایەوە','مرفوض','Declined'],
    confirm:['بڕیارەکەم پشتڕاست دەکەمەوە','أؤكد قراري','Confirm my decision'],
    separate:['بۆ پەسەندکردن بەڕێوەبەرێکی تر پێویستە. دیاریکردنی لقی سندوق تەنها بە پەسەندی خاوەنکار دەکرێت.','يلزم مدير آخر للموافقة. تحديد فرع القيود القديمة يحتاج إلى موافقة المالك.','A different manager reviews each request. Only an owner can approve a historical branch assignment.'],
    matchNote:['پێش دیاریکردنی لق، بڕ و بەروار و نرخی دراو لەگەڵ بەڵگەی ئەو ڕۆژە بەراورد بکە.','طابق المبلغ والتاريخ وسعر الصرف مع مستند يوم القيد قبل اختيار الفرع.','Check the amount, date and exchange rate against the original record before choosing a branch.'],
    companyNote:['ژمارەی پسوڵە بنووسە. پاش پەسەندکردن لە خەرجییەکانی کۆمپانیا تۆمار دەکرێت. هیچ پارەیەک لە سندوق دەرهێنراو نانوسرێت.','أدخل رقم المستند. يُسجل المصروف بعد الموافقة دون سحب نقدي تلقائي من الصندوق.','Use the receipt reference. Approval records a company cost without creating a cash withdrawal.'],
    linked:['خەرجیی پێشتر تۆمارکراو','مصروف مسجل مسبقاً','Already recorded company cost'],
    waiting:['لە پێداچوونەوەدایە یان پێویستی بە پشکنینی سەرچاوە هەیە','قيد المراجعة أو يتطلب فحص المصدر','Under review or needs a source check'],
    description:['وردەکاری','التفاصيل','Description'],
    opening:['باڵانسی سەرەتا','رصيد افتتاحي','Opening balance'],
    in:['وەرگیراو','قبض','Cash in'],out:['دراو','صرف','Cash out'],
    load:['بار','الشحنة','Load'],customer:['کڕیار','العميل','Customer'],
    weight:['کێش','الوزن','Weight'],cbm:['قەبارە','الحجم','Volume'],price:['نرخی فرۆشتن','سعر البيع','Selling rate'],
    carrier:['کرێی گواستنەوە','تكلفة الناقل','Carrier cost'],missing:['کەمە','الناقص','Missing'],
    fix:['کردنەوەی بار','فتح الشحنة','Open load'],item:['کاڵا','البضاعة','Goods'],
    inspect:['لە ناو بارەکەدا بڕە ڕاستەقینەکان بپشکنە. بۆ بارێکی ناتەواو قازانجی کۆتایی دیاری ناکرێت.','راجع القيم الفعلية داخل الشحنة. لا يُحسب ربح نهائي للشحنة الناقصة.','Check the actual amounts inside the load. Incomplete loads have no final profit.'],
    branchRef:['لق و دراو','الفرع والعملة','Branch and currency'],
    counted:['ژمێردراو','المعدود','Counted'],expected:['باڵانس','الرصيد','Balance'],diff:['جیاوازی','الفرق','Difference'],
    needed:['ژماردنی پێویست','عمليات جرد مطلوبة','Counts needed'],ok:['پشتڕاست کرا','مطابق','Verified'],
    unavailable:['پێویستی بە ژماردنەوە هەیە','يحتاج إعادة عدّ','Recount needed'],
    unused:['بێ جووڵە','بلا حركات','Unused'],
    period:['مانگ','الشهر','Month'],through:['داخراوە تا','مقفل حتى','Locked through'],
    noLock:['کراوەیە','مفتوح','Open'],closeMonth:['داخستن تا کۆتایی مانگ','إقفال حتى نهاية الشهر','Lock through month end'],
    reopen:['کردنەوە بۆ ڕاستکردنەوە','إعادة الفتح للتصحيح','Reopen for correction'],
    lockText:['داخستن ڕێگری دەکات لە گۆڕینی سندوق و ژماردنەکانی تا ئەو بەروارە لە هەموو لقەکان. تەنها خاوەنکار بە هۆکاری تۆمارکراو دەتوانێت بیکاتەوە.','يشمل الإقفال الصندوق والجرد لكل الفروع حتى ذلك التاريخ. يحق للمالك فقط إعادة الفتح بسبب مسجّل.','Locks cash entries and counts for every branch through that date. Only an owner can reopen them with a recorded reason.'],
    checkText:['مانگی تەواوبوو هەڵبژێرە. یەکەم جار لقی تۆمارەکان و داواکارییەکان یەکلا بکەرەوە. دوایین ڕۆژی مانگ بۆ هەر سندوقێکی بەکارهاتوو دەبێت بەبێ جیاوازی بژمێردرێت.','اختر شهراً منتهياً وسوِّ القيود والطلبات. يلزم جرد مطابق في آخر يوم من الشهر لكل صندوق مستخدم.','Choose a completed month and resolve outstanding requests and unassigned entries. Each used cash account needs a matching count on the last day.'],
    typeMonth:['مانگەکە بنووسە','اكتب الشهر','Type the month'],
    closed:['داخرا','مقفل','Locked'],reopened:['کرایەوە','أعيد فتحه','Reopened'],snapshot:['ژماردن لە کاتی داخستن','الجرد وقت الإقفال','Counts at close'],
    gap:['ناتەواو','ناقص','Incomplete'],route:['ڕێگا','المسار','Route'],air:['ئاسمانی','جوي','Air'],land:['وشکانی','بري','Land'],sea:['دەریایی','بحري','Sea'],
    final:['بارە داخراوەکانی ئەم مانگە','الشحنات المقفلة لهذا الشهر','Closed loads in this month'],
    active:['هەموو بارە کراوەکان · قازانجی کاتی','كل الشحنات المفتوحة · ربح تقديري','All open loads · provisional profit'],
    sales:['داهات','الإيراد','Revenue'],net:['قازانجی پاک','صافي الربح','Net profit'],
    loanNote:['تەمەن لە ڕۆژی تۆمارکردنەوە دەژمێردرێت. قەرزی بێ بەروار بە نادیار پیشان دەدرێت.','يبدأ العمر من تاريخ التسجيل. الديون بلا تاريخ تظهر بعمر غير معروف.','Age runs from the recorded date. Undated loans have unknown age.'],
    party:['لایەن','الطرف','Party'],age:['تەمەن بە ڕۆژ','العمر بالأيام','Age in days'],undated:['بێ بەروار','بلا تاريخ','Undated'],
    period_locked:['سندوقی ئەم ماوەیە داخراوە','الصندوق مقفل لهذه الفترة','This cash period is locked'],
    missing_checks:['پشکنینەکانی داخستن تەواو نین','شروط الإقفال غير مكتملة','Closing checks are incomplete'],
    load_closed:['بارەکە داخراوە','أُقفلت الشحنة','The load has closed']
  });
  const tabs=['pending','carrierCash','reconcile','company','gaps','month','margins','loans','history'];
  let carrierCash;
  const usd=v=>amount(v,'USD');
  const tag=(attribute,id)=>attribute+'="'+esc(id)+'"';
  const reason=()=>field(t('reason'),'reason','text','','required minlength="4" maxlength="300" dir="auto"');
  const ev=()=>field(t('evidence'),'evidence','text','','required minlength="4" maxlength="300" dir="auto"');
  const choice=(values,first=t('choose'))=>[['',first],...values.map(k=>[k,t(k)])];
  const openSheet=content=>'<section class="gb-sheet">'+content+'</section>';
  function pending(r) {
    return info(t('separate'))+(!r.rows.length?info(t('empty')):'<div class="gb-duo">'+r.rows.map(x=>openSheet(
      title(t(x.kind)+' · '+amount(x.amount,x.currency))+
      info((x.branch?t(x.branch)+' · ':'')+bdi(x.business_day,'ltr')+' · '+(x.kind==='reconcile'?t(x.description):bdi(x.description)))+
      (x.load_code?info(t('load')+' '+bdi(x.load_code)):'')+
      (x.company_link?info(t('linked')+' · '+bdi(x.linked)):'')+
      (x.units_per_usd?info(t('fx')+' '+bdi(x.units_per_usd,'ltr')):'')+
      (x.reference?info(t('reference')+' '+bdi(x.reference)):'')+(x.evidence?info(t('evidence')+' '+bdi(x.evidence)):'')+
      info(t('proposed')+' '+bdi(x.author)+' · '+instant(x.created_at))+
      (x.approved!=null?info(t(x.approved?'accepted':'declined')+' · '+bdi(x.reviewer)+' · '+instant(x.reviewed_at)+'<br>'+bdi(x.reason),x.approved?'gb-good':'gb-warn'):
        !x.can_decide?info(t('pending')):'<form class="gb-form" '+tag('data-decide',x.id)+'>'+
          select(t('approval'),'decision',choice(['approve','decline']),'','required')+reason()+save(t('confirm'))+'</form>')
    )).join('')+'</div>');
  }
  function reconcile(r){
    return info(t('matchNote'))+(!r.rows.length?info(t('empty')):'<div class="gb-duo">'+r.rows.map(x=>{
      const picks={USD:['hawler','dubai'],IQD:['hawler'],AED:['dubai']};
      return openSheet(title(t(x.direction)+' · '+amount(x.amount,x.currency))+
        info(bdi(x.entry_date,'ltr')+' · '+bdi(x.source_ref)+(x.note?'<br>'+bdi(x.note):''))+
        (x.eligible?'<form class="gb-form" '+tag('data-match',x.id)+'>'+
          select(t('branch'),'branch',choice(picks[x.currency]||[]),'','required')+
          field(t('units'),'units','number',x.currency==='USD'?1:'','min="0.000001" max="10000000" step="0.000001" dir="ltr" inputmode="decimal" required '+(x.currency==='USD'?'readonly':''))+
          ev()+save(t('request'))+'</form>':info(t('waiting'),'gb-warn')));
    }).join('')+'</div>');
  }
  const company=()=>info(t('companyNote'))+openSheet('<form class="gb-form" data-company>'+
    field(t('date'),'day','date',day(),'required min="1900-01-01" max="'+day()+'" dir="ltr"')+
    select(t('branch'),'branch',choice(['hawler','dubai','china','usa']),'','required')+
    select(t('currency'),'currency',['USD','IQD','AED','CNY'].map(k=>[k,k]),'USD','required')+
    field(t('value'),'amount','number','','min="0.01" max="90071992547409" step="0.01" inputmode="decimal" required dir="ltr"')+
    field(t('description'),'description','text','','minlength="2" maxlength="180" required dir="auto"')+
    ev()+save(t('request'))+'</form>');
  const gaps=r=>info(t('inspect'))+table(['load','customer','item','missing','fix'].map(t),r.rows.map(x=>[
    bdi(x.load_code)+' · '+t(x.origin)+' · '+t(x.mode),bdi(x.gc_code||x.customer_label),bdi(x.item_type),
    [x.quantity_missing&&t(x.billing_unit==='cbm'?'cbm':'weight'),x.price_missing&&t('price'),x.carrier_missing&&t('carrier')].filter(Boolean).join(' · '),
    btn(t('fix'),tag('data-fix',x.id))
  ]));
  const route=x=>t(x.origin)+' · '+t(x.mode);
  function margins(r) {
    return title(t('final'))+table(['route','count','sales','carrier','expense','linked','gap','net'].map(t),r.rows.map(x=>[
      route(x),amount(x.loads),usd(x.billed),usd(x.carrier),usd(x.expenses),usd(x.linked),amount(x.incomplete),usd(x.net)]))+
      title(t('active'))+table(['route','count','gap','net'].map(t),r.summary.active.map(x=>[
        route(x),amount(x.loads),amount(x.incomplete),usd(x.net)]));
  }
  const loans=r=>info(t('loanNote'))+table([t('branch'),t('count'),'USD','IQD','AED',t('undated')],r.summary.totals.map(x=>[
      t(x.side),amount(x.n),amount(x.usd),amount(x.iqd),amount(x.aed),amount(x.undated)]))+
    table([t('party'),t('branch'),t('date'),t('age'),'USD','IQD','AED',t('reference')],r.rows.map(x=>[
      bdi(x.party),t(x.side),bdi(x.entry_date,'ltr'),x.days==null?t('unknown'):amount(x.days),
      amount(x.amount_usd),amount(x.amount_iqd),amount(x.amount_aed),bdi(x.reference)]));
  const cashTable=rows=>table(['branchRef','expected','counted','diff','status'].map(t),rows.map(x=>[
    t(x.branch)+' · '+bdi(x.currency),amount(x.expected),amount(x.counted),amount(x.difference),
    t(!x.used?'unused':x.stale||x.counted==null||Number(x.difference)!==0?'unavailable':'ok')]));
  function period(r,owner) {
    const s=r.summary,open=r.rows.find(x=>x.latest&&x.through_day===s.through);
    const label=t(open?'reopen':'closeMonth'),month=s.through.slice(0,7);
    return info(t('lockText'))+title(t('through')+' · '+(s.cutoff?bdi(s.cutoff,'ltr'):t('noLock')))+
      grid(...[['reconcile',s.unassigned],['pending',s.pending],['needed',s.checks_needed]].map(([k,v])=>card(t(k),amount(v),'',v?'gb-warn':'gb-good')))+
      info(t('date')+' '+bdi(s.through,'ltr'))+cashTable(s.cash)+(!s.ready&&!open?info(t('checkText'),'gb-warn'):'')+
      ((s.ready||open)&&owner.role==='super_admin'?openSheet(title(label)+'<form class="gb-form" '+tag('data-period',open?.id||'')+'>'+
        field(t('typeMonth')+' '+bdi(month,'ltr'),'month','text','','required dir="ltr" maxlength="7" pattern="'+month+'" autocomplete="off"')+
        reason()+save(label)+'</form>'):'')+
      title(t('history'))+table(['date','status','staff','reason','snapshot'].map(t),r.rows.map(x=>[
        bdi(x.through_day,'ltr'),t(x.reopens?'reopened':'closed'),bdi(x.full_name)+'<br>'+instant(x.created_at),bdi(x.reason),
        x.snapshot?'<details><summary>'+t('snapshot')+'</summary>'+x.snapshot.map(s=>t(s.branch)+' '+amount(s.counted,s.currency)).join('<br>')+'</details>':'—'
      ]));
  }
  function endDate(month) {
    const [y,m]=month.split('-').map(Number);
    return new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);
  }
  const previous=()=>new Date(Date.parse(day().slice(0,7)+'-01')-86400000).toISOString().slice(0,10);
  const sections={pending,history:pending,company,reconcile,gaps,month:period,margins,loans};
  register('finance-review',{
    name:()=>t('name'),tabs:['finance'],allow:a=>['admin','super_admin','accountant','finance'].includes(a.role),
    error:code=>['period_locked','missing_checks','load_closed'].includes(code)?t(code):carrierCash?.error(code),
    async load(c,p){
      const tab=p.tab||'pending';
      if(tab==='carrierCash'){
        carrierCash=await window.GCTools.importTool('/app/staff-carrier-cash.js?v=20261230-cash-1');
        if(!c.current())throw Error('expired');
        return carrierCash.load(c,p);
      }
      return c.call('finance_review',{tab,page:p.page||0,day:p.day||(tab==='margins'?day():previous())});
    },
    draw(c,r) {
      const n=r.counters,key=r.tab,byMonth=['margins','month'].includes(key);
      const area=select(t('tab'),'area',tabs.map(v=>[v,t(v)]),key,'data-area');
      if(key==='carrierCash')return carrierCash.draw(c,r,area);
      if(c.params.workSubject){
        // A queue link may have moved after a concurrent update. Never offer
        // another receipt in its place or persist this reference to the URL.
        const matches=['gaps','reconcile'].includes(key)&&key===c.params.tab&&r.page===(c.params.page||0)
          ?r.rows.filter(x=>x.id===c.params.workSubject):[];
        return tools(btn(t('allRows'),'data-source-list'))+title(t(key))+
          (matches.length===1?sections[key]({...r,rows:matches}):info(t('moved'),'gb-warn'));
      }
      const date=c.params.day||(key==='margins'?day():previous());
      return tools(area,key==='pending'?btn(t('carrierCash'),'data-board="carrierCash"'):'')+
        (byMonth?'<form class="gb-form" data-choose-month>'+field(t('period'),'period','month',date.slice(0,7),
          'required dir="ltr" min="1900-01" max="'+day().slice(0,7)+'" pattern="[0-9]{4}-(0[1-9]|1[0-2])"')+save(t('view'))+'</form>':'')+
        (['pending','history'].includes(key)?grid(...[['pending',n.pending],['reconcile',n.unassigned],['gaps',n.gaps],['loans',n.loans]].map(([k,v])=>
          card(t(k),amount(v),btn(t('view'),tag('data-board',k)),v&&k!=='loans'?'gb-warn':''))):'')+
        title(t(key))+sections[key](r,c.owner)+tools(r.page?btn(t('prev'),'data-page="-1"'):'',r.more?btn(t('next'),'data-page="1"'):'');
    },
    bind(c,r){
      const q=s=>c.box.querySelector(s),each=(s,fn)=>c.box.querySelectorAll(s).forEach(fn);
      const send=async(action,payload,key)=>{
        const v=await c.call(action,{...payload,key});
        if(v.saved!==key)throw Error('conflict');
        return v;
      };
      if(q('[data-source-list]'))q('[data-source-list]').onclick=()=>c.go({tab:r.tab,page:r.page});
      if(q('[data-area]'))q('[data-area]').onchange=e=>c.go({tab:e.target.value});
      if(r.tab==='carrierCash')return carrierCash.bind(c,r);
      const chooser=q('[data-choose-month]');
      if(chooser)chooser.onsubmit=e=>{e.preventDefault();if(chooser.reportValidity())c.go({tab:r.tab,day:endDate(chooser.elements.period.value)})};
      each('[data-page]',b=>b.onclick=()=>c.go({...c.params,page:r.page+Number(b.dataset.page)}));
      each('[data-board]',b=>b.onclick=()=>c.go({tab:b.dataset.board}));
      each('[data-fix]',b=>b.onclick=async()=>{
        const item=r.rows.find(x=>x.id===b.dataset.fix),tab='loads-'+item.origin;
        if(!c.current()||!['loads-usa','loads-china','loads-dubai'].includes(tab))return;
        c.dialog.close();
        try{
          const opened=await window.gcStaffLoadTab(tab,true);
          if(opened&&window.gcStaffIdentity===c.owner&&document.querySelector('#view')?.dataset.gcView===tab)
            await window.gcCargoKit.openLoadFrom(item.load_id,()=>window.gcStaffLoadTab('finance',true),t('name'));
        }catch{
          if(window.gcStaffIdentity===c.owner)window.GCTools.open('finance-review',{tab:'gaps'});
        }
      });
      const pendingView=()=>c.go({tab:'pending'},true);
      const form=q('[data-company]');
      if(form){
        form.oninput=()=>{form.elements.amount.min=form.elements.amount.step=form.elements.currency.value==='IQD'?'1':'0.01'};
        c.form(form,(d,k)=>send('propose_company',d,k),pendingView);
      }
      each('[data-match]',f=>c.form(f,(d,k)=>{
        const x=r.rows.find(x=>x.id===f.dataset.match);
        return send('propose_cash',{...d,cash_id:x.id,currency:x.currency,amount:x.amount,version:x.version},k);
      },pendingView));
      each('[data-decide]',f=>c.form(f,(d,k)=>send('decide_finance',{
        request_id:f.dataset.decide,approve:d.decision==='approve',reason:d.reason,confirm:true},k),()=>c.go({tab:'pending'},true)));
      const lock=q('[data-period]');
      if(lock)c.form(lock,(d,k)=>send('cash_period',{...d,day:r.summary.through,change:lock.dataset.period?'reopen':'lock',
        reopens:lock.dataset.period||null,confirm:true,version:r.summary.version},k));
    }
  });
})();
