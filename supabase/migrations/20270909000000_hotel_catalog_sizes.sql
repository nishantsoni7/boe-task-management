-- 20270909000000_hotel_catalog_sizes.sql
--
-- Hotel Catalog, standard sizes (owner, 2026-12-03): "need an option to modify the standard size options, where all
-- the new generations will follow the instructions from this section". See docs/app-context/modules/
-- 21-image-editor.md section 18.
--
--   hotel_catalog_sizes          ONE row: the sizes every new picture is made at (inches, per piece). Written by an
--                                approver ("Lock catalog designs") on the Standard sizes screen. While there is no
--                                row, the owner's sizes in src/lib/hotelCatalog/sizes.ts (DEFAULT_SIZES) are used.
--   hotel_catalog_pictures.sizes the sizes a picture was MADE at. Null = DEFAULT_SIZES: every picture made before this
--                                migration was made at those sizes, so no row needs filling in.
--
-- No row is changed and none is added. Access is the same as the other two catalog tables: row level security on,
-- NO policies, nothing granted to browser roles; only the /api/image-editor/catalog routes (service role) read or
-- write.
--
-- ROLLBACK: revert the code first. Then, in a new later migration: drop the column and the table.

create table if not exists public.hotel_catalog_sizes (
  id          boolean     primary key default true check (id),
  sizes       jsonb       not null check (jsonb_typeof(sizes) = 'object'),
  updated_at  timestamptz not null default now(),
  updated_by  uuid        references public.users(id) on delete set null
);

alter table public.hotel_catalog_sizes enable row level security;
revoke all on table public.hotel_catalog_sizes from anon, authenticated;

alter table public.hotel_catalog_pictures
  add column if not exists sizes jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'hotel_catalog_pictures_sizes_is_object') then
    alter table public.hotel_catalog_pictures
      add constraint hotel_catalog_pictures_sizes_is_object check (sizes is null or jsonb_typeof(sizes) = 'object');
  end if;
end $$;

-- ── Proof that it landed as written (this block runs on apply; a failure aborts the migration) ────────────────
do $$
declare
  n integer;
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'hotel_catalog_pictures' and column_name = 'sizes' and data_type = 'jsonb'
  ) then
    raise exception 'hotel catalog sizes: hotel_catalog_pictures.sizes (jsonb) is missing';
  end if;

  select count(*) into n from public.hotel_catalog_pictures where sizes is not null;
  if n <> 0 then raise exception 'hotel catalog sizes: no picture may get sizes from this migration (found %)', n; end if;

  select count(*) into n from public.hotel_catalog_sizes;
  if n <> 0 then raise exception 'hotel catalog sizes: the sizes table must start empty (found %)', n; end if;

  -- Both tables must be closed to browsers.
  select count(*) into n from pg_class c
    where c.oid in ('public.hotel_catalog_sizes'::regclass, 'public.hotel_catalog_pictures'::regclass) and c.relrowsecurity;
  if n <> 2 then raise exception 'hotel catalog sizes: row level security must be on for both tables (found %)', n; end if;
  select count(*) into n from pg_policies where schemaname = 'public' and tablename in ('hotel_catalog_sizes', 'hotel_catalog_pictures');
  if n <> 0 then raise exception 'hotel catalog sizes: the tables must have no policies (found %)', n; end if;
  if has_table_privilege('authenticated', 'public.hotel_catalog_sizes', 'select')
     or has_table_privilege('anon', 'public.hotel_catalog_sizes', 'select') then
    raise exception 'hotel catalog sizes: browser roles must hold no privilege on the sizes table';
  end if;
end $$;
