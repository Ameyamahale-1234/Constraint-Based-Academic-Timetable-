/**
 * Username + password login backed by Supabase Auth.
 *
 * Supabase Auth identifies users by email, so a plain username such as "coordinator" is stored as
 * "coordinator@<CLASSSYNC_LOGIN_DOMAIN>" (default classsync.local). No emails are ever sent to it.
 * Passwords are kept (hashed) by Supabase; the role and department come from public.profiles.
 */
const { createClient } = require('@supabase/supabase-js');
const { admin, check, SUPABASE_URL, SUPABASE_ANON_KEY } = require('./supabase');
const { HttpError } = require('./auth');

const LOGIN_DOMAIN = process.env.CLASSSYNC_LOGIN_DOMAIN || 'classsync.local';
const toEmail = username => {
  const u = String(username || '').trim().toLowerCase();
  return u.includes('@') ? u : `${u}@${LOGIN_DOMAIN}`;
};
const toUsername = email => String(email || '').replace(`@${LOGIN_DOMAIN}`, '');

// A fresh client per request, so sessions of different users never mix.
const authClient = () => createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

async function sessionReply(session, user) {
  const profile = check(await admin.from('profiles').select('full_name, role, department_id, faculty_id, division_id').eq('id', user.id).maybeSingle(), 'Loading profile');
  if (!profile) throw new HttpError(403, 'This account has no profile yet. Ask the administrator.');
  return {
    token: session.access_token,
    refreshToken: session.refresh_token,
    expiresAt: session.expires_at,
    user: {
      username: toUsername(user.email),
      name: profile.full_name || toUsername(user.email),
      // 'admin' uses the coordinator screens in the web app.
      role: profile.role === 'admin' ? 'coordinator' : profile.role,
    },
  };
}

async function login(username, password) {
  if (!String(username || '').trim() || !password) throw new HttpError(400, 'Enter your username and password.');
  const { data, error } = await authClient().auth.signInWithPassword({ email: toEmail(username), password: String(password) });
  if (error || !data?.session) {
    if (error?.status === 429) throw new HttpError(429, 'Too many sign-in attempts. Please wait a minute and try again.');
    throw new HttpError(401, 'Wrong username or password.');
  }
  return sessionReply(data.session, data.user);
}

async function refresh(refreshToken) {
  if (!refreshToken) throw new HttpError(401, 'Please sign in again.');
  const { data, error } = await authClient().auth.refreshSession({ refresh_token: String(refreshToken) });
  if (error || !data?.session) throw new HttpError(401, 'Your session has expired. Please sign in again.');
  return sessionReply(data.session, data.user);
}

module.exports = { login, refresh, toEmail, toUsername, LOGIN_DOMAIN };
