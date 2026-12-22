-- Deleting a quotation also removes the picture files only it held (owner, 22 Dec 2026). Until now quotation_delete (20270817000000) left
-- every picture in storage, and a stock fabric pick copies its swatch, so each pick left two files (clean original + logo-marked copy).
-- POST /api/quotations/delete runs quotation_delete as the caller, then asks this function which of the deleted quotation's paths nothing
-- still holds, and removes those from 'quotation-originals' and 'quotation-images' with the service client.
-- "Holds" = a quotation line's picture, one of its reference pictures, a client choice's swatch, or anything in a sent version's frozen copy
-- (a duplicated quotation shares its original's pictures, and its versions keep them). pricing_photo_facts is a cache of what was read from
-- a photo, not a use. Only the service role may call it: the answer says which files are unused, nothing more.
-- New function only: no table, column or row changes. Rollback (by hand): drop function public.quotation_pictures_unused(text[]).

begin;

create or replace function public.quotation_pictures_unused(p_paths text[])
returns text[] language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce(array_agg(distinct p), '{}')
  from unnest(p_paths) p
  where p ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$'
    and not exists (
      select 1 from public.quotation_lines l
      where l.image_path = p
         or strpos(l.reference_images::text, '"' || p || '"') > 0
         or strpos(coalesce(l.client_choices::text, ''), '"' || p || '"') > 0)
    and not exists (select 1 from public.quotation_versions v where strpos(v.doc::text, '"' || p || '"') > 0)
$$;
revoke all on function public.quotation_pictures_unused(text[]) from public, anon, authenticated;
grant execute on function public.quotation_pictures_unused(text[]) to service_role;

-- Self-check: a picture a line holds is never called unused, a made-up one is, and signed-in people cannot ask.
do $check$
declare v_used text; v_free text := '00000000-0000-0000-0000-000000000000/00000000-0000-0000-0000-000000000001.jpg'; v_out text[];
begin
  select image_path into v_used from public.quotation_lines where image_path is not null limit 1;
  v_out := public.quotation_pictures_unused(array[v_free] || coalesce(array[v_used], '{}'));
  if v_out is distinct from array[v_free] then raise exception 'QUOTATION_PICTURES_UNUSED: wrong answer %', v_out; end if;
  if has_function_privilege('authenticated', 'public.quotation_pictures_unused(text[])', 'execute') then
    raise exception 'QUOTATION_PICTURES_UNUSED: must not be callable by signed-in people';
  end if;
end $check$;

commit;
