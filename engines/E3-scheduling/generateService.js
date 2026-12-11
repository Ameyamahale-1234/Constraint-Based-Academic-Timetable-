/**
 * Timetable generation shared by the server routes: data -> 2-3 ranked, audited timetable options
 * in the shape the web app shows (names filled in, college layout, audit summary).
 */
const { readWorkbook, applyDivisionCount, UserError } = require('../E1-academic-data/excelImport');
const { generateTimetableOptions } = require('./resourceScheduler');
const { getCollegeSlots, DEFAULT_CONFIG } = require('./collegeTimeConfig');
const { e1ToRaw } = require('../E1-academic-data/e1Adapter');

/** The college's period layout, used by the printable timetable sheet. */
function collegeLayout(timeConfig) {
  const slots = getCollegeSlots(timeConfig || {});
  const days = [...new Set(slots.map(s => s.day))];
  const periods = [...new Map(slots.map(s => [`${s.start}-${s.end}`, { start: s.start, end: s.end }])).values()]
    .sort((a, b) => a.start.localeCompare(b.start));
  const periodsByDay = Object.fromEntries(days.map(d => [d, slots.filter(s => s.day === d).map(s => `${s.start}-${s.end}`)]));
  return { days, periods, periodsByDay, lunch: timeConfig && timeConfig.lunch !== undefined ? timeConfig.lunch : DEFAULT_CONFIG.lunch };
}
function decodeWorkbook(fileBase64) {
  if (!fileBase64) throw new UserError('Please choose an Excel file.');
  return readWorkbook(Buffer.from(String(fileBase64).replace(/^data:.*?;base64,/, ''), 'base64'));
}

function generate(body) {
  const { fileBase64, divisions, collegeName, timeLimitSeconds } = body || {};
  const limit = Math.min(Math.max(Number(timeLimitSeconds) || 60, 5), 300);
  let raw, found = null, scheduled, notes = [], options = {};
  if (body && body.data) {
    // Generate from the data entered / imported on the E1 pages.
    ({ raw, options } = e1ToRaw(body.data));
    raw.department = [];
    scheduled = raw.divisions.map(d => ({ id: d.division_id, name: d.division_name, semester: d.semester }));
  } else {
    ({ raw, found } = decodeWorkbook(fileBase64));
    ({ divisions: scheduled, notes } = applyDivisionCount(raw, divisions));
  }

  const count = Math.min(Math.max(Number(body?.solutionCount) || 3, 1), 5);
  // Several different conflict-free timetables, ranked by quality (lowest score first).
  const result = generateTimetableOptions(raw, { ...options, timeLimitMs: limit * 1000, solutionCount: count });

  const facultyNames = Object.fromEntries(raw.faculty.map(f => [String(f.faculty_id ?? f.facultyId ?? f.id).trim(), f.faculty_name ?? f.name ?? String(f.faculty_id)]));
  const roomNames = Object.fromEntries(raw.rooms.map(r => [String(r.room_id ?? r.roomId ?? r.id).trim(), r.room_name ?? r.name ?? String(r.room_id)]));
  const withNames = rows => (rows || []).map(row => ({
    ...row,
    facultyNames: row.facultyIds.map(id => facultyNames[id] || id),
    roomName: roomNames[row.roomId] || row.roomId
  }));
  const timetableOptions = (result.solutions || []).map(s => ({
    id: s.id,
    rank: s.rank,
    recommended: s.recommended,
    score: s.score,
    breakdown: s.breakdown,
    measures: s.measures,
    auditPassed: s.auditPassed,
    differenceFromRecommended: s.differenceFromRecommended,
    timeMs: s.timeMs,
    timetable: withNames(s.timetable)
  }));
  return {
    options: timetableOptions,
    selection: result.selection || null,
    collegeName: collegeName || 'College',
    department: (raw.department[0] && (raw.department[0].dept_name || raw.department[0].department_name || raw.department[0].name)) || null,
    layout: collegeLayout(options.timeConfig),
    success: result.success,
    stage: result.stage,
    errors: result.errors || [],
    warnings: [...notes, ...(result.warnings || [])],
    sheetsUsed: found,
    divisions: scheduled,
    summary: {
      sessions: result.sessions?.length || 0,
      placed: result.assignments?.size || result.partialAssignments?.size || 0,
      courses: new Set((result.sessions || []).map(s => s.courseId)).size,
      faculty: raw.faculty.length,
      rooms: raw.rooms.length,
      timeMs: result.stats?.timeMs ?? null,
      greedyPlaced: result.stats?.greedyPlaced ?? null,
      backtracks: result.stats?.backtracks ?? null,
      auditPassed: result.validation?.valid ?? false
    },
    hardestSessions: result.diagnostics?.hardestSessions || [],
    audit: result.validation ? { conflicts: result.validation.conflicts, ruleViolations: result.validation.ruleViolations, totalErrors: result.validation.totalErrors } : null,
    timetable: withNames(result.timetable)
  };
}

module.exports = { generate, decodeWorkbook, collegeLayout };
