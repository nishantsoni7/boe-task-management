-- 20270913000000_hotel_catalog_editions.sql
--
-- Hotel Catalog, two editions of every bed (owner, 2026-12-05): each bed design gets a Business hotel edition (panel
-- furniture fixed to the walls, installed on site) and a Resort edition (loose furniture), each with its own catalog.
-- A Business hotel edition is a collection of its own, made from a Resort collection and starting with a copy of
-- that collection's locked bed. See docs/app-context/modules/21-image-editor.md section 22.
--
--   hotel_catalog_collections.edition   'resort' or 'business', default 'resort'. Every collection there today is
--                                       loose furniture, so it becomes the Resort edition.
--   hotel_catalog_collections.pair_of   the Resort collection a Business hotel edition was made from; set exactly
--                                       when the edition is 'business'. At most one Business hotel edition per
--                                       Resort collection (unique partial index).
--
-- Existing rows only take the default. Access is unchanged: row level security on, NO policies, nothing granted to
-- browser roles; only the /api/image-editor/catalog routes (service role) read or write.
--
-- ROLLBACK: revert the code first. Then, in a new later migration: drop the index and the two checks, then the two
-- columns (a Business hotel edition stays as an ordinary collection with its copied bed).

alter table public.hotel_catalog_collections
  add column if not exists edition text not null default 'resort',
  add column if not exists pair_of uuid references public.hotel_catalog_collections(id) on delete restrict;

alter table public.hotel_catalog_collections
  drop constraint if exists hotel_catalog_collections_edition_check;
alter table public.hotel_catalog_collections
  add constraint hotel_catalog_collections_edition_check check (edition in ('resort', 'business'));

alter table public.hotel_catalog_collections
  drop constraint if exists hotel_catalog_collections_pair_check;
alter table public.hotel_catalog_collections
  add constraint hotel_catalog_collections_pair_check check ((edition = 'business') = (pair_of is not null));

create unique index if not exists hotel_catalog_collections_one_business
  on public.hotel_catalog_collections (pair_of) where pair_of is not null;

do $$
begin
  if exists (select 1 from public.hotel_catalog_collections where edition <> 'resort') then
    raise exception 'HOTEL_CATALOG_EDITIONS: an existing collection is not the Resort edition';
  end if;
  if not exists (select 1 from pg_constraint
      where conrelid = 'public.hotel_catalog_collections'::regclass and conname = 'hotel_catalog_collections_pair_check') then
    raise exception 'HOTEL_CATALOG_EDITIONS: the pair check is missing';
  end if;
  if has_table_privilege('anon', 'public.hotel_catalog_collections', 'select')
     or has_table_privilege('authenticated', 'public.hotel_catalog_collections', 'select') then
    raise exception 'HOTEL_CATALOG_EDITIONS: hotel_catalog_collections is readable by a browser role';
  end if;
end $$;
