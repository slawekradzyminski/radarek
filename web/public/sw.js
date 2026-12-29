// Shows notifications and opens the page behind them; nothing else. It keeps no
// pages and no data, so nobody ever sees an old map. Sent by worker/delivery.ts.
const API = '/api/powiadomienia';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  // Without data Safari shows the message by itself (Declarative Web Push).
  if (!e.data) return;
  let n;
  try {
    n = e.data.json().notification;
  } catch {
    n = null;
  }
  n ??= { title: 'Radarek', body: 'Sprawdź ostrzeżenia dla swojego powiatu.', navigate: '/', tag: 'radarek' };
  e.waitUntil(show(n));
});

async function show({ title, body, navigate, tag }) {
  // "Odwołano" takes the place of the alert it ends, and still makes a sound.
  const alert = tag.split('#')[0];
  for (const old of await self.registration.getNotifications()) if (old.tag !== tag && old.tag.split('#')[0] === alert) old.close();
  await self.registration.showNotification(title, { body, tag, lang: 'pl', icon: '/icon-192.png', badge: '/badge.png', data: { navigate } });
}

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(open(new URL(e.notification.data?.navigate ?? '/', self.location.origin)));
});

async function open(to) {
  // Only this site, whatever the message says.
  const url = to.origin === self.location.origin ? to.href : self.location.origin + to.pathname;
  const pages = await self.clients.matchAll({ type: 'window' });
  const page = pages.find((p) => p.url.split('?')[0] === url) ?? pages[0];
  if (!page) return self.clients.openWindow(url);
  try {
    // Loaded anew also when it is the same page: it may have slept for hours.
    await (await page.navigate(url))?.focus();
  } catch {
    await self.clients.openWindow(url);
  }
}

// The browser changed its address by itself: the county stays.
self.addEventListener('pushsubscriptionchange', (e) => {
  e.waitUntil(renew(e.oldSubscription, e.newSubscription));
});

async function renew(old, fresh) {
  if (!old) return;
  const subscription = fresh ?? (await self.registration.pushManager.subscribe(old.options));
  // Without a connection just now: a few tries. After that the page tells it when it is opened (usePush.ts).
  for (const wait of [0, 5_000, 20_000]) {
    await new Promise((go) => setTimeout(go, wait));
    const r = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ subscription, old: old.endpoint }) }).catch(() => null);
    if (r && r.status < 500 && r.status !== 429) return;
  }
}
