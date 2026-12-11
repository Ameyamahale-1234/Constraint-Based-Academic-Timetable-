/**
 * E4 · Timetable Review & Visualization: server-side functions of the engine.
 * Display logic shared with the web app is in client/ (sheetModel, workflow, myView).
 */
const { collegeLayout } = require('../E3-scheduling/generateService');

/** Rows of one option for one division, teacher or room (same rules as the timetable page). */
function rowsFor(option, view, value) {
  const rows = option?.timetable || [];
  if (view === 'division') return rows.filter(r => String(r.divisionId) === String(value));
  if (view === 'faculty') return rows.filter(r => r.facultyIds.includes(value));
  return rows.filter(r => r.roomId === value);
}

/** Short comparison of the options of one run, best first. */
function compareOptions(result) {
  return (result?.options || []).map(o => ({
    id: o.id, recommended: o.recommended, score: o.score, auditPassed: o.auditPassed,
    differenceFromRecommended: o.differenceFromRecommended,
    measures: Object.fromEntries((o.breakdown || []).map(b => [b.key, b.value])),
  }));
}

// Database functions are loaded on first use.
const pub = () => require('./publication');

module.exports = {
  collegeLayout, rowsFor, compareOptions,
  workspace: (...a) => pub().workspace(...a),
  publish: (...a) => pub().publish(...a),
  unpublish: (...a) => pub().unpublish(...a),
};
