// Runs E3 in a worker thread so the server stays responsive during a long search.
const { parentPort, workerData } = require('node:worker_threads');
const { generateTimetableOptions } = require('../../engines/E3-scheduling/resourceScheduler');

const { raw, options } = workerData;
const r = generateTimetableOptions(raw, options);
parentPort.postMessage({
  success: r.success,
  stage: r.stage,
  errors: (r.errors || []).map(String),
  warnings: (r.warnings || []).map(String),
  selection: r.selection || null,
  stats: r.stats || null,
  hardestSessions: r.diagnostics?.hardestSessions || [],
  sessionCount: r.sessions?.length || 0,
  solutions: (r.solutions || []).map(s => ({
    label: s.id, rank: s.rank, score: s.score, breakdown: s.breakdown, recommended: s.recommended,
    auditPassed: s.auditPassed, differenceFromRecommended: s.differenceFromRecommended, timetable: s.timetable
  }))
});
