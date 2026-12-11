/* ──────────────────────────────────────────────────────────────
   New hire / agency welcome emails (Staff → Onboard/Off)
   Wording follows the Centralus onboarding guide email templates.
   Opens a draft in the mail program; nothing is sent from here.
   ────────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  var sel = '', kind = 'welcome', link = '', msg = '', draft = null;
  var IN = 'background:var(--slate);border:1px solid var(--border);border-radius:4px;padding:5px 7px;color:var(--white);font-size:12px;width:100%;';
  var KINDS = {
    staff: [['welcome', '1. Welcome + schedule form'], ['buddy', '2. Introduce buddy'], ['nee', '3. Week before NEE'], ['team', '4. Tell the team'], ['ask', '5. Buddy role']],
    agency: [['agency', 'Agency welcome + schedule form']]
  };

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function nice(d) { return d ? new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }) : ''; }
  function first(n) { var p = String(n || '').split(','); return (p.length > 1 ? p[1] : p[0]).trim().split(/\s+/)[0]; }
  function full(n) { var p = String(n || '').split(','); return p.length > 1 ? p[1].trim() + ' ' + p[0].trim() : n; }
  var DEFAULTS = {
    signature: 'Ron Higley, BSN, RN\nNurse Manager, 3B/3C',
    contact: 'ronald.higley@arnothealth.org',
    leaders: 'Ron Higley, BSN, RN (Nurse Manager) and Emily Belknap, RN (Assistant Manager)',
    nee: 'the Clute building, across from the ED',
    parking: 'Employee parking is behind the helicopter pad (free). Never park in patient or visitor parking',
    bring: 'Photo ID and your I-9 documents, your nursing license (nurses), and any BLS/ACLS cards you already have',
    lunch: 'Please bring a lunch or money to buy one. Breaks will be reviewed on day one.',
    note: 'I am glad you chose our team. My door is open, and I want your first weeks to feel supported.',
    after: 'After classroom orientation you will join us on 3B/3C with your preceptor. Your first unit shift starts with a tour, safety equipment, emergency procedures and your orientation plan.'
  };
  var DATES = [['unit', 'First day on the unit'], ['lab', 'Lab draw'], ['bls', 'BLS'], ['acls', 'ACLS'], ['ekg', 'EKG interpretation']];
  function cell(saved, names) {
    var ph = state.phones || {};
    return saved || names.map(function (n) { return ph[n]; }).filter(Boolean)[0] || '';
  }
  function ronCell(w) { return cell(w.ronCell, ['Higley, Ronald', 'Ron Higley']); }
  function emilyCell(w) { return cell(w.emilyCell, ['Belknap, Emily', 'Emily Belknap']); }
  function info() { if (!state.welcomeInfo) state.welcomeInfo = {}; return state.welcomeInfo; }
  function isAgency(n) { return !!((state.agencyDates || {})[n] || {}).isAgency; }
  function names() {
    var all = {};
    MASTER_STAFF.forEach(function (s) { all[s.name] = 1; });
    Object.keys(state.onboarding || {}).forEach(function (n) { all[n] = 1; });
    return Object.keys(all).sort();
  }
  function person(n) {
    var ob = (state.onboarding || {})[n] || {}, od = (state.orientation || {})[n] || {};
    var s = MASTER_STAFF.filter(function (x) { return x.name === n; })[0] || {};
    return { role: s.job || ob.role || '', start: ob.startDate || od.startDate || '', buddy: od.buddy || ob.buddy || '', preceptor: od.preceptor || '', profile: od.profile || {}, dates: ob.dates || {}, email: (state.emails || {})[n] || '' };
  }

  function build(n, k) {
    var p = person(n), w = info();
    var me = w.signature || DEFAULTS.signature, contact = w.contact || DEFAULTS.contact, leaders = w.leaders || DEFAULTS.leaders;
    var buddy = p.buddy ? full(p.buddy) : '[onboarding buddy name]', buddyMail = p.buddy ? (state.emails || {})[p.buddy] || '' : '';
    var form = link || '[schedule form link]', start = p.start ? nice(p.start) : '[start date]', nee = w.nee || DEFAULTS.nee + ' at 0800';
    var role = p.role || '[role]', hi = 'Hi ' + first(n) + '!';
    function out(to, subject, lines, cc) { return { to: to, cc: cc || '', subject: subject, body: lines.join('\n') }; }
    var formLines = ['Please fill in your schedule preference form on your phone (shift, weekends, holidays and time off). This link is just for you:', form];
    if (k === 'welcome') {
      var v = function (id) { return w[id] || DEFAULTS[id]; };
      var isCA = /^(CA|CNA|PCA|PCT)\b/i.test(role), isRN = /^RN\b/i.test(role);
      var length = isCA ? 'about a week' : isRN ? 'almost two weeks' : '';
      var dated = DATES.filter(function (d) { return p.dates[d[0]]; }).map(function (d) { return '- ' + d[1] + ': ' + nice(p.dates[d[0]]); });
      return out(p.email, 'Welcome to 3B/3C at Centralus Health!', [hi, '',
        'Welcome to our team! We are excited to have you join us' + (p.role ? ' as our new ' + role : '') + '.', v('note'), '',
        'YOUR FIRST DAY',
        '- Start date: ' + start,
        '- Hours: 0800-1630',
        '- Report to: ' + v('nee'),
        '- Parking: ' + v('parking'),
        '- Dress: business casual',
        '- Bring: ' + v('bring'),
        '- Lunch and breaks: ' + v('lunch'),
        '',
        'PARKING RULES (policy OA.510)',
        '- Register every vehicle you drive in UKG during onboarding, keep it up to date, and display your permit.',
        '- Visitor Lot 1A is allowed only weekdays 1830-0730, weekends and holidays. Move your car before 0730.',
        '- Parking in patient or visitor areas results in a written warning on the first violation.', '',
        'CALLING IN OR RUNNING LATE',
        '- During Education: call Patricia Kelly at 607-737-4592.',
        '- Once on the unit: call Nursing Services at 607-737-4265 and 3B at 607-737-4340, and text Ron (' + (ronCell(w) || '[Ron cell]') + ') or Emily (' + (emilyCell(w) || '[Emily cell]') + ').', '',
        'ORIENTATION',
        'You will be with HR and then Education' + (length ? ' for ' + length : '') + ' before you arrive on the unit.']
        .concat(dated.length ? ['', 'Your dates:'].concat(dated) : [],
          ['Dates for ' + (dated.length ? 'any other ' : '') + (isCA ? 'lab draws, BLS and other classes' : 'lab draws, BLS or ACLS, EKG interpretation and other classes') + ' will be determined at a later date.', '',
          'ON THE UNIT', v('after'),
          'Preceptor: ' + (p.preceptor ? full(p.preceptor) : 'to be announced'),
          'Onboarding buddy: ' + (p.buddy ? full(p.buddy) : 'to be announced'),
          'We will meet every two weeks for your first 8 weeks, with check-ins at 30, 60 and 90 days.', '',
          'YOUR SCHEDULE'], formLines, ['',
          'YOUR LEADERS', leaders, 'Ron: ' + (ronCell(w) || '[Ron cell]'), 'Emily: ' + (emilyCell(w) || '[Emily cell]'), 'Questions at any time: ' + contact, '',
          'Looking forward to working with you,', me]));
    }
    if (k === 'agency') return out(p.email, 'Welcome to 3B/3C at Arnot Ogden', [hi, '',
      'Welcome to 3B/3C. We are glad to have you with us' + (p.start ? ', starting ' + nice(p.start) : '') + '.', ''].concat(formLines, ['',
      'On your first shift we will review:', '- Unit tour, safety equipment and emergency procedures', '- Chain of command', '- Scheduling, call off and time off requests', '- Time clock, dress code and attendance', '- Incident and injury reporting', '- Epic, badge and HealthStream access', '',
      'Your buddy: ' + buddy, 'Your leader: ' + contact, '', 'Thank you,', me]));
    if (k === 'buddy') return out(p.email, 'Your onboarding buddy', [hi, '',
      'This email is to introduce you to ' + buddy + ', who is going to be your onboarding buddy. ' + buddy + ' is included on this email, so please reach out. They are very excited to get to know you!', '',
      'Your preceptor or trainer will teach you the job. Your buddy is an extra source of support as you learn your new role.', '', 'Once again, welcome to the team!', '', 'Looking forward to seeing you soon,', me], buddyMail || '');
    if (k === 'nee') return out(p.email, 'Welcome! What to expect on day one', [hi, '',
      'We are so glad you are joining us. On your first day (' + start + ') you will attend New Employee Experience (NEE).', 'Please report to: ' + nee, '',
      'After NEE: ' + (w.after || DEFAULTS.after), '',
      'Questions? We are here for you.', 'Your leader: ' + contact, 'Onboarding buddy: ' + buddy + (buddyMail ? ' (' + buddyMail + ')' : ''), '', 'Best,', me]);
    if (k === 'team') {
      var pr = p.profile, about = [['Favorite food/candy/snack', pr.food], ['Favorite movie', pr.movie], ['Hobbies', pr.hobbies], ['Proud of', pr.proudOf], ['Perfect day', pr.perfectDay]]
        .filter(function (a) { return a[1]; }).map(function (a) { return '- ' + a[0] + ': ' + a[1]; });
      return out('', 'New team member starting!', ['Hi Team,', '', 'Great news! ' + full(n) + ' is starting on ' + start + ' as our new ' + role + '.' + (p.preceptor ? ' Preceptor: ' + full(p.preceptor) + '.' : '')]
        .concat(about.length ? ['', 'A little about ' + first(n) + ':'].concat(about) : [], ['', 'Please give ' + first(n) + ' a warm welcome!', '', 'Thank you,', me]));
    }
    return out(buddyMail, 'You are an onboarding buddy', ['Hi ' + (p.buddy ? first(p.buddy) : '[buddy]') + ',', '',
      'Thank you for being the onboarding buddy for ' + full(n) + ' (' + role + '), starting ' + start + '.', '',
      'As a buddy you:', '- Welcome them to the unit and team', '- Give social and emotional support for their first three months', '- Check in informally at least every two weeks', '- Listen, and point them to resources and the chain of command', '',
      'I will send an email connecting the two of you about two weeks before they start. Please send your own welcome after that.', '', 'Thank you,', me]);
  }

  function field(id, label, value, type) {
    return '<label style="font-size:11px;color:var(--text3);">' + label + '<input id="wl-' + id + '" type="' + (type || 'text') + '" value="' + esc(value) + '" style="' + IN + '"></label>';
  }

  function render() {
    var host = document.getElementById('welcome-root');
    if (!host) return;
    var list = names();
    if (sel && list.indexOf(sel) < 0) sel = '';
    var w = info(), ag = sel && isAgency(sel), kinds = KINDS[ag ? 'agency' : 'staff'];
    if (sel && !kinds.some(function (k) { return k[0] === kind; })) kind = kinds[0][0];
    draft = sel ? build(sel, kind) : null;
    var open = document.getElementById('wl-box') ? document.getElementById('wl-box').open : !!sel;
    host.innerHTML = '<details id="wl-box" class="card" style="margin-bottom:14px;"' + (open || sel ? ' open' : '') + '><summary class="card-title" style="cursor:pointer;">✉ Welcome emails (new hires and agency)</summary>' +
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px;margin-top:10px;">' +
      '<label style="font-size:11px;color:var(--text3);">Person<select id="wl-who" style="' + IN + '"><option value="">Choose…</option>' + list.map(function (n) { return '<option' + (n === sel ? ' selected' : '') + ' value="' + esc(n) + '">' + esc(n) + (isAgency(n) ? ' (agency)' : '') + '</option>'; }).join('') + '</select></label>' +
      (sel ? field('email', 'Their personal email', person(sel).email, 'email') : '') + field('signature', 'My name and title', w.signature || DEFAULTS.signature.replace('\n', ', ')) + field('contact', 'My phone and email', w.contact || DEFAULTS.contact) +
      field('leaders', 'Unit leaders and roles', w.leaders || DEFAULTS.leaders) + [['nee', 'Report to (day one)'], ['parking', 'Parking'], ['bring', 'What to bring'], ['lunch', 'Lunch and breaks'], ['ronCell', 'Ron cell (for texts)'], ['emilyCell', 'Emily cell (for texts)'], ['note', 'My personal note'], ['after', 'First unit shift plan']].map(function (f) { return field(f[0], f[1], f[0] === 'ronCell' ? ronCell(w) : f[0] === 'emilyCell' ? emilyCell(w) : w[f[0]] || DEFAULTS[f[0]] || ''); }).join('') +
      field('start', 'Form: schedule starts', w.formStart || '', 'date') + field('due', 'Form: return by', w.formDue || '', 'date') + '</div>' +
      (sel ? '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin-top:10px;">' + field('d-start', 'Their start date', person(sel).start, 'date') + DATES.map(function (d) { return field('d-' + d[0], d[1], person(sel).dates[d[0]] || '', 'date'); }).join('') + '</div>' : '') +
      (sel ? '<div style="margin:10px 0 6px;display:flex;gap:6px;flex-wrap:wrap;">' + kinds.map(function (k) { return '<button class="btn btn-sm ' + (k[0] === kind ? 'btn-primary' : 'btn-ghost') + '" data-wl-kind="' + k[0] + '">' + k[1] + '</button>'; }).join('') + '</div>' +
        '<div style="font-size:12px;margin-bottom:4px;">To: ' + esc(draft.to || '(add in your mail program)') + (draft.cc ? ' · Cc: ' + esc(draft.cc) : '') + '<br>Subject: ' + esc(draft.subject) + '</div>' +
        '<textarea id="wl-body" rows="14" style="' + IN + 'font-family:inherit;">' + esc(draft.body) + '</textarea>' +
        '<div style="margin-top:6px;display:flex;gap:8px;flex-wrap:wrap;"><button class="btn btn-primary btn-sm" id="wl-open">Open email</button><button class="btn btn-ghost btn-sm" id="wl-copy">Copy text</button></div>' : '') +
      '<div role="status" style="font-size:12px;margin-top:6px;color:var(--amber2);">' + esc(msg) + '</div></details>';

    document.getElementById('wl-who').onchange = function () { choose(this.value); };
    ['signature', 'contact', 'leaders', 'nee', 'parking', 'bring', 'lunch', 'ronCell', 'emilyCell', 'note', 'after', 'start', 'due', 'email'].forEach(function (id) {
      var el = document.getElementById('wl-' + id);
      if (el) el.onchange = function () {
        if (id === 'email') { if (!state.emails) state.emails = {}; state.emails[sel] = el.value.trim(); }
        else info()[id === 'start' ? 'formStart' : id === 'due' ? 'formDue' : id] = el.value.trim();
        persistSave();
        if (id === 'start' || id === 'due') choose(sel); else render();
      };
    });
    ['start'].concat(DATES.map(function (d) { return d[0]; })).forEach(function (id) {
      var el = document.getElementById('wl-d-' + id);
      if (el) el.onchange = function () {
        if (!state.onboarding) state.onboarding = {};
        var ob = state.onboarding[sel] = state.onboarding[sel] || { role: person(sel).role, done: {} };
        if (id === 'start') ob.startDate = el.value;
        else { ob.dates = ob.dates || {}; ob.dates[id] = el.value; }
        persistSave(); render();
      };
    });
    host.querySelectorAll('[data-wl-kind]').forEach(function (b) { b.onclick = function () { kind = b.dataset.wlKind; msg = ''; render(); }; });
    var o = document.getElementById('wl-open'), c = document.getElementById('wl-copy');
    if (o) o.onclick = openMail;
    if (c) c.onclick = function () { copy(document.getElementById('wl-body').value, 'Copied.'); };
  }

  function copy(text, done) {
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { say(done); }, function () { prompt('Copy this', text); });
    else prompt('Copy this', text);
  }
  function say(m) { msg = m; var s = document.querySelector('#welcome-root [role=status]'); if (s) s.textContent = m; }
  function openMail() {
    var body = document.getElementById('wl-body').value;
    if (/\[[^\]]+\]/.test(body) && !confirm('Some [bracketed] blanks are not filled in. Open the email anyway?')) return;
    var head = 'mailto:' + encodeURIComponent(draft.to) + '?subject=' + encodeURIComponent(draft.subject) + (draft.cc ? '&cc=' + encodeURIComponent(draft.cc) : '');
    var url = head + '&body=' + encodeURIComponent(body.replace(/\n/g, '\r\n'));
    if (url.length > 1900) { copy(body, 'Message copied (too long to fill in automatically). Paste it into the email.'); location.href = head; }
    else location.href = url;
  }

  /* pick a person; get their schedule form link */
  function choose(n) {
    sel = n; link = ''; msg = '';
    kind = n && isAgency(n) ? 'agency' : 'welcome';
    render();
    if (!n || !window.ccPrefLink) return;
    var w = info();
    window.ccPrefLink(n, w.formStart || '', w.formDue || '', person(n).role).then(function (l) { if (sel === n) { link = l; render(); } })
      .catch(function (e) { if (sel === n) say('Schedule form link not available (' + e.message + ').'); });
  }

  window.ccWelcome = {
    render: render,
    open: function (n) {
      var tab = document.querySelector('[data-panel="onboarding"]');
      if (tab) switchTabFromDD(tab, 'ng-people');
      if (typeof renderOnboarding === 'function') renderOnboarding();
      choose(n);
      var h = document.getElementById('welcome-root'); if (h && h.scrollIntoView) h.scrollIntoView();
    }
  };
  document.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('[data-panel="onboarding"]')) setTimeout(render, 0);
  });
  if (document.readyState === 'complete') setTimeout(render, 3600); else window.addEventListener('load', function () { setTimeout(render, 3600); });
})();
