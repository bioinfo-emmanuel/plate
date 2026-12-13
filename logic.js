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
    straight: (+g('Maximum straight teaching hours') || 4.5) * 60,
    common: parseBlocks(common.replace(/\s+to\s+/i, ' to ')),
    saturday: !/^no/i.test(g('Saturday classes allowed') || 'Yes'),
  };
}

export const isCOS = f => /cos|contract|part/i.test(f.status || '');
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
export function sessionPlan(subject) {
  const out = []; const lec = +subject.lec || 0, lab = +subject.lab || 0;
  const lecParts = lec === 3 ? [1.5, 1.5] : lec === 4.5 ? [1.5, 1.5, 1.5] : lec > 0 ? [lec] : [];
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
export const sectionKey = o => o.kind === 'own' ? 'own:' + o.sectionId : 'svc:' + o.college + ':' + o.label;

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
  if (m.day === 5 && !R.saturday) err('Saturday classes are not allowed');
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
    const mine = others.filter(x => x.o.facultyId === f.id && x.day === m.day).concat([m]).sort((a, b) => a.start - b.start);
    // lunch: some free stretch of lunchMin inside the lunch window
    let free = 0, cursor = R.lunch.start;
    for (const x of mine) { if (x.end <= R.lunch.start || x.start >= R.lunch.end) continue; free = Math.max(free, Math.max(0, x.start - cursor)); cursor = Math.max(cursor, x.end); }
    free = Math.max(free, R.lunch.end - cursor);
    if (free < R.lunchMin) err('No ' + R.lunchMin + '-minute lunch break that day');
    let run = 0, prevEnd = -1, prevB = null;
    for (const x of mine) {
      run = x.start <= prevEnd ? run + (x.end - x.start) : x.end - x.start;
      if (run > R.straight) { err('More than ' + R.straight / 60 + ' straight teaching hours'); break; }
      const b = buildingOf(state, x.o || o, x);
      if (prevB != null && b && prevB && x.start - prevEnd < walkMinutes(state, prevB, b) && x.start >= prevEnd) warn('Too little walking time from ' + prevB + ' to ' + b);
      prevEnd = Math.max(prevEnd, x.end); prevB = b;
    }
  }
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
export function generate(state, term) {
  const R = rules(state.settings); const subj = bySubject(state);
  const todo = state.offerings.filter(o => o.term === term && o.facultyId && !(o.meetings || []).length && subj[o.code]);
  const rank = o => (o.setting === 'Fixed' ? 0 : o.setting === 'Within' ? 1 : 2) * 100 - hoursOfSubject(subj[o.code]);
  todo.sort((a, b) => rank(a) - rank(b));
  const failed = [];
  for (const o of todo) {
    const s = subj[o.code];
    if (o.kind === 'svc' && o.setting === 'Fixed') {
      const days = parseDays(o.days), st = toMin(o.start), en = toMin(o.end);
      o.meetings = days.map(d => ({ kind: 'lec', day: d, start: st, end: en, room: '' }));
      continue;
    }
    const plan = sessionPlan(s); o.meetings = [];
    let ok = true;
    for (const sess of plan) {
      const best = bestSlot(state, o, sess, R);
      if (!best) { ok = false; break; }
      o.meetings.push(best);
    }
    if (!ok) { o.meetings = []; failed.push(o); }
  }
  return { placed: todo.length - failed.length, failed };
}
function bestSlot(state, o, sess, R) {
  const f = state.faculty.find(x => x.id === o.facultyId); const lim = limits(state, f);
  const within = o.kind === 'svc' && o.setting === 'Within';
  let days = [0, 1, 2, 3, 4].concat(R.saturday ? [5] : []);
  if (within && o.days) days = parseDays(o.days);
  const lo = within && o.start ? Math.max(R.first, toMin(o.start)) : R.first;
  const hardEnd = isCOS(f) && !f.latestEnd ? R.end.cosLate : lim.latest;
  const hi = within && o.end ? Math.min(hardEnd, toMin(o.end)) : hardEnd;
  const rooms = o.kind === 'own' ? roomOrder(state, o, sess) : [''];
  let best = null, bestScore = Infinity;
  for (const day of days) for (let start = lo; start + sess.mins <= hi; start += R.step) {
    const m0 = { kind: sess.kind, day, start, end: start + sess.mins };
    let score = 0;
    const sameDay = (o.meetings || []).filter(x => x.day === day).length; score += sameDay * 40;
    const lecDays = (o.meetings || []).filter(x => x.kind === 'lec').map(x => x.day);
    if (sess.kind === 'lec' && lecDays.length && Math.abs(lecDays[0] - day) !== 2) score += 8; // Mon/Wed, Tue/Thu rhythm
    if (sess.kind === 'lab' && lecDays.length && day < Math.min(...lecDays)) score += 30;
    if (R.common.some(b => b.day === day && start < b.end && b.start < m0.end)) score += 25;
    if (m0.end > lim.latest) score += 200;
    if (day === 5) score += 60;
    score += (start - R.first) / 60; // earlier is slightly better
    if (score >= bestScore) continue;
    for (let ri = 0; ri < rooms.length; ri++) {
      const m = { ...m0, room: rooms[ri] };
      const issues = checkMeeting(state, o, m);
      if (issues.some(x => x.level === 'error')) continue;
      const s2 = score + issues.length * 15 + ri * 0.5;
      if (s2 < bestScore) { bestScore = s2; best = m; }
      break;
    }
  }
  return best;
}
function roomOrder(state, o, sess) {
  const lab = r => /lab/i.test(r.type), near = r => r.nearLab && !/^na$/i.test(r.nearLab);
  const fits = state.rooms;
  const key = r => sess.kind === 'lab' ? (lab(r) ? 0 : near(r) ? 1 : 3) : (lab(r) ? 2 : 0) + ((+r.capacity && +r.capacity < +o.students) ? 5 : 0);
  return fits.slice().sort((a, b) => key(a) - key(b)).map(r => r.code);
}

// Classes that a section's curriculum needs this term, taught by the department (listed in Subjects).
export function curriculumSubjects(state, section, sem) {
  const subj = bySubject(state);
  return state.curriculum.filter(c => c.program === section.program && String(c.level) === String(section.year) && c.sem === sem && subj[c.code] && subj[c.code].college !== 'SHS' && subj[c.code].college !== 'LHS').map(c => c.code);
}
export const semOf = term => /2nd/i.test(term) ? '2nd' : /summer|mid/i.test(term) ? 'Summer' : '1st';
