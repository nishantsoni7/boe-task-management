-- Fabric Library (owner, 27 Dec 2026): each catalog carries its Martindale rub count, weight, width, weave and care
-- instructions, shown beside the swatch. The rub count and care are mandatory when a catalog is saved; the columns stay
-- nullable because catalogs saved before this have none. fabric_save_catalog is restated from 20271020000000.
alter table public.fabric_catalogs
  add column martindale text check (martindale is null or char_length(martindale) between 1 and 40),
  add column gsm        text check (gsm        is null or char_length(gsm)        between 1 and 40),
  add column width      text check (width      is null or char_length(width)      between 1 and 40),
  add column weave      text check (weave      is null or char_length(weave)      between 1 and 60),
  add column care       text check (care       is null or char_length(care)       between 1 and 1000);

create or replace function public.fabric_save_catalog(p_id uuid, p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid  uuid := public.fabric_manager();
  v_name text := btrim(coalesce(p_data->>'name', ''));
  v_type text := nullif(btrim(coalesce(p_data->>'fabric_type', '')), '');
  v_sup  text := nullif(btrim(coalesce(p_data->>'supplier', '')), '');
  v_det  text := nullif(btrim(coalesce(p_data->>'details', '')), '');
  v_rate integer := public.fabric_rate_of(p_data->'rate', 'The rate');
  v_show boolean := coalesce((p_data->>'shown_to_sales')::boolean, false);
  v_use  text := p_data->>'use_for';
  v_martindale text := nullif(btrim(coalesce(p_data->>'martindale', '')), '');
  v_gsm  text := nullif(btrim(coalesce(p_data->>'gsm', '')), '');
  v_width text := nullif(btrim(coalesce(p_data->>'width', '')), '');
  v_weave text := nullif(btrim(coalesce(p_data->>'weave', '')), '');
  v_care text := nullif(btrim(coalesce(p_data->>'care', '')), '');
  v_old  public.fabric_catalogs;
  v_id   uuid;
begin
  if char_length(v_name) not between 1 and 80 then
    raise exception 'FABRIC_INVALID: Give the catalog a name (up to 80 letters)' using errcode = '22023';
  end if;
  if v_use is null or v_use not in ('indoor', 'outdoor', 'both') then
    raise exception 'FABRIC_INVALID: Choose Indoor, Outdoor or Both' using errcode = '22023';
  end if;
  if v_rate is null then
    raise exception 'FABRIC_INVALID: Give the catalog a rate per metre' using errcode = '22023';
  end if;
  if char_length(v_type) > 60 or char_length(v_sup) > 120 or char_length(v_det) > 500 then
    raise exception 'FABRIC_INVALID: Type up to 60, supplier up to 120 and details up to 500 letters' using errcode = '22023';
  end if;
  -- Mandatory (owner, 27 Dec 2026). A key that is not sent at all is a page opened before this change: its values stay.
  if (p_data ? 'martindale' and v_martindale is null) or (p_data ? 'care' and v_care is null) then
    raise exception 'FABRIC_INVALID: Give the Martindale rub count and the care instructions' using errcode = '22023';
  end if;
  if char_length(v_martindale) > 40 or char_length(v_gsm) > 40 or char_length(v_width) > 40 or char_length(v_weave) > 60 or char_length(v_care) > 1000 then
    raise exception 'FABRIC_INVALID: Rub count, weight and width up to 40, weave up to 60 and care up to 1000 letters' using errcode = '22023';
  end if;
  if exists (select 1 from public.fabric_catalogs c
             where lower(c.name) = lower(v_name) and c.deleted_at is null and c.id is distinct from p_id) then
    raise exception 'FABRIC_INVALID: A catalog called % already exists', v_name using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.fabric_catalogs (name, fabric_type, supplier, details, rate, shown_to_sales, use_for, martindale, gsm, width, weave, care, created_by, updated_by)
    values (v_name, v_type, v_sup, v_det, v_rate, v_show, v_use, v_martindale, v_gsm, v_width, v_weave, v_care, v_uid, v_uid)
    returning id into v_id;
    insert into public.fabric_events (catalog_id, kind, detail, actor)
    values (v_id, 'catalog_created', jsonb_build_object('name', v_name, 'rate', v_rate), v_uid);
    return v_id;
  end if;

  select * into v_old from public.fabric_catalogs where id = p_id and deleted_at is null for update;
  if not found then
    raise exception 'FABRIC_NOT_FOUND: This catalog no longer exists' using errcode = 'P0002';
  end if;
  update public.fabric_catalogs
     set name = v_name, fabric_type = v_type, supplier = v_sup, details = v_det, rate = v_rate,
         shown_to_sales = v_show, use_for = v_use, updated_by = v_uid,
         martindale = case when p_data ? 'martindale' then v_martindale else martindale end,
         gsm = case when p_data ? 'gsm' then v_gsm else gsm end,
         width = case when p_data ? 'width' then v_width else width end,
         weave = case when p_data ? 'weave' then v_weave else weave end,
         care = case when p_data ? 'care' then v_care else care end
   where id = p_id;
  insert into public.fabric_events (catalog_id, kind, detail, actor)
  values (p_id, 'catalog_updated', jsonb_build_object('name', v_name, 'shown_to_sales', v_show, 'use_for', v_use), v_uid);
  if v_old.rate <> v_rate then
    insert into public.fabric_events (catalog_id, kind, detail, actor)
    values (p_id, 'rates_changed', jsonb_build_object('scope', 'catalog', 'mode', 'set', 'from', v_old.rate, 'to', v_rate), v_uid);
  end if;
  return p_id;
end;
$$;
revoke all on function public.fabric_save_catalog(uuid, jsonb) from public, anon;
grant execute on function public.fabric_save_catalog(uuid, jsonb) to authenticated;
