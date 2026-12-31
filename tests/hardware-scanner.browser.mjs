// Simulate a keyboard wedge on an Arabic layout and a hardware scanner
// inserting an entire sticker. All cargo requests are short-circuited.
// With Playwright installed, run npm run build and start the local preview
// with node tests/harness/dev-server.mjs 8788. In another terminal run
// node tests/hardware-scanner.browser.mjs (or set GC_BROWSER_ENGINE=webkit).
import assert from 'node:assert/strict';
import { launchStaffBrowser, setSiteLanguage, staffPage } from './harness/staff-page.mjs';
import { cargoLoadsMock } from './harness/mock-supabase.mjs';

const browser = await launchStaffBrowser();
const requests = [];
const overrides = {
  'fn:cargo-loads': (url,req) => {
    if (req.method() !== 'POST' || !req.headers()['content-type']?.includes('application/json')) return cargoLoadsMock(url,req);
    const {action,data} = req.postDataJSON();
    if (action !== 'erbil_scan') return cargoLoadsMock(url,req);
    requests.push(data.tracking);
    return {
      ok:true, load:{id:'held-load',load_code:'TEST'},
      item:{id:'fixture-item',gc_code:'GC-340',item_type:'sample'},
      scan:{first_scan:true,kind:'sticker',tracking_number:data.tracking,carton_no:requests.length,carton_total:30},
      cartons:{expected:30,in_erbil:requests.length,missing:30-requests.length},
      load_cartons:{expected:30,in_erbil:requests.length,lines:1,lines_complete:0},
    };
  },
};

try {
  const {page, errors} = await staffPage(browser,{tab:'loads',overrides,width:390});
  await page.locator('[data-receive]').first().waitFor();
  // An unfinished customer prefix must stay local, including a scanner's
  // trailing Return. Only a real code can start an ownership check.
  const codes = [], writes = [], parcelChecks = [];
  const lookup = async route => {
    const req = route.request(), u = new URL(req.url());
    if (req.method()==='POST') writes.push(u.pathname);
    if (u.searchParams.get('view')==='parcel') parcelChecks.push(u.searchParams.get('tracking'));
    if (req.method()!=='GET' || u.searchParams.get('view')!=='customer') return route.fallback();
    const code = u.searchParams.get('code');
    codes.push(code);
    await route.fulfill({json:{ok:true,customer:{id:'test',name:'Sample',gc_code:code,is_active:true}}});
  };
  await page.route('**/functions/v1/cargo-loads**',lookup);
  await page.locator('[data-receive]').first().click();
  const joinedLabels = 'JTE300590000101JTE300590000102';
  for (const wrong of [joinedLabels,'GC340','GC_340','GC-340-CC03AB12-C017','GCN-7F3A09C2-C012']) {
    await page.locator('#glTrack').fill(wrong);
    await page.locator('#glTrack').press('Enter');
    await page.locator('#glTrack.gl-bad').waitFor({timeout:4000});
    await page.locator('[data-track-note] .red').waitFor({timeout:4000});
    await page.locator('#glTrack').fill('');
  }
  assert.deepEqual(parcelChecks,[],'no combined, internal or customer codes are treated as waybills');
  for (const selector of ['#glGc','#gcbGc']) {
    if (selector==='#gcbGc') await page.locator('#glModal [data-bulk-scan]').click();
    const input=page.locator(selector);
    const who=page.locator('#glModal [data-customer]');
    const before=codes.length;
    await input.fill('GC-');
    await page.waitForTimeout(560);
    await input.press('Enter');
    await input.fill('G.C–');
    await page.waitForTimeout(540);
    assert.equal(codes.length,before);
    assert.equal(await who.locator('.red').count(),0);
    for (const [typed,exact] of [['٣','GC-3'],['gc‑۳۴۰','GC-340'],['GC-0044','GC-44']]) {
      await input.fill(typed);
      await page.waitForFunction(code=>document.querySelector('#glModal [data-customer]')?.textContent.includes(code),exact,{timeout:3800});
      assert.equal(codes.at(-1),exact);
    }
    if (selector==='#gcbGc') {
      const scan = page.locator('#gcbCode');
      await page.locator('#gcbType').fill('SHEIN');
      await page.waitForFunction(()=>!document.querySelector('#gcbCode').disabled);
      await scan.focus();
      await page.keyboard.type(joinedLabels);
      await scan.press('Enter');
      await page.locator('#glModal [data-result] .warn').waitFor({timeout:4000});
      assert.equal(await scan.inputValue(),'');
      assert.equal(await page.locator('#glModal [data-count]').textContent(),'0');
    }
    await input.fill('GC-');
    assert.doesNotMatch(await who.innerText(),/Sample/);
    await input.fill('');
  }
  assert.deepEqual(writes,[]);
  await page.locator('#glModal [data-close]').first().click();
  await page.unroute('**/functions/v1/cargo-loads**',lookup);
  console.log('✓ Single and continuous intake: incomplete GC never goes online, short and local digits resolve without a receipt');
  // The scanner's terminator must not finish intake while some labels still
  // need a decision. This is a local dialog with no saved customer data.
  for (const [lang, title] of [['en', 'Some parcels'], ['ar', 'بعض الطرود'], ['ckb', 'هەندێک پارسێل']]) {
    await setSiteLanguage(page, lang);
    await page.evaluate(() => {
      window.finishResult = null;
      void window.gcLabelReader.confirmFinish({held: 2, photos: 3, anchor: document.body})
        .then(answer => { window.finishResult = answer; });
    });
    const dialog = page.locator('dialog[data-reason="finish"]');
    await dialog.waitFor();
    await page.waitForFunction(title => document.querySelector('#gcLrWarning')?.textContent.includes(title), title);
    assert.deepEqual(await dialog.locator('bdi').allTextContents(), ['2', '3']);
    const text = await dialog.innerText();
    if (lang !== 'ckb') assert.doesNotMatch(text, /[ەێۆڕڵ]/);
    if (lang === 'en') assert.doesNotMatch(text, /[ء-ۓ]/);
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.clientWidth <= innerWidth));
    await dialog.locator('[data-decision=accept]').focus();
    await page.keyboard.press('1');
    await page.keyboard.press('Enter');
    assert.ok(await dialog.isVisible());
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.finishResult === 'skip');
    assert.equal(requests.length, 0);
  }
  console.log('Finish review returns to scanning on Escape and ignores the scanner suffix in all three languages.');
  await page.evaluate(() => window.gcCargoOps.erbilScan());
  const input = page.locator('#gcoScanCode');
  await input.waitFor();
  const ids = Array.from({length:18}, (_,i) => 'GC-340-1234ABCD8910-C'+String(i+1).padStart(3,'0'));
  const run = async (list,gap) => page.evaluate(async ({list,gap}) => {
    const field = document.querySelector('#gcoScanCode');
    const sleep = ms => new Promise(resolve => setTimeout(resolve,ms));
    const key = (code,key) => field.dispatchEvent(new KeyboardEvent('keydown',{code,key,cancelable:true,bubbles:true}));
    const type = text => {
      for (const c of text) {
        if (c === '-') key('Minus',c);
        else if (/\d/.test(c)) key((Number(c)%2 ? 'Numpad' : 'Digit')+c,'٠١٢٣٤٥٦٧٨٩'[c]);
        else key('Key'+c,'ک');
      }
    };
    window.emulateWedge = type;
    const times = [];
    for (const text of list) {
      type(text);
      const start = performance.now();
      if (gap) await sleep(gap);
      else {
        while (field.value && performance.now()-start<1100) await sleep(4);
        if (field.value) throw new Error('No automatic input boundary');
      }
      times.push(Math.round(performance.now()-start));
    }
    return times;
  },{list,gap});
  const settle = async count => page.waitForFunction(count =>
    document.querySelectorAll('#glModal [data-log] li').length === count ||
    (document.querySelector('#glModal [data-log-count]')?.textContent==='('+count+')' &&
      document.querySelector('#glModal [data-queue]')?.hidden),count,{timeout:6000});
  const elapsed = await run(ids.slice(0,5),0);
  await settle(5);
  assert.deepEqual(requests,ids.slice(0,5));
  console.log('✓ Physical keys, including Arabic layout and keypad digits. Median ms to clear without Enter',elapsed.sort((a,b)=>a-b)[2]);
  await run(ids.slice(5,13),120);
  await settle(13);
  assert.deepEqual(requests,ids.slice(0,13));
  console.log('✓ Eight consecutive stickers without Enter stay separate and ordered');
  await page.keyboard.insertText(ids[13]);
  await settle(14);
  assert.deepEqual(requests,ids.slice(0,14));
  await page.evaluate(code => window.emulateWedge(code),ids[14]);
  await page.keyboard.press('Enter');
  await page.evaluate(code => window.emulateWedge(code),ids[15]);
  await page.keyboard.press('Tab');
  await settle(16);
  await page.waitForTimeout(380);
  assert.deepEqual(requests,ids.slice(0,16));
  console.log('✓ Full scanner insertion, Enter and Tab each submit once');

  // A wedge can deliver several complete internal stickers in one
  // keyboard burst, before the browser gets a chance to run an idle timer.
  const joined = ['GC-340-CC03AB12-C017','GCN-FED00121-C018','GC-244-000AF13B-C019',
    'GC-244-000AF13B-C020','GC-244-000AF13B-C021','GC-244-000AF13B-C022',
    'GC-244-000AF13B-C023','GC-244-000AF13B-C024'];
  const expected = ids.slice(0,16);
  await page.evaluate(codes=>codes.forEach(code=>window.emulateWedge(code)),
    [...joined.slice(0,3),joined[0],...joined.slice(3,6)]);
  expected.push(...joined.slice(0,6));
  await settle(expected.length);
  assert.deepEqual(requests,expected);
  assert.equal(await input.inputValue(),'');
  await page.evaluate(codes=>{
    const field=document.getElementById('gcoScanCode');
    for(const code of codes) {
      field.value += code;
      field.dispatchEvent(new InputEvent('input',{data:code,inputType:'insertText',bubbles:true}));
    }
  }, joined.slice(6));
  expected.push(...joined.slice(6));
  await settle(expected.length);
  assert.deepEqual(requests,expected);
  assert.equal(await input.inputValue(),'');
  console.log('✓ Back-to-back physical scans and separate device insertions survive a zero gap in order, with a repeat ignored');

  // A damaged, edited, pasted, or mixed string is never split into receipts.
  for (const [mode,value] of [
    ['physical',ids[16]+ids[17].slice(0,-1)],
    ['physical',ids[16]+ids[17].replace('C018','C000')],
    ['physical',ids[16]+'JTE300000000111'],
    ['insertFromPaste',ids[16]+ids[17]],
    ['insertText',ids[16]+ids[17]],
    ['edit',ids[16]+ids[17]],
  ]) {
    await page.evaluate(([mode,value])=>{
      const field=document.getElementById('gcoScanCode');
      if(mode==='physical') return window.emulateWedge(value);
      if(mode==='edit'){
        window.emulateWedge(value);
        field.dispatchEvent(new InputEvent('input',{data:'',inputType:'deleteContentForward',bubbles:true}));
        return;
      }
      field.value=value;
      field.dispatchEvent(new InputEvent('input',{data:value,inputType:mode,bubbles:true}));
    },[mode,value]);
    await page.waitForTimeout(360);
    assert.equal(await input.inputValue(),value);
    await input.fill('');
    assert.deepEqual(requests,expected);
  }
  console.log('✓ No automatic splitting of malformed, pasted, edited, or mixed strings');

  // Backspace, composition, and pasting are not the end of a scanner burst.
  await page.evaluate(code => {
    const el = document.querySelector('#gcoScanCode');
    window.emulateWedge(code);
    el.value = el.value.slice(0,-1);
    el.dispatchEvent(new InputEvent('input',{inputType:'deleteContentBackward',bubbles:true}));
  },ids[16]);
  await page.waitForTimeout(380);
  assert.equal(await input.inputValue(),ids[16].slice(0,-1));
  await input.fill('');
  await page.evaluate(code => {
    const el = document.querySelector('#gcoScanCode');
    el.value = code;
    el.dispatchEvent(new InputEvent('input',{inputType:'insertFromPaste',data:code,bubbles:true}));
  },ids[16]);
  await page.waitForTimeout(380);
  assert.equal(await input.inputValue(),ids[16]);
  await input.fill('');
  await page.evaluate(code => {
    const el = document.querySelector('#gcoScanCode');
    el.value = code;
    el.dispatchEvent(new InputEvent('input',{inputType:'insertText',data:code,isComposing:true,bubbles:true}));
  },ids[16]);
  await page.waitForTimeout(380);
  assert.equal(await input.inputValue(),ids[16]);
  await input.fill('');
  await page.evaluate(code => window.emulateWedge(code.slice(0,-1)),ids[16]);
  await page.waitForTimeout(380);
  assert.equal(await input.inputValue(),ids[16].slice(0,-1));
  await input.fill('');
  await page.keyboard.insertText('JTE300000000123');
  await page.waitForTimeout(390);
  assert.equal(await input.inputValue(),'JTE300000000123');
  await input.fill('');
  await page.evaluate(code => {
    window.emulateWedge(code);
    window.gcCargoKit.closeModal();
  },ids[17]);
  await page.waitForTimeout(420);
  assert.deepEqual(requests,expected,'an edit or closed dialog cannot submit an abandoned sticker');
  assert.deepEqual(errors,[]);
  console.log('✓ Editing, clipboard input, unframed text and closing the dialog never fire an old timer');

  // The single-parcel screen uses a separate text field and GET for
  // duplicate/pre-alert checks. Delay it past the scanner's Enter.
  const queries = [];
  let release;
  const held = new Promise(resolve => { release = resolve; });
  const endpoint = '**/functions/v1/cargo-loads**';
  const delayLookup = async route => {
    const req = route.request(), url = new URL(req.url());
    if (req.method() === 'GET' && url.searchParams.get('view') === 'parcel') {
      queries.push(url.searchParams.get('tracking'));
      if (queries.length === 1) await held;
    }
    return route.fallback();
  };
  await page.route(endpoint, delayLookup);
  try {
    await page.locator('[data-receive]').first().click();
    const tracking = page.locator('#glTrack'), code = 'JTE300000000888';
    await tracking.focus();
    const entered = tracking.evaluate((input, code) => {
      for (const c of code) {
        input.dispatchEvent(new KeyboardEvent('keydown',{
          code: /\d/.test(c) ? 'Digit'+c : 'Key'+c, key: /\d/.test(c) ? '٠١٢٣٤٥٦٧٨٩'[c] : 'ک',
          cancelable:true,bubbles:true,
        }));
      }
      return input.value;
    },code);
    assert.equal(await entered,code);
    for(let i=0; i<60 && !queries.length; i++) await page.waitForTimeout(50);
    assert.deepEqual(queries,[code]);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    assert.deepEqual(queries,[code],'a late terminator must not start a second check');
    release();
    await page.waitForFunction(() => document.activeElement?.id === 'glGc');
    await tracking.focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.activeElement?.id === 'glGc');
    assert.deepEqual(queries,[code,code],'a later scan still receives a fresh response');
    await tracking.fill('JTE111222333');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#glTrack.gl-bad');
    assert.deepEqual(queries,[code,code,'JTE111222333']);
    assert.deepEqual(requests,expected,'a lookup never sends a receipt');
    assert.deepEqual(errors,[]);
    console.log('✓ Arabic-layout J&T input is intact. A late Enter joins the pending check and a later duplicate is blocked');
  } finally {
    release();
    await page.unroute(endpoint,delayLookup);
  }
} finally { await browser.close(); }
