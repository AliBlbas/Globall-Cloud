// The on-screen tables, local spreadsheet and print view share one verified
// snapshot. No browser cache, customer list or third-party export service.
(() => {
  'use strict';
  const {register,word,esc,bdi,amount,day,tools,info,table,grid,card,field,select,btn,lang}=window.GCTools;
  const t=word({
    name:['ڕاپۆرتی خاوەن‌کار','تقرير المالك','Owner report'],
    period:['ماوە','الفترة','Period'],day:['ڕۆژ','يوم','Day'],month:['مانگ','شهر','Month'],year:['ساڵ','سنة','Year'],
    apply:['پیشاندان','عرض','Show report'],csv:['دابەزاندنی CSV','تنزيل CSV','Download CSV'],pdf:['چاپ یان PDF','طباعة أو PDF','Print or PDF'],
    change:['بۆ نوێکردنەوەی ڕاپۆرتەکە «پیشاندان» دابگرە.','اضغط على «عرض» لتحديث التقرير.','Select Show report to refresh these figures.'],
    range:['ماوەی ڕاپۆرت بە کاتی هەولێر','فترة التقرير بتوقيت أربيل','Period in Erbil time'],
    now:['دۆخی ئێستا','الوضع الحالي','Current position'],at:['کاتی پشکنین','وقت التحقق','Checked at'],
    metric:['پێوەر','المؤشر','Metric'],value:['بەها','القيمة','Value'],source:['سەرچاوە','المصدر','Source'],
    cash:['نەختینەی سندووق','حركة الصندوق','Cash movement'],opening:['باڵانسی سەرەتا','رصيد البداية','Opening'],
    adjustment:['سەرەتای زیادکراو','أرصدة افتتاحية إضافية','New openings'],receipts:['وەرگیراو','المقبوضات','Received'],
    out:['دراو','المدفوعات','Paid out'],expected:['باڵانسی کۆتایی','رصيد النهاية','Closing balance'],
    counted:['ژمێردراو','الرصيد الفعلي','Counted'],difference:['جیاوازی','الفرق','Difference'],
    stale:['پێویستی بە ژماردنەوەیە','تحتاج إعادة عدّ','Recount needed'],
    unit:['دراو','العملة','Currency'],book:['داهات و خەرجیی تۆمارکراو','الدخل والمصروفات المسجلة','Recorded revenue and costs'],
    revenue:['داهات','الإيرادات','Revenue'],costs:['خەرجی','المصروفات','Costs'],result:['ئەنجام','النتيجة','Result'],
    loads:['بارە داخراوەکان','الحمولات المغلقة','Closed loads'],net:['قازانجی بارە داخراوەکان','ربح الحمولات المغلقة','Closed load profit'],
    margin:['قازانج','الربح','Profit'],incomplete:['ناتەواو','غير مكتمل','Incomplete'],linked:['خەرجیی بەستراو','مصاريف مرتبطة','Linked costs'],
    financeNote:['پارەی سندووق، داهاتی تۆمارکراو و قازانجی بار جیاوازن. خەرجیی بەستراو دووبارە کۆ مەکەرەوە. بێ تێچووی تەواو قازانج دیاری ناکرێت.',
      'حركة الصندوق والدخل المسجل وربح الحمولات مؤشرات منفصلة. تجنب جمع المصاريف المرتبطة مرتين. يبقى الربح غير محدد حتى اكتمال التكاليف.',
      'Cash, recorded revenue and load profit are separate. Linked costs can appear in both books. Profit stays blank if costs are incomplete.'],
    receiptsNote:['تۆماری بێ لق یان بەروار لە کۆی سندووقی لقەکاندا نییە. ژماردن بۆ دوا ڕۆژی ماوەکەیە.',
      'تُستبعد القيود دون فرع أو تاريخ من أرصدة الفروع. العدّ يخص آخر يوم في الفترة.',
      'Balances exclude entries without a branch or date. Counts refer to the final day in the period.'],
    late:['بار و بارنامەی دواکەوتوو','الحمولات والشحنات المتأخرة','Late loads and shipments'],place:['کۆگا','المستودع','Depot'],
    carrier:['پارسێلی کۆمپانیا','طرود الناقل','Carrier parcels'],sticker:['لیبڵی کارتۆن','ملصقات الكراتين','Carton labels'],
    incoming:['هاتوو','وارد','In'],outgoing:['دەرچوو','صادر','Out'],units:['ماوەی ئێستا','المتبقي الآن','On hand now'],
    held:['ڕاگیراو','قيد الانتظار','Held'],damaged:['زیان‌لێکەوتوو','متضرر','Damaged'],
    flowBranch:['جوڵەی کۆگا بە پێی لق','حركة المخازن حسب الفرع','Warehouse movement by branch'],
    carrierIn:['پارسێلی هاتوو','طرود واردة','Parcels in'],carrierOut:['پارسێلی دەرچوو','طرود صادرة','Parcels out'],
    labelsIn:['لیبڵی هاتوو','ملصقات واردة','Labels in'],labelsOut:['لیبڵی دەرچوو','ملصقات صادرة','Labels out'],
    checkBranch:['پشکنینی لقەکان','متابعة الفروع','Checks by branch'],
    missingUnits:['یەکەی چاوەڕوانی سکان','وحدات تنتظر المسح','Units awaiting a scan'],
    extraUnits:['یەکەی زیادە','وحدات زائدة','Extra units'],
    checkOwner:['پشکنینی خاوەن','مراجعة المالك','Ownership checks'],
    checkMoney:['داوای دارایی','طلبات مالية','Finance requests'],
    checkNote:['وەرگرتن بە پێی لقی ناردنە. ئەو یەکانەی هێشتا لە هەولێر سکان نەکراون وەک ونبوو هەژمار ناکرێن. داوای دارایی بەپێی لقی داواکارە.',
      'تُنسب فروق الاستلام لفرع الإرسال. الوحدات التي لم تُمسح بعد في أربيل لا تُعدّ مفقودة. الطلبات المالية حسب الفرع الذي قدمها.',
      'Receipt checks use the sending branch. Units awaiting a scan in Erbil are not counted as lost. Finance requests use the requesting branch.'],
    unitNote:['لیبڵی کارتۆن و بارکۆدی پارسێل جیا دەژمێردرێن. هاتوو و دەرچوو بۆ ماوەی دیاریکراون. ماوە و زیان بۆ ئێستان.',
      'لا تجمع الملصقات مع طرود الناقل. الوارد والصادر للفترة المحددة. المتبقي والضرر يعكسان الوضع الحالي.',
      'Keep labels and parcels separate. In and out are period movements. On hand, held and damaged refer to current stock.'],
    trips:['گەیاندن','التوصيل','Delivery'],planned:['گەشتی پلاندانراو','رحلات مخططة','Planned trips'],
    delivered:['گەیەنراو','تم التسليم','Delivered'],delayed:['دواکەوتوو','تأخّر','Delayed'],returned:['گەڕاوەتەوە','مرتجع','Returned'],
    cancelled:['هەڵوەشاوەتەوە','ملغى','Cancelled'],ratings:['هەڵسەنگاندن','التقييمات','Ratings'],average:['تێکڕا لە 5','المعدل من 5','Average out of 5'],
    activity:['چالاکیی ستاف','نشاط الموظفين','Staff activity'],scanned:['وەرگرتنی پارسێل','استلام طرود','Parcels received'],
    actions:['کردار','إجراءات','Actions'],reviews:['پێداچوونەوەی سکان','مراجعات المسح','Scan reviews'],
    counts:['جەرد','عمليات الجرد','Stocktakes'],differences:['جیاوازیی جەرد','فروق الجرد','Count differences'],
    reviewNote:['هەر وەستانێک لە هەر دۆخێکدا یەکجار دەژمێردرێت. پێداچوونەوەی سکان و جیاوازیی جەرد بە تەنها هەڵەی کارمەند ناسەلمێنن.',
      'تُحسب كل محطة مرة لكل حالة. لا تثبت مراجعات المسح وفروق الجرد وحدها خطأ الموظف.',
      'A stop counts once per status. Scan reviews and count differences alone do not establish staff errors.'],
    debts:['قەرزی کڕیاران بەپێی لق','ذمم العملاء حسب الفرع','Receivables by branch'],
    cargo:['باری کۆگا','شحن المستودع','Warehouse cargo'],invoice:['فاکتۆر','فاتورة','Invoice'],shipment:['بارنامە','شحنة','Shipment'],
    older:['30 ڕۆژ یان زیاتر','30 يوماً فأكثر','30+ days'],undated:['بێ بەروار','دون تاريخ','Undated'],
    loans:['قەرزە کراوەکان','القروض المفتوحة','Open loans'],attention:['پێویستی بە پشکنینە','يحتاج مراجعة','Needs review'],
    unassigned:['سندووق بێ لق یان بەروار','قيود دون فرع أو تاريخ','Cash missing branch or date'],
    decisions:['چاوەڕێی پەسەندی دارایی','بانتظار الموافقة المالية','Finance approvals'],
    gaps:['دێڕی تێچووی ناتەواو','بنود بتكاليف ناقصة','Incomplete cost lines'],
    refunds:['پارەگەڕاندنەوەی نیشانکراو','مدفوعات رُصد استردادها','Refunds flagged to date'],
    failed:['ئاگاداریی سەرنەکەوتوو','تنبيهات فاشلة','Failed notifications'],cases:['داواکاریی کراوە','حالات مفتوحة','Open cases'],
    low:['هەڵسەنگاندنی نزمی پشکنراونەکراو','تقييمات منخفضة غير مراجعة','Unreviewed low ratings'],
    missing:['دێڕی کەم‌وکوڕی','بنود ناقصة','Shortage flags'],extra:['دێڕی زیادە','بنود زائدة','Excess flags'],
    late_load:['باری دواکەوتوو','حمولات متأخرة','Late loads'],late_shipment:['بارنامەی دواکەوتوو','شحنات متأخرة','Late shipments'],
    wrong_owner:['ناگونجانی کڕیار','عدم تطابق العميل','Customer mismatches'],waiting:['پێش‌ئاگاداریی کۆن','إشعارات مسبقة متأخرة','Aged pre-alerts'],
    backup:['دوا هەوڵی پاشەکەوت','آخر محاولة للنسخ الاحتياطي','Latest backup attempt'],
    verified:['گەڕاندنەوە پشتڕاست کرایەوە','تم التحقق من الاستعادة','Restore verified'],
    running:['بەردەوامە','جارٍ','Running'],old:['لە 36 کاتژمێر کۆنترە','أقدم من 36 ساعة','Older than 36 hours'],
    check:['پشکنین پێویستە','يحتاج التحقق','Check required'],
    currentNote:['قەرز و ئاگاداری و پاشەکەوت لە کاتی پشکنینەوە وەرگیراون، تەنانەت کاتێک ماوەی پێشوو هەڵدەبژێریت.',
      'الأرصدة المفتوحة والتنبيهات والنسخ الاحتياطي كما هي وقت التحقق حتى عند اختيار فترة سابقة.',
      'Open balances, alerts and backup status are current at the time of the check, even for earlier periods.'],
  });
  const stamp=value=>Number.isFinite(Date.parse(value))?new Intl.DateTimeFormat('en-GB',{
    dateStyle:'short',timeStyle:'short',timeZone:'Asia/Baghdad'
  }).format(new Date(value)):'—';
  const branch=k=>t(['dubai','hawler','china','usa'].includes(k)?k:'unknown');
  const copyState=b=>{
    if(!b||!b.enabled||b.setup_failed)return 'check';
    if(b.state==='running')return 'running';
    if(b.state!=='verified'||[b.backup,b.restore,b.report].some(x=>x!=='success'))return 'check';
    const age=Date.now()-Date.parse(b.started_at);
    return !Number.isFinite(age)||age< -300000?'check':age>129600000?'old':'verified';
  };
  const show=v=>typeof v==='number'?amount(v):bdi(v);
  const pairs=(keys,row)=>keys.map(k=>[t(k),row[k]??0]);
  const places=['dubai','china','usa','hawler','unknown'];
  function movements(items){
    const rows=new Map();
    for(const row of items){
      const depot=places.includes(row.depot)?row.depot:'unknown';
      if(!rows.has(depot))rows.set(depot,[0,0,0,0]);
      const tally=rows.get(depot),idx=row.kind==='carrier'?0:2;
      tally[idx]+=row.incoming;
      tally[idx+1]+=row.outgoing;
    }
    return places.filter(k=>rows.has(k)).map(k=>[branch(k),...rows.get(k)]);
  }
  function verifyReport({inventory,attention}){
    const count=n=>Number.isSafeInteger(n)&&n>=0;
    if(inventory.some(x=>!['carrier','sticker'].includes(x.kind)||
      ![x.incoming,x.outgoing,x.units,x.held,x.damaged].every(count)))throw Error('invalid inventory');
    const rows=attention.branch_checks;
    // Older report replies have no breakdown. Never infer zeroes from missing data.
    if(rows===undefined)return;
    const fields=['missing_rows','missing_units','extra_units','ownership','requests'];
    if(!Array.isArray(rows)||rows.some(x=>!places.includes(x.branch)||fields.some(k=>!count(x[k])))||
        new Set(rows.map(x=>x.branch)).size!==rows.length)throw Error('invalid branches');
    const sum=k=>rows.reduce((n,row)=>n+row[k],0),f=attention.flags;
    if(sum('requests')!==attention.decisions||sum('missing_rows')!==(f.missing??0)||
       sum('ownership')!==(f.waiting??0)+(f.wrong_owner??0)||sum('missing_units')<sum('missing_rows')||
       sum('extra_units')<(f.extra??0))throw Error('inconsistent branches');
  }
  const sections=(r,copy)=>{
    const {totals:{loads,book},trips,attention,ratings}=r;
    const headers=(...keys)=>keys.map(t);
    const flow=[
      ['cash',headers('branch','unit','opening','adjustment','receipts','out','expected','counted','difference'),r.cash.map(c=>
        [branch(c.branch),c.currency,c.opening,c.adjustment,c.receipts,c.disbursements,c.expected,c.counted,c.stale?t('stale'):c.difference]),'receiptsNote'],
      ['book',headers('unit','revenue','costs','result'),book.map(b=>[b.currency,b.revenue,b.costs,b.net])],
      ['loads',headers('count','incomplete','unit','revenue','linked','margin'),
        [[loads.closed,loads.incomplete,'USD',loads.revenue,loads.linked_expenses,loads.closed&&!loads.incomplete?loads.net:null]],'financeNote'],
      ['flowBranch',headers('branch','carrierIn','carrierOut','labelsIn','labelsOut'),movements(r.inventory),'unitNote'],
      ...['carrier','sticker'].map(kind=>[kind,headers('place','incoming','outgoing','units','held','damaged'),
        r.inventory.filter(i=>i.kind===kind).map(i=>[branch(i.depot),i.incoming,i.outgoing,i.units,i.held,i.damaged]),kind==='carrier'?'unitNote':'']),
      ['trips',headers('metric','value'),[...pairs(['planned','delivered','delayed','returned','cancelled'],trips),
        [t('ratings'),ratings.count],[t('average'),ratings.average]]],
      ['activity',headers('staff','actions','scanned','reviews','counts','differences','delivered','delayed','returned'),
        r.staff.map(s=>[s.name,s.actions,s.scanned,s.reviews,s.counts,s.differences,s.deliveries,s.delays,s.returns]),'reviewNote'],
    ];
    const current=[
      ['debts',headers('branch','source','unit','total','older','undated'),r.dues.map(d=>
        [branch(d.branch),t(d.source),d.currency,d.total,d.older,d.undated])],
      ['loans',[t('branch'),t('count'),'USD','IQD','AED',t('undated')],r.loans.map(l=>[branch(l.side),l.n,l.usd,l.iqd,l.aed,l.undated])],
      ...(attention.branch_checks?[['checkBranch',headers('branch','missingUnits','extraUnits','checkOwner','checkMoney'),
        attention.branch_checks.map(x=>[branch(x.branch),x.missing_units,x.extra_units,x.ownership,x.requests]),'checkNote']]:[]),
      ['attention',headers('metric','count'),[...pairs(['unassigned','decisions','gaps','refunds','failed','cases','low'],attention),
        ...pairs(['missing','extra','late_load','late_shipment','wrong_owner','waiting'],attention.flags)]],
      ['backup',headers('status','date'),[[t(copyState(copy)),stamp(copy?.started_at)]]],
    ];
    return {flow,current};
  };
  const range=r=>r.totals.start===r.totals.through?r.totals.start:r.totals.start+' – '+r.totals.through;
  const heading=r=>t('range')+' '+bdi(range(r),'ltr');
  const stampLine=r=>t('at')+' '+bdi(stamp(r.checked_at),'ltr');
  // Keep numbers numeric. Protect all text cells, including staff display
  // names beginning with whitespace, formula operators or direction controls.
  const csvCell=value=>{
    if(typeof value==='number'&&Number.isFinite(value))return String(value);
    let s=String(value??'').replace(/[\u0000-\u001f\u007f\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g,' ');
    if(/^[\s\u200c\u200d]*[=+@-]/.test(s))s="'"+s;
    return '"'+s.replace(/"/g,'""')+'"';
  };
  const download=(r,copy)=>{
    const data=sections(r,copy);
    const lines=[[t('name'),t(r.period)],[t('range'),r.totals.start,r.totals.through],[t('at'),stamp(r.checked_at)]];
    for(const area of ['flow','current']){
      if(area==='current')lines.push([],[t('now')],[t('currentNote')]);
      for(const [name,columns,rows,note] of data[area]){
        lines.push([],[t(name)],columns,...(rows.length?rows:[[t('empty')]]));
        if(note)lines.push([t(note)]);
      }
    }
    const file=new Blob(['\ufeff',lines.map(line=>line.map(csvCell).join(',')).join('\r\n')+'\r\n'],{type:'text/csv;charset=utf-8'});
    const link=document.createElement('a');
    const url=URL.createObjectURL(file);
    link.href=url;link.download='Globall-'+r.totals.start+'-'+r.totals.through+'-'+lang()+'.csv';
    link.hidden=true;document.body.appendChild(link);link.click();link.remove();
    window.setTimeout(()=>URL.revokeObjectURL(url),60000);
  };
  function body(r,copy,print=false){
    const {flow,current}=sections(r,copy);
    const group=([name,fields,rows,note])=>{
      const content=table(fields,rows.map(row=>row.map(show)))+(note?info(t(note)):'');
      if(print)return '<section><h2>'+t(name)+'</h2>'+content+'</section>';
      const label=t(name);
      return '<details data-summary="'+name+'"'+(name==='cash'?' open':'')+'><summary>'+label+'</summary>'+content+'</details>';
    };
    return '<div class="gc-rp-stamp">'+heading(r)+'<br>'+stampLine(r)+'</div>'+
      flow.map(group).join('')+'<h3>'+t('now')+'</h3>'+info(t('currentNote'))+current.map(group).join('');
  }
  const printPage=(c,r,copy)=>{
    const paper=document.createElement('div');
    paper.id='gc-management-print';paper.translate=false;paper.lang=lang();paper.dir=c.dialog.dir;
    paper.setAttribute('aria-hidden','true');
    paper.innerHTML='<h1>Globall Cloud · '+t('name')+'</h1>'+body(r,copy,true);
    document.body.appendChild(paper);
    // An iPhone says that printing has ended while its print window is still open, and draws the page again
    // when the paper is changed there: the report stays in the page, unseen, until the page is touched.
    const clean=()=>{
      if(c.cleanup===clean)c.cleanup=null;
      removeEventListener('pointerdown',clean,true);removeEventListener('keydown',clean,true);
      paper.remove();document.body.classList.remove('gc-report-printing');
    };
    c.cleanup=clean;
    document.body.classList.add('gc-report-printing');
    try{window.print()}catch{clean()}
    setTimeout(()=>{
      if(c.cleanup!==clean)return;
      addEventListener('pointerdown',clean,true);addEventListener('keydown',clean,true);
    },600);
  };
  register('management',{
    name:()=>t('name'),allow:actor=>actor.role==='super_admin',tabs:['overview','finance'],
    async load(c,p){
      const query={period:p.period||'day',day:p.day||day()};
      const [data,copy]=await Promise.all([c.call('management_report',query),window.gcCargoKit.backup(c.owner.id).catch(()=>null)]);
      const r=data.report;
      if(r?.period!==query.period || r.day!==query.day || !r.totals?.through || !r.totals?.start ||
        !r.totals.loads || !r.attention?.flags || !r.trips || !r.ratings ||
        ![r.cash,r.dues,r.staff,r.inventory,r.totals.book,r.loans].every(Array.isArray))throw Error('incomplete');
      verifyReport(r);
      return {r,copy};
    },
    draw(c,{r,copy}){
      const loads=r.totals.loads;
      const units=kind=>r.inventory.filter(x=>x.kind===kind).reduce((n,x)=>n+x.units,0);
      const flags=r.attention.flags;
      const due=(flags.late_load||0)+(flags.late_shipment||0);
      return '<form class="gb-form" data-rp-filter>'+
        select(t('period'),'period',['day','month','year'].map(key=>[key,t(key)]),r.period)+
        field(t('date'),'day','date',r.day,'min="1900-01-01" max="'+day()+'" required')+
        '<button type="submit" class="gb-button gb-main">'+t('apply')+'</button></form>'+
        tools(btn(t('csv'),'data-rp-csv'),btn(t('pdf'),'data-rp-print'))+
        '<p data-rp-status role="status"></p>'+
        grid(card(t('net'),loads.closed&&!loads.incomplete?amount(loads.net,'USD'):'—',t('loads')+' '+amount(loads.closed)+
          (loads.incomplete?' · '+t('incomplete')+' '+amount(loads.incomplete):''),loads.incomplete?'gb-warn':''),
          card(t('carrier'),amount(units('carrier')),t('units')),card(t('sticker'),amount(units('sticker')),t('units')),
          card(t('delivered'),amount(r.trips.delivered),t('trips')),
          card(t('late'),amount(due),t('now'),due?'gb-warn':''),
          card(t('backup'),t(copyState(copy)),bdi(stamp(copy?.started_at),'ltr'),copyState(copy)==='verified'?'gb-good':'gb-warn'))+
        body(r,copy);
    },
    bind(c,{r,copy}){
      const filter=c.box.querySelector('[data-rp-filter]');
      const csv=c.box.querySelector('[data-rp-csv]'),print=c.box.querySelector('[data-rp-print]');
      const changed=()=>filter.elements.day.value!==r.day||filter.elements.period.value!==r.period;
      const check=()=>{
        csv.disabled=print.disabled=changed();
        c.box.querySelector('[data-rp-status]').textContent=changed()?t('change'):'';
      };
      filter.oninput=filter.onchange=check;
      queueMicrotask(check);
      filter.onsubmit=e=>{
        e.preventDefault();
        if(c.current()&&filter.reportValidity())c.go({period:filter.elements.period.value,day:filter.elements.day.value});
      };
      csv.onclick=()=>{if(c.current()&&!changed())download(r,copy)};
      print.onclick=()=>{if(c.current()&&!changed()){c.cleanup?.();printPage(c,r,copy)}};
    }
  });
})();
