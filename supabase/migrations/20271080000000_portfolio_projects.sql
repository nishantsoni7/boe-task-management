-- 20271080000000_portfolio_projects.sql
--
-- Portfolio, step 1 (owner, 28 Dec 2026, "Build step 1"): one card per project with its city, category, year and
-- photos. Old projects have no order number, so only the name is required.
--
-- Access (module key 'portfolio', per person in Control Center, nobody by default; the Admin role holds all):
--   view    open the module and see every project and photo
--   create  add a project and add photos
--   edit    change a project, remove it from the list (kept in the database), add and remove photos
--
-- A project is never deleted: "Remove" sets removed_at. No table or row that exists today is changed.
--
-- ROLLBACK (nothing else references these objects):
--   drop policy portfolio_photos_read on storage.objects;
--   drop policy portfolio_photos_add on storage.objects;
--   drop policy portfolio_photos_remove on storage.objects;
--   delete the bucket's objects through the Storage API, then: delete from storage.buckets where id = 'portfolio-photos';
--   drop table public.portfolio_photos, public.portfolio_projects;
--   drop function public.portfolio_can(text);
--   delete the 'portfolio' rows from role_permissions, module_permission_actions, permission_modules, app_modules.

do $$
begin
  if to_regprocedure('public.module_entry_open(text)') is null
     or to_regprocedure('public.resolve_permission(uuid,text,text)') is null
     or to_regprocedure('public.set_updated_at()') is null then
    raise exception 'DEPENDENCY MISSING: module_entry_open, resolve_permission and set_updated_at must exist';
  end if;
  if exists (select 1 from public.permission_modules where module_key = 'portfolio') then
    raise exception 'ALREADY APPLIED: the portfolio module is already registered';
  end if;
end $$;

-- Mirrors src/lib/permissions/modules.ts (npm run permissions:check).
insert into public.app_modules
  (module_key, module_name, description, route_path, visibility_type, allowed_department, sort_order)
values
  ('portfolio', 'Portfolio', 'Past and running projects with their city, category and photos.',
   '/portfolio', 'live', null, 127)
on conflict (module_key) do nothing;

insert into public.permission_modules (module_key, display_name, description) values
  ('portfolio', 'Portfolio', 'Past and running projects with their city, category and photos.')
on conflict (module_key) do nothing;

insert into public.module_permission_actions (module_id, action_id, default_allowed)
select pm.id, pa.id, false
from public.permission_modules pm
join public.permission_actions pa on pa.action_key in ('view','create','edit')
where pm.module_key = 'portfolio'
on conflict (module_id, action_id) do nothing;

insert into public.role_permissions (role, module_id, action_id, allowed)
select 'admin', mpa.module_id, mpa.action_id, true
from public.module_permission_actions mpa
join public.permission_modules pm on pm.id = mpa.module_id and pm.module_key = 'portfolio'
on conflict (role, module_id, action_id) do nothing;

create table public.portfolio_projects (
  id             uuid primary key default gen_random_uuid(),
  name           text not null check (length(btrim(name)) between 1 and 160),
  city           text check (city is null or length(btrim(city)) between 1 and 80),
  category       text check (category in ('hotel','resort','restaurant','cafe','brewery','other')),
  year           smallint check (year between 2000 and 2100),
  order_number   text check (order_number is null or length(btrim(order_number)) between 1 and 40),
  client_allows  text not null default 'not_asked' check (client_allows in ('yes','no','not_asked')),
  showcase       boolean not null default false,
  notes          text check (notes is null or length(notes) <= 2000),
  created_by     uuid not null default auth.uid() references public.users(id),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  removed_at     timestamptz
);
create trigger portfolio_projects_set_updated_at
  before update on public.portfolio_projects
  for each row execute function public.set_updated_at();

create table public.portfolio_photos (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.portfolio_projects(id),
  kind        text not null check (kind in ('site','factory')),
  path        text not null unique check (path like project_id::text || '/%'),
  created_by  uuid not null default auth.uid() references public.users(id),
  created_at  timestamptz not null default now()
);
create index portfolio_photos_project_idx on public.portfolio_photos (project_id, created_at);

-- Does the signed-in caller hold this action? (Admin role: always.)
create function public.portfolio_can(p_action text)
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
           or (public.resolve_permission(u.id, 'portfolio', 'view')
               and public.resolve_permission(u.id, 'portfolio', p_action)))
  );
$$;
revoke all on function public.portfolio_can(text) from public, anon;
grant execute on function public.portfolio_can(text) to authenticated;

alter table public.portfolio_projects enable row level security;
alter table public.portfolio_photos enable row level security;

revoke all on public.portfolio_projects, public.portfolio_photos from anon, authenticated, public;
grant select on public.portfolio_projects, public.portfolio_photos to authenticated;
grant insert (name, city, category, year, order_number, client_allows, showcase, notes)
  on public.portfolio_projects to authenticated;
grant update (name, city, category, year, order_number, client_allows, showcase, notes, removed_at)
  on public.portfolio_projects to authenticated;
grant insert (project_id, kind, path) on public.portfolio_photos to authenticated;
grant delete on public.portfolio_photos to authenticated;

create policy portfolio_projects_select on public.portfolio_projects for select to authenticated
  using (public.portfolio_can('view'));
create policy portfolio_projects_insert on public.portfolio_projects for insert to authenticated
  with check (public.portfolio_can('create') and created_by = auth.uid());
create policy portfolio_projects_update on public.portfolio_projects for update to authenticated
  using (public.portfolio_can('edit')) with check (public.portfolio_can('edit'));

create policy portfolio_photos_select on public.portfolio_photos for select to authenticated
  using (public.portfolio_can('view'));
create policy portfolio_photos_insert on public.portfolio_photos for insert to authenticated
  with check ((public.portfolio_can('create') or public.portfolio_can('edit')) and created_by = auth.uid());
create policy portfolio_photos_delete on public.portfolio_photos for delete to authenticated
  using (public.portfolio_can('edit'));

create policy portfolio_projects_module_entry_gate on public.portfolio_projects as restrictive for all to authenticated
  using (public.module_entry_open('portfolio')) with check (public.module_entry_open('portfolio'));
create policy portfolio_photos_module_entry_gate on public.portfolio_photos as restrictive for all to authenticated
  using (public.module_entry_open('portfolio')) with check (public.module_entry_open('portfolio'));

-- Private bucket: client sites are only shown inside the app.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('portfolio-photos', 'portfolio-photos', false, 5242880, array['image/jpeg'])
on conflict (id) do update set
  public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy portfolio_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'portfolio-photos' and public.portfolio_can('view'));
create policy portfolio_photos_add on storage.objects for insert to authenticated
  with check (bucket_id = 'portfolio-photos' and (public.portfolio_can('create') or public.portfolio_can('edit')));
create policy portfolio_photos_remove on storage.objects for delete to authenticated
  using (bucket_id = 'portfolio-photos' and public.portfolio_can('edit'));
