-- 20271035000000_hiring_stages.sql
--
-- Hiring, piece 2: stages and sorting (owner, 18 Dec 2026, "start piece 2", choosing "Stages and sorting").
-- Every candidate now stands at one stage of the line, or has left it by one of three exits:
--   the line   new → screening → shortlisted → interview → offer → joined
--   the exits  not_suitable (a reason is required) · talent_pool (good, not now) · withdrew (or never replied)
-- Any stage may move to any other, so a person in the talent pool can come back for the next vacancy. Nothing is
-- deleted: a rejection is a label the search can still find.
--
-- What changes:
--   * hiring_candidates gains stage, stage_reason, stage_note, stage_changed_at, stage_changed_by. Everybody already
--     in the bank starts at 'new'.
--   * hiring_candidate_events accepts the kind 'stage' (from, to, reason, note).
--   * set_hiring_stage(candidate, stage, reason, note): one move, by a Contributor ('edit').
--   * hiring_candidate_list gains the filter `stage` (a stage key, or 'idle') and answers counts.by_stage and
--     counts.idle. 'idle' = not joined and no history line for 24 months: the people the owner agreed to keep for
--     24 months (18 Dec 2026). This piece only LISTS them; nothing is archived or deleted here.
--     shortcut: no delete button, as nobody can be 24 months idle before Dec 2028; build it when the list first fills.
--
-- ROLLBACK (only this piece; piece 1 stays):
--   drop function public.set_hiring_stage(uuid, text, text, text);
--   re-run section 7's hiring_candidate_list from 20271034000000;
--   delete from public.hiring_candidate_events where kind = 'stage';   -- needs the append-only trigger disabled first
--   alter table public.hiring_candidate_events drop constraint hiring_candidate_events_kind_check,
--     add constraint hiring_candidate_events_kind_check check (kind in ('added','edited','files_added','file_removed','imported'));
--   alter table public.hiring_candidates drop constraint hiring_candidates_stage_reason_pair,
--     drop column stage, drop column stage_reason, drop column stage_note, drop column stage_changed_at,
--     drop column stage_changed_by;

do $$
begin
  if to_regclass('public.hiring_candidates') is null or to_regprocedure('public.hiring_require(text)') is null then
    raise exception 'DEPENDENCY MISSING: 20271034000000_hiring_resume_bank must be applied first';
  end if;
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'hiring_candidates' and column_name = 'stage') then
    raise exception 'ALREADY APPLIED: hiring_candidates already has a stage';
  end if;
end $$;

-- ═══ 1. The stage on each candidate ═════════════════════════════════════

alter table public.hiring_candidates
  add column stage text not null default 'new' check (stage in (
    'new','screening','shortlisted','interview','offer','joined','not_suitable','talent_pool','withdrew')),
  add column stage_reason text check (stage_reason is null or stage_reason in (
    'salary_too_high','too_little_experience','wrong_location','no_furniture_experience','poor_communication',
    'did_not_come','changes_jobs_often','failed_trade_test','other')),
  add column stage_note text check (stage_note is null or length(btrim(stage_note)) between 1 and 300),
  add column stage_changed_at timestamptz,
  add column stage_changed_by uuid references public.users(id);
-- A reason belongs to Not suitable, and Not suitable always has one.
alter table public.hiring_candidates
  add constraint hiring_candidates_stage_reason_pair check ((stage = 'not_suitable') = (stage_reason is not null));
create index hiring_candidates_stage_idx on public.hiring_candidates (stage);

alter table public.hiring_candidate_events
  drop constraint hiring_candidate_events_kind_check,
  add constraint hiring_candidate_events_kind_check
    check (kind in ('added','edited','files_added','file_removed','imported','stage'));

-- ═══ 2. Moving a candidate ══════════════════════════════════════════

-- Move one candidate to a stage. p_reason is required for not_suitable (and only there); p_note is optional except
-- with the reason 'other'. Moving to where the person already stands, with the same reason and note, changes
-- nothing. Returns {status: moved|unchanged, stage, stage_reason}.
create or replace function public.set_hiring_stage(p_candidate_id uuid, p_stage text, p_reason text default null,
                                                   p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor  uuid := auth.uid();
  v_c      public.hiring_candidates;
  v_stage  text := btrim(coalesce(p_stage, ''));
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_note   text := nullif(btrim(coalesce(p_note, '')), '');
begin
  perform public.hiring_require('edit');
  if v_stage not in ('new','screening','shortlisted','interview','offer','joined','not_suitable','talent_pool','withdrew') then
    raise exception 'HIRING_INVALID: that is not a stage' using errcode = '22023';
  end if;
  if v_stage = 'not_suitable' and v_reason is null then
    raise exception 'HIRING_INVALID: choose why this person is not suitable' using errcode = '22023';
  end if;
  if v_stage <> 'not_suitable' then
    v_reason := null;
  elsif v_reason not in ('salary_too_high','too_little_experience','wrong_location','no_furniture_experience',
                         'poor_communication','did_not_come','changes_jobs_often','failed_trade_test','other') then
    raise exception 'HIRING_INVALID: that is not a reason on the list' using errcode = '22023';
  end if;
  if v_reason = 'other' and v_note is null then
    raise exception 'HIRING_INVALID: write the reason in a few words' using errcode = '22023';
  end if;
  if length(v_note) > 300 then
    raise exception 'HIRING_INVALID: the note can be at most 300 characters' using errcode = '22023';
  end if;

  select * into v_c from public.hiring_candidates where id = p_candidate_id for update;
  if not found then
    raise exception 'HIRING_NOT_FOUND: that candidate does not exist' using errcode = 'P0002';
  end if;
  if v_c.stage = v_stage and v_c.stage_reason is not distinct from v_reason and v_c.stage_note is not distinct from v_note then
    return jsonb_build_object('status', 'unchanged', 'stage', v_c.stage, 'stage_reason', v_c.stage_reason);
  end if;

  update public.hiring_candidates
     set stage = v_stage, stage_reason = v_reason, stage_note = v_note,
         stage_changed_at = now(), stage_changed_by = v_actor, updated_by = v_actor
   where id = v_c.id;
  perform public.hiring_event(v_c.id, 'stage',
    jsonb_build_object('from', v_c.stage, 'to', v_stage, 'reason', v_reason, 'note', v_note), v_actor);
  return jsonb_build_object('status', 'moved', 'stage', v_stage, 'stage_reason', v_reason);
end;
$$;
revoke all on function public.set_hiring_stage(uuid, text, text, text) from public, anon;
grant execute on function public.set_hiring_stage(uuid, text, text, text) to authenticated;

-- ═══ 3. The list, with stages ═══════════════════════════════════════

-- As in 20271034000000, plus:
--   stage   one stage key, or 'idle' (not joined, and the newest history line is more than 24 months old)
-- Answers {total, counts: {all, unsorted, by_department, stages_all, by_stage: {stage: n}, idle}, rows}. The
-- department counts follow every filter except the department and role; the stage counts follow every filter except
-- the stage. Each row also carries stage, stage_reason and last_activity_at.
create or replace function public.hiring_candidate_list(p_filter jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  f         jsonb := coalesce(p_filter, '{}'::jsonb);
  v_q       text := nullif(lower(btrim(coalesce(f ->> 'q', ''))), '');
  v_terms   text[];
  v_dept    text := nullif(btrim(coalesce(f ->> 'department_id', '')), '');
  v_dept_id uuid;
  v_role_id uuid;
  v_source  text := nullif(btrim(coalesce(f ->> 'source', '')), '');
  v_stage   text := nullif(btrim(coalesce(f ->> 'stage', '')), '');
  v_rating  integer;
  v_exp_min numeric;
  v_exp_max numeric;
  v_sal_max integer;
  v_needs   boolean := coalesce((f ->> 'needs_details')::boolean, false);
  v_from    date;
  v_to      date;
  v_idle    timestamptz := now() - interval '24 months';
  v_sort    text := coalesce(nullif(f ->> 'sort', ''), 'newest');
  v_limit   integer := least(greatest(coalesce((f ->> 'limit')::integer, 50), 1), 200);
  v_offset  integer := greatest(coalesce((f ->> 'offset')::integer, 0), 0);
  v_out     jsonb;
begin
  perform public.hiring_require('view');
  begin
    v_dept_id := case when v_dept is not null and v_dept <> 'unsorted' then v_dept::uuid end;
    v_role_id := nullif(btrim(coalesce(f ->> 'role_id', '')), '')::uuid;
    v_rating  := nullif(f ->> 'rating_min', '')::integer;
    v_exp_min := nullif(f ->> 'exp_min', '')::numeric;
    v_exp_max := nullif(f ->> 'exp_max', '')::numeric;
    v_sal_max := nullif(f ->> 'salary_max', '')::integer;
    v_from    := nullif(f ->> 'from', '')::date;
    v_to      := nullif(f ->> 'to', '')::date;
  exception when others then
    raise exception 'HIRING_INVALID: a filter is not valid' using errcode = '22023';
  end;
  if v_stage is not null and v_stage not in ('new','screening','shortlisted','interview','offer','joined',
                                             'not_suitable','talent_pool','withdrew','idle') then
    raise exception 'HIRING_INVALID: a filter is not valid' using errcode = '22023';
  end if;
  if v_q is not null then
    v_terms := regexp_split_to_array(v_q, '\s+');
  end if;

  with pre as (
    select c.*,
           coalesce((select array_agg(cr.role_id) from public.hiring_candidate_roles cr where cr.candidate_id = c.id), '{}') as role_ids,
           coalesce((select max(e.at) from public.hiring_candidate_events e where e.candidate_id = c.id), c.created_at) as last_at
      from public.hiring_candidates c
     where (v_terms is null or not exists (
              select 1 from unnest(v_terms) t
               where position(t in lower(concat_ws(' ', c.full_name, c.phone_e164, c.email, c.city, c.current_company,
                       c.current_job_title, array_to_string(c.skills, ' '), c.summary, c.notes, c.source_detail, c.languages,
                       c.stage_note,
                       (select string_agg(r.name, ' ') from public.hiring_candidate_roles cr
                          join public.hiring_roles r on r.id = cr.role_id where cr.candidate_id = c.id)))) = 0))
       and (v_source is null or c.source = v_source)
       and (v_rating is null or c.rating >= v_rating)
       and (v_exp_min is null or c.total_experience_years >= v_exp_min)
       and (v_exp_max is null or c.total_experience_years <= v_exp_max)
       and (v_sal_max is null or c.expected_salary is null or c.expected_salary <= v_sal_max)
       and (not v_needs or c.phone_e164 is null)
       and (v_from is null or (c.created_at at time zone 'Asia/Kolkata')::date >= v_from)
       and (v_to is null or (c.created_at at time zone 'Asia/Kolkata')::date <= v_to)
  ),
  -- dep: the department and role filters only; stg: the stage filter only; base: both.
  dep as (
    select pre.* from pre
     where (v_dept is null
            or (v_dept = 'unsorted' and cardinality(pre.role_ids) = 0)
            or (v_dept_id is not null and exists (select 1 from public.hiring_roles r
                                                   where r.id = any(pre.role_ids) and r.department_id = v_dept_id)))
       and (v_role_id is null or v_role_id = any(pre.role_ids))
  ),
  stg as (
    select pre.* from pre
     where v_stage is null
        or (v_stage = 'idle' and pre.stage <> 'joined' and pre.last_at < v_idle)
        or pre.stage = v_stage
  ),
  base as (
    select dep.* from dep where dep.id in (select id from stg)
  ),
  page as (
    select * from base
     order by
       case when v_sort = 'name' then lower(full_name) end asc,
       case when v_sort = 'oldest' then created_at end asc,
       case when v_sort = 'experience' then total_experience_years end desc nulls last,
       case when v_sort = 'rating' then rating end desc nulls last,
       created_at desc
     limit v_limit offset v_offset
  )
  select jsonb_build_object(
    'total', (select count(*) from base),
    'counts', jsonb_build_object(
      'all', (select count(*) from stg),
      'unsorted', (select count(*) from stg where cardinality(stg.role_ids) = 0),
      'by_department', coalesce((
        select jsonb_object_agg(x.department_id, x.n) from (
          select r.department_id, count(distinct stg.id) as n
            from stg join public.hiring_roles r on r.id = any(stg.role_ids)
           group by r.department_id) x), '{}'::jsonb),
      'stages_all', (select count(*) from dep),
      'by_stage', coalesce((select jsonb_object_agg(x.stage, x.n)
                              from (select dep.stage, count(*) as n from dep group by dep.stage) x), '{}'::jsonb),
      'idle', (select count(*) from dep where dep.stage <> 'joined' and dep.last_at < v_idle)),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', pg.id, 'candidate_no', pg.candidate_no, 'full_name', pg.full_name, 'phone', pg.phone_e164,
               'city', pg.city, 'current_company', pg.current_company, 'current_job_title', pg.current_job_title,
               'total_experience_years', pg.total_experience_years, 'expected_salary', pg.expected_salary,
               'rating', pg.rating, 'source', pg.source, 'skills', to_jsonb(pg.skills), 'created_at', pg.created_at,
               'stage', pg.stage, 'stage_reason', pg.stage_reason, 'last_activity_at', pg.last_at,
               'file_count', (select count(*) from public.hiring_candidate_files hf where hf.candidate_id = pg.id),
               'roles', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'department_id', r.department_id)
                                                   order by r.sort_order, r.name)
                                    from public.hiring_roles r where r.id = any(pg.role_ids)), '[]'::jsonb))
             order by
               case when v_sort = 'name' then lower(pg.full_name) end asc,
               case when v_sort = 'oldest' then pg.created_at end asc,
               case when v_sort = 'experience' then pg.total_experience_years end desc nulls last,
               case when v_sort = 'rating' then pg.rating end desc nulls last,
               pg.created_at desc)
        from page pg), '[]'::jsonb)
  ) into v_out;
  return v_out;
end;
$$;
revoke all on function public.hiring_candidate_list(jsonb) from public, anon;
grant execute on function public.hiring_candidate_list(jsonb) to authenticated;

-- ═══ 4. Self-check (executed by the apply) ══════════════════════════════

do $$
declare
  v_fn text;
begin
  if exists (select 1 from public.hiring_candidates where stage <> 'new') then
    raise exception 'HIRING_STAGES: everybody already in the bank must start at new';
  end if;
  foreach v_fn in array array['public.set_hiring_stage(uuid,text,text,text)', 'public.hiring_candidate_list(jsonb)'] loop
    if has_function_privilege('anon', to_regprocedure(v_fn), 'EXECUTE') then
      raise exception 'HIRING_GRANTS: anon can execute %', v_fn;
    end if;
    if not has_function_privilege('authenticated', to_regprocedure(v_fn), 'EXECUTE') then
      raise exception 'HIRING_GRANTS: authenticated cannot execute %', v_fn;
    end if;
  end loop;
  if exists (select 1 from pg_policies
              where schemaname = 'public' and tablename like 'hiring\_%'
                and cmd in ('INSERT','UPDATE','DELETE','ALL') and permissive = 'PERMISSIVE') then
    raise exception 'HIRING_RLS: the hiring tables must have no permissive write policy';
  end if;
end $$;
