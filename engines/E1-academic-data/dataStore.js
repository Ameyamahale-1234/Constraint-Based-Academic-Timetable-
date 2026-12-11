/**
 * E1 · Academic Data Management: academic data of the department's active term in Supabase.
 *
 * The web app keeps a simple page model:
 *   courses { code, name, type: Theory|Lab|Project, hours }     faculty { name, dept, maxHours }
 *   rooms { name, type: Classroom|Lab, capacity }                divisions { name, semester, batches: "A1,A2", strength }
 *   slots { day: Mon..Sun, start, end }                          assignments { course: <code>, faculty: <name>, divisions: "4A, 4B:B1" }
 * loadData converts the database tables to it; saveData validates page rows and writes them back,
 * matching records by id, then by code or name, so unchanged records keep their ids.
 */
const { admin, check } = require('../../server/v1/supabase');
const { HttpError } = require('../../server/v1/auth');

const DAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
const DAY_E1 = { MON: 'Mon', TUE: 'Tue', WED: 'Wed', THU: 'Thu', FRI: 'Fri', SAT: 'Sat', SUN: 'Sun' };
const str = v => (v == null ? '' : String(v).trim());
const num = v => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
const list = v => str(v).split(/[,;|]/).map(x => x.trim()).filter(Boolean);
const hhmm = t => String(t || '').slice(0, 5);
const dayCode = d => (DAYS.includes(str(d).toUpperCase().slice(0, 3)) ? str(d).toUpperCase().slice(0, 3) : null);
const lower = s => str(s).toLowerCase();
const byCode = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true });

function badRequest(message, details) {
  const e = new HttpError(400, message);
  if (details?.length) e.details = details;
  return e;
}

/** Reads every row of a query (Supabase returns at most 1000 rows per request). */
async function fetchAll(makeQuery, what) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const rows = check(await makeQuery().range(from, from + 999), what);
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

async function activeTerm(departmentId) {
  const term = check(await admin.from('academic_terms').select('*').eq('department_id', departmentId).eq('is_active', true).maybeSingle(), 'Loading active term');
  if (!term) throw new HttpError(404, 'No active term is set for your department.');
  return term;
}

// ------------------------------------------------------------------ database -> page model
async function loadTables(term) {
  const dept = term.department_id;
  const [courses, faculty, rooms, divisions, slots, assignments] = await Promise.all([
    fetchAll(() => admin.from('courses').select('*').eq('department_id', dept).order('code'), 'Loading courses'),
    fetchAll(() => admin.from('faculty').select('*').eq('department_id', dept).order('name'), 'Loading faculty'),
    fetchAll(() => admin.from('rooms').select('*').eq('department_id', dept).order('name'), 'Loading rooms'),
    fetchAll(() => admin.from('divisions').select('*, batches(*)').eq('term_id', term.id).order('name'), 'Loading divisions'),
    fetchAll(() => admin.from('time_slots').select('*').eq('term_id', term.id).order('start_time'), 'Loading time slots'),
    fetchAll(() => admin.from('teaching_assignments').select('*').eq('term_id', term.id).order('id'), 'Loading teaching assignments')
  ]);
  return { courses, faculty, rooms, divisions, slots, assignments };
}

function toPageModel(t) {
  const course = new Map(t.courses.map(c => [c.id, c]));
  const teacher = new Map(t.faculty.map(f => [f.id, f]));
  const division = new Map(t.divisions.map(d => [d.id, d]));
  const batch = new Map(t.divisions.flatMap(d => (d.batches || []).map(b => [b.id, b])));
  const groups = new Map();
  for (const a of t.assignments) {
    const key = `${a.course_id}|${a.faculty_id}`;
    if (!groups.has(key)) groups.set(key, { id: key, course: course.get(a.course_id)?.code || '', faculty: teacher.get(a.faculty_id)?.name || '', targets: [] });
    const d = division.get(a.division_id);
    if (!d) continue;
    groups.get(key).targets.push(a.batch_id ? `${d.name}:${batch.get(a.batch_id)?.name}` : d.name);
  }
  return {
    courses: t.courses.map(c => ({ id: c.id, code: c.code, name: c.name, type: c.type === 'lab' ? 'Lab' : c.type === 'project' ? 'Project' : 'Theory', hours: c.type === 'lab' ? (c.lab_hours ?? Number(c.credits)) : Number(c.credits) }))
      .sort((a, b) => byCode(a.code, b.code)),
    faculty: t.faculty.map(f => ({ id: f.id, name: f.name, dept: f.designation || '', maxHours: f.max_hours_per_week == null ? '' : Number(f.max_hours_per_week) })),
    rooms: t.rooms.map(r => ({ id: r.id, name: r.name, type: r.type === 'lab' ? 'Lab' : 'Classroom', capacity: r.capacity ?? '' })),
    divisions: t.divisions.map(d => ({ id: d.id, name: d.name, semester: d.semester ?? '', batches: (d.batches || []).map(b => b.name).sort(byCode).join(','), strength: d.strength ?? '' })),
    slots: t.slots.map(s => ({ id: s.id, day: DAY_E1[s.day], start: hhmm(s.start_time), end: hhmm(s.end_time) }))
      .sort((a, b) => DAYS.indexOf(a.day.toUpperCase()) - DAYS.indexOf(b.day.toUpperCase()) || a.start.localeCompare(b.start)),
    assignments: [...groups.values()].map(g => ({ id: g.id, course: g.course, faculty: g.faculty, divisions: [...new Set(g.targets)].sort(byCode).join(', ') }))
      .sort((a, b) => byCode(a.course, b.course) || a.faculty.localeCompare(b.faculty))
  };
}

async function loadData(term) { return toPageModel(await loadTables(term)); }

// ------------------------------------------------------------------ page model -> database
/**
 * Brings a table in line with the page rows: rows are matched to existing records by id, then by key
 * (code/name); matched records are updated, new ones inserted, and records no longer listed deleted.
 */
async function sync(table, scope, rows, keyOf, toDb, what) {
  const existing = await fetchAll(() => admin.from(table).select('*').eq(scope.column, scope.value), `Loading ${what}`);
  const byId = new Map(existing.map(r => [r.id, r]));
  const byKey = new Map(existing.map(r => [keyOf(r), r]));
  const used = new Set();
  const updates = [], inserts = [];
  for (const row of rows) {
    const db = { ...toDb(row), [scope.column]: scope.value };
    const match = (row.id && byId.get(row.id)) || byKey.get(keyOf(db));
    if (match && !used.has(match.id)) { used.add(match.id); updates.push({ ...db, id: match.id }); } else inserts.push(db);
  }
  const remove = existing.filter(r => !used.has(r.id)).map(r => r.id);
  for (let k = 0; k < remove.length; k += 200) check(await admin.from(table).delete().in('id', remove.slice(k, k + 200)), `Removing ${what}`);
  if (updates.length) check(await admin.from(table).upsert(updates, { onConflict: 'id' }), `Saving ${what}`);
  if (inserts.length) check(await admin.from(table).insert(inserts), `Adding ${what}`);
}

function duplicates(values) {
  const seen = new Set(), dup = new Set();
  for (const v of values) { const k = v.toUpperCase(); if (seen.has(k)) dup.add(v); seen.add(k); }
  return [...dup];
}

async function saveCourses(term, rows) {
  const errors = [];
  rows.forEach((c, i) => {
    const n = `Courses row ${i + 1}`;
    if (!str(c.code)) errors.push(`${n}: the course code is missing.`);
    if (!str(c.name)) errors.push(`${n}: the course name is missing.`);
    const hours = num(c.hours), lab = lower(c.type) === 'lab';
    if (!(hours > 0)) errors.push(`${n}: hours / week must be a number above 0.`);
    else if (lab && ![1, 2, 3].includes(hours)) errors.push(`${n}: a lab must be 1, 2 or 3 hours long.`);
  });
  duplicates(rows.map(c => str(c.code))).forEach(c => errors.push(`Course code "${c}" is used more than once.`));
  if (errors.length) throw badRequest('Some courses could not be saved.', errors);
  await sync('courses', { column: 'department_id', value: term.department_id }, rows, r => r.code.toUpperCase(), c => {
    const type = ['lab', 'project'].includes(lower(c.type)) ? lower(c.type) : 'theory';
    const hours = num(c.hours);
    return { code: str(c.code), name: str(c.name), type, credits: hours, lab_hours: type === 'lab' ? hours : null };
  }, 'courses');
}

async function saveFaculty(term, rows) {
  const errors = [];
  rows.forEach((f, i) => {
    if (!str(f.name)) errors.push(`Faculty row ${i + 1}: the name is missing.`);
    if (str(f.maxHours) && !(num(f.maxHours) > 0)) errors.push(`Faculty row ${i + 1}: max hours / week must be a number above 0.`);
  });
  duplicates(rows.map(f => str(f.name))).forEach(n => errors.push(`Teacher "${n}" is listed more than once. Names must be unique.`));
  if (errors.length) throw badRequest('Some faculty could not be saved.', errors);
  await sync('faculty', { column: 'department_id', value: term.department_id }, rows, r => str(r.name).toUpperCase(),
    f => ({ code: str(f.name), name: str(f.name), designation: str(f.dept) || null, max_hours_per_week: num(f.maxHours) }), 'faculty');
}

async function saveRooms(term, rows) {
  const errors = [];
  rows.forEach((r, i) => {
    if (!str(r.name)) errors.push(`Rooms row ${i + 1}: the room name is missing.`);
    if (str(r.capacity) && !(Number.isInteger(num(r.capacity)) && num(r.capacity) > 0)) errors.push(`Rooms row ${i + 1}: capacity must be a whole number above 0.`);
  });
  duplicates(rows.map(r => str(r.name))).forEach(n => errors.push(`Room "${n}" is listed more than once.`));
  if (errors.length) throw badRequest('Some rooms could not be saved.', errors);
  await sync('rooms', { column: 'department_id', value: term.department_id }, rows, r => str(r.name).toUpperCase(),
    r => ({ name: str(r.name), type: lower(r.type) === 'lab' ? 'lab' : 'classroom', capacity: num(r.capacity) }), 'rooms');
}

async function saveDivisions(term, rows) {
  const errors = [];
  rows.forEach((d, i) => {
    const n = `Divisions row ${i + 1}`;
    if (!str(d.name)) errors.push(`${n}: the division name is missing.`);
    if (str(d.semester) && !(Number.isInteger(num(d.semester)) && num(d.semester) >= 1 && num(d.semester) <= 12)) errors.push(`${n}: semester must be a whole number from 1 to 12.`);
    if (str(d.strength) && !(Number.isInteger(num(d.strength)) && num(d.strength) > 0)) errors.push(`${n}: strength must be a whole number above 0.`);
    duplicates(list(d.batches)).forEach(b => errors.push(`${n}: batch "${b}" is listed twice.`));
  });
  duplicates(rows.map(d => str(d.name))).forEach(n => errors.push(`Division "${n}" is listed more than once. Division names must be unique (e.g. 4A and 6A).`));
  if (errors.length) throw badRequest('Some divisions could not be saved.', errors);
  // Divisions are kept (same id) when only their details change, so student links and published timetables survive.
  await sync('divisions', { column: 'term_id', value: term.id }, rows, r => str(r.name).toUpperCase(),
    d => ({ name: str(d.name), semester: num(d.semester), strength: num(d.strength) }), 'divisions');
  const saved = check(await admin.from('divisions').select('id, name').eq('term_id', term.id), 'Loading divisions');
  const wanted = saved.flatMap(d => {
    const row = rows.find(r => str(r.name).toUpperCase() === d.name.toUpperCase());
    return list(row?.batches).map(name => ({ division_id: d.id, name }));
  });
  const existing = saved.length ? check(await admin.from('batches').select('id, division_id, name').in('division_id', saved.map(d => d.id)), 'Loading batches') : [];
  const keep = new Set(wanted.map(b => `${b.division_id}|${b.name}`));
  const stale = existing.filter(b => !keep.has(`${b.division_id}|${b.name}`)).map(b => b.id);
  if (stale.length) check(await admin.from('batches').delete().in('id', stale), 'Removing batches');
  const have = new Set(existing.map(b => `${b.division_id}|${b.name}`));
  const add = wanted.filter(b => !have.has(`${b.division_id}|${b.name}`));
  if (add.length) check(await admin.from('batches').insert(add), 'Adding batches');
}

async function saveSlots(term, rows) {
  const errors = [];
  const clean = rows.map((s, i) => {
    const day = dayCode(s.day), start = hhmm(s.start), end = hhmm(s.end);
    if (!day) errors.push(`Time slots row ${i + 1}: unknown day "${str(s.day)}".`);
    if (!/^\d\d:\d\d$/.test(start) || !/^\d\d:\d\d$/.test(end) || end <= start) errors.push(`Time slots row ${i + 1}: start and end must be times (HH:MM) with end after start.`);
    return { term_id: term.id, day, start_time: start, end_time: end };
  });
  duplicates(clean.map(s => `${s.day} ${s.start_time}`)).forEach(k => errors.push(`Two periods start at ${k}.`));
  if (errors.length) throw badRequest('Some time slots could not be saved.', errors);
  check(await admin.from('time_slots').delete().eq('term_id', term.id), 'Clearing time slots');
  if (clean.length) check(await admin.from('time_slots').insert(clean), 'Saving time slots');
}

/** Teaching assignments are replaced as a whole; rows refer to courses by code, teachers by name, divisions/batches by name. */
async function saveAssignments(term, rows) {
  const t = await loadTables(term);
  const course = new Map(t.courses.map(c => [c.code.toUpperCase(), c]));
  const teacher = new Map(t.faculty.map(f => [f.name.toUpperCase(), f]));
  const division = new Map(t.divisions.map(d => [d.name.toUpperCase(), d]));
  const errors = [], warnings = [], out = [];
  rows.forEach((a, i) => {
    const n = `Teaching assignments row ${i + 1}`;
    const c = course.get(str(a.course).toUpperCase());
    if (!c) { errors.push(`${n}: unknown course code "${str(a.course)}". Add it on the Courses page first.`); return; }
    if (!str(a.faculty)) { warnings.push(`${n}: ${c.name} has no teacher, so it was not saved and will not be scheduled.`); return; }
    const f = teacher.get(str(a.faculty).toUpperCase());
    if (!f) { errors.push(`${n}: unknown teacher "${str(a.faculty)}". Add them on the Faculty page first.`); return; }
    const targets = list(a.divisions);
    if (!targets.length) errors.push(`${n}: no division or batch given.`);
    for (const target of targets) {
      const [dName, bName] = target.includes(':') ? target.split(':').map(x => x.trim()) : [target, null];
      let d = division.get(dName.toUpperCase()), b = null;
      if (d && bName) {
        b = (d.batches || []).find(x => x.name.toUpperCase() === bName.toUpperCase());
        if (!b) { errors.push(`${n}: division ${d.name} has no batch "${bName}".`); continue; }
      } else if (!d) {
        // A bare batch name such as "A1": accept it when exactly one division has that batch.
        const owners = t.divisions.filter(x => (x.batches || []).some(y => y.name.toUpperCase() === dName.toUpperCase()));
        if (owners.length !== 1) { errors.push(`${n}: unknown division or batch "${target}".`); continue; }
        d = owners[0];
        b = d.batches.find(y => y.name.toUpperCase() === dName.toUpperCase());
      }
      out.push({ term_id: term.id, course_id: c.id, faculty_id: f.id, division_id: d.id, batch_id: b ? b.id : null });
    }
  });
  if (errors.length) throw badRequest('Some teaching assignments could not be saved.', errors);
  const unique = [...new Map(out.map(a => [`${a.course_id}|${a.faculty_id}|${a.division_id}|${a.batch_id}`, a])).values()];
  check(await admin.from('teaching_assignments').delete().eq('term_id', term.id), 'Clearing teaching assignments');
  for (let k = 0; k < unique.length; k += 500) check(await admin.from('teaching_assignments').insert(unique.slice(k, k + 500)), 'Saving teaching assignments');
  return warnings;
}

const SAVERS = { courses: saveCourses, faculty: saveFaculty, rooms: saveRooms, divisions: saveDivisions, slots: saveSlots, assignments: saveAssignments };

/** Saves the pages that are present in `body` (in dependency order) and returns the fresh data. */
async function saveData(term, body) {
  const warnings = [];
  for (const key of Object.keys(SAVERS)) {
    if (!Array.isArray(body?.[key])) continue;
    const w = await SAVERS[key](term, body[key]);
    if (Array.isArray(w)) warnings.push(...w);
  }
  return { data: await loadData(term), warnings };
}

module.exports = { DAYS, hhmm, badRequest, fetchAll, activeTerm, loadTables, toPageModel, loadData, saveData };
