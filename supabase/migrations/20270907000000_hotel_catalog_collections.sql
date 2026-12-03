-- 20270907000000_hotel_catalog_collections.sql
--
-- Hotel Catalog, step 1 (owner, 2026-12-02/03): a page inside the Image Editor where staff make one bed design
-- for a hotel room collection, change it, and an approver locks it. Later steps build the room set from the
-- locked bed. See docs/app-context/modules/21-image-editor.md section 14.
--
--   hotel_catalog_collections  one row per collection: its name and which bed picture is locked.
--   hotel_catalog_pictures     one row per picture in the private 'hotel-catalog' bucket: the photographs of the
--                              real bed that staff upload ('reference') and every picture the model makes
--                              ('generated'), each generated one pointing at the picture it was changed from.
--
-- SHARED WITH THE TEAM (owner decision, 2026-12-03): everyone who can open the Image Editor sees every collection.
-- A catalog is company work, unlike Studio Image results, which stay private to their maker.
--
-- ALL ACCESS IS THROUGH THE SERVER. The tables have row level security on and NO policies, and the bucket has no
-- storage policies, so a browser reads nothing directly. The routes under /api/image-editor/catalog check who the
-- caller is (view to read, create to upload/generate/change, approve to lock) and sign short-lived picture links.
--
-- PERMISSION: `approve` is an existing system action. This attaches it to the Image Editor, denied by default,
-- allowed for the admin role only (the seed every module has). Everyone else is ticked per person in Control Center.
--
-- PICTURE CREDITS (owner decision, 2026-12-03): a catalog picture takes 2 credits. The ledger's list of tool names
-- is widened by one value, 'hotel_catalog'. No ledger row is changed.
--
-- ROLLBACK: revert the code first. Then, in a new later migration: drop the two tables, delete the bucket's objects
-- and the bucket, delete the image_editor `approve` rows from role_permissions, employee_permission_overrides and
-- module_permission_actions, and put the ledger check back (only once no 'hotel_catalog' rows remain).

-- ── The collections and their pictures ───────────────────────────────────────────────────────────────────────
create table if not exists public.hotel_catalog_collections (
  id                uuid        primary key default gen_random_uuid(),
  name              text        not null check (char_length(btrim(name)) between 1 and 80),
  -- A collection is company work: it stays when the person who started it leaves.
  created_by        uuid        references public.users(id) on delete set null,
  -- The locked bed. Null means the bed is still open for changes. Foreign key added below.
  locked_picture_id uuid,
  locked_by         uuid        references public.users(id) on delete set null,
  locked_at         timestamptz,
  created_at        timestamptz not null default now()
);

create table if not exists public.hotel_catalog_pictures (
  id            uuid        primary key default gen_random_uuid(),
  -- RESTRICT, not CASCADE: this row is the only record of where its storage object lives (the same reasoning as
  -- image_editor_results in 20261022000000). A collection is removed object first, then row.
  collection_id uuid        not null references public.hotel_catalog_collections(id) on delete restrict,
  -- Which piece of the room set this is. Step 1 writes 'bed_king' only; the room pieces arrive in step 2 without
  -- another migration, so this is a shape check and the application owns the list.
  piece         text        not null check (piece ~ '^[a-z0-9_]{1,40}$'),
  kind          text        not null check (kind in ('reference', 'generated')),
  -- Object key in the 'hotel-catalog' bucket, always '<collection_id>/<id>.jpg'. Never a URL.
  storage_path  text        not null unique,
  -- The picture this one was changed from (null for a first generation and for a reference photograph).
  parent_id     uuid        references public.hotel_catalog_pictures(id) on delete set null,
  -- The words typed into "Change this" (null for a first generation and for a reference photograph).
  instruction   text        check (instruction is null or char_length(instruction) <= 1500),
  created_by    uuid        references public.users(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index if not exists hotel_catalog_pictures_collection_idx
  on public.hotel_catalog_pictures (collection_id, created_at desc);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'hotel_catalog_collections_locked_picture_fkey') then
    alter table public.hotel_catalog_collections
      add constraint hotel_catalog_collections_locked_picture_fkey
      foreign key (locked_picture_id) references public.hotel_catalog_pictures(id) on delete set null;
  end if;
end $$;

alter table public.hotel_catalog_collections enable row level security;
alter table public.hotel_catalog_pictures    enable row level security;
revoke all on table public.hotel_catalog_collections, public.hotel_catalog_pictures from anon, authenticated;

comment on table public.hotel_catalog_collections is
  'Hotel Catalog collections (Image Editor). Shared with everyone who can open the Image Editor. Read and written only by the /api/image-editor/catalog routes (service role); no policies on purpose.';
comment on table public.hotel_catalog_pictures is
  'Pictures of a Hotel Catalog collection in the private hotel-catalog bucket: uploaded photographs of the real bed and generated pictures. Service role only; no policies on purpose.';

-- ── The pictures: a private bucket, no storage policies (the routes sign short-lived links) ────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('hotel-catalog', 'hotel-catalog', false, 26214400, array['image/jpeg'])
on conflict (id) do nothing;

-- ── Permission: Image Editor gains `approve` (lock and unlock a design), denied by default ────────────────────
insert into public.module_permission_actions (module_id, action_id, default_allowed)
select pm.id, pa.id, false
from public.permission_modules pm
join public.permission_actions pa on pa.action_key = 'approve'
where pm.module_key = 'image_editor'
on conflict (module_id, action_id) do nothing;

insert into public.role_permissions (role, module_id, action_id, allowed)
select 'admin', pm.id, pa.id, true
from public.permission_modules pm
join public.permission_actions pa on pa.action_key = 'approve'
where pm.module_key = 'image_editor'
on conflict (role, module_id, action_id) do nothing;

-- ── Picture credits: one more tool name ──────────────────────────────────────────────────────────────────────
alter table public.image_credit_ledger drop constraint if exists image_credit_ledger_tool_check;
alter table public.image_credit_ledger add constraint image_credit_ledger_tool_check
  check (tool in ('studio', 'pi_customize', 'quotation_clean', 'quotation_change', 'hotel_catalog'));

-- ── Proof that it landed as written (this block runs on apply; a failure aborts the migration) ────────────────
do $$
declare
  n integer;
begin
  select count(*) into n from pg_class c join pg_namespace ns on ns.oid = c.relnamespace
    where ns.nspname = 'public' and c.relname in ('hotel_catalog_collections', 'hotel_catalog_pictures') and c.relrowsecurity;
  if n <> 2 then raise exception 'hotel catalog: both tables must exist with row level security on (found %)', n; end if;

  select count(*) into n from pg_policies where schemaname = 'public' and tablename in ('hotel_catalog_collections', 'hotel_catalog_pictures');
  if n <> 0 then raise exception 'hotel catalog: the tables must have no policies (found %)', n; end if;

  if has_table_privilege('authenticated', 'public.hotel_catalog_collections', 'select')
     or has_table_privilege('anon', 'public.hotel_catalog_pictures', 'select') then
    raise exception 'hotel catalog: browser roles must hold no privilege on the tables';
  end if;

  if (select public from storage.buckets where id = 'hotel-catalog') is distinct from false then
    raise exception 'hotel catalog: the bucket must exist and be private';
  end if;

  select count(*) into n
    from public.module_permission_actions mpa
    join public.permission_modules pm on pm.id = mpa.module_id and pm.module_key = 'image_editor'
    join public.permission_actions pa on pa.id = mpa.action_id and pa.action_key = 'approve'
    where mpa.default_allowed = false;
  if n <> 1 then raise exception 'hotel catalog: image_editor.approve must be registered and denied by default (found %)', n; end if;

  select count(*) into n
    from public.role_permissions rp
    join public.permission_modules pm on pm.id = rp.module_id and pm.module_key = 'image_editor'
    join public.permission_actions pa on pa.id = rp.action_id and pa.action_key = 'approve'
    where rp.role <> 'admin';
  if n <> 0 then raise exception 'hotel catalog: only the admin role may hold image_editor.approve by role (found % other)', n; end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'image_credit_ledger_tool_check' and pg_get_constraintdef(oid) like '%hotel_catalog%'
  ) then
    raise exception 'hotel catalog: the picture credit ledger must accept the hotel_catalog tool';
  end if;
  -- An older check under another name would still refuse the new tool.
  if exists (
    select 1 from pg_constraint
    where conrelid = 'public.image_credit_ledger'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) like '%quotation_change%' and pg_get_constraintdef(oid) not like '%hotel_catalog%'
  ) then
    raise exception 'hotel catalog: an older tool check on the picture credit ledger is still in place';
  end if;
end $$;
