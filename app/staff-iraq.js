// Staff only, loaded when a carrier action or receipt history is opened.
import {cityText} from '/app/erbil-choices.js?v=20261221-delivery-1';
const {word,esc,bdi,instant}=window.GCTools;
const t=word({
  log:['ناردنی ناوخۆ و پسوڵەکان','التوصيل المحلي والإيصالات','Domestic deliveries and receipts'],
  send:['ڕادەستکردن بە کۆمپانیا','تسليم لشركة النقل','Hand to carrier'],
  delivered:['پشتڕاستکردنەوەی وەرگرتن','تأكيد استلام الزبون','Confirm receipt by customer'],
  returned:['گەڕاندنەوە بۆ کۆگا','إرجاع إلى المستودع','Return to warehouse'],
  attach:['هەڵبژاردنی وێنە','اختيار صورة','Choose photo'],
  attached:['وێنە هەڵبژێردرا · گۆڕین','تم اختيار الصورة · تغيير','Photo selected · Change'],
  company:['ناوی کۆمپانیای گەیاندن','اسم شركة التوصيل','Delivery company'],
  tracking:['تراک نەمبەری ناوخۆ','رقم التتبع المحلي','Local tracking number'],
  sent:['لای کۆمپانیا','لدى شركة النقل','With carrier'],
  arrived:['گەیەندراو','تم التسليم','Delivered'],
  backIn:['گەڕاوە','مرتجعة','Returned'],
  searchBy:['تراک، GC، شار، بار یان کۆمپانیا','التتبع أو GC أو المدينة أو الشحنة أو الشركة','Tracking, GC, city, load or company'],
  receipt:['پسوڵەی کۆمپانیا','إيصال شركة النقل','Carrier receipt'],
  proof:['بەڵگەی وەرگرتن','إثبات استلام الزبون','Delivery proof'],
  returnProof:['بەڵگەی گەڕاندنەوە','إثبات الإرجاع','Return proof'],
  reasonBack:['هۆکاری گەڕاندنەوە','سبب الإرجاع','Reason for return'],
  receiver:['ناوی وەرگری ڕاستەقینە','اسم المستلم الفعلي','Actual recipient name'],
  details:['وردەکاری','التفاصيل','Details'],
  all:['هەموو ڕیزەکانی خوارەوە','كل البنود أدناه','All lines below'],
  chooseOne:['هەر ڕیزێکی پارێزراو بە کۆدی خۆی پشتڕاست بکەرەوە.','أكّد كل بند محمي برمزه الخاص.','Confirm one protected line at a time with its own code.'],
  selected:['ڕیزی پارێزراو','البند المحمي','Protected line'],
  pin:['کۆدی وەرگرتنی 8 ژمارەیی','رمز الاستلام من 8 أرقام','8-digit receipt code'],
  confirmSend:['هەموو ئەم کاڵایانەم بە کۆمپانیا سپارد. هێشتا نەگەیشتوونەتە دەستی کڕیار.','سلّمت كل هذه البضاعة لشركة النقل. لم يستلمها الزبون بعد.','I handed these goods to the carrier. The customer has yet to receive them.'],
  confirmDone:['پشتڕاستم کردەوە کە وەرگر کاڵاکەی وەرگرتووە.','تحققت من أن المستلم استلم البضاعة.','I verified that the recipient received the goods.'],
  confirmReturn:['هەموو کاڵا ماوەکانم لە کۆگای هەولێر وەرگرتەوە.','استلمت كل البضاعة المتبقية في مستودع أربيل.','I received all outstanding goods back in the Erbil warehouse.'],
  safe:['تەنها بەڵگەی پێویست وێنە بگرە. کۆدی وەرگرتن لە وێنەدا مەهێڵە.','صوّر الإثبات المطلوب فقط. لا تُظهر رمز الاستلام.','Photograph only the proof. Keep receipt codes out of photos.'],
  changed:['دۆخەکە گۆڕاوە. وردەکاری نوێ بکەرەوە.','تغيّرت الحالة. حدّث التفاصيل.','Status changed. Refresh the details.'],
  conflict:['تراک یان داواکارییەکە پێشتر تۆمار کراوە. مێژوو بپشکنە.','رقم التتبع أو الطلب مسجّل. راجع السجل.','Tracking or request already recorded. Check the history.'],
  mismatch:['کۆد هەڵەیە یان بەسەرچووە.','الرمز خاطئ أو منتهي الصلاحية.','Invalid or expired code.'],
  blocked:['کاڵاکە ڕاگیراوە یان زیانی پێگەیشتووە.','البضاعة موقوفة أو متضررة.','Goods on hold or damaged.'],
  checkTracking:['3 تا 64 پیت و ژمارەی ئینگلیزی بەکاربهێنە.','استخدم من 3 إلى 64 حرفاً لاتينياً أو رقماً.','Use 3 to 64 Latin letters or digits.'],
  labels:['ستیکەری 10×15 cm لە ئینڤۆیسی پاشەکەوتکراوەوە چاپ دەکرێت؛ کۆی ئینڤۆیس تەنها لە کارتۆنی یەکەمە.','تُطبع ملصقات 10×15 سم من الفاتورة المحفوظة؛ الإجمالي على الصندوق الأول فقط.','Print 10×15 cm labels from the saved invoice; invoice total appears on carton 1 only.'],
  openInvoices:['دۆزینەوەی ئینڤۆیسی ئەم بارە','البحث عن فاتورة هذه الشحنة','Find invoice for this handoff'],
  finishDraft:['پێش گۆڕینی بەش، فۆرمەکە تەواو بکە یان پاکی بکەرەوە.','أكمل النموذج أو امسحه قبل الانتقال.','Finish or clear this form before leaving.'],
  post:['تۆمارکردن','تسجيل','Record'],
});
const action=(name,key,primary=false)=>`<button type="button" class="gce-btn${primary?' gce-main':''}" ${key}>${name}</button>`;
const digits=v=>String(v||'').normalize('NFKC').replace(/[٠-٩۰-۹]/g,d=>String(d.charCodeAt(0)&15));
export const error=key=>({
  conflict:t('conflict'),choice_changed:t('changed'),receipt_required:t('changed'),receipt_mismatch:t('mismatch'),
  blocked:t('blocked'),tracking:t('checkTracking'),pin:t('mismatch')
}[key]||window.GCProof?.error(key));
export async function load(c,p){
  if(p.iraq==='log'){
    const view=await c.call('iraq_log',{find:p.find||'',skip:p.skip||0});
    if(!Array.isArray(view.rows)||!Number.isInteger(view.total))throw Error('unavailable');
    return {iraq:'log',view};
  }
  const data=await c.call('erbil_choice',{item:p.item});
  const ok=data.available&&data.item===p.item&&data.current?.mode==='forward'&&
    data.current.request===p.ticket&&data.manifest?.ready&&data.manifest.lines?.length&&
    (p.iraq==='send'?!data.local_delivery&&data.ready&&!data.assigned:
      ['returned','delivered'].includes(p.iraq)&&data.local_delivery?.state==='carrier');
  return {iraq:p.iraq,data:ok?data:null};
}
function journal(c,r){
  const proof=(label,key,request)=>`<div class="gce-photo">${action(label,
    `data-local-proof="${esc(key)}" data-local-request="${esc(request)}"`)}</div>`;
  return `<h3>${t('log')}</h3><form data-local-filter class="gce-log-find">
    <label>${t('searchBy')}<input type="search" name="find" dir="auto" maxlength="100" autocomplete="off" value="${esc(c.params.find)}"></label>
    <button class="gce-btn gce-main" type="submit">${t('search')}</button></form>
    ${r.rows.length?r.rows.map((s,i)=>`<article class="gce-current">
      <strong>${bdi(s.gc_code)} · ${bdi(s.loads)} · ${bdi(cityText(s.city))}</strong>
      <div>${bdi(s.carrier)} · ${bdi(s.tracking,'ltr')}</div>
      <small>${instant(s.sent_at)}</small><div class="gce-actions">
      ${['remaining','delivered','returned'].map((k,j)=>s[k]?`<span>${t(['sent','arrived','backIn'][j])} · ${bdi(s[k])}</span>`:'').join('')}
      ${s.pending_item?action(t('details'),'data-local-detail="'+i+'"',true):''}</div>
      <details class="gce-history"><summary>${t('receipt')}</summary>${proof(t('receipt'),s.id,s.request_id)}
      ${s.proof.map(e=>`<div>${instant(e.at)} ${e.reason?bdi(e.reason):''}
        ${proof(t(e.state==='returned'?'returnProof':'proof'),e.id,s.request_id)}</div>`).join('')}</details>
    </article>`).join(''):`<p role="status">${t('empty')}</p>`}
    <div class="gce-actions">${r.skip>0?action(t('prev'),'data-local-prev'):''}
      ${r.total?bdi((r.skip+1)+'–'+(r.skip+r.rows.length)+' / '+r.total,'ltr'):''}
      ${r.skip+r.rows.length<r.total?action(t('next'),'data-local-next'):''}</div>`;
}
const title=l=>l.load+' · '+l.goods;
function form(r,kind){
  if(!r)return `<p role="alert">${t('changed')}</p>`;
  const send=kind==='send',ret=kind==='returned',pin=kind==='delivered'&&r.manifest.lines.some(x=>x.protected);
  const label=send?'receipt':ret?'returnProof':'proof';
  const req=r.current,leg=r.local_delivery;
  return `<section class="gce-meta"><strong>${t(kind)} · ${bdi(r.gc||r.name)}</strong>
    <span>${bdi(cityText(req.city))} · ${bdi(req.recipient)}</span>
    ${leg?`<span>${bdi(leg.carrier)} · ${bdi(leg.tracking,'ltr')}</span>`:`<span>${bdi(req.address)} · ${bdi(req.phone,'ltr')}</span>`}
    <small>${t(pin?'chooseOne':'all')}</small>
    ${!pin?`<ul class="gce-items">${r.manifest.lines.map(x=>`<li>${bdi(title(x))}</li>`).join('')}</ul>`:''}
  </section>
  <form data-local-event autocomplete="off">
    ${send?`<label>${t('company')}<input name="carrier" dir="auto" minlength="2" maxlength="80" required></label>
      <label>${t('tracking')}<input name="tracking" dir="ltr" minlength="3" maxlength="64" autocapitalize="characters" spellcheck="false" required></label>`:
      `<label>${t(ret?'reasonBack':'receiver')}<input name="note" dir="auto" minlength="2" maxlength="120" required></label>`}
    ${pin?`<label>${t('selected')}<select name="item" required><option value="">${t('choose')}</option>
      ${r.manifest.lines.filter(x=>x.protected).map(l=>`<option value="${esc(l.item)}">${esc(title(l))}</option>`).join('')}</select></label>
      <label>${t('pin')}<input name="pin" dir="ltr" type="password" inputmode="numeric" autocomplete="off" minlength="8" maxlength="8" required></label>`:''}
    <label>${t(label)}<span class="gce-file gce-btn"><span data-file-label>${t('attach')}</span>
      <input name="photo" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" required>
    </span><small>${t('safe')}</small></label>
    <label class="gce-check"><input type="checkbox" name="confirmed" required><span>${t(send?'confirmSend':ret?'confirmReturn':'confirmDone')}</span></label>
    <button class="gce-btn gce-main" type="submit">${t('post')} · ${t(kind)}</button>
    <span role="status" data-form-result></span>
  </form>`;
}
export function draw(c,r){
  const labels=r.iraq==='send'&&r.data?`<div class="gce-current"><p>${t('labels')}</p>
    ${['admin','super_admin'].includes(c.owner.role)&&/^GCN?-[A-Z0-9-]{1,30}$/.test(r.data.gc||'')?action(t('openInvoices'),'data-local-invoices'):''}
    <span role="status" data-local-label-message></span></div>`:'';
  return `<div class="gc-erbil">${action(t('back'),'data-local-back')}${labels}${r.iraq==='log'?journal(c,r.view):form(r.data,r.iraq)}</div>`;
}
export function bind(c,r){
  const box=c.box, p=c.params;
  box.querySelector('[data-local-back]').onclick=()=>c.go(r.iraq==='log'?(p.list||{}):{item:p.item,list:p.list});
  if(r.iraq==='log'){
    const filter=box.querySelector('[data-local-filter]');
    filter.onsubmit=e=>{e.preventDefault();c.go({...p,find:filter.elements.namedItem('find').value.trim(),skip:0})};
    for(const b of box.querySelectorAll('[data-local-proof]'))window.GCProof.show(c,b,'iraq_proof',{key:b.dataset.localProof,request:b.dataset.localRequest});
    for(const b of box.querySelectorAll('[data-local-detail]'))b.onclick=()=>c.go({item:r.view.rows[+b.dataset.localDetail].pending_item,list:p});
    const prev=box.querySelector('[data-local-prev]'),next=box.querySelector('[data-local-next]');
    if(prev)prev.onclick=()=>c.go({...p,skip:Math.max(0,r.view.skip-20)});
    if(next)next.onclick=()=>c.go({...p,skip:r.view.skip+20});
    return;
  }
  if(!r.data)return;
  const f=box.querySelector('[data-local-event]'),d=r.data;
  const invoices=box.querySelector('[data-local-invoices]');
  if(invoices)invoices.onclick=()=>{
    if(!c.current()||!['admin','super_admin'].includes(c.owner.role))return;
    if(f.elements.carrier.value.trim()||f.elements.tracking.value.trim()||f.elements.photo.files.length||f.elements.confirmed.checked){
      box.querySelector('[data-local-label-message]').textContent=t('finishDraft');return
    }
    const owner=c.owner, req=d.current;
    const handoff={gc:d.gc,recipient:req.recipient,address:req.address,city:cityText(req.city),phone:req.phone,
      loads:d.manifest.lines.map(x=>x.load).join(', ')};
    c.dialog.close();
    void window.gcStaffLoadTab('finance').then(ok=>{
      if(ok&&owner===window.gcStaffIdentity)window.gcStaffFindDeliveryInvoice?.(handoff);
    });
  };
  f.elements.photo.onchange=()=>{
    f.querySelector('[data-file-label]').textContent=t(f.elements.photo.files.length?'attached':'attach');
    f.elements.namedItem('confirmed').checked=false;
  };
  f.oninput=e=>{
    if(e?.target.name!=='confirmed')f.elements.namedItem('confirmed').checked=false;
    if(e?.target&&e.target.name!=='pin'&&e.target.name!=='confirmed')f.dataset.id=crypto.randomUUID();
  };
  c.form(f,async(data,key)=>{
    const event={key,request:d.current.request,version:d.manifest.version,kind:r.iraq,confirmed:data.confirmed==='on'};
    if(!event.confirmed)throw Error('invalid');
    if(r.iraq==='send'){
      event.carrier=data.carrier.trim();event.tracking=digits(data.tracking).trim().toUpperCase();
      if(!/^[A-Z0-9][A-Z0-9._/-]{2,63}$/.test(event.tracking))throw Error('tracking');
      if(event.carrier.length<2)throw Error('invalid');
    }else{
      event.shipment=d.local_delivery.id;event.note=data.note.trim();
      if(event.note.length<2)throw Error('invalid');
      if(data.item){
        event.item=data.item;event.pin=digits(data.pin);
        f.elements.namedItem('pin').value='';
        if(!/^[0-9]{8}$/.test(event.pin))throw Error('pin');
      }
    }
    event.photo=await window.GCProof.photo(data.photo);
    const saved=await c.call('iraq_event',event);
    if(saved?.saved!==key)throw Error('unavailable');
    return {...saved,tracking:event.tracking||d.local_delivery?.tracking};
  },result=>c.go({iraq:'log',find:result.tracking,list:p.list},true));
}
