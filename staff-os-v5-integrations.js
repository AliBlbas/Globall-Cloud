(() => {
  'use strict';
  const uiText = value => window.GCLocale?.text(value) ?? value;
  const SUPABASE_URL='https://ahslifnthiwfkmaswjno.supabase.co';
  const KEY='sb_publishable_M4UtzEbCLwMCd9LanFWw5g_5b7-fWda';
  const INVOICE_AI=`${SUPABASE_URL}/functions/v1/invoice-ai`;
  if(window.__gcV5Integrations)return; window.__gcV5Integrations=true;
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const toast=msg=>{let x=document.getElementById('gcToast');if(!x){x=document.createElement('div');x.id='gcToast';x.className='toast';document.body.appendChild(x)}x.textContent=msg;clearTimeout(x._t);x._t=setTimeout(()=>x.remove(),3200)};
  const session=async()=> (await window.gcSupabase?.auth?.getSession?.())?.data?.session||null;
  const authFetch=async(url,init={})=>{const s=await session();if(!s?.access_token)throw new Error('Session ـی کارپێکردن نییە');return fetch(url,{...init,headers:{apikey:KEY,Authorization:`Bearer ${s.access_token}`,...(init.headers||{})},cache:'no-store'})};

  function openModal(title,body,footer=''){document.getElementById('gcV5IntModal')?.remove();const x=document.createElement('div');x.id='gcV5IntModal';x.className='modal-backdrop';x.innerHTML=`<div class="modal"><div class="modal-head"><div><div class="eyebrow">Globall Cloud · کۆنترۆڵ</div><h2>${esc(title)}</h2></div><button class="btn" data-close>×</button></div>${body}${footer?`<div class="modal-foot">${footer}</div>`:''}</div>`;document.body.appendChild(x);x.onclick=e=>{if(e.target===x||e.target.closest('[data-close]'))x.remove()};return x}

  async function aiInvoiceModal(){
    const x=openModal('خوێندنەوەی فاتورەی چین',`<p class="muted" style="font-size:11px;line-height:1.8">وێنەی فاتورە هەڵبژێرە؛ AI ناوی کاڵاکان و ژمارەکانی دەخوێنێتەوە و کورتەی کوردی دروست دەکات.</p><input id="gcAiFile" class="field" type="file" accept="image/*" capture="environment"><div id="gcAiResult" class="card" style="margin-top:10px;min-height:120px">هیچ وێنەیەک هەڵنەبژێردراوە.</div>`,'<button class="btn" data-close>داخستن</button><button class="btn primary" id="gcAiRun">AI بخوێنێتەوە</button>');
    x.querySelector('#gcAiRun').onclick=async()=>{const file=x.querySelector('#gcAiFile').files?.[0];const out=x.querySelector('#gcAiResult');if(!file){out.textContent='تکایە وێنەی فاتورە هەڵبژێرە.';return}const fd=new FormData();fd.append('file',file);out.innerHTML='<span class="muted">AI لە کاردایە…</span>';try{const r=await authFetch(INVOICE_AI,{method:'POST',body:fd});const d=await r.json();if(!r.ok)throw new Error(d.error||`AI HTTP ${r.status}`);const items=Array.isArray(d.items)?d.items:[];out.innerHTML=`<div><b>${esc(d.kurdish_summary||'')}</b>${items.length?`<div class="list" style="margin-top:9px">${items.map(i=>`<div class="mini-row"><div><b>${esc(i.name||'کالای نادیار')}</b><span>SKU: ${esc(i.sku||'—')} · ${esc(i.unit||'')}</span></div><strong class="mono">${esc(i.quantity??'—')}</strong></div>`).join('')}</div>`:'<div class="muted" style="margin-top:8px">هیچ item ـێکی دڵنیابەخش نەدۆزرایەوە.</div>'}</div>`}catch(e){out.innerHTML=`<span style="color:var(--red)">${esc(e.message)}</span>`}};
  }

  async function gcDebt( gcCode ){
    if(!gcCode)return toast('GC code بۆ ئەم چاتە نەدۆزرایەوە');
    try{const r=await authFetch(`${SUPABASE_URL}/functions/v1/operations-v4?kind=finance`);const d=await r.json();if(!r.ok)throw new Error(d.error||`Finance HTTP ${r.status}`);const rows=(d.transactions||[]).filter(x=>String(x.gc_code||'').toUpperCase()===String(gcCode).toUpperCase());const charge=rows.filter(x=>['charge','customer_charge'].includes(String(x.type))).reduce((s,x)=>s+Number(x.amount_usd||0),0);const paid=rows.filter(x=>['payment','customer_payment','income'].includes(String(x.type))).reduce((s,x)=>s+Number(x.amount_usd||0),0);alert(uiText(`کۆدی ${gcCode}\nقەرزی تۆمارکراو: ${Math.max(0,charge-paid).toLocaleString('en-US',{maximumFractionDigits:2})} USD`))}catch(e){toast(e.message)}}

  function enhanceWarehouse(){const view=document.getElementById('view');if(!view||view.dataset.gcView!=='warehouses')return;if(document.getElementById('gcAiInvoiceBtn'))return;const heads=view.querySelector('.section-head .actions');if(!heads)return;const b=document.createElement('button');b.id='gcAiInvoiceBtn';b.className='btn';b.textContent='AI فاتورە';b.onclick=aiInvoiceModal;heads.appendChild(b)}
  function enhanceCustomerChat(){const view=document.getElementById('view');if(!view||view.dataset.gcView!=='customer-chat')return;let b=document.getElementById('gcDebtAssistantBtn');if(b)return;const heads=view.querySelector('.section-head .actions')||view.querySelector('.section-head');if(!heads)return;b=document.createElement('button');b.id='gcDebtAssistantBtn';b.className='btn';b.textContent='قەرزی GC';b.onclick=()=>{const title=document.getElementById('customerChatTitle')?.textContent||'';const m=title.match(/GC-[A-Z0-9-]+/i);gcDebt(m?.[0]||'')};heads.appendChild(b)}
  const observer=new MutationObserver(()=>{enhanceWarehouse();enhanceCustomerChat()});observer.observe(document.body,{subtree:true,childList:true});
  setTimeout(()=>{enhanceWarehouse();enhanceCustomerChat();},900);
})();