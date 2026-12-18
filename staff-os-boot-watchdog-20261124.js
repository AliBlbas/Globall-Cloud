/* Globall Cloud — independent Staff OS boot watchdog.
   Loads asynchronously so a slow third-party deferred script cannot block recovery. */
(() => {
  'use strict';
  const app = document.getElementById('app');
  if (!app) return;

  const hasRealStaffApp = () => Boolean(app.querySelector('.gc-shell, .login-card, .login'));
  const hasRecovery = () => Boolean(app.querySelector('.gc-rescue-error, .gc-blank-state, .gc-boot-watchdog, .gc-entry-actions, .gc-entry-detail'));

  const renderRecovery = () => {
    if (hasRealStaffApp() || hasRecovery()) return;
    app.innerHTML = `
      <main class="gc-boot-watchdog">
        <section class="gc-boot-watchdog-card">
          <span data-language-slot></span>
          <div class="gc-rescue-mark">GC</div>
          <div class="gc-rescue-eyebrow">کۆنسۆڵی ستاف</div>
          <h1>پەڕەی ستاف بە تەواوی بار نەبوو</h1>
          <p>وەڵامی خزمەتی چوونەژوورەوە یان فایلێکی سیستەم دوا کەوتووە. هیچ داتایەک نەسڕاوەتەوە؛ پەڕەکە دووبارە بار بکەرەوە، یان Staff Gateway بکەرەوە.</p>
          <div class="gc-boot-watchdog-actions">
            <button class="primary" type="button" id="gcBootRetry">دووبارە بارکردنەوە</button>
            <a href="/">پۆرتاڵی کڕیار</a>
          </div>
          <p style="font-size:11px;margin-top:14px">ئەگەر ئەم دۆخە دووبارە بووەوە، پەیوەندی ئینتەرنێت بپشکنە و ئەگەر لە ناو ئەپەوە کرایەوە، لە Safari بکەرەوە.</p>
        </section>
      </main>`;
    app.querySelector('#gcBootRetry')?.addEventListener('click', () => location.reload(), { once: true });
  };

  // The entry loader can retry its dependencies, but cannot retry itself.
  // An async script can fail before this watchdog has attached its listener.
  // Window load covers that case without racing an entry script still loading.
  const entry = document.querySelector('script[data-gc-staff-entry-loader="1"][src]');
  if (entry && !window.__gcStaffEntryLoaderV1) {
    let attempted = false;
    const retryEntry = () => {
      if (attempted || window.__gcStaffEntryLoaderV1 || hasRealStaffApp() || hasRecovery()) return;
      const url = new URL(entry.src);
      if (url.origin !== location.origin || url.pathname !== '/staff-os-entry-loader-20261124.js' ||
          url.searchParams.has('gc_asset_retry')) return;
      attempted = true;
      url.searchParams.set('gc_asset_retry', '1');
      const script = document.createElement('script');
      script.src = url.href;
      script.async = true;
      script.onerror = renderRecovery;
      document.head.appendChild(script);
    };
    entry.addEventListener('error', retryEntry, { once: true });
    window.addEventListener('load', retryEntry, { once: true });
  }

  let timer = window.setTimeout(renderRecovery, 45000);
  const observer = new MutationObserver(() => {
    if (hasRealStaffApp() || hasRecovery()) {
      window.clearTimeout(timer);
      observer.disconnect();
    }
  });
  observer.observe(app, { childList: true, subtree: true });
  window.addEventListener('pagehide', () => {
    window.clearTimeout(timer);
    observer.disconnect();
  }, { once: true });
})();
