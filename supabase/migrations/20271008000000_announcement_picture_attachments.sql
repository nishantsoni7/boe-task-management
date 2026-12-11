-- Announcements: the one attachment may now be a picture as well as a PDF (owner, 2026-12-11: "Images as attachments should also be
-- allowed"; "Yes, one file"). Still ONE file per announcement, still private, still 10 MiB.
--
-- 1. The private bucket announcement-files (created in 20270110000000) also accepts image/jpeg, image/png and image/webp.
-- 2. announcement_file_announcement_id(name) also reads {uuid}/{name}.jpg|.jpeg|.png|.webp keys. Every storage policy and
--    announcement_check_attachment() decide through this one function, so who may upload, open or delete a file is unchanged:
--    upload = admin only, open = admin or a named recipient while the announcement is live, delete = admin, orphans only.
--
-- Touches no table and no BOE row: one storage.buckets setting and one function body. No backup needed before applying.
--
-- Rollback (only once no announcement names a picture): re-run sections 8 and the announcement_file_announcement_id definition of
-- 20270110000000_announcements.sql.

begin;

set local lock_timeout = '5s';

update storage.buckets
set allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
where id = 'announcement-files';

-- The announcement id an announcement-files object key belongs to, or null when the key is not {uuid}/{file}.pdf|.jpg|.jpeg|.png|.webp.
-- Never raises, so policies fail closed. Same signature and volatility as before, so the policies that call it keep working.
create or replace function public.announcement_file_announcement_id(p_name text)
returns uuid
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when p_name is null then null
    when p_name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[^/]+\.(pdf|jpg|jpeg|png|webp)$' then null
    else split_part(p_name, '/', 1)::uuid
  end;
$$;

comment on function public.announcement_file_announcement_id(text) is
  'The announcement id encoded in an announcement-files object key ({uuid}/{name}.pdf|.jpg|.jpeg|.png|.webp), or null for any other key.';

revoke execute on function public.announcement_file_announcement_id(text) from public, anon;
grant  execute on function public.announcement_file_announcement_id(text) to authenticated;

do $$
declare
  v_id uuid := '00000000-0000-4000-8000-000000000001';
begin
  if not exists (
    select 1 from storage.buckets
    where id = 'announcement-files' and public = false and file_size_limit = 10485760
      and allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
  ) then
    raise exception 'announcements: bucket announcement-files is not private / PDF or picture / 10 MiB';
  end if;

  if public.announcement_file_announcement_id(v_id || '/a.pdf')  is distinct from v_id
     or public.announcement_file_announcement_id(v_id || '/a.jpg')  is distinct from v_id
     or public.announcement_file_announcement_id(v_id || '/a.jpeg') is distinct from v_id
     or public.announcement_file_announcement_id(v_id || '/a.png')  is distinct from v_id
     or public.announcement_file_announcement_id(v_id || '/a.webp') is distinct from v_id
     or public.announcement_file_announcement_id(v_id || '/a.gif')  is not null
     or public.announcement_file_announcement_id(v_id || '/a.svg')  is not null
     or public.announcement_file_announcement_id('not-a-uuid/a.png') is not null
     or public.announcement_file_announcement_id(v_id || '/x/a.png') is not null then
    raise exception 'announcements: announcement_file_announcement_id reads the wrong keys';
  end if;

  if has_function_privilege('anon', 'public.announcement_file_announcement_id(text)', 'execute')
     or not has_function_privilege('authenticated', 'public.announcement_file_announcement_id(text)', 'execute') then
    raise exception 'announcements: announcement_file_announcement_id grants are wrong';
  end if;

  if (select count(*) from pg_policies
      where schemaname = 'storage' and tablename = 'objects' and policyname like 'announcement_files_%') <> 3
     or exists (select 1 from pg_policies
                where schemaname = 'storage' and tablename = 'objects'
                  and policyname like 'announcement_files_%' and cmd = 'UPDATE') then
    raise exception 'announcements: expected exactly the three announcement_files storage policies, none for UPDATE';
  end if;
end $$;

commit;
