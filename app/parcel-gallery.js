// Loaded only on a deliberate tap inside the authenticated account.
// The dialog, its search and its signed media are discarded together.
(() => {
  'use strict';
  const modes = ['all','pending','scanned','delivered','photos'];
  const normalize = value => value.normalize('NFKC').toUpperCase()
    .replace(/[٠-٩۰-۹]/g, d => String(d.charCodeAt(0) & 15))
    .replace(/[\s\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g,'').replace(/[‐‑‒–—−]/g,'-');
  function mount({host, owner, active, read, ct, icon, esc, count, title, date, place, dismiss, hasPhotos}) {
    const $ = selector => host.querySelector(selector);
    const code = value => '<bdi dir="ltr">' + esc(value) + '</bdi>';
    const label = key => ({
      all:ct('ژمارەکان','الأرقام','Labels'),
      pending:ct('چاوەڕوان','بانتظار المسح','Pending'),
      scanned:ct('هەولێر','أربيل','Erbil'),
      delivered:ct('گەیەنراو','مسلّم','Delivered'),
      photos:ct('وێنەکان','الصور','Photos'),
    })[key];
    const retry = () => ct('دووبارە هەوڵ بدەوە','إعادة المحاولة','Try again');
    const previous = () => ct('پێشوو','السابق','Previous');
    const next = () => ct('دواتر','التالي','Next');
    const status = row => {
      if (row.state === 'photo') return row.tracking
        ? ct('ژمارەی سەر وێنە','رقم على الصورة','Photo reference')
        : ct('بێ تراک‌نەمبەر','بلا رقم تتبع','No tracking number');
      if (row.state === 'delivered') return ct('گەیەنراوە','تم التسليم','Delivered');
      if (row.state === 'scanned') return ct('لە هەولێر سکان کرا','مُسح في أربيل','Scanned in Erbil');
      if (row.status === 'receiving') return ct('لە کۆگای ','مستودع ','Warehouse · ') + place(row.origin);
      if (row.status === 'shipped') return ct('لە ڕێگایە','في الطريق','In transit');
      return ct('چاوەڕێی سکانی هەولێر','بانتظار مسح أربيل','Awaiting Erbil scan');
    };
    let params = {mode:hasPhotos ? 'photos' : 'all', find:'', skip:0};
    let page = null, request = null, failure = '', openAt = -1, gone = false;
    const current = () => !gone && active();
    const button = (key,text,disabled=false) => '<button type="button" class="btn" data-pg="'+key+'"'+
      (disabled ? ' disabled' : '')+'>'+text+'</button>';
    function layout() {
      const field = ct('تراک‌نەمبەر یان ژمارەی بار','رقم التتبع أو الشحنة','Tracking or load number');
      const refresh = ct('نوێکردنەوە','تحديث','Refresh');
      host.innerHTML = '<div class="pg-bar"><h2 id="parcelHeading">'+title()+'</h2>'+
        '<button class="icon-btn" type="button" data-pg="refresh" aria-label="'+refresh+'">'+icon('refresh')+'</button>'+
        '<button class="icon-btn" type="button" data-pg="close" aria-label="'+ct('داخستن','إغلاق','Close')+'">'+icon('close')+'</button></div>'+
        '<div class="pg-content"><div data-pg-list>'+
          '<div class="pg-filters" role="group" aria-label="'+title()+'"></div>'+
          '<form class="pg-search" role="search"><input type="search" maxlength="90" dir="auto" spellcheck="false" autocapitalize="off" '+
          'autocomplete="off" enterkeyhint="search" aria-label="'+field+'" placeholder="'+field+'">'+
          '<button type="submit" class="btn" aria-label="'+ct('گەڕان','بحث','Search')+'">'+icon('search')+'</button></form>'+
          '<div class="pg-message" role="status" aria-live="polite"></div>'+
          '<div class="pg-results"></div></div><div class="pg-viewer" hidden></div></div>';
      $('input').value = params.find;
      $('.pg-search').onsubmit = e => {
        e.preventDefault();
        if (!current()) return;
        const find = normalize($('input').value);
        if (!/^[A-Z0-9._/-]{0,60}$/.test(find)) {
          $('.pg-message').textContent = ct('تەنها ژمارەی بار یان تراک‌نەمبەر بنووسە.',
            'أدخل رقم الشحنة أو التتبع فقط.', 'Enter a tracking or load number.');
          $('input').focus();
          return;
        }
        $('input').blur();
        void load({find,skip:0});
      };
      $('input').oninput = () => {
        if (!$('input').value && params.find) void load({find:'',skip:0});
      };
    }
    function filters() {
      const bar = $('.pg-filters');
      const focus = bar.contains(document.activeElement);
      const tabs = modes.filter(key => key!=='delivered' || page?.delivered || params.mode===key);
      bar.innerHTML = tabs.map(key => '<button type="button" data-mode="'+key+'" aria-pressed="'+(params.mode===key)+'">'+
        '<strong dir="ltr">'+(page ? count(page[key]) : '–')+'</strong><span>'+label(key)+'</span></button>').join('');
      if (focus) bar.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
    }
    const photo = (row,n,large=false) => {
      const name = ct('وێنە','صورة','Photo')+' '+(row.tracking || count(params.skip+n+1));
      if (!row.stage) return '<div class="pg-blank">'+icon('box')+'<span>'+ct('بێ وێنە','بلا صورة','No photo')+'</span></div>';
      if (!row.url) return button('refresh',retry());
      const img = '<img src="'+esc(row.url)+'" alt="'+esc(name)+'" referrerpolicy="no-referrer" decoding="async"'+
        (large?'':' loading="lazy"')+'>';
      return large ? img : '<button type="button" class="pg-thumb" data-photo="'+n+'" aria-label="'+esc(name)+'">'+img+'</button>';
    };
    const details = row => {
      const receipt = row.state==='delivered' || row.state==='scanned';
      const stage = row.stage ? (row.stage==='erbil' ? place('erbil') : place(row.origin)) : '';
      return '<div class="pg-caption">'+
        (row.tracking ? '<strong class="pg-code">'+code(row.tracking)+'</strong>' : '')+
        '<span class="pg-state is-'+row.state+'">'+esc(status(row))+'</span>'+
        (receipt && row.stamp ? '<small>'+esc(date(row.stamp))+'</small>' : '')+
        '<small><bdi>'+esc(row.type)+'</bdi> · '+ct('بار','شحنة','Load')+' '+code(row.load)+'</small>'+
        (row.kind==='sticker' ? '<small>'+ct('ستیکەری کۆگا','ملصق المستودع','Warehouse label')+'</small>' : '')+
        (row.carton ? '<small>'+ct('کارتۆن','كرتون','Carton')+' '+code(row.carton)+'</small>' : '')+
        (stage ? '<small>'+icon('camera')+esc(stage)+'</small>' : '')+'</div>';
    };
    function showPage() {
      const {mode,skip,find}=params;
      filters();
      const statusBox=$('.pg-message'), results=$('.pg-results');
      if (failure) {
        statusBox.innerHTML='<p>'+failure+'</p>'+button('refresh',retry());
        results.replaceChildren();
        return;
      }
      if (!page) {
        statusBox.textContent=ct('پشکنینی هەژمار…','جارٍ التحقق…','Checking account…');
        results.innerHTML='<div class="skeleton"></div><div class="skeleton"></div>';
        return;
      }
      const end=skip+page.rows.length;
      const range=code(count(skip+1)+'–'+count(end)+' / '+count(page.matches));
      const help=mode==='photos' ? ct('چەند وێنە بۆ یەک تراک‌نەمبەر، تەنها یەک پارچەیە.',
        'عدة صور لنفس رقم التتبع تُحسب قطعة واحدة.', 'Several photos of one tracking number count as one parcel.')
        : mode==='pending' ? ct('ئەم ژمارانە هێشتا سکانی هەولێریان بۆ تۆمار نەکراوە.',
          'لم يُسجَّل مسح لهذه الأرقام في أربيل بعد.', 'No Erbil scan has been recorded for these labels yet.')
        : mode==='scanned' ? ct('سکانی هەولێر تۆمار کراوە. بۆ دۆخی وەرگرتن، بارەکەت بکەرەوە.',
          'سُجّل مسح أربيل. افتح الشحنة لمعرفة جاهزية الاستلام.', 'Scanned in Erbil. Open the load to check pickup readiness.') : '';
      statusBox.innerHTML = (find ? '<div class="pg-match">'+code(find)+button('clear',ct('سڕینەوە','مسح البحث','Clear search'))+'</div>' : '')+
        (help ? '<p>'+help+'</p>' : '')+
        (page.rows.some(r=>r.stage && !r.url) ? '<p>'+ct('هەندێک وێنە بار نەبوون.','تعذّر تحميل بعض الصور.','Some photos could not load.')+'</p>' : '');
      if (!page.rows.length) {
        const message = skip ? ct('لیستەکە گۆڕاوە.','تغيّرت القائمة.','The list changed.')
          : find ? ct('لەو بەشەدا ئەم ژمارەیە نەدۆزرایەوە.','لم نجد الرقم في هذا القسم.','No match in this section.')
          : mode==='photos' ? ct('هێشتا وێنەیەک نییە.','لا توجد صور بعد.','No photos yet.')
          : ct('لەم بەشەدا هیچ ژمارەیەک نییە.','لا توجد أرقام في هذا القسم.','No labels in this section.');
        results.innerHTML='<div class="pg-empty">'+icon('box')+'<p>'+message+'</p>'+
          (skip ? button('first',ct('یەکەم لاپەڕە','الصفحة الأولى','First page'))
            : find && mode!=='all' && page.all ? button('labels',ct('گەڕان لە هەموو ژمارەکان','بحث في كل الأرقام','Search all labels'))
            : find && mode==='all' && page.photos ? button('pictures',ct('گەڕان لە وێنەکان','بحث في الصور','Search photos')) : '')+'</div>';
        return;
      }
      results.innerHTML = '<div class="pg-grid '+(mode==='photos'?'is-photos':'is-labels')+'">'+page.rows.map((row,n)=>
        '<article><div class="pg-picture">'+photo(row,n)+'</div>'+details(row)+'</article>').join('')+'</div>'+
        (page.matches>24?'<div class="pg-pages">'+button('prev',previous(),!skip)+range+
          button('next',next(),end>=page.matches)+'</div>':'');
    }

    function viewer(index,focus=true) {
      const row=page?.rows[index], zoom=$('.pg-viewer');
      if (!row?.url) return;
      openAt=index;
      $('[data-pg-list]').hidden=true;
      zoom.hidden=false;
      const move=direction=>{
        for (let i=index+direction;i>=0 && i<page.rows.length;i+=direction)
          if (page.rows[i].url) return i;
        return -1;
      };
      const back=move(-1), forward=move(1), photos=params.mode==='photos';
      const canPrev=back>=0 || (photos && params.skip>0);
      const canNext=forward>=0 || (photos && params.skip+page.rows.length<page.matches);
      zoom.innerHTML='<div class="pg-pages">'+button('back',ct('گەڕانەوە','رجوع','Back'))+
        code(count(params.skip+index+1)+' / '+count(page.matches))+'</div>'+
        '<div class="pg-large">'+photo(row,index,true)+'</div>'+details(row)+
        '<div class="pg-pages">'+button('before',previous(),!canPrev)+button('after',next(),!canNext)+'</div>';
      zoom.querySelector('[data-pg=before]').onclick=()=>back>=0 ? viewer(back) : load({skip:params.skip-24},23);
      zoom.querySelector('[data-pg=after]').onclick=()=>forward>=0 ? viewer(forward) : load({skip:params.skip+24},0);
      $('.pg-content').scrollTop=0;
      if (focus) zoom.querySelector('button').focus({preventScroll:true});
    }
    function backToList() {
      const old=openAt;
      openAt=-1;
      $('.pg-viewer').hidden=true;
      $('.pg-viewer').replaceChildren();
      $('[data-pg-list]').hidden=false;
      const trigger=$('[data-photo="'+old+'"]');
      trigger?.focus({preventScroll:true});
      trigger?.scrollIntoView({block:'nearest'});
    }
    function check(result, expected) {
      const nonnegative=v=>Number.isSafeInteger(v)&&v>=0;
      return result?.ok===true && result.customer===owner && result.mode===expected.mode &&
        result.skip===expected.skip && result.find===expected.find &&
        modes.every(key=>nonnegative(result[key])) && result.all===result.pending+result.scanned+result.delivered &&
        nonnegative(result.matches) && result.matches<=result[result.mode] && (result.find || result.matches===result[result.mode]) &&
        Array.isArray(result.rows) && result.rows.length===Math.max(0,Math.min(24,result.matches-result.skip)) &&
        result.rows.every(r=>r && ['photo','pending','scanned','delivered'].includes(r.state) &&
          (result.mode==='photos' ? !!r.stage : r.state!=='photo' && (result.mode==='all'||result.mode===r.state)) &&
          (r.state==='photo' && r.tracking===null || typeof r.tracking==='string' && /^[A-Z0-9][A-Z0-9._/-]{3,59}$/.test(r.tracking)) &&
          typeof r.load==='string' && typeof r.type==='string' && [null,'origin','erbil'].includes(r.stage) &&
          (r.url===null || r.stage && typeof r.url==='string' && /^https:\/\//i.test(r.url)));
    }
    async function load(patch={},zoom=-1) {
      if (!current()) return;
      request?.abort();
      const controller=new AbortController();
      request=controller;
      const live=()=>current() && request===controller;
      // A refresh can bring in new goods before the currently enlarged image.
      // Only keep it enlarged if its signed file still identifies the same image.
      const previousFile = openAt>=0 && patch.skip===undefined ? page?.rows[openAt]?.url?.split('?')[0] : null;
      if (openAt>=0) backToList();
      const expected={...params,...patch};
      params=expected;
      page=null;failure='';
      host.setAttribute('aria-busy','true');
      $('.pg-content').scrollTop=0;
      $('input').value=params.find;
      showPage();
      try {
        const data=await read(expected,controller);
        if (!live()) return;
        if (!check(data,expected)) throw Error('incomplete');
        page=data;
      } catch (err) {
        if (!live()) return;
        failure=err?.status===401 || err?.status===403 ? ct('تکایە دووبارە بچۆ ژوورەوە.','سجّل الدخول من جديد.','Please sign in again.')
          : ct('زانیارییەکان بار نەبوون. پەیوەندییەکەت بپشکنە.','تعذّر تحميل البيانات. تحقق من الاتصال.','Couldn’t load your details. Check the connection.');
      } finally {
        if (live()) {
          request=null;
          host.removeAttribute('aria-busy');
          showPage();
          if (zoom>=0 && page?.rows[zoom]?.url &&
              (!previousFile || previousFile===page.rows[zoom].url.split('?')[0])) viewer(zoom);
        }
      }
    }
    host.onclick = event => {
      const target=event.target.closest('button');
      if (!target || !current() || target.disabled) return;
      const {pg,mode,photo}=target.dataset;
      if (pg==='close') return dismiss();
      if (pg==='back') return backToList();
      if (pg==='refresh') return void load({},openAt);
      if (pg==='clear') return void load({find:'',skip:0});
      if (pg==='first') return void load({skip:0});
      if (pg==='labels' || pg==='pictures') return void load({mode:pg==='labels'?'all':'photos',skip:0});
      if (pg==='next' || pg==='prev') return void load({skip:params.skip+(pg==='next'?24:-24)});
      if (modes.includes(mode)) return void load({mode,skip:0});
      if (photo!==undefined) viewer(Number(photo));
    };
    host.oncancel = e => {
      if (openAt>=0) { e.preventDefault(); backToList(); }
    };
    function imageFailed(e) {
      const slot=e.target.closest('.pg-picture,.pg-large');
      if (slot && host.contains(slot) && current()) slot.innerHTML=button('refresh',retry());
    }
    host.addEventListener('error',imageFailed,true);
    layout();
    $('[data-pg="close"]').focus({preventScroll:true});
    void load();
    return {
      relabel(){
        if (!current()) return;
        const value=$('input').value,top=$('.pg-content').scrollTop;
        layout();
        $('input').value=value;
        if (failure) failure=ct('زانیارییەکان بار نەبوون.','تعذّر تحميل البيانات.','Couldn’t load your details.');
        showPage();
        if (openAt>=0) viewer(openAt,false);
        $('.pg-content').scrollTop=top;
      },
      close(){
        gone=true;
        request?.abort();
        host.oncancel=host.onclick=null;
        host.removeEventListener('error',imageFailed,true);
        host.removeAttribute('aria-busy');
        page=null;
      },
    };
  }
  window.GCParcelGallery=Object.freeze({mount});
})();
