/*
 * Globall Cloud — shared media helpers (Staff Console and customer portal).
 *
 * gcMedia.shrinkImage(file, opts)
 *   Phone photos are 2–5 MB. Before upload they are re-encoded on the device
 *   as JPEG, at most 1600 px on the long side, which keeps carton labels
 *   readable while cutting storage and upload time several times over.
 *   The original file is kept whenever the browser cannot decode it, the
 *   result would not be clearly smaller, or anything else goes wrong, so a
 *   photo is never lost. Re-encoding also drops the photo's EXIF metadata
 *   (such as the GPS position of the phone).
 *
 * gcMedia.loadXlsx()
 *   The SheetJS Excel library (~1 MB) is fetched and run only when an Excel
 *   import or export is actually used, once per page, instead of on every
 *   Staff Console start.
 */
(() => {
  'use strict';
  if (window.gcMedia) return;

  // Patched, same-origin SheetJS build (see vendor/README.md).
  const XLSX_SRC = '/vendor/xlsx-0.20.3.full.min.js';
  const DEFAULTS = { maxSide: 1600, quality: 0.72, minBytes: 250 * 1024 };
  const IMAGE_EXT = /\.(jpe?g|png|webp|heic|heif|avif|bmp)$/i;
  // Animated or vector images lose what they are when flattened to a JPEG.
  const KEEP_TYPES = /^image\/(gif|svg\+xml)$/i;

  const pending = new Map();
  function loadScript(src, ready) {
    const now = ready();
    if (now) return Promise.resolve(now);
    if (!pending.has(src)) {
      pending.set(src, new Promise((resolve, reject) => {
        const s = document.createElement('script');
        const fail = (message) => { pending.delete(src); s.remove(); reject(new Error(message)); };
        if (src === XLSX_SRC) s.integrity = 'sha384-EnyY0/GSHQGSxSgMwaIPzSESbqoOLSexfnSMN2AP+39Ckmn92stwABZynq1JyzdT';
        s.src = src;
        s.async = true;
        s.onload = () => { const value = ready(); value ? resolve(value) : fail('Script loaded but is not ready: ' + src); };
        s.onerror = () => fail('Script failed to load: ' + src);
        document.head.appendChild(s);
      }));
    }
    return pending.get(src);
  }

  const xlsxReady = () => (window.XLSX && window.XLSX.read && window.XLSX.utils ? window.XLSX : null);
  function loadXlsx() {
    return loadScript(XLSX_SRC, xlsxReady).catch(() => {
      throw new Error('خوێنەری Excel بار نەبوو؛ ئینتەرنێت بپشکنە و دووبارە هەوڵ بدەرەوە.');
    });
  }

  const isImage = (file) => {
    if (!file || typeof file !== 'object' || typeof file.size !== 'number') return false;
    const type = String(file.type || '').toLowerCase();
    if (type) return type.startsWith('image/') && !KEEP_TYPES.test(type);
    return IMAGE_EXT.test(String(file.name || ''));
  };

  const withTimeout = (promise, ms) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then((v) => { clearTimeout(timer); resolve(v); }, (e) => { clearTimeout(timer); reject(e); });
  });

  // Decoded picture, drawn the right way up (EXIF orientation applied).
  async function decode(file) {
    if (typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
        return { image: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close && bitmap.close() };
      } catch { /* fall back to an <img> element below */ }
    }
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      await img.decode();
      return { image: img, width: img.naturalWidth, height: img.naturalHeight, release: () => URL.revokeObjectURL(url) };
    } catch (err) {
      URL.revokeObjectURL(url);
      throw err;
    }
  }

  async function shrinkImage(file, options) {
    const opts = Object.assign({}, DEFAULTS, options || {});
    if (!isImage(file) || file.size < opts.minBytes) return file;
    let src = null;
    let canvas = null;
    try {
      src = await withTimeout(decode(file), 20000);
      if (!src.width || !src.height) return file;
      const scale = Math.min(1, opts.maxSide / Math.max(src.width, src.height));
      canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(src.width * scale));
      canvas.height = Math.max(1, Math.round(src.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return file;
      // JPEG has no transparency: put see-through parts of a PNG on white, not black.
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(src.image, 0, 0, canvas.width, canvas.height);
      const blob = await withTimeout(new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', opts.quality)), 20000);
      // Keep the original unless the new file is clearly smaller.
      if (!blob || !blob.size || blob.size > file.size * 0.9) return file;
      const base = String(file.name || 'photo').replace(/\.[^./\\]+$/, '') || 'photo';
      return new File([blob], base + '.jpg', { type: 'image/jpeg', lastModified: file.lastModified || Date.now() });
    } catch {
      return file;
    } finally {
      if (src) { try { src.release(); } catch { /* ignore */ } }
      if (canvas) { canvas.width = 0; canvas.height = 0; }
    }
  }

  // One at a time, so a phone never holds several full-size photos in memory.
  async function shrinkAll(files, options) {
    const out = [];
    for (const file of Array.from(files || [])) out.push(await shrinkImage(file, options));
    return out;
  }

  window.gcMedia = Object.freeze({ shrinkImage, shrinkAll, loadXlsx, loadScript, XLSX_SRC, DEFAULTS: Object.freeze(Object.assign({}, DEFAULTS)) });
})();
