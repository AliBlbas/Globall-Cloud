// Cold start for the local Tesseract 7 worker. Its normal loader requests
// the English model only after loading and compiling the core. Start that
// one static request alongside the runtime and reuse the unread response.
// This fetch adapter lives only in this dedicated worker. No frame, label,
// authorization header or user-provided URL participates in the preload.
'use strict';
(() => {
  if (typeof importScripts !== 'function') return;
  const base = '/vendor/tesseract-7.0.0/';
  if (typeof self.fetch === 'function') {
    const model = new URL(base + 'eng.traineddata.gz', self.location).href;
    const original = self.fetch;
    const request = original.bind(self);
    let early = request(model, { cache: 'force-cache' }).then(r => r.ok ? r : null, () => null);
    const release = () => { early = null; self.fetch = original; };
    // The worker may already have its own IndexedDB copy and never ask.
    const timer = setTimeout(release, 60000);
    self.fetch = (input, options) => {
      if (typeof input !== 'string' || options || new URL(input, self.location).href !== model) {
        return request(input, options);
      }
      clearTimeout(timer);
      const response = early;
      release();
      return response.then(r => r || request(input));
    };
  }
  importScripts(base + 'worker.min.js');
})();
