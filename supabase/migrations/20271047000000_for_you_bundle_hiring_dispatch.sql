-- Page speed: two more of the Modules For you column's reads join for_you_bundle (owner, 2026-12-21: "Build step 2").
-- The column already asks for the company settings, the person's choices, cash handovers, cash on its way, returned
-- PIs and flagged PIs in one call (20270730000000). The hiring rounds the person sits on (my_hiring_interviews) and
-- the Dispatch plan card reads (dispatch_plan_for_you) were still one request each; when they start in the same
-- moment as the other gated reads they now travel in that same call.
--
-- Changes:
--   1. for_you_bundle gains two parts, 'hiring_interviews' and 'dispatch_plan'. Each runs the SAME existing function
--      the browser called (both STABLE, read-only, each checks auth.uid() itself) and returns { part: { data } }.
--      Everything else in the function is exactly as in 20270730000000: SECURITY INVOKER, one IF per part, a part
--      that raises is LEFT OUT and the browser asks for that part on its own.
-- No table or data changes: no backup needed. The browser falls back to the separate reads when a part is missing.
--
-- Rollback: re-run 20270730000000_for_you_bundle.sql (create or replace puts the six-part body back).

begin;

create or replace function public.for_you_bundle(
  p_parts             text[],
  p_choices_user      uuid   default null,
  p_handover_statuses text[] default null
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  v_out  jsonb := '{}'::jsonb;
  v_part text;
  v_data jsonb;
begin
  foreach v_part in array coalesce(p_parts, '{}'::text[]) loop
    -- One IF per part (not one CASE): a statement is planned when it first runs, so a missing function only
    -- fails its own part.
    begin
      if v_part = 'modes' then
        select coalesce(jsonb_agg(jsonb_build_object('item_key', s.item_key, 'mode', s.mode)), '[]'::jsonb)
          into v_data from public.for_you_item_settings s;
      elsif v_part = 'choices' then
        select jsonb_build_object('hidden_items', p.hidden_items)
          into v_data from public.user_for_you_preferences p where p.user_id = p_choices_user;
      elsif v_part = 'handovers' then
        v_data := public.finance_handover_list(p_handover_statuses, false, 100, 0, null);
      elsif v_part = 'unclosed' then
        v_data := public.finance_unclosed_funds();
      elsif v_part = 'returned' then
        v_data := public.my_returned_pis();
      elsif v_part = 'flagged' then
        v_data := public.my_flagged_pis();
      elsif v_part = 'hiring_interviews' then
        v_data := public.my_hiring_interviews();
      elsif v_part = 'dispatch_plan' then
        v_data := public.dispatch_plan_for_you();
      else
        continue;
      end if;
      v_out := v_out || jsonb_build_object(v_part, jsonb_build_object('data', v_data));
    exception when others then
      null; -- left out: the browser asks for this part on its own
    end;
  end loop;
  return v_out;
end $$;

revoke all on function public.for_you_bundle(text[], uuid, text[]) from public, anon;
grant execute on function public.for_you_bundle(text[], uuid, text[]) to authenticated;

comment on function public.for_you_bundle(text[], uuid, text[]) is
  'Modules For you column: its separate reads in one request, each run as the caller (security invoker); a part that fails is left out. 20270730000000, hiring + dispatch plan 20271047000000.';

do $$
begin
  if has_function_privilege('anon', 'public.for_you_bundle(text[], uuid, text[])', 'execute') then
    raise exception 'for_you_bundle: must not be open to anon';
  end if;
  if (select p.prosecdef from pg_proc p where p.oid = 'public.for_you_bundle(text[], uuid, text[])'::regprocedure) then
    raise exception 'for_you_bundle: must run as the caller (security invoker)';
  end if;
  if not has_function_privilege('authenticated', 'public.for_you_bundle(text[], uuid, text[])', 'execute') then
    raise exception 'for_you_bundle: signed-in people must be able to call it';
  end if;
  -- The two new parts stand on functions that already exist and are read-only.
  if exists (
    select 1 from pg_proc p
    where p.oid in ('public.my_hiring_interviews()'::regprocedure, 'public.dispatch_plan_for_you()'::regprocedure)
      and p.provolatile <> 's'
  ) then
    raise exception 'for_you_bundle: hiring + dispatch plan reads must be STABLE';
  end if;
end $$;

commit;
