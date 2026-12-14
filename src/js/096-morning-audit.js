/* Morning Audits page (Quality tab): shows the Daily Audit Check app. */
(function () {
  'use strict';

  /* Daily Audit Check (the Audit app's daily.html) shown at the top of this page. It is loaded only while the
     page is open, because its own 15-minute idle lock shares this sign-in. */
  function touch() { try { localStorage.setItem('daily_active', Date.now()); } catch (e) {} }
  function dailyFrame() {
    var panel = document.getElementById('panel-morningaudit'), host = document.getElementById('daily-audit-frame');
    if (!panel || !host) return;
    var open = panel.classList.contains('active'), f = host.querySelector('iframe');
    if (!open) { if (f) host.innerHTML = ''; return; }
    if (f) return;
    touch();   // opening this page is activity, so an old daily-page timestamp does not sign you out
    f = document.createElement('iframe');
    f.title = 'Daily Audit Check';
    f.style.cssText = 'width:100%;height:80vh;border:1px solid var(--border);border-radius:8px;background:#121212;color-scheme:dark;';
    f.onload = function () {
      var d; try { d = f.contentDocument; } catch (e) { return; }
      if (!d || !d.body) return;
      d.documentElement.style.colorScheme = 'dark';
      var fit = function () { if (f.offsetParent) f.style.height = Math.max(500, d.body.offsetHeight + 40) + 'px'; };
      try { new f.contentWindow.ResizeObserver(fit).observe(d.body); } catch (e) {}
      fit();
    };
    f.src = '../Audit/daily.html';
    host.appendChild(f);
  }
  ['pointerdown', 'keydown', 'scroll'].forEach(function (n) {
    window.addEventListener(n, function () { if (document.querySelector('#daily-audit-frame iframe')) touch(); }, { capture: true, passive: true });
  });
  (function () {
    var panel = document.getElementById('panel-morningaudit');
    if (!panel) return;
    new MutationObserver(dailyFrame).observe(panel, { attributes: true, attributeFilter: ['class'] });
    dailyFrame();
  })();
})();
