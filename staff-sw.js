/* Globall Cloud — retired service worker (legacy path /staff-sw.js).
 * Earlier releases registered /sw.js and /sw-v98.js. The current portal and
 * staff console do not use a service worker. Browsers re-check this script on
 * navigation; when they fetch this version it deletes every cache, unregisters
 * itself and reloads open tabs so nobody stays on a cached old interface.
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((key) => caches.delete(key)));
    await self.registration.unregister();
    const clients = await self.clients.matchAll({ type: 'window' });
    await Promise.all(clients.map((client) => client.navigate(client.url).catch(() => undefined)));
  })());
});
