// Loaded only when a signed-in customer opens a cargo line. No secret or waybill
// is written to URLs, browser storage, notifications, analytics or the clipboard.
(() => {
  'use strict';
  const words={
    empty:['هێشتا ژمارەی تراکینگ تۆمار نەکراوە.','لم يُسجل رقم تتبع بعد.','No tracking numbers recorded yet.'],
    more:['پارسێلی زیاتر','المزيد من الطرود','More parcels'],
    retry:['دووبارە هەوڵ بدەوە','أعد المحاولة','Try again'],
    stale:['زانیارییەکان نوێ نەبوونەوە. دووبارە بیپشکنە.','لم يتم تحديث التفاصيل. تحقّق منها مجددًا.','Details could not be refreshed. Check again.'],
    eta:['گەیشتنی پێشبینیکراو بۆ هەولێر','الوصول المتوقع إلى أربيل','Expected in Erbil'],
    estimated:['خەمڵاندن بەپێی ڕێگا','تقدير حسب المسار','Estimated from the route'],
    none:['هێشتا کاتی گەیشتن دیاری نەکراوە.','لم يتحدد موعد الوصول بعد.','Arrival date not yet available.'],
    late:['بەرواری پێشبینیکراو تێپەڕیوە. چاوەڕێی نوێکاریین.','تجاوزنا الموعد المتوقع. بانتظار تحديث.','The expected date has passed. Awaiting an update.'],
    registered:['وەرگیرا لە کۆگای نێرەر','الاستلام في مستودع الإرسال','Received at origin'],
    carton:['کارتۆن','الكرتون','Carton'],
    sealed:['کارتۆن داخرا','إغلاق الكرتون','Carton sealed'],
    loaded:['سکانی بارکردن','مسح التحميل','Loading scan'],
    sent:['نێردرا','الإرسال','Dispatched'],
    scanned:['سکانی هەولێر','المسح في أربيل','Scanned in Erbil'],
    arrived:['تەواوکردنی پشکنینی هەولێر','اكتمال الفحص في أربيل','Erbil checks completed'],
    delivered:['گەیەندرا','التسليم','Delivered'],
    confirmed:['وەرگرتن بە کۆد پشتڕاست کرایەوە','تأكيد الاستلام بالرمز','Receipt verified by code'],
    protect:['کۆدی وەرگرتن بۆ ئەم ڕیزە','رمز استلام لهذا الصف','Receipt code for this line'],
    replace:['کۆدی نوێ وەرگرە','إصدار رمز جديد','Get a new code'],
    notice:['تەنها لە کاتی وەرگرتنی ئەم کاڵایە کۆد بە گەیەنەر بدە. دوای چالاککردن، گەیاندن بەبێ کۆد تەواو نابێت تا خۆت هەڵیدەوەشێنیتەوە.','لا تعطِ الرمز للمندوب إلا عند استلام هذه البضاعة. بعد التفعيل، يتطلب التسليم رمزًا إلى أن تلغي الحماية بنفسك.','Share the code with the courier only when receiving these goods. Once enabled, delivery requires a code until you cancel protection.'],
    required:['پاراستن بە کۆد چالاکە. کۆدی نوێ کۆدەکەی پێشوو هەڵدەوەشێنێتەوە.','الحماية بالرمز مفعّلة. إصدار رمز جديد يلغي السابق.','Receipt protection is on. A new code replaces the previous one.'],
    cancel:['لابردنی پاراستن بە کۆد','إلغاء الحماية بالرمز','Remove code protection'],
    confirm:['پاراستن لاببرێت و گەیاندن بەبێ کۆد ڕێگەپێدراو بێت؟','إزالة الحماية والسماح بالتسليم دون رمز؟','Remove protection and allow delivery without a code?'],
    valid:['یەک جار، تا','لمرة واحدة حتى','Single use, until'],
    hide:['شاردنەوەی کۆد','إخفاء الرمز','Hide code'],
    limited:['داواکاریی زۆر نێردراوە. دواتر هەوڵ بدەوە.','طلبات كثيرة. حاول لاحقًا.','Too many requests. Try again later.'],
    refresh:['نوێکردنەوەی دۆخ','تحديث الحالة','Refresh status'],
  };
  const dts=(lang,time)=>new Intl.DateTimeFormat(({ar:'ar-IQ',en:'en-GB'})[lang]||'ckb-IQ',{
    timeZone:'Asia/Baghdad',year:'numeric',month:lang==='ckb'?'2-digit':'short',day:'numeric',...(time?{hour:'2-digit',minute:'2-digit',hourCycle:'h23'}:{})
  });
  function mount({host,item,call,active,esc,lang}){
    const t=k=>words[k][({ar:1,en:2})[lang]||0];
    const shortDate=dts(lang,false),longDate=dts(lang,true);
    const date=v=>{
      const day=typeof v==='string'&&v.length===10;
      const time=new Date(v);
      return v&&Number.isFinite(+time)?'<bdi>'+esc((day?shortDate:longDate).format(time))+'</bdi>':'';
    };
    const action=(name,key,main=false)=>'<button type="button" class="btn '+(main?'primary':'ghost')+'" data-jump="'+name+'">'+t(key)+'</button>';
    const event=(key,when)=>when?'<li><span>'+t(key)+'</span>'+date(when)+'</li>':'';
    const tag=v=>'<bdi dir="ltr">'+esc(v)+'</bdi>';
    const erbilDay=v=>new Date(+new Date(v)+10800000).toISOString().slice(0,10);
    // Goods that Erbil had to register, without the day the origin took them in, carry the day they arrived.
    const atOrigin=row=>row.received_on&&row.received_at&&row.received_on>=erbilDay(row.received_at)?'':row.received_on||row.registered_at;
    let snapshot, busy=false, closed=false, timer;
    const live=()=>!closed&&host.isConnected&&active();
    const clear=()=>{
      clearTimeout(timer);
      host.querySelector('[data-pin]')?.remove();
    };
    const lines=(s,rows)=>{
      let previous;
      return rows.map(row=>{
        let header='';
        if(row.carton && row.carton!==previous)header='<div class="gcj-group">'+t('carton')+' '+tag(row.carton)+'</div>';
        previous=row.carton;
        return header+'<details class="gcj-parcel"><summary>'+tag(row.tracking)+'<span><bdi>'+esc(row.item_type)+'</bdi></span></summary>'+
          '<ol>'+event('registered',atOrigin(row))+event('sealed',row.sealed_at)+
          event('loaded',row.loaded_at)+event('sent',s.shipped_at)+event('scanned',row.received_at)+
          (row.selected?event('arrived',s.arrived_at):'')+event('delivered',row.delivered_at)+'</ol></details>';
      }).join('');
    };
    const control=s=>{
      if(s.delivered_at)return '';
      if(!s.can_issue&&!s.protected)return '';
      return '<div class="gcj-check"><p>'+t('notice')+'</p>'+(s.protected?'<p><strong>'+t('required')+'</strong></p>':'')+
        '<div data-secret aria-live="polite"></div><div class="gcj-buttons">'+
        (s.can_issue?action('issue',s.protected?'replace':'protect',true):'')+
        (s.protected?action('cancel','cancel'):'')+'</div></div>';
    };
    const render=s=>{
      const today=erbilDay(Date.now());
      const eta=s.arrived_at||s.delivered_at?'':s.eta_day?
        '<p class="gcj-eta">'+t('eta')+' <strong>'+date(s.eta_day)+'</strong>'+
        (s.estimated?' · '+t('estimated'):'')+(today>s.eta_day?'<br>'+t('late'):'')+'</p>':'<p>'+t('none')+'</p>';
      host.innerHTML=eta+'<ol class="gcj-summary">'+event('sent',s.shipped_at)+event('arrived',s.arrived_at)+
        event('delivered',s.delivered_at)+event('confirmed',s.verified_at)+'</ol>'+
        control(s)+'<div data-rows>'+(s.rows.length?lines(s,s.rows):'<p>'+t('empty')+'</p>')+'</div>'+
        '<div class="gcj-buttons">'+(s.more?action('more','more'):'')+action('read','refresh')+'</div><div data-failure role="alert"></div>';
    };
    const run=async op=>{
      if(busy||!live())return;
      if(op==='cancel'&&!window.confirm(t('confirm')))return;
      busy=true;
      const started=Date.now();
      host.setAttribute('aria-busy','true');
      host.querySelectorAll('button').forEach(b=>b.disabled=true);
      host.querySelector('[data-failure]')?.replaceChildren();
      if(op!=='more')clear();
      try{
        if(op==='read'||op==='more'){
          const skip=op==='more'?snapshot.rows.length:0;
          const {journey:s}=await call('parcel_journey',{item,skip});
          if(!live())return;
          if(!s||s.item!==item||!Array.isArray(s.rows)||s.rows.length>40||s.more&&s.rows.length!==40)throw Error('missing');
          if(op==='more'){
            const target=host.querySelector('[data-rows]');
            target.insertAdjacentHTML('beforeend',lines(s,s.rows));
            snapshot.rows.push(...s.rows);snapshot.more=s.more;
            if(!s.more)host.querySelector('[data-jump="more"]')?.remove();
          }else{
            snapshot=s;
            render(s);
          }
        }else{
          const issue=op==='issue';
          const result=await call(issue?'receipt_code':'receipt_cancel',{item});
          if(!live())return;
          if(issue?!/^[0-9]{8}$/.test(result.pin)||result.lifetime!==600:result.cancelled!==true)throw Error('missing');
          snapshot.protected=issue;
          host.querySelector('.gcj-check').outerHTML=control(snapshot);
          if(issue&&!document.hidden){
            const secret=host.querySelector('[data-secret]');
            const ttl=Math.max(0,started+600000-Date.now());
            if(ttl && secret){
              secret.innerHTML='<div data-pin><strong dir="ltr" translate="no">'+esc(result.pin)+'</strong><span>'+t('valid')+
                ' '+date(result.expires_at)+'</span>'+action('hide','hide')+'</div>';
              timer=setTimeout(clear,ttl);
            }
          }
        }
      }catch(e){
        if(!live())return;
        if(!snapshot)host.innerHTML='<div data-failure role="alert"></div>';
        const bad=host.querySelector('[data-failure]');
        if(op==='issue'||op==='cancel')host.querySelector('.gcj-check')?.remove();
        bad.innerHTML='<p>'+t(e?.status===429?'limited':'stale')+'</p>'+action('read','retry');
      }finally{
        busy=false;
        if(live()){
          host.setAttribute('aria-busy','false');
          host.querySelectorAll('button').forEach(b=>b.disabled=false);
        }
      }
    };
    host.onclick=e=>{
      const op=e.target.closest('[data-jump]')?.dataset.jump;
      if(op==='hide')clear();
      else if(['read','more','issue','cancel'].includes(op))void run(op);
    };
    void run('read');
    return {clear,close:()=>{closed=true;clear();host.onclick=null;host.replaceChildren();}};
  }
  window.GCParcelJourney=Object.freeze({mount});
})();
