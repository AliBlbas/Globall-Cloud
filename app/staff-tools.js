// Shared staff tools. Every read and write remains bound to the verified
// identity that opened the dialog. Server checks are independent of the UI.
(() => {
  'use strict';
  if (window.GCTools) return;
  const actor=()=>window.gcStaffIdentity;
  const lang=()=>window.GCLocale?.lang || 'ckb';
  const pick=(ku,ar,en)=>({ckb:ku,ar,en}[lang()] || ku);
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const bdi=(v,dir='auto')=>'<bdi dir="'+dir+'">'+esc(v??'—')+'</bdi>';
  const amount=(v,c='')=>v==null||v===''||!Number.isFinite(Number(v))?'—':bdi(Number(v).toLocaleString('en-US',{maximumFractionDigits:3})+(c?' '+c:''),'ltr');
  const instant=v=>v&&Number.isFinite(Date.parse(v))?bdi(new Intl.DateTimeFormat('en-GB',{dateStyle:'short',timeStyle:'short',timeZone:'Asia/Baghdad'}).format(new Date(v)),'ltr'):'—';
  const day=()=>new Date(Date.now()+10800000).toISOString().slice(0,10);
  const labels={
    close:['داخستن','إغلاق','Close'],refresh:['نوێکردنەوە','تحديث','Refresh'],wait:['تکایە چاوەڕێ بکە…','يرجى الانتظار…','Please wait…'],
    error:['زانیارییەکان پشتڕاست نەکرانەوە. دووبارە هەوڵ بدە.','تعذر التحقق من البيانات. أعد المحاولة.','Unable to verify the data. Try again.'],
    empty:['هیچ تۆمارێک نییە','لا توجد سجلات','No records'],save:['پاشەکەوتکردن','حفظ','Save'],
    saved:['تۆمار کرا','تم الحفظ','Saved'],conflict:['تۆمارەکە گۆڕاوە. نوێی بکەرەوە.','تغيّر السجل. حدّث البيانات.','Record changed. Refresh the data.'],
    invalid:['زانیارییەکان بپشکنە','راجع البيانات','Check the entries'],forbidden:['دەسەڵاتت نییە','لا تملك الصلاحية','Permission required'],
    back:['گەڕانەوە','رجوع','Back'],next:['دواتر','التالي','Next'],prev:['پێشتر','السابق','Previous'],
    yes:['بەڵێ','نعم','Yes'],no:['نەخێر','لا','No'],unknown:['نادیار','غير معروف','Unknown'],
    staff:['ستاف','الموظفون','Staff'],branch:['لق','الفرع','Branch'],dubai:['دوبەی','دبي','Dubai'],china:['چین','الصين','China'],
    hawler:['هەولێر','أربيل','Erbil'],usa:['ئەمریکا','أمريكا','USA'],all:['هەموو','الكل','All'],
    reason:['هۆکار','السبب','Reason'],date:['بەروار','التاريخ','Date'],search:['گەڕان','بحث','Search'],
    status:['دۆخ','الحالة','Status'],code:['کۆد','الرمز','Code'],total:['کۆی گشتی','المجموع','Total'],
    choose:['هەڵبژێرە','اختر','Choose'],notes:['تێبینی','ملاحظات','Notes'],count:['ژمارە','العدد','Count']
  };
  const word=(dict={})=>k=>Object.hasOwn(dict,k)?pick(...dict[k]):Object.hasOwn(labels,k)?pick(...labels[k]):'—';
  const t=word();
  const card=(label,value,detail='',tone='')=>'<article class="gb-cell '+tone+'"><span>'+label+'</span><strong>'+value+'</strong>'+(detail?'<small>'+detail+'</small>':'')+'</article>';
  const grid=(...items)=>'<div class="gb-grid">'+items.join('')+'</div>';
  const tools=(...items)=>'<div class="gb-tools">'+items.join('')+'</div>';
  const title=label=>'<h3>'+label+'</h3>';
  const info=(v,tone='')=>'<div class="gb-info '+tone+'">'+v+'</div>';
  const btn=(label,attr='',primary=false)=>'<button class="gb-button'+(primary?' gb-main':'')+'" type="button" '+attr+'>'+label+'</button>';
  const option=(v,label,selected)=>'<option value="'+esc(v)+'"'+(v===selected?' selected':'')+'>'+esc(label)+'</option>';
  const field=(label,name,type='text',value='',attrs='')=>'<label>'+label+'<input type="'+type+'" name="'+name+'" value="'+esc(value)+'" '+attrs+'></label>';
  const select=(label,name,items,value='',attrs='')=>'<label>'+label+'<select name="'+name+'" '+attrs+'>'+items.map(([v,l])=>option(v,l,value)).join('')+'</select></label>';
  const save=(label=t('save'))=>'<button class="gb-button gb-main" type="submit">'+label+'</button><span class="gb-wide" role="status" data-form-result></span>';
  const table=(fields,rows)=>!rows.length?info(t('empty')):'<div class="gb-table" role="region" tabindex="0" aria-label="'+esc(fields[0])+'"><table><thead><tr>'+
    fields.map(k=>'<th scope="col">'+k+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map((v,i)=>'<td data-col="'+esc(fields[i])+'">'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
  const registry=new Map();
  let session;
  function register(key,spec){
    registry.set(key,spec);
    const view=document.getElementById('view');
    if(view?.dataset.gcView)mount(view,view.dataset.gcView);
  }
  function mount(view,tab){
    const owner=actor();
    if(!owner || !view || !document.getElementById('logoutBtn'))return;
    for(const [key,spec] of registry){
      if(!spec.tabs.includes(tab)||!spec.allow(owner))continue;
      let parent=spec.target?.(view,tab) || view.querySelector('[data-biz-tools],#financeTop .actions,.gc-live-wh-hero-actions');
      if (!parent) {
        if(tab==='overview'||tab==='finance')continue;
        parent=view.querySelector('[data-ops-entry]');
        if(!parent){
          parent=document.createElement('div');parent.className='gb-tools';parent.dataset.opsEntry='';
          view.prepend(parent);
        }
      }
      if(view.querySelector('[data-tool="'+key+'"]'))continue;
      const el=document.createElement('button');
      el.className='btn gc-biz-open';el.translate=false;el.type='button';el.dataset.tool=key;
      el.textContent=spec.name();el.onclick=()=>open(key);
      parent.appendChild(el);spec.mounted?.(el,owner,tab);
    }
  }
  function open(key,initial={}){
    const owner=actor(), spec=registry.get(key);
    if(!owner||!spec?.allow(owner)||!document.getElementById('logoutBtn'))return;
    if(session?.busy)return;
    session?.dialog.close();
    const dialog=document.createElement('dialog'),trigger=document.activeElement;
    dialog.translate=false;dialog.className='gc-business gc-task';dialog.dataset.work=key;
    dialog.setAttribute('aria-labelledby','gc-work-heading');
    dialog.innerHTML='<header><h2 id="gc-work-heading"></h2><button data-gb-close type="button" class="gb-button" autofocus>×</button></header><div class="gb-body"></div>';
    const box=dialog.querySelector('.gb-body'), close=dialog.querySelector('[data-gb-close]');
    const c={owner,dialog,box,params:initial,busy:false,ticket:0,model:null,refresh:()=>go(c.params)};
    session=c;
    const current=()=>session===c&&dialog.open&&actor()===owner&&spec.allow(owner)&&!!document.getElementById('logoutBtn');
    async function call(action,data={}){
      if(!current())throw Error('expired');
      const r=await window.gcCargoKit.controls(action,data,owner.id);
      if(!current()||!r?.ok)throw Error('expired');
      if(key==='erbil-requests'&&['iraq_event','erbil_request'].includes(action))refreshErbil(owner);
      return r;
    }
    function draw(success=false,retain=false){
      if(!current())return;
      const forms=retain?[...box.forms||box.querySelectorAll('form')].map(f=>({id:f.dataset.id,values:[...f.elements].map(a=>[a.name,a.value,a.checked])})):[];
      const scroll=retain?box.scrollTop:0;
      const open=retain?[...box.querySelectorAll('details')].map(x=>x.open):[];
      dialog.lang=lang();dialog.dir=lang()==='en'?'ltr':'rtl';
      dialog.querySelector('h2').textContent=spec.name();
      close.setAttribute('aria-label',t('close'));
      c.cleanup?.();c.cleanup=null;
      box.innerHTML=(success?'<div class="gb-success" role="status">'+t('saved')+'</div>':'')+
        tools(btn(t('refresh'),'data-work-refresh'))+spec.draw(c,c.model);
      box.querySelector('[data-work-refresh]').onclick=c.refresh;
      spec.bind?.(c,c.model);
      [...box.querySelectorAll('form')].forEach((f,i)=>{
        const old=forms[i];
        f.dataset.id=old?.id||crypto.randomUUID();
        if(!old)return;
        for(const [name,value,checked] of old.values){
          const el=f.elements.namedItem(name);
          if(!el||!name||['file','password','hidden'].includes(el.type))continue;
          if (el instanceof RadioNodeList) {
            const option=Array.from(el).find(field=>field.type==='radio'&&field.value===value);
            if (option) option.checked=checked;
          } else if(['checkbox','radio'].includes(el.type))el.checked=checked;
          else el.value=value;
        }
        f.oninput?.();
      });
      if(retain)[...box.querySelectorAll('details')].forEach((x,i)=>x.open=!!open[i]);
      box.scrollTop=scroll;
    }
    async function go(params={},success=false){
      if(c.busy||!current())return;
      const id=++c.ticket;
      c.cleanup?.();c.cleanup=null;c.params=params;c.model=null;
      dialog.lang=lang();dialog.dir=lang()==='en'?'ltr':'rtl';
      dialog.querySelector('h2').textContent=spec.name();
      close.setAttribute('aria-label',t('close'));
      box.setAttribute('aria-busy','true');box.innerHTML=info(t('wait'));
      try{
        const model=await spec.load(c,params);
        if(current()&&c.ticket===id){c.model=model;draw(success)}
      }catch{
        if(current()&&c.ticket===id){
          c.model=null;box.innerHTML=info(t('error'),'gb-warn')+btn(t('refresh'),'data-work-refresh');
          box.querySelector('[data-work-refresh]').onclick=c.refresh;
        }
      }finally{if(c.ticket===id)box.removeAttribute('aria-busy')}
    }
    function form(f,handler,after){
      if(!f)return;
      f.onsubmit=async e=>{
        e.preventDefault();
        if(c.busy||!current()||!f.isConnected||!f.reportValidity())return;
        const message=f.querySelector('[data-form-result]');
        const data=Object.fromEntries(new FormData(f));
        const fields=[...box.querySelectorAll('button:enabled,input:enabled,select:enabled,textarea:enabled')];
        c.busy=true;for(const el of fields)el.disabled=true;
        if(message)message.textContent=t('wait');
        let result,ok=false;
        try{
          result=await handler(data,f.dataset.id,f);ok=true;
        }catch(err){
          const error=err.body?.error || err.message;
          if(message)message.textContent=spec.error?.(error)||t(['invalid','forbidden','conflict'].includes(error)?error:'error');
        }finally{
          for(const el of fields)el.disabled=false;
          c.busy=false;
          if(c.pendingLang&&current()){c.pendingLang=false;if(!ok)draw(false,true)}
        }
        if(ok&&current()){
          if(after)after(result,data);
          else go(c.params,true);
        }
      };
    }
    Object.assign(c,{go,form,current,call,draw});
    close.onclick=()=>dialog.close();
    dialog.addEventListener('close',()=>{
      c.cleanup?.();dialog.remove();
      if(session===c){session=null;trigger?.focus?.({preventScroll:true})}
    });
    document.body.appendChild(dialog);dialog.showModal();void go(initial);
  }
  addEventListener('gc:staff-verified',()=>{if(session&&!session.current())session.dialog.close()});
  addEventListener('gc:languagechange',()=>{
    for(const b of document.querySelectorAll('button[data-tool]')){
      const x=registry.get(b.dataset.tool);
      if(b.dataset.tool==='erbil-requests' && b.dataset.erbilReview!=null)erbilCount(b,Number(b.dataset.erbilReview));
      else if(x)b.textContent=x.name();
    }
    if(session?.current()){
      if(session.busy)session.pendingLang=true;
      else if(session.model)session.draw(false,true);
      else session.refresh();
    }
  });
  new MutationObserver(()=>{if(session&&!session.current())session.dialog.close()})
    .observe(document.getElementById('app')||document.body,{childList:true,subtree:true});
  // An edge can cache a deployment-time 404 under a versioned URL, and a
  // browser retains a failed dynamic import. Retry only the same static file
  // once under a fresh key. Mount, save, print and API calls stay outside.
  const toolScripts=new Map();
  const importTool=async path=>{
    if(typeof path!=='string'||!/^\/app\/(?:iraq-labels|iraq-label-art|stock-bin-label|staff-carrier-cash)\.js\?v=[a-z0-9-]+$/.test(path))
      throw Error('invalid');
    // Share the in-flight import and the recovered module. Chromium can fetch
    // the original failing URL again on every panel reopen. Keep no form data.
    if(!toolScripts.has(path)){
      const request=import(path).catch(e=>{
        if(e?.name!=='TypeError')throw e;
        return import(path+'&gc_asset_retry=1');
      });
      toolScripts.set(path,request);
      request.catch(()=>{if(toolScripts.get(path)===request)toolScripts.delete(path)});
    }
    return toolScripts.get(path);
  };
  window.GCTools=Object.freeze({register,open,mount,lang,pick,word,t,esc,bdi,amount,instant,day,card,grid,title,info,tools,btn,option,field,select,save,table,actor,importTool});
  // Prefetch a count only in Erbil and Alerts. The full queue loads on demand.
  const erbilCount=(el,n)=>{
    if(!Number.isInteger(n)||n<0)return;
    el.dataset.erbilReview=String(n);
    const label=registry.get('erbil-requests').name();
    // Safari gives no click when the pressed words are replaced: they change inside the same text node.
    el.firstChild.data=label+(n?' · '+pick('بەدواداچوون','متابعة','Follow up')+' ('+n+')':'');
  };
  const badges=()=>[...document.querySelectorAll('button[data-tool="erbil-requests"]')];
  const pendingCounts=new WeakMap();
  async function refreshErbil(owner,buttons=badges()){
    if(!buttons.length||!window.gcCargoKit?.controls)return;
    const ticket={};
    for(const el of buttons)pendingCounts.set(el,ticket);
    try{
      const data=await window.gcCargoKit.controls('erbil_attention',{},owner.id);
      if(actor()?.id!==owner.id)return;
      for(const el of buttons)if(el.isConnected&&pendingCounts.get(el)===ticket)erbilCount(el,data?.review);
    }catch{} // The board remains usable when only the count is unavailable.
  }
  let requests,iraq;
  register('erbil-requests',{
    name:()=>pick('داواکارییەکانی هەولێر','طلبات أربيل','Erbil requests'),
    allow:user=>['super_admin','admin'].includes(user?.role) ||
      (['operations','warehouse','warehouse_erbil'].includes(user?.role) &&
        ['all','hawler','erbil'].includes(String(user.branch||'all').toLowerCase())),
    tabs:['overview','alerts','loads','loads-erbil'],
    target:root=>root.querySelector('[data-work-load] > .ws-extra'),
    mounted(el,owner,tab){
      if(['alerts','loads-erbil'].includes(tab)&&!el.closest('[data-work-load]'))void refreshErbil(owner,[el]);
    },
    async load(c,p){
      requests=await import('/app/erbil-choices.js?v=20261221-delivery-1');
      if(!c.current())throw Error('expired');
      if(p.iraq){
        iraq=await import('/app/staff-iraq.js?v=20261221-delivery-1');
        if(!c.current())throw Error('expired');
        return iraq.load(c,p);
      }
      const board=await requests.load(c,p);
      if(c.current()&&board.counts)for(const el of badges()){
        pendingCounts.delete(el);erbilCount(el,board.counts.review);
      }
      return board;
    },
    draw:(c,r)=>(r.iraq?iraq:requests).draw(c,r),
    bind:(c,r)=>(r.iraq?iraq:requests).bind(c,r),
    error:key=>iraq?.error(key),
  });
  let review;
  register('work-queue',{
    name:()=>pick('کارە ماوەکان','المهام المتبقية','Open work'),
    allow:user=>['super_admin','admin','accountant','finance','warehouse_uae','warehouse_china',
      'warehouse_erbil','warehouse','operations'].includes(user?.role),
    tabs:['overview','alerts','loads','loads-dubai','loads-china','loads-usa','loads-erbil'],
    target:root=>root.querySelector('[data-work-load] > .ws-extra'),
    mounted(el){
      const load_id=el.closest('[data-work-load]')?.dataset.workLoad;
      if(load_id)el.onclick=()=>open('work-queue',{load_id});
    },
    async load(c,p){
      review=await import('/app/staff-work-queue.js?v=20261221-load-1');
      if(!c.current())throw Error('expired');
      return review.load(c,p);
    },
    draw:(c,r)=>review.draw(c,r),
    bind:(c,r)=>review.bind(c,r),
    error:key=>review.error(key),
  });
})();
