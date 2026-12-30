(() => {
  'use strict';
  const {register,word,esc,bdi,amount,instant,tools,title,info,table,grid,card,field,select,btn,save}=window.GCTools;
  const t=word({
    name:['کۆگا و جەرد','المخزون والجرد','Inventory and counts'],
    carrier:['پارسێل بە کۆدی گواستنەوە','طرود برمز الناقل','Carrier parcels'],
    sticker:['کارتۆن بە ستیکەری ناوخۆ','كراتين بملصق داخلي','Internal carton labels'],
    kind:['جۆری بارکۆد','نوع الرمز','Identifier type'],
    unit:['وردەکاریی پارسێل','تفاصيل الطرد','Parcel details'],
    stock:['کۆی بەردەست','الموجود','On hand'],
    old:['ماوەتەوە','طويل التخزين','Long stored'],
    no_bin:['بێ شوێن','بلا رف','No bin assigned'],
    unclaimed:['بێ کۆدی کڕیار','بلا رمز عميل','No customer code'],
    issues:['پێویستی بە پشکنینە','بحاجة للفحص','Needs attention'],
    sessions:['جەردەکان','عمليات الجرد','Stocktakes'],
    warehouse:['کۆگا','المستودع','Warehouse'],tracking:['ژمارەی پارسێل','رقم الطرد','Parcel number'],
    bin:['ڕەف و خانە','الرف والخانة','Rack and bin'],
    shelfLabel:['ستیکەری QR بۆ ڕەف','ملصق QR للرف','Rack QR label'],
    binScan:['سکانی QRی ڕەف','مسح QR للرف','Scan rack QR'],
    shelfHelp:['کۆدی ڕەف بنووسە یان سکان بکە. شوێنی نوێ بپشکنە، پاشان پاشەکەوتی بکە.',
      'أدخل رمز الرف أو امسحه. تحقّق من المكان الجديد ثم احفظه.','Enter or scan a rack code. Check the new location, then save.'],
    shelfError:['کۆدی ڕەف دروست نییە.','رمز الرف غير صالح.','Invalid rack code.'],
    wrongDepot:['ئەم ڕەفە هی کۆگایەکی ترە.','هذا الرف تابع لمستودع آخر.','This rack belongs to a different warehouse.'],
    draftBin:['شوێنی نوێ، هێشتا پاشەکەوت نەکراوە','المكان الجديد، لم يُحفظ بعد','New location, awaiting confirmation'],
    printBin:['چاپکردن','طباعة','Print'],
    saveBin:['داگرتنی ستیکەر','تنزيل الملصق','Download label'],
    prepareBin:['پیشاندانی ستیکەر','معاينة الملصق','Preview label'],
    permitBin:['ڕەف و خانە · بەتاڵ بۆ هەموو','الرف والخانة · اتركه فارغاً للكل','Rack and bin · blank for all'],
    days:['ماوە بە ڕۆژ','المدة بالأيام','Days in stock'],since:['لانیکەم چەند ڕۆژ','الحد الأدنى للأيام','Long stored after days'],
    load:['بار','الشحنة','Load'],received:['وەرگرتن','الاستلام','Received'],
    view:['بینین','عرض','View'],details:['وردەکاری','التفاصيل','Details'],
    searchBy:['بارکۆد، کۆدی GC یان ژمارەی بار','الباركود أو رمز GC أو رقم الشحنة','Barcode, GC or load number'],
    note:['ژمارەی پارسێل و ستیکەری کارتۆن بە جیا دەژمێردرێن. پارسێلی لە ڕێگا و گەیەندراو لێرە هەژمار ناکرێن.','تُعد أرقام الطرود وملصقات الكراتين منفصلة. تُستبعد البضاعة في الطريق أو المسلّمة.','Count carrier labels separately from internal carton labels. In-transit and delivered parcels are excluded.'],
    move:['دیاریکردن یان گۆڕینی شوێن','تعيين الخانة أو تغييرها','Assign or change bin'],
    damage:['زیان و وێنە','تلف مع صورة','Damage with photo'],
    hold:['نیشانکردن بۆ پشکنین','تمييز للفحص','Flag for inspection'],
    resolved:['چارەسەر کرا','تمت المعالجة','Resolved'],
    movement:['جووڵە و پشکنین','الحركات والفحص','Movement and inspection'],
    flagNote:['نیشانەی کۆگا خۆی دۆخی گواستنەوە ناگۆڕێت.','علامة الفحص لا تغير حالة النقل تلقائياً.','An inspection flag leaves the shipment status unchanged.'],
    clear:['ئاسایی','عادي','Clear'],
    photo:['وێنەی زیان','صورة التلف','Damage photo'],
    proof:['بینینی وێنە','عرض الصورة','View photo'],
    privacy:['تەنها شوێنی زیانەکە پیشان بدە. وێنە بە شێوەی تایبەت دەپارێزرێت.','صوّر موضع الضرر فقط. تُحفظ الصورة بشكل خاص.','Photograph only the damage. Images are stored privately.'],
    oldBin:['شوێنی پێشوو','الخانة السابقة','Previous bin'],
    missing:['کەم','ناقص','Missing'],extra:['زیادە','زائد','Extra'],matched:['یەکسان','مطابق','Matched'],
    expected:['پێویست','المتوقع','Expected'],counted:['ژمێردراو','المعدود','Counted'],
    duplicate:['پێشتر ژمێردراوە','عُدّ مسبقاً','Already counted'],
    started:['دەستپێک','البدء','Started'],begin:['دەستپێکردنی جەرد','بدء الجرد','Start stocktake'],
    finish:['پشتڕاستکردنەوە و کۆتایی جەرد','تأكيد وإنهاء الجرد','Confirm and finish count'],
    countNote:['لە دەستپێک لیستێکی جێگیر دروست دەبێت. جیاوازییەکان پێویستیان بە هۆکار هەیە. جەرد شوێن، خاوەن یان دۆخی پارسێل ناگۆڕێت.','تثبت القائمة عند البدء. وضّح سبب الفروقات. لا يغير الجرد مكان الطرد أو مالكه أو حالته.','The expected list is frozen at the start. Explain any differences. Counting leaves the bin, owner and delivery status unchanged.'],
    open:['کراوە','مفتوح','Open'],closed:['تەواو','مغلق','Closed'],sheets:['بینینی جەردەکان','عرض الجرد','View counts'],
    scan:['ژماردنی بارکۆد','عدّ الرمز','Count code'],
    camera:['کامێرا','الكاميرا','Camera'],continuous:['کامێرای بەردەوام','الكاميرا المستمرة','Continuous camera'],
    journal:['دوایین سکانەکان','آخر عمليات المسح','Recent scans'],
    position:['بۆ نموونە A-02-04','مثلاً A-02-04','For example A-02-04'],
    not_in_stock:['پارسێلەکە لەم کۆگایەدا بەردەست نییە.','الطرد غير متاح في هذا المستودع.','Parcel unavailable at this depot.'],
    count_closed:['جەردەکە تەواو بووە','اكتمل الجرد','This count has closed'],
    reason_required:['هۆکاری جیاوازی بنووسە','اكتب سبب الاختلاف','Explain the variance'],
    test:['تاقیکردنەوەی سکان','اختبار المسح','Test scanner'],
    handheld:['سکانەری USB و Bluetooth','قارئ USB أو Bluetooth','USB or Bluetooth scanner'],
    hidPair:['سکانەرەکە بە USB ببەستە یان لە ڕێکخستنی Bluetoothی ئامێرەکەت جووتی بکە. شێوازی HID Keyboard و Enter لە کۆتایی کۆد هەڵبژێرە.','وصّل القارئ عبر USB أو أقرنه من إعدادات Bluetooth على جهازك. اختر وضع HID Keyboard وأضف Enter في نهاية الرمز.','Connect by USB or pair in your device’s Bluetooth settings. Choose HID Keyboard mode and set Enter as the suffix.'],
    hidSafe:['لە خانەکە بدە و یەک کۆد سکان بکە. تەنها لێرە تاقیان بکەرەوە. بار تۆمار ناکرێت.','اضغط على الحقل وامسح أحد الرمزين أدناه. استخدمهما هنا فقط. لا تُسجَّل أي شحنة.','Focus the field and scan either sample below. Use these codes only here. This test records no shipment.'],
    hidScan:['خانەی تاقیکردنەوە','حقل الاختبار','Test input'],
    hidReceived:['کۆدەکە بە تەواوی گەیشت','تم استلام الرمز كاملاً','Complete code received'],
    hidUnexpected:['کۆدەکە هاوتا نییە. یەک کۆدی تاقیکاری سکان بکە.','الرمز غير مطابق. امسح رمز اختبار واحداً.','No match. Scan one test code at a time.'],
    hidRetry:['ئامرازی سکان ئامادە نییە. دواتر دووبارە بیکەرەوە.','القارئ غير جاهز. أعد فتح الاختبار لاحقاً.','Scanner tools unavailable. Reopen this test later.'],
    testHint:['تەنها تاقیکردنەوەیە. لیبڵە جیاوازەکان یەک بە یەک بگرە بەرامبەر کامێرا. وێنە و ئەنجامەکان تۆمار ناکرێن.','اختبار فقط. اعرض ملصقات مختلفة واحداً تلو الآخر. لا يتم حفظ الصور أو النتائج.','Test only. Show distinct labels one at a time. Photos and results stay off the server.'],
    hint:['بارکۆد و کۆدی GC بەیەکەوە پیشان بدە','أظهر الباركود ورمز GC معاً','Show the barcode and GC code together'],
    aim:['بارکۆدی پارسێل پیشان بدە','أظهر رمز الطرد','Show the parcel barcode'],
    testStart:['دەستپێکردنی تاقیکردنەوە','بدء الاختبار','Start test'],
    testInfo:['تا 100 لیبڵی جیاواز. کات لە دۆزینەوەی یەکەم بارکۆدەوە تا خوێندنەوەی GC دەپێورێت.','حتى 100 ملصق مختلف. يُقاس الوقت من العثور على الباركود حتى قراءة GC.','Up to 100 distinct labels. Time runs from first barcode detection through the GC check.'],
    chosen:['کۆدی کڕیار','رمز العميل','Customer code'],
    testMissing:['کۆد نەخوێندرایەوە','لم يُقرأ الرمز','Code unread'],
    testOther:['کۆدی جیاواز','رمز مختلف','Different code'],
    testReview:['پێویستی بە پشکنینە','بحاجة للمراجعة','Needs review'],
    showCode:['کۆدی خوێندراوە','الرمز المقروء','Read code'],
    format:['جۆر','النوع','Format'],time:['کات بە میلی‌چرکە','الوقت بالملّي ثانية','Time in ms'],
    median:['ناوەڕاست بە میلی‌چرکە','الوسيط بالملّي ثانية','Median in ms'],
    sheet:['ئەنجامی تاقیکردنەوە','نتيجة الاختبار','Test result']
  });
  const allow=a=>['super_admin','admin','warehouse','operations','warehouse_uae','warehouse_china','warehouse_erbil'].includes(a.role);
  const tabs=['alerts','warehouses',...['loads-','wh-'].flatMap(k=>['dubai','china','usa','erbil'].map(p=>k+p))];
  // The load directory can finish painting before its staff tools register.
  // In that order, join the existing group directly. Preserve the direct
  // warehouse entry and the original toolbar when the enhancement is absent.
  const target=root=>root.querySelector(':scope > .gl > .gl-ops > .ws-extra')
    || root.querySelector('.gc-live-wh-hero-actions,.section-head .actions,.gl-ops,[data-head-actions]');
  const tag=(k,v)=>k+'="'+esc(v)+'"';
  const choices=keys=>keys.map(k=>[k,t(k)]);
  const sheet=s=>'<section class="gb-sheet">'+s+'</section>';
  const showError=code=>window.GCProof.error(code)||(['not_in_stock','count_closed','reason_required'].includes(code)?t(code):'');
  const errorMessage=e=>showError(e.body?.error||e.message)||t('error');
  const bin=(label,value='',required='',name='bin',scan=false)=>field(label,name,'text',value,
    'dir="ltr" maxlength="'+(scan?54:30)+'" pattern="[A-Za-z0-9][A-Za-z0-9._\\/\\-]{0,29}" autocomplete="off" autocapitalize="characters" placeholder="'+esc(t('position'))+'" '+required);
  function labelEditor(c,r){
    return '<details data-rack><summary>'+t('shelfLabel')+'</summary>'+sheet(
      title(t(r.depot)+' · '+bdi('100 × 150 mm','ltr'))+
      '<form class="gb-form" data-rack-form>'+bin(t('bin'),c.params.bin,'required','rack')+
      '<button type="submit" class="gb-button">'+t('prepareBin')+'</button></form>'+
      '<div data-rack-preview role="status"></div><div data-rack-output hidden>'+
      tools(btn(t('printBin'),'data-rack-print',true),btn(t('saveBin')+' · SVG','data-rack-save'))+'</div>')+'</details>';
  }
  const reason=required=>field(t('reason'),'reason','text','','dir="auto" minlength="3" maxlength="300" '+(required?'required':''));
  const modes=['stock','old','no_bin','issues','unclaimed'];
  const countModes=['count','matched','missing','extra'];
  const menu=r=>tools(select(t('warehouse'),'depot',choices(r.depots),r.depot,'data-depot'),select(t('kind'),'kind',choices(['carrier','sticker']),r.kind,'data-category'));
  const summaryRow=(k,v,go)=>card(t(k),amount(v),btn(t('view'),tag('data-list',go||k)),v&&['old','issues','extra','missing','unclaimed'].includes(k)?'gb-warn':'');
  function list(c,r) {
    const m=r.meta;
    return menu(r)+info(t('note'))+tools(btn(t('sheets'),'data-list="sessions"',true),btn(t('movement'),'data-list="log"'),btn(t('test'),'data-test'))+
      '<form class="gb-form" data-find>'+field(t('searchBy'),'match','search',c.params.match||'','dir="ltr" maxlength="60" autocapitalize="characters"')+
      bin(t('permitBin'),c.params.bin)+field(t('since'),'days','number',r.days,'required min="1" max="3650"')+save(t('search'))+btn(t('camera'),'data-open-camera')+'</form>'+
      labelEditor(c,r)+grid(...modes.map(k=>summaryRow(k,k==='stock'?m.total:m[k])))+
      title(t(r.tab))+table(['tracking','bin','chosen','load','days','status','details'].map(t),r.rows.map(x=>[
        bdi(x.tracking,'ltr'),bdi(x.bin,'ltr'),bdi(x.gc_code,'ltr'),bdi(x.load_code),amount(x.days),t(x.condition||'clear'),
        btn(t('view'),tag('data-unit',x.parcel_id))
      ]));
  }
  function unit(c,r){
    const x=r.meta;
    return tools(btn(t('back'),'data-back'))+title(bdi(x.tracking,'ltr'))+
      grid(card(t('bin'),bdi(x.bin)),card(t('chosen'),bdi(x.gc_code)),card(t('received'),bdi(x.received)),card(t('status'),t(x.condition||'clear')))+
      '<div class="gb-duo">'+sheet(title(t('move')+' · '+t(r.depot))+info(t('shelfHelp'))+
        '<form class="gb-form" data-move>'+bin(t('bin'),x.bin||'','required','bin',true)+btn(t('binScan'),'data-bin-camera')+
        '<div class="gb-wide" data-new-bin role="status"></div>'+reason(false)+save()+'</form>')+
      sheet(title(t('issues'))+info(t('flagNote'))+'<form class="gb-form" data-issue>'+
        select(t('status'),'kind',[['',t('choose')],...choices(['damage',...(x.condition==='damage'?[]:['hold']),...(x.condition?['resolved']:[])])],'','required')+
        reason(true)+'<div class="gb-wide" data-picture hidden>'+field(t('photo'),'photo','file','','accept="image/jpeg,image/png,image/webp,image/heic,image/heif"')+
        info(t('privacy'))+'</div>'+save()+'</form>')+'</div>'+
      title(t('movement'))+table(['date','staff','status','oldBin','bin','reason','photo'].map(t),r.rows.map(x=>[
        instant(x.created_at),bdi(x.full_name),t(x.kind),bdi(x.prev_bin),bdi(x.bin),bdi(x.reason),
        x.has_photo?btn(t('proof'),tag('data-photo',x.id)):'—']));
  }
  function log(c,r){
    return tools(btn(t('stock'),'data-list="stock"'))+title(t('movement')+' · '+t(r.depot))+
      '<form class="gb-form" data-log>'+field(t('tracking'),'tracking','search',c.params.match||'','dir="ltr" maxlength="60"')+save(t('search'))+'</form>'+
      table(['date','tracking','staff','status','oldBin','bin','reason','photo'].map(t),r.rows.map(x=>[
        instant(x.created_at),bdi(x.tracking),bdi(x.full_name),t(x.kind),bdi(x.prev_bin),bdi(x.bin),bdi(x.reason),
        x.has_photo?btn(t('proof'),tag('data-photo',x.id)):'—']));
  }
  function sessions(c,r) {
    return tools(btn(t('stock'),'data-list="stock"'))+menu(r)+info(t('countNote'))+
      sheet('<form class="gb-form" data-start>'+bin(t('permitBin'))+save(t('begin'))+'</form>')+
      title(t('sessions'))+table(['started','staff','bin','status','view'].map(t),r.rows.map(x=>[
        instant(x.created_at),bdi(x.full_name),x.bin?bdi(x.bin):t('all'),t(x.closed_at?'closed':'open'),btn(t('view'),tag('data-run',x.id))]));
  }
  function countPage(c,r){
    const m=r.meta;
    return tools(btn(t('sessions'),'data-list="sessions"'))+title(t(r.depot)+' · '+t(m.kind)+' · '+(m.bin?bdi(m.bin):t('all')))+
      info(t('started')+' '+instant(m.started)+(m.closed?' · '+t('closed')+' '+instant(m.closed):'')+(m.note?'<br>'+bdi(m.note):''))+
      grid(card(t('expected'),amount(m.expected)),summaryRow('counted',m.total,'count'),...['missing','extra','matched'].map(k=>summaryRow(k,m[k])))+
      (m.closed?'':sheet('<form class="gb-form" data-scan>'+field(t('tracking'),'tracking','text','','maxlength="60" minlength="4" required dir="ltr" autocapitalize="characters" autocomplete="off"')+
        save(t('scan'))+btn(t('continuous'),'data-open-camera',true)+'</form><div role="status" data-last></div>'))+
      title(t(r.tab==='count'?'journal':r.tab))+table(['tracking','status','chosen','bin','staff'].map(t),r.rows.map(x=>[
        bdi(x.tracking,'ltr'),t(r.tab==='missing'?'missing':x.matched?'matched':'extra'),bdi(x.gc_code),bdi(x.bin),bdi(x.full_name)]))+
      (!m.can_finish?'':'<details><summary>'+t('finish')+'</summary>'+info(t('countNote'))+
      '<form class="gb-form" data-finish>'+reason(m.extra+m.missing>0)+save(t('finish'))+'</form></details>');
  }
  async function camera(c,opts,done,warn){
    if(c.camera||!c.current()||c.busy)return;
    c.cleanup?.(); // Release any pending label preview and its print sheet.
    const ticket=c.ticket;
    let closing=false;
    const current=()=>c.current()&&ticket===c.ticket&&!closing;
    const cleanup=()=>{closing=true;c.camera?.stop?.();c.camera=null};
    c.cleanup=cleanup;c.camera={};
    let cam;
    window.gcScanFeedback?.primeAudio();
    try{
      cam=await window.gcLabelReader.live({
        host:c.dialog,title:opts.title,hint:opts.hint||t('aim'),parcels:!!opts.parcels,binOnly:!!opts.binOnly,
        onCode:async(code,meta)=>{
          if(!current()||!cam)return 'retry';
          try{return await opts.code(code,meta,cam)}
          catch(e){window.gcScanFeedback?.beep(false);cam.setStatus(esc(errorMessage(e)),'bad');return 'retry'}
        },
        onClose:()=>{if(!current())return;c.camera=null;c.cleanup=null;if(cam)done?.()},
      });
      if(current()){c.camera=cam;cam.el.querySelector('.gc-lr-done')?.focus({preventScroll:true})}
      else cam.stop();
    } catch{c.camera=null;if(current())warn?.(window.GCProof.error('camera'))}
  }
  function bindLabel(c,r,form){
    const box=form.closest('[data-rack]'),preview=box.querySelector('[data-rack-preview]');
    const buttons=box.querySelector('[data-rack-output]'),ticket=c.ticket;
    let job=0,abort;
    const clear=()=>{
      job++;buttons.hidden=true;preview.replaceChildren();
      abort?.abort();
    };
    const current=()=>form.isConnected&&c.current()&&c.ticket===ticket;
    form.oninput=clear;
    form.onsubmit=async e=>{
      e.preventDefault();clear();
      if(!current()||c.camera||c.busy||!form.reportValidity())return;
      const code=form.elements.rack.value.toUpperCase(),n=job;
      c.cleanup=clear;
      preview.textContent=t('wait');
      try{
        const [api,{printPages}]=await Promise.all([
          window.GCTools.importTool('/app/stock-bin-label.js?v=20261230-bin-1'),
          window.GCTools.importTool('/app/iraq-labels.js?v=20261230-bin-1')
        ]);
        if(!current()||job!==n)return;
        const svg=api.label(r.depot,code);
        abort=new AbortController();
        preview.replaceChildren(svg);
        buttons.hidden=false;
        const use=action=>{
          if(!current()||job!==n||c.busy||form.elements.rack.value.toUpperCase()!==code)return;
          try{action()}catch{clear();preview.textContent=t('error')}
        };
        buttons.querySelector('[data-rack-print]').onclick=()=>use(()=>api.print(svg,abort.signal,printPages));
        buttons.querySelector('[data-rack-save]').onclick=()=>use(()=>api.download(svg,code));
      }catch{if(current()&&job===n)preview.textContent=t('error')}
    };
  }
  function bindMove(c,r,form,write){
    const input=form.elements.bin,notice=form.querySelector('[data-new-bin]');
    let timer;
    const valid=/^[A-Z0-9][A-Z0-9./_-]{0,29}$/;
    const review=()=>{
      const value=input.value.toUpperCase();
      notice.textContent='';
      if(valid.test(value)&&value!==r.meta.bin)notice.innerHTML=info(t('draftBin')+' · '+bdi(value,'ltr'));
    };
    const read=code=>{
      clearTimeout(timer);
      if(!form.isConnected||!c.current())return;
      const match=/^GCBIN:1:(DUBAI|HAWLER|CHINA|USA):([A-Z0-9][A-Z0-9./_-]{0,29}):END$/.exec(code);
      if(!match||match[1]!==r.depot.toUpperCase()){
        input.value='';
        notice.innerHTML=info(t(match?'wrongDepot':'shelfError'),'gb-warn');
        return;
      }
      input.value=match[2];review();
    };
    // A keyboard scanner can finish with Enter, Tab or no suffix. None
    // of these is authorization to move stock. Save uses the stock revision.
    input.onfocus=()=>input.select();
    const finish=()=>{
      clearTimeout(timer);
      if(input.value.includes(':'))read(input.value.toUpperCase());
    };
    input.onblur=finish;
    input.oninput=()=>{
      // Keep a burst intact until the suffix or an idle pause. Otherwise
      // trailing characters after :END could be appended to a decoded bin.
      clearTimeout(timer);
      review();
      if(input.value.toUpperCase().endsWith(':END'))timer=setTimeout(finish,250);
    };
    input.onkeydown=e=>{
      if(e.isComposing||e.ctrlKey||e.metaKey||e.altKey)return;
      if(e.key==='Enter'||e.code==='NumpadEnter'||e.key==='Tab'){
        if(e.key!=='Tab')e.preventDefault();
        finish();
        return;
      }
      // Use the scanner's physical keys on Arabic and Kurdish layouts.
      if(e.key.length===1&&!/^[A-Za-z0-9./_:-]$/.test(e.key)){
        const ch=e.code==='Semicolon'&&e.shiftKey?':':e.code==='Minus'&&e.shiftKey?'_':window.gcCargoOps?.scannerCharacter?.(e);
        if(ch){
          e.preventDefault();
          if(input.value.length-(input.selectionEnd-input.selectionStart)<input.maxLength){
            input.setRangeText(ch,input.selectionStart,input.selectionEnd,'end');input.oninput();
          }
        }
      }
    };
    form.oninput=e=>{if(!e)review()};
    form.querySelector('[data-bin-camera]').onclick=()=>camera(c,{
      title:t('binScan')+' · '+t(r.depot),hint:t('binScan'),binOnly:true,
      code:(code,_,cam)=>{read(code);cam.stop();return true}
    },null,msg=>{notice.textContent=msg});
    c.form(form,(d,key)=>{
      if(!valid.test(d.bin.toUpperCase()))throw Error('invalid');
      return write({...d,bin:d.bin.toUpperCase(),kind:'move'},key);
    });
  }
  function bind(c,r){
    const q=s=>c.box.querySelector(s),each=(s,fn)=>c.box.querySelectorAll(s).forEach(fn);
    const m=r.meta,base={depot:r.depot,kind:r.kind},params={...c.params,...base},go=(tab,opt)=>c.go({...params,tab,page:0,...opt});
    const post=async(event,data,key=crypto.randomUUID())=>{
      const v=await c.call('stocktake',{...base,session:c.params.session,key,event,...data});
      if(v.saved!==key)throw Error('conflict');
      return v;
    };
    const write=async(d,key)=>{
      const v=await c.call('stock_event',{...d,depot:r.depot,parcel:m.parcel_id,move:m.movement_id,condition:m.condition_id,key});
      if(v.saved!==key)throw Error('conflict');
      return v;
    };
    each('[data-depot],[data-category]',f=>f.onchange=()=>c.go({depot:q('[data-depot]').value,kind:q('[data-category]').value,tab:r.tab==='sessions'?'sessions':'stock'}));
    each('[data-list]',b=>b.onclick=()=>{
      const k=b.dataset.list;
      if(['log','sessions'].includes(k)||['log','sessions'].includes(r.tab))c.go({...base,tab:k});
      else go(k);
    });
    each('[data-unit]',b=>b.onclick=()=>go('unit',{parcel:b.dataset.unit,back:params}));
    each('[data-back]',b=>b.onclick=()=>c.go(c.params.back||base));
    each('[data-page]',b=>b.onclick=()=>c.go({...params,page:r.page+Number(b.dataset.page)}));
    each('[data-run]',b=>b.onclick=()=>go('count',{session:b.dataset.run}));
    each('[data-test]',b=>b.onclick=()=>window.GCTools.open('scan-test'));
    const logForm=q('[data-log]');
    if(logForm)logForm.onsubmit=e=>{e.preventDefault();go('log',{match:logForm.elements.tracking.value})};
    const find=q('[data-find]');
    if(find)find.onsubmit=e=>{e.preventDefault();if(find.reportValidity())c.go({...base,tab:'stock',...Object.fromEntries(new FormData(find))})};
    if(q('[data-rack-form]'))bindLabel(c,r,q('[data-rack-form]'));
    if(q('[data-move]'))bindMove(c,r,q('[data-move]'),write);
    const issue=q('[data-issue]');
    if(issue){
      issue.oninput=()=>{
        const need=issue.elements.kind.value==='damage';
        issue.querySelector('[data-picture]').hidden=!need;issue.elements.photo.required=need;
      };
      c.form(issue,async(d,k)=>{
        const photo=d.kind==='damage'?await window.GCProof.photo(d.photo):null;
        return write({kind:d.kind,reason:d.reason,photo},k);
      });
    }
    each('[data-photo]',b=>window.GCProof.show(c,b,'stock_photo',{event:b.dataset.photo}));
    c.form(q('[data-start]'),(d,k)=>post('begin',d,k),v=>go('count',{session:v.run}));
    const note=v=>bdi(v.tracking,'ltr')+' · '+t(v.duplicate?'duplicate':v.match?'matched':'extra');
    const scan=q('[data-scan]');
    scan?.addEventListener('keydown',()=>window.gcScanFeedback?.primeAudio());
    const record = async (data,key) => {
      window.gcScanFeedback?.primeAudio();
      let v;
      try { v=await post('scan',data,key); }
      catch(e){ window.gcScanFeedback?.beep(false); throw e; }
      window.gcScanFeedback?.beep(!!v.match&&!v.duplicate, v.duplicate?'duplicate':'');
      return v;
    };
    c.form(scan,record,async v=>{
      await c.go({...params,tab:'count',page:0});
      const box=q('[data-last]');
      if(!c.current()||!box)return;
      box.innerHTML=info(note(v),v.match&&!v.duplicate?'gb-good':'gb-warn');
      const field=q('[data-scan] input');field?.focus({preventScroll:true});box.scrollIntoView({block:'nearest'});
    });
    c.form(q('[data-finish]'),(d,k)=>post('finish',{...d,total:m.total},k),()=>c.go({...params,tab:'count',page:0},true));
    each('[data-open-camera]',b=>b.onclick=()=>{
      let search='',count=Number(m.total)||0;
      let flight=Promise.resolve();
      const ticket=c.ticket;
      camera(c,{title:t(find?'search':'counted'),code:async(code,meta,cam)=>{
        if(find){search=code;cam.stop();return true}
        flight=post('scan',{tracking:code});
        const result=await flight;
        window.gcScanFeedback?.beep(!!result.match&&!result.duplicate,result.duplicate?'duplicate':'');
        if(!result.duplicate)count++;
        cam.setCount(String(count));cam.setStatus(note(result),result.match&&!result.duplicate?'ok':'bad');
        return true;
      }},async()=>{
        await flight.catch(()=>{});
        if(!c.current()||c.ticket!==ticket)return;
        if(find){if(search)c.go({...base,tab:'stock',match:search})}
        else c.go({...params,page:0,tab:'count'});
      },msg=>{(scan||find).querySelector('[data-form-result]').textContent=msg});
    });
  }
  register('inventory',{
    tabs,allow,target,name:()=>t('name'),error:showError,
    load:(c,p)=>c.call('stock',{...p,back:undefined}),
    draw(c,r){
      return (modes.includes(r.tab)?list(c,r):r.tab==='unit'?unit(c,r):r.tab==='sessions'?sessions(c,r):r.tab==='log'?log(c,r):countPage(c,r))+
        tools(r.page?btn(t('prev'),'data-page="-1"'):'',r.more?btn(t('next'),'data-page="1"'):'');
    },bind
  });
  // Test only the two public sample values. Unknown inputs are never echoed,
  // saved, looked up or routed into any of the warehouse submission handlers.
  const samples = ['TEST-128','TEST-QR'];
  function handheldTrial(){
    return '<details data-hid-test><summary>'+t('handheld')+'</summary>'+
      info(t('hidPair'))+info(t('hidSafe'),'gb-warn')+
      '<div class="gb-form">'+field(t('hidScan'),'sample','text','',
        'dir="ltr" maxlength="48" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" placeholder="TEST-128"')+
        '<span role="status" aria-live="polite" data-hid-feedback></span></div>'+
      '<div class="gb-samples">'+samples.map(code=>'<div><canvas hidden aria-hidden="true"></canvas>'+bdi(code,'ltr')+'</div>').join('')+
      '</div></details>';
  }
  function bindHandheld(c){
    const panel=c.box.querySelector('[data-hid-test]'), input=panel.querySelector('input');
    const feedback=panel.querySelector('[data-hid-feedback]');
    let bound=false,drawn=false;
    const prime=()=>window.gcScanFeedback?.primeAudio?.();
    panel.addEventListener('pointerdown',prime,{capture:true});
    panel.addEventListener('keydown',prime,{capture:true});
    function drawExamples(){
      const [bars,matrix]=panel.querySelectorAll('canvas');
      // Optional local renderers. A printed test card works without them.
      try{
        window.JsBarcode(bars,samples[0],{format:'CODE128',displayValue:false,height:108,width:4,margin:48,marginTop:16,marginBottom:16});
        bars.hidden=false;
      }catch{}
      try{
        window.QRCode.toCanvas(matrix,samples[1],{margin:4,scale:4,errorCorrectionLevel:'M'},err=>{
          if(!err)matrix.hidden=false;
        });
      }catch{}
    }
    panel.addEventListener('toggle',()=>{
      input.value='';feedback.textContent='';
      if(!panel.open||!c.current())return;
      if(!drawn){drawExamples();drawn=true;}
      if(!bound){
        const listen=window.gcCargoOps?.scannerInput;
        if(!listen){input.disabled=true;feedback.textContent=t('hidRetry');return;}
        input.disabled=false;
        listen(input,(code,meta)=>{
          input.value='';
          if(!c.current()||!panel.open||!panel.isConnected)return;
          const match=samples.includes(code)&&meta.raw.trim().toUpperCase()===code;
          feedback.textContent=match?t('hidReceived')+' · '+code:t('hidUnexpected');
          window.gcScanFeedback?.beep(match,match?'ok':'conflict');
        });
        bound=true;
      }
      input.focus({preventScroll:true});
    });
  }
  // A local camera trial uses the same decoder and decision rules. It has no
  // path to the receipts API, offline queue, file storage or customer lookup.
  register('scan-test',{
    tabs:['settings','loads-dubai','loads-usa','loads-china','loads-erbil'],allow,target,name:()=>t('test'),
    load:c=>({history:c.trial||[],expected:c.expected||''}),
    draw(c,r){
      const times=r.history.map(x=>x.ms).sort((a,b)=>a-b),n=times.length;
      const median=n?Math.round((times[Math.floor((n-1)/2)]+times[Math.floor(n/2)])/2):null;
      return handheldTrial()+'<div data-camera-test>'+info(t('testHint'),'gb-warn')+info(t('testInfo'))+
        '<form data-trial class="gb-form">'+field(t('chosen'),'gc','text',r.expected,'dir="ltr" maxlength="34" required autocapitalize="characters" placeholder="GC-…"')+
        save(t('testStart'))+'</form></div>'+
        (!n?'':title(t('sheet')+' '+bdi(r.expected))+grid(card(t('count'),amount(n)),card(t('median'),amount(median)),
          ...['matched','testOther','testMissing','testReview'].map(k=>card(t(k),amount(r.history.filter(x=>x.status===k).length))))+
        table(['tracking','format','showCode','status','time'].map(t),r.history.slice().reverse().map(x=>[bdi(x.tracking),bdi(x.format),bdi(x.read),t(x.status),amount(x.ms)])));
    },
    bind(c){
      bindHandheld(c);
      const form=c.box.querySelector('[data-trial]');
      form.onsubmit=e=>{
        e.preventDefault();
        if(!form.reportValidity()||!c.current()||c.camera)return;
        const gc=window.gcLabelReader.customerCode(form.elements.gc.value);
        const warn=msg=>{form.querySelector('[data-form-result]').textContent=msg};
        if(!gc||!/^gc/i.test(form.elements.gc.value.trim()))return warn(t('invalid'));
        const rows=[];
        camera(c,{title:t('test'),hint:t('hint'),parcels:true,code:(tracking,meta,cam)=>{
          if(rows.some(x=>x.tracking===tracking)){window.gcScanFeedback?.beep(false,'duplicate');return true;}
          const decision=window.gcLabelReader.customerCheck(gc,meta);
          const status=decision.reason?({missing:'testMissing',other:'testOther'}[decision.reason]||'testReview'):'matched';
          const read=decision.codes.join(' / ')||'—';
          rows.push({tracking,status,read,format:meta.format,ms:meta.processingMs});
          window.gcScanFeedback?.beep(!decision.reason,'conflict');
          cam.setCount(rows.length+' / 100');cam.setStatus(t(status)+' · '+bdi(read)+' · '+bdi(tracking),decision.reason?'bad':'ok');
          if(rows.length>=100)cam.stop();
          return true;
        }},()=>{c.trial=rows;c.expected=gc;c.go({})},warn);
      };
    }
  });
})();
