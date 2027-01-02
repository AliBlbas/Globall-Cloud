// Alerts on this phone. The customer's one tap is the consent: the browser asks, this phone is
// registered for 90 days, and a first alert shows that it works. Nothing happens before the tap.
(() => {
  'use strict';
  const scope='/app/alerts/';
  // What this browser remembers: until when, and for which account, its alerts are on; and that the offer was closed.
  const NOTE='gc-alerts-on', CLOSED='gc-alerts-offer', LIMIT=5;
  const language=()=>window.GCLocale?.lang||'ckb';
  const labels={
    title:['ئاگاداریی مۆبایل','تنبيهات الهاتف','Phone alerts'],
    why:['کاتێک بارەکەت بەڕێدەکەوێت یان دەگات، مۆبایلەکەت ئاگادارت دەکاتەوە.','ينبّهك هاتفك عندما تغادر شحنتك وعندما تصل.','Your phone tells you when your load leaves and when it arrives.'],
    turnOn:['چالاککردن','تفعيل','Turn on'],
    terms:['لەم ئامێرەدا بۆ 90 ڕۆژ. هەر کاتێک بتەوێت دەیوەستێنیت.','على هذا الجهاز لمدة 90 يومًا، ويمكنك إيقافها متى شئت.','On this device for 90 days. Turn them off whenever you like.'],
    on:['چالاکە','مفعّلة','On'],
    until:['تا','حتى','Until'],
    turnOff:['وەستاندن','إيقاف','Turn off'],
    wait:['چاوەڕێ بکە…','انتظر…','Please wait…'],
    first:['ئاگادارییەکان چالاکن. هەواڵی بارەکەت لێرە پیشان دەدرێت.','التنبيهات مفعّلة. ستظهر أخبار شحنتك هنا.','Alerts are on. News about your load will show up here.'],
    done:['ئاگادارییەکان چالاک کران.','تم تفعيل التنبيهات.','Alerts are on.'],
    stopped:['ئاگادارییەکان وەستێنران.','تم إيقاف التنبيهات.','Alerts are off.'],
    asked:['مۆڵەت نەدرا. دووبارە هەوڵ بدەوە و «Allow» هەڵبژێرە.','لم يُمنح الإذن. حاول مجددًا واختر «السماح» (Allow).','Permission was not given. Try again and choose “Allow”.'],
    blocked:['وێبگەڕەکەت ڕێگە بە ئاگاداریی ئەم سایتە نادات. لە ڕێکخستنەکانی وێبگەڕەکەت ڕێگەی پێ بدە، پاشان ئەم لاپەڕەیە نوێ بکەرەوە.','متصفحك يحظر تنبيهات هذا الموقع. اسمح بها من إعدادات المتصفح ثم أعد تحميل الصفحة.','Your browser blocks alerts from this site. Allow them in the browser settings, then reload this page.'],
    blockedApp:['لە ڕێکخستنەکانی ئایفۆن، لە بەشی «Notifications»، ڕێگە بە Globall Cloud بدە.','اسمح لـ Globall Cloud بالتنبيهات من إعدادات iPhone، قسم «الإشعارات» (Notifications).','Allow Globall Cloud in the iPhone settings under “Notifications”.'],
    install:['لەسەر ئایفۆن، سەرەتا سایتەکە بخەرە سەر شاشەی سەرەکی:','على iPhone أضف الموقع أولًا إلى الشاشة الرئيسية:','On an iPhone, first put this site on your Home Screen:'],
    step1:['لە Safari، دوگمەی «Share» دابگرە.','في Safari اضغط زر المشاركة «Share».','In Safari, tap “Share”.'],
    step2:['«Add to Home Screen» هەڵبژێرە.','اختر «إضافة إلى الشاشة الرئيسية» (Add to Home Screen).','Choose “Add to Home Screen”.'],
    step3:['لەوێوە بیکەرەوە، بچۆ ژوورەوە و لێرەدا چالاکی بکە.','افتحه من هناك وسجّل الدخول ثم فعّل التنبيهات من هنا.','Open it from there, sign in, and turn alerts on here.'],
    unsupported:['ئەم وێبگەڕە ئاگاداریی نییە. سایتەکە لە Chrome بکەرەوە. لەسەر ئایفۆن iOS 16.4 یان نوێتر پێویستە.','هذا المتصفح لا يدعم التنبيهات. افتح الموقع في Chrome. على iPhone يلزم iOS 16.4 أو أحدث.','This browser has no alerts. Open the site in Chrome. An iPhone needs iOS 16.4 or newer.'],
    pause:['خزمەتگوزاریی ئاگاداری ئێستا کار ناکات. دواتر هەوڵ بدەوە.','خدمة التنبيهات متوقفة الآن. حاول لاحقًا.','The alert service is not running right now. Please try again later.'],
    error:['سەرکەوتوو نەبوو. ئینتەرنێتەکەت بپشکنە و دووبارە هەوڵ بدەوە.','تعذّر ذلك. تحقق من الاتصال وحاول مجددًا.','That did not work. Check your connection and try again.'],
    limit:['ئاگاداری لەسەر 5 ئامێر چالاکە. سەرەتا یەکێکیان بوەستێنە.','التنبيهات مفعّلة على 5 أجهزة. أوقف أحدها أولًا.','Alerts are on for 5 devices. Turn one of them off first.'],
    others:['ئامێرەکانی تر','أجهزة أخرى','Other devices'],since:['لە','منذ','Since'],
    ckb:['کوردی','الكردية','Kurdish'],ar:['عەرەبی','العربية','Arabic'],en:['ئینگلیزی','الإنجليزية','English'],
    offer:['مۆبایلەکەت ئاگادارت بکاتەوە؟','هل تريد تنبيهًا على هاتفك؟','Would you like an alert on your phone?'],
    offerWhy:['کاتێک بارەکەت بەڕێدەکەوێت یان دەگات.','عندما تغادر شحنتك وعندما تصل.','When your load leaves and when it arrives.'],
    how:['چۆن؟','كيف؟','See how'],hide:['شاردنەوە','إخفاء','Hide']
  };
  const t=key=>labels[key][{ar:1,en:2}[language()]||0];
  const known=key=>Object.hasOwn(labels,key)?t(key):'';
  const day=value=>Number.isFinite(Date.parse(value))?new Date(Date.parse(value)+10800000).toISOString().slice(0,10):'—';
  const icon=name=>'<svg aria-hidden="true"><use href="#i-'+name+'"/></svg>';
  const read=key=>{try{return localStorage.getItem(key)||''}catch{return ''}};
  const write=(key,value)=>{try{value?localStorage.setItem(key,value):localStorage.removeItem(key)}catch{}};

  /* What this phone can do, answered at once. The server confirms it when the settings open. */
  const iPhone=()=>/iPhone|iPad|iPod/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1;
  const inHand=()=>window.matchMedia('(pointer: coarse)').matches;
  const atHome=()=>navigator.standalone===true||window.matchMedia('(display-mode: standalone)').matches;
  const able=()=>window.isSecureContext&&!!navigator.serviceWorker?.register&&'PushManager' in window&&!!window.Notification?.requestPermission;
  function state(account){
    if(!able())return iPhone()&&!atHome()?'install':'unsupported';
    if(Notification.permission==='denied')return 'blocked';
    const [owner,until]=read(NOTE).split(' ');
    return Notification.permission==='granted'&&owner===account&&Date.parse(until)>Date.now()?'on':'off';
  }
  const remember=(account,until)=>write(NOTE,until?account+' '+until:'');

  /* This phone at its push service */
  const registration=async()=>{
    const reg=await navigator.serviceWorker?.getRegistration(scope);
    return reg?.scope===new URL(scope,location.origin).href?reg:null;
  };
  const subscription=async()=>await (await registration())?.pushManager?.getSubscription()||null;
  async function clear(){
    write(NOTE,'');
    await (await subscription().catch(()=>null))?.unsubscribe();
  }
  const keyBytes=text=>{
    if(!/^B[A-Za-z0-9_-]{86}$/.test(text))throw Error('pause');
    return Uint8Array.from(atob(text.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
  };
  // A newly registered worker in a separate scope cannot use the main
  // document's serviceWorker.ready. Wait for this registration alone.
  function activated(reg){
    if(reg.active?.state==='activated'&&!reg.installing&&!reg.waiting)return Promise.resolve();
    const worker=reg.installing||reg.waiting||reg.active;
    if(!worker)return Promise.reject(Error('error'));
    return new Promise((resolve,reject)=>{
      const complete=failed=>{clearTimeout(timer);worker.removeEventListener('statechange',change);failed?reject(Error('error')):resolve()};
      const change=()=>{if(worker.state==='activated'||worker.state==='redundant')complete(worker.state!=='activated')};
      const timer=setTimeout(()=>complete(true),12000);
      worker.addEventListener('statechange',change);change();
    });
  }
  async function subscribe(publicKey,lang){
    const applicationServerKey=keyBytes(publicKey);
    const old=await subscription();
    if(old&&!await old.unsubscribe())throw Error('error');
    const reg=await navigator.serviceWorker.register('/app/alerts/worker.js?lang='+lang,{scope,updateViaCache:'none'});
    if(reg.scope!==new URL(scope,location.origin).href)throw Error('error');
    await activated(reg);
    return reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey});
  }

  // Only a tap leads here. Resolves with the customer's phones, or fails with the key of a label.
  let enabling=null;
  const enable=link=>enabling??=register(link).finally(()=>{enabling=null});
  async function register({account,call,active}){
    // Safari asks only during the tap itself: nothing may be awaited before this line.
    if(await Notification.requestPermission()!=='granted')throw Error(Notification.permission==='denied'?'blocked':'asked');
    const present=()=>{if(!active())throw Error('left')};
    present();
    const lang=language(),before=await subscription().catch(()=>null);
    let {settings}=await call('push_status',{endpoint:before?.endpoint||null});
    present();
    let own=settings.devices.find(phone=>phone.local);
    if(!own){
      if(!settings.ready)throw Error('pause');
      if(settings.devices.length>=LIMIT)throw Error('limit');
      const sub=await subscribe(settings.publicKey,lang),key=crypto.randomUUID();
      try{
        present();
        ({settings}=await call('push_consent',{enable:true,key,consent:'device-v1',language:lang,endpoint:sub.endpoint,signer:settings.publicKey}));
        own=settings.devices.find(phone=>phone.id===key);
        if(!own)throw Error('error');
        present();
      }catch(error){
        await sub.unsubscribe().catch(()=>{});
        throw error;
      }
    }
    remember(account,own.expires);
    write(CLOSED,'');
    // The proof, on the lock screen's terms: no name, no code. The next real alert takes its place.
    await (await registration())?.showNotification('Globall Cloud',{body:t('first'),lang,dir:lang==='en'?'ltr':'rtl',tag:'gc-account-update'}).catch(()=>{});
    return settings;
  }
  const reason=error=>Object.hasOwn(labels,error?.message)?error.message:'error';

  /* The card in the settings */
  function card(root,link){
    let settings=null,busy=false,turn=0,message='',drawn='';
    const others=()=>(settings?.devices||[]).filter(phone=>!phone.local);
    function draw(){
      if(!link.active())return;
      const here=state(link.account),en=language()==='en';
      const note=here==='on'||here==='off'?settings&&!settings.ready?'pause':'':here;
      const held=root.contains(document.activeElement),open=root.querySelector('details')?.open;
      const until=settings?.devices.find(phone=>phone.local)?.expires||read(NOTE).split(' ')[1];
      root.lang=language();root.dir=en?'ltr':'rtl';
      const html='<header class="card-head"><h3>'+t('title')+'</h3>'+(here==='on'?'<span class="pill ok">'+t('on')+'</span>':'')+'</header>'+
        '<p>'+t('why')+'</p>'+
        (note==='install'?'<div class="alerts-note" data-alerts-note="install"><strong>'+t('install')+'</strong><ol><li>'+t('step1')+'</li><li>'+t('step2')+'</li><li>'+t('step3')+'</li></ol></div>'
          :note?'<p class="alerts-note" data-alerts-note="'+note+'">'+t(note==='blocked'&&iPhone()?'blockedApp':note)+'</p>':'')+
        (here==='on'?'<div class="alerts-row"><span>'+t('until')+' <bdi dir="ltr">'+day(until)+'</bdi></span><button type="button" class="btn" data-alerts-off>'+t(busy?'wait':'turnOff')+'</button></div>'
          :note?'':'<button type="button" class="btn primary block" data-alerts-on>'+t(busy?'wait':'turnOn')+'</button><p class="fine">'+t('terms')+'</p>')+
        '<p role="status" class="form-msg">'+(message?t(message):'')+'</p>'+
        (others().length?'<details'+(open?' open':'')+'><summary>'+t('others')+' <bdi dir="ltr">('+others().length+')</bdi></summary>'+
          others().map((phone,i)=>'<div class="alerts-row"><span>'+known(phone.language)+' · '+t('since')+' <bdi dir="ltr">'+day(phone.since)+'</bdi></span>'+
            '<button type="button" class="btn sm" data-alerts-stop="'+i+'">'+t('turnOff')+'</button></div>').join('')+'</details>':'');
      // An answer that changes nothing leaves the card alone: a tap is lost when its button is replaced under the finger.
      if(html===drawn&&root.firstChild)return;
      root.innerHTML=drawn=html;
      root.querySelector('[role=status]').classList.toggle('is-success',message==='done');
      if(held)(root.querySelector('[data-alerts-on],[data-alerts-off]')||root).focus({preventScroll:true});
    }
    function take(answer){
      // An answer without the list of phones is no answer: this line fails before anything is kept.
      const own=answer.devices.find(phone=>phone.local);
      settings=answer;
      if(own)remember(link.account,own.expires);
      else if(state(link.account)==='on')remember('','');
    }
    async function refresh(){
      if(!link.active()||busy)return;
      const mine=++turn;
      root.setAttribute('aria-busy','true');
      try{
        const sub=await subscription().catch(()=>null);
        const {settings:answer}=await link.call('push_status',{endpoint:sub?.endpoint||null});
        if(mine!==turn||!link.active())return;
        take(answer);draw();link.changed(settings);
      }catch{/* The card stays as this phone knows it. A tap asks the server again. */}
      finally{if(mine===turn)root.removeAttribute('aria-busy')}
    }
    async function run(work,success){
      if(busy||!link.active())return;
      ++turn;busy=true;message='';
      root.removeAttribute('aria-busy');
      const answer=work();
      draw();
      try{settings=await answer||settings;message=success}
      catch(error){message=reason(error);if(message==='blocked')message=''}
      busy=false;
      draw();
      if(link.active())link.changed(settings);
    }
    async function stop(phone){
      const endpoint=(await subscription().catch(()=>null))?.endpoint||null;
      if(phone)return (await link.call('push_consent',{enable:false,key:phone.id,endpoint})).settings;
      // This phone is silent from here on, whether or not the server can be told.
      const own=(await link.call('push_status',{endpoint}).catch(()=>null))?.settings.devices.find(row=>row.local);
      const answer=own&&await link.call('push_consent',{enable:false,key:own.id,endpoint}).catch(()=>null);
      await clear();
      return {...settings,...answer?.settings,devices:(answer?.settings.devices||others()).map(row=>({...row,local:false}))};
    }
    root.onclick=event=>{
      const button=event.target.closest('button');
      if(!button)return;
      if(button.dataset.alertsOn!==undefined)void run(()=>enable(link),'done');
      else if(button.dataset.alertsOff!==undefined)void run(()=>stop(),'stopped');
      else if(button.dataset.alertsStop)void run(()=>stop(others()[+button.dataset.alertsStop]),'stopped');
    };
    root.tabIndex=-1;
    draw();
    return {refresh,redraw:draw,phones:()=>settings?.devices.length||0,reset(){++turn;settings=null;root.onclick=null;root.replaceChildren()}};
  }

  /* One line on the home page of a phone or tablet, while a load is on its way */
  function offer(root,wanted,link){
    const here=state(link.account),show=wanted&&link.active()&&inHand()&&(here==='off'||here==='install')&&!read(CLOSED);
    root.hidden=!show;
    if(!show){root.replaceChildren();delete root.dataset.look;return}
    const look=here+' '+language();
    if(root.dataset.look===look)return;
    root.dataset.look=look;
    root.lang=language();root.dir=language()==='en'?'ltr':'rtl';
    root.innerHTML=icon('bell')+'<p><strong>'+t('offer')+'</strong><span>'+t('offerWhy')+'</span></p>'+
      '<button type="button" class="icon-btn ghost" data-offer-close aria-label="'+t('hide')+'">'+icon('close')+'</button>'+
      (here==='install'?'<a class="btn" href="#settings">'+t('how')+'</a>':'<button type="button" class="btn" data-offer-on>'+t('turnOn')+'</button>')+
      '<small role="status"></small>';
    let busy=false;
    root.onclick=async event=>{
      if(event.target.closest('[data-offer-close]')){write(CLOSED,'1');offer(root,false,link);link.changed(null,'');return}
      const button=event.target.closest('[data-offer-on]'),said=root.querySelector('small');
      if(!button||busy)return;
      busy=true;
      const answer=enable(link);
      button.textContent=t('wait');said.textContent='';
      try{
        const settings=await answer;
        offer(root,false,link);link.changed(settings,t('done'),'success');
      }catch(error){
        if(!link.active())return;
        busy=false;button.textContent=t('turnOn');
        const why=reason(error);
        if(why==='blocked'){offer(root,false,link);link.changed(null,t(iPhone()?'blockedApp':'blocked'),'error')}
        else said.textContent=t(why);
      }
    };
  }
  window.GCDeviceAlerts=Object.freeze({state,card,offer,clear});
})();
