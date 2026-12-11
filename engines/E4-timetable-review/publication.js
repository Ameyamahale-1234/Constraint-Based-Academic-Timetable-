/**
 * E4 · Timetable Review: rebuilds stored options for review, publishes the approved option and withdraws it.
 * workspace(user) returns what each role may see: staff get the data and the latest run's options,
 * faculty and students only the published timetable.
 */
const { admin, check } = require('../../server/v1/supabase');
const { HttpError } = require('../../server/v1/auth');
const { DAYS, hhmm, badRequest, fetchAll, activeTerm, loadData } = require('../E1-academic-data/dataStore');

const latestRun = async term => check(await admin.from('generation_runs').select('*').eq('term_id', term.id).in('status', ['succeeded', 'failed']).order('created_at', { ascending: false }).limit(1).maybeSingle(), 'Loading latest run');

/** A stored run -> the result object the web app shows (same shape as POST /api/generate). */
async function runResult(run, courses) {
  const ui = run.stats?.ui || {};
  if (run.status !== 'succeeded') {
    return { ...ui, success: false, stage: run.failure_stage || ui.stage || 'SERVER_ERROR', errors: run.errors || [], warnings: run.warnings || [], options: [], timetable: [] };
  }
  const solutions = check(await admin.from('timetable_solutions').select('*').eq('run_id', run.id).order('rank'), 'Loading options');
  const code = new Map(courses.map(c => [c.id, c.code]));
  const allEntries = await Promise.all(solutions.map(s => fetchAll(() => admin.from('timetable_entries').select('*').eq('solution_id', s.id).order('id'), 'Loading classes')));
  const options = [];
  for (const [i, s] of solutions.entries()) {
    const entries = allEntries[i];
    entries.sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day) || String(a.start_time).localeCompare(String(b.start_time)) || a.session_key.localeCompare(b.session_key));
    options.push({
      id: s.label, rank: s.rank, recommended: s.recommended, score: Number(s.score), breakdown: s.breakdown,
      auditPassed: s.audit_passed, differenceFromRecommended: s.difference_from_recommended == null ? null : Number(s.difference_from_recommended),
      solutionId: s.id,
      timetable: entries.map(e => ({
        sessionId: e.session_key, courseId: code.get(e.course_id) ?? e.course_name, courseName: e.course_name,
        courseType: e.course_type.toUpperCase(), divisionId: e.division_name, divisionName: e.division_name, batch: e.batch_name,
        day: e.day, start: hhmm(e.start_time), end: hhmm(e.end_time),
        facultyIds: e.faculty_names, facultyNames: e.faculty_names, roomId: e.room_name, roomName: e.room_name
      }))
    });
  }
  const best = options.find(o => o.recommended) || options[0];
  return { ...ui, success: true, stage: ui.stage || 'DONE', errors: [], warnings: run.warnings || [], selection: run.selection, options, timetable: best ? best.timetable : [] };
}

async function publishedOf(term) {
  return check(await admin.from('timetable_publications').select('id, solution_id, published_at, timetable_solutions!inner(label, run_id)').eq('term_id', term.id).eq('status', 'published').maybeSingle(), 'Loading published timetable');
}

/** Everything the web app shows. Faculty and students only get the published timetable. */
async function workspace(user) {
  const term = await activeTerm(user.department_id);
  const staff = ['admin', 'coordinator'].includes(user.role);
  const [courses, run, pub] = await Promise.all([
    fetchAll(() => admin.from('courses').select('id, code').eq('department_id', term.department_id), 'Loading courses'),
    staff ? latestRun(term) : null,
    publishedOf(term)
  ]);
  const latest = run ? await runResult(run, courses) : null;
  let published = null;
  if (pub) {
    const pubRun = run && run.id === pub.timetable_solutions.run_id ? null : check(await admin.from('generation_runs').select('*').eq('id', pub.timetable_solutions.run_id).single(), 'Loading published run');
    published = { optionId: pub.timetable_solutions.label, publishedAt: pub.published_at, result: pubRun ? await runResult(pubRun, courses) : latest };
  }
  const approvedHere = published && run && pub.timetable_solutions.run_id === run.id;
  return {
    term: { id: term.id, name: term.name },
    data: staff ? await loadData(term) : null,
    latest: staff ? {
      status: !run ? 'none' : run.status === 'failed' ? 'failed' : approvedHere ? 'approved' : 'review',
      generatedAt: run ? run.finished_at || run.created_at : null,
      approvedId: approvedHere ? published.optionId : null,
      result: latest
    } : null,
    published: published && (staff ? { optionId: published.optionId, publishedAt: published.publishedAt, fromLatestRun: !!approvedHere } : published)
  };
}

async function publish(term, user, optionId) {
  const run = await latestRun(term);
  if (!run || run.status !== 'succeeded') throw badRequest('Generate timetable options first.');
  const s = check(await admin.from('timetable_solutions').select('id, label, audit_passed').eq('run_id', run.id).eq('label', optionId).maybeSingle(), 'Loading option');
  if (!s) throw new HttpError(404, `${optionId} was not found in the latest run.`);
  if (!s.audit_passed) throw badRequest('Only a timetable that passed the clash audit can be published.');
  check(await admin.from('timetable_publications').update({ status: 'archived' }).eq('term_id', term.id).eq('status', 'published'), 'Archiving previous timetable');
  const now = new Date().toISOString();
  check(await admin.from('timetable_publications').insert({ term_id: term.id, solution_id: s.id, status: 'published', approved_by: user.id || null, approved_at: now, published_by: user.id || null, published_at: now }), 'Publishing');
  await admin.from('activity_log').insert({ user_id: user.id || null, action: 'publish', entity: 'timetable_solutions', entity_id: s.id, details: { label: s.label } });
}

async function unpublish(term, user) {
  check(await admin.from('timetable_publications').update({ status: 'archived' }).eq('term_id', term.id).eq('status', 'published'), 'Withdrawing timetable');
  await admin.from('activity_log').insert({ user_id: user.id || null, action: 'unpublish', entity: 'academic_terms', entity_id: term.id, details: {} });
}

module.exports = { latestRun, runResult, workspace, publish, unpublish };
