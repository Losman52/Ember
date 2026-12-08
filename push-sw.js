// Ember notifications on iPhone (Web Push). Runs in the installed app's service worker,
// even when Ember is closed. The message preview arrives locked; it is unlocked here,
// on the phone, with the couple's preview key, then the message is marked Delivered.

function idbGet(key) {
  return new Promise((resolve) => {
    const req = indexedDB.open('keyval-store');
    req.onupgradeneeded = () => req.result.createObjectStore('keyval');
    req.onerror = () => resolve(undefined);
    req.onsuccess = () => {
      try {
        const tx = req.result.transaction('keyval', 'readonly');
        const g = tx.objectStore('keyval').get(key);
        g.onsuccess = () => resolve(g.result);
        g.onerror = () => resolve(undefined);
      } catch { resolve(undefined); }
    };
  });
}

const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function unlock(previewB64, nonceB64) {
  const keyB64 = await idbGet('previewKey');
  if (!keyB64 || !previewB64) return null;
  try {
    const key = await crypto.subtle.importKey('raw', b64(keyB64), 'AES-GCM', false, ['decrypt']);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(nonceB64) }, key, b64(previewB64));
    return new TextDecoder().decode(plain);
  } catch { return null; }
}

async function receipt(messageId) {
  const raw = await idbGet('receipt');
  if (!raw || !messageId) return;
  const r = JSON.parse(raw);
  try {
    await fetch(r.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: r.anon },
      body: JSON.stringify({ target: r.target, secret: r.secret, message_id: messageId }),
    });
  } catch { /* marked when the app is next opened instead */ }
}

self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = {}; }
  event.waitUntil((async () => {
    // Skip the pop-up if Ember is open on screen right now (it updates live instead).
    const wins = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    const onScreen = wins.some((w) => w.visibilityState === 'visible' && w.focused !== false);
    const text = (await unlock(d.preview, d.preview_nonce)) || d.fallback || 'New message';
    if (d.kind === 'message') await receipt(d.id);
    // iPhone cancels notifications for apps that receive a push without showing anything,
    // so a pop-up is always shown; when Ember is on screen it is short and silent.
    if (onScreen) {
      await self.registration.showNotification(d.title || 'Ember', { body: text, tag: 'onscreen', silent: true });
      setTimeout(() => self.registration.getNotifications({ tag: 'onscreen' }).then((n) => n.forEach((x) => x.close())), 1500);
      return;
    }
    if (self.navigator.setAppBadge) self.navigator.setAppBadge().catch(() => {});
    await self.registration.showNotification(d.title || 'Ember', {
      body: text,
      tag: d.tag || d.id || undefined,
      data: { url: d.url || './' },
      icon: 'icon-192.png',
      badge: 'icon-192.png',
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || './', self.registration.scope).href;
  event.waitUntil((async () => {
    const wins = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) { if ('focus' in w) { w.postMessage({ type: 'open', url }); return w.focus(); } }
    return clients.openWindow(url);
  })());
});
