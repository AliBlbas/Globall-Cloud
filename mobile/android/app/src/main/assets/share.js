// Transfer only a file explicitly shared by the user. No directory or URL access.
(() => {
  if (location.origin !== 'https://globallcloud.com' || top !== self) return;
  const types = ['image/jpeg','image/png','image/webp','application/pdf'];
  const maxBytes = 48 * 1024 * 1024;
  const canShare = ({files=[],text='',url='',title=''} = {}) =>
    !url && typeof text === 'string' && typeof title === 'string' && text.length <= 8000 && title.length <= 160 &&
    Array.isArray(files) && files.length <= 25 && !!(files.length || text) &&
    files.every(file => file instanceof File && file.size > 0 && types.includes(file.type)) &&
    files.reduce((n,file)=>n+file.size,0) <= maxBytes;
  const read = blob => new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.readAsDataURL(blob);
  });
  // Staff print actions reserve a blank window on tap and populate it later.
  // Build that document off-screen. It never becomes a browsing context.
  function installPrinting(output) {
    if (typeof window.open!=='function' || !document.implementation) return;
    const report = () => {
      const messages={
        ckb:'پێشبینینی چاپ نەکرایەوە. هەوڵ بدەوە یان لە وێبگەڕ چاپ بکە.',
        ar:'تعذّر فتح معاينة الطباعة. حاول مجددًا أو اطبع من المتصفح.',
        en:'Could not open print preview. Retry or print from your browser.'
      };
      window.alert(messages[document.documentElement.lang] || messages.ckb);
    };
    window.print = () => { void output(null,()=>true).catch(report); };
    if (!/^\/(?:staff\/?|staff-os-v5\.html)$/.test(location.pathname)) return;

    let visit=0;
    addEventListener('pagehide',()=>{visit++;});
    const original=window.open.bind(window);
    window.open = function(url,target,features) {
      if (url!=='' || target!=='_blank' || features) return original(...arguments);
      const staff=window.gcStaffIdentity?.id;
      if (!staff || document.hidden || (navigator.userActivation && !navigator.userActivation.isActive)) return null;
      const session=visit;
      const valid=()=>session===visit && !document.hidden && window.gcStaffIdentity?.id===staff;
      let doc,loaded,closed=false;
      const reset=()=>{
        loaded=null;
        doc=document.implementation.createHTMLDocument('');
        // The site writes complete invoice/receipt markup in a single call.
        // The real detached document also supports later DOM and barcode edits.
        Object.defineProperties(doc,{
          open:{value:()=>{ loaded=null; return doc; }},
          write:{value:html=>{
            if (closed || !valid()) return;
            const parsed=new DOMParser().parseFromString(String(html),'text/html');
            doc.replaceChild(doc.adoptNode(parsed.documentElement),doc.documentElement);
          }},
          close:{value:()=>{
            const ready=loaded;
            loaded=null;
            if (ready) queueMicrotask(()=>{ if (!closed && valid()) ready(); });
          }}
        });
        return doc;
      };
      reset();
      return {
        get closed(){return closed;},get document(){return doc;},opener:null,
        focus(){},close(){closed=true;loaded=null;doc=null;},
        addEventListener(type,fn){if (type==='load') loaded=fn;},
        print(){
          if (closed) return;
          closed=true;
          if (valid() && doc?.body?.childElementCount) void output(doc,valid).catch(report);
          else if (valid()) report();
          doc=null;
        }
      };
    };
  }
  async function printable(doc) {
    // No application scripts, links, frames, live forms, external images or
    // storage URLs may be transferred to the isolated native layout view.
    doc.querySelectorAll('script,link,meta,base,iframe,frame,object,embed,form,input,textarea,video,audio,source,template').forEach(n=>n.remove());
    for (const node of doc.querySelectorAll('*')) {
      for (const a of Array.from(node.attributes)) {
        if (/^(?:on|href$|xlink:href$|srcset$|srcdoc$|action$|formaction$|poster$)/i.test(a.name)) node.removeAttribute(a.name);
      }
    }
    const logos=new Map();
    async function logo(path) {
      const controller=new AbortController();
      const timer=setTimeout(()=>controller.abort(),3500);
      try {
        const response=await fetch(path,{credentials:'omit',redirect:'error',signal:controller.signal});
        if (!response.ok) return '';
        const png=await response.blob();
        if (png.type!=='image/png'||png.size>512*1024) return '';
        return 'data:image/png;base64,'+await read(png);
      } catch { return ''; }
      finally { clearTimeout(timer); }
    }
    // A carton run can have hundreds of identical header marks. Reuse one
    // print image instead of copying its base64 payload into every label.
    const repeatMark=doc.querySelectorAll('img[src="/logo-icon.png"]').length>1;
    let markStyle=false;
    for (const node of doc.querySelectorAll('[src]')) {
      const src=node.getAttribute('src');
      if (node.localName==='img' && /^data:image\/(?:png|jpeg|gif|webp);base64,[a-zA-Z0-9+/=]+$/.test(src)) continue;
      node.removeAttribute('src');
      if (node.localName!=='img') continue;
      if (src!=='/invoice-logo.png' && src!=='/logo-icon.png') throw new Error('Unexpected print image');
      if (!logos.has(src)) logos.set(src,await logo(src));
      const data=logos.get(src);
      if (!data) continue;
      if (repeatMark && src==='/logo-icon.png') {
        if (!markStyle) {
          const style=doc.createElement('style');
          style.textContent='img[data-gc-print-mark]{content:url("'+data+'")}';
          doc.head.appendChild(style);
          markStyle=true;
        }
        node.setAttribute('data-gc-print-mark','');
      } else node.setAttribute('src',data);
    }
    return new Blob([doc.documentElement.outerHTML],{type:'text/html'});
  }
  function connect(call) {
    let busy = false;
    async function send(action) {
      const answer = await call(JSON.stringify(action));
      if (answer !== 'ok') throw new DOMException('Share not completed',answer === 'cancel' ? 'AbortError' : 'DataError');
    }
    installPrinting(async (doc,valid)=>{
      if (busy || !valid()) throw new Error('Print unavailable');
      busy=true;
      try {
        if (doc) {
          const blob=await printable(doc);
          if (!valid() || blob.size<1 || blob.size>12*1024*1024) throw new Error('Print size');
          await send({op:'printBegin',size:blob.size});
          for(let i=0;i<blob.size;i+=49152) {
            if (!valid()) throw new Error('Changed identity');
            await send({op:'printBytes',payload:await read(blob.slice(i,i+49152))});
          }
        } else {
          window.dispatchEvent(new Event('beforeprint'));
        }
        if (!valid()) throw new Error('Changed identity');
        await send({op:doc?'printDocument':'printPage'});
      } catch(error) {
        try {await send({op:'reset'});} catch { /* closed view */ }
        if (error.name!=='AbortError' && valid()) throw error;
      } finally {
        if (!doc) window.dispatchEvent(new Event('afterprint'));
        busy=false;
      }
    });
    if (navigator.share) return;
    async function share(payload) {
      if (busy || (navigator.userActivation && !navigator.userActivation.isActive))
        throw new DOMException('Tap Share to start','NotAllowedError');
      if (!canShare(payload)) throw new TypeError('Unsupported attachment');
      busy = true;
      try {
        const {files=[],text=''} = payload;
        await send({op:'start',text,count:files.length});
        let n=0;
        for (const file of files) {
          await send({op:'file',type:file.type,size:file.size,index:++n,name:file.name.slice(0,100)});
          for (let i=0;i<file.size;i+=49152)
            await send({op:'bytes',payload:await read(file.slice(i,i+49152))});
        }
        await send({op:'present'});
      } catch (error) {
        try { await send({op:'reset'}); } catch { /* closed view */ }
        throw error;
      } finally { busy=false; }
    }
    Object.defineProperties(navigator,{canShare:{value:canShare},share:{value:share}});
  }
  // Web views do not reliably support navigation to local blob downloads.
  // Keep the device's own share implementation when available (notably iOS).
  if (window.__gcReceiptHandler) return;
  Object.defineProperty(window,'__gcReceiptHandler',{value:true});
  document.addEventListener('click',event=>{
      const link=event.target.closest?.('a[download]');
      // The cargo panel owns the prepared File and advances only on successful
      // handoff. Its click handler must run without a second blob download.
      if (link?.hasAttribute?.('data-receipt-share')) return;
      if (typeof navigator.share!=='function' || !link || !link.href.startsWith('blob:'+location.origin+'/') ||
          !navigator.userActivation?.isActive || !/\.(pdf|jpe?g|webp|png)$/i.test(link.download) || event.defaultPrevented) return;
      const task=fetch(link.href);
      event.preventDefault();
      task.then(resp=>resp.blob()).then(blob=>{
        const data={files:[new File([blob],link.download,{type:blob.type})]};
        if (!canShare(data)) throw new TypeError('Unsupported attachment');
        return navigator.share(data);
      }).catch(error=>{
        if (error.name==='AbortError') return;
        const words={en:'Could not open this file. Try a smaller batch or use your browser.',
          ar:'تعذر فتح الملف. جرّب مجموعة أصغر أو استخدم المتصفح.',
          ckb:'فایلەکە نەکرایەوە. ژمارەیەکی کەمتر هەڵبژێرە یان وێبگەڕ بەکاربهێنە.'};
        window.alert(words[document.documentElement.lang] || words.ckb);
      });
  },true);
  const apple = window.webkit?.messageHandlers?.gcShare;
  if (apple) connect(request => apple.postMessage(request));
  else {
    const accept = event => {
      if (event.data!=='gc.share.1' || !event.ports?.[0] || event.source) return;
      removeEventListener('message', accept);
      const port = event.ports[0];
      connect(data => new Promise((resolve,reject) => {
        port.onmessage = e => resolve(e.data);
        port.onmessageerror = () => reject(new Error('Invalid attachment'));
        port.postMessage(data);
      }));
    };
    addEventListener('message',accept);
  }
})();
