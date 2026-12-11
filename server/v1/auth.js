/**
 * Login check for /api/v1.
 *
 * Default                 -> real login: the user signs in with username + password (POST /api/v1/auth/login,
 *                            checked by Supabase Auth) and sends "Authorization: Bearer <token>";
 *                            the profile gives role and department.
 * CLASSSYNC_AUTH=demo      -> development only, NO password check: the role is taken from the
 *                            "X-ClassSync-Role" header and everyone uses one default department.
 */
const { admin, check } = require('./supabase');

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const REAL_AUTH = process.env.CLASSSYNC_AUTH !== 'demo';
const DEMO_ROLES = ['coordinator', 'faculty', 'student'];
const DEFAULT_DEPARTMENT = { code: process.env.CLASSSYNC_DEPARTMENT_CODE || 'CSE', name: process.env.CLASSSYNC_DEPARTMENT_NAME || 'Computer Science and Engineering' };
const DEFAULT_TERM = process.env.CLASSSYNC_TERM || '2026-27 Odd semester';

let defaultDepartmentId = null;
/** The department used in no-login mode; created (with an active term) the first time. */
async function ensureDefaultDepartment() {
  if (defaultDepartmentId) return defaultDepartmentId;
  let dept = check(await admin.from('departments').select('id').eq('code', DEFAULT_DEPARTMENT.code).maybeSingle(), 'Finding department');
  if (!dept) {
    const created = await admin.from('departments').insert(DEFAULT_DEPARTMENT).select('id').single();
    dept = created.error?.code === '23505'
      ? check(await admin.from('departments').select('id').eq('code', DEFAULT_DEPARTMENT.code).single(), 'Finding department')
      : check(created, 'Creating department');
  }
  const active = check(await admin.from('academic_terms').select('id').eq('department_id', dept.id).eq('is_active', true).maybeSingle(), 'Finding active term');
  if (!active) {
    const existing = check(await admin.from('academic_terms').select('id').eq('department_id', dept.id).eq('name', DEFAULT_TERM).maybeSingle(), 'Finding term');
    if (existing) check(await admin.from('academic_terms').update({ is_active: true }).eq('id', existing.id), 'Activating term');
    else {
      const t = await admin.from('academic_terms').insert({ department_id: dept.id, name: DEFAULT_TERM, is_active: true });
      if (t.error && t.error.code !== '23505') check(t, 'Creating term');
    }
  }
  defaultDepartmentId = dept.id;
  return dept.id;
}

async function authenticate(req, res, next) {
  try {
    if (!REAL_AUTH) {
      const role = String(req.headers['x-classsync-role'] || '').toLowerCase();
      if (!DEMO_ROLES.includes(role)) throw new HttpError(401, 'Please sign in.');
      req.user = { id: null, role, department_id: await ensureDefaultDepartment(), faculty_id: null, division_id: null, demo: true };
      return next();
    }
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!token) throw new HttpError(401, 'Please sign in.');
    const { data, error } = await admin.auth.getUser(token);
    if (error || !data?.user) throw new HttpError(401, 'Your session has expired. Please sign in again.');
    const profile = check(await admin.from('profiles').select('*').eq('id', data.user.id).maybeSingle(), 'Loading profile');
    if (!profile) throw new HttpError(403, 'Your account has no profile yet. Ask the administrator.');
    req.user = { ...profile, email: data.user.email };
    next();
  } catch (e) { next(e); }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) return next(new HttpError(403, 'You do not have permission to do this.'));
    if (!req.user.department_id) return next(new HttpError(403, 'Your account is not linked to a department yet.'));
    next();
  };
}
const requireStaff = requireRole('admin', 'coordinator');

module.exports = { authenticate, requireRole, requireStaff, HttpError, REAL_AUTH, ensureDefaultDepartment };
