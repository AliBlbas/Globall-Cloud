// Optional follow-up on domestic waybills. All amounts come from the
// verified waybill or a remittance receipt. Printing cannot post money.
const {word,esc,bdi,instant,amount,grid,tools,btn,field,select,card,save,info,title}=window.GCTools;
const t=word({
  expected:['بەهای کاڵا','قيمة البضاعة','Goods value'],
  received:['گەڕاوەتەوە','المستلم من الشركة','Remitted'],
  outstanding:['ماوە لەسەر کۆمپانیا','المتبقي على الشركة','Still owed'],
  inTransit:['بەهای کاڵای لە ڕێگا','قيمة البضاعة في الطريق','Value in transit'],
  unpriced:['بڕەکە دیاری نەکراوە','بلا مبلغ مؤكد','Amount needed'],
  transit:['لە ڕێگایە','في الطريق','In transit'],
  carrier:['لای کۆمپانیای گەیاندنە','لدى شركة التوصيل','With carrier'],
  delivered:['دراوەتە کڕیار','استلمها الزبون','Delivered to customer'],
  returned:['کاڵا گەڕاوەتەوە','بضاعة مرتجعة','Goods returned'],
  review:['پێویستی بە پشکنینە','بحاجة إلى مراجعة','Check delivery'],
  due:['پارەی ماوە','مبالغ مستحقة','Outstanding'],
  partial:['بەشێکی گەڕاوەتەوە','تحصيل جزئي','Partly remitted'],
  open:['چاوەڕوانی پارە','بانتظار التحصيل','Awaiting payment'],
  settled:['تەواو گەڕاوەتەوە','تحصيل كامل','Fully remitted'],
  rules:['تەنها بەهای کاڵا بە دینار تۆمار بکە. کرێی گەیاندن جیایە. ئەم تۆمارە باڵانسی کڕیار و سندوق ناگۆڕێت.',
    'سجّل قيمة البضاعة بالدينار فقط. أجرة التوصيل منفصلة. لا يغيّر هذا السجل رصيد الزبون أو الصندوق.',
    'Record the goods value in IQD. Delivery fees are separate. This record leaves customer balances and cash drawers unchanged.'],
  scope:['کاڵای گەیەندراو بە بەهای پشتڕاستکراو','البضاعة المسلّمة بقيمة مؤكّدة','Delivered goods with confirmed value'],
  waybills:['وەسڵەکانی ناردن','بوالص الشحن','Waybills'],
  waybill:['ژمارەی وەسڵی ناردن','رقم بوليصة الشحن','Waybill number'],
  searchFor:['تراک، GC یان کۆمپانیا','التتبع أو GC أو الشركة','Tracking, GC or carrier'],
  justCarrier:['حیسابی ئەم کۆمپانیایە','حساب هذه الشركة','View this carrier'],
  clear:['هەموو کۆمپانیاکان','كل الشركات','All carriers'],
  detail:['وردەکاری','التفاصيل','Details'],
  addValue:['پشتڕاستکردنەوەی بەها','تأكيد قيمة البضاعة','Confirm goods value'],
  addCash:['تۆمارکردنی پارەی گەڕاوە','تسجيل المبلغ المستلم','Record remittance'],
  actual:['پارەی ئەم وەسڵە بە دینار','المستلم بهذا الوصل بالدينار','Amount on this receipt in IQD'],
  confirmValue:['بەهای کاڵام لەگەڵ وەسڵی ناردن پشکنیوە.','راجعت قيمة البضاعة على بوليصة الشحن.','I checked the goods value against the waybill.'],
  confirmCash:['ئەم پارەیەم وەرگرت و وەسڵەکەم پشکنی.','استلمت هذا المبلغ وراجعت الوصل.','I received this money and checked the receipt.'],
  receipt:['ژمارەی وەسڵی پارە یان گواستنەوە','رقم وصل القبض أو التحويل','Receipt or transfer reference'],
  duplicate_receipt:['ئەم وەسڵە پێشتر بۆ ئەم بارە تۆمار کراوە.','سُجّل هذا الوصل لهذه الشحنة مسبقاً.','This receipt is already on this waybill.'],
  moneyInvalid:['بڕێکی تەواو بە دینار بنووسە.','أدخل مبلغاً صحيحاً بالدينار.','Enter a whole IQD amount.'],
  exceeds:['بڕەکە لە پارەی ماوە زیاترە. وەسڵەکە بپشکنە.','المبلغ أكبر من المتبقي. راجع الوصل.','Amount exceeds the remainder. Check the receipt.'],
  after:['دوای ئەم وەسڵە دەمێنێت','المتبقي بعد هذا الوصل','Remaining after this receipt'],
  history:['مێژووی تۆمارەکان','سجل الحركات','Entry history'],
  void:['هەڵوەشاندنەوە','إلغاء قيد','Reversal'],
  undo:['هەڵوەشاندنەوەی دوا تۆماری چالاک','إلغاء آخر قيد فعّال','Reverse last active entry'],
  confirmVoid:['هەڵوەشاندنەوەی ئەم تۆمارە پشتڕاست دەکەمەوە.','أؤكد إلغاء هذا القيد.','I confirm this reversal.'],
  undone:['هەڵوەشاوەتەوە','ملغى','Reversed'],
  recheck:['ئەنجامەکە نادیارە. پێش تۆمارکردنەوە مێژووەکە نوێ بکەرەوە.','تعذر التأكد من النتيجة. حدّث السجل قبل إدخاله من جديد.','Result uncertain. Refresh the history before entering it again.'],
  waiting:['تا گەیاندن پشتڕاست نەکرێتەوە، بڕەکە بە قەرز حیساب ناکرێت.','يبقى المبلغ خارج المستحقات حتى يتم تأكيد التسليم.','This amount becomes due once delivery is confirmed.'],
  excluded:['لە کۆی بڕی ماوەدا حیساب نەکراوە.','غير مشمولة في إجمالي المستحقات.','Excluded from the outstanding total.']
});
export const error=code=>['duplicate_receipt','exceeds','moneyInvalid','recheck'].includes(code)?t(code):'';
const iq=v=>amount(v,'IQD');
const digits=v=>String(v).replace(/[٠-٩۰-۹]/g,d=>String(d.charCodeAt(0)&15));
const value=s=>{
  const x=digits(s).trim().replace(/٬/g,',');
  if(!/^(?:\d{1,10}|\d{1,3}(?:,\d{3}){1,3})$/.test(x))return null;
  const n=Number(x.replace(/,/g,''));
  return n>0&&n<=9999999999?n:null;
};
const modes=['all','due','unpriced','transit','partial','settled','review','returned'];
export async function load(c,p){
  const response=await c.call('carrier_cash_board',p.shipment?{shipment:p.shipment,page:p.page||0}:
    {tab:p.mode||'all',page:p.page||0,find:p.find||'',carrier:p.carrier||''});
  if(p.shipment?(response.leg?.id!==p.shipment||!Array.isArray(response.events)):
      (!response.totals||!Array.isArray(response.rows)))throw Error('invalid');
  return {...response,tab:'carrierCash'};
}

function heading(b){
  return '<header><div><strong>'+bdi(b.tracking,'ltr')+'</strong><br>'+bdi(b.carrier)+'</div>'+
    '<span class="gc-cash-state '+(b.state==='settled'?'gb-good':(['unpriced','open','partial','review'].includes(b.state)?'gb-warn':''))+'">'+
    t(b.state)+'</span></header><small>'+bdi(b.gc,'ltr')+' · '+instant(b.sent_at)+'</small>';
}
function funds(b){
  return '<dl>'+['expected','received','outstanding'].map(k=>'<div><dt>'+t(k)+'</dt><dd>'+iq(b[k])+'</dd></div>').join('')+'</dl>';
}
function pageLinks(r){
  return !r.page&&!r.more?'':tools(r.page?btn(t('prev'),'data-cash-page="-1"'):'',r.more?btn(t('next'),'data-cash-page="1"'):'');
}
function board(p,r){
  const n=r.totals;
  return (p.carrier?tools(title(bdi(p.carrier)),btn(t('clear'),'data-cash-clear')):'')+
    '<form class="gb-form" data-cash-find>'+field(t('searchFor'),'find','search',p.find,'maxlength="80" autocomplete="off" dir="auto"')+
    '<button type="submit" class="gb-button">'+t('search')+'</button></form>'+
    title(t('scope'))+grid(card(t('outstanding'),iq(n.outstanding),t('due')+' · '+amount(n.due),n.due?'gb-warn':''),
      card(t('received'),iq(n.received),t('expected')+' · '+iq(n.expected)),
      card(t('inTransit'),iq(n.in_transit)),card(t('unpriced'),amount(n.unpriced),t('review')+' · '+amount(n.review)))+
    tools(select(t('waybills')+' · '+String(Number(n.shipments)),'status',modes.map(x=>[x,t(x)]),p.mode||'all','data-cash-mode'))+
    (r.rows.length?'<div class="gb-duo">'+r.rows.map(b=>'<article class="gb-sheet" data-cash-leg>'+heading(b)+funds(b)+
      tools(btn(t('detail'),'data-cash-view="'+esc(b.id)+'"',true),p.carrier?'':btn(t('justCarrier'),'data-cash-scope="'+esc(b.id)+'"'))+
      '</article>').join('')+'</div>':info(t('empty')))+pageLinks(r);
}
const check=label=>'<label class="gb-wide" data-cash-check><input type="checkbox" name="confirmed" required><span>'+label+'</span></label>';
function entry(b){
  const initial=b.state==='unpriced';
  if(!initial&&!['open','partial'].includes(b.state))return '';
  const label=t(initial?'addValue':'addCash');
  return '<section class="gb-sheet">'+title(label)+'<form class="gb-form" data-cash-add="'+(initial?'expected':'received')+'">'+
    field(initial?t('expected')+' · IQD':t('actual'),'iqd','text','','required maxlength="16" inputmode="numeric" dir="ltr" autocomplete="off"')+
    field(initial?t('waybill'):t('receipt'),'reference','text',initial?b.tracking:'',
      'required minlength="2" maxlength="80" autocomplete="off" dir="auto"')+
    '<output class="gb-wide" aria-live="polite" data-cash-after></output>'+
    check(t(initial?'confirmValue':'confirmCash'))+save(label)+'</form></section>';
}
function history(events,last,manage){
  return title(t('history'))+(events.length?events.map(e=>{
    const reverse=e.reversed_entry!=null,removed=e.voided_by!=null;
    const mark=x=>bdi('#'+x,'ltr');
    return '<article class="gb-sheet" data-cash-log><strong>'+mark(e.revision)+' · '+t(e.kind)+' · '+
      (reverse?mark(e.reversed_entry):iq(e.iqd))+'</strong>'+
      (removed?' · '+t('undone')+' '+mark(e.voided_by):'')+
      '<div>'+bdi(e.reference)+'</div><small>'+bdi(e.staff)+' · '+instant(e.recorded_at)+'</small>'+
      (manage&&e.id===last&&!reverse&&!removed?'<details><summary>'+t('undo')+'</summary>'+
        '<form class="gb-form" data-cash-add="void">'+field(t('reason'),'reference','text','','required minlength="6" maxlength="80" dir="auto"')+
        check(t('confirmVoid')+' '+mark(e.revision))+save(t('void'))+'</form></details>':'')+'</article>';
  }).join(''):info(t('empty')));
}
function detail(c,r){
  const b=r.leg,manage=['super_admin','admin'].includes(c.owner.role),write=manage||c.owner.role==='accountant';
  return '<section class="gb-sheet" data-cash-leg>'+heading(b)+funds(b)+'<div>'+t(b.delivery)+
    (b.finished_at?' · '+instant(b.finished_at):'')+'</div></section>'+
    (b.delivery==='carrier'?info(t('waiting')):['returned','review'].includes(b.state)?info(t('excluded')):'')+
    (r.page?'':info(t('rules'))+(write?entry(b):''))+
    history(r.events,b.last_event,manage)+pageLinks(r);
}
export function draw(c,r,area){
  return '<div class="gc-carrier-cash"><div class="gb-tools" data-cash-nav>'+
    (r.leg?btn(t('back'),'data-cash-back'):area)+'</div>'+(r.leg?detail(c,r):board(c.params,r))+'</div>';
}

export function bind(c,r){
  const q=s=>c.box.querySelector(s),each=(s,fn)=>c.box.querySelectorAll(s).forEach(fn);
  const p=c.params,tab='carrierCash';
  const refresh=q('[data-work-refresh]'),bar=refresh.parentElement;
  q('[data-cash-nav]').append(refresh);
  if(!bar.childElementCount)bar.remove();
  each('[data-cash-page]',el=>el.onclick=()=>c.go({...p,page:r.page+Number(el.dataset.cashPage)}));
  if(!r.leg){
    q('[data-cash-find]').onsubmit=e=>{
      e.preventDefault();
      c.go({...p,find:digits(e.currentTarget.elements.find.value.trim()),page:0});
    };
    q('[data-cash-mode]').onchange=e=>c.go({...p,mode:e.target.value,page:0});
    each('[data-cash-clear]',el=>el.onclick=()=>c.go({tab}));
    each('[data-cash-view]',el=>el.onclick=()=>c.go({tab,shipment:el.dataset.cashView,list:p}));
    each('[data-cash-scope]',el=>el.onclick=()=>{
      const row=r.rows.find(b=>b.id===el.dataset.cashScope);
      if(row)c.go({tab,carrier:row.carrier});
    });
    return;
  }
  q('[data-cash-back]').onclick=()=>c.go(p.list||{tab});
  const b=r.leg;
  each('[data-cash-add]',form=>{
    const kind=form.dataset.cashAdd,undo=kind==='void',initial=kind==='expected';
    const problem=n=>!n?'moneyInvalid':!initial&&n>b.outstanding?'exceeds':'';
    form.oninput=e=>{
      if(e&&e.target.name!=='confirmed')form.elements.confirmed.checked=false;
      if(undo)return;
      const output=form.querySelector('[data-cash-after]'),raw=form.elements.iqd.value;
      const n=value(raw),err=problem(n);
      output.innerHTML=!raw?'':err?t(err):initial?t('expected')+' · '+iq(n):
        t('received')+' · '+iq(n)+' · '+t('after')+' · '+iq(b.outstanding-n);
      output.classList.toggle('gb-warn',!!raw&&!!err);
    };
    c.form(form,async(d,key)=>{
      const event={key,kind,delivery:b.delivery,shipment:b.id,revision:b.revision,reference:d.reference.trim(),confirmed:d.confirmed==='on'};
      if(!event.confirmed||event.reference.length<(undo?6:2))throw Error('invalid');
      if(undo)event.reverses=b.last_event;
      else {
        event.iqd=value(d.iqd);
        const err=problem(event.iqd);
        if(err)throw Error(err);
      }
      let saved;
      try{saved=await c.call('carrier_cash_event',event)}
      catch(err){
        const reason=err.body?.error||err.message;
        if(['invalid','forbidden','conflict','duplicate_receipt'].includes(reason))throw err;
        throw Error('recheck');
      }
      if(saved.saved!==key||saved.revision!==b.revision+1)throw Error('recheck');
    },()=>c.go({...p,page:0},true));
  });
}
