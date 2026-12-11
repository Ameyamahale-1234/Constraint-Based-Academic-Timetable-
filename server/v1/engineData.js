/**
 * Database <-> E3 engine.
 *  loadTermData(term)      reads everything E3 needs for one academic term
 *  toEngineInput(data)     builds E3's raw input (ids are database UUIDs)
 *  toEntryRows(...)        turns E3 timetable rows back into timetable_entries rows
 */
const { admin, check } = require('./supabase');
const { slotsToTimeConfig } = require('../../engines/E1-academic-data/e1Adapter');

const LAB_HOURS_BY_CREDIT = { 1: 1, 1.5: 2, 2: 2, 3: 3 };
const hhmm = t => String(t || '').slice(0, 5);

async function loadTermData(term) {
  const dept = term.department_id;
  const [faculty, courses, rooms, divisions, slots, assignments] = await Promise.all([
    admin.from('faculty').select('*').eq('department_id', dept).order('name'),
    admin.from('courses').select('*').eq('department_id', dept).order('code'),
    admin.from('rooms').select('*').eq('department_id', dept).order('name'),
    admin.from('divisions').select('*, batches(*)').eq('term_id', term.id).order('name'),
    admin.from('time_slots').select('*').eq('term_id', term.id),
    admin.from('teaching_assignments').select('*').eq('term_id', term.id)
  ]).then(results => results.map((r, i) => check(r, ['faculty', 'courses', 'rooms', 'divisions', 'time slots', 'assignments'][i])));
  const facultyIds = faculty.map(f => f.id);
  const availability = facultyIds.length
    ? check(await admin.from('faculty_availability').select('*').in('faculty_id', facultyIds), 'availability')
    : [];
  return { term, faculty, courses, rooms, divisions, slots, assignments, availability };
}

/** Batch names E3 will use: the plain name when unique in the term, otherwise "<division>-<batch>". */
function batchKeys(divisions) {
  const count = new Map();
  for (const d of divisions) for (const b of d.batches || []) count.set(b.name.toUpperCase(), (count.get(b.name.toUpperCase()) || 0) + 1);
  const keyOf = new Map(), byKey = new Map();
  for (const d of divisions) for (const b of d.batches || []) {
    const key = count.get(b.name.toUpperCase()) > 1 ? `${d.name}-${b.name}` : b.name;
    keyOf.set(b.id, key);
    byKey.set(`${d.id}|${key}`, b);
  }
  return { keyOf, byKey };
}

function toEngineInput(data) {
  const { keyOf } = batchKeys(data.divisions);
  const usedCourses = new Set(data.assignments.map(a => a.course_id));
  const raw = {
    faculty: data.faculty.map(f => ({ faculty_id: f.id, faculty_name: f.name, max_hours_per_day: f.max_hours_per_day, max_hours_per_week: f.max_hours_per_week })),
    courses: data.courses.filter(c => usedCourses.has(c.id)).map(c => ({
      course_id: c.id, course_name: c.name, course_code: c.code, course_type: c.type, credits: Number(c.credits),
      ...(c.type === 'lab' ? { duration_hours: c.lab_hours || LAB_HOURS_BY_CREDIT[Number(c.credits)] || null } : {})
    })),
    rooms: data.rooms.map(r => ({ room_id: r.id, room_name: r.name, room_type: r.type === 'lab' ? 'Lab' : 'Classroom', capacity: r.capacity })),
    divisions: data.divisions.map(d => ({
      division_id: d.id, division_name: d.name, semester: d.semester, student_count: d.strength,
      ...((d.batches || []).length ? { batches: d.batches.map(b => keyOf.get(b.id)).join(',') } : {})
    })),
    courseDivision: [],
    courseFaculty: data.assignments.map(a => ({ course_id: a.course_id, faculty_id: a.faculty_id, division_batch: a.batch_id ? keyOf.get(a.batch_id) : a.division_id })),
    facultyAvailability: data.availability.map(x => ({ faculty_id: x.faculty_id, day: x.day, start: hhmm(x.start_time), end: hhmm(x.end_time), available: false }))
  };
  const offered = new Set();
  for (const a of data.assignments) {
    const k = `${a.course_id}|${a.division_id}`;
    if (!offered.has(k)) { offered.add(k); raw.courseDivision.push({ course_id: a.course_id, division_id: a.division_id }); }
  }
  const { timeConfig, labWindows } = slotsToTimeConfig(data.slots.map(s => ({ day: s.day, start: hhmm(s.start_time), end: hhmm(s.end_time) })));
  const options = { ...(timeConfig ? { timeConfig } : {}), ...(labWindows ? { labWindows } : {}) };
  return { raw, options };
}

/** E3 timetable rows of one solution -> timetable_entries rows. */
function toEntryRows(solutionId, timetable, data) {
  const { byKey } = batchKeys(data.divisions);
  const course = new Map(data.courses.map(c => [c.id, c]));
  const division = new Map(data.divisions.map(d => [d.id, d]));
  const room = new Map(data.rooms.map(r => [r.id, r]));
  const teacher = new Map(data.faculty.map(f => [f.id, f]));
  return timetable.map(row => {
    const c = course.get(String(row.courseId));
    const isLab = String(row.courseType).toUpperCase() === 'LAB';
    const batch = isLab ? byKey.get(`${row.divisionId}|${row.batch}`) : null;
    return {
      solution_id: solutionId,
      session_key: String(row.sessionId),
      day: row.day,
      start_time: row.start,
      end_time: row.end,
      course_id: c ? c.id : null,
      division_id: division.has(String(row.divisionId)) ? String(row.divisionId) : null,
      batch_id: batch ? batch.id : null,
      room_id: room.has(String(row.roomId)) ? String(row.roomId) : null,
      faculty_ids: row.facultyIds.map(String).filter(id => teacher.has(id)),
      course_name: c ? c.name : String(row.courseName),
      course_type: isLab ? 'lab' : String(row.courseType).toUpperCase() === 'PROJECT' ? 'project' : 'theory',
      division_name: division.get(String(row.divisionId))?.name ?? String(row.divisionName),
      batch_name: isLab ? (batch ? batch.name : String(row.batch)) : null,
      room_name: room.get(String(row.roomId))?.name ?? String(row.roomId),
      faculty_names: row.facultyIds.map(id => teacher.get(String(id))?.name ?? String(id))
    };
  });
}

module.exports = { loadTermData, toEngineInput, toEntryRows };
