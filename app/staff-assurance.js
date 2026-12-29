(() => {
  'use strict';
  const {actor,register,word,pick,bdi,amount,instant,card,grid,info,title,table,tools,btn}=window.GCTools;
  const t=word({
    name:['پاراستن و چاودێری','الحماية والمراقبة','Security and monitoring'],
    age:['تەمەنی کۆپیی گەڕێندراوە','عمر النسخة المستعادة','Age of restore-tested copy'],
    drill:['ماوەی تاقیکردنەوە','مدة الاختبار','Restore test duration'],
    hour:['کاتژمێر','ساعة','hr'], mins:['خولەک','دقيقة','min'], secs:['چرکە','ثانية','sec'],
    health:['پەیوەندیی سایت','اتصال الموقع','Website connection'],
    working:['بەردەستە','متاح','Available'],down:['پشتڕاست نەکرایەوە','تعذّر التحقق','Check failed'],
    enrolled:['هەژماری پارێزراو بە 2FA','حسابات محمية بخطوتين','Accounts using 2FA'],
    enrollment:['چالاککردنی 2FA بۆ هەژمارەکەم','تفعيل التحقق بخطوتين لحسابي','Set up 2FA for my account'],
    mfaGuide:['کۆپیکردنی ڕێنمایی 2FA','نسخ تعليمات التحقق بخطوتين','Copy 2FA instructions'],
    mfaCopied:['ڕێنماییەکان کۆپی کران. هیچ نامەیەک نەنێردرا.','نُسخت التعليمات. لم تُرسَل أي رسالة.','Instructions copied. No message was sent.'],
    mfaManual:['دەقەکە هەڵبژێرە و کۆپی بکە.','حدّد النص وانسخه.','Select the text and copy it.'],
    mfaSteps:[
      'بە هەژماری خۆت بچۆ ژوورەوە. لە ڕێکخستنەکان «پشتڕاستکردنەوەی 2FA» هەڵبژێرە. بە ئەپی Authenticator کۆدی QR بسکێنە یان کلیلی ڕێکخستن بنووسە. کۆدی 6 ژمارەیی لە سایتەکە بنووسە و پشتڕاستی بکەرەوە. وێنەی QR، کلیل و کۆدی کاتی بۆ کەس مەنێرە.',
      'سجّل الدخول بحسابك. اختر «التحقق بخطوتين» من الإعدادات. امسح رمز QR بتطبيق المصادقة أو أدخل مفتاح الإعداد فيه. أدخل الرمز المكوّن من 6 أرقام في الموقع وأكّد التفعيل. لا تشارك رمز QR أو المفتاح أو الرمز المؤقت مع أي شخص.',
      'Sign in to your own account. In Settings, choose Two-factor authentication. Scan the QR code with your authenticator app or enter the setup key there. Confirm the six-digit code on the site. Never share the QR code, setup key or temporary code.'
    ],
    schedule:['دوایین پشکنینی خۆکاری سایت','آخر فحص تلقائي للموقع','Last scheduled site check'],
    scheduled:['دوایین پاشەکەوتی خۆکار','آخر نسخ احتياطي تلقائي','Last scheduled backup'],
    manual:['دوایین هەوڵی پاشەکەوت','أحدث محاولة للنسخ الاحتياطي','Latest backup attempt'],
    worker:['پشکنینی خزمەتگوزاریی ناردن','فحص عامل الإشعارات','Notification worker'],
    outbox:['پەیامی شکستخواردوو یان وەستاو','رسائل فاشلة أو متوقفة','Failed or stalled messages'],
    payments:['پارەدان لە چاوەڕوانیدا بۆ زیاتر لە ڕۆژێک','دفعات معلّقة لأكثر من يوم','Payments pending over a day'],
    access:['پێداچوونەوەی دەسەڵات','مراجعة الصلاحيات','Access review'],
    role:['ڕۆڵ','الدور','Role'],grants:['دەسەڵاتی تایبەت','الصلاحيات الإضافية','Additional grants'],
    countRole:['دەسەڵاتی تۆمارکراو','الأذونات المسجلة','Recorded permissions'],
    signIn:['دوایین چوونەژوورەوە','آخر دخول','Last sign-in'],inactive:['دەسەڵاتی ماوەی هەژماری ناچالاک','منح للحسابات المعطلة','Inactive accounts with outstanding grants'],
    stale:['دواکەوتووە','متأخر','Overdue'],failed:['سەرکەوتوو نەبوو','فشل','Failed'],running:['بەردەوامە','قيد التنفيذ','In progress'],
    passed:['سەرکەوتوو بوو','نجح','Passed'],verified:['گەڕاندنەوە پشتڕاست کرایەوە','تم التحقق من الاستعادة','Restore verified'],
    warn:['پێویستی بە پشکنینە','يحتاج إلى مراجعة','Check required'],
    frequent:['لە 10 خولەکدا 5 هەوڵی سەرنەکەوتوو لەم وێبگەڕەدا. هەژمار و ئاسایشی ئامێرەکە بپشکنە.','خمس محاولات فاشلة خلال عشر دقائق في هذا المتصفح. راجع الحساب وأمان الجهاز.','Five sign-in failures in ten minutes on this browser. Check your account and device.'],
    device:['هەوڵی سەرنەکەوتوو لەم وێبگەڕە لە 10 خولەکدا','محاولات فاشلة في هذا المتصفح خلال 10 دقائق','Failed sign-ins on this browser in 10 minutes'],
    notes:['کات بە کاتی هەولێرە. پشکنینی خۆکاری سایت هەر 15 خولەک و پاشەکەوتی خۆکار 03:23 دیاری کراون. هەوڵی دەستی بە جیا دەژمێردرێت. دۆخی GitHub دەکرێت تا 5 خولەک دواکەوێت.',
      'بتوقيت أربيل. الفحص المجدول كل 15 دقيقة والنسخ اليومي 03:23. تُعرض المحاولة اليدوية بشكل منفصل. قد تتأخر بيانات GitHub خمس دقائق.',
      'Erbil time. Site checks are scheduled every 15 minutes and backups at 03:23. Manual attempts are separate. GitHub data can lag by five minutes.'],
    due:['پاشەکەوتی ئەم نۆرەیە چاوەڕێ دەکرێت','بانتظار النسخ المجدول','Awaiting scheduled run'],
    delayed:['سەرکەوتوو بوو بە دواکەوتن','نجح بعد تأخير','Passed after delay'],
    pendingMfa:['هەژماری بێ 2FA','حسابات بلا تحقق بخطوتين','Accounts without 2FA'],
    urgent:['بەڕێوەبەری بێ 2FA','مسؤولون بلا تحقق بخطوتين','Admins without 2FA'],
    timing:['پاش دوو کاتژمێر دواکەوتن دیاری دەکرێت.','يظهر التأخير بعد ساعتين من الموعد.','Delays are flagged two hours after the scheduled time.'],
    super_admin:['سوپەر ئەدمین','المشرف العام','Super admin'],admin:['بەڕێوەبەر','مدير','Administrator'],accountant:['ژمێریار','محاسب','Accountant'],
    finance:['دارایی','المالية','Finance'],warehouse:['کۆگا','المخزن','Warehouse'],operations:['کارگێڕی','العمليات','Operations'],driver:['شۆفێر','سائق','Driver'],
    delivery:['گەیاندن','التوصيل','Delivery'],checkDetails:['وردەکاریی پشکنین','تفاصيل الفحص','View check']
  });
  const memKey='gc-staff-rejected-v1';
  let memory=[];
  function failures(){
    try{const data=JSON.parse(localStorage.getItem(memKey)||'[]');if(Array.isArray(data))memory=data}catch{}
    return memory.filter(x=>Number.isFinite(x)&&x<=Date.now()&&x>Date.now()-600000).slice(-19);
  }
  // Record timestamps only, never email, password, OTP or API responses.
  window.gcRejectedSignIn=()=>{
    memory=[...failures(),Date.now()];
    try{localStorage.setItem(memKey,JSON.stringify(memory))}catch{}
    return memory.length>=5?t('frequent'):'';
  };
  function historyLink(id){
    return Number.isSafeInteger(id)&&id>0?'<a target="_blank" rel="noopener noreferrer" href="https://github.com/AliBlbas/Globall-Cloud/actions/runs/'+id+'">'+t('checkDetails')+'</a>':'';
  }
  const stale=(date,min)=>!Number.isFinite(Date.parse(date))||Date.now()-Date.parse(date)>min*60000||Date.parse(date)>Date.now()+300000;
  function history(label,data,limit){
    const last=data?.last;
    const state=last?.state==='failed'?'failed':last&&stale(last.at,limit)?'stale':last?.state;
    return card(t(label),t(['running','failed','passed','stale'].includes(state)?state:'unknown'),
      instant(last?.at)+' '+historyLink(last?.id),state==='passed'?'gb-good':state==='running'?'':'gb-warn');
  }
  // Match the last expected UTC slot in backup.yml. Use the server's
  // timestamp so an incorrect device clock cannot hide a missed schedule.
  function daily(r){
    const ms=60000,day=1440*ms,grace=120*ms;
    const now=Date.parse(r.checked_at),last=r.backup?.last,when=Date.parse(last?.at);
    const slot=Math.floor((now-23*ms)/day)*day+23*ms;
    let state='unknown';
    if(Number.isFinite(now)&&r.backup&&(!last||(Number.isFinite(when)&&when<=now+5*ms))){
      if(last?.state==='failed')state='failed';
      else if(!last||when<slot)state=now>=slot+grace||when<slot-day?'stale':'due';
      else if(last.state==='running')state=now-when>=grace?'stale':'running';
      else if(last.state==='passed')state=when>=slot+grace?'delayed':'passed';
    }
    const detail=instant(last?.at)+' '+historyLink(last?.id);
    return card(t('scheduled'),t(state),detail,state==='passed'?'gb-good':['due','running'].includes(state)?'':'gb-warn');
  }
  const isAdmin=x=>['super_admin','admin'].includes(x.role);
  const priority=x=>(x.protected===true?2:0)+(isAdmin(x)?0:1);
  const kind=role=>String(role||'').startsWith('warehouse')?t('warehouse'):t(role);
  const place=k=>t(k==='uae'?'dubai':k==='erbil'?'hawler':k||'all');
  async function ping(){
    try{return (await window.gcStaffReadiness()).ok===true}catch{return false}
  }
  let timer=0,lastWarning=false,latest;
  const owner=x=>x?.role==='super_admin';
  function mounted(button,identity,tab){
    if(tab!=='overview')return;
    clearTimeout(timer);
    const live=()=>identity===actor()&&button.isConnected&&owner(identity)&&!!document.getElementById('logoutBtn');
    const run=async()=>{
      if(!live())return;
      if(!document.hidden){
        const ok=await ping();
        if(!live())return;
        if(!latest||latest.person!==identity||Date.now()-latest.time>300000){
          const data=await window.gcCargoKit?.backup(identity.id).catch(()=>null);
          if(!live())return;
          latest={time:Date.now(),person:identity,bad:data?.state==='failed'||data?.state==='stale'||data?.enabled===false};
        }
        const bad=!ok||latest.bad||failures().length>=5;
        button.classList.toggle('gb-attention',bad);
        // Safari gives no click when the pressed words are replaced: they change inside the same text node.
        button.firstChild.data=t('name')+(bad?' · '+t('warn'):'');
        if(bad&&!lastWarning)window.gcCargoKit?.toast(!ok?t('down'):latest.bad?t('manual')+' · '+t('warn'):t('frequent'),'bad');
        lastWarning=bad;
      }
      if(live())timer=setTimeout(run,60000);
    };
    void run();
  }
  register('assurance',{name:()=>t('name'),allow:owner,tabs:['overview','settings'],mounted,
    async load(c){
      const [result,ready,copy]=await Promise.all([c.call('assurance'),ping(),window.gcCargoKit.backup(c.owner.id).catch(()=>null)]);
      if(!Array.isArray(result.staff)||!result.staff.some(x=>x.self))throw Error();
      return {...result,ready,copy};
    },
    draw(c,r){
      const good=r.staff.filter(x=>x.protected===true).length;
      const guide=r.staff.some(x=>isAdmin(x)&&x.self===false&&x.protected===false);
      const staff=r.staff.slice().sort((a,b)=>priority(a)-priority(b));
      const copy=r.copy,verified=copy?.enabled===true&&copy.state==='verified'&&!copy.setup_failed&&
        [copy.backup,copy.restore,copy.report].every(x=>x==='success');
      const proof=copy?.restored_copy;
      const measured=proof && Number.isSafeInteger(proof.run_id) && proof.run_id>0 &&
        Number.isFinite(Date.parse(proof.backed_up_at)) && [proof.age_seconds,proof.restore_seconds].every(v=>Number.isSafeInteger(v)&&v>=0);
      const recovery=measured?card(t('age'),
        Math.floor(proof.age_seconds/3600)+' '+t('hour')+' · '+Math.floor(proof.age_seconds%3600/60)+' '+t('mins'),
        instant(proof.backed_up_at)+' · '+t('drill')+' '+Math.floor(proof.restore_seconds/60)+' '+t('mins')+
        ' '+proof.restore_seconds%60+' '+t('secs')+(proof.run_id!==copy.run_id?' '+historyLink(proof.run_id):''),
        proof.age_seconds>36*3600?'gb-warn':''):'';
      const counted=(key,v)=>card(t(key),amount(v),'',v===0?'':'gb-warn');
      return grid(card(t('health'),t(r.ready?'working':'down'),instant(r.checked_at),r.ready?'gb-good':'gb-warn'),
        card(t('enrolled'),bdi(good+' / '+r.staff.length,'ltr'),'',good===r.staff.length?'gb-good':'gb-warn'),
        card(t('manual'),t(verified?'verified':copy?.state==='running'?'running':'warn'),instant(copy?.started_at)+' '+historyLink(copy?.run_id),verified?'gb-good':'gb-warn'),
        recovery,daily(r),history('schedule',r.domain,45),
        card(t('worker'),instant(r.worker),'',stale(r.worker,10)?'gb-warn':''),
        counted('payments',r.stalled_payments),counted('outbox',r.failed_notifications+r.stalled_notifications),
        card(t('device'),amount(failures().length),'',failures().length>=5?'gb-warn':''),counted('inactive',r.inactive_grants))+
        info(t('notes')+' '+t('timing'))+title(t('access'))+
        grid(counted('urgent',staff.filter(x=>isAdmin(x)&&x.protected!==true).length),counted('pendingMfa',staff.length-good))+
        (r.staff.some(x=>x.self&&!x.protected)?tools(btn(t('enrollment'),'data-mfa-own',true)):'')+
        (guide?tools(btn(t('mfaGuide'),'data-mfa-guide'))+
          '<div role="status" data-mfa-result></div><textarea hidden readonly rows="6" class="field" data-mfa-text aria-label="'+t('mfaGuide')+'"></textarea>':'')+
        table([t('staff'),t('role'),t('branch'),'2FA',t('signIn'),t('countRole'),t('grants')],staff.map(x=>[
          bdi(x.name),kind(x.role),place(x.branch),'<span class="gb-badge '+(x.protected?'gb-good':'gb-warn')+'">'+t(x.protected?'yes':'no')+'</span>',
          instant(x.last_login),amount(x.permissions),amount(x.grants)]));
    },
    bind(c){
      const guide=c.box.querySelector('[data-mfa-guide]');
      if(guide)guide.onclick=async()=>{
        if(!c.current()||guide.disabled)return;
        // Only fixed instructions and the public settings route. Never copy
        // the current URL, sign-in data or any details about another account.
        const text=t('mfaSteps')+'\nhttps://globallcloud.com/staff?tab=settings#manageMfa';
        const status=c.box.querySelector('[data-mfa-result]'),field=c.box.querySelector('[data-mfa-text]');
        guide.disabled=true;
        field.hidden=true;
        status.textContent='';
        try{
          await navigator.clipboard.writeText(text);
          if(c.current()&&guide.isConnected)status.textContent=t('mfaCopied');
        }catch{
          if(!c.current()||!guide.isConnected)return;
          status.textContent=t('mfaManual');
          field.value=text;field.hidden=false;field.focus();field.select();
        }finally{guide.disabled=false}
      };
      const open=c.box.querySelector('[data-mfa-own]');
      if(open)open.onclick=()=>{
        c.dialog.close();
        if(c.owner!==actor())return;
        const jump=()=>{const btn=document.getElementById('manageMfa');if(btn&&c.owner===actor()){btn.focus();btn.click();return true}return false};
        if(jump())return;
        document.querySelector('.gc-side .nav-btn[data-tab="settings"]')?.click();
        const observer=new MutationObserver(()=>{if(c.owner!==actor()||jump())observer.disconnect()});
        observer.observe(document.getElementById('app'),{childList:true,subtree:true});
        setTimeout(()=>observer.disconnect(),4000);if(jump())observer.disconnect();
      };
    }
  });
})();

// Staff can inspect only their own sign-ins. A browser profile can have more
// than one session. These are Auth records, not a list of devices online.
(() => {
  'use strict';
  const {register,word,btn,title,card,grid,table,bdi,amount,instant,info,tools}=window.GCTools;
  const t=word({
    sessions:['ئامێرەکانم','أجهزتي','My devices'],
    current:['ئەم چوونەژوورەوەیە','الجلسة الحالية','This session'],
    more:['چوونەژوورەوەکانی تر','الجلسات الأخرى','Other sessions'],
    started:['چوونەژوورەوە','بدء الجلسة','Signed in'],
    checked:['دوا نوێبوونەوە','آخر تحديث','Last refresh'],
    browser:['وێبگەڕ و ئامێر','المتصفح والجهاز','Browser and device'],
    generic:['نادیار','غير معروف','Unknown'],
    only:['چوونەژوورەوەیەکی تری کراوە نییە.','لا توجد جلسات أخرى مفتوحة.','You have no other open sessions.'],
    about:['کات بە کاتی هەولێرە. یەک ئامێر دەکرێت چەند چوونەژوورەوەی هەبێت. دوا نوێبوونەوە بە مانای بەکارهێنانی ئێستا نییە.',
      'الأوقات بتوقيت أربيل. قد تظهر عدة جلسات للجهاز نفسه. لا يعني التحديث الأخير أن الجهاز متصل الآن.',
      'Erbil time. One device can have several sessions. The refresh time does not mean the device is online.'],
    limit:['تەنها 20 چوونەژوورەوەی نوێ پیشان دەدرێن.','تظهر أحدث 20 جلسة فقط.','Showing the current session and up to 19 others.'],
    revoke:['چوونەدەرەوە لە ئامێرەکانی تر','تسجيل الخروج من الأجهزة الأخرى','Sign out other devices'],
    confirm:['بەڵێ، لەوانی تر بچۆ دەرەوە','تأكيد الخروج من الأجهزة الأخرى','Confirm sign out of others'],
    verify:['تەنها ئەم چوونەژوورەوەیە دەمێنێتەوە. هەندێک داواکاریی پێشوو تا کۆتایی کاتی مۆڵەتەکە کار دەکات. ئەگەر ئامێرێکت نەناسییەوە، وشەی نهێنی بگۆڕە.',
      'ستبقى هذه الجلسة وحدها. قد تبقى بعض الطلبات صالحة إلى أن تنتهي صلاحية رموز الدخول. غيّر كلمة المرور إذا لم تتعرف على جهاز.',
      'Only this session will remain. Previously issued access tokens can still work until they expire. Change your password if a device looks unfamiliar.'],
    success:['چوونەژوورەوەکانی تر کۆتاییان پێهات. تۆ هەر لە ژوورەوەیت.','انتهت الجلسات الأخرى وبقيت هذه الجلسة.','Other sessions ended. You are still signed in.'],
    recheck:['ئەنجام پشتڕاست نەکرایەوە. لیستەکە نوێ بکەرەوە.','تعذر تأكيد النتيجة. حدّث القائمة.','Could not confirm the result. Refresh this list.'],
    cancelAction:['پاشگەزبوونەوە','إلغاء','Cancel']
  });
  const platforms={iphone:'iPhone',ipad:'iPad',android:'Android',windows:'Windows',mac:'Mac',linux:'Linux'};
  const browsers={edge:'Edge',chrome:'Chrome',safari:'Safari',firefox:'Firefox'};
  const label=(map,k)=>Object.hasOwn(map,k)?map[k]:t('generic');
  const display=row=>bdi(label(browsers,row.browser))+' · '+bdi(label(platforms,row.device));
  async function fetchList(c) {
    const client=window.gcSupabase;
    if(!c.current()||document.hidden)throw Error('expired');
    const {data:session,error:failed}=await client.auth.getSession();
    if(failed||session?.session?.user?.id!==c.owner.id||!c.current())throw Error('expired');
    const {data:d,error}=await client.rpc('gc_my_staff_sessions').abortSignal(AbortSignal.timeout(12000));
    if(error||!c.current()||client!==window.gcSupabase||document.hidden||
       !Number.isSafeInteger(d?.total)||d.total<1||!Array.isArray(d.sessions)||
       d.sessions.length!==Math.min(20,d.total)||!d.sessions.every((row,i)=>row?.current_session===(i===0)&&Number.isFinite(Date.parse(row.signed_in))))throw Error('expired');
    return d;
  }
  register('devices',{
    name:()=>t('sessions'),tabs:['settings'],allow:actor=>!!actor?.id,
    target:view=>view.querySelector('#manageMfa')?.parentElement,
    async load(c){
      c.dialog.dataset.private='';
      if(!c.watch){
        const ctrl=new AbortController();
        c.watch=ctrl;
        const clear=()=>{c.model=null;c.box.replaceChildren();c.dialog.close()};
        document.addEventListener('visibilitychange',()=>{if(document.hidden)clear()},{signal:ctrl.signal});
        window.addEventListener('pagehide',clear,{signal:ctrl.signal});
        c.dialog.addEventListener('close',()=>ctrl.abort(),{once:true});
      }
      c.confirming=false;
      return fetchList(c);
    },
    error:()=>t('recheck'),
    draw(c,d){
      const [me,...others]=d.sessions;
      return (c.ended&&d.total===1?info(t('success'),'gb-good'):'')+
        grid(card(t('current'),display(me),t('started')+' · '+instant(me.signed_in),'gb-good'),
             card(t('more'),amount(d.total-1),t('checked')+' · '+instant(d.checked_at)))+
        info(t('about'))+(others.length?title(t('more'))+(d.total>20?info(t('limit')):'')+
          (c.confirming?'<form data-end-others>'+info(t('verify'),'gb-warn')+tools(btn(t('cancelAction'),'data-stop'),
            '<button type="submit" class="gb-button gb-main">'+t('confirm')+'</button>')+
            '<span class="gb-wide" role="status" data-form-result></span></form>':tools(btn(t('revoke'),'data-confirm-others')))+
          table([t('browser'),t('started'),t('checked')],others.map(r=>[display(r),instant(r.signed_in),instant(r.refreshed)])):
          info(t('only'),'gb-good'));
    },
    bind(c,d){
      const set=value=>{if(c.busy||!c.current())return;c.confirming=value;c.draw();
        c.box.querySelector(value?'[data-stop]':'[data-confirm-others]')?.focus()};
      const ask=c.box.querySelector('[data-confirm-others]'),stop=c.box.querySelector('[data-stop]');
      if(ask)ask.onclick=()=>set(true);
      if(stop)stop.onclick=()=>set(false);
      c.form(c.box.querySelector('[data-end-others]'),async()=>{
        const client=window.gcSupabase;
        const live=await fetchList(c);
        if(!c.current()||document.hidden||!c.confirming||client!==window.gcSupabase||
           live.total!==d.total||live.sessions.some((row,i)=>row.signed_in!==d.sessions[i].signed_in||
             row.browser!==d.sessions[i].browser||row.device!==d.sessions[i].device))throw Error('conflict');
        const {error}=await client.auth.signOut({scope:'others'});
        if(error||!c.current())throw Error('unverified');
        const updated=await fetchList(c);
        if(updated.total!==1||live.sessions[0].signed_in!==updated.sessions[0].signed_in)throw Error('unverified');
        return updated;
      },updated=>{c.confirming=false;c.ended=true;c.model=updated;c.draw()});
    }
  });
})();
