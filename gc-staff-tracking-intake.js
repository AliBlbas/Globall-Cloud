(() => {
'use strict';
const SUPABASE_URL='https://ahslifnthiwfkmaswjno.supabase.co';
const KEY='sb_publishable_M4UtzEbCLwMCd9LanFWw5g_5b7-fWda';
const API=SUPABASE_URL+'/functions/v1/warehouse-receiving';
const ACCOUNT=SUPABASE_URL+'/functions/v1/account-admin';
const ROLES=['admin','super_admin','warehouse','warehouse_china','warehouse_uae','warehouse_erbil','operations','delivery'];
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm=v=>String(v??'').normalize('NFKC').toUpperCase().replace(/\s+/g,'').trim();
const state = {
 db:null, session:null, staff:null, subscription:null, opening:0, controls:null, reviewAnchor:null, reading:0, busy:false,
 photo:null, photoCode:'', captureMethod:'manual', selected:null, shipment:null, shipmentMismatch:false, customerShipments:[],
 lookup:null, checking:null, checked:'', received:false, saving:null, retryKey:null,
};

function message(id,text,type=''){const n=$('#'+id);if(!n)return;n.textContent=text;n.classList.toggle('bad',type==='bad');n.classList.toggle('good',type==='good');}
function addStyle(){
 if($('#gcScanStyle'))return;
 const s=document.createElement('style');s.id='gcScanStyle';
 s.textContent=[
 '#gcScanOpen{border:1px solid rgba(22,199,229,.42);background:rgba(22,199,229,.14);color:#d9fbff;font-weight:900}',
 '#gcScanModal{position:fixed;inset:0;z-index:12000;display:none;place-items:center;padding:10px;background:rgba(0,5,13,.84);backdrop-filter:blur(10px)}',
 '#gcScanModal.open{display:grid}#gcScanModal *{box-sizing:border-box}',
 '.gcs-panel{width:min(920px,100%);max-height:95dvh;overflow:auto;background:#061729;color:#f3f9ff;border:1px solid #285071;border-radius:22px;padding:15px;font-family:inherit;box-shadow:0 28px 90px #0009}',
 '.gcs-head{display:flex;justify-content:space-between;gap:10px;align-items:flex-start;border-bottom:1px solid #29445d;padding-bottom:12px;margin-bottom:12px}',
 '.gcs-head h2{margin:4px 0;font-size:21px}.gcs-head p{margin:0;color:#9db6d3;font-size:12px;line-height:1.8}.gcs-kicker{font:800 10px monospace;letter-spacing:1.5px;color:#8beaf6}',
 '.gcs-close{width:40px;height:40px;border:1px solid #34536b;border-radius:12px;background:#0b2035;color:#fff;font-size:22px}',
 '.gcs-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}.gcs-card{padding:13px;border:1px solid #25445f;border-radius:16px;background:linear-gradient(145deg,#0d2d4b,#04111f)}',
 '.gcs-card h3{margin:0 0 9px;font-size:14px}',
 '.gcs-actions{display:flex;gap:7px;flex-wrap:wrap;margin-top:9px}.gcs-btn{border:1px solid #345b7a;border-radius:10px;background:#102a45;color:#fff;padding:10px 12px;min-height:40px;font-weight:800;cursor:pointer}.gcs-btn.primary{background:linear-gradient(135deg,#8beaf6,#16c7e5);border:0;color:#04151c}.gcs-btn:disabled{opacity:.45}',
 '.gcs-field{width:100%;min-height:42px;border:1px solid #34536b;border-radius:10px;background:#04111f;color:#fff;padding:9px 11px;font:inherit;font-size:14px;outline:none}.gcs-field:focus{border-color:#62deed;box-shadow:0 0 0 3px #16c7e522}',
 '.gcs-label{display:block;margin:9px 0 5px;color:#b5cce2;font-size:11px;font-weight:800}.gcs-note,.gcs-status{font-size:11px;line-height:1.8;color:#9db6d3}.gcs-status{padding:9px 10px;margin-top:8px;border:1px solid #294b67;border-radius:10px;background:#8beaf60c;color:#d8faff}.gcs-status.bad{border-color:#ff6b7a66;background:#ff6b7a12;color:#ffd3d8}.gcs-status.good{border-color:#58e6b066;background:#58e6b012;color:#b9f6df}',
 '.gcs-list{display:grid;gap:6px;max-height:210px;overflow:auto;margin-top:8px}.gcs-customer{width:100%;text-align:right;padding:10px;border:1px solid #294b67;border-radius:11px;background:#ffffff08;color:#fff}.gcs-customer strong,.gcs-customer span{display:block}.gcs-customer span{font-size:11px;color:#a9c1d9;margin-top:3px}.gcs-selected,.gcs-alert,.gcs-success{padding:11px;margin-top:9px;border-radius:11px;line-height:1.8;font-size:12px}.gcs-selected,.gcs-success{border:1px solid #58e6b055;background:#58e6b00d;color:#b9f6df}.gcs-alert{border:1px solid #ffb35a66;background:#ffb35a12;color:#ffe3b5}.gcs-fields{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.gcs-hidden{display:none!important}',
 '@media(max-width:740px){#gcScanModal{padding:5px;align-items:end}.gcs-panel{max-height:97dvh;padding:11px;border-radius:18px}.gcs-grid{grid-template-columns:1fr}.gcs-head h2{font-size:18px}.gcs-fields{grid-template-columns:1fr 1fr}}@media(max-width:380px){.gcs-fields{grid-template-columns:1fr}}'
 ].join('\n');
 document.head.appendChild(s);
}
function makeModal(){
 if($('#gcScanModal'))return;
 const m=document.createElement('div');m.id='gcScanModal';m.setAttribute('role','dialog');m.setAttribute('aria-modal','true');
 m.innerHTML=[
 '<div class="gcs-panel">',
 '<header class="gcs-head"><div><div class="gcs-kicker">Globall Cloud · تۆمارکردنی تراکینگ</div><h2>وەسڵی وەرگرتنی پاکەت بۆ کڕیار</h2><p>یەکەم کڕیاری هەبوو بە GC Code / ناو / مۆبایل بدۆزەرەوە؛ دوای پشتڕاستکردنەوە، بارکۆدی تراکینگ سکان بکە و وەسڵەکە بەو کڕیارەوە ببەستە.</p></div><button class="gcs-close" id="gcScanClose" type="button">×</button></header>',
 '<div class="gcs-grid">',
 '<section class="gcs-card"><h3>1. گەڕان بۆ کڕیاری هەبوو</h3><label class="gcs-label" for="gcScanQuery">GC Code / ناو / ژمارەی مۆبایل</label><input class="gcs-field" id="gcScanQuery" placeholder="GC-338 یان 0770... یان ناوی کڕیار" autocomplete="off">',
 '<div class="gcs-actions"><button class="gcs-btn primary" id="gcScanSearch" type="button">گەڕان لە کڕیارە هەبووەکان</button></div><div class="gcs-list" id="gcScanCustomers"></div><div class="gcs-status" id="gcScanCustomerStatus" role="status"></div><div class="gcs-selected gcs-hidden" id="gcScanSelected"></div><div class="gcs-alert gcs-hidden" id="gcScanShipment"></div></section>',
 '<section class="gcs-card"><h3>2. سکانکردنی تراکینگ</h3>',
 '<div class="gcs-actions"><button class="gcs-btn primary" id="gcScanStart" type="button" disabled>کامێرا بکەرەوە و سکان بکە</button></div>',
 '<div class="gcs-status" id="gcScanStatus" role="status" aria-live="polite">سەرەتا کڕیاری هەبوو هەڵبژێرە؛ پاشان کامێرا چالاک دەبێت.</div>',
 '<label class="gcs-label" for="gcScanTracking">Tracking Number</label><input class="gcs-field" id="gcScanTracking" dir="ltr" placeholder="JTE30053866832" autocomplete="off" disabled>',
 '<label class="gcs-label" for="gcScanPhoto">وێنەی پاکەت / لیبڵ (ئەگەر وێنەی کامێرا نەگیرا)</label><input class="gcs-field" id="gcScanPhoto" type="file" accept="image/*" capture="environment" disabled><div class="gcs-note" id="gcScanPhotoNote">وێنەی کامێرا دوای سکان وەک بەڵگە هەڵدەگیرێت.</div>',
 '<button type="button" class="gcs-btn gcs-hidden" id="gcScanRecheck">دووبارە ژمارەکە بپشکنەوە</button>',
 '<div id="gcScanDuplicate" class="gcs-alert gcs-hidden"></div></section>',
 '</div>',
 '<section class="gcs-card" style="margin-top:11px"><h3>3. دروستکردنی وەسڵی کۆگا</h3><div class="gcs-fields">',
 '<label><span class="gcs-label">شوێنی وەرگرتن</span><select class="gcs-field" id="gcScanLocation"><option value="Dubai">Dubai / UAE</option><option value="China">China</option><option value="Erbil">Erbil</option></select></label>',
 '<label><span class="gcs-label">کۆمپانیای گواستنەوە</span><input class="gcs-field" id="gcScanCarrier" value="TAG Express"></label>',
 '<label><span class="gcs-label">کێش (KG)</span><input class="gcs-field" id="gcScanWeight" type="number" min="0" step="0.001" placeholder="1.910"></label>',
 '<label><span class="gcs-label">ژمارەی پاکێج</span><input class="gcs-field" id="gcScanPackages" type="number" min="1" max="999" value="1"></label>',
 '<label><span class="gcs-label">Invoice No.</span><input class="gcs-field" id="gcScanInvoice" placeholder="ژمارەی فاتورە"></label>',
 '<label><span class="gcs-label">ناوی کاڵا</span><input class="gcs-field" id="gcScanItem" placeholder="Clothes / Accessories"></label></div>',
 '<div class="gcs-actions"><button class="gcs-btn primary" id="gcScanSave" type="button" disabled>دروستکردنی وەسڵ و بەستن بە کڕیار</button><button class="gcs-btn" id="gcScanReset" type="button">پاککردنەوە</button></div>',
 '<div class="gcs-status" id="gcScanSaveStatus" role="status" aria-live="polite">سەرەتا کڕیاری هەبوو بدۆزەوە و هەڵیبژێرە.</div><div class="gcs-success gcs-hidden" id="gcScanSuccess"></div></section>',
 '</div>'
 ].join('');
 document.body.appendChild(m);
}

async function getClient(){
 state.db=window.gcSupabase||window.sb||null;
 if(!state.db&&window.supabase?.createClient)state.db=window.supabase.createClient(SUPABASE_URL,KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
 if(!state.db?.auth)throw new Error('Supabase ئامادە نییە؛ دووبارە login بکە.');
 const s=await state.db.auth.getSession();if(s.error)throw s.error;const session=s.data?.session||null;
 if(!session?.access_token||!session.user?.id)throw new Error('Session ـی ستاف بەردەست نییە.');
 const r=await state.db.from('staff').select('id,full_name,role,branch,is_active').eq('id',session.user.id).maybeSingle();
 if(r.error)throw r.error;if(!r.data||r.data.is_active!==true||!ROLES.includes(String(r.data.role||'')))throw new Error('ئەم هەژمارە ڕێگەی سکانکردنی بارەکانی کۆگا نییە.');
 return { session, staff:r.data };
}
function stopCamera() {
 ++state.reading;
 state.controls?.stop();
 state.controls = null;
 state.busy = false;
 state.reviewAnchor?.remove();
 state.reviewAnchor = null;
 $('#gcScanModal').inert = false;
}
function scanningFor(customer, id) {
 return state.selected === customer && id === state.reading && $('#gcScanModal').classList.contains('open');
}
function scanError(e) {
 const text = e.message === 'label_multiple_parcels' ? 'زیاتر لە یەک ژمارەی گەیاندن هەیە. تەنها یەک پارسێل پیشان بدە.'
  : /^camera_/.test(e.message) ? 'کامێرا بەردەست نییە؛ لە Safari ڕێگەپێدانی کامێرا بدە.'
  : 'بارکۆد نەخوێندرایەوە؛ نزیکتر وێنە بگرە یان بە دەست بینووسە.';
 window.gcScanFeedback?.beep(false);
 message('gcScanStatus',text,'bad');
}
async function applyScan(customer, id, code, info, anchor, file) {
 const reader = window.gcLabelReader;
 if (!scanningFor(customer,id)) return false;
 const selected = norm(customer.gc_code || customer.code);
 const unknown = Boolean(code && (reader.retailFormat(info.format) || reader.isShopOrder(code)
   || (!reader.carrierOf(code) && !info.sscc && !info.numericWaybill && !reader.parseSticker(code))));
 const decision = await reader.confirmCustomer({ selected, info, tracking: code, anchor, unknown, retry: !file, onWarn: () => window.gcScanFeedback?.beep(false,'conflict') });
 if (decision !== 'accept') return decision;
 if (!scanningFor(customer,id) || !anchor.isConnected) return false;
 const conflict = ['multiple','other'].includes(reader.customerCheck(selected,info).reason);
 let evidence = conflict ? null : file;
 if (!conflict && !file) {
  const blob = await new Promise(resolve => info.image.toBlob(resolve, 'image/jpeg', .88));
  if (!scanningFor(customer,id) || !anchor.isConnected) return false;
  if (!blob) {
   message('gcScanPhotoNote','وێنەکە هەڵنەگیرا. دووبارە سکان بکە یان وێنەی لیبڵەکە هەڵبژێرە.','bad');
   stopCamera();
   state.photo=null;
   invalidateTracking();
   return false;
  }
  evidence = new File([blob],'globall-tracking-label.jpg',{type:'image/jpeg'});
 }
 if (!scanningFor(customer,id) || !anchor.isConnected) return false;
 // A new unreadable label must not inherit the previous barcode.
 const field = $('#gcScanTracking');
 if (code || (state.photoCode && norm(field.value) === state.photoCode)) field.value = norm(code);
 invalidateTracking();
 state.photo = evidence;
 state.photoCode = norm(code);
 state.captureMethod = !code ? 'manual' : info.trackingMethod === 'ocr' ? 'ocr' : 'barcode';
 const carrier = reader.carrierOf(code);
 const carrierField = $('#gcScanCarrier');
 // A numeric waybill alone does not identify the courier. Clear an old
 // automatic value but preserve an operator's own carrier entry.
 if (carrier || (info.numericWaybill && [carrierField.defaultValue, carrierField.dataset.detected].includes(carrierField.value))) {
  carrierField.value = carrier;
  carrierField.dataset.detected = carrier;
 }
 $('#gcScanPhotoNote').classList.remove('bad');
 $('#gcScanPhotoNote').textContent = conflict ? 'وێنەی لیبڵی کڕیارێکی تر هاوپێچ نەکرا.'
  : file ? 'وێنەی هەڵبژێردراو وەک بەڵگە بەکاردێت.' : 'وێنەی سکان وەک بەڵگە هەڵگیرا.';
 if (!file) stopCamera();
 await verifyTracking();
 if (!code && scanningFor(customer,id)) message('gcScanStatus','بارکۆد نەخوێندرایەوە؛ نزیکتر وێنە بگرە یان بە دەست بینووسە.','bad');
 return true;
}
async function startCamera() {
 window.gcScanFeedback?.primeAudio();
 const customer = state.selected;
 if (!customer || state.busy || state.saving) return;
 stopCamera();
 const id = state.reading;
 const modal = $('#gcScanModal');
 modal.inert = true;
 state.busy = true;
 try {
  const ctl = await window.gcLabelReader.live({
   title: norm(customer.gc_code || customer.code),
   hint: 'بارکۆد و کۆدی GC پێکەوە پیشان بدە.',
   parcels: true, capture: true,
   onCode: (code, info) => applyScan(customer, id, code, info, info.anchor, null),
   onClose: () => {
    if (state.reading !== id) return;
    state.controls = null;
    state.busy = false;
    modal.inert = false;
    ++state.reading;
    saveReady();
   },
  });
  if (scanningFor(customer,id) && ctl.el.isConnected) state.controls = ctl;
  else ctl.stop();
 } catch(e) { if (scanningFor(customer,id)) { stopCamera(); scanError(e); saveReady(); } }
}
async function decodePhoto(file) {
 const customer = state.selected;
 if (!customer || !file || state.saving) return;
 stopCamera();
 const id = state.reading;
 const anchor = state.reviewAnchor = document.createElement('span');
 anchor.hidden = true;
 $('#gcScanModal').appendChild(anchor);
 state.busy = true;
 state.photo = null;
 invalidateTracking();
 saveReady();
 message('gcScanStatus','بارکۆدی وێنەکە دەخوێندرێتەوە…');
 try {
  const result = await window.gcLabelReader.read(file);
  await applyScan(customer, id, result.tracking, result, anchor, file);
 } catch(e) { if (scanningFor(customer,id)) scanError(e); }
 finally {
  anchor.remove();
  if (state.reading === id) { state.reviewAnchor = null; state.busy = false; saveReady(); }
 }
}
async function findDuplicate(tracking,signal){
 const r=await fetch(API+'?tracking_number='+encodeURIComponent(tracking),{
  headers:{Authorization:'Bearer '+state.session.access_token,apikey:KEY,Accept:'application/json'},
  cache:'no-store',signal
 });
 const d=await r.json().catch(()=>({}));
 if(!r.ok||!Array.isArray(d.items))throw new Error(d.error||'پشکنینی تراکینگ سەرکەوتوو نەبوو.');
 return d.items;
}
const duplicateMessage='ئەم تراکینگ ژمارەیە پێشتر وەسڵی هەیە؛ وەسڵی دووبارە دروست نەکرا.';
function showDuplicates(items,confirmed=false){
 state.received=confirmed||items.length>0;
 const box=$('#gcScanDuplicate');
 box.classList.toggle('gcs-hidden',!state.received);
 if(!state.received){box.textContent='';return;}
 // A concurrent receipt can belong to a different branch. Only the
 // authorized lookup can supply details. A conflict alone carries none.
 const details=items.map(x=>'وەسڵ: '+esc(x.batch_code||x.id)+' · '+esc(x.customer?.name||x.gc_code||'کڕیار')+' · '+esc(x.location||'—'));
 box.innerHTML=['<strong>⚠ ئەم تراکینگ ژمارەیە پێشتر وەسڵی هەیە</strong>',...details,'وەسڵی دووبارە دروست ناکرێت.'].join('<br>');
}
function invalidateTracking(keepKey=false){
 state.checking?.abort();
 state.checking=null;
 state.checked='';
 if(!keepKey)state.retryKey=null;
 state.shipment=null;
 showDuplicates([]);
 $('#gcScanRecheck').classList.add('gcs-hidden');
 $('#gcScanSuccess').classList.add('gcs-hidden');
 $('#gcScanSuccess').textContent='';
 $('#gcScanSave').textContent='دروستکردنی وەسڵ و بەستن بە کڕیار';
 $('#gcScanSave').disabled=true;
 message('gcScanSaveStatus','');
}
async function verifyTracking(){
 if(!state.selected||state.saving)return;
 const tracking=norm($('#gcScanTracking').value);
 $('#gcScanTracking').value=tracking;
 // Keyboard scanners send Enter then blur. Only coalesce the same in-flight read.
 if(state.checking?.tracking===tracking||(state.received&&state.checked===tracking))return;
 // Edits and new photos already clear the retry key. A read-only recheck
 // on the same input must keep it after a lost response.
 invalidateTracking(true);
 renderShipmentChoices(tracking);
 if(!/^[A-Z0-9._/-]{5,160}$/.test(tracking)){saveReady();return;}
 const check=new AbortController();
 check.tracking=tracking;
 state.checking=check;
 const current=()=>state.checking===check&&norm($('#gcScanTracking').value)===tracking;
 message('gcScanStatus','پشکنینی تراکینگ لە وەسڵە هەبووەکان و Shipment ـی هەمان کڕیار…');
 try{
  const duplicates=await findDuplicate(tracking,check.signal);
  if(!current())return;
  state.checked=tracking;
  showDuplicates(duplicates);
  if(duplicates.length)window.gcScanFeedback?.beep(false,'duplicate');
  if(duplicates.length)message('gcScanStatus','ئەم Tracking Number ـە پێشتر وەسڵی هەیە؛ دووبارە تۆمار ناکرێت.','bad');
  else message('gcScanStatus','Tracking Number پشکنین کرا؛ Shipment ـی گونجاو دیاری کرا.','good');
 }catch(error){
  if(current()){
   window.gcScanFeedback?.beep(false);
   message('gcScanStatus',error.message||'پشکنینی Tracking سەرکەوتوو نەبوو.','bad');
   $('#gcScanRecheck').classList.remove('gcs-hidden');
  }
 }finally{
  if(state.checking===check){state.checking=null;saveReady();}
 }
}

async function customerMatch(query,signal){
 const response=await fetch(ACCOUNT+'/?kind=customer_match&q='+encodeURIComponent(query),{
  headers:{Authorization:'Bearer '+state.session.access_token,apikey:KEY,Accept:'application/json'},
  cache:'no-store',signal
 });
 const payload=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(payload.error||payload.message||'گەڕانی کڕیار سەرکەوتوو نەبوو.');
 return payload;
}
async function searchCustomers(){
 if(!state.staff||state.saving?.sending)return;
 const q=$('#gcScanQuery').value.trim();
 clearCustomer();
 if(q.length<2){$('#gcScanCustomers').textContent='لانیکەم دوو پیت یان ژمارە بنووسە.';return;}
 const lookup=state.lookup=new AbortController();
 $('#gcScanCustomers').innerHTML='<div class="gcs-note">لە کڕیارە هەبووەکاندا دەگەڕێم…</div>';
 try{
  const payload=await customerMatch(q,lookup.signal);
  if(state.lookup!==lookup)return;
  const now=performance.now();
  const customers=Array.isArray(payload.customers)?payload.customers:(payload.customer?[payload.customer]:[]);
  if(!customers.length){$('#gcScanCustomers').textContent='هیچ کڕیاری چالاک بەم زانیارییە نەدۆزرایەوە.';return;}
  $('#gcScanCustomers').innerHTML=customers.map(c=>'<button class="gcs-customer" type="button" data-customer="'+esc(c.id)+'"><strong>'+esc(c.name||'کڕیاری بێ ناو')+' · <span dir="ltr">'+esc(c.gc_code||c.code||'GC code نییە')+'</span></strong><span dir="ltr">'+esc(c.phone||c.phone2||c.whatsapp_phone||'ژمارەی مۆبایل نییە')+'</span><span>'+esc(c.city||c.delivery_location||'')+'</span></button>').join('');
  $('#gcScanCustomers').querySelectorAll('[data-customer]').forEach(button=>button.addEventListener('click',()=>{
   if(state.lookup!==lookup||$('#gcScanQuery').value.trim()!==q)return;
   const customer=customers.find(row=>String(row.id)===button.dataset.customer);
   if(!customer)return;
   // The protected endpoint already returns active shipments with a unique
   // match. Reuse that response only for a fresh, exact code selection.
   const exact=customers.length===1 && payload.customer?.is_active===true && payload.customer.id===customer.id &&
    norm(q)===norm(customer.gc_code||customer.code) && Array.isArray(payload.shipments) &&
    performance.now()-now<15000;
   selectCustomer(customer,exact?payload:null);
  }));
 }catch(error){
  if(state.lookup===lookup)$('#gcScanCustomers').innerHTML='<div class="gcs-status bad">'+esc(error.message||'گەڕان سەرکەوتوو نەبوو.')+'</div>';
 }
}
async function selectCustomer(candidate,match){
 if(!candidate||candidate.is_active===false){message('gcScanCustomerStatus','تەنها کڕیاری چالاک دەتوانرێت هەڵبژێردرێت.','bad');return;}
 const code=norm(candidate.gc_code||candidate.code);
 if(!candidate.id||!/^GC-[A-Z0-9-]{2,30}$/.test(code)){message('gcScanCustomerStatus','کۆدی GC ـی کڕیار دروست نییە؛ پێویستی بە چاککردنەوەی هەژمارەکەیە.','bad');return;}
 const lookup=state.lookup=new AbortController();
 $('#gcScanCustomers').textContent='';
 message('gcScanCustomerStatus','ناسنامەی کڕیار لە خزمەتگوزاری پارێزراو پشتڕاست دەکرێتەوە…');
 try{
  const payload=match||await customerMatch(code,lookup.signal);
  if(state.lookup!==lookup)return;
  const exact=payload.customer||((payload.customers||[]).find(row=>String(row.id)===String(candidate.id)));
  if(!exact||String(exact.id)!==String(candidate.id)||norm(exact.gc_code||exact.code)!==code||
     exact.is_active===false)throw new Error('کڕیار لە داتابەیسی پارێزراودا پشتڕاست نەکرایەوە.');
  state.selected=exact;
  state.customerShipments=Array.isArray(payload.shipments)?payload.shipments:[];
  const box=$('#gcScanSelected');box.classList.remove('gcs-hidden');
  box.innerHTML='<strong>✓ کڕیار پشتڕاست کرایەوە</strong><br>'+esc(exact.name||'—')+'<br><b dir="ltr">'+esc(code)+'</b><br><span dir="ltr">'+esc(exact.phone||exact.phone2||exact.whatsapp_phone||'ژمارەی مۆبایل نییە')+'</span>';
  $('#gcScanQuery').value=code;
  $('#gcScanStart').disabled=false;$('#gcScanTracking').disabled=false;$('#gcScanPhoto').disabled=false;
  renderShipmentChoices('');
  message('gcScanCustomerStatus','✓ کڕیار هەڵبژێردرا. '+state.customerShipments.length+' Shipment ـی چالاک دۆزرایەوە.');
  message('gcScanStatus','کڕیار پشتڕاست کرا؛ ئێستا Tracking Number سکان بکە.','good');
  saveReady();
 }catch(error){
  if(state.lookup!==lookup)return;
  state.selected=null;state.customerShipments=[];state.shipment=null;state.shipmentMismatch=true;
  $('#gcScanStart').disabled=true;$('#gcScanTracking').disabled=true;$('#gcScanPhoto').disabled=true;
  message('gcScanCustomerStatus',error.message||'پشتڕاستکردنەوەی کڕیار سەرکەوتوو نەبوو.','bad');saveReady();
 }
}
function renderShipmentChoices(tracking){
 const box=$('#gcScanShipment');if(!box)return;
 const rows=state.customerShipments||[];
 const code=norm(tracking||'');
 const exact=code?rows.filter(row=>[row.tracking_id,row.tracking_number,row.external_reference].some(value=>value&&norm(value)===code)):[];
 const choices=exact.length?exact:rows;
 state.shipment=null;state.shipmentMismatch=false;
 if(choices.length===1){
  state.shipment=choices[0];box.classList.remove('gcs-hidden');
  const label=exact.length?'Tracking ـەکە لەگەڵ Shipment ـی ئەم کڕیارە گونجا':'یەک Shipment ـی چالاک بۆ ئەم کڕیارە هەیە';
  box.innerHTML='<strong>✓ '+label+'</strong><br><span dir="ltr">'+esc(state.shipment.tracking_id||state.shipment.tracking_number||state.shipment.id)+'</span> · '+esc(state.shipment.origin_key||'')+' → '+esc(state.shipment.dest_key||'');
  return;
 }
 if(choices.length>1){
  box.classList.remove('gcs-hidden');
  box.innerHTML='<strong>چەند Shipment ـی چالاک بۆ ئەم کڕیارە هەیە؛ ئەوەی پەیوەندی بە ئەم پاکەتەوە هەیە هەڵبژێرە</strong><select id="gcScanShipmentChoice" class="gcs-field" style="margin-top:8px"><option value="">Shipment ـی دروست هەڵبژێرە...</option>'+choices.map(row=>'<option value="'+esc(row.id)+'">'+esc(row.tracking_id||row.tracking_number||row.id)+' · '+esc(row.origin_key||'')+' → '+esc(row.dest_key||'')+'</option>').join('')+'</select>';
  $('#gcScanShipmentChoice').addEventListener('change',event=>{state.shipment=choices.find(row=>String(row.id)===String(event.target.value))||null;saveReady();});
  return;
 }
 box.classList.remove('gcs-hidden');
 box.textContent=rows.length?'Tracking ـەکە لە Shipment ـە چالاکەکانی ئەم کڕیارەدا نەدۆزرایەوە؛ باری دروست لە لیستەکە هەڵبژێرە.':'هیچ Shipment ـی چالاکی پێشوو بۆ ئەم کڕیارە نییە؛ وەسڵەکە بە ناسنامەی کڕیارەوە تۆمار دەکرێت.';
}

function saveReady(){
 const tr=norm($('#gcScanTracking')?.value),code=norm(state.selected?.gc_code||state.selected?.code),count=Number($('#gcScanPackages')?.value||1),w=$('#gcScanWeight')?.value;
 const mismatch=Boolean(state.shipmentMismatch||(state.shipment&&state.selected&&((state.shipment.directory_customer_id&&String(state.shipment.directory_customer_id)!==String(state.selected.id))||(state.shipment.customer_gc_code&&norm(state.shipment.customer_gc_code)!==code))));
 const ambiguous=(state.customerShipments||[]).length>1&&!state.shipment;
 const valid=Boolean(state.selected)&&/^[A-Z0-9._/-]{5,160}$/.test(tr)&&/^GC-[A-Z0-9-]{2,30}$/.test(code)&&Number.isInteger(count)&&count>=1&&count<=999&&(!w||(Number.isFinite(Number(w))&&Number(w)>=0));
 const photo=Boolean(state.photo) && !state.busy && (!state.photoCode||state.photoCode===tr);
 const checked=!state.checking&&state.checked===tr;
 if($('#gcScanSave'))$('#gcScanSave').disabled=!(valid&&photo&&checked&&!state.received&&!mismatch&&!ambiguous&&!state.saving);
 if(state.saving)return;
 if(state.photo&&state.photoCode&&tr!==state.photoCode)message('gcScanSaveStatus','ژمارەکە لەگەڵ بارکۆدی وێنەکە ناگونجێت. لیبڵی دروست سکان بکە.','bad');
 else if(state.selected&&!/^GC-[A-Z0-9-]{2,30}$/.test(code))message('gcScanSaveStatus','ئەم کڕیارە GC Code ـی دروستی نییە؛ ناتوانرێت وەسڵی warehouse پێوە ببەسترێت.','bad');
 else if(ambiguous)message('gcScanSaveStatus','چەند Shipment ـی چالاک هەیە؛ یەکێک هەڵبژێرە تا وەسڵ بە باری دروستەوە ببەسترێت.','bad');
}

function cancelSave(){
 const pending=state.saving;
 if(!pending)return;
 // Abort the preflight only. Never present a submitted receipt as cancelled.
 pending.controller.abort();
 state.saving=null;
 $('#gcScanSave').textContent='دروستکردنی وەسڵ و بەستن بە کڕیار';
 message('gcScanSaveStatus','');
}
function lockSubmission(value){
 $('#gcScanModal').querySelectorAll('.gcs-card').forEach(el=>{el.inert=value;});
}
async function saveReceipt(){
 window.gcScanFeedback?.primeAudio();
 saveReady();if($('#gcScanSave').disabled)return;
 const tr=norm($('#gcScanTracking').value),c=state.selected,code=norm(c.gc_code||c.code),photo=state.photo,btn=$('#gcScanSave');
 const session=state.session,shipment=state.shipment;
 const save=state.saving={controller:new AbortController(),sending:false};
 const current=()=>state.saving===save&&state.session===session&&state.selected===c&&state.photo===photo&&
  state.shipment===shipment&&state.checked===tr&&norm($('#gcScanTracking').value)===tr;
 btn.disabled=true;btn.textContent='وەسڵ تۆمار دەکرێت…';message('gcScanSaveStatus','دووبارە پشکنینی تراکینگ و ناسنامەی کڕیار…');
 try{
  // Start the final fresh duplicate read and local image compression together.
  const [duplicates,evidence,active]=await Promise.all([
   findDuplicate(tr,save.controller.signal),
   window.gcMedia?.shrinkImage?window.gcMedia.shrinkImage(photo):photo,
   state.db.auth.getSession(),
  ]);
  if(!current())return;
  if(active.error||active.data?.session?.user?.id!==session.user.id||!active.data.session.access_token){
   closeModal();
   return;
  }
  showDuplicates(duplicates);
  if(duplicates.length)throw new Error(duplicateMessage);
  const form=new FormData();form.append('customer_code',code);form.append('customer_phone',c.phone||c.phone2||c.whatsapp_phone||'');form.append('location',$('#gcScanLocation').value);
  form.append('tracking_number',tr);form.append('carrier',$('#gcScanCarrier').value.trim()||'Unknown carrier');form.append('invoice_number',$('#gcScanInvoice').value.trim());form.append('gross_weight_kg',$('#gcScanWeight').value.trim());
  form.append('total_packages',String(Number($('#gcScanPackages').value||1)));form.append('item_summary',$('#gcScanItem').value.trim());form.append('scan_type','barcode');
  form.append('label_capture_method',state.captureMethod);
  if(state.captureMethod!=='manual')form.append('ocr_text',state.captureMethod==='ocr'?'Tracking OCR: '+tr:'Tracking barcode: '+tr);
  state.retryKey ||= crypto.randomUUID();form.append('idempotency_key',state.retryKey);
  if(shipment?.id)form.append('shipment_id',String(shipment.id));
  form.append('photos',evidence,evidence.name||'tracking-label.jpg');
  save.sending=true;
  save.uncertain=true;
  lockSubmission(true);
  const res=await fetch(API,{method:'POST',headers:{Authorization:'Bearer '+active.data.session.access_token,apikey:KEY},body:form,cache:'no-store'}),data=await res.json().catch(()=>({}));
  if(!current())return;
  if(res.status===409&&data?.code==='TRACKING_ALREADY_RECEIVED'){
   save.uncertain=false;
   showDuplicates([],true);
   throw new Error(duplicateMessage);
  }
  if(!res.ok){
   save.uncertain=res.status>=500||res.status===408;
   throw new Error(data?.error||'وەسڵ تۆمار نەکرا.');
  }
  if(!data?.receipt?.id&&!data?.receipt?.batch_code)throw new Error('وەسڵ تۆمار نەکرا.');
  save.uncertain=false;
  window.gcScanFeedback?.beep(true);
  const receipt=data.receipt,chain=data.chain||{};
  const chainText=chain.linked?'<br><strong>✓ Shipment پەیوەست کرا:</strong> <span dir="ltr">'+esc(chain.shipment_id)+'</span>':'<br>وەسڵ بە کڕیارەوە بەسترا؛ Shipment بە خۆکارانە نەبەسترا ('+esc(chain.reason||'no shipment match')+').';
  $('#gcScanSuccess').classList.remove('gcs-hidden');$('#gcScanSuccess').innerHTML='<strong>✓ وەسڵ بە سەرکەوتوویی دروست کرا</strong><br>کڕیار: '+esc(c.name)+' · <b dir="ltr">'+esc(code)+'</b><br>Tracking: <b dir="ltr">'+esc(tr)+'</b><br>Receipt: <b dir="ltr">'+esc(receipt.batch_code||receipt.id||'Saved')+'</b>'+chainText;
  message('gcScanSaveStatus','وەسڵ تۆمار کرا و بە ناسنامەی کڕیارەوە بەسترا.','good');state.received=true;btn.textContent='وەسڵ تۆمار کرا';$('#gcScanSuccess').scrollIntoView({behavior:'smooth',block:'nearest'});
 }catch(e){
  let reason=e.message||'هەڵەیەک لە تۆمارکردنی وەسڵ ڕوویدا.';
  if(current()&&save.uncertain){
   // A lost response can mean a successful commit. Read once, never post
   // again automatically. The same idempotency key survives a manual retry.
   reason='نەمانتوانی تۆماربوونی وەسڵەکە پشتڕاست بکەینەوە. دووبارە تراکینگەکە بپشکنەوە.';
   const timer=setTimeout(()=>save.controller.abort(),6500);
   try{
    const matches=await findDuplicate(tr,save.controller.signal);
    if(current()&&matches.length){
     showDuplicates(matches);
     reason=duplicateMessage;
    }
   }catch{ /* Preserve the original tracking and photo for a safe retry. */ }
   finally{clearTimeout(timer);}
  }
  if(current()){
   if(state.received)message('gcScanStatus',duplicateMessage,'bad');
   else if(save.uncertain)$('#gcScanRecheck').classList.remove('gcs-hidden');
   window.gcScanFeedback?.beep(false);
   message('gcScanSaveStatus',reason,'bad');
   btn.textContent='دروستکردنی وەسڵ و بەستن بە کڕیار';
  }
 }finally{
  if(state.saving===save){
   state.saving=null;
   lockSubmission(false);
   saveReady();
  }
 }
}
function clearCustomer(){
 state.lookup?.abort();
 state.lookup=null;
 cancelSave();
 lockSubmission(false);
 stopCamera();
 state.photo=null;
 state.photoCode='';
 state.captureMethod='manual';
 state.selected=null;
 state.shipmentMismatch=false;
 state.customerShipments=[];
 invalidateTracking();
 for(const id of ['Tracking','Photo','Weight','Invoice','Item'])$('#gcScan'+id).value='';
 const carrier=$('#gcScanCarrier');
 carrier.value=carrier.defaultValue;
 delete carrier.dataset.detected;
 $('#gcScanPackages').value='1';
 for(const id of ['Start','Tracking','Photo'])$('#gcScan'+id).disabled=true;
 $('#gcScanCustomers').textContent='';
 for(const id of ['Selected','Shipment']){
  const el=$('#gcScan'+id);
  el.classList.add('gcs-hidden');
  el.textContent='';
 }
 $('#gcScanPhotoNote').classList.remove('bad');
 $('#gcScanPhotoNote').textContent='سەرەتا کڕیار هەڵبژێرە؛ وێنەی سکان وەک بەڵگە هەڵدەگیرێت.';
 message('gcScanCustomerStatus','');
 message('gcScanStatus','سەرەتا کڕیاری هەبوو بدۆزەرەوە و هەڵیبژێرە.');
 saveReady();
}
function reset(){
 clearCustomer();
 $('#gcScanQuery').value='';
}
function closeModal(){
 ++state.opening;
 state.subscription?.unsubscribe();
 state.subscription=null;
 state.session=null;
 state.staff=null;
 $('#gcScanModal').classList.remove('open');
 reset();
}
async function openModal(){
 addStyle();makeModal();
 const modal=$('#gcScanModal');
 if(modal.classList.contains('open'))return;
 const id=++state.opening;
 modal.classList.add('open');
 $('#gcScanQuery').disabled=$('#gcScanSearch').disabled=true;
 try{
  const {session,staff}=await getClient();
  if(state.opening!==id)return;
  state.staff=staff;
  state.session={...session};
  const subscription=state.db.auth.onAuthStateChange?.((event,active)=>{
   if(id!==state.opening)return;
   if(event==='SIGNED_OUT'||active?.user?.id!==session.user.id)closeModal();
   else state.session.access_token=active.access_token;
  })?.data?.subscription;
  if(state.opening!==id){subscription?.unsubscribe();return;}
  state.subscription=subscription;
  const branch=String(staff.branch||'all').toLowerCase();
  $('#gcScanLocation').value=branch==='china'?'China':branch==='erbil'?'Erbil':'Dubai';
  $('#gcScanQuery').disabled=$('#gcScanSearch').disabled=false;
  message('gcScanStatus','سەرەتا لە بەشی یەکەم کڕیاری هەبوو بدۆزەوە و هەڵیبژێرە؛ پاشان سکانکردن چالاک دەبێت.');
  saveReady();
  window.gcLabelReader?.prepare?.({print:true});
 }catch(e){
  if(id===state.opening)message('gcScanStatus',e.message||'پەیوەندیی ستاف پشتڕاست نەکرایەوە.','bad');
 }
}
window.gcOpenTrackingIntake = openModal;
function mountLaunchButton(){
 const actions=$('.tower-hero-actions');
 if(!actions)return;
 let b=$('#gcScanOpen');
 if(!b){b=document.createElement('button');b.id='gcScanOpen';b.type='button';b.className='btn tiny';b.textContent='▦ وەسڵی وەرگرتنی پاکەت';b.addEventListener('click',openModal);}
 if(b.parentElement!==actions)actions.appendChild(b);
}
function bind(){
 mountLaunchButton();
 const shellObserver=new MutationObserver(()=>{
  if(!document.getElementById('gcScanOpen')?.parentElement?.classList.contains('tower-hero-actions'))mountLaunchButton();
 });
 shellObserver.observe(document.documentElement,{childList:true,subtree:true});
 window.addEventListener('pagehide',()=>{if($('#gcScanModal').classList.contains('open'))closeModal();});
 $('#gcScanRecheck').addEventListener('click',verifyTracking);
 $('#gcScanClose')?.addEventListener('click',closeModal);
 $('#gcScanModal')?.addEventListener('click',e=>{if(e.target?.id==='gcScanModal')closeModal();});
 $('#gcScanStart')?.addEventListener('click',startCamera);
 $('#gcScanSearch')?.addEventListener('click',searchCustomers);$('#gcScanQuery')?.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();searchCustomers();}});
 $('#gcScanSave')?.addEventListener('click',saveReceipt);$('#gcScanReset')?.addEventListener('click',reset);
 $('#gcScanQuery')?.addEventListener('input',()=>{
  if(!state.saving?.sending&&(state.lookup||state.selected))clearCustomer();
 });
 $('#gcScanModal').addEventListener('input',()=>{
  if(state.saving&&!state.saving.sending){cancelSave();saveReady();}
 },true);
 $('#gcScanTracking')?.addEventListener('input',()=>{
  if(state.saving?.sending)return;
  if(state.busy)stopCamera();
  invalidateTracking();
  $('#gcScanShipment').classList.add('gcs-hidden');
  message('gcScanStatus','');
 });
 $('#gcScanTracking')?.addEventListener('change',verifyTracking);
 $('#gcScanTracking')?.addEventListener('keydown',e=>{window.gcScanFeedback?.primeAudio();if(e.key==='Enter'){e.preventDefault();$('#gcScanTracking').dispatchEvent(new Event('change'));}});
 $('#gcScanPhoto')?.addEventListener('change',e=>{
  const file=e.target.files?.[0];
  e.target.value='';
  if(file) decodePhoto(file);
 });
 ['gcScanPackages','gcScanWeight'].forEach(id=>$('#'+id)?.addEventListener('input',saveReady));
 $('#gcScanModal')?.addEventListener('keydown',e=>{if(e.key==='Escape')closeModal();});
}
function init(){addStyle();makeModal();bind();}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();