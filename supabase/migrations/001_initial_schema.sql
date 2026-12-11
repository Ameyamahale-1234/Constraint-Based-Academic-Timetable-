-- =====================================================================
-- ClassSync - initial database schema (Supabase / PostgreSQL 15+)
--
--   Users & access      : departments, profiles (role per login user)
--   Academic data       : academic_terms, faculty, faculty_availability,
--                         courses, rooms, divisions, batches, time_slots,
--                         teaching_assignments
--   Timetable generation: generation_runs, timetable_solutions (the 3 options),
--                         timetable_entries, timetable_publications
--   History             : activity_log
--   Files               : storage buckets "imports" (Excel) and "exports" (PDF)
--
-- Security: Row Level Security on every table.
--   admin / coordinator -> manage their department's data and timetables
--   faculty             -> read published timetables they teach in
--   student             -> read the published timetable of their division
-- The ClassSync server uses the service-role key (bypasses RLS) to save generated timetables.
-- =====================================================================

-- ---------------------------------------------------------------- types
create type public.user_role          as enum ('admin', 'coordinator', 'faculty', 'student');
create type public.course_type        as enum ('theory', 'lab', 'project');
create type public.room_type          as enum ('classroom', 'lab');
create type public.weekday            as enum ('MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN');
create type public.run_status         as enum ('queued', 'running', 'succeeded', 'failed');
create type public.publication_status as enum ('approved', 'published', 'archived');

-- ---------------------------------------------------------------- departments & terms
create table public.departments (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,
  name        text not null,
  created_at  timestamptz not null default now()
);

create table public.academic_terms (
  id             uuid primary key default gen_random_uuid(),
  department_id  uuid not null references public.departments(id) on delete cascade,
  name           text not null,                       -- e.g. '2026-27 Odd semester'
  starts_on      date,
  ends_on        date,
  is_active      boolean not null default false,
  created_at     timestamptz not null default now(),
  unique (department_id, name),
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);
create unique index one_active_term_per_department on public.academic_terms (department_id) where is_active;

-- ---------------------------------------------------------------- teachers
create table public.faculty (
  id                  uuid primary key default gen_random_uuid(),
  department_id       uuid not null references public.departments(id) on delete cascade,
  code                text,                           -- staff id used in Excel imports
  name                text not null,
  email               text,
  designation         text,
  max_hours_per_day   numeric(4,1) check (max_hours_per_day  > 0),   -- hard rule in E3
  max_hours_per_week  numeric(5,1) check (max_hours_per_week > 0),   -- hard rule in E3
  created_at          timestamptz not null default now(),
  unique (department_id, code)
);
create index on public.faculty (department_id);

-- Times a teacher can NOT teach (hard rule in E3).
create table public.faculty_availability (
  id          uuid primary key default gen_random_uuid(),
  faculty_id  uuid not null references public.faculty(id) on delete cascade,
  day         public.weekday not null,
  start_time  time not null,
  end_time    time not null,
  note        text,
  check (end_time > start_time)
);
create index on public.faculty_availability (faculty_id);

-- ---------------------------------------------------------------- courses & rooms
create table public.courses (
  id             uuid primary key default gen_random_uuid(),
  department_id  uuid not null references public.departments(id) on delete cascade,
  code           text not null,
  name           text not null,
  type           public.course_type not null default 'theory',
  credits        numeric(3,1) not null check (credits > 0),   -- theory: one 1-hour class per credit
  lab_hours      smallint check (lab_hours in (1, 2, 3)),     -- labs: length of the weekly lab
  semester       smallint check (semester between 1 and 12),
  created_at     timestamptz not null default now(),
  unique (department_id, code)
);
create index on public.courses (department_id);

create table public.rooms (
  id             uuid primary key default gen_random_uuid(),
  department_id  uuid not null references public.departments(id) on delete cascade,
  name           text not null,
  type           public.room_type not null default 'classroom',
  capacity       integer check (capacity > 0),
  created_at     timestamptz not null default now(),
  unique (department_id, name)
);
create index on public.rooms (department_id);

-- ---------------------------------------------------------------- divisions, batches, periods
create table public.divisions (
  id          uuid primary key default gen_random_uuid(),
  term_id     uuid not null references public.academic_terms(id) on delete cascade,
  semester    smallint check (semester between 1 and 12),
  name        text not null,                          -- unique per term, e.g. '4A'
  strength    integer check (strength > 0),
  created_at  timestamptz not null default now(),
  unique (term_id, name)
);
create index on public.divisions (term_id);

create table public.batches (
  id           uuid primary key default gen_random_uuid(),
  division_id  uuid not null references public.divisions(id) on delete cascade,
  name         text not null,                         -- e.g. 'A1'
  strength     integer check (strength > 0),
  unique (division_id, name),
  unique (id, division_id)                            -- lets assignments check batch <-> division
);

-- College periods for a term. Empty = E3's default periods.
create table public.time_slots (
  id          uuid primary key default gen_random_uuid(),
  term_id     uuid not null references public.academic_terms(id) on delete cascade,
  day         public.weekday not null,
  start_time  time not null,
  end_time    time not null,
  check (end_time > start_time),
  unique (term_id, day, start_time)
);
create index on public.time_slots (term_id);

-- Who teaches which course to which division (or one batch of it).
create table public.teaching_assignments (
  id           uuid primary key default gen_random_uuid(),
  term_id      uuid not null references public.academic_terms(id) on delete cascade,
  course_id    uuid not null references public.courses(id) on delete cascade,
  faculty_id   uuid not null references public.faculty(id) on delete cascade,
  division_id  uuid not null references public.divisions(id) on delete cascade,
  batch_id     uuid,
  foreign key (batch_id, division_id) references public.batches(id, division_id) on delete cascade,
  unique nulls not distinct (course_id, division_id, batch_id, faculty_id)
);
create index on public.teaching_assignments (term_id);
create index on public.teaching_assignments (faculty_id);

-- ---------------------------------------------------------------- users
create table public.profiles (
  id             uuid primary key references auth.users(id) on delete cascade,
  full_name      text,
  role           public.user_role not null default 'student',
  department_id  uuid references public.departments(id) on delete set null,
  faculty_id     uuid references public.faculty(id) on delete set null,     -- for role 'faculty'
  division_id    uuid references public.divisions(id) on delete set null,   -- for role 'student'
  created_at     timestamptz not null default now()
);

-- Every new login user gets a profile. The role is NEVER taken from sign-up data
-- (a user could otherwise make themselves admin); an admin assigns it.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name) values (new.id, new.raw_user_meta_data ->> 'full_name');
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------- timetable generation
create table public.generation_runs (
  id              uuid primary key default gen_random_uuid(),
  term_id         uuid not null references public.academic_terms(id) on delete cascade,
  created_by      uuid references auth.users(id) on delete set null,
  status          public.run_status not null default 'queued',
  solution_count  smallint not null default 3 check (solution_count between 1 and 5),
  failure_stage   text,                               -- e.g. FEASIBILITY, TIME_LIMIT
  errors          jsonb not null default '[]',
  warnings        jsonb not null default '[]',
  selection       jsonb,                              -- why the recommended option won
  stats           jsonb,
  input_snapshot  jsonb,                              -- the exact data E3 received
  created_at      timestamptz not null default now(),
  started_at      timestamptz,
  finished_at     timestamptz
);
create index on public.generation_runs (term_id, created_at desc);

-- The alternative timetables of a run (normally 3), ranked by quality score.
create table public.timetable_solutions (
  id                           uuid primary key default gen_random_uuid(),
  run_id                       uuid not null references public.generation_runs(id) on delete cascade,
  label                        text not null,         -- 'Option 1'
  rank                         smallint not null,
  score                        numeric not null,      -- lower is better
  breakdown                    jsonb not null,        -- per-measure penalties
  recommended                  boolean not null default false,
  audit_passed                 boolean not null,
  difference_from_recommended  numeric,
  created_at                   timestamptz not null default now(),
  unique (run_id, rank)
);
create unique index one_recommended_per_run on public.timetable_solutions (run_id) where recommended;

-- Every class of a solution. Names are copied so old timetables stay readable after data changes.
create table public.timetable_entries (
  id             uuid primary key default gen_random_uuid(),
  solution_id    uuid not null references public.timetable_solutions(id) on delete cascade,
  session_key    text not null,                       -- E3 session id
  day            public.weekday not null,
  start_time     time not null,
  end_time       time not null,
  course_id      uuid references public.courses(id) on delete set null,
  division_id    uuid references public.divisions(id) on delete set null,
  batch_id       uuid references public.batches(id) on delete set null,
  room_id        uuid references public.rooms(id) on delete set null,
  faculty_ids    uuid[] not null default '{}',
  course_name    text not null,
  course_type    public.course_type not null,
  division_name  text not null,
  batch_name     text,
  room_name      text not null,
  faculty_names  text[] not null default '{}',
  check (end_time > start_time)
);
create index on public.timetable_entries (solution_id);
create index on public.timetable_entries (division_id);
create index on public.timetable_entries using gin (faculty_ids);

-- The option the coordinator chose, approved and published.
create table public.timetable_publications (
  id            uuid primary key default gen_random_uuid(),
  term_id       uuid not null references public.academic_terms(id) on delete cascade,
  solution_id   uuid not null references public.timetable_solutions(id) on delete restrict,
  status        public.publication_status not null default 'approved',
  approved_by   uuid references auth.users(id) on delete set null,
  approved_at   timestamptz not null default now(),
  published_by  uuid references auth.users(id) on delete set null,
  published_at  timestamptz
);
create unique index one_published_per_term on public.timetable_publications (term_id) where status = 'published';

-- ---------------------------------------------------------------- history
create table public.activity_log (
  id          bigint generated always as identity primary key,
  user_id     uuid references auth.users(id) on delete set null,
  action      text not null,                          -- e.g. 'generate', 'approve', 'import'
  entity      text,
  entity_id   uuid,
  details     jsonb,
  created_at  timestamptz not null default now()
);
create index on public.activity_log (created_at desc);

-- ---------------------------------------------------------------- helper functions for security
create function public.app_role() returns public.user_role
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid()
$$;
create function public.app_department() returns uuid
language sql stable security definer set search_path = public as $$
  select department_id from public.profiles where id = auth.uid()
$$;
create function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.app_role() in ('admin', 'coordinator'), false)
$$;
create function public.my_faculty_id() returns uuid
language sql stable security definer set search_path = public as $$
  select faculty_id from public.profiles where id = auth.uid()
$$;
create function public.my_division_id() returns uuid
language sql stable security definer set search_path = public as $$
  select division_id from public.profiles where id = auth.uid()
$$;
create function public.term_department(t uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select department_id from public.academic_terms where id = t
$$;
-- A solution is visible to faculty/students only once it is published.
create function public.solution_published(s uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.timetable_publications where solution_id = s and status = 'published')
$$;

-- ---------------------------------------------------------------- row level security
alter table public.departments            enable row level security;
alter table public.academic_terms         enable row level security;
alter table public.faculty                enable row level security;
alter table public.faculty_availability   enable row level security;
alter table public.courses                enable row level security;
alter table public.rooms                  enable row level security;
alter table public.divisions              enable row level security;
alter table public.batches                enable row level security;
alter table public.time_slots             enable row level security;
alter table public.teaching_assignments   enable row level security;
alter table public.profiles               enable row level security;
alter table public.generation_runs        enable row level security;
alter table public.timetable_solutions    enable row level security;
alter table public.timetable_entries      enable row level security;
alter table public.timetable_publications enable row level security;
alter table public.activity_log           enable row level security;

-- departments: members read their own; admins manage.
create policy dept_read  on public.departments for select to authenticated using (id = public.app_department() or public.app_role() = 'admin');
create policy dept_admin on public.departments for all    to authenticated using (public.app_role() = 'admin') with check (public.app_role() = 'admin');

-- profiles: everyone reads their own; staff read their department; admins manage.
create policy profile_self  on public.profiles for select to authenticated using (id = auth.uid());
create policy profile_staff on public.profiles for select to authenticated using (public.is_staff() and department_id = public.app_department());
create policy profile_admin on public.profiles for all    to authenticated using (public.app_role() = 'admin') with check (public.app_role() = 'admin');

-- department-level data: members read, staff write.
create policy terms_read     on public.academic_terms for select to authenticated using (department_id = public.app_department());
create policy terms_write    on public.academic_terms for all    to authenticated using (public.is_staff() and department_id = public.app_department()) with check (public.is_staff() and department_id = public.app_department());
create policy faculty_read   on public.faculty        for select to authenticated using (department_id = public.app_department());
create policy faculty_write  on public.faculty        for all    to authenticated using (public.is_staff() and department_id = public.app_department()) with check (public.is_staff() and department_id = public.app_department());
create policy courses_read   on public.courses        for select to authenticated using (department_id = public.app_department());
create policy courses_write  on public.courses        for all    to authenticated using (public.is_staff() and department_id = public.app_department()) with check (public.is_staff() and department_id = public.app_department());
create policy rooms_read     on public.rooms          for select to authenticated using (department_id = public.app_department());
create policy rooms_write    on public.rooms          for all    to authenticated using (public.is_staff() and department_id = public.app_department()) with check (public.is_staff() and department_id = public.app_department());

-- teacher availability: staff only.
create policy avail_staff on public.faculty_availability for all to authenticated
  using (public.is_staff() and exists (select 1 from public.faculty f where f.id = faculty_id and f.department_id = public.app_department()))
  with check (public.is_staff() and exists (select 1 from public.faculty f where f.id = faculty_id and f.department_id = public.app_department()));

-- term-level data: members read, staff write.
create policy div_read    on public.divisions            for select to authenticated using (public.term_department(term_id) = public.app_department());
create policy div_write   on public.divisions            for all    to authenticated using (public.is_staff() and public.term_department(term_id) = public.app_department()) with check (public.is_staff() and public.term_department(term_id) = public.app_department());
create policy slot_read   on public.time_slots           for select to authenticated using (public.term_department(term_id) = public.app_department());
create policy slot_write  on public.time_slots           for all    to authenticated using (public.is_staff() and public.term_department(term_id) = public.app_department()) with check (public.is_staff() and public.term_department(term_id) = public.app_department());
create policy ta_staff    on public.teaching_assignments for all    to authenticated using (public.is_staff() and public.term_department(term_id) = public.app_department()) with check (public.is_staff() and public.term_department(term_id) = public.app_department());
create policy batch_read  on public.batches              for select to authenticated
  using (exists (select 1 from public.divisions d where d.id = division_id and public.term_department(d.term_id) = public.app_department()));
create policy batch_write on public.batches              for all    to authenticated
  using (public.is_staff() and exists (select 1 from public.divisions d where d.id = division_id and public.term_department(d.term_id) = public.app_department()))
  with check (public.is_staff() and exists (select 1 from public.divisions d where d.id = division_id and public.term_department(d.term_id) = public.app_department()));

-- generation: staff only.
create policy runs_staff on public.generation_runs for all to authenticated
  using (public.is_staff() and public.term_department(term_id) = public.app_department())
  with check (public.is_staff() and public.term_department(term_id) = public.app_department());
create policy sol_staff on public.timetable_solutions for all to authenticated
  using (public.is_staff() and exists (select 1 from public.generation_runs r where r.id = run_id and public.term_department(r.term_id) = public.app_department()))
  with check (public.is_staff() and exists (select 1 from public.generation_runs r where r.id = run_id and public.term_department(r.term_id) = public.app_department()));

-- timetable entries: staff see all of their department; faculty and students only published ones that concern them.
create policy entry_staff on public.timetable_entries for all to authenticated
  using (public.is_staff() and exists (select 1 from public.timetable_solutions s join public.generation_runs r on r.id = s.run_id
         where s.id = solution_id and public.term_department(r.term_id) = public.app_department()))
  with check (public.is_staff() and exists (select 1 from public.timetable_solutions s join public.generation_runs r on r.id = s.run_id
         where s.id = solution_id and public.term_department(r.term_id) = public.app_department()));
create policy entry_faculty on public.timetable_entries for select to authenticated
  using (public.app_role() = 'faculty' and public.my_faculty_id() = any (faculty_ids) and public.solution_published(solution_id));
create policy entry_student on public.timetable_entries for select to authenticated
  using (public.app_role() = 'student' and division_id = public.my_division_id() and public.solution_published(solution_id));

-- publications: members read, staff write.
create policy pub_read  on public.timetable_publications for select to authenticated using (public.term_department(term_id) = public.app_department());
create policy pub_write on public.timetable_publications for all    to authenticated
  using (public.is_staff() and public.term_department(term_id) = public.app_department())
  with check (public.is_staff() and public.term_department(term_id) = public.app_department());

-- activity log: users add their own entries; staff read.
create policy log_insert on public.activity_log for insert to authenticated with check (user_id = auth.uid());
create policy log_read   on public.activity_log for select to authenticated using (public.is_staff());

-- ---------------------------------------------------------------- file storage
insert into storage.buckets (id, name, public) values ('imports', 'imports', false), ('exports', 'exports', false)
  on conflict (id) do nothing;
create policy files_staff on storage.objects for all to authenticated
  using (bucket_id in ('imports', 'exports') and public.is_staff())
  with check (bucket_id in ('imports', 'exports') and public.is_staff());
