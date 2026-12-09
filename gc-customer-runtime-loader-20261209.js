/* Globall Cloud — customer runtime lazy loader
 * Keep the public homepage lightweight without changing the unified customer route.
 */
(() => {
  'use strict';

  const CUSTOMER_SCRIPTS = [
    'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2',
    '/gc-csp-bridge.js?v=20260817-1',
    '/gc-settings-hub.js?v=20261017-13',
    '/gc-csp-scripts/customer-portal-inline-20261017.js?v=20261128-mobile-global-scope-fix1',
    '/gc-customer-carton-manifest-20261017.js?v=1',
    '/gc-customer-portal-rates.js?v=20261003-3',
    '/gc-dashboard-preferences-20261003.js?v=20261017-5',
    '/gc-customer-request-20261003.js?v=20261019-1',
    '/gc-unified-customer-experience-20261016.js?v=20261017-1',
    '/gc-public-customer-style-loader-20261014.js?v=27',
    '/gc-realtime-notifications-20261003.js?v=7',
    '/gc-customer-support-suite-20261106.js?v=1'
  ];

  const CUSTOMER_HASHES = new Set([
    '#auth', '#portal', '#overview', '#shipmentsSection', '#newRequest', '#commercial',
    '#activity', '#settings', '#support', '#documents', '#payments', '#request'
  ]);

  let loading;

  const activateCustomerStyles = () => {
    document.querySelectorAll('link[data-gc-customer-lazy="1"]').forEach((link) => {
      link.media = 'all';
    });
  };

  const loadScript = (src) => new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[data-gc-customer-runtime-src="${src}"]`);
    if (existing) {
      if (existing.dataset.gcLoaded === '1') resolve();
      else existing.addEventListener('load', resolve, { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.defer = true;
    script.dataset.gcCustomerRuntimeSrc = src;
    script.addEventListener('load', () => { script.dataset.gcLoaded = '1'; resolve(); }, { once: true });
    script.addEventListener('error', () => reject(new Error(`Customer asset failed: ${src}`)), { once: true });
    document.head.appendChild(script);
  });

  const loadCustomerRuntime = () => {
    if (loading) return loading;
    activateCustomerStyles();
    loading = CUSTOMER_SCRIPTS.reduce((chain, src) => chain.then(() => loadScript(src)), Promise.resolve())
      .catch((error) => {
        console.error('[Globall Cloud] Customer runtime failed to load', error);
        loading = null;
      });
    return loading;
  };

  const shouldLoad = () => CUSTOMER_HASHES.has(window.location.hash.toLowerCase())
    || document.body?.classList.contains('gc-customer-app')
    || /^\/(dashboard|portal|quote|request)$/.test(window.location.pathname.replace(/\/$/, ''));

  const maybeLoad = () => { if (shouldLoad()) void loadCustomerRuntime(); };

  window.gcLoadCustomerRuntime = loadCustomerRuntime;
  document.addEventListener('click', (event) => {
    const link = event.target.closest?.('a[href*="#auth"], [data-gc-route="customer"]');
    if (link) void loadCustomerRuntime();
  }, { capture: true });
  window.addEventListener('hashchange', maybeLoad);
  window.addEventListener('popstate', maybeLoad);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', maybeLoad, { once: true });
  else maybeLoad();
})();
