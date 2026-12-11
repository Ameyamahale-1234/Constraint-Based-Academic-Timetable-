/**
 * One-time setup: a department, its first (active) term and the first admin login.
 * Safe to run again: existing department/term/user are reused, nothing is deleted.
 *
 *   node scripts/setup.js --email you@college.edu --name "Your Name"
 *        [--password "..."] [--department-code CSE] [--department-name "Computer Science and Engineering"]
 *        [--term "2026-27 Odd semester"]
 *
 * Without --password a strong random password is generated and printed once.
 */
const crypto = require('node:crypto');
const { admin, check, configured } = require('../v1/supabase');

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

async function findUserByEmail(email) {
  for (let page = 1; page < 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const hit = data.users.find(u => (u.email || '').toLowerCase() === email.toLowerCase());
    if (hit || data.users.length < 200) return hit || null;
  }
  return null;
}

(async () => {
  if (!configured) throw new Error('Supabase settings missing in .env');
  const email = arg('email');
  if (!email) throw new Error('Give the admin email: --email you@college.edu');
  const name = arg('name', 'Administrator');
  const code = arg('department-code', 'CSE');
  const deptName = arg('department-name', 'Computer Science and Engineering');
  const termName = arg('term', '2026-27 Odd semester');
  let password = arg('password');

  let dept = check(await admin.from('departments').select('*').eq('code', code).maybeSingle(), 'Finding department');
  if (!dept) dept = check(await admin.from('departments').insert({ code, name: deptName }).select().single(), 'Creating department');
  console.log(`Department: ${dept.name} (${dept.code})`);

  let term = check(await admin.from('academic_terms').select('*').eq('department_id', dept.id).eq('name', termName).maybeSingle(), 'Finding term');
  if (!term) {
    const anyActive = check(await admin.from('academic_terms').select('id').eq('department_id', dept.id).eq('is_active', true), 'Checking active term');
    term = check(await admin.from('academic_terms').insert({ department_id: dept.id, name: termName, is_active: anyActive.length === 0 }).select().single(), 'Creating term');
  }
  console.log(`Term: ${term.name}${term.is_active ? ' (active)' : ''}`);

  let user = await findUserByEmail(email);
  let generated = false;
  if (!user) {
    if (!password) { password = crypto.randomBytes(12).toString('base64url'); generated = true; }
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: name } });
    if (error) throw error;
    user = data.user;
    console.log(`Admin login created: ${email}`);
  } else {
    console.log(`Login already exists: ${email} (password unchanged)`);
  }
  check(await admin.from('profiles').upsert({ id: user.id, full_name: name, role: 'admin', department_id: dept.id }), 'Setting admin role');
  console.log('Role: admin');
  if (generated) console.log(`\nPassword (shown only now, save it): ${password}\n`);
})().catch(e => { console.error('Setup failed:', e.message); process.exit(1); });
