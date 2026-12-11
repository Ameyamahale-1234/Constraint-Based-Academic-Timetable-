const assert = require('node:assert/strict');
const { generateTimetableOptions, generateTimetableFromData } = require('../resourceScheduler');
const { scoreTimetable, differenceBetween } = require('../solutionScorer');
const example = require('../fixtures/academic_input_example.json');

const copy = x => JSON.parse(JSON.stringify(x));

// 1. Several feasible alternatives, ranked by score, the best one recommended.
const r = generateTimetableOptions(copy(example), { solutionCount: 3 });
assert.equal(r.success, true, 'generation succeeds');
assert.equal(r.solutions.length, 3, 'three alternatives are produced');
for (const s of r.solutions) assert.equal(s.auditPassed, true, `${s.id} passes the independent audit`);
for (let k = 1; k < r.solutions.length; k++) assert.ok(r.solutions[k - 1].score <= r.solutions[k].score, 'alternatives are ranked by score');
assert.equal(r.solutions.filter(s => s.recommended).length, 1, 'exactly one recommended timetable');
assert.equal(r.solutions[0].recommended, true, 'the lowest score is recommended');
assert.deepEqual(r.timetable, r.solutions[0].timetable, 'the returned timetable is the recommended one');
assert.equal(r.selection.chosen, r.solutions[0].id);

// 2. Alternatives really differ from each other.
for (let a = 0; a < r.solutions.length; a++) for (let b = a + 1; b < r.solutions.length; b++) {
  assert.ok(differenceBetween(r.solutions[a].assignments, r.solutions[b].assignments) >= 0.1, 'alternatives differ by at least 10% of classes');
}

// 3. Same input, same result (deterministic seeds).
const again = generateTimetableOptions(copy(example), { solutionCount: 3 });
assert.deepEqual(again.solutions.map(s => s.score), r.solutions.map(s => s.score), 'results are reproducible');

// 4. Impossible data fails exactly like the single-timetable path.
const impossible = copy(example);
impossible.rooms = impossible.rooms.filter(x => !/lab/i.test(String(x.room_type)));
const single = generateTimetableFromData(copy(impossible));
const multi = generateTimetableOptions(copy(impossible));
assert.equal(multi.success, false);
assert.equal(multi.stage, single.stage, 'same failure stage');
assert.equal(multi.solutions, undefined, 'no alternatives when no timetable exists');

// 5. The objective function counts what it says.
const periods = ['08:00', '09:00', '10:00', '11:00'].map((t, k) => ({ day: 'MON', startMinutes: 480 + 60 * k, endMinutes: 540 + 60 * k }));
const sessions = [
  { id: 'a', courseId: 1, divisionId: 'D', groupTokens: ['D::*'], distinctDayGroup: 'g1' },
  { id: 'b', courseId: 2, divisionId: 'D', groupTokens: ['D::*'], distinctDayGroup: 'g2' }
];
const gap = new Map([['a', { day: 'MON', start: '08:00', end: '09:00', facultyIds: ['T'] }], ['b', { day: 'MON', start: '11:00', end: '12:00', facultyIds: ['T'] }]]);
const packed = new Map([['a', { day: 'MON', start: '08:00', end: '09:00', facultyIds: ['T'] }], ['b', { day: 'MON', start: '09:00', end: '10:00', facultyIds: ['T'] }]]);
assert.equal(scoreTimetable(sessions, gap, periods).measures.studentIdlePeriods, 2, 'two free periods between 08-09 and 11-12');
assert.equal(scoreTimetable(sessions, packed, periods).measures.studentIdlePeriods, 0, 'back-to-back classes have no free periods');
assert.ok(scoreTimetable(sessions, packed, periods).score < scoreTimetable(sessions, gap, periods).score, 'a timetable without gaps scores better');

console.log('multiSolution tests passed');
