// Owner sign-in (Supabase Auth). Database requests wait until signed in, then carry the owner's token.
// Employee variance links (?vf=) skip this entirely.
(function () {
  // Staff response links are switched off. To turn them back on, replace these lines with a plain return for ?vf=.
  if (new URLSearchParams(location.search).has('vf')) {
    window.stop();
    document.documentElement.innerHTML = '<body style="font-family:system-ui;padding:32px;text-align:center"><h2>This link has been turned off</h2><p>Nothing can be submitted here. Please see your manager.</p></body>';
    return;
  }
  var URL_ = 'https://xnsdvdfceflmagfhpycw.supabase.co';
  var KEY = 'sb_publishable_X3VPp9di5Ve-fw_uJJTUyQ_Ztzi6mds';
  var STORE = 'ron_cc_session';
  var realFetch = window.fetch.bind(window);
  var waiting = [];
  var pending = null;

  function read() { try { return JSON.parse(localStorage.getItem(STORE)); } catch (e) { return null; } }
  function write(s) { try { s ? localStorage.setItem(STORE, JSON.stringify(s)) : localStorage.removeItem(STORE); } catch (e) {} }
  function fresh(s) { return s && Date.now() < s.expires - 60000; }

  function token(grant, body) {
    return realFetch(URL_ + '/auth/v1/token?grant_type=' + grant, {
      method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok) { var err = new Error(d.error_description || d.msg || 'Sign-in failed'); err.status = r.status; throw err; }
        var s = { access: d.access_token, refresh: d.refresh_token, expires: Date.now() + d.expires_in * 1000 };
        write(s);
        return s;
      });
    });
  }

  // One refresh at a time, including across open tabs: a refresh token only works once.
  function renew() {
    var run = function () {
      var s = read();
      if (!s || fresh(s)) return Promise.resolve();
      return token('refresh_token', { refresh_token: s.refresh }).catch(function (e) {
        var now = read();
        if ((e.status === 400 || e.status === 401) && now && now.refresh === s.refresh) write(null);
      });
    };
    pending = pending || (navigator.locks ? navigator.locks.request(STORE, run) : run())
      .finally(function () { pending = null; });
    return pending;
  }

  function accessToken() {
    var s = read();
    if (fresh(s)) return Promise.resolve(s.access);
    if (s) return renew().then(function () { var n = read(); return n ? n.access : accessToken(); });
    showLogin();
    return new Promise(function (resolve) { waiting.push(resolve); }).then(accessToken);
  }

  var PUB = URL_ + '/storage/v1/object/public/cc-docs/';
  var PRIV = URL_ + '/storage/v1/object/authenticated/cc-docs/';

  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && (input.url || input.href)) || '';
    if (url.indexOf(URL_ + '/rest/') !== 0 && url.indexOf(URL_ + '/storage/') !== 0) return realFetch(input, init);
    // Stored documents are private: read them through the signed-in address.
    if (url.indexOf(PUB) === 0) input = PRIV + url.slice(PUB.length);
    return accessToken().then(function (t) {
      var headers = new Headers((init && init.headers) || (input && input.headers) || {});
      headers.set('apikey', headers.get('apikey') || KEY);
      headers.set('Authorization', 'Bearer ' + t);
      return realFetch(input, Object.assign({}, init, { headers: headers }));
    });
  };

  // A plain link can't carry the sign-in, so fetch the document and open the copy.
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest && e.target.closest('a[href]');
    if (!a || a.href.indexOf(PUB) !== 0) return;
    e.preventDefault();
    var tab = window.open('', '_blank');
    window.fetch(a.href).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.blob();
    }).then(function (blob) {
      var u = URL.createObjectURL(blob);
      if (tab) tab.location.href = u; else location.href = u;
    }).catch(function (err) { if (tab) tab.close(); alert('Could not open the document: ' + err.message); });
  }, true);

  function showLogin() {
    if (document.getElementById('ownerLogin')) return;
    if (!document.body) { document.addEventListener('DOMContentLoaded', showLogin); return; }
    var box = document.createElement('div');
    box.id = 'ownerLogin';
    box.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#10151d;display:flex;align-items:center;justify-content:center;';
    box.innerHTML = '<form style="display:flex;flex-direction:column;gap:10px;width:280px;color:#e8eef5;font-family:system-ui">' +
      '<b>Command Center sign-in</b>' +
      '<input name="email" type="email" placeholder="Email" autocomplete="username" required style="padding:10px;font-size:16px;color:#111;background:#fff">' +
      '<input name="password" type="password" placeholder="Password" autocomplete="current-password" required style="padding:10px;font-size:16px;color:#111;background:#fff">' +
      '<button type="submit" style="padding:10px;color:#111;background:#dbe4ee;cursor:pointer">Sign in</button><span role="alert"></span></form>';
    box.addEventListener('keydown', function (e) { e.stopPropagation(); });
    box.querySelector('form').addEventListener('submit', function (e) {
      e.preventDefault();
      var f = e.target, msg = f.querySelector('[role=alert]');
      msg.textContent = 'Signing in...';
      token('password', { email: f.email.value.trim(), password: f.password.value })
        .then(function () { location.reload(); })
        .catch(function (err) { msg.textContent = err.message; });
    });
    document.body.appendChild(box);
  }

  // Signed in from another tab: release anything that was waiting.
  window.addEventListener('storage', function (e) {
    if (e.key !== STORE || !e.newValue) return;
    var box = document.getElementById('ownerLogin');
    if (box) box.remove();
    waiting.splice(0).forEach(function (r) { r(); });
  });

  window.ccSignOut = function () { write(null); location.reload(); };
  if (!read()) showLogin();
})();
