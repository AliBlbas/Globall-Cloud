/* The public pages work without this file. It only takes the language of the page along: somebody who reads
 * Arabic and taps "sign in" gets the sign-in page in Arabic (app/site-locale.js reads the same key). */
for (const type of ['click', 'auxclick']) {
  addEventListener(type, (event) => {
    if (!event.target.closest('a[data-portal]')) return;
    try { localStorage.setItem('gc-site-language', document.documentElement.lang); } catch { /* the portal opens in its own language */ }
  });
}
