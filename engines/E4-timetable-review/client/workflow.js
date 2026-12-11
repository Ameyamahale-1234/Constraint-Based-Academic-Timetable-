// Workflow: add academic data -> check data -> generate 2-3 timetable options -> coordinator reviews and
// approves one -> faculty and students see the approved timetable.
export const STEPS = ['Add academic data', 'Check data', 'Generate options', 'Coordinator review', 'Approve & publish']
export const DONE = { none: 1, failed: 2, review: 4, approved: 5 }
export const LABEL = {
  none: 'Not generated',
  failed: 'Generation failed',
  review: 'Options ready for review',
  approved: 'Approved & published',
}
// result: the last /api/generate response (with result.options); previewId: option the coordinator is looking at;
// approvedId: option that was approved and is visible to faculty and students.
export const INITIAL = { status: 'none', conflicts: [], result: null, generatedAt: null, previewId: null, approvedId: null }

/** Older saved state used 'conflict_free' and had no options; bring it up to date. */
export function normalizeWf(wf) {
  if (!wf) return INITIAL
  const status = wf.status === 'conflict_free' ? 'review' : wf.status
  return { ...INITIAL, ...wf, status: LABEL[status] ? status : 'none' }
}

/** Options of a run. Old single-timetable results become one option. */
export function optionsOf(result) {
  if (!result?.success) return []
  if (result.options?.length) return result.options
  return [{ id: 'Option 1', rank: 1, recommended: true, score: null, breakdown: [], auditPassed: result.summary?.auditPassed, differenceFromRecommended: 0, timetable: result.timetable }]
}

/** The result with one option's timetable in place (what the timetable sheet, PDF and CSV use). */
export function resultForOption(result, optionId) {
  const options = optionsOf(result)
  const option = options.find((o) => o.id === optionId) || options[0]
  if (!option) return result
  return { ...result, timetable: option.timetable, option }
}

/** Turns a generate response into the workflow state. */
export function fromResult(result) {
  const conflicts = result.success
    ? []
    : (result.errors || []).map((details) => ({ type: stageLabel(result.stage), details, division: '', state: 'Open' }))
  const first = optionsOf(result)[0]
  return { ...INITIAL, status: result.success ? 'review' : 'failed', conflicts, result, generatedAt: new Date().toISOString(), previewId: first?.id || null }
}

/** Coordinator view of the latest run stored in the database. previewId is kept in this browser. */
export function wfFromServer(latest, previewId) {
  if (!latest || latest.status === 'none' || !latest.result) return INITIAL
  const base = fromResult(latest.result)
  const ids = optionsOf(latest.result).map((o) => o.id)
  return {
    ...base,
    status: latest.status,
    generatedAt: latest.generatedAt,
    approvedId: latest.approvedId,
    previewId: ids.includes(previewId) ? previewId : latest.approvedId || ids[0] || null,
  }
}

/** Faculty/student view: only the published timetable. */
export function wfFromPublished(published) {
  if (!published?.result?.success) return INITIAL
  return { ...INITIAL, status: 'approved', result: published.result, approvedId: published.optionId, generatedAt: published.publishedAt }
}

export function stageLabel(stage) {
  return {
    INPUT_VALIDATION: 'Invalid data', SESSION_GENERATION: 'Invalid data', FEASIBILITY: 'Impossible constraint',
    NO_SOLUTION: 'No solution', TIME_LIMIT: 'Time limit', FINAL_VALIDATION: 'Audit failure', UPLOAD: 'Upload', CONNECTION: 'Connection',
  }[stage] || stage || 'Problem'
}

/** Short, friendly text for a quality measure. */
export const MEASURE_TEXT = {
  studentIdlePeriods: 'Free gaps in students\' day',
  teacherIdlePeriods: 'Free gaps in teachers\' day',
  dailyImbalance: 'Uneven daily load',
  sameTimeRepeats: 'Same course, same time daily',
  lastPeriodClasses: 'Classes in last period',
  teacherHeavyDays: 'Teacher hours over 4 h/day',
}
