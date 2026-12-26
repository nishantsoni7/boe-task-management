-- 20271073000000_hotel_catalog_business_from_photos.sql
--
-- Hotel Catalog (owner, 2026-12-26): a Business hotel collection can also start from photographs of its own bed, with no
-- Resort collection. Until now `pair_of` was required on every Business hotel edition (20270913000000). It is now optional
-- there, and still never set on a Resort collection. See docs/app-context/modules/21-image-editor.md section 39.
--
-- No row is changed: every row that passed the old check passes this one.
--
-- ROLLBACK: revert the code first. The old check can come back only when no Business hotel collection stands alone.

alter table public.hotel_catalog_collections
  drop constraint if exists hotel_catalog_collections_pair_check;
alter table public.hotel_catalog_collections
  add constraint hotel_catalog_collections_pair_check check (edition = 'business' or pair_of is null);

do $$
begin
  if not exists (select 1 from pg_constraint
      where conrelid = 'public.hotel_catalog_collections'::regclass and conname = 'hotel_catalog_collections_pair_check' and convalidated) then
    raise exception 'HOTEL_CATALOG_BUSINESS_FROM_PHOTOS: the pair check is missing';
  end if;
end $$;
