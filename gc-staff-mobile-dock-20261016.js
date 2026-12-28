(() => {
  'use strict';
  if (window.__gcStaffMobileDock20261016) return;
  window.__gcStaffMobileDock20261016 = true;

  const primary = [
    ['overview', 'داشبۆرد', 'home'],
    ['shipments', 'بارەکان', 'package'],
    ['requests', 'داواکاری', 'inbox'],
    // The warehouse entry opens the four-place chooser; direct place links still work.
    ['@home-warehouse', 'کۆگا', 'warehouse'],
    ['@role-shortcut', 'دارایی', 'wallet']
  ];
  const iconMarkup = {
    home: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>',
    package: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z"/><path d="m4.3 7.6 7.7 4.3 7.7-4.3M12 12v9M8 5.2l8 4.5"/></svg>',
    inbox: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v16H4z"/><path d="M4 13h4l2 3h4l2-3h4M8 8h8"/></svg>',
    users: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.2"/><path d="M3 20c.5-3.6 2.5-5.5 6-5.5s5.5 1.9 6 5.5M16 5.3a3.1 3.1 0 0 1 0 5.9M17 14.8c2.3.6 3.6 2.3 4 5.2"/></svg>',
    warehouse: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 10 9-6 9 6v10H3V10Z"/><path d="M7 20v-6h10v6M7 10h.01M12 10h.01M17 10h.01"/></svg>',
    wallet: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M15 10h6m-6 4h6"/></svg>',
    bell: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 21h4"/></svg>'
  };

  const navButtons = () => [...document.querySelectorAll('.gc-side .nav-btn[data-tab]')];
  const findNav = (tab) => navButtons().find((button) => button.dataset.tab === tab);
  const homeWarehouse = () => findNav('warehouses')?.dataset.tab || document.querySelector('.gc-side .nav-btn[data-home-wh]')?.dataset.tab
    || navButtons().find((button) => button.dataset.tab.startsWith('wh-'))?.dataset.tab || 'warehouses';
  const dockTabs = () => primary.map(([tab, label, icon]) => {
    if (tab === '@role-shortcut') return findNav('finance') ? ['finance', label, icon] : ['customers', 'کڕیاران', 'users'];
    return [tab === '@home-warehouse' ? homeWarehouse() : tab, label, icon];
  }).filter(([tab]) => findNav(tab));
  const navigate = (tab) => {
    // The land-manifest module has state of its own, so keep its delegated route.
    if (tab === 'land-manifests') return findNav(tab)?.click();
    if (typeof window.gcStaffLoadTab === 'function') return window.gcStaffLoadTab(tab);
    return findNav(tab)?.click();
  };
  const labelOf = (button) => {
    const clone = button.cloneNode(true);
    clone.querySelectorAll('.nav-icon,.nav-badge').forEach((node) => node.remove());
    return (clone.textContent || '').replace(/\s+/g, ' ').trim();
  };

  function boot() {
    const side = document.querySelector('.gc-side');
    const topActions = document.querySelector('.top-actions');
    if (!side || !topActions || document.getElementById('gcStaffMobileDock')) return false;
    if (!dockTabs().length) return false;

    const backdrop = document.createElement('div');
    backdrop.className = 'gc-staff-mobile-backdrop';
    backdrop.id = 'gcStaffMobileBackdrop';

    const drawer = document.createElement('section');
    drawer.className = 'gc-staff-mobile-drawer';
    drawer.id = 'gcStaffMobileDrawer';
    drawer.setAttribute('role', 'dialog');
    drawer.setAttribute('aria-modal', 'true');
    drawer.setAttribute('aria-labelledby', 'gcStaffMobileDrawerTitle');
    drawer.hidden = true;

    const head = document.createElement('div');
    head.className = 'gc-staff-mobile-drawer-head';
    const headTitle = document.createElement('strong');
    headTitle.id = 'gcStaffMobileDrawerTitle';
    headTitle.textContent = 'هەموو بەشەکان';
    const headMeta = document.createElement('span');
    headMeta.textContent = 'GLOBALL CLOUD · STAFF OS';
    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.className = 'gc-staff-mobile-close';
    dismiss.setAttribute('aria-label', 'داخستنی لیستی بەشەکان');
    dismiss.textContent = '×';
    dismiss.addEventListener('click', () => close());
    head.append(headTitle, headMeta, dismiss);

    const moduleGrid = document.createElement('div');
    moduleGrid.className = 'gc-staff-mobile-module-grid';
    drawer.append(head, moduleGrid);

    const user = document.createElement('div');
    user.className = 'gc-staff-mobile-user';
    const userLabel = document.createElement('span');
    const userName = document.createElement('b');
    userName.textContent = document.getElementById('sideName')?.textContent?.trim() || 'Staff';
    const userMeta = document.createElement('small');
    userMeta.textContent = 'Staff Operating System';
    userLabel.append(userName, userMeta);
    user.appendChild(userLabel);
    if (document.getElementById('logoutBtn')) {
      const logout = document.createElement('button');
      logout.type = 'button';
      logout.textContent = 'چوونەدەرەوە';
      logout.addEventListener('click', () => document.getElementById('logoutBtn')?.click());
      user.appendChild(logout);
    }
    drawer.appendChild(user);

    const dock = document.createElement('nav');
    dock.className = 'gc-staff-mobile-dock';
    dock.id = 'gcStaffMobileDock';
    dock.setAttribute('aria-label', 'ناوبەری خێرای ستاف');

    let dockSignature = '';
    function renderDock() {
      const quick = dockTabs();
      const signature = quick.map(([tab]) => tab).join('|');
      if (signature === dockSignature) return;
      dockSignature = signature;
      dock.replaceChildren();
      quick.forEach(([tab, label, icon]) => {
        if (tab === 'finance') label = window.gcStaffFinanceLocale?.t('finance') || label;
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.mobileTab = tab;
        button.setAttribute('aria-label', label);
        const graphic = document.createElement('span');
        graphic.className = 'gc-staff-mobile-icon';
        graphic.innerHTML = iconMarkup[icon];
        const caption = document.createElement('span');
        caption.className = 'gc-staff-mobile-label';
        caption.textContent = label;
        button.append(graphic, caption);
        button.addEventListener('click', () => {
          void navigate(tab);
          setTimeout(sync, 60);
        });
        dock.appendChild(button);
      });
    }

    const menu = document.createElement('button');
    menu.type = 'button';
    menu.className = 'gc-staff-mobile-menu-button';
    menu.id = 'gcStaffMobileMenuButton';
    menu.setAttribute('aria-controls', drawer.id);
    menu.setAttribute('aria-expanded', 'false');
    menu.setAttribute('aria-label', 'کردنەوەی هەموو بەشەکان');
    menu.textContent = '☰';
    menu.addEventListener('click', () => drawer.hidden ? open() : close());
    topActions.prepend(menu);
    document.body.append(backdrop, drawer, dock);
    document.body.classList.add('gc-staff-mobile-dock-active');

    let drawerSignature = '';

    function drawerGroups() {
      const nav = document.querySelector('.gc-side .nav');
      const sections = [...(nav?.querySelectorAll(':scope > .nav-group') || [])];
      const groups = sections.map((section) => ({
        title: (section.querySelector(':scope > .nav-group-title')?.textContent
          || section.getAttribute('aria-label') || 'بەشەکان').trim(),
        fold: section.tagName === 'DETAILS',
        buttons: [...section.querySelectorAll(':scope > .nav-btn[data-tab]')],
      })).filter((group) => group.buttons.length);
      return groups.length ? groups : [{ title: 'هەموو بەشەکان', buttons: navButtons() }];
    }

    function renderDrawer() {
      const groups = drawerGroups();
      const all = groups.flatMap((group) => group.buttons);
      const signature = groups.map((group) => (
        group.title + ':' + group.fold + ':' + group.buttons.map((button) => button.dataset.tab + ':' + labelOf(button)).join('|')
      )).join('||');
      if (signature !== drawerSignature) {
        drawerSignature = signature;
        const expanded = !!moduleGrid.querySelector('details[open]');
        moduleGrid.replaceChildren();
        groups.forEach((group) => {
          const section = document.createElement(group.fold ? 'details' : 'section');
          if (group.fold) section.open = expanded || group.buttons.some(button => button.classList.contains('active'));
          section.className = 'gc-staff-mobile-module-group';

          const title = document.createElement(group.fold ? 'summary' : 'div');
          title.className = 'gc-staff-mobile-module-group-title';
          title.textContent = group.title;
          section.appendChild(title);

          const items = document.createElement('div');
          items.className = 'gc-staff-mobile-module-group-items';
          group.buttons.forEach((original, index) => {
            const tab = original.dataset.tab;
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.mobileTab = tab;
            const graphic = document.createElement('span');
            graphic.className = 'gc-staff-mobile-module-icon';
            graphic.setAttribute('aria-hidden', 'true');
            const sourceIcon = original.querySelector('.nav-icon svg');
            if (sourceIcon) {
              graphic.appendChild(sourceIcon.cloneNode(true));
            } else {
              graphic.textContent = String(index + 1).padStart(2, '0');
            }
            const caption = document.createElement('span');
            caption.className = 'gc-staff-mobile-module-label';
            caption.textContent = labelOf(original);
            button.append(graphic, caption);
            button.addEventListener('click', () => {
              void navigate(tab);
              close(false);
              setTimeout(sync, 60);
            });
            items.appendChild(button);
          });
          section.appendChild(items);
          moduleGrid.appendChild(section);
        });
      }
      sync();
    }

    let previousTab;
    function sync() {
      const active = document.querySelector('.gc-side .nav-btn.active')?.dataset.tab || 'overview';
      // Show a deep-linked branch in the navigation, but respect a manual
      // collapse when a badge or other live content refreshes.
      if (previousTab !== active) {
        previousTab = active;
        const branch = findNav(active)?.closest('details.nav-group');
        if (branch) {
          branch.open = true;
          const sheet = moduleGrid.querySelector('details');
          if (sheet) sheet.open = true;
        }
      }
      [...dock.querySelectorAll('[data-mobile-tab]'), ...moduleGrid.querySelectorAll('[data-mobile-tab]')].forEach((button) => {
        const isDock = Boolean(button.closest('.gc-staff-mobile-dock'));
        const isActive = button.dataset.mobileTab === active
          || (isDock && button.dataset.mobileTab === 'shipments' && active.startsWith('loads-'))
          || (isDock && button.dataset.mobileTab === 'warehouses' && active.startsWith('wh-'))
          || (isDock && button.dataset.mobileTab === 'requests' && active === 'alerts');
        button.classList.toggle('active', isActive);
        if (isActive) button.setAttribute('aria-current', 'page');
        else button.removeAttribute('aria-current');
      });
    }

    function open() {
      drawer.hidden = false;
      drawer.removeAttribute('aria-hidden');
      drawer.scrollTop = 0;
      moduleGrid.scrollTop = 0;
      drawer.classList.add('open');
      backdrop.classList.add('open');
      menu.setAttribute('aria-expanded', 'true');
      renderDrawer();
      dismiss.focus({ preventScroll: true });
    }
    function close(restoreFocus = true) {
      drawer.classList.remove('open');
      backdrop.classList.remove('open');
      drawer.hidden = true;
      menu.setAttribute('aria-expanded', 'false');
      if (restoreFocus) menu.focus();
    }

    // A hidden open dialog would still trap Tab after rotating to desktop.
    const compact = window.matchMedia('(max-width: 900px)');
    const onLayoutChange = () => {
      if (compact.matches || drawer.hidden) return;
      close(false);
      document.querySelector('.gc-side .nav-btn.active')?.focus({ preventScroll: true });
    };
    compact.addEventListener('change', onLayoutChange);
    backdrop.addEventListener('click', () => close());
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !drawer.hidden) close();
      if (event.key === 'Tab' && !drawer.hidden) {
        const focusables = [...drawer.querySelectorAll('summary, button:not(:disabled)')].filter(el => el.getClientRects().length);
        if (!focusables.length) return;
        const first = focusables[0], last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault(); last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault(); first.focus();
        }
      }
    });

    let observedNav = null;
    // Do not copy and compare all of the sidebar buttons for a scan, a
    // table repaint or an unread-count change. Only nav text/links affect
    // the drawer. The active class just changes the selected destination.
    const navObserver = new MutationObserver(changes => {
      let selected = false;
      for (const change of changes) {
        const el = change.target.nodeType === 3 ? change.target.parentElement : change.target;
        if (!el || el.closest('.nav-badge')) continue;
        if (change.type === 'attributes') { selected = true; continue; }
        renderDock();
        renderDrawer();
        return;
      }
      if (selected) sync();
    });
    const syncShell = () => {
      const shellExists = Boolean(document.querySelector('.gc-shell'));
      document.body.classList.toggle('gc-staff-mobile-dock-active', shellExists);
      dock.hidden = !shellExists;
      menu.hidden = !shellExists;
      if (!shellExists) {
        close(false);
        navObserver.disconnect();
        observedNav = null;
        userName.textContent = '';
        drawerSignature = '';
        moduleGrid.replaceChildren();
        return;
      }

      const currentActions = document.querySelector('.gc-main .top-actions');
      if (currentActions && menu.parentNode !== currentActions) currentActions.prepend(menu);

      const currentNav = document.querySelector('.gc-side .nav');
      if (currentNav !== observedNav) {
        navObserver.disconnect();
        observedNav = currentNav;
        previousTab = null;
        drawerSignature = '';
        userName.textContent = document.getElementById('sideName')?.textContent?.trim() || 'Staff';
        if (currentNav) navObserver.observe(currentNav, {childList:true,characterData:true,subtree:true,attributes:true,attributeFilter:['class']});
      }
      renderDock();
      renderDrawer();
    };

    // Login/logout replaces the whole app shell; rebind the dock to the new nav
    // instead of keeping stale references to detached sidebar nodes.
    const appRoot = document.getElementById('app') || document.body;
    const shellObserver = new MutationObserver(() => syncShell());
    shellObserver.observe(appRoot, {childList:true});
    syncShell();
    window.addEventListener('beforeunload', () => {
      compact.removeEventListener('change', onLayoutChange);
      shellObserver.disconnect();
      navObserver.disconnect();
    }, {once:true});
    return true;
  }

  if (!boot()) {
    // The shell and the manifest navigation may be inserted only after login.
    // Keep observing until all primary destinations exist; never time out silently.
    const observer = new MutationObserver(() => {
      if (boot()) observer.disconnect();
    });
    observer.observe(document.documentElement, {childList:true,subtree:true});
    window.addEventListener('beforeunload', () => observer.disconnect(), {once:true});
  }
})();
