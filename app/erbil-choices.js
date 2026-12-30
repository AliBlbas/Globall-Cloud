// Loaded on demand in the customer portal and the Erbil operations dialog.
// Shared requests never use local storage, location parameters, or a customer ID from the browser.
const labels = {
  myPlaces:['ناونیشانە پاشەکەوتکراوەکانم','عناويني المحفوظة','My saved addresses'],
  holdAlert:['لە ڕێکخستنەکان دەتوانیت ئاگاداریی گەیشتنی باری نوێ چالاک بکەیت.','يمكنك تفعيل تنبيه وصول شحنة جديدة من الإعدادات.','You can turn on new load alerts in Settings.'],
  heading: ["داواکارییەکانی هەولێر","طلبات أربيل","Erbil requests"],
  lead: ["بۆ کاڵاکەت لە هەولێر چی هەڵدەبژێریت؟","ماذا تختار لبضاعتك في أربيل؟","How would you like to receive your goods?"],
  staffLead: ["داواکاریی کڕیار تۆمار بکە","سجّل طلب الزبون","Record the customer’s request"],
  forward: ["ناردن بۆ شارەکەم","إرسال إلى مدينتي","Send to my city"],
  staffForward: ["ناردن بۆ شار","إرسال إلى المدينة","Forward to city"],
  forwardHint: ["بۆ هەر شار و شارۆچکەیەکی عێراق. کرێی گەیاندن لە ئۆفیسی هەولێرەوە لەسەر کڕیارە.","إلى أي مدينة أو بلدة في العراق. يتحمّل الزبون أجرة التوصيل من مكتب أربيل.","To any city or town in Iraq. The customer pays for delivery from our Erbil office."],
  hold: ["هێشتنەوە تا باری داهاتوو","حفظ حتى الشحنة القادمة","Hold for next shipment"],
  holdHint: ["کاڵاکە لە کۆگای هەولێر دەمێنێتەوە تا کڕیار داوای ناردن یان وەرگرتن بکات.","تبقى البضاعة في مستودع أربيل حتى يطلب الزبون إرسالها أو استلامها.","Goods stay at the Erbil warehouse until the customer requests delivery or pickup."],
  pickup: ["وەرگرتن لە ئۆفیسی هەولێر","استلام من مكتب أربيل","Pick up at Erbil office"],
  pickupHint: ["دوای ئامادەبوونی کاڵا، کڕیار خۆی وەریدەگرێت.","يستلم الزبون البضاعة بنفسه عندما تصبح جاهزة.","The customer collects the goods in person once ready."],
  scope: ["هەڵبژاردنەکە بۆ هەموو کاڵا ڕادەستنەکراوەکانی ئەم کڕیارەیە لەم بارەدا.","يشمل الاختيار كل البضائع غير المسلّمة لهذا الزبون في هذه الشحنة.","This applies to all undelivered goods for this customer on this load."],
  load: ["بار","الشحنة","Load"],
  items: ["جۆری کاڵا","أصناف","product types"],
  handover: ["پشتڕاستکردنەوەی ڕادەستکردن بە وێنە","تأكيد التسليم بصورة","Confirm handover with photo"],
  proofHint: ["تەنها دوای وەرگرتنی کاڵا لەلایەن وەرگرەوە گەیاندن تۆمار بکە.","سجّل التسليم فقط بعد أن يستلم المستلم البضاعة.","Record delivery only after the recipient receives the goods."],
  cartons: ["کارتۆنی وەرگیراو","طرود مستلَمة","Cartons received"],
  ready: ["ئامادەی ڕادەستکردن","جاهز للتسليم","Ready for handover"],
  checking: ["وەرگرتن یان پێوانەکردن تەواو نەبووە. داواکاری تۆمار دەکرێت و ڕادەستکردن چاوەڕێ دەکات.","لم يكتمل الاستلام أو القياس. يمكن تسجيل الطلب الآن والتسليم عند الجاهزية.","Receiving or measuring is in progress. You can record the request now. Handover waits until it is ready."],
  already: ["داواکاریی ئێستا","الطلب الحالي","Current request"],
  done: ["داواکارییەکە تۆمار کرا.","تم تسجيل الطلب.","Request saved."],
  edit: ["گۆڕینی داواکاری","تعديل الطلب","Change request"],
  cancel: ["پاشگەزبوونەوە","إلغاء","Cancel"],
  submit: ["تۆمارکردنی داواکاری","تسجيل الطلب","Save request"],
  inRoute: ["بۆ گەیاندن دیاری کراوە. بۆ گۆڕانکاری پەیوەندی بە ئۆفیس بکە.","تم تخصيص البضاعة لرحلة توصيل. للتعديل تواصل مع المكتب.","Assigned to a delivery route. Contact the office for changes."],
  city: ["شار یان شارۆچکە","المدينة أو البلدة","City or town"],
  choose: ["هەڵبژێرە","اختر","Choose"],
  other: ["شار یان شارۆچکەی دیکە","مدينة أو بلدة أخرى","Other city or town"],
  writeCity: ["ناوی شار یان شارۆچکە","اسم المدينة أو البلدة","Enter city or town"],
  address: ["گەڕەک، شەقام و نزیکترین نیشانە","الحي والشارع وأقرب نقطة دالة","District, street and nearest landmark"],
  useAddress: ["بەکارهێنانی ناونیشانی باری","استخدم عنوان الشحنة","Use address from load"],
  noAddress: ["ناونیشانەکە بەردەست نییە. تکایە خۆت بینووسە.","العنوان غير متاح. يرجى إدخاله يدويًا.","Address unavailable. Enter the address manually."],
  myContact: ["ناو و ژمارەی خۆم بەکاربهێنە","استخدم اسمي ورقمي","Use my name and number"],
  undo: ["گەڕاندنەوەی زانیاریی پێشوو","استعادة البيانات السابقة","Undo contact change"],
  recipient: ["ناوی وەرگر","اسم المستلم","Recipient name"],
  phone: ["مۆبایلی وەرگر لە عێراق","موبايل المستلم في العراق","Recipient’s Iraqi mobile"],
  payAccept: ["ڕازیم کرێی گەیاندن لە ئۆفیسی هەولێرەوە تا ناونیشانەکەم خۆم بدەم.","أوافق على دفع أجرة التوصيل من مكتب أربيل إلى عنواني.","I agree to pay the delivery fee from the Erbil office to my address."],
  staffPay: ["کڕیار ڕازییە کرێی گەیاندن لە ئۆفیسی هەولێرەوە خۆی بدات.","وافق الزبون على تحمّل أجرة التوصيل من مكتب أربيل.","The customer agreed to pay the delivery fee from the Erbil office."],
  fee: ["کرێی گەیاندن لە ئۆفیسی هەولێرەوە لەسەر کڕیارە. لێرە هیچ پارەیەک لە حساب کەم ناکرێتەوە.","أجرة التوصيل من مكتب أربيل على الزبون. لا يُخصم أي مبلغ من الحساب هنا.","The customer pays for delivery from the Erbil office. This request does not charge the account."],
  otherLoads: ["بارە هێڵدراوەکانی تر","شحنات أخرى محفوظة","Other loads on hold"],
  join: ["ئەم بارانەش لەگەڵی بخەرە یەک داواکاری","ضمّ هذه الشحنات إلى نفس الطلب","Include these held loads in this request"],
  joinHint: ["ئەگەر هەڵنەیبژێریت، بارەکانی تر لە کۆگا دەمێننەوە.","إن لم تحدده ستبقى الشحنات الأخرى في المستودع.","Leave unchecked to keep these other loads in storage."],
  joined: ["داواکاریی هاوبەشی چەند بار","طلب واحد لعدة شحنات","Combined request for several loads"],
  newer: ["بارێکی نوێ گەیشتووە","وصلت شحنة جديدة","A later load has arrived"],
  reviewNext: ["بینینی باری تازە و کۆکردنەوە","مراجعة الشحنة الجديدة وضمّ الشحنات","Review new load and combine"],
  back: ["گەڕانەوە","رجوع","Back"],
  requestSource: ["داواکارییەکە چۆن گەیشت؟","كيف وصل الطلب؟","How was the request received?"],
  office: ["لە ئۆفیس","في المكتب","In person"],
  phoneCall: ["تەلەفۆن","مكالمة هاتفية","Phone call"],
  whatsapp: ["واتساپ","واتساب","WhatsApp"],
  portal: ["ئەکاونتی کڕیار","حساب الزبون","Customer account"],
  confirmed: ["ئەمە داواکاریی کڕیارە و وردەکارییەکانم لەگەڵی پشتڕاست کردووەتەوە.","هذا طلب الزبون وقد أكدت التفاصيل معه.","I confirmed this request and the details with the customer."],
  history: ["دوایین گۆڕانکارییەکان","آخر التعديلات","Recent changes"],
  loading: ["چاوەڕێ بکە…","انتظر قليلاً…","Please wait…"],
  missing: ["کاڵایەک بۆ ئەم داواکارییە بەردەست نییە. وەرگرتن لە هەولێر بپشکنە.","لا تتوفر بضائع لهذا الطلب. تحقّق من الاستلام في أربيل.","No goods are available for this request. Check the Erbil receipt."],
  delivered: ["کاڵاکە ڕادەست کراوە.","تم تسليم البضاعة.","These goods have been handed over."],
  conflict: ["بار یان داواکارییەکە گۆڕاوە. نوێی بکەرەوە و پێداچوونەوە بکە.","تغيّرت الشحنة أو الطلب. حدّث الصفحة وراجع التفاصيل.","The load or request changed. Refresh and review the details."],
  again: ["نوێکردنەوە","تحديث","Refresh"],
  error: ["داواکارییەکە پشتڕاست نەکرایەوە. پەیوەندییەکەت بپشکنە و نوێی بکەرەوە.","تعذّر تأكيد الطلب. تحقّق من الاتصال وحدّث البيانات.","Unable to verify this request. Check the connection and refresh."],
  limited: ["تکایە کەمێک چاوەڕێ بکە و دووبارە هەوڵ بدە.","انتظر قليلاً ثم أعد المحاولة.","Please wait a moment before trying again."],
  badPhone: ["ژمارەی مۆبایل بە 07 و 9 ژمارەی تر بنووسە.","اكتب رقم الموبايل بدءاً بـ 07 ثم 9 أرقام.","Enter 07 followed by nine digits."],
  check: ["تکایە زانیارییە پێویستەکان تەواو بکە.","أكمل الحقول المطلوبة.","Complete the required fields."],
  consent: ["پێویستە ڕەزامەندی بۆ کرێی گەیاندن پشتڕاست بکرێتەوە.","يجب تأكيد الموافقة على أجرة التوصيل.","Confirm acceptance of the delivery fee."],
  staffCheck: ["داواکاریی کڕیار پشتڕاست بکەرەوە.","أكّد طلب الزبون.","Confirm the customer’s request."],
  all: ["هەموو","الكل","All"],
  waiting: ["بێ داواکاری","بانتظار الطلب","Awaiting choice"],
  forwardTab: ["بۆ ناردن","للإرسال","To send"],
  pickupTab: ["وەرگرتن لە ئۆفیس","استلام من المكتب","Office pickup"],
  holdTab: ["هێڵدراو لە کۆگا","محفوظة في المستودع","On hold"],
  next: ["باری نوێ گەیشت","وصلت شحنة جديدة","New load arrived"],
  deliveryLabels:["ستیکەری گەیاندن","ملصقات التوصيل","Delivery labels"],
  reprintLabels:["چاپکردنەوەی ستیکەر","إعادة طباعة الملصقات","Reprint labels"],
  sendLocal: ["ڕادەستکردن بە کۆمپانیا","تسليم لشركة النقل","Hand to carrier"],
  actualDelivery:["کڕیار وەریگرت","استلم الزبون","Recipient received goods"],
  bringBack:["گەڕایەوە بۆ کۆگا","عادت إلى المستودع","Returned to warehouse"],
  transitTab:["لای کۆمپانیا","لدى الناقل","With carrier"],
  returnTab:["گەڕاوە","مرتجعة","Returned"],
  localLog:["مێژوو و پسوڵەکان","السجل والإيصالات","History and receipts"],
  outside:["کاڵاکەت لای کۆمپانیای گەیاندنە.","بضاعتك لدى شركة التوصيل.","Your goods are with the carrier."],
  backAgain:["کاڵاکە گەڕاوەتەوە هەولێر. تکایە شێوازی وەرگرتن دووبارە دیاری بکە.","عادت البضاعة إلى أربيل. اختر طريقة الاستلام مجدداً.","Back in Erbil. Please choose how you want to receive your goods again."],
  receiptPhoto:["وێنەی پسوڵە","صورة الإيصال","Carrier receipt"],
  returnPhoto:["بەڵگەی گەڕاندنەوە","إثبات الإرجاع","Return proof"],
  trackingHere:["تراک نەمبەری ناوخۆ","رقم التتبع المحلي","Local tracking number"],
  finalOnly:["تەنها کاتێک کڕیار خۆی کاڵاکەی وەرگرت، گەیاندن پشتڕاست بکەرەوە.","أكّد التوصيل فقط عند استلام الزبون البضاعة.","Confirm delivery only when the recipient has the goods."],
  reviewTab: ["پێویستی بە بەدواداچوونە","بحاجة إلى متابعة","Needs follow-up"],
  unsent: ["ئامادەیە بۆ ناردن","جاهزة للإرسال","Ready to send"],
  undecided: ["شێوازی وەرگرتن دیاری نەکراوە","لم تحدد طريقة الاستلام","No choice yet"],
  unfinished: ["وەرگرتن تەواو بکە","أكمل الاستلام","Finish receiving"],
  uncollected: ["کڕیار وەری نەگرتووە","لم يستلمها الزبون","Awaiting collection"],
  age: ["ماوە لە هەولێر","المدة في أربيل","Time in Erbil"],
  today: ["کەمتر لە 24 کاتژمێر","أقل من 24 ساعة","Under 24 hours"],
  days: ["ڕۆژ","يوم","days"],
  oneDay: ["یەک ڕۆژ","يوم واحد","1 day"],
  ages: ["ماوە لە یەکەم وەرگرتنەوە لە هەولێر","من أول استلام في أربيل","Since first receipt in Erbil"],
  filters:["گەڕان و فلتەری زیاتر","بحث وفلاتر إضافية","Search and more filters"],
  oldest: ["یەکەم جار کۆنترین باری پێویست بە بەدواداچوون دەبینیت.","تظهر أقدم الشحنات التي تحتاج إلى متابعة أولاً.","Oldest follow-ups appear first."],
  allCities: ["هەموو شارەکان","كل المدن","All cities"],
  search: ["گەڕان","بحث","Search"],
  query: ["کۆدی GC، ناو، بار یان شار","رمز GC أو الاسم أو الشحنة أو المدينة","GC code, name, load or city"],
  empty: ["هیچ بارێک بەم هەڵبژاردنە نییە.","لا توجد شحنات بهذا الاختيار.","No loads match this selection."],
  open: ["وردەکاری","التفاصيل","Details"],
  more: ["دواتر","التالي","Next"],
  prev: ["پێشتر","السابق","Previous"],
  route: ["لە گەشتی گەیاندندایە","مخصّصة لرحلة","On a route"],
  partial: ["وەرگرتن تەواو نەبووە","قيد الاستلام","Being received"],
  pending: ["بە بڕیاری کڕیار لە کۆگا دەمێنێتەوە.","تبقى البضاعة محفوظة بطلب الزبون.","Held at the customer’s request."],
  review: ["پێداچوونەوەی داواکارییەکان","مراجعة الطلبات","Review requests"],
};
// The middle entry is the stable city value used for sorting and filtering.
const cities = [
  ["سلێمانی","السليمانية","Sulaymaniyah"],
  ["دهۆک","دهوك","Duhok"],
  ["هەولێر","أربيل","Erbil"],
  ["هەڵەبجە","حلبجة","Halabja"],
  ["زاخۆ","زاخو","Zakho"],
  ["سۆران","سوران","Soran"],
  ["ڕانیە","رانية","Ranya"],
  ["کۆیە","كويسنجق","Koya"],
  ["کەلار","كلار","Kalar"],
  ["چەمچەماڵ","جمجمال","Chamchamal"],
  ["ئاکرێ","عقرة","Akre"],
  ["ئامێدی","العمادية","Amedi"],
  ["سێمێل","سميل","Semel"],
  ["دەر‌بەندیخان","دربنديخان","Darbandikhan"],
  ["کفری","كفري","Kifri"],
  ["دوکان","دوكان","Dukan"],
  ["قەڵادزێ","قلعة دزة","Qaladiza"],
  ["شەقڵاوە","شقلاوة","Shaqlawa"],
  ["کەرکووک","كركوك","Kirkuk"],
  ["موسڵ","الموصل","Mosul"],
  ["بەغدا","بغداد","Baghdad"],
  ["بەسرە","البصرة","Basra"],
  ["نەجەف","النجف","Najaf"],
  ["کەربەلا","كربلاء","Karbala"],
  ["حیللە","الحلة","Hillah"],
  ["بەعقووبە","بعقوبة","Baqubah"],
  ["تکریت","تكريت","Tikrit"],
  ["ڕومادی","الرمادي","Ramadi"],
  ["فەللوجە","الفلوجة","Fallujah"],
  ["کوت","الكوت","Kut"],
  ["ناسیریە","الناصرية","Nasiriyah"],
  ["دیوانیە","الديوانية","Diwaniyah"],
  ["سەماوە","السماوة","Samawah"],
  ["عەمارە","العمارة","Amarah"],
];

const lang = () => window.GCLocale?.lang || 'ckb';
const local = words => words?.[({ckb:0,ar:1,en:2})[lang()] ?? 0] || '';
const t = key => local(labels[key]);
const modeLabel = (mode, staff) => t(staff && mode==='forward' ? 'staffForward' : mode);
const source = key => t(key==='phone' ? 'phoneCall' : key);
export const cityText = city => local(cities.find(c=>c[1]===city)) || city || '';
const esc = value => String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const bdi = (value,dir='auto') => `<bdi dir="${dir}">${esc(value)}</bdi>`;
const stamp = at => !at || !Number.isFinite(Date.parse(at)) ? '' :
  bdi(new Intl.DateTimeFormat('en-GB',{dateStyle:'short',timeStyle:'short',timeZone:'Asia/Baghdad'}).format(new Date(at)),'ltr');
const button = (label,attr,kind='') => `<button type="button" class="gce-btn ${kind}" ${attr}>${label}</button>`;
const option = (key,name,active) => `<option value="${esc(key)}"${key===active?' selected':''}>${esc(name)}</option>`;
export const cityValue = text => {
  const query = String(text||'').trim().toLowerCase();
  return cities.find(c=>c.some(name=>name.toLowerCase()===query))?.[1] || text;
};
export const formatMobile = phone => {
  const s = phone.normalize('NFKC').replace(/[٠-٩۰-۹]/g,d=>String(d.charCodeAt(0)&15)).replace(/[\s()\-]/g,'');
  const m = /^(?:(?:\+|00)?964)?0?(7\d{9})$/.exec(s);
  return m ? '+964'+m[1] : '';
};
// A shortcut is available only for a usable name and Iraqi mobile on this account.
function myContact(profile) {
  const name = String(profile?.name || '').trim();
  const phone = formatMobile(String(profile?.phone || profile?.whatsapp_phone || ''));
  if (!phone || name.length<2 || name.length>100 || /@|^GC-\d+$|^Customer$/i.test(name)) return null;
  return {name,phone};
}
const paths = {
  forward:'M2 17V5h12v12H8m6-9h4l4 5v4h-2m-6 0h2M2 17h2M4 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0m12 0a2 2 0 1 0 4 0 2 2 0 1 0-4 0M6 9h4',
  hold:'M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10M7.5 5l9 4v4',
  pickup:'M3 10l9-7 9 7v11H3zM8 21v-8h8v8M8 17h8',
};
const icon = key => `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[key]}"/></svg>`;
const quantity = r => `${bdi(r.lines,'ltr')} ${t('items')} · ${t('cartons')} ${bdi(r.scanned+'/'+r.expected,'ltr')}`;
const loadName = code => t('load')+' '+bdi(code,'ltr');
const linked = (text,href) => `<a dir="ltr" href="tel:${esc(href)}">${esc(text)}</a>`;
function contact(current){
  return `<div class="gce-contact">
    <strong>${bdi(cityText(current.city))}</strong>
    <span>${bdi(current.address)}</span><span>${bdi(current.recipient)} · ${linked(current.phone,current.phone)}</span>
    <small>${t('fee')}</small>
  </div>`;
}
function overview(r, staff){
  const identity = staff ? [r.gc && bdi(r.gc,'ltr'),r.name && bdi(r.name)].filter(Boolean).join(' · ') : '';
  return `<div class="gce-meta">
    <div><strong>${loadName(r.code)}</strong>${identity?' · '+identity:''}</div>
    <div>${bdi(r.goods)} · ${quantity(r)}</div>
    <small>${t('scope')}</small>
    ${r.local_delivery ? '' : r.assigned ? `<p class="gce-alert">${t('inRoute')}</p>` :
      !r.ready ? `<p class="gce-note">${t('checking')}</p>` : ''}
  </div>`;
}
function deliveryNote(r,staff){
  const leg=r.local_delivery;
  if(!leg)return '';
  return `<div class="gce-leg">
    <strong>${t(leg.state==='returned'?'backAgain':'outside')}</strong>
    <span>${bdi(leg.carrier)} · ${stamp(leg.sent)}</span>
    <span>${t('trackingHere')} · ${bdi(leg.tracking,'ltr')}</span>
    ${leg.finished?`<small>${stamp(leg.finished)} ${bdi(leg.return_note||'')}</small>`:''}
    ${staff?button(t('receiptPhoto'),'data-gce-slip'):''}
    ${staff&&leg.outcome?button(t('returnPhoto'),'data-gce-return-proof'):''}
  </div>`;
}
// A label is a local printout of a ready forwarding request. Both the request
// card and the handoff form use this same gate, independent of recording a trip.
export function canLabel(r){
  return r?.available && r.current?.mode==='forward' && !!r.current.request &&
    r.manifest?.ready && !!r.manifest.version && r.manifest.lines?.length>0 &&
    (r.local_delivery ? r.local_delivery.state==='carrier' : r.ready && !r.assigned);
}
export function labelSlot(r){
  if(!canLabel(r))return '';
  return `<div class="gce-label-slot">
    ${button(t(r.local_delivery?'reprintLabels':'deliveryLabels'),'data-label-open aria-expanded="false"')}
    <div data-label-panel hidden></div>
  </div>`;
}
export function bindLabels(c,host,r){
  const toggle=host.querySelector('[data-label-open]'),panel=host.querySelector('[data-label-panel]');
  if(!toggle||!panel)return;
  toggle.onclick=async()=>{
    if(!c.current()||c.busy||toggle.disabled)return;
    panel.hidden=!panel.hidden;
    toggle.setAttribute('aria-expanded',String(!panel.hidden));
    if(panel.hidden||panel.querySelector('[data-label-editor]'))return;
    toggle.disabled=true;
    panel.textContent=window.GCTools.t('wait');
    try{
      const load=window.GCTools.importTool||(path=>import(path));
      const labels=await load('/app/iraq-labels.js?v=20261226-1');
      if(c.current()&&panel.isConnected)await labels.mount(c,panel,r,{cityText,formatMobile,canLabel});
    }catch{
      if(panel.isConnected)panel.textContent=window.GCTools.t('error');
    }finally{toggle.disabled=false}
  };
}
function details(r, staff){
  const req = r.current;
  const canRelease = staff && r.ready && !r.assigned && req.request && req.mode!=='hold' &&
    (r.gc || r.name) && window.gcCargoOps?.delivery && window.gcCargoKit?.state?.can?.erbil;
  return `<section class="gce-current" data-state="${esc(req.mode)}">
    <small>${t('already')} · ${source(req.source)} · ${stamp(req.at)}</small>
    <strong>${icon(req.mode)}${modeLabel(req.mode,staff)}</strong>
    ${req.mode==='forward' ? contact(req) : `<span>${t(req.mode+'Hint')}</span>`}
    ${req.combined ? `<span>${t('joined')}</span>` : ''}
    ${deliveryNote(r,staff)}
    ${staff?labelSlot(r):''}
    ${!staff&&req.mode==='hold'?`<small>${t('holdAlert')}</small>`:''}
    ${canRelease?'<small>'+t(req.mode==='forward'?'finalOnly':'proofHint')+'</small>':''}
    <div class="gce-actions">
      ${staff&&req.mode==='forward'&&r.manifest?.ready&&!r.assigned&&!r.local_delivery?button(t('sendLocal'),'data-iraq="send"','gce-main'):''}
      ${staff&&r.local_delivery?.state==='carrier'&&r.manifest?.ready?
        button(t('actualDelivery'),'data-iraq="delivered"','gce-main')+button(t('bringBack'),'data-iraq="returned"'):''}
      ${canRelease?button(t(req.mode==='forward'?'actualDelivery':'handover'),'data-gce-handover',req.mode==='forward'?'':'gce-main'):''}
      ${r.assigned?'':button(t('edit'),'data-choice-edit')}
    </div>
  </section>`;
}
const history = rows => !rows?.length ? '' : `<details class="gce-history"><summary>${t('history')}</summary>${rows.map(h=>
  `<div><span>${modeLabel(h.mode,true)} · ${source(h.source)}${h.operator?' · '+bdi(h.operator):''}</span>${stamp(h.at)}</div>`
).join('')}</details>`;

export const savedSlots = ['home','shop','office'];
export const slotLabel = key => local({
  home:['ماڵ','المنزل','Home'],shop:['دوکان','المتجر','Shop'],office:['ئۆفیس','المكتب','Office']
}[key]);
export function addressFields(active={}){
  const other = !!active.city && !cities.some(c=>c[1]===active.city);
  return `<label>${t('city')}<select name="city" required>${option('',t('choose'))}
        ${cities.map(c=>option(c[1],local(c),active.city)).join('')}
        ${option('other',t('other'),other?'other':'')}</select></label>
      <label data-gce-other hidden>${t('writeCity')}<input name="other" dir="auto" maxlength="42" value="${esc(other?active.city:'')}" required></label>
      <label class="gce-wide">${t('address')}<input name="address" dir="auto" maxlength="200" value="${esc(active.address)}" required></label>`;
}
function shortcuts(r){
  const available=savedSlots.filter(key=>r.saved_slots?.includes(key));
  return available.length?`<div class="gce-wide gce-slots" data-gce-slots>
    <small>${t('myPlaces')}</small>
    <div class="gce-actions">${available.map(key=>button(slotLabel(key),`data-gce-pick="${key}"`)).join('')}</div>
  </div>`:'';
}
function editor(r, staff, contact, from){
  const active = r.current || {};
  const mode = active.mode || (r.is_held ? 'hold' : '');
  return `<form data-gce-form autocomplete="off" novalidate>
    <fieldset class="gce-modes"><legend>${t(staff?'staffLead':'lead')}</legend>
      ${['forward','hold','pickup'].map(key=>`<label>
        <input type="radio" name="mode" value="${key}" ${key===mode?'checked':''} required>
        <span><strong>${modeLabel(key,staff)}</strong><small>${t(key+'Hint')}</small></span>${icon(key)}
      </label>`).join('')}
    </fieldset>
    <div class="gce-grid" data-gce-address hidden>
      ${from ? button(t('useAddress')+' '+bdi(from.code,'ltr'),'data-gce-reuse','gce-wide') : ''}
      ${!staff?shortcuts(r):''}
      ${addressFields(active)}
      ${contact ? button(t('myContact')+' · '+bdi('••• '+contact.phone.slice(-4),'ltr'),'data-gce-self','gce-wide') : ''}
      <label>${t('recipient')}<input name="recipient" dir="auto" maxlength="100" value="${esc(active.recipient)}" required></label>
      <label>${t('phone')}<input name="phone" dir="ltr" type="tel" inputmode="tel" maxlength="24" placeholder="07XX XXX XXXX" value="${esc(active.phone)}" required></label>
    </div>
    ${r.held?.length ? `<section class="gce-combine" data-gce-combine hidden>
      <strong>${t('otherLoads')}</strong>
      ${r.held.map(row=>`<div>${loadName(row.code)} · ${bdi(row.goods)} (${bdi(row.lines,'ltr')})</div>`).join('')}
      <label class="gce-check"><input type="checkbox" name="combine"><span>${t('join')}</span></label>
      <small>${t('joinHint')}</small></section>` : ''}
    ${staff?`<label>${t('requestSource')}<select name="source" required>${option('',t('choose'))}
      ${['phone','whatsapp','office'].map(v=>option(v,source(v))).join('')}</select></label>`:''}
    <label class="gce-check gce-consent" data-gce-pay hidden>
      <input type="checkbox" name="pays"><span>${t(staff?'staffPay':'payAccept')}</span>
    </label>
    ${staff?`<label class="gce-check"><input type="checkbox" name="confirmed" required><span>${t('confirmed')}</span></label>`:''}
    <div role="alert" data-gce-message hidden></div>
    <div class="gce-actions"><button class="gce-btn gce-main" type="submit">${t('submit')}</button>
      ${r.current ? button(t('cancel'),'data-choice-cancel') : ''}</div>
  </form>`;
}

function formData(f, r, staff) {
  const get = name => f.elements.namedItem(name);
  const fail = (name, key='check') => {
    const field = name==='mode' ? f.querySelector('input[name=mode]') : get(name);
    field.setAttribute('aria-invalid','true');
    field.focus();
    throw Error(key);
  };
  const mode = get('mode').value;
  if (!mode) fail('mode');
  const value = {mode,version:r.version,confirmed:true,customer_pays:false,
    combine:mode!=='hold' && !!get('combine')?.checked};
  if (mode==='forward') {
    const city = get('city').value;
    if (!city) fail('city');
    value.city = city==='other' ? get('other').value.trim() : city;
    if (value.city.length<2) fail('other');
    value.address = get('address').value.trim();
    if (value.address.length<4) fail('address');
    value.recipient = get('recipient').value.trim();
    if (value.recipient.length<2) fail('recipient');
    value.phone = formatMobile(get('phone').value);
    if (!value.phone) fail('phone','badPhone');
    if (!get('pays').checked) fail('pays','consent');
    value.customer_pays = true;
  }
  if (staff) {
    value.source = get('source').value;
    if (!value.source) fail('source');
    if (!get('confirmed').checked) fail('confirmed','staffCheck');
  }
  return value;
}

// One open customer panel or staff dialog owns the response and the retry key.
export function mount({host,item,call,active,initial,staff=false,profile,addressSource,changed,busy,release,staffBind,session={}}) {
  let live = true, serial = 0, saving = false;
  let localize, pendingLanguage = false;
  const current = () => live && active() && host.isConnected;
  const original = item;
  const contact = !staff && myContact(profile);
  host.classList.add('gc-erbil');
  host.setAttribute('translate','no');
  function show(html){
    host.innerHTML = html;
    host.lang = lang();
    host.dir = lang()==='en'?'ltr':'rtl';
  }
  function bindForm(f,r,from,draft) {
    const q = sel => f.querySelector(sel);
    // A language switch replaces only the rendering. Copy live controls by
    // name, including temporarily hidden fields, without persisting a draft.
    if (draft) for (const field of f.querySelectorAll('input,select')) {
      const prior = draft.form.elements.namedItem(field.name);
      if (field.type==='radio') field.checked = prior.value===field.value;
      else if (field.type==='checkbox') field.checked = prior.checked;
      else field.value = prior.value;
    }
    const reuse = q('[data-gce-reuse]');
    const slots=q('[data-gce-slots]');
    const {city,other,address} = f.elements;
    const hasPlace = () => Boolean(city.value || other.value || address.value);
    const sync = () => {
      const mode = f.elements.namedItem('mode').value;
      q('[data-gce-address]').hidden = mode!=='forward';
      q('[data-gce-other]').hidden = city.value!=='other';
      if (reuse) reuse.hidden = hasPlace();
      if (slots) slots.hidden = hasPlace();
      q('[data-gce-pay]').hidden = mode!=='forward';
      const combine = q('[data-gce-combine]');
      if (combine) combine.hidden = !mode || mode==='hold';
      for (const el of f.querySelectorAll('input,select')) el.disabled = !!el.closest('[hidden]');
    };
    const msg = q('[data-gce-message]');
    const warn = reason => {
      if (reason==='noAddress' && reuse) reuse.after(msg);
      else q('.gce-actions').before(msg);
      msg.dataset.reason=reason;
      msg.textContent=t(reason);
      msg.hidden=false;
      if (reason==='conflict') {
        msg.insertAdjacentHTML('beforeend',button(t('again'),'data-choice-retry'));
        q('[data-choice-retry]').onclick=()=>read(r.item);
        q('[type=submit]').disabled=true;
      }
    };
    const applyPlace=dest=>{
      if (!dest?.city || !dest?.address || dest.address.length>200 || dest.city.length>42) throw Error('noAddress');
      city.value=cityValue(dest.city);
      other.value='';
      if (!city.value || city.value==='other') {city.value='other';other.value=dest.city;}
      address.value=dest.address;
      address.dispatchEvent(new Event('input',{bubbles:true}));
      address.focus();
    };
    let picking=0;
    for (const pick of f.querySelectorAll('[data-gce-pick]')) pick.onclick=async()=>{
      if (!current() || saving || hasPlace() || f.elements.mode.value!=='forward') return;
      const seq=++picking;
      const valid=()=>seq===picking && current() && f.isConnected && !saving && !hasPlace() && f.elements.mode.value==='forward';
      const slot=pick.dataset.gcePick;
      pick.textContent=t('loading');
      try {
        const out=await call('delivery_preferences',{customer:profile.id,value:{op:'pick',slot}});
        if (valid()) applyPlace(out.preferences?.place);
      } catch {if(valid())warn('noAddress')}
      finally {pick.textContent=slotLabel(slot)}
    };
    if (reuse) reuse.onclick = async () => {
      if (!current() || saving || reuse.disabled || hasPlace() || f.elements.mode.value!=='forward') return;
      const seq=++picking;
      const label = [...reuse.childNodes];
      reuse.disabled = true;
      reuse.textContent = t('loading');
      try {
        const result = await call('erbil_choice',{item:from.item});
        const dest = result.current;
        if (seq!==picking || !current() || !f.isConnected || saving || reuse.hidden || hasPlace() || f.elements.mode.value!=='forward') return;
        if (result.item!==from.item || !result.available || dest?.mode!=='forward') throw Error('noAddress');
        applyPlace(dest);
      } catch {
        if (seq===picking && current() && f.isConnected && !saving && !hasPlace() && f.elements.mode.value==='forward') warn('noAddress');
      } finally {
        reuse.replaceChildren(...label);
        reuse.disabled = false;
      }
    };
    const self = q('[data-gce-self]');
    let {previous,last,key} = draft || {};
    const selfLabel = self && [...self.childNodes];
    if (previous && self) self.textContent=t('undo');
    if (self) self.onclick = () => {
      if (!current() || saving || f.elements.mode.value!=='forward') return;
      const {recipient,phone} = f.elements;
      const prior = {name:recipient.value,phone:phone.value};
      const insert = previous || contact;
      recipient.value = insert.name;
      phone.value = insert.phone;
      previous = previous ? null : prior;
      if (previous) self.textContent = t('undo');
      else self.replaceChildren(...selfLabel);
      f.oninput({target:self});
    };
    f.oninput = e => {
      if ([city,other,address].includes(e?.target) || e?.target?.name==='mode') ++picking;
      sync();
      if (!e) return;
      if (!q('[data-choice-retry]')) msg.hidden = true;
      for (const el of f.querySelectorAll('[aria-invalid]')) el.removeAttribute('aria-invalid');
      const name = e.target.name;
      if (previous && (name==='recipient'||name==='phone')) {
        previous = null;
        self.replaceChildren(...selfLabel);
      }
      if (!['pays','confirmed','source'].includes(name)) f.elements.namedItem('pays').checked=false;
      if (staff && name!=='confirmed') f.elements.namedItem('confirmed').checked=false;
    };
    f.onchange = sync;
    sync();
    const priorWarning = draft?.form.querySelector('[data-gce-message]:not([hidden])');
    if (priorWarning) warn(priorWarning.dataset.reason);
    if (!staff) localize = () => render(r,session.edit,false,{form:f,previous,last,key});
    f.onsubmit = async e => {
      e.preventDefault();
      if (!current() || saving) return;
      let value;
      try { value = formData(f,r,staff); }
      catch (err) { warn(labels[err.message]?err.message:'check');return; }
      // A retry after a lost response reuses the same intent. A change gets a fresh key.
      const signature=JSON.stringify(value);
      if (signature!==last) {key=crypto.randomUUID();last=signature}
      saving=true;
      busy?.(true);
      const submit=q('[type=submit]');
      const fields=[...host.querySelectorAll('input,button,select')];
      for(const el of fields) el.disabled=true;
      submit.textContent=t('loading');
      msg.hidden=true;
      let saved,stale=false;
      try {
        saved = await call('erbil_request',{item:r.item,key,value});
        if (saved?.saved!==key) throw Error('unavailable');
      } catch (err) {
        saved=null;
        if (!current()) return;
        stale=err.status===409 || err.status===403;
        warn(stale?'conflict':err.status===400?'check':err.status===429?'limited':'error');
      } finally {
        saving=false;
        busy?.(false);
        if(current()&&f.isConnected) {
          for(const el of fields) el.disabled=false;
          sync();
          submit.disabled=stale;
          submit.textContent=t('submit');
        }
      }
      if (pendingLanguage && !saved && current()) localize?.();
      pendingLanguage=false;
      if (!saved || !current()) return;
      changed?.(Array.isArray(saved.items)?saved.items:[r.item],value.mode);
      await read(r.item,true);
    };
  }
  function render(r, edit=false, success=false, draft=null) {
    if (!current()) return;
    session.data=r;
    session.edit=edit;
    const from = !staff && !r.assigned && !r.current?.city && addressSource?.(r.item);
    const content = !r.available ? `<p>${t(r.delivered?'delivered':'missing')}</p>` :
      overview(r,staff)+
      (r.next && !r.assigned && !edit ? `<div class="gce-note"><strong>${t('newer')} · ${loadName(r.next.code)}</strong>
        ${button(t('reviewNext'),'data-choice-next')}</div>`:'')+
      (r.current && !edit ? details(r,staff) : r.assigned ? '' : editor(r,staff,contact,from))+
      (edit ? '' : history(r.history));
    show((r.item && r.item!==original?button(t('back'),'data-choice-return'):'')+
      (success?`<div class="gce-saved" role="status">${t('done')}</div>`:'')+content);
    const on = (sel, fn) => {const el=host.querySelector(sel);if(el)el.onclick=()=>{if(current()&&!saving)fn()}};
    if(staff)staffBind?.(host,r);
    on('[data-gce-handover]',()=>release?.(r));
    on('[data-choice-return]',()=>read(original));
    on('[data-choice-next]',()=>read(r.next.item));
    on('[data-choice-edit]',()=>render(r,true));
    on('[data-choice-cancel]',()=>render(r));
    const form=host.querySelector('form');
    localize = () => render(r,edit,success);
    if (form) bindForm(form,r,from,draft);
    if (success) host.querySelector('[role=status]')?.scrollIntoView({block:'nearest'});
  }
  async function read(id,success=false) {
    if (!current() || saving) return;
    const seq=++serial;
    session.data=null;session.edit=false;localize=null;
    show(`<span role="status">${t('loading')}</span>`);
    try {
      const response=await call('erbil_choice',{item:id});
      if (!current() || seq!==serial) return;
      if (typeof response?.available!=='boolean' || (response.available && (response.item!==id || !response.version))) throw Error('unavailable');
      render({...response,item:id},false,success);
    } catch {
      if (!current() || seq!==serial) return;
      show(`<span role="alert">${success?t('done')+' ':''}${t('error')}</span>${button(t('again'),'data-choice-retry')}`);
      host.querySelector('[data-choice-retry]').onclick=()=>read(id);
    }
  }
  if (initial) render(initial,!!session.edit);
  else void read(item);
  return {
    close(){live=false;serial++;localize=null;host.replaceChildren();host.classList.remove('gc-erbil')},
    relabel(){if (saving) pendingLanguage=true; else if (current()) localize?.()},
    clear(){if (!current())return;host.querySelectorAll('[aria-invalid]').forEach(el=>el.removeAttribute('aria-invalid'))},
  };
}

// Staff entry points. No new data is fetched when simply navigating between tabs.
export async function load(c,p) {
  if (p.item) {
    const data = await c.call('erbil_choice',{item:p.item});
    if(typeof data.available!=='boolean'||(data.available&&(data.item!==p.item||!data.version)))throw Error('unavailable');
    return {detail:true,data:{...data,item:p.item}};
  }
  const data = await c.call('erbil_board',{tab:p.tab||'all',find:cityValue(p.find)||'',city:p.city||'',skip:p.skip||0,days:p.days||0});
  if (!Array.isArray(data.rows)||!data.counts||!Array.isArray(data.cities)) throw Error('unavailable');
  return data;
}
const tabs = {all:'all',review:'reviewTab',waiting:'waiting',forward:'forwardTab',unsent:'unsent',carrier:'transitTab',returned:'returnTab',pickup:'pickupTab',hold:'holdTab',next:'next'};
function ageLabel(n){
  if(n===0)return t('today');
  if(n===1)return t('oneDay');
  if(lang()==='ar'&&n===2)return 'يومان';
  return bdi(n,'ltr')+' '+(lang()==='ar'&&n<=10?'أيام':t('days'));
}
function ageFilter(r){
  if(!r.ages)return '';
  return `<div class="gce-ages" role="group" aria-label="${t('ages')}"><small>${t('ages')}</small>
    ${[0,3,7,14].map(day=>button(`<span>${day?bdi(day+'+','ltr')+' '+(lang()==='ar'&&day<=10?'أيام':t('days')):t('all')}</span>
      <b>${bdi(r.ages[day]||0,'ltr')}</b>`,`data-gce-days="${day}" aria-pressed="${r.days===day}"`)).join('')}</div>`;
}
function row(b,index) {
  return `<article class="gce-row" data-state="${esc(b.transit||b.mode)}">
    <div class="gce-summary">
      <div><strong>${b.gc_code?bdi(b.gc_code,'ltr')+' · ':''}${bdi(b.customer_label||'—')}</strong> · ${loadName(b.load_code)}</div>
      <small>${bdi(b.goods)} · ${quantity(b)}</small>
      ${Number.isInteger(b.age_days)?`<span class="gce-age" data-age="${b.age_days>=14?14:b.age_days>=7?7:b.age_days>=3?3:0}">${t('age')} · ${ageLabel(b.age_days)}</span>`:''}
      <small>${[source(b.source),stamp(b.created_at||b.present_at)].filter(Boolean).join(' · ')}</small>
    </div>
    <div class="gce-status">
      <strong>${t(tabs[b.transit||b.mode])}${b.city?' · '+bdi(cityText(b.city)):''}</strong>
      ${b.tracking?`<small>${bdi(b.carrier)} · ${bdi(b.tracking,'ltr')}</small>`:''}
      ${b.next_arrived ? `<span class="gce-fresh">${t('newer')}</span>` : ''}
      ${b.combined?`<small>${t('joined')}</small>`:''}
      ${b.transit ? stamp(b.finished_at||b.sent_at) : b.attention && b.attention!=='new_load' ? `<span class="gce-action">${t(b.attention)}</span>`:
       b.assigned || !b.ready || b.mode!=='hold' ? `<small>${t(b.assigned?'route':b.ready?'ready':'partial')}</small>` : ''}
    </div>
    ${button(t('open'),`data-gce-open="${index}" aria-label="${esc(t('open')+' '+(b.gc_code||b.customer_label||'')+' '+b.load_code)}"`)}
  </article>`;
}
export function draw(c,r) {
  if (r.detail) return `<div class="gc-erbil">${button(t('review'),'data-gce-back')}<div data-gce-detail></div></div>`;
  const p=c.params;
  const primary=['all','review','unsent','next','carrier','returned'];
  const choices=main=>Object.entries(tabs).filter(([key])=>primary.includes(key)===main).map(([tab,label])=>button(
    `${t(label)}<span>${bdi(r.counts[tab]||0)}</span>`,`data-gce-tab="${tab}" aria-pressed="${r.tab===tab}"`)).join('');
  const active=[!primary.includes(r.tab)&&t(tabs[r.tab]),p.city&&cityText(p.city),p.find].filter(Boolean);
  return `<div class="gc-erbil">
    <div class="gce-tabs">${choices(true)}</div>
    ${ageFilter(r)}
    <div class="gce-subtools">${button(t('localLog'),'data-gce-log')}
    <details class="gce-more-filters">
    <summary>${t('filters')}${active.length?' · '+bdi(active.join(' · ')):''}</summary>
    <div class="gce-tabs">${choices(false)}</div>
    <form class="gce-search" data-gce-filter>
      <label>${t('query')}<input name="find" type="search" dir="auto" maxlength="100" value="${esc(p.find)}"></label>
      <label>${t('city')}<select name="city">${option('',t('allCities'))}
        ${r.cities.map(city=>option(city,cityText(city),p.city)).join('')}</select></label>
      <button class="gce-btn gce-main" type="submit">${t('search')}</button>
    </form>
    </details></div>
    ${r.tab==='review'&&r.rows.length?`<small role="status">${t('oldest')}</small>`:''}
    ${['forward','unsent'].includes(r.tab)?`<div class="gce-note">${t('fee')}</div>`:''}
    ${r.rows.length ? r.rows.map(row).join('') : `<p role="status">${t('empty')}</p>`}
    <div class="gce-actions">
      ${r.skip>0 ? button(t('prev'),'data-gce-prev'):''}
      ${r.total?bdi((r.skip+1)+'–'+(r.skip+r.rows.length)+' / '+r.total,'ltr'):''}
      ${r.skip+r.rows.length<r.total ? button(t('more'),'data-gce-more'):''}
    </div>
  </div>`;
}
export function bind(c,r) {
  const box=c.box;
  if (r.detail) {
    const panel=mount({host:box.querySelector('[data-gce-detail]'),item:c.params.item,call:c.call,
      active:c.current,staff:true,initial:r.data,session:r,staffBind:(host,detail)=>{
        bindLabels(c,host,detail);
        for(const b of host.querySelectorAll('[data-iraq]')) b.onclick=()=>c.go({iraq:b.dataset.iraq,item:detail.item,
          ticket:detail.current.request,list:c.params.list||{}});
        for(const [sel,key] of [['[data-gce-slip]',detail.local_delivery?.id],['[data-gce-return-proof]',detail.local_delivery?.outcome]]){
          const btn=host.querySelector(sel);
          if(btn&&key)window.GCProof.show(c,btn,'iraq_proof',{key,request:detail.current.request});
        }
      },release:detail=>{
        if(!c.current()||c.busy)return;
        c.dialog.close();
        window.gcCargoOps.delivery({items:[{id:detail.item,customer_label:detail.name}],code:detail.gc,
          request:detail.current.request}).catch(()=>window.gcCargoKit?.toast(t('error'),'bad'));
      },busy:on=>{
        c.busy=on;
        box.querySelector('[data-work-refresh]').disabled=on;
        box.querySelector('[data-gce-back]').disabled=on;
        if (!on && c.pendingLang && c.current()) {
          c.pendingLang=false;
          // Avoid retaining the old form over a newly committed decision.
          queueMicrotask(()=>{if(c.current())c.refresh()});
        }
      }});
    c.cleanup=()=>panel.close();
    box.querySelector('[data-gce-back]').onclick=()=>c.go(c.params.list||{});
    return;
  }
  box.querySelector('[data-gce-log]').onclick=()=>c.go({iraq:'log',list:c.params});
  const form=box.querySelector('[data-gce-filter]');
  const filter=(tab=r.tab,days=tab===r.tab?r.days||0:0,clear=false)=>c.go({tab,days,find:clear?'':form.elements.namedItem('find').value.trim(),
    city:!clear&&['all','forward','unsent','carrier','returned'].includes(tab)?form.elements.namedItem('city').value:'',skip:0});
  for(const el of box.querySelectorAll('[data-gce-days]')) el.onclick=()=>filter(r.tab,Number(el.dataset.gceDays));
  form.onsubmit=e=>{e.preventDefault();filter()};
  form.elements.namedItem('city').onchange=e=>filter(e.target.value&&!['unsent','carrier','returned'].includes(r.tab)?'forward':r.tab,r.days||0);
  for(const el of box.querySelectorAll('[data-gce-tab]')) el.onclick=()=>filter(el.dataset.gceTab,0,el.dataset.gceTab==='all');
  for(const el of box.querySelectorAll('[data-gce-open]')) el.onclick=()=>c.go({item:r.rows[+el.dataset.gceOpen].item_id,list:c.params});
  const prev=box.querySelector('[data-gce-prev]'),next=box.querySelector('[data-gce-more]');
  if (prev) prev.onclick=()=>c.go({...c.params,skip:Math.max(0,r.skip-20)});
  if (next) next.onclick=()=>c.go({...c.params,skip:r.skip+20});
}
