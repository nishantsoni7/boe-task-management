-- 20271034000000_hiring_resume_bank.sql
--
-- Hiring, piece 1: the resume bank (owner, 18 Dec 2026, "Start piece 1" of the Hiring plan).
-- One place that keeps every job applicant for years, sorted by department and role, searchable.
--
--   * hiring_departments       the departments a resume can sit under (Production, Sales, Design, ...)
--   * hiring_roles             the roles inside each department (Carpenter, 3D visualiser, ...)
--   * hiring_candidates        one row per person; the phone number is the key (one candidate per number)
--   * hiring_candidate_roles   which roles a person fits (any number; none = "Not sorted yet")
--   * hiring_candidate_files   resumes, portfolios, photos of work, in the PRIVATE bucket 'hiring-files'
--   * hiring_candidate_events  append-only history: added, edited (which fields, never the values), files, import
--
-- Design (mirrors Vendors, 20270426000000 + 20270429000000):
--   * Every table is read-only to the browser and gated by module_entry_open('hiring').
--   * Every write is a SECURITY DEFINER function that takes the actor from auth.uid().
--   * Access (module key 'hiring', per person in Control Center, nobody by default; the Admin role holds all):
--       view     open the module; read every candidate, file and history line          (Viewer)
--       create   add a candidate, upload resumes, import a portal's Excel/CSV          (Contributor)
--       edit     correct a candidate's details and roles; add or remove files          (Contributor)
--       approve  manage the departments and roles list                                  (Manager)
--   * A file lives at '{candidate id}/{token}-{file name}': the first folder is the candidate, which is what the
--     storage policies read. Orphans (an upload whose save never finished) stay invisible in the app; an `edit`
--     holder may delete any object that no file row names.
--   * Money is whole rupees a month. Every "day" is Asia/Kolkata.
--
-- No table or row that exists today is changed: everything here is new.
--
-- ROLLBACK (nothing else references these objects):
--   drop policy if exists hiring_files_insert on storage.objects;
--   drop policy if exists hiring_files_select on storage.objects;
--   drop policy if exists hiring_files_delete on storage.objects;
--   delete the bucket's objects through the Storage API, then: delete from storage.buckets where id = 'hiring-files';
--   drop table public.hiring_candidate_events, public.hiring_candidate_files, public.hiring_candidate_roles,
--     public.hiring_candidates, public.hiring_roles, public.hiring_departments;
--   drop function public.hiring_can(text), public.hiring_require(text), public.hiring_can_read(),
--     public.hiring_my_access(), public.hiring_txt(jsonb, text, integer, text, boolean),
--     public.hiring_num(jsonb, text, numeric, numeric, text), public.hiring_parse(jsonb),
--     public.hiring_set_roles(uuid, jsonb, uuid), public.hiring_event(uuid, text, jsonb, uuid),
--     public.hiring_file_candidate(text), public.hiring_file_can_read(text), public.hiring_file_can_write(text),
--     public.hiring_file_can_delete(text), public.hiring_events_append_only(),
--     public.save_hiring_candidate(uuid, uuid, jsonb), public.add_hiring_files(uuid, jsonb),
--     public.remove_hiring_file(uuid), public.import_hiring_candidates(text, text, jsonb),
--     public.hiring_candidate_list(jsonb), public.get_hiring_candidate(uuid),
--     public.save_hiring_department(uuid, text, boolean), public.save_hiring_role(uuid, uuid, text, boolean);
--   delete from public.role_permissions / module_permission_actions / permission_modules / app_modules
--     where the module key is 'hiring'.

do $$
begin
  if to_regclass('public.users') is null
     or to_regprocedure('public.module_entry_open(text)') is null
     or to_regprocedure('public.resolve_permission(uuid,text,text)') is null
     or to_regprocedure('public.set_updated_at()') is null
     or to_regprocedure('public.normalize_lead_phone(text)') is null then
    raise exception 'DEPENDENCY MISSING: users, module_entry_open, resolve_permission, set_updated_at and normalize_lead_phone must exist';
  end if;
  if (select count(*) from public.permission_actions where action_key in ('view','create','edit','approve')) <> 4 then
    raise exception 'DEPENDENCY MISSING: the standard actions view, create, edit and approve must exist';
  end if;
  if exists (select 1 from public.permission_modules where module_key = 'hiring') then
    raise exception 'ALREADY APPLIED: the hiring module is already registered';
  end if;
end $$;

-- ═══ 1. Control Center registration ═════════════════════════════════════════
-- Mirrors src/lib/permissions/modules.ts exactly (npm run permissions:check).

insert into public.app_modules
  (module_key, module_name, description, route_path, visibility_type, allowed_department, sort_order)
values
  ('hiring', 'Hiring',
   'Resume bank: every job applicant, sorted by department and role, searchable for years.',
   '/hiring', 'live', null, 125)
on conflict (module_key) do nothing;

insert into public.permission_modules (module_key, display_name, description) values
  ('hiring', 'Hiring',
   'Resume bank: every job applicant, sorted by department and role, searchable for years.')
on conflict (module_key) do nothing;

insert into public.module_permission_actions (module_id, action_id, default_allowed)
select pm.id, pa.id, false
from public.permission_modules pm
join public.permission_actions pa on pa.action_key in ('view','create','edit','approve')
where pm.module_key = 'hiring'
on conflict (module_id, action_id) do nothing;

insert into public.role_permissions (role, module_id, action_id, allowed)
select 'admin', mpa.module_id, mpa.action_id, true
from public.module_permission_actions mpa
join public.permission_modules pm on pm.id = mpa.module_id and pm.module_key = 'hiring'
on conflict (role, module_id, action_id) do nothing;

-- ═══ 2. Tables ══════════════════════════════════════════════════════════════

create table public.hiring_departments (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(btrim(name)) between 1 and 60),
  sort_order  integer not null default 100,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);
create unique index hiring_departments_name_key on public.hiring_departments (lower(btrim(name)));

create table public.hiring_roles (
  id             uuid primary key default gen_random_uuid(),
  department_id  uuid not null references public.hiring_departments(id),
  name           text not null check (length(btrim(name)) between 1 and 80),
  sort_order     integer not null default 100,
  is_active      boolean not null default true,
  created_at     timestamptz not null default now()
);
create unique index hiring_roles_name_key on public.hiring_roles (department_id, lower(btrim(name)));

-- Where an application came from. Kept as a closed list so the later "which source brings people we hire" report
-- can count it; source_detail carries the ad, portal or person by name.
create table public.hiring_candidates (
  id                          uuid primary key default gen_random_uuid(),
  candidate_no                bigint generated always as identity unique,
  submission_id               uuid unique,
  full_name                   text not null check (length(btrim(full_name)) between 1 and 120),
  phone_e164                  text check (phone_e164 is null or phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  email                       text check (email is null or (length(email) <= 160 and position('@' in email) > 1)),
  city                        text check (city is null or length(btrim(city)) between 1 and 80),
  current_company             text check (current_company is null or length(btrim(current_company)) between 1 and 120),
  current_job_title           text check (current_job_title is null or length(btrim(current_job_title)) between 1 and 120),
  total_experience_years      numeric(4,1) check (total_experience_years is null or total_experience_years between 0 and 60),
  furniture_experience_years  numeric(4,1) check (furniture_experience_years is null or furniture_experience_years between 0 and 60),
  current_salary              integer check (current_salary is null or current_salary between 0 and 10000000),
  expected_salary             integer check (expected_salary is null or expected_salary between 0 and 10000000),
  notice_period               text check (notice_period is null or length(btrim(notice_period)) between 1 and 60),
  languages                   text check (languages is null or length(btrim(languages)) between 1 and 120),
  skills                      text[] not null default '{}' check (cardinality(skills) <= 30),
  rating                      smallint check (rating is null or rating between 1 and 5),
  summary                     text check (summary is null or length(summary) <= 300),
  notes                       text check (notes is null or length(notes) <= 4000),
  source                      text not null default 'other' check (source in (
                                'apply_page','website','instagram','facebook','meta_ad','google_form','linkedin',
                                'naukri','indeed','apna','workindia','job_portal','whatsapp','email','walk_in',
                                'referral','consultant','old_resume','other')),
  source_detail               text check (source_detail is null or length(btrim(source_detail)) between 1 and 120),
  -- When the person agreed that BOE may keep their details, and how. Null = no consent recorded yet
  -- (a bulk-uploaded resume, for example), shown as such on the candidate page.
  consent_at                  timestamptz,
  consent_how                 text check (consent_how is null or length(btrim(consent_how)) between 1 and 200),
  created_by                  uuid not null references public.users(id),
  created_at                  timestamptz not null default now(),
  updated_by                  uuid references public.users(id),
  updated_at                  timestamptz not null default now()
);
-- One candidate per number. A person with no number yet (a resume uploaded in bulk) takes no part in this.
create unique index hiring_candidates_phone_key on public.hiring_candidates (phone_e164) where phone_e164 is not null;
create index hiring_candidates_created_idx on public.hiring_candidates (created_at desc);

create trigger hiring_candidates_set_updated_at
  before update on public.hiring_candidates
  for each row execute function public.set_updated_at();

create table public.hiring_candidate_roles (
  candidate_id  uuid not null references public.hiring_candidates(id) on delete cascade,
  role_id       uuid not null references public.hiring_roles(id),
  primary key (candidate_id, role_id)
);
create index hiring_candidate_roles_role_idx on public.hiring_candidate_roles (role_id);

create table public.hiring_candidate_files (
  id            uuid primary key default gen_random_uuid(),
  candidate_id  uuid not null references public.hiring_candidates(id) on delete cascade,
  path          text not null unique check (path like candidate_id::text || '/%'),
  file_name     text not null check (length(btrim(file_name)) between 1 and 200),
  mime_type     text not null,
  size_bytes    integer not null check (size_bytes between 1 and 10485760),
  kind          text not null default 'resume' check (kind in ('resume','portfolio','work_photo','other')),
  uploaded_by   uuid not null references public.users(id),
  created_at    timestamptz not null default now()
);
create index hiring_candidate_files_candidate_idx on public.hiring_candidate_files (candidate_id, created_at);

-- People columns are plain ids (no foreign key): a foreign key's "on delete set null" is an UPDATE the append-only
-- trigger would refuse (the same reason as sales_lead_events).
create table public.hiring_candidate_events (
  id            bigint generated always as identity primary key,
  candidate_id  uuid not null references public.hiring_candidates(id),
  kind          text not null check (kind in ('added','edited','files_added','file_removed','imported')),
  detail        jsonb not null default '{}'::jsonb,
  actor_id      uuid not null,
  at            timestamptz not null default now()
);
create index hiring_candidate_events_candidate_idx on public.hiring_candidate_events (candidate_id, at desc);

create or replace function public.hiring_events_append_only()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'HIRING_HISTORY_IMMUTABLE: the history of a candidate cannot be changed' using errcode = '42501';
end;
$$;
revoke all on function public.hiring_events_append_only() from public, anon, authenticated;
create trigger hiring_candidate_events_no_change
  before update or delete on public.hiring_candidate_events
  for each row execute function public.hiring_events_append_only();

-- ═══ 3. Access and RLS ══════════════════════════════════════════════════════

-- Does the signed-in caller hold this action? (Admin role: always.) Internal: only definer functions call it.
create or replace function public.hiring_can(p_action text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.users u
    where u.id = auth.uid()
      and u.is_active
      and not coalesce(u.is_deleted, false)
      and (u.role = 'admin' or public.resolve_permission(u.id, 'hiring', p_action))
  );
$$;
revoke all on function public.hiring_can(text) from public, anon, authenticated;

create or replace function public.hiring_require(p_action text)
returns void
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not public.hiring_can('view') then
    raise exception 'HIRING_FORBIDDEN: Hiring is not available to this account' using errcode = '42501';
  end if;
  if not public.hiring_can(p_action) then
    raise exception 'HIRING_FORBIDDEN: your access level does not allow this' using errcode = '42501';
  end if;
end;
$$;
revoke all on function public.hiring_require(text) from public, anon, authenticated;

-- What a table policy may call: "may the signed-in caller read Hiring?"
create or replace function public.hiring_can_read()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null and public.hiring_can('view');
$$;
revoke all on function public.hiring_can_read() from public, anon;
grant execute on function public.hiring_can_read() to authenticated;

-- What the screens may SHOW. Every function below checks again.
create or replace function public.hiring_my_access()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.hiring_require('view');
  return jsonb_build_object('can_create', public.hiring_can('create'),
                            'can_edit', public.hiring_can('edit'),
                            'can_manage', public.hiring_can('approve'));
end;
$$;
revoke all on function public.hiring_my_access() from public, anon;
grant execute on function public.hiring_my_access() to authenticated;

alter table public.hiring_departments enable row level security;
alter table public.hiring_roles enable row level security;
alter table public.hiring_candidates enable row level security;
alter table public.hiring_candidate_roles enable row level security;
alter table public.hiring_candidate_files enable row level security;
alter table public.hiring_candidate_events enable row level security;

-- Read-only to the browser, twice over: the privileges below, and no insert / update / delete policy.
revoke all on public.hiring_departments, public.hiring_roles, public.hiring_candidates, public.hiring_candidate_roles,
  public.hiring_candidate_files, public.hiring_candidate_events from anon, authenticated, public;
grant select on public.hiring_departments, public.hiring_roles, public.hiring_candidates, public.hiring_candidate_roles,
  public.hiring_candidate_files, public.hiring_candidate_events to authenticated;

create policy hiring_departments_select on public.hiring_departments for select to authenticated using (public.hiring_can_read());
create policy hiring_roles_select on public.hiring_roles for select to authenticated using (public.hiring_can_read());
create policy hiring_candidates_select on public.hiring_candidates for select to authenticated using (public.hiring_can_read());
create policy hiring_candidate_roles_select on public.hiring_candidate_roles for select to authenticated using (public.hiring_can_read());
create policy hiring_candidate_files_select on public.hiring_candidate_files for select to authenticated using (public.hiring_can_read());
create policy hiring_candidate_events_select on public.hiring_candidate_events for select to authenticated using (public.hiring_can_read());

create policy hiring_departments_module_entry_gate on public.hiring_departments as restrictive for all to authenticated
  using (public.module_entry_open('hiring')) with check (public.module_entry_open('hiring'));
create policy hiring_roles_module_entry_gate on public.hiring_roles as restrictive for all to authenticated
  using (public.module_entry_open('hiring')) with check (public.module_entry_open('hiring'));
create policy hiring_candidates_module_entry_gate on public.hiring_candidates as restrictive for all to authenticated
  using (public.module_entry_open('hiring')) with check (public.module_entry_open('hiring'));
create policy hiring_candidate_roles_module_entry_gate on public.hiring_candidate_roles as restrictive for all to authenticated
  using (public.module_entry_open('hiring')) with check (public.module_entry_open('hiring'));
create policy hiring_candidate_files_module_entry_gate on public.hiring_candidate_files as restrictive for all to authenticated
  using (public.module_entry_open('hiring')) with check (public.module_entry_open('hiring'));
create policy hiring_candidate_events_module_entry_gate on public.hiring_candidate_events as restrictive for all to authenticated
  using (public.module_entry_open('hiring')) with check (public.module_entry_open('hiring'));

-- ═══ 4. Helpers ═════════════════════════════════════════════════════════════

-- Trimmed text from a jsonb object, length-checked. Empty becomes null.
create or replace function public.hiring_txt(p jsonb, p_key text, p_max integer, p_label text, p_required boolean default false)
returns text
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v text := nullif(btrim(coalesce(p ->> p_key, '')), '');
begin
  if v is null then
    if p_required then
      raise exception 'HIRING_INVALID: % is required', p_label using errcode = '22023';
    end if;
    return null;
  end if;
  if length(v) > p_max then
    raise exception 'HIRING_INVALID: % is too long (max % characters)', p_label, p_max using errcode = '22023';
  end if;
  return v;
end;
$$;
revoke all on function public.hiring_txt(jsonb, text, integer, text, boolean) from public, anon, authenticated;

-- A number from a jsonb object ("4.5", 4.5, "45,000" all read), inside [min, max]. Empty becomes null.
create or replace function public.hiring_num(p jsonb, p_key text, p_min numeric, p_max numeric, p_label text)
returns numeric
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  raw text := nullif(replace(btrim(coalesce(p ->> p_key, '')), ',', ''), '');
  v numeric;
begin
  if raw is null then return null; end if;
  begin
    v := raw::numeric;
  exception when others then
    raise exception 'HIRING_INVALID: % must be a number', p_label using errcode = '22023';
  end;
  if v < p_min or v > p_max then
    raise exception 'HIRING_INVALID: % must be between % and %', p_label, p_min, p_max using errcode = '22023';
  end if;
  return v;
end;
$$;
revoke all on function public.hiring_num(jsonb, text, numeric, numeric, text) from public, anon, authenticated;

-- Every candidate field from a jsonb object, checked. One parser for the form, the import and every later door.
-- Returns a row with only the candidate's own fields set (ids, people and times are the caller's).
create or replace function public.hiring_parse(p jsonb)
returns public.hiring_candidates
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  r public.hiring_candidates;
  v_raw text;
  v_skills text[];
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'HIRING_INVALID: nothing to save' using errcode = '22023';
  end if;
  r.full_name := public.hiring_txt(p, 'full_name', 120, 'Name', true);
  v_raw := nullif(btrim(coalesce(p ->> 'phone', '')), '');
  if v_raw is not null then
    r.phone_e164 := public.normalize_lead_phone(v_raw);
    if r.phone_e164 is null then
      raise exception 'HIRING_INVALID: Phone number does not look right' using errcode = '22023';
    end if;
  end if;
  r.email := lower(public.hiring_txt(p, 'email', 160, 'Email'));
  if r.email is not null and r.email !~ '^[^@\s]+@[^@\s]+$' then
    raise exception 'HIRING_INVALID: Email does not look right' using errcode = '22023';
  end if;
  r.city := public.hiring_txt(p, 'city', 80, 'City');
  r.current_company := public.hiring_txt(p, 'current_company', 120, 'Current company');
  r.current_job_title := public.hiring_txt(p, 'current_job_title', 120, 'Current job');
  r.total_experience_years := round(public.hiring_num(p, 'total_experience_years', 0, 60, 'Total experience'), 1);
  r.furniture_experience_years := round(public.hiring_num(p, 'furniture_experience_years', 0, 60, 'Furniture experience'), 1);
  r.current_salary := round(public.hiring_num(p, 'current_salary', 0, 10000000, 'Current salary'))::integer;
  r.expected_salary := round(public.hiring_num(p, 'expected_salary', 0, 10000000, 'Expected salary'))::integer;
  r.notice_period := public.hiring_txt(p, 'notice_period', 60, 'Notice period');
  r.languages := public.hiring_txt(p, 'languages', 120, 'Languages');
  r.rating := public.hiring_num(p, 'rating', 1, 5, 'Rating')::smallint;
  r.summary := public.hiring_txt(p, 'summary', 300, 'Why this person');
  r.notes := public.hiring_txt(p, 'notes', 4000, 'Notes');
  r.source := coalesce(nullif(btrim(coalesce(p ->> 'source', '')), ''), 'other');
  if r.source not in ('apply_page','website','instagram','facebook','meta_ad','google_form','linkedin','naukri','indeed',
                      'apna','workindia','job_portal','whatsapp','email','walk_in','referral','consultant','old_resume',
                      'other') then
    raise exception 'HIRING_INVALID: Source is not on the list' using errcode = '22023';
  end if;
  r.source_detail := public.hiring_txt(p, 'source_detail', 120, 'Source detail');
  r.consent_how := public.hiring_txt(p, 'consent_how', 200, 'How consent was given');

  -- Skills: a list, or one comma-separated line (a portal export). Trimmed, repeats dropped (any case), at most 30.
  if jsonb_typeof(p -> 'skills') = 'array' then
    select array_agg(btrim(e)) into v_skills from jsonb_array_elements_text(p -> 'skills') e where btrim(e) <> '';
  elsif jsonb_typeof(p -> 'skills') = 'string' then
    select array_agg(btrim(e)) into v_skills from regexp_split_to_table(p ->> 'skills', '[,;\n]') e where btrim(e) <> '';
  end if;
  select coalesce(array_agg(x.s order by x.first), '{}') into r.skills
    from (select min(t.s) as s, min(t.n) as first
            from unnest(coalesce(v_skills, '{}')) with ordinality t(s, n)
           group by lower(t.s)) x;
  if cardinality(r.skills) > 30 then
    raise exception 'HIRING_INVALID: at most 30 skills' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(r.skills) s where length(s) > 40) then
    raise exception 'HIRING_INVALID: a skill is longer than 40 characters' using errcode = '22023';
  end if;
  return r;
end;
$$;
revoke all on function public.hiring_parse(jsonb) from public, anon, authenticated;

create or replace function public.hiring_event(p_candidate uuid, p_kind text, p_detail jsonb, p_actor uuid)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  insert into public.hiring_candidate_events (candidate_id, kind, detail, actor_id)
  values (p_candidate, p_kind, coalesce(p_detail, '{}'::jsonb), p_actor);
$$;
revoke all on function public.hiring_event(uuid, text, jsonb, uuid) from public, anon, authenticated;

-- Replace a candidate's roles with the given list (a jsonb array of role ids). A role that is switched off may stay
-- on a person who already has it, but cannot be newly chosen. Returns true when the set changed.
create or replace function public.hiring_set_roles(p_candidate uuid, p_role_ids jsonb, p_actor uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_new uuid[];
  v_old uuid[];
begin
  if p_role_ids is null or jsonb_typeof(p_role_ids) = 'null' then
    return false;
  end if;
  if jsonb_typeof(p_role_ids) <> 'array' then
    raise exception 'HIRING_INVALID: roles must be a list' using errcode = '22023';
  end if;
  begin
    select coalesce(array_agg(distinct e::uuid), '{}') into v_new from jsonb_array_elements_text(p_role_ids) e;
  exception when others then
    raise exception 'HIRING_INVALID: a role is not valid' using errcode = '22023';
  end;
  if cardinality(v_new) > 10 then
    raise exception 'HIRING_INVALID: at most 10 roles for one person' using errcode = '22023';
  end if;
  select coalesce(array_agg(role_id), '{}') into v_old from public.hiring_candidate_roles where candidate_id = p_candidate;
  if exists (select 1 from unnest(v_new) as x(rid)
              where not exists (select 1 from public.hiring_roles r
                                  join public.hiring_departments d on d.id = r.department_id
                                 where r.id = x.rid and ((r.is_active and d.is_active) or x.rid = any(v_old)))) then
    raise exception 'HIRING_INVALID: a role is not on the list' using errcode = '22023';
  end if;
  if v_new @> v_old and v_old @> v_new then
    return false;
  end if;
  delete from public.hiring_candidate_roles where candidate_id = p_candidate and not (role_id = any(v_new));
  insert into public.hiring_candidate_roles (candidate_id, role_id)
  select p_candidate, x.rid from unnest(v_new) as x(rid)
  on conflict do nothing;
  return true;
end;
$$;
revoke all on function public.hiring_set_roles(uuid, jsonb, uuid) from public, anon, authenticated;

-- ═══ 5. The files' bucket ═══════════════════════════════════════════════════

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('hiring-files', 'hiring-files', false, 10485760, array[
  'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'
])
on conflict (id) do update set
  public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- The candidate an object belongs to: its first folder, when that is a uuid (never a cast error inside a policy).
create or replace function public.hiring_file_candidate(p_name text)
returns uuid
language sql
immutable
set search_path = public, pg_temp
as $$
  select case when split_part(coalesce(p_name, ''), '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then split_part(p_name, '/', 1)::uuid end;
$$;
revoke all on function public.hiring_file_candidate(text) from public, anon, authenticated;

create or replace function public.hiring_file_can_read(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null and public.hiring_can('view')
     and exists (select 1 from public.hiring_candidates c where c.id = public.hiring_file_candidate(p_name));
$$;
revoke all on function public.hiring_file_can_read(text) from public, anon;
grant execute on function public.hiring_file_can_read(text) to authenticated;

-- Upload into an existing candidate's folder, one level deep, while you may add or edit.
create or replace function public.hiring_file_can_write(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
     and coalesce(p_name, '') ~ '^[0-9a-f-]{36}/[^/]{1,240}$'
     and (public.hiring_can('create') or public.hiring_can('edit'))
     and exists (select 1 from public.hiring_candidates c where c.id = public.hiring_file_candidate(p_name));
$$;
revoke all on function public.hiring_file_can_write(text) from public, anon;
grant execute on function public.hiring_file_can_write(text) to authenticated;

-- An object no file row names: the clean-up of a save that never finished, or of a file just removed.
create or replace function public.hiring_file_can_delete(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
     and (public.hiring_can('edit') or public.hiring_can('create'))
     and not exists (select 1 from public.hiring_candidate_files f where f.path = p_name);
$$;
revoke all on function public.hiring_file_can_delete(text) from public, anon;
grant execute on function public.hiring_file_can_delete(text) to authenticated;

drop policy if exists hiring_files_insert on storage.objects;
create policy hiring_files_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'hiring-files' and public.hiring_file_can_write(name));

drop policy if exists hiring_files_select on storage.objects;
create policy hiring_files_select on storage.objects
  for select to authenticated
  using (bucket_id = 'hiring-files' and public.hiring_file_can_read(name));

drop policy if exists hiring_files_delete on storage.objects;
create policy hiring_files_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'hiring-files' and public.hiring_file_can_delete(name));

-- ═══ 6. Writes ══════════════════════════════════════════════════════════════

-- Create (p_candidate_id null) or update a candidate. Create is idempotent on p_submission_id (a retry returns the
-- first answer). A number that already belongs to somebody creates nothing: the answer names that candidate.
-- p: every field of hiring_parse, plus role_ids (a list; left out = roles unchanged on an update) and consent (true /
-- false; left out = unchanged). Returns {status: created|saved|duplicate, id, full_name, candidate_no}.
create or replace function public.save_hiring_candidate(p_submission_id uuid, p_candidate_id uuid, p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid     uuid := auth.uid();
  v_in      public.hiring_candidates;
  v_old     public.hiring_candidates;
  v_row     public.hiring_candidates;
  v_consent boolean;
  v_changed text[];
  v_roles   boolean;
begin
  perform public.hiring_require(case when p_candidate_id is null then 'create' else 'edit' end);
  v_in := public.hiring_parse(p);
  v_consent := case when jsonb_typeof(p -> 'consent') = 'boolean' then (p ->> 'consent')::boolean end;

  if p_candidate_id is null then
    if p_submission_id is null then
      raise exception 'HIRING_INVALID: a submission id is required' using errcode = '22023';
    end if;
    select * into v_row from public.hiring_candidates where submission_id = p_submission_id;
    if found then
      return jsonb_build_object('status', 'created', 'id', v_row.id, 'full_name', v_row.full_name, 'candidate_no', v_row.candidate_no);
    end if;
    if v_in.phone_e164 is not null then
      select * into v_row from public.hiring_candidates where phone_e164 = v_in.phone_e164;
      if found then
        return jsonb_build_object('status', 'duplicate', 'id', v_row.id, 'full_name', v_row.full_name, 'candidate_no', v_row.candidate_no);
      end if;
    end if;
    begin
      insert into public.hiring_candidates
        (submission_id, full_name, phone_e164, email, city, current_company, current_job_title,
         total_experience_years, furniture_experience_years, current_salary, expected_salary, notice_period,
         languages, skills, rating, summary, notes, source, source_detail, consent_at, consent_how,
         created_by, updated_by)
      values
        (p_submission_id, v_in.full_name, v_in.phone_e164, v_in.email, v_in.city, v_in.current_company, v_in.current_job_title,
         v_in.total_experience_years, v_in.furniture_experience_years, v_in.current_salary, v_in.expected_salary, v_in.notice_period,
         v_in.languages, v_in.skills, v_in.rating, v_in.summary, v_in.notes, v_in.source, v_in.source_detail,
         case when coalesce(v_consent, false) then now() end, case when coalesce(v_consent, false) then v_in.consent_how end,
         v_uid, v_uid)
      returning * into v_row;
    exception when unique_violation then
      select * into v_row from public.hiring_candidates where submission_id = p_submission_id;
      if found then
        return jsonb_build_object('status', 'created', 'id', v_row.id, 'full_name', v_row.full_name, 'candidate_no', v_row.candidate_no);
      end if;
      select * into v_row from public.hiring_candidates where phone_e164 = v_in.phone_e164;
      if found then
        return jsonb_build_object('status', 'duplicate', 'id', v_row.id, 'full_name', v_row.full_name, 'candidate_no', v_row.candidate_no);
      end if;
      raise;
    end;
    perform public.hiring_set_roles(v_row.id, coalesce(p -> 'role_ids', '[]'::jsonb), v_uid);
    perform public.hiring_event(v_row.id, 'added', jsonb_build_object('source', v_row.source), v_uid);
    return jsonb_build_object('status', 'created', 'id', v_row.id, 'full_name', v_row.full_name, 'candidate_no', v_row.candidate_no);
  end if;

  select * into v_old from public.hiring_candidates where id = p_candidate_id for update;
  if not found then
    raise exception 'HIRING_NOT_FOUND: that candidate does not exist' using errcode = 'P0002';
  end if;
  if v_in.phone_e164 is not null and exists (select 1 from public.hiring_candidates o
                                              where o.phone_e164 = v_in.phone_e164 and o.id <> p_candidate_id) then
    raise exception 'HIRING_DUPLICATE_PHONE: another candidate already has this phone number' using errcode = '23505';
  end if;
  update public.hiring_candidates set
    full_name = v_in.full_name, phone_e164 = v_in.phone_e164, email = v_in.email, city = v_in.city,
    current_company = v_in.current_company, current_job_title = v_in.current_job_title,
    total_experience_years = v_in.total_experience_years, furniture_experience_years = v_in.furniture_experience_years,
    current_salary = v_in.current_salary, expected_salary = v_in.expected_salary, notice_period = v_in.notice_period,
    languages = v_in.languages, skills = v_in.skills, rating = v_in.rating, summary = v_in.summary, notes = v_in.notes,
    source = v_in.source, source_detail = v_in.source_detail,
    consent_at = case when v_consent is null then consent_at when v_consent then coalesce(consent_at, now()) end,
    consent_how = case when v_consent is null then consent_how when v_consent then v_in.consent_how end,
    updated_by = v_uid
  where id = p_candidate_id
  returning * into v_row;
  v_roles := public.hiring_set_roles(p_candidate_id, p -> 'role_ids', v_uid);

  -- Which fields changed, by name (never their values: salaries stay out of the history).
  select coalesce(array_agg(k order by k), '{}') into v_changed
    from unnest(array['full_name','phone_e164','email','city','current_company','current_job_title',
                      'total_experience_years','furniture_experience_years','current_salary','expected_salary',
                      'notice_period','languages','skills','rating','summary','notes','source','source_detail',
                      'consent_at','consent_how']) k
   where (to_jsonb(v_old) -> k) is distinct from (to_jsonb(v_row) -> k);
  if v_roles then v_changed := array_append(v_changed, 'roles'); end if;
  if cardinality(v_changed) > 0 then
    perform public.hiring_event(p_candidate_id, 'edited', jsonb_build_object('fields', to_jsonb(v_changed)), v_uid);
  end if;
  return jsonb_build_object('status', 'saved', 'id', v_row.id, 'full_name', v_row.full_name, 'candidate_no', v_row.candidate_no);
end;
$$;
revoke all on function public.save_hiring_candidate(uuid, uuid, jsonb) from public, anon;
grant execute on function public.save_hiring_candidate(uuid, uuid, jsonb) to authenticated;

-- Record files already uploaded to the candidate's folder. p_files: [{path, file_name, mime_type, size_bytes, kind}],
-- at most 10 a call and 30 on one person. A path already recorded is skipped (a retry), so this is safe to repeat.
create or replace function public.add_hiring_files(p_candidate_id uuid, p_files jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid   uuid := auth.uid();
  v_f     jsonb;
  v_path  text;
  v_added integer := 0;
  v_names text[] := '{}';
begin
  perform public.hiring_require('view');
  if not (public.hiring_can('create') or public.hiring_can('edit')) then
    perform public.hiring_require('edit');
  end if;
  if not exists (select 1 from public.hiring_candidates where id = p_candidate_id) then
    raise exception 'HIRING_NOT_FOUND: that candidate does not exist' using errcode = 'P0002';
  end if;
  if p_files is null or jsonb_typeof(p_files) <> 'array' or jsonb_array_length(p_files) = 0 then
    raise exception 'HIRING_INVALID: no files to add' using errcode = '22023';
  end if;
  if jsonb_array_length(p_files) > 10 then
    raise exception 'HIRING_INVALID: at most 10 files at a time' using errcode = '22023';
  end if;
  perform 1 from public.hiring_candidates where id = p_candidate_id for update;
  for v_f in select * from jsonb_array_elements(p_files) loop
    v_path := v_f ->> 'path';
    if v_path is null or v_path not like p_candidate_id::text || '/%' then
      raise exception 'HIRING_INVALID: a file is not in this candidate''s folder' using errcode = '22023';
    end if;
    if exists (select 1 from public.hiring_candidate_files where path = v_path) then
      continue;
    end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'hiring-files' and o.name = v_path) then
      raise exception 'HIRING_INVALID: a file did not finish uploading; add it again' using errcode = '22023';
    end if;
    if coalesce(v_f ->> 'mime_type', '') not in ('application/pdf', 'application/msword',
         'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
         'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif') then
      raise exception 'HIRING_INVALID: % is not a kind of file we keep', coalesce(v_f ->> 'file_name', 'a file') using errcode = '22023';
    end if;
    insert into public.hiring_candidate_files (candidate_id, path, file_name, mime_type, size_bytes, kind, uploaded_by)
    values (p_candidate_id, v_path, left(btrim(coalesce(nullif(v_f ->> 'file_name', ''), 'file')), 200), v_f ->> 'mime_type',
            (v_f ->> 'size_bytes')::integer, coalesce(nullif(v_f ->> 'kind', ''), 'resume'), v_uid);
    v_added := v_added + 1;
    v_names := v_names || left(btrim(coalesce(nullif(v_f ->> 'file_name', ''), 'file')), 200);
  end loop;
  if (select count(*) from public.hiring_candidate_files where candidate_id = p_candidate_id) > 30 then
    raise exception 'HIRING_INVALID: at most 30 files on one candidate' using errcode = '22023';
  end if;
  if v_added > 0 then
    perform public.hiring_event(p_candidate_id, 'files_added', jsonb_build_object('files', to_jsonb(v_names)), v_uid);
  end if;
  return jsonb_build_object('added', v_added);
end;
$$;
revoke all on function public.add_hiring_files(uuid, jsonb) from public, anon;
grant execute on function public.add_hiring_files(uuid, jsonb) to authenticated;

-- Remove one file from a candidate. Returns its path so the screen can delete the stored copy (the bucket policy
-- allows that once no row names it). The history keeps the file's name and who removed it.
create or replace function public.remove_hiring_file(p_file_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_f   public.hiring_candidate_files;
begin
  perform public.hiring_require('edit');
  delete from public.hiring_candidate_files where id = p_file_id returning * into v_f;
  if not found then
    raise exception 'HIRING_NOT_FOUND: that file is not there any more' using errcode = 'P0002';
  end if;
  perform public.hiring_event(v_f.candidate_id, 'file_removed', jsonb_build_object('file', v_f.file_name), v_uid);
  return jsonb_build_object('path', v_f.path, 'candidate_id', v_f.candidate_id);
end;
$$;
revoke all on function public.remove_hiring_file(uuid) from public, anon;
grant execute on function public.remove_hiring_file(uuid) to authenticated;

-- A portal's Excel or CSV, already read into rows by the screen. p_rows: [{row, full_name, phone, email, city, ...}]
-- (every field of hiring_parse), at most 1000. A row needs a name and a phone number (that is what makes a second
-- import of the same file harmless). A number already in the bank is a duplicate and changes nothing.
-- Returns {created, duplicates: [{row, id, full_name}], refused: [{row, why}]}.
create or replace function public.import_hiring_candidates(p_source text, p_source_detail text, p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid     uuid := auth.uid();
  v_r       jsonb;
  v_n       integer;
  v_in      public.hiring_candidates;
  v_id      uuid;
  v_name    text;
  v_created integer := 0;
  v_dups    jsonb := '[]'::jsonb;
  v_refused jsonb := '[]'::jsonb;
begin
  perform public.hiring_require('create');
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'HIRING_INVALID: the file has no rows to import' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rows) > 1000 then
    raise exception 'HIRING_INVALID: at most 1000 rows in one import' using errcode = '22023';
  end if;
  for v_r, v_n in select e, i from jsonb_array_elements(p_rows) with ordinality t(e, i) loop
    begin
      v_in := public.hiring_parse(v_r || jsonb_build_object('source', p_source, 'source_detail', p_source_detail));
      if v_in.phone_e164 is null then
        raise exception 'HIRING_INVALID: no phone number' using errcode = '22023';
      end if;
      select id, full_name into v_id, v_name from public.hiring_candidates where phone_e164 = v_in.phone_e164;
      if found then
        v_dups := v_dups || jsonb_build_object('row', coalesce((v_r ->> 'row')::integer, v_n), 'id', v_id, 'full_name', v_name);
        continue;
      end if;
      insert into public.hiring_candidates
        (full_name, phone_e164, email, city, current_company, current_job_title, total_experience_years,
         furniture_experience_years, current_salary, expected_salary, notice_period, languages, skills, notes,
         source, source_detail, created_by, updated_by)
      values
        (v_in.full_name, v_in.phone_e164, v_in.email, v_in.city, v_in.current_company, v_in.current_job_title,
         v_in.total_experience_years, v_in.furniture_experience_years, v_in.current_salary, v_in.expected_salary,
         v_in.notice_period, v_in.languages, v_in.skills, v_in.notes, v_in.source, v_in.source_detail, v_uid, v_uid)
      returning id into v_id;
      perform public.hiring_event(v_id, 'imported', jsonb_build_object('source', v_in.source, 'source_detail', v_in.source_detail), v_uid);
      v_created := v_created + 1;
    exception
      when sqlstate '22023' then
        v_refused := v_refused || jsonb_build_object('row', coalesce((v_r ->> 'row')::integer, v_n),
                                                     'why', regexp_replace(sqlerrm, '^HIRING_INVALID:\s*', ''));
      when unique_violation then
        select id, full_name into v_id, v_name from public.hiring_candidates where phone_e164 = v_in.phone_e164;
        v_dups := v_dups || jsonb_build_object('row', coalesce((v_r ->> 'row')::integer, v_n), 'id', v_id, 'full_name', v_name);
    end;
  end loop;
  return jsonb_build_object('created', v_created, 'duplicates', v_dups, 'refused', v_refused);
end;
$$;
revoke all on function public.import_hiring_candidates(text, text, jsonb) from public, anon;
grant execute on function public.import_hiring_candidates(text, text, jsonb) to authenticated;

-- Departments and roles (the Settings page). Create with p_id null; a new one goes to the end of its list.
-- Nothing is deleted: switching one off hides it from new choices and keeps it on the people who have it.
create or replace function public.save_hiring_department(p_id uuid, p_name text, p_is_active boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_row  public.hiring_departments;
begin
  perform public.hiring_require('approve');
  if length(v_name) not between 1 and 60 then
    raise exception 'HIRING_INVALID: a department name is 1 to 60 characters' using errcode = '22023';
  end if;
  if exists (select 1 from public.hiring_departments d where lower(btrim(d.name)) = lower(v_name) and d.id is distinct from p_id) then
    raise exception 'HIRING_INVALID: there is already a department called %', v_name using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.hiring_departments (name, sort_order, is_active)
    values (v_name, coalesce((select max(sort_order) from public.hiring_departments), 0) + 10, coalesce(p_is_active, true))
    returning * into v_row;
  else
    update public.hiring_departments set name = v_name, is_active = coalesce(p_is_active, is_active)
     where id = p_id returning * into v_row;
    if not found then
      raise exception 'HIRING_NOT_FOUND: that department does not exist' using errcode = 'P0002';
    end if;
  end if;
  return to_jsonb(v_row);
end;
$$;
revoke all on function public.save_hiring_department(uuid, text, boolean) from public, anon;
grant execute on function public.save_hiring_department(uuid, text, boolean) to authenticated;

create or replace function public.save_hiring_role(p_id uuid, p_department_id uuid, p_name text, p_is_active boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_dept uuid;
  v_row  public.hiring_roles;
begin
  perform public.hiring_require('approve');
  if length(v_name) not between 1 and 80 then
    raise exception 'HIRING_INVALID: a role name is 1 to 80 characters' using errcode = '22023';
  end if;
  if p_id is null then
    v_dept := p_department_id;
  else
    select department_id into v_dept from public.hiring_roles where id = p_id;
    if not found then
      raise exception 'HIRING_NOT_FOUND: that role does not exist' using errcode = 'P0002';
    end if;
  end if;
  if not exists (select 1 from public.hiring_departments where id = v_dept) then
    raise exception 'HIRING_NOT_FOUND: that department does not exist' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.hiring_roles r
              where r.department_id = v_dept and lower(btrim(r.name)) = lower(v_name) and r.id is distinct from p_id) then
    raise exception 'HIRING_INVALID: this department already has a role called %', v_name using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.hiring_roles (department_id, name, sort_order, is_active)
    values (v_dept, v_name,
            coalesce((select max(sort_order) from public.hiring_roles where department_id = v_dept), 0) + 10,
            coalesce(p_is_active, true))
    returning * into v_row;
  else
    update public.hiring_roles set name = v_name, is_active = coalesce(p_is_active, is_active)
     where id = p_id returning * into v_row;
  end if;
  return to_jsonb(v_row);
end;
$$;
revoke all on function public.save_hiring_role(uuid, uuid, text, boolean) from public, anon;
grant execute on function public.save_hiring_role(uuid, uuid, text, boolean) to authenticated;

-- ═══ 7. Reads ═══════════════════════════════════════════════════════════════

-- The candidate list. p_filter (every key optional):
--   q              every word must be found in the name, phone, email, city, company, job, skills, roles, notes
--   department_id  people with a role in that department; 'unsorted' = people with no role yet
--   role_id        people with that role
--   source         one source key
--   rating_min     1-5
--   exp_min, exp_max      total years of experience
--   salary_max     expected salary at most this (rupees a month); people with no expected salary are kept
--   needs_details  true = no phone number yet (a resume uploaded in bulk)
--   from, to       the day added (India dates, inclusive)
--   sort           newest (default) | oldest | name | experience | rating
--   limit (max 200), offset
-- Answers {total, counts: {all, unsorted, by_department: {id: n}}, rows}. The counts follow every filter except the
-- department and role, so the department tabs can say how many each would show.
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
  v_rating  integer;
  v_exp_min numeric;
  v_exp_max numeric;
  v_sal_max integer;
  v_needs   boolean := coalesce((f ->> 'needs_details')::boolean, false);
  v_from    date;
  v_to      date;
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
  if v_q is not null then
    v_terms := regexp_split_to_array(v_q, '\s+');
  end if;

  with pre as (
    select c.*,
           coalesce((select array_agg(cr.role_id) from public.hiring_candidate_roles cr where cr.candidate_id = c.id), '{}') as role_ids
      from public.hiring_candidates c
     where (v_terms is null or not exists (
              select 1 from unnest(v_terms) t
               where position(t in lower(concat_ws(' ', c.full_name, c.phone_e164, c.email, c.city, c.current_company,
                       c.current_job_title, array_to_string(c.skills, ' '), c.summary, c.notes, c.source_detail, c.languages,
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
  base as (
    select pre.* from pre
     where (v_dept is null
            or (v_dept = 'unsorted' and cardinality(pre.role_ids) = 0)
            or (v_dept_id is not null and exists (select 1 from public.hiring_roles r
                                                   where r.id = any(pre.role_ids) and r.department_id = v_dept_id)))
       and (v_role_id is null or v_role_id = any(pre.role_ids))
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
      'all', (select count(*) from pre),
      'unsorted', (select count(*) from pre where cardinality(pre.role_ids) = 0),
      'by_department', coalesce((
        select jsonb_object_agg(x.department_id, x.n) from (
          select r.department_id, count(distinct pre.id) as n
            from pre join public.hiring_roles r on r.id = any(pre.role_ids)
           group by r.department_id) x), '{}'::jsonb)),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', pg.id, 'candidate_no', pg.candidate_no, 'full_name', pg.full_name, 'phone', pg.phone_e164,
               'city', pg.city, 'current_company', pg.current_company, 'current_job_title', pg.current_job_title,
               'total_experience_years', pg.total_experience_years, 'expected_salary', pg.expected_salary,
               'rating', pg.rating, 'source', pg.source, 'skills', to_jsonb(pg.skills), 'created_at', pg.created_at,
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

-- One candidate: every field, roles (with their departments), files, and the history newest first.
create or replace function public.get_hiring_candidate(p_candidate_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_c public.hiring_candidates;
begin
  perform public.hiring_require('view');
  select * into v_c from public.hiring_candidates where id = p_candidate_id;
  if not found then
    raise exception 'HIRING_NOT_FOUND: that candidate does not exist' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'candidate', (to_jsonb(v_c) - 'submission_id') || jsonb_build_object(
       'phone', v_c.phone_e164,
       'created_by_name', (select full_name from public.users where id = v_c.created_by),
       'updated_by_name', (select full_name from public.users where id = v_c.updated_by)),
    'roles', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'department_id', d.id,
                                                           'department_name', d.name) order by d.sort_order, r.sort_order, r.name)
                         from public.hiring_candidate_roles cr
                         join public.hiring_roles r on r.id = cr.role_id
                         join public.hiring_departments d on d.id = r.department_id
                        where cr.candidate_id = v_c.id), '[]'::jsonb),
    'files', coalesce((select jsonb_agg(jsonb_build_object('id', hf.id, 'path', hf.path, 'file_name', hf.file_name,
                                                           'mime_type', hf.mime_type, 'size_bytes', hf.size_bytes,
                                                           'kind', hf.kind, 'created_at', hf.created_at,
                                                           'uploaded_by_name', u.full_name) order by hf.created_at)
                         from public.hiring_candidate_files hf
                         left join public.users u on u.id = hf.uploaded_by
                        where hf.candidate_id = v_c.id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'detail', e.detail, 'at', e.at,
                                                            'actor_name', u.full_name) order by e.at desc, e.id desc)
                          from public.hiring_candidate_events e
                          left join public.users u on u.id = e.actor_id
                         where e.candidate_id = v_c.id), '[]'::jsonb));
end;
$$;
revoke all on function public.get_hiring_candidate(uuid) from public, anon;
grant execute on function public.get_hiring_candidate(uuid) to authenticated;

-- ═══ 8. The starting departments and roles (owner to edit in Settings) ══════

with d(name, sort_order) as (values
  ('Production (factory)', 10), ('Quality', 20), ('Operations and dispatch', 30), ('Sales', 40), ('Design', 50),
  ('Marketing and social media', 60), ('Purchase', 70), ('Accounts and finance', 80), ('HR and admin', 90),
  ('Management', 100))
insert into public.hiring_departments (name, sort_order) select name, sort_order from d;

with r(dept, roles) as (values
  ('Production (factory)', array['Production manager','Supervisor','Carpenter','Polish and finishing','Upholsterer',
                                 'CNC operator','Welder (metal)','Helper','Packer']),
  ('Quality', array['QC inspector','QC head']),
  ('Operations and dispatch', array['Operations executive','Order coordinator','Dispatch in-charge',
                                    'Store and inventory keeper','Export documentation']),
  ('Sales', array['Sales executive (hotel and B2B)','Export sales','BDM','Sales coordinator','Telecaller']),
  ('Design', array['Furniture designer','3D visualiser','Draftsman (AutoCAD)','Product developer']),
  ('Marketing and social media', array['Social media executive','Video editor','Graphic designer','Photographer',
                                       'Ads executive']),
  ('Purchase', array['Purchase executive','Vendor coordinator']),
  ('Accounts and finance', array['Accountant','Accounts assistant','Billing and GST']),
  ('HR and admin', array['HR executive','Admin','Front office']),
  ('Management', array['Plant head','General manager']))
insert into public.hiring_roles (department_id, name, sort_order)
select d.id, x.name, x.n * 10
  from r
  join public.hiring_departments d on d.name = r.dept
  cross join lateral unnest(r.roles) with ordinality x(name, n);

-- ═══ 9. Self-check (executed by the apply) ══════════════════════════════════

do $$
declare
  v_fn text;
begin
  if (select public from storage.buckets where id = 'hiring-files') is distinct from false then
    raise exception 'HIRING_FILE_ACL: the hiring-files bucket must be private';
  end if;
  if exists (select 1 from pg_policies
              where schemaname = 'public' and tablename like 'hiring\_%'
                and cmd in ('INSERT','UPDATE','DELETE','ALL') and permissive = 'PERMISSIVE') then
    raise exception 'HIRING_RLS: the hiring tables must have no permissive write policy';
  end if;
  if exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
              where n.nspname = 'public' and c.relname like 'hiring\_%' and c.relkind = 'r' and not c.relrowsecurity) then
    raise exception 'HIRING_RLS: every hiring table must have row level security on';
  end if;
  if (select count(*) from public.hiring_departments) <> 10 or (select count(*) from public.hiring_roles) <> 40 then
    raise exception 'HIRING_SEED: expected 10 departments and 40 roles';
  end if;
  if (select count(*) from public.role_permissions rp join public.permission_modules pm on pm.id = rp.module_id
       where pm.module_key = 'hiring' and rp.role = 'admin' and rp.allowed) <> 4 then
    raise exception 'HIRING_PERMISSIONS: the Admin role must hold the four actions';
  end if;
  if exists (select 1 from public.module_permission_actions mpa join public.permission_modules pm on pm.id = mpa.module_id
              where pm.module_key = 'hiring' and mpa.default_allowed) then
    raise exception 'HIRING_PERMISSIONS: no action may be on by default';
  end if;
  foreach v_fn in array array[
    'public.hiring_my_access()', 'public.hiring_can_read()', 'public.save_hiring_candidate(uuid,uuid,jsonb)',
    'public.add_hiring_files(uuid,jsonb)', 'public.remove_hiring_file(uuid)', 'public.import_hiring_candidates(text,text,jsonb)',
    'public.save_hiring_department(uuid,text,boolean)', 'public.save_hiring_role(uuid,uuid,text,boolean)',
    'public.hiring_candidate_list(jsonb)', 'public.get_hiring_candidate(uuid)', 'public.hiring_file_can_read(text)',
    'public.hiring_file_can_write(text)', 'public.hiring_file_can_delete(text)'] loop
    if has_function_privilege('anon', to_regprocedure(v_fn), 'EXECUTE') then
      raise exception 'HIRING_GRANTS: anon can execute %', v_fn;
    end if;
    if not has_function_privilege('authenticated', to_regprocedure(v_fn), 'EXECUTE') then
      raise exception 'HIRING_GRANTS: authenticated cannot execute %', v_fn;
    end if;
  end loop;
  foreach v_fn in array array[
    'public.hiring_can(text)', 'public.hiring_require(text)', 'public.hiring_parse(jsonb)',
    'public.hiring_set_roles(uuid,jsonb,uuid)', 'public.hiring_event(uuid,text,jsonb,uuid)',
    'public.hiring_txt(jsonb,text,integer,text,boolean)', 'public.hiring_num(jsonb,text,numeric,numeric,text)',
    'public.hiring_file_candidate(text)'] loop
    if has_function_privilege('authenticated', to_regprocedure(v_fn), 'EXECUTE')
       or has_function_privilege('anon', to_regprocedure(v_fn), 'EXECUTE') then
      raise exception 'HIRING_GRANTS: % must be internal', v_fn;
    end if;
  end loop;
end $$;
