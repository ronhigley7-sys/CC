/* ──────────────────────────────────────────────────────────────
   Workday spending (Vacancy → Financial budget & actuals)
   Drop Workday journal "Details View" Excel exports here. Only totals by month,
   item totals and supplier invoices of $500+ are kept. Invoice memos are not saved,
   salary lines are skipped. Stored in tracker_state key 'workday_spend'.
   ────────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  var KEY = 'workday_spend', CC = '2193';
  var data = null, budget = {}, budgetThrough = '', msg = '', busy = false, cut = 1000, showAll = false;
  var TH = 'text-align:right;padding:6px 8px;font-size:11px;color:var(--text3);border-bottom:1px solid var(--border);white-space:nowrap;';
  var TD = 'text-align:right;padding:5px 8px;font-size:12px;border-bottom:1px solid var(--border);white-space:nowrap;';
  var L = TD + 'text-align:left;white-space:normal;';
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function cfg() { var c = typeof getSBConfig === 'function' ? getSBConfig() : null; return c && c.url && c.key ? c : null; }
  function headers(c) { return { apikey: c.key, Authorization: 'Bearer ' + c.key, 'Content-Type': 'application/json' }; }
  function mlabel(m) { return MON[+m.slice(5, 7) - 1] + ' ' + m.slice(2, 4); }
  function money(n) { return (n < 0 ? '-$' : '$') + Math.abs(Math.round(n)).toLocaleString('en-US'); }
  function r2(n) { return Math.round(n * 100) / 100; }
  function isoDate(v) {
    if (typeof v === 'number') return new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10);
    var m = String(v || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    return m ? m[3] + '-' + ('0' + m[1]).slice(-2) + '-' + ('0' + m[2]).slice(-2) : '';
  }
  function tag(w, name) { var m = String(w || '').match(new RegExp('(?:^|\\n)' + name + ': *([^\\n]*)')); return m ? m[1].trim() : ''; }

  /* one file → { lines:[], salary:n, other:n } */
  function parse(rows) {
    var head = -1, col = {};
    for (var i = 0; i < Math.min(rows.length, 30) && head < 0; i++) {
      var r = rows[i].map(function (c) { return String(c == null ? '' : c).trim(); });
      if (r.indexOf('Accounting Date') >= 0 && r.indexOf('Ledger Account') >= 0 && r.indexOf('Debit Amount') >= 0) {
        head = i; r.forEach(function (c, j) { col[c] = j; });
      }
    }
    if (head < 0) throw new Error('not a Workday journal Details View export');
    var out = { lines: [], salary: 0, other: 0 };
    rows.slice(head + 1).forEach(function (x) {
      function g(n) { var v = col[n] == null ? '' : x[col[n]]; return v == null ? '' : v; }
      var date = isoDate(g('Accounting Date')), acct = String(g('Ledger Account')).trim(), w = g('Worktags');
      if (!date || !acct) return;
      if (/salar|wage|payroll|benefit|bonus|overtime|\bpto\b/i.test(acct)) return out.salary++;
      if (tag(w, 'Cost Center').slice(0, 4) !== CC) return out.other++;
      var amt = r2((+g('Debit Amount') || 0) - (+g('Credit Amount') || 0));
      var l = { date: date, acct: acct, amt: amt, src: String(g('Journal Source')), txn: String(g('Transaction')),
        cat: tag(w, 'Spend Category'), sup: tag(w, 'Supplier'), item: tag(w, 'Purchase Item').replace(/^\d+ - /, ''), memo: String(g('Memo')) };
      l.key = [g('Journal Entry'), l.txn, date, acct, amt, w, l.memo].join('|');
      out.lines.push(l);
    });
    return out;
  }

  /* the same line in two files counts once; repeated lines inside one file all count */
  function merge(files) {
    var best = {};
    files.forEach(function (f) {
      var here = {};
      f.lines.forEach(function (l) { (here[l.key] = here[l.key] || []).push(l); });
      Object.keys(here).forEach(function (k) { if (!best[k] || here[k].length > best[k].length) best[k] = here[k]; });
    });
    return Object.keys(best).reduce(function (a, k) { return a.concat(best[k]); }, []);
  }

  /* lines → { 'account|YYYY-MM': {n,total,last,cats,items,big} } */
  function summarize(lines) {
    var out = {}, inv = {};
    lines.forEach(function (l) {
      var k = l.acct + '|' + l.date.slice(0, 7);
      var s = out[k] || (out[k] = { n: 0, total: 0, last: '', cats: {}, items: {}, big: [] });
      s.n++; s.total = r2(s.total + l.amt); if (l.date > s.last) s.last = l.date;
      s.cats[l.cat] = r2((s.cats[l.cat] || 0) + l.amt);
      if (l.item) s.items[l.item] = r2((s.items[l.item] || 0) + l.amt);
      if (l.src === 'Supplier Invoice') (inv[k + '|' + l.txn] = inv[k + '|' + l.txn] || []).push(l);
      else if (l.src === 'Spreadsheet Upload' && Math.abs(l.amt) >= 500)
        s.big.push({ date: l.date, amt: l.amt, sup: l.sup, what: l.memo.slice(0, 60) || l.cat, cat: l.cat, n: 1, entry: 1 });
    });
    Object.keys(inv).forEach(function (id) {
      var v = inv[id], total = r2(v.reduce(function (a, l) { return a + l.amt; }, 0));
      if (total < 500) return;
      var top = v.slice().sort(function (a, b) { return b.amt - a.amt; })[0];
      out[id.split('|').slice(0, 2).join('|')].big.push({ date: top.date, amt: total, sup: top.sup, what: top.item || top.cat, item: top.item, cat: top.cat, n: v.length });
    });
    Object.keys(out).forEach(function (k) {
      var it = out[k].items; Object.keys(it).forEach(function (n) { if (it[n] < 100) delete it[n]; });
    });
    return out;
  }

  /* Workday exports declare their used range as just A1, so measure the real one */
  function fixRange(ws) {
    var end = { r: 0, c: 0 };
    Object.keys(ws).forEach(function (k) {
      if (k.charAt(0) === '!') return;
      var a = XLSX.utils.decode_cell(k);
      if (a.r > end.r) end.r = a.r;
      if (a.c > end.c) end.c = a.c;
    });
    ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: end });
  }

  function fetchSaved() {
    var c = cfg();
    if (!c) return Promise.reject(new Error('Supabase not connected'));
    return fetch(c.url + '/rest/v1/tracker_state?key=eq.' + KEY + '&select=value', { headers: headers(c) })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (rows) { return rows.length && rows[0].value ? JSON.parse(rows[0].value) : {}; });
  }
  function fetchBudget() {
    var c = cfg();
    if (!c) return Promise.resolve();
    return fetch(c.url + '/rest/v1/budget_income_statement?select=period,ledger_account,budget&order=period.desc', { headers: headers(c) })
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (rows) {
        budget = {}; budgetThrough = rows.length ? rows[0].period : '';
        var n = +budgetThrough.slice(-2);
        rows.forEach(function (r) { if (r.period === budgetThrough && /^\d{4}:/.test(r.ledger_account) && n) budget[r.ledger_account] = Number(r.budget) / n; });
      }).catch(function () { budget = {}; });
  }
  function load() {
    return Promise.all([fetchSaved(), fetchBudget()]).then(function (v) { data = v[0]; })
      .catch(function (e) { msg = 'Could not load saved spending (' + e.message + ').'; }).then(render);
  }

  function addFiles(files) {
    if (busy || !files.length) return;
    if (typeof XLSX === 'undefined') { msg = 'Spreadsheet reader not loaded. Refresh and try again.'; return render(); }
    busy = true; msg = 'Reading ' + files.length + ' file(s)…'; render();
    var parsed = [], bad = [];
    Promise.all(Array.prototype.map.call(files, function (f) {
      return f.arrayBuffer().then(function (buf) {
        var wb = XLSX.read(new Uint8Array(buf), { type: 'array' });
        var ws = wb.Sheets[wb.SheetNames[0]];
        fixRange(ws);
        parsed.push(parse(XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: true })));
      }).catch(function (e) { bad.push(f.name.slice(-40) + ': ' + e.message); });
    })).then(fetchSaved).then(function (saved) {
      var fresh = summarize(merge(parsed)), added = 0, kept = 0;
      var skipSal = parsed.reduce(function (a, p) { return a + p.salary; }, 0), skipCC = parsed.reduce(function (a, p) { return a + p.other; }, 0);
      Object.keys(fresh).forEach(function (k) {
        if (saved[k] && saved[k].n > fresh[k].n) return kept++;
        saved[k] = fresh[k]; added++;
      });
      var done = function () {
        data = saved;
        msg = (added ? 'Saved ' + added + ' account-months.' : 'Nothing new saved.') +
          (kept ? ' Kept the fuller saved copy of ' + kept + '.' : '') + (skipSal ? ' Skipped ' + skipSal + ' salary lines.' : '') +
          (skipCC ? ' Skipped ' + skipCC + ' lines from other cost centers.' : '') + (bad.length ? ' Skipped: ' + bad.join('; ') : '');
      };
      if (!added) return done();
      var c = cfg(), h = headers(c); h.Prefer = 'resolution=merge-duplicates,return=minimal';
      return fetch(c.url + '/rest/v1/tracker_state?on_conflict=key', { method: 'POST', headers: h,
        body: JSON.stringify({ key: KEY, value: JSON.stringify(saved), updated_at: new Date().toISOString(), updated_by: 'workday-import' }) })
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); done(); });
    }).catch(function (e) { msg = 'Not saved (' + e.message + ').'; })
      .then(function () { busy = false; render(); });
  }

  function view() {
    var keys = Object.keys(data || {});
    if (!keys.length) return '<div style="font-size:12px;color:var(--text3);">No spending loaded yet.</div>';
    var accts = [], months = [], latest = '';
    keys.forEach(function (k) {
      var p = k.split('|');
      if (accts.indexOf(p[0]) < 0) accts.push(p[0]);
      if (months.indexOf(p[1]) < 0) months.push(p[1]);
      if (data[k].last > latest) latest = data[k].last;
    });
    accts.sort(); months.sort();
    var partial = +latest.slice(8) < 28 ? latest.slice(0, 7) : '';
    var done = months.filter(function (m) { return m !== partial; });
    function tot(a, m) { return data[a + '|' + m] ? data[a + '|' + m].total : 0; }
    function head(first) {
      return '<tr><th style="' + TH + 'text-align:left;">' + first + '</th>' + months.map(function (m) { return '<th style="' + TH + '">' + mlabel(m) + (m === partial ? '*' : '') + '</th>'; }).join('') +
        '<th style="' + TH + '">Total</th><th style="' + TH + '">Budget / month</th></tr>';
    }
    function row(name, list, bold) {
      var b = list.reduce(function (s, a) { return s + (budget[a] || 0); }, 0), sum = 0;
      var cells = months.map(function (m) {
        var v = list.reduce(function (s, a) { return s + tot(a, m); }, 0); sum += v;
        return '<td style="' + TD + (b && v > b * 1.1 ? 'color:var(--red2);font-weight:700;' : '') + '">' + (v ? money(v) : '—') + '</td>';
      }).join('');
      return '<tr' + (bold ? ' style="font-weight:700;"' : '') + '><td style="' + TD + 'text-align:left;">' + esc(name) + '</td>' + cells +
        '<td style="' + TD + 'font-weight:700;">' + money(sum) + '</td><td style="' + TD + 'color:var(--text3);">' + (b ? money(b) : '—') + '</td></tr>';
    }
    var supplies = accts.filter(function (a) { return /^62[0-2]0:/.test(a); });
    var monthly = '<div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;"><thead>' + head('Account') + '</thead><tbody>' +
      (supplies.length > 1 ? row('Supplies together', supplies, true) : '') + accts.map(function (a) { return row(a, [a]); }).join('') + '</tbody></table></div>' +
      '<div style="font-size:11px;color:var(--text3);margin:6px 0 14px;">Red: more than 10% over the average month of the budget' + (budgetThrough ? ' through ' + esc(budgetThrough) : '') +
      '.' + (partial ? ' * month still open, entries through ' + latest + '.' : '') + ' Journal lines can read lower than the income statement; use the statement for official totals.</div>';

    /* things to check */
    var notes = [];
    if (done.length >= 5) {
      var cats = {};
      keys.forEach(function (k) { var p = k.split('|'); Object.keys(data[k].cats).forEach(function (c) { var o = cats[c] || (cats[c] = {}); o[p[1]] = (o[p[1]] || 0) + data[k].cats[c]; }); });
      Object.keys(cats).forEach(function (c) {
        var have = done.filter(function (m) { return cats[c][m] > 0; });
        if (have.length < 3) return;
        var after = done.slice(done.indexOf(have[have.length - 1]) + 1);
        var avg = have.reduce(function (s, m) { return s + cats[c][m]; }, 0) / have.length;
        if (after.length >= 3 && avg >= 1000) notes.push('<b>' + esc(c) + '</b>: no net charge since ' + mlabel(have[have.length - 1]) + ' (averaged ' + money(avg) + ' a month). Ask finance if it is still coming.');
      });
    }
    var rising = [];
    if (done.length >= 6) {
      var items = {}, early = done.slice(0, 3), late = done.slice(-3);
      keys.forEach(function (k) {
        var m = k.split('|')[1];
        Object.keys(data[k].items).forEach(function (n) {
          var o = items[n] || (items[n] = { a: 0, b: 0 });
          if (early.indexOf(m) >= 0) o.a += data[k].items[n] / 3;
          if (late.indexOf(m) >= 0) o.b += data[k].items[n] / 3;
        });
      });
      rising = Object.keys(items).map(function (n) { return { n: n, a: items[n].a, b: items[n].b }; })
        .filter(function (o) { return o.b - o.a >= 300; }).sort(function (x, y) { return (y.b - y.a) - (x.b - x.a); }).slice(0, 6);
      if (rising.length) notes.push('<b>Items up most</b>, monthly average ' + mlabel(early[0]) + '–' + mlabel(early[2]) + ' vs ' + mlabel(late[0]) + '–' + mlabel(late[2]) + ':<br>' +
        rising.map(function (o) { return esc(o.n) + ' — ' + money(o.a) + ' to ' + money(o.b); }).join('<br>'));
    }
    var check = notes.length ? '<div style="font-size:13px;font-weight:700;margin-bottom:6px;">Check these</div>' +
      notes.map(function (n) { return '<div style="font-size:12px;border-left:3px solid var(--amber2);padding:4px 10px;margin-bottom:8px;">' + n + '</div>'; }).join('') : '';

    /* large purchases */
    var big = [], seen = {}, itemMonths = {};
    keys.forEach(function (k) {
      var m = k.split('|')[1];
      Object.keys(data[k].items).forEach(function (n) { (itemMonths[n] = itemMonths[n] || {})[m] = 1; });
      data[k].big.forEach(function (p) { big.push(p); if (!p.entry) seen[p.sup + p.amt] = (seen[p.sup + p.amt] || 0) + 1; });
    });
    function type(p) {
      if (p.entry) return 'Accounting entry';
      if (p.cat === 'Chargeable Supplies') return 'Patient-specific';
      if (p.n >= 5 || (p.item && Object.keys(itemMonths[p.item] || {}).length >= 4) || seen[p.sup + p.amt] >= 3) return 'Routine order';
      return 'One-time';
    }
    var list = big.filter(function (p) { return Math.abs(p.amt) >= cut; }).map(function (p) { return { p: p, t: type(p) }; });
    var shown = list.filter(function (o) { return showAll || o.t === 'One-time'; }).sort(function (a, b) { return a.p.date < b.p.date ? 1 : a.p.date > b.p.date ? -1 : b.p.amt - a.p.amt; });
    var purchases = '<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:14px 0 6px;"><div style="font-size:13px;font-weight:700;">Large purchases</div>' +
      '<select id="wds-cut" style="background:var(--slate);border:1px solid var(--border);border-radius:4px;padding:4px 6px;color:var(--white);font-size:12px;">' +
      [500, 1000, 2500, 5000].map(function (v) { return '<option value="' + v + '"' + (v === cut ? ' selected' : '') + '>' + money(v) + ' and up</option>'; }).join('') + '</select>' +
      '<label style="font-size:12px;"><input type="checkbox" id="wds-all"' + (showAll ? ' checked' : '') + '> also show routine orders, patient-specific and accounting entries (' + (list.length - list.filter(function (o) { return o.t === 'One-time'; }).length) + ')</label></div>' +
      '<div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;"><thead><tr>' +
      ['Date', 'Supplier', 'What (largest line)', 'Type'].map(function (h) { return '<th style="' + TH + 'text-align:left;">' + h + '</th>'; }).join('') + '<th style="' + TH + '">Amount</th></tr></thead><tbody>' +
      (shown.length ? shown.map(function (o) {
        var p = o.p;
        return '<tr><td style="' + TD + 'text-align:left;">' + p.date + '</td><td style="' + L + '">' + esc(p.sup || '—') + '</td><td style="' + L + '">' + esc(p.what) + (p.n > 1 ? ' (+' + (p.n - 1) + ' lines)' : '') +
          '</td><td style="' + TD + 'text-align:left;color:var(--text3);">' + o.t + '</td><td style="' + TD + 'font-weight:700;">' + money(p.amt) + '</td></tr>';
      }).join('') : '<tr><td colspan="5" style="' + L + '">None at this amount.</td></tr>') + '</tbody></table></div>';

    return monthly + check + purchases;
  }

  function render() {
    var host = document.getElementById('wdspend-root');
    if (!host) return;
    host.innerHTML = '<div class="card" style="margin-bottom:14px;"><div class="card-header"><div class="card-title">Monthly spending (Workday journals)</div></div>' +
      '<label id="wds-drop" style="display:block;border:1px dashed var(--border);border-radius:6px;padding:12px;text-align:center;cursor:pointer;font-size:12px;margin-bottom:10px;">' +
      '<b>Drop Workday "Details View" Excel files here</b> or click to pick. All of them at once is best.' +
      '<input type="file" id="wds-file" accept=".xlsx,.xls" multiple style="display:none;"></label>' +
      '<div role="status" style="font-size:12px;margin-bottom:8px;">' + esc(msg) + '</div>' + (data ? view() : '') + '</div>';
    var drop = document.getElementById('wds-drop');
    document.getElementById('wds-file').onchange = function () { addFiles(this.files); };
    drop.ondragover = function (e) { e.preventDefault(); };
    drop.ondrop = function (e) { e.preventDefault(); addFiles(e.dataTransfer.files); };
    var s = document.getElementById('wds-cut'), a = document.getElementById('wds-all');
    if (s) s.onchange = function () { cut = +this.value; render(); };
    if (a) a.onchange = function () { showAll = this.checked; render(); };
  }

  function arm() {
    var d = document.getElementById('vacancy-financial-details');
    if (d) d.addEventListener('toggle', function () { if (d.open) { msg = ''; render(); load(); } });
    render(); load();
  }
  if (document.readyState === 'complete') setTimeout(arm, 3500); else window.addEventListener('load', function () { setTimeout(arm, 3500); });
})();
