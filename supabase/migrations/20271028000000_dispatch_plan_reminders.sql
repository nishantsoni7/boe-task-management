-- Dispatch plan, piece 2 (owner, 16 Dec 2026): two For you reminders.
--   * A planner (orders.plan_dispatch) is reminded once the open month has
--     ended (IST) until it is closed on Track.
--   * A person granted orders.view_dispatch_plan is reminded when the newest
--     pending sheet was uploaded more than 7 days ago.
-- Track and Close month themselves need no SQL: closing is a change to the
-- plan, saved through dispatch_plan_save like every other.
--
-- KIND: replaces ONE read-only function (same signature, same return type).
-- No table, no row, no grant changes.
--
-- dispatch_plan_for_you() keeps its old answer (due / version / changedAt for
-- "plan changed") and adds two keys:
--   closeMonth  the open month, "2026-12", when it has ended and the caller may plan
--   sheetAt     the newest sheet's upload time, when it is over 7 days old and the
--               caller is granted view_dispatch_plan
--
-- ROLLBACK: re-run the dispatch_plan_for_you() body from
-- 20271027000000_dispatch_plan.sql (the client reads the new keys only if present).

do $dep$
begin
  if to_regprocedure('public.dispatch_plan_for_you()') is null
     or to_regclass('public.dispatch_plan_book') is null
     or to_regclass('public.dispatch_plan_sheets') is null
     or to_regclass('public.dispatch_plan_seen') is null then
    raise exception 'DEPENDENCY MISSING: 20271027000000_dispatch_plan.sql must be applied first';
  end if;
end $dep$;

create or replace function public.dispatch_plan_for_you()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  with me as (
    select auth.uid() as uid,
           auth.uid() is not null and coalesce(public.module_entry_open('orders'), false) as open
  ), who as (
    select uid,
           open and public.user_holds_permission(uid, 'orders', 'view_dispatch_plan') as viewer,
           open and public.actor_has_module_permission('orders', 'plan_dispatch') as planner
    from me
  )
  select jsonb_strip_nulls(jsonb_build_object(
    'due', w.viewer and b.shared_version > 0 and coalesce(s.seen_version, 0) < b.shared_version,
    'version', case when w.viewer and b.shared_version > 0 and coalesce(s.seen_version, 0) < b.shared_version then b.shared_version end,
    'changedAt', case when w.viewer and b.shared_version > 0 and coalesce(s.seen_version, 0) < b.shared_version then b.updated_at end,
    'closeMonth', case when w.planner and coalesce(b.state->>'open', '') ~ '^\d{4}-\d{2}$'
                         and b.state->>'open' < to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM')
                       then b.state->>'open' end,
    'sheetAt', case when w.viewer and l.uploaded_at < now() - interval '7 days' then l.uploaded_at end
  ))
  from public.dispatch_plan_book b
  cross join who w
  left join public.dispatch_plan_seen s on s.user_id = w.uid
  left join lateral (select uploaded_at from public.dispatch_plan_sheets order by uploaded_at desc limit 1) l on true
  where b.id;
$fn$;
revoke all on function public.dispatch_plan_for_you() from public, anon;
grant execute on function public.dispatch_plan_for_you() to authenticated, service_role;

do $assert$
begin
  if not (select prosecdef and provolatile = 's' from pg_proc where oid = 'public.dispatch_plan_for_you()'::regprocedure) then
    raise exception 'ASSERT: dispatch_plan_for_you must stay SECURITY DEFINER and STABLE';
  end if;
  if has_function_privilege('anon', 'public.dispatch_plan_for_you()', 'execute') then
    raise exception 'ASSERT: anon must not call dispatch_plan_for_you';
  end if;
  -- Called with no signed-in person it answers "nothing due" and nothing else.
  if public.dispatch_plan_for_you() <> '{"due": false}'::jsonb then
    raise exception 'ASSERT: dispatch_plan_for_you without a caller must answer {"due": false}, got %', public.dispatch_plan_for_you();
  end if;
end $assert$;
