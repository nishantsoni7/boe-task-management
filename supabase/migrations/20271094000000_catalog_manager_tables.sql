-- 20271094000000_catalog_manager_tables.sql
--
-- Catalog Manager, tables (owner, 30 Dec 2026, "Build it", to the version 3 mock-up): a table is one design made in
-- several sizes, so a product gets a list of sizes, and each size may have its own photo.
--
--   catalog_products.sizes   a list of { id, shape, w, d, h, seats }: shape is rect, square, round or bench; inches.
--                            Empty for a chair, whose one size stays in width_in / depth_in / height_in.
--   catalog_photos.role      'front' and 'angle' as before, and 'size-<the size's id>' for a size's own photo.
--
-- Whether a catalogue is of chairs or of tables is kept in catalog_books.settings (kind), which exists already.
-- No row that exists today is changed: every product starts with an empty list. Access is unchanged: the new column
-- is written by the same people who write the others (catalog_products' policies, 20271091000000).
--
-- ROLLBACK (after removing the photos whose role starts with 'size-'):
--   alter table public.catalog_photos drop constraint catalog_photos_role_check;
--   alter table public.catalog_photos add constraint catalog_photos_role_check check (role in ('front','angle'));
--   alter table public.catalog_products drop column sizes;

do $$
begin
  if to_regclass('public.catalog_products') is null or to_regclass('public.catalog_photos') is null then
    raise exception 'DEPENDENCY MISSING: apply 20271091000000_catalog_manager.sql first';
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.catalog_photos'::regclass and conname = 'catalog_photos_role_check') then
    raise exception 'DEPENDENCY MISSING: catalog_photos_role_check is not on catalog_photos';
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'catalog_products' and column_name = 'sizes') then
    raise exception 'ALREADY APPLIED: catalog_products.sizes exists';
  end if;
end $$;

alter table public.catalog_products
  add column sizes jsonb not null default '[]'::jsonb
  check (jsonb_typeof(sizes) = 'array' and octet_length(sizes::text) <= 4000);

-- 20271091000000 grants column by column, so a new column is closed until it is granted.
grant insert (sizes) on public.catalog_products to authenticated;
grant update (sizes) on public.catalog_products to authenticated;

alter table public.catalog_photos drop constraint catalog_photos_role_check;
alter table public.catalog_photos
  add constraint catalog_photos_role_check check (role in ('front','angle') or role ~ '^size-[0-9a-f]{8}$');

-- The migration checks its own result: it fails, and nothing is kept, if the column is closed or open to the wrong people.
do $$
begin
  if not has_column_privilege('authenticated', 'public.catalog_products', 'sizes', 'update')
     or not has_column_privilege('authenticated', 'public.catalog_products', 'sizes', 'insert') then
    raise exception 'CHECK FAILED: authenticated cannot write catalog_products.sizes';
  end if;
  if has_column_privilege('anon', 'public.catalog_products', 'sizes', 'select')
     or has_column_privilege('anon', 'public.catalog_products', 'sizes', 'update') then
    raise exception 'CHECK FAILED: anon can reach catalog_products.sizes';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.catalog_products'::regclass) then
    raise exception 'CHECK FAILED: row level security is off on catalog_products';
  end if;
end $$;
