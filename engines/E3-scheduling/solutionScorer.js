/**
 * ClassSync E3 - timetable quality score (objective function).
 *
 * Every timetable E3 returns is already feasible (no clashes, all rules met).
 * This module measures how GOOD a feasible timetable is, so several feasible
 * timetables can be compared and the best one chosen.
 *
 * Score = sum(weight x measure). Lower is better; 0 would be a perfect timetable.
 *
 *   studentIdlePeriods   free class periods inside a division's/batch's day (between its first and last class)
 *   teacherIdlePeriods   free class periods inside a teacher's day
 *   dailyImbalance       how unevenly each division's/batch's hours are spread over the week (std. deviation, hours)
 *   sameTimeRepeats      a course meeting at the same time of day on different days (pairs)
 *   lastPeriodClasses    student classes placed in the last period of the day
 *   teacherHeavyDays     teaching hours above 4 h in a single day, summed over teachers and days
 */
const { timeToMinutes } = require('./collegeTimeConfig');

const DEFAULT_WEIGHTS = Object.freeze({
  studentIdlePeriods: 10,
  teacherIdlePeriods: 4,
  dailyImbalance: 6,
  sameTimeRepeats: 8,
  lastPeriodClasses: 2,
  teacherHeavyDays: 5
});

const LABELS = Object.freeze({
  studentIdlePeriods: 'Free periods in students\' day',
  teacherIdlePeriods: 'Free periods in teachers\' day',
  dailyImbalance: 'Uneven daily load (hours)',
  sameTimeRepeats: 'Course at the same time on different days',
  lastPeriodClasses: 'Classes in the last period',
  teacherHeavyDays: 'Teacher hours above 4 h/day'
});

const HEAVY_DAY_MINUTES = 240;
const round = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d;
const mins = v => (Number.isFinite(v) ? v : timeToMinutes(String(v).slice(0, 5)));

/**
 * @param {Array} sessions     sessions from sessionGenerator (with groupTokens, distinctDayGroup, isLab)
 * @param {Map} assignments    sessionId -> { day, start, end, facultyIds }
 * @param {Array} periods      the college's class periods [{ day, startMinutes, endMinutes }]
 * @param {object} weights     optional weight overrides
 */
function scoreTimetable(sessions, assignments, periods, weights = {}) {
  const W = { ...DEFAULT_WEIGHTS, ...weights };
  const periodsByDay = new Map();
  for (const p of periods) {
    if (!periodsByDay.has(p.day)) periodsByDay.set(p.day, []);
    periodsByDay.get(p.day).push(p);
  }
  for (const list of periodsByDay.values()) list.sort((a, b) => a.startMinutes - b.startMinutes);
  const workingDays = [...periodsByDay.keys()];

  // Build the classes of every student group and every teacher.
  const placed = sessions.filter(s => assignments.has(s.id)).map(s => {
    const a = assignments.get(s.id);
    return { s, day: a.day, start: mins(a.start), end: mins(a.end), faculty: a.facultyIds || [a.facultyId] };
  });
  // Student groups: batch tokens when a division has batches, otherwise the whole division.
  const tokensOfDivision = new Map();
  for (const x of placed) {
    const tokens = x.s.groupTokens || [`${x.s.divisionId}::*`];
    for (const t of tokens) {
      const div = String(t).split('::')[0];
      if (!tokensOfDivision.has(div)) tokensOfDivision.set(div, new Set());
      tokensOfDivision.get(div).add(t);
    }
  }
  const studentGroups = new Map();
  for (const x of placed) {
    for (const t of x.s.groupTokens || [`${x.s.divisionId}::*`]) {
      const div = String(t).split('::')[0];
      const hasBatches = [...tokensOfDivision.get(div)].some(k => !String(k).endsWith('::*'));
      if (hasBatches && String(t).endsWith('::*')) continue;
      if (!studentGroups.has(t)) studentGroups.set(t, []);
      studentGroups.get(t).push(x);
    }
  }
  const teacherGroups = new Map();
  for (const x of placed) for (const f of x.faculty) {
    if (!teacherGroups.has(f)) teacherGroups.set(f, []);
    teacherGroups.get(f).push(x);
  }

  // Free class periods between the first and last class of a day.
  const idlePeriods = classes => {
    let idle = 0;
    const byDay = new Map();
    for (const c of classes) { if (!byDay.has(c.day)) byDay.set(c.day, []); byDay.get(c.day).push(c); }
    for (const [day, list] of byDay) {
      const first = Math.min(...list.map(c => c.start)), last = Math.max(...list.map(c => c.end));
      for (const p of periodsByDay.get(day) || []) {
        if (p.startMinutes < first || p.endMinutes > last) continue;
        if (!list.some(c => c.start < p.endMinutes && p.startMinutes < c.end)) idle++;
      }
    }
    return idle;
  };

  let studentIdlePeriods = 0, dailyImbalance = 0, lastPeriodClasses = 0;
  for (const classes of studentGroups.values()) {
    studentIdlePeriods += idlePeriods(classes);
    const hours = workingDays.map(d => classes.filter(c => c.day === d).reduce((sum, c) => sum + (c.end - c.start) / 60, 0));
    const mean = hours.reduce((a, b) => a + b, 0) / (hours.length || 1);
    dailyImbalance += Math.sqrt(hours.reduce((sum, h) => sum + (h - mean) ** 2, 0) / (hours.length || 1));
    for (const c of classes) {
      const dayPeriods = periodsByDay.get(c.day) || [];
      const lastStart = dayPeriods.length ? dayPeriods[dayPeriods.length - 1].startMinutes : Infinity;
      if (dayPeriods.length > 4 && c.end > lastStart) lastPeriodClasses++;
    }
  }

  let teacherIdlePeriods = 0, teacherHeavyDays = 0;
  for (const classes of teacherGroups.values()) {
    teacherIdlePeriods += idlePeriods(classes);
    for (const d of workingDays) {
      const m = classes.filter(c => c.day === d).reduce((sum, c) => sum + (c.end - c.start), 0);
      if (m > HEAVY_DAY_MINUTES) teacherHeavyDays += (m - HEAVY_DAY_MINUTES) / 60;
    }
  }

  // Same course, same division: classes on different days at the same start time.
  let sameTimeRepeats = 0;
  const byCourseGroup = new Map();
  for (const x of placed) {
    if (x.s.isLab || !x.s.distinctDayGroup) continue;
    if (!byCourseGroup.has(x.s.distinctDayGroup)) byCourseGroup.set(x.s.distinctDayGroup, []);
    byCourseGroup.get(x.s.distinctDayGroup).push(x.start);
  }
  for (const starts of byCourseGroup.values()) {
    const counts = new Map();
    for (const s of starts) counts.set(s, (counts.get(s) || 0) + 1);
    for (const k of counts.values()) sameTimeRepeats += (k * (k - 1)) / 2;
  }

  const measures = { studentIdlePeriods, teacherIdlePeriods, dailyImbalance: round(dailyImbalance), sameTimeRepeats, lastPeriodClasses, teacherHeavyDays: round(teacherHeavyDays) };
  const breakdown = Object.entries(measures).map(([key, value]) => ({ key, label: LABELS[key], value, weight: W[key], penalty: round(value * W[key]) }));
  return { score: round(breakdown.reduce((sum, b) => sum + b.penalty, 0)), breakdown, measures };
}

/** Share of sessions (0..1) placed at a different day/time in timetable b than in a. */
function differenceBetween(a, b) {
  let total = 0, moved = 0;
  for (const [id, x] of a) {
    const y = b.get(id);
    if (!y) continue;
    total++;
    if (x.day !== y.day || x.start !== y.start) moved++;
  }
  return total ? moved / total : 0;
}

module.exports = { scoreTimetable, differenceBetween, DEFAULT_WEIGHTS, LABELS };
