-- 20271066000000_hotel_catalog_master_catalogue.sql
--
-- Hotel Catalog, the client's catalogue (owner, 2026-12-24): the approved three-page design for one collection, several,
-- or one master catalogue of all, with the team's own intro, middle and end pages. See docs/app-context/modules/
-- 21-image-editor.md section 38.
--
--   hotel_catalog_collections.published_at / published_by   set when an approver puts the collection in the client's
--                                 catalogue; null = not in it. Nothing is published by this migration.
--   hotel_catalog_collections.catalogue   what the client reads: { title, wood, fabric } with the close-up of each finish.
--   hotel_catalog_master          ONE row: the order of the master catalogue, { type: collection | page, id } in a list.
--   bucket 'hotel-catalog'        also takes PDF files, up to 50 MB: a combined catalogue is too large for a direct answer.
--
-- No row is changed. Access is the same as the other catalog tables: row level security on, NO policies, nothing granted
-- to browser roles; only the /api/image-editor/catalog routes (service role) read or write.
--
-- ROLLBACK: revert the code first. Then, in a new later migration: drop the three columns and the table, and put the
-- bucket back to image/jpeg and 26214400 after removing the files under 'books/' and 'master/'.

alter table public.hotel_catalog_collections
  add column if not exists published_at timestamptz,
  add column if not exists published_by uuid references public.users(id) on delete set null,
  add column if not exists catalogue jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'hotel_catalog_collections_published_has_sheet') then
    alter table public.hotel_catalog_collections
      add constraint hotel_catalog_collections_published_has_sheet
      check ((catalogue is null or jsonb_typeof(catalogue) = 'object') and (published_at is null or catalogue is not null));
  end if;
end $$;

create table if not exists public.hotel_catalog_master (
  id          boolean     primary key default true check (id),
  entries     jsonb       not null check (jsonb_typeof(entries) = 'array'),
  updated_at  timestamptz not null default now(),
  updated_by  uuid        references public.users(id) on delete set null
);

alter table public.hotel_catalog_master enable row level security;
revoke all on table public.hotel_catalog_master from anon, authenticated;

update storage.buckets
  set allowed_mime_types = array['image/jpeg', 'application/pdf'], file_size_limit = 52428800
  where id = 'hotel-catalog';

-- ── Proof that it landed as written (this block runs on apply; a failure aborts the migration) ────────────────
do $$
declare
  n integer;
begin
  select count(*) into n from information_schema.columns
    where table_schema = 'public' and table_name = 'hotel_catalog_collections' and column_name in ('published_at', 'published_by', 'catalogue');
  if n <> 3 then raise exception 'hotel catalogue: the three collection columns are missing (found %)', n; end if;
  select count(*) into n from public.hotel_catalog_collections where published_at is not null;
  if n <> 0 then raise exception 'hotel catalogue: no collection may be published by this migration (found %)', n; end if;

  if not (select c.relrowsecurity from pg_class c where c.oid = 'public.hotel_catalog_master'::regclass) then
    raise exception 'hotel catalogue: row level security must be on';
  end if;
  select count(*) into n from pg_policies where schemaname = 'public' and tablename in ('hotel_catalog_master', 'hotel_catalog_collections');
  if n <> 0 then raise exception 'hotel catalogue: the tables must have no policies (found %)', n; end if;
  if has_table_privilege('authenticated', 'public.hotel_catalog_master', 'select')
     or has_table_privilege('anon', 'public.hotel_catalog_master', 'select') then
    raise exception 'hotel catalogue: browser roles must hold no privilege on the master table';
  end if;

  select count(*) into n from storage.buckets
    where id = 'hotel-catalog' and public = false and 'application/pdf' = any(allowed_mime_types) and 'image/jpeg' = any(allowed_mime_types);
  if n <> 1 then raise exception 'hotel catalogue: the private bucket must take JPEG and PDF'; end if;
end $$;
