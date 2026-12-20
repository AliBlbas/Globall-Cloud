// Run after the two deferred language scripts. A transient Pages failure
// must not require reloading a form or repeating an authenticated request.
(() => {
  'use strict';
  const retryUrl = path => {
    const tag = document.querySelector('script[src^="' + path + '?"],link[rel="stylesheet"][href^="' + path + '?"]');
    if (!tag) return;
    const url = new URL(tag.src || tag.href);
    if (url.origin !== location.origin || url.pathname !== path || url.searchParams.has('gc_asset_retry')) return;
    url.searchParams.set('gc_asset_retry', '1');
    return url.href;
  };
  const retryScript = path => new Promise(resolve => {
    const src = retryUrl(path);
    if (!src) { resolve(); return; }
    const script = document.createElement('script');
    script.src = src;
    script.onload = script.onerror = () => resolve();
    document.head.appendChild(script);
  });

  // The portal and its language selector share the same page. Restore only
  // missing styles, in their original cascade order, without restarting it.
  const retryStyle = path => {
    const link = document.querySelector('link[rel="stylesheet"][href^="' + path + '?"]');
    if (!link || link.disabled) return;
    const entries = window.performance?.getEntriesByName?.(link.href, 'resource') || [];
    if (link.sheet && !(entries[entries.length - 1]?.responseStatus >= 400)) {
      // WebKit may report a loaded but empty CSS sheet after a 503.
      try { if (link.sheet.cssRules.length) return; } catch { return; }
    }
    const url = retryUrl(path);
    if (url) link.href = url;
  };
  window.addEventListener('load', () => {
    ['/app/portal.css', '/app/portal-polish-20261216.css', '/app/languages.css'].forEach(retryStyle);
  }, { once: true });

  if (window.GCLocale?.hasMessages) return;
  const recover = async () => {
    if (!window.GCLocale) await retryScript('/app/site-locale.js');
    if (!window.GCLocale || window.GCLocale.hasMessages) return;
    if (document.querySelector('script[data-gc-messages-ckb]')) {
      // A messages file per language (scripts/locale-split.mjs): the runtime asks
      // once more for the file of the language it shows, even if the loader failed.
      await window.GCLocale.restore?.();
    } else {
      const staff = document.querySelector('script[src^="/app/messages-staff.js?"]');
      await retryScript(staff ? '/app/messages-staff.js' : '/app/messages-portal.js');
    }
    if (window.GCLocale.hasMessages) window.dispatchEvent(new Event('gc:localerestored'));
  };
  void recover();
})();
