-- 20270908000000_hotel_catalog_piece_locks.sql
--
-- Hotel Catalog, step 2 (owner, 2026-12-03): the room pieces (twin beds, bedside table, study table and chair,
-- wardrobe, lounge chair, two coffee tables, bench, luggage rack, pantry unit, TV unit, sofa) are made from the
-- LOCKED king bed, and each piece gets its own locked version. See docs/app-context/modules/21-image-editor.md
-- section 14.
--
-- The king bed's lock stays where step 1 put it, on hotel_catalog_collections.locked_picture_id, because the room
-- pieces are made from that one picture. A ROOM PIECE's lock goes on its own picture row:
--
--   hotel_catalog_pictures.locked_at / locked_by   set on the one version of a piece that the catalog will use.
--
-- A unique index allows ONE locked picture per collection and piece, so two approvers pressing Lock at the same
-- moment cannot leave two locked versions. Only a generated picture can be locked.
--
-- No row is changed: both columns are added empty. Access is unchanged: the table keeps row level security on with
-- no policies, and only the /api/image-editor/catalog routes (service role) read or write it.
--
-- ROLLBACK: revert the code first. Then, in a new later migration: drop the index, the check and the two columns.

alter table public.hotel_catalog_pictures
  add column if not exists locked_at timestamptz,
  add column if not exists locked_by uuid references public.users(id) on delete set null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'hotel_catalog_pictures_locked_is_generated') then
    alter table public.hotel_catalog_pictures
      add constraint hotel_catalog_pictures_locked_is_generated check (locked_at is null or kind = 'generated');
  end if;
end $$;

create unique index if not exists hotel_catalog_pictures_one_locked_per_piece
  on public.hotel_catalog_pictures (collection_id, piece) where locked_at is not null;

-- ── Proof that it landed as written (this block runs on apply; a failure aborts the migration) ────────────────
do $$
declare
  n integer;
begin
  select count(*) into n from information_schema.columns
    where table_schema = 'public' and table_name = 'hotel_catalog_pictures' and column_name in ('locked_at', 'locked_by');
  if n <> 2 then raise exception 'hotel catalog pieces: both lock columns must exist (found %)', n; end if;

  if not exists (
    select 1 from pg_indexes
    where schemaname = 'public' and indexname = 'hotel_catalog_pictures_one_locked_per_piece'
      and indexdef like 'CREATE UNIQUE INDEX%' and indexdef like '%locked_at IS NOT NULL%'
  ) then
    raise exception 'hotel catalog pieces: the one-locked-picture-per-piece index is missing or not unique';
  end if;

  if not exists (select 1 from pg_constraint where conname = 'hotel_catalog_pictures_locked_is_generated' and contype = 'c') then
    raise exception 'hotel catalog pieces: only a generated picture may be locked (check missing)';
  end if;

  select count(*) into n from public.hotel_catalog_pictures where locked_at is not null;
  if n <> 0 then raise exception 'hotel catalog pieces: no picture may be locked by this migration (found %)', n; end if;

  -- The table must still be closed to browsers.
  if not (select c.relrowsecurity from pg_class c where c.oid = 'public.hotel_catalog_pictures'::regclass) then
    raise exception 'hotel catalog pieces: row level security must stay on';
  end if;
  select count(*) into n from pg_policies where schemaname = 'public' and tablename = 'hotel_catalog_pictures';
  if n <> 0 then raise exception 'hotel catalog pieces: the table must have no policies (found %)', n; end if;
  if has_table_privilege('authenticated', 'public.hotel_catalog_pictures', 'select')
     or has_table_privilege('anon', 'public.hotel_catalog_pictures', 'select') then
    raise exception 'hotel catalog pieces: browser roles must hold no privilege on the table';
  end if;
end $$;
