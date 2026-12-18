/* Staff Console appearance preferences — visual-only, backend-safe. */
(() => {
  'use strict';

  const THEME = 'gc-staff-theme';
  const readTheme = () => {
    try {
      return localStorage.getItem(THEME) === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  };
  const saveTheme = (theme) => {
    try {
      localStorage.setItem(THEME, theme);
    } catch {
      // The current page still changes theme when storage is unavailable.
    }
  };
  const setAttr = (element, name, value) => {
    if (typeof element.getAttribute !== 'function' || element.getAttribute(name) !== value) element.setAttribute(name, value);
  };
  const apply = (theme) => {
    const next = theme === 'light' ? 'light' : 'dark';
    const root = document.documentElement;
    if (readTheme() !== next) saveTheme(next);
    // Older command-deck rules use data-staff-theme; newer theme layers use
    // data-gc-theme. Keep both attributes synchronized so every CSS layer flips.
    if (root.dataset.staffTheme !== next) root.dataset.staffTheme = next;
    if (root.dataset.gcTheme !== next) root.dataset.gcTheme = next;
    if (root.style.colorScheme !== next) root.style.colorScheme = next;

    const button = document.querySelector('button[data-staff-theme]');
    if (button) {
      // mount() runs from a page-wide MutationObserver. Assigning textContent replaces the text node even when the text
      // is the same, which is itself a DOM change: the observer fired again, mount() wrote again, and the Staff OS froze
      // in an endless loop as soon as the signed-in shell (and its .top-actions bar) existed. Only write what changed.
      const translate = value => globalThis.GCLocale?.text(value) || value;
      const label = translate(next === 'dark' ? '☼ ڕووناک' : '☾ تاریک');
      const hint = translate(next === 'dark' ? 'گۆڕین بۆ دۆخی ڕووناک' : 'گۆڕین بۆ دۆخی تاریک');
      if (button.textContent !== label) button.textContent = label;
      setAttr(button, 'aria-label', hint);
      setAttr(button, 'aria-pressed', String(next === 'light'));
      if (button.title !== hint) button.title = hint;
    }
  };

  const mount = () => {
    const shell = document.querySelector('.gc-shell');
    const top = shell?.querySelector('.top-actions');
    if (!top) return;

    let button = top.querySelector('button[data-staff-theme]');
    if (!button) {
      button = document.createElement('button');
      button.className = 'btn gc-global-theme-toggle';
      button.dataset.staffTheme = '1';
      button.type = 'button';
      top.insertBefore(button, top.firstChild);
    }

    if (button.dataset.themeBound !== '1') {
      button.dataset.themeBound = '1';
      button.addEventListener('click', () => {
        const current = document.documentElement.dataset.gcTheme || readTheme();
        apply(current === 'light' ? 'dark' : 'light');
      });
    }
    apply(readTheme());
  };

  const observer = new MutationObserver(mount);
  observer.observe(document.body, { childList: true, subtree: true });
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount, { once: true });
  } else {
    mount();
  }
})();
