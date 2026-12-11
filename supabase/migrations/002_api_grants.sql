-- =====================================================================
-- ClassSync - table permissions for the Supabase API roles.
--
-- Newer Supabase projects do not grant read/write on new tables automatically.
--   anon           (not logged in)  -> nothing at all
--   authenticated  (logged-in user) -> select/insert/update/delete, still limited row-by-row by RLS
--   service_role   (ClassSync server, secret key) -> full access
-- =====================================================================

revoke all on all tables    in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke truncate, references, trigger on all tables in schema public from authenticated;

grant select, insert, update, delete on all tables    in schema public to authenticated;
grant usage, select                  on all sequences in schema public to authenticated;
grant select, insert, update, delete on all tables    in schema public to service_role;
grant usage, select                  on all sequences in schema public to service_role;

-- Same rules for tables created later by the postgres role.
alter default privileges for role postgres in schema public revoke all on tables    from anon;
alter default privileges for role postgres in schema public revoke all on sequences from anon;
alter default privileges for role postgres in schema public grant select, insert, update, delete on tables    to authenticated, service_role;
alter default privileges for role postgres in schema public grant usage, select                  on sequences to authenticated, service_role;
