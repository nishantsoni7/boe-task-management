-- 20271038000000_hiring_offers.sql
--
-- Hiring, piece 4b: the offer (owner, 19 Dec 2026: "start piece 4b"). One offer per person, kept on the candidate:
-- the monthly salary offered, the joining date, and offered / accepted / declined (a decline needs a reason).
-- Make staff and the interviewers' For you card need no database change (the card reads my_hiring_interviews).
--
--   * hiring_candidates gains offer_salary, offer_joining_date, offer_status, offer_reason, offer_changed_at.
--   * save_hiring_offer(candidate, p) needs 'edit'. Making an offer moves a person still in the line before Offer
--     (New, Screening, Shortlisted, Interview) to Offer. Accepting or declining moves nobody: Joined, Withdrew or
--     Talent pool stay a person's call on the Stage control.
--   * The history gets an 'offer' line naming what changed, never the salary (as the screening call).
--
-- ROLLBACK (this piece only):
--   drop function public.save_hiring_offer(uuid, jsonb);
--   alter table public.hiring_candidates drop constraint hiring_candidates_offer_reason_pair,
--     drop column offer_salary, drop column offer_joining_date, drop column offer_status, drop column offer_reason,
--     drop column offer_changed_at;
--   delete the 'offer' history rows (append-only trigger disabled first), then restore the kind CHECK of 20271037000000.

do $$
begin
  if to_regclass('public.hiring_interviews') is null then
    raise exception 'DEPENDENCY MISSING: 20271037000000_hiring_interviews must be applied first';
  end if;
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'hiring_candidates' and column_name = 'offer_status') then
    raise exception 'ALREADY APPLIED: hiring_candidates.offer_status already exists';
  end if;
end $$;

alter table public.hiring_candidates
  add column offer_salary       integer check (offer_salary is null or offer_salary between 0 and 10000000),
  add column offer_joining_date date,
  add column offer_status       text check (offer_status is null or offer_status in ('offered','accepted','declined')),
  add column offer_reason       text check (offer_reason is null or length(btrim(offer_reason)) between 1 and 300),
  add column offer_changed_at   timestamptz,
  add constraint hiring_candidates_offer_reason_pair check ((offer_status = 'declined') = (offer_reason is not null));

alter table public.hiring_candidate_events
  drop constraint hiring_candidate_events_kind_check,
  add constraint hiring_candidate_events_kind_check
    check (kind in ('added','edited','files_added','file_removed','imported','stage','opening_added','opening_removed',
                    'screened','interview','offer'));

-- p: salary (rupees a month), joining_date (YYYY-MM-DD), status (offered|accepted|declined), reason (declined only).
create or replace function public.save_hiring_offer(p_candidate_id uuid, p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid     uuid := auth.uid();
  v_old     public.hiring_candidates;
  v_row     public.hiring_candidates;
  v_status  text := nullif(btrim(coalesce(p ->> 'status', '')), '');
  v_reason  text;
  v_date    date;
  v_changed text[];
begin
  perform public.hiring_require('edit');
  if v_status is null or v_status not in ('offered','accepted','declined') then
    raise exception 'HIRING_INVALID: choose offered, accepted or declined' using errcode = '22023';
  end if;
  begin
    v_date := nullif(btrim(coalesce(p ->> 'joining_date', '')), '')::date;
  exception when others then
    raise exception 'HIRING_INVALID: the joining date is not valid' using errcode = '22023';
  end;
  v_reason := case when v_status = 'declined' then public.hiring_txt(p, 'reason', 300, 'Why they declined', true) end;
  select * into v_old from public.hiring_candidates where id = p_candidate_id for update;
  if not found then
    raise exception 'HIRING_NOT_FOUND: that candidate does not exist' using errcode = 'P0002';
  end if;
  update public.hiring_candidates set
    offer_salary = public.hiring_num(p, 'salary', 0, 10000000, 'The salary offered')::integer,
    offer_joining_date = v_date,
    offer_status = v_status,
    offer_reason = v_reason,
    updated_by = v_uid
  where id = p_candidate_id
  returning * into v_row;
  select coalesce(array_agg(k order by k), '{}') into v_changed
    from unnest(array['offer_salary','offer_joining_date','offer_status','offer_reason']) k
   where (to_jsonb(v_old) -> k) is distinct from (to_jsonb(v_row) -> k);
  if cardinality(v_changed) = 0 then
    return jsonb_build_object('status', 'unchanged');
  end if;
  update public.hiring_candidates set offer_changed_at = now() where id = p_candidate_id;
  perform public.hiring_event(p_candidate_id, 'offer', jsonb_build_object('status', v_status, 'fields', to_jsonb(v_changed)), v_uid);
  if v_status = 'offered' and v_row.stage in ('new','screening','shortlisted','interview') then
    update public.hiring_candidates
       set stage = 'offer', stage_reason = null, stage_note = null, stage_changed_at = now(), stage_changed_by = v_uid
     where id = p_candidate_id;
    perform public.hiring_event(p_candidate_id, 'stage',
      jsonb_build_object('from', v_row.stage, 'to', 'offer', 'reason', null, 'note', 'Offer made'), v_uid);
  end if;
  return jsonb_build_object('status', 'saved');
end;
$$;
revoke all on function public.save_hiring_offer(uuid, jsonb) from public, anon;
grant execute on function public.save_hiring_offer(uuid, jsonb) to authenticated;

-- Self-check (executed by the apply).
do $$
begin
  if has_function_privilege('anon', 'public.save_hiring_offer(uuid,jsonb)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.save_hiring_offer(uuid,jsonb)', 'EXECUTE') then
    raise exception 'HIRING_GRANTS: save_hiring_offer must be for signed-in users only';
  end if;
  if (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'hiring_candidates'
        and column_name in ('offer_salary','offer_joining_date','offer_status','offer_reason','offer_changed_at')) <> 5 then
    raise exception 'HIRING_OFFER: the five offer columns are missing';
  end if;
end $$;
