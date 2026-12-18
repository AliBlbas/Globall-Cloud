(() => {
  'use strict';
  if(window.__gcV5ProfileUpload)return; window.__gcV5ProfileUpload=true;
  const toast=msg=>{let x=document.getElementById('gcToast');if(!x){x=document.createElement('div');x.id='gcToast';x.className='toast';document.body.appendChild(x)}x.textContent=msg;clearTimeout(x._t);x._t=setTimeout(()=>x.remove(),3200)};
  async function enhance(){
    const form = document.querySelector('#view #profileForm');
    if (!form || document.getElementById('gcAvatarPanel')) return;
    const session = (await window.gcSupabase?.auth?.getSession?.())?.data?.session;
    if (!session || !form.isConnected || document.getElementById('gcAvatarPanel')) return;
    const wrap=document.createElement('div');wrap.id='gcAvatarPanel';wrap.style.cssText='margin-top:12px;padding:11px;border:1px solid rgba(126,195,232,.12);border-radius:15px;background:rgba(255,255,255,.02)';
    wrap.innerHTML=`<div style="display:flex;align-items:center;gap:10px"><div id="gcAvatarPreview" style="width:54px;height:54px;border-radius:16px;overflow:hidden;background:#0b223a;display:grid;place-items:center;color:#8beaf6;font-weight:900">GC</div><div style="min-width:0;flex:1"><b style="font-size:11px">وێنەی پرۆفایل</b><div style="color:var(--gcd-muted);font-size:12px;margin-top:3px">JPG، PNG یان WebP، تا 5 MB</div></div><button type="button" class="btn" aria-label="گۆڕینی وێنەی پرۆفایل">گۆڕین</button><input id="gcAvatarFile" type="file" accept="image/png,image/jpeg,image/webp" hidden></div>`;
    form.after(wrap);
    wrap.querySelector('button').onclick = () => wrap.querySelector('#gcAvatarFile').click();
    const img=wrap.querySelector('#gcAvatarPreview');
    const client=window.gcSupabase;
    const owner=session.user.id;
    const current=()=>wrap.isConnected && window.gcStaffIdentity?.id===owner;
    const input=wrap.querySelector('#gcAvatarFile');
    const button=wrap.querySelector('button');
    const photos=()=>import('/app/profile-photo.js?v=20261218-private-1');
    let version=0;

    input.onchange=async ()=>{
      const file=input.files?.[0];
      input.value='';
      if(!file || button.disabled || !current()) return;
      button.disabled=true;
      try {
        const {decodePhoto,maxPhotoBytes}=await photos();
        if(!current())return;
        if(file.size>maxPhotoBytes){toast('وێنەکە دەبێت کەمتر لە 5MB بێت');return}
        const photo=await decodePhoto(file);
        if(!current())return;
        if(!photo){toast('تەنها PNG/JPG/WebP ڕێگەپێدراوە');return}
        const ext={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[file.type];
        const path=`${owner}/profile-${crypto.randomUUID()}.${ext}`;
        // Send only the image bytes. A multipart File also carries the
        // person's original file name, which the storage service does not need.
        const bytes=await file.arrayBuffer();
        if(!current())return;
        const up=await client.storage.from('avatars').upload(path,bytes,{
          upsert:false,contentType:file.type,cacheControl:'0',
        });
        if(up.error)throw up.error;
        if(!current())return;
        const saved=await client.from('staff_profiles')
          .update({avatar_key:path,updated_at:new Date().toISOString()})
          .eq('staff_id',owner).select('avatar_key').maybeSingle();
        if(saved.error || saved.data?.avatar_key!==path)throw new Error('Avatar was not saved');
        if(!current())return;
        ++version;
        img.replaceChildren(photo);
        toast('وێنەی profile پاشەکەوت کرا');
      } catch {
        if(current())toast('Upload سەرکەوتوو نەبوو');
      } finally {
        button.disabled=false;
      }
    };
    const request=version;
    try {
      const {data:profile}=await client.from('staff_profiles').select('avatar_key').eq('staff_id',owner).maybeSingle();
      if (!profile?.avatar_key || !current() || version!==request) return;
      const {loadPhoto}=await photos();
      if(!current() || version!==request)return;
      const photo=await loadPhoto(client,profile.avatar_key,owner);
      if(photo && current() && version===request)img.replaceChildren(photo);
    } catch { /* Keep the initials when Storage is unavailable. */ }
  }
  window.gcStaffAvatarMount = () => enhance().catch(() => {});
  void window.gcStaffAvatarMount();
})();
