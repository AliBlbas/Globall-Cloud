(() => {
  'use strict';
  const {register,word,esc,bdi,amount,instant,tools,title,info,grid,card,field,btn,save}=window.GCTools;
  const t=word({
    name:['هەڵسەنگاندنی گەیاندن','تقييمات التوصيل','Delivery feedback'],
    open:['چاوەڕوانی پشکنین','بانتظار المراجعة','To review'],average:['تێکڕا لە 5','المتوسط من 5','Average out of 5'],
    low:['1 یان 2 · پشکنین پێویستە','1 أو 2 · للمراجعة','1 or 2 · needs review'],
    cargo:['کاڵای کۆگا','بضاعة المستودع','Warehouse goods'],shipment:['بارنامە','شحنة','Shipment'],
    note:['ئەنجامی پێداچوونەوە بۆ ستاف','نتيجة المراجعة للموظفين','Internal review outcome'],
    privacy:['پێداچوونەوە هیچ نامەیەک بۆ کڕیار نانێرێت.','لا ترسل المراجعة رسالة للعميل.','Review notes stay with the team.'],
    done:['تۆماری پێداچوونەوە','تسجيل المراجعة','Record review']
  });
  register('feedback',{
    name:()=>t('name'),tabs:['alerts','overview','customers'],
    allow:a=>['admin','super_admin','customer_service','support'].includes(a.role),
    load:(c,p)=>c.call('rating_queue',p),
    draw(c,r){
      const m=r.meta;
      return grid(card(t('total'),amount(m.total)),card(t('average'),amount(m.average)),card(t('open'),amount(m.pending)),card(t('low'),amount(m.low)))+
        tools(...['open','low','all'].map(k=>btn(t(k),'data-ratings="'+k+'"',k===r.view)))+info(t('privacy'))+
        (r.rows.length?r.rows.map(x=>'<section class="gb-sheet">'+title(bdi(x.score+' / 5','ltr')+' · '+bdi(x.gc_code))+
          info(t(x.source)+' · '+bdi(x.reference)+' · '+instant(x.created_at))+(x.comment?'<p dir="auto">'+esc(x.comment)+'</p>':'')+
          (x.reviewed_at?info(bdi(x.reviewer)+' · '+instant(x.reviewed_at)+'<br>'+bdi(x.note),'gb-good'):
            '<form class="gb-form" data-review="'+esc(x.id)+'">'+field(t('note'),'note','text','','required minlength="3" maxlength="300"')+
            save(t('done'))+'</form>')+'</section>').join(''):info(t('empty')))+
        tools(r.page?btn(t('prev'),'data-page="'+(r.page-1)+'"'):'',r.more?btn(t('next'),'data-page="'+(r.page+1)+'"'):'');
    },
    bind(c,r){
      for(const b of c.box.querySelectorAll('[data-ratings]'))b.onclick=()=>c.go({view:b.dataset.ratings});
      for(const b of c.box.querySelectorAll('[data-page]'))b.onclick=()=>c.go({view:r.view,page:Number(b.dataset.page)});
      for(const f of c.box.querySelectorAll('form[data-review]'))c.form(f,(data,key)=>c.call('review_rating',{rating:f.dataset.review,key,note:data.note}));
    }
  });
})();
