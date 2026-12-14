/* ─────────────────────────────────────────────────────────────────────────
   Accountability Scorecard (Quality menu)
   One row per staff member: care observations, PLATO, call bell, pain / care plan,
   plus attendance, morning-audit misses and coaching pulled from data CC already holds.
   Also: quick observation log, 1:1 print sheet, agency onboarding checklist + quiz.

   state.scorecard = {
     obs:     [{ id, date:'YYYY-MM-DD', name, cat, pass:bool, mins:number|null, note, ts }],
     targets: { pct:90, bellMins:5, quizPass:80 },
     onboard: { [name]: { items:{ [key]:'YYYY-MM-DD' }, quiz:number|null, buddy:'' } }
   }
   De-identified: staff names only, never patient info.
   ───────────────────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  var CATS = [
    { key: 'care',      label: 'Personal care',        short: 'Care',      roles: ['CA', 'UC'] },
    { key: 'plato',     label: 'PLATO round',          short: 'PLATO',     roles: ['CA', 'UC', 'RN', 'LPN'] },
    { key: 'bell',      label: 'Call bell response',   short: 'Bell',      roles: ['CA', 'UC', 'RN', 'LPN'] },
    { key: 'painadmit', label: 'Pain goal on admission', short: 'Pain goal', roles: ['RN', 'LPN'] },
    { key: 'painreas',  label: 'Pain reassessment',    short: 'Pain reass', roles: ['RN', 'LPN'] },
    { key: 'careplan',  label: 'Care plan',            short: 'Care plan', roles: ['RN', 'LPN'] },
    { key: 'policy',    label: 'Unit policy knowledge', short: 'Policy',   roles: ['RN', 'LPN'] }
  ];
  var ONBOARD = [
    { key: 'sheet',    label: 'Unit must-know sheet given' },
    { key: 'tour',     label: 'Unit tour / equipment' },
    { key: 'epic',     label: 'Epic workflow (admit, pain, care plan)' },
    { key: 'plato',    label: 'PLATO rounding expectations' },
    { key: 'pain',     label: 'Pain goal + reassessment timing' },
    { key: 'falls',    label: 'Falls / bed alarm / sitter' },
    { key: 'stroke',   label: 'Stroke tele / NIHSS' },
    { key: 'molst',    label: 'MOLST + admission paperwork' },
    { key: 'buddy',    label: 'Buddy first shift signed off' },
    { key: 'attest',   label: 'Policy attestation signed' }
  ];
  var DEFAULT_T = { pct: 90, bellMins: 5, quizPass: 80 };

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function dayKey(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function disp(name) { var p = String(name || '').split(','); return p.length > 1 ? p[0].trim() + ', ' + p[1].trim() : name; }
  function norm(s) { return String(s || '').toLowerCase().replace(/[^a-z]/g, ''); }
  function save() { try { persistSave(); } catch (e) { console.error(e); } }
  function banner(m) { try { showSaveBanner(m); } catch (e) {} }

  function sc() {
    if (!state.scorecard || typeof state.scorecard !== 'object') state.scorecard = {};
    var s = state.scorecard;
    if (!Array.isArray(s.obs)) s.obs = [];
    if (!s.targets) s.targets = {};
    if (!s.onboard) s.onboard = {};
    return s;
  }
  function T() { var t = sc().targets; return { pct: +t.pct || DEFAULT_T.pct, bellMins: +t.bellMins || DEFAULT_T.bellMins, quizPass: +t.quizPass || DEFAULT_T.quizPass }; }
  function isAgency(name) { return !!(state.agencyDates && state.agencyDates[name] && state.agencyDates[name].isAgency); }
  function cat(key) { for (var i = 0; i < CATS.length; i++) if (CATS[i].key === key) return CATS[i]; return CATS[0]; }
  function cutoff(days) { var d = new Date(); d.setDate(d.getDate() - days); return dayKey(d); }

  var ui = { group: 'all', range: '28', open: null, bellCat: 'care', name: '' };

  /* ── staff in scope ── */
  function staffList() {
    return (MASTER_STAFF || []).filter(function (s) {
      if (['CA', 'UC', 'RN', 'LPN'].indexOf(s.job) < 0) return false;
      if (ui.group === 'ca') return s.job === 'CA' || s.job === 'UC';
      if (ui.group === 'rn') return (s.job === 'RN' || s.job === 'LPN') && !isAgency(s.name);
      if (ui.group === 'agency') return isAgency(s.name);
      return true;
    });
  }

  /* ── metrics for one person ── */
  function platoFails(name, from) {
    var n = 0, key = norm(name);
    var weeks = (state.platoWeekly && state.platoWeekly.weeks) || {};
    Object.keys(weeks).forEach(function (w) {
      ((weeks[w] && weeks[w].days) || []).forEach(function (d) {
        if (!d || !d.date || d.date < from) return;
        (d.rnFails || []).concat(d.caFails || []).forEach(function (f) { if (norm(f) === key) n++; });
      });
    });
    return n;
  }
  /* Fall + HAPI round compliance (Smartsheet sync + pasted), per person, since `from` (ISO date) */
  var rcMemo = { from: null, stamp: '', map: null };
  function roundTally(from) {
    if (typeof roundsFor !== 'function' || typeof roundStaffNames !== 'function') return {};
    var all = [];
    ['fall', 'hapi'].forEach(function (k) { (roundsFor(k) || []).forEach(function (r) { all.push({ r: r, kind: k }); }); });
    var stamp = all.length + '|' + (typeof MASTER_STAFF !== 'undefined' ? MASTER_STAFF.length : 0) + '|' + Object.keys(state.staffNameMap || {}).length;
    if (rcMemo.map && rcMemo.from === from && rcMemo.stamp === stamp) return rcMemo.map;
    var map = {};
    all.forEach(function (w) {
      var r = w.r, items = (w.kind === 'fall' ? (typeof FALL_ROUND_ITEMS !== 'undefined' ? FALL_ROUND_ITEMS : []) : (typeof HAPI_ROUND_ITEMS !== 'undefined' ? HAPI_ROUND_ITEMS : []));
      var missed = items.filter(function (it) { return String((r.items || {})[it.key] || '').toLowerCase() === 'no'; }).map(function (it) { return it.label; });
      var m = String(r.date || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      var iso = m ? m[3] + '-' + ('0' + m[1]).slice(-2) + '-' + ('0' + m[2]).slice(-2) : String(r.date || '').slice(0, 10);
      if (!iso || iso < from) return;
      var seen = {};
      roundStaffNames(r).forEach(function (n) {
        if (seen[n]) return; seen[n] = 1;
        var o = map[n] || (map[n] = { n: 0, pass: 0, L: [] });
        o.n++; if (r.compliant) o.pass++;
        o.L.push({ date: iso, kind: w.kind, ok: !!r.compliant, missed: missed, notes: r.notes || '' });
      });
    });
    rcMemo = { from: from, stamp: stamp, map: map };
    return map;
  }
  /* Daily Audit Check "Add to coaching" saves one audit_findings row per person and miss, with an id starting daily-. */
  var daily = { rows: [], at: 0, loading: false };
  function loadDaily(force) {
    var c = typeof getSBConfig === 'function' ? getSBConfig() : null;
    if (!c || !c.url || !c.key || daily.loading || (!force && daily.at && Date.now() - daily.at < 60000)) return;
    daily.loading = true;
    var since = new Date(); since.setDate(since.getDate() - 365);
    fetch(c.url + '/rest/v1/audit_findings?select=finding_date,unit,staff_names,tags&id=like.daily-*&finding_date=gte.' + dayKey(since) + '&order=finding_date.desc,id.desc&limit=1000',
      { headers: { apikey: c.key, Authorization: 'Bearer ' + c.key } })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (rows) { daily.rows = rows; daily.at = Date.now(); daily.loading = false; render(); })
      .catch(function (e) { daily.at = Date.now(); daily.loading = false; console.error('Daily audit misses did not load', e); });
  }
  function dailyFor(name, from) {
    return daily.rows.filter(function (r) { return r.finding_date >= from && (r.staff_names || []).indexOf(name) >= 0; })
      .map(function (r) { return { date: r.finding_date, unit: r.unit, tags: r.tags }; });
  }

  function metrics(name, days) {
    var from = cutoff(days), t = T(), out = { cats: {} };
    var mine = sc().obs.filter(function (o) { return o.name === name && o.date >= from; });
    CATS.forEach(function (c) {
      var rows = mine.filter(function (o) { return o.cat === c.key; });
      var pass = rows.filter(function (o) { return o.pass; }).length;
      out.cats[c.key] = { n: rows.length, pass: pass, pct: rows.length ? Math.round(pass / rows.length * 100) : null };
    });
    // Monthly quality (Quality Metrics import): BCMA scanning + pain reassessment per person.
    // Sums every month that overlaps the selected range; pain folds into the Pain reass column.
    var qd = (state.qualityData || {})[name] || {}, fm = from.slice(0, 7), sc_n = 0, sc_p = 0, pn_n = 0, pn_p = 0, qmonths = [];
    Object.keys(qd).forEach(function (mk) {
      if (mk < fm) return; var q = qd[mk] || {};
      if (q.scanTotal > 0) { sc_n += +q.scanTotal; sc_p += +(q.scans || 0); }
      if (q.painTotal > 0) { pn_n += +q.painTotal; pn_p += +(q.pain || 0); }
      if (q.scanTotal > 0 || q.painTotal > 0) qmonths.push(mk);
    });
    out.bcma = { n: sc_n, pass: sc_p, pct: sc_n ? Math.round(sc_p / sc_n * 100) : null };
    out.qMonths = qmonths.sort();
    if (pn_n) { var pr = out.cats.painreas; pr.n += pn_n; pr.pass += pn_p; pr.pct = Math.round(pr.pass / pr.n * 100); out.painMonthly = { n: pn_n, pass: pn_p }; }
    var rt = roundTally(from)[name];
    out.rounds = rt || { n: 0, pass: 0 };
    if (rt) {   // fold synced Fall/HAPI rounds into the PLATO round column
      var pc = out.cats.plato;
      pc.n += rt.n; pc.pass += rt.pass; pc.pct = Math.round(pc.pass / pc.n * 100);
    }
    out.platoFails = platoFails(name, from);
    // Daily Audit Check: misses added to coaching for this person
    out.daily = dailyFor(name, from); out.audits = out.daily.length;
    // attendance
    var yr = new Date().getFullYear(), log = (state.absenceLog || {})[name] || [];
    var ytd = log.filter(function (e) { return new Date(e.date + 'T12:00:00').getFullYear() === yr; });
    out.tardyYtd = ytd.filter(function (e) { return e.type === 'tardy'; }).length;
    out.bankYtd = ytd.filter(function (e) { return e.type !== 'tardy'; }).reduce(function (s, e) { return s + (+e.hours || 0); }, 0);
    var inR = log.filter(function (e) { return e.date >= from; });
    out.tardyR = inR.filter(function (e) { return e.type === 'tardy'; }).length;
    out.callR = inR.filter(function (e) { return e.type !== 'tardy'; }).length;
    // coaching
    var co = (state.coaching || {})[name] || [];
    var cut90 = cutoff(90);
    out.coach90 = co.filter(function (c) { return (c.date || '') >= cut90; }).length;
    out.lastCoach = co.length ? co.map(function (c) { return c.date || ''; }).sort().pop() : '';
    // flags
    var red = 0, yel = 0, why = [];
    CATS.forEach(function (c) {
      var m = out.cats[c.key];
      if (m.n >= 3 && m.pct !== null) {
        if (m.pct < t.pct - 10) { red++; why.push(c.short + ' ' + m.pct + '%'); }
        else if (m.pct < t.pct) { yel++; }
      }
    });
    if (out.bcma.pct !== null) { if (out.bcma.pct < 85) { red++; why.push('BCMA ' + out.bcma.pct + '%'); } else if (out.bcma.pct <= 95) yel++; }
    if (out.platoFails >= 3) { red++; why.push('PLATO fails ×' + out.platoFails); } else if (out.platoFails >= 1) yel++;
    if (out.audits >= 4) { red++; why.push('Audit misses ×' + out.audits); } else if (out.audits >= 2) yel++;
    var tl = (typeof TARDY_WRITEUP_COUNT !== 'undefined' ? TARDY_WRITEUP_COUNT : 3), bl = (typeof ANNUAL_BANK_HOURS !== 'undefined' ? ANNUAL_BANK_HOURS : 56);
    if (out.tardyYtd >= tl || out.bankYtd > bl) { red++; why.push('Attendance'); }
    else if (out.tardyYtd >= tl - 1 || out.bankYtd > bl * 0.75) yel++;
    var hasData = mine.length || out.rounds.n || out.bcma.n || out.painMonthly || out.platoFails || out.audits || out.tardyYtd || out.bankYtd;
    out.red = red; out.yel = yel; out.why = why;
    out.status = !hasData ? 'nodata' : (red >= 2 ? 'coach' : (red === 1 || yel >= 2) ? 'watch' : 'ok');
    return out;
  }

  /* ── actions ── */
  function logObs(name, catKey, pass, mins, note, date) {
    if (!name) { alert('Select a staff member.'); return; }
    var c = cat(catKey), ok = pass;
    if (c.key === 'bell' && mins != null && !isNaN(mins)) ok = mins <= T().bellMins;
    sc().obs.push({ id: 'sc' + Date.now() + Math.floor(Math.random() * 1000), date: date || dayKey(new Date()), name: name, cat: catKey,
      pass: !!ok, mins: (c.key === 'bell' && mins != null && !isNaN(mins)) ? mins : null, note: note || '', ts: Date.now() });
    save(); render();
    banner((ok ? '✅ Met' : '❌ Missed') + ': ' + c.label + ' — ' + disp(name));
  }
  function delObs(id) {
    if (!confirm('Delete this observation?')) return;
    sc().obs = sc().obs.filter(function (o) { return o.id !== id; });
    save(); render();
  }
  function setTarget(k, v) { var n = parseFloat(v); if (!isNaN(n) && n > 0) { sc().targets[k] = n; save(); render(); } }
  function setOnboard(name, key, on) {
    var o = sc().onboard; if (!o[name]) o[name] = { items: {}, quiz: null, buddy: '' };
    if (!o[name].items) o[name].items = {};
    if (on) o[name].items[key] = dayKey(new Date()); else delete o[name].items[key];
    save(); render();
  }
  function setQuiz(name, v) {
    var o = sc().onboard; if (!o[name]) o[name] = { items: {}, quiz: null, buddy: '' };
    var n = parseFloat(v); o[name].quiz = isNaN(n) ? null : n; save(); render();
  }
  function setBuddy(name, v) {
    var o = sc().onboard; if (!o[name]) o[name] = { items: {}, quiz: null, buddy: '' };
    o[name].buddy = String(v || '').trim(); save();
  }

  /* ── print: 1:1 sheet ── */
  function print11(name) {
    var days = parseInt(ui.range, 10) || 28, m = metrics(name, days), t = T();
    var s = (MASTER_STAFF || []).filter(function (x) { return x.name === name; })[0] || {};
    var from = cutoff(days);
    var misses = sc().obs.filter(function (o) { return o.name === name && !o.pass && o.date >= from; })
      .sort(function (a, b) { return a.date < b.date ? 1 : -1; }).slice(0, 12);
    var rl = ((roundTally(from)[name] || {}).L || []).slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    var fmt = function (d) { return d.slice(5, 7) + '/' + d.slice(8, 10); };
    var kn = function (k) { return k === 'fall' ? 'Fall' : 'HAPI'; };
    var rMiss = rl.filter(function (x) { return !x.ok; });
    var rGood = rl.filter(function (x) { return x.ok; });
    var run = 0, best = 0; rl.slice().reverse().forEach(function (x) { run = x.ok ? run + 1 : 0; if (run > best) best = run; });
    var itemTally = {}; rMiss.forEach(function (x) { x.missed.forEach(function (i) { itemTally[i] = (itemTally[i] || 0) + 1; }); });
    var topItems = Object.keys(itemTally).sort(function (a, b) { return itemTally[b] - itemTally[a]; }).slice(0, 4).map(function (i) { return esc(i) + ' ×' + itemTally[i]; });
    var obsGood = sc().obs.filter(function (o) { return o.name === name && o.pass && o.date >= from; }).sort(function (a, b) { return a.date < b.date ? 1 : -1; }).slice(0, 8);
    var yr0 = new Date().getFullYear() + '-01-01';
    var attAll = ((state.absenceLog || {})[name] || []).filter(function (e) { return e.date >= yr0; }).sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    var attNew = attAll.filter(function (e) { return e.date >= from; });
    var bcmaLine = (s.job === 'RN' || s.job === 'LPN') && m.bcma.pct !== null ? '<li><b>BCMA scanning ' + m.bcma.pct + '% (' + m.bcma.pass + ' of ' + m.bcma.n + ')</b> vs 95% goal' + (m.bcma.pct <= 95 ? ' — ' + (m.bcma.n - m.bcma.pass) + ' unscanned' : '') + '</li>' : '';
    var painLine = m.painMonthly ? '<li><b>Pain reassessment ' + Math.round(m.painMonthly.pass / m.painMonthly.n * 100) + '% (' + m.painMonthly.pass + ' of ' + m.painMonthly.n + ')</b></li>' : '';
    var auditMiss = window.ccAudit ? window.ccAudit.missesFor(name, from) : [];
    var auditHtml = auditMiss.length ? '<li><b>Chart / pain / behavioral audit misses (' + auditMiss.length + '):</b><ul>' + auditMiss.slice(0, 10).map(function (x) {
      return '<li>' + esc(fmt(x.date)) + ' — ' + esc(x.type) + ' audit: ' + x.items.map(esc).join(', ') + '</li>'; }).join('') + '</ul></li>' : '';
    var dailyHtml = m.daily.length ? '<li><b>Daily audit misses (' + m.daily.length + '):</b><ul>' + m.daily.slice(0, 10).map(function (x) {
      return '<li>' + esc(fmt(x.date)) + ' — ' + esc((x.tags || []).join(', ')) + (x.unit ? ' (' + esc(x.unit) + ')' : '') + '</li>'; }).join('') +
      (m.daily.length > 10 ? '<li>+ ' + (m.daily.length - 10) + ' more</li>' : '') + '</ul></li>' : '';
    var missHtml = dailyHtml + auditHtml + (m.bcma.pct !== null && m.bcma.pct <= 95 ? bcmaLine : '') + (m.painMonthly && m.painMonthly.pass / m.painMonthly.n < 0.8 ? painLine : '') +
      (rMiss.length ? '<li><b>Fall / HAPI rounds missed (' + rMiss.length + ' of ' + rl.length + '):</b><ul>' + rMiss.slice(0, 10).map(function (x) {
        return '<li>' + esc(fmt(x.date)) + ' — ' + kn(x.kind) + ' round' + (x.missed.length ? ': ' + x.missed.map(esc).join(', ') : ' not compliant') + '</li>'; }).join('') +
        (rMiss.length > 10 ? '<li>+ ' + (rMiss.length - 10) + ' more</li>' : '') + '</ul>' + (topItems.length ? '<div>Most-missed items: ' + topItems.join(' · ') + '</div>' : '') + '</li>' : '') +
      misses.map(function (o) { return '<li>' + esc(o.date) + ' — ' + esc(cat(o.cat).label) + (o.mins != null ? ' (' + o.mins + ' min)' : '') + (o.note ? ' — ' + esc(o.note) : '') + '</li>'; }).join('') +
      (attAll.length ? '<li><b>Attendance this year (' + attAll.length + ' event' + (attAll.length === 1 ? '' : 's') + (attNew.length ? ', ' + attNew.length + ' in the last ' + days + ' days' : '') + '):</b><ul>' + attAll.slice(0, 12).map(function (e) {
        var lbl = e.type === 'tardy' ? 'Tardy' : e.type === 'ncns' ? 'No call / no show' : e.type === 'call' ? 'Call-out' : esc(e.type || 'Absence');
        var note = String(e.note || '').replace(/^UKG( Action)?:\s*/i, '');
        return '<li>' + esc(e.date) + ' — ' + lbl + (e.hours ? ' (' + e.hours + ' h)' : '') + (note && !/^(tardy|absence)$/i.test(note) ? ' — ' + esc(note) : '') + (e.writeUp ? ' — write-up' : '') + '</li>'; }).join('') +
        (attAll.length > 12 ? '<li>+ ' + (attAll.length - 12) + ' more</li>' : '') + '</ul></li>' : '');
    var goodHtml = (m.bcma.pct !== null && m.bcma.pct > 95 ? bcmaLine : '') + (m.painMonthly && m.painMonthly.pass / m.painMonthly.n >= 0.8 ? painLine : '') +
      (rGood.length ? '<li><b>Compliant Fall / HAPI rounds: ' + rGood.length + ' of ' + rl.length + '</b>' + (best >= 3 ? ' — best streak ' + best + ' in a row' : '') +
        ' (latest ' + rGood.slice(0, 5).map(function (x) { return esc(fmt(x.date)) + ' ' + kn(x.kind); }).join(', ') + ')</li>' : '') +
      obsGood.map(function (o) { return '<li>' + esc(o.date) + ' — ' + esc(cat(o.cat).label) + (o.mins != null ? ' (' + o.mins + ' min)' : '') + (o.note ? ' — ' + esc(o.note) : '') + '</li>'; }).join('') +
      (!attNew.length ? '<li>No new tardies or call-outs in the last ' + days + ' days</li>' : '');
    var rows = CATS.filter(function (c) { return c.roles.indexOf(s.job) >= 0; }).map(function (c) {
      var x = m.cats[c.key];
      return '<tr><td>' + esc(c.label) + '</td><td>' + (x.n ? x.pass + ' / ' + x.n : '—') + '</td><td>' + (x.pct == null ? '—' : x.pct + '%') + '</td><td>' + (c.key === 'bell' ? '≤ ' + t.bellMins + ' min' : t.pct + '%') + '</td></tr>';
    }).join('');
    var w = window.open('', '_blank');
    if (!w) { alert('Allow pop-ups to print.'); return; }
    w.document.write('<!doctype html><title>1:1 — ' + esc(disp(name)) + '</title><style>body{font:13px Arial,sans-serif;margin:28px;color:#111}h1{font-size:18px;margin:0}h2{font-size:13px;margin:16px 0 6px;border-bottom:1px solid #999}table{border-collapse:collapse;width:100%}td,th{border:1px solid #bbb;padding:5px 8px;text-align:left}.l{border-bottom:1px solid #444;height:26px;margin:6px 0}@media print{button{display:none}}</style>' +
      '<button onclick="print()">Print</button><h1>1:1 Performance Conversation — ' + esc(disp(name)) + '</h1>' +
      '<div>' + esc(s.job || '') + (isAgency(name) ? ' · Agency' : '') + ' · Last ' + days + ' days · ' + new Date().toLocaleDateString() + '</div>' +
      '<h2>Measures</h2><table><tr><th>Measure</th><th>Met / Observed</th><th>Rate</th><th>Target</th></tr>' + rows +
      ((s.job === 'RN' || s.job === 'LPN') ? '<tr><td>BCMA scanning (monthly Quality Metrics' + (m.qMonths.length ? ': ' + esc(m.qMonths.join(', ')) : '') + ')</td><td colspan="3">' + (m.bcma.n ? m.bcma.pass + ' / ' + m.bcma.n + ' (' + m.bcma.pct + '%) — goal 95%' : 'no data entered') + '</td></tr>' : '') +
      '<tr><td>Fall / HAPI rounds (synced from Smartsheet)</td><td colspan="3">' + (m.rounds && m.rounds.n ? m.rounds.pass + ' compliant of ' + m.rounds.n + ' (' + Math.round(m.rounds.pass / m.rounds.n * 100) + '%) — included in PLATO round above' : 'none in range') + '</td></tr>' +
      '<tr><td>PLATO fails (weekly tracker)</td><td colspan="3">' + m.platoFails + '</td></tr>' +
      '<tr><td>Daily audit misses</td><td colspan="3">' + m.audits + '</td></tr>' +
      '<tr><td>Tardies / bank hours (YTD)</td><td colspan="3">' + m.tardyYtd + ' tardies · ' + m.bankYtd + ' h bank used</td></tr>' +
      '<tr><td>Coaching sessions (90 d)</td><td colspan="3">' + m.coach90 + (m.lastCoach ? ' · last ' + esc(m.lastCoach) : '') + '</td></tr></table>' +
      '<h2>Specific misses</h2>' + (missHtml ? '<ul>' + missHtml + '</ul>' : '<div>None in this period.</div>') +
      '<h2>Doing well — recognize this</h2>' + (goodHtml ? '<ul>' + goodHtml + '</ul>' : '<div>No data yet.</div>') +
      '<h2>What gets in the way? (their words)</h2><div class="l"></div><div class="l"></div>' +
      '<h2>Expectation agreed / action plan</h2><div class="l"></div><div class="l"></div><div class="l"></div>' +
      '<h2>Re-check date</h2><div class="l"></div>' +
      '<br><br>Employee: ____________________ Date: ________ &nbsp;&nbsp; Manager: ____________________ Date: ________</body>');
    w.document.close();
  }

  /* ── render ── */
  var TH = 'text-align:left;padding:6px 8px;font-size:11px;color:var(--text3);border-bottom:1px solid var(--border);white-space:nowrap;';
  var TD = 'padding:6px 8px;font-size:12px;border-bottom:1px solid var(--border);';
  var IN = 'background:var(--slate);border:1px solid var(--border);color:var(--white);padding:6px 8px;border-radius:4px;font-size:12px;';

  function pctCell(m, goal) {
    if (!m || m.n === 0) return '<span style="color:var(--text3);">—</span>';
    var col = m.pct >= goal ? 'var(--green2)' : m.pct >= goal - 10 ? 'var(--amber2)' : 'var(--red2)';
    return '<span style="color:' + col + ';font-weight:700;">' + m.pct + '%</span> <span style="color:var(--text3);font-size:10px;">(' + m.pass + '/' + m.n + ')</span>';
  }
  var CHIP = {
    coach: ['🔴 Coach', 'var(--red2)'], watch: ['🟡 Watch', 'var(--amber2)'],
    ok: ['🟢 On track', 'var(--green2)'], nodata: ['⚪ No data', 'var(--text3)']
  };

  function render() {
    if (typeof ccLoadSyncedRounds === 'function') ccLoadSyncedRounds();
    loadDaily();
    var host = document.getElementById('scorecard-root');
    if (!host) return;
    var days = parseInt(ui.range, 10) || 28, t = T(), staff = staffList();
    var rows = staff.map(function (s) { return { s: s, m: metrics(s.name, days) }; });
    var order = { coach: 0, watch: 1, ok: 2, nodata: 3 };
    rows.sort(function (a, b) { return order[a.m.status] - order[b.m.status] || b.m.red - a.m.red || a.s.name.localeCompare(b.s.name); });

    var counts = { coach: 0, watch: 0, ok: 0, nodata: 0 };
    rows.forEach(function (r) { counts[r.m.status]++; });
    var tiles = [['coach', 'Needs coaching'], ['watch', 'Watch'], ['ok', 'On track'], ['nodata', 'No data yet']].map(function (x) {
      return '<div class="card" style="padding:10px 16px;min-width:120px;"><div style="font-size:24px;font-weight:800;color:' + CHIP[x[0]][1] + ';">' + counts[x[0]] + '</div><div style="font-size:11px;color:var(--text3);">' + x[1] + '</div></div>';
    }).join('');

    var catCols = CATS.map(function (c) { return '<th style="' + TH + '">' + esc(c.short) + '</th>'; }).join('');
    var body = rows.map(function (r) {
      var m = r.m, c = CHIP[m.status];
      var cells = CATS.map(function (cc) {
        if (cc.roles.indexOf(r.s.job) < 0) return '<td style="' + TD + 'color:var(--border);">·</td>';
        return '<td style="' + TD + '">' + pctCell(m.cats[cc.key], t.pct) + '</td>';
      }).join('');
      var att = m.tardyYtd || m.bankYtd ? m.tardyYtd + 'T · ' + m.bankYtd + 'h' : '—';
      return '<tr style="cursor:pointer;" data-sc-open="' + esc(r.s.name) + '"><td style="' + TD + 'font-weight:600;white-space:nowrap;">' + esc(disp(r.s.name)) +
        (isAgency(r.s.name) ? ' <span style="font-size:9px;background:rgba(139,92,246,.25);border-radius:8px;padding:1px 6px;">AGENCY</span>' : '') +
        ' <span style="color:var(--text3);font-size:10px;">' + r.s.job + '</span></td>' + cells +
        '<td style="' + TD + '">' + ((r.s.job === 'RN' || r.s.job === 'LPN') ? pctCell(m.bcma, 95) : '<span style="color:var(--border);">·</span>') + '</td>' +
        '<td style="' + TD + (m.platoFails ? 'color:var(--red2);font-weight:700;' : 'color:var(--text3);') + '">' + (m.platoFails || '—') + '</td>' +
        '<td style="' + TD + (m.audits ? 'color:var(--amber2);font-weight:700;' : 'color:var(--text3);') + '">' + (m.audits || '—') + '</td>' +
        '<td style="' + TD + '">' + att + '</td>' +
        '<td style="' + TD + '">' + m.coach90 + '</td>' +
        '<td style="' + TD + 'color:' + c[1] + ';font-weight:700;white-space:nowrap;">' + c[0] + '</td></tr>' +
        (ui.open === r.s.name ? '<tr><td colspan="' + (CATS.length + 7) + '" style="padding:10px 14px;background:rgba(255,255,255,0.03);border-bottom:1px solid var(--border);">' + detail(r.s, m, days) + '</td></tr>' : '');
    }).join('');

    var staffOpts = (MASTER_STAFF || []).filter(function (s) { return ['CA', 'UC', 'RN', 'LPN'].indexOf(s.job) >= 0; })
      .map(function (s) { return '<option value="' + esc(s.name) + '">' + esc(disp(s.name)) + ' (' + s.job + (isAgency(s.name) ? ', agency' : '') + ')</option>'; }).join('');

    host.innerHTML =
      '<div class="section-header"><div><div class="section-title">🎯 Accountability Scorecard</div>' +
      '<div class="section-sub">Per-person weekly numbers: observations you log + attendance, PLATO, audits and coaching CC already tracks. Click a name for detail, 1:1 sheet and coaching.</div></div></div>' +
      '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:14px;">' + tiles + '</div>' +

      '<div class="card" style="margin-bottom:14px;"><div class="card-header"><div class="card-title">⚡ Log an observation</div></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">' +
      '<select id="sc-name" style="' + IN + 'min-width:210px;"><option value="">Select staff…</option>' + staffOpts + '</select>' +
      '<select id="sc-cat" style="' + IN + '">' + CATS.map(function (c) { return '<option value="' + c.key + '">' + esc(c.label) + '</option>'; }).join('') + '</select>' +
      '<input id="sc-mins" type="number" step="0.5" min="0" placeholder="Bell min" style="' + IN + 'width:90px;display:none;">' +
      '<input id="sc-date" type="date" value="' + dayKey(new Date()) + '" style="' + IN + '">' +
      '<input id="sc-note" placeholder="Note (optional, no patient info)" style="' + IN + 'min-width:200px;">' +
      '<button class="btn btn-primary btn-sm" id="sc-met" type="button" style="background:rgba(34,197,94,.25);border-color:rgba(34,197,94,.5);">✓ Met</button>' +
      '<button class="btn btn-primary btn-sm" id="sc-miss" type="button" style="background:rgba(239,68,68,.25);border-color:rgba(239,68,68,.5);">✗ Missed</button></div>' +
      '<div style="font-size:11px;color:var(--text3);margin-top:6px;">Call bell: enter minutes and Met/Missed is set against the ' + t.bellMins + '-min target. Do 5 bedside observations per shift per unit and the numbers build fast.</div></div>' +

      '<div class="card" style="margin-bottom:14px;"><div class="card-header" style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;align-items:center;">' +
      '<div class="card-title">Staff scorecard</div><div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">' +
      '<select id="sc-group" style="' + IN + '"><option value="all">Everyone</option><option value="ca">CAs / UCs</option><option value="rn">Staff RNs / LPNs</option><option value="agency">Agency</option></select>' +
      '<select id="sc-range" style="' + IN + '"><option value="7">Last 7 days</option><option value="28">Last 28 days</option><option value="90">Last 90 days</option></select>' +
      '<span style="font-size:11px;color:var(--text3);">Target</span><input id="sc-t-pct" type="number" value="' + t.pct + '" style="' + IN + 'width:60px;"><span style="font-size:11px;color:var(--text3);">% · bell ≤</span><input id="sc-t-bell" type="number" step="0.5" value="' + t.bellMins + '" style="' + IN + 'width:60px;"><span style="font-size:11px;color:var(--text3);">min</span></div></div>' +
      '<div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;"><thead><tr><th style="' + TH + '">Name</th>' + catCols +
      '<th style="' + TH + '" title="BCMA scanning % from the monthly Quality Metrics data (RN/LPN)">BCMA</th><th style="' + TH + '" title="Times named on the PLATO Weekly fail lists">PLATO fails</th><th style="' + TH + '" title="Daily Audit Check misses you added to coaching">Audit misses</th>' +
      '<th style="' + TH + '" title="Year-to-date tardies · bank hours used">Attend. YTD</th><th style="' + TH + '">Coaching 90d</th><th style="' + TH + '">Status</th></tr></thead><tbody>' +
      (body || '<tr><td colspan="' + (CATS.length + 7) + '" style="' + TD + 'color:var(--text3);">No staff in this view.</td></tr>') + '</tbody></table></div>' +
      '<div style="font-size:11px;color:var(--text3);margin-top:8px;">Status: 🔴 two or more red measures (or attendance over the write-up limit) · 🟡 one red or two yellow · measures need 3+ observations to count. Red = more than 10 points under target, yellow = under target.</div></div>' +

      onboardCard();

    document.getElementById('sc-group').value = ui.group;
    document.getElementById('sc-range').value = ui.range;
    document.getElementById('sc-group').onchange = function () { ui.group = this.value; ui.open = null; render(); };
    document.getElementById('sc-range').onchange = function () { ui.range = this.value; render(); };
    document.getElementById('sc-t-pct').onchange = function () { setTarget('pct', this.value); };
    document.getElementById('sc-t-bell').onchange = function () { setTarget('bellMins', this.value); };
    var nameSel = document.getElementById('sc-name'); nameSel.value = ui.name || ''; nameSel.onchange = function () { ui.name = this.value; };
    var catSel = document.getElementById('sc-cat'); catSel.value = ui.bellCat;
    function syncMins() { ui.bellCat = catSel.value; document.getElementById('sc-mins').style.display = catSel.value === 'bell' ? '' : 'none'; }
    catSel.onchange = syncMins; syncMins();
    function submit(pass) {
      var mv = document.getElementById('sc-mins').value;
      logObs(document.getElementById('sc-name').value, catSel.value, pass, mv === '' ? null : parseFloat(mv),
        document.getElementById('sc-note').value.trim(), document.getElementById('sc-date').value);
    }
    document.getElementById('sc-met').onclick = function () { submit(true); };
    document.getElementById('sc-miss').onclick = function () { submit(false); };
    host.querySelectorAll('[data-sc-open]').forEach(function (el) {
      el.onclick = function () { var n = el.getAttribute('data-sc-open'); ui.open = ui.open === n ? null : n; render(); };
    });
    host.querySelectorAll('[data-sc-del]').forEach(function (el) { el.onclick = function (e) { e.stopPropagation(); delObs(el.getAttribute('data-sc-del')); }; });
    host.querySelectorAll('[data-sc-print]').forEach(function (el) { el.onclick = function (e) { e.stopPropagation(); print11(el.getAttribute('data-sc-print')); }; });
    host.querySelectorAll('[data-sc-coach]').forEach(function (el) {
      el.onclick = function (e) { e.stopPropagation(); if (typeof openCoachModal === 'function') openCoachModal(el.getAttribute('data-sc-coach')); else alert('Coaching modal not available.'); };
    });
    host.querySelectorAll('[data-ob-chk]').forEach(function (el) {
      el.onchange = function () { setOnboard(el.getAttribute('data-ob-name'), el.getAttribute('data-ob-chk'), el.checked); };
    });
    host.querySelectorAll('[data-ob-quiz]').forEach(function (el) { el.onchange = function () { setQuiz(el.getAttribute('data-ob-quiz'), el.value); }; });
    host.querySelectorAll('[data-ob-buddy]').forEach(function (el) { el.onchange = function () { setBuddy(el.getAttribute('data-ob-buddy'), el.value); }; });
  }

  function detail(s, m, days) {
    var from = cutoff(days);
    var recent = sc().obs.filter(function (o) { return o.name === s.name && o.date >= from; })
      .sort(function (a, b) { return a.date < b.date ? 1 : a.ts < b.ts ? 1 : -1; }).slice(0, 15);
    var list = recent.length ? '<table style="width:100%;border-collapse:collapse;">' + recent.map(function (o) {
      return '<tr><td style="' + TD + 'width:34px;">' + (o.pass ? '✅' : '❌') + '</td><td style="' + TD + '">' + esc(o.date) + '</td><td style="' + TD + 'font-weight:600;">' + esc(cat(o.cat).label) +
        (o.mins != null ? ' <span style="color:var(--text3);">(' + o.mins + ' min)</span>' : '') + '</td><td style="' + TD + 'color:var(--text3);">' + esc(o.note) +
        '</td><td style="' + TD + 'text-align:right;"><button class="btn btn-ghost btn-sm" data-sc-del="' + o.id + '" style="padding:1px 7px;font-size:11px;">✕</button></td></tr>';
    }).join('') + '</table>' : '<div style="color:var(--text3);font-size:12px;">No observations logged in this range.</div>';
    return '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;">' +
      '<button class="btn btn-primary btn-sm" data-sc-print="' + esc(s.name) + '" type="button">🖨 1:1 sheet</button>' +
      '<button class="btn btn-ghost btn-sm" data-sc-coach="' + esc(s.name) + '" type="button">📝 Log coaching</button>' +
      '<span style="font-size:11px;color:var(--text3);align-self:center;">' + (m.why.length ? 'Red: ' + esc(m.why.join(' · ')) : 'No red measures') +
      (m.lastCoach ? ' · last coaching ' + esc(m.lastCoach) : ' · never coached in CC') + ' · calls/absences in range: ' + m.callR + ' · tardies in range: ' + m.tardyR + '</span></div>' + list;
  }

  function onboardCard() {
    var ag = (MASTER_STAFF || []).filter(function (s) { return isAgency(s.name); });
    var t = T();
    if (!ag.length) return '<div class="card"><div class="card-header"><div class="card-title">🧳 Agency onboarding</div></div><div style="color:var(--text3);font-size:12px;">No staff flagged as agency in the Directory yet.</div></div>';
    var done = 0;
    var rows = ag.map(function (s) {
      var o = (sc().onboard || {})[s.name] || { items: {}, quiz: null, buddy: '' };
      var n = ONBOARD.filter(function (it) { return o.items && o.items[it.key]; }).length;
      var quizOk = o.quiz != null && o.quiz >= t.quizPass;
      var complete = n === ONBOARD.length && quizOk;
      if (complete) done++;
      var grid = ONBOARD.map(function (it) {
        return '<label style="display:inline-flex;align-items:center;gap:5px;font-size:12px;margin:2px 14px 2px 0;"><input type="checkbox" data-ob-name="' + esc(s.name) + '" data-ob-chk="' + it.key + '"' + (o.items && o.items[it.key] ? ' checked' : '') + ' style="accent-color:var(--green2);"> ' + esc(it.label) +
          (o.items && o.items[it.key] ? ' <span style="color:var(--text3);font-size:10px;">' + esc(o.items[it.key]) + '</span>' : '') + '</label>';
      }).join('');
      var color = complete ? 'var(--green2)' : n === 0 ? 'var(--red2)' : 'var(--amber2)';
      return '<details style="border-bottom:1px solid var(--border);padding:6px 0;"' + (complete ? '' : '') + '><summary style="cursor:pointer;font-size:13px;"><b>' + esc(disp(s.name)) + '</b> ' +
        '<span style="color:' + color + ';font-weight:700;margin-left:8px;">' + n + '/' + ONBOARD.length + ' · quiz ' + (o.quiz == null ? 'not taken' : o.quiz + '%' + (quizOk ? ' ✓' : ' ✗')) + (complete ? ' · ✅ complete' : '') + '</span></summary>' +
        '<div style="padding:8px 0 4px 14px;">' + grid +
        '<div style="margin-top:8px;display:flex;gap:10px;flex-wrap:wrap;align-items:center;font-size:12px;">Quiz score <input type="number" min="0" max="100" data-ob-quiz="' + esc(s.name) + '" value="' + (o.quiz == null ? '' : o.quiz) + '" style="' + IN + 'width:70px;"> % (pass ' + t.quizPass + '%) · Buddy <input data-ob-buddy="' + esc(s.name) + '" value="' + esc(o.buddy || '') + '" placeholder="Buddy name" style="' + IN + 'width:160px;"></div></div></details>';
    }).join('');
    return '<div class="card"><div class="card-header"><div class="card-title">🧳 Agency onboarding (' + done + '/' + ag.length + ' complete)</div></div>' +
      '<div style="font-size:11px;color:var(--text3);margin-bottom:6px;">Each agency nurse needs every item signed off plus a passing quiz. Anyone incomplete after their first shifts should be your first conversation.</div>' + rows + '</div>';
  }

  window.ccScorecard = { render: render, metrics: metrics, print11: print11, version: 1 };
  function arm() { render(); }
  document.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('[data-panel="scorecard"]')) { loadDaily(true); render(); }
  });
  if (document.readyState === 'complete') setTimeout(arm, 3300); else window.addEventListener('load', function () { setTimeout(arm, 3300); });
})();
