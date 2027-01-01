import assert from 'node:assert/strict';
import {load,item,id,photoReview} from './support/photo-review.mjs';
const {state,fixtures,call}=await photoReview(1000);
const board={mode:'list',load_id:null};
const page={mode:'page',load_id:load,item_id:item,group:'missing',skip:0};
for(const role of ['warehouse_erbil','warehouse_china','operations','accountant']){
  assert.equal((await call(board,role)).status,403);
}
assert.equal(fixtures.__rpc?.length||0,0);
const overview=(await call(board,'warehouse_uae')).body.review;
assert.equal(overview.missing,999);
assert.equal(overview.refs,1);
assert.equal(fixtures.__signed?.length||0,0);
assert.doesNotMatch(JSON.stringify(overview),/cargo\/|customer_id|entries|REF-0001/);
assert.equal((await call({...page,path:'override'})).status,400);
assert.equal((await call({...page,skip:11})).status,400);
const first=(await call(page)).body.review;
assert.equal(first.rows.length,12);
assert.equal(first.rows[0].index,1);
assert.equal(fixtures.__signed.length,12);
assert.equal((await call({...page,skip:996})).body.review.rows.length,3);
const ref=(await call({...page,group:'refs'})).body.review;
assert.equal(ref.rows.length,1);
assert.equal(ref.rows[0].tracking,'REF-0001');
const check={...page,mode:'preview',version:first.version,changes:[
  {index:1,tracking:state.carrier},{index:2,tracking:'old-٥٦٧٨'},{index:3,tracking:'OLD-5678'}]};
const preview=(await call(check)).body.review;
assert.equal(preview.preview[0].booked,true);
assert.equal(preview.preview[1].tracking,'OLD-5678');
assert.equal(preview.preview[1].booked,false);
assert.equal(preview.preview[2].repeated,true);
assert(!JSON.stringify(preview).includes(state.parcel));
assert.equal(state.writes,0);
for(const bad of [{path:'cargo',index:1},{index:1,tracking:null},{index:1,tracking:'GC-1234'},
  {tracking:'HELLO',index:1.2},{index:1,tracking:'GCBIN0001'}]){
  assert.equal((await call({...check,changes:[bad]})).status,400);
}
assert.equal((await call({...check,changes:[check.changes[0],check.changes[0]]})).status,400);
assert.equal((await call({...check,changes:[{index:1,tracking:state.conflict}]})).body.code,'photo_other');
assert.equal((await call({...check,changes:[{index:15,tracking:'IGNORE'}]})).status,409);
assert.equal((await call({...check,group:'refs'})).status,409);
assert.equal((await call(check,'admin')).status,409);
const confirm={...check,mode:'save',approval:preview.approval};
assert.equal((await call({...confirm,approval:undefined})).status,400);
assert.equal((await call({...confirm,changes:check.changes.slice(0,1)})).status,409);
state.branch='arrived';
assert.equal((await call(confirm)).status,409);
state.branch='shipped';state.customer_id=id(72);
assert.equal((await call(confirm)).status,409);
state.customer_id=id(71);state.parcel=id(202);
assert.equal((await call(confirm)).status,409);
state.parcel=id(159);
const path=state.entries[1].path;
state.entries[1].path='cargo/'+load+'/../bad.jpg';
assert.equal((await call(page)).status,409);
state.entries[1].path='cargo/'+load+'/dubai/replacement.jpg';
assert.equal((await call(confirm)).status,409);
state.entries[1].path=path;
assert.equal(state.writes,0);
assert.equal((await call(confirm)).body.review.saved,3);
assert.equal((await call(confirm)).status,409);
assert.equal(state.writes,1);
assert.equal(fixtures.__rpc.filter(v=>v.args.p_plan).length,1);
assert.equal(fixtures.__writes?.length||0,0);
assert.equal(fixtures.__uploads?.length||0,0);
assert.equal(fixtures.__removed?.length||0,0);
assert.equal((await call(board)).body.review.missing,996);
assert.equal((await call(board)).body.review.linked,1);
console.log('Dubai photo review passed. Permissions, 1,000 labels, 12 signatures, normalized digits, no booking, stale review and lost-response safety.');
