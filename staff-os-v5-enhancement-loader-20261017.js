(() => {
  'use strict';

  /*
   * Staff OS runtime loader — clean production profile.
   * Feature bridges extend the V5 console. Desktop keeps the existing sidebar;
   * mobile uses one five-action dock plus an accessible drawer for all modules.
   * Legacy visual shells and duplicate floating command layers remain excluded.
   */
  const enhancementStyles = [
    // Keep the command deck as the final staff visual layer after runtime
    // bridges append their compatibility styles.
    '/gc-staff-command-deck-20261023.css?v=20261120-2',
    '/gc-staff-mobile-finance-fix-20261120.css?v=1',
    '/gc-action-center-20261125.css?v=1',
    '/gc-staff-receipt-label-studio-20261203.css?v=2',
    // Clarity fixes (readable action panel, phone top bar, Kurdish labels) settle the layers above.
    '/gc-staff-clarity-20261214.css?v=1'
  ];

  const enhancementScripts = [
    // Set the saved theme and its navigation controls before loading optional tools.
    '/gc-staff-preferences-20261003.js?v=20261218-locale-1',
    '/app/staff-workspace.js?v=20261219-overview-branch-1',
    // Customer account tools are never needed before verified Staff authentication.
    '/gc-staff-customer-onboarding-20261213.js?v=20261218-locale-1',
    // Navigation structure must exist before the mobile dock snapshots the nav.
    '/gc-staff-navigation-groups-20261019.js?v=5',
    '/gc-staff-mobile-dock-20261016.js?v=20261218-locale-1',
    // Load the document printer early so optional analytics/chat add-ons cannot delay it.
    '/gc-staff-receipt-label-studio-20261203.js?v=20261218-locale-1',
    '/staff-os-v5-shipment-create-fix.js?v=20260912-2',
    '/staff-os-v5-shipment-control-bridge.js?v=20260912-2',
    '/staff-os-data-health-panel.js?v=20261218-ops-1',
    '/staff-os-v5-integrations.js?v=20261218-locale-1',
    '/staff-os-v5-profile.js?v=20261218-private-1',
    '/staff-os-production-analytics-bridge.js?v=20260912-2',
    '/staff-os-v5-stability.js?v=20260912-2',
    '/staff-workflow-chain.js?v=20261216-chain-1',
    '/staff-os-premium-20260918.js?v=20261218-locale-1',
    // All UI portals, body-level modals and staff-only tools are auth-gated.
    '/gc-staff-excel-review.js?v=20261218-locale-1',
    '/gc-staff-traffic-intelligence.js?v=20261217-finance-view-1',
    '/gc-staff-customer-bridge-20261019.js?v=20261218-locale-1',
    '/gc-staff-land-manifest-20261018.js?v=20261218-locale-1',
    '/staff-ai-workspace-20260915.js?v=20261218-locale-1',
    '/staff-console-hardening-20260916.js?v=20261218-locale-1',
    '/gc-staff-final-20260922.js?v=20261214-clarity-1',
    '/gc-staff-admin-warehouse-finance-20260929.js?v=20261218-locale-1',
    '/gc-realtime-notifications-20261003.js?v=7',
    '/staff-os-final-visibility-guard.js?v=20261004-1',
    '/gc-staff-carton-tools-20261017.js?v=20261218-locale-1',
    '/gc-staff-invoice-system-20261116.js?v=20261226-delivery-labels-1',
    '/gc-staff-tracking-intake.js?v=20261221-load-1'
  ];

  // Resolves when the browser has applied the file, or has given up on it.
  const loadStyle = (href) => new Promise((resolve) => {
    const current = document.querySelector('link[data-gc-enhancement-style="' + href + '"]') ||
      document.querySelector('link[href="' + href + '"]');
    // Re-append existing styles so the final command-system layer wins the cascade.
    // Moving a link makes Safari drop its rules until the file is read again, so the
    // page would jump. Add a copy last and remove the first one when the copy is ready.
    const link = current ? current.cloneNode() : document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.dataset.gcEnhancementStyle = href;
    link.onload = () => { current?.remove(); resolve(); };
    link.onerror = () => { if (current) link.remove(); resolve(); };
    document.head.appendChild(link);
  });

  // The header, navigation and section styles arrive just after sign-in and move everything
  // below them. staff-os-v5.css hides the section while this class is set, so nobody taps a
  // button that is about to move. The time limit keeps a slow file from hiding the section.
  const LAST_HEADER_SCRIPT = '/gc-staff-mobile-dock-20261016.js';
  let settling = 0;
  const holdSection = () => {
    if (settling) return;
    document.body.classList.add('gc-settling');
    settling = setTimeout(showSection, 1500);
  };
  const showSection = () => {
    clearTimeout(settling);
    document.body.classList.remove('gc-settling');
  };

  const loadOne = (src, retry = false) => new Promise((resolve) => {
    const existing = document.querySelector('script[data-gc-enhancement-script="' + src + '"]');
    if (existing?.dataset.gcLoadState === 'loaded' || existing?.dataset.gcLoadState === 'failed' || existing?.dataset.gcLoadState === 'timeout') {
      return resolve(existing.dataset.gcLoadState === 'loaded');
    }
    if (existing) return resolve(false);
    const script = document.createElement('script');
    let settled = false;
    const finish = (loadState) => {
      if (settled) return;
      settled = true;
      clearTimeout(watchdog);
      script.dataset.gcLoadState = loadState;
      if (loadState !== 'loaded') {
        (window.__gcStaffEnhancementFailures ||= []).push({ src, state: loadState });
        console.warn('[gc-staff-loader] optional asset did not load', src, loadState);
      }
      resolve(loadState === 'loaded');
    };
    const watchdog = setTimeout(() => finish('timeout'), 10000);
    const url = new URL(src, location.href);
    if (retry) url.searchParams.set('gc_asset_retry', '1');
    script.src = url.href;
    script.defer = false;
    script.dataset.gcEnhancementScript = src;
    script.dataset.gcLoadState = 'loading';
    script.onload = () => finish('loaded');
    script.onerror = () => {
      if (retry) return finish('failed');
      if (settled) return;
      // Wait for a single recovery attempt before starting the next dependent script.
      settled = true;
      clearTimeout(watchdog);
      script.remove();
      setTimeout(() => resolve(loadOne(src, true)), 250);
    };
    document.body.appendChild(script);
  });

  // Overlap a small window of same-origin downloads only after sign-in.
  // Preload never executes a file. loadOne retains control of dependency
  // order, its single retry, and per-script failure reporting.
  const loadInOrder = async (stylesReady) => {
    const pending = new Map();
    const preload = document.createElement('link').relList?.supports?.('preload');
    const windowSize = !preload ? 1 : navigator.connection?.saveData ? 2 : 5;
    const warm = index => {
      if (index >= enhancementScripts.length) return;
      const src = enhancementScripts[index];
      if (document.querySelector('script[data-gc-enhancement-script="' + src + '"]')) return;
      const link = document.createElement('link');
      link.rel = 'preload';
      link.as = 'script';
      link.setAttribute('data-gc-warm', '');
      link.href = src;
      pending.set(index, link);
      document.head.appendChild(link);
    };
    try {
      for (let i = 0; i < enhancementScripts.length; i++) {
        const execution = loadOne(enhancementScripts[i]);
        if (i === 0) for (let j = 1; j < windowSize; j++) warm(j);
        await execution;
        if (enhancementScripts[i].startsWith(LAST_HEADER_SCRIPT + '?')) void stylesReady.then(() => requestAnimationFrame(showSection));
        pending.get(i)?.remove();
        pending.delete(i);
        if (windowSize > 1) warm(i + windowSize);
      }
    } finally {
      for (const link of pending.values()) link.remove();
    }
  };

  const loadEnhancements = async () => {
    if (window.__gcStaffEnhancementsLoaded || window.__gcStaffEnhancementsLoading) return;
    if (!document.querySelector('.gc-shell')) return;
    window.__gcStaffEnhancementsLoading = true;
    window.__gcStaffEnhancementFailures = [];
    const stylesReady = Promise.all(enhancementStyles.map(loadStyle));
    try {
      await loadInOrder(stylesReady);
      // The command deck is intentionally re-appended after runtime bridges.
      loadStyle('/gc-staff-command-deck-20261023.css?v=20261120-2');
      loadStyle('/gc-staff-mobile-finance-fix-20261120.css?v=1');
      loadStyle('/gc-staff-clarity-20261214.css?v=1');
      window.__gcStaffEnhancementsLoaded = true;
    } finally {
      window.__gcStaffEnhancementsLoading = false;
    }
  };

  const waitForShell = () => {
    const stopObserver = () => {
      const observer = window.__gcStaffShellWaitObserver;
      if (observer) {
        observer.disconnect();
        window.__gcStaffShellWaitObserver = null;
      }
    };

    let loadScheduled = false;
    const attemptLoad = () => {
      if (window.__gcStaffEnhancementsLoaded) {
        stopObserver();
        return true;
      }
      if (!document.querySelector('.gc-shell') || loadScheduled) return false;

      holdSection();
      loadScheduled = true;
      setTimeout(async () => {
        loadScheduled = false;
        try {
          await loadEnhancements();
        } catch (error) {
          console.error('[gc-staff-loader] enhancement load failed', error);
        }
        if (window.__gcStaffEnhancementsLoaded) stopObserver();
        else attemptLoad();
      }, 0);
      return true;
    };

    // The staff shell is created only after successful authentication. Observe
    // the app instead of stopping after 12 seconds while the login screen is open.
    const target = document.getElementById('app') || document.body || document.documentElement;
    if (!target) return;
    const observer = new MutationObserver(() => { attemptLoad(); });
    window.__gcStaffShellWaitObserver = observer;
    observer.observe(target, { childList: true, subtree: true });
    attemptLoad();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', waitForShell, { once: true });
  } else {
    waitForShell();
  }
})();
