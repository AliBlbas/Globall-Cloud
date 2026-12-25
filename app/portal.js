/* Globall Cloud — Customer Portal
 * Single-file client for the customer workspace. All customer data comes from
 * the authenticated `customer-self` Edge Function; nothing here trusts the
 * browser for authorization.
 */
(() => {
  'use strict';
  const uiText = value => window.GCLocale?.text(value) ?? value;

  const SUPABASE_URL = 'https://ahslifnthiwfkmaswjno.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_M4UtzEbCLwMCd9LanFWw5g_5b7-fWda';
  const SUPPORT_WHATSAPP = 'https://wa.me/9647507577137';
  const THEME_KEY = 'gc-portal-theme';
  const fnUrl = (name) => `${SUPABASE_URL}/functions/v1/${name}`;

  const showBootHelp = () => {
    document.getElementById('bootBar').hidden = true;
    document.getElementById('bootStatus').hidden = true;
    document.getElementById('bootHelp').hidden = false;
    document.getElementById('bootRetry').onclick = () => window.location.reload();
  };
  let mediaLoadPromise;
  const loadMediaHelper = () => {
    if (window.gcMedia?.shrinkImage) return Promise.resolve(window.gcMedia);
    if (mediaLoadPromise) return mediaLoadPromise;
    mediaLoadPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = '/gc-media-20261214.js?v=1';
      script.async = true;
      script.onload = () => window.gcMedia?.shrinkImage ? resolve(window.gcMedia) : reject(new Error('media helper unavailable'));
      script.onerror = () => reject(new Error('media helper failed to load'));
      document.head.appendChild(script);
    });
    return mediaLoadPromise;
  };
  if (!window.supabase?.createClient) {
    showBootHelp();
    return;
  }
  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
  });

  // Activation link sent by Globall Cloud staff on WhatsApp: /#activate=<token>.
  // The token is read once and taken out of the address bar, so it does not stay
  // in the browser history or get copied along with the page address.
  const ACTIVATION = (() => {
    const match = /^#activate(?:=(.*))?$/s.exec(window.location.hash || '');
    if (!match) return null;
    // Take the token out of the address bar and history at once; a cut-off or
    // altered link is never sent and shows the "open the full link" message.
    history.replaceState(null, '', '/#activate');
    const token = String(match[1] || '').trim();
    return { token: /^[A-Za-z0-9_-]{40,64}$/.test(token) ? token : '' };
  })();

  /* ------------------------------------------------------------------ */
  /* Helpers                                                             */
  /* ------------------------------------------------------------------ */
  const byId = (id) => document.getElementById(id);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Codes inside free text (GC-2026-4F7A21C9, INV-2026-0157, GC-1005) keep ASCII digits and left-to-right order
  // instead of picking up Arabic-Indic digits from the Sorani font. It runs on escaped text, and a match is only
  // [A-Z0-9-], so it cannot carry markup.
  const CODE_IN_TEXT = /\b[A-Z]{2,5}(?:-[A-Z0-9]+)+\b/g;
  const text = (value) => esc(value).replace(CODE_IN_TEXT, (code) => `<bdi class="ltr">${code}</bdi>`);
  const icon = (name) => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
  const safeUrl = (value) => (typeof value === 'string' && /^https:\/\//i.test(value) ? value : '');
  const numberFormats = new Map();
  const num = (value, digits = 2) => {
    if (!numberFormats.has(digits)) numberFormats.set(digits, new Intl.NumberFormat('en-US', { maximumFractionDigits: digits }));
    return numberFormats.get(digits).format(Number(value || 0));
  };
  const money = (amount, currency = 'USD') => `${num(amount)} ${String(currency || 'USD').toUpperCase()}`;
  // Dates in Sorani with Erbil time and a 24-hour clock, e.g. "14 کانوونی یەکەم 2026 · 12:30".
  // Built by hand: Chrome ships without Sorani (ckb) locale data, so Intl would
  // fall back to English month names there while Safari shows Sorani.
  const MONTHS_CKB = ['کانوونی دووەم', 'شوبات', 'ئازار', 'نیسان', 'ئایار', 'حوزەیران', 'تەمووز', 'ئاب', 'ئەیلوول', 'تشرینی یەکەم', 'تشرینی دووەم', 'کانوونی یەکەم'];
  const DATE_PARTS = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Baghdad' });
  const fmtDate = (value, withTime = true) => {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    const part = Object.fromEntries(DATE_PARTS.formatToParts(date).map(({ type, value: v }) => [type, v]));
    const day = `${Number(part.day)} ${MONTHS_CKB[Number(part.month) - 1]} ${part.year}`;
    return withTime ? `${day} · ${part.hour}:${part.minute}` : day;
  };
  const relTime = (value) => {
    if (!value) return '';
    const diff = (Date.now() - new Date(value).getTime()) / 1000;
    if (!Number.isFinite(diff)) return '';
    if (diff < 60) return 'ئێستا';
    if (diff < 3600) return `${Math.round(diff / 60)} خولەک لەمەوبەر`;
    if (diff < 86400) return `${Math.round(diff / 3600)} کاتژمێر لەمەوبەر`;
    if (diff < 86400 * 30) return `${Math.round(diff / 86400)} ڕۆژ لەمەوبەر`;
    return fmtDate(value, false);
  };
  const formatBuckets = (buckets, hasRecords = Object.keys(buckets).length > 0) => {
    if (!hasRecords) return '—';
    const currencies = Object.keys(buckets);
    const positive = currencies.filter(currency => buckets[currency] > 0);
    return positive.length
      ? positive.map(currency => money(buckets[currency], currency)).join(' · ')
      : currencies.map(currency => money(0, currency)).join(' · ') || '—';
  };
  const randomId = () => (window.crypto?.randomUUID ? window.crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = Math.floor(Math.random() * 16);
      return (c === 'x' ? r : ((r & 3) | 8)).toString(16);
    }));

  const STEPS = [
    { key: 'received_origin', label: 'وەرگیرا', icon: 'warehouse' },
    { key: 'in_transit', label: 'لە ڕێگا', icon: 'plane' },
    { key: 'at_transit_hub', label: 'ناوەندی گواستنەوە', icon: 'box' },
    { key: 'customs', label: 'گومرگ', icon: 'shield' },
    { key: 'out_for_delivery', label: 'بۆ گەیاندن', icon: 'truck' },
    { key: 'delivered', label: 'گەیەنرا', icon: 'check' },
  ];
  const STATUS = {
    pending: ['چاوەڕوان', 'warn'], created: ['تۆمارکرا', 'info'], booked: ['تۆمارکرا', 'info'],
    received_origin: ['لە بنکە وەرگیرا', 'info'], in_transit: ['لە ڕێگایە', 'brand'], at_transit_hub: ['لە ناوەندی گواستنەوە', 'brand'],
    customs: ['گومرگ', 'warn'], out_for_delivery: ['بۆ گەیاندن', 'brand'], delivered: ['گەیەنرا', 'ok'], completed: ['تەواو', 'ok'],
    on_hold: ['وەستێنراوە', 'danger'], cancelled: ['هەڵوەشێنراوە', 'danger'], quoted: ['نرخ دیاریکرا', 'info'],
    accepted: ['پەسەندکرا', 'ok'], rejected: ['ڕەتکرایەوە', 'danger'], expired: ['بەسەرچوو', 'danger'], paid: ['دراوە', 'ok'],
    partially_paid: ['بەشێکی دراوە', 'warn'], partial: ['بەشێکی دراوە', 'warn'], unpaid: ['نەدراوە', 'warn'], issued: ['دەرچووە', 'info'],
    overdue: ['دواکەوتووە', 'danger'], draft: ['ڕەشنووس', 'info'], succeeded: ['سەرکەوتوو', 'ok'], failed: ['سەرنەکەوت', 'danger'],
    open: ['کراوە', 'brand'], closed: ['داخراو', 'info'], verified: ['پشتڕاستکراوە', 'ok'], received: ['وەرگیرا', 'ok'],
    in_progress: ['لە پرۆسەدایە', 'brand'], at_warehouse: ['لە کۆگایە', 'info'], stored: ['لە کۆگا هەڵگیراوە', 'info'],
    arrived: ['گەیشت', 'brand'], arrived_hub: ['گەیشتە ناوەند', 'brand'], departed: ['بەڕێکەوت', 'brand'], picked_up: ['هەڵگیرا', 'brand'],
    assigned: ['دیاریکرا', 'info'], approved: ['پەسەندکرا', 'ok'], fulfilled: ['جێبەجێکرا', 'ok'], ready: ['ئامادەیە', 'ok'],
    sent: ['نێردرا', 'info'], archived: ['ئەرشیفکرا', 'info'],
  };
  // A status the portal has no label for reads as words ("at warehouse"), never as a raw key.
  const statusInfo = (status) => STATUS[String(status || '').toLowerCase()] || [String(status || '').replace(/_/g, ' ').trim() || '—', ''];
  const statusLabel = (status) => statusInfo(status)[0];
  const pill = (status) => {
    const [label, tone] = statusInfo(status);
    return `<span class="pill ${tone}">${esc(label)}</span>`;
  };
  const modeIcon = (mode) => ({ air: 'plane', sea: 'ship', land: 'truck' })[String(mode || '').toLowerCase()] || 'box';
  const modeLabel = (mode) => ({ air: 'ئاسمانی', sea: 'دەریایی', land: 'وشکانی', multimodal: 'تێکەڵ' })[String(mode || '').toLowerCase()] || '';
  const place = (value) => {
    const key = String(value || '').toLowerCase();
    return ({ china: 'چین', dubai: 'دوبەی', uae: 'ئیمارات', usa: 'ئەمریکا', erbil: 'هەولێر', iraq: 'عێراق', turkey: 'تورکیا' })[key] || value || '—';
  };
  const stepIndex = (shipment) => {
    const status = String(shipment.status || shipment.operational_status || '').toLowerCase();
    const byStatus = STEPS.findIndex((step) => step.key === status);
    const raw = Number(shipment.current_step_index);
    if (Number.isFinite(raw) && raw > 0) return Math.min(5, raw);
    if (byStatus >= 0) return byStatus;
    if (['completed'].includes(status)) return 5;
    return 0;
  };
  const isDelivered = (shipment) => stepIndex(shipment) >= 5 || ['delivered', 'completed'].includes(String(shipment.status || '').toLowerCase());
  const isActive = (shipment) => !isDelivered(shipment) && !['cancelled'].includes(String(shipment.status || '').toLowerCase());

  const empty = (iconName, title, text) => `<div class="empty">${icon(iconName)}<strong>${esc(title)}</strong><span>${esc(text)}</span></div>`;

  let toastTimer;
  const toast = (message, kind = '', source = '') => {
    const node = byId('toast');
    node.dataset.source = source;
    node.textContent = message;
    node.className = `toast ${kind ? `is-${kind}` : ''}`;
    node.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => { node.hidden = true; }, 4200);
  };
  const setMsg = (node, message, kind = '') => {
    if (!node) return;
    node.textContent = message || '';
    node.className = `form-msg ${kind ? `is-${kind}` : ''}`;
  };
  const busy = (button, on) => {
    if (!button) return;
    button.disabled = on;
    if (on) button.setAttribute('aria-busy', 'true');
    else button.removeAttribute('aria-busy');
  };

  /* ------------------------------------------------------------------ */
  /* API                                                                 */
  /* ------------------------------------------------------------------ */
  const accessToken = async expected => {
    const session=(await sb.auth.getSession()).data.session;
    if(expected && session?.user?.id!==expected) throw new Error('Account changed');
    return session?.access_token || null;
  };

  const callFn = async (name, { method = 'GET', body, query, headers = {}, auth = true, signal, expectedUser } = {}) => {
    const url = new URL(fnUrl(name));
    Object.entries(query || {}).forEach(([key, value]) => url.searchParams.set(key, value));
    const finalHeaders = { apikey: SUPABASE_KEY, ...headers };
    if (body !== undefined) finalHeaders['Content-Type'] = 'application/json';
    if (auth) {
      const token = await accessToken(expectedUser);
      if (token) finalHeaders.Authorization = `Bearer ${token}`;
      else if (auth === 'required') throw Object.assign(new Error('تکایە سەرەتا بچۆ ژوورەوە.'), { status: 401 });
    }
    if (signal?.aborted) throw new DOMException('Request cancelled','AbortError');
    const response = await fetch(url, { method, headers: finalHeaders, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store', signal });
    const payload = await response.json().catch((error) => {
      if (signal?.aborted) throw error;
      return {};
    });
    if (!response.ok) {
      const error = new Error(payload?.error || `هەڵەی سێرڤەر (${response.status})`);
      error.status = response.status;
      error.retryAfter = response.headers.has('Retry-After');
      error.payload = payload;
      throw error;
    }
    // A broken success response says nothing about whether the server wrote
    // the request. Retain the draft and attachments. Never repeat a write here.
    if (name === 'customer-self' && method === 'POST' && payload?.ok !== true) {
      throw new Error('وەڵامەکە تەواو نەبوو. پێش دووبارە ناردن، دۆخەکە بپشکنە.');
    }
    return payload;
  };
  const customerApi = (action, data = {}, signal) => (action
    ? callFn('customer-self', { method: 'POST', body: { action, data }, auth: 'required', expectedUser:state.workspace?.userId })
    : callFn('customer-self', { auth: 'required', signal, expectedUser:state.workspace?.userId }));

  /* ------------------------------------------------------------------ */
  /* State                                                               */
  /* ------------------------------------------------------------------ */
  const state = {
    session: null,
    data: null,
    workspace: null,
    resetting: false,
    signingOut: false,
    trackRequest: null,
    view: 'overview',
    detailReturn: null,
    detailRoute: '',
    detailScope: '',
    detailSnapshot: null,
    detailLanguage: '',
    shipmentFilter: 'all',
    cargoFilter: 'all',
    search: '',
    thread: null,
    newThread: false,
    channel: null,
    reloadTimer: null,
    loading: null,
    accountBlocked: false,
    pay: { invoice: null, session: null, provider: 'qicard', poller: null, key: null },
  };
  const data = () => state.data || {};

  /* ------------------------------------------------------------------ */
  /* Theme                                                               */
  /* ------------------------------------------------------------------ */
  const applyTheme = (theme) => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0a1224' : '#061428');
  };
  const initTheme = () => {
    let saved = null;
    try { saved = localStorage.getItem(THEME_KEY); } catch { /* storage unavailable */ }
    applyTheme(saved || (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  };
  const toggleTheme = () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    try { localStorage.setItem(THEME_KEY, next); } catch { /* storage unavailable */ }
  };

  /* ------------------------------------------------------------------ */
  /* Router                                                              */
  /* ------------------------------------------------------------------ */
  const VIEWS = {
    overview: ['سەرەکی', 'پوختەی هەژمار و بارەکانت'],
    shipments: ['بارەکانم', 'هەموو بار و کاڵاکانت و ئێستا لە کوێن'],
    cargo: ['کاڵاکانم لە بار', 'وشکانی، ئاسمانی و دەریایی · دوبەی، چین و ئەمریکا ← هەولێر: وێنە، کێش، نرخ و گەیاندن'],
    warehouse: ['کۆگا و پسوولە', 'بەڵگەی وەرگرتنی کاڵا لە کۆگاکان'],
    requests: ['داواکاری و نرخ', 'داواکاری نوێ بنێرە و نرخەکان ببینە'],
    finance: ['دارایی', 'پسوولە، پارەدان و جووڵەی حیساب'],
    messages: ['پەیامەکان', 'گفتوگۆی ڕاستەوخۆ لەگەڵ ستافی Globall Cloud'],
    notifications: ['ئاگادارکردنەوە', 'هەموو نوێکارییەکانی هەژمارەکەت'],
    documents: ['بەڵگەنامەکان', 'بەڵگەنامە و بەڵگەی گەیاندن'],
    settings: ['ڕێکخستنەکان', 'پڕۆفایل، ئاسایش و ئاگادارکردنەوە'],
  };
  // Hashes used by the previous portal keep working.
  const LEGACY_HASHES = {
    portal: 'overview', auth: 'overview', shipmentsSection: 'shipments', newRequest: 'requests', request: 'requests',
    commercial: 'finance', payments: 'finance', activity: 'notifications', support: 'messages', records: 'documents',
    quotesPanel: 'requests', homeMetrics: 'overview',
  };
  // Parse only our route names. The URL is untrusted; a detail id is resolved
  // exclusively against the current signed-in account snapshot, never an API lookup.
  const DETAIL_VIEWS = { load: 'cargo', shipment: 'shipments', receipt: 'warehouse' };
  const detailAddress = () => {
    const raw = window.location.hash.slice(1).split(/[?&]/)[0];
    const at = raw.indexOf('/');
    if (at < 0 || !Object.hasOwn(DETAIL_VIEWS, raw.slice(0, at))) return null;
    const kind = raw.slice(0, at);
    let id = '';
    try { id = decodeURIComponent(raw.slice(at + 1)); } catch { /* invalid address */ }
    if (id.length > 128 || /[\x00-\x1f\x7f]/.test(id)) id = '';
    return { kind, id, view: DETAIL_VIEWS[kind], key: raw };
  };
  const currentView = () => {
    const route = detailAddress();
    if (route) return route.view;
    let hash = '';
    try { hash = decodeURIComponent(window.location.hash.slice(1).split(/[?&]/)[0]); } catch { /* invalid old link */ }
    if (Object.hasOwn(VIEWS, hash)) return hash;
    if (Object.hasOwn(LEGACY_HASHES, hash)) return LEGACY_HASHES[hash];
    return 'overview';
  };
  const detailLink = (kind, id, label) => id == null || id === '' ? '' :
    `<a class="btn ghost sm" data-detail-link href="#${kind}/${esc(encodeURIComponent(String(id)))}">${esc(label)}</a>`;
  const closeSidebar = () => {
    byId('sidebar').classList.remove('is-open');
    document.querySelector('.scrim').hidden = true;
  };
  const openSidebar = () => {
    byId('sidebar').classList.add('is-open');
    document.querySelector('.scrim').hidden = false;
  };
  const showView = (view, { focus = true } = {}) => {
    closeJourney();
    if(view!=='settings')closeDelivery();
    state.view = view;
    renderPendingList(view);
    $$('.view').forEach((section) => { section.hidden = section.dataset.view !== view; });
    $$('[data-nav]').forEach((link) => {
      const active = link.dataset.nav === view;
      link.classList.toggle('is-active', active);
      if (active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    setFinHeading();
    closeSidebar();
    if (focus) byId('main').focus({ preventScroll: true });
    // A smooth jump from deep in the previous view can run through the
    // new list's sentinel and request pages before the customer sees it.
    window.scrollTo({ top: 0, behavior: 'instant' });
    if (view === 'messages') openThreadFromState();
    if(hasCare(view) && state.data)mountCare();
    if (view === 'requests' && state.workspace) loadRates();
    if (view === 'settings') { void readWa();void readDevices(); }
  };

  /* ------------------------------------------------------------------ */
  /* Auth screens                                                        */
  /* ------------------------------------------------------------------ */
  const hideBoot = () => { byId('boot').hidden = true; };
  const showAuth = () => {
    hideBoot();
    byId('appView').hidden = true;
    byId('authView').hidden = false;
    document.title = 'چوونەژوورەوە — Globall Cloud';
  };
  const showApp = () => {
    hideBoot();
    byId('authView').hidden = true;
    byId('appView').hidden = false;
    window.gcAccountNavigation?.(async () => {
      const { data, error } = await sb.auth.getSession();
      return !error && !state.resetting && !!state.workspace && data?.session?.user?.id === state.workspace.userId;
    });
    showView(currentView(), { focus: false });
  };
  const setAuthTab = (tab, { focus = 'field' } = {}) => {
    byId('activateForm').hidden = true;
    byId('authTabs').hidden = false;
    byId('authLead').textContent = tab === 'login'
      ? 'بە کۆدی GC یان ئیمەیڵەکەت بچۆ ژوورەوە بۆ بینینی هەموو بارەکانت.'
      : 'بە ژمارەی بەدواداچوون، دوایین دۆخی بارەکەت ببینە.';
    $$('[data-auth-tab]').forEach((button) => {
      const selected = button.dataset.authTab === tab;
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
      if (selected && focus === 'tab') button.focus({ preventScroll: true });
    });
    byId('loginPanel').hidden = tab !== 'login';
    byId('trackPanel').hidden = tab !== 'track';
    byId('authTitle').textContent = tab === 'login' ? 'بەخێربێیت' : 'بەدواداچوونی بار';
    document.title = (tab === 'login' ? 'چوونەژوورەوە' : 'بەدواداچوونی بار') + ' — Globall Cloud';
    if (focus === 'field') (tab === 'login' ? byId('loginId') : byId('trackId')).focus();
  };

  const authTabKeys = (event) => {
    const tabs = $$('[data-auth-tab]');
    const from = tabs.indexOf(event.target);
    if (from < 0) return;
    const rtl = document.documentElement.dir === 'rtl';
    const next = { Home: 0, End: tabs.length - 1, ArrowLeft: (from + (rtl ? 1 : tabs.length - 1)) % tabs.length, ArrowRight: (from + (rtl ? tabs.length - 1 : 1)) % tabs.length }[event.key];
    if (!Number.isInteger(next)) return;
    event.preventDefault();
    setAuthTab(tabs[next].dataset.authTab, { focus: 'tab' });
  };

  const OFFLINE_MSG = 'پەیوەندی بە ئینتەرنێتەوە نییە. پەیوەندییەکەت بپشکنە و دووبارە هەوڵ بدەوە.';
  const friendlyLoginError = (error) => {
    const raw = String(error?.message || error || '');
    if (navigator.onLine === false) return OFFLINE_MSG;
    if (/invalid login credentials|invalid gc code or password|invalid credentials/i.test(raw)) return 'کۆد، ئیمەیڵ یان وشەی نهێنی هەڵەیە.';
    if (error?.status === 429 || /too many|rate limit/i.test(raw)) return 'هەوڵی زۆرت داوە؛ تکایە کەمێک چاوەڕێ بکە و دووبارە هەوڵ بدەوە.';
    if (/not ready|not active|not linked/i.test(raw)) return 'هەژمارەکەت هێشتا ئامادە نییە؛ تکایە پەیوەندی بە ستافی Globall Cloud بکە.';
    if (/email not confirmed/i.test(raw)) return 'ئیمەیڵەکەت هێشتا پشتڕاست نەکراوەتەوە.';
    if (/failed to fetch|networkerror|load failed/i.test(raw)) return 'پەیوەندی ئینتەرنێت یان سێرڤەر کێشەی هەیە؛ دواتر هەوڵ بدەوە.';
    return 'چوونەژوورەوە سەرکەوتوو نەبوو. دووبارە هەوڵ بدەوە یان پەیوەندی بە پشتیوانی بکە.';
  };

  // GC codes sign in through the dedicated Edge Function, which returns a
  // regular Supabase session that is stored with setSession.
  const signIn = async (identifier, password) => {
    if (identifier.includes('@')) {
      const { error } = await sb.auth.signInWithPassword({ email: identifier, password });
      if (error) throw error;
      return;
    }
    const code = identifier.trim().replace(/\s+/g, '-').toUpperCase();
    const response = await fetch(fnUrl('customer-gc-login'), {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, gc_code: code, password }),
      cache: 'no-store',
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload.session?.access_token || !payload.session?.refresh_token) {
      throw Object.assign(new Error(payload.error || 'چوونەژوورەوە سەرکەوتوو نەبوو.'), { status: response.status });
    }
    const { error } = await sb.auth.setSession({ access_token: payload.session.access_token, refresh_token: payload.session.refresh_token });
    if (error) throw error;
  };

  /* Activation link: the customer sets their own password ----------- */
  const ACTIVATE_MIN = 12;
  const ACTIVATE_ERRORS = {
    link_missing: 'لینکەکە تەواو نەکرایەوە. دووبارە لە نامەکەی WhatsApp ـەوە بیکەرەوە.',
    link_invalid: 'ئەم لینکە دروست نییە. بە تەواوی لە نامەکەی WhatsApp ـەوە بیکەرەوە، یان داوای لینکی نوێ لە ستاف بکە.',
    link_used: 'ئەم لینکە پێشتر بەکارهاتووە. بە کۆدی GC و وشەی نهێنییەکەت بچۆ ژوورەوە.',
    link_replaced: 'لینکێکی نوێترت بۆ نێردراوە؛ تەنها دوایین لینک کار دەکات.',
    link_expired: 'ماوەی ئەم لینکە تەواو بووە. داوای لینکی نوێ لە ستافی Globall Cloud بکە.',
    rate_limited: 'هەوڵی زۆرت داوە؛ تکایە 10 خولەک چاوەڕێ بکە و دووبارە هەوڵ بدەوە.',
    short_password: 'وشەی نهێنی دەبێت لانیکەم 12 پیت بێت.',
    long_password: 'وشەی نهێنی زۆر درێژە (زۆرترین 128 پیت).',
    weak_password: 'وشەی نهێنییەکی بەهێزتر هەڵبژێرە؛ نابێت کۆدی GC ـەکەت بێت.',
  };
  const activation = { token: '', gc: '' };
  const activateCall = async (body) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), body.action === 'peek' ? 15000 : 35000);
    try {
      const response = await fetch(fnUrl('customer-activate'), {
        method: 'POST',
        headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        signal: controller.signal,
      });
      const payload = await response.json().catch(() => null);
      const confirmed = response.ok && payload?.ok === true && typeof payload.gc_code === 'string' && !!payload.gc_code.trim();
      return { confirmed, payload, status: response.status };
    } finally { clearTimeout(timeout); }
  };
  const activateTemporary = 'ئێستا نەتوانرا لینکەکە بپشکنرێت. لێرە دووبارە هەوڵ بدەوە یان لینکی ئەسڵی لە WhatsApp بکەرەوە.';
  const activateUnconfirmed = 'دانانی وشەی نهێنی پشتڕاست نەکرایەوە. پێش هەوڵێکی تر لینکەکە بپشکنەوە. ئەگەر بەکارهاتبوو، بە کۆدی GC و وشەی نهێنییە نوێیەکەت بچۆ ژوورەوە.';
  const clearActivationPassword = () => {
    byId('activatePassword').value = '';
    byId('activateConfirm').value = '';
  };
  // Only a read-only link check can be retried. A lost response to a
  // password change does not tell us whether the change was committed.
  const activateStop = (message, retry = false) => {
    clearActivationPassword();
    if (!retry) activation.token = '';
    byId('activateFields').hidden = true;
    byId('activateWho').hidden = !activation.gc;
    setMsg(byId('activateState'), '');
    setMsg(byId('activateMsg'), message, 'error');
    byId('activateRetry').hidden = !retry || !activation.token;
    byId('activateToLogin').hidden = false;
  };
  const activationProblem = (status, code, submitting = false) => {
    if (status === 429) return activateStop(ACTIVATE_ERRORS.rate_limited, true);
    if ((status === 404 || status === 410) && ['link_used','link_invalid','link_replaced','link_expired'].includes(code)) {
      return activateStop(ACTIVATE_ERRORS[code]);
    }
    if (submitting && status === 400 && ['short_password','long_password','weak_password'].includes(code)) {
      setMsg(byId('activateMsg'), ACTIVATE_ERRORS[code], 'error');
      byId('activatePassword').focus();
      return;
    }
    activateStop(submitting ? activateUnconfirmed : activateTemporary, true);
  };
  const activateHint = () => {
    const length = byId('activatePassword').value.length;
    const hint = byId('activateHint');
    hint.textContent = length >= ACTIVATE_MIN
      ? `باشە: ${length} پیت.`
      : `لانیکەم ${ACTIVATE_MIN} پیت (پیت، ژمارە یان هێما). ئێستا: ${length}`;
    hint.classList.toggle('is-ok', length >= ACTIVATE_MIN);
  };
  const showActivation = async (token) => {
    showAuth();
    if (activation.token !== token) activation.gc = '';
    activation.token = token;
    byId('authTabs').hidden = true;
    byId('loginPanel').hidden = true;
    byId('trackPanel').hidden = true;
    byId('activateForm').hidden = false;
    byId('activateFields').hidden = true;
    byId('activateWho').hidden = true;
    byId('activateToLogin').hidden = true;
    byId('activateRetry').hidden = true;
    byId('authTitle').textContent = 'چالاککردنی هەژمار';
    byId('authLead').textContent = 'وشەی نهێنیی خۆت دابنێ بۆ چوونەژوورەوە بۆ پۆرتاڵ.';
    document.title = 'چالاککردنی هەژمار — Globall Cloud';
    setMsg(byId('activateMsg'), '');
    if (!token) { activateStop(ACTIVATE_ERRORS.link_missing); return; }
    setMsg(byId('activateState'), 'لینکەکە دەپشکنرێت…');
    try {
      const { confirmed, payload, status } = await activateCall({ action: 'peek', token });
      if (activation.token !== token || byId('activateForm').hidden) return;
      if (!confirmed) return activationProblem(status, payload?.code);
      activation.gc = payload.gc_code;
      byId('activateCode').textContent = activation.gc;
      byId('activateName').textContent = payload.name || '';
      byId('activateWho').hidden = false;
      byId('activateFields').hidden = false;
      setMsg(byId('activateState'), '');
      activateHint();
      byId('activatePassword').focus();
    } catch {
      if (activation.token === token) activateStop(activateTemporary, true);
    }
  };
  const onActivate = async (event) => {
    event.preventDefault();
    const button = byId('activateSubmit');
    if (button.disabled || !activation.token || byId('activateForm').hidden || byId('activateFields').hidden) return;
    const msg = byId('activateMsg');
    const password = byId('activatePassword').value;
    if (password.length < ACTIVATE_MIN) { setMsg(msg, ACTIVATE_ERRORS.short_password, 'error'); byId('activatePassword').focus(); return; }
    if (password.length > 128) { setMsg(msg, ACTIVATE_ERRORS.long_password, 'error'); return; }
    if (password !== byId('activateConfirm').value) { setMsg(msg, 'دووبارەکردنەوەی وشەی نهێنی هاوتا نییە.', 'error'); byId('activateConfirm').focus(); return; }
    if (password.trim().toUpperCase() === activation.gc) { setMsg(msg, ACTIVATE_ERRORS.weak_password, 'error'); return; }
    busy(button, true);
    setMsg(msg, '');
    try {
      const token = activation.token;
      const { confirmed, payload, status } = await activateCall({ action: 'set', token, password });
      if (activation.token !== token || byId('activateForm').hidden) return;
      if (!confirmed || payload.gc_code !== activation.gc) return activationProblem(status, payload?.code, true);
      clearActivationPassword();
      activation.token = '';
      history.replaceState(null, '', '/');
      const session = payload.session;
      if (session?.access_token && session?.refresh_token) {
        const result = await sb.auth.setSession({ access_token: session.access_token, refresh_token: session.refresh_token }).catch(() => null);
        if (result?.data?.session && !result.error) {
          history.replaceState(null, '', '#overview');
          await enterApp(result.data.session);
          toast('بەخێربێیت! هەژمارەکەت چالاک کرا.');
          return;
        }
      }
      // The password is set; sign in with it.
      setAuthTab('login');
      byId('loginId').value = payload.gc_code || activation.gc;
      setMsg(byId('loginMsg'), 'وشەی نهێنی دانرا. ئێستا بە کۆدی GC و وشەی نهێنییەکەت بچۆ ژوورەوە.', 'success');
      byId('loginPassword').focus();
    } catch {
      if (activation.token) activateStop(activateUnconfirmed, true);
    } finally {
      busy(button, false);
    }
  };
  const leaveActivation = () => {
    clearActivationPassword();
    activation.token = '';
    history.replaceState(null, '', '/');
    setAuthTab('login');
    if (activation.gc) byId('loginId').value = activation.gc;
  };

  const onLogin = async (event) => {
    event.preventDefault();
    const button = byId('loginSubmit');
    if (button.disabled) return;
    const idField = byId('loginId'), passwordField = byId('loginPassword');
    const identifier = idField.value.trim(), password = passwordField.value;
    const msg = byId('loginMsg');
    if (!identifier || !password) {
      if (!identifier) idField.setAttribute('aria-invalid', 'true');
      if (!password) passwordField.setAttribute('aria-invalid', 'true');
      setMsg(msg, 'کۆدی GC یان ئیمەیڵ و وشەی نهێنی بنووسە.', 'error');
      (identifier ? passwordField : idField).focus();
      return;
    }
    if (navigator.onLine === false) { setMsg(msg, OFFLINE_MSG, 'error'); return; }
    busy(button, true);
    setMsg(msg, 'دەچیتە ژوورەوە…');
    try {
      await signIn(identifier, password);
      if (state.resetting) return;
      byId('loginPassword').value = '';
      setMsg(msg, '');
      // A public tracking link takes precedence at boot. Retire it after a
      // successful sign-in so reloading or returning opens the account.
      if (trackingFromUrl() || window.location.hash === '#track') {
        history.replaceState(null, '', '/#overview');
      } else if (window.location.hash === '' || window.location.hash === '#auth') {
        history.replaceState(null, '', '#overview');
      }
      await enterApp();
    } catch (error) {
      setMsg(msg, friendlyLoginError(error), 'error');
    } finally {
      busy(button, false);
    }
  };

  // A new document clears private DOM, dialogs and action handlers as one unit.
  // Never reuse an in-flight response from an account that has been replaced.
  const resetSessionDocument = (signedOut) => {
    if (state.resetting) return;
    state.resetting = true;
    closeJourney();
    care?.close();
    closeDelivery();
    ++waSequence;waState=null;waForm().replaceChildren();devicePanel?.reset();devicePanel=null;
    clearTimeout(arrivalTimer);
    state.workspace?.controller.abort();
    state.workspace = null;
    state.loading = null;
    state.session = null;
    state.data = null;
    clearAccountLists();
    window.clearTimeout(state.reloadTimer);
    stopPayPolling();
    cancelTracking();
    byId('appView').hidden = true;
    byId('authView').hidden = true;
    byId('boot').hidden = false;
    history.replaceState(null, '', signedOut ? '/#auth' : '/#overview');
    window.location.reload();
  };

  const signOut = async () => {
    if (state.signingOut || state.resetting) return;
    state.signingOut = true;
    try {
      await stopDeviceAlerts();
      const { error } = await sb.auth.signOut();
      if (error) throw error;
      resetSessionDocument(true);
    } catch {
      toast('چوونەدەرەوە سەرکەوتوو نەبوو. پەیوەندییەکەت بپشکنە و دووبارە هەوڵ بدەوە.', 'error');
    } finally {
      state.signingOut = false;
    }
  };

  /* ------------------------------------------------------------------ */
  /* Tracking (guest and signed-in)                                       */
  /* ------------------------------------------------------------------ */
  const stepsHtml = (index) => `<ol class="steps">${STEPS.map((step, i) => {
    const cls = i < index ? 'done' : i === index ? (index >= 5 ? 'done' : 'now') : '';
    return `<li class="${cls}"><span>${icon(i < index || (i === index && index >= 5) ? 'check' : step.icon)}</span>${esc(step.label)}</li>`;
  }).join('')}</ol>`;

  const photosHtml = (urls, label) => {
    const list = (Array.isArray(urls) ? urls : []).map(safeUrl).filter(Boolean).slice(0, 24);
    if (!list.length) return '';
    return `<div class="photo-grid">${list.map((url, i) => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer"><img src="${esc(url)}" alt="${esc(label)} ${i + 1}" loading="lazy"></a>`).join('')}</div>`;
  };

  const timelineHtml = (events) => {
    if (!events.length) return '<p class="muted">هێشتا هیچ ڕووداوێکی گشتی تۆمار نەکراوە.</p>';
    return `<ol class="timeline">${events.map((event) => `<li>
      <strong>${event.title ? text(event.title) : esc(event.status_key ? statusLabel(event.status_key) : 'نوێکاری')}</strong>
      <small>${esc(fmtDate(event.occurred_at || event.created_at))}${event.location_label ? ` · ${esc(event.location_label)}` : ''}</small>
      ${event.note ? `<p class="muted">${text(event.note)}</p>` : ''}
      ${photosHtml(event.photos, 'وێنەی ڕووداو')}
    </li>`).join('')}</ol>`;
  };

  const renderTrackResult = (payload) => {
    const shipment = payload.shipment || {};
    const events = Array.isArray(payload.events) ? payload.events : [];
    const index = stepIndex(shipment);
    return `<article class="card">
      <header class="card-head"><div><p class="eyebrow">ژمارەی تراکینگ</p><h3 class="ltr">${esc(shipment.tracking_id || shipment.id)}</h3></div>${pill(shipment.status)}</header>
      <div class="stack">
        <div class="ship-route">${icon(modeIcon(shipment.transport_mode))}<span>${esc(place(shipment.origin_key))}</span>${icon('arrow')}<span>${esc(place(shipment.dest_key))}</span></div>
        ${stepsHtml(index)}
        <dl class="facts">
          <div><dt>شوێنی ئێستا</dt><dd>${esc(shipment.current_location_label || '—')}</dd></div>
          <div><dt>کاتی گەیشتنی پێشبینیکراو</dt><dd>${esc(fmtDate(shipment.eta, false))}</dd></div>
        </dl>
        ${timelineHtml(events)}
      </div>
    </article>`;
  };

  const isGcCode = (value) => /^GC-\d{1,6}$/i.test(value);
  const cancelTracking = () => {
    const previous = state.trackRequest;
    if (previous) previous.abort();
    state.trackRequest = null;
    busy(byId('trackSubmit'), false);
  };

  const onTrack = async (event) => {
    event.preventDefault();
    const button = byId('trackSubmit');
    if (button.disabled || state.resetting) return;
    const msg = byId('trackMsg');
    const result = byId('trackResult');
    const input = byId('trackId');
    const id = input.value.trim();
    result.replaceChildren();
    if (!id) {
      input.setAttribute('aria-invalid', 'true');
      setMsg(msg, 'ژمارەی بەدواداچوون بنووسە.', 'error');
      input.focus();
      return;
    }
    if (navigator.onLine === false) { setMsg(msg, OFFLINE_MSG, 'error'); return; }
    const controller = new AbortController();
    const deadline = window.setTimeout(() => controller.abort(), 12000);
    state.trackRequest = controller;
    busy(button, true);
    setMsg(msg, 'بارەکەت دەگەڕێین…');
    try {
      // Opaque tracking links always show the guest view, even with a local session.
      const token = isGcCode(id) ? state.session?.access_token : null;
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const payload = await callFn('public-track', { query: { id }, auth: false, headers, signal: controller.signal });
      if (state.trackRequest !== controller) return;
      if (!payload.shipment) throw new Error('Unexpected tracking response');
      result.innerHTML = renderTrackResult(payload);
      setMsg(msg, 'بارەکە دۆزرایەوە.', 'success');
    } catch (error) {
      if (state.trackRequest !== controller) return;
      if (error.status === 401 && error.payload?.code === 'login_required') {
        setMsg(msg, 'گەڕان بە کۆدی GC تەنها دوای چوونەژوورەوە بەردەستە. بۆ گەڕانی بێ چوونەژوورەوە ژمارەی تراکینگ بەکاربهێنە.', 'error');
      } else if (error.status === 404) {
        setMsg(msg, 'هیچ بارێک بەم ژمارەیە نەدۆزرایەوە. ژمارەکە لە پسوولە یان پەیامی بارەکەت بپشکنە.', 'error');
      } else if (error.status === 429) {
        setMsg(msg, 'داواکاری زۆر نێردرا؛ تکایە کەمێک چاوەڕێ بکە.', 'error');
      } else if (controller.signal.aborted) {
        setMsg(msg, 'وەڵامەکە درەنگ بوو. پەیوەندییەکەت بپشکنە و دووبارە هەوڵ بدەوە.', 'error');
      } else {
        setMsg(msg, navigator.onLine === false ? OFFLINE_MSG : 'ئێستا بەدواداچوون بەردەست نییە. تکایە دووبارە هەوڵ بدەوە.', 'error');
      }
    } finally {
      window.clearTimeout(deadline);
      if (state.trackRequest === controller) cancelTracking();
    }
  };

  /* ------------------------------------------------------------------ */
  /* Rendering                                                           */
  /* ------------------------------------------------------------------ */
  const initials = (name) => String(name || 'GC').trim().split(/\s+/).slice(0, 2).map((part) => part[0] || '').join('').toUpperCase() || 'GC';

  const renderIdentity = () => {
    const profile = data().profile || {};
    const code = profile.code || 'GC-—';
    const name = profile.name || 'کڕیار';
    byId('sideName').textContent = name;
    byId('sideCode').textContent = code;
    byId('sideCode').dataset.copy = profile.code || '';
    const avatar = byId('sideAvatar');
    const workspace = state.workspace;
    const stored = profile.avatar_url;
    if (!stored || !currentWorkspace(workspace)) {
      if (workspace) workspace.photo = null;
      avatar.textContent = initials(name);
    } else if (workspace.photo?.stored !== stored) {
      avatar.textContent = initials(name);
      const request = workspace.photo = { stored };
      const current = () => currentWorkspace(workspace) && workspace.photo === request;
      // A missing, stale or foreign profile value keeps the account initials.
      void import('/app/profile-photo.js?v=20261218-private-1').then(async photos => {
        const key = photos.photoKey(stored, workspace.userId, SUPABASE_URL);
        if (!current() || !key) return;
        const img = await photos.loadPhoto(sb, key, workspace.userId);
        if (img && current()) avatar.replaceChildren(img);
        else if (current()) workspace.photo = null;
      }).catch(() => { if (current()) workspace.photo = null; });
    }
    const hour = Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hour12: false, timeZone: 'Asia/Baghdad' }).format(new Date()));
    byId('greetTime').textContent = hour < 12 ? 'بەیانیت باش' : hour < 18 ? 'ڕۆژت باش' : 'ئێوارەت باش';
    byId('greetName').textContent = name;
    const purchase = [profile.purchase_first_name, profile.purchase_last_name].filter(Boolean).join(' ') || code;
    byId('purchaseName').textContent = purchase;
    byId('copyPurchase').dataset.copy = purchase;
    byId('setCode').textContent = code;
    byId('setGroup').textContent = profile.whatsapp_group_name || '—';
    byId('setWhatsapp').textContent = profile.whatsapp_phone || '—';
    byId('pwUser').value = profile.email || code;
  };

  const setCount = (key, value) => {
    $$(`[data-count="${key}"]`).forEach((node) => { node.textContent = value > 0 ? (value > 99 ? '99+' : String(value)) : ''; });
  };

  const unreadNotifications = () => (data().notifications || []).filter((item) => !item.read_at);

  const renderKpis = () => {
    if (state.accountBlocked) {
      byId('kpiShipments').textContent = '—';
      byId('kpiMoving').textContent = '—';
      byId('kpiDue').textContent = '—';
      byId('kpiUnread').textContent = '—';
      setCount('notifications', 0);
      setCount('shipments', 0);
      setCount('cargo', 0);
      return;
    }
    // Shipments and the goods in the loads count together: both are "بارەکانم".
    const all = entries();
    const moving = all.filter(entry => entry.active).length;
    const unread = unreadNotifications().length;
    const invoices = data().invoices || [];
    const { due } = invoiceTotals(invoices);
    byId('kpiShipments').textContent = String(all.length);
    byId('kpiMoving').textContent = String(moving);
    byId('kpiDue').textContent = formatBuckets(due);
    byId('kpiUnread').textContent = String(unread);
    setCount('notifications', unread);
    setCount('shipments', moving);
    setCount('cargo', cargoLines().filter((line) => line.stage !== 'delivered').length);
  };

  const cargoByShipment = () => {
    const map = new Map();
    (data().cargo_items || []).forEach((item) => {
      const key = String(item.shipment_id || '');
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(item);
    });
    return map;
  };
  const cargoLine = (row) => {
    const parts = [];
    if (Number(row.quantity_pc) > 0) parts.push(`${num(row.quantity_pc, 0)} pc`);
    if (Number(row.box_count) > 0) parts.push(`${num(row.box_count, 0)} box`);
    if (Number(row.weight_kg) > 0) parts.push(`${num(row.weight_kg)} kg`);
    return `${row.item_name || 'کاڵا'}${parts.length ? ` (${parts.join(' / ')})` : ''}`;
  };

  const shipmentCard = (shipment, cargo = []) => {
    const index = stepIndex(shipment);
    const tracking = shipment.tracking_id || shipment.id;
    const cargoText = cargo.slice(0, 3).map(cargoLine).join(' · ') || shipment.cargo_description || '';
    return `<button type="button" class="ship" data-shipment="${esc(shipment.id)}">
      <span class="ship-mode">${icon(modeIcon(shipment.transport_mode || shipment.type))}</span>
      <span class="ship-main">
        <span class="ship-top"><span class="ship-id">${esc(tracking)}</span>${pill(shipment.status)}${shipment.is_consolidated ? '<span class="pill info">کۆکراوە</span>' : ''}</span>
        <span class="ship-route"><span>${esc(place(shipment.origin_key || shipment.origin))}</span>${icon('arrow')}<span>${esc(place(shipment.dest_key || shipment.destination))}</span></span>
        <span class="progress" aria-label="قۆناغی ${index + 1} لە ${STEPS.length}">${STEPS.map((_, i) => `<i class="${i < index || index >= 5 ? 'done' : i === index ? 'now' : ''}"></i>`).join('')}</span>
        ${arrivalSlot('shipment',shipment)}
        ${cargoText ? `<span class="ship-cargo">${esc(cargoText)}</span>` : ''}
      </span>
      <span class="ship-side">
        <span>${icon('pin')} ${esc(shipment.current_location_label || '—')}</span>

      </span>
    </button>`;
  };

  const shipmentMini = (shipment, cargo = []) => {
    const index = stepIndex(shipment);
    return `<button type="button" class="mini-ship" data-shipment="${esc(shipment.id)}">
      <span class="row"><strong class="ltr">${esc(shipment.tracking_id || shipment.id)}</strong>${pill(shipment.status)}</span>
      <span class="ship-route">${icon(modeIcon(shipment.transport_mode))}<span>${esc(place(shipment.origin_key))}</span>${icon('arrow')}<span>${esc(place(shipment.dest_key))}</span></span>
      <span class="progress">${STEPS.map((_, i) => `<i class="${i < index ? 'done' : i === index ? 'now' : ''}"></i>`).join('')}</span>
      ${arrivalSlot('shipment',shipment)}
      ${cargo.length ? `<small class="muted">${esc(cargo.slice(0, 2).map(cargoLine).join(' · '))}</small>` : ''}
    </button>`;
  };

  const renderOverview = () => {
    renderErbilQuick();
    // Goods in the loads and shipments that are not delivered yet, newest first.
    const active = entries().filter((entry) => entry.active).slice(0, 4);
    byId('activeShipments').innerHTML = active.length
      ? active.map((entry) => (entry.kind === 'cargo' ? cargoMini(entry.line) : shipmentMini(entry.shipment, entry.cargo))).join('')
      : empty('box', 'هیچ بارێکی چالاک نییە', 'کاتێک کاڵاکەت وەردەگیرێت یان بارێکی نوێ بۆ هەژمارەکەت تۆمار دەکرێت، لێرە دەردەکەوێت.');
    renderRecentNotifications();
  };

  const renderRecentNotifications = () => {
    const recent = (data().notifications || []).slice(0, 4);
    byId('recentNotifications').innerHTML = recent.length ? recent.map((item) => notificationHtml(item, true)).join('') : empty('bell', 'هیچ ئاگادارکردنەوەیەک نییە', 'نوێکارییەکانی بار و پەیامەکان لێرە پیشان دەدرێن.');
  };

  /* "بارەکانم" lists the shipments and, beside them, every goods line the
     warehouses received for the customer (cargo_lines), each with where it is
     now. Things still on their way come first, then the newest. */
  const stamp = (value) => { const t = Date.parse(value || ''); return Number.isFinite(t) ? t : 0; };
  const AT_ORIGIN = ['pending', 'created', 'booked', 'received_origin', 'received', 'at_warehouse', 'stored', 'verified', 'ready'];
  const ON_WAY = ['in_transit', 'departed', 'picked_up', 'at_transit_hub', 'arrived_hub', 'customs'];
  const shipmentWhere = (shipment) => {
    if (isDelivered(shipment)) return 'delivered';
    if (!isActive(shipment)) return '';
    const status = String(shipment.status || shipment.operational_status || '').toLowerCase();
    if (AT_ORIGIN.includes(status)) return 'dubai';
    if (ON_WAY.includes(status)) return 'shipped';
    if (['out_for_delivery', 'arrived'].includes(status)) return 'erbil';
    const index = stepIndex(shipment);
    return index >= 4 ? 'erbil' : index >= 1 ? 'shipped' : 'dubai';
  };
  // The snapshot belongs to one customer response. KPIs, the overview and
  // the search tab use the same order without indexing hidden rows at login.
  let entryCache = null;
  const entries = () => {
    if (entryCache) return entryCache;
    const cargo = cargoByShipment();
    const goods = cargoLines().map((line) => ({
      kind: 'cargo', line, bucket: line.stage, active: line.stage !== 'delivered', consolidated: false, at: stamp(cargoLastAt(line)),
    }));
    const shipments = (data().shipments || []).map((shipment) => ({
      kind: 'shipment', shipment, cargo: cargo.get(String(shipment.id)) || [], bucket: shipmentWhere(shipment), active: isActive(shipment),
      consolidated: Boolean(shipment.is_consolidated), at: stamp(shipment.tracking_updated_at || shipment.updated_at || shipment.created_at),
    }));
    entryCache = [...goods, ...shipments].sort((a, b) => (Number(b.active) - Number(a.active)) || (b.at - a.at));
    return entryCache;
  };
  // Accept Arabic, Kurdish and Latin digits, common keyboard letter variants
  // and pasted tracking numbers with extra spaces or different hyphens.
  const searchText = value => String(value ?? '').normalize('NFKC').toLowerCase()
    .replace(/[٠-٩۰-۹]/g, d=>String(d.charCodeAt(0)&15)).replace(/ك/g,'ک').replace(/[يى]/g,'ی')
    .replace(/[\u0640\u064b-\u065f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g,'')
    .replace(/[\s‐‑‒–—−-]+/g,' ').trim();
  const searchCode = value => searchText(value).replace(/ /g,'');
  const entrySearchText = (entry) => {
    if (entry.text !== undefined) return entry.text;
    const { line, shipment, cargo } = entry;
    if (entry.kind === 'cargo') {
      const where = cargoWhere(line);
      entry.text = [line.load_code, `بار ${line.load_code || ''}`, line.item_type, line.gc_code, line.origin, cargoOrigin(line), line.mode, (CARGO_MODE[line.mode] || CARGO_MODE.land)[1],
        'هەولێر', where.place, plain(where.note), stageLabel(cargoStage(line), line)].join(' ').toLowerCase();
    } else {
      entry.text = [shipment.tracking_id, shipment.tracking_number, shipment.id, shipment.origin_key, shipment.dest_key, place(shipment.origin_key), place(shipment.dest_key), shipment.current_location_label,
        shipment.cargo_description, ...cargo.map((row) => row.item_name)].join(' ').toLowerCase();
    }
    entry.text = searchText(entry.text);
    entry.codes = (line ? [line.load_code,line.gc_code,line.local_delivery?.tracking].filter(Boolean) : [shipment.tracking_id,shipment.tracking_number]).map(searchCode);
    return entry.text;
  };
  // Where the customer's things are: tap a tile to see only those.
  const WHERE_TILES = [
    { key: 'dubai', icon: 'warehouse', tone: '', label: 'لە کۆگا' },
    { key: 'shipped', icon: 'truck', tone: 'teal', label: 'لە ڕێگا' },
    { key: 'erbil', icon: 'pin', tone: 'amber', label: 'لە هەولێر' },
    { key: 'delivered', icon: 'check', tone: 'blue', label: 'گەیەنرا' },
  ];
  const entryMatches = (entry, filter) => filter === 'all' || (filter === 'active' ? entry.active
    : filter === 'consolidated' ? entry.consolidated : entry.bucket === filter);

  // Search, filters, group totals and counts use the entire response. Only
  // mount the next batch of cards near the viewport. The controls also work
  // without IntersectionObserver and allow printing the whole current list.
  const listPages = new Map();
  const listDepth = new Map();
  function releaseList(id) {
    const page = listPages.get(id);
    page?.observer?.disconnect();
    page?.footer.remove();
    listPages.delete(id);
  }
  function pageList(id, key, total, size, append) {
    releaseList(id);
    const list = byId(id);
    list.replaceChildren();
    const last = listDepth.get(id);
    let shown = Math.min(total, last?.key === key ? Math.max(last.shown, size) : size);
    listDepth.set(id, { key, shown });
    append(list, 0, shown);
    if (shown >= total) return;
    const footer = document.createElement('div');
    footer.className = 'list-more';
    footer.innerHTML = `<button class="btn ghost" type="button" data-next aria-controls="${id}">زیاتر پیشان بدە</button>
      <bdi dir="ltr" class="muted" aria-live="polite">${shown} / ${total}</bdi>
      <button class="btn ghost" type="button" data-all aria-controls="${id}">هەمووی</button>`;
    list.after(footer);
    const page = { footer, observer:null, more };
    listPages.set(id, page);
    function more(all = false, focus = false) {
      if (listPages.get(id) !== page || !state.data || state.accountBlocked) return;
      const end = all ? total : Math.min(total, shown + size);
      const previous = shown;
      append(list, previous, end);
      shown = end;
      listDepth.set(id, { key, shown });
      footer.querySelector('bdi').textContent = `${shown} / ${total}`;
      if (shown === total) releaseList(id);
      if (focus) {
        const first = list.querySelectorAll('.ship, .cargo-line')[previous];
        if (first) {
          if (!first.matches('button')) first.tabIndex = -1;
          first.focus();
          first.scrollIntoView({ block: 'start' });
        }
      }
    }
    footer.querySelector('[data-next]').onclick = () => more(false, true);
    footer.querySelector('[data-all]').onclick = () => more(true, true);
    if ('IntersectionObserver' in window) {
      page.observer = new IntersectionObserver(records => {
        if (records.some(r => r.isIntersecting) && !footer.closest('[hidden]') && !footer.contains(document.activeElement)) more();
      }, { rootMargin:'0px 0px 600px' });
      page.observer.observe(footer);
    }
  }
  window.addEventListener('beforeprint', () => {
    for (const {footer, more} of listPages.values()) if (!footer.closest('[hidden]')) more(true);
  });

  const renderShipments = () => {
    pendingLists.delete('shipments');
    const all = entries();
    const filter = state.shipmentFilter;
    const query = searchText(state.search);
    const compact = searchCode(query);
    const strip = byId('whereStrip');
    strip.hidden = !all.length;
    strip.innerHTML = WHERE_TILES.map((tile) => {
      const on = filter === tile.key;
      return `<button type="button" class="kpi where-tile${on ? ' is-active' : ''}" data-shipment-filter="${tile.key}" aria-pressed="${on}"><span class="kpi-icon ${tile.tone}">${icon(tile.icon)}</span><span class="kpi-label">${esc(tile.label)}</span><strong>${ltrText(num(all.filter((entry) => entry.bucket === tile.key).length, 0))}</strong></button>`;
    }).join('');
    $$('.chip[data-shipment-filter]').forEach((chip) => {
      chip.classList.toggle('is-active', chip.dataset.shipmentFilter === filter);
      // "کۆکراوە" only means something when the customer has a consolidated shipment.
      if (chip.dataset.shipmentFilter === 'consolidated') chip.hidden = filter !== 'consolidated' && !all.some((entry) => entry.consolidated);
    });
    const rows = all.filter((entry) => entryMatches(entry, filter) && (!query || entrySearchText(entry).includes(query)
      || entry.codes.some(code=>code.includes(compact))));
    pageList('shipmentList', filter + '/' + query, rows.length, 24, (list, start, end) => {
      const cards = rows.slice(start, end).map((entry) =>
        (entry.kind === 'cargo' ? cargoCard(entry.line) : shipmentCard(entry.shipment, entry.cargo))).join('');
      list.insertAdjacentHTML('beforeend', cards);
    });
    if (!rows.length) byId('shipmentList').innerHTML = empty('box', all.length ? 'هیچ بارێک لەگەڵ ئەم گەڕانە ناگونجێت' : 'هێشتا هیچ بارێک نییە', all.length ? 'پاڵاوتنەکە بگۆڕە یان وشەیەکی تر تاقی بکەرەوە.' : 'کاتێک کاڵاکەت لە کۆگای دوبەی، چین یان ئەمریکا وەردەگیرێت، یان ستاف بارێک بۆ هەژمارەکەت تۆمار دەکات، لێرە دەردەکەوێت و دەزانیت ئێستا لە کوێیە.');
  };

  const receiptHtml = (receipt, { detail = false } = {}) => {
    const photos = (Array.isArray(receipt.photos) ? receipt.photos : []).map(safeUrl).filter(Boolean);
    const cartons = Array.isArray(receipt.cartons) ? receipt.cartons : [];
    const count = Math.max(1, Number(receipt.carton_count || cartons.length || 1));
    const weight = Number(receipt.weight_actual || 0);
    return `<article class="card receipt" data-receipt="${esc(receipt.id)}">
      <div class="receipt-head">
        <div><p class="eyebrow">${esc(receipt.location || receipt.source_warehouse || receipt.warehouse || 'کۆگا')}</p><strong>${esc(receipt.gc_code_detected || receipt.gc_code || '—')} · ${esc(receipt.batch_code || 'Receipt')}</strong></div>
        ${pill(receipt.verification_status || receipt.stage || 'received')}
      </div>
      <dl class="facts">
        <div><dt>کارتۆن</dt><dd>${esc(num(count, 0))}</dd></div>
        <div><dt>کێش</dt><dd dir="ltr">${weight > 0 ? `${esc(num(weight))} kg` : '—'}</dd></div>
        <div><dt>کاتی وەرگرتن</dt><dd>${esc(fmtDate(receipt.received_at || receipt.photo_taken_at))}</dd></div>
        <div><dt>وێنە</dt><dd>${esc(photos.length)}</dd></div>
      </dl>
      ${cartons.length ? `<div class="cartons" aria-label="کۆدی کارتۆنەکان">${cartons.slice(0, 60).map((carton) => `<span>${esc(carton.carton_code || `${carton.carton_index || ''}/${carton.carton_total || count}`)}</span>`).join('')}${cartons.length > 60 ? `<span>+${cartons.length - 60}</span>` : ''}</div>` : ''}
      ${receipt.notes ? `<p class="muted" translate="no" dir="auto">${esc(receipt.notes)}</p>` : ''}
      ${photos.length ? photosHtml(photos, `بەڵگەی وەرگرتنی ${receipt.gc_code || ''}`) : '<p class="fine">وێنەی بەستراو بەردەست نییە.</p>'}
      ${detail ? '' : detailLink('receipt', receipt.id, ct('وردەکاری پسوولە','تفاصيل الإيصال','Receipt details'))}
    </article>`;
  };
  const renderReceipts = () => {
    const receipts = data().receipts || [];
    byId('receiptList').innerHTML = receipts.length ? receipts.map(receiptHtml).join('') : empty('warehouse', 'هێشتا پسوولەی کۆگا نییە', 'کاتێک کاڵاکەت لە کۆگا وەردەگیرێت، وێنە و کارتۆنەکان لێرە دەردەکەون.');
  };

  /* Goods in the loads to Erbil (cargo_lines from customer-self):
     Dubai land/air/sea, China air/sea, USA air. The first stage is "received" at the origin. */
  const CARGO_STAGES = [
    { key: 'dubai', label: 'وەرگیرا', icon: 'warehouse', tone: 'info' },
    { key: 'shipped', label: 'لە ڕێگایە', icon: 'truck', tone: 'brand' },
    { key: 'erbil', label: 'گەیشتە هەولێر', icon: 'pin', tone: 'warn' },
    { key: 'delivered', label: 'گەیەنرا', icon: 'check', tone: 'ok' },
  ];
  const CARGO_ORIGIN = { dubai: 'دوبەی', china: 'چین', usa: 'ئەمریکا' };
  const CARGO_MODE = { land: ['🚛', 'وشکانی'], air: ['✈️', 'ئاسمانی'], sea: ['🚢', 'دەریایی'] };
  const cargoOrigin = (line) => CARGO_ORIGIN[line?.origin] || CARGO_ORIGIN.dubai;
  const cargoRoute = (line) => { const [mark, name] = CARGO_MODE[line?.mode] || CARGO_MODE.land; return `${mark} ${name} · ${cargoOrigin(line)} ← هەولێر`; };
  // Only a customer's own lines contribute to their receipt. Transport
  // arrival, complete scanning and warehouse measurements are separate.
  const cargoReceipt = line => {
    if (line.stage === 'delivered') return 'complete';
    const c = line.cartons;
    if (!c || c.available === false || !(Number(c.expected) > 0)) return 'pending';
    if (Number(c.in_erbil) === Number(c.expected)) return 'complete';
    return Number(c.in_erbil) > 0 ? 'partial' : 'pending';
  };
  const receiptLabel = state => state === 'partial' ? 'بەشێکی کاڵاکەت گەیشتووە' : 'چاوەڕێی پشکنین لە هەولێر';
  const stageLabel = (step, line) => {
    if (step.key==='erbil' && line.stage==='erbil' && line.local_delivery) return onwardLabel(localStage(line));
    if (step.key === 'erbil' && line.stage === 'erbil' && cargoReceipt(line) !== 'complete') return receiptLabel(cargoReceipt(line));
    return step.key === 'dubai' ? `لە ${cargoOrigin(line)} وەرگیرا` : step.label;
  };
  const LOAD_STATUS = { receiving: ['لە وەرگرتندایە', 'info'], shipped: ['لە ڕێگایە', 'brand'], arrived: ['گەیشتە هەولێر', 'warn'], closed: ['تەواو', 'ok'] };
  let choiceStyles;
  const loadChoiceStyles=()=>choiceStyles??=new Promise((resolve,reject)=>{
    const style=document.createElement('link');
    style.rel='stylesheet';
    style.href='/app/erbil-choices.css?v=20261221-delivery-1';
    style.onload=()=>resolve();
    style.onerror=()=>{style.remove();choiceStyles=null;reject(Error('stylesheet'))};
    document.head.appendChild(style);
  });
  let openJourney;
  function closeJourney(){
    const current=openJourney;
    openJourney=null;
    if(!current)return;
    current.controller.abort();
    current.panel?.close();
    current.body.hidden=true;
    current.body.replaceChildren();
    current.button.setAttribute('aria-expanded','false');
  }
  // Returning from another app refreshes the account. Keep the live form and
  // its retry key only while its customer, load and item still match. Never
  // cache a recipient or address in a URL or browser storage.
  function retainChoice() {
    const view=openJourney;
    if (!view) return;
    const drawer=byId('drawerBody').contains(view.button);
    const id=view.button.dataset.onward;
    const line=cargoLines().find(row=>row.id===id);
    if (state.accountBlocked || !view.customer || view.customer!==data().profile?.id ||
        (id && (!line || line.load_id!==view.load || !canChoose(line)))) {
      closeJourney();
      if (drawer) closeDrawer();
      return;
    }
    if (drawer) return;
    if (!id) { closeJourney(); return; }
    const focus=view.body.contains(document.activeElement) ? document.activeElement : null;
    const top=view.body.getBoundingClientRect().top;
    return () => {
      if (openJourney!==view) return;
      const button=$$('#cargoList [data-onward]').find(b=>b.dataset.onward===id);
      if (!button) { closeJourney(); return; }
      button.nextElementSibling.replaceWith(view.body);
      button.setAttribute('aria-expanded','true');
      view.button=button;
      focus?.focus({preventScroll:true});
      window.scrollBy({top:view.body.getBoundingClientRect().top-top,behavior:'instant'});
    };
  }
  async function parcelDetail(button){
    const same=button===openJourney?.button;
    closeJourney();
    if(same){renderPendingList(state.view);return;}
    const w=state.workspace,item=button.dataset.journey||button.dataset.onward;
    const line=cargoLines().find(row=>row.id===item);
    if(!currentWorkspace(w)||!line||(button.dataset.onward&&!canChoose(line)))return;
    const body=button.closest('[data-parcel-detail]').querySelector('[data-journey-body]');
    const instance={button,body,controller:new AbortController(),customer:data().profile?.id,load:line.load_id};
    openJourney=instance;
    const active=()=>openJourney===instance&&body.isConnected&&currentWorkspace(w)&&data().profile?.id===instance.customer&&
      !state.resetting&&!state.signingOut&&!state.accountBlocked;
    const call=async(action,data)=>{
      if(!active())throw Error('account changed');
      const value=await callFn('customer-self',{method:'POST',auth:'required',body:{action,data},expectedUser:w.userId,signal:instance.controller.signal});
      if(!active()||value?.ok!==true)throw Error('unavailable');
      return value;
    };
    button.setAttribute('aria-expanded','true');
    body.hidden=false;
    body.textContent=ct('وردەکارییەکان دەهێنرێن…','جارٍ تحميل التفاصيل…','Loading details…');
    try{
      if (button.dataset.onward) {
        const [module]=await Promise.all([import('/app/erbil-choices.js?v=20261221-delivery-1'),loadChoiceStyles()]);
        if(active())instance.panel=module.mount({host:body,item,call,active,profile:data().profile,addressSource,changed(ids,mode){
          if(!active())return;
          const affected=new Set(ids);
          data().erbil_notice=null;
          for(const line of cargoLines())if(affected.has(line.id)){line.erbil_choice=mode;delete line.local_delivery;}
          renderErbilQuick();
          pendingLists.add('cargo');
          for(const b of document.querySelectorAll('[data-onward]'))if(affected.has(b.dataset.onward)){
            b.dataset.choice=mode;
            b.querySelector('strong').textContent=onwardLabel(mode);
          }
        }});
        return;
      }
      await import('/app/parcel-journey.js?v=20261221-load-1');
      if(active())instance.panel=window.GCParcelJourney.mount({host:body,item,call,active,esc,lang:window.GCLocale?.lang||'ckb'});
    }catch{
      if(active()){
        body.textContent=ct('وردەکارییەکان بەردەست نین. دایبخە و دووبارە بیکەرەوە.','التفاصيل غير متاحة. أغلقها وأعد المحاولة.','Details unavailable. Close and reopen to retry.');
      }
    }
  }
  const localStage = row=>row?.local_delivery?.state||row?.erbil_choice;
  const onwardLabel=mode=>({
    carrier:ct('لای کۆمپانیای گەیاندنە','لدى شركة التوصيل','With the local carrier'),
    returned:ct('گەڕایەوە بۆ هەولێر','عادت إلى أربيل','Returned to Erbil'),
    delivered:ct('گەیشتە دەستی وەرگر','تسلّمها المستلم','Received by recipient'),
    hold:ct('لە کۆگا هێڵدراوەتەوە','محفوظة في المستودع','On hold in Erbil'),
    pickup:ct('وەرگرتن لە ئۆفیسی هەولێر','استلام من مكتب أربيل','Erbil office pickup'),
    forward:ct('داوای ناردن کراوە','تم طلب الإرسال','Forwarding requested'),
  })[mode]||ct('ناردن، وەرگرتن یان هێشتنەوە','إرسال أو استلام أو حفظ','Delivery, pickup or storage');
  const canChoose = line => line.load_status==='arrived' && line.stage==='erbil' && !line.delivered_at;
  // Only offer a load the customer can already open. Its address is fetched
  // through the normal protected detail call, only after an explicit tap.
  function addressSource(item) {
    const lines = cargoLines();
    const target = lines.find(row=>row.id===item);
    const source = target && lines.find(row=>canChoose(row) && row.load_id!==target.load_id &&
      row.load_code && row.erbil_choice==='forward');
    return source && {item:source.id, code:source.load_code};
  }
  function byLoad(lines) {
    const groups = new Map();
    for (const line of lines) {
      const key = String(line.load_id || line.load_code);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(line);
    }
    return Array.from(groups.values());
  }
  // Group by load, not product. Opening a shortcut still reads the live, account-scoped request.
  let deliveryPanel=null;
  function closeDelivery(){
    deliveryPanel?.controller.abort();
    deliveryPanel=null;
    const host=byId('deliveryBook');
    if(host){host.hidden=true;host.replaceChildren();}
    byId('deliveryToggle')?.setAttribute('aria-expanded','false');
  }
  function labelDelivery(){
    const root=byId('deliverySettings'), button=byId('deliveryToggle');
    if(!root||!button)return;
    root.hidden=!data().profile?.id || !!state.accountBlocked;
    if(root.hidden || deliveryPanel && deliveryPanel.id!==data().profile?.id)closeDelivery();
    button.innerHTML=icon('pin')+ct('ناونیشانەکانم و ئاگاداریی باری نوێ','عناويني وتنبيه الشحنة الجديدة','My addresses and new load alerts')+
      '<span aria-hidden="true"></span>';
  }
  async function deliveryPreferences(value,w,id,signal){
    if(!currentWorkspace(w)||!id||data().profile?.id!==id||state.accountBlocked)throw Error('account');
    const result=await callFn('customer-self',{method:'POST',auth:'required',expectedUser:w.userId,signal,
      body:{action:'delivery_preferences',data:{customer:id,value}}});
    if(!currentWorkspace(w)||data().profile?.id!==id||state.accountBlocked||state.resetting||state.signingOut||
        result?.ok!==true||!result.preferences)throw Error('unavailable');
    return result.preferences;
  }
  async function toggleDelivery(){
    if(deliveryPanel){closeDelivery();return;}
    const host=byId('deliveryBook'),w=state.workspace,id=data().profile?.id;
    if(!host||!id||!currentWorkspace(w)||state.view!=='settings'||state.accountBlocked)return;
    const panel={controller:new AbortController(),id};
    deliveryPanel=panel;
    const active=()=>deliveryPanel===panel&&currentWorkspace(w)&&state.view==='settings'&&id===data().profile?.id&&
      !state.accountBlocked&&!state.resetting&&!state.signingOut;
    const inApp=()=>data().notification_preferences?.in_app_enabled!==false;
    host.hidden=false;
    byId('deliveryToggle').setAttribute('aria-expanded','true');
    host.textContent=ct('چاوەڕێ بکە…','يرجى الانتظار…','Please wait…');
    try{
      const [module]=await Promise.all([import('/app/customer-delivery.js?v=20261221-delivery-1'),loadChoiceStyles()]);
      if(active())panel.ui=module.mount({host,active,inApp,call:v=>deliveryPreferences(v,w,id,panel.controller.signal),
        changed(enabled){
          if(!active())return;
          if(!enabled){data().erbil_notice=null;renderErbilQuick();}
          else if(inApp())void load({fresh:true});
        }
      });
    }catch{if(active())host.textContent=ct('دایبخە و دووبارە بیکەرەوە.','أغلق اللوحة وأعد فتحها.','Close and reopen to try again.');}
  }
  function combineNotice(n,line){
    if(!n||!line||line.erbil_choice||!canChoose(line)||data().notification_preferences?.in_app_enabled===false||
       ![n.held,n.new].every(v=>Number.isSafeInteger(v)&&v>0))return '';
    const unit=n.unit==='parcels'?ct('پارسێل','طرد','parcels'):ct('بار','شحنات','loads');
    return `<aside class="erbil-invite">
      <strong>${ct('بارێکی نوێ گەیشتە هەولێر','وصلت شحنة جديدة إلى أربيل','A new load arrived in Erbil')} · ${ltrText(line.load_code||'—')}</strong>
      <p>${ct('ڕاگیراو','محفوظ','On hold')} ${ltrText(n.held)} · ${ct('تازە','جديد','New')} ${ltrText(n.new)} · <strong>${ltrText(n.held+n.new)} ${unit}</strong></p>
      <p>${ct('دەتوانیت لە داواکارییەکەدا هەڵبژێریت پێکەوە وەریان بگریت.','يمكنك اختيار استلامها معاً عند تقديم الطلب.','You can choose to receive them together when you place your request.')}</p>
      <div><button type="button" class="btn primary" data-erbil-open="${esc(line.id)}" aria-haspopup="dialog">${ct('پێداچوونەوە و هەڵبژاردن','مراجعة واختيار','Review options')}</button>
      <button type="button" class="btn ghost" data-erbil-dismiss>${ct('شاردنەوە','إخفاء','Dismiss')}</button></div>
      <small role="alert" hidden></small></aside>`;
  }
  async function dismissNotice(btn){
    const n=data().erbil_notice,w=state.workspace,id=data().profile?.id;
    if(!n||btn.disabled)return;
    btn.disabled=true;
    try{
      const ack=await deliveryPreferences({op:'dismiss',token:n.token},w,id,w.controller.signal);
      if(ack.dismissed!==true)throw Error('retry');
      if(data().erbil_notice?.token===n.token){data().erbil_notice=null;renderErbilQuick();}
    }catch{
      if(!btn.isConnected||!currentWorkspace(w))return;
      const msg=btn.closest('.erbil-invite').querySelector('small');
      msg.hidden=false;
      msg.textContent=ct('دووبارە هەوڵ بدەوە.','حاول مجدداً.','Please try again.');
      btn.disabled=false;
    }
  }
  function renderErbilQuick() {
    const box = byId('erbilQuick');
    const groups = byLoad(cargoLines().filter(canChoose));
    box.hidden = !groups.length;
    if (box.hidden) { box.replaceChildren(); return; }
    const priority = ([line]) => !line.erbil_choice ? 0 : line.erbil_choice==='hold' ? 1 : 2;
    groups.sort((a,b) => priority(a)-priority(b));
    const load = ct('بار','الشحنة','Load');
    const title = ct('کاڵاکانت لە هەولێر','بضاعتك في أربيل','Your goods in Erbil');
    const choose = ct('شێوازی وەرگرتن هەڵبژێرە','اختر طريقة الاستلام','Choose how to receive your goods');
    const notice=data().erbil_notice;
    const invitation=combineNotice(notice,notice&&cargoLines().find(line=>line.id===notice.item));
    const others=invitation?groups.filter(group=>!group.some(row=>row.id===notice.item)):groups;
    box.innerHTML = `<header><h3>${title}</h3>
      <a href="#cargo" data-erbil-all>${ct('هەمووی','عرض الكل','View all')} (${ltrText(groups.length)})</a></header>
      ${invitation}<div class="erbil-rows">${others.slice(0,2).map(group => {
        const line = group[0], mode = localStage(line);
        const goods = [...new Set(group.map(row=>row.item_type).filter(Boolean))].join(' · ');
        return `<button type="button" data-erbil-open="${esc(line.id)}" aria-haspopup="dialog">
          <span class="erbil-icon">${icon(({hold:'warehouse',forward:'truck',pickup:'pin'})[mode] || 'box')}</span>
          <span class="erbil-caption"><strong>${load} ${ltrText(line.load_code || '—')}${goods?' · <bdi>'+esc(goods)+'</bdi>':''}</strong>
            <span>${mode ? onwardLabel(mode) : choose}</span></span>${icon('arrow')}</button>`;
      }).join('')}</div>`;
  }
  function onwardAction(group){
    const item=group.find(canChoose);
    if(!item)return '';
    return '<div class="gce-entry" data-parcel-detail translate="no">'+
      '<button type="button" data-onward="'+esc(item.id)+'" data-choice="'+esc(localStage(item)||'')+'" aria-expanded="false">'+
      '<span>'+icon('truck')+'<strong>'+esc(onwardLabel(localStage(item)))+'</strong></span>'+
      '<span class="gce-toggle" aria-hidden="true"></span></button>'+
      '<div class="gcj-body" data-journey-body hidden></div></div>';
  }
  const journeyActions=(id)=>'<div data-parcel-detail><div class="gcj-buttons">'+
    '<button type="button" class="btn" data-journey="'+esc(id)+'" aria-expanded="false">'+
      uiText('ڕێڕەوی پارسێل و کۆدی وەرگرتن')+'</button>'+
    '<a class="btn ghost" href="#settings" data-stage-alerts>'+uiText('ئاگاداریی واتسەپ و مۆبایل')+'</a></div>'+
    '<div class="gcj-body" data-journey-body translate="no" hidden></div></div>';
  window.addEventListener('pagehide',closeJourney);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)openJourney?.panel?.clear()});
  const cargoLines = () => (Array.isArray(data().cargo_lines) ? data().cargo_lines : []);
  const cargoStage = (line) => CARGO_STAGES.find((stage) => stage.key === line.stage) || CARGO_STAGES[0];
  const isNum = (value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
  const ltrText = (value) => `<bdi class="ltr" translate="no">${esc(value)}</bdi>`;
  const usd = (value) => `$${num(value)}`;
  const iqd = (value) => `${num(value, 0)} IQD`;
  const cargoPhotos = (urls, count, label) => {
    const shown = (Array.isArray(urls) ? urls : []).map(safeUrl).filter(Boolean);
    const total = Math.max(Number(count) || 0, shown.length);
    if (!total) return '';
    const note = !shown.length ? ' · ئێستا بەردەست نین، دواتر نوێی بکەرەوە'
      : total > shown.length ? ` · دوایین ${ltrText(num(shown.length, 0))} پیشان دراوە` : '';
    return `<div class="cargo-photos"><p class="fine"><strong>${esc(label)}</strong> · ${ltrText(num(total, 0))} وێنە${note}</p>${shown.length ? photosHtml(shown, label) : ''}</div>`;
  };
  const cargoLineHtml = (line) => {
    const stage = cargoStage(line);
    const index = CARGO_STAGES.indexOf(stage);
    const weight = isNum(line.weight_kg) ? Number(line.weight_kg) : null;
    const dubaiWeight = isNum(line.dubai_weight_kg) ? Number(line.dubai_weight_kg) : null;
    const byCbm = line.billing_unit === 'cbm';
    const priced = isNum(line.amount_usd);
    const place = cargoOrigin(line);
    const dates = (Array.isArray(line.dubai_received_dates) ? line.dubai_received_dates : []).filter(Boolean);
    const weightHtml = weight !== null ? ltrText(`${num(weight)} kg`)
      : dubaiWeight !== null ? `${ltrText(`${num(dubaiWeight)} kg`)} <small class="muted">(${esc(place)})</small>` : (byCbm ? '—' : '<span class="muted">چاوەڕێی کێشان</span>');
    const cbmHtml = isNum(line.cbm) ? ltrText(`${num(line.cbm, 3)} CBM`) : '<span class="muted">چاوەڕێی پێوان</span>';
    // Cartons scanned in at Erbil: "2 / 3 کارتۆن گەیشتووە".
    const cartons = line.cartons?.available !== false && Number(line.cartons?.expected) > 0 && Number(line.cartons?.labelled) > 0 ? line.cartons : null;
    const cartonHtml = cartons && line.stage !== 'dubai' && line.stage !== 'delivered'
      ? `<div class="cargo-cartons${cargoReceipt(line) === 'complete' ? ' is-complete' : ''}"><span>${icon('pin')}</span><p><strong>${ltrText(`${num(cartons.in_erbil, 0)} / ${num(cartons.expected, 0)}`)}</strong> کارتۆن گەیشتووەتە هەولێر${Number(cartons.in_erbil) < Number(cartons.expected) ? ` · ${ltrText(num(Number(cartons.expected) - Number(cartons.in_erbil), 0))} <span>چاوەڕێی پشکنین</span>` : ''}</p><i style="--done:${Math.floor(Math.min(100, Number(cartons.in_erbil) * 100 / Number(cartons.expected)))}%"></i></div>`
      : '';
    return `<article class="card cargo-line" data-cargo-line="${esc(line.id)}">
      <div class="receipt-head">
        <div><p class="eyebrow">جۆری کاڵا</p><strong translate="no" dir="auto">${esc(line.item_type || '—')}</strong></div>
        <span class="pill ${stage.tone}">${esc(stageLabel(stage, line))}</span>
      </div>
      ${line.local_delivery?`<div class="local-leg" translate="no">
        ${icon('truck')}<span>${esc(onwardLabel(localStage(line)))} · <bdi>${esc(line.local_delivery.carrier)}</bdi></span>
        <span>${ct('تراکی ناوخۆ','التتبع المحلي','Local tracking')} · ${ltrText(line.local_delivery.tracking)}</span>
      </div>`:''}
      <ol class="steps cargo-steps" aria-label="قۆناغی ${index + 1} لە ${CARGO_STAGES.length}">${CARGO_STAGES.map((step, i) => {
        const cls = i < index || (i === index && step.key === 'delivered') ? 'done' : i === index ? 'now' : '';
        return `<li class="${cls}"><span>${icon(cls === 'done' ? 'check' : step.icon)}</span>${esc(stageLabel(step, line))}</li>`;
      }).join('')}</ol>
      <dl class="facts">
        <div><dt>کارتۆن</dt><dd>${ltrText(num(Number(line.boxes || 0) + Number(line.shared_cartons || 0), 0))}</dd></div>
        ${line.packed_parcels ? `<div data-packed-count><dt>پارسێلی ئەم جۆرە لە ناو کارتۆن</dt><dd>${ltrText(num(line.packed_parcels, 0))}</dd></div>
          <div><dt>کارتۆنی داخراو</dt><dd>${ltrText(num(line.packed_cartons, 0))}${line.shared_cartons ? ' <small class="muted">هاوبەش لەگەڵ جۆرێکی تر</small>' : ''}</dd></div>` : ''}
        <div><dt>دانە</dt><dd>${Number(line.pieces) > 0 ? ltrText(num(line.pieces, 0)) : '—'}</dd></div>
        ${byCbm ? `<div><dt>قەبارە</dt><dd>${cbmHtml}</dd></div>` : ''}
        <div><dt>کێش</dt><dd>${weightHtml}</dd></div>
        <div><dt>${byCbm ? 'نرخی CBM' : 'نرخی کیلۆ'}</dt><dd>${isNum(line.rate_usd_per_kg) ? ltrText(`${usd(line.rate_usd_per_kg)} / ${byCbm ? 'CBM' : 'kg'}`) : '—'}</dd></div>
      </dl>
      ${priced ? `<div class="cargo-total">
        <div><span class="muted">کۆی نرخ</span><strong>${ltrText(usd(line.amount_usd))}</strong>${isNum(line.amount_iqd) ? `<small>${ltrText(iqd(line.amount_iqd))}</small>` : ''}</div>
        ${pill(line.payment_status || 'unpaid')}
      </div>` : `<p class="fine">${byCbm ? 'نرخ دوای پێوانی قەبارەی کاڵاکان (CBM) دیاری دەکرێت.' : 'نرخ دوای کێشانی کاڵاکان لە هەولێر دیاری دەکرێت.'}</p>`}
      ${cartonHtml}
      ${arrivalSlot('cargo',line)}
      <p class="fine">${dates.length ? `وەرگرتن لە ${esc(place)}: ${dates.slice(0, 6).map((day) => esc(fmtDate(day, false))).join('، ')}` : ''}${line.erbil_arrived_at ? `${dates.length ? ' · ' : ''}گەیشتنە هەولێر: ${esc(fmtDate(line.erbil_arrived_at))}` : ''}${line.delivered_at ? ` · گەیەنرا: ${esc(fmtDate(line.delivered_at))}` : ''}${line.delivered_at && line.delivery_receiver ? ` · وەرگر: ${esc(line.delivery_receiver)}` : ''}</p>
      ${cargoPhotos(line.dubai_photos, line.dubai_photo_count, `وێنەکانی ${place}`)}
      ${cargoPhotos(line.erbil_photos, line.erbil_photo_count, 'وێنەکانی هەولێر')}
      ${cargoPhotos(line.delivery_photos, line.delivery_photo_count, 'وێنەی گەیاندن')}
      ${journeyActions(line.id)}
      ${serviceActions('cargo',line.id)}
    </article>`;
  };
  // What the customer owes for cargo and the payments they made (cargo_account from customer-self).
  const renderCargoAccount = () => {
    const acc = data().cargo_account;
    const payments = Array.isArray(acc?.payments) ? acc.payments : [];
    const due = Number(acc?.due_usd) || 0;
    for (const box of [byId('cargoAccount'), byId('finCargo')]) {
      if (!box) continue;
      const opened = box.querySelector('details')?.open;
      box.hidden = state.accountBlocked || !acc || !(Number(acc.billed_usd) > 0 || payments.length || Number(acc.unpriced_lines) > 0);
      if (box.hidden) { box.innerHTML = ''; continue; }
      box.innerHTML = `<div class="cargo-account-head">
        <div><p class="eyebrow">${ft('cargo')}</p><strong class="${due > 0 ? 'is-due' : 'is-clear'}">${due ? `${ft(due > 0 ? 'balance' : 'credit')} ${ltrText(usd(Math.abs(due)))}` : ft('noDebt')}</strong></div>
        <dl class="facts">
          <div><dt>${ft('total')}</dt><dd>${ltrText(usd(acc.billed_usd))}</dd></div>
          <div><dt>${ft('paidTotal')}</dt><dd>${ltrText(usd(acc.paid_usd))}</dd></div>
          <div><dt>${ft('balance')}</dt><dd>${ltrText(usd(Math.max(0, due)))}</dd></div>
        </dl>
      </div>
      ${box.id === 'finCargo' ? `<p class="fine">${ft('cargoHint')}</p>` : ''}
      ${Number(acc.unpriced_lines) > 0 ? `<p class="fine">${ltrText(num(acc.unpriced_lines, 0))} ${ft('unpriced')}</p>` : ''}
      ${payments.length ? `<details class="cargo-payments" ${opened ? 'open' : ''}><summary>${ft('payments')} (${ltrText(num(payments.length, 0))})</summary><ul>${payments.map(payment => `<li><span>${esc(finDate(payment.received_on, false))}</span><strong>${ltrText(payment.currency === 'IQD' ? iqd(payment.amount) : usd(payment.amount))}</strong>${payment.currency === 'IQD' ? `<small>${ltrText(usd(payment.amount_usd))}</small>` : ''}<small>${esc(ft(payment.method) || ft('other'))}${payment.load_code ? ` · ${ft('load')} ${ltrText(payment.load_code)}` : ''}</small>${payment.id&&Number(payment.amount)>0?pdfControl('cargo_receipt',payment.id):''}</li>`).join('')}</ul></details>` : ''}`;
    }
  };
  function cargoTools(lines, total) {
    const filter = state.cargoFilter;
    const search = byId('cargoSearch');
    const active = lines.length > 0 && (filter !== 'all' || Boolean(search.value.trim()));
    byId('cargoTools').hidden = !lines.length;
    byId('cargoOverview').hidden = active;
    search.placeholder = ct('ژمارەی بار یان جۆری کاڵا','رقم الشحنة أو نوع البضاعة','Load number or product');
    search.setAttribute('aria-label',search.placeholder);
    for (const chip of $$('[data-cargo-filter]')) {
      const selected = chip.dataset.cargoFilter === filter;
      chip.classList.toggle('is-active',selected);
      chip.setAttribute('aria-pressed',String(selected));
      if (chip.dataset.cargoFilter === 'hold') {
        chip.hidden = !selected && !lines.some(row=>canChoose(row) && row.erbil_choice==='hold');
        chip.textContent = ct('هێڵدراو لە کۆگا','محفوظة في المستودع','On hold');
      }
    }
    const result = byId('cargoResult');
    result.hidden = !active;
    result.querySelector('span').textContent = active ? ct('بارە دۆزراوەکان','الشحنات المطابقة','Matching loads')+' · '+total : '';
    result.querySelector('button').textContent = ct('پیشاندانی هەمووی','عرض الكل','Show all');
  }
  function selectCargo(filter, clear=false) {
    closeJourney();
    state.cargoFilter = filter;
    if (clear) byId('cargoSearch').value = '';
    if (state.view==='cargo') renderCargo();
    else pendingLists.add('cargo');
  }
  const renderCargo = () => {
    pendingLists.delete('cargo');
    const lines = cargoLines();
    const count = (key) => lines.filter((line) => line.stage === key).length;
    byId('cargoKpis').innerHTML = [
      ['warehouse', '', 'وەرگیراو', count('dubai')],
      ['truck', 'teal', 'لە ڕێگا', count('shipped')],
      ['pin', 'amber', 'لە هەولێر', count('erbil')],
      ['check', 'blue', 'گەیەنرا', count('delivered')],
    ].map(([name, tone, label, value]) => `<div class="kpi"><span class="kpi-icon ${tone}">${icon(name)}</span><span class="kpi-label">${esc(label)}</span><strong>${ltrText(num(value, 0))}</strong></div>`).join('');
    const filter = state.cargoFilter;
    const query = searchCode(byId('cargoSearch').value);
    const shown = lines.filter(line=>filter==='all' || line.stage===filter ||
      (filter==='hold' && canChoose(line) && line.erbil_choice==='hold'));
    // Match the entire load before paging. Keep totals and the scope of a
    // delivery request intact, even when only one product matched.
    const groups = byLoad(shown).filter(group=>{
      if (!query) return true;
      const code = searchCode(group[0].load_code);
      if (code.includes(query) || ['بار','الشحنة','load'].some(prefix=>query.startsWith(prefix) && (prefix+code).startsWith(query))) return true;
      const matches = row=>[row.item_type,row.local_delivery?.tracking,row.local_delivery?.carrier].some(x=>x&&searchCode(x).includes(query));
      if (!group.some(matches)) return false;
      group.sort((a,b)=>Number(matches(b))-Number(matches(a)));
      return true;
    });
    cargoTools(lines, groups.length);
    if (!groups.length) {
      releaseList('cargoList');
      listDepth.delete('cargoList');
      byId('cargoList').innerHTML = query && lines.length
        ? empty('search',ct('هیچ بارێک نەدۆزرایەوە','لم نعثر على شحنات','No matching loads'),
          ct('ژمارە یان جۆری کاڵاکە بپشکنە، یان هەموو بارەکان پیشان بدە.','تحقق من الرقم أو نوع البضاعة أو اعرض كل الشحنات.','Check the number or product, or show all loads.'))
        : lines.length
        ? empty('box', 'هیچ کاڵایەک لەم قۆناغەدا نییە', 'پاڵاوتنێکی تر هەڵبژێرە.')
        : empty('truck', 'هێشتا هیچ کاڵایەک لە بار نییە', 'کاتێک کاڵاکەت لە کۆگای دوبەی، چین یان ئەمریکا وەردەگیرێت، وێنە و زانیارییەکانی لێرە دەردەکەون.');
      return;
    }
    const groupCard = (group, html) => {
      const first = group[0];
      const receipts = group.map(cargoReceipt);
      const checking = ['arrived','closed'].includes(first.load_status) && receipts.some(r=>r !== 'complete');
      const [statusText, tone] = checking ? [receiptLabel(receipts.some(r=>r !== 'pending') ? 'partial' : 'pending'), 'warn']
        : first.load_status === 'receiving' ? [`وەرگرتن لە ${cargoOrigin(first)}`, 'info'] : LOAD_STATUS[first.load_status] || [statusLabel(first.load_status), ''];
      const priced = group.filter((line) => isNum(line.amount_usd));
      const totalUsd = priced.reduce((sum, line) => sum + Number(line.amount_usd), 0);
      const totalIqd = priced.reduce((sum, line) => sum + (Number(line.amount_iqd) || 0), 0);
      const boxes = group.reduce((sum, line) => sum + (Number(line.boxes) || 0), 0);
      return `<section class="cargo-load">
        <header class="cargo-load-head">
          <div><h3>بار ${ltrText(first.load_code || '—')}</h3><small class="cargo-route">${esc(cargoRoute(first))}</small><small class="muted">${ltrText(num(group.length, 0))} جۆر · ${ltrText(num(boxes, 0))} کارتۆن${priced.length ? ` · کۆی نرخ ${ltrText(usd(totalUsd))} · ${ltrText(iqd(totalIqd))}` : ''}</small></div>
          <span class="pill ${tone}">${esc(statusText)}</span>
        </header>
        ${detailLink('load', first.load_id, ct('وردەکاریی تەواوی بار','تفاصيل الشحنة كاملة','Full load details'))}
        ${onwardAction(group)}
        <div class="receipt-list">${html}</div>
      </section>`;
    };
    const total = groups.reduce((sum,group)=>sum+group.length,0);
    pageList('cargoList', filter+'/'+query, total, 12, (list, start, end) => {
      let offset = 0;
      for (const group of groups) {
        if (offset >= end) break;
        const next = offset + group.length;
        if (start < next) {
          const rows = group.slice(Math.max(start - offset, 0), end - offset);
          const html = rows.map(cargoLineHtml).join('');
          // A load may cross a page boundary. Keep one header with its full totals.
          if (offset < start) list.lastElementChild.querySelector('.receipt-list').insertAdjacentHTML('beforeend', html);
          else list.insertAdjacentHTML('beforeend', groupCard(group, html));
        }
        offset = next;
      }
      care?.labels();
    });
  };

  /* Pre-alerts: tracking numbers the customer registers before the parcel reaches the
     warehouse (customer-self prealert_add / prealert_cancel). The origin scan matches
     the barcode to this list, so the parcel is booked to the customer without a GC label. */
  const PREALERT_MAX = 50;
  const PREALERT_RESULT = {
    added: ['ok', 'تۆمارکرا'],
    exists: ['info', 'پێشتر تۆمارت کردبوو'],
    received: ['ok', 'کاڵاکەی گەیشتووە'],
    taken: ['danger', 'بۆ هەژمارێکی تر تۆمارکراوە — پەیوەندی بە ستاف بکە'],
    invalid: ['danger', 'ژمارەکە دروست نییە'],
  };
  const prealerts = () => (Array.isArray(data().prealerts) ? data().prealerts : []);
  // The same split as the server: one number per line, or separated by commas.
  const prealertInput = (value) => [...new Set(String(value || '').split(/[\r\n,;،]+/)
    .map((part) => part.normalize('NFKC').replace(/\s+/g, '').toUpperCase()).filter(Boolean))];
  const prealertRow = (row) => {
    const waiting = row.status === 'waiting';
    const boxes = Number(row.expected_boxes) > 0 ? ` · ${num(row.expected_boxes, 0)} کارتۆن` : '';
    const search = [row.tracking_number, row.description, CARGO_ORIGIN[row.origin], row.load_code].join(' ').toLowerCase();
    return `<li class="prealert-row${waiting ? '' : ' is-received'}" data-pre-row data-search="${esc(search)}">
      <div class="prealert-main">
        <strong class="mono">${ltrText(row.tracking_number)}</strong>
        <small class="muted">${esc(CARGO_ORIGIN[row.origin] || CARGO_ORIGIN.dubai)}${row.description ? ` · <bdi translate="no">${esc(row.description)}</bdi>` : ''}${esc(boxes)}${row.added_by === 'staff' ? ' · ستاف تۆماری کرد' : ''}</small>
      </div>
      ${waiting
        ? `<span class="pill warn">چاوەڕوانی گەیشتن</span><small class="muted">${esc(fmtDate(row.created_at, false))}</small><button type="button" class="btn danger-ghost sm" data-prealert-cancel="${esc(row.id)}">لابردن</button>`
        : `<span class="pill ok">گەیشت${row.load_code ? ` · بار ${esc(row.load_code)}` : ''}</span><small class="muted">${esc(fmtDate(row.received_at, false))}</small>`}
    </li>`;
  };
  const renderPrealerts = () => {
    const card = byId('prealertCard');
    const strip = byId('prealertStrip');
    if (state.accountBlocked) { card.hidden = true; strip.hidden = true; return; }
    card.hidden = false;
    const rows = prealerts();
    const waiting = rows.filter((row) => row.status === 'waiting');
    const received = rows.filter((row) => row.status === 'received');
    const count = byId('prealertCount');
    count.hidden = !waiting.length;
    count.textContent = `${num(waiting.length, 0)} چاوەڕوان`;
    strip.hidden = !waiting.length;
    strip.innerHTML = `${icon('pin')}<span><strong>${ltrText(num(waiting.length, 0))}</strong> ژمارەی تراکینگت چاوەڕوانی گەیشتنە بە کۆگا. بۆ بینین و زیادکردن دابگرە.</span>`;
    // Start the form on the warehouse the customer uses most recently.
    const origin = byId('preOrigin');
    if (!origin.dataset.dirty) {
      const last = rows[0]?.origin || cargoLines()[0]?.origin;
      if (CARGO_ORIGIN[last]) origin.value = last;
    }
    const list = byId('prealertList');
    if (!rows.length) {
      list.innerHTML = '<p class="fine">هێشتا هیچ ژمارەیەکت تۆمار نەکردووە. کاتێک شتێک دەکڕیت، ژمارەی تراکینگەکەی لێرە بنووسە.</p>';
      return;
    }
    const term = (byId('preSearch')?.value || '').trim();
    list.innerHTML = `${rows.length > 6 ? `<label class="search"><svg><use href="#i-search"/></svg><input id="preSearch" type="search" placeholder="گەڕان بە ژمارەی تراکینگ یان کاڵا" aria-label="گەڕان لە تراکینگەکان" value="${esc(term)}"></label>` : ''}
      ${waiting.length ? `<h4 class="prealert-title">چاوەڕوانی گەیشتن (${ltrText(num(waiting.length, 0))})</h4><ul class="prealert-rows">${waiting.map(prealertRow).join('')}</ul>` : ''}
      ${received.length ? `<details class="prealert-received"${waiting.length ? '' : ' open'}><summary>گەیشتووەکان (${ltrText(num(received.length, 0))})</summary><ul class="prealert-rows">${received.map(prealertRow).join('')}</ul></details>` : ''}
      <p class="fine" id="preNoMatch" hidden>هیچ ژمارەیەک نەدۆزرایەوە.</p>`;
    if (term) filterPrealerts(term);
  };
  const filterPrealerts = (value) => {
    const term = String(value || '').trim().toLowerCase();
    let shown = 0;
    $$('[data-pre-row]').forEach((row) => {
      const hit = !term || row.dataset.search.includes(term);
      row.hidden = !hit;
      if (hit) shown += 1;
    });
    if (term) { const received = document.querySelector('.prealert-received'); if (received) received.open = true; }
    const none = byId('preNoMatch');
    if (none) none.hidden = shown > 0;
  };
  const countPrealertInput = () => {
    const total = prealertInput(byId('preNums').value).length;
    const node = byId('preNumsCount');
    node.textContent = total ? `(${num(total, 0)} ژمارە${total > PREALERT_MAX ? ` — زۆرترین ${PREALERT_MAX}` : ''})` : '(هەر دێڕێک یەک ژمارە، تا 50)';
    node.classList.toggle('is-over', total > PREALERT_MAX);
  };
  const openPrealertForm = () => {
    const box = byId('prealertAdd');
    box.open = true;
    window.setTimeout(() => {
      box.scrollIntoView({ block: 'start', behavior: 'smooth' });
      byId('preNums').focus({ preventScroll: true });
    }, 60);
  };
  const onPrealertAdd = async (event) => {
    event.preventDefault();
    const msg = byId('preMsg');
    const result = byId('preResult');
    const button = byId('preSubmit');
    const numbers = prealertInput(byId('preNums').value);
    result.hidden = true;
    if (!numbers.length) { setMsg(msg, 'لانیکەم یەک ژمارەی تراکینگ بنووسە.', 'error'); byId('preNums').focus(); return; }
    if (numbers.length > PREALERT_MAX) { setMsg(msg, `لە یەک جاردا زۆرترین ${PREALERT_MAX} ژمارە بنووسە.`, 'error'); return; }
    const boxesText = byId('preBoxes').value.trim();
    const boxes = boxesText ? Number(boxesText) : null;
    if (boxes !== null && (!Number.isInteger(boxes) || boxes < 1 || boxes > 9999)) { setMsg(msg, 'ژمارەی کارتۆن دەبێت 1 تا 9999 بێت.', 'error'); byId('preBoxes').focus(); return; }
    setMsg(msg, '');
    busy(button, true);
    try {
      const reply = await customerApi('prealert_add', {
        tracking_numbers: numbers,
        origin: byId('preOrigin').value,
        description: byId('preDesc').value.trim() || null,
        expected_boxes: boxes,
      });
      if (Array.isArray(reply.prealerts)) state.data.prealerts = reply.prealerts;
      const rows = Array.isArray(reply.results) ? reply.results : [];
      const summary = reply.summary || {};
      const problems = rows.filter((row) => row.result !== 'added');
      const added = Number(summary.added) || 0;
      setMsg(msg, added ? `${num(added, 0)} ژمارە تۆمارکرا. کاتێک دەگاتە کۆگا ئاگادارت دەکەینەوە.` : 'هیچ ژمارەیەکی نوێ تۆمار نەکرا.', added ? 'success' : 'error');
      result.innerHTML = problems.length ? `<ul>${problems.map((row) => {
        const [tone, label] = PREALERT_RESULT[row.result] || PREALERT_RESULT.invalid;
        return `<li><strong class="mono">${ltrText(row.tracking_number)}</strong><span class="pill ${tone}">${esc(label)}</span></li>`;
      }).join('')}</ul>` : '';
      result.hidden = !problems.length;
      // Keep only the numbers that can still be fixed, so a typo is easy to correct.
      byId('preNums').value = rows.filter((row) => row.result === 'invalid').map((row) => row.tracking_number).join('\n');
      if (!byId('preNums').value) { byId('preDesc').value = ''; byId('preBoxes').value = ''; }
      countPrealertInput();
      renderPrealerts();
      if (added) toast(`${num(added, 0)} ژمارەی تراکینگ تۆمارکرا.`, 'success');
    } catch (error) {
      setMsg(msg, error.message || 'تۆمارکردن سەرکەوتوو نەبوو.', 'error');
    } finally {
      busy(button, false);
    }
  };
  const cancelPrealert = async (button) => {
    const row = prealerts().find((item) => String(item.id) === button.dataset.prealertCancel);
    if (!window.confirm(uiText(`ژمارەی ${row?.tracking_number || ''} لە لیستەکە لادەبرێت. دڵنیایت؟`))) return;
    busy(button, true);
    try {
      const reply = await customerApi('prealert_cancel', { id: button.dataset.prealertCancel });
      if (Array.isArray(reply.prealerts)) state.data.prealerts = reply.prealerts;
      else state.data.prealerts = prealerts().filter((item) => String(item.id) !== button.dataset.prealertCancel);
      renderPrealerts();
      toast('ژمارەکە لابرا.', 'success');
    } catch (error) {
      busy(button, false);
      toast(error.message, 'error');
      if (error.status === 409) load({fresh:true}).catch(() => {});
    }
  };

  /* A goods line as an entry of "بارەکانم": in a few words, where it is now. */
  const daysSince = (value) => { const t = stamp(value); return t ? Math.max(0, Math.floor((Date.now() - t) / 86400000)) : null; };
  const cargoReceivedOn = (line) => (Array.isArray(line.dubai_received_dates) ? line.dubai_received_dates : []).filter(Boolean).sort().pop() || null;
  const cargoLastAt = (line) => line.delivered_at || line.erbil_arrived_at || (line.stage !== 'dubai' && line.shipped_at) || cargoReceivedOn(line) || line.updated_at || line.created_at;
  // place is plain text; note is HTML whose numbers read as on the rest of the card.
  const cargoWhere = (line) => {
    const origin = cargoOrigin(line);
    if (line.local_delivery&&line.stage==='erbil')return {
      icon:'truck',tone:localStage(line)==='returned'?'warn':'brand',place:onwardLabel(localStage(line)),
      note:esc(line.local_delivery.carrier)+' · '+ltrText(line.local_delivery.tracking)
    };
    const n = (value) => ltrText(num(value, 0));
    if (line.stage === 'delivered') {
      return { icon: 'check', tone: 'ok', place: 'گەیەنرا',
        note: [line.delivered_at ? esc(fmtDate(line.delivered_at)) : '', line.delivery_receiver ? `وەرگر: ${esc(line.delivery_receiver)}` : ''].filter(Boolean).join(' · ') };
    }
    if (line.stage === 'erbil') {
      const receipt = cargoReceipt(line), cartons = line.cartons;
      const measuring = line.billing_unit === 'cbm' ? !(Number(line.cbm)>0) : !(Number(line.weight_kg)>0);
      const ready = receipt === 'complete' && line.erbil_arrived_at && !measuring;
      const arrived = line.erbil_arrived_at ? `گەیشت ${esc(fmtDate(line.erbil_arrived_at, false))} · ` : '';
      const note = receipt === 'partial'
        ? `${n(cartons.in_erbil)} / ${n(cartons.expected)} <span>کارتۆن گەیشتووەتە هەولێر</span> · ${n(cartons.expected-cartons.in_erbil)} <span>چاوەڕێی پشکنین</span>`
        : receipt === 'pending' ? 'چاوەڕێی پشکنینی کارتۆنەکان'
        : ready ? `${arrived}ئامادەیە بۆ گەیاندن` : 'چاوەڕێی تەواوکردنی پشکنینی کۆگا';
      return { icon: 'pin', tone: 'warn', place: receipt === 'complete' ? 'لە کۆگای هەولێر' : receiptLabel(receipt), note };
    }
    if (line.stage === 'shipped') {
      if (['arrived', 'closed'].includes(line.load_status)) return { icon: 'pin', tone: 'brand', place: receiptLabel('pending'), note: 'چاوەڕێی دابەزاندن و کێشانە' };
      const days = daysSince(line.shipped_at);
      return { icon: 'truck', tone: 'brand', place: `لە ڕێگایە: ${origin} ← هەولێر`,
        note: line.shipped_at ? `بارکرا ${esc(fmtDate(line.shipped_at, false))}${days ? ` · ${n(days)} ڕۆژە لە ڕێگایە` : ''}` : 'بارکرا' };
    }
    const received = cargoReceivedOn(line);
    return { icon: 'warehouse', tone: 'info', place: `لە کۆگای ${origin}`,
      note: `${received ? `وەرگیرا ${esc(fmtDate(received, false))} · ` : ''}چاوەڕێی بارکردنە بۆ هەولێر` };
  };
  const plain = (html) => String(html || '').replace(/<[^>]*>/g, '');
  const cargoProgress = (line) => {
    const stage = cargoStage(line);
    const index = CARGO_STAGES.indexOf(stage);
    return `<span class="progress p4" aria-label="قۆناغی ${index + 1} لە ${CARGO_STAGES.length}">${CARGO_STAGES.map((step, i) => `<i class="${i < index || (i === index && step.key === 'delivered') ? 'done' : i === index ? 'now' : ''}"></i>`).join('')}</span>`;
  };
  const cargoGoods = (line) => `${line.item_type ? ltrText(line.item_type) : 'کاڵا'} · ${ltrText(num(line.boxes, 0))} کارتۆن${Number(line.pieces) > 0 ? ` · ${ltrText(num(line.pieces, 0))} دانە` : ''}`;
  const cargoCard = (line) => {
    const stage = cargoStage(line);
    const where = cargoWhere(line);
    const [, modeName] = CARGO_MODE[line.mode] || CARGO_MODE.land;
    return `<button type="button" class="ship ship-goods" data-cargo-open="${esc(line.id)}">
      <span class="ship-mode">${icon(modeIcon(line.mode || 'land'))}</span>
      <span class="ship-main">
        <span class="ship-top"><span class="ship-id">بار ${ltrText(line.load_code || '—')}</span><span class="pill ${stage.tone}">${esc(stageLabel(stage, line))}</span></span>
        <span class="ship-route"><span>${esc(cargoOrigin(line))}</span>${icon('arrow')}<span>هەولێر</span><small>${esc(modeName)}</small></span>
        ${cargoProgress(line)}
        ${arrivalSlot('cargo',line)}
        <span class="ship-cargo">${cargoGoods(line)}</span>
        <span class="ship-where tone-${where.tone}">${icon(where.icon)}<span><strong>${esc(where.place)}</strong>${where.note ? `<small>${where.note}</small>` : ''}</span></span>
      </span>
      <span class="ship-side"><span class="ship-more">${icon('eye')} وردەکاری و وێنە</span></span>
    </button>`;
  };
  const cargoMini = (line) => {
    const stage = cargoStage(line);
    const where = cargoWhere(line);
    return `<button type="button" class="mini-ship" data-cargo-open="${esc(line.id)}">
      <span class="row"><strong>بار ${ltrText(line.load_code || '—')} · ${ltrText(line.item_type || '—')}</strong><span class="pill ${stage.tone}">${esc(stageLabel(stage, line))}</span></span>
      <span class="ship-route">${icon(modeIcon(line.mode || 'land'))}<span>${esc(cargoOrigin(line))}</span>${icon('arrow')}<span>هەولێر</span></span>
      ${cargoProgress(line)}
      ${arrivalSlot('cargo',line)}
      <small class="ship-where tone-${where.tone}">${icon(where.icon)}<span><strong>${esc(where.place)}</strong>${where.note ? `<small>${where.note}</small>` : ''}</span></small>
    </button>`;
  };

  const renderQuotes = () => {
    const quotes = data().quotes || [];
    byId('quoteList').innerHTML = quotes.length ? quotes.map((quote) => {
      const canAccept = quote.status === 'quoted' && quote.valid_until && new Date(quote.valid_until) > new Date();
      const measure = quote.transport_mode === 'sea' ? `${num(quote.volume_cbm, 3)} CBM` : `${num(quote.weight_kg)} kg`;
      return `<div class="row-item">
        <div class="row"><strong>${esc(place(quote.origin_key))} ← ${esc(place(quote.dest_key))}</strong>${pill(quote.status)}</div>
        <div class="meta"><span>${esc(modeLabel(quote.transport_mode))}</span><span dir="ltr">${esc(measure)}</span><span>${esc(fmtDate(quote.created_at))}</span></div>
        <div class="row"><span>${quote.quoted_amount == null ? '<span class="muted">لە پێداچوونەوەدایە</span>' : `<strong dir="ltr">${esc(money(quote.quoted_amount, quote.currency))}</strong>`}</span>${quote.valid_until ? `<small class="muted">کاریگەرە تا ${esc(fmtDate(quote.valid_until, false))}</small>` : ''}</div>
        ${canAccept ? `<div class="actions"><button type="button" class="btn primary sm" data-accept-quote="${esc(quote.id)}">${icon('check')}پەسەندکردنی نرخ</button></div>` : ''}
      </div>`;
    }).join('') : empty('file', 'هیچ داواکارییەک نییە', 'داواکاری یەکەمت لە فۆرمی سەرەوە بنێرە.');
  };

  // The site choice is local. Only an explicit profile save updates the account.
  // Older per-customer preferences are still read on first use.
  const FIN_WORDS = {
    doc_statement: ['کشفی تەواوی هەژمار','كشف الحساب الكامل','Full account statement'],
    doc_invoice: ['پسووڵە','فاتورة','Invoice'],
    doc_receipt: ['وەسڵی پارەدان','إيصال دفع','Payment receipt'],
    doc_cargo_receipt: ['وەسڵی کارگۆ','إيصال دفع الشحن','Cargo payment receipt'],
    doc_wait: ['فایلی PDF ئامادە دەکرێت…','جارٍ إعداد ملف PDF…','Preparing PDF…'],
    doc_save: ['داگرتنی PDF','تنزيل ملف PDF','Download PDF'],
    doc_retry: ['فایلی PDF ئامادە نەبوو. پەڕەکە نوێ بکەرەوە و دووبارە هەوڵ بدەرەوە.','تعذر إعداد ملف PDF. حدّث الصفحة وحاول مرة أخرى.','Could not create the PDF. Refresh the page and try again.'],
    doc_page: ['لاپەڕە','الصفحة','Page'],
    doc_time: ['کاتی هەولێر','توقيت أربيل','Erbil time'],
    doc_currency: ['جۆری دراو','العملة','Currency'],
    doc_status: ['دۆخ','الحالة','Status'],
    doc_quantity: ['بڕ','الكمية','Quantity'],
    doc_unit: ['نرخی یەکە','سعر الوحدة','Unit price'],
    doc_received: ['بڕی وەرگیراو','المبلغ المستلم','Amount received'],
    doc_amount: ['بڕی پارە','المبلغ','Amount'],
    doc_usd: ['بەرامبەر بە دۆلار','المعادل بالدولار','USD equivalent'],
    doc_reference: ['ژمارەی بەڵگە','المرجع','Reference'],
    doc_fx: ['نرخی ئاڵوگۆڕ','سعر الصرف','Exchange rate'],
    doc_bill: ['بە ناوی','باسم','Billed to'],
    doc_cargo_paid: ['پارەدانەکانی کارگۆ','مدفوعات الشحن','Cargo payments'],
    doc_receipt_info: ['ئەم وەسڵە تەنها بڕی وەرگیراو لەو بەروارەدا پشتڕاست دەکاتەوە. بۆ باڵانسی ئێستا کشفی هەژمار ببینە.','يثبت هذا الإيصال المبلغ المستلم في التاريخ المذكور. للاطلاع على الرصيد الحالي راجع كشف الحساب.','This receipt records the amount received on the date shown. See your account statement for the current balance.'],
    doc_summary_info: ['لیستی پارەدان و جووڵەکان بۆ وردەکارییە و دووبارە لە کۆی هەژمار هەژمار ناکرێت.','تُعرض المدفوعات والحركات للتفصيل ولا تُحتسب مرة أخرى ضمن الإجماليات.','Payments and account activity are listed for reference and are counted only once.'],
    finance: ['دارایی', 'المالية', 'Finance'],
    subtitle: ['پسووڵە، پارەدان و جووڵەی هەژمار', 'الفواتير والمدفوعات وحركة الحساب', 'Invoices, payments and account activity'],
    scope: ['کۆی پسووڵە نوێکان، جگە لە ڕەشنووس و هەڵوەشاوەکان', 'إجمالي الفواتير الأخيرة باستثناء المسودات والملغاة', 'Recent invoice totals exclude drafts and voids'],
    billed: ['کۆی پسووڵەکان', 'إجمالي الفواتير', 'Total invoiced'],
    paidTotal: ['پارەی دراو', 'المبلغ المدفوع', 'Amount paid'],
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
    search: ['ژمارەی پسووڵە یان وەسڵ', 'رقم الفاتورة أو الإيصال', 'Invoice or receipt number'],
    filter: ['دۆخی پسووڵە', 'حالة الفاتورة', 'Invoice status'],
    all: ['هەموو پسووڵەکان', 'كل الفواتير', 'All invoices'],
    outstanding: ['پارەی ماوە', 'مستحقة الدفع', 'Outstanding'],
    inactive: ['ڕەشنووس و هەڵوەشاوە', 'مسودة أو ملغاة', 'Drafts and voids'],
    noMatch: ['پسووڵەیەک نەدۆزرایەوە', 'لا توجد فواتير مطابقة', 'No matching invoices'],
    clear: ['پاککردنەوەی گەڕان و فلتەر', 'مسح البحث والتصفية', 'Clear search and filter'],
    print: ['چاپکردن', 'طباعة', 'Print'],
    close: ['داخستن', 'إغلاق', 'Close'],
    more: ['زیاتر ببینە', 'عرض المزيد', 'Show more'],
    pay: ['پارەدان', 'دفع', 'Pay'],
    payFor: ['پارەدان بۆ', 'دفع الفاتورة', 'Pay invoice'],
    payTitle: ['پارەدانی پسووڵە', 'دفع الفاتورة', 'Pay invoice'],
    payMethod: ['شێوازی پارەدان', 'طريقة الدفع', 'Payment method'],
    payAmount: ['بڕی پارەدان', 'مبلغ الدفع', 'Payment amount'],
    payStart: ['دروستکردنی پارەدان', 'بدء الدفع', 'Start payment'],
    payRule: ['پارەدانی ئۆنلاین بە QiCard و FIB تەنها بۆ پسووڵەکانی دیناری عێراقی بەردەستە.', 'الدفع الإلكتروني عبر QiCard وFIB متاح فقط للفواتير بالدينار العراقي.', 'Online payments via QiCard and FIB are available only for invoices in Iraqi dinars.'],
    payCode: ['کۆدی پارەدان', 'رمز الدفع', 'Payment code'],
    payQr: ['کۆدی QR بۆ پارەدان', 'رمز QR للدفع', 'Payment QR code'],
    payOpen: ['کردنەوەی پەڕەی پارەدان', 'فتح صفحة الدفع', 'Open payment page'],
    refresh: ['نوێکردنەوەی دۆخ', 'تحديث الحالة', 'Refresh status'],
    cancel: ['هەڵوەشاندنەوە', 'إلغاء', 'Cancel'],
    cancelAsk: ['دڵنیایت لە هەڵوەشاندنەوەی ئەم پارەدانە؟', 'هل تريد إلغاء عملية الدفع هذه؟', 'Cancel this payment?'],
    success: ['پارەدان سەرکەوتوو بوو.', 'تم الدفع بنجاح.', 'Payment successful.'],
    settled: ['ئەم پسووڵەیە پێشتر بە تەواوی دراوە.', 'تم سداد هذه الفاتورة بالكامل.', 'This invoice is already paid in full.'],
    notPayable: ['ئەم پسووڵەیە بۆ پارەدان بەردەست نییە.', 'هذه الفاتورة غير متاحة للدفع.', 'This invoice is unavailable for payment.'],
    payLinkExpired: ['کاتی ئەم کۆدە بەسەرچووە. پێش هەوڵدانەوە دۆخی پارەدانەکە نوێ بکەرەوە.', 'انتهت صلاحية الرمز. حدّث حالة الدفع قبل إعادة المحاولة.', 'This code expired. Refresh the payment status before trying again.'],
    payOffline: ['پارەدانی ئۆنلاین ئێستا بەردەست نییە.', 'الدفع الإلكتروني غير متاح حالياً.', 'Online payment is currently unavailable.'],
    recheckInvoice: ['دووبارە پسووڵەکە بپشکنە', 'أعد التحقق من الفاتورة', 'Check invoice again'],
    support: ['پەیوەندی بە ستاف بکە', 'تواصل مع فريقنا', 'Contact our team'],
    payError: ['پارەدان پشتڕاست نەکرایەوە. پێش هەوڵدانەوە دۆخی پارەدانەکە بپشکنە.', 'تعذّر تأكيد الدفع. تحقق من حالة الدفع قبل المحاولة مجدداً.', 'Payment could not be confirmed. Check the payment status before retrying.'],
    statusError: ['دۆخی پارەدان نوێ نەبووەوە. دووبارە دۆخەکە بپشکنە.', 'تعذّر تحديث حالة الدفع. تحقق منها مجدداً.', 'Payment status could not be updated. Check again.'],
    amountError: ['بڕێک لە سەرووی سفر تا بڕی ماوە بنووسە، بە زۆرترین دوو ژمارە دوای کۆما.', 'أدخل مبلغاً أكبر من صفر ولا يتجاوز المتبقي، بمنزلتين عشريتين على الأكثر.', 'Enter an amount above zero and up to the balance due, with at most two decimal places.'],
    unavailable: ['زانیاریی دارایی بەردەست نییە', 'البيانات المالية غير متاحة', 'Finance details unavailable'],
    blocked: ['تا هەژماری GC پەیوەست و چالاک نەکرێت، پسووڵە و باڵانسەکان نیشان نادرێن.', 'تظهر الفواتير والأرصدة بعد ربط حساب GC وتفعيله.', 'Invoices and balances will appear once your GC account is linked and active.'],
    noInvoices: ['هیچ پسووڵەیەک نییە', 'لا توجد فواتير', 'No invoices'],
    invoiceHint: ['کاتێک پسووڵەیەک بۆ هەژمارەکەت دەردەچێت، لێرە دەبینرێت.', 'ستظهر فواتير حسابك هنا عند إصدارها.', 'New invoices will appear here when issued.'],
    noPayments: ['هیچ پارەدانێک نییە', 'لا توجد مدفوعات', 'No payments'],
    paymentHint: ['پارەدانەکانت لێرە تۆمار دەکرێن.', 'ستظهر مدفوعاتك هنا.', 'Your payments will appear here.'],
    noMoves: ['هیچ جووڵەیەک نییە', 'لا توجد حركات', 'No account activity'],
    moveHint: ['قەرز و پارەدانی هەژمارەکەت لێرە دەردەکەون.', 'ستظهر حركات حسابك هنا.', 'Your charges and payments will appear here.'],
    cash: ['نەقد', 'نقداً', 'Cash'],
    transfer: ['حەواڵە', 'تحويل', 'Transfer'],
    card: ['کارت', 'بطاقة', 'Card'],
    other: ['شێوازی تر', 'طريقة أخرى', 'Other'],
    manual: ['دەستی', 'يدوي', 'Manual'],
    customer_charge: ['قەرزی هەژمار', 'مبلغ مستحق', 'Account charge'],
    customer_payment: ['پارەدان', 'دفعة', 'Payment'],
    refund: ['گەڕاندنەوە', 'استرداد', 'Refund'],
    adjustment: ['ڕێکخستن', 'تسوية', 'Adjustment'],
    charge: ['خەرجی بار', 'تكلفة الشحن', 'Shipment charge'],
    transaction: ['مامەڵە', 'حركة', 'Transaction'],
    pending: ['چاوەڕوان', 'قيد الانتظار', 'Pending'],
    created: ['تۆمارکرا', 'تم التسجيل', 'Created'],
    issued: ['دەرچووە', 'صادرة', 'Issued'],
    paid: ['دراوە', 'مدفوعة', 'Paid'],
    partially_paid: ['بەشێکی دراوە', 'مدفوعة جزئياً', 'Partially paid'],
    unpaid: ['نەدراوە', 'غير مدفوعة', 'Unpaid'],
    overdue: ['دواکەوتووە', 'متأخرة', 'Overdue'],
    void: ['هەڵوەشاوە', 'ملغاة', 'Void'],
    draft: ['ڕەشنووس', 'مسودة', 'Draft'],
    processing: ['لە پرۆسەدایە', 'قيد المعالجة', 'Processing'],
    succeeded: ['سەرکەوتوو', 'ناجحة', 'Successful'],
    failed: ['سەرنەکەوت', 'فشلت', 'Failed'],
    cancelled: ['هەڵوەشێنراوە', 'أُلغيت', 'Cancelled'],
    expired: ['بەسەرچوو', 'منتهية الصلاحية', 'Expired'],
    refunded: ['گەڕێنراوەتەوە', 'مستردّة', 'Refunded'],
    unconfirmed: ['پشتڕاست نەکراوەتەوە', 'غير مؤكدة', 'Unconfirmed'],
    loadError: ['زانیارییەکان بار نەبوون. دووبارە هەوڵ بدەوە.', 'تعذّر تحميل البيانات. حاول مجدداً.', 'Could not load the data. Try again.'],
    retry: ['دووبارە هەوڵ بدەوە', 'إعادة المحاولة', 'Retry'],
    cargo: ['هەژماری کارگۆ', 'حساب الشحن', 'Cargo account'],
    unpriced: ['جۆری کاڵا هێشتا نرخی بۆ دانەنراوە و لە کۆی گشتیدا نییە.', 'من بنود الشحن لم تُسعّر بعد وليست ضمن الإجمالي.', 'cargo items are awaiting pricing and excluded from the total.'],
    credit: ['باڵانسی زیادە', 'رصيد دائن', 'Credit balance'],
    noDebt: ['قەرزت نییە', 'لا يوجد رصيد مستحق', 'Nothing due'],
    load: ['بار', 'شحنة', 'Load'],
    cargoHint: ['هەژماری کارگۆ جیا نیشان دەدرێت و بە کۆی پسووڵەکان زیاد ناکرێت.', 'يُعرض حساب الشحن منفصلاً ولا يُضاف إلى إجمالي الفواتير.', 'The cargo account is shown separately and is excluded from invoice totals.'],
    online: ['پارەدانی ئۆنلاین', 'الدفع الإلكتروني', 'Pay online'],
    offlineHint: ['بۆ پارەدانی ئەم پسووڵەیە پەیوەندی بە ستاف بکە', 'للدفع تواصل مع فريقنا', 'Contact our team to pay'],
    showDetails: ['بینینی پسووڵە', 'عرض الفاتورة', 'View invoice'],
    payType: ['جۆری پارەدان', 'نوع الدفع', 'Payment type'],
    reversal: ['گەڕاندنەوە', 'عكس القيد', 'Reversal'],
    payment: ['پارەدان', 'دفعة', 'Payment'],
    settledStatus: ['یەکلاییکراوەتەوە', 'تمت التسوية', 'Settled'],
    completed: ['تەواو', 'مكتملة', 'Completed'],
    reversed: ['گەڕێنراوەتەوە', 'معكوسة', 'Reversed'],
  };
  const FIN_LANGS = ['ckb', 'ar', 'en'];
  let financeLang = 'ckb', legacyFinanceLanguage = '', moveLimit = 20, detailId = null;
  // A pre-existing finance preference is only a fallback for profiles without a language.
  const legacyFinancePref = () => `gc-portal-finance-language:${state.workspace?.userId}`;
  const ft = key => Object.hasOwn(FIN_WORDS, key) ? FIN_WORDS[key][FIN_LANGS.indexOf(financeLang)] : '';
  const finDir = () => financeLang === 'en' ? 'ltr' : 'rtl';
  const finDateFormats = new Map();
  const finDate = (value, time = true) => {
    if (financeLang === 'ckb') return fmtDate(value, time);
    const date = new Date(value);
    if (!value || Number.isNaN(date.getTime())) return '—';
    const key = financeLang + time;
    if (!finDateFormats.has(key)) finDateFormats.set(key, new Intl.DateTimeFormat(financeLang === 'ar' ? 'ar-IQ' : 'en-GB', {
      calendar: 'gregory', numberingSystem: 'latn', timeZone: 'Asia/Baghdad', day: 'numeric', month: 'short', year: 'numeric',
      ...(time ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : {}),
    }));
    return finDateFormats.get(key).format(date);
  };
  const setFinHeading = () => {
    const fin = state.view === 'finance';
    const [title, sub] = fin ? [ft('finance'), ft('subtitle')] : VIEWS[state.view];
    for (const [id, value] of [['viewTitle', title], ['viewSubtitle', sub]]) {
      const node = byId(id);
      node.textContent = value;
      node.lang = fin ? financeLang : document.documentElement.lang;
      node.dir = fin ? finDir() : document.documentElement.dir;
    }
    document.title = `${title} — Globall Cloud`;
  };
  const localizeFinance = () => {
    const preferred = data().profile?.preferred_language;
    financeLang = window.GCLocale?.lang || (FIN_LANGS.includes(preferred) ? preferred : legacyFinanceLanguage || 'ckb');
    for (const node of $$('[data-view="finance"], #payDialog, #finDetail, #cargoAccount, [data-nav="finance"] span, [href="#finance"] .kpi-label')) {
      node.lang = financeLang;
      node.dir = finDir();
    }
    $$('[data-nav="finance"] span').forEach(node => { node.textContent = ft('finance'); });
    $$('[href="#finance"] .kpi-label').forEach(node => { node.textContent = ft('balance'); });
    $$('[data-fin-text]').forEach(node => { node.textContent = ft(node.dataset.finText); });
    $$('#payDialog button[value="close"], #finDetail button[value="close"]').forEach(node => node.setAttribute('aria-label', ft('close')));
    if (state.view === 'finance') setFinHeading();
  };
  const invoiceStatus = item => String(item.status || '').trim().toLowerCase();
  const isBillable = item => ['issued', 'partially_paid', 'partial', 'unpaid', 'overdue', 'paid'].includes(invoiceStatus(item));
  const cents = value => Math.round(Number(value || 0) * 100);
  const invoiceDue = item => !isBillable(item) || invoiceStatus(item) === 'paid' ? 0
    : Math.max(0, cents(item.total) - cents(item.paid_total)) / 100;
  // QiCard and FIB accept IQD only. The checkout service re-reads the invoice
  // and verifies ownership and the amount before a session can be opened.
  const payableOnline = item => invoiceDue(item) > 0 && String(item.currency).toUpperCase() === 'IQD' && item.online_payment_available !== false;
  const invoiceTotals = rows => {
    const billed = {}, paid = {}, due = {};
    for (const row of rows) {
      if (!isBillable(row)) continue;
      const c = String(row.currency || 'USD').toUpperCase();
      for (const [group, value] of [[billed, row.total], [paid, row.paid_total], [due, invoiceDue(row)]]) {
        group[c] = (cents(group[c]) + cents(value)) / 100;
      }
    }
    return { billed, paid, due };
  };
  const finPill = status => {
    const raw = String(status || '').toLowerCase();
    const key = ({ partial: 'partially_paid', canceled: 'cancelled', voided: 'void', settled: 'settledStatus' })[raw] || raw;
    const tone = key === 'void' ? 'danger' : statusInfo(key)[1];
    return `<span class="pill ${esc(tone || '')}">${esc(ft(key) || ft('unconfirmed'))}</span>`;
  };
  const payWay = item => {
    const provider = String(item.provider || '').toLowerCase();
    const method = String(item.method || '').toLowerCase();
    const name = provider === 'qicard' ? 'QiCard' : provider === 'fib' ? 'FIB' : provider === 'manual' ? ft('manual') : item.provider;
    return [name, ft(method) || item.method].filter(Boolean).join(' · ') || '—';
  };
  const invoiceDate = item => finDate(item.invoice_date || item.issued_at || item.created_at, false);
  const invoiceButton = item => payableOnline(item) ? `<button type="button" class="btn primary sm" data-pay-invoice="${esc(item.id)}" aria-label="${ft('payFor')} ${esc(item.invoice_number || '')}">${icon('wallet')}${ft('pay')}</button>` : '';
  const finMoney = (item, value) => `<bdi dir="ltr">${esc(money(value, item.currency))}</bdi>`;
  const pdfControl=(kind,id='')=>`<button type="button" class="btn ghost" translate="no" data-fin-pdf="${kind}"
    data-record="${esc(id)}">${esc(ft('doc_'+kind))} <bdi dir="ltr">PDF</bdi></button>`;
  const exportable=item=>item?.id&&['issued','partially_paid','overdue','paid'].includes(invoiceStatus(item));
  let activeExport=null,releasePdf=null;
  const makePdf=(document,lang,signal)=>new Promise((resolve,reject)=>{
    const worker=new Worker('/app/finance-pdf-worker.js?v=20261218-docs-1');
    const timeout=setTimeout(()=>finish(),60000);
    const stop=()=>finish();
    function finish(file){
      clearTimeout(timeout);
      signal.removeEventListener('abort',stop);
      worker.terminate();
      if(file instanceof Blob && file.type==='application/pdf' && file.size>800)resolve(file);
      else reject(new Error('document'));
    }
    if(signal.aborted)return stop();
    signal.addEventListener('abort',stop,{once:true});
    worker.onerror=worker.onmessageerror=stop;
    worker.onmessage=e=>finish(e.data?.file);
    const strings=Object.fromEntries(Object.keys(FIN_WORDS).map(k=>[k,FIN_WORDS[k][FIN_LANGS.indexOf(lang)]]));
    worker.postMessage({document,lang,strings});
  });
  const downloadFinance=async target=>{
    const workspace=state.workspace;
    const kind=target.dataset.finPdf,id=target.dataset.record||null;
    const active=()=>currentWorkspace(workspace)&&!state.accountBlocked&&!state.resetting&&!!state.data;
    if(!active()||!['invoice','statement','receipt','cargo_receipt'].includes(kind)||
      ((kind==='statement')!==(id===null)))return;
    if(activeExport)return toast(ft('doc_wait'));
    releasePdf?.();
    const label=target.textContent,lang=financeLang;
    activeExport=target;
    target.disabled=true;
    target.setAttribute('aria-busy','true');
    target.textContent=ft('doc_wait');
    const status=document.createElement('span');
    status.className='fine';
    status.setAttribute('role','status');
    status.setAttribute('translate','no');
    target.after(status);
    try{
      const response=await business('financial_document',{kind,id},workspace);
      const snapshot=response.document;
      if(!active()||snapshot?.type!==kind||!snapshot.record||(id&&snapshot.record.id!==id))
        throw new Error('unavailable');
      const file=await makePdf(snapshot,lang,workspace.controller.signal);
      if(!active()||!status.isConnected||target.closest('[hidden],dialog:not([open])'))return;
      // Leave a short-lived direct link for browsers requiring a second user gesture.
      const link=document.createElement('a');
      link.href=URL.createObjectURL(file);
      const date=new Date(Date.parse(snapshot.generated)+10800000).toISOString().slice(0,10);
      const suffix=id?'-'+id.replace(/[^a-z0-9]/gi,'').slice(-8):'';
      link.download='Globall-Cloud-'+kind+'-'+lang+'-'+date+suffix+'.pdf';
      link.className='fin-link';
      link.textContent=ft('doc_save');
      status.replaceChildren(link);
      const release=()=>{
        clearTimeout(expire);
        workspace.controller.signal.removeEventListener('abort',release);
        URL.revokeObjectURL(link.href);
        status.remove();
        if(releasePdf===release)releasePdf=null;
      };
      const expire=setTimeout(release,120000);
      workspace.controller.signal.addEventListener('abort',release,{once:true});
      releasePdf=release;
      link.click();
    }catch{
      if(active()){
        status.textContent=ft('doc_retry');
        status.setAttribute('role','alert');
        if(!status.isConnected)toast(ft('doc_retry'),'error');
        setTimeout(()=>status.remove(),10000);
      }
    }finally{
      target.removeAttribute('aria-busy');
      target.textContent=label;
      target.disabled=false;
      if(activeExport===target)activeExport=null;
      if(!status.hasChildNodes())status.remove();
    }
  };
  const renderInvoiceList = () => {
    if (!state.data || state.accountBlocked) return;
    const invoices = data().invoices || [];
    const term = byId('finSearch').value.trim().toLowerCase();
    const filter = byId('finFilter').value;
    const rows = invoices.filter(item => {
      if (term && ![item.invoice_number, item.receipt_no].some(s => String(s || '').toLowerCase().includes(term))) return false;
      if (filter === 'due') return invoiceDue(item) > 0;
      if (filter === 'paid') return isBillable(item) && !invoiceDue(item);
      return filter !== 'inactive' || !isBillable(item);
    });
    byId('finControls').hidden = !invoices.length;
    byId('finOnlineNote').hidden = !invoices.some(item => invoiceDue(item) > 0);
    byId('finCount').textContent = `${rows.length} / ${invoices.length}`;
    byId('invoiceList').innerHTML = rows.length
      ? `<div class="table-row head" aria-hidden="true"><span>${ft('invoice')}</span><span>${ft('date')}</span><span>${ft('total')}</span><span>${ft('balance')}</span><span></span></div>${rows.map(item => {
        const reference = esc(item.invoice_number || ft('invoice'));
        return `<article class="table-row">
          <span class="invoice-ref"><button class="fin-link" type="button" data-fin-detail="${esc(item.id)}" aria-label="${ft('showDetails')} ${reference}"><strong dir="auto">${reference}</strong></button>${finPill(item.status)}</span>
          <span class="invoice-date muted"><span class="cell-label">${ft('date')}</span> ${esc(invoiceDate(item))}</span>
          <span class="num"><span class="cell-label">${ft('total')}</span>${finMoney(item, item.total)}</span>
          <span class="num"><span class="cell-label">${ft('balance')}</span>${isBillable(item) ? finMoney(item, invoiceDue(item)) : '—'}</span>
          ${payableOnline(item) ? `<span class="opt">${invoiceButton(item)}</span>` : ''}
        </article>`;
      }).join('')}`
      : invoices.length ? `<div class="empty">${ft('noMatch')}<button type="button" class="btn" data-fin-clear>${ft('clear')}</button></div>`
      : empty('file', ft('noInvoices'), ft('invoiceHint'));
  };
  const showInvoice = id => {
    const dialog = byId('finDetail');
    const item = (data().invoices || []).find(row => String(row.id) === id);
    if (!item || state.accountBlocked) { if (dialog.open) dialog.close(); return; }
    detailId = id;
    const facts = (label, value) => `<div><dt>${ft(label)}</dt><dd>${value}</dd></div>`;
    const rows = Array.isArray(item.line_items) ? item.line_items.filter(line => line && typeof line === 'object') : [];
    const extra = [['subtotal', 'subtotal'], ['previous', 'previous_debt'], ['extra', 'additional_charges'], ['discount', 'discount'], ['tax', 'tax']];
    byId('finDetailBody').innerHTML = `
      <header class="fin-identity"><strong dir="ltr">Globall Cloud</strong><bdi>${esc(item.invoice_number || ft('invoice'))}</bdi>${finPill(item.status)}</header>
      <dl class="facts">
        ${facts('date', esc(invoiceDate(item)))}
        ${item.due_at ? facts('dueDate', esc(finDate(item.due_at, false))) : ''}
        ${item.bill_to_name ? facts('customer', `<bdi>${esc(item.bill_to_name)}</bdi>`) : ''}
        ${item.receipt_no ? facts('receipt', `<bdi>${esc(item.receipt_no)}</bdi>`) : ''}
      </dl>
      ${rows.length ? `<section class="fin-lines"><h3>${ft('items')}</h3>${rows.map(line => `<div class="row-item">
        <strong dir="auto"${line.description ? ' translate="no"' : ''}>${esc(line.description || ft('item'))}</strong>
        <div class="row"><bdi dir="ltr">${esc(num(line.quantity))} ${esc(line.unit || '')} × ${esc(money(line.unit_price, item.currency))}</bdi>
        <strong>${finMoney(item, line.amount ?? Number(line.quantity || 0) * Number(line.unit_price || 0))}</strong></div></div>`).join('')}</section>` : ''}
      <dl class="fin-breakdown">
        ${extra.filter(([, key]) => !!Number(item[key])).map(([label, key]) => facts(label, finMoney(item, key === 'discount' ? -Number(item[key]) : item[key]))).join('')}
        ${facts('total', finMoney(item, item.total))}
        ${facts('paidTotal', finMoney(item, item.paid_total))}
        ${facts('balance', isBillable(item) ? finMoney(item, invoiceDue(item)) : '—')}
      </dl>
      <div class="actions"><button type="button" class="btn" data-fin-print>${ft('print')}</button>
        ${exportable(item)?pdfControl('invoice',item.id):''}
        ${invoiceButton(item) || (invoiceDue(item) ? `<a class="btn" href="${SUPPORT_WHATSAPP}" target="_blank" rel="noopener noreferrer">${ft('offlineHint')}</a>` : '')}</div>`;
    if (!dialog.open) dialog.showModal();
  };
  const renderMoves = () => {
    const transactions = (data().customer_transactions || []).map(item => ({
      sign: item.type === 'customer_charge' ? '+' : ['customer_payment', 'refund'].includes(item.type) ? '−' : '',
      amount: item.amount_usd, currency: 'USD', label: ft(item.type) || ft('transaction'), note: item.reference, at: item.created_at,
    }));
    const ledger = (data().ledger || []).filter(item => ['charge', 'adjustment'].includes(item.entry_type)).map(item => ({
      sign: item.entry_type === 'charge' && Number(item.amount) > 0 ? '+' : '', amount: item.amount, currency: item.currency,
      label: ft(item.entry_type), note: item.note || item.reference, at: item.created_at,
    }));
    const moves = [...transactions, ...ledger].sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0));
    byId('ledgerList').innerHTML = moves.length ? moves.slice(0, moveLimit).map(item => `<div class="row-item">
      <div class="row"><strong dir="ltr">${Number(item.amount) < 0 ? '' : item.sign}${esc(money(item.amount, item.currency))}</strong><span class="pill">${esc(item.label)}</span></div>
      <div class="meta"><bdi>${esc(item.note || '')}</bdi><span>${esc(finDate(item.at))}</span></div>
    </div>`).join('') + (moves.length > moveLimit ? `<button type="button" class="btn" data-fin-more>${ft('more')} (${moves.length - moveLimit})</button>` : '')
      : empty('wallet', ft('noMoves'), ft('moveHint'));
  };
  const renderAmount = (id, totals) => {
    const node = byId(id);
    const amounts = formatBuckets(totals).split(' · ');
    node.classList.toggle('fin-multi', amounts.length > 1);
    node.innerHTML = amounts.map(item => `<span>${esc(item)}</span>`).join('<span class="fin-separator"> · </span>');
  };
  const renderFinance = () => {
    localizeFinance();
    byId('finExport').innerHTML=state.data&&!state.accountBlocked?pdfControl('statement'):'';
    if(state.accountBlocked||!state.data)releasePdf?.();
    if (byId('finDetail').open) showInvoice(detailId);
    if (state.accountBlocked || !state.data) {
      if (byId('payDialog').open) byId('payDialog').close();
      byId('finBilled').textContent = '—';
      byId('finPaid').textContent = '—';
      byId('finDue').textContent = '—';
      byId('finControls').hidden = true;
      byId('finCount').textContent = '';
      byId('finOnlineNote').hidden = true;
      const unavailable = state.accountBlocked ? empty('alert', ft('unavailable'), ft('blocked'))
        : `<div class="empty">${ft('loadError')}<button type="button" class="btn" data-reload>${ft('retry')}</button></div>`;
      byId('invoiceList').innerHTML = unavailable;
      byId('paymentList').innerHTML = unavailable;
      byId('ledgerList').innerHTML = unavailable;
      return;
    }
    const invoices = data().invoices || [];
    const { billed, paid, due } = invoiceTotals(invoices);
    renderAmount('finBilled', billed);
    renderAmount('finPaid', paid);
    renderAmount('finDue', due);
    renderInvoiceList();
    const payments = data().payments || [];
    byId('paymentList').innerHTML = payments.length ? payments.map(item => {
      const invoice = invoices.find(row => row.id === item.invoice_id);
      return `<div class="row-item">
        <div class="row"><strong dir="ltr">${esc(money(item.amount, item.currency))}</strong>${finPill(item.status)}</div>
        <div class="meta">${item.transaction_type?`<span>${esc(ft(item.transaction_type)||ft('transaction'))}</span>`:''}<bdi>${esc(payWay(item))}</bdi><span>${esc(finDate(item.paid_at || item.created_at))}</span></div>
        ${item.id&&item.transaction_type==='payment'&&item.status==='succeeded'&&Number(item.amount)>0&&exportable(invoice)?pdfControl('receipt',item.id):''}
        ${invoice ? `<button type="button" class="fin-link" data-fin-detail="${esc(invoice.id)}">${ft('invoice')} <bdi>${esc(invoice.invoice_number || '—')}</bdi></button>` : ''}
      </div>`;
    }).join('') : empty('wallet', ft('noPayments'), ft('paymentHint'));
    renderMoves();
  };

  const notificationHtml = (item, compact = false) => {
    const unread = !item.read_at;
    // customer-self attaches signed receipt photos to warehouse-received alerts.
    const photos = Array.isArray(item.receipt_photos) ? item.receipt_photos : [];
    // Some stored bodies carry a literal "\n" instead of a line break.
    // Translate complete system messages before isolating codes with <bdi>.
    const body = uiText(String(item.body || '').replace(/\\n/g, '\n').trim());
    const action = typeof item.action_url === 'string' && /^(\/#|#)[A-Za-z]+$/.test(item.action_url) ? item.action_url.replace(/^\//, '') : '';
    return `<article class="row-item ${unread ? 'is-unread' : ''}">
      <div class="row"><strong translate="no">${text(uiText(item.title || 'ئاگادارکردنەوە'))}</strong><small class="muted">${esc(relTime(item.created_at))}</small></div>
      ${body ? `<p class="body" translate="no">${text(compact ? body.split('\n').slice(0, 2).join('\n') : body)}</p>` : ''}
      ${!compact ? photosHtml(photos, 'بەڵگەی وەرگرتن') : ''}
      ${!compact && (unread || action) ? `<div class="actions">${unread ? `<button type="button" class="btn sm" data-read="${esc(item.id)}">${icon('check')}خوێندرایەوە</button>` : ''}${action ? `<a class="btn ghost sm" href="${esc(action)}">بینین</a>` : ''}</div>` : ''}
    </article>`;
  };
  const renderNotifications = () => {
    const items = data().notifications || [];
    byId('notificationList').innerHTML = items.length ? items.map((item) => notificationHtml(item)).join('') : empty('bell', 'هیچ ئاگادارکردنەوەیەک نییە', 'کاتێک نوێکارییەک هەبێت لێرە پیشان دەدرێت.');
    const readAll = document.querySelector('[data-read-all]');
    if (readAll) readAll.hidden = unreadNotifications().length === 0;
  };

  const documentHtml = (doc) => `<div class="row-item">
    <div class="row"><strong>${esc(doc.title || doc.document_type || 'بەڵگەنامە')}</strong>${pill(doc.document_status || 'issued')}</div>
    <div class="meta"><span>${esc(doc.document_type || '')}</span><span>${esc(fmtDate(doc.created_at))}</span></div>
    ${doc.file_url || doc.id ? `<div class="actions"><button type="button" class="btn sm" data-document="${esc(doc.id)}">${icon('download')}داگرتن</button></div>` : ''}
  </div>`;
  const podHtml = (pod) => `<div class="row-item">
    <div class="row"><strong>${pod.delivered_at ? 'گەیەنرا' : 'چاوەڕوان'}</strong><small class="muted">${esc(fmtDate(pod.delivered_at || pod.created_at))}</small></div>
    <div class="meta"><span>وەرگر: ${esc(pod.receiver_name || '—')}</span>${pod.note ? `<span>${esc(pod.note)}</span>` : ''}</div>
    ${photosHtml(pod.photo_urls, 'بەڵگەی گەیاندن')}
  </div>`;
  const renderDocuments = () => {
    const docs = data().documents || [];
    const pods = data().pods || [];
    byId('documentList').innerHTML = docs.length ? docs.map(documentHtml).join('') : empty('file', 'هیچ بەڵگەنامەیەک نییە', 'بەڵگەنامەکانی بار کاتێک بڵاو دەکرێنەوە لێرە دەردەکەون.');
    byId('podList').innerHTML = pods.length ? pods.map(podHtml).join('') : empty('check', 'هیچ بەڵگەیەکی گەیاندن نییە', 'دوای گەیاندنی بار، بەڵگەی وەرگرتن لێرە دەبینرێت.');
  };

  const renderSettings = () => {
    const profile = data().profile || {};
    const prefs = data().notification_preferences || {};
    const form = byId('profileForm');
    if (state.accountBlocked) delete form.dataset.dirty;
    if (!form.dataset.dirty) {
      byId('profName').value = profile.name || '';
      byId('profPhone').value = profile.phone || '';
      byId('profEmail').value = profile.email || '';
      byId('profLang').value = window.GCLocale?.lang || financeLang;
    }
    const prefsForm = byId('prefsForm');
    if (state.accountBlocked) delete prefsForm.dataset.dirty;
    if (!prefsForm.dataset.dirty) {
      byId('prefInApp').checked = prefs.in_app_enabled !== false;
      byId('prefWhatsapp').checked = prefs.whatsapp_enabled === true;
      byId('prefEmail').checked = prefs.email_enabled === true;
      byId('prefSms').checked = prefs.sms_enabled === true;
      byId('prefQuietStart').value = String(prefs.quiet_hours_start || '').slice(0, 5);
      byId('prefQuietEnd').value = String(prefs.quiet_hours_end || '').slice(0, 5);
    }
    labelDelivery();
    void readWa();void readDevices();
  };

  const renderThreads = () => {
    const threads = data().chat_threads || [];
    byId('threadList').innerHTML = threads.length ? threads.map((thread) => `<button type="button" class="thread ${state.thread === thread.id && !state.newThread ? 'is-active' : ''}" data-thread="${esc(thread.id)}">
      <strong${thread.subject ? ' translate="no" dir="auto"' : ''}>${esc(thread.subject || 'پشتیوانی')}</strong><small>${esc(relTime(thread.last_message_at || thread.created_at))}</small>
    </button>`).join('') : '<p class="fine">هێشتا گفتوگۆیەک نییە. یەکەم پەیامت بنێرە.</p>';
  };

  // Discard the previous response immediately, including signed photo URLs.
  // A hash change builds only the requested list from the current response.
  // Keep shared controls, counts, balances and open payment dialogs current.
  const accountLists = new Map([
    ['shipments', { ids: ['whereStrip', 'shipmentList'], draw: renderShipments }],
    ['cargo', { ids: ['cargoKpis', 'cargoList'], draw: renderCargo }],
    ['warehouse', { ids: ['receiptList'], draw: renderReceipts }],
    ['requests', { ids: ['quoteList'], draw: renderQuotes }],
    ['documents', { ids: ['documentList', 'podList'], draw: renderDocuments }],
  ]);
  const pendingLists = new Set();
  const clearAccountLists = () => {
    entryCache = null;
    pendingLists.clear();
    for (const id of listPages.keys()) releaseList(id);
    if (!state.data || state.accountBlocked) {
      listDepth.clear();
      byId('erbilQuick').replaceChildren();
      byId('cargoSearch').value = byId('shipmentSearch').value = state.search = '';
      state.cargoFilter = state.shipmentFilter = 'all';
    }
    for (const [view, { ids }] of accountLists) {
      for (const id of ids) byId(id).replaceChildren();
      if (state.data) pendingLists.add(view);
    }
  };
  const renderPendingList = (view) => {
    if (!state.data || !pendingLists.has(view)) return;
    accountLists.get(view).draw();
    pendingLists.delete(view);
  };
  const hasCare = view => ['messages','notifications','shipments','cargo'].includes(view);
  const renderAll = () => {
    const resume = retainChoice();
    clearAccountLists();
    window.GCLocale?.useProfile(data().profile?.preferred_language, legacyFinanceLanguage);
    renderIdentity();
    renderKpis();
    renderOverview();
    renderPendingList(state.view);
    renderFinance();
    renderCargoAccount();
    renderPrealerts();
    renderNotifications();
    renderSettings();
    renderThreads();
    resume?.();
    if(state.accountBlocked){
      ++arrivalVersion;clearTimeout(arrivalTimer);plans.clear();drawArrivals();care?.close();
      closeDrawer();
      state.detailRoute = ''; state.detailReturn = null;
      state.thread=null;
      state.newThread=false;
      byId('chatSubjectInput').value=byId('chatInput').value='';
      for (const id of ['chatMessages','chatSubject','chatMeta','finDetailBody','payBody']) byId(id).replaceChildren();
      for (const id of ['drawerBody','drawerTitle','drawerEyebrow','prealertList']) byId(id).replaceChildren();
      for(const row of $$('[data-care-actions]'))row.hidden=true;
    }else{
      if (hasCare(state.view) || !byId('drawer').hidden) mountCare();
      readArrivals();
      openAddress();
    }
  };

  const renderSkeletons = () => {
    const skeleton = '<div class="skeleton"></div><div class="skeleton"></div>';
    ['invoiceList', 'paymentList', 'ledgerList', 'activeShipments', 'recentNotifications', 'shipmentList', 'cargoList', 'quoteList', 'notificationList', 'documentList'].forEach((id) => { byId(id).innerHTML = skeleton; });
  };

  /* ------------------------------------------------------------------ */
  /* Data loading                                                        */
  /* ------------------------------------------------------------------ */
  const showAccountAlert = (html) => {
    const node = byId('accountAlert');
    node.setAttribute('role','status');
    node.innerHTML = html;
    node.hidden = !html;
  };

  const currentWorkspace = (workspace) => Boolean(workspace && state.workspace === workspace && state.session?.user?.id === workspace.userId);
  // Bound the session lookup as well as the network request. A timeout
  // releases the UI. It never indicates that a payment failed or succeeded.
  const withDeadline = async (workspace, controller, ms, send) => {
    if (!currentWorkspace(workspace) || workspace.controller.signal.aborted) throw new DOMException('Account changed','AbortError');
    const stop = () => controller.abort();
    workspace.controller.signal.addEventListener('abort',stop,{once:true});
    const timer = window.setTimeout(stop,ms);
    try {
      const interrupted = new Promise((_,reject) => controller.signal.addEventListener('abort',
        () => reject(new DOMException('Request interrupted','AbortError')), {once:true}));
      return await Promise.race([send(controller.signal),interrupted]);
    } finally {
      window.clearTimeout(timer);
      workspace.controller.signal.removeEventListener('abort',stop);
    }
  };
  // Never turn an incomplete HTTP 200 response into a zero balance.
  const readAccount = async (workspace, read) => {
    const incoming = await withDeadline(workspace,read,15000,signal=>customerApi(null,{},signal));
    if (!incoming?.profile?.id || incoming.ok === false ||
        !['shipments','cargo_lines','invoices','payments','notifications'].every(key=>Array.isArray(incoming[key]))) {
      throw new Error('Incomplete account');
    }
    return incoming;
  };
  const showReadFailure = () => {
    if (state.accountBlocked) return;
    if (byId('toast').dataset.source === 'refresh') byId('toast').hidden = true;
    const status = navigator.onLine === false
      ? 'ئینتەرنێت پچڕاوە. کە پەیوەندی گەڕایەوە داتاکان نوێ دەبنەوە.'
      : 'داتاکان بار نەبوون.';
    const stale = state.data ? '<span>دوایین زانیاریی پشتڕاستکراوە پیشان دەدرێت.</span>' : '';
    showAccountAlert(`${icon('alert')}<div class="account-retry"><span>${status}</span>${stale}<button type="button" class="btn sm" data-reload>دووبارە هەوڵ بدەوە</button></div>`);
  };
  const load = async ({fresh = false} = {}) => {
    const workspace = state.workspace;
    if (!currentWorkspace(workspace)) return false;
    if (state.loading && !fresh) return state.loading;
    // A snapshot requested before a successful save can no longer confirm it.
    // Cancel only that GET. Automatic recovery never replays a submitted form.
    window.clearTimeout(state.reloadTimer);
    workspace.read?.abort();
    const read = workspace.read = new AbortController();
    const current = () => currentWorkspace(workspace) && workspace.read === read;
    state.loading = (async () => {
      try {
        const inApp=data().notification_preferences?.in_app_enabled!==false;
        const incoming = await readAccount(workspace,read);
        if (!current() || read.signal.aborted) return false;
        workspace.retries = 0;
        workspace.stale = false;
        state.data = incoming;
        state.accountBlocked = false;
        showAccountAlert('');
        renderAll();
        if(inApp!==(incoming.notification_preferences?.in_app_enabled!==false))deliveryPanel?.ui?.redraw();
        if (state.view === 'messages') openThreadFromState();
        return true;
      } catch (error) {
        if (!current()) return false;
        if (error.status === 401) { await signOut(); return false; }
        if (error.status === 403) {
          workspace.stale = false;
          state.accountBlocked = true;
          state.data = { profile: { name: state.session?.user?.user_metadata?.full_name || state.session?.user?.email || 'کڕیار' } };
          renderAll();
          showAccountAlert(`${icon('alert')}<span><strong>هەژمارەکەت پێویستی بە پشتڕاستکردنەوە هەیە.</strong> چوونەژوورەوە سەرکەوتوو بوو، بەڵام ئەم هەژمارە هێشتا بە کۆدی GC ـەوە نەبەستراوەتەوە یان چالاک نییە. <a href="${SUPPORT_WHATSAPP}" target="_blank" rel="noopener noreferrer">پەیوەندی بە پشتیوانی بکە</a>.</span>`);
          return false;
        }
        if (!state.data) renderFinance();
        if (state.accountBlocked) return false;
        workspace.stale = true;
        showReadFailure();
        if (navigator.onLine !== false && !document.hidden && !error.retryAfter && workspace.retries < 2 &&
            (!error.status || error.status === 408 || error.status >= 500)) {
          scheduleReload([2500,8000][workspace.retries++]);
        }
        return false;
      } finally {
        if (current()) {
          state.loading = null;
          workspace.read = null;
        }
      }
    })();
    return state.loading;
  };
  const scheduleReload = (delay = 900) => {
    window.clearTimeout(state.reloadTimer);
    const workspace = state.workspace;
    state.reloadTimer = window.setTimeout(() => {
      if (currentWorkspace(workspace) && navigator.onLine !== false) load().catch(() => {});
    }, delay);
  };

  /* ------------------------------------------------------------------ */
  /* Realtime                                                            */
  /* ------------------------------------------------------------------ */
  // The live pill always says what it means: colour alone is not enough, and on a
  // phone it only appears when live updates have stopped.
  const LIVE_STATES = {
    live: ['is-live', 'ڕاستەوخۆ', 'ئاگادارکردنەوەی ڕاستەوخۆ چالاکە'],
    connecting: ['is-connecting', 'پەیوەندی دەکرێت…', 'پەیوەندی دەکرێت بۆ ئاگادارکردنەوەی ڕاستەوخۆ'],
    offline: ['is-offline', 'پەیوەندی پچڕاوە', 'ئاگادارکردنەوەی نوێ خۆکار نایەت؛ بۆ بینینی دوایین زانیاری پەڕەکە نوێ بکەرەوە.'],
  };
  const setLive = (mode) => {
    const node = byId('liveStatus');
    const [cls, text, title] = LIVE_STATES[mode] || LIVE_STATES.connecting;
    node.className = `live-status ${cls}`;
    node.title = title;
    const label = node.querySelector('span');
    if (label) label.textContent = text;
  };
  const stopRealtime = async () => {
    const channel = state.channel;
    state.channel = null;
    if (channel) await sb.removeChannel(channel).catch(() => {});
    setLive('connecting');
  };
  const startRealtime = async (userId) => {
    if (state.channel?.gcUser === userId) return;
    await stopRealtime();
    if (state.workspace?.userId !== userId || state.resetting) return;
    const channel = sb.channel(`gc-portal-${userId}`);
    channel.gcUser = userId;
    state.channel = channel;
    channel
      .on('postgres_changes', { event: '*', schema: 'public', table: 'customer_notifications', filter: `customer_user_id=eq.${userId}` }, (payload) => {
        if (state.channel !== channel || state.resetting) return;
        if (payload.eventType === 'INSERT' && payload.new?.title) toast(payload.new.title);
        scheduleReload();
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'customer_chat_messages' }, (payload) => {
        if (state.channel !== channel || state.resetting) return;
        const message = payload.new || {};
        if (message.thread_id && message.thread_id === state.thread && state.view === 'messages') appendMessage(message);
        if (message.sender_type === 'staff') {
          if (state.view !== 'messages' || message.thread_id !== state.thread) toast('پەیامێکی نوێ لە ستافەوە هات.');
          scheduleReload(1500);
        }
      })
      .subscribe((status) => {
        if (state.channel !== channel || state.resetting) return;
        if (status === 'SUBSCRIBED') setLive('live');
        else if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status)) setLive('offline');
      });
  };

  /* ------------------------------------------------------------------ */
  /* Shipment drawer                                                     */
  /* ------------------------------------------------------------------ */
  let drawerReturnFocus = null;
  const mapEmbed = (lat, lng) => {
    const la = Number(lat);
    const lo = Number(lng);
    if (!Number.isFinite(la) || !Number.isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) return '';
    const d = 0.6;
    const bbox = [lo - d, la - d / 2, lo + d, la + d / 2].map((v) => v.toFixed(4)).join(',');
    return `<iframe class="map-frame" title="شوێنی بار لەسەر نەخشە" loading="lazy" referrerpolicy="no-referrer" src="https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&amp;layer=mapnik&amp;marker=${la.toFixed(5)},${lo.toFixed(5)}"></iframe>`;
  };
  // A refreshed account or language should update already-open details.
  // Keep an authorized, in-progress parcel choice mounted (same retry key and
  // typed fields), rather than reissuing it or clicking a replacement control.
  const drawDrawerBody = (html, refresh, keepChoice = true) => {
    const host = byId('drawerBody');
    if (!refresh) { host.innerHTML = html; return; }
    const top = host.scrollTop;
    const focused = host.contains(document.activeElement) ? document.activeElement : null;
    const journey = openJourney && host.contains(openJourney.button) ? openJourney : null;
    const template = document.createElement('template');
    template.innerHTML = html;
    if (journey) {
      const type = journey.button.dataset.onward ? 'onward' : 'journey';
      const next = keepChoice && [...template.content.querySelectorAll('[data-' + type + ']')]
        .find(button => button.dataset[type] === journey.button.dataset[type]);
      const nextBody = next && next.closest('[data-parcel-detail]')?.querySelector('[data-journey-body]');
      if (nextBody) {
        nextBody.replaceWith(journey.body);
        next.setAttribute('aria-expanded','true');
        journey.button = next;
      } else closeJourney();
    }
    // Restore focus by the exact surviving control, or the equivalent action
    // if it was outside the retained form. Never focus a different record.
    let target = focused && template.content.contains(focused) ? focused : null;
    if (!target && focused) {
      const keys = ['onward','journey','openCare','target','source','item','document','finDetail','payInvoice','finPdf','detailLink']
        .filter(key => Object.hasOwn(focused.dataset,key));
      if (keys.length) {
        const matches = [...template.content.querySelectorAll('button,a')]
          .filter(el => el.tagName === focused.tagName && keys.every(key => el.dataset[key] === focused.dataset[key]) &&
            (focused.tagName !== 'A' || el.getAttribute('href') === focused.getAttribute('href')));
        if (matches.length === 1) target = matches[0];
      }
    }
    host.replaceChildren(template.content);
    if (focused) (target || byId('drawer').querySelector('button[data-close-drawer]'))?.focus({preventScroll:true});
    host.scrollTop = top;
  };
  const openShipment = (id, { refresh = false, keepChoice = true } = {}) => {
    if (!state.workspace || !state.data || state.accountBlocked || state.resetting || state.signingOut) return;
    const shipment = (data().shipments || []).find((item) => String(item.id) === String(id));
    if (!shipment) return;
    const sid = String(shipment.id);
    const related = (key) => (data()[key] || []).filter((item) => String(item.shipment_id) === sid);
    const events = related('events').sort((a, b) => new Date(b.occurred_at || 0) - new Date(a.occurred_at || 0));
    const cargo = related('cargo_items');
    const packages = related('packages');
    const docs = related('documents');
    const invoices = related('invoices');
    const receipts = related('receipts');
    const pods = related('pods');
    const index = stepIndex(shipment);
    const lat = shipment.current_lat ?? events.find((e) => e.lat != null)?.lat;
    const lng = shipment.current_lng ?? events.find((e) => e.lng != null)?.lng;
    const totalKnown = shipment.total_amount != null && !shipment.is_consolidated;
    byId('drawerEyebrow').textContent = `${modeLabel(shipment.transport_mode)} · ${place(shipment.origin_key)} ← ${place(shipment.dest_key)}`;
    byId('drawerTitle').dir = 'ltr';
    byId('drawerTitle').textContent = shipment.tracking_id || sid;
    drawDrawerBody(`
      <section class="card">${stepsHtml(index)}${arrivalSlot('shipment',shipment)}${serviceActions('shipment',sid)}
        ${detailAddress()?.kind === 'shipment' ? '' : detailLink('shipment', sid, ct('بەستەری وردەکاری بار','رابط تفاصيل الشحنة','Shipment detail link'))}</section>
      ${shipment.is_consolidated ? '<div class="banner">ئەمە بارێکی کۆکراوەیە؛ تەنها کاڵا و زانیاریی تایبەت بە هەژماری خۆت پیشان دەدرێت.</div>' : ''}
      <section class="card">
        <header class="card-head"><h3>پوختە</h3>${pill(shipment.status)}</header>
        <dl class="facts">
          <div><dt>شوێنی ئێستا</dt><dd>${esc(shipment.current_location_label || '—')}</dd></div>
          <div><dt>کێش</dt><dd dir="ltr">${shipment.weight_kg ? `${esc(num(shipment.weight_kg))} kg` : '—'}</dd></div>
          <div><dt>قەبارە</dt><dd dir="ltr">${shipment.volume_cbm ? `${esc(num(shipment.volume_cbm, 3))} CBM` : '—'}</dd></div>
          <div><dt>کارتۆن / پارچە</dt><dd>${esc(num(shipment.box_count || 0, 0))} / ${esc(num(shipment.items_count || 0, 0))}</dd></div>
          <div><dt>دوایین نوێکاری</dt><dd>${esc(fmtDate(shipment.tracking_updated_at || shipment.updated_at))}</dd></div>
          ${totalKnown ? `<div><dt>کۆی تێچوو</dt><dd dir="ltr">${esc(money(shipment.total_amount, shipment.currency))}</dd></div><div><dt>دراو</dt><dd dir="ltr">${esc(money(shipment.paid_amount, shipment.currency))}</dd></div>` : ''}
        </dl>
        ${mapEmbed(lat, lng)}
      </section>
      ${cargo.length || shipment.cargo_description ? `<section class="card"><header class="card-head"><h3>کاڵاکانت</h3></header><div class="stack">${cargo.length ? cargo.map((row) => `<div class="row-item"><div class="row"><strong${row.item_name ? ' translate="no" dir="auto"' : ''}>${esc(row.item_name || 'کاڵا')}</strong>${row.item_status ? pill(row.item_status) : ''}</div><div class="meta">${Number(row.quantity_pc) > 0 ? `<span>${esc(num(row.quantity_pc, 0))} pc</span>` : ''}${Number(row.box_count) > 0 ? `<span>${esc(num(row.box_count, 0))} box</span>` : ''}${Number(row.weight_kg) > 0 ? `<span dir="ltr">${esc(num(row.weight_kg))} kg</span>` : ''}${row.notes ? `<span translate="no" dir="auto">${esc(row.notes)}</span>` : ''}</div></div>`).join('') : `<p>${esc(shipment.cargo_description)}</p>`}</div></section>` : ''}
      <section class="card"><header class="card-head"><h3>مێژووی جووڵە</h3></header>${timelineHtml(events)}</section>
      ${packages.length ? `<section class="card"><header class="card-head"><h3>پاکێجەکان</h3></header><div class="stack">${packages.map((p) => `<div class="row-item"><div class="row"><strong class="ltr">${esc(p.package_code || 'Package')}</strong><span class="pill">${esc(p.package_type || 'carton')}</span></div><div class="meta"><span translate="no" dir="auto">${esc(p.description || '')}</span>${p.weight_kg != null ? `<span dir="ltr">${esc(num(p.weight_kg))} kg</span>` : ''}</div></div>`).join('')}</div></section>` : ''}
      ${receipts.length ? `<section class="card"><header class="card-head"><h3>پسوولەی کۆگا</h3></header><div class="stack">${receipts.map((r) => `<div class="row-item"><div class="row"><strong>${esc(r.batch_code || 'Receipt')}</strong>${pill(r.verification_status || 'received')}</div><div class="meta"><span>${esc(r.location || r.warehouse || '')}</span><span>${esc(fmtDate(r.received_at))}</span></div>${photosHtml(r.photos, 'بەڵگەی کۆگا')}</div>`).join('')}</div></section>` : ''}
      ${invoices.length ? `<section class="card" dir="${finDir()}" lang="${financeLang}"><header class="card-head"><h3>${ft('invoices')}</h3></header><div class="stack">${invoices.map(inv => `<div class="row-item"><div class="row"><button type="button" class="fin-link" data-fin-detail="${esc(inv.id)}"><bdi>${esc(inv.invoice_number || ft('invoice'))}</bdi></button>${finPill(inv.status)}</div><div class="meta">${finMoney(inv, inv.total)}<span>${ft('balance')} ${isBillable(inv) ? finMoney(inv, invoiceDue(inv)) : '—'}</span></div>${invoiceButton(inv)}</div>`).join('')}</div></section>` : ''}
      ${docs.length ? `<section class="card"><header class="card-head"><h3>بەڵگەنامەکان</h3></header><div class="stack">${docs.map(documentHtml).join('')}</div></section>` : ''}
      ${pods.length ? `<section class="card"><header class="card-head"><h3>بەڵگەی گەیاندن</h3></header><div class="stack">${pods.map(podHtml).join('')}</div></section>` : ''}
    `, refresh, keepChoice);
    if (!refresh) showDrawer();
  };
  const showDrawer = (trigger = document.activeElement) => {
    drawerReturnFocus = trigger;
    byId('appView').inert = true;
    byId('drawer').hidden = false;
    mountCare();
    document.body.style.overflow = 'hidden';
    document.querySelector('.drawer-head .icon-btn').focus();
  };
  // A goods line from "بارەکانم": where it is now, its stages, photos, weight and price.
  const openCargo = (id, trigger) => {
    const line = cargoLines().find((item) => String(item.id) === String(id));
    if (!line || state.accountBlocked || state.resetting || state.signingOut) return;
    const where = cargoWhere(line);
    byId('drawerEyebrow').textContent = cargoRoute(line);
    byId('drawerTitle').removeAttribute('dir');
    byId('drawerTitle').innerHTML = `بار ${ltrText(line.load_code || '—')} · ${ltrText(line.item_type || '—')}`;
    byId('drawerBody').innerHTML = `
      ${onwardAction([line])}
      <section class="card where-now tone-${where.tone}">
        <span class="where-icon">${icon(where.icon)}</span>
        <div><p class="eyebrow">ئێستا لە کوێیە؟</p><strong>${esc(where.place)}</strong>${where.note ? `<small>${where.note}</small>` : ''}</div>
      </section>
      ${cargoLineHtml(line)}
      ${detailLink('load', line.load_id, ct('وردەکاریی تەواوی بار','تفاصيل الشحنة كاملة','Full load details'))}
      <a class="btn ghost" href="#cargo">${icon('truck')}هەموو کاڵاکانم لە بار</a>
    `;
    showDrawer(trigger);
    byId('drawerBody').scrollTop=0;
    const request = byId('drawerBody').querySelector('[data-onward]');
    if (trigger?.dataset.erbilOpen && request) void parcelDetail(request);
  };
  const resolveDetail = (route) => {
    if (!route?.id || !state.data || !currentWorkspace(state.workspace) || state.accountBlocked || state.resetting || state.signingOut) return null;
    if (route.kind === 'load') {
      const lines = cargoLines().filter(line => line.load_id != null && String(line.load_id) === route.id);
      return lines.length ? lines : null;
    }
    const list = route.kind === 'shipment' ? data().shipments : data().receipts;
    return (list || []).find(row => String(row.id) === route.id) || null;
  };
  const openAddress = () => {
    const route = detailAddress();
    if (!route || !state.data || state.accountBlocked || state.resetting || state.signingOut) return;
    const owned = resolveDetail(route);
    if (!owned) {
      // Same response for unknown, malformed, or someone else's id. Never echo it.
      closeDrawer({ preserveAddress: true });
      state.detailRoute = '';
      state.detailReturn = null;
      history.replaceState(null, '', '#' + route.view);
      if (state.view !== route.view) showView(route.view);
      toast(ct('ئەم بەستەرە بەردەست نییە.','هذا الرابط غير متاح.','This link is unavailable.'), 'error');
      return;
    }
    const scope = JSON.stringify((route.kind === 'load' ? owned : [owned]).map(row => String(row.id)).sort());
    const language = window.GCLocale?.lang || 'ckb';
    const refresh = state.detailRoute === route.key && !byId('drawer').hidden;
    const keepChoice = state.detailScope === scope;
    if (refresh && keepChoice && state.detailSnapshot === state.data && state.detailLanguage === language) return;
    // Same IDs may have new status, measurements, links or receipt evidence.
    // A changed authorized scope must also discard any old in-progress action.
    const trigger = state.detailReturn?.trigger;
    state.detailRoute = route.key;
    state.detailScope = scope;
    state.detailSnapshot = state.data;
    state.detailLanguage = language;
    if (route.kind === 'shipment') {
      openShipment(owned.id, { refresh, keepChoice });
      if (!refresh && trigger) drawerReturnFocus = trigger;
    } else {
      byId('drawerTitle').removeAttribute('dir');
      if (route.kind === 'load') {
        byId('drawerEyebrow').textContent = cargoRoute(owned[0]);
        byId('drawerTitle').textContent = ct('بار','شحنة','Load') + ' ' + (owned[0].load_code || '—');
        // Do not combine invoice and cargo balances, or equate transport arrival
        // with an individual goods receipt. Each existing line keeps its own stages.
        drawDrawerBody(onwardAction(owned) + owned.map(cargoLineHtml).join(''), refresh, keepChoice);
      } else {
        byId('drawerEyebrow').textContent = ct('پسوولەی کۆگا','إيصال المستودع','Warehouse receipt');
        byId('drawerTitle').textContent = owned.batch_code || ct('پسوولە','إيصال','Receipt');
        drawDrawerBody(receiptHtml(owned, { detail: true }), refresh, keepChoice);
      }
      if (!refresh) showDrawer(trigger);
    }
    if (refresh) care?.labels();
    else byId('drawerBody').scrollTop = 0;
  };
  const closeDrawer = ({ preserveAddress = false } = {}) => {
    if (byId('drawer').hidden) return;
    const route = detailAddress();
    const returning = state.detailReturn;
    const restore = !preserveAddress && state.detailRoute && route?.key === state.detailRoute;
    state.detailRoute = '';
    state.detailScope = '';
    state.detailSnapshot = null;
    state.detailLanguage = '';
    if (!preserveAddress) state.detailReturn = null;
    const body = byId('drawerBody');
    if (openJourney && body.contains(openJourney.button)) closeJourney();
    byId('drawer').hidden = true;
    byId('appView').inert = false;
    body.replaceChildren();
    document.body.style.overflow = '';
    const back = drawerReturnFocus?.isConnected ? drawerReturnFocus :
      $$('[data-erbil-open]').find(b=>b.dataset.erbilOpen===drawerReturnFocus?.dataset?.erbilOpen) || byId('erbilQuick').querySelector('a');
    back?.focus({ preventScroll: true });
    drawerReturnFocus = null;
    if (restore) {
      const target = returning?.hash || '#' + route.view;
      history.replaceState(null, '', target);
      if (state.view !== currentView()) showView(currentView(), { focus: false });
      if (returning) window.scrollTo({ top: returning.top, behavior: 'instant' });
    }
  };

  /* ------------------------------------------------------------------ */
  /* Requests and rates                                                  */
  /* ------------------------------------------------------------------ */
  const ct = (ku,ar,en) => ({ar,en})[window.GCLocale?.lang] || ku;
  const business = async (action, values={}, workspace=state.workspace) => {
    if (!currentWorkspace(workspace)) throw new Error('workspace');
    const count=action==='case_count';
    const response = await callFn('business-controls',{method:count?'GET':'POST',auth:'required',
      query:count?{case_count:1}:undefined,expectedUser:workspace.userId,
      body:count?undefined:{action,data:values},signal:workspace.controller.signal});
    if (!currentWorkspace(workspace) || response?.ok !== true) throw new Error('unavailable');
    return response;
  };
  // The saved channel preference and informed consent to future stage
  // updates are separate. This card is private and loaded only in Settings.
  let devicePanel=null;
  const deviceModule=()=>import('/app/device-alerts.js?v=20261218-device-1');
  async function stopDeviceAlerts(){
    // A local sign-out must still work during a provider outage.
    if(!navigator.serviceWorker?.getRegistration)return;
    await Promise.race([
      (async()=>{
        const reg=await navigator.serviceWorker.getRegistration('/app/alerts/');
        if(reg?.scope!==new URL('/app/alerts/',location.origin).href)return;
        await deviceModule();await window.GCDeviceAlerts.clear();
      })().catch(()=>{}),
      new Promise(done=>setTimeout(done,1200))
    ]);
  }
  async function readDevices(){
    const w=state.workspace;
    if(!state.data||state.accountBlocked){devicePanel?.reset();devicePanel=null;return}
    if(state.view!=='settings'||!currentWorkspace(w))return;
    const active=()=>currentWorkspace(w)&&!state.accountBlocked&&!state.resetting&&!state.signingOut;
    try{
      await deviceModule();if(!active()||state.view!=='settings')return;
      devicePanel??=window.GCDeviceAlerts.init(byId('deviceAlerts'),(a,d)=>business(a,d,w),active);
      await devicePanel.refresh();
    }catch{if(active())byId('deviceAlerts').hidden=true}
  }
  let waState=null,waSequence=0,waSaving=false;
  const waForm=()=>byId('waSubscription');
  const waLabel=key=>{
    const words={
      heading:['قۆناغەکانی بار لە واتسئاپ','مراحل الشحنة عبر واتساب','Shipment updates on WhatsApp'],
      intro:['بۆ گۆڕانی دۆخی بارەکانت نامە وەربگرە. کاتی بێدەنگی بە کاتی هەولێرە.',
        'استلم رسالة عند تغيّر حالة شحناتك. تسري ساعات الهدوء بتوقيت أربيل.',
        'Receive messages when a shipment changes stage. Quiet hours use Erbil time.'],
      unavailable:['ناردنی ئەم ئاگادارییانە هێشتا چالاک نییە.','إرسال هذه التحديثات غير مُفعّل حالياً.','Delivery of these updates is currently unavailable.'],
      first:['سەرەتا واتسئاپ لە ئاگادارکردنەوەکان چالاک و پاشەکەوت بکە.','فعّل واتساب في الإشعارات واحفظ الإعدادات أولاً.','First enable WhatsApp in Notifications and save your settings.'],
      phone:['تکایە بۆ پشتڕاستکردنەوەی ژمارەی واتسئاپەکەت پەیوەندی بە پشتیوانی بکە.',
        'تواصل مع الدعم لتأكيد رقم واتساب المسجّل في حسابك.','Contact support to confirm the WhatsApp number on your account.'],
      tail:['ژمارەی تۆمارکراو','الرقم المسجّل','Registered number'],
      digits:['چوار ژمارەی کۆتایی بنووسە','أدخل آخر أربعة أرقام','Enter the last four digits'],
      consent:['ڕازیم ئاگاداریی قۆناغەکانی بارەکانم بەو ژمارەیە و بەو زمانە وەربگرم. هەر کاتێک بمەوێت دەوەستم.',
        'أوافق على تلقّي تحديثات شحناتي بهذا الرقم وبهذه اللغة. يمكنني إيقافها في أي وقت.',
        'I agree to receive shipment updates at this number in this language. I can stop at any time.'],
      start:['چالاککردنی ئاگاداریی بار','تفعيل تحديثات الشحن','Enable shipment updates'],
      stop:['وەستاندنی ئاگاداریی بار','إيقاف تحديثات الشحن','Stop shipment updates'],
      active:['چالاکە','مفعّلة','Enabled'],paused:['ڕاگیراوە','متوقفة مؤقتاً','Paused'],
      off:['ناچالاکە','غير مفعّلة','Off'],history:['دوایین ئاگادارییەکان','آخر التحديثات','Recent updates'],
      reload:['نوێکردنەوەی دۆخ','تحديث الحالة','Refresh status'],
      retry:['دۆخەکە پشتڕاست نەکرایەوە. دووبارە هەوڵ بدەرەوە.','تعذر التحقق من الحالة. حاول مرة أخرى.','Could not verify the status. Please try again.'],
      check:['ژمارەکە و ڕێکخستنەکان بپشکنە و دووبارە هەوڵ بدەرەوە.','تحقق من الرقم والإعدادات ثم حاول مجدداً.','Check the number and settings, then try again.'],
      saved:['ڕێکخستنەکە پاشەکەوت کرا.','تم حفظ الإعداد.','Preference saved.'],
      pending:['لە چاوەڕوانیدا','قيد الانتظار','Queued'],accepted:['واتسئاپ وەریگرت','قبله واتساب','Accepted by WhatsApp'],
      sent:['نێردرا','أُرسلت','Sent'],delivered:['نامەکە گەیشت','وصلت الرسالة','Message delivered'],read:['خوێندرایەوە','قُرئت','Read'],
      failed:['ناردن پشتڕاست نەکرایەوە','لم يتأكد الإرسال','Delivery unconfirmed'],cancelled:['نەنێردرا','لم تُرسَل','Not sent'],
      stage_received:['وەرگرتنی دوبەی','استلام دبي','Dubai receipt'],stage_transit:['لە ڕێگایە','في الطريق','In transit'],
      stage_hub:['ناوەندی گواستنەوە','مركز العبور','Transit hub'],stage_customs:['گومرگ','الجمارك','Customs'],
      stage_arrived:['گەیشت','وصلت الشحنة','Arrived'],stage_erbil:['کۆگای هەولێر','مستودع أربيل','Erbil warehouse'],
      stage_out:['بۆ گەیاندن','خرجت للتسليم','Out for delivery'],stage_delivered:['بار گەیەنرا','تم تسليم الشحنة','Shipment delivered'],
      quiet:['سەرەتا و کۆتایی کاتی بێدەنگی دیاری بکە، یان هەردووکیان بەتاڵ بهێڵەوە. کاتەکان دەبێت جیاواز بن.',
        'حدّد وقتين مختلفين لبداية الهدوء ونهايته أو اتركهما فارغين.','Choose different start and end times for quiet hours or leave both blank.'],
    };
    return Object.hasOwn(words,key)?ct(...words[key]):'—';
  };
  function drawWa(note='',preserve=false){
    const root=waForm(),settings=waState?.settings,ready=waState?.ready===true;
    const previous=preserve?root.querySelector('[name=digits]')?.value:'';
    const checked=preserve&&root.querySelector('[name=agree]')?.checked;
    const detailsOpen=root.querySelector('details')?.open;
    const subscribed=!!settings?.consent;
    const canStart=ready&&settings?.channel&&settings.eligible&&!subscribed;
    const problem=!settings?'retry':!ready?'unavailable':!settings.channel?'first':!settings.eligible?'phone':'';
    root.hidden=!state.data||state.accountBlocked;
    root.lang=window.GCLocale?.lang||'ckb';
    root.dir=root.lang==='en'?'ltr':'rtl';
    const t=waLabel;
    root.innerHTML=`<header class="card-head"><h3>${t('heading')}</h3>${settings?`<span class="pill ${subscribed&&!problem?'ok':'info'}">${t(subscribed?problem?'paused':'active':'off')}</span>`:''}</header>
      <p class="fine">${t('intro')}</p>
      ${problem?`<p class="fine" data-wa-reason>${t(problem)}</p>`:''}
      ${settings?.tail?`<p>${t('tail')} · <bdi dir="ltr">•••• ${esc(settings.tail)}</bdi></p>`:''}
      ${canStart?`<label class="field"><span>${t('digits')}</span>
        <input name="digits" dir="ltr" type="text" autocomplete="off" inputmode="numeric" maxlength="4" minlength="4" required></label>
        <label class="switch"><input type="checkbox" name="agree" required><span>${t('consent')}</span></label>`:''}
      ${canStart||subscribed?`<button type="submit" class="btn ${subscribed?'danger-ghost':'primary'}">${t(subscribed?'stop':'start')}</button>`:''}
      <p id="waMessage" role="status" class="form-msg">${note?t(note):''}</p>
      ${settings?.history?.length?`<details ${detailsOpen?'open':''}><summary class="fin-link">${t('history')} (${settings.history.length})</summary>
        <div class="stack">${settings.history.map(row=>`<div class="row-item"><div class="row">
          <strong>${t('stage_'+row.stage)}</strong><span class="pill">${t(row.state)}</span></div>
          <small>${esc(finDate(row.created_at))}</small></div>`).join('')}</div></details>`:''}
      <button type="button" data-wa-refresh class="btn ghost">${t('reload')}</button>`;
    if(previous&&root.elements.digits)root.elements.digits.value=previous;
    if(checked&&root.elements.agree)root.elements.agree.checked=true;
    root.querySelector('[data-wa-refresh]').onclick=()=>readWa(true);
    for(const node of root.elements)node.disabled=waSaving;
  }
  async function readWa(force=false){
    const workspace=state.workspace,root=waForm();
    if(!state.data||state.accountBlocked){waState=null;root.hidden=true;root.replaceChildren();++waSequence;return;}
    if(state.view!=='settings'||waSaving||!currentWorkspace(workspace))return;
    if(!force&&root.elements.agree&&(root.elements.agree.checked||root.elements.digits.value))return;
    const seq=++waSequence;
    const current=()=>seq===waSequence&&currentWorkspace(workspace)&&!state.accountBlocked;
    root.setAttribute('aria-busy','true');
    try{
      const out=await business('wa_status',{},workspace);
      if(!current())return;
      const keep=!!waState&&waState.settings?.tail===out.settings?.tail;
      waState=out;
      drawWa('',keep);
    }catch{if(current()){waState=null;drawWa();}}
    finally{if(current())root.removeAttribute('aria-busy');}
  }
  async function saveWa(event){
    event.preventDefault();
    const root=event.currentTarget,workspace=state.workspace,settings=waState?.settings;
    if(waSaving||!currentWorkspace(workspace)||!settings||state.accountBlocked)return;
    let values;
    if(settings.consent)values={enable:false,prior:settings.consent};
    else{
      if(!waState.ready||!settings.eligible||!settings.channel||!root.elements.agree?.checked)return;
      const digits=root.elements.digits.value.replace(/[٠-٩۰-۹]/g,s=>String(s.codePointAt(0)&15));
      if(!/^[0-9]{4}$/.test(digits))return setMsg(byId('waMessage'),waLabel('check'),'error');
      values={enable:true,consent:'stages-v1',digits,language:root.lang};
    }
    ++waSequence;waSaving=true;
    root.setAttribute('aria-busy','true');
    for(const node of root.elements)node.disabled=true;
    try{
      const out=await business('wa_consent',values,workspace);
      if(!currentWorkspace(workspace)||state.accountBlocked)return;
      if(!!out.settings?.consent!==values.enable)throw Error('status');
      waState=out;
      drawWa('saved');
    }catch(error){
      if(currentWorkspace(workspace)&&!state.accountBlocked){
        if(error.status===409&&error.message==='invalid')drawWa('check');
        else{waState=null;drawWa();}
      }
    }finally{
      waSaving=false;
      root.removeAttribute('aria-busy');
      for(const node of root.elements)node.disabled=false;
    }
  }
  // Resolve arrival dates by the signed-in customer's records. All date math
  // uses Erbil calendar days. Unknown ETAs never become a fabricated deadline.
  let care,careLoading,arrivalVersion=0,arrivalTimer=0,plans=new Map();
  const careTargets=()=>[
    ...(data().shipments||[]).filter(x=>!['cancelled','canceled','void'].includes(x.status))
      .map(x=>({source:'shipment',id:x.id,text:x.tracking_id||x.tracking_number||x.id})),
    ...cargoLines().map(x=>({source:'cargo',id:x.id,text:[x.load_code,x.item_type].filter(Boolean).join(' · ')})),
    ...prealerts().filter(x=>['waiting','received'].includes(x.status)).map(x=>({source:'prealert',id:x.id,text:x.tracking_number})),
  ].map(x=>({...x,key:x.source+'/'+x.id}));
  const serviceActions = (source,id) => `<div class="care-actions" data-care-actions translate="no"${care?'':' hidden'}>
    <button type="button" class="btn ghost" data-open-care="activity" data-source="${esc(source)}" data-item="${esc(id)}">${window.GCCare?.t(source?'parcelHistory':'activity')||''}</button>
    <button type="button" class="btn ghost" data-open-care="new" data-target="${esc(source+'/'+id)}">${window.GCCare?.t('report')||''}</button>
    <button type="button" class="btn ghost" data-open-care="list">${window.GCCare?.t('reports')||''}</button></div>`;
  const mountCare = async () => {
    const workspace=state.workspace;
    if(!currentWorkspace(workspace)||state.accountBlocked)return;
    try{
      if(!careLoading){
        const style=document.createElement('link');
        style.rel='stylesheet';style.href='/gc-care.css?v=20261218-care-1';
        const styles=new Promise((resolve,reject)=>{
          style.onload=resolve;
          style.onerror=()=>{style.remove();reject(new Error('styles unavailable'));};
        });
        document.head.append(style);
        careLoading=Promise.all([styles,import('/gc-case-ui.js?v=20261218-activity-1')]);
      }
      await careLoading;
      const active=()=>currentWorkspace(workspace) && !state.accountBlocked && !state.resetting;
      if(!active())return;
      if(!care)care=window.GCCare.init({call:(a,d)=>business(a,d,workspace),active,targets:careTargets});
      for(const root of $$('[data-care-slot]')){
        if(!root.children.length)root.innerHTML=serviceActions('','');
      }
      for(const row of $$('[data-care-actions]'))row.hidden=false;
      care.refresh();
    }catch{careLoading=null;}
  };
  const delayReason = key => ({
    customs:ct('گومرگ','الجمارك','Customs'),
    weather:ct('کەشوهەوا','الطقس','Weather'),
    carrier:ct('کۆمپانیای گواستنەوە','شركة النقل','Carrier delay'),
    documents:ct('بەڵگەنامەکان','المستندات','Documentation'),
    route:ct('گۆڕینی ڕێگا','تغيير المسار','Route change'),
    inspection:ct('پشکنین','التفتيش','Inspection'),
    other:ct('هۆکاری تر','سبب آخر','Other delay'),
  })[key]||'';
  const arrivalText=(p)=>{
    const label=ct('گەیشتنی پێشبینیکراو','الوصول المتوقع','Expected arrival');
    const days=p?.days_left;
    const when=days===0?ct('ئەمڕۆ','اليوم','Today'):days===1?ct('سبەی','غداً','Tomorrow'):
      days===-1?ct('1 ڕۆژ دواکەوتووە','تأخر يوماً واحداً','1 day late'):
      days>1?ct(days+' ڕۆژ ماوە',days===2?'متبقي يومان':'متبقي '+days+(days<=10?' أيام':' يوماً'),days+' days left'):
      days<0?ct(-days+' ڕۆژ دواکەوتووە',days===-2?'تأخر يومين':'تأخر '+(-days)+(days>=-10?' أيام':' يوماً'),-days+' days late'):'';
    const reason=p?.reason?ct('هۆکار','السبب','Reason')+' · '+delayReason(p.reason):'';
    return [p?.eta_day?label+' '+p.eta_day:'',when,reason].filter(Boolean).join(' · ');
  };
  const arrivalSlot=(source,x)=>{
    if (source==='cargo' ? ['delivered','erbil'].includes(x.stage)||['arrived','closed'].includes(x.load_status):
      !isActive(x)||['arrived','out_for_delivery'].includes(x.status))return '';
    const key=source+'/'+x.id, p=plans.get(key), note=arrivalText(p);
    return `<span translate="no" class="gc-arrival${p?.days_left<0?' is-late':''}" data-arrival="${esc(key)}"${note?'':' hidden'}>${esc(note)}</span>`;
  };
  const drawArrivals=()=>{
    for(const el of $$('[data-arrival]')){
      const row=plans.get(el.dataset.arrival),note=arrivalText(row);
      el.textContent=note;
      el.hidden=!note;
      el.classList.toggle('is-late',row?.days_left<0);
    }
  };
  async function readArrivals(){
    const workspace=state.workspace,seq=++arrivalVersion;
    clearTimeout(arrivalTimer);
    if(!currentWorkspace(workspace) || state.accountBlocked || !state.data || document.hidden)return;
    const current=()=>seq===arrivalVersion && currentWorkspace(workspace) && !state.accountBlocked;
    const next=new Map();
    try{
      if((data().shipments||[]).length || cargoLines().length)for(let page=0;page<8;page++){
        const out=await business('arrivals',{page},workspace);
        if(!current()||out.page!==page||!Array.isArray(out.rows))return;
        for(const x of out.rows) {
          if((/^\d{4}-\d{2}-\d{2}$/.test(x.eta_day) && Number.isInteger(x.days_left)) || x.reason)next.set(x.source+'/'+x.item_id,x);
        }
        if(!out.more)break;
      }
      plans=next;
    }catch{
      if(!current())return;
      // Do not show stale days or a superseded ETA after an unsuccessful refresh.
      plans.clear();
    }
    if(!current())return;
    drawArrivals();
    const untilTomorrow=86400000-(Date.now()+10800000)%86400000;
    if((data().shipments||[]).length || cargoLines().length)
      arrivalTimer=setTimeout(readArrivals,Math.min(untilTomorrow+2000,5*60000));
  }

  const productName = name => ({
    __proto__:null,
    'Battery':ct('باتری','بطارية','Battery'),
    'General Cargo (No Battery/Screen)':ct('کاڵای ئاسایی بێ باتری و شاشە','بضائع عامة بدون بطارية أو شاشة','General cargo without a battery or screen'),
    'Screen/Display':ct('شاشە','شاشة','Screen'),
    'Container (Per Meter)':ct('کۆنتێنەر','حاوية','Container'),
    'Accessories':ct('ئاکسسوارات','إكسسوارات','Accessories'),
    'Android Phone':ct('مۆبایلی ئەندرۆید','هاتف أندرويد','Android phone'),
    'Camera':ct('کامێرا','كاميرا','Camera'),
    'Laptop':ct('لاپتۆپ','حاسوب محمول','Laptop'),
    'Tablet':ct('تابلێت','جهاز لوحي','Tablet'),
    'Used iPhone':ct('ئایفۆنی بەکارهاتوو','آيفون مستعمل','Used iPhone'),
    'AirPods & Perfume':ct('ئێرپۆد و عەتر','سماعات وعطور','AirPods and perfume'),
    'Cosmetics & Electronics':ct('جوانکاری و ئەلیکترۆنیات','مستحضرات تجميل وإلكترونيات','Cosmetics and electronics'),
    'Shein / Clothing':ct('جلوبەرگ و شین','ملابس وشي إن','Shein and clothing'),
    'General Goods':ct('کاڵای ئاسایی','بضائع عامة','General goods'),
  })[name] || name;
  const rateRouteName = ({origin,mode}) => {
    const place = origin==='china'?ct('چین','الصين','China'):['us','usa'].includes(origin)
      ?ct('ئەمریکا','أمريكا','USA'):ct('دوبەی','دبي','Dubai');
    const via = mode==='air'?ct('ئاسمانی','جوي','Air'):mode==='sea'?ct('دەریایی','بحري','Sea'):ct('وشکانی','بري','Land');
    return place+ct(' بۆ هەولێر',' إلى أربيل',' to Erbil')+' · '+via;
  };
  const rateState = { rows:[], version:0, load:0, timer:0, checked:0 };
  const rateGroup = r => r.origin+'/'+r.mode;
  const quoteUnavailable = () => ct('نرخی چالاک بەردەست نییە. داوای نرخ بنێرە یان دووبارە هەوڵ بدەوە.',
    'تعذر تحميل السعر الحالي. اطلب عرض سعر أو حاول مجدداً.','Current price unavailable. Request a quote or try again.');
  const setRateResult = (note,total='—') => {
    byId('rateTotal').textContent=total;
    byId('rateMeta').textContent=note;
  };
  const fillRateKinds = () => {
    const current = byId('rateKind').value;
    const options = rateState.rows.filter(r=>rateGroup(r)===byId('rateRoute').value);
    byId('rateKind').innerHTML=options.map(r=>`<option value="${esc(r.id)}">${esc(productName(r.product))} · $${num(r.usd)} / ${r.unit==='cbm'?'CBM':'kg'}</option>`).join('');
    if (options.some(row=>row.id===current)) byId('rateKind').value=current;
    byId('rateUnitLabel').textContent=options[0]?.unit==='cbm'?ct('قەبارە (CBM)','الحجم (CBM)','Volume (CBM)'):ct('کێش (kg)','الوزن (kg)','Weight (kg)');
    computeRate();
  };
  const drawRateRoutes = () => {
    const selected=byId('rateRoute').value;
    const routes=new Map(rateState.rows.map(r=>[rateGroup(r),rateRouteName(r)]));
    byId('rateRoute').innerHTML=[...routes].map(([key,label])=>`<option value="${esc(key)}">${esc(label)}</option>`).join('');
    if (routes.has(selected)) byId('rateRoute').value=selected;
    for (const id of ['rateRoute','rateKind','rateQty']) byId(id).disabled=!routes.size;
    fillRateKinds();
  };
  const computeRate = () => {
    const version=++rateState.version, workspace=state.workspace;
    window.clearTimeout(rateState.timer);
    const row=rateState.rows.find(r=>r.id===byId('rateKind').value);
    const quantity=Number(byId('rateQty').value);
    if (!row) return setRateResult(quoteUnavailable());
    if (!(quantity>0 && quantity<=100000) || !byId('rateQty').validity.valid) return setRateResult(ct('بڕێکی دروست بنووسە.','أدخل كمية صحيحة.','Enter a valid quantity.'));
    setRateResult(ct('نرخ دەپشکنرێت…','جارٍ التحقق من السعر…','Checking the price…'));
    rateState.timer=window.setTimeout(async()=>{
      const current=()=>version===rateState.version && currentWorkspace(workspace);
      try {
        const q=await business('quote',{rate_id:row.id,quantity},workspace);
        if (!current()) return;
        if (q.rate_id!==row.id || q.quantity!==quantity || q.rate!==Number(row.usd) || q.unit!==row.unit ||
            ![q.usd,q.iqd].every(v=>Number.isFinite(v) && v>=0)) throw new Error('price changed');
        const days=row.max_days>0 ? (row.min_days>0 && row.max_days!==row.min_days ? row.min_days+'–':'')+
          row.max_days+ct(' ڕۆژ',' أيام',' days') : '';
        const summary=['$'+num(q.rate)+' / '+(row.unit==='cbm'?'CBM':'kg'),days,
          q.minimum?ct('کەمترین کرێ حیساب کرا','طُبّق الحد الأدنى للأجرة','Minimum charge applied'):'',
          ct('پشکنرا','تم التحقق','Checked')+' '+new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Baghdad',dateStyle:'short'}).format(new Date(q.checked_at))];
        setRateResult(summary.filter(Boolean).join(' · '),'$'+num(q.usd)+' · '+num(q.iqd,0)+' IQD');
      } catch { if(current()) setRateResult(quoteUnavailable()); }
    },320);
  };
  const loadRates = async () => {
    const workspace=state.workspace, seq=++rateState.load;
    if (!currentWorkspace(workspace)) return;
    ++rateState.version;
    clearTimeout(rateState.timer);
    const current=()=>currentWorkspace(workspace)&&seq===rateState.load;
    byId('refreshRates').disabled=true;
    for (const id of ['rateRoute','rateKind','rateQty']) byId(id).disabled=true;
    setRateResult(ct('نرخەکان باردەکرێن…','جارٍ تحميل الأسعار…','Loading rates…'));
    try {
      const r=await business('catalog',{},workspace);
      if (!current()) return;
      rateState.rows=Array.isArray(r.rates)?r.rates.filter(x=>x.id && x.product && x.usd>0 && ['kg','cbm'].includes(x.unit)):[];
      rateState.checked=Date.now();
    } catch { if(current()) rateState.rows=[]; }
    finally { if(current()){ byId('refreshRates').disabled=false; drawRateRoutes(); } }
  };
  const initRates = () => {
    byId('rateForm').onsubmit=event=>{event.preventDefault();computeRate();};
    byId('refreshRates').onclick=loadRates;
    byId('refreshRates').textContent=ct('نوێکردنەوەی نرخ','تحديث الأسعار','Refresh prices');
    ['rateKind','rateRoute','rateUnitLabel','rateMeta','refreshRates'].forEach(id=>{byId(id).translate=false;});
  };

  const compliance = () => {
    const product = byId('reqProduct').value;
    // "(No Battery/Screen)" in a product name says what the cargo is NOT; it must not trigger the battery rule.
    const text = [product, byId('reqDescription').value, byId('reqNotes').value].join(' ').replace(/\(\s*no\s[^)]*\)/gi, ' ');
    const medical = /medical|medicine|medication|surgical|clinic|hospital|پزیشک|دەرمان|نەشتەرگەری/i.test(text);
    const battery = /battery|batteries|lithium|power\s?bank|باتری|پاتری/i.test(text);
    const liquid = /liquid|perfume|fragrance|shampoo|\bgel\b|\boil\b|شلە|شلەمەنی|عەتر|پەرفیوم/i.test(text);
    return { product, medical, battery, liquid, needsMsds: battery || liquid };
  };

  // The request form only offers routes the server can price. This mirrors public.calculate_logistics_price:
  // China ships by air or sea, the USA by air, Dubai by air (phones, laptops and electronics) or by land
  // (clothes, cosmetics, perfume). Any other combination is refused by the server.
  const REQUEST_MODES = { china: ['air', 'sea'], usa: ['air'], dubai: ['air', 'land'] };
  const DUBAI_PRODUCTS = {
    air: ['Accessories', 'Camera', 'Tablet', 'Used iPhone', 'Android Phone', 'iPhone 17 / Samsung S25/S26', 'PlayStation', 'Laptop'],
    land: ['Shoes & Clothes', 'Cosmetics & Electronics', 'iHerb & Perfume'],
  };
  const PROHIBITED_PRODUCT = 'Medical Equipment (Prohibited)';
  let requestChoices = null;
  const requestProducts = (country, mode) => {
    const all = requestChoices.product.map(([value]) => value);
    if (country !== 'dubai') return all;
    const priced = DUBAI_PRODUCTS[mode] || [];
    // The prohibited option stays visible so the form can explain why medical goods are refused.
    return all.filter((value) => priced.includes(value) || value === PROHIBITED_PRODUCT);
  };
  const fillChoices = (select, choices, allowed) => {
    const current = select.value;
    const shown = choices.filter(([value]) => allowed.includes(value));
    select.innerHTML = shown.map(([value, label]) => `<option value="${esc(value)}">${esc(label)}</option>`).join('');
    select.value = shown.some(([value]) => value === current) ? current : (shown[0]?.[0] ?? '');
  };
  const syncRequestRoute = () => {
    // Remember the full option lists from the page once; each change rebuilds the lists from them,
    // because hiding <option> elements does not work in iOS Safari.
    if (!requestChoices) {
      const read = (id) => [...byId(id).options].map((option) => [option.value, option.textContent]);
      requestChoices = { mode: read('reqMode'), product: read('reqProduct') };
    }
    const country = byId('reqCountry').value;
    fillChoices(byId('reqMode'), requestChoices.mode, REQUEST_MODES[country] || requestChoices.mode.map(([value]) => value));
    fillChoices(byId('reqProduct'), requestChoices.product, requestProducts(country, byId('reqMode').value));
  };
  const resetRequestForm = () => {
    // Put the full lists back first so reset() returns every select to its first option (China, air, general cargo).
    if (requestChoices) {
      fillChoices(byId('reqMode'), requestChoices.mode, requestChoices.mode.map(([value]) => value));
      fillChoices(byId('reqProduct'), requestChoices.product, requestChoices.product.map(([value]) => value));
    }
    byId('requestForm').reset();
    syncRequestForm();
  };
  const syncRequestForm = () => {
    syncRequestRoute();
    const sea = byId('reqMode').value === 'sea';
    byId('reqWeightLabel').textContent = sea ? 'کێش (kg) — ئارەزوومەندانە' : 'کێش (kg)';
    byId('reqVolumeLabel').textContent = sea ? 'قەبارە (CBM)' : 'قەبارە (CBM) — ئارەزوومەندانە';
    const c = compliance();
    const note = byId('complianceNote');
    byId('msdsField').hidden = !c.needsMsds;
    if (c.medical) {
      note.className = 'banner danger';
      note.innerHTML = `${icon('alert')}<span>ئامێر و کەلوپەلی پزیشکی بە هیچ شێوەیەک وەرناگیرێت.</span>`;
      note.hidden = false;
    } else if (c.needsMsds) {
      note.className = 'banner warn';
      note.innerHTML = `${icon('alert')}<span>بۆ کاڵای باتری‌دار یان شلەمەنی، بڕوانامەی MSDS (PDF یان وێنە، کەمتر لە 10MB) پێویستە.</span>`;
      note.hidden = false;
    } else {
      note.hidden = true;
    }
  };

  const IMAGE_TYPES = { 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/pjpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif', 'image/gif': 'gif', 'image/heic': 'heic', 'image/heif': 'heif' };
  const IMAGE_EXT_MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif', gif: 'image/gif', heic: 'image/heic', heif: 'image/heif' };
  const MSDS_TYPES = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
  const MSDS_EXT_MIME = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
  const MAX_UPLOAD = 10 * 1024 * 1024;
  // MSDS photos keep more detail than cargo photos so the small print stays legible.
  const MSDS_PHOTO = { maxSide: 2400, quality: 0.85, minBytes: 600 * 1024 };
  const fileExt = (file) => String(file?.name || '').toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] || '';
  const fileKind = (file, byType, byExt) => {
    if (!file) return null;
    const mime = String(file.type || '').split(';')[0].trim().toLowerCase();
    const ext = byType[mime] || (byExt[fileExt(file)] ? fileExt(file) : '');
    if (!ext || file.size <= 0 || file.size > MAX_UPLOAD) return false;
    return { ext: ext === 'jpeg' ? 'jpg' : ext, mime: byExt[ext] || mime };
  };

  const onRequest = async (event) => {
    event.preventDefault();
    const button = byId('requestSubmit');
    if (button.disabled) return;
    const msg = byId('requestMsg');
    const session = (await sb.auth.getSession()).data.session;
    if (!session) { setMsg(msg, 'تکایە سەرەتا بچۆ ژوورەوە.', 'error'); return; }
    const mode = byId('reqMode').value;
    const readNumber = (id) => {
      const raw = String(byId(id).value ?? '').trim();
      if (!raw) return null;
      const value = Number(raw);
      return Number.isFinite(value) ? value : Number.NaN;
    };
    const weight = readNumber('reqWeight');
    const volume = readNumber('reqVolume');
    const items = readNumber('reqItems');
    const description = byId('reqDescription').value.trim();
    const c = compliance();
    if (c.medical) { setMsg(msg, 'ئامێر و کەلوپەلی پزیشکی وەرناگیرێت.', 'error'); return; }
    const weightOk = mode === 'sea' ? (weight === null || (Number.isFinite(weight) && weight > 0)) : (Number.isFinite(weight) && weight > 0);
    const volumeOk = mode === 'sea' ? (Number.isFinite(volume) && volume > 0) : (volume === null || (Number.isFinite(volume) && volume >= 0));
    const itemsOk = items === null || (Number.isInteger(items) && items > 0);
    if (!weightOk || !volumeOk || !itemsOk) {
      setMsg(msg, mode === 'sea' ? 'بۆ باری دەریایی قەبارەی CBM پێویستە.' : 'کێشی بار دەبێت لە سفر زیاتر بێت.', 'error');
      (mode === 'sea' ? byId('reqVolume') : byId('reqWeight')).focus();
      return;
    }
    if (!description) { setMsg(msg, 'وەسفێکی کورتی کاڵاکە بنووسە.', 'error'); byId('reqDescription').focus(); return; }
    let image = byId('reqImage').files?.[0] || null;
    let msds = c.needsMsds ? (byId('reqMsds').files?.[0] || null) : null;
    // Phone photos (2–5 MB) are re-encoded on the device before upload; PDFs and
    // anything the browser cannot re-encode are sent unchanged (see gc-media).
    if (image || msds) {
      busy(button, true);
      setMsg(msg, 'وێنەکە ئامادە دەکرێت…');
      try {
        const media = await loadMediaHelper();
        if (image) image = await media.shrinkImage(image);
        if (msds) msds = await media.shrinkImage(msds, MSDS_PHOTO);
      } catch { /* upload the originals if the optional optimizer cannot load */ }
      finally { busy(button, false); }
      setMsg(msg, '');
    }
    const imageKind = fileKind(image, IMAGE_TYPES, IMAGE_EXT_MIME);
    const msdsKind = fileKind(msds, MSDS_TYPES, MSDS_EXT_MIME);
    if (imageKind === false) { setMsg(msg, 'وێنە دەبێت JPEG، PNG، WebP، AVIF، GIF یان HEIC بێت و لە 10MB کەمتر بێت.', 'error'); return; }
    if (c.needsMsds && !msds) { setMsg(msg, 'بۆ ئەم جۆرە کاڵایە بڕوانامەی MSDS پێویستە.', 'error'); byId('reqMsds').focus(); return; }
    if (msdsKind === false) { setMsg(msg, 'فایلی MSDS دەبێت PDF یان وێنە بێت و لە 10MB کەمتر بێت.', 'error'); return; }

    busy(button, true);
    setMsg(msg, 'داواکارییەکەت دەنێردرێت…');
    const userId = session.user.id;
    const uploaded = [];
    let submitted = false;
    let responseStatus = null;
    try {
      let imagePath = null;
      let msdsPath = null;
      if (image && imageKind) {
        const path = `${userId}/${randomId()}.${imageKind.ext}`;
        const { data: up, error } = await sb.storage.from('customer-request-photos').upload(path, image, { cacheControl: '3600', upsert: false, contentType: imageKind.mime });
        if (error) throw new Error('بارکردنی وێنە سەرکەوتوو نەبوو.');
        imagePath = up?.path || path;
        uploaded.push(['customer-request-photos', imagePath]);
      }
      if (msds && msdsKind) {
        const path = `${userId}/${randomId()}.${msdsKind.ext}`;
        const { data: up, error } = await sb.storage.from('customer-msds-documents').upload(path, msds, { cacheControl: '3600', upsert: false, contentType: msdsKind.mime });
        if (error) throw new Error('بارکردنی MSDS سەرکەوتوو نەبوو.');
        msdsPath = up?.path || path;
        uploaded.push(['customer-msds-documents', msdsPath]);
      }
      submitted = true;
      const country = byId('reqCountry').value;
      const result = await customerApi('request_quote', {
        request_type: byId('reqType').value,
        origin_key: country,
        cargo_country: country,
        dest_key: 'Erbil',
        transport_mode: mode,
        weight_kg: weight,
        volume_cbm: volume,
        items_count: items,
        service_level: byId('reqService').value,
        incoterm: byId('reqIncoterm').value,
        product_type: c.product,
        cargo_description: description,
        notes: byId('reqNotes').value.trim() || null,
        cargo_image_path: imagePath,
        msds_document_path: msdsPath,
        has_battery: c.battery,
        has_liquid: c.liquid,
        medical_device: c.medical,
        msds_provided: Boolean(msdsPath),
      }).catch((error) => { responseStatus = error.status || null; throw error; });
      setMsg(msg, `داواکارییەکەت نێردرا (ژمارە ${String(result.request?.id || '').slice(0, 8).toUpperCase()}). ستاف بەم زووانە وەڵامت دەداتەوە.`, 'success');
      resetRequestForm();
      load({fresh:true}).catch(() => {});
    } catch (error) {
      // Remove private uploads when the request was never accepted by the server.
      const cleanup = !submitted || (responseStatus !== null && responseStatus >= 400 && responseStatus < 500);
      if (cleanup) {
        await Promise.all(uploaded.map(([bucket, path]) => sb.storage.from(bucket).remove([path]).catch(() => {})));
      }
      setMsg(msg, error.message || 'ناردنی داواکاری سەرکەوتوو نەبوو.', 'error');
    } finally {
      busy(button, false);
    }
  };

  const acceptQuote = async (button) => {
    busy(button, true);
    try {
      await customerApi('accept_quote', { id: button.dataset.acceptQuote });
      toast('نرخەکە پەسەندکرا.', 'success');
      await load({fresh:true});
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      busy(button, false);
    }
  };

  /* ------------------------------------------------------------------ */
  /* Notifications and documents                                         */
  /* ------------------------------------------------------------------ */
  const markRead = async (ids) => {
    for (const id of ids) {
      await customerApi('mark_notification_read', { id });
      const item = (data().notifications || []).find((n) => n.id === id);
      if (item) item.read_at = new Date().toISOString();
    }
    renderKpis();
    renderNotifications();
    renderOverview();
  };

  const openDocument = async (button) => {
    const id = button.dataset.document;
    const popup = window.open('', '_blank', 'noopener');
    busy(button, true);
    try {
      const result = await callFn('document-access', { query: { document_id: id }, auth: 'required' });
      const url = safeUrl(result.url);
      if (!url) throw new Error('بەستەری بەڵگەنامە بەردەست نییە.');
      if (popup) popup.location.href = url;
      else window.location.assign(url);
    } catch (error) {
      popup?.close();
      toast(error.message || 'کردنەوەی بەڵگەنامە سەرکەوتوو نەبوو.', 'error');
    } finally {
      busy(button, false);
    }
  };

  /* ------------------------------------------------------------------ */
  /* Support chat                                                        */
  /* ------------------------------------------------------------------ */
  const messageHtml = (message) => `<div class="msg ${message.sender_type === 'customer' ? 'me' : ''}" data-message="${esc(message.id)}">
    <p translate="no" dir="auto">${text(message.body)}</p><small>${message.sender_type === 'customer' ? 'تۆ' : 'ستاف'} · ${esc(fmtDate(message.created_at))}</small>
  </div>`;
  const appendMessage = (message) => {
    const box = byId('chatMessages');
    if (!message.id || box.querySelector(`[data-message="${CSS.escape(String(message.id))}"]`)) return;
    box.querySelector('.empty')?.remove();
    box.insertAdjacentHTML('beforeend', messageHtml(message));
    box.scrollTop = box.scrollHeight;
  };
  const setComposeMode = () => {
    byId('chatSubjectInput').hidden = !state.newThread;
    const thread = (data().chat_threads || []).find((t) => t.id === state.thread);
    byId('chatSubject').translate = state.newThread || !thread?.subject;
    byId('chatSubject').textContent = state.newThread ? 'گفتوگۆی نوێ' : (thread?.subject || 'پشتیوانی Globall Cloud');
    byId('chatMeta').textContent = state.newThread ? 'بابەت و پەیامەکەت بنووسە' : thread ? `${thread.status ? statusLabel(thread.status) : ''} · ${relTime(thread.last_message_at || thread.created_at)}` : '';
  };
  const loadMessages = async (threadId) => {
    const box = byId('chatMessages');
    box.innerHTML = '<div class="skeleton"></div>';
    const { data: rows, error } = await sb.from('customer_chat_messages')
      .select('id,thread_id,sender_type,body,created_at,read_at')
      .eq('thread_id', threadId)
      .order('created_at', { ascending: true })
      .limit(300);
    if (state.thread !== threadId) return;
    if (error) { box.innerHTML = empty('chat', 'پەیامەکان بار نەبوون', 'تکایە دواتر هەوڵ بدەوە.'); return; }
    box.innerHTML = (rows || []).length ? rows.map(messageHtml).join('') : empty('chat', 'هێشتا پەیام نییە', 'یەکەم پەیامت بنووسە.');
    box.scrollTop = box.scrollHeight;
    if ((rows || []).some((row) => row.sender_type === 'staff' && !row.read_at)) {
      customerApi('chat_mark_read', { thread_id: threadId }).catch(() => {});
    }
  };
  const selectThread = (threadId) => {
    state.thread = threadId;
    state.newThread = false;
    renderThreads();
    setComposeMode();
    loadMessages(threadId).catch(() => {});
  };
  const startNewThread = () => {
    state.newThread = true;
    state.thread = null;
    renderThreads();
    setComposeMode();
    byId('chatMessages').innerHTML = empty('chat', 'گفتوگۆی نوێ', 'پرسیار یان داواکارییەکەت بنووسە؛ ستاف لێرە وەڵامت دەداتەوە.');
    byId('chatSubjectInput').focus();
  };
  function openThreadFromState() {
    const threads = data().chat_threads || [];
    if (state.newThread) return setComposeMode();
    if (state.thread && threads.some((t) => t.id === state.thread)) return setComposeMode();
    if (threads.length) selectThread(threads[0].id);
    else startNewThread();
  }
  const onChatSend = async (event) => {
    event.preventDefault();
    const input = byId('chatInput');
    const body = input.value.trim();
    if (!body) return;
    const button = event.currentTarget.querySelector('button[type="submit"]');
    busy(button, true);
    setMsg(byId('chatMsg'), '');
    try {
      const payload = { body };
      if (state.thread && !state.newThread) payload.thread_id = state.thread;
      else payload.subject = byId('chatSubjectInput').value.trim() || 'پشتیوانی کڕیار';
      const result = await customerApi('chat_send', payload);
      input.value = '';
      input.style.height = '';
      byId('chatSubjectInput').value = '';
      if (result.message) appendMessage(result.message);
      if (state.newThread || !state.thread) {
        state.newThread = false;
        state.thread = result.thread_id;
        await load({fresh:true});
        selectThread(result.thread_id);
      }
    } catch (error) {
      setMsg(byId('chatMsg'), error.message || 'ناردنی پەیام سەرکەوتوو نەبوو.', 'error');
    } finally {
      busy(button, false);
      input.focus();
    }
  };

  /* ------------------------------------------------------------------ */
  /* Settings                                                            */
  /* ------------------------------------------------------------------ */
  const onProfile = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button[type="submit"]');
    const msg = byId('profileMsg');
    const name = byId('profName').value.trim();
    if (name.length < 2) { setMsg(msg, 'ناوی تەواو پێویستە.', 'error'); return; }
    busy(button, true);
    try {
      const result = await customerApi('update_profile', {
        full_name: name, phone: byId('profPhone').value.trim(), email: byId('profEmail').value.trim(), language: byId('profLang').value,
      });
      delete form.dataset.dirty;
      setMsg(msg, result.email_confirmation_required ? 'پاشەکەوت کرا. بۆ گۆڕینی ئیمەیڵ، بەستەری پشتڕاستکردنەوە بۆ ئیمەیڵە نوێیەکەت نێردرا.' : 'پڕۆفایل پاشەکەوت کرا.', 'success');
      await load({fresh:true});
    } catch (error) {
      setMsg(msg, error.message, 'error');
    } finally {
      busy(button, false);
    }
  };

  const onPassword = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button[type="submit"]');
    const msg = byId('passwordMsg');
    const current = byId('pwCurrent').value;
    const next = byId('pwNew').value;
    if (!current) { setMsg(msg, 'وشەی نهێنیی ئێستا بنووسە.', 'error'); return; }
    if (next.length < 12) { setMsg(msg, 'وشەی نهێنیی نوێ دەبێت لانیکەم 12 پیت بێت.', 'error'); return; }
    if (next !== byId('pwConfirm').value) { setMsg(msg, 'دووبارەکردنەوەی وشەی نهێنی هاوتا نییە.', 'error'); return; }
    if (next === current) { setMsg(msg, 'وشەی نهێنیی نوێ دەبێت جیاواز بێت.', 'error'); return; }
    busy(button, true);
    try {
      // Re-authenticate with the current password before changing it.
      const profile = data().profile || {};
      const email = state.session?.user?.email || '';
      const identifier = profile.code && !/@/.test(email) ? profile.code : (email || profile.code || '');
      try { await signIn(identifier, current); } catch { throw new Error('وشەی نهێنیی ئێستا هەڵەیە.'); }
      await callFn('account-self-password', { method: 'POST', body: { password: next }, auth: 'required' });
      form.reset();
      setMsg(msg, 'وشەی نهێنی گۆڕدرا.', 'success');
    } catch (error) {
      setMsg(msg, error.message || 'گۆڕینی وشەی نهێنی سەرکەوتوو نەبوو.', 'error');
    } finally {
      busy(button, false);
    }
  };

  const onPrefs = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button[type="submit"]');
    busy(button, true);
    try {
      const start=byId('prefQuietStart').value, end=byId('prefQuietEnd').value;
      if((start||end)&&(!start||!end||start===end))return setMsg(byId('prefsMsg'),waLabel('quiet'),'error');
      await customerApi('update_notification_preferences', {
        in_app_enabled: byId('prefInApp').checked,
        whatsapp_enabled: byId('prefWhatsapp').checked,
        email_enabled: byId('prefEmail').checked,
        sms_enabled: byId('prefSms').checked,
        quiet_hours_start: byId('prefQuietStart').value || null,
        quiet_hours_end: byId('prefQuietEnd').value || null,
      });
      delete form.dataset.dirty;
      if(!byId('prefInApp').checked){devicePanel?.reset();await stopDeviceAlerts();}
      if(!byId('prefWhatsapp').checked){waState=null;waForm().replaceChildren();}
      setMsg(byId('prefsMsg'), 'ڕێکخستنەکان پاشەکەوت کران.', 'success');
      await load({fresh:true});
    } catch (error) {
      setMsg(byId('prefsMsg'), error.message, 'error');
    } finally {
      busy(button, false);
    }
  };

  /* ------------------------------------------------------------------ */
  /* Invoice payment (QiCard / FIB through payment-checkout)              */
  /* ------------------------------------------------------------------ */
  const PAY_FINAL = ['succeeded', 'failed', 'cancelled', 'expired'];
  // Each opening owns its replies, even if the user closes a dialog and
  // immediately opens the same invoice again or switches accounts.
  const currentPayment = pay => state.pay === pay && currentWorkspace(pay.workspace)
    && byId('payDialog').open && !state.accountBlocked;
  const stopPayPolling = () => {
    if (state.pay.poller) window.clearInterval(state.pay.poller);
    state.pay.poller = null;
    window.clearTimeout(state.pay.expiryTimer);
    state.pay.expiryTimer = null;
  };
  const payApi = (body, query, headers) => {
    const workspace = state.pay.workspace;
    return withDeadline(workspace,new AbortController(),body ? 30000 : 15000,signal=>
      callFn('payment-checkout', { method:body ? 'POST' : 'GET', body, query, headers,
        auth:'required', expectedUser:workspace.userId, signal }));
  };
  const renderPayForm = () => {
    const invoice = state.pay.invoice;
    const balance = invoiceDue(invoice);
    byId('payBody').innerHTML = `
      <dl class="facts">
        <div><dt>${ft('invoice')}</dt><dd class="ltr">${esc(invoice.invoice_number || '—')}</dd></div>
        <div><dt>${ft('balance')}</dt><dd dir="ltr">${esc(money(balance, invoice.currency))}</dd></div>
      </dl>
      <div class="providers" role="group" aria-label="${ft('payMethod')}">
        ${state.pay.providers.map(key => `<button type="button" class="provider" data-provider="${key}" aria-pressed="${state.pay.provider === key}">${key === 'fib' ? 'FIB' : 'QiCard'}</button>`).join('')}
      </div>
      <form id="payForm" class="form" novalidate>
        <label class="field"><span>${ft('payAmount')} (${esc(String(invoice.currency || 'IQD').toUpperCase())})</span><input id="payAmount" type="number" inputmode="decimal" min="0.01" max="${esc(balance.toFixed(2))}" step="0.01" dir="ltr" value="${esc(balance.toFixed(2))}" required></label>
        <button id="paySubmit" class="btn primary block" type="submit">${icon('wallet')}${ft('payStart')}</button>
        <p id="payMsg" class="form-msg" role="status" aria-live="polite"></p>
      </form>`;
  };
  const renderPayResult = (payload) => {
    const session = payload.session || payload;
    const pay = state.pay;
    if (!session.id || session.invoice_id !== pay.invoiceId || session.provider !== pay.provider ||
        session.currency !== 'IQD' || Number(session.amount) !== pay.amount ||
        (pay.session && session.id !== pay.session.id) ||
        !['created', 'pending', ...PAY_FINAL].includes(session.status)) throw new Error(ft('payError'));
    pay.session = session;
    const status = session.status;
    window.clearTimeout(pay.expiryTimer);
    const remaining = session.expires_at ? Date.parse(session.expires_at) - Date.now() : Infinity;
    const usable = status === 'pending' && remaining > 0;
    if (usable && Number.isFinite(remaining)) {
      pay.expiryTimer = window.setTimeout(() => {
        if (currentPayment(pay) && pay.session === session) renderPayResult({ session });
      }, Math.min(remaining + 20, 2147483647));
    }
    const qr = usable && session.qr_code;
    const qrSrc = typeof qr === 'string' && (/^data:image\/(png|jpeg);base64,[a-z0-9+/=]+$/i.test(qr)) ? qr : '';
    const code = usable && session.readable_code;
    const link = usable && /^https:\/\//i.test(session.checkout_url || '') && safeUrl(session.checkout_url);
    byId('payBody').innerHTML = `
      <div class="row-item"><div class="row"><strong>${esc(String(session.provider || state.pay.provider).toUpperCase())}</strong>${finPill(status)}</div>
        <div class="meta"><span dir="ltr">${esc(money(session.amount, session.currency))}</span></div></div>
      ${qrSrc && !PAY_FINAL.includes(status) ? `<img class="pay-qr" src="${esc(qrSrc)}" alt="${ft('payQr')}">` : ''}
      ${code && !PAY_FINAL.includes(status) ? `<p>${ft('payCode')} <strong class="ltr">${esc(code)}</strong></p>` : ''}
      ${status === 'pending' && !usable ? `<div class="banner warn">${ft('payLinkExpired')}</div>` : ''}
      ${status === 'failed' ? `<div class="banner danger">${ft('payError')}</div>` : ''}
      <div class="row-item"><div class="actions">
        ${link && !PAY_FINAL.includes(status) ? `<a class="btn primary" href="${esc(link)}" target="_blank" rel="noopener noreferrer">${ft('payOpen')}</a>` : ''}
        <button type="button" class="btn" data-pay-refresh ${PAY_FINAL.includes(status) ? 'disabled' : ''}>${icon('refresh')}${ft('refresh')}</button>
        <button type="button" class="btn danger-ghost" data-pay-cancel ${PAY_FINAL.includes(status) ? 'disabled' : ''}>${ft('cancel')}</button>
      </div></div>`;
    if (PAY_FINAL.includes(status)) {
      stopPayPolling();
      try { if (sessionStorage.getItem(pay.storageKey) === pay.key) sessionStorage.removeItem(pay.storageKey); } catch { /* session only */ }
      if (status === 'succeeded') { toast(ft('success'), 'success'); load({fresh:true}).catch(() => {}); }
    }
  };
  const openPay = async (invoiceId) => {
    const requested = (data().invoices || []).find(item => item.id === invoiceId);
    if (!requested || !payableOnline(requested) || state.accountBlocked) return;
    const dialog = byId('payDialog');
    stopPayPolling();
    const pay = { invoice: null, session: null, provider: 'qicard', poller: null, key: null, invoiceId, workspace: state.workspace };
    state.pay = pay;
    byId('payBody').innerHTML = '<div class="skeleton"></div>';
    if (!dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '');
    }
    try {
      const result = await payApi(undefined, { invoice_id: invoiceId });
      if (!currentPayment(pay)) return;
      if (result.invoice?.id !== invoiceId) throw new Error(ft('notPayable'));
      pay.invoice = result.invoice;
      if (!payableOnline(pay.invoice)) {
        byId('payBody').innerHTML = `<div class="banner">${ft(invoiceStatus(pay.invoice) === 'paid' ? 'settled' : 'notPayable')}</div>`;
        return;
      }
      pay.providers = ['qicard', 'fib'].filter(key => result.providers?.[key] === true);
      if (!pay.providers.length) throw new Error(ft('payOffline'));
      pay.provider = pay.providers[0];
      renderPayForm();
    } catch {
      if (!currentPayment(pay)) return;
      byId('payBody').innerHTML = `<div class="banner warn" role="status">${icon('alert')}<span><strong>${ft('payOffline')}</strong> <a href="${SUPPORT_WHATSAPP}" target="_blank" rel="noopener noreferrer">${ft('support')}</a></span></div>
        <button type="button" class="btn block" data-recheck-invoice>${icon('refresh')}${ft('recheckInvoice')}</button>`;
      byId('payBody').querySelector('[data-recheck-invoice]').onclick = () => {
        if (!currentPayment(pay)) return;
        const latest = data().invoices?.find(item=>item.id===invoiceId);
        if (!latest || !payableOnline(latest)) { dialog.close(); return; }
        void openPay(invoiceId);
      };
    }
  };
  const payKey = (pay, amount) => {
    const storageKey = `gc-pay-${pay.workspace.userId}-${pay.provider}-${pay.invoiceId}-${cents(amount)}`;
    if (pay.storageKey === storageKey && pay.key) return pay.key;
    pay.storageKey = storageKey;
    const value = `${randomId()}-${Date.now()}`;
    try {
      const saved = sessionStorage.getItem(storageKey);
      if (saved) return saved;
      sessionStorage.setItem(storageKey, value);
    } catch { /* keep the key in memory for this attempt */ }
    return value;
  };
  const onPaySubmit = async (event) => {
    event.preventDefault();
    const button = byId('paySubmit');
    const pay = state.pay;
    if (!currentPayment(pay) || pay.invoice?.id !== pay.invoiceId || !pay.providers?.includes(pay.provider) || !button || button.disabled) return;
    const amount = Number(byId('payAmount').value);
    const invoice = pay.invoice;
    const balance = invoiceDue(invoice);
    if (!payableOnline(invoice) || !Number.isFinite(amount) || amount <= 0 || amount > balance || cents(amount) / 100 !== amount) {
      setMsg(byId('payMsg'), ft('amountError'), 'error');
      return;
    }
    busy(button, true);
    byId('payAmount').disabled = true;
    setMsg(byId('payMsg'), '');
    const providers = $$('#payBody [data-provider]');
    providers.forEach(provider => { provider.disabled = true; });
    try {
      pay.amount = amount;
      pay.key = payKey(pay, amount);
      const result = await payApi({ action: 'create', data: { provider: pay.provider, invoice_id: pay.invoiceId, amount, idempotency_key: pay.key } }, undefined, { 'x-idempotency-key': pay.key });
      if (!currentPayment(pay)) return;
      stopPayPolling();
      renderPayResult(result);
      if (pay.session?.id && !PAY_FINAL.includes(pay.session.status)) pay.poller = window.setInterval(refreshPay, 10000);
    } catch (error) {
      if (!currentPayment(pay)) return;
      setMsg(byId('payMsg'), ft('payError'), 'error');
      byId('payAmount').disabled = false;
      providers.forEach(provider => { provider.disabled = false; });
      busy(button, false);
    }
  };
  async function updatePay(action) {
    const pay = state.pay;
    if (!currentPayment(pay) || !pay.session?.id || PAY_FINAL.includes(pay.session.status)) return;
    if (pay.pending === 'cancel' || (action === 'status' && pay.pending)) return;
    if (action === 'cancel' && !window.confirm(ft('cancelAsk'))) return;
    // A cancellation supersedes a status request that is still in flight.
    const request = {};
    pay.request = request;
    pay.pending = action;
    try {
      const result = await payApi({ action, data: { session_id: pay.session.id } });
      if (currentPayment(pay) && pay.request === request) renderPayResult(result);
    } catch (error) {
      if (currentPayment(pay) && pay.request === request) toast(ft('statusError'), 'error');
    } finally {
      if (pay.request === request) pay.pending = null;
    }
  }
  const refreshPay = () => updatePay('status');
  const cancelPay = () => updatePay('cancel');

  /* ------------------------------------------------------------------ */
  /* Events                                                              */
  /* ------------------------------------------------------------------ */
  const copyText = async (value) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      toast(`کۆپی کرا: ${value}`, 'success');
    } catch {
      toast(value);
    }
  };

  // Kurdish file pickers: show the chosen file's name, and clear it when the form resets.
  const syncFilePick = (input) => {
    const box = input.closest('.file-pick');
    const name = box?.querySelector('.file-pick-name');
    if (!box || !name) return;
    const files = [...(input.files || [])];
    box.classList.toggle('has-file', files.length > 0);
    name.textContent = files.length > 1 ? `${files.length} فایل هەڵبژێردرا` : files[0]?.name || name.dataset.empty || '';
  };
  const bindEvents = () => {
    document.addEventListener('change', (e) => { if (e.target.matches?.('.file-pick input[type="file"]')) syncFilePick(e.target); });
    document.addEventListener('reset', (e) => { window.setTimeout(() => e.target.querySelectorAll?.('.file-pick input[type="file"]').forEach(syncFilePick), 0); }, true);
    byId('authTabs').addEventListener('keydown', authTabKeys);
    byId('loginForm').addEventListener('submit', onLogin);
    byId('trackForm').addEventListener('submit', onTrack);
    ['loginId', 'loginPassword', 'trackId'].forEach((id) => byId(id).addEventListener('input', (e) => {
      e.target.removeAttribute('aria-invalid');
      if (id === 'trackId') { cancelTracking(); setMsg(byId('trackMsg'), ''); byId('trackResult').replaceChildren(); }
      else if (!byId('loginSubmit').disabled) setMsg(byId('loginMsg'), '');
    }));
    byId('activateForm').addEventListener('submit', onActivate);
    byId('activateRetry').addEventListener('click', (event) => {
      if (!event.currentTarget.hidden && activation.token) void showActivation(activation.token);
    });
    byId('activatePassword').addEventListener('input', activateHint);
    byId('requestForm').addEventListener('submit', onRequest);
    byId('chatForm').addEventListener('submit', onChatSend);
    byId('profileForm').addEventListener('submit', onProfile);
    byId('passwordForm').addEventListener('submit', onPassword);
    byId('prefsForm').addEventListener('submit', onPrefs);
    byId('deliveryToggle')?.addEventListener('click',toggleDelivery);
    waForm().addEventListener('submit',saveWa);
    byId('prealertForm').addEventListener('submit', onPrealertAdd);
    byId('preNums').addEventListener('input', countPrealertInput);
    byId('preOrigin').addEventListener('change', (e) => { e.currentTarget.dataset.dirty = '1'; });
    byId('prealertList').addEventListener('input', (e) => { if (e.target.id === 'preSearch') filterPrealerts(e.target.value); });
    byId('profileForm').addEventListener('input', (e) => { e.currentTarget.dataset.dirty = '1'; });
    byId('prefsForm').addEventListener('change', (e) => { e.currentTarget.dataset.dirty = '1'; });
    ['reqCountry', 'reqMode', 'reqProduct'].forEach((id) => byId(id).addEventListener('change', syncRequestForm));
    ['reqDescription', 'reqNotes'].forEach((id) => byId(id).addEventListener('input', syncRequestForm));
    byId('rateRoute').addEventListener('change', fillRateKinds);
    byId('rateKind').addEventListener('change', computeRate);
    byId('rateQty').addEventListener('input', computeRate);
    byId('cargoSearch').addEventListener('input', () => selectCargo(state.cargoFilter));
    byId('cargoSearch').addEventListener('keydown', e => {
      if (e.key==='Enter' && !e.isComposing) e.target.blur();
    });
    byId('shipmentSearch').addEventListener('input', (e) => { state.search = e.target.value; renderShipments(); });
    byId('chatInput').addEventListener('input', (e) => { e.target.style.height = ''; e.target.style.height = `${Math.min(160, e.target.scrollHeight)}px`; });
    byId('chatInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); byId('chatForm').requestSubmit(); }
    });
    byId('finSearch').addEventListener('input', renderInvoiceList);
    byId('finFilter').addEventListener('change', renderInvoiceList);
    byId('payDialog').addEventListener('close', () => {
      if (!byId('payDialog').open) stopPayPolling();
    });
    byId('payDialog').addEventListener('submit', (e) => { if (e.target.id === 'payForm') onPaySubmit(e); });

    document.addEventListener('click', (event) => {
      const target = event.target.closest('button, a');
      if (!target) return;
      const d = target.dataset;
      if (d.detailLink !== undefined && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
        const oldRoute = detailAddress();
        if (!oldRoute) state.detailReturn = { hash: window.location.hash || '#' + state.view, view: state.view, top: window.scrollY, trigger: byId('drawer').contains(target) ? drawerReturnFocus : target };
        return; // Native anchor changes the hash.
      }
      if (d.authTab) return setAuthTab(d.authTab, { focus: 'tab' });
      if (d.trackLogin !== undefined) {
        const value = byId('trackId').value.trim();
        if (!byId('loginId').value && isGcCode(value)) byId('loginId').value = value.toUpperCase();
        return setAuthTab('login');
      }
      if (d.activateLogin !== undefined) return leaveActivation();
      if (d.togglePassword !== undefined) {
        const input = byId(d.togglePassword);
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        target.setAttribute('aria-pressed', String(show));
        return undefined;
      }
      if (d.shipment) return openShipment(d.shipment);
      if (d.erbilDismiss !== undefined) return dismissNotice(target);
      if (d.erbilOpen) return openCargo(d.erbilOpen,target);
      if (d.cargoOpen) return openCargo(d.cargoOpen);
      if (d.erbilAll !== undefined) return selectCargo('erbil',true);
      if (target.id==='prealertStrip' || d.prealertOpen !== undefined) selectCargo('all',true);
      if (d.prealertCancel) return cancelPrealert(target);
      if (d.prealertOpen !== undefined) return openPrealertForm();
      if (d.closeDrawer !== undefined) return closeDrawer();
      if (d.openSidebar !== undefined) return openSidebar();
      if (d.closeSidebar !== undefined) return closeSidebar();
      if (d.journey || d.onward) return parcelDetail(target);
      if (d.stageAlerts !== undefined) {
        window.addEventListener('hashchange',()=>{
          if(state.view==='settings')requestAnimationFrame(()=>{
            byId('prefsForm')?.scrollIntoView({block:'start'});
            byId('prefWhatsapp')?.focus({preventScroll:true});
          });
        },{once:true});
      }
      if (d.logout !== undefined) return signOut();
      if (d.themeToggle !== undefined) return toggleTheme();
      if (d.reload !== undefined) {
        busy(target, true);
        return load().then((ok) => { if (ok && !state.workspace?.stale) toast('داتاکان نوێ کرانەوە.','','refresh'); }).catch(() => {}).finally(() => busy(target, false));
      }
      if (d.copy !== undefined) return copyText(d.copy);
      if (d.shipmentFilter) {
        state.shipmentFilter = d.shipmentFilter;
        $$('[data-shipment-filter]').forEach((chip) => chip.classList.toggle('is-active', chip === target));
        return renderShipments();
      }
      if (d.cargoFilter && d.cargoFilter!==state.cargoFilter) return selectCargo(d.cargoFilter);
      if (d.cargoReset !== undefined) {
        selectCargo('all',true);
        document.querySelector('[data-cargo-filter="all"]').focus({preventScroll:true});
        return;
      }
      if (d.filterLink) {
        byId('shipmentSearch').value = state.search = '';
        state.shipmentFilter = d.filterLink;
        $$('[data-shipment-filter]').forEach((chip) => chip.classList.toggle('is-active', chip.dataset.shipmentFilter === d.filterLink));
        renderShipments();
        return undefined;
      }
      if (d.acceptQuote) return acceptQuote(target);
      if (d.read) { busy(target, true); return markRead([d.read]).catch((e) => { busy(target, false); toast(e.message, 'error'); }); }
      if (d.readAll !== undefined) { busy(target, true); return markRead(unreadNotifications().map((n) => n.id)).catch((e) => toast(e.message, 'error')).finally(() => busy(target, false)); }
      if (d.document) return openDocument(target);
      if (d.thread) return selectThread(d.thread);
      if (d.newThread !== undefined) return startNewThread();
      if (d.finClear !== undefined) {
        byId('finSearch').value = '';
        byId('finFilter').value = 'all';
        renderInvoiceList();
        byId('finSearch').focus();
        return undefined;
      }
      if (d.finDetail) { closeDrawer(); return showInvoice(d.finDetail); }
      if (d.finPdf) return downloadFinance(target);
      if (d.finPrint !== undefined && byId('finDetail').open && !state.accountBlocked) return window.print();
      if (d.finMore !== undefined && !state.accountBlocked) {
        moveLimit += 20;
        return renderMoves();
      }
      if (d.payInvoice) {
        if (byId('finDetail').open) byId('finDetail').close();
        closeDrawer();
        return openPay(d.payInvoice);
      }
      if (d.provider && state.pay.providers?.includes(d.provider) && !target.disabled) {
        state.pay.provider = d.provider;
        state.pay.key = null;
        $$('[data-provider]').forEach((b) => b.setAttribute('aria-pressed', String(b === target)));
        return undefined;
      }
      if (d.payRefresh !== undefined) return refreshPay();
      if (d.payCancel !== undefined) return cancelPay();
      return undefined;
    });

    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || document.querySelector('dialog[open]')) return;
      if (!byId('drawer').hidden) closeDrawer();
      else if (byId('sidebar').classList.contains('is-open')) closeSidebar();
    });

    window.addEventListener('hashchange', () => {
      if (!state.session) return;
      const route = detailAddress();
      const previous = state.detailReturn;
      closeDrawer({ preserveAddress: true });
      if (route) {
        if (!previous || previous.view !== state.view) showView(route.view);
        openAddress();
      } else {
        state.detailReturn = null;
        if (previous && previous.hash === window.location.hash && state.view === previous.view) {
          window.scrollTo({ top: previous.top, behavior: 'instant' });
        } else showView(currentView());
      }
    });

    window.addEventListener('offline', () => {
      const workspace = state.workspace;
      if (!currentWorkspace(workspace) || state.accountBlocked) return;
      workspace.stale = true;
      window.clearTimeout(state.reloadTimer);
      workspace.read?.abort();
      showReadFailure();
    });
    window.addEventListener('online', () => {
      const workspace = state.workspace;
      if (!currentWorkspace(workspace) || !workspace.stale || document.hidden || state.accountBlocked) return;
      workspace.retries = 0;
      scheduleReload(250);
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && state.session) {
        scheduleReload(300);
        if (state.view==='requests' && Date.now()-rateState.checked>60000) loadRates();
      }
    });
  };

  /* ------------------------------------------------------------------ */
  /* Boot                                                                */
  /* ------------------------------------------------------------------ */
  const refreshSiteLanguage = () => {
    if (!state.workspace) return;
    entryCache = null;
    if (state.data && !state.accountBlocked) {
      renderRecentNotifications();
      renderNotifications();
      renderErbilQuick();
      if (openJourney && !openJourney.button.dataset.onward) closeJourney();
      const resume=retainChoice();
      if (state.view==='cargo') renderCargo();
      else pendingLists.add('cargo');
      resume?.();
      openJourney?.panel?.relabel?.();
      for (const button of byId('drawerBody').querySelectorAll('[data-onward]')) {
        button.querySelector('strong').textContent = onwardLabel(button.dataset.choice);
      }
      openAddress();
    }
    if (!state.data && state.loading) localizeFinance();
    else renderFinance();
    if (state.view && VIEWS[state.view]) setFinHeading();
    renderCargoAccount();
    drawArrivals();
    byId('refreshRates').textContent=ct('نوێکردنەوەی نرخ','تحديث الأسعار','Refresh prices');
    if (state.view==='requests' && !byId('refreshRates').disabled) drawRateRoutes();
    if(!waForm().hidden)drawWa('',true);
    labelDelivery();
    if(state.view==='settings'){devicePanel?.redraw();deliveryPanel?.ui?.redraw();}
  };
  window.addEventListener('gc:languagechange', refreshSiteLanguage);
  window.addEventListener('gc:localerestored', () => {
    if (!state.workspace) return;
    // Refresh notices composed before the dictionary arrived. No account
    // request or form submission is needed to restore their translated text.
    const before = window.GCLocale.lang;
    const next = window.GCLocale.useProfile(data().profile?.preferred_language, legacyFinanceLanguage);
    if (before === next) refreshSiteLanguage();
  }, { once: true });

  const enterApp = async (knownSession) => {
    const session = knownSession || (await sb.auth.getSession()).data.session;
    if (state.resetting) return;
    state.session = session;
    if (!state.session) { showAuth(); return; }
    state.workspace = { userId: session.user.id, controller: new AbortController(), retries:0, stale:false };
    try { legacyFinanceLanguage = localStorage.getItem(legacyFinancePref()) || ''; } catch { legacyFinanceLanguage = ''; }
    if (!FIN_LANGS.includes(legacyFinanceLanguage)) legacyFinanceLanguage = '';
    window.GCLocale?.useProfile(legacyFinanceLanguage);
    localizeFinance();
    showApp();
    renderSkeletons();
    startRealtime(state.session.user.id).catch(() => setLive('offline'));
    await load().catch(() => {});
  };

  // Old /track links (`/?id=` or `/?track=`) open the guest tracking tab.
  const trackingFromUrl = () => {
    const params = new URLSearchParams(window.location.search);
    const value = (params.get('track') || params.get('id') || params.get('tracking') || '').trim();
    return value && value.length <= 128 ? value : '';
  };

  const start = async () => {
    initTheme();
    $$('[data-year]').forEach((node) => { node.textContent = String(new Date().getFullYear()); });
    bindEvents();
    initRates();
    syncRequestForm();

    sb.auth.onAuthStateChange((event, session) => {
      if (state.resetting) return;
      const previousId = state.workspace?.userId || state.session?.user?.id;
      if (event === 'SIGNED_OUT') {
        if (previousId) resetSessionDocument(true);
        return;
      }
      if (session && previousId && previousId !== session.user.id) { resetSessionDocument(false); return; }
      if (session) state.session = session;
    });

    if (ACTIVATION) {
      const token = ACTIVATION.token;
      ACTIVATION.token = '';
      await showActivation(token);
      return;
    }
    const tracking = trackingFromUrl();
    const wantsTrack = Boolean(tracking) || window.location.hash === '#track';
    if (wantsTrack) {
      showAuth();
      setAuthTab('track', { focus: false });
      if (tracking) {
        byId('trackId').value = tracking;
        byId('trackForm').requestSubmit();
      }
      return;
    }
    const { data: sessionData, error } = await sb.auth.getSession();
    if (state.resetting) return;
    if (sessionData.session) { await enterApp(sessionData.session); return; }
    showAuth();
    if (error && navigator.onLine === false) setMsg(byId('loginMsg'), OFFLINE_MSG, 'error');
  };

  const bootTimer = window.setTimeout(() => { if (!byId('boot').hidden && !state.resetting) showBootHelp(); }, 10000);
  start().catch((error) => {
    console.error('[portal] start failed', error);
    if (!byId('boot').hidden) showBootHelp();
  }).finally(() => window.clearTimeout(bootTimer));
})();
