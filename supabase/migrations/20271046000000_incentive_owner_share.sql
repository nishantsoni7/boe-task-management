-- Incentives: the owner shares one person's structure page with that person, and only that person.
--
-- WHAT THIS IS (owner request 2026-12-21, night)
--   The owner's private structure pages (20271044000000) are seen by the owner alone. He now shares each one with
--   the person it is about, so that person can open it from BOE One. A person sees ONLY the page shared with them:
--   nobody else's, and never the list of pages. The repository is public, so this migration holds STRUCTURE ONLY:
--   no rate, target, cap, salary or person's name. Nothing is shared by this migration; the owner shares from the app.
--
-- WHO
--   Sharing and stopping: the owner only (incentive_assert_owner(): the owner_tools grant AND the owner's account).
--   Reading: the person the page is shared with, signed in as themselves. Their door takes NO key and NO person:
--   it answers for auth.uid() alone, so there is nothing to change to reach another person's page. It needs no
--   module grant (the person may hold no Incentives access at all), only an active account.
--
-- SHAPE
--   incentive_owner_docs.shared_with   the one person a structure page is shared with (null: nobody). One page per
--   incentive_owner_docs.shared_at     person at most (unique), and only structure pages can be shared (check).
--   incentive_owner_docs_list()        re-created: also says who each page is shared with (the owner's hub).
--   incentive_owner_share_people()     the owner's picker: active people, id and name.
--   incentive_owner_doc_share(key, user)   the owner shares a page (user) or stops sharing it (null).
--   incentive_my_offer()               the person's own page, its saved figures, and the shared rule set WITHOUT
--                                      the calculator's own pay figures and samples (a page carries its own pay).
--
-- ROLLBACK
--   drop function public.incentive_my_offer(), public.incentive_owner_doc_share(text, uuid),
--     public.incentive_owner_share_people();
--   re-create public.incentive_owner_docs_list() from 20271044000000;
--   alter table public.incentive_owner_docs drop constraint incentive_owner_docs_share_kind,
--     drop column shared_at, drop column shared_with;   (the unique index goes with the column)

do $dep$
begin
  if to_regclass('public.incentive_owner_docs') is null
     or to_regprocedure('public.incentive_assert_owner()') is null
     or to_regprocedure('public.incentive_owner_docs_list()') is null then
    raise exception 'DEPENDENCY MISSING: the owner tools (20271044000000) must be applied first';
  end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'incentive_owner_docs' and column_name = 'figures') then
    raise exception 'DEPENDENCY MISSING: the owner figures (20271045000000) must be applied first';
  end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'users' and column_name = 'is_active')
     or not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'users' and column_name = 'full_name') then
    raise exception 'DEPENDENCY MISSING: public.users.is_active and full_name';
  end if;
end $dep$;


-- ═══ 1. Who a page is shared with ═══════════════════════════════════════════════════════════════════════

alter table public.incentive_owner_docs
  add column shared_with uuid references public.users(id) on delete set null,
  add column shared_at   timestamptz,
  add constraint incentive_owner_docs_share_kind check (shared_with is null or kind = 'structure');

-- one page per person: the person's door answers with exactly one page or none
create unique index incentive_owner_docs_one_per_person
  on public.incentive_owner_docs (shared_with) where shared_with is not null;


-- ═══ 2. The owner's doors ═══════════════════════════════════════════════════════════════════════════════

-- The hub's list, as before, plus who each page is shared with.
create or replace function public.incentive_owner_docs_list()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor uuid := public.incentive_assert_owner();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'doc_key', d.doc_key, 'title', d.title, 'kind', d.kind, 'updated_at', d.updated_at,
             'shared_with', d.shared_with, 'shared_name', u.full_name, 'shared_at', d.shared_at)
           order by d.sort_order, d.title)
      from public.incentive_owner_docs d
      left join public.users u on u.id = d.shared_with), '[]'::jsonb);
end;
$fn$;

-- Who the owner can share with: active people, by name.
create or replace function public.incentive_owner_share_people()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor uuid := public.incentive_assert_owner();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', u.id, 'name', u.full_name) order by u.full_name)
      from public.users u
     where u.is_active and u.id <> v_actor and nullif(btrim(u.full_name), '') is not null), '[]'::jsonb);
end;
$fn$;

-- Share one structure page with one person, or stop sharing it (p_user null).
create or replace function public.incentive_owner_doc_share(p_key text, p_user uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor uuid := public.incentive_assert_owner();
  v_doc   public.incentive_owner_docs%rowtype;
begin
  select * into v_doc from public.incentive_owner_docs d where d.doc_key = p_key for update;
  if not found or v_doc.kind <> 'structure' then
    raise exception 'INCENTIVE_OWNER_DOC_NOT_FOUND: that page is not there' using errcode = 'P0002';
  end if;
  if p_user is not null then
    if p_user = v_actor or not exists (select 1 from public.users u where u.id = p_user and u.is_active) then
      raise exception 'INCENTIVE_SHARE_INVALID: that person cannot be given this page' using errcode = '22023';
    end if;
    if exists (select 1 from public.incentive_owner_docs d where d.shared_with = p_user and d.doc_key <> p_key) then
      raise exception 'INCENTIVE_SHARE_TAKEN: another page is already shared with that person' using errcode = '23505';
    end if;
  end if;
  update public.incentive_owner_docs d
     set shared_with = p_user,
         shared_at   = case when p_user is null then null when d.shared_with is distinct from p_user then now() else d.shared_at end
   where d.doc_key = p_key
  returning * into v_doc;
  return jsonb_build_object('doc_key', v_doc.doc_key, 'shared_with', v_doc.shared_with, 'shared_at', v_doc.shared_at);
end;
$fn$;


-- ═══ 3. The person's door: their own page, nothing else ═════════════════════════════════════════════════

create or replace function public.incentive_my_offer()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_me    uuid := auth.uid();
  v_doc   public.incentive_owner_docs%rowtype;
  v_rules jsonb;
begin
  if v_me is null then
    raise exception 'INCENTIVE_UNAUTHENTICATED: sign in first' using errcode = '28000';
  end if;
  if not exists (select 1 from public.users u where u.id = v_me and u.is_active) then
    return null;
  end if;
  select * into v_doc from public.incentive_owner_docs d where d.shared_with = v_me and d.kind = 'structure';
  if not found then
    return null;
  end if;
  -- the shared rule set the page is worked on, without the calculator's own pay figures and sample months
  select jsonb_set(r.payload - 'samples' - 'start', '{pay}', '{"oldFixed": 0, "newGross": 0, "deduction": 0}'::jsonb)
    into v_rules
    from public.incentive_owner_docs r
   where r.doc_key = 'senior-calculator' and r.kind = 'rules';
  return jsonb_build_object(
    'title', v_doc.title, 'payload', v_doc.payload, 'figures', v_doc.figures,
    'updated_at', v_doc.updated_at, 'shared_at', v_doc.shared_at, 'rules', v_rules);
end;
$fn$;

revoke all on function public.incentive_owner_docs_list()               from public, anon;
revoke all on function public.incentive_owner_share_people()            from public, anon;
revoke all on function public.incentive_owner_doc_share(text, uuid)     from public, anon;
revoke all on function public.incentive_my_offer()                      from public, anon;
grant execute on function public.incentive_owner_docs_list()            to authenticated;
grant execute on function public.incentive_owner_share_people()         to authenticated;
grant execute on function public.incentive_owner_doc_share(text, uuid)  to authenticated;
grant execute on function public.incentive_my_offer()                   to authenticated;


-- ═══ 4. Self-check (runs with the migration; a failure aborts it) ═══════════════════════════════════════

do $check$
declare
  v_fn text;
begin
  if has_table_privilege('anon', 'public.incentive_owner_docs', 'select, insert, update, delete')
     or has_table_privilege('authenticated', 'public.incentive_owner_docs', 'select, insert, update, delete') then
    raise exception 'SELF-CHECK: a client role can touch incentive_owner_docs directly';
  end if;
  if exists (select 1 from pg_policy p where p.polrelid = 'public.incentive_owner_docs'::regclass) then
    raise exception 'SELF-CHECK: incentive_owner_docs must have no policy: the functions are the only door';
  end if;
  if to_regclass('public.incentive_owner_docs_one_per_person') is null then
    raise exception 'SELF-CHECK: one page per person must be enforced';
  end if;
  if exists (select 1 from public.incentive_owner_docs where shared_with is not null) then
    raise exception 'SELF-CHECK: nothing is shared by a migration';
  end if;

  foreach v_fn in array array[
    'public.incentive_owner_docs_list()', 'public.incentive_owner_share_people()',
    'public.incentive_owner_doc_share(text, uuid)', 'public.incentive_my_offer()'
  ] loop
    if not (select prosecdef from pg_proc where oid = v_fn::regprocedure) then
      raise exception 'SELF-CHECK: % must be SECURITY DEFINER', v_fn;
    end if;
    if not exists (select 1 from pg_proc p, unnest(coalesce(p.proconfig, '{}')) cfg
                    where p.oid = v_fn::regprocedure and cfg like 'search_path=%') then
      raise exception 'SELF-CHECK: % must pin its search_path', v_fn;
    end if;
    if has_function_privilege('anon', v_fn, 'execute') then
      raise exception 'SELF-CHECK: anon must not execute %', v_fn;
    end if;
    if not has_function_privilege('authenticated', v_fn, 'execute') then
      raise exception 'SELF-CHECK: signed-in users must be able to call % (it re-checks the caller)', v_fn;
    end if;
  end loop;
  foreach v_fn in array array[
    'public.incentive_owner_docs_list()', 'public.incentive_owner_share_people()', 'public.incentive_owner_doc_share(text, uuid)'
  ] loop
    if pg_get_functiondef(v_fn::regprocedure) not like '%incentive_assert_owner()%' then
      raise exception 'SELF-CHECK: % must ask the owner lock first', v_fn;
    end if;
  end loop;
  -- the person's door takes nothing that could name another person or page, and answers for the caller alone
  if (select pronargs from pg_proc where oid = 'public.incentive_my_offer()'::regprocedure) <> 0
     or pg_get_functiondef('public.incentive_my_offer()'::regprocedure) not like '%d.shared_with = v_me%' then
    raise exception 'SELF-CHECK: incentive_my_offer must answer for auth.uid() alone';
  end if;
end $check$;
