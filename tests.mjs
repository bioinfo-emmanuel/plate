// Self-check for the scheduling rules: node tests.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { incomingSubjects, holdIncoming, providerOf, toMin, parseDays, parseBlocks, sessionPlan, checkMeeting, generate, limits, status, loadOf, slotMap, placeConsultation, eligibility, suggestLoad, examTimetable, programHash } from './logic.js';

assert.equal(toMin('7:00 AM'), 420); assert.equal(toMin('12:00 PM'), 720); assert.equal(toMin('4:00 PM'), 960); assert.equal(toMin('1:30'), 810);
assert.deepEqual(parseDays('Mon to Thu'), [0, 1, 2, 3]); assert.deepEqual(parseDays('Tue and Thu'), [1, 3]); assert.deepEqual(parseDays('Mon, Wed'), [0, 2]);
assert.deepEqual(parseBlocks('Tue after 3:00 PM'), [{ day: 1, start: 900, end: 1440 }]);
assert.deepEqual(parseBlocks('Tue and Thu 8:00 to 11:00 AM'), [{ day: 1, start: 480, end: 660 }, { day: 3, start: 480, end: 660 }]);
assert.deepEqual(sessionPlan({ lec: 3, lab: 6 }).map(s => s.mins), [180, 180, 180]); // lecture of a lab subject: straight
assert.deepEqual(sessionPlan({ lec: 3, lab: 6 }, { lecSplit: true }).map(s => s.mins), [90, 90, 180, 180]);
assert.deepEqual(sessionPlan({ lec: 3, lab: 0 }).map(s => s.mins), [90, 90]); // lecture-only (STS): two sessions
assert.deepEqual(sessionPlan({ lec: 2, lab: 0 }).map(s => s.mins), [120]); // 2-hour lecture runs straight
assert.deepEqual(sessionPlan({ lec: 2, lab: 0 }, { lecSplit: true }).map(s => s.mins), [60, 60]); // split by hand
assert.deepEqual(sessionPlan({ lec: 3, lab: 0 }, { lecSplit: false }).map(s => s.mins), [180]); // joined by hand
assert.deepEqual(sessionPlan({ lec: 2, lab: 3 }).map(s => s.mins), [120, 180]);

const S = JSON.parse(readFileSync(new URL('./seed.json', import.meta.url)));
const T = S.term, lz = S.faculty.find(f => f.last === 'Lozano');
const lim = limits(S, lz);
assert.equal(lim.std, 12); // 21 standard minus 9 hrs deloading as Program Chair
assert.equal(status(12, lim), 'Full'); assert.equal(status(16, lim), 'Over cap');

S.sections.push({ id: 's1', term: T, program: 'BS Biology', year: '2', name: 'BIO 2A', students: 40 });
const a = { id: 'o1', term: T, code: 'EVOBIO225', kind: 'own', sectionId: 's1', label: 'BIO 2A', students: 40, facultyId: lz.id, meetings: [] };
const b = { id: 'o2', term: T, code: 'GENETICS225', kind: 'own', sectionId: 's1', label: 'BIO 2A', students: 40, facultyId: null, meetings: [] };
S.offerings.push(a, b);
a.meetings = [{ kind: 'lec', day: 0, start: 480, end: 570, room: 'CAS-101A' }];
// same section, same time -> clash; office hours Tue 8-11 -> unavailable; ends after 4 PM -> error
b.meetings = [];
assert.ok(checkMeeting(S, b, { kind: 'lec', day: 0, start: 510, end: 600, room: 'CAS-102' }).some(x => /same section/.test(x.text)));
assert.ok(checkMeeting(S, a, { kind: 'lec', day: 1, start: 540, end: 630, room: 'CAS-102' }).some(x => /unavailable/.test(x.text)));
assert.ok(checkMeeting(S, a, { kind: 'lec', day: 2, start: 900, end: 990, room: 'CAS-102' }).some(x => /Ends after/.test(x.text)));
assert.ok(checkMeeting(S, a, { kind: 'lec', day: 2, start: 660, end: 810, room: 'CAS-102' }).some(x => /lunch/.test(x.text) && x.level === 'warn'));

a.meetings = []; b.facultyId = lz.id;
const r = generate(S, T);
assert.equal(r.failed.length, 0);
for (const o of [a, b]) for (let i = 0; i < o.meetings.length; i++) { const m = o.meetings[i]; assert.ok(!checkMeeting(S, o, m, i).some(x => x.level === 'error'), o.code + ' session ' + i); assert.ok(!(m.start < 780 && m.end > 720), 'Generate kept 12 to 1 free'); }
assert.equal(loadOf(S, lz.id, T), 18);
// designated faculty (Lozano, Program Chair) are never placed in the science or chemistry lab
for (const o of [a, b]) for (const m of o.meetings) assert.ok(!['CAS-SCI LAB', 'CAS-CHEMLAB'].includes(m.room), o.code + ' put in ' + m.room);
assert.ok(checkMeeting(S, a, { kind: 'lab', day: 4, start: 420, end: 600, room: 'CAS-SCI LAB' }, 99).some(x => /far from the office/.test(x.text) && x.level === 'warn'));
// a straight lecture (subject with a lab) that fits nowhere is split, only then
S.subjects.push({ code: 'TST101', title: 'Test', lec: 3, lab: 3, units: 4, discipline: 'Biology', college: 'CAS' });
const tight = { id: 'tight', last: 'Tight', first: 'T', status: 'Permanent', quals: [], unavailable: 'Mon 8:30 AM to 6:00 PM; Wed 8:30 AM to 6:00 PM; Fri 10:00 AM to 6:00 PM; Tue, Thu, Sat 7:00 AM to 6:00 PM', active: 'Yes' };
S.faculty.push(tight);
const tst = { id: 'o9', term: T, code: 'TST101', kind: 'own', sectionId: 's9', label: 'BIO 9A', students: 30, facultyId: 'tight', meetings: [] };
S.offerings.push(tst);
const r2 = generate(S, T);
assert.ok(r2.split.includes(tst) && tst.lecSplit && tst.meetings.filter(m => m.kind === 'lec').length === 2, 'split only to fit');
S.offerings.splice(S.offerings.indexOf(tst), 1); S.faculty.pop(); S.subjects.pop();
// incoming classes: our sections' subjects that other units teach get held slots that fit the section's week
S.providers = [{ prefixes: 'NSTP', unit: 'NSTP Office', hours: 3, days: 'Saturday' }, { prefixes: 'PE', unit: 'COE', hours: 2, days: 'Weekdays' }, { prefixes: 'ETHICS', unit: 'CSSP', hours: 3, days: 'Weekdays' }, { prefixes: 'DALFIL', unit: 'CAS Language', hours: 3, days: 'Weekdays' }];
const inc2 = incomingSubjects(S, S.sections[0], 'BIO 2A' && '2nd');
assert.deepEqual(inc2.sort(), ['DALFIL123', 'ETHICS323', 'PE4']);
const ins = inc2.map((code, k) => ({ id: 'in' + k, term: T, kind: 'in', sectionId: 's1', code, label: 'BIO 2A', facultyId: null, meetings: [], status: 'Waiting', hours: providerOf(S, code).hours, provider: providerOf(S, code).unit }));
S.offerings.push(...ins);
const yr1 = { id: 's2', term: T, program: 'BS Biology', year: '1', name: 'BIO 1A', students: 40 }; S.sections.push(yr1);
const nstp = { id: 'inN', term: T, kind: 'in', sectionId: 's2', code: 'NSTP2', label: 'BIO 1A', facultyId: null, meetings: [], status: 'Waiting', hours: 3, provider: 'NSTP Office' }; S.offerings.push(nstp);
const hi = holdIncoming(S, T);
assert.ok(hi.failed.every(o => /^PE/.test(o.code)), 'only PE may wait (it needs a morning, which Generate reserves first)');
assert.equal(nstp.meetings[0].day, 5, 'NSTP on Saturday');
{ const pe = ins.find(o => o.code === 'PE4'); if (pe.meetings.length) assert.equal(pe.meetings[0].end - pe.meetings[0].start, 120); }
const lunchOk = list => [[720, 780], [780, 840]].some(([p, q]) => !list.some(x => x.start < q && p < x.end));
for (const o of ins.filter(x => x.meetings.length)) { const m = o.meetings[0]; assert.equal(o.status, 'Offered'); assert.ok(lunchOk([a, b].concat(ins).flatMap(x => x.meetings).filter(x => x.day === m.day)), 'students keep a lunch hour'); for (const x of [a, b].concat(ins)) for (const y of x.meetings) if (y !== m) assert.ok(!(y.day === m.day && y.start < m.end && m.start < y.end), o.code + ' overlaps ' + x.code); }
S.offerings = S.offerings.filter(o => o.kind !== 'in'); S.sections.pop();
// slot map: the times a's own lecture already uses are blocked for b (same section)
const map = slotMap(S, b, 90, 'lec');
const m0 = a.meetings[0];
assert.equal(map.find(x => x.day === m0.day && x.start === m0.start).level, 'error');
assert.ok(map.some(x => x.level === 'ok'));
// consultation: 3 hours placed, never on top of a class
const h0 = programHash(S, lz.id, T);
assert.deepEqual(placeConsultation(S, T), []);
const cs = S.consult.filter(c => c.facultyId === lz.id);
assert.equal(cs.reduce((x, c) => x + c.end - c.start, 0), 540); // consultation, research and extension, 3 hrs each (Lozano is temporary)
for (const c of cs) { assert.ok(lunchOk(cs.filter(d => d.day === c.day).concat([a, b].flatMap(o => o.meetings).filter(m => m.day === c.day))), 'lunch hour kept'); assert.ok(c.end <= 960, 'block after 4 PM'); for (const d of cs) if (c !== d) assert.ok(!(c.day === d.day && c.start < d.end && d.start < c.end), 'blocks overlap'); }
for (const c of cs) for (const o of [a, b]) for (const m of o.meetings) assert.ok(!(m.day === c.day && m.start < c.end && c.start < m.end));
assert.notEqual(programHash(S, lz.id, T), h0);
// advising: GENETICS225 needs BOTANY105 and ZOOLOGY105
S.records = [{ studentId: 'st1', code: 'BOTANY105', result: 'Passed' }];
const st = { id: 'st1', program: 'BS Biology', curYear: '2018' };
const g = eligibility(S, st, T).find(e => e.code === 'GENETICS225');
assert.deepEqual(g.missing, ['ZOOLOGY105']);
S.records.push({ studentId: 'st1', code: 'ZOOLOGY105', result: 'Passed' });
const sl = suggestLoad(S, st, T);
assert.ok(eligibility(S, st, T).find(e => e.code === 'GENETICS225').ok);
assert.ok(sl.units <= sl.max && sl.picked.length > 0);
for (const p of sl.picked) for (const q of sl.picked) if (p !== q && p.o && q.o) for (const x of p.o.meetings) for (const y of q.o.meetings) assert.ok(!(x.day === y.day && x.start < y.end && y.start < x.end));
// exams: no section sits two exams at once
const ex = examTimetable(S, T, { days: 2, hours: '7:00 AM to 5:00 PM', lecMin: 60, labMin: 90 });
assert.equal(ex.failed.length, 0);
for (const x of ex.slots) for (const y of ex.slots) if (x !== y && x.section === y.section && x.day === y.day) assert.ok(x.end <= y.start || y.end <= x.start);
// section ranges
import('./logic.js').then(({ expandSections }) => {
  assert.deepEqual(expandSections('BSA 1A-1C, BSBA 1A-1B').join('|'), 'BSA 1A|BSA 1B|BSA 1C|BSBA 1A|BSBA 1B');
  assert.equal(expandSections('1A-1P').length, 16);
  assert.deepEqual(expandSections('BSIT 1-3'), ['BSIT 1', 'BSIT 2', 'BSIT 3']);
  assert.deepEqual(expandSections('BSA x2, BSBA ×1'), ['BSA 1', 'BSA 2', 'BSBA 1']);
  assert.deepEqual(expandSections('CBS 1F\nCBS 1G'), ['CBS 1F', 'CBS 1G']);
  console.log('All checks passed');
});
