// The route list and stop order remain local until the planner submits.
// No background location access, automatic completion or financial posting.
(() => {
  'use strict';
  const {register,word,esc,bdi,amount,instant,tools,title,info,table,grid,card,field,select,btn,save}=window.GCTools;
  const t=word({
    name:['گەشت و گەیاندن','الرحلات والتسليم','Dispatch and handover'],
    active:['گەشتی کراوە','الرحلات المفتوحة','Open routes'],delayed:['دواکەوتوو','متأخر','Delayed'],
    plan:['گەشتی نوێ','رحلة جديدة','Plan a route'],times:['ماوەی گواستنەوە','مدة النقل','Transit times'],
    route:['ناوی گەشت','اسم الرحلة','Route name'],driver:['شۆفێر','السائق','Driver'],
    none:['هێشتا هەژماری چالاکی شۆفێر نییە.','لا يوجد حساب سائق نشط بعد.','No active driver accounts yet.'],
    chooseReady:['بارە ئامادەکان بە ڕیز هەڵبژێرە. بۆ هەر وەستانێک ناوی ناوچەکە بنووسە.','اختر الشحنات الجاهزة بالترتيب واكتب المنطقة لكل محطة.','Choose ready items in order and enter the area for each stop.'],
    onlyReady:['تەنها کاڵای گەیشتوو بە هەولێر و بارنامەی ئامادەی گەیاندن کە هێشتا نەسپێردراون.','تظهر فقط البضائع الواصلة إلى أربيل والشحنات الجاهزة للتوصيل التي لم تُسند بعد.','Only unassigned goods received in Erbil and shipments ready for delivery appear here.'],
    searchHint:['کۆدی GC، شار یان ژمارەی بار','رمز GC أو المدينة أو رقم الشحنة','GC code, city or shipment reference'],
    forwardCost:['کرێی گەیاندن لە ئۆفیسی هەولێرەوە لەسەر کڕیارە.','أجرة التوصيل من مكتب أربيل على الزبون.','The customer pays for delivery from the Erbil office.'],
    choice_changed:['داواکاریی کڕیار گۆڕاوە. بارەکە لە پلانەکە دەربکە و نوێی بکەرەوە.','تغيّر طلب الزبون. أزل الشحنة من الخطة وحدّثها.','The customer’s request changed. Remove the stop and refresh the plan.'],
    on_hold:['بە داوای کڕیار لە کۆگا هێڵدراوەتەوە.','محفوظة في المستودع بطلب الزبون.','Held at the customer’s request.'],
    pickup_only:['تەنها لە ئۆفیسی هەولێر وەردەگیرێت.','للاستلام من مكتب أربيل فقط.','Erbil office pickup only.'],
    add:['زیادکردن','إضافة','Add'],remove:['لە پلانەکە دەریبکە','إزالة من الخطة','Remove from plan'],
    up:['بەرەو سەرەوە','لأعلى','Move up'],down:['بەرەو خوارەوە','لأسفل','Move down'],
    destination:['ناوچەی گەیاندن','منطقة التسليم','Delivery area'],create:['سپاردن بە شۆفێر','إسناد للسائق','Assign to driver'],
    cargo:['کاڵای کۆگا','بضاعة المستودع','Warehouse goods'],shipment:['بارنامە','شحنة','Shipment'],
    stop:['وەستان','محطة','Stop'],stops:['وەستانەکان','المحطات','Stops'],pending:['ماوە','متبقٍ','Remaining'],
    open:['کردنەوە','فتح','Open'],assigned:['سپێردراو','مُسندة','Assigned'],out:['لە ڕێگای گەیاندن','قيد التوصيل','Out for delivery'],
    start:['دەستپێکردنی گەیاندن','بدء التوصيل','Start delivery'],resume:['بەردەوامبوون','استئناف','Resume'],
    delay:['تۆماری دواخستن','تسجيل تأخير','Record delay'],returned:['گەڕاوەتەوە','مرتجع','Returned'],
    return:['گەڕاندنەوە بۆ کۆگا','إرجاع إلى المستودع','Return to warehouse'],
    cancelled:['هەڵوەشاوەتەوە','ملغاة','Cancelled'],cancel:['هەڵوەشاندنەوەی سپاردن','إلغاء الإسناد','Cancel assignment'],
    delivered:['گەیەنراو','تم التسليم','Delivered'],handover:['پشتڕاستکردنەوەی گەیاندن','تأكيد التسليم','Confirm handover'],
    completed_elsewhere:['لە بەشێکی تر گەیەنراوە','تم التسليم في قسم آخر','Delivered in another section'],
    stale:['تۆمارە سەرەکییەکە گۆڕاوە. بەڕێوەبەر پێداچوونەوەی بۆ بکات.','تغيّر السجل الأصلي. يجب أن يراجعه المدير.','Source record changed. Ask a manager to review it.'],
    blocked:['پارسێل لە کۆگا چاوەڕوانی پشکنینە.','الطرد بانتظار الفحص في المستودع.','A parcel is awaiting warehouse inspection.'],
    receiptCode:['کۆدی وەرگرتن، ئەگەر کڕیار داوای کردووە','رمز الاستلام إذا طلبه العميل','Receipt code if requested by the customer'],
    boxes:['کارتۆن','كراتين','Cartons'],history:['مێژوو','السجل','History'],receiver:['ناوی وەرگر','اسم المستلم','Receiver name'],
    photo:['وێنەی کاڵا','صورة البضاعة','Photo of goods'],optional:['دڵخواز','اختياري','Optional'],
    sign:['واژووی وەرگر','توقيع المستلم','Receiver signature'],clear:['واژوو بسڕەوە','مسح التوقيع','Clear signature'],
    notice:['بە ڕەزامەندیی وەرگر واژوو وەربگرە. تەنها وێنەی کاڵاکە بگرە، کڕیار دەتوانێت وێنەی کاڵاکانی کۆگا ببینێت.','خذ التوقيع بموافقة المستلم. صوّر البضاعة فقط، فالعميل يستطيع رؤية صورة بضاعة المستودع.','Get consent for the signature. Photograph only the goods. The customer can see the warehouse delivery photo.'],
    proof:['وێنە یان واژوو پێویستە.','يجب تقديم صورة أو توقيع.','Provide a photo or signature.'],
    confirm:['کاڵا و کۆدی کڕیارم پشکنیوە و کاڵاکەم گەیاندووە','تحققت من البضاعة ورمز العميل وسلّمت البضاعة','I checked the goods and customer code and completed the handover'],
    position:['دوا شوێنی نێردراو','آخر موقع تمت مشاركته','Last shared location'],
    share:['شوێنی ئێستام یەک جار بنێرە','مشاركة موقعي الحالي مرة واحدة','Share current location once'],
    privacy:['تەنها ئەم گەشتە و بەڕێوەبەر شوێنەکە تا 24 کاتژمێر دەبینن. شوێن بەردەوام ناپشکنرێت.','يظهر آخر موقع لك وللمدير لمدة 24 ساعة. لا يوجد تتبّع مستمر.','You and managers can view the latest point for 24 hours. No continuous tracking.'],
    geo:['شوێن پشتڕاست نەکرایەوە. مۆڵەت و GPS بپشکنە.','تعذر التحقق من الموقع. راجع الإذن ونظام GPS.','Location unavailable. Check permission and GPS.'],
    rate_limit:['15 چرکە چاوەڕێ بکە.','انتظر 15 ثانية.','Wait 15 seconds.'],
    map:['کردنەوە لە OpenStreetMap','فتح في OpenStreetMap','Open in OpenStreetMap'],metres:['مەتر','متر','m'],
    cost:['خەرجیی گەشت','مصروف الرحلة','Route costs'],request:['داوای پەسەندکردن','طلب الموافقة','Request approval'],
    summary:['تەنها خەرجیی پەسەندکراو لە کۆی گشتییە.','يشمل المجموع المصاريف المعتمدة فقط.','Totals include approved expenses only.'],
    receipt:['ژمارەی پسوڵە','رقم الإيصال','Receipt reference'],description:['وردەکاری','التفاصيل','Description'],
    value:['بڕ','المبلغ','Amount'],currency:['دراو','العملة','Currency'],approved:['پەسەندکرا','مقبول','Approved'],
    rejected:['ڕەتکرایەوە','مرفوض','Declined'],waiting:['چاوەڕوانی پەسەندکردن','بانتظار الموافقة','Awaiting approval'],
    period_locked:['ماوەی دارایی داخراوە','الفترة المالية مغلقة','Financial period closed'],
    month:['30 ڕۆژ تا ئەم بەروارە، یان بەتاڵ بۆ هەموو','30 يومًا حتى هذا التاريخ، أو فارغ للكل','30 days ending on this date, blank for all'],
    timeNote:['تێکڕا لە ڕۆژی ناردن تا گەیشتنە. بارە نەگەیشتوو و بەروارە هەڵەکان لە تێکڕادا نین.','المتوسط من الإرسال حتى الوصول. تُستبعد الشحنات في الطريق والتواريخ غير الصحيحة.','Average time from dispatch to arrival excludes loads still travelling and invalid dates.'],
    origin:['سەرچاوە','المنشأ','Origin'],mode:['ڕێگا','الطريقة','Mode'],days:['تێکڕای ڕۆژ','متوسط الأيام','Average days'],
    air:['ئاسمانی','جوي','Air'],land:['زەمینی','بري','Land'],sea:['دەریایی','بحري','Sea'],
    arrived:['گەیشتوو','وصلت','Arrived'],travelling:['لە ڕێگا','في الطريق','In transit'],
    dates:['بەرواری هەڵە','تواريخ غير صالحة','Invalid dates'],later:['ڕۆژی گەشت هێشتا نەهاتووە','لم يحن يوم الرحلة بعد','Scheduled for a future day']
  });
  const tag=(k,v)=>'data-'+k+'="'+esc(v)+'"';
  const sheet=html=>'<section class="gb-sheet">'+html+'</section>';
  const form=(name,html)=>'<form class="gb-form" data-'+name+'>'+html+'</form>';
  const action=(name,label)=>btn(t(label||name),tag('action',name));
  const reference=x=>[t(x.kind),bdi(x.reference),bdi(x.gc_code),x.goods?bdi(x.goods):'',x.boxes==null?'':amount(x.boxes)+' '+t('boxes')].filter(Boolean).join(' · ');
  const active=s=>['assigned','out','delayed'].includes(s.status);
  const driverOptions=r=>r.drivers.map(x=>[x.id,x.name]);
  const nav=r=>tools(...['active','delayed','all',...(r.boss?['plan','times']:[])].map(tab=>btn(t(tab),tag('tab',tab)+(tab===r.tab?' aria-current="page"':''))));
  const pager=r=>tools(r.page?btn(t('prev'),tag('page',r.page-1)):'',r.more?btn(t('next'),tag('page',r.page+1)):'');
  const list=(c,r)=>nav(r)+form('filter',field(t('date'),'day','date',c.params.day)+(r.boss?select(t('driver'),'driver',[['',t('all')],...driverOptions(r)],c.params.driver):'')+save(t('search')))+
    (r.boss&&!r.drivers.length?info(t('none'),'gb-warn'):'')+
    (r.rows.length?r.rows.map(x=>sheet(title(bdi(x.route))+
      info([bdi(x.day),bdi(x.driver)].join(' · '))+grid(...['total','pending','delivered','delayed','returned','cancelled'].filter(k=>x[k]||k==='total').map(k=>card(t(k),amount(x[k]))))+
      btn(t('open'),tag('trip',x.id),true))).join(''):info(t('empty')))+pager(r);
  const times=(c,r)=>nav(r)+form('filter',field(t('month'),'day','date',c.params.day)+save(t('search')))+info(t('timeNote'))+
    table(['origin','mode','total','arrived','travelling','dates','days'].map(t),r.rows.map(x=>[t(x.origin),t(x.mode),amount(x.total),amount(x.arrived),amount(x.in_transit),amount(x.invalid),amount(x.days)]))+pager(r);

  let erbil;
  const locationName=x=>x.instruction||x.forward ? erbil?.cityText(x.destination)||x.destination : x.destination;
  function chosen(c){
    return c.draft.stops.map((x,i)=>sheet(title(amount(i+1)+' · '+reference(x))+
      (x.instruction ? info(bdi(locationName(x))+' · '+t('forwardCost'),'gb-good') :
        field(t('destination'),'location-'+i,'text',x.destination,'maxlength="120" required '+tag('dest',i)))+
      tools(i?btn(t('up'),tag('up',i)):'',i<c.draft.stops.length-1?btn(t('down'),tag('down',i)):'',btn(t('remove'),tag('remove',i))))).join('');
  }
  function plan(c,r){
    c.draft??={key:crypto.randomUUID(),route:'',day:r.today,driver:'',stops:[]};
    const d=c.draft;
    return nav(r)+info(t('onlyReady'))+(!r.drivers.length?info(t('none'),'gb-warn'):'')+
      form('filter',field(t('searchHint'),'search','search',c.params.search,'maxlength="100"')+save(t('search')))+
      (r.rows.length?r.rows.map((x,i)=>sheet(reference(x)+info(instant(x.ready_at))+
        (x.instruction?info(bdi(locationName(x))+' · '+t('forwardCost'),'gb-good'):'')+
        (r.drivers.length?btn(t('add'),tag('add',i)) :''))).join(''):info(t('empty')))+pager(r)+
      (r.drivers.length?sheet(title(t('stops'))+info(t('chooseReady'))+form('plan',
        field(t('route'),'route','text',d.route,'required minlength="2" maxlength="100"')+
        field(t('date'),'day','date',d.day,'required min="'+esc(r.today)+'" max="'+new Date(Date.parse(r.today)+90*86400000).toISOString().slice(0,10)+'"')+
        select(t('driver'),'driver',[['',t('choose')],...driverOptions(r)],d.driver,'required')+
        '<div class="gb-wide" data-chosen></div>'+save(t('create')))):'');
  }
  function cost(r){
    const approved=r.meta.costs.filter(x=>x.approved);
    return '<details class="gb-sheet"><summary>'+t('cost')+'</summary>'+info(t('summary'))+
      grid(...['USD','IQD'].map(cur=>card(t('total'),amount(approved.filter(x=>x.currency===cur).reduce((s,x)=>s+Math.round(Number(x.amount)*100),0)/100,cur))))+
      table([t('date'),t('description'),t('value'),t('status')],r.meta.costs.map(x=>[bdi(x.day),bdi(x.description),amount(x.amount,x.currency),t(x.approved==null?'waiting':x.approved?'approved':'rejected')]))+
      (r.meta.day<=r.today?form('cost',field(t('date'),'day','date',r.today,'min="'+esc(r.meta.day)+'" max="'+esc(r.today)+'" required')+
        field(t('description'),'description','text','','required minlength="2" maxlength="120"')+field(t('receipt'),'evidence','text','','required minlength="4" maxlength="300"')+
        select(t('currency'),'currency',[['IQD','IQD'],['USD','USD']])+field(t('value'),'amount','number','','step="1" min="1" required inputmode="decimal"')+save(t('request'))):'')+'</details>';
  }
  function locationPanel(r){
    const p=r.meta.position;
    const visible=p&&Number.isFinite(p.lat)&&Number.isFinite(p.lng);
    const canShare=!r.boss&&r.rows.some(s=>s.eligible&&['delayed','out'].includes(s.status));
    return (!visible&&!canShare)?'':sheet(title(t('position'))+
      (visible?info(instant(p.at)+' · '+bdi(p.lat+', '+p.lng,'ltr')+' · ± '+amount(Math.ceil(p.accuracy))+' '+t('metres'))+
        '<a class="gb-button" target="_blank" rel="noreferrer noopener" href="https://www.openstreetmap.org/?mlat='+p.lat+'&amp;mlon='+p.lng+'#map=16/'+p.lat+'/'+p.lng+'">'+t('map')+'</a>':'')+
      (canShare?info(t('privacy'))+form('gps',save(t('share'))):''));
  }
  const history=s=>s.events.length?title(t('history'))+s.events.map(e=>sheet('<strong>'+t(e.kind)+'</strong> · '+instant(e.at)+
    (e.reason?info(bdi(e.reason)):'')+(e.receiver?info(t('receiver')+' · '+bdi(e.receiver)):'')+
    ['photo','signature'].filter(k=>e[k]).map(k=>'<div>'+btn(t(k==='signature'?'sign':'photo'),tag('proof',e.id)+' '+tag('file',k))+'</div>').join(''))).join(''):'';
  function line(s){
    return title(t('stop')+' '+amount(s.position)+' · '+bdi(locationName(s)))+
      info(reference(s))+info(t(s.status),s.status==='delayed'?'gb-warn':s.status==='delivered'?'gb-good':'');
  }
  const label={cancelled:'cancel',returned:'return',delayed:'delay',delivered:'handover'};
  function stopPage(c,r,s){
    const hasStarted=s.status!=='assigned';
    const act=c.edit;
    let controls='';
    if(act){
      const pic=act==='delivered'||act==='returned',delivery=act==='delivered',required=delivery&&s.kind==='cargo';
      controls=title(t(label[act]||'start'))+form('event',
        (delivery?field(t('receiver'),'receiver','text','','required minlength="2" maxlength="100" autocomplete="off"'):
          act==='out'?'':field(t('reason'),'reason','text','','required minlength="3" maxlength="300"'))+
        (required?field(t('receiptCode'),'receipt_code','password','','dir="ltr" autocomplete="off" inputmode="numeric" maxlength="8"'):'')+
        (pic?field(t('photo')+(required?'':' · '+t('optional')),'photo','file','','accept="image/jpeg,image/png,image/webp,image/heic,image/heif" '+(required?'required':'')):'')+
        (delivery?'<div class="gb-wide">'+info(t('notice'))+(required?'':info(t('proof')))+
          '<label>'+t('sign')+' · '+t('optional')+'<canvas data-sign width="900" height="320" aria-label="'+esc(t('sign'))+'" style="background:white;width:100%;height:auto;touch-action:none;display:block;border:1px solid #637689;border-radius:8px"></canvas></label>'+
          tools(btn(t('clear'),'data-clear'))+'</div><div class="gb-wide">'+select(t('confirm'),'confirmed',[['',t('choose')],['yes',t('yes')]],'','required')+'</div>':'')+
        save(t(label[act]||'start'))+btn(t('back'),'data-abort'));
    }else if(active(s)){
      if(!s.eligible)controls+=info(t('stale'),'gb-warn');
      else if(r.meta.day>r.today)controls+=info(t('later'));
      else controls+=tools(
        !r.boss&&s.status!=='out'?action('out',hasStarted?'resume':'start'):'',
        !r.boss&&hasStarted?btn(t('handover'),tag('action','delivered'),true):'',
        s.status==='out'?action('delayed','delay'):'',hasStarted?action('returned','return'):'');
      if(r.boss)controls+=tools(action('cancelled','cancel'));
    }
    const contact=s.forward&&s.eligible&&active(s) ?
      info(bdi(s.forward.recipient)+' · '+bdi(s.forward.phone,'ltr'))+
      info(bdi(erbil?.cityText(s.forward.city)||s.forward.city)+' · '+bdi(s.forward.address))+
      info(t('forwardCost'),'gb-good') : '';
    return tools(btn(t('stops'),'data-stops'))+sheet(line(s)+contact+controls)+history(s);
  }
  function detail(c,r){
    const m=r.meta,s=r.rows.find(row=>row.id===c.focusStop);
    return title(bdi(m.route))+info(bdi(m.day)+' · '+bdi(m.driver))+
      (s?stopPage(c,r,s):tools(btn(t('back'),'data-back'))+locationPanel(r)+
        r.rows.map(row=>sheet(line(row)+btn(t('open'),tag('stop',row.id),active(row)))).join('')+(r.boss?cost(r):''));
  }

  function bindPlan(c,r){
    const box=c.box,f=box.querySelector('[data-plan]');
    if(!f)return;
    const draft=c.draft,chosenRows=f.querySelector('[data-chosen]');
    f.oninput=()=>{
      for(const k of ['day','route','driver'])draft[k]=f.elements.namedItem(k).value;
      for(const el of chosenRows.querySelectorAll('[data-dest]'))draft.stops[+el.dataset.dest].destination=el.value;
    };
    function paint(){
      chosenRows.innerHTML=chosen(c);
      f.querySelector('[type=submit]').disabled=!draft.stops.length;
      for(const b of box.querySelectorAll('button[data-add]')){
        const item=r.rows[+b.dataset.add];
        b.disabled=draft.stops.length>=40||draft.stops.some(x=>x.id===item.id&&x.kind===item.kind);
        b.onclick=()=>{if(!c.busy&&!b.disabled){draft.stops.push({...item,destination:item.destination||''});paint()}};
      }
      for(const key of ['remove','up','down'])for(const b of chosenRows.querySelectorAll('[data-'+key+']')){
        b.onclick=()=>{
          if(c.busy)return;
          const i=+b.dataset[key],[x]=draft.stops.splice(i,1);
          if(key!=='remove')draft.stops.splice(i+(key==='up'?-1:1),0,x);
          paint();
        };
      }
    }
    paint();
    c.form(f,data=>c.call('trip_plan',{key:draft.key,driver:data.driver,day:data.day,route:data.route,
      stops:draft.stops.map(s=>({id:s.id,kind:s.kind,code:s.gc_code,reference:s.reference,destination:s.destination,
        ...(s.instruction?{instruction:s.instruction}:{})}))}),
    response=>{c.draft=null;c.home={};c.go({tab:'detail',trip:response.saved},true)});
  }
  function signature(c,canvas){
    const strokes=c.ink??=[],ctx=canvas.getContext('2d');
    ctx.strokeStyle='#0b233d';ctx.lineCap='round';ctx.lineJoin='round';ctx.lineWidth=5;
    const paint=stroke=>{
      ctx.beginPath();
      for(const [i,p] of stroke.entries())i?ctx.lineTo(...p):ctx.moveTo(...p);
      ctx.stroke();
    };
    let pointer=null,stroke;
    const xy=e=>{
      const r=canvas.getBoundingClientRect();
      return [Math.round((e.clientX-r.left)*canvas.width/r.width),Math.round((e.clientY-r.top)*canvas.height/r.height)];
    };
    strokes.forEach(paint);
    canvas.onpointerdown=e=>{
      if(c.busy||pointer!==null)return;
      e.preventDefault();pointer=e.pointerId;canvas.setPointerCapture(pointer);
      stroke=[xy(e)];strokes.push(stroke);
    };
    canvas.onpointermove=e=>{
      if(c.busy||pointer!==e.pointerId)return;
      const last=stroke.at(-1),p=xy(e);stroke.push(p);paint([last,p]);
    };
    canvas.onpointerup=canvas.onlostpointercapture=canvas.onpointercancel=e=>{if(pointer===e.pointerId)pointer=null};
    c.box.querySelector('[data-clear]').onclick=()=>{pointer=null;strokes.length=0;ctx.clearRect(0,0,canvas.width,canvas.height)};
  }
  function bind(c,r){
    const box=c.box,q=s=>box.querySelector(s);
    const on=(sel,fn)=>{for(const b of box.querySelectorAll(sel))b.onclick=()=>{if(!c.busy&&c.current())fn(b)}};
    const focus=(stop,edit=null)=>{c.focusStop=stop;c.edit=edit;c.ink=[];c.signatureKey=crypto.randomUUID();c.draw(false)};
    on('[data-tab]',b=>c.go({tab:b.dataset.tab}));
    on('[data-page]',b=>c.go({...c.params,page:+b.dataset.page}));
    on('[data-trip]',b=>{c.home=c.params;c.focusStop=null;c.go({tab:'detail',trip:b.dataset.trip})});
    on('[data-back]',()=>c.go(c.home||{}));
    on('[data-stops]',()=>focus(null));
    on('button[data-stop]',b=>focus(b.dataset.stop));
    on('[data-action]',b=>focus(c.focusStop,b.dataset.action));
    on('[data-abort]',()=>focus(c.focusStop));
    const filter=q('form[data-filter]');
    if(filter)filter.onsubmit=e=>{e.preventDefault();c.go({tab:r.tab,...Object.fromEntries(new FormData(filter))})};
    if(r.tab==='plan')bindPlan(c,r);
    if(r.tab!=='detail')return;
    const trip=r.meta.id;
    const costForm=q('form[data-cost]');
    if(costForm){
      costForm.oninput=()=>{
        const unit=costForm.elements.currency.value==='IQD'?'1':'0.01';
        costForm.elements.amount.min=unit;costForm.elements.amount.step=unit;
      };
      c.form(costForm,(data,key)=>c.call('trip_event',{kind:'cost',trip,key,...data}));
    }
    c.form(q('form[data-gps]'),async(_,key)=>{
      if(!navigator.geolocation)throw Error('geo');
      const point=await new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,()=>reject(Error('geo')),
        {enableHighAccuracy:true,timeout:12000,maximumAge:0}));
      if(!c.current()||!point.coords||point.coords.accuracy>5000||!Number.isFinite(point.timestamp))throw Error('geo');
      return c.call('trip_event',{kind:'position',trip,key,share:true,lat:point.coords.latitude,lng:point.coords.longitude,
        accuracy:point.coords.accuracy,at:new Date(point.timestamp).toISOString()});
    });
    const s=r.rows.find(row=>row.id===c.focusStop);
    if(!s)return;
    for(const b of box.querySelectorAll('[data-proof]'))window.GCProof.show(c,b,'trip_proof',{trip,event:b.dataset.proof,file:b.dataset.file});
    const canvas=q('canvas[data-sign]');
    if(canvas)signature(c,canvas);
    c.form(q('form[data-event]'),async(data,key)=>{
      const p={kind:c.edit,trip,key,stop:s.id,revision:s.revision};
      if(data.reason)p.reason=data.reason;
      if(data.photo?.size)p.photo=await window.GCProof.photo(data.photo);
      if(p.kind==='delivered'){
        p.confirmed=data.confirmed==='yes';p.receiver=data.receiver;
        if(data.receipt_code){
          p.receipt_code=data.receipt_code.trim().replace(/[۰-۹٠-٩]/g,k=>String(k.charCodeAt(0)&15));
          q('[name="receipt_code"]').value='';
        }
        if(c.ink?.some(points=>points.some(([x,y])=>Math.hypot(x-points[0][0],y-points[0][1])>8))){
          p.signature=window.GCProof.encode(canvas);p.signature_key=c.signatureKey;
        }
        if(!p.photo&&(!p.signature||s.kind==='cargo'))throw Error('proof');
      }
      return c.call('trip_event',p);
    },()=>{c.edit=null;c.ink=[];c.go(c.params,true)});
  }
  register('dispatch',{
    tabs:['overview','loads-erbil','alerts','shipments'],name:()=>t('name'),
    allow:a=>['admin','super_admin','driver','delivery'].includes(a.role),
    target:root=>root.querySelector('.gc-live-wh-hero-actions,.section-head .actions,.gl-ops,[data-head-actions]'),
    error:code=>['geo','blocked','proof','period_locked','rate_limit','choice_changed','on_hold','pickup_only'].includes(code)?t(code):window.GCProof.error(code),
    async load(c,p){
      c.edit=null;c.ink=[];
      if(p.tab!=='detail')c.focusStop=null;
      if(p.tab==='plan'||p.tab==='detail'){
        erbil=await import('/app/erbil-choices.js?v=20261221-delivery-1');
        if(p.search)p={...p,search:erbil.cityValue(p.search)};
      }
      if(p.tab==='detail'&&p.workStop){
        const {workStop,...request}=p;
        const reply=await c.call('trips',request);
        if(reply.tab!=='detail'||reply.meta?.id!==p.trip||!reply.rows.some(s=>s.id===workStop))throw Error('unavailable');
        c.focusStop=workStop;
        c.signatureKey=crypto.randomUUID();
        // A deliberate return to the route list must not reopen this stop.
        c.params=request;
        return reply;
      }
      return c.call('trips',p);
    },
    draw:(c,r)=>r.tab==='detail'?detail(c,r):r.tab==='times'?times(c,r):r.tab==='plan'?plan(c,r):list(c,r),
    bind
  });
})();
