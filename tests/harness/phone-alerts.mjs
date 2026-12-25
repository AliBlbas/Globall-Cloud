// A phone and an account that can receive alerts, both invented. Nothing is subscribed and nothing is sent.
export const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
export const SIGNER = 'B' + 'b'.repeat(86);
export const IN_90_DAYS = new Date(Date.now() + 90 * 864e5).toISOString();
export const device = (n, extra = {}) => ({ id: `99999999-0000-4000-8000-00000000000${n}`, language: 'ar', local: false, since: '2026-12-01T09:00:00Z', expires: IN_90_DAYS, ...extra });

// permission: what the browser says before it is asked; answer: what the customer taps; push: false for a browser
// without alerts; standalone: opened from the home screen of an iPhone. What happens is kept in window.phoneLog.
export const fakePhone = (page, phone = {}) => page.addInitScript(({ permission = 'default', answer = 'granted', push = true, standalone = false }) => {
  const log = window.phoneLog = [];
  const store = { get: k => JSON.parse(localStorage.getItem('test-' + k) || 'null'), set: (k, v) => localStorage.setItem('test-' + k, JSON.stringify(v)) };
  // A browser asks only during the tap itself. Anything awaited before the question loses that moment.
  let tapping = false;
  window.addEventListener('click', () => { tapping = true; setTimeout(() => { tapping = false; }, 0); }, true);
  const phone = window.phoneAnswers = { answer };
  if (standalone) Object.defineProperty(navigator, 'standalone', { configurable: true, value: true });
  if (!push) {
    delete window.PushManager;
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: async () => undefined } });
    return;
  }
  Object.defineProperty(window, 'Notification', { configurable: true, value: { get permission() { return store.get('permission') || permission; },
    requestPermission: async () => {
      log.push(tapping ? 'asked' : 'asked too late');
      if (phone.answer !== 'default') store.set('permission', phone.answer);
      return phone.answer;
    } } });
  Object.defineProperty(window, 'PushManager', { configurable: true, value: function () {} });
  const subscription = () => store.get('subscription') && { endpoint: store.get('subscription'),
    unsubscribe: async () => { log.push('removed'); store.set('subscription', null); return true; } };
  const registration = () => store.get('worker') && { scope: location.origin + '/app/alerts/', active: { state: 'activated' },
    showNotification: async (title, options) => { log.push('shown'); window.firstAlert = { title, ...options }; },
    pushManager: { getSubscription: async () => subscription(), subscribe: async options => {
      log.push(['subscribed', options.userVisibleOnly, options.applicationServerKey.length]);
      store.set('subscription', 'https://web.push.apple.com/' + crypto.randomUUID().replace(/-/g, '').repeat(3));
      return subscription();
    } } };
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: async () => registration(),
    register: async (url, options) => { log.push([url, options]); store.set('worker', url); return registration(); } } });
}, phone);

// The two actions about phone alerts. Call it after installMocks(); every other request goes on to those.
// fail(action, values) makes a request fail, hold is a promise that every answer waits for.
export async function fakeAlertService(page, server = {}) {
  const service = { ready: true, channel: true, devices: [], fail: null, hold: null, sent: [], ...server };
  service.consents = () => service.sent.filter(([action]) => action === 'push_consent').map(([, values]) => values);
  await page.route('**/functions/v1/business-controls*', async route => {
    const request = route.request();
    if (request.method() !== 'POST') return route.fallback();
    const { action, data: values } = request.postDataJSON();
    if (action !== 'push_status' && action !== 'push_consent') return route.fallback();
    service.sent.push([action, values]);
    if (service.hold) await service.hold;
    const reply = (body, status = 200) => route.fulfill({ status, contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) }).catch(() => {});
    if (service.fail?.(action, values)) return reply({ error: 'unavailable' }, 503);
    if (action === 'push_consent') {
      service.devices = values.enable
        ? [device(1, { id: values.key, language: values.language, address: values.endpoint, since: new Date().toISOString() }), ...service.devices]
        : service.devices.filter(row => row.id !== values.key);
      if (values.enable) service.channel = true;
    }
    return reply({ ok: true, settings: { ready: service.ready, channel: service.channel, publicKey: service.ready ? SIGNER : null,
      devices: service.devices.map(({ address, ...row }) => ({ ...row, local: Boolean(address && address === values.endpoint) })) } });
  });
  return service;
}
