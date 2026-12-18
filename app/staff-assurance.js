(() => {
  'use strict';
  const {actor,register,word,pick,bdi,amount,instant,card,grid,info,title,table,tools,btn}=window.GCTools;
  const t=word({
    name:['پاراستن و چاودێری','الحماية والمراقبة','Security and monitoring'],
    health:['پەیوەندیی سایت','اتصال الموقع','Website connection'],
    working:['بەردەستە','متاح','Available'],down:['پشتڕاست نەکرایەوە','تعذّر التحقق','Check failed'],
    enrolled:['هەژماری پارێزراو بە 2FA','حسابات محمية بخطوتين','Accounts using 2FA'],
    enrollment:['چالاککردنی 2FA بۆ هەژمارەکەم','تفعيل التحقق بخطوتين لحسابي','Set up 2FA for my account'],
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
    frequent:['لە ١٠ خولەکدا ٥ هەوڵی سەرنەکەوتوو لەم وێبگەڕەدا. هەژمار و ئاسایشی ئامێرەکە بپشکنە.','خمس محاولات فاشلة خلال عشر دقائق في هذا المتصفح. راجع الحساب وأمان الجهاز.','Five sign-in failures in ten minutes on this browser. Check your account and device.'],
    device:['هەوڵی سەرنەکەوتوو لەم وێبگەڕە لە ١٠ خولەکدا','محاولات فاشلة في هذا المتصفح خلال ١٠ دقائق','Failed sign-ins on this browser in 10 minutes'],
    notes:['کات بە کاتی هەولێرە. پشکنینی خۆکاری سایت هەر ١٥ خولەک و پاشەکەوتی خۆکار ٠٣:٢٣ دیاری کراون. هەوڵی دەستی بە جیا دەژمێردرێت. دۆخی GitHub دەکرێت تا ٥ خولەک دواکەوێت.',
      'بتوقيت أربيل. الفحص المجدول كل ١٥ دقيقة والنسخ اليومي ٠٣:٢٣. تُعرض المحاولة اليدوية بشكل منفصل. قد تتأخر بيانات GitHub خمس دقائق.',
      'Erbil time. Site checks are scheduled every 15 minutes and backups at 03:23. Manual attempts are separate. GitHub data can lag by five minutes.'],
    super_admin:['خاوەنکار','المالك','Owner'],admin:['بەڕێوەبەر','مدير','Administrator'],accountant:['ژمێریار','محاسب','Accountant'],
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
  const kind=role=>String(role||'').startsWith('warehouse')?t('warehouse'):t(role);
  const place=k=>t(k==='uae'?'dubai':k==='erbil'?'hawler':k||'all');
  async function ping(){
    try{const res=await fetch('/api/ready',{cache:'no-store',signal:AbortSignal.timeout(7500)});
      const status=await res.json();return res.ok&&status.ok===true&&status.status==='ready'}catch{return false}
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
        button.textContent=t('name')+(bad?' · '+t('warn'):'');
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
      const copy=r.copy,verified=copy?.enabled===true&&copy.state==='verified'&&!copy.setup_failed&&
        [copy.backup,copy.restore,copy.report].every(x=>x==='success');
      const counted=(key,v)=>card(t(key),amount(v),'',v===0?'':'gb-warn');
      return grid(card(t('health'),t(r.ready?'working':'down'),instant(r.checked_at),r.ready?'gb-good':'gb-warn'),
        card(t('enrolled'),bdi(good+' / '+r.staff.length,'ltr'),'',good===r.staff.length?'gb-good':'gb-warn'),
        card(t('manual'),t(verified?'verified':copy?.state==='running'?'running':'warn'),instant(copy?.started_at)+' '+historyLink(copy?.run_id),verified?'gb-good':'gb-warn'),
        history('scheduled',r.backup,36*60),history('schedule',r.domain,45),
        card(t('worker'),instant(r.worker),'',stale(r.worker,10)?'gb-warn':''),
        counted('payments',r.stalled_payments),counted('outbox',r.failed_notifications+r.stalled_notifications),
        card(t('device'),amount(failures().length),'',failures().length>=5?'gb-warn':''),counted('inactive',r.inactive_grants))+
        info(t('notes'))+title(t('access'))+
        (r.staff.some(x=>x.self&&!x.protected)?tools(btn(t('enrollment'),'data-mfa-own',true)):'')+
        table([t('staff'),t('role'),t('branch'),'2FA',t('signIn'),t('countRole'),t('grants')],r.staff.map(x=>[
          bdi(x.name),kind(x.role),place(x.branch),'<span class="gb-badge '+(x.protected?'gb-good':'gb-warn')+'">'+t(x.protected?'yes':'no')+'</span>',
          instant(x.last_login),amount(x.permissions),amount(x.grants)]));
    },
    bind(c){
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
