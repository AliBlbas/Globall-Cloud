/* Each authenticated export runs in a disposable dedicated worker.
 * The only requests made here are for the site's own scripts and fonts.
 * Document data is never placed in a URL, a cache or browser storage. */
'use strict';
importScripts('/vendor/pdfkit-0.21.0.min.js','/vendor/bidi-1.1.0.min.js');

const bidi=self.bidi_js();
const navy='#122e47',ink='#183750',muted='#485f72',teal='#046c69',pale='#e4f4f1',line='#d8e4e9';
const features=['kern','liga'];
const clean=value=>String(value??'').normalize('NFC')
  .replace(/[\u0000-\u001f\u007f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu,' ').replace(/\s+/gu,' ').trim()||'—';
const decimal=(value,scale=2)=>value==null||value===''||!Number.isFinite(Number(value))?'—':
  Number(value).toLocaleString('en-US',{minimumFractionDigits:scale===2?2:0,maximumFractionDigits:scale});
const money=(amount,currency)=>decimal(amount)+' '+clean(currency);
const day=value=>/^\d{4}-\d{2}-\d{2}$/.test(value)?value:'—';
const localStamp=value=>new Date(new Date(value).getTime()+10800000).toISOString().slice(0,16).replace('T',' ');
async function face(weight){
  const res=await fetch('/vendor/fonts/vazirmatn-'+weight+'-33.0.3.ttf',{credentials:'omit'});
  if(!res.ok)throw Error('font');
  return new Uint8Array(await res.arrayBuffer());
}

// PDFKit shapes Arabic inside a logical run. Bidi orders those runs visually
// so mixed descriptions, dates, decimal digits and GC codes stay readable.
function runs(value){
  if(!/\p{Script=Arabic}/u.test(value))return [value];
  // Product codes beginning with digits otherwise split around the dash
  // under UAX #9 (e.g. 25-B inside an Arabic item description).
  value=value.replace(/[A-Za-z0-9]+(?:[._-][A-Za-z0-9]+)+/g,code=>'\u2066'+code+'\u2069');
  const levels=bidi.getEmbeddingLevels(value,'auto');
  const order=bidi.getReorderedIndices(value,levels);
  const out=[];
  for(let i=0;i<order.length;){
    const level=levels.levels[order[i]],odd=level%2===1;
    let j=i+1;
    while(j<order.length && levels.levels[order[j]]===level && order[j]-order[j-1]===(odd?-1:1))j++;
    const part=order.slice(i,j).map(n=>value[n]);
    if(odd && part.some(ch=>/\p{Script=Arabic}/u.test(ch)))part.reverse();
    const visible=part.join('').replace(/[\u2066\u2069]/gu,'');
    if(visible)out.push(visible);
    i=j;
  }
  return out;
}

function render(doc,{document:data,strings:labels,lang}){
  const rtl=lang!=='en',start=rtl?'right':'left',end=rtl?'left':'right';
  const word=k=>Object.hasOwn(labels,k)?labels[k]:'—';
  const title=word('doc_'+data.type);
  const stamp=localStamp(data.generated);
  const rec=data.record;
  const left=36,width=523,limit=775;
  let y=0,pageNumber=0;
  const drawRect=(x,y,w,h,color,r=0)=>{
    if(r)doc.roundedRect(x,y,w,h,r);else doc.rect(x,y,w,h);
    doc.fill(color);
  };
  const font=(size,bold=false)=>doc.font(bold?'bold':'normal').fontSize(size);
  const measure=v=>doc.widthOfString(v,{features});
  const length=str=>runs(str).reduce((w,part)=>w+measure(part),0);
  function print(text,x,top,w,size=10,bold=false,color=ink,align=start){
    const parts=runs(clean(text));
    font(size,bold);
    const total=parts.reduce((a,b)=>a+measure(b),0);
    if(total>w)font(size*w/total,bold);
    const used=Math.min(total,w);
    let cursor=x+(align==='center'?(w-used)/2:align==='right'?w-used:0);
    for(const part of parts){
      doc.fillColor(color).text(part,cursor,top,{lineBreak:false,features});
      cursor+=measure(part);
    }
  }
  function wrapped(value,w,size=10,bold=false){
    const input=clean(value);
    font(size,bold);
    if(length(input)<=w)return [input];
    const rows=[];
    let current='';
    for(const token of input.split(' ')){
      const proposed=current?current+' '+token:token;
      if(length(proposed)<=w){current=proposed;continue;}
      if(current)rows.push(current);
      current='';
      // Split truly unbreakable text using a bounded number of characters.
      for(const c of token){
        if(current && length(current+c)>w){rows.push(current);current='';}
        current+=c;
      }
    }
    if(current)rows.push(current);
    return rows;
  }
  function page(){
    doc.addPage();
    pageNumber++;
    drawRect(0,0,596,83,navy);
    drawRect(0,83,596,3,'#19b6a2');
    drawRect(left,23,36,36,'#a0efe1',10);
    print('GC',left,30,36,15,true,navy,'center');
    print('Globall Cloud',82,21,175,16,true,'white','left');
    print('globallcloud.com',82,44,175,9,false,'#c3dfeb','left');
    print(title,260,18,299,18,true,'white','right');
    print(stamp,389,48,170,9.5,false,'#c3dfeb','right');
    print(word('doc_time'),260,48,214,9,false,'#c3dfeb','right');
    drawRect(left,792,width,1,line);
    print('Globall Cloud    /    '+clean(data.code),left,803,254,9,true,muted,'left');
    print(word('doc_page'),330,803,191,9,false,muted,'right');
    print(pageNumber,528,801,31,11,true,teal,'right');
    y=105;
    if(pageNumber===1){
      const names=wrapped(data.customer,width-155,13,true);
      const h=38+names.length*19;
      if(h>limit-y)throw Error('identifier');
      drawRect(left,y,width,h,'#eff5f8',8);
      const nameX=rtl?left+135:left+14;
      print(word('customer'),nameX,y+9,width-155,9,false,muted);
      names.forEach((n,i)=>print(n,nameX,y+24+i*19,width-155,13,true));
      print(data.code,rtl?left+14: left+width-124,y+(h-22)/2,110,15,true,teal,end);
      y+=h+17;
    }else{
      print(data.code,left,y,width,11,true,teal,end);
      y+=24;
    }
  }
  const room=h=>{if(y+h>limit)page();};
  function heading(label){
    print(label,left,y,width,13,true,navy);
    y+=26;
  }
  function note(value){
    for(const row of wrapped(value,width-4,9.5)){
      room(17);
      print(row,left+2,y,width-4,9.5,false,muted);y+=16;
    }
    y+=9;
  }
  function table(label,columns,rows,emphasis=false){
    if(!rows.length)return;
    const unit=width/columns.reduce((s,c)=>s+c[1],0);
    let offset=0;
    const layout=columns.map(([key,weight,align=start])=>{
      const w=unit*weight;
      const x=left+(rtl?width-offset-w:offset);
      offset+=w;
      return {key,x:x+7,w:w-14,align};
    });
    const head=word(label);
    function header(){
      heading(head);
      drawRect(left,y,width,26,teal,4);
      layout.forEach(c=>print(word(c.key),c.x,y+5,c.w,9.5,true,'white',c.align));
      y+=26;
    }
    const prepared=rows.map(values=>layout.map((c,i)=>wrapped(values[i],c.w,10,emphasis)));
    const count=row=>Math.max(...row.map(cell=>cell.length));
    room(52+Math.min(350,count(prepared[0])*16+12));
    header();
    for(const [index,row] of prepared.entries()){
      let base=0;
      const lines=count(row);
      if(index && y+lines*16+12>limit && lines*16+12<590){page();header();}
      while(base<lines){
        if(y+28>limit){page();header();}
        const batch=Math.min(lines-base,Math.floor((limit-y-12)/16));
        const h=batch*16+12;
        drawRect(left,y,width,h,emphasis?pale:index%2?'#f3f7f9':'#ffffff');
        for(const [i,c] of layout.entries())row[i].slice(base,base+batch).forEach((v,k)=>{
          print(v,c.x,y+6+16*k,c.w,10,emphasis,emphasis?teal:ink,c.align);
        });
        y+=h;
        drawRect(left,y-0.6,width,0.6,line);
        base+=batch;
      }
    }
    y+=17;
  }
  function details(pairs){
    for(const [key,value,mark] of pairs){
      if(value==null || value==='') continue;
      const rows=wrapped(value,width-200,mark?13:11,true);
      if(rows.length*19<550)room(15+rows.length*19);
      for(const [i,str] of rows.entries()){
        room(34);
        if(mark)drawRect(left,y,width,34,pale,5);
        if(i===0)print(word(key),rtl?left+width-178:left+10,y+8,168,10,true,mark?teal:muted);
        print(str,rtl?left+10:left+190,y+6,width-200,mark?13:11,true,mark?teal:navy,end);
        y+=34;drawRect(left,y-0.5,width,0.5,line);
      }
    }
    y+=15;
  }
  function method(r){
    const provider=({manual:word('manual'),qicard:'QiCard',fib:'FIB'})[String(r.provider||'').toLowerCase()];
    return [provider,r.method?(word(r.method)!=='—'?word(r.method):clean(r.method)):''].filter(Boolean).join(' / ')||'—';
  }
  const invoiceRef=r=>r.invoice_number||r.receipt_no||r.id;
  const billAmount=amount=>money(amount,rec.currency);
  page();
  if(data.type==='invoice'){
    details([['invoice',invoiceRef(rec)],['receipt',rec.receipt_no],['date',rec.day],['dueDate',rec.due_day],
      ['doc_status',word(rec.status)],['doc_bill',rec.bill_to_name && rec.bill_to_name!==data.customer?rec.bill_to_name:null]]);
    table('items',[['item',41],['doc_quantity',15,'center'],['doc_unit',22,'center'],['total',22,end]],
      rec.lines.map(r=>[r.description||word('item'),[decimal(r.quantity,3),r.unit].filter(Boolean).join(' '),
        billAmount(r.unit_price),billAmount(r.amount??(r.quantity!=null&&r.unit_price!=null?Number(r.quantity)*Number(r.unit_price):null))]));
    const sums=[['subtotal',rec.subtotal],['previous',rec.previous_debt],['extra',rec.additional_charges],
      ['discount',-Number(rec.discount)],['tax',rec.tax]].filter(([,v])=>Number(v)).map(([k,v])=>[k,billAmount(v)]);
    sums.push(['total',billAmount(rec.total)],['paidTotal',billAmount(rec.paid)],['balance',billAmount(rec.due),true]);
    if(rec.credit>0)sums.push(['credit',billAmount(rec.credit),true]);
    room(34*sums.length+10);
    details(sums);
  }else if(data.type==='receipt'||data.type==='cargo_receipt'){
    details([['receipt',rec.id],['date',day(rec.day)],['invoice',rec.invoice_number],['load',rec.load_code],
      ['payMethod',method(rec)],['doc_received',billAmount(rec.amount),true],
      ['doc_fx',rec.currency==='IQD'&&rec.fx_iqd_per_usd?'1 USD = '+decimal(rec.fx_iqd_per_usd,4)+' IQD':null],
      ['doc_usd',rec.currency!=='USD'&&rec.amount_usd!=null?money(rec.amount_usd,'USD'):null]]);
    note(word('doc_receipt_info'));
  }else if(data.type==='statement'){
    const summary=[['doc_currency',14,'center'],['total',22,end],['paidTotal',22,end],['balance',22,end],['credit',20,end]];
    const amounts=r=>[r.currency,decimal(r.total),decimal(r.paid),decimal(r.due),decimal(r.credit)];
    table('billed',summary,rec.totals.map(amounts),true);
    if(rec.cargo){
      table('cargo',summary,[amounts(rec.cargo)],true);
      if(rec.totals.length)note(word('mixedScope'));
      if(rec.cargo.unpriced)note(rec.cargo.unpriced+' '+word('unpriced'));
    }
    table('invoices',[['invoice',24],['date',15,'center'],['total',21,end],['paidTotal',20,end],['balance',20,end]],
      rec.invoices.map(r=>[invoiceRef(r),day(r.day),money(r.total,r.currency),money(r.paid,r.currency),money(r.due,r.currency)]));
    table('payments',[['date',16,'center'],['invoice',23],['transaction',17],['payMethod',21],['doc_amount',23,end]],
      rec.payments.map(r=>[day(r.day),r.invoice_number,word(r.kind),method(r),money(r.amount,r.currency)]));
    table('doc_cargo_paid',[['date',17,'center'],['load',18],['payMethod',19],['doc_received',23,end],['doc_usd',23,end]],
      rec.cargo_payments.map(r=>[day(r.day),r.load_code,method(r),money(r.amount,r.currency),money(r.amount_usd,'USD')]));
    table('ledger',[['date',18,'center'],['transaction',24],['doc_reference',34],['doc_amount',24,end]],
      rec.moves.map(r=>[day(r.day),word(r.kind),r.reference,money(r.amount,r.currency)]));
    if(!rec.cargo && !rec.totals.length && !rec.moves.length && !rec.payments.length && !rec.cargo_payments.length)
      note(word('noMoves'));
    else if(rec.payments.length || rec.moves.length || rec.cargo_payments.length)note(word('doc_summary_info'));
  }else throw Error('type');
}

self.onmessage=async({data})=>{
  try{
    const [normal,bold]=await Promise.all([face('medium'),face('bold')]);
    const doc=new self.PDFDocument({autoFirstPage:false,size:'A4',margin:0,compress:true,
      lang:data.lang,info:{Title:data.strings['doc_'+data.document.type],Author:'Globall Cloud'}});
    const chunks=[];
    doc.on('data',chunk=>chunks.push(chunk));
    doc.on('error',()=>self.postMessage({error:true}));
    doc.on('end',()=>self.postMessage({file:new Blob(chunks,{type:'application/pdf'})}));
    doc.registerFont('normal',normal);
    doc.registerFont('bold',bold);
    render(doc,data);
    doc.end();
  }catch{self.postMessage({error:true});}
};
