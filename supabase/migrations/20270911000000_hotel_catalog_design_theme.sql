-- 20270911000000_hotel_catalog_design_theme.sql
--
-- Hotel Catalog, a design theme per collection (owner, 2026-12-04): "New collection means new product range has to
-- be made with respect to new bed design ... should not be same for all collections." See docs/app-context/modules/
-- 21-image-editor.md section 20.
--
--   hotel_catalog_collections.design_theme   a short text, written by AI from the photographs of the real bed and
--                                            editable on the page, that the bed set's bedside tables and every room
--                                            piece are designed from. Null = no theme: the pieces are made with the
--                                            plain words they had before (every collection made before 4 Dec 2026).
--
-- No row is changed. Access is unchanged: row level security on, NO policies, nothing granted to browser roles; only
-- the /api/image-editor/catalog routes (service role) read or write.
--
-- ROLLBACK: revert the code first. Then, in a new later migration: drop the column.

alter table public.hotel_catalog_collections
  add column if not exists design_theme text
    check (design_theme is null or length(design_theme) between 1 and 1500);

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'hotel_catalog_collections' and column_name = 'design_theme'
  ) then
    raise exception 'HOTEL_CATALOG_THEME: design_theme was not added';
  end if;
  if has_table_privilege('anon', 'public.hotel_catalog_collections', 'select')
     or has_table_privilege('authenticated', 'public.hotel_catalog_collections', 'select') then
    raise exception 'HOTEL_CATALOG_THEME: hotel_catalog_collections is readable by a browser role';
  end if;
end $$;
