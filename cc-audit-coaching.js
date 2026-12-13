// Shows a staff member's audit findings (last 90 days) on the 1:1 coaching form.
(function () {
  var API = 'https://xnsdvdfceflmagfhpycw.supabase.co/rest/v1/';
  var KEY = 'sb_publishable_X3VPp9di5Ve-fw_uJJTUyQ_Ztzi6mds';
  var KIND = { chart: 'Chart', unit: 'Unit', sitter: 'Sitter', behavioral: 'Behavioral', pain: 'Pain' };
  var open = window.openCoachModal;
  if (typeof open !== 'function') return;
  function el(tag, text, css) { var e = document.createElement(tag); if (text != null) e.textContent = text; if (css) e.style.cssText = css; return e; }
  var latest = 0;

  window.openCoachModal = function (name, id) {
    open(name, id);
    var notes = document.getElementById('coach-m-notes');
    if (!notes) return;
    var box = document.getElementById('coach-audit-box');
    if (!box) {
      box = el('div', null, 'margin-bottom:10px;border:1px solid var(--border);border-radius:6px;padding:8px 10px;font-size:12px;color:var(--text2);');
      box.id = 'coach-audit-box';
      notes.parentNode.parentNode.insertBefore(box, notes.parentNode);
    }
    box.textContent = 'Loading audit findings…';
    var mine = ++latest;
    var since = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
    fetch(API + 'audit_findings?select=finding_date,audit_type,unit,tags&staff_names=cs.' + encodeURIComponent(JSON.stringify([name])) + '&finding_date=gte.' + since + '&order=finding_date.desc&limit=200', { headers: { apikey: KEY } })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (rows) { if (mine === latest) show(box, notes, rows); })
      .catch(function (e) { if (mine === latest) box.textContent = 'Audit findings could not load (' + e.message + ').'; });
  };

  function show(box, notes, rows) {
    box.textContent = '';
    box.appendChild(el('div', 'Audit findings, last 90 days: ' + rows.length + (rows.length === 200 ? '+' : ''), 'font-weight:700;color:var(--white);'));
    if (!rows.length) return;
    var count = {};
    rows.forEach(function (r) {
      (r.tags && r.tags.length ? r.tags : ['Not specified']).forEach(function (t) {
        var k = (KIND[r.audit_type] || r.audit_type) + ': ' + t; count[k] = (count[k] || 0) + 1;
      });
    });
    var top = Object.keys(count).sort(function (a, b) { return count[b] - count[a]; }).slice(0, 8);
    top.forEach(function (k) { box.appendChild(el('div', count[k] + ' × ' + k)); });
    var dates = el('details', null, 'margin-top:4px;');
    dates.appendChild(el('summary', 'By date'));
    rows.slice(0, 20).forEach(function (r) { dates.appendChild(el('div', [r.finding_date, KIND[r.audit_type] || r.audit_type, r.unit, (r.tags || []).join(', ')].filter(Boolean).join(' · '))); });
    box.appendChild(dates);
    var add = el('button', 'Add to notes', 'margin-top:6px;padding:4px 10px;border-radius:5px;border:1px solid var(--border);background:var(--slate);color:var(--white);cursor:pointer;');
    add.type = 'button';
    add.onclick = function () {
      var text = 'Audit findings, last 90 days (' + rows.length + '):\n' + top.map(function (k) { return '- ' + k + ' (' + count[k] + ')'; }).join('\n');
      notes.value = (notes.value ? notes.value + '\n\n' : '') + text;
      add.disabled = true; add.textContent = 'Added';
    };
    box.appendChild(add);
  }
})();
