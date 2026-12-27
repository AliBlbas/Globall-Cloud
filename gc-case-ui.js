// Shared, signed-in customer reports. Staff receive their queue through a
// separate authenticated client. Free text is escaped and never translated.
(() => {
  'use strict';
  const words={
    noEvents:['هیچ تۆمارێک لێرە نییە','لا توجد سجلات هنا','No activity to show'],
    activity:['مێژووی هەژمار','سجل الحساب','Account activity'],parcelHistory:['مێژووی بار','سجل الشحنة','Shipment history'],
    parcels:['بار و پارسێل','الشحنات والطرود','Shipments and parcels'],money:['فاکتۆر و پارەدان','الفواتير والمدفوعات','Invoices and payments'],
    cases:['سکاڵاکان','البلاغات','Reports'],ratings:['هەڵسەنگاندنی گەیاندن','تقييم التوصيل','Delivery ratings'],
    registered:['تۆمار کرا','تم التسجيل','Registered'],received:['وەرگیرا','تم الاستلام','Received'],
    transit:['لە ڕێگایە','في الطريق','In transit'],arrived:['گەیشت','وصلت','Arrived'],customs:['گومرگ','الجمارك','Customs'],
    hub:['گەیشتە ناوەندی گواستنەوە','وصلت إلى مركز العبور','Transit hub'],out:['لە ڕێگای گەیاندن','خرجت للتوصيل','Out for delivery'],
    delivered:['گەیەنرا','تم التسليم','Delivered'],invoice:['فاکتۆر','فاتورة','Invoice'],payment:['پارەدان','دفعة','Payment'],
    cargo_payment:['پارەدانی کۆگا','دفعة مستودع','Warehouse payment'],refund:['گەڕاندنەوەی پارە','استرداد','Refund'],
    adjustment:['ڕاستکردنەوە','تسوية','Adjustment'],chargeback:['گەڕاندنەوەی مامەڵە','استرداد قسري','Chargeback'],
    rate:['گەیاندن هەڵبسەنگێنە','قيّم التوصيل','Rate delivery'],yourScore:['هەڵسەنگاندنت','تقييمك','Your rating'],
    choice1:['1 · زۆر خراپ','1 · سيئ جدًا','1 · Very poor'],choice2:['2 · خراپ','2 · سيئ','2 · Poor'],
    choice3:['3 · مامناوەند','3 · متوسط','3 · Fair'],choice4:['4 · باش','4 · جيد','4 · Good'],choice5:['5 · زۆر باش','5 · ممتاز','5 · Excellent'],
    comment:['سەرنجی دڵخواز','ملاحظة اختيارية','Optional comment'],
    ratingNote:['یەک جار دەتوانیت ئەم گەیاندنە هەڵبسەنگێنیت. تەنها تیمی بەرپرس سەرنجەکەت دەبینێت. زانیاریی بەهەست مەنووسە.','يمكن تقييم هذا التوصيل مرة واحدة. يطّلع الفريق المختص فقط على تعليقك. لا تكتب معلومات حساسة.','You can rate this delivery once. Only the review team can see your comment. Leave out sensitive details.'],
    taken:['ئەم گەیاندنە هەڵسەنگێنراوە. مێژووەکە نوێ بکەرەوە.','تم تقييم هذا التوصيل. حدّث السجل.','This delivery has been rated. Refresh your history.'],
    report:['کێشەیەک تۆمار بکە','الإبلاغ عن مشكلة','Report an issue'],
    reports:['سکاڵاکانم','بلاغاتي','My reports'],
    queue:['سکاڵای کڕیاران','بلاغات العملاء','Customer reports'],
    reference:['ژمارەی بەدواداچوون','رقم التتبع','Tracking number'],
    find:['گەڕان بە ژمارەی سکاڵا یان بار','البحث برقم البلاغ أو الشحنة','Search by report or tracking number'],
    parcel:['بار یان پارسێل','الشحنة أو الطرد','Shipment or parcel'],
    cargo:['کاڵا لە بار','بضاعة ضمن شحنة','Goods in load'],
    shipment:['بارنامە','بوليصة شحن','Shipment'],
    prealert:['تراکینگی پێشوەختە','تسجيل مسبق','Pre-alert'],
    unlisted:['پارسێلەکەم لە لیستدا نییە','طردي غير مدرج','My parcel is not listed'],
    unchecked:['ژمارەکە هێشتا پشتڕاست نەکراوەتەوە','رقم غير مؤكد بعد','Unverified reference'],
    kind:['جۆری کێشە','نوع المشكلة','Issue'],
    missing:['پارسێلەکەم ون بووە','طرد مفقود','Missing parcel'],
    damaged:['زیان بە کاڵاکەم گەیشتووە','بضاعة تالفة','Damaged goods'],
    short:['ژمارەی کاڵا کەمە','نقص في الكمية','Items missing from a parcel'],
    status:['دۆخی سکاڵا','حالة البلاغ','Report status'],
    opened:['تۆمار کرا','تم التسجيل','Submitted'],
    reviewing:['لە پشکنین‌دایە','قيد المراجعة','Under review'],
    needs_info:['زانیاریی زیاتر پێویستە','معلومات إضافية مطلوبة','More information needed'],
    resolved:['چارەسەر پێشنیار کرا','تم اقتراح حل','Resolution proposed'],
    closed:['داخرا','مغلق','Closed'],
    active:['سکاڵا کراوەکان','البلاغات المفتوحة','Open reports'],
    all:['هەموو','الكل','All'],
    details:['وردەکاریی کێشەکە','تفاصيل المشكلة','Describe the issue'],
    private:['وردەکاری و ژمارەی کاڵا بنووسە. وشەی نهێنی و زانیاریی کارت مەنووسە.','اذكر التفاصيل والكمية وتجنب كلمات المرور وبيانات البطاقات.','Include the quantity and relevant details. Leave out passwords and card numbers.'],
    visible:['کڕیار ئەم وەڵامە دەبینێت.','سيظهر الرد للعميل.','The customer will see this reply.'],
    reply:['وەڵام','الرد','Reply'],
    staff:['پشتیوانی','الدعم','Support'],
    customer:['کڕیار','العميل','Customer'],
    history:['مێژووی سکاڵا','سجل البلاغ','Report history'],
    send:['ناردن','إرسال','Send'],
    save:['وەڵام و دۆخ پاشەکەوت بکە','حفظ الرد والحالة','Save reply and status'],
    accept:['چارەسەرەکە قبوڵ دەکەم و سکاڵاکە دادەخەم','أقبل الحل وأغلق البلاغ','Accept resolution and close report'],
    more:['هێشتا کێشە هەیە، وەڵام دەدەمەوە','ما زالت المشكلة قائمة، أريد الرد','I still need help'],
    confirmed:['چارەسەرەکە قبوڵ کرا','تم قبول الحل','Resolution accepted'],
    choose:['هەڵبژێرە','اختر','Choose'],
    close:['داخستن','إغلاق','Close'],
    reload:['نوێکردنەوە','تحديث','Refresh'],
    back:['گەڕانەوە','رجوع','Back'],
    next:['دواتر','التالي','Next'],previous:['پێشتر','السابق','Previous'],
    older:['پەیامی کۆنتر','رسائل أقدم','Older messages'],newer:['پەیامی نوێتر','رسائل أحدث','Newer messages'],
    empty:['هیچ سکاڵایەک لێرە نییە','لا توجد بلاغات هنا','No reports to show'],
    waiting:['تکایە چاوەڕێ بکە…','يرجى الانتظار…','Please wait…'],
    saved:['پاشەکەوت کرا','تم الحفظ','Saved'],
    conflict:['ئەم سکاڵایە هەیە یان نوێ کراوەتەوە. لیستەکە بپشکنە.','البلاغ مسجل أو تم تحديثه. راجع القائمة.','This report already exists or has changed. Review the list.'],
    rate_limit:['تکایە دواتر هەوڵ بدەوە.','يرجى المحاولة لاحقاً.','Please try again later.'],
    invalid:['تکایە خانەکان بپشکنە.','تحقق من الحقول.','Please check the fields.'],
    forbidden:['مافی دەستگەیشتنت نییە.','لا تملك صلاحية الوصول.','Access denied.'],
    unavailable:['پشتڕاست نەکرایەوە. دووبارە هەوڵ بدەوە.','تعذر التأكد. حاول مجدداً.','Could not confirm. Try again.'],
  };
  const language=()=>window.GCLocale?.lang || 'ckb';
  const t=k=>Object.hasOwn(words,k)?words[k][{en:2,ar:1}[language()]||0]:'—';
  const esc=x=>String(x??'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c]));
  const iso=x=>'<bdi dir="ltr">'+esc(x||'—')+'</bdi>';
  const time=x=>Number.isFinite(Date.parse(x))?iso(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Baghdad',dateStyle:'short',timeStyle:'short'}).format(new Date(x))):'—';
  const option=(key,title,v)=>`<option value="${esc(key)}"${v===key?' selected':''}>${esc(title)}</option>`;
  const choices=(keys,v)=>keys.map(k=>option(k,t(k),v)).join('');
  const btn=(caption,props='',main=false)=>`<button type="button" class="cr-btn${main?' cr-main':''}" ${props}>${t(caption)}</button>`;
  const field=(label,control)=>`<label><span>${t(label)}</span>${control}</label>`;
  const badge=status=>`<span class="cr-state cr-${esc(status)}">${t(status)}</span>`;
  const subject=r=>t(r.kind)+' · '+iso(r.reference)+(r.source==='unlisted'?' · '+t('unchecked'):'');
  const summary=r=>`<span class="cr-row"><strong>${iso(r.case_no)} ${r.customer?iso(r.customer.gc_code):''}</strong>${badge(r.status)}</span>
    <span>${subject(r)}</span><small>${time(r.updated_at)}</small>`;
  const paging=(data,thread)=>`<div class="cr-row">${data.page>0?btn(thread?'newer':'previous','data-page="'+(data.page-1)+'"'):''}
    ${data.more?btn(thread?'older':'next','data-page="'+(data.page+1)+'"'):''}</div>`;
  const editor=(opening,staff,resolved)=>`<form data-report-editor>
    ${staff?field('status','<select name="status" required>'+option('',t('choose'))+choices(['reviewing','needs_info','resolved'])+'</select>'):
       resolved?field('status','<select name="status">'+option('reply',t('more'))+option('closed',t('accept'))+'</select>'):''}
    ${field(opening?'details':'reply','<textarea dir="auto" name="message" rows="4" required minlength="'+(opening?5:1)+'" maxlength="1500"></textarea>')}
    <small>${t(staff?'visible':'private')}</small>
    <div class="cr-row"><button class="cr-btn cr-main" type="submit">${t(staff?'save':'send')}</button><span role="status"></span></div>
  </form>`;
  const listView=(data,q,staff)=>`<form class="cr-search" data-report-search>
    ${field('find','<input type="search" dir="ltr" maxlength="45" name="search" value="'+esc(q.search)+'">')}
    ${field('status','<select name="status">'+choices(['all','active','opened','reviewing','needs_info','resolved','closed'],q.status||'all')+'</select>')}
    <button class="cr-btn" type="submit">${t('reload')}</button>
  </form>
  ${!staff?btn('report','data-care-new',true):''}
  <div class="cr-list">${data.rows.length?data.rows.map(r=>`<button type="button" class="cr-item" data-case="${esc(r.id)}">${summary(r)}</button>`).join(''):'<p>'+t('empty')+'</p>'}</div>
  ${paging(data,false)}`;
  const threadView=(data,staff)=>`<div class="cr-card">${summary(data.record)}</div>
    <div class="cr-row"><h3>${t('history')}</h3>${btn('reload','data-care-reload')}</div>
    ${paging(data,true)}<ol>${data.rows.map(m=>`<li class="cr-card cr-${m.sender==='customer'?'customer':'staff'}">
      <div class="cr-row"><strong>${t(m.sender)}</strong>${badge(m.status)}</div>
      <p dir="auto">${esc(m.message)}</p><small>${time(m.created_at)}</small></li>`).join('')}</ol>
    ${!data.page && data.record.status!=='closed'?editor(false,staff,!staff && data.record.status==='resolved'):''}`;
  const compose=(items,selected)=>editor(true,false,false).replace('<form data-report-editor>',`<form data-report-editor>
    ${field('parcel','<select name="target" required>'+option('',t('choose'))+items.map(x=>option(x.key,t(x.source)+' · '+x.text,x.key===selected?selected:'')).join('')+option('unlisted',t('unlisted'),selected)+'</select>')}
    <small dir="auto" data-selected hidden></small>
    <label hidden data-manual><span>${t('reference')}</span><input name="reference" dir="ltr" maxlength="60" minlength="4" pattern="[A-Za-z0-9][A-Za-z0-9 .\\/_\\-]{3,59}"></label>
    ${field('kind','<select name="kind" required>'+option('',t('choose'))+choices(['missing','damaged','short'])+'</select>')}`);
  function activityView(data,q){
    const filter=q.item?['parcels','cases','ratings']:['all','parcels','money','cases','ratings'];
    return '<div class="cr-row">'+filter.map(k=>btn(k,'data-activity-tab="'+k+'"',k===data.tab)).join('')+
      btn('reload','data-activity-reload')+'</div>'+
      (data.rows.length?'<ol>'+data.rows.map((row,i)=>'<li class="cr-card"><div class="cr-row"><strong>'+t(row.kind)+'</strong><small>'+
        (row.day?iso(row.day):time(row.at))+'</small></div>'+
        '<p>'+(row.source==='case'?t('cases'):t(row.source))+' · '+iso(row.reference)+'</p>'+
        (row.amount!=null?'<strong>'+iso(Number(row.amount).toLocaleString('en-US',{maximumFractionDigits:4})+' '+row.currency)+'</strong>':'')+
        (row.kind==='delivered'?row.score?'<p>'+t('yourScore')+' · '+t('choice'+row.score)+'</p>':
          btn('rate','data-give-score="'+i+'"',true):'')+
        '</li>').join('')+'</ol>':'<p>'+t('noEvents')+'</p>')+paging(data,true);
  }
  const ratingView=r=>'<div class="cr-card">'+t(r.source)+' · '+iso(r.reference)+' · '+time(r.at)+'</div>'+
    '<form data-score-editor>'+field('yourScore','<select name="score" required>'+option('',t('choose'))+
      [1,2,3,4,5].map(k=>option(k,t('choice'+k))).join('')+'</select>')+
      field('comment','<textarea name="comment" dir="auto" rows="3" maxlength="600"></textarea>')+
      '<small>'+t('ratingNote')+'</small><div class="cr-row"><button type="submit" class="cr-btn cr-main">'+t('send')+'</button><span role="status"></span></div></form>';
  function init({staff=false,call,active,targets=()=>[]}) {
    let dialog,returnTo,mode,model,query={},list={},serial=0,writing=false,submission;
    let counter,attention=null,lastRead=0;
    const heading=()=>staff?'queue':'reports';
    function labels() {
      if(!active())return;
      for (const b of document.querySelectorAll('[data-open-care]')) {
        if(b.hasAttribute('data-own-label'))continue;
        if(b.dataset.openCare==='activity'){
          const words=t(b.dataset.source?'parcelHistory':'activity');
          if(b.textContent!==words)b.textContent=words;
          continue;
        }
        const isList=b.dataset.openCare==='list';
        // Safari gives no click when the pressed words are replaced: they change inside the same text node.
        b.firstChild.data=t(isList?heading():'report')+(isList&&attention>0?' · '+attention:'');
        b.classList.toggle('cr-attention',isList && attention>0);
      }
    }
    async function refresh(force=false){
      if(!active())return;
      labels();
      if(!force && Date.now()-lastRead<45000)return;
      clearTimeout(counter);
      lastRead=Date.now();
      try{
        const out=await call('case_count');
        if(!active())return;
        attention=Number.isSafeInteger(out.count)?out.count:null;
        labels();
      }catch{attention=null;labels();}
      if(active()&&!document.hidden)counter=setTimeout(refresh,90000);
    }
    function ensure(){
      if(dialog?.open)return;
      returnTo=document.activeElement;
      const element=document.createElement('dialog');
      dialog=element;
      element.className='gc-care';
      element.translate=false;
      element.setAttribute('aria-labelledby','care-title');
      element.innerHTML='<header><h2 id="care-title"></h2><button class="cr-btn" data-close-care type="button" autofocus>×</button></header><div class="cr-content"></div>';
      element.querySelector('[data-close-care]').onclick=()=>element.close();
      element.addEventListener('close',()=>{
        element.remove();
        if(element===dialog){ ++serial; writing=false;model=null;returnTo?.focus?.({preventScroll:true}); }
      });
      document.body.appendChild(element);
      element.showModal();
    }
    function chrome(){
      dialog.dir=language()==='en'?'ltr':'rtl';
      dialog.lang=language();
      dialog.querySelector('h2').textContent=t(mode==='score'?'rate':mode==='activity'?(query.item?'parcelHistory':'activity'):mode==='new'?'report':heading());
      dialog.querySelector('[data-close-care]').setAttribute('aria-label',t('close'));
    }
    const valid=ticket=>ticket===serial && dialog?.open && active();
    const content=()=>dialog.querySelector('.cr-content');
    async function show(next,q={},success=false){
      if(writing||!active()||(staff && ['new','activity','score'].includes(next)))return;
      ensure();
      mode=next;query=q;model=null;submission=null;
      if(mode==='list')list=q;
      chrome();
      const ticket=++serial,box=content();
      box.innerHTML='<p role="status">'+t('waiting')+'</p>';
      try {
        const reply=mode==='new'?{items:targets()}:await call(mode==='activity'?'my_activity':mode==='thread'?'case_thread':'cases',q);
        if(!valid(ticket))return;
        model=reply;
        if(mode==='new'||mode==='thread')submission=crypto.randomUUID();
        draw(success);
      }catch{
        if(!valid(ticket))return;
        box.innerHTML='<p role="alert">'+t('unavailable')+'</p>'+btn('reload','data-care-retry')+btn('back','data-care-back');
        box.querySelector('[data-care-retry]').onclick=()=>show(next,q);
        box.querySelector('[data-care-back]').onclick=()=>show('list',list);
      }
    }
    function draw(success=false,draft){
      chrome();
      const box=content(),ticket=serial;
      const view=mode==='activity'?activityView(model,query):mode==='score'?ratingView(model):mode==='new'?compose(model.items,query.target):mode==='thread'?threadView(model,staff):listView(model,query,staff);
      box.innerHTML=(['list','activity'].includes(mode)?'':btn('back','data-care-back'))+(success?'<p class="cr-ok" role="status">'+t('saved')+'</p>':'')+view;
      box.querySelector('[data-care-back]')?.addEventListener('click',()=>mode==='score'?show('activity',query):show('list',list));
      box.querySelector('[data-care-new]')?.addEventListener('click',()=>show('new'));
      box.querySelector('[data-care-reload]')?.addEventListener('click',()=>show('thread',{id:query.id}));
      box.querySelectorAll('[data-case]').forEach(b=>b.onclick=()=>show('thread',{id:b.dataset.case}));
      box.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>show(mode,{...query,page:Number(b.dataset.page)}));
      box.querySelector('[data-report-search]')?.addEventListener('submit',e=>{
        e.preventDefault();
        const f=Object.fromEntries(new FormData(e.currentTarget));
        show('list',{search:f.search,status:f.status==='all'?'':f.status});
      });
      box.querySelectorAll('[data-activity-tab]').forEach(b=>b.onclick=()=>show('activity',{...query,tab:b.dataset.activityTab,page:0}));
      box.querySelector('[data-activity-reload]')?.addEventListener('click',()=>show('activity',query));
      box.querySelectorAll('[data-give-score]').forEach(b=>b.onclick=()=>{
        const row=model.rows[+b.dataset.giveScore];
        if(staff||mode!=='activity'||row?.kind!=='delivered'||row.score||writing)return;
        mode='score';model=row;submission=crypto.randomUUID();draw();
      });
      const rating=box.querySelector('[data-score-editor]');
      if(rating)rating.onsubmit=async e=>{
        e.preventDefault();
        if(staff||writing||!valid(ticket)||!rating.reportValidity())return;
        const status=rating.querySelector('[role=status]'),key=submission;
        const values={source:model.source,item:model.item,score:Number(rating.elements.score.value),comment:rating.elements.comment.value.trim(),key};
        const controls=[...box.querySelectorAll('button,select,textarea')];
        writing=true;status.textContent=t('waiting');controls.forEach(x=>x.disabled=true);
        let saved=false;
        try{
          const response=await call('give_rating',values);
          if(response.saved!==key)throw Error();
          saved=true;
        }catch(error){
          if(valid(ticket))status.textContent=t(error.status===409?'taken':'unavailable');
        }finally{
          controls.forEach(x=>x.disabled=false);
          if(valid(ticket)){writing=false;if(saved)show('activity',query,true)}
        }
      };
      const form=box.querySelector('[data-report-editor]');
      if (draft) for(const [name,value] of draft.entries) {
        const f=box.querySelector('form')?.elements.namedItem(name);
        if(f)f.value=value;
      }
      if(form) {
        const fields=form.elements;
        const toggle=()=>{
          if(fields.target){
            fields.reference.required=fields.target.value==='unlisted';
            fields.reference.parentElement.hidden=!fields.reference.required;
            const label=form.querySelector('[data-selected]');
            const target=model.items.find(x=>x.key===fields.target.value);
            label.textContent=target?.text||'';
            label.hidden=!target || fields.target.scrollWidth<=fields.target.clientWidth && target.text.length<14;
          }
          const closing=fields.status?.value==='closed';
          fields.message.required=!closing;
          fields.message.parentElement.hidden=closing;
          form.querySelector('[type=submit]').textContent=t(closing?'accept':staff?'save':'send');
        };
        toggle();form.onchange=toggle;
        form.onsubmit=async e=>{
          e.preventDefault();
          if(writing||!valid(ticket)||!form.reportValidity())return;
          const opening=mode==='new',status=fields.status?.value||'reply';
          const message=status==='closed'?t('confirmed'):fields.message.value.trim();
          const result=form.querySelector('[role=status]');
          const row=opening?model.items.find(x=>x.key===fields.target.value):null;
          if(message.length<(opening?5:1)||(opening && !row && fields.target.value!=='unlisted')) {
            result.textContent=t('invalid');return;
          }
          const payload=opening?{source:row?.source||'unlisted',item_id:row?.id,reference:row?'':fields.reference.value.trim(),kind:fields.kind.value}:
            {id:model.record.id,revision:model.record.revision,status};
          const action=opening?'new_case':staff?'case_update':'case_reply';
          const key=submission;
          result.textContent=t('waiting');writing=true;
          const controls=[...box.querySelectorAll('button,select,textarea,input')];
          controls.forEach(b=>b.disabled=true);
          let saved;
          try{
            const out=await call(action,{...payload,key,message});
            if(out.saved!==key || !out.id) throw Error();
            saved=out.id;
          }catch(error){
            if(valid(ticket)) {
              const reason=error?.payload?.error||error?.body?.error;
              result.textContent=t(['invalid','forbidden','rate_limit','conflict'].includes(reason)?reason:'unavailable');
            }
          }finally{
            controls.forEach(b=>b.disabled=false);
            if(valid(ticket)){
              writing=false;
              if(saved){refresh(true);show('thread',{id:saved},true);}
            }
          }
        };
      }
      box.scrollTop=draft?.top||0;
    }
    document.addEventListener('click',e=>{
      const b=e.target.closest?.('[data-open-care]');
      if(!b||!active()||b.disabled)return;
      list={};
      if(!staff&&b.dataset.openCare==='activity'){
        show('activity',b.dataset.source?{tab:'parcels',source:b.dataset.source,item:b.dataset.item}:{tab:'all'});
      }else if(b.dataset.openCare==='new')show('new',{target:b.dataset.target});
      else show('list',list);
    });
    window.addEventListener('gc:languagechange',()=>{
      labels();
      if(!dialog?.open||!active()||writing)return;
      if(!model){show(mode,query);return;}
      const box=content(),form=box.querySelector('form');
      draw(false,{entries:form?[...new FormData(form)]:[],top:box.scrollTop});
    });
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
    return {refresh,labels,close:()=>{clearTimeout(counter);dialog?.close();}};
  }
  window.GCCare=Object.freeze({init,t});
})();
