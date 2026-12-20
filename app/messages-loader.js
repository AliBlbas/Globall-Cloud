// Staff page: write the deferred script of the chosen language's messages while the
// page is read (scripts/locale-split.mjs names a file per language on this tag). A
// written script keeps its place among the deferred scripts, so the messages run
// right after app/site-locale.js and before the console, as the whole catalogue did.
// This must stay a classic script: a deferred or async script cannot write.
(() => {
  'use strict';
  if (document.readyState !== 'loading') return;
  // Without a saved choice the page is Sorani, as app/site-locale.js decides.
  let lang = 'ckb';
  try {
    const saved = localStorage.getItem('gc-site-language');
    if (saved === 'ar' || saved === 'en' || saved === 'ckb') lang = saved;
  } catch { /* storage unavailable: Sorani */ }
  const src = document.currentScript?.getAttribute('data-gc-messages-' + lang) || '';
  if (!/^\/app\/messages-[a-z]+-(?:ckb|ar|en)\.js\?v=[A-Za-z0-9._-]+$/.test(src)) return;
  document.write('<script src="' + src + '" defer data-gc-messages="' + lang + '"><\/script>');
})();
