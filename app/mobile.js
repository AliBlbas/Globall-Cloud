// A role is a navigation choice only. Each destination verifies its own session.
(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const languages = ['ckb','ar','en'];
  const words = {
    privacy: ['تایبەتمەندی','الخصوصية','Privacy'],
    deleteAccount: ['سڕینەوەی هەژمار','حذف الحساب','Account deletion'],
    hello: ['بەخێربێیت','أهلاً بك','Welcome'],
    choose: ['بۆ چوونەژوورەوە بەشەکەت هەڵبژێرە.','اختر حسابك لتسجيل الدخول.','Choose where to sign in.'],
    sections: ['بەشەکان','الحسابات','Accounts'],
    language: ['زمان','اللغة','Language'],
    customer: ['کڕیار','العميل','Customer'],
    customerInfo: ['بارەکانم، وێنە و پسوولەکانم','شحناتي وصوري وإيصالاتي','My shipments, photos and receipts'],
    staff: ['ستاف','الموظفون','Staff'],
    staffInfo: ['کۆگا، سکان و بەڕێوەبردنی بار','المخزن والمسح وإدارة الشحنات','Warehouse, scanning and dispatch'],
    track: ['بەدواداچوونی بار بەبێ چوونەژوورەوە','تتبّع شحنة دون تسجيل الدخول','Track a shipment without signing in'],
    install: ['دامەزراندنی ئەپ','تثبيت التطبيق','Install app'],
    offline: ['پەیوەندیی ئینتەرنێت پچڕاوە. دوای گەڕانەوەی پەیوەندی، بەشەکەت هەڵبژێرە.','لا يوجد اتصال بالإنترنت. اختر حسابك بعد عودة الاتصال.','You’re offline. Choose your account when the connection returns.'],
    done: ['باشە','حسنًا','Got it'],
    ios: ['ئایفۆن و ئایپاد','آيفون وآيباد','iPhone and iPad'],
    android: ['ئەندرۆید','أندرويد','Android'],
    share: ['ئەم پەڕەیە لە Safari بکەرەوە و دوگمەی هاوبەشکردن (Share) دابگرە.','افتح هذه الصفحة في Safari واضغط على مشاركة (Share).','Open this page in Safari and tap Share.'],
    home: ['«Add to Home Screen» هەڵبژێرە. ئەگەر دیار نییە، لە «Edit Actions» زیادی بکە.','اختر «إضافة إلى الشاشة الرئيسية». إن لم يظهر الخيار، أضفه من «تعديل الإجراءات».','Select Add to Home Screen. If missing, add it in Edit Actions.'],
    add: ['ئەگەر «Open as Web App» دەرکەوت چالاکی بکە، پاشان «Add» دابگرە.','فعّل «فتح كتطبيق ويب» إذا ظهر، ثم اضغط على «إضافة».','Turn on Open as Web App if shown, then tap Add.'],
    menu: ['ئەم پەڕەیە لە Chrome بکەرەوە و لەسەر سێ خاڵەکە دابگرە.','افتح هذه الصفحة في Chrome واضغط على قائمة النقاط الثلاث.','Open this page in Chrome and tap the three-dot menu.'],
    confirm: ['«Add to Home screen» و پاشان «Install» یان «Add» هەڵبژێرە.','اختر «إضافة إلى الشاشة الرئيسية» ثم «تثبيت» أو «إضافة».','Choose Add to Home screen and select Install or Add.']
  };
  let lang = 'ckb', installPrompt, installed = false;
  const say = key => words[key][languages.indexOf(lang)];
  const standalone = matchMedia('(display-mode: standalone)');
  const isApple = /iPhone|iPod|iPad/.test(navigator.userAgent) ||
    (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
  const isAndroid = /android/i.test(navigator.userAgent);
  const install = byId('installButton'), dialog = byId('instructions');
  const toggleInstall = () => { install.hidden = installed || standalone.matches || navigator.standalone === true; };
  function online() {
    byId('network').textContent = say('offline');
    byId('network').hidden = navigator.onLine !== false;
  }
  function localize(next) {
    if (!languages.includes(next)) return;
    lang = next;
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'en' ? 'ltr' : 'rtl';
    byId('language').value = next;
    byId('language').setAttribute('aria-label',say('language'));
    document.querySelector('nav').setAttribute('aria-label',say('sections'));
    for (const el of document.querySelectorAll('[data-copy]')) el.textContent = say(el.dataset.copy);
    // Explicit intent also works when browser storage is disabled.
    byId('customerRoute').href = '/?gc_app='+lang+'#auth';
    byId('trackRoute').href = '/?gc_app='+lang+'#track';
    byId('staffRoute').href = '/staff?gc_app='+lang;
    byId('privacyRoute').href = '/app/privacy/#'+lang;
    byId('deleteRoute').href = '/app/delete/#'+lang;
    online();
  }
  function restore() {
    let saved;
    try { saved = localStorage.getItem('gc-site-language'); } catch { /* in-memory selection */ }
    localize(languages.includes(saved) ? saved : lang);
    toggleInstall();
  }
  function guide() {
    const steps = byId('steps');
    steps.replaceChildren();
    const group = (os, keys) => {
      const h = document.createElement('h3'), ol = document.createElement('ol');
      h.textContent = say(os);
      for (const key of keys) {
        const li = document.createElement('li');
        li.textContent = say(key);
        ol.append(li);
      }
      steps.append(h,ol);
    };
    if (!isAndroid) group('ios',['share','home','add']);
    if (!isApple) group('android',['menu','confirm']);
    if (dialog.showModal) dialog.showModal();
    else dialog.setAttribute('open','');
  }
  byId('language').addEventListener('change', event => {
    localize(event.target.value);
    try { localStorage.setItem('gc-site-language',lang); } catch { /* navigation still works */ }
  });
  document.querySelector('nav').addEventListener('click',event=>{
    if (event.target.closest('a') && navigator.onLine === false) {
      event.preventDefault();
      online();
    }
  });
  window.addEventListener('beforeinstallprompt',event=>{
    event.preventDefault();
    installPrompt = event;
    toggleInstall();
  });
  window.addEventListener('appinstalled',()=>{ installed = true; installPrompt = null; toggleInstall(); });
  install.addEventListener('click',async()=>{
    if (!installPrompt || isApple) return guide();
    const prompt = installPrompt;
    installPrompt = null;
    install.disabled = true;
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice?.outcome === 'accepted') { installed = true; toggleInstall(); }
    } catch { guide(); }
    finally { install.disabled = false; }
  });
  dialog.querySelector('form').addEventListener('submit',e=>{
    if (!dialog.close) { e.preventDefault(); dialog.removeAttribute('open'); }
  });
  standalone.addEventListener?.('change',toggleInstall);
  window.addEventListener('online',online);
  window.addEventListener('offline',online);
  window.addEventListener('pageshow',restore);
  restore();
})();
