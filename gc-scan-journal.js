// On-device write-ahead log for *approved* parcel receipts, never camera frames,
// Supabase tokens, or a customer's full record. A different staff sign-in cannot
// see or send this queue. Server-side role, owner, duplicate and load checks
// still run on every replay. Nothing runs while the staff page is closed.
(() => {
  'use strict';
  const kit = () => window.gcCargoKit;
  const actor = () => document.getElementById('logoutBtn') ? window.gcStaffIdentity?.id || '' : '';
  const lang = () => window.GCLocale?.lang || 'ckb';
  const tr = (ku, ar, en) => ({ ar, en })[lang()] || ku;
  const heading = () => tr('سکانە چاوەڕوانەکان','المسحات المعلّقة','Pending scans');
  const finalTitle = () => tr('پشکنینی کۆتایی','المراجعة النهائية','Final review');
  const resend = () => tr('دووبارە ناردن','إعادة الإرسال','Retry');
  const offline = dubai => dubai ? tr(
    'لە ئامێرەکە پاشەکەوت کرا. کە ئینتەرنێت گەڕایەوە و ماڵپەڕەکە کرایەوە، وەرگرتن تۆمار دەکرێت. ناردنی پوختە چاوەڕێی پشکنینی تۆ دەکات.',
    'حُفظ على الجهاز. عند عودة الاتصال وفتح الموقع سيتزامن الاستلام. يبقى إرسال الملخص بانتظار مراجعتك.',
    'Saved on this device. Receipts sync when the site is open and online. The summary waits for your review.') : tr('لەسەر ئەم ئامێرە پارێزرا. کاتێک ئینتەرنێت دەگەڕێتەوە و ماڵپەڕەکە کراوەیە خۆکارانە دەنێردرێت.',
    'حُفظ على هذا الجهاز. سيُرسل تلقائياً عند عودة الاتصال وفتح الموقع.',
    'Saved on this device. Sends automatically when the site is open and online.');
  const unsafe = () => tr('نەتوانرا لەم ئامێرەدا پاشەکەوت بکرێت. تا پشتڕاستکردنەوەی سێرڤەر پەڕەکە دامەخە.',
    'تعذر الحفظ على هذا الجهاز. أبقِ الصفحة مفتوحة حتى يؤكد الخادم الاستلام.',
    'Device storage unavailable. Keep this page open until the server confirms receipt.');
  const changed = () => tr('پێویستی بە پشکنینی کارمەندە','يتطلب مراجعة الموظف','Staff review required');
  const done = () => tr('هەموو سکانەکان نێردران','أُرسلت جميع المسحات','All scans sent');
  const dbName = 'gc-receive-v1', enc = new TextEncoder();
  const active = new Map();
  let dbPromise, syncing = false, timer, delay = 12000, currentModal;
  const db = () => dbPromise ||= new Promise((resolve, reject) => {
    const open = indexedDB.open(dbName, 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore('keys');
      open.result.createObjectStore('jobs', { keyPath: 'id' }).createIndex('owner','owner');
    };
    open.onsuccess = () => {
      const conn = open.result;
      conn.onversionchange = () => { conn.close(); dbPromise = undefined; };
      resolve(conn);
    };
    open.onerror = open.onblocked = () => reject(open.error || new Error('blocked'));
  }).catch(e => { dbPromise = undefined; throw e; });
  async function tx(store, mode, run) {
    const conn = await db();
    return new Promise((resolve, reject) => {
      const transaction = conn.transaction(store,mode);
      const request = run(transaction.objectStore(store));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = transaction.onerror = () => reject(transaction.error || new Error('aborted'));
    });
  }
  const keys = new Map();
  async function userKey(id) {
    if (!keys.has(id)) keys.set(id, (async () => {
      const read = () => tx('keys','readonly',s => s.get(id));
      const old = await read();
      if (old) return old;
      const key = await crypto.subtle.generateKey({ name:'AES-GCM',length:256 },false,['encrypt','decrypt']);
      try { await tx('keys','readwrite',s => s.add(key,id)); } catch { /* second tab may have won */ }
      const created = await read();
      if (!created) throw new Error('key');
      return created;
    })().catch(e => { keys.delete(id); throw e; }));
    return keys.get(id);
  }
  const address = (owner, session, id) => enc.encode(JSON.stringify([owner,session,id]));
  // A File would be serialized as {}. Keep the bounded JPEG inside the
  // existing private job until receipt is confirmed, including offline reload.
  async function write(row) {
    if (row.form.photos instanceof Blob) {
      const image = row.form.photos;
      if (image.type !== 'image/jpeg' || !image.size || image.size > 2500000) throw Error('image');
      const photos = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result); reader.onerror = reject;
        reader.readAsDataURL(image);
      });
      row = { ...row, form: { ...row.form, photos } };
    }
    const { owner, session, id } = row;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipher = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:address(owner,session,id)},
      await userKey(owner),enc.encode(JSON.stringify(row)));
    return tx('jobs','readwrite',s => s.put({ id,owner,session,iv,cipher }));
  }
  const remove = id => tx('jobs','readwrite',s => s.delete(id));
  // One IndexedDB transaction avoids leaving half of a summary on reload.
  const removeBatch = rows => tx('jobs','readwrite',s => {
    let last;
    for (const r of rows) last = s.delete(r.id);
    return last;
  });
  async function read(owner, filter) {
    const entries = await tx('jobs','readonly',s => s.index('owner').getAll(owner));
    if (!entries.length) return [];
    const key = await userKey(owner);
    const rows = [];
    for (const { session,id,iv,cipher } of entries) {
      if (filter && session !== filter) continue;
      try {
        const raw = await crypto.subtle.decrypt({ name:'AES-GCM',iv,additionalData:address(owner,session,id) },key,cipher);
        const row = JSON.parse(new TextDecoder().decode(raw));
        if (row.owner === owner && row.id === id && row.session === session && row.form.session === session) rows.push(row);
      } catch { warn(owner); } // Never replay an altered or unreadable receipt.
    }
    return rows.sort((a,b) => a.at - b.at || a.order - b.order);
  }
  let warned = '';
  function warn(owner) {
    if (owner && owner === actor() && owner !== warned) {
      warned = owner;
      kit()?.toast(unsafe(),'bad');
    }
  }
  const locked = (session, run) => navigator.locks
    ? navigator.locks.request('gc-intake-'+session, {ifAvailable:true},lock => lock ? run() : false)
    : run();
  function schedule() {
    if (timer || navigator.onLine === false) return;
    timer = setTimeout(() => { timer = 0; sync(); },delay);
    delay = Math.min(180000,delay * 2);
  }
  function start(session, retry, dubaiLoad) {
    const owner = actor(), records = new Map();
    let unlock, counter = 0, ended = false, durable = Boolean(owner);
    const holding = new Promise(resolve => { unlock = resolve; });
    const run = { owner,retry };
    active.set(session,run);
    locked(session,() => holding).catch(() => { durable = false; warn(owner); });
    let writes = Promise.resolve();
    function save(work) {
      if (!owner || ended) return Promise.resolve(false);
      writes = writes.then(work).then(() => true).catch(() => { durable = false; warn(owner); return false; });
      return writes;
    }
    function stage(form, directoryId) {
      const data = Object.fromEntries(form);
      const code = data.tracking_number;
      const existing = records.get(code);
      const row = { owner,session,at:existing?.at || Date.now(),order:existing?.order || ++counter,
        id:existing?.id || session + '-' + counter,form:data,state:'queued' };
      if (dubaiLoad) row.dubai = { loadCode:dubaiLoad, directoryId, photographed:Boolean(data.photos) };
      records.set(code,row);
      return save(() => write(row));
    }
    function mark(code,state,item,other,unread) {
      const row = records.get(code);
      if (!row) return Promise.resolve(false);
      if (state === 'remove') { records.delete(code); return save(() => remove(row.id)); }
      const next = { ...row,state,item,other };
      if (next.dubai && unread) next.dubai = { ...next.dubai, unread };
      if (state === 'received' && next.form.photos) {
        next.form = { ...next.form }; delete next.form.photos;
      }
      records.set(code,next);
      return save(() => write(next));
    }
    function holdLoad(code,conflict) {
      const row = records.get(code);
      if (!row) return Promise.resolve(false);
      const next = { ...row, state:'load_review', conflict };
      records.set(code,next);
      return save(() => write(next));
    }
    async function holdSummary(item,issue) {
      const first = [...records.values()].find(r => r.state === 'received' && r.item === item);
      if (!first) return false;
      const next = { ...first, summaryIssue:issue };
      records.set(first.form.tracking_number,next);
      return save(() => write(next));
    }
    // Persist review-only counts in the same encrypted transaction stream.
    // They are never added to a receipt or to the customer's message.
    function remember(stats) {
      const first = [...records.values()].find(r=>r.dubai && r.state==='received');
      if (!first) return writes;
      const next = { ...first, stats };
      records.set(first.form.tracking_number,next);
      return save(() => write(next));
    }
    async function summarized(item) {
      const batch = [...records.values()].filter(row => row.state === 'received' && String(row.item) === String(item));
      if (batch.length && await save(() => removeBatch(batch))) {
        for (const row of batch) records.delete(row.form.tracking_number);
      }
    }
    async function close() {
      if (ended) return;
      ended = true;
      await writes;
      active.delete(session); unlock();
      if ([...records.values()].some(r=>!r.dubai || r.state==='queued')) schedule();
      refresh().catch(() => warn(owner));
    }
    return { owner,stage,mark,holdLoad,holdSummary,summarized,remember,close, schedule, dubai:Boolean(dubaiLoad), get durable() {return durable;} };
  }
  const toForm = fields => {
    const form = new FormData();
    for (const [k,v] of Object.entries(fields)) {
      if (k !== 'photos') { form.set(k,v); continue; }
      const prefix = 'data:image/jpeg;base64,';
      if (typeof v !== 'string' || !v.startsWith(prefix) || v.length > 3333400) throw Error('image');
      const bytes = Uint8Array.from(atob(v.slice(prefix.length)), c => c.charCodeAt(0));
      if (!bytes.length) throw Error('image');
      form.set(k,new File([bytes],'label.jpg',{type:'image/jpeg'}));
    }
    return form;
  };
  const retryable = e => !e?.status || [401,408,425,429].includes(e.status) || e.status >= 500;
  async function replay(row) {
    const { form,owner } = row;
    if (actor() !== owner || navigator.onLine === false) return false;
    try {
      if (form.action === 'erbil_scan' || form.action === 'erbil_scan_line') {
        const r = await kit().postCarton(form,owner);
        if (r?.scan?.tracking_number !== form.tracking_number ||
            (form.action==='erbil_scan_line' && (r.item?.id!==form.item_id || r.load?.id!==form.load_id))) return false;
        // Older servers returned a post-receipt warning. Those rows can
        // only be acknowledged, never approved a second time.
        if (r.other_load && !r.confirmed_other_load) {
          row.state = 'review'; row.reason = 'other_load'; row.other = r.load?.load_code;
          await write(row);
        } else { row.state = 'complete'; await remove(row.id); }
        return true;
      }
      const data = await kit().api('',{method:'POST',form:toForm(form),actorId:owner,timeout:30000});
      if (!data?.item?.id) return false;
      row.state = 'received';
      row.item = data.item.id;
    } catch (e) {
      if (retryable(e)) return false;
      const conflict = form.action === 'erbil_scan' && kit().loadConflict(e, form);
      if (conflict) {
        row.state = 'load_review'; row.conflict = conflict;
        await write(row);
        return true;
      }
      const p = e.body?.parcel;
      const ours = form.gc_code ? p?.gc_code === form.gc_code :
        !p?.gc_code && Boolean(form.customer_label) &&
        String(p?.customer_label || '').toUpperCase() === form.customer_label.toUpperCase();
      if (e.body?.code === 'duplicate_parcel' && p?.this_scan === true && ours &&
          p.item_id && String(p.load_id) === String(form.load_id)) {
        row.state = 'received'; row.item = p.item_id;
      } else {
        row.state = e.body?.code === 'prealert_other_customer' ? 'held' : 'review';
        row.other = e.body?.owner?.gc_code || p?.gc_code || '';
        row.reason = e.body?.code || 'review';
      }
    }
    if (row.state === 'received') {
      delete row.form.photos;
      if (row.dubai && form.gc_code && !form.prealert_ok) row.dubai.unread=form.scan_reason;
    }
    await write(row);
    return true;
  }
  // Never replay a parcel to resolve its summary. A batch belongs to one
  // receipt line within one scan session. Keep its whole tracking list even
  // when a partial count comes back from the server.
  const sameSummary = (r, head) => r.state === 'received' && r.session === head.session && r.item === head.item;
  function summaryIssue(count, result, error) {
    // A generic 404 may be a gateway response during deployment.
    if (error?.status === 404 && ['Line not found','Load not found'].includes(error.body?.error)) return 'missing';
    if (!result?.ok || !Number.isSafeInteger(result.parcels) || result.parcels < 0) return 'retry';
    return result.parcels === count ? null : 'mismatch';
  }
  async function sendSummary(batch) {
    const head = batch[0], { owner, session, item } = head;
    if (actor() !== owner || navigator.onLine === false || batch.some(r=>r.dubai)) return false;
    const trackings = batch.map(r => r.form.tracking_number);
    let issue;
    try {
      const result = await kit().post('receive_summary',{item_id:item,session,trackings},owner);
      issue = summaryIssue(batch.length,result);
    } catch (e) { issue = summaryIssue(batch.length,null,e); }
    if (issue === 'retry') return false;
    if (issue) {
      // Only the first receipt needs a marker. Its siblings remain received.
      if (head.summaryIssue !== issue) await write({ ...head, summaryIssue:issue });
    } else {
      await removeBatch(batch);
      if (actor() === owner) kit().refreshLoad(head.form.load_id)?.catch(() => {});
    }
    return true;
  }
  // Re-enter the same final review after a close, reload or offline replay.
  // Hold the original session lock until the dialog and its last write finish.
  async function openDraft(shown, drop, modal) {
    const { owner, session } = shown[0];
    const current = () => actor() === owner && modal.isConnected && modal === currentModal;
    if (!current() || active.has(session)) return;
    const handled = await locked(session, async () => {
      const rows = await read(owner,session);
      if (!current() || rows.length !== shown.length || rows.some((r,i)=>!r.dubai || r.state !== 'received' ||
          !r.item || r.id !== shown[i].id || r.item !== shown[i].item ||
          r.form.tracking_number !== shown[i].form.tracking_number)) return false;
      if (drop) {
        if (confirm(tr('پشکنینەکە تەنها لەم ئامێرە لاببەم؟ پارسێلە تۆمارکراوەکان دەمێننەوە، هیچ ئاگادارکردنەوەیەک نانێردرێت.',
          'إزالة المراجعة من هذا الجهاز فقط؟ تبقى الطرود مسجلة ولن يتم إرسال إشعار.',
          'Remove this review from this device? Registered parcels stay on the server. No notice will be sent.')) && current()) await removeBatch(rows);
        return true;
      }
      if (!window.gcCargoOps?.resumeDubai) return false;
      active.set(session, {owner,retry(){}});
      try {
        await window.gcCargoOps.resumeDubai(rows, id => removeBatch(rows.filter(r=>r.item===id)));
      } finally { active.delete(session); }
      return true;
    });
    if (current() && handled === false) kit().toast(tr('سکانەکە گۆڕاوە یان لە پەنجەرەیەکی تر کراوەتەوە.',
      'تغيّر المسح أو أنه مفتوح في نافذة أخرى.', 'The scan changed or is open in another window.'),'bad');
    await refresh();
  }
  async function reviewSummary(shown, drop, modal) {
    const head = shown[0], { owner, session } = head;
    const current = () => actor() === owner && modal.isConnected && modal === currentModal;
    if (!current() || active.has(session)) return;
    const handled = await locked(session, async () => {
      const rows = await read(owner,session);
      const batch = rows.filter(r => sameSummary(r,head));
      if (!current() || !batch[0]?.summaryIssue || batch.length !== shown.length ||
          batch.some((r,i) => r.id !== shown[i].id || r.form.tracking_number !== shown[i].form.tracking_number) ||
          rows.some(r => r.state !== 'received' && r.state !== 'complete')) return;
      if (!drop) return sendSummary(batch);
      const count = batch.length;
      if (confirm(tr('کورتەی '+count+' سکان لە ڕیزی ئەم ئامێرە لاببەم؟ تۆماری سێرڤەر ناگۆڕدرێت.',
          'إزالة ملخص '+count+' مسحات من قائمة هذا الجهاز فقط؟ لن تتغير سجلات الخادم.',
          'Remove the summary for '+count+' scans from this device queue only? Server records stay unchanged.')) && current()) {
        await removeBatch(batch);
      }
    });
    if (current() && handled === false) kit().toast(tr('کورتەکە پشتڕاست نەکرایەوە. دواتر دووبارە هەوڵ بدەرەوە.',
      'تعذّر تأكيد الملخص. حاول لاحقًا.', 'Summary not confirmed. Try again later.'),'bad');
    await refresh();
  }
  async function drain(owner,session) {
    const rows = await read(owner,session);
    const groups = new Map();
    for (const row of rows) {
      if (actor() !== owner) return;
      if (row.state === 'queued' && !await replay(row)) { schedule(); return; }
      // Reloading or closing a confirmation must not advance this scan queue.
      // Unrelated sessions can still drain while the operator decides.
      if (row.state === 'load_review') return;
      if (row.state !== 'received' || !row.item) continue;
      if (!groups.has(row.item)) groups.set(row.item,[]);
      groups.get(row.item).push(row);
    }
    // A held parcel can be confirmed later. Don't send a partial count under
    // a single-use notification key while the same batch is unresolved.
    if (rows.some(row => row.dubai || (row.state !== 'received' && row.state !== 'complete'))) return;
    for (const batch of groups.values()) {
      if (actor() !== owner || navigator.onLine === false) return;
      if (batch.some(r => r.summaryIssue)) continue;
      if (!await sendSummary(batch)) schedule();
    }
  }
  async function sync() {
    const owner = actor();
    if (!owner || !kit() || syncing || navigator.onLine === false || document.hidden) return;
    syncing = true;
    try {
      for (const run of active.values()) if (run.owner === owner) run.retry();
      const rows = (await read(owner)).filter(row => !active.has(row.session));
      const work = rows.filter(row=>!row.dubai || row.state==='queued');
      for (const session of new Set(work.map(row => row.session))) {
        if (owner !== actor()) return;
        // The outgoing page may still own this session during a reload.
        // Re-read under the lock on the normal retry timer. If that page
        // completed the receipt meanwhile there is nothing left to replay.
        const drained = await locked(session,() => drain(owner,session));
        if (drained === false) schedule();
      }
      const left = await refresh();
      if (!work.length || owner !== actor()) return;
      if (left === 0) { delay = 12000; kit().toast(done()); }
      else if (left > 0) kit().toast(heading()+' · '+left);
    } catch { warn(owner); } finally { syncing = false; }
  }
  async function review(row,drop) {
    const {owner,id,session} = row;
    if (actor() !== owner || active.has(session)) return;
    await locked(session,async () => {
      const fresh = (await read(owner,session)).find(r => r.id === id);
      if (!fresh || fresh.state === 'received' || actor() !== owner) return;
      const {form} = fresh;
      if (drop) {
        if (!confirm(tr('تەنها لە ڕیزی ئەم ئامێرە لایببەم؟ تۆماری سێرڤەر ناگۆڕدرێت.',
          'إزالة من قائمة هذا الجهاز فقط؟ لن يتغير سجل الخادم.',
          'Remove from this device queue only? Server records stay unchanged.'))) return;
        await remove(id);
      } else {
        if (fresh.state === 'load_review') {
          const anchor = currentModal;
          if (!fresh.conflict || !anchor?.isConnected || !window.gcLabelReader?.confirmLoad) return;
          const choice = await window.gcLabelReader.confirmLoad({conflict:fresh.conflict,anchor});
          if (choice !== 'accept' || !anchor.isConnected || actor() !== owner) return;
          fresh.form = kit().approvedCarton(form,fresh.conflict);
          delete fresh.conflict;
        }
        if (fresh.state === 'held') {
          if (!fresh.other || !currentModal?.isConnected) return;
          const choice = await window.gcLabelReader.confirmCustomer({
            selected:form.gc_code, name:form.customer_label, tracking:form.tracking_number, anchor:currentModal,
            info:{gc:fresh.other}, prealert:{gc_code:fresh.other}, retry:false,
          });
          if (choice !== 'accept' || !currentModal?.isConnected || actor() !== owner) return;
          // A tracking override does not authorize attaching a different customer's photo.
          delete form.photos;
          if (fresh.dubai) fresh.dubai.photographed = false;
          form.prealert_ok = '1';
          form.prealert_gc = fresh.other;
        }
        fresh.state = 'queued';
        await write(fresh);
      }
    });
    await sync(); await refresh();
  }
  // Relabel from the visible count without waiting for IndexedDB on each
  // language change. Only a successful queue read may change that count.
  function labelPending(count) {
    for (const b of document.querySelectorAll('[data-op="pending"]')) {
      if (count !== undefined) b.dataset.pendingCount = String(count);
      const total = Number(b.dataset.pendingCount);
      // Safari gives no click when the pressed words are replaced: they change inside the same text node.
      b.firstChild.data = heading() + (total > 0 ? ' · ' + total : '');
    }
  }
  async function refresh() {
    const owner = actor();
    if (!owner || !kit()) return;
    const rows = (await read(owner)).filter(r => !active.has(r.session));
    if (owner !== actor()) return;
    labelPending(rows.length);
    const box = currentModal?.isConnected && currentModal.querySelector('[data-gc-pending]');
    if (box && currentModal.dataset.actor === owner) {
      const {esc,ltr} = kit();
      const paused = new Set();
      const reviews = new Map(), drafts = new Map(), blocked = new Set();
      for (const row of rows) {
        if (!row.dubai) continue;
        if (row.state !== 'received') { blocked.add(row.session); continue; }
        if (!drafts.has(row.session)) drafts.set(row.session,[]);
        drafts.get(row.session).push(row);
      }
      for (const head of rows) if (!head.dubai && head.state === 'received' && head.summaryIssue) {
        const batch = rows.filter(r => sameSummary(r,head));
        for (const row of batch) reviews.set(row.id,batch);
      }
      currentModal.querySelector('[data-retry-pending]').hidden = !rows.some(r=>!reviews.has(r.id) && !(r.dubai && r.state==='received'));
      const empty = tr('هیچ سکانێکی چاوەڕوانت لەم ئامێرەدا نییە.','لا توجد مسحات معلّقة لحسابك على هذا الجهاز.',
        'No pending scans for your account on this device.');
      box.innerHTML = (rows.length ? '' : '<p>'+empty+'</p>') + rows.map((r,index) => {
        const draft = drafts.get(r.session);
        if (draft && r.state==='received') {
          if (draft[0]!==r) return '';
          const names = [...new Set(draft.map(x=>x.form.gc_code || x.form.customer_label))];
          const wait = blocked.has(r.session);
          return '<section class="gc-journal-row" data-dubai-draft><b>'+finalTitle()+' · '+tr('دوبەی','دبي','Dubai')+' · '+ltr(r.dubai.loadCode)+'</b>'
            +'<span>'+names.map(n=>'<bdi>'+esc(n)+'</bdi>').join(' · ')+' · '+draft.length+' '+tr('پارسێل','طرد','parcels')+' · '+ltr(r.form.received_on)+'</span>'
            +(wait ? '<span>'+tr('سەرەتا سکانە چاوەڕوانەکانی ئەم کۆمەڵەیە یەکلایی بکەوە.',
              'عالج المسحات المعلقة في هذه الدفعة أولاً.', 'Resolve this batch’s pending scans first.')+'</span>'
              : '<div class="actions"><button type="button" class="btn primary" data-open-review="'+index+'">'+finalTitle()+'</button>'
              +'<button type="button" class="btn ghost" data-remove-review="'+index+'">'+tr('لابردن لە ڕیزی ئامێر','إزالة من قائمة الجهاز','Remove from device queue')+'</button></div>')+'</section>';
        }
        const batch = reviews.get(r.id);
        if (batch) {
          if (batch[0] !== r) return '';
          const why = r.summaryIssue === 'missing' ? tr('ڕیزی بارەکە نەدۆزرایەوە.','لم يُعثر على صف الحمولة.','Load line not found.')
            : tr('ژمارەی پارسێلەکان لەگەڵ کورتەکە ناگونجێت.','عدد الطرود لا يطابق الملخص.','Parcel count differs from the summary.');
          return '<section class="gc-journal-row" data-summary-review><b>'+esc(r.form.gc_code || r.form.customer_label || '—')+' · '+changed()+'</b>'
            +'<span>'+why+' '+tr('پارسێلەکان دووبارە نانێردرێن.','لن تُرسَل الطرود مرة أخرى.','Parcels will not be resent.')+'</span>'
            +'<details><summary>'+tr('بارکۆدەکان','الباركودات','Barcodes')+' · '+batch.length+'</summary>'
            +batch.map(row=>ltr(row.form.tracking_number)).join('<br>')+'</details>'
            +'<div class="actions"><button type="button" class="btn" data-summary-retry="'+index+'">'+tr('ناردنەوەی کورتە','إعادة إرسال الملخص','Retry summary')+'</button>'
            +'<button type="button" class="btn ghost" data-summary-drop="'+index+'">'+tr('لابردن لە ڕیزی ئامێر','إزالة من قائمة الجهاز','Remove from device queue')+'</button></div></section>';
        }
        const behind = paused.has(r.session) && r.state === 'queued';
        const waiting = r.state === 'received' || behind;
        const deciding = r.state === 'load_review' && r.conflict;
        if (deciding) paused.add(r.session);
        const state = deciding ? tr('بارەکە جیاوازە، هێشتا تۆمار نەکراوە','شحنة مختلفة، لم يُسجل الاستلام بعد','Different load, receipt on hold')
          : r.reason === 'load_confirmation_changed' ? tr('بارەکە گۆڕاوە، دووبارە سکان بکە','تغيّرت الشحنة، أعد المسح','Load changed, scan again')
          : r.reason === 'wrong_receipt_line' ? tr('هی ڕیزە هەڵبژێردراوەکە نییە','لا يخص الصف المحدد','Outside the selected line')
          : r.reason === 'receipt_changed' ? tr('ڕیزەکە گۆڕاوە، دووبارە سکان بکە','تغيّر الصف، أعد المسح','Line changed, scan again')
          : r.reason === 'other_load' ? tr('گەیشت بۆ بارێکی تر','وصل لشحنة أخرى','Received on a different load')
          : behind ? tr('چاوەڕێی بڕیاری سکانی پێشووە','بانتظار قرار المسح السابق','Waiting for the previous scan decision')
          : waiting ? tr('چاوەڕێی ناردنی کورتە','بانتظار إرسال الملخص','Summary pending')
          : r.state === 'queued' ? offline() : r.reason === 'duplicate_parcel' ? tr('پێشتر وەرگیراوە','مستلم سابقاً','Already received')
          : r.reason === 'load_not_receiving' ? tr('وەرگرتن داخراوە','الاستلام مغلق','Load closed') : changed();
        return '<section class="gc-journal-row"><b>'+ltr(r.form.tracking_number)+' · '+esc(deciding ? deciding.expected_load.load_code : r.form.gc_code || r.form.customer_label || '—')+'</b>'
          +'<span>'+esc(state)+(deciding ? ' · '+ltr(deciding.actual_load.load_code) : r.other ? ' · '+ltr(r.other) : '')+'</span>'
          + (waiting ? '' : '<div class="actions"><button type="button" class="btn" '+(['other_load','load_confirmation_changed','wrong_receipt_line','receipt_changed'].includes(r.reason) ? 'hidden' : '')+' data-send="'+index+'">'+(deciding ? tr('پشکنینی بار','مراجعة الشحنة','Review load') : r.state === 'held' ? changed() : resend())+'</button>'
            +'<button type="button" class="btn ghost" data-drop="'+index+'">'+tr('لە ڕیز لایببە','إزالة من القائمة','Remove from queue')+'</button></div>')+'</section>';
      }).join('');
      box.querySelectorAll('[data-open-review],[data-remove-review]').forEach(b=>b.onclick=()=>{
        const row=rows[Number(b.dataset.openReview ?? b.dataset.removeReview)];
        const buttons=b.closest('.actions').querySelectorAll('button');
        buttons.forEach(btn=>{btn.disabled=true;});
        openDraft(drafts.get(row.session),b.hasAttribute('data-remove-review'),currentModal)
          .catch(()=>warn(owner)).finally(()=>buttons.forEach(btn=>{btn.disabled=false;}));
      });
      box.querySelectorAll('[data-summary-retry],[data-summary-drop]').forEach(b => b.onclick = () => {
        const row = rows[Number(b.dataset.summaryRetry ?? b.dataset.summaryDrop)];
        const buttons = b.closest('.actions').querySelectorAll('button');
        buttons.forEach(btn => { btn.disabled = true; });
        reviewSummary(reviews.get(row.id),b.hasAttribute('data-summary-drop'),currentModal)
          .catch(() => warn(owner)).finally(() => buttons.forEach(btn => { btn.disabled = false; }));
      });
      box.querySelectorAll('[data-send],[data-drop]').forEach(b => b.onclick = () => {
        b.disabled = true;
        review(rows[Number(b.dataset.send ?? b.dataset.drop)],b.hasAttribute('data-drop')).catch(() => warn(owner)).finally(() => {b.disabled = false;});
      });
    }
    return rows.length;
  }
  async function show() {
    const owner = actor();
    if (!owner) return;
    currentModal = kit().modal(heading(),'<div class="gc-journal" translate="no"><div data-gc-pending role="status"></div>'
      +'<button type="button" class="btn primary" data-retry-pending>'+resend()+'</button></div>');
    currentModal.dataset.actor = owner;
    currentModal.querySelector('[data-retry-pending]').onclick = sync;
    await refresh().catch(() => warn(owner));
  }
  const wake = () => {
    if (currentModal?.isConnected && currentModal.dataset.actor !== actor()) kit().closeModal();
    clearTimeout(timer); timer = 0; delay = 12000; sync();
  };
  window.addEventListener('online',wake);
  window.addEventListener('gc:staff-verified',wake);
  window.addEventListener('pageshow',wake);
  document.addEventListener('visibilitychange',() => { if (!document.hidden) wake(); });
  window.addEventListener('gc:languagechange', () => {
    const owner = actor();
    if (!owner) return;
    labelPending();
    if (currentModal?.isConnected && currentModal.dataset.actor === owner) {
      currentModal.querySelector('#glModalTitle').textContent = heading();
      currentModal.querySelector('[data-retry-pending]').textContent = resend();
      void refresh().catch(() => {});
    }
  });
  window.gcScanJournal = Object.freeze({ start,show,heading,offline,unsafe,changed,summaryIssue,refresh:() => refresh().catch(() => {}) });
  if (actor()) wake();
})();
