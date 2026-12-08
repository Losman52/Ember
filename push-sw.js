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

// Is Ember really open on screen right now?
// iPhone keeps reporting a backgrounded (frozen) Ember window as "visible" and "focused",
// which used to make every notification silent and vanish after 1.5s. So the window is
// asked directly: only a live page on screen can answer, a frozen one stays quiet.
async function onScreenNow() {
  const wins = await clients.matchAll({ type: 'window', includeUncontrolled: true });
  const candidates = wins.filter((w) => w.visibilityState === 'visible');
  if (!candidates.length) return false;
  const answers = candidates.map((w) => new Promise((resolve) => {
    try {
      const ch = new MessageChannel();
      const timer = setTimeout(() => resolve(false), 400);
      ch.port1.onmessage = (e) => { clearTimeout(timer); resolve(!!(e.data && e.data.visible)); };
      w.postMessage({ type: 'ember-onscreen?' }, [ch.port2]);
    } catch { resolve(false); }
  }));
  return (await Promise.all(answers)).some(Boolean);
}

// Red dot with the unread count on the home-screen icon: one per notification still waiting.
// Opening Ember clears the notifications and the badge.
async function updateBadge() {
  if (!self.navigator.setAppBadge) return;
  try {
    const shown = (await self.registration.getNotifications()).filter((n) => n.tag !== 'onscreen');
    const count = Math.max(shown.length, 1);
    await self.navigator.setAppBadge(count);
  } catch {
    try { await self.navigator.setAppBadge(); } catch { /* badges not allowed */ }
  }
}

self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = {}; }
  event.waitUntil((async () => {
    const [onScreen, unlocked] = await Promise.all([onScreenNow().catch(() => false), unlock(d.preview, d.preview_nonce)]);
    const text = unlocked || d.fallback || 'New message';
    if (d.kind === 'message') await receipt(d.id);
    // iPhone cancels notifications for apps that receive a push without showing anything,
    // so a pop-up is always shown; when Ember is really on screen it is short and silent.
    if (onScreen) {
      // Ember shows its own pop-up at the top of the screen instead (except messages on the Chat tab).
      const wins = await clients.matchAll({ type: 'window', includeUncontrolled: true });
      wins.forEach((w) => w.postMessage({ type: 'ember-popup', kind: d.kind, id: d.id, title: d.title || 'Ember', body: text }));
      await self.registration.showNotification(d.title || 'Ember', { body: text, tag: 'onscreen', silent: true, icon: 'logo.png' });
      await new Promise((r) => setTimeout(r, 1500));
      (await self.registration.getNotifications({ tag: 'onscreen' })).forEach((x) => x.close());
      return;
    }
    await self.registration.showNotification(d.title || 'Ember', {
      body: text,
      tag: d.tag || d.id || ('ember-' + Date.now()),
      renotify: true, // sound and vibrate again even when replacing an older notification
      silent: false,
      requireInteraction: false,
      vibrate: [200, 100, 200],
      timestamp: Date.now(),
      data: { url: d.url || './' },
      icon: 'logo.png',
      badge: 'notification-badge.png',
    });
    await updateBadge();
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || './', self.registration.scope).href;
  event.waitUntil((async () => {
    await updateBadgeAfterClose();
    const wins = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) { if ('focus' in w) { w.postMessage({ type: 'open', url }); return w.focus(); } }
    return clients.openWindow(url);
  })());
});

self.addEventListener('notificationclose', (event) => { event.waitUntil(updateBadgeAfterClose()); });

async function updateBadgeAfterClose() {
  if (!self.navigator.setAppBadge) return;
  try {
    const left = (await self.registration.getNotifications()).filter((n) => n.tag !== 'onscreen').length;
    if (left > 0) await self.navigator.setAppBadge(left);
    else if (self.navigator.clearAppBadge) await self.navigator.clearAppBadge();
  } catch { /* ignore */ }
}
