// Physical location labels contain no customer, shipment or account data.
// The bounded envelope keeps a truncated keyboard burst from becoming a bin.
import {printPages} from '/app/iraq-labels.js?v=20261230-bin-1';

const ns='http://www.w3.org/2000/svg';
function element(name,attrs,text){
  const el=document.createElementNS(ns,name);
  for(const [key,value] of Object.entries(attrs))el.setAttribute(key,String(value));
  if(text!=null)el.textContent=text;
  return el;
}
export function label(depot,bin){
  if(!/^(dubai|hawler|china|usa)$/.test(depot)||!/^[A-Z0-9][A-Z0-9./_-]{0,29}$/.test(bin))throw Error('invalid');
  const code='GCBIN:1:'+depot.toUpperCase()+':'+bin+':END';
  const qr=window.QRCode.create(code,{errorCorrectionLevel:'M'}).modules;
  const step=Math.floor(860/(qr.size+8)),margin=(1000-step*qr.size)/2;
  const svg=element('svg',{xmlns:ns,width:'100mm',height:'150mm',viewBox:'0 0 1000 1500',direction:'ltr',
    role:'img','aria-label':depot+' · '+bin});
  const line=(title,y,size)=>element('text',{x:500,y,'text-anchor':'middle','font-family':'Arial, sans-serif',
    'font-weight':700,'font-size':size,fill:'#000'},title);
  svg.append(element('rect',{width:1000,height:1500,fill:'#fff'}),
    line('GLOBALL CLOUD',116,50),line(depot==='hawler'?'ERBIL':depot.toUpperCase(),250,104));
  const runs=[];
  for(let y=0;y<qr.size;y++){
    let row='';
    for(let x=0;x<qr.size;x++)row+=qr.get(y,x)?'1':'0';
    for(const m of row.matchAll(/1+/g)){
      const width=m[0].length*step;
      runs.push('M'+(margin+m.index*step)+' '+(245+margin+y*step)+'h'+width+'v'+step+'h-'+width+'Z');
    }
  }
  svg.append(element('path',{d:runs.join(''),fill:'#000','shape-rendering':'crispEdges'}),
    line(bin,1340,Math.min(180,Math.floor(900/bin.length))),line('RACK / BIN',1448,42));
  return svg;
}
export function print(svg,signal){
  printPages([svg],signal,page=>page.cloneNode(true));
}
export function download(svg,bin){
  const blob=new Blob([new XMLSerializer().serializeToString(svg)],{type:'image/svg+xml'});
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);a.download='GC-BIN-'+bin.replace(/[^A-Z0-9-]/g,'_')+'.svg';
  document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}
