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
      // Let a short interruption at the edge pass before our one retry.
      setTimeout(() => {
        if (!window.__gcStaffEntryLoaderV1 && !hasRealStaffApp() && !hasRecovery()) document.head.appendChild(script);
      }, 750);
    };
    entry.addEventListener('error', retryEntry, { once: true });
    window.addEventListener('load', retryEntry, { once: true });
  }

  // The production tools bundle is deferred. By window.load it has either
  // finished or failed, even if the watchdog missed the error event.
  // A transport failure must not cause another login or replay any form.
  const toolsPath = '/bundles/staff-tools.js';
  function recoverTools() {
    if (window.GCTools) return;
    const original = document.querySelector('script[data-gc-staff-tools][defer][src]');
    if (!original) return;
    const url = new URL(original.src);
    if (url.origin !== location.origin || url.pathname !== toolsPath ||
        !/^\?v=[0-9a-f]{16}$/.test(url.search)) return;
    url.searchParams.set('gc_asset_retry', '1');
    const script = document.createElement('script');
    script.src = url.href;
    script.async = true;
    script.onerror = () => {
      const notice = () => {
        const host = document.getElementById('view');
        if (window.GCTools || !host || !document.getElementById('logoutBtn')) return;
        const p = app.querySelector('[data-tools-offline]') || document.createElement('p');
        p.dataset.toolsOffline = '';
        p.className = 'notice';
        p.setAttribute('role','status');
        p.translate = false;
        p.textContent = ({
          en:'Some staff tools did not load. Save your work and refresh the page.',
          ar:'تعذّر تحميل بعض أدوات الموظفين. احفظ عملك ثم حدّث الصفحة.'
        })[window.GCLocale?.lang] || 'هەندێ ئامرازی ستاف بار نەبوون. کارەکەت پاشەکەوت بکە و پەڕەکە نوێ بکەرەوە.';
        if (!p.isConnected) host.before(p);
      };
      notice();
      // Attach to a new verified shell as well when the outage occurred on
      // the sign-in page. Ignore view updates and do not disturb form inputs.
      new MutationObserver(notice).observe(app, { childList: true });
      window.addEventListener('gc:languagechange', notice);
    };
    setTimeout(() => { if (!window.GCTools) document.head.appendChild(script); }, 750);
  }
  if (document.readyState === 'complete') recoverTools();
  else window.addEventListener('load', recoverTools, { once: true });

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
