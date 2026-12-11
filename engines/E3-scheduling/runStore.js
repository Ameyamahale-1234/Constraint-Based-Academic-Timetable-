/**
 * E3 · Scheduling: generates timetable options from the term's data and stores the run in Supabase
 * (generation_runs, timetable_solutions with every class in timetable_entries).
 */
const { admin, check } = require('../../server/v1/supabase');
const { HttpError } = require('../../server/v1/auth');
const { badRequest, loadTables, toPageModel } = require('../E1-academic-data/dataStore');
const { generate } = require('./generateService');

const running = new Set();
const UI_KEYS = ['collegeName', 'department', 'layout', 'stage', 'sheetsUsed', 'divisions', 'summary', 'hardestSessions', 'audit'];

async function generateAndSave(term, user, { collegeName, solutionCount, timeLimitSeconds } = {}) {
  if (running.has(term.id)) throw new HttpError(409, 'A timetable is already being generated. Please wait.');
  running.add(term.id);
  const started = new Date().toISOString();
  let run = null;
  try {
    const tables = await loadTables(term);
    const data = toPageModel(tables);
    if (!data.assignments.length) throw badRequest('There are no teaching assignments yet. Add them, or import an Excel workbook.');
    const count = Math.min(Math.max(Number(solutionCount) || 3, 1), 5);
    const out = generate({ data, collegeName, solutionCount: count, timeLimitSeconds });
    run = check(await admin.from('generation_runs').insert({
      term_id: term.id, created_by: user.id || null, status: 'running', solution_count: Math.max(1, Math.min(5, out.options?.length || count)),
      failure_stage: out.success ? null : out.stage, errors: out.errors || [], warnings: out.warnings || [], selection: out.selection || null,
      stats: { ui: Object.fromEntries(UI_KEYS.map(k => [k, out[k] ?? null])) }, input_snapshot: { data }, started_at: started
    }).select().single(), 'Saving generation run');

    if (out.success) {
      const ids = {
        course: new Map(tables.courses.map(c => [c.code, c.id])),
        teacher: new Map(tables.faculty.map(f => [f.name, f.id])),
        room: new Map(tables.rooms.map(r => [r.name, r.id])),
        division: new Map(tables.divisions.map(d => [d.name, d])),
      };
      for (const o of out.options) {
        const solution = check(await admin.from('timetable_solutions').insert({
          run_id: run.id, label: o.id, rank: o.rank, score: o.score ?? 0, breakdown: o.breakdown || [], recommended: !!o.recommended,
          audit_passed: !!o.auditPassed, difference_from_recommended: o.differenceFromRecommended ?? null
        }).select('id').single(), 'Saving timetable option');
        const entries = o.timetable.map(r => {
          const d = ids.division.get(String(r.divisionId));
          const lab = r.courseType === 'LAB';
          const b = lab && d ? (d.batches || []).find(x => x.name === r.batch) : null;
          return {
            solution_id: solution.id, session_key: String(r.sessionId), day: r.day, start_time: r.start, end_time: r.end,
            course_id: ids.course.get(String(r.courseId)) || null, division_id: d ? d.id : null, batch_id: b ? b.id : null,
            room_id: ids.room.get(String(r.roomId)) || null, faculty_ids: r.facultyIds.map(x => ids.teacher.get(String(x))).filter(Boolean),
            course_name: String(r.courseName), course_type: lab ? 'lab' : r.courseType === 'PROJECT' ? 'project' : 'theory',
            division_name: String(r.divisionName ?? r.divisionId), batch_name: r.batch == null ? null : String(r.batch),
            room_name: String(r.roomName ?? r.roomId), faculty_names: (r.facultyNames || r.facultyIds).map(String)
          };
        });
        for (let k = 0; k < entries.length; k += 500) check(await admin.from('timetable_entries').insert(entries.slice(k, k + 500)), 'Saving timetable classes');
      }
    }
    check(await admin.from('generation_runs').update({ status: out.success ? 'succeeded' : 'failed', finished_at: new Date().toISOString() }).eq('id', run.id), 'Finishing run');
    await admin.from('activity_log').insert({ user_id: user.id || null, action: 'generate', entity: 'generation_runs', entity_id: run.id, details: { success: out.success, options: out.options?.length || 0 } });
  } catch (error) {
    if (run) await admin.from('generation_runs').update({ status: 'failed', failure_stage: 'SERVER_ERROR', errors: [error.message], finished_at: new Date().toISOString() }).eq('id', run.id);
    throw error;
  } finally {
    running.delete(term.id);
  }
}

module.exports = { generateAndSave };
