/**
 * ClassSync API v1 (database-backed). Mounted at /api/v1 by server.js.
 *
 * Every route except /health needs "Authorization: Bearer <Supabase access token>".
 * Roles: admin/coordinator = staff (manage data, generate, approve, publish);
 *        faculty / student = read their own published timetable.
 * The server uses the service-role key, so department/term ownership is checked here.
 */
const express = require('express');
const { admin, check, configured } = require('./supabase');
const { authenticate, requireStaff, HttpError } = require('./auth');
const { startGeneration } = require('./generation');
const accounts = require('./accounts');
const { importWorkbook } = require('../../engines/E1-academic-data/importService');
const { workspace, saveData, generateAndSave, publish, unpublish, activeTerm: activeTermOf } = require('./workspace');

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '20mb' }));
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const pick = (body, fields) => Object.fromEntries(fields.filter(f => body[f] !== undefined).map(f => [f, body[f] === '' ? null : body[f]]));
const rowsOf = body => (Array.isArray(body) ? body : [body || {}]);

app.get('/health', (req, res) => res.json({ ok: true, database: configured }));
app.use((req, res, next) => (configured ? next() : next(new HttpError(503, 'The database is not configured. Add the Supabase settings to .env.'))));
// Sign in / refresh (no token needed yet).
app.post('/auth/login', wrap(async (req, res) => res.json(await accounts.login(req.body?.username, req.body?.password))));
app.post('/auth/refresh', wrap(async (req, res) => res.json(await accounts.refresh(req.body?.refreshToken))));

app.use(authenticate);

// ---------------------------------------------------------------- ownership helpers
async function termOf(req, id) {
  const term = check(await admin.from('academic_terms').select('*').eq('id', id).maybeSingle(), 'Loading term');
  if (!term || term.department_id !== req.user.department_id) throw new HttpError(404, 'Term not found.');
  return term;
}
async function activeTerm(req) {
  const term = check(await admin.from('academic_terms').select('*').eq('department_id', req.user.department_id).eq('is_active', true).maybeSingle(), 'Loading active term');
  if (!term) throw new HttpError(404, 'No active term is set for your department.');
  return term;
}
async function ensureInDepartment(req, table, ids) {
  const wanted = [...new Set(ids.filter(Boolean))];
  if (!wanted.length) return;
  const found = check(await admin.from(table).select('id').eq('department_id', req.user.department_id).in('id', wanted), `Checking ${table}`);
  if (found.length !== wanted.length) throw new HttpError(400, `Unknown ${table} in this department.`);
}
async function ensureInTerm(req, termId, ids) {
  const wanted = [...new Set(ids.filter(Boolean))];
  if (!wanted.length) return;
  const found = check(await admin.from('divisions').select('id').eq('term_id', termId).in('id', wanted), 'Checking divisions');
  if (found.length !== wanted.length) throw new HttpError(400, 'Unknown division in this term.');
}
async function solutionOf(req, id) {
  const s = check(await admin.from('timetable_solutions').select('*, generation_runs!inner(term_id, academic_terms!inner(department_id))').eq('id', id).maybeSingle(), 'Loading option');
  if (!s || s.generation_runs.academic_terms.department_id !== req.user.department_id) throw new HttpError(404, 'Timetable option not found.');
  return s;
}
const log = (req, action, entity, entityId, details) => admin.from('activity_log').insert({ user_id: req.user.id, action, entity, entity_id: entityId, details });

// ---------------------------------------------------------------- me
app.get('/me', wrap(async (req, res) => {
  const department = req.user.department_id ? check(await admin.from('departments').select('*').eq('id', req.user.department_id).maybeSingle(), 'Loading department') : null;
  res.json({ user: req.user, department });
}));

// ---------------------------------------------------------------- workspace (what the web app uses)
app.get('/workspace', wrap(async (req, res) => res.json(await workspace(req.user))));
app.put('/workspace/data', requireStaff, wrap(async (req, res) => {
  res.json(await saveData(await activeTermOf(req.user.department_id), req.body || {}));
}));
app.post('/workspace/generate', requireStaff, wrap(async (req, res) => {
  await generateAndSave(await activeTermOf(req.user.department_id), req.user, req.body || {});
  res.json(await workspace(req.user));
}));
app.post('/workspace/publish', requireStaff, wrap(async (req, res) => {
  if (!req.body?.optionId) throw new HttpError(400, 'Choose which option to publish.');
  await publish(await activeTermOf(req.user.department_id), req.user, String(req.body.optionId));
  res.json(await workspace(req.user));
}));
app.post('/workspace/unpublish', requireStaff, wrap(async (req, res) => {
  await unpublish(await activeTermOf(req.user.department_id), req.user);
  res.json(await workspace(req.user));
}));

// ---------------------------------------------------------------- terms
app.get('/terms', wrap(async (req, res) => {
  res.json(check(await admin.from('academic_terms').select('*').eq('department_id', req.user.department_id).order('created_at', { ascending: false }), 'Loading terms'));
}));
app.post('/terms', requireStaff, wrap(async (req, res) => {
  const row = { ...pick(req.body, ['name', 'starts_on', 'ends_on']), department_id: req.user.department_id, is_active: false };
  res.status(201).json(check(await admin.from('academic_terms').insert(row).select().single(), 'Creating term'));
}));
app.patch('/terms/:id', requireStaff, wrap(async (req, res) => {
  await termOf(req, req.params.id);
  res.json(check(await admin.from('academic_terms').update(pick(req.body, ['name', 'starts_on', 'ends_on'])).eq('id', req.params.id).select().single(), 'Updating term'));
}));
app.post('/terms/:id/activate', requireStaff, wrap(async (req, res) => {
  const term = await termOf(req, req.params.id);
  check(await admin.from('academic_terms').update({ is_active: false }).eq('department_id', term.department_id).eq('is_active', true), 'Deactivating terms');
  res.json(check(await admin.from('academic_terms').update({ is_active: true }).eq('id', term.id).select().single(), 'Activating term'));
}));

// ---------------------------------------------------------------- department data (teachers, courses, rooms)
const DEPT_TABLES = {
  faculty: ['code', 'name', 'email', 'designation', 'max_hours_per_day', 'max_hours_per_week'],
  courses: ['code', 'name', 'type', 'credits', 'lab_hours', 'semester'],
  rooms: ['name', 'type', 'capacity']
};
for (const [table, fields] of Object.entries(DEPT_TABLES)) {
  app.get(`/${table}`, wrap(async (req, res) => {
    res.json(check(await admin.from(table).select('*').eq('department_id', req.user.department_id).order(table === 'courses' ? 'code' : 'name'), `Loading ${table}`));
  }));
  app.post(`/${table}`, requireStaff, wrap(async (req, res) => {
    const rows = rowsOf(req.body).map(b => ({ ...pick(b, fields), department_id: req.user.department_id }));
    res.status(201).json(check(await admin.from(table).insert(rows).select(), `Adding ${table}`));
  }));
  app.patch(`/${table}/:id`, requireStaff, wrap(async (req, res) => {
    const row = check(await admin.from(table).update(pick(req.body, fields)).eq('id', req.params.id).eq('department_id', req.user.department_id).select().maybeSingle(), `Updating ${table}`);
    if (!row) throw new HttpError(404, 'Not found.');
    res.json(row);
  }));
  app.delete(`/${table}/:id`, requireStaff, wrap(async (req, res) => {
    const rows = check(await admin.from(table).delete().eq('id', req.params.id).eq('department_id', req.user.department_id).select('id'), `Deleting ${table}`);
    if (!rows.length) throw new HttpError(404, 'Not found.');
    res.status(204).end();
  }));
}

// Teacher unavailability.
app.get('/faculty/:id/availability', requireStaff, wrap(async (req, res) => {
  await ensureInDepartment(req, 'faculty', [req.params.id]);
  res.json(check(await admin.from('faculty_availability').select('*').eq('faculty_id', req.params.id).order('day'), 'Loading availability'));
}));
app.post('/faculty/:id/availability', requireStaff, wrap(async (req, res) => {
  await ensureInDepartment(req, 'faculty', [req.params.id]);
  const rows = rowsOf(req.body).map(b => ({ ...pick(b, ['day', 'start_time', 'end_time', 'note']), faculty_id: req.params.id }));
  res.status(201).json(check(await admin.from('faculty_availability').insert(rows).select(), 'Adding availability'));
}));
app.delete('/availability/:id', requireStaff, wrap(async (req, res) => {
  const row = check(await admin.from('faculty_availability').select('faculty_id').eq('id', req.params.id).maybeSingle(), 'Loading availability');
  if (!row) throw new HttpError(404, 'Not found.');
  await ensureInDepartment(req, 'faculty', [row.faculty_id]);
  check(await admin.from('faculty_availability').delete().eq('id', req.params.id), 'Deleting availability');
  res.status(204).end();
}));

// ---------------------------------------------------------------- term data (divisions + batches, periods, assignments)
app.get('/terms/:termId/divisions', wrap(async (req, res) => {
  await termOf(req, req.params.termId);
  res.json(check(await admin.from('divisions').select('*, batches(*)').eq('term_id', req.params.termId).order('name'), 'Loading divisions'));
}));
app.post('/terms/:termId/divisions', requireStaff, wrap(async (req, res) => {
  await termOf(req, req.params.termId);
  const out = [];
  for (const b of rowsOf(req.body)) {
    const division = check(await admin.from('divisions').insert({ ...pick(b, ['name', 'semester', 'strength']), term_id: req.params.termId }).select().single(), 'Adding division');
    const names = Array.isArray(b.batches) ? b.batches : String(b.batches || '').split(',').map(x => x.trim()).filter(Boolean);
    division.batches = names.length ? check(await admin.from('batches').insert(names.map(name => ({ division_id: division.id, name }))).select(), 'Adding batches') : [];
    out.push(division);
  }
  res.status(201).json(out);
}));
app.patch('/terms/:termId/divisions/:id', requireStaff, wrap(async (req, res) => {
  await termOf(req, req.params.termId);
  const division = check(await admin.from('divisions').update(pick(req.body, ['name', 'semester', 'strength'])).eq('id', req.params.id).eq('term_id', req.params.termId).select().maybeSingle(), 'Updating division');
  if (!division) throw new HttpError(404, 'Not found.');
  if (req.body.batches !== undefined) {
    const names = Array.isArray(req.body.batches) ? req.body.batches : String(req.body.batches || '').split(',').map(x => x.trim()).filter(Boolean);
    const existing = check(await admin.from('batches').select('*').eq('division_id', division.id), 'Loading batches');
    const remove = existing.filter(b => !names.includes(b.name)).map(b => b.id);
    if (remove.length) check(await admin.from('batches').delete().in('id', remove), 'Removing batches');
    const add = names.filter(n => !existing.some(b => b.name === n));
    if (add.length) check(await admin.from('batches').insert(add.map(name => ({ division_id: division.id, name }))), 'Adding batches');
  }
  res.json(check(await admin.from('divisions').select('*, batches(*)').eq('id', division.id).single(), 'Loading division'));
}));
app.delete('/terms/:termId/divisions/:id', requireStaff, wrap(async (req, res) => {
  await termOf(req, req.params.termId);
  const rows = check(await admin.from('divisions').delete().eq('id', req.params.id).eq('term_id', req.params.termId).select('id'), 'Deleting division');
  if (!rows.length) throw new HttpError(404, 'Not found.');
  res.status(204).end();
}));

const TERM_TABLES = {
  'time-slots': { table: 'time_slots', fields: ['day', 'start_time', 'end_time'], order: 'day' },
  assignments: { table: 'teaching_assignments', fields: ['course_id', 'faculty_id', 'division_id', 'batch_id'], order: 'division_id' }
};
for (const [route, { table, fields, order }] of Object.entries(TERM_TABLES)) {
  const validate = async (req, rows) => {
    if (table !== 'teaching_assignments') return;
    await ensureInDepartment(req, 'courses', rows.map(r => r.course_id));
    await ensureInDepartment(req, 'faculty', rows.map(r => r.faculty_id));
    await ensureInTerm(req, req.params.termId, rows.map(r => r.division_id));
  };
  app.get(`/terms/:termId/${route}`, wrap(async (req, res) => {
    await termOf(req, req.params.termId);
    res.json(check(await admin.from(table).select('*').eq('term_id', req.params.termId).order(order), `Loading ${route}`));
  }));
  app.post(`/terms/:termId/${route}`, requireStaff, wrap(async (req, res) => {
    await termOf(req, req.params.termId);
    const rows = rowsOf(req.body).map(b => ({ ...pick(b, fields), term_id: req.params.termId }));
    await validate(req, rows);
    res.status(201).json(check(await admin.from(table).insert(rows).select(), `Adding ${route}`));
  }));
  app.patch(`/terms/:termId/${route}/:id`, requireStaff, wrap(async (req, res) => {
    await termOf(req, req.params.termId);
    const changes = pick(req.body, fields);
    await validate(req, [changes]);
    const row = check(await admin.from(table).update(changes).eq('id', req.params.id).eq('term_id', req.params.termId).select().maybeSingle(), `Updating ${route}`);
    if (!row) throw new HttpError(404, 'Not found.');
    res.json(row);
  }));
  app.delete(`/terms/:termId/${route}/:id`, requireStaff, wrap(async (req, res) => {
    await termOf(req, req.params.termId);
    const rows = check(await admin.from(table).delete().eq('id', req.params.id).eq('term_id', req.params.termId).select('id'), `Deleting ${route}`);
    if (!rows.length) throw new HttpError(404, 'Not found.');
    res.status(204).end();
  }));
}

// ---------------------------------------------------------------- Excel import
app.post('/terms/:termId/import', requireStaff, wrap(async (req, res) => {
  const term = await termOf(req, req.params.termId);
  if (!req.body.fileBase64) throw new HttpError(400, 'Please choose an Excel file.');
  const buffer = Buffer.from(String(req.body.fileBase64).replace(/^data:.*?;base64,/, ''), 'base64');
  res.json(await importWorkbook(term, req.user, { buffer, divisions: req.body.divisions, fileName: req.body.fileName }));
}));

// ---------------------------------------------------------------- generation (3 options) and results
app.post('/terms/:termId/generate', requireStaff, wrap(async (req, res) => {
  const term = await termOf(req, req.params.termId);
  const run = await startGeneration(term, req.user, { solutionCount: req.body?.solutionCount, timeLimitSeconds: req.body?.timeLimitSeconds });
  res.status(202).json({ runId: run.id, status: run.status });
}));
app.get('/terms/:termId/runs', requireStaff, wrap(async (req, res) => {
  await termOf(req, req.params.termId);
  res.json(check(await admin.from('generation_runs').select('id, status, solution_count, failure_stage, created_at, started_at, finished_at, created_by').eq('term_id', req.params.termId).order('created_at', { ascending: false }).limit(50), 'Loading runs'));
}));
app.get('/runs/:id', requireStaff, wrap(async (req, res) => {
  const run = check(await admin.from('generation_runs').select('id, term_id, status, solution_count, failure_stage, errors, warnings, selection, stats, created_at, started_at, finished_at').eq('id', req.params.id).maybeSingle(), 'Loading run');
  if (!run) throw new HttpError(404, 'Run not found.');
  await termOf(req, run.term_id);
  run.solutions = check(await admin.from('timetable_solutions').select('*').eq('run_id', run.id).order('rank'), 'Loading options');
  res.json(run);
}));
app.get('/solutions/:id/entries', requireStaff, wrap(async (req, res) => {
  await solutionOf(req, req.params.id);
  res.json(check(await admin.from('timetable_entries').select('*').eq('solution_id', req.params.id).order('day').order('start_time'), 'Loading classes'));
}));

// ---------------------------------------------------------------- choose, approve, publish
app.post('/solutions/:id/approve', requireStaff, wrap(async (req, res) => {
  const s = await solutionOf(req, req.params.id);
  if (!s.audit_passed) throw new HttpError(400, 'Only a timetable that passed the audit can be approved.');
  const pub = check(await admin.from('timetable_publications').insert({ term_id: s.generation_runs.term_id, solution_id: s.id, status: 'approved', approved_by: req.user.id }).select().single(), 'Approving');
  await log(req, 'approve', 'timetable_solutions', s.id, { label: s.label });
  res.status(201).json(pub);
}));
app.post('/publications/:id/publish', requireStaff, wrap(async (req, res) => {
  const pub = check(await admin.from('timetable_publications').select('*').eq('id', req.params.id).maybeSingle(), 'Loading publication');
  if (!pub) throw new HttpError(404, 'Not found.');
  await termOf(req, pub.term_id);
  check(await admin.from('timetable_publications').update({ status: 'archived' }).eq('term_id', pub.term_id).eq('status', 'published'), 'Archiving previous timetable');
  const out = check(await admin.from('timetable_publications').update({ status: 'published', published_by: req.user.id, published_at: new Date().toISOString() }).eq('id', pub.id).select().single(), 'Publishing');
  await log(req, 'publish', 'timetable_publications', pub.id, {});
  res.json(out);
}));
app.get('/terms/:termId/publications', wrap(async (req, res) => {
  await termOf(req, req.params.termId);
  res.json(check(await admin.from('timetable_publications').select('*, timetable_solutions(label, score)').eq('term_id', req.params.termId).order('approved_at', { ascending: false }), 'Loading publications'));
}));

// The published timetable, filtered by role: staff all, faculty their classes, students their division.
app.get('/timetable', wrap(async (req, res) => {
  const term = req.query.termId ? await termOf(req, req.query.termId) : await activeTerm(req);
  const pub = check(await admin.from('timetable_publications').select('*').eq('term_id', term.id).eq('status', 'published').maybeSingle(), 'Loading published timetable');
  if (!pub) return res.json({ term, published: false, entries: [] });
  let q = admin.from('timetable_entries').select('*').eq('solution_id', pub.solution_id);
  if (req.user.role === 'faculty') {
    if (!req.user.faculty_id) throw new HttpError(403, 'Your account is not linked to a teacher yet.');
    q = q.contains('faculty_ids', [req.user.faculty_id]);
  } else if (req.user.role === 'student') {
    if (!req.user.division_id) throw new HttpError(403, 'Your account is not linked to a division yet.');
    q = q.eq('division_id', req.user.division_id);
  }
  res.json({ term, published: true, publishedAt: pub.published_at, entries: check(await q.order('day').order('start_time'), 'Loading timetable') });
}));

// ---------------------------------------------------------------- errors
app.use((req, res) => res.status(404).json({ error: 'Unknown API route.' }));
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  const status = err.status || (err.type === 'entity.too.large' ? 413 : err.type === 'entity.parse.failed' ? 400 : 500);
  if (status >= 500) console.error('[api/v1]', err);
  res.status(status).json({ error: status >= 500 ? 'Unexpected server error.' : err.message, ...(err.details ? { details: err.details } : {}) });
});

module.exports = app;
