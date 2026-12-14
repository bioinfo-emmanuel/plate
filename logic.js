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
    keepFree: (() => { const w = windowOf(g('Lunch period kept free by Generate') || '12:00 PM to 1:00 PM'); return w[0] != null && w[1] != null ? { start: w[0], end: w[1] } : null; })(),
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
export function isSplit(subject, o) { return o && o.lecSplit != null ? !!o.lecSplit : !((+(subject || {}).lab || 0) > 0); }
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
      if (f && avoidRooms(state, f).includes(room.code.toUpperCase())) warn(room.code + ' is far from the office (faculty with a designation avoid it)');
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
    // lunch: some free stretch of lunchMin inside the lunch window
    let free = 0, cursor = R.lunch.start;
    for (const x of mine) { if (x.end <= R.lunch.start || x.start >= R.lunch.end) continue; free = Math.max(free, Math.max(0, x.start - cursor)); cursor = Math.max(cursor, x.end); }
    free = Math.max(free, R.lunch.end - cursor);
    if (free < R.lunchMin) warn('No ' + R.lunchMin + '-minute lunch break that day');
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
  const left = o => sessionsMissing(subj[o.code], o);
  const todo = state.offerings.filter(o => o.term === term && o.kind !== 'in' && o.facultyId && subj[o.code] && (o.setting === 'Fixed' ? !(o.meetings || []).length : left(o).length));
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
    const attempt = () => { o.meetings = before.slice(); for (const sess of left(o)) { const best = bestSlot(state, o, sess, R); if (!best) return false; o.meetings.push(best); } return true; };
    let ok = attempt();
    // a straight lecture that fits nowhere is split into halves, only when that makes it fit
    if (!ok && !isSplit(s, o) && (+s.lec || 0) >= 2 && !before.some(m => m.kind === 'lec')) { const was = o.lecSplit; o.lecSplit = true; ok = attempt(); if (ok) splitNow.push(o); else if (was == null) delete o.lecSplit; else o.lecSplit = was; }
    if (!ok) { o.meetings = before; failed.push(o); }
  }
  return { placed: todo.length - failed.length, failed, split: splitNow };
}
function bestSlot(state, o, sess, R) {
  const f = state.faculty.find(x => x.id === o.facultyId); const lim = limits(state, f);
  const within = o.kind === 'svc' && o.setting === 'Within';
  let days = [0, 1, 2, 3, 4].concat(R.saturday ? [5] : []);
  if (within && o.days) days = parseDays(o.days);
  const lo = within && o.start ? Math.max(R.first, toMin(o.start)) : R.first;
  const hardEnd = isCOS(f) && !f.latestEnd ? R.end.cosLate : lim.latest;
  const hi = within && o.end ? Math.min(hardEnd, toMin(o.end)) : hardEnd;
  const rooms = o.kind === 'own' ? roomOrder(state, o, sess, true) : ['']; // Generate never uses rooms the faculty member avoids
  let best = null, bestScore = Infinity;
  for (const day of days) for (let start = lo; start + sess.mins <= hi; start += R.step) {
    const m0 = { kind: sess.kind, day, start, end: start + sess.mins };
    if (R.keepFree && start < R.keepFree.end && R.keepFree.start < m0.end) continue; // Generate leaves the lunch period free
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
  const days = [0, 1, 2, 3, 4].concat(R.saturday ? [5] : []);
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
    if (best.level === 'ok' && day === 5) { best.level = 'warn'; best.reason = 'Saturday class'; }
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
        && !(R.keepFree ? m.start < R.keepFree.end && R.keepFree.start < m.end : m.start < R.lunch.start + R.lunchMin && m.end > R.lunch.start)
        && m.start >= R.first && m.end <= lim.latest;
      const tryPlace = parts => {
        const placed = [];
        // prefer days with fewer blocks already, so research, extension and consultation spread across the week
        const days = [0, 1, 2, 3, 4].sort((a, b) => mine().filter(c => c.day === a).length - mine().filter(c => c.day === b).length);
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
// Suggested load: lowest year first, sections that do not clash, within the unit limit.
export function suggestLoad(state, student, term) {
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
export function holdIncoming(state, term) {
  const R = rules(state.settings); const endDay = toMin(state.settings['Latest end for students'] || '5:00 PM') || 1020;
  const todo = state.offerings.filter(o => o.term === term && o.kind === 'in' && o.status !== 'Confirmed' && !(o.meetings || []).length);
  const held = [], failed = [];
  const sectionMins = (o, day) => allMeetings(state, term).filter(m => sectionKey(m.o) === sectionKey(o) && m.day === day).reduce((a, m) => a + m.end - m.start, 0);
  for (const o of todo) {
    const p = providerOf(state, o.code) || {}; const mins = Math.round((+o.hours || +p.hours || 3) * 60);
    const days = /sat/i.test(p.days || '') ? [5] : [0, 1, 2, 3, 4];
    let best = null, bestScore = Infinity;
    for (const day of days) for (let start = R.first; start + mins <= endDay; start += R.step) {
      const m = { kind: 'lec', day, start, end: start + mins, room: '' };
      if (R.keepFree && start < R.keepFree.end && R.keepFree.start < m.end) continue;
      if (checkMeeting(state, o, m).some(x => x.level === 'error')) continue;
      const score = sectionMins(o, day) / 30 + (start - R.first) / 120;
      if (score < bestScore) { bestScore = score; best = m; }
    }
    if (best) { o.meetings = [best]; o.status = 'Offered'; held.push(o); } else failed.push(o);
  }
  return { held, failed };
}
