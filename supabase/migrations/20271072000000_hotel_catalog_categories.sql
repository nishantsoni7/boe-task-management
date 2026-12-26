-- 20271072000000_hotel_catalog_categories.sql
--
-- Hotel Catalog, categories (owner, 2026-12-26): the team sorts the beds under names of its own (Cane, Upholstery, Wood to
-- start), so somebody looking for cane sees every cane bed. A bed can be in several. See docs/app-context/modules/
-- 21-image-editor.md section 39.
--
--   hotel_catalog_categories              one row per category; two names that differ only in capitals are one name.
--   hotel_catalog_collection_categories   which bed is in which category. The row is always on the bed's FIRST collection:
--                                         a Business hotel edition made from a Resort one shares its categories (route).
--
-- Deleting a category, or a collection, removes only the link between them. No existing row or table is changed. Access is the
-- same as the other catalog tables: row level security on, NO policies, nothing granted to browser roles; only the
-- /api/image-editor/catalog routes (service role) read or write.
--
-- ROLLBACK: revert the code first. Then, in a new later migration: drop the two tables.

create table if not exists public.hotel_catalog_categories (
  id          uuid        primary key default gen_random_uuid(),
  name        text        not null check (name = btrim(name) and char_length(name) between 1 and 40),
  created_by  uuid        references public.users(id) on delete set null,
  created_at  timestamptz not null default now()
);
create unique index if not exists hotel_catalog_categories_name on public.hotel_catalog_categories (lower(name));

create table if not exists public.hotel_catalog_collection_categories (
  collection_id uuid not null references public.hotel_catalog_collections(id) on delete cascade,
  category_id   uuid not null references public.hotel_catalog_categories(id) on delete cascade,
  primary key (collection_id, category_id)
);
create index if not exists hotel_catalog_collection_categories_category
  on public.hotel_catalog_collection_categories (category_id);

alter table public.hotel_catalog_categories enable row level security;
alter table public.hotel_catalog_collection_categories enable row level security;
revoke all on table public.hotel_catalog_categories, public.hotel_catalog_collection_categories from anon, authenticated;

insert into public.hotel_catalog_categories (name) values ('Cane'), ('Upholstery'), ('Wood') on conflict do nothing;

-- ── Proof that it landed as written (this block runs on apply; a failure aborts the migration) ────────────────
do $$
declare
  n integer;
begin
  select count(*) into n from pg_class c join pg_namespace ns on ns.oid = c.relnamespace
    where ns.nspname = 'public' and c.relname in ('hotel_catalog_categories', 'hotel_catalog_collection_categories') and c.relrowsecurity;
  if n <> 2 then raise exception 'hotel catalog categories: both tables must have row level security on (found %)', n; end if;
  select count(*) into n from pg_policies
    where schemaname = 'public' and tablename in ('hotel_catalog_categories', 'hotel_catalog_collection_categories');
  if n <> 0 then raise exception 'hotel catalog categories: the tables must have no policies (found %)', n; end if;
  if has_table_privilege('authenticated', 'public.hotel_catalog_categories', 'select')
     or has_table_privilege('anon', 'public.hotel_catalog_collection_categories', 'select') then
    raise exception 'hotel catalog categories: browser roles must hold no privilege';
  end if;
  select count(*) into n from public.hotel_catalog_categories where name in ('Cane', 'Upholstery', 'Wood');
  if n <> 3 then raise exception 'hotel catalog categories: the three starting categories are missing (found %)', n; end if;
end $$;
