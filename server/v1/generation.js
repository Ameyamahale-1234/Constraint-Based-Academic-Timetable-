/**
 * Timetable generation:
 *   1. record a generation_run ('running') with the exact input E3 receives
 *   2. run E3 (3 scored options) in a worker thread
 *   3. save the options (timetable_solutions) and every class (timetable_entries)
 *   4. mark the run 'succeeded' or 'failed' with E3's reasons
 */
const path = require('node:path');
const { Worker } = require('node:worker_threads');
const { admin, check } = require('./supabase');
const { loadTermData, toEngineInput, toEntryRows } = require('./engineData');

const running = new Set(); // term ids with a run in progress

function runEngine(raw, options) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, 'generateWorker.js'), { workerData: { raw, options } });
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', code => { if (code !== 0) reject(new Error(`Engine stopped with exit code ${code}`)); });
  });
}

async function startGeneration(term, user, { solutionCount = 3, timeLimitSeconds = 60 } = {}) {
  if (running.has(term.id)) { const e = new Error('A timetable is already being generated for this term. Please wait.'); e.status = 409; throw e; }
  // Reserve the term before the first await, so a second request arriving meanwhile gets the 409 above.
  running.add(term.id);
  let data, raw, options, count, limit, run;
  try {
    data = await loadTermData(term);
    if (!data.assignments.length) { const e = new Error('There are no teaching assignments for this term yet.'); e.status = 400; throw e; }
    ({ raw, options } = toEngineInput(data));
    count = Math.max(1, Math.min(5, Number(solutionCount) || 3));
    limit = Math.max(5, Math.min(300, Number(timeLimitSeconds) || 60));
    run = check(await admin.from('generation_runs').insert({
      term_id: term.id, created_by: user.id, status: 'running', solution_count: count,
      input_snapshot: { raw, options }, started_at: new Date().toISOString()
    }).select().single(), 'Creating generation run');
  } catch (e) {
    running.delete(term.id);
    throw e;
  }
  // Continue in the background; the caller polls GET /runs/:id.
  finishGeneration(run, data, raw, { ...options, solutionCount: count, timeLimitMs: limit * 1000 })
    .catch(async error => {
      console.error('[generate]', error);
      await admin.from('generation_runs').update({ status: 'failed', failure_stage: 'SERVER_ERROR', errors: [error.message], finished_at: new Date().toISOString() }).eq('id', run.id);
    })
    .finally(() => running.delete(term.id));
  await admin.from('activity_log').insert({ user_id: user.id, action: 'generate', entity: 'generation_runs', entity_id: run.id, details: { term: term.name, solutionCount: count } });
  return run;
}

async function finishGeneration(run, data, raw, options) {
  const result = await runEngine(raw, options);
  const finished = new Date().toISOString();
  if (!result.success) {
    check(await admin.from('generation_runs').update({
      status: 'failed', failure_stage: result.stage, errors: result.errors, warnings: result.warnings,
      stats: { ...result.stats, hardestSessions: result.hardestSessions, sessions: result.sessionCount }, finished_at: finished
    }).eq('id', run.id), 'Saving failed run');
    return;
  }
  for (const s of result.solutions) {
    const saved = check(await admin.from('timetable_solutions').insert({
      run_id: run.id, label: s.label, rank: s.rank, score: s.score, breakdown: s.breakdown,
      recommended: s.recommended, audit_passed: s.auditPassed, difference_from_recommended: s.differenceFromRecommended
    }).select('id').single(), 'Saving timetable option');
    const rows = toEntryRows(saved.id, s.timetable, data);
    for (let k = 0; k < rows.length; k += 500) check(await admin.from('timetable_entries').insert(rows.slice(k, k + 500)), 'Saving timetable classes');
  }
  check(await admin.from('generation_runs').update({
    status: 'succeeded', errors: [], warnings: result.warnings, selection: result.selection,
    stats: { ...result.stats, sessions: result.sessionCount }, finished_at: finished
  }).eq('id', run.id), 'Saving run result');
}

module.exports = { startGeneration };
