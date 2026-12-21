// Service worker for the web app: only incoming-session / chat push notifications (same payload as the live
// site's push server). No page caching, so a new deploy is always picked up immediately.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

const PAGES = ['/home/b', '/support'];

self.addEventListener('push', (event) => {
  if (!event.data) return;
  let data;
  try { data = event.data.json(); } catch { return; }
  if (!PAGES.includes(data.url)) return;
  event.waitUntil(self.registration.showNotification(data.title, {
    body: data.body, tag: data.tag, data: { url: data.url },
    icon: '/opurnota-app-192.png', vibrate: data.url === '/home/b' ? [300, 150, 300] : undefined,
    requireInteraction: data.url === '/home/b',
  }));
});

self.addEventListener('notificationclick', (event) => {
  const path = event.notification.data?.url;
  event.notification.close();
  if (!PAGES.includes(path)) return;
  const target = new URL(path, self.location.origin).href;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clients) => {
    const existing = clients[0];
    if (existing) return existing.focus();
    return self.clients.openWindow(target);
  }));
});
