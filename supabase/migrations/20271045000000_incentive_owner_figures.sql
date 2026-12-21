-- Incentives owner tools: the owner's SAVED FIGURES for a structure page.
--
-- The structure pages (20271044000000) now carry an owner-only "Adjust figures" panel: the owner changes the monthly
-- target, the fixed salary, the incentive rates, the caps and the team reward on the page and every figure follows.
-- This lets him SAVE that set so the page reopens with his figures.
--
-- WHAT THIS ADDS (and nothing else):
--   * two EMPTY columns on the closed table incentive_owner_docs: figures (jsonb) and figures_updated_at, with a
--     check that only a structure page can carry them. They are separate from the page content on purpose: loading
--     a page's text again (the private loader upserts the content) never overwrites the figures he saved.
--   * one internal helper (incentive_owner_figure_ok), no client grant.
--   * one new door, incentive_owner_figures_save(key, figures, expected_at): owner only (the same lock as the other
--     doors: the explicit incentives.owner_tools grant AND the owner's own account), structure pages only, only a
--     short list of known figure names, whole numbers in range, and it refuses when the saved figures changed since
--     the page was opened (so a second tab cannot silently overwrite the first).
--   * incentive_owner_doc_read re-created, same signature and grants, to also return figures and figures_updated_at.
--
-- It adds NO table, NO policy, NO client privilege and NO new grant. The table stays closed (row security on, no
-- policy, nothing granted to a client role). incentive_owner_docs_list is untouched. No existing data changes.
-- The figures hold only numbers (rupees, basis points); no name or text can be stored through the door.
--
-- Rollback: alter table public.incentive_owner_docs drop constraint incentive_owner_docs_figures_shape,
--   drop column figures, drop column figures_updated_at; drop function public.incentive_owner_figures_save(text, jsonb, timestamptz);
--   drop function public.incentive_owner_figure_ok(jsonb, numeric); then re-create incentive_owner_doc_read from 20271044000000.


-- ═══ 1. The two columns ═════════════════════════════════════════════════════════════════════════════════

alter table public.incentive_owner_docs
  add column figures            jsonb,
  add column figures_updated_at timestamptz;

alter table public.incentive_owner_docs
  add constraint incentive_owner_docs_figures_shape check (
    figures is null
    or (kind = 'structure' and jsonb_typeof(figures) = 'object' and figures_updated_at is not null));


-- ═══ 2. The helper, the door and the re-created read door ═══════════════════════════════════════════════

-- Internal: a JSON number that is a whole number from 0 to p_max.
create or replace function public.incentive_owner_figure_ok(p_v jsonb, p_max numeric)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select jsonb_typeof(p_v) = 'number'
     and (p_v #>> '{}')::numeric between 0 and p_max
     and (p_v #>> '{}')::numeric = trunc((p_v #>> '{}')::numeric)
$fn$;

-- Save the figures of ONE structure page. expected_at is the figures_updated_at the page was opened with (null when
-- nothing had been saved yet); a different value means another tab saved in between and nothing is written.
create or replace function public.incentive_owner_figures_save(p_key text, p_figures jsonb, p_expected_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor   uuid := public.incentive_assert_owner();
  v_doc     public.incentive_owner_docs%rowtype;
  v_allowed constant text[] := array['newTarget', 'newFixed', 'oldFixed', 'deduction', 'flatBp', 'stepBp', 'stepAbove',
                                     'caps', 'bandFrom', 'teamRateBp', 'teamCapPerOrder', 'teamJuniorMin', 'oldTarget', 'oldRatesBp'];
  v_k       text;
  v_v       jsonb;
  v_sub     text;
  v_e       jsonb;
  v_now     timestamptz := clock_timestamp();
begin
  if p_figures is null or jsonb_typeof(p_figures) <> 'object' or length(p_figures::text) > 4000 then
    raise exception 'INCENTIVE_FIGURES_INVALID: the figures are not in the right shape' using errcode = '22023';
  end if;

  for v_k, v_v in select e.key, e.value from jsonb_each(p_figures) e loop
    if not (v_k = any (v_allowed)) then
      raise exception 'INCENTIVE_FIGURES_INVALID: "%" is not a figure on this page', v_k using errcode = '22023';
    end if;
    if v_k in ('caps', 'bandFrom') then
      if jsonb_typeof(v_v) <> 'array' or jsonb_array_length(v_v) > 12 then
        raise exception 'INCENTIVE_FIGURES_INVALID: % must be a short list of numbers', v_k using errcode = '22023';
      end if;
      for v_e in select x from jsonb_array_elements(v_v) x loop
        if not public.incentive_owner_figure_ok(v_e, 1e12) then
          raise exception 'INCENTIVE_FIGURES_INVALID: % must hold whole numbers, 0 or more', v_k using errcode = '22023';
        end if;
      end loop;
    elsif v_k = 'oldRatesBp' then
      if jsonb_typeof(v_v) <> 'object' or (select count(*) from jsonb_object_keys(v_v)) > 20 then
        raise exception 'INCENTIVE_FIGURES_INVALID: oldRatesBp must be a short list of rates' using errcode = '22023';
      end if;
      for v_sub, v_e in select e.key, e.value from jsonb_each(v_v) e loop
        if v_sub !~ '^[a-z0-9_]{1,40}$' or not public.incentive_owner_figure_ok(v_e, 10000) then
          raise exception 'INCENTIVE_FIGURES_INVALID: a rate is not a whole number of basis points' using errcode = '22023';
        end if;
      end loop;
    elsif v_k in ('flatBp', 'stepBp', 'teamRateBp') then
      if not public.incentive_owner_figure_ok(v_v, 10000) then
        raise exception 'INCENTIVE_FIGURES_INVALID: % must be a whole number of basis points, 0 to 10000', v_k using errcode = '22023';
      end if;
    elsif not public.incentive_owner_figure_ok(v_v, 1e12) then
      raise exception 'INCENTIVE_FIGURES_INVALID: % must be a whole number, 0 or more', v_k using errcode = '22023';
    end if;
  end loop;

  select * into v_doc from public.incentive_owner_docs d where d.doc_key = p_key for update;
  if not found or v_doc.kind <> 'structure' then
    raise exception 'INCENTIVE_OWNER_DOC_NOT_FOUND: that page is not there' using errcode = 'P0002';
  end if;
  if v_doc.figures_updated_at is distinct from p_expected_at then
    raise exception 'INCENTIVE_FIGURES_STALE: the saved figures changed since this page was opened' using errcode = '40001';
  end if;

  update public.incentive_owner_docs set figures = p_figures, figures_updated_at = v_now where doc_key = p_key;
  return jsonb_build_object('figures_updated_at', v_now);
end;
$fn$;

-- One document with its content, now with its saved figures. Same signature and grants as before.
create or replace function public.incentive_owner_doc_read(p_key text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor uuid := public.incentive_assert_owner();
  v_doc   public.incentive_owner_docs%rowtype;
begin
  select * into v_doc from public.incentive_owner_docs d where d.doc_key = p_key;
  if not found then
    raise exception 'INCENTIVE_OWNER_DOC_NOT_FOUND: that page is not there' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'doc_key', v_doc.doc_key, 'title', v_doc.title, 'kind', v_doc.kind,
    'body', v_doc.body, 'payload', v_doc.payload, 'updated_at', v_doc.updated_at,
    'figures', v_doc.figures, 'figures_updated_at', v_doc.figures_updated_at);
end;
$fn$;

revoke all on function public.incentive_owner_figure_ok(jsonb, numeric)                   from public, anon, authenticated;
revoke all on function public.incentive_owner_figures_save(text, jsonb, timestamptz)      from public, anon;
revoke all on function public.incentive_owner_doc_read(text)                              from public, anon;
grant execute on function public.incentive_owner_figures_save(text, jsonb, timestamptz)   to authenticated;
grant execute on function public.incentive_owner_doc_read(text)                           to authenticated;


-- ═══ 3. Self-check (runs with the migration; a failure aborts it) ═══════════════════════════════════════

do $check$
declare
  v_fn text;
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'incentive_owner_docs' and column_name = 'figures')
     or not exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = 'incentive_owner_docs' and column_name = 'figures_updated_at') then
    raise exception 'SELF-CHECK: the figures columns are missing';
  end if;
  -- the table is still closed: the migration must not have opened anything
  if not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                  where n.nspname = 'public' and c.relname = 'incentive_owner_docs' and c.relrowsecurity) then
    raise exception 'SELF-CHECK: incentive_owner_docs has no row level security';
  end if;
  if has_table_privilege('anon', 'public.incentive_owner_docs', 'select, insert, update, delete')
     or has_table_privilege('authenticated', 'public.incentive_owner_docs', 'select, insert, update, delete') then
    raise exception 'SELF-CHECK: a client role can touch incentive_owner_docs directly';
  end if;
  if exists (select 1 from pg_policy p where p.polrelid = 'public.incentive_owner_docs'::regclass) then
    raise exception 'SELF-CHECK: incentive_owner_docs must have no policy: the functions are the only door';
  end if;
  -- nothing was saved by the migration itself
  if exists (select 1 from public.incentive_owner_docs where figures is not null or figures_updated_at is not null) then
    raise exception 'SELF-CHECK: figures are saved only by the owner, never by a migration';
  end if;

  foreach v_fn in array array['public.incentive_owner_figure_ok(jsonb, numeric)', 'public.incentive_owner_figures_save(text, jsonb, timestamptz)'] loop
    if not exists (select 1 from pg_proc p, unnest(coalesce(p.proconfig, '{}')) cfg
                    where p.oid = v_fn::regprocedure and cfg like 'search_path=%') then
      raise exception 'SELF-CHECK: % must pin its search_path', v_fn;
    end if;
    if has_function_privilege('anon', v_fn, 'execute') then
      raise exception 'SELF-CHECK: anon must not execute %', v_fn;
    end if;
  end loop;
  if not (select prosecdef from pg_proc where oid = 'public.incentive_owner_figures_save(text, jsonb, timestamptz)'::regprocedure) then
    raise exception 'SELF-CHECK: the save door must be SECURITY DEFINER';
  end if;
  if has_function_privilege('authenticated', 'public.incentive_owner_figure_ok(jsonb, numeric)', 'execute') then
    raise exception 'SELF-CHECK: the helper is internal; no client may call it';
  end if;
  if not has_function_privilege('authenticated', 'public.incentive_owner_figures_save(text, jsonb, timestamptz)', 'execute') then
    raise exception 'SELF-CHECK: signed-in users must be able to call the save door (it re-checks the caller)';
  end if;
  if pg_get_functiondef('public.incentive_owner_figures_save(text, jsonb, timestamptz)'::regprocedure) not like '%incentive_assert_owner()%'
     or pg_get_functiondef('public.incentive_owner_doc_read(text)'::regprocedure) not like '%incentive_assert_owner()%' then
    raise exception 'SELF-CHECK: both doors must ask the lock first';
  end if;
  if pg_get_functiondef('public.incentive_owner_doc_read(text)'::regprocedure) not like '%figures_updated_at%' then
    raise exception 'SELF-CHECK: the read door must return the saved figures';
  end if;
end $check$;
