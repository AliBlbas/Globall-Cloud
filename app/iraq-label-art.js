// All distances are tenths of a millimetre. Preview, thermal printing and the
// PDF use the same layout, line breaks, barcode modules and font.
export const mark='/app/iraq-label-mark.png?v=20261226-1';
const ns='http://www.w3.org/2000/svg';
const measure=document.createElement('canvas').getContext('2d');
const clean=v=>String(v??'').normalize('NFC')
  .replace(/[\u0000-\u001f\u007f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu,' ').replace(/\s+/gu,' ').trim();
const pad=(n,k=2)=>String(n).padStart(k,'0');
const width=(s,size)=>{
  measure.font='700 100px GCIPrint, sans-serif';
  return measure.measureText(s).width*size/100;
};
export async function ready(){
  const img=new Image();
  img.src=mark;
  const [fonts]=await Promise.all([document.fonts.load('700 32px GCIPrint','سلێمانی ABC'),img.decode()]);
  if(!fonts.length||!img.naturalWidth||!window.QRCode?.create||!window.JsBarcode)throw Error('assets');
}
function wrap(text,w,size){
  const lines=[];
  let row='';
  for(const word of text.split(' ')){
    const joined=row?row+' '+word:word;
    if(width(joined,size)<=w){row=joined;continue}
    if(row)lines.push(row);
    row='';
    if(width(word,size)<=w){row=word;continue}
    for(const char of word){
      if(row&&width(row+char,size)>w){lines.push(row);row=''}
      row+=char;
    }
  }
  if(row)lines.push(row);
  return lines;
}
function fit(s,w,h,max){
  let lo=16,hi=max,best;
  while(lo<=hi){
    const size=Math.floor((hi+lo)/2),lines=wrap(s,w,size);
    if(lines.length*size*1.26<=h){best={size,lines};lo=size+1}
    else hi=size-1;
  }
  if(!best)throw Error('tooLong');
  return best;
}
function symbol(code){
  const qr=window.QRCode.create(code,{errorCorrectionLevel:'M'}).modules;
  const target={};
  window.JsBarcode(target,code,{format:'CODE128',displayValue:false,margin:0});
  const bars=target.encodings.map(part=>part.data).join('');
  if(!/^[01]+$/.test(bars)||!qr.size)throw Error('assets');
  // Keep full quiet zones. Draw runs, not a scaled bitmap or individual dots.
  const ink=[];
  function stripes(bits,x,y,step,h){
    for(const run of bits.matchAll(/1+/g))ink.push([x+run.index*step,y,run[0].length*step,h]);
  }
  const side=239,unit=side/qr.size;
  for(let j=0;j<qr.size;j++){
    let row='';
    for(let i=0;i<qr.size;i++)row+=qr.get(j,i)?'1':'0';
    stripes(row,96,497+j*unit,unit,unit+.15);
  }
  const w=Math.min(810,Math.max(670,bars.length*3.4));
  stripes(bars,(1000-w)/2,1250,w/bars.length,147);
  return {kind:'ink',ink};
}
export function artwork(order,number){
  const {gc,batch,count,phones,amount}=order;
  const code=gc+'-'+batch+'-C'+pad(number,3);
  const ops=[];
  const box=(x,y,w,h,r,solid=false)=>ops.push({kind:'box',x,y,w,h,r,solid});
  const text=(s,x,y,w,size,align='right',spacing=0,white=false)=>{
    s=clean(s);
    size=Math.min(size,size*(w-spacing*(s.length-1))/Math.max(1,width(s,size)));
    ops.push({kind:'text',s,x,y,w,size,align,spacing,white});
  };
  const center=(s,y,size)=>text(s,500,y,852,size,'middle');
  const field=(s,top,h,max)=>{
    const {size,lines}=fit(clean(s),552,h,max);
    const y=top+h/2+size*.32-(lines.length-1)*size*.63;
    lines.forEach((row,i)=>text(row,938,y+i*size*1.26,552,size));
  };

  ops.push({kind:'logo',x:49,y:38,w:92,h:106});
  text('GLOBALL CLOUD',160,90,539,47,'left',6);
  text('+964 751 727 1686',160,140,535,30,'left',2.2);
  box(730,40,220,130,20);
  text(pad(number)+'/'+pad(count),840,124,194,62,'middle',1);
  box(50,200,900,150,20,true);
  text('DELIVERY',88,290,276,38,'left',5,true);
  const city=clean(order.city);
  if(width(city,42)<=512)text(city,910,297,512,83,'right',0,true);
  else{
    const {size,lines}=fit(city,512,126,45);
    const y=275+size*.32-(lines.length-1)*size*.63;
    lines.forEach((row,i)=>text(row,910,y+i*size*1.26,512,size,'right',0,true));
  }

  text(gc,69,429,290,54,'left',2);
  text('BOX '+count,69,860,281,36,'left',3);
  text('وەرگر  |  المستلم',938,428,552,37);
  const dense=width(order.recipient,42)>552||width(order.address,33)>552;
  if(!dense){
    field(order.recipient,448,83,61);
    text('ناونیشان  |  العنوان',938,580,552,37);
    field(order.address,592,70,46);
    text('مۆبایل  |  الهاتف',938,719,552,37);
    phones.forEach((phone,i)=>text(phone,938,(phones.length>1?790:818)+i*70,550,55,'right',1.8));
  }else{
    // Reserve a wider lower row for both phones when the address needs more lines.
    const multi=width(order.recipient,36)>552;
    const end=multi?562:504;
    field(order.recipient,435,end-435,49);
    text('ناونیشان  |  العنوان',938,end+33,552,31);
    field(order.address,end+45,789-end-45,36);
    text('مۆبایل  |  الهاتف',938,824,552,27);
    text(phones.join('   /   '),938,875,565,47);
  }

  box(50,910,900,290,21);
  if(!amount){
    center('پارەی کاڵا وەرمەگرە',1007,45);
    center('لا تستوفِ مبلغ البضاعة',1075,39);
    center('کرێی گەیاندن لەسەر وەرگرە  |  أجرة التوصيل على المستلم',1153,30);
  }else if(number===1){
    center('بڕی پارە  |  المبلغ المطلوب',959,39);
    center(amount.iqd+' IQD',amount.usd?1057:1091,87);
    if(amount.usd)center(amount.usd+' USD',1128,51);
    center('تەنها یەک جار وەربگیرێت  |  يُستوفى مرة واحدة',1180,31);
  }else{
    center('بڕی پارە لەسەر کارتۆنی 1 نووسراوە',1030,44);
    center('المبلغ مكتوب على الكرتون رقم 1',1117,39);
  }
  ops.push(symbol(code));
  text(code,500,1450,855,36,'middle',2);
  return {ops,code};
}

function node(tag,attrs){
  const el=document.createElementNS(ns,tag);
  for(const [key,value] of Object.entries(attrs))el.setAttribute(key,String(value));
  return el;
}
export function vector({ops,code}){
  const svg=node('svg',{viewBox:'0 0 1000 1500',width:'100mm',height:'150mm',
    class:'gci-paper',role:'img','aria-label':code,translate:'no',direction:'ltr'});
  svg.append(node('rect',{width:1000,height:1500,fill:'white'}));
  for(const op of ops){
    const {kind,x,y,w,h}=op;
    if(kind==='logo')svg.append(node('image',{href:mark,x,y,width:w,height:h}));
    if(kind==='box')svg.append(node('rect',{x,y,width:w,height:h,rx:op.r,
      fill:op.solid?'black':'white',stroke:'black','stroke-width':op.solid?0:3.6}));
    if(kind==='ink'){
      const d=op.ink.map(([a,b,c,e])=>`M${a} ${b}h${c}v${e}h-${c}Z`).join('');
      svg.append(node('path',{d,fill:'black','shape-rendering':'crispEdges'}));
    }
    if(kind==='text'){
      const rtl=/^[^a-zA-Z\p{Script=Arabic}]*\p{Script=Arabic}/u.test(op.s);
      const anchor=op.align==='middle'?'middle':(op.align==='right')===rtl?'start':'end';
      const label=node('text',{x,y,'text-anchor':anchor,direction:rtl?'rtl':'ltr',
        'font-size':op.size,'font-family':'GCIPrint, sans-serif','font-weight':700,
        'letter-spacing':op.spacing,fill:op.white?'white':'black'});
      label.textContent=op.s;
      svg.append(label);
    }
  }
  return svg;
}
