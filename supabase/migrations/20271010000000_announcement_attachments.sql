-- Announcements: up to 10 files per announcement, in different formats (owner, 2026-12-11: "allow mutiple attachment upload like PDF,
-- excel, image"; "More than once doc should also be allowed in different format"; "Yes, build it"). Until now an announcement held
-- at most ONE PDF, in three columns of public.announcements.
--
-- 1. public.announcement_attachments: one row per file (path, the name it was uploaded under, size, position 0-9). RLS forced; clients
--    may only SELECT, and see exactly the files of the announcements they may see (admin: all). Every write goes through
--    announcement_set_attachments(), called only by create/update_announcement.
-- 2. Every existing attachment is copied into it (position 0), so existing PDFs keep opening.
-- 3. The private bucket announcement-files (10 MiB a file, unchanged) accepts PDF, JPG, PNG, WebP, Word (doc, docx), Excel (xls, xlsx,
--    csv) and PowerPoint (ppt, pptx). No macro formats (docm, xlsm, pptm).
-- 4. announcement_file_announcement_id(name) reads keys ending in those extensions. The INSERT policy decides through it and is not
--    re-created: upload stays admin only, under {announcement id}/.
-- 5. The SELECT and DELETE storage policies look at the new table instead of announcements.attachment_path: open = admin, or a named
--    recipient while the announcement is live and a row names exactly this object; delete = admin, orphans only. No UPDATE policy.
-- 6. create_announcement / update_announcement take p_attachments jsonb ([{path, name, size}], at most 10, in order) instead of the
--    three attachment arguments; my_announcements returns attachments jsonb instead of the three columns. Old signatures dropped.
-- 7. The three attachment columns of public.announcements are dropped, with their two CHECKs and announcement_check_attachment().
--
-- Adds a table and moves data: take a backup before applying. Between applying and merging, publishing or editing an announcement
-- fails and Control Center > Announcements shows an error (the live code still names the old columns); do neither in that window.
--
-- Rollback: restore from the backup taken before applying. By hand: re-add the three columns, fill them from each announcement's
-- position-0 row, then re-run sections 3 (create/update), 7 (my_announcements), 8 and 9 and the announcement_file_announcement_id and
-- announcement_check_attachment definitions of 20270110000000; drop table public.announcement_attachments and
-- function public.announcement_set_attachments(uuid, jsonb).

begin;

set local lock_timeout = '5s';

-- ═══ 1. One row per file ═════════════════════════════════════════════════════

create table if not exists public.announcement_attachments (
  id              uuid        primary key default gen_random_uuid(),
  announcement_id uuid        not null references public.announcements(id) on delete cascade,
  path            text        not null unique,
  name            text        not null,
  size            integer     not null,
  position        smallint    not null,
  created_at      timestamptz not null default now(),
  constraint announcement_attachments_under_own_id check (split_part(path, '/', 1) = announcement_id::text),
  constraint announcement_attachments_name_len      check (char_length(btrim(name)) between 1 and 255),
  constraint announcement_attachments_size          check (size between 1 and 10485760),
  constraint announcement_attachments_position      check (position between 0 and 9),
  constraint announcement_attachments_one_per_slot  unique (announcement_id, position)
);

comment on table public.announcement_attachments is
  'The files of an announcement (at most 10), in order. Written only by announcement_set_attachments(); readable by admins and by the people the announcement is visible to.';

alter table public.announcement_attachments enable row level security;
alter table public.announcement_attachments force  row level security;

revoke all on table public.announcement_attachments from public, anon, authenticated;
grant select on table public.announcement_attachments to authenticated;

drop policy if exists "announcement_attachments_select" on public.announcement_attachments;
create policy "announcement_attachments_select" on public.announcement_attachments
  for select to authenticated
  using (public.announcement_caller_is_admin() or public.announcement_visible_to_caller(announcement_id));


-- ═══ 2. Copy the existing single attachments ═════════════════════════════════

insert into public.announcement_attachments (announcement_id, path, name, size, position)
select a.id, a.attachment_path, a.attachment_name, a.attachment_size, 0
from public.announcements a
where a.attachment_path is not null
on conflict (path) do nothing;

do $$
begin
  if exists (
    select 1 from public.announcements a
    where a.attachment_path is not null
      and not exists (select 1 from public.announcement_attachments f
                      where f.announcement_id = a.id and f.path = a.attachment_path)
  ) then
    raise exception 'announcements: not every existing attachment was copied';
  end if;
end $$;


-- ═══ 3. The bucket's file types ══════════════════════════════════════════════

update storage.buckets
set allowed_mime_types = array[
  'application/pdf', 'image/jpeg', 'image/png', 'image/webp',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/csv',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
]
where id = 'announcement-files';


-- ═══ 4. The key reader ═══════════════════════════════════════════════════════

-- The announcement id an announcement-files object key belongs to, or null when the key is not {uuid}/{file}.{one of the endings}.
-- Never raises, so policies fail closed. Same signature and volatility as before, so the INSERT policy keeps working.
create or replace function public.announcement_file_announcement_id(p_name text)
returns uuid
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when p_name is null then null
    when p_name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[^/]+\.(pdf|jpg|jpeg|png|webp|doc|docx|xls|xlsx|csv|ppt|pptx)$' then null
    else split_part(p_name, '/', 1)::uuid
  end;
$$;

comment on function public.announcement_file_announcement_id(text) is
  'The announcement id encoded in an announcement-files object key ({uuid}/{name}.pdf|jpg|jpeg|png|webp|doc|docx|xls|xlsx|csv|ppt|pptx), or null for any other key.';

revoke execute on function public.announcement_file_announcement_id(text) from public, anon;
grant  execute on function public.announcement_file_announcement_id(text) to authenticated;


-- ═══ 5. Storage policies read the new table ══════════════════════════════════

drop policy if exists "announcement_files_select" on storage.objects;
create policy "announcement_files_select" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'announcement-files'
    and (
      public.announcement_caller_is_admin()
      or exists (
        select 1 from public.announcement_attachments f
        where f.path = storage.objects.name
          and public.announcement_visible_to_caller(f.announcement_id)
      )
    )
  );

drop policy if exists "announcement_files_delete" on storage.objects;
create policy "announcement_files_delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'announcement-files'
    and public.announcement_caller_is_admin()
    and not exists (
      select 1 from public.announcement_attachments f
      where f.path = storage.objects.name
    )
  );


-- ═══ 6. Writing the list, publishing, editing, reading ═══════════════════════

-- Replaces an announcement's files with the given list, in order. Each file must ALREADY be in the bucket under this announcement's
-- own id (the browser uploads first), so a row can never name a file that is not there.
create or replace function public.announcement_set_attachments(p_announcement_id uuid, p_attachments jsonb)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_list jsonb := coalesce(p_attachments, '[]'::jsonb);
  v_item jsonb;
  v_pos  integer := 0;
  v_path text;
  v_name text;
  v_size integer;
begin
  if jsonb_typeof(v_list) <> 'array' then
    raise exception 'ANNOUNCEMENT_ATTACHMENT_INCOMPLETE: the files must be sent as a list' using errcode = 'P0001';
  end if;
  if jsonb_array_length(v_list) > 10 then
    raise exception 'ANNOUNCEMENT_ATTACHMENT_TOO_MANY: at most 10 files can be attached' using errcode = 'P0001';
  end if;

  delete from public.announcement_attachments where announcement_id = p_announcement_id;

  for v_item in select value from jsonb_array_elements(v_list) loop
    v_path := v_item->>'path';
    v_name := btrim(v_item->>'name');
    v_size := (v_item->>'size')::integer;
    if v_path is null or coalesce(v_name, '') = '' or v_size is null then
      raise exception 'ANNOUNCEMENT_ATTACHMENT_INCOMPLETE: each file needs its path, name and size' using errcode = 'P0001';
    end if;
    if public.announcement_file_announcement_id(v_path) is distinct from p_announcement_id then
      raise exception 'ANNOUNCEMENT_ATTACHMENT_PATH: every file must be stored under this announcement' using errcode = 'P0001';
    end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'announcement-files' and o.name = v_path) then
      raise exception 'ANNOUNCEMENT_ATTACHMENT_MISSING: % was not found in storage; upload it again', v_name using errcode = 'P0001';
    end if;
    insert into public.announcement_attachments (announcement_id, path, name, size, position)
    values (p_announcement_id, v_path, v_name, v_size, v_pos);
    v_pos := v_pos + 1;
  end loop;
end;
$$;

revoke execute on function public.announcement_set_attachments(uuid, jsonb) from public, anon, authenticated;

drop function if exists public.create_announcement(uuid, text, text, text, date, date, uuid[], text, text, integer);
drop function if exists public.update_announcement(uuid, text, text, text, date, date, uuid[], text, text, integer);

create or replace function public.create_announcement(
  p_id            uuid,
  p_title         text,
  p_summary       text,
  p_body          text,
  p_starts_on     date,
  p_ends_on       date,
  p_recipient_ids uuid[],
  p_attachments   jsonb default '[]'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ids uuid[];
begin
  if not public.announcement_caller_is_admin() then
    raise exception 'ANNOUNCEMENT_FORBIDDEN: only an administrator can publish announcements'
      using errcode = '42501';
  end if;
  if p_id is null then
    raise exception 'ANNOUNCEMENT_ID_REQUIRED: an id is required' using errcode = 'P0001';
  end if;
  if p_starts_on is null or p_ends_on is null or p_ends_on < p_starts_on then
    raise exception 'ANNOUNCEMENT_DATES: the end date must be on or after the start date'
      using errcode = 'P0001';
  end if;
  if p_ends_on < public.announcement_india_date() then
    raise exception 'ANNOUNCEMENT_DATES: the end date has already passed'
      using errcode = 'P0001';
  end if;

  v_ids := public.announcement_validate_recipients(p_recipient_ids);

  insert into public.announcements (
    id, title, summary, body, starts_on, ends_on, created_by, updated_by
  ) values (
    p_id, btrim(p_title), btrim(p_summary), btrim(p_body), p_starts_on, p_ends_on, auth.uid(), auth.uid()
  );

  insert into public.announcement_recipients (announcement_id, user_id)
  select p_id, x from unnest(v_ids) as x;

  perform public.announcement_set_attachments(p_id, p_attachments);

  return p_id;
end;
$$;

comment on function public.create_announcement(uuid, text, text, text, date, date, uuid[], jsonb) is
  'Admin only. Publishes an announcement to the named active recipients for an India-date window (inclusive). Its files (at most 10) must already be uploaded under {id}/.';

-- Edits keep everybody's acknowledgement: correcting a typo is not a new notice. Recipients removed from the list lose sight of it at
-- once; their read row is kept as history.
create or replace function public.update_announcement(
  p_id            uuid,
  p_title         text,
  p_summary       text,
  p_body          text,
  p_starts_on     date,
  p_ends_on       date,
  p_recipient_ids uuid[],
  p_attachments   jsonb default '[]'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ids uuid[];
begin
  if not public.announcement_caller_is_admin() then
    raise exception 'ANNOUNCEMENT_FORBIDDEN: only an administrator can edit announcements'
      using errcode = '42501';
  end if;
  if not exists (select 1 from public.announcements where id = p_id) then
    raise exception 'ANNOUNCEMENT_NOT_FOUND: that announcement does not exist' using errcode = 'P0002';
  end if;
  if p_starts_on is null or p_ends_on is null or p_ends_on < p_starts_on then
    raise exception 'ANNOUNCEMENT_DATES: the end date must be on or after the start date'
      using errcode = 'P0001';
  end if;

  v_ids := public.announcement_validate_recipients(p_recipient_ids);

  update public.announcements set
    title      = btrim(p_title),
    summary    = btrim(p_summary),
    body       = btrim(p_body),
    starts_on  = p_starts_on,
    ends_on    = p_ends_on,
    updated_by = auth.uid(),
    updated_at = now()
  where id = p_id;

  delete from public.announcement_recipients
  where announcement_id = p_id and user_id <> all(v_ids);

  insert into public.announcement_recipients (announcement_id, user_id)
  select p_id, x from unnest(v_ids) as x
  on conflict do nothing;

  perform public.announcement_set_attachments(p_id, p_attachments);

  return p_id;
end;
$$;

comment on function public.update_announcement(uuid, text, text, text, date, date, uuid[], jsonb) is
  'Admin only. Replaces an announcement''s content, window, recipients and files. Existing acknowledgements are kept.';

-- The return type changes (attachments jsonb instead of three columns), so it is dropped and created again.
drop function if exists public.my_announcements();
create function public.my_announcements()
returns table (
  id          uuid,
  title       text,
  summary     text,
  body        text,
  starts_on   date,
  ends_on     date,
  attachments jsonb,
  created_at  timestamptz,
  read_at     timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select a.id, a.title, a.summary, a.body, a.starts_on, a.ends_on,
         coalesce((select jsonb_agg(jsonb_build_object('path', f.path, 'name', f.name, 'size', f.size) order by f.position)
                   from public.announcement_attachments f where f.announcement_id = a.id), '[]'::jsonb),
         a.created_at, rd.read_at
  from public.announcements a
  join public.announcement_recipients r
    on r.announcement_id = a.id and r.user_id = auth.uid()
  join public.users u
    on u.id = r.user_id and u.is_active and coalesce(u.is_deleted, false) = false
  left join public.announcement_reads rd
    on rd.announcement_id = a.id and rd.user_id = auth.uid()
  where public.announcement_is_live(a.starts_on, a.ends_on, a.ended_at,
                                    public.announcement_india_date())
  order by a.starts_on desc, a.created_at desc;
$$;

comment on function public.my_announcements() is
  'The signed-in caller''s active announcements (named recipient, live today in India), newest first, each with its files in order and the caller''s own read_at.';

revoke execute on function public.create_announcement(uuid, text, text, text, date, date, uuid[], jsonb) from public, anon;
revoke execute on function public.update_announcement(uuid, text, text, text, date, date, uuid[], jsonb) from public, anon;
revoke execute on function public.my_announcements() from public, anon;
grant  execute on function public.create_announcement(uuid, text, text, text, date, date, uuid[], jsonb) to authenticated;
grant  execute on function public.update_announcement(uuid, text, text, text, date, date, uuid[], jsonb) to authenticated;
grant  execute on function public.my_announcements() to authenticated;


-- ═══ 7. The old single-attachment columns go ═════════════════════════════════

drop function if exists public.announcement_check_attachment(uuid, text, text, integer);

alter table public.announcements
  drop column if exists attachment_path,
  drop column if exists attachment_name,
  drop column if exists attachment_size;


-- ═══ 8. Did all of that take? ════════════════════════════════════════════════

do $$
declare
  v_id uuid := '00000000-0000-4000-8000-000000000001';
  v_ext text;
begin
  if not exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'announcement_attachments' and c.relrowsecurity and c.relforcerowsecurity
  ) then
    raise exception 'announcements: RLS is not forced on announcement_attachments';
  end if;

  if exists (
    select 1 from information_schema.role_table_grants
    where table_schema = 'public' and table_name = 'announcement_attachments'
      and (grantee = 'anon' or (grantee = 'authenticated' and privilege_type <> 'SELECT'))
  ) then
    raise exception 'announcements: a client role holds a write grant on announcement_attachments, or anon holds any grant';
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'announcements' and column_name like 'attachment\_%'
  ) then
    raise exception 'announcements: the old attachment columns are still there';
  end if;

  if not exists (
    select 1 from storage.buckets
    where id = 'announcement-files' and public = false and file_size_limit = 10485760
      and cardinality(allowed_mime_types) = 11
  ) then
    raise exception 'announcements: bucket announcement-files is not private / 11 file types / 10 MiB';
  end if;

  foreach v_ext in array array['pdf', 'jpg', 'jpeg', 'png', 'webp', 'doc', 'docx', 'xls', 'xlsx', 'csv', 'ppt', 'pptx'] loop
    if public.announcement_file_announcement_id(v_id || '/a.' || v_ext) is distinct from v_id then
      raise exception 'announcements: announcement_file_announcement_id refuses .%', v_ext;
    end if;
  end loop;
  foreach v_ext in array array['gif', 'svg', 'docm', 'xlsm', 'pptm', 'exe', 'PDF'] loop
    if public.announcement_file_announcement_id(v_id || '/a.' || v_ext) is not null then
      raise exception 'announcements: announcement_file_announcement_id accepts .%', v_ext;
    end if;
  end loop;
  if public.announcement_file_announcement_id('not-a-uuid/a.pdf') is not null
     or public.announcement_file_announcement_id(v_id || '/x/a.pdf') is not null then
    raise exception 'announcements: announcement_file_announcement_id reads a key outside {uuid}/';
  end if;

  if has_function_privilege('anon', 'public.create_announcement(uuid, text, text, text, date, date, uuid[], jsonb)', 'execute')
     or has_function_privilege('anon', 'public.update_announcement(uuid, text, text, text, date, date, uuid[], jsonb)', 'execute')
     or has_function_privilege('anon', 'public.my_announcements()', 'execute')
     or not has_function_privilege('authenticated', 'public.create_announcement(uuid, text, text, text, date, date, uuid[], jsonb)', 'execute')
     or not has_function_privilege('authenticated', 'public.update_announcement(uuid, text, text, text, date, date, uuid[], jsonb)', 'execute')
     or not has_function_privilege('authenticated', 'public.my_announcements()', 'execute')
     or has_function_privilege('authenticated', 'public.announcement_set_attachments(uuid, jsonb)', 'execute')
     or has_function_privilege('anon', 'public.announcement_file_announcement_id(text)', 'execute') then
    raise exception 'announcements: function grants are wrong';
  end if;

  if to_regprocedure('public.create_announcement(uuid, text, text, text, date, date, uuid[], text, text, integer)') is not null
     or to_regprocedure('public.update_announcement(uuid, text, text, text, date, date, uuid[], text, text, integer)') is not null
     or to_regprocedure('public.announcement_check_attachment(uuid, text, text, integer)') is not null then
    raise exception 'announcements: an old single-attachment function is still there';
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
