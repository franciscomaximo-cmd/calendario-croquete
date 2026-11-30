// Service worker da Croquetada: só recebe avisos (Web Push) e abre o site quando se toca num.
// De propósito, não guarda nada em cache: o site está sempre na versão publicada.

self.addEventListener('push', e => {
  let m = {};
  try { m = e.data ? e.data.json() : {} } catch (_) { m = { body: e.data ? e.data.text() : '' } }
  e.waitUntil(self.registration.showNotification(m.title || 'Croquetada', {
    body: m.body || '',
    icon: 'icones/icone-192.png',
    badge: 'icones/icone-192.png',
    lang: 'pt-PT',
    data: { url: m.url || '/' },
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(janelas => {
    const aberta = janelas.find(j => j.url.startsWith(self.registration.scope));
    if (aberta) return aberta.navigate(url).then(j => (j || aberta).focus());
    return self.clients.openWindow(url);
  }));
});
