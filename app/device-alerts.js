// In-app preferences and browser permission alone never enroll a device.
// The customer must choose this browser and explicitly request alerts.
(() => {
  'use strict';
  const scope='/app/alerts/';
  const language=()=>window.GCLocale?.lang||'ckb';
  const labels={
    heading:['ئاگاداریی ئامێر','إشعارات الجهاز','Device alerts'],
    notice:['بۆ نوێکاریی نەخوێندراوەی بار، ئاگادارییەکی گشتی لەسەر شاشە دەردەکەوێت. ناوی کڕیار یان ژمارەی بار لەخۆ ناگرێت.','يظهر تنبيه عام على الشاشة لتحديثات الشحن غير المقروءة دون اسم العميل أو رقم الشحنة.','A general alert appears on your screen for unread shipment updates. It omits customer names and shipment references.'],
    consent:['ڕازیم لەم ئامێرەدا بۆ ٩٠ ڕۆژ ئاگاداری وەربگرم. کاتی بێدەنگی بە کاتی هەولێرە.','أوافق على تلقي الإشعارات على هذا الجهاز لمدة ٩٠ يومًا. ساعات الهدوء بتوقيت أربيل.','I agree to receive alerts on this device for 90 days. Quiet hours use Erbil time.'],
    enable:['چالاککردن لەم ئامێرە','التفعيل على هذا الجهاز','Enable on this device'],
    active:['چالاکە','مفعّل','On'],off:['ناچالاکە','متوقف','Off'],
    local:['ئەم ئامێرە','هذا الجهاز','This device'],other:['ئامێرێکی تر','جهاز آخر','Another device'],
    stop:['وەستاندن','إيقاف','Turn off'],start:['لە','من','From'],until:['تا','حتى','Until'],
    unsupported:['ئەم وێبگەڕە ئاگاداریی ئامێر پشتگیری ناکات. لە ئایفۆن، سایتەکە لە Safari زیاد بکە بۆ شاشەی سەرەکی و لەوێ بیکەرەوە.','هذا المتصفح لا يدعم إشعارات الجهاز. على iPhone أضف الموقع إلى الشاشة الرئيسية من Safari ثم افتحه من هناك.','Device alerts are unavailable here. On iPhone, add this site to the Home Screen in Safari and open it there.'],
    channel:['سەرەتا ئاگاداریی ناو پۆرتاڵ چالاک و پاشەکەوت بکە.','فعّل إشعارات البوابة واحفظ الإعدادات أولًا.','Enable in-app notifications and save preferences first.'],
    denied:['مۆڵەتی ئاگاداری لە ڕێکخستنەکانی وێبگەڕ بپشکنە.','راجع إذن الإشعارات في إعدادات المتصفح.','Check notification permission in browser settings.'],
    pause:['خزمەتگوزاریی ئاگاداریی ئامێر ئێستا بەردەست نییە.','خدمة إشعارات الجهاز غير متاحة حاليًا.','Device alert service is currently unavailable.'],
    wait:['چاوەڕێ بکە…','انتظر…','Please wait…'],saved:['پاشەکەوت کرا','تم الحفظ','Saved'],
    error:['ڕێکخستنەکە پشتڕاست نەکرایەوە. نوێی بکەرەوە.','تعذر تأكيد الإعداد. حدّث الحالة.','Could not confirm the setting. Refresh its status.'],
    cap:['پێش زیادکردنی ئامێرێکی تر یەکێک بوەستێنە.','أوقف جهازًا قبل إضافة جهاز آخر.','Turn off one device before adding another.'],
    reload:['نوێکردنەوە','تحديث','Refresh'],en:['ئینگلیزی','الإنجليزية','English'],ar:['عەرەبی','العربية','Arabic'],ckb:['کوردی','الكردية','Kurdish']
  };
  const t=k=>Object.hasOwn(labels,k)?labels[k][{ar:1,en:2}[language()]||0]:'';
  const supported=()=>window.isSecureContext&&!!navigator.serviceWorker?.register&&'PushManager' in window&&!!window.Notification?.requestPermission;
  const day=value=>Number.isFinite(Date.parse(value))?new Date(Date.parse(value)+10800000).toISOString().slice(0,10):'—';
  const keyBytes=str=>{
    if(!/^B[A-Za-z0-9_-]{86}$/.test(str))throw Error();
    return Uint8Array.from(atob(str.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
  };
  const local=async()=>{
    const reg=await navigator.serviceWorker?.getRegistration(scope);
    if(reg?.scope!==new URL(scope,location.origin).href)return null;
    return await reg.pushManager?.getSubscription()||null;
  };
  async function clear(){
    const sub=await local().catch(()=>null);
    if(sub)await sub.unsubscribe();
  }
  // A newly registered worker in a separate scope cannot use the main
  // document's serviceWorker.ready. Wait for this registration alone.
  function activated(reg){
    if(reg.active?.state==='activated'&&!reg.installing&&!reg.waiting)return Promise.resolve();
    const worker=reg.installing||reg.waiting||reg.active;
    if(!worker)return Promise.reject(Error('unavailable'));
    return new Promise((resolve,reject)=>{
      const complete=failed=>{clearTimeout(timer);worker.removeEventListener('statechange',change);failed?reject(Error('unavailable')):resolve()};
      const change=()=>{if(worker.state==='activated'||worker.state==='redundant')complete(worker.state!=='activated')};
      const timer=setTimeout(()=>complete(true),12000);
      worker.addEventListener('statechange',change);change();
    });
  }
  async function enroll(lang,publicKey){
    const key=keyBytes(publicKey);
    if(Notification.permission!=='granted'&&await Notification.requestPermission()!=='granted')throw Error('denied');
    const previous=await local();
    if(previous&&!await previous.unsubscribe())throw Error('unavailable');
    const reg=await navigator.serviceWorker.register('/app/alerts/worker.js?lang='+lang,{scope,updateViaCache:'none'});
    if(reg.scope!==new URL(scope,location.origin).href)throw Error('unavailable');
    await activated(reg);
    return reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
  }
  function init(root,call,active){
    let settings,busy=false,version=0,message='';
    const devices=()=>Array.isArray(settings?.devices)?settings.devices:[];
    const here=()=>devices().find(x=>x.local);
    function redraw(){
      if(!active())return;
      const enrolled=here(),checked=root.elements.agree?.checked;
      const issue=!settings||!settings.ready?'pause':!supported()?'unsupported':Notification.permission==='denied'?'denied':
        !settings.channel?'channel':!enrolled&&devices().length>=5?'cap':'';
      root.hidden=false;root.dir=language()==='en'?'ltr':'rtl';root.lang=language();
      root.innerHTML='<header class="card-head"><h3>'+t('heading')+'</h3>'+(settings?'<span class="pill '+(enrolled&&!issue?'ok':'info')+'">'+t(enrolled&&!issue?'active':'off')+'</span>':'')+'</header>'+
        '<p class="fine">'+t('notice')+'</p>'+
        (issue?'<p data-push-reason class="fine">'+t(issue)+'</p>':'')+
        (issue||enrolled?'':'<label class="switch"><input name="agree" type="checkbox" required><span>'+t('consent')+'</span></label>'+
          '<button class="btn primary" type="submit">'+t('enable')+'</button>')+
        devices().map((x,i)=>'<div class="form"><strong>'+t(x.local?'local':'other')+' · '+t(x.language)+'</strong>'+
          '<p class="fine">'+t('start')+' <bdi dir="ltr">'+day(x.since)+'</bdi> '+t('until')+' <bdi dir="ltr">'+day(x.expires)+'</bdi></p>'+
          '<button type="button" class="btn danger-ghost" data-revoke="'+i+'">'+t('stop')+' · '+t(x.local?'local':'other')+'</button></div>').join('')+
        '<button class="btn ghost" type="button" data-refresh-alerts>'+t('reload')+'</button>'+
        '<p role="status" class="form-msg">'+t(busy?'wait':message)+'</p>';
      if(root.elements.agree)root.elements.agree.checked=!!checked;
      root.querySelector('[data-refresh-alerts]').onclick=()=>refresh(true);
      for(const button of root.querySelectorAll('[data-revoke]'))button.onclick=()=>change(devices()[+button.dataset.revoke]);
      for(const el of root.elements)el.disabled=busy;
    }
    async function refresh(force=false){
      if(!active()||busy||(!force&&root.elements.agree?.checked))return;
      const tick=++version;
      try{
        const sub=await local().catch(()=>null);
        if(!active()||tick!==version)return;
        const out=await call('push_status',{endpoint:sub?.endpoint||null});
        if(!active()||tick!==version)return;
        settings=out.settings;message='';
      }catch{
        if(!active()||tick!==version)return;
        settings=null;message='error';
      }
      redraw();
    }
    async function change(device){
      if(!active()||busy||!settings)return;
      if(!device&&(!root.elements.agree?.checked||!settings.ready||!settings.channel||here()))return;
      const tick=++version;
      busy=true;message='';redraw();
      let sub;
      try{
        const enable=!device,lang=language(),key=device?.id||crypto.randomUUID();
        if(enable)sub=await enroll(lang,settings.publicKey);
        if(!active()||tick!==version)throw Error('expired');
        const out=await call('push_consent',enable?
          {enable,key,consent:'device-v1',language:lang,endpoint:sub.endpoint,signer:settings.publicKey}:{enable,key});
        if(!Array.isArray(out.settings?.devices)||out.settings.devices.some(d=>d.id===key)!==enable)throw Error();
        settings=out.settings;
        if(device?.local)await clear().catch(()=>{});
        message='saved';
      }catch(error){
        if(sub&&(!active()||error?.status===400||error?.status===403||error?.status===409))await sub.unsubscribe().catch(()=>{});
        message=error?.message==='denied'?'denied':'error';
      }finally{
        busy=false;
        if(tick===version&&active())redraw();
      }
    }
    root.onsubmit=e=>{e.preventDefault();void change()};
    return {refresh,redraw,reset:()=>{++version;settings=null;root.hidden=true;root.replaceChildren()}};
  }
  window.GCDeviceAlerts=Object.freeze({init,clear});
})();
