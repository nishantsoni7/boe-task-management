-- 20271052000000_sales_negotiation_value_only.sql
--
-- Sales, Lead Board: moving a lead to Negotiation asks for the approximate order value and nothing else (owner,
-- 2026-12-23: "it should ask for approximate amount of the order value. That's the only thing which is required").
--
--   * No logged quotation, no timeline, and no requirement or first contact for this one move, also for a lead that
--     skips the stages before it.
--   * A lead that already has its value moves without a question.
--   * Potential Clients and Converted ask what they asked before. A logged quotation is still recorded as before; it is
--     only no longer required.
--
-- WRITE: nothing at apply time. move_sales_lead is re-issued from its 20270728000100 definition: no table, column,
--   constraint or data changes. A same-day verified backup is enough.
--
-- ROLLBACK: re-run the 20270728000100 definition of public.move_sales_lead.

create or replace function public.move_sales_lead(
  p_id uuid, p_to text, p_expected_from text,
  p_reason text default null, p_note text default null, p_next_step text default null, p_next_due date default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid;
  v_row public.sales_leads := public.sales_lead_for_work(p_id);
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_rank integer := case p_to when 'new' then 1 when 'under_process' then 2 when 'visit_meeting' then 2 when 'potential' then 3 when 'negotiation' then 4 when 'converted' then 5 else 0 end;
  v_from_rank integer := case v_row.stage when 'new' then 1 when 'under_process' then 2 when 'visit_meeting' then 2 when 'potential' then 3 when 'negotiation' then 4 else 0 end;
  v_missing text[] := '{}';
  v_closing boolean := p_to in ('converted', 'dead');
  v_reopening boolean := v_row.stage in ('converted', 'dead') and p_to not in ('converted', 'dead');
  v_step text := coalesce(nullif(btrim(p_next_step), ''), v_row.next_step);
  v_due date := coalesce(p_next_due, v_row.next_due_on);
begin
  v_uid := auth.uid();
  if p_to not in ('new', 'under_process', 'visit_meeting', 'potential', 'negotiation', 'follow_up_later', 'converted', 'dead') then
    raise exception 'SALES_INVALID: Choose a stage.';
  end if;
  if v_row.stage is distinct from p_expected_from then
    raise exception 'SALES_CHANGED: This lead has moved since you opened it. The board has been refreshed.';
  end if;
  if v_row.stage = p_to then return jsonb_build_object('status', 'unchanged', 'lead', public.sales_lead_row(v_row)); end if;

  if p_to = 'dead' and p_reason is null then raise exception 'SALES_INVALID: Choose why this lead is dead.'; end if;
  if p_to = 'dead' and p_reason = 'other' and nullif(btrim(p_note), '') is null then
    raise exception 'SALES_INVALID: Say why this lead is dead.';
  end if;
  if p_to = 'follow_up_later' and (p_next_due is null or p_next_due <= v_today) then
    raise exception 'SALES_INVALID: Choose the day to come back to this lead.';
  end if;

  -- Only a step past the furthest stage this lead ever reached is checked, so going back to where it has already been
  -- (Undo, or out of Follow up later) never asks again. Converted asks for contact, requirement and value.
  if v_rank > greatest(v_from_rank, v_row.furthest_rank) and v_rank >= 2 and not v_reopening then
    -- Unanswered calls are not contact. Only leaving New asks, so a lead imported further along is not held back.
    -- Visit / Meeting asks for nothing first (owner, 2026-11-13).
    if v_from_rank <= 1 and p_to not in ('visit_meeting', 'negotiation') and v_row.first_contact_at is null then v_missing := array_append(v_missing, 'contact'); end if;
    if v_rank >= 3 and p_to <> 'negotiation' and v_row.requirement is null then v_missing := array_append(v_missing, 'requirement'); end if;
    -- The approximate value from Negotiation on; it is the only thing a move to Negotiation asks (owner, 2026-12-23).
    if v_rank >= 4 and v_row.expected_value_paise is null then v_missing := array_append(v_missing, 'value'); end if;
    if cardinality(v_missing) > 0 then
      return jsonb_build_object('status', 'needs', 'missing', to_jsonb(v_missing), 'lead', public.sales_lead_row(v_row));
    end if;
  end if;

  update public.sales_leads
  set stage = p_to,
      stage_changed_at = now(),
      next_step = case when v_closing then null else coalesce(v_step, 'Call back') end,
      next_due_on = case when v_closing then null else coalesce(v_due, v_today) end,
      dead_reason = case when p_to = 'dead' then p_reason end,
      dead_note = case when p_to = 'dead' then nullif(btrim(p_note), '') end,
      closed_at = case when v_closing then now() end,
      no_answer_streak = case when v_closing or v_reopening then 0 else no_answer_streak end,
      updated_at = now()
  where id = p_id
  returning * into v_row;

  insert into public.sales_lead_events (lead_id, kind, detail, actor)
  values (p_id, 'moved', p_expected_from || '>' || p_to, v_uid);
  return jsonb_build_object('status', 'moved', 'lead', public.sales_lead_row(v_row));
exception
  when check_violation then raise exception 'SALES_INVALID: Check the details and try again.';
end;
$$;


-- Same grants as before (create or replace keeps them); checked anyway.
do $$
declare v_def text := pg_get_functiondef('public.move_sales_lead(uuid, text, text, text, text, text, date)'::regprocedure);
begin
  if position('''quotation''' in v_def) > 0 or position('''timeline''' in v_def) > 0 or position('''quantity''' in v_def) > 0 then
    raise exception 'SALES_GATES: a move still asks for the quotation, the timeline or the quantity';
  end if;
  if position('if v_rank >= 4 and v_row.expected_value_paise is null' in v_def) = 0 then
    raise exception 'SALES_GATES: Negotiation no longer asks for the value';
  end if;
  if position('if v_rank >= 3 and p_to <> ''negotiation'' and v_row.requirement is null' in v_def) = 0 then
    raise exception 'SALES_GATES: the requirement rule is not the expected one';
  end if;
  if has_function_privilege('anon', 'public.move_sales_lead(uuid, text, text, text, text, text, date)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.move_sales_lead(uuid, text, text, text, text, text, date)', 'EXECUTE') then
    raise exception 'SALES_GATES: move_sales_lead lost or gained a grant';
  end if;
end $$;
