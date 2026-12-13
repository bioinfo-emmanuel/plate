// Self-check for the scheduling rules: node tests.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { toMin, parseDays, parseBlocks, sessionPlan, checkMeeting, generate, limits, status, loadOf } from './logic.js';

assert.equal(toMin('7:00 AM'), 420); assert.equal(toMin('12:00 PM'), 720); assert.equal(toMin('4:00 PM'), 960); assert.equal(toMin('1:30'), 810);
assert.deepEqual(parseDays('Mon to Thu'), [0, 1, 2, 3]); assert.deepEqual(parseDays('Tue and Thu'), [1, 3]); assert.deepEqual(parseDays('Mon, Wed'), [0, 2]);
assert.deepEqual(parseBlocks('Tue after 3:00 PM'), [{ day: 1, start: 900, end: 1440 }]);
assert.deepEqual(parseBlocks('Tue and Thu 8:00 to 11:00 AM'), [{ day: 1, start: 480, end: 660 }, { day: 3, start: 480, end: 660 }]);
assert.deepEqual(sessionPlan({ lec: 3, lab: 6 }).map(s => s.mins), [90, 90, 180, 180]);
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
assert.ok(checkMeeting(S, a, { kind: 'lec', day: 2, start: 660, end: 810, room: 'CAS-102' }).some(x => /lunch/.test(x.text)));

a.meetings = []; b.facultyId = lz.id;
const r = generate(S, T);
assert.equal(r.failed.length, 0);
for (const o of [a, b]) for (let i = 0; i < o.meetings.length; i++) assert.ok(!checkMeeting(S, o, o.meetings[i], i).some(x => x.level === 'error'), o.code + ' session ' + i);
assert.equal(loadOf(S, lz.id, T), 18);
console.log('All checks passed');
