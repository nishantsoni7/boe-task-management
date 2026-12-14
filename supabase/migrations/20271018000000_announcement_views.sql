-- Announcements: opening one marks it read, and every opening is recorded (owner, 2026-12-14: "remove the I have read button. no one
-- presses it"; "when a candidate opens the announcement page it will be considered as read"; "an option to view who viewed the
-- announcements and when and how many times"; "delete the activity in 15 days" after the announcement is over; "Yes, build it").
--
-- 1. public.announcement_views: one row per opening (announcement, person, time). RLS forced; only admins may SELECT; clients write
--    nothing. Written only by acknowledge_announcement().
-- 2. Every existing read is copied in as one opening at its read time, so the people who pressed the button still show.
-- 3. announcement_activity_cleared(ends_on, ended_at, on): true once 15 India days have passed since the announcement's last day (its end
--    date, or the day it was ended early if sooner). Not callable by clients.
-- 4. acknowledge_announcement(uuid) keeps its name, signature, checks and return value. The page now calls it on every opening (no
--    button): it still records the first read time once, and now also adds one announcement_views row each time, and deletes the
--    views and reads of every announcement whose activity is cleared.
--    shortcut: the cleanup runs when anyone opens any announcement (BOE has no scheduled database job for this); move it to a daily
--    job if the records must go on the exact day.
--
-- Adds a table and a step that deletes rows: take a backup before applying. The live code keeps working between applying and merging
-- (the button calls the same function, now also recording a view).
--
-- Rollback: re-run section 6 (acknowledge_announcement) of 20270110000000; drop function
-- public.announcement_activity_cleared(date, timestamptz, date); drop table public.announcement_views. Reads deleted by the cleanup
-- can only come back from the backup.

begin;

set local lock_timeout = '5s';

-- ═══ 1. One row per opening ══════════════════════════════════════════════════

create table if not exists public.announcement_views (
  id              bigint      generated always as identity primary key,
  announcement_id uuid        not null references public.announcements(id) on delete cascade,
  user_id         uuid        not null references public.users(id) on delete cascade,
  viewed_at       timestamptz not null default now()
);

create index if not exists announcement_views_announcement_user_idx
  on public.announcement_views (announcement_id, user_id);

comment on table public.announcement_views is
  'One row each time a recipient opens an announcement. Written only by acknowledge_announcement(); admins only may read; deleted 15 days after the announcement is over.';

alter table public.announcement_views enable row level security;
alter table public.announcement_views force  row level security;

revoke all on table public.announcement_views from public, anon, authenticated;
grant select on table public.announcement_views to authenticated;

drop policy if exists "announcement_views_select" on public.announcement_views;
create policy "announcement_views_select" on public.announcement_views
  for select to authenticated
  using (public.announcement_caller_is_admin());


-- ═══ 2. Existing reads become one opening each ═══════════════════════════════

insert into public.announcement_views (announcement_id, user_id, viewed_at)
select rd.announcement_id, rd.user_id, rd.read_at
from public.announcement_reads rd
where not exists (
  select 1 from public.announcement_views v
  where v.announcement_id = rd.announcement_id and v.user_id = rd.user_id
);


-- ═══ 3. When the activity of an announcement is cleared ══════════════════════

create or replace function public.announcement_activity_cleared(p_ends_on date, p_ended_at timestamptz, p_on date)
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  -- least() skips a null, so an announcement not ended early counts from its end date.
  select p_on > least(p_ends_on, public.announcement_india_date(p_ended_at)) + 15;
$$;

comment on function public.announcement_activity_cleared(date, timestamptz, date) is
  'True once 15 India days have passed since the announcement''s last day (end date, or the day it was ended early if sooner).';

revoke execute on function public.announcement_activity_cleared(date, timestamptz, date) from public, anon, authenticated;


-- ═══ 4. Opening an announcement ══════════════════════════════════════════════

create or replace function public.acknowledge_announcement(p_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_at    timestamptz;
  v_today date := public.announcement_india_date();
begin
  if auth.uid() is null then
    raise exception 'ANNOUNCEMENT_FORBIDDEN: sign in first' using errcode = '42501';
  end if;
  if not public.announcement_visible_to_caller(p_id) then
    raise exception 'ANNOUNCEMENT_NOT_VISIBLE: this announcement is not active for you'
      using errcode = '42501';
  end if;

  -- Activity of announcements over for more than 15 days is no longer needed (owner, 2026-12-14).
  delete from public.announcement_views v
  using public.announcements a
  where a.id = v.announcement_id
    and public.announcement_activity_cleared(a.ends_on, a.ended_at, v_today);
  delete from public.announcement_reads rd
  using public.announcements a
  where a.id = rd.announcement_id
    and public.announcement_activity_cleared(a.ends_on, a.ended_at, v_today);

  insert into public.announcement_reads (announcement_id, user_id)
  values (p_id, auth.uid())
  on conflict (announcement_id, user_id) do nothing;

  insert into public.announcement_views (announcement_id, user_id)
  values (p_id, auth.uid());

  select read_at into v_at from public.announcement_reads
  where announcement_id = p_id and user_id = auth.uid();
  return v_at;
end;
$$;

comment on function public.acknowledge_announcement(uuid) is
  'Called each time the signed-in caller opens an announcement active for them: keeps the first read time, records one view, and deletes activity of announcements over for more than 15 days. Own rows only; returns the first read time.';

revoke execute on function public.acknowledge_announcement(uuid) from public, anon;
grant  execute on function public.acknowledge_announcement(uuid) to authenticated;


-- ═══ 5. Check ════════════════════════════════════════════════════════════════

do $$
begin
  if not exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'announcement_views' and c.relrowsecurity and c.relforcerowsecurity
  ) then
    raise exception 'announcements: announcement_views is missing or its RLS is not forced';
  end if;

  if exists (
    select 1 from information_schema.role_table_grants
    where table_schema = 'public' and table_name = 'announcement_views'
      and ((grantee = 'authenticated' and privilege_type <> 'SELECT') or grantee = 'anon')
  ) then
    raise exception 'announcements: a client role holds a write grant on announcement_views, or anon holds any grant';
  end if;

  if exists (
    select 1 from public.announcement_reads rd
    where not exists (select 1 from public.announcement_views v
                      where v.announcement_id = rd.announcement_id and v.user_id = rd.user_id)
  ) then
    raise exception 'announcements: an existing read was not copied into announcement_views';
  end if;

  if public.announcement_activity_cleared('2026-12-01', null, '2026-12-16')
     or not public.announcement_activity_cleared('2026-12-01', null, '2026-12-17')
     or not public.announcement_activity_cleared('2026-12-31', '2026-12-01 10:00+05:30', '2026-12-17')
     or public.announcement_activity_cleared('2026-12-31', '2026-12-01 10:00+05:30', '2026-12-16')
     -- 00:30 IST on 2 Dec is still 1 Dec in UTC: the India date must decide.
     or not public.announcement_activity_cleared('2026-12-31', '2026-12-02 00:30+05:30', '2026-12-18')
     or public.announcement_activity_cleared('2026-12-31', '2026-12-02 00:30+05:30', '2026-12-17') then
    raise exception 'announcements: announcement_activity_cleared counts the 15 days wrongly';
  end if;

  if has_function_privilege('anon', 'public.acknowledge_announcement(uuid)', 'execute')
     or not has_function_privilege('authenticated', 'public.acknowledge_announcement(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.announcement_activity_cleared(date, timestamptz, date)', 'execute')
     or has_function_privilege('anon', 'public.announcement_activity_cleared(date, timestamptz, date)', 'execute') then
    raise exception 'announcements: function grants are wrong';
  end if;
end $$;

commit;
