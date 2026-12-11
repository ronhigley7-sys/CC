/* ──────────────────────────────────────────────────────────────
   Audit Compliance (Quality menu)
   Reads public.audit_checks, filled nightly from the Smartsheet chart, pain and
   behavioral audits by the audit-checks-sync edge function. 3B/3C only.
   Checkbox results only: no patient fields, no free text.
   The only thing written back is staff_names (who to coach).
   ────────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  var MEASURES = [
    ['pain_goal', 'Pain goal on admission'],
    ['pain_admit', 'Pain assessed on admission'],
    ['pain_reassess', 'Pain reassessment on time'],
    ['pain_shift', 'Pain assessed every shift'],
    ['pain_followup', 'Follow-up when goal not met'],
    ['care_plan', 'Care plan complete'],
    ['cp_started', 'Care plan started within 12 h'],
    ['cp_interventions', 'Care plan interventions'],
    ['cssr', 'CSSR'],
    ['bh_vitals', 'Behavioral / SI vital signs'],
    ['bh_reassess', 'Behavioral re-assessments'],
    ['order_11', '1:1 order'],
    ['sitter_log', 'Sitter log'],
    ['belongings', 'Belongings'],
    ['dc_11', '1:1 discontinued properly']
  ];
  var LABEL = {}; MEASURES.forEach(function (m) { LABEL[m[0]] = m[1]; });
  var TYPE = { chart: 'Chart', pain: 'Pain', behavioral: 'Behavioral' };
  var TARGET = 90;

  var data = null, loading = false, error = '', loadedAt = 0, lastSync = '';
  var ui = { days: 28, unit: 'all', show: 'unassigned', limit: 40 };

  var TH = 'text-align:left;padding:6px 8px;font-size:11px;color:var(--text3);border-bottom:1px solid var(--border);white-space:nowrap;';
  var TD = 'padding:6px 8px;font-size:12px;border-bottom:1px solid var(--border);';
  var IN = 'background:var(--slate);border:1px solid var(--border);color:var(--white);padding:6px 8px;border-radius:4px;font-size:12px;';

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function dayKey(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function ago(n) { var d = new Date(); d.setDate(d.getDate() - n); return dayKey(d); }
  function md(d) { return d.slice(5, 7) + '/' + d.slice(8, 10); }
  function missed(r) { return MEASURES.filter(function (m) { return r.checks[m[0]] === false; }).map(function (m) { return m[0]; }); }
  function cfg() { return typeof getSBConfig === 'function' ? getSBConfig() : null; }
  function headers(c) { return { apikey: c.key, Authorization: 'Bearer ' + c.key }; }

  function load(force) {
    var c = cfg();
    if (loading || !c || !c.url || !c.key) return Promise.resolve();
    if (!force && data && Date.now() - loadedAt < 10 * 60000) return Promise.resolve();
    loading = true; error = '';
    var all = [];
    function page(offset) {
      return fetch(c.url + '/rest/v1/audit_checks?select=*&order=check_date.desc,id.asc&limit=1000&offset=' + offset, { headers: headers(c) })
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(function (rows) { all = all.concat(rows); return rows.length === 1000 ? page(offset + 1000) : all; });
    }
    return page(0).then(function (rows) {
      data = rows; loadedAt = Date.now();
      lastSync = rows.reduce(function (m, r) { return r.synced_at > m ? r.synced_at : m; }, '');
    }).catch(function (e) { error = String(e.message || e); })
      .then(function () { loading = false; render(); });
  }

  function save(row, names) {
    var c = cfg(), before = row.staff_names;
    row.staff_names = names; render();
    var h = headers(c); h['Content-Type'] = 'application/json'; h.Prefer = 'return=minimal';
    fetch(c.url + '/rest/v1/audit_checks?id=eq.' + encodeURIComponent(row.id), { method: 'PATCH', headers: h, body: JSON.stringify({ staff_names: names }) })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); })
      .catch(function (e) { row.staff_names = before; render(); alert('Name not saved: ' + e.message); });
  }

  function inScope(from, to) {
    return (data || []).filter(function (r) {
      return r.check_date >= from && (!to || r.check_date < to) && (ui.unit === 'all' || r.unit === ui.unit);
    });
  }
  function tally(rows, key) {
    var n = 0, p = 0;
    rows.forEach(function (r) { if (key in r.checks) { n++; if (r.checks[key]) p++; } });
    return { n: n, pass: p, pct: n ? Math.round(p / n * 100) : null };
  }
  function pct(t) {
    if (!t.n) return '<span style="color:var(--text3);">—</span>';
    var col = t.pct >= TARGET ? 'var(--green2)' : t.pct >= TARGET - 10 ? 'var(--amber2)' : 'var(--red2)';
    return '<span style="color:' + col + ';font-weight:700;">' + t.pct + '%</span> <span style="color:var(--text3);font-size:10px;">(' + t.pass + '/' + t.n + ')</span>';
  }

  /* misses assigned to one person, used here and on the Scorecard 1:1 sheet */
  function missesFor(name, from) {
    return (data || []).filter(function (r) { return r.check_date >= from && (r.staff_names || []).indexOf(name) >= 0 && missed(r).length; })
      .map(function (r) { return { date: r.check_date, type: TYPE[r.audit_type], unit: r.unit, items: missed(r).map(function (k) { return LABEL[k]; }) }; });
  }

  function render() {
    var host = document.getElementById('auditcomp-root');
    if (!host) return;
    var head = '<div class="section-header"><div><div class="section-title">📋 Audit Compliance</div>' +
      '<div class="section-sub">Smartsheet chart, pain and behavioral audits for 3B/3C, pulled every morning. Nothing to upload.' +
      (lastSync ? ' Last sync ' + esc(new Date(lastSync).toLocaleString()) + '.' : '') + '</div></div></div>';
    if (!data) {
      host.innerHTML = head + '<div class="card" style="padding:14px;">' + (error ? 'Could not load audits (' + esc(error) + ').' : 'Loading audits…') +
        ' <button type="button" class="btn btn-primary btn-sm" id="ac-reload">Retry</button></div>';
      document.getElementById('ac-reload').onclick = function () { load(true); };
      return;
    }
    var from = ago(ui.days), rows = inScope(from), prior = inScope(ago(ui.days * 2), from);
    var stale = lastSync && Date.now() - new Date(lastSync).getTime() > 36 * 3600000;

    var summary = MEASURES.map(function (m) {
      var now = tally(rows, m[0]), was = tally(prior, m[0]);
      if (!now.n && !was.n) return '';
      var d = now.n && was.n ? now.pct - was.pct : null;
      return '<tr><td style="' + TD + '">' + esc(m[1]) + '</td><td style="' + TD + '">' + pct(now) + '</td><td style="' + TD + '">' + pct(was) + '</td><td style="' + TD + '">' +
        (d === null || d === 0 ? '—' : '<span style="color:' + (d > 0 ? 'var(--green2)' : 'var(--red2)') + ';">' + (d > 0 ? '▲ ' : '▼ ') + Math.abs(d) + '</span>') + '</td></tr>';
    }).join('');

    var who = {};
    rows.forEach(function (r) {
      var mk = missed(r);
      if (!mk.length) return;
      (r.staff_names || []).forEach(function (n) {
        var o = who[n] || (who[n] = { n: 0, items: {} });
        o.n++; mk.forEach(function (k) { o.items[k] = (o.items[k] || 0) + 1; });
      });
    });
    var coach = Object.keys(who).sort(function (a, b) { return who[b].n - who[a].n || a.localeCompare(b); }).map(function (n) {
      var items = Object.keys(who[n].items).sort(function (a, b) { return who[n].items[b] - who[n].items[a]; })
        .map(function (k) { return esc(LABEL[k]) + ' ×' + who[n].items[k]; }).join(' · ');
      return '<tr><td style="' + TD + 'font-weight:600;white-space:nowrap;">' + esc(n) + '</td><td style="' + TD + '">' + who[n].n + '</td><td style="' + TD + '">' + items + '</td>' +
        '<td style="' + TD + '"><button type="button" class="btn btn-primary btn-sm" data-ac-print="' + esc(n) + '">1:1 sheet</button></td></tr>';
    }).join('');

    var staff = (typeof MASTER_STAFF !== 'undefined' ? MASTER_STAFF : []).filter(function (s) { return ['RN', 'LPN', 'CA'].indexOf(s.job) >= 0; })
      .slice().sort(function (a, b) { return a.name.localeCompare(b.name); });
    var opts = '<option value="">+ add name</option>' + staff.map(function (s) { return '<option value="' + esc(s.name) + '">' + esc(s.name) + ' (' + s.job + ')</option>'; }).join('');
    var misses = rows.filter(function (r) { return missed(r).length && (ui.show === 'all' || !(r.staff_names || []).length); });
    var list = misses.slice(0, ui.limit).map(function (r) {
      var chips = (r.staff_names || []).map(function (n) {
        return '<span style="display:inline-block;background:rgba(255,255,255,.08);border-radius:10px;padding:2px 8px;margin:2px;">' + esc(n) +
          ' <a href="#" data-ac-rm="' + esc(r.id) + '" data-name="' + esc(n) + '" title="Remove" style="color:var(--red2);text-decoration:none;">×</a></span>';
      }).join('');
      return '<tr><td style="' + TD + 'white-space:nowrap;">' + md(r.check_date) + (r.shift ? ' ' + esc(r.shift) : '') + '</td><td style="' + TD + '">' + esc(r.unit) + '</td><td style="' + TD + '">' + TYPE[r.audit_type] + '</td>' +
        '<td style="' + TD + '">' + missed(r).map(function (k) { return esc(LABEL[k]); }).join(', ') + '</td>' +
        '<td style="' + TD + '">' + chips + '<select data-ac-add="' + esc(r.id) + '" style="' + IN + 'max-width:170px;">' + opts + '</select></td></tr>';
    }).join('');

    function table(headings, body, empty) {
      return '<div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;"><thead><tr>' +
        headings.map(function (h) { return '<th style="' + TH + '">' + h + '</th>'; }).join('') + '</tr></thead><tbody>' +
        (body || '<tr><td colspan="' + headings.length + '" style="' + TD + 'color:var(--text3);">' + empty + '</td></tr>') + '</tbody></table></div>';
    }
    function card(title, inner) { return '<div class="card" style="margin-bottom:14px;"><div class="card-header"><div class="card-title">' + title + '</div></div>' + inner + '</div>'; }

    host.innerHTML = head +
      (stale ? '<div class="card" style="padding:10px 14px;margin-bottom:14px;border-color:var(--red2);">⚠️ The nightly pull has not updated in over 36 hours. Numbers may be old.</div>' : '') +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;">' +
      '<select id="ac-days" style="' + IN + '"><option value="7">Last 7 days</option><option value="28">Last 28 days</option><option value="90">Last 90 days</option><option value="180">Last 180 days</option></select>' +
      '<select id="ac-unit" style="' + IN + '"><option value="all">3B and 3C</option><option value="3B">3B</option><option value="3C">3C</option></select>' +
      '<button type="button" class="btn btn-primary btn-sm" id="ac-reload">↻ Refresh</button></div>' +
      card('Compliance (goal ' + TARGET + '%)', table(['Measure', 'This period', 'Period before', 'Change'], summary, 'No audits in this period.')) +
      card('Coaching list', table(['Staff', 'Audits missed', 'What was missed', ''], coach, 'No names assigned to misses in this period. Assign them below.')) +
      card('Misses (' + misses.length + ')', '<div style="margin-bottom:8px;"><select id="ac-show" style="' + IN + '"><option value="unassigned">Need a name</option><option value="all">All misses</option></select></div>' +
        table(['Date', 'Unit', 'Audit', 'Missed', 'Who'], list, 'Nothing waiting.') +
        (misses.length > ui.limit ? '<button type="button" class="btn btn-primary btn-sm" id="ac-more" style="margin-top:8px;">Show more</button>' : ''));

    function by(id) { return data.filter(function (r) { return r.id === id; })[0]; }
    document.getElementById('ac-days').value = String(ui.days);
    document.getElementById('ac-unit').value = ui.unit;
    document.getElementById('ac-show').value = ui.show;
    document.getElementById('ac-days').onchange = function () { ui.days = +this.value; ui.limit = 40; render(); };
    document.getElementById('ac-unit').onchange = function () { ui.unit = this.value; render(); };
    document.getElementById('ac-show').onchange = function () { ui.show = this.value; render(); };
    document.getElementById('ac-reload').onclick = function () { load(true); };
    var more = document.getElementById('ac-more'); if (more) more.onclick = function () { ui.limit += 40; render(); };
    host.querySelectorAll('[data-ac-add]').forEach(function (el) {
      el.onchange = function () {
        var r = by(el.getAttribute('data-ac-add')), n = el.value;
        if (r && n && (r.staff_names || []).indexOf(n) < 0) save(r, (r.staff_names || []).concat(n));
      };
    });
    host.querySelectorAll('[data-ac-rm]').forEach(function (el) {
      el.onclick = function (e) {
        e.preventDefault();
        var r = by(el.getAttribute('data-ac-rm')), n = el.getAttribute('data-name');
        if (r) save(r, r.staff_names.filter(function (x) { return x !== n; }));
      };
    });
    host.querySelectorAll('[data-ac-print]').forEach(function (el) {
      el.onclick = function () { if (window.ccScorecard) window.ccScorecard.print11(el.getAttribute('data-ac-print')); };
    });
  }

  window.ccAudit = { load: load, render: render, missesFor: missesFor };
  document.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('[data-panel="auditcomp"]')) { render(); load(false); }
  });
  function arm() { render(); load(false); }
  if (document.readyState === 'complete') setTimeout(arm, 3400); else window.addEventListener('load', function () { setTimeout(arm, 3400); });
})();
