-- 20270912000000_hotel_catalog_range_brief.sql
--
-- Hotel Catalog, a range brief per collection (owner, 2026-12-04): every collection needs its own range, "not more
-- than 20% of the design elements" carried from an earlier one, and seating must vary a lot. The design theme becomes
-- a range brief: one shared look plus one design line per piece, each chair, sofa and bench line naming a family from
-- the design library. That is about 3,000 to 5,000 characters, so the limit on the column grows. See
-- docs/app-context/modules/21-image-editor.md section 21.
--
--   hotel_catalog_collections.design_theme   now 1 to 6000 characters (was 1 to 1500). The app keeps it under 5000.
--
-- No row is changed: every existing theme is under 1500, so it passes the wider check. Access is unchanged: row
-- level security on, NO policies, nothing granted to browser roles; only the /api/image-editor/catalog routes
-- (service role) read or write.
--
-- ROLLBACK: revert the code first. Then, in a new later migration: shorten any brief over 1500 characters (or clear
-- it) and put the 1500 check back.

alter table public.hotel_catalog_collections
  drop constraint if exists hotel_catalog_collections_design_theme_check;

alter table public.hotel_catalog_collections
  add constraint hotel_catalog_collections_design_theme_check
    check (design_theme is null or length(design_theme) between 1 and 6000);

do $$
begin
  if (select count(*) from pg_constraint
      where conrelid = 'public.hotel_catalog_collections'::regclass and contype = 'c'
        and pg_get_constraintdef(oid) like '%design_theme%') <> 1 then
    raise exception 'HOTEL_CATALOG_BRIEF: expected exactly one check on design_theme';
  end if;
  if not exists (select 1 from pg_constraint
      where conrelid = 'public.hotel_catalog_collections'::regclass
        and conname = 'hotel_catalog_collections_design_theme_check'
        and pg_get_constraintdef(oid) like '%6000%') then
    raise exception 'HOTEL_CATALOG_BRIEF: the design_theme check does not allow 6000 characters';
  end if;
  if has_table_privilege('anon', 'public.hotel_catalog_collections', 'select')
     or has_table_privilege('authenticated', 'public.hotel_catalog_collections', 'select') then
    raise exception 'HOTEL_CATALOG_BRIEF: hotel_catalog_collections is readable by a browser role';
  end if;
end $$;
