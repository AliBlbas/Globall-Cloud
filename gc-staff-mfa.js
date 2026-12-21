// Loaded only on an explicit visit to staff account security. The enrollment
// image and manual key stay in the current dialog and never enter storage.
const messages = {
  title:['پشتڕاستکردنەوەی دوو هەنگاوی','التحقق بخطوتين','Two-factor authentication'],
  close:['داخستن','إغلاق','Close'],
  wait:['پشکنینی هەژمار…','جارٍ التحقق من الحساب…','Checking your account…'],
  why:['دوای وشەی نهێنی، کۆدێکی کاتی لە ئەپی پشتڕاستکردنەوە دەنووسیت.','بعد كلمة المرور، ستُدخل رمزاً مؤقتاً من تطبيق المصادقة.','After your password, enter a temporary code from your authenticator app.'],
  ready:['ئەپی پشتڕاستکردنەوە لە مۆبایلەکەت بکەرەوە. پێش دەستپێکردن دڵنیابە کە دەتوانیت ئەپەکە بگەڕێنیتەوە ئەگەر مۆبایلەکەت لەدەست دا.','افتح تطبيق المصادقة على هاتفك. تأكد أولاً من إمكانية استعادة التطبيق إذا فقدت الهاتف.','Open your authenticator app. Before starting, make sure you can recover the app if you lose your phone.'],
  confirm:['ئەپەکەم ئامادەیە و ڕێگای گەڕاندنەوەی دەزانم.','تطبيق المصادقة جاهز وأعرف طريقة استعادته.','I have the app and know how to recover it.'],
  begin:['دروستکردنی کۆدی QR','إنشاء رمز QR','Create setup QR code'],
  scan:['لە ئەپی پشتڕاستکردنەوە هەژمارێک زیاد بکە و ئەم کۆدە سکان بکە.','أضف حساباً في تطبيق المصادقة وامسح هذا الرمز.','Add an account in your authenticator app and scan this code.'],
  local:['تەنها ئەم مۆبایلەت لەبەردەستە؟ کلیلی ڕێکخستن بەکاربهێنە.','تستخدم هذا الهاتف فقط؟ استخدم مفتاح الإعداد.','Using just this phone? Use the setup key.'],
  copyHelp:['پەنجە لەسەر کلیلەکە ڕابگرە و کۆپی بکە. تەنها لە ئەپی پشتڕاستکردنەوە دایبنێ.','اضغط مطولاً على المفتاح وانسخه. الصقه في تطبيق المصادقة فقط.','Touch and hold the key to copy it. Paste it only in your authenticator.'],
  appHelp:['لە Google Authenticator دوگمەی + دابگرە و Enter a setup key هەڵبژێرە.','في Google Authenticator اضغط على + واختر Enter a setup key.','In Google Authenticator, tap + and choose Enter a setup key.'],
  keyHelp:['ناوەکە Globall Cloud بێت. کلیلەکە لە Your key دابنێ. Time based هەڵبژێرە و Add دابگرە.','سمِّ الحساب Globall Cloud. الصق المفتاح في Your key واختر Time based ثم Add.','Name it Globall Cloud. Paste into Your key, select Time based and tap Add.'],
  returnHelp:['بگەڕێوە و 6 ژمارەی نوێی ئەپەکە لێرە بنووسە.','عُد وأدخل هنا الرمز الجديد المكوّن من 6 أرقام.','Come back and enter the new six-digit code here.'],
  caution:['ئەم کۆد و کلیلە نهێنین. وێنەی شاشە مەگرە و بۆ کەس مەینێرە.','الرمز والمفتاح سرّيان. لا تلتقط صورة للشاشة ولا تشاركهما مع أحد.','Keep the code and key private. Do not take screenshots or share them.'],
  reveal:['پیشاندانی کلیلی ڕێکخستن','إظهار مفتاح الإعداد','Show setup key'],
  hide:['شاردنەوەی کلیل','إخفاء المفتاح','Hide key'],
  again:['پیشاندانی کۆدی QR','عرض رمز QR','Show QR code'],
  code:['6 ژمارەی ئەپی پشتڕاستکردنەوە','ستة أرقام من تطبيق المصادقة','Six digits from the authenticator app'],
  verify:['پشتڕاستکردنەوە و چالاککردن','تحقق وفعّل','Verify and enable'],
  cancel:['پاشگەزبوونەوە','إلغاء','Cancel'],
  retry:['دووبارە هەوڵدانەوە','إعادة المحاولة','Try again'],
  invalid:['کۆدێکی نوێی 6 ژمارەیی بنووسە. کاتی مۆبایلەکەت بپشکنە.','أدخل رمزاً جديداً من ستة أرقام وتحقق من ساعة الهاتف.','Enter a fresh six-digit code. Check your phone’s clock.'],
  failed:['دۆخەکە پشتڕاست نەکرایەوە. ئینتەرنێت بپشکنە و دووبارە هەوڵ بدەرەوە.','تعذر التحقق من الحالة. تحقق من الاتصال وحاول مجدداً.','Could not check the status. Check your connection and try again.'],
  expired:['کاتی ڕێکخستن تەواو بوو. بۆ دەستپێکردنەوە دووبارە هەوڵ بدەرەوە.','انتهت مهلة الإعداد. أعد المحاولة للبدء من جديد.','Setup timed out. Try again to start over.'],
  unavailable:['دروستکردنی کۆد سەرکەوتوو نەبوو. لە بەڕێوەبەر بپرسە کە TOTP لە Supabase چالاکە.','تعذر إنشاء الرمز. تأكد مع المسؤول من تفعيل TOTP في Supabase.','Could not create a code. Ask your administrator to check TOTP in Supabase.'],
  active:['پشتڕاستکردنەوەی دوو هەنگاوی چالاکە.','التحقق بخطوتين مفعّل.','Two-factor authentication is on.'],
  safe:['ئەپی پشتڕاستکردنەوە بپارێزە. پێش گۆڕینی مۆبایل، هەژمارەکە بگوازەوە. ئەگەر دەستڕاگەیشتنت لەدەستدا پەیوەندی بە بەڕێوەبەرەوە بکە.','احتفظ بتطبيق المصادقة وانقل الحساب قبل تغيير الهاتف. إذا فقدت الوصول فاتصل بالمسؤول.','Keep your authenticator app. Transfer the account before changing phones. Contact your administrator if you lose access.'],
}
const lang=()=>({ckb:0,ar:1,en:2}[window.GCLocale?.lang] ?? 0)
const t=key=>messages[key][lang()]
const digits=value=>value.trim().replace(/[٠-٩۰-۹]/g,x=>String(x.codePointAt(0)&15))
const active=user=>user.factors?.some(f=>f.status==='verified')
function imageSource(value) {
  if(typeof value!=='string'||value.length>500000)return ''
  if(/^data:image\/(svg\+xml|png);base64,[\w+/=]+$/i.test(value))return value
  let text=value.replace(/^data:image\/svg\+xml(?:;[^,]*)?,/i,'').trim()
  if(/^%3c/i.test(text)){try{text=decodeURIComponent(text)}catch{return ''}}
  // Auth's SVGo output includes an XML declaration and generator comment.
  // Keep the image in an img data URL. Never inject provider markup as HTML.
  text=text.replace(/^<\?xml[^>]*\?>\s*/i,'').replace(/^<!--\s*Generated by SVGo\s*-->\s*/i,'')
  if(!/^<svg[\s>]/i.test(text)||!/<\/svg>\s*$/i.test(text))return ''
  return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(text)
}
export function staffSecurity({auth,owner,anchor,current,refresh,onVerified}) {
  if(!current()||!owner||document.querySelector('#staffSecurity'))return
  const dialog=document.createElement('dialog')
  dialog.id='staffSecurity'
  dialog.className='gc-business gc-mfa'
  dialog.setAttribute('aria-labelledby','staffSecurityTitle')
  dialog.setAttribute('translate','no')
  dialog.setAttribute('data-private','')
  document.body.append(dialog)
  const events=new AbortController()
  const watch=(target,key,fn)=>target.addEventListener(key,fn,{signal:events.signal})
  let pending=null,busy=false,phase='wait',note='',timer,hideTimer,closed=false,qr=false,visible=false
  const usable=()=>!closed&&dialog.isConnected&&anchor.isConnected&&current()
  const readIdentity=async()=>{
    const response=await auth.getUser()
    const user=response?.data?.user
    if(response?.error||user?.id!==owner||user.is_anonymous)throw Error('identity')
    return user
  }
  // Cancel only this dialog's unfinished setup, never a verified method.
  const discard=async id=>{
    if(!id)return
    try{
      const user=await readIdentity()
      if(user.factors?.some(f=>f.id===id&&f.factor_type==='totp'&&f.status==='unverified'))await auth.mfa.unenroll({factorId:id})
    }catch{/* No saved key or fallback credential. */}
  }
  const erase=()=>{
    clearTimeout(timer)
    clearTimeout(hideTimer)
    qr=visible=false
    pending=null
    dialog.replaceChildren()
  }
  const done=()=>{
    if(closed)return
    closed=true
    const stale=pending?.id
    erase()
    events.abort()
    observer.disconnect()
    if(dialog.open)dialog.close()
    dialog.remove()
    if(stale&&!busy)void discard(stale)
  }
  const observer=new MutationObserver(()=>{if(!usable())done()})
  observer.observe(document.getElementById('app'),{childList:true,subtree:true})
  const button=(key,kind='button',extra='')=>`<button class="gb-button ${extra}" type="${kind}" data-act="${key}">${t(key)}</button>`
  const disable=value=>{
    busy=value
    dialog.setAttribute('aria-busy',String(value))
    dialog.querySelectorAll('button,input').forEach(el=>{el.disabled=value&&el.dataset.act!=='close'})
  }
  function draw(){
    if(!usable())return done()
    if(phase==='active')onVerified?.()
    const code=dialog.querySelector('input[name=code]')?.value||''
    const checked=dialog.querySelector('input[name=ready]')?.checked
    dialog.dir=lang()===2?'ltr':'rtl'
    dialog.lang=['ckb','ar','en'][lang()]
    let body=''
    if(phase==='wait')body=`<p role="status">${t('wait')}</p>`
    if(phase==='fail')body=`<p role="alert" class="gb-warn">${t(note)}</p>${button('retry')}`
    if(phase==='active')body=`<p role="status" class="gb-good">${t('active')}</p><p>${t('why')}</p><p>${t('safe')}</p>`
    if(phase==='start')body=`<p>${t('why')}</p><p>${t('ready')}</p>
      <form><label class="gc-mfa-check"><input type="checkbox" name="ready" required>${t('confirm')}</label>
      ${button('begin','submit','gb-main')}</form>`
    if(phase==='code'&&pending)body=`<form autocomplete="off">
      <p class="gb-warn">${t('caution')}</p>
      ${pending.src&&!visible?qr?`<p>${t('scan')}</p><img width="192" height="192" alt="QR" draggable="false">`:button('again'):''}
      ${visible?'':`<p>${t('local')}</p>`}${button(visible?'hide':'reveal')}
      ${visible?`<code dir="ltr" translate="no"></code><ol class="gc-mfa-steps">
        ${['copyHelp','appHelp','keyHelp','returnHelp'].map(k=>`<li>${t(k)}</li>`).join('')}
      </ol>`:''}
      <label>${t('code')}<input dir="ltr" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" name="code" required></label>
      <div role="alert" data-message>${note?t(note):''}</div>
      <div class="gb-tools">${button('verify','submit','gb-main')}${button('cancel')}</div></form>`
    dialog.innerHTML=`<header><h2 id="staffSecurityTitle">${t('title')}</h2>${button('close')}</header>
      <div class="gb-body" data-phase="${phase}">${body}</div>`
    if(phase==='start'&&checked)dialog.querySelector('[name=ready]').checked=true
    if(phase==='code'){
      const img=dialog.querySelector('img')
      if(img){
        img.onerror=()=>{
          if(!img.isConnected||!usable()||!pending)return
          pending.src='';qr=false;draw()
        }
        img.src=pending.src
      }
      if(visible){
        dialog.querySelector('code').textContent=pending.key
        dialog.querySelector('.gc-mfa-steps').setAttribute('translate','no')
      }
      dialog.querySelector('[name=code]').value=code
    }
    disable(busy)
  }
  function fail(key){
    const stale=pending?.id
    erase()
    if(stale)void discard(stale)
    phase='fail'
    note=key
    draw()
  }
  async function load(){
    if(busy)return
    phase='wait';note='';draw();disable(true)
    try{
      const user=await readIdentity()
      if(usable()){phase=active(user)?'active':'start';draw()}
    }catch{fail('failed')}finally{disable(false)}
  }
  async function start(){
    if(busy||phase!=='start'||!dialog.querySelector('[name=ready]')?.checked)return
    disable(true)
    try{
      const user=await readIdentity()
      if(!usable())return
      if(active(user)){phase='active';draw();return}
      const result=await auth.mfa.enroll({factorType:'totp',issuer:'Globall Cloud',friendlyName:'Globall Cloud '+crypto.randomUUID().slice(0,8)})
      if(result?.error||!result?.data?.id)throw Error('enroll')
      const {id,totp}=result.data
      if(!usable()){void discard(id);return}
      pending={id,src:imageSource(totp?.qr_code),key:totp?.secret}
      if(typeof pending.key!=='string'||!/^[A-Z2-7]{16,128}=*$/i.test(pending.key))throw Error('key')
      qr=!document.hidden;phase='code';note=''
      timer=setTimeout(()=>{if(usable()){if(busy)done();else fail('expired')}},5*60*1000)
      draw()
    }catch{if(usable())fail('unavailable')}finally{disable(false)}
  }
  async function verify(){
    const input=dialog.querySelector('input[name=code]')
    if(busy||!pending||phase!=='code'||!input)return
    const code=digits(input.value)
    if(!/^\d{6}$/.test(code)){note='invalid';draw();return}
    const id=pending.id
    input.value='';visible=qr=false;note='';disable(true);draw()
    try{
      const user=await readIdentity()
      if(!usable())return
      if(!active(user)){
        // Some Auth versions omit unfinished factors. Challenge only the ID
        // issued to this dialog, then require this exact verified ID below.
        const challenge=await auth.mfa.challenge({factorId:id})
        if(!usable())return
        if(challenge?.error||!challenge?.data?.id)throw Error('challenge')
        const verified=await auth.mfa.verify({factorId:id,challengeId:challenge.data.id,code})
        if(verified?.error){
          const invalid=verified.error.code==='mfa_verification_failed'||verified.error.status===422
          if(invalid&&usable()){note='invalid';draw();return}
          throw Error('verify')
        }
      }
      erase()
      if(!usable())return
      const after=await readIdentity()
      if(!after.factors?.some(f=>f.id===id&&f.status==='verified'))throw Error('status')
      if(usable()){await refresh();phase='active';draw()}
    }catch{
      // An uncertain response may have succeeded. Never remove that factor.
      erase()
      if(usable())fail('failed')
    }finally{
      disable(false)
      if(usable()&&note==='invalid')dialog.querySelector('[name=code]')?.focus()
    }
  }
  watch(dialog,'submit',e=>{
    e.preventDefault()
    if(!usable())return done()
    if(phase==='start')void start()
    if(phase==='code')void verify()
  })
  watch(dialog,'click',e=>{
    const action=e.target.closest('button')?.dataset.act
    if(action==='close'||action==='cancel')return done()
    if(!action||busy||!usable())return
    if(action==='retry')return void load()
    if(action==='again'){qr=true;draw()}
    if(action==='reveal'||action==='hide'){
      visible=action==='reveal'
      clearTimeout(hideTimer)
      if(visible){
        qr=false
        hideTimer=setTimeout(()=>{if(visible){visible=false;draw()}},30000)
      }
      draw()
      dialog.querySelector('.gb-body').scrollTop=0
    }
  })
  watch(dialog,'cancel',e=>{e.preventDefault();done()})
  watch(dialog,'close',done)
  watch(window,'pagehide',done)
  watch(window,'gc:languagechange',draw)
  watch(document,'visibilitychange',()=>{
    if(document.hidden&&pending){
      visible=qr=false
      const code=dialog.querySelector('input[name=code]')
      if(code)code.value=''
      draw()
    }
  })
  const subscription=auth.onAuthStateChange?.((event,session)=>{
    if(event==='SIGNED_OUT'||(session?.user?.id&&session.user.id!==owner))done()
  })?.data?.subscription
  events.signal.addEventListener('abort',()=>subscription?.unsubscribe(),{once:true})
  draw()
  dialog.showModal()
  void load()
}
