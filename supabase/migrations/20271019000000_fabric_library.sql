-- Fabric Library (owner, 14 Dec 2026): BOE Standard fabric catalogs, each shade with its code and photo, and the rate per
-- metre the CLIENT is charged (before GST). Kept in Inventory; read by Quotations when a salesperson picks a fabric.
--
-- WHO DOES WHAT
--   inventory.manage_fabrics  add and change catalogs, shades, photos and rates (new action, protected, nobody holds it
--                             until an administrator grants it per person; Admin role holds it). Owner's people: Nitish,
--                             the social media person who shoots the swatches, and the owner.
--   inventory.view / quotations entry   READ the catalogs and shades that are shown to sales.
-- Every write goes through a SECURITY DEFINER function below that re-checks the caller; the tables refuse direct writes.
--
-- THE RATE
--   fabric_catalogs.rate     the catalog's rate, whole rupees per metre, for the client.
--   fabric_shades.own_rate   NULL = the shade takes the catalog rate; a number = this shade's own rate.
--   A quotation copies the rate when the fabric is picked, so changing a rate here never changes a quotation already made.
--   fabric_set_rates changes the whole catalog or chosen shades: set a rate, raise / lower by a percent, or clear own rates.
--
-- PHOTOS live in the public bucket 'fabric-swatches' (a quotation's client link shows them); paths are
-- '{uploader uuid}/{uuid}.jpg', unguessable and carrying no price. JPEG only, 3 MB.
--
-- DELETE is a soft delete (deleted_at). Codes and catalog names are unique among live rows only.
--
-- ROLLBACK: drop the three fabric_* tables and the fabric_* functions, restate inventory_my_access from
-- 20270313000000, delete the storage policies named fabric_swatches_*, empty and delete the bucket, and delete the
-- module_permission_actions / role_permissions rows of inventory.manage_fabrics and its permission_actions row.

do $dep$
begin
  if to_regclass('public.users') is null
     or to_regprocedure('public.module_entry_open(text)') is null
     or to_regprocedure('public.resolve_permission(uuid,text,text)') is null
     or to_regprocedure('public.set_updated_at()') is null
     or to_regprocedure('public.inventory_actor()') is null then
    raise exception 'DEPENDENCY MISSING: users, module_entry_open, resolve_permission, set_updated_at and inventory_actor must exist';
  end if;
  if not exists (select 1 from public.permission_modules where module_key = 'inventory') then
    raise exception 'DEPENDENCY MISSING: permission module inventory';
  end if;
end $dep$;


-- ═══ 1. The action (mirrors src/lib/permissions/modules.ts) ═════════════════════════════════════════════

insert into public.permission_actions (action_key, display_name, is_system)
values ('manage_fabrics', 'Manage Fabrics', false)
on conflict (action_key) do nothing;

insert into public.module_permission_actions (module_id, action_id, default_allowed)
select pm.id, pa.id, false
from public.permission_modules pm
join public.permission_actions pa on pa.action_key = 'manage_fabrics'
where pm.module_key = 'inventory'
on conflict (module_id, action_id) do nothing;

insert into public.role_permissions (role, module_id, action_id, allowed)
select 'admin', mpa.module_id, mpa.action_id, true
from public.module_permission_actions mpa
join public.permission_modules pm on pm.id = mpa.module_id and pm.module_key = 'inventory'
join public.permission_actions pa on pa.id = mpa.action_id and pa.action_key = 'manage_fabrics'
on conflict (role, module_id, action_id) do nothing;


-- ═══ 2. Tables ══════════════════════════════════════════════════════════════════════════════════════════

create table public.fabric_catalogs (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (char_length(name) between 1 and 80 and name = btrim(name)),
  fabric_type     text check (fabric_type is null or char_length(fabric_type) between 1 and 60),
  supplier        text check (supplier is null or char_length(supplier) between 1 and 120),
  details         text check (details is null or char_length(details) between 1 and 500),
  rate            integer not null check (rate between 0 and 1000000),
  shown_to_sales  boolean not null default false,
  created_by      uuid not null references public.users(id),
  created_at      timestamptz not null default now(),
  updated_by      uuid not null references public.users(id),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz
);
create unique index fabric_catalogs_name_live on public.fabric_catalogs (lower(name)) where deleted_at is null;
create trigger fabric_catalogs_updated_at before update on public.fabric_catalogs
  for each row execute function public.set_updated_at();

create table public.fabric_shades (
  id              uuid primary key default gen_random_uuid(),
  catalog_id      uuid not null references public.fabric_catalogs(id) on delete cascade,
  code            text not null check (code ~ '^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,39}$' and code = btrim(code)),
  colour          text check (colour is null or char_length(colour) between 1 and 60),
  photo_path      text not null unique
                  check (photo_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'),
  own_rate        integer check (own_rate is null or own_rate between 0 and 1000000),
  shown_to_sales  boolean not null default true,
  created_by      uuid not null references public.users(id),
  created_at      timestamptz not null default now(),
  updated_by      uuid not null references public.users(id),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz
);
create unique index fabric_shades_code_live on public.fabric_shades (catalog_id, upper(code)) where deleted_at is null;
create index fabric_shades_catalog_idx on public.fabric_shades (catalog_id) where deleted_at is null;
create trigger fabric_shades_updated_at before update on public.fabric_shades
  for each row execute function public.set_updated_at();

-- Append-only history: who added, changed, re-priced or removed what (the catalog page shows the price history).
create table public.fabric_events (
  id          bigint generated always as identity primary key,
  catalog_id  uuid not null references public.fabric_catalogs(id) on delete cascade,
  kind        text not null check (kind in ('catalog_created', 'catalog_updated', 'catalog_removed', 'shades_added',
                                            'shade_updated', 'shades_shown', 'shades_hidden', 'shades_removed', 'rates_changed')),
  detail      jsonb not null default '{}'::jsonb,
  actor       uuid not null references public.users(id),
  created_at  timestamptz not null default now()
);
create index fabric_events_catalog_idx on public.fabric_events (catalog_id, created_at desc);


-- ═══ 3. Access ══════════════════════════════════════════════════════════════════════════════════════════

-- May the signed-in person manage fabrics? Never raises (RLS policies ask it).
create or replace function public.fabric_can_manage()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((
    select u.role = 'admin' or public.resolve_permission(u.id, 'inventory', 'manage_fabrics')
    from public.users u
    where u.id = auth.uid() and u.is_active and not coalesce(u.is_deleted, false)
  ), false);
$$;
revoke all on function public.fabric_can_manage() from public, anon;
grant execute on function public.fabric_can_manage() to authenticated;

-- Internal: the signed-in manager, or FABRIC_FORBIDDEN. Not callable by clients.
create or replace function public.fabric_manager()
returns uuid
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not public.fabric_can_manage() then
    raise exception 'FABRIC_FORBIDDEN: Only someone allowed to manage fabrics can do this' using errcode = '42501';
  end if;
  return auth.uid();
end;
$$;
revoke all on function public.fabric_manager() from public, anon, authenticated;

-- What the Inventory screens may SHOW: 20270313000000's keys plus manage_fabrics.
create or replace function public.inventory_my_access()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare a record;
begin
  select * into a from public.inventory_actor();
  return jsonb_build_object('create', a.p_create, 'edit', a.p_edit, 'delete', a.p_delete, 'approve', a.p_approve,
                            'manage_fabrics', public.fabric_can_manage());
end;
$$;
revoke all on function public.inventory_my_access() from public, anon;
grant execute on function public.inventory_my_access() to authenticated;

-- Internal: may this caller upload a swatch photo to their own folder?
create or replace function public.fabric_can_upload(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
     and p_name ~ ('^' || auth.uid()::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$')
     and public.fabric_can_manage();
$$;
revoke all on function public.fabric_can_upload(text) from public, anon;
grant execute on function public.fabric_can_upload(text) to authenticated;


-- ═══ 4. Row security: read only, for Inventory or Quotations; hidden rows only for managers ══════════════

alter table public.fabric_catalogs enable row level security;
alter table public.fabric_shades   enable row level security;
alter table public.fabric_events   enable row level security;

revoke all on public.fabric_catalogs, public.fabric_shades, public.fabric_events from anon, authenticated, public;
grant select on public.fabric_catalogs, public.fabric_shades, public.fabric_events to authenticated;

create policy fabric_catalogs_select on public.fabric_catalogs
  for select to authenticated
  using (
    deleted_at is null
    and (public.module_entry_open('inventory') or public.module_entry_open('quotations'))
    and (shown_to_sales or public.fabric_can_manage())
  );

-- A shade is read only through a catalog the reader may read (that policy applies inside the EXISTS).
create policy fabric_shades_select on public.fabric_shades
  for select to authenticated
  using (
    deleted_at is null
    and (shown_to_sales or public.fabric_can_manage())
    and exists (select 1 from public.fabric_catalogs c where c.id = catalog_id)
  );

create policy fabric_events_select on public.fabric_events
  for select to authenticated
  using (public.fabric_can_manage());


-- ═══ 5. Photos ══════════════════════════════════════════════════════════════════════════════════════════

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fabric-swatches', 'fabric-swatches', true, 3145728, array['image/jpeg'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists fabric_swatches_insert on storage.objects;
create policy fabric_swatches_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'fabric-swatches' and public.fabric_can_upload(name));

-- A client may remove only its own upload that no shade names (clean-up of an abandoned add).
drop policy if exists fabric_swatches_delete on storage.objects;
create policy fabric_swatches_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'fabric-swatches'
    and owner_id = auth.uid()::text
    and not exists (select 1 from public.fabric_shades sh where sh.photo_path = name)
  );


-- ═══ 6. Writes ══════════════════════════════════════════════════════════════════════════════════════════

-- Internal: a typed rate (whole rupees, 0 to 10 lakh) or FABRIC_INVALID.
create or replace function public.fabric_rate_of(p_value jsonb, p_what text)
returns integer
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare v numeric;
begin
  if p_value is null or jsonb_typeof(p_value) = 'null' then
    return null;
  end if;
  begin
    v := (p_value #>> '{}')::numeric;
  exception when others then
    raise exception 'FABRIC_INVALID: % must be a number', p_what using errcode = '22023';
  end;
  if v < 0 or v > 1000000 or v <> round(v) then
    raise exception 'FABRIC_INVALID: % must be whole rupees from 0 to 10,00,000', p_what using errcode = '22023';
  end if;
  return v::integer;
end;
$$;
revoke all on function public.fabric_rate_of(jsonb, text) from public, anon, authenticated;

-- Internal: a photo path the caller uploaded (or any, for an admin) that no other shade uses.
create or replace function public.fabric_check_photo(p_path text, p_uid uuid, p_shade_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if p_path is null or p_path !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$' then
    raise exception 'FABRIC_INVALID: A photo path is not valid' using errcode = '22023';
  end if;
  if exists (select 1 from public.fabric_shades s where s.photo_path = p_path and s.id is distinct from p_shade_id) then
    raise exception 'FABRIC_INVALID: A photo already belongs to another shade' using errcode = '22023';
  end if;
  if not exists (select 1 from storage.objects o
                 where o.bucket_id = 'fabric-swatches' and o.name = p_path
                   and (o.owner_id = p_uid::text
                        or exists (select 1 from public.users u where u.id = p_uid and u.role = 'admin'))) then
    raise exception 'FABRIC_INVALID: A photo has not finished uploading' using errcode = '22023';
  end if;
end;
$$;
revoke all on function public.fabric_check_photo(text, uuid, uuid) from public, anon, authenticated;

-- Create (p_id null) or change a catalog. p_data: name, fabric_type, supplier, details, rate, shown_to_sales (all sent).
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
  v_old  public.fabric_catalogs;
  v_id   uuid;
begin
  if char_length(v_name) not between 1 and 80 then
    raise exception 'FABRIC_INVALID: Give the catalog a name (up to 80 letters)' using errcode = '22023';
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
    insert into public.fabric_catalogs (name, fabric_type, supplier, details, rate, shown_to_sales, created_by, updated_by)
    values (v_name, v_type, v_sup, v_det, v_rate, v_show, v_uid, v_uid)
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
         shown_to_sales = v_show, updated_by = v_uid
   where id = p_id;
  insert into public.fabric_events (catalog_id, kind, detail, actor)
  values (p_id, 'catalog_updated', jsonb_build_object('name', v_name, 'shown_to_sales', v_show), v_uid);
  if v_old.rate <> v_rate then
    insert into public.fabric_events (catalog_id, kind, detail, actor)
    values (p_id, 'rates_changed', jsonb_build_object('scope', 'catalog', 'mode', 'set', 'from', v_old.rate, 'to', v_rate), v_uid);
  end if;
  return p_id;
end;
$$;
revoke all on function public.fabric_save_catalog(uuid, jsonb) from public, anon;
grant execute on function public.fabric_save_catalog(uuid, jsonb) to authenticated;

create or replace function public.fabric_remove_catalog(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_uid uuid := public.fabric_manager();
begin
  update public.fabric_catalogs set deleted_at = now(), updated_by = v_uid where id = p_id and deleted_at is null;
  if not found then
    raise exception 'FABRIC_NOT_FOUND: This catalog no longer exists' using errcode = 'P0002';
  end if;
  insert into public.fabric_events (catalog_id, kind, actor) values (p_id, 'catalog_removed', v_uid);
end;
$$;
revoke all on function public.fabric_remove_catalog(uuid) from public, anon;
grant execute on function public.fabric_remove_catalog(uuid) to authenticated;

-- Add shades in bulk. p_rows: [{code, colour?, own_rate?, photo_path, replace?}], at most 300. A code that exists is
-- refused unless replace is true: then its photo (and a colour or own rate given) is replaced. All or nothing.
create or replace function public.fabric_add_shades(p_catalog_id uuid, p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public.fabric_manager();
  r jsonb;
  v_code text; v_colour text; v_rate integer; v_path text; v_existing uuid;
  v_added int := 0; v_replaced int := 0; v_codes text[] := '{}';
begin
  if not exists (select 1 from public.fabric_catalogs where id = p_catalog_id and deleted_at is null) then
    raise exception 'FABRIC_NOT_FOUND: This catalog no longer exists' using errcode = 'P0002';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 300 then
    raise exception 'FABRIC_INVALID: Add between 1 and 300 shades at a time' using errcode = '22023';
  end if;
  perform 1 from public.fabric_catalogs where id = p_catalog_id for update;

  for r in select * from jsonb_array_elements(p_rows) loop
    v_code := btrim(coalesce(r->>'code', ''));
    if v_code !~ '^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,39}$' then
      raise exception 'FABRIC_INVALID: "%" is not a code. Use letters, numbers, space, dot, dash or slash (up to 40)', v_code using errcode = '22023';
    end if;
    if upper(v_code) = any (select upper(x) from unnest(v_codes) x) then
      raise exception 'FABRIC_INVALID: Code % is in the list twice', v_code using errcode = '22023';
    end if;
    v_codes := v_codes || v_code;
    v_colour := nullif(btrim(coalesce(r->>'colour', '')), '');
    if char_length(v_colour) > 60 then
      raise exception 'FABRIC_INVALID: The colour of % is longer than 60 letters', v_code using errcode = '22023';
    end if;
    v_rate := public.fabric_rate_of(r->'own_rate', 'The rate of ' || v_code);
    v_path := r->>'photo_path';

    select id into v_existing from public.fabric_shades
     where catalog_id = p_catalog_id and upper(code) = upper(v_code) and deleted_at is null;
    if v_existing is not null then
      if not coalesce((r->>'replace')::boolean, false) then
        raise exception 'FABRIC_INVALID: Code % already exists in this catalog', v_code using errcode = '22023';
      end if;
      perform public.fabric_check_photo(v_path, v_uid, v_existing);
      update public.fabric_shades
         set photo_path = v_path,
             colour = coalesce(v_colour, colour),
             own_rate = case when r ? 'own_rate' then v_rate else own_rate end,
             updated_by = v_uid
       where id = v_existing;
      v_replaced := v_replaced + 1;
    else
      perform public.fabric_check_photo(v_path, v_uid, null);
      insert into public.fabric_shades (catalog_id, code, colour, photo_path, own_rate, created_by, updated_by)
      values (p_catalog_id, v_code, v_colour, v_path, v_rate, v_uid, v_uid);
      v_added := v_added + 1;
    end if;
  end loop;

  insert into public.fabric_events (catalog_id, kind, detail, actor)
  values (p_catalog_id, 'shades_added',
          jsonb_build_object('added', v_added, 'replaced', v_replaced, 'codes', to_jsonb(v_codes[1:50])), v_uid);
  return jsonb_build_object('added', v_added, 'replaced', v_replaced);
end;
$$;
revoke all on function public.fabric_add_shades(uuid, jsonb) from public, anon;
grant execute on function public.fabric_add_shades(uuid, jsonb) to authenticated;

-- Change one shade: code, colour, and optionally photo_path (all sent; the rate goes through fabric_set_rates).
create or replace function public.fabric_update_shade(p_shade_id uuid, p_data jsonb)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public.fabric_manager();
  v_sh public.fabric_shades;
  v_code text := btrim(coalesce(p_data->>'code', ''));
  v_colour text := nullif(btrim(coalesce(p_data->>'colour', '')), '');
  v_path text := nullif(p_data->>'photo_path', '');
begin
  select * into v_sh from public.fabric_shades where id = p_shade_id and deleted_at is null for update;
  if not found then
    raise exception 'FABRIC_NOT_FOUND: This shade no longer exists' using errcode = 'P0002';
  end if;
  if v_code !~ '^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,39}$' then
    raise exception 'FABRIC_INVALID: "%" is not a code', v_code using errcode = '22023';
  end if;
  if char_length(v_colour) > 60 then
    raise exception 'FABRIC_INVALID: The colour is longer than 60 letters' using errcode = '22023';
  end if;
  if exists (select 1 from public.fabric_shades s where s.catalog_id = v_sh.catalog_id and upper(s.code) = upper(v_code)
             and s.deleted_at is null and s.id <> p_shade_id) then
    raise exception 'FABRIC_INVALID: Code % already exists in this catalog', v_code using errcode = '22023';
  end if;
  if v_path is not null and v_path <> v_sh.photo_path then
    perform public.fabric_check_photo(v_path, v_uid, p_shade_id);
  end if;
  update public.fabric_shades
     set code = v_code, colour = v_colour, photo_path = coalesce(v_path, photo_path), updated_by = v_uid
   where id = p_shade_id;
  insert into public.fabric_events (catalog_id, kind, detail, actor)
  values (v_sh.catalog_id, 'shade_updated', jsonb_build_object('code', v_code, 'was', v_sh.code), v_uid);
end;
$$;
revoke all on function public.fabric_update_shade(uuid, jsonb) from public, anon;
grant execute on function public.fabric_update_shade(uuid, jsonb) to authenticated;

-- Show, hide or remove (soft) several shades of one catalog. p_change: 'show' | 'hide' | 'remove'.
create or replace function public.fabric_change_shades(p_catalog_id uuid, p_shade_ids uuid[], p_change text)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_uid uuid := public.fabric_manager(); v_n integer; v_codes text[];
begin
  if p_change not in ('show', 'hide', 'remove') then
    raise exception 'FABRIC_INVALID: Unknown change' using errcode = '22023';
  end if;
  if coalesce(cardinality(p_shade_ids), 0) = 0 then
    raise exception 'FABRIC_INVALID: Pick at least one shade' using errcode = '22023';
  end if;
  with ch as (
    update public.fabric_shades
       set shown_to_sales = case p_change when 'show' then true when 'hide' then false else shown_to_sales end,
           deleted_at = case when p_change = 'remove' then now() else deleted_at end,
           updated_by = v_uid
     where catalog_id = p_catalog_id and id = any (p_shade_ids) and deleted_at is null
    returning code
  )
  select count(*), array_agg(code order by code) into v_n, v_codes from ch;
  if v_n = 0 then
    raise exception 'FABRIC_NOT_FOUND: Those shades no longer exist' using errcode = 'P0002';
  end if;
  insert into public.fabric_events (catalog_id, kind, detail, actor)
  values (p_catalog_id, case p_change when 'show' then 'shades_shown' when 'hide' then 'shades_hidden' else 'shades_removed' end,
          jsonb_build_object('codes', to_jsonb(v_codes[1:50]), 'count', v_n), v_uid);
  return v_n;
end;
$$;
revoke all on function public.fabric_change_shades(uuid, uuid[], text) from public, anon;
grant execute on function public.fabric_change_shades(uuid, uuid[], text) to authenticated;

-- Change rates. p_shade_ids NULL = the whole catalog, else those shades of it.
--   p_mode 'set'      p_value = the new rate. Whole catalog: the catalog rate; p_include_own clears every own rate so
--                     all shades take it. Shades: their own rate (equal to the catalog rate = cleared).
--   p_mode 'percent'  p_value = -90 to 500. Whole catalog: the catalog rate; p_include_own moves own rates by the same %.
--                     Shades: their current rate (own, else the catalog's) by that %.
--   p_mode 'clear'    shades (or, whole catalog, every shade) go back to the catalog rate.
-- Rounded to whole rupees. Returns {catalog_rate, shades}.
create or replace function public.fabric_set_rates(p_catalog_id uuid, p_shade_ids uuid[], p_mode text, p_value numeric,
                                                   p_include_own boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public.fabric_manager();
  v_cat public.fabric_catalogs;
  v_new integer; v_n integer := 0; v_codes text[];
  v_whole boolean := p_shade_ids is null;
begin
  select * into v_cat from public.fabric_catalogs where id = p_catalog_id and deleted_at is null for update;
  if not found then
    raise exception 'FABRIC_NOT_FOUND: This catalog no longer exists' using errcode = 'P0002';
  end if;
  if p_mode not in ('set', 'percent', 'clear') then
    raise exception 'FABRIC_INVALID: Unknown way to change the rate' using errcode = '22023';
  end if;
  if p_mode = 'set' and (p_value is null or p_value < 0 or p_value > 1000000 or p_value <> round(p_value)) then
    raise exception 'FABRIC_INVALID: The rate must be whole rupees from 0 to 10,00,000' using errcode = '22023';
  end if;
  if p_mode = 'percent' and (p_value is null or p_value < -90 or p_value > 500 or p_value = 0) then
    raise exception 'FABRIC_INVALID: The percent must be from -90 to 500, and not 0' using errcode = '22023';
  end if;
  if not v_whole and cardinality(p_shade_ids) = 0 then
    raise exception 'FABRIC_INVALID: Pick at least one shade' using errcode = '22023';
  end if;

  if v_whole then
    v_new := case p_mode when 'set' then p_value::integer
                         when 'percent' then least(1000000, round(v_cat.rate * (1 + p_value / 100))::integer)
                         else v_cat.rate end;
    update public.fabric_catalogs set rate = v_new, updated_by = v_uid where id = p_catalog_id;
    if p_mode = 'clear' or (p_mode = 'set' and p_include_own) then
      with ch as (update public.fabric_shades set own_rate = null, updated_by = v_uid
                   where catalog_id = p_catalog_id and deleted_at is null and own_rate is not null returning code)
      select count(*), array_agg(code order by code) into v_n, v_codes from ch;
    elsif p_mode = 'percent' and p_include_own then
      with ch as (update public.fabric_shades
                     set own_rate = least(1000000, round(own_rate * (1 + p_value / 100))::integer), updated_by = v_uid
                   where catalog_id = p_catalog_id and deleted_at is null and own_rate is not null returning code)
      select count(*), array_agg(code order by code) into v_n, v_codes from ch;
    end if;
  else
    with ch as (
      update public.fabric_shades s
         set own_rate = nullif(case p_mode
                                 when 'set' then p_value::integer
                                 when 'percent' then least(1000000, round(coalesce(s.own_rate, v_cat.rate) * (1 + p_value / 100))::integer)
                                 else null end, v_cat.rate),
             updated_by = v_uid
       where s.catalog_id = p_catalog_id and s.id = any (p_shade_ids) and s.deleted_at is null
      returning s.code
    )
    select count(*), array_agg(code order by code) into v_n, v_codes from ch;
    if v_n = 0 then
      raise exception 'FABRIC_NOT_FOUND: Those shades no longer exist' using errcode = 'P0002';
    end if;
    v_new := v_cat.rate;
  end if;

  insert into public.fabric_events (catalog_id, kind, detail, actor)
  values (p_catalog_id, 'rates_changed',
          jsonb_build_object('scope', case when v_whole then 'catalog' else 'shades' end, 'mode', p_mode, 'value', p_value,
                             'include_own', coalesce(p_include_own, false), 'from', v_cat.rate, 'to', v_new,
                             'shades', v_n, 'codes', to_jsonb((coalesce(v_codes, '{}'::text[]))[1:50])), v_uid);
  return jsonb_build_object('catalog_rate', v_new, 'shades', v_n);
end;
$$;
revoke all on function public.fabric_set_rates(uuid, uuid[], text, numeric, boolean) from public, anon;
grant execute on function public.fabric_set_rates(uuid, uuid[], text, numeric, boolean) to authenticated;


-- ═══ 7. Assertions (fail the apply rather than leave a half state) ══════════════════════════════════════

do $chk$
begin
  if not exists (
    select 1 from public.module_permission_actions mpa
      join public.permission_actions pa on pa.id = mpa.action_id
      join public.permission_modules pm on pm.id = mpa.module_id
     where pm.module_key = 'inventory' and pa.action_key = 'manage_fabrics' and mpa.default_allowed = false
  ) then
    raise exception 'ASSERT: inventory.manage_fabrics must be registered and deny-by-default';
  end if;
  if exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
              where n.nspname = 'public' and c.relname in ('fabric_catalogs', 'fabric_shades', 'fabric_events')
                and not c.relrowsecurity) then
    raise exception 'ASSERT: row security must be on for the three fabric tables';
  end if;
  if has_table_privilege('authenticated', 'public.fabric_catalogs', 'INSERT')
     or has_table_privilege('authenticated', 'public.fabric_shades', 'UPDATE')
     or has_table_privilege('authenticated', 'public.fabric_events', 'INSERT') then
    raise exception 'ASSERT: clients must not write the fabric tables directly';
  end if;
  if has_function_privilege('anon', 'public.fabric_set_rates(uuid, uuid[], text, numeric, boolean)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.fabric_manager()', 'EXECUTE') then
    raise exception 'ASSERT: fabric functions are for signed-in callers, and fabric_manager is internal';
  end if;
  if not exists (select 1 from storage.buckets where id = 'fabric-swatches' and public) then
    raise exception 'ASSERT: bucket fabric-swatches must exist and be public';
  end if;
end $chk$;
