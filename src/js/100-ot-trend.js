/* ──────────────────────────────────────────────────────────────
   Overtime trend (Staff → Overtime)
   Drop UKG "Overtime Analysis - Employee" Excel exports here. One calendar month
   per file. Only the summary table is kept (name, OT, paid, scheduled OT).
   Saved in its own tracker_state row (key 'ot_monthly') so it syncs across devices
   without touching app_state.
   ────────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  var KEY = 'ot_monthly', HIGH = 40;
  var months = null, msg = '', busy = false;
  var TH = 'text-align:right;padding:6px 8px;font-size:11px;color:var(--text3);border-bottom:1px solid var(--border);white-space:nowrap;';
  var TD = 'text-align:right;padding:5px 8px;font-size:12px;border-bottom:1px solid var(--border);';

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function cfg() { var c = typeof getSBConfig === 'function' ? getSBConfig() : null; return c && c.url && c.key ? c : null; }
  function headers(c) { return { apikey: c.key, Authorization: 'Bearer ' + c.key, 'Content-Type': 'application/json' }; }
  function label(m) { return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m.slice(5, 7) - 1] + ' ' + m.slice(2, 4); }
  function num(v) { var n = parseFloat(String(v == null ? '' : v).replace(/,/g, '')); return isNaN(n) ? 0 : Math.round(n * 100) / 100; }

  /* rows = first sheet as arrays → { month, start, end, staff: {name:[ot,paid,sched]} } */
  function parse(rows) {
    var period = '', head = -1, col = {};
    for (var i = 0; i < rows.length && head < 0; i++) {
      var r = rows[i].map(function (c) { return String(c == null ? '' : c).replace(/\s+/g, ' ').trim(); });
      var t = r.findIndex(function (c) { return /^Time Period/i.test(c); });
      if (t >= 0) period = r.slice(t + 1).filter(Boolean)[0] || '';
      if (r.indexOf('Employee Full Name') >= 0 && r.indexOf('Overtime Hours') >= 0) {
        head = i;
        col = { name: r.indexOf('Employee Full Name'), ot: r.indexOf('Overtime Hours'), paid: r.indexOf('Daily Paid Hours'), sched: r.indexOf('Scheduled Overtime Hours') };
      }
    }
    var m = period.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})\s*-\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (head < 0 || !m) throw new Error('not an Overtime Analysis - Employee export');
    function iso(a, b, c) { return c + '-' + ('0' + a).slice(-2) + '-' + ('0' + b).slice(-2); }
    var start = iso(m[1], m[2], m[3]), end = iso(m[4], m[5], m[6]);
    if (start.slice(0, 7) !== end.slice(0, 7) || start.slice(8) !== '01') throw new Error(period + ' is not one month starting on the 1st');
    var staff = {};
    for (var j = head + 1; j < rows.length; j++) {
      var name = String(rows[j][col.name] == null ? '' : rows[j][col.name]).trim();
      if (/Incremental/i.test(name)) break;
      if (name.indexOf(',') < 0 || rows[j][col.ot] === '' || rows[j][col.ot] == null) continue;
      staff[name] = [num(rows[j][col.ot]), num(rows[j][col.paid]), num(rows[j][col.sched])];
    }
    if (!Object.keys(staff).length) throw new Error('no staff rows found');
    return { month: start.slice(0, 7), start: start, end: end, staff: staff };
  }

  function fetchSaved() {
    var c = cfg();
    if (!c) return Promise.reject(new Error('Supabase not connected'));
    return fetch(c.url + '/rest/v1/tracker_state?key=eq.' + KEY + '&select=value', { headers: headers(c) })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (rows) { return rows.length && rows[0].value ? JSON.parse(rows[0].value) : {}; });
  }
  function load() {
    return fetchSaved().then(function (v) { months = v; }).catch(function (e) { msg = 'Could not load saved months (' + e.message + ').'; }).then(render);
  }

  function addFiles(files) {
    if (busy || !files.length) return;
    if (typeof XLSX === 'undefined') { msg = 'Spreadsheet reader not loaded. Refresh and try again.'; return render(); }
    busy = true; msg = 'Reading ' + files.length + ' file(s)…'; render();
    var found = [], bad = [];
    Promise.all(Array.prototype.map.call(files, function (f) {
      return f.arrayBuffer().then(function (buf) {
        var wb = XLSX.read(new Uint8Array(buf), { type: 'array' });
        found.push(parse(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' })));
      }).catch(function (e) { bad.push(f.name.slice(-40) + ': ' + e.message); });
    })).then(fetchSaved).then(function (saved) {
      var added = [], kept = [];
      found.sort(function (a, b) { return a.end < b.end ? -1 : 1; }).forEach(function (p) {
        if (saved[p.month] && saved[p.month].end > p.end) return kept.push(label(p.month));
        saved[p.month] = { start: p.start, end: p.end, staff: p.staff };
        added.push(label(p.month));
      });
      var done = function () {
        months = saved;
        msg = (added.length ? 'Saved ' + added.join(', ') + '.' : 'Nothing new saved.') +
          (kept.length ? ' Kept the newer copy of ' + kept.join(', ') + '.' : '') + (bad.length ? ' Skipped: ' + bad.join('; ') : '');
      };
      if (!added.length) return done();
      var c = cfg(), h = headers(c); h.Prefer = 'resolution=merge-duplicates,return=minimal';
      return fetch(c.url + '/rest/v1/tracker_state?on_conflict=key', { method: 'POST', headers: h,
        body: JSON.stringify({ key: KEY, value: JSON.stringify(saved), updated_at: new Date().toISOString(), updated_by: 'ot-import' }) })
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); done(); });
    }).catch(function (e) { msg = 'Not saved (' + e.message + ').'; })
      .then(function () { busy = false; render(); });
  }

  function view() {
    var keys = Object.keys(months || {}).sort();
    if (!keys.length) return '<div style="font-size:12px;color:var(--text3);">No months loaded yet.</div>';
    var sum = keys.map(function (k) {
      var m = months[k], days = +m.end.slice(8), full = new Date(+k.slice(0, 4), +k.slice(5, 7), 0).getDate();
      var o = { k: k, ot: 0, sched: 0, n: 0, partial: days < full };
      Object.keys(m.staff).forEach(function (n) { o.ot += m.staff[n][0]; o.sched += m.staff[n][2]; if (m.staff[n][0] > 0) o.n++; });
      o.day = o.ot / days;
      return o;
    });
    var max = Math.max.apply(null, sum.map(function (s) { return s.day; })) || 1;
    var bars = '<div style="display:flex;gap:6px;align-items:flex-end;overflow-x:auto;padding-bottom:4px;">' + sum.map(function (s) {
      return '<div style="flex:1;min-width:52px;text-align:center;" title="' + Math.round(s.sched) + ' scheduled OT hours">' +
        '<div style="font-size:11px;font-weight:700;">' + Math.round(s.ot) + '</div>' +
        '<div style="height:' + Math.max(3, Math.round(s.day / max * 90)) + 'px;background:var(--accent2);border-radius:3px 3px 0 0;' + (s.partial ? 'opacity:.5;' : '') + '"></div>' +
        '<div style="font-size:10px;color:var(--text3);">' + label(s.k) + (s.partial ? '*' : '') + '<br>' + s.day.toFixed(1) + '/day<br>' + s.n + ' staff</div></div>';
    }).join('') + '</div>';

    var recent = keys.slice(-6), full = sum.filter(function (s) { return !s.partial; }).map(function (s) { return s.k; });
    var names = {};
    recent.forEach(function (k) { Object.keys(months[k].staff).forEach(function (n) { names[n] = (names[n] || 0) + months[k].staff[n][0]; }); });
    function ot(k, n) { return months[k] && months[k].staff[n] ? months[k].staff[n][0] : 0; }
    var list = Object.keys(names).map(function (n) {
      var last = full[full.length - 1], flag = '';
      var before = last ? new Date(+last.slice(0, 4), +last.slice(5, 7) - 2, 1) : null;
      var prev = before ? before.getFullYear() + '-' + ('0' + (before.getMonth() + 1)).slice(-2) : '';
      if (ot(last, n) >= HIGH && ot(prev, n) >= HIGH) flag = 'Review: ' + HIGH + '+ two months';
      else if (ot(last, n) >= HIGH) flag = HIGH + '+ in ' + label(last);
      return { n: n, total: names[n], flag: flag };
    }).sort(function (a, b) { return (b.flag.indexOf('Review') === 0) - (a.flag.indexOf('Review') === 0) || b.total - a.total; }).slice(0, 15);
    var table = '<div style="overflow-x:auto;margin-top:12px;"><table style="width:100%;border-collapse:collapse;"><thead><tr><th style="' + TH + 'text-align:left;">Staff (top 15)</th>' +
      recent.map(function (k) { return '<th style="' + TH + '">' + label(k) + '</th>'; }).join('') + '<th style="' + TH + '">Total</th><th style="' + TH + 'text-align:left;">Flag</th></tr></thead><tbody>' +
      list.map(function (p) {
        return '<tr><td style="' + TD + 'text-align:left;white-space:nowrap;">' + esc(p.n) + '</td>' + recent.map(function (k) {
          var v = ot(k, p.n);
          return '<td style="' + TD + (v >= HIGH ? 'color:var(--red2);font-weight:700;' : '') + '">' + (v ? Math.round(v) : '—') + '</td>';
        }).join('') + '<td style="' + TD + 'font-weight:700;">' + Math.round(p.total) + '</td><td style="' + TD + 'text-align:left;color:var(--amber2);white-space:nowrap;">' + p.flag + '</td></tr>';
      }).join('') + '</tbody></table></div>';

    var gaps = [], d = new Date(+keys[0].slice(0, 4), +keys[0].slice(5, 7) - 1, 1);
    for (;;) {
      var k = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2);
      if (k > keys[keys.length - 1]) break;
      if (!months[k]) gaps.push(label(k));
      d.setMonth(d.getMonth() + 1);
    }
    return (gaps.length ? '<div style="font-size:12px;color:var(--amber2);margin-bottom:8px;">Missing: ' + gaps.join(', ') + '</div>' : '') + bars + table +
      '<div style="font-size:11px;color:var(--text3);margin-top:8px;">* partial month. UKG lists only staff in your home list on the day you run the report, so older months can read low. Load each month as it closes to keep history whole.</div>';
  }

  function render() {
    var host = document.getElementById('ottrend-root');
    if (!host) return;
    host.innerHTML = '<div class="card" style="margin-bottom:14px;"><div class="card-header"><div class="card-title">Monthly overtime trend (UKG)</div></div>' +
      '<label id="ott-drop" style="display:block;border:1px dashed var(--border);border-radius:6px;padding:12px;text-align:center;cursor:pointer;font-size:12px;margin-bottom:10px;">' +
      '<b>Drop UKG overtime Excel files here</b> or click to pick. One month per file, starting on the 1st.' +
      '<input type="file" id="ott-file" accept=".xlsx,.xls" multiple style="display:none;"></label>' +
      '<div role="status" style="font-size:12px;margin-bottom:8px;">' + esc(msg) + '</div>' + (months ? view() : '') + '</div>';
    var drop = document.getElementById('ott-drop');
    document.getElementById('ott-file').onchange = function () { addFiles(this.files); };
    drop.ondragover = function (e) { e.preventDefault(); };
    drop.ondrop = function (e) { e.preventDefault(); addFiles(e.dataTransfer.files); };
  }

  document.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('[data-panel="overtime"]')) { msg = ''; render(); load(); }
  });
  function arm() { render(); load(); }
  if (document.readyState === 'complete') setTimeout(arm, 3400); else window.addEventListener('load', function () { setTimeout(arm, 3400); });
})();
