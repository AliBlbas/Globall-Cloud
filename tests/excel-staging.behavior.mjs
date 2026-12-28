// Browser and service classification must agree before review. No network calls.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const read = name => readFileSync(new URL('../'+name,import.meta.url),'utf8');
const browser = read('gc-staff-excel-review.js');
const edge = read('supabase/functions/excel-import-control/index.ts');
const preview = vm.runInNewContext(browser.slice(browser.indexOf('  const category ='),browser.indexOf('  const api ='))+';({category,customerCandidate})');
const service = vm.runInNewContext(ts.transpileModule(
  edge.slice(edge.indexOf('const text ='),edge.indexOf('async function actor'))+
  edge.slice(edge.indexOf('const category ='),edge.indexOf('Deno.serve'))+
  ';({category,customerCandidate,stagingRow,decide})',
  {compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText);
const cases = {
  baraurd:'reporting','freight_entry summary':'reporting','7iSab Dargul':'expenses','7ISAB_DARGUL':'expenses',
  '7ISAB-dargul':'expenses','7isab':'mixed_finance','start here':'reporting','monthly':'reporting',qard:'receivables',
  'shipping cost':'expenses','shipping-cost':'expenses','te chwy bar':'unclassified', 'expense_entry':'expenses',
  'freight_entry':'shipment_intake','freight entry':'shipment_intake','shipment intake':'shipment_intake',
  qasa:'cash_ledger',unknown:'unclassified', '---':'reporting'
};
for (const source of [preview,service]) {
  for (const [name,kind] of Object.entries(cases)) assert.equal(source.category(name),kind,name);
  for (const code of ['GC-340','Gc ٣٤٠','GC-۳۴۰','GC–٣۴0','ＧＣ－３４０','GC-\u200f۳۴۰'])
    assert.equal(source.customerCandidate(code),'GC-340',code);
  for (const code of ['GCX','GC-340-A','not GC-340','GC-1 2','12345','GC-']) assert.equal(source.customerCandidate(code),'');
}
const row = {source_sheet:'freight_entry',source_row:8,category:'expenses',raw_values:['GC-۳۴۰',52],normalized_candidates:{gc_codes:['GC-999']}};
const classified=service.stagingRow(row);
assert.equal(classified.source_category,'shipment_intake');
assert.equal(classified.normalized_candidates.gc_codes.join(','),'GC-340');
assert.equal(classified.warnings.length,0);
for (const [patch,reason] of [
  [{source_sheet:'baraurd'},'derived_report_do_not_import'], [{raw_values:['GC-1','GC-2']},'multiple_gc_candidates'],
  [{source_sheet:'qasa',raw_values:['Total',78]},'derived_report_do_not_import'], [{source_sheet:'unknown'},'sheet_requires_manual_mapping'],
  [{source_sheet:'7isab'},'mixed_finance_requires_manual_mapping'],[{raw_values:['Header',33]},'no_gc_code_candidate'],
  [{warnings:['formula_error:A2']},'formula_error:A2'],[{raw_values:{_format:'sparse-cells-v1',cells:[{column:'AX',value:7}]}},'wide_legacy_matrix_requires_manual_mapping']
]) assert.ok(service.stagingRow({...row,...patch}).warnings.includes(reason));
const captured=[];
const a={staff:{id:'staff'},admin:{rpc:(name,args)=>{captured.push({name,args}); return {data:{batch:{id:'local'}}};}}};
const body={source_filename:'demo.xlsx',source_sha256:'a'.repeat(64),source_size_bytes:5000,rows:Array(2281).fill(row).map((r,i)=>({...r,source_row:i+1}))};
await service.decide(a,'upload_batch',body);
assert.equal(captured.length,1);
assert.equal(captured[0].name,'gc_excel_stage_v1');
assert.equal(captured[0].args.p_payload.rows.length,2281);
assert.equal(captured[0].args.p_payload.rows[2280].source_category,'shipment_intake');
await assert.rejects(service.decide(a,'upload_batch',{...body,source_sha256:'wrong'}),/Invalid/);
await assert.rejects(service.decide(a,'upload_batch',{...body,rows:[{...row,source_row:0}]}),/Invalid/);
await assert.rejects(service.decide(a,'review_row',{id:'1',review_status:'committed'}),/Invalid/);
assert.equal(captured.length,1);
console.log('✓ Excel classifications, Eastern digits, unknowns, duplicated customer codes and one atomic service call for 2,281 rows');
