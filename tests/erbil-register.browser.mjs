// Loads and goods that the origin could not register, entered in Erbil. The staff harness blocks writes to the
// live system: the small server of tests/harness/erbil-dock.mjs keeps everything in memory, and every name and code is invented.
import assert from 'node:assert/strict';
import {launchStaffBrowser,openLoad,setSiteLanguage} from './harness/staff-page.mjs';
import {L53,PNG,SEA,X,action,focused,openDock,plain} from './harness/erbil-dock.mjs';

const browser=await launchStaffBrowser();
const open=options=>openDock(browser,options);

try{
  // ---------- the load ----------
  {
    const t=await open(), {p,db,form,goods}=t, {posts}=db;
    await p.locator('[data-er-new]').click();
    await form.waitFor();
    assert.equal(await p.locator('#gcerRoute').inputValue(),'dubai/land');
    const suggested=await p.locator('#gcerCode').inputValue();
    assert.match(suggested,/^\d+$/);
    // It arrived today: by the clock of Erbil, where the 26th has begun.
    assert.deepEqual([await p.locator('#gcerArrived').inputValue(),await p.locator('#gcerArrived').getAttribute('max')],['2026-12-26','2026-12-26']);

    // The number follows the route until someone types one. A sea load is measured in CBM.
    assert.equal(await p.locator('#gcerCbm').isVisible(),false);
    await p.locator('#gcerRoute').selectOption('china/sea');
    assert.equal(await p.locator('#gcerCode').inputValue(),'CN-SEA-2');
    assert.equal(await p.locator('#gcerCbm').isVisible(),true);
    await p.locator('#gcerRoute').selectOption('dubai/land');
    assert.equal(await p.locator('#gcerCode').inputValue(),suggested);

    // The days of the month: seven in a row, none after the arrival, across two months.
    const day=d=>form.locator('[data-er-day="'+d+'"]'), chosen=form.locator('[data-er-chosen]');
    assert.equal(await form.locator('[data-er-day]').count(),31);
    assert.deepEqual(await form.locator('[data-er-day]').evaluateAll(x=>x.slice(0,8).map(e=>Math.round(e.getBoundingClientRect().top-x[0].getBoundingClientRect().top)===0)),[true,true,true,true,true,true,true,false]);
    assert.deepEqual([await day('2026-12-26').isEnabled(),await day('2026-12-27').isEnabled()],[true,false]);
    assert.equal(await form.locator('[data-er-month="1"]').isEnabled(),false);
    assert.match(await form.locator('[data-er-title]').innerText(),/12 \/ 2026/);
    for(const d of ['2026-12-19','2026-12-17','2026-12-18','2026-12-20'])await day(d).click();
    await day('2026-12-20').click();
    await form.locator('[data-er-month="-1"]').click();
    assert.match(await form.locator('[data-er-title]').innerText(),/11 \/ 2026/);
    assert.equal(await form.locator('[data-er-day]').count(),30);
    await day('2026-11-30').click();
    assert.match(await plain(chosen),/4 ڕۆژ: 30\/11 · 17\/12 · 18\/12 · 19\/12/);
    await form.locator('[data-er-month="1"]').click();
    assert.equal(await day('2026-12-18').getAttribute('aria-pressed'),'true');

    // Totals: 1,250 is a thousand, Kurdish digits are digits, words are not.
    const submit=()=>form.locator('[type=submit]').click(), bad=form.locator('[data-er-note].bad');
    await p.locator('#gcerCartons').fill('\u0664\u0660');
    await p.locator('#gcerKg').fill('abc');
    await submit();await bad.waitFor();await focused(p,'#gcerKg');
    await p.locator('#gcerKg').fill('1,250');
    // Goods cannot be from after the load left. The day is named and stays chosen.
    await form.locator('details summary').click();
    await p.locator('#gcerShipped').fill('2026-12-18');
    await submit();
    await form.locator('[data-er-note].bad',{hasText:'19/12'}).waitFor();
    assert.match(await chosen.innerText(),/19\/12/);
    assert.equal(posts.length,0);
    assert.equal(await day('2026-12-19').isEnabled(),true);
    await day('2026-12-19').click();
    assert.equal(await day('2026-12-19').isEnabled(),false);
    await p.locator('#gcerShipped').fill('2026-12-20');
    await day('2026-12-19').click();

    // A number that is taken opens the load that has it.
    await p.locator('#gcerCode').fill('53');
    // A number that was typed stays when the route changes.
    await p.locator('#gcerRoute').selectOption('china/sea');
    await p.locator('#gcerRoute').selectOption('dubai/land');
    assert.equal(await p.locator('#gcerCode').inputValue(),'53');
    await p.locator('#gcerNotes').fill('Dubai had no internet');
    await submit();
    await form.locator('[data-er-open]').waitFor();
    assert.match(await form.locator('[data-er-note]').innerText(),/53/);
    // Typing another number takes the message away. The answer gets lost: the second press finds the same load.
    await p.locator('#gcerCode').fill('55');
    assert.equal(await form.locator('[data-er-open]').count(),0);
    db.loseNext();
    await submit();await bad.waitFor();
    assert.equal(await p.locator('#gcerCode').inputValue(),'55');
    // What was changed since then is not dropped.
    await p.locator('#gcerCartons').fill('41');
    await submit();
    await goods.waitFor();
    const sent=action(posts,'erbil_register_load');
    assert.deepEqual(sent.map(x=>x.load_code),['53','55','55']);
    assert.match(sent[0].id,/^[0-9a-f-]{36}$/);
    assert.deepEqual(new Set(sent.map(x=>x.id)).size,1);
    const {action:_,id,...first}=sent[1];
    assert.deepEqual(first,{origin:'dubai',mode:'land',load_code:'55',arrived_on:'2026-12-26',shipped_on:'2026-12-20',goods_dates:['2026-11-30','2026-12-17','2026-12-18','2026-12-19'],cartons:40,weight_kg:1250,cbm:null,notes:'Dubai had no internet'});
    assert.deepEqual([db.loads.size,db.loads.get(id).declared_cartons],[1,41]);
    // The goods come next, on top of the page of the new load.
    assert.equal(await p.locator('[data-work-load="'+id+'"]').count(),1);
    assert.match(await p.locator('#glModalTitle').innerText(),/55/);
    await p.locator('#glModal .modal-head [data-close]').click();
    await p.locator('#glModal').waitFor({state:'detached'});

    // The page of the load says what Erbil was told, and offers the goods first.
    const card=p.locator('[data-er-card]');
    assert.match(await plain(card),/لە هەولێر تۆمارکراوە.*30\/11.*19\/12.*0 \/ 41.*0 \/ 1,250 kg/);
    assert.equal(await p.locator('.actions .btn.primary').count(),1);
    assert.equal(await p.locator('.actions [data-er-goods-open].primary').count(),1);
    assert.equal(await p.locator('[data-loading-open]').count(),0);
    assert.equal(await p.locator('.gl-receipt').count(),0);

    // Correct it: everything is there, the route stays, and all facts are sent together.
    await card.locator('[data-er-edit]').click();
    await form.waitFor();
    assert.equal(await p.locator('#gcerRoute').count(),0);
    assert.deepEqual(await p.locator('#gcerCode,#gcerArrived,#gcerCartons,#gcerKg,#gcerShipped,#gcerNotes').evaluateAll(x=>Object.fromEntries(x.map(e=>[e.id,e.value]))),
      {gcerCode:'55',gcerArrived:'2026-12-26',gcerCartons:'41',gcerKg:'1250',gcerShipped:'2026-12-20',gcerNotes:'Dubai had no internet'});
    assert.equal(await form.locator('details').evaluate(x=>x.open),true);
    await p.locator('#gcerCartons').fill('');
    await p.locator('#gcerArrived').fill('2026-12-24');
    await submit();
    await form.waitFor({state:'detached'});
    const {action:__,...facts}=action(posts,'update_load').at(-1);
    assert.deepEqual(facts,{id,load_code:'55',arrived_on:'2026-12-24',shipped_on:'2026-12-20',goods_dates:['2026-11-30','2026-12-17','2026-12-18','2026-12-19'],cartons:null,weight_kg:1250,cbm:null,notes:'Dubai had no internet'});
    await p.locator('h1 + p',{hasText:'24/12/2026'}).waitFor();

    // An empty load, registered by mistake, can go. Only after a yes.
    let ask=[];
    p.on('dialog',async d=>{ask.push(d.message());ask.length>1?await d.accept():await d.dismiss();});
    await card.locator('[data-er-edit]').click();
    await form.locator('[data-er-delete]').click();
    await p.waitForTimeout(80);
    assert.equal(action(posts,'erbil_delete_load').length,0);
    await form.locator('[data-er-delete]').click();
    await p.locator('[data-er-new]').waitFor();
    assert.deepEqual(action(posts,'erbil_delete_load'),[{action:'erbil_delete_load',id}]);
    assert.equal(ask.length,2);
    assert.equal(await p.locator('#glModal').count(),0);
    // Back in the list, on the loads that are in Erbil.
    assert.equal(await p.locator('[data-eb=arrived]').getAttribute('aria-selected'),'true');
    assert.deepEqual(t.errors,[]);
    await t.context.close();
  }
  // The day of Erbil does not depend on where the phone is; the taken number leads to its load.
  {
    const t=await open({timezoneId:'America/New_York'}), {p,form}=t;
    await p.locator('[data-er-new]').click();
    assert.equal(await p.locator('#gcerArrived').inputValue(),'2026-12-26');
    await p.locator('#gcerCode').fill('53');
    await form.locator('[type=submit]').click();
    await form.locator('[data-er-open]').click();
    await p.locator('[data-work-load="'+L53+'"]').waitFor();
    assert.equal(await p.locator('#glModal').count(),0);
    // A load the origin registered: goods it forgot can be added, but its facts are not Erbil's to change.
    assert.equal(await p.locator('.actions [data-er-goods-open]').count(),1);
    assert.equal(await p.locator('.actions [data-er-goods-open].primary,[data-er-card]').count(),0);
    assert.deepEqual(t.errors,[]);
    await t.context.close();
  }

  // ---------- the goods ----------
  {
    const t=await open({setup:db=>db.add({id:X,load_code:'60'})}), {p,db,goods}=t, posts=db.posts, state=p.locator('h1 .pill').first();
    await openLoad(p,X);
    assert.equal(await state.innerText(),'تۆمارکردن ماوە');
    await p.locator('[data-er-goods-open]').click();
    await goods.waitFor();
    const gc=p.locator('#gcerGc'), who=goods.locator('[data-er-customer]'), type=p.locator('#gcerType'), boxes=p.locator('#gcerBoxes'), kg=p.locator('#gcerWeight'), rate=p.locator('#gcerRate');
    const sum=goods.locator('[data-er-sum]'), note=goods.locator('[data-er-note]'), bad=goods.locator('[data-er-note].bad'), last=goods.locator('[data-er-last] [data-er-line]'), rows=goods.locator('[data-er-line]');
    const progress=()=>plain(goods.locator('[data-er-progress]'));
    const submit=()=>goods.locator('[type=submit]').click();
    await focused(p,'#gcerGc');
    assert.match(await progress(),/^0 کڕیار · 0 \/ 40 کارتۆن · 0 \/ 1,250 kg$/);

    // Nothing is sent without a customer, a type and a count. The field that is missing gets the cursor.
    await submit();await bad.waitFor();await focused(p,'#gcerGc');
    await gc.fill('9999');
    await who.locator('.red').waitFor();
    await type.fill('shein');await boxes.fill('4');
    await submit();await bad.waitFor();await focused(p,'#gcerGc');
    await gc.fill('1005');
    await who.filter({hasText:'Shilan'}).waitFor();
    await type.fill('');
    await submit();await bad.waitFor();await focused(p,'#gcerType');
    await type.fill('shein');await boxes.fill('');
    await submit();await bad.waitFor();await focused(p,'#gcerBoxes');
    await boxes.fill('2.5');
    await submit();await bad.waitFor();await focused(p,'#gcerBoxes');
    assert.equal(posts.length,0);

    // The amount is shown before saving, from the list price. Enter walks to the weight and then saves.
    await boxes.fill('\u0664');
    await boxes.press('Enter');await focused(p,'#gcerWeight');
    await kg.fill('0');
    await submit();await bad.waitFor();await focused(p,'#gcerWeight');
    assert.equal(posts.length,0);
    // The bill is in whole cents and the dinars follow from it, so they do not change when it is saved.
    await kg.fill('62.51');
    assert.match(await plain(sum),/62\.51 kg × 1\.5\$ = 93\.77\$ · 157,534 IQD/);
    await kg.fill('14,2');
    assert.equal(await rate.getAttribute('placeholder'),'1.5');
    assert.match(await plain(sum),/14\.2 kg × 1\.5\$ = 21\.30\$ · 35,784 IQD/);
    const chip=d=>goods.locator('[data-er-pick="'+d+'"]');
    assert.equal(await goods.locator('[data-er-pick]').count(),3);
    await chip('2026-12-19').click();await chip('2026-12-17').click();
    await kg.press('Enter');
    await last.waitFor();
    const {request,...sent}=posts[0];
    assert.match(request,/^[0-9a-f-]{36}$/);
    assert.deepEqual(sent,{action:'erbil_register_line',load_id:X,gc_code:'GC-1005',item_type:'SHEIN',boxes:'4',weight_kg:'14.2',dates:'2026-12-17,2026-12-19',photos:0});
    const saved=await plain(last);
    assert.match(saved,/GC-1005/);assert.match(saved,/SHEIN/);assert.match(saved,/14\.2 kg/);assert.match(saved,/21\.30\$/);assert.match(saved,/کڕیار ئاگادار کرایەوە/);
    assert.match(await progress(),/^1 کڕیار · 4 \/ 40 کارتۆن · 14\.2 \/ 1,250 kg$/);
    // Ready for the next customer: the type and the days stay, the rest is empty.
    await focused(p,'#gcerGc');
    assert.deepEqual([await gc.inputValue(),await type.inputValue(),await boxes.inputValue(),await kg.inputValue(),await sum.innerText()],['','SHEIN','','','']);
    assert.equal(await chip('2026-12-17').getAttribute('aria-pressed'),'true');

    // The customer's own price wins over the list. 1420 kg in 2 cartons needs a second press.
    await gc.fill('GC-1012');
    await who.filter({hasText:'Rebin'}).waitFor();
    assert.equal(await rate.getAttribute('placeholder'),'1.25');
    await boxes.fill('2');await kg.fill('1420');
    await submit();await goods.locator('[data-er-note].warn').waitFor();
    await kg.fill('1421');
    assert.equal(await note.innerText(),'');
    await submit();await goods.locator('[data-er-note].warn').waitFor();
    assert.equal(posts.length,1);
    await kg.fill('14');
    await rate.fill('200');
    await submit();await goods.locator('[data-er-note].warn').waitFor();
    await rate.fill('');
    // A failed save keeps everything. The same goods sent again are the same request, changed ones are not.
    await kg.fill('13');
    db.failNext(503);
    await submit();await bad.waitFor();
    await kg.fill('14');
    db.failNext(503);
    await kg.press('Enter');await bad.waitFor();await focused(p,'#gcerWeight');
    assert.deepEqual([await gc.inputValue(),await kg.inputValue()],['GC-1012','14']);
    db.loseNext();
    await submit();
    await p.waitForFunction(()=>!document.querySelector('[data-er-goods] [type=submit]').disabled);
    await submit();
    await last.filter({hasText:'GC-1012'}).waitFor();
    const requests=posts.slice(1).map(x=>x.request);
    assert.deepEqual([requests.length,new Set(requests).size,new Set(requests.slice(1)).size],[4,2,1]);
    assert.match(await last.innerText(),/17\.50\$/);
    assert.equal(db.lines.length,2);
    assert.equal(await rows.count(),2);

    // The same customer and type again: staff see what is there and add to it on purpose.
    await gc.fill('1005');await boxes.fill('1');
    await submit();
    const twin=goods.locator('[data-er-twin]');
    await goods.locator('[data-er-note].warn').waitFor();   // the first goods are weighed: these need a weight too
    await focused(p,'#gcerWeight');
    assert.equal(posts.length,5);
    await kg.fill('4');
    await submit();
    await twin.locator('[data-er-add]').waitFor();
    assert.equal(posts.length,5);
    assert.match(await plain(twin),/4 کارتۆن · 14\.2 kg.*5 کارتۆن · 18\.2 kg/);
    await boxes.fill('2');
    assert.equal(await twin.innerText(),'');
    await submit();
    await twin.locator('[data-er-add]').click();
    await last.filter({hasText:'18.2 kg'}).waitFor();
    assert.deepEqual([posts.length,posts.at(-1).add_to,posts.at(-1).boxes],[6,db.lines[0].id,'2']);
    assert.equal(await rows.count(),2);
    assert.match(await progress(),/^2 کڕیار · 8 \/ 40 کارتۆن · 32\.2 \/ 1,250 kg$/);

    // Without a weight the goods wait to be weighed. More cartons join them, but no weight of a part.
    await gc.fill('1031');await type.fill('iherb');await boxes.fill('3');
    await submit();
    await last.filter({hasText:'GC-1031'}).waitFor();
    assert.equal(posts.at(-1).weight_kg,undefined);
    assert.match(await last.innerText(),/نەکێشراو/);
    assert.match(await last.innerText(),/ژمارەی مۆبایلی کڕیار تۆمار نەکراوە/);
    assert.equal(await last.locator('[data-er-wa]').count(),0);
    await gc.fill('1031');await boxes.fill('1');await kg.fill('5');
    await submit();
    await twin.locator('[data-er-add]').click();
    await last.filter({hasText:/(^|[^0-9])4 کارتۆن/}).waitFor();
    assert.deepEqual([posts.at(-1).boxes,posts.at(-1).weight_kg],['1',undefined]);

    // A company without a code, with photos. The photos go with the goods and then leave the form.
    await goods.locator('[data-er-nocode]').check();
    await focused(p,'#gcerName');
    assert.equal(await gc.isDisabled(),true);
    await submit();await bad.waitFor();await focused(p,'#gcerName');
    await p.locator('#gcerName').fill('HIPER CO');await type.fill('CAR PART');await p.locator('#gcerPieces').fill('7');await kg.fill('24.5');
    await p.locator('#gcerPhoto').setInputFiles([PNG,PNG]);
    await goods.locator('.gl-thumb').nth(1).waitFor();
    // No list price for it: the page says so and saves; a manager can type one now.
    await rate.fill('2');
    await submit();
    await last.filter({hasText:'HIPER CO'}).waitFor();
    const company=posts.at(-1);
    assert.deepEqual([company.gc_code,company.customer_label,company.pieces,company.boxes,company.photos,company.rate_usd_per_kg],[undefined,'HIPER CO','7',undefined,2,'2']);
    assert.match(await plain(last),/7 دانە/);
    assert.equal(await goods.locator('[data-er-form] .gl-thumb').count(),0);
    assert.deepEqual([await goods.locator('[data-er-nocode]').isChecked(),await gc.isEnabled()],[false,true]);

    // No account: the ready WhatsApp message. The name is text, never markup.
    await gc.fill('1044');
    await who.filter({hasText:'Aras <img src=x>'}).waitFor();
    await type.fill('shine');await boxes.fill('1');await kg.fill('2');
    await submit();
    await last.filter({hasText:'GC-1044'}).waitFor();
    assert.match(await plain(last),/SHEIN/);
    assert.equal(await type.inputValue(),'SHEIN');
    assert.equal(await goods.locator('img[src=x]').count(),0);
    await last.locator('[data-er-wa]').click();
    await p.waitForFunction(()=>window.opened.length===1);
    assert.match(await p.evaluate(()=>window.opened[0]),/^https:\/\/wa\.me\/9647511111111\?text=.*GC-1044/);
    // One sticker for each carton.
    await last.locator('[data-er-stickers-open]').click();
    await last.locator('[data-sticker-print]').waitFor();
    // It names the place and the hour of Erbil, where it was made.
    assert.match(await last.locator('.gcs-when').first().textContent(),/^2026-12-26 00:30 · Erbil$/);

    // A line registered by mistake is taken away, after a yes.
    p.once('dialog',d=>d.accept());
    await last.locator('[data-er-remove]').click();
    await p.waitForFunction(()=>![...document.querySelectorAll('[data-er-line]')].some(x=>x.textContent.includes('GC-1044')));
    assert.deepEqual(posts.at(-1),{action:'delete_item',id:posts.at(-1).id});
    assert.match(await progress(),/^4 کڕیار/);

    // Closing draws the load again, once.
    const before=db.reads();
    await p.locator('#glModal .modal-head [data-close]').click();
    await p.locator('[data-er-card]',{hasText:'56.7 / 1,250 kg'}).waitFor();
    assert.equal(db.reads(),before+1);
    // All that is entered has arrived, but cartons are still to be entered: the load is not complete.
    assert.equal(await state.innerText(),'تۆمارکردن ماوە');
    // Goods are missing and some wait to be weighed: still one main button. A load with goods is not deleted.
    assert.deepEqual([await p.locator('.actions .btn.primary').count(),await p.locator('[data-weigh-open]').count()],[1,1]);
    await p.locator('[data-er-edit]').click();
    await t.form.waitFor();
    assert.equal(await t.form.locator('[data-er-delete]').count(),0);
    await p.locator('#glModal .modal-head [data-close]').click();
    // Opened again, it shows what is there.
    await p.locator('[data-er-goods-open]').click();
    await goods.waitFor();
    assert.equal(await rows.count(),4);
    assert.equal(await goods.locator('[data-er-last] [data-er-line]').count(),0);
    // Closed without a change, nothing is read again.
    const quiet=db.reads();
    await p.locator('#glModal .modal-head [data-close]').click();
    await goods.waitFor({state:'detached'});
    await p.waitForTimeout(150);
    assert.equal(db.reads(),quiet);
    assert.deepEqual(t.errors,[]);
    await t.context.close();
  }
  // Goods that left cannot grow. The rest gets its own name, with the price of the first.
  {
    const t=await open({setup:db=>{
      db.add({id:X,load_code:'60',goods_dates:['2026-12-18'],declared_cartons:null,declared_weight_kg:null});
      db.line(X,'GC-1005','SHEIN',{weight_kg:10,erbil_arrived_at:'2026-12-25T09:00:00Z',rate_usd_per_kg:1.75,delivered_at:'2026-12-25T10:00:00Z',locked:'delivered'});
      db.line(X,'GC-1012','SHEIN',{weight_kg:10,erbil_arrived_at:'2026-12-25T09:00:00Z',locked:'out'});
      db.line(X,'GC-1031','IHERB');
    }}), {p,db,goods}=t;
    await openLoad(p,X);
    await p.locator('[data-er-goods-open]').click();
    await goods.waitFor();
    // Nothing was declared: only what is registered is counted. One goods day needs no choice.
    assert.match(await plain(goods.locator('[data-er-progress]')),/^3 کڕیار · 6 کارتۆن · 20 kg$/);
    assert.equal(await goods.locator('[data-er-pick]').count(),0);
    const type=p.locator('#gcerType');
    const fill=async(gc,n,kg,goodsType='SHEIN')=>{
      await p.locator('#gcerGc').fill(gc);await type.fill(goodsType);await p.locator('#gcerBoxes').fill(n);await p.locator('#gcerWeight').fill(kg);
      await goods.locator('[type=submit]').click();
    };
    await fill('1005','1','3');
    await goods.locator('[data-er-as]',{hasText:'SHEIN 2'}).click();
    await goods.locator('[data-er-last]',{hasText:'SHEIN 2'}).waitFor();
    assert.deepEqual([db.posts.length,db.posts[0].item_type,db.posts[0].rate_usd_per_kg,db.posts[0].dates],[1,'SHEIN 2','1.75','2026-12-18']);
    // The next customer has SHEIN again.
    assert.equal(await type.inputValue(),'SHEIN');
    // The page did not know that these are on the road: the server says so.
    await fill('1012','1','3');
    await goods.locator('[data-er-add]').click();
    await goods.locator('[data-er-as]',{hasText:'SHEIN 2'}).waitFor();
    assert.equal(await goods.locator('[data-er-add]').count(),0);
    await goods.locator('[type=submit]').click();
    await goods.locator('[data-er-as]',{hasText:'SHEIN 2'}).waitFor();
    assert.equal(db.posts.length,2);
    // Someone weighs the goods while cartons are being added: the page looks again and asks again.
    await fill('1031','1','4','IHERB');
    await goods.locator('[data-er-add]').waitFor();
    Object.assign(db.lines.find(l=>l.item_type==='IHERB'),{weight_kg:9,erbil_arrived_at:'2026-12-25T21:00:00Z'});
    await goods.locator('[data-er-add]').click();
    await goods.locator('[data-er-note].bad',{hasText:'کێشرا یان گۆڕا'}).waitFor();
    await goods.locator('[type=submit]').click();
    await goods.locator('[data-er-add]').waitFor();
    assert.match(await plain(goods.locator('[data-er-twin]')),/2 کارتۆن · 9 kg.*3 کارتۆن · 13 kg/);
    assert.equal(db.posts.length,3);
    assert.deepEqual(t.errors,[]);
    await t.context.close();
  }
  // Goods that the origin forgot, on a load it sent. Only what is entered now is listed; a line of the origin is never deleted from here.
  {
    const t=await open({role:'admin'}), {p,db,goods}=t;
    await openLoad(p,L53);
    await p.locator('[data-er-goods-open]').click();
    await goods.waitFor();
    assert.equal(await goods.locator('[data-er-progress]').count(),0);
    assert.equal(await goods.locator('[data-er-line]').count(),0);
    await p.locator('#gcerGc').fill('1044');await p.locator('#gcerType').fill('SHEIN');await p.locator('#gcerBoxes').fill('1');await p.locator('#gcerWeight').fill('2');
    await goods.locator('[type=submit]').click();
    await goods.locator('[data-er-line]').waitFor();
    assert.equal(await goods.locator('[data-er-line]').count(),1);
    assert.equal(db.posts[0].dates,undefined);
    db.lines[0].registered_in_erbil=false;
    await p.locator('#gcerGc').fill('1044');await p.locator('#gcerBoxes').fill('1');await p.locator('#gcerWeight').fill('2');
    await goods.locator('[type=submit]').click();
    await goods.locator('[data-er-add]').click();
    await goods.locator('[data-er-line]',{hasText:'4 kg'}).waitFor();
    assert.equal(await goods.locator('[data-er-remove]').count(),0);
    // Another person signs in on the same phone: the form closes and nothing is sent.
    await p.locator('#gcerGc').fill('1005');
    await p.evaluate(()=>{window.gcStaffIdentity={id:'other'};window.dispatchEvent(new Event('gc:staff-verified'))});
    await goods.waitFor({state:'detached'});
    assert.equal(db.posts.length,2);
    assert.deepEqual(t.errors,[]);
    await t.context.close();
  }
  // Sea goods are measured in CBM; the weight is extra.
  {
    const t=await open({setup:db=>db.add({id:X,load_code:'CN-SEA-9',origin:'china',mode:'sea',billing_unit:'cbm',goods_dates:[],declared_cartons:null,declared_weight_kg:null,declared_cbm:12})}), {p,db,goods}=t;
    await openLoad(p,X);
    assert.match(await plain(p.locator('[data-er-card]')),/0 \/ 12 CBM/);
    await p.locator('[data-er-goods-open]').click();
    await goods.waitFor();
    await p.locator('#gcerGc').fill('1005');await p.locator('#gcerType').fill('GENERAL');await p.locator('#gcerBoxes').fill('3');await p.locator('#gcerWeight').fill('300');
    await goods.locator('[type=submit]').click();
    await goods.locator('[data-er-note].bad').waitFor();   // a weight alone does not price sea goods
    assert.equal(db.posts.length,0);
    await p.locator('#gcerVolume').fill('1.25');
    assert.match(await plain(goods.locator('[data-er-sum]')),/1\.25 CBM × 180\$ = 225\.00\$/);
    await goods.locator('[type=submit]').click();
    await goods.locator('[data-er-line]',{hasText:'1.25 CBM'}).waitFor();
    assert.deepEqual([db.posts[0].cbm,db.posts[0].weight_kg],['1.25','300']);
    // Nobody said how many cartons there are, so what is entered is all of it.
    await p.locator('#glModal .modal-head [data-close]').click();
    await p.locator('h1 .pill',{hasText:'وەرگرتن تەواوە'}).waitFor();
    assert.deepEqual(t.errors,[]);
    await t.context.close();
  }
  // Nobody else is offered any of it.
  for(const role of ['warehouse_erbil','accountant']){
    const t=await open({role,setup:db=>db.add({id:X,load_code:'60'})}), {p}=t;
    assert.equal(await p.locator('[data-er-new]').count(),0);
    await openLoad(p,X);
    await p.locator('[data-er-card]').waitFor();
    assert.equal(await p.locator('[data-er-goods-open],[data-er-edit]').count(),0);
    await p.evaluate(()=>{void window.gcErbilRegister.load();void window.gcErbilRegister.goods({id:'x',load_code:'x'});});
    await p.waitForTimeout(150);
    assert.equal(await p.locator('[data-er-load],[data-er-form]').count(),0);
    assert.deepEqual(t.errors,[]);
    await t.context.close();
  }
  // Every language and both themes fit a small phone and a computer.
  {
    const t=await open({setup:db=>{db.add({id:X,load_code:'60'});db.line(X,'GC-1044','SHEIN',{weight_kg:8.4,amount_usd:12.6,erbil_arrived_at:'2026-12-25T09:00:00Z'});}}), {p,form,goods}=t;
    const shots=process.env.GC_REGISTER_SHOTS;
    async function check(name,area){
      for(const [lang,width,theme] of [['ckb',390,'light'],['ar',320,'dark'],['en',1280,'light'],['en',320,'dark']]){
        await setSiteLanguage(p,lang);
        await p.setViewportSize({width,height:844});
        await p.evaluate(x=>{localStorage.setItem('gc-staff-theme',x);document.documentElement.dataset.gcTheme=x},theme);
        await p.waitForTimeout(120);
        const text=await p.evaluate(css=>[...document.querySelectorAll(css)].map(root=>root.innerText+[...root.querySelectorAll('[placeholder],[aria-label],[title],option')]
          .map(e=>[e.getAttribute('placeholder'),e.getAttribute('aria-label'),e.getAttribute('title'),e.tagName==='OPTION'?e.textContent:''].join(' ')).join(' ')).join(' '),area);
        assert.ok(text.length>20,name);
        if(lang==='en')assert.doesNotMatch(text,/[\u0600-\u06ff]/,name);
        if(lang==='ar')assert.doesNotMatch(text,/[ڵڕێەکۆگ]/,name);
        assert.deepEqual(await p.evaluate(css=>[...document.querySelectorAll(css+','+css.split(',').map(c=>c+' *').join(','))].filter(x=>x.clientWidth&&!x.matches('.sr-only,input,select,.gcwg-photo')&&x.scrollWidth>x.clientWidth+2)
          .map(x=>[x.tagName,x.className,x.scrollWidth,x.clientWidth]).slice(0,4),area),[],name+' '+lang+width);
        if(shots)await p.screenshot({path:shots+'/'+name+'-'+lang+width+'.png'});
      }
      await setSiteLanguage(p,'ckb');
      await p.setViewportSize({width:390,height:844});
    }
    await p.locator('[data-eb=arrived]').click();
    await p.locator('.gl-receipt-short',{hasText:'لە هەولێر تۆمارکراوە'}).waitFor();
    await check('list','.section-head,.gl-receipt-short,.gl-table .pill');
    await p.locator('[data-er-new]').click();
    await form.locator('details summary').click();
    for(const d of ['17','18','19'])await form.locator('[data-er-day="2026-12-'+d+'"]').click();
    await p.locator('#gcerCode').fill('53');
    await form.locator('[type=submit]').click();
    await form.locator('[data-er-open]').waitFor();
    await check('load','#glModal .gl-modal');
    await p.locator('#glModal .modal-head [data-close]').click();
    await openLoad(p,X);
    await check('page','.section-head,[data-er-card]');
    await p.locator('[data-er-goods-open]').click();
    await goods.waitFor();
    for(const [gc,type,n,kg] of [['1005','SHEIN','6','24'],['1031','IHERB','2','']]){
      await p.locator('#gcerGc').fill(gc);await p.locator('#gcerType').fill(type);await p.locator('#gcerBoxes').fill(n);await p.locator('#gcerWeight').fill(kg);
      await goods.locator('[type=submit]').click();
      await goods.locator('[data-er-last]',{hasText:'GC-'+gc}).waitFor();
    }
    await p.locator('#gcerGc').fill('1005');await p.locator('#gcerType').fill('SHEIN');await p.locator('#gcerBoxes').fill('1');await p.locator('#gcerWeight').fill('4');
    await goods.locator('[type=submit]').click();
    await goods.locator('[data-er-add]').waitFor();
    await check('goods','#glModal .gl-modal');
    assert.deepEqual(t.errors,[]);
    await t.context.close();
  }
  console.log('Registering in Erbil passed: route and number, Erbil day, goods days over two months, totals, taken number, lost answer, correction, deletion, customer and price before saving, odd numbers, same request, additions, goods that left, photos, WhatsApp, stickers, sea loads, roles, staff change and three languages.');
}finally{await browser.close()}
