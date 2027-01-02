// Goods that the origin could not register carry the labels of their courier. Erbil scans each label once: the save
// registers and receives the parcels of one customer, with weight and price. The server is the one in memory of
// tests/harness/erbil-dock.mjs; names, codes and numbers are invented.
import assert from 'node:assert/strict';
import {launchStaffBrowser,setSiteLanguage} from './harness/staff-page.mjs';
import {PNG,X,action,focused,handScan,openDock,plain} from './harness/erbil-dock.mjs';

const browser=await launchStaffBrowser();
const JT=n=>'JT5201000000'+String(n).padStart(2,'0');
const codes=post=>JSON.parse(post.labels).map(x=>x.code);
const until=async ready=>{for(let i=0;i<500&&!await ready();i++)await new Promise(done=>setTimeout(done,20));assert.ok(await ready(),String(ready));};
const stored=p=>p.evaluate(()=>Object.entries(localStorage).filter(([k])=>k.startsWith('gc-erbil-labels/')).flatMap(([,v])=>JSON.parse(v).map(x=>x.code)));
const chips=(goods,fold)=>goods.locator('[data-er-fold='+fold+'] .btn').evaluateAll(all=>all.map(b=>b.textContent.replace(/[\u2066-\u2069✕]/g,'').trim()));

// The goods form of load 60. camera: the reader is replaced by one that shows exactly the labels the test holds up.
async function form(options={},camera=true){
  const t=await openDock(browser,{setup:db=>db.add({id:X,load_code:'60'}),...options}), {p,goods}=t;
  const show=async()=>{
    if(camera)await p.evaluate(()=>{
      window.gcLabelReader={...window.gcLabelReader,live:async options=>{
        const el=document.createElement('div'), status=document.createElement('div');
        el.className='test-camera';el.style.cssText='position:fixed;inset:0 0 auto;z-index:2147483647;padding:40px;background:#fff;color:#000';el.append(status);document.body.append(el);
        const stop=()=>{if(el.isConnected){el.remove();options.onClose();}};
        window.camera={options,status,stop,el};
        return{el,stop,setStatus:(html,tone)=>{status.innerHTML=html;status.dataset.tone=tone;},setCount:text=>{el.dataset.count=text;}};
      }};
    });
    await p.evaluate(id=>void window.gcErbilRegister.goods({id,load_code:'60'}),X);
    await goods.waitFor();
  };
  await show();
  const label=(code,more={})=>p.evaluate(([code,more])=>window.camera.options.onCode(code,{format:'code_128',gc:'',gcCodes:[],gcCertain:false,ocrIssue:'',...more}),[code,more]);
  return {...t,show,label,
    clear:(code,gc)=>label(code,{gc,gcCodes:[gc],gcCertain:true}),
    status:()=>p.evaluate(()=>window.camera.status.textContent.replace(/[\u2066-\u2069]/g,'').replace(/\s+/g,' ').trim()),
    tone:()=>p.evaluate(()=>window.camera.status.dataset.tone),
    open:()=>goods.locator('[data-er-camera]').click(),
    close:()=>p.evaluate(()=>window.camera.stop()),
    fold:name=>goods.locator('[data-er-fold='+name+'] summary').click(),
    save:()=>goods.locator('[type=submit]').click(),
    note:goods.locator('[data-er-note]')};
}

try{
  // ---------- a pile of parcels of several customers, scanned once ----------
  {
    const t=await form(), {p,db,goods}=t;
    await focused(p,'#gcerGc');
    assert.equal(await goods.locator('[data-er-fold]').count(),0);
    await t.open();
    const camera=await p.evaluate(()=>{const {parcels,title,intake,hint}=window.camera.options;return{parcels,title,intake,hint,behind:document.querySelector('#glModal').inert};});
    assert.deepEqual(camera,{parcels:true,title:'سکانی لیبڵەکان',intake:{customer:'سکانی لیبڵەکان',load:'60'},hint:'بارکۆد و کۆدی GC پێکەوە پیشان بدە.',behind:true});

    assert.equal(await t.clear(JT(1),'GC-1005'),true);
    assert.match(await t.status(),/^✓ GC-1005 · 1 پارسێل · JT520100000001$/);
    assert.equal(await t.clear(JT(2),'GC-1005'),true);
    assert.match(await t.status(),/^✓ GC-1005 · 2 پارسێل/);
    assert.equal(await t.clear(JT(3),'GC-1044'),true);
    // No readable code, or one that is not certain: the parcel is kept and nobody is guessed.
    assert.equal(await t.label(JT(4)),true);
    assert.equal(await t.status(),'✓ JT520100000004کۆدی GC نەخوێندرایەوە');
    assert.equal(await t.label(JT(5),{gc:'GC-1031',gcCodes:['GC-1031']}),true);
    assert.equal(await t.status(),'✓ JT520100000005کۆدی GC بە ڕوونی نەخوێندرایەوە');
    assert.equal(await p.evaluate(()=>window.camera.el.dataset.count),'5 پارسێل');
    // Seen again: one parcel stays one parcel.
    assert.equal(await t.clear(JT(1),'GC-1005'),true);
    assert.match(await t.status(),/پێشتر سکان کراوە/);
    assert.equal(await t.tone(),'warn');
    // Other codes on the same label are not parcels. A number of an unknown courier is taken on purpose only.
    assert.equal(await t.label('C26000000000000'),'skip');
    assert.match(await t.status(),/ژمارەی داواکاری فرۆشگا/);
    assert.equal(await t.label('5901234123457',{format:'ean_13'}),'skip');
    assert.equal(await t.label('GC-1005-7A1F0000-C001'),'skip');
    assert.equal(await p.locator('.test-camera [data-er-doubt]').count(),0);
    assert.equal(await t.label('XQ778899'),'skip');
    assert.match(await t.status(),/^XQ778899 · کۆدی نەناسراو/);
    assert.equal(await p.evaluate(()=>window.camera.el.dataset.count),'5 پارسێل');
    await p.locator('.test-camera [data-er-doubt]').click();
    assert.match(await t.status(),/^✓ XQ778899/);
    assert.equal(await p.evaluate(()=>window.camera.el.dataset.count),'6 پارسێل');
    assert.equal(db.lines.length,0,'scanning alone registers nothing');

    // Afterwards the first customer is in the form, with their parcels counted.
    await t.close();
    assert.equal(await p.evaluate(()=>document.querySelector('#glModal').inert),false);
    assert.equal(await p.locator('#gcerGc').inputValue(),'GC-1005');
    await goods.locator('[data-er-customer]',{hasText:'Shilan'}).waitFor();
    await focused(p,'#gcerType');
    assert.deepEqual([await p.locator('#gcerPieces').inputValue(),await p.locator('#gcerBoxes').inputValue()],['2','']);
    assert.equal(await plain(goods.locator('label[for=gcerBoxes]')),'کارتۆنی بێ لیبڵ');
    assert.equal(await plain(goods.locator('[data-er-fold=own] summary')),'2 پارسێلی ئەم کڕیارە');
    assert.deepEqual(await chips(goods,'own'),[JT(1),JT(2)]);
    assert.equal(await plain(goods.locator('[data-er-fold=next] summary')),'کڕیارەکانی دواتر 1');
    await t.fold('next');
    assert.deepEqual(await chips(goods,'next'),['GC-1044 · 1']);
    assert.equal(await plain(goods.locator('[data-er-fold=loose] summary')),'بێ کۆدی GC 3');

    // Only the weight is missing. Enter skips the cartons, because every label is a piece.
    await p.locator('#gcerType').fill('SHEIN');
    await p.locator('#gcerType').press('Enter');
    await focused(p,'#gcerWeight');
    await p.locator('#gcerWeight').fill('6.2');
    await p.locator('#gcerWeight').press('Enter');
    await goods.locator('[data-er-last]',{hasText:'GC-1005'}).waitFor();
    const [first]=action(db.posts,'erbil_register_line');
    assert.deepEqual([first.gc_code,first.item_type,first.pieces,first.boxes,first.weight_kg],['GC-1005','SHEIN','2',undefined,'6.2']);
    assert.deepEqual(JSON.parse(first.labels),[{code:JT(1),carrier:'J&T',method:'barcode'},{code:JT(2),carrier:'J&T',method:'barcode'}]);
    const line=goods.locator('[data-er-last] .gcer-line');
    assert.match(await plain(line),/SHEIN · 2 دانە 6\.2 kg · 9\.30\$/);
    assert.equal(await line.locator('[data-er-stickers-open]').count(),0,'a parcel with a label needs no sticker');
    assert.match(await plain(goods.locator('[data-er-progress]')),/^1 کڕیار · 2 \/ 40 کارتۆن · 6\.2 \/ 1,250 kg$/);

    // The next customer comes by itself, with the same type. Then the parcels without a code, one by one.
    assert.equal(await p.locator('#gcerGc').inputValue(),'GC-1044');
    assert.deepEqual([await p.locator('#gcerType').inputValue(),await p.locator('#gcerPieces').inputValue(),await p.locator('#gcerWeight').inputValue()],['SHEIN','1','']);
    await focused(p,'#gcerWeight');
    await p.locator('#gcerWeight').fill('3');
    await t.save();
    await goods.locator('[data-er-last]',{hasText:'GC-1044'}).waitFor();
    assert.equal(await p.locator('#gcerGc').inputValue(),'');
    await focused(p,'#gcerGc');
    assert.deepEqual(await chips(goods,'own'),[JT(4)]);
    await p.locator('#gcerGc').fill('1012');
    await goods.locator('[data-er-customer]',{hasText:'Rebin'}).waitFor();
    // Two more wait without a code. Staff say whose they are; an unclear reading is only shown.
    await t.fold('loose');
    assert.deepEqual(await chips(goods,'loose'),[JT(5)+' · GC-1031?','XQ778899','هەموویان']);
    await goods.locator('[data-er-join=XQ778899]').click();
    assert.deepEqual([await p.locator('#gcerPieces').inputValue(),await chips(goods,'own')],['2',[JT(4),'XQ778899']]);
    await p.locator('#gcerWeight').fill('2');
    await t.save();
    await goods.locator('[data-er-last]',{hasText:'GC-1012'}).waitFor();
    assert.deepEqual(codes(action(db.posts,'erbil_register_line').at(-1)),[JT(4),'XQ778899']);
    // The last one offers the code that was nearly read.
    assert.deepEqual(await chips(goods,'own'),[JT(5)]);
    await goods.locator('[data-er-guess=GC-1031]').click();
    await goods.locator('[data-er-customer]',{hasText:'Dilnya'}).waitFor();
    await focused(p,'#gcerWeight');
    await p.locator('#gcerWeight').fill('1');
    await t.save();
    await goods.locator('[data-er-last]',{hasText:'GC-1031'}).waitFor();
    assert.deepEqual([db.parcels.size,db.lines.length,await goods.locator('[data-er-fold]').count()],[6,4,0]);
    assert.equal(await plain(goods.locator('label[for=gcerBoxes]')),'کارتۆن');
    await focused(p,'#gcerGc');
    assert.equal(await p.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('gc-erbil-labels/')).length),0);
    assert.deepEqual(t.errors,[]);
    await t.context.close();
  }

  // ---------- a number typed by hand or read by a hand scanner belongs to the customer in the form ----------
  {
    const t=await form({},false), {p,db,goods}=t, track=p.locator('#gcerTrack');
    await p.locator('#gcerGc').fill('1005');
    await track.fill(JT(1));await track.press('Enter');          // the whole number at once, as a scanner does, before the name has arrived
    await goods.locator('[data-er-customer]',{hasText:'Shilan'}).waitFor();
    assert.deepEqual(await chips(goods,'own'),[JT(1)]);
    assert.equal(await track.inputValue(),'');
    await focused(p,'#gcerTrack');
    // A customer code is no tracking number.
    await track.fill('GC-1044');await track.press('Enter');
    await t.note.filter({hasText:'ژمارەی تراکینگ دروست نییە'}).waitFor();
    await track.fill(JT(1));await track.press('Enter');
    await t.note.filter({hasText:'پێشتر سکان کراوە'}).waitFor();
    // Two cartons have no label. They get stickers; the labelled parcels do not.
    await p.locator('#gcerType').fill('SHEIN');
    await p.locator('#gcerBoxes').fill('2');
    await p.locator('#gcerWeight').fill('30');
    // A number that was typed and not confirmed with Enter is not lost.
    await track.fill(JT(2));
    await t.save();
    await goods.locator('[data-er-last]',{hasText:'GC-1005'}).waitFor();
    const post=action(db.posts,'erbil_register_line')[0];
    assert.deepEqual([post.boxes,post.pieces,JSON.parse(post.labels).map(x=>[x.code,x.method])],['2','2',[[JT(1),'barcode'],[JT(2),'manual']]]);
    assert.match(await plain(goods.locator('[data-er-last] .gcer-line')),/SHEIN · 2 کارتۆن · 2 دانە/);
    assert.match(await plain(goods.locator('[data-er-progress]')),/4 \/ 40 کارتۆن/);
    assert.equal(await goods.locator('[data-er-stickers-open]').count(),1);

    // Goods without a label go in as before. Staff may count more pieces than labels, never fewer.
    await p.locator('#gcerGc').fill('1044');
    await p.locator('#gcerBoxes').fill('1');await p.locator('#gcerWeight').fill('4');
    await t.save();
    await goods.locator('[data-er-last]',{hasText:'GC-1044'}).waitFor();
    assert.equal(action(db.posts,'erbil_register_line').at(-1).labels,undefined);
    await p.locator('#gcerGc').fill('1012');
    await goods.locator('[data-er-customer]',{hasText:'Rebin'}).waitFor();
    for(const n of [3,4]){await track.fill(JT(n));await track.press('Enter');}
    assert.equal(await p.locator('#gcerPieces').inputValue(),'2');
    await p.locator('#gcerPieces').fill('5');
    await track.fill(JT(5));await track.press('Enter');
    assert.equal(await p.locator('#gcerPieces').inputValue(),'5');
    await p.locator('#gcerPieces').fill('1');
    await p.locator('#gcerWeight').fill('7');
    const before=db.posts.length;
    await t.save();
    await t.note.filter({hasText:'هەر پارسێلێکی سکانکراو یەک دانەیە'}).waitFor();
    assert.deepEqual([action(db.posts,'erbil_register_line').length,db.posts.length],[2,before]);
    // One label was not theirs after all.
    await p.locator('#gcerPieces').fill('3');
    await t.fold('own');
    await goods.locator('[data-er-drop='+JT(4)+']').click();
    assert.equal(await p.locator('#gcerPieces').inputValue(),'2');
    await t.save();
    await goods.locator('[data-er-last]',{hasText:'GC-1012'}).waitFor();
    assert.deepEqual(codes(action(db.posts,'erbil_register_line').at(-1)),[JT(3),JT(5)]);
    assert.deepEqual(t.errors,[]);
    await t.context.close();
  }

  // A hand scanner works before a customer is chosen: the first parcel waits in the form for its code.
  {
    const t=await form({},false), {p,goods}=t;
    await p.locator('#gcerTrack').focus();
    await handScan(p,JT(1));
    await goods.locator('[data-er-fold=own]',{hasText:JT(1)}).waitFor();
    await handScan(p,JT(2));
    await goods.locator('[data-er-fold=loose]').waitFor();
    assert.deepEqual([await chips(goods,'own'),await p.locator('#gcerGc').inputValue()],[[JT(1)],'']);
    await p.locator('#gcerGc').fill('1005');
    await goods.locator('[data-er-customer]',{hasText:'Shilan'}).waitFor();
    await t.fold('loose');
    await goods.locator('[data-er-join='+JT(2)+']').click();
    assert.deepEqual([await chips(goods,'own'),await p.locator('#gcerPieces').inputValue()],[[JT(1),JT(2)],'2']);
    assert.deepEqual(t.errors,[]);
    await t.context.close();
  }

  // ---------- parcels that are registered already ----------
  {
    const t=await form(), {p,db,goods}=t;
    db.line(X,'GC-1044','IHERB',{pieces:1,boxes:0,weight_kg:2,amount_usd:20,erbil_arrived_at:'2026-12-25T09:00:00Z'});
    db.parcels.set(JT(9),{line:db.lines[0].id});
    await t.open();
    await t.clear(JT(1),'GC-1005');
    await t.clear(JT(9),'GC-1005');
    await p.waitForFunction(()=>window.camera.status.dataset.tone==='bad');
    assert.equal(await t.status(),'پێشتر تۆمارکراون: JT520100000009 · بار 60 · GC-1044 · Aras <img src=x>');
    await t.close();
    assert.deepEqual(await chips(goods,'own'),[JT(1)]);
    assert.equal(await plain(goods.locator('[data-er-labels] [role=alert]')),'پێشتر تۆمارکراون JT520100000009 · بار 60 · GC-1044 · Aras <img src=x>');
    assert.equal(await goods.locator('[data-er-labels] img').count(),0);

    // Someone else registers a parcel between the scan and the save: the save refuses it, the rest stays in the form.
    await p.locator('#gcerTrack').fill(JT(2));await p.locator('#gcerTrack').press('Enter');
    await goods.locator('[data-er-fold=own]',{hasText:JT(2)}).waitFor();
    await p.waitForFunction(()=>true);
    db.parcels.set(JT(2),{line:db.lines[0].id});
    await p.locator('#gcerType').fill('SHEIN');await p.locator('#gcerWeight').fill('5');
    await t.save();
    await t.note.filter({hasText:JT(2)}).waitFor();
    assert.equal(db.lines.length,1,'nothing of it was saved');
    assert.deepEqual([await chips(goods,'own'),await p.locator('#gcerPieces').inputValue(),await p.locator('#gcerWeight').inputValue()],[[JT(1)],'1','5']);
    await t.save();
    await goods.locator('[data-er-last]',{hasText:'GC-1005'}).waitFor();
    assert.deepEqual(codes(action(db.posts,'erbil_register_line').at(-1)),[JT(1)]);
    assert.equal(await goods.locator('[data-er-labels] [role=alert]').count(),0);
    assert.deepEqual(t.errors,[]);
    await t.context.close();
  }

  // ---------- the customer announced the parcel in advance ----------
  {
    const t=await form(), {p,db,goods}=t;
    db.announced.set(JT(1),'GC-1031').set(JT(2),'GC-1044');
    await t.open();
    await t.clear(JT(2),'GC-1005');                   // the label says one customer, the notice another
    await t.label(JT(1));                             // no code on the label, but its owner announced it
    await t.close();
    const away=goods.locator('[data-er-away]');
    await away.waitFor();
    assert.equal(await p.locator('#gcerGc').inputValue(),'GC-1005');
    await t.fold('next');
    await goods.locator('[data-er-turn=GC-1031]').waitFor();
    assert.equal(await goods.locator('[data-er-fold=loose]').count(),0);
    assert.equal(await plain(away),'GC-1044 · 1');
    await p.locator('#gcerType').fill('SHEIN');await p.locator('#gcerWeight').fill('5');
    await t.save();
    await t.note.filter({hasText:'بە ناوی کڕیارێکی ترە'}).waitFor();
    assert.equal(db.lines.length,0);
    // It moves to the customer who announced it.
    await p.locator('#gcerWeight').fill('');
    await away.click();
    assert.deepEqual([await goods.locator('[data-er-fold=own]').count(),await p.locator('#gcerPieces').inputValue()],[0,'']);
    assert.deepEqual((await chips(goods,'next')).sort(),['GC-1031 · 1','GC-1044 · 1']);
    await goods.locator('[data-er-turn=GC-1044]').click();
    await goods.locator('[data-er-customer]',{hasText:'GC-1044'}).waitFor();
    assert.deepEqual([await chips(goods,'own'),await goods.locator('[data-er-away]').count()],[[JT(2)],0]);
    await p.locator('#gcerWeight').fill('5');
    await t.save();
    await goods.locator('[data-er-last]',{hasText:'GC-1044'}).waitFor();
    // Or staff know better: a second press saves it for the customer in the form.
    assert.equal(await p.locator('#gcerGc').inputValue(),'GC-1031');
    await p.locator('#gcerGc').fill('1012');
    await goods.locator('[data-er-customer]',{hasText:'Rebin'}).waitFor();
    assert.equal(await plain(goods.locator('[data-er-away]')),'GC-1031 · 1');
    await p.locator('#gcerWeight').fill('120');                 // and the weight is unusual: two questions, asked one by one
    await t.save();
    await t.note.filter({hasText:'بە ناوی کڕیارێکی ترە'}).waitFor();
    await t.save();
    await t.note.filter({hasText:'ئاسایی دیار نییە'}).waitFor();
    assert.equal(db.lines.length,1);
    await t.save();
    await goods.locator('[data-er-last]',{hasText:'GC-1012'}).waitFor();
    assert.deepEqual(codes(action(db.posts,'erbil_register_line').at(-1)),[JT(1)]);
    assert.deepEqual(t.errors,[]);
    await t.context.close();
  }

  // ---------- nothing scanned is lost ----------
  {
    const t=await form(), {p,db,goods}=t;
    await t.open();
    await t.clear(JT(1),'GC-1005');await t.clear(JT(2),'GC-1044');
    await t.close();
    await goods.locator('[data-er-customer]',{hasText:'Shilan'}).waitFor();
    await p.locator('#gcerTrack').fill(JT(3));await p.locator('#gcerTrack').press('Enter');
    // To the next customer and back: a number that was put into the form of a customer stays with that customer.
    await t.fold('next');
    await p.locator('#gcerWeight').fill('9');
    const asked=[];
    p.on('dialog',d=>{asked.push(d.message());d[asked.length===1?'dismiss':'accept']();});
    await goods.locator('[data-er-turn=GC-1044]').click();
    assert.deepEqual([await p.locator('#gcerGc').inputValue(),await p.locator('#gcerWeight').inputValue()],['GC-1005','9']);
    await goods.locator('[data-er-turn=GC-1044]').click();
    await goods.locator('[data-er-customer]',{hasText:'GC-1044'}).waitFor();
    assert.deepEqual(asked,Array(2).fill('ئەوەی نووسیوتە هێشتا تۆمار نەکراوە. دەچیتە سەر کڕیارێکی تر؟'));
    assert.deepEqual([await p.locator('#gcerWeight').inputValue(),await chips(goods,'own'),await p.locator('#gcerPieces').inputValue()],['',[JT(2)],'1']);
    await t.fold('next');
    assert.deepEqual(await chips(goods,'next'),['GC-1005 · 2']);
    await goods.locator('[data-er-turn=GC-1005]').click();
    assert.equal(asked.length,2);                    // nothing was typed, so nothing is asked
    assert.deepEqual(await chips(goods,'own'),[JT(1),JT(3)]);

    // Closed without saving: staff are told, and the form opens with the same parcels.
    await p.locator('#glModal .modal-head [data-close]').click();
    await p.locator('.toast,#toast',{hasText:'پارسێلی سکانکراوی تۆمارنەکراو: 3'}).first().waitFor();
    const kept=await p.evaluate(()=>Object.entries(localStorage).filter(([k])=>k.startsWith('gc-erbil-labels/')));
    assert.equal(kept.length,1);
    assert.doesNotMatch(kept[0][1],/Shilan|Aras|964/,'no name and no phone number is kept');
    await t.show();
    await goods.locator('[data-er-customer]',{hasText:'Shilan'}).waitFor();
    assert.deepEqual([await chips(goods,'own'),await p.locator('#gcerPieces').inputValue()],[[JT(1),JT(3)],'2']);
    // Meanwhile a colleague registered one of them: the form asks the server again.
    await p.locator('#glModal .modal-head [data-close]').click();
    db.line(X,'GC-1005','IHERB',{pieces:1,boxes:0});db.parcels.set(JT(3),{line:db.lines[0].id});
    await t.show();
    await goods.locator('[data-er-labels] [role=alert]',{hasText:JT(3)}).waitFor();
    assert.deepEqual(await chips(goods,'own'),[JT(1)]);
    // Another person on the same phone does not see them, and after a week they are gone.
    await p.locator('#glModal .modal-head [data-close]').click();
    await p.evaluate(()=>{const k=Object.keys(localStorage).find(k=>k.startsWith('gc-erbil-labels/')), parts=k.split('/');
      localStorage.setItem([parts[0],'someone-else',parts[2]].join('/'),localStorage.getItem(k));
      localStorage.setItem(k,JSON.stringify(JSON.parse(localStorage.getItem(k)).map(s=>({...s,at:s.at-8*86400000}))));});
    await t.show();
    await focused(p,'#gcerGc');
    assert.deepEqual([await goods.locator('[data-er-fold]').count(),await p.locator('#gcerGc').inputValue()],[0,'']);
    assert.deepEqual(t.errors,[]);
    await t.context.close();
  }

  // The answer of a save is lost: pressed again, it is the same save, and no parcel counts twice.
  {
    const t=await form(), {p,db,goods}=t;
    await t.open();
    await t.clear(JT(1),'GC-1005');await t.clear(JT(2),'GC-1005');
    await t.close();
    await p.locator('#gcerType').fill('SHEIN');await p.locator('#gcerWeight').fill('6');
    db.loseNext();
    await t.save();
    await goods.locator('[data-er-note].bad').waitFor();
    assert.deepEqual([db.lines.length,await chips(goods,'own'),await p.locator('#gcerWeight').inputValue()],[1,[JT(1),JT(2)],'6']);
    await t.save();
    await goods.locator('[data-er-last]',{hasText:'GC-1005'}).waitFor();
    const posts=action(db.posts,'erbil_register_line');
    assert.equal(posts.length,2);
    assert.equal(posts[0].request,posts[1].request);
    assert.deepEqual([db.lines.length,db.lines[0].pieces,db.lines[0].weight_kg],[1,2,6]);

    // More parcels of the same customer and type join the same goods, on purpose.
    await t.open();
    await t.clear(JT(3),'GC-1005');
    await t.close();
    await p.locator('#gcerWeight').fill('2');
    await t.save();
    await goods.locator('[data-er-add]').waitFor();
    assert.match(await plain(goods.locator('.gcer-twin')),/2 دانە · 6 kg .*3 دانە · 8 kg/);
    await goods.locator('[data-er-add]').click();
    await p.waitForFunction(()=>document.querySelector('[data-er-last]').textContent.includes('3'));
    assert.deepEqual([db.lines.length,db.lines[0].pieces,db.lines[0].weight_kg,db.parcels.size],[1,3,8,3]);
    assert.deepEqual(t.errors,[]);
    await t.context.close();
  }

  // Saved before the server could say who announced the parcel (its answer is late, or never came): the save asks.
  for(const late of [true,false]){
    const t=await form({},false), {p,db,goods}=t;
    db.announced.set(JT(1),'GC-1044');
    await p.locator('#gcerGc').fill('GC-1005');
    await goods.locator('[data-er-customer]',{hasText:'Shilan'}).waitFor();
    let release=()=>{};
    if(late)db.holdOn(new Promise(done=>{release=done;}));else db.failNext(500);
    await p.locator('#gcerTrack').fill(JT(1));await p.locator('#gcerTrack').press('Enter');
    await until(()=>action(db.posts,'erbil_check_labels').length);
    db.holdOn(null);
    await p.locator('#gcerType').fill('SHEIN');await p.locator('#gcerWeight').fill('5');
    await t.save();
    await t.note.filter({hasText:'بە ناوی کڕیارێکی ترە'}).filter({hasText:'GC-1044'}).waitFor();
    assert.deepEqual([db.lines.length,await plain(goods.locator('[data-er-away]'))],[0,'GC-1044 · 1']);
    release();
    await t.save();
    await goods.locator('[data-er-last]',{hasText:'GC-1005'}).waitFor();
    assert.deepEqual(action(db.posts,'erbil_register_line').map(x=>JSON.parse(x.labels)[0].owner),[undefined,'GC-1044']);
    assert.deepEqual([db.lines.length,await stored(p)],[1,[]]);
    assert.deepEqual(t.errors,[]);
    await t.context.close();
  }

  // Parcels of several other customers: the question names every one of them, and news after an answer is asked about too.
  {
    const t=await form(), {p,db,goods}=t;
    for(const n of [1,2,3])db.announced.set(JT(n),'GC-1044');
    await p.locator('#gcerGc').fill('GC-1005');
    await goods.locator('[data-er-customer]',{hasText:'Shilan'}).waitFor();
    for(const n of [1,2,3,4]){await p.locator('#gcerTrack').fill(JT(n));await p.locator('#gcerTrack').press('Enter');}
    await goods.locator('[data-er-away]',{hasText:'GC-1044 · 3'}).waitFor();
    await until(()=>action(db.posts,'erbil_check_labels').some(x=>String(x.codes).includes(JT(4))));
    db.announced.set(JT(4),'GC-1031');                // a moment later
    await p.locator('#gcerType').fill('SHEIN');await p.locator('#gcerWeight').fill('5');
    const named=async()=>(await plain(t.note)).match(/GC-\d+ · \d+|JT\d+ · GC-\d+( · GC-\d+)?/g);
    await t.save();
    await t.note.filter({hasText:'بە ناوی کڕیاری ترن'}).waitFor();
    assert.deepEqual([await named(),action(db.posts,'erbil_register_line').length],[['GC-1044 · 3'],0]);
    await t.save();
    await t.note.filter({hasText:'GC-1031'}).waitFor();
    assert.deepEqual([await named(),db.lines.length],[['GC-1044 · 3',JT(4)+' · GC-1031'],0]);
    await t.save();
    await goods.locator('[data-er-last]',{hasText:'GC-1005'}).waitFor();
    assert.deepEqual(JSON.parse(action(db.posts,'erbil_register_line').at(-1).labels).map(x=>x.owner),['GC-1044','GC-1044','GC-1044','GC-1031']);
    // The label names one customer and the notice another: both names are seen, also when the notice changes hands.
    db.announced.set(JT(5),'GC-1031');
    await t.open();await t.clear(JT(5),'GC-1044');await t.close();
    await goods.locator('[data-er-customer]',{hasText:'GC-1044'}).waitFor();
    await p.locator('#gcerGc').fill('GC-1012');
    await goods.locator('[data-er-customer]',{hasText:'Rebin'}).waitFor();
    await until(()=>action(db.posts,'erbil_check_labels').some(x=>String(x.codes).includes(JT(5))));
    await p.locator('#gcerWeight').fill('5');
    await t.save();
    await t.note.filter({hasText:'بە ناوی کڕیارێکی ترە'}).waitFor();
    assert.deepEqual(await named(),[JT(5)+' · GC-1044 · GC-1031']);
    db.announced.set(JT(5),'GC-1044');
    await t.save();
    await until(async()=>(await named())?.join()===JT(5)+' · GC-1044');
    assert.equal(db.lines.length,1);
    await t.save();
    await goods.locator('[data-er-last]',{hasText:'GC-1012'}).waitFor();
    assert.deepEqual(action(db.posts,'erbil_register_line').slice(-2).map(x=>JSON.parse(x.labels)[0].owner),['GC-1031','GC-1044']);
    assert.deepEqual(t.errors,[]);
    await t.context.close();
  }

  // One save takes 300 parcels. What a customer has beyond that waits for the next save.
  {
    const t=await form(), {p,db,goods}=t;
    await t.open();await t.clear(JT(1),'GC-1005');await t.close();
    await goods.locator('[data-er-customer]',{hasText:'Shilan'}).waitFor();
    assert.equal(await goods.locator('[data-er-labels]',{hasText:'لە یەک تۆمارکردندا'}).count(),0);
    await p.locator('#glModal .modal-head [data-close]').click();
    await p.evaluate(()=>{const k=Object.keys(localStorage).find(k=>k.startsWith('gc-erbil-labels/')), [one]=JSON.parse(localStorage.getItem(k));
      localStorage.setItem(k,JSON.stringify(Array.from({length:301},(_,i)=>({...one,code:'JTE'+(600000000000+i)}))));});
    await t.show();
    await goods.locator('[data-er-customer]',{hasText:'Shilan'}).waitFor();
    assert.deepEqual([(await chips(goods,'own')).length,await p.locator('#gcerPieces').inputValue(),await chips(goods,'next')],[300,'300',['GC-1005 · 1']]);
    await goods.locator('[data-er-labels]',{hasText:'لە یەک تۆمارکردندا 300 پارسێل دەچێت'}).waitFor();
    await p.locator('#gcerType').fill('SHEIN');await p.locator('#gcerWeight').fill('90');
    await t.save();
    await goods.locator('[data-er-last]',{hasText:'GC-1005'}).waitFor();
    await p.waitForFunction(()=>document.querySelector('#gcerPieces').value==='1');
    assert.deepEqual([codes(action(db.posts,'erbil_register_line')[0]).length,await goods.locator('[data-er-labels]',{hasText:'لە یەک تۆمارکردندا'}).count()],[300,0]);
    await p.locator('#gcerWeight').fill('1');
    await t.save();
    await goods.locator('[data-er-add]').click();
    await until(()=>db.parcels.size===301);
    assert.deepEqual([db.lines.length,db.lines[0].pieces,db.lines[0].weight_kg],[1,301,91]);
    assert.deepEqual(t.errors,[]);
    await t.context.close();
  }

  // Closed while a save is on its way, and opened again: what was scanned meanwhile stays on the phone.
  {
    const t=await form(), {p,db,goods}=t;
    const shut=()=>p.locator('#glModal .modal-head [data-close]').click();
    await t.open();await t.clear(JT(1),'GC-1005');await t.close();
    await goods.locator('[data-er-customer]',{hasText:'Shilan'}).waitFor();
    await p.locator('#gcerType').fill('SHEIN');await p.locator('#gcerWeight').fill('6');
    let release;db.holdOn(new Promise(done=>{release=done;}));
    await t.save();
    await until(()=>action(db.posts,'erbil_register_line').length);
    await shut();
    db.holdOn(null);
    await t.show();
    await t.open();await t.clear(JT(2),'GC-1044');await t.close();
    assert.deepEqual(await stored(p),[JT(1),JT(2)]);
    release();
    await p.locator('.toast,#toast',{hasText:'پاشەکەوت کرا'}).first().waitFor();
    assert.deepEqual([db.lines.length,await stored(p)],[1,[JT(2)]]);
    // The form that is open hears from the server that the first parcel is registered, and keeps the second.
    await goods.locator('[data-er-customer]',{hasText:'Shilan'}).waitFor();
    await p.locator('#gcerType').fill('SHEIN');await p.locator('#gcerWeight').fill('6');
    await t.save();
    await goods.locator('[data-er-labels] [role=alert]',{hasText:JT(1)}).waitFor();
    assert.deepEqual([db.lines.length,await stored(p)],[1,[JT(2)]]);

    // Closed, and the server refuses: staff read that the goods were not saved.
    await p.locator('#gcerWeight').fill('');
    await t.fold('next');
    await goods.locator('[data-er-turn=GC-1044]').click();
    await goods.locator('[data-er-customer]',{hasText:'GC-1044'}).waitFor();
    db.announced.set(JT(2),'GC-1012');
    db.holdOn(new Promise(done=>{release=done;}));
    await p.locator('#gcerType').fill('SHEIN');await p.locator('#gcerWeight').fill('6');
    await t.save();
    await until(()=>action(db.posts,'erbil_register_line').length===3);
    await shut();release();
    await p.locator('.toast,#toast',{hasText:'پێشوەختە بۆ کڕیارێکی دیکە'}).first().waitFor();
    assert.deepEqual([db.lines.length,await stored(p)],[1,[JT(2)]]);
    assert.deepEqual(t.errors,[]);
    await t.context.close();
  }

  // Nothing is saved to a customer that staff did not see: the code was deleted, and a number was typed without Enter.
  {
    const t=await form(), {p,db,goods}=t;
    await t.open();
    await t.clear(JT(1),'GC-1005');await t.clear(JT(2),'GC-1044');
    await t.close();
    await goods.locator('[data-er-customer]',{hasText:'Shilan'}).waitFor();
    await t.fold('own');
    await goods.locator('[data-er-drop='+JT(1)+']').click();
    await p.locator('#gcerGc').fill('');
    await p.locator('#gcerType').fill('SHEIN');await p.locator('#gcerWeight').fill('5');
    await p.locator('#gcerTrack').fill(JT(3));
    await t.save();
    await goods.locator('[data-er-customer]',{hasText:'GC-1044'}).waitFor();
    await p.waitForTimeout(300);
    assert.deepEqual([action(db.posts,'erbil_register_line').length,await p.locator('#gcerGc').inputValue(),await chips(goods,'own')],[0,'GC-1044',[JT(2)]]);
    await t.save();
    await goods.locator('[data-er-last]',{hasText:'GC-1044'}).waitFor();
    assert.deepEqual(codes(action(db.posts,'erbil_register_line')[0]),[JT(2)]);
    assert.deepEqual(t.errors,[]);
    await t.context.close();
  }

  // Without network for a moment, a parcel is asked about again with the next one.
  {
    const t=await form(), {p,db,goods}=t;
    db.line(X,'GC-1044','IHERB',{pieces:1,boxes:0});db.parcels.set(JT(1),{line:db.lines[0].id});
    await t.open();
    db.offline=true;
    await t.clear(JT(1),'GC-1005');
    await p.waitForFunction(()=>window.camera.status.textContent.includes('GC-1005'));
    await p.waitForTimeout(300);
    assert.equal(await t.tone(),'ok');
    db.offline=false;
    await t.clear(JT(2),'GC-1005');
    await p.waitForFunction(()=>window.camera.status.dataset.tone==='bad');
    assert.match(await t.status(),/^پێشتر تۆمارکراون: JT520100000001/);
    await t.close();
    assert.deepEqual(await chips(goods,'own'),[JT(2)]);
    await t.context.close();
  }

  // ---------- the camera itself ----------
  {
    // The text reader needs a moment the first time: the first label waits for it once, the next ones do not.
    const t=await form(), {p,goods}=t;
    await t.open();
    assert.equal(await t.label(JT(1),{ocrIssue:'starting'}),'retry');
    assert.match(await t.status(),/خوێنەری نووسین هێشتا ئامادە نییە/);
    assert.equal(await t.label(JT(1),{ocrIssue:'starting'}),true);
    assert.equal(await t.label(JT(2),{ocrIssue:'starting'}),true);
    // Back, and the same person signs out of the phone meanwhile: the camera goes too.
    await p.evaluate(()=>{window.gcStaffIdentity={...window.gcStaffIdentity,id:'someone-else'};window.dispatchEvent(new Event('gc:staff-verified'));});
    await p.locator('.test-camera').waitFor({state:'detached'});
    assert.equal(await goods.count(),0);
    assert.deepEqual(t.errors,[]);
    await t.context.close();
  }
  for(const [error,text] of [['camera_denied','ڕێگە بە کامێرا نەدراوە'],['camera_unavailable','کامێرا بەردەست نییە']]){
    const t=await form({},false), {p}=t;
    await p.evaluate(error=>{window.gcLabelReader={...window.gcLabelReader,live:async()=>{throw new Error(error)}};},error);
    await t.open();
    await t.note.filter({hasText:text}).waitFor();
    assert.equal(await p.evaluate(()=>document.querySelector('#glModal').inert),false);
    await t.context.close();
  }
  {
    // Without a camera there is no button for it; typing and a hand scanner remain.
    const t=await openDock(browser,{setup:db=>db.add({id:X,load_code:'60'})});
    await t.p.evaluate(id=>{Object.defineProperty(navigator,'mediaDevices',{value:undefined,configurable:true});void window.gcErbilRegister.goods({id,load_code:'60'});},X);
    await t.goods.waitFor();
    assert.deepEqual([await t.goods.locator('[data-er-camera]').count(),await t.p.locator('#gcerTrack').isVisible()],[0,true]);
    await t.context.close();
  }

  // ---------- every language and both themes, on a small phone and a computer ----------
  {
    const t=await form({setup:db=>{db.add({id:X,load_code:'60'});db.line(X,'GC-1031','IHERB',{pieces:1,boxes:0});}}), {p,db,goods}=t;
    db.parcels.set(JT(20),{line:db.lines[0].id});
    db.announced.set(JT(2),'GC-1044');
    await t.open();
    await t.clear(JT(1),'GC-1005');await t.clear(JT(2),'GC-1005');await t.clear(JT(3),'GC-1005');
    await t.clear(JT(4),'GC-1012');await t.clear(JT(5),'GC-1031');await t.clear(JT(20),'GC-1031');
    await t.label(JT(6),{gc:'GC-1044',gcCodes:['GC-1044']});await t.label(JT(7));
    await t.close();
    await goods.locator('[data-er-labels] [role=alert]').waitFor();
    await goods.locator('[data-er-away]').waitFor();
    for(const name of ['own','next','loose'])await t.fold(name);
    await p.locator('#gcerType').fill('SHEIN');await p.locator('#gcerWeight').fill('9.4');
    await t.save();
    await t.note.filter({hasText:JT(2)}).waitFor();
    for(const [lang,width,theme] of [['ckb',390,'light'],['ar',320,'dark'],['en',1280,'light'],['en',320,'dark'],['ckb',1280,'dark']]){
      await setSiteLanguage(p,lang);
      await p.setViewportSize({width,height:844});
      await p.evaluate(x=>{localStorage.setItem('gc-staff-theme',x);document.documentElement.dataset.gcTheme=x},theme);
      await p.waitForTimeout(150);
      if(process.env.GC_SCAN_SHOTS){
        await p.setViewportSize({width,height:width>600?1250:1750});await p.waitForTimeout(200);
        await p.screenshot({path:process.env.GC_SCAN_SHOTS+'/goods-'+lang+width+theme+'.png'});
        await p.setViewportSize({width,height:844});
      }
      const text=await goods.evaluate(root=>root.innerText+[...root.querySelectorAll('[aria-label],[placeholder]')].map(e=>' '+e.getAttribute('aria-label')+' '+e.getAttribute('placeholder')).join(''));
      if(lang==='en')assert.doesNotMatch(text,/[\u0600-\u06ff]/,lang+width);
      if(lang==='ar')assert.doesNotMatch(text,/[ڵڕێەکۆگ]/,lang+width);
      assert.deepEqual(await goods.evaluate(root=>[root,...root.querySelectorAll('*')].filter(x=>x.clientWidth&&!x.matches('.sr-only,input,select,.gcwg-photo')&&x.scrollWidth>x.clientWidth+2).map(x=>[x.tagName,x.className,x.scrollWidth,x.clientWidth]).slice(0,4)),[],lang+width);
      // A finger hits every button of the scanned parcels.
      assert.deepEqual(await goods.locator('.gcer-scan .btn,.gcer-labels .btn,.gcer-labels summary').evaluateAll(all=>all.map(b=>b.getBoundingClientRect()).filter(r=>r.height&&r.height<44).length),0,lang+width);
    }
    assert.deepEqual(t.errors,[]);
    await t.context.close();
  }
  console.log('Erbil label scan passed: pile of several customers, unclear and missing codes, other codes on a label, one piece per label, stickers only without a label, hand scanner and typing, registered parcels, advance notices, kept parcels, lost answer, additions, camera refusals, languages and sizes.');
}finally{await browser.close()}
