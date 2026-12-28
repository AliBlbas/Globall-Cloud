/* Each job is private to one verified staff dialog. Load only the same local
 * PDFKit, bidi and Vazirmatn assets as the account exports. No label data in URLs. */
'use strict';
importScripts('/vendor/pdfkit-0.21.0.min.js','/vendor/bidi-1.1.0.min.js');
const bidi=self.bidi_js();
const scale=72/254;
async function bytes(path){
  const res=await fetch(path,{credentials:'omit'});
  if(!res.ok)throw Error('asset');
  return new Uint8Array(await res.arrayBuffer());
}
// Shape Arabic in logical order within visually ordered runs. In particular
// a GC code, street number or telephone must keep its original digit order.
function runs(s){
  if(!/\p{Script=Arabic}/u.test(s))return [s];
  s=s.replace(/[A-Za-z0-9]+(?:[._/-][A-Za-z0-9]+)+/g,key=>'\u2066'+key+'\u2069');
  const levels=bidi.getEmbeddingLevels(s,'auto');
  const order=bidi.getReorderedIndices(s,levels),out=[];
  for(let i=0;i<order.length;){
    const level=levels.levels[order[i]],odd=level%2===1;
    let j=i+1;
    while(j<order.length&&levels.levels[order[j]]===level&&order[j]-order[j-1]===(odd?-1:1))j++;
    const part=order.slice(i,j).map(index=>s[index]);
    if(odd&&part.some(ch=>/\p{Script=Arabic}/u.test(ch)))part.reverse();
    const token=part.join('').replace(/[\u2066\u2069]/gu,'');
    if(token)out.push(token);
    i=j;
  }
  return out;
}
function write(doc,op){
  const {s,y,spacing,align}=op;
  const parts=runs(s);
  const options={lineBreak:false,baseline:'alphabetic',characterSpacing:spacing,features:['kern','liga']};
  const width=()=>parts.reduce((sum,v)=>sum+doc.widthOfString(v,options),0);
  doc.fontSize(op.size).fillColor(op.white?'white':'black');
  const natural=width();
  if(natural>op.w)doc.fontSize(op.size*(op.w-spacing*(s.length-1))/(natural-spacing*(s.length-1)));
  let x=op.x-width()*(align==='right'?1:align==='middle'?0.5:0);
  for(const part of parts){
    doc.text(part,x,y,options);
    x+=doc.widthOfString(part,options);
  }
}
self.onmessage=async({data})=>{
  try{
    // Existing Erbil delivery requests are arrays of 100 × 150 mm pages.
    const cartons=data?.kind==='carton';
    const sizes={'100x150':[1000,1500],'100x100':[1000,1000],a4:[2100,2970]};
    const dimensions=cartons?sizes[data.paper]:sizes['100x150'];
    const [font,logo]=await Promise.all([bytes('/vendor/fonts/vazirmatn-bold-33.0.3.ttf'),
      cartons?null:bytes('/app/iraq-label-mark.png?v=20261226-1')]);
    const pdf=new self.PDFDocument({autoFirstPage:false,size:dimensions.map(n=>n*scale),margin:0,compress:true,
      info:{Title:cartons?'Carton labels':'Delivery labels',Author:'Globall Cloud'}});
    const chunks=[];
    pdf.on('data',v=>chunks.push(v));
    pdf.on('error',()=>self.postMessage({error:true}));
    pdf.on('end',()=>self.postMessage({file:new Blob(chunks,{type:'application/pdf'})}));
    pdf.registerFont('label',font);
    const image=logo?pdf.openImage(logo):null;
    for(const page of cartons?data.pages:data){
      pdf.addPage().scale(scale).font('label');
      for(const op of page.ops){
        const {kind,x,y,w,h}=op;
        if(kind==='text')write(pdf,op);
        if(kind==='logo')pdf.image(image,x,y,{width:w,height:h});
        if(kind==='box'){
          pdf.roundedRect(x,y,w,h,op.r);
          if(op.solid)pdf.fill('black');
          else pdf.lineWidth(3.6).stroke('black');
        }
        if(kind==='ink'){
          for(const rect of op.ink)pdf.rect(...rect);
          pdf.fill('black');
        }
      }
    }
    pdf.end();
  }catch{self.postMessage({error:true})}
};
