/* ──────────────────────────────────────────────────────────────
   Staff preference forms (Staff → Staff Prefs)
   Send each person a link to the phone form, then approve what comes back.
   Approving saves a Directory note and feeds the schedule generator
   (shift, weekend, CA length, time off, blocked dates, fixed pattern).
   ────────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  var FORM = 'https://ronhigley7-sys.github.io/3B-3C-staff-schedule-preference-form/';
  var invites = [], subs = [], msg = '', loaded = false;
  var TD = 'padding:5px 8px;font-size:12px;border-bottom:1px solid var(--border);text-align:left;';
  var IN = 'background:var(--slate);border:1px solid var(--border);border-radius:4px;padding:4px 6px;color:var(--white);font-size:12px;';
  var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function cfg() { var c = typeof getSBConfig === 'function' ? getSBConfig() : null; return c && c.url && c.key ? c : null; }
  function api(path, opts) {
    var c = cfg();
    if (!c) return Promise.reject(new Error('Supabase not connected'));
    opts = opts || {};
    opts.headers = Object.assign({ apikey: c.key, Authorization: 'Bearer ' + c.key, 'Content-Type': 'application/json' }, opts.headers || {});
    return fetch(c.url + '/rest/v1/' + path, opts).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.status === 204 || (opts.method && opts.method !== 'GET' && !/representation/.test(opts.headers.Prefer || '')) ? null : r.json();
    });
  }
  function load() {
    return Promise.all([api('schedule_pref_invites?select=*&order=created_at.desc'), api('schedule_pref_submissions?select=*&order=submitted_at.desc')])
      .then(function (v) { invites = v[0]; subs = v[1]; loaded = true; }).catch(function (e) { msg = 'Could not load forms (' + e.message + ').'; }).then(render);
  }
  function nice(d) { return d ? new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''; }
  function span(r) { return nice(r.from) + (r.to !== r.from ? ' – ' + nice(r.to) : ''); }
  function statusOf(fte) { return fte === '0.25' ? 'PD' : fte === '0.9' || fte === '1' ? 'FT' : fte === '0.6' ? 'PT' : ''; }
  function staffList() { return MASTER_STAFF.filter(function (s) { return /^(RN|LPN|CA|UC)$/.test(s.job); }).slice().sort(function (a, b) { return a.name.localeCompare(b.name); }); }

  function latestPerPerson() {
    var seen = {};
    return subs.map(function (s) { var i = invites.filter(function (x) { return x.token === s.token; })[0]; return i ? { s: s, i: i } : null; })
      .filter(function (o) { if (!o || seen[o.s.token]) return false; seen[o.s.token] = 1; return true; });
  }

  /* send: one link per person per schedule start date */
  function send(name, how) {
    var start = document.getElementById('pf-start').value, due = document.getElementById('pf-due').value;
    if (!start) { msg = 'Pick the schedule start date first.'; return render(); }
    function go(i) {
      var link = FORM + '#t=' + i.token;
      var text = 'Please fill in your 3B/3C schedule preference form' + (due ? ' by ' + nice(due) : '') + ': ' + link + '  This link is just for you.';
      var phone = String((state.phones || {})[name] || '').replace(/[^\d+]/g, ''), email = (state.emails || {})[name] || '';
      if (how === 'text') location.href = 'sms:' + phone + '?&body=' + encodeURIComponent(text);
      else if (how === 'email') location.href = 'mailto:' + encodeURIComponent(email) + '?subject=' + encodeURIComponent('Schedule preference form') + '&body=' + encodeURIComponent(text);
      else if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { msg = 'Copied the message for ' + name + '.'; render(); }, function () { prompt('Copy this message', text); });
      else prompt('Copy this message', text);
      render();
    }
    invite(name, start, due).then(go).catch(function (e) { msg = 'Link not created (' + e.message + ').'; render(); });
  }

  function invite(name, start, due, role) {
    var s = MASTER_STAFF.filter(function (x) { return x.name === name; })[0] || {};
    var find = function () { return invites.filter(function (i) { return i.name === name && (i.period_start || '') === start && (i.return_by || '') === due; })[0]; };
    return (loaded ? Promise.resolve() : load()).then(function () {
      if (find()) return find();
      var fte = String((state.empFTE || {})[name] || '');
      return api('schedule_pref_invites', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ name: name, role: s.job || role || '', status: statusOf(fte), fte: fte, period_start: start || null, return_by: due || null }) })
        .then(function (rows) { invites.unshift(rows[0]); return rows[0]; });
    });
  }
  window.ccPrefLink = function (name, start, due, role) { return invite(name, start, due, role).then(function (i) { return FORM + '#t=' + i.token; }); };

  function noteText(a, approved, denied) {
    var S = { DAY: 'Days', EVE: 'Evenings', NIGHT: 'Nights', ANY: 'No preference' };
    var W = { ODD: 'Odd weekends', EVEN: 'Even weekends', ONLY: 'Weekends only', NONE: 'No preference', W1: '1st weekend', W2: '2nd weekend', W3: '3rd weekend', W4: '4th weekend' };
    var L = ['SCHEDULE PREFERENCE FORM'];
    function add(k, v) { if (v) L.push(k + ': ' + v); }
    if (a.meet) add('WANTS TO MEET', a.issue || 'yes');
    add('Unit', a.unit); add('Role/status/FTE', [a.role, a.status, a.fte].filter(Boolean).join(' / '));
    add('Shift', S[a.shift]); add('Can also work', (a.can || []).join(', ')); add('Swap if needed', { DAY: 'Yes, to days', NIGHT: 'Yes, to nights', EITHER: 'Yes, either', NO: 'No' }[a.swap]); add('CA length', a.caLength); add('Weekends', W[a.weekend]);
    add('Wk1 want', (a.want1 || []).join(' ')); add('Wk1 prefer off', (a.off1 || []).join(' ')); add('Wk2 want', (a.want2 || []).join(' ')); add('Wk2 prefer off', (a.off2 || []).join(' '));
    add('Fixed pattern', a.fixed ? 'yes' : '');
    add('Holidays', [a.winter, a.summer].filter(Boolean).join(' + '));
    add('Time off approved', approved.map(span).join('; ')); add('Time off NOT approved', denied.map(span).join('; '));
    add('Blocked', (a.blocked || []).map(span).join('; ')); add('Notes', a.notes); add('Signed', a.signature);
    return L.join(' | ');
  }

  function datesIn(r) {
    var out = [], d = new Date(r.from + 'T12:00:00'), end = new Date(r.to + 'T12:00:00');
    for (var n = 0; d <= end && n < 62; n++, d.setDate(d.getDate() + 1)) out.push(d.toISOString().split('T')[0]);
    return out;
  }

  function apply(id) {
    var o = latestPerPerson().filter(function (x) { return x.s.id === id; })[0];
    if (!o) return;
    var name = o.i.name, a = o.s.answers || {}, job = (MASTER_STAFF.filter(function (x) { return x.name === name; })[0] || {}).job;
    if (!job) { msg = name + ' is no longer in the Directory. Nothing saved.'; return render(); }
    var off = a.timeOff || [], approved = [], denied = [], skipped = '';
    off.forEach(function (r, n) { var box = document.querySelector('[data-pf-off="' + id + '|' + n + '"]'); (box && box.checked ? approved : denied).push(r); });
    ['empShifts', 'empWeekend', 'empCAHours', 'empVacation', 'empSetSchedule', 'empNotes'].forEach(function (k) { if (!state[k]) state[k] = {}; });
    if (a.shift) state.empShifts[name] = a.shift === 'ANY' ? 'BOTH' : a.shift;
    var wk = { ODD: 'W1', EVEN: 'W2', W1: 'W1', W2: 'W2', W3: 'W3', W4: 'W4' }[a.weekend];
    if (wk) state.empWeekend[name] = wk; else if (a.weekend && state.empWeekend[name] !== 'NONE') delete state.empWeekend[name]; // keep a manager's Mon–Fri rule
    if (job === 'CA' && (a.caLength === '8' || a.caLength === '12')) state.empCAHours[name] = a.caLength;
    var vac = (state.empVacation[name] || []).map(function (x) { return typeof x === 'string' ? { date: x, type: 'VAC' } : x; });
    approved.map(function (r) { return [r, r.type]; }).concat((a.blocked || []).map(function (r) { return [r, 'OTH']; })).forEach(function (p) {
      datesIn(p[0]).forEach(function (d) { if (!vac.some(function (x) { return x.date === d; })) vac.push({ date: d, type: p[1] }); });
    });
    if (vac.length) state.empVacation[name] = vac.sort(function (x, y) { return x.date.localeCompare(y.date); });
    if (a.fixed && ((a.want1 || []).length || (a.want2 || []).length)) {
      var code = '';
      if (job === 'CA') {
        var twelve = (a.caLength || state.empCAHours[name]) === '12';
        code = a.shift === 'DAY' ? (twelve ? 'CA_D12' : 'CA_D') : a.shift === 'NIGHT' ? (twelve ? 'CA_N12' : 'CA_N') : a.shift === 'EVE' && !twelve ? 'CA_E' : '';
      } else if (a.shift === 'DAY' || a.shift === 'NIGHT') code = a.shift;
      if (code) {
        var make = function (list) { var m = {}; DAYS.forEach(function (d) { if ((list || []).indexOf(d) >= 0) m[d] = code; }); return m; };
        state.empSetSchedule[name] = { weekA: make(a.want1), weekB: make(a.want2) };
      } else skipped = ' Fixed pattern not locked in (no single shift picked), set it under Set Schedules.';
    }
    var ts = new Date().toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
    state.empNotes[name] = state.empNotes[name] || [];
    state.empNotes[name].push({ ts: ts, text: noteText(a, approved, denied) });
    persistSave();
    if (typeof renderDirectory === 'function') renderDirectory();
    var when = new Date().toISOString();
    api('schedule_pref_submissions?token=eq.' + o.s.token + '&applied_at=is.null', { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ applied_at: when }) })
      .then(function () { o.s.applied_at = when; msg = 'Saved ' + name + ': Directory note and schedule inputs.' + skipped; })
      .catch(function (e) { msg = 'Saved to ' + name + ', but could not mark the form done (' + e.message + ').'; })
      .then(render);
  }

  function returned() {
    var list = latestPerPerson().filter(function (o) { return !o.s.applied_at; });
    if (!list.length) return '<div style="font-size:12px;color:var(--text3);">No forms waiting for approval.</div>';
    return list.map(function (o) {
      var a = o.s.answers || {};
      return '<div style="border:1px solid var(--border);border-radius:6px;padding:10px;margin-bottom:8px;">' +
        '<div style="font-weight:700;">' + esc(o.i.name) + (a.meet ? ' <span style="color:var(--amber2);">· wants to meet</span>' : '') + '</div>' +
        '<div style="font-size:12px;margin:4px 0;">' + esc(noteText(a, [], []).replace('SCHEDULE PREFERENCE FORM | ', '')) + '</div>' +
        (a.timeOff || []).map(function (r, n) {
          return '<label style="display:block;font-size:12px;"><input type="checkbox" data-pf-off="' + esc(o.s.id) + '|' + n + '"> Approve time off ' + esc(span(r)) + '</label>';
        }).join('') +
        '<button class="btn btn-primary btn-sm" data-pf-apply="' + esc(o.s.id) + '" style="margin-top:6px;">Save to Directory and schedule</button></div>';
    }).join('');
  }

  function sendList() {
    var start = (document.getElementById('pf-start') || {}).value || '';
    return '<details style="margin-top:10px;"' + (sendList.open ? ' open' : '') + ' id="pf-send"><summary style="cursor:pointer;font-size:13px;font-weight:700;">Send forms</summary>' +
      '<div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;">' + staffList().map(function (s) {
        var inv = invites.filter(function (i) { return i.name === s.name && (!start || i.period_start === start); })[0];
        var back = inv && subs.some(function (x) { return x.token === inv.token; });
        function b(how, label, off) { return '<button class="btn btn-ghost btn-sm" data-pf-send="' + how + '" data-name="' + esc(s.name) + '"' + (off ? ' disabled style="opacity:.35;"' : '') + '>' + label + '</button> '; }
        return '<tr><td style="' + TD + 'white-space:nowrap;">' + esc(s.name) + ' <span style="color:var(--text3);">' + s.job + '</span></td><td style="' + TD + 'white-space:nowrap;">' +
          b('text', 'Text', !(state.phones || {})[s.name]) + b('email', 'Email', !(state.emails || {})[s.name]) + b('copy', 'Copy') + '</td><td style="' + TD + 'color:var(--text3);">' +
          (back ? 'Returned' : inv ? 'Link made' : '') + '</td></tr>';
      }).join('') + '</table></div></details>';
  }

  function render() {
    var host = document.getElementById('prefforms-root');
    if (!host) return;
    var start = (document.getElementById('pf-start') || {}).value || (invites[0] && invites[0].period_start) || '';
    var due = (document.getElementById('pf-due') || {}).value || (invites[0] && invites[0].return_by) || '';
    var d = document.getElementById('pf-send'); sendList.open = d ? d.open : false;
    host.innerHTML = '<div class="card" style="margin-bottom:14px;"><div class="card-header"><div class="card-title">Staff preference forms</div><button class="btn btn-ghost btn-sm" id="pf-refresh">↻ Check for returns</button></div>' +
      '<div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:10px;font-size:12px;"><label>Schedule starts <input type="date" id="pf-start" value="' + esc(start) + '" style="' + IN + '"></label>' +
      '<label>Return by <input type="date" id="pf-due" value="' + esc(due) + '" style="' + IN + '"></label></div>' +
      '<div role="status" style="font-size:12px;margin-bottom:8px;">' + esc(msg) + '</div>' + (loaded ? returned() + sendList() : '') + '</div>';
    document.getElementById('pf-refresh').onclick = function () { msg = ''; load(); };
    document.getElementById('pf-start').onchange = render;
    host.querySelectorAll('[data-pf-send]').forEach(function (b) { b.onclick = function () { send(b.dataset.name, b.dataset.pfSend); }; });
    host.querySelectorAll('[data-pf-apply]').forEach(function (b) { b.onclick = function () { b.disabled = true; apply(b.dataset.pfApply); }; });
  }

  document.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('[data-panel="staffprefs"]')) { msg = ''; render(); load(); }
  });
  function arm() { render(); load(); }
  if (document.readyState === 'complete') setTimeout(arm, 3600); else window.addEventListener('load', function () { setTimeout(arm, 3600); });
})();
