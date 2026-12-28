// Isolated review fixture. Every server response here is synthetic.
import assert from 'node:assert/strict';
import { launchStaffBrowser, staffPage, setSiteLanguage } from './harness/staff-page.mjs';
const browser=await launchStaffBrowser();
const rows=Array.from({length:101},(_,index)=>({
  id:index+1,source_sheet:'freight_entry',source_row:index+2,source_category:index?'shipment_intake':'unclassified',
  raw_values:['GC-340', '12.00', 'A'.repeat(80)],normalized_candidates:{gc_codes:['GC-340']},warnings:[],
  review_status:index?'unreviewed':'accepted'
}));
const sample={id:'local',source_filename:'Local-'+('M'.repeat(65))+'.xlsx',source_sha256:'a'.repeat(64),
 import_status:'reviewing',source_row_count:101,created_at:'2026-12-28T10:00:00Z',duplicate_active:true,
 notes:JSON.stringify({workbook_profile:{sheets:[{name:'freight_entry',rows:101,category:'shipment_intake'}]}})};
const posts=[],alerts=[];
const status=()=>Object.fromEntries(['accepted','rejected','unreviewed','needs_mapping'].map(kind=>[kind,rows.filter(r=>r.review_status===kind).length]));
const review=()=>({rows:rows.length,blocked:rows.filter(r=>r.review_status==='accepted'&&r.source_category==='unclassified').length,...status()});
const overrides={'fn:excel-import-control':(url,request)=>{
  if (request.method()==='GET') {
    const offset=Number(url.searchParams.get('offset'));
    return url.searchParams.get('kind')==='rows'
      ? {rows:rows.slice(offset,offset+100),total_count:rows.length,summary:status()}
      : {batches:[{...sample,review:review()},{...sample,id:'past',source_filename:'rejected.xlsx',duplicate_active:false,import_status:'rejected',review:review()}]};
  }
  const {action,data}=request.postDataJSON();posts.push({action,data});
  if (action==='review_row') {
    const row=rows.find(r=>String(r.id)===data.id); assert.equal(row.review_status,data.expected_status);
    row.review_status=data.review_status;return {row};
  }
  if (action==='upload_batch') return {batch:{id:sample.id},duplicate:true};
  throw Error(action);
}};
try {
 const {page:p,context,errors}=await staffPage(browser,{tab:'excel-review',overrides,width:390});
 p.setDefaultTimeout(25000);
 p.on('dialog',async d=>{alerts.push(d.message());await d.accept();});
 const q=s=>p.locator(s);
 const decision=(row,status)=>q('[data-row-id="'+row+'"][data-row-status="'+status+'"]');
 await q('#gcExcelApprove').waitFor();
 assert.ok(await q('#gcExcelApprove').isDisabled());
 assert.ok(await decision(1,'accepted').isDisabled());
 assert.ok(await decision(2,'accepted').isEnabled());
 assert.equal(await q('.gc-file-row').count(),100);
 for(const [lang,width] of [['ckb',390],['ar',320],['en',320],['en',1280]]){
  await p.setViewportSize({width,height:844});
  await setSiteLanguage(p,lang);
  await q('#gcExcelApprove').waitFor();
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),lang+' '+width);
  assert.ok(await decision(2,'accepted').evaluate(e=>e.getBoundingClientRect().height>=43));
  if (lang==='en') assert.match(await q('#gcExcelApprove').innerText(),/approval/i);
  const reviewId=width===390 ? 1 : lang==='ar' ? 2 : width===320 ? 3 : 4;
  await decision(reviewId,'rejected').click();
  await p.waitForFunction(id=> document.querySelector('[data-row-id="'+id+'"][data-row-status="rejected"]')?.dataset.before==='rejected',reviewId);
  assert.equal(rows[reviewId-1].review_status,'rejected');
  if (process.env.GC_TEST_EXCEL_DIR) await p.screenshot({path:process.env.GC_TEST_EXCEL_DIR+'/'+lang+width+'.png'});
 }
 await q('#gcExcelNext').click();
 await decision(101,'accepted').waitFor();
 await decision(101,'accepted').click();
 await p.waitForFunction(()=>document.querySelector('[data-row-id="101"][data-row-status="accepted"]')?.dataset.before==='accepted');
 assert.equal(posts.length,5);
 await q('[data-excel-batch="past"]').click();
 await p.waitForFunction(()=>document.querySelector('[data-excel-batch="past"]')?.getAttribute('aria-pressed')==='true'&&document.querySelector('.gc-file-row'));
 assert.equal(await q('[data-row-status]').count(),0);
 assert.equal(await q('#gcExcelApprove').count(),0);
 await q('#gcExcelFile').setInputFiles({name:'inbound.csv',mimeType:'text/csv',buffer:Buffer.from('GC-340,1\nGC-341,2')});
 await p.waitForFunction(()=>document.querySelector('[data-excel-batch="local"]')?.getAttribute('aria-pressed')==='true');
 assert.equal(posts.length,6);
 assert.equal(posts[5].action,'upload_batch');
 assert.equal(posts[5].data.rows.length,2);
 assert.equal(posts[5].data.source_sha256.length,64);
 assert.equal(alerts.length,1);
 assert.deepEqual(errors,[]);
 await context.close();
 console.log('✓ Excel review: 101 rows, legacy warnings, duplicates, three languages, closed file and CSV preview.');
}finally{await browser.close()}
