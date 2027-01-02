(() => {
  'use strict';
  const uiText = value => window.GCLocale?.text(value) ?? value;

  const SUPABASE_URL = 'https://ahslifnthiwfkmaswjno.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_M4UtzEbCLwMCd9LanFWw5g_5b7-fWda';
  const FN = {
    account: `${SUPABASE_URL}/functions/v1/account-admin`,
    market: `${SUPABASE_URL}/functions/v1/fx-refresh`,
    operations: `${SUPABASE_URL}/functions/v1/operations-v4`,
    warehouse: `${SUPABASE_URL}/functions/v1/warehouse-receiving`,
    warehouseNotify: `${SUPABASE_URL}/functions/v1/warehouse-notify`,
    hub: `${SUPABASE_URL}/functions/v1/staff-ops-hub`,
    finance: `${SUPABASE_URL}/functions/v1/finance-control`,
    cargo: `${SUPABASE_URL}/functions/v1/cargo-loads`,
    controlPlane: `${SUPABASE_URL}/functions/v1/logistics-control-plane`,
    shipmentCreate: `${SUPABASE_URL}/functions/v1/staff-shipment-v5`,
    shipmentControl: `${SUPABASE_URL}/functions/v1/staff-shipment-control`,
    superAdmin: `${SUPABASE_URL}/functions/v1/super-admin-control`,
    requests: `${SUPABASE_URL}/functions/v1/customer-requests`,
  };
  const REQUEST_TIMEOUT_MS = 9000;
  const TAB_TIMEOUT_MS = 20000;
  const HANDOFF_KEY = 'gc-staff-os-session-handoff-v1';
  const FINANCE_ROLES = new Set(['super_admin','admin','accountant','finance']);
  const canViewFinance = () => FINANCE_ROLES.has(String(state.staff?.role || ''));
  // The roles account-admin lets read the audit log (canRead there).
  const AUDIT_ROLES = new Set(['super_admin','admin','accountant']);
  const canViewAudit = () => AUDIT_ROLES.has(String(state.staff?.role || ''));
  const MODES = ['air','land','sea'];
  const STATUS = ['received_origin','in_transit','at_transit_hub','customs','out_for_delivery','delivered','on_hold','cancelled'];
  const state = {
    client: null,
    session: null,
    staff: null,
    tab: 'overview',
    data: { shipments: [], customers: [], staff: [], alerts: [], pricing: null, finance: null, receipts: [], logs: [], quoteRequests: [], notifications: [], staffChat: null, customerChat: null, tasks: [] },
    search: '',
    shipmentMode: 'all',
    shipmentStatus: 'all',
    activeStaffRoom: null,
    activeCustomerThread: null,
    scanCamera: null,
    loginAttempted: false,
  };
  const requestedStaffTab = () => {
    const fragment = location.hash.slice(1);
    const requested = STAFF_NAV_TABS.has(fragment) ? fragment : new URLSearchParams(location.search).get('tab');
    return STAFF_NAV_TABS.has(requested) ? resolveTab(requested) : 'overview';
  };

  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = (v, c = 'USD') => `${Number(v || 0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})} ${c}`;
  const number = (v) => Number(v || 0).toLocaleString('en-US');
  // Sorani dates with English digits from gc-staff-dates (Chrome has no ku-IQ data).
  const date = (v) => window.GCDate ? window.GCDate.dateTime(v) : (v ? new Date(v).toLocaleString('en-GB') : '—');
  const datetimeLocal = (v) => {
    if (!v) return '';
    const d = new Date(v);
    if (!Number.isFinite(d.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return String(d.getFullYear()) + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  };
  // Mirror the existing create and control permissions in the controls we show.
  // The server still checks each operation and the branch scope.
  const canCreateShipment = () => ['admin','super_admin','operations','warehouse','warehouse_china','warehouse_uae','warehouse_erbil'].includes(state.staff?.role);
  const canEditShipment = () => canCreateShipment() || ['delivery','driver'].includes(state.staff?.role);
  const dispatchStamp = s => [s.dispatched_at, s.step_dates?.departed, s.shipped_at]
    .find(value => value && Number.isFinite(new Date(value).getTime()));
  const dispatchLabel = stamp => stamp ? date(stamp) : 'تۆمار نەکراوە';
  const shipmentMode = s => text(s.transport_mode || s.type || s.mode).toLowerCase();
  const shipmentStatus = s => text(s.status || s.operational_status).toLowerCase();

  const shortDate = (v) => window.GCDate ? window.GCDate.short(v) : (v ? new Date(v).toLocaleDateString('en-GB') : '—');
  const text = (v) => String(v ?? '').trim();
  const safeJson = (v) => { try { return JSON.parse(v); } catch { return v; } };
  const errorText = (value, fallback = 'Data service error') => {
    if (value instanceof Error) return value.message || fallback;
    if (typeof value === 'string') return value || fallback;
    if (value && typeof value === 'object') {
      const message = value.message || value.error_description || value.error || value.details || value.hint;
      if (message && message !== value) return errorText(message, fallback);
      try { return JSON.stringify(value); } catch { return fallback; }
    }
    return value == null ? fallback : String(value);
  };
  const deadline = (promise, timeoutMs, message) => Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(message)), timeoutMs)),
  ]);
  const statusLabel = (v) => ({received_origin:'لە بنکە وەرگیراوە',in_transit:'لە ڕێگایە',at_transit_hub:'لە هەڵگرتنی ناوەندییە',customs:'گومرک',out_for_delivery:'بۆ گەیاندن',delivered:'گەیشتووە',on_hold:'وەستێنراوە',cancelled:'هەڵوەشێنراوە'})[v] || v || '—';
  const modeLabel = (v) => ({air:'ئاسمانی',land:'وشکانی',sea:'دەریایی'})[v] || v || '—';
  const roleLabel = (v) => ({super_admin:'Super Admin',admin:'Admin',accountant:'Accountant',finance:'Finance',warehouse:'Warehouse',warehouse_china:'China Warehouse',warehouse_uae:'Dubai Warehouse',warehouse_erbil:'Erbil Warehouse',operations:'Operations',driver:'Driver',delivery:'Delivery'})[v] || v || '—';
  const kindLabel = (v) => ({price:'پرسیاری نرخ',create_account:'داوای ئەکاونت',track:'پرسیاری Tracking',other:'داواکاری'})[v] || v || '—';
  const isDubaiLocation = (v) => /^(dubai|uae|united arab emirates|دوبەی|دوبی)$/i.test(String(v ?? '').normalize('NFKC').trim().toLowerCase());

  function toast(message, kind='ok') {
    let el = document.getElementById('gcToast');
    if (!el) { el = document.createElement('div'); el.id = 'gcToast'; el.className = 'toast'; document.body.appendChild(el); }
    el.setAttribute('role', kind === 'bad' ? 'alert' : 'status');
    el.textContent = message;
    el.dataset.kind = kind;
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.remove(), 3400);
  }

  // Several detail panes are opened by async element handlers. Surface rejected
  // actions so a tap never looks like it was ignored when the API returns an error.
  let lastStaffActionFailure = { message: '', at: 0 };
  window.addEventListener('unhandledrejection', (event) => {
    if (!document.querySelector('body.gc-staff-os-shell #app .gc-shell')) return;
    const message = errorText(event?.reason, 'هەڵەی نەناسراو لە ئەنجامدانی کردار');
    const now = Date.now();
    if (message === lastStaffActionFailure.message && now - lastStaffActionFailure.at < 1800) return;
    lastStaffActionFailure = { message, at: now };
    toast('کردارەکە ئەنجام نەدرا: ' + message, 'bad');
  });

  async function waitForSupabase() {
    const start = Date.now();
    while (!window.supabase?.createClient && Date.now() - start < 12000) await new Promise(r => setTimeout(r, 60));
    if (!window.supabase?.createClient) throw new Error('Supabase client بەردەست نییە');
    state.client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'gc-staff-os-auth-v5-ahslifnthiwfkmaswjno' } });
    window.gcSupabase = state.client;
    window.sb = state.client;
    return state.client;
  }

  // Keep session reads bounded and coalesce concurrent calls. The dashboard
  // requests several feeds at once; all of them should share one auth read.
  let sessionReadPromise = null;
  async function getSessionSafely(timeoutMs = 5000) {
    if (sessionReadPromise) return sessionReadPromise;
    let timer;
    const pending = Promise.race([
      state.client.auth.getSession(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('وەرگرتنی Session لە کاتی دیاریکراودا تەواو نەبوو. تکایە دووبارە هەوڵ بدە.')), timeoutMs);
      })
    ]);
    sessionReadPromise = pending;
    try {
      return await pending;
    } finally {
      if (timer) clearTimeout(timer);
      if (sessionReadPromise === pending) sessionReadPromise = null;
    }
  }

  async function getBootSession() {
    // Prefer the same-origin handoff written by the isolated login. This avoids
    // depending on iOS Safari completing Supabase localStorage persistence before
    // the redirected V5 document initializes its own client.
    let handoff = null;
    try {
      const raw = sessionStorage.getItem(HANDOFF_KEY);
      if (raw) handoff = JSON.parse(raw);
    } catch {}
    if (handoff?.access_token && handoff?.refresh_token) {
      try {
        const restored = await Promise.race([
          state.client.auth.setSession({ access_token: handoff.access_token, refresh_token: handoff.refresh_token }),
          new Promise((_, reject) => setTimeout(() => reject(new Error('handoff-timeout')), 5000)),
        ]);
        if (!restored.error && restored.data?.session) {
          try { sessionStorage.removeItem(HANDOFF_KEY); } catch {}
          return restored;
        }
      } catch {}
      try { sessionStorage.removeItem(HANDOFF_KEY); } catch {}
    }
    return getSessionSafely();
  }

  async function request(base, path='/', options={}, owner=null) {
    const checkOwner = session => {
      if (owner && (window.gcStaffIdentity !== owner || session?.user?.id !== owner.id)) throw new Error('Unauthorized');
    };
    const currentSession = state.session;
    const sessionFresh = Boolean(
      currentSession?.access_token &&
      (!currentSession.expires_at || Number(currentSession.expires_at) * 1000 > Date.now() + 30000)
    );
    if (!sessionFresh) {
      const { data } = await getSessionSafely();
      checkOwner(data?.session);
      state.session = data?.session || state.session;
    }
    checkOwner(state.session);
    if (!state.session?.access_token) throw new Error('Session ـی کارپێکردن نییە');

    const headers = { Authorization: `Bearer ${state.session.access_token}`, apikey: SUPABASE_KEY, ...(options.headers || {}) };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      // AbortController is the transport-level guard. The explicit race is a
      // second application-level guard for mobile Safari/WebViews where an
      // aborted fetch can otherwise leave its promise pending indefinitely.
      const response = await deadline(
        fetch(base + path, { ...options, headers, cache: 'no-store', signal: controller.signal }),
        REQUEST_TIMEOUT_MS,
        'سێرڤەر لە ماوەی کاتی دیاریکراودا وەڵامی نەدا. تکایە دووبارە هەوڵ بدە.'
      );
      const raw = await response.text();
      let payload = {};
      try { payload = raw ? JSON.parse(raw) : {}; } catch { payload = { error: raw }; }
      if (response.status === 409 && payload?.code === 'shipment_changed') {
        throw new Error('زانیاریی بارەکە گۆڕاوە. پێش پاشەکەوتکردن دووبارە بیکەرەوە و بیپشکنە.');
      }
      if (!response.ok) {
        const error = new Error(errorText(payload?.error || payload?.message || payload, `HTTP ${response.status}`));
        if (base === FN.account) {
          error.status = response.status;
          if (typeof payload?.code === 'string') error.code = payload.code;
          if (typeof payload?.field === 'string') error.field = payload.field;
          if (Array.isArray(payload?.customers)) error.customers = payload.customers;
        }
        throw error;
      }
      return payload;
    } catch (err) {
      if (err?.name === 'AbortError') throw new Error('سێرڤەر لە ماوەی کاتی دیاریکراودا وەڵامی نەدا. تکایە دووبارە هەوڵ بدە.');
      if (base === FN.account && err instanceof Error && Number.isInteger(err.status)) throw err;
      throw new Error(errorText(err, 'Data service error'));
    } finally {
      clearTimeout(timer);
    }
  }
  const account = (kind, action, data) => {
    if (action) return request(FN.account, '/', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({kind,action,data:data||{}}) });
    return request(FN.account, `/?kind=${encodeURIComponent(kind)}`);
  };
  const ops = (kind, qs='') => request(FN.operations, `/?kind=${encodeURIComponent(kind)}${qs ? `&${qs}` : ''}`);
  const opsPost = (action, data) => request(FN.operations, '/', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({action,data:data||{}}) });
  const hub = (kind) => request(FN.hub, `/?kind=${encodeURIComponent(kind)}`);
  const hubPost = (action, data) => request(FN.hub, '/', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({action,data:data||{}}) });
  const financeControl = () => request(FN.finance, '/');
  // Super Admin corrections: delete a customer, clear contact fields. The
  // super-admin-control function checks the role again on every request.
  const superAdmin = (action, data) => request(FN.superAdmin, '/', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({action,data:data||{}}) });
  const isSuperAdmin = () => String(state.staff?.role || '') === 'super_admin';
  // Customer requests inbox: list with the matching GC customer, and accept /
  // reject / approve (price) / reopen. customer-requests checks the role again.
  const requestsApi = () => request(FN.requests, '/');
  const requestsPost = (action, data) => request(FN.requests, '/', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({action,data:data||{}}) });
  const CLEARABLE_CONTACTS = ['phone','phone2','whatsapp_phone','whatsapp_group_id','email','city','delivery_location','note'];
  const SUPER_ADMIN_ERRORS = [
    [/Type the customer GC code exactly/i, 'بۆ دڵنیابوونەوە کۆدی GC ـی کڕیارەکە بە تەواوی بنووسە.'],
    [/has shipments, goods, receipts, invoices or payments/i, 'ئەم کڕیارە بار، کاڵا، وەسڵ، فاتورە یان پارەی تۆمارکراوی هەیە؛ ناسڕدرێتەوە. لە جیاتی ئەوە ناچالاکی بکە.'],
    [/Only the Super Admin/i, 'تەنها Super Admin دەتوانێت ئەم گۆڕانکارییە بکات.'],
    [/Customer not found/i, 'کڕیارەکە نەدۆزرایەوە؛ لیستەکە نوێ بکەرەوە.'],
    [/Choose the contact fields/i, 'خانەکانی پەیوەندی دیاری نەکراون.'],
  ];
  const superAdminError = (error) => { const message = errorText(error); const hit = SUPER_ADMIN_ERRORS.find(([pattern]) => pattern.test(message)); return hit ? hit[1] : message; };

  const STAFF_VERIFY_URL = `${SUPABASE_URL}/functions/v1/staff-auth-verify`;
  function verificationUnavailable(retry = false) {
    return Object.assign(new Error('پشکنینی هەژمار کاتێکی تر دەوێت. پەیوەندیی ئینتەرنێت بپشکنە و دووبارە هەوڵ بدە.'), {
      code: 'VERIFY_TEMPORARY', retry
    });
  }

  async function identify(session) {
    if (!session?.access_token || !session?.user?.id) {
      throw new Error('Session ـی هەژمار بەردەست نییە.');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(STAFF_VERIFY_URL, {
        method: 'GET',
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${session.access_token}`,
          Accept: 'application/json',
        },
        cache: 'no-store',
        signal: controller.signal,
      }).catch(error => {
        if (error?.name === 'AbortError' || error instanceof TypeError) throw verificationUnavailable(!controller.signal.aborted);
        throw error;
      });
      if (response.status === 408 || response.status === 429 || response.status >= 500) {
        throw verificationUnavailable(response.status !== 429 && !response.headers.has('Retry-After'));
      }
      const payload = await response.json().catch(() => {
        if (response.ok) throw verificationUnavailable(!controller.signal.aborted);
        return {};
      });
      if (!response.ok || payload?.authorized !== true || !payload?.staff?.id) {
        if (response.status === 401) throw new Error('Session ـی هەژمار پشتڕاست نەکراوەتەوە. تکایە دووبارە بچۆ ژوورەوە.');
        if (response.status === 403 && payload.code === 'mfa_required') {
          throw Object.assign(new Error('MFA_REQUIRED'), { code:'MFA_REQUIRED' });
        }
        if (response.status === 403) throw new Error('ئەم هەژمارە مافی چوونەژوورەوەی Staff OS ـی نییە یان چالاک نییە.');
        throw new Error(payload?.error || payload?.message || 'پشکنینی دەستگەیشتنی Staff سەرکەوتوو نەبوو.');
      }
      const me = payload.staff;
      if (String(me.id) !== String(session.user.id) || me.is_active !== true) {
        throw new Error('هەژماری Staff پشتڕاست نەکرایەوە. تکایە پەیوەندی بە بەڕێوەبەرەوە بکە.');
      }
      return me;
    } finally {
      clearTimeout(timer);
    }
  }

  async function useStaffSession(session) {
    const restoring = !state.loginAttempted && !state.staff;
    const me = await identify(session);
    // A delayed restore must never replace an account the user just chose.
    if (restoring && state.loginAttempted) return;
    state.session = session;
    state.staff = me;
    window.gcStaffIdentity = {
      id: me.id,
      email: session.user.email || me.email || '',
      role: me.role,
      branch: me.branch || 'all',
      fullName: me.full_name || '',
    };
  }

  async function canResumeStaff() {
    const actor = state.staff;
    const { data, error } = await getSessionSafely();
    const session = data?.session;
    if (error || !actor || session?.user?.id !== actor.id || session.access_token !== state.session?.access_token) return false;
    // Recheck with the server without replacing the actor held by open views.
    const current = await identify(session);
    return state.staff === actor && current.role === actor.role && current.branch === actor.branch;
  }

  async function handleLogin(email, password) {
    const { data, error } = await state.client.auth.signInWithPassword({ email, password });
    if (error) throw error;
    state.session = data.session;
    try {
      await useStaffSession(state.session);
    } catch (error) {
      if (error?.code === 'MFA_REQUIRED') {
        state.staff = null;
        window.gcStaffIdentity = null;
        renderLogin(true);
        throw error;
      }
      // Do not leave a non-staff Auth session active in the Staff OS browser context.
      try { await state.client.auth.signOut({ scope: 'local' }); } catch {}
      state.session = null;
      state.staff = null;
      throw error;
    }
    const aal = await state.client.auth.mfa.getAuthenticatorAssuranceLevel().catch(() => ({ data:null }));
    if (aal.data?.nextLevel === 'aal2' && aal.data.currentLevel !== 'aal2') {
      renderLogin(true);
      throw Object.assign(new Error('MFA_REQUIRED'), { code:'MFA_REQUIRED' });
    }
    renderApp(aal.data);
    await loadTab(requestedStaffTab());
  }

  function showVerificationRetry() {
    const msg = document.getElementById('loginMsg');
    const form = msg?.closest('form');
    if (!form || state.loginAttempted) return;
    const card = form.closest('.login-card');
    const typing = form.querySelector('input:focus') || [...form.querySelectorAll('input')].some(field => field.value);
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.id = 'retryStaffSession';
    retry.textContent = uiText('↻ دووبارە هەوڵدان');
    const alternate = document.createElement('button');
    alternate.type = 'button';
    alternate.id = 'useStaffLogin';
    alternate.textContent = uiText('چوونەژوورەوە بە هەژمارێکی تر');
    alternate.onclick = () => renderLogin(false);
    // Retry in this document, even when the connection cannot reload the site.
    retry.onclick = async () => {
      if (retry.disabled || state.loginAttempted) return;
      retry.disabled = alternate.disabled = true;
      retry.setAttribute('aria-busy', 'true');
      try {
        const handled = await verifyStoredSession();
        if (!handled && !state.loginAttempted) renderLogin(false);
      } catch {
        if (msg.isConnected) showVerificationRetry();
      } finally {
        retry.disabled = alternate.disabled = false;
        retry.removeAttribute('aria-busy');
      }
    };
    // Do not cover an account switch already in progress on a slow connection.
    card.classList.toggle('gc-session-retry', !typing);
    msg.setAttribute('role', 'status');
    msg.replaceChildren(uiText('زانیاریی چوونەژوورەوەت پارێزراوە. پەیوەندیی ئینتەرنێت بپشکنە و دووبارە هەوڵ بدە.'), retry);
    if (!typing) msg.append(alternate);
  }

  async function verifyStoredSession() {
    const { data, error } = await getBootSession();
    if (error) throw error;
    if (state.loginAttempted || !data?.session) return false;
    try {
      // A brief network interruption during a Back navigation is not a revocation.
      // Retry only the read-only verification, never credentials or MFA codes.
      try {
        await useStaffSession(data.session);
      } catch (check) {
        if (check?.code !== 'VERIFY_TEMPORARY' || !check.retry || navigator.onLine === false || state.loginAttempted) throw check;
        await new Promise(resolve => setTimeout(resolve, 400));
        if (state.loginAttempted) return false;
        await useStaffSession(data.session);
      }
    } catch (error) {
      if (error?.code === 'VERIFY_TEMPORARY' && !state.loginAttempted) {
        // Keep the stored session but leave the console locked until verified.
        showVerificationRetry();
        return true;
      }
      if (error?.code === 'MFA_REQUIRED' && !state.loginAttempted) {
        state.session = data.session;
        state.staff = null;
        window.gcStaffIdentity = null;
        renderLogin(true);
        return true;
      }
      // A stale session must not block the visible login form while sign-out waits on the network.
      if (!state.loginAttempted) {
        state.session = null;
        try { void state.client.auth.signOut({ scope: 'local' }).catch(() => {}); } catch {}
      }
      return false;
    }
    if (state.loginAttempted) return false;
    const aal = await state.client.auth.mfa.getAuthenticatorAssuranceLevel().catch(() => ({ data:null }));
    if (state.loginAttempted) return false;
    if (aal.data?.nextLevel === 'aal2' && aal.data.currentLevel !== 'aal2') { renderLogin(true); return true; }
    renderApp(aal.data);
    try {
      await loadTab(requestedStaffTab());
    } catch (loadError) {
      // Authentication is already valid. A dashboard-data failure must never
      // send a verified staff member back to the login screen.
      toast('چوونەژوورەوە سەرکەوتوو بوو، بەڵام بارکردنی داتای داشبۆرد سەرکەوتوو نەبوو: ' + errorText(loadError), 'bad');
    }
    return true;
  }

  function shellHTML() {
    const icon = (path) => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + path + '"></path></svg>';
    const icons = {
      overview: icon('M4 10.5 12 4l8 6.5V20H4z'),
      shipments: icon('M3 7h18v13H3zM7 7V4h10v3M7 12h10M7 16h6'),
      loads: icon('M2 16V7h11v9M13 10h4l4 3.5V16h-8M6.5 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4M17.5 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4'),
      manifest: icon('M6 3h9l3 3v15H6zM9 9h6M9 13h6M9 17h4M15 3v3h3'),
      alerts: icon('M12 3 21 20H3zM12 9v5M12 17h.01'),
      customers: icon('M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M9.5 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M17 3.5a4 4 0 0 1 0 7.5'),
      pricing: icon('M6 3h9l3 3v15H6zM9 8h6M9 12h6M9 16h4'),
      warehouses: icon('M3 10h18v10H3zM5 10 12 4l7 6M7 13h3v7H7M14 13h3v7h-3'),
      finance: icon('M4 19V9M10 19V5M16 19v-7M22 19H2'),
      'excel-review': icon('M5 4h14v16H5zM8 8h8M8 12h8M8 16h5'),
      analytics: icon('M4 19V5M4 19h16M8 16v-4M12 16V8M16 16v-7M20 16v-3'),
      'staff-chat': icon('M7 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6M2 20c.3-3 2-5 5-5s4.7 2 5 5M16 10a3 3 0 1 0 0-6M16 14c3.5 0 5 2 5 5'),
      'customer-chat': icon('M4 4h16v13h-9l-4 3v-3H4zM8 8h8M8 12h5'),
      requests: icon('M5 4h14v16H5zM8 8h8M8 12h8M8 16h5'),
      activity: icon('M6 4h12M6 8h12M6 12h8M6 16h10'),
      settings: icon('M12 3l1.6 2.8 3.2.5-.8 3.1 2.1 2.3-2.1 2.3.8 3.1-3.2.5L12 21l-1.6-2.8-3.2-.5.8-3.1-2.1-2.3L8 10.1 7.2 7l3.2-.5zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6')
    };
    const placeTabs = (prefix, word) => Object.entries(PLACE_TABS).map(([place, name]) => [prefix + place, word + name, '']);
    const items = [
      ['overview','داشبۆرد',''],['shipments','بارەکان',''],['manifest','مانیفێست',''],...placeTabs('loads-', 'بارەکانی '),['alerts','ئاگادارییەکان','alertsBadge'],['customers','کڕیاران',''],
      ['pricing','نرخەکان',''],['warehouses','کۆگا',''],...placeTabs('wh-', 'کۆگای '),...(canViewFinance() ? [['finance','دارایی',''],['excel-review','Excel · پشکنین','']] : []),['analytics','شیکاری',''],['staff-chat','چاتی ستاف','staffChatBadge'],
      ['customer-chat','چاتی کڕیار','customerChatBadge'],['requests','داواکاری و پرسیارەکان','requestBadge'],...(canViewAudit() ? [['activity','تۆماری کردارەکان','']] : []),['settings','ڕێکخستنەکان','']
    ];
    const home = 'wh-' + homePlace();
    const navIcon = (id) => icons[id] || (id.startsWith('loads-') ? icons.loads : id.startsWith('wh-') ? icons.warehouses : '');
    const navButtons = items.map(([id,label,badge]) =>
      '<button class="nav-btn '+(state.tab===id?'active':'')+'" data-tab="'+id+'"'+(id===home?' data-home-wh="1"':'')+'><span class="nav-icon">'+navIcon(id)+'</span><span>'+label+'</span>'+(badge?'<em class="nav-badge '+(badge==='alertsBadge'?'hidden':'')+'" id="'+badge+'">0</em>':'')+'</button>'
    ).join('');
    return '<div class="gc-shell"><aside class="gc-side"><div class="brand"><div class="brand-row"><div class="brand-logo has-mark"><img src="/brand-logo-192.png" alt="Globall Cloud" width="46" height="46" decoding="async"></div><div><b>Globall Cloud</b><small>کۆنسۆڵی ستاف</small></div></div></div><nav class="nav" aria-label="بەشەکانی کۆنسۆڵ">'+navButtons+'</nav><div class="side-foot"><strong id="sideName">'+esc(state.staff?.full_name || 'ستاف')+'</strong><span id="sideRole" class="role-pill">'+esc(roleLabel(state.staff?.role))+' · '+esc(state.staff?.branch || 'هەموو لقەکان')+'</span><div style="margin-top:8px">چوونەژوورەوە: <span style="color:var(--mint)">پارێزراو</span><br>کردارەکان: <span style="color:var(--cyan2)">تۆمار دەکرێن</span></div><button class="btn" id="logoutBtn" style="width:100%;margin-top:8px">چوونەدەرەوە</button></div></aside><main class="gc-main"><header class="topbar"><div class="top-title"><strong id="pageTitle">کۆنسۆڵی ستاف</strong><span id="pageSub">کۆنترۆڵی یەکگرتووی کارەکان و کڕیاران.</span></div><div class="top-actions"><span data-language-slot></span><span class="status" id="systemStatus">سێرڤەر · پشکنین…</span><a class="btn gc-customer-console-link" href="/#auth" target="_blank" rel="noopener noreferrer" aria-label="کردنەوەی کۆنسۆڵی کڕیار"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0M16 11a3 3 0 1 0 0-6M17 14a5 5 0 0 1 4 6"/></svg><span>کۆنسۆڵی کڕیار</span></a><button class="btn" id="refreshBtn" aria-label="نوێکردنەوەی داتا" title="نوێکردنەوەی داتا">↻ نوێکردنەوە</button></div></header><section class="view" id="view"></section></main></div>';
  }

  // Sign-in, the first tab and the owner badge all start together. Share
  // only a public, short-lived health result, never session or staff data.
  let healthCheck = null;
  function staffReadiness() {
    const now = Date.now();
    if (healthCheck && now < healthCheck.until) return healthCheck.result;
    const check = { until: now + 8000 };
    check.result = fetch('/api/ready?ui=staff', {
      cache: 'no-store', headers: { 'Accept':'application/json' },
      ...(globalThis.AbortSignal?.timeout ? { signal:AbortSignal.timeout(7500) } : {}),
    }).then(async response => {
      const body = await response.json().catch(() => ({}));
      const ok = response.ok && body?.ok === true && body.status === 'ready';
      check.until = Date.now() + (ok ? 4000 : 750);
      return Object.freeze({ ok, status: ok ? 'ready' : body?.status === 'degraded' ? 'degraded' : 'error' });
    }).catch(error => {
      if (healthCheck === check) healthCheck = null;
      throw error;
    });
    healthCheck = check;
    return check.result;
  }
  window.gcStaffReadiness = staffReadiness;
  for (const event of ['online','offline','pageshow']) {
    window.addEventListener?.(event, e => { if (event !== 'pageshow' || e.persisted) healthCheck = null; });
  }

  async function refreshRuntimeHealth() {
    const el = document.getElementById('systemStatus');
    if (!el) return;
    try {
      const body = await staffReadiness();
      if (!el.isConnected) return;
      if (body.ok) {
        el.textContent = 'سێرڤەر · ئامادەیە';
        el.dataset.health = 'ready';
      } else {
        el.textContent = body.status === 'degraded' ? 'سێرڤەر · کێشەی هەیە' : 'سێرڤەر · هەڵە';
        el.dataset.health = body.status || 'error';
      }
    } catch {
      el.textContent = 'سێرڤەر · پەیوەندی نییە';
      el.dataset.health = 'offline';
    }
  }

  function renderSurface(html) {
    const root = document.getElementById('app');
    if (root) {
      // Legacy auth bridges may leave the shared container hidden while V5
      // is booting. V5 owns this container, so reset that state on render.
      root.classList.remove('hidden');
      root.removeAttribute('aria-hidden');
      root.innerHTML = html;
    }
    else document.body.innerHTML = html;
  }

  function clearStaffLoginOverlays() {
    document.documentElement?.classList.add('gc-staff-login-active');
    document.body?.classList.add('gc-staff-login-active');
    document.body?.classList.remove('gc-staff-mobile-dock-active','gc-staff-mobile-drawer-open','gc-staff-mobile-menu-open');

    // Close mobile overlay layers but preserve the dock and its five buttons.
    const mobileBackdrop = document.querySelector('#gcStaffMobileBackdrop,.gc-staff-mobile-backdrop');
    mobileBackdrop?.classList.remove('open');
    mobileBackdrop?.setAttribute('aria-hidden','true');

    const mobileDrawer = document.querySelector('#gcStaffMobileDrawer,.gc-staff-mobile-drawer');
    if (mobileDrawer) {
      mobileDrawer.classList.remove('open');
      mobileDrawer.hidden = true;
      mobileDrawer.setAttribute('aria-hidden','true');
    }

    const mobileDock = document.querySelector('#gcStaffMobileDock,.gc-staff-mobile-dock');
    if (mobileDock) mobileDock.hidden = true;

    const mobileMenu = document.querySelector('#gcStaffMobileMenuButton,.gc-staff-mobile-menu-button');
    if (mobileMenu) {
      mobileMenu.hidden = true;
      mobileMenu.setAttribute('aria-expanded','false');
    }

    const aiPanel = document.querySelector('#gcStaffAiPanel,.gc-staff-ai-overlay');
    if (aiPanel) {
      aiPanel.classList.remove('open','visible');
      aiPanel.hidden = true;
      aiPanel.setAttribute('aria-hidden','true');
    }

    // Remove only transient modal nodes; retain persistent mobile navigation.
    for (const selector of ['#gcModal','.modal-backdrop','.gc-mobile-backdrop','.gc-mobile-drawer-backdrop']) {
      document.querySelectorAll(selector).forEach((node) => node.remove());
    }

    let guard = document.getElementById('gcStaffLoginTouchGuardRuntime');
    if (!guard) {
      guard = document.createElement('style');
      guard.id = 'gcStaffLoginTouchGuardRuntime';
    }
    guard.textContent = `
      html.gc-staff-login-active { overflow-x:hidden!important; overflow-y:auto!important; }
      html.gc-staff-login-active body.gc-staff-login-active {
        position:relative!important; isolation:isolate!important;
        height:auto!important; min-height:100svh!important;
        overflow-x:hidden!important; overflow-y:auto!important;
        overscroll-behavior-y:auto!important;
      }
      html.gc-staff-login-active body.gc-staff-login-active #app {
        display:block!important; position:relative!important;
        z-index:2147483000!important; isolation:isolate!important;
        width:100%!important; height:auto!important; min-height:100svh!important;
        max-height:none!important; overflow:visible!important;
        transform:none!important; filter:none!important; pointer-events:auto!important;
      }
      html.gc-staff-login-active body.gc-staff-login-active #app > main.login {
        display:grid!important; position:relative!important;
        z-index:2147483001!important; isolation:isolate!important;
        height:auto!important; min-height:100svh!important; max-height:none!important;
        overflow:visible!important; pointer-events:auto!important;
      }
      html.gc-staff-login-active body.gc-staff-login-active #app > main.login .login-card {
        position:relative!important; z-index:1!important;
        overflow:visible!important; pointer-events:auto!important;
        transform:none!important; filter:none!important;
      }
      html.gc-staff-login-active body.gc-staff-login-active #app > main.login .login-card::before,
      html.gc-staff-login-active body.gc-staff-login-active #app > main.login .login-card::after,
      html.gc-staff-login-active body.gc-staff-login-active #app > main.login::before,
      html.gc-staff-login-active body.gc-staff-login-active #app > main.login::after { pointer-events:none!important; }
      html.gc-staff-login-active body.gc-staff-login-active #app > main.login :is(#loginForm,#loginFields,.form-field,label,input,button,.login-msg) {
        position:relative!important; z-index:2147483002!important; pointer-events:auto!important;
      }
      html.gc-staff-login-active body.gc-staff-login-active #app > main.login input {
        display:block!important; font-size:16px!important; line-height:1.5!important;
        -webkit-user-select:text!important; user-select:text!important; -webkit-touch-callout:default!important;
        touch-action:auto!important; caret-color:#087f95!important;
      }
      html.gc-staff-login-active body.gc-staff-login-active #app > main.login button {
        touch-action:manipulation!important; -webkit-tap-highlight-color:transparent!important;
      }
      html.gc-staff-login-active body.gc-staff-login-active :is(
        #gcStaffMobileBackdrop,.gc-staff-mobile-backdrop,#gcStaffMobileDrawer,.gc-staff-mobile-drawer,
        #gcStaffMobileDock,.gc-staff-mobile-dock,#gcStaffMobileMenuButton,.gc-staff-mobile-menu-button,
        #gcStaffAiButton,#gcStaffAiPanel,.gc-staff-ai-overlay
      ) { display:none!important; visibility:hidden!important; opacity:0!important; pointer-events:none!important; z-index:-1!important; }
    `;
    (document.head || document.documentElement).appendChild(guard);
  }

  function renderApp(assurance) {
    // Only request a saved locale after any required second factor.
    readFinanceLanguage();
    document.documentElement?.classList.remove('gc-staff-login-active');
    document.body?.classList.remove('gc-staff-login-active');
    document.title = 'Globall Cloud — Staff OS V5';
    renderSurface(shellHTML());
    watchStaffBell();
    bindShell();
    // A personal shortcut only. Never infer missing protection from a failed
    // lookup, require enrollment for access, or fetch another person's status.
    if (assurance?.currentLevel === 'aal1' && assurance.nextLevel === 'aal1') {
      const offer = document.createElement('aside');
      offer.id = 'staffSecurityOffer';
      offer.hidden = true;
      offer.innerHTML = '<button type="button" id="setupOwnMfa"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 4.5 6v5c0 4.6 3 8 7.5 10 4.5-2 7.5-5.4 7.5-10V6L12 3Z"/><path d="m9 12 2 2 4-5"/></svg><span>چالاککردنی 2FA بۆ هەژمارەکەم</span></button><button type="button" data-skip-mfa>ئێستا نا</button>';
      document.getElementById('view').before(offer);
      bindAccountSecurity(offer.querySelector('#setupOwnMfa'),'overview');
      offer.querySelector('[data-skip-mfa]').onclick = () => offer.remove();
    }
    // This script loads async and account-navigation.js is deferred, so sign-in can finish first.
    // Deferred files have all run by DOMContentLoaded.
    if (window.gcAccountNavigation) window.gcAccountNavigation(canResumeStaff);
    else document.addEventListener('DOMContentLoaded', () => window.gcAccountNavigation?.(canResumeStaff), { once:true });
    window.dispatchEvent?.(new CustomEvent('gc:staff-verified'));
    void refreshRuntimeHealth();
  }

  function renderLogin(mfa=false, message='') {
    stopStaffBell?.();
    clearStaffLoginOverlays();
    document.title = `${mfa ? 'پشتڕاستکردنەوەی 2FA' : 'چوونەژوورەوە'} — Globall Cloud Staff`;
    renderSurface(`<main class="login"><section class="login-card"><span data-language-slot></span><div class="login-title"><div class="brand-logo has-mark"><img src="/brand-logo-192.png" alt="Globall Cloud" width="46" height="46" decoding="async"></div><div><b>Globall Cloud</b><div class="eyebrow">چوونەژوورەوەی پارێزراو</div></div></div><h1>${mfa?'پشتڕاستکردنەوەی 2FA':'کۆنسۆڵی ستاف'}</h1><p>${mfa?'کۆدی 6 ژمارەیی ئەپی پشتڕاستکردنەوە بنووسە.':'چوونەژوورەوە بۆ سیستەمی کارگێڕی و کارەکان.'}</p>${mfa?'':'<div class="login-hint">ئیمەیلی نموونەی خانەکە تەنها بۆ ڕێنماییە؛ ئیمەیلی هەژماری چالاکی ستافی خۆت بنووسە.</div>'}<form id="loginForm" style="margin-top:16px" novalidate><div id="loginFields" class="${mfa?'hidden':''}"><div class="form-field"><label for="loginEmail">ئیمەیل</label><input class="field" id="loginEmail" name="email" type="email" inputmode="email" dir="ltr" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="next" autocomplete="username" required placeholder="email@example.com"></div><div class="form-field" style="margin-top:9px"><label for="loginPassword">وشەی نهێنی</label><input class="field" id="loginPassword" name="password" type="password" dir="ltr" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="go" autocomplete="current-password" required placeholder="••••••••"></div></div>${mfa?'<div class="form-field"><label for="mfaCode">کۆدی 2FA</label><input class="field" id="mfaCode" name="mfa_code" type="text" inputmode="numeric" dir="ltr" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="go" maxlength="6" autocomplete="one-time-code" placeholder="000000" style="text-align:center;letter-spacing:6px;font:900 20px var(--mono)"></div>':' '}<div class="login-msg" id="loginMsg">${esc(message)}</div><button class="btn primary" id="loginBtn" type="submit">${mfa?'پشتڕاستکردنەوەی 2FA':'چوونەژوورەوە'}</button></form>${mfa?'<button type="button" class="btn" style="margin-top:12px;width:100%" id="changeAccount">چوونەژوورەوە بە هەژمارێکی تر</button>':''}<div class="login-security-note">Globall Cloud · چوونەژوورەوەی پارێزراو بۆ ستاف</div></section></main>`);
    const form = document.getElementById('loginForm');
    if (!form) return;

    document.getElementById('changeAccount')?.addEventListener('click', async function () {
      if (document.getElementById('loginBtn')?.disabled) return;
      this.disabled = true;
      document.getElementById('loginBtn').disabled = true;
      try { await state.client.auth.signOut({scope:'local'}); } catch {}
      state.session = state.staff = window.gcStaffIdentity = null;
      state.loginAttempted = false;
      renderLogin(false);
    });
    // iOS/in-app browsers can inherit user-select:none from a host shell.
    // Make the login surface and its editable controls explicitly writable.
    const loginSurfaces = [
      document.getElementById('app'),
      form.closest('main.login'),
      form.closest('.login-card'),
      form,
      form.querySelector('#loginFields'),
    ].filter(Boolean);
    for (const surface of loginSurfaces) {
      surface.style.setProperty('-webkit-user-select', 'text', 'important');
      surface.style.setProperty('user-select', 'text', 'important');
      surface.style.setProperty('pointer-events', 'auto', 'important');
      surface.style.setProperty('position', 'relative', 'important');
      surface.style.setProperty('z-index', '2', 'important');
    }
    for (const input of form.querySelectorAll('input')) {
      input.disabled = false;
      input.readOnly = false;
      input.style.setProperty('-webkit-user-select', 'text', 'important');
      input.style.setProperty('user-select', 'text', 'important');
      input.style.setProperty('pointer-events', 'auto', 'important');
      input.style.setProperty('touch-action', 'auto', 'important');
      input.style.setProperty('font-size', '16px', 'important');
      input.style.setProperty('-webkit-appearance', 'none', 'important');
      input.style.setProperty('appearance', 'none', 'important');
      input.style.setProperty('background', '#ffffff', 'important');
      input.style.setProperty('color', '#10283c', 'important');
      input.style.setProperty('caret-color', '#0a8f9d', 'important');
      input.style.setProperty('position', 'relative', 'important');
      input.style.setProperty('z-index', '3', 'important');
    }

    form.onsubmit = async (e) => {
      e.preventDefault();
      const msg = document.getElementById('loginMsg');
      const btn = document.getElementById('loginBtn');
      if (!msg || !btn) return;
      msg.textContent = '';
      if (!mfa) {
        const emailInput = document.getElementById('loginEmail');
        const passwordInput = document.getElementById('loginPassword');
        const email = String(emailInput?.value || '').trim().toLowerCase();
        const password = String(passwordInput?.value || '');
        if (!email) { msg.textContent = 'تکایە ئیمەیلی هەژماری ستافەکەت بنووسە.'; emailInput?.focus(); return; }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { msg.textContent = 'فۆرماتی ئیمەیل دروست نییە.'; emailInput?.focus(); return; }
        if (!password) { msg.textContent = 'تکایە وشەی نهێنی بنووسە.'; passwordInput?.focus(); return; }
        state.loginAttempted = true;
        btn.disabled = true;
        btn.textContent = 'پەیوەندی بە سیستەمەوە…';
        msg.textContent = 'چوونەژوورەوە پشکنین دەکرێت…';
        try {
          await handleLogin(email, password);
        } catch (err) {
          if (err?.code !== 'MFA_REQUIRED') {
            const raw = String(err?.message || '');
            if (/invalid login credentials/i.test(raw)) msg.textContent = 'ئیمەیل یان وشەی نهێنی هەڵەیە. دڵنیابە لەوەی ئیمەیلی هەژماری Staff ـەکەت بەکاردەهێنیت.';
            else if (/email not confirmed/i.test(raw)) msg.textContent = 'ئیمەیلی هەژمارەکەت پشتڕاست نەکراوەتەوە؛ پەیوەندی بە بەڕێوەبەری سیستەمەوە بکە.';
            else if (/too many requests|rate limit/i.test(raw)) msg.textContent = 'هەوڵی زۆر دراوە؛ چەند خولەک چاوەڕێ بکە و دووبارە هەوڵ بدە.';
            else if (/failed to fetch|network|load failed/i.test(raw)) msg.textContent = 'پەیوەندی ئینتەرنێت یان Supabase کێشەی هەیە. ئینتەرنێتەکەت بپشکنە و دووبارە هەوڵ بدە.';
            else msg.textContent = raw || 'چوونەژوورەوە سەرکەوتوو نەبوو.';
            if (/invalid login credentials|too many requests|rate limit/i.test(raw)) {
              const warning=window.gcRejectedSignIn?.();
              if(warning)msg.textContent=warning;
            }
          }
        } finally {
          btn.disabled = false;
          btn.textContent = 'چوونەژوورەوە';
        }
        return;
      }

      state.loginAttempted = true;
      btn.disabled = true;
      msg.textContent = 'کۆدی 2FA پشکنین دەکرێت…';
      try {
        const field = document.getElementById('mfaCode');
        const code = text(field?.value).replace(/[٠-٩۰-۹]/g,d=>String(d.codePointAt(0)&15));
        if (field) field.value = '';
        if (!/^\d{6}$/.test(code)) throw new Error('کۆدی 6 ژمارەیی بنووسە');
        const factors = await state.client.auth.mfa.listFactors();
        const factor = factors.data?.totp?.find(x => x.status === 'verified');
        if (!factor) throw new Error('2FA factor نەدۆزرایەوە');
        const challenge = await state.client.auth.mfa.challenge({ factorId: factor.id });
        if (challenge.error) throw challenge.error;
        const verified = await state.client.auth.mfa.verify({ factorId: factor.id, challengeId: challenge.data.id, code });
        if (verified.error) throw verified.error;
        const { data } = await getSessionSafely();
        state.session = data.session;
        await useStaffSession(state.session);
        renderApp();
        await loadTab(requestedStaffTab());
      } catch (err) {
        const local = ['کۆدی 6 ژمارەیی بنووسە','2FA factor نەدۆزرایەوە'].includes(err?.message);
        msg.textContent = uiText(local ? err.message : 'پشتڕاستکردنەوەی 2FA سەرکەوتوو نەبوو.');
        if (!local && (err?.status===400 || err?.status===422 || err?.status===429)) {
          const warning=window.gcRejectedSignIn?.();
          if(warning)msg.textContent=warning;
        }
        document.getElementById('mfaCode')?.focus();
      } finally { btn.disabled = false; }
    };
  }

  let staffTabClickDelegationInstalled = false;
  let activeTabLoadId = 0;

  // Cargo and warehouses are one tab per place: China, Dubai, USA and the Erbil hub.
  const PLACE_TABS = { china:'چین', dubai:'دوبەی', usa:'ئەمریکا', erbil:'هەولێر' };
  const CARGO_SECTION_TABS = new Set(['shipments','warehouses','manifest','loads-china','loads-dubai','loads-usa','loads-erbil','wh-china','wh-dubai','wh-usa','wh-erbil']);
  // The place a staff member works at, so the old Cargo/Warehouse links open their own tab.
  function homePlace() {
    const role = String(state.staff?.role || '').toLowerCase();
    const fixed = { warehouse_uae:'dubai', warehouse_china:'china', warehouse_erbil:'erbil', driver:'erbil', delivery:'erbil' }[role];
    if (fixed) return fixed;
    const branch = String(state.staff?.branch || '').normalize('NFKC').trim().toLowerCase();
    if (/dubai|uae|دوبەی/.test(branch)) return 'dubai';
    if (/china|چین/.test(branch)) return 'china';
    if (/usa|america|ئەمریکا/.test(branch)) return 'usa';
    if (/erbil|hawler|هەولێر/.test(branch)) return 'erbil';
    return 'dubai';
  }
  // «loads» keeps its legacy region; «warehouses» now opens the four-place chooser.
  function resolveTab(tab) {
    const remembered = (key) => { try { return localStorage.getItem(key) || ''; } catch { return ''; } };
    if (tab === 'loads') {
      const origin = remembered('gcLoadsOrigin');
      return 'loads-' + (['china','dubai','usa'].includes(origin) ? origin : (homePlace() === 'erbil' ? 'erbil' : homePlace()));
    }
    if (tab === 'warehouses') return 'warehouses';
    return tab;
  }
  // Open one warehouse on its GC receipt records (used by the Dubai receipt alerts).
  function openWarehouseReceipts(place) {
    try { sessionStorage.setItem('gcSections:wh:' + place, 'receipts'); } catch { /* private mode */ }
    return loadTab('wh-' + place);
  }

  function bindShell() {
    // Use one capture-phase delegate for navigation. The shell is re-rendered
    // after login and mobile navigation proxies click the sidebar buttons; this
    // keeps tab changes reliable without stacking duplicate handlers.
    if (!staffTabClickDelegationInstalled) {
      document.addEventListener('click', (event) => {
        const button = event.target?.closest?.('#app .gc-side .nav-btn[data-tab]');
        if (!button || button.disabled) return;
        // The land-manifest module owns its own stateful capture handler.
        if (button.dataset.tab === 'land-manifests') return;
        event.preventDefault();
        event.stopPropagation();
        void loadTab(button.dataset.tab);
      }, true);
      staffTabClickDelegationInstalled = true;
    }
    document.getElementById('logoutBtn')?.addEventListener('click', async () => {
      try {
        const { error } = await state.client.auth.signOut();
        if (error) throw error;
        state.session=null; state.staff=null; window.gcStaffIdentity=null; state.loginAttempted=false;
        stopStaffBell?.();
        renderSurface('');
        // Clear the V5 handoff URL after logout so the edge middleware routes
        // the next visit back through the isolated secure login page.
        location.replace('/staff');
      } catch (error) {
        toast(errorText(error, 'چوونەدەرەوە سەرکەوتوو نەبوو'), 'bad');
      }
    });
    document.getElementById('refreshBtn')?.addEventListener('click', () => loadTab(state.tab, true));
    updateBadges();
  }

  function mountRequestSwitch(view, tab) {
    if (!['requests','alerts'].includes(tab) || view.querySelector('.gc-request-switch')) return;
    const switcher = document.createElement('nav');
    switcher.className = 'gc-request-switch';
    switcher.setAttribute('aria-label','داواکاری و ئاگاداری');
    for (const [target,label] of [['requests','داواکارییەکان'],['alerts','ئاگادارییەکان']]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn' + (target === tab ? ' primary' : '');
      button.textContent = label;
      if (target === tab) button.setAttribute('aria-current','page');
      button.onclick = () => { if (target !== tab) void loadTab(target); };
      switcher.append(button);
    }
    view.prepend(switcher);
  }

  async function loadTab(tab, force=false) {
    tab = resolveTab(tab);
    const loadId = ++activeTabLoadId;
    if ((tab === 'finance' || tab === 'excel-review') && !canViewFinance()) {
      const view = document.getElementById('view');
      const title = document.getElementById('pageTitle');
      const subtitle = document.getElementById('pageSub');
      if (title) title.textContent = 'دەستگەیشتن سنووردارە';
      if (subtitle) subtitle.textContent = 'بەشی دارایی و پشکنینی Excel تەنها بۆ ڕۆڵە ڕێگەپێدراوەکانی دارایییە.';
      if (view) view.innerHTML = '<div class="empty" role="alert"><strong>ڕێگەپێدراو نییە</strong><div style="margin-top:6px">ئەم بەشە و داتای دارایی تەنها بۆ بەڕێوەبەر و تیمی دارایی کراوەتەوە.</div></div>';
      return;
    }
    if (state.tab !== tab) {
      // Native fragments work with mobile Back/Forward and do not send
      // section names to the server. Deep links and history traversal already
      // identify the requested tab, so neither creates a duplicate entry.
      if (state.staff && STAFF_NAV_TABS.has(tab) && tab !== requestedStaffTab()) location.hash = tab;
      window.scrollTo?.(0,0);
    }
    state.tab = tab;
    const offer = document.getElementById('staffSecurityOffer');
    if (offer) offer.hidden = tab !== 'overview' || offer.hasAttribute('data-enrolled');
    document.querySelectorAll('.gc-side [data-tab]').forEach(x => {
      const selected=x.dataset.tab===tab;
      x.classList.toggle('active',selected);
      if (selected) x.setAttribute('aria-current','page');
      else x.removeAttribute('aria-current');
    });
    const titles = {overview:['داشبۆرد','وێنەی گشتی لە دۆخی کارەکان و پارە'],shipments:['بارەکان','دوبەی · چین · ئەمریکا · هەولێر'],loads:['بارەکان','باری وشکانی · ئاسمانی · دەریایی — دوبەی · چین · ئەمریکا ← هەولێر'],manifest:['مانیفێست','بارە نێردراوەکان — چین · دوبەی · ئەمریکا'],'loads-china':['بارەکانی چین','باری ئاسمانی و دەریایی — چین ← هەولێر'],'loads-dubai':['بارەکانی دوبەی','باری وشکانی، ئاسمانی و دەریایی — دوبەی ← هەولێر'],'loads-usa':['بارەکانی ئەمریکا','باری ئاسمانی — ئەمریکا ← هەولێر'],'loads-erbil':['بارەکانی هەولێر','بارە نێردراو و گەیشتووەکان · سکان · گەیاندن · حساب'],'wh-china':['کۆگای چین','ئەو کاڵایانەی لە کۆگای چینن و هێشتا نەنێردراون'],'wh-dubai':['کۆگای دوبەی','ئەو کاڵایانەی لە کۆگای دوبەین و هێشتا نەنێردراون'],'wh-usa':['کۆگای ئەمریکا','ئەو کاڵایانەی لە کۆگای ئەمریکان و هێشتا نەنێردراون'],'wh-erbil':['کۆگای هەولێر','ئەو کاڵایانەی لە هەولێرن و چاوەڕێی گەیاندنن'],alerts:['ئاگادارییەکان','ئاگادارییەکانی کار و سیستەم'],customers:['کڕیاران','کۆدی GC · هەژمار · باڵانس · مێژووی بارەکان'],pricing:['نرخەکان','لیستی نرخ · نرخی دراو · ژمێرەر'],warehouses:['کۆگاكان','چین · دوبەی · هەولێر · ئەمریکا'],finance:['دارایی','داهات · خەرجی · قەرز · قازانج'],analytics:['شیکاری','سەردانی ماڵپەڕ · کاری ڕێگاکان · نیشانە داراییەکان'], 'excel-review':['Excel · پشکنین','بارکردن · پشکنینی ڕیزەکان · پەسەندکردن · تۆماری کردار'], 'staff-chat':['چاتی ستاف','گفتوگۆی ناوخۆیی کارمەندان'], 'customer-chat':['چاتی کڕیار','وەڵامدانەوەی کڕیاران لە GC'],requests:['ئاگاداری / داواکاری','پرسیاری نرخ · هەژمار · پشتگیری'],activity:['تۆماری کردارەکان','کێ چی کرد و کەی'],settings:['ڕێکخستنەکان','پڕۆفایل · زمان · وشەی نهێنی']};
    document.title = `${titles[tab]?.[0] || tab} — Globall Cloud Staff`;
    document.getElementById('pageTitle').textContent = titles[tab]?.[0] || tab;
    document.getElementById('pageSub').textContent = titles[tab]?.[1] || '';
    const view = document.getElementById('view');
    view.dataset.gcView = tab;
    repaintFinance = null;
    redrawStaffAlerts = null;
    refreshOverviewAlerts = null;
    redrawSupport = null;
    if (tab !== 'customer-chat') linkedSupport = null;
    if (tab !== 'requests') focusQuoteId = '';
    redrawDirectory = null;
    directory = null;
    directoryRead = null;
    financeHead();
    view.innerHTML = tab === 'finance' ? `<div class="empty" role="status">${ft('loading')}</div>` :
      `<div class="empty">لە بارکردنی ${esc(titles[tab]?.[0] || tab)}…</div>`;
    mountRequestSwitch(view, tab);
    const loadingWatchdog = setTimeout(() => {
      if (loadId !== activeTabLoadId || state.tab !== tab) return;
      if (tab === 'finance') return financeProblem(view,true);
      view.innerHTML = `<div class="empty"><strong style="color:var(--red)">بارکردنی ${esc(titles[tab]?.[0] || tab)} زۆر درێژ بوو</strong><div style="margin-top:5px">سێرڤەر وەڵامی نەدایەوە. دووبارە هەوڵ بدەرەوە.</div><button class="btn" data-retry style="margin-top:10px">↻ دووبارە هەوڵدان</button></div>`;
      mountRequestSwitch(view, tab);
      view.querySelector('[data-retry]')?.addEventListener('click', () => loadTab(tab, true));
    }, 7000);
    try {
      await deadline((async () => {
        if (tab==='overview') await loadOverview(force);
        else if (CARGO_SECTION_TABS.has(tab)) await renderCargoSection(tab, force);
        else if (tab==='loads') await renderLoadsModule();
        else if (tab==='alerts') await renderAlerts();
        else if (tab==='customers') await renderCustomers();
        else if (tab==='pricing') await renderPricing();
        else if (tab==='warehouses') await renderWarehouses();
        else if (tab==='finance') await renderFinance();
        else if (tab==='analytics' || tab==='excel-review') {
          const key = tab === 'analytics' ? 'gcStaffTrafficRender' : 'gcStaffExcelRender';
          const until = Date.now() + 5000;
          while (!window[key] && !window.__gcStaffEnhancementsLoaded && Date.now() < until) {
            if (loadId !== activeTabLoadId) return;
            await new Promise(resolve => setTimeout(resolve, 80));
          }
          if (loadId !== activeTabLoadId) return;
          const render = window[key];
          if (typeof render !== 'function') throw new Error('فایلەکانی بەشەکە هێشتا ئامادە نین. دووبارە هەوڵ بدەرەوە.');
          await render(force);
        }
        else if (tab==='staff-chat') await renderStaffChat();
        else if (tab==='customer-chat') await renderCustomerChat();
        else if (tab==='requests') await renderRequests();
        else if (tab==='activity') await renderActivity();
        else if (tab==='settings') await renderSettings();
      })(), TAB_TIMEOUT_MS, 'بارکردنی ئەم بەشە زۆر درێژ بوو. دۆخی API یان پەیوەندیی ئینتەرنێت بپشکنە و دووبارە هەوڵ بدە.');
      if (loadId === activeTabLoadId) window.gcBusiness?.mount(view,tab);
      void refreshRuntimeHealth();
    } catch (err) {
      if (loadId !== activeTabLoadId) return;
      if (tab === 'finance') { financeProblem(view); void refreshRuntimeHealth(); return; }
      const message = errorText(err, 'Data service error');
      view.innerHTML = `<div class="empty"><strong style="color:var(--red)">ئەم بەشە بار نەبوو</strong><div style="margin-top:5px">${esc(message)}</div><button class="btn" data-retry style="margin-top:10px">↻ دووبارە هەوڵدان</button></div>`;
      mountRequestSwitch(view, tab);
      view.querySelector('[data-retry]')?.addEventListener('click', () => loadTab(tab, true));
      void refreshRuntimeHealth();
    } finally {
      clearTimeout(loadingWatchdog);
    }
    updateBadges();
  }


  // Stable navigation entry point for the mobile dock. Do not synthesize clicks
  // on the hidden desktop sidebar; invoke the same tab loader directly instead.
  const STAFF_NAV_TABS = new Set([
    'overview','shipments','loads','alerts','customers','pricing','warehouses','finance',
    'analytics','excel-review','staff-chat','customer-chat','requests','activity','settings',
    ...CARGO_SECTION_TABS
  ]);
  window.addEventListener('hashchange', () => {
    if (!state.staff || !document.getElementById('logoutBtn')) return;
    const tab = requestedStaffTab();
    if (tab !== state.tab) void loadTab(tab);
  });

  window.gcStaffLoadTab = (tab, force=false) => {
    const target = String(tab || '');
    if (!STAFF_NAV_TABS.has(target)) return Promise.resolve(false);
    return loadTab(target, force).then(() => true).catch((error) => {
      toast('بەشەکە نەکرایەوە: ' + errorText(error, 'هەڵەی نەناسراو'), 'bad');
      return false;
    });
  };

  // The async controller can get here before the two deferred cargo scripts.
  // Share a single recovery per missing file across the dashboard and tab changes.
  const cargoLoadsFile = {
    path: '/gc-staff-cargo-loads-20261211.js', marker: 'staff-cargo-loads',
    ready: () => typeof window.gcCargoKit?.api === 'function', attempts: 0,
  };
  const cargoSectionsFile = {
    path: '/gc-cargo-sections-20261213.js', marker: 'cargo-sections',
    ready: () => typeof window.gcCargoSections?.render === 'function', attempts: 0,
  };
  const cargoFilesError = 'فایلەکانی بەشەکە هێشتا ئامادە نین. دووبارە هەوڵ بدەرەوە.';

  async function recoverCargoFile(file) {
    const until = Date.now() + 6000; // Finish before the tab watchdog.
    // A stalled defer can itself hold DOMContentLoaded. Reserve time for
    // recovery even then, while giving a healthy original a head start.
    while (!file.ready() && document.readyState !== 'complete' &&
           !window.performance?.getEntriesByType?.('navigation')[0]?.domContentLoadedEventStart &&
           !window.__gcStaffEnhancementsLoading && !window.__gcStaffEnhancementsLoaded &&
           Date.now() < until - 3000) {
      await new Promise(resolve => setTimeout(resolve, 80));
    }
    if (file.ready()) return;
    // Preserve the page's version and only retry the two local script URLs.
    const original = document.querySelector('script[defer][data-gc-' + file.marker + '="1"][src]');
    if (!original) return;
    const url = new URL(original.src);
    if (url.origin !== location.origin || url.pathname !== file.path || url.username || url.password ||
        url.hash || !/^\?v=[a-f0-9]{16}$/.test(url.search)) return;
    url.searchParams.set('gc_asset_retry', String(++file.attempts));
    await new Promise(resolve => {
      const script = document.createElement('script');
      const originalLoaded = () => { if (file.ready()) finish(); };
      const finish = () => {
        clearTimeout(timer);
        original.removeEventListener('load', originalLoaded);
        script.onload = script.onerror = null;
        script.remove();
        resolve();
      };
      const timer = setTimeout(finish, Math.max(0, until - Date.now()));
      original.addEventListener('load', originalLoaded);
      script.onload = script.onerror = finish;
      if (original.integrity) script.integrity = original.integrity;
      script.src = url.href;
      document.head.appendChild(script);
    });
  }

  function ensureCargoFile(file) {
    if (file.ready()) return;
    if (!file.pending) file.pending = recoverCargoFile(file).finally(() => { file.pending = null; });
    return file.pending;
  }

  async function renderLoadsModule() {
    const renderId = activeTabLoadId;
    const actor = state.staff;
    if (!cargoLoadsFile.ready()) await ensureCargoFile(cargoLoadsFile);
    if (renderId !== activeTabLoadId || state.tab !== 'loads' || state.staff !== actor) return;
    if (!cargoLoadsFile.ready() || typeof window.gcStaffLoadsRender !== 'function') throw new Error(cargoFilesError);
    await window.gcStaffLoadsRender();
  }

  // بارەکان, مانیفێست and the Cargo/Warehouse tab of each place live in gc-cargo-sections-20261213.js.
  // Dashboard totals and branch navigation both open this one directory.
  async function renderCargoSection(tab, force=false) {
    const renderId = activeTabLoadId;
    const actor = state.staff;
    if (!cargoLoadsFile.ready() || !cargoSectionsFile.ready()) {
      await Promise.all([ensureCargoFile(cargoLoadsFile), ensureCargoFile(cargoSectionsFile)]);
    }
    if (renderId !== activeTabLoadId || state.tab !== tab || state.staff !== actor) return;
    // A successful HTTP response alone does not guarantee that the script ran.
    if (!cargoLoadsFile.ready() || !cargoSectionsFile.ready()) throw new Error(cargoFilesError);
    if (tab.startsWith('wh-')) { try { localStorage.setItem('gcWarehousePlace', tab.slice(3)); } catch { /* private mode */ } }
    await window.gcCargoSections.render(tab, { force, warehouses: renderWarehouses,
      history:()=>renderShipments({back:()=>loadTab('shipments'),status:'all'})
    });
  }

  function loadOverview() {
    const renderId = activeTabLoadId;
    const actor = state.staff;
    const view = document.getElementById('view');
    const canProcessInAppOutbox = ['admin','super_admin'].includes(actor?.role) && actor?.branch === 'all';
    const financeAccess = canViewFinance();
    // The operations board and its filters share this exact read with the
    // dashboard cards. The promise belongs to this tab and staff identity.
    let loadRead;
    const cargo = async path => {
      if (current() && !window.gcCargoKit?.api) await ensureCargoFile(cargoLoadsFile);
      if (!current() || !window.gcCargoKit?.api) throw new Error('لیستی بارەکان بار نەبوو.');
      return window.gcCargoKit.api(path);
    };
    const readLoads = (allowRetry=false) => {
      const retry = results.shipments.status === 'rejected';
      // A late-mounting board shares the initial failure as well as success.
      // Only another interaction with that board can start a fresh attempt.
      if (loadRead && !(allowRetry && retry)) return loadRead;
      if (retry) finish('shipments',{status:'pending'});
      loadRead = cargo('?view=loads').then(reply => {
        if (!Array.isArray(reply?.loads)) throw new Error('لیستی بارەکان بار نەبوو.');
        if (retry) finish('shipments',{status:'fulfilled',value:reply});
        return reply;
      }).catch(reason=>{
        if (retry) finish('shipments',{status:'rejected',reason});
        throw reason;
      });
      return loadRead;
    };
    const readAccounts = async () => {
      const {summary} = await cargo('?view=account_summary');
      const amounts = ['billed_usd','paid_usd','due_usd','credit_usd'];
      if (!amounts.every(k=>Number.isFinite(summary?.[k]) && summary[k]>=0) ||
          !['debtors','unpriced_lines'].every(k=>Number.isSafeInteger(summary[k]) && summary[k]>=0)) {
        throw new Error('هەژماری بارەکان بەردەست نییە.');
      }
      return summary;
    };
    const feeds = [
      ['shipments','بارەکان',readLoads],
      ['alerts','ئاگاداری',()=>staffAlertPage('unread')],
      ['customers','کڕیاران',()=>ops('customers')],
      ...(financeAccess ? [['finance','هەژماری بارەکان',readAccounts]] : []),
      ['quoteRequests','داواکاری نرخ',()=>account('quote_requests')],
      ['tasks','ڕیزی کار',()=>account('task')],
      ...(canViewAudit() ? [['logs','Audit Log',()=>account('log')]] : []),
      // Who has goods and still needs an account: account-admin answers only Super Admin.
      ...(actor?.role === 'super_admin' ? [['accounts','هەژمار بۆ کڕیاران',()=>request(FN.account,'/?kind=customer&with_goods=1')]] : []),
      ...(canProcessInAppOutbox ? [['outbox','ڕیزی ئاگادارکردنەوە',()=>request(FN.controlPlane, '/?kind=outbox&limit=200')]] : [])
    ];
    const results = Object.fromEntries(feeds.map(([key])=>[key,{status:'pending'}]));
    const sections = new Map();
    let frame = null;
    const current = () => renderId === activeTabLoadId && state.staff === actor && state.tab === 'overview' && view.isConnected;
    const paint = () => {
      if (!current()) return;
      renderOverview(view, sections, feeds, results, financeAccess, canProcessInAppOutbox);
      // Optional feeds may redraw the header before the workspace attaches.
      const hero = sections.get('tower-hero')?.node;
      if (hero) hero.readCargo = readLoads;
    };
    const finish = (key, result) => {
      if (!current()) return;
      results[key] = result;
      // Preserve unrelated sidebar data while requests are pending.
      if (key === 'quoteRequests') {
        state.data[key] = result.value?.items || [];
        updateBadges();
      }
      if (frame === null) frame = requestAnimationFrame(()=>{ frame = null; paint(); });
    };
    view.replaceChildren();
    paint();
    refreshOverviewAlerts=()=>{
      if (!current() || results.alerts.status==='pending') return;
      staffAlertPage('unread').then(
        value=>finish('alerts',{status:'fulfilled',value}),
        reason=>finish('alerts',{status:'rejected',reason})
      );
    };
    // No optional feed can block the initial UI or a card with data already available.
    for (const [key,,read] of feeds) Promise.resolve().then(read).then(
      value=>finish(key,{status:'fulfilled',value}),
      reason=>finish(key,{status:'rejected',reason})
    );
    // The list of accounts opens over this page. After a new link only its number is read again.
    const readWaiting = feeds.find(([key])=>key === 'accounts')?.[2];
    const again = () => {
      if (!current()) return window.removeEventListener('gc:accounts-changed',again);
      readWaiting().then(value=>finish('accounts',{status:'fulfilled',value}),()=>{});
    };
    if (readWaiting) window.addEventListener('gc:accounts-changed',again);
  }

  // Patch only changed cards. The workspace enhancement owns its welcome banner
  // and cargo board, so never destroy those between feed responses.
  function updateOverviewSections(view, sections, html) {
    const template = document.createElement('template');
    template.innerHTML = html;
    const keys = ['tower-hero','gc-dashboard-health','gc-dashboard-priority','gc-dashboard-quick',
      'tower-kpis','tower-grid','gc-customer-bridge-panel','gc-notification-outbox-panel'];
    const seen = new Set();
    let previous = null;
    for (const next of [...template.content.children]) {
      const key = keys.find(name=>next.classList.contains(name));
      if (!key) continue;
      seen.add(key);
      const before = sections.get(key);
      const source = next.outerHTML;
      if (!before) {
        if (previous) previous.after(next);
        else view.prepend(next);
        sections.set(key,{node:next,source});
      } else if (before.source !== source && !before.node.querySelector('.ws-welcome')) {
        const focus = document.activeElement;
        const selector = 'button:not(:disabled), a[href], summary';
        const controls = [...before.node.querySelectorAll(selector)];
        const index = controls.indexOf(focus);
        const open = before.node.querySelector('details')?.open;
        before.node.replaceWith(next);
        if (open) next.querySelector('details')?.setAttribute('open','');
        const corresponding = [...next.querySelectorAll(selector)][index];
        if (corresponding && corresponding.tagName === focus.tagName
          && JSON.stringify(corresponding.dataset) === JSON.stringify(focus.dataset)) corresponding.focus({preventScroll:true});
        sections.set(key,{node:next,source});
      }
      previous = sections.get(key).node;
    }
    for (const [key,{node}] of sections) if (!seen.has(key)) {
      node.remove();
      sections.delete(key);
    }
  }

  function renderOverview(view, sections, feeds, results, financeAccess, canProcessInAppOutbox) {
    const ready = key => results[key]?.status === 'fulfilled';
    const pending = key => results[key]?.status === 'pending';
    const waiting = feeds.some(([key])=>pending(key));
    const priorityWaiting = ['shipments','alerts','accounts'].some(pending);
    const val = key => ready(key) ? results[key].value : null;
    const items = key => val(key)?.items || [];
    const outboxReady = ready('outbox') && Array.isArray(val('outbox')?.items);
    const outboxItems = outboxReady ? items('outbox') : [];
    const outboxLoadFailed = canProcessInAppOutbox && !pending('outbox') && !outboxReady;
    const pendingInAppJobs = outboxItems.filter(item => item.channel === 'in_app' && item.status === 'pending').length;
    const staleInAppJobs = outboxItems.filter(item => item.channel === 'in_app' && item.status === 'pending' && Date.now() - new Date(item.created_at || Date.now()).getTime() > 24 * 60 * 60 * 1000).length;
    const failedFeeds = feeds.flatMap(([key,label]) => results[key].status === 'rejected'
      ? [{ label, reason: errorText(results[key].reason, 'داتاکە بار نەبوو').slice(0, 180) }]
      : []);
    const shipments = val('shipments')?.loads || [];
    const alerts = items('alerts');
    const tasks = items('tasks');
    const quoteRequests = items('quoteRequests');
    const logs = items('logs');
    const balances = val('finance');
    const active = shipments.filter(x=>x.status!=='closed');
    const closed = shipments.length-active.length;
    const limited = shipments.length >= 200 && val('shipments').total_loads === undefined;
    const openAlerts = Number.isSafeInteger(results.alerts?.value?.unread) ? results.alerts.value.unread : alerts.filter(x => Array.isArray(x.read_by) ? !x.read_by.includes(state.staff.id) : !x.read_at).length;
    const tasksOpen = tasks.filter(t=>!['done','cancelled'].includes(t.status)).length;
    // Most customers never needed an account. Those who have goods and no valid link do.
    // A server older than this page answers without goods: then nothing is said.
    const accountsWaiting = (val('accounts')?.customers || []).filter(x => Array.isArray(x.goods) && !x.invite?.open).length;
    const hasFollowup = Boolean(openAlerts || failedFeeds.length || accountsWaiting);
    const routes = new Map();
    for (const load of shipments) {
      const key = load.origin;
      const row = routes.get(key) || { origin:key, count:0, active:0 };
      row.count++;
      if (load.status !== 'closed') row.active++;
      routes.set(key,row);
    }
    const topRoutes = [...routes.values()].sort((a,b)=>b.count-a.count);
    const modes = MODES.map(mode=>({mode,count:shipments.filter(x=>x.mode===mode).length}));
    const flow = [
      ['receiving','لە وەرگرتندا'],['shipped','لە ڕێگادا'],['arrived','گەیشتە هەولێر'],['closed','داخراو']
    ].map(([key,label])=>({key,label,count:shipments.filter(x=>x.status===key).length}));
    const exceptionRows = [
      ...(accountsWaiting ? [{tone:'warn',label:'هەژمار بۆ کڕیاران',detail:accountsWaiting === 1 ? '1 کڕیار کاڵای هەیە و بەستەری چالاککردنی کارای نییە.' : `${number(accountsWaiting)} کڕیار کاڵایان هەیە و بەستەری چالاککردنی کارایان نییە.`,open:'accounts'}] : []),
      ...(openAlerts?alerts.filter(x=>x.unread ?? (Array.isArray(x.read_by)?!x.read_by.includes(state.staff.id):!x.read_at)).slice(0,3).map(x=>({
        tone:x.priority?'warn':'cyan',label:x.title||'Alert',detail:x.body||'',action:'alerts',
        alertId:x.source?x.source+'/'+x.id:x.id
      })):[]),
    ].slice(0,7);
    const feedNumber = (key, count) => ready(key) ? number(count) : '—';
    const feedStatus = `${number(feeds.filter(([key])=>ready(key)).length)}/${number(feeds.length)}`;
    const serviceHealthPanel = failedFeeds.length ? `<section class="card gc-dashboard-health" aria-labelledby="gcDashboardHealthTitle">
      <div class="gc-dashboard-health-head"><div><h2 id="gcDashboardHealthTitle">هەندێ داتا بار نەبوو</h2><p>${number(failedFeeds.length)} لە ${number(feeds.length)} سەرچاوە بەردەست نییە. ـ نیشانەی داتای بەردەست نەبووە، نەک سفر.</p></div>
      <button class="btn" type="button" data-overview-retry>↻ دووبارە هەوڵ بدە</button></div>
      <details><summary>وردەکاریی سەرچاوەکان</summary><ul>${failedFeeds.map(feed=>`<li><b>${esc(feed.label)}</b><small>${esc(feed.reason)}</small></li>`).join('')}</ul></details>
    </section>` : '';
    const customerRecords = items('customers');
    const customerFeedReady = ready('customers');
    const linkedCustomerAccounts = customerRecords.filter(x => Boolean(x.auth_user_id)).length;
    const activeCustomerAccounts = customerRecords.filter(x => x.is_active !== false).length;
    const activeUnlinkedCustomerAccounts = customerRecords.filter(x => x.is_active !== false && !x.auth_user_id).length;
    const customerBridgePanel = `<section class="card gc-customer-bridge-panel" aria-label="دۆخی پەیوەندی بە پۆرتاڵی کڕیارەوە">
      <div class="gc-customer-bridge-head">
        <div class="gc-customer-bridge-heading"><span class="gc-customer-bridge-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0M16 11a3 3 0 1 0 0-6M17 14a5 5 0 0 1 4 6"/></svg></span><div><div class="eyebrow">کڕیاران · داتای هاوبەش</div><h3>پەیوەندی کۆنسۆڵی کڕیار</h3><p>داتای کڕیار و بارەکان لە یەک سێرڤەرەوە بەڕێوەدەبرێن؛ هەر کڕیار تەنها داتای خۆی دەبینێت.</p></div></div>
        ${pending('customers')?'<span class="pill cyan">لە بارکردندایە</span>':!customerFeedReady?'<span class="pill red">کێشە لە داتای کڕیاران</span>':activeUnlinkedCustomerAccounts===0?'<span class="pill mint">بەستنەوەکان دروستن</span>':''}
      </div>
      <div class="gc-customer-bridge-metrics">
        <div><span>هەموو کڕیار</span><strong>${feedNumber('customers',customerRecords.length)}</strong></div>
        <div><span>هەژماری بەستراو</span><strong>${feedNumber('customers',linkedCustomerAccounts)}</strong></div>
        <div><span>کڕیاری چالاکی بێ هەژمار</span><strong>${feedNumber('customers',activeUnlinkedCustomerAccounts)}</strong></div>
      </div>
      <div class="gc-customer-bridge-actions"><button class="btn" data-jump="customers" data-customer-status-filter="unlinked">بینینی هەژمارە بێ بەستنەوە (${feedNumber('customers',activeUnlinkedCustomerAccounts)})</button><a class="btn primary gc-customer-console-link" href="/#auth" target="_blank" rel="noopener noreferrer"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v12H4zM8 20h8M12 16v4"/><circle cx="12" cy="10" r="2.5"/></svg>کردنەوەی پۆرتاڵی کڕیار ↗</a></div>
      ${pending('customers')?'<small class="gc-customer-bridge-foot">لە بارکردندایە…</small>':customerFeedReady?'<small class="gc-customer-bridge-foot">چالاک: '+number(activeCustomerAccounts)+' · هەژماری بەستراو: '+number(linkedCustomerAccounts)+' · بێ بەستنەوە: '+number(activeUnlinkedCustomerAccounts)+'</small>':'<small class="gc-customer-bridge-foot is-error">داتای کڕیار لە کورتەکەدا بار نەبوو؛ بەشی کڕیاران بکەرەوە و دۆخی سێرڤەر بپشکنە.</small>'}
    </section>`;
    const notificationOutboxPanel = canProcessInAppOutbox ? `<section class="card gc-notification-outbox-panel" aria-label="کۆنترۆڵی ناردنی ئاگادارکردنەوە">
      <div class="gc-notification-outbox-head">
        <div><div class="eyebrow">ئاگادارکردنەوەی کڕیاران · ڕیزی ناردن</div><h3>ڕیزی ئاگادارکردنەوەی ناوخۆیی</h3><p>تەنها ئاگادارکردنەوەکانی ناو Portal لێرە بەڕێوە دەبرێن؛ ڕیزی WhatsApp و Email بە ڕەزامەندی و ڕێکخستنەکانی کڕیار پارێزراوە.</p></div>
        <span class="pill ${pending('outbox')?'cyan':outboxLoadFailed?'red':pendingInAppJobs?'warn':'mint'}">${pending('outbox')?'لە بارکردندایە':outboxLoadFailed?'کێشە لە ڕیزی ناردن':pendingInAppJobs?'چاوەڕێی ناردن':'ڕیزی ناردن دروستە'}</span>
      </div>
      <div class="gc-notification-outbox-metrics"><div><span>چاوەڕوانی ناردن</span><strong>${!outboxReady?'—':number(pendingInAppJobs)}</strong></div><div><span>کۆنتر لە 24 کاتژمێر</span><strong>${!outboxReady?'—':number(staleInAppJobs)}</strong></div></div>
      <div class="gc-notification-outbox-actions"><small>${outboxLoadFailed?'ناتوانرێت ڕیزی ئاگادارکردنەوە بخوێندرێتەوە؛ دۆخی API و دەسەڵات بپشکنە.':'کارەکان تەنها بە کلیکی ئەدمین دەستیان پێ دەکرێت؛ هیچ ناردنێکی خۆکار لەم پانێڵەوە ناکرێت.'}</small><button type="button" class="btn primary" data-process-in-app-outbox ${!outboxReady || pendingInAppJobs===0?'disabled':''}>بەڕێوەبردنی ئاگادارکردنەوەکان</button></div>
    </section>` : '';
    const priorityPanel = `<section class="card tower-exception-card gc-dashboard-priority" aria-labelledby="gcDashboardPriorityTitle"><div class="card-head"><div><div class="eyebrow">ئاگاداریی پێویست</div><h3 id="gcDashboardPriorityTitle">ئەو شتانەی پێویستیان بە کارە</h3></div><button class="btn" type="button" data-jump="alerts">ناوەندی ئاگاداری</button><span class="pill ${hasFollowup?'red':priorityWaiting?'cyan':'mint'}">${hasFollowup?'پێویستی بە کارە':priorityWaiting?'لە بارکردندایە':'هیچ کاری فۆری نییە'}</span></div><div class="gc-followup-list">${exceptionRows.length?exceptionRows.map(x=>`<button type="button" class="gc-followup-action" data-tone="${x.tone}" ${x.open?`data-gco-open="${x.open}"`:`data-jump="${x.action}"`}${x.alertId ? ` data-focus-alert="${esc(x.alertId)}"` : ''}><span class="gc-followup-copy"><b>${esc(x.label)}</b><small>${esc(x.detail)}</small></span><span class="gc-followup-arrow" aria-hidden="true">←</span></button>`).join(''):priorityWaiting?'<div class="empty" role="status">داتای ماوە لە بارکردندایە…</div>':failedFeeds.length?'<div class="empty">داتا تەواو نییە؛ هێشتا ناتوانرێت دۆخی کارەکان دیاری بکرێت.</div>':'<div class="tower-clear"><b>✓</b><span>لە داتای ئێستا هیچ کاری فۆری نەدۆزرایەوە.</span></div>'}</div></section>`;
    const accountCards = !financeAccess ? '' : `
      <div class="kpi" data-load-charges>
        <span>کۆی نرخی بارەکان</span><strong><bdi dir="ltr">${balances?money(balances.billed_usd):'—'}</bdi></strong>
        <small><bdi>پارەی دراو</bdi> <bdi dir="ltr">${balances?money(balances.paid_usd):'—'}</bdi></small>
        ${balances?.unpriced_lines?`<small><bdi dir="ltr">${number(balances.unpriced_lines)}</bdi> <bdi>ڕیزی کاڵا بێ نرخ</bdi></small>`:''}
      </div>
      <div class="kpi" data-load-balances>
        <span>کۆی قەرزی ماوە</span><strong><bdi dir="ltr">${balances?money(balances.due_usd):'—'}</bdi></strong>
        <small><bdi dir="ltr">${feedNumber('finance',balances?.debtors)}</bdi> <bdi>کڕیاری قەرزدار</bdi></small>
        ${balances?.credit_usd?`<small><bdi>باڵانسی زیادە</bdi> <bdi dir="ltr">${money(balances.credit_usd)}</bdi></small>`:''}
        <button type="button" class="btn" data-jump="shipments" data-load-accounts>حساب و قەرز</button>
      </div>`;
    const stages = `<section class="card tower-flow-card">
      <div class="card-head"><div><div class="eyebrow">قۆناغەکانی بار</div><h3>لە کوێیە هەر بارێک؟</h3></div>
        <button class="btn" type="button" data-jump="shipments" data-flow-status="">بینینی بارەکان</button></div>
      <div class="tower-flow gc-load-flow">${flow.map((x,i)=>`<button type="button" class="tower-flow-step ${x.count?'has-data':''}" data-flow-status="${x.key}" data-jump="shipments">
        <span class="tower-flow-icon">${i+1}</span><b>${feedNumber('shipments',x.count)}</b><small>${x.label}</small></button>`).join('')}</div>
      <div class="tower-mode-strip">${modes.map(x=>`<button type="button" data-flow-mode="${x.mode}" data-jump="shipments">
        <span class="mode-dot ${x.mode}"></span><b>${modeLabel(x.mode)}</b><strong>${feedNumber('shipments',x.count)}</strong></button>`).join('')}</div>
      ${limited?'<small>تەنها نوێترین 200 بار</small>':''}
    </section>`;
    const routeRows = topRoutes.map((x,i)=>`<button type="button" class="tower-route" data-jump="shipments" data-flow-origin="${esc(x.origin)}">
      <span class="tower-route-rank">0${i+1}</span><div><b><bdi>${esc(routeLabel(x.origin))}</bdi> <span class="gc-direction" aria-hidden="true">←</span> <bdi>هەولێر</bdi></b>
      <small><bdi dir="ltr">${number(x.active)}</bdi> <span>باری چالاک</span></small>
      <i><em style="width:${Math.max(8,Math.round(x.count/topRoutes[0].count*100))}%"></em></i></div>
      <strong><bdi dir="ltr">${number(x.count)}</bdi></strong></button>`).join('');
    updateOverviewSections(view, sections, `<div class="tower-hero"><div><div class="eyebrow">Globall Cloud · ناوەندی کارەکان</div><h1>کۆنترۆڵی ناوەندی کارەکان</h1><p>دۆخی بارەکان، ئاگادارییە گرنگەکان و ئەو کارانەی پێویستیان بە کردارە.</p><div class="tower-hero-meta"><span class="tower-live"><i></i> ${failedFeeds.length ? 'داتا تەواو نییە' : waiting ? 'لە بارکردندایە' : 'داتای ئەم بارکردنەوەیە'}</span><span><bdi dir="ltr">${feedNumber('shipments',active.length)}</bdi> باری چالاک</span><span class="tower-meta-date"><bdi>${esc(date(new Date()))}</bdi></span></div></div></div>${serviceHealthPanel}${priorityPanel}<section class="card gc-dashboard-quick" aria-labelledby="gcDashboardQuickTitle"><h2 id="gcDashboardQuickTitle">هەڵبژاردەی خێرا</h2><div class="tower-hero-actions"><button class="btn" data-jump="warehouses">کۆگا و وەرگرتن</button><button class="btn" data-jump="requests">داواکاریی پێویست <b>${feedNumber('quoteRequests',quoteRequests.length)}</b></button></div></section><div class="grid-kpi tower-kpis"><div class="kpi tower-kpi-accent"><span>کۆی بارەکان</span><strong>${feedNumber('shipments',shipments.length)}</strong><small><bdi dir="ltr">${feedNumber('shipments',active.length)}</bdi> چالاک · <bdi dir="ltr">${feedNumber('shipments',closed)}</bdi> <bdi>داخراو</bdi></small></div><div class="kpi"><span>سەرچاوەی داتا</span><strong class="${failedFeeds.length?'tower-number-alert':''}"><bdi dir="ltr">${feedStatus}</bdi></strong><small>سەرچاوەی بارکراو، نەک دۆخی بار</small></div>${accountCards}<div class="kpi"><span>ئاگاداریی نەخوێندراوەی ستاف</span><strong>${feedNumber('alerts',openAlerts)}</strong><button class="btn" type="button" data-jump="alerts">ناوەندی ئاگاداری</button></div><div class="kpi"><span>ڕیزی کار</span><strong>${ready('tasks')&&ready('quoteRequests')?number(tasksOpen+quoteRequests.length):'—'}</strong><small><bdi dir="ltr">${feedNumber('tasks',tasksOpen)}</bdi> کار · <bdi dir="ltr">${feedNumber('quoteRequests',quoteRequests.length)}</bdi> داواکاری</small></div></div><div class="tower-grid">${stages}<section class="card"><div class="card-head"><div><div class="eyebrow">ڕێگاکان</div><h3>بارەکان بەپێی ڕێگا</h3></div><button class="btn" data-jump="pricing">نرخەکان</button></div><div class="tower-route-list">${routeRows?routeRows:'<div class="empty">'+(ready('shipments')?'هێشتا زانیاری ڕێگا نییە.':pending('shipments')?'لە بارکردندایە…':'داتاکە بار نەبوو.')+'</div>'}</div></section>${feeds.some(([key])=>key==='logs') ? `<section class="card"><div class="card-head"><div><div class="eyebrow">دوایین کردارەکان</div><h3>دوایین ڕووداوەکان</h3></div><button class="btn" data-jump="activity">تۆماری کردارەکان</button></div><div class="tower-stream">${(ready('logs') ? logs.slice(0,6).map(l=>`<div class="tower-stream-row"><span class="tower-stream-dot"></span><div><b><bdi dir="auto">${esc(l.action||'Activity')}</bdi></b><small><bdi dir="auto">${esc(l.staff_name||'ستاف')}</bdi> · <bdi dir="ltr">${esc(shortDate(l.created_at))}</bdi></small></div><span class="mono" dir="ltr"><bdi dir="ltr">${esc(l.target_id||'—')}</bdi></span></div>`).join('')||'<div class="empty">هێشتا هیچ کردارێک نییە.</div>' : '<div class="empty">'+(pending('logs')?'لە بارکردندایە…':'داتاکە بار نەبوو.')+'</div>')}</div></section>` : ''}</div>${customerBridgePanel}${notificationOutboxPanel}`);
    view.querySelectorAll('[data-jump]').forEach(button=>{ button.onclick=async()=>{
      const target=button.dataset.jump;
      if (target==='alerts') focusAlertId=button.dataset.focusAlert || '';
      const next=activeTabLoadId + 1;
      await loadTab(target);
      if (activeTabLoadId!==next || state.tab!==target) return;
      if (target==='shipments') {
        const directory = view.querySelector('[data-load-directory]');
        if (!directory) return;
        const {flowStatus='',flowMode='',flowOrigin=''} = button.dataset;
        if (button.hasAttribute('data-load-accounts')) return directory.openAccounts?.();
        directory.applyFilters?.({status:flowStatus,mode:flowMode,origin:flowOrigin});
        return;
      }
      const filter=button.dataset.customerStatusFilter;
      if (filter && target==='customers') {
        const status=document.getElementById('customerStatusFilter');
        if (status) { status.value=filter; status.dispatchEvent(new Event('change',{bubbles:true})); }
      }
    }; });
    const processInAppButton = view.querySelector('[data-process-in-app-outbox]');
    const openOutboxReview = () => {
      if (processInAppButton?.disabled && outboxLoadFailed) return toast('ڕیزی ئاگادارکردنەوە بەردەست نییە؛ API و دەسەڵات بپشکنە.', 'bad');
      const now = Date.now();
      const inAppJobs = outboxItems.filter(item => item.channel === 'in_app' && ['pending','processing','failed'].includes(String(item.status || '')));
      const pendingJobs = inAppJobs.filter(item => item.status === 'pending');
      const isDue = item => !item.next_attempt_at || new Date(item.next_attempt_at).getTime() <= now;
      const ageHours = item => item.created_at ? Math.max(0,(now-new Date(item.created_at).getTime())/3600000) : 0;
      const staleJobs = pendingJobs.filter(item => ageHours(item) >= 24);
      const dueJobs = pendingJobs.filter(isDue);
      const truncated = outboxItems.length >= 200;
      const eventLabel = item => String(item.event_key || 'notification').split(':')[0].slice(0,72);
      const statusLabel = value => ({pending:'چاوەڕوان',processing:'لە کاردایە',failed:'شکست‌خواردوو'})[String(value||'')] || String(value||'—');
      const rows = inAppJobs.slice(0,60).map(item => {
        const stale = item.status === 'pending' && ageHours(item) >= 24;
        const tone = stale ? 'warn' : item.status === 'failed' ? 'red' : '';
        return '<article class="gc-outbox-review-item '+(stale?'is-stale':'')+'"><div class="gc-outbox-review-main"><strong>'+esc(eventLabel(item))+'</strong><small>'+esc(date(item.created_at))+' · '+esc(number(item.attempts||0))+' هەوڵ</small></div><div class="gc-outbox-review-status"><span class="pill '+tone+'">'+esc(statusLabel(item.status))+'</span>'+
          (stale?'<button class="btn gc-outbox-review-cancel" type="button" data-outbox-cancel="'+esc(item.id)+'" data-outbox-event="'+esc(eventLabel(item))+'">هەڵوەشاندنەوەی کۆن</button>':'')+
          '</div></article>';
      }).join('');
      const modal = openModal('پشکنینی ڕیزی ئاگادارکردنەوەی کڕیار',
        '<div class="gc-outbox-review">'+
          '<div class="gc-outbox-review-metrics"><div><span>چاوەڕوان</span><strong>'+number(pendingJobs.length)+'</strong></div><div><span>ئامادە بۆ کارپێکردن</span><strong>'+number(dueJobs.length)+'</strong></div><div><span>کۆنتر لە 24 کاتژمێر</span><strong>'+number(staleJobs.length)+'</strong></div></div>'+
          (staleJobs.length?'<div class="gc-outbox-review-warning" role="alert"><strong>ناردن وەستێنراوە تا پێداچوونەوە.</strong><p>'+number(staleJobs.length)+' تۆماری کۆن هەیە. هەر یەکێکی نابێت بنێردرێت لەگەڵ هۆکار هەڵوەشێنەوە؛ ئەوە audit دەکرێت و لە داتابەیس ناسڕدرێتەوە.</p></div>':'')+
          (truncated?'<div class="gc-outbox-review-warning" role="alert"><strong>لیستی ڕیزی ناردن کورت کراوەتەوە.</strong><p>200 تۆمار یان زیاتر هەیە؛ ناردنی بەکۆمەڵ داخراوە بۆ ئەوەی تۆماری کۆن نەگاتە کڕیار.</p></div>':'')+
          '<div class="gc-outbox-review-list">'+(rows||'<div class="empty">هیچ ئاگادارکردنەوەیەکی چاوەڕوان، لە کاردا یان شکستخواردوو نییە.</div>')+'</div>'+
          '<div class="gc-outbox-review-foot">تەنها ئاگادارکردنەوەی ناو پۆرتاڵ کاری پێدەکرێت؛ ئیمەیل و WhatsApp نانێردرێن.</div>'+
          '<button type="button" class="btn primary" id="gcOutboxReviewProcess" '+(!dueJobs.length||staleJobs.length||truncated?'disabled':'')+'>پشتڕاستکردنەوە و کارپێکردن ('+number(Math.min(20,dueJobs.length))+')</button>'+
        '</div>',
        '<button class="btn" data-close>داخستن</button>');
      modal.querySelectorAll('[data-outbox-cancel]').forEach(button => button.addEventListener('click', () => {
        const jobId = button.dataset.outboxCancel, eventName = button.dataset.outboxEvent || 'notification';
        const confirmModal = openModal('هەڵوەشاندنەوەی ئاگادارکردنەوەی کۆن',
          '<p>تۆماری <b>'+esc(eventName)+'</b> تەنها لە ڕیزی ناردن لادەبرێت و ناسڕدرێتەوە؛ هۆکارەکە لە تۆماری کردارەکاندا دەمێنێتەوە.</p>'+
          '<form id="gcOutboxCancelForm" class="form-grid"><div class="form-field full"><label for="gcOutboxCancelReason">هۆکار (لانیکەم 10 پیت)</label><textarea id="gcOutboxCancelReason" class="field" name="reason" rows="3" minlength="10" maxlength="300" required placeholder="هۆکاری هەڵوەشاندنەوە بنووسە"></textarea></div></form>',
          '<button class="btn" data-close>گەڕانەوە</button><button class="btn primary" id="gcOutboxConfirmCancel" type="button">هەڵوەشاندنەوە</button>');
        confirmModal.querySelector('#gcOutboxConfirmCancel').addEventListener('click', async () => {
          const form = confirmModal.querySelector('#gcOutboxCancelForm'); if (!form.reportValidity()) return;
          const save = confirmModal.querySelector('#gcOutboxConfirmCancel'); save.disabled = true; save.setAttribute('aria-busy','true');
          try {
            const reason = new FormData(form).get('reason');
            await request(FN.controlPlane,'/',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'cancel_outbox',data:{id:jobId,reason}})});
            toast('تۆماری کۆن هەڵوەشێنرایەوە و audit کرا.');
            closeModal(); await loadTab('overview',true);
          } catch (error) {
            toast(errorText(error,'هەڵوەشاندنەوە سەرکەوتوو نەبوو'),'bad');
            save.disabled = false; save.removeAttribute('aria-busy');
          }
        });
      }));
      modal.querySelector('#gcOutboxReviewProcess')?.addEventListener('click', () => {
        const confirmModal = openModal('پشتڕاستکردنەوەی ناردن',
          '<div class="gc-outbox-review-warning"><strong>هەنگاوی کۆتایی.</strong><p>'+number(Math.min(20,dueJobs.length))+' ئاگادارکردنەوەی ناوخۆیی بۆ هەژماری کڕیار تۆمار دەکرێت. پەیامی دەرەکی نانێردرێت. ئەگەر ناتەواو یان نادروستە، پاشگەز ببە.</p></div>',
          '<button class="btn" data-close>پاشگەزبوونەوە</button><button class="btn primary" id="gcOutboxConfirmProcess" type="button">بەڕاستی کارپێکردن</button>');
        confirmModal.querySelector('#gcOutboxConfirmProcess').addEventListener('click', async () => {
          const save=confirmModal.querySelector('#gcOutboxConfirmProcess'); save.disabled=true;save.setAttribute('aria-busy','true');
          try {
            const response=await request(FN.controlPlane,'/',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'process_outbox',data:{limit:20}})});
            const result=response.item||{},outcomes=Array.isArray(result.results)?result.results:[];
            const sent=outcomes.filter(item=>item.status==='sent').length;
            const failed=outcomes.filter(item=>['retryable','failed'].includes(item.status)).length;
            toast('Queue تەواو بوو · نێردراو: '+number(sent)+' · شکست: '+number(failed),failed?'bad':'ok');
            closeModal(); await loadTab('overview',true);
          } catch(error) {
            toast(errorText(error,'کارپێکردنی queue سەرکەوتوو نەبوو'),'bad');
            save.disabled=false;save.removeAttribute('aria-busy');
          }
        });
      });
    };
    if (processInAppButton) processInAppButton.onclick = openOutboxReview;
    const retry = view.querySelector('[data-overview-retry]');
    if (retry) retry.onclick = () => loadTab('overview', true);
  }

  async function renderShipments({ back, query = '', mode = 'all', status = 'dispatched', limit = 100, expanded } = {}) {
    const panel = document.createElement('section');
    panel.className = 'shipment-browser';
    const view = document.getElementById('view');
    view.replaceChildren(panel);
    if (back) {
      const button = document.createElement('button');
      button.className = 'btn'; button.type = 'button'; button.dataset.placesBack = '';
      button.textContent = '‹ گەڕانەوە بۆ لقەکان';
      button.onclick = back;
      view.prepend(button);
    }
    panel.innerHTML = '<div class="empty" role="status">بارە تاکەکان بار دەکرێن…</div>';
    const fetchPage = async (page, size) => {
      const result = await ops('shipments', `page=${page}&page_size=${size}`);
      if (!Array.isArray(result?.items)) throw new Error('لیستی بارەکان بە تەواوی نەگەیشت.');
      return result;
    };
    let res;
    try {
      res = await fetchPage(1, limit);
    } catch (error) {
      if (!panel.isConnected) return;
      panel.innerHTML = '<div class="empty" role="alert"><p>بارەکان بار نەبوون.</p><button class="btn" data-retry>دووبارە هەوڵ بدەرەوە</button></div>';
      panel.querySelector('[data-retry]').onclick = () => renderShipments({ back, query, mode, status, limit, expanded });
      return;
    }
    if (!panel.isConnected) return;
    state.data.shipments = res.items;
    let page = Number(res.page || 1);
    let pageSize = Number(res.page_size || 100);
    let total = Number(res.total ?? state.data.shipments.length);
    let hasMore = Boolean(res.has_more);
    let loadingMore = false;
    let loadError = '';

    const dispatchedStatuses = new Set(['in_transit','at_transit_hub','customs','out_for_delivery','delivered']);
    panel.innerHTML = `<div class="section-head">
      <div>
        <div class="eyebrow">بارەکان</div>
        <h1>ئەرشیفی بارە کۆنەکان</h1>
        <p>بە پێی کڕیار، جۆری گواستنەوە و دۆخی بار بگەڕێ.</p>
      </div>
      <div class="actions">
        ${canCreateShipment() ? '<button class="btn primary" id="newShipmentBtn">+ زیادکردن بۆ ئەرشیف</button>' : ''}
        <a class="btn" href="/track" target="_blank" rel="noopener">بەدواداچوون ↗</a>
      </div>
    </div>
    <div class="toolbar">
      <input class="field" type="search" id="shipmentSearch" aria-label="گەڕان لە بارەکان" placeholder="گەڕان بە GC، کڕیار، کاڵا یان کۆدی بەدواداچوون">
      <select class="field" id="shipmentMode" aria-label="جۆری گواستنەوە"><option value="all">هەموو جۆرەکان</option>${MODES.map(m=>`<option value="${m}">${modeLabel(m)}</option>`).join('')}</select>
      <select class="field" id="shipmentStatus" aria-label="دۆخی بار">
        <option value="dispatched" selected>بەڕێکراو / نێردراو</option>
        <option value="all">هەموو دۆخەکان</option>
        ${STATUS.map(s=>`<option value="${s}">${statusLabel(s)}</option>`).join('')}
      </select>
    </div>
    <details class="shipment-summary">
      <summary><b>پوختەی بارەکان</b> <span id="shipmentSummaryNote" aria-live="polite"></span></summary>
      <div class="shipment-summary-grid" id="shipmentSummaryGrid"></div>
    </details>
    <div class="shipment-grid" id="shipmentCards"></div>
    <div class="actions" id="shipmentPager" style="justify-content:center;align-items:center;margin:16px 0;gap:10px;flex-wrap:wrap" aria-live="polite"></div>`;

    const search = panel.querySelector('#shipmentSearch');
    const modes = panel.querySelector('#shipmentMode');
    const statuses = panel.querySelector('#shipmentStatus');
    const summary = panel.querySelector('.shipment-summary');
    summary.open = expanded ?? window.matchMedia('(min-width: 761px)').matches;
    search.value = query;
    modes.value = mode;
    statuses.value = status;
    const refresh = () => panel.isConnected && renderShipments({
      back, query: search.value, mode: modes.value, status: statuses.value, expanded: summary.open,
      limit: Math.min(500, Math.max(100, state.data.shipments.length))
    });
    const draw = () => {
      if (!panel.isConnected) return;
      const q = text(search.value).toLowerCase();
      const m = modes.value;
      const st = statuses.value;
      const rows = state.data.shipments.filter(x => {
        const currentStatus = shipmentStatus(x);
        const currentMode = shipmentMode(x);
        return (m === 'all' || currentMode === m) &&
          (st === 'dispatched' ? dispatchedStatuses.has(currentStatus) : (st === 'all' || currentStatus === st)) &&
          (!q || [x.tracking_id, x.customer_gc_code, x.customer_phone, x.customer_name,
            x.origin_key, x.dest_key, x.origin_warehouse, x.destination_warehouse, x.route,
            x.cargo_description, x.description, x.cargo_contents, currentMode, modeLabel(currentMode),
            currentStatus, statusLabel(currentStatus)].some(value => text(value).toLowerCase().includes(q)));
      });


      // Live operational summary mirrors the active search, transport-mode and status filters.
      // Counts are limited to shipments currently fetched from the API; paging status is stated below.
      const summaryMetrics = { total: rows.length, air: 0, land: 0, sea: 0, customers: 0, pieces: 0, cartons: 0 };
      rows.forEach((shipment) => {
        const mode = shipmentMode(shipment);
        if (MODES.includes(mode)) summaryMetrics[mode] += 1;
        summaryMetrics.customers += Number(shipment.customer_goods_count || shipment.customer_count || shipment.customers_count || (shipment.customer_gc_code ? 1 : 0));
        const structuredCargo = Number(shipment.cargo_item_count || 0) > 0;
        summaryMetrics.pieces += structuredCargo
          ? Number(shipment.cargo_piece_count ?? shipment.items_count ?? 0)
          : Number(shipment.items_count ?? shipment.pc_count ?? 0);
        summaryMetrics.cartons += structuredCargo
          ? Number(shipment.cargo_carton_count ?? 0)
          : Number(shipment.carton_count ?? shipment.box_count ?? shipment.items_count ?? 0);
      });
      const summaryValues = [
        { key: 'total', label: 'ئەنجامی گونجاو', value: summaryMetrics.total },
        { key: 'air', label: 'Air · ئاسمانی', value: summaryMetrics.air },
        { key: 'land', label: 'Land · وشکانی', value: summaryMetrics.land },
        { key: 'sea', label: 'Sea · دەریایی', value: summaryMetrics.sea },
        { key: 'customers', label: 'کڕیار لە بارەکان', value: summaryMetrics.customers },
        { key: 'pieces', label: 'دانەی کاڵا', value: summaryMetrics.pieces },
        { key: 'cartons', label: 'کارتۆن', value: summaryMetrics.cartons },
      ];
      const summaryGrid = document.getElementById('shipmentSummaryGrid');
      if (summaryGrid) summaryGrid.innerHTML = summaryValues.map((item) =>
        '<article class="shipment-summary-card shipment-summary-' + item.key + '"><span>' + item.label + '</span><strong>' + number(item.value) + '</strong></article>'
      ).join('');
      const summaryNote = document.getElementById('shipmentSummaryNote');
      if (summaryNote) {
        summaryNote.textContent = number(rows.length) + ' ئەنجام لە ' + number(state.data.shipments.length) +
          (hasMore ? ' باری بارکراو' : ' بار');
      }

      document.getElementById('shipmentCards').innerHTML = rows.length ? rows.map(x => {
        const currentStatus = shipmentStatus(x);
        const currentMode = shipmentMode(x);
        const sentAt = dispatchStamp(x);
        const customerCount = Number(x.customer_goods_count || x.customer_count || x.customers_count || (x.customer_gc_code ? 1 : 0));
        const hasStructuredCargo = Number(x.cargo_item_count || 0) > 0;
        const pieceCount = hasStructuredCargo ? Number(x.cargo_piece_count ?? x.items_count ?? 0) : Number(x.items_count ?? x.pc_count ?? 0);
        const cargoCartons = Number(x.cargo_carton_count ?? 0);
        const cartonCount = hasStructuredCargo ? cargoCartons : Number(x.carton_count ?? x.box_count ?? x.items_count ?? 0);
        const contentParts = [x.cargo_description, ...(Array.isArray(x.cargo_contents) ? x.cargo_contents : [])]
          .map(value => String(value ?? '').trim()).filter(Boolean);
        const contents = [...new Set(contentParts)].slice(0, 12).join(' · ') || x.description || 'ناوەڕۆکی کاڵا تۆمار نەکراوە';

        return `<article class="shipment-card">
          <div class="shipment-card-head">
            <div>
              <b class="mono">${esc(x.customer_gc_code || x.tracking_id || '—')}</b>
              <span class="shipment-track mono">${esc(x.tracking_id || '—')}</span>
            </div>
            <span class="pill ${currentStatus==='delivered'?'mint':currentStatus==='cancelled'?'red':'warn'}">${esc(statusLabel(currentStatus))}</span>
          </div>
          <div class="shipment-customer"><span>کڕیار</span><b${x.customer_name ? ' translate="no" dir="auto"' : ''}>${esc(x.customer_name || 'کڕیار نەناسراو')}</b></div>
          <div class="shipment-route"><span>${esc(x.origin_key || x.origin_warehouse || '—')}</span><b>→</b><span>${esc(x.dest_key || x.destination_warehouse || '—')}</span></div>
          <div class="shipment-tags">
            <span class="pill">${esc(modeLabel(currentMode))}</span>
            <span class="pill">کڕیار: ${number(customerCount)}</span>
            <span class="pill">دانە: ${number(pieceCount)}</span>
            <span class="pill">کارتۆن: ${number(cartonCount)}</span>
          </div>
          <div class="shipment-content"><span>ناوەڕۆکی کاڵا</span><b>${esc(contents)}</b></div>
          <div class="shipment-facts">
            <div><span>کێش</span><bdi dir="ltr">${esc(x.chargeable_weight_kg ?? x.actual_weight_kg ?? x.weight_kg ?? '—')} kg</bdi></div>
            <div><span>کاتی ناردن</span><b data-dispatch>${esc(dispatchLabel(sentAt))}</b></div>
          </div>
          <div class="actions shipment-actions">
            <button class="btn" data-view-ship="${esc(x.id)}">بینین</button>
            ${canEditShipment() ? `<button class="btn primary" data-edit-ship="${esc(x.id)}">دەستکاری</button>` : ''}
          </div>
        </article>`;
      }).join('') : `<div class="empty shipment-empty"><p>${state.data.shipments.length ? 'هیچ بارێک بەم فلتەرە نەدۆزرایەوە.' : 'هێشتا هیچ بارێک تۆمار نەکراوە.'}</p>${state.data.shipments.length ? '<button class="btn" data-clear-shipments>هەموو بارەکان پیشان بدە</button>' : ''}</div>`;

      panel.querySelector('[data-clear-shipments]')?.addEventListener('click', () => {
        search.value = ''; modes.value = 'all'; statuses.value = 'all'; draw(); search.focus();
      });
      panel.querySelectorAll('[data-view-ship]').forEach(b => b.onclick = () => shipDetail(b.dataset.viewShip, refresh, b));
      panel.querySelectorAll('[data-edit-ship]').forEach(b => b.onclick = () => editShipment(b.dataset.editShip, refresh, b));

      const pager = document.getElementById('shipmentPager');
      if (pager) {
        const loaded = state.data.shipments.length;
        pager.innerHTML = `<span class="pill">${hasMore ? `بارکراو: ${number(loaded)} لە ${number(total)}` : `کۆی بارە بارکراوەکان: ${number(loaded)}`}</span>${hasMore ? `<button class="btn" id="loadMoreShipments" ${loadingMore ? 'disabled' : ''}>${loadingMore ? 'بارکردن…' : 'بارکردنی زیاتر'}</button>` : ''}${loadError ? `<span class="pill red">${esc(loadError)}</span>` : ''}${hasMore ? '<small style="width:100%;text-align:center;opacity:.75">گەڕان و فلتەر لە بارە بارکراوەکاندا کار دەکەن؛ بۆ بارەکانی تر «بارکردنی زیاتر» بکە.</small>' : ''}`;
        document.getElementById('loadMoreShipments')?.addEventListener('click', loadMoreShipments);
      }
    };

    const loadMoreShipments = async () => {
      if (loadingMore || !hasMore) return;
      loadingMore = true;
      loadError = '';
      draw();
      try {
        const next = await fetchPage(page + 1, pageSize);
        if (!panel.isConnected) return;
        const seen = new Set(state.data.shipments.map(item => String(item.id)));
        for (const item of (next.items || [])) {
          const id = String(item.id);
          if (!seen.has(id)) { seen.add(id); state.data.shipments.push(item); }
        }
        page = Number(next.page || page + 1);
        total = Number(next.total ?? total);
        hasMore = Boolean(next.has_more);
      } catch (error) {
        loadError = errorText(error, 'بارە زیاترەکان نەهاتن');
      } finally {
        loadingMore = false;
        draw();
      }
    };

    ['shipmentSearch','shipmentMode','shipmentStatus'].forEach(id => document.getElementById(id).addEventListener('input', draw));
    draw();
    // A new record is not sent yet and may not match the last search: the whole list shows it.
    panel.querySelector('#newShipmentBtn')?.addEventListener('click', () => newShipmentModal(() => {
      search.value = ''; modes.value = 'all'; statuses.value = 'all';
      return refresh();
    }));
  }

  async function readShipment(id, retry, trigger) {
    const pending = openModal('وردەکاریی بار', '<div class="empty" role="status">وردەکارییەکان بار دەکرێن…</div>');
    if (trigger?.isConnected) pending.returnFocus = trigger;
    const tabId = activeTabLoadId;
    try {
      const data = await ops('shipment', 'id=' + encodeURIComponent(id));
      if (!pending.isConnected || tabId !== activeTabLoadId) return null;
      if (!data?.shipment?.id || String(data.shipment.id) !== String(id) || !Array.isArray(data.cargo_items)) {
        throw new Error('وردەکاریی بارەکە بە تەواوی نەگەیشت.');
      }
      return data;
    } catch (error) {
      if (pending.isConnected && tabId === activeTabLoadId) {
        const message = pending.querySelector('[role="status"]');
        message.setAttribute('role', 'alert');
        message.innerHTML = '<p>وردەکاریی بارەکە بار نەبوو.</p><button class="btn" data-retry>دووبارە هەوڵ بدەرەوە</button>';
        message.querySelector('button').onclick = retry;
      }
      return null;
    } finally {
      if (pending.isConnected && tabId !== activeTabLoadId) closeModal();
    }
  }

  async function shipDetail(id, refresh, trigger) {
    const financeAccess = canViewFinance();
    const d = await readShipment(id, () => shipDetail(id, refresh, trigger), trigger);
    if (!d) return;
    const s = d.shipment;
    const ev = d.events || [];
    const packages = d.packages || [];
    const cargoItems = d.cargo_items || [];
    const receipts = d.receipts || [];
    const photos = receipts.flatMap(r => Array.isArray(r.photos) ? r.photos : []);
    const status = shipmentStatus(s);
    const flow = ['received_origin','in_transit','at_transit_hub','customs','out_for_delivery','delivered'];
    const next = flow.includes(status) ? flow[flow.indexOf(status) + 1] : null;
    const packageCustomerCodes = new Set();
    const packageContents = [];
    for (const p of packages) {
      const meta = (p.metadata && typeof p.metadata === 'object') ? p.metadata : {};
      const gc = meta.customer_gc_code || meta.gc_code || meta.customer_code;
      if (gc) packageCustomerCodes.add(String(gc).normalize('NFKC').trim().toUpperCase().replace(/\s+/g, ''));
      const desc = p.description || meta.contents || meta.description;
      if (desc) packageContents.push(String(desc));
    }
    for (const item of cargoItems) {
      const gc = String(item.customer_gc_code || '').normalize('NFKC').trim().toUpperCase().replace(/\s+/g, '');
      if (gc) packageCustomerCodes.add(gc);
    }
    const customerGoodsCount = Number(s.customer_goods_count || s.customer_count || packageCustomerCodes.size || (s.customer_gc_code ? 1 : 0));
    const sentAt = dispatchStamp(s);
    const updatedAt = s.tracking_updated_at || s.updated_at || sentAt || s.created_at;
    const cargoItemContents = cargoItems.map(item => {
      const name = String(item.item_name || '').trim();
      const details = [];
      if (Number(item.quantity_pc || 0) > 0) details.push(`${Number(item.quantity_pc)} pc`);
      if (Number(item.box_count || 0) > 0) details.push(`${Number(item.box_count)} box`);
      return name ? `${name}${details.length ? ` (${details.join(', ')})` : ''}` : String(item.notes || '').trim();
    }).filter(Boolean);
    const contents = [...new Set([...cargoItemContents, ...packageContents, String(s.cargo_description || '').trim()].filter(Boolean))].slice(0, 12).join(' · ') || s.description || 'تێبینییەکی کاڵا تۆمار نەکراوە.';
    const etaMs = s.eta ? new Date(s.eta).getTime() : 0;
    const sla = etaMs ? Math.max(0, Math.min(100, Math.round(((etaMs - Date.now()) / (7 * 86400000)) * 100))) : null;
    const milestoneRows = flow.map((key, index) => {
      const event = ev.find(x => String(x.status_key || x.status || x.event_type) === key);
      const stamp = (key === 'in_transit' && sentAt) || s.step_dates?.[key] || event?.occurred_at || event?.created_at;
      const complete = Boolean(stamp) || index <= Math.max(Number(s.current_step_index ?? -1), flow.indexOf(status));
      return { key, complete, stamp, event };
    });
    const eventRows = ev.slice(0, 20).map(e => `<div class="timeline-row"><time>${esc(date(e.created_at||e.occurred_at))}</time><div><b>${esc(statusLabel(e.status_key||e.status)||e.event_type||'Event')}</b><span>${esc(e.location_label||e.location||e.note||'')}</span><small>${esc(e.created_by_name||'Operations')}</small></div></div>`).join('');
    const cargoItemRows = cargoItems.slice(0, 30).map((item, index) => {
      const details = [];
      if (item.customer_gc_code) details.push(String(item.customer_gc_code));
      if (Number(item.quantity_pc || 0) > 0) details.push(`${Number(item.quantity_pc)} pc`);
      if (Number(item.box_count || 0) > 0) details.push(`${Number(item.box_count)} box`);
      if (item.item_status) details.push(statusLabel(item.item_status));
      if (item.notes) details.push(String(item.notes));
      return `<div class="package-row"><span class="package-index">${String(index+1).padStart(2,'0')}</span><div><b${item.item_name ? ' translate="no" dir="auto"' : ''}>${esc(item.item_name || 'کاڵا')}</b><small>${esc(details.join(' · ') || 'وردەکاریی کاڵا تۆمار نەکراوە')}</small></div><span class="package-weight">${esc(item.weight_kg??'—')} kg</span></div>`;
    }).join('');
    const packageRows = packages.slice(0, 20).map((pkg, index) => { const meta = pkg.metadata && typeof pkg.metadata === 'object' ? pkg.metadata : {}; return `<div class="package-row"><span class="package-index">${String(index+1).padStart(2,'0')}</span><div><b>${esc(pkg.package_code||pkg.package_id||`Carton ${index+1}`)}</b><small>${esc(pkg.description||meta.contents||meta.customer_gc_code||'کارتۆن / پەکەجی بێ وەسف')}</small></div><span class="package-weight">${esc(pkg.weight_kg??'—')} kg</span></div>`; }).join('');
    const displayCartonCount = Math.max(Number(s.carton_count || 0), cargoItems.reduce((sum, item) => sum + Number(item.box_count || 0), 0), packages.length);
    const footer = `<button class="btn" data-close>داخستن</button>` + (canEditShipment() ? `
      ${next ? `<button class="btn primary" id="advanceShipment" data-next-status="${next}">→ ${statusLabel(next)}</button>` : ''}
      ${!['on_hold','cancelled','delivered'].includes(status) ? '<button class="btn danger" id="holdShipment">وەستاندن</button>' : ''}
      <button class="btn" id="editFromDetail">دەستکاری ورد</button>` : '');
    openModal(`وردەکاریی بار · ${s.customer_gc_code || s.tracking_id || ''}`, `<div class="shipment-command">
      <section class="shipment-command-banner"><div><div class="eyebrow">وردەکاری بار</div><h2>${esc(s.tracking_id||s.customer_gc_code||'بار')}</h2><p><bdi${s.customer_name ? ' translate="no"' : ''}>${esc(s.customer_name||'کڕیار نەناسراو')}</bdi> · ${esc(s.origin_warehouse||s.origin_key||'—')} → ${esc(s.destination_warehouse||s.dest_key||'—')}</p></div><div class="shipment-command-status"><span class="pill ${status==='delivered'?'mint':status==='cancelled'?'red':'warn'}">${esc(statusLabel(status))}</span><small>دوا نوێکردنەوە<br><b>${esc(date(updatedAt))}</b></small></div></section>
      <div class="shipment-command-kpis"><div><span>جۆری گواستنەوە</span><b>${esc(modeLabel(shipmentMode(s)))}</b></div><div><span>بەروار و کاتی ناردن</span><b data-dispatch>${esc(dispatchLabel(sentAt))}</b></div><div><span>شوێنی ئێستا</span><b>${esc(s.current_location_label||s.origin_warehouse||'—')}</b></div><div><span>کاتی پێشبینیکراوی گەیشتن</span><b>${esc(s.eta ? date(s.eta) : 'دیاری نەکراوە')}</b></div><div><span>کارتۆن / پاکەت</span><b>${number(displayCartonCount)} / ${number(packages.length)}</b></div><div><span>کێشی ژمێردراو</span><b>${esc(s.chargeable_weight_kg??s.weight_kg??'—')} kg</b></div></div>
      <section class="shipment-progress-panel"><div class="card-head"><div><div class="eyebrow">قۆناغەکان</div><h3>هەنگاوی بار</h3></div>${sla === null ? '<span class="pill">کاتی گەیشتن دیاری نەکراوە</span>' : `<span class="pill ${sla<25?'red':'mint'}">SLA ${sla}%</span>`}</div><div class="shipment-milestones">${milestoneRows.map((m,i)=>`<div class="shipment-milestone ${m.complete?'complete':''} ${m.key===status?'current':''}"><span>${m.complete?'✓':String(i+1)}</span><b>${statusLabel(m.key)}</b><small>${m.stamp ? esc(shortDate(m.stamp)) : m.complete ? 'بەروار نییە' : 'چاوەڕوان'}</small></div>`).join('')}</div></section>
      <div class="two-col">
      <section class="card"><div class="card-head"><h3>بار و دارایی</h3><span class="pill mint">${number(customerGoodsCount)} کڕیار</span></div><div class="detail-lines">${financeAccess ? `<p>کۆی بهای بار: <b>${money(s.total_amount||0,s.currency||'USD')}</b></p><p>پارەدراو: <b>${money(s.paid_amount||0,s.currency||'USD')}</b></p><p>ماوە: <b class="${Number(s.total_amount||0)>Number(s.paid_amount||0)?'text-danger':''}">${money(Math.max(0,Number(s.total_amount||0)-Number(s.paid_amount||0)),s.currency||'USD')}</b></p>` : ''}<p>کێشی ڕاستەقینە: <b>${esc(s.actual_weight_kg??s.weight_kg??'—')} kg</b></p><p>پێشینە: <b>${esc(s.priority||'normal')}</b></p></div></section>
      <section class="card"><div class="card-head"><h3>کاڵا و کارتۆن</h3><span class="pill">${number(packages.length)} پاکەت</span></div><p class="muted">${esc(contents)}</p><div class="package-list">${cargoItemRows}${packageRows}${!cargoItemRows && !packageRows ? '<div class="empty">هیچ وردەکاریی کاڵا / کارتۆن نییە.</div>' : ''}</div></section></div>
      <section class="card"><div class="card-head"><div><div class="eyebrow">دەستاودەستکردن</div><h3>مێژووی ڕووداوەکان</h3></div><span class="pill">${number(ev.length)} ڕووداو</span></div><div class="timeline">${eventRows || '<div class="empty">هێشتا ڕووداوێک تۆمار نەکراوە.</div>'}</div></section>${photos.length ? `
      <section class="card"><div class="card-head"><div><div class="eyebrow">بەڵگەی کۆگا</div><h3>وێنە و بەڵگە</h3></div><span class="pill mint">${number(photos.length)} وێنە</span></div><div class="photo-grid">${photos.slice(0,16).map(u=>`<a class="photo" href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(u)}" alt="Warehouse evidence"></a>`).join('')}</div></section>` : ''}</div>`, footer);
    document.getElementById('advanceShipment')?.addEventListener('click', () => updateShipmentFromDetail(id, next, `Lifecycle advance: ${statusLabel(next)}`, refresh, s.updated_at));
    document.getElementById('holdShipment')?.addEventListener('click', () => updateShipmentFromDetail(id, 'on_hold', 'بار بۆ پشکنینی ستاف وەستاندرا.', refresh, s.updated_at));
    document.getElementById('editFromDetail')?.addEventListener('click', () => editShipment(id, refresh, trigger));
    if (s.id && typeof window.gcOpenStaffWorkflowChain === 'function') {
      const target = document.getElementById('editFromDetail') || document.querySelector('#gcModal .modal-foot [data-close]');
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'btn'; button.textContent = 'زنجیرەی ئەم بارە';
      button.onclick = () => { closeModal(); void window.gcOpenStaffWorkflowChain({ shipmentId: String(s.id) }); };
      target?.before(button);
    }
  }

  window.gcOpenStaffShipmentDetail = (id) => shipDetail(id);

  async function updateShipmentFromDetail(id, nextStatus, note, refresh, expected_updated_at) {
    const footer = document.querySelector('#gcModal .modal-foot');
    if (!footer || footer.getAttribute('aria-busy') === 'true' || !canEditShipment()) return;
    footer.setAttribute('aria-busy','true');
    const actions = footer.querySelectorAll('button:not([data-close])');
    actions.forEach(button => { button.disabled = true; });
    try {
      await request(FN.shipmentControl, '/', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({data:{id, status:nextStatus, note, expected_updated_at}})});
      if (!footer.isConnected) return;
      closeModal();
      toast(`بار نوێکرایەوە: ${statusLabel(nextStatus)}`);
      await refresh?.();
    } catch (error) {
      if (!footer.isConnected) return;
      toast(error.message, 'bad');
      actions.forEach(button => { button.disabled = false; });
      footer.removeAttribute('aria-busy');
    }
  }


  function cargoItemRowHTML(item) {
    item = item || {};
    const selectedStatus = String(item.item_status || 'received_origin');
    const states = Array.from(new Set(STATUS.concat([selectedStatus])));
    const statusOptions = states.map(function(value) {
      return '<option value="' + esc(value) + '"' + (value === selectedStatus ? ' selected' : '') + '>' + esc(statusLabel(value)) + '</option>';
    }).join('');
    const currencies = ['USD','IQD','AED'];
    const currencyOptions = currencies.map(function(value) {
      const selected = String(item.currency || 'USD') === value ? ' selected' : '';
      return '<option value="' + value + '"' + selected + '>' + value + '</option>';
    }).join('');
    return '<div class="cargo-item-row" data-cargo-row data-item-id="' + esc(item.id || '') + '">' +
      '<div class="form-field"><label>ناوی کاڵا</label><input class="field" data-cargo-field="item_name" maxlength="200" value="' + esc(item.item_name || '') + '" placeholder="مۆبایل، جل، پارچە..."></div>' +
      '<div class="form-field"><label>کۆدی کڕیار</label><input class="field" data-cargo-field="customer_gc_code" list="gcCargoCustomerCodes" maxlength="40" value="' + esc(item.customer_gc_code || '') + '" placeholder="GC-1005"></div>' +
      '<div class="form-field"><label>دانە (pc)</label><input class="field" data-cargo-field="quantity_pc" type="number" min="0" step="1" value="' + esc(item.quantity_pc == null ? 0 : item.quantity_pc) + '"></div>' +
      '<div class="form-field"><label>کارتۆن</label><input class="field" data-cargo-field="box_count" type="number" min="0" step="1" value="' + esc(item.box_count == null ? 0 : item.box_count) + '"></div>' +
      '<div class="form-field"><label>کێش (kg)</label><input class="field" data-cargo-field="weight_kg" type="number" min="0" step="0.01" value="' + esc(item.weight_kg == null ? 0 : item.weight_kg) + '"></div>' +
      '<div class="form-field"><label>بەهای ڕاگەیەنراو</label><input class="field" data-cargo-field="declared_value" type="number" min="0" step="0.01" value="' + esc(item.declared_value == null ? 0 : item.declared_value) + '"></div>' +
      '<div class="form-field"><label>دراو</label><select class="field" data-cargo-field="currency">' + currencyOptions + '</select></div>' +
      '<div class="form-field"><label>دۆخی کاڵا</label><select class="field" data-cargo-field="item_status">' + statusOptions + '</select></div>' +
      '<div class="form-field cargo-item-notes"><label>تێبینی</label><input class="field" data-cargo-field="notes" maxlength="500" value="' + esc(item.notes || '') + '" placeholder="تێبینیی کاڵا"></div>' +
      '<button type="button" class="btn cargo-item-remove" data-remove-cargo-item aria-label="لابردنی کاڵا">لابردن</button>' +
    '</div>';
  }

  function cargoCustomerDatalistOptions() {
    const customers = Array.isArray(state.data.customers) ? state.data.customers : [];
    const seen = new Set();
    return customers.map(function(customer) {
      const code = String(customer.gc_code || customer.code || customer.customer_gc_code || '')
        .normalize('NFKC').trim().toUpperCase().replace(/\s+/g, '');
      if (!/^GC-[A-Z0-9-]{2,30}$/.test(code) || seen.has(code)) return '';
      seen.add(code);
      const name = String(customer.name || customer.full_name || '').trim();
      return '<option value="' + esc(code) + '" label="' + esc(name || code) + '"></option>';
    }).join('');
  }

  function refreshCargoCustomerDatalist() {
    const datalist = document.getElementById('gcCargoCustomerCodes');
    if (datalist) datalist.innerHTML = cargoCustomerDatalistOptions();
    if (Array.isArray(state.data.customers) && state.data.customers.length) return;
    ops('customers').then(function(result) {
      state.data.customers = Array.isArray(result.items) ? result.items : [];
      const activeDatalist = document.getElementById('gcCargoCustomerCodes');
      if (activeDatalist) activeDatalist.innerHTML = cargoCustomerDatalistOptions();
    }).catch(function() {});
  }

  function cargoItemEditorHTML(items, defaultGcCode) {
    const rows = Array.isArray(items) && items.length ? items : [{ customer_gc_code: defaultGcCode || '' }];
    return '<section class="cargo-items-editor form-field full">' +
      '<div class="cargo-items-head"><div><strong>ناوەڕۆکی وردی کاڵا</strong><small>بۆ هەر جۆر کاڵا یەک ڕیز زیاد بکە؛ کۆدی GC بۆ هەر کڕیارێک بە جیاوازی تۆمار دەکرێت.</small></div>' +
      '<button type="button" class="btn" id="addCargoItem">+ زیادکردنی کاڵا</button></div>' +
      '<input type="hidden" id="deletedCargoItemIds" value="[]">' +
      '<datalist id="gcCargoCustomerCodes">' + cargoCustomerDatalistOptions() + '</datalist>' +
      '<div class="cargo-items-list" id="cargoItemsList">' + rows.map(cargoItemRowHTML).join('') + '</div></section>';
  }

  function hasCargoData(row) {
    if (row.dataset.itemId) return true;
    return Array.from(row.querySelectorAll('[data-cargo-field]')).some(field => {
      const key = field.dataset.cargoField;
      return key === 'item_name' || key === 'notes' ? text(field.value) !== ''
        : field.type === 'number' && Number(field.value) !== 0;
    });
  }

  function bindCargoEditor(defaultGcCode) {
    const list = document.getElementById('cargoItemsList');
    if (!list) return;
    refreshCargoCustomerDatalist();
    const form = list.closest('form');
    const status = form.elements.namedItem('status');
    const cartons = form.elements.namedItem('carton_count');
    let manualCount = cartons.value;
    const syncTotals = () => {
      const boxes = Array.from(list.querySelectorAll('[data-cargo-field="box_count"]'));
      const sum = boxes.reduce((total, box) => total + Number(box.value || 0), 0);
      const automatic = sum > 0 || (status && (Array.from(list.children).some(hasCargoData) || readDeletedCargoIds().length > 0));
      if (!cartons.readOnly) manualCount = cartons.value;
      cartons.readOnly = Boolean(automatic);
      cartons.value = automatic ? String(sum) : manualCount;
      cartons.previousElementSibling.textContent = automatic ? 'کۆی کارتۆن لە ڕیزەکان' : 'کۆی کارتۆن';
    };
    const syncRows = () => {
      associateFieldLabels(list);
      // When editing, the server always mirrors the shipment status on its rows.
      if (status) list.querySelectorAll('[data-cargo-field="item_status"]').forEach(field => {
        field.disabled = true;
        field.value = status.value;
      });
      syncTotals();
    };
    syncRows();
    status?.addEventListener('change', syncRows);
    list.addEventListener('input', syncTotals);
    const add = document.getElementById('addCargoItem');
    if (add) add.onclick = function() {
      list.insertAdjacentHTML('beforeend', cargoItemRowHTML({ customer_gc_code: defaultGcCode || '' }));
      syncRows();
      list.lastElementChild.querySelector('input')?.focus();
    };
    list.addEventListener('click', function(event) {
      const button = event.target && event.target.closest ? event.target.closest('[data-remove-cargo-item]') : null;
      if (!button) return;
      const row = button.closest('[data-cargo-row]');
      if (!row) return;
      const id = String(row.dataset.itemId || '').trim();
      if (id && !window.confirm(uiText('ئەم ڕیزی کاڵایە لە داتابەیسدا دەسڕدرێتەوە. دڵنیایت؟'))) return;
      if (id) {
        const hidden = document.getElementById('deletedCargoItemIds');
        let ids = [];
        try { ids = JSON.parse(hidden && hidden.value || '[]'); } catch (_) { ids = []; }
        if (!ids.includes(id)) ids.push(id);
        if (hidden) hidden.value = JSON.stringify(ids);
      }
      row.remove();
      if (!list.querySelector('[data-cargo-row]')) {
        list.insertAdjacentHTML('beforeend', cargoItemRowHTML({ customer_gc_code: defaultGcCode || '' }));
      }
      syncRows();
      add?.focus();
    });
  }

  function collectCargoItems(defaultGcCode) {
    const rows = Array.from(document.querySelectorAll('#cargoItemsList [data-cargo-row]'));
    const result = [];
    rows.forEach(function(row) {
      const field = function(name) {
        const element = row.querySelector('[data-cargo-field="' + name + '"]');
        return element ? String(element.value || '').trim() : '';
      };
      const itemName = field('item_name');
      const rawGcCode = field('customer_gc_code');
      const gcCode = (rawGcCode || String(defaultGcCode || '')).trim().toUpperCase().replace(/\s+/g, '');
      const notes = field('notes');
      const quantity = Number(field('quantity_pc') || 0);
      const boxes = Number(field('box_count') || 0);
      const weight = Number(field('weight_kg') || 0);
      const declared = Number(field('declared_value') || 0);
      if (!row.dataset.itemId && !itemName && !notes && quantity === 0 && boxes === 0 && weight === 0 && declared === 0) return;
      if (!itemName) throw new Error('ناوی کاڵا بۆ هەر ڕیزی پڕکراو پێویستە.');
      if (!gcCode) throw new Error('کۆدی GC بۆ هەر کاڵایەک پێویستە.');
      if (![quantity, boxes, weight, declared].every(Number.isFinite) || quantity < 0 || boxes < 0 || weight < 0 || declared < 0 || !Number.isInteger(quantity) || !Number.isInteger(boxes)) {
        throw new Error('ژمارەی دانە، کارتۆن، کێش و بەها دەبێت دروست و نەرێنی نەبن.');
      }
      const item = {
        item_name: itemName,
        customer_gc_code: gcCode,
        quantity_pc: quantity,
        box_count: boxes,
        weight_kg: weight,
        declared_value: declared,
        currency: field('currency') || 'USD',
        item_status: field('item_status') || 'received_origin',
        notes: notes || null
      };
      if (row.dataset.itemId) item.id = row.dataset.itemId;
      result.push(item);
    });
    if (result.length > 100) throw new Error('لە هەر بارێکدا زۆرترین 100 ڕیزی کاڵا ڕێگەپێدراوە.');
    return result;
  }

  function readDeletedCargoIds() {
    try {
      const hidden = document.getElementById('deletedCargoItemIds');
      const value = JSON.parse(hidden && hidden.value || '[]');
      return Array.isArray(value) ? value.filter(function(id) { return typeof id === 'string'; }) : [];
    } catch (_) { return []; }
  }

  function newShipmentModal(refresh) {
    if (!canCreateShipment()) return;
    openModal('دروستکردنی بار',
      '<form id="shipForm" class="form-grid">' +
      '<div class="form-field"><label>کۆدی کڕیار (GC)</label><input class="field" name="customer_gc_code" list="gcCargoCustomerCodes" required placeholder="GC-1005"></div>' +
      '<div class="form-field"><label>کۆدی بەدواداچوون</label><input class="field" name="tracking_id" required placeholder="GC-2026-0001"></div>' +
      '<div class="form-field"><label>جۆری گواستنەوە</label><select class="field" name="transport_mode">' + MODES.map(function(x) { return '<option value="' + x + '">' + modeLabel(x) + '</option>'; }).join('') + '</select></div>' +
      '<div class="form-field"><label>کۆی کارتۆن</label><input class="field" name="carton_count" type="number" min="0" step="1" value="1"></div>' +
      '<div class="form-field"><label>کۆگای سەرچاوە</label><input class="field" name="origin_warehouse" placeholder="China"></div>' +
      '<div class="form-field"><label>کۆگای مەبەست</label><input class="field" name="destination_warehouse" value="Erbil"></div>' +
      '<div class="form-field"><label>کێشی ڕاستەقینە (kg)</label><input class="field" name="actual_weight_kg" type="number" min="0" step="0.01"></div>' +
      '<div class="form-field"><label>درێژی (cm)</label><input class="field" name="length_cm" type="number" min="0" step="0.01"></div>' +
      '<div class="form-field"><label>پانی (cm)</label><input class="field" name="width_cm" type="number" min="0" step="0.01"></div>' +
      '<div class="form-field"><label>بەرزی (cm)</label><input class="field" name="height_cm" type="number" min="0" step="0.01"></div>' +
      '<div class="form-field full"><label>تێبینی گشتیی بار</label><textarea class="field" name="cargo_description" placeholder="تێبینی یان کورتەی ناوەڕۆکی بار"></textarea></div>' +
      cargoItemEditorHTML([], '') + '</form>',
      '<button class="btn" data-close>هەڵوەشاندنەوە</button><button class="btn primary" id="saveShip">دروستکردن</button>');
    bindCargoEditor('');
    document.getElementById('saveShip').onclick = async function() {
      const button = document.getElementById('saveShip');
      const form = document.getElementById('shipForm');
      if (!form.reportValidity()) return;
      if (button) button.disabled = true;
      try {
        const d = Object.fromEntries(new FormData(form));
        d.cargo_items = collectCargoItems(d.customer_gc_code);
        if (!d.cargo_description && d.cargo_items.length) {
          d.cargo_description = d.cargo_items.map(function(item) { return item.item_name + ' (' + item.quantity_pc + ' pc, ' + item.box_count + ' box)'; }).join(', ');
        }
        const r = await request(FN.shipmentCreate, '/', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({data:{...d,status:'received_origin'}}) });
        if (!button.isConnected) return;
        closeModal();
        toast('بارەکە و لیستی کاڵاکان تۆمار کران');
        await refresh?.();
        return r;
      } catch (e) {
        if (!button.isConnected) return;
        toast(e.message, 'bad');
        if (button) button.disabled = false;
      }
    };
  }

  async function editShipment(id, refresh, trigger) {
    if (!canEditShipment()) return;
    const details = await readShipment(id, () => editShipment(id, refresh, trigger), trigger);
    if (!details) return;
    const s = details.shipment;
    const cargoItems = details.cargo_items;
    const options = (values, current, label) => (values.includes(current) ? values : [current, ...values])
      .map(value => `<option value="${esc(value)}"${value === current ? ' selected' : ''}>${esc(label(value))}</option>`).join('');
    openModal('دەستکاری · ' + (s.customer_gc_code || s.tracking_id || ''),
      '<form id="shipEdit" class="form-grid">' +
      '<input type="hidden" name="id" value="' + esc(s.id) + '">' +
      '<input type="hidden" name="customer_gc_code" value="' + esc(s.customer_gc_code || '') + '">' +
      '<div class="form-field"><label>دۆخی بار</label><select class="field" name="status">' + options(STATUS, shipmentStatus(s), statusLabel) + '</select></div>' +
      '<div class="form-field"><label>جۆری گواستنەوە</label><select class="field" name="transport_mode">' + options(MODES, shipmentMode(s), modeLabel) + '</select></div>' +
      '<div class="form-field"><label>کۆگای سەرچاوە</label><input class="field" name="origin_warehouse" value="' + esc(s.origin_warehouse || s.origin_key || '') + '"></div>' +
      '<div class="form-field"><label>کۆگای مەبەست</label><input class="field" name="destination_warehouse" value="' + esc(s.destination_warehouse || s.dest_key || 'Erbil') + '"></div>' +
      '<div class="form-field dispatch-field"><label>بەروار و کاتی ناردن</label><input class="field" type="datetime-local" dir="ltr" name="dispatched_at" value="' + esc(datetimeLocal(dispatchStamp(s))) + '" aria-describedby="dispatchZone"><small id="dispatchZone">بە کاتی ئامێرەکەت · <bdi dir="ltr">' + esc(Intl.DateTimeFormat().resolvedOptions().timeZone) + '</bdi></small></div>' +
      '<div class="form-field"><label>کۆی کارتۆن</label><input class="field" name="carton_count" type="number" min="0" step="1" value="' + esc(s.carton_count == null ? 0 : s.carton_count) + '"></div>' +
      '<div class="form-field"><label>کێشی ڕاستەقینە (kg)</label><input class="field" name="actual_weight_kg" type="number" min="0" step="0.01" value="' + esc(s.actual_weight_kg == null ? (s.weight_kg == null ? '' : s.weight_kg) : s.actual_weight_kg) + '"></div>' +
      '<div class="form-field"><label>درێژی (cm)</label><input class="field" name="length_cm" type="number" min="0" step="0.01" value="' + esc(s.length_cm == null ? '' : s.length_cm) + '"></div>' +
      '<div class="form-field"><label>پانی (cm)</label><input class="field" name="width_cm" type="number" min="0" step="0.01" value="' + esc(s.width_cm == null ? '' : s.width_cm) + '"></div>' +
      '<div class="form-field"><label>بەرزی (cm)</label><input class="field" name="height_cm" type="number" min="0" step="0.01" value="' + esc(s.height_cm == null ? '' : s.height_cm) + '"></div>' +
      '<div class="form-field full"><label>تێبینی گشتیی بار</label><textarea class="field" name="cargo_description">' + esc(s.cargo_description || '') + '</textarea></div>' +
      cargoItemEditorHTML(cargoItems, s.customer_gc_code || '') + '</form>',
      '<button class="btn" data-close>هەڵوەشاندنەوە</button><button class="btn primary" id="saveShipEdit">پاشەکەوت</button>');
    bindCargoEditor(s.customer_gc_code || '');
    const form = document.getElementById('shipEdit');
    const initial = Object.fromEntries(new FormData(form));
    // Omit untouched fields. Posting a minute-resolution input would overwrite
    // seconds; an empty cargo array would zero counts on a shipment without rows.
    const cargoSnapshot = () => JSON.stringify(Array.from(form.querySelectorAll('[data-cargo-row]'))
      .filter(hasCargoData).map(row => [row.dataset.itemId,
        ...Array.from(row.querySelectorAll('[data-cargo-field]:not(:disabled)'), field => field.value)]));
    const initialCargo = cargoSnapshot();
    document.getElementById('saveShipEdit').onclick = async function() {
      const button = document.getElementById('saveShipEdit');
      if (!form.reportValidity()) return;
      if (button) button.disabled = true;
      try {
        const d = { id: s.id };
        for (const [name, value] of new FormData(form)) {
          if (name !== 'id' && name !== 'customer_gc_code' && value !== initial[name]) d[name] = value;
        }
        if (cargoSnapshot() !== initialCargo || readDeletedCargoIds().length) {
          const items = collectCargoItems(s.customer_gc_code || '');
          const removed = readDeletedCargoIds();
          if (items.length || removed.length) {
            d.cargo_items = items;
            d.deleted_cargo_item_ids = removed;
          }
        }
        if (Object.keys(d).length === 1) {
          toast('هیچ گۆڕانکارییەک نییە.');
          return;
        }
        if (d.dispatched_at) {
          const dispatchDate = new Date(d.dispatched_at);
          if (datetimeLocal(dispatchDate) !== d.dispatched_at) throw new Error('بەرواری ناردن دروست نییە');
          d.dispatched_at = dispatchDate.toISOString();
        } else if (d.dispatched_at === '') {
          d.dispatched_at = null;
        }
        if (s.updated_at) d.expected_updated_at = s.updated_at;
        await request(FN.shipmentControl, '/', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({data:d}) });
        if (!button.isConnected) return;
        closeModal();
        toast('زانیاریی بارەکە پاشەکەوت کرا.');
        await refresh?.();
      } catch (e) {
        if (!button.isConnected) return;
        toast(e.message, 'bad');
      } finally {
        if (button.isConnected) button.disabled = false;
      }
    };
  }

  // Only the foreground console checks the lightweight counter. Keep the last
  // verified list in place while somebody is reading or inspecting a request.
  let inboxBundle;
  function staffAlertModule() {
    // Only retry the static asset. A dropped acknowledgement is never replayed.
    if (!inboxBundle) {
      const path='/app/staff-alert-inbox.js?v=20270101-inbox-1';
      inboxBundle=import(path).catch(error=>{
        if (error?.name!=='TypeError') throw error;
        return import(path+'&gc_asset_retry=1');
      });
      inboxBundle.catch(()=>{ inboxBundle=null; });
    }
    return inboxBundle;
  }
  let stopStaffBell, refreshOverviewAlerts, alertSerial=0, lastAlertCheck=0;
  async function staffAlertPage(filter, before=null) {
    const owner=window.gcStaffIdentity, ticket=++alertSerial;
    const current=()=>owner && owner===window.gcStaffIdentity && owner.id===state.staff?.id;
    const query=new URLSearchParams({kind:'alerts',inbox:filter,v:'2'});
    if (before) {
      query.set('before',before.id);
      if (before.source) query.set('source',before.source);
    }
    lastAlertCheck=Date.now();
    try {
      const [mod,result]=await Promise.all([staffAlertModule(),request(FN.operations,'/?'+query,{},owner)]);
      if (!current()) throw Error('Unauthorized');
      const page=mod.checkedPage(result,owner,filter,before);
      if (ticket===alertSerial) {
        const signature=mod.signature(page);
        const changed=state.data.alertsDown || state.data.alertSignature!==signature;
        state.data.alertSignature=signature;
        state.data.alertsUnread=page.unread;
        state.data.alertPriority=page.priority||0;
        state.data.alertsDown=false;
        updateBadges();
        if (filter==='summary') {
          redrawStaffAlerts?.summary?.(page);
          if (changed) refreshOverviewAlerts?.();
        }
      }
      return page;
    } catch (err) {
      if (current() && ticket===alertSerial) {
        state.data.alertsDown=true;
        updateBadges();
        if (filter==='summary') redrawStaffAlerts?.summary?.(null);
      }
      throw err;
    }
  }
  function watchStaffBell() {
    stopStaffBell?.();
    const owner=window.gcStaffIdentity;
    lastAlertCheck=0;
    Object.assign(state.data,{alerts:[],alertsUnread:undefined,alertPriority:0,alertSignature:'',alertsDown:false});
    const check=()=>{
      if (!owner || owner!==window.gcStaffIdentity || !document.getElementById('logoutBtn') ||
          document.hidden || Date.now()-lastAlertCheck<45000) return;
      void staffAlertPage('summary').catch(()=>{});
    };
    const interval=setInterval(check,60000);
    document.addEventListener('visibilitychange',check);
    window.addEventListener('online',check);
    stopStaffBell=()=>{
      clearInterval(interval);
      document.removeEventListener('visibilitychange',check);
      window.removeEventListener('online',check);
      ++alertSerial;
      stopStaffBell=null;
    };
    // A direct link to any other tool bypasses the dashboard's initial read.
    if (!['alerts','overview'].includes(requestedStaffTab())) check();
  }
  // Keep the staff bell and Dubai receipt status independent, including on a slow connection.
  let redrawStaffAlerts = null;
  let focusAlertId = '';
  function renderAlerts() {
    const root = document.getElementById('view'), staff = state.staff, owner=window.gcStaffIdentity, load = activeTabLoadId, focusId = focusAlertId;
    focusAlertId = '';
    const active = () => load===activeTabLoadId && state.tab==='alerts' && staff===state.staff && owner===window.gcStaffIdentity && root.isConnected;
    const loading = () => finPick('بارکردن…','جارٍ التحميل…','Loading…');
    root.innerHTML = '<section class="card gc-staff-inbox" translate="no" id="gcStaffInbox" aria-busy="true"></section>'+
      '<div id="gcDubaiAlertsSlot" tabindex="-1"></div>';
    mountRequestSwitch(root, 'alerts');
    const host = document.getElementById('gcStaffInbox');
    const slot = document.getElementById('gcDubaiAlertsSlot');
    const failed = (box, retry) => {
      if (!active()) return;
      box.setAttribute('aria-busy','false');
      box.innerHTML = '<div class="empty" role="alert"><strong>'+finPick('ئەم لیستە بار نەبوو','تعذّر تحميل القائمة','Could not load this list')+
        '</strong> <button class="btn" data-retry type="button">'+finPick('دووبارە هەوڵ بدەوە','إعادة المحاولة','Try again')+'</button></div>';
      box.querySelector('button').onclick = retry;
    };
    const inbox = async () => {
      host.textContent=loading();
      try {
        const {mount} = await staffAlertModule();
        if (!active()) return;
        redrawStaffAlerts = mount({host,active,owner,read:staffAlertPage,esc,date,uiText,focusId,
          openQuote:id=>{if(active()){focusQuoteId=id;void loadTab('requests',true);}},
          legacyPersonal:()=>request(FN.account,'/?kind=notification',{},owner),
          acknowledge:async (id,source,combined)=>{
            const {data,error}=await getSessionSafely();
            if (error||!active()||data?.session?.user?.id!==owner.id) throw Error('Unauthorized');
            const personal=!combined&&source==='personal';
            const body=combined?{action:'staff_inbox_read',data:{id,source}}:
              personal?{kind:'notification',action:'update',data:{id}}:{action:'alert_read',data:{id}};
            return request(personal?FN.account:FN.operations,'/',{method:'POST',
              headers:{'Content-Type':'application/json'},body:JSON.stringify(body)},owner);
          }});
      } catch { failed(host,inbox); }
    };
    const dubai = async () => {
      slot.textContent=loading();
      slot.setAttribute('aria-busy','true');
      try {
        await renderDubaiAlerts(slot);
        if (!active()) return;
        slot.setAttribute('aria-busy','false');
        window.gcBusiness?.mount(root,'alerts');
      } catch {failed(slot,dubai)}
    };
    void inbox();
    void dubai();
  }

  async function renderDubaiAlerts(view) {
    // Customer-facing alerts are driven by actual Dubai warehouse receipts.
    // The receiving Edge Function enforces staff authentication and branch scope.
    const renderId = activeTabLoadId;
    const response = await request(FN.warehouse, '/');
    if (renderId !== activeTabLoadId || state.tab !== 'alerts') return;
    if (!Array.isArray(response?.items)) {
      throw new Error('لیستی وەرگیراوەکانی کۆگا بە تەواوی نەگەیشت. دووبارە هەوڵ بدەرەوە.');
    }
    const receipts = response.items;
    state.data.receipts = receipts;

    // A dismissal is scoped to one receipt. Keep the warehouse record and
    // subsequent alerts for the same customer, even if label data is reused.
    const alerts = receipts
      .filter((item) => isDubaiLocation(item.location || item.source_warehouse || item.warehouse))
      .filter((item) => {
        const dismissal = item.label_metadata?.staff_alert_dismissal;
        return !item.id || dismissal?.receipt_id !== item.id || !dismissal.dismissed_at;
      })
      .sort((a, b) => new Date(b.received_at || b.scanned_at || b.created_at || 0).getTime()
        - new Date(a.received_at || a.scanned_at || a.created_at || 0).getTime());

    const statusFor = (item) => {
      const status = text(item.notification_status || 'unknown').toLowerCase();
      if (status === 'notified') return {
        key: 'registered', tone: 'green', label: 'لە هەژماری کڕیار تۆمارکراوە',
        detail: 'تۆماری ئاگادارکردنەوە بۆ هەمان خاوەنی ئەم GC code ـە دۆزرایەوە.'
      };
      if (status === 'account_unlinked') return {
        key: 'unlinked', tone: 'red', label: 'هەژماری کڕیار پەیوەست نییە',
        detail: 'پێویستە خاوەندارێتیی هەژمار پشتڕاست بکرێتەوە و پاشان هەژمارەکە ببەسترێتەوە.'
      };
      if (status === 'in_app_disabled') return {
        key: 'attention', tone: 'amber', label: 'ئاگادارکردنەوەی ناوخۆیی داخراوە',
        detail: 'ڕێکخستنی ئاگادارکردنەوەی هەژماری کڕیار پشکنین بکە.'
      };
      if (status === 'failed' || status === 'retry') return {
        key: 'attention', tone: 'red', label: 'ئاگادارکردنەوە پێویستی بە دووبارەکردنەوە هەیە',
        detail: 'وردەکاریی تۆمارەکە بکەرەوە و ئاگادارکردنەوەکە دووبارە هەوڵ بدە.'
      };
      if (status === 'pending') return {
        key: 'attention', tone: 'amber', label: 'ئاگادارکردنەوە چاوەڕوانە',
        detail: 'تۆماری ئاگادارکردنەوەی کڕیار نەدۆزرایەوە؛ وردەکاریی تۆمارەکە بپشکنە.'
      };
      return {
        key: 'attention', tone: 'amber', label: 'دۆخی ئاگادارکردنەوە پشکنین بکرێت',
        detail: 'دۆخی ئاگادارکردنەوە لە خزمەتگوزاری وەرگرتنی کۆگا بە دڵنیایی دیاری نەکراوە.'
      };
    };

    if (!view.isConnected) return;
    const registeredCount = alerts.filter((item) => statusFor(item).key === 'registered').length;
    const unlinkedCount = alerts.filter((item) => statusFor(item).key === 'unlinked').length;
    const attentionCount = alerts.length - registeredCount - unlinkedCount;
    const needsAttention = unlinkedCount + attentionCount;
    const metric = (label, value, detail, tone) =>
      '<article class="gc-live-wh-metric ' + (tone || '') + '">' +
        '<span>' + esc(label) + '</span><strong>' + esc(number(value)) + '</strong>' +
        '<small>' + esc(detail || '') + '</small></article>';

    view.innerHTML =
      '<section class="gc-live-wh-workspace gc-staff-dubai-alert-center">' +
        '<header class="gc-live-wh-hero">' +
          '<div class="gc-live-wh-hero-main">' +
            '<span class="gc-live-wh-eyebrow">کۆگای دوبەی</span>' +
            '<h1>ئاگادارییەکانی کڕیاران</h1>' +
            '<p>کاڵا وەرگیراوەکان و دۆخی ئاگادارکردنەوەی هەر کڕیارێک بپشکنە.</p>' +
          '</div>' +
          '<div class="gc-live-wh-hero-actions">' +
            '<button class="btn primary" id="gcDubaiAlertOpenWarehouse" type="button">＋ تۆمارکردنی کاڵای نوێ</button>' +
            '<button class="btn" id="gcDubaiAlertRefresh" type="button">↻ نوێکردنەوە</button>' +
          '</div>' +
        '</header>' +
        '<div class="gc-live-wh-metrics">' +
          metric('هەموو ئاگادارییەکان', alerts.length, 'کۆگای دوبەی', '') +
          metric('تۆمارکراو', registeredCount, 'لە هەژماری کڕیار', 'teal') +
          metric('بێ پەیوەندی', unlinkedCount, 'هەژمار نەبەستراوەتەوە', unlinkedCount ? 'red' : '') +
          metric('پشکنینی تر', attentionCount, 'دۆخی ئاگادارکردنەوە', attentionCount ? 'amber' : 'green') +
        '</div>' +
        '<div class="gc-live-wh-toolbar">' +
          '<label class="gc-live-wh-search"><span>گەڕان</span><input class="field" id="gcDubaiAlertSearch" type="search" autocomplete="off" placeholder="کۆدی GC، کڕیار، گرووپ یان تراکینگ" aria-label="گەڕان لە ئاگادارکردنەوەکانی دوبەی"></label>' +
          '<label><span>دۆخی ئاگاداری</span><select class="field" id="gcDubaiAlertFilter">' +
            '<option value="action"' + (needsAttention ? ' selected' : '') + '>پێویست بە بەدواداچوون (' + number(needsAttention) + ')</option>' +
            '<option value="all"' + (needsAttention ? '' : ' selected') + '>هەموو دۆخەکان</option>' +
            '<option value="unlinked">هەژمار پەیوەست نییە</option>' +
            '<option value="registered">لە هەژماری کڕیار تۆمارکراوە</option>' +
          '</select></label>' +
        '</div>' +
        '<div class="gc-live-wh-count" id="gcDubaiAlertCount" aria-live="polite"></div>' +
        '<div class="gc-live-wh-list" id="gcDubaiAlertList" aria-live="polite"></div>' +
        '<p class="muted">دۆخی تۆمارکردنی ئاگاداری لە هەژماری کڕیار لێرە دەردەکەوێت. بۆ دڵنیابوون لە گەیشتنی پەیامی واتساپ یان پەیامێکی دەرەکی، دۆخی گەیاندن لای دابینکەری خزمەتگوزارییەکە بپشکنە.</p>' +
      '</section>';

    const list = document.getElementById('gcDubaiAlertList');
    const resultCount = document.getElementById('gcDubaiAlertCount');

    const draw = () => {
      const query = text(document.getElementById('gcDubaiAlertSearch')?.value).toLocaleLowerCase();
      const filter = document.getElementById('gcDubaiAlertFilter')?.value || 'all';
      const rows = alerts.filter((item) => {
        const status = statusFor(item);
        const searchText = [
          item.gc_code, item.gc_code_detected, item.customer_name, item.batch_code,
          item.barcode, item.scan_code, item.label_metadata?.tracking_number,
          ...(Array.isArray(item.cartons) ? item.cartons.map(carton => carton?.gc_code) : []),
          item.location, item.source_warehouse,
          item.warehouse, item.product_type, item.description, item.notes
        ].map((value) => String(value || '')).join(' ').toLocaleLowerCase();
        return (!query || searchText.includes(query))
          && (filter === 'all'
            || (filter === 'registered' && status.key === 'registered')
            || (filter === 'unlinked' && status.key === 'unlinked')
            || (filter === 'action' && status.key !== 'registered'));
      });

      resultCount.textContent = number(rows.length) + ' / ' + number(alerts.length) + ' ئاگاداریی دوبەی';
      if (!rows.length) {
        const message = alerts.length
          ? 'هیچ تۆمارێک لەگەڵ ئەم گەڕان و فلتەرەدا نەدۆزرایەوە.'
          : 'ئێستا هیچ ئاگادارییەکی کۆگای دوبەی نییە.';
        list.innerHTML =
          '<div class="gc-live-wh-empty"><span>ناوەندی ئاگاداریی دوبەی</span>' +
            '<h3>' + esc(message) + '</h3>' +
            (alerts.length
              ? '<button class="btn" type="button" data-dubai-alert-reset>پیشاندانی هەموو تۆمارەکان</button>'
              : '<p>دوای تۆمارکردنی کاڵا لە کۆگا، دۆخی ئاگادارکردنەوەی کڕیار لێرە دەردەکەوێت.</p>' +
                '<button class="btn primary" type="button" data-dubai-alert-open-warehouse>کردنەوەی بەشی کۆگا</button>') +
          '</div>';
      } else {
        list.innerHTML = rows.map((item) => {
          const status = statusFor(item);
          const code = item.gc_code_detected || item.gc_code || (Array.isArray(item.cartons) && item.cartons.find(carton => carton?.gc_code)?.gc_code) || 'کۆدی GC تۆمار نەکراوە';
          const location = item.location || item.source_warehouse || item.warehouse || '—';
          const received = item.received_at || item.scanned_at || item.created_at;
          const batch = item.batch_code || '—';
          const cartonCount = item.carton_count ?? item.cartons?.length ?? 0;
          const photoUrls = (Array.isArray(item.photos) ? item.photos : [])
            .filter((url) => String(url || '').startsWith('https://')).slice(0, 3);
          const photosHTML = photoUrls.length
            ? '<div style="display:flex;align-items:center;flex-wrap:wrap;gap:7px">' +
              photoUrls.map((url, index) =>
                '<a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer" aria-label="کردنەوەی وێنەی بەڵگە ' + (index + 1) + '" style="display:block;width:64px;height:64px;border:1px solid #dce8ed;border-radius:10px;overflow:hidden">' +
                  '<img src="' + esc(url) + '" alt="وێنەی بەڵگە ' + (index + 1) + '" loading="lazy" style="width:100%;height:100%;object-fit:cover">' +
                '</a>'
              ).join('') +
              (item.photos.length > 3 ? '<span class="gc-live-wh-badge">+' + number(item.photos.length - 3) + ' وێنەی تر</span>' : '') +
              '</div>'
            : '<p class="muted">وێنەی بەڵگە بەردەست نییە. وردەکاریی تۆمارەکە بپشکنە.</p>';
          const linkedMarkup = item.account_linked === true
            ? '<span class="gc-live-wh-badge green">هەژماری GC پەیوەستە</span>'
            : '<span class="gc-live-wh-badge red">هەژماری GC پەیوەست نییە</span>';
          return '<article class="gc-live-wh-card ' + (status.key === 'registered' ? '' : 'needs-attention') + '">' +
            '<div class="gc-live-wh-card-head">' +
              '<div class="gc-live-wh-id"><span>وەرگرتنی دوبەی · کڕیار</span><strong dir="auto">' + esc(code) + '</strong>' +
                '<small>' + esc(item.customer_name || 'ناوی کڕیار لەم تۆمارەدا نییە') + '</small></div>' +
              '<div class="gc-live-wh-status"><span class="gc-live-wh-badge ' + status.tone + '">' + esc(status.label) + '</span>' +
                '<span class="gc-live-wh-badge">دوبەی</span></div>' +
            '</div>' +
            '<div class="gc-live-wh-facts">' +
              '<div><span>بەرواری وەرگرتن</span><strong>' + esc(received ? date(received) : '—') + '</strong></div>' +
              '<div><span>کارتۆن</span><strong>' + esc(number(cartonCount)) + '</strong></div>' +
              '<div><span>وێنە</span><strong>' + esc(number(Array.isArray(item.photos) ? item.photos.length : 0)) + '</strong></div>' +
              '<div><span>هەژماری کڕیار</span><strong>' + (item.account_linked === true ? 'پەیوەستە' : 'پشکنین') + '</strong></div>' +
            '</div>' +
            '<div class="gc-live-wh-details">' +
              '<span><span>شوێنی کۆگا</span><b>' + esc(location) + '</b></span>' +
              '<span><span>گرووپ</span><b dir="auto">' + esc(batch) + '</b></span>' +
              '<span><span>تراکینگ / سکان</span><b dir="auto">' + esc(item.scan_code || item.barcode || item.label_metadata?.tracking_number || '—') + '</b></span>' +
              '<span><span>ناوەڕۆکی کاڵا</span><b>' + esc(item.product_type || item.description || item.notes || '—') + '</b></span>' +
            '</div>' +
            '<div class="gc-live-wh-linkstate">' + linkedMarkup + '<small>' + esc(status.detail) + '</small></div>' +
            photosHTML +
            (item.photo_signing_warning ? '<p class="muted" role="status">لینکی وێنەکان ئامادە نەبوو. لە وردەکاریی تۆمارەکە پشکنینی بکە.</p>' : '') +
            '<div class="gc-live-wh-actions"><button class="btn primary" type="button" data-dubai-alert-receipt="' + esc(item.id) + '">وردەکاری، وێنە و دووبارە ناردن</button></div>' +
          '</article>';
        }).join('');
      }

      list.querySelectorAll('[data-dubai-alert-receipt]').forEach((button) => {
        button.addEventListener('click', () => receiptDetail(button.dataset.dubaiAlertReceipt));
      });
      list.querySelectorAll('[data-dubai-alert-open-warehouse]').forEach((button) => {
        button.addEventListener('click', () => openWarehouseReceipts('dubai'));
      });
      list.querySelector('[data-dubai-alert-reset]')?.addEventListener('click', () => {
        const search = document.getElementById('gcDubaiAlertSearch');
        search.value = '';
        document.getElementById('gcDubaiAlertFilter').value = 'all';
        draw();
        search.focus();
      });
    };

    document.getElementById('gcDubaiAlertSearch')?.addEventListener('input', draw);
    document.getElementById('gcDubaiAlertFilter')?.addEventListener('change', draw);
    document.getElementById('gcDubaiAlertRefresh')?.addEventListener('click', () => loadTab('alerts', true));
    document.getElementById('gcDubaiAlertOpenWarehouse')?.addEventListener('click', () => openWarehouseReceipts('dubai'));
    draw();
  }

  function downloadUnlinkedCustomerReport() {
    if (state.staff?.role !== 'super_admin') {
      toast('ئەم ڕاپۆرتە تەنها بۆ Super Admin ـە.', 'bad');
      return;
    }
    const rows = (state.data.customers || [])
      .filter((customer) => customer.is_active !== false && !customer.auth_user_id)
      .sort((a, b) => String(a.gc_code || a.code || '').localeCompare(String(b.gc_code || b.code || '')));
    if (!rows.length) {
      toast('هیچ کڕیاری چالاکی بێ هەژمار نییە.');
      return;
    }
    const safeCell = (value) => {
      let textValue = String(value ?? '').replace(/[\r\n]+/g, ' ').trim();
      if (/^[=+@\t]/.test(textValue) || /^-/.test(textValue)) textValue = "'" + textValue;
      return '"' + textValue.replace(/"/g, '""') + '"';
    };
    const header = ['GC Code', 'Customer name', 'Phone', 'Alternative phone', 'City', 'Account status'];
    const body = rows.map((customer) => [
      customer.gc_code || customer.code || '',
      customer.name || '',
      customer.phone || '',
      customer.phone2 || '',
      customer.city || '',
      'Needs identity verification'
    ]);
    const csv = '\uFEFF' + [header, ...body].map((row) => row.map(safeCell).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    const today = new Date().toISOString().slice(0, 10);
    anchor.href = url;
    anchor.download = 'globall-cloud-unlinked-customers-' + today + '.csv';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    toast('ڕاپۆرتی ' + rows.length + ' کڕیاری بێ هەژمار ئامادە کرا. پێش Bind ناسنامە پشتڕاست بکەرەوە.');
  }

  // One request per directory view, scoped to its original staff identity.
  // Resolve only by the directory ID. Names and historical GC strings can repeat.
  let directoryRead = null;
  function readActivity(actor) {
    if (['driver','delivery'].includes(actor?.role)) return Promise.resolve(null);
    return request(FN.cargo,'?view=customer_activity',{},actor).then(data=>{
      if (actor!==window.gcStaffIdentity || data?.ok!==true || !Array.isArray(data.activity) || !Array.isArray(data.loads)) return null;
      const ids = new Map(), loads = new Map();
      for (const load of data.loads) {
        if (!load?.id || !load.load_code || loads.has(load.id) ||
            !['receiving','shipped','arrived','closed'].includes(load.status)) return null;
        loads.set(load.id,load);
      }
      for (const row of data.activity) {
        const key=row?.directory_customer_id;
        if (!key || ids.has(key) || !Number.isSafeInteger(row.count) || row.count<1 ||
            !Array.isArray(row.recent) || row.recent.length!==Math.min(12,row.count) ||
            new Set(row.recent).size!==row.recent.length || row.recent.some(id=>!loads.has(id))) return null;
        const code=/^GC-[A-Z0-9-]{2,30}$/.test(row.gc_code) ? row.gc_code : '';
        ids.set(key,{code,count:row.count,recent:row.recent.map(id=>loads.get(id))});
      }
      const partial={ids,balances:null};
      if (!canViewFinance() || !Array.isArray(data.balances)) return partial;
      const balances=new Map();
      for (const row of data.balances) {
        const key=row?.directory_customer_id;
        if (!key || balances.has(key) || !Number.isFinite(row.due_usd) ||
            !Number.isSafeInteger(row.unpriced_lines) || row.unpriced_lines<0) return partial;
        balances.set(key,{due:row.due_usd,unpriced:row.unpriced_lines});
      }
      for (const key of ids.keys()) if (!balances.has(key)) return partial;
      return {ids,balances};
    }).catch(()=>null);
  }
  const linkedCount = (index,c) => index ? number(index.ids.get(c.id)?.count || 0) : '—';
  const linkedMoney = (index,c) => {
    const row=index?.balances?.get(c.id);
    if (!row) return '—';
    const credit=row.due<0;
    const amount=row.due || !row.unpriced ? `<bdi dir="ltr">${money(Math.abs(row.due))}</bdi>` : '';
    return `${credit ? ft('credit')+' ' : ''}${amount}${row.unpriced ? `<small>${ft('pricePending')} · ${number(row.unpriced)}</small>` : ''}`;
  };
  const activityNotice = index => {
    if (['driver','delivery'].includes(state.staff?.role)) return finPick('بارەکان بۆ ئەم ڕۆڵە نیشان نادرێن.','الشحنات غير متاحة لهذا الدور.','Shipment history is unavailable for this role.');
    if (index===undefined) return finPick('بارەکان دەخوێنرێنەوە…','جارٍ تحميل الشحنات…','Loading shipments…');
    if (index && (!canViewFinance() || index.balances)) return '';
    const reason=index ? ft('cargoError') : finPick('بارەکان بار نەبوون.','تعذّر تحميل الشحنات.','Shipments could not be loaded.');
    return `${reason} <button class="btn" type="button" data-activity-retry>${ft('retry')}</button>`;
  };
  async function openShipmentAccount(key,button) {
    if (!key || !button || button.disabled || !canViewFinance()) return;
    const actor=window.gcStaffIdentity, next=activeTabLoadId+1;
    button.disabled=true;
    try {
      await loadTab('shipments');
      if (activeTabLoadId!==next || state.tab!=='shipments' || actor!==window.gcStaffIdentity || !canViewFinance()) return;
      const directory=document.querySelector('#view [data-load-directory]');
      if (directory?.openAccounts) await directory.openAccounts(key);
      else toast(ft('cargoError'),'bad');
    } finally { button.disabled=false; }
  }
  let redrawDirectory = null;
  // The customers page on the screen: after a change only its rows are read again.
  let directory = null;
  window.addEventListener('gc:accounts-changed', () => {
    if (directory?.shown()) directory.reload().catch(() => {});
  });
  async function renderCustomers() {
    if (directory?.shown()) return directory.reload();
    const renderId = activeTabLoadId;
    const financeAccess=canViewFinance();
    const actor=window.gcStaffIdentity;
    const activity=readActivity(actor);
    const r=await ops('customers');
    if (renderId !== activeTabLoadId || state.tab !== 'customers' || actor!==window.gcStaffIdentity) return;
    if (!Array.isArray(r?.items)) throw new Error('لیستی کڕیارەکان بە تەواوی نەگەیشت.');
    const top=isSuperAdmin();
    document.getElementById('view').innerHTML=`<div class="customer-control-hero"><div><h1>کڕیاران</h1><p class="customer-control-kpis" data-directory-count translate="no"></p></div><div class="actions">
        ${top ? '<button class="btn primary" id="newCustomer">+ کڕیاری نوێ</button>' : ''}<button class="btn" id="customerScanner">⌁ Scan GC</button>
        <div class="gc-more-tools" id="customerTools" data-ops-entry>${top ? '<button class="btn" id="exportUnlinkedCustomers">دابەزاندنی لیستی بێ هەژمار</button>' : ''}</div>
      </div></div><div class="customer-control-toolbar"><input class="field" id="customerSearch" type="search" placeholder="گەڕان بە GC / ناو / ژمارە / شار" aria-label="گەڕان بە کڕیار"><select class="field" id="customerStatusFilter" aria-label="فلتەری دۆخی کڕیار"><option value="all">هەموو دۆخەکان</option><option value="active">تەنها چالاک</option><option value="inactive">تەنها ناچالاک</option><option value="linked">Auth linked</option><option value="unlinked">بێ هەژمار (چالاک)</option><option value="inactive-unlinked">ناچالاک و بێ هەژمار</option></select><select class="field" id="customerSort" aria-label="ڕیزکردنی کڕیار"><option value="recent">نوێترین</option><option value="name">ناو</option>${financeAccess ? '<option value="balance">ماوەی زۆرتر</option>' : ''}</select><span class="toolbar-note" id="customerResultCount"></span></div><p data-directory-hint translate="no" hidden></p><div data-directory-activity role="status" translate="no"></div><div class="table-wrap" tabindex="0" role="region" aria-label="کڕیارەکان"><table class="table customer-control-table"><thead><tr><th>GC</th><th>ناو</th><th>پەیوەندی</th><th>بارەکان</th>${financeAccess ? '<th>ماوە</th>' : ''}<th>حالت</th><th>کۆنترۆڵ</th></tr></thead><tbody id="customerRows"></tbody></table></div>`;
    // Search the whole permitted directory. Materialize at most forty table rows,
    // even for a long list of customers with a contact or activation to check.
    const pageSize = 40;
    const input = document.getElementById('customerSearch');
    const picker = document.getElementById('customerStatusFilter');
    const ordering = document.getElementById('customerSort');
    for (const value of ['loads-unlinked','shared-number','with-loads','no-phone','contact-unlinked']) {
      const opt=document.createElement('option');
      opt.value=value;
      opt.setAttribute('translate','no');
      if(['loads-unlinked','shared-number'].includes(value))picker.insertBefore(opt,picker.querySelector('[value="active"]'));
      else picker.append(opt);
    }
    const norm = value => String(value??'').normalize('NFKC').toLowerCase()
      .replace(/[٠-٩۰-۹]/g,d=>String(d.charCodeAt(0)&15)).replace(/ك/g,'ک').replace(/[يى]/g,'ی')
      .replace(/[\u0640\u064b-\u065f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g,'').trim();
    const compact = value => value.replace(/[\s\u2010-\u2015+()_.-]/g,'');
    // The same number however it is written: 0750…, 750…, +964 750…, 00964 0750…, also of the Emirates.
    const local = digits => digits.replace(/^(?:00)?(?:964|971)0?|^0(?=[1-9])/,'');
    const searchable = x=>{
      const phones=[x.phone,x.phone2,x.whatsapp_phone].map(norm).filter(Boolean);
      const fields=[x.gc_code,x.code,x.name,x.city,x.email,...phones].map(norm).filter(Boolean);
      return {row:x, text:fields.join(' '), keys:fields.map(compact), numbers:phones.map(p=>local(compact(p))), phone:phones.length>0};
    };
    // Keep country codes in the equality key. A partial search number or a
    // repeated phone on a single customer must not flag another customer.
    const phoneKey=value=>{
      let key=norm(value).replace(/[^\d+]/g,'').replace(/^00/,'+');
      key=key.replace(/^(\+?964)0(?=7\d{9}$)/,'$1').replace(/^(\+?971)0(?=5\d{8}$)/,'$1');
      if(/^0?7\d{9}$/.test(key))key='+964'+key.slice(-10);
      else if(/^0?5\d{8}$/.test(key))key='+971'+key.slice(-9);
      else if(/^1[3-9]\d{9}$/.test(key))key='+86'+key;
      else if(/^(?:9647\d{9}|9715\d{8}|861[3-9]\d{9})$/.test(key))key='+'+key;
      if(/^\+964[07]/.test(key)&&!/^\+9647\d{9}$/.test(key))return '';
      return /^\+[1-9]\d{7,14}$/.test(key)?key:'';
    };
    let contacts, permittedIds, index, all;
    const headline=document.querySelector('[data-directory-count]');
    const activityStatus=document.querySelector('[data-directory-activity]');
    const activityOption=picker.querySelector('[value="with-loads"]');
    const balanceOption=ordering.querySelector('[value="balance"]');
    const activityCurrent=()=>activityStatus.isConnected && state.tab==='customers' &&
      actor===window.gcStaffIdentity && activeTabLoadId===renderId;
    // Branch staff may be allowed to see the goods on a load without
    // any access to that customer's directory record. Keep those shipment
    // references local to this view and out of every edit, export and QR action.
    const branchRows=new Set();
    const fill=items=>{
      state.data.customers=items;
      contacts=items.map(searchable);
      const first=new Map();
      for(const record of contacts){
        const x=record.row;
        if(!x.id)continue;
        for(const phone of [x.phone,x.phone2,x.whatsapp_phone]){
          const key=phoneKey(phone);
          if(!key)continue;
          const other=first.get(key);
          if(!other)first.set(key,record);
          else if(other.row.id!==x.id){record.shared=true;other.shared=true}
        }
      }
      permittedIds=new Set(contacts.map(({row})=>row.id));
      completeDirectory();
    };
    const completeDirectory=()=>{
      branchRows.clear();
      all=contacts.slice();
      if (index && !financeAccess) {
        for (const [id,activity] of index.ids) {
          if (permittedIds.has(id) || !activity.code) continue;
          const ref={id,gc_code:activity.code};
          branchRows.add(ref);
          all.push(searchable(ref));
        }
      }
      const limited=contacts.length===0 && branchRows.size>0;
      headline.classList.toggle('gc-branch-only',limited);
      for (const option of picker.options) {
        if (!['all','with-loads'].includes(option.value)) option.disabled=limited;
      }
      if (limited && picker.selectedOptions[0]?.disabled) picker.value='all';
      if (limited && ordering.value==='name') ordering.value='recent';
      ordering.querySelector('[value="name"]').disabled=limited;
    };
    const branchRow=x=>`<tr data-shipment-ref>
        <td data-label="GC"><bdi translate="no" dir="ltr">${esc(x.gc_code)}</bdi></td>
        <td colspan="2" translate="no">${finPick('بەپێی تۆماری باری لق','حسب شحنات الفرع','From branch shipments')}</td>
        <td data-label="بارەکان" data-customer-loads>${linkedCount(index,x)}</td>
        <td colspan="2"><button class="btn" type="button" data-branch-loads="${esc(x.id)}">${finPick('بینینی بارەکان','عرض الشحنات','View shipments')}</button></td>
      </tr>`;
    const drawActivity=()=>{
      activityOption.textContent=finPick('کڕیاری خاوەن بار','عملاء لديهم شحنات','With shipments');
      activityOption.disabled=!index;
      const lacking=picker.querySelector('[value="loads-unlinked"]');
      lacking.textContent=finPick('باری هەیە و هەژماری نییە','شحنات دون حساب','Shipments without an account');
      lacking.disabled=!index||!contacts.length;
      const shared=picker.querySelector('[value="shared-number"]');
      shared.textContent=finPick('ژمارەی هاوبەش','رقم مشترك','Shared phone number');
      shared.disabled=!contacts.length;
      if (balanceOption) balanceOption.disabled=!index?.balances;
      const notice=activityNotice(index);
      const linked=all.filter(({row})=>index?.ids.has(row.id)).length;
      const total=all.reduce((sum,{row})=>sum+Math.max(0,Math.round((index?.balances?.get(row.id)?.due || 0)*100)),0)/100;
      const tally=(test,...words)=>{ const n=contacts.filter(test).length; return n ? number(n)+finPick(...words) : ''; };
      headline.textContent=[
        number(contacts.length)+finPick(' کڕیار',' عميل',' customers'),
        tally(x=>x.phone,' ژمارەیان هەیە',' لديهم رقم هاتف',' with a phone number'),
        tally(x=>x.row.auth_user_id,' هەژماریان هەیە',' لديهم حساب',' with an account'),
        tally(x=>x.row.is_active===false,' ناچالاک',' غير نشط',' inactive'),
      ].filter(Boolean).join(' · ');
      const panel=document.querySelector('[data-directory-hint]');
      panel.hidden=!branchRows.size;
      panel.textContent=finPick('کۆدی سەر بارەکانی لقیش دەتوانیت بگەڕێیت.','يمكنك البحث أيضاً برمز GC على شحنات الفرع.','You can also search GC codes printed on branch shipments.');
      activityStatus.innerHTML=`
        ${index ? `<span>${activityOption.textContent} <strong>${number(linked)}</strong></span>` : ''}
        ${financeAccess && index?.balances ? `<span>${finPick('قەرزی کڕیارانی کۆددار','المتبقي على العملاء برمز GC','Due from customers with a GC code')} <strong dir="ltr">${money(total)}</strong></span>` : ''}
        ${notice ? `<span data-activity-notice>${notice}</span>` : ''}
        ${financeAccess ? `<button type="button" class="btn" data-full-accounts>${finPick('هەموو حیسابەکان، لەگەڵ بێ کۆد','كل الحسابات، بما فيها غير المرتبطة','All accounts, including those without codes')}</button>` : ''}`;
    };
    const syncActivity=async pending=>{
      directoryRead=pending;
      index=undefined;
      drawActivity();
      const next=await pending;
      if (!activityCurrent() || directoryRead!==pending) return;
      index=next;
      completeDirectory();
      applyFilters(false);
    };
    activityStatus.onclick=event=>{
      if (!activityCurrent()) return;
      if (event.target.closest('[data-full-accounts]') && canViewFinance()) return loadTab('finance');
      if (event.target.closest('[data-activity-retry]')) void syncActivity(readActivity(actor));
    };
    const countNode=document.getElementById('customerResultCount');
    countNode.setAttribute('translate','no');
    countNode.setAttribute('role','status');
    const pager=document.createElement('div');
    pager.className='gc-directory-pages';
    pager.setAttribute('translate','no');
    const listing=document.getElementById('customerRows').closest('.table-wrap');
    listing.after(pager);
    let page=1, rows=[];
    const draw=()=>{
      if (!pager.isConnected || renderId!==activeTabLoadId || state.tab!=='customers') return;
      drawActivity();
      picker.querySelector('[value="no-phone"]').textContent=finPick('بێ ژمارەی تەلەفۆن','بلا رقم هاتف','No phone number');
      picker.querySelector('[value="contact-unlinked"]').textContent=finPick('تەلەفۆنی هەیە و هەژماری نییە','برقم هاتف وبدون حساب','Phone available, no account');
      const pages=Math.max(1,Math.ceil(rows.length/pageSize));
      page=Math.max(1,Math.min(page,pages));
      const start=(page-1)*pageSize;
      const current=rows.slice(start,start+pageSize);
      // Of everybody nothing needs to be counted twice: the line above already says how many customers there are.
      countNode.textContent=rows.length===all.length && !headline.classList.contains('gc-branch-only') ? '' :
        number(rows.length)+finPick(' لە ',' من ',' of ')+number(all.length)+finPick(' کڕیار',' عميل',' customers');
      pager.hidden=pages===1;
      pager.innerHTML='<button type="button" class="btn" data-directory-prev '+(page===1?'disabled':'')+'>'+finPick('پێشوو','السابق','Previous')+'</button>'+
        '<span>'+finPick('لاپەڕە','صفحة','Page')+' <bdi dir="ltr">'+page+' / '+pages+'</bdi></span>'+
        '<button type="button" class="btn" data-directory-next '+(page===pages?'disabled':'')+'>'+finPick('دواتر','التالي','Next')+'</button>';
      // A card says only what is true for this customer: goods, an account, inactive.
      const quiet=x=>!index?.ids.has(x.id) && !index?.balances?.has(x.id);
      const list=document.getElementById('customerRows');
      const held=list.contains(document.activeElement) && document.activeElement.dataset.customer;
      list.innerHTML=current.map(x=>branchRows.has(x)?branchRow(x):`<tr class="${quiet(x)?'gc-quiet':''}"><td data-label="GC" class="mono"><b>${esc(x.gc_code||x.code||'—')}</b></td><td data-label="ناو"><span class="customer-name" translate="no" dir="auto"><b>${esc(x.name||'—')}</b></span></td><td data-label="پەیوەندی">${x.phone?`<span data-customer-phone translate="no" dir="ltr">${esc(x.phone)}</span>`:'<small data-customer-phone>بێ ژمارە</small>'}</td><td data-label="بارەکان" data-customer-loads>${linkedCount(index,x)}</td>${financeAccess ? `<td data-label="ماوە" data-customer-due><b translate="no">${linkedMoney(index,x)}</b></td>` : ''}<td data-label="حالت">${x.is_active===false?'<span class="pill customer-status red">ناچالاک</span>':''}${x.auth_user_id?'<span class="pill customer-status mint">هەژمار بەستراوە</span>':''}</td><td data-label="کۆنترۆڵ"><div class="customer-actions"><button class="btn" data-customer="${esc(x.id)}">بینین</button><button class="btn" data-customer-edit="${esc(x.id)}">دەستکاری</button></div></td></tr>`).join('')||`<tr><td colspan="${financeAccess?7:6}"><div class="empty">هیچ کڕیارێک بەو فلتەرە نەدۆزرایەوە.</div></td></tr>`;

      list.querySelectorAll('[data-customer]').forEach(b=>b.onclick=()=>customerDetail(b.dataset.customer)); list.querySelectorAll('[data-customer-edit]').forEach(b=>b.onclick=()=>editCustomer(b.dataset.customerEdit));
      if (held) list.querySelector(`[data-customer="${CSS.escape(held)}"]`)?.focus({preventScroll:true});
      list.querySelectorAll('[data-branch-loads]').forEach(button=>button.onclick=()=>{
        const ref=rows.find(row=>branchRows.has(row) && row.id===button.dataset.branchLoads);
        if (!ref || !activityCurrent()) return;
        const card=openModal(ref.gc_code,'<section class="card gc-contact-loads" translate="no" aria-live="polite" data-profile-activity></section>',
          `<button class="btn" type="button" data-close>${ft('close')}</button>`);
        void showProfileActivity(card,ref);
      });
    };
    const applyFilters = (reset=true) => {
      const q=norm(input.value), key=compact(q), filter=picker.value, sort=ordering.value;
      const digits=/^\d+$/.test(key) && local(key)!==key ? local(key) : '';
      if (reset) page=1;
      rows=all.filter(record=>{
        const x=record.row;
        if (branchRows.has(x) && !['all','with-loads'].includes(filter)) return false;
        const match=filter==='loads-unlinked'?x.is_active!==false&&!x.auth_user_id&&index?.ids.has(x.id):
          filter==='shared-number'?record.shared===true:
          filter==='with-loads'?index?.ids.has(x.id):
          filter==='active'?x.is_active!==false:filter==='inactive'?x.is_active===false:
          filter==='linked'?Boolean(x.auth_user_id):filter==='unlinked'?x.is_active!==false&&!x.auth_user_id:
          filter==='inactive-unlinked'?x.is_active===false&&!x.auth_user_id:
          filter==='no-phone'?x.is_active!==false&&!record.phone:
          filter==='contact-unlinked'?x.is_active!==false&&!x.auth_user_id&&record.phone:true;
        return match && (!q || record.text.includes(q) || (key && record.keys.some(k=>k.includes(key))) ||
          (digits && record.numbers.some(n=>n.startsWith(digits))));
      }).map(record=>record.row);
      rows.sort((a,b)=>sort==='name'?String(a.name||'').localeCompare(String(b.name||'')):
        sort==='balance'?(index?.balances?.get(b.id)?.due || 0)-(index?.balances?.get(a.id)?.due || 0):
        String(b.created_at||'').localeCompare(String(a.created_at||'')));
      draw();
    };
    pager.onclick=ev=>{
      const button=ev.target.closest('button');
      if(!button || button.disabled || !pager.contains(button))return;
      page+=button.hasAttribute('data-directory-next') ? 1 : -1;
      draw();
      pager.querySelector('button:not(:disabled)')?.focus({preventScroll:true});
      listing.scrollIntoView({block:'start'});
    };
    // Anywhere on a row opens the customer. Marking a number to copy it does not.
    document.getElementById('customerRows').onclick=ev=>{
      if (ev.target.closest('button,a') || String(getSelection())) return;
      const button=ev.target.closest('tr')?.querySelector('[data-customer]');
      if (button) { button.focus({preventScroll:true}); button.click(); }
    };
    input.addEventListener('input',applyFilters);
    picker.addEventListener('change',applyFilters);
    ordering.addEventListener('change',applyFilters);
    redrawDirectory=draw;
    let asked=0;
    directory={
      shown:activityCurrent,
      // Read the customers again. Search, filter, order, page and place stay as they are.
      async reload() {
        const turn=++asked, fresh=await ops('customers');
        if (turn!==asked || !activityCurrent()) return;
        if (!Array.isArray(fresh?.items)) throw new Error('لیستی کڕیارەکان بە تەواوی نەگەیشت.');
        fill(fresh.items);
        applyFilters(false);
      },
    };
    fill(r.items);
    void syncActivity(activity);
    applyFilters();
    const newCustomerButton=document.getElementById('newCustomer');if(newCustomerButton)newCustomerButton.onclick=newCustomerModal; document.getElementById('customerScanner').onclick=()=>scannerModal('customer'); document.getElementById('exportUnlinkedCustomers')?.addEventListener('click',downloadUnlinkedCustomerReport);
  }
  async function bindCustomerLogin(id) {
    const customer = state.data.customers.find((item) => String(item.id) === String(id));
    if (!customer || customer.is_active === false || customer.auth_user_id) return;
    if (state.staff?.role !== 'super_admin') {
      toast('تەنها Super Admin دەتوانێت هەژماری کڕیار دروست بکات.', 'bad');
      return;
    }
    const code = customer.gc_code || customer.code || 'GC';
    if (!window.confirm(uiText('هەژماری چوونەژوورەوە بۆ ' + code + ' · ' + (customer.name || '') + ' دروست بکرێت؟ تەنها دوای پشتڕاستکردنەوەی ناسنامەی کڕیار بەردەوام بە.'))) return;
    const confirmedCode = window.prompt(uiText('بۆ پشکنینی دووبارە، کۆدی GC ـی ئەم کڕیارە بە تەواوی بنووسە: ' + code), '');
    const normalizeGc = (value) => String(value || '').normalize('NFKC').toUpperCase().replace(/[–—−]/g, '-').replace(/\s+/g, '');
    if (confirmedCode === null || normalizeGc(confirmedCode) !== normalizeGc(code)) {
      toast('کۆدی GC یەکسان نییە؛ هیچ هەژمارێک نەبەسترا.', 'bad');
      return;
    }
    const supplied = window.prompt(uiText('وشەی نهێنیی ئارەزوومەندانە (لانیکەم 12 پیت). بۆ دروستکردنی وشەی نهێنیی کاتی بەتاڵی بهێڵەوە.'), '');
    if (supplied === null) return;
    const password = supplied.trim();
    if (password && password.length < 12) {
      toast('وشەی نهێنی دەبێت لانیکەم 12 پیت بێت.', 'bad');
      return;
    }
    try {
      const result = await account('customer', 'bind', { id, identity_verified: true, confirmed_gc_code: confirmedCode, ...(password ? { password } : {}) });
      if (!result?.ok || !result?.temporary_password || !result?.login_email) {
        throw new Error(result?.error || 'دروستکردنی هەژمار پشتڕاست نەکرایەوە.');
      }
      const shipmentLinkStatus = result.warning
        ? 'ئاگاداری: هەندێک پەیوەندیی باری پێشوو نوێ نەکرایەوە؛ پێویستە لەلایەن Super Admin ـەوە بپشکنرێت.'
        : 'ژمارەی پەیوەندییەکانی باری پێشوو کە نوێ کرانەوە: ' + Number(result.shipment_links_updated || 0);
      const receiptNoticeStatus = result.receipt_notification_warning
        ? 'ئاگاداری: پشکنینی ئاگادارکردنەوەکانی کۆگای پێشوو سەرکەوتوو نەبوو؛ ' + result.receipt_notification_warning
        : result.receipt_notifications_disabled
          ? 'ئاگادارکردنەوەی ناو ئەکاونت بەپێی هەڵبژاردەی کڕیار داخراوە.'
          : 'ئاگادارکردنەوەی وەرگرتنی پێشوو کە نوێ دروست کران: ' + Number(result.receipt_notifications_queued || 0) + ' · تۆمارەکانی پێشوو پشکنراون: ' + Number(result.receipt_notifications_checked || 0) + (Number(result.receipt_notifications_skipped_gc_mismatch || 0) ? ' · تۆماری ناتەبای GC پشتگوێ خرا: ' + Number(result.receipt_notifications_skipped_gc_mismatch || 0) : '');
      openModal('هەژماری کڕیار ئامادەیە',
        '<div class="customer-access-result" style="display:grid;gap:12px">' +
          '<section class="card" style="display:grid;gap:8px"><small>GC Code / Login ID</small><code id="customerAccessGc" dir="ltr" style="font:900 19px/1.5 JetBrains Mono,monospace;overflow-wrap:anywhere"></code><button type="button" class="btn" id="copyCustomerGc">کۆپی GC Code</button></section>' +
          '<section class="card" style="display:grid;gap:8px"><small>Temporary password · وشەی نهێنیی کاتی</small><code id="customerAccessPassword" dir="ltr" style="font:800 15px/1.7 JetBrains Mono,monospace;overflow-wrap:anywhere;user-select:all"></code><button type="button" class="btn" id="copyCustomerPassword">کۆپی وشەی نهێنی</button></section>' +
          '<section class="card"><b>دۆخی پەیوەندی</b><p id="customerAccessShipmentStatus" style="margin:7px 0 0"></p><p id="customerAccessReceiptStatus" style="margin:7px 0 0"></p></section>' +
          '<p class="muted" style="font-size:11px;line-height:1.9">کڕیار بە کۆدی GC و وشەی نهێنیی کاتی دەچێتە ژوورەوە؛ پێویست نییە ئیمەیل بنووسێت. زانیاریی چوونەژوورەوە بە شێوەی پارێزراو بگەیەنە و داوای گۆڕینی وشەی نهێنی بکە.</p>' +
        '</div>',
        '<button class="btn primary" id="copyCustomerAccess">کۆپی GC و وشەی نهێنی</button><button class="btn" data-close>داخستن</button>');
      document.getElementById('customerAccessGc').textContent = result.gc_code || code;
      document.getElementById('customerAccessPassword').textContent = result.temporary_password;
      document.getElementById('customerAccessShipmentStatus').textContent = shipmentLinkStatus;
      document.getElementById('customerAccessReceiptStatus').textContent = receiptNoticeStatus;
      const copyAccessText = async (textToCopy, label) => {
        try {
          if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(textToCopy);
          } else {
            const textarea = document.createElement('textarea');
            textarea.value = textToCopy;
            textarea.setAttribute('readonly', '');
            textarea.style.cssText = 'position:fixed;inset-inline-start:-9999px;top:0;opacity:0';
            document.body.appendChild(textarea);
            textarea.select();
            const ok = document.execCommand('copy');
            textarea.remove();
            if (!ok) throw new Error('Copy not available');
          }
          toast(label + ' کۆپی کرا.');
        } catch {
          toast('کۆپی خۆکار کار نەکرد؛ زانیارییەکە لە خانەکەدا هەڵبژێرە و کۆپی بکە.', 'bad');
        }
      };
      document.getElementById('copyCustomerGc').onclick = () => copyAccessText(String(result.gc_code || code), 'GC Code');
      document.getElementById('copyCustomerPassword').onclick = () => copyAccessText(result.temporary_password, 'وشەی نهێنی');
      document.getElementById('copyCustomerAccess').onclick = () => copyAccessText('GC Code / Login ID: ' + (result.gc_code || code) + '\nTemporary password: ' + result.temporary_password, 'زانیاریی چوونەژوورەوە');
      await renderCustomers();
    } catch (error) {
      toast(error?.message || 'دروستکردنی هەژمار سەرکەوتوو نەبوو.', 'bad');
    }
  }

  // Everything that can be done with one customer. What the server refuses is not offered.
  async function customerDetail(id) {
    const c=state.data.customers.find(x=>String(x.id)===String(id));
    if (!c) return;
    const code=c.gc_code||c.code||'', top=isSuperAdmin(), open=c.is_active!==false;
    const ltr=value=>`<bdi dir="ltr" translate="no">${esc(value)}</bdi>`;
    const fact=(label,value)=>value ? `<p>${label} ${value}</p>` : '';
    const card=openModal(`${code} · ${c.name||''}`,`
      <div class="gc-customer-profile">
        <section class="card gc-customer-lead">
          <p>${c.phone ? ltr(c.phone) : '<span>بێ ژمارە</span>'}${c.city ? ` <span translate="no">${esc(c.city)}</span>` : ''}
            ${open ? '' : '<span class="pill red">ناچالاک</span>'}
            ${c.auth_user_id?'<span class="pill mint">هەژمار بەستراوە</span>':'<span>هەژمار پەیوەست نییە</span>'}</p>
          <div class="gc-customer-acts">
            <button class="btn" type="button" data-customer-edit="${esc(c.id)}">دەستکاری</button>
            ${top && open ? `<button class="btn" type="button" data-gco-open="accounts" data-gco-find="${esc(code)}">ناردنی بەستەری هەژمار</button>` : ''}
            <button class="btn" type="button" id="customerQRBtn">QR / Barcode</button>
          </div>
        </section>
        <section class="card gc-contact-loads" translate="no" aria-live="polite" data-profile-activity></section>
        <details class="card gc-customer-more"><summary>زیاتر</summary>
          ${fact(finPick('تەلەفۆنی دووەم','الهاتف الثاني','Second phone'), c.phone2 && ltr(c.phone2))}
          ${fact('WhatsApp', c.whatsapp_phone && ltr(c.whatsapp_phone))}
          ${fact(finPick('ئیمەیڵ','البريد الإلكتروني','Email'), c.email && ltr(c.email))}
          ${fact(finPick('بەرواری تۆمارکردن','تاريخ التسجيل','Registered'), c.created_at && `<bdi>${esc(finDate(c.created_at,false))}</bdi>`)}
          <div class="gc-customer-acts">
            <a class="btn gc-customer-console-link" href="/#auth" target="_blank" rel="noopener noreferrer">کۆنسۆڵی کڕیار ↗</a>
            ${top && open && !c.auth_user_id ? `<button class="btn" type="button" data-customer-bind="${esc(c.id)}" data-code="${esc(code)}" data-name="${esc(c.name||'')}" data-email="${esc(c.email||'')}" data-phone="${esc(c.phone||'')}">هەژمار بە وشەی نهێنیی کاتی</button>` : ''}
            ${top ? `<button class="btn danger" type="button" data-customer-delete="${esc(c.id)}">سڕینەوەی هەمیشەیی</button>` : ''}
          </div>
        </details>
      </div>`,
      '<button class="btn" type="button" data-close>داخستن</button>');
    // A name is not a message: "بۆ" in it stays "بۆ" on an English page.
    card.querySelector('h2').translate=false;
    card.querySelector('[data-customer-edit]').onclick=()=>editCustomer(c.id);
    card.querySelector('#customerQRBtn').onclick=()=>customerCode(c.id);
    card.querySelector('[data-gco-find]')?.addEventListener('click',()=>closeModal());
    const remove=card.querySelector('[data-customer-delete]');
    if (remove) remove.onclick=async()=>{ remove.disabled=true; await deleteCustomerFlow(c.id); remove.disabled=false; };
    await showProfileActivity(card,c);
  }

  async function showProfileActivity(card,c,force=false) {
    const host=card.querySelector('[data-profile-activity]');
    const actor=window.gcStaffIdentity, generation=activeTabLoadId;
    const current=()=>host.isConnected && actor===window.gcStaffIdentity && generation===activeTabLoadId;
    const fromDirectory=state.tab==='customers';
    host.textContent=activityNotice(undefined);
    const read=fromDirectory && !force && directoryRead || readActivity(actor);
    const index=await read;
    if (!current()) return;
    const notice=activityNotice(index);
    const profile=index?.ids.get(c.id), account=canViewFinance() && index?.balances?.get(c.id);
    const stage={
      receiving:finPick('لە وەرگرتندا','قيد الاستلام','Receiving'),
      shipped:finPick('لە ڕێگادا','في الطريق','In transit'),
      arrived:finPick('گەیشتە هەولێر','وصلت إلى أربيل','Arrived in Erbil'),
      closed:finPick('داخراو','مغلقة','Closed'),
    };
    const modes={land:finPick('وشکانی','برّي','Land'),air:finPick('ئاسمانی','جوّي','Air'),sea:finPick('دەریایی','بحري','Sea')};
    const places={dubai:finPick('دوبەی','دبي','Dubai'),china:finPick('چین','الصين','China'),usa:finPick('ئەمریکا','أمريكا','USA')};
    host.innerHTML=`
      ${notice ? `<div data-activity-notice>${notice}</div>` : ''}
      ${account ? `<div class="gc-profile-money">
        <span class="gc-profile-amount"><span>${account.due<0?ft('credit'):ft('balance')}</span>
          <strong data-profile-due>${account.due || !account.unpriced ? `<bdi dir="ltr">${money(Math.abs(account.due))}</bdi>` : ''}${account.unpriced ? `<small>${ft('pricePending')} · ${number(account.unpriced)}</small>` : ''}</strong>
        </span>
        <button class="btn" type="button" data-profile-balance>${ft('openAccount')}</button>
      </div>` : ''}
      <div class="card-head"><h3>${ft('shipments')}</h3><strong data-profile-count>${linkedCount(index,c)}</strong></div>
      ${profile?.count>12 ? `<small>${finPick('دوایین 12 بار','آخر 12 شحنة','Latest 12 shipments')}</small>` : ''}
      ${index && !profile ? `<p>${finPick('تا ئێستا هیچ بارێک بەم کڕیارەوە نەبەستراوەتەوە.','لا توجد شحنات مرتبطة بهذا العميل حتى الآن.','No shipments linked to this customer yet.')}</p>` : ''}
      ${(profile?.recent||[]).map((l,i)=>`
        <button class="btn gc-profile-load" type="button" data-profile-load="${i}">
          <bdi class="mono" dir="ltr">${esc(l.load_code)}</bdi><strong>${esc(stage[l.status])}</strong>
          <small>${esc(places[l.origin] || l.origin)} · ${esc(modes[l.mode] || l.mode)}${l.shipped_at ? ' · '+esc(finDate(l.shipped_at)) : ''}</small>
        </button>`).join('')}`;
    host.onclick=async event=>{
      const b=event.target.closest('button');
      if (!b || !current() || b.disabled) return;
      if (b.hasAttribute('data-activity-retry')) return showProfileActivity(card,c,true);
      if (b.hasAttribute('data-profile-balance') && canViewFinance() && account) {
        closeModal(false);
        return openShipmentAccount(c.id,b);
      }
      const selected=profile?.recent[Number(b.dataset.profileLoad)];
      if (!selected) return;
      closeModal(false);
      await loadTab('shipments');
      const stillHere=()=>activeTabLoadId===generation+1 && actor===window.gcStaffIdentity && state.tab==='shipments';
      if (!stillHere()) return;
      const kit=window.gcCargoKit;
      if (!kit?.openLoadFrom || !document.querySelector('#view [data-load-directory]')) return toast(ft('retry'),'bad');
      try {
        await kit.openLoadFrom(selected.id,()=>loadTab(fromDirectory?'customers':'shipments'),
          fromDirectory?finPick('کڕیاران','العملاء','Customers'):finPick('بارەکان','الشحنات','Shipments'));
      } catch (e) { if (stillHere()) kit.fail(e); }
    };
  }

  function showNewCustomerAccess(result) {
    const customer = result?.customer || {};
    const code = String(customer.gc_code || customer.code || '—');
    const password = typeof result?.temporary_password === 'string' ? result.temporary_password : '';

    if (password) {
      openModal('هەژماری کڕیار ئامادەیە',
        '<div class="customer-access-result" style="display:grid;gap:12px">' +
          '<section class="card" style="display:grid;gap:8px"><small>GC Code / Login ID</small><code id="newCustomerAccessGc" dir="ltr" style="font:900 19px/1.5 JetBrains Mono,monospace;overflow-wrap:anywhere"></code><button type="button" class="btn" id="copyNewCustomerCode">کۆپی GC Code</button></section>' +
          '<section class="card" style="display:grid;gap:8px"><small>Temporary password · وشەی نهێنیی کاتی</small><code id="newCustomerAccessPassword" dir="ltr" style="font:800 15px/1.7 JetBrains Mono,monospace;overflow-wrap:anywhere;user-select:all"></code><button type="button" class="btn" id="copyNewCustomerPassword">کۆپی وشەی نهێنی</button></section>' +
          '<p class="muted" style="font-size:11px;line-height:1.9">زانیاریی چوونەژوورەوە بە شێوەیەکی پارێزراو بگەیەنە بە خاوەنی ئەم کۆدە. دوای یەکەم چوونەژوورەوە داوای گۆڕینی وشەی نهێنی بکە.</p>' +
        '</div>',
        '<button class="btn primary" id="copyNewCustomerAccess">کۆپی GC و وشەی نهێنی</button><button class="btn" data-close>داخستن</button>');
      document.getElementById('newCustomerAccessGc').textContent = code;
      document.getElementById('newCustomerAccessPassword').textContent = password;
      const copy = async (value, label) => {
        try {
          if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(value);
          } else {
            const field = document.createElement('textarea');
            field.value = value;
            field.setAttribute('readonly', '');
            field.style.cssText = 'position:fixed;inset-inline-start:-9999px;top:0;opacity:0';
            document.body.appendChild(field);
            field.select();
            const copied = document.execCommand('copy');
            field.remove();
            if (!copied) throw new Error('Copy not available');
          }
          toast(label + ' کۆپی کرا.');
        } catch {
          toast('کۆپی خۆکار کار نەکرد؛ زانیارییەکە لە خانەکەدا هەڵبژێرە و کۆپی بکە.', 'bad');
        }
      };
      document.getElementById('copyNewCustomerCode').onclick = () => copy(code, 'GC Code');
      document.getElementById('copyNewCustomerPassword').onclick = () => copy(password, 'وشەی نهێنی');
      document.getElementById('copyNewCustomerAccess').onclick = () => copy('GC Code / Login ID: ' + code + '\nTemporary password: ' + password, 'زانیاریی چوونەژوورەوە');
      return;
    }

    if (result?.invited && result?.login_email) {
      openModal('بانگهێشتی هەژماری کڕیار نێردرا',
        '<div class="card" style="display:grid;gap:9px"><p>کڕیار بە GC Code دەچێتە ژوورەوە. بانگهێشت بۆ ئیمەیلی ئەم کڕیارە نێردرا:</p><b dir="ltr">' + esc(result.login_email) + '</b><code dir="ltr">' + esc(code) + '</code></div>',
        '<button class="btn primary" data-close>باشە</button>');
      return;
    }

    if (result?.warning) {
      openModal('کڕیار تۆمار کرا، بەڵام هەژماری چوونەژوورەوە دروست نەکرا',
        '<div class="card" style="display:grid;gap:9px"><code dir="ltr">' + esc(code) + '</code><p>' + esc(result.warning) + '</p><p class="muted">دەتوانیت دواتر لە بەشی کڕیاران هەژماری GC دروست بکەیت.</p></div>',
        '<button class="btn primary" data-close>باشە</button>');
      return;
    }

    toast('کڕیار تۆمار کرا؛ هەژماری چوونەژوورەوەی پێشتر هەیە، وشەی نهێنیی کۆن نیشان نادرێت.');
  }

  // A new customer: name and number are enough, the rest is folded away. What the server refuses is said
  // in the form, and a customer who exists already is shown instead of being replaced or made twice.
  const KNOWN_CUSTOMER = {
    customer_exists: ['gc_code', 'ئەم کۆدە هی کڕیارێکی ترە:'],
    phone_in_use: ['phone', 'ئەم ژمارەیە بۆ کڕیارێکی تر تۆمار کراوە:'],
    just_created: ['name', 'کڕیارێک بەم ناوە چەند خولەکێک لەمەوبەر تۆمار کراوە:'],
  };
  function newCustomerModal() {
    const field = (name, label, attributes = '', note = '') => `<div class="form-field"><label for="newCustomer-${name}">${label}</label>
      <input class="field" id="newCustomer-${name}" name="${name}" autocomplete="off" ${attributes}>${note ? `<small class="muted">${note}</small>` : ''}</div>`;
    const back = openModal('کڕیاری نوێ', `<form id="customerForm" class="form-grid gc-new-customer" novalidate>
        ${field('name', 'ناوی کڕیار', 'required')}
        ${field('phone', 'ژمارەی مۆبایل', 'type="tel" dir="ltr" placeholder="0750 123 4567"')}
        ${field('gc_code', 'کۆدی GC', 'dir="ltr" placeholder="GC-1088"', 'بەتاڵی بهێڵە، ژمارەی دواتر خۆکار دەدرێت.')}
        ${field('city', 'شار', 'value="Erbil"')}
        <details class="card gc-customer-more"><summary>زانیاریی زیاتر</summary><div class="form-grid">
          ${field('delivery_location', 'شوێنی گەیاندن')}
          ${field('whatsapp_phone', 'ژمارەی WhatsApp، ئەگەر جیاواز بێت', 'type="tel" dir="ltr" placeholder="0750 123 4567"')}
          ${field('email', 'ئیمەیل', 'type="email" dir="ltr"')}
          <div class="form-field"><label for="newCustomer-send_invite">ناردنی بانگهێشت بۆ ئیمەیلەکە</label><select class="field" id="newCustomer-send_invite" name="send_invite"><option value="false">نەخێر</option><option value="true">بەڵێ</option></select></div>
          ${field('password', 'وشەی نهێنی', 'type="password" dir="ltr" autocomplete="new-password"', 'بەتاڵی بهێڵە، خۆکار دروست دەکرێت. ئەگەر خۆت دەینووسیت: لانیکەم 12 پیت، بە پیتی ئینگلیزی و ژمارە.')}
          ${field('whatsapp_group_id', 'ناسنامەی گرووپی WhatsApp', 'dir="ltr"', 'تەنها ئەگەر ناسنامە ڕاستەقینەکەت لەبەردەست بێت.')}
          <div class="form-field full"><label for="newCustomer-note">تێبینی</label><textarea class="field" id="newCustomer-note" name="note"></textarea></div>
        </div></details>
        <div class="gc-customer-problem" data-customer-problem role="alert" hidden></div>
      </form>`, '<button class="btn" type="button" data-close>هەڵوەشاندنەوە</button><button class="btn primary" id="saveCustomer" type="submit" form="customerForm">تۆمارکردنی کڕیار</button>');
    const form = back.querySelector('#customerForm'), problem = back.querySelector('[data-customer-problem]'), save = back.querySelector('#saveCustomer');
    const clear = () => {
      problem.hidden = true;
      problem.replaceChildren();
      form.querySelectorAll('[aria-invalid]').forEach(el => el.removeAttribute('aria-invalid'));
    };
    const say = (message, name, buttons = []) => {
      clear();
      const text = document.createElement('p');
      text.textContent = message;
      problem.append(text, ...buttons);
      problem.hidden = false;
      const wrong = name && form.elements.namedItem(name);
      if (wrong) {
        wrong.setAttribute('aria-invalid', 'true');
        wrong.closest('details')?.setAttribute('open', '');
      }
      // The buttons stand right under the message, so both come into sight.
      save.parentElement.scrollIntoView({ block: 'nearest' });
    };
    const choice = (key, value, onclick) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn';
      button.dataset[key] = value;
      button.onclick = onclick;
      return button;
    };
    const explain = error => {
      const [name, message] = KNOWN_CUSTOMER[error?.code] || [];
      if (!message) {
        const answered = Number.isInteger(error?.status);
        return say(answered ? superAdminError(error) : 'وەڵامی سێرڤەر نەگەیشت. دووبارە هەوڵ بدەرەوە؛ ئەگەر کڕیارەکە تۆمار کرابێت، پیشانت دەدرێت.', error?.field);
      }
      const buttons = (error.customers || []).map(known => {
        const button = choice('customerKnown', known.id, () => openRequestCustomer(known.id)), who = document.createElement('bdi');
        who.translate = false;
        who.textContent = [known.gc_code, known.name].filter(Boolean).join(' · ');
        button.append('کردنەوەی', ' ', who);
        return button;
      });
      if (error.code !== 'customer_exists') {
        const anyway = choice('customerAnyway', '', () => { confirmed = true; save.click(); });
        anyway.textContent = 'کڕیارێکی ترە، تۆماری بکە';
        buttons.push(anyway);
      }
      say(message, name, buttons);
    };
    let confirmed = false;
    form.oninput = clear;
    form.onsubmit = event => event.preventDefault();
    save.onclick = async () => {
      const data = Object.fromEntries(new FormData(form).entries());
      data.send_invite = data.send_invite === 'true';
      if (confirmed) data.confirmed = true;
      confirmed = false;
      if (!data.name.trim()) return say('ناوی کڕیار بنووسە.', 'name');
      clear();
      save.textContent = 'تۆمار دەکرێت…';
      let r;
      try { r = await account('customer', 'create', data); }
      catch (error) {
        if (form.isConnected) explain(error); else toast(superAdminError(error), 'bad');
        return;
      } finally { save.textContent = 'تۆمارکردنی کڕیار'; }
      // The password is shown once, so it comes before the list is read again.
      closeModal();
      showNewCustomerAccess(r);
      void loadTab(state.tab, true);
    };
    back.querySelector('[name=name]').focus({ preventScroll: true });
  }

  function editCustomer(id) { const c=state.data.customers.find(x=>String(x.id)===String(id));if(!c)return;const canManageWhatsapp=state.staff?.role==='super_admin';const whatsappFields=canManageWhatsapp?`<div class="form-field"><label>WhatsApp phone (international)</label><input class="field" name="whatsapp_phone" value="${esc(c.whatsapp_phone||'')}" placeholder="+9647…"></div><div class="form-field"><label>WhatsApp Group ID (verified only)</label><input class="field" name="whatsapp_group_id" value="${esc(c.whatsapp_group_id||'')}" placeholder="Actual group ID / JID"></div><div class="form-field full"><label>WhatsApp group name · automatic</label><input class="field" value="${esc(c.whatsapp_group_name||c.purchase_first_name||'')}" disabled><small class="muted">This title is locked to the GC customer code.</small></div>`:`<div class="form-field full"><label>WhatsApp link status</label><div class="muted">${c.whatsapp_phone?'Phone linked':'Phone not linked'} · ${c.whatsapp_group_id?'Group ID linked':'Group ID not linked'}</div></div>`;openModal(`دەستکاری کڕیار · ${c.gc_code||c.code}`,`<form id="editCustomer" class="form-grid"><input type="hidden" name="id" value="${esc(c.id)}"><div class="form-field"><label>GC code</label><input class="field" value="${esc(c.gc_code||c.code||'')}" disabled></div><div class="form-field"><label>ناو</label><input class="field" name="name" value="${esc(c.name||'')}"></div><div class="form-field"><label>Phone</label><input class="field" name="phone" type="tel" value="${esc(c.phone||'')}"></div><div class="form-field"><label>Phone 2</label><input class="field" name="phone2" type="tel" value="${esc(c.phone2||'')}"></div>${canManageWhatsapp?'<div class="form-field full"><small class="muted">بۆ سڕینەوەی ژمارە یان هەر زانیارییەکی پەیوەندی، خانەکەی بەتاڵ بکە و پاشەکەوت بکە.</small></div>':''}${whatsappFields}<div class="form-field"><label>Email</label><input class="field" name="email" type="email" value="${esc(c.email||'')}"></div><div class="form-field"><label>City</label><input class="field" name="city" value="${esc(c.city||'')}"></div><div class="form-field"><label>Delivery</label><input class="field" name="delivery_location" value="${esc(c.delivery_location||'')}"></div><div class="form-field"><label>Active</label><select class="field" name="is_active"><option value="true" ${c.is_active?'selected':''}>Active</option><option value="false" ${!c.is_active?'selected':''}>Inactive</option></select></div><div class="form-field"><label>New password (12+)</label><input class="field" name="password" type="password" minlength="12" autocomplete="new-password" placeholder="لە 12 پیت کەمتر نەبێت"></div><div class="form-field full"><label>Note</label><textarea class="field" name="note">${esc(c.note||'')}</textarea></div></form>`,(canManageWhatsapp?'<button class="btn danger" id="deleteCustomerForever">سڕینەوەی هەمیشەیی</button>':'')+'<button class="btn danger" id="archiveCustomer">'+(c.is_active?'Deactivate':'Activate')+'</button><button class="btn" data-close>هەڵوەشاندنەوە</button><button class="btn primary" id="saveCustomerEdit">پاشەکەوت</button>');document.getElementById('deleteCustomerForever')?.addEventListener('click',()=>{closeModal();deleteCustomerFlow(c.id)});document.getElementById('saveCustomerEdit').onclick=async()=>{const d=Object.fromEntries(new FormData(document.getElementById('editCustomer')).entries());d.is_active=d.is_active==='true';if(!d.password)d.password=undefined;else if(d.password.length<12){toast('وشەی نهێنی دەبێت لانیکەم 12 پیت بێت','bad');return;}const cleared=canManageWhatsapp?CLEARABLE_CONTACTS.filter(k=>Object.prototype.hasOwnProperty.call(d,k)&&String(c[k]??'').trim()&&!String(d[k]??'').trim()):[];for(const k of cleared)delete d[k];try{await account('customer','update',d);let note='';if(cleared.length){const res=await superAdmin('clear_contacts',{id:c.id,fields:cleared});note=' · '+cleared.length+' خانە سڕایەوە'+(res.warning?' (کۆپییەکەی سەر هەژماری چوونەژوورەوە نوێ نەکرایەوە)':'');}closeModal();toast('کڕیار نوێکرایەوە'+note);await renderCustomers()}catch(e){toast(superAdminError(e),'bad')}};document.getElementById('archiveCustomer').onclick=async()=>{try{if(c.is_active){await account('customer','archive',{id:c.id});toast('کڕیار ناچالاک کرا')}else{await account('customer','update',{id:c.id,is_active:true,name:c.name,phone:c.phone,phone2:c.phone2,email:c.email,city:c.city,delivery_location:c.delivery_location,note:c.note});toast('کڕیار چالاک کرا')}closeModal();await renderCustomers()}catch(e){toast(e.message,'bad')}}; }

  // Permanent delete (Super Admin). The server refuses a customer that has any
  // business history; the dialog shows what is linked and offers deactivation.
  async function deleteCustomerFlow(id) {
    if (!isSuperAdmin()) return;
    const c = state.data.customers.find(x => String(x.id) === String(id));
    if (!c) return;
    let impact;
    try { impact = await request(FN.superAdmin, `/?view=customer_impact&id=${encodeURIComponent(c.id)}`); }
    catch (e) { toast(superAdminError(e), 'bad'); return; }
    const code = impact.customer?.gc_code || c.gc_code || c.code || '';
    const LABELS = { shipments:'بار (shipment)', shipments_by_code:'بار بە کۆدی GC', shipment_links:'بەستەری بار', shipment_goods:'کاڵای ناو بار', warehouse_receipts:'وەسڵی کۆگا', receipt_cartons:'کارتۆنی کۆگا', load_lines:'کاڵا لە باری وشکانی', invoices:'فاتورە', shop_orders:'داواکاری کڕین', finance_entries:'مامەڵەی دارایی' };
    const linked = Object.entries(impact.history || {}).filter(([, n]) => Number(n) > 0);
    if (!impact.deletable) {
      openModal(`ناتوانرێت بسڕدرێتەوە · ${code}`, `<div class="customer-delete-block" role="alert"><p><b translate="no" dir="auto">${esc(c.name || '—')}</b> مێژووی کاری هەیە، بۆیە سڕینەوەی هەمیشەیی ڕێگەپێنەدراوە تا هیچ تۆمارێکی دارایی یان بار خاوەنەکەی لەدەست نەدات.</p><ul>${linked.map(([k, n]) => `<li>${esc(LABELS[k] || k)}: <b>${number(n)}</b></li>`).join('')}</ul><p class="muted">دەتوانیت کڕیارەکە ناچالاک بکەیت؛ هەژمارەکەی دادەخرێت و مێژووەکەی دەمێنێتەوە. یان سەرەتا ئەو تۆمارانە بسڕەوە (بۆ نموونە هێڵی کاڵا لە باری وشکانی).</p></div>`,
        `<button class="btn" data-close>داخستن</button>${c.is_active !== false ? '<button class="btn danger" id="deactivateInstead">ناچالاککردن</button>' : ''}`);
      document.getElementById('deactivateInstead')?.addEventListener('click', async () => { try { await account('customer', 'archive', { id: c.id }); closeModal(); toast('کڕیار ناچالاک کرا'); await renderCustomers(); } catch (e) { toast(e.message, 'bad'); } });
      return;
    }
    openModal(`سڕینەوەی هەمیشەیی · ${code}`, `<form id="deleteCustomerForm" class="form-grid"><div class="form-field full customer-delete-warning" role="alert"><b translate="no" dir="auto">${esc(c.name || '—')}</b> بە تەواوی دەسڕدرێتەوە${impact.customer?.auth_user_id ? '، هەروەها هەژماری چوونەژوورەوەی Portal ـەکەی' : ''}. ئەم کردارە ناگەڕێتەوە و لە تۆماری چالاکیدا دەنووسرێت.</div><div class="form-field"><label>بۆ دڵنیابوون کۆدەکە بنووسە: <b class="mono" dir="ltr">${esc(code)}</b></label><input class="field mono" name="confirm" dir="ltr" autocomplete="off" required></div><div class="form-field"><label>هۆکار (ئارەزوومەندانە)</label><input class="field" name="reason" maxlength="300" placeholder="بۆ نموونە: دووبارە تۆمارکراوە"></div></form>`,
      '<button class="btn" data-close>هەڵوەشاندنەوە</button><button class="btn danger" id="confirmDeleteCustomer" disabled>سڕینەوەی هەمیشەیی</button>');
    const form = document.getElementById('deleteCustomerForm');
    const button = document.getElementById('confirmDeleteCustomer');
    // Same reading of a GC code as the server: "gc 101", "GC101" and "101" all mean GC-101.
    const typed = () => { const v = String(form.elements.confirm.value || '').normalize('NFKC').toUpperCase().replace(/[–—−]/g, '-').replace(/\s+/g, ''); return /^GC-/.test(v) ? v : /^GC\d/.test(v) ? 'GC-' + v.slice(2) : /^\d{1,8}$/.test(v) ? 'GC-' + v : v; };
    form.elements.confirm.addEventListener('input', () => { button.disabled = typed() !== String(code).toUpperCase(); });
    form.addEventListener('submit', e => e.preventDefault());
    button.onclick = async () => {
      button.disabled = true; button.textContent = 'دەسڕدرێتەوە…';
      try {
        const res = await superAdmin('purge_customer', { id: c.id, confirm_gc_code: form.elements.confirm.value, reason: form.elements.reason.value });
        closeModal();
        toast(res.warning ? `کڕیاری ${code} سڕایەوە، بەڵام هەژماری چوونەژوورەوەکەی نەسڕایەوە.` : `کڕیاری ${code} بە هەمیشەیی سڕایەوە.`, res.warning ? 'bad' : 'ok');
        await renderCustomers();
      } catch (e) { toast(superAdminError(e), 'bad'); button.disabled = false; button.textContent = 'سڕینەوەی هەمیشەیی'; }
    };
  }
  async function customerCode(id) { const c=state.data.customers.find(x=>String(x.id)===String(id));if(!c)return;const code=c.gc_code||c.code;openModal(`GC Identity · ${code}`,`<div class="qr-wrap"><div><div class="code-box" id="gcQr"></div></div><div><div class="barcode-box"><svg id="gcBarcode"></svg></div><p class="muted" style="margin-top:10px;text-align:center"><bdi translate="no">${esc(c.name||'')}</bdi>${c.phone?` · <bdi dir="ltr">${esc(c.phone)}</bdi>`:''}</p></div></div>`,'<button class="btn" id="printCode">چاپ</button><button class="btn" data-close>داخستن</button>'); document.getElementById('gcModal').classList.add('gc-code-card'); try{if(window.QRCode){const box=document.getElementById('gcQr');box.innerHTML=await window.QRCode.toString(`${location.origin}/track?gc=${encodeURIComponent(code)}`,{type:'svg',width:220,margin:2});}if(window.JsBarcode)window.JsBarcode('#gcBarcode',code,{format:'CODE128',width:2,height:64,displayValue:true});}catch(e){toast(e.message,'bad')}document.getElementById('printCode').onclick=()=>window.print(); }

  const canChangePricing = () => ['super_admin', 'admin'].includes(state.staff?.role);
  const canCreateRate = () => canChangePricing() || state.staff?.role === 'accountant';
  const rateAmount = row => row.amount ?? row.price_usd;
  const rateCurrency = row => text(row.currency || 'USD').toUpperCase();
  const routeLabel = place => ({
    china: 'چین', dubai: 'دوبەی', uae: 'ئیمارات', erbil: 'هەولێر', usa: 'ئەمریکا'
  })[text(place).toLowerCase()] || text(place) || '—';
  const pricingModes = () => MODES.map(mode => `<option value="${mode}">${modeLabel(mode)}</option>`).join('');
  const rateStatus = row => {
    if (row.is_active === false) return 'ناچالاک';
    const today = datetimeLocal(new Date()).slice(0, 10);
    if (row.effective_to && row.effective_to < today) return 'بەسەرچووە';
    if (row.effective_from && row.effective_from > today) return 'داهاتوو';
    return 'چالاک';
  };
  const usableKgRate = row => rateStatus(row) === 'چالاک' && text(row.unit).toLowerCase() === 'kg'
    && ['USD', 'IQD'].includes(rateCurrency(row)) && MODES.includes(row.transport_mode)
    && text(rateAmount(row)) !== '' && Number.isFinite(Number(rateAmount(row))) && Number(rateAmount(row)) >= 0;

  function rateRow(row) {
    const status = rateStatus(row);
    const active = status === 'چالاک';
    const amount = rateAmount(row);
    const value = text(amount) !== '' && Number.isFinite(Number(amount)) ? money(amount, rateCurrency(row)) : '—';
    const min = row.transit_min_days, max = row.transit_max_days;
    const days = min == null && max == null ? '—'
      : min != null && max != null ? (Number(min) === Number(max) ? min : min + '–' + max) + ' ڕۆژ'
      : min != null ? 'لانیکەم ' + min + ' ڕۆژ' : 'زۆرترین ' + max + ' ڕۆژ';
    const title = row.product_type || row.name_ku || '—';
    const use = usableKgRate(row);
    const catalog = active && row.rate_key && rateCurrency(row)==='USD' && window.gcBusiness
      ? window.gcBusiness.button('quote',row.id,`data-unit="${esc(row.unit)}" data-product="${esc(title)}" data-rate="${esc(amount)}"`) : '';
    const edit = canChangePricing();
    return `<article class="rate-card">
      <div class="rate-line">
        <span class="rate-mode">${esc(modeLabel(row.transport_mode))}</span>
        <span class="rate-state${active ? ' current' : ''}">${status}</span>
      </div>
      <h3 dir="auto">${esc(title)}</h3>
      <p><bdi>${esc(routeLabel(row.origin_key))}</bdi> بۆ <bdi>${esc(routeLabel(row.destination_key))}</bdi></p>
      <div class="rate-line rate-figures">
        <strong dir="ltr">${esc(value)} / ${esc(row.unit || '—')}</strong>
        <span>${esc(days)}</span>
      </div>
      ${row.effective_from || row.effective_to ? `<small>${row.effective_from ? 'لە <bdi dir="ltr">' + esc(row.effective_from) + '</bdi>' : ''} ${row.effective_to ? 'تا <bdi dir="ltr">' + esc(row.effective_to) + '</bdi>' : ''}</small>` : ''}
      ${use || edit || catalog ? `<div class="rate-controls">
        ${catalog}
        ${use ? `<button type="button" class="btn" data-use-rate="${esc(row.id)}" aria-label="حیسابکردن بە نرخی ${esc(title)}">بۆ حاسیبە</button>` : ''}
        ${edit ? `<button type="button" class="btn" data-edit-rate="${esc(row.id)}" aria-label="دەستکاری نرخی ${esc(title)}">دەستکاری</button>` : ''}
      </div>` : ''}
    </article>`;
  }

  // Deferred tools may finish after a fast cached dashboard. Attach once to
  // the current view without reloading the tab or touching draft forms.
  window.addEventListener('gc:business-ready', () => {
    if (document.getElementById('logoutBtn')) window.gcBusiness?.mount(document.getElementById('view'), state.tab);
  }, {once:true});

  const currentFx = rows => {
    const active = (rows || []).filter(row => row?.is_active === true && row.base_currency === 'USD' && row.quote_currency === 'IQD');
    const x = active[0], rate = Number(x?.rate);
    return active.length === 1 && x?.id && rate >= 500 && rate < 10000 && Number(x.usd_to_iqd) === rate ? x : null;
  };
  const fxTime = value => {
    const stamp = Date.parse(value);
    if (!Number.isFinite(stamp)) return '—';
    const fields = new Intl.DateTimeFormat('en-GB', {timeZone:'Asia/Baghdad',day:'2-digit',month:'2-digit',year:'numeric',
      hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(stamp));
    return '<bdi dir="ltr" translate="no">' + esc(fields) + '</bdi>';
  };
  const fxMoney = value => '<bdi dir="ltr" translate="no">' + esc(number(value)) + ' IQD</bdi>';
  const fxDetails = (time, check, erbil, reading) => {
    const age = Date.now() - Date.parse(reading);
    const available = erbil >= 50000 && erbil < 1000000 && age >= -900000 && age < 86400000;
    return '<div class="gc-fx-details">'
      + '<div><span>کاتی دانانی نرخ</span>' + fxTime(time) + '</div>'
      + (check ? '<div><span>دوا پشکنین</span>' + fxTime(check) + '</div>' : '')
      + '<div><span>بۆرسەی هەولێر بۆ 100 دۆلار</span>' + (available ? fxMoney(erbil) + fxTime(reading) : '<span>نرخی تازە بەردەست نییە.</span>') + '</div>'
      + '<small>کاتەکان بە کاتی هەولێرن. نرخی بۆرسە بۆ بەراوردە.</small>'
      + '<a href="https://tnfx.co/ku/dollar-price-iraq/" target="_blank" rel="noopener noreferrer" translate="no">TNFX ↗</a></div>';
  };
  function marketPanel(row) {
    if (!row) return '';
    const auto = row.source === 'auto:TNFX/IQD', manual = row.source === 'manual:fixed';
    const age = Date.now() - Date.parse(row.market_checked_at);
    const stale = auto && !(age >= -900000 && age < 2 * 3600000);
    return '<section class="card gc-fx-card" id="currentFx" aria-labelledby="fxHeadline">'
      + '<div class="gc-fx-top"><div><span id="fxHeadline">' + (auto ? 'نرخی فرۆشتنی TNFX' : 'نرخی دەستی') + '</span>'
      + '<strong dir="ltr" translate="no">$100 = ' + fxMoney(Number(row.rate)*100) + '</strong>'
      + '<span dir="ltr" translate="no">$1 = ' + fxMoney(row.rate) + '</span></div>'
      + (canChangePricing() ? '<button type="button" id="previewFx" class="btn">پشکنینی نرخی TNFX</button>' : '') + '</div>'
      + (stale ? '<p class="gc-fx-alert" role="status">پشکنینی نرخ دوا کەوتووە. پێش وەرگرتنی دینار، نرخەکە بپشکنە.</p>' : '')
      + (manual ? '<p>نرخی دەستی جێگیرە تا نوێکردنەوەی خۆکار چالاک دەکەیتەوە.</p>' : '')
      + (auto ? '<details><summary>سەرچاوە و کاتی نرخ</summary>' + fxDetails(row.market_set_at,row.market_checked_at,row.erbil_sell_100,row.erbil_read_at) + '</details>' : '')
      + '</section>';
  }
  function previewMarket(row) {
    if (!canChangePricing() || !row) return;
    const owner = window.gcStaffIdentity, view = document.getElementById('pricingWorkspace');
    const dialog = openModal('پشکنینی نرخی TNFX',
      '<div id="fxPreview" aria-live="polite"><span>نرخەکە دەپشکنرێت…</span></div><p role="alert" id="fxError"></p>',
      '<button type="button" class="btn" data-close>داخستن</button><button id="useMarket" type="button" class="btn primary" disabled>بەکارهێنانی نرخی TNFX</button>');
    const output = dialog.querySelector('#fxPreview'), issue = dialog.querySelector('#fxError'), save = dialog.querySelector('#useMarket');
    const live = () => dialog.isConnected && view?.isConnected && owner === window.gcStaffIdentity && canChangePricing();
    const fetchRate = data => request(FN.market, '', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)},owner);
    let quote;
    save.onclick = async () => {
      if (!live() || !quote) return;
      const wanted = quote;
      quote = null;
      try {
        const result = await fetchRate({apply:true, expected_id:row.id, expected_rate:wanted.rate});
        if (!live()) return;
        if (!result?.applied || !result.row?.id || result.row.source !== 'auto:TNFX/IQD' || Number(result.row.rate) !== wanted.rate) throw new Error();
        closeModal();
        toast('نرخی TNFX بۆ مامەڵە نوێیەکان چالاکە.');
        await loadTab('pricing',true);
      } catch {
        if (live()) {
          issue.textContent = 'گۆڕانەکە پشتڕاست نەکرایەوە. لیستی نرخەکان نوێ بکەرەوە و دووبارە بیپشکنە.';
          save.hidden = true;
        }
      }
    };
    fetchRate({apply:false}).then(info => {
      if (!live()) return;
      if (info?.source !== 'auto:TNFX/IQD' || !(info.rate >= 500 && info.rate < 10000) ||
          Math.round(info.rate*100) !== info.sell_100 || !Number.isSafeInteger(info.buy_100) || info.buy_100 > info.sell_100 || info.applied !== false) throw new Error();
      output.innerHTML = '<div class="gc-fx-values"><div><span>نرخی فرۆشتنی 100 دۆلار</span><strong>' + fxMoney(info.sell_100)
        + '</strong></div><div><span>نرخی کڕینی 100 دۆلار</span><strong>' + fxMoney(info.buy_100) + '</strong></div></div>'
        + '<div class="gc-fx-line"><span>نرخی ئێستای سیستەم</span>' + fxMoney(Number(row.rate)) + '</div>'
        + '<div class="gc-fx-line"><span>نرخی نوێ بۆ یەک دۆلار</span>' + fxMoney(info.rate) + '</div>'
        + '<p>نرخی فرۆشتن بۆ بار و وەسڵی نوێ بەکاردێت. نرخە پێشووەکان دەمێننەوە.</p>'
        + fxDetails(info.provider_updated_at,null,info.erbil?.sell_100,info.erbil?.read_at);
      quote = info;
      save.disabled = false;
    }).catch(() => {
      if (!live()) return;
      output.textContent = '';
      issue.textContent = 'نرخی TNFX پشتڕاست نەکرایەوە. نرخی پێشوو پارێزراوە.';
    });
  }

  async function renderPricing() {
    const renderId = activeTabLoadId;
    const result = await ops('pricing');
    if (renderId !== activeTabLoadId || state.tab !== 'pricing') return;
    if (!Array.isArray(result?.rates) || !Array.isArray(result?.exchange_rates)) {
      throw new Error('لیستی نرخەکان بە تەواوی نەگەیشت. دووبارە هەوڵ بدەرەوە.');
    }
    state.data.pricing = result;
    const rates = result.rates, fx = result.exchange_rates, latest = currentFx(fx);
    // The pricing API returns recent entries, not the historic rates stored
    // on a load. Do not silently choose between different active USD rates.
    const activeRates = new Set(fx.filter(x => x?.is_active === true &&
        x.base_currency === 'USD' && x.quote_currency === 'IQD')
      .map(x => Number(x.rate ?? x.usd_to_iqd)).filter(n => n > 0 && Number.isFinite(n)));
    const origins = [...new Set(rates.map(row => text(row.origin_key)).filter(Boolean))];
    const view = document.getElementById('view');
    view.innerHTML = `<div id="pricingWorkspace">
      <div class="section-head"><div><div class="eyebrow">نرخی گواستنەوە</div>
        <h1>نرخەکان</h1><p>بە پێی جۆری کاڵا، شوێن و ڕێگای گواستنەوە بگەڕێ.</p></div>
        <div class="actions">
          ${canCreateRate() ? '<button type="button" class="btn primary" id="newRate">+ نرخی نوێ</button>' : ''}
          ${canChangePricing() ? '<button type="button" class="btn" id="newFx">+ نرخی دۆلار</button>' : ''}
          <button type="button" class="btn" id="goCalculator">حاسیبە</button>
          <button type="button" class="btn" id="goExchange">مێژووی دۆلار</button>
        </div>
      </div>
      ${activeRates.size > 1 && canChangePricing() ? `<aside id="activeFxWarning" class="card" role="status">
        <strong>چەند نرخێکی جیاواز بۆ دۆلار چالاکە</strong>
        <div class="actions">${Array.from(activeRates, n => `<bdi dir="ltr" class="pill">${esc(number(n))} IQD</bdi>`).join('')}</div>
        <p>پێش تۆمارکردنی پارەی دینار، نرخی مامەڵەکە بپشکنە. هەر بارێک نرخی تۆمارکراوی خۆی دەپارێزێت.</p>
        <button type="button" class="btn" id="checkFxHistory">پشکنینی سەرچاوە و بەروار</button></aside>` : ''}
      ${marketPanel(latest)}
      <section aria-label="لیستی نرخەکان">
        <div class="rate-filters">
          <input type="search" class="field" id="rateSearch" placeholder="ناوی کاڵا، شوێن یان دراو" aria-label="گەڕان لە نرخەکان" autocomplete="off">
          <select class="field" id="rateOrigin" aria-label="شوێنی بارکردن"><option value="">هەموو شوێنەکان</option>
            ${origins.map(place => `<option value="${esc(place)}">${esc(routeLabel(place))}</option>`).join('')}
          </select>
          <select class="field" id="rateMode" aria-label="جۆری گواستنەوە"><option value="">هەموو ڕێگاکان</option>${pricingModes()}</select>
          <select class="field" id="rateState" aria-label="دۆخی نرخ"><option value="">هەموو دۆخەکان</option>
            <option value="active">چالاک</option><option value="inactive">ناچالاک و نرخەکانی تر</option></select>
        </div>
        <div class="rate-line rate-summary"><span id="rateCount" role="status"></span>
          <button type="button" class="btn" id="resetRates" hidden>پاککردنەوەی فلتەر</button>
        </div>
        <div id="rateCards" class="rate-cards"></div>
      </section>
      ${calculatorMarkup()}
      <section class="card" aria-labelledby="exchangeHeading">
        <div class="card-head"><h3 tabindex="-1" id="exchangeHeading">مێژووی نرخی دۆلار</h3><bdi dir="ltr" class="pill">USD / IQD</bdi></div>
        <div class="exchange-rows">${fx.map(item => `<article>
          <div><strong dir="ltr">1 USD = ${esc(item.rate ?? item.usd_to_iqd ?? '—')} IQD</strong>
            <span>سەرچاوە · <bdi>${esc(item.source === 'auto:TNFX/IQD' ? 'TNFX' : item.source_note || (item.source === 'manual:fixed' ? 'دەستی' : item.source || 'دەستی'))}</bdi></span></div>
          <div><span>بەرواری کارپێکردن · <bdi dir="ltr">${esc(item.effective_from || item.effective_on || '—')}</bdi></span>
            <span>نوێکردنەوە · ${esc(date(item.updated_at || item.created_at))}</span></div>
        </article>`).join('') || '<div class="empty">هێشتا نرخی دۆلار تۆمار نەکراوە.</div>'}</div>
      </section>
    </div>`;
    const search = view.querySelector('#rateSearch'), origin = view.querySelector('#rateOrigin');
    const mode = view.querySelector('#rateMode'), status = view.querySelector('#rateState');
    const reset = view.querySelector('#resetRates'), cards = view.querySelector('#rateCards');
    const draw = () => {
      const query = text(search.value).toLocaleLowerCase();
      const selected = rates.filter(row => {
        if (origin.value && text(row.origin_key) !== origin.value) return false;
        if (mode.value && row.transport_mode !== mode.value) return false;
        if (status.value && (rateStatus(row) === 'چالاک') !== (status.value === 'active')) return false;
        return !query || [row.product_type, row.name_ku, row.origin_key, row.destination_key, row.rate_key,
          routeLabel(row.origin_key), routeLabel(row.destination_key), modeLabel(row.transport_mode),
          row.transport_mode, row.unit, rateCurrency(row)].join(' ').toLocaleLowerCase().includes(query);
      });
      view.querySelector('#rateCount').textContent = number(selected.length) + ' لە ' + number(rates.length) + ' نرخ';
      reset.hidden = !(query || mode.value || origin.value || status.value);
      cards.innerHTML = selected.map(rateRow).join('') || `<div class="empty">${rates.length
        ? 'هیچ نرخێک لەگەڵ ئەم گەڕانەدا نەدۆزرایەوە.' : 'هێشتا هیچ نرخێک تۆمار نەکراوە.'}</div>`;
    };
    if (!window.gcBusiness) window.addEventListener('gc:business-ready', () => {
      if (cards.isConnected && state.tab === 'pricing' && renderId === activeTabLoadId) draw();
    }, {once:true});
    search.oninput = draw;
    for (const select of [origin, mode, status]) select.onchange = draw;
    reset.onclick = () => { search.value = origin.value = mode.value = status.value = ''; draw(); search.focus(); };
    const jump = target => {
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'center' });
    };
    const calc = bindRateCalculator(view);
    view.querySelector('#goCalculator').onclick = () => jump(calc.elements.rate);
    view.querySelector('#goExchange').onclick = () => jump(view.querySelector('#exchangeHeading'));
    view.querySelector('#checkFxHistory')?.addEventListener('click', () => jump(view.querySelector('#exchangeHeading')));
    const newRate = view.querySelector('#newRate'), newFx = view.querySelector('#newFx');
    if (newRate) newRate.onclick = () => rateModal();
    if (newFx) newFx.onclick = newFxModal;
    view.querySelector('#previewFx')?.addEventListener('click', () => previewMarket(latest));
    cards.onclick = event => {
      const button = event.target.closest('[data-edit-rate],[data-use-rate]');
      if (!button) return;
      const row = rates.find(x => String(x.id) === (button.dataset.editRate || button.dataset.useRate));
      if (!row) return;
      if (button.hasAttribute('data-edit-rate')) return rateModal(row);
      if (!usableKgRate(row)) return;
      calc.elements.transport_mode.value = row.transport_mode;
      calc.elements.rate.value = rateAmount(row);
      calc.elements.currency.value = rateCurrency(row);
      calc.dispatchEvent(new Event('input'));
      view.querySelector('#rateSource').textContent = [
        row.product_type || row.name_ku, routeLabel(row.origin_key) + ' بۆ ' + routeLabel(row.destination_key),
        money(rateAmount(row), rateCurrency(row)) + ' / kg'
      ].filter(Boolean).join(' · ');
      jump(calc.elements.actual_weight);
    };
    draw();
  }

  function calculatorMarkup() {
    const quantity = (name, label) => `<div class="form-field"><label>${label}</label>
      <input class="field" type="number" name="${name}" dir="ltr" inputmode="decimal" min="0" step="any"></div>`;
    return `<section id="pricingCalculator" class="card" aria-labelledby="calcHeading">
      <div class="card-head"><h3 id="calcHeading">حاسیبەی نرخ بە کیلۆگرام</h3><span class="pill" dir="ltr">kg</span></div>
      <p>کێش یان هەر سێ ڕەهەندەکە بنووسە. کێشی قەبارەیی بە دابەشکردنی قەبارە بە 6000 هەژمار دەکرێت. کێشی گەورەتر بۆ حیساب بەکاردێت.</p>
      <div id="rateSource" role="status"></div>
      <form id="calcForm">
        <div class="rate-inputs">
          <div class="form-field"><label>جۆری گواستنەوە</label>
            <select class="field" name="transport_mode">${pricingModes()}</select></div>
          <div class="form-field"><label>دراو</label>
            <select class="field" name="currency" dir="ltr"><option>USD</option><option>IQD</option></select></div>
          <div class="form-field"><label>نرخی یەک کیلۆگرام</label>
            <input class="field" name="rate" type="number" inputmode="decimal" min="0" step="0.01" dir="ltr" required></div>
          ${quantity('actual_weight','کێشی ڕاستەقینە (kg)')}
          ${quantity('length_cm','درێژی (cm)')}
          ${quantity('width_cm','پانی (cm)')}
          ${quantity('height_cm','بەرزی (cm)')}
        </div>
        <button class="btn primary" type="submit" id="runCalc">حیساب بکە</button>
      </form>
      <div id="calcResult" role="status" aria-live="polite" aria-atomic="true"></div>
    </section>`;
  }

  function bindRateCalculator(view) {
    const form = view.querySelector('#calcForm');
    const result = view.querySelector('#calcResult'), button = form.querySelector('#runCalc');
    const source = view.querySelector('#rateSource');
    associateFieldLabels(form);
    let version = 0;
    const enable = () => { button.disabled = false; form.removeAttribute('aria-busy'); };
    const changed = event => {
      ++version;
      const field = event.target.name;
      if (field === 'currency' || (field === 'transport_mode' && source.textContent)) form.elements.rate.value = '';
      if (['rate', 'currency', 'transport_mode'].includes(field)) source.textContent = '';
      result.replaceChildren();
      enable();
    };
    form.oninput = form.onchange = changed;
    form.onsubmit = async event => {
      event.preventDefault();
      if (button.disabled || !form.reportValidity()) return;
      const data = Object.fromEntries(new FormData(form));
      const dims = [data.length_cm, data.width_cm, data.height_cm].map(Number);
      const missing = dims.findIndex(value => !(value > 0));
      if (missing !== -1 && dims.some(value => value > 0)) {
        result.textContent = 'بۆ کێشی قەبارەیی، درێژی و پانی و بەرزی هەرسێکیان پێویستن.';
        form.elements[['length_cm','width_cm','height_cm'][missing]].focus();
        return;
      }
      if (missing !== -1 && !(Number(data.actual_weight) > 0)) {
        result.textContent = 'کێشی ڕاستەقینە یان هەر سێ ڕەهەندەکە بنووسە.';
        form.elements.actual_weight.focus();
        return;
      }
      const ticket = ++version;
      const current = () => ticket === version && form.isConnected && state.tab === 'pricing';
      button.disabled = true;
      form.setAttribute('aria-busy','true');
      result.textContent = 'نرخەکە هەژمار دەکرێت…';
      try {
        const quote = await opsPost('quote_calculate', data);
        if (!current()) return;
        if (quote?.currency !== data.currency || !['actual_weight','volumetric_weight','chargeable_weight','rate','total']
          .every(key => Number.isFinite(quote[key]) && quote[key] >= 0)) throw new Error('Invalid quote response');
        result.innerHTML = `<span>نرخی خەمڵێنراو · ${esc(modeLabel(data.transport_mode))}</span>
          <strong dir="ltr">${esc(money(quote.total, quote.currency))}</strong>
          <dl>${[['کێشی ڕاستەقینە', quote.actual_weight], ['کێشی قەبارەیی', quote.volumetric_weight],
            ['کێشی حیسابکراو', quote.chargeable_weight]].map(([label, value]) =>
            `<div><dt>${label}</dt><dd dir="ltr">${esc(number(value))} kg</dd></div>`).join('')}</dl>`;
      } catch {
        if (current()) result.textContent = 'نرخەکە هەژمار نەکرا. زانیارییەکانت ماونەتەوە، دووبارە هەوڵ بدەرەوە.';
      } finally {
        if (current()) {
          enable();
          if (result.getBoundingClientRect().bottom > window.innerHeight - 95) result.scrollIntoView({ block: 'center' });
        }
      }
    };
    return form;
  }

  function bindPricingSave(dialog, allow, submit) {
    const form = dialog.querySelector('form'), save = dialog.querySelector('.modal-foot .primary');
    const view = document.getElementById('pricingWorkspace');
    const feedback = dialog.querySelector('[role="alert"]');
    const permitted = () => dialog.isConnected && view?.isConnected && state.tab === 'pricing' && allow();
    form.onsubmit = event => { event.preventDefault(); if (permitted()) save.click(); };
    form.oninput = () => { feedback.textContent = ''; };
    save.onclick = async () => {
      if (!permitted() || !form.reportValidity()) return;
      const data = Object.fromEntries(new FormData(form));
      for (const field of form.querySelectorAll('input[required]')) {
        if (!field.value.trim()) { field.focus(); feedback.textContent = 'ئەم خانەیە پێویستە پڕ بکرێتەوە.'; return; }
      }
      for (const key of ['transit_min_days','transit_max_days']) {
        if (key in data) data[key] = data[key] === '' ? null : Number(data[key]);
      }
      if (data.transit_min_days != null && data.transit_max_days != null && data.transit_min_days > data.transit_max_days) {
        feedback.textContent = 'زۆرترین ماوە نابێت لە کەمترین ماوە کەمتر بێت.';
        form.elements.transit_max_days.focus();
        return;
      }
      feedback.textContent = '';
      try {
        const response = await submit(data);
        if (!permitted()) return;
        if (!response?.rate?.id || (data.id && String(response.rate.id) !== String(data.id))) {
          feedback.textContent = 'پاشەکەوتکردن پشتڕاست نەکرایەوە. پێش هەوڵێکی تر، لیستەکە نوێ بکەرەوە.';
          return;
        }
        closeModal();
        toast('نرخەکە پاشەکەوت کرا.');
        await loadTab('pricing', true);
      } catch (error) {
        if (permitted()) feedback.textContent = errorText(error, 'نرخەکە پاشەکەوت نەکرا.');
      }
    };
  }

  function rateModal(row = null) {
    const editing = Boolean(row);
    const allowed = editing ? canChangePricing : canCreateRate;
    if (!allowed()) return;
    const fields = editing
      ? `<input type="hidden" name="id" value="${esc(row.id)}">
         <div class="form-field full"><label>جۆری کاڵا</label><input class="field" value="${esc(row.product_type || row.name_ku)}" readonly></div>
         <div class="form-field"><label>دۆخ</label><select class="field" name="is_active">
           <option value="true" ${row.is_active !== false ? 'selected' : ''}>چالاک</option>
           <option value="false" ${row.is_active === false ? 'selected' : ''}>ناچالاک</option>
         </select></div>`
      : `<div class="form-field"><label>شوێنی بارکردن</label><input class="field" name="origin_key" placeholder="china" required></div>
         <div class="form-field"><label>مەبەست</label><input class="field" name="destination_key" value="erbil" required></div>
         <div class="form-field"><label>جۆری گواستنەوە</label><select class="field" name="transport_mode">${pricingModes()}</select></div>
         <div class="form-field"><label>جۆری کاڵا</label><input class="field" name="product_type" required></div>
         <div class="form-field"><label>یەکە</label><select class="field" name="unit"><option value="kg">کیلۆگرام (kg)</option>
           <option value="cbm">مەتر سێجا (cbm)</option></select></div>`;
    const dialog = openModal(editing ? 'دەستکاری نرخ' : 'زیادکردنی نرخ',
      `<form id="${editing ? 'editRate' : 'rateForm'}" class="form-grid rate-form">${fields}
        <div class="form-field"><label>نرخ <bdi dir="ltr">${esc(editing ? rateCurrency(row) + ' / ' + (row.unit || '—') : 'USD')}</bdi></label>
          <input class="field" name="amount" type="number" inputmode="decimal" dir="ltr" step="0.01" min="0" value="${esc(editing ? rateAmount(row) : '')}" required></div>
        <div class="form-field"><label>کەمترین ماوە بە ڕۆژ</label>
          <input class="field" name="transit_min_days" type="number" inputmode="numeric" min="0" value="${esc(row?.transit_min_days)}"></div>
        <div class="form-field"><label>زۆرترین ماوە بە ڕۆژ</label>
          <input class="field" name="transit_max_days" type="number" inputmode="numeric" min="0" value="${esc(row?.transit_max_days)}"></div>
        <div class="form-field full"><label>تێبینی</label><textarea class="field" name="notes">${esc(row?.notes)}</textarea></div>
        <div class="form-field full" role="alert"></div>
      </form>`, `<button class="btn" type="button" data-close>هەڵوەشاندنەوە</button>
        <button class="btn primary" type="button" id="${editing ? 'saveEditRate' : 'saveRate'}">پاشەکەوتکردن</button>`);
    bindPricingSave(dialog, allowed, data => editing
      ? opsPost('pricing_update', { ...data, amount: Number(data.amount), is_active: data.is_active === 'true' })
      : hubPost('pricing_create', { ...data, price_usd: data.amount }));
  }

  function newFxModal() {
    if (!canChangePricing()) return;
    const prior = currentFx(state.data.pricing?.exchange_rates);
    const dialog = openModal('گۆڕینی نرخی دۆلار', `<form id="fxForm" class="form-grid rate-form">
      <div class="form-field"><label for="fxHundred">100 دۆلار بە دینار</label>
        <input class="field" id="fxHundred" type="text" dir="ltr" inputmode="numeric" autocomplete="off" required></div>
      <div class="form-field"><label for="fxOne">یەک دۆلار بە دینار</label>
        <input class="field" id="fxOne" name="usd_to_iqd" type="text" dir="ltr" inputmode="decimal" autocomplete="off" required></div>
      <div class="form-field full"><label for="fxNote">سەرچاوە</label><input class="field" name="source" id="fxNote" maxlength="120" dir="auto"></div>
      <div class="form-field full"><p>نرخی دەستی جێگیرە تا نوێکردنەوەی خۆکار چالاک دەکەیتەوە.</p>
        <span>نرخەکە تەنها بۆ بار و وەسڵی نوێیە.</span></div>
      <div class="form-field full" role="alert"></div>
    </form>`, `<button class="btn" type="button" data-close>هەڵوەشاندنەوە</button>
      <button class="btn primary" type="button" id="saveFx">جێگیرکردنی نرخی دەستی</button>`);
    const one = dialog.querySelector('#fxOne'), hundred = dialog.querySelector('#fxHundred');
    const issue = dialog.querySelector('[role="alert"]');
    const digits = input => input.trim().replace(/[٠-٩۰-۹]/g, d => String(d.charCodeAt(0) & 15));
    const both = input => {
      const raw = digits(input.value);
      // Only the 100 USD box accepts a grouping mark. Never parse 1,687 as 1.687.
      const counted = input === hundred;
      const amount = counted
        ? (/^\d{2,3}([,٬ ]?\d{3})$/.test(raw) ? Number(raw.replace(/[,٬ ]/g,'')) / 100 : 0)
        : (/^\d{3,4}(?:[.,٫]\d{1,2})?$/.test(raw) ? Number(raw.replace(/[,٫]/,'.')) : 0);
      const valid = amount >= 500 && amount < 10000;
      const peer = counted ? one : hundred;
      peer.value = valid ? String(counted ? amount : Math.round(amount * 100)) : '';
      return valid ? amount : null;
    };
    for (const field of [one, hundred]) field.addEventListener('input', () => both(field));
    const invalid = 'نرخی یەک دۆلار یان 100 دۆلار بە دروستی بنووسە.';
    dialog.querySelector('form').addEventListener('invalid', () => { issue.textContent = invalid; }, true);
    bindPricingSave(dialog, canChangePricing, async data => {
      const amount = both(one);
      if (amount == null) throw new Error(uiText(invalid));
      try {
        return await opsPost('fx_update', {usd_to_iqd: amount, source: data.source, ...(prior ? {expected_id:prior.id} : {})});
      } catch {
        throw new Error(uiText('گۆڕانەکە پشتڕاست نەکرایەوە. لیستی نرخەکان نوێ بکەرەوە و دووبارە بیپشکنە.'));
      }
    });
  }

  async function renderWarehouses(presetLocation = '', presetSource = '', isCurrent = () => true) {
    const response = await request(FN.warehouse, '/');
    if (!isCurrent()) return;
    if (!Array.isArray(response?.items)) throw new Error('وەڵامی بارەکان تەواو نییە؛ دووبارە هەوڵ بدە.');
    const allReceipts = response.items;
    const view = document.getElementById('view');
    if (!view) return;

    const receiptLocation = item => item.location || item.source_warehouse || item.warehouse || '';
    const warehouseLocationKey = item => {
      const raw = String(receiptLocation(item)).trim();
      if (isDubaiLocation(raw)) return 'Dubai';
      if (/china|چین/i.test(raw)) return 'China';
      if (/erbil|hawler|هەولێر/i.test(raw)) return 'Erbil';
      if (/usa|united states|ئەمریکا/i.test(raw)) return 'USA';
      return raw;
    };
    const sourceKey = item => {
      const md = item.label_metadata || {};
      const raw = String(item.origin_key || item.origin || md.origin_key || md.origin || md.source_origin || '').normalize('NFKC').trim().toLowerCase();
      if (/^(china|چین)$/.test(raw)) return 'china';
      if (/^(dubai|uae|دوبەی)$/.test(raw)) return 'dubai';
      if (/^(usa|united states|america|ئەمریکا)$/.test(raw)) return 'usa';
      return '';
    };
    // Never infer an origin from a customer's GC: it identifies the owner, not a route.
    const receipts = allReceipts.filter(item => (!presetLocation || warehouseLocationKey(item) === presetLocation)
      && (!presetSource || sourceKey(item) === presetSource));
    state.data.receipts = receipts;
    const locationTotals = {
      China: receipts.filter(item => warehouseLocationKey(item) === 'China').length,
      Dubai: receipts.filter(item => warehouseLocationKey(item) === 'Dubai').length,
      USA: receipts.filter(item => warehouseLocationKey(item) === 'USA').length,
      Erbil: receipts.filter(item => warehouseLocationKey(item) === 'Erbil').length
    };
    const metric = (label, value, detail, tone) =>
      '<article class="gc-live-wh-metric ' + (tone || '') + '">' +
      '<span>' + esc(label) + '</span><strong>' + esc(value) + '</strong><small>' + esc(detail || '') + '</small></article>';
    const todayCount = receipts.filter(x => shortDate(x.received_at || x.scanned_at) === shortDate(new Date())).length;
    const photoCount = receipts.reduce((sum, x) => sum + (Array.isArray(x.photos) ? x.photos.length : 0), 0);
    const dubaiRows = receipts.filter(x => isDubaiLocation(x.location || x.source_warehouse || x.warehouse));
    const notifiedCount = dubaiRows.filter(x => x.notification_status === 'notified').length;
    const pendingCount = dubaiRows.filter(x => ['pending', 'failed', 'retry'].includes(String(x.notification_status || '').toLowerCase())).length;
    const unlinkedCount = receipts.filter(x => x.notification_status === 'account_unlinked' || x.account_linked === false).length;

    view.innerHTML =
      '<section class="gc-live-wh-workspace" data-warehouse-history="' + ({ China:'china', Dubai:'dubai', USA:'usa', Erbil:'erbil' }[presetLocation] || 'all') + '">' +
        '<header class="gc-live-wh-hero">' +
          '<div class="gc-live-wh-hero-main">' +
            '<span class="gc-live-wh-eyebrow">' + (presetLocation ? 'مێژووی کۆگای هەڵبژێردراو' : 'چین · دوبەی · ئەمریکا ← هەولێر · کۆگاکان') + '</span>' +
            '<h1>مێژووی وەرگرتن' + (presetLocation ? ' · کۆگای ' + esc(({ China:'چین', Dubai:'دوبەی', USA:'ئەمریکا', Erbil:'هەولێر' })[presetLocation] || presetLocation) : '') + (presetSource ? ' · ' + esc(PLACE_TABS[presetSource]) : '') + '</h1>' +
            '<p>بەڵگەکانی وەرگرتنی کاڵا: GC، شوێن، بەروار و وێنە. ئەمە مێژووی وەرگرتنە، نەک لیستی کاڵای ئێستای کۆگا.' + (presetSource ? ' تەنها ئەو تۆمارانە پیشان دەدرێن کە سەرچاوەی ' + esc(PLACE_TABS[presetSource]) + 'یان بە ڕوونی تۆمار کراوە؛ تۆمارە بێ‌سەرچاوەکان لە مێژووی گشتی هەولێر بەردەستن.' : '') + '</p>' +
            '<div class="gc-live-wh-flow"><span>1 · GC Code</span><i>→</i><span>2 · وێنە و شوێن</span><i>→</i><span>3 · Portal و ئاگاداری</span></div>' +
          '</div>' +
          '<div class="gc-live-wh-hero-actions"><button class="btn" type="button" id="gcReceiptLabelStudioBtn" aria-label="کردنەوەی سیستەمی وەسڵ و ستیکەر" hidden>▤ وەسڵ و ستیکەر</button><button class="btn primary" id="newReceipt" type="button">＋ تۆمارکردنی وەرگرتنی نوێ</button><button class="btn" id="scanReceipt" type="button">⌁ سکانکردنی GC</button></div>' +
        '</header>' +
        '<section class="gc-live-wh-location-panel" aria-label="کۆگاکانی Globall Cloud">' +
          '<div class="gc-live-wh-location-title"><div><span>تۆڕی کۆگاکان</span><h2>کۆگاکانی سەرەکی</h2></div><small>کۆی تۆمارەکان بە شوێنی کۆگا</small></div>' +
          '<div class="gc-live-wh-location-grid">' +
            '<article class="gc-live-wh-location-card">' +
              '<button class="gc-live-wh-location-button" type="button" data-wh-location="China" aria-pressed="false"><span class="gc-live-wh-location-icon">🇨🇳</span><span class="gc-live-wh-location-copy"><b>چین</b><small>کۆگای سەرچاوە</small></span><strong>' + number(locationTotals.China) + '</strong></button>' +
            '</article>' +
            '<article class="gc-live-wh-location-card">' +
              '<button class="gc-live-wh-location-button" type="button" data-wh-location="Dubai" aria-pressed="false"><span class="gc-live-wh-location-icon">🇦🇪</span><span class="gc-live-wh-location-copy"><b>دوبەی</b><small>کۆگای سەرچاوە</small></span><strong>' + number(locationTotals.Dubai) + '</strong></button>' +
            '</article>' +
            '<article class="gc-live-wh-location-card">' +
              '<button class="gc-live-wh-location-button" type="button" data-wh-location="USA" aria-pressed="false"><span class="gc-live-wh-location-icon">🇺🇸</span><span class="gc-live-wh-location-copy"><b>ئەمریکا</b><small>کۆگای سەرچاوە</small></span><strong>' + number(locationTotals.USA) + '</strong></button>' +
            '</article>' +
            '<article class="gc-live-wh-location-card is-erbil-hub">' +
              '<button class="gc-live-wh-location-button" type="button" data-wh-location="Erbil" aria-pressed="false"><span class="gc-live-wh-location-icon">📍</span><span class="gc-live-wh-location-copy"><b>هەولێر</b><small>کۆگای ناوەندی · وەرگرتن و گەیاندن</small></span><strong>' + number(locationTotals.Erbil) + '</strong></button>' +
              '<div class="gc-live-wh-inbound"><span>ڕێڕەوی بار بۆ هەولێر</span><div>' +
                '<button type="button" data-erbil-source="china">چین ← هەولێر</button>' +
                '<button type="button" data-erbil-source="usa">ئەمریکا ← هەولێر</button>' +
                '<button type="button" data-erbil-source="dubai">دوبەی ← هەولێر</button>' +
              '</div></div>' +
            '</article>' +
          '</div>' +
        '</section>' +
        '<div class="gc-live-wh-metrics">' +
          metric('کۆی تۆمارەکان', number(receipts.length), 'تۆمارەکانی ئەم کۆگایە', '') +
          metric('وەرگرتنی ئەمڕۆ', number(todayCount), 'بە کاتی تۆمارکراو', 'teal') +
          metric('وێنەی بەڵگە', number(photoCount), 'لە کۆگای تایبەت', '') +
          (!presetLocation || presetLocation === 'Dubai' ? metric('ئاگاداری نێردراو', number(notifiedCount), 'تۆمارەکانی دوبەی', 'green') +
            metric('چاوەڕوانی / شکست', number(pendingCount), 'پێویستی بە پشکنین', pendingCount ? 'amber' : '') : '') +
          metric('هەژمار پەیوەست نییە', number(unlinkedCount), 'GC و ناسنامە بپشکنە', unlinkedCount ? 'red' : '') +
        '</div>' +
        '<div class="gc-live-wh-toolbar">' +
          '<label class="gc-live-wh-search"><span aria-hidden="true">⌕</span><input class="field" id="warehouseSearch" type="search" placeholder="گەڕان بە GC، ناو، batch، tracking یان کۆگا" aria-label="گەڕان لە تۆمارەکانی کۆگا"></label>' +
          '<label><span>شوێنی کۆگا</span><select class="field" id="warehouseLocationFilter"><option value="all">هەموو کۆگاکان</option><option value="Dubai">دوبەی</option><option value="China">چین</option><option value="Erbil">هەولێر</option><option value="USA">ئەمریکا</option></select></label>' +
          '<label><span>دۆخی پەیوەندی</span><select class="field" id="warehouseNoticeFilter"><option value="all">هەموو دۆخەکان</option><option value="pending">چاوەڕوانی / شکست</option><option value="notified">ئاگاداری نێردراو</option><option value="unlinked">هەژمار پەیوەست نییە</option><option value="attention">پێویستی بە پشکنین</option></select></label>' +
          '<span class="gc-live-wh-count" id="warehouseResultCount"></span>' +
        '</div>' +
        '<div class="gc-live-wh-list" id="warehouseCards" aria-live="polite"></div>' +
      '</section>';

    const search = document.getElementById('warehouseSearch');
    const locationFilter = document.getElementById('warehouseLocationFilter');
    const noticeFilter = document.getElementById('warehouseNoticeFilter');
    const list = document.getElementById('warehouseCards');
    const resultCount = document.getElementById('warehouseResultCount');
    const normalizeGC = value => String(value || '').normalize('NFKC').toUpperCase().replace(/[–—−]/g, '-').replace(/\s+/g, '');
    const receiptCode = item => item.gc_code_detected || item.gc_code || item.label_metadata?.customer_gc_code || item.label_metadata?.gc_code || '';
    const locationKey = item => warehouseLocationKey(item) || 'شوێن تۆمارنەکراوە';
    // Use a single directory snapshot for both search and cards. Do not
    // guess an owner for an ambiguous GC or a missing linked record.
    const ownersById = new Map(), ownersByCode = new Map();
    for (const customer of Array.isArray(state.data.customers) ? state.data.customers : []) {
      if (customer.id) ownersById.set(String(customer.id), customer);
      const code = normalizeGC(customer.gc_code || customer.code);
      if (code) ownersByCode.set(code, ownersByCode.has(code) ? null : customer);
    }
    const customerForReceipt = item => item.directory_customer_id
      ? ownersById.get(String(item.directory_customer_id))
      : ownersByCode.get(normalizeGC(receiptCode(item)));
    const noticeLabel = value => ({
      notified: 'ئاگاداری نێردراوە',
      pending: 'چاوەڕوانی ئاگاداری',
      failed: 'ئاگادارکردنەوە شکست هێنا',
      retry: 'دووبارە هەوڵدان پێویستە',
      account_unlinked: 'هەژماری Portal پەیوەست نییە',
      in_app_disabled: 'ئاگاداریی ناوخۆیی داخراوە',
      not_applicable: 'ئاگاداری بۆ ئەم شوێنە ناگونجێت',
      unknown: 'دۆخی ئاگاداری نادیارە'
    })[String(value || 'unknown').toLowerCase()] || String(value || 'دۆخی ئاگاداری نادیارە');
    const needsAttention = item => {
      const notice = String(item.notification_status || '').toLowerCase();
      return Boolean(item.photo_signing_warning || item.account_linked === false ||
        ['account_unlinked','pending','failed','retry'].includes(notice));
    };
    const renderReceiptCard = item => {
      const md = item.label_metadata || {};
      const owner = customerForReceipt(item);
      const code = receiptCode(item) || 'GC code نییە';
      const location = receiptLocation(item);
      const notice = String(item.notification_status || 'unknown').toLowerCase();
      const linked = typeof item.account_linked === 'boolean' ? item.account_linked : Boolean(owner && owner.auth_user_id);
      const linkKnown = typeof item.account_linked === 'boolean' || Boolean(owner);
      const photoCount = Array.isArray(item.photos) ? item.photos.length : 0;
      const cartonCount = Number(item.carton_count || md.total_packages || 1);
      const weight = item.weight_actual ?? md.gross_weight_kg;
      const attention = needsAttention(item);
      const canNotify = isDubaiLocation(location) && !['notified','account_unlinked','in_app_disabled','not_applicable'].includes(notice);
      const tone = notice === 'notified' ? 'green' : (['pending','retry'].includes(notice) ? 'amber' : (['failed','account_unlinked'].includes(notice) ? 'red' : ''));
      return '<article class="gc-live-wh-card ' + (attention ? 'needs-attention' : '') + '">' +
        '<div class="gc-live-wh-card-head"><div class="gc-live-wh-id"><span>GC CODE · خاوەنی کاڵا</span><strong dir="ltr">' + esc(code) + '</strong><small' + (owner?.name || item.customer_name || md.customer_name ? ' translate="no" dir="auto"' : '') + '>' + esc(owner?.name || item.customer_name || md.customer_name || 'ناوی خاوەن لە داتابەیسدا دیاری نەکراوە') + '</small></div>' +
        '<div class="gc-live-wh-status"><span class="gc-live-wh-badge ' + (attention ? 'amber' : 'neutral') + '">' + (attention ? 'پشکنین پێویستە' : 'تۆمارکراو') + '</span><span class="gc-live-wh-badge ' + tone + '">' + esc(noticeLabel(notice)) + '</span></div></div>' +
        '<div class="gc-live-wh-facts"><div><span>کۆگا</span><strong>' + esc(location) + '</strong></div><div><span>کارتۆن</span><strong>' + esc(number(cartonCount)) + '</strong></div><div><span>وێنە</span><strong>' + esc(number(photoCount)) + '</strong></div><div><span>کێش</span><strong>' + esc(weight == null || weight === '' ? '—' : String(weight) + ' kg') + '</strong></div></div>' +
        '<div class="gc-live-wh-details"><span>Batch <b dir="ltr">' + esc(item.batch_code || '—') + '</b></span><span>Tracking <b dir="ltr">' + esc(item.scan_code || md.tracking_number || '—') + '</b></span><span>بەروار <b>' + esc(date(item.received_at || item.scanned_at || item.updated_at)) + '</b></span></div>' +
        '<div class="gc-live-wh-linkstate"><span class="gc-live-wh-link ' + (linkKnown && linked ? 'green' : 'amber') + '">' + (linkKnown ? (linked ? 'هەژماری Portal پەیوەستە' : 'هەژماری Portal پەیوەست نییە') : 'پەیوەندی خاوەن پشکنین بکرێت') + '</span>' +
        (item.photo_signing_warning ? '<small>لینکی وێنە تایبەتەکان پێویستی بە پشکنینە.</small>' : '') + '</div>' +
        '<div class="gc-live-wh-actions"><button class="btn primary" type="button" data-receipt="' + esc(item.id) + '">وردەکاری و وێنەکان</button><button class="btn" type="button" data-receipt-owner="' + esc(item.id) + '">کۆنسۆڵی کڕیار</button>' +
        (canNotify ? '<button class="btn gc-live-wh-notify" type="button" data-receipt-notify="' + esc(item.id) + '">ناردنی ئاگاداری</button>' : '') +
        '</div></article>';
    };

    // Use the code shown on the receipt for an exact GC search. Searching
    // serialized metadata (including signed file URLs and other GC codes)
    // could silently add a different customer's labels to the print set.
    const warehouseSearch = window.gcCargoSections.warehouseSearch;
    const receiptIndex = new Map(receipts.map(item => {
      const md = item.label_metadata || {};
      return [item, warehouseSearch.index(receiptCode(item), [
        customerForReceipt(item)?.name, item.customer_name, item.customer_label, md.customer_name,
        item.batch_code, item.barcode, item.scan_code, item.tracking_number, md.tracking_number, md.carrier_tracking_number,
        item.product_type, item.item_type, receiptLocation(item), locationKey(item), sourceKey(item),
        ...(item.cartons || []).map(carton => carton.carton_code),
      ])];
    }));
    const draw = () => {
      const matches = warehouseSearch.matcher(search?.value);
      const selectedLocation = String(locationFilter?.value || 'all');
      const selectedNotice = String(noticeFilter?.value || 'all');
      const filtered = receipts.filter(item => {
        if (!matches(receiptIndex.get(item))) return false;
        if (selectedLocation !== 'all' && locationKey(item) !== selectedLocation) return false;
        const notice = String(item.notification_status || 'unknown').toLowerCase();
        if (selectedNotice === 'pending' && !['pending','failed','retry'].includes(notice)) return false;
        if (selectedNotice === 'notified' && notice !== 'notified') return false;
        if (selectedNotice === 'unlinked' && notice !== 'account_unlinked' && item.account_linked !== false) return false;
        if (selectedNotice === 'attention' && !needsAttention(item)) return false;
        return true;
      }).sort((a,b) => String(b.received_at || b.scanned_at || b.created_at || '').localeCompare(String(a.received_at || a.scanned_at || a.created_at || '')));
      // The label preview uses exactly the receipts in this warehouse and
      // the current filters. It never fetches an unfiltered list of its own.
      const printLabels = view.querySelector('#gcReceiptLabelStudioBtn');
      printLabels.disabled = !filtered.length;
      printLabels.onclick = () => {
        if (printLabels.isConnected && state.data.receipts === receipts) window.gcStaffReceiptLabels?.(filtered, printLabels);
      };
      list.innerHTML = filtered.length ? filtered.map(renderReceiptCard).join('') :
        '<div class="gc-live-wh-empty"><span>GC · کۆگا</span><h3>هیچ تۆمارێک نەدۆزرایەوە</h3><p>فلتەر بگۆڕە یان وەرگرتنی کاڵای نوێ تۆمار بکە.</p><button class="btn primary" type="button" id="emptyNewReceipt">＋ وەرگرتنی نوێ</button></div>';
      resultCount.textContent = number(filtered.length) + ' لە ' + number(receipts.length) + ' تۆمار';
      view.querySelectorAll('[data-wh-location]').forEach(button => {
        const active = locationFilter?.value === button.dataset.whLocation;
        button.setAttribute('aria-pressed', String(active));
        button.classList.toggle('active', active);
      });
      list.querySelectorAll('[data-receipt]').forEach(button => button.addEventListener('click', () => receiptDetail(button.dataset.receipt)));
      list.querySelectorAll('[data-receipt-owner]').forEach(button => button.addEventListener('click', async () => {
        const item = receipts.find(row => String(row.id) === String(button.dataset.receiptOwner));
        if (!item) return;
        const owner = customerForReceipt(item);
        const code = receiptCode(item);
        await loadTab('customers');
        if (owner) {
          const freshOwner = (state.data.customers || []).find(customer => String(customer.id) === String(owner.id));
          if (freshOwner) { customerDetail(String(freshOwner.id)); return; }
        }
        const customerSearch = document.getElementById('customerSearch');
        if (customerSearch && code) {
          customerSearch.value = code;
          customerSearch.dispatchEvent(new Event('input', { bubbles:true }));
          toast('لیستی کڕیاران بە GC Code فلتەر کرا؛ خاوەنی ڕاستەقینە هەڵبژێرە.');
        } else toast('تۆماری خاوەنی ئەم GC Code ـە نەدۆزرایەوە؛ لە لیستی کڕیاران بگەڕێ.');
      }));
      list.querySelectorAll('[data-receipt-notify]').forEach(button => button.addEventListener('click', async () => {
        if (button.disabled) return;
        button.disabled = true;
        button.setAttribute('aria-busy','true');
        const oldText = button.textContent;
        button.textContent = 'لە queue دانان…';
        try {
          const outcome = await request(FN.warehouseNotify, '/', {
            method:'POST',
            headers:{'Content-Type':'application/json'},
            body:JSON.stringify({receipt_id:button.dataset.receiptNotify})
          });
          if (outcome.notification?.not_applicable) {
            toast('ئاگادارکردنەوە بۆ receipt ـی ئەم شوێنە ناگونجێت.','ok');
          } else {
            const channels = [];
            if (outcome.notification?.in_app || outcome.notification?.in_app_queued) channels.push('ئەکاونتی کڕیار');
            if (outcome.notification?.whatsapp_queued) channels.push('WhatsApp queue');
            if (outcome.notification?.email_queued) channels.push('Email queue');
            if (Array.isArray(outcome.notification?.errors) && outcome.notification.errors.length) throw new Error(outcome.notification.errors.join(' · '));
            if (channels.length) toast('ئاگادارکردنەوە ڕێکخرا: ' + channels.join(' · '),'ok');
            else if (outcome.notification?.account_linked === false) toast('سەرەتا هەژماری خاوەنی GC بە شێوەی پارێزراو پەیوەست بکە.','bad');
            else if (outcome.notification?.external_opt_in === false) toast('WhatsApp/Email بێ ڕەزامەندیی کڕیار نەنێردران.','ok');
            else toast('هیچ ڕێگای ئاگادارکردنەوە بەردەست نەبوو؛ وردەکاری پشکنە.','bad');
          }
          await loadTab(state.tab, true);
        } catch (error) {
          toast('ئاگادارکردنەوە سەرکەوتوو نەبوو: ' + errorText(error,'هەڵەی نادیار'),'bad');
          button.disabled = false;
          button.removeAttribute('aria-busy');
          button.textContent = oldText;
        }
      }));
      document.getElementById('emptyNewReceipt')?.addEventListener('click', () => newReceiptModal({ location:presetLocation }));
    };
    view.querySelectorAll('[data-wh-location]').forEach(button => button.addEventListener('click', () => {
      if (!locationFilter) return;
      locationFilter.value = button.dataset.whLocation;
      draw();
    }));
    // Opened from one warehouse tab: show that place's receipts only.
    if (presetLocation && locationFilter && [...locationFilter.options].some(option => option.value === presetLocation)) {
      locationFilter.value = presetLocation;
      view.querySelector('.gc-live-wh-location-panel')?.setAttribute('hidden', '');
      locationFilter.closest('label')?.setAttribute('hidden', '');
    }
    view.querySelectorAll('[data-erbil-source]').forEach(button => button.addEventListener('click', async () => {
      const origin = button.dataset.erbilSource;
      const defaultMode = ({ china: 'air', usa: 'air', dubai: 'land' })[origin];
      if (!defaultMode) return;
      button.disabled = true;
      try {
        localStorage.setItem('gcLoadsOrigin', origin);
        localStorage.setItem('gcLoadsMode', defaultMode);
        await loadTab('loads');
      } catch (error) {
        toast('بەشی بارەکانی ' + origin + ' نەکرایەوە: ' + errorText(error, 'هەڵەی نادیار'), 'bad');
      } finally {
        button.disabled = false;
      }
    }));
    search?.addEventListener('input', draw);
    locationFilter?.addEventListener('change', draw);
    noticeFilter?.addEventListener('change', draw);
    document.getElementById('newReceipt')?.addEventListener('click', () => newReceiptModal({ location:presetLocation }));
    document.getElementById('scanReceipt')?.addEventListener('click', () => { if (typeof window.gcOpenTrackingIntake === 'function') void window.gcOpenTrackingIntake(); else void scannerModal('warehouse'); });
    draw();
  }
  function receiptDetail(id){
    const r=state.data.receipts.find(x=>String(x.id)===String(id));
    if(!r)return;
    const photos=(r.photos||[]).map((u,i)=>`<a class="photo" href="${esc(u)}" target="_blank" rel="noopener noreferrer"><img src="${esc(u)}" alt="GC receipt evidence ${i+1}" loading="lazy"></a>`).join('');
    const md=r.label_metadata||{};
    const isDubaiReceipt = isDubaiLocation(r.location||r.source_warehouse||r.warehouse);
    const cartons=Array.isArray(r.cartons)?r.cartons:[];
    const hasGps=r.latitude!==null&&r.latitude!==undefined&&r.longitude!==null&&r.longitude!==undefined&&Number.isFinite(Number(r.latitude))&&Number.isFinite(Number(r.longitude))&&Math.abs(Number(r.latitude))<=90&&Math.abs(Number(r.longitude))<=180;
    const gpsCoordinates=hasGps?Number(r.latitude).toFixed(6)+', '+Number(r.longitude).toFixed(6):'تۆمارنەکراوە';
    const gpsMapUrl=hasGps?'https://maps.google.com/?q='+encodeURIComponent(String(r.latitude)+','+String(r.longitude)):null;
    const linkedCustomer=(state.data.customers||[]).find(customer=>String(customer.id)===String(r.directory_customer_id));
    const accountLinkKnown=typeof r.account_linked==='boolean'||Boolean(linkedCustomer);
    const customerAccountLinked=typeof r.account_linked==='boolean'?r.account_linked:Boolean(linkedCustomer?.auth_user_id);
    const bindCustomerAction=accountLinkKnown&&!customerAccountLinked&&state.staff?.role==='super_admin'?'<button class="btn primary" id="bindReceiptCustomer">بەستنەوەی هەژمار و ئاگادارکردنەوە</button>':'';
    const cartonRowsHTML=cartons.map((carton)=>`<article class="warehouse-carton-row">
      <div><strong class="mono">${esc(carton.carton_code||'—')}</strong><small>${esc(carton.carton_index||'—')} / ${esc(carton.carton_total||cartons.length)} · ${esc(carton.warehouse_location||r.location||'—')}</small></div>
      <span class="pill ${carton.status==='received'||carton.status==='stored'?'mint':'warn'}">${esc(({received:'وەرگیراوە',stored:'هەڵگیراوە',in_transit:'لە ڕێگایە',delivered:'گەیشتووە',damaged:'زیانی پێگەیشتووە',lost:'ون بووە',on_hold:'وەستێنراوە',cancelled:'هەڵوەشێنراوە'})[carton.status]||carton.status||'—')}</span>
      <small class="muted">${esc(date(carton.received_at||r.received_at))}</small>
    </article>`).join('');
    openModal(`Receipt · ${r.gc_code_detected||r.gc_code||''}`,`<div class="two-col">
      <section class="card"><h3>زانیاریی وەرگرتن</h3>
        <p>کڕیار: <b class="mono">${esc(r.gc_code_detected||r.gc_code||'—')}</b></p>
        <p>کۆگا: <b>${esc(r.location||r.source_warehouse||r.warehouse||'—')}</b></p>
        <p>Batch: <span class="mono">${esc(r.batch_code||'—')}</span></p>
        <p>ژمارەی کارتۆن: <b>${esc(r.carton_count||md.total_packages||1)}</b></p>
        <p>کێش: <b>${esc(r.weight_actual??md.gross_weight_kg??'—')} kg</b></p>
        <p>Tracking / Scan: <span class="mono">${esc(r.scan_code||r.barcode||md.tracking_number||'—')}</span></p>
        <p>وەرگیرا لەلایەن: <bdi translate="no">${esc(r.created_by_name||'—')}</bdi></p>
        <p>کاتی وەرگرتن: ${esc(date(r.received_at||r.scanned_at||r.updated_at))}</p>
        <p>کاتی تۆمارکردنی وێنە: ${esc(date(r.photo_taken_at||r.received_at))}</p>
        <p>شوێنی کۆگا (GPS): ${gpsMapUrl?'<a href="'+esc(gpsMapUrl)+'" target="_blank" rel="noopener noreferrer">'+esc(gpsCoordinates)+' ↗</a>':esc(gpsCoordinates)}</p>
        <p>کاتی گرتنی GPS: ${esc(date(md.location_captured_at||''))}</p>
        <p>هەژماری چوونەژوورەوەی کڕیار: <span class="pill ${accountLinkKnown?(customerAccountLinked?'mint':'warn'):'warn'}">${accountLinkKnown?(customerAccountLinked?'پەیوەستە':'هەژماری Portal پەیوەست نییە'):'دۆخی بەستنەوە پشکنین بکرێت'}</span></p>
      </section>
      <section class="card"><h3>بەڵگە / Scan</h3>
        <p>Verification: <span class="pill ${r.verification_status==='verified'?'mint':'warn'}">${esc(r.verification_status||'—')}</span></p>
        <p>OCR confidence: ${esc(r.ocr_confidence??'—')}</p>
        <p class="muted">${esc(r.ocr_text||'OCR بەردەست نییە')}</p>
        <p class="muted" translate="no" dir="auto">${esc(r.notes||r.description||'')}</p>
      </section>
      <section class="card warehouse-carton-manifest-card" style="grid-column:1/-1"><div class="card-head"><h3>کۆدی هەر کارتۆن · ${cartons.length}</h3><span class="pill">${cartons.length?'مانیفێست ئامادەیە':'بەردەست نییە'}</span></div><div class="list warehouse-carton-list">${cartonRowsHTML||'<div class="empty">مانیفێستی تاکەکارتۆن لە تۆماری کۆندا نییە؛ تۆمارە نوێکان لە کاتی وەرگرتن دروست دەکرێن.</div>'}</div></section>
      <section class="card" style="grid-column:1/-1"><h3>وێنەکانی وەرگرتن · ${(r.photos||[]).length}</h3>${r.photo_signing_warning?'<p class="muted" role="status">وێنەکان لە کۆگای تایبەت هەڵگیراون، بەڵام دروستکردنی لینک سەرکەوتوو نەبوو. نوێکردنەوە یان دووبارە ناردنی ئاگادارکردنەوە تاقی بکەرەوە.</p>':''}<div class="photo-grid">${photos||'<div class="empty">وێنە نییە.</div>'}</div></section>
    </div>`,'<button class="btn" id="openReceiptCustomer">بەڕێوەبردنی هەژماری کڕیار</button>'+bindCustomerAction+(isDubaiReceipt?'<button class="btn" id="notifyReceiptBtn">ناردن / دووبارەکردنەوەی ئاگادارکردنەوە</button>':'<button class="btn" id="notifyReceiptBtn" type="button" disabled title="ئاگادارکردنەوە تەنها بۆ receipt ـی دوبەیە">ئاگادارکردنەوە تەنها لە دوبەی</button>')+'<button class="btn" data-close>داخستن</button>');
    document.getElementById('openReceiptCustomer').onclick=async()=>{
      const gc=text(r.gc_code_detected||r.gc_code||'');
      closeModal();
      await loadTab('customers');
      const search=document.getElementById('customerSearch');
      if(search&&gc){search.value=gc;search.dispatchEvent(new Event('input'));}
    };
    if (r.shipment_id && typeof window.gcOpenStaffWorkflowChain === 'function') {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'btn'; button.textContent = 'زنجیرەی باری ئەم وەسڵە';
      button.onclick = () => { closeModal(); void window.gcOpenStaffWorkflowChain({ shipmentId: String(r.shipment_id) }); };
      document.getElementById('openReceiptCustomer')?.after(button);
    }
    const bindReceiptCustomerButton=document.getElementById('bindReceiptCustomer');
    if(bindReceiptCustomerButton)bindReceiptCustomerButton.onclick=async()=>{
      const code=text(r.gc_code_detected||r.gc_code||'').normalize('NFKC').toUpperCase().replace(/[–—−]/g,'-').replace(/\s+/g,'');
      const directoryId=String(r.directory_customer_id||'').trim();
      closeModal();
      try{
        await loadTab('customers');
        const normalized=(value)=>String(value??'').normalize('NFKC').toUpperCase().replace(/[–—−]/g,'-').replace(/\s+/g,'');
        let matches=directoryId?(state.data.customers||[]).filter(customer=>String(customer.id)===directoryId):[];
        if(matches.length!==1&&code)matches=(state.data.customers||[]).filter(customer=>normalized(customer.gc_code||customer.code)===code);
        if(matches.length!==1){toast(matches.length?'زیاتر لە یەک کڕیار بەم GC ـە هاوتایە؛ لە لیستی کڕیارانەوە بە دەست هەڵیبژێرە.':'تۆماری کڕیاری ئەم receipt ـە نەدۆزرایەوە.','bad');return;}
        if(matches[0].auth_user_id){toast('هەژماری ئەم کڕیارە پێشتر پەیوەست کراوە.','ok');return;}
        await bindCustomerLogin(String(matches[0].id));
      }catch(error){toast(error?.message||'بەستنەوەی هەژماری کڕیار سەرکەوتوو نەبوو.','bad');}
    };
    document.getElementById('notifyReceiptBtn').onclick=async()=>{
      const button=document.getElementById('notifyReceiptBtn');
      if(!button||button.disabled)return;
      button.disabled=true;button.setAttribute('aria-busy','true');button.textContent='لە queue دانان…';
      try{
        const result=await request(FN.warehouseNotify,'/',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({receipt_id:r.id})});
        if(result.notification?.not_applicable){toast('ئاگادارکردنەوە تەنها بۆ بارە وەرگیراوەکانی کۆگای دوبەیە.','ok');return;}
        const channels=[];
        if(result.notification?.in_app)channels.push('ئەکاونتی کڕیار');
        if(result.notification?.whatsapp_queued)channels.push('WhatsApp queue');
        if(result.notification?.email_queued)channels.push('Email queue');
        if(Array.isArray(result.notification?.errors)&&result.notification.errors.length)throw new Error(result.notification.errors.join(' · '));
        if(channels.length)toast(`ئاگادارکردنەوە ڕێکخرا: ${channels.join(' · ')}`,'ok');else if(result.notification?.external_opt_in===false)toast('WhatsApp/Email queue نەکرا؛ ڕەزامەندی کڕیار پێویستە.','ok');else toast('هیچ ڕێگای پەیوەندییەکی بەردەست نییە','ok');
      }catch(error){toast('بار تۆمارکرا؛ ئاگادارکردنەوە: '+errorText(error,'شکستی هێنا'),'bad')}
      finally{button.disabled=false;button.removeAttribute('aria-busy');button.textContent='ناردن / دووبارەکردنەوەی ئاگادارکردنەوە'}
    };
  }
  function newReceiptModal(prefill={}){
    const idempotencyKey=crypto.randomUUID();
    const actor=window.gcStaffIdentity;
    const history=document.querySelector('#view [data-warehouse-history]');
    const roleLocation={warehouse_china:'China',warehouse_uae:'Dubai',warehouse_erbil:'Erbil'};
    const branchLocation={china:'China',dubai:'Dubai',uae:'Dubai',erbil:'Erbil',usa:'USA'};
    const allLocations=['China','Dubai','Erbil','USA'];
    const staffRole=String(state.staff?.role||'');
    const staffBranch=String(state.staff?.branch||'all').toLowerCase();
    const branchScopedLocation=branchLocation[staffBranch];
    const defaultLocation=prefill.location||roleLocation[staffRole]||branchScopedLocation||(['super_admin','admin'].includes(staffRole)?'':'Dubai');
    const availableLocations=roleLocation[staffRole]?[roleLocation[staffRole]]:(['super_admin','admin'].includes(staffRole)||staffBranch==='all'?allLocations:(branchScopedLocation?[branchScopedLocation]:allLocations));
    openModal('وەرگرتنی کاڵا لە کۆگا · GC Evidence',`<form id="receiptForm" class="form-grid" enctype="multipart/form-data">
      <div class="form-field full"><label>کۆدی کڕیار لەسەر کارتۆن (GC Code)</label><input class="field" name="customer_code" required value="${esc(prefill.code||'')}" placeholder="GC-1005" autocomplete="off" autocapitalize="characters"><small class="receipt-owner-routing-hint">گرنگ: ئەم وەرگرتنە بۆ یەک کۆدی GC ـە. ئەگەر کارتۆنەکان کۆدی GC ـی جیاوازیان هەیە، هەر کۆدێک بە جیا تۆمار بکە تا وێنە و ئاگادارکردنەوەکە بۆ خاوەنی دروست بڕوات.</small></div>
      <div class="form-field"><label>کۆگای وەرگرتن</label><select class="field" name="location" required>${['super_admin','admin'].includes(staffRole)?'<option value="" disabled>یەکەم کۆگای وەرگرتن هەڵبژێرە</option>':''}${availableLocations.map(location => `<option value="${location}">${location}</option>`).join('')}</select></div>
      <div class="form-field"><label>Batch code</label><input class="field" name="batch_code" value="${esc(prefill.batch||'')}" placeholder="بەتاڵ بهێڵەوە بۆ کۆدی تایبەتی خۆکار"></div>
      <div class="form-field"><label>Tracking / Barcode</label><input class="field" name="tracking_number" value="${esc(prefill.tracking||'')}" placeholder="Tracking ـی کۆمپانیا"></div>
      <div class="form-field"><label>ژمارەی کارتۆن (هەموویان بۆ هەمان GC)</label><input class="field" name="total_packages" type="number" min="1" max="999" step="1" value="${esc(prefill.carton_count||1)}" required></div>
      <div class="form-field"><label>کێشی ڕاستەقینە (kg)</label><input class="field" name="gross_weight_kg" type="number" min="0" step="0.01"></div>
      <div class="form-field"><label>بەهای ڕاگەیەنراو</label><input class="field" name="declared_value" type="number" min="0" step="0.01"></div>
      <div class="form-field"><label>دراو</label><select class="field" name="declared_currency"><option>USD</option><option>IQD</option><option>CNY</option><option>AED</option></select></div>
      <div class="form-field full"><label>ناوەڕۆکی کارتۆن / کاڵاکان</label><textarea class="field" name="item_summary" placeholder="جۆری کاڵا، ژمارەی PC و وردەکاریی گرنگ"></textarea></div>
      <div class="form-field full"><label>وێنەی کارتۆن و لیبێڵی GC (پێویستە)</label><input class="field" name="photos" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" multiple capture="environment" required><small>تا 8 وێنە؛ هەر وێنەیەک تا 12 MB و کۆی وێنەکان تا 48 MB. پێش پاشەکەوتکردن پێشبینینی وێنەکان لێرە دەردەکەوێت.</small><div id="receiptPhotoPreview" class="receipt-photo-preview-grid" aria-live="polite" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:10px;margin-top:10px"></div></div>
      <div class="form-field"><label>Latitude (GPS)</label><input class="field" name="latitude" type="number" step="any" inputmode="decimal" placeholder="35.56"></div>
      <div class="form-field"><label>Longitude (GPS)</label><input class="field" name="longitude" type="number" step="any" inputmode="decimal" placeholder="44.00"></div>
      <div class="form-field full"><button class="btn" id="receiptGpsBtn" type="button">⌖ گرتنی شوێنی ئێستا بە GPS</button><small id="receiptGpsStatus" aria-live="polite">بە ڕەزامەندیی تۆ شوێن لە مۆبایلەکەوە تۆمار دەکرێت؛ دەتوانیت بە دەستیش بنووسیت.</small></div>
      <input type="hidden" name="photo_taken_at" value="">
      <input type="hidden" name="location_captured_at" value="">
      <div class="form-field full"><label>تێبینیی وەرگرتن</label><textarea class="field" name="notes" placeholder="بارودۆخی کارتۆن، کێشە، ژمارەی پەکەج یان زانیاریی زیاتری کۆگا"></textarea></div>
    </form>`,'<button class="btn" data-close>هەڵوەشاندنەوە</button><button class="btn primary" id="saveReceipt">تۆمارکردن و ئاگادارکردنەوەی کڕیار</button>');
    const receiptForm=document.getElementById('receiptForm');
    const locationField=receiptForm?.querySelector('select[name="location"]');
    if(locationField)locationField.value=defaultLocation;
    const photoInput=receiptForm?.querySelector('input[name="photos"]');
    const photoTakenAt=receiptForm?.querySelector('input[name="photo_taken_at"]');
    const photoPreview=document.getElementById('receiptPhotoPreview');
    const renderReceiptPhotoPreview=()=>{
      if(!photoInput||!photoPreview)return;
      const previous=photoPreview.querySelectorAll('img[data-receipt-preview-url]');
      previous.forEach(image=>{try{URL.revokeObjectURL(image.dataset.receiptPreviewUrl||image.src)}catch{}});
      const files=Array.from(photoInput.files||[]);
      const totalBytes=files.reduce((sum,file)=>sum+file.size,0);
      const unsafe=files.find(file=>file.size>12*1024*1024);
      const tooMany=files.length>8;
      const tooLargeTotal=totalBytes>48*1024*1024;
      if(tooMany||unsafe||tooLargeTotal){
        photoInput.value='';
        if(photoTakenAt)photoTakenAt.value='';
        photoPreview.innerHTML='';
        const reason=tooMany?'زۆرترین ژمارەی وێنە 8 دانەیە.':unsafe?'هەر وێنەیەک دەبێت 12 MB یان کەمتر بێت.':'کۆی قەبارەی وێنەکان دەبێت 48 MB یان کەمتر بێت.';
        toast(reason,'bad');
        return;
      }
      if(photoTakenAt)photoTakenAt.value=files.length?new Date().toISOString():'';
      photoPreview.innerHTML=files.map((file,index)=>{
        const url=URL.createObjectURL(file);
        const sizeMb=(file.size/1024/1024).toFixed(1);
        return `<figure style="margin:0;min-width:0;overflow:hidden;border:1px solid rgba(107,139,159,.25);border-radius:12px;background:rgba(7,25,42,.04)">
          <img data-receipt-preview-url="${esc(url)}" src="${esc(url)}" alt="Receipt photo ${index+1}" loading="lazy" style="display:block;width:100%;height:105px;object-fit:cover;background:#eef3f6">
          <figcaption style="padding:7px;font-size:11px;line-height:1.5;overflow-wrap:anywhere"><strong translate="no" dir="auto">${esc(file.name)}</strong><small style="display:block;opacity:.72">${sizeMb} MB</small></figcaption>
        </figure>`;
      }).join('');
    };
    photoInput?.addEventListener('change',renderReceiptPhotoPreview);
    const gpsButton=document.getElementById('receiptGpsBtn');
    gpsButton?.addEventListener('click',()=>{
      const status=document.getElementById('receiptGpsStatus');
      const latitude=receiptForm?.querySelector('input[name="latitude"]');
      const longitude=receiptForm?.querySelector('input[name="longitude"]');
      const capturedAt=receiptForm?.querySelector('input[name="location_captured_at"]');
      if(!navigator.geolocation){
        if(status)status.textContent='GPS لەم براوزەرەدا بەردەست نییە؛ Latitude/Longitude بە دەست بنووسە.';
        toast('GPS بەردەست نییە؛ شوێن بە دەست بنووسە','bad');
        return;
      }
      if(gpsButton.disabled)return;
      gpsButton.disabled=true;
      if(status)status.textContent='چاوەڕێی ڕەزامەندی و دۆزینەوەی شوێن…';
      navigator.geolocation.getCurrentPosition(position=>{
        if(latitude)latitude.value=position.coords.latitude.toFixed(6);
        if(longitude)longitude.value=position.coords.longitude.toFixed(6);
        if(capturedAt)capturedAt.value=new Date(position.timestamp||Date.now()).toISOString();
        if(status)status.textContent='شوێن تۆمار کرا · ±'+Math.round(position.coords.accuracy)+' m';
        gpsButton.disabled=false;
      },error=>{
        const message=error.code===1?'ڕەزامەندی بۆ GPS نەدرا.':error.code===2?'شوێنی GPS نەدۆزرایەوە.':'کاتی وەڵامی GPS تەواو بوو.';
        if(status)status.textContent=message+' دەتوانیت بە دەست بنووسیت.';
        toast(message,'bad');
        gpsButton.disabled=false;
      },{enableHighAccuracy:true,timeout:15000,maximumAge:0});
    });
    document.getElementById('saveReceipt').onclick=async()=>{
      const form=document.getElementById('receiptForm');
      const button=document.getElementById('saveReceipt');
      if(!form||!button||button.disabled||!actor||actor!==window.gcStaffIdentity)return;
      if(!form.reportValidity())return;
      const files=form.querySelector('input[name="photos"]')?.files;
      if(!files?.length){toast('لانیکەم یەک وێنەی بەڵگە باربکە','bad');return}
      if(files.length>8){toast('زۆرترین ژمارەی وێنە 8 دانەیە','bad');return}
      const fd=new FormData(form);
      const submittedCode=String(fd.get('customer_code')).normalize('NFKC').toUpperCase()
        .replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)&15)).replace(/[‐‑‒–—−]/g,'-').replace(/\s+/g,'').replace(/^GC(?=\d+$)/,'GC-');
      fd.set('customer_code',submittedCode);
      form.elements.customer_code.value=submittedCode;
      fd.set('idempotency_key',idempotencyKey);
      fd.set('scan_type',prefill.scanType||'qr');
      button.disabled=true;button.setAttribute('aria-busy','true');button.textContent='لە تۆمارکردن و ناردنی ئاگادارکردنەوەدایە…';
      try{
        // Phone photos are re-encoded on the device (~250 KB each); any photo that cannot be is sent as it is.
        if(window.gcMedia?.shrinkAll){
          const smaller=await window.gcMedia.shrinkAll(files);
          fd.delete('photos');
          smaller.forEach(file=>fd.append('photos',file,file.name));
        }
        // A photo conversion or session refresh can outlive the original
        // form. Never submit a previous staff member's files after a switch.
        if(!form.isConnected||actor!==window.gcStaffIdentity)return;
        const result=await request(FN.warehouse,'/',{method:'POST',body:fd},actor);
        if(actor!==window.gcStaffIdentity)return;
        const saved=result?.receipt;
        if(!saved?.id||saved.idempotency_key!==idempotencyKey||saved.gc_code!==submittedCode||
          saved.location!==fd.get('location')||Number(saved.carton_count)!==Number(fd.get('total_packages'))){
          toast('وەرگرتن پشتڕاست نەکرایەوە. زانیارییەکان بپشکنە و لە هەمان فۆرم دووبارە هەوڵ بدە.','bad');
          return;
        }
        if(form.isConnected)closeModal();
        const code=result.customer?.code||result.receipt?.gc_code_detected||result.receipt?.gc_code||prefill.code||'GC';
        const batch=result.receipt?.batch_code||'';
        const channels=[];
        if(result.notification?.in_app_queued)channels.push('ئەکاونتی کڕیار');
        if(result.notification?.whatsapp_queued)channels.push('WhatsApp queue');
        if(result.notification?.email_queued)channels.push('Email queue');
        const summary=`GC ${code} لە ${result.receipt?.location||defaultLocation} تۆمار کرا${batch?' · Batch '+batch:''}`;
        const actionIssues=[];
        const chainIssue={
          multiple_matching_shipments:'زیاتر لە shipment ـێکی چالاک بۆ ئەم GC ـە هەیە؛ بەستنەوەی یەکێکیان بە شێوەی دستی پێویستە',
          no_shipment_id:'هیچ shipment ـێکی گونجاو نەدۆزرایەوە؛ وەرگرتن و مانیفێستی کارتۆن هەڵگیراون',
          chain_link_failed:'بەستنەوەی کارتۆنەکان بە shipment سەرکەوتوو نەبوو؛ وەرگرتن هەڵگیراوە و پێویستی بە پشکنینە',
          carton_manifest_empty:'مانیفێستی کارتۆن بەردەست نەبوو؛ پێویستە وەرگرتن بپشکنرێت'
        }[result.chain?.reason];
        if(chainIssue)actionIssues.push(chainIssue);
        if(result.notification?.account_linked===false)actionIssues.push('هەژماری چوونەژوورەوەی ئەم GC ـە پەیوەست نییە؛ سوپەر ئەدمین دەبێت لە بەشی کڕیاران Bind بکات');
        if(Array.isArray(result.notification?.errors)&&result.notification.errors.length)actionIssues.push('ئاگادارکردنەوە پێویستی بە پشکنینە');
        if(actionIssues.length){
          toast(summary+'؛ '+actionIssues.join(' · ')+(channels.length?' · ئاگادارکردنەوە: '+channels.join(' / '):''),'bad');
        }else if(result.notification?.not_applicable){
          toast(summary+'؛ ئاگادارکردنەوە تەنها کاتێک دەنێردرێت کە بارەکە لە کۆگای دوبەی وەرگیرابێت.','ok');
        }else if(channels.length){
          toast(summary+' · '+channels.join(' / '),'ok');
        }else if(result.notification?.external_opt_in===false){
          toast(summary+'؛ WhatsApp/Email بێ ڕەزامەندیی کڕیار نەنێردران','ok');
        }else{
          toast(summary+'؛ تۆمار کرا، بەڵام ئاگادارکردنەوەی ناو ئەکاونت پشتڕاست نەکراوەتەوە','bad');
        }
        // Refresh through the router so the branch, Erbil source and the
        // stock/history controls all survive a save.
        if(history?.isConnected) void loadTab(state.tab,true).catch(refreshError=>toast('وەرگرتن تۆمار کرا، بەڵام لیستی کۆگا نوێ نەبووە: '+errorText(refreshError,'هەڵەی نوێکردنەوە'),'bad'));
      }catch(error){
        if(actor===window.gcStaffIdentity)toast('تۆمارکردن: '+errorText(error,'هەڵەی نەناسراو'),'bad');
      }finally{
        if(button.isConnected){button.disabled=false;button.removeAttribute('aria-busy');button.textContent='دووبارە هەوڵبدە'}
      }
    };
  }

  // Finance and dialogs mounted outside #view share the site preference.
  // Read the older per-account setting only when there is no explicit choice.
  const financeWords = {
    lines:['ڕیزی کاڵا','بنود الشحنات','Shipment lines'],
    cargoSearch:['گەڕان بە GC یان ناو','البحث برمز GC أو الاسم','Search GC or name'],
    finance: ['دارایی', 'المالية', 'Finance'],
    paidTotal: ['دراو', 'المبلغ المدفوع', 'Amount paid'],
    balance: ['ماوە', 'المتبقي', 'Balance due'],
    invoice: ['پسووڵە', 'فاتورة', 'Invoice'],
    invoices: ['پسووڵەکان', 'الفواتير', 'Invoices'],
    payments: ['پارەدانەکان', 'المدفوعات', 'Payments'],
    ledger: ['جووڵەی هەژمار', 'حركة الحساب', 'Account activity'],
    total: ['کۆ', 'المجموع', 'Total'],
    date: ['بەروار', 'التاريخ', 'Date'],
    dueDate: ['بەرواری پارەدان', 'تاريخ الاستحقاق', 'Due date'],
    customer: ['کڕیار', 'العميل', 'Customer'],
    receipt: ['ژمارەی وەسڵ', 'رقم الإيصال', 'Receipt number'],
    details: ['وردەکاریی پسووڵە', 'تفاصيل الفاتورة', 'Invoice details'],
    subtotal: ['کۆی کاڵاکان', 'المجموع الفرعي', 'Subtotal'],
    discount: ['داشکاندن', 'الخصم', 'Discount'],
    tax: ['باج', 'الضريبة', 'Tax'],
    extra: ['خەرجی زیادە', 'رسوم إضافية', 'Additional charges'],
    previous: ['قەرزی پێشوو', 'الدين السابق', 'Previous balance'],
    items: ['ناوەڕۆکی پسووڵە', 'بنود الفاتورة', 'Invoice items'],
    item: ['کاڵا', 'بند', 'Item'],
    noMatch: ['پسووڵەیەک نەدۆزرایەوە', 'لا توجد فواتير مطابقة', 'No matching invoices'],
    print: ['چاپکردن', 'طباعة', 'Print'],
    close: ['داخستن', 'إغلاق', 'Close'],
    more: ['زیاتر ببینە', 'عرض المزيد', 'Show more'],
    refresh: ['نوێکردنەوەی دۆخ', 'تحديث الحالة', 'Refresh status'],
    cancel: ['هەڵوەشاندنەوە', 'إلغاء', 'Cancel'],
    cash: ['نەقد', 'نقداً', 'Cash'],
    transfer: ['حەواڵە', 'تحويل', 'Transfer'],
    card: ['کارت', 'بطاقة', 'Card'],
    other: ['شێوازی تر', 'طريقة أخرى', 'Other'],
    manual: ['دەستی', 'يدوي', 'Manual'],
    customer_charge: ['قەرزی هەژمار', 'مبلغ مستحق', 'Account charge'],
    customer_payment: ['پارەدان', 'دفعة', 'Payment'],
    refund: ['گەڕاندنەوە', 'استرداد', 'Refund'],
    adjustment: ['ڕێکخستن', 'تسوية', 'Adjustment'],
    transaction: ['مامەڵە', 'حركة', 'Transaction'],
    issued: ['دەرچووە', 'صادرة', 'Issued'],
    paid: ['دراوە', 'مدفوعة', 'Paid'],
    partially_paid: ['بەشێکی دراوە', 'مدفوعة جزئياً', 'Partially paid'],
    unpaid: ['نەدراوە', 'غير مدفوعة', 'Unpaid'],
    overdue: ['دواکەوتووە', 'متأخرة', 'Overdue'],
    void: ['هەڵوەشاوە', 'ملغاة', 'Void'],
    draft: ['ڕەشنووس', 'مسودة', 'Draft'],
    failed: ['سەرنەکەوت', 'فشلت', 'Failed'],
    cancelled: ['هەڵوەشێنراوە', 'أُلغيت', 'Cancelled'],
    loadError: ['زانیارییەکان بار نەبوون. دووبارە هەوڵ بدەوە.', 'تعذّر تحميل البيانات. حاول مجدداً.', 'Could not load the data. Try again.'],
    retry: ['دووبارە هەوڵ بدەوە', 'إعادة المحاولة', 'Retry'],
    cargo: ['کرێی بارەکان', 'رسوم الشحنات', 'Shipment charges'],
    credit: ['باڵانسی زیادە', 'رصيد دائن', 'Credit balance'],
    load: ['بار', 'شحنة', 'Load'],
    title: ['داهات، خەرجی و باڵانسی کڕیاران', 'الإيرادات والمصروفات وأرصدة العملاء', 'Revenue, expenses and customer balances'],
    book: ['تۆماری دارایی', 'السجل المالي', 'Financial ledger'],
    summary: ['پوختەی دارایی', 'الملخص المالي', 'Financial summary'],
    loading: ['زانیاریی دارایی بار دەکرێت…', 'جارٍ تحميل البيانات المالية…', 'Loading finance data…'],
    slow: ['بارکردنی زانیاریی دارایی درێژەی کێشا.', 'استغرق تحميل البيانات المالية وقتاً طويلاً.', 'Finance data is taking longer than expected.'],
    limited: ['تەنها مامەڵەکان بەردەستن. بۆ نوێکردنەوەی باڵانس و کۆی گشتی دووبارە هەوڵ بدەوە.', 'تتوفر الحركات فقط. أعد المحاولة لتحديث الأرصدة والإجماليات.', 'Only transactions are available. Retry to update balances and totals.'],
    fxGap: ['نرخی گۆڕینەوە بەردەست نییە. کۆی پەیوەندیدار نیشان نەدراوە.', 'سعر الصرف غير متاح. لن تظهر الإجماليات المتأثرة.', 'Missing exchange rate. Affected totals are unavailable.'],
    costGap: ['خەرجییەکان تەواو نەهاتن. کۆی خەرجی و قازانج بەردەست نین.', 'بيانات التكاليف غير مكتملة. إجمالي المصروفات والربح غير متاحين.', 'Some costs are missing. Total expenses and profit are unavailable.'],
    fxCaption: ['بڕەکان بە نرخی ئێستای گۆڕینەوە بە دۆلار پیشان دەدرێن.', 'تُعرض المبالغ بالدولار بسعر الصرف الحالي.', 'Amounts are shown in USD at current exchange rates.'],
    revenue: ['داهاتی بارەکان', 'إيرادات الشحن', 'Shipment revenue'],
    collected: ['پارەی وەرگیراو', 'المبالغ المحصّلة', 'Shipment payments'],
    outstanding: ['پارەی ماوەی بار', 'المتبقي على الشحنات', 'Shipment balance due'],
    costs: ['خەرجییەکان', 'المصروفات', 'Expenses'],
    manualCosts: ['خەرجیی دەستی', 'مصروفات يدوية', 'Manual expenses'],
    operating: ['خەرجیی کارکردن', 'المصروفات التشغيلية', 'Operating costs'],
    profit: ['قازانجی خەمڵێنراو', 'الربح التقديري', 'Estimated profit'],
    extraIncome: ['داهاتی تر', 'إيرادات أخرى', 'Other income'],
    income: ['داهات', 'إيرادات', 'Income'],
    expense: ['خەرجی', 'مصروف', 'Expense'],
    netRule: ['داهاتی بارەکان و داهاتی تر دوای لابردنی خەرجییەکان', 'إيرادات الشحن والإيرادات الأخرى بعد خصم المصروفات', 'Shipment revenue plus other income less expenses'],
    report: ['ڕاپۆرتی مانگانە', 'التقرير الشهري', 'Monthly report'],
    month: ['مانگ', 'الشهر', 'Month'],
    getReport: ['پیشاندانی ڕاپۆرت', 'عرض التقرير', 'Show report'],
    reportTime: ['بەپێی بەرواری تۆمارکردن بە کاتی هەولێر', 'حسب تاريخ التسجيل بتوقيت أربيل', 'By entry date in Erbil time'],
    reportWait: ['ڕاپۆرت بار دەکرێت…', 'جارٍ تحميل التقرير…', 'Loading report…'],
    invalidMonth: ['مانگ و ساڵێکی دروست هەڵبژێرە.', 'اختر شهراً وسنة صحيحين.', 'Select a valid month and year.'],
    shipments: ['ژمارەی بار', 'عدد الشحنات', 'Shipments'],
    billed: ['کۆی بار', 'إجمالي الشحن', 'Shipment total'],
    weight: ['کێش', 'الوزن', 'Weight'],
    volume: ['قەبارە', 'الحجم', 'Volume'],
    cartons: ['کارتۆن', 'الكراتين', 'Cartons'],
    routes: ['دابەشکردن بەپێی ڕێڕەو', 'التوزيع حسب المسار', 'By route'],
    route: ['ڕێڕەو', 'المسار', 'Route'],
    modes: ['دابەشکردن بەپێی گواستنەوە', 'التوزيع حسب وسيلة النقل', 'By transport mode'],
    mode: ['گواستنەوە', 'وسيلة النقل', 'Transport'],
    sea: ['دەریایی', 'بحري', 'Sea'],
    air: ['ئاسمانی', 'جوي', 'Air'],
    land: ['وشکانی', 'بري', 'Land'],
    multimodal: ['تێکەڵ', 'متعدد الوسائط', 'Multimodal'],
    hawler: ['هەولێر', 'أربيل', 'Erbil'],
    dubai: ['دوبەی', 'دبي', 'Dubai'],
    china: ['چین', 'الصين', 'China'],
    usa: ['ئەمریکا', 'الولايات المتحدة', 'United States'],
    balanceTitle: ['باڵانسی کڕیاران', 'أرصدة العملاء', 'Customer balances'],
    customerHint: ['پارەی ماوەی بار لەگەڵ جووڵەی هەژمار', 'المتبقي على الشحنات بعد احتساب حركات الحساب', 'Outstanding shipments adjusted for account activity'],
    customerSearch: ['گەڕان بە GC، ناو یان ژمارە', 'البحث برمز GC أو الاسم أو الهاتف', 'Search GC, name or phone'],
    balances: ['هەموو هەژمارەکان', 'كل الحسابات', 'All accounts'],
    owing: ['قەرزدار', 'عليه رصيد', 'Balance due'],
    settled: ['یەکلاییکراوە', 'تمت التسوية', 'Settled'],
    hasPayment: ['پارەیان داوە', 'لديهم دفعات', 'With payments'],
    oldUnpaid: ['ڕیزی پارەنەدراوی 30 ڕۆژ یان زیاتر', 'بند غير مسدد منذ 30 يومًا أو أكثر', 'Unpaid line for 30+ days'],
    oldestLine: ['کۆنترین ڕیزی پارە نەدراو', 'أقدم بند غير مسدد', 'Oldest unpaid line'],
    creditsHeld: ['خاوەن باڵانسی زیادە', 'حسابات دائنة', 'Accounts in credit'],
    matchedTotals: ['کۆی ئەنجامەکان', 'إجمالي النتائج', 'Matching totals'],
    backToSummary: ['گەڕانەوە بۆ سەرەوە', 'العودة للأعلى', 'Back to top'],
    cargoHint: ['کرێ و پارەدانەکانی هەمان لیستی بارەکان. بۆ وردەکاری هەژمارەکە بکەرەوە.', 'رسوم الشحنات ودفعاتها من قائمة الشحنات نفسها. افتح الحساب للتفاصيل.', 'Charges and receipts come from the shipment list. Open an account for details.'],
    cargoError: ['هەژماری بارەکان تەواو بار نەبوو.', 'لم تكتمل قراءة حسابات الشحنات.', 'Shipment balances could not be loaded in full.'],
    unpriced: ['بێ نرخ', 'غير مسعّر', 'Unpriced'],
    billedCargo: ['کۆی کرێی بارەکان', 'إجمالي رسوم الشحنات', 'Shipment charges'],
    noCode: ['بێ کۆدی GC', 'بلا رمز GC', 'Missing GC code'],
    namedHint: ['هەژماری بێ کۆدی GC بە ناو تۆمار کراوە و لە پۆرتاڵی کڕیار دەرناکەوێت.', 'تُسجّل الحسابات دون رمز GC بالاسم ولا تظهر في بوابة العميل.', 'Accounts without a GC code are recorded by name and do not appear in the customer portal.'],
    pricePending: ['چاوەڕێی نرخ', 'بانتظار التسعير', 'Pricing pending'],
    openAccount: ['کردنەوەی حساب','فتح الحساب','Open account'],
    oldBook: ['تۆمارە پێشووەکان و جووڵەی دەفتەر', 'السجلات السابقة وحركة الدفتر', 'Earlier records and manual entries'],
    oldHint: ['ئەم تۆمارانە بە نرخەکانی بارەکانی سەرەوە زیاد ناکرێن. قازانجی ئەم بەشە تەنها بۆ دەفتەری پێشووە.', 'لا تُضاف هذه السجلات إلى رسوم الشحنات أعلاه. يخص الربح في هذا القسم الدفتر السابق فقط.', 'These records are excluded from shipment charges above. The profit figure here covers only the earlier ledger.'],
    oldCustomers: ['وردەکاریی دەفتەری پێشوو', 'تفاصيل الدفتر السابق', 'Earlier ledger details'],
    receivedInMonth: ['پارەی وەرگیراوی مانگ', 'مقبوضات الشهر', 'Receipts this month'],
    loadPeriod: ['کرێ بۆ ئەو بارانەیە کە ئەم مانگە کرانەوە و نرخیان دیارە. پارەدان بە ڕۆژی وەرگرتنە و دەکرێت بۆ بارێکی پێشوو بێت.', 'تخص الرسوم البنود المسعّرة للشحنات المفتوحة هذا الشهر. تُحسب الدفعات بتاريخ الاستلام وقد تخص شحنات سابقة.', 'Charges cover priced items on shipments opened this month. Payments use the receipt date and may cover earlier shipments.'],
    loadActivity: ['بارەکانی مانگ','شحنات الشهر','Monthly shipments'],
    transactions: ['مامەڵە داراییەکان', 'الحركات المالية', 'Transactions'],
    newEntry: ['تۆمارکردنی مامەڵە', 'تسجيل حركة', 'New transaction'],
    editEntry: ['دەستکاریکردنی مامەڵە', 'تعديل حركة', 'Edit transaction'],
    transactionSearch: ['گەڕان بە GC، سەرچاوە یان تێبینی', 'البحث برمز GC أو المرجع أو الملاحظة', 'Search GC, reference or note'],
    allTypes: ['هەموو جۆرەکان', 'كل الأنواع', 'All types'],
    from: ['لە بەرواری', 'من تاريخ', 'From'],
    to: ['تا بەرواری', 'إلى تاريخ', 'To'],
    dateInvalid: ['بەرواری کۆتایی نابێت پێش دەستپێک بێت.', 'تاريخ النهاية يجب ألا يسبق تاريخ البداية.', 'End date cannot be earlier than start date.'],
    export: ['داگرتنی CSV', 'تنزيل CSV', 'Download CSV'],
    exportNote: ['هەموو ئەنجامەکانی گەڕان دەخرێنە فایلەکەوە.', 'يشمل الملف كل نتائج البحث.', 'Includes all matching rows.'],
    clear: ['پاککردنەوەی فلتەر', 'مسح عوامل التصفية', 'Reset filters'],
    type: ['جۆر', 'النوع', 'Type'],
    amount: ['بڕ', 'المبلغ', 'Amount'],
    reference: ['سەرچاوە', 'المرجع', 'Reference'],
    note: ['تێبینی', 'ملاحظة', 'Note'],
    actions: ['کردارەکان', 'الإجراءات', 'Actions'],
    edit: ['دەستکاری', 'تعديل', 'Edit'],
    noRows: ['هیچ تۆمارێک نییە.', 'لا توجد سجلات.', 'No entries yet.'],
    noResults: ['هیچ ئەنجامێک نەدۆزرایەوە.', 'لا توجد نتائج مطابقة.', 'No matching entries.'],
    prevPage: ['پێشوو', 'السابق', 'Previous'],
    nextPage: ['دواتر', 'التالي', 'Next'],
    save: ['پاشەکەوتکردن', 'حفظ', 'Save'],
    saving: ['پاشەکەوت دەکرێت…', 'جارٍ الحفظ…', 'Saving…'],
    saved: ['مامەڵەکە تۆمار کرا.', 'تم حفظ الحركة.', 'Transaction saved.'],
    saveFailed: ['پاشەکەوتکردن پشتڕاست نەکرایەوە. پێش هەوڵدانەوە تۆمارەکان بپشکنە.', 'تعذّر تأكيد الحفظ. راجع السجل قبل المحاولة مجدداً.', 'Save could not be confirmed. Check the ledger before trying again.'],
    invalidAmount: ['بڕێکی لە سەرووی سفر بە زۆرترین دوو ژمارە دوای کۆما بنووسە.', 'أدخل مبلغاً موجباً بمنزلتين عشريتين على الأكثر.', 'Enter a positive amount with up to two decimal places.'],
    invalidGC: ['کۆدێکی دروستی GC بنووسە.', 'أدخل رمز GC صحيحاً.', 'Enter a valid GC code.'],
    needGC: ['کۆدی کڕیار بۆ ئەم مامەڵەیە پێویستە.', 'رمز العميل مطلوب لهذه الحركة.', 'This transaction requires a customer code.'],
    gcHelp: ['کۆدی کڕیار', 'رمز العميل', 'Customer code'],
    optional: ['ئارەزوومەندانە', 'اختياري', 'Optional'],
    branch: ['لق', 'الفرع', 'Branch'],
    category: ['پۆل', 'الفئة', 'Category'],
    description: ['وەسف', 'الوصف', 'Description'],
    legacyCost: ['خەرجیی پێشوو', 'تكاليف سابقة', 'Legacy cost'],
    currency: ['دراو', 'العملة', 'Currency'],
    original: ['بڕ بەپێی دراو', 'المبالغ حسب العملة', 'Amounts by currency'],
    invoiceHistory: ['مێژووی پسووڵەکان', 'سجل الفواتير', 'Invoice history'],
    cashHeading: ['قاسەی لقەکان', 'صناديق الفروع', 'Branch cash'],
    jump: ['بەشەکانی دارایی', 'أقسام المالية', 'Finance sections'],
    records: ['ژمارەی تۆمار', 'عدد السجلات', 'Records'],
    back: ['سەرەوە', 'للأعلى', 'Top'],
    status: ['دۆخ', 'الحالة', 'Status'],
    company: ['خەرجیی کۆمپانیا', 'تكاليف الشركة', 'Company costs'],
    companySearch: ['گەڕان بە وەسف، لق یان پۆل', 'البحث بالوصف أو الفرع أو الفئة', 'Search description, branch or category'],
    counted: ['لە حیسابدا', 'ضمن الإجمالي', 'In totals'],
    fixture: ['تاقیکاری، لە کۆدا نییە', 'تجريبية، خارج الإجمالي', 'Test entry, excluded'],
    adjustmentHint: ['بڕەکە بە قەرزی کڕیار زیاد دەکرێت.', 'سيُضاف المبلغ إلى رصيد العميل المستحق.', 'The amount increases the customer balance due.'],
    paymentHint: ['بڕەکە لە قەرزی کڕیار کەم دەکرێتەوە.', 'سيُخصم المبلغ من رصيد العميل المستحق.', 'The amount reduces the customer balance due.'],
    backupTitle: ['پاشەکەوتی ڕۆژانە', 'النسخ الاحتياطي اليومي', 'Daily backup'],
    backupWait: ['دۆخی پاشەکەوت دەپشکنرێت…', 'جارٍ التحقق من حالة النسخ…', 'Checking backup status…'],
    backupInfo: ['دوایین پاشەکەوت و تاقیکردنەوەی گەڕاندنەوە بپشکنە.', 'تحقق من آخر نسخة احتياطية واختبار الاستعادة.', 'Check the latest backup and restore test.'],
    backupCheck: ['پشکنینی دۆخ', 'التحقق من الحالة', 'Check status'],
    backupTested: ['دوایین کۆپیی گەڕێندراوە لە تاقیکردنەوەدا','آخر نسخة نجح اختبار استعادتها','Last restore-tested copy'],
    backupAge: ['تەمەنی ئەو کۆپییە','عمر تلك النسخة','Age of that copy'],
    backupDuration: ['ماوەی تاقیکردنەوەی گەڕاندنەوە','مدة اختبار الاستعادة','Restore test duration'],
    backupHour: ['کاتژمێر','ساعة','hr'], backupMin: ['خولەک','دقيقة','min'], backupSec: ['چرکە','ثانية','sec'],
    backupLatest: ['دوایین هەوڵ بە کاتی هەولێر', 'آخر محاولة بتوقيت أربيل', 'Last attempt in Erbil time'],
    backupSchedule: ['خشتەی ڕۆژانە بە کاتی هەولێر', 'الجدول اليومي بتوقيت أربيل', 'Daily schedule in Erbil time'],
    backupOff: ['خشتەکە ناچالاکە', 'الجدول متوقف', 'Schedule disabled'],
    backupCopy: ['داتابەیس و فایلەکان', 'قاعدة البيانات والملفات', 'Database and files'],
    backupRestore: ['تاقیکردنەوەی گەڕاندنەوە', 'اختبار الاستعادة', 'Restore test'],
    backupSuccess: ['سەرکەوتوو بوو', 'نجح', 'Succeeded'],
    backupFailure: ['سەرکەوتوو نەبوو', 'فشل', 'Failed'],
    backupSkip: ['جێبەجێ نەکرا', 'لم يُنفّذ', 'Skipped'],
    backupCancel: ['هەڵوەشایەوە', 'أُلغي', 'Cancelled'],
    backupAwaiting: ['چاوەڕوانی ئەنجام', 'بانتظار النتيجة', 'Awaiting result'],
    backupInProgress: ['بەردەوامە', 'جارٍ التنفيذ', 'In progress'],
    backupCurrentStep: ['هەنگاوی ئێستا', 'الخطوة الحالية', 'Current step'],
    backupFailedStep: ['هەنگاوی سەرنەکەوتوو', 'الخطوة التي فشلت', 'Failed step'],
    backupDump: ['کۆپیکردنی داتابەیس', 'نسخ قاعدة البيانات', 'Database export'],
    backupEncrypt: ['شفرەکردن و بارکردن', 'التشفير والرفع', 'Encryption and upload'],
    backupCopyFiles: ['پاشەکەوتکردنی فایلەکان', 'نسخ الملفات', 'File backup'],
    backupVerify: ['پشکنینی کۆپیی R2', 'التحقق من نسخة R2', 'R2 integrity check'],
    backupPrepare: ['ئامادەکردنی کۆپیی تاقیکردنەوە', 'تجهيز نسخة الاختبار', 'Test environment setup'],
    backupDecrypt: ['داگرتن و کردنەوەی شفرە', 'التنزيل وفك التشفير', 'Download and decryption'],
    backupRestoreDb: ['گەڕاندنەوەی داتابەیس', 'استعادة قاعدة البيانات', 'Database restore'],
    backupCompare: ['بەراوردی داتابەیس', 'مقارنة قاعدة البيانات', 'Database comparison'],
    backupRestoreFiles: ['گەڕاندنەوە و پشکنینی فایلەکان', 'استعادة الملفات وفحصها', 'File restore and verification'],
    backupRecordHistory: ['تۆمارکردنی ئەنجام لە R2', 'حفظ النتيجة في R2', 'Saving the result in R2'],
    backupUnknown: ['نادیارە', 'غير معروف', 'Unknown'],
    backupVerified: ['پاشەکەوت و گەڕاندنەوە سەرکەوتوو بوون', 'نجح النسخ واختبار الاستعادة', 'Backup and restore test passed'],
    backupRestoreFailed: ['پاشەکەوت سەرکەوتوو بوو. تاقیکردنەوەی گەڕاندنەوە شکستی هێنا.', 'نجح النسخ الاحتياطي وفشل اختبار الاستعادة.', 'Backup saved. Restore test failed.'],
    backupReportFailed: ['پاشەکەوت و گەڕاندنەوە سەرکەوتوو بوون. تۆمارکردنی ئەنجام شکستی هێنا.', 'نجح النسخ واختبار الاستعادة وفشل تسجيل النتيجة.', 'Backup and restore passed. Recording the result failed.'],
    backupReport: ['تۆمارکردنی ئەنجام', 'تسجيل النتيجة', 'Result report'],
    backupFailed: ['دوایین هەوڵ سەرکەوتوو نەبوو', 'لم تنجح المحاولة الأخيرة', 'Last run failed'],
    backupStale: ['زیاتر لە 36 کاتژمێر بەسەر دوایین پاشەکەوتدا تێپەڕیوە', 'مضت أكثر من 36 ساعة على آخر نسخة', 'Last backup is over 36 hours old'],
    backupPartial: ['هەموو پشکنینەکان پشتڕاست نەکراونەتەوە', 'لم تتأكد نتيجة جميع الفحوص', 'Some checks are unconfirmed'],
    backupRunning: ['پاشەکەوت لە جێبەجێکردندایە', 'النسخ قيد التنفيذ', 'Backup in progress'],
    backupNever: ['هیچ هەوڵێک تۆمار نەکراوە', 'لا توجد محاولات مسجلة', 'No recorded attempts'],
    backupSetup: ['پشکنینی ڕێکخستنەکان سەرکەوتوو نەبوو. کلیلی نهێنی لە چاتدا مەبنێرە. ڕێنمایی ڕێکخستن بخوێنەوە.', 'فشل التحقق من الإعدادات. راجع دليل الإعداد وتجنب إرسال المفاتيح السرية في المحادثة.', 'The settings check failed. Review the setup guide. Keep secret keys out of chat.'],
    backupView: ['وردەکاریی هەوڵەکە', 'تفاصيل المحاولة', 'View run'],
    backupHistory: ['مێژووی پاشەکەوت', 'سجل النسخ الاحتياطي', 'Backup history'],
    backupGuide: ['ڕێنمایی ڕێکخستن', 'دليل الإعداد', 'Setup guide'],
    backupCache: ['دۆخەکە دەکرێت تا خولەکێک دوا بکەوێت.', 'قد يتأخر تحديث الحالة دقيقة واحدة.', 'Status can take a minute to update.'],
    backupError: ['دۆخی پاشەکەوت بەردەست نییە. مێژوو بپشکنە یان دووبارە هەوڵ بدە.', 'تعذر التحقق من حالة النسخ. راجع السجل أو أعد المحاولة.', 'Backup status is unavailable. Check the history or try again.'],
  };
  const financeLangs = ['ckb','ar','en'];
  // Read-only fallback for accounts that used Finance before site-wide language settings.
  const legacyFinancePref = () => `gc-staff-finance-language:${state.staff?.id || state.session?.user?.id}`;
  let financeLang = 'ckb';
  function readFinanceLanguage(preferred = state.staff?.settings?.locale || state.staff?.locale) {
    let saved;
    try { saved = localStorage.getItem(legacyFinancePref()); } catch { /* session only */ }
    const locale = window.GCLocale;
    financeLang = locale?.useProfile(preferred,saved) || [preferred,saved,'ckb'].find(value => financeLangs.includes(value));
    // Authentication returns only the staff identity. On a new device, load
    // a saved profile language without delaying the initial view or replacing
    // a choice made while this request was in flight. Settings loads it itself.
    const staff = state.staff;
    if (!staff || !locale || locale.hasChoice || financeLangs.includes(preferred) ||
        requestedStaffTab() === 'settings') return;
    void hub('profile').then(({ profile }) => {
      const value = profile?.settings?.locale;
      if (staff === state.staff && financeLangs.includes(value)) locale.useProfile(value);
    }).catch(() => { /* the picker remains available when the profile is offline */ });
  }
  const finPick = (ckb,ar,en) => financeLang === 'en' ? en : financeLang === 'ar' ? ar : ckb;
  const ft = key => Object.hasOwn(financeWords,key) ? finPick(...financeWords[key]) : '';
  const finDir = () => financeLang === 'en' ? 'ltr' : 'rtl';
  const finLocale = node => {
    if (node) { node.lang = financeLang; node.dir = finDir(); }
  };
  const finFormatters = new Map();
  const finDate = (raw,time = true) => {
    if (!raw) return '—';
    // Timestamp-without-time-zone fields in the ledger are UTC.
    const value = String(raw).replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:)/, '$1T$2');
    const parsed = new Date(/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?$/.test(value) ? value + 'Z' : value);
    if (Number.isNaN(parsed.getTime())) return '—';
    if (financeLang === 'ckb') {
      const wall = new Date(parsed.valueOf() + 3*3600000).toISOString();
      return wall.slice(0,10).split('-').reverse().join('/') + (time ? ' · '+wall.slice(11,16) : '');
    }
    const key = financeLang + time;
    if (!finFormatters.has(key)) finFormatters.set(key,new Intl.DateTimeFormat(financeLang === 'ar' ? 'ar-IQ' : 'en-GB',{
      numberingSystem:'latn',calendar:'gregory',day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Baghdad',
      ...(time ? {hour:'2-digit',minute:'2-digit',hourCycle:'h23'} : {})
    }));
    return finFormatters.get(key).format(parsed);
  };
  const finDay = raw => {
    const v = String(raw || '');
    if (/^\d{4}-\d\d-\d\d$/.test(v)) return v;
    const t = Date.parse(/^\d{4}-\d\d-\d\d[ T][\d:.]+$/.test(v) ? v.replace(' ','T')+'Z' : v);
    return Number.isFinite(t) ? new Date(t+3*3600000).toISOString().slice(0,10) : '';
  };
  const finMoney = (v,c = 'USD') => v == null || !Number.isFinite(Number(v)) ? '—' : `<bdi dir="ltr">${esc(money(v,c))}</bdi>`;
  const finPlace = raw => {
    const key = String(raw || '').toLowerCase();
    return ft(key === 'erbil' ? 'hawler' : key) || raw || '—';
  };
  const finModal = (title,body,footer) => {
    const back = openModal(title,body,footer);
    back.classList.add('gc-fin-modal');
    finLocale(back);
    back.querySelector('.modal-head .eyebrow').textContent = `Globall Cloud · ${ft('finance')}`;
    back.querySelector('[data-close]').setAttribute('aria-label',ft('close'));
    return back;
  };
  function financeHead() {
    const title = document.getElementById('pageTitle'), sub = document.getElementById('pageSub');
    if (state.tab === 'finance') {
      for (const el of [document.getElementById('view'),title,sub]) finLocale(el);
      title.textContent = ft('finance');
      sub.textContent = ft('title');
      document.title = `${ft('finance')} — Globall Cloud Staff`;
    } else {
      for (const el of [document.getElementById('view'),title,sub]) {
        el?.removeAttribute('dir');
        el?.removeAttribute('lang');
      }
    }
    const dock = document.querySelector('#gcStaffMobileDock [data-mobile-tab="finance"]');
    if (dock && dock.getAttribute('aria-label') !== ft('finance')) dock.setAttribute('aria-label',ft('finance'));
    document.querySelectorAll('.nav-btn[data-tab="finance"] .nav-icon + span, #gcStaffMobileDock [data-mobile-tab="finance"] .gc-staff-mobile-label').forEach(el => {
      if (el.textContent !== ft('finance')) el.textContent = ft('finance');
      finLocale(el);
    });
  }
  window.gcStaffFinanceLocale = Object.freeze({
    get lang() { return financeLang; }, get dir() { return finDir(); },
    pick:finPick, t:ft, date:finDate, day:finDay, apply:finLocale,
  });
  let repaintFinance = null;
  function refreshLanguage() {
    financeLang = window.GCLocale.lang;
    if (state.tab === 'alerts') redrawStaffAlerts?.();
    if (state.tab === 'customer-chat') redrawSupport?.();
    if (state.tab === 'customers') redrawDirectory?.();
    if (!state.staff || !document.getElementById('view')) return;
    financeHead();
    if (state.tab === 'finance' && canViewFinance()) repaintFinance?.();
    const backup = document.querySelector('.gc-backup-card');
    if (backup) {
      finLocale(backup);
      backup.querySelector('h2').textContent = ft('backupTitle');
      backup.querySelector('p').textContent = ft('backupInfo');
      backup.querySelector('button').textContent = ft('backupCheck');
    }
  }
  window.addEventListener('gc:languagechange',refreshLanguage);
  window.addEventListener('gc:localeready',() => {
    if (state.staff && document.getElementById('view')) { readFinanceLanguage(); refreshLanguage(); }
  },{once:true});
  function financeProblem(view,slow = false) {
    view.innerHTML = `<div class="empty" role="alert">
      <strong>${ft(slow ? 'slow' : 'loadError')}</strong>
      <button type="button" class="btn" data-retry>${ft('retry')}</button></div>`;
    repaintFinance = () => financeProblem(view,slow);
    view.querySelector('[data-retry]').onclick = () => loadTab('finance',true);
  }
  const finTypes = ['income','expense','customer_payment','customer_charge','refund','adjustment'];
  const finType = v => ft(({cost:'expense',out:'expense',payment:'customer_payment'})[v] || v) || v || '—';
  const finTypesHtml = () => finTypes.map(type => `<option value="${type}">${ft(type)}</option>`).join('');
  const finFixture = x => x.gc_code === 'GC-TEST-001' && ['TEST-FIN-INC-001','TEST-FIN-PAY-001','TEST-FIN-EXP-001'].includes(x.reference);
  const finCount = value => value == null ? '—' : `<bdi dir="ltr">${number(value)}</bdi>`;
  const finKpi = (key,value,hint='') => `<div class="kpi"><span>${ft(key)}</span><strong>${value}</strong>${hint ? `<small>${hint}</small>` : ''}</div>`;
  const finSummary = report => {
    const s = report.summary || {};
    const expense = s.expense_usd ?? (s.manual_expense_usd != null && s.operating_cost_usd != null
      ? Number(s.manual_expense_usd) + Number(s.operating_cost_usd) : null);
    const warnings = [
      report.missing_rates?.length ? `${ft('fxGap')} <bdi>${esc(report.missing_rates.join(', '))}</bdi>` : '',
      report.costs_available === false ? ft('costGap') : '',
    ].filter(Boolean);
    const rate = Number(report.exchange_rate_usd_iqd);
    const currencies = [s.revenue_by_currency,s.collected_by_currency,s.outstanding_by_currency,s.costs_by_currency];
    const codes = [...new Set(currencies.flatMap(group => Object.keys(group || {})))].sort();
    return `${warnings.map(msg => `<p class="gc-fin-warn" role="alert">${msg}</p>`).join('')}
      <div class="grid-kpi gc-fin-summary">
        ${finKpi('revenue',finMoney(s.revenue_usd),`${ft('shipments')} · ${finCount(s.shipment_count)}`)}
        ${finKpi('collected',finMoney(s.collected_usd))}
        ${finKpi('outstanding',finMoney(s.outstanding_usd))}
        ${finKpi('extraIncome',finMoney(s.other_income_usd))}
        ${finKpi('costs',finMoney(expense),`${ft('operating')} ${finMoney(s.operating_cost_usd)} · ${ft('manualCosts')} ${finMoney(s.manual_expense_usd)}`)}
        ${finKpi('profit',finMoney(s.profit_usd),ft('netRule'))}
      </div>
      <div class="gc-fin-rate">${ft('fxCaption')} ${rate > 0 ? `<bdi dir="ltr">1 USD = ${number(rate)} IQD</bdi>` : ''}</div>
      ${codes.length ? `<details class="gc-fin-breakdown"><summary>${ft('original')}</summary>
        ${finTable('original',['currency','revenue','collected','outstanding','operating'],codes.map(code => [esc(code),
          ...currencies.map((group,i) => finMoney(i === 3 && report.costs_available === false ? null : group?.[code] ?? 0,code))]))}</details>` : ''}`;
  };
  const finRow = (cols,values) => `<tr>${values.map((value,i) => `<td data-label="${esc(ft(cols[i]) || cols[i])}"><div>${value}</div></td>`).join('')}</tr>`;
  const finEmpty = (cols,label='noRows') => `<tr><td colspan="${cols.length}"><div class="empty">${ft(label)}</div></td></tr>`;
  function finTable(label,cols,rows,bodyId='') {
    return `<div class="table-wrap" tabindex="0" role="region" aria-label="${ft(label)}"><table class="table gc-fin-grid"><thead>
      <tr>${cols.map(key => `<th scope="col">${esc(ft(key) || key)}</th>`).join('')}</tr></thead>
      <tbody ${bodyId ? `id="${bodyId}"` : ''}>${rows.length ? rows.map(values => finRow(cols,values)).join('') : finEmpty(cols)}</tbody></table></div>`;
  }
  const finSearch = (id,label) => `<input class="field" id="${id}" type="search" aria-label="${ft(label)}" placeholder="${ft(label)}" autocomplete="off">`;
  const finList = (id,label,cols,tools,note='') => `<section class="card gc-fin-card ${id === 'financeCustomer' ? 'finance-debt-card' : ''}" id="${id}Card">
    <div class="card-head"><div><h3>${ft(label)}</h3>${note ? `<p class="muted">${note}</p>` : ''}</div><bdi class="pill" dir="ltr" role="status" id="${id}Count"></bdi></div>
    <div class="toolbar gc-fin-toolbar">${tools}</div>
    ${id==='financeCustomer' ? '<div id="finCustomerTotals" role="status" aria-atomic="true" hidden></div>' : ''}
    ${finTable(label,cols,[],id+'Rows')}
    <div class="gc-fin-pages" id="${id}Pages" hidden>
      <button type="button" class="btn" data-fin-prev>${ft('prevPage')}</button><bdi dir="ltr" role="status"></bdi>
      <button type="button" class="btn" data-fin-next>${ft('nextPage')}</button>
    </div></section>`;
  const finText = v => `<bdi translate="no">${esc(v || '—')}</bdi>`;
  const finMatch = (term,...values) => !term || values.some(v => String(v || '').toLowerCase().includes(term));
  function bindFinanceList(id,cols,rows,match,values,onFilter) {
    const card = document.getElementById(id+'Card');
    const body = card.querySelector('tbody'), counter = card.querySelector('#'+id+'Count');
    const pages = card.querySelector('.gc-fin-pages'), prev = pages.querySelector('[data-fin-prev]'), next = pages.querySelector('[data-fin-next]');
    let page = 0, matches = [];
    const size = 25;
    const draw = () => {
      const last = Math.max(0, Math.ceil(matches.length/size)-1);
      page = Math.min(Math.max(0,page),last);
      counter.textContent = `${number(matches.length)} / ${number(rows.length)}`;
      body.innerHTML = matches.slice(page*size,(page+1)*size).map(row => finRow(cols,values(row))).join('') ||
        finEmpty(cols,rows.length ? 'noResults' : 'noRows');
      pages.hidden = !last;
      pages.querySelector('bdi').textContent = `${page+1} / ${last+1}`;
      prev.disabled = page === 0;
      next.disabled = page >= last;
      card.dataset.page = String(page);
    };
    const query = id === 'financeCustomer' ? document.getElementById('financeCustomerSearch') : card.querySelector('input[type="search"]');
    const run = (initial = 0) => {
      const q = query.value.trim().toLowerCase();
      matches = rows.filter(row => match(row,q));
      onFilter?.(matches);
      page = initial;
      draw();
    };
    const controls = new Set([query, ...card.querySelectorAll('input,select')]);
    controls.forEach(control => control.addEventListener(control.type === 'search' ? 'input' : 'change',() => run()));
    const move = step => {
      page += step;
      draw();
      const region = card.querySelector('[role=region]');
      region.focus({preventScroll:true});
      card.scrollIntoView({block:'start'});
    };
    prev.onclick = () => move(-1);
    next.onclick = () => move(1);
    run(Number(card.dataset.page) || 0);
    return {run,rows:() => matches};
  }
  function financeCsv(filename,rows) {
    if (!canViewFinance() || !rows.length) return;
    const cell = raw => {
      const value = String(raw ?? '').replace(/[\r\n]+/g,' ');
      const safe = typeof raw !== 'number' && /^[\s\u0000-\u001f\ufeff]*[=+@\-]/.test(value) ? "'"+value : value;
      return '"'+safe.replace(/"/g,'""')+'"';
    };
    const bytes = '\ufeff'+rows.map(row => row.map(cell).join(',')).join('\r\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([bytes],{type:'text/csv;charset=utf-8'}));
    link.download = 'globall-'+filename+'.csv';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href),10000);
  }
  const finCols = {
    customer:['GC','customer','shipments','billed','paidTotal','balance','credit','ledger'],
    ledger:['date','type','GC','amount','reference','note','actions'],
    costs:['date','category','description','branch','route','amount'],
    loads:['GC','customer','lines','unpriced','billedCargo','paidTotal','balance','credit'],
  };
  const finFilter = (id,loads=false) => `<select id="${id}" aria-label="${ft('balances')}" class="field">
    ${['balances','owing','credit','settled',...(loads?['oldUnpaid','hasPayment','unpriced','noCode']:[])].map(key => `<option value="${key}">${ft(key)}</option>`).join('')}</select>`;
  const finFilterBalance = (select,due,credit) => select.value === 'balances' ||
    (select.value === 'owing' ? due > 0 : select.value === 'credit' ? credit > 0 : due === 0 && credit === 0);
  // Integer cents throughout. The service's balance already accounts for
  // receipts and settled items. Credits must never offset another GC's debt.
  function balanceTotals(rows) {
    let fees=0,paid=0,due=0,credit=0,pending=0,debtors=0,creditors=0;
    for (const x of rows) {
      fees+=x.billedCents;
      paid+=x.paidCents;
      pending+=x.unpriced;
      if (x.dueCents>0) { debtors++; due+=x.dueCents; }
      if (x.dueCents<0) { creditors++; credit-=x.dueCents; }
    }
    if (![fees,paid,due,credit,pending].every(Number.isSafeInteger)) return null;
    return {fees:fees/100,paid:paid/100,due:due/100,credit:credit/100,pending,debtors,creditors};
  }
  const loadRegister = data => {
    if (!Array.isArray(data.cargo_accounts)) return null;
    const seen = new Set(), rows = [];
    for (const item of data.cargo_accounts) {
      const key=item?.customer_key;
      const values=[item?.billed_usd,item?.paid_usd,item?.due_usd,item?.lines,item?.unpriced_lines];
      if (!key || typeof key!=='string' || !key.trim() || seen.has(key) ||
          values.some(v=>!['number','string'].includes(typeof v) || String(v).trim()==='' || !Number.isFinite(Number(v)))) return null;
      const [b,p,d]=values.slice(0,3).map(v=>Math.round(Number(v)*100));
      const [lines,waiting]=values.slice(3).map(Number);
      if (![b,p,d,lines,waiting].every(Number.isSafeInteger) || lines<0 || waiting<0 || waiting>lines || b<0 || p<0) return null;
      seen.add(key);
      const oldest=d>0 ? finDay(item.oldest_unpaid_at) : '';
      rows.push({...item,key,lines,billedCents:b,paidCents:p,dueCents:d,due:d/100,unpriced:waiting,oldest});
    }
    const totals=balanceTotals(rows);
    if (!totals) return null;
    rows.sort((a,b)=>Math.max(b.due,0)-Math.max(a.due,0) || a.due-b.due || b.unpriced-a.unpriced);
    rows.forEach((row,i)=>row.index=i);
    return {rows,...totals};
  };
  const balanceValue = (n,pending) => pending && n===0 ? ft('pricePending') : finMoney(n);
  const loadBalanceSummary = (data,r) => {
    if (!r) return `<div class="gc-fin-warn finance-debt-card" role="alert">${ft('cargoError')} <button type="button" class="btn" data-balances-retry>${ft('retry')}</button></div>`;
    const s=data.summary;
    const tile = (label,value,filter,hint='') => `<button type="button" class="kpi" data-balance-filter="${filter}" aria-controls="financeCustomerCard">
      <span>${ft(label)}<i aria-hidden="true">↓</i></span><strong>${value}</strong>${hint ? `<small>${hint}</small>` : ''}
    </button>`;
    return `<div class="grid-kpi gc-fin-summary" data-balance-summary>
      ${tile('balance',balanceValue(r.due,r.pending),'owing',ft('owing')+' · '+finCount(r.debtors))}
      ${tile('credit',finMoney(r.credit),'credit',ft('creditsHeld')+' · '+finCount(r.creditors))}
      ${tile('billedCargo',balanceValue(r.fees,r.pending),'balances',ft('shipments')+' · '+finCount(data.load_count))}
      ${tile('collected',finMoney(r.paid),'hasPayment')}
      ${finKpi('extraIncome',finMoney(s.other_income_usd))}
      ${finKpi('costs',finMoney(data.costs_available===false ? null : s.expense_usd))}
    </div>
    ${data.costs_available===false?`<p role="alert" class="gc-fin-warn">${ft('costGap')}</p>`:''}
    ${r.pending?`<button class="gc-fin-warn" type="button" data-price-notice data-balance-filter="unpriced" aria-controls="financeCustomerCard">
      ${ft('pricePending')} · ${finCount(r.pending)} ${ft('lines')} <span aria-hidden="true">↓</span>
    </button>`:''}
    `;
  };
  function financeDaily(register) {
    const search = finPick('گەڕان بە کۆدی GC یان ناو','البحث برمز GC أو الاسم','Find by GC code or name');
    const receive = finPick('وەرگرتنی پارە','قبض دفعة','Collect payment');
    const expense = finPick('خەرجی','مصروف','Expense');
    const hint = finPick('حسابی کڕیار بپشکنە، پاشان پارەکە تۆمار بکە.','راجع حساب العميل ثم سجّل الدفعة.','Review the account before recording a payment.');
    const cash = window.gcBusiness?.button('cash') || '';
    return `<section class="fin-daily" aria-label="${ft('finance')}">
      ${register?`<div role="search" class="fin-find">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
        <input id="financeCustomerSearch" type="search" class="field" enterkeyhint="search" autocomplete="off" placeholder="${search}" aria-label="${search}" aria-controls="financeCustomerRows" aria-describedby="finQuickStatus">
        <bdi dir="ltr" hidden data-fin-matches></bdi>
      </div>`:''}
      <div class="fin-daily-actions">
        ${register?`<button type="button" class="btn primary" data-fin-receive aria-controls="financeCustomerCard">${receive}</button>`:''}
        <button type="button" class="btn" data-fin-expense>${expense}</button>
        ${cash}
      </div>
      ${register?`<p class="muted" id="finQuickStatus" aria-live="polite" data-hint="${hint}">${hint}</p>`:''}
    </section>`;
  }
  const loadBalanceRows = r => !r ? '' : finList('financeCustomer','balanceTitle',finCols.loads,
      finFilter('finCustomerFilter',true)+`
      <button type="button" id="finCustomerClear" class="btn">${ft('clear')}</button>
      <button type="button" id="finCustomerCsv" class="btn" title="${ft('exportNote')}">${ft('export')}</button>`,
      ft('cargoHint')+(r.rows.some(x=>!x.gc_code)?' '+ft('namedHint'):''));
  function bindLoadRegister(register,view,current) {
    if (!register) {
      const retry=view.querySelector('[data-balances-retry]');
      if (retry) retry.onclick=()=>loadTab('finance',true);
      return;
    }
    const filter=view.querySelector('#finCustomerFilter'), search=view.querySelector('#financeCustomerSearch');
    const download=view.querySelector('#finCustomerCsv'), reset=view.querySelector('#finCustomerClear');
    const totals=view.querySelector('#finCustomerTotals');
    const receive=view.querySelector('[data-fin-receive]'), status=view.querySelector('#finQuickStatus');
    const matches=view.querySelector('[data-fin-matches]');
    const normalize = s => String(s||'').replace(/[٠-٩۰-۹]/g,ch=>String(ch.charCodeAt(0)%16)).replace(/gc[ -]*/ig,'gc');
    // Use calendar days in Baghdad, regardless of the branch's time zone.
    const cutoff=finDay(new Date(Date.now()-30*86400000).toISOString());
    const accounts=bindFinanceList('financeCustomer',finCols.loads,register.rows,(x,q)=>{
      if (!finMatch(normalize(q),normalize(x.gc_code),normalize(x.customer_label))) return false;
      if (filter.value==='unpriced') return x.unpriced>0;
      if (filter.value==='noCode') return !x.gc_code;
      if (filter.value==='hasPayment') return x.paidCents>0;
      if (filter.value==='oldUnpaid') return !!x.oldest && x.oldest<=cutoff;
      if (filter.value==='settled' && x.unpriced) return false;
      return finFilterBalance(filter,Math.max(0,x.due),Math.max(0,-x.due));
    },x=>[
      `<button class="btn gc-fin-account" type="button" data-balance-open="${x.index}" aria-label="${ft('openAccount')} · ${esc(x.gc_code || x.customer_label)}">${finText(x.gc_code||x.customer_label)}</button>`,
      x.gc_code ? finText(x.customer_label) : ft('noCode'),finCount(x.lines),finCount(x.unpriced),
      balanceValue(x.billedCents/100,x.unpriced),finMoney(x.paidCents/100),
      x.due>0 ? `<span class="gc-fin-due">${finMoney(x.due)}</span>${x.oldest ? `<small>${ft('oldestLine')} · <bdi>${finDate(x.oldest,false)}</bdi></small>` : ''}` :
        balanceValue(0,x.unpriced && !x.due),
      x.due<0 ? `<span class="gc-fin-credit">${finMoney(-x.due)}</span>` : finMoney(0),
    ],rows=>{
      const filtered=!!search.value || filter.value!=='balances';
      matches.hidden=!filtered;
      matches.textContent=filtered ? number(rows.length) : '';
      status.textContent=filtered && !rows.length
        ? finPick('هیچ حسابێک نەدۆزرایەوە. کۆد و فلتەرەکان بپشکنە.','لم يتم العثور على حساب. تحقق من الرمز والفلاتر.','No matching accounts. Check the code and filters.')
        : status.dataset.hint;
      download.disabled=!rows.length;
      reset.disabled=!filtered;
      totals.hidden=!rows.length || !filtered;
      if (totals.hidden) { totals.replaceChildren(); return; }
      const t=balanceTotals(rows);
      totals.innerHTML=`<strong>${ft('matchedTotals')} · ${finCount(rows.length)}</strong>
        <span>${ft('balance')} <b>${balanceValue(t.due,t.pending)}</b></span>
        <span>${ft('credit')} <b>${finMoney(t.credit)}</b></span>
        <span>${ft('billedCargo')} <b>${balanceValue(t.fees,t.pending)}</b></span>
        <span>${ft('collected')} <b>${finMoney(t.paid)}</b></span>
        ${t.pending ? `<span data-unpriced>${ft('unpriced')} <b>${finCount(t.pending)}</b></span>` : ''}`;
    });
    const select = value => {
      search.value='';
      filter.value=value;
      accounts.run();
    };
    view.querySelectorAll('[data-balance-filter]').forEach(button=>button.onclick=()=>{
      if (!current()) return;
      select(button.dataset.balanceFilter);
      view.querySelector('[data-fin-target="financeCustomerCard"]').click();
    });
    // Never post money on Enter. An exact, unique GC opens the existing
    // account review. Names and partial codes always require choosing a row.
    const findAccount=async()=>{
      if (!current() || receive.disabled) return;
      const term=normalize(search.value.trim()).toLowerCase();
      if (!term || !accounts.rows().length) { search.focus(); return; }
      const [first,...others]=accounts.rows();
      if (!others.length && first.gc_code && normalize(first.gc_code).toLowerCase()===term) {
        await openShipmentAccount(first.key,receive);
      } else {
        view.querySelector('[data-fin-target="financeCustomerCard"]').click();
      }
    };
    receive.onclick=findAccount;
    search.addEventListener('keydown',e=>{
      if (e.key==='Enter' && !e.isComposing) { e.preventDefault(); void findAccount(); }
    });
    reset.onclick=()=>{ select('balances'); search.focus(); };
    download.onclick=()=>{
      if (!current() || !accounts.rows().length) return;
      financeCsv('balances-'+finDay(new Date().toISOString()),[
        ['GC',ft('customer'),ft('lines'),ft('unpriced'),...['billedCargo','paidTotal','balance','credit'].map(key=>ft(key)+' (USD)'),ft('oldestLine')],
        ...accounts.rows().map(x=>[x.gc_code,x.customer_label,x.lines,x.unpriced,
          x.unpriced && !x.billedCents ? '' : x.billedCents/100,x.paidCents/100,
          x.unpriced && !x.due ? '' : Math.max(0,x.due),Math.max(0,-x.due),x.oldest])
      ]);
    };
    document.getElementById('financeCustomerRows').onclick=async e=>{
      const button=e.target.closest('[data-balance-open]'), selected=button && register.rows[Number(button.dataset.balanceOpen)];
      if (!selected || !current() || button.disabled) return;
      await openShipmentAccount(selected.key,button);
    };
  }
  const finLabels = ['balanceTitle','transactions','company','oldBook','cashHeading','invoiceHistory'];
  const finTargets = ['financeCustomerCard','financeCard','financeCostsCard','financePrior','gc-branch-cash-module','gcInvoiceHistoryPanel'];
  const finLinks = (register,limited) => {
    const links = finTargets.map((id,i) => {
      if (limited && i < 4 && i !== 1) return null;
      if (i === 5 && !['super_admin','admin','accountant'].includes(state.staff.role)) return null;
      if (i === 0 && !register) return null;
      return {id,label:ft(finLabels[i])};
    }).filter(Boolean);
    return `<nav class="gc-fin-links" aria-label="${ft('jump')}">
      <select class="field" id="finJump" aria-label="${ft('jump')}">
        <option value="">${ft('jump')}</option>
        ${links.map(x=>`<option value="${x.id}">${x.label}</option>`).join('')}
      </select>
      ${links.map(x=>`<button type="button" class="btn" data-fin-target="${x.id}">${x.label}</button>`).join('')}
      <button type="button" class="btn" data-fin-top aria-label="${ft('backToSummary')}" title="${ft('backToSummary')}">
        <svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 5h14M5 15l7-7 7 7M12 9v11"/></svg>
      </button></nav>`;
  };
  function captureFinanceView(view) {
    const values = [...view.querySelectorAll('.gc-fin-card input, .gc-fin-card select, #financeCustomerSearch')].map(el => [el.id,el.value]);
    const pages = [...view.querySelectorAll('.gc-fin-card')].map(el => [el.id,el.dataset.page]);
    return {values,pages,showPrior:view.querySelector('#financePrior')?.open,history:view.querySelector('#gcInvoiceHistoryPanel'),cash:view.querySelector('#gc-branch-cash-module')};
  }

  function paintFinance(data,limited,previous) {
    const view = document.getElementById('view');
    const byId = id => document.getElementById(id);
    const tx = data.transactions, customers = data.customers || [], costs = data.company_costs || [];
    const register = limited ? null : loadRegister(data);
    const tools = `${finSearch('financeSearch','transactionSearch')}
      <select id="gcLedgerType" aria-label="${ft('type')}" class="field"><option value="">${ft('allTypes')}</option>${finTypesHtml()}</select>
      <label>${ft('from')}<input class="field" id="finFrom" type="date"></label>
      <label>${ft('to')}<input class="field" id="finTo" type="date"></label>
      <button class="btn" type="button" id="finClear">${ft('clear')}</button>
      <button class="btn" type="button" id="finCsv" title="${ft('exportNote')}">${ft('export')}</button>
      <p id="finRangeError" class="gc-fin-warn" role="alert" hidden>${ft('dateInvalid')}</p>`;
    view.innerHTML = `${finLinks(register,limited)}
    <div class="section-head gc-fin-heading" id="financeTop">
      <div class="gc-fin-title"><h1>${ft('finance')}</h1><p>${ft('title')}</p></div>
      ${financeDaily(register)}
      ${limited ? '' : loadBalanceSummary(data,register)}
      <div class="actions">${canCheckBackup() ? `<button type="button" class="btn" id="finBackupBtn">${ft('backupTitle')}</button>` : ''}
        <button type="button" class="btn" id="monthlyReportBtn">${ft('report')}</button>
        <button class="btn primary" type="button" id="newFinance">+ ${ft('newEntry')}</button></div>
    </div>
    ${limited ? `<div class="gc-fin-warn" role="alert">${ft('limited')} <button type="button" class="btn" data-retry>${ft('retry')}</button></div>` : loadBalanceRows(register)}
    ${finList('finance','transactions',finCols.ledger,tools)}
    ${limited ? '' : finList('financeCosts','company',finCols.costs,finSearch('financeCostsSearch','companySearch'),data.costs_available === false ? ft('costGap') : '')}
    ${limited?'':`<details class="card gc-fin-prior" id="financePrior" ${previous?.showPrior?'open':''}>
      <summary>${ft('oldBook')}</summary><p class="muted">${ft('oldHint')}</p>
      ${finSummary(data)}
      ${finList('financeBook','oldCustomers',finCols.customer,finSearch('finPriorQ','customerSearch')+finFilter('finPriorFilter'),ft('customerHint'))}
    </details>`}`;
    for (const [id,value] of previous?.values || []) if (id && byId(id)) byId(id).value = value;
    for (const [id,page] of previous?.pages || []) if (byId(id) && page) byId(id).dataset.page = page;
    const current = () => view.isConnected && state.tab === 'finance' && canViewFinance() && state.data.finance === data;
    repaintFinance = () => { if (current()) paintFinance(data,limited,captureFinanceView(view)); };
    if (limited) view.querySelector('[data-retry]').onclick = () => loadTab('finance',true);
    const jump = id => {
      const target = byId(id);
      if (!target) return;
      if (target.tagName==='DETAILS') target.open=true;
      target.tabIndex = -1;
      target.focus({preventScroll:true});
      const anchor=id==='financeTop' ? view.closest('.gc-main') || view : target;
      anchor.scrollIntoView({block:'start'});
    };
    view.querySelectorAll('[data-fin-target]').forEach(button => button.onclick = () => jump(button.dataset.finTarget));
    view.querySelector('[data-fin-top]').onclick = () => jump('financeTop');
    byId('finJump').onchange = e => {
      const id = e.target.value;
      e.target.value = '';
      if (id) jump(id);
    };
    if (!limited) {
      bindLoadRegister(register,view,current);
      bindFinanceList('financeBook',finCols.customer,customers,(x,q) =>
        finMatch(q,x.gc_code,x.name,x.phone) && finFilterBalance(byId('finPriorFilter'),x.account_balance,x.credit_usd ?? 0),x => [
          finText(x.gc_code), `${finText(x.name)}<small dir="ltr">${esc(x.phone || '')}</small>`, finCount(x.shipment_count),
          finMoney(x.shipment_total),finMoney(x.shipment_paid),
          `<strong class="${x.account_balance > 0 ? 'tower-number-alert' : ''}">${finMoney(x.account_balance)}</strong>`,
          finMoney(x.credit_usd),finMoney(x.ledger_delta),
        ]);
      const category = x => x.category === 'legacy_operating_cost' ? ft('legacyCost') : x.category;
      bindFinanceList('financeCosts',finCols.costs,costs,(x,q) => finMatch(q,category(x),x.description,x.branch,finPlace(x.branch),x.route_key,x.currency),
        x => [finDate(x.occurred_at || x.created_at),finText(category(x)),finText(x.description),finText(finPlace(x.branch)),finText(x.route_key),finMoney(x.amount,x.currency)]);
    }
    const from = byId('finFrom'), until = byId('finTo'), type = byId('gcLedgerType');
    const ledger = bindFinanceList('finance',finCols.ledger,tx,(x,q) => {
      const day = finDay(x.created_at || x.occurred_at);
      return (!type.value || type.value === x.type) && (!from.value || day >= from.value) && (!until.value || (day && day <= until.value)) &&
        finMatch(q,x.gc_code,x.reference,x.note,x.type,finType(x.type),x.amount_usd);
    },x => [
      finDate(x.created_at || x.occurred_at),
      `<span class="pill ${x.type === 'expense' ? 'red' : ''}">${esc(finType(x.type))}</span>${finFixture(x) ? `<small>${ft('fixture')}</small>` : ''}`,
      finText(x.gc_code),finMoney(x.amount_usd),finText(x.reference),finText(x.note),
      finTypes.includes(x.type) && x.id != null ? `<button type="button" class="btn" data-fin-edit="${esc(x.id)}">${ft('edit')}</button>` : '—',
    ]);
    const syncFilter = () => {
      const invalid = !!(from.value && until.value && from.value > until.value);
      byId('finRangeError').hidden = !invalid;
      until.setAttribute('aria-invalid',String(invalid));
      byId('finCsv').disabled = invalid || !ledger.rows().length;
    };
    byId('financeCard').addEventListener('input',syncFilter);
    byId('financeCard').addEventListener('change',syncFilter);
    syncFilter();
    byId('finClear').onclick = () => {
      for (const el of [byId('financeSearch'),from,until,type]) el.value = '';
      ledger.run();
      syncFilter();
      byId('financeSearch').focus();
    };
    byId('finCsv').onclick = () => {
      if (!current() || !ledger.rows().length) return;
      financeCsv('ledger-'+finDay(new Date().toISOString()),[
        [ft('date'),ft('type'),'GC',ft('amount')+' (USD)',ft('reference'),ft('note'),ft('status')],
        ...ledger.rows().map(x => [finDate(x.created_at || x.occurred_at),finType(x.type),x.gc_code,Number(x.amount_usd),x.reference,x.note,ft(finFixture(x) ? 'fixture' : 'counted')])
      ]);
    };
    byId('financeRows').onclick = event => {
      const id = event.target.closest('[data-fin-edit]')?.dataset.finEdit;
      const row = tx.find(x => String(x.id) === id);
      if (row && current()) financeEntry(row);
    };
    byId('newFinance').onclick = () => financeEntry();
    view.querySelector('[data-fin-expense]').onclick = () => { if (current()) financeEntry(null,'expense'); };
    byId('monthlyReportBtn').onclick = renderMonthlyReport;
    if (byId('finBackupBtn')) byId('finBackupBtn').onclick = renderBackupStatus;
    window.gcBusiness?.mount(view,'finance');
    window.gcStaffBranchCashMount?.(data,previous?.cash);
    window.gcStaffInvoiceHistoryMount?.(previous?.history);
  }

  async function renderFinance() {
    const renderId = activeTabLoadId;
    const current = () => renderId === activeTabLoadId && state.tab === 'finance' && canViewFinance();
    if (!current()) return;
    const validate = data => {
      if (!Array.isArray(data?.transactions) || !data.summary || typeof data.summary !== 'object' || Array.isArray(data.summary)) {
        throw new Error(ft('loadError'));
      }
      return data;
    };
    let data, limited = false;
    try {
      data = validate(await financeControl());
    } catch {
      if (!current()) return;
      // The fallback hub only guarantees the ledger. Never substitute zeros for
      // the full report, costs, currency rates or customer balances.
      const fallback = await hub('finance');
      if (!Array.isArray(fallback?.transactions)) throw new Error(ft('loadError'));
      data = {transactions:fallback.transactions};
      limited = true;
    }
    if (!current()) return;
    state.data.finance = data;
    paintFinance(data,limited);
  }
  function financeEntry(row,initialType = 'income') {
    if (!canViewFinance() || state.tab !== 'finance') return;
    const editing = !!row;
    const formId = editing ? 'editFinance' : 'financeForm';
    const saveId = editing ? 'saveFinanceEdit' : 'saveFinance';
    const owner = window.gcStaffIdentity, generation = activeTabLoadId;
    const modal = finModal(ft(editing ? 'editEntry' : 'newEntry'),
      `<form id="${formId}" class="form-grid" novalidate>
        <div class="form-field"><label>${ft('type')}</label><select class="field" name="type">${finTypesHtml()}</select></div>
        <div class="form-field"><label>${ft('amount')} (USD)</label><input class="field" name="amount_usd" type="number" dir="ltr" inputmode="decimal" min="0.01" step="0.01" value="${esc(row?.amount_usd ?? '')}" required></div>
        <div class="form-field"><label>${ft('gcHelp')}</label><input class="field" name="gc_code" dir="ltr" maxlength="33" placeholder="GC-1005" value="${esc(row?.gc_code || '')}"></div>
        <div class="form-field"><label>${ft('reference')}</label><input class="field" dir="auto" name="reference" value="${esc(row?.reference || '')}"></div>
        <div class="form-field full"><label>${ft('note')}</label><textarea class="field" name="note" dir="auto">${esc(row?.note || '')}</textarea></div>
        <p class="form-field full muted" id="finEntryHint"></p>
        <p class="form-field full gc-fin-warn" hidden role="alert" id="finEntryMsg"></p>
      </form>`,
      `<button type="button" class="btn" data-close>${ft('cancel')}</button>
       <button type="submit" form="${formId}" class="btn primary" id="${saveId}">${ft('save')}</button>`);
    const form = modal.querySelector('form'), button = modal.querySelector('#'+saveId), error = modal.querySelector('#finEntryMsg');
    const {type,gc_code:gc,amount_usd:amount} = form.elements;
    const current = () => modal.isConnected && state.tab === 'finance' && generation === activeTabLoadId &&
      window.gcStaffIdentity === owner && canViewFinance();
    const show = (target,key) => {
      error.hidden = false;
      error.textContent = ft(key);
      if (target) { target.setAttribute('aria-invalid','true'); target.focus(); }
    };
    type.value = row?.type || initialType;
    type.onchange = () => {
      gc.required = ['customer_payment','customer_charge','refund','adjustment'].includes(type.value);
      const hint = modal.querySelector('#finEntryHint');
      hint.hidden = !gc.required;
      hint.textContent = gc.required ? ft(['customer_charge','adjustment'].includes(type.value) ? 'adjustmentHint' : 'paymentHint') : '';
    };
    type.onchange();
    form.oninput = e => { error.hidden = true; e.target.removeAttribute('aria-invalid'); };
    form.onsubmit = async event => {
      event.preventDefault();
      if (!current() || button.disabled) return;
      const values = Object.fromEntries(new FormData(form));
      const n = Number(values.amount_usd);
      if (!Number.isFinite(n) || n <= 0 || Math.round(n*100)/100 !== n || !Number.isSafeInteger(Math.round(n*100))) return show(amount,'invalidAmount');
      const code = String(values.gc_code || '').normalize('NFKC').toUpperCase().replace(/[–—−]/g,'-').replace(/\s+/g,'');
      if (!code && gc.required) return show(gc,'needGC');
      if (code && !/^GC-[A-Z0-9-]{2,30}$/.test(code)) return show(gc,'invalidGC');
      if (!finTypes.includes(type.value)) return;
      button.disabled = true;
      button.textContent = ft('saving');
      form.setAttribute('aria-busy','true');
      for (const field of form.elements) field.disabled = true;
      try {
        const payload = {...values, amount_usd:n, gc_code:code || null, ...(editing ? {id:row.id} : {})};
        const result = await hubPost(editing ? 'finance_update' : 'finance_create',payload);
        if (result?.transaction?.id == null || (editing && String(result.transaction.id) !== String(row.id))) throw new Error(ft('saveFailed'));
      } catch {
        if (current()) {
          button.textContent = ft('save');
          button.disabled = false;
          form.removeAttribute('aria-busy');
          for (const field of form.elements) field.disabled = false;
          show(null,'saveFailed');
        }
        return;
      }
      if (!current()) return;
      closeModal();
      toast(ft('saved'));
      await loadTab('finance',true);
    };
  }

  const canCheckBackup = () => state.staff?.role === 'super_admin' && state.staff?.is_active !== false;
  function renderBackupStatus() {
    if (!canCheckBackup() || !['finance','settings'].includes(state.tab)) return;
    const owner = window.gcStaffIdentity, generation = activeTabLoadId;
    const modal = finModal(ft('backupTitle'),
      `<div id="finBackupStatus" role="status" aria-live="polite" aria-atomic="true"></div>`,
      `<button type="button" class="btn" data-close>${ft('close')}</button>
      <button type="button" class="btn primary" id="finBackupRefresh">${ft('refresh')}</button>`);
    modal.classList.add('gc-fin-backup');
    modal.querySelector('.modal-head .eyebrow').textContent = 'Globall Cloud';
    const body = modal.querySelector('#finBackupStatus'), refresh = modal.querySelector('#finBackupRefresh');
    const current = () => modal.isConnected && owner === window.gcStaffIdentity &&
      generation === activeTabLoadId && canCheckBackup();
    const links = id => {
      const repo = 'https://github.com/AliBlbas/Globall-Cloud';
      const run = Number.isSafeInteger(id) && id > 0;
      return `<div class="gc-backup-links">
        <a href="${repo}/actions/${run ? 'runs/'+id : 'workflows/backup.yml'}" target="_blank" rel="noopener noreferrer">${ft(run ? 'backupView' : 'backupHistory')}</a>
        <a href="${repo}/blob/Product/docs/BACKUP-RUNBOOK.md" target="_blank" rel="noopener noreferrer">${ft('backupGuide')}</a>
      </div>`;
    };
    const labels = {verified:'backupVerified',stale:'backupStale',failed:'backupFailed',unverified:'backupPartial',never:'backupNever',running:'backupRunning'};
    const jobs = {success:'backupSuccess',failure:'backupFailure',skipped:'backupSkip',cancelled:'backupCancel'};
    const steps = {dump:'backupDump',encrypt:'backupEncrypt',copyFiles:'backupCopyFiles',verify:'backupVerify',
      prepare:'backupPrepare',decrypt:'backupDecrypt',restoreDb:'backupRestoreDb',compare:'backupCompare',
      restoreFiles:'backupRestoreFiles',history:'backupRecordHistory'};
    const job = (status,active) => ft(Object.hasOwn(jobs,status) ? jobs[status] :
      !active ? 'backupUnknown' : status === 'running' ? 'backupInProgress' : 'backupAwaiting');
    const item = (name,value) => `<div><dt>${ft(name)}</dt><dd>${value}</dd></div>`;
    async function check() {
      if (refresh.disabled || !current()) return;
      // Disabling a focused button otherwise sends keyboard focus outside
      // the dialog and prevents Escape from reaching it while the call runs.
      const close = modal.querySelector('.modal-foot [data-close]');
      const keyboard = document.activeElement === refresh;
      if (keyboard || !modal.contains(document.activeElement)) close.focus({preventScroll:true});
      refresh.disabled = true;
      body.setAttribute('aria-busy','true');
      body.textContent = ft('backupWait');
      try {
        const data = await request(FN.finance,'/?backup_status=1');
        if (!current()) return;
        if (data?.kind !== 'backup_status' || typeof data.enabled !== 'boolean' || !Object.hasOwn(labels,data.state) ||
            (data.state !== 'never' && (!Number.isSafeInteger(data.run_id) || data.run_id <= 0 ||
              !Number.isFinite(Date.parse(data.started_at)))) ||
            (['verified','stale'].includes(data.state) && (data.setup_failed ||
              ![data.backup,data.restore,data.report].every(value => value === 'success')))) throw new Error('status');
        const proof = data.restored_copy;
        const tested = proof && Number.isSafeInteger(proof.run_id) && proof.run_id > 0 &&
          Number.isFinite(Date.parse(proof.backed_up_at)) && Number.isSafeInteger(proof.age_seconds) && proof.age_seconds >= 0 &&
          Number.isSafeInteger(proof.restore_seconds) && proof.restore_seconds >= 0;
        const elapsed = (s,small) => small ? Math.floor(s/60)+' '+ft('backupMin')+' · '+s%60+' '+ft('backupSec') :
          Math.floor(s/3600)+' '+ft('backupHour')+' · '+Math.floor(s%3600/60)+' '+ft('backupMin');
        const active = data.state === 'running';
        const phase = (active || data.state === 'failed') && typeof data.stage === 'string' && Object.hasOwn(steps,data.stage)
          ? item(active ? 'backupCurrentStep' : 'backupFailedStep',ft(steps[data.stage])) : '';
        const tone = data.state === 'verified' && data.enabled ? 'good' : data.state === 'running' ? 'wait' : 'warn';
        const headline = data.state === 'failed' && data.backup === 'success' && !data.setup_failed
          ? data.restore === 'failure' ? 'backupRestoreFailed'
            : data.restore === 'success' && data.report === 'failure' ? 'backupReportFailed' : 'backupPartial'
          : labels[data.state];
        body.innerHTML = `<div class="gc-backup-result" data-tone="${tone}"><strong>${ft(headline)}</strong>
          ${data.setup_failed === true ? `<p>${ft('backupSetup')}</p>` : ''}</div>
          <dl>
            ${item('backupSchedule',data.enabled ? '<bdi dir="ltr">03:23</bdi>' : ft('backupOff'))}
            ${item('backupLatest',data.started_at ? `<bdi>${esc(finDate(data.started_at))}</bdi>` : '—')}
            ${item('backupCopy',job(data.backup,active))}
            ${item('backupRestore',job(data.restore,active))}
            ${item('backupReport',job(data.report,active))}
            ${tested ? item('backupTested','<bdi>'+esc(finDate(proof.backed_up_at))+'</bdi>') +
              item('backupAge',esc(elapsed(proof.age_seconds,false))) + item('backupDuration',esc(elapsed(proof.restore_seconds,true))) : ''}
            ${phase}
          </dl>
          ${links(data.run_id)}
          <small>${ft('backupCache')}</small>`;
      } catch {
        if (current()) body.innerHTML = `<div class="gc-backup-result" data-tone="warn">${ft('backupError')}</div>${links()}`;
      } finally {
        if (current()) {
          body.removeAttribute('aria-busy');
          refresh.disabled = false;
          if (keyboard && document.activeElement === close) refresh.focus({preventScroll:true});
        }
      }
    }
    refresh.onclick = check;
    void check();
  }

  function renderMonthlyReport() {
    if (!canViewFinance() || state.tab !== 'finance') return;
    const defaultMonth = finDay(new Date().toISOString()).slice(0,7);
    const modal = finModal(ft('report'),`<div class="gc-fin-report-controls">
      <label>${ft('month')}<input class="field" id="reportMonth" type="month" value="${defaultMonth}" min="1900-01" max="2199-12" required></label>
      <button class="btn primary" type="button" id="loadMonthlyReport">${ft('getReport')}</button>
      </div><div id="monthlyReportBody" role="region" aria-label="${ft('report')}" aria-live="polite"></div>`,
      `<button class="btn" type="button" data-close>${ft('close')}</button>
      <button class="btn" id="finReportCsv" type="button" disabled>${ft('export')}</button>
      <button class="btn primary" id="finReportPrint" type="button" disabled>${ft('print')}</button>`);
    modal.classList.add('gc-fin-report');
    const month = modal.querySelector('#reportMonth'), body = modal.querySelector('#monthlyReportBody');
    const csv = modal.querySelector('#finReportCsv'), print = modal.querySelector('#finReportPrint');
    const owner = window.gcStaffIdentity;
    let sequence = 0;
    const routeLabel = route => String(route || '').split(' → ').map(finPlace).join(finDir() === 'rtl' ? ' ← ' : ' → ');
    const reset = () => {
      ++sequence;
      csv.disabled = print.disabled = true;
      body.removeAttribute('aria-busy');
      body.innerHTML = '';
    };
    const load = async () => {
      reset();
      const value = month.value, id = sequence;
      if (!/^(?:19|20|21)\d{2}-(0[1-9]|1[0-2])$/.test(value)) { body.textContent = ft('invalidMonth'); return; }
      const current = () => modal.isConnected && id === sequence && value === month.value &&
        state.tab === 'finance' && canViewFinance() && owner === window.gcStaffIdentity;
      body.setAttribute('aria-busy','true');
      body.innerHTML = `<p role="status">${ft('reportWait')}</p>`;
      try {
        const report = await request(FN.finance,`/?month=${encodeURIComponent(value)}`);
        if (!current()) return;
        if (report?.kind !== 'monthly_report' || report.period?.month !== value || !report.summary ||
            !Array.isArray(report.routes) || !Array.isArray(report.modes)) throw new Error(ft('loadError'));
        const s = report.summary;
        const live = report.load_activity;
        if (!live || !Array.isArray(live.routes) || !Array.isArray(live.modes) ||
            [live.loads,live.receipts,live.billed_usd,live.paid_usd].some(n=>!Number.isFinite(n)||n<0)) throw new Error(ft('loadError'));
        const groupsOf = source => [
          ['routes','route',source.routes,r => routeLabel(r.route)],
          ['modes','mode',source.modes,r => ft(r.mode) || r.mode || '—'],
        ];
        const groups = groupsOf(report), operations = groupsOf(live);
        const tables = (groups,title)=>groups.map(([label,first,items,group]) =>
          `<section class="gc-fin-report-group"><h3>${ft(label)}</h3>
            ${finTable(label,[first,'shipments','weight','volume','cartons',title],items.map(r => [finText(group(r)),finCount(r.shipments),
              finCount(r.weight_kg)+' kg',finCount(r.volume_cbm)+' CBM',finCount(r.cartons),finMoney(r.revenue_usd)]))}
          </section>`).join('');
        body.innerHTML = `<h3>Globall Cloud · ${ft('report')} · <bdi dir="ltr">${esc(value)}</bdi></h3>
          <section data-month-loads>
            <h3>${ft('loadActivity')}</h3><p class="muted">${ft('loadPeriod')}</p>
            <div class="grid-kpi gc-fin-summary">
              ${finKpi('shipments',finCount(live.loads))}
              ${finKpi('billedCargo',finMoney(live.billed_usd))}
              ${finKpi('receivedInMonth',finMoney(live.paid_usd),ft('payments')+' · '+finCount(live.receipts))}
            </div>
            ${tables(operations,'billedCargo')}
          </section>
          <h3>${ft('oldBook')}</h3><p class="muted">${ft('oldHint')}</p>
          <p class="muted">${ft('reportTime')}</p>
          ${finSummary(report)}
          <div class="grid-kpi gc-fin-summary">
            ${finKpi('customer_charge',finMoney(s.customer_charges_usd))}
            ${finKpi('customer_payment',finMoney(s.customer_payments_usd))}
            ${finKpi('refund',finMoney(s.refunds_usd))}
            ${finKpi('weight',finCount(s.weight_kg)+' kg')}
            ${finKpi('volume',finCount(s.volume_cbm)+' CBM')}
            ${finKpi('cartons',finCount(s.cartons))}
          </div>
          ${tables(groups,'revenue')}`;
        csv.disabled = print.disabled = false;
        print.onclick = () => { if (current()) window.print(); };
        csv.onclick = () => {
          if (!current()) return;
          const rows = [[ft('report'),value],[ft('loadActivity')],[ft('loadPeriod')],
            [ft('shipments'),live.loads],[ft('billedCargo'),live.billed_usd,'USD'],
            [ft('receivedInMonth'),live.paid_usd,'USD'],[ft('payments'),live.receipts]];
          const appendGroups=(groups,title)=>{
            for (const [label,first,items,group] of groups) {
              rows.push([], [ft(label)], [ft(first),ft('shipments'),ft('weight')+' (kg)',ft('volume')+' (CBM)',ft('cartons'),ft(title)+' (USD)']);
              for (const r of items) rows.push([group(r),r.shipments,r.weight_kg,r.volume_cbm,r.cartons,r.revenue_usd ?? '—']);
            }
          };
          appendGroups(operations,'billedCargo');
          rows.push([],[ft('oldBook')],[ft('oldHint')],[ft('reportTime')],[ft('fxCaption'),report.exchange_rate_usd_iqd || '—','IQD / USD']);
          if (report.costs_available === false) rows.push([ft('costGap')]);
          if (report.missing_rates?.length) rows.push([ft('fxGap'),...report.missing_rates]);
          for (const [key,moneyKey] of [['revenue','revenue'],['collected','collected'],['outstanding','outstanding'],['extraIncome','other_income'],
            ['operating','operating_cost'],['manualCosts','manual_expense'],['costs','expense'],['profit','profit'],
            ['customer_charge','customer_charges'],['customer_payment','customer_payments'],['refund','refunds']]) {
            rows.push([ft(key),s[moneyKey+'_usd'] ?? '—','USD']);
          }
          appendGroups(groups,'revenue');
          financeCsv('report-'+value,rows);
        };
      } catch {
        if (current()) body.innerHTML = `<p class="gc-fin-warn" role="alert">${ft('loadError')}</p>`;
      } finally {
        if (current()) body.removeAttribute('aria-busy');
      }
    };
    month.oninput = reset;
    modal.querySelector('#loadMonthlyReport').onclick = load;
    void load();
  }

  async function renderStaffChat() {
    const renderId = activeTabLoadId;
    const r = await account('chat');
    if (renderId !== activeTabLoadId || state.tab !== 'staff-chat') return;
    state.data.staffChat=r;state.data.chatRooms=r.rooms||[];if(!state.activeStaffRoom)state.activeStaffRoom=state.data.chatRooms[0]?.id;document.getElementById('view').innerHTML=`<div class="section-head"><div><div class="eyebrow">نامەی ناوخۆی تیم</div><h1>چاتی ستاف</h1><p>گفتوگۆی ناوخۆیی لە نێوان کارمەندان.</p></div></div><div class="chat-layout"><div class="room-list" id="staffRooms"></div><section class="chat-box"><div class="chat-head"><b id="staffChatTitle"></b><span id="staffChatDesc"></span></div><div class="messages" id="staffMessages"></div><form id="staffChatForm" class="composer"><input class="field" id="staffMessage" maxlength="4000" placeholder="پەیام بنووسە…"><button class="btn primary" type="submit">ناردن</button></form></section></div>`;drawStaffChat();document.getElementById('staffChatForm').onsubmit=async e=>{e.preventDefault();const body=text(document.getElementById('staffMessage').value);if(!body||!state.activeStaffRoom)return;try{await account('chat','send',{room_id:state.activeStaffRoom,body,client_message_id:crypto.randomUUID()});document.getElementById('staffMessage').value='';await renderStaffChat()}catch(err){toast(err.message,'bad')}};}
  function drawStaffChat(){const rooms=state.data.chatRooms||[];document.getElementById('staffRooms').innerHTML=rooms.map(r=>`<button class="room ${String(r.id)===String(state.activeStaffRoom)?'active':''}" data-staff-room="${esc(r.id)}"><b translate="no" dir="auto">${esc(r.name)}</b><span translate="no" dir="auto">${esc(r.description||'')}</span><em>${r.unread_count||0}</em></button>`).join('')||'<div class="empty">هێشتا room ـێک نییە.</div>';document.querySelectorAll('[data-staff-room]').forEach(b=>b.onclick=()=>{state.activeStaffRoom=b.dataset.staffRoom;drawStaffChat()});const room=rooms.find(r=>String(r.id)===String(state.activeStaffRoom));document.getElementById('staffChatTitle').translate=!room?.name;document.getElementById('staffChatDesc').translate=false;document.getElementById('staffChatTitle').textContent=room?.name||'Staff Room';document.getElementById('staffChatDesc').textContent=room?.description||'';document.getElementById('staffMessages').innerHTML=(room?.messages||[]).map(m=>`<article class="bubble ${String(m.sender_id)===String(state.staff.id)?'own':''}"><strong${String(m.sender_id)!==String(state.staff.id)&&m.sender?.full_name?' translate="no" dir="auto"':''}>${esc(String(m.sender_id)===String(state.staff.id)?'تۆ':m.sender?.full_name||'Staff')}</strong><p translate="no" dir="auto">${esc(m.body)}</p><time>${esc(date(m.created_at))}</time></article>`).join('')||'<div class="empty">یەکەم پەیامت بنێرە.</div>';const sc=document.getElementById('staffMessages');sc.scrollTop=sc.scrollHeight;}

  let redrawSupport=null, linkedSupport=null, focusQuoteId='';
  async function renderCustomerChat() {
    const renderId = activeTabLoadId, owner=window.gcStaffIdentity;
    const active=()=>renderId===activeTabLoadId && owner===window.gcStaffIdentity && state.tab==='customer-chat';
    const linkedUser=linkedSupport?.owner===owner ? linkedSupport.user : '';
    const [data,{mount}]=await Promise.all([ops('chat'),import('/app/staff-customer-support.js?v=20261228-1')]);
    if(!active())return;
    state.data.customerChat=data;
    redrawSupport=mount({
      host:document.getElementById('view'),owner,staff:state.staff,data,linkedUser,active,esc,date:v=>window.GCLocale?.text(date(v)) ?? date(v),
      initial:state.activeCustomerThread,choose:id=>{state.activeCustomerThread=id;},
      send:d=>request(FN.operations,'/',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action:'chat_send',data:d})},owner),
      reload:()=>loadTab('customer-chat',true),
      showAll:()=>{linkedSupport=null;return loadTab('customer-chat',true);},
      back:()=>{focusQuoteId=linkedSupport?.request || '';return loadTab('requests',true);},
    });
  }


  // Customer requests: who sent it (existing GC customer or a new person), and
  // the staff decision. customer-requests matches each request to the customer
  // directory and records accept / reject / price / reopen with an audit row.
  const REQUEST_STATUS = {pending:['چاوەڕوان','warn'],reviewing:['لە پشکنیندا','warn'],quoted:['نرخ نێردرا',''],accepted:['قبوڵکرا','mint'],rejected:['ڕەتکرایەوە','red'],expired:['بەسەرچوو','red']};
  const OPEN_REQUESTS = new Set(['pending','reviewing','quoted']);
  const REQUEST_DECIDERS = new Set(['admin','super_admin','accountant','finance','operations']);
  const REQUEST_FILTERS = [['open','کراوە',(q)=>OPEN_REQUESTS.has(String(q.status||'pending'))],['accepted','قبوڵکراو',(q)=>q.status==='accepted'],['rejected','ڕەتکراوە',(q)=>q.status==='rejected'||q.status==='expired'],['all','هەموو',()=>true]];
  const REQUEST_ERRORS = [
    [/rejection reason is required/i,'هۆکاری ڕەتکردنەوە بنووسە.'],
    [/not open for decision/i,'پێشتر بڕیار لەسەر ئەم داواکارییە دراوە؛ لیستەکە نوێ کرایەوە.'],
    [/decision permission required/i,'ڕۆڵەکەت ڕێگەی بڕیاردان لەسەر داواکاری نییە.'],
    [/Only an admin can reopen/i,'تەنها Admin یان Super Admin دەتوانێت بڕیار بگەڕێنێتەوە.'],
    [/already open/i,'ئەم داواکارییە هێشتا کراوەیە.'],
    [/Quote request not found/i,'داواکارییەکە نەدۆزرایەوە؛ لیستەکە نوێ کرایەوە.'],
    [/positive quoted amount/i,'نرخێکی دروست بنووسە.'],
    [/Unsupported quote currency/i,'جۆری دراو پشتگیری ناکرێت.'],
    [/valid for 1 to 90 days/i,'ماوەی نرخ دەبێت لە 1 تا 90 ڕۆژ بێت.'],
    [/at most 500 characters/i,'تێبینی دەبێت لە 500 پیت کەمتر بێت.'],
  ];
  const requestError = (e) => { const m = String(e?.message || e || ''); const hit = REQUEST_ERRORS.find(([re]) => re.test(m)); return hit ? hit[1] : (m || 'هەڵەیەک ڕوویدا.'); };
  const canDecideRequests = () => REQUEST_DECIDERS.has(String(state.staff?.role || ''));
  const canReopenRequests = () => ['admin','super_admin'].includes(String(state.staff?.role || ''));
  function requestCustomerChip(q){
    const c = q.customer;
    if (!c) return '<span class="pill warn">کڕیاری نوێ · هێشتا GC ـی نییە</span>';
    const code = String(c.code || '').toUpperCase();
    const how = c.match === 'phone' ? ' · بە ژمارەی مۆبایل' : c.match === 'email' ? ' · بە ئیمەیڵ' : '';
    return `<span class="pill ${c.has_login ? 'mint' : ''}">${esc(code || 'GC')} · ${c.has_login ? 'هەژماری هەیە' : 'بێ چوونەژوورەوە'}${esc(how)}</span>${c.is_active ? '' : ' <span class="pill red">ناچالاک</span>'}`;
  }
  function requestDecisionLine(q){
    const status = String(q.status || 'pending');
    const by = q.decided_by_name ? ` لەلایەن ${esc(q.decided_by_name)}` : '';
    if (status === 'quoted') return `<p>نرخ: <b class="mono">${esc(money(q.quoted_amount, q.currency || 'USD'))}</b>${q.valid_until ? ` · کاریگەرە تا ${esc(date(q.valid_until))}` : ''}${by}</p>${q.decision_note ? `<p>تێبینی: ${esc(q.decision_note)}</p>` : ''}`;
    if (status === 'accepted' || status === 'rejected') return `<p><small>${esc(REQUEST_STATUS[status][0])}${by}${q.quoted_at ? ` · ${esc(date(q.quoted_at))}` : ''}</small></p>${q.decision_note ? `<p>${status === 'rejected' ? 'هۆکار' : 'تێبینی'}: ${esc(q.decision_note)}</p>` : ''}`;
    return '';
  }
  function requestCard(q){
    const mode = String(q.transport_mode || '—').toLowerCase();
    const measurement = mode === 'sea'
      ? `${esc(q.volume_cbm ?? '—')} CBM${q.weight_kg != null ? ` · ${esc(q.weight_kg)} kg` : ''}`
      : `${esc(q.weight_kg ?? '—')} kg`;
    const requestKind = q.request_type === 'shipment' ? 'داواکاری ناردنی بار' : q.request_type === 'quote' ? 'پرسیاری نرخ' : kindLabel(q.kind || q.type || q.request_type);
    const cargoDescription = q.cargo_description ? `<p>وەسف: ${esc(q.cargo_description)}</p>` : '';
    const country = q.cargo_country ? `<small>وڵاتی سەرچاوە: ${esc(q.cargo_country)}</small>` : '';
    const quantity = q.items_count != null ? ` · ${esc(q.items_count)} کاڵا` : '';
    const status = String(q.status || 'pending');
    const [statusText, statusClass] = REQUEST_STATUS[status] || [status, ''];
    const open = OPEN_REQUESTS.has(status);
    const id = esc(q.id);
    const buttons = [];
    if (q.cargo_image_path) buttons.push(`<button class="btn" type="button" data-request-photo="${id}">بینینی وێنە</button>`);
    if (q.customer_user_id) buttons.push(`<button class="btn" type="button" data-request-chat="${id}">چاتی کڕیار</button>`);
    if (q.customer) buttons.push(`<button class="btn" type="button" data-request-customer="${esc(q.customer.id)}">کڕیار ${esc(String(q.customer.code || '').toUpperCase())}</button>`);
    else buttons.push(`<button class="btn" type="button" data-request-account="${id}">دروستکردنی account</button>`);
    if (open && canDecideRequests()) {
      buttons.push(`<button class="btn primary" type="button" data-request-accept="${id}">قبوڵکردن</button>`);
      if (q.request_type === 'quote') buttons.push(`<button class="btn" type="button" data-request-price="${id}">ناردنی نرخ</button>`);
      buttons.push(`<button class="btn danger" type="button" data-request-reject="${id}">ڕەتکردنەوە</button>`);
    }
    if (!open && canReopenRequests()) buttons.push(`<button class="btn" type="button" data-request-reopen="${id}">گەڕاندنەوە بۆ چاوەڕوان</button>`);
    return `<article class="notice" data-request-status="${esc(status)}" data-request-id="${id}" tabindex="-1"><div><b${q.customer_name ? ' translate="no" dir="auto"' : ''}>${esc(q.customer_name || 'کڕیاری بێناو')}</b> ${requestCustomerChip(q)}<p>${esc(requestKind)} · ${esc(q.customer_phone || q.customer_email || '')}</p><p>${esc(q.origin_key || '—')} → ${esc(q.dest_key || '—')} · ${esc(mode)} · ${measurement}${quantity}</p>${cargoDescription}${country}${q.notes ? `<p>تێبینی کڕیار: <bdi translate="no">${esc(q.notes)}</bdi></p>` : ''}<p><span class="pill ${statusClass}">${esc(statusText)}</span> · <small>${esc(date(q.created_at))}</small></p>${requestDecisionLine(q)}</div><div class="actions">${buttons.join('')}</div></article>`;
  }
  async function openRequestCustomer(id){
    try {
      if (!(state.data.customers || []).some((c) => String(c.id) === String(id))) {
        const r = await ops('customers');
        state.data.customers = r.items || [];
      }
      if (!(state.data.customers || []).some((c) => String(c.id) === String(id))) return toast('کڕیارەکە لە لیستی کڕیاران نەدۆزرایەوە.', 'bad');
      customerDetail(id);
    } catch (e) {
      toast(e.message || 'نەتوانرا زانیاری کڕیار باربکرێت.', 'bad');
    }
  }
  function requestDecisionModal(q, decision){
    const name = q.customer_name || 'کڕیار';
    const code = q.customer?.code ? ` · ${String(q.customer.code).toUpperCase()}` : '';
    const summary = `<p class="muted" style="margin:0 0 10px">${esc(name)}${esc(code)} · ${esc(q.origin_key || '—')} → ${esc(q.dest_key || '—')} · ${esc(q.transport_mode || '')}</p>`;
    const notify = q.customer_user_id ? '<small>کڕیار لە پۆرتاڵەکەی ئاگادار دەکرێتەوە.</small>' : '<small>ئەم داواکارییە بێ چوونەژوورەوە نێردراوە؛ وەڵامەکە لە واتسئەپەوە بنێرە.</small>';
    const views = {
      accept: ['قبوڵکردنی داواکاری', `<div class="form-field full"><label>تێبینی بۆ کڕیار (ئارەزوومەندانە)</label><textarea class="field" id="reqNote" maxlength="500" placeholder="بۆ نموونە: کاڵاکەت وەردەگرین؛ کۆدی GC لەسەر کارتۆنەکە بنووسە."></textarea></div>`, 'btn primary', 'قبوڵکردن'],
      reject: ['ڕەتکردنەوەی داواکاری', `<div class="form-field full"><label>هۆکاری ڕەتکردنەوە (پێویستە)</label><textarea class="field" id="reqNote" maxlength="500" required placeholder="بۆ نموونە: ئەم جۆرە کاڵایە بە ئاسمانی نانێردرێت."></textarea></div>`, 'btn danger', 'ڕەتکردنەوە'],
      approve: ['ناردنی نرخ بۆ کڕیار', `<div class="form-grid"><div class="form-field"><label>نرخ</label><input class="field" id="reqAmount" type="number" step="0.01" min="0.01" required></div><div class="form-field"><label>دراو</label><select class="field" id="reqCurrency"><option>USD</option><option>IQD</option><option>AED</option><option>CNY</option></select></div><div class="form-field"><label>کاریگەرە بۆ (ڕۆژ)</label><input class="field" id="reqDays" type="number" min="1" max="60" value="7"></div><div class="form-field full"><label>تێبینی (ئارەزوومەندانە)</label><textarea class="field" id="reqNote" maxlength="500"></textarea></div></div>`, 'btn primary', 'ناردنی نرخ'],
      reopen: ['گەڕاندنەوەی داواکاری بۆ چاوەڕوان', `<p>بڕیاری پێشوو (${esc((REQUEST_STATUS[q.status] || [q.status])[0])}) لادەبرێت و لە Audit Log دەمێنێتەوە.</p><div class="form-field full"><label>هۆکار (ئارەزوومەندانە)</label><textarea class="field" id="reqNote" maxlength="500"></textarea></div>`, 'btn', 'گەڕاندنەوە'],
    };
    const [title, body, buttonClass, buttonText] = views[decision];
    openModal(title, `${summary}${body}${decision === 'reopen' ? '' : notify}`, `<button class="btn" data-close>هەڵوەشاندنەوە</button><button class="${buttonClass}" id="reqDecide">${buttonText}</button>`);
    const button = document.getElementById('reqDecide');
    button.onclick = async () => {
      const note = text(document.getElementById('reqNote')?.value || '');
      const data = { id: q.id, decision_note: note };
      if (decision === 'reject' && note.length < 3) return toast('هۆکاری ڕەتکردنەوە بنووسە (لانیکەم 3 پیت).', 'bad');
      if (decision === 'approve') {
        const amount = Number(document.getElementById('reqAmount').value);
        if (!Number.isFinite(amount) || amount <= 0) return toast('نرخێکی دروست بنووسە.', 'bad');
        const days = Math.min(60, Math.max(1, Number(document.getElementById('reqDays').value) || 7));
        Object.assign(data, { quoted_amount: amount, currency: document.getElementById('reqCurrency').value, valid_until: new Date(Date.now() + days * 86400000).toISOString() });
      }
      button.disabled = true;
      button.textContent = 'تۆمار دەکرێت…';
      try {
        await requestsPost(decision, data);
        closeModal();
        toast({accept:'داواکارییەکە قبوڵکرا.',reject:'داواکارییەکە ڕەتکرایەوە.',approve:'نرخەکە بۆ کڕیار نێردرا.',reopen:'داواکارییەکە گەڕایەوە بۆ چاوەڕوان.'}[decision]);
        await renderRequests();
      } catch (e) {
        const message = requestError(e);
        toast(message, 'bad');
        if (/نوێ کرایەوە/.test(message)) { closeModal(); await renderRequests(); return; }
        button.disabled = false;
        button.textContent = buttonText;
      }
    };
  }
  async function renderRequests(){
    const renderId = activeTabLoadId;
    const r = await requestsApi();
    if (renderId !== activeTabLoadId || state.tab !== 'requests') return;
    state.data.quoteRequests = r.items || [];
    if (!REQUEST_FILTERS.some(([key]) => key === state.requestFilter)) state.requestFilter = 'open';
    const all = state.data.quoteRequests;
    const target = focusQuoteId;
    focusQuoteId = '';
    if (target) state.requestFilter = 'all';
    const [, , matches] = REQUEST_FILTERS.find(([key]) => key === state.requestFilter);
    const shown = all.filter(matches);
    const filters = REQUEST_FILTERS.map(([key, label, test]) => `<button class="btn ${key === state.requestFilter ? 'primary' : ''}" type="button" data-request-filter="${key}">${label} (${all.filter(test).length})</button>`).join('');
    const emptyText = state.requestFilter === 'open' ? 'هیچ داواکارییەکی کراوە نییە.' : 'لەم بەشەدا هیچ داواکارییەک نییە.';
    document.getElementById('view').innerHTML = `<div class="section-head"><div><div class="eyebrow">داواکارییەکان</div><h1>ئاگاداری / داواکاری</h1><p>پرسیاری نرخ و داواکاری ناردنی بار؛ قبوڵی بکە، ڕەتی بکەرەوە یان نرخ بنێرە.</p></div></div><div class="actions" style="margin-bottom:12px;flex-wrap:wrap">${filters}</div><div class="list">${shown.map(requestCard).join('') || `<div class="empty">${emptyText}</div>`}</div>`;
    updateBadges();
    mountRequestSwitch(document.getElementById('view'), 'requests');
    const find = (id) => state.data.quoteRequests.find((item) => String(item.id) === String(id));
    document.querySelectorAll('[data-request-filter]').forEach((b) => b.onclick = () => { state.requestFilter = b.dataset.requestFilter; void renderRequests(); });
    document.querySelectorAll('[data-request-photo]').forEach((button) => {
      button.onclick = async () => {
        const q = find(button.dataset.requestPhoto);
        if (!q?.cargo_image_path) return;
        button.disabled = true;
        try {
          if (!state.client?.storage) throw new Error('خزمەتی وێنە بەردەست نییە.');
          const { data, error } = await state.client.storage.from('customer-request-photos').createSignedUrl(q.cargo_image_path, 300);
          if (error || !data?.signedUrl) throw error || new Error('وێنەکە نەدۆزرایەوە.');
          openModal('وێنەی کاڵا', `<div style="display:grid;gap:12px"><img src="${esc(data.signedUrl)}" alt="وێنەی بار" style="display:block;width:100%;max-height:70dvh;object-fit:contain;border-radius:14px;background:#f5f7fa"><p>${esc(q.cargo_description || '')}</p><small>ئەم لینکی تایبەتە تەنها بۆ 5 خولەک کار دەکات.</small></div>`, '<button class="btn" data-close>داخستن</button>');
        } catch (error) {
          toast(error.message || 'نەتوانرا وێنەکە پیشان بدرێت.', 'bad');
        } finally {
          button.disabled = false;
        }
      };
    });
    document.querySelectorAll('[data-request-account]').forEach((b) => b.onclick = () => {
      const q = find(b.dataset.requestAccount);
      newCustomerModal();
      if (q) setTimeout(() => {
        const f = document.getElementById('customerForm');
        if (f) {
          for (const key of ['name','phone','email']) {
            const field=f.elements.namedItem(key);
            if(field && !field.value)field.value=q['customer_'+key] || '';
            if(field?.value)field.closest('details')?.setAttribute('open','');
          }
        }
      }, 30);
    });
    document.querySelectorAll('[data-request-customer]').forEach((b) => b.onclick = () => openRequestCustomer(b.dataset.requestCustomer));
    for (const decision of ['accept','reject','price','reopen']) {
      document.querySelectorAll(`[data-request-${decision}]`).forEach((b) => b.onclick = () => {
        const q = find(b.dataset[`request${decision[0].toUpperCase()}${decision.slice(1)}`]);
        if (q) requestDecisionModal(q, decision === 'price' ? 'approve' : decision);
      });
    }
    document.querySelectorAll('[data-request-chat]').forEach((b) => b.onclick = () => {
      const q = find(b.dataset.requestChat);
      if (!q?.customer_user_id) return;
      linkedSupport = {user:String(q.customer_user_id),request:String(q.id),owner:window.gcStaffIdentity};
      void loadTab('customer-chat',true);
    });
    if (target) {
      const card = Array.from(document.querySelectorAll('#view [data-request-id]')).find(x=>x.dataset.requestId===target);
      if (card) {
        card.classList.add('gc-target-request');
        card.focus({preventScroll:true});
        card.scrollIntoView({block:'center'});
      } else {
        const missing=document.createElement('div');
        missing.className='empty';missing.setAttribute('role','status');
        missing.textContent=uiText('داواکارییەکە لە لیستی بەردەستدا نییە.');
        document.getElementById('view').prepend(missing);
      }
    }
  }

  async function renderActivity() {
    const renderId = activeTabLoadId;
    const result = await account('log');
    if (renderId !== activeTabLoadId || state.tab !== 'activity') return;
    const logs = result.items || [];
    state.data.logs = logs;
    const columns = ['Time','Actor','Action','Target','Details'];
    const hint = 'گەڕان بە actor / action / target';
    const view = document.getElementById('view');
    view.innerHTML = `
      <div class="section-head"><div><div class="eyebrow">مێژووی گۆڕانکارییەکان</div>
        <h1>تۆماری کردارەکان</h1><p>کێ چی کرد و لە کام entity ـەدا.</p>
      </div></div>
      <div class="toolbar"><input type="search" class="field" id="auditSearch" aria-label="${hint}" placeholder="${hint}"></div>
      <div class="table-wrap ws-history" tabindex="0" role="region" aria-label="مێژووی چالاکی">
        <table class="table" role="table">
          <thead role="rowgroup"><tr role="row">${columns.map(key=>`<th role="columnheader" scope="col">${key}</th>`).join('')}</tr></thead>
          <tbody role="rowgroup" id="auditRows"></tbody>
        </table>
      </div>`;
    const search = view.querySelector('#auditSearch');
    const body = view.querySelector('#auditRows');
    const table = view.querySelector('.ws-history');
    // Keep the same column labels on compact cards. Names, identifiers and
    // recorded values must never be rewritten by the language switcher.
    const cell = (index, value) => {
      const attributes = index === 2 ? ' class="pill"' : index === 0 ? '' : ' translate="no"';
      return `<td role="cell"><span class="ws-history-key" aria-hidden="true">${columns[index]}</span>` +
        `<bdi${attributes}>${esc(value)}</bdi></td>`;
    };
    const draw = () => {
      const query = text(search.value).toLowerCase();
      const rows = logs.filter(row => !query || JSON.stringify(row).toLowerCase().includes(query)
        || uiText(row.action || '').toLowerCase().includes(query)
        || uiText(date(row.created_at)).toLowerCase().includes(query));
      table.toggleAttribute('data-empty', !rows.length);
      const empty = query ? 'هیچ تۆمارێک بەم گەڕانە نەدۆزرایەوە.' : 'هیچ audit record ـێک نییە.';
      body.innerHTML = rows.map(row => {
        const detail = typeof row.details === 'string' ? row.details : JSON.stringify(row.details ?? null);
        const show = query && detail.toLowerCase().includes(query);
        const details = detail.length > 96 || ['{','['].includes(detail.trimStart()[0])
          ? `<td role="cell"><details${show ? ' open' : ''}><summary>Details</summary><bdi translate="no">${esc(detail)}</bdi></details></td>`
          : cell(4, row.details == null || detail === '' ? '—' : detail);
        return `<tr role="row">${cell(0,date(row.created_at))}${cell(1,row.staff_name || '—')}${cell(2,row.action || '—')}${cell(3,row.target_id || '—')}${details}</tr>`;
      }).join('') || `<tr role="row"><td role="cell" colspan="5"><div class="empty" role="status">${empty}</div></td></tr>`;
    };
    search.oninput = draw;
    draw();
  }

  function bindAccountSecurity(security, tab) {
    const owner = state.staff?.id;
    const current = () => security.isConnected && state.staff?.id === owner &&
      window.gcStaffIdentity?.id === owner && state.tab === tab;
    security.onclick = async () => {
      if (security.disabled || !owner || !current()) return;
      security.disabled = true;
      try {
        const {staffSecurity} = await import('/gc-staff-mfa.js?v=20261219-mfa-2');
        if (current()) staffSecurity({anchor:security,owner,auth:state.client.auth,current,
          onVerified:()=>{
            const offer = document.getElementById('staffSecurityOffer');
            if (!offer || !current()) return;
            offer.setAttribute('data-enrolled','');
            offer.hidden = true;
          },
          refresh:async()=>{
            const {data} = await getSessionSafely();
            if (current() && data.session?.user.id === owner) await useStaffSession(data.session);
          },
        });
      } catch { if (current()) toast(uiText('پشتڕاستکردنەوەی 2FA سەرکەوتوو نەبوو.'),'bad'); }
      finally { security.disabled = false; }
    };
  }

  async function renderSettings() {
    const renderId = activeTabLoadId;
    const r = await request(FN.hub,'/?kind=profile');
    if (renderId !== activeTabLoadId || state.tab !== 'settings') return;
    const p=r.profile||{};
    if (financeLangs.includes(p.settings?.locale)) readFinanceLanguage(p.settings.locale);
    document.getElementById('view').innerHTML=`<div class="section-head"><div><div class="eyebrow">پرۆفایل و ئاسایش</div><h1>ڕێکخستنەکان</h1><p>زمان، ناو، پەیوەندی و وشەی نهێنی.</p></div></div><div class="two-col"><section class="card"><div class="card-head"><h3>Profile</h3><span class="pill">${esc(roleLabel(state.staff.role))}</span></div><form id="profileForm" class="form-grid"><div class="form-field"><label>ناوی تەواو</label><input class="field" name="full_name" value="${esc(state.staff.full_name||'')}"></div><div class="form-field"><label>ژمارەی مۆبایل</label><input class="field" name="phone" value="${esc(p.settings?.phone||'')}"></div><div class="form-field"><label>ناونیشانی کار</label><input class="field" name="job_title" value="${esc(p.settings?.job_title||'')}"></div><div class="form-field"><label>زمان</label><select class="field" name="locale"><option value="ckb">کوردی</option><option value="ar">العربية</option><option value="en">English</option></select></div><div class="form-field full"><label>ناوچەی کاتی</label><input class="field" name="timezone" value="${esc(p.settings?.timezone||'Asia/Baghdad')}"></div></form><button class="btn primary" id="saveProfile" style="margin-top:9px">پاشەکەوت</button></section><section class="card"><div class="card-head"><h3>گۆڕینی وشەی نهێنی</h3><span class="pill warn">Self-service</span></div><form id="passwordForm" class="form-grid"><div class="form-field"><label>وشەی نوێ</label><input class="field" name="password" type="password" autocomplete="new-password" minlength="12" required></div><div class="form-field"><label>دووبارەکردنەوەی وشەی نهێنی</label><input class="field" name="confirm" type="password" autocomplete="new-password" minlength="12" required></div></form><button class="btn primary" id="savePassword" style="margin-top:9px">گۆڕین</button><div class="actions" style="margin-top:12px"><button class="btn" type="button" id="manageMfa">پشتڕاستکردنەوەی 2FA</button></div></section></div><section id="gcStaffControls" translate="no" hidden></section>`;associateFieldLabels(document.getElementById('view'));
    document.querySelector('#profileForm [name="locale"]').value = window.GCLocale?.lang || p.settings?.locale || 'ckb';
    if (canCheckBackup()) {
      const box = document.createElement('section');
      box.className = 'card gc-backup-card';
      finLocale(box);
      box.innerHTML = `<div><h2>${ft('backupTitle')}</h2><p>${ft('backupInfo')}</p></div>
        <button id="gcBackupStatusBtn" type="button" class="btn">${ft('backupCheck')}</button>`;
      box.querySelector('button').onclick = renderBackupStatus;
      document.getElementById('view').append(box);
    }
    const mfaEntry = document.getElementById('manageMfa');
    bindAccountSecurity(mfaEntry,'settings');
    // The settings panel is mounted after sign-in. A shared help link can
    // focus the control, but only an explicit tap can begin enrollment.
    if (location.hash === '#manageMfa') {
      const showEntry = () => {
        if (!mfaEntry.isConnected || location.hash !== '#manageMfa' || document.querySelector('dialog[open]')) return;
        if (document.activeElement !== document.body && document.activeElement !== mfaEntry) return;
        mfaEntry.focus({preventScroll:true});
        mfaEntry.scrollIntoView({block:'center'});
      };
      // Initial mobile layout hides #view until its header and styles settle.
      // A hidden button ignores focus even after the first animation frame.
      if (document.body.classList.contains('gc-settling')) {
        const ready = new MutationObserver(() => {
          if (document.body.classList.contains('gc-settling')) return;
          ready.disconnect();
          requestAnimationFrame(showEntry);
        });
        ready.observe(document.body,{attributes:true,attributeFilter:['class']});
      } else requestAnimationFrame(showEntry);
    }
    void window.gcStaffAvatarMount?.();
    document.getElementById('saveProfile').onclick=async()=>{const d=Object.fromEntries(new FormData(document.getElementById('profileForm')).entries());try{await hubPost('profile_update',d);state.staff.full_name=d.full_name;toast('Profile نوێکرایەوە')}catch(e){toast(e.message,'bad')}};document.getElementById('savePassword').onclick=async function(){
      const form = document.getElementById('passwordForm');
      if (this.disabled || !form.reportValidity()) return;
      const d = Object.fromEntries(new FormData(form));if(d.password!==d.confirm)return toast('دوو وشەی نهێنی یەکسان نیین','bad');this.disabled = true;
      try {
        const r = await state.client.auth.updateUser({password:d.password});
        if (r.error) throw r.error;
        form.reset();
        toast('وشەی نهێنی گۆڕدرا');
      } catch(error) { toast(error.message,'bad'); }
      finally { this.disabled = false; }
    };
    const managerRole = state.staff?.role
    if (managerRole==='admin' || managerRole==='super_admin') {
      const anchor = document.getElementById('gcStaffControls')
      const staffId = state.staff.id
      const current = () => renderId===activeTabLoadId && state.tab==='settings' &&
        staffId===state.staff?.id && managerRole===state.staff?.role && anchor.isConnected
      const mount = async () => {
        try {
          const {mountStaffAccess} = await import('/gc-staff-access.js?v=20261221-delivery-1')
          if (current()) mountStaffAccess({anchor,client:state.client,staffId,managerRole,account,current})
        } catch {
          if (!current()) return
          const button = document.createElement('button')
          button.className = 'btn'
          button.type = 'button'
          button.textContent = finPick('دووبارە کردنەوەی بەشی ستاف','إعادة فتح إدارة الموظفين','Reload staff settings')
          button.onclick = () => { anchor.hidden=true; void mount() }
          anchor.replaceChildren(button)
          anchor.hidden = false
        }
      }
      void mount()
    }
  }

  function updateBadges() {
    const set=(id,n)=>{
      const node=document.getElementById(id);
      if (!node) return;
      node.textContent=String(n||0);
      node.classList.toggle('hidden',!n);
      return node;
    };
    const requests=(state.data.quoteRequests||[]).filter(x=>!['closed','replied','accepted','rejected','expired'].includes(x.status)).length;
    const staffChat=(state.data.chatRooms||[]).reduce((s,x)=>s+Number(x.unread_count||0),0);
    const badge=set('alertsBadge',state.data.alertsDown?'!':state.data.alertsUnread);
    if (badge) badge.dataset.priority=String(state.data.alertPriority||0);
    set('requestBadge',requests);
    set('staffChatBadge',staffChat);
    set('customerChatBadge',(state.data.customerChat?.threads||[]).filter(x=>x.status==='open').length);
  }

  let staffFieldId = 0;
  function associateFieldLabels(root) {
    root.querySelectorAll('.form-field > label:not([for])').forEach(label => {
      const field = label.nextElementSibling;
      if (!field?.matches('input:not([type="hidden"]),select,textarea') || label.control) return;
      if (!field.id) field.id = 'gcStaffField-' + (++staffFieldId);
      label.htmlFor = field.id;
    });
  }

  function openModal(title, body, footer='') {
    const returnFocus = document.getElementById('gcModal')?.returnFocus || document.activeElement;
    closeModal(false);
    const back = document.createElement('div');
    back.className = 'modal-backdrop';
    back.id = 'gcModal';
    back.returnFocus = returnFocus;
    back.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="gcModalTitle">
      <div class="modal-head"><div><div class="eyebrow">Globall Cloud · کۆنترۆڵ</div><h2 id="gcModalTitle">${esc(title)}</h2></div>
      <button class="btn" type="button" data-close aria-label="داخستن">×</button></div>
      <div class="gc-modal-body">${body}</div>${footer ? `<div class="modal-foot">${footer}</div>` : ''}
    </div>`;
    document.body.appendChild(back);
    associateFieldLabels(back);
    if (back.querySelector('.shipment-command')) back.querySelector('.gc-modal-body').tabIndex = 0;
    back.addEventListener('click', event => {
      if (event.target === back || event.target.closest('[data-close]')) closeModal();
    });
    back.addEventListener('keydown', event => {
      if (event.defaultPrevented || event.isComposing) return;
      if (event.key === 'Escape') {
        event.preventDefault(); closeModal(); return;
      }
      if (event.key !== 'Tab') return;
      const fields = Array.from(back.querySelectorAll('a[href],button,input,select,textarea,[tabindex]'))
        .filter(el => !el.disabled && el.tabIndex >= 0 && el.getClientRects().length);
      const first = fields[0], last = fields[fields.length - 1];
      if (first && document.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    });
    queueMicrotask(()=>guardModalActions(back));
    back.querySelector('.modal-head [data-close]').focus({ preventScroll: true });
    return back;
  }
  // A save button runs once until its request finishes: a double click on "create customer"
  // used to send two creates for the same GC code. Handlers are set right after openModal,
  // so they are wrapped on the next microtask.
  // The handler starts before the button is disabled: handlers such as Save receipt stop early when their button is already disabled.
  function guardModalActions(root){root?.querySelectorAll('.modal-foot button.primary,button[id^="save"]').forEach(btn=>{const fn=btn.onclick;if(typeof fn!=='function'||fn.__gcGuarded)return;const guarded=async function(event){if(btn.dataset.busy==='1')return;btn.dataset.busy='1';let run;try{run=fn.call(this,event)}catch(error){delete btn.dataset.busy;throw error}btn.disabled=true;btn.setAttribute('aria-busy','true');try{return await run}finally{delete btn.dataset.busy;btn.disabled=false;btn.removeAttribute('aria-busy')}};guarded.__gcGuarded=true;btn.onclick=guarded})}
  function closeModal(restoreFocus = true) {
    const modal = document.getElementById('gcModal');
    modal?.querySelectorAll('img[data-receipt-preview-url]').forEach(image => {
      try { URL.revokeObjectURL(image.dataset.receiptPreviewUrl || image.src); } catch {}
    });
    modal?.remove();
    stopScanner();
    if (restoreFocus && modal?.returnFocus?.isConnected) modal.returnFocus.focus({ preventScroll: true });
  }

  async function scannerModal(kind) {
    const title = kind === 'customer' ? 'Scan GC Customer' : 'Scan GC for Warehouse';
    const reader = window.gcLabelReader;
    function useCode(raw, gc, scanType) {
      const fullCode = text(raw).toUpperCase().replace(/\s+/g, '');
      if (!fullCode) return;
      const sticker = reader?.parseSticker(fullCode);
      // Legacy warehouse cartons may carry an alphanumeric customer code.
      const suffix=fullCode.match(/-[A-F0-9]{12}-C\d{3}$/i);
      const code = sticker?.gc || (suffix && fullCode.slice(0,suffix.index)) || gc || reader?.customerCode(fullCode) || fullCode;
      if (kind === 'customer') {
        const customer = state.data.customers.find(x => String(x.gc_code || x.code).toUpperCase() === code);
        customer ? customerDetail(customer.id) : toast('GC نەدۆزرایەوە', 'bad');
      } else {
        const existing = (sticker || suffix) && (state.data.receipts || []).find(receipt =>
          (receipt.cartons||[]).some(carton => String(carton.carton_code || '').toUpperCase() === fullCode));
        if (existing) {
          void receiptDetail(existing.id);
          toast('کارتۆنی تۆمارکراوە دۆزرایەوە؛ وردەکاری و شوێنی پێشوو بکەرەوە.');
        } else newReceiptModal({ code, tracking: fullCode, scanType });
      }
    }
    function manual() {
      const raw = text(prompt(uiText('GC code یان کۆدی کارتۆن بنووسە')));
      if (raw) useCode(raw, reader?.payload(raw).gc, 'manual');
    }
    try {
      if (!reader) throw new Error('label_reader_unavailable');
      const ctl = await reader.live({
        title, customerOnly: true, onManual: manual, hint: 'بارکۆد و کۆدی GC پێکەوە پیشان بدە.',
        onCode(raw, info) {
          const gc = info.gcCodes.length === 1 && info.gcCertain !== false ? info.gcCodes[0] : '';
          if (!gc && !reader.parseSticker(raw) && !/^GC-[A-Z0-9-]{2,30}$/i.test(raw)) {
            state.scanCamera?.setStatus(uiText('کۆدی GC بە ڕوونی نەخوێندرایەوە'), 'warn');
            return 'retry';
          }
          stopScanner();
          useCode(raw, gc, 'barcode');
          return true;
        },
        onClose: () => { state.scanCamera = null; },
      });
      if (ctl.el.isConnected) state.scanCamera = ctl;
    } catch (e) {
      const reason = e.message === 'label_reader_unavailable' ? 'خوێنەری بارکۆد بار نەبوو. پەڕەکە نوێ بکەرەوە.'
        : 'کامێرا بەردەست نییە؛ لە Safari ڕێگەپێدانی کامێرا بدە.';
      openModal(title, '<p id="scanStatus">' + esc(reason) + '</p>',
        '<button class="btn" id="manualScan">دابینکردنی دستی</button><button class="btn" data-close>داخستن</button>');
      document.getElementById('manualScan').onclick = () => { closeModal(); manual(); };
    }
  }
  function stopScanner() {
    state.scanCamera?.stop();
    state.scanCamera = null;
  }

  function clearLoginCode() {
    const field = document.getElementById('mfaCode');
    if (field) field.value = '';
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearLoginCode();
  });
  window.addEventListener('pagehide', clearLoginCode);
  window.addEventListener('beforeunload',stopScanner);

  async function boot(){
    const handoff = new URLSearchParams(location.search).get('staff_login') === 'success';
    try {
      await waitForSupabase();

      if (handoff) {
        // Show the protected Staff login surface immediately. A slow or unavailable
        // persisted-session/MFA lookup must never leave mobile Safari on the loader.
        // The existing login handler still verifies the Supabase JWT and staff role
        // before any operational data or shell is rendered.
        renderLogin(false, 'پشکنینی Session دەکرێت؛ دەتوانیت ئەگەر پێویست بوو دووبارە بچیتەژوورەوە.');
        const restore = verifyStoredSession();
        const result = await Promise.race([
          restore.then(restored => ({ restored })).catch(error => ({ error })),
          new Promise(resolve => setTimeout(() => resolve({ timeout: true }), 7000))
        ]);

        const restored = Boolean(result.restored);
        if (restored) {
          // Keep the handoff marker while the authenticated Staff OS tab is open.
          return;
        }

        // Missing/expired sessions and slow mobile auth lookups fall back to the
        // visible login form on this protected route instead of redirecting through
        // another boot sequence. A late restore cannot override an active login attempt.
        if (!state.loginAttempted) {
          const msg = document.getElementById('loginMsg');
          if (msg) {
            msg.textContent = result.timeout
              ? 'پشکنینی Session دوا کەوتووە؛ دەتوانیت بە ئیمەیل و وشەی نهێنی بچیتەژوورەوە.'
              : result.error?.message || 'Session ـی پێشوو نەگەڕایەوە؛ تکایە بە ئیمەیل و وشەی نهێنی بچۆ ژوورەوە.';
          }
        }
        return;
      }

      // Direct visits still show the Staff OS login immediately, then restore
      // any valid saved session in the background.
      renderLogin(false);
      const restore = verifyStoredSession();
      const result = await Promise.race([
        restore.then(ready => ready ? 'restored' : 'login').catch(error => ({ error })),
        new Promise(resolve => setTimeout(() => resolve('timeout'), 7000))
      ]);
      if (result === 'timeout' && !state.loginAttempted) {
        const msg = document.getElementById('loginMsg');
        if (msg) msg.textContent = 'پشکنینی Session دوا کەوتووە؛ دەتوانیت بە ئیمەیڵ و وشەی نهێنی بچیتەژوورەوە.';
      } else if (result && typeof result === 'object' && result.error && !state.loginAttempted) {
        const msg = document.getElementById('loginMsg');
        if (msg) msg.textContent = result.error.message || 'پشکنینی Session سەرکەوتوو نەبوو.';
      }
    } catch(e){
      if (handoff) {
        // Do not bounce a verified Staff member back to /staff for a client-side
        // restore error. The V5 client is already initialized, so keep the user
        // on the protected surface and let the native V5 login retry in-place.
        if (state.client) {
          renderLogin(false, e.message || 'Session نەگەڕایەوە؛ تکایە لە هەمان پەڕەدا دووبارە بچۆ ژوورەوە.');
          return;
        }
        const params = new URLSearchParams(location.search);
        params.delete('staff_login');
        params.set('handoff', 'failed');
        location.replace('/staff' + (params.toString() ? '?' + params.toString() : ''));
        return;
      }
      const msg = document.getElementById('loginMsg');
      if (msg) msg.textContent = e.message || 'Supabase ئامادە نییە.';
      else renderLogin(false,e.message);
    }
  }
  boot();
})();
