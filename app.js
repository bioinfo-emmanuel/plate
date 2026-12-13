import * as L from './logic.js';
import { load, update, undo, canUndo, onChange, downloadBackup, lastBackup, restoreBackup, resetToIntake, uid, persist } from './store.js';
import * as V from './vault.js';
import * as Store from './store.js';

const S = () => Store.state;
const $ = (q, el = document) => el.querySelector(q);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const app = $('#app'), dlg = $('#dlg');
const ui = { sel: null, open: null, ticked: [], showAll: false, view: 'faculty', next: null, lens: 'faculty', ent: null, facId: null, vaultKey: null, vaultData: null, evalFac: null, idle: null };

// ---------- shared helpers ----------
const fullName = f => f ? f.last + ', ' + f.first + (f.mi ? ' ' + f.mi + '.' : '') : '';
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
const termOfferings = () => S().offerings.filter(o => o.term === term());
const active = () => S().faculty.filter(f => !/^no/i.test(f.active || 'Yes'));
function toast(msg) { const t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg; document.body.append(t); setTimeout(() => t.remove(), 2600); }
function meter(h, lim) {
  const st = L.status(h, lim); const max = Math.max(lim.cap, h, 1);
  const cls = st === 'Over cap' ? 'cap' : st === 'Over' ? 'over' : st === 'Full' ? 'full' : '';
  return `<div class="meter" role="img" aria-label="${h} of ${lim.std} hours, ${st}"><i class="${cls}" style="width:${Math.min(100, h / max * 100)}%"></i><b style="left:${lim.std / max * 100}%"></b></div>`;
}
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
  }
  for (const r of s.servicing.filter(x => x.term === T)) {
    const names = String(r.names || '').split(',').map(x => x.trim()).filter(Boolean);
    const list = names.length ? names : Array.from({ length: +r.count || 0 }, (_, i) => 'Section ' + (i + 1));
    for (const name of list) {
      let o = s.offerings.find(x => x.kind === 'svc' && x.requestId === r.id && x.label === name);
      if (!o) { o = { id: uid(), term: T, kind: 'svc', requestId: r.id, label: name, facultyId: null, meetings: [] }; s.offerings.push(o); }
      const timeChanged = o.setting === 'Fixed' && (o.days !== r.days || o.start !== r.start || o.end !== r.end);
      Object.assign(o, { code: r.code, college: r.college, students: +r.students || 0, program: r.program, setting: r.setting || 'Open', days: r.days || '', start: r.start || '', end: r.end || '', building: r.building || '' });
      if (o.setting === 'Fixed') { const fixed = fixedMeetings(o); if (timeChanged || !o.meetings.length) o.meetings = fixed; }
      keep.add(o.id);
    }
  }
  s.offerings = s.offerings.filter(o => o.term !== T || keep.has(o.id));
}
const fixedMeetings = o => { const st = L.toMin(o.start), en = L.toMin(o.end); return st != null && en != null ? L.parseDays(o.days).map(d => ({ kind: 'lec', day: d, start: st, end: en, room: '' })) : []; };

// ---------- router ----------
const routes = { term: viewTerm, loading: viewLoading, schedule: viewSchedule, servicing: viewServicing, faculty: viewFaculty, evaluation: viewEvaluation, print: viewPrint };
function render() {
  const [r, arg] = (location.hash.slice(1) || 'loading').split('/');
  document.querySelectorAll('nav.main a').forEach(a => a.toggleAttribute('aria-current', a.getAttribute('href') === '#' + r));
  app.innerHTML = (routes[r] || viewLoading)(arg ? decodeURIComponent(arg) : null);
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
  colleges: { title: 'Colleges', add: () => ({ code: '', name: '', hex: '#888888', contact: '', email: '' }), cols: [['code', 'Code'], ['name', 'Full name'], ['hex', 'Color', 'color'], ['contact', 'Contact person'], ['email', 'Contact email']] },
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
    return `<input ${a} type="${type || 'text'}" value="${esc(r[k])}"${type === 'number' ? ' step="0.5" min="0" style="width:84px"' : ''}>`;
  };
  return `<section class="panel" aria-labelledby="h-${name}"><div class="ph"><div><h3 id="h-${name}">${T.title}</h3>${T.note ? `<p class="muted small" style="margin:4px 0 0">${T.note}</p>` : ''}</div><button class="btn sm" data-act="addrow" data-coll="${name}">Add row</button></div>
  ${rows.length ? `<div class="scroll"><table class="t edit"><thead><tr>${T.cols.map(c => `<th>${c[1]}</th>`).join('')}<th><span class="muted">Remove</span></th></tr></thead><tbody>
  ${rows.map(([r, i]) => `<tr>${T.cols.map(c => `<td>${cell(r, i, c)}</td>`).join('')}<td><button class="btn quiet sm danger" data-act="delrow" data-coll="${name}" data-i="${i}" aria-label="Remove row">Remove</button></td></tr>`).join('')}
  </tbody></table></div>` : `<div class="empty">No rows yet.</div>`}</section>`;
}
function viewTerm(sub) {
  const s = S(); const tabs = [['sections', 'Sections'], ['settings', 'Rules'], ['subjects', 'Subjects'], ['curriculum', 'Curriculum'], ['rooms', 'Rooms'], ['colleges', 'Colleges'], ['walks', 'Walking times'], ['data', 'Data']];
  const cur = tabs.some(t => t[0] === sub) ? sub : 'sections';
  let body = '';
  if (cur === 'settings') {
    body = `<section class="panel"><div class="ph"><h3>Rules PLATE follows</h3></div><div class="form">${Object.entries(s.settings).map(([k, v]) => `<label class="f">${esc(k)}<input data-setting="${esc(k)}" value="${esc(v)}"></label>`).join('')}</div></section>`;
  } else if (cur === 'data') {
    body = `<div class="grid">
      <section class="panel"><h3>Back up</h3><p class="sub" style="margin:0">Downloads everything in PLATE as one file. Keep a copy in Google Drive. Evaluation data stays encrypted inside it.</p><div><button class="btn main" data-act="backup">Download backup</button></div></section>
      <section class="panel"><h3>Restore</h3><p class="sub" style="margin:0">Replaces the data on this device with a backup file. You can undo this until you close PLATE.</p><div><label class="btn">Choose backup file<input type="file" accept=".json,application/json" data-act="restore" hidden></label></div></section>
      <section class="panel"><h3>Start over from the intake sheet</h3><p class="sub" style="margin:0">Replaces everything with the data imported from the PLATE data intake sheet.</p><div><button class="btn danger" data-act="reset">Reset to intake data</button></div></section>
    </div>`;
  } else body = editTable(cur);
  const n = termOfferings().length;
  return `<div class="pagehead"><div><h1>Term</h1><p>${esc(term())} · ${n} classes to staff</p></div>
    <div class="row"><label class="f" style="flex-direction:row;align-items:center">Working term <select data-act="term">${s.terms.map(t => `<option ${t === term() ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label><button class="btn sm" data-act="addterm">Add term</button></div></div>
    <div class="seg" role="group" aria-label="Term setup" style="margin-bottom:16px">${tabs.map(([k, l]) => `<button aria-pressed="${k === cur}" data-go="#term/${k}">${l}</button>`).join('')}</div>${body}`;
}

// ---------- Loading ----------
function facRows() {
  return active().map(f => { const h = L.loadOf(S(), f.id, term()), lim = L.limits(S(), f); return { f, h, lim, need: lim.std - h }; }).sort((a, b) => b.need - a.need || a.f.last.localeCompare(b.f.last));
}
function fixedClash(o, f) {
  if (!(o.kind === 'svc' && o.setting === 'Fixed')) return '';
  const mine = termOfferings().filter(x => x.facultyId === f.id).flatMap(x => (x.meetings || []).map(m => ({ ...m, o: x })));
  for (const m of fixedMeetings(o)) {
    const hit = mine.find(x => x.day === m.day && x.start < m.end && m.start < x.end);
    if (hit) return 'Clashes with ' + hit.o.code + ' ' + hit.o.label + ' on ' + L.DAYS[m.day];
    if (L.parseBlocks(f.unavailable).some(b => b.day === m.day && b.start < m.end && m.start < b.end)) return 'Unavailable on ' + L.DAYS[m.day];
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
  const open = termOfferings().filter(o => !o.facultyId);
  const nextRow = ui.next && rows.find(r => r.f.id === ui.next);
  const head = `<div class="pagehead"><div><h1>Loading</h1><p>Pick a faculty member, then a subject, then its sections.</p></div>
    <div class="row"><div class="seg" role="group" aria-label="View"><button aria-pressed="${ui.view === 'faculty'}" data-act="lview" data-v="faculty">By faculty</button><button aria-pressed="${ui.view === 'left'}" data-act="lview" data-v="left">Leftovers ${open.length}</button></div></div></div>
    ${nextRow && ui.view === 'faculty' ? `<div class="note" role="status" style="margin-bottom:16px"><span><span class="sub">Assigned. </span>Next below standard: <b>${esc(fullName(nextRow.f))}</b><span class="muted">, ${nextRow.need} hrs short</span></span><button class="btn sm" data-act="pick" data-id="${nextRow.f.id}">Open ${esc(nextRow.f.first.split(' ')[0])}</button></div>` : ''}`;
  if (ui.view === 'left') return head + leftovers(open, rows);
  const cur = rows.find(r => r.f.id === ui.sel);
  const f = cur.f;
  const mine = termOfferings().filter(o => o.facultyId === f.id);
  const tickedHrs = ui.ticked.reduce((a, id) => a + hrs(S().offerings.find(o => o.id === id)), 0);
  const groups = {};
  for (const o of open) (groups[o.code] = groups[o.code] || []).push(o);
  let codes = Object.keys(groups).sort();
  const qualified = codes.filter(c => f.quals.includes(c));
  if (!ui.showAll) codes = qualified;
  const facList = rows.map(r => `<button class="fac" data-act="pick" data-id="${r.f.id}" aria-current="${r.f.id === f.id}"><span class="av">${esc(initials(r.f))}</span><span style="flex:1;min-width:0"><span class="row" style="justify-content:space-between;gap:8px;flex-wrap:nowrap"><b style="font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(fullName(r.f))}</b><span class="tab small sub" style="white-space:nowrap">${r.h} / ${r.lim.std}</span></span>${meter(r.h, r.lim)}<span class="small muted">${esc(r.f.status || 'Status not set')} · ${L.status(r.h, r.lim)}</span></span></button>`).join('');
  const load = `<div class="row" style="flex-wrap:nowrap"><span class="av">${esc(initials(f))}</span><div><h2>${esc(fullName(f))}</h2><div class="sub">${esc(f.status || 'Status not set')} · standard ${cur.lim.std}, cap ${cur.lim.cap}${cur.lim.deload ? ` · ${cur.lim.deload} hrs deloading` : ''}</div></div></div>
    <div class="row" style="justify-content:space-between;align-items:baseline"><span><span class="num" style="font-size:44px">${cur.h}</span> <span class="sub">of ${cur.lim.std} hrs</span></span><span>${L.status(cur.h, cur.lim)}</span></div>
    ${meter(cur.h, cur.lim)}<div class="small muted">Line marks the standard (${cur.lim.std}) · bar ends at the cap (${cur.lim.cap})</div>
    ${mine.length ? `<table class="t"><tbody>${mine.map(o => `<tr><td style="width:1%">${pill(o.code)}</td><td>${dot(o.college)} ${esc(o.label)}</td><td class="n">${hrs(o)} hrs</td><td style="width:1%"><button class="btn quiet sm" data-act="unassign" data-id="${o.id}">Remove</button></td></tr>`).join('')}</tbody></table>` : `<div class="empty">No classes yet this term.</div>`}
    <a class="btn sm" href="#faculty/${f.id}" style="align-self:flex-start">Open profile</a>`;
  const subjList = codes.length ? codes.map(code => {
    const s = subj(code) || {}; const isOpen = ui.open === code; const list = groups[code];
    return `<div><button class="subj" data-act="opensubj" data-code="${esc(code)}" aria-expanded="${isOpen}">${pill(code)}<span style="flex:1" class="sub">${esc(s.title || '')}</span><span class="small muted">${list.length} open</span></button>
    ${isOpen ? `<div style="padding:6px 0 0 12px">${list.map(o => {
      const on = ui.ticked.includes(o.id); const after = cur.h + tickedHrs + (on ? 0 : hrs(o)); const clash = fixedClash(o, f);
      const blocked = !on && (after > cur.lim.cap || !!clash);
      const fit = clash ? `<span class="err">${esc(clash)}</span>` : after > cur.lim.cap ? `<span class="err">Load would be ${after} hrs, above the cap of ${cur.lim.cap}</span>` : `<span class="ok">${on ? 'Selected · ' : ''}Load becomes ${after} hrs · ${L.status(after, cur.lim)}</span>`;
      return `<button class="sec" data-act="tick" data-id="${o.id}" aria-pressed="${on}" aria-disabled="${blocked}"><span class="box" aria-hidden="true">${on ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#1a1206" stroke-width="3"><path d="M5 12l5 5 9-10"/></svg>' : ''}</span><span style="flex:1"><span class="row" style="gap:8px"><b>${esc(o.label)}</b>${dot(o.college)}<span class="small muted">${esc(o.college)} · ${o.students || '?'} students · ${hrs(o)} hrs</span>${timeLabel(o)}</span><span class="small">${fit}</span></span></button>`;
    }).join('')}</div>` : ''}</div>`;
  }).join('') : `<div class="empty">${f.quals.length ? 'No open sections in the subjects this faculty member is qualified to teach.' : 'No qualified subjects recorded. Add them in the faculty profile, or show all subjects.'}</div>`;
  return head + `<div class="cols">
    <section class="panel" style="width:320px;flex:none"><div class="ph"><h3><span class="step">1</span>Faculty</h3><span class="small muted">Needs hours first</span></div><div style="display:flex;flex-direction:column;gap:2px;max-height:72vh;overflow:auto">${facList}</div></section>
    <section class="panel" style="flex:1"><div class="ph"><h3><span class="step">2</span>Load</h3></div>${load}</section>
    <section class="panel" style="flex:1.3"><div class="ph"><h3><span class="step">3</span>Subjects and sections</h3><button class="btn quiet sm" data-act="showall" aria-pressed="${ui.showAll}">${ui.showAll ? 'Qualified subjects only' : 'Show all subjects'}</button></div>
      ${subjList}
      <div class="row" style="justify-content:space-between;border-top:1px solid var(--line);padding-top:12px"><span class="small sub">${ui.ticked.length ? `${ui.ticked.length} ${ui.ticked.length === 1 ? 'section' : 'sections'}, ${tickedHrs} hrs · load becomes ${cur.h + tickedHrs} hrs` : 'Select one or more sections'}</span><button class="btn main" data-act="assign" aria-disabled="${!ui.ticked.length}">Assign to ${esc(f.first.split(' ')[0])}</button></div>
    </section></div>`;
}
function leftovers(open, rows) {
  if (!open.length) return `<div class="empty">Every class this term has a faculty member.</div>`;
  const total = open.reduce((a, o) => a + hrs(o), 0);
  return `<section class="panel"><div class="ph"><h3>Leftovers</h3><span class="small muted">${open.length} sections, ${total} hrs still open</span></div><table class="t"><tbody>${open.sort((a, b) => a.code.localeCompare(b.code)).map(o => {
    const who = rows.filter(r => r.f.quals.includes(o.code) && r.h + hrs(o) <= r.lim.cap && !fixedClash(o, r.f));
    return `<tr><td style="width:1%">${pill(o.code)}</td><td><b style="font-weight:500">${esc(o.label)}</b><div class="small muted">${dot(o.college)} ${esc(o.college)} · ${hrs(o)} hrs</div></td><td class="small sub">${who.length ? 'Qualified with room: ' + who.slice(0, 5).map(r => esc(r.f.last) + ' (' + (r.h + hrs(o)) + ' hrs)').join(', ') : 'No qualified faculty member has room. Consider a new hire or an exception.'}</td><td style="width:1%">${who.length ? `<button class="btn sm" data-act="pickfor" data-id="${who[0].f.id}" data-code="${esc(o.code)}">Open ${esc(who[0].f.first.split(' ')[0])}</button>` : ''}</td></tr>`;
  }).join('')}</tbody></table></section>`;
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
  const unplaced = offs.filter(o => o.facultyId && !(o.meetings || []).length);
  const mineUnplaced = ui.lens === 'room' ? [] : offs.filter(o => match(o) && !(o.meetings || []).length);
  const days = R.saturday ? 6 : 5; const start = R.first, end = 18 * 60, px = 48;
  const y = t => (t - start) / 60 * px;
  const f = ui.lens === 'faculty' && facOf(ui.ent);
  const blocks = f ? L.parseBlocks(f.unavailable).concat(s.designations.filter(d => d.facultyId === f.id).flatMap(d => L.parseBlocks(d.office))) : [];
  const issues = [];
  const cols = Array.from({ length: days }, (_, d) => `<div class="col" style="height:${y(end)}px">
    <div class="lunchband" style="top:${y(R.lunch.start)}px;height:${y(R.lunch.end) - y(R.lunch.start)}px" title="Lunch window"></div>
    ${blocks.filter(b => b.day === d).map(b => `<div class="blk off" style="top:${y(Math.max(start, b.start))}px;height:${y(Math.min(end, b.end)) - y(Math.max(start, b.start))}px">Unavailable</div>`).join('')}
    ${mts.filter(m => m.day === d).map(m => {
      const iss = L.checkMeeting(s, m.o, m, m.i); iss.forEach(x => issues.push({ ...x, o: m.o, m }));
      const [fg] = PILL[(subj(m.o.code) || {}).discipline] || ['#d9cbb4'];
      const who = ui.lens === 'faculty' ? (m.room || (m.o.kind === 'svc' ? m.o.college + ' room' : 'No room')) : (facOf(m.o.facultyId) ? facOf(m.o.facultyId).last : 'No faculty');
      return `<button class="blk ${iss.some(x => x.level === 'error') ? 'bad' : ''}" data-act="editmeet" data-id="${m.o.id}" style="top:${y(m.start)}px;height:${y(m.end) - y(m.start) - 2}px;background:${fg}" title="${esc(m.o.code + ' ' + m.o.label + ', ' + meetText(m))}"><b>${esc(m.o.code)}${m.kind === 'lab' ? ' lab' : ''}</b>${esc(m.o.label)} · ${esc(who)}</button>`;
    }).join('')}</div>`).join('');
  const times = []; for (let t = start; t < end; t += 60) times.push(`<span style="top:${y(t)}px">${L.fmt(t).replace(':00', '')}</span>`);
  const errs = issues.filter(x => x.level === 'error'), warns = issues.filter(x => x.level === 'warn');
  return `<div class="pagehead"><div><h1>Schedule</h1><p>${esc(term())} · ${unplaced.length ? unplaced.length + ' assigned classes still need times' : 'Every assigned class has times'}</p></div>
    <div class="row"><button class="btn main" data-act="generate" ${unplaced.length ? '' : 'aria-disabled="true"'}>Generate schedule</button><button class="btn quiet" data-act="clearsched">Clear times</button></div></div>
    <div class="row" style="margin-bottom:16px"><div class="seg" role="group" aria-label="Show schedule by">${[['faculty', 'Faculty'], ['section', 'Section'], ['room', 'Room']].map(([k, l]) => `<button aria-pressed="${ui.lens === k}" data-act="lens" data-v="${k}">${l}</button>`).join('')}</div>
    <select data-act="ent" aria-label="Choose which schedule to show">${opts.map(([v, l]) => `<option value="${esc(v)}" ${v === ui.ent ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
    ${f ? `<a class="btn sm" href="#print/${f.id}">Print faculty program</a>` : ''}</div>
    <div class="cols"><div style="flex:1;min-width:0"><div class="week" style="--days:${days};--hour:${px}px"><div class="hd"></div>${L.DAYS.slice(0, days).map(d => `<div class="hd">${d}</div>`).join('')}<div class="times" style="height:${y(end)}px">${times.join('')}</div>${cols}</div></div>
    <aside class="panel" style="width:340px;flex:none"><h3>Checks</h3>
      ${errs.length || warns.length ? `<ul class="issues">${errs.concat(warns).map(x => `<li class="${x.level === 'error' ? 'err' : 'warn'}"><b>${esc(x.o.code)} ${esc(x.o.label)}</b>, ${esc(meetText(x.m))}: ${esc(x.text)}</li>`).join('')}</ul>` : `<p class="ok" style="margin:0">No clashes or rule problems in this view.</p>`}
      ${mineUnplaced.length ? `<h3>Needs times</h3>${mineUnplaced.map(o => `<button class="btn sm" data-act="editmeet" data-id="${o.id}" style="justify-content:flex-start">${esc(o.code)} ${esc(o.label)}</button>`).join('')}` : ''}
      <p class="small muted" style="margin:0">Shaded band: lunch window. Red outline: a rule is broken. Click a class to change its days, times or room.</p></aside></div>`;
}
function meetingDialog(id) {
  const o = S().offerings.find(x => x.id === id); if (!o) return;
  const draft = JSON.parse(JSON.stringify(o.meetings || []));
  const rooms = S().rooms.map(r => r.code);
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
        <td><button type="button" class="btn quiet sm danger" data-mdel="${i}">Remove</button></td></tr>${iss.length ? `<tr><td colspan="6"><ul class="issues">${iss.map(x => `<li class="${x.level === 'error' ? 'err' : 'warn'}">${esc(x.text)}</li>`).join('')}</ul></td></tr>` : ''}`;
      }).join('')}</tbody></table>
      <div class="row"><button type="button" class="btn sm" data-madd>Add session</button><button type="button" class="btn sm quiet" data-mauto>Let PLATE place it</button></div>
      <div class="row" style="justify-content:flex-end"><button class="btn quiet" value="cancel">Cancel</button><button class="btn main" value="save">Save</button></div></form>`;
  };
  draw();
  dlg.onchange = e => { const t = e.target; if (t.dataset.m == null) return; const m = draft[+t.dataset.m]; const k = t.dataset.k; m[k] = k === 'room' || k === 'kind' ? t.value : +t.value; if (k === 'start' && m.end <= m.start) m.end = m.start + 90; draw(); };
  dlg.onclick = e => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.mdel != null) { draft.splice(+t.dataset.mdel, 1); draw(); }
    if (t.dataset.madd != null) { draft.push({ kind: 'lec', day: 0, start: 420, end: 510, room: '' }); draw(); }
    if (t.dataset.mauto != null) {
      const copy = JSON.parse(JSON.stringify(S())); const c = copy.offerings.find(x => x.id === o.id); c.meetings = [];
      const r = L.generate({ ...copy, offerings: copy.offerings.filter(x => x.id === o.id || (x.meetings || []).length) }, term());
      if (r.failed.length) toast('No time works for every rule. Place it by hand and check the warnings.'); else { draft.splice(0, draft.length, ...c.meetings); draw(); }
    }
  };
  dlg.onclose = () => { if (dlg.returnValue === 'save') update(() => { o.meetings = draft; }, 'Change times'); dlg.onchange = dlg.onclick = dlg.onclose = null; };
  dlg.showModal();
}

// ---------- Servicing ----------
const SVC_COLS = [['college', 'College', 'select', () => S().colleges.map(c => c.code)], ['program', 'Program'], ['code', 'Subject', 'select', () => S().subjects.map(s => s.code)], ['count', 'No. of sections', 'number'], ['names', 'Section names'], ['students', 'Students each', 'number'], ['setting', 'Time setting', 'select', () => ['Open', 'Within', 'Fixed']], ['days', 'Days'], ['start', 'Start'], ['end', 'End'], ['building', 'Building'], ['contact', 'Contact person'], ['received', 'Date received', 'date']];
TABLES.servicing = { title: 'Requests from other colleges', note: 'Time setting: Fixed means the college gave exact days and times. Within means it gave a window. Open means PLATE picks. Rooms are left to the receiving college.', filter: x => x.term === term(), add: () => ({ id: uid(), term: term(), college: 'CBS', program: '', code: 'STS103', count: 1, names: '', students: 45, setting: 'Open', days: '', start: '', end: '', building: '', contact: '', received: new Date().toISOString().slice(0, 10) }), cols: SVC_COLS };
function viewServicing() {
  const reqs = S().servicing.filter(r => r.term === term());
  const offs = termOfferings().filter(o => o.kind === 'svc');
  const byCol = {}; offs.forEach(o => { const c = byCol[o.college] = byCol[o.college] || { n: 0, staffed: 0, hrs: 0 }; c.n++; c.hrs += hrs(o); if (o.facultyId) c.staffed++; });
  return `<div class="pagehead"><div><h1>Servicing</h1><p>${esc(term())} · ${reqs.length} requests, ${offs.length} sections</p></div></div>
    ${Object.keys(byCol).length ? `<div class="grid" style="margin-bottom:16px">${Object.entries(byCol).map(([c, v]) => `<div class="card"><div class="row">${dot(c)}<b>${esc(c)}</b><span class="small muted">${esc(college(c).name)}</span></div><div class="row" style="margin-top:8px"><span class="num" style="font-size:28px">${v.staffed}/${v.n}</span><span class="sub small">sections staffed · ${v.hrs} hrs</span></div></div>`).join('')}</div>` : ''}
    ${editTable('servicing')}`;
}

// ---------- Faculty ----------
const FAC_FIELDS = [['last', 'Last name'], ['first', 'First name'], ['mi', 'Middle initial'], ['post', 'Postnominals'], ['emp', 'Employee no.'], ['status', 'Status', ['', 'Permanent', 'Temporary', 'COS', 'Part-time']], ['rank', 'Academic rank'], ['email', 'Work email'], ['hired', 'Date hired', 'date'], ['spec', 'Specializations'], ['latestEnd', 'Latest end time (blank uses the rule)'], ['heat', 'Avoid hot rooms', ['', 'Yes', 'No']], ['ground', 'Prefers ground floor', ['', 'Yes', 'No']], ['unavailable', 'Unavailable times (e.g. Tue after 3:00 PM; Fri 1:00 to 4:00 PM)'], ['active', 'Active', ['Yes', 'No']]];
function viewFaculty(id) {
  if (id) return facultyProfile(id);
  const rows = S().faculty.slice().sort((a, b) => a.last.localeCompare(b.last));
  return `<div class="pagehead"><div><h1>Faculty</h1><p>${active().length} active faculty members</p></div><button class="btn main" data-act="addfac">Add faculty member</button></div>
    <div class="grid">${rows.map(f => { const h = L.loadOf(S(), f.id, term()), lim = L.limits(S(), f); const d = S().designations.filter(x => x.facultyId === f.id);
      return `<a class="card" href="#faculty/${f.id}" style="text-decoration:none;display:flex;flex-direction:column;gap:10px;${/^no/i.test(f.active) ? 'opacity:.5' : ''}"><span class="row" style="flex-wrap:nowrap"><span class="av">${esc(initials(f))}</span><span style="min-width:0"><b style="font-weight:600">${esc(fullName(f))}</b><span class="small sub" style="display:block">${esc([f.status || 'Status not set', f.rank].filter(Boolean).join(' · '))}</span></span></span>
      ${meter(h, lim)}<span class="row small" style="justify-content:space-between"><span class="sub">${h} of ${lim.std} hrs · ${L.status(h, lim)}</span><span class="muted">${f.quals.length} subjects</span></span>${d.length ? `<span class="small muted">${d.map(x => esc(x.title)).join(', ')}</span>` : ''}</a>`; }).join('')}</div>`;
}
function facultyProfile(id) {
  const f = facOf(id); if (!f) return `<div class="empty">Faculty member not found. <a href="#faculty">Back to faculty</a></div>`;
  const h = L.loadOf(S(), f.id, term()), lim = L.limits(S(), f);
  const mine = termOfferings().filter(o => o.facultyId === f.id);
  const di = S().designations.map((d, i) => [d, i]).filter(([d]) => d.facultyId === f.id);
  const byDisc = {}; S().subjects.forEach(s => (byDisc[s.discipline || 'Other'] = byDisc[s.discipline || 'Other'] || []).push(s));
  return `<div class="pagehead"><div class="row" style="flex-wrap:nowrap"><a class="btn quiet sm" href="#faculty">Faculty</a><span class="av lg">${esc(initials(f))}</span><div><h1>${esc(fullName(f))}${f.post ? ', ' + esc(f.post) : ''}</h1><p>${esc([f.status || 'Status not set', f.rank, f.email].filter(Boolean).join(' · '))}</p></div></div>
    <div class="row"><a class="btn" href="#print/${f.id}">Print faculty program</a><button class="btn quiet danger" data-act="delfac" data-id="${f.id}">Delete</button></div></div>
    <div class="cols"><div style="flex:1.4;display:flex;flex-direction:column;gap:16px;min-width:0">
    <section class="panel"><h3>Details</h3><div class="form">${FAC_FIELDS.map(([k, l, t]) => Array.isArray(t) ? `<label class="f">${l}<select data-fac="${f.id}" data-k="${k}">${t.map(v => `<option ${String(f[k] || '') === v ? 'selected' : ''} value="${v}">${v || 'Not set'}</option>`).join('')}</select></label>` : `<label class="f">${l}<input data-fac="${f.id}" data-k="${k}" type="${t || 'text'}" value="${esc(f[k])}"></label>`).join('')}</div></section>
    <section class="panel"><div class="ph"><h3>Subjects qualified to teach</h3><span class="small muted">${f.quals.length} selected</span></div>
      ${Object.entries(byDisc).map(([d, list]) => `<div><div class="small muted" style="margin-bottom:6px">${esc(d)}</div><div class="row" style="gap:6px">${list.map(s => `<label class="check chip" style="height:28px"><input type="checkbox" data-qual="${f.id}" value="${esc(s.code)}" ${f.quals.includes(s.code) ? 'checked' : ''}>${esc(s.code)}</label>`).join('')}</div></div>`).join('')}</section>
    </div><div style="flex:1;display:flex;flex-direction:column;gap:16px;min-width:0">
    <section class="panel"><h3>${esc(term())}</h3><div class="row" style="justify-content:space-between;align-items:baseline"><span><span class="num" style="font-size:44px">${h}</span> <span class="sub">of ${lim.std} hrs</span></span><span>${L.status(h, lim)}</span></div>${meter(h, lim)}
      ${mine.length ? `<table class="t"><tbody>${mine.map(o => `<tr><td style="width:1%">${pill(o.code)}</td><td>${dot(o.college)} ${esc(o.label)}</td><td class="small sub">${(o.meetings || []).map(meetText).join('<br>') || 'No times yet'}</td><td class="n">${hrs(o)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No classes yet. Assign them on the Loading page.</div>'}</section>
    <section class="panel"><div class="ph"><h3>Designations</h3><button class="btn sm" data-act="adddes" data-id="${f.id}">Add</button></div>
      ${di.length ? di.map(([d, i]) => `<div class="card form" style="grid-template-columns:1fr 1fr">${[['title', 'Designation'], ['deload', 'Deloading hours', 'number'], ['office', 'Office-hour blocks'], ['memo', 'Memo no.'], ['start', 'Start', 'date'], ['end', 'End', 'date']].map(([k, l, t]) => `<label class="f">${l}<input data-coll="designations" data-i="${i}" data-k="${k}" type="${t || 'text'}" value="${esc(d[k])}"></label>`).join('')}<div><button class="btn quiet sm danger" data-act="delrow" data-coll="designations" data-i="${i}">Remove designation</button></div></div>`).join('') : '<p class="muted small" style="margin:0">None. Deloading hours from a designation lower the teaching standard and cap.</p>'}</section>
    </div></div>`;
}

// ---------- Print ----------
function viewPrint(id) {
  const f = facOf(id); if (!f) return '<div class="empty">Choose a faculty member first.</div>';
  const st = S().settings; const mine = termOfferings().filter(o => o.facultyId === f.id); const lim = L.limits(S(), f);
  const rows = mine.flatMap(o => { const s = subj(o.code) || {}; const ms = o.meetings && o.meetings.length ? o.meetings : [null];
    return ms.map((m, i) => `<tr><td>${i ? '' : esc(o.code)}</td><td>${i ? '' : esc(s.title || '')}</td><td>${esc(o.label)}${o.kind === 'svc' ? ' (' + esc(o.college) + ')' : ''}</td><td>${m ? L.DAYS[m.day] : ''}</td><td>${m ? L.fmt(m.start) + ' to ' + L.fmt(m.end) : 'To be set'}</td><td>${m ? esc(m.room || (o.kind === 'svc' ? 'Receiving college' : '')) : ''}</td><td>${i ? '' : (s.lec || 0)}</td><td>${i ? '' : (s.lab || 0)}</td><td>${i ? '' : (s.units || '')}</td></tr>`); }).join('');
  const total = mine.reduce((a, o) => a + hrs(o), 0);
  const des = S().designations.filter(d => d.facultyId === f.id);
  const sig = k => { const parts = (st[k] || '').split(/,\s*/); let n = parts.shift() || ''; while (parts.length && /^([A-Z]{2,5}|[A-Za-z]+\.[A-Za-z.]*|MSc|MA|MS|PhD|EdD|DPA)$/.test(parts[0])) n += ', ' + parts.shift(); return `<div class="sigbox"><span>${esc(k)}:</span><div class="line"><b>${esc(n)}</b><br>${esc(parts.join(', '))}</div></div>`; };
  return `<div class="pagehead"><div><h1>Faculty program</h1><p>${esc(fullName(f))} · ${esc(term())}. Use your browser's print command, or the button.</p></div><div class="row"><a class="btn quiet" href="#faculty/${f.id}">Back</a><button class="btn main" data-act="print">Print</button></div></div>
  <div class="card print" style="display:block;background:#fff;color:#000">
    <div style="text-align:center"><b>${esc(st.University || '')}</b><br>${esc(st.College || '')}<br>${esc(st.Department || '')}<br><br><b>FACULTY PROGRAM</b><br>${esc(term())}</div><br>
    <table><tbody><tr><td>Name: <b>${esc(fullName(f))}${f.post ? ', ' + esc(f.post) : ''}</b></td><td>Status: ${esc(f.status)}</td><td>Rank: ${esc(f.rank)}</td></tr>
    <tr><td colspan="3">Designation: ${des.map(d => esc(d.title) + ' (' + d.deload + ' hrs deloading)').join(', ') || 'None'}</td></tr></tbody></table><br>
    <table><thead><tr><th>Code</th><th>Descriptive title</th><th>Section</th><th>Day</th><th>Time</th><th>Room</th><th>Lec</th><th>Lab</th><th>Units</th></tr></thead><tbody>${rows || '<tr><td colspan="9">No classes assigned.</td></tr>'}</tbody></table>
    <p>Total contact hours: <b>${total}</b> · Standard: ${lim.std} · Cap: ${lim.cap}</p>
    <div class="sig"><div class="sigbox"><span>Conforme:</span><div class="line"><b>${esc(f.first)} ${f.mi ? esc(f.mi) + '. ' : ''}${esc(f.last)}${f.post ? ', ' + esc(f.post) : ''}</b><br>Faculty</div></div>${['Prepared by', 'Noted by', 'Recommending approval', 'Approved by'].filter(k => st[k]).map(sig).join('')}</div>
  </div>`;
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
function hexagon(r) {
  const val = { instruction: +r.student || 0, research: +r.research || 0, extension: (+r.extension || 0) * 10, growth: +r.growth || 0, mentoring: +r.mentoring || 0, service: +r.service || 0 };
  const cx = 160, cy = 150, R = 110; const pt = (i, f) => { const a = -Math.PI / 2 + i * Math.PI / 3; return [cx + Math.cos(a) * R * f, cy + Math.sin(a) * R * f]; };
  const ring = f => AX.map((_, i) => pt(i, f).join(',')).join(' ');
  return `<svg class="hex" viewBox="0 0 320 300" width="100%" role="img" aria-label="${AX.map(([k, l]) => l + ' ' + val[k]).join(', ')}">
    ${[0.25, 0.5, 0.75, 1].map(f => `<polygon points="${ring(f)}" fill="none" stroke="rgba(244,241,236,0.1)"/>`).join('')}
    <polygon points="${AX.map(([k], i) => pt(i, Math.min(100, val[k]) / 100).join(',')).join(' ')}" fill="rgba(245,165,36,0.22)" stroke="#f5a524" stroke-width="2"/>
    ${AX.map(([k, l], i) => { const [x, y] = pt(i, 1.18); return `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="middle">${l} ${val[k] || ''}</text>`; }).join('')}</svg>`;
}
async function saveVault() { const v = await V.seal(S().vault, ui.vaultKey, ui.vaultData); update(s => { s.vault = v; }, 'Evaluation edit'); }
function lockSoon() { clearTimeout(ui.idle); if (ui.vaultKey) ui.idle = setTimeout(lockVault, 5 * 60 * 1000); }
function lockVault() { ui.vaultKey = null; ui.vaultData = null; clearTimeout(ui.idle); if (location.hash.startsWith('#evaluation')) render(); }

// ---------- events ----------
document.addEventListener('click', async e => {
  const go = e.target.closest('[data-go]'); if (go) { location.hash = go.dataset.go; return; }
  const b = e.target.closest('[data-act]'); if (!b || b.tagName === 'INPUT' || b.tagName === 'SELECT') return;
  if (b.getAttribute('aria-disabled') === 'true' && b.dataset.act !== 'tick') return;
  const a = b.dataset.act, id = b.dataset.id;
  if (a === 'pick') { ui.sel = id; ui.ticked = []; ui.open = null; ui.next = null; ui.view = 'faculty'; render(); }
  if (a === 'pickfor') { ui.sel = id; ui.ticked = []; ui.open = b.dataset.code; ui.next = null; ui.view = 'faculty'; render(); }
  if (a === 'lview') { ui.view = b.dataset.v; render(); }
  if (a === 'showall') { ui.showAll = !ui.showAll; render(); }
  if (a === 'opensubj') { ui.open = ui.open === b.dataset.code ? null : b.dataset.code; render(); }
  if (a === 'tick') { if (ui.ticked.includes(id)) ui.ticked = ui.ticked.filter(x => x !== id); else if (b.getAttribute('aria-disabled') !== 'true') ui.ticked.push(id); render(); }
  if (a === 'assign') {
    const fid = ui.sel, ids = ui.ticked.slice(); ui.ticked = [];
    update(s => s.offerings.forEach(o => { if (ids.includes(o.id)) o.facultyId = fid; }), 'Assign classes');
    const nx = facRows().find(r => r.f.id !== fid && r.need > 0); ui.next = nx ? nx.f.id : null; render();
  }
  if (a === 'unassign') update(s => { const o = s.offerings.find(x => x.id === id); o.facultyId = null; if (o.setting !== 'Fixed') o.meetings = []; }, 'Remove class');
  if (a === 'lens') { ui.lens = b.dataset.v; ui.ent = null; render(); }
  if (a === 'generate') { let res; update(s => { res = L.generate(s, s.term); }, 'Generate schedule'); toast(res.failed.length ? `Placed ${res.placed} ${res.placed === 1 ? 'class' : 'classes'}. ${res.failed.length} need placing by hand: ${res.failed.map(o => o.code + ' ' + o.label).join(', ')}` : `Placed ${res.placed} ${res.placed === 1 ? 'class' : 'classes'}. Review the checks.`); }
  if (a === 'clearsched' && confirm('Clear the days and times of every class this term? Fixed servicing times are kept. You can undo this.')) update(s => s.offerings.forEach(o => { if (o.term === s.term && o.setting !== 'Fixed') o.meetings = []; }), 'Clear times');
  if (a === 'editmeet') meetingDialog(id);
  if (a === 'addrow') { const c = b.dataset.coll; update(s => { s[c].push(TABLES[c].add()); if (c === 'sections' || c === 'servicing') syncOfferings(s); }, 'Add row'); }
  if (a === 'delrow') { const c = b.dataset.coll, i = +b.dataset.i; const row = S()[c][i]; const used = c === 'sections' ? termOfferings().filter(o => o.sectionId === row.id && o.facultyId).length : c === 'servicing' ? termOfferings().filter(o => o.requestId === row.id && o.facultyId).length : 0;
    if (used && !confirm(`${used} assigned classes belong to this row and will be removed. Continue?`)) return;
    update(s => { s[c].splice(i, 1); if (c === 'sections' || c === 'servicing') syncOfferings(s); }, 'Remove row'); }
  if (a === 'addterm') { const t = prompt('Name of the new term, for example "1st sem 2027-2028"'); if (t && !S().terms.includes(t)) update(s => { s.terms.push(t.trim()); s.term = t.trim(); }, 'Add term'); }
  if (a === 'backup') downloadBackup();
  if (a === 'reset' && confirm('Replace everything on this device with the intake sheet data? Download a backup first if you need your changes.')) { await resetToIntake(); toast('Reset to intake data. Undo is available.'); }
  if (a === 'addfac') { const nid = uid(); update(s => s.faculty.push({ id: nid, emp: '', last: 'New', first: 'Faculty', mi: '', post: '', status: '', rank: '', email: '', hired: '', spec: '', quals: [], latestEnd: '', heat: '', ground: '', unavailable: '', active: 'Yes', photo: '' }), 'Add faculty'); location.hash = '#faculty/' + nid; }
  if (a === 'delfac') { const n = termOfferings().filter(o => o.facultyId === id).length; if (confirm(`Delete ${fullName(facOf(id))}?${n ? ` Their ${n} classes this term go back to Leftovers.` : ''} To keep the record, set Active to No instead.`)) { update(s => { s.faculty = s.faculty.filter(f => f.id !== id); s.designations = s.designations.filter(d => d.facultyId !== id); s.offerings.forEach(o => { if (o.facultyId === id) { o.facultyId = null; if (o.setting !== 'Fixed') o.meetings = []; } }); }, 'Delete faculty'); location.hash = '#faculty'; } }
  if (a === 'adddes') update(s => s.designations.push({ facultyId: id, title: '', deload: 0, office: '', memo: '', start: new Date().toISOString().slice(0, 10), end: '' }), 'Add designation');
  if (a === 'print') window.print();
  if (a === 'lock') lockVault();
  if (a === 'evalfac') { ui.evalFac = id; render(); }
  if (a === 'chpass') { const p = prompt('New passcode (at least 8 characters)'); if (p && p.length >= 8) { const v = await V.changePasscode(S().vault, ui.vaultKey, p); update(s => { s.vault = v; }, 'Change passcode'); toast('Passcode changed.'); } else if (p) toast('The passcode needs at least 8 characters.'); }
});
document.addEventListener('change', async e => {
  const t = e.target;
  if (t.dataset.coll) { const c = t.dataset.coll, i = +t.dataset.i, k = t.dataset.k; update(s => { s[c][i][k] = t.type === 'number' ? (t.value === '' ? '' : +t.value) : t.value; if (c === 'sections' || c === 'servicing' || c === 'curriculum' || c === 'subjects') syncOfferings(s); }, 'Edit ' + c); }
  else if (t.dataset.setting) update(s => { s.settings[t.dataset.setting] = t.value; }, 'Edit rule');
  else if (t.dataset.fac) update(s => { s.faculty.find(f => f.id === t.dataset.fac)[t.dataset.k] = t.value; }, 'Edit faculty');
  else if (t.dataset.qual) update(s => { const f = s.faculty.find(x => x.id === t.dataset.qual); f.quals = t.checked ? [...new Set(f.quals.concat(t.value))] : f.quals.filter(q => q !== t.value); }, 'Edit qualified subjects');
  else if (t.dataset.act === 'term') { update(s => { s.term = t.value; syncOfferings(s); }, 'Change term'); ui.ticked = []; ui.next = null; }
  else if (t.dataset.act === 'ent') { ui.ent = t.value; render(); }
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
document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) { e.preventDefault(); doUndo(); } });
function doUndo() { const l = undo(); if (l) toast('Undone: ' + l); }
$('#undo').onclick = doUndo;
$('#backup').onclick = downloadBackup;
window.addEventListener('plate-save-failed', () => alert('PLATE could not save on this device (storage is full or blocked). Download a backup now.'));
window.addEventListener('hashchange', () => { render(); app.focus({ preventScroll: true }); window.scrollTo(0, 0); });

await load();
syncOfferings(Store.state); persist(); // first sync is not an undoable step
onChange(render);
render();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
