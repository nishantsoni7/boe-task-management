-- 20271036000000_hiring_openings.sql
--
-- Hiring, piece 3: openings (owner, 18 Dec 2026, "start piece 3"; the plan doc's piece 3 "Vacancies and stages",
-- whose stages shipped as piece 2 in 20271035000000).
--   * hiring_openings            one vacancy: role, seats, urgent or not, salary range, up to five must-haves, target
--                                date, notes, status open / on_hold / closed. Opened, changed and closed by a Manager
--                                ('approve'), as the plan says ("You: open and close vacancies").
--   * hiring_candidate_openings  which candidates are put forward for which opening (a Contributor, 'edit'). A person
--                                may be on several. Their stage stays one per person (piece 2); an opening's counts
--                                are its people grouped by that stage.
--   * hiring_candidates gains will_relocate (yes / no / maybe) and leaving_reason: with expected salary, notice period
--     and furniture experience these are the five screening questions Jasvi asks on the first call.
--     save_hiring_screening writes those five and nothing else.
--   * hiring_candidate_events accepts opening_added, opening_removed and screened.
--   * hiring_candidate_list gains opening_id, not_opening_id and the stage 'not_joined' (for "from your pool").
--
-- ROLLBACK (this piece only):
--   drop function public.save_hiring_opening(uuid, jsonb), public.set_hiring_candidate_opening(uuid, uuid, boolean),
--     public.save_hiring_screening(uuid, jsonb);
--   re-run section 3 of 20271035000000 (hiring_candidate_list);
--   drop table public.hiring_candidate_openings, public.hiring_openings;
--   alter table public.hiring_candidates drop column will_relocate, drop column leaving_reason;
--   delete the three event kinds' rows (append-only trigger disabled first), then restore the kind CHECK of 20271035000000.

do $$
begin
  if to_regprocedure('public.set_hiring_stage(uuid,text,text,text)') is null then
    raise exception 'DEPENDENCY MISSING: 20271035000000_hiring_stages must be applied first';
  end if;
  if to_regclass('public.hiring_openings') is not null then
    raise exception 'ALREADY APPLIED: hiring_openings already exists';
  end if;
end $$;

-- ═══ 1. Tables ══════════════════════════════════════════════

create table public.hiring_openings (
  id            uuid primary key default gen_random_uuid(),
  opening_no    bigint generated always as identity unique,
  role_id       uuid not null references public.hiring_roles(id),
  title         text check (title is null or length(btrim(title)) between 1 and 120),
  seats         integer not null default 1 check (seats between 1 and 99),
  urgent        boolean not null default false,
  salary_min    integer check (salary_min is null or salary_min between 0 and 10000000),
  salary_max    integer check (salary_max is null or salary_max between 0 and 10000000),
  must_haves    text[] not null default '{}' check (cardinality(must_haves) <= 5),
  target_date   date,
  notes         text check (notes is null or length(notes) <= 2000),
  status        text not null default 'open' check (status in ('open','on_hold','closed')),
  closed_at     timestamptz,
  created_by    uuid not null references public.users(id),
  created_at    timestamptz not null default now(),
  updated_by    uuid references public.users(id),
  updated_at    timestamptz not null default now(),
  check (salary_min is null or salary_max is null or salary_min <= salary_max),
  check ((status = 'closed') = (closed_at is not null))
);
create index hiring_openings_status_idx on public.hiring_openings (status, created_at desc);
create trigger hiring_openings_set_updated_at
  before update on public.hiring_openings
  for each row execute function public.set_updated_at();

create table public.hiring_candidate_openings (
  candidate_id  uuid not null references public.hiring_candidates(id),
  opening_id    uuid not null references public.hiring_openings(id),
  added_by      uuid not null references public.users(id),
  added_at      timestamptz not null default now(),
  primary key (candidate_id, opening_id)
);
create index hiring_candidate_openings_opening_idx on public.hiring_candidate_openings (opening_id);

alter table public.hiring_candidates
  add column will_relocate text check (will_relocate is null or will_relocate in ('yes','no','maybe')),
  add column leaving_reason text check (leaving_reason is null or length(btrim(leaving_reason)) between 1 and 300);

alter table public.hiring_candidate_events
  drop constraint hiring_candidate_events_kind_check,
  add constraint hiring_candidate_events_kind_check
    check (kind in ('added','edited','files_added','file_removed','imported','stage','opening_added','opening_removed','screened'));

-- Read-only to the browser, as every hiring table: no write privilege, no write policy, the module gate.
alter table public.hiring_openings enable row level security;
alter table public.hiring_candidate_openings enable row level security;
revoke all on public.hiring_openings, public.hiring_candidate_openings from anon, authenticated, public;
grant select on public.hiring_openings, public.hiring_candidate_openings to authenticated;
create policy hiring_openings_select on public.hiring_openings for select to authenticated using (public.hiring_can_read());
create policy hiring_candidate_openings_select on public.hiring_candidate_openings for select to authenticated using (public.hiring_can_read());
create policy hiring_openings_module_entry_gate on public.hiring_openings as restrictive for all to authenticated
  using (public.module_entry_open('hiring')) with check (public.module_entry_open('hiring'));
create policy hiring_candidate_openings_module_entry_gate on public.hiring_candidate_openings as restrictive for all to authenticated
  using (public.module_entry_open('hiring')) with check (public.module_entry_open('hiring'));

-- ═══ 2. Openings ════════════════════════════════════════════

-- Create (p_id null) or update an opening. p: role_id (required; a switched-off role only if the opening already has
-- it), title, seats, urgent, salary_min, salary_max, must_haves (a list, at most five, each at most 80 characters),
-- target_date (YYYY-MM-DD), notes, status. Every field is replaced on an update: send them all.
create or replace function public.save_hiring_opening(p_id uuid, p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid    uuid := auth.uid();
  v_old    public.hiring_openings;
  v_row    public.hiring_openings;
  v_role   uuid;
  v_status text := coalesce(nullif(btrim(coalesce(p ->> 'status', '')), ''), 'open');
  v_must   text[];
  v_date   date;
  v_min    integer;
  v_max    integer;
begin
  perform public.hiring_require('approve');
  v_min := public.hiring_num(p, 'salary_min', 0, 10000000, 'The lowest salary')::integer;
  v_max := public.hiring_num(p, 'salary_max', 0, 10000000, 'The highest salary')::integer;
  if p_id is not null then
    select * into v_old from public.hiring_openings where id = p_id for update;
    if not found then
      raise exception 'HIRING_NOT_FOUND: that opening does not exist' using errcode = 'P0002';
    end if;
  end if;
  begin
    v_role := nullif(btrim(coalesce(p ->> 'role_id', '')), '')::uuid;
    v_date := nullif(btrim(coalesce(p ->> 'target_date', '')), '')::date;
  exception when others then
    raise exception 'HIRING_INVALID: the role or the target date is not valid' using errcode = '22023';
  end;
  if v_role is null then
    raise exception 'HIRING_INVALID: choose the role this opening is for' using errcode = '22023';
  end if;
  if not exists (select 1 from public.hiring_roles r join public.hiring_departments d on d.id = r.department_id
                  where r.id = v_role and ((r.is_active and d.is_active) or v_role = v_old.role_id)) then
    raise exception 'HIRING_INVALID: that role is not on the list' using errcode = '22023';
  end if;
  if v_status not in ('open','on_hold','closed') then
    raise exception 'HIRING_INVALID: that is not an opening status' using errcode = '22023';
  end if;
  if v_min is not null and v_max is not null and v_min > v_max then
    raise exception 'HIRING_INVALID: the lowest salary is above the highest' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p -> 'must_haves', '[]'::jsonb)) <> 'array' then
    raise exception 'HIRING_INVALID: the must-haves must be a list' using errcode = '22023';
  end if;
  select coalesce(array_agg(t order by n), '{}') into v_must
    from (select btrim(x) as t, min(n) as n
            from jsonb_array_elements_text(coalesce(p -> 'must_haves', '[]'::jsonb)) with ordinality as e(x, n)
           where btrim(x) <> '' group by btrim(x)) m;
  if cardinality(v_must) > 5 then
    raise exception 'HIRING_INVALID: at most five must-haves' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_must) t where length(t) > 80) then
    raise exception 'HIRING_INVALID: a must-have can be at most 80 characters' using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.hiring_openings (role_id, title, seats, urgent, salary_min, salary_max, must_haves, target_date,
                                        notes, status, closed_at, created_by)
    values (v_role, public.hiring_txt(p, 'title', 120, 'The title'),
            coalesce(public.hiring_num(p, 'seats', 1, 99, 'Seats')::integer, 1),
            coalesce((p ->> 'urgent')::boolean, false), v_min, v_max, v_must, v_date,
            public.hiring_txt(p, 'notes', 2000, 'Notes'), v_status,
            case when v_status = 'closed' then now() end, v_uid)
    returning * into v_row;
  else
    update public.hiring_openings set
      role_id = v_role, title = public.hiring_txt(p, 'title', 120, 'The title'),
      seats = coalesce(public.hiring_num(p, 'seats', 1, 99, 'Seats')::integer, 1),
      urgent = coalesce((p ->> 'urgent')::boolean, false), salary_min = v_min, salary_max = v_max,
      must_haves = v_must, target_date = v_date, notes = public.hiring_txt(p, 'notes', 2000, 'Notes'),
      status = v_status,
      closed_at = case when v_status = 'closed' then coalesce(v_old.closed_at, now()) end,
      updated_by = v_uid
    where id = p_id
    returning * into v_row;
  end if;
  return jsonb_build_object('id', v_row.id, 'opening_no', v_row.opening_no, 'status', v_row.status);
end;
$$;
revoke all on function public.save_hiring_opening(uuid, jsonb) from public, anon;
grant execute on function public.save_hiring_opening(uuid, jsonb) to authenticated;

-- Put a candidate forward for an opening (p_on true) or take them off it (false). A closed opening takes nobody new.
-- Repeating either changes nothing. Returns {status: added|removed|unchanged}.
create or replace function public.set_hiring_candidate_opening(p_candidate_id uuid, p_opening_id uuid, p_on boolean)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_op  public.hiring_openings;
begin
  perform public.hiring_require('edit');
  select * into v_op from public.hiring_openings where id = p_opening_id;
  if not found or not exists (select 1 from public.hiring_candidates where id = p_candidate_id) then
    raise exception 'HIRING_NOT_FOUND: that candidate or opening does not exist' using errcode = 'P0002';
  end if;
  if coalesce(p_on, false) then
    if exists (select 1 from public.hiring_candidate_openings where candidate_id = p_candidate_id and opening_id = p_opening_id) then
      return jsonb_build_object('status', 'unchanged');
    end if;
    if v_op.status = 'closed' then
      raise exception 'HIRING_INVALID: this opening is closed' using errcode = '22023';
    end if;
    insert into public.hiring_candidate_openings (candidate_id, opening_id, added_by) values (p_candidate_id, p_opening_id, v_uid);
    perform public.hiring_event(p_candidate_id, 'opening_added', jsonb_build_object('opening_no', v_op.opening_no), v_uid);
    return jsonb_build_object('status', 'added');
  end if;
  delete from public.hiring_candidate_openings where candidate_id = p_candidate_id and opening_id = p_opening_id;
  if not found then
    return jsonb_build_object('status', 'unchanged');
  end if;
  perform public.hiring_event(p_candidate_id, 'opening_removed', jsonb_build_object('opening_no', v_op.opening_no), v_uid);
  return jsonb_build_object('status', 'removed');
end;
$$;
revoke all on function public.set_hiring_candidate_opening(uuid, uuid, boolean) from public, anon;
grant execute on function public.set_hiring_candidate_opening(uuid, uuid, boolean) to authenticated;

-- ═══ 3. The screening call ══════════════════════════════════════

-- The five answers of the first call: expected_salary (rupees a month), notice_period, furniture_experience_years,
-- will_relocate (yes / no / maybe), leaving_reason. Every one is replaced (send all five; empty clears). The history
-- names the fields that changed, never their values. Returns {status: saved|unchanged}.
create or replace function public.save_hiring_screening(p_candidate_id uuid, p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid  uuid := auth.uid();
  v_old  public.hiring_candidates;
  v_row  public.hiring_candidates;
  v_reloc text := nullif(btrim(coalesce(p ->> 'will_relocate', '')), '');
  v_changed text[];
begin
  perform public.hiring_require('edit');
  if v_reloc is not null and v_reloc not in ('yes','no','maybe') then
    raise exception 'HIRING_INVALID: will they relocate must be yes, no or maybe' using errcode = '22023';
  end if;
  select * into v_old from public.hiring_candidates where id = p_candidate_id for update;
  if not found then
    raise exception 'HIRING_NOT_FOUND: that candidate does not exist' using errcode = 'P0002';
  end if;
  update public.hiring_candidates set
    expected_salary = public.hiring_num(p, 'expected_salary', 0, 10000000, 'Expected salary')::integer,
    notice_period = public.hiring_txt(p, 'notice_period', 60, 'Notice period'),
    furniture_experience_years = public.hiring_num(p, 'furniture_experience_years', 0, 60, 'Furniture experience'),
    will_relocate = v_reloc,
    leaving_reason = public.hiring_txt(p, 'leaving_reason', 300, 'Why they are leaving'),
    updated_by = v_uid
  where id = p_candidate_id
  returning * into v_row;
  select coalesce(array_agg(k order by k), '{}') into v_changed
    from unnest(array['expected_salary','notice_period','furniture_experience_years','will_relocate','leaving_reason']) k
   where (to_jsonb(v_old) -> k) is distinct from (to_jsonb(v_row) -> k);
  if cardinality(v_changed) = 0 then
    return jsonb_build_object('status', 'unchanged');
  end if;
  perform public.hiring_event(p_candidate_id, 'screened', jsonb_build_object('fields', to_jsonb(v_changed)), v_uid);
  return jsonb_build_object('status', 'saved');
end;
$$;
revoke all on function public.save_hiring_screening(uuid, jsonb) from public, anon;
grant execute on function public.save_hiring_screening(uuid, jsonb) to authenticated;

-- ═══ 4. The list, with openings ═════════════════════════════════════

-- As in 20271035000000, plus: opening_id (people put forward for that opening), not_opening_id (people NOT on it:
-- "from your pool") and the stage 'not_joined'.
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
  v_open    uuid;
  v_not_open uuid;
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
    v_open    := nullif(btrim(coalesce(f ->> 'opening_id', '')), '')::uuid;
    v_not_open := nullif(btrim(coalesce(f ->> 'not_opening_id', '')), '')::uuid;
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
                                             'not_suitable','talent_pool','withdrew','idle','not_joined') then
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
       and (v_open is null or exists (select 1 from public.hiring_candidate_openings co
                                       where co.candidate_id = c.id and co.opening_id = v_open))
       and (v_not_open is null or not exists (select 1 from public.hiring_candidate_openings co
                                               where co.candidate_id = c.id and co.opening_id = v_not_open))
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
        or (v_stage = 'not_joined' and pre.stage <> 'joined')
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

-- ═══ 5. Self-check (executed by the apply) ══════════════════════════════

do $$
declare
  v_fn text;
begin
  foreach v_fn in array array['public.save_hiring_opening(uuid,jsonb)', 'public.set_hiring_candidate_opening(uuid,uuid,boolean)',
                              'public.save_hiring_screening(uuid,jsonb)', 'public.hiring_candidate_list(jsonb)'] loop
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
  if exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
              where n.nspname = 'public' and c.relname like 'hiring\_%' and c.relkind = 'r' and not c.relrowsecurity) then
    raise exception 'HIRING_RLS: every hiring table must have row level security on';
  end if;
  if has_table_privilege('authenticated', 'public.hiring_openings', 'INSERT')
     or has_table_privilege('authenticated', 'public.hiring_candidate_openings', 'INSERT') then
    raise exception 'HIRING_RLS: the browser must not write openings directly';
  end if;
end $$;
