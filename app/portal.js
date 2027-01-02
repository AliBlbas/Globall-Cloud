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

  const STEPS = ['received_origin', 'in_transit', 'at_transit_hub', 'customs', 'out_for_delivery', 'delivered'];
  const STATUS = {
    pending: ['چاوەڕوان', 'warn'], created: ['تۆمارکرا', 'info'], booked: ['تۆمارکرا', 'info'],
    received_origin: ['لە بنکە وەرگیرا', 'info'], in_transit: ['لە ڕێگایە', 'brand'], at_transit_hub: ['لە ناوەندی گواستنەوە', 'brand'],
    customs: ['لە ڕێگایە', 'brand'], out_for_delivery: ['بۆ گەیاندن', 'brand'], delivered: ['گەیەنرا', 'ok'], completed: ['تەواو', 'ok'],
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
    const byStatus = STEPS.indexOf(status);
    const raw = Number(shipment.current_step_index);
    if (Number.isFinite(raw) && raw > 0) return Math.min(5, raw);
    if (byStatus >= 0) return byStatus;
    if (['completed'].includes(status)) return 5;
    return 0;
  };
  const isDelivered = (shipment) => stepIndex(shipment) >= 5 || ['delivered', 'completed'].includes(String(shipment.status || '').toLowerCase());
  const isActive = (shipment) => !isDelivered(shipment) && !['cancelled'].includes(String(shipment.status || '').toLowerCase());

  const empty = (iconName, title, text, action = '') => `<div class="empty">${icon(iconName)}<strong>${esc(title)}</strong>${text ? `<span>${esc(text)}</span>` : ''}${action}</div>`;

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
    ? callFn('customer-self', { method: 'POST', body: { action, data }, auth: 'required', signal, expectedUser:state.workspace?.userId })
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
    shipmentFilter: 'all',
    search: '',
    returnTo: null,
    answer: '',
    tracked: null,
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
    document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', theme);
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
    shipments: ['بارەکانم', 'هەموو بارەکانت و ئێستا لە کوێن'],
    load: ['وردەکاری بار', 'شوێن، وێنە، نرخ و وەرگرتن'],
    address: ['ناونیشانی کۆگاکان', 'کڕینەکانت بنێرە بۆ ئەم ناونیشانانە'],
    requests: ['باری نوێ', 'ژمارەی تراکینگ تۆمار بکە، یان داوای بار و نرخ بکە'],
    finance: ['پارە و پسووڵە', 'پسوولە، پارەدان و جووڵەی حیساب'],
    messages: ['پەیامەکان', 'گفتوگۆی ڕاستەوخۆ لەگەڵ ستافی Globall Cloud'],
    notifications: ['ئاگادارکردنەوە', 'هەموو نوێکارییەکانی هەژمارەکەت'],
    settings: ['ڕێکخستنەکان', 'پڕۆفایل، ئاسایش و ئاگادارکردنەوە'],
  };
  // Pages of earlier portals, and links in messages already sent, keep working.
  const LEGACY_HASHES = {
    portal: 'overview', auth: 'overview', homeMetrics: 'overview',
    shipmentsSection: 'shipments', cargo: 'shipments', warehouse: 'shipments',
    newRequest: 'requests', request: 'requests', quotesPanel: 'requests',
    commercial: 'finance', payments: 'finance', documents: 'finance', records: 'finance',
    activity: 'notifications', support: 'messages',
  };
  // One load, staff shipment or warehouse receipt has its own address: #load/<id>.
  const LOAD_PAGES = ['load', 'shipment', 'receipt'];
  const pageAddress = () => {
    const [name, ...rest] = window.location.hash.slice(1).split(/[?&]/)[0].split('/');
    // Only an omitted ID may select a default. A broken link is a failed lookup.
    if (!rest.length) return { name, id: '' };
    try { return { name, id: decodeURIComponent(rest.join('/')) || null }; } catch { return { name, id: null }; }
  };
  const currentView = () => {
    const { name } = pageAddress();
    if (LOAD_PAGES.includes(name)) return 'load';
    if (Object.hasOwn(VIEWS, name)) return name;
    return Object.hasOwn(LEGACY_HASHES, name) ? LEGACY_HASHES[name] : 'overview';
  };
  const narrowMenu = window.matchMedia('(max-width: 1024px)');
  let menuOpener = null;
  function syncSidebar(open) {
    const mobile = narrowMenu.matches, panel = byId('sidebar');
    const active = mobile && open;
    panel.classList.toggle('is-open', active);
    panel.toggleAttribute('inert', mobile && !active);
    if (mobile && !active) panel.setAttribute('aria-hidden','true');
    else panel.removeAttribute('aria-hidden');
    document.querySelector('.scrim').hidden = !active;
    $$('[data-open-sidebar]').forEach(el => el.setAttribute('aria-expanded',String(active)));
    $$('#appView > .shell, #appView > .tabbar, #appView > .skip-link').forEach(el => el.toggleAttribute('inert', active));
  }
  function closeSidebar(restore = false) {
    const panel = byId('sidebar'), opener = menuOpener;
    const wasInside = panel.contains(document.activeElement);
    menuOpener = null;
    if (wasInside && narrowMenu.matches) document.activeElement.blur();
    syncSidebar(false);
    if (restore && opener?.isConnected && opener.getClientRects().length) opener.focus({ preventScroll:true });
    else if (wasInside && narrowMenu.matches && restore) document.querySelector('[data-open-sidebar]')?.focus({ preventScroll:true });
  }
  function openSidebar(button) {
    if (!narrowMenu.matches) return;
    menuOpener = button;
    syncSidebar(true);
    byId('sidebar').querySelector('[data-close-sidebar]').focus({ preventScroll:true });
  }
  // Where a card stands on the page, apart from the movement of a page that is just opening.
  const topOf = (node) => node ? node.offsetTop + topOf(node.offsetParent) : 0;
  const cardOf = (key) => $$('[data-load]').find((node) => node.dataset.load === key && !node.closest('[hidden]'));
  const showView = (view, { focus = true } = {}) => {
    closeParcelGallery();
    if (view !== 'finance') closeMobileFile();
    closeJourney();
    if(view!=='settings')closeDelivery();
    // The addresses lead back to where the customer came from, also after a look at a page they lead to.
    if (view === 'address' && state.view !== view && !state.leftAddresses) {
      const link = byId('addressBack'), from = state.view || 'overview';
      link.setAttribute('href', from === 'load' ? state.hash : `#${from}`);
      link.querySelector('span').textContent = VIEWS[from][0];
    }
    state.leftAddresses = state.view === 'address' && view !== 'address';
    state.hash = window.location.hash;
    // A load opened from a list leads back to the same place in that list.
    if (view === 'load') {
      openFolds.clear();
      if (state.data) pendingLists.add('load');
      const key = window.location.hash.slice(1), left = cardOf(key);
      state.returnTo = state.view === 'load' ? null : { view: state.view, key, top: window.scrollY, gap: left && topOf(left) - window.scrollY };
    }
    const back = view !== 'load' && state.view === 'load' && state.returnTo?.view === view ? state.returnTo : null;
    if (view !== 'load') state.returnTo = null;
    // Coming back from a load keeps the search. From any other page "my loads" means all of them.
    if (view === 'shipments' && !back && state.view !== view && (state.search || state.shipmentFilter !== 'all')) {
      byId('shipmentSearch').value = state.search = '';
      state.shipmentFilter = 'all';
      if (state.data) pendingLists.add(view);
    }
    if (state.view==='notifications' && state.view!==view) closeInbox();
    if (view !== 'settings' && state.workspace?.deletionRequest === 'review') state.workspace.deletionRequest = '';
    state.view = view;
    renderPendingList(view);
    if (view==='notifications' && state.data) renderNotifications();
    $$('.view').forEach((section) => { section.hidden = section.dataset.view !== view; });
    const page = { load: 'shipments', address: 'requests' }[view] || view;
    $$('[data-nav]').forEach((link) => {
      const active = link.dataset.nav === page;
      link.classList.toggle('is-active', active);
      if (active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    setFinHeading();
    closeSidebar();
    const card = back?.gap === undefined ? undefined : cardOf(back.key);
    if (focus) (card?.querySelector('.load-open') || byId('main')).focus({ preventScroll: true });
    // A smooth jump from deep in the previous view can run through the
    // new list's sentinel and request pages before the customer sees it.
    // The list may have grown while a load was open: its card stays where it was on the screen.
    window.scrollTo({ top: card ? topOf(card) - back.gap : back ? back.top : 0, behavior: 'instant' });
    if (view === 'messages') openThreadFromState();
    if(hasCare(view) && state.data)mountCare();
    if (view === 'requests' && state.workspace) showRequestMode();
    if (view === 'address') void openAddresses();
    if (view === 'settings') openSettings();
    if (view === 'load' && state.answer) {
      const request = byId('loadBody').querySelector('[data-onward]');
      state.answer = '';
      if (request) { request.focus({ preventScroll: true }); void parcelDetail(request); }
    }
  };
  // The answer button on a card opens the load's page with the choice already open.
  const openChoice = (item) => {
    const entry = entries().find((row) => row.lines?.some((line) => String(line.id) === item));
    if (!entry || state.accountBlocked) return;
    state.answer = item;
    if (window.location.hash === `#${entry.key}`) showView('load');
    else window.location.hash = entry.key;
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
  const setAuthTab = (tab, { focus = 'field', syncUrl = false } = {}) => {
    if (syncUrl) {
      const url = new URL(location.href);
      // Switching to login must not re-submit the old tracking query on refresh.
      if (tab === 'login') for (const key of ['track','tracking','id']) url.searchParams.delete(key);
      url.hash = tab === 'track' ? 'track' : 'auth';
      history.replaceState(history.state,'',url);
    }
    byId('activateForm').hidden = true;
    byId('authLead').hidden = false;
    byId('authLead').removeAttribute('translate');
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
    setAuthTab(tabs[next].dataset.authTab, { focus: 'tab', syncUrl:true });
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

  // 1005, gc1005, GC 1005 and the digits of a Kurdish keyboard are all GC-1005.
  const gcCode = (value) => value.trim().normalize('NFKC').replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 15))
    .toUpperCase().replace(/[\s–—−-]+/g, '-').replace(/^(?:GC-?)?(?=\d)/, 'GC-');
  // Staff see at once who writes: the code that was typed, or a name left to be written.
  const onLoginHelp = (event) => {
    const typed = byId('loginId').value.trim();
    const text = uiText('سڵاو، دەمەوێ بچمە ژوورەوەی هەژمارەکەم لە Globall Cloud.') + '\n'
      + (typed && !typed.includes('@') ? uiText('کۆدی من: ' + gcCode(typed)) : uiText('ناوم:') + ' ');
    event.currentTarget.href = SUPPORT_WHATSAPP + '?text=' + encodeURIComponent(text);
  };

  // GC codes sign in through the dedicated Edge Function, which returns a
  // regular Supabase session that is stored with setSession.
  const signIn = async (identifier, password) => {
    if (identifier.includes('@')) {
      const { error } = await sb.auth.signInWithPassword({ email: identifier, password });
      if (error) throw error;
      return;
    }
    const code = gcCode(identifier);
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
  // A customer's password, here and in the settings. The server asks for the same.
  const ACTIVATE_MIN = 8;
  // The account service takes a password only with an English letter and a digit 0-9 in it.
  const passwordNeeds = (password) => !/[a-z]/i.test(password) ? 'لانیکەم یەک پیتی ئینگلیزی (abc) زیاد بکە.'
    : !/[0-9]/.test(password) ? 'لانیکەم یەک ژمارەی ئینگلیزی (123) زیاد بکە.' : '';
  const ACTIVATE_ERRORS = {
    link_missing: 'لینکەکە تەواو نەکرایەوە. دووبارە لە نامەکەی WhatsApp ـەوە بیکەرەوە.',
    link_invalid: 'ئەم لینکە دروست نییە. بە تەواوی لە نامەکەی WhatsApp ـەوە بیکەرەوە، یان داوای لینکی نوێ لە ستاف بکە.',
    link_used: 'هەژمارەکەت پێشتر چالاک کراوە. بە کۆدی GC و وشەی نهێنییەکەت بچۆ ژوورەوە.',
    link_replaced: 'لینکێکی نوێترت بۆ نێردراوە؛ تەنها دوایین لینک کار دەکات.',
    link_expired: 'ماوەی ئەم لینکە تەواو بووە. داوای لینکی نوێ لە ستافی Globall Cloud بکە.',
    rate_limited: 'هەوڵی زۆرت داوە؛ تکایە 10 خولەک چاوەڕێ بکە و دووبارە هەوڵ بدەوە.',
    short_password: 'وشەی نهێنی دەبێت لانیکەم 8 پیت بێت.',
    long_password: 'وشەی نهێنی زۆر درێژە (زۆرترین 128 پیت).',
    weak_password: 'وشەیەکی نهێنیی بەهێزتر هەڵبژێرە: پیتی ئینگلیزی و ژمارە پێکەوە، و جیاواز لە کۆدی GC ـەکەت.',
    known_password: 'ئەم وشەی نهێنییە زۆر بەکاردێت و بە ئاسانی دەدۆزرێتەوە. دوو وشەی جیاواز و چەند ژمارەیەک پێکەوە بنووسە.',
  };
  const activation = { token: '', gc: '' };
  function activationLabels() {
    if (byId('activateForm').hidden) return;
    byId('authLead').setAttribute('translate', 'no');
    byId('authLead').textContent = ct('ناو و کۆدی خۆت بپشکنە. بە کۆدی GC و وشەی نهێنییەکەت وێنە و تراک‌نەمبەرەکانت ببینە.',
      'تحقق من اسمك ورمزك. استخدم رمز GC وكلمة المرور لرؤية صورك وأرقام التتبع.',
      'Check your name and code. Use your GC code and password to see your photos and tracking numbers.');
    byId('activateExit').textContent = ct('ئەم هەژمارە هی من نییە', 'هذا ليس حسابي', 'This isn’t my account');
    byId('activateHelp').textContent = ct('داوای بەستەری نوێ لە واتسئەپ', 'طلب رابط جديد عبر واتساب', 'Request a new link on WhatsApp');
  }
  function activationHelp(event) {
    const message = ct('سڵاو، پێویستم بە بەستەرێکی نوێی چالاککردنی هەژمارەکەمە.',
      'مرحبًا، أحتاج إلى رابط جديد لتفعيل حسابي.', 'Hello, I need a new link to activate my account.');
    // Never forward the activation URL, token, password, or another person's name.
    event.currentTarget.href = SUPPORT_WHATSAPP + '?text=' + encodeURIComponent(message);
  }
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
  const clearActivationPassword = () => { byId('activatePassword').value = ''; };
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
    byId('activateHelp').hidden = false;
    byId('authLead').hidden = true;
  };
  // Customers keep the WhatsApp message as their way to the site. A link that has nothing left to do opens the
  // account where they are signed in, and after an activation it leads straight to the password.
  const activationOver = async (code) => {
    const { token } = activation;
    const session = await sb.auth.getSession().then(({ data }) => data.session, () => null);
    if (state.resetting || activation.token !== token || byId('activateForm').hidden) return;
    if (session) {
      activation.token = activation.gc = '';
      history.replaceState(null, '', '#overview');
      return enterApp(session);
    }
    if (code !== 'link_used') return activateStop(ACTIVATE_ERRORS[code]);
    leaveActivation();
    setMsg(byId('loginMsg'), ACTIVATE_ERRORS.link_used, 'success');
    if (activation.gc) byId('loginPassword').focus();
  };
  const activationProblem = async (status, code, submitting = false) => {
    if (status === 429) return activateStop(ACTIVATE_ERRORS.rate_limited, true);
    if ((status === 404 || status === 410) && ['link_used','link_invalid','link_replaced','link_expired'].includes(code)) {
      return activationOver(code);
    }
    if (submitting && status === 400 && ['short_password','long_password','weak_password','known_password'].includes(code)) {
      setMsg(byId('activateMsg'), ACTIVATE_ERRORS[code], 'error');
      byId('activatePassword').focus();
      return;
    }
    activateStop(submitting ? activateUnconfirmed : activateTemporary, true);
  };
  const activateHint = () => {
    const password = byId('activatePassword').value, length = password.length;
    const needs = length < ACTIVATE_MIN
      ? `لانیکەم ${ACTIVATE_MIN} پیت: پیتی ئینگلیزی (abc) و ژمارەی ئینگلیزی (123) پێکەوە. ئێستا: ${length}`
      : passwordNeeds(password);
    const hint = byId('activateHint');
    hint.textContent = needs || `باشە: ${length} پیت.`;
    hint.classList.toggle('is-ok', !needs);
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
    byId('activateHelp').hidden = true;
    byId('authLead').hidden = false;
    byId('activateRetry').hidden = true;
    byId('authTitle').textContent = 'چالاککردنی هەژمار';
    activationLabels();
    document.title = 'چالاککردنی هەژمار — Globall Cloud';
    setMsg(byId('activateMsg'), '');
    setMsg(byId('activateState'), 'لینکەکە دەپشکنرێت…');
    if (!token) return activationOver('link_missing');
    try {
      const { confirmed, payload, status } = await activateCall({ action: 'peek', token });
      if (activation.token !== token || byId('activateForm').hidden) return;
      if (!confirmed) return await activationProblem(status, payload?.code);
      activation.gc = payload.gc_code;
      byId('activateCode').value = activation.gc;
      byId('activateCode').size = activation.gc.length;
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
    if (passwordNeeds(password)) { setMsg(msg, passwordNeeds(password), 'error'); byId('activatePassword').focus(); return; }
    if (password.length > 128) { setMsg(msg, ACTIVATE_ERRORS.long_password, 'error'); return; }
    if (password.trim().toUpperCase() === activation.gc) { setMsg(msg, ACTIVATE_ERRORS.weak_password, 'error'); return; }
    busy(button, true);
    setMsg(msg, '');
    try {
      const token = activation.token;
      byId('activateExit').disabled = true;
      const { confirmed, payload, status } = await activateCall({ action: 'set', token, password });
      if (activation.token !== token || byId('activateForm').hidden) return;
      if (!confirmed || payload.gc_code !== activation.gc) return await activationProblem(status, payload?.reason === 'known' ? 'known_password' : payload?.code, true);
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
      byId('activateExit').disabled = false;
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
    closeParcelGallery();
    closeMobileFile();
    closeInbox();
    closeJourney();
    care?.close();
    closeDelivery();
    ++waSequence;waState=null;waForm().replaceChildren();alertCard?.reset();alertCard=null;
    clearTimeout(arrivalTimer);
    state.workspace?.controller.abort();
    state.workspace = null;
    drawMobilePrivacy();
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
      await stopAlerts();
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
  /* Where a load is: a place, a date and four steps                      */
  /* ------------------------------------------------------------------ */
  // The first and third step carry the names of the two warehouses.
  const stepsHtml = (step, from, to, dates = []) => `<ol class="load-steps">${[from, ct('لە ڕێگا', 'في الطريق', 'On the way'), to, ct('لای تۆ', 'عندك', 'With you')].map((label, i) =>
    `<li class="${i < step || step === 3 ? 'done' : i === step ? 'now' : ''}"${i === step ? ' aria-current="step"' : ''}><i></i>${esc(label)}${i <= step && dates[i] ? `<small>${ltrText(shortDay(dates[i]))}</small>` : ''}</li>`).join('')}</ol>`;
  // place is plain text; note is HTML that its builder has already escaped.
  const whereHtml = (now) => `<div class="load-where${now.tone ? ` is-${now.tone}` : ''}">${icon(now.icon)}<p><strong class="load-place">${esc(now.place)}</strong>${now.note ? `<span class="load-note">${now.note}</span>` : ''}</p></div>`;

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

  /* Tracking without an account shows the same place and steps. */
  const renderTrackResult = (payload) => {
    const shipment = payload.shipment || {};
    const events = Array.isArray(payload.events) ? payload.events : [];
    return `<article class="card">
      <header class="card-head"><div><p class="eyebrow">ژمارەی تراکینگ</p><h3 class="ltr" translate="no">${esc(shipment.tracking_id || shipment.id)}</h3></div></header>
      <div class="stack">
        <div class="load-top" translate="no">${whereHtml(shipmentNow(shipment))}${stepsHtml(shipmentStep(shipment), placeName(shipment.origin_key), placeName(shipment.dest_key || 'erbil'))}</div>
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
      state.tracked = payload;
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
    byId('greetName').textContent = name;
    byId('purchaseName').textContent = code;
    byId('copyPurchase').dataset.copy = profile.code || '';
    byId('setCode').textContent = code;
    for (const [id, value] of [['setGroup', profile.whatsapp_group_name], ['setWhatsapp', profile.whatsapp_phone]]) {
      byId(id).textContent = value || '';
      byId(id).parentElement.hidden = !value;
    }
    // The name under which a password manager keeps the new password: what the customer signs in with.
    const login = state.session?.user?.email || '';
    byId('pwUser').value = /@customers\.globall-cloud\.internal$/i.test(login) ? code : login || code;
  };

  const setCount = (key, value) => {
    $$(`[data-count="${key}"]`).forEach((node) => { node.textContent = value === null ? '—' : value > 0 ? (value > 99 ? '99+' : String(value)) : ''; });
  };

  const unreadNotifications = () => (data().notifications || []).filter((item) => !item.read_at);

  // The same number in the menu, on the home page and on the first counter of "my loads".
  const renderCounts = () => {
    const now = state.accountBlocked ? 0 : entries().filter((entry) => entry.group === 'now').length;
    setCount('shipments', loadDetailsMissing() ? null : now);
    const meta = data().inbox;
    const unread = meta?.unavailable ? null : Number.isSafeInteger(meta?.unread) ? meta.unread : unreadNotifications().length;
    setCount('notifications', state.accountBlocked ? 0 : unread);
    for (const node of $$('[data-load-count]')) {
      node.textContent = state.accountBlocked || loadDetailsMissing() ? '—' : String(now);
      node.parentElement.hidden = !now || loadDetailsMissing();
    }
  };

  const loadDetailsMissing = () => !state.accountBlocked && data().cargo_lines_unavailable === true;
  const retryLoads = () => `<div class="empty" role="status" data-load-status>
    <strong>${ct('وردەکاریی بارەکان بە تەواوی نەگەیشت.', 'تعذّر تحميل بعض تفاصيل الشحنات.', 'Some shipment details could not be loaded.')}</strong>
    <button type="button" class="btn" data-reload data-load-retry>${ft('retry')}</button></div>`;
  const cargoAccountUnavailable = () => {
    const account = data().cargo_account;
    if (data().cargo_account_unavailable === true) return true;
    if (account == null) return false;
    return !['billed_usd', 'paid_usd', 'due_usd'].every(key => {
      const value = account[key];
      return (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) && Number.isFinite(Number(value));
    });
  };
  // Home and finance use the same verified amounts. Never charge twice for an invoice.
  const renderDue = () => {
    const node = byId('kpiDue');
    if (state.accountBlocked || !state.data) { node.textContent = '—'; return; }
    const { due } = invoiceTotals(data().invoices || []);
    const invoices = Object.keys(due).filter((currency) => due[currency] > 0).map((currency) => money(due[currency], currency));
    const loads = Number(data().cargo_account?.due_usd) > 0 ? [usd(data().cargo_account.due_usd)] : [];
    const amount = (list) => list.map((value) => `<b>${ltrText(value)}</b>`).join('');
    if (cargoAccountUnavailable()) {
      const known = invoices.length ? `<p><small>${ct('پسووڵەکان', 'الفواتير', 'Invoices')}</small> ${amount(invoices)}</p>` : '';
      node.innerHTML = known + `<b class="is-open">${ft('cargoUnavailable')}</b>`;
      return;
    }
    node.innerHTML = invoices.length && loads.length
      ? `<p><small>${ct('پسووڵەکان', 'الفواتير', 'Invoices')}</small> ${amount(invoices)}</p><p><small>${ct('بارەکان', 'الشحنات', 'Loads')}</small> ${amount(loads)}</p>`
      : invoices.length || loads.length ? amount([...invoices, ...loads])
      : Number(data().cargo_account?.due_usd)<0 ? `<small>${ft('credit')}</small> <b class="is-clear">${ltrText(usd(Math.abs(data().cargo_account.due_usd)))}</b>`
      : Number(data().cargo_account?.unpriced_lines) > 0 ? `<b class="is-open">${ct('هێشتا نرخ دانەنراوە', 'لم يُحدَّد السعر بعد', 'Not priced yet')}</b>`
      : `<b class="is-clear">${ct('هیچ نەماوە', 'لا شيء مستحق', 'Nothing due')}</b>`;
  };

  // One account-wide entry on Home and My loads. No parcel, search or
  // storage information enters browser history, including on shared phones.
  let parcelPanel;
  const parcelTitle = () => ct('وێنە و تراک‌نەمبەرەکانم', 'صوري وأرقام التتبع', 'My photos and tracking');
  function renderParcelEntry() {
    const available = !state.accountBlocked && data().profile?.id && (cargoLines().length || loadDetailsMissing());
    if (parcelPanel && (!available || parcelPanel.owner !== data().profile?.id)) closeParcelGallery();
    for (const button of $$('[data-parcel-gallery]')) {
      button.hidden = !available;
      if (!available) { button.replaceChildren(); continue; }
      button.innerHTML = icon('camera') + '<span><b>' + parcelTitle() + '</b><small>' +
        ct('پشکنینی سکانی هەولێر بۆ هەر ژمارەیەک', 'تحقق من مسح كل رقم في أربيل', 'Check each number’s Erbil scan') +
        '</small></span>' + icon('arrow');
    }
  }
  function closeParcelGallery() {
    const p = parcelPanel;
    if (!p) return;
    parcelPanel = null;
    p.ui?.close();
    if (p.host.open) p.host.close();
    p.host.replaceChildren();
  }
  async function openParcelGallery() {
    const owner = data().profile?.id, w = state.workspace, host = byId('parcelGallery');
    if (!owner || !currentWorkspace(w) || state.accountBlocked || state.resetting || state.signingOut || parcelPanel) return;
    const p = parcelPanel = {owner, host};
    const active = () => parcelPanel === p && host.open && currentWorkspace(w) && owner === data().profile?.id &&
      !state.accountBlocked && !state.resetting && !state.signingOut;
    const dismiss = ct('داخستن','إغلاق','Close');
    host.innerHTML = '<div class="pg-bar"><h2 id="parcelHeading">' + parcelTitle() + '</h2>' +
      '<button type="button" class="icon-btn" aria-label="' + dismiss + '">' + icon('close') + '</button></div>' +
      '<div class="pg-content" role="status"><div class="skeleton"></div></div>';
    host.querySelector('button').onclick = closeParcelGallery;
    host.showModal();
    try {
      await import('/app/parcel-gallery.js?v=20270101-account-1');
      if (!active()) return;
      const read = (params, controller) => withDeadline(w,controller,20000,signal =>
        callFn('customer-self',{method:'POST',body:{action:'parcel_gallery',data:params},auth:'required',expectedUser:w.userId,signal}));
      const hasPhotos = cargoLines().some(r => r.dubai_photo_count || r.erbil_photo_count || r.dubai_photos?.length || r.erbil_photos?.length);
      p.ui = window.GCParcelGallery.mount({host, owner, active, read, ct, icon, esc, count, title:parcelTitle,
        date:dayText, place:placeName, dismiss:closeParcelGallery, hasPhotos});
    } catch {
      if (!active()) return;
      const box = host.querySelector('.pg-content');
      // Browsers can cache a failed module import for the life of this document.
      box.innerHTML = '<p>' + ct('وێنەکان بار نەبوون.','تعذّر تحميل الصور.','Photos could not load.') +
        '</p><button type="button" class="btn">' + ct('نوێکردنەوەی پەڕە','تحديث الصفحة','Reload page') + '</button>';
      box.querySelector('button').onclick = () => location.reload();
    }
  }

  // Loads that need an answer come first, then the newest. Two are enough here; the rest is one tap away.
  const renderHome = () => {
    renderParcelEntry();
    renderInvitation();
    renderDue();
    drawOffer();
    const box = byId('homeLoads');
    byId('allLoads').hidden = state.accountBlocked || !entries().length;
    if (state.accountBlocked) { box.replaceChildren(); return; }
    const all = entries();
    const invited = byId('erbilQuick').querySelector('[data-erbil-open]')?.dataset.erbilOpen;
    const now = all.filter((entry) => entry.group === 'now');
    const shown = (now.length ? now : all.filter((entry) => entry.group === 'receipt'))
      .filter((entry) => !entry.lines?.some((line) => line.id === invited)).slice(0, 2);
    if (loadDetailsMissing()) box.innerHTML = retryLoads() + shown.map(loadCard).join('');
    else if (shown.length) box.innerHTML = shown.map(loadCard).join('');
    else if (!all.length) box.innerHTML = noLoadsYet();
    else if (invited) box.replaceChildren();
    else box.innerHTML = empty('box', ct('ئێستا هیچ بارێکت لە ڕێگا نییە', 'لا توجد شحنات في الطريق الآن', 'Nothing is on its way right now'),
      ct('کاتێک کاڵاکەت دەگاتە کۆگا، لێرە دەیبینیت.', 'عندما تصل بضاعتك إلى المستودع ستراها هنا.', 'When your goods reach the warehouse, you will see them here.'));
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

  /* Everything the customer sees as "a load" is one entry: a load to Erbil with all of
     their goods in it, a shipment entered by staff, or a warehouse receipt that belongs to
     no shipment. The home page, the list, its counters and the search read the same entries. */
  const stamp = (value) => { const t = Date.parse(value || ''); return Number.isFinite(t) ? t : 0; };
  const latest = (rows, pick) => rows.map(pick).filter(Boolean).sort((a, b) => stamp(a) - stamp(b)).pop() || null;
  const AT_ORIGIN = ['pending', 'created', 'booked', 'received_origin', 'received', 'at_warehouse', 'stored', 'verified', 'ready'];
  const ON_WAY = ['in_transit', 'departed', 'picked_up', 'at_transit_hub', 'arrived_hub', 'customs'];
  // 0 at the origin · 1 on the way · 2 in Erbil · 3 with the customer
  const shipmentStep = (shipment) => {
    if (isDelivered(shipment)) return 3;
    const status = String(shipment.status || shipment.operational_status || '').toLowerCase();
    if (AT_ORIGIN.includes(status)) return 0;
    if (ON_WAY.includes(status)) return 1;
    if (['out_for_delivery', 'arrived'].includes(status)) return 2;
    const index = stepIndex(shipment);
    return index >= 4 ? 2 : index >= 1 ? 1 : 0;
  };
  const lineStep = (line) => line.stage === 'delivered' ? 3 : line.stage === 'erbil' ? 2
    : line.stage !== 'shipped' ? 0 : ['arrived', 'closed'].includes(line.load_status) ? 2 : 1;
  const GROUPS = ['now', 'earlier', 'receipt'];
  // The snapshot belongs to one customer response, so nothing is worked out twice.
  let entryCache = null;
  const entries = () => {
    if (entryCache) return entryCache;
    const cargo = cargoByShipment();
    const shipments = data().shipments || [];
    const known = new Set(shipments.map((shipment) => String(shipment.id)));
    const loads = byLoad(cargoLines()).map((lines) => {
      const open = lines.filter((line) => line.stage !== 'delivered');
      // What has been handed over is on the load's page. Its card is about the goods still to come.
      const shown = open.length ? open : lines;
      return { kind: 'load', id: String(lines[0].load_id || lines[0].load_code || lines[0].id), code: lines[0].load_code || '—', lines, shown,
        step: open.length ? Math.min(...open.map(lineStep)) : 3, group: open.length ? 'now' : 'earlier',
        choice: lines.find(needsChoice) || null, at: Math.max(...lines.map((line) => stamp(cargoLastAt(line)))) };
    });
    const staff = shipments.map((shipment) => ({ kind: 'shipment', id: String(shipment.id), code: shipment.tracking_id || String(shipment.id), shipment,
      cargo: cargo.get(String(shipment.id)) || [], step: shipmentStep(shipment), group: isActive(shipment) ? 'now' : 'earlier',
      at: stamp(shipment.tracking_updated_at || shipment.updated_at || shipment.created_at) }));
    // A receipt proves the day a warehouse took the goods in, not where they are now. It is never counted.
    const receipts = (data().receipts || []).filter((receipt) => !known.has(String(receipt.shipment_id || ''))).map((receipt) => ({
      kind: 'receipt', id: String(receipt.id), code: receipt.batch_code || '', receipt, group: 'receipt', at: stamp(receipt.received_at || receipt.photo_taken_at) }));
    entryCache = [...loads, ...staff, ...receipts].sort((a, b) => (GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group))
      || (Number(Boolean(b.choice)) - Number(Boolean(a.choice))) || (b.at - a.at));
    for (const entry of entryCache) entry.key = `${entry.kind}/${encodeURIComponent(entry.id)}`;
    return entryCache;
  };

  // Accept Arabic, Kurdish and Latin digits, common keyboard letter variants
  // and pasted tracking numbers with extra spaces or different hyphens.
  const searchText = value => String(value ?? '').normalize('NFKC').toLowerCase()
    .replace(/[٠-٩۰-۹]/g, d=>String(d.charCodeAt(0)&15)).replace(/ك/g,'ک').replace(/[يى]/g,'ی')
    .replace(/[\u0640\u064b-\u065f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g,'')
    .replace(/[\s‐‑‒–—−-]+/g,' ').trim();
  const searchCode = value => searchText(value).replace(/ /g,'');
  const plain = (html) => String(html || '').replace(/<[^>]*>/g, '');
  const entrySearchText = (entry) => {
    if (entry.text !== undefined) return entry.text;
    const now = entryNow(entry);
    const words = [entry.code, now.place, plain(now.note), WHERE_TILES()[entry.step + 1]?.[1]];
    const codes = [entry.code];
    if (entry.kind === 'load') {
      codes.push(...['بار', 'الشحنة', 'load'].map((word) => word + entry.code));
      for (const line of entry.lines) {
        const place = linesNow([line]);
        words.push(line.item_type, line.local_delivery?.carrier, placeName(line.origin || 'dubai'), uiText(modeLabel(line.mode || 'land')), place.place, plain(place.note));
        codes.push(line.item_type, line.gc_code, line.local_delivery?.tracking);
      }
    } else if (entry.kind === 'shipment') {
      const { shipment } = entry;
      words.push(shipment.id, placeName(shipment.origin_key), placeName(shipment.dest_key), shipment.current_location_label, shipment.cargo_description, ...entry.cargo.map((row) => row.item_name));
      codes.push(shipment.tracking_number);
    } else words.push(entryName(entry));
    entry.codes = codes.filter(Boolean).map(searchCode);
    entry.text = searchText(words.filter(Boolean).join(' '));
    return entry.text;
  };
  const WHERE_TILES = () => [
    ['all', ct('هەموو', 'الكل', 'All')], ['dubai', ct('لە کۆگا', 'في المستودع', 'In warehouse')],
    ['road', ct('لە ڕێگا', 'في الطريق', 'On the way')], ['erbil', ct('لە هەولێر', 'في أربيل', 'In Erbil')],
  ];
  const inTile = (entry, key) => entry.group === 'now' && (key === 'all' || WHERE_TILES()[entry.step + 1]?.[0] === key);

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
        const first = list.querySelectorAll('.load-open, [data-cargo-line] > summary')[previous];
        first?.focus();
        first?.scrollIntoView({ block: 'start' });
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
    const filter = loadDetailsMissing() ? 'all' : state.shipmentFilter;
    const query = searchText(state.search);
    const compact = searchCode(query);
    const tiles = byId('whereStrip');
    tiles.hidden = loadDetailsMissing() || !all.some((entry) => entry.group === 'now');
    tiles.setAttribute('aria-label', ct('بارەکانت لە کوێن؟', 'أين شحناتك؟', 'Where are your shipments?'));
    tiles.innerHTML = WHERE_TILES().map(([key, label]) => `<button type="button" data-shipment-filter="${key}" aria-pressed="${filter === key}"><b>${count(all.filter((entry) => inTile(entry, key)).length)}</b> ${esc(label)}</button>`).join('');
    // A handful of cards is quicker to look at than to search.
    byId('shipmentFind').hidden = all.length < 9 && !query;
    const rows = all.filter((entry) => (filter === 'all' || inTile(entry, filter)) && (!query || entrySearchText(entry).includes(query)
      || entry.codes.some((code) => code.includes(compact))));
    const titles = { earlier: ct('بارەکانی پێشوو', 'شحنات سابقة', 'Earlier shipments'), receipt: ct('پسوولەکانی کۆگا', 'إيصالات المستودع', 'Warehouse receipts') };
    pageList('shipmentList', `${filter}/${query}`, rows.length, 24, (list, start, end) => {
      list.insertAdjacentHTML('beforeend', rows.slice(start, end).map((entry, i) => {
        const starts = titles[entry.group] && rows[start + i - 1]?.group !== entry.group;
        return (starts ? `<h2>${titles[entry.group]}</h2>` : '') + loadCard(entry);
      }).join(''));
    });
    if (state.accountBlocked) return;
    const list = byId('shipmentList');
    if (loadDetailsMissing()) {
      list.insertAdjacentHTML('afterbegin', retryLoads());
      return;
    }
    if (Number(data().cargo_lines_total) > cargoLines().length) {
      const text=ct('ژمارەی کاڵا پیشاندراوەکان لە کۆی کاڵاکانت', 'أحدث بنود الشحن من إجمالي البنود', 'Recent shipment items shown out of your total');
      list.insertAdjacentHTML('afterbegin', `<p class="fine">${text} <bdi dir="ltr">${count(cargoLines().length)} / ${count(data().cargo_lines_total)}</bdi></p>`);
      if (!rows.length) list.insertAdjacentHTML('beforeend', empty('search',ct('هیچ ئەنجامێک لە دوایین کاڵاکاندا نییە', 'لا توجد نتائج ضمن البنود الأخيرة', 'No matches in the recent items'), ''));
      return;
    }
    if (rows.length) return;
    byId('shipmentList').innerHTML = !all.length ? noLoadsYet()
      : query ? empty('search', ct('هیچ بارێک بەم گەڕانە نەدۆزرایەوە', 'لم نعثر على شحنات', 'No matching shipments'), ct('ژمارە یان ناوی کاڵاکە بپشکنە.', 'تحقق من الرقم أو اسم البضاعة.', 'Check the number or the name of the goods.'))
      : empty('box', ct('ئێستا هیچ بارێک لێرە نییە', 'لا توجد شحنات هنا الآن', 'Nothing here right now'), '');
  };

  /* ------------------------------------------------------------------ */
  /* What is known about a load                                          */
  /* ------------------------------------------------------------------ */
  // Goods in the loads to Erbil (cargo_lines from customer-self): Dubai by land, air or sea,
  // China by air or sea, the USA by air. One line is one kind of goods of this customer in one load.
  const CARGO_ORIGIN = { dubai: 'دوبەی', china: 'چین', usa: 'ئەمریکا' };
  const placeName = (value) => String(value || '').toLowerCase() === 'usa' ? ct('ئەمریکا', 'أمريكا', 'USA') : uiText(place(value));
  // The name of a place as staff wrote it; the names of our own hubs are translated.
  const placeLabel = (value) => value ? uiText(String(value)) : '';
  const count = (value) => num(value, 0);
  const dayFormats = {};
  // "9 کانوونی یەکەم 2026", in the language of the page.
  const dayText = (value) => {
    const date = new Date(value || NaN);
    if (Number.isNaN(date.getTime())) return '';
    const locale = ct('', 'ar-IQ', 'en-GB');
    if (!locale) return fmtDate(value, false);
    dayFormats[locale] ??= new Intl.DateTimeFormat(locale, { calendar: 'gregory', numberingSystem: 'latn', timeZone: 'Asia/Baghdad', day: 'numeric', month: 'long', year: 'numeric' });
    return dayFormats[locale].format(date);
  };
  const shortDay = (value) => {
    const date = new Date(value || NaN);
    if (Number.isNaN(date.getTime())) return '';
    const part = Object.fromEntries(DATE_PARTS.formatToParts(date).map(({ type, value: v }) => [type, v]));
    return `${Number(part.day)}/${Number(part.month)}`;
  };
  const cargoReceivedOn = (line) => (Array.isArray(line.dubai_received_dates) ? line.dubai_received_dates : []).filter(Boolean).sort().pop() || null;
  const cargoLastAt = (line) => line.delivered_at || line.erbil_arrived_at || (line.stage !== 'dubai' && line.shipped_at) || cargoReceivedOn(line) || line.updated_at || line.created_at;
  const measured = (line) => Number(line.billing_unit === 'cbm' ? line.cbm : line.weight_kg) > 0;
  // How many cartons Erbil expects for this line, or 0 when that is not known.
  const expectedCartons = (line) => line.cartons && line.cartons.available !== false ? Number(line.cartons.expected) || 0 : 0;
  const scannedCartons = (line) => expectedCartons(line) ? Number(line.cartons.in_erbil) || 0 : 0;
  const allScanned = (line) => expectedCartons(line) > 0 && scannedCartons(line) >= expectedCartons(line);
  // Erbil records an arrival by weighing the goods, by scanning every carton, or both. A line counts as
  // arrived after either. Goods packed inside a sealed carton are only certain once that carton is scanned.
  const erbilCheck = (line) => {
    if (line.stage !== 'erbil') return 'pending';
    if (allScanned(line)) return 'arrived';
    if (scannedCartons(line)) return 'partial';
    return line.erbil_arrived_at && !line.packed_parcels ? 'arrived' : 'pending';
  };

  // Readiness is a property of all undelivered goods in the batch. A
  // local scan count alone cannot rule out a hold, damage or a new decision.
  const instructionRetry = () => ct('نەتوانرا هەڵبژاردنی وەرگرتنت بپشکنرێت. نوێی بکەرەوە.',
    'تعذّر التحقق من طريقة الاستلام. حدّث الصفحة.','Could not check your delivery choice. Refresh to see it.');
  const releaseNote = open => {
    if(open.some(line=>line.erbil_instruction_unavailable))return ct('شێوازی وەرگرتن پشتڕاست نەکرایەوە','طريقة الاستلام غير مؤكدة','Delivery choice unconfirmed');
    const chosen=open.find(localStage);
    const mode=localStage(chosen);
    const measuredAll=open.every(line=>measured(line) && line.erbil_arrived_at);
    const complete=open.every(line=>allScanned(line) && scannedCartons(line)===expectedCartons(line));
    const approved=measuredAll && complete && ['pickup','forward'].includes(mode) &&
      open.every(line=>line.load_status==='arrived' && line.warehouse_ready===true &&
        !line.local_delivery && line.erbil_choice===mode);
    if(approved)return mode==='pickup' ?
      ct('ئامادەیە بۆ وەرگرتن لە ئۆفیسی هەولێر','جاهز للاستلام من مكتب أربيل','Ready for pickup at the Erbil office') :
      ct('ئامادەیە بۆ گەیاندن','جاهز للتوصيل','Ready for delivery');
    if(mode==='hold' || chosen?.local_delivery)return onwardLabel(mode);
    const pending=uiText('چاوەڕێی تەواوکردنی پشکنینی کۆگا');
    if(!measuredAll || !open.every(line=>line.cartons?.available!==false))return [mode && onwardLabel(mode),pending].filter(Boolean).join(' · ');
    if(!complete && open.some(line=>expectedCartons(line)>0 && scannedCartons(line)===0)) {
      const noScans=ct('سکانی کارتۆنەکان تەواو نەبووە','لم يكتمل مسح الكراتين','Carton scans are incomplete');
      return [mode && onwardLabel(mode),noScans].filter(Boolean).join(' · ');
    }
    if(mode)return onwardLabel(mode)+' · '+pending;
    if(complete && open.every(line=>line.load_status==='arrived'))return ct(
      'سکان تەواوە. شێوازی وەرگرتن هەڵبژێرە.',
      'اكتمل المسح. اختر طريقة الاستلام.',
      'Scanning is complete. Choose how to receive your goods.');
    return pending;
  };

  // Where these goods are now. place is plain text; note is HTML with every value escaped.
  const linesNow = (lines) => {
    const open = lines.filter((line) => line.stage !== 'delivered');
    if (!open.length) return { icon: 'check', tone: 'ok', place: uiText('گەیەنرا'), note: esc(dayText(latest(lines, (line) => line.delivered_at))) };
    if (open.every((line) => line.local_delivery)) {
      const line = open.find((row) => localStage(row) === 'returned') || open[0];
      return { icon: 'truck', tone: localStage(line) === 'returned' ? 'warn' : '', place: onwardLabel(localStage(line)),
        note: `${esc(line.local_delivery.carrier)} · ${ltrText(line.local_delivery.tracking)}` };
    }
    const checks = open.map(erbilCheck);
    const step = Math.min(...open.map(lineStep));
    if (checks.every((check) => check === 'arrived')) {
      const more = releaseNote(open);
      return { icon: 'pin', place: uiText('گەیشتە هەولێر'), note: [dayText(latest(open, (line) => line.erbil_arrived_at)), more].filter(Boolean).map(esc).join(' · ') };
    }
    if (checks.some((check) => check !== 'pending')) {
      // Cartons are only added up when every one of them belongs to a single line.
      const known = open.every((line) => expectedCartons(line) && !line.shared_cartons);
      const all = known ? sum(open, expectedCartons) : 0;
      const here = known ? open.reduce((total, line, i) => total + (checks[i] === 'arrived' ? expectedCartons(line) : scannedCartons(line)), 0) : 0;
      return { icon: 'pin', tone: 'warn', place: uiText('بەشێکی کاڵاکەت گەیشتووە'), note: here && here < all
        ? `${ltrText(`${count(here)} / ${count(all)}`)} ${esc(uiText('کارتۆن گەیشتووەتە هەولێر'))}${step === 2 ? ` · ${ltrText(count(all - here))} ${esc(uiText('چاوەڕێی پشکنین'))}` : ''}`
        : esc(uiText('چاوەڕێی پشکنینی کارتۆنەکان')) };
    }
    if (step === 2) return { icon: 'pin', place: uiText('چاوەڕێی پشکنین لە هەولێر'),
      note: esc(uiText(open.every((line) => line.stage === 'shipped') ? 'چاوەڕێی دابەزاندن و کێشانە' : 'چاوەڕێی پشکنینی کارتۆنەکان')) };
    const from = placeName(open[0].origin || 'dubai');
    if (step === 1) {
      const left = dayText(latest(open, (line) => line.shipped_at));
      return { icon: modeIcon(open[0].mode || 'land'), place: ct('لە ڕێگایە بۆ هەولێر', 'في الطريق إلى أربيل', 'On the way to Erbil'),
        note: left ? esc(ct(`لە ${from} بەڕێکەوت ${left}`, `غادرت ${from} ${left}`, `Left ${from} ${left}`)) : '' };
    }
    const came = dayText(latest(open, cargoReceivedOn));
    return { icon: 'warehouse', place: ct(`لە کۆگای ${from}`, `في مستودع ${from}`, `In the ${from} warehouse`),
      note: esc(came ? ct(`گەیشتە کۆگا ${came}`, `وصلت إلى المستودع ${came}`, `Reached the warehouse ${came}`) : ct('چاوەڕێی بارکردنە بۆ هەولێر', 'بانتظار التحميل إلى أربيل', 'Waiting to be loaded for Erbil')) };
  };

  // A shipment entered by staff. Hubs and paperwork on the way are "on the way"; the place staff wrote stays visible.
  const shipmentNow = (shipment) => {
    const status = String(shipment.status || shipment.operational_status || '').toLowerCase();
    const step = shipmentStep(shipment);
    const when = dayText(shipment.tracking_updated_at || shipment.updated_at);
    if (step === 3) return { icon: 'check', tone: 'ok', place: uiText('گەیەنرا'), note: esc(when) };
    if (!isActive(shipment)) return { icon: 'close', tone: 'off', place: uiText('هەڵوەشێنراوە'), note: esc(when) };
    const from = placeName(shipment.origin_key), to = placeName(shipment.dest_key || 'erbil');
    const note = [placeLabel(shipment.current_location_label), when].filter(Boolean).map((part) => `<bdi>${esc(part)}</bdi>`).join(' · ');
    if (status === 'on_hold') return { icon: 'alert', tone: 'warn', place: uiText('وەستێنراوە'), note };
    if (step === 2) return { icon: 'pin', place: status === 'out_for_delivery' ? uiText('بۆ گەیاندن') : ct(`گەیشتە ${to}`, `وصلت إلى ${to}`, `Arrived in ${to}`), note };
    if (step === 1) return { icon: modeIcon(shipment.transport_mode), place: ct(`لە ڕێگایە بۆ ${to}`, `في الطريق إلى ${to}`, `On the way to ${to}`), note };
    return { icon: 'warehouse', place: ct(`لە کۆگای ${from}`, `في مستودع ${from}`, `In the ${from} warehouse`), note };
  };
  const entryNow = (entry) => entry.now ||= entry.kind === 'load' ? linesNow(entry.shown) : entry.kind === 'shipment' ? shipmentNow(entry.shipment)
    : { icon: 'warehouse', place: ct('وەرگیرا لە کۆگا', 'استُلمت في المستودع', 'Received at the warehouse'),
      note: [placeLabel(entry.receipt.location || entry.receipt.source_warehouse || entry.receipt.warehouse), dayText(entry.receipt.received_at || entry.receipt.photo_taken_at)].filter(Boolean).map((part) => `<bdi>${esc(part)}</bdi>`).join(' · ') };

  const goodsNames = (names) => {
    const list = [...new Set(names.filter(Boolean))];
    if (!list.length) return ct('کاڵا', 'بضاعة', 'Goods');
    return list.slice(0, 3).join(' · ') + (list.length > 3 ? ` +${list.length - 3}` : '');
  };
  const entryName = (entry) => entry.kind === 'load' ? goodsNames(entry.shown.map((line) => line.item_type))
    : entry.kind === 'shipment' ? goodsNames(entry.cargo.length ? entry.cargo.map((row) => row.item_name) : [entry.shipment.cargo_description])
    : uiText('پسوولەی کۆگا');
  const lineCartons = (line) => Number(line.boxes || 0) + Number(line.shared_cartons || 0);
  // Several kinds of goods can lie in one carton. One line of the load counts it, the others only name it as shared.
  // When a line that counts packed cartons is handed over and no longer shown, the total is not known: 0 says nothing.
  const totalCartons = ({ shown, lines }) => shown.some((line) => Number(line.shared_cartons) > 0) &&
    lines.some((line) => !shown.includes(line) && Number(line.packed_cartons || 0) > Number(line.shared_cartons || 0)) ? 0 : sum(shown, (line) => line.boxes);
  const entryCartons = (entry) => entry.kind === 'load' ? totalCartons(entry)
    : entry.kind === 'shipment' ? Number(entry.shipment.box_count || entry.shipment.carton_count) || 0
    : Math.max(1, Number(entry.receipt.carton_count || entry.receipt.cartons?.length || 1));
  const cartonText = (value) => `${ltrText(count(value))} ${ct('کارتۆن', 'كرتون', Number(value) === 1 ? 'carton' : 'cartons')}`;
  // Some goods come in pieces, without cartons.
  const inPieces = (line) => !lineCartons(line) && Number(line.pieces) > 0;
  const quantityText = (cartons, pieces) => [cartons ? cartonText(cartons) : '',
    pieces ? ltrText(count(pieces)) + ' ' + ct('دانە', 'قطعة', Number(pieces) === 1 ? 'piece' : 'pieces') : ''].filter(Boolean).join(' · ');
  // The separate item breakdown already lists the contents of sealed cartons.
  const loosePieces = (line) => line.packed_parcels ? 0 : Number(line.pieces || 0);
  const amountText = (line) => quantityText(lineCartons(line), loosePieces(line)) || '—';
  const entryCode = (entry) => entry.kind === 'load' ? `${ct('بار', 'الشحنة', 'Load')} ${ltrText(entry.code)}` : entry.code ? ltrText(entry.code) : '';
  const entryHead = (entry, detail) => `<span class="load-head"><b><bdi translate="no">${esc(entryName(entry))}</bdi></b> <small>${[entryCode(entry), detail].filter(Boolean).join(' · ')}</small></span>`;
  const entrySteps = (entry, dates) => entry.group === 'receipt' ? '' : entry.kind === 'load'
    ? stepsHtml(entry.step, placeName(entry.lines[0].origin || 'dubai'), placeName('erbil'), dates)
    : stepsHtml(entry.step, placeName(entry.shipment.origin_key), placeName(entry.shipment.dest_key || 'erbil'), dates);
  const askText = () => ct('چۆنی وەردەگریت؟ هەڵیبژێرە', 'كيف تستلمها؟ اختر', 'How will you receive it? Choose');

  // One card for each load: what, where, and one button only when we need an answer.
  const loadCard = (entry) => {
    const cartons = entryCartons(entry);
    const pieces = entry.kind === 'load' ? sum(entry.shown, loosePieces) : 0;
    return `<article class="load-card${entry.choice ? ' is-asking' : ''}" data-load="${esc(entry.key)}">
      <a class="load-open" href="#${esc(entry.key)}">${entryHead(entry, quantityText(cartons, pieces))}${whereHtml(entryNow(entry))}${arrivalSlot(entry)}${entrySteps(entry)}</a>
      ${entry.choice ? `<button type="button" class="btn primary" data-erbil-open="${esc(entry.choice.id)}">${askText()}</button>` : ''}
    </article>`;
  };
  const noLoadsYet = () => empty('box', ct('هێشتا هیچ بارێکت نییە', 'ليست لديك شحنات بعد', 'You have no shipments yet'),
    ct('کاتێک کاڵاکەت دەگاتە کۆگا، لێرە دەیبینیت.', 'عندما تصل بضاعتك إلى المستودع ستراها هنا.', 'When your goods reach the warehouse, you will see them here.'),
    `<a class="btn primary" href="#requests">${icon('plus')}${ct('باری نوێ', 'شحنة جديدة', 'New shipment')}</a>`);

  /* ------------------------------------------------------------------ */
  /* The choice of how to receive, and the receipt code                  */
  /* ------------------------------------------------------------------ */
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
    const id=view.button.dataset.onward;
    const line=cargoLines().find(row=>row.id===id);
    if (state.accountBlocked || !view.customer || view.customer!==data().profile?.id ||
        (id && (!line || line.load_id!==view.load || !canChoose(line)))) {
      closeJourney();
      return;
    }
    if (!id) { closeJourney(); return; }
    const focus=view.body.contains(document.activeElement) ? document.activeElement : null;
    const top=view.body.getBoundingClientRect().top;
    return () => {
      if (openJourney!==view) return;
      const button=$$('#loadBody [data-onward]').find(b=>b.dataset.onward===id);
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
    const item=button.dataset.journey||button.dataset.onward;
    closeJourney();
    if(same){
      renderPendingList(state.view);
      // The page may have been drawn again while the panel was open. Stay on the same row.
      if(!button.isConnected){
        const rows=$$(button.dataset.onward?'#loadBody [data-onward]':'#loadBody [data-journey]');
        (rows.find(row=>(row.dataset.onward||row.dataset.journey)===item)||rows[0])?.focus({preventScroll:true});
      }
      return;
    }
    const w=state.workspace;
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
          for(const line of cargoLines())if(affected.has(line.id)){line.erbil_choice=mode;line.warehouse_ready=false;delete line.local_delivery;}
          entryCache=null;
          renderHome();
          pendingLists.add('shipments').add('load');
          // The open form stays. Only what the page says about the load changes around it.
          const entry=pageEntry(),top=byId('loadBody').querySelector('.load-top');
          if(entry&&top)top.innerHTML=loadTop(entry);
          for(const b of $$('#loadBody [data-onward]'))if(affected.has(b.dataset.onward)){
            b.dataset.choice=mode;
            b.className='go-row';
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
  const canChoose = line => !line.erbil_instruction_unavailable && line.load_status==='arrived' && line.stage==='erbil' && !line.delivered_at;
  // Ask only while there is no answer, or when the local carrier brought the goods back.
  const needsChoice = line => canChoose(line) && (!localStage(line) || localStage(line)==='returned');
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
    byId('deliverySettings').open=false;
    byId('deliveryBook').replaceChildren();
  }
  function showDelivery(){
    const row=byId('deliverySettings');
    row.hidden=!data().profile?.id || !!state.accountBlocked;
    if(row.hidden || deliveryPanel && deliveryPanel.id!==data().profile?.id)closeDelivery();
  }
  async function deliveryPreferences(value,w,id,signal){
    if(!currentWorkspace(w)||!id||data().profile?.id!==id||state.accountBlocked)throw Error('account');
    const result=await callFn('customer-self',{method:'POST',auth:'required',expectedUser:w.userId,signal,
      body:{action:'delivery_preferences',data:{customer:id,value}}});
    if(!currentWorkspace(w)||data().profile?.id!==id||state.accountBlocked||state.resetting||state.signingOut||
        result?.ok!==true||!result.preferences)throw Error('unavailable');
    return result.preferences;
  }
  async function openDelivery(){
    if(deliveryPanel)return;
    const host=byId('deliveryBook'),w=state.workspace,id=data().profile?.id;
    if(!id||!currentWorkspace(w)||state.view!=='settings'||state.accountBlocked)return closeDelivery();
    const panel={controller:new AbortController(),id};
    deliveryPanel=panel;
    const active=()=>deliveryPanel===panel&&currentWorkspace(w)&&state.view==='settings'&&id===data().profile?.id&&
      !state.accountBlocked&&!state.resetting&&!state.signingOut;
    const inApp=()=>data().notification_preferences?.in_app_enabled!==false;
    host.textContent=ct('چاوەڕێ بکە…','يرجى الانتظار…','Please wait…');
    try{
      const [module]=await Promise.all([import('/app/customer-delivery.js?v=20261221-delivery-1'),loadChoiceStyles()]);
      if(active())panel.ui=module.mount({host,active,inApp,call:v=>deliveryPreferences(v,w,id,panel.controller.signal),
        changed(enabled){
          if(!active())return;
          if(!enabled){data().erbil_notice=null;renderHome();}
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
      <div><button type="button" class="btn primary" data-erbil-open="${esc(line.id)}">${ct('پێداچوونەوە و هەڵبژاردن','مراجعة واختيار','Review options')}</button>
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
      if(data().erbil_notice?.token===n.token){data().erbil_notice=null;renderHome();}
    }catch{
      if(!btn.isConnected||!currentWorkspace(w))return;
      const msg=btn.closest('.erbil-invite').querySelector('small');
      msg.hidden=false;
      msg.textContent=ct('دووبارە هەوڵ بدەوە.','حاول مجدداً.','Please try again.');
      btn.disabled=false;
    }
  }
  function renderInvitation() {
    const box = byId('erbilQuick'), notice = data().erbil_notice;
    box.innerHTML = state.accountBlocked ? '' : combineNotice(notice, notice && cargoLines().find(line=>line.id===notice.item));
    box.hidden = !box.childElementCount;
  }
  // One answer covers the whole load. Until there is one it is the page's main button; afterwards a quiet row.
  function onwardAction(group){
    if(group.some(row=>row.erbil_instruction_unavailable))return '<div class="gce-entry" translate="no" role="status">'+
      '<p>'+esc(instructionRetry())+'</p><button type="button" class="btn" data-reload data-choice-retry>'+esc(ft('retry'))+'</button></div>';
    const asking=group.find(needsChoice), item=asking||group.find(canChoose);
    if(!item)return '';
    return '<div class="gce-entry" data-parcel-detail translate="no">'+
      '<button type="button" class="'+(asking?'btn primary':'go-row')+'" data-onward="'+esc(item.id)+'" data-choice="'+esc(localStage(item)||'')+'" aria-expanded="false">'+
      (asking?'':icon('truck'))+'<strong>'+esc(asking?askText():onwardLabel(localStage(item)))+'</strong></button>'+
      '<div class="gcj-body" data-journey-body hidden></div></div>';
  }
  window.addEventListener('pagehide',closeJourney);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)openJourney?.panel?.clear()});
  /* ------------------------------------------------------------------ */
  /* The page of one load                                                */
  /* ------------------------------------------------------------------ */
  const cargoLines = () => (Array.isArray(data().cargo_lines) ? data().cargo_lines : []);
  const isNum = (value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
  const ltrText = (value) => `<bdi class="ltr" translate="no">${esc(value)}</bdi>`;
  // Keep whole-dollar labels compact and show both cents on fractional amounts.
  const usdCents = new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  const usd = (value) => '$' + (Number.isInteger(Number(value)) ? num(value,0) : usdCents.format(Number(value)));
  const iqd = (value) => `${num(value, 0)} IQD`;
  const sum = (rows, pick) => rows.reduce((total, row) => total + (Number(pick(row)) || 0), 0);
  const cargoPhotos = (urls, total, label) => {
    const shown = (Array.isArray(urls) ? urls : []).map(safeUrl).filter(Boolean);
    const all = Math.max(Number(total) || 0, shown.length);
    if (!all) return '';
    const note = !shown.length ? ' · ئێستا بەردەست نین، دواتر نوێی بکەرەوە'
      : all > shown.length ? ` · دوایین ${ltrText(count(shown.length))} پیشان دراوە` : '';
    return `<div class="cargo-photos"><p class="fine"><strong>${esc(label)}</strong> · ${ltrText(count(all))} وێنە${note}</p>${shown.length ? photosHtml(shown, label) : ''}</div>`;
  };
  // Open one private, current-customer page at a time. Keep the existing
  // preview on network failure and never pass a URL or customer id as input.
  async function loadCargoPhotos(host, skip = 0) {
    const w = state.workspace, item = host.dataset.goodsGallery;
    if (!item || host.hasAttribute('aria-busy') || !currentWorkspace(w)) return;
    const current = () => host.isConnected && currentWorkspace(w) && !state.accountBlocked && !state.signingOut && !state.resetting;
    const status = host.querySelector('[data-gallery-status]');
    host.setAttribute('aria-busy', 'true');
    status.textContent = ct('هێنانی وێنەکان…', 'تحميل الصور…', 'Loading photos…');
    try {
      const result = await callFn('customer-self', { method:'POST', auth:'required', expectedUser:w.userId,
        body:{action:'cargo_photos', data:{item,skip}} });
      if (!current()) return;
      const g = result?.gallery;
      if (!result?.ok || g?.skip !== skip || !Number.isSafeInteger(g.total) || !Array.isArray(g.photos) ||
          !g.photos.length || g.photos.length > 24 || skip + g.photos.length > g.total ||
          g.photos.some((p,i) => p?.index !== skip + i || !safeUrl(p?.url))) throw Error('gallery');
      const end = skip + g.photos.length;
      const previous = ct('پێشوو','السابق','Previous'), next = ct('دواتر','التالي','Next');
      const gallery = host.querySelector('[data-gallery-body]');
      gallery.innerHTML = '<div class="photo-grid cargo-photo-codes">' + g.photos.map(p => {
        const label = p.stage === 'erbil' ? ct('هەولێر','أربيل','Erbil') : ct('وەرگرتن','الاستلام','Received');
        return '<div><a href="' + esc(p.url) + '" target="_blank" rel="noopener noreferrer"><img loading="lazy" alt="' +
          esc(label + ' ' + (p.index + 1)) + '" src="' + esc(p.url) + '"></a>' + ltrText(p.tracking || '—') +
          '<small>' + esc(label) + ' · ' + (p.index + 1) + '</small></div>';
      }).join('') + '</div>' + (g.total > 24 ? '<div class="actions"><button class="btn" type="button" data-gallery-page="' +
        Math.max(0, skip - 24) + '"' + (skip ? '' : ' disabled') + '>' + previous + '</button>' +
        ltrText((skip + 1) + '–' + end + ' / ' + g.total) + '<button class="btn" type="button" data-gallery-page="' +
        end + '"' + (end < g.total ? '' : ' disabled') + '>' + next + '</button></div>' : '');
      status.textContent = ct('وێنە و تراک نەمبەر','الصور وأرقام التتبع','Photos and tracking') + ' · ' + g.total;
      host.querySelector('[data-gallery-retry]').hidden = true;
      if (host.dataset.page !== undefined) host.scrollIntoView({ block:'start' });
      host.dataset.page = String(skip);
    } catch {
      if (!current()) return;
      status.textContent = ct('هەموو وێنەکان بار نەبوون.', 'لم تُحمّل كل الصور.', 'Some photos could not load.');
      const retry = host.querySelector('[data-gallery-retry]');
      retry.dataset.galleryPage = String(skip);
      retry.hidden = false;
    } finally { host.removeAttribute('aria-busy'); }
  }
  // Rows that open in place stay open when the account refreshes or the language changes.
  const openFolds = new Set();
  const fold = (key, name, label, body, attributes = '') => `<details class="fold" data-fold="${esc(key)}"${attributes}${openFolds.has(key) ? ' open' : ''}>
    <summary>${icon(name)}<span>${label}</span></summary><div class="fold-body">${body}</div></details>`;
  const fact = (label, value, attributes = '') => `<div${attributes}><dt>${esc(label)}</dt> <dd>${value}</dd></div>`;
  const small = (html) => `<small>${html}</small>`;

  const weightFact = (lines) => {
    const known = lines.filter((line) => isNum(line.weight_kg)), first = lines.filter((line) => isNum(line.dubai_weight_kg) && Number(line.dubai_weight_kg) > 0);
    const waiting = small(esc(uiText('چاوەڕێی کێشان')));
    if (known.length) return fact(uiText('کێش'), ltrText(`${num(sum(known, (line) => line.weight_kg))} kg`) + (known.length < lines.length ? ` ${waiting}` : ''));
    if (first.length && first.length === lines.length) return fact(uiText('کێشی سەرەتایی'), `${ltrText(`${num(sum(first, (line) => line.dubai_weight_kg))} kg`)} ${small(esc(placeName(lines[0].origin || 'dubai')))}`);
    return lines[0].billing_unit === 'cbm' ? '' : fact(uiText('کێش'), waiting);
  };
  const volumeFact = (lines) => {
    if (lines[0].billing_unit !== 'cbm') return '';
    const known = lines.filter((line) => isNum(line.cbm)), waiting = small(esc(uiText('چاوەڕێی پێوان')));
    return fact(uiText('قەبارە'), known.length ? ltrText(`${num(sum(known, (line) => line.cbm), 3)} CBM`) + (known.length < lines.length ? ` ${waiting}` : '') : waiting);
  };
  const paidState = (lines) => {
    const states = [...new Set(lines.map((line) => line.payment_status || 'unpaid'))];
    return states.length === 1 ? states[0] : 'partial';
  };
  // The price, how it was worked out and whether it is paid. Without a price it says when there will be one.
  const priceFact = (lines) => {
    const label = ct('نرخ', 'السعر', 'Price'), byCbm = lines[0].billing_unit === 'cbm';
    const later = byCbm ? ct('دوای پێوان لە هەولێر', 'بعد القياس في أربيل', 'After measuring in Erbil') : ct('دوای کێشان لە هەولێر', 'بعد الوزن في أربيل', 'After weighing in Erbil');
    const priced = lines.filter((line) => isNum(line.amount_usd));
    if (!priced.length) return fact(label, small(esc(later)));
    const [line] = priced, paid = paidState(priced);
    const units = byCbm ? isNum(line.cbm) && `${num(line.cbm, 3)} CBM` : isNum(line.weight_kg) && `${num(line.weight_kg)} kg`;
    const how = lines.length === 1 && units && isNum(line.rate_usd_per_kg) ? ltrText(`${units} × ${usd(line.rate_usd_per_kg)}`) : '';
    const dinar = priced.every((row) => isNum(row.amount_iqd)) ? ltrText(iqd(sum(priced, (row) => row.amount_iqd))) : '';
    const rest = lines.length - priced.length;
    return `<div class="price${paid === 'paid' ? ' is-paid' : ''}"><dt>${esc(label)} ${small([esc(uiText(statusLabel(paid))), how].filter(Boolean).join(' · '))}</dt>
      <dd>${ltrText(usd(sum(priced, (row) => row.amount_usd)))} ${small([dinar, rest ? `+ ${ltrText(count(rest))} ${esc(later)}` : ''].filter(Boolean).join(' · '))}</dd></div>`;
  };
  const lineFacts = (line) => {
    const days = (Array.isArray(line.dubai_received_dates) ? line.dubai_received_dates : []).filter(Boolean).sort();
    const from = placeName(line.origin || 'dubai');
    return `<dl class="load-facts">
      ${inPieces(line) ? '' : fact(uiText('کارتۆن'), ltrText(count(lineCartons(line))))}
      ${line.packed_parcels ? fact(uiText('پارسێلی ئەم جۆرە لە ناو کارتۆن'), ltrText(count(line.packed_parcels)), ' data-packed-count')
        + fact(uiText('کارتۆنی داخراو'), ltrText(count(line.packed_cartons)) + (line.shared_cartons ? ` ${small(esc(uiText('هاوبەش لەگەڵ جۆرێکی تر')))}` : '')) : ''}
      ${Number(line.pieces) > 0 ? fact(uiText('دانە'), ltrText(count(line.pieces))) : ''}
      ${volumeFact([line])}${weightFact([line])}${priceFact([line])}
      ${days.length > 1 ? fact(ct(`وەرگرتن لە ${from}`, `الاستلام في ${from}`, `Received in ${from}`), days.slice(-6).map((value) => ltrText(shortDay(value))).join(' · ')) : ''}
      ${line.delivered_at && line.delivery_receiver ? fact(ct('وەرگر', 'المستلم', 'Received by'), `<bdi translate="no">${esc(line.delivery_receiver)}</bdi>`) : ''}
    </dl>`;
  };
  // Cartons scanned in Erbil: "98 / 100". Goods recorded there without scanning need no empty bar.
  const cartonBar = (line) => {
    const all = expectedCartons(line), here = scannedCartons(line);
    if (!all || !(Number(line.cartons.labelled) > 0) || ['dubai', 'delivered'].includes(line.stage) || (!here && erbilCheck(line) === 'arrived')) return '';
    return `<div class="cargo-cartons${allScanned(line) ? ' is-complete' : ''}">${icon('pin')}<p>${ltrText(`${count(here)} / ${count(all)}`)} ${esc(uiText('کارتۆن گەیشتووەتە هەولێر'))}${here < all ? ` · ${ltrText(count(all - here))} ${esc(uiText('چاوەڕێی پشکنین'))}` : ''}</p><i style="--done:${Math.floor(Math.min(100, here * 100 / all))}%"></i></div>`;
  };
  const localLeg = (line) => line.local_delivery ? `<p class="local-leg">${icon('truck')}<span>${esc(onwardLabel(localStage(line)))} · <bdi translate="no">${esc(line.local_delivery.carrier)}</bdi></span> <span>${ct('تراکی ناوخۆ', 'التتبع المحلي', 'Local tracking')} · ${ltrText(line.local_delivery.tracking)}</span></p>` : '';
  const lineRows = (line) => {
    const total = ['dubai', 'erbil', 'delivery'].reduce((all, stage) => all + Math.max(Number(line[`${stage}_photo_count`]) || 0, line[`${stage}_photos`]?.length || 0), 0);
    const goods = Math.max(Number(line.dubai_photo_count) || 0, line.dubai_photos?.length || 0) +
      Math.max(Number(line.erbil_photo_count) || 0, line.erbil_photos?.length || 0);
    const goodsHtml = cargoPhotos(line.dubai_photos, line.dubai_photo_count, `وێنەکانی ${CARGO_ORIGIN[line.origin] || CARGO_ORIGIN.dubai}`)
      + cargoPhotos(line.erbil_photos, line.erbil_photo_count, 'وێنەکانی هەولێر');
    return (total ? fold(`photos/${line.id}`, 'camera', `${ct('وێنەکانی بار', 'صور الشحنة', 'Photos')} <bdi class="ltr">(${count(total)})</bdi>`,
      (goods ? '<div data-goods-gallery="' + esc(line.id) + '"><p class="fine" role="status" data-gallery-status></p>' +
        '<button type="button" class="btn" data-gallery-retry hidden>' + ct('دووبارە هەوڵدان','إعادة المحاولة','Retry') +
        '</button><div data-gallery-body>' + goodsHtml + '</div></div>' : '')
      + cargoPhotos(line.delivery_photos, line.delivery_photo_count, 'وێنەی گەیاندن'), ' data-photos') : '')
      + `<div class="row-panel" data-parcel-detail><button type="button" class="go-row" data-journey="${esc(line.id)}" aria-expanded="false">${icon('shield')}<span>${esc(uiText('ڕێڕەوی پارسێل و کۆدی وەرگرتن'))}</span></button>
        <div class="gcj-body" data-journey-body translate="no" hidden></div></div>`;
  };
  // gc-case-ui.js answers these buttons. They stay hidden until it is there, so a tap always does something.
  const problemRow = (source, id) => `<div data-care-actions translate="no"${care ? '' : ' hidden'}><button type="button" class="go-row" data-own-label data-open-care="new" data-target="${esc(`${source}/${id}`)}">${icon('chat')}<span>${ct('کێشەیەکم هەیە', 'لديّ مشكلة', 'I have a problem')}</span></button></div>`;
  const historyLink = (source, id) => `<div class="history-link" data-care-actions translate="no"${care ? '' : ' hidden'}><button type="button" data-open-care="activity" data-source="${esc(source)}" data-item="${esc(id)}">${window.GCCare?.t('parcelHistory') || ''}</button></div>`;
  const lineFold = (line) => fold(`line/${line.id}`, 'box',
    `<b><bdi translate="no">${esc(line.item_type || ct('کاڵا', 'بضاعة', 'Goods'))}</bdi></b> <small>${amountText(line)} · ${esc(linesNow([line]).place)}${line.stage === 'delivered' && line.delivered_at ? ` ${esc(dayText(line.delivered_at))}` : ''}</small>`,
    localLeg(line) + cartonBar(line) + lineFacts(line) + lineRows(line) + historyLink('cargo', line.id), ` data-cargo-line="${esc(line.id)}"`);

  const loadTop = (entry) => {
    const day = (pick) => entry.kind === 'load' ? latest(entry.shown, pick) : null;
    return whereHtml(entryNow(entry)) + arrivalSlot(entry)
      + entrySteps(entry, [day(cargoReceivedOn), day((line) => line.shipped_at), day((line) => line.erbil_arrived_at), day((line) => line.delivered_at)]);
  };
  const pageCard = (entry, body) => `<article class="load-card is-page">${entryHead(entry)}<div class="load-top">${loadTop(entry)}</div>${body}</article>`;
  // One kind of goods is shown as it is. Several are added up, and each opens on its own row.
  const loadPage = (entry) => {
    const { shown, lines } = entry;
    const [line] = shown, one = shown.length === 1;
    const rows = one ? lines.filter((row) => row !== line) : [...shown, ...lines.filter((row) => !shown.includes(row))];
    const cartons = totalCartons(entry);
    const totals = one ? localLeg(line) + cartonBar(line) + lineFacts(line) : `<dl class="load-facts">
      ${fact(ct('جۆری کاڵا', 'أنواع البضاعة', 'Kinds of goods'), ltrText(count(shown.length)))}
      ${cartons ? fact(uiText('کارتۆن'), ltrText(count(cartons))) : ''}
      ${sum(shown, (row) => row.pieces) ? fact(uiText('دانە'), ltrText(count(sum(shown, (row) => row.pieces)))) : ''}
      ${volumeFact(shown)}${weightFact(shown)}${priceFact(shown)}</dl>`;
    const invoice = lines.some((row) => isNum(row.amount_usd)) ? `<a class="go-row" href="#finance">${icon('file')}<span>${ct('پسووڵە', 'الفاتورة', 'Invoice')}</span></a>` : '';
    const collect = lines.some((row) => !row.erbil_instruction_unavailable && erbilCheck(row) === 'arrived' && !row.local_delivery && !['hold','forward'].includes(row.erbil_choice));
    const office = collect ? `<a class="go-row" href="#address/erbil">${icon('pin')}<span>${ct('ناونیشانی ئۆفیسی هەولێر', 'عنوان مكتب أربيل', 'Erbil office address')}</span></a>` : '';
    return {
      html: `<div class="load-page"${one ? ` data-cargo-line="${esc(line.id)}"` : ''}>${pageCard(entry, onwardAction(lines) + totals)}${one ? lineRows(line) : ''}</div>
        <div class="load-page">${one ? '' : '<div id="loadLines" class="load-lines"></div>'}${office}${invoice}${problemRow('cargo', line.id)}${one ? '<div id="loadLines" class="load-lines"></div>' + historyLink('cargo', line.id) : ''}</div>`,
      rows,
    };
  };

  const mapEmbed = (lat, lng) => {
    const la = Number(lat);
    const lo = Number(lng);
    if (!Number.isFinite(la) || !Number.isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) return '';
    const d = 0.6;
    const bbox = [lo - d, la - d / 2, lo + d, la + d / 2].map((v) => v.toFixed(4)).join(',');
    return `<iframe class="map-frame" title="شوێنی بار لەسەر نەخشە" loading="lazy" referrerpolicy="no-referrer" src="https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&amp;layer=mapnik&amp;marker=${la.toFixed(5)},${lo.toFixed(5)}"></iframe>`;
  };
  // A shipment entered by staff: the same card, then what belongs to it.
  const shipmentPage = (entry) => {
    const { shipment, cargo, id } = entry;
    const related = (key) => (data()[key] || []).filter((item) => String(item.shipment_id) === id);
    const events = related('events').sort((a, b) => stamp(b.occurred_at) - stamp(a.occurred_at));
    const [packages, docs, invoices, receipts, pods] = ['packages', 'documents', 'invoices', 'receipts', 'pods'].map(related);
    const lat = shipment.current_lat ?? events.find((e) => e.lat != null)?.lat;
    const lng = shipment.current_lng ?? events.find((e) => e.lng != null)?.lng;
    const totalKnown = shipment.total_amount != null && !shipment.is_consolidated;
    const cartons = entryCartons(entry);
    const list = (key, name, label, rows, html, attributes = '') => rows.length ? fold(key, name, `${label} <bdi class="ltr">(${count(rows.length)})</bdi>`, `<div class="stack">${rows.map(html).join('')}</div>`, attributes) : '';
    return `<div class="load-page">
      ${pageCard(entry, `<dl class="load-facts">
        ${cartons ? fact('کارتۆن', ltrText(count(cartons))) : ''}
        ${Number(shipment.items_count) > 0 ? fact('دانە', ltrText(count(shipment.items_count))) : ''}
        ${Number(shipment.weight_kg) > 0 ? fact('کێش', ltrText(`${num(shipment.weight_kg)} kg`)) : ''}
        ${Number(shipment.volume_cbm) > 0 ? fact('قەبارە', ltrText(`${num(shipment.volume_cbm, 3)} CBM`)) : ''}
        ${totalKnown ? fact('کۆی تێچوو', ltrText(money(shipment.total_amount, shipment.currency))) + fact('دراو', ltrText(money(shipment.paid_amount, shipment.currency))) : ''}
      </dl>`)}
      ${shipment.is_consolidated ? '<div class="banner">ئەمە بارێکی کۆکراوەیە؛ تەنها کاڵا و زانیاریی تایبەت بە هەژماری خۆت پیشان دەدرێت.</div>' : ''}
      <section class="card"><header class="card-head"><h3>مێژووی جووڵە</h3></header>${timelineHtml(events)}${mapEmbed(lat, lng)}</section>
      ${list('goods', 'box', 'کاڵاکانت', cargo, (row) => `<div class="row-item"><strong${row.item_name ? ' translate="no" dir="auto"' : ''}>${esc(row.item_name || 'کاڵا')}</strong><div class="meta">${Number(row.quantity_pc) > 0 ? `<span>${esc(count(row.quantity_pc))} pc</span>` : ''}${Number(row.box_count) > 0 ? `<span>${esc(count(row.box_count))} box</span>` : ''}${Number(row.weight_kg) > 0 ? `<span dir="ltr">${esc(num(row.weight_kg))} kg</span>` : ''}${row.notes ? `<span translate="no" dir="auto">${esc(row.notes)}</span>` : ''}</div></div>`)}
      ${list('packages', 'box', 'پاکێجەکان', packages, (p) => `<div class="row-item"><div class="row"><strong class="ltr" translate="no">${esc(p.package_code || 'Package')}</strong><span class="pill">${esc(p.package_type || 'carton')}</span></div><div class="meta"><span translate="no" dir="auto">${esc(p.description || '')}</span>${p.weight_kg != null ? `<span dir="ltr">${esc(num(p.weight_kg))} kg</span>` : ''}</div></div>`)}
      ${list('receipts', 'warehouse', 'پسوولەی کۆگا', receipts, (r) => `<div class="row-item"><div class="row"><strong translate="no">${esc(r.batch_code || 'Receipt')}</strong><small class="muted">${esc(fmtDate(r.received_at))}</small></div><div class="meta"><span>${esc(r.location || r.warehouse || '')}</span></div>${photosHtml(r.photos, 'بەڵگەی کۆگا')}</div>`)}
      ${list('invoices', 'wallet', ft('invoices'), invoices, (inv) => `<div class="row-item"><div class="row"><button type="button" class="fin-link" data-fin-detail="${esc(inv.id)}"><bdi>${esc(inv.invoice_number || ft('invoice'))}</bdi></button>${finPill(inv.status)}</div><div class="meta">${finMoney(inv, inv.total)}<span>${ft('balance')} ${isBillable(inv) ? finMoney(inv, invoiceDue(inv)) : '—'}</span></div>${invoiceButton(inv)}</div>`)}
      ${list('documents', 'file', 'بەڵگەنامەکان', docs, documentHtml)}
      ${list('pods', 'check', 'بەڵگەی گەیاندن', pods, podHtml)}
      ${entry.group === 'now' || entry.step === 3 ? problemRow('shipment', id) + historyLink('shipment', id) : ''}
    </div>`;
  };
  const receiptPage = (entry) => {
    const { receipt } = entry;
    const photos = (Array.isArray(receipt.photos) ? receipt.photos : []).map(safeUrl).filter(Boolean);
    const cartons = Array.isArray(receipt.cartons) ? receipt.cartons : [];
    const total = Math.max(1, Number(receipt.carton_count || cartons.length || 1));
    return `<div class="load-page" data-receipt="${esc(receipt.id)}">
      ${pageCard(entry, `<dl class="load-facts">
        ${fact('کارتۆن', ltrText(count(total)))}
        ${Number(receipt.weight_actual) > 0 ? fact('کێش', ltrText(`${num(receipt.weight_actual)} kg`)) : ''}
        ${receipt.gc_code_detected || receipt.gc_code ? fact('کۆدی GC', ltrText(receipt.gc_code_detected || receipt.gc_code)) : ''}
      </dl>
      ${cartons.length ? `<div class="cartons" aria-label="کۆدی کارتۆنەکان">${cartons.slice(0, 60).map((carton) => `<span translate="no">${esc(carton.carton_code || `${carton.carton_index || ''}/${carton.carton_total || total}`)}</span>`).join('')}${cartons.length > 60 ? `<span>+${cartons.length - 60}</span>` : ''}</div>` : ''}
      ${receipt.notes ? `<p class="muted" translate="no" dir="auto">${esc(receipt.notes)}</p>` : ''}
      ${photos.length ? photosHtml(photos, 'بەڵگەی وەرگرتن') : '<p class="fine">وێنەی بەستراو بەردەست نییە.</p>'}`)}
      <a class="go-row" href="#messages">${icon('chat')}<span>${ct('نامە بۆ ستاف', 'مراسلة الفريق', 'Message our team')}</span></a>
    </div>`;
  };
  const pageEntry = () => {
    const { name, id } = pageAddress();
    return (id && state.data && !state.accountBlocked && entries().find((entry) => entry.kind === name && entry.id === id)) || null;
  };
  const renderLoad = () => {
    pendingLists.delete('load');
    releaseList('loadLines');
    const host = byId('loadBody');
    const entry = pageEntry();
    setFinHeading();
    if (state.accountBlocked) { host.replaceChildren(); return; }
    if (!entry) {
      // Old links and failed reads never disclose or forward the URL's identifier.
      const help=`<a class="btn primary" href="#shipments">${ct('هەموو بارەکانم','كل شحناتي','All my shipments')}</a>
        <a class="btn ghost" href="#messages">${ct('نامە بۆ ستاف','مراسلة الفريق','Message our team')}</a>`;
      host.innerHTML = loadDetailsMissing() ? retryLoads() + '<div class="actions">' + help + '</div>' :
        empty('search', ct('ئەم بارە نەدۆزرایەوە', 'لم نعثر على هذه الشحنة', 'This shipment was not found'),
          ct('ئەم لینکە لە لیستی بارەکانتدا نییە. دەتوانیت لە لیستەکەت بگەڕێیت یان لە ستاف بپرسیت.',
             'لا تظهر هذه الشحنة في قائمتك. ابحث في شحناتك أو تواصل مع الفريق.',
             'This link does not match a shipment in your list. Search your shipments or contact our team.'), help);
      return;
    }
    if (entry.kind !== 'load') { host.innerHTML = entry.kind === 'receipt' ? receiptPage(entry) : shipmentPage(entry); care?.labels(); return; }
    const { html, rows } = loadPage(entry);
    host.innerHTML = html;
    pageList('loadLines', entry.key, rows.length, 12, (list, start, end) => {
      list.insertAdjacentHTML('beforeend', rows.slice(start, end).map(lineFold).join(''));
      care?.labels();
    });
  };

  // Scope the receipt search to this exact account response. A locale
  // change can redraw the same response, a refresh or sign-out cannot
  // carry the previous customer's search into a different account.
  const receiptFilters = new WeakMap(), receiptsPerPage = 8;
  const receiptTerm = value => searchCode(value).replace(/[,٬/]/g, '').replace(/٫/g,'.');
  const receiptControls = recent => `<div class="fin-receipt-tools">
    <label class="field"><span>${ft(recent ? 'searchRecent' : 'searchReceipts')}</span>
      <input type="search" data-receipt-search dir="auto" maxlength="90" autocomplete="off" placeholder="${ft('receiptHint')}"></label>
    <div class="fin-receipt-pages">
      <button type="button" class="btn ghost" data-receipt-prev>${ft('prevReceipts')}</button>
      <span role="status" aria-atomic="true" data-receipt-range></span>
      <button type="button" class="btn ghost" data-receipt-next>${ft('nextReceipts')}</button>
    </div>
    <button type="button" class="btn ghost" data-receipt-clear hidden>${ft('clearReceipts')}</button>
  </div>`;
  function bindReceiptSearch(box, acc) {
    const input = box.querySelector('[data-receipt-search]');
    if (!input) return;
    const items = box.querySelectorAll('.cargo-payments li');
    const prev = box.querySelector('[data-receipt-prev]'), next = box.querySelector('[data-receipt-next]');
    const range = box.querySelector('[data-receipt-range]'), reset = box.querySelector('[data-receipt-clear]');
    const selection = receiptFilters.get(acc) || { value:'', offset:0 };
    receiptFilters.set(acc, selection);
    input.value = selection.value;
    // Search the available window, including receipts beyond the first
    // page. Keep matching separate from the authoritative balance and PDF.
    const keys = acc.payments.map(p => [
      p.load_code,p.received_on,finDate(p.received_on,false),p.currency,p.method,ft(p.method),
      p.amount,Number(p.amount).toFixed(2),p.amount_usd,isNum(p.amount_usd) ? Number(p.amount_usd).toFixed(2) : ''
    ].filter(value => value != null).map(receiptTerm));
    function display(offset) {
      const term = receiptTerm(input.value);
      const matches = keys.map(fields => !term || fields.some(field => field.includes(term)));
      const count = matches.filter(Boolean).length;
      const start = Math.max(0,Math.min(offset,Math.floor((count-1)/receiptsPerPage)*receiptsPerPage));
      selection.value = input.value;
      selection.offset = start;
      let seen = 0;
      items.forEach((item, i) => {
        item.hidden = !matches[i] || seen < start || seen >= start+receiptsPerPage;
        if (matches[i]) seen++;
      });
      prev.hidden = next.hidden = count <= receiptsPerPage;
      prev.disabled = !start;
      next.disabled = start+receiptsPerPage >= count;
      reset.hidden = !input.value;
      range.innerHTML = count ? ltrText(`${num(start+1,0)}–${num(Math.min(start+receiptsPerPage,count),0)} / ${num(count,0)}`) : ft('noReceipts');
    }
    input.addEventListener('input', () => display(0));
    reset.addEventListener('click', () => { input.value='';display(0);input.focus(); });
    prev.addEventListener('click', () => display(selection.offset-receiptsPerPage));
    next.addEventListener('click', () => display(selection.offset+receiptsPerPage));
    display(selection.offset);
  }

  // What the customer owes for cargo and the payments they made (cargo_account from customer-self).
  const renderCargoAccount = () => {
    const acc = data().cargo_account;
    const payments = Array.isArray(acc?.payments) ? acc.payments : [];
    const box = byId('finCargo'), opened = box.querySelector('details')?.open;
    if (!state.accountBlocked && state.data && cargoAccountUnavailable()) {
      box.hidden = false;
      box.innerHTML = `<p class="eyebrow">${ft('cargo')}</p><strong role="status">${ft('cargoUnavailable')}</strong>
        <p class="fine">${ft('cargoRetryHint')}</p>
        <button type="button" class="btn" data-reload data-cargo-retry>${ft('retry')}</button>`;
      return;
    }
    box.hidden = state.accountBlocked || !state.data || !hasCharges();
    if (box.hidden) { box.replaceChildren(); return; }
    const items = entries().filter(e=>e.kind==='load' && e.lines.length).sort((a,b)=>b.at-a.at);
    const charges = items.flatMap(e=>e.lines);
    // customer-self has a bounded detail window. Show individual priced lines
    // rather than attributing an incomplete subtotal to a load.
    const incomplete = loadDetailsMissing();
    const partial = Number(acc.lines)>charges.length || items.length>6 || items.some(e=>e.lines.length>4);
    const recent = Number.isSafeInteger(acc.payment_count) && acc.payment_count > payments.length;
    const shown = num(payments.length, 0) + (recent ? ' / ' + num(acc.payment_count, 0) : '');
    const links=items.slice(0,6).map(entry=>{
      const label=placeName(entry.lines[0].origin);
      const values=entry.lines.map(line=>{
        const priced=isNum(line.amount_usd);
        return `<span class="fin-line"><bdi dir="auto">${esc(line.item_type || ft('item'))}</bdi>
          <b>${priced?ltrText(usd(line.amount_usd)):`<small>${ft('waitingPrice')}</small>`}</b></span>`;
      });
      return `<a class="fin-load" href="#${esc(entry.key)}">
        <span class="fin-load-head"><b>${ft('load')} ${ltrText(entry.code)}</b><span>${esc(label)} ${icon('arrow')}</span></span>
        ${values.slice(0,4).join('')}
        ${values.length>4?`<span class="fine">${ft('more')} (${num(values.length-4,0)})</span>`:''}
      </a>`;
    }).join('');
    const pending=Number(acc.unpriced_lines)>0;
    box.hidden=!(links || payments.length || pending || partial || incomplete);
    if (box.hidden) { box.replaceChildren(); return; }
    box.innerHTML = `
      ${pending?`<p class="fin-unpriced">${ltrText(num(acc.unpriced_lines,0))} ${ft('unpriced')}</p>`:''}
      ${incomplete?retryLoads():''}
      ${links||(partial&&!incomplete)?`<div class="fin-load-list">
        <header class="card-head"><h3>${ft(partial?'newestItems':'chargeDetails')}</h3><a class="fin-link" href="#shipments">${ft('seeLoads')}</a></header>
        ${partial&&!incomplete?`<p class="fine">${ft('noRecent')}</p>`:''}
        ${links}</div>`:''}
      ${payments.length ? `<details class="cargo-payments" ${opened ? 'open' : ''}><summary>${ft(recent ? 'recentPayments' : 'loadReceipts')} (${ltrText(shown)})</summary>
        ${payments.length > receiptsPerPage ? receiptControls(recent) : ''}
        <ul>${payments.map(payment => {
          const date = finDate(payment.received_on, false);
          const amount = payment.currency === 'IQD' ? money(payment.amount, 'IQD') : usd(payment.amount);
          const reference = [payment.load_code,date,amount].filter(Boolean).join(' · ');
          return `<li><div class="fin-receipt-info">
            <div><strong>${ltrText(amount)}</strong>
              ${payment.currency === 'IQD' && isNum(payment.amount_usd) ? `<small>${ltrText(usd(payment.amount_usd))}</small>` : ''}</div>
            <span>${esc(date)}</span>
            <small>${esc(ft(payment.method) || ft('other'))}${payment.load_code ? ` · ${ft('load')} ${ltrText(payment.load_code)}` : ''}</small></div>
            ${payment.id && Number(payment.amount) > 0 ? pdfControl('cargo_receipt',payment.id,reference) : ''}</li>`;
        }).join('')}</ul></details>` : ''}`;
    bindReceiptSearch(box,acc);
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
  // On "my loads": what is still to reach a warehouse, and the way to add more.
  const renderPrealertStrip = () => {
    const strip = byId('prealertStrip');
    const waiting = prealerts().filter((row) => row.status === 'waiting').length;
    const number = ltrText(count(waiting));
    strip.hidden = !waiting;
    strip.innerHTML = `${icon('clock')}<span>${ct(`${number} ژمارەی تراکینگت چاوەڕوانی گەیشتنە بە کۆگا`, `${number} من أرقام التتبع بانتظار الوصول إلى المستودع`,
      `${number} tracking ${waiting === 1 ? 'number is' : 'numbers are'} waiting to reach the warehouse`)}</span>`;
  };
  const renderPrealerts = () => {
    const card = byId('prealertCard');
    if (state.accountBlocked) { card.hidden = true; byId('prealertStrip').hidden = true; return; }
    card.hidden = false;
    const rows = prealerts();
    const waiting = rows.filter((row) => row.status === 'waiting');
    const received = rows.filter((row) => row.status === 'received');
    const count = byId('prealertCount');
    count.hidden = !waiting.length;
    count.textContent = `${num(waiting.length, 0)} چاوەڕوان`;
    renderPrealertStrip();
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

  const renderQuotes = () => {
    const quotes = data().quotes || [];
    if (quotes.some(q => q.status === 'quoted' && q.valid_until && new Date(q.valid_until) > new Date())) byId('requestHistory').open = true;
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
    doc_cargo_receipt: ['وەسڵی پارەدانی بار','إيصال دفع الشحن','Cargo payment receipt'],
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
    doc_cargo_paid: ['پارەدانەکانی بار','مدفوعات الشحن','Cargo payments'],
    doc_receipt_info: ['ئەم وەسڵە تەنها بڕی وەرگیراو لەو بەروارەدا پشتڕاست دەکاتەوە. بۆ باڵانسی ئێستا کشفی هەژمار ببینە.','يثبت هذا الإيصال المبلغ المستلم في التاريخ المذكور. للاطلاع على الرصيد الحالي راجع كشف الحساب.','This receipt records the amount received on the date shown. See your account statement for the current balance.'],
    doc_summary_info: ['لیستی پارەدان و جووڵەکان بۆ وردەکارییە و دووبارە لە کۆی هەژمار هەژمار ناکرێت.','تُعرض المدفوعات والحركات للتفصيل ولا تُحتسب مرة أخرى ضمن الإجماليات.','Payments and account activity are listed for reference and are counted only once.'],
    finance: ['پارە و پسووڵە', 'المدفوعات والفواتير', 'Payments and invoices'],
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
    cargoUnavailable: ['باڵانسی بار بەردەست نییە', 'رصيد الشحن غير متاح', 'Cargo balance unavailable'],
    cargoRetryHint: ['نەتوانرا حسابی بارەکان پشتڕاست بکرێتەوە. بۆ بینینی باڵانس و وەسڵەکان دووبارە هەوڵ بدەوە.', 'تعذّر التحقق من حساب الشحن. أعد المحاولة لعرض الرصيد والإيصالات.', 'We couldn’t verify your cargo account. Retry to see your balance and receipts.'],
    recentPayments: ['دوایین پارەدانەکان', 'أحدث الدفعات', 'Most recent payments'],
    cargo: ['کرێی بارەکان', 'رسوم الشحن', 'Shipment charges'],
    unpriced: ['جۆری کاڵا هێشتا نرخی بۆ دانەنراوە و لە کۆی گشتیدا نییە.', 'من بنود الشحن لم تُسعّر بعد وليست ضمن الإجمالي.', 'cargo items are awaiting pricing and excluded from the total.'],
    credit: ['باڵانسی زیادە', 'رصيد دائن', 'Credit balance'],
    noDebt: ['قەرزت نییە', 'لا يوجد رصيد مستحق', 'Nothing due'],
    load: ['بار', 'شحنة', 'Load'],
    loadCharges: ["کرێی بارەکان","رسوم الشحن","Shipment charges"],
    charged: ["کۆی کرێ","إجمالي الرسوم","Total charges"],
    pricedOnly: ["کۆی ئەو کاڵایانەی نرخ دانراون.","تشمل الرسوم البنود المسعّرة فقط.","Charges include priced items only."],
    invoiceOnly: ["بڕەکانی سەرەوە لە پسووڵەکانن.","المبالغ أعلاه تخص الفواتير.","Amounts above cover invoices."],
    loadsLabel: ["بارەکان","الشحنات","Shipments"],
    loadsCredit: ["باڵانسی زیادەی بارەکان","رصيد دائن للشحنات","Shipment credit"],
    waitingPrice: ["چاوەڕێی نرخ","بانتظار التسعير","Awaiting pricing"],
    noCharges: ["هێشتا هیچ کرێیەک تۆمار نەکراوە.","لم تُسجّل أي رسوم بعد.","No charges recorded yet."],
    noRecent: ["کۆی کرێ و پارەدانەکان بۆ هەموو بارەکانتە. لێرە دوایین ڕیزەکان پیشان دەدرێن.","الإجمالي يشمل كل الشحنات والمدفوعات. تظهر هنا أحدث البنود فقط.","Totals cover all shipments and payments. Only recent items are listed here."],
    mixedScope: ["پسووڵەکان لەگەڵ کرێی بارەکان کۆ ناکرێنەوە تا هیچ بڕێک دوو جار نەژمێردرێت.","لا نضيف الفواتير إلى رسوم الشحن حتى لا نحتسب أي مبلغ مرتين.","Invoice amounts are shown alongside shipment charges to avoid counting the same charge twice."],
    searchReceipts: ['گەڕان لە وەسڵەکان','البحث في الإيصالات','Search receipts'],
    searchRecent: ['گەڕان لە دوایین وەسڵەکان','البحث في أحدث الإيصالات','Search recent receipts'],
    receiptHint: ['ژمارەی بار، بەروار یان بڕ','رقم الشحنة أو التاريخ أو المبلغ','Load, date or amount'],
    clearReceipts: ['پاککردنەوەی گەڕان','مسح البحث','Clear search'],
    prevReceipts: ['پێشوو','السابق','Previous'],
    nextReceipts: ['دواتر','التالي','Next'],
    noReceipts: ['هیچ وەسڵێک نەدۆزرایەوە','لا توجد إيصالات مطابقة','No matching receipts'],
    loadReceipts: ["وەسڵەکانی پارەدان","إيصالات الدفع","Payment receipts"],
    receiptInvoices: ["پارەدانی پسووڵەکان","دفعات الفواتير","Invoice payments"],
    seeLoads: ["بینینی بارەکانم","عرض شحناتي","View my shipments"],
    unpaidInvoices: ['پسووڵەی ماوە','فواتير مستحقة','Unpaid invoices'],
    shipmentReceipts: ['وەسڵەکانی بار','إيصالات الشحن','Shipment receipts'],
    chargeDetails: ["وردەکاریی کرێی بار","تفاصيل رسوم الشحن","Shipment charge details"],
    newestItems: ["دوایین کاڵاکان","أحدث البنود","Recent items"],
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
    const entry = state.view === 'load' ? pageEntry() : null;
    const [title, sub] = fin ? [ft('finance'), ft('subtitle')] : entry?.kind === 'load' ? [`بار ${entry.code}`, VIEWS.load[1]] : VIEWS[state.view];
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
    for (const node of $$('[data-view="finance"], #payDialog, #finDetail')) {
      node.lang = financeLang;
      node.dir = finDir();
    }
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
  const pdfControl=(kind,id='',reference='')=>{
    const title=ft('doc_'+kind);
    return `<button type="button" class="btn ghost" translate="no" data-fin-pdf="${kind}" data-record="${esc(id)}"
      ${reference ? `aria-label="${esc(title+' PDF · '+reference)}" title="${esc(title)}"` : ''}>
      ${reference ? icon('download') : esc(title)} <bdi dir="ltr">PDF</bdi></button>`;
  };
  const exportable=item=>item?.id&&['issued','partially_paid','overdue','paid'].includes(invoiceStatus(item));
  let activeExport=null,releasePdf=null;
  const makePdf=(document,lang,signal)=>new Promise((resolve,reject)=>{
    const worker=new Worker('/app/finance-pdf-worker.js?v=20261226-docs-2');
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
    const label=[...target.childNodes],lang=financeLang;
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
      // The statement service can return the full list of verified receipts
      // with no charge summary before the first shipment. Include credit only
      // when both reads agree, even if the portal shows just one recent page.
      const rec=snapshot.record;
      if (kind==='statement' && !rec.cargo && rec.cargo_payments?.length) {
        const account=data().cargo_account;
        const seen=new Set();
        let cents=0;
        for (const receipt of rec.cargo_payments) {
          const paid=Math.round(Number(receipt.amount_usd)*100);
          if (!receipt.id || receipt.load_code || seen.has(receipt.id) || receipt.amount_usd==null ||
              !Number.isSafeInteger(paid) || paid<0) throw new Error('incomplete statement');
          cents+=paid;
          seen.add(receipt.id);
        }
        if (!Number.isSafeInteger(cents) || cargoAccountUnavailable() || account?.lines!==0 ||
            account.payment_count!==seen.size || account.billed_usd!==0 || account.paid_usd!==cents/100 ||
            account.due_usd!==-cents/100 || !account.payments.every(p=>seen.has(p.id))) throw new Error('changed statement');
        rec.cargo={total:0,paid:cents/100,due:0,credit:cents/100,currency:'USD',unpriced:0};
      }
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
      target.replaceChildren(...label);
      target.disabled=false;
      if(activeExport===target)activeExport=null;
      if(!status.hasChildNodes())status.remove();
    }
  };
  const renderInvoiceList = () => {
    if (!state.data || state.accountBlocked) return;
    const invoices = data().invoices || [];
    const term = searchCode(byId('finSearch').value);
    const filter = byId('finFilter').value;
    const rows = invoices.filter(item => {
      if (term && ![item.invoice_number, item.receipt_no].some(s => searchCode(s).includes(term))) return false;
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
      : '';
    return moves.length;
  };
  const hasCharges = () => {
    const account = data().cargo_account;
    return !!account && !cargoAccountUnavailable() && (Number(account.lines) > 0 ||
      Number(account.unpriced_lines) > 0 || Number(account.billed_usd) > 0 || Number(account.paid_usd) > 0 ||
      Number(account.due_usd) !== 0 || !!account.payments?.length);
  };

  // Keep billable invoices available, including different currencies. A
  // receipt may cover a whole account, so amounts on load cards are never
  // used to reconstruct a balance or added to a separate invoice total.
  const renderAmount = (id, totals) => {
    const node = byId(id);
    const hasInvoices = Object.keys(totals).length > 0;
    const primary = hasCharges();
    const field = {finDue:'due_usd',finPaid:'paid_usd',finBilled:'billed_usd'}[id];
    const amount = primary ? Number(data().cargo_account[field]) : 0;
    const isDue = id === 'finDue';
    const credit = isDue && amount < 0;
    const pending = primary && Number(data().cargo_account.unpriced_lines) > 0 && amount === 0 && id !== 'finPaid';
    const labels = node.closest('.kpi').querySelector('.kpi-label');
    const mixed = primary && hasInvoices;
    labels.dataset.finText = isDue ? credit && !mixed ? 'credit' : 'balance'
      : id === 'finPaid' ? 'paidTotal' : mixed ? 'total' : primary ? 'charged' : 'billed';
    labels.textContent=ft(labels.dataset.finText);
    const invoiceAmounts = formatBuckets(totals).split(' · ');
    const invoices = invoiceAmounts.map(item => `<span>${esc(item)}</span>`).join('<span class="fin-separator"> · </span>');
    node.classList.toggle('fin-multi', invoiceAmounts.length > 1);
    node.classList.toggle('fin-sources',mixed);
    node.closest('.kpi').classList.toggle('fin-credit',credit && !mixed);
    if (!primary) {
      node.innerHTML=invoices;
      return;
    }
    const value=pending ? `<bdi class="fin-pending" dir="auto">${ft('waitingPrice')}</bdi>` : ltrText(usd(Math.abs(amount)));
    const shipment=`<span data-fin-load-total class="${credit?'is-clear':''}">${mixed?`<small dir="auto">${ft(credit?'loadsCredit':'loadsLabel')}</small>`:''}${value}</span>`;
    node.innerHTML=shipment+(mixed ? `<span data-fin-bill-total><small dir="auto">${ft('invoices')}</small><bdi dir="ltr">${invoices}</bdi></span>` : '');
  };
  // The customer may have a long invoice list before the cargo receipts.
  // Rebuild these links from the same response as the totals and the list.
  const financeActions = () => {
    const buttons = [], cargo = byId('finCargo');
    const due = (data().invoices || []).filter(item=>invoiceDue(item)>0).length;
    const action = (key,label) => buttons.push(`<button type="button" class="btn ghost" data-fin-go="${key}">${label}</button>`);
    if (due) action('due',ft('unpaidInvoices')+' '+ltrText(num(due,0)));
    if (!cargo.hidden && hasCharges()) {
      if (data().invoices?.length && cargo.querySelector('.fin-load-list,.fin-unpriced')) action('loads',ft('chargeDetails'));
      if (cargo.querySelector('.cargo-payments')) action('receipts',ft('shipmentReceipts'));
    }
    buttons.push(pdfControl('statement'));
    return buttons.join('');
  };
  const goFinance = key => {
    if (!state.data || state.accountBlocked) return;
    let section;
    if (key==='due') {
      byId('finFilter').value='due';
      byId('finSearch').value='';
      renderInvoiceList();
      section=byId('invoiceList').closest('.card');
    } else if (key==='receipts') {
      const fold=byId('finCargo').querySelector('.cargo-payments');
      if (!fold) return;
      fold.open=true;
      section=fold.querySelector('summary');
    } else if (key==='loads') section=byId('finCargo');
    if (!section || section.closest('[hidden]')) return;
    if (section.tagName!=='SUMMARY') section.tabIndex=-1;
    section.focus({preventScroll:true});
    section.scrollIntoView({block:'start'});
  };
  const displayFinanceSections = (available, invoices, payments, moves) => {
    const card = id=>byId(id).closest('.card');
    const bills=card('invoiceList'), receipts=card('paymentList'), ledger=card('ledgerList');
    bills.hidden=available && !invoices;
    receipts.hidden=!available || !payments;
    ledger.hidden=!available || !moves;
    const row=receipts.parentElement;
    row.hidden=receipts.hidden && ledger.hidden;
    row.classList.toggle('fin-one',receipts.hidden || ledger.hidden);
    const heading=receipts.querySelector('h3');
    heading.dataset.finText=available && hasCharges() ? 'receiptInvoices' : 'payments';
    heading.textContent=ft(heading.dataset.finText);
    const scope=byId('finExport').parentElement.querySelector('.fine');
    const hasBills=available && (data().invoices||[]).some(isBillable);
    const mixed=hasBills && hasCharges();
    const key=!available ? '' : cargoAccountUnavailable() ? (hasBills?'invoiceOnly':'')
      : mixed ? 'mixedScope' : hasCharges() ? (Number(data().cargo_account.unpriced_lines)>0?'pricedOnly':'')
      : invoices ? 'scope' : 'noCharges';
    scope.hidden=!key;
    scope.dataset.finText=key;
    scope.textContent=key ? ft(key) : '';
    byId('finExport').innerHTML=available ? financeActions() : '';
    byId('finExport').parentElement.hidden=!available;
    const metrics=byId('finDue').closest('.kpis');
    metrics.hidden=available && !hasBills && !hasCharges();
  };
  const renderFinance = () => {
    localizeFinance();
    if(state.accountBlocked||!state.data)releasePdf?.();
    renderCargoAccount();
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
      byId('paymentList').replaceChildren();
      byId('ledgerList').replaceChildren();
      displayFinanceSections(false,0,0,0);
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
    }).join('') : '';
    displayFinanceSections(true,invoices.length,payments.length,renderMoves());
  };

  // Only open a specific record when it is present in this customer's current
  // portal response. A notification body or URL is never an ownership claim.
  const noticeLink = item => {
    if (item.archived) return '';
    const lineId = item.cargo_id || /^cargo:([^:]+):/.exec(String(item.event_key || ''))?.[1];
    // A departure is about a whole load and names it in its address.
    const loadId = /^\/#load\/([\w-]+)$/.exec(String(item.action_url || ''))?.[1];
    const entry = (lineId && entries().find(row => row.lines?.some(line => String(line.id) === String(lineId))))
      || (loadId && entries().find(row => row.kind === 'load' && row.id === loadId))
      || (item.shipment_id && entries().find(row => row.kind === 'shipment' && row.id === String(item.shipment_id)))
      || (item.receipt_id && entries().find(row => row.kind === 'receipt' && row.id === String(item.receipt_id)));
    if (entry) return '<a class="btn ghost sm" href="#'+esc(entry.key)+'" translate="no">'+
      ct('بینین','عرض','View')+' '+ltrText(entry.code || '')+'</a>';
    const url = loadId ? '/#cargo' : String(item.action_url || '');
    const hash = url.replace(/^\/?#/,'');
    if (!/^(?:\/#|#)[A-Za-z]+$/.test(url) ||
        (!Object.hasOwn(VIEWS,hash) && !Object.hasOwn(LEGACY_HASHES,hash))) return '';
    return '<a class="btn ghost sm" href="#'+esc(hash)+'">'+uiText('بینین')+'</a>';
  };

  const notificationHtml = (item) => {
    const unread = !item.read_at;
    const photos = !item.archived && Array.isArray(item.receipt_photos) ? item.receipt_photos : [];
    const body = item.archived
      ? ct('وردەکاریی ئەم بارە ئێستا بەردەست نییە.', 'تفاصيل هذه الشحنة غير متاحة الآن.', 'Details for this shipment are no longer available.')
      : uiText(String(item.body || '').replace(/\\n/g, '\n').trim());
    const link = noticeLink(item);
    const read = unread ? `<button type="button" class="btn sm" data-read="${esc(item.id)}" translate="no">${icon('check')}${ct('وەک خوێندراو نیشان بدە','تحديد كمقروء','Mark as read')}</button>` : '';
    return `<article class="row-item notice-item${unread ? ' is-unread' : ''}" tabindex="-1">
      <div class="row"><strong translate="no">
        ${unread ? `<span class="notice-dot" role="img" aria-label="${ct('نەخوێندراوە','غير مقروء','Unread')}"></span>` : ''}
        ${item.archived ? ct('ئاگادارکردنەوەی پێشووی بار','إشعار شحنة سابق','Past cargo update') : `${text(uiText(item.title || 'ئاگادارکردنەوە'))}`}
      </strong><small class="muted">${esc(relTime(item.created_at))}</small></div>
      ${body ? `<p class="body" translate="no">${text(body)}</p>` : ''}
      ${photosHtml(photos, 'بەڵگەی وەرگرتن')}
      ${read || link ? `<div class="actions">${link}${read}</div>` : ''}
    </article>`;
  };

  let inboxPanel = null;
  const closeInbox = () => {
    inboxPanel?.ui?.close();
    inboxPanel=null;
    for (const id of ['inboxTools','inboxStatus','inboxPages','notificationList']) byId(id).replaceChildren();
    byId('inboxPages').hidden=true;
  };
  const renderNotifications = () => {
    const owner = data().profile?.id, workspace=state.workspace;
    if (!currentWorkspace(workspace) || state.accountBlocked || !owner || state.view!=='notifications') {
      if (inboxPanel || state.accountBlocked) closeInbox();
      return;
    }
    if (inboxPanel && inboxPanel.owner===owner && inboxPanel.workspace===workspace) {
      inboxPanel.ui?.sync();
      return;
    }
    closeInbox();
    // A browser can briefly receive the pre-upgrade dashboard during a rollout.
    // Never send a batch request unless the server advertised inbox support.
    if (!data().inbox) {
      const old = data().notifications || [];
      byId('notificationList').innerHTML=old.length ? old.map(item=>notificationHtml(item)).join('') :
        empty('bell','هیچ ئاگادارکردنەوەیەک نییە','کاتێک نوێکارییەک هەبێت لێرە پیشان دەدرێت.');
      return;
    }
    const panel=inboxPanel={owner,workspace};
    const active=()=>panel===inboxPanel && currentWorkspace(workspace) && data().profile?.id===owner &&
      !state.accountBlocked && !state.resetting && !state.signingOut && state.view==='notifications';
    byId('notificationList').innerHTML='<div class="skeleton"></div>';
    import('/app/customer-inbox.js?v=20261226-inbox-1').then(({mount})=>{
      if (!active()) return;
      panel.ui=mount({
        host:byId('customerInbox'),account:data,customer:owner,active,
        call:(action,values,controller)=>withDeadline(workspace,controller,15000,
          signal=>customerApi(action,values,signal)),
        renderRow:item=>notificationHtml(item),
        changed:({rows,meta},ids,at)=>{
          if (!active()) return;
          const current=data();
          if (meta.filter==='all' && meta.before===null) {
            current.notifications=rows;
            current.inbox=meta;
          } else {
            // Keep the overview on the newest page when inspecting older rows.
            for (const item of current.notifications) if (ids.includes(item.id)) item.read_at=at;
            Object.assign(current.inbox,{total:meta.total,cargo:meta.cargo,unread:meta.unread});
          }
          renderCounts();
        },
      });
      panel.ui.sync();
    }).catch(()=>{
      if (!active()) return;
      closeInbox();
      byId('inboxStatus').innerHTML='<button type="button" class="btn sm" data-reload>'+uiText('دووبارە هەوڵ بدەوە')+'</button>';
    });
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
  // Shown under the invoices, and only when staff published something.
  const renderDocuments = () => {
    for (const [list, card, rows, html] of [['documentList', 'docsCard', data().documents || [], documentHtml], ['podList', 'podsCard', data().pods || [], podHtml]]) {
      byId(list).innerHTML = rows.map(html).join('');
      byId(card).hidden = !rows.length;
    }
  };

  // The combined app uses a new support thread for a verified deletion
  // request. Never reuse a conversation, retry a write or erase client data.
  // The app opens the regular portal. Only a deliberate visit from the account
  // deletion instructions adds a request form. No extra controls on normal visits.
  const inMobileApp = () => /(?:^|\s)GloballCloudMobile\/1\./.test(navigator.userAgent);
  const deletionEntry = new URL(location.href).searchParams.get('gc_action') === 'delete';
  function mountDeletionRequest() {
    if (!deletionEntry || byId('mobilePrivacy')) return;
    const account = byId('accountCard');
    if (!account) return;
    const panel = document.createElement('template');
    panel.innerHTML = `
      <section id="mobilePrivacy" translate="no" aria-labelledby="mobilePolicy" hidden>
        <div class="actions">
          <a class="btn" id="mobilePolicy" href="/app/privacy/"></a>
          <a class="btn" id="deletionInfo" href="/app/delete/"></a>
        </div>
        <button class="btn danger-ghost" type="button" id="deletionStart" aria-expanded="false" aria-controls="deletionReview"></button>
        <div id="deletionReview" hidden>
          <p id="deletionNote"></p>
          <div class="actions">
            <button class="btn" id="deletionCancel" type="button"></button>
            <button class="btn danger-ghost" id="deletionSend" type="button"></button>
          </div>
        </div>
        <p id="deletionStatus" role="status" hidden></p>
        <a class="btn" id="deletionMessages" href="#messages" hidden></a>
      </section>
    `;
    account.querySelector('[data-logout]')?.before(panel.content);
    for (const id of ['deletionStart','deletionCancel','deletionSend']) byId(id)?.addEventListener('click',onDeletionAction);
  }
  const deletionSubject = () => ct('داوای سڕینەوەی هەژمار','طلب حذف الحساب','Request account deletion');
  const drawMobilePrivacy = () => {
    const panel = byId('mobilePrivacy'), workspace = state.workspace;
    if (!panel) return;
    panel.hidden = !deletionEntry || !currentWorkspace(workspace);
    if (panel.hidden) return;
    const lang = ['en','ar'].includes(window.GCLocale?.lang) ? window.GCLocale.lang : 'ckb';
    const stage = workspace.deletionRequest || '';
    const review = stage === 'review' && !state.accountBlocked;
    const finished = stage === 'sent' || stage === 'unknown';
    byId('mobilePolicy').href = '/app/privacy/#' + lang;
    byId('mobilePolicy').textContent = ct('تایبەتمەندی','الخصوصية','Privacy');
    byId('deletionInfo').href = '/app/delete/#' + lang;
    byId('deletionInfo').textContent = ct('ڕێنمایی سڕینەوە','خطوات الحذف','Deletion steps');
    byId('deletionStart').textContent = deletionSubject();
    byId('deletionStart').hidden = state.accountBlocked || finished || stage === 'sending';
    byId('deletionStart').setAttribute('aria-expanded',String(review));
    byId('deletionReview').hidden = !review;
    byId('deletionNote').textContent = ct(
      'داوای سڕینەوەی هەژمار و داتای پەیوەست بۆ پشتیوانی دەنێریت؟ پێش سڕینەوە ناسنامەت دەپشکنرێت. هیچ داتایەک ئێستا ناسڕدرێتەوە و بارەکانت هەڵناوەشێنرێنەوە.',
      'هل تريد إرسال طلب حذف الحساب وبياناته إلى الدعم؟ نتحقق من الهوية قبل الحذف. لن تُحذف البيانات الآن ولن تُلغى الشحنات.',
      'Send support a request to delete your account and associated data? Staff will verify your identity first. No data is erased now and no shipments are cancelled.');
    byId('deletionSend').textContent = ct('ناردنی داواکاری','إرسال الطلب','Send request');
    byId('deletionCancel').textContent = ct('پاشگەزبوونەوە','إلغاء','Cancel');
    byId('deletionMessages').hidden = !finished || state.accountBlocked;
    byId('deletionMessages').textContent = ct('پەیامەکان','الرسائل','Messages');
    const status = byId('deletionStatus');
    status.hidden = !finished && stage !== 'sending';
    status.textContent = stage === 'sent' ? ct('داواکارییەکەت نێردرا. وەڵام لە پەیامەکان ببینە.','أُرسل الطلب. تابع الرد في الرسائل.','Request sent. Check Messages for the reply.') :
      stage === 'unknown' ? ct('ناردن پشتڕاست نەکرایەوە. پەیامەکان بپشکنە یان پەیوەندی بە پشتیوانی بکە.','تعذر تأكيد الإرسال. راجع الرسائل أو اتصل بالدعم.','Sending could not be confirmed. Check Messages or contact support.') :
      stage === 'sending' ? ct('دەنێردرێت…','جارٍ الإرسال…','Sending…') : '';
  };
  const onDeletionAction = async (event) => {
    const workspace = state.workspace;
    if (!event.isTrusted || !deletionEntry || !currentWorkspace(workspace) || state.view !== 'settings'
        || state.signingOut || state.resetting || state.accountBlocked || !state.data) return;
    const action = event.currentTarget.id;
    const review = workspace.deletionRequest === 'review';
    if (workspace.deletionRequest && !review) return;
    if (action === 'deletionStart' || action === 'deletionCancel') {
      workspace.deletionRequest = action === 'deletionStart' && !review ? 'review' : '';
      drawMobilePrivacy();
      byId(workspace.deletionRequest ? 'deletionCancel' : 'deletionStart').focus();
      return;
    }
    if (!review || action !== 'deletionSend' || byId('deletionReview').hidden) return;
    workspace.deletionRequest = 'sending';
    drawMobilePrivacy();
    const message = {
      subject: deletionSubject(),
      body: ct('داوای سڕینەوەی هەژماری خۆم و داتای پەیوەست پێی دەکەم. تکایە ڕێنماییم بکەن بۆ پشتڕاستکردنەوەی ناسنامەم و ماوەی پێویست.',
        'أطلب حذف حسابي وبياناته المرتبطة به. أرجو إخباري بطريقة التحقق من الهوية والمدة المتوقعة.',
        'I request deletion of my account and associated data. Please explain how to verify my identity and how long this will take.')
    };
    let confirmed = false;
    try {
      const result = await withDeadline(workspace,new AbortController(),20000,signal=>customerApi('chat_send',message,signal));
      confirmed = Boolean(result.thread_id && result.message?.id && result.message.thread_id === result.thread_id);
    } catch { /* never repeat a potentially accepted request */ }
    if (!currentWorkspace(workspace)) return;
    workspace.deletionRequest = confirmed ? 'sent' : 'unknown';
    drawMobilePrivacy();
    scheduleReload(100);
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
    const quiet = byId('prefsForm');
    if (state.accountBlocked) delete quiet.dataset.dirty;
    if (!quiet.dataset.dirty) {
      byId('prefQuietStart').value = clock(prefs.quiet_hours_start);
      byId('prefQuietEnd').value = clock(prefs.quiet_hours_end);
    }
    drawSettingsRows();
    showDelivery();
    void readWa();
    void readAlerts();
  };
  const clock = (value) => String(value || '').slice(0, 5);
  // A closed row says what is saved in it.
  const drawSettingsRows = () => {
    if (!state.data) return;
    drawMobilePrivacy();
    const { name, phone } = data().profile || {}, prefs = data().notification_preferences || {};
    byId('setAbout').innerHTML = [name && `<bdi>${esc(name)}</bdi>`, phone ? ltrText(phone) : ct('ژمارەی مۆبایلت زیاد بکە', 'أضف رقم هاتفك', 'Add your phone number')].filter(Boolean).join(' · ');
    const from = clock(prefs.quiet_hours_start), to = clock(prefs.quiet_hours_end), quiet = byId('quietHours');
    byId('quietNow').innerHTML = from && to ? ltrText(`${from} – ${to}`) : ct('دیاری نەکراوە', 'غير محدد', 'Not set');
    byId('quietClear').hidden = !from || !to;
    // Hours to keep quiet mean something only for a customer who gets alerts. An open row stays.
    quiet.hidden = !quiet.open && (state.accountBlocked || !(from && to || alertCard?.phones() || waState?.settings?.consent));
    byId('inAppOn').hidden = state.accountBlocked || prefs.in_app_enabled !== false;
  };
  const openSettings = () => {
    for (const row of $$('.settings > details')) row.open = false;
    drawSettingsRows();
    void readWa();
    void readAlerts();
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
    ['load', { ids: ['loadBody'], draw: renderLoad }],
    ['requests', { ids: ['quoteList'], draw: renderQuotes }],
    ['finance', { ids: ['documentList', 'podList'], draw: renderDocuments }],
  ]);
  const pendingLists = new Set();
  const clearAccountLists = () => {
    entryCache = null;
    pendingLists.clear();
    for (const id of listPages.keys()) releaseList(id);
    if (!state.data || state.accountBlocked) {
      listDepth.clear();
      openFolds.clear();
      byId('shipmentSearch').value = state.search = state.answer = '';
      state.shipmentFilter = 'all';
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
  const hasCare = view => ['messages','load'].includes(view);
  const renderAll = () => {
    const resume = retainChoice();
    clearAccountLists();
    window.GCLocale?.useProfile(data().profile?.preferred_language, legacyFinanceLanguage);
    // First of all, because the page of a shipment shows its invoices too.
    localizeFinance();
    renderIdentity();
    renderCounts();
    renderHome();
    renderPendingList(state.view);
    renderFinance();
    renderPrealerts();
    renderNotifications();
    renderSettings();
    renderThreads();
    if (addressPanel) addressPanel.redraw();
    else void openAddresses();
    resume?.();
    if(state.accountBlocked){
      ++arrivalVersion;clearTimeout(arrivalTimer);plans.clear();drawArrivals();care?.close();
      state.thread=null;
      state.newThread=false;
      byId('chatSubjectInput').value=byId('chatInput').value='';
      for (const id of ['chatMessages','chatSubject','chatMeta','finDetailBody','payBody']) byId(id).replaceChildren();
      byId('prealertList').replaceChildren();
      for(const row of $$('[data-care-actions]'))row.hidden=true;
    }else{
      if (hasCare(state.view)) mountCare();
      readArrivals();
    }
  };

  const renderSkeletons = () => {
    const skeleton = '<div class="skeleton"></div><div class="skeleton"></div>';
    ['invoiceList', 'paymentList', 'ledgerList', 'homeLoads', 'shipmentList', 'loadBody', 'quoteList', 'notificationList', 'addressBook'].forEach((id) => { byId(id).innerHTML = skeleton; });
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
          closeMobileFile();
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
  // The server keeps the choices about notices as one set. They are saved one after the other, so that
  // each starts from what the one before it saved, and none takes another one back.
  let choiceTurn = Promise.resolve();
  const inTurn = (task, workspace = state.workspace) => {
    const turn = choiceTurn.then(() => {
      if (!currentWorkspace(workspace)) throw new Error('تکایە سەرەتا بچۆ ژوورەوە.');
      return task();
    });
    choiceTurn = turn.catch(() => {});
    return turn;
  };
  // Whoever switches alerts on also gets the notices in the portal again.
  const alsoNotices = (settings) => {
    if (settings?.channel && data().notification_preferences) data().notification_preferences.in_app_enabled = true;
  };
  /* Alerts on the customer's phone: a card in the settings, and one line on the home page. */
  let alertCard = null;
  const alertsModule = () => import('/app/device-alerts.js?v=20261218-device-1').then(() => window.GCDeviceAlerts);
  const alertsLink = () => {
    const workspace = state.workspace;
    return {
      account: workspace.userId,
      call: (action, values) => action !== 'push_consent' ? business(action, values, workspace) : inTurn(async () => {
        const answer = await business(action, values, workspace);
        alsoNotices(answer.settings);
        return answer;
      }, workspace),
      active: () => currentWorkspace(workspace) && !state.accountBlocked && !state.resetting && !state.signingOut,
      // After each answer of the server; with a note after something the customer did on the home page.
      changed(settings, note, kind) {
        alsoNotices(settings);
        drawSettingsRows();
        if (note === undefined) return;
        if (note) toast(note, kind);
        byId('main').focus({ preventScroll: true });
      },
    };
  };
  const drawOffer = () => {
    if (!state.data || !state.workspace) return;
    window.GCDeviceAlerts?.offer(byId('alertsOffer'), !state.accountBlocked && entries().some((entry) => entry.group === 'now'), alertsLink());
  };
  async function readAlerts() {
    const root = byId('deviceAlerts');
    if (!state.data || state.accountBlocked) { alertCard?.reset(); alertCard = null; root.hidden = true; return; }
    if (state.view !== 'settings') return;
    const link = alertsLink();
    try {
      const alerts = await alertsModule();
      if (!link.active() || state.view !== 'settings') return;
      alertCard ??= alerts.card(root, link);
      root.hidden = false;
      await alertCard.refresh();
    } catch { if (link.active()) root.hidden = !alertCard; }
  }
  // Signing out also ends the alerts of this phone. It must still work during a provider outage.
  const stopAlerts = () => Promise.race([
    alertsModule().then((alerts) => alerts.clear()).catch(() => {}),
    new Promise((done) => { setTimeout(done, 1200); }),
  ]);

  /* Stages on WhatsApp. The saved channel and the consent to these messages are two things: starting
     them here switches the channel on as well. The card appears once the company can send them. */
  let waState=null,waSequence=0,waSaving=false;
  const waForm=()=>byId('waSubscription');
  const waLabel=key=>{
    const words={
      heading:['قۆناغەکانی بار لە واتسئاپ','مراحل الشحنة عبر واتساب','Shipment updates on WhatsApp'],
      intro:['بۆ گۆڕانی دۆخی بارەکانت نامە وەربگرە. کاتی بێدەنگی بە کاتی هەولێرە.',
        'استلم رسالة عند تغيّر حالة شحناتك. تسري ساعات الهدوء بتوقيت أربيل.',
        'Receive messages when a shipment changes stage. Quiet hours use Erbil time.'],
      unavailable:['ناردنی ئەم ئاگادارییانە هێشتا چالاک نییە.','إرسال هذه التحديثات غير مُفعّل حالياً.','Delivery of these updates is currently unavailable.'],
      first:['نامەکانی واتسئاپ ڕاگیراون. بیانوەستێنە و دووبارە چالاکیان بکەوە.','رسائل واتساب متوقفة. أوقفها ثم فعّلها من جديد.','WhatsApp messages are paused. Stop them, then start them again.'],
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
    const canStart=ready&&settings?.eligible&&!subscribed;
    const problem=!settings?'retry':!ready?'unavailable':!settings.eligible?'phone':subscribed&&!settings.channel?'first':'';
    // A card the customer is looking at does not vanish when the connection fails.
    root.hidden=!state.data||state.accountBlocked||!(ready||subscribed||note||!settings&&!root.hidden);
    if(root.hidden){root.replaceChildren();return;}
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
    finally{if(current()){root.removeAttribute('aria-busy');drawSettingsRows();}}
  }
  async function saveWa(event){
    event.preventDefault();
    const root=event.currentTarget,workspace=state.workspace,settings=waState?.settings;
    if(waSaving||!currentWorkspace(workspace)||!settings||state.accountBlocked)return;
    let values;
    if(settings.consent)values={enable:false,prior:settings.consent};
    else{
      if(!waState.ready||!settings.eligible||!root.elements.agree?.checked)return;
      const digits=root.elements.digits.value.replace(/[٠-٩۰-۹]/g,s=>String(s.codePointAt(0)&15));
      if(!/^[0-9]{4}$/.test(digits))return setMsg(byId('waMessage'),waLabel('check'),'error');
      values={enable:true,consent:'stages-v1',digits,language:root.lang};
    }
    ++waSequence;waSaving=true;
    root.setAttribute('aria-busy','true');
    for(const node of root.elements)node.disabled=true;
    try{
      if(values.enable&&!settings.channel){
        await savePreferences({whatsapp_enabled:true});
        if(!currentWorkspace(workspace)||state.accountBlocked)return;
        settings.channel=true;
      }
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
      drawSettingsRows();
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
  const careButtons = () => `<div class="care-actions" data-care-actions translate="no">
    <button type="button" class="btn ghost" data-open-care="activity" data-source="" data-item="">${window.GCCare.t('activity')}</button>
    <button type="button" class="btn ghost" data-open-care="new" data-target="">${window.GCCare.t('report')}</button>
    <button type="button" class="btn ghost" data-open-care="list">${window.GCCare.t('reports')}</button></div>`;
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
        if(!root.children.length)root.innerHTML=careButtons();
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
    const reason=p?.reason?ct('هۆکار','السبب','Reason')+': '+delayReason(p.reason):'';
    return [p?.eta_day?label+' '+dayText(p.eta_day):'',when,reason].filter(Boolean).join(' · ');
  };
  const arrivalPlan = keys => keys.split(' ').map(key => plans.get(key)).find(Boolean);
  // A load has one slot for all of its goods still on the way: the first of them with a date fills it.
  const arrivalSlot = entry => {
    if (entry.group !== 'now' || entry.step > 1) return '';
    const keys = (entry.kind === 'load' ? entry.shown.filter(line => lineStep(line) < 2).map(line => 'cargo/' + line.id) : ['shipment/' + entry.id]).join(' ');
    const p = arrivalPlan(keys), note = arrivalText(p);
    return `<span translate="no" class="gc-arrival${p?.days_left<0?' is-late':''}" data-arrival="${esc(keys)}"${note?'':' hidden'}>${esc(note)}</span>`;
  };
  const drawArrivals = () => {
    for (const el of $$('[data-arrival]')) {
      const row = arrivalPlan(el.dataset.arrival), note = arrivalText(row);
      el.textContent = note;
      el.hidden = !note;
      el.classList.toggle('is-late', row?.days_left < 0);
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
  let requestSending = false;
  let requestRetry = null;
  let requestMode = 'shipment';
  let requestEdited = false;
  let askingStaff = false;
  const chooseRequestMode = (mode) => {
    if (requestSending || !['track','quote','shipment'].includes(mode)) return;
    requestMode = mode;
    const isQuote = mode === 'quote';
    for (const button of $$('#requestChoices button')) {
      button.setAttribute('aria-pressed', String(button.dataset.requestMode === mode));
    }
    byId('trackingPane').hidden = mode !== 'track';
    byId('ratePanel').hidden = !isQuote;
    byId('requestPanel').hidden = mode !== 'shipment' && !(isQuote && askingStaff);
    byId('reqType').value = isQuote ? 'quote' : 'shipment';
    byId('quoteTitle').hidden = !isQuote;
    byId('shipmentTitle').hidden = isQuote;
    byId('askQuote').setAttribute('aria-expanded', String(askingStaff && isQuote));
    if (isQuote && currentWorkspace(state.workspace) && !byId('refreshRates').disabled
        && (!rateState.rows.length || Date.now()-rateState.checked > 60000)) void loadRates();
  };
  const showRequestMode = () => {
    const { name, id } = pageAddress();
    if (name === 'quotesPanel') byId('requestHistory').open = true;
    chooseRequestMode(['quote','track','shipment'].includes(id) ? id : requestMode);
  };
  const askStaffForQuote = () => {
    if (requestSending || requestMode !== 'quote') return;
    askingStaff = !askingStaff;
    if (askingStaff && !requestEdited) {
      // Only copy a displayed rate into a blank form. Never replace a customer's draft.
      const rate = rateState.rows.find(row => String(row.id) === byId('rateKind').value);
      const origin = rate?.origin === 'us' ? 'usa' : rate?.origin;
      if (rate && REQUEST_MODES[origin]?.includes(rate.mode)) {
        const select = (id, value) => {
          const node = byId(id);
          if ([...node.options].some(option => option.value === value)) node.value = value;
        };
        select('reqCountry',origin);
        syncRequestForm();
        select('reqMode',rate.mode);
        syncRequestForm();
        select('reqProduct',rate.product);
        byId('reqWeight').value = rate.unit === 'kg' ? byId('rateQty').value : '';
        byId('reqVolume').value = rate.unit === 'cbm' ? byId('rateQty').value : '';
        syncRequestForm();
      }
    }
    chooseRequestMode('quote');
    if (askingStaff) byId('requestTitle').focus();
  };
  const initRequestModes = () => {
    for (const button of $$('#requestChoices button')) {
      button.addEventListener('click', () => {
        chooseRequestMode(button.dataset.requestMode);
        if (!requestSending && state.view === 'requests' && pageAddress().id) {
          history.replaceState(history.state,'','#requests/' + requestMode);
          state.hash = window.location.hash;
        }
      });
    }
    byId('askQuote').addEventListener('click', askStaffForQuote);
    byId('prealertStrip').addEventListener('click', () => chooseRequestMode('track'));
    byId('addressBook').addEventListener('click', e => {
      if (e.target.closest('a[href="#requests"]')) chooseRequestMode('track');
    });
    for (const event of ['input','change']) byId('requestForm').addEventListener(event, () => { requestEdited = true; });
  };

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
    byId('reqType').value = requestMode === 'quote' ? 'quote' : 'shipment';
    requestEdited = false;
    requestRetry = null;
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

  const submitRequest = async (workspace, lock) => {
    const msg = byId('requestMsg');
    const mode = byId('reqMode').value;
    const readNumber = (id) => {
      const raw = String(byId(id).value ?? '').trim();
      if (byId(id).validity.badInput) return Number.NaN;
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
    if (!(mode === 'sea' && weight === null) && !(Number.isFinite(weight) && weight > 0 && weight <= 50000)) {
      setMsg(msg, 'کێش دەبێت لە سفر زیاتر بێت و لە 50000 کیلۆ تێنەپەڕێت.', 'error');
      byId('reqWeight').focus();
      return;
    }
    if (!(mode !== 'sea' && volume === null) && !(Number.isFinite(volume) && volume <= 100000 && (mode === 'sea' ? volume > 0 : volume >= 0))) {
      setMsg(msg, 'قەبارەی دروست بنووسە. بۆ باری دەریایی دەبێت لە سفر زیاتر بێت. زۆرترین 100000 CBM.', 'error');
      byId('reqVolume').focus();
      return;
    }
    if (items !== null && !(Number.isInteger(items) && items > 0 && items <= 1000000)) {
      setMsg(msg, 'ژمارەی پارچە دەبێت ژمارەیەکی تەواو بێت لە 1 تا 1000000.', 'error');
      byId('reqItems').focus();
      return;
    }
    if (!description) { setMsg(msg, 'وەسفێکی کورتی کاڵاکە بنووسە.', 'error'); byId('reqDescription').focus(); return; }
    let image = byId('reqImage').files?.[0] || null;
    let msds = c.needsMsds ? (byId('reqMsds').files?.[0] || null) : null;
    if (c.needsMsds && !msds) { setMsg(msg, 'بۆ ئەم جۆرە کاڵایە بڕوانامەی MSDS پێویستە.', 'error'); byId('reqMsds').focus(); return; }
    lock();
    // Snapshot the fields once, before session refresh or media preparation.
    // A lost response can be retried with the same owner, file paths and reference.
    const userId = workspace.userId;
    const country = byId('reqCountry').value;
    const fields = {
      request_type: requestMode,
      origin_key: country, cargo_country: country, dest_key: 'Erbil', transport_mode: mode,
      weight_kg: weight, volume_cbm: volume, items_count: items,
      service_level: byId('reqService').value, incoterm: byId('reqIncoterm').value,
      product_type: c.product, cargo_description: description, notes: byId('reqNotes').value.trim() || null,
      has_battery: c.battery, has_liquid: c.liquid, medical_device: c.medical,
    };
    const signature = JSON.stringify(fields);
    const previous = requestRetry;
    const replay = previous && previous.userId === userId && previous.signature === signature
      && previous.image === image && previous.msds === msds;
    const attempt = replay ? previous : { userId, signature, image, msds, id: randomId(), imagePath: null, msdsPath: null };
    const valid = () => currentWorkspace(workspace) && !state.accountBlocked && !workspace.controller.signal.aborted;
    const uploaded = [];
    let submitted = false;
    try {
      const session = (await sb.auth.getSession()).data.session;
      if (!valid()) return;
      if (session?.user?.id !== userId) { setMsg(msg, 'تکایە سەرەتا بچۆ ژوورەوە.', 'error'); return; }
      // PDFs and formats that cannot be compressed on this device keep the original file.
      if (!replay && (image || msds)) {
        setMsg(msg, 'وێنەکە ئامادە دەکرێت…');
        try {
          const media = await loadMediaHelper();
          if (image) image = await media.shrinkImage(image);
          if (msds) msds = await media.shrinkImage(msds, MSDS_PHOTO);
        } catch { /* the optimizer is optional */ }
      }
      if (!valid()) return;
      const imageKind = replay ? null : fileKind(image, IMAGE_TYPES, IMAGE_EXT_MIME);
      const msdsKind = replay ? null : fileKind(msds, MSDS_TYPES, MSDS_EXT_MIME);
      if (imageKind === false) { setMsg(msg, 'وێنە دەبێت JPEG، PNG، WebP، AVIF، GIF یان HEIC بێت و لە 10MB کەمتر بێت.', 'error'); return; }
      if (msdsKind === false) { setMsg(msg, 'فایلی MSDS دەبێت PDF یان وێنە بێت و لە 10MB کەمتر بێت.', 'error'); return; }
      setMsg(msg, 'داواکارییەکەت دەنێردرێت…');
      if (image && imageKind) {
        const path = `${userId}/${randomId()}.${imageKind.ext}`;
        const { data: up, error } = await sb.storage.from('customer-request-photos').upload(path, image, { cacheControl: '3600', upsert: false, contentType: imageKind.mime });
        if (error) throw new Error('بارکردنی وێنە سەرکەوتوو نەبوو.');
        attempt.imagePath = up?.path || path;
        uploaded.push(['customer-request-photos', attempt.imagePath]);
      }
      if (!valid()) return;
      if (msds && msdsKind) {
        const path = `${userId}/${randomId()}.${msdsKind.ext}`;
        const { data: up, error } = await sb.storage.from('customer-msds-documents').upload(path, msds, { cacheControl: '3600', upsert: false, contentType: msdsKind.mime });
        if (error) throw new Error('بارکردنی MSDS سەرکەوتوو نەبوو.');
        attempt.msdsPath = up?.path || path;
        uploaded.push(['customer-msds-documents', attempt.msdsPath]);
      }
      if (!valid()) return;
      requestRetry = attempt;
      submitted = true;
      const result = await customerApi('request_quote', {
        ...fields, submission_id: attempt.id, cargo_image_path: attempt.imagePath,
        msds_document_path: attempt.msdsPath, msds_provided: Boolean(attempt.msdsPath),
      }, workspace.controller.signal);
      if (!valid()) return;
      if (!result.request?.id) throw new Error('Incomplete response');
      setMsg(msg, `داواکارییەکەت نێردرا (ژمارە ${String(result.request.id).slice(0, 8).toUpperCase()}). ستاف بەم زووانە وەڵامت دەداتەوە.`, 'success');
      resetRequestForm();
      byId('requestHistory').open = true;
      load({fresh:true}).catch(() => {});
    } catch (error) {
      if (!valid()) return;
      // A timeout or an error on a retry can follow an already committed write.
      // Never delete files that may belong to that write.
      const rejected = !replay && [400,401,403,413,415,422].includes(error.status);
      if (!submitted || rejected) {
        if (rejected) requestRetry = null;
        await Promise.allSettled(uploaded.map(([bucket, path]) => sb.storage.from(bucket).remove([path])));
        if (valid()) setMsg(msg, error.message || 'ناردنی داواکاری سەرکەوتوو نەبوو.', 'error');
      } else {
        byId('requestHistory').open = true;
        setMsg(msg, error.status === 409 ? 'داواکارییەکانی پێشوو بپشکنە. زانیارییەکان جیاوازن.'
          : 'وەڵام نەگەیشت. داواکارییەکانت بپشکنە یان هەمان فۆرم بەبێ گۆڕان دووبارە بنێرە.', 'error');
        load({fresh:true}).catch(() => {});
      }
    }
  };

  const onRequest = async (event) => {
    event.preventDefault();
    const workspace = state.workspace;
    const button = byId('sendRequest');
    const form = byId('requestForm');
    if (requestSending || button.disabled || byId('requestPanel').hidden || !currentWorkspace(workspace) || state.accountBlocked) return;
    requestSending = true;
    busy(button,true);
    const inputs = [...form.querySelectorAll('select:not(:disabled),input:not(:disabled),textarea:not(:disabled)')];
    try {
      // Validation and the draft snapshot run before the first await.
      await submitRequest(workspace, () => {
        for (const input of inputs) input.disabled = true;
      });
    } finally {
      for (const input of inputs) input.disabled = false;
      busy(button,false);
      requestSending = false;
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
  const readLegacyNotice = async (id, button) => {
    const workspace=state.workspace, snapshot=data();
    const item=snapshot.notifications?.find(n=>n.id===id && !n.read_at);
    if (!item || snapshot.inbox || !currentWorkspace(workspace)) return;
    busy(button,true);
    try {
      await customerApi('mark_notification_read',{id});
      if (currentWorkspace(workspace) && data()===snapshot) {
        item.read_at=new Date().toISOString();
        renderCounts();
        renderNotifications();
      }
    } catch {
      if (currentWorkspace(workspace)) toast(ct('نیشانکردنەکە پشتڕاست نەکرایەوە.','تعذّر تأكيد الحفظ.','Could not confirm the change.'),'error');
    } finally { if (button.isConnected) busy(button,false); }
  };

  // A signed document link arrives after the original tap. WKWebView and
  // Android require a new, real gesture to leave the company workspace.
  let mobileFile;
  function closeMobileFile() {
    const pending = mobileFile;
    mobileFile = null;
    if (!pending) return;
    pending.controller.abort();
    clearTimeout(pending.timer);
    pending.link?.removeAttribute('href');
    if (pending.dialog?.open) pending.dialog.close();
    pending.dialog?.remove();
  }
  window.addEventListener('pagehide',closeMobileFile);
  async function openMobileFile(button, id) {
    closeMobileFile();
    const workspace = state.workspace;
    const pending = {controller:new AbortController()};
    mobileFile = pending;
    const valid = () => mobileFile === pending && currentWorkspace(workspace) && !state.accountBlocked &&
      !state.resetting && !state.signingOut && state.view === 'finance' &&
      data().documents?.some(doc => String(doc.id) === id);
    if (!id || !valid()) { closeMobileFile(); return; }
    busy(button,true);
    try {
      const result = await withDeadline(workspace,pending.controller,15000,signal =>
        callFn('document-access', {query:{document_id:id}, auth:'required', expectedUser:workspace.userId, signal}));
      if (!valid()) return;
      const url = new URL(safeUrl(result.url));
      if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Invalid link');
      const dialog = pending.dialog = document.createElement('dialog');
      dialog.id = 'mobileDocument';
      dialog.className = 'modal';
      dialog.translate = false;
      dialog.setAttribute('aria-labelledby','mobileDocumentTitle');
      const content = document.createElement('div');
      content.className = 'modal-body';
      content.style.cssText = 'grid-template-columns:minmax(0,1fr);overflow-wrap:anywhere';
      const title = document.createElement('h2');
      title.id = 'mobileDocumentTitle';
      title.textContent = ct('کردنەوەی بەڵگەنامە','فتح المستند','Open document');
      const host = document.createElement('bdi');
      host.dir = 'ltr';
      host.textContent = url.host;
      const cancel = document.createElement('button');
      cancel.className = 'btn';
      cancel.type = 'button';
      cancel.textContent = ct('پاشگەزبوونەوە','إلغاء','Cancel');
      const link = pending.link = document.createElement('a');
      link.href = url.href;
      link.rel = 'noopener noreferrer';
      link.referrerPolicy = 'no-referrer';
      link.target = '_blank';
      link.className = 'btn primary';
      link.textContent = ct('کردنەوە لە وێبگەڕ','فتح في المتصفح','Open in browser');
      const dismiss = () => { if (mobileFile === pending) closeMobileFile(); };
      const lifetime = Math.min(120,Number(result.expires_in) || 120)*1000;
      const expires = Date.now()+lifetime;
      link.addEventListener('click',event => {
        if (!valid() || !event.isTrusted || Date.now() >= expires) { event.preventDefault(); return; }
        // Keep the href intact until the browser handles this trusted link.
        setTimeout(dismiss,0);
      });
      cancel.addEventListener('click',dismiss);
      dialog.addEventListener('close',dismiss);
      pending.timer = setTimeout(dismiss,lifetime);
      cancel.style.minHeight = link.style.minHeight = '46px';
      content.append(title,host,cancel,link);
      dialog.append(content);
      document.body.append(dialog);
      dialog.showModal();
    } catch {
      if (valid()) toast(ct('بەڵگەنامە نەکرایەوە. دووبارە هەوڵ بدە.','تعذّر فتح المستند. حاول مجدداً.','Could not open the document. Please retry.'),'error');
    } finally {
      if (mobileFile === pending && (!pending.dialog?.open || !valid())) closeMobileFile();
      if (button.isConnected) busy(button,false);
    }
  }
  const openDocument = async (button) => {
    const id = button.dataset.document;
    if (inMobileApp()) return openMobileFile(button,id);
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
      const field = { profile_phone: 'profPhone', profile_email: 'profEmail' }[error.payload?.code];
      if (field) byId(field).focus();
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
    if (next.length < ACTIVATE_MIN) { setMsg(msg, 'وشەی نهێنیی نوێ دەبێت لانیکەم 8 پیت بێت.', 'error'); return; }
    if (passwordNeeds(next)) { setMsg(msg, passwordNeeds(next), 'error'); return; }
    if (next !== byId('pwConfirm').value) { setMsg(msg, 'دووبارەکردنەوەی وشەی نهێنی هاوتا نییە.', 'error'); return; }
    if (next === current) { setMsg(msg, 'وشەی نهێنیی نوێ دەبێت جیاواز بێت.', 'error'); return; }
    busy(button, true);
    try {
      // Re-authenticate with the current password before changing it.
      const profile = data().profile || {};
      const email = state.session?.user?.email || '';
      const identifier = profile.code && !/@/.test(email) ? profile.code : (email || profile.code || '');
      try { await signIn(identifier, current); } catch (error) {
        throw new Error([400, 401].includes(error.status) ? 'وشەی نهێنیی ئێستا هەڵەیە.' : friendlyLoginError(error));
      }
      await callFn('account-self-password', { method: 'POST', body: { password: next }, auth: 'required' });
      form.reset();
      setMsg(msg, 'وشەی نهێنی گۆڕدرا.', 'success');
    } catch (error) {
      const refused = error.payload;
      setMsg(msg, refused?.reason === 'known' ? ACTIVATE_ERRORS.known_password : ACTIVATE_ERRORS[refused?.code]
        || (refused ? 'گۆڕینی وشەی نهێنی سەرکەوتوو نەبوو.' : error.message), 'error');
    } finally {
      busy(button, false);
    }
  };

  // A change is sent together with the other choices as they are at that moment.
  const savePreferences = (change) => inTurn(async () => {
    const now = data().notification_preferences || {};
    const values = { in_app_enabled: now.in_app_enabled !== false, whatsapp_enabled: now.whatsapp_enabled === true,
      email_enabled: now.email_enabled === true, sms_enabled: now.sms_enabled === true,
      quiet_hours_start: clock(now.quiet_hours_start) || null, quiet_hours_end: clock(now.quiet_hours_end) || null, ...change };
    await customerApi('update_notification_preferences', values);
    if (state.data) state.data.notification_preferences = { ...now, ...values };
  });
  const saveQuietHours = async (button, start, end) => {
    const form = byId('prefsForm'), msg = byId('prefsMsg');
    if ((start || end) && (!start || !end || start === end)) { setMsg(msg, waLabel('quiet'), 'error'); return; }
    busy(button, true);
    try {
      await savePreferences({ quiet_hours_start: start || null, quiet_hours_end: end || null });
      delete form.dataset.dirty;
      setMsg(msg, 'ڕێکخستنەکان پاشەکەوت کران.', 'success');
      await load({ fresh: true });
    } catch (error) {
      setMsg(msg, error.message, 'error');
    } finally {
      busy(button, false);
    }
  };
  const onQuietHours = (event) => {
    event.preventDefault();
    return saveQuietHours(event.currentTarget.querySelector('[type="submit"]'), byId('prefQuietStart').value, byId('prefQuietEnd').value);
  };
  // Whoever had switched the notices in the portal off can switch them on again.
  const onInApp = async (event) => {
    const button = event.currentTarget;
    busy(button, true);
    try {
      await savePreferences({ in_app_enabled: true });
      toast('ڕێکخستنەکان پاشەکەوت کران.', 'success');
      byId('main').focus({ preventScroll: true });
      await load({ fresh: true });
    } catch (error) {
      toast(error.message, 'error');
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
  // Browsers inside other apps often refuse the clipboard. There a selected text can still be copied.
  const copySelected = (value) => {
    const from = document.activeElement, field = document.createElement('textarea');
    field.className = 'sr-only';
    // Fixed at the top, so that a browser which scrolls to a focused field stays where it is.
    field.style.position = 'fixed';
    field.style.top = '0';
    field.readOnly = true;
    field.value = value;
    document.body.append(field);
    field.focus({ preventScroll: true });
    field.setSelectionRange(0, value.length);
    let copied = false;
    try { copied = document.execCommand('copy'); } catch { /* the caller shows the text */ }
    field.remove();
    from?.focus({ preventScroll: true });
    return copied;
  };
  // Answers whether the text was copied. When it was not, the text itself is shown.
  const copyText = async (value, message = `کۆپی کرا: ${value}`) => {
    if (!value) return false;
    const copied = await Promise.resolve().then(() => navigator.clipboard.writeText(value)).then(() => true, () => copySelected(value));
    if (copied) toast(message, 'success');
    else toast(value);
    return copied;
  };

  /* ------------------------------------------------------------------ */
  /* Warehouse addresses: a file of their own, read when the page opens   */
  /* ------------------------------------------------------------------ */
  let addressPanel = null, addressTries = 0;
  const readAddresses = async (workspace) => {
    const { data: rows, error } = await withDeadline(workspace, new AbortController(), 12000, (signal) =>
      sb.from('gc_warehouse_addresses')
        .select('id,label,fields,supplier_note,phones,map_url,pickup_hours,closed_days')
        .eq('is_active', true).order('sort_order').abortSignal(signal));
    if (error || !Array.isArray(rows)) throw error || new Error('Addresses are missing');
    return rows;
  };
  const openAddresses = async () => {
    const workspace = state.workspace, host = byId('addressBook');
    const ready = () => currentWorkspace(workspace) && state.view === 'address';
    // Every line carries the customer's code, so the account comes first. renderAll calls again.
    if (!state.data || !ready()) return;
    try {
      if (!addressPanel) {
        const { mount } = await import('/app/warehouse-addresses.js?v=20261225-address-1' + (addressTries ? `&retry=${addressTries}` : ''));
        if (!ready()) return;
        addressPanel ||= mount({
          host, copy: copyText, contact: SUPPORT_WHATSAPP,
          account: () => data().profile || {},
          read: () => readAddresses(workspace),
          choose: (place) => history.replaceState(null, '', `#address/${encodeURIComponent(place)}`),
        });
      }
      addressPanel.open(pageAddress().id);
    } catch {
      // A browser may remember a file that did not arrive, so the next try asks under another name.
      addressTries += 1;
      if (ready()) host.innerHTML = `<div class="banner warn" role="alert">${icon('alert')}<span>ناونیشانەکان بار نەبوون.</span><button type="button" class="btn sm" data-address-retry>دووبارە هەوڵ بدەوە</button></div>`;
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
    byId('loginHelp').addEventListener('click', onLoginHelp);
    byId('trackForm').addEventListener('submit', onTrack);
    ['loginId', 'loginPassword', 'trackId'].forEach((id) => byId(id).addEventListener('input', (e) => {
      e.target.removeAttribute('aria-invalid');
      if (id === 'trackId') { cancelTracking(); setMsg(byId('trackMsg'), ''); byId('trackResult').replaceChildren(); }
      else if (!byId('loginSubmit').disabled) setMsg(byId('loginMsg'), '');
    }));
    byId('activateForm').addEventListener('submit', onActivate);
    byId('activateHelp').addEventListener('click', activationHelp);
    byId('activateExit').addEventListener('click', () => {
      if (byId('activateSubmit').disabled) return;
      activation.gc = '';
      byId('activateCode').value = byId('activateName').textContent = '';
      byId('loginId').value = byId('loginPassword').value = '';
      leaveActivation();
    });
    byId('parcelGallery').addEventListener('close', () => {
      if (!byId('parcelGallery').open) closeParcelGallery();
    });
    byId('activateRetry').addEventListener('click', (event) => {
      if (!event.currentTarget.hidden && activation.token) void showActivation(activation.token);
    });
    byId('activatePassword').addEventListener('input', activateHint);
    initRequestModes();
    byId('requestForm').addEventListener('submit', onRequest);
    byId('chatForm').addEventListener('submit', onChatSend);
    mountDeletionRequest();
    byId('profileForm').addEventListener('submit', onProfile);
    byId('passwordForm').addEventListener('submit', onPassword);
    byId('prefsForm').addEventListener('submit', onQuietHours);
    byId('quietClear').addEventListener('click', (e) => saveQuietHours(e.currentTarget, '', ''));
    byId('inAppOn').querySelector('button').addEventListener('click', onInApp);
    byId('deliverySettings').addEventListener('toggle', (e) => { if (e.currentTarget.open) void openDelivery(); else closeDelivery(); });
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
    byId('shipmentSearch').addEventListener('input', (e) => { state.search = e.target.value; renderShipments(); });
    byId('shipmentSearch').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) e.target.blur(); });
    byId('loadBody').addEventListener('toggle', (e) => {
      const key = e.target.dataset?.fold;
      if (key) openFolds[e.target.open ? 'add' : 'delete'](key);
      if (e.target.open && e.target.hasAttribute('data-photos')) {
        const gallery = e.target.querySelector('[data-goods-gallery]');
        if (gallery) void loadCargoPhotos(gallery);
      }
    }, true);
    byId('loadBody').addEventListener('click', e => {
      const button = e.target.closest('[data-gallery-page]');
      if (button) void loadCargoPhotos(button.closest('[data-goods-gallery]'), Number(button.dataset.galleryPage));
    });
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
      if (d.parcelGallery !== undefined) return openParcelGallery();
      if (d.authTab) return setAuthTab(d.authTab, { focus: 'tab', syncUrl:true });
      if (d.trackLogin !== undefined) {
        const value = byId('trackId').value.trim();
        if (!byId('loginId').value && isGcCode(value)) byId('loginId').value = value.toUpperCase();
        return setAuthTab('login', { syncUrl:true });
      }
      if (d.activateLogin !== undefined) return leaveActivation();
      if (d.togglePassword !== undefined) {
        const input = byId(d.togglePassword);
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        target.setAttribute('aria-pressed', String(show));
        return undefined;
      }
      if (d.back !== undefined && state.returnTo?.view === 'shipments') {
        event.preventDefault();
        return window.history.back();
      }
      if (d.erbilDismiss !== undefined) return dismissNotice(target);
      if (d.erbilOpen) return openChoice(d.erbilOpen);
      if (d.prealertCancel) return cancelPrealert(target);
      if (d.openSidebar !== undefined) return openSidebar(target);
      if (d.closeSidebar !== undefined) return closeSidebar(true);
      if (d.nav && target.closest('#sidebar') && narrowMenu.matches) closeSidebar(true);
      if (target.matches('#appView .skip-link')) {
        event.preventDefault();
        byId('main').focus();
        return;
      }
      if (d.journey || d.onward) return parcelDetail(target);
      if (d.logout !== undefined) return signOut();
      if (d.themeToggle !== undefined) return toggleTheme();
      if (d.reload !== undefined) {
        busy(target, true);
        return load().then((ok) => {
          if (!ok || state.workspace?.stale || (d.cargoRetry !== undefined && cargoAccountUnavailable()) ||
              (d.loadRetry !== undefined && loadDetailsMissing()) ||
              (d.choiceRetry !== undefined && (loadDetailsMissing() || pageEntry()?.lines?.some(row=>row.erbil_instruction_unavailable)))) return;
          toast('داتاکان نوێ کرانەوە.','','refresh');
        }).catch(() => {}).finally(() => busy(target, false));
      }
      if (d.copy !== undefined) return copyText(d.copy);
      if (d.addressRetry !== undefined) {
        byId('main').focus({ preventScroll: true });
        return openAddresses();
      }
      if (d.shipmentFilter) {
        state.shipmentFilter = d.shipmentFilter;
        renderShipments();
        return byId('whereStrip').querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
      }
      if (d.acceptQuote) return acceptQuote(target);
      if (d.read && !data().inbox) return readLegacyNotice(d.read,target);
      if (d.document) return openDocument(target);
      if (d.thread) return selectThread(d.thread);
      if (d.newThread !== undefined) return startNewThread();
      if (d.finGo) return goFinance(d.finGo);
      if (d.finClear !== undefined) {
        byId('finSearch').value = '';
        byId('finFilter').value = 'all';
        renderInvoiceList();
        byId('finSearch').focus();
        return undefined;
      }
      if (d.finDetail) return showInvoice(d.finDetail);
      if (d.finPdf) return downloadFinance(target);
      if (d.finPrint !== undefined && byId('finDetail').open && !state.accountBlocked) return window.print();
      if (d.finMore !== undefined && !state.accountBlocked) {
        moveLimit += 20;
        return renderMoves();
      }
      if (d.payInvoice) {
        if (byId('finDetail').open) byId('finDetail').close();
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
      if (byId('sidebar').classList.contains('is-open')) { event.preventDefault(); closeSidebar(true); }
    });

    syncSidebar(false);
    narrowMenu.addEventListener('change', () => closeSidebar(true));
    window.addEventListener('hashchange', () => {
      // The WhatsApp link in a tab that shows the site already: only a fresh start reads it.
      if (window.location.hash.startsWith('#activate=')) return window.location.reload();
      if (state.session) return showView(currentView());
      if (byId('authView').hidden || !byId('activateForm').hidden) return;
      const hash = window.location.hash;
      if (hash === '#track' || hash === '#auth' || hash === '') {
        setAuthTab(hash === '#track' ? 'track' : 'login', {focus:false});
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
        if (state.view==='requests' && requestMode==='quote' && Date.now()-rateState.checked>60000 && !byId('refreshRates').disabled) loadRates();
      }
    });
  };

  /* ------------------------------------------------------------------ */
  /* Boot                                                                */
  /* ------------------------------------------------------------------ */
  const refreshSiteLanguage = () => {
    activationLabels();
    parcelPanel?.ui?.relabel();
    if (state.tracked && byId('trackResult').childElementCount) byId('trackResult').innerHTML = renderTrackResult(state.tracked);
    if (!state.workspace) return;
    entryCache = null;
    localizeFinance();
    if (state.data && !state.accountBlocked) {
      renderNotifications();
      renderHome();
      renderPrealertStrip();
      if (openJourney && !openJourney.button.dataset.onward) closeJourney();
      const resume=retainChoice();
      pendingLists.add('shipments').add('load');
      renderPendingList(state.view);
      resume?.();
      openJourney?.panel?.relabel?.();
    }
    if (state.data || !state.loading) renderFinance();
    if (state.view && VIEWS[state.view]) setFinHeading();
    drawArrivals();
    addressPanel?.redraw();
    byId('refreshRates').textContent=ct('نوێکردنەوەی نرخ','تحديث الأسعار','Refresh prices');
    if (state.view==='requests' && requestMode==='quote' && !byId('refreshRates').disabled) drawRateRoutes();
    if(!waForm().hidden)drawWa('',true);
    drawSettingsRows();
    if(state.view==='settings'){alertCard?.redraw();deliveryPanel?.ui?.redraw();}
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
    alertsModule().then(drawOffer).catch(() => {});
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
