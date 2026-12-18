// Local re-encoding strips EXIF and bounds the image sent to the staff service.
// Neither original image nor location metadata is saved in web storage.
(() => {
  'use strict';
  const {word}=window.GCTools;
  const message=word({
    invalid_photo:['وێنەیەکی ڕوون هەڵبژێرە','اختر صورة واضحة','Choose a clear image'],
    photo_unavailable:['وێنەکە پشتڕاست نەکرایەوە. دووبارە هەوڵ بدە.','تعذر التحقق من الصورة. أعد المحاولة.','Could not verify the image. Try again.'],
    camera:['کامێرا بەردەست نییە. مۆڵەتی کامێرا بپشکنە.','الكاميرا غير متاحة. تحقق من الإذن.','Camera unavailable. Check camera permission.'],
    view:['بینینی وێنە','عرض الصورة','View photo']
  });
  const error=code=>['invalid_photo','photo_unavailable','camera'].includes(code)?message(code):'';
  function encode(source){
    const w=source.naturalWidth||source.width,h=source.naturalHeight||source.height;
    if(!w||!h||w*h>60000000)throw Error('invalid_photo');
    const canvas=document.createElement('canvas');
    for(const [size,quality] of [[1440,.8],[1080,.72],[800,.65]]){
      const factor=Math.min(1,size/Math.max(w,h));
      canvas.width=Math.max(1,Math.round(w*factor));canvas.height=Math.max(1,Math.round(h*factor));
      const g=canvas.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,canvas.width,canvas.height);
      g.drawImage(source,0,0,canvas.width,canvas.height);
      const jpeg=canvas.toDataURL('image/jpeg',quality).split(',')[1];
      if(jpeg?.length>=136&&jpeg.length<=1400000)return jpeg;
    }
    throw Error('invalid_photo');
  }
  async function photo(file){
    if(!file||!file.size||file.size>24000000||!/^image\/(jpeg|jpg|png|webp|heic|heif)$/i.test(file.type))throw Error('invalid_photo');
    const url=URL.createObjectURL(file);
    try{
      const image=new Image();image.src=url;await image.decode();
      return encode(image);
    }catch{throw Error('invalid_photo')}finally{URL.revokeObjectURL(url)}
  }
  function show(c,button,action,payload){
    const key=c.ticket;
    button.onclick=async()=>{
      if(!c.current()||c.busy||key!==c.ticket)return;
      const image=button.nextElementSibling;
      if(image?.dataset.proof==='yes'){image.remove();button.textContent=message('view');return}
      button.disabled=true;button.textContent=message('wait');
      try{
        const found=await c.call(action,payload);
        if(key!==c.ticket||!button.isConnected||!c.current())return;
        if(!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(found.image))throw Error('invalid_photo');
        const img=document.createElement('img');
        img.dataset.proof='yes';img.alt=message('view');img.src=found.image;
        img.style.cssText='max-width:100%;height:auto;display:block;border-radius:10px';
        button.after(img);button.textContent=message('close');
      }catch{button.textContent=message('photo_unavailable')}
      finally{button.disabled=false}
    };
  }
  window.GCProof=Object.freeze({encode,photo,show,error});
})();
