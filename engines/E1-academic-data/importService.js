/**
 * Excel workbook -> database (one academic term).
 *  - teachers, courses and rooms are added or updated (matched by code / room name)
 *  - the term's divisions, batches and teaching assignments are replaced
 *  - rows with errors are reported and nothing is saved
 *  - the uploaded file is kept in the "imports" storage bucket
 */
const { admin, check } = require('../../server/v1/supabase');
const { readWorkbook, applyDivisionCount } = require('./excelImport');
const { normalizeData, validateNormalizedData } = require('./data/dataNormalizer');

const LAB_HOURS_BY_CREDIT = { 1: 1, 1.5: 2, 2: 2, 3: 3 };
const str = v => (v == null ? '' : String(v).trim().replace(/\.0+$/, ''));
const num = v => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const list = v => str(v).split(/[,;/|]/).map(x => x.trim()).filter(Boolean);
function cell(row, names) { for (const n of names) if (row[n] != null && row[n] !== '') return row[n]; return null; }

async function importWorkbook(term, user, { buffer, divisions, fileName }) {
  const { raw } = readWorkbook(buffer);
  const { notes } = applyDivisionCount(raw, divisions);
  const checkResult = validateNormalizedData(normalizeData(JSON.parse(JSON.stringify(raw))));
  if (!checkResult.valid) {
    const e = new Error('The workbook has problems. Fix them in the Excel file and import again.');
    e.status = 400;
    e.details = [...new Set(checkResult.errors)].map(m => m.replace(/^(courseFaculty|courseDivision) row (\d+)/, (x, sheet, n) => `${sheet === 'courseFaculty' ? 'Course_Faculty' : 'Course_Division'} sheet, Excel row ${Number(n) + 1}`));
    throw e;
  }
  const dept = term.department_id;
  const warnings = [...notes];

  // Teachers, courses, rooms: add or update.
  const facultyRows = raw.faculty.map(f => ({
    department_id: dept, code: str(cell(f, ['faculty_id', 'facultyId', 'id'])), name: str(cell(f, ['faculty_name', 'name'])) || str(cell(f, ['faculty_id', 'id'])),
    email: str(cell(f, ['email'])).split(',')[0].trim() || null, designation: str(cell(f, ['designation'])) || null,
    max_hours_per_day: num(cell(f, ['max_hours_per_day', 'maxHoursPerDay'])), max_hours_per_week: num(cell(f, ['max_hours_per_week', 'maxHoursPerWeek']))
  }));
  const courseRows = raw.courses.map(c => {
    const typeText = str(cell(c, ['course_type', 'courseType', 'type'])).toUpperCase();
    const type = typeText.includes('LAB') || typeText.includes('PRACT') ? 'lab' : typeText.includes('PROJECT') ? 'project' : 'theory';
    const credits = num(cell(c, ['credits', 'credit']));
    const labHours = type === 'lab' ? (num(cell(c, ['duration_hours', 'durationHours'])) ?? LAB_HOURS_BY_CREDIT[credits] ?? null) : null;
    return {
      department_id: dept, code: str(cell(c, ['course_code', 'code'])) || str(cell(c, ['course_id', 'courseId', 'id'])), name: str(cell(c, ['course_name', 'courseName', 'name'])),
      type, credits, lab_hours: [1, 2, 3].includes(labHours) ? labHours : null, semester: num(cell(c, ['semester', 'sem']))
    };
  });
  const roomRows = raw.rooms.map(r => ({
    department_id: dept, name: str(cell(r, ['room_name', 'roomName', 'name'])) || str(cell(r, ['room_id', 'id'])),
    type: str(cell(r, ['room_type', 'roomType'])).toUpperCase().includes('LAB') ? 'lab' : 'classroom', capacity: num(cell(r, ['capacity', 'seats']))
  }));
  const faculty = check(await admin.from('faculty').upsert(facultyRows, { onConflict: 'department_id,code' }).select('id, code'), 'Saving teachers');
  const courses = check(await admin.from('courses').upsert(courseRows, { onConflict: 'department_id,code' }).select('id, code'), 'Saving courses');
  check(await admin.from('rooms').upsert(roomRows, { onConflict: 'department_id,name' }), 'Saving rooms');
  const facultyByExcel = new Map(raw.faculty.map((f, i) => [str(cell(f, ['faculty_id', 'facultyId', 'id'])), faculty.find(x => x.code === facultyRows[i].code)?.id]));
  const courseByExcel = new Map(raw.courses.map((c, i) => [str(cell(c, ['course_id', 'courseId', 'id'])), courses.find(x => x.code === courseRows[i].code)?.id]));

  // Divisions and batches of this term: updated in place, matched by name, so student
  // profiles and published timetables keep their links. Only divisions/batches that are
  // no longer in the file are removed.
  const baseNames = raw.divisions.map(d => str(cell(d, ['division_name', 'divisionName', 'name'])));
  const repeated = baseNames.some((n, i) => baseNames.indexOf(n) !== i);
  const divisionPlan = raw.divisions.map((d, i) => {
    const semester = num(cell(d, ['semester', 'sem']));
    const name = repeated && semester != null ? `${semester}${baseNames[i]}` : baseNames[i];
    const count = num(cell(d, ['batch_count', 'num_batches'])) || 2;
    const batches = list(cell(d, ['batches', 'batch_names'])).length ? list(cell(d, ['batches', 'batch_names'])) : Array.from({ length: count }, (_, k) => `${baseNames[i]}${k + 1}`);
    return { excelId: str(cell(d, ['division_id', 'divisionId', 'id'])), base: baseNames[i], name, semester, strength: num(cell(d, ['student_count', 'strength', 'students'])), batches };
  });
  const duplicate = divisionPlan.map(d => d.name).find((n, i, all) => all.indexOf(n) !== i);
  if (duplicate !== undefined) {
    const e = new Error(`Division "${duplicate}" appears more than once in the Divisions sheet. Give each division a unique name (or a semester).`);
    e.status = 400;
    throw e;
  }
  const savedDivisions = check(await admin.from('divisions').upsert(divisionPlan.map(d => ({ term_id: term.id, name: d.name, semester: d.semester, strength: d.strength })), { onConflict: 'term_id,name' }).select('id, name'), 'Saving divisions');
  divisionPlan.forEach(d => { d.id = savedDivisions.find(x => x.name === d.name).id; });
  const keepDivisionIds = savedDivisions.map(d => d.id);
  let staleDivisions = admin.from('divisions').delete().eq('term_id', term.id);
  if (keepDivisionIds.length) staleDivisions = staleDivisions.not('id', 'in', `(${keepDivisionIds.join(',')})`);
  check(await staleDivisions, 'Removing divisions no longer in the file');

  const wantedBatches = divisionPlan.flatMap(d => [...new Set(d.batches)].map(name => ({ division_id: d.id, name })));
  const wantedBatchKeys = new Set(wantedBatches.map(b => `${b.division_id}|${b.name}`));
  const existingBatches = keepDivisionIds.length ? check(await admin.from('batches').select('id, division_id, name').in('division_id', keepDivisionIds), 'Loading batches') : [];
  const staleBatchIds = existingBatches.filter(b => !wantedBatchKeys.has(`${b.division_id}|${b.name}`)).map(b => b.id);
  if (staleBatchIds.length) check(await admin.from('batches').delete().in('id', staleBatchIds), 'Removing batches no longer in the file');
  const savedBatches = wantedBatches.length
    ? check(await admin.from('batches').upsert(wantedBatches, { onConflict: 'division_id,name' }).select('id, division_id, name'), 'Saving batches')
    : [];

  // The term's teaching assignments are replaced by the ones in the file.
  check(await admin.from('teaching_assignments').delete().eq('term_id', term.id), 'Clearing old teaching assignments');

  // Teaching assignments: Course_Faculty rows mapped onto the divisions that take each course.
  const offered = new Map();
  for (const row of raw.courseDivision) {
    const course = str(cell(row, ['course_id', 'courseId'])), division = divisionPlan.find(d => d.excelId === str(cell(row, ['division_id', 'divisionId'])));
    if (!division) continue;
    if (!offered.has(course)) offered.set(course, new Set());
    offered.get(course).add(division);
  }
  const assignments = [], covered = new Set();
  for (const row of raw.courseFaculty) {
    const course = str(cell(row, ['course_id', 'courseId'])), courseId = courseByExcel.get(course), facultyId = facultyByExcel.get(str(cell(row, ['faculty_id', 'facultyId'])));
    if (!courseId || !facultyId || !offered.has(course)) continue;
    const wanted = list(cell(row, ['division_batch', 'divisionBatch', 'division'])).map(w => w.toUpperCase());
    for (const d of offered.get(course)) {
      if (!wanted.length || wanted.includes(d.base.toUpperCase()) || wanted.includes(d.name.toUpperCase())) {
        assignments.push({ term_id: term.id, course_id: courseId, faculty_id: facultyId, division_id: d.id, batch_id: null });
        covered.add(`${course}|${d.id}`);
      } else {
        for (const b of savedBatches.filter(x => x.division_id === d.id && wanted.includes(x.name.toUpperCase()))) {
          assignments.push({ term_id: term.id, course_id: courseId, faculty_id: facultyId, division_id: d.id, batch_id: b.id });
          covered.add(`${course}|${d.id}`);
        }
      }
    }
  }
  const unique = [...new Map(assignments.map(a => [`${a.course_id}|${a.division_id}|${a.batch_id}|${a.faculty_id}`, a])).values()];
  if (unique.length) check(await admin.from('teaching_assignments').insert(unique), 'Saving teaching assignments');
  for (const [course, divs] of offered) for (const d of divs) {
    if (!covered.has(`${course}|${d.id}`)) warnings.push(`Course ${courseRows[raw.courses.findIndex(c => str(cell(c, ['course_id', 'courseId', 'id'])) === course)]?.name || course} is offered to division ${d.name} but no teacher is assigned, so it will not be scheduled. Add a teaching assignment for it.`);
  }

  // Keep the uploaded file.
  const storagePath = `${dept}/${term.id}/${Date.now()}-${String(fileName || 'import.xlsx').replace(/[^\w.-]+/g, '_')}`;
  const upload = await admin.storage.from('imports').upload(storagePath, buffer, { contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  if (upload.error) warnings.push(`The file was imported but could not be stored: ${upload.error.message}`);
  const counts = { faculty: faculty.length, courses: courses.length, rooms: roomRows.length, divisions: savedDivisions.length, batches: savedBatches.length, assignments: unique.length };
  await admin.from('activity_log').insert({ user_id: user.id, action: 'import', entity: 'academic_terms', entity_id: term.id, details: { fileName, storagePath: upload.error ? null : storagePath, counts } });
  return { counts, warnings };
}

module.exports = { importWorkbook };
