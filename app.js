import * as L from './logic.js';
import { load, update, undo, canUndo, onChange, downloadBackup, lastBackup, restoreBackup, resetToIntake, uid, persist } from './store.js';
import * as V from './vault.js';
import * as Store from './store.js';

const S = () => Store.state;
const $ = (q, el = document) => el.querySelector(q);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const app = $('#app'), dlg = $('#dlg');
const ui = { lq: '', disc: [], adv: null, drag: null, dragSec: null, sel: null, open: null, ticked: [], showAll: false, view: 'faculty', next: null, lens: 'faculty', ent: null, facId: null, vaultKey: null, vaultData: null, evalFac: null, idle: null };

// ---------- shared helpers ----------
const fullName = f => f ? f.last + ', ' + f.first + (f.mi ? ' ' + f.mi + '.' : '') : '';
// Portrait when there is one, initials otherwise.
const avatar = (f, cls = '') => f.photo ? `<span class="av ${cls}"><img src="${f.photo}" alt=""></span>` : `<span class="av ${cls}">${esc(initials(f))}</span>`;
const initials = f => ((f.first || '?')[0] + (f.last || '?')[0]).toUpperCase();
const facOf = id => S().faculty.find(f => f.id === id);
const subj = code => L.bySubject(S())[code];
const hrs = o => L.hoursOfSubject(subj(o.code));
const college = code => S().colleges.find(c => c.code === code) || { hex: '#9a9a9a', name: code };
const dot = code => `<span class="dot" style="background:${esc(college(code).hex)}" title="${esc(college(code).name)}"></span>`;
const PILL = { Biology: ['#a6e8c6', '#16332b'], Chemistry: ['#9ccbf7', '#16283b'], Physics: ['#7fe0d4', '#12302d'], 'Environmental science': ['#d4e27f', '#2c3015'], 'General education': ['#d9cbb4', ''], Research: ['#f5b3cd', '#3a1a28'] };
function pill(code) {
  const s = subj(code) || {}; const [fg, bg] = PILL[s.discipline] || ['#d9cbb4', ''];
  const filled = (+s.lab || 0) > 0 && bg;
  return `<span class="pill ${filled ? 'filled' : ''}" style="color:${fg};${filled ? 'background:' + bg : ''}" title="${esc(s.title || code)}">${esc(code)}</span>`;
}
const term = () => S().term;
// Subjects a faculty member has handled in any term, learned from loading.
const taughtBefore = fid => new Set(S().offerings.filter(o => o.facultyId === fid).map(o => o.code).concat((S().taught || []).filter(t => t.facultyId === fid).map(t => t.code)));
// Fields a faculty member works in: disciplines of subjects taught or qualified, and words in their specialization.
function fieldsOf(f) {
  const set = new Set([...taughtBefore(f.id), ...f.quals].map(c => (subj(c) || {}).discipline).filter(Boolean));
  const sp = (f.spec || '').toLowerCase();
  [['Biology', /biolog|ecolog|zoolog|botan|microbio|genetic|physiol|anatom/], ['Chemistry', /chem/], ['Physics', /physic/], ['Environmental science', /environ/], ['Research', /thesis|research/]].forEach(([d, re]) => { if (re.test(sp)) set.add(d); });
  return set;
}
const prefRank = (fid, code) => { const p = L.prefOf(S(), fid, term()); return !p ? '' : p.c1 === code ? '1st' : p.c2 === code ? '2nd' : p.c3 === code ? '3rd' : ''; };
const termOfferings = () => S().offerings.filter(o => o.term === term() && o.kind !== 'in');
const termIncoming = () => S().offerings.filter(o => o.term === term() && o.kind === 'in');
const active = () => S().faculty.filter(f => !/^no/i.test(f.active || 'Yes'));
function toast(msg) { document.querySelectorAll('.toast').forEach(x => x.remove()); const t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg; document.body.append(t); setTimeout(() => t.remove(), 2600); }
// Load bar. Bars run to 21 hours for permanent and temporary faculty and to 36 for COS, so bars of the same kind
// compare at a glance. The tick marks the standard load; the blue stretch after it is the deloading.
const barScale = (f, lim) => Math.max(f && L.isCOS(f) ? 36 : 21, lim.std + (lim.deload || 0));
// Numbered steps on pages that are worked through in order: the current step is amber, a finished one shows a tick.
const STEP_TICK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>';
const STEP_ARROW = '<span class="steparrow" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg></span>';
const stepN = (n, state) => `<span class="step ${state}" data-step="s${n}" aria-label="Step ${n}${state === 'done' ? ', done' : state === 'now' ? ', current' : ''}">${state === 'done' ? STEP_TICK : n}</span>`;
function meter(h, lim, f) {
  const st = L.status(h, lim); const max = f ? barScale(f, lim) : Math.max(lim.cap, h, 1); const pct = x => Math.min(100, Math.max(0, x / max * 100));
  const cls = st === 'Over cap' ? 'cap' : st === 'Over' ? 'over' : st === 'Full' ? 'full' : '';
  const dl = lim.deload ? `<span class="dl" style="left:${pct(lim.std)}%;width:${pct(lim.std + lim.deload) - pct(lim.std)}%"></span>` : '';
  return `<div class="meter${h > max ? ' past' : ''}"${f ? ` data-mk="${f.id}"` : ''} role="img" aria-label="${h} of ${lim.std} hours, ${st}${lim.deload ? ', ' + lim.deload + ' hours deloading' : ''}">${dl}<i class="${cls}" style="width:${pct(h)}%"></i><b style="left:${pct(lim.std)}%"></b></div>`;
}
// "MWF 7:00–8:30 AM" style summary for small spaces
const shortTimes = o => (o.meetings || []).map(m => L.DAYS[m.day] + ' ' + L.fmt(m.start).replace(' ', '')).join(', ') || 'no times yet';
const meetText = m => L.DAYS[m.day] + ' ' + L.fmt(m.start) + '–' + L.fmt(m.end);
function timeOpts(sel, from = 420, to = 1170) { let s = ''; for (let t = from; t <= to; t += 30) s += `<option value="${t}" ${t === sel ? 'selected' : ''}>${L.fmt(t)}</option>`; return s; }

// ---------- offerings stay in step with sections and servicing requests ----------
function syncOfferings(s) {
  const T = s.term, sem = L.semOf(T);
  const keep = new Set();
  for (const sec of s.sections.filter(x => x.term === T)) {
    for (const code of L.curriculumSubjects(s, sec, sem)) {
      let o = s.offerings.find(x => x.kind === 'own' && x.sectionId === sec.id && x.code === code);
      if (!o) { o = { id: uid(), term: T, kind: 'own', sectionId: sec.id, code, facultyId: null, meetings: [] }; s.offerings.push(o); }
      Object.assign(o, { label: sec.name, college: 'CAS', students: +sec.students || 0, program: sec.program });
      keep.add(o.id);
    }
    for (const code of L.incomingSubjects(s, sec, sem)) {
      let o = s.offerings.find(x => x.kind === 'in' && x.sectionId === sec.id && x.code === code);
      const p = L.providerOf(s, code);
      if (!o) { o = { id: uid(), term: T, kind: 'in', sectionId: sec.id, code, facultyId: null, meetings: [], status: 'Waiting', hours: p ? +p.hours || 3 : 3 }; s.offerings.push(o); }
      Object.assign(o, { label: sec.name, college: p ? p.unit : 'Other units', provider: p ? p.unit : 'Other units', students: +sec.students || 0, program: sec.program });
      keep.add(o.id);
    }
  }
  for (const r of s.servicing.filter(x => x.term === T)) {
    // Each section is a numbered slot that keeps its faculty and times; names fill the slots in order when they arrive.
    const names = L.expandSections(r.names);
    const n = Math.max(names.length, +r.count || 0) || (r.code ? 1 : 0); // no count and no names yet: one provisional section
    const tbc = !names.length && !(+r.count);
    const mine = s.offerings.filter(x => x.kind === 'svc' && x.requestId === r.id);
    mine.filter(x => x.slot == null).forEach(x => { const i = names.indexOf(x.label); x.slot = i >= 0 ? i : (() => { let k = 0; while (mine.some(y => y.slot === k)) k++; return k; })(); });
    for (let i = 0; i < n; i++) {
      let o = mine.find(x => x.slot === i);
      if (!o) { o = { id: uid(), term: T, kind: 'svc', requestId: r.id, slot: i, facultyId: null, meetings: [] }; s.offerings.push(o); mine.push(o); }
      const timeChanged = o.setting === 'Fixed' && (o.days !== r.days || o.start !== r.start || o.end !== r.end);
      Object.assign(o, { label: names[i] || L.slotLabel(r, i), countTbc: tbc, code: r.code, college: r.college, students: +r.students || 0, program: r.program, setting: r.setting || 'Open', days: r.days || '', start: r.start || '', end: r.end || '', building: r.building || '' });
      if (o.setting === 'Fixed') { const fixed = fixedMeetings(o); if (timeChanged || !o.meetings.length) o.meetings = fixed; }
      keep.add(o.id);
    }
  }
  s.offerings = s.offerings.filter(o => o.term !== T || keep.has(o.id));
}
const fixedMeetings = o => { const st = L.toMin(o.start), en = L.toMin(o.end); return st != null && en != null ? L.parseDays(o.days).map(d => ({ kind: 'lec', day: d, start: st, end: en, room: '' })) : []; };

// ---------- router ----------
const routes = { term: viewTerm, loading: viewLoading, schedule: viewSchedule, servicing: viewServicing, faculty: viewFaculty, students: viewStudents, advise: viewAdvise, exams: viewExams, reports: viewReports, evaluation: viewEvaluation, print: viewPrint };
// Which element is which across a redraw: built from its data attributes.
const KEY_ATTRS = ['data-coll', 'data-i', 'data-k', 'data-setting', 'data-fac', 'data-pref', 'data-qual', 'data-rec', 'data-code', 'data-exam', 'data-ev', 'data-lsearch', 'data-sync', 'data-act', 'data-id', 'data-advsec', 'value'];
const keyOf = el => el && el !== document.body ? el.tagName + KEY_ATTRS.filter(k => el.hasAttribute(k) && (k !== 'value' || el.type === 'checkbox')).map(k => `[${k}="${CSS.escape(el.getAttribute(k))}"]`).join('') : null;
let samePage = null;
function render() {
  const route = location.hash.split('/').slice(0, 2).join('/');
  const keep = route === samePage; samePage = route;
  // Keep the page scroll, each list's scroll and the focused field when the same page redraws after a save.
  const sy = window.scrollY, lists = [...app.querySelectorAll('.scroll, .subjscroll')].map(x => x.scrollTop);
  const act = document.activeElement, fkey = app.contains(act) ? keyOf(act) : null;
  const sel = act && 'selectionStart' in act ? [act.selectionStart, act.selectionEnd] : null;
  const snap = motionSnap();
  try { draw(); }
  catch (err) {
    console.error(err);
    app.innerHTML = `<section class="panel" style="max-width:640px"><h2>This page could not be shown</h2><p class="sub" style="margin:0">Your data is safe on this device. Press <b>Back up</b> to save a copy, then reload with Ctrl + Shift + R. If this keeps happening, send this message to whoever maintains PLATE:</p><pre class="code">${esc(err && err.stack || err)}</pre></section>`;
    try { headerState(); } catch { }
    return;
  }
  if (!keep) { motionRun(snap, false); return; }
  motionRun(snap, true);
  app.querySelectorAll('.scroll, .subjscroll').forEach((x, i) => { if (lists[i] != null) x.scrollTop = lists[i]; });
  window.scrollTo(0, sy);
  if (fkey) { let el = null; try { el = app.querySelector(fkey); } catch { } if (el) { el.focus({ preventScroll: true }); if (sel && el.setSelectionRange) try { el.setSelectionRange(sel[0], sel[1]); } catch { } } }
}
function draw() {
  const [r, ...rest] = (location.hash.slice(1) || 'loading').split('/'); const arg = rest.length ? rest.join('/') : undefined;
  document.querySelectorAll('nav.main a').forEach(a => a.toggleAttribute('aria-current', a.getAttribute('href') === '#' + r));
  document.body.classList.toggle('smode', r === 'advise');
  app.innerHTML = (routes[r] || viewLoading)(arg ? decodeURIComponent(arg) : null);
  $('#ready').innerHTML = r === 'evaluation' || r === 'print' || r === 'advise' ? '' : readiness();
  headerState();
}
function headerState() {
  const b = lastBackup(); const days = b ? Math.floor((Date.now() - Date.parse(b)) / 864e5) : null;
  $('#savestate').textContent = 'Saved on this device · ' + (b ? (days === 0 ? 'Backed up today' : 'Backup ' + days + (days === 1 ? ' day' : ' days') + ' ago') : 'No backup yet');
  $('#undo').setAttribute('aria-disabled', String(!canUndo()));
}

// ---------- Term ----------
const TABLES = {
  sections: { title: 'Sections this term', note: 'Your own student blocks. PLATE lists the classes each one needs from its curriculum.', filter: x => x.term === term(), add: () => ({ id: uid(), term: term(), program: 'BS Biology', year: '1', name: '', students: '' }),
    cols: [['program', 'Program', 'select', () => [...new Set(S().curriculum.map(c => c.program))]], ['year', 'Year level', 'select', () => ['1', '2', '3', '4']], ['name', 'Section'], ['students', 'Students', 'number']] },
  subjects: { title: 'Subjects', note: 'Every subject the department teaches or services. Contact hours are lecture plus lab hours.', add: () => ({ code: '', title: '', lec: 3, lab: 0, units: 3, discipline: 'Biology', college: 'CAS', sem: '1st', split: '', roomType: '', notes: '' }),
    cols: [['code', 'Code'], ['title', 'Title'], ['lec', 'Lec hrs', 'number'], ['lab', 'Lab hrs', 'number'], ['units', 'Units', 'number'], ['discipline', 'Discipline', 'select', () => Object.keys(PILL)], ['college', 'Owning college'], ['sem', 'Semester', 'select', () => ['1st', '2nd', 'Both', 'Summer']], ['split', 'Lab split'], ['notes', 'Notes']] },
  rooms: { title: 'Rooms', note: 'Only rooms for your own classes. Servicing classes are roomed by the receiving college.', add: () => ({ code: '', building: '', floor: '1', type: 'Lecture', capacity: 40, nearLab: 'NA', cooling: '', hot: '', exams: 'Yes', notes: '' }),
    cols: [['code', 'Room'], ['building', 'Building'], ['floor', 'Floor'], ['type', 'Type', 'select', () => ['Lecture', 'Lab']], ['capacity', 'Capacity', 'number'], ['nearLab', 'Near which lab'], ['cooling', 'Cooling'], ['hot', 'Hot hours'], ['exams', 'Exams', 'select', () => ['Yes', 'No']], ['notes', 'Notes']] },
  colleges: { title: 'Colleges', note: 'Click a logo square to upload the college logo; it shows on the Servicing page.', add: () => ({ code: '', name: '', hex: '#888888', contact: '', email: '' }), cols: [['logo', 'Logo', 'logo'], ['code', 'Code'], ['name', 'Full name'], ['hex', 'Color', 'color'], ['contact', 'Contact person'], ['email', 'Contact email']] },
  walks: { title: 'Walking minutes', note: 'Back-to-back classes in different buildings need at least this gap.', add: () => ({ a: '', b: '', min: 5 }), cols: [['a', 'From building'], ['b', 'To building'], ['min', 'Minutes', 'number']] },
  curriculum: { title: 'Curriculum', note: 'Classification follows the CHED CMO terms.', add: () => ({ program: 'BS Biology', year: '2018', level: '1', sem: '1st', code: '', cls: '', pre: '', co: '' }),
    cols: [['program', 'Program'], ['year', 'Curriculum year'], ['level', 'Year level'], ['sem', 'Semester', 'select', () => ['1st', '2nd', 'Summer']], ['code', 'Subject code'], ['cls', 'Classification'], ['pre', 'Prerequisites'], ['co', 'Co-requisites']] },
};
function editTable(name, extraFilter) {
  const T = TABLES[name]; const all = S()[name];
  const rows = all.map((r, i) => [r, i]).filter(([r]) => !T.filter || T.filter(r)).filter(([r]) => !extraFilter || extraFilter(r));
  const cell = (r, i, [k, label, type, opts]) => {
    const a = `data-coll="${name}" data-i="${i}" data-k="${k}" aria-label="${esc(label)}"`;
    if (type === 'select') { const o = opts(); if (r[k] && !o.includes(String(r[k]))) o.unshift(String(r[k])); return `<select ${a}>${o.map(v => `<option ${String(r[k]) === v ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>`; }
    if (type === 'logo') return name === 'colleges' ? `<span style="--cc:${esc(r.hex || '#3a3530')}">${unitLogo('college:' + r.code, r.code || '?')}</span>` : unitLogo('unit:' + r.unit, r.unit || '?');
    if (type === 'combo') return `<input ${a} list="subjcodes" value="${esc(r[k])}" style="width:130px" autocomplete="off">`;
    return `<input ${a} type="${type || 'text'}" value="${esc(r[k])}"${type === 'number' ? ' step="0.5" min="0" style="width:84px"' : ''}>`;
  };
  return `<section class="panel" aria-labelledby="h-${name}"><div class="ph"><div><h3 id="h-${name}">${T.title}</h3>${T.note ? `<p class="muted small" style="margin:4px 0 0">${T.note}</p>` : ''}</div><button class="btn sm" data-act="addrow" data-coll="${name}">Add row</button></div>
  ${rows.length ? `<div class="scroll"><table class="t edit"><thead><tr>${T.cols.map(c => `<th>${c[1]}</th>`).join('')}<th><span class="muted">Remove</span></th></tr></thead><tbody>
  ${rows.map(([r, i]) => `<tr>${T.cols.map(c => `<td>${cell(r, i, c)}</td>`).join('')}<td><button class="btn quiet sm danger" data-act="delrow" data-coll="${name}" data-i="${i}" aria-label="Remove row">Remove</button></td></tr>`).join('')}
  </tbody></table></div>` : `<div class="empty">No rows yet.</div>`}${T.cols.some(c => c[2] === 'combo') ? `<datalist id="subjcodes">${S().subjects.map(s => `<option value="${esc(s.code)}">${esc(s.title)}</option>`).join('')}</datalist>` : ''}</section>`;
}
function viewTerm(sub) {
  const s = S(); const tabs = [['sections', 'Sections'], ['scenarios', 'Scenarios'], ['settings', 'Rules'], ['subjects', 'Subjects'], ['curriculum', 'Curriculum'], ['rooms', 'Rooms'], ['colleges', 'Colleges'], ['walks', 'Walking times'], ['providers', 'Providers'], ['print', 'Print'], ['data', 'Data']];
  const cur = tabs.some(t => t[0] === sub) ? sub : 'sections';
  let body = '';
  if (cur === 'settings') {
    body = `<section class="panel"><div class="ph"><h3>Rules PLATE follows</h3></div><div class="form">${Object.entries(s.settings).map(([k, v]) => `<label class="f">${esc(k)}<input data-setting="${esc(k)}" value="${esc(v)}"></label>`).join('')}</div></section>`;
  } else if (cur === 'print') { body = printPanel();
  } else if (cur === 'scenarios') { body = scenariosPanel();
  } else if (cur === 'data') {
    body = `<div class="grid">
      <section class="panel"><h3>Back up</h3><p class="sub" style="margin:0">Downloads everything in PLATE as one file. Keep a copy in Google Drive. Evaluation data stays encrypted inside it.</p><div><button class="btn main" data-act="backup">Download backup</button></div></section>
      <section class="panel"><h3>Restore</h3><p class="sub" style="margin:0">Replaces the data on this device with a backup file. You can undo this until you close PLATE.</p><div><label class="btn">Choose backup file<input type="file" accept=".json,application/json" data-act="restore" hidden></label></div></section>
      ${syncPanel()}
      <section class="panel"><h3>Start over from the intake sheet</h3><p class="sub" style="margin:0">Replaces everything with the data imported from the PLATE data intake sheet.</p><div><button class="btn danger" data-act="reset">Reset to intake data</button></div></section>
    </div>`;
  } else body = editTable(cur);
  const n = termOfferings().length;
  return `<div class="pagehead"><div><h1>Term</h1><p>${esc(term())} · ${n} classes to staff</p></div>
    <div class="row"><label class="f" style="flex-direction:row;align-items:center">Working term <select data-act="term">${s.terms.map(t => `<option ${t === term() ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label><button class="btn sm" data-act="addterm">Add term</button></div></div>
    ${termTrack()}
    <div class="seg" role="group" aria-label="Term setup" style="margin-bottom:16px">${tabs.map(([k, l]) => `<button aria-pressed="${k === cur}" data-go="#term/${k}">${l}</button>`).join('')}</div>${body}`;
}

// ---------- Loading ----------
// A load the faculty member has accepted is locked for the term: no classes can be added or taken off until it is unlocked.
const isLocked = fid => (S().loadLocks || []).some(x => x.term === term() && x.facultyId === fid);
const LOCK_ICON = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
function facRows() {
  return active().map(f => { const h = L.loadOf(S(), f.id, term()), lim = L.limits(S(), f); return { f, h, lim, need: lim.std - h, locked: isLocked(f.id) }; }).sort((a, b) => a.locked - b.locked || b.need - a.need || a.f.last.localeCompare(b.f.last));
}
function fixedClash(o, f) {
  if (!(o.kind === 'svc' && o.setting === 'Fixed')) return '';
  const mine = termOfferings().filter(x => x.facultyId === f.id).flatMap(x => (x.meetings || []).map(m => ({ ...m, o: x })));
  for (const m of fixedMeetings(o)) {
    const hit = mine.find(x => x.day === m.day && x.start < m.end && m.start < x.end);
    if (hit) return 'Clashes with ' + hit.o.code + ' ' + hit.o.label + ' on ' + L.DAYS[m.day];
    if (L.parseBlocks(f.unavailable).some(b => b.day === m.day && b.start < m.end && m.start < b.end)) return 'Unavailable on ' + L.DAYS[m.day];
    if (L.availDays(f) && !L.availDays(f).includes(m.day)) return 'Not available on ' + L.DAYS[m.day];
    if (m.end > L.limits(S(), f).latest) return 'Ends after ' + L.fmt(L.limits(S(), f).latest);
  }
  return '';
}
function timeLabel(o) {
  if (o.kind === 'own') return '';
  if (o.setting === 'Fixed') return `<span class="chip">Fixed</span> <span class="muted small">${esc(o.days)}, ${esc(o.start)} to ${esc(o.end)}</span>`;
  if (o.setting === 'Within') return `<span class="chip">Within</span> <span class="muted small">${esc(o.days || 'Any day')}, ${esc(o.start || '')} to ${esc(o.end || '')}</span>`;
  return `<span class="chip">Open</span> <span class="muted small">PLATE sets the time</span>`;
}
function viewLoading() {
  const rows = facRows();
  if (!rows.length) return `<div class="pagehead"><div><h1>Loading</h1></div></div><div class="empty">No faculty yet. <a href="#faculty">Add faculty members</a> first.</div>`;
  if (!ui.sel || !facOf(ui.sel)) ui.sel = rows[0].f.id;
  const open = termOfferings().filter(o => !o.facultyId && !o.handoff);
  const nextRow = ui.next && rows.find(r => r.f.id === ui.next);
  const head = `<div class="pagehead"><div><h1>Loading</h1><p>Pick a faculty member, then a subject, then its sections.</p></div>
    <div class="row"><div class="seg" role="group" aria-label="View"><button aria-pressed="${ui.view === 'faculty'}" data-act="lview" data-v="faculty">By faculty</button><button aria-pressed="${ui.view === 'left'}" data-act="lview" data-v="left">Leftovers ${open.length}</button><button aria-pressed="${ui.view === 'hire'}" data-act="lview" data-v="hire">Hiring needs</button></div></div></div>
    ${nextRow && ui.view === 'faculty' ? `<div class="note" role="status" style="margin-bottom:16px"><span><span class="sub">Assigned. </span>Next below standard: <b>${esc(fullName(nextRow.f))}</b><span class="muted">, ${nextRow.need} hrs short</span></span><button class="btn sm" data-act="pick" data-id="${nextRow.f.id}">Open ${esc(nextRow.f.first.split(' ')[0])}</button></div>` : ''}`;
  if (ui.view === 'left') return head + leftovers(open, rows);
  if (ui.view === 'hire') return head + hiringPanel();
  const cur = rows.find(r => r.f.id === ui.sel);
  const f = cur.f;
  const mine = termOfferings().filter(o => o.facultyId === f.id);
  const tickedHrs = ui.ticked.reduce((a, id) => a + hrs(S().offerings.find(o => o.id === id)), 0);
  const groups = {};
  for (const o of open) (groups[o.code] = groups[o.code] || []).push(o);
  const taught = taughtBefore(f.id), fields = fieldsOf(f);
  const q = (ui.lq || '').trim().toLowerCase();
  const tier = c => taught.has(c) ? 0 : f.quals.includes(c) || prefRank(f.id, c) ? 1 : fields.has((subj(c) || {}).discipline) ? 2 : 3;
  const codes = Object.keys(groups).filter(c => !ui.disc.length || ui.disc.includes((subj(c) || {}).discipline || 'Other'))
    .filter(c => !q || [c, (subj(c) || {}).title].concat(groups[c].flatMap(o => [o.label, o.college])).some(v => String(v || '').toLowerCase().includes(q)))
    .sort((x, y) => tier(x) - tier(y) || (prefRank(f.id, x) ? 0 : 1) - (prefRank(f.id, y) ? 0 : 1) || x.localeCompare(y));
  const TIERS = ['Taught before', 'Qualified', 'Same field', 'Other subjects'];
  const discs = [...new Set(open.map(o => (subj(o.code) || {}).discipline || 'Other'))].sort();
  const facList = rows.map(r => `<button class="fac${r.locked ? ' locked' : ''}" data-act="pick" data-drop="fac" data-id="${r.f.id}" aria-current="${r.f.id === f.id}">${avatar(r.f)}<span style="flex:1;min-width:0"><span class="row" style="justify-content:space-between;gap:8px;flex-wrap:nowrap"><b style="font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(fullName(r.f))}</b><span class="tab small sub" style="white-space:nowrap"><span data-cnt="fh-${r.f.id}">${r.h}</span> of ${r.lim.std}</span></span>${meter(r.h, r.lim, r.f)}<span class="small muted">${r.locked ? `<span class="lockd">${LOCK_ICON} Accepted</span>` : `${esc(r.f.status || 'Status not set')} · ${L.status(r.h, r.lim)}`}</span><span class="pv small"></span></span></button>`).join('');
  const mini = (() => { const field = [...fieldsOf(f)][0]; const [fg, bg] = PILL[field] || ['#d9cbb4', '#26221f']; const yrs = serviceYears(f); const des = S().designations.filter(d => d.facultyId === f.id && d.title);
    return `<div class="mprof"><a class="mpor" href="#faculty/${f.id}" style="background:${bg || '#26221f'};color:${fg}" aria-label="Open profile of ${esc(fullName(f))}">${f.photo ? `<img src="${f.photo}" alt="">` : `<span>${esc(initials(f))}</span>`}</a>
    <div class="mbody"><h2>${esc(fullName(f))}</h2><span class="sub">${esc([f.rank, f.status || 'Status not set'].filter(Boolean).join(' · '))}</span>${f.spec ? `<span class="small muted">${esc(f.spec)}</span>` : ''}
    <span class="small sub">${[yrs != null ? `${yrs} ${yrs === 1 ? 'year' : 'years'} of service` : '', `Standard ${cur.lim.std}, cap ${cur.lim.cap}`].filter(Boolean).join(' · ')}</span>${des.length ? `<span class="row" style="gap:6px">${des.map(d => `<span class="chipd">${esc(d.title)}${d.deload ? ` · ${d.deload} hrs off` : ''}</span>`).join('')}</span>` : ''}</div></div>`; })();
  const load = `${mini}
    <div class="row" style="justify-content:space-between;align-items:baseline"><span><span class="num heronum" data-cnt="load-${f.id}">${cur.h}</span> <span class="sub">of ${cur.lim.std} hrs</span></span><span>${L.status(cur.h, cur.lim)}</span></div>
    ${meter(cur.h, cur.lim, f)}<div class="small muted meterkey"><span><b class="k-std"></b>Standard load, ${cur.lim.std} hrs</span>${cur.lim.deload ? `<span><b class="k-dl"></b>Deloading, ${cur.lim.deload} hrs</span>` : ''}<span>Cap ${cur.lim.cap} hrs · bar runs to ${barScale(f, cur.lim)} hrs</span></div>
    ${mine.length ? `<table class="t"><tbody>${mine.map(o => `<tr data-flyto="${o.id}"><td style="width:1%">${pill(o.code)}</td><td>${(subj(o.code) || {}).title ? `<div class="ltitle">${esc(subj(o.code).title)}</div>` : ''}<div class="small sub">${dot(o.college)} ${esc(o.label)}</div></td><td class="n">${hrs(o)} hrs</td><td style="width:1%">${cur.locked ? '' : `<button class="btn quiet sm" data-act="unassign" data-id="${o.id}">Remove</button>`}</td></tr>`).join('')}</tbody></table>` : `<div class="empty">No classes yet this term.</div>`}
    ${cur.locked ? `<div class="lockbar">${LOCK_ICON}<span style="flex:1">Accepted by ${esc(f.first.split(' ')[0])}. Locked for ${esc(term())}.</span><button class="btn quiet sm" data-act="lockload" data-id="${f.id}">Unlock</button></div>` : ''}
    <div class="row"><a class="btn sm" href="#faculty/${f.id}">Open profile</a>${cur.locked ? '' : `<button class="btn sm" data-act="lockload" data-id="${f.id}" ${mine.length ? '' : 'disabled title="Assign classes first"'}>${LOCK_ICON} Lock as accepted</button>`}</div>`;
  const subjList = codes.length ? codes.map((code, i) => {
    const s = subj(code) || {}; const isOpen = ui.open === code; const list = groups[code];
    const head = i === 0 || tier(codes[i - 1]) !== tier(code) ? `<div class="tierh">${TIERS[tier(code)]}</div>` : '';
    return head + `<div><div class="subjrow"><button class="subj" data-act="opensubj" data-code="${esc(code)}" aria-expanded="${isOpen}">${pill(code)}<span style="flex:1" class="sub">${esc(s.title || '')}</span>${s.needsDetails ? '<span class="chip warn">Needs details</span>' : ''}${prefRank(f.id, code) ? `<span class="chip">${prefRank(f.id, code)} choice</span>` : ''}<span class="small muted">${list.length} open</span></button>${list.length > 1 ? `<button class="btn sm" data-act="distrib" data-code="${esc(code)}" title="Split these ${list.length} sections among qualified faculty">Distribute</button>` : ''}</div>
    ${isOpen ? `<div style="padding:6px 0 0 12px">${list.map(o => {
      const on = ui.ticked.includes(o.id); const after = cur.h + tickedHrs + (on ? 0 : hrs(o)); const clash = fixedClash(o, f);
      const blocked = !on && (after > cur.lim.cap || !!clash);
      const fit = clash ? `<span class="err">${esc(clash)}</span>` : after > cur.lim.cap ? `<span class="err">Load would be ${after} hrs, above the cap of ${cur.lim.cap}</span>` : `<span class="ok">${on ? 'Selected · ' : ''}Load becomes ${after} hrs · ${L.status(after, cur.lim)}</span>`;
      return `<button class="sec" draggable="true" data-drag="sec" data-act="tick" data-id="${o.id}" aria-pressed="${on}" aria-disabled="${blocked}"><span class="box" aria-hidden="true">${on ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#1a1206" stroke-width="3"><path d="M5 12l5 5 9-10"/></svg>' : ''}</span><span style="flex:1"><span class="row" style="gap:8px"><b>${esc(o.label)}</b>${dot(o.college)}<span class="small muted">${esc(o.college)}${o.program ? ' ' + esc(o.program) : ''} · ${o.students ? o.students + ' students' : 'class size not given'} · ${hrs(o)} hrs</span>${o.countTbc ? '<span class="chipd warn">Count to confirm</span>' : ''}${timeLabel(o)}</span><span class="small">${fit}</span></span></button>`;
    }).join('')}</div>` : ''}</div>`;
  }).join('') : `<div class="empty">${open.length ? 'No open sections match the search or the selected fields.' : 'Every class this term has a faculty member.'}</div>`;
  // Steps: 1 is current until you pick someone; then 1 and 2 show a tick and 3 is current.
  const st1 = ui.picked ? 'done' : 'now', st2 = ui.picked ? 'done' : '', st3 = ui.picked ? 'now' : '';
  const arrow = STEP_ARROW;
  return head + `<div class="cols stepcols">
    <section class="panel ${st1}" style="width:320px;flex:none"><div class="ph"><h3 class="steph">${stepN(1, st1)}Faculty</h3><span class="small muted">${rows.filter(r => r.locked).length} of ${rows.length} accepted</span></div><div style="display:flex;flex-direction:column;gap:2px;max-height:72vh;overflow:auto">${facList}</div></section>${arrow}
    <section class="panel lead ${st2}" style="flex:1"><div class="ph"><h3 class="steph">${stepN(2, st2)}Load</h3></div>${load}</section>${arrow}
    <section class="panel ${st3}" style="flex:1.3"><div class="ph"><h3 class="steph">${stepN(3, st3)}Subjects and sections</h3><span class="small muted">${open.length} open sections</span></div>
      <input type="search" class="lsearch" data-lsearch placeholder="Search code, title, section or college" value="${esc(ui.lq || '')}" aria-label="Search open subjects">
      <div class="row" style="gap:6px" role="group" aria-label="Filter by field"><button class="fchip" data-act="disc" data-v="" aria-pressed="${!ui.disc.length}">All</button>${discs.map(d => { const [fg] = PILL[d] || ['#d9cbb4']; return `<button class="fchip" data-act="disc" data-v="${esc(d)}" aria-pressed="${ui.disc.includes(d)}"><span class="dot" style="background:${fg}"></span>${esc(d)}</button>`; }).join('')}</div>
      <div class="subjscroll">${subjList}</div>
      <div class="row" style="justify-content:space-between;border-top:1px solid var(--line);padding-top:12px"><span class="small ${ui.ticked.length ? 'sub' : 'muted'}">${ui.ticked.length ? `${ui.ticked.length} ${ui.ticked.length === 1 ? 'section' : 'sections'}, ${tickedHrs} hrs · load becomes ${cur.h + tickedHrs} hrs` : 'Tick one or more sections above, then assign them'}</span>${cur.locked ? `<span class="small lockd">${LOCK_ICON} Load locked. Unlock it to add classes.</span>` : `<button class="btn ${ui.ticked.length ? 'main' : ''}" data-act="assign" aria-disabled="${!ui.ticked.length}">Assign to ${esc(f.first.split(' ')[0])}</button>`}</div>
    </section></div>`;
}
function handedPanel() {
  const ho = termOfferings().filter(o => o.handoff); if (!ho.length) return '';
  const g = {}; ho.forEach(o => { const k = o.handoff + '|' + o.code; (g[k] = g[k] || []).push(o); });
  return `<section class="panel" style="margin-top:16px"><div class="ph"><h3>Handed off</h3><a class="btn sm" href="#print/handoff">Print handoff slips</a></div><table class="t"><tbody>${Object.values(g).sort((a, b) => a[0].handoff.localeCompare(b[0].handoff) || a[0].code.localeCompare(b[0].code)).map(os => `<tr><td style="width:1%">${pill(os[0].code)}</td><td><b style="font-weight:500">${esc(os[0].handoff)}</b><div class="small muted">${os.length} ${os.length === 1 ? 'section' : 'sections'}: ${esc(os.map(o => o.label).join(', '))}</div></td><td style="width:1%"><button class="btn quiet sm" data-act="takeback" data-ids="${os.map(o => o.id).join(',')}">Take back</button></td></tr>`).join('')}</tbody></table></section>`;
}
function leftovers(open, rows) {
  if (!open.length) return `<div class="empty">Every class this term has a faculty member or was handed off.</div>${handedPanel()}`;
  const total = open.reduce((a, o) => a + hrs(o), 0);
  return `<section class="panel"><div class="ph"><h3>Leftovers</h3><span class="small muted">${open.length} sections, ${total} hrs still open</span></div><table class="t"><tbody>${open.sort((a, b) => a.code.localeCompare(b.code)).map(o => {
    const who = rows.filter(r => r.f.quals.includes(o.code) && r.h + hrs(o) <= r.lim.cap && !fixedClash(o, r.f));
    return `<tr><td style="width:1%">${pill(o.code)}</td><td><b style="font-weight:500">${esc(o.label)}</b><div class="small muted">${dot(o.college)} ${esc(o.college)} · ${hrs(o)} hrs</div></td><td class="small sub">${who.length ? 'Qualified with room: ' + who.slice(0, 5).map(r => esc(r.f.last) + ' (' + (r.h + hrs(o)) + ' hrs)').join(', ') : 'No qualified faculty member has room. Consider a new hire or an exception.'}</td><td style="width:1%;white-space:nowrap">${who.length ? `<button class="btn sm" data-act="pickfor" data-id="${who[0].f.id}" data-code="${esc(o.code)}">Open ${esc(who[0].f.first.split(' ')[0])}</button> ` : ''}<button class="btn quiet sm" data-act="handoff" data-code="${esc(o.code)}">Hand off</button></td></tr>`;
  }).join('')}</tbody></table></section>${handedPanel()}`;
}

// ---------- Schedule ----------
function viewSchedule() {
  const s = S(); const offs = termOfferings();
  const lenses = { faculty: active().map(f => [f.id, fullName(f)]), section: [...new Set(offs.map(o => L.sectionKey(o)))].map(k => [k, k.startsWith('own:') ? (s.sections.find(x => 'own:' + x.id === k) || {}).name || k : k.slice(4).replace(':', ' ')]).sort((a, b) => a[1].localeCompare(b[1])), room: s.rooms.map(r => [r.code, r.code]) };
  const opts = lenses[ui.lens];
  if (!opts.find(o => o[0] === ui.ent)) ui.ent = opts[0] ? opts[0][0] : null;
  const R = L.rules(s.settings);
  const match = o => ui.lens === 'faculty' ? o.facultyId === ui.ent : ui.lens === 'section' ? L.sectionKey(o) === ui.ent : false;
  const mts = L.allMeetings(s, term()).filter(m => ui.lens === 'room' ? m.room === ui.ent : match(m.o));
  const unplaced = offs.filter(o => (o.facultyId || o.handoff) && sessionsLeft(o).length);
  const mineUnplaced = ui.lens === 'room' ? [] : offs.filter(o => match(o) && (o.facultyId || o.handoff) && sessionsLeft(o).length);
  const noFac = ui.lens === 'section' ? offs.filter(o => match(o) && !o.facultyId && !o.handoff) : [];
  const days = 6; const start = R.first, end = SCHED_END, px = HOUR_PX; // Saturday shows so classes can be placed there by hand
  const y = t => (t - start) / 60 * px;
  const f = ui.lens === 'faculty' && facOf(ui.ent);
  const blocks = f ? L.parseBlocks(f.unavailable).concat(s.designations.filter(d => d.facultyId === f.id).flatMap(d => L.parseBlocks(d.office))) : [];
  const offDays = f && L.availDays(f) ? [0, 1, 2, 3, 4, 5].filter(d => !L.availDays(f).includes(d)) : [];
  const cons = f ? s.consult.filter(c => c.facultyId === f.id && c.term === term()) : [];
  const issues = []; const pr = L.printedSet(s, term()); const lk = o => L.isLocked(s, o, pr) ? ' locked' : '';
  const cols = Array.from({ length: days }, (_, d) => `<div class="col" data-day="${d}" style="height:${y(end)}px">
    ${R.lunchOpts.length ? (() => { const ls = Math.min(...R.lunchOpts.map(w => w.start)), le = Math.max(...R.lunchOpts.map(w => w.end)); return `<div class="lunchband" style="top:${y(ls)}px;height:${y(le) - y(ls)}px" title="Lunch hours: one stays free each day"></div>`; })() : ''}
    ${offDays.includes(d) ? `<div class="blk off dayoff" style="top:0;height:${y(end)}px">Not available</div>` : blocks.filter(b => b.day === d).map(b => `<div class="blk off" style="top:${y(Math.max(start, b.start))}px;height:${y(Math.min(end, b.end)) - y(Math.max(start, b.start))}px">Unavailable</div>`).join('')}
    ${cons.filter(c => c.day === d).map(c => `<div class="blk off consult k-${L.blockKind(c).toLowerCase()}" style="top:${y(c.start)}px;height:${y(c.end) - y(c.start) - 2}px" title="${esc(L.blockKind(c))} ${esc(L.fmt(c.start))} to ${esc(L.fmt(c.end))}">${esc(L.blockKind(c))}</div>`).join('')}
    ${mts.filter(m => m.day === d).map(m => {
      const iss = L.checkMeeting(s, m.o, m, m.i); iss.forEach(x => issues.push({ ...x, o: m.o, m }));
      const [fg] = PILL[(subj(m.o.code) || {}).discipline] || ['#d9cbb4'];
      if (m.o.kind === 'in') return `<button class="blk inc st-${(m.o.status || 'Waiting').toLowerCase()}${lk(m.o)}" data-flip="${m.o.id}:${m.i}" ${m.o.status === 'Confirmed' ? '' : `draggable="true" data-drag="m" data-i="${m.i}"`} data-act="editmeet" data-id="${m.o.id}" style="top:${y(m.start)}px;height:${y(m.end) - y(m.start) - 2}px" title="${esc(m.o.code + ', ' + m.o.provider + ', ' + (m.o.status || '') + ', ' + meetText(m))}"><b>${esc(m.o.code)}</b><span>${esc(m.o.provider)}</span><span>${esc(m.o.status === 'Confirmed' ? 'Confirmed' : 'Offered')}</span></button>`;
      const roomTxt = m.room || (m.o.handoff ? m.o.handoff + ' room' : m.o.kind === 'svc' ? m.o.college + ' room' : 'No room'), facTxt = facOf(m.o.facultyId) ? facOf(m.o.facultyId).last : m.o.handoff ? m.o.handoff : 'No faculty';
      const who = ui.lens === 'faculty' ? roomTxt : ui.lens === 'section' ? roomTxt + ' · ' + facTxt : facTxt;
      const fixed = m.o.kind === 'svc' && m.o.setting === 'Fixed';
      return `<button class="blk ${iss.some(x => x.level === 'error') ? 'bad' : ''}${lk(m.o)}" data-flip="${m.o.id}:${m.i}" ${fixed ? '' : `draggable="true" data-drag="m" data-i="${m.i}"`} data-act="editmeet" data-id="${m.o.id}" style="top:${y(m.start)}px;height:${y(m.end) - y(m.start) - 2}px;background:${fg}" title="${esc(m.o.code + ' ' + m.o.label + ', ' + meetText(m) + (fixed ? ', time set by ' + m.o.college : ', drag to move') + (lk(m.o) ? '. Locked: ' + L.lockReason(s, m.o, pr) : ''))}"><b>${esc(m.o.code)}${m.kind === 'lab' ? ' lab' : ''}</b><span>${esc(m.o.label)}</span><span>${esc(who)}</span></button>`;
    }).join('')}</div>`).join('');
  const times = []; for (let t = start; t < end; t += 60) times.push(`<span style="top:${y(t)}px">${L.fmt(t).replace(':00', '')}</span>`);
  const errs = issues.filter(x => x.level === 'error'), warns = issues.filter(x => x.level === 'warn');
  return `<div class="pagehead"><div><h1>Schedule</h1><p>${esc(term())} · ${unplaced.length ? unplaced.length + ' assigned classes still need times' : 'Every assigned class has times'}</p></div>
    <div class="row"><button class="btn main" data-act="generate">Generate schedule</button><button class="btn" data-act="blocks">Add research, extension and consultation</button><button class="btn quiet" data-act="clearsched">Clear times</button></div></div>
    <div class="row" style="margin-bottom:16px"><div class="seg" role="group" aria-label="Show schedule by">${[['faculty', 'Faculty'], ['section', 'Section'], ['room', 'Room']].map(([k, l]) => `<button aria-pressed="${ui.lens === k}" data-act="lens" data-v="${k}">${l}</button>`).join('')}</div>
    <select data-act="ent" aria-label="Choose which schedule to show">${opts.map(([v, l]) => `<option value="${esc(v)}" ${v === ui.ent ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
    <button class="btn sm" data-act="print">Print this schedule</button>${f ? `<a class="btn sm quiet" href="#print/${f.id}">Faculty program</a>` : ''}${ui.lens === 'section' ? `<button class="btn sm" data-act="propose">Propose times for other colleges</button>${String(ui.ent || '').startsWith('own:') ? `<a class="btn sm quiet" href="#print/section/${encodeURIComponent(ui.ent.slice(4))}">Proposed schedule</a>` : ''}<a class="btn sm quiet" href="#print/sections">All sections</a>` : ''}
    <span class="small muted" style="margin-left:auto"><span class="key ok-k"></span> Fits <span class="key warn-k"></span> Fits with a cost <span class="key err-k"></span> Clash, PLATE suggests a fix · shown while you drag a class</span></div>
    <div class="cols"><div style="flex:1;min-width:0"><div class="week" id="week" style="--days:${days};--hour:${px}px"><div class="hd"></div>${L.DAYS.slice(0, days).map(d => `<div class="hd">${d}</div>`).join('')}<div class="times" style="height:${y(end)}px">${times.join('')}</div>${cols}</div></div>
    <aside class="panel" style="width:340px;flex:none">
      ${mineUnplaced.length ? `<h3>Needs times</h3><p class="small muted" style="margin:0">Drag a session onto the week, or click it to set the time by hand.</p>${mineUnplaced.map(o => sessionsLeft(o).map((p, k) => `<button class="btn sm chipdrag" draggable="true" data-drag="new" data-id="${o.id}" data-k="${k}" data-act="editmeet" style="justify-content:flex-start">${esc(o.code)} ${esc(o.label)} · ${p.kind === 'lab' ? 'lab' : 'lecture'} ${p.mins / 60} hrs</button>`).join('')).join('')}` : ''}
      ${noFac.length ? `<p class="small muted" style="margin:0">${noFac.length} classes of this section have no faculty yet. Assign them on Loading first.</p>` : ''}
      ${ui.lens === 'section' ? (() => { const w = termIncoming().filter(o => L.sectionKey(o) === ui.ent && !(o.meetings || []).length); return w.length ? `<p class="small muted" style="margin:0">${w.length} incoming ${w.length === 1 ? 'class' : 'classes'} from other units still waiting: ${w.map(o => esc(o.code)).join(', ')}. Generate holds slots for them, or <a href="#servicing/incoming">set their times</a>.</p>` : ''; })() : ''}
      <h3>Checks</h3>
      ${errs.length || warns.length ? `<ul class="issues">${errs.concat(warns).map(x => `<li class="${x.level === 'error' ? 'err' : 'warn'}"><b>${esc(x.o.code)} ${esc(x.o.label)}</b>, ${esc(meetText(x.m))}: ${esc(x.text)}</li>`).join('')}</ul>` : `<p class="ok" data-pop="clear" style="margin:0">No clashes or rule problems in this view.</p>`}
      <p class="small muted" style="margin:0">Shaded band: lunch hours (${R.lunchOpts.map(w => L.fmt(w.start) + '–' + L.fmt(w.end)).join(' or ')}); one stays free each day. Red outline: a rule is broken. Drag a class to move it, or click it to edit days, times and room.</p></aside></div>
    ${printBox(doc(ui.lens === 'faculty' ? 'CLASS SCHEDULE' : ui.lens === 'section' ? 'SECTION SCHEDULE' : 'ROOM SCHEDULE', `<p style="text-align:center"><b>${esc((opts.find(o => o[0] === ui.ent) || [, ''])[1])}</b></p>
      ${printWeek(mts.map(m => m).concat(cons.map(c => ({ ...c, cons: true }))), ui.lens === 'faculty' ? 'room' : ui.lens === 'room' ? 'faculty' : 'both')}
      <p class="small">Printed ${new Date().toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric' })}</p>`))}`;
}
const SCHED_END = 18 * 60, HOUR_PX = 48;
// Sessions of a class that have no time yet, from its subject's lecture and lab hours.
function sessionsLeft(o) { return L.sessionsMissing(subj(o.code), o); }
// Drag a class on the week: every start time lights up as fits, fits with a cost, or blocked.
function startScheduleDrag(e, el) {
  const o = S().offerings.find(x => x.id === el.dataset.id); if (!o) return;
  let mins, kind, idx = -1, room = '';
  if (el.dataset.drag === 'm') { idx = +el.dataset.i; const m = o.meetings[idx]; mins = m.end - m.start; kind = m.kind; room = m.room; }
  else { const p = sessionsLeft(o)[+el.dataset.k || 0]; if (!p) return; mins = p.mins; kind = p.kind; }
  const map = L.slotMap(S(), o, mins, kind, idx, room);
  ui.drag = { o, idx, mins, kind, map };
  e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', o.id);
  const R = L.rules(S().settings); const y = t => (t - R.first) / 60 * HOUR_PX;
  document.querySelectorAll('#week .col').forEach(col => {
    const d = +col.dataset.day; const lay = document.createElement('div'); lay.className = 'slots';
    lay.innerHTML = map.filter(c => c.day === d).map(c => `<div class="slot lv-${c.level}" data-day="${d}" data-start="${c.start}" style="top:${y(c.start)}px;height:${HOUR_PX / 2}px" title="${esc(L.fmt(c.start) + (c.reason ? ': ' + c.reason : ''))}"></div>`).join('') + `<div class="ghost" hidden style="height:${mins / 60 * HOUR_PX - 2}px"></div>`;
    col.append(lay);
  });
  document.body.classList.add('dragging');
}
function endScheduleDrag() { document.querySelectorAll('#week .slots').forEach(x => x.remove()); document.body.classList.remove('dragging'); ui.drag = null; }
function scheduleDragOver(e) {
  const c = e.target.closest('.slot'); if (!c || !ui.drag) return;
  const hit = ui.drag.map.find(x => x.day === +c.dataset.day && x.start === +c.dataset.start);
  document.querySelectorAll('#week .ghost').forEach(g => g.hidden = true);
  if (!hit) { e.dataTransfer.dropEffect = 'none'; return; }
  e.preventDefault(); e.dataTransfer.dropEffect = 'move';
  const g = c.parentElement.querySelector('.ghost'); g.hidden = false; g.style.top = c.style.top; g.className = 'ghost lv-' + hit.level; g.textContent = L.fmt(hit.start) + (hit.level === 'error' ? ' · Clash: ' + hit.reason + '. Drop to see fixes' : hit.reason ? ' · ' + hit.reason : '');
}
function scheduleDrop(e) {
  const c = e.target.closest('.slot'); const d = ui.drag; if (!c || !d) return; e.preventDefault();
  const hit = d.map.find(x => x.day === +c.dataset.day && x.start === +c.dataset.start); if (!hit) return;
  const m = { kind: d.kind, day: hit.day, start: hit.start, end: hit.start + d.mins, room: hit.room || '' };
  const oid = d.o.id, idx = d.idx; endScheduleDrag();
  if (hit.level === 'error') return conflictDialog(oid, (d.o.meetings || []).filter((_, k) => k !== idx), m);
  update(s => { const o = s.offerings.find(x => x.id === oid); if (idx >= 0) o.meetings[idx] = m; else (o.meetings = o.meetings || []).push(m); }, 'Move class');
  toast(d.o.code + ' ' + d.o.label + ' set to ' + meetText(m) + (m.room ? ', ' + m.room : ''));
}
function meetingDialog(id) {
  const o = S().offerings.find(x => x.id === id); if (!o) return;
  const draft = JSON.parse(JSON.stringify(o.meetings || []));
  const rooms = S().rooms.map(r => r.code); let lockDraft = !!o.locked;
  const autoLock = (() => { const r = L.lockReason(S(), { ...o, locked: false }); return r; })();
  const draw = () => {
    const probe = { ...o, meetings: draft };
    const shadow = { ...S(), offerings: S().offerings.map(x => x.id === o.id ? probe : x) };
    dlg.innerHTML = `<form method="dialog" style="display:flex;flex-direction:column;gap:14px"><div class="row" style="justify-content:space-between"><div><h2>${esc(o.code)} · ${esc(o.label)}</h2><div class="sub small">${esc((subj(o.code) || {}).title || '')} · ${hrs(o)} contact hrs · ${esc(fullName(facOf(o.facultyId)) || 'No faculty')}${o.kind === 'svc' ? ' · ' + esc(o.college) + ', ' + esc(o.setting) : ''}</div></div></div>
      ${o.kind === 'svc' && o.setting !== 'Open' ? `<div class="note small">${o.setting === 'Fixed' ? 'The college set these times: ' : 'The college allows: '}${esc(o.days)}, ${esc(o.start)} to ${esc(o.end)}</div>` : ''}
      <table class="t"><thead><tr><th>Type</th><th>Day</th><th>Start</th><th>End</th><th>Room</th><th></th></tr></thead><tbody>${draft.map((m, i) => {
        const iss = L.checkMeeting(shadow, probe, m, i);
        return `<tr><td><select data-m="${i}" data-k="kind"><option value="lec" ${m.kind === 'lec' ? 'selected' : ''}>Lecture</option><option value="lab" ${m.kind === 'lab' ? 'selected' : ''}>Lab</option></select></td>
        <td><select data-m="${i}" data-k="day">${L.DAYS.map((d, j) => `<option value="${j}" ${j === m.day ? 'selected' : ''}>${d}</option>`).join('')}</select></td>
        <td><select data-m="${i}" data-k="start">${timeOpts(m.start)}</select></td><td><select data-m="${i}" data-k="end">${timeOpts(m.end, 450, 1200)}</select></td>
        <td>${o.kind === 'own' ? `<select data-m="${i}" data-k="room"><option value="">No room</option>${rooms.map(r => `<option ${r === m.room ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select>` : '<span class="muted small">Receiving college</span>'}</td>
        <td><button type="button" class="btn quiet sm danger" data-mdel="${i}">Remove</button></td></tr>${iss.length ? `<tr><td colspan="6"><ul class="issues">${iss.map(x => `<li class="${x.level === 'error' ? 'err' : 'warn'}">${esc(x.text)}</li>`).join('')}</ul>${iss.some(x => x.level === 'error' && CLASH_TXT.test(x.text)) ? `<button type="button" class="btn sm" data-mfix="${i}">Suggest a fix</button>` : ''}</td></tr>` : ''}`;
      }).join('')}</tbody></table>
      <div class="row"><button type="button" class="btn sm" data-madd>Add session</button><button type="button" class="btn sm quiet" data-mauto>Let PLATE place it</button>
      ${(+(subj(o.code) || {}).lec || 0) >= 2 ? `<button type="button" class="btn sm quiet" data-msplit>${L.isSplit(subj(o.code), o) ? 'Join lecture into one straight session' : `Split lecture into two ${(+(subj(o.code) || {}).lec) / 2}-hour sessions`}</button>` : ''}</div>
      <label class="row small lockrow"><input type="checkbox" data-mlock ${lockDraft || autoLock ? 'checked' : ''} ${autoLock ? 'disabled' : ''}> <span>Lock this class. Generate and suggested fixes leave it where it is.${autoLock ? ` <span class="muted">Locked automatically: ${esc(autoLock[0].toLowerCase() + autoLock.slice(1))}.</span>` : ''}</span></label>
      <div class="row" style="justify-content:flex-end"><button class="btn quiet" value="cancel">Cancel</button><button class="btn main" value="save">Save</button></div></form>`;
  };
  draw();
  dlg.onchange = e => { const t = e.target; if (t.dataset.mlock != null) { lockDraft = t.checked; return; } if (t.dataset.m == null) return; const m = draft[+t.dataset.m]; const k = t.dataset.k; m[k] = k === 'room' || k === 'kind' ? t.value : +t.value; if (k === 'start' && m.end <= m.start) m.end = m.start + 90; draw(); };
  dlg.onclick = e => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.mdel != null) { draft.splice(+t.dataset.mdel, 1); draw(); }
    if (t.dataset.mfix != null) { const k = +t.dataset.mfix; const m = draft[k]; const base = draft.filter((_, j) => j !== k); dlg.onchange = dlg.onclick = dlg.onclose = null; if (splitBefore == null) delete o.lecSplit; else o.lecSplit = splitBefore; dlg.close(); return conflictDialog(o.id, base, m); }
    if (t.dataset.madd != null) { draft.push({ kind: 'lec', day: 0, start: 420, end: 510, room: '' }); draw(); }
    if (t.dataset.msplit != null) {
      const lecH = +(subj(o.code) || {}).lec || 0; const lecs = draft.filter(m => m.kind === 'lec'); const first = lecs.sort((x, y) => x.day - y.day || x.start - y.start)[0];
      for (let i = draft.length - 1; i >= 0; i--) if (draft[i].kind === 'lec') draft.splice(i, 1);
      if (!L.isSplit(subj(o.code), o)) { o.lecSplit = true; if (first) { const half = lecH * 30; draft.unshift({ ...first, end: first.start + half });
        // put the second half at the same time on another day where it fits; if none, it waits under Needs times
        const probe = { ...o, meetings: draft }; const shadow = { ...S(), offerings: S().offerings.map(x => x.id === o.id ? probe : x) };
        for (const dd of [2, 1, 3, 4].map(k => (first.day + k) % 5)) { const other = { ...first, day: dd, end: first.start + half }; if (!L.checkMeeting(shadow, probe, other).some(x => x.level === 'error')) { draft.splice(1, 0, other); break; } } } }
      else { o.lecSplit = false; if (first) draft.unshift({ ...first, end: first.start + lecH * 60 }); }
      draw();
    }
    if (t.dataset.mauto != null) {
      const copy = JSON.parse(JSON.stringify(S())); const c = copy.offerings.find(x => x.id === o.id); c.meetings = [];
      const r = L.generate({ ...copy, offerings: copy.offerings.filter(x => x.id === o.id || (x.meetings || []).length) }, term());
      if (r.failed.length) toast('No time works for every rule. Place it by hand and check the warnings.'); else { draft.splice(0, draft.length, ...c.meetings); draw(); }
    }
  };
  const splitBefore = o.lecSplit;
  dlg.onclose = () => { const now = o.lecSplit; if (splitBefore == null) delete o.lecSplit; else o.lecSplit = splitBefore; if (dlg.returnValue === 'save') update(() => { o.meetings = draft; if (now == null) delete o.lecSplit; else o.lecSplit = now; if (lockDraft) o.locked = true; else delete o.locked; }, now !== splitBefore ? (now ? 'Split lecture' : 'Join lecture') : 'Change times'); dlg.onchange = dlg.onclick = dlg.onclose = null; };
  dlg.showModal();
}

// ---------- Faculty form: a Google Form faculty fill in, and an import that shows every change first ----------
// Question titles are shared by the form script and the import, so the response sheet's columns match.
const FQ = { last: 'Last name', first: 'First name', mi: 'Middle initial', post: 'Postnominals (for example MSc, PhD)', emp: 'Employee number', email: 'Work email',
  status: 'Employment status', rank: 'Academic rank', hired: 'Year hired', spec: 'Fields of specialization',
  quals: 'Subjects you are qualified to teach', c1: 'First choice of subject', c2: 'Second choice of subject', c3: 'Third choice of subject',
  unav: 'Times you cannot teach', days: 'Days you can teach (part-time faculty only)', heat: 'Avoid rooms that are hot in the afternoon', ground: 'Prefer ground-floor rooms',
  aff: 'Professional affiliations', ach: 'Research, extension, trainings and awards',
  town: 'Municipality or city', province: 'Province', sex: 'Sex assigned at birth', mobile: 'Mobile number',
  lic: 'Licenses and certifications', mem: 'Memberships in professional organizations and societies' };
// Older forms also asked qualified subjects, availability and a professional record; the import still reads those columns if present.
const FQ_DEG = ['Highest degree', 'Second degree', 'Third degree'];
const FQ_DF = { degree: 'degree title', major: 'major or specialization', school: 'school', year: 'year finished', thesis: 'thesis or dissertation title' };
const FQ_COLS = ['Morning (7:00 AM to 12:00 NN)', 'Afternoon (1:00 to 6:00 PM)'];
const RANKS = ['Instructor I', 'Instructor II', 'Instructor III', 'Assistant Professor I', 'Assistant Professor II', 'Assistant Professor III', 'Assistant Professor IV', 'Associate Professor I', 'Associate Professor II', 'Associate Professor III', 'Associate Professor IV', 'Associate Professor V', 'Professor I', 'Professor II', 'Professor III', 'Professor IV', 'Professor V', 'Professor VI', 'College Professor', 'University Professor', 'Lecturer', 'Not applicable'];
const subjOption = x => x.code + ' · ' + (x.title || '');
function facultyFormScript() {
  const subjects = S().subjects.slice().sort((a, b) => a.code.localeCompare(b.code)).map(subjOption);
  return `// Creates the PLATE faculty information form and its response sheet in your Google Drive.
// 1. Go to script.google.com, choose New project, delete what is there and paste all of this.
// 2. Choose Run (createPlateFacultyForm). Allow access when Google asks.
// 3. Open Execution log: it lists the link to send to faculty, the link to edit the form, and the response sheet.
function createPlateFacultyForm() {
  const Q = ${JSON.stringify(FQ)};
  const DEG = ${JSON.stringify(FQ_DEG)}, DF = ${JSON.stringify(FQ_DF)}, COLS = ${JSON.stringify(FQ_COLS)};
  const RANKS = ${JSON.stringify(RANKS)};
  const SUBJECTS = ${JSON.stringify(subjects)};
  const form = FormApp.create('Faculty information for loading and accreditation')
    .setDescription('Pampanga State University, College of Arts and Sciences. This form updates your faculty profile used for loading, schedules and accreditation records. It takes about ten minutes. You can edit your answers later with the link shown after you submit.')
    .setAllowResponseEdits(true).setProgressBar(true);
  const text = (t, req, help) => form.addTextItem().setTitle(t).setRequired(!!req).setHelpText(help || '');
  const para = (t, help) => form.addParagraphTextItem().setTitle(t).setHelpText(help || '');
  const page = (t, help) => form.addPageBreakItem().setTitle(t).setHelpText(help || '');

  form.addSectionHeaderItem().setTitle('Basic details');
  text(Q.last, true); text(Q.first, true); text(Q.mi); text(Q.post, false, 'Leave blank if none.');
  form.addMultipleChoiceItem().setTitle(Q.sex).setChoiceValues(['Female', 'Male']).setRequired(true);
  text(Q.emp, true); text(Q.email, false, 'Your university email address.');
  form.addTextItem().setTitle(Q.mobile).setRequired(true).setHelpText('For example 09171234567')
    .setValidation(FormApp.createTextValidation().requireTextMatchesPattern('(0|[+]63)9[0-9]{9}').setHelpText('Enter an 11-digit mobile number, for example 09171234567').build());
  form.addSectionHeaderItem().setTitle('Home address').setHelpText('Municipality or city and province only.');
  text(Q.town, true); text(Q.province, true);
  form.addMultipleChoiceItem().setTitle(Q.status).setChoiceValues(['Permanent', 'Temporary', 'COS', 'Part-time']).setRequired(true);
  form.addCheckboxItem().setTitle(Q.days).setChoiceValues(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']).setHelpText('Leave blank if you are not part-time.');
  form.addListItem().setTitle(Q.rank).setChoiceValues(RANKS).setRequired(true);
  form.addTextItem().setTitle(Q.hired).setHelpText('The year you started at the university, for example 2019.').setValidation(FormApp.createTextValidation().requireNumberBetween(1950, 2100).setHelpText('Enter a year, for example 2019').build());
  text(Q.spec, false, 'Separate with commas, for example: Ecology, Microbiology');

  page('Education', 'Start with your highest degree. Leave the second and third degree blank if they do not apply.');
  DEG.forEach((d, i) => {
    form.addSectionHeaderItem().setTitle(d);
    text(d + ': ' + DF.degree, i === 0, 'For example: MS Biology, BS Biology');
    text(d + ': ' + DF.major, false, 'Optional');
    text(d + ': ' + DF.school, i === 0);
    form.addTextItem().setTitle(d + ': ' + DF.year).setRequired(i === 0).setValidation(FormApp.createTextValidation().requireNumberBetween(1950, 2100).setHelpText('Enter a year, for example 2019').build());
    para(d + ': ' + DF.thesis, 'Optional');
  });

  page('Licenses and memberships', 'Leave blank if none.');
  para(Q.lic, 'One per line, in this form: License or certification | Year obtained. Example: Licensed Professional Teacher (LPT) | 2018');
  para(Q.mem, 'One per line, in this form: Organization or society | Role or membership | Year joined. Example: Philippine Society for Microbiology | Member | 2021');

  page('Teaching preferences', 'Your choices help the Program Chairperson plan the load. They are considered but cannot be guaranteed, since every section and schedule must still be covered.');
  [Q.c1, Q.c2, Q.c3].forEach(t => form.addListItem().setTitle(t).setChoiceValues(['No preference'].concat(SUBJECTS)).setHelpText(${JSON.stringify('For ' + term() + '.')}));

  const sheet = SpreadsheetApp.create('Faculty information responses (PLATE)');
  form.setDestination(FormApp.DestinationType.SPREADSHEET, sheet.getId());
  Logger.log('Send this link to faculty: ' + form.getPublishedUrl());
  Logger.log('Edit the form: ' + form.getEditUrl());
  Logger.log('Responses sheet: ' + sheet.getUrl());
}
`;
}
// Comma-separated values with quoted fields, as Google Sheets downloads them.
function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false; text = String(text).replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) { const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; } else cell += c; }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim()));
}
const normName = x => String(x || '').toLowerCase().replace(/[^a-z]/g, '');
function isoDate(v) { v = String(v || '').trim(); if (!v) return ''; let m;
  if ((m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  if ((m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/))) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  const t = Date.parse(v); return isNaN(t) ? v : new Date(t).toISOString().slice(0, 10); }
// Each response compared with PLATE: a list of changes per person, each one applied only if ticked.
function facultyChanges(rows) {
  const s = S(), T = term(); const head = rows[0].map(h => h.trim()); const col = t => head.indexOf(t);
  const val = (r, t) => { const i = col(t); return i < 0 ? '' : String(r[i] || '').trim(); };
  const byKey = new Map(); // latest response per person
  for (const r of rows.slice(1)) { const k = val(r, FQ.emp) || normName(val(r, FQ.last) + val(r, FQ.first)); if (k) byKey.set(k, r); }
  const codes = new Set(s.subjects.map(x => x.code)); const codeOf = v => { const c = String(v).split(' · ')[0].trim(); return codes.has(c) ? c : ''; };
  const out = [];
  for (const r of byKey.values()) {
    const g = k => val(r, FQ[k]);
    const emp = g('emp'), last = g('last'), first = g('first'); if (!last && !emp) continue;
    let f = (emp && s.faculty.find(x => String(x.emp || '').trim() === emp)) || s.faculty.find(x => normName(x.last) === normName(last) && normName(x.first) === normName(first));
    const how = !f ? 'new' : emp && String(f.emp || '').trim() === emp ? 'employee number' : 'name';
    const fid = f ? f.id : 'new-' + uid().slice(0, 6);
    const items = [];
    // details
    const det = { last, first, mi: g('mi'), post: g('post'), emp, email: g('email'), sex: g('sex'), mobile: g('mobile'), town: g('town'), province: g('province'), status: g('status'), rank: g('rank') === 'Not applicable' ? '' : g('rank'), hired: (g('hired').match(/(19|20)\d\d/) || [''])[0], spec: g('spec'), heat: g('heat'), ground: g('ground') };
    const un = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => { const v = val(r, FQ.unav + ' [' + d + ']'); const am = v.includes(FQ_COLS[0]), pm = v.includes(FQ_COLS[1]); return am && pm ? d : am ? d + ' before 12:00 PM' : pm ? d + ' after 12:00 PM' : ''; }).filter(Boolean).join('; ');
    if (head.some(h => h.startsWith(FQ.unav + ' ['))) det.unavailable = un;
    if (col(FQ.days) >= 0 && /part/i.test(det.status || (f && f.status) || '')) det.days = L.DAYS.filter(d => g('days').split(/,\s*/).includes(d)).join(', ');
    const labels = Object.fromEntries(FAC_FIELDS.map(([k, l]) => [k, l]));
    for (const [k, v] of Object.entries(det)) {
      if (k !== 'unavailable' && !v) continue; const old = f ? String(f[k] || '') : '';
      if (v === old) continue;
      items.push({ text: `${(labels[k] || k).replace(/ \(.*\)$/, '')}: ${f && old ? old + ' → ' : ''}${v || 'available all week'}`, apply: st => { st._f[fid][k] = v; } });
    }
    // qualified subjects (added, never removed)
    const qa = val(r, FQ.quals); // checkbox answers are joined with ", ", and titles can contain commas
    const quals = [...new Set(s.subjects.filter(x => qa.includes(subjOption(x))).map(x => x.code).concat(qa.split(', ').map(codeOf).filter(Boolean)))];
    const addQ = quals.filter(c => !(f && (f.quals || []).includes(c)));
    if (addQ.length) items.push({ text: `Adds qualified subjects: ${addQ.join(', ')}`, apply: st => { const x = st._f[fid]; x.quals = [...new Set((x.quals || []).concat(addQ))]; } });
    // preferences for this term
    const ch = ['c1', 'c2', 'c3'].map(k => codeOf(g(k)));
    const p0 = (f && L.prefOf(s, f.id, T)) || {};
    if (ch.some(Boolean) && ch.some((c, i) => c !== (p0['c' + (i + 1)] || ''))) items.push({ text: `Preferences for ${T}: ${ch.map((c, i) => `${i + 1}. ${c || 'none'}`).join(', ')}`, apply: st => { let p = st.preferences.find(x => x.facultyId === fid && x.term === T); if (!p) { p = { facultyId: fid, term: T }; st.preferences.push(p); } ch.forEach((c, i) => { p['c' + (i + 1)] = c; }); } });
    // degrees
    const edu = s.education.filter(e => f && e.facultyId === f.id);
    FQ_DEG.forEach(d => { const e = Object.fromEntries(Object.entries(FQ_DF).map(([k, t]) => [k, val(r, d + ': ' + t)])); if (!e.degree) return;
      const ex = edu.find(x => normName(x.degree) === normName(e.degree));
      if (!ex) items.push({ text: `Adds degree: ${[e.degree, e.major, e.school, e.year].filter(Boolean).join(', ')}${e.thesis ? '. Thesis: ' + e.thesis : ''}`, apply: st => { st.education.push({ id: uid(), facultyId: fid, ...e }); } });
      else { const diff = Object.keys(e).filter(k => e[k] && e[k] !== String(ex[k] || '')); if (diff.length) items.push({ text: `Updates ${ex.degree}: ${diff.map(k => FQ_DF[k] + ' ' + e[k]).join('; ')}`, apply: st => { const y = st.education.find(x => x.id === ex.id); diff.forEach(k => { y[k] = e[k]; }); } }); } });
    // affiliations and achievements, one per line
    const lines = t => val(r, t).split(/\r?\n/).map(x => x.trim()).filter(Boolean).map(x => x.split('|').map(y => y.trim()));
    const orgSeen = new Set();
    lines(FQ.mem).concat(lines(FQ.aff)).forEach(([org, role = '', since = '']) => { if (!org || orgSeen.has(normName(org)) || s.affiliations.some(x => f && x.facultyId === f.id && normName(x.org) === normName(org))) return; orgSeen.add(normName(org));
      items.push({ text: `Adds affiliation: ${[org, role, since].filter(Boolean).join(', ')}`, apply: st => { st.affiliations.push({ id: uid(), facultyId: fid, org, role, since }); } }); });
    lines(FQ.lic).forEach(([title, year = '']) => { if (!title || s.achievements.some(x => f && x.facultyId === f.id && normName(x.title) === normName(title))) return;
      items.push({ text: `Adds license or certification: ${title}${year ? ', ' + year : ''}`, apply: st => { st.achievements.push({ id: uid(), facultyId: fid, kind: 'License', title, date: year, detail: '' }); } }); });
    const KINDS = REC.achievements.fields[0][2];
    lines(FQ.ach).forEach(parts => { let [kind, title, date = '', detail = ''] = parts; if (parts.length === 1) { title = kind; kind = 'Other'; } if (!title) return;
      kind = KINDS.find(k => k.toLowerCase() === String(kind).toLowerCase()) || 'Other';
      if (s.achievements.some(x => f && x.facultyId === f.id && normName(x.title) === normName(title))) return;
      items.push({ text: `Adds ${kind.toLowerCase()}: ${title}${date ? ', ' + date : ''}`, apply: st => { st.achievements.push({ id: uid(), facultyId: fid, kind, title, date: isoDate(date) || date, detail }); } }); });
    out.push({ fid, isNew: !f, how, name: [last, first].filter(Boolean).join(', ') || emp, items });
  }
  return out;
}
function facultyFormDialog() {
  dlg.innerHTML = `<form method="dialog" style="display:flex;flex-direction:column;gap:16px;max-width:640px"><div><h2>Faculty form</h2><p class="sub small" style="margin:4px 0 0">Faculty fill in a Google Form. You download the answers and PLATE shows every change before anything is saved.</p></div>
    <section class="panel"><h3>1. Create the form (once)</h3><ol class="small steps"><li>Copy the script below. It already lists your ${S().subjects.length} subjects.</li><li>Go to <b>script.google.com</b>, choose <b>New project</b>, delete what is there and paste.</li><li>Choose <b>Run</b> and allow access. The <b>Execution log</b> shows the link to send to faculty and the response sheet.</li></ol>
      <div class="row"><button type="button" class="btn" data-ff="copy">Copy script</button><span class="small muted" data-ff="copied"></span></div></section>
    <section class="panel"><h3>2. Import the answers</h3><ol class="small steps"><li>Open the response sheet, then <b>File → Download → Comma-separated values (.csv)</b>.</li><li>Choose that file here. You review each change before it is saved.</li></ol>
      <label class="btn" style="align-self:flex-start">Choose CSV file<input type="file" accept=".csv,text/csv" data-ff="file" hidden></label><span class="small err" data-ff="err"></span></section>
    <div class="row" style="justify-content:flex-end"><button class="btn quiet" value="cancel">Close</button></div></form>`;
  dlg.onclick = async e => { const b = e.target.closest('[data-ff=copy]'); if (!b) return; const txt = facultyFormScript();
    try { await navigator.clipboard.writeText(txt); dlg.querySelector('[data-ff=copied]').textContent = 'Copied. Paste it into a new Apps Script project.'; }
    catch { const ta = document.createElement('textarea'); ta.value = txt; ta.style.cssText = 'width:100%;height:160px'; b.closest('section').append(ta); ta.select(); dlg.querySelector('[data-ff=copied]').textContent = 'Select all of the text below and copy it.'; } };
  dlg.onchange = async e => { const t = e.target; if (t.dataset.ff !== 'file' || !t.files[0]) return;
    const rows = parseCsv(await t.files[0].text()); const err = dlg.querySelector('[data-ff=err]');
    if (rows.length < 2 || !rows[0].some(h => h.trim() === FQ.last)) { err.textContent = 'This file does not look like the faculty form responses. Download the response sheet as CSV and try again.'; return; }
    const people = facultyChanges(rows); dlg.onclick = dlg.onchange = dlg.onclose = null; dlg.close(); importReview(people); };
  dlg.onclose = () => { dlg.onclick = dlg.onchange = dlg.onclose = null; };
  dlg.returnValue = ''; dlg.showModal();
}
function importReview(people) {
  const withChanges = people.filter(p => p.items.length), same = people.length - withChanges.length;
  dlg.innerHTML = `<form method="dialog" style="display:flex;flex-direction:column;gap:14px;max-width:720px"><div><h2>Review ${people[0] && people[0].kind === 'student' ? 'student' : 'faculty'} answers</h2><p class="sub small" style="margin:4px 0 0">${people.length} ${people.length === 1 ? 'response' : 'responses'}. ${withChanges.length ? 'Untick anything you do not want to save.' : 'Nothing to change.'}${same ? ` ${same} already ${same === 1 ? 'matches' : 'match'} PLATE.` : ''}</p></div>
    ${withChanges.map((p, pi) => `<section class="panel imp"><div class="ph"><h3>${esc(p.name)}</h3><span class="small ${p.isNew ? 'warn' : 'muted'}">${p.isNew ? `Not in PLATE yet: adds a new ${p.kind === 'student' ? 'student' : 'faculty member'}` : 'Matched by ' + p.how}</span></div>
      ${p.items.map((it, ii) => `<label class="row small impline"><input type="checkbox" data-imp="${pi}.${ii}" checked><span>${esc(it.text)}</span></label>`).join('')}</section>`).join('')}
    <div class="row" style="justify-content:flex-end"><button class="btn quiet" value="cancel">Cancel</button>${withChanges.length ? '<button class="btn main" value="save">Save ticked changes</button>' : ''}</div></form>`;
  dlg.onclose = () => { if (dlg.open) return; const ticked = [...dlg.querySelectorAll('[data-imp]:checked')].map(x => x.dataset.imp.split('.').map(Number)); dlg.onclose = null;
    if (dlg.returnValue !== 'save' || !ticked.length) return;
    let n = 0; const added = [];
    update(st => { st._f = {}; st.faculty.forEach(f => { st._f[f.id] = f; });
      for (const [pi, ii] of ticked) { const p = withChanges[pi];
        if (p.isNew && p.kind !== 'student' && !st._f[p.fid]) { const nf = { id: p.fid, emp: '', sex: '', mobile: '', town: '', province: '', last: '', first: '', mi: '', post: '', status: '', rank: '', email: '', hired: '', spec: '', quals: [], latestEnd: '', heat: '', ground: '', unavailable: '', active: 'Yes', photo: '' }; st.faculty.push(nf); st._f[p.fid] = nf; added.push(p.name); }
        p.items[ii].apply(st); n++; }
      delete st._f; }, withChanges[0].kind === 'student' ? 'Import student form' : 'Import faculty form');
    const newSt = new Set(ticked.map(([pi]) => withChanges[pi]).filter(p => p.isNew && p.kind === 'student').map(p => p.name)).size;
    toast(`Saved ${n} ${n === 1 ? 'change' : 'changes'}${added.length ? `, including ${added.length} new faculty ${added.length === 1 ? 'member' : 'members'}` : ''}${newSt ? `, including ${newSt} new ${newSt === 1 ? 'student' : 'students'}` : ''}.`); };
  dlg.returnValue = ''; dlg.showModal();
}

// ---------- Term progress: the main element of the Term page ----------
function termTrack() {
  const { steps, done, firstOpen } = readinessData();
  const nd = steps.filter((st, i) => done(st, i)).length;
  const NEXT = [st => ['Add this term\'s sections and servicing requests', '#term/sections', 'Open Sections'],
    ([, n, of]) => [`${of - n} ${of - n === 1 ? 'class still needs' : 'classes still need'} a faculty member`, '#loading', 'Go to Loading'],
    ([, n, of]) => [`${of - n} staffed ${of - n === 1 ? 'class still needs' : 'classes still need'} times`, '#schedule', 'Go to Schedule'],
    ([, n]) => [`${n} ${n === 1 ? 'clash or rule problem' : 'clashes or rule problems'} to fix`, '#schedule', 'Go to Schedule'],
    ([, n, of]) => [`${of - n} incoming ${of - n === 1 ? 'class' : 'classes'} not yet confirmed by the other unit`, '#servicing/incoming', 'Go to Servicing'],
    ([, n, of]) => [`${of - n} faculty ${of - n === 1 ? 'program' : 'programs'} to print`, '#faculty', 'Go to Faculty'],
    ([, n, of]) => [`${of - n} printed ${of - n === 1 ? 'program' : 'programs'} to have signed`, '#faculty', 'Go to Faculty']];
  const [txt, href, btn] = firstOpen < 0 ? ['Every step is complete. The term is ready.', '#print/all', 'Print all programs'] : NEXT[firstOpen](steps[firstOpen]);
  const fillTo = firstOpen < 0 ? 100 : firstOpen / (steps.length - 1) * 100;
  return `<section class="panel lead track" aria-label="Term progress"><div class="ph"><h3>Term progress</h3><span class="small muted"><span data-cnt="track-n">${nd}</span> of ${steps.length} steps complete</span></div>
    <div class="tnodes"><div class="tline" data-mk="track"><i style="width:${fillTo}%"></i></div>
    ${steps.map((st, i) => { const ok = done(st, i), now = i === firstOpen; const [name, n, of] = st;
      return `<a class="tnode ${ok ? 'done' : now ? 'now' : ''}" href="${st[3]}"><span class="tdot" data-step="t${i}">${ok ? STEP_TICK : i + 1}</span><b>${esc(name)}</b><span class="small muted">${i === 3 ? (n ? n + ' left' : ok ? 'None' : '—') : of == null ? n : n + ' of ' + of}</span></a>`; }).join('')}</div>
    <div class="tnext"><span><span class="muted">${firstOpen < 0 ? 'Done' : 'Next'}</span> ${esc(txt)}</span><a class="btn main" href="${href}">${btn}</a></div></section>`;
}
// Progress ring for small summaries (servicing colleges).
function ring(n, of, key) {
  const r = 22, c = 2 * Math.PI * r, k = of ? n / of : 0;
  return `<svg class="ring" width="56" height="56" viewBox="0 0 56 56" aria-hidden="true"><circle cx="28" cy="28" r="${r}" fill="none" stroke="var(--s3)" stroke-width="6"/><circle class="ringv${k >= 1 ? ' full' : ''}" data-ring="${esc(key)}" cx="28" cy="28" r="${r}" fill="none" stroke-width="6" stroke-linecap="round" transform="rotate(-90 28 28)" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - k)}"/></svg>`;
}
// ---------- Motion: quick, once, and only in answer to something that changed ----------
const EASE = 'cubic-bezier(.2,.7,.2,1)';
const motionOn = () => !matchMedia('(prefers-reduced-motion: reduce)').matches;
const nthKey = (map, k) => { let i = 0; while (map.has(k + '#' + i)) i++; return k + '#' + i; };
function motionSnap() {
  const snap = { meters: new Map(), counts: new Map(), flips: new Map(), done: new Set(), pops: new Set(), rings: new Map() };
  app.querySelectorAll('[data-mk]').forEach(el => { const i = el.matches('i') ? el : el.querySelector(':scope > i'); if (i) snap.meters.set(nthKey(snap.meters, el.dataset.mk), i.style.width || i.style.flex); });
  app.querySelectorAll('[data-cnt]').forEach(el => snap.counts.set(el.dataset.cnt, parseFloat(el.textContent)));
  app.querySelectorAll('[data-flip]').forEach(el => snap.flips.set(el.dataset.flip, el.getBoundingClientRect()));
  document.querySelectorAll('#app [data-step], #ready [data-step]').forEach(el => { if (el.closest('.done') || el.classList.contains('done')) snap.done.add(el.dataset.step); });
  app.querySelectorAll('[data-pop]').forEach(el => snap.pops.add(el.dataset.pop));
  app.querySelectorAll('[data-ring]').forEach(el => snap.rings.set(el.dataset.ring, el.getAttribute('stroke-dashoffset')));
  snap.segs = new Map(); app.querySelectorAll('.seg').forEach((sg, i) => { const b = sg.querySelector('[aria-pressed="true"]'); if (b) snap.segs.set((sg.getAttribute('aria-label') || '') + '#' + i, { x: b.offsetLeft, w: b.offsetWidth }); });
  return snap;
}
function countTo(el, from, to, ms = 520, delay = 0) {
  if (!isFinite(from) || !isFinite(to) || from === to) return;
  const dec = String(to).includes('.') ? 1 : 0; el.textContent = from.toFixed(dec);
  const t0 = performance.now() + delay;
  const f = t => { const k = Math.max(0, Math.min(1, (t - t0) / ms)); el.textContent = (from + (to - from) * (1 - Math.pow(1 - k, 3))).toFixed(dec); if (k < 1) requestAnimationFrame(f); };
  requestAnimationFrame(f);
}
let flyQueue = null;
function flyPrep(els) { flyQueue = els.filter(Boolean).map(el => ({ key: el.dataset.id, rect: el.getBoundingClientRect(), html: el.outerHTML })); }
function segThumbs(snap, keep) {
  app.querySelectorAll('.seg').forEach((sg, i) => { const b = sg.querySelector('[aria-pressed="true"]'); if (!b) return;
    const th = document.createElement('span'); th.className = 'segthumb'; th.style.width = b.offsetWidth + 'px'; th.style.transform = `translateX(${b.offsetLeft - 3}px)`;
    sg.prepend(th); sg.classList.add('has-thumb');
    const old = keep && snap.segs && snap.segs.get((sg.getAttribute('aria-label') || '') + '#' + i);
    if (old && motionOn() && (old.x !== b.offsetLeft || old.w !== b.offsetWidth)) th.animate([{ transform: `translateX(${old.x - 3}px)`, width: old.w + 'px' }, { transform: `translateX(${b.offsetLeft - 3}px)`, width: b.offsetWidth + 'px' }], { duration: 320, easing: EASE }); });
}
function motionRun(snap, keep) {
  segThumbs(snap, keep);
  const stagger = ui.stagger; ui.stagger = false;
  if (!motionOn()) { flyQueue = null; return; }
  if (!keep) { // a new page: content rises in (unless the page transition already moves it), bars fill and figures count up
    if (!ui.vt) [...app.children].forEach((el, i) => el.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 340, delay: Math.min(i, 5) * 60, easing: EASE, fill: 'backwards' }));
    if (!ui.vt) app.querySelectorAll('.gcard').forEach((el, i) => el.animate([{ opacity: 0, transform: 'translateY(12px) scale(.98)' }, { opacity: 1, transform: 'none' }], { duration: 380, delay: 120 + Math.min(i, 24) * 35, easing: EASE, fill: 'backwards' }));
    app.querySelectorAll('[data-mk]').forEach((el, i) => { const b = el.matches('i') ? el : el.querySelector(':scope > i'); if (b && b.style.width) b.animate([{ width: '0%' }, { width: b.style.width }], { duration: 700, delay: 150 + Math.min(i, 20) * 25, easing: EASE, fill: 'backwards' }); });
    app.querySelectorAll('.lead [data-cnt]').forEach(el => countTo(el, 0, parseFloat(el.textContent), 700, 150));
    app.querySelectorAll('[data-ring]').forEach(el => { const c = el.getAttribute('stroke-dasharray'); el.animate([{ strokeDashoffset: c }, { strokeDashoffset: el.getAttribute('stroke-dashoffset') }], { duration: 800, delay: 200, easing: EASE, fill: 'backwards' }); });
    return;
  }
  // the same page changed: bars and rings move to their new value, numbers count, blocks slide or settle
  const seen = new Map(); let mi = 0;
  app.querySelectorAll('[data-mk]').forEach(el => { const b = el.matches('i') ? el : el.querySelector(':scope > i'); if (!b) return; const k = nthKey(seen, el.dataset.mk); seen.set(k, 1);
    const w0 = snap.meters.get(k), w1 = b.style.width; if (w0 && w1 && w0 !== w1) { b.animate([{ width: w0 }, { width: w1 }], { duration: 560, delay: stagger ? mi++ * 110 : 0, easing: EASE, fill: 'backwards' }); } });
  let ci = 0;
  app.querySelectorAll('[data-cnt]').forEach(el => { const v0 = snap.counts.get(el.dataset.cnt), v1 = parseFloat(el.textContent); if (v0 != null && v0 !== v1) { countTo(el, v0, v1, 520, stagger ? ci++ * 110 : 0); el.animate([{ color: 'var(--amber)' }, { color: 'inherit' }], { duration: 900, delay: stagger ? (ci - 1) * 110 : 0 }); } });
  app.querySelectorAll('[data-ring]').forEach(el => { const o0 = snap.rings.get(el.dataset.ring), o1 = el.getAttribute('stroke-dashoffset'); if (o0 && o0 !== o1) el.animate([{ strokeDashoffset: o0 }, { strokeDashoffset: o1 }], { duration: 600, easing: EASE }); });
  if (snap.flips.size) app.querySelectorAll('[data-flip]').forEach(el => { const r0 = snap.flips.get(el.dataset.flip), r1 = el.getBoundingClientRect();
    if (!r0) el.animate([{ transform: 'scale(.94)', opacity: 0.35 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: EASE });
    else if (Math.abs(r0.left - r1.left) > 1 || Math.abs(r0.top - r1.top) > 1) el.animate([{ transform: `translate(${r0.left - r1.left}px,${r0.top - r1.top}px)` }, { transform: 'none' }], { duration: 420, easing: EASE }); });
  document.querySelectorAll('#app [data-step], #ready [data-step]').forEach(el => { const isDone = el.closest('.done') || el.classList.contains('done'); if (!isDone || snap.done.has(el.dataset.step)) return;
    el.animate([{ transform: 'scale(.6)' }, { transform: 'scale(1.18)' }, { transform: 'none' }], { duration: 420, easing: EASE });
    const path = el.querySelector('path'); if (path) path.animate([{ strokeDasharray: 24, strokeDashoffset: 24 }, { strokeDasharray: 24, strokeDashoffset: 0 }], { duration: 380, delay: 120, easing: EASE, fill: 'backwards' }); });
  app.querySelectorAll('[data-pop]').forEach(el => { if (!snap.pops.has(el.dataset.pop)) el.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: EASE }); });
  if (flyQueue) { const q = flyQueue; flyQueue = null;
    q.forEach((f, i) => { const to = app.querySelector(`[data-flyto="${CSS.escape(f.key)}"]`); if (!to) return; const r1 = to.getBoundingClientRect();
      const g = document.createElement('div'); g.className = 'flyghost'; g.innerHTML = f.html; Object.assign(g.style, { left: f.rect.left + 'px', top: f.rect.top + 'px', width: f.rect.width + 'px', height: f.rect.height + 'px' }); document.body.append(g);
      to.animate([{ opacity: 0 }, { opacity: 0, offset: 0.7 }, { opacity: 1 }], { duration: 620 + i * 90, easing: EASE });
      const mv = `translate(${r1.left - f.rect.left}px,${r1.top - f.rect.top}px) scale(${r1.width / f.rect.width},${r1.height / f.rect.height})`;
      g.animate([{ transform: 'none', opacity: 1 }, { transform: mv, opacity: 1, offset: 0.8 }, { transform: mv, opacity: 0 }], { duration: 620, delay: i * 90, easing: EASE, fill: 'both' }).onfinish = () => g.remove(); }); }
}

// ---------- Student form: irregular students tell PLATE their situation; the import shows every change first ----------
const SQ = { id: 'Student number', last: 'Last name', first: 'First name', mi: 'Middle initial', email: 'School email', mobile: 'Mobile number',
  program: 'Program', level: 'Current year level', curYear: 'Curriculum year', type: 'Which best describes you this term?',
  prevProgram: 'If you shifted: your previous program', prevSchool: 'If you transferred: your previous school', lastTerm: 'If you are returning: the last term you were enrolled',
  retake: 'Subjects you need to take again', notes: 'Anything else the Program Chairperson should know' };
const SQ_TYPES = [['Shiftee', 'Shiftee: I moved from another program'], ['Returnee', 'Returnee: I am coming back after a leave or a break'], ['Transferee', 'Transferee: I came from another school'], ['Retaking a subject', 'Retaking a subject: same program and school, but I need to take a subject again']];
function studentFormScript() {
  const s = S(); const programs = [...new Set(s.curriculum.map(c => c.program))]; const years = [...new Set(s.curriculum.map(c => c.year))].sort();
  const subj = Object.fromEntries(s.subjects.map(x => [x.code, x])); const codes = [...new Set(s.curriculum.map(c => c.code))].sort();
  const options = codes.map(c => subj[c] ? subjOption(subj[c]) : c);
  return `// Creates the PLATE irregular student form and its response sheet in your Google Drive.
// 1. Go to script.google.com, choose New project, delete what is there and paste all of this.
// 2. Choose Run (createPlateStudentForm). Allow access when Google asks.
// 3. Open Execution log: it lists the link to send to students, the link to edit the form, and the response sheet.
function createPlateStudentForm() {
  const Q = ${JSON.stringify(SQ)};
  const TYPES = ${JSON.stringify(SQ_TYPES.map(t => t[1]))};
  const PROGRAMS = ${JSON.stringify(programs)}, YEARS = ${JSON.stringify(years)}, SUBJECTS = ${JSON.stringify(options)};
  const form = FormApp.create('Irregular student information')
    .setDescription('Pampanga State University, College of Arts and Sciences. Fill this in if you are a shiftee, a returnee, a transferee, or retaking a subject, so your Program Chairperson can plan your subjects for the term. It takes about five minutes. You can edit your answers later with the link shown after you submit.')
    .setAllowResponseEdits(true).setProgressBar(true);
  const text = (t, req, help) => form.addTextItem().setTitle(t).setRequired(!!req).setHelpText(help || '');
  const page = (t, help) => form.addPageBreakItem().setTitle(t).setHelpText(help || '');

  form.addSectionHeaderItem().setTitle('About you');
  text(Q.id, true, 'As printed on your registration form.');
  text(Q.last, true); text(Q.first, true); text(Q.mi);
  text(Q.email, false, 'Your university email address.');
  form.addTextItem().setTitle(Q.mobile).setHelpText('Optional. For example 09171234567')
    .setValidation(FormApp.createTextValidation().requireTextMatchesPattern('(0|[+]63)9[0-9]{9}').setHelpText('Enter an 11-digit mobile number, for example 09171234567').build());
  form.addListItem().setTitle(Q.program).setChoiceValues(PROGRAMS).setRequired(true);
  form.addMultipleChoiceItem().setTitle(Q.level).setChoiceValues(['1', '2', '3', '4', '5']).setRequired(true);
  form.addListItem().setTitle(Q.curYear).setChoiceValues(YEARS.concat(['Not sure'])).setHelpText('The year of the curriculum you follow. Choose Not sure if you do not know.');

  page('Your situation');
  form.addMultipleChoiceItem().setTitle(Q.type).setChoiceValues(TYPES).setRequired(true);
  text(Q.prevProgram, false, 'Answer only if you shifted.');
  text(Q.prevSchool, false, 'Answer only if you transferred.');
  text(Q.lastTerm, false, 'Answer only if you are returning. For example: 1st semester 2024-2025');

  page('Subjects', 'Tick any subject you did not pass, dropped, or have an incomplete grade in. Leave blank if none.');
  form.addCheckboxItem().setTitle(Q.retake).setChoiceValues(SUBJECTS);
  form.addParagraphTextItem().setTitle(Q.notes).setHelpText('Optional.');

  const sheet = SpreadsheetApp.create('Irregular student responses (PLATE)');
  form.setDestination(FormApp.DestinationType.SPREADSHEET, sheet.getId());
  Logger.log('Send this link to students: ' + form.getPublishedUrl());
  Logger.log('Edit the form: ' + form.getEditUrl());
  Logger.log('Responses sheet: ' + sheet.getUrl());
}
`;
}
function studentChanges(rows) {
  const s = S(); const head = rows[0].map(h => h.trim()); const col = t => head.indexOf(t);
  const val = (r, t) => { const i = col(t); return i < 0 ? '' : String(r[i] || '').trim(); };
  const byId = new Map(); for (const r of rows.slice(1)) { const k = val(r, SQ.id); if (k) byId.set(k.toUpperCase(), r); }
  const subj = s.subjects; const codes = new Set(s.curriculum.map(c => c.code).concat(subj.map(x => x.code)));
  const out = [];
  for (const r of byId.values()) {
    const g = k => val(r, SQ[k]); const id = g('id');
    const st0 = s.students.find(x => String(x.id).trim().toUpperCase() === id.toUpperCase());
    const sid = st0 ? st0.id : id;
    const ensure = st => { let x = st.students.find(y => y.id === sid); if (!x) { x = { id: sid, last: '', first: '', program: 'BS Biology', curYear: '', level: '', type: 'Irregular', status: 'Active' }; st.students.push(x); } return x; };
    const typeAns = g('type'); const type = (SQ_TYPES.find(t => t[1] === typeAns) || SQ_TYPES.find(t => typeAns.startsWith(t[0])) || [''])[0];
    const det = { last: g('last'), first: g('first'), mi: g('mi'), email: g('email'), mobile: g('mobile'), program: g('program'), level: g('level'), curYear: g('curYear') === 'Not sure' ? '' : g('curYear'), type, prevProgram: g('prevProgram'), prevSchool: g('prevSchool'), lastTerm: g('lastTerm'), notes: g('notes') };
    const LBL = { last: 'Last name', first: 'First name', mi: 'Middle initial', email: 'School email', mobile: 'Mobile number', program: 'Program', level: 'Year level', curYear: 'Curriculum', type: 'Type', prevProgram: 'Previous program', prevSchool: 'Previous school', lastTerm: 'Last term enrolled', notes: 'Note' };
    const items = [];
    for (const [k, v] of Object.entries(det)) { if (!v) continue; const old = st0 ? String(st0[k] || '') : ''; if (v === old) continue;
      items.push({ text: `${LBL[k]}: ${st0 && old ? old + ' → ' : ''}${v}`, apply: st => { ensure(st)[k] = v; } }); }
    // subjects to take again: marked To retake unless already passed or credited
    const ra = val(r, SQ.retake);
    const retake = [...new Set(subj.filter(x => ra.includes(subjOption(x))).map(x => x.code).concat(ra.split(', ').map(x => x.split(' · ')[0].trim()).filter(c => codes.has(c))))];
    const rec = c => s.records.find(x => x.studentId === sid && x.code === c);
    const marks = retake.filter(c => { const x = rec(c); return !x || !['Passed', 'Credited', 'To retake'].includes(x.result); });
    const skipped = retake.filter(c => { const x = rec(c); return x && ['Passed', 'Credited'].includes(x.result); });
    if (marks.length) items.push({ text: `Marks to retake: ${marks.join(', ')}`, apply: st => { ensure(st); marks.forEach(c => { st.records = st.records.filter(x => !(x.studentId === sid && x.code === c)); st.records.push({ studentId: sid, code: c, result: 'To retake', term: st.term }); }); } });
    if (skipped.length) items.push({ text: `Listed to retake but already recorded as passed or credited, left as is: ${skipped.join(', ')}`, apply: () => {} });
    out.push({ kind: 'student', fid: sid, isNew: !st0, how: 'student number', name: [det.last, det.first].filter(Boolean).join(', ') || id, items });
  }
  return out;
}
function studentFormDialog() {
  dlg.innerHTML = `<form method="dialog" style="display:flex;flex-direction:column;gap:16px;max-width:640px"><div><h2>Student form</h2><p class="sub small" style="margin:4px 0 0">Irregular students fill in a Google Form: shiftees, returnees, transferees and students retaking a subject. You download the answers and PLATE shows every change before anything is saved.</p></div>
    <section class="panel"><h3>1. Create the form (once a term)</h3><ol class="small steps"><li>Copy the script below. It already lists your programs, curricula and subjects.</li><li>Go to <b>script.google.com</b>, choose <b>New project</b>, delete what is there and paste.</li><li>Choose <b>Run</b> and allow access. The <b>Execution log</b> shows the link to send to students and the response sheet.</li></ol>
      <div class="row"><button type="button" class="btn" data-ff="copy">Copy script</button><span class="small muted" data-ff="copied"></span></div></section>
    <section class="panel"><h3>2. Import the answers</h3><ol class="small steps"><li>Open the response sheet, then <b>File → Download → Comma-separated values (.csv)</b>.</li><li>Choose that file here. You review each change before it is saved.</li></ol>
      <label class="btn" style="align-self:flex-start">Choose CSV file<input type="file" accept=".csv,text/csv" data-ff="file" hidden></label><span class="small err" data-ff="err"></span></section>
    <div class="row" style="justify-content:flex-end"><button class="btn quiet" value="cancel">Close</button></div></form>`;
  dlg.onclick = async e => { const b = e.target.closest('[data-ff=copy]'); if (!b) return; const txt = studentFormScript();
    try { await navigator.clipboard.writeText(txt); dlg.querySelector('[data-ff=copied]').textContent = 'Copied. Paste it into a new Apps Script project.'; }
    catch { const ta = document.createElement('textarea'); ta.value = txt; ta.style.cssText = 'width:100%;height:160px'; b.closest('section').append(ta); ta.select(); dlg.querySelector('[data-ff=copied]').textContent = 'Select all of the text below and copy it.'; } };
  dlg.onchange = async e => { const t = e.target; if (t.dataset.ff !== 'file' || !t.files[0]) return;
    const rows = parseCsv(await t.files[0].text()); const err = dlg.querySelector('[data-ff=err]');
    if (rows.length < 2 || !rows[0].some(h => h.trim() === SQ.id)) { err.textContent = 'This file does not look like the student form responses. Download the response sheet as CSV and try again.'; return; }
    const people = studentChanges(rows); dlg.onclick = dlg.onchange = dlg.onclose = null; dlg.close(); importReview(people); };
  dlg.onclose = () => { dlg.onclick = dlg.onchange = dlg.onclose = null; };
  dlg.returnValue = ''; dlg.showModal();
}

// ---------- Generate: choice, progress overlay, three options ----------
const CLASH_TXT = /same faculty\)|for the same section|^Room .* is taken/;
const STYLES = [['balanced', 'Balanced', 'Spreads each section\'s classes across the week.'], ['compact', 'Compact', 'Fewer days on campus and fewer long gaps between classes.'], ['mornings', 'Mornings first', 'Places classes as early in the day as the rules allow.']];
const secName = k => k.startsWith('own:') ? ((S().sections.find(x => 'own:' + x.id === k) || {}).name || k.slice(4)) : k.slice(4).replace(':', ' ');
const clone = x => JSON.parse(JSON.stringify(x));
function startGenerate() {
  const s = S(), T = term(), pr = L.printedSet(s, T);
  const offs = s.offerings.filter(o => o.term === T && (o.meetings || []).length);
  const free = offs.filter(o => o.kind !== 'in' && !L.isLocked(s, o, pr)).length, locked = offs.filter(o => o.kind !== 'in' && L.isLocked(s, o, pr)).length, held = offs.filter(o => o.kind === 'in').length;
  if (!free) return runGenerate('rebuild');
  dlg.innerHTML = `<form method="dialog" style="display:flex;flex-direction:column;gap:14px"><div><h2>Generate schedule</h2><p class="sub small" style="margin:4px 0 0">${free} ${free === 1 ? 'class already has' : 'classes already have'} times.${locked ? ` ${locked} locked ${locked === 1 ? 'class stays' : 'classes stay'} where ${locked === 1 ? 'it is' : 'they are'} in every case.` : ''}${held ? ` Incoming slots already offered to other units (${held}) are kept.` : ''}</p></div>
    ${[['new', 'Place new classes only', 'Classes that already have times do not move.'], ['moves', 'Allow small moves', 'If a new class fits nowhere, PLATE may move one unlocked class out of its way. Every move is listed before you accept.'], ['rebuild', 'Rebuild everything not locked', 'Clears the times of unlocked classes and builds the week again.']].map(([v, t, d], k) => `<label class="gchoice"><input type="radio" name="gm" value="${v}" ${k === 0 ? 'checked' : ''}><span><b>${t}</b><span class="small muted">${d}</span></span></label>`).join('')}
    <div class="row" style="justify-content:flex-end"><button class="btn quiet" value="cancel">Cancel</button><button class="btn main" value="go">Generate</button></div></form>`;
  dlg.onclose = () => { const v = (dlg.querySelector('input[name=gm]:checked') || {}).value; dlg.onclose = null; if (dlg.returnValue === 'go' && v) runGenerate(v); };
  dlg.returnValue = ''; dlg.showModal();
}
function runGenerate(mode) {
  const ov = document.createElement('div'); ov.className = 'genov'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', 'Generating schedules');
  ov.innerHTML = `<div class="gvin"><div class="gvhead"><div><h2>Generating schedules</h2><p>${esc(term())} · ${mode === 'new' ? 'New classes only' : mode === 'moves' ? 'New classes, small moves allowed' : 'Rebuilding everything not locked'}</p></div><button class="gvbtn" data-gv="skip">Skip</button></div>
    <div class="gvgroups"></div><div class="gvbar"><i></i></div><div class="gvmsg" aria-live="polite">Starting</div><div class="gvopts"></div></div>`;
  document.body.append(ov); document.body.classList.add('noscroll');
  const timers = []; let ready = null, finished = false, skipAsked = false, worker = null, local = false;
  const close = () => { timers.forEach(clearTimeout); if (worker) worker.terminate(); ov.remove(); document.body.classList.remove('noscroll'); document.removeEventListener('keydown', onKey); };
  const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); finished ? close() : skip(); } };
  document.addEventListener('keydown', onKey);
  const skip = () => { if (finished) return; skipAsked = true; if (!ready) { ov.querySelector('[data-gv=skip]').textContent = 'Skipping when ready…'; return; }
    timers.forEach(clearTimeout); anim.fill(); finish(); };
  const finish = () => { if (finished) return; finished = true; ov.querySelector('[data-gv=skip]').hidden = true; showOptions(ov, ready, mode, close); };
  ov.addEventListener('click', e => { const b = e.target.closest('[data-gv]'); if (b && b.dataset.gv === 'skip') skip(); });
  const base = clone({ ...S(), vault: null, students: [], records: [] }), T = term();
  const anim = startGenerateAnimation(ov, base, timers);
  const results = {};
  const got = (style, res) => { if (results[style]) return; results[style] = res; anim.progress(Object.keys(results).length / STYLES.length);
    if (Object.keys(results).length < STYLES.length) return;
    ready = STYLES.map(([st, name, note]) => ({ ...results[st], name, note }));
    if (worker) { worker.terminate(); worker = null; }
    if (skipAsked) { anim.fill(ready[0].st); finish(); } else anim.reveal(ready[0].st, finish); };
  const runHere = () => { if (local) return; local = true; if (worker) { worker.terminate(); worker = null; }
    let k = 0; const next = () => { if (k >= STYLES.length || finished) return; const [style] = STYLES[k++]; got(style, L.computeOption(base, T, mode, style)); timers.push(setTimeout(next, 30)); }; timers.push(setTimeout(next, 120)); };
  try { worker = new Worker('genworker.js', { type: 'module' });
    worker.onmessage = e => { const d = e.data; if (d.error) { console.warn(d.error); runHere(); } else got(d.style, d.res); };
    worker.onerror = () => runHere();
    worker.postMessage({ base, term: T, mode, styles: STYLES.map(x => x[0]) });
  } catch { runHere(); }
}
// Rooms, faculty and students: one small week per room, faculty member and section. While PLATE works, each week is
// scanned; when the options are ready, the classes drop in and each group counts its sessions.
function startGenerateAnimation(ov, base, timers) {
  const T = base.term; const t0 = performance.now(); const calm = !motionOn();
  const offs = base.offerings.filter(o => o.term === T);
  const facIds = new Set(offs.map(o => o.facultyId).filter(Boolean));
  const secKeys = [...new Set(offs.map(o => L.sectionKey(o)))].sort();
  const groups = [
    ['Rooms', base.rooms.map(r => [r.code, m => m.room === r.code])],
    ['Faculty', base.faculty.filter(f => facIds.has(f.id)).map(f => [f.last, m => m.o ? m.o.facultyId === f.id : m.facultyId === f.id])],
    ['Students', secKeys.map(k => [secName(k), m => m.o && L.sectionKey(m.o) === k])],
  ];
  const per = Math.max(4, Math.floor((Math.min(window.innerWidth, 1600) - 96) / 138));
  const host = ov.querySelector('.gvgroups'); const tiles = [];
  groups.forEach(([name, list], gi) => {
    const shown = list.slice(0, per); const more = list.length - shown.length;
    const g = document.createElement('section'); g.className = 'gvgroup';
    g.innerHTML = `<div class="gvgh"><b>${name}</b><span class="small">${list.length}${more ? ` · showing ${shown.length}` : ''}</span><span class="gvst now">Creating…</span></div><div class="gvtiles" style="--n:${per}"></div>`;
    const row = g.querySelector('.gvtiles');
    shown.forEach(([label, test], ti) => { const t = document.createElement('div'); t.className = 'gvtile';
      t.innerHTML = `<div class="gvweek"><span class="gvlunch"></span>${calm ? '' : `<span class="scan" style="--d:${(gi * 0.25 + ti * 0.11) % 1.4}s"></span>`}</div><div class="gvlabel">${esc(label)}</div>`;
      row.append(t); tiles.push({ gi, t, test }); });
    host.append(g);
  });
  const msg = ov.querySelector('.gvmsg'), bar = ov.querySelector('.gvbar i'); let frac = 0, revealing = false;
  const stages = ['Placing classes', 'Keeping a lunch hour free for every section and faculty member', 'Checking rooms, faculty and student conflicts', 'Holding slots for incoming classes', 'Comparing three options'];
  let si = 0; const cycle = () => { if (revealing) return; msg.textContent = stages[Math.min(si, stages.length - 1)]; si++; bar.style.width = Math.min(70, 8 + si * 9 + frac * 20) + '%'; timers.push(setTimeout(cycle, 850)); };
  cycle();
  const blocksFor = (st, test) => { const all = L.allMeetings(st, T).filter(test); const cons = (st.consult || []).filter(c => c.term === T && test(c)).map(c => ({ ...c, cons: true })); return all.concat(cons); };
  const draw = (st, tile) => { const ms = blocksFor(st, tile.test); const wk = tile.t.querySelector('.gvweek');
    wk.insertAdjacentHTML('beforeend', ms.map(m => `<span class="gb ${m.cons ? 'k-blk' : m.o.kind === 'in' ? 'k-in' : m.kind === 'lab' ? 'k-lab' : 'k-lec'}" style="left:calc(${m.day} * 100% / 6 + 1px);width:calc(100% / 6 - 2px);top:${(m.start - 420) / 660 * 100}%;height:${(m.end - m.start) / 660 * 100}%"></span>`).join(''));
    return [...wk.querySelectorAll('.gb')]; };
  const status = (gi, txt, done) => { const el = ov.querySelectorAll('.gvst')[gi]; el.textContent = txt; el.classList.toggle('done', !!done); };
  return {
    progress(f) { frac = f; if (!revealing) bar.style.width = Math.min(80, parseFloat(bar.style.width || 0) + 6) + '%'; },
    fill(st) { revealing = true; tiles.forEach(tile => { tile.t.querySelector('.scan')?.remove(); if (st && !tile.drawn) { draw(st, tile).forEach(b => b.classList.add('on')); tile.drawn = true; } tile.t.classList.add('filled'); }); groups.forEach((_, gi) => status(gi, 'Done', true)); bar.style.width = '100%'; },
    reveal(st, done) {
      const wait = calm ? 0 : Math.max(0, 1400 - (performance.now() - t0)); // let the scan run at least briefly
      timers.push(setTimeout(() => {
        revealing = true; if (calm) { this.fill(st); return done(); }
        const span = 2200; const counts = [0, 0, 0], totals = [0, 0, 0];
        const per = tiles.map(tile => { const bl = draw(st, tile); tile.drawn = true; totals[tile.gi] += bl.length; return bl; });
        msg.textContent = 'Placing the chosen classes'; bar.style.width = '85%';
        tiles.forEach((tile, k) => { const bl = per[k].sort((a, b) => parseFloat(a.style.top) - parseFloat(b.style.top));
          const start = tile.gi * 180 + (k % 8) * 60;
          bl.forEach((b, j) => timers.push(setTimeout(() => { b.classList.add('on'); counts[tile.gi]++; status(tile.gi, counts[tile.gi] + (counts[tile.gi] === 1 ? ' block' : ' blocks')); }, start + j * (span - start) / Math.max(1, bl.length))));
          timers.push(setTimeout(() => { tile.t.querySelector('.scan')?.remove(); tile.t.classList.add('filled'); }, span + 60)); });
        timers.push(setTimeout(() => { groups.forEach((_, gi) => status(gi, 'Done', true)); msg.textContent = 'Comparing three options'; bar.style.width = '100%'; }, span + 200));
        timers.push(setTimeout(done, span + 800));
      }, wait));
    },
  };
}
// How busy each half hour of the week is across the department, for a small picture of each option.
function heatWeek(st) {
  const cells = Array.from({ length: 6 * 22 }, () => 0);
  for (const m of L.allMeetings(st, st.term)) for (let t = m.start; t < m.end; t += 30) { const r = Math.floor((t - 420) / 30); if (r >= 0 && r < 22) cells[m.day * 22 + r]++; }
  const mx = Math.max(1, ...cells);
  return `<div class="heat" aria-hidden="true">${cells.map((c, i) => `<i style="grid-column:${Math.floor(i / 22) + 1};grid-row:${i % 22 + 1};opacity:${c ? 0.18 + 0.82 * c / mx : 0}"></i>`).join('')}</div>`;
}
function showOptions(ov, vs, mode, close) {
  const bar = ov.querySelector('.gvbar i'); bar.style.width = '100%';
  ov.querySelector('.gvmsg').textContent = 'Rooms, faculty and student schedules created. Choose one of three options.';
  ov.querySelector('.gvgroups').classList.add('dim');
  const best = (k, low) => { const v = vs.map(x => x.score[k]); if (v.every(x => x === v[0])) return NaN; return low ? Math.min(...v) : Math.max(...v); };
  const facName = id => (facOf(id) || {}).last || '';
  const card = (v, i) => { const sc = v.score; const mv = (v.r.moved || []);
    const li = (txt, good) => `<li${good ? ' class="best"' : ''}>${txt}</li>`;
    return `<article class="gvcard" style="animation-delay:${i * 0.12}s"><div class="gvch"><h3>${v.name}</h3><p>${v.note}</p></div>${heatWeek(v.st)}
      <ul class="gvfig">${li(`${sc.sessions} sessions placed`)}${v.r.failed.length ? `<li class="warnline">${v.r.failed.length} ${v.r.failed.length === 1 ? 'class needs' : 'classes need'} placing by hand</li>` : li('Every class placed')}
      ${li(`Latest end ${sc.latest ? L.fmt(sc.latest) : '—'}`, sc.latest === best('latest', true))}${li(`${sc.gaps} long ${sc.gaps === 1 ? 'gap' : 'gaps'} (over 1 hour) in section days`, sc.gaps === best('gaps', true))}
      ${li(`${sc.morning}% of sessions before noon`, sc.morning === best('morning'))}${li(`${sc.campusDays} days on campus per section, on average`, sc.campusDays === best('campusDays', true))}
      ${mode !== 'rebuild' ? li(sc.moved ? `${sc.moved} timed ${sc.moved === 1 ? 'class moves' : 'classes move'}` : 'No timed class moves') : sc.moved ? li(`${sc.moved} ${sc.moved === 1 ? 'class differs' : 'classes differ'} from now`, sc.moved === best('moved', true)) : ''}
      ${v.inc.failed.length ? `<li class="warnline">No slot for ${v.inc.failed.length} incoming ${v.inc.failed.length === 1 ? 'class' : 'classes'}</li>` : ''}</ul>
      ${mv.length ? `<details class="gvmoves"><summary>${mv.length} ${mv.length === 1 ? 'move' : 'moves'} to make room</summary><ul>${mv.map(u => `<li>${esc(u.o.code + ' ' + u.o.label)} (${esc(facName(u.o.facultyId))}): ${esc(meetText(u.from))} → ${esc(meetText(u.to))}${u.to.room ? ', ' + esc(u.to.room) : ''}</li>`).join('')}</ul></details>` : ''}
      <button class="gvbtn main" data-use="${i}">Use this one</button></article>`; };
  const o = ov.querySelector('.gvopts');
  if (mode !== 'rebuild' && vs.every(v => !v.r.placed && !v.inc.held.length && !(v.r.moved || []).length)) {
    ov.querySelector('.gvmsg').textContent = vs[0].r.failed.length ? `${vs[0].r.failed.length} ${vs[0].r.failed.length === 1 ? 'class' : 'classes'} could not be placed without moving others: ${vs[0].r.failed.map(x => x.code + ' ' + x.label).join(', ')}.` : 'Every class already has times. Nothing new to place.';
    o.innerHTML = `<p class="gvnote">To compare different arrangements of the whole week, rebuild everything that is not locked.${vs[0].r.failed.length && mode === 'new' ? ' Or allow small moves.' : ''}</p><div class="gvfoot" style="justify-content:flex-start">${vs[0].r.failed.length && mode === 'new' ? '<button class="gvbtn main" data-again="moves">Allow small moves</button>' : ''}<button class="gvbtn ${vs[0].r.failed.length && mode === 'new' ? '' : 'main'}" data-again="rebuild">Rebuild everything not locked</button><button class="gvbtn" data-gvc>Close</button></div>`;
    o.onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.gvc != null) close(); if (b.dataset.again) { close(); runGenerate(b.dataset.again); } };
    o.querySelector('button').focus(); return;
  }
  o.innerHTML = `<div class="gvcards">${vs.map(card).join('')}</div><div class="gvfoot"><button class="gvbtn" data-gvs>Save all three as scenarios</button><button class="gvbtn" data-gvc>Close without changes</button></div>`;
  o.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.gvc != null) close();
    if (b.dataset.gvs != null) { const at = new Date(); update(st => vs.forEach(v => st.scenarios.push({ id: uid(), term: st.term, name: 'Generate option: ' + v.name + ', ' + at.toLocaleString('en-PH'), at: at.toISOString(), offerings: clone(v.st.offerings.filter(x => x.term === st.term)), consult: clone(v.st.consult.filter(c => c.term === st.term)) })), 'Save generate options'); b.disabled = true; b.textContent = 'Saved to Scenarios'; }
    if (b.dataset.use != null) {
      const v = vs[+b.dataset.use];
      update(st => { const T = st.term; const had = st.offerings.some(x => x.term === T && (x.meetings || []).length);
        if (had) st.scenarios.push({ id: uid(), term: T, name: 'Before Generate, ' + new Date().toLocaleString('en-PH'), at: new Date().toISOString(), offerings: clone(st.offerings.filter(x => x.term === T)), consult: clone(st.consult.filter(c => c.term === T)) });
        st.offerings = st.offerings.filter(x => x.term !== T).concat(clone(v.st.offerings.filter(x => x.term === T)));
        st.consult = st.consult.filter(c => c.term !== T).concat(clone(v.st.consult.filter(c => c.term === T))); }, 'Generate schedule: ' + v.name);
      close();
      const r = v.r;
      toast(`${v.name} timetable in use. Placed ${r.placed} ${r.placed === 1 ? 'class' : 'classes'}` + (r.moved && r.moved.length ? `, moved ${r.moved.length} to make room` : '') + (r.split.length ? `. Split the lecture of ${r.split.map(x => x.code + ' ' + x.label).join(', ')} so it fits` : '') + (r.failed.length ? `. ${r.failed.length} need placing by hand: ${r.failed.map(x => x.code + ' ' + x.label).join(', ')}` : '') + (S().consult.some(c => c.term === term()) || mode === 'new' ? '' : '. When the classes are final, add research, extension and consultation time from the Schedule page') + (v.inc.failed.length ? `. No slot for ${v.inc.failed.length} incoming classes` : '') + '. The previous times are saved under Scenarios.');
    }
  };
  ov.querySelector('[data-use]').focus();
}

// ---------- Research, extension and consultation time: placed on its own, after the classes ----------
function blocksDialog() {
  const s = S(), T = term(); const offs = termOfferings();
  const waiting = offs.filter(o => o.kind !== 'in' && o.facultyId && !(o.meetings || []).length).length;
  const have = (s.consult || []).filter(c => c.term === T).length;
  const run = redo => { let missed = [];
    update(st => { if (redo) { const pr = L.printedSet(st, st.term); st.consult = st.consult.filter(c => c.term !== st.term || pr.has(c.facultyId)); /* printed programs keep theirs */ } missed = L.placeBlocks(st, st.term); }, redo ? 'Redo research, extension and consultation time' : 'Add research, extension and consultation time');
    const names = [...new Set(missed.map(x => x.f.last))];
    toast(names.length ? `Added where they fit. No room for some research, extension or consultation time: ${names.join(', ')}. Free up time on their programs, then press the button again.` : 'Research, extension and consultation time added to every faculty program.'); };
  if (!waiting && !have) return run(false);
  dlg.innerHTML = `<form method="dialog" style="display:flex;flex-direction:column;gap:14px;max-width:560px"><div><h2>Research, extension and consultation</h2>
    <p class="sub small" style="margin:4px 0 0">Permanent and temporary faculty get 3 hours each of research and extension and their consultation hours; COS faculty get consultation hours. They go around the classes, keep a lunch hour free and end by each person's end of day.</p></div>
    ${waiting ? `<p class="warn small" style="margin:0">${waiting} assigned ${waiting === 1 ? 'class still needs' : 'classes still need'} times. Blocks added now may take times those classes need.</p>` : ''}
    ${have ? `<p class="small" style="margin:0">${have} ${have === 1 ? 'block is' : 'blocks are'} already on faculty programs.</p>` : ''}
    <div class="row" style="justify-content:flex-end"><button class="btn quiet" value="cancel">Cancel</button>${have ? '<button class="btn" value="redo">Redo all</button>' : ''}<button class="btn main" value="add">${have ? 'Add missing only' : 'Add anyway'}</button></div></form>`;
  dlg.onclose = () => { if (dlg.open) return; dlg.onclose = null; if (dlg.returnValue === 'add') run(false); if (dlg.returnValue === 'redo') run(true); };
  dlg.returnValue = ''; dlg.showModal();
}

// ---------- Conflict on a manual move: what clashes, and fixes ----------
function conflictDialog(oid, base, m) {
  const s = S(); const o = s.offerings.find(x => x.id === oid); if (!o) return;
  const res = L.suggestFixes(s, oid, base, m);
  const fac = id => (facOf(id) || {}).last || 'No faculty';
  const off = id => s.offerings.find(x => x.id === id) || {};
  const where = mm => meetText(mm) + (mm.room ? ', ' + mm.room : '');
  const conflictLine = c => c.why.map(w => w === 'room' ? `<b>Room:</b> ${esc(c.room)} is already used by ${esc(c.code + ' ' + c.label)} (${esc(fac(c.facultyId))}), ${esc(meetText(c.when))}`
    : w === 'students' ? `<b>Students:</b> ${esc(secName(c.section))} already has ${esc(c.code)} at this time (${esc(meetText(c.when))})`
    : `<b>Faculty:</b> ${esc(fac(c.facultyId))} is already teaching ${esc(c.code + ' ' + c.label)} then (${esc(meetText(c.when))})`).join('<br>') + (c.lock ? `<div class="small muted">Locked (${esc(c.lock[0].toLowerCase() + c.lock.slice(1))}), so PLATE will not move it.</div>` : '');
  const people = f => { const ids = [oid].concat((f.moves || []).map(x => x.oid)); const names = new Set(); ids.forEach(id => { const x = off(id); if (x.facultyId) names.add(fac(x.facultyId)); names.add(secName(L.sectionKey(x))); }); return [...names]; };
  const title = f => f.kind === 'others' ? (f.moves.length > 1 ? 'Move the other classes' : 'Move the other class') : f.kind === 'room' ? 'Keep this time, use ' + f.self.room : f.kind === 'block' ? 'Move the ' + (f.blocks || []).map(b => L.blockKind(b).toLowerCase()).filter((x, i, a) => a.indexOf(x) === i).join(' and ') + ' time' : f.kind === 'chain' ? 'Two moves' : 'Put it at ' + where(f.self) + ' instead';
  const lines = f => (f.moves || []).map(u => `${esc(off(u.oid).code + ' ' + off(u.oid).label)}: ${esc(where(u.from))} → ${esc(where(u.to))}`).concat((f.blocks || []).map(b => `${esc(L.blockKind(b))} time moves to ${esc(meetText(b))}`)).concat(f.kind === 'slot' && f.level === 'warn' && f.reason ? [esc(f.reason)] : []).concat(f.kind !== 'slot' ? [`${esc(o.code + ' ' + o.label)}: ${esc(where(f.self))}`] : []);
  dlg.innerHTML = `<form method="dialog" style="display:flex;flex-direction:column;gap:14px"><div><h2>${res.conflicts.length ? 'This move causes a clash' : 'This move breaks a rule'}</h2><p class="sub small" style="margin:4px 0 0">${esc(o.code + ' ' + o.label)} (${esc(fac(o.facultyId))}) to ${esc(where(m))}</p></div>
    <ul class="issues">${res.conflicts.map(c => `<li class="err">${conflictLine(c)}</li>`).join('')}${res.rules.map(t => `<li class="err">${esc(t)}</li>`).join('')}</ul>
    <div><h3 style="margin:0 0 8px">Suggested fixes</h3>${res.fixes.length ? res.fixes.map((f, k) => `<div class="fixrow"><div style="flex:1;min-width:0"><b>${esc(title(f))}</b><ul class="small">${lines(f).map(l => `<li>${l}</li>`).join('')}</ul><div class="small muted">Programs that change: ${esc(people(f).join(', '))}</div>${f.remaining.length ? `<div class="small warn">Still to resolve by hand: ${esc(f.remaining.join('; '))}</div>` : ''}</div><button type="button" class="btn sm ${k === 0 ? 'main' : ''}" data-fix="${k}">Apply</button></div>`).join('') : '<p class="small muted" style="margin:0">No fix keeps every rule. Choose another time, or place it and resolve the clash later.</p>'}</div>
    <div class="row" style="justify-content:flex-end"><button class="btn quiet" value="cancel">Cancel</button><button class="btn" value="keep">${res.conflicts.length ? 'Place it and keep the clash' : 'Place it anyway'}</button></div></form>`;
  const apply = (self, after = {}, consult = null, label = 'Move class') => update(st => { const me = st.offerings.find(x => x.id === oid); me.meetings = base.map(x => ({ ...x })).concat([{ ...self }]);
    Object.entries(after).forEach(([id, ms]) => { const x = st.offerings.find(z => z.id === id); if (x) x.meetings = clone(ms); });
    if (consult) st.consult = st.consult.filter(c => c.term !== st.term).concat(clone(consult)); }, label);
  dlg.onclick = e => { const b = e.target.closest('[data-fix]'); if (!b) return; const f = res.fixes[+b.dataset.fix]; dlg.onclick = dlg.onclose = null; dlg.close();
    apply(f.self, f.after, f.consult, 'Move class and fix clash'); toast('Applied: ' + title(f)); };
  dlg.onclose = () => { if (dlg.open) return; dlg.onclick = dlg.onclose = null; if (dlg.returnValue === 'keep') { apply(m, {}, null, 'Move class, clash kept'); toast(o.code + ' ' + o.label + ' placed at ' + where(m) + '. The problem is listed under Checks.'); } };
  dlg.returnValue = ''; dlg.showModal();
}

// ---------- Servicing ----------
const SVC_COLS = [['college', 'College', 'select', () => S().colleges.map(c => c.code)], ['program', 'Program (optional)'], ['code', 'Subject', 'combo'], ['count', 'No. of sections', 'number'], ['names', 'Section names or ranges'], ['students', 'Students each', 'number'], ['setting', 'Time setting', 'select', () => ['Open', 'Within', 'Fixed']], ['days', 'Days'], ['start', 'Start'], ['end', 'End'], ['building', 'Building'], ['contact', 'Contact person'], ['received', 'Date received', 'date']];
TABLES.providers = { title: 'Units that teach our sections', note: 'Click a logo square to upload the unit\'s logo. Subjects in your sections\' curricula that the department does not teach become incoming classes. Codes starting with these prefixes go to the unit (first match wins). Hours: weekly hours of each class. Days: Saturday or Weekdays.', add: () => ({ prefixes: '', unit: '', hours: 3, days: 'Weekdays', contact: '' }),
  cols: [['logo', 'Logo', 'logo'], ['prefixes', 'Code prefixes'], ['unit', 'Unit'], ['hours', 'Hours a week', 'number'], ['days', 'Days', 'select', () => ['Weekdays', 'Saturday']], ['contact', 'Contact email']] };
TABLES.servicing = { title: 'Requests from other colleges', note: 'Program and section names are optional. Leave the names blank and PLATE numbers the sections (CBS-STS 01, 02 …); if the college has not said how many sections yet, leave the number blank too and PLATE holds one section, marked Count to confirm, that you can already load. fill them in later and they keep their faculty and times. Ranges work: BSA 1A-1F, BSBA 1A-1J. A split works: BSA x6, BSBA x10. A pasted list works too. Time setting: Fixed means the college gave exact days and times. Within means it gave a window. Open means PLATE picks. Rooms are left to the receiving college.', filter: x => x.term === term(), add: () => ({ id: uid(), term: term(), college: 'CBS', program: '', code: 'STS103', count: 1, names: '', students: 45, setting: 'Open', days: '', start: '', end: '', building: '', contact: '', received: new Date().toISOString().slice(0, 10) }), cols: SVC_COLS };
function viewServicing(sub) {
  const view = sub === 'incoming' ? 'incoming' : 'outgoing';
  const reqs = S().servicing.filter(r => r.term === term());
  const offs = termOfferings().filter(o => o.kind === 'svc'); const inc = termIncoming();
  const seg = `<div class="seg" role="group" aria-label="Direction" style="margin-bottom:16px"><button aria-pressed="${view === 'outgoing'}" data-go="#servicing">CAS → Other Colleges · ${offs.length}</button><button aria-pressed="${view === 'incoming'}" data-go="#servicing/incoming">Other Colleges → CAS · ${inc.length}</button></div>`;
  if (view === 'incoming') return `<div class="pagehead"><div><h1>Servicing</h1><p>${esc(term())} · ${inc.filter(o => o.status === 'Confirmed').length} of ${inc.length} incoming classes confirmed</p></div><div class="row"><a class="btn quiet" href="#term/providers">Providers</a></div></div>${seg}${incomingPanel(inc)}`;
  const byCol = {}; offs.forEach(o => { const c = byCol[o.college] = byCol[o.college] || { n: 0, staffed: 0, ho: 0, hrs: 0 }; c.n++; c.hrs += hrs(o); if (o.facultyId) c.staffed++; if (o.handoff) c.ho++; });
  return `<div class="pagehead"><div><h1>Servicing</h1><p>${esc(term())} · ${reqs.length} requests, ${offs.length} sections</p></div></div>${seg}
    ${Object.keys(byCol).length ? `<div class="grid svcgrid" style="margin-bottom:16px">${Object.entries(byCol).map(([c, v]) => { const open = ui.svcOpen === c;
      return (open ? `<div class="card ccard open" style="--cc:${esc(college(c).hex)}"><div class="row ochead" style="flex-wrap:nowrap">${unitLogo('college:' + c, c)}<div style="min-width:0;flex:1"><b>${esc(c)}</b><div class="small muted ccname">${esc(college(c).name)}</div></div><span class="sub small ocount" style="white-space:nowrap"><b class="num" style="color:var(--tx)">${v.staffed}</b> of ${v.n - v.ho} staffed${v.ho ? ` · ${v.ho} handed off` : ''} · ${v.hrs} hrs</span><button class="btn quiet sm" data-act="svcopen" data-code="${esc(c)}" aria-expanded="true">Close</button></div>`
        : `<div class="card ccard" style="--cc:${esc(college(c).hex)}"><div class="row" style="flex-wrap:nowrap">${unitLogo('college:' + c, c)}<div style="min-width:0"><b>${esc(c)}</b><div class="small muted ccname">${esc(college(c).name)}</div></div></div>
      <div class="row" style="margin-top:14px;flex-wrap:nowrap;gap:14px">${ring(v.staffed, v.n - v.ho, 'svc-' + c)}<div><div><span class="num" style="font-size:28px" data-cnt="svc-${esc(c)}">${v.staffed}</span><span class="sub"> of ${v.n - v.ho}</span></div><span class="sub small">sections staffed · ${v.hrs} hrs${v.ho ? `<br>${v.ho} handed off` : ''}</span></div></div>
      <button class="cctoggle" data-act="svcopen" data-code="${esc(c)}" aria-expanded="false">Faculty and sections<span aria-hidden="true">+</span></button>`)
      + `${open ? svcDetail(c, offs.filter(o => o.college === c)) : ''}</div>`; }).join('')}</div>` : ''}
    ${editTable('servicing')}`;
}
// Expanded college card: who teaches its sections, and what is still to staff.
function svcDetail(c, list) {
  const byFac = {}; list.filter(o => o.facultyId).forEach(o => (byFac[o.facultyId] = byFac[o.facultyId] || []).push(o));
  const codesOf = os => { const m = {}; os.forEach(o => (m[o.code] = m[o.code] || []).push(o.label)); return Object.entries(m); };
  const pillN = (code, ls) => pill(code).replace(/<\/span>$/, (ls.length > 1 ? `<span class="pn">×${ls.length}</span>` : '') + '</span>').replace(/title="[^"]*"/, `title="${esc(((subj(code) || {}).title || code) + ': ' + ls.join(', '))}"`);
  const fac = Object.entries(byFac).map(([id, os]) => [facOf(id), os]).filter(([f]) => f).sort((a, b) => a[0].last.localeCompare(b[0].last));
  const open = codesOf(list.filter(o => !o.facultyId && !o.handoff));
  const hos = {}; list.filter(o => o.handoff).forEach(o => { const k = o.handoff + '|' + o.code; (hos[k] = hos[k] || []).push(o); });
  return `<div class="svdetail">${fac.length ? `<div class="svfaces">${fac.map(([f, os]) => `<div class="svface"><a class="svpor" href="#faculty/${f.id}" title="${esc(fullName(f))}">${f.photo ? `<img src="${f.photo}" alt="">` : `<span>${esc(initials(f))}</span>`}</a><a class="svname" href="#faculty/${f.id}">${esc(f.last)}</a><div class="svcodes">${codesOf(os).map(([code, ls]) => pillN(code, ls)).join('')}</div></div>`).join('')}</div>` : '<p class="small muted" style="margin:0">No faculty assigned yet.</p>'}
    ${open.length ? `<div class="svopenl"><div class="small muted">To staff</div>${open.map(([code, ls]) => `<div class="svline">${pill(code)}<span class="svt">${esc((subj(code) || {}).title || '')}</span><span class="small muted">${esc(ls.join(', '))}</span><button class="btn quiet sm" data-act="handoff" data-code="${esc(code)}" data-college="${esc(c)}">Hand off</button></div>`).join('')}<button class="btn sm" data-act="svcleft" data-code="${esc(c)}">Load these</button></div>` : '<p class="small ok" style="margin:0">Every section has a faculty member.</p>'}
    ${Object.keys(hos).length ? `<div class="svopenl"><div class="small muted">Handed off</div>${Object.entries(hos).map(([k, os]) => `<div class="svline">${pill(os[0].code)}<span class="svt">${esc(os[0].handoff)}</span><span class="small muted">${esc(os.map(o => o.label).join(', '))}</span><button class="btn quiet sm" data-act="takeback" data-ids="${os.map(o => o.id).join(',')}">Take back</button></div>`).join('')}</div>` : ''}</div>`;
}
// A college or unit logo, uploaded once and kept with the data; until then, its initials in the college color.
function unitLogo(key, label) {
  const s = S(); const url = s.logos[key]; const dark = (s.logoMeta[key] || {}).dark;
  const ini = /^[A-Z]{2,6}$/.test(label) ? label : String(label).replace(/\(.*\)/, '').split(/[\s-]+/).filter(w => /^[A-Z]/.test(w)).map(w => w[0]).join('').slice(0, 4) || String(label).slice(0, 3);
  return `<button class="ulogo ${url ? 'has' : ''} ${dark ? 'ondark' : ''}" data-act="logo" data-name="${esc(key)}" title="${url ? 'Change' : 'Upload'} the ${esc(label)} logo">${url ? `<img src="${url}" alt="${esc(label)} logo">` : `<span>${esc(ini)}</span>`}</button>`;
}
const inTime = o => (o.meetings || []).map(meetText).join('; ');
function incomingPanel(inc) {
  if (!inc.length) return `<div class="empty">No incoming classes yet. They appear once your sections are set up under Term → Sections and their curriculum lists subjects other units teach.</div>`;
  const by = {}; inc.forEach(o => (by[o.provider] = by[o.provider] || []).push(o));
  const chip = st => `<span class="chip st-${st.toLowerCase()}">${st}</span>`;
  return `<p class="small muted" style="margin:0 0 12px">Generate schedule holds a slot for each waiting class after placing your own; those holds are what you offer. When a unit sends its own time, set it and mark it confirmed. Confirmed times are fixed, and your classes are placed around them.</p>
  ${Object.entries(by).sort().map(([unit, list]) => { const conf = list.filter(o => o.status === 'Confirmed').length, off = list.filter(o => o.status === 'Offered').length;
    return `<section class="panel" style="margin-bottom:16px"><div class="ph"><div class="row" style="flex-wrap:nowrap">${unitLogo('unit:' + unit, unit)}<div><h3>${esc(unit)}</h3><span class="small muted">${list.length} classes · ${conf} confirmed · ${off} offered · ${list.length - conf - off} waiting</span></div>
      </div><div class="row">${off ? `<a class="btn sm" href="#print/offer/${encodeURIComponent(unit)}">Offer sheet</a><a class="btn sm quiet" href="${esc(offerEmail(unit, list))}" target="_blank" rel="noopener">Draft email</a><button class="btn sm quiet" data-act="confirmall" data-v="${esc(unit)}">Confirm all offered</button>` : ''}</div></div>
      <table class="t"><thead><tr><th>Section</th><th>Subject</th><th class="n">Hrs</th><th>Status</th><th>Time</th><th>Their faculty</th><th></th></tr></thead><tbody>${list.sort((x, y) => x.label.localeCompare(y.label) || x.code.localeCompare(y.code)).map(o => `<tr><td>${esc(o.label)}</td><td>${esc(o.code)}</td><td class="n">${o.hours}</td><td>${chip(o.status || 'Waiting')}</td><td class="small">${esc(inTime(o)) || '<span class="muted">—</span>'}</td><td class="small">${esc(o.theirFaculty || '')}</td><td style="width:1%"><button class="btn sm" data-act="inedit" data-id="${o.id}">${o.status === 'Confirmed' ? 'Edit' : 'Set their time'}</button></td></tr>`).join('')}</tbody></table></section>`; }).join('')}`;
}
function offerEmail(unit, list) {
  const p = (S().providers || []).find(x => x.unit === unit) || {};
  const lines = list.filter(o => o.status === 'Offered').map(o => `${o.label} · ${o.code} · ${inTime(o)}`).join('\n');
  const body = `Good day.\n\nFor ${term()}, the Department of Biology and Environmental Science proposes the following schedules for the classes your unit handles for our sections:\n\n${lines}\n\nPlease confirm, or send the times you prefer, on or before ${replyBy()}.\n\nThank you.\n\n${(S().settings['Prepared by'] || '').split(',').slice(0, 2).join(',')}`;
  return 'https://mail.google.com/mail/?authuser=' + encodeURIComponent(S().settings['Department email'] || '') + '&' + new URLSearchParams({ view: 'cm', fs: '1', to: p.contact || '', su: 'Proposed schedules, ' + term() + ' (' + unit + ')', body }).toString();
}
function incomingDialog(id) {
  const o = S().offerings.find(x => x.id === id); if (!o) return;
  const ms = o.meetings || []; const st0 = ms[0];
  let days = ms.map(m => L.DAYS[m.day]).join(', '), start = st0 ? st0.start : 480, end = st0 ? st0.end : 480 + Math.round((+o.hours || 3) * 60), status = o.status || 'Waiting', fac = o.theirFaculty || '';
  const build = () => L.parseDays(days).map(d => ({ kind: 'lec', day: d, start, end, room: '' }));
  const draw = () => {
    const probe = { ...o, meetings: [] }; const shadow = { ...S(), offerings: S().offerings.map(x => x.id === o.id ? probe : x) };
    const iss = build().flatMap(m => L.checkMeeting(shadow, probe, m).map(x => ({ ...x, m })));
    dlg.innerHTML = `<form method="dialog" style="display:flex;flex-direction:column;gap:14px"><h2>${esc(o.code)} · ${esc(o.label)}</h2><div class="small sub">${esc(o.provider)} · ${o.hours} hrs a week</div>
      <div class="form" style="grid-template-columns:1fr 1fr 1fr">
        <label class="f">Days<input data-in="days" value="${esc(days)}" placeholder="Tue, Thu"></label>
        <label class="f">Start<select data-in="start">${timeOpts(start)}</select></label>
        <label class="f">End<select data-in="end">${timeOpts(end, 450, 1200)}</select></label>
        <label class="f">Status<select data-in="status">${['Waiting', 'Offered', 'Confirmed'].map(v => `<option ${v === status ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <label class="f" style="grid-column:span 2">Their faculty (optional)<input data-in="fac" value="${esc(fac)}"></label></div>
      ${iss.length ? `<ul class="issues">${iss.map(x => `<li class="${x.level === 'error' ? 'err' : 'warn'}">${esc(meetText(x.m))}: ${esc(x.text)}</li>`).join('')}</ul>` : build().length ? '<p class="ok small" style="margin:0">Fits this section\'s week.</p>' : ''}
      <div class="row" style="justify-content:space-between"><button class="btn quiet danger" value="clear">Clear time</button><div class="row"><button class="btn quiet" value="cancel">Cancel</button><button class="btn main" value="save">Save</button></div></div></form>`;
  };
  draw();
  dlg.onchange = e => { const t = e.target; if (!t.dataset.in) return; const k = t.dataset.in; if (k === 'days') days = t.value; if (k === 'start') { start = +t.value; if (end <= start) end = start + Math.round((+o.hours || 3) * 60); } if (k === 'end') end = +t.value; if (k === 'status') status = t.value; if (k === 'fac') fac = t.value; draw(); };
  dlg.onclose = () => { const v = dlg.returnValue; dlg.onchange = dlg.onclose = null;
    if (v === 'save') update(() => { o.meetings = build(); o.status = o.meetings.length ? status : 'Waiting'; o.theirFaculty = fac; }, 'Incoming time');
    if (v === 'clear') update(() => { o.meetings = []; o.status = 'Waiting'; }, 'Clear incoming time'); };
  dlg.showModal();
}
const handoffDepts = () => [...new Set(S().offerings.map(o => o.handoff).filter(Boolean).concat(String(S().settings['Handoff departments'] || 'Mathematics, Engineering, Physics').split(',').map(x => x.trim()).filter(Boolean)))];
function handoffDialog(code, college) {
  const secs = termOfferings().filter(o => o.code === code && !o.facultyId && !o.handoff && (!college || o.college === college)).sort((a, b) => a.college.localeCompare(b.college) || a.label.localeCompare(b.label, undefined, { numeric: true }));
  if (!secs.length) { toast('No open sections of ' + code + '.'); return; }
  const sj = subj(code) || {};
  dlg.innerHTML = `<form method="dialog" style="display:flex;flex-direction:column;gap:14px"><h2>Hand off ${esc(code)}</h2><p class="sub small" style="margin:0">${esc(sj.title || '')} · ${secs.length} open ${secs.length === 1 ? 'section' : 'sections'}</p>
    <label class="f">Department<input name="dept" list="hodepts" required autocomplete="off" value="${esc(handoffDepts()[0] || '')}"><datalist id="hodepts">${handoffDepts().map(d => `<option value="${esc(d)}">`).join('')}</datalist></label>
    <label class="f">How many sections<input name="n" type="number" min="1" max="${secs.length}" value="${secs.length}"></label>
    <div class="hosecs">${secs.map(o => `<label class="check small"><input type="checkbox" name="s" value="${o.id}" checked> ${esc(o.label)} <span class="muted">${esc(o.college)}</span></label>`).join('')}</div>
    <div class="row" style="justify-content:flex-end"><button class="btn quiet" value="cancel">Cancel</button><button class="btn main" value="go">Hand off</button></div></form>`;
  const form = dlg.querySelector('form'), boxes = [...form.querySelectorAll('input[name=s]')];
  // "How many" ticks the last sections, so the first ones stay with your faculty
  form.n.addEventListener('input', () => { const n = Math.max(0, Math.min(boxes.length, +form.n.value || 0)); boxes.forEach((b, i) => { b.checked = i >= boxes.length - n; }); });
  boxes.forEach(b => b.addEventListener('change', () => { form.n.value = boxes.filter(x => x.checked).length; }));
  dlg.onclose = () => { if (dlg.returnValue !== 'go') return; const dept = form.dept.value.trim(); const ids = new Set(boxes.filter(b => b.checked).map(b => b.value)); if (!dept || !ids.size) return;
    update(s => { s.offerings.forEach(o => { if (ids.has(o.id)) { o.handoff = dept; delete o.facultyId; o.meetings = (o.meetings || []).map(m => ({ ...m, room: '' })); } }); }, 'Hand off');
    toast(`${ids.size} ${ids.size === 1 ? 'section' : 'sections'} of ${code} handed off to ${dept}.`); };
  dlg.showModal();
}
function handoffSheet() {
  const ho = termOfferings().filter(o => o.handoff), tp = termParts(term());
  const depts = [...new Set(ho.map(o => o.handoff))].sort();
  const sheet = d => { const list = ho.filter(o => o.handoff === d).sort((a, b) => a.code.localeCompare(b.code) || a.college.localeCompare(b.college) || a.label.localeCompare(b.label, undefined, { numeric: true }));
    const body = `<p>To: <b>The Chairperson, ${esc(d)}</b></p><p>The Department of Biology and Environmental Science respectfully endorses the following ${list.length === 1 ? 'section' : 'sections'} to your department for faculty loading and room assignment for the ${esc(tp.sem)}, Academic Year ${esc(tp.ay)}. The class times below are proposed and may be adjusted in coordination with our office.</p>
      <table><thead><tr><th>Subject</th><th>Descriptive title</th><th>Requesting college</th><th>Section</th><th>Day</th><th>Time</th></tr></thead><tbody>${list.map(o => `<tr><td>${esc(o.code)}</td><td>${esc((subj(o.code) || {}).title || '')}</td><td>${esc(o.kind === 'svc' ? o.college : 'CAS')}</td><td>${esc(o.label)}</td><td>${(o.meetings || []).map(m => L.DAYS[m.day]).join('<br>') || 'To be set'}</td><td class="nw">${(o.meetings || []).map(m => L.fmt(m.start) + '–' + L.fmt(m.end)).join('<br>')}</td></tr>`).join('')}</tbody></table>
      <div class="sig two">${['Prepared by', 'Noted by'].filter(k => S().settings[k]).map(signatory).join('')}<div class="sigbox"><span>Received by:</span><div class="line"><b>&nbsp;</b><br>Chairperson, ${esc(d)}</div></div></div>`;
    return printBox(doc('Endorsement of Sections', body), true); };
  return `<div class="pagehead"><div><h1>Handoff slips</h1><p>${depts.length} ${depts.length === 1 ? 'department' : 'departments'} · ${esc(term())} · legal size</p></div><div class="row"><a class="btn quiet" href="#loading">Back</a><button class="btn main" data-act="print">Print</button></div></div>${depts.map(sheet).join('') || '<div class="empty">Nothing handed off this term.</div>'}`;
}
function offerSheet(unit) {
  const list = termIncoming().filter(o => o.provider === unit && o.meetings && o.meetings.length).sort((x, y) => x.label.localeCompare(y.label) || x.code.localeCompare(y.code));
  const body = `<p>To: <b>${esc(unit)}</b></p><p>The Department of Biology and Environmental Science proposes the following schedules for the classes your unit handles for our sections. Please confirm, or indicate the times you prefer, on or before <b>${esc(replyBy())}</b>.</p>
    <table><thead><tr><th>Section</th><th>Subject</th><th class="c">Hours</th><th>Day</th><th>Time</th><th>Status</th></tr></thead><tbody>${list.map(o => `<tr><td>${esc(o.label)}</td><td>${esc(o.code)}</td><td class="c">${o.hours}</td><td>${o.meetings.map(m => L.DAYS[m.day]).join('<br>')}</td><td class="nw">${o.meetings.map(m => L.fmt(m.start) + '–' + L.fmt(m.end)).join('<br>')}</td><td>${esc(o.status)}</td></tr>`).join('') || '<tr><td colspan="6">No schedules to offer yet.</td></tr>'}</tbody></table>
    <div class="sig two">${['Prepared by', 'Noted by'].filter(k => S().settings[k]).map(signatory).join('')}<div class="sigbox"><span>Received by:</span><div class="line"><b>&nbsp;</b><br>${esc(unit)}</div></div></div>`;
  return `<div class="pagehead"><div><h1>Offer sheet</h1><p>${esc(unit)} · ${esc(term())} · legal size</p></div><div class="row"><a class="btn quiet" href="#servicing/incoming">Back</a><button class="btn main" data-act="print">Print</button></div></div>${printBox(doc('Proposed Class Schedules', body), true)}`;
}
// ---------- Faculty ----------
const FAC_FIELDS = [['last', 'Last name'], ['first', 'First name'], ['mi', 'Middle initial'], ['post', 'Postnominals'], ['emp', 'Employee no.'], ['sex', 'Sex assigned at birth', ['', 'Female', 'Male']], ['mobile', 'Mobile number'], ['town', 'Municipality or city'], ['province', 'Province'], ['status', 'Status', ['', 'Permanent', 'Temporary', 'COS', 'Part-time']], ['rank', 'Academic rank'], ['email', 'Work email'], ['hired', 'Year hired', 'number'], ['spec', 'Specializations'], ['latestEnd', 'Latest end time (blank uses the rule)'], ['heat', 'Avoid hot rooms', ['', 'Yes', 'No']], ['ground', 'Prefers ground floor', ['', 'Yes', 'No']], ['unavailable', 'Unavailable times (e.g. Tue after 3:00 PM; Fri 1:00 to 4:00 PM)'], ['days', 'Days available (part-time)', 'days'], ['active', 'Active', ['Yes', 'No']]];
function viewFaculty(id) {
  if (id) return facultyProfile(id);
  const fl = ui.ffilter || '';
  // Permanent and temporary share one group: both carry the same standard load
  const grp = f => /^(permanent|temporary)/i.test(f.status || '') ? 'Permanent and temporary' : (f.status || 'Not set');
  const rows = S().faculty.filter(f => !fl || grp(f) === fl).slice().sort((a, b) => a.last.localeCompare(b.last));
  const ORDER = ['Permanent and temporary', 'COS', 'Part-time'];
  const statuses = [...new Set(S().faculty.map(grp))].sort((a, b) => ((ORDER.indexOf(a) + 1) || 9) - ((ORDER.indexOf(b) + 1) || 9) || a.localeCompare(b));
  const nIn = g => S().faculty.filter(f => grp(f) === g).length;
  return `<div class="pagehead"><div><h1>Faculty</h1><p>${active().length} active faculty members · ${esc(term())}</p></div><div class="row"><button class="btn" data-act="facform">Faculty form</button><a class="btn" href="#print/all">Print all programs</a><button class="btn main" data-act="addfac">Add faculty member</button></div></div>
    <div class="row" style="gap:6px;margin-bottom:16px" role="group" aria-label="Filter by status"><button class="fchip" data-act="ffilter" data-v="" aria-pressed="${!fl}">All</button>${statuses.map(s => `<button class="fchip" data-act="ffilter" data-v="${esc(s)}" aria-pressed="${fl === s}">${esc(s)} <span class="muted">${nIn(s)}</span></button>`).join('')}</div>
    <div class="gallery">${(() => rows.map(f => { const h = L.loadOf(S(), f.id, term()), lim = L.limits(S(), f); const d = S().designations.filter(x => x.facultyId === f.id); const field = [...fieldsOf(f)][0]; const [fg, bg] = PILL[field] || ['#d9cbb4', '#26221f'];
      const ev = ui.vaultKey && (ui.vaultData.records.find(r => r.facultyId === f.id && r.term === term()));
      return `<a class="gcard" href="#faculty/${f.id}" style="${/^no/i.test(f.active) ? 'opacity:.5' : ''}">
        <div class="gpor" style="background:${bg || '#26221f'};color:${fg}">${f.photo ? `<img src="${f.photo}" alt="">` : `<span>${esc(initials(f))}</span>`}${ev ? `<div class="ghex">${hexagon(ev, true)}</div>` : ''}</div>
        <div class="gbody"><b class="gname">${esc(fullName(f))}</b><span class="small sub">${esc([f.rank, f.status || 'Status not set'].filter(Boolean).join(' · '))}</span>
        ${f.spec ? `<span class="small muted gspec">${esc(f.spec)}</span>` : ''}
        ${meter(h, lim, f)}<span class="row small" style="justify-content:space-between"><span class="sub">${h} of ${lim.std} hrs · ${L.status(h, lim)}</span>${d.length ? `<span class="chipd">${esc(d[0].title)}</span>` : ''}</span></div></a>`; }).join(''))()}</div>`;
}
// Years of service from the year hired: the current year minus the year hired.
const hiredYear = f => { const m = String(f.hired || '').match(/(19|20)\d\d/); return m ? +m[0] : null; };
const serviceYears = f => { const y = hiredYear(f); if (y == null) return null; const n = new Date().getFullYear() - y; return n >= 0 ? n : null; };
function tile(label, val, badge) { return `<div class="at"><div class="atl"><span>${esc(label)}</span>${badge ? `<span class="bd">${esc(badge)}</span>` : ''}</div><div class="atv" title="${esc(val)}">${esc(val || '—')}</div></div>`; }
function miniWeek(f) {
  const s = S(), R = L.rules(s.settings), H = 28, T0 = R.first, T1 = 17 * 60; const y = t => (t - T0) / 60 * H;
  const mts = L.allMeetings(s, term()).filter(m => m.o.facultyId === f.id);
  const cons = s.consult.filter(c => c.facultyId === f.id && c.term === term());
  const off = L.parseBlocks(f.unavailable).concat(s.designations.filter(d => d.facultyId === f.id).flatMap(d => L.parseBlocks(d.office)));
  const ad = L.availDays(f); if (ad) [0, 1, 2, 3, 4, 5].filter(d => !ad.includes(d)).forEach(d => off.push({ day: d, start: T0, end: T1 }));
  const col = d => `<div class="wc"><div class="wh">${L.DAYS[d]}</div><div class="wg" style="height:${y(T1)}px">
    ${off.filter(b => b.day === d).map(b => `<div class="wb off" style="top:${y(Math.max(T0, b.start))}px;height:${Math.max(0, y(Math.min(T1, b.end)) - y(Math.max(T0, b.start)) - 2)}px"></div>`).join('')}
    ${cons.filter(c => c.day === d).map(c => `<div class="wb cons" style="top:${y(c.start)}px;height:${y(c.end) - y(c.start) - 2}px">${esc(L.blockKind(c))}</div>`).join('')}
    ${mts.filter(m => m.day === d).map(m => { const [fg] = PILL[(subj(m.o.code) || {}).discipline] || ['#d9cbb4']; return `<div class="wb" style="top:${y(m.start)}px;height:${y(m.end) - y(m.start) - 2}px;background:${fg}"><b>${esc(m.o.code)}${m.kind === 'lab' ? ' lab' : ''}</b>${esc(m.o.label)}${m.room ? ' · ' + esc(m.room) : ''}</div>`; }).join('')}</div></div>`;
  const times = []; for (let t = T0; t < T1; t += 120) times.push(`<span style="top:${y(t) + 22}px">${L.fmt(t).replace(':00', '')}</span>`);
  return `<div class="week2${ad && ad.includes(5) ? ' six' : ''}"><div class="wt">${times.join('')}</div>${(ad && ad.includes(5) ? [0, 1, 2, 3, 4, 5] : [0, 1, 2, 3, 4]).map(col).join('')}</div>`;
}
function facultyProfile(id) {
  const f = facOf(id); if (!f) return `<div class="empty">Faculty member not found. <a href="#faculty">Back to faculty</a></div>`;
  const s = S(), T = term(), h = L.loadOf(s, f.id, T), lim = L.limits(s, f);
  const mine = termOfferings().filter(o => o.facultyId === f.id);
  const des = s.designations.filter(d => d.facultyId === f.id);
  const edu = s.education.filter(e => e.facultyId === f.id).sort((a, b) => degreeLevel(b.degree) - degreeLevel(a.degree) || (+b.year || 0) - (+a.year || 0));
  const aff = s.affiliations.filter(e => e.facultyId === f.id);
  const ach = s.achievements.filter(e => e.facultyId === f.id).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const act = active(); const sameRank = f.rank ? act.filter(x => x.rank === f.rank).length : 0; const sameStatus = f.status ? act.filter(x => x.status === f.status).length : 0;
  const yrs = serviceYears(f); const cons = s.consult.filter(c => c.facultyId === f.id && c.term === T);
  const specs = (f.spec || '').split(',').map(x => x.trim()).filter(Boolean);
  const ps = programState(f); const lg = programLog(f.id);
  const taught = [...taughtBefore(f.id)].sort(), quals = f.quals.filter(c => !taughtBefore(f.id).has(c));
  const pref = L.prefOf(s, f.id, T) || {};
  const logo = name => s.logos[name] ? `<img src="${s.logos[name]}" alt="">` : esc((name || '?').split(/\s+/).map(w => w[0]).join('').slice(0, 4));
  const field = [...fieldsOf(f)][0]; const [fg, bg] = PILL[field] || ['#d9cbb4', '#26221f'];
  const rec = ui.vaultKey ? (ui.vaultData.records.find(r => r.facultyId === f.id && r.term === T) || { student: null }) : null;
  return `<div class="crumb"><a href="#faculty">Faculty</a> / ${esc(f.last)}</div>
  <section class="hero" aria-labelledby="pname"><div style="min-width:0">
    <h1 class="pname" id="pname">${esc(f.first)} ${f.mi ? esc(f.mi) + '. ' : ''}${esc(f.last)}${f.post ? ', ' + esc(f.post) : ''}</h1>
    <div class="prole">${esc([f.rank, f.status || 'Status not set'].filter(Boolean).join(' · '))}${des.filter(d => d.title).map(d => `<span class="chipd">${esc(d.title)}</span>`).join('')}</div>
    <div class="edu">${edu.length ? edu.map(e => `<div><button class="lg ${s.logos[e.school] ? 'has' : ''} ${(s.logoMeta[e.school] || {}).dark ? 'ondark' : ''}" data-act="logo" data-name="${esc(e.school)}" title="Upload the ${esc(e.school)} logo">${logo(e.school)}</button><button class="degree" data-act="rec" data-coll="education" data-rid="${e.id}" title="${esc(e.thesis ? 'Thesis: ' + e.thesis + ' · ' : '')}Click to edit"><b>${esc(e.degree)}</b>${e.major ? `<span class="sub">, ${esc(e.major)}</span>` : ''}<span class="muted"> · </span>${esc(e.school)}${e.year ? `<span class="muted"> · ${esc(e.year)}</span>` : ''}</button></div>`).join('') : `<div class="muted">No education recorded. <button class="linkbtn" data-act="rec" data-coll="education" data-fid="${f.id}">Add a degree</button></div>`}</div>
    <div class="kpis"><div><div class="kv">${h} <span class="kvs">of ${lim.std} hrs</span></div><div class="kl">Load, ${esc(T)} · ${L.status(h, lim)}${lim.deload ? ` · ${lim.deload} hrs deloading` : ''}</div><div style="margin-top:12px">${meter(h, lim, f)}</div></div>
      <div><div class="kv2 ${ps.cls}">${esc(ps.text)}</div><div class="kl">Faculty program</div>
        <div class="row" style="margin-top:10px"><a class="btn main" href="#print/${f.id}">Print program</a><a class="btn" href="${esc(emailUrl(f))}" target="_blank" rel="noopener" data-act="emailed" data-id="${f.id}">Draft email</a>
        <label class="check small"><input type="checkbox" data-signed="${f.id}" ${lg.signed && !ps.changed ? 'checked' : ''} ${lg.hash && !ps.changed ? '' : 'disabled'}> Signed</label></div></div></div>
    <div class="row" style="justify-content:space-between;margin:18px 0 10px"><b style="font-weight:600">Profile</b><button class="btn sm" data-act="editfac" data-id="${f.id}">Edit details</button></div>
    <div class="ats">${tile('Service', yrs == null ? 'Year hired not set' : yrs + (yrs === 1 ? ' year' : ' years'), hiredYear(f) ? 'since ' + hiredYear(f) : '')}${tile('Specialization', specs[0] || 'Not set', specs.length > 1 ? '+' + (specs.length - 1) : '')}${tile('Preparations', plural(new Set(mine.map(o => o.code)).size, 'subject'))}${tile('Ends by', L.fmt(lim.latest))}
      ${tile('Consultation', cons.filter(c => L.blockKind(c) === 'Consultation').map(c => L.DAYS[c.day] + ' ' + L.fmt(c.start)).join(', ') || 'Not set yet')}${tile('Office hours', des.map(d => d.office).filter(Boolean).join('; ') || 'None')}${tile('Rank', f.rank || 'Not set', sameRank ? sameRank + ' of ' + act.length : '')}${tile('Status', f.status || 'Not set', sameStatus ? sameStatus + ' of ' + act.length : '')}</div>
  </div>
  <div class="por" style="background:${bg || '#1e1b18'};color:${fg}">${f.photo ? `<img src="${f.photo}" alt="Portrait of ${esc(f.first)} ${esc(f.last)}">` : `<span>${esc(initials(f))}</span>`}<div class="porbtns"><label class="porbtn">${f.photo ? 'Change portrait' : 'Add a portrait'}<input type="file" accept="image/*" data-photo="${f.id}" hidden></label>${f.photo ? `<button class="porbtn" data-act="recrop" data-id="${f.id}">Adjust crop</button><button class="porbtn" data-act="delphoto" data-id="${f.id}">Remove</button>` : ''}</div></div></section>
  <div class="two">
    <section class="card"><div class="ch"><h2>This week</h2><span class="small muted">${plural(mine.length, 'class', 'classes')} · ${h} contact hrs${cons.length ? ' · ' + cons.reduce((a, c) => a + (c.end - c.start) / 60, 0) + ' consultation hrs' : ''}</span></div>${miniWeek(f)}</section>
    <section class="card"><div class="ch"><h2>Teaching</h2></div>
      <div><div class="lbl">Taught before · learned from loading</div><div class="pls">${taught.map(c => pill(c)).join('') || '<span class="small muted">Nothing yet. Subjects you assign on Loading appear here.</span>'}</div></div>
      <div><div class="lbl">Qualified</div><div class="pls">${quals.map(c => `<span class="qp">${pill(c)}<button class="x" data-act="unqual" data-id="${f.id}" data-code="${esc(c)}" aria-label="Remove ${esc(c)}">×</button></span>`).join('') || '<span class="small muted">None added.</span>'}</div></div>
      <div><div class="lbl">Preferences, ${esc(T)}</div><div class="pls">${[pref.c1 && '1st choice · ' + pref.c1, pref.c2 && '2nd · ' + pref.c2, pref.c3 && '3rd · ' + pref.c3, pref.days, pref.times].filter(Boolean).map(x => `<span class="src">${esc(x)}</span>`).join('') || '<span class="small muted">None. Set them under Edit details.</span>'}</div></div>
      <div class="addq"><input list="subjlist" data-addqual="${f.id}" placeholder="Add a subject they can teach" aria-label="Add a subject they can teach"><datalist id="subjlist">${s.subjects.filter(x => !f.quals.includes(x.code)).map(x => `<option value="${esc(x.code)}">${esc(x.title)}</option>`).join('')}</datalist></div>
    </section></div>
  <div class="three">
    ${des.map(d => `<section class="card"><div class="fd"><span>${esc(fmtDate(d.start))}${d.end ? ' – ' + esc(fmtDate(d.end)) : ''}</span><span class="src">Designation</span></div><h3>${esc(d.title || 'Untitled designation')}</h3><p>${d.deload ? d.deload + ' hrs deloading. ' : ''}${d.office ? 'Office hours ' + esc(d.office) + '.' : ''}</p>${d.memo ? `<span class="small muted">Memo ${esc(d.memo)}</span>` : '<span class="small warn">Memo number not recorded</span>'}</section>`).join('')}
    ${aff.map(e => `<section class="card"><div class="fd"><span>${e.since ? 'Since ' + esc(e.since) : ''}</span><span class="src">Affiliation</span></div><div class="row" style="flex-wrap:nowrap"><button class="lg lg2 ${s.logos[e.org] ? 'has' : ''} ${(s.logoMeta[e.org] || {}).dark ? 'ondark' : ''}" data-act="logo" data-name="${esc(e.org)}" title="Upload the ${esc(e.org)} logo">${logo(e.org)}</button><h3>${esc(e.org)}</h3></div><p>${esc(e.role || '')}</p><div class="row"><button class="btn quiet sm" data-act="rec" data-coll="affiliations" data-rid="${e.id}">Edit</button></div></section>`).join('')}
    ${ach.map(e => `<section class="card"><div class="fd"><span>${esc(fmtDate(e.date))}</span><span class="src">${esc(e.kind || 'Achievement')}</span></div><h3>${esc(e.title)}</h3><p>${esc(e.detail || '')}</p><div class="row"><button class="btn quiet sm" data-act="rec" data-coll="achievements" data-rid="${e.id}">Edit</button></div></section>`).join('')}
    <section class="card"><div class="fd"><span>${ach.length ? ach.length + ' recorded' : 'No entries yet'}</span><span class="src">Records</span></div><h3>Research, extension, training and affiliations</h3><p>Papers, presentations, trainings, awards, extension work and memberships, for AACCUP Area II evidence.</p><div class="row"><button class="add" data-act="rec" data-coll="achievements" data-fid="${f.id}">Add an achievement</button><button class="add" data-act="rec" data-coll="affiliations" data-fid="${f.id}">Add an affiliation</button><button class="add" data-act="rec" data-coll="education" data-fid="${f.id}">Add a degree</button></div></section>
    <section class="card"><div class="fd"><span>${rec ? esc(T) : 'Locked'}</span><span class="src">Evaluation</span></div>${rec ? `<h3>Ratings</h3>${hexagon(rec)}<p class="small">Supervisor ${rec.supervisor ?? '—'} · Peer ${rec.peer ?? '—'}</p>` : `<h3>Ratings and hexagon</h3><p>Shown here only while the Evaluation page is unlocked on this device.</p><a class="btn" href="#evaluation" style="align-self:flex-start">Unlock</a>`}</section>
  </div>`;
}
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's');
const fmtDate = d => { if (!d) return ''; const t = Date.parse(d); return isNaN(t) ? String(d) : new Date(t).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }); };
const REC = {
  education: { title: 'Degree', fields: [['degree', 'Degree, e.g. MSc Biology'], ['major', 'Major or specialization (optional)'], ['school', 'School'], ['year', 'Year finished'], ['thesis', 'Thesis or dissertation title (optional)']] },
  affiliations: { title: 'Affiliation', fields: [['org', 'Organization'], ['role', 'Role or membership'], ['since', 'Member since']] },
  achievements: { title: 'Achievement', fields: [['kind', 'Type', ['Research', 'Presentation', 'Extension', 'Training', 'Award', 'License', 'Other']], ['title', 'Title'], ['date', 'Date', 'date'], ['detail', 'Details and evidence file name']] },
};
function recordDialog(coll, rid, fid) {
  const spec = REC[coll]; const cur = rid ? S()[coll].find(x => x.id === rid) : { facultyId: fid };
  dlg.innerHTML = `<form method="dialog" style="display:flex;flex-direction:column;gap:14px"><h2>${rid ? 'Edit' : 'Add'} ${spec.title.toLowerCase()}</h2><div class="form" style="grid-template-columns:1fr">${spec.fields.map(([k, l, t]) => Array.isArray(t) ? `<label class="f">${l}<select name="${k}">${t.map(v => `<option ${cur[k] === v ? 'selected' : ''}>${v}</option>`).join('')}</select></label>` : `<label class="f">${l}<input name="${k}" type="${t || 'text'}" value="${esc(cur[k] || '')}"></label>`).join('')}</div>
    <div class="row" style="justify-content:space-between">${rid ? '<button class="btn quiet danger" value="delete">Remove</button>' : '<span></span>'}<div class="row"><button class="btn quiet" value="cancel">Cancel</button><button class="btn main" value="save">Save</button></div></div></form>`;
  dlg.onclose = () => { const v = dlg.returnValue; const data = Object.fromEntries(new FormData(dlg.querySelector('form'))); dlg.onclose = null;
    if (v === 'save') update(s => { if (rid) Object.assign(s[coll].find(x => x.id === rid), data); else s[coll].push({ id: uid(), facultyId: fid, ...data }); }, 'Save ' + spec.title.toLowerCase());
    if (v === 'delete' && confirm('Remove this ' + spec.title.toLowerCase() + '?')) update(s => { s[coll] = s[coll].filter(x => x.id !== rid); }, 'Remove ' + spec.title.toLowerCase()); };
  dlg.showModal();
}
// Details, preferences and designations in one panel, so the profile stays a page you read.
function editDialog(fid, refresh) {
  const f = facOf(fid); if (!f) { if (dlg.open) dlg.close(); return; } const di = S().designations.map((d, i) => [d, i]).filter(([d]) => d.facultyId === fid);
  dlg.classList.add('side');
  dlg.innerHTML = `<div style="display:flex;flex-direction:column;gap:16px"><div class="row" style="justify-content:space-between"><h2>Edit details</h2><button class="btn quiet sm" data-close>Done</button></div>
    <p class="small muted" style="margin:0">Changes save as you leave each field.</p>
    <div class="form" style="grid-template-columns:1fr 1fr">${FAC_FIELDS.filter(([k]) => k !== 'days' || L.isPartTime(f)).map(([k, l, t]) => t === 'days' ? `<div class="f">${l}<div class="dayseg" role="group" aria-label="${l}">${L.DAYS.map((d, i) => `<button type="button" class="dchip" data-act="facday" data-id="${fid}" data-day="${i}" aria-pressed="${(L.availDays(f) || []).includes(i)}">${d}</button>`).join('')}</div></div>` : Array.isArray(t) ? `<label class="f">${l}<select data-fac="${fid}" data-k="${k}">${t.map(v => `<option ${String(f[k] || '') === v ? 'selected' : ''} value="${v}">${v || 'Not set'}</option>`).join('')}</select></label>` : `<label class="f">${l}<input data-fac="${fid}" data-k="${k}" type="${t || 'text'}" value="${esc(f[k])}"></label>`).join('')}</div>
    ${prefPanel(f)}
    <section class="panel"><div class="ph"><h3>Designations</h3><button class="btn sm" data-act="adddes" data-id="${fid}">Add</button></div>
      ${di.length ? di.map(([d, i]) => `<div class="card form" style="grid-template-columns:1fr 1fr">${[['title', 'Designation'], ['deload', 'Deloading hours', 'number'], ['office', 'Office-hour blocks'], ['memo', 'Memo no.'], ['start', 'Start', 'date'], ['end', 'End', 'date']].map(([k, l, t]) => `<label class="f">${l}<input data-coll="designations" data-i="${i}" data-k="${k}" type="${t || 'text'}" value="${esc(d[k])}"></label>`).join('')}<div><button class="btn quiet sm danger" data-act="delrow" data-coll="designations" data-i="${i}">Remove designation</button></div></div>`).join('') : '<p class="muted small" style="margin:0">None. Deloading hours lower the teaching standard and cap.</p>'}</section>
    <section class="panel"><h3>Remove from PLATE</h3><p class="small sub" style="margin:0">To keep the record, set Active to No instead. Deleting sends this term's classes back to Leftovers.</p><div><button class="btn danger" data-act="delfac" data-id="${fid}">Delete faculty member</button></div></section></div>`;
  if (refresh) return;
  dlg.onclick = e => { if (e.target.closest('[data-close]')) dlg.close(); };
  dlg.onclose = () => { dlg.classList.remove('side'); dlg.onclick = null; dlg.onclose = null; ui.editing = null; render(); };
  ui.editing = fid; dlg.showModal();
}
// Doctorate first, then master's, then bachelor's.
function degreeLevel(d) { const x = String(d || '').toLowerCase(); return /ph\.?\s?d|doctor|ed\.?\s?d|d\.?p\.?a|dsc/.test(x) ? 3 : /^m|master|\bms|\bma\b|mba|mat\b|maed/.test(x) ? 2 : /^b|bachelor/.test(x) ? 1 : 0; }
// A logo that is mostly dark would vanish on PLATE's dark cards, so it gets a soft light disc. Light or colorful logos sit on the card as they are.
function isDarkLogo(url) {
  return new Promise(ok => { const img = new Image(); img.onload = () => { const n = 48; const c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'); g.drawImage(img, 0, 0, n, n);
    const d = g.getImageData(0, 0, n, n).data; let sum = 0, cnt = 0, sat = 0;
    for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 40) continue; const r = d[i] / 255, gg = d[i + 1] / 255, b = d[i + 2] / 255; sum += 0.2126 * r + 0.7152 * gg + 0.0722 * b; sat += Math.max(r, gg, b) - Math.min(r, gg, b); cnt++; }
    ok(cnt > 0 && sum / cnt < 0.38 && sat / cnt < 0.35); }; img.onerror = () => ok(false); img.src = url; });
}
// A servicing request named a subject PLATE does not have yet: ask for its hours now, since they set the load.
const guessDisc = c => /^CHEM/i.test(c) ? 'Chemistry' : /^PHYS/i.test(c) ? 'Physics' : /^(ENV|ES|EM|PEE|CES)/i.test(c) ? 'Environmental science' : /^(THESIS|RES|MOR)/i.test(c) ? 'Research' : /^(BIO|ZOO|BOT|MICRO|GEN|ECO|EVO|PHYSIO|ANA)/i.test(c) ? 'Biology' : 'General education';
function newSubjectDialog(code, req) {
  const sem = L.semOf(term());
  dlg.innerHTML = `<form method="dialog" style="display:flex;flex-direction:column;gap:14px"><h2>New subject: ${esc(code)}</h2>
    <p class="small muted" style="margin:0">${esc(code)} is not in your subjects yet. Its hours decide how much load each section adds.</p>
    <div class="form" style="grid-template-columns:1fr 1fr">
      <label class="f" style="grid-column:1/-1">Title<input name="title" required></label>
      <label class="f">Lecture hours a week<input name="lec" type="number" step="0.5" min="0" value="3"></label>
      <label class="f">Lab hours a week<input name="lab" type="number" step="0.5" min="0" value="0"></label>
      <label class="f">Units<input name="units" type="number" step="0.5" min="0" value="3"></label>
      <label class="f">Discipline<select name="discipline">${Object.keys(PILL).map(d => `<option ${d === guessDisc(code) ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select></label>
      <label class="f">Owning college<input name="college" value="${esc(req && req.college || '')}"></label>
      <label class="f">Semester offered<select name="sem">${['1st', '2nd', 'Both', 'Summer'].map(v => `<option ${v === sem ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
    </div>
    <div class="row" style="justify-content:flex-end"><button class="btn quiet" value="later" formnovalidate>Fill in later</button><button class="btn main" value="save">Add subject</button></div></form>`;
  dlg.onclose = () => {
    dlg.onclose = null; const d = Object.fromEntries(new FormData(dlg.querySelector('form')));
    const saved = dlg.returnValue === 'save';
    update(s => {
      if (s.subjects.some(x => x.code === code)) return;
      s.subjects.push({ code, title: d.title || '', lec: +d.lec || 0, lab: +d.lab || 0, units: +d.units || 0, discipline: d.discipline, college: d.college, sem: d.sem, split: '', roomType: (+d.lab || 0) > 0 ? 'Lab or near-lab room' : 'Lecture', notes: saved ? '' : 'Needs details: check the hours.', ...(saved ? {} : { needsDetails: true }) });
      syncOfferings(s);
    }, 'Add subject ' + code);
    toast(saved ? code + ' added to subjects.' : code + ' added with 3 lecture hours. Check its details under Term → Subjects.');
  };
  dlg.showModal();
}
// Distribute: split the open sections of one subject among the faculty who have taught it or are qualified,
// neediest first, nobody over cap. You adjust the counts, then assign in one step.
function distributeDialog(code) {
  const s = S(), T = term();
  const secs = termOfferings().filter(o => !o.facultyId && !o.handoff && o.code === code).sort((a, b) => String(a.requestId || a.sectionId).localeCompare(String(b.requestId || b.sectionId)) || (a.slot ?? 0) - (b.slot ?? 0) || a.label.localeCompare(b.label));
  const free = active().filter(f => !isLocked(f.id));
  let cands = free.filter(f => taughtBefore(f.id).has(code) || f.quals.includes(code));
  const basis = cands.length ? 'have taught or are qualified for' : 'work in the same field as';
  if (!cands.length) cands = free.filter(f => fieldsOf(f).has((subj(code) || {}).discipline));
  if (!cands.length) cands = free;
  const plan = L.distribute(s, T, secs, cands, (o, f) => !!fixedClash(o, f)).filter(p => p.ids.length || p.before < p.lim.std).sort((a, b) => b.ids.length - a.ids.length || a.f.last.localeCompare(b.f.last));
  const rows = plan.map(p => ({ f: p.f, n: p.ids.length, before: p.before, lim: p.lim }));
  const h = hrs(secs[0] || { code });
  const allot = () => { let k = 0; return rows.map(r => { const ids = secs.slice(k, k + r.n).map(o => o.id); k += r.n; return ids; }); };
  const draw = () => {
    const total = rows.reduce((x, r) => x + r.n, 0); const sets = allot();
    dlg.innerHTML = `<form method="dialog" style="display:flex;flex-direction:column;gap:14px"><h2>Distribute ${esc(code)}</h2>
      <p class="small muted" style="margin:0">${secs.length} open sections, ${h} hrs each. Proposed among faculty who ${basis} ${esc(code)}, neediest first, nobody over cap. Sections stay in order, so a program's sections stay together.</p>
      <table class="t"><thead><tr><th>Faculty</th><th class="n">Now</th><th style="text-align:center">Sections</th><th class="n">After</th><th>Gets</th></tr></thead><tbody>${rows.map((r, i) => { const after = r.before + r.n * h; const over = after > r.lim.cap; const ids = sets[i]; const clashes = ids.filter(id => fixedClash(S().offerings.find(o => o.id === id), r.f)).length;
        return `<tr><td>${avatar(r.f)} ${esc(fullName(r.f))}</td><td class="n">${r.before}</td><td style="text-align:center;white-space:nowrap"><button type="button" class="btn quiet sm" data-dn="${i}" aria-label="One fewer">−</button> <b class="tab">${r.n}</b> <button type="button" class="btn quiet sm" data-up="${i}" aria-label="One more">+</button></td><td class="n ${over ? 'err' : ''}" style="white-space:nowrap">${after} / ${r.lim.std}</td><td class="small sub">${ids.map(id => esc(S().offerings.find(o => o.id === id).label)).join(', ')}${over ? '<div class="err">Above the cap of ' + r.lim.cap + '</div>' : ''}${clashes ? `<div class="err">${clashes} with a fixed-time clash</div>` : ''}</td></tr>`; }).join('')}</tbody></table>
      <div class="row" style="justify-content:space-between"><span class="small ${total < secs.length ? 'warn' : 'ok'}">${total} of ${secs.length} sections placed${total < secs.length ? ' · the rest stay open' : ''}</span>
      <div class="row"><button class="btn quiet" value="cancel">Cancel</button><button class="btn main" value="save" ${total ? '' : 'disabled'}>Assign ${total} ${total === 1 ? 'section' : 'sections'}</button></div></div></form>`;
  };
  if (!secs.length) return;
  draw();
  dlg.onclick = e => { const b = e.target.closest('button'); if (!b) return; const total = rows.reduce((x, r) => x + r.n, 0);
    if (b.dataset.up != null && total < secs.length) { rows[+b.dataset.up].n++; draw(); }
    if (b.dataset.dn != null && rows[+b.dataset.dn].n > 0) { rows[+b.dataset.dn].n--; draw(); } };
  dlg.onclose = () => { dlg.onclick = dlg.onclose = null; if (dlg.returnValue !== 'save') return; const sets = allot(); let n = 0;
    ui.stagger = true; update(st => rows.forEach((r, i) => sets[i].forEach(id => { st.offerings.find(o => o.id === id).facultyId = r.f.id; n++; })), 'Distribute ' + code);
    ui.ticked = []; toast(`Assigned ${n} ${code} sections to ${rows.filter(r => r.n).length} faculty members.`); };
  dlg.showModal();
}
// Lectures used to be split into 1.5-hour halves by default. Join those into one straight session once:
// in place when the joined time breaks no rule, otherwise the lecture goes back to Needs times for Generate.
function joinOldSplits(s) {
  splitPureLectures(s); joinTwoHourLectures(s);
  if (s.joinedLectures) return; let changed = 0;
  for (const o of s.offerings) {
    if (o.lecSplit || !((+(L.bySubject(s)[o.code] || {}).lab || 0) > 0)) continue; const lecs = (o.meetings || []).filter(m => m.kind === 'lec'); if (lecs.length < 2) continue;
    const lecMins = (+(L.bySubject(s)[o.code] || {}).lec || 0) * 60; if (!lecMins) continue;
    const first = lecs.slice().sort((x, y) => x.day - y.day || x.start - y.start)[0];
    const rest = (o.meetings || []).filter(m => m.kind !== 'lec');
    const joined = { ...first, end: first.start + lecMins };
    o.meetings = rest;
    if (!L.checkMeeting(s, o, joined).some(x => x.level === 'error')) o.meetings = [joined].concat(rest);
    changed++;
  }
  s.joinedLectures = true; if (changed) persist();
}
// 2-hour lectures now run straight: join old 1-hour halves once, keeping the first half's time when the joined
// session breaks no rule, otherwise the lecture waits under Needs times. Classes split by hand stay split.
function joinTwoHourLectures(s) {
  if (s.joinedTwoHour) return; let changed = 0; const sj = L.bySubject(s);
  for (const o of s.offerings) {
    const sub = sj[o.code]; if (!sub || o.kind === 'in' || o.lecSplit != null || (+sub.lec || 0) !== 2) continue;
    const lecs = (o.meetings || []).filter(m => m.kind === 'lec'); if (lecs.length < 2) continue;
    const first = lecs.slice().sort((x, y) => x.day - y.day || x.start - y.start)[0]; const rest = o.meetings.filter(m => m.kind !== 'lec');
    const joined = { ...first, end: first.start + 120 }; o.meetings = rest;
    if (!L.checkMeeting(s, o, joined).some(x => x.level === 'error')) o.meetings = [joined].concat(rest);
    changed++;
  }
  s.joinedTwoHour = true; if (changed) persist();
}
// Lecture-only classes that were joined into one 3-hour session go back to two sessions once: the first half keeps
// the time, the second goes to the same time on another day where it fits, or waits under Needs times.
function splitPureLectures(s) {
  if (s.splitPureLec) return; let changed = 0; const sj = L.bySubject(s);
  for (const o of s.offerings) {
    const sub = sj[o.code]; if (!sub || o.kind === 'in' || o.lecSplit != null || (+sub.lab || 0) > 0 || (+sub.lec || 0) <= 2) continue;
    const lecs = (o.meetings || []).filter(m => m.kind === 'lec'); if (lecs.length !== 1 || lecs[0].end - lecs[0].start < (+sub.lec) * 60) continue;
    const half = (+sub.lec) * 30, first = { ...lecs[0], end: lecs[0].start + half };
    o.meetings = [first].concat((o.meetings || []).filter(m => m.kind !== 'lec'));
    for (const dd of [2, 1, 3, 4].map(k => (first.day + k) % 5)) { const other = { ...first, day: dd }; if (!L.checkMeeting(s, o, other).some(x => x.level === 'error')) { o.meetings.splice(1, 0, other); break; } }
    changed++;
  }
  s.splitPureLec = true; if (changed) persist();
}
// Portrait cropper: every portrait comes out 3:4 at 600 × 800, with a face guide so heads line up across the gallery.
function cropPortrait(src, fid) {
  const W = 360, H = 480, OUT_W = 600, OUT_H = 800;
  const img = new Image();
  img.onerror = () => alert('That file is not an image PLATE can read.');
  img.onload = () => {
    const min = Math.max(W / img.width, H / img.height); let k = min, x = (W - img.width * k) / 2, y = (H - img.height * k) / 2;
    dlg.innerHTML = `<form method="dialog" style="display:flex;flex-direction:column;gap:12px;align-items:center"><h2 style="align-self:flex-start">Crop portrait</h2>
      <p class="small muted" style="margin:0;align-self:flex-start">Drag to move. Use the slider or scroll to zoom. Fit the face inside the oval with the eyes on the line.</p>
      <canvas id="crop" width="${W}" height="${H}" style="border-radius:12px;cursor:grab;touch-action:none;background:#000"></canvas>
      <label class="row small sub" style="width:${W}px">Zoom <input id="zoom" type="range" min="1" max="4" step="0.01" value="1" style="flex:1"></label>
      <div class="row" style="justify-content:flex-end;width:100%"><button class="btn quiet" value="cancel">Cancel</button><button class="btn main" value="save">Use photo</button></div></form>`;
    const cv = $('#crop'), g = cv.getContext('2d'), zoom = $('#zoom');
    const clamp = () => { x = Math.min(0, Math.max(W - img.width * k, x)); y = Math.min(0, Math.max(H - img.height * k, y)); };
    const draw = () => {
      clamp(); g.clearRect(0, 0, W, H); g.drawImage(img, x, y, img.width * k, img.height * k);
      g.save(); g.strokeStyle = 'rgba(245,165,36,0.9)'; g.setLineDash([6, 5]); g.lineWidth = 1.5;
      g.beginPath(); g.ellipse(W / 2, H * 0.38, W * 0.24, H * 0.21, 0, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.moveTo(W * 0.3, H * 0.34); g.lineTo(W * 0.7, H * 0.34); g.stroke(); g.restore();
    };
    const zoomTo = (nk, cx = W / 2, cy = H / 2) => { nk = Math.max(min, Math.min(min * 4, nk)); x = cx - (cx - x) * nk / k; y = cy - (cy - y) * nk / k; k = nk; zoom.value = k / min; draw(); };
    zoom.oninput = () => zoomTo(min * +zoom.value);
    cv.onwheel = e => { e.preventDefault(); const r = cv.getBoundingClientRect(); zoomTo(k * (e.deltaY < 0 ? 1.06 : 1 / 1.06), e.clientX - r.left, e.clientY - r.top); };
    let drag = null;
    cv.onpointerdown = e => { drag = [e.clientX - x, e.clientY - y]; cv.setPointerCapture(e.pointerId); cv.style.cursor = 'grabbing'; };
    cv.onpointermove = e => { if (!drag) return; x = e.clientX - drag[0]; y = e.clientY - drag[1]; draw(); };
    cv.onpointerup = () => { drag = null; cv.style.cursor = 'grab'; };
    draw();
    dlg.onclose = () => {
      dlg.onclose = null;
      if (dlg.returnValue === 'save') {
        const out = document.createElement('canvas'); out.width = OUT_W; out.height = OUT_H; const s = OUT_W / W;
        out.getContext('2d').drawImage(img, x * s, y * s, img.width * k * s, img.height * k * s);
        const url = out.toDataURL('image/jpeg', 0.85);
        update(st => { st.faculty.find(f => f.id === fid).photo = url; }, 'Add portrait');
      }
      if (src.startsWith('blob:')) URL.revokeObjectURL(src);
    };
    dlg.showModal();
  };
  img.src = src;
}
// Shrink an uploaded image so backups stay small.
function shrink(file, max, type = 'image/jpeg') {
  return new Promise((ok, bad) => { const img = new Image(); img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(img.src); ok(c.toDataURL(type, 0.85)); }; img.onerror = () => bad(new Error('That file is not an image PLATE can read.')); img.src = URL.createObjectURL(file); });
}

// ---------- Print ----------
// ---------- Printing: the university's document template (legal size, Cambria) ----------
const termParts = t => { const y = String(t).match(/(\d{4})\s*-\s*(\d{4})/); const s = L.semOf(t); return { ay: y ? y[1] + '–' + y[2] : '', sem: s === 'Summer' ? 'Summer' : s + ' Semester' }; };
// Header and footer as laid out in the university template: name block with the seal and Bagong Pilipinas mark,
// the college line with its logo, and the campus and contact footer.
function instHeader() {
  const h = String(S().printCfg.header || '').split('\n'); const [l1, l2, l3, l4] = [0, 1, 2, 3].map(i => esc((h[i] || '').trim()));
  return `<div class="ihead"><div class="itop"><div class="iname"><div class="irep">${l1}</div><div class="iuni">${l2}</div><div class="iformer">${l3}</div></div>
    <div class="imarks"><img src="img/seal.jpg" alt="Pampanga State University seal"><img src="img/bagong-pilipinas.png" alt="Bagong Pilipinas"></div></div>
    <div class="icol"><img src="img/cas.png" alt="College of Arts and Sciences logo">${l4}</div></div>`;
}
function instFooter() {
  const lines = String(S().printCfg.footer || '').split('\n').filter(x => x.trim());
  const fmt = l => esc(l).split(' • ').map(seg => seg.replace(/^([^|]+\|)/, '<b>$1</b>')).join(' <b>•</b> ');
  return `<div class="ifoot">${lines.map((l, i) => i === 0 ? `<div class="icampus">${esc(l).replace(/•/g, '<span>•</span>')}</div>` : `<div>${fmt(l)}</div>`).join('')}</div>`;
}
function printPanel() {
  const p = S().printCfg;
  return `<div class="cols"><section class="panel" style="flex:1"><h3>Header and footer on every printout</h3><p class="small muted" style="margin:0">From the university template: Cambria for the body, legal size (8.5 × 13 in). The seal, Bagong Pilipinas mark and college logo come from the template.</p>
    <label class="f">Header lines (republic, university, former name, college)<textarea data-printcfg="header" rows="4">${esc(p.header)}</textarea></label>
    <label class="f">Footer lines (campuses, then office and contact lines; text before "|" prints bold)<textarea data-printcfg="footer" rows="4">${esc(p.footer)}</textarea></label></section>
    <section class="panel" style="flex:1.2"><h3>Preview</h3><div class="print preview"><div class="sheet" style="min-height:0">${instHeader()}<div class="dtitle"><b>Faculty Program</b></div><p style="height:100px"></p>${instFooter()}</div></div></section></div>`;
}
// One printed document: the header repeats at the top of every page, the footer at the bottom.
function doc(title, body, sub, tag) {
  return `<div class="sheet"><table class="doc"><thead><tr><td>${instHeader()}</td></tr></thead><tfoot><tr><td><div class="footspace"></div></td></tr></tfoot><tbody><tr><td>${tag ? `<div class="dtag">${esc(tag)}</div>` : ''}<div class="dtitle"><b>${esc(title)}</b>${sub === false ? '' : `<br>${esc(sub || term())}`}</div>${body}</td></tr></tbody></table><div class="sfoot">${instFooter()}</div></div>`;
}
const printBox = (inner, preview) => `<div class="print${preview ? ' preview' : ''}">${inner}<div class="pfoot">${instFooter()}</div></div>`;
function signatory(k) { const st = S().settings; const parts = (st[k] || '').split(/,\s*/); let n = parts.shift() || ''; while (parts.length && /^([A-Z]{2,5}|[A-Za-z]+\.[A-Za-z.]*|MSc|MA|MS|PhD|EdD|DPA)$/.test(parts[0])) n += ', ' + parts.shift(); return `<div class="sigbox"><span>${esc(k)}:</span><div class="line"><b>${esc(n)}</b><br>${esc(parts.join(', '))}</div></div>`; }
// Timetable in 30-minute blocks, 7:00 AM to 6:00 PM, Monday to Saturday.
// show: what each cell names besides the subject: 'room', 'faculty' or 'both'.
function printWeek(meets, show) {
  const step = 30, start = 7 * 60, end = 18 * 60, days = 6; const taken = {}; let rows = '';
  const short = t => L.fmt(t).replace(/ (AM|PM)$/, '');
  for (let t = start; t < end; t += step) {
    let tr = `<tr><th class="tcol">${short(t)}–${short(t + step)}</th>`;
    for (let d = 0; d < days; d++) {
      if (taken[d + ':' + t]) continue;
      const m = meets.find(x => x.day === d && x.start <= t && t < x.end && (x.start >= t || t === start));
      if (!m) { tr += '<td></td>'; continue; }
      const span = Math.max(1, Math.ceil((Math.min(m.end, end) - t) / step));
      for (let k = 1; k < span; k++) taken[d + ':' + (t + k * step)] = 1;
      const who = m.cons ? '' : m.o.kind === 'in' ? m.o.provider + (m.o.theirFaculty ? ' · ' + m.o.theirFaculty : '') : [show !== 'faculty' && (m.room || (m.o.kind === 'svc' ? m.o.college : '')), show !== 'room' && facOf(m.o.facultyId) && facOf(m.o.facultyId).last].filter(Boolean).join(' · ');
      tr += m.cons ? `<td rowspan="${span}" class="pc cons">${esc(L.blockKind(m))}</td>` : `<td rowspan="${span}" class="pc${m.o.kind === 'in' ? ' pin' : ''}"><b>${esc(m.o.code)}${m.kind === 'lab' ? ' (lab)' : ''}</b><br>${m.o.kind === 'in' ? '' : esc(m.o.label)}${who ? (m.o.kind === 'in' ? '' : '<br>') + esc(who) : ''}</td>`;
    }
    rows += tr + '</tr>';
  }
  return `<table class="pweek"><thead><tr><th class="tcol">Time</th>${L.DAYS.slice(0, days).map(d => `<th>${d}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>`;
}
// The faculty program. copy: 'filing' (no conforme) or 'faculty' (with conforme).
function programSheet(f, copy) {
  const st = S().settings, T = term(), tp = termParts(T);
  const mine = termOfferings().filter(o => o.facultyId === f.id).sort((a, b) => a.code.localeCompare(b.code) || a.label.localeCompare(b.label));
  const lim = L.limits(S(), f);
  const lec = mine.reduce((a, o) => a + (+(subj(o.code) || {}).lec || 0), 0), lab = mine.reduce((a, o) => a + (+(subj(o.code) || {}).lab || 0), 0);
  const units = mine.reduce((a, o) => a + (+(subj(o.code) || {}).units || 0), 0), preps = new Set(mine.map(o => o.code)).size;
  const cons = S().consult.filter(c => c.facultyId === f.id && c.term === T);
  const des = S().designations.filter(d => d.facultyId === f.id && d.title);
  const name = `${esc(f.first)} ${f.mi ? esc(f.mi) + '. ' : ''}${esc(f.last)}${f.post ? ', ' + esc(f.post) : ''}`;
  const rows = mine.map(o => { const s = subj(o.code) || {}; const ms = (o.meetings || []).slice().sort((a, b) => a.day - b.day || a.start - b.start);
    return `<tr><td>${esc(o.code)}</td><td>${esc(s.title || '')}</td><td>${esc(o.label)}${o.kind === 'svc' ? ' (' + esc(o.college) + ')' : ''}</td><td>${ms.map(m => L.DAYS[m.day]).join('<br>') || '—'}</td><td class="nw">${ms.map(m => L.fmt(m.start) + '–' + L.fmt(m.end)).join('<br>') || 'To be set'}</td><td>${ms.map(m => esc(m.room || (o.kind === 'svc' ? 'Receiving college' : '—'))).join('<br>')}</td><td class="c">${s.lec || 0}</td><td class="c">${s.lab || 0}</td><td class="c">${s.units || ''}</td></tr>`; }).join('');
  const consRow = ['Consultation', 'Research', 'Extension'].map(k => { const cs = cons.filter(c => L.blockKind(c) === k).sort((x, y) => x.day - y.day); return cs.length ? `<tr><td colspan="3"><i>${k === 'Consultation' ? 'Consultation hours' : k}</i></td><td>${cs.map(c => L.DAYS[c.day]).join('<br>')}</td><td class="nw">${cs.map(c => L.fmt(c.start) + '–' + L.fmt(c.end)).join('<br>')}</td><td colspan="4"></td></tr>` : ''; }).join('');
  const meets = mine.flatMap(o => (o.meetings || []).map(m => ({ ...m, o }))).concat(cons.map(c => ({ ...c, cons: true })));
  const signers = ['Prepared by', 'Noted by', 'Recommending approval', 'Approved by'].filter(k => st[k]).map(signatory).join('');
  const conforme = `<div class="sigbox"><span>Conforme:</span><div class="line"><b>${name}</b><br>${esc(f.rank || 'Faculty')}</div></div>`;
  const body = `<table class="pinfo"><tbody>
      <tr><th>Name</th><td><b>${name}</b></td><th>Academic Year</th><td>${esc(tp.ay)}</td></tr>
      <tr><th>Academic rank</th><td>${esc(f.rank || '')}</td><th>Semester</th><td>${esc(tp.sem)}</td></tr>
      <tr><th>Status</th><td>${esc(f.status || '')}</td><th>Department</th><td>${esc(st.Department || '')}</td></tr>
      <tr><th>Designation</th><td colspan="3">${des.map(d => esc(d.title) + (d.deload ? ' (' + d.deload + ' hrs deloading)' : '')).join('; ') || 'None'}</td></tr></tbody></table>
    <table class="pclasses"><thead><tr><th>Code</th><th>Descriptive title</th><th>Section</th><th>Day</th><th>Time</th><th>Room</th><th class="c">Lec</th><th class="c">Lab</th><th class="c">Units</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="9">No classes assigned.</td></tr>'}${consRow}</tbody></table>
    <table class="ptotals"><tbody><tr><th>Number of preparations</th><td>${preps}</td><th>Lecture hours</th><td>${lec}</td><th>Laboratory hours</th><td>${lab}</td><th>Total hours</th><td><b>${lec + lab}</b></td><th>Total units</th><td>${units}</td></tr></tbody></table>
    ${printWeek(meets, 'room')}
    <div class="sig${copy === 'faculty' ? '' : ' two'}">${copy === 'faculty' ? conforme : ''}${signers}</div>`;
  return doc('Faculty Program', body, false, copy === 'faculty' ? "Faculty's copy" : 'Filing copy');
}
function programCopies(f) { return (ui.copy === 'filing' ? ['filing'] : ui.copy === 'faculty' ? ['faculty'] : ['filing', 'faculty']).map(c => programSheet(f, c)).join(''); }
const copySwitch = () => `<div class="seg" role="group" aria-label="Which copy"><button data-act="copy" data-v="both" aria-pressed="${(ui.copy || 'both') === 'both'}">Both copies</button><button data-act="copy" data-v="filing" aria-pressed="${ui.copy === 'filing'}">Filing copy</button><button data-act="copy" data-v="faculty" aria-pressed="${ui.copy === 'faculty'}">Faculty's copy</button></div>`;
function viewPrint(id) {
  if (id && id.startsWith('offer/')) return offerSheet(decodeURIComponent(id.slice(6)));
  if (id === 'hiring') return hiringSheet();
  if (id === 'handoff') return handoffSheet();
  if (id === 'sections' || (id && id.startsWith('section/'))) return sectionProposals(id === 'sections' ? null : decodeURIComponent(id.slice(8)));
  const note = '<p class="small muted" style="margin:6px 0 0">Filing copy: no conforme. Faculty\'s copy: with the conforme line for the faculty member to sign.</p>';
  if (id === 'all') {
    const fs = active().filter(f => termOfferings().some(o => o.facultyId === f.id)).sort((a, b) => a.last.localeCompare(b.last));
    return `<div class="pagehead"><div><h1>All faculty programs</h1><p>${fs.length} faculty members · ${esc(term())} · legal size (8.5 × 13 in), one page per copy</p>${note}</div><div class="row">${copySwitch()}<a class="btn quiet" href="#faculty">Back</a><button class="btn main" data-act="printall">Print</button></div></div>
      ${printBox(fs.map(programCopies).join('') || '<p>No faculty member has classes this term.</p>', true)}`;
  }
  const f = facOf(id); if (!f) return '<div class="empty">Choose a faculty member first.</div>';
  return `<div class="pagehead"><div><h1>Faculty Program</h1><p>${esc(fullName(f))} · ${esc(term())} · legal size (8.5 × 13 in)</p>${note}</div><div class="row">${copySwitch()}<a class="btn quiet" href="#faculty/${f.id}">Back</a><button class="btn main" data-act="print" data-id="${f.id}">Print</button></div></div>
  ${printBox(programCopies(f), true)}`;
}

// ---------- Proposed section schedules: our classes plus proposed times for subjects other colleges teach ----------
function proposeDialog() {
  const inc = termIncoming(); const waiting = inc.filter(o => (o.status || 'Waiting') === 'Waiting' || !(o.meetings || []).length).length, offered = inc.filter(o => o.status === 'Offered' && (o.meetings || []).length).length;
  const R = L.rules(S().settings);
  const run = again => { let res;
    update(st => { if (again) st.offerings.forEach(o => { if (o.term === st.term && o.kind === 'in' && o.status === 'Offered') { o.meetings = []; o.status = 'Waiting'; } });
      const Rr = L.rules(st.settings); const a1 = L.holdIncoming(st, st.term, o => L.hotBlocked(Rr, o.code, { start: 0, end: 1440 })); const a2 = L.holdIncoming(st, st.term); res = { held: a1.held.concat(a2.held), failed: a1.failed.concat(a2.failed) }; }, again ? 'Propose times again' : 'Propose times for other colleges');
    toast(`Proposed times for ${res.held.length} ${res.held.length === 1 ? 'class' : 'classes'} other colleges handle${res.failed.length ? `. No free slot for ${res.failed.map(o => o.code + ' ' + o.label).join(', ')}${res.failed.some(o => L.hotBlocked(L.rules(S().settings), o.code, { start: 0, end: 1440 })) ? '. PE needs a morning slot: rebuild with Generate schedule so PE is reserved before your own classes' : ''}` : ''}. Print them under Proposed schedule.`); };
  if (!offered) return run(false);
  dlg.innerHTML = `<form method="dialog" style="display:flex;flex-direction:column;gap:14px;max-width:560px"><div><h2>Propose times for other colleges</h2>
    <p class="sub small" style="margin:4px 0 0">PLATE proposes a time for each class another college handles for your sections (PE, NSTP, GE, math, languages, IT): around your own classes, keeping a lunch hour free for the students, ending by the students' end of day${R.hotSubj.length ? `, and keeping ${R.hotSubj.join(', ')} out of the hot hours (${R.hotWins.map(w => L.fmt(w.start) + '–' + L.fmt(w.end)).join(', ')})` : ''}. Confirmed times are never changed.</p></div>
    <p class="small" style="margin:0">${offered} ${offered === 1 ? 'class already has' : 'classes already have'} a proposed time${waiting ? `; ${waiting} ${waiting === 1 ? 'is' : 'are'} still waiting` : ''}.</p>
    <div class="row" style="justify-content:flex-end"><button class="btn quiet" value="cancel">Cancel</button><button class="btn" value="again">Propose all again</button>${waiting ? '<button class="btn main" value="add">Propose waiting only</button>' : ''}</div></form>`;
  dlg.onclose = () => { if (dlg.open) return; dlg.onclose = null; if (dlg.returnValue === 'add') run(false); if (dlg.returnValue === 'again') run(true); };
  dlg.returnValue = ''; dlg.showModal();
}
function sectionSheet(secId) {
  const s = S(), st = s.settings, T = term(), tp = termParts(T); const key = 'own:' + secId;
  const sec = s.sections.find(x => x.id === secId) || {};
  const offs = termOfferings().concat(termIncoming()).filter(o => L.sectionKey(o) === key).sort((a, b) => (a.kind === 'in') - (b.kind === 'in') || a.code.localeCompare(b.code));
  const status = o => o.kind !== 'in' ? 'Set' : o.status === 'Confirmed' ? 'Confirmed' : (o.meetings || []).length ? '<b>Proposed</b>, for confirmation' : 'To be set by ' + esc(o.provider);
  const rows = offs.map(o => { const sj = subj(o.code) || {}; const ms = (o.meetings || []).slice().sort((a, b) => a.day - b.day || a.start - b.start);
    const by = o.kind === 'in' ? esc(o.provider) + (o.theirFaculty ? '<br>' + esc(o.theirFaculty) : '') : (facOf(o.facultyId) ? esc(fullName(facOf(o.facultyId))) : 'To be assigned');
    return `<tr><td>${esc(o.code)}</td><td>${esc(sj.title || '')}</td><td>${by}</td><td>${ms.map(m => L.DAYS[m.day]).join('<br>') || '—'}</td><td class="nw">${ms.map(m => L.fmt(m.start) + '–' + L.fmt(m.end)).join('<br>') || '—'}</td><td>${ms.map(m => esc(m.room || '')).join('<br>')}</td><td class="c">${esc(sj.units || '')}</td><td>${status(o)}</td></tr>`; }).join('');
  const meets = offs.flatMap(o => (o.meetings || []).map(m => ({ ...m, o })));
  const units = offs.reduce((a, o) => a + (+(subj(o.code) || {}).units || 0), 0);
  const units2 = [...new Set(offs.filter(o => o.kind === 'in').map(o => o.provider))];
  const body = `<table class="pinfo"><tbody>
      <tr><th>Program and section</th><td><b>${esc(sec.program || '')} ${esc(sec.name || secId)}</b></td><th>Academic Year</th><td>${esc(tp.ay)}</td></tr>
      <tr><th>Year level</th><td>${esc(sec.year || '')}</td><th>Semester</th><td>${esc(tp.sem)}</td></tr>
      <tr><th>Students</th><td>${esc(sec.students || '')}</td><th>Total units</th><td>${units}</td></tr></tbody></table>
    ${units2.length ? `<p style="margin:6px 0">Times marked <b>Proposed</b> are offered by the Department of Biology and Environmental Science for the classes handled by ${units2.map(esc).join(', ')}. Please confirm, or indicate the times you prefer, on or before <b>${esc(replyBy())}</b>.</p>` : ''}
    <table class="pclasses"><thead><tr><th>Code</th><th>Descriptive title</th><th>Handled by</th><th>Day</th><th>Time</th><th>Room</th><th class="c">Units</th><th>Status</th></tr></thead><tbody>${rows || '<tr><td colspan="8">No classes this term.</td></tr>'}</tbody></table>
    ${printWeek(meets, 'both')}
    <div class="sig two">${['Prepared by', 'Noted by'].filter(k => st[k]).map(signatory).join('')}<div class="sigbox"><span>Received by:</span><div class="line"><b>&nbsp;</b><br>Program head or programmer</div></div></div>`;
  return doc('Proposed Class Schedule', body, false, '');
}
function sectionProposals(secId) {
  const ids = secId ? [secId] : [...new Set(termOfferings().concat(termIncoming()).filter(o => o.kind === 'own' || o.kind === 'in').map(o => o.sectionId))].filter(Boolean).sort((a, b) => secName('own:' + a).localeCompare(secName('own:' + b)));
  const waiting = termIncoming().filter(o => ids.includes(o.sectionId) && !(o.meetings || []).length).length;
  return `<div class="pagehead"><div><h1>Proposed class schedule</h1><p>${secId ? esc(secName('own:' + secId)) : ids.length + ' sections'} · ${esc(term())} · legal size (8.5 × 13 in), one page per section</p>${waiting ? `<p class="small warn" style="margin:6px 0 0">${waiting} ${waiting === 1 ? 'class from another college has' : 'classes from other colleges have'} no proposed time yet. Use Propose times for other colleges on the Schedule page.</p>` : ''}</div>
    <div class="row"><a class="btn quiet" href="#schedule">Back</a><button class="btn main" data-act="print">Print</button></div></div>
    ${printBox(ids.map(sectionSheet).join('') || '<p>No sections this term.</p>', true)}`;
}

// ---------- Hiring needs: open classes that current faculty cannot take within their standard load ----------
const COS_PLAN = 30, COS_CAP = 39; // contract of service: planned at the standard, never past the cap
const minHire = () => +S().settings['Minimum hours for a new hire'] || 27;
const discOf = code => (subj(code) || {}).discipline || guessDisc(code);
function hiringNeeds() {
  const open = termOfferings().filter(o => !o.facultyId && !o.handoff).sort((a, b) => hrs(b) - hrs(a) || a.code.localeCompare(b.code) || a.label.localeCompare(b.label));
  // 1. current faculty take what they can, up to their standard load: those who taught the subject or are qualified first, then others in the same discipline
  const rows = facRows().map(r => ({ ...r, room: r.locked ? 0 : Math.max(0, r.lim.std - r.h), taught: taughtBefore(r.f.id), fields: fieldsOf(r.f), got: [] }));
  const absorbed = [], left = [];
  for (const o of open) {
    const h = hrs(o), d = discOf(o.code);
    const fit = rows.filter(r => r.room >= h && !fixedClash(o, r.f)).map(r => ({ r, k: r.taught.has(o.code) || r.f.quals.includes(o.code) ? 0 : r.fields.has(d) ? 1 : 9 })).filter(x => x.k < 9)
      .sort((a, b) => a.k - b.k || b.r.room - a.r.room);
    if (fit.length) { const r = fit[0].r; r.room -= h; r.got.push(o); absorbed.push({ o, f: r.f }); } else left.push(o);
  }
  // 2. what is left becomes contract positions by discipline, about 30 hours each (never past 39), keeping a subject's sections together
  const byDisc = {}; left.forEach(o => (byDisc[discOf(o.code)] = byDisc[discOf(o.code)] || []).push(o));
  const positions = [], floated = [];
  for (const [disc, list] of Object.entries(byDisc).sort()) {
    const mine = [];
    // whole subjects first, biggest first: a subject's sections go to one person unless it alone passes 30 hours
    const groups = {}; list.forEach(o => (groups[o.code] = groups[o.code] || []).push(o));
    for (const g of Object.values(groups).sort((a, b) => b.reduce((x, o) => x + hrs(o), 0) - a.reduce((x, o) => x + hrs(o), 0))) {
      const gh = g.reduce((x, o) => x + hrs(o), 0);
      const whole = mine.filter(p => p.h + gh <= COS_PLAN).sort((a, b) => b.h - a.h)[0];
      if (whole) { whole.offs.push(...g); whole.h += gh; continue; }
      for (const o of g) { const h = hrs(o);
        const p = mine.filter(p => p.h + h <= COS_PLAN).sort((a, b) => (b.offs.some(x => x.code === o.code) - a.offs.some(x => x.code === o.code)) || b.h - a.h)[0];
        if (p) { p.offs.push(o); p.h += h; } else mine.push({ disc, offs: [o], h }); } }
    // a hire needs at least the minimum load (Term → Rules). A smaller position is folded into the others up to the cap;
    // whatever still does not fit is floated instead of hired for.
    mine.sort((a, b) => b.h - a.h);
    while (mine.length && mine[mine.length - 1].h < minHire()) { const last = mine.pop();
      for (const o of last.offs.slice().sort((a, b) => hrs(b) - hrs(a))) { const p = mine.filter(p => p.h + hrs(o) <= COS_CAP).sort((a, b) => (b.offs.some(x => x.code === o.code) - a.offs.some(x => x.code === o.code)) || a.h - b.h)[0];
        if (p) { p.offs.push(o); p.h += hrs(o); } else floated.push(o); } }
    positions.push(...mine);
  }
  positions.forEach(p => { p.lec = p.offs.reduce((a, o) => a + (+(subj(o.code) || {}).lec || 0), 0); p.lab = p.h - p.lec; p.preps = new Set(p.offs.map(o => o.code)).size; });
  const total = open.reduce((a, o) => a + hrs(o), 0), took = absorbed.reduce((a, x) => a + hrs(x.o), 0);
  // faculty still under their standard load who matched none of the open classes (no subjects or discipline on record)
  const idle = rows.filter(r => r.room > 0 && !r.got.length && left.length).map(r => ({ f: r.f, room: r.room }));
  const fl = floated.reduce((a, o) => a + hrs(o), 0);
  return { open, absorbed, positions, floated, fl, total, took, toHire: total - took - fl, idle };
}
const subjLines = offs => { const g = {}; offs.forEach(o => (g[o.code] = g[o.code] || []).push(o)); return Object.entries(g).map(([c, os]) => ({ code: c, title: (subj(c) || {}).title || '', n: os.length, h: os.reduce((a, o) => a + hrs(o), 0), labels: os.map(o => o.label + (o.kind === 'svc' ? ' (' + o.college + ')' : '')) })); };
function hiringPanel() {
  const H = hiringNeeds();
  if (!H.open.length) return `<div class="empty">Every class this term has a faculty member. No hiring is needed.</div>`;
  const byF = {}; H.absorbed.forEach(x => (byF[x.f.id] = byF[x.f.id] || { f: x.f, offs: [] }).offs.push(x.o));
  const stat = (n, label, cnt) => `<div class="hstat"><span class="num" ${cnt ? `data-cnt="${cnt}"` : ''}>${n}</span><span class="small sub">${label}</span></div>`;
  const discCount = {}; H.positions.forEach(p => { discCount[p.disc] = (discCount[p.disc] || 0) + 1; });
  return `<section class="panel lead" style="margin-bottom:16px"><div class="ph"><h3>Hiring needs, ${esc(term())}</h3><a class="btn main" href="#print/hiring">Print hiring request</a></div>
      <div class="hstats">${stat(H.total, 'hrs still without a faculty member', 'h-open')}${stat(H.took, 'hrs current faculty can take within their standard load', 'h-took')}${stat(H.toHire, 'hrs to hire for', 'h-hire')}${H.fl ? stat(H.fl, 'hrs floated', 'h-fl') : ''}${stat(H.positions.length, (H.positions.length === 1 ? 'COS position' : 'COS positions') + ' at about ' + COS_PLAN + ' hrs (cap ' + COS_CAP + ')', 'h-pos')}</div>
      ${H.positions.length ? `<p class="small sub" style="margin:10px 0 0">${Object.entries(discCount).map(([d, n]) => `${n} in ${esc(d)}`).join(' · ')}</p>` : ''}</section>
    ${H.positions.length ? `<div class="grid hiregrid" style="margin-bottom:16px">${H.positions.map((p, i) => `<article class="panel hirecard"><div class="ph"><div><h3>COS ${i + 1} · ${esc(p.disc)}</h3><span class="small muted">${p.preps} ${p.preps === 1 ? 'preparation' : 'preparations'} · ${p.lec} lecture + ${p.lab} laboratory hrs</span></div><span class="num" style="font-size:32px">${p.h}<span class="small sub"> hrs</span></span></div>
        <div class="meter" style="margin:4px 0 10px"><i class="${p.h >= COS_PLAN ? 'full' : ''}" style="width:${Math.min(100, p.h / 36 * 100)}%"></i><b style="left:${COS_PLAN / 36 * 100}%"></b></div>
        <table class="t"><tbody>${subjLines(p.offs).map(l => `<tr><td style="width:1%">${pill(l.code)}</td><td><span class="small">${esc(l.title)}</span><div class="small muted">${l.n} ${l.n === 1 ? 'section' : 'sections'}: ${esc(l.labels.join(', '))}</div></td><td class="n small">${l.h} hrs</td></tr>`).join('')}</tbody></table>
        <p class="small sub" style="margin:8px 0 0">Discipline: <b>${esc(p.disc)}</b></p></article>`).join('')}</div>`
    : `<div class="note" style="margin-bottom:16px">Current faculty can take every open class within their standard load. No hiring is needed; assign them below.</div>`}
    ${H.floated.length ? `<section class="panel" style="margin-bottom:16px"><div class="ph"><div><h3>Floated · ${H.fl} hrs</h3><span class="small muted">Under ${minHire()} hrs in their discipline, too few for a hire</span></div></div>
      <table class="t"><tbody>${subjLines(H.floated).map(l => `<tr><td style="width:1%">${pill(l.code)}</td><td><span class="small">${esc(l.title)}</span><div class="small muted">${l.n} ${l.n === 1 ? 'section' : 'sections'}: ${esc(l.labels.join(', '))}</div></td><td class="n" style="width:1%;white-space:nowrap">${l.h} hrs</td><td style="width:1%"><button class="btn quiet sm" data-act="handoff" data-code="${esc(l.code)}">Hand off</button></td></tr>`).join('')}</tbody></table></section>` : ''}
    ${H.idle.length ? `<div class="note" style="margin-bottom:16px"><span>${H.idle.map(x => `<b>${esc(fullName(x.f))}</b> (${x.room} hrs)`).join(', ')} ${H.idle.length === 1 ? 'is' : 'are'} under the standard load but matched none of the open subjects. If they can teach some of them, add those subjects to their qualifications or specialization, and the hours to hire for will drop.</span></div>` : ''}
    ${H.absorbed.length ? `<section class="panel"><div class="ph"><h3>What current faculty can take first</h3><span class="small muted">Up to each person's standard load, matched by subjects taught, qualifications and discipline</span></div>
      <table class="t"><tbody>${Object.values(byF).map(x => `<tr><td style="width:28%"><b style="font-weight:500">${esc(fullName(x.f))}</b><div class="small muted">${x.offs.reduce((a, o) => a + hrs(o), 0)} hrs more · ${esc(x.f.status || '')}</div></td><td class="small">${subjLines(x.offs).map(l => `${esc(l.code)} × ${l.n} (${esc(l.labels.join(', '))})`).join('<br>')}</td></tr>`).join('')}</tbody></table>
      <div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn" data-act="absorb">Assign these to current faculty</button></div></section>` : ''}`;
}
function hiringSheet() {
  const H = hiringNeeds(), st = S().settings, tp = termParts(term());
  const rows = H.positions.map((p, i) => `<tr><td class="c">${i + 1}</td><td>${esc(p.disc)}</td><td>${subjLines(p.offs).map(l => `${esc(l.code)} ${esc(l.title)}<br><span class="small">${l.n} ${l.n === 1 ? 'section' : 'sections'}: ${esc(l.labels.join(', '))}</span>`).join('<br>')}</td><td class="c">${p.lec}</td><td class="c">${p.lab}</td><td class="c"><b>${p.h}</b></td></tr>`).join('');
  const body = `<p>Respectfully requesting the hiring of <b>${H.positions.length} contract of service (COS) ${H.positions.length === 1 ? 'faculty member' : 'faculty members'}</b> for the ${esc(tp.sem)}, Academic Year ${esc(tp.ay)}, to handle the classes below. These classes remain without a faculty member after every current faculty member is loaded up to the standard load.</p>
    <table class="ptotals"><tbody><tr><th>Hours without a faculty member</th><td>${H.total}</td><th>Taken by current faculty up to the standard load</th><td>${H.took}</td><th>Hours to hire for</th><td><b>${H.toHire}</b></td></tr></tbody></table>
    <table class="pclasses"><thead><tr><th class="c">No.</th><th>Discipline</th><th>Subjects and sections</th><th class="c">Lecture hrs</th><th class="c">Laboratory hrs</th><th class="c">Contract hrs per week</th></tr></thead><tbody>${rows || '<tr><td colspan="6">No hiring needed.</td></tr>'}</tbody></table>
    <p class="small">COS positions are planned at about ${COS_PLAN} hours a week, at least ${minHire()} and within the ${COS_CAP}-hour cap.</p>
    <div class="sig">${['Prepared by', 'Noted by', 'Recommending approval', 'Approved by'].filter(k => st[k]).map(signatory).join('')}</div>`;
  return `<div class="pagehead"><div><h1>Hiring request</h1><p>${H.positions.length} COS ${H.positions.length === 1 ? 'position' : 'positions'} · ${esc(term())} · legal size</p></div><div class="row"><a class="btn quiet" href="#loading">Back</a><button class="btn main" data-act="print">Print</button></div></div>
    ${printBox(doc('Request for Hiring of Faculty', body, false, ''), true)}`;
}

// ---------- Evaluation (locked) ----------
const AX = [['instruction', 'Instruction'], ['research', 'Research'], ['extension', 'Extension'], ['growth', 'Professional growth'], ['mentoring', 'Mentoring'], ['service', 'Service']];
function viewEvaluation() {
  const v = S().vault;
  if (!v) return `<div class="pagehead"><div><h1>Evaluation</h1><p>Only you can open this page. Set a passcode to start.</p></div></div>
    <section class="panel" style="max-width:520px"><h3>Set a passcode</h3><p class="sub small" style="margin:0">Ratings are encrypted on this device and in backups. Without the passcode or the recovery key, nobody can read them, including you.</p>
    <form data-form="vaultnew" class="form" style="grid-template-columns:1fr"><label class="f">Passcode (at least 8 characters)<input type="password" name="p1" minlength="8" required autocomplete="new-password"></label><label class="f">Type it again<input type="password" name="p2" minlength="8" required autocomplete="new-password"></label><div><button class="btn main">Create locked page</button></div></form></section>`;
  if (!ui.vaultKey) return `<div class="pagehead"><div><h1>Evaluation</h1><p>Locked. It locks again after 5 minutes without activity.</p></div></div>
    <section class="panel" style="max-width:420px"><form data-form="unlock" class="form" style="grid-template-columns:1fr"><label class="f">Passcode<input type="password" name="p" required autocomplete="current-password" autofocus></label><label class="check small"><input type="checkbox" name="rec"> Use the recovery key instead</label><div><button class="btn main">Unlock</button></div></form></section>`;
  const D = ui.vaultData; const T = term();
  const rec = fid => { let r = D.records.find(x => x.facultyId === fid && x.term === T); if (!r) { r = { facultyId: fid, term: T }; D.records.push(r); } return r; };
  const fs = active();
  if (!ui.evalFac || !facOf(ui.evalFac)) ui.evalFac = fs[0] && fs[0].id;
  const num = (r, k, max) => `<input type="number" min="0" max="${max}" step="${max === 10 ? 1 : 0.01}" data-ev="${r.facultyId}" data-k="${k}" value="${esc(r[k] ?? '')}" style="width:64px" aria-label="${k}">`;
  const sel = ui.evalFac ? rec(ui.evalFac) : null;
  return `<div class="pagehead"><div><h1>Evaluation</h1><p>${esc(T)} · Student, supervisor and peer ratings are out of 100. Extension is the chair's rating from 1 to 10. The other axes are the chair's ratings out of 100.</p></div>
    <div class="row"><button class="btn quiet" data-act="chpass">Change passcode</button><button class="btn" data-act="lock">Lock</button></div></div>
    <div class="cols"><section class="panel" style="flex:1;min-width:0"><div class="scroll" style="max-height:70vh"><table class="t edit"><thead><tr><th>Faculty</th><th>Student</th><th>Supervisor</th><th>Peer</th><th>Research</th><th>Extension (1–10)</th><th>Prof. growth</th><th>Mentoring</th><th>Service</th></tr></thead><tbody>
    ${fs.map(f => { const r = rec(f.id); return `<tr><td><button class="btn quiet sm" data-act="evalfac" data-id="${f.id}" aria-pressed="${f.id === ui.evalFac}">${esc(fullName(f))}</button></td><td>${num(r, 'student', 100)}</td><td>${num(r, 'supervisor', 100)}</td><td>${num(r, 'peer', 100)}</td><td>${num(r, 'research', 100)}</td><td>${num(r, 'extension', 10)}</td><td>${num(r, 'growth', 100)}</td><td>${num(r, 'mentoring', 100)}</td><td>${num(r, 'service', 100)}</td></tr>`; }).join('')}
    </tbody></table></div></section>
    <section class="panel" style="width:380px;flex:none"><h3>${esc(fullName(facOf(ui.evalFac)))}</h3>${sel ? hexagon(sel) : ''}<p class="small muted" style="margin:0">Instruction is the student rating. Extension is shown as its rating × 10. Supervisor and peer ratings are kept out of the hexagon.</p>
    ${sel ? `<table class="t"><tbody><tr><td>Supervisor</td><td class="n">${sel.supervisor ?? '—'}</td></tr><tr><td>Peer</td><td class="n">${sel.peer ?? '—'}</td></tr></tbody></table>` : ''}</section></div>`;
}
function hexagon(r, small) {
  const val = { instruction: +r.student || 0, research: +r.research || 0, extension: (+r.extension || 0) * 10, growth: +r.growth || 0, mentoring: +r.mentoring || 0, service: +r.service || 0 };
  const cx = 160, cy = 150, R = 110; const pt = (i, f) => { const a = -Math.PI / 2 + i * Math.PI / 3; return [cx + Math.cos(a) * R * f, cy + Math.sin(a) * R * f]; };
  const ring = f => AX.map((_, i) => pt(i, f).join(',')).join(' ');
  return `<svg class="hex" viewBox="0 0 320 300" width="100%" role="img" aria-label="${AX.map(([k, l]) => l + ' ' + val[k]).join(', ')}">
    ${[0.25, 0.5, 0.75, 1].map(f => `<polygon points="${ring(f)}" fill="none" stroke="rgba(244,241,236,0.1)"/>`).join('')}
    <polygon points="${AX.map(([k], i) => pt(i, Math.min(100, val[k]) / 100).join(',')).join(' ')}" fill="rgba(245,165,36,0.22)" stroke="#f5a524" stroke-width="2"/>
    ${small ? '' : AX.map(([k, l], i) => { const [x, y] = pt(i, 1.18); return `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="middle">${l} ${val[k] || ''}</text>`; }).join('')}</svg>`;
}
async function saveVault() { const v = await V.seal(S().vault, ui.vaultKey, ui.vaultData); update(s => { s.vault = v; }, 'Evaluation edit'); }
function lockSoon() { clearTimeout(ui.idle); if (ui.vaultKey) ui.idle = setTimeout(lockVault, 5 * 60 * 1000); }
function lockVault() { ui.vaultKey = null; ui.vaultData = null; clearTimeout(ui.idle); if (location.hash.startsWith('#evaluation')) render(); }

// ---------- Readiness: where the term stands ----------
function readinessData() {
  const s = S(), T = term(), offs = termOfferings();
  const staffed = offs.filter(o => o.facultyId || o.handoff), timed = staffed.filter(o => !sessionsLeft(o).length || (o.kind === 'svc' && o.setting === 'Fixed' && o.meetings.length));
  let clashes = 0; for (const o of staffed) clashes += L.offeringIssues(s, o).filter(x => x.level === 'error').length;
  const loaded = active().filter(f => offs.some(o => o.facultyId === f.id));
  const log = fid => (s.printLog[T] || {})[fid] || {};
  const current = f => log(f.id).hash === L.programHash(s, f.id, T);
  const printed = loaded.filter(current), signed = loaded.filter(f => current(f) && log(f.id).signed);
  const steps = [
    ['Sections', s.sections.filter(x => x.term === T).length + s.servicing.filter(x => x.term === T).length, null, '#term/sections', 'sections and requests'],
    ['Staffed', staffed.length, offs.length, '#loading', 'classes have faculty'],
    ['Timed', timed.length, staffed.length, '#schedule', 'staffed classes have times'],
    ['No clashes', clashes, 0, '#schedule', clashes === 1 ? 'rule problem left' : 'rule problems left'],
    ['Incoming', termIncoming().filter(o => o.status === 'Confirmed').length, termIncoming().length, '#servicing/incoming', 'incoming classes confirmed by other units'],
    ['Printed', printed.length, loaded.length, '#faculty', 'current programs printed'],
    ['Signed', signed.length, loaded.length, '#faculty', 'programs signed'],
  ];
  const done = ([, n, of], i) => i === 0 ? n > 0 : i === 3 ? staffed.length > 0 && n === 0 : of === 0 ? i === 4 : n === of;
  const firstOpen = steps.findIndex((st, i) => !done(st, i));
  return { steps, done, firstOpen, staffed, T };
}
function readiness() {
  const { steps, done, firstOpen, staffed, T } = readinessData();
  return `<nav class="ready" aria-label="Term readiness"><span class="small muted">${esc(T)}</span>${steps.map((st, i) => { const [name, n, of, href, what] = st; const ok = done(st, i);
    return `<a href="${href}" data-step="r${i}" class="rstep ${ok ? 'done' : i === firstOpen ? 'now' : ''}" title="${esc(i === 3 ? n + ' ' + what : of == null ? n + ' ' + what : n + ' of ' + of + ' ' + what)}"><i aria-hidden="true"></i>${name}<span class="tab">${i === 3 ? (staffed.length ? n : '—') : of == null ? n : n + '/' + of}</span></a>`; }).join('')}</nav>`;
}

// ---------- Command bar ( / ) ----------
const cmdDlg = document.createElement('dialog'); cmdDlg.className = 'cmd'; document.body.append(cmdDlg);
function openCommand() {
  cmdDlg.innerHTML = `<input type="search" id="cmdq" placeholder="Search, or type: assign CHEM114 CIT 2A to Sotto" aria-label="Command" autocomplete="off"><ul id="cmdr" role="listbox"></ul><p class="small muted" style="margin:8px 4px 0">Enter runs the first result · ↑↓ to choose · Esc to close</p>`;
  cmdDlg.showModal(); const q = $('#cmdq'); let sel = 0, items = [];
  const draw = () => { items = commandItems(q.value); sel = Math.min(sel, Math.max(0, items.length - 1)); $('#cmdr').innerHTML = items.slice(0, 12).map((it, i) => `<li role="option" aria-selected="${i === sel}" data-i="${i}"><span>${esc(it.label)}</span><span class="small muted">${esc(it.hint || '')}</span></li>`).join('') || '<li class="muted">No matches</li>'; };
  const run = i => { const it = items[i]; if (!it) return; cmdDlg.close(); it.run(); };
  q.oninput = () => { sel = 0; draw(); };
  q.onkeydown = e => { if (e.key === 'ArrowDown') { sel = Math.min(sel + 1, Math.min(items.length, 12) - 1); draw(); e.preventDefault(); } if (e.key === 'ArrowUp') { sel = Math.max(sel - 1, 0); draw(); e.preventDefault(); } if (e.key === 'Enter') { e.preventDefault(); run(sel); } };
  $('#cmdr').onclick = e => { const li = e.target.closest('li[data-i]'); if (li) run(+li.dataset.i); };
  draw();
}
function commandItems(text) {
  const q = text.trim().toLowerCase(); const out = []; const has = s => String(s || '').toLowerCase().includes(q);
  const m = q.match(/^assign\s+(\S+)\s+(.+?)\s+to\s+(.+)$/);
  if (m) {
    const o = termOfferings().find(x => !x.facultyId && x.code.toLowerCase() === m[1] && x.label.toLowerCase().replace(/\s+/g, '') === m[2].replace(/\s+/g, ''));
    const f = active().find(x => (x.last + ' ' + x.first).toLowerCase().includes(m[3]));
    if (o && f) out.push({ label: `Assign ${o.code} ${o.label} to ${fullName(f)}`, hint: 'Enter to assign', run: () => { update(s => { s.offerings.find(x => x.id === o.id).facultyId = f.id; }, 'Assign class'); toast(o.code + ' ' + o.label + ' assigned to ' + fullName(f)); } });
    else out.push({ label: o ? 'No active faculty member matches "' + m[3] + '"' : 'No open section matches ' + m[1].toUpperCase() + ' ' + m[2].toUpperCase(), hint: '', run: () => {} });
  }
  const pages = [['Term', '#term'], ['Loading', '#loading'], ['Schedule', '#schedule'], ['Servicing', '#servicing'], ['Faculty', '#faculty'], ['Students', '#students'], ['Exams', '#exams'], ['Reports', '#reports'], ['Evaluation', '#evaluation'], ['Scenarios', '#term/scenarios'], ['Back up and restore', '#term/data']];
  pages.filter(([l]) => !q || has(l)).forEach(([l, h]) => out.push({ label: l, hint: 'Page', run: () => location.hash = h }));
  if (!q) return out;
  S().faculty.filter(f => has(fullName(f))).forEach(f => { out.push({ label: fullName(f), hint: 'Faculty profile', run: () => location.hash = '#faculty/' + f.id }); out.push({ label: fullName(f) + ' · schedule', hint: 'Schedule', run: () => { ui.lens = 'faculty'; ui.ent = f.id; location.hash = '#schedule'; render(); } }); out.push({ label: fullName(f) + ' · load', hint: 'Loading', run: () => { ui.sel = f.id; ui.view = 'faculty'; location.hash = '#loading'; render(); } }); });
  S().rooms.filter(r => has(r.code)).forEach(r => out.push({ label: r.code, hint: 'Room schedule', run: () => { ui.lens = 'room'; ui.ent = r.code; location.hash = '#schedule'; render(); } }));
  S().subjects.filter(x => has(x.code) || has(x.title)).slice(0, 6).forEach(x => out.push({ label: x.code + ' ' + x.title, hint: 'Open sections on Loading', run: () => { ui.lq = x.code; ui.disc = []; ui.open = x.code; ui.view = 'faculty'; location.hash = '#loading'; render(); } }));
  S().sections.filter(x => x.term === term() && has(x.name)).forEach(x => out.push({ label: x.name, hint: 'Section schedule', run: () => { ui.lens = 'section'; ui.ent = 'own:' + x.id; location.hash = '#schedule'; render(); } }));
  S().students.filter(x => has(x.last + ' ' + x.first) || has(x.id)).forEach(x => out.push({ label: x.last + ', ' + x.first, hint: 'Advising', run: () => location.hash = '#students/' + encodeURIComponent(x.id) }));
  return out;
}

// ---------- Program status: printed, emailed, signed ----------
function programLog(fid) { const T = term(); const s = S(); return (s.printLog[T] || {})[fid] || {}; }
function programState(f) {
  const lg = programLog(f.id), cur = L.programHash(S(), f.id, term());
  if (!lg.hash) return { text: 'Not printed yet', cls: 'muted' };
  if (lg.hash !== cur) return { text: 'Changed since printed on ' + lg.at.slice(0, 10) + '. Reprint.', cls: 'warn', changed: true };
  return { text: (lg.signed ? 'Signed' : 'Printed ' + lg.at.slice(0, 10)) + (lg.emailed ? ' · emailed ' + lg.emailed.slice(0, 10) : ''), cls: 'ok' };
}
function logProgram(fid, patch) { update(s => { const T = s.term; s.printLog[T] = s.printLog[T] || {}; s.printLog[T][fid] = { ...(s.printLog[T][fid] || {}), ...patch }; }, 'Program status'); }
function replyBy() { const d = new Date(); d.setDate(d.getDate() + (+S().settings['Reply-by days'] || 3)); return d.toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }); }
function programText(f) {
  const lines = termOfferings().filter(o => o.facultyId === f.id).map(o => { const sj = subj(o.code) || {}; return `${o.code} ${sj.title || ''}, ${o.label}${o.kind === 'svc' ? ' (' + o.college + ')' : ''}: ` + ((o.meetings || []).map(m => meetText(m) + (m.room ? ' ' + m.room : '')).join('; ') || 'time to be set'); });
  const blocks = ['Consultation', 'Research', 'Extension'].map(k => { const c = S().consult.filter(x => x.facultyId === f.id && x.term === term() && L.blockKind(x) === k).map(meetText); return c.length ? '\n' + (k === 'Consultation' ? 'Consultation hours' : k) + ': ' + c.join('; ') : ''; }).join('');
  return lines.join('\n') + blocks;
}
function emailUrl(f) {
  const st = S().settings; const total = termOfferings().filter(o => o.facultyId === f.id).reduce((a, o) => a + hrs(o), 0);
  const body = `Dear ${f.first.split(' ')[0]},\n\nBelow is your faculty program for ${term()} (${total} contact hours). The signed copy is attached.\n\n${programText(f)}\n\nIf you see a conflict, please reply to this email on or before ${replyBy()}. Changes after that date need the approval of the Vice President for Academic Affairs.\n\nThank you.\n\n${(st['Prepared by'] || '').split(',').slice(0, 2).join(',')}`;
  const p = new URLSearchParams({ view: 'cm', fs: '1', to: f.email || '', su: 'Faculty program, ' + term(), body });
  return 'https://mail.google.com/mail/?authuser=' + encodeURIComponent(st['Department email'] || '') + '&' + p.toString();
}
function prefPanel(f) {
  const T = term(); const p = L.prefOf(S(), f.id, T) || {}; const codes = S().subjects.map(x => x.code);
  const sel = k => `<select data-pref="${f.id}" data-k="${k}"><option value="">None</option>${codes.map(c => `<option ${p[k] === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>`;
  return `<section class="panel"><h3>Preferences for ${esc(T)}</h3><div class="form" style="grid-template-columns:1fr 1fr 1fr">
    <label class="f">1st choice${sel('c1')}</label><label class="f">2nd choice${sel('c2')}</label><label class="f">3rd choice${sel('c3')}</label>
    <label class="f">Preferred days<input data-pref="${f.id}" data-k="days" value="${esc(p.days || '')}" placeholder="Mon to Thu"></label>
    <label class="f">Preferred times<select data-pref="${f.id}" data-k="times">${['', 'Mornings', 'Afternoons'].map(v => `<option value="${v}" ${p.times === v ? 'selected' : ''}>${v || 'Any time'}</option>`).join('')}</select></label>
    <label class="f">Notes<input data-pref="${f.id}" data-k="notes" value="${esc(p.notes || '')}"></label></div>
    <p class="small muted" style="margin:0">Choices show on Loading. Generate schedule tries the preferred days and times first.</p></section>`;
}
// ---------- Students (advising) ----------
const RESULTS = ['', 'Passed', 'Credited', 'Enrolled', 'To retake', 'Failed', 'Dropped', 'Incomplete'];
const STUDENT_TYPES = ['Irregular', 'Shiftee', 'Returnee', 'Transferee', 'Retaking a subject'];
TABLES.students = { title: 'Students', note: 'Irregular students, shiftees, returnees, transferees and students retaking a subject. Open a student to record grades and plan the term.', add: () => ({ id: 'New-' + uid().slice(0, 4), last: '', first: '', program: 'BS Biology', curYear: '2018', level: '2', type: 'Irregular', status: 'Active' }),
  cols: [['id', 'Student no.'], ['last', 'Last name'], ['first', 'First name'], ['program', 'Program', 'select', () => [...new Set(S().curriculum.map(c => c.program))]], ['curYear', 'Curriculum', 'select', () => [...new Set(S().curriculum.map(c => c.year))]], ['level', 'Year level', 'select', () => ['1', '2', '3', '4', '5']], ['type', 'Type', 'select', () => STUDENT_TYPES], ['status', 'Status', 'select', () => ['Active', 'On leave', 'Graduated', 'Inactive']]] };
function viewStudents(id) {
  if (id) return studentProfile(id);
  const list = S().students;
  return `<div class="pagehead"><div><h1>Students</h1><p>${list.length} students in advising · ${esc(term())}</p></div><div class="row"><button class="btn" data-act="stuform">Student form</button></div></div>
    ${editTable('students')}
    ${list.length ? `<div class="grid" style="margin-top:16px">${list.map(st => { const adv = S().advised.find(a => a.studentId === st.id && a.term === term());
      return `<a class="card" href="#students/${encodeURIComponent(st.id)}" style="text-decoration:none"><b style="font-weight:600">${esc(st.last)}, ${esc(st.first)}</b><span class="small sub" style="display:block">${esc(st.program)} · year ${esc(st.level)} · ${esc(st.type)}</span><span class="small ${adv ? (adv.status === 'Pending' ? 'warn' : 'ok') : 'muted'}">${adv ? (adv.status === 'Pending' ? 'Waiting for approval · ' : 'Advised · ') + adv.items.length + ' subjects' : 'Not advised yet this term'}</span></a>`; }).join('')}</div>` : ''}`;
}
function studentProfile(id) {
  const s = S(); const st = s.students.find(x => x.id === id); if (!st) return `<div class="empty">Student not found. <a href="#students">Back to students</a></div>`;
  const T = term(); const recOf = code => (s.records.find(r => r.studentId === st.id && r.code === code) || {}).result || '';
  const curr = s.curriculum.filter(c => c.program === st.program && (!st.curYear || c.year === String(st.curYear)));
  const groups = {}; curr.forEach(c => (groups[c.level + '|' + c.sem] = groups[c.level + '|' + c.sem] || []).push(c));
  const elig = L.eligibility(s, st, T);
  const draft = ui.adv && ui.adv.sid === st.id ? ui.adv : (ui.adv = { sid: st.id, items: (s.advised.find(a => a.studentId === st.id && a.term === T) || { items: [] }).items.slice() });
  const units = draft.items.reduce((a, it) => a + (+(subj(it.code) || {}).units || 3), 0); const max = +s.settings['Maximum units for irregular students'] || 24;
  const picked = draft.items.map(it => ({ ...it, o: s.offerings.find(o => o.id === it.offeringId) }));
  const clashOf = it => it.o && picked.find(p => p !== it && p.o && p.o.meetings.some(a => it.o.meetings.some(b => a.day === b.day && a.start < b.end && b.start < a.end)));
  const sectionSel = it => { const own = s.offerings.filter(o => o.term === T && o.code === it.code && o.kind === 'own'); return own.length ? `<select data-advsec="${esc(it.code)}" style="max-width:100%">${own.map(o => `<option value="${o.id}" ${o.id === it.offeringId ? 'selected' : ''}>${esc(o.label)} · ${shortTimes(o)}</option>`).join('')}</select>` : `<span class="small muted">${subj(it.code) ? 'No section this term yet' : 'Offered by another department'}</span>`; };
  return `<div class="pagehead"><div class="row" style="flex-wrap:nowrap"><a class="btn quiet sm" href="#students">Students</a><div><h1>${esc(st.last)}, ${esc(st.first)}</h1><p>${esc(st.id)} · ${esc(st.program)} ${esc(st.curYear)} curriculum · year ${esc(st.level)} · ${esc(st.type)}${st.prevProgram ? ' · from ' + esc(st.prevProgram) : ''}${st.prevSchool ? ' · from ' + esc(st.prevSchool) : ''}${st.lastTerm ? ' · last enrolled ' + esc(st.lastTerm) : ''}</p>${st.notes ? `<p class="small muted" style="margin-top:4px">Note from the student: ${esc(st.notes)}</p>` : ''}</div></div>
    <div class="row"><button class="btn main" data-act="smstart">Student mode</button><button class="btn" data-act="suggest">Suggest a load</button><button class="btn" data-act="saveadv" ${draft.items.length ? '' : 'aria-disabled="true"'}>Save advised load</button><button class="btn quiet" data-act="print">Print advising slip</button></div></div>
    ${(() => { const hasRec = s.records.some(r => r.studentId === st.id), saved = s.advised.find(a => a.studentId === st.id && a.term === T);
      const same = saved && JSON.stringify(saved.items) === JSON.stringify(draft.items); ui.advSteps = [hasRec ? 'done' : 'now', same ? 'done' : hasRec ? 'now' : '']; return ''; })()}
    <div class="cols stepcols"><section class="panel ${ui.advSteps[0]}" style="flex:1.2;min-width:0"><div class="ph"><h3 class="steph">${stepN(1, ui.advSteps[0])}Grades by curriculum</h3><span class="small muted">Set each subject's result. Passed and Credited count toward prerequisites.</span></div>
      ${Object.entries(groups).map(([k, list]) => { const [lv, sem] = k.split('|'); return `<div><div class="small muted" style="margin:8px 0 4px">Year ${lv}, ${sem} semester</div><table class="t"><tbody>${list.map(c => { const r = recOf(c.code); return `<tr><td style="width:1%">${subj(c.code) ? pill(c.code) : `<span class="chip">${esc(c.code)}</span>`}</td><td class="small sub">${esc((subj(c.code) || {}).title || c.cls || '')}${c.pre ? `<span class="muted"> · needs ${esc(c.pre)}</span>` : ''}</td><td style="width:150px"><select data-rec="${esc(st.id)}" data-code="${esc(c.code)}" aria-label="Result for ${esc(c.code)}">${RESULTS.map(v => `<option ${v === r ? 'selected' : ''} value="${v}">${v || 'Not taken'}</option>`).join('')}</select></td></tr>`; }).join('')}</tbody></table></div>`; }).join('')}
    </section>
    ${STEP_ARROW}<div style="flex:1;display:flex;flex-direction:column;gap:16px;min-width:0">
    <section class="panel lead ${ui.advSteps[1]}"><div class="ph"><h3 class="steph">${stepN(2, ui.advSteps[1])}Advised load, ${esc(T)}</h3></div>
      <div class="row" style="align-items:baseline;justify-content:space-between"><span><span class="num heronum" data-cnt="units">${units}</span> <span class="sub">of ${max} units</span></span><span class="${units > max ? 'err' : 'sub'}">${units > max ? 'Over the limit' : picked.length + ' subjects'}</span></div>
      <div class="meter" data-mk="units" style="margin:6px 0 10px"><i class="${units > max ? 'cap' : units === max ? 'full' : ''}" style="width:${Math.min(100, units / Math.max(max, 1) * 100)}%"></i></div>
      ${picked.length ? `<table class="t"><tbody>${picked.map(it => `<tr><td style="width:1%">${subj(it.code) ? pill(it.code) : esc(it.code)}</td><td>${sectionSel(it)}${clashOf(it) ? `<div class="small err">Clashes with ${esc(clashOf(it).code)}</div>` : ''}</td><td class="n">${+(subj(it.code) || {}).units || 3}</td><td style="width:1%"><button class="btn quiet sm" data-act="advdel" data-code="${esc(it.code)}">Remove</button></td></tr>`).join('')}</tbody></table>` : '<div class="empty">Nothing yet. Use Suggest a load, or add subjects below.</div>'}</section>
    <section class="panel"><h3>Can take this term</h3>${elig.filter(e => e.ok && !draft.items.some(i => i.code === e.code)).map(e => `<div class="row" style="justify-content:space-between"><span>${subj(e.code) ? pill(e.code) : esc(e.code)} <span class="small muted">year ${e.level}${e.own.length ? '' : subj(e.code) ? ' · no section this term yet' : ' · other department'}</span></span><button class="btn sm" data-act="advadd" data-code="${esc(e.code)}">Add</button></div>`).join('') || '<p class="muted small" style="margin:0">No other subjects are open to this student this term.</p>'}
      <h3>Not yet</h3><ul class="issues small">${elig.filter(e => !e.ok).slice(0, 14).map(e => `<li class="muted"><b>${esc(e.code)}</b>: ${e.missing.length ? 'needs ' + esc(e.missing.join(', ')) : 'offered in the ' + esc(e.sem) + ' semester'}</li>`).join('')}</ul></section></div></div>
    ${printBox(doc('ADVISING SLIP', `
      <table><tbody><tr><td>Name: <b>${esc(st.last)}, ${esc(st.first)}</b></td><td>Student no.: ${esc(st.id)}</td></tr><tr><td>Program: ${esc(st.program)} (${esc(st.curYear)} curriculum)</td><td>Year level: ${esc(st.level)} · ${esc(st.type)}</td></tr></tbody></table><br>
      <table><thead><tr><th>Code</th><th>Descriptive title</th><th>Section</th><th>Schedule</th><th>Units</th></tr></thead><tbody>${picked.map(it => `<tr><td>${esc(it.code)}</td><td>${esc((subj(it.code) || {}).title || '')}</td><td>${it.o ? esc(it.o.label) : subj(it.code) ? 'To be opened' : 'Other department'}</td><td>${it.o ? (it.o.meetings || []).map(m => meetText(m) + (m.room ? ' ' + m.room : '')).join('<br>') : ''}</td><td>${+(subj(it.code) || {}).units || 3}</td></tr>`).join('')}</tbody></table>
      <p>Total units: <b>${units}</b></p><div class="sig"><div class="sigbox"><span>Student:</span><div class="line"><b>${esc(st.first)} ${esc(st.last)}</b></div></div><div class="sigbox"><span>Advised by:</span><div class="line"><b>${esc((s.settings['Prepared by'] || '').split(',')[0])}</b><br>Program Chairperson</div></div></div>`, T))}`;
}

// ---------- Student mode (advising in front of the student) ----------
// The student sees where they are in the curriculum, the subjects PLATE set for the term, and assembles a week by
// dragging section cards onto a timetable. Leaving the mode and approving both need the Program Chairperson's PIN.
const SM_TAG = ['Retake', 'Back subject', '', 'Advance'];
function smState(st) {
  const s = S(), T = term();
  if (!ui.sm || ui.sm.sid !== st.id || ui.sm.term !== T) {
    const saved = s.advised.find(a => a.studentId === st.id && a.term === T);
    const pick = {}; (saved ? saved.items : []).forEach(i => { if (i.offeringId) pick[i.code] = i.offeringId; });
    ui.sm = { sid: st.id, term: T, step: 'map', pick, sel: null };
  }
  return ui.sm;
}
const smMeet = o => (o.meetings || []).map(m => ({ o, code: o.code, day: m.day, start: m.start, end: m.end, kind: m.kind }));
const smHit = (a, b) => a.code !== b.code && a.day === b.day && a.start < b.end && b.start < a.end;
function smPlaced(ev, pick) { return ev.items.filter(i => pick[i.code]).map(i => S().offerings.find(o => o.id === pick[i.code])).filter(Boolean); }
function smFit(ev, pick, code, o) {
  const R = L.rules(S().settings); const others = smPlaced(ev, pick).filter(x => x.code !== code).flatMap(smMeet), mine = smMeet(o);
  const x = [...new Set(mine.flatMap(a => others.filter(b => smHit(a, b)).map(b => b.code)))];
  const noLunch = d => { const l = others.concat(mine).filter(m => m.day === d); return l.length && !L.lunchFree(R, l); };
  const before = d => { const l = others.filter(m => m.day === d); return l.length && !L.lunchFree(R, l); };
  const nl = [...new Set(mine.map(m => m.day))].filter(d => noLunch(d) && !before(d)).map(d => L.DAYS[d]);
  return { x, nl };
}
function smGrad(st, ev) { const g = L.projectGrad(S(), st, term(), ev.items.map(i => i.code)); const tp = termParts(g.term);
  return `<div class="small sub">Expected graduation</div><div class="smgrad">${esc(tp.sem)}, A.Y. ${esc(tp.ay)}</div><div class="small" style="font-weight:600;color:${g.delay ? 'var(--amber)' : 'var(--ok)'}">${g.delay ? g.delay + (g.delay === 1 ? ' year delay' : ' years delay') : 'On time'}</div>`; }
function smGridHTML(ev, pick, preview) {
  const R = L.rules(S().settings), start = R.first, end = SCHED_END, px = 46, y = t => (t - start) / 60 * px;
  const base = smPlaced(ev, pick).flatMap(smMeet);
  const clash = new Set(); base.forEach(a => base.forEach(b => { if (smHit(a, b)) { clash.add(a); clash.add(b); } }));
  const pv = preview ? S().offerings.find(o => o.id === preview) : null;
  const ghosts = pv ? smMeet(pv).map(g => ({ ...g, w: [...new Set(base.filter(b => smHit(g, b)).map(b => b.code))] })) : [];
  const blk = (m, cls, extra = '') => `<div class="smblk ${m.kind === 'lab' ? 'lab' : ''} ${m.o.kind === 'in' ? 'ge' : ''} ${cls}" style="top:${y(m.start) + 1}px;height:${y(m.end) - y(m.start) - 2}px"${extra}><b>${esc(m.code)}${m.kind === 'lab' ? ' lab' : ''}</b>${esc(m.o.label)}<br>${L.fmt(m.start)}–${L.fmt(m.end)}${m.w && m.w.length ? `<span class="tag">Clashes with ${esc(m.w.join(', '))}</span>` : ''}</div>`;
  const hours = []; for (let t = start; t < end; t += 60) hours.push(`<span style="top:${y(t)}px">${L.fmt(t).replace(':00', '')}</span>`);
  const lunch = R.lunchOpts.length ? [Math.min(...R.lunchOpts.map(w => w.start)), Math.max(...R.lunchOpts.map(w => w.end))] : null;
  return `<div></div>${L.DAYS.map(d => `<div class="dh">${d}</div>`).join('')}<div class="tcol" style="height:${y(end)}px">${hours.join('')}</div>` + L.DAYS.map((d, i) => `<div class="col" style="height:${y(end)}px">${lunch ? `<div class="lunch" style="top:${y(lunch[0])}px;height:${y(lunch[1]) - y(lunch[0])}px"></div>` : ''}${
    base.filter(m => m.day === i).map(m => blk(m, `${clash.has(m) ? 'clash' : ''} ${pv && m.code === pv.code ? 'dim' : ''} ${m.code === ui.smNew ? 'new' : ''}`, ` data-act="smun" data-code="${esc(m.code)}" role="button" tabindex="0" title="Take ${esc(m.code)} off"`)).join('')}${
    ghosts.filter(g => g.day === i).map(g => blk(g, 'ghost' + (g.w.length ? ' clash' : ''))).join('')}</div>`).join('');
}
function smChecks(ev, pick) {
  const R = L.rules(S().settings), base = smPlaced(ev, pick).flatMap(smMeet);
  const cl = [...new Set(base.flatMap(a => base.filter(b => smHit(a, b)).map(b => b.code)))];
  const nl = L.DAYS.filter((d, i) => { const l = base.filter(m => m.day === i); return l.length && !L.lunchFree(R, l); });
  const need = ev.items.filter(i => i.sections.length), miss = need.filter(i => !pick[i.code]).map(i => i.code);
  return { cl, nl, miss, need, n: need.length - miss.length };
}
function viewAdvise(id) {
  const s = S(), st = s.students.find(x => x.id === id); if (!st) return `<div class="empty">Student not found.</div>`;
  const T = term(), sm = smState(st), ev = L.evaluate(s, st, T), pick = sm.pick;
  const done = L.passed(s, st.id), recOf = code => (s.records.find(r => r.studentId === st.id && r.code === code) || {}).result || '';
  const curr = s.curriculum.filter(c => c.program === st.program && (!st.curYear || c.year === String(st.curYear)));
  const evc = new Set(ev.items.map(i => i.code));
  const state = c => done.has(c) ? 'passed' : /retake|fail|drop|incomplete/i.test(recOf(c)) ? 'retake' : evc.has(c) ? 'open' : 'locked';
  const total = curr.reduce((a, c) => a + (+(subj(c.code) || {}).units || 3), 0), got = curr.filter(c => done.has(c.code)).reduce((a, c) => a + (+(subj(c.code) || {}).units || 3), 0);
  const chk = smChecks(ev, pick), saved = s.advised.find(a => a.studentId === st.id && a.term === T);
  const chair = (s.settings['Prepared by'] || 'the Program Chairperson').split(',')[0].replace(/(\s+(MSc|MS|MA|MAEd|MAT|PhD|Ph\.D\.?|EdD|DrPH|LPT|RN|RMT|RCh|RChT)\.?)+$/i, '').trim();
  const step = sm.step;
  const top = `<div class="smtop"><span class="smmode">Student mode</span><div class="smwho"><b>${esc(st.first)} ${esc(st.last)}</b><span class="small sub">${esc(st.id)} · ${esc(st.program)} ${esc(st.curYear)} curriculum · Year ${esc(st.level)} · ${esc(st.type)}</span></div><button class="btn quiet sm" data-act="smexit">Exit</button></div>
    <nav class="smsteps" aria-label="Steps">${[['map', 'Where am I'], ['week', 'Assemble your week'], ['send', 'Send for approval']].map(([k, l], i) => `<button data-act="smstep" data-v="${k}" aria-pressed="${step === k}"><span>${i + 1}</span>${l}</button>`).join('')}</nav>`;
  if (step === 'map') {
    const years = [...new Set(curr.map(c => +c.level))].sort((a, b) => a - b), sems = ['1st', '2nd', 'Summer'];
    const tile = c => `<button class="smtile ${state(c.code)}" data-act="smtile" data-code="${esc(c.code)}"><b>${esc(c.code)}</b><span>${esc((subj(c.code) || {}).title || c.cls || '')} · ${+(subj(c.code) || {}).units || 3} units</span></button>`;
    return top + `<div class="smmapwrap"><div class="smside">
      <div class="card"><div class="row" style="flex-wrap:nowrap;gap:14px">${ring(got, total, 'smunits')}<div><span class="num heronum">${got}</span><div class="small sub">of ${total} units completed</div></div></div></div>
      <div class="card lead"><div class="small sub">PLATE's evaluation</div><h3 style="margin:2px 0 8px">Your subjects this term</h3>
        <div class="smevl">${ev.items.map((it, i) => `<button data-act="smtile" data-code="${esc(it.code)}" style="animation-delay:${150 + i * 110}ms"><b class="${it.tier === 0 ? 'rt' : ''}">${esc(it.code)}</b>${SM_TAG[it.tier] ? `<span class="smtag t${it.tier}">${SM_TAG[it.tier]}</span>` : ''}<span class="u">${it.units} units</span></button>`).join('') || '<p class="small muted">No subjects are open this term.</p>'}</div>
        <div class="row" style="justify-content:space-between;margin:8px 0 12px"><span class="sub small">${ev.items.length} subjects</span><b>${ev.units} units</b></div>
        <button class="btn main" data-act="smstep" data-v="week" style="width:100%" ${ev.items.length ? '' : 'disabled'}>Assemble your week</button></div>
      <div class="card">${smGrad(st, ev)}</div>
      <div class="card smlegend"><span><i class="passed"></i>Passed</span><span><i class="retake"></i>To retake</span><span><i class="open"></i>This term</span><span><i class="locked"></i>Not yet</span></div>
      <div class="card" id="smwhy" hidden></div></div>
      <div class="smmap" id="smmap"><svg id="smlines" aria-hidden="true"></svg>${years.map(yv => `<div class="smyr"><h3>Year ${yv}</h3>${sems.map(se => { const l = curr.filter(c => +c.level === yv && c.sem === se); return l.length ? `<div class="smsem"><b>${se === 'Summer' ? 'Summer' : se + ' semester'}</b>${l.map(tile).join('')}</div>` : ''; }).join('')}</div>`).join('')}</div></div>`;
  }
  if (step === 'week') {
    const deck = it => { const sj = subj(it.code) || {}, on = pick[it.code];
      return `<div class="smdeck ${on ? 'done' : ''}"><div class="h"><b>${esc(it.code)}</b>${SM_TAG[it.tier] ? `<span class="smtag t${it.tier}">${SM_TAG[it.tier]}</span>` : ''}<span class="small sub" style="margin-left:auto">${it.units} units</span></div><div class="small sub">${esc(sj.title || '')}</div>
        <div class="smcards">${it.sections.length ? it.sections.map(o => { const me = on === o.id, f = smFit(ev, pick, it.code, o);
          const cls = me ? 'on' : f.x.length ? 'x' : f.nl.length ? 'l' : '', lab = me ? 'Placed' : !(o.meetings || []).length ? 'No times yet' : f.x.length ? 'Clashes with ' + f.x.join(', ') : f.nl.length ? 'No lunch on ' + f.nl.join(', ') : 'Fits';
          return `<button class="smcard ${cls} ${o.kind === 'in' ? 'ge' : ''}" data-act="smpick" data-code="${esc(it.code)}" data-id="${o.id}" aria-pressed="${me}"><span class="sn">${esc(o.label)}${o.kind === 'in' && o.provider ? ' · ' + esc(o.provider) : ''}</span><span class="fit">${lab}</span><span class="sm">${(o.meetings || []).map(m => L.DAYS[m.day] + ' ' + L.fmt(m.start) + '–' + L.fmt(m.end)).join(' · ') || 'Times to follow'}</span></button>`; }).join('') : '<span class="small muted">No section yet. The office will schedule it.</span>'}</div></div>`; };
    return top + `<div class="smweek"><div class="smtray" id="smtray"><h2>Your subjects</h2>${ev.items.map(deck).join('')}</div>
      <div><div class="smgrid" id="smgrid">${smGridHTML(ev, pick, null)}</div></div>
      <div class="smside"><div class="card lead"><div class="small sub">Subjects placed</div><div><span class="num heronum">${chk.n}</span> <span class="sub">of ${chk.need.length}</span></div><div class="meter" style="margin:8px 0"><i class="${chk.cl.length ? 'cap' : chk.n === chk.need.length ? 'full' : ''}" style="width:${chk.need.length ? chk.n / chk.need.length * 100 : 100}%"></i></div><div class="small sub">${ev.units} units</div>
        <div class="small smchecks">${chk.cl.length ? `<div class="err">Clash: ${esc(chk.cl.join(' and '))}. Try another section.</div>` : ''}${chk.nl.length ? `<div class="warn">No lunch hour on ${esc(chk.nl.join(', '))}.</div>` : ''}${chk.miss.length ? `<div class="sub">Still to place: ${esc(chk.miss.join(', '))}</div>` : !chk.cl.length ? '<div class="ok">No clashes</div>' : ''}</div></div>
        <div class="card">${smGrad(st, ev)}</div><button class="btn main" data-act="smstep" data-v="send">Continue to send</button></div></div>`;
  }
  const ok = !chk.cl.length && !chk.miss.length;
  const stTxt = saved && saved.status === 'Approved' ? ['ok', 'Approved', ''] : saved && saved.status === 'Pending' ? ['sent', 'Sent to ' + chair, 'Waiting for approval'] : ['', 'Not sent yet', ''];
  return top + `<div class="smsend"><section class="panel"><h3>Your plan for ${esc(T)}</h3><table class="t"><thead><tr><th>Subject</th><th>Section</th><th>Schedule</th><th class="n">Units</th></tr></thead><tbody>${ev.items.map(it => { const o = s.offerings.find(x => x.id === pick[it.code]);
      return `<tr><td><b>${esc(it.code)}</b><div class="small sub">${esc((subj(it.code) || {}).title || '')}</div></td><td>${o ? esc(o.label) : it.sections.length ? '<span class="warn">Not placed</span>' : 'To be scheduled'}</td><td class="small">${o ? (o.meetings || []).map(meetText).join('<br>') : ''}</td><td class="n">${it.units}</td></tr>`; }).join('')}<tr><td colspan="3"><b>Total</b>${chk.cl.length ? ' <span class="err">· has a clash</span>' : ''}</td><td class="n"><b>${ev.units}</b></td></tr></tbody></table></section>
    <div class="smside"><div class="card smstatus ${stTxt[0]}"><div class="smst">${esc(stTxt[1])}</div>${stTxt[2] ? `<div class="small sub">${esc(stTxt[2])}</div>` : ''}</div>
      ${saved && saved.status ? '' : `<button class="btn main" data-act="smsend" ${ok ? '' : `aria-disabled="true" title="${chk.miss.length ? 'Place every subject first' : 'Fix the clash first'}"`}>Send to ${esc(chair.split(' ')[0])}</button>`}
      ${saved && saved.status === 'Pending' ? `<div class="card"><div class="small sub">Program Chairperson</div><div class="row" style="margin-top:8px"><button class="btn main" data-act="smapprove">Approve</button><button class="btn quiet" data-act="smstep" data-v="week">Adjust</button></div></div>` : ''}
      <div class="card">${smGrad(st, ev)}</div></div></div>`;
}
function smPinDialog(title, then) {
  const pin = S().settings['Student mode PIN'] || '';
  dlg.innerHTML = `<form method="dialog" style="display:flex;flex-direction:column;gap:14px;min-width:280px"><h2>${esc(title)}</h2>${pin ? '' : '<p class="small sub" style="margin:0">Set a 4-digit PIN. You need it to leave student mode and to approve.</p>'}
    <input name="p" type="password" inputmode="numeric" maxlength="4" pattern="[0-9]{4}" required autocomplete="off" aria-label="PIN" class="smpin">
    <p class="small err" id="smpinerr" style="margin:0" hidden>Wrong PIN</p><div class="row" style="justify-content:flex-end"><button class="btn quiet" value="cancel" formnovalidate>Cancel</button><button class="btn main" value="go">${pin ? 'Continue' : 'Set PIN'}</button></div></form>`;
  const form = dlg.querySelector('form');
  form.addEventListener('submit', e => { if (e.submitter && e.submitter.value === 'cancel') return; const v = form.p.value;
    if (!/^\d{4}$/.test(v)) { e.preventDefault(); return; }
    if (pin && v !== pin) { e.preventDefault(); dlg.querySelector('#smpinerr').hidden = false; form.p.value = ''; form.animate([{ transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'none' }], { duration: 240 }); return; }
    if (!pin) update(s => { s.settings['Student mode PIN'] = v; }, 'Set student mode PIN');
    setTimeout(then, 0); });
  dlg.showModal(); setTimeout(() => form.p.focus(), 30);
}
function smDraw(code) {
  const map = $('#smmap'), lines = $('#smlines'), why = $('#smwhy'); if (!map || !lines) return;
  ui.sm.sel = ui.sm.sel === code ? null : code; const sel = ui.sm.sel;
  lines.innerHTML = ''; map.classList.toggle('focus', !!sel); map.querySelectorAll('.smtile').forEach(t => t.classList.remove('sel', 'hl'));
  if (why) why.hidden = !sel; if (!sel) return;
  const st = S().students.find(x => x.id === ui.sm.sid), curr = S().curriculum.filter(c => c.program === st.program && (!st.curYear || c.year === String(st.curYear)));
  const box = map.getBoundingClientRect(); lines.setAttribute('width', map.scrollWidth); lines.setAttribute('height', map.scrollHeight);
  const at = c => { const t = map.querySelector(`.smtile[data-code="${CSS.escape(c)}"]`); if (!t) return null; const r = t.getBoundingClientRect(); return { x: r.left - box.left + map.scrollLeft, y: r.top - box.top + map.scrollTop, w: r.width, h: r.height, t }; };
  const me = at(sel); if (!me) return; me.t.classList.add('sel'); me.t.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: motionOn() ? 'smooth' : 'auto' });
  const pre = L.codesOf((curr.find(c => c.code === sel) || {}).pre), opens = c => curr.filter(x => L.codesOf(x.pre).includes(c)).map(x => x.code);
  const chain = []; const go = k => opens(k).forEach(u => { if (!chain.includes(u)) { chain.push(u); go(u); } }); go(sel);
  const path = (a, b, col) => { if (!a || !b) return; const same = Math.abs(a.x - b.x) < 10; const x1 = same ? a.x : a.x + a.w, y1 = a.y + a.h / 2, x2 = b.x, y2 = b.y + b.h / 2, mx = same ? a.x - 26 : (x1 + x2) / 2; lines.insertAdjacentHTML('beforeend', `<path d="M${x1} ${y1}C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}" fill="none" stroke="${col}" stroke-width="2" stroke-dasharray="600" stroke-dashoffset="${motionOn() ? 600 : 0}">${motionOn() ? '<animate attributeName="stroke-dashoffset" to="0" dur=".5s" fill="freeze"/>' : ''}</path>`); };
  pre.forEach(p => { const a = at(p); if (a) { a.t.classList.add('hl'); path(a, me, '#a6e8c6'); } });
  chain.forEach(u => { const a = at(u); if (a) a.t.classList.add('hl'); }); opens(sel).forEach(u => path(me, at(u), '#f5a524'));
  if (why) why.innerHTML = `<b>${esc(sel)}</b> <span class="small sub">${esc((subj(sel) || {}).title || '')}</span><p class="small" style="margin:6px 0 0">${pre.length ? `Needs ${esc(pre.join(' and '))}. ` : 'No prerequisite. '}${chain.length ? `Opens ${chain.length} later ${chain.length === 1 ? 'subject' : 'subjects'}: ${esc(chain.join(', '))}.` : 'Nothing later depends on it.'}</p>`;
}
// dragging section cards onto the week (mouse, pen and touch); pointing at a card previews it
let smDrag = null, smEat = false, smPv = '';
function smPreview(id) {
  if ((id || '') === smPv) return; smPv = id || ''; const g = $('#smgrid'); if (!g || !ui.sm) return;
  const st = S().students.find(x => x.id === ui.sm.sid); g.innerHTML = smGridHTML(L.evaluate(S(), st, term()), ui.sm.pick, id || null);
}
function smPlace(code, oid) { if (ui.sm.pick[code] === oid) delete ui.sm.pick[code]; else ui.sm.pick[code] = oid; ui.smNew = ui.sm.pick[code] ? code : null; smPv = ''; render(); ui.smNew = null; }
const smInGrid = e => { const g = $('#smgrid'); if (!g) return false; const r = g.getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; };
document.addEventListener('pointerover', e => { if (smDrag || e.pointerType !== 'mouse' || !ui.sm) return; const tray = e.target.closest && e.target.closest('#smtray'); if (!tray) return; const c = e.target.closest('.smcard'); smPreview(c && c.getAttribute('aria-pressed') !== 'true' ? c.dataset.id : null); });
document.addEventListener('pointerdown', e => { smEat = false; const c = e.target.closest && e.target.closest('.smcard'); if (!c || e.button) return; smDrag = { code: c.dataset.code, id: c.dataset.id, x: e.clientX, y: e.clientY, el: c, pid: e.pointerId, moved: false }; });
document.addEventListener('mousedown', e => { if (e.target.closest && e.target.closest('.smcard')) e.preventDefault(); });
document.addEventListener('pointermove', e => { const d = smDrag; if (!d || e.pointerId !== d.pid) return;
  if (!d.moved) { if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return; d.moved = true; const r = d.el.getBoundingClientRect(), f = d.el.cloneNode(true); f.classList.add('smfloat'); f.style.width = r.width + 'px'; d.dx = d.x - r.left; d.dy = d.y - r.top; document.body.append(f); document.body.classList.add('dragging'); d.f = f; d.el.classList.add('lift'); try { d.el.setPointerCapture(e.pointerId); } catch { } smPreview(d.id); }
  d.f.style.left = (e.clientX - d.dx) + 'px'; d.f.style.top = (e.clientY - d.dy) + 'px'; const g = $('#smgrid'); if (g) g.classList.toggle('over', smInGrid(e)); });
function smEnd(e, cancel) { const d = smDrag; if (!d || e.pointerId !== d.pid) return; smDrag = null; if (!d.moved) return; smEat = true; document.body.classList.remove('dragging');
  const ok = !cancel && smInGrid(e), g = $('#smgrid'); if (g) g.classList.remove('over'); d.el.classList.remove('lift');
  if (ok) { d.f.remove(); ui.sm.pick[d.code] = d.id; ui.smNew = d.code; smPv = ''; render(); ui.smNew = null; }
  else { const r = d.el.getBoundingClientRect(); d.f.animate([{ left: d.f.style.left, top: d.f.style.top }, { left: r.left + 'px', top: r.top + 'px' }], { duration: 220, easing: 'cubic-bezier(.2,.7,.2,1)' }).onfinish = () => d.f.remove(); smPreview(null); } }
document.addEventListener('pointerup', e => smEnd(e, false)); document.addEventListener('pointercancel', e => smEnd(e, true));

// ---------- Exams ----------
function viewExams() {
  const s = S(), T = term(), c = s.examCfg;
  const ex = s.exams.find(x => x.term === T && x.period === c.period);
  const dateOf = i => { if (!c.startDate) return 'Day ' + (i + 1); const d = new Date(c.startDate + 'T00:00'); let n = 0; while (true) { if (d.getDay() !== 0) { if (n === i) break; n++; } d.setDate(d.getDate() + 1); } return d.toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric' }); };
  const field = (k, l, t = 'text') => `<label class="f">${l}<input data-exam="${k}" type="${t}" value="${esc(c[k])}"></label>`;
  const byDay = {}; (ex ? ex.slots : []).forEach(x => (byDay[x.day] = byDay[x.day] || []).push(x));
  const name = id => (facOf(id) ? fullName(facOf(id)) : '');
  const table = Object.keys(byDay).sort().map(d => `<h3 class="dayh" style="margin-top:12px">${esc(dateOf(+d))}</h3><table class="t"><thead><tr><th>Time</th><th>Subject</th><th>Section</th><th>Room</th><th>Proctor</th></tr></thead><tbody>${byDay[d].sort((a, b) => a.start - b.start).map(x => `<tr><td class="tab">${L.fmt(x.start)} to ${L.fmt(x.end)}</td><td>${pill(x.code)}</td><td>${esc(x.label)}</td><td>${esc(x.room)}</td><td>${esc(name(x.proctor))}${x.proctor !== x.teacher ? `<span class="small warn"> · for ${esc((facOf(x.teacher) || {}).last || '')}</span>` : ''}</td></tr>`).join('')}</tbody></table>`).join('');
  return `<div class="pagehead"><div><h1>Exams</h1><p>${esc(T)} · Biology and Environmental Science sections only. Faculty proctor their own class unless two of their exams overlap.</p></div>
    <div class="row"><button class="btn main" data-act="genexam">Make timetable</button>${ex ? '<button class="btn quiet" data-act="print">Print</button>' : ''}</div></div>
    ${(() => { const e1 = ex || c.startDate ? 'done' : 'now', e2 = ex ? 'done' : c.startDate ? 'now' : '';
      return `<section class="panel ${e1}" style="margin-bottom:16px"><div class="ph"><h3 class="steph">${stepN(1, e1)}Exam settings</h3><span class="small muted">${c.startDate ? '' : 'Set the first exam day'}</span></div><div class="form">${field('period', 'Exam period')}${field('startDate', 'First exam day', 'date')}${field('days', 'Number of exam days', 'number')}${field('hours', 'Exam hours')}${field('lecMin', 'Minutes, lecture-only subjects', 'number')}${field('labMin', 'Minutes, subjects with lab', 'number')}</div><p class="small muted" style="margin:0">Sundays are skipped. Noon to 1 PM stays free. Rooms marked "Can host exams" on Term → Rooms are used.</p></section>
    <section class="panel ${ex ? 'lead ' : ''}${e2}"><div class="ph"><h3 class="steph">${stepN(2, e2)}Timetable</h3>${ex ? `<span class="small muted">${ex.slots.length} ${ex.slots.length === 1 ? 'exam' : 'exams'} placed</span>` : ''}</div>
      ${ex ? `${ex.failed.length ? `<p class="err" style="margin:0">Could not fit: ${esc(ex.failed.join(', '))}. Add an exam day or a room.</p>` : ''}${table}` : `<div class="empty">No timetable yet for this period. ${c.startDate ? 'Choose Make timetable.' : 'Set the exam settings above, then choose Make timetable.'} Staffed classes are needed first.</div>`}</section>`; })()}
    ${ex ? printBox(doc(c.period.toUpperCase() + ' EXAMINATION SCHEDULE', table.replace(/<span class="pill[^>]*>([^<]*)<\/span>/g, '$1'), T)) : ''}`;
}

// ---------- Reports (accreditation) ----------
const REPORTS = {
  faculty: ['Faculty profile', 'Area II, Faculty', () => { const T = term(); return [['Name', 'Status', 'Rank', 'Specialization', 'Designation', 'Contact hours', 'Preparations', 'Load status']].concat(active().map(f => { const os = S().offerings.filter(o => o.term === T && o.facultyId === f.id); const h = os.reduce((a, o) => a + hrs(o), 0); return [fullName(f), f.status, f.rank, f.spec, S().designations.filter(d => d.facultyId === f.id).map(d => d.title).join('; '), h, new Set(os.map(o => o.code)).size, L.status(h, L.limits(S(), f))]; })); }],
  history: ['Load history', 'Area II, Faculty', () => { const terms = S().terms; return [['Name'].concat(terms)].concat(active().map(f => [fullName(f)].concat(terms.map(t => S().offerings.filter(o => o.term === t && o.facultyId === f.id).reduce((a, o) => a + hrs(o), 0))))); }],
  rooms: ['Room use', 'Area VIII, Physical Plant and Facilities; Area IX, Laboratories', () => { const T = term(); const R = L.rules(S().settings); const avail = 5 * ((R.end.reg - R.first) / 60); return [['Room', 'Type', 'Capacity', 'Hours booked a week', 'Share of weekday hours', 'Classes']].concat(S().rooms.map(r => { const ms = L.allMeetings(S(), T).filter(m => m.room === r.code); const h = ms.reduce((a, m) => a + (m.end - m.start) / 60, 0); return [r.code, r.type, r.capacity, h, Math.round(h / avail * 100) + '%', new Set(ms.map(m => m.o.code + ' ' + m.o.label)).size]; })); }],
  servicing: ['Servicing summary', 'Instruction support to other colleges', () => { const T = term(); const by = {}; termOfferings().filter(o => o.kind === 'svc').forEach(o => { const k = o.college + '|' + o.code; const v = by[k] = by[k] || [o.college, o.code, 0, 0, 0]; v[2]++; v[4] += hrs(o); if (o.facultyId) v[3]++; }); return [['College', 'Subject', 'Sections', 'Staffed', 'Contact hours']].concat(Object.values(by)); }],
  sections: ['Classes per section', 'Area III, Curriculum and Instruction', () => [['Section', 'Subject', 'Faculty', 'Schedule', 'Room']].concat(termOfferings().filter(o => o.kind === 'own').map(o => [o.label, o.code, fullName(facOf(o.facultyId)), (o.meetings || []).map(meetText).join('; '), [...new Set((o.meetings || []).map(m => m.room).filter(Boolean))].join(', ')]))],
};
function viewReports(k) {
  const key = REPORTS[k] ? k : 'faculty'; const [title, area, make] = REPORTS[key]; const rows = make();
  return `<div class="pagehead"><div><h1>Reports</h1><p>${esc(term())} · Tables for accreditation evidence. Download as CSV to open in Sheets or Excel.</p></div><div class="row"><button class="btn" data-act="csv" data-k="${key}">Download CSV</button><button class="btn quiet" data-act="print">Print</button></div></div>
    <div class="seg" role="group" aria-label="Report" style="margin-bottom:16px">${Object.entries(REPORTS).map(([k2, [t]]) => `<button aria-pressed="${k2 === key}" data-go="#reports/${k2}">${t}</button>`).join('')}</div>
    <section class="panel paper"><div class="ph"><h3>${esc(title)}</h3><span class="small">Suggested for ${esc(area)}</span></div>${rows.length > 1 ? `<div class="scroll"><table class="t"><thead><tr>${rows[0].map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.slice(1).map(r => `<tr>${r.map(v => `<td${typeof v === 'number' ? ' class="n"' : ''}>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '<div class="empty">Nothing to report yet.</div>'}</section>
    ${printBox(doc(title.toUpperCase(), `<table><thead><tr>${rows[0].map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.slice(1).map(r => `<tr>${r.map(v => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`))}`;
}
function downloadCsv(key) {
  const rows = REPORTS[key][2](); const csv = rows.map(r => r.map(v => '"' + String(v ?? '').replace(/"/g, '""') + '"').join(',')).join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })); a.download = REPORTS[key][0] + ' ' + term() + '.csv'; a.click();
}

// ---------- Scenarios ----------
function scenariosPanel() {
  const T = term(); const list = S().scenarios.filter(x => x.term === T);
  const diff = sc => { const cur = Object.fromEntries(termOfferings().map(o => [o.id, o])); let fac = 0, time = 0; const lines = [];
    for (const o of sc.offerings) { const c = cur[o.id]; if (!c) continue; if (c.facultyId !== o.facultyId) { fac++; lines.push(`${o.code} ${o.label}: ${fullName(facOf(o.facultyId)) || 'no faculty'} → ${fullName(facOf(c.facultyId)) || 'no faculty'}`); } else if (JSON.stringify(c.meetings) !== JSON.stringify(o.meetings)) { time++; lines.push(`${o.code} ${o.label}: times differ`); } }
    return { fac, time, lines }; };
  return `<section class="panel"><div class="ph"><div><h3>Scenarios</h3><p class="muted small" style="margin:4px 0 0">Save the term's loading and times as a scenario, try another arrangement, then compare and keep the better one.</p></div><button class="btn sm main" data-act="scsave">Save current as scenario</button></div>
    ${list.length ? list.map(sc => { const d = diff(sc); return `<div class="card"><div class="row" style="justify-content:space-between"><div><b>${esc(sc.name)}</b><div class="small muted">Saved ${esc(sc.at.slice(0, 16).replace('T', ' '))} · differs from now: ${d.fac} faculty changes, ${d.time} time changes</div></div><div class="row"><button class="btn sm" data-act="scuse" data-id="${sc.id}">Switch to this</button><button class="btn quiet sm danger" data-act="scdel" data-id="${sc.id}">Delete</button></div></div>${d.lines.length ? `<details><summary class="small sub">Show differences</summary><ul class="issues small">${d.lines.slice(0, 40).map(l => `<li>${esc(l)}</li>`).join('')}</ul></details>` : ''}</div>`; }).join('') : '<div class="empty">No scenarios for this term.</div>'}</section>`;
}

// ---------- Google Sheets sync ----------
function syncPayload() {
  const s = S(); const rowsOf = (list, cols) => [cols].concat(list.map(x => cols.map(c => Array.isArray(x[c]) ? x[c].join(', ') : x[c] ?? '')));
  return { sentAt: new Date().toISOString(), term: s.term, tables: {
    Faculty: rowsOf(s.faculty, ['id', 'last', 'first', 'mi', 'post', 'status', 'rank', 'email', 'spec', 'quals', 'active']),
    Subjects: rowsOf(s.subjects, ['code', 'title', 'lec', 'lab', 'units', 'discipline', 'college', 'sem']),
    Rooms: rowsOf(s.rooms, ['code', 'building', 'floor', 'type', 'capacity']),
    Sections: rowsOf(s.sections, ['term', 'program', 'year', 'name', 'students']),
    Servicing: rowsOf(s.servicing, ['term', 'college', 'program', 'code', 'count', 'names', 'students', 'setting', 'days', 'start', 'end']),
    Classes: [['Term', 'Code', 'Section', 'College', 'Faculty', 'Type', 'Day', 'Start', 'End', 'Room']].concat(s.offerings.flatMap(o => (o.meetings && o.meetings.length ? o.meetings : [null]).map(m => [o.term, o.code, o.label, o.college, fullName(facOf(o.facultyId)), m ? m.kind : '', m ? L.DAYS[m.day] : '', m ? L.fmt(m.start) : '', m ? L.fmt(m.end) : '', m ? m.room : '']))),
    Consultation: [['Term', 'Faculty', 'Block', 'Day', 'Start', 'End']].concat(s.consult.map(c => [c.term, fullName(facOf(c.facultyId)), L.blockKind(c), L.DAYS[c.day], L.fmt(c.start), L.fmt(c.end)])),
    Students: rowsOf(s.students, ['id', 'last', 'first', 'program', 'curYear', 'level', 'type', 'status']),
    Grades: rowsOf(s.records, ['studentId', 'code', 'result']),
  } };
}
async function syncNow() {
  const url = S().syncUrl; if (!/^https:\/\/script\.google\.com\//.test(url)) return toast('Paste the Apps Script web app address first.');
  try { await fetch(url, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(syncPayload()) }); update(s => { s.syncedAt = new Date().toISOString(); }, 'Sync'); toast('Sent to Google Sheets. Open the sheet to confirm.'); }
  catch { toast('Could not reach Google. Check the connection and try again.'); }
}
const APPS_SCRIPT = `// PLATE → Google Sheets. Paste into Extensions → Apps Script of a new Google Sheet,
// then Deploy → New deployment → Web app → Execute as: Me, Who has access: Anyone. Copy the web app URL into PLATE.
function doPost(e) {
  var data = JSON.parse(e.postData.contents);
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(data.tables).forEach(function (name) {
    var rows = data.tables[name];
    var sh = ss.getSheetByName(name) || ss.insertSheet(name);
    sh.clearContents();
    if (rows.length) sh.getRange(1, 1, rows.length, rows[0].length).setValues(rows);
    sh.setFrozenRows(1);
  });
  var log = ss.getSheetByName('Sync log') || ss.insertSheet('Sync log');
  log.appendRow([new Date(), data.term, data.sentAt]);
  return ContentService.createTextOutput('ok');
}`;
function syncPanel() {
  const s = S();
  return `<section class="panel"><h3>Google Sheets copy</h3><p class="sub small" style="margin:0">Sends faculty, subjects, rooms, sections, servicing, classes, consultation, students and grades to a Google Sheet. Evaluation data is never sent.</p>
    <label class="f">Apps Script web app address<input data-sync value="${esc(s.syncUrl)}" placeholder="https://script.google.com/macros/s/…/exec"></label>
    <div class="row"><button class="btn main" data-act="syncnow">Send to Google Sheets</button><span class="small muted">${s.syncedAt ? 'Last sent ' + esc(s.syncedAt.slice(0, 16).replace('T', ' ')) : 'Not sent yet'}</span></div>
    <details><summary class="small sub">Set up the Google Sheet (one time)</summary><ol class="small sub"><li>Create a Google Sheet in the department Drive.</li><li>Open Extensions → Apps Script, replace the code with the script below, and save.</li><li>Deploy → New deployment → Web app. Execute as Me, access Anyone. Copy the URL here.</li></ol><button class="btn sm" data-act="copyscript">Copy script</button><pre class="code">${esc(APPS_SCRIPT)}</pre></details></section>`;
}

// ---------- events ----------
document.addEventListener('click', async e => {
  const go = e.target.closest('[data-go]'); if (go) { location.hash = go.dataset.go; return; }
  const b = e.target.closest('[data-act]'); if (!b || b.tagName === 'INPUT' || b.tagName === 'SELECT') return;
  if (b.getAttribute('aria-disabled') === 'true' && b.dataset.act !== 'tick') return;
  const a = b.dataset.act, id = b.dataset.id;
  if (a === 'smtile') { smDraw(b.dataset.code); return; }
  if (a === 'smstep') { ui.sm.step = b.dataset.v; ui.sm.sel = null; smPv = ''; render(); window.scrollTo(0, 0); return; }
  if (a === 'smpick') { if (smEat) { smEat = false; return; } smPlace(b.dataset.code, id); return; }
  if (a === 'smun') { delete ui.sm.pick[b.dataset.code]; render(); return; }
  if (a === 'smstart') { const sid = decodeURIComponent(location.hash.split('/')[1]); smPinDialog(S().settings['Student mode PIN'] ? 'Start student mode' : 'Set a PIN for student mode', () => { ui.sm = null; ui.smLock = '#advise/' + encodeURIComponent(sid); location.hash = ui.smLock; }); return; }
  if (a === 'smexit') { smPinDialog('Enter your PIN to leave student mode', () => { const sid = ui.sm.sid; ui.smLock = null; location.hash = '#students/' + encodeURIComponent(sid); }); return; }
  if (a === 'smsend') { const sid = ui.sm.sid, items = Object.entries(ui.sm.pick).map(([code, offeringId]) => ({ code, offeringId }));
    const st = S().students.find(x => x.id === sid); L.evaluate(S(), st, term()).items.filter(i => !ui.sm.pick[i.code]).forEach(i => items.push({ code: i.code, offeringId: null }));
    update(s => { s.advised = s.advised.filter(x => !(x.studentId === sid && x.term === s.term)); s.advised.push({ studentId: sid, term: s.term, items, status: 'Pending', sentAt: new Date().toISOString() }); }, 'Send advised load'); ui.adv = null; return; }
  if (a === 'smapprove') { smPinDialog('Enter your PIN to approve', () => { const sid = ui.sm.sid; update(s => { const r = s.advised.find(x => x.studentId === sid && x.term === s.term); if (r) { r.status = 'Approved'; r.approvedAt = new Date().toISOString(); } }, 'Approve advised load'); ui.adv = null; toast('Approved. The advising slip is ready to print.'); }); return; }
  if (a === 'handoff') handoffDialog(b.dataset.code, b.dataset.college || '');
  if (a === 'takeback') { const ids = new Set(b.dataset.ids.split(',')); update(s => { s.offerings.forEach(o => { if (ids.has(o.id)) delete o.handoff; }); }, 'Take back'); toast(`${ids.size} ${ids.size === 1 ? 'section is' : 'sections are'} back in Leftovers.`); }
  if (a === 'svcopen') { ui.svcOpen = ui.svcOpen === b.dataset.code ? null : b.dataset.code; render(); }
  if (a === 'svcleft') { ui.view = 'faculty'; ui.lq = b.dataset.code; ui.disc = []; location.hash = '#loading'; render(); }
  if (a === 'pick') { ui.picked = true; ui.sel = id; ui.ticked = []; ui.open = null; ui.next = null; ui.view = 'faculty'; render(); }
  if (a === 'pickfor') { ui.picked = true; ui.sel = id; ui.ticked = []; ui.open = b.dataset.code; ui.next = null; ui.view = 'faculty'; render(); }
  if (a === 'lview') { ui.view = b.dataset.v; render(); }
  if (a === 'disc') { const v = b.dataset.v; ui.disc = !v ? [] : ui.disc.includes(v) ? ui.disc.filter(x => x !== v) : ui.disc.concat(v); render(); }
  if (a === 'opensubj') { ui.open = ui.open === b.dataset.code ? null : b.dataset.code; render(); }
  if (a === 'tick') { if (ui.ticked.includes(id)) ui.ticked = ui.ticked.filter(x => x !== id); else if (b.getAttribute('aria-disabled') !== 'true') ui.ticked.push(id); render(); }
  if (a === 'lockload') { const was = isLocked(id); update(s => { s.loadLocks = (s.loadLocks || []).filter(x => !(x.term === s.term && x.facultyId === id)); if (!was) s.loadLocks.push({ term: s.term, facultyId: id, at: new Date().toISOString() }); }, was ? 'Unlock load' : 'Lock load');
    if (!was) { const nx = facRows().find(r => !r.locked && r.f.id !== id); toast(`${fullName(facOf(id))}'s load is locked.${nx ? ' Next: ' + fullName(nx.f).replace(/\.$/, '') + '.' : ' Every load is accepted.'}`); } }
  if (a === 'assign' && isLocked(ui.sel)) { toast('This load is locked. Unlock it to add classes.'); return; }
  if (a === 'assign') {
    const fid = ui.sel, ids = ui.ticked.slice(); flyPrep(ids.map(i => app.querySelector(`.sec[data-id="${CSS.escape(i)}"]`))); ui.ticked = [];
    update(s => s.offerings.forEach(o => { if (ids.includes(o.id)) o.facultyId = fid; }), 'Assign classes');
    const nx = facRows().find(r => r.f.id !== fid && r.need > 0); ui.next = nx ? nx.f.id : null; render();
  }
  if (a === 'unassign' && isLocked((S().offerings.find(x => x.id === id) || {}).facultyId)) { toast('This load is locked. Unlock it to take classes off.'); return; }
  if (a === 'unassign') update(s => { const o = s.offerings.find(x => x.id === id); o.facultyId = null; if (o.setting !== 'Fixed') o.meetings = []; }, 'Remove class');
  if (a === 'lens') { ui.lens = b.dataset.v; ui.ent = null; render(); }
  if (a === 'generate') startGenerate();
  if (a === 'blocks') blocksDialog();
  if (a === 'propose') proposeDialog();
  if (a === 'absorb') { const H = hiringNeeds(); ui.stagger = true; update(st => H.absorbed.forEach(x => { const o = st.offerings.find(z => z.id === x.o.id); if (o) o.facultyId = x.f.id; }), 'Assign open classes to current faculty');
    toast(`Assigned ${H.absorbed.length} ${H.absorbed.length === 1 ? 'class' : 'classes'} to current faculty, up to their standard load.`); }
  if (a === 'facform') facultyFormDialog();
  if (a === 'stuform') studentFormDialog();
  if (a === 'clearsched' && confirm('Clear the days and times of every class, the consultation, research and extension blocks, and offered slots for incoming classes this term? Fixed servicing times and confirmed incoming times are kept. You can undo this.')) update(s => { s.offerings.forEach(o => { if (o.term !== s.term) return; if (o.kind === 'in') { if (o.status !== 'Confirmed') { o.meetings = []; o.status = 'Waiting'; } return; } if (o.setting !== 'Fixed') { o.meetings = []; delete o.lecSplit; } }); s.consult = s.consult.filter(c => c.term !== s.term); }, 'Clear times');
  if (a === 'editmeet') { const ob = S().offerings.find(x => x.id === id); if (ob && ob.kind === 'in') incomingDialog(id); else meetingDialog(id); }
  if (a === 'inedit') incomingDialog(id);
  if (a === 'confirmall') update(s => s.offerings.forEach(o => { if (o.term === s.term && o.kind === 'in' && o.provider === b.dataset.v && o.status === 'Offered') o.status = 'Confirmed'; }), 'Confirm offered times');
  if (a === 'addrow') { const c = b.dataset.coll; update(s => { s[c].push(TABLES[c].add()); if (c === 'sections' || c === 'servicing') syncOfferings(s); }, 'Add row');
    render(); const i = S()[c].length - 1; const el = app.querySelector(`[data-coll="${c}"][data-i="${i}"]`); if (el) { el.scrollIntoView({ block: 'center' }); el.focus({ preventScroll: true }); } }
  if (a === 'delrow') { const c = b.dataset.coll, i = +b.dataset.i; const row = S()[c][i]; const used = c === 'sections' ? termOfferings().filter(o => o.sectionId === row.id && o.facultyId).length : c === 'servicing' ? termOfferings().filter(o => o.requestId === row.id && o.facultyId).length : 0;
    if (used && !confirm(`${used} assigned classes belong to this row and will be removed. Continue?`)) return;
    update(s => { s[c].splice(i, 1); if (c === 'sections' || c === 'servicing') syncOfferings(s); }, 'Remove row'); }
  if (a === 'addterm') { const t = prompt('Name of the new term, for example "1st sem 2027-2028"'); if (t && !S().terms.includes(t)) update(s => { s.terms.push(t.trim()); s.term = t.trim(); }, 'Add term'); }
  if (a === 'backup') downloadBackup();
  if (a === 'reset' && confirm('Replace everything on this device with the intake sheet data? Download a backup first if you need your changes.')) { await resetToIntake(); toast('Reset to intake data. Undo is available.'); }
  if (a === 'addfac') { const nid = uid(); update(s => s.faculty.push({ id: nid, emp: '', last: 'New', first: 'Faculty', mi: '', post: '', status: '', rank: '', email: '', hired: '', spec: '', quals: [], latestEnd: '', heat: '', ground: '', unavailable: '', active: 'Yes', photo: '' }), 'Add faculty'); location.hash = '#faculty/' + nid; }
  if (a === 'delfac') { const n = termOfferings().filter(o => o.facultyId === id).length; if (dlg.open) dlg.close(); if (confirm(`Delete ${fullName(facOf(id))}?${n ? ` Their ${n} classes this term go back to Leftovers.` : ''} To keep the record, set Active to No instead.`)) { update(s => { s.faculty = s.faculty.filter(f => f.id !== id); s.designations = s.designations.filter(d => d.facultyId !== id); s.offerings.forEach(o => { if (o.facultyId === id) { o.facultyId = null; if (o.setting !== 'Fixed') o.meetings = []; } }); }, 'Delete faculty'); location.hash = '#faculty'; } }
  if (a === 'facday') { const day = +b.dataset.day; update(s => { const f = s.faculty.find(x => x.id === id); const cur = L.parseDays(f.days || ''); const next = cur.includes(day) ? cur.filter(d => d !== day) : cur.concat(day); f.days = L.DAYS.filter((_, i) => next.includes(i)).join(', '); }, 'Change available days'); }
  if (a === 'adddes') update(s => s.designations.push({ facultyId: id, title: '', deload: 0, office: '', memo: '', start: new Date().toISOString().slice(0, 10), end: '' }), 'Add designation');
  if (a === 'print') { if (id) logProgram(id, { hash: L.programHash(S(), id, term()), at: new Date().toISOString(), signed: false }); setTimeout(() => window.print(), 50); }
  if (a === 'printall') { const at = new Date().toISOString(); active().filter(f => termOfferings().some(o => o.facultyId === f.id)).forEach(f => logProgram(f.id, { hash: L.programHash(S(), f.id, term()), at, signed: false })); setTimeout(() => window.print(), 50); }
  if (a === 'emailed') setTimeout(() => logProgram(id, { emailed: new Date().toISOString() }), 300);
  if (a === 'suggest') { const st = S().students.find(x => x.id === decodeURIComponent(location.hash.split('/')[1])); const r = L.suggestLoad(S(), st, term()); ui.adv = { sid: st.id, items: r.picked.map(p => ({ code: p.code, offeringId: p.o ? p.o.id : null })) }; render(); toast(`Suggested ${r.picked.length} subjects, ${r.units} units. Adjust, then save.`); }
  if (a === 'advadd') { const own = termOfferings().find(o => o.code === b.dataset.code && o.kind === 'own'); ui.adv.items.push({ code: b.dataset.code, offeringId: own ? own.id : null }); render(); }
  if (a === 'advdel') { ui.adv.items = ui.adv.items.filter(i => i.code !== b.dataset.code); render(); }
  if (a === 'saveadv') { const sid = ui.adv.sid, items = ui.adv.items.slice(); update(s => { s.advised = s.advised.filter(x => !(x.studentId === sid && x.term === s.term)); s.advised.push({ studentId: sid, term: s.term, items, at: new Date().toISOString() }); }, 'Save advised load'); toast('Advised load saved.'); }
  if (a === 'genexam') { let r; update(s => { r = L.examTimetable(s, s.term, s.examCfg); s.exams = s.exams.filter(x => !(x.term === s.term && x.period === s.examCfg.period)); s.exams.push({ term: s.term, period: s.examCfg.period, slots: r.slots, failed: r.failed.map(o => o.code + ' ' + o.label) }); }, 'Make exam timetable'); toast(`${r.slots.length} ${r.slots.length === 1 ? 'exam' : 'exams'} placed` + (r.failed.length ? `, ${r.failed.length} could not fit` : '')); }
  if (a === 'csv') downloadCsv(b.dataset.k);
  if (a === 'scsave') { const n = prompt('Name for this scenario', 'Draft ' + new Date().toLocaleString('en-PH')); if (n) update(s => s.scenarios.push({ id: uid(), term: s.term, name: n, at: new Date().toISOString(), offerings: JSON.parse(JSON.stringify(s.offerings.filter(o => o.term === s.term))), consult: JSON.parse(JSON.stringify(s.consult.filter(c => c.term === s.term))) }), 'Save scenario'); }
  if (a === 'scuse') { const sc = S().scenarios.find(x => x.id === id); if (confirm(`Switch the term to "${sc.name}"? The current arrangement is saved as a scenario first.`)) update(s => { const T = s.term; s.scenarios.push({ id: uid(), term: T, name: 'Before switching to ' + sc.name, at: new Date().toISOString(), offerings: JSON.parse(JSON.stringify(s.offerings.filter(o => o.term === T))), consult: s.consult.filter(c => c.term === T) }); s.offerings = s.offerings.filter(o => o.term !== T).concat(JSON.parse(JSON.stringify(sc.offerings))); s.consult = s.consult.filter(c => c.term !== T).concat(JSON.parse(JSON.stringify(sc.consult || []))); syncOfferings(s); }, 'Switch scenario'); }
  if (a === 'scdel' && confirm('Delete this scenario?')) update(s => { s.scenarios = s.scenarios.filter(x => x.id !== id); }, 'Delete scenario');
  if (a === 'syncnow') syncNow();
  if (a === 'copyscript') { navigator.clipboard.writeText(APPS_SCRIPT).then(() => toast('Script copied.'), () => toast('Select the script and copy it.')); }
  if (a === 'cmd') openCommand();
  if (a === 'distrib') distributeDialog(b.dataset.code);
  if (a === 'copy') { ui.copy = b.dataset.v; render(); }
  if (a === 'delphoto' && confirm('Remove this portrait? The initials will show instead. You can undo this.')) update(s => { s.faculty.find(f => f.id === id).photo = ''; }, 'Remove portrait');
  if (a === 'recrop') cropPortrait(facOf(id).photo, id);
  if (a === 'ffilter') { ui.ffilter = b.dataset.v; render(); }
  if (a === 'editfac') editDialog(id);
  if (a === 'rec') recordDialog(b.dataset.coll, b.dataset.rid, b.dataset.fid);
  if (a === 'unqual') update(s => { const f = s.faculty.find(x => x.id === id); f.quals = f.quals.filter(c => c !== b.dataset.code); }, 'Edit qualified subjects');
  if (a === 'logodel') update(s => { delete s.logos[b.dataset.name]; delete s.logoMeta[b.dataset.name]; }, 'Remove logo');
  if (a === 'logo') { const name = b.dataset.name; const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.onchange = async () => { try { const url = await shrink(inp.files[0], name.startsWith('__') ? 240 : /^(college|unit):/.test(name) ? 160 : 96, 'image/png'); const dark = await isDarkLogo(url); update(s => { s.logos[name] = url; s.logoMeta[name] = { dark }; }, 'Add logo'); } catch (err) { alert(err.message); } }; inp.click(); }
  if ((a === 'adddes' || a === 'delrow' || a === 'facday') && ui.editing && dlg.open) setTimeout(() => editDialog(ui.editing, true), 0);
  if (a === 'lock') lockVault();
  if (a === 'evalfac') { ui.evalFac = id; render(); }
  if (a === 'chpass') { const p = prompt('New passcode (at least 8 characters)'); if (p && p.length >= 8) { const v = await V.changePasscode(S().vault, ui.vaultKey, p); update(s => { s.vault = v; }, 'Change passcode'); toast('Passcode changed.'); } else if (p) toast('The passcode needs at least 8 characters.'); }
});
document.addEventListener('paste', e => {
  const t = e.target; if (!(t.dataset && t.dataset.coll === 'servicing' && t.dataset.k === 'names')) return;
  const txt = (e.clipboardData || window.clipboardData).getData('text'); if (!/[\n\t]/.test(txt)) return;
  e.preventDefault(); const joined = txt.split(/[\r\n\t]+/).map(x => x.trim()).filter(Boolean).join(', ');
  t.setRangeText((t.selectionStart > 0 && t.value.slice(0, t.selectionStart).trim() && !/,\s*$/.test(t.value.slice(0, t.selectionStart)) ? ', ' : '') + joined, t.selectionStart, t.selectionEnd, 'end');
  t.dispatchEvent(new Event('change', { bubbles: true }));
});
document.addEventListener('input', e => { if (e.target.hasAttribute('data-lsearch')) { ui.lq = e.target.value; render(); } });
document.addEventListener('change', async e => {
  const t = e.target;
  if (t.dataset.coll === 'servicing' && t.dataset.k === 'names') { const n = L.expandSections(t.value).length; const r = S().servicing[+t.dataset.i]; if (n > (+r.count || 0)) r.count = n; }
  if (t.dataset.coll === 'servicing' && t.dataset.k === 'code') { t.value = t.value.trim().toUpperCase(); if (t.value && !subj(t.value)) newSubjectDialog(t.value, S().servicing[+t.dataset.i]); }
  if (t.dataset.coll === 'subjects' && ['title', 'lec', 'lab', 'units'].includes(t.dataset.k)) { const sj = S().subjects[+t.dataset.i]; if (sj && sj.needsDetails) { delete sj.needsDetails; sj.notes = String(sj.notes || '').replace(/^Needs details[^.]*\.\s*/, ''); } }
  if (t.dataset.coll) { const c = t.dataset.coll, i = +t.dataset.i, k = t.dataset.k; update(s => { s[c][i][k] = t.type === 'number' ? (t.value === '' ? '' : +t.value) : t.value; if (c === 'sections' || c === 'servicing' || c === 'curriculum' || c === 'subjects' || c === 'providers') syncOfferings(s); }, 'Edit ' + c); }
  else if (t.dataset.setting) update(s => { s.settings[t.dataset.setting] = t.value; }, 'Edit rule');
  else if (t.dataset.fac) { update(s => { s.faculty.find(f => f.id === t.dataset.fac)[t.dataset.k] = t.value; }, 'Edit faculty'); if (t.dataset.k === 'status' && ui.editing && dlg.open) setTimeout(() => editDialog(ui.editing, true), 0); }
  else if (t.dataset.qual) update(s => { const f = s.faculty.find(x => x.id === t.dataset.qual); f.quals = t.checked ? [...new Set(f.quals.concat(t.value))] : f.quals.filter(q => q !== t.value); }, 'Edit qualified subjects');
  else if (t.dataset.act === 'term') { update(s => { s.term = t.value; syncOfferings(s); }, 'Change term'); ui.ticked = []; ui.next = null; }
  else if (t.dataset.act === 'ent') { ui.ent = t.value; render(); }
  else if (t.dataset.photo && t.files[0]) { const fid = t.dataset.photo; const file = t.files[0]; t.value = ''; cropPortrait(URL.createObjectURL(file), fid); }
  else if (t.dataset.addqual) { const code = t.value.trim().split(/\s/)[0].toUpperCase(); const known = S().subjects.find(x => x.code.toUpperCase() === code); if (known) update(s => { const f = s.faculty.find(x => x.id === t.dataset.addqual); if (!f.quals.includes(known.code)) f.quals.push(known.code); }, 'Edit qualified subjects'); else if (t.value) toast('No subject with the code ' + t.value); t.value = ''; }
  else if (t.dataset.pref) update(s => { let p = s.preferences.find(x => x.facultyId === t.dataset.pref && x.term === s.term); if (!p) { p = { facultyId: t.dataset.pref, term: s.term }; s.preferences.push(p); } p[t.dataset.k] = t.value; }, 'Edit preferences');
  else if (t.dataset.signed) logProgram(t.dataset.signed, { signed: t.checked });
  else if (t.dataset.rec) update(s => { s.records = s.records.filter(r => !(r.studentId === t.dataset.rec && r.code === t.dataset.code)); if (t.value) s.records.push({ studentId: t.dataset.rec, code: t.dataset.code, result: t.value, term: s.term }); }, 'Record grade');
  else if (t.dataset.advsec) { const it = ui.adv.items.find(i => i.code === t.dataset.advsec); it.offeringId = t.value; render(); }
  else if (t.dataset.printcfg) update(s => { s.printCfg[t.dataset.printcfg] = t.value; }, 'Print header and footer');
  else if (t.dataset.exam) update(s => { s.examCfg[t.dataset.exam] = t.type === 'number' ? +t.value : t.value; }, 'Exam settings');
  else if (t.dataset.sync !== undefined && t.hasAttribute('data-sync')) update(s => { s.syncUrl = t.value.trim(); }, 'Sync address');
  else if (t.dataset.act === 'restore' && t.files[0]) { try { await restoreBackup(t.files[0]); toast('Backup restored. Undo is available.'); } catch (err) { alert(err.message); } }
  else if (t.dataset.ev) { const r = ui.vaultData.records.find(x => x.facultyId === t.dataset.ev && x.term === term()); const max = t.dataset.k === 'extension' ? 10 : 100; let v = t.value === '' ? null : Math.max(0, Math.min(max, +t.value)); r[t.dataset.k] = v; await saveVault(); }
});
document.addEventListener('submit', async e => {
  const f = e.target; if (!f.dataset.form) return; e.preventDefault();
  const d = Object.fromEntries(new FormData(f));
  if (f.dataset.form === 'vaultnew') {
    if (d.p1 !== d.p2) return alert('The two passcodes do not match.');
    const rk = V.recoveryKey();
    const { vault, key } = await V.create(d.p1, rk, { records: [] });
    update(s => { s.vault = vault; }, 'Create evaluation lock');
    ui.vaultKey = key; ui.vaultData = { records: [] }; lockSoon();
    dlg.innerHTML = `<form method="dialog" style="display:flex;flex-direction:column;gap:12px"><h2>Your recovery key</h2><p class="sub" style="margin:0">If you forget the passcode, this key is the only way back in. Write it down and keep it somewhere safe. PLATE will not show it again.</p><p class="num" style="font-size:20px;letter-spacing:.04em;margin:8px 0;user-select:all">${rk}</p><div class="row" style="justify-content:flex-end"><button class="btn main">I saved the key</button></div></form>`;
    dlg.onclose = () => { render(); dlg.onclose = null; }; dlg.showModal();
  }
  if (f.dataset.form === 'unlock') {
    try { const r = await V.open(S().vault, d.p, !!d.rec); ui.vaultKey = r.key; ui.vaultData = r.data; lockSoon(); render(); }
    catch { alert(d.rec ? 'That recovery key does not match.' : 'That passcode does not match.'); }
  }
});
['pointerdown', 'keydown'].forEach(ev => document.addEventListener(ev, lockSoon, { passive: true }));
// ---------- drag and drop ----------
document.addEventListener('dragstart', e => {
  const el = e.target.closest && e.target.closest('[data-drag]'); if (!el) return;
  if (el.dataset.drag === 'sec') return startLoadingDrag(e, el);
  startScheduleDrag(e, el);
});
document.addEventListener('dragend', () => { endScheduleDrag(); endLoadingDrag(); });
document.addEventListener('dragover', e => { if (ui.drag) scheduleDragOver(e); else if (ui.dragSec) loadingDragOver(e); });
document.addEventListener('drop', e => { if (ui.drag) scheduleDrop(e); else if (ui.dragSec) loadingDrop(e); });
function fitFor(o, r) {
  if (r.locked) return { ok: false, text: 'Load locked' };
  const after = r.h + hrs(o), clash = fixedClash(o, r.f);
  if (clash) return { ok: false, text: clash };
  if (after > r.lim.cap) return { ok: false, text: 'Would be ' + after + ' hrs, above the cap' };
  return { ok: true, text: '→ ' + after + ' hrs · ' + L.status(after, r.lim) + (r.f.quals.includes(o.code) ? '' : ' · not in qualified subjects') };
}
function startLoadingDrag(e, el) {
  const o = S().offerings.find(x => x.id === el.dataset.id); if (!o) return;
  ui.dragSec = o; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', o.id);
  const rows = facRows();
  document.querySelectorAll('.fac[data-drop]').forEach(b => { const r = rows.find(x => x.f.id === b.dataset.id); const fit = fitFor(o, r); b.querySelector('.pv').textContent = fit.text; b.classList.add(fit.ok ? 'can' : 'cannot'); });
}
function endLoadingDrag() { ui.dragSec = null; document.querySelectorAll('.fac[data-drop]').forEach(b => { b.classList.remove('can', 'cannot', 'over'); const p = b.querySelector('.pv'); if (p) p.textContent = ''; }); }
function loadingDragOver(e) { const b = e.target.closest('.fac[data-drop]'); document.querySelectorAll('.fac.over').forEach(x => x !== b && x.classList.remove('over')); if (!b || !b.classList.contains('can')) return; e.preventDefault(); b.classList.add('over'); }
function loadingDrop(e) {
  const b = e.target.closest('.fac[data-drop]'); const o = ui.dragSec; if (!b || !o || !b.classList.contains('can')) return; e.preventDefault();
  const fid = b.dataset.id; endLoadingDrag(); ui.ticked = ui.ticked.filter(x => x !== o.id);
  update(s => { s.offerings.find(x => x.id === o.id).facultyId = fid; }, 'Assign class');
  toast(o.code + ' ' + o.label + ' assigned to ' + fullName(facOf(fid)));
}
document.addEventListener('keydown', e => { if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && !document.querySelector('dialog[open]')) { e.preventDefault(); openCommand(); } });
document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) { e.preventDefault(); doUndo(); } });
function doUndo() { const l = undo(); if (l) toast('Undone: ' + l); }
$('#undo').onclick = doUndo;
$('#backup').onclick = downloadBackup;
window.addEventListener('plate-save-failed', () => alert('PLATE could not save on this device (storage is full or blocked). Download a backup now.'));
// Page changes. With View Transitions (Chrome, Edge): moving between tabs slides in the tab's direction; opening an
// item (a faculty card, a student) grows the shared parts, portrait and name, into the page that opens.
let lastHash = location.hash;
window.addEventListener('hashchange', () => {
  if (ui.smLock && location.hash !== ui.smLock) { location.hash = ui.smLock; return; } // student mode stays put until the PIN is entered
  const from = (lastHash.slice(1) || 'loading').split('/'), to = (location.hash.slice(1) || 'loading').split('/'); lastHash = location.hash;
  // shared parts only between pages that show the same item: a list and its detail page, or Loading and a profile
  const pair = (from[0] === to[0] && (from[1] || to[1])) || (from[0] === 'loading' && to[0] === 'faculty' && to[1]) || (to[0] === 'loading' && from[0] === 'faculty' && from[1]);
  const go = () => { render(); if (pair) sharedNames(to, from); app.focus({ preventScroll: true }); window.scrollTo(0, 0); slideNav(); };
  if (!document.startViewTransition || !motionOn()) return go();
  const fi = NAV_ORDER.indexOf(from[0]), ti = NAV_ORDER.indexOf(to[0]);
  document.documentElement.dataset.vt = from[0] === to[0] ? (to.length > from.length ? 'in' : 'out') : ti >= fi ? 'fwd' : 'back';
  if (pair) sharedNames(from, to); ui.vt = true;
  const t = document.startViewTransition(go);
  t.finished.finally(() => { delete document.documentElement.dataset.vt; ui.vt = false; clearShared(); });
});
const NAV_ORDER = ['term', 'loading', 'schedule', 'servicing', 'faculty', 'students', 'exams', 'reports', 'evaluation', 'print'];
// Elements that are the same thing on two pages get the same transition name, so the browser morphs one into the other.
function sharedNames(page, other) {
  clearShared();
  const id = page[1] ? decodeURIComponent(page.slice(1).join('/')) : other[1] ? decodeURIComponent(other.slice(1).join('/')) : null; if (!id) return;
  const pairs = page[0] === 'faculty' && page[1] ? [['.hero .por', 'vt-por']]
    : page[0] === 'faculty' ? [[`.gcard[href="#faculty/${CSS.escape(id)}"] .gpor`, 'vt-por']]
    : page[0] === 'loading' && other[0] === 'faculty' ? [[app.querySelector('.mprof .mpor[href="#faculty/' + CSS.escape(id) + '"]') ? '.mprof .mpor' : `.fac[data-id="${CSS.escape(id)}"] .av`, 'vt-por']]
    : page[0] === 'students' && page[1] ? [['.pagehead h1', 'vt-name']]
    : page[0] === 'students' ? [[`a.card[href="#students/${CSS.escape(encodeURIComponent(id))}"] b`, 'vt-name']] : [];
  for (const [sel, name] of pairs) { const el = app.querySelector(sel); if (el) { el.style.viewTransitionName = name; el.dataset.vtn = '1'; } }
}
function clearShared() { document.querySelectorAll('[data-vtn]').forEach(el => { el.style.viewTransitionName = ''; delete el.dataset.vtn; }); }
// The active top tab has a highlight that slides to the new tab.
function slideNav() {
  const nav = $('nav.main'); if (!nav) return; let th = nav.querySelector('.tabthumb');
  const cur = nav.querySelector('a[aria-current]'); if (!th) { th = document.createElement('span'); th.className = 'tabthumb'; nav.prepend(th); nav.classList.add('has-thumb'); }
  if (!cur) { th.style.opacity = '0'; return; }
  const first = !th.style.width; th.style.transition = first || !motionOn() ? 'none' : '';
  th.style.opacity = '1'; th.style.width = cur.offsetWidth + 'px'; th.style.transform = `translateX(${cur.offsetLeft - 4}px)`;
  if (nav.scrollWidth > nav.clientWidth + 2) { const want = cur.offsetLeft - (nav.clientWidth - cur.offsetWidth) / 2; nav.scrollTo({ left: Math.max(0, want), behavior: first || !motionOn() ? 'auto' : 'smooth' }); }
}
window.addEventListener('resize', () => { const th = $('nav.main .tabthumb'); if (th) { th.style.transition = 'none'; slideNav(); } });

await load();
Store.upgrade(Store.state);
joinOldSplits(Store.state);
Promise.all(Object.keys(Store.state.logos).filter(k => !k.startsWith('__') && !Store.state.logoMeta[k]).map(async k => { Store.state.logoMeta[k] = { dark: await isDarkLogo(Store.state.logos[k]) }; })).then(n => { if (n.length) persist(); }); // also fills in fields a backup from an older version lacks
syncOfferings(Store.state); persist(); // first sync is not an undoable step
requestAnimationFrame(() => requestAnimationFrame(slideNav));
let redraw = null; onChange(() => { clearTimeout(redraw); redraw = setTimeout(render, 0); if (motionOn()) { const el = $('#savestate'); if (el) el.animate([{ color: 'var(--ok)' }, { color: 'var(--ok)', offset: 0.3 }, { color: '' }], { duration: 1200 }); } }); // after focus has moved, so Tab lands where expected
render();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
