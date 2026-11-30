-- Phone alerts: the list of categories a person can mute now holds every category (30 Nov 2026).
--
-- The check on push_preferences.muted_categories (20270425000000) lists seven categories: task, finance, order, asset,
-- attendance_payroll, review, inventory. Sales (20270526000000) was added to the app's list of categories a person can mute
-- WITHOUT being added here, so saving a mute of Sales fails the check and the screen says "Could not save settings". This
-- migration adds 'sales' and the new 'incentive' (piece 3c-B).
--
-- It REPLACES a check constraint on a small table, so it alters a table (take a backup first, by the owner's rule). It only
-- widens what is accepted: every row that passes today passes afterwards, and no row is changed.
--
-- ROLLBACK: re-create the constraint with the seven original categories (first delete any 'sales' or 'incentive' from the
-- lists people saved, or the constraint cannot be added).

do $$
begin
  if not exists (select 1 from pg_constraint
                  where conname = 'push_preferences_muted_categories_check'
                    and conrelid = 'public.push_preferences'::regclass) then
    raise exception 'DEPENDENCY MISSING: the push_preferences check constraint was not found (20270425000000)';
  end if;
end $$;

alter table public.push_preferences drop constraint push_preferences_muted_categories_check;
alter table public.push_preferences add constraint push_preferences_muted_categories_check
  check (muted_categories <@ array['task','finance','order','asset','attendance_payroll','review','inventory','sales','incentive']::text[]);

do $check$
begin
  if not exists (select 1 from pg_constraint
                  where conname = 'push_preferences_muted_categories_check'
                    and conrelid = 'public.push_preferences'::regclass
                    and pg_get_constraintdef(oid) like '%incentive%' and pg_get_constraintdef(oid) like '%sales%') then
    raise exception 'SELF-CHECK: the new mute list is not in place';
  end if;
end $check$;
