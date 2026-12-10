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
  // Every write below is skipped when the value is already in place. mount()
  // runs from a MutationObserver on <body>, and an unconditional textContent
  // write is itself a childList mutation, so it would re-trigger the observer
  // forever and freeze the console right after login.
  const setAttr = (node, name, value) => {
    if (node.getAttribute(name) !== value) node.setAttribute(name, value);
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
      const label = next === 'dark' ? '☼ ڕووناک' : '☾ تاریک';
      const hint = next === 'dark' ? 'گۆڕین بۆ دۆخی ڕووناک' : 'گۆڕین بۆ دۆخی تاریک';
      if (button.textContent !== label) button.textContent = label;
      setAttr(button, 'aria-label', hint);
      setAttr(button, 'aria-pressed', String(next === 'light'));
      setAttr(button, 'title', hint);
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
