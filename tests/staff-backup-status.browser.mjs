// The shipped admin status dialog with isolated auth and backup metadata.
// Do not trigger a live workflow or contact GitHub in this test.
import assert from 'node:assert/strict';
import { launchStaffBrowser,staffPage } from './harness/staff-page.mjs';
import { staffProfile } from './harness/mock-supabase.mjs';

const failed = {kind:'backup_status',state:'failed',enabled:true,started_at:'2026-12-17T06:01:48Z',run_id:1234,
  backup:'failure',restore:'skipped',report:'success',setup_failed:true};
const good = {...failed, state:'verified',backup:'success',restore:'success',setup_failed:false};
const finance = {kind:'finance',summary:{},customers:[],transactions:[],company_costs:[],cash_entries:[],cash_balances:[]};
const langs = [
  ['en','ltr','Daily backup','Last run failed','Skipped','Backup and restore test passed','Schedule disabled'],
  ['ar','rtl','النسخ الاحتياطي اليومي','لم تنجح المحاولة الأخيرة','لم يُنفّذ','نجح النسخ واختبار الاستعادة','الجدول متوقف'],
  ['ckb','rtl','پاشەکەوتی ڕۆژانە','دوایین هەوڵ سەرکەوتوو نەبوو','جێبەجێ نەکرا','پاشەکەوت و گەڕاندنەوە سەرکەوتوو بوون','خشتەکە ناچالاکە'],
];
const browser = await launchStaffBrowser();
const requests = [];
let response = failed;
const overrides = (role='super_admin',locale='ckb') => ({
  'fn:staff-auth-verify': {authorized:true,staff:{...staffProfile(),role,settings:{locale}}},
  'fn:finance-control/': (url,request) => {
    if (!url.searchParams.has('backup_status')) return finance;
    requests.push(request.method()+' '+url.search);
    return response;
  },
});
async function fit(p) {
  const clipped = await p.locator('#financeTop,#financeTop .actions,#financeTop .btn,#gcModal .modal,#gcModal .gc-modal-body,#finBackupStatus,#finBackupStatus div,#finBackupStatus a,#gcModal .btn').evaluateAll(
    els=>els.filter(el=>el.clientWidth && el.scrollWidth > el.clientWidth+2).map(el=>[el.id || el.className,el.clientWidth,el.scrollWidth]));
  assert.deepEqual(clipped,[]);
}
try {
  const {page:p,context,errors} = await staffPage(browser,{tab:'finance',width:320,overrides:overrides(),timezoneId:'America/Los_Angeles'});
  p.setDefaultTimeout(8000);
  const body = p.locator('#finBackupStatus');
  const click = s => p.locator(s).first().click();
  const ready = async () => p.locator('#finBackupRefresh:enabled').waitFor();
  const refresh = async next => { response = next; await click('#finBackupRefresh'); await ready(); };
  await p.locator('#financeTop .ws-fold').click();
  await p.locator('#finBackupBtn').waitFor();
  assert.equal(requests.length,0);
  for (const [i,[lang,dir,title,problem,skip,ok,off]] of langs.entries()) {
    const width = [320,390,768][i];
    await p.setViewportSize({width,height:width===320?568:844});
    await p.locator('[data-site-lang]:visible').selectOption(lang);
    // A language may load its messages first (scripts/locale-split.mjs).
    await p.waitForFunction(value => window.GCLocale.lang === value, lang);
    assert.equal(await p.locator('#finBackupBtn').innerText(),title);
    response = failed;
    await click('#finBackupBtn');
    await ready();
    assert.equal(await p.locator('#gcModalTitle').innerText(),title);
    assert.equal(await p.locator('#gcModal').getAttribute('lang'),lang);
    assert.equal(await p.locator('#gcModal').getAttribute('dir'),dir);
    const text = await body.innerText();
    for (const phrase of [problem,skip,'03:23','09:01']) assert.ok(text.includes(phrase),text);
    assert.ok(!text.includes(ok));
    assert.equal(await body.locator('a').first().getAttribute('href'),'https://github.com/AliBlbas/Globall-Cloud/actions/runs/1234');
    for (const link of await body.locator('a').all()) {
      assert.equal(await link.getAttribute('rel'),'noopener noreferrer');
      assert.equal(await link.getAttribute('target'),'_blank');
    }
    assert.equal(await body.locator('input,textarea').count(),0);
    await fit(p);
    await refresh({...good,state:'running',restore:'running',report:'pending',stage:'restoreFiles'});
    assert.deepEqual((await body.locator('dd').allInnerTexts()).slice(2),[
      ['Succeeded','In progress','Awaiting result','File restore and verification'],
      ['نجح','جارٍ التنفيذ','بانتظار النتيجة','استعادة الملفات وفحصها'],
      ['سەرکەوتوو بوو','بەردەوامە','چاوەڕوانی ئەنجام','گەڕاندنەوە و پشکنینی فایلەکان']
    ][i]);
    assert.equal(await body.locator('[data-tone=wait]').count(),1);
    await fit(p);
    await refresh({...good,state:'failed',restore:'failure',stage:'restoreDb'});
    assert.equal(await body.locator('dd').last().innerText(),['Database restore','استعادة قاعدة البيانات','گەڕاندنەوەی داتابەیس'][i]);
    assert.ok((await body.innerText()).includes(['Backup saved. Restore test failed.','نجح النسخ الاحتياطي وفشل اختبار الاستعادة.','پاشەکەوت سەرکەوتوو بوو. تاقیکردنەوەی گەڕاندنەوە شکستی هێنا.'][i]));
    assert.equal(await body.locator('[data-tone=good]').count(),0);
    await fit(p);
    await refresh({...good,state:'failed',report:'failure'});
    assert.ok((await body.innerText()).includes(['Recording the result failed.','فشل تسجيل النتيجة.','تۆمارکردنی ئەنجام شکستی هێنا.'][i]));
    assert.equal(await body.locator('[data-tone=good]').count(),0);
    await fit(p);
    await refresh(good);
    assert.ok((await body.innerText()).includes(ok));
    assert.equal(await body.locator('[data-tone=good]').count(),1);
    await refresh({...good,restored_copy:{run_id:1234,backed_up_at:good.started_at,age_seconds:7380,restore_seconds:87}});
    assert.ok((await body.innerText()).includes(['1 min · 27 sec','1 دقيقة · 27 ثانية','1 خولەک · 27 چرکە'][['en','ar','ckb'].indexOf(lang)]));
    assert.ok((await body.innerText()).includes(['2 hr · 3 min','2 ساعة · 3 دقيقة','2 کاتژمێر · 3 خولەک'][['en','ar','ckb'].indexOf(lang)]));
    await fit(p);
    await refresh({...good,enabled:false});
    assert.ok((await body.innerText()).includes(off));
    assert.equal(await body.locator('[data-tone=good]').count(),0);
    await refresh({...good,restore:'skipped'});
    assert.ok(!(await body.innerText()).includes(ok));
    await p.keyboard.press('Escape');
    await p.locator('#gcModal').waitFor({state:'detached'});
    assert.equal(await p.evaluate(()=>document.activeElement.id),'finBackupBtn');
  }
  await p.setViewportSize({width:1440,height:900});
  await p.locator('[data-site-lang]:visible').selectOption('en');
  await p.waitForFunction(() => window.GCLocale.lang === 'en');
  response = {...good,state:'stale'};
  await click('#finBackupBtn');
  await ready();
  assert.match(await body.innerText(),/36 hours/);
  await fit(p);
  await refresh({...good,state:'running',backup:'unknown',restore:'unknown'});
  assert.match(await body.innerText(),/in progress/);
  assert.doesNotMatch(await body.innerText(),/Unknown/);
  for (const stage of ['__proto__','<img src=leak>','backupError','constructor']) {
    await refresh({...good,state:'running',backup:'running',restore:'pending',report:'pending',stage});
    assert.equal(await body.locator('dd').count(),5);
    assert.equal(await body.locator('img').count(),0);
  }
  await refresh({...good,state:'unverified',restore:'skipped'});
  assert.match(await body.innerText(),/unconfirmed/);
  await refresh({...failed,state:'never',started_at:null,run_id:null,setup_failed:false,backup:'unknown',restore:'unknown'});
  assert.match(await body.innerText(),/No recorded attempts/);
  assert.equal(await body.locator('a').first().getAttribute('href'),'https://github.com/AliBlbas/Globall-Cloud/actions/workflows/backup.yml');
  await refresh({...good,run_id:'../../leak',state:'<img src=x>'});
  assert.match(await body.innerText(),/unavailable/);
  assert.equal(await body.locator('img,a[href*="leak"]').count(),0);
  await refresh({kind:'finance',transactions:[{note:'private'}]});
  assert.doesNotMatch(await body.innerText(),/private/);
  assert.match(await body.innerText(),/unavailable/);
  assert.ok(requests.length>10 && requests.every(row=>row==='GET ?backup_status=1'));

  const url = '**/functions/v1/finance-control/?backup_status=1';
  const reply = (route,status,json) => route.fulfill({status,json,headers:{'access-control-allow-origin':'*'}});
  await p.route(url,route=>reply(route,503,{error:'DO_NOT_LEAK'}),{times:1});
  await refresh(good);
  assert.match(await body.innerText(),/unavailable/);
  assert.doesNotMatch(await body.innerText(),/DO_NOT_LEAK/);
  let release;
  const blocked = new Promise(resolve=>{release=resolve});
  let complete;
  const pending = new Promise(resolve=>{complete=resolve});
  await p.route(url,async route=>{
    await blocked;
    await reply(route,200,good);
    complete();
  },{times:1});
  await click('#finBackupRefresh');
  await p.locator('#finBackupRefresh:disabled').waitFor();
  await p.keyboard.press('Escape');
  response = failed;
  await click('#finBackupBtn');
  await ready();
  release();
  await pending;
  await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.match(await body.innerText(),/Last run failed/);
  assert.deepEqual(errors,[]);
  await context.close();
  const second = await staffPage(browser,{tab:'settings',overrides:overrides('super_admin','ar')});
  await second.page.locator('#gcBackupStatusBtn').click({timeout:8000});
  await second.page.locator('#finBackupRefresh:enabled').waitFor();
  assert.equal(await second.page.locator('#gcModal').getAttribute('lang'),'ar');
  await fit(second.page);
  assert.deepEqual(second.errors,[]);
  await second.context.close();
  const before = requests.length;
  for (const role of ['admin','finance','accountant']) {
    const {page,context,errors} = await staffPage(browser,{tab:'finance',overrides:overrides(role)});
    await page.locator('#financeTop .ws-fold').click();
    await page.locator('#monthlyReportBtn').waitFor({timeout:8000});
    assert.equal(await page.locator('#finBackupBtn,#gcBackupStatusBtn').count(),0);
    await page.locator('.nav-btn[data-tab="settings"]').first().evaluate(el=>el.click());
    await page.locator('#profileForm').waitFor({timeout:8000});
    assert.equal(await page.locator('#finBackupBtn,#gcBackupStatusBtn').count(),0);
    assert.deepEqual(errors,[]);
    await context.close();
  }
  assert.equal(requests.length,before);
  console.log('Backup UI passed across three languages, four widths, roles, settings, failures, skipped restores and stale responses.');
} finally {
  await browser.close();
}
