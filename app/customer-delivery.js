// Private, lazy settings. The address book is held only while the panel is open.
import { savedSlots, slotLabel, addressFields, cityText } from '/app/erbil-choices.js?v=20261221-delivery-1';

const words={
  places:['ناونیشانەکانم','عناويني','My addresses'],
  help:['تەنیا شار و ناونیشان پاشەکەوت دەبن. گۆڕینیان کاریگەری لەسەر داواکاریی پێشوو نییە.','نحفظ المدينة والعنوان فقط. التغييرات لا تؤثر في الطلبات السابقة.','Only the city and address are saved. Existing requests stay as they are.'],
  notify:['ئاگاداریی باری نوێ','تنبيه الشحنة الجديدة','New load alert'],
  notice:['کاتێک بارێکم لە هەولێر ڕاگیراوە و بارێکی تر دەگات، لە پەڕەی سەرەکی ئاگادارم بکەوە.','نبّهني في الصفحة الرئيسية عند وصول شحنة جديدة ولديّ بضاعة محفوظة في أربيل.','Show me on my home page when a new load arrives while I have goods on hold in Erbil.'],
  paused:['ئاگادارییەکانی ناو ئەپ لە ڕێکخستنەکان ناچالاکن.','إشعارات التطبيق متوقفة في الإعدادات.','In-app notifications are turned off in Settings.'],
  add:['زیادکردن','إضافة','Add'],
  save:['پاشەکەوتکردن','حفظ','Save'],
  saved:['ناونیشان پاشەکەوت کرا.','تم حفظ العنوان.','Address saved.'],
  changed:['هەڵبژاردنەکەت پاشەکەوت کرا.','تم حفظ اختيارك.','Preference saved.'],
  close:['پاشگەزبوونەوە','إلغاء','Cancel'],
  remove:['سڕینەوە','حذف','Remove'],
  confirm:['بەڵێ، ناونیشانەکە بسڕەوە','نعم، احذف العنوان','Yes, remove this address'],
  removed:['ناونیشان سڕایەوە.','تم حذف العنوان.','Address removed.'],
  loading:['چاوەڕێ بکە…','يرجى الانتظار…','Please wait…'],
  check:['شار و ناونیشانی تەواو بنووسە.','أدخل المدينة والعنوان الكامل.','Enter the city and full address.'],
  conflict:['لە ئامێرێکی ترەوە گۆڕدرا. نوێی بکەرەوە.','تغيّر في جهاز آخر. حدّث البيانات.','Changed on another device. Reload to see the latest version.'],
  fail:['پەیوەندی سەرکەوتوو نەبوو. دووبارە هەوڵ بدەوە.','تعذّر الاتصال. حاول مجدداً.','Could not connect. Please try again.'],
  reload:['نوێکردنەوە','تحديث','Reload']
};
const lang=()=>window.GCLocale?.lang || 'ckb';
const t=k=>words[k][{ckb:0,ar:1,en:2}[lang()]??0];
const esc=v=>String(v??'').replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
export function mount({host,active,call,changed,inApp}){
  let state=null, slot='', confirm=false, waiting=false, status='', draft=null;
  const q=s=>host.querySelector(s);
  const readDraft=()=>{
    const f=q('form');
    if(f) draft={city:f.elements.city.value,other:f.elements.other.value,address:f.elements.address.value};
  };
  function draw(){
    if(!active())return;
    host.lang=lang();
    host.dir=lang()==='en'?'ltr':'rtl';
    const existing=state?.addresses?.[slot];
    const reload=status==='conflict'||(!state&&status==='fail');
    const stop=waiting||reload;
    const message=`<div role="${['conflict','fail','check'].includes(status)?'alert':'status'}" class="gce-settings-msg">
      ${waiting?t('loading'):status?t(status):''}
      ${reload?`<button type="button" class="gce-btn" data-address-refresh>${t('reload')}</button>`:''}
    </div>`;
    host.innerHTML=state?`<section>
      <h4>${t('places')}</h4><small>${t('help')}</small>
      <div class="gce-place-list">${savedSlots.map(name=>{
        const value=state.addresses[name];
        return `<button type="button" data-address-slot="${name}" class="gce-btn" aria-pressed="${name===slot}" ${stop?'disabled':''}>
          <strong>${slotLabel(name)}</strong><span>${value?`<bdi>${esc(cityText(value.city))}</bdi>`:'＋ '+t('add')}</span></button>`;
      }).join('')}</div>
      ${slot?`<form novalidate autocomplete="off">
        <strong>${slotLabel(slot)}</strong>
        <div class="gce-grid">${addressFields(existing)}</div>
        <div class="gce-actions">
          ${!confirm?`<button class="gce-btn gce-main" type="submit">${t('save')}</button>`:''}
          <button type="button" data-address-cancel class="gce-btn">${t('close')}</button>
          ${existing?`<button type="button" data-address-remove class="gce-btn" aria-pressed="${confirm}">${t(confirm?'confirm':'remove')}</button>`:''}
        </div>
      </form>`:''}
    </section>
    <label class="gce-check"><input data-combine-notify type="checkbox" ${state.enabled?'checked':''} ${stop||(!inApp()&&!state.enabled)?'disabled':''}>
      <span><strong>${t('notify')}</strong><br>${t('notice')}${inApp()?'':`<br><small>${t('paused')}</small>`}</span>
    </label>${message}`:message;
    if(reload)q('[data-address-refresh]').onclick=()=>submit(null);
    if(!state)return;
    const f=q('form');
    if(f){
      const {city,other,address}=f.elements;
      if(draft){city.value=draft.city;other.value=draft.other;address.value=draft.address;}
      if(stop)for(const el of f.elements)el.disabled=true;
      const sync=()=>{
        q('[data-gce-other]').hidden=city.value!=='other';
        other.disabled=stop||city.value!=='other';
      };
      city.onchange=sync;
      sync();
      f.onsubmit=e=>{
        e.preventDefault();
        if(stop||confirm)return;
        const place=city.value==='other'?other.value.trim():city.value;
        if(place.length<2||address.value.trim().length<4){
          status='check';readDraft();draw();
          q(!city.value?'select':place.length<2?'input[name=other]':'input[name=address]').focus();
          return;
        }
        submit({op:'save',slot,city:place,address:address.value.trim()});
      };
      q('[data-address-cancel]').onclick=()=>{
        if(confirm){readDraft();confirm=false;}else {slot='';draft=null;}
        status='';draw();
      };
      if(existing)q('[data-address-remove]').onclick=()=>{
        if(confirm)submit({op:'remove',slot});
        else{confirm=true;readDraft();draw();q('[data-address-remove]').focus();}
      };
    }
    for(const el of host.querySelectorAll('[data-address-slot]'))el.onclick=()=>{
      slot=el.dataset.addressSlot;
      draft=null;confirm=false;status='';draw();q('select')?.focus();
    };
    q('[data-combine-notify]').onchange=e=>submit({op:'notice',enabled:e.target.checked});
  }
  async function submit(edit){
    if(waiting||!active())return;
    readDraft();waiting=true;status='';draw();
    try {
      const next=await call(edit?{...edit,version:state.version}:null);
      if(!active())return;
      if(!next?.version||!next.addresses||typeof next.enabled!=='boolean')throw Error('format');
      state=next;
      if(edit?.op==='notice')changed(state.enabled);
      else {draft=null;slot='';confirm=false;}
      status=({notice:'changed',save:'saved',remove:'removed'})[edit?.op]||'';
    } catch(e) { status=e.status===409?'conflict':e.status===400?'check':'fail'; }
    finally {waiting=false;draw();}
  }
  void submit(null);
  return {redraw(){readDraft();draw();}};
}
