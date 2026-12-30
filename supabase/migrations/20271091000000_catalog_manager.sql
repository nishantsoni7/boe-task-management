-- 20271091000000_catalog_manager.sql
--
-- Catalog Manager (owner, 30 Dec 2026, "Build as planned"): the product catalogue (the 2026 metal chairs first) is
-- kept in the app instead of a sheet. A catalogue has sections, a section has families, a family has products in an
-- order. A product has up to two photos (front, three-quarter) and, for each, the part of the photo every page
-- frame shows, so all products sit in their frames the same way.
--
-- Access (module key 'catalog_manager', per person in Control Center, nobody by default; the Admin role holds all):
--   view    open the module, see every product and photo, open the preview and save the PDF
--   create  add a product and its photos
--   edit    change, hide, remove and restore a product, replace photos, arrange, sections, families and settings
--
-- A product is never deleted: "Remove" sets removed_at. Deleting a family or a section leaves its products in the
-- catalogue as "not placed" (group_id becomes null). No table or row that exists today is changed.
--
-- ROLLBACK (nothing else references these objects):
--   drop policy catalog_photos_read on storage.objects;
--   drop policy catalog_photos_add on storage.objects;
--   drop policy catalog_photos_remove on storage.objects;
--   delete the bucket's objects through the Storage API, then: delete from storage.buckets where id = 'catalog-photos';
--   drop table public.catalog_photos, public.catalog_products, public.catalog_groups, public.catalog_sections, public.catalog_books;
--   drop function public.catalog_manager_can(text);
--   delete the 'catalog_manager' rows from role_permissions, module_permission_actions, permission_modules, app_modules.

do $$
begin
  if to_regprocedure('public.module_entry_open(text)') is null
     or to_regprocedure('public.resolve_permission(uuid,text,text)') is null
     or to_regprocedure('public.set_updated_at()') is null then
    raise exception 'DEPENDENCY MISSING: module_entry_open, resolve_permission and set_updated_at must exist';
  end if;
  if exists (select 1 from public.permission_modules where module_key = 'catalog_manager') then
    raise exception 'ALREADY APPLIED: the catalog_manager module is already registered';
  end if;
end $$;

-- Mirrors src/lib/permissions/modules.ts (npm run permissions:check).
insert into public.app_modules
  (module_key, module_name, description, route_path, visibility_type, allowed_department, sort_order)
values
  ('catalog_manager', 'Catalog Manager', 'Product catalogues: products, photos, grouping and the print-ready PDF.',
   '/catalog-manager', 'live', null, 128)
on conflict (module_key) do nothing;

insert into public.permission_modules (module_key, display_name, description) values
  ('catalog_manager', 'Catalog Manager', 'Product catalogues: products, photos, grouping and the print-ready PDF.')
on conflict (module_key) do nothing;

insert into public.module_permission_actions (module_id, action_id, default_allowed)
select pm.id, pa.id, false
from public.permission_modules pm
join public.permission_actions pa on pa.action_key in ('view','create','edit')
where pm.module_key = 'catalog_manager'
on conflict (module_id, action_id) do nothing;

insert into public.role_permissions (role, module_id, action_id, allowed)
select 'admin', mpa.module_id, mpa.action_id, true
from public.module_permission_actions mpa
join public.permission_modules pm on pm.id = mpa.module_id and pm.module_key = 'catalog_manager'
on conflict (role, module_id, action_id) do nothing;

-- One row per catalogue. `settings` holds what the Settings screen edits (draft switch, cover, contacts, colours, terms).
create table public.catalog_books (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(btrim(name)) between 1 and 120),
  settings    jsonb not null default '{}'::jsonb
              check (jsonb_typeof(settings) = 'object' and octet_length(settings::text) <= 60000),
  created_by  uuid not null default auth.uid() references public.users(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create trigger catalog_books_set_updated_at
  before update on public.catalog_books
  for each row execute function public.set_updated_at();

create table public.catalog_sections (
  id          uuid primary key default gen_random_uuid(),
  book_id     uuid not null references public.catalog_books(id),
  name        text not null check (length(btrim(name)) between 1 and 80),
  intro       text not null default '' check (length(intro) <= 300),
  -- which options band its pages print: frame colours only, frame + weave, or frame + upholstery
  options     text not null default 'frame' check (options in ('frame','weave','upholstery')),
  photo_path  text check (photo_path is null or length(photo_path) between 1 and 200),
  position    double precision not null default 0,
  created_at  timestamptz not null default now()
);
create index catalog_sections_book_idx on public.catalog_sections (book_id, position);

create table public.catalog_groups (
  id          uuid primary key default gen_random_uuid(),
  section_id  uuid not null references public.catalog_sections(id) on delete cascade,
  name        text not null check (length(btrim(name)) between 1 and 80),
  position    double precision not null default 0,
  created_at  timestamptz not null default now()
);
create index catalog_groups_section_idx on public.catalog_groups (section_id, position);

create table public.catalog_products (
  id              uuid primary key default gen_random_uuid(),
  book_id         uuid not null references public.catalog_books(id),
  -- null: in the catalogue's list but not placed in a family, so it is not printed
  group_id        uuid references public.catalog_groups(id) on delete set null,
  position        double precision not null default 0,
  code            text not null check (length(btrim(code)) between 1 and 40),
  name            text not null check (length(btrim(name)) between 1 and 80),
  hero            boolean not null default false,   -- shown as "Highlight": a full page of its own
  visible         boolean not null default true,    -- false: kept here, left out of the catalogue
  width_in        numeric(6,2) check (width_in > 0),
  depth_in        numeric(6,2) check (depth_in > 0),
  height_in       numeric(6,2) check (height_in > 0),
  seat_height_in  numeric(6,2) check (seat_height_in > 0),
  weight_kg       numeric(6,2) check (weight_kg > 0),
  stackable       boolean,
  frame           text not null default '' check (length(frame) <= 80),
  material        text not null default '' check (length(material) <= 160),
  description     text not null default '' check (length(description) <= 600),
  extra_spec      text not null default '' check (length(extra_spec) <= 400),
  created_by      uuid not null default auth.uid() references public.users(id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  removed_at      timestamptz
);
create trigger catalog_products_set_updated_at
  before update on public.catalog_products
  for each row execute function public.set_updated_at();
create index catalog_products_book_idx on public.catalog_products (book_id);
-- A code names one product of a catalogue. A removed product keeps its code but does not block reusing it.
create unique index catalog_products_code_key on public.catalog_products (book_id, lower(btrim(code))) where removed_at is null;

create table public.catalog_photos (
  id          uuid primary key default gen_random_uuid(),
  product_id  uuid not null references public.catalog_products(id),
  role        text not null check (role in ('front','angle')),
  -- the print file; the small file for lists sits beside it as '<same name>-s.jpg'
  path        text not null unique check (path like product_id::text || '/%.jpg'),
  width       integer not null check (width between 1 and 20000),
  height      integer not null check (height between 1 and 20000),
  -- per frame ('card', 'tall'): the part of the photo shown, as fractions of the photo { x, y, w, h }
  crop        jsonb not null default '{}'::jsonb check (jsonb_typeof(crop) = 'object' and octet_length(crop::text) <= 1000),
  created_by  uuid not null default auth.uid() references public.users(id),
  created_at  timestamptz not null default now(),
  unique (product_id, role)
);

-- Does the signed-in caller hold this action? (Admin role: always.)
create function public.catalog_manager_can(p_action text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.users u
    where u.id = auth.uid()
      and u.is_active
      and not coalesce(u.is_deleted, false)
      and (u.role = 'admin'
           or (public.resolve_permission(u.id, 'catalog_manager', 'view')
               and public.resolve_permission(u.id, 'catalog_manager', p_action)))
  );
$$;
revoke all on function public.catalog_manager_can(text) from public, anon;
grant execute on function public.catalog_manager_can(text) to authenticated;

alter table public.catalog_books enable row level security;
alter table public.catalog_sections enable row level security;
alter table public.catalog_groups enable row level security;
alter table public.catalog_products enable row level security;
alter table public.catalog_photos enable row level security;

revoke all on public.catalog_books, public.catalog_sections, public.catalog_groups, public.catalog_products, public.catalog_photos
  from anon, authenticated, public;
grant select on public.catalog_books, public.catalog_sections, public.catalog_groups, public.catalog_products, public.catalog_photos
  to authenticated;
grant insert (name, settings) on public.catalog_books to authenticated;
grant update (name, settings) on public.catalog_books to authenticated;
grant insert (book_id, name, intro, options, photo_path, position) on public.catalog_sections to authenticated;
grant update (name, intro, options, photo_path, position) on public.catalog_sections to authenticated;
grant delete on public.catalog_sections to authenticated;
grant insert (section_id, name, position) on public.catalog_groups to authenticated;
grant update (section_id, name, position) on public.catalog_groups to authenticated;
grant delete on public.catalog_groups to authenticated;
grant insert (book_id, group_id, position, code, name, hero, visible, width_in, depth_in, height_in, seat_height_in,
              weight_kg, stackable, frame, material, description, extra_spec)
  on public.catalog_products to authenticated;
grant update (group_id, position, code, name, hero, visible, width_in, depth_in, height_in, seat_height_in,
              weight_kg, stackable, frame, material, description, extra_spec, removed_at)
  on public.catalog_products to authenticated;
grant insert (product_id, role, path, width, height, crop) on public.catalog_photos to authenticated;
-- replacing a photo rewrites its row (the code and the role stay)
grant update (path, width, height, crop) on public.catalog_photos to authenticated;
grant delete on public.catalog_photos to authenticated;

create policy catalog_books_select on public.catalog_books for select to authenticated
  using (public.catalog_manager_can('view'));
create policy catalog_books_insert on public.catalog_books for insert to authenticated
  with check (public.catalog_manager_can('edit') and created_by = auth.uid());
create policy catalog_books_update on public.catalog_books for update to authenticated
  using (public.catalog_manager_can('edit')) with check (public.catalog_manager_can('edit'));

create policy catalog_sections_select on public.catalog_sections for select to authenticated
  using (public.catalog_manager_can('view'));
create policy catalog_sections_insert on public.catalog_sections for insert to authenticated
  with check (public.catalog_manager_can('edit'));
create policy catalog_sections_update on public.catalog_sections for update to authenticated
  using (public.catalog_manager_can('edit')) with check (public.catalog_manager_can('edit'));
create policy catalog_sections_delete on public.catalog_sections for delete to authenticated
  using (public.catalog_manager_can('edit'));

create policy catalog_groups_select on public.catalog_groups for select to authenticated
  using (public.catalog_manager_can('view'));
create policy catalog_groups_insert on public.catalog_groups for insert to authenticated
  with check (public.catalog_manager_can('edit'));
create policy catalog_groups_update on public.catalog_groups for update to authenticated
  using (public.catalog_manager_can('edit')) with check (public.catalog_manager_can('edit'));
create policy catalog_groups_delete on public.catalog_groups for delete to authenticated
  using (public.catalog_manager_can('edit'));

create policy catalog_products_select on public.catalog_products for select to authenticated
  using (public.catalog_manager_can('view'));
create policy catalog_products_insert on public.catalog_products for insert to authenticated
  with check (public.catalog_manager_can('create') and created_by = auth.uid());
create policy catalog_products_update on public.catalog_products for update to authenticated
  using (public.catalog_manager_can('edit')) with check (public.catalog_manager_can('edit'));

create policy catalog_photos_select on public.catalog_photos for select to authenticated
  using (public.catalog_manager_can('view'));
create policy catalog_photos_insert on public.catalog_photos for insert to authenticated
  with check ((public.catalog_manager_can('create') or public.catalog_manager_can('edit')) and created_by = auth.uid());
create policy catalog_photos_update on public.catalog_photos for update to authenticated
  using (public.catalog_manager_can('edit')) with check (public.catalog_manager_can('edit'));
create policy catalog_photos_delete on public.catalog_photos for delete to authenticated
  using (public.catalog_manager_can('edit'));

create policy catalog_books_module_entry_gate on public.catalog_books as restrictive for all to authenticated
  using (public.module_entry_open('catalog_manager')) with check (public.module_entry_open('catalog_manager'));
create policy catalog_sections_module_entry_gate on public.catalog_sections as restrictive for all to authenticated
  using (public.module_entry_open('catalog_manager')) with check (public.module_entry_open('catalog_manager'));
create policy catalog_groups_module_entry_gate on public.catalog_groups as restrictive for all to authenticated
  using (public.module_entry_open('catalog_manager')) with check (public.module_entry_open('catalog_manager'));
create policy catalog_products_module_entry_gate on public.catalog_products as restrictive for all to authenticated
  using (public.module_entry_open('catalog_manager')) with check (public.module_entry_open('catalog_manager'));
create policy catalog_photos_module_entry_gate on public.catalog_photos as restrictive for all to authenticated
  using (public.module_entry_open('catalog_manager')) with check (public.module_entry_open('catalog_manager'));

-- Private bucket: a draft catalogue is not for circulation. 8 MB: the print file is a 2400 px JPEG.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('catalog-photos', 'catalog-photos', false, 8388608, array['image/jpeg'])
on conflict (id) do update set
  public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy catalog_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'catalog-photos' and public.catalog_manager_can('view'));
create policy catalog_photos_add on storage.objects for insert to authenticated
  with check (bucket_id = 'catalog-photos' and (public.catalog_manager_can('create') or public.catalog_manager_can('edit')));
create policy catalog_photos_remove on storage.objects for delete to authenticated
  using (bucket_id = 'catalog-photos' and public.catalog_manager_can('edit'));

-- The migration checks its own result: it fails, and nothing is kept, if a table is open or the bucket is public.
do $$
declare
  tables constant text[] := array['catalog_books','catalog_sections','catalog_groups','catalog_products','catalog_photos'];
  n integer;
begin
  select count(*) into n from pg_class c join pg_namespace s on s.oid = c.relnamespace
   where s.nspname = 'public' and c.relname = any (tables) and c.relrowsecurity;
  if n <> 5 then raise exception 'CHECK FAILED: row level security is on for % of 5 catalog tables', n; end if;
  select count(*) into n from pg_policies
   where schemaname = 'public' and tablename = any (tables) and permissive = 'RESTRICTIVE';
  if n <> 5 then raise exception 'CHECK FAILED: % of 5 catalog tables carry the module gate', n; end if;
  if has_table_privilege('anon', 'public.catalog_products', 'select') then
    raise exception 'CHECK FAILED: anon can read catalog_products';
  end if;
  if not exists (select 1 from storage.buckets where id = 'catalog-photos' and not public) then
    raise exception 'CHECK FAILED: the catalog-photos bucket is missing or public';
  end if;
end $$;
