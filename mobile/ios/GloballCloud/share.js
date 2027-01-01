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
  function connect(call) {
    if (navigator.share) return;
    let busy = false;
    async function send(action) {
      const answer = await call(JSON.stringify(action));
      if (answer !== 'ok') throw new DOMException('Share not completed',answer === 'cancel' ? 'AbortError' : 'DataError');
    }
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
  if (navigator.share) return;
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
