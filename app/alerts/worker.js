// Scope /app/alerts/ contains no pages. This worker only displays a fixed
// message and opens the authenticated inbox. Ignore all received content.
const locale=new URL(self.location.href).searchParams.get('lang');
const body={
  ckb:'نوێکارییەکت هەیە. پۆرتاڵەکەت بکەرەوە.',
  ar:'لديك تحديث جديد. افتح البوابة للاطلاع عليه.',
  en:'You have an update. Open your portal to view it.'
};
const lang=Object.hasOwn(body,locale)?locale:'ckb';
self.addEventListener('push',event=>{
  event.waitUntil(self.registration.showNotification('Globall Cloud',{
    body:body[lang],lang,dir:lang==='en'?'ltr':'rtl',tag:'gc-account-update',renotify:false
  }));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil(self.clients.openWindow(new URL('/#notifications',self.location.origin).href));
});
