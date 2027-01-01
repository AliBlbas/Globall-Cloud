// These pages work without JavaScript too. Language anchors are public URLs.
(() => {
  'use strict';
  const articles = Array.from(document.querySelectorAll('article[lang]'));
  function localize() {
    let saved;
    try { saved = localStorage.getItem('gc-site-language'); } catch { /* optional */ }
    const lang = [location.hash.slice(1),saved,'ckb'].find(key=>articles.some(a=>a.lang===key));
    for (const article of articles) {
      article.hidden = article.lang!==lang;
      if (!article.hidden) {
        document.documentElement.lang = article.lang;
        document.documentElement.dir = article.dir;
        document.title = 'Globall Cloud · ' + article.querySelector('h1').textContent;
      }
    }
    for (const a of document.querySelectorAll('nav a')) {
      if (a.hreflang === lang) a.setAttribute('aria-current','true');
      else a.removeAttribute('aria-current');
    }
    window.scrollTo(0,0);
  }
  window.addEventListener('hashchange',localize);
  localize();
})();
