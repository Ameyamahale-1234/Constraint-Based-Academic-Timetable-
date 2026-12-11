-- =====================================================================
-- ClassSync - allow deleting a whole term or department.
--
-- Deleting a term removes its generation runs -> options -> classes, while the
-- term's divisions (and the department's courses/rooms) set the same classes'
-- links to NULL. Postgres then checked a class against an option that was
-- already deleted and refused. Checking these links at the END of the
-- transaction fixes this; a published option still cannot be deleted on its own.
-- =====================================================================

alter table public.timetable_entries drop constraint timetable_entries_solution_id_fkey;
alter table public.timetable_entries add constraint timetable_entries_solution_id_fkey
  foreign key (solution_id) references public.timetable_solutions(id) on delete cascade deferrable initially deferred;

alter table public.timetable_publications drop constraint timetable_publications_solution_id_fkey;
alter table public.timetable_publications add constraint timetable_publications_solution_id_fkey
  foreign key (solution_id) references public.timetable_solutions(id) on delete no action deferrable initially deferred;
