/**
 * Creates the ClassSync login accounts in Supabase Auth and gives each a role in the default department.
 * Safe to run again: existing accounts are kept (password unchanged unless --reset-passwords).
 *
 *   node scripts/createUsers.js                       the three starter accounts (coordinator, faculty, student)
 *   node scripts/createUsers.js --reset-passwords     also set their passwords again
 *   node scripts/createUsers.js --add <username> <password> <coordinator|faculty|student> ["Full name"]
 *
 * Starter passwords are read from .env (never committed): COORDINATOR_PASSWORD, FACULTY_PASSWORD,
 * STUDENT_PASSWORD. A missing one is generated randomly and printed once.
 */
const crypto = require('node:crypto');
const { admin, check, configured } = require('../v1/supabase');
const { ensureDefaultDepartment } = require('../v1/auth');
const { toEmail } = require('../v1/accounts');

const STARTER = [
  { username: 'coordinator', env: 'COORDINATOR_PASSWORD', role: 'coordinator', name: 'Coordinator' },
  { username: 'faculty', env: 'FACULTY_PASSWORD', role: 'faculty', name: 'Faculty' },
  { username: 'student', env: 'STUDENT_PASSWORD', role: 'student', name: 'Student' },
].map(a => {
  const fromEnv = process.env[a.env];
  return { ...a, password: fromEnv || crypto.randomBytes(9).toString('base64url'), generated: !fromEnv };
});
const ROLES = ['admin', 'coordinator', 'faculty', 'student'];

async function findUser(email) {
  for (let page = 1; page < 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const hit = data.users.find(u => (u.email || '').toLowerCase() === email);
    if (hit || data.users.length < 200) return hit || null;
  }
  return null;
}

async function ensureAccount({ username, password, role, name, generated }, departmentId, resetPassword) {
  if (!ROLES.includes(role)) throw new Error(`Unknown role "${role}" (use ${ROLES.join(', ')}).`);
  if (String(password).length < 6) throw new Error(`Password for ${username} must be at least 6 characters.`);
  const email = toEmail(username);
  let user = await findUser(email);
  if (!user) {
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: name, username } });
    if (error) throw new Error(`Creating ${username}: ${error.message}`);
    user = data.user;
    console.log(`created  ${username.padEnd(12)} (${role})${generated ? `  password: ${password}  (save it now)` : ''}`);
  } else if (resetPassword) {
    const { error } = await admin.auth.admin.updateUserById(user.id, { password });
    if (error) throw new Error(`Resetting ${username}: ${error.message}`);
    console.log(`reset    ${username.padEnd(12)} (${role}) password updated${generated ? `: ${password}  (save it now)` : ''}`);
  } else {
    console.log(`exists   ${username.padEnd(12)} (${role}) password unchanged`);
  }
  // The profile row is created by a database trigger; set its role and department.
  check(await admin.from('profiles').upsert({ id: user.id, full_name: name, role, department_id: departmentId }), `Setting role for ${username}`);
}

(async () => {
  if (!configured) throw new Error('Supabase settings missing in .env');
  const departmentId = await ensureDefaultDepartment();
  const args = process.argv.slice(2);
  const add = args.indexOf('--add');
  const accounts = add >= 0
    ? [{ username: args[add + 1], password: args[add + 2], role: args[add + 3], name: args[add + 4] || args[add + 1] }]
    : STARTER;
  if (accounts.some(a => !a.username || !a.password)) throw new Error('Usage: --add <username> <password> <role> ["Full name"]');
  for (const a of accounts) await ensureAccount(a, departmentId, args.includes('--reset-passwords'));
  console.log('Done. Sign in on the ClassSync login page with these usernames.');
})().catch(e => { console.error('Failed:', e.message); process.exit(1); });
