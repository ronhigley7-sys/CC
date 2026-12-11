/* ──────────────────────────────────────────────────────────────
   Education follow-up (Education tab)
   Who is overdue, who has items due in 30 days, when each was last reminded,
   and who is still open after a reminder. Reminder history and report date are
   saved in their own tracker_state row (key 'edu_followup').
   "Reminded" = the text, email or printout was opened from CC; CC cannot
   confirm it was sent.
   ────────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  var KEY = 'edu_followup', SOON = 30, STALE = 14;
  var data = null, err = '';
  var TH = 'text-align:left;padding:6px 8px;font-size:11px;color:var(--text3);border-bottom:1px solid var(--border);white-space:nowrap;';
  var TD = 'padding:5px 8px;font-size:12px;border-bottom:1px solid var(--border);';

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function cfg() { var c = typeof getSBConfig === 'function' ? getSBConfig() : null; return c && c.url && c.key ? c : null; }
  function headers(c) { return { apikey: c.key, Authorization: 'Bearer ' + c.key, 'Content-Type': 'application/json' }; }
  function today() { var d = new Date(); d.setHours(0, 0, 0, 0); return d; }
  function iso(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function short(s) { return s ? +s.slice(5, 7) + '/' + +s.slice(8, 10) : ''; }
  function dueOf(item) { var m = item.match(/\(Due: ([^)]+)\)$/); var d = m ? new Date(m[1]) : null; return d && !isNaN(d) ? d : null; }

  function fetchSaved() {
    var c = cfg();
    if (!c) return Promise.reject(new Error('Supabase not connected'));
    return fetch(c.url + '/rest/v1/tracker_state?key=eq.' + KEY + '&select=value', { headers: headers(c) })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (rows) { var v = rows.length && rows[0].value ? JSON.parse(rows[0].value) : {}; v.notices = v.notices || {}; return v; });
  }
  function update(change) {
    // re-read first so another device's reminders are not overwritten
    return fetchSaved().then(function (v) {
      change(v);
      var c = cfg();
      return fetch(c.url + '/rest/v1/tracker_state?on_conflict=key', {
        method: 'POST',
        headers: Object.assign({ Prefer: 'resolution=merge-duplicates' }, headers(c)),
        body: JSON.stringify({ key: KEY, value: JSON.stringify(v), updated_at: new Date().toISOString() })
      }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); data = v; err = ''; });
    }).catch(function (e) { err = 'Not saved (' + e.message + ').'; }).then(render);
  }
  function load() {
    return fetchSaved().then(function (v) { data = v; err = ''; }).catch(function (e) { err = 'Could not load reminder history (' + e.message + ').'; }).then(render);
  }

  function rows() {
    var t = today(), edge = new Date(t.getTime()); edge.setDate(edge.getDate() + SOON);
    // people on the report but not in the Directory are listed last and never flagged
    var known = {};
    MASTER_STAFF.forEach(function (s) { known[s.name] = 1; });
    var people = MASTER_STAFF.filter(function (s) { return s.job !== 'NURSE MGR'; })
      .concat(Object.keys(state.pendingEdu).filter(function (n) { return !known[n]; }).map(function (n) { return { name: n, job: 'not in Directory', outside: true }; }));
    return people.map(function (s) {
      var items = (state.pendingEdu[s.name] || []), over = [], soon = [], oldest = null;
      items.forEach(function (i) {
        var d = dueOf(i);
        if (!d) return;
        if (d < t) { over.push(i); if (!oldest || d < oldest) oldest = d; }
        else if (d <= edge) soon.push(i);
      });
      var past = ((data || {}).notices || {})[s.name] || [];
      var last = past[past.length - 1];
      var repeat = !s.outside && !!last && past.some(function (n) { return n.d < iso(t) && n.overdue.some(function (i) { return over.indexOf(i) >= 0; }); });
      return { name: s.name, job: s.job, outside: !!s.outside, over: over, soon: soon, oldest: oldest, last: last, times: past.length, repeat: repeat };
    }).filter(function (r) { return r.over.length || r.soon.length; })
      .sort(function (a, b) { return (a.outside - b.outside) || (b.repeat - a.repeat) || (b.over.length - a.over.length) || (b.soon.length - a.soon.length); });
  }

  function render() {
    var host = document.getElementById('edufollow-root');
    if (!host) return;
    var list = rows();
    var late = list.filter(function (r) { return r.over.length; });
    var items = late.reduce(function (a, r) { return a + r.over.length; }, 0);
    var at = (data || {}).importedAt;
    var age = at ? Math.floor((today() - new Date(at + 'T00:00:00')) / 86400000) : null;
    var asOf = !at ? 'Upload the HealthStream report with Import Education CSV to date this list.'
      : 'HealthStream report loaded ' + short(at) + (age > STALE ? ' — over ' + STALE + ' days old. Upload a new one before reminding anyone.' : '');
    host.innerHTML = '<div class="card" style="margin-bottom:14px;"><div class="card-header"><div class="card-title">Who is behind</div></div>' +
      '<div style="font-size:12px;margin-bottom:6px;color:' + (!at || age > STALE ? 'var(--amber2)' : 'var(--text3)') + ';">' + asOf + '</div>' +
      '<div style="font-size:13px;margin-bottom:8px;"><b>' + late.length + '</b> staff overdue (' + items + ' items) · <b>' +
      list.filter(function (r) { return r.soon.length; }).length + '</b> with items due in ' + SOON + ' days</div>' +
      (err ? '<div role="status" style="font-size:12px;color:var(--red2);margin-bottom:6px;">' + esc(err) + '</div>' : '') +
      (list.length ? '<div style="max-height:360px;overflow:auto;"><table style="width:100%;border-collapse:collapse;"><thead><tr>' +
        ['Staff', 'Overdue', 'Oldest due', 'Due in ' + SOON + 'd', 'Reminded', ''].map(function (h) { return '<th style="' + TH + '">' + h + '</th>'; }).join('') +
        '</tr></thead><tbody>' + list.map(function (r) {
          return '<tr><td style="' + TD + '">' + esc(r.name) + ' <span style="color:var(--text3);">' + esc(r.job) + '</span>' +
            (r.repeat ? ' <span style="color:var(--red2);font-weight:700;">Still open after reminder: coach</span>' : '') + '</td>' +
            '<td style="' + TD + (r.over.length ? 'color:var(--red2);font-weight:700;' : '') + '">' + r.over.length + '</td>' +
            '<td style="' + TD + '">' + (r.oldest ? (r.oldest.getMonth() + 1) + '/' + r.oldest.getDate() + '/' + String(r.oldest.getFullYear()).slice(2) : '') + '</td>' +
            '<td style="' + TD + '">' + r.soon.length + '</td>' +
            '<td style="' + TD + 'white-space:nowrap;">' + (r.last ? short(r.last.d) + ' (' + r.times + ')' : '—') + '</td>' +
            '<td style="' + TD + 'text-align:right;"><button class="btn btn-ghost btn-sm" data-edu-remind="' + esc(r.name) + '">Draft reminder</button></td></tr>';
        }).join('') + '</tbody></table></div>' : '<div style="font-size:12px;color:var(--green2);">Nobody is overdue or due soon.</div>') +
      '</div>';
  }

  window.eduFollowImported = function () { render(); update(function (v) { v.importedAt = iso(today()); }); };

  var send = window.doNotify;
  window.doNotify = function (type) {
    var name = _notifyName;
    send(type);
    var opened = type === 'print' || (type === 'sms' ? state.phones[name] : state.emails[name]);
    if (!opened) return;
    var over = (state.pendingEdu[name] || []).filter(function (i) { var d = dueOf(i); return d && d < today(); });
    update(function (v) {
      var list = v.notices[name] = v.notices[name] || [], d = iso(today());
      if (list.length && list[list.length - 1].d === d) list.pop();
      list.push({ d: d, via: type, overdue: over });
    });
  };

  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-edu-remind]');
    if (b) return openNotifyModal(b.getAttribute('data-edu-remind'));
    if (e.target.closest && e.target.closest('[data-panel="education"]')) { render(); load(); }
  });
  function arm() { render(); load(); }
  if (document.readyState === 'complete') setTimeout(arm, 3500); else window.addEventListener('load', function () { setTimeout(arm, 3500); });
})();
