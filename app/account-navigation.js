// Shared by the staff console and the customer account. Keep ordinary browser
// Back/Forward controls available, including when leaving the first screen.
(() => {
  'use strict';
  const inAccount = () => !!(document.querySelector('#appView:not([hidden])') ||
    (window.gcStaffIdentity?.id && document.getElementById('logoutBtn')));

  // Mobile Safari and Chromium can tab to the part of a form behind
  // a fixed bar. Measure the visible bars after the browser's own scroll.
  // Leave pointer gestures, the scanner's input and modal scrollers alone.
  let tabbing = false;
  document.addEventListener('keydown', event => {
    tabbing = event.key === 'Tab' && !event.altKey && !event.metaKey && !event.ctrlKey;
  }, true);
  document.addEventListener('pointerdown', () => { tabbing = false; }, true);
  document.addEventListener('focusin', event => {
    const el = event.target;
    if (!tabbing || !el?.closest?.('#main, #view') || el.closest('dialog,[role="dialog"],#glModal,.gc-modal')) return;
    requestAnimationFrame(() => {
      if (document.activeElement !== el || !el.isConnected || !tabbing) return;
      const bounds = el.getBoundingClientRect();
      const vp = window.visualViewport;
      let top = vp?.offsetTop || 0, bottom = top + (vp?.height || window.innerHeight);
      for (const bar of document.querySelectorAll('.topbar, #gcStaffMobileDock, #appView > .tabbar')) {
        if (!['sticky','fixed'].includes(getComputedStyle(bar).position)) continue;
        const rect = bar.getBoundingClientRect();
        if (!rect.height || rect.right <= bounds.left || rect.left >= bounds.right) continue;
        if (bar.classList.contains('topbar')) top = Math.max(top, rect.bottom);
        else bottom = Math.min(bottom, rect.top);
      }
      if (!bounds.height || bounds.height + 20 > bottom - top) return;
      if (bounds.top < top + 8 || bounds.bottom > bottom - 8) {
        el.scrollIntoView({block:'center', inline:'nearest', behavior:'instant'});
      }
    });
  });

  function guardLeftEdge(event) {
    if (!event.cancelable || event.defaultPrevented || event.touches.length !== 1 ||
        event.touches[0].clientX > 18 || window.visualViewport?.scale > 1 || !inAccount()) return;
    // Some iOS browsers start native history traversal at touchstart. Only
    // intercept the outer gutter, never controls, text input or scrollable tables.
    // Touch browsers sometimes retarget a hit in empty space to a nearby
    // button. Check what was actually under the finger before exempting it.
    const { clientX, clientY } = event.touches[0];
    const target = document.elementFromPoint(clientX, clientY) || event.target;
    if (!(target instanceof Element) || target.closest('a,button,input,textarea,select,label,summary,[contenteditable],[role="button"],[role="slider"]')) return;
    for (let el = target; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
      if (el.scrollWidth > el.clientWidth + 1 && /^(auto|scroll)$/.test(getComputedStyle(el).overflowX)) return;
    }
    event.preventDefault();
  }

  let verifyAccount;
  window.gcAccountNavigation = verify => {
    verifyAccount = verify;
    document.documentElement.style.overscrollBehaviorX = 'contain';
    document.addEventListener('touchstart', guardLeftEdge, { capture: true, passive: false });
  };

  // A frozen page can outlive its session. Resume the same workspace only
  // after checking its identity. Ordinary section changes never enter here.
  let suspended = null;
  window.addEventListener('pagehide', event => {
    if (!event.persisted || !verifyAccount || !inAccount()) return;
    suspended = {};
    document.documentElement.style.display = 'none';
  });
  window.addEventListener('pageshow', async event => {
    if (!event.persisted || !suspended) return;
    const visit = suspended;
    let valid = false, timer;
    try {
      valid = await Promise.race([
        verifyAccount(),
        new Promise(resolve => { timer = setTimeout(() => resolve(false), 15000); }),
      ]);
    } catch { /* Return through normal sign-in and MFA checks on failure. */ }
    finally { clearTimeout(timer); }
    if (visit !== suspended) return;
    suspended = null;
    if (!valid || !inAccount()) {
      location.reload();
      return;
    }
    document.documentElement.style.removeProperty('display');
  });
})();
