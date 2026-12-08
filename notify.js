// Ember: normal phone notifications for changes made on this phone.
// - Couple tasks, savings, moods, posts and stories: the partner gets a push from the server,
//   and the person who made the change gets a notification here too.
// - Personal tasks and savings: only the person who made the change gets a notification.
(function () {
  if (window.emberSelfNotify) return;
  var TABS = { message: 'chat', task: 'tasks', savings: 'savings' };

  // Your own changes read as "You ..." on your phone.
  function asYou(text) {
    var me = window.__emberMe;
    if (!me || !text) return text;
    var i = text.indexOf(me);
    if (i < 0 || i > 4) return text;
    var t = text.slice(0, i) + 'You' + text.slice(i + me.length);
    return t.replace(/^(\S*\s?)You feels /, '$1You feel ')
            .replace('added to their story', 'added to your story')
            .replace('You liked your story', 'You liked their story')
            .replace(/\b(your|their) mood\b/, function (m, w) { return (w === 'your' ? 'their' : 'your') + ' mood'; });
  }

  window.emberSelfNotify = function (n) {
    try {
      if (!n || !n.body) return;
      var body = asYou(n.body);
      var tag = 'self-' + (n.tag || Date.now());
      var url = n.url || (TABS[n.kind] ? './?tab=' + TABS[n.kind] : './');
      var cap = window.Capacitor;
      if (cap && cap.isNativePlatform && cap.isNativePlatform()) {
        cap.nativePromise('EmberNotify', 'show', { kind: n.kind || 'notice', title: 'Ember', body: body, tag: tag, url: url }).catch(function () {});
        return;
      }
      if (!('Notification' in window) || Notification.permission !== 'granted' || !navigator.serviceWorker) return;
      navigator.serviceWorker.ready.then(function (r) {
        return r.showNotification('Ember', {
          body: body, tag: tag, renotify: true, vibrate: [200, 100, 200], timestamp: Date.now(),
          icon: 'logo.png', badge: 'notification-badge.png', data: { url: url },
        });
      }).catch(function () {});
    } catch (e) { /* never break the app */ }
  };
})();
