-- Fabric Library: Indoor / Outdoor / Both per catalog (owner, 15 Dec 2026), so sales can filter catalogs by where the
-- fabric will be used. One required choice per catalog ("both" = performance fabric that works in either place).
--   fabric_catalogs.use_for   'indoor' | 'outdoor' | 'both'. Existing rows take 'indoor' (no live catalog existed).
-- fabric_save_catalog is restated from 20271019000000 with one change: it requires p_data->>'use_for'.

alter table public.fabric_catalogs
  add column use_for text not null default 'indoor' check (use_for in ('indoor', 'outdoor', 'both'));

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
  if exists (select 1 from public.fabric_catalogs c
             where lower(c.name) = lower(v_name) and c.deleted_at is null and c.id is distinct from p_id) then
    raise exception 'FABRIC_INVALID: A catalog called % already exists', v_name using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.fabric_catalogs (name, fabric_type, supplier, details, rate, shown_to_sales, use_for, created_by, updated_by)
    values (v_name, v_type, v_sup, v_det, v_rate, v_show, v_use, v_uid, v_uid)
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
         shown_to_sales = v_show, use_for = v_use, updated_by = v_uid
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
