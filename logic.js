// Pure rules for PLATE: hours, load status, time parsing, schedule checks and the generator.
export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_ALIASES = { mon: 0, monday: 0, tue: 1, tues: 1, tuesday: 1, wed: 2, wednesday: 2, thu: 3, thur: 3, thurs: 3, thursday: 3, fri: 4, friday: 4, sat: 5, saturday: 5 };

export function toMin(t) {
  const m = String(t || '').trim().match(/^(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*(AM|PM|NN|NOON)?$/i);
  if (!m) return null;
  let h = +m[1]; const mm = +(m[2] || 0); const ap = (m[3] || '').toUpperCase();
  if (ap === 'PM' && h < 12) h += 12;
  if (ap === 'AM' && h === 12) h = 0;
  if (!ap && h < 7) h += 12; // "1:00" without AM/PM in a school day means afternoon
  return h * 60 + mm;
}
export function fmt(min) {
  let h = Math.floor(min / 60); const m = min % 60; const ap = h >= 12 ? 'PM' : 'AM';
  if (h > 12) h -= 12; if (h === 0) h = 12;
  return h + ':' + String(m).padStart(2, '0') + ' ' + ap;
}
export function parseDays(s) {
  s = String(s || '').toLowerCase().replace(/\band\b|&/g, ',');
  const out = new Set();
  for (const part of s.split(/[,/;]+/)) {
    const range = part.split(/\s+to\s+|-/).map(x => DAY_ALIASES[x.trim()]);
    if (range.length === 2 && range[0] != null && range[1] != null) { for (let d = range[0]; d <= range[1]; d++) out.add(d); continue; }
    for (const w of part.trim().split(/\s+/)) if (DAY_ALIASES[w] != null) out.add(DAY_ALIASES[w]);
  }
  return [...out].sort();
}
// "Tue after 3:00 PM; Mon and Wed 8:00 to 11:00 AM; Fri before 9 AM" -> [{day,start,end}]
export function parseBlocks(s) {
  const blocks = [];
  for (const raw of String(s || '').split(/;|\n/)) {
    const part = raw.trim(); if (!part) continue;
    const timeAt = part.search(/\d/); if (timeAt < 0) { parseDays(part).forEach(d => blocks.push({ day: d, start: 0, end: 24 * 60 })); continue; }
    const days = parseDays(part.slice(0, timeAt)); const rest = part.slice(timeAt).trim();
    let start = 0, end = 24 * 60, m;
    if ((m = part.match(/after\s+(.+)$/i))) start = toMin(m[1]);
    else if ((m = part.match(/before\s+(.+)$/i))) end = toMin(m[1]);
    else if ((m = rest.match(/^(.+?)\s*(?:to|-)\s*(.+)$/i))) {
      const endAp = (m[2].match(/AM|PM/i) || [''])[0];
      start = toMin(/AM|PM/i.test(m[1]) ? m[1] : m[1] + ' ' + endAp); end = toMin(m[2]);
      if (start > end && !/AM|PM/i.test(m[1])) start = toMin(m[1] + ' AM');
    } else continue;
    if (start == null || end == null) continue;
    days.forEach(d => blocks.push({ day: d, start, end }));
  }
  return blocks;
}
export function windowOf(s) { // "11:00 AM to 1:30 PM"
  const b = String(s || '').split(/\s+to\s+/i); return [toMin(b[0]), toMin(b[1])];
}

// Settings as the intake sheet names them, read into numbers once.
export function rules(settings) {
  const g = k => settings[k];
  const lunch = windowOf(g('Lunch window') || '11:00 AM to 1:30 PM');
  const common = String(g('Protected common time') || '');
  return {
    std: { reg: +g('Standard hours, permanent and temporary') || 21, cos: +g('Standard hours, COS') || 30 },
    cap: { reg: +g('Hard cap, permanent and temporary') || 24, cos: +g('Hard cap, COS') || 39 },
    end: { reg: toMin(g('Latest end, permanent and temporary') || '4:00 PM'), cos: toMin(g('Latest end, COS') || '5:00 PM'), cosLate: toMin(g('Latest end, COS when nothing else fits') || '5:30 PM') },
    first: toMin(g('First class start') || '7:00 AM'),
    step: +g('Time block length (minutes)') || 30,
    lunchMin: +g('Minimum lunch break (minutes)') || 60,
    lunch: { start: lunch[0] ?? 660, end: lunch[1] ?? 810 },
    // lunch: on every day with classes, each section and each faculty member keeps one of these hours free
    lunchOpts: String(g('Lunch hour options') || '12:00 PM to 1:00 PM; 1:00 PM to 2:00 PM').split(/[;\n]/).map(x => windowOf(x.trim())).filter(w => w[0] != null && w[1] != null).map(w => ({ start: w[0], end: w[1] })),
    // labs permanent faculty do not use in the afternoon
    permLabs: String(g('Labs permanent faculty do not use in the afternoon') ?? 'CAS-SCI LAB, CAS-CHEMLAB').split(',').map(x => x.trim().toUpperCase()).filter(Boolean),
    // subjects kept out of the hot hours (PE): code prefixes, and the hours they avoid
    hotSubj: String(g('Subjects kept out of the hot hours') ?? 'PE, PATHFIT').split(',').map(x => x.trim().toUpperCase()).filter(Boolean),
    hotWins: String(g('Hot hours for those subjects') || '11:00 AM to 1:00 PM').split(/[;\n]/).map(x => windowOf(x.trim())).filter(w => w[0] != null && w[1] != null).map(w => ({ start: w[0], end: w[1] })),
    permLabWin: (() => { const w = windowOf(g('Afternoon hours for that lab rule') || '1:00 PM to 4:00 PM'); return { start: w[0] ?? 780, end: w[1] ?? 960 }; })(),
    straight: (+g('Maximum straight teaching hours') || 4.5) * 60,
    common: parseBlocks(common.replace(/\s+to\s+/i, ' to ')),
    saturday: !/^no/i.test(g('Saturday classes allowed') || 'Yes'),
  };
}

export const isCOS = f => /cos|contract|part/i.test(f.status || '');
export const isPartTime = f => /part/i.test((f && f.status) || '');
// Days a part-time faculty member can teach (0 = Mon … 5 = Sat), or null when any weekday is fine.
export function availDays(f) { if (!isPartTime(f)) return null; const d = parseDays(f.days || ''); return d.length ? [...new Set(d)].sort((a, b) => a - b) : null; }
// One of the lunch hour options stays free among these meetings (all on one day).
export function lunchFree(R, list) { return !R.lunchOpts.length || R.lunchOpts.some(w => !list.some(x => x.start < w.end && w.start < x.end)); }
// PE and similar subjects stay out of the hot hours (around noon and mid-afternoon, Term → Rules).
export function hotBlocked(R, code, m) { const c = String(code || '').toUpperCase().replace(/\s+/g, ''); return R.hotSubj.some(p => c.startsWith(p.replace(/\s+/g, ''))) && R.hotWins.some(w => m.start < w.end && w.start < m.end); }
// Permanent faculty stay out of the science and chemistry labs from 1 to 4 PM (Term → Rules).
export function permLabBlocked(R, f, room, m) { return !!(f && room && /^permanent/i.test(f.status || '') && R.permLabs.includes(String(room).toUpperCase()) && m.start < R.permLabWin.end && R.permLabWin.start < m.end); }
export function hoursOfSubject(s) { return s ? (+s.lec || 0) + (+s.lab || 0) : 0; }
export function deload(state, fid) {
  const today = new Date().toISOString().slice(0, 10);
  return state.designations.filter(d => d.facultyId === fid && (!d.end || d.end >= today) && (!d.start || d.start <= today))
    .reduce((a, d) => a + (+d.deload || 0), 0);
}
export function limits(state, f) {
  const r = rules(state.settings); const k = isCOS(f) ? 'cos' : 'reg';
  const dl = deload(state, f.id);
  return { std: Math.max(0, r.std[k] - dl), cap: Math.max(0, r.cap[k] - dl), deload: dl, latest: f.latestEnd ? toMin(f.latestEnd) : r.end[k] };
}
export function status(h, lim) {
  if (h > lim.cap) return 'Over cap';
  if (h > lim.std) return 'Over';
  if (h === lim.std) return 'Full';
  return 'Under';
}
export function loadOf(state, fid, term) {
  const subj = bySubject(state);
  return state.offerings.filter(o => o.term === term && o.facultyId === fid).reduce((a, o) => a + hoursOfSubject(subj[o.code]), 0);
}
export const bySubject = state => Object.fromEntries(state.subjects.map(s => [s.code, s]));

// Sessions a class needs each week, in hours, e.g. lecture 3 -> 1.5 + 1.5, lab 6 -> 3 + 3.
// Sessions still without a time. Lecture and lab count as covered once their placed time adds up to the subject's
// hours, however they are cut, so classes timed before a change of default are never doubled.
export function sessionsMissing(subject, o) {
  if (!subject) return [];
  const have = k => (o.meetings || []).filter(m => m.kind === k).reduce((a, m) => a + m.end - m.start, 0);
  const plan = sessionPlan(subject, o); const out = [];
  for (const k of ['lec', 'lab']) { let covered = have(k); for (const p of plan.filter(x => x.kind === k)) { if (covered >= p.mins) covered -= p.mins; else { out.push(p); covered = 0; } } }
  return out;
}
// Lecture-only subjects (STS, thesis …) meet in two sessions by default; the lecture of a subject with a lab runs
// straight. A class can be split or joined by hand (o.lecSplit true / false), which overrides the default.
// Default: lectures of lecture-only subjects over 2 hours are split into two sessions; 2-hour lectures and the
// lectures of lab subjects run straight. o.lecSplit (set by hand) overrides.
export function isSplit(subject, o) { return o && o.lecSplit != null ? !!o.lecSplit : !((+(subject || {}).lab || 0) > 0) && (+(subject || {}).lec || 0) > 2; }
export function sessionPlan(subject, o) {
  const out = []; const lec = +subject.lec || 0, lab = +subject.lab || 0;
  const lecParts = isSplit(subject, o) && lec >= 2 ? (lec === 4.5 ? [1.5, 1.5, 1.5] : [lec / 2, lec / 2]) : lec > 0 ? [lec] : [];
  let labParts = [];
  if (subject.split) labParts = String(subject.split).split('+').map(Number).filter(Boolean);
  else if (lab > 0) { let left = lab; while (left > 0) { const p = Math.min(3, left); labParts.push(p); left -= p; } }
  lecParts.forEach(h => out.push({ kind: 'lec', mins: h * 60 }));
  labParts.forEach(h => out.push({ kind: 'lab', mins: h * 60 }));
  return out;
}

// Every placed meeting in the term, flattened, with who/where it belongs to.
export function allMeetings(state, term) {
  const out = [];
  for (const o of state.offerings) if (o.term === term) (o.meetings || []).forEach((m, i) => out.push({ ...m, o, i }));
  return out;
}
const overlap = (a, b) => a.day === b.day && a.start < b.end && b.start < a.end;
export const sectionKey = o => o.kind === 'own' || o.kind === 'in' ? 'own:' + o.sectionId : 'svc:' + o.college + ':' + o.label;

function walkMinutes(state, a, b) {
  if (!a || !b || a === b) return 0;
  const norm = s => String(s).toLowerCase().replace(/\s*building$/, '').trim();
  const w = state.walks.find(x => (norm(x.a) === norm(a) && norm(x.b) === norm(b)) || (norm(x.a) === norm(b) && norm(x.b) === norm(a)));
  return w ? +w.min || 0 : 0;
}
export const buildingOf = (state, o, m) => o.kind === 'svc' ? (o.building || '') : ((state.rooms.find(r => r.code === m.room) || {}).building || '');

// Problems with one meeting placed as `m` for offering `o`. Each: {level:'error'|'warn', text}.
export function checkMeeting(state, o, m, ignoreIndex = -1) {
  const issues = []; const R = rules(state.settings);
  const f = state.faculty.find(x => x.id === o.facultyId);
  const subj = bySubject(state)[o.code] || {};
  const others = allMeetings(state, o.term).filter(x => !(x.o.id === o.id && x.i === ignoreIndex));
  const err = t => issues.push({ level: 'error', text: t }), warn = t => issues.push({ level: 'warn', text: t });
  { const ad = f && availDays(f); if (ad && !ad.includes(m.day)) err('Not available on ' + DAYS[m.day] + ' (part-time: ' + ad.map(d => DAYS[d]).join(', ') + ')');
    if (m.day === 5 && o.kind !== 'in' && !(ad && ad.includes(5))) warn('Saturday class (Generate never uses Saturday)'); }
  if (hotBlocked(R, o.code, m)) warn(o.code + ' during the hot hours (' + R.hotWins.map(w => fmt(w.start) + '–' + fmt(w.end)).join(', ') + ')');
  if (m.start < R.first) err('Starts before ' + fmt(R.first));
  for (const x of others) {
    if (!overlap(x, m)) continue;
    if (f && x.o.facultyId === f.id) err('Clashes with ' + x.o.code + ' ' + x.o.label + ' (same faculty)');
    if (sectionKey(x.o) === sectionKey(o)) err('Clashes with ' + x.o.code + ' for the same section');
    if (m.room && x.room === m.room) err('Room ' + m.room + ' is taken by ' + x.o.code + ' ' + x.o.label);
  }
  if (o.kind === 'own' && m.room) {
    const room = state.rooms.find(r => r.code === m.room);
    if (room) {
      if (+room.capacity && +o.students > +room.capacity) warn('Room holds ' + room.capacity + ', class has ' + o.students);
      const isLab = /lab/i.test(room.type);
      if (m.kind === 'lab' && !isLab && !(room.nearLab && !/^na$/i.test(room.nearLab))) warn('Lab session in a room that is not near a lab');
      if (f && avoidRooms(state, f).includes(room.code.toUpperCase())) warn(room.code + ' is far from the office (faculty with a designation avoid it)');
      if (permLabBlocked(R, f, room.code, m)) warn('Permanent faculty do not use ' + room.code + ' from ' + fmt(R.permLabWin.start) + ' to ' + fmt(R.permLabWin.end));
      if (f && /yes/i.test(f.heat || '')) { const [hs, he] = windowOf(room.hot); if (hs != null && m.start < he && hs < m.end) warn(room.code + ' is hot at this hour'); }
    }
  }
  if (f) {
    const lim = limits(state, f);
    if (m.end > lim.latest) {
      if (isCOS(f) && !f.latestEnd && m.end <= R.end.cosLate) warn('Ends after ' + fmt(lim.latest) + ' (allowed only when nothing else fits)');
      else err('Ends after ' + fmt(lim.latest));
    }
    const blocks = parseBlocks(f.unavailable).concat(state.designations.filter(d => d.facultyId === f.id).flatMap(d => parseBlocks(d.office)));
    if (blocks.some(b => overlap(b, m))) err('Faculty is unavailable at this time');
    { const hit = (state.consult || []).find(c => c.facultyId === f.id && c.term === o.term && overlap(c, m)); if (hit) err('Clashes with ' + blockKind(hit).toLowerCase() + (blockKind(hit) === 'Consultation' ? ' hours' : ' time')); }
    const mine = others.filter(x => x.o.facultyId === f.id && x.day === m.day).concat([m]).sort((a, b) => a.start - b.start);
    // lunch: one of the lunch hour options stays free that day
    const busy = mine.concat((state.consult || []).filter(c => c.facultyId === f.id && c.term === o.term && c.day === m.day));
    if (!lunchFree(R, busy)) warn('No free lunch hour for the faculty that day (' + R.lunchOpts.map(w => fmt(w.start) + '–' + fmt(w.end)).join(' or ') + ')');
    let run = 0, prevEnd = -1, prevB = null;
    for (const x of mine) {
      run = x.start <= prevEnd ? run + (x.end - x.start) : x.end - x.start;
      if (run > R.straight) { err('More than ' + R.straight / 60 + ' straight teaching hours'); break; }
      const b = buildingOf(state, x.o || o, x);
      if (prevB != null && b && prevB && x.start - prevEnd < walkMinutes(state, prevB, b) && x.start >= prevEnd) warn('Too little walking time from ' + prevB + ' to ' + b);
      prevEnd = Math.max(prevEnd, x.end); prevB = b;
    }
  }
  { const secDay = others.filter(x => x.day === m.day && sectionKey(x.o) === sectionKey(o)).concat([m]);
    if (!lunchFree(R, secDay)) warn('No free lunch hour for the students that day'); }
  if (m.kind === 'lab' && subj.lec > 0) {
    const lecs = (o.meetings || []).filter((x, i) => i !== ignoreIndex && x.kind === 'lec');
    if (lecs.length && lecs.every(x => x.day > m.day || (x.day === m.day && x.start > m.start))) warn('Lab comes before the first lecture of the week');
  }
  return issues;
}
export function offeringIssues(state, o) {
  return (o.meetings || []).flatMap((m, i) => checkMeeting(state, o, m, i).map(x => ({ ...x, m })));
}

// Greedy generator: places the sessions of every assigned class that has none, most constrained first.
// shortcut: greedy, no backtracking; a class it cannot fit is reported for manual placement.
// style: 'balanced' (default), 'compact' (fewer days on campus, fewer long gaps) or 'mornings' (as early as the rules allow).
// A section handed off to another department: that department staffs it and gives it a room; PLATE still sets its times.
const HANDOFF_FAC = { id: '__handoff', status: 'Handed off', last: '', first: '' };
export function generate(state, term, style = 'balanced') {
  const R = rules(state.settings); const subj = bySubject(state);
  const left = o => sessionsMissing(subj[o.code], o);
  const todo = state.offerings.filter(o => o.term === term && o.kind !== 'in' && (o.facultyId || o.handoff) && subj[o.code] && (o.setting === 'Fixed' ? !(o.meetings || []).length : left(o).length));
  const rank = o => (o.setting === 'Fixed' ? 0 : o.setting === 'Within' ? 1 : 2) * 100 - hoursOfSubject(subj[o.code]);
  todo.sort((a, b) => rank(a) - rank(b));
  const failed = [], splitNow = [];
  for (const o of todo) {
    const s = subj[o.code];
    if (o.kind === 'svc' && o.setting === 'Fixed') {
      const days = parseDays(o.days), st = toMin(o.start), en = toMin(o.end);
      o.meetings = days.map(d => ({ kind: 'lec', day: d, start: st, end: en, room: '' }));
      continue;
    }
    const before = (o.meetings || []).slice();
    const attempt = () => { o.meetings = before.slice(); for (const sess of left(o)) { const best = bestSlot(state, o, sess, R, style); if (!best) return false; o.meetings.push(best); } return true; };
    let ok = attempt();
    // a straight lecture that fits nowhere is split into halves, only when that makes it fit
    if (!ok && !isSplit(s, o) && (+s.lec || 0) >= 2 && !before.some(m => m.kind === 'lec')) { const was = o.lecSplit; o.lecSplit = true; ok = attempt(); if (ok) splitNow.push(o); else if (was == null) delete o.lecSplit; else o.lecSplit = was; }
    if (!ok) { o.meetings = before; failed.push(o); }
  }
  return { placed: todo.length - failed.length, failed, split: splitNow };
}
function bestSlot(state, o, sess, R, style = 'balanced', preferRoom = '') {
  const f = state.faculty.find(x => x.id === o.facultyId) || (o.handoff ? HANDOFF_FAC : null); if (!f) return null; const lim = limits(state, f);
  const sec = style === 'compact' ? allMeetings(state, o.term).filter(x => x.o.id !== o.id && sectionKey(x.o) === sectionKey(o)).concat((o.meetings || []).map(m => ({ ...m }))) : [];
  const within = o.kind === 'svc' && o.setting === 'Within';
  // Generate never uses Saturday, except for part-timers who teach on Saturday; part-timers keep to their days
  let days = availDays(f) || [0, 1, 2, 3, 4];
  if (within && o.days) days = parseDays(o.days).filter(d => days.includes(d));
  const all = allMeetings(state, o.term).filter(x => x.o.id !== o.id);
  const secOf = sectionKey(o), myBlocks = (state.consult || []).filter(c => c.facultyId === f.id && c.term === o.term);
  const lo = within && o.start ? Math.max(R.first, toMin(o.start)) : R.first;
  const hardEnd = isCOS(f) && !f.latestEnd ? R.end.cosLate : lim.latest;
  const hi = within && o.end ? Math.min(hardEnd, toMin(o.end)) : hardEnd;
  let rooms = o.kind === 'own' && !o.handoff ? roomOrder(state, o, sess, true) : ['']; // Generate never uses rooms the faculty member avoids
  if (preferRoom && rooms.includes(preferRoom)) rooms = [preferRoom].concat(rooms.filter(r => r !== preferRoom));
  let best = null, bestScore = Infinity;
  for (const day of days) for (let start = lo; start + sess.mins <= hi; start += R.step) {
    const m0 = { kind: sess.kind, day, start, end: start + sess.mins };
    { const dayOf = x => x.day === day; const own = (o.meetings || []).filter(dayOf);
      const secDay = all.filter(x => dayOf(x) && sectionKey(x.o) === secOf).concat(own, [m0]);
      const facDay = all.filter(x => dayOf(x) && x.o.facultyId === f.id).concat(own, myBlocks.filter(dayOf), [m0]);
      if (!lunchFree(R, secDay) || !lunchFree(R, facDay)) continue; } // a lunch hour stays free for students and faculty
    if (hotBlocked(R, o.code, m0)) continue; // PE stays out of the hot hours
    let score = 0;
    const sameDay = (o.meetings || []).filter(x => x.day === day).length; score += sameDay * 40;
    const lecDays = (o.meetings || []).filter(x => x.kind === 'lec').map(x => x.day);
    if (sess.kind === 'lec' && lecDays.length && Math.abs(lecDays[0] - day) !== 2) score += 8; // Mon/Wed, Tue/Thu rhythm
    if (sess.kind === 'lab' && lecDays.length && day < Math.min(...lecDays)) score += 30;
    if (R.common.some(b => b.day === day && start < b.end && b.start < m0.end)) score += 25;
    if (m0.end > lim.latest) score += 200;
    if (day === 5) score += 60;
    score += prefPenalty(state, f, o.term, day, start);
    score += (start - R.first) / 60; // earlier is slightly better
    if (style === 'mornings') score += (start - R.first) / 60 * 5 + (m0.end > 720 ? 8 : 0);
    if (style === 'compact') {
      const same = sec.filter(x => x.day === day);
      if (!same.length) score += 18; // one more day on campus for the section
      else { const gap = Math.min(...same.map(x => x.end <= start ? start - x.end : x.start >= m0.end ? x.start - m0.end : 0)); score += gap / 30 * 3 - (gap === 0 ? 6 : 0); }
    }
    if (score >= bestScore) continue;
    for (let ri = 0; ri < rooms.length; ri++) {
      const m = { ...m0, room: rooms[ri] };
      if (permLabBlocked(R, f, m.room, m)) continue;
      const issues = checkMeeting(state, o, m);
      if (issues.some(x => x.level === 'error')) continue;
      const s2 = score + issues.length * 15 + ri * 0.5;
      if (s2 < bestScore) { bestScore = s2; best = m; }
      break;
    }
  }
  return best;
}
// Rooms faculty with a deloading designation stay out of (far from their office), from Term → Rules.
export function avoidRooms(state, f) {
  if (!f || deload(state, f.id) <= 0) return [];
  return String(state.settings['Rooms avoided by faculty with deloading'] ?? 'CAS-SCI LAB, CAS-CHEMLAB').split(',').map(x => x.trim().toUpperCase()).filter(Boolean);
}
function roomOrder(state, o, sess, strict) {
  const lab = r => /lab/i.test(r.type), near = r => r.nearLab && !/^na$/i.test(r.nearLab);
  const avoid = avoidRooms(state, state.faculty.find(x => x.id === o.facultyId));
  const fits = strict ? state.rooms.filter(r => !avoid.includes(r.code.toUpperCase())) : state.rooms;
  const key = r => (avoid.includes(r.code.toUpperCase()) ? 20 : 0) + (sess.kind === 'lab' ? (lab(r) ? 0 : near(r) ? 1 : 3) : (lab(r) ? 2 : 0) + ((+r.capacity && +r.capacity < +o.students) ? 5 : 0));
  return fits.slice().sort((a, b) => key(a) - key(b)).map(r => r.code);
}

// Classes that a section's curriculum needs this term, taught by the department (listed in Subjects).
export function curriculumSubjects(state, section, sem) {
  const subj = bySubject(state);
  return state.curriculum.filter(c => c.program === section.program && String(c.level) === String(section.year) && c.sem === sem && subj[c.code] && subj[c.code].college !== 'SHS' && subj[c.code].college !== 'LHS').map(c => c.code);
}
export const semOf = term => /2nd/i.test(term) ? '2nd' : /summer|mid/i.test(term) ? 'Summer' : '1st';

// Faculty preferences for the term: preferred days and "Mornings"/"Afternoons" add a small cost elsewhere.
export function prefOf(state, fid, term) { return (state.preferences || []).find(p => p.facultyId === fid && p.term === term); }
function prefPenalty(state, f, term, day, start) {
  const p = prefOf(state, f.id, term); if (!p) return 0;
  let c = 0; const days = parseDays(p.days);
  if (days.length && !days.includes(day)) c += 12;
  if (/morning/i.test(p.times || '') && start >= 720) c += 10;
  if (/afternoon/i.test(p.times || '') && start < 720) c += 10;
  return c;
}

// Where a session of `mins` minutes for offering o could start: one entry per day and start time.
// level: 'ok' | 'warn' | 'error', with the first reason, and a room to use when the current one is taken.
export function slotMap(state, o, mins, kind, ignoreIndex = -1, room = '') {
  const R = rules(state.settings); const out = [];
  const days = [0, 1, 2, 3, 4, 5]; // Saturday is open to placement by hand
  const order = o.kind === 'own' ? roomOrder(state, o, { kind }) : [];
  const rooms = o.kind !== 'own' ? [''] : room ? [room].concat(order.filter(r => r !== room)) : order.length ? order : [''];
  for (const day of days) for (let start = R.first; start + mins <= 18 * 60; start += R.step) {
    let best = null;
    for (const r of rooms.slice(0, 8)) {
      const iss = checkMeeting(state, o, { kind, day, start, end: start + mins, room: r }, ignoreIndex);
      const e = iss.find(x => x.level === 'error'), w = iss.find(x => x.level === 'warn');
      const cand = { day, start, room: r, level: e ? 'error' : w ? 'warn' : 'ok', reason: (e || w || {}).text || '' };
      if (o.kind === 'own' && r !== room && cand.level !== 'error') { cand.level = cand.level === 'ok' && room ? 'warn' : cand.level; if (room && !cand.reason) cand.reason = 'Moves to ' + r; }
      if (!best || rank(cand) < rank(best)) best = cand;
      if (cand.level === 'ok') break;
      if (!e || !/Room .* is taken|Room holds/.test(e.text)) break; // only try other rooms when the room is the problem
    }
    if (best.level === 'ok' && day === 5 && !((availDays(state.faculty.find(x => x.id === o.facultyId) || {}) || []).includes(5))) { best.level = 'warn'; best.reason = 'Saturday class, placed by hand only'; }
    if (best.level === 'ok' && R.common.some(b => b.day === day && start < b.end && b.start < start + mins)) { best.level = 'warn'; best.reason = 'Inside the protected common time'; }
    out.push(best);
  }
  return out;
}
const rank = c => ({ ok: 0, warn: 1, error: 2 }[c.level]);

// Consultation: 3 hours a week per faculty member, one 3-hour block or two 90-minute blocks.
// Fixed weekly blocks on the faculty program: consultation for everyone with classes; research and extension
// (3 hours each) for permanent and temporary faculty too. Times are arbitrary but never clash with classes,
// unavailable times, office hours or each other, stay out of the lunch period and end by the faculty's end of day.
export const blockKind = c => c.kind || 'Consultation';
export function blockKinds(f) { return isCOS(f) || /part/i.test(f.status || '') ? ['Consultation'] : ['Consultation', 'Research', 'Extension']; }
export function placeBlocks(state, term, onlyFid) {
  const R = rules(state.settings); const consH = +state.settings['Consultation hours per week'] || 3;
  state.consult = state.consult || [];
  const missed = [];
  for (const f of state.faculty.filter(x => !/^no/i.test(x.active || 'Yes') && (!onlyFid || x.id === onlyFid))) {
    if (!state.offerings.some(o => o.term === term && o.facultyId === f.id)) continue;
    const lim = limits(state, f);
    const blocked = parseBlocks(f.unavailable).concat(state.designations.filter(d => d.facultyId === f.id).flatMap(d => parseBlocks(d.office)));
    for (const kind of blockKinds(f)) {
      if (state.consult.some(c => c.facultyId === f.id && c.term === term && blockKind(c) === kind)) continue; // keep what is already set
      const hours = kind === 'Consultation' ? consH : 3;
      const mine = () => state.consult.filter(c => c.facultyId === f.id && c.term === term);
      const free = m => !state.offerings.some(o => o.term === term && o.facultyId === f.id && (o.meetings || []).some(x => x.day === m.day && x.start < m.end && m.start < x.end))
        && !blocked.some(b => b.day === m.day && b.start < m.end && m.start < b.end)
        && !mine().some(c => c.day === m.day && c.start < m.end && m.start < c.end)
        && lunchFree(R, state.offerings.filter(o => o.term === term && o.facultyId === f.id).flatMap(o => (o.meetings || []).filter(x => x.day === m.day)).concat(mine().filter(c => c.day === m.day), [m]))
        && m.start >= R.first && m.end <= lim.latest && (!availDays(f) || availDays(f).includes(m.day));
      const tryPlace = parts => {
        const placed = [];
        // prefer days with fewer blocks already, so research, extension and consultation spread across the week
        const days = (availDays(f) || [0, 1, 2, 3, 4]).slice().sort((a, b) => mine().filter(c => c.day === a).length - mine().filter(c => c.day === b).length);
        for (const mins of parts) {
          let got = null;
          for (const day of days) {
            if (placed.some(p => p.day === day)) continue;
            for (let start = R.first; start + mins <= lim.latest && !got; start += R.step) { const m = { day, start, end: start + mins }; if (free(m)) got = m; }
            if (got) break;
          }
          if (!got) return null;
          placed.push(got);
        }
        return placed;
      };
      const res = tryPlace([hours * 60]) || tryPlace([hours * 30, hours * 30]);
      if (res) res.forEach(m => state.consult.push({ facultyId: f.id, term, kind, ...m }));
      else missed.push({ f, kind });
    }
  }
  return missed;
}
export const placeConsultation = (state, term) => placeBlocks(state, term).map(x => x.f);

// A short fingerprint of a faculty member's program, to know if it changed after printing.
export function programHash(state, fid, term) {
  const parts = state.offerings.filter(o => o.term === term && o.facultyId === fid).map(o => o.code + o.label + (o.meetings || []).map(m => [m.day, m.start, m.end, m.room].join('.')).join(',')).sort();
  (state.consult || []).filter(c => c.facultyId === fid && c.term === term).forEach(c => parts.push(blockKind(c) + c.day + '.' + c.start));
  let h = 0; for (const ch of parts.join('|')) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return String(h);
}

// ---------- Advising ----------
export function passed(state, sid) { return new Set((state.records || []).filter(r => r.studentId === sid && /passed|credited/i.test(r.result)).map(r => r.code)); }
export function codesOf(list) { return String(list || '').split(',').map(x => x.trim()).filter(Boolean); }
// Subjects a student may take this term, from the curriculum, with the reason when not.
export function eligibility(state, student, term) {
  const sem = semOf(term); const done = passed(state, student.id);
  const curr = state.curriculum.filter(c => c.program === student.program && (!student.curYear || c.year === String(student.curYear)));
  return curr.filter(c => !done.has(c.code)).map(c => {
    const missing = codesOf(c.pre).filter(p => !done.has(p));
    const offered = c.sem === sem;
    const own = state.offerings.filter(o => o.term === term && o.code === c.code && o.kind === 'own');
    return { ...c, missing, offered, own, ok: offered && !missing.length };
  });
}
// What a student takes this term, decided by PLATE: retakes first, then back subjects from earlier years that are offered
// this semester, then the student's own year, then subjects from later years, up to the unit limit. Co-requisites go together.
export function evaluate(state, student, term) {
  const max = +state.settings['Maximum units for irregular students'] || 24;
  const subj = bySubject(state); const done = passed(state, student.id), lv = +student.level || 1;
  const res = code => ((state.records || []).find(r => r.studentId === student.id && r.code === code) || {}).result || '';
  const elig = eligibility(state, student, term);
  const tier = e => /retake|fail|drop|incomplete/i.test(res(e.code)) ? 0 : +e.level < lv ? 1 : +e.level === lv ? 2 : 3;
  const ok = elig.filter(e => e.ok).map((e, i) => ({ ...e, i, tier: tier(e) })).sort((a, b) => a.tier - b.tier || a.level - b.level || a.i - b.i);
  const items = []; let units = 0;
  for (const e of ok) {
    const u = +(subj[e.code] || {}).units || 3;
    if (units + u > max) continue;
    const co = codesOf(e.co).filter(c => !done.has(c) && !items.some(p => p.code === c) && !ok.some(x => x.code === c));
    if (co.length) continue;
    const sections = state.offerings.filter(o => o.term === term && o.code === e.code && (o.kind === 'own' || o.kind === 'in'));
    items.push({ code: e.code, level: +e.level, tier: e.tier, units: u, sections }); units += u;
  }
  const held = elig.filter(e => !e.ok && e.offered && e.missing.length).map(e => ({ code: e.code, missing: e.missing }));
  return { items, units, max, held };
}
// The next term after a term label such as "2nd sem 2026-2027"; Summer only when the curriculum has Summer subjects.
export function nextTerm(t, summer) {
  const y = String(t).match(/(\d{4})\s*-\s*(\d{4})/); const a = y ? +y[1] : new Date().getFullYear(); const s = semOf(t);
  if (s === '1st') return `2nd sem ${a}-${a + 1}`;
  if (s === '2nd' && summer) return `Summer ${a}-${a + 1}`;
  return `1st sem ${a + 1}-${a + 2}`;
}
// Expected graduation if the student passes what they take now: later terms are filled the same way, by the curriculum.
// On time is the last term of the curriculum's final year counted from the student's year level.
export function projectGrad(state, student, term, taking) {
  const curr = state.curriculum.filter(c => c.program === student.program && (!student.curYear || c.year === String(student.curYear)));
  const max = +state.settings['Maximum units for irregular students'] || 24; const subj = bySubject(state);
  const summer = curr.some(c => /summer/i.test(c.sem));
  const done = new Set([...passed(state, student.id), ...(taking || [])]);
  const ayOf = t => { const y = String(t).match(/(\d{4})/); return y ? +y[1] : 0; };
  let last = term, t = term;
  for (let n = 0; n < 20 && curr.some(c => !done.has(c.code)); n++) {
    t = nextTerm(t, summer); const sem = semOf(t); let u = 0; const took = [];
    for (const c of curr.filter(c => !done.has(c.code) && c.sem === sem && codesOf(c.pre).every(p => done.has(p))).sort((a, b) => a.level - b.level)) {
      const cu = +(subj[c.code] || {}).units || 3; if (u + cu > max) continue; took.push(c.code); u += cu; }
    took.forEach(c => done.add(c)); if (took.length) last = t;
  }
  const top = Math.max(...curr.map(c => +c.level || 0), 4), lastSem = curr.some(c => +c.level === top && /summer/i.test(c.sem)) ? 'Summer' : '2nd';
  const a0 = ayOf(term) + (top - (+student.level || 1)) - (semOf(term) === '1st' || semOf(term) === '2nd' || /summer/i.test(semOf(term)) ? 0 : 0);
  const onTime = `${lastSem === 'Summer' ? 'Summer' : '2nd sem'} ${a0}-${a0 + 1}`;
  const delay = Math.max(0, ayOf(last) - a0);
  return { term: last, onTime, delay, left: curr.filter(c => !done.has(c.code)).map(c => c.code) };
}
// Suggested load: the evaluated subjects with sections that do not clash.
export function suggestLoad(state, student, term) {
  const ev = evaluate(state, student, term); const picked = [];
  const clashes = o => picked.some(p => p.o && (p.o.meetings || []).some(a => (o.meetings || []).some(b => a.day === b.day && a.start < b.end && b.start < a.end)));
  for (const it of ev.items) { const own = it.sections.filter(o => o.kind === 'own'); const o = own.find(x => !clashes(x)) || (own.length ? null : it.sections.find(x => !clashes(x))) || null; picked.push({ code: it.code, o, units: it.units }); }
  return { picked, units: ev.units, max: ev.max };
}
// Former suggested load: lowest year first, sections that do not clash, within the unit limit.
export function suggestLoadOld(state, student, term) {
  const max = +state.settings['Maximum units for irregular students'] || 24;
  const subj = bySubject(state); const picked = []; let units = 0;
  const elig = eligibility(state, student, term).filter(e => e.ok).sort((a, b) => a.level - b.level);
  const clashes = (o) => picked.some(p => p.o && (p.o.meetings || []).some(a => (o.meetings || []).some(b => a.day === b.day && a.start < b.end && b.start < a.end)));
  for (const e of elig) {
    const u = +(subj[e.code] || {}).units || 3;
    if (units + u > max) continue;
    const co = codesOf(e.co).filter(c => !passed(state, student.id).has(c) && !picked.some(p => p.code === c) && !elig.some(x => x.code === c));
    if (co.length) continue;
    if (e.own.length) {
      const o = e.own.find(x => !clashes(x)); if (!o) continue;
      picked.push({ code: e.code, o, units: u });
    } else picked.push({ code: e.code, o: null, units: u });
    units += u;
  }
  return { picked, units, max };
}

// ---------- Exams ----------
// Greedy timetable for the department's own sections over the exam days.
export function examTimetable(state, term, cfg) {
  const subj = bySubject(state);
  const [hs, he] = windowOf(cfg.hours || '7:00 AM to 5:00 PM');
  const rooms = state.rooms.filter(r => /yes/i.test(r.exams || ''));
  const offs = state.offerings.filter(o => o.term === term && o.kind === 'own' && o.facultyId);
  offs.sort((a, b) => (+subj[b.code].lab || 0) - (+subj[a.code].lab || 0) || b.students - a.students);
  const slots = []; const failed = [];
  const busy = (pred, day, start, end) => slots.some(x => pred(x) && x.day === day && x.start < end && start < x.end);
  for (const o of offs) {
    const len = (+subj[o.code].lab || 0) > 0 ? (+cfg.labMin || 90) : (+cfg.lecMin || 60);
    let done = false;
    for (let day = 0; day < (+cfg.days || 3) && !done; day++) for (let start = hs; start + len <= he && !done; start += 30) {
      const end = start + len;
      if (start < 780 && end > 720) continue; // noon to 1 PM stays free
      if (busy(x => x.section === sectionKey(o), day, start, end)) continue;
      const room = rooms.find(r => (!+r.capacity || +r.capacity >= o.students) && !busy(x => x.room === r.code, day, start, end));
      if (!room) continue;
      let proctor = o.facultyId;
      if (busy(x => x.proctor === proctor, day, start, end)) {
        const free = state.faculty.filter(f => !/^no/i.test(f.active || 'Yes') && !busy(x => x.proctor === f.id, day, start, end));
        free.sort((a, b) => slots.filter(x => x.proctor === a.id).length - slots.filter(x => x.proctor === b.id).length);
        if (!free.length) continue; proctor = free[0].id;
      }
      slots.push({ offeringId: o.id, code: o.code, label: o.label, section: sectionKey(o), day, start, end, room: room.code, proctor, teacher: o.facultyId });
      done = true;
    }
    if (!done) failed.push(o);
  }
  return { slots, failed };
}

// ---------- Servicing section names ----------
// "BSA 1A-1F, BSBA 1A-1J" → BSA 1A … BSA 1F, BSBA 1A … ; "BSIT 1-8" → BSIT 1 … BSIT 8; "BSA x6" → BSA 1 … BSA 6; plain names stay as they are.
export function expandSections(text) {
  const out = [];
  for (const raw of String(text || '').split(/[,;\n]+/)) {
    const t = raw.trim(); if (!t) continue; let m;
    if ((m = t.match(/^(.*?)(\d+)([A-Za-z])\s*[-–]\s*(\d+)?([A-Za-z])$/))) {
      const [, pre, n1, a, n2, b] = m; if (n2 && n2 !== n1) { out.push(t); continue; }
      const up = a === a.toUpperCase(); const s = a.toUpperCase().charCodeAt(0), e = b.toUpperCase().charCodeAt(0);
      if (e < s || e - s > 25) { out.push(t); continue; }
      for (let c = s; c <= e; c++) out.push(pre + n1 + (up ? String.fromCharCode(c) : String.fromCharCode(c).toLowerCase()));
    } else if ((m = t.match(/^(.*?\D)\s*(\d+)\s*[-–]\s*(\d+)$/)) && +m[3] >= +m[2] && +m[3] - +m[2] < 60) {
      for (let k = +m[2]; k <= +m[3]; k++) out.push(m[1].trim() + ' ' + k);
    } else if ((m = t.match(/^(.+?)\s*(?:[x×]\s*|\()(\d+)\)?$/i)) && +m[2] > 0 && +m[2] <= 60) {
      for (let k = 1; k <= +m[2]; k++) out.push(m[1].trim() + ' ' + k);
    } else out.push(t);
  }
  return out;
}
export function slotLabel(r, i) { return (r.college || 'SVC') + '-' + String(r.code || '').replace(/\d.*$/, '') + ' ' + String(i + 1).padStart(2, '0'); }

// Split open sections of one subject among faculty: each next section goes to whoever has the most hours left
// to reach their standard (so the gaps even out), nobody over cap. Then each person gets a consecutive run of
// sections, so a program's sections stay together. Returns [{ f, ids, before, after, lim }].
export function distribute(state, term, sections, candidates, clash) {
  const subj = bySubject(state); const h = o => hoursOfSubject(subj[o.code]);
  const pool = candidates.map(f => { const lim = limits(state, f); const load = loadOf(state, f.id, term); return { f, lim, load, before: load, n: 0, ids: [] }; });
  for (const o of sections) {
    const ok = pool.filter(p => p.load + h(o) <= p.lim.cap && !clash(o, p.f));
    if (!ok.length) continue;
    ok.sort((a, b) => (b.lim.std - b.load) - (a.lim.std - a.load) || a.n - b.n);
    ok[0].n++; ok[0].load += h(o);
  }
  const order = pool.filter(p => p.n).sort((a, b) => b.n - a.n || a.f.last.localeCompare(b.f.last));
  let k = 0; for (const p of order) { p.ids = sections.slice(k, k + p.n).map(o => o.id); k += p.n; }
  return pool.map(p => ({ f: p.f, ids: p.ids, before: p.before, after: p.load, lim: p.lim }));
}

// ---------- Incoming classes: subjects our sections take from other units ----------
// The provider for a subject code, from Term → Providers (code prefixes, first match wins).
export function providerOf(state, code) {
  const c = String(code).toUpperCase();
  return (state.providers || []).find(p => String(p.prefixes || '').split(',').map(x => x.trim().toUpperCase()).filter(Boolean).some(x => c.startsWith(x))) || null;
}
// Curriculum subjects of a section that other units teach (everything not in our Subjects).
export function incomingSubjects(state, section, sem) {
  const subj = bySubject(state);
  return state.curriculum.filter(c => c.program === section.program && String(c.level) === String(section.year) && c.sem === sem && !subj[c.code]).map(c => c.code);
}
// Hold a slot for every incoming class still waiting: a balanced week for the section, nothing in the lunch period,
// Saturday when the provider teaches on Saturdays, ending by the students' end of day. The holds are what we offer.
export function holdIncoming(state, term, only = null) {
  const R = rules(state.settings); const endDay = toMin(state.settings['Latest end for students'] || '5:00 PM') || 1020;
  const todo = state.offerings.filter(o => o.term === term && o.kind === 'in' && o.status !== 'Confirmed' && !(o.meetings || []).length && (!only || only(o)));
  const held = [], failed = [];
  const sectionMins = (o, day) => allMeetings(state, term).filter(m => sectionKey(m.o) === sectionKey(o) && m.day === day).reduce((a, m) => a + m.end - m.start, 0);
  for (const o of todo) {
    const p = providerOf(state, o.code) || {}; const mins = Math.round((+o.hours || +p.hours || 3) * 60);
    const days = /sat/i.test(p.days || '') ? [5] : [0, 1, 2, 3, 4];
    let best = null, bestScore = Infinity;
    for (const day of days) for (let start = R.first; start + mins <= endDay; start += R.step) {
      const m = { kind: 'lec', day, start, end: start + mins, room: '' };
      if (hotBlocked(R, o.code, m)) continue; // PE stays out of the hot hours
      if (!lunchFree(R, allMeetings(state, term).filter(x => x.day === day && sectionKey(x.o) === sectionKey(o)).concat([m]))) continue;
      if (checkMeeting(state, o, m).some(x => x.level === 'error')) continue;
      // spread one unit's classes across times, so it is not asked for many sections at once
      const same = allMeetings(state, term).filter(x => x.o.kind === 'in' && x.o.provider === o.provider && x.day === day && x.start < m.end && m.start < x.end).length;
      const score = sectionMins(o, day) / 30 + (start - R.first) / 120 + same * 6;
      if (score < bestScore) { bestScore = score; best = m; }
    }
    if (best) { o.meetings = [best]; o.status = 'Offered'; held.push(o); } else failed.push(o);
  }
  return { held, failed };
}

// ---------- Locks, generate options and suggested fixes ----------
// Classes that Generate and suggested fixes leave where they are: locked by hand, times set by the receiving
// college, incoming times already offered or confirmed, and classes on a program printed and unchanged since.
export function printedSet(state, term) {
  const log = (state.printLog || {})[term] || {};
  return new Set(Object.keys(log).filter(fid => log[fid] && log[fid].hash && log[fid].hash === programHash(state, fid, term)));
}
export function lockReason(state, o, printed) {
  if (o.locked) return 'Locked by hand';
  if (o.kind === 'svc' && o.setting === 'Fixed') return 'Time set by ' + o.college;
  if (o.kind === 'in' && (o.meetings || []).length && (o.status === 'Confirmed' || o.status === 'Offered')) return (o.status === 'Confirmed' ? 'Confirmed by ' : 'Already offered to ') + o.provider;
  if (o.facultyId && (o.meetings || []).length && (printed || printedSet(state, o.term)).has(o.facultyId)) return 'On a printed program';
  return '';
}
export const isLocked = (state, o, printed) => !!lockReason(state, o, printed);
// Rebuild: clear the times of every class that is not locked, and the research, extension and consultation
// blocks of faculty whose programs are not printed.
export function clearUnlocked(state, term) {
  const pr = printedSet(state, term);
  for (const o of state.offerings) if (o.term === term && !isLocked(state, o, pr)) { o.meetings = []; if (o.kind === 'in') o.status = 'Waiting'; }
  state.consult = (state.consult || []).filter(c => c.term !== term || pr.has(c.facultyId));
}
const CLASH = /same faculty\)|for the same section|^Room .* is taken/;
// Other classes that meeting m (of offering o) runs into: same room, same section (students) or same faculty member.
export function clashesOf(state, o, m, ignoreIndex = -1) {
  const out = [];
  for (const x of allMeetings(state, o.term)) {
    if (x.o.id === o.id || !overlap(x, m)) continue;
    const why = [];
    if (m.room && x.room === m.room) why.push('room');
    if (sectionKey(x.o) === sectionKey(o)) why.push('students');
    if (o.facultyId && x.o.facultyId === o.facultyId) why.push('faculty');
    if (why.length) out.push({ x, why });
  }
  return out;
}
// Move meeting i of offering o to its best free time, keeping its room when it can. Returns the new meetings, or null.
function relocate(state, o, i, style = 'balanced') {
  const R = rules(state.settings); const m = o.meetings[i]; const was = o.meetings;
  o.meetings = was.filter((_, k) => k !== i);
  const best = bestSlot(state, o, { kind: m.kind, mins: m.end - m.start }, R, style, m.room);
  const out = best ? o.meetings.concat([best]) : null; o.meetings = was; return out;
}
// Place one session by moving a single unlocked class out of the way. Returns the move made, or null.
function placeByMoving(state, o, sess, R, style, pr) {
  const f = state.faculty.find(x => x.id === o.facultyId); if (!f) return null; const lim = limits(state, f);
  const rooms = o.kind === 'own' ? roomOrder(state, o, sess, true).slice(0, 6) : [''];
  for (const day of [0, 1, 2, 3, 4]) for (let start = R.first; start + sess.mins <= lim.latest; start += R.step) {
    for (const room of rooms) {
      const m = { kind: sess.kind, day, start, end: start + sess.mins, room };
      if (permLabBlocked(R, f, room, m)) continue;
      { const own = (o.meetings || []).filter(x => x.day === day); const all = allMeetings(state, o.term).filter(x => x.o.id !== o.id && x.day === day);
        if (!lunchFree(R, all.filter(x => sectionKey(x.o) === sectionKey(o)).concat(own, [m])) || !lunchFree(R, all.filter(x => x.o.facultyId === f.id).concat(own, [m]))) continue; }
      const errs = checkMeeting(state, o, m).filter(x => x.level === 'error');
      if (!errs.length || errs.some(e => !CLASH.test(e.text))) continue;
      const cl = clashesOf(state, o, m);
      if (cl.length !== 1 || !cl[0].x.o.facultyId || cl[0].x.o.kind === 'in' || isLocked(state, cl[0].x.o, pr)) continue;
      const y = cl[0].x; const yb = y.o.meetings.slice();
      o.meetings.push(m);
      const nm = relocate(state, y.o, y.i, style);
      if (nm) { y.o.meetings = nm; if (!checkMeeting(state, o, m, o.meetings.length - 1).some(x => x.level === 'error')) return { o: y.o, before: yb, from: yb[y.i], to: nm[nm.length - 1] }; y.o.meetings = yb; }
      o.meetings.pop();
    }
  }
  return null;
}
// Generate, then place what is still left by moving one unlocked class at a time. Moves are listed in .moved.
export function generateWithMoves(state, term, style = 'balanced') {
  const res = generate(state, term, style); const R = rules(state.settings); const subj = bySubject(state);
  const pr = printedSet(state, term); const moved = [], still = [];
  for (const o of res.failed) {
    const before = (o.meetings || []).slice(); o.meetings = before.slice(); const mv = []; let ok = true;
    for (const sess of sessionsMissing(subj[o.code], o)) {
      const direct = bestSlot(state, o, sess, R, style); if (direct) { o.meetings.push(direct); continue; }
      const got = placeByMoving(state, o, sess, R, style, pr); if (!got) { ok = false; break; } mv.push(got);
    }
    if (ok) moved.push(...mv); else { o.meetings = before; mv.reverse().forEach(u => { u.o.meetings = u.before; }); still.push(o); }
  }
  return { ...res, placed: res.placed + res.failed.length - still.length, failed: still, moved };
}
// Figures for comparing generate options: sessions placed, classes still waiting, latest end, long gaps in
// section days, share of sessions before noon, average days on campus per section, and timed classes that moved.
export function termScore(state, term, base) {
  const subj = bySubject(state); const all = allMeetings(state, term); const ms = all.filter(m => m.o.kind !== 'in');
  const waiting = state.offerings.filter(o => o.term === term && o.kind !== 'in' && o.facultyId && subj[o.code] && sessionsMissing(subj[o.code], o).length).length;
  const byKey = {}, days = {};
  for (const m of all) { const k = sectionKey(m.o); (byKey[k + '|' + m.day] = byKey[k + '|' + m.day] || []).push(m); (days[k] = days[k] || new Set()).add(m.day); }
  let gaps = 0; for (const list of Object.values(byKey)) { list.sort((a, b) => a.start - b.start); for (let k = 1; k < list.length; k++) if (list[k].start - list[k - 1].end > 60) gaps++; }
  const secs = Object.values(days); const campusDays = secs.length ? Math.round(secs.reduce((a, d) => a + d.size, 0) / secs.length * 10) / 10 : 0;
  let moved = 0;
  if (base) { const key = o => (o.meetings || []).map(m => [m.day, m.start, m.room].join('.')).sort().join(','); const prev = Object.fromEntries(base.offerings.filter(o => o.term === term).map(o => [o.id, key(o)]));
    for (const o of state.offerings) if (o.term === term && prev[o.id] && prev[o.id] !== key(o)) moved++; }
  return { sessions: ms.length, waiting, latest: ms.reduce((a, m) => Math.max(a, m.end), 0), morning: ms.length ? Math.round(ms.filter(m => m.start < 720).length / ms.length * 100) : 0, gaps, campusDays, moved };
}
// A class (offering oid, other meetings `base`) is put at meeting m and runs into other classes. Returns what it
// clashes with and fixes, least disruptive first: move the other class, use another room, move a research,
// extension or consultation block, a nearby free time, or two moves in a chain. Locked classes are never moved.
// Each fix: { kind, self (meeting for this class), moves: [{oid, from, to}], after: {oid: meetings}, consult (term blocks) }.
export function suggestFixes(state0, oid, base, m) {
  const clone = () => JSON.parse(JSON.stringify({ ...state0, vault: null, students: [], records: [] }));
  const put = (s, mm = m) => { const o = s.offerings.find(x => x.id === oid); o.meetings = base.map(x => ({ ...x })).concat([{ ...mm }]); return o; };
  const s0 = clone(); const o = put(s0); const i = o.meetings.length - 1; const T = o.term;
  const pr = printedSet(state0, T); const R = rules(state0.settings);
  const clashes = clashesOf(s0, o, m, i);
  const rulesLeft = checkMeeting(s0, o, m, i).filter(x => x.level === 'error' && !CLASH.test(x.text)).map(x => x.text);
  const conflicts = clashes.map(c => ({ oid: c.x.o.id, code: c.x.o.code, label: c.x.o.label, facultyId: c.x.o.facultyId, section: sectionKey(c.x.o), when: { day: c.x.day, start: c.x.start, end: c.x.end, kind: c.x.kind }, room: c.x.room, why: c.why, lock: c.x.o.kind === 'in' && !lockReason(state0, c.x.o, pr) ? 'Incoming class' : lockReason(state0, c.x.o, pr) }));
  const fixes = []; const clean = (s, oo) => !checkMeeting(s, oo, oo.meetings[oo.meetings.length - 1], oo.meetings.length - 1).some(x => x.level === 'error' && CLASH.test(x.text));
  const remaining = (s, oo) => checkMeeting(s, oo, oo.meetings[oo.meetings.length - 1], oo.meetings.length - 1).filter(x => x.level === 'error').map(x => x.text);
  const blockHit = o.facultyId && (s0.consult || []).filter(c => c.facultyId === o.facultyId && c.term === T && overlap(c, m));
  const newBlocks = s => s.consult.filter(c => c.facultyId === o.facultyId && c.term === T && !(state0.consult || []).some(k => k.facultyId === c.facultyId && k.term === T && k.day === c.day && k.start === c.start && blockKind(k) === blockKind(c)));
  const moveBlocks = s => { if (!blockHit || !blockHit.length) return null; s.consult = s.consult.filter(c => !(c.facultyId === o.facultyId && c.term === T && overlap(c, m))); placeBlocks(s, T, o.facultyId); return s.consult.filter(c => c.term === T); };
  // 1. move the other classes (and a research, extension or consultation block in the way)
  let othersFailed = false;
  if (clashes.length && conflicts.every(c => !c.lock)) {
    const s = clone(); const me = put(s); const moves = [], after = {}; let ok = true;
    const targets = clashes.map(c => [c.x.o.id, c.x.i]).sort((a, b) => b[1] - a[1]);
    for (const [xid, xi] of targets) {
      const xo = s.offerings.find(z => z.id === xid); const from = xo.meetings[xi];
      const nm = relocate(s, xo, xi); if (!nm) { ok = false; break; }
      xo.meetings = nm; after[xid] = nm; moves.push({ oid: xid, from, to: nm[nm.length - 1] });
    }
    const consult = ok ? moveBlocks(s) : null;
    if (ok && clean(s, me)) fixes.push({ kind: 'others', self: m, moves, after, consult, blocks: consult ? newBlocks(s) : [], remaining: remaining(s, me) }); else othersFailed = true;
  }
  // 2. same time, another room
  if (clashes.length && o.kind === 'own' && clashes.every(c => c.why.length === 1 && c.why[0] === 'room')) {
    for (const r of roomOrder(s0, o, { kind: m.kind }, true)) {
      if (r === m.room) continue; const mm = { ...m, room: r };
      if (!checkMeeting(s0, o, mm, i).some(x => x.level === 'error')) { fixes.push({ kind: 'room', self: mm, moves: [], after: {}, remaining: [] }); break; }
    }
  }
  // 3. only a research, extension or consultation block is in the way: move it
  if (!clashes.length && blockHit && blockHit.length) {
    const s = clone(); const me = put(s); const consult = moveBlocks(s); const left = remaining(s, me);
    if (!left.some(t => /^Clashes with (consultation|research|extension)/i.test(t))) fixes.push({ kind: 'block', self: m, moves: [], after: {}, consult, blocks: newBlocks(s), remaining: left });
  }
  // 4. nearest free times for this class
  { const s = clone(); const me = s.offerings.find(x => x.id === oid); me.meetings = base.map(x => ({ ...x }));
    const map = slotMap(s, me, m.end - m.start, m.kind, -1, m.room).filter(c => c.level !== 'error' && !(c.day === m.day && c.start === m.start));
    map.sort((a, b) => (a.level === 'ok' ? 0 : 1) - (b.level === 'ok' ? 0 : 1) || (Math.abs(a.day - m.day) * 240 + Math.abs(a.start - m.start)) - (Math.abs(b.day - m.day) * 240 + Math.abs(b.start - m.start)));
    map.slice(0, 2).forEach(c => fixes.push({ kind: 'slot', self: { ...m, day: c.day, start: c.start, end: c.start + m.end - m.start, room: o.kind === 'own' ? (c.room || m.room) : m.room }, moves: [], after: {}, level: c.level, reason: c.reason, remaining: [] })); }
  // 5. two moves: the other class goes where a third, unlocked class can make room
  if (othersFailed && clashes.length === 1 && !conflicts[0].lock) {
    const s = clone(); const me = put(s); const xo = s.offerings.find(z => z.id === clashes[0].x.o.id); const xi = clashes[0].x.i; const from = xo.meetings[xi];
    const rest = xo.meetings.filter((_, k) => k !== xi); xo.meetings = rest;
    const sess = { kind: from.kind, mins: from.end - from.start }; const got = placeByMoving(s, xo, sess, R, 'balanced', pr);
    if (got && got.o.id !== oid && clean(s, me)) { const consult = moveBlocks(s); fixes.push({ kind: 'chain', self: m, moves: [{ oid: xo.id, from, to: xo.meetings[xo.meetings.length - 1] }, { oid: got.o.id, from: got.from, to: got.to }], after: { [xo.id]: xo.meetings, [got.o.id]: got.o.meetings }, consult, blocks: consult ? newBlocks(s) : [], remaining: remaining(s, me) }); }
  }
  // fixes that leave nothing to resolve come first; the order above breaks ties
  fixes.sort((a, b) => (a.remaining.length ? 1 : 0) - (b.remaining.length ? 1 : 0));
  return { conflicts, rules: rulesLeft, fixes };
}

// One generate option, ready to show: run in a background worker so the screen keeps moving while it works.
// Returns only plain data (no shared objects), so it can be passed between the worker and the page.
export function computeOption(base, term, mode, style) {
  const st = JSON.parse(JSON.stringify(base));
  if (mode === 'rebuild') clearUnlocked(st, term);
  // PE and other hot-hour subjects have the fewest usable hours, so their proposed times are held first
  const R = rules(st.settings); const hot = o => hotBlocked(R, o.code, { start: 0, end: 1440 });
  const incHot = holdIncoming(st, term, hot);
  // rebuilding: every unlocked class is placed afresh, so new placements may shift to make room for a later class
  const r = mode === 'new' ? generate(st, term, style) : generateWithMoves(st, term, style);
  const incRest = holdIncoming(st, term); const inc = { held: incHot.held.concat(incRest.held), failed: incHot.failed.concat(incRest.failed) }; const missed = []; // research, extension and consultation time is added separately, after classes
  const brief = x => ({ code: x.code, label: x.label });
  return { style, st, missed, score: termScore(st, term, base),
    r: { placed: r.placed, split: r.split.map(brief), failed: r.failed.map(brief),
      moved: mode === 'rebuild' ? [] : (r.moved || []).map(u => ({ o: { ...brief(u.o), facultyId: u.o.facultyId }, from: u.from, to: u.to })) },
    inc: { held: inc.held.map(brief), failed: inc.failed.map(brief) } };
}
