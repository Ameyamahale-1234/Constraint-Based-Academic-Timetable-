/**
 * Supabase connection for the ClassSync server.
 * Settings come from the .env file in the project root (never committed).
 * The server uses the service-role key, which bypasses row level security,
 * so every route below checks the user's role and department itself.
 */
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });
const { createClient } = require('@supabase/supabase-js');

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY } = process.env;
const configured = Boolean(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY);

const admin = configured
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

/** Throws a readable error when a Supabase call failed. */
function check({ data, error }, what = 'Database request') {
  if (error) {
    const e = new Error(`${what} failed: ${error.message}`);
    e.status = error.code === 'PGRST116' ? 404 : error.code === '23505' ? 409 : error.code === '23503' ? 409 : 400;
    throw e;
  }
  return data;
}

module.exports = { admin, check, configured, SUPABASE_URL, SUPABASE_ANON_KEY };
