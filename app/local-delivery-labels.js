// Read-only dispatch labels from an exact, saved invoice. Not a warehouse sticker
// or a COD instruction. No data is written and no carrier shipment is created.
const SVG = 'http://www.w3.org/2000/svg';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = v => String(v ?? '').trim();
const number = v => v == null || text(v) === '' || !Number.isFinite(Number(v)) ? null : Number(v);
const fmt = (n, currency) => new Intl.NumberFormat('en-US', { minimumFractionDigits: currency === 'USD' ? 2 : 0, maximumFractionDigits: currency === 'USD' ? 2 : 0 }).format(n) + ' ' + currency;
const node = (tag, cls, value) => {
  const n = document.createElement(tag); if (cls) n.className = cls; if (value != null) n.textContent = value; return n;
};
export function labelData(payload, invoiceId) {
  const i = payload?.invoice;
  if (!i || i.id !== invoiceId || !uuid.test(i.id) || !['issued','paid','partially_paid','overdue'].includes(text(i.status).toLowerCase())) throw Error('invoice');
  const total = number(i.total), cartons = number(i.box_count), currency = text(i.currency).toUpperCase();
  if (total === null || total < 0 || !['USD','IQD'].includes(currency) || (currency === 'IQD' && !Number.isInteger(total))) throw Error('amount');
  if (!Number.isInteger(cartons) || cartons < 1 || cartons > 500) throw Error('cartons');
  const name = text(i.bill_to_name) || text(payload.customer_name), destination = text(i.bill_to_address), reference = text(i.invoice_number);
  if (!name || !destination || !reference) throw Error('details');
  const code = text(payload.customer_gc_code);
  // Full 128-bit invoice ID yields the same distinct printable references on a reprint.
  const batch = BigInt('0x' + i.id.replaceAll('-', '')).toString(10).padStart(39, '0');
  const iqd = number(i.total_iqd);
  return { name, destination, reference, code, phones: [text(i.customer_mobile), text(i.customer_mobile2)],
    cartons, amounts: [fmt(total, currency), ...(currency === 'USD' && iqd !== null && iqd >= 0 && Number.isInteger(iqd) ? [fmt(iqd,'IQD')] : [])],
    labels: Array.from({length: cartons}, (_, index) => ({ number: index+1, code: 'LDEL-' + batch + String(index+1).padStart(3,'0') })) };
}
const CSS = `
.gcdl-preview{display:grid;justify-items:center;gap:12px;margin-top:12px}
.gcdl-label,.gcdl-label *{box-sizing:border-box;color:#000!important;letter-spacing:normal;text-shadow:none!important}
.gcdl-label{width:min(100%,99mm);height:148mm;padding:4mm 4.5mm 5mm;background:#fff;display:flex;flex-direction:column;gap:1.4mm;border:1px solid #aaa;font-family:Vazirmatn,Arial,sans-serif;direction:ltr;text-align:left;overflow:hidden;print-color-adjust:exact;-webkit-print-color-adjust:exact}
.gcdl-top{display:flex;gap:2mm;align-items:center;justify-content:space-between;border-bottom:1.2mm solid #161616;padding-bottom:2mm;font-size:12pt;font-weight:900}
.gcdl-count{border:1px solid #000;border-radius:2mm;padding:1mm;font-size:14pt;font-weight:900;white-space:nowrap}
.gcdl-route{font-weight:800;font-size:10pt}
.gcdl-code-row{display:grid;grid-template-columns:minmax(0,1fr) 23mm;align-items:center;gap:2mm}.gcdl-code-row .gcdl-qr{width:23mm;height:23mm;display:block;background:#fff}.gcdl-code{font-size:27pt;line-height:1.15;font-weight:900;overflow-wrap:anywhere}
.gcdl-name{font-size:18pt;font-weight:800;line-height:1.2;overflow-wrap:anywhere;unicode-bidi:plaintext}
.gcdl-dest{font-size:15pt;font-weight:700;line-height:1.2;overflow-wrap:anywhere;unicode-bidi:plaintext}
.gcdl-phones{font-size:13pt;line-height:1.2;font-weight:700;display:grid;gap:1mm}
.gcdl-ref{font-size:9pt;overflow-wrap:anywhere}
.gcdl-amount{border:1.2px solid black;padding:2mm;text-align:center;display:grid;gap:0.5mm}
.gcdl-amount small{font-size:9pt;font-weight:800}.gcdl-amount strong{font-size:17pt;font-weight:900}
.gcdl-symbols{margin-top:auto;display:grid;grid-template-columns:minmax(0,1fr);align-items:center;gap:2mm}
.gcdl-symbols svg{width:100%;height:20mm;display:block;background:#fff}.gcdl-symbols .gcdl-qr{height:24mm}
.gcdl-id{font:700 8.5pt/1.2 monospace;overflow-wrap:anywhere;text-align:center}
.gcdl-compact{gap:1mm}.gcdl-compact .gcdl-name{font-size:13pt}.gcdl-compact .gcdl-dest{font-size:11pt}.gcdl-compact .gcdl-phones{font-size:11pt;gap:0}.gcdl-compact .gcdl-ref{font-size:8pt}.gcdl-compact .gcdl-amount strong{font-size:15pt}.gcdl-compact .gcdl-amount{padding:1mm}
#gcDeliverySheet{display:none}
@media print{
html.gcdl-printing,html.gcdl-printing>body:not(#gcdlNone){height:auto!important;min-height:0!important;overflow:visible!important;position:static!important;margin:0!important;padding:0!important;background:#fff!important}
html.gcdl-printing::before,html.gcdl-printing::after,html.gcdl-printing>body::before,html.gcdl-printing>body::after{display:none!important;content:none!important}
html.gcdl-printing body>*:not(#gcDeliverySheet){display:none!important}
html.gcdl-printing #gcDeliverySheet{display:block!important;position:static!important;margin:0!important;padding:0!important}
html.gcdl-printing .gcdl-label{width:99mm;height:148mm;margin:0;border:0;padding:4mm 4mm 5mm!important;break-after:page;page-break-after:always;break-inside:avoid}
html.gcdl-printing .gcdl-label:last-child{break-after:auto;page-break-after:auto}
}
`;
function ensureCss(){if(!document.getElementById('gcdlCss')){const s=node('style','',CSS);s.id='gcdlCss';document.head.append(s)}}
async function label(data, entry) {
  const a=node('article','gcdl-label'+(data.name.length>40||data.destination.length>50||data.phones.length>1||data.reference.length>40?' gcdl-compact':''));a.dataset.deliveryCode=entry.code;a.setAttribute('translate','no');
  const top=node('header','gcdl-top');top.append(node('span','','GLOBALL CLOUD'),node('span','gcdl-count',String(entry.number).padStart(2,'0')+' / '+data.cartons));a.append(top);
  const codeRow=node('div','gcdl-code-row');codeRow.append(node('div','gcdl-code',data.code || 'DELIVERY'));
  a.append(node('div','gcdl-route','ERBIL → LOCAL DELIVERY  ·  گەیاندنی ناوخۆیی'),
    codeRow,node('div','gcdl-name',data.name),
    node('div','gcdl-dest',data.destination));
  const phones=node('div','gcdl-phones');for(let index=0;index<2;index++)phones.append(node('span','', 'TEL '+(index+1)+': '+(data.phones[index]||'—')));a.append(phones);
  a.append(node('div','gcdl-ref','BOX '+data.cartons+' · INVOICE '+data.reference));
  if(entry.number===1){const amt=node('div','gcdl-amount');amt.append(node('small','','کۆی ئینڤۆیس · INVOICE TOTAL (NOT COD)'));for(const value of [...data.amounts].reverse())amt.append(node('strong','',value));a.append(amt)}
  const symbols=node('div','gcdl-symbols'), bars=document.createElementNS(SVG,'svg');
  if(typeof window.JsBarcode!=='function'||typeof window.QRCode?.toString!=='function')throw Error('barcode');
  window.JsBarcode(bars,entry.code,{format:'CODE128',width:2,height:72,margin:20,displayValue:false,background:'#fff',lineColor:'#000'});
  bars.setAttribute('aria-label','Barcode '+entry.code);bars.setAttribute('preserveAspectRatio','none');
  const result=await window.QRCode.toString(entry.code,{type:'svg',margin:4,errorCorrectionLevel:'M',color:{dark:'#000',light:'#fff'}});
  const svg=new DOMParser().parseFromString(result,'image/svg+xml').documentElement;
  if(svg.namespaceURI!==SVG||svg.localName!=='svg'||svg.querySelector('parsererror'))throw Error('barcode');
  for(const e of svg.querySelectorAll('*'))if(!['rect','path'].includes(e.localName))e.remove();
  for(const e of [svg,...svg.querySelectorAll('*')])for(const attr of [...e.attributes])if(/^on/i.test(attr.name)||/href$/i.test(attr.name))e.removeAttribute(attr.name);
  const qr=document.importNode(svg,true);qr.classList.add('gcdl-qr');qr.setAttribute('aria-label','QR '+entry.code);
  codeRow.append(qr);symbols.append(bars);a.append(symbols,node('div','gcdl-id',entry.code));return a;
}
export async function prepare(data){
  ensureCss();const sheet=node('div');for(const entry of data.labels)sheet.append(await label(data,entry));
  // Measure the exact printable width before offering Print; long delivery
  // addresses must not silently fall below the paper edge.
  const probe=sheet.cloneNode(true);probe.style.cssText='position:fixed;left:-10000px;top:0;width:99mm;visibility:hidden;pointer-events:none';
  document.body.append(probe);
  try{await document.fonts?.ready;if([...probe.children].some(el=>el.scrollHeight>el.clientHeight+2||el.scrollWidth>el.clientWidth+2))throw Error('details')}
  finally{probe.remove()}
  return sheet;
}
// The caller prepares with all saved candidates for worst-case layout checking,
 // then selects only confirmed contacts before rendering/printing.
export function setContacts(sheet, contacts) {
  sheet.querySelectorAll('.gcdl-phones').forEach(row=>[...row.children].forEach((slot,i)=>{
    slot.textContent='TEL '+(i+1)+': '+(contacts[i]||'—');
  }));
}
let cleanup;
export function print(sheet) {
  cleanup?.();
  const copy=sheet.cloneNode(true);copy.id='gcDeliverySheet';
  const rule=node('style','','@page{size:100mm 150mm;margin:0}');document.head.append(rule);document.body.append(copy);
  document.documentElement.classList.add('gcdl-printing');
  const backgrounds=[document.documentElement,document.body].map(el=>[el,el.style.getPropertyValue('background'),el.style.getPropertyPriority('background')]);
  for(const [el] of backgrounds)el.style.setProperty('background','#fff','important');
  let done=false;
  const remove=()=>{if(done)return;done=true;copy.remove();rule.remove();for(const [el,value,priority] of backgrounds){if(value)el.style.setProperty('background',value,priority);else el.style.removeProperty('background')}document.documentElement.classList.remove('gcdl-printing');window.removeEventListener('pointerdown',remove,true);window.removeEventListener('keydown',remove,true);if(cleanup===remove)cleanup=null};
  // iOS may fire afterprint while print options are still being changed.
  // Keep the identical printable copy until the next page interaction or reprint.
  cleanup=remove;
  try{window.print()}catch(e){remove();throw e}
  if(!done){window.addEventListener('pointerdown',remove,{once:true,capture:true});window.addEventListener('keydown',remove,{once:true,capture:true})}
}
