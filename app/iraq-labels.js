// Loaded by staff on demand. The carrier receipt form is a sibling, never
// serialized here. Counts, a second phone and COD belong to this print job only.
const {word,esc,bdi}=window.GCTools;
const t=word({
  heading:['ستیکەری گەیاندن','ملصقات التوصيل','Delivery labels'],
  boxes:['ژمارەی کارتۆنەکان','عدد الكراتين','Carton count'],
  combined:['کۆی کارتۆنەکانی هەموو بارە پێکەوەنێردراوەکان بنووسە.','أدخل مجموع كراتين كل الشحنات المجمّعة.','Enter the total cartons across the combined loads.'],
  original:['ژمارە و بڕی پارەی ستیکەرە سەرەکییەکان بپشکنە. تەنها ئەو ستیکەرە چاپ بکەرەوە کە پێویستتە.','تحقق من العدد والمبلغ الأصليين وأعد طباعة الملصق المطلوب فقط.','Check the original count and amount. Reprint only the label you need.'],
  collect:['وەرگرتنی پارەی کاڵا','تحصيل قيمة البضاعة','Collect for goods'],
  none:['وەرمەگرە','بلا تحصيل','None'],
  chooseMoney:['شێوازی وەرگرتنی پارەی چاپی پێشوو دیاری بکە.','حدّد طريقة التحصيل في الطبعة الأصلية.','Select the original collection option.'],
  amount:['بڕی پارە','المبلغ','Amount'],
  exchange:['نرخی 1 دۆلار بە دینار','سعر الدولار بالدينار','IQD per USD'],
  due:['بڕی وەرگرتن','المبلغ المطلوب','Amount to collect'],
  once:['تەنها کارتۆنی یەکەم بڕی پارەکە پیشان دەدات.','يظهر المبلغ على الكرتون الأول فقط.','The amount appears on carton 1 only.'],
  extras:['مۆبایلی دووەم یان کۆدی چاپی پێشوو','هاتف إضافي أو رمز طباعة سابق','Second phone or previous print code'],
  phone:['مۆبایلی دووەم','هاتف إضافي','Second phone'],
  batch:['کۆدی دەستەی پێشوو','رمز الدفعة السابقة','Previous batch code'],
  automatic:['بۆ دەستەی نوێ بە بەتاڵی بهێڵەوە.','اتركه فارغاً لدفعة جديدة.','Leave blank for a new batch.'],
  view:['پێشبینینی کارتۆن','معاينة الكرتون','Preview carton'],
  only:['تەنها ئەم کارتۆنە','هذا الكرتون فقط','This carton only'],
  print:['چاپکردن','طباعة','Print'],
  pdf:['داگرتنی PDF','تنزيل PDF','Download PDF'],
  note:['ئەم زانیارییانە تەنها بۆ چاپن. پارەدان و ڕادەستکردن تۆمار ناکرێن. کرێی گەیاندن لەسەر وەرگرە.','هذه الخيارات للطباعة فقط. لا تسجّل دفعة أو تسليماً. أجرة التوصيل على المستلم.','Print only. No payment or handoff is recorded. The recipient pays the delivery fee.'],
  countError:['ژمارەی کارتۆنەکان لە 1 تا 999 بنووسە.','أدخل عدد الكراتين من 1 إلى 999.','Enter a carton count from 1 to 999.'],
  numberError:['ژمارەی کارتۆن لەناو ئەم دەستەیە هەڵبژێرە.','اختر كرتوناً ضمن هذه الدفعة.','Select a carton within this batch.'],
  phoneError:['ژمارەی مۆبایلێکی عێراقی جیاواز بنووسە.','أدخل رقم موبايل عراقياً مختلفاً.','Enter a different Iraqi mobile number.'],
  batchError:['پیتی B و 2 تا 6 ژمارە بنووسە.','أدخل B ثم من رقمين إلى 6 أرقام.','Enter B followed by 2 to 6 digits.'],
  moneyError:['بڕێکی دروست بنووسە. دینار بەبێ کەرت و دۆلار تا دوو خانە دوای فاریزە.','أدخل مبلغاً صحيحاً، بالدينار دون كسور أو بالدولار حتى منزلتين عشريتين.','Use whole dinars or US dollars with up to two decimal places.'],
  fxError:['نرخی یەک دۆلار بە دینار بنووسە، تا دوو خانە دوای فاریزە.','أدخل سعر دولار واحد بالدينار حتى منزلتين عشريتين.','Enter IQD for one US dollar with up to two decimal places.'],
  tooLong:['ناو یان ناونیشانەکە زۆر درێژە. پێش چاپ داواکارییەکە بپشکنە.','الاسم أو العنوان طويل جداً. راجع الطلب قبل الطباعة.','Name or address too long. Check the request before printing.'],
  changed:['داواکارییەکە گۆڕاوە یان زانیاری تەواو نییە. وردەکارییەکان نوێ بکەرەوە.','تغيّر الطلب أو بياناته غير مكتملة. حدّث التفاصيل.','Request changed or incomplete. Refresh the details.'],
  assets:['ستیکەرەکان ئامادە نەبوون. دووبارە هەوڵ بدە.','تعذر تجهيز الملصقات. أعد المحاولة.','Could not prepare the labels. Try again.'],
  downloaded:['فایلی چاپ ئامادەیە. لە کاتی چاپ قەبارەی ڕاستەقینە هەڵبژێرە.','ملف الطباعة جاهز. اختر الحجم الفعلي عند الطباعة.','PDF ready. Print at actual size.'],
});
const drafts=new WeakMap();
const digits=s=>String(s??'').normalize('NFKC').trim().replace(/[٠-٩۰-۹]/g,d=>String(d.charCodeAt(0)&15));
const whole=s=>/^\d{1,3}$/.test(digits(s))?Number(digits(s)):0;
const reject=(message,field)=>{throw Object.assign(Error(message),{field})};
function price(v){
  if(!v.currency)reject('chooseMoney','currency');
  if(v.currency==='none')return null;
  const grouped=s=>digits(s).replace(/٬/g,',').replace(/^\d{1,3}(,\d{3})+$/,m=>m.replace(/,/g,''));
  const format=n=>n.toLocaleString('en-US');
  if(v.currency==='IQD'){
    const iqd=grouped(v.amount);
    if(!/^\d{1,10}$/.test(iqd)||Number(iqd)<1)reject('moneyError','amount');
    return {iqd:format(Number(iqd))};
  }
  const dollars=digits(v.amount).replace(/[٫,]/g,'.');
  if(v.currency!=='USD'||!/^\d{1,7}(\.\d{1,2})?$/.test(dollars))reject('moneyError','amount');
  const [units,fraction='']=dollars.split('.');
  const cents=Number(units)*100+Number(fraction.padEnd(2,'0'));
  if(cents<1)reject('moneyError','amount');
  // A grouping mark must be followed by exactly three whole digits. Accept
  // decimal commas on phone keyboards, but never guess a per-$100 quote.
  const rate=digits(v.fx).replace(/^(\d{1,2})[,٬ ](\d{3})(?=[.٫]|$)/,'$1$2');
  const match=/^(\d{3,5})(?:[.,٫](\d{1,2}))?$/.exec(rate);
  if(!match||Number(match[1])<100)reject('fxError','fx');
  const perHundred=Number(match[1])*100+Number((match[2]||'').padEnd(2,'0'));
  // Multiply cents by hundredths of a dinar. Round once, half up, to whole IQD.
  const product=cents*perHundred;
  if(!Number.isSafeInteger(product))reject('moneyError','amount');
  const iqd=Math.floor((product+5000)/10000);
  if(iqd>9999999999)reject('moneyError','amount');
  return {iqd:format(iqd),perHundred:format(perHundred),usd:(cents/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})};
}
function check(order,v,{cityText,formatMobile,canLabel}){
  if(!canLabel(order))throw Error('changed');
  const req=order.current,city=cityText(req.city),phone=formatMobile(String(req.phone||''));
  const gc=digits(order.gc).toUpperCase();
  const id=req.request.replace(/-/g,'').toUpperCase();
  if(req.customer_pays!==true||!/^GC-[1-9]\d{0,7}$/.test(gc)||!/^[0-9A-F]{32}$/.test(id)||!phone||
     !city.trim()||!req.recipient?.trim()||!req.address?.trim())throw Error('changed');
  const count=whole(v.count),number=whole(v.number);
  if(!count)reject('countError','count');
  if(!number||number>count)reject('numberError','number');
  const amount=price(v);
  const phones=[phone.replace(/^\+964/,'0')];
  if(v.phone.trim()){
    const second=formatMobile(v.phone);
    if(!second||second===phone)reject('phoneError','phone');
    phones.push(second.replace(/^\+964/,'0'));
  }
  // Requests may combine several loads. Derive one stable batch from the
  // request, not whichever incoming item opened the dialog. Older short B
  // numbers can be entered explicitly to match an existing printed run.
  const previous=digits(v.batch).toUpperCase();
  if(previous&&!/^B\d{2,6}$/.test(previous))reject('batchError','batch');
  const batch=previous||'B'+id.slice(-10);
  return {gc,batch,count,number,phones,amount,city,recipient:req.recipient,address:req.address};
}
function sameRequest(old,next){
  return old.item===next.item&&old.current.request===next.current.request&&
    old.manifest.version===next.manifest.version&&old.gc===next.gc&&
    old.local_delivery?.id===next.local_delivery?.id&&
    ['city','recipient','phone','address','combined','customer_pays'].every(k=>old.current[k]===next.current[k]);
}
function exportPdf(pages,signal){
  return new Promise((resolve,reject)=>{
    const worker=new Worker('/app/iraq-label-pdf-worker.js?v=20261226-1');
    const stop=()=>{worker.terminate();clearTimeout(timer);signal.removeEventListener('abort',fail)};
    const fail=()=>{stop();reject(Error('assets'))};
    const timer=setTimeout(fail,90000);
    signal.addEventListener('abort',fail,{once:true});
    worker.onerror=worker.onmessageerror=fail;
    worker.onmessage=({data})=>{
      if(data?.file?.type!=='application/pdf'||!data.file.size)return fail();
      stop();resolve(data.file);
    };
    worker.postMessage(pages);
  });
}
function download(blob,batch,range){
  const link=document.createElement('a'),url=URL.createObjectURL(blob);
  link.href=url;
  link.download='Globall-Cloud-Erbil-'+batch+'-'+range+'.pdf';
  document.body.append(link);
  link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
let leftover=null;
export function printPages(pages,signal,render){
  leftover?.();
  const root=document.documentElement;
  const sheet=document.createElement('div'),style=document.createElement('style');
  sheet.id='gciThermalSheet';sheet.translate=false;
  sheet.setAttribute('aria-hidden','true');
  style.textContent='@page{size:100mm 150mm;margin:0}';
  for(const page of pages){
    const section=document.createElement('section');
    section.append(render(page));
    sheet.append(section);
  }
  let timer;
  function tidy(){
    leftover=null;
    clearTimeout(timer);
    root.classList.remove('gci-printing');
    sheet.remove();style.remove();
    window.removeEventListener('pointerdown',tidy,true);
    window.removeEventListener('keydown',tidy,true);
    signal.removeEventListener('abort',tidy);
  }
  document.head.append(style);
  document.body.append(sheet);
  root.classList.add('gci-printing');
  signal.addEventListener('abort',tidy,{once:true});
  leftover=tidy;
  try{window.print()}catch(e){tidy();throw e}
  // An iPhone reports the end of printing while its print window is still open and draws the page again when the paper
  // is changed there. The labels stay, unseen, until the page is touched.
  if(leftover===tidy)timer=setTimeout(()=>{
    window.addEventListener('pointerdown',tidy,{capture:true,once:true});
    window.addEventListener('keydown',tidy,{capture:true,once:true});
  },600);
}

function controls(v,order,combined){
  const input=(name,mode='numeric',limit=3)=>`<input name="${name}" dir="ltr" inputmode="${mode}"
    autocomplete="off" maxlength="${limit}" value="${esc(v[name])}">`;
  return `<section data-label-editor translate="no">
    <div class="gci-title"><strong>${t('heading')}</strong>${bdi('100 × 150 mm','ltr')}</div>
    ${order.local_delivery?`<small>${t('original')}</small>`:combined?`<small>${t('combined')}</small>`:''}
    <div class="gci-body">
      <div class="gci-settings">
        <label>${t('boxes')}${input('count')}</label>
        <label>${t('collect')}<select name="currency">
          ${!v.currency?`<option selected disabled value="">${t('choose')}</option>`:''}
          ${['none','IQD','USD'].map(k=>`<option value="${k}"${k===v.currency?' selected':''}>${k==='none'?t('none'):k==='USD'?'USD → IQD':'IQD'}</option>`).join('')}
        </select></label>
        <label data-amount hidden><span>${t('amount')} · <bdi data-unit></bdi></span>${input('amount','decimal',16)}</label>
        <label data-fx hidden>${t('exchange')}${input('fx','decimal',16)}</label>
        <div data-collect class="gci-full" hidden>
          <small data-hundred dir="ltr" hidden></small>
          <div>${t('due')}</div><strong dir="ltr"></strong><small>${t('once')}</small>
        </div>
        <details class="gci-full"><summary>${t('extras')}</summary>
          <label>${t('phone')}${input('phone','tel',22)}</label>
          <label>${t('batch')}${input('batch','text',7)}<small>${t('automatic')}</small></label>
        </details>
        <small class="gci-full">${t('note')}</small>
      </div>
      <div class="gci-preview">
        <div class="gci-counter">
          <button type="button" class="gce-btn" data-label-prev aria-label="${t('prev')}">−</button>
          <label><span>${t('view')}</span>${input('number')}</label>
          <button type="button" class="gce-btn" data-label-next aria-label="${t('next')}">+</button>
        </div>
        <div data-label-art></div>
        <label class="gce-check" data-choice-one><input type="checkbox" name="one"${v.one?' checked':''}>${t('only')}</label>
      </div>
      <div data-label-status role="status"></div>
      <div class="gci-export">
        <button type="button" class="gce-btn gce-main" data-label-print>${t('print')}</button>
        <button type="button" class="gce-btn" data-label-pdf>${t('pdf')}</button>
      </div>
    </div>
  </section>`;
}
export async function mount(c,panel,order,helpers){
  const load=window.GCTools.importTool||(path=>import(path));
  const {artwork,ready,vector}=await load('/app/iraq-label-art.js?v=20261226-1');
  if(!c.current()||!panel.isConnected)return;
  const req=order.current,prior=drafts.get(c);
  const combined=req.combined||new Set(order.manifest.lines.map(x=>x.load)).size>1;
  const count=!combined&&!order.local_delivery&&order.expected>0?String(order.expected):'';
  const v=prior?.request===req.request&&prior.gc===order.gc?prior:{
    request:req.request,gc:order.gc,count,number:'1',one:!!order.local_delivery,
    phone:'',batch:'',currency:order.local_delivery?'':'none',amount:'',fx:''};
  if(order.local_delivery&&v.sent!==order.local_delivery.id){
    v.sent=order.local_delivery.id;v.one=true;
  }
  drafts.set(c,v);
  panel.innerHTML=controls(v,order,combined);
  const q=sel=>panel.querySelector(sel);
  const field=name=>q('[name="'+name+'"]');
  const art=q('[data-label-art]'),status=q('[data-label-status]');
  const pdf=q('[data-label-pdf]'),print=q('[data-label-print]');
  const next=q('[data-label-next]'),prev=q('[data-label-prev]');
  const current=()=>panel.isConnected&&c.current();
  const abort=new AbortController();
  const cleanup=c.cleanup;
  c.cleanup=()=>{abort.abort();cleanup?.()};
  const show=(key,bad=false)=>{
    status.textContent=key?t(key):'';
    status.hidden=!key;
    status.setAttribute('role',bad?'alert':'status');
  };
  const report=err=>{
    const key=err?.message||'';
    if(err?.field)field(err.field).setAttribute('aria-invalid','true');
    show(['countError','numberError','phoneError','batchError','chooseMoney','moneyError','fxError','tooLong','changed'].includes(key)?key:'assets',true);
  };
  let loaded=false,stale=false;
  function update(){
    if(!current())return;
    const total=whole(v.count),n=whole(v.number),due=!!v.currency&&v.currency!=='none';
    q('[data-amount]').hidden=!due;
    q('[data-fx]').hidden=v.currency!=='USD';
    q('[data-unit]').textContent=due?v.currency:'';
    q('[data-collect]').hidden=true;
    q('[data-choice-one]').hidden=total<=1;
    for(const input of panel.querySelectorAll('[aria-invalid]'))input.removeAttribute('aria-invalid');
    prev.disabled=n<=1;
    next.disabled=!total||n>=total;
    print.disabled=pdf.disabled=true;
    art.replaceChildren();
    if(stale){show('changed',true);return}
    if(!loaded){show('wait');return}
    try{
      const data=check(order,v,helpers);
      const page=artwork(data,n);
      art.append(vector(page));
      if(data.amount){
        const quote=q('[data-hundred]');
        quote.hidden=!data.amount.perHundred;
        quote.textContent=data.amount.perHundred?'100 USD = '+data.amount.perHundred+' IQD':'';
        q('[data-collect] strong').textContent=data.amount.iqd+' IQD';
        q('[data-collect]').hidden=false;
      }
      const pages=v.one?1:total;
      print.textContent=t('print')+' ('+pages+')';
      pdf.textContent=t('pdf')+' ('+pages+')';
      show('');
      print.disabled=pdf.disabled=false;
    }catch(e){report(e)}
  }
  panel.oninput=event=>{
    const el=event.target;
    if(!el.name||c.busy||!current())return;
    if(el.name==='currency'&&el.value!==v.currency){
      field('amount').value=v.amount='';
      field('fx').value=v.fx='';
    }
    v[el.name]=el.type==='checkbox'?el.checked:el.value;
    if(el.name==='count'&&whole(v.number)>whole(v.count))field('number').value=v.number='1';
    update();
  };
  const move=step=>{field('number').value=v.number=String(whole(v.number)+step);update()};
  prev.onclick=()=>move(-1);
  next.onclick=()=>move(1);
  async function generate(asFile){
    if(!current()||c.busy||panel.hidden||!loaded||stale)return;
    const enabled=[...c.box.querySelectorAll('input:enabled,button:enabled,select:enabled')];
    c.busy=true;
    enabled.forEach(el=>el.disabled=true);
    show('wait');
    try{
      const data=check(order,v,helpers);
      const pages=[];
      const first=v.one?data.number:1,last=v.one?data.number:data.count;
      for(let n=first;n<=last;n++){
        if(!current())return;
        pages.push(artwork(data,n));
        if(n%20===0)await new Promise(done=>setTimeout(done,0));
      }
      const file=asFile?await exportPdf(pages,abort.signal):null;
      if(!current())return;
      // Recheck after preparing the file, just before releasing it. In
      // particular do not print a previous address after an edit or return.
      const latest=await c.call('erbil_choice',{item:order.item});
      if(!current())return;
      if(!helpers.canLabel(latest)||!sameRequest(order,latest))throw Error('changed');
      if(asFile)download(file,data.batch,v.one?'C'+String(data.number).padStart(3,'0'):pages.length+'-labels');
      else printPages(pages,abort.signal,vector);
      show(asFile?'downloaded':'');
    }catch(e){
      if(current()){
        stale=e.message==='changed';
        report(e);
      }
    }finally{
      enabled.forEach(el=>el.disabled=false);
      if(stale){art.replaceChildren();pdf.disabled=print.disabled=true}
      c.busy=false;
      if(c.pendingLang&&current()){c.pendingLang=false;c.draw(false,true)}
    }
  }
  print.onclick=()=>generate(false);
  pdf.onclick=()=>generate(true);
  update();
  ready().then(()=>{
    loaded=true;
    update();
    if(current()&&!panel.hidden&&!panel.contains(document.activeElement)){
      // Only scroll the dialog body. scrollIntoView can also move the fixed
      // outer dialog and clip its title and close control on a phone.
      c.box.scrollTop+=panel.getBoundingClientRect().top-c.box.getBoundingClientRect().top-10;
    }
  }).catch(()=>{
    if(!current())return;
    panel.replaceChildren();
    const message=document.createElement('p');
    message.setAttribute('role','alert');
    message.textContent=t('assets');
    panel.append(message);
  });
}
