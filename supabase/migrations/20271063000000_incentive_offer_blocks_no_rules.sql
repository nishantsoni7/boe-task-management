-- A private page made of blocks is for a person on another scheme, and its figures are part of the page itself. The two
-- doors a person reads through sent the senior rule set along with every page; for a page of blocks they now send none,
-- so nobody can read a scheme that is not theirs. Both functions are otherwise word for word as in 20271060000000.
--
-- Changes no table and no data. Grants are kept: the functions are replaced in place.
-- Rollback: run the same two functions from 20271060000000 again.

create or replace function public.incentive_my_offer()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_me  uuid := auth.uid();
  v_doc public.incentive_owner_docs%rowtype;
  v_ver public.incentive_offer_versions%rowtype;
begin
  if v_me is null then
    raise exception 'INCENTIVE_UNAUTHENTICATED: sign in first' using errcode = '28000';
  end if;
  if not exists (select 1 from public.users u where u.id = v_me and u.is_active) then
    return null;
  end if;

  select v.* into v_ver
    from public.incentive_offer_versions v
    join public.incentive_owner_docs d on d.doc_key = v.doc_key
   where v.user_id = v_me and v.version > 0
     and (v.accepted_at is not null or d.shared_with = v_me)
   order by v.locked_at desc limit 1;
  if v_ver.id is not null then
    return jsonb_build_object(
      'title', v_ver.title, 'payload', v_ver.payload, 'figures', v_ver.figures, 'rules', case when v_ver.payload ->> 'layout' = 'blocks' then null else v_ver.rules end,
      'updated_at', v_ver.locked_at, 'shared_at', v_ver.locked_at,
      'version_id', v_ver.id, 'version', v_ver.version,
      'can_accept', coalesce(public.incentive_offer_pending(v_me) = v_ver.id, false),
      'history', public.incentive_offer_history(v_ver.doc_key, v_me, true));
  end if;

  select * into v_doc from public.incentive_owner_docs d where d.shared_with = v_me and d.kind = 'structure';
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'title', v_doc.title, 'payload', v_doc.payload, 'figures', v_doc.figures,
    'updated_at', v_doc.updated_at, 'shared_at', v_doc.shared_at, 'rules', case when v_doc.payload ->> 'layout' = 'blocks' then null else public.incentive_offer_rules() end);
end;
$fn$;

create or replace function public.incentive_offer_version_read(p_version uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_me  uuid := auth.uid();
  v_ver public.incentive_offer_versions%rowtype;
begin
  if v_me is null then
    raise exception 'INCENTIVE_UNAUTHENTICATED: sign in first' using errcode = '28000';
  end if;
  select v.* into v_ver from public.incentive_offer_versions v
    join public.incentive_owner_docs d on d.doc_key = v.doc_key
   where v.id = p_version
     and exists (select 1 from public.users u where u.id = v_me and u.is_active)
     and (v.user_id is distinct from v_me or v.accepted_at is not null or d.shared_with = v_me);
  if v_ver.id is null then
    raise exception 'INCENTIVE_OWNER_DOC_NOT_FOUND: that page is not there' using errcode = 'P0002';
  end if;
  if v_ver.user_id <> v_me then
    perform public.incentive_assert_owner();
  end if;
  return jsonb_build_object(
    'title', v_ver.title, 'payload', v_ver.payload, 'figures', v_ver.figures, 'rules', case when v_ver.payload ->> 'layout' = 'blocks' then null else v_ver.rules end, 'version', v_ver.version);
end;
$fn$;

do $check$
declare v_fn regprocedure;
begin
  foreach v_fn in array array['public.incentive_my_offer()'::regprocedure, 'public.incentive_offer_version_read(uuid)'::regprocedure] loop
    if has_function_privilege('anon', v_fn, 'execute') or not has_function_privilege('authenticated', v_fn, 'execute') then
      raise exception 'SELF-CHECK: % must be for signed-in people only', v_fn;
    end if;
    if not (select prosecdef from pg_proc where oid = v_fn) then
      raise exception 'SELF-CHECK: % must be SECURITY DEFINER', v_fn;
    end if;
  end loop;
end;
$check$;
