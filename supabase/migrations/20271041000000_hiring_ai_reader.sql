-- 20271041000000_hiring_ai_reader.sql
--
-- Hiring, piece 5: the AI resume reader (owner, 19 Dec 2026: "start piece 5"; read on upload and on a button,
-- Claude Haiku 5.5, the must-have check included). The reading itself happens in the server route
-- /api/hiring/read-resume; this file only keeps what it found.
--
--   * hiring_candidates gains ai_read_at (when the AI last read this person's resume).
--   * hiring_candidate_openings gains fit_for (the opening's must-haves as they were when checked), fit_missing
--     (those the resume does not show) and fit_checked_at. "Fits 4 of 5" = cardinality(fit_for) - cardinality(fit_missing);
--     when the opening's must-haves change, fit_for no longer matches and the screens say "check again".
--   * save_hiring_ai_reading(candidate, p) needs 'edit'. It FILLS ONLY EMPTY BOXES: a value a person typed is never
--     replaced. The name is the one exception: on the first reading of a person with no phone number (a bulk-uploaded
--     resume, named from its file name), the name read from the resume replaces the guess. A phone number already on another
--     candidate is not set; the answer names that candidate instead. A role is added only when the person has none.
--     Nothing here changes a stage, and nothing rejects anyone.
--   * The history gets an 'ai_read' line naming the boxes filled.
--
-- ROLLBACK (this piece only):
--   drop function public.save_hiring_ai_reading(uuid, jsonb);
--   alter table public.hiring_candidates drop column ai_read_at;
--   alter table public.hiring_candidate_openings drop column fit_for, drop column fit_missing, drop column fit_checked_at;
--   delete the 'ai_read' history rows (append-only trigger disabled first), then restore the kind CHECK of 20271038000000.

do $$
begin
  if to_regprocedure('public.save_hiring_offer(uuid,jsonb)') is null then
    raise exception 'DEPENDENCY MISSING: 20271038000000_hiring_offers must be applied first';
  end if;
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'hiring_candidates' and column_name = 'ai_read_at') then
    raise exception 'ALREADY APPLIED: hiring_candidates.ai_read_at already exists';
  end if;
end $$;

alter table public.hiring_candidates add column ai_read_at timestamptz;

alter table public.hiring_candidate_openings
  add column fit_for        text[] check (fit_for is null or cardinality(fit_for) <= 5),
  add column fit_missing    text[] check (fit_missing is null or cardinality(fit_missing) <= 5),
  add column fit_checked_at timestamptz,
  add constraint hiring_candidate_openings_fit_shape check (
    (fit_for is null and fit_missing is null and fit_checked_at is null)
    or (fit_for is not null and fit_missing is not null and fit_checked_at is not null and fit_missing <@ fit_for));

alter table public.hiring_candidate_events
  drop constraint hiring_candidate_events_kind_check,
  add constraint hiring_candidate_events_kind_check
    check (kind in ('added','edited','files_added','file_removed','imported','stage','opening_added','opening_removed',
                    'screened','interview','offer','ai_read'));

-- p: full_name, phone, email, city, current_company, current_job_title, total_experience_years,
--    furniture_experience_years, languages, skills (array of text), summary, role_id (an active role or empty),
--    fits (array of { opening_id, must_haves: [text], missing: [index into must_haves] }).
-- Returns { filled: [field], phone_taken_by: candidate_no | null, fits: number saved }.
create or replace function public.save_hiring_ai_reading(p_candidate_id uuid, p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid     uuid := auth.uid();
  v_old     public.hiring_candidates;
  v_new     public.hiring_candidates;
  v_phone   text;
  v_taken   bigint;
  v_email   text;
  v_skills  text[];
  v_role    uuid;
  v_filled  text[] := '{}';
  v_fit     jsonb;
  v_must    text[];
  v_now     text[];
  v_missing text[];
  v_fits    integer := 0;
  k         text;
begin
  perform public.hiring_require('edit');
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'HIRING_INVALID: nothing to save' using errcode = '22023';
  end if;
  select * into v_old from public.hiring_candidates where id = p_candidate_id for update;
  if not found then
    raise exception 'HIRING_NOT_FOUND: that candidate does not exist' using errcode = 'P0002';
  end if;
  v_new := v_old;

  -- The name: only over a file-name guess (no phone yet, never read before).
  if v_old.phone_e164 is null and v_old.ai_read_at is null and public.hiring_txt(p, 'full_name', 120, 'Name') is not null then
    v_new.full_name := public.hiring_txt(p, 'full_name', 120, 'Name');
  end if;

  -- The phone: only into an empty box, and never a number another candidate already has.
  if v_old.phone_e164 is null and nullif(btrim(coalesce(p ->> 'phone', '')), '') is not null then
    v_phone := public.normalize_lead_phone(btrim(p ->> 'phone'));
    if v_phone is not null then
      select candidate_no into v_taken from public.hiring_candidates where phone_e164 = v_phone and id <> p_candidate_id;
      if v_taken is null then v_new.phone_e164 := v_phone; end if;
    end if;
  end if;

  v_email := lower(public.hiring_txt(p, 'email', 160, 'Email'));
  if v_old.email is null and v_email ~ '^[^@\s]+@[^@\s]+$' then v_new.email := v_email; end if;
  v_new.city := coalesce(v_old.city, public.hiring_txt(p, 'city', 80, 'City'));
  v_new.current_company := coalesce(v_old.current_company, public.hiring_txt(p, 'current_company', 120, 'Company'));
  v_new.current_job_title := coalesce(v_old.current_job_title, public.hiring_txt(p, 'current_job_title', 120, 'Job title'));
  v_new.total_experience_years := coalesce(v_old.total_experience_years,
    round(public.hiring_num(p, 'total_experience_years', 0, 60, 'Experience'), 1));
  v_new.furniture_experience_years := coalesce(v_old.furniture_experience_years,
    round(public.hiring_num(p, 'furniture_experience_years', 0, 60, 'Furniture experience'), 1));
  v_new.languages := coalesce(v_old.languages, public.hiring_txt(p, 'languages', 120, 'Languages'));
  v_new.summary := coalesce(v_old.summary, public.hiring_txt(p, 'summary', 300, 'Summary'));
  if cardinality(v_old.skills) = 0 and jsonb_typeof(p -> 'skills') = 'array' then
    select coalesce(array_agg(s order by n), '{}') into v_skills
      from (select distinct on (lower(btrim(x))) btrim(x) as s, n
              from jsonb_array_elements_text(p -> 'skills') with ordinality as e(x, n)
             where length(btrim(x)) between 1 and 40
             order by lower(btrim(x)), n) d;
    v_new.skills := v_skills[1:30];
  end if;

  foreach k in array array['full_name','phone_e164','email','city','current_company','current_job_title',
                           'total_experience_years','furniture_experience_years','languages','summary','skills'] loop
    if (to_jsonb(v_old) -> k) is distinct from (to_jsonb(v_new) -> k) then v_filled := array_append(v_filled, k); end if;
  end loop;

  update public.hiring_candidates set
    full_name = v_new.full_name, phone_e164 = v_new.phone_e164, email = v_new.email, city = v_new.city,
    current_company = v_new.current_company, current_job_title = v_new.current_job_title,
    total_experience_years = v_new.total_experience_years, furniture_experience_years = v_new.furniture_experience_years,
    languages = v_new.languages, summary = v_new.summary, skills = v_new.skills,
    ai_read_at = now(),
    updated_by = case when cardinality(v_filled) > 0 then v_uid else updated_by end
  where id = p_candidate_id;

  -- A role only when the person has none, and only an active one.
  v_role := case when coalesce(p ->> 'role_id', '') ~ '^[0-9a-fA-F-]{36}$' then (p ->> 'role_id')::uuid end;
  if v_role is not null
     and not exists (select 1 from public.hiring_candidate_roles where candidate_id = p_candidate_id)
     and exists (select 1 from public.hiring_roles r join public.hiring_departments d on d.id = r.department_id
                  where r.id = v_role and r.is_active and d.is_active) then
    insert into public.hiring_candidate_roles (candidate_id, role_id) values (p_candidate_id, v_role);
    v_filled := array_append(v_filled, 'role');
  end if;

  -- The must-have checks: kept only while the opening's list is still the one the AI was shown.
  if jsonb_typeof(p -> 'fits') = 'array' then
    for v_fit in select * from jsonb_array_elements(p -> 'fits') loop
      if coalesce(v_fit ->> 'opening_id', '') !~ '^[0-9a-fA-F-]{36}$' or jsonb_typeof(v_fit -> 'must_haves') <> 'array' then
        continue;
      end if;
      select o.must_haves into v_now
        from public.hiring_openings o
        join public.hiring_candidate_openings co on co.opening_id = o.id and co.candidate_id = p_candidate_id
       where o.id = (v_fit ->> 'opening_id')::uuid;
      if not found or cardinality(v_now) = 0 then continue; end if;
      select coalesce(array_agg(x order by n), '{}') into v_must
        from jsonb_array_elements_text(v_fit -> 'must_haves') with ordinality as e(x, n);
      if v_must is distinct from v_now then continue; end if;
      select coalesce(array_agg(v_now[i::int + 1] order by i::int), '{}') into v_missing
        from (select distinct x as i from jsonb_array_elements_text(coalesce(v_fit -> 'missing', '[]'::jsonb)) as e(x)
               where x ~ '^[0-9]$' and x::int < cardinality(v_now)) m;
      update public.hiring_candidate_openings
         set fit_for = v_now, fit_missing = v_missing, fit_checked_at = now()
       where candidate_id = p_candidate_id and opening_id = (v_fit ->> 'opening_id')::uuid;
      v_fits := v_fits + 1;
    end loop;
  end if;

  if cardinality(v_filled) > 0 then
    perform public.hiring_event(p_candidate_id, 'ai_read',
      jsonb_build_object('fields', to_jsonb(v_filled), 'phone_taken_by', v_taken), v_uid);
  end if;
  return jsonb_build_object('filled', to_jsonb(v_filled), 'phone_taken_by', v_taken, 'fits', v_fits);
end;
$$;
revoke all on function public.save_hiring_ai_reading(uuid, jsonb) from public, anon;
grant execute on function public.save_hiring_ai_reading(uuid, jsonb) to authenticated;

-- Self-check (executed by the apply).
do $$
begin
  if has_function_privilege('anon', 'public.save_hiring_ai_reading(uuid,jsonb)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.save_hiring_ai_reading(uuid,jsonb)', 'EXECUTE') then
    raise exception 'HIRING_GRANTS: save_hiring_ai_reading must be for signed-in users only';
  end if;
  if (select count(*) from information_schema.columns where table_schema = 'public'
        and ((table_name = 'hiring_candidates' and column_name = 'ai_read_at')
          or (table_name = 'hiring_candidate_openings' and column_name in ('fit_for','fit_missing','fit_checked_at')))) <> 4 then
    raise exception 'HIRING_AI_READER: the four new columns are missing';
  end if;
end $$;
