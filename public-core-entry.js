/* Globall Cloud — deterministic public-core loader */
(() => {
  'use strict';
  const CORE = '/gc-csp-scripts/index-inline-2.js?v=20261211-public-admin-gate-null-safe';
  const MARK = 'data-gc-public-core-entry';
  const CORE_PATH = '/gc-csp-scripts/index-inline-2.js';

  const existingCoreScript = () => [...document.scripts].find((node) => {
    try { return new URL(node.src, location.href).pathname === CORE_PATH; }
    catch (_) { return false; }
  });

  const loadCore = () => {
    if (window.__gcPublicCoreEntryLoaded || window.route) {
      window.__gcPublicCoreEntryLoaded = true;
      return;
    }
    const existing = existingCoreScript();
    if (existing || window.__gcPublicCoreLoadRequested || document.querySelector(`script[${MARK}]`)) {
      window.__gcPublicCoreLoadRequested = true;
      return;
    }
    window.__gcPublicCoreLoadRequested = true;
    const script = document.createElement('script');
    script.src = CORE;
    script.defer = true;
    script.setAttribute(MARK, '1');
    script.addEventListener('load', () => {
      window.__gcPublicCoreEntryLoaded = true;
      window.dispatchEvent(new CustomEvent('gc:public-core-ready'));
    }, { once: true });
    script.addEventListener('error', () => {
      window.__gcPublicCoreLoadRequested = false;
      window.dispatchEvent(new CustomEvent('gc:public-core-failed'));
    }, { once: true });
    document.head.appendChild(script);
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', loadCore, { once: true });
  } else {
    loadCore();
  }
})();
