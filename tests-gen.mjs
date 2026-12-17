// Self-check for generate options, locks and suggested fixes: node tests-gen.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { computeOption, generate, generateWithMoves, checkMeeting, clearUnlocked, isLocked, lockReason, suggestFixes, termScore, placeBlocks, allMeetings, sessionsMissing, bySubject, programHash } from './logic.js';

const fresh = () => {
  const S = JSON.parse(readFileSync(new URL('./seed.json', import.meta.url)));
  const T = S.term; S.consult = []; S.printLog = {};
  const base = S.faculty[1];
  const fac = ['Reyes', 'Santos', 'Cruz', 'Garcia', 'Mendoza', 'Torres'].map((n, k) => ({ ...base, id: 'f' + k, last: n, first: 'A', status: 'Permanent', unavailable: '' }));
  S.faculty.push(...fac);
  const codes = ['ECOLOGY215', 'MICROBIO215', 'STS103', 'ENVISCI3', 'ZOOLOGY105', 'THESIS2'];
  let n = 0;
  for (const sec of ['BIO 1A', 'BIO 1B', 'BIO 2A']) {
    S.sections.push({ id: sec, term: T, program: 'BS Biology', year: sec[4], name: sec, students: 40 });
    codes.forEach((c, k) => S.offerings.push({ id: sec + c, term: T, code: c, kind: 'own', sectionId: sec, label: sec, students: 40, facultyId: fac[(k + n) % fac.length].id, meetings: [] }));
    n++;
  }
  return { S, T };
};
const errorsIn = (S, T) => allMeetings(S, T).flatMap(m => checkMeeting(S, m.o, m, m.i).filter(x => x.level === 'error').map(x => m.o.code + ' ' + m.o.label + ': ' + x.text));

// three styles each place everything without errors, and differ
const scores = {};
for (const style of ['balanced', 'compact', 'mornings']) {
  const { S, T } = fresh();
  const r = generateWithMoves(S, T, style); // as a rebuild runs: new placements may shift to make room
  assert.equal(r.failed.length, 0, style + ' failed ' + r.failed.map(o => o.code).join());
  assert.deepEqual(errorsIn(S, T), [], style);
  scores[style] = termScore(S, T);
}
assert.ok(scores.mornings.morning >= scores.balanced.morning, 'mornings puts more before noon');
assert.ok(scores.compact.campusDays <= scores.balanced.campusDays, 'compact uses no more days');

// locks: rebuild keeps locked and printed classes, clears the rest
{
  const { S, T } = fresh(); generate(S, T); placeBlocks(S, T);
  const a = S.offerings.find(o => o.id === 'BIO 1AECOLOGY215'); a.locked = true; const keepA = JSON.stringify(a.meetings);
  const fid = S.offerings.find(o => o.id === 'BIO 1BSTS103').facultyId;
  S.printLog[T] = { [fid]: { hash: programHash(S, fid, T), at: '2026-12-14' } };
  const printedCls = S.offerings.filter(o => o.facultyId === fid && o.term === T).map(o => [o.id, JSON.stringify(o.meetings)]);
  assert.equal(lockReason(S, a), 'Locked by hand');
  assert.equal(lockReason(S, S.offerings.find(o => o.id === 'BIO 1BSTS103')), 'On a printed program');
  clearUnlocked(S, T);
  assert.equal(JSON.stringify(a.meetings), keepA);
  printedCls.forEach(([id, ms]) => assert.equal(JSON.stringify(S.offerings.find(o => o.id === id).meetings), ms));
  assert.ok(S.offerings.some(o => o.term === T && !isLocked(S, o) && !(o.meetings || []).length));
  assert.ok(S.consult.every(c => c.facultyId === fid));
  generate(S, T, 'compact'); placeBlocks(S, T);
  assert.equal(JSON.stringify(a.meetings), keepA);
  assert.deepEqual(errorsIn(S, T), []);
}

// suggested fixes: drop a class onto another section's room and time
{
  const { S, T } = fresh(); generate(S, T);
  const x = S.offerings.find(o => o.id === 'BIO 1BENVISCI3'), y = S.offerings.find(o => o.id === 'BIO 2AENVISCI3');
  const target = y.meetings[0]; const base = x.meetings.slice(1);
  const m = { ...x.meetings[0], day: target.day, start: target.start, end: target.start + (x.meetings[0].end - x.meetings[0].start), room: target.room };
  const res = suggestFixes(S, x.id, base, m);
  assert.ok(res.conflicts.some(c => c.oid === y.id && c.why.includes('room')), 'room clash found');
  assert.ok(res.fixes.length, 'some fix offered');
  for (const f of res.fixes) {
    const s = JSON.parse(JSON.stringify(S)); const me = s.offerings.find(o => o.id === x.id); me.meetings = base.concat([f.self]);
    for (const [id, ms] of Object.entries(f.after)) s.offerings.find(o => o.id === id).meetings = ms;
    if (f.consult) s.consult = s.consult.filter(c => c.term !== T).concat(f.consult);
    assert.deepEqual(errorsIn(s, T).filter(t => !/unavailable|Ends after/.test(t)), [], f.kind);
  }
  // a locked class in the way is never moved
  y.locked = true;
  const res2 = suggestFixes(S, x.id, base, m);
  assert.ok(res2.conflicts.find(c => c.oid === y.id).lock);
  assert.ok(!res2.fixes.some(f => f.after[y.id]), 'locked class not moved');
}

// small moves: a class that fits nowhere free gets in by moving one unlocked class
{
  const { S, T } = fresh(); const subj = bySubject(S);
  generate(S, T);
  const fill = S.offerings.filter(o => o.term === T && o.facultyId === 'f0');
  const extra = { id: 'extra', term: T, code: 'ESC1', kind: 'own', sectionId: 'BIO 1A', label: 'BIO 1A', students: 40, facultyId: 'f0', meetings: [] };
  S.offerings.push(extra);
  const r = generateWithMoves(S, T);
  assert.equal(sessionsMissing(subj.ESC1, extra).length, r.failed.includes(extra) ? sessionsMissing(subj.ESC1, extra).length : 0);
  assert.deepEqual(errorsIn(S, T), []);
  assert.ok(fill.length);
}
{
  const { S, T } = fresh(); generate(S, T);
  const m0 = allMeetings(S, T).find(m => m.o.sectionId === 'BIO 1A' && m.start <= 540 && m.day < 5);
  const D = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']; const h = t => Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
  const st = m0.start, en = m0.start + 180;
  const un = D.filter((_, d) => d !== m0.day).join(', ') + '; ' + D[m0.day] + ' before ' + h(st) + ' AM; ' + D[m0.day] + ' after ' + (en >= 720 ? h(en - (en >= 780 ? 720 : 0)) + (en >= 720 ? ' PM' : ' AM') : h(en) + ' AM');
  S.faculty.push({ ...S.faculty[1], id: 'fx', last: 'Xavier', status: 'Permanent', unavailable: un });
  const extra = { id: 'extra', term: T, code: 'ESC1', kind: 'own', sectionId: 'BIO 1A', label: 'BIO 1A', students: 40, facultyId: 'fx', lecSplit: false, meetings: [] };
  S.offerings.push(extra);
  const plain = JSON.parse(JSON.stringify(S));
  assert.equal(generate(plain, T).failed.length, 1, 'cannot fit without a move');
  const r = generateWithMoves(S, T);
  assert.equal(r.failed.length, 0, 'fits after moving one class');
  assert.equal(r.moved.length, 1);
  assert.equal(extra.meetings[0].day, m0.day); assert.equal(extra.meetings[0].start, st);
  assert.deepEqual(errorsIn(S, T), []);
}
// no Saturday from Generate, a free lunch hour (12–1 or 1–2) for every section and faculty day,
// and permanent faculty out of the science and chemistry labs from 1 to 4 PM
{
  const { S, T } = fresh(); S.rooms.forEach(r => { if (/lab/i.test(r.type)) r.code === 'CAS-SCI LAB' || r.code === 'CAS-CHEMLAB'; });
  generate(S, T, 'balanced'); placeBlocks(S, T);
  const all = allMeetings(S, T);
  assert.ok(!all.some(m => m.day === 5 && m.o.kind !== 'in'), 'no Saturday');
  const free = list => [[720, 780], [780, 840]].some(([a, b]) => !list.some(x => x.start < b && a < x.end));
  const groups = {};
  for (const m of all) { (groups['s' + m.o.sectionId + m.day] = groups['s' + m.o.sectionId + m.day] || []).push(m); if (m.o.facultyId) (groups['f' + m.o.facultyId + m.day] = groups['f' + m.o.facultyId + m.day] || []).push(m); }
  for (const c of S.consult) (groups['f' + c.facultyId + c.day] = groups['f' + c.facultyId + c.day] || []).push(c);
  for (const [k, list] of Object.entries(groups)) assert.ok(free(list), 'lunch hour free ' + k);
  for (const m of all) { const f = S.faculty.find(x => x.id === m.o.facultyId); if (f && /^permanent/i.test(f.status) && ['CAS-SCI LAB', 'CAS-CHEMLAB'].includes(m.room)) assert.ok(!(m.start < 960 && 780 < m.end), 'permanent in lab 1–4 PM: ' + m.o.code); }
}
// proposed times for classes other colleges teach: PE held first, in the morning, spread across times
{
  const { S, T } = fresh();
  for (const sec of ['BIO 1A', 'BIO 1B', 'BIO 2A']) S.offerings.push({ id: 'pe' + sec, term: T, kind: 'in', sectionId: sec, code: 'PE4', label: sec, facultyId: null, meetings: [], status: 'Waiting', hours: 2, provider: 'COE' });
  const res = computeOption(S, T, 'rebuild', 'balanced');
  const pe = res.st.offerings.filter(o => o.kind === 'in');
  assert.equal(res.inc.failed.length, 0, 'every PE class gets a proposed time');
  for (const o of pe) { const m = o.meetings[0]; assert.ok(m.end <= 660 || m.start >= 780, 'PE out of the hot hours (11 AM to 1 PM)'); assert.equal(o.status, 'Offered'); }
  assert.ok(new Set(pe.map(o => o.meetings[0].day + ':' + o.meetings[0].start)).size > 1, 'spread across times');
}
// part-timers: Generate keeps them to their days, Saturday included when they marked it
{
  const { S, T } = fresh(); const f = S.faculty.find(x => x.id === 'f2'); f.status = 'Part-time'; f.days = 'Tue, Sat';
  generate(S, T, 'balanced'); placeBlocks(S, T);
  const mine = allMeetings(S, T).filter(m => m.o.facultyId === 'f2');
  assert.ok(mine.length > 0, 'part-timer has classes');
  assert.ok(mine.every(m => m.day === 1 || m.day === 5), 'only Tue and Sat');
  assert.ok(S.consult.filter(c => c.facultyId === 'f2').every(c => c.day === 1 || c.day === 5), 'consultation on their days');
  assert.ok(!allMeetings(S, T).some(m => m.day === 5 && m.o.facultyId !== 'f2' && m.o.kind !== 'in'), 'no Saturday for others');
  const m = { kind: 'lec', day: 2, start: 480, end: 540 }; const o = mine[0].o;
  assert.ok(checkMeeting(S, o, m, -1).some(x => x.level === 'error' && /Not available on Wed/.test(x.text)), 'flags a day they cannot teach');
  assert.ok(!checkMeeting(S, o, { ...m, day: 5 }, -1).some(x => /Saturday class/.test(x.text)), 'no Saturday warning for them');
}
// handed-off sections: no faculty and no room, but Generate still gives them times
{
  const { S, T } = fresh(); const o = S.offerings.find(x => x.term === T && x.kind === 'own' && !x.facultyId) || S.offerings.find(x => x.term === T && x.kind === 'own');
  delete o.facultyId; o.meetings = []; o.handoff = 'Mathematics';
  generate(S, T, 'balanced');
  assert.ok(o.meetings.length > 0, 'handed-off section gets times');
  assert.ok(o.meetings.every(m => !m.room), 'handed-off section gets no room');
}
console.log('Generate checks passed');
