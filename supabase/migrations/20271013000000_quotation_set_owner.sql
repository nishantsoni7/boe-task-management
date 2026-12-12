-- Change the sales person of a quotation (owner, 2026-12-12: "allow me to modify the sales person of a created lead ... ONce i add the
-- sales person name, the lead will be visible at the sales person quotation section"; plan approved "Yes, build it"). Three of Saksham's
-- quotations sat under the owner's name because Duplicate gave the copy to whoever pressed it.
--
--   quotation_set_owner(id, owner)
--     Only an administrator or the pricing desk (edit + see all), the same people who may start a quotation for somebody else; the new
--     person must be active and able to make quotations. Works at any status. The quote number does NOT change (it is already on lead notes
--     and on anything sent), so it keeps the first owner's initials. "My quotations" is owner OR creator, so the person who made it still
--     sees it. The change is recorded as a 'saved' event with owner_from / owner_to (no new event kind, so no table change). Like any
--     change, it moves updated_at.
--
-- ADDITIVE: one new function; no table, column, policy or data changes. No backup is needed for this file.
--
-- ROLLBACK: drop function public.quotation_set_owner(uuid, uuid);

create or replace function public.quotation_set_owner(p_id uuid, p_owner uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare a record; q public.quotations;
begin
  select * into a from public.quotation_actor();
  if not (a.p_admin or (a.p_edit and a.p_view_all)) then
    raise exception 'QUOTATIONS_FORBIDDEN: only an administrator or the pricing desk may change the sales person' using errcode = '42501';
  end if;
  select * into q from public.quotations where id = p_id for update;
  if q.id is null then
    raise exception 'QUOTATION_NOT_FOUND' using errcode = 'P0002';
  end if;
  if p_owner is null or not public.quotation_can_own(p_owner) then
    raise exception 'QUOTATION_INVALID: that person cannot own quotations' using errcode = '22023';
  end if;
  if q.owner_id = p_owner then return; end if;
  update public.quotations set owner_id = p_owner where id = p_id;
  insert into public.quotation_events (quotation_id, actor_id, kind, detail)
  values (p_id, a.p_uid, 'saved', jsonb_build_object('owner_from', q.owner_id, 'owner_to', p_owner));
end $$;
revoke all on function public.quotation_set_owner(uuid, uuid) from public, anon;
grant execute on function public.quotation_set_owner(uuid, uuid) to authenticated;

do $$
begin
  if has_function_privilege('anon', 'public.quotation_set_owner(uuid, uuid)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.quotation_set_owner(uuid, uuid)', 'EXECUTE') then
    raise exception 'QUOTATION_SET_OWNER: must be callable by signed-in people only';
  end if;
end $$;
