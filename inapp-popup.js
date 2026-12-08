// Ember in-app pop-ups: shown at the top of the screen while Ember is open.
// - Messages from your partner pop up anywhere except the Chat tab (or when Chat is on screen).
// - Couple tasks, savings, moods, posts and stories pop up for both of you.
// - Personal tasks and savings pop up only for the person who made the change.
(function () {
  if (window.emberPopup) return;

  var TABS = { message: 'chat', task: 'tasks', savings: 'savings' };
  var recent = {};

  function chatOnScreen() {
    var wide = window.matchMedia && window.matchMedia('(min-width: 700px)').matches; // chat sits beside the other tabs
    var tab = null;
    try { tab = sessionStorage.getItem('ember:tab'); } catch (e) { /* ignore */ }
    var sub = null;
    try { sub = sessionStorage.getItem('ember:sub'); } catch (e) { /* ignore */ }
    if (wide) return !sub || !String(sub).startsWith('story:');
    return tab === 'chat';
  }

  // Your own changes read as "You ..." on your phone.
  function asYou(text) {
    var me = window.__emberMe;
    if (!me || !text) return text;
    var i = text.indexOf(me);
    if (i < 0 || i > 4) return text;
    var t = text.slice(0, i) + 'You' + text.slice(i + me.length);
    return t.replace(/^(\S*\s?)You feels /, '$1You feel ')
            .replace('added to their story', 'added to your story')
            .replace('You liked your story', 'You liked their story');
  }

  function css() {
    if (document.getElementById('ember-popup-css')) return;
    var st = document.createElement('style');
    st.id = 'ember-popup-css';
    st.textContent =
      '.ember-pop-wrap{position:fixed;left:0;right:0;top:0;z-index:2147483000;display:flex;flex-direction:column;align-items:center;gap:8px;padding:calc(env(safe-area-inset-top,0px) + 8px) 10px 0;pointer-events:none}' +
      '.ember-pop{pointer-events:auto;width:min(560px,100%);display:flex;gap:12px;align-items:flex-start;padding:12px 14px;border-radius:18px;background:rgba(28,22,26,.94);color:#fff;box-shadow:0 10px 30px rgba(0,0,0,.35);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);font:inherit;text-align:left;border:0;cursor:pointer;transform:translateY(-130%);opacity:0;transition:transform .32s cubic-bezier(.2,.9,.3,1.2),opacity .25s}' +
      '.ember-pop.in{transform:none;opacity:1}' +
      '.ember-pop img{width:34px;height:34px;flex:none;object-fit:contain;margin-top:2px}' +
      '.ember-pop b{display:block;font-size:15px;margin-bottom:2px}' +
      '.ember-pop span{display:block;font-size:14px;line-height:1.35;opacity:.92;white-space:pre-wrap;word-break:break-word;max-height:7.5em;overflow:hidden}';
    document.head.appendChild(st);
  }

  function wrap() {
    var w = document.querySelector('.ember-pop-wrap');
    if (!w) { w = document.createElement('div'); w.className = 'ember-pop-wrap'; w.setAttribute('aria-live', 'polite'); document.body.appendChild(w); }
    return w;
  }

  function openTab(tab) {
    if (!tab) return;
    var url = location.origin + location.pathname + '?tab=' + tab;
    try { navigator.serviceWorker && navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'open', url: url } })); } catch (e) { /* ignore */ }
  }

  window.emberPopup = function (n) {
    try {
      if (!n || !n.body) return;
      if (document.visibilityState !== 'visible') return; // the system notification covers it
      if (n.kind === 'message' && chatOnScreen()) return;
      var key = n.id || (n.kind + '|' + n.body);
      var now = Date.now();
      if (recent[key] && now - recent[key] < 8000) return;
      recent[key] = now;

      css();
      var title = n.self ? 'Ember' : (n.title || window.__emberPartner || 'Ember');
      var body = n.self ? asYou(n.body) : n.body;
      var el = document.createElement('button');
      el.type = 'button';
      el.className = 'ember-pop';
      el.innerHTML = '<img alt="" src="logo.png"><div><b></b><span></span></div>';
      el.querySelector('b').textContent = title;
      el.querySelector('span').textContent = body;
      var w = wrap();
      w.appendChild(el);
      while (w.children.length > 3) w.removeChild(w.firstChild);
      requestAnimationFrame(function () { requestAnimationFrame(function () { el.classList.add('in'); }); });
      if (!n.self && navigator.vibrate) { try { navigator.vibrate([60, 40, 60]); } catch (e) { /* ignore */ } }

      var gone = false;
      function hide() {
        if (gone) return; gone = true;
        el.classList.remove('in');
        setTimeout(function () { el.remove(); }, 350);
      }
      var timer = setTimeout(hide, n.kind === 'message' ? 5500 : 4000);
      el.addEventListener('click', function () { clearTimeout(timer); hide(); openTab(TABS[n.kind]); });
      var y0 = null;
      el.addEventListener('touchstart', function (e) { y0 = e.touches[0].clientY; }, { passive: true });
      el.addEventListener('touchmove', function (e) { if (y0 !== null && e.touches[0].clientY - y0 < -15) { clearTimeout(timer); hide(); } }, { passive: true });
    } catch (e) { /* never break the app */ }
  };

  // Pushes that arrive while Ember is open (iPhone): the notification worker hands them over.
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', function (e) {
      if (e.data && e.data.type === 'ember-popup') window.emberPopup(e.data);
    });
  }
})();
