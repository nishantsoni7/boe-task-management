-- 20271058000000_hotel_catalog_picture_prompt.sql
--
-- Hotel Catalog (owner, 24 Dec 2026): opening a picture shows the prompt it was made or changed with.
--
--   hotel_catalog_pictures.prompt   the whole text sent to the picture model. Null = a photograph, or a picture made
--                                   before this column.
--
-- No row is changed. Access is unchanged: row level security on, NO policies, nothing granted to browser roles; only
-- the /api/image-editor/catalog routes (service role) read or write.
--
-- APPLY BEFORE THE CODE: the code writes this column with every new picture.
-- ROLLBACK: revert the code first. Then, in a new later migration: drop the column.

alter table public.hotel_catalog_pictures
  add column if not exists prompt text
    check (prompt is null or length(prompt) between 1 and 40000);

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'hotel_catalog_pictures' and column_name = 'prompt'
  ) then
    raise exception 'HOTEL_CATALOG_PROMPT: prompt was not added';
  end if;
  if has_table_privilege('anon', 'public.hotel_catalog_pictures', 'select')
     or has_table_privilege('authenticated', 'public.hotel_catalog_pictures', 'select') then
    raise exception 'HOTEL_CATALOG_PROMPT: hotel_catalog_pictures is readable by a browser role';
  end if;
end $$;
