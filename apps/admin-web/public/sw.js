self.addEventListener('push', (event) => {
  if (!event.data) return;
  let data;
  try { data = event.data.json(); } catch { return; }
  if (data.url !== '/support') return;
  event.waitUntil(self.registration.showNotification('নতুন সাপোর্ট বার্তা', {
    body: 'সাপোর্ট চ্যাটে নতুন বার্তা এসেছে।',
    tag: data.tag || 'admin-support',
    icon: '/opurnota-app-192.png',
    data: { url: '/support' },
  }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  if (event.notification.data?.url !== '/support') return;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clients) => {
    const existing = clients.find((client) => new URL(client.url).pathname.startsWith('/support'));
    if (existing) return existing.focus();
    return self.clients.openWindow('/support');
  }));
});
