-- 20271098000000_repairs.sql
--
-- Repairs (owner, 31 Dec 2026, "Start building"): problems reported after delivery, the repair plan with approval, comments,
-- photos and videos, and repair vendors by city.
--
-- Access (module key 'repairs', per person in Control Center, nobody by default; the Admin role holds all):
--   view     open the module; see the issues you reported, those on Orders you can see, and those where you were asked something
--   create   report an issue, on a BOE One Order you can see or on an old ClickUp order; add and change vendors
--   edit     handle repairs: see every issue, plan, start, resolve, open again
--   approve  approve or reject a plan
--
-- Rules kept here, not only on the screen: once approval is asked, or refused, the repair cannot start until it is given; a cost
-- above the approved one needs approval again; a rejection needs a reason. Nothing is ever deleted.
--
-- No table or row that exists today is changed. Notices use one new type, 'repair_notice' (entity_id = the issue).
--
-- ROLLBACK (nothing else references these objects; the enum value stays, unused):
--   drop policy repair_media_read on storage.objects; drop policy repair_media_add on storage.objects;
--   drop policy repair_media_discard on storage.objects;
--   delete the bucket's objects through the Storage API, then: delete from storage.buckets where id = 'repair-media';
--   drop table public.repair_media, public.repair_entries, public.repair_issues, public.repair_vendors;
--   drop every function named public.repair_* and public.repairs_can(text);
--   delete the 'repairs' rows from role_permissions, module_permission_actions, permission_modules, app_modules.

do $$
begin
  if to_regprocedure('public.module_entry_open(text)') is null
     or to_regprocedure('public.resolve_permission(uuid,text,text)') is null
     or to_regprocedure('public.user_has_module_permission(uuid,text,text)') is null
     or to_regprocedure('public.can_view_order(uuid)') is null
     or to_regprocedure('public.order_operational_number(text)') is null
     or to_regclass('public.clickup_order_items') is null then
    raise exception 'DEPENDENCY MISSING: the permission engine, can_view_order, order_operational_number and clickup_order_items must exist';
  end if;
  if exists (select 1 from public.permission_modules where module_key = 'repairs') then
    raise exception 'ALREADY APPLIED: the repairs module is already registered';
  end if;
end $$;

alter type notification_type add value if not exists 'repair_notice';


-- ═══ §1. The module (mirrors src/lib/permissions/modules.ts) ════════════════

insert into public.app_modules
  (module_key, module_name, description, route_path, visibility_type, allowed_department, sort_order)
values
  ('repairs', 'Repairs', 'Problems after delivery, and repair vendors by city.', '/repairs', 'live', null, 128)
on conflict (module_key) do nothing;

insert into public.permission_modules (module_key, display_name, description) values
  ('repairs', 'Repairs', 'Problems after delivery, and repair vendors by city.')
on conflict (module_key) do nothing;

insert into public.module_permission_actions (module_id, action_id, default_allowed)
select pm.id, pa.id, false
from public.permission_modules pm
join public.permission_actions pa on pa.action_key in ('view', 'create', 'edit', 'approve')
where pm.module_key = 'repairs'
on conflict (module_id, action_id) do nothing;

insert into public.role_permissions (role, module_id, action_id, allowed)
select 'admin', mpa.module_id, mpa.action_id, true
from public.module_permission_actions mpa
join public.permission_modules pm on pm.id = mpa.module_id and pm.module_key = 'repairs'
on conflict (role, module_id, action_id) do nothing;


-- ═══ §2. Tables ═════════════════════════════════════════════════════════════

create table public.repair_vendors (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(btrim(name)) between 1 and 120),
  -- Ten digits, so the same person is never saved twice under two spellings of one number.
  phone       text not null unique check (phone ~ '^[0-9]{10}$'),
  city        text not null check (length(btrim(city)) between 1 and 80),
  skills      text[] not null check (cardinality(skills) > 0
                and skills <@ array['Wood','Polish','Fabric','Metal','Cane & rope','Stone & glass','Fitting']),
  brief       text check (brief is null or length(brief) <= 1000),
  created_by  uuid not null default auth.uid() references public.users(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create trigger repair_vendors_set_updated_at before update on public.repair_vendors
  for each row execute function public.set_updated_at();

create table public.repair_issues (
  id            uuid primary key default gen_random_uuid(),
  number        integer generated always as identity unique,
  -- One of the two when reported. SET NULL: an Order may still be deleted, and the issue keeps what it copied below.
  order_id      uuid references public.orders(id) on delete set null,
  old_order_id  uuid references public.clickup_draft_orders(id) on delete set null,
  -- order_product_codes.id or clickup_order_items.id; null when the order has no product list and the product was typed.
  product_id    uuid,
  -- Copied from the order when reported (repair_issue_fill), never taken from the browser.
  order_number  text not null,
  project       text not null,
  city          text not null check (length(btrim(city)) between 1 and 80),
  product_code  text,
  product_name  text not null check (length(btrim(product_name)) between 1 and 200),
  ordered_qty   numeric,
  image_bucket  text,
  image_path    text,
  pieces        integer not null check (pieces between 1 and 100000),
  problem       text not null check (length(btrim(problem)) between 1 and 3000),
  reported_by   uuid not null references public.users(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  status        text not null default 'to_plan' check (status in ('to_plan', 'approval', 'repair', 'resolved')),
  who           text check (who in ('vendor', 'team', 'part')),
  vendor_id     uuid references public.repair_vendors(id),
  plan          text check (plan is null or length(plan) <= 3000),
  finish_by     date,
  cost          integer check (cost between 0 and 100000000),  -- whole rupees
  planned_by    uuid references public.users(id),
  -- Approval was asked and not given yet: waiting, or rejected. The repair cannot start while it is true.
  approval_due  boolean not null default false,
  -- The highest cost an approver has said yes to; null when nothing was approved.
  approved_cost integer,
  -- Goes up with every change of the plan or the status, so nobody approves a plan that changed under them.
  version       integer not null default 0,
  resolved_at   timestamptz,
  constraint repair_issues_vendor check ((who = 'vendor') = (vendor_id is not null) or who is null)
);
create index repair_issues_order_idx on public.repair_issues (order_id);
create index repair_issues_old_order_idx on public.repair_issues (old_order_id);
create index repair_issues_vendor_idx on public.repair_issues (vendor_id);
create trigger repair_issues_set_updated_at before update on public.repair_issues
  for each row execute function public.set_updated_at();

create table public.repair_entries (
  id           uuid primary key default gen_random_uuid(),
  issue_id     uuid not null references public.repair_issues(id),
  kind         text not null default 'comment'
                 check (kind in ('comment', 'asked_approval', 'approved', 'rejected', 'started', 'changed', 'resolved', 'reopened')),
  body         text check (body is null or length(btrim(body)) between 1 and 3000),
  author       uuid not null references public.users(id),
  -- A question to one person. It stays open until that person writes something on the issue.
  asked        uuid references public.users(id),
  answered_at  timestamptz,
  created_at   timestamptz not null default clock_timestamp()
);
create index repair_entries_issue_idx on public.repair_entries (issue_id, created_at);
create index repair_entries_open_idx on public.repair_entries (asked) where asked is not null and answered_at is null;

create table public.repair_media (
  id          uuid primary key default gen_random_uuid(),
  issue_id    uuid not null references public.repair_issues(id),
  -- Null: sent with the report itself.
  entry_id    uuid references public.repair_entries(id),
  path        text not null unique,
  is_video    boolean not null,
  created_by  uuid not null references public.users(id),
  created_at  timestamptz not null default clock_timestamp()
);
create index repair_media_issue_idx on public.repair_media (issue_id, created_at);


-- ═══ §3. Who may do what ════════════════════════════════════════════════════

-- Does the signed-in caller hold this action? (Admin role: always.)
create function public.repairs_can(p_action text)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce(public.module_entry_open('repairs'), false)
     and public.user_has_module_permission(auth.uid(), 'repairs', 'view')
     and public.user_has_module_permission(auth.uid(), 'repairs', p_action);
$$;

-- Was the caller asked something on this issue? Definer, so the issues policy never reads the comments policy back.
create function public.repair_was_asked(p_issue uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (select 1 from public.repair_entries e where e.issue_id = p_issue and e.asked = auth.uid());
$$;

create function public.repair_media_used(p_path text)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$ select exists (select 1 from public.repair_media m where m.path = p_path); $$;

-- The people who plan repairs: whoever holds "Handle repairs". Administrators only while nobody else does, so an unplanned
-- issue always waits on somebody and the owner is not told about every one.
create function public.repair_handlers()
returns setof uuid language sql stable security definer set search_path = public, pg_temp
as $$
  with h as (
    select u.id, u.role = 'admin' as is_admin from public.users u
    where u.is_active and not coalesce(u.is_deleted, false)
      and public.user_has_module_permission(u.id, 'repairs', 'view')
      and public.user_has_module_permission(u.id, 'repairs', 'edit'))
  select h.id from h where not h.is_admin or not exists (select 1 from h x where not x.is_admin);
$$;

-- Everyone who can open Repairs: for "Ask someone" and for naming the approvers.
create function public.repair_people()
returns table (id uuid, name text, approves boolean)
language sql stable security definer set search_path = public, pg_temp
as $$
  select u.id, coalesce(nullif(btrim(u.full_name), ''), 'Unnamed'), public.user_has_module_permission(u.id, 'repairs', 'approve')
  from public.users u
  where public.repairs_can('view') and u.is_active and not coalesce(u.is_deleted, false)
    and public.user_has_module_permission(u.id, 'repairs', 'view')
  order by 2;
$$;

create function public.repair_name(p_user uuid)
returns text language sql stable security definer set search_path = public, pg_temp
as $$ select coalesce((select nullif(btrim(u.full_name), '') from public.users u where u.id = p_user), 'Someone'); $$;

-- One notice each, never to the person who acted. Internal: called only by the functions below.
create function public.repair_tell(p_issue uuid, p_users uuid[], p_title text, p_body text)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  insert into public.notifications (user_id, task_id, entity_id, type, title, body, is_push_sent)
  select distinct u.id, null::uuid, p_issue, 'repair_notice'::notification_type, left(p_title, 200), left(p_body, 300), false
  from public.users u
  where u.id = any (p_users) and u.id is distinct from auth.uid()
    and u.is_active and not coalesce(u.is_deleted, false)
    and public.user_has_module_permission(u.id, 'repairs', 'view');
end;
$$;

create function public.repair_label(p public.repair_issues)
returns text language sql immutable set search_path = public, pg_temp
as $$ select coalesce(p.product_code, 'Order ' || p.order_number) || ', ' || p.project; $$;


-- ═══ §4. Reporting ══════════════════════════════════════════════════════════

-- Everything about the order and the product is read here from the order itself. The browser sends only which ones they are,
-- so it can never point an issue at somebody else's picture.
create function public.repair_issue_fill()
returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_city text;
begin
  new.reported_by := auth.uid();
  new.product_name := nullif(btrim(new.product_name), '');
  if num_nonnulls(new.order_id, new.old_order_id) <> 1 then
    raise exception 'Choose the order.' using errcode = '22023';
  end if;

  if new.order_id is not null then
    select public.order_operational_number(o.display_number), o.client_name, nullif(btrim(s.client_city), '')
      into new.order_number, new.project, v_city
      from public.orders o left join public.order_submissions s on s.id = o.source_order_submission_id
     where o.id = new.order_id;
    if new.product_id is not null then
      select public.order_operational_number(o.display_number) || '-BE' || lpad(c.boe_sequence::text, 4, '0'),
             coalesce(nullif(btrim(i.product_name), ''), c.source_product_code, 'Product'), i.quantity,
             case when i.image_storage_path is not null then 'order-files' end, i.image_storage_path
        into new.product_code, new.product_name, new.ordered_qty, new.image_bucket, new.image_path
        from public.order_product_codes c
        join public.orders o on o.id = c.order_id
        left join public.order_submission_items i on i.id = c.submission_item_id
       where c.id = new.product_id and c.order_id = new.order_id;
      if not found then raise exception 'This product is not on this order.' using errcode = '22023'; end if;
    end if;
  else
    select d.order_no, coalesce(nullif(btrim(d.client_name), ''), d.name), nullif(btrim(d.fields->>'Location'), '')
      into new.order_number, new.project, v_city
      from public.clickup_draft_orders d where d.id = new.old_order_id;
    if new.product_id is not null then
      select nullif(btrim(i.code), ''), coalesce(nullif(btrim(i.name), ''), i.code, 'Product'), i.quantity,
             case when i.image_path is not null then 'clickup-draft-files' end, i.image_path
        into new.product_code, new.product_name, new.ordered_qty, new.image_bucket, new.image_path
        from public.clickup_order_items i where i.id = new.product_id and i.draft_id = new.old_order_id;
      if not found then raise exception 'This product is not on this order.' using errcode = '22023'; end if;
    end if;
  end if;

  if new.order_number is null then raise exception 'This order was not found.' using errcode = 'P0002'; end if;
  if new.product_name is null then raise exception 'Write which product it is.' using errcode = '22023'; end if;
  new.city := coalesce(nullif(btrim(new.city), ''), v_city);
  if new.city is null then raise exception 'Write the city.' using errcode = '22023'; end if;
  if new.ordered_qty > 0 and new.pieces > new.ordered_qty then
    raise exception 'The order has only % pieces.', trunc(new.ordered_qty) using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger repair_issue_fill before insert on public.repair_issues
  for each row execute function public.repair_issue_fill();

create function public.repair_issue_reported()
returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  perform public.repair_tell(new.id, array(select public.repair_handlers()),
    public.repair_name(new.reported_by) || ' reported a repair on ' || public.repair_label(new), new.problem);
  return null;
end;
$$;
create trigger repair_issue_reported after insert on public.repair_issues
  for each row execute function public.repair_issue_reported();

create function public.repair_entry_fill()
returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  new.author := auth.uid();
  new.body := nullif(btrim(new.body), '');
  if new.asked is not null then
    if new.asked = new.author then raise exception 'Choose somebody else to ask.' using errcode = '22023'; end if;
    if new.body is null then raise exception 'Write your question.' using errcode = '22023'; end if;
    if not public.user_has_module_permission(new.asked, 'repairs', 'view') then
      raise exception 'This person cannot open Repairs.' using errcode = '22023';
    end if;
    if exists (select 1 from public.repair_issues i where i.id = new.issue_id and i.status = 'resolved') then
      raise exception 'This issue is resolved. Open it again first.' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;
create trigger repair_entry_fill before insert on public.repair_entries
  for each row execute function public.repair_entry_fill();

-- A comment answers whatever its author was asked, and tells the people it concerns.
create function public.repair_entry_added()
returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_issue  public.repair_issues%rowtype;
  v_askers uuid[];
begin
  if new.kind not in ('comment', 'approved') or (new.kind = 'approved' and new.body is null) then return null; end if;
  select * into v_issue from public.repair_issues where id = new.issue_id;
  with done as (
    update public.repair_entries e set answered_at = now()
     where e.issue_id = new.issue_id and e.asked = new.author and e.answered_at is null and e.id <> new.id
    returning e.author)
  select coalesce(array_agg(distinct author), '{}') into v_askers from done;

  if new.kind <> 'comment' then return null; end if;
  if new.asked is not null then
    perform public.repair_tell(new.issue_id, array[new.asked],
      public.repair_name(new.author) || ' asks you about ' || public.repair_label(v_issue), new.body);
  end if;
  perform public.repair_tell(new.issue_id,
    array_remove(v_askers || v_issue.reported_by || v_issue.planned_by, new.asked),
    public.repair_name(new.author) || case when cardinality(v_askers) > 0 then ' replied on ' else ' commented on ' end
      || public.repair_label(v_issue), coalesce(new.body, 'A photo or video.'));
  return null;
end;
$$;
create trigger repair_entry_added after insert on public.repair_entries
  for each row execute function public.repair_entry_added();

create function public.repair_media_fill()
returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_mime text;
begin
  new.created_by := auth.uid();
  select o.metadata->>'mimetype' into v_mime from storage.objects o
   where o.bucket_id = 'repair-media' and o.name = new.path and new.path like auth.uid()::text || '/%';
  if not found then raise exception 'A photo or video did not finish uploading. Add it again.' using errcode = 'P0002'; end if;
  new.is_video := coalesce(v_mime, '') like 'video/%';
  return new;
end;
$$;
create trigger repair_media_fill before insert on public.repair_media
  for each row execute function public.repair_media_fill();


-- ═══ §5. Row access ═════════════════════════════════════════════════════════

alter table public.repair_vendors enable row level security;
alter table public.repair_issues  enable row level security;
alter table public.repair_entries enable row level security;
alter table public.repair_media   enable row level security;
revoke all on public.repair_vendors, public.repair_issues, public.repair_entries, public.repair_media from anon, authenticated, public;
grant select on public.repair_vendors, public.repair_issues, public.repair_entries, public.repair_media to authenticated;
grant insert (name, phone, city, skills, brief), update (name, phone, city, skills, brief) on public.repair_vendors to authenticated;
grant insert (order_id, old_order_id, product_id, product_name, city, pieces, problem) on public.repair_issues to authenticated;
grant insert (issue_id, body, asked) on public.repair_entries to authenticated;
grant insert (issue_id, entry_id, path) on public.repair_media to authenticated;

create policy repair_vendors_select on public.repair_vendors for select to authenticated
  using ((select public.repairs_can('view')));
create policy repair_vendors_insert on public.repair_vendors for insert to authenticated
  with check (((select public.repairs_can('create')) or (select public.repairs_can('edit'))) and created_by = auth.uid());
create policy repair_vendors_update on public.repair_vendors for update to authenticated
  using ((select public.repairs_can('create')) or (select public.repairs_can('edit')))
  with check ((select public.repairs_can('create')) or (select public.repairs_can('edit')));

create policy repair_issues_select on public.repair_issues for select to authenticated
  using ((select public.repairs_can('view')) and (
    (select public.repairs_can('edit')) or (select public.repairs_can('approve'))
    or reported_by = auth.uid()
    or (order_id is not null and public.can_view_order(order_id))
    or public.repair_was_asked(id)));
create policy repair_issues_insert on public.repair_issues for insert to authenticated
  with check ((select public.repairs_can('create')) and reported_by = auth.uid()
    and (old_order_id is not null or public.can_view_order(order_id)));

create policy repair_entries_select on public.repair_entries for select to authenticated
  using (exists (select 1 from public.repair_issues i where i.id = issue_id));
create policy repair_entries_insert on public.repair_entries for insert to authenticated
  with check (kind = 'comment' and author = auth.uid() and exists (select 1 from public.repair_issues i where i.id = issue_id));

create policy repair_media_select on public.repair_media for select to authenticated
  using (exists (select 1 from public.repair_issues i where i.id = issue_id));
create policy repair_media_insert on public.repair_media for insert to authenticated
  with check (created_by = auth.uid() and case when entry_id is null
    then exists (select 1 from public.repair_issues i where i.id = issue_id and i.reported_by = auth.uid())
    else exists (select 1 from public.repair_entries e where e.id = entry_id and e.issue_id = repair_media.issue_id and e.author = auth.uid()) end);

create policy repair_vendors_module_entry_gate on public.repair_vendors as restrictive for all to authenticated
  using ((select public.module_entry_open('repairs'))) with check ((select public.module_entry_open('repairs')));
create policy repair_issues_module_entry_gate on public.repair_issues as restrictive for all to authenticated
  using ((select public.module_entry_open('repairs'))) with check ((select public.module_entry_open('repairs')));
create policy repair_entries_module_entry_gate on public.repair_entries as restrictive for all to authenticated
  using ((select public.module_entry_open('repairs'))) with check ((select public.module_entry_open('repairs')));
create policy repair_media_module_entry_gate on public.repair_media as restrictive for all to authenticated
  using ((select public.module_entry_open('repairs'))) with check ((select public.module_entry_open('repairs')));

-- Private bucket: photos and videos the client sent. Photos arrive as JPEG (the browser prepares them), videos as the phone made them.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('repair-media', 'repair-media', false, 52428800,
        array['image/jpeg', 'video/mp4', 'video/quicktime', 'video/webm', 'video/3gpp'])
on conflict (id) do update set
  public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- '<uploader>/<uuid>.<ext>'. The row's own policy decides who may open it.
create policy repair_media_read on storage.objects for select to authenticated
  using (bucket_id = 'repair-media' and (
    (storage.foldername(name))[1] = auth.uid()::text
    or exists (select 1 from public.repair_media m where m.path = name)));
create policy repair_media_add on storage.objects for insert to authenticated
  with check (bucket_id = 'repair-media' and (storage.foldername(name))[1] = auth.uid()::text and (select public.repairs_can('view')));
-- Only an upload that was never sent can be taken back.
create policy repair_media_discard on storage.objects for delete to authenticated
  using (bucket_id = 'repair-media' and (storage.foldername(name))[1] = auth.uid()::text and not public.repair_media_used(name));


-- ═══ §6. What the screens call ══════════════════════════════════════════════

-- The old ClickUp orders are closed tables. Whoever may report gets the number, the project and the city; no price, no contact.
create function public.repair_old_orders(p_q text)
returns table (kind text, id uuid, number text, project text, city text)
language sql stable security definer set search_path = public, pg_temp
as $$
  select 'old', d.id, d.order_no, coalesce(nullif(btrim(d.client_name), ''), d.name), nullif(btrim(d.fields->>'Location'), '')
  from public.clickup_draft_orders d
  where public.repairs_can('create') and d.status <> 'cancelled'
    and position(lower(btrim(p_q)) in lower(concat_ws(' ', d.order_no, d.name, d.client_name, d.fields->>'Location'))) > 0
    and not exists (select 1 from public.orders o where public.order_operational_number(o.display_number) = d.order_no)
  order by d.order_no = btrim(p_q) desc, nullif(regexp_replace(d.order_no, '\D', '', 'g'), '')::numeric desc nulls last
  limit 20;
$$;

-- INVOKER: BOE One Orders come through the caller's own Order access.
create function public.repair_orders(p_q text)
returns table (kind text, id uuid, number text, project text, city text)
language sql stable security invoker set search_path = public, pg_temp
as $$
  select x.* from (
    select 'boe' as kind, o.id, public.order_operational_number(o.display_number) as number, o.client_name as project,
           nullif(btrim(s.client_city), '') as city
    from public.orders o left join public.order_submissions s on s.id = o.source_order_submission_id
    where position(lower(btrim(p_q)) in lower(concat_ws(' ', o.display_number, o.client_name, s.client_city))) > 0
    union all
    select * from public.repair_old_orders(p_q)) x
  order by x.number = btrim(p_q) desc, nullif(regexp_replace(x.number, '\D', '', 'g'), '')::numeric desc nulls last
  limit 20;
$$;

create function public.repair_old_products(p_order uuid)
returns table (id uuid, code text, name text, quantity numeric, image_bucket text, image_path text)
language sql stable security definer set search_path = public, pg_temp
as $$
  select i.id, nullif(btrim(i.code), ''), coalesce(nullif(btrim(i.name), ''), i.code, 'Product'), i.quantity,
         case when i.image_path is not null then 'clickup-draft-files' end, i.image_path
  from public.clickup_order_items i
  where i.draft_id = p_order and public.repairs_can('create')
  order by i.sheet_row;
$$;

create function public.repair_products(p_kind text, p_order uuid)
returns table (id uuid, code text, name text, quantity numeric, image_bucket text, image_path text)
language sql stable security invoker set search_path = public, pg_temp
as $$
  select * from (
    select c.id, public.order_operational_number(o.display_number) || '-BE' || lpad(c.boe_sequence::text, 4, '0'),
           coalesce(nullif(btrim(i.product_name), ''), c.source_product_code, 'Product'), i.quantity,
           case when i.image_storage_path is not null then 'order-files' end, i.image_storage_path
    from public.order_product_codes c
    join public.orders o on o.id = c.order_id
    left join public.order_submission_items i on i.id = c.submission_item_id
    where p_kind = 'boe' and c.order_id = p_order
    order by c.boe_sequence) b
  union all
  select * from public.repair_old_products(p_order) where p_kind = 'old';
$$;

-- The report and its photos in one go. INVOKER: the policies above decide.
create function public.repair_report(
  p_kind text, p_order uuid, p_product uuid, p_product_name text, p_city text, p_pieces integer, p_problem text, p_media text[])
returns uuid language plpgsql security invoker set search_path = public, pg_temp
as $$
declare
  v_id uuid;
begin
  insert into public.repair_issues (order_id, old_order_id, product_id, product_name, city, pieces, problem)
  values (case when p_kind = 'boe' then p_order end, case when p_kind = 'old' then p_order end,
          p_product, p_product_name, p_city, p_pieces, btrim(p_problem))
  returning id into v_id;
  insert into public.repair_media (issue_id, path) select v_id, m from unnest(p_media) with ordinality t(m, n) order by n;
  return v_id;
end;
$$;

create function public.repair_comment(p_issue uuid, p_body text, p_asked uuid, p_media text[])
returns void language plpgsql security invoker set search_path = public, pg_temp
as $$
declare
  v_id uuid;
begin
  if nullif(btrim(p_body), '') is null and coalesce(cardinality(p_media), 0) = 0 then
    raise exception 'Write a comment first.' using errcode = '22023';
  end if;
  insert into public.repair_entries (issue_id, body, asked) values (p_issue, p_body, p_asked) returning id into v_id;
  insert into public.repair_media (issue_id, entry_id, path)
  select p_issue, v_id, m from unnest(p_media) with ordinality t(m, n) order by n;
end;
$$;

-- Locks the issue for a change, after checking the caller and that nobody changed it since they opened it.
create function public.repair_open_for(p_issue uuid, p_version integer, p_action text)
returns public.repair_issues language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v public.repair_issues%rowtype;
begin
  if not public.repairs_can(p_action) then
    raise exception 'You do not have access to do this.' using errcode = '42501';
  end if;
  select * into v from public.repair_issues where id = p_issue for update;
  if not found then raise exception 'This issue was not found.' using errcode = 'P0002'; end if;
  if v.version <> p_version then
    raise exception 'Somebody changed this issue just now. Check it and try again.' using errcode = '40001';
  end if;
  return v;
end;
$$;

-- Save the plan and either start the repair or ask for approval.
create function public.repair_plan(
  p_issue uuid, p_version integer, p_who text, p_vendor uuid, p_new_vendor jsonb,
  p_plan text, p_finish_by date, p_cost integer, p_ask boolean)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v        public.repair_issues%rowtype := public.repair_open_for(p_issue, p_version, 'edit');
  v_vendor uuid := case when p_who = 'vendor' then p_vendor end;
  v_plan   text := nullif(btrim(p_plan), '');
  v_ask    boolean := coalesce(p_ask, false);
  v_was    text := v.status;
begin
  if v.status = 'resolved' then raise exception 'This issue is resolved. Open it again first.' using errcode = '22023'; end if;
  if coalesce(p_who, '') not in ('vendor', 'team', 'part') then raise exception 'Choose who will repair it.' using errcode = '22023'; end if;
  if v_plan is null then raise exception 'Write what will be done.' using errcode = '22023'; end if;
  if p_finish_by is null then raise exception 'Choose the finish date.' using errcode = '22023'; end if;
  if p_finish_by < (now() at time zone 'Asia/Kolkata')::date and p_finish_by is distinct from v.finish_by then
    raise exception 'Choose today or a later finish date.' using errcode = '22023';
  end if;
  if not v_ask and v.approval_due then
    raise exception 'This repair needs approval before it can start.' using errcode = '22023';
  end if;
  if not v_ask and coalesce(p_cost, 0) > v.approved_cost then
    raise exception 'The approved cost was ₹%. Ask for approval again.', btrim(to_char(v.approved_cost, 'FM99,99,99,99,999')) using errcode = '22023';
  end if;

  if p_who = 'vendor' and v_vendor is null then
    if p_new_vendor is null then raise exception 'Choose who will repair it.' using errcode = '22023'; end if;
    begin
      insert into public.repair_vendors (name, phone, city, skills, brief)
      values (btrim(p_new_vendor->>'name'), p_new_vendor->>'phone', btrim(coalesce(nullif(p_new_vendor->>'city', ''), v.city)),
              array(select jsonb_array_elements_text(p_new_vendor->'skills')), nullif(btrim(p_new_vendor->>'brief'), ''))
      returning id into v_vendor;
    exception when unique_violation then
      raise exception 'A vendor with this phone number is already saved. Choose them from the list.' using errcode = '23505';
    end;
  end if;

  update public.repair_issues set
    who = p_who, vendor_id = v_vendor, plan = v_plan, finish_by = p_finish_by, cost = p_cost, planned_by = auth.uid(),
    status = case when v_ask then 'approval' else 'repair' end,
    approval_due = v_ask, version = version + 1
  where id = p_issue returning * into v;

  insert into public.repair_entries (issue_id, kind, body)
  values (p_issue, case when v_ask then 'asked_approval' when v_was = 'to_plan' then 'started' else 'changed' end,
          case when p_cost > 0 then 'Cost ₹' || btrim(to_char(p_cost, 'FM99,99,99,99,999')) end);
  if v_ask then
    perform public.repair_tell(p_issue, array(select u.id from public.users u where public.user_has_module_permission(u.id, 'repairs', 'approve')),
      public.repair_name(auth.uid()) || ' asks for your approval on ' || public.repair_label(v),
      case when p_cost > 0 then '₹' || btrim(to_char(p_cost, 'FM99,99,99,99,999')) || '. ' else '' end || v_plan);
  end if;
end;
$$;

create function public.repair_decide(p_issue uuid, p_version integer, p_ok boolean, p_note text)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v      public.repair_issues%rowtype := public.repair_open_for(p_issue, p_version, 'approve');
  v_note text := nullif(btrim(p_note), '');
begin
  if v.status <> 'approval' then raise exception 'This repair is not waiting for approval.' using errcode = '22023'; end if;
  if p_ok is null then raise exception 'Approve or reject.' using errcode = '22023'; end if;
  if not p_ok and v_note is null then raise exception 'Write a reason.' using errcode = '22023'; end if;
  update public.repair_issues set
    status = case when p_ok then 'repair' else 'to_plan' end,
    approval_due = not p_ok,
    approved_cost = case when p_ok then coalesce(cost, 0) else approved_cost end,
    version = version + 1
  where id = p_issue;
  insert into public.repair_entries (issue_id, kind, body) values (p_issue, case when p_ok then 'approved' else 'rejected' end, v_note);
  perform public.repair_tell(p_issue, array[v.planned_by, v.reported_by],
    public.repair_name(auth.uid()) || case when p_ok then ' approved the repair of ' else ' rejected the repair plan of ' end || public.repair_label(v), v_note);
end;
$$;

-- Done, or closed without a repair. Not while an approval is waiting: decide that first.
create function public.repair_resolve(p_issue uuid, p_version integer, p_result text, p_media text[])
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v       public.repair_issues%rowtype := public.repair_open_for(p_issue, p_version, 'edit');
  v_entry uuid;
begin
  if v.status not in ('repair', 'to_plan') then raise exception 'This issue cannot be resolved now.' using errcode = '22023'; end if;
  if nullif(btrim(p_result), '') is null then raise exception 'Write how it ended.' using errcode = '22023'; end if;
  update public.repair_issues set status = 'resolved', resolved_at = now(), version = version + 1 where id = p_issue;
  update public.repair_entries set answered_at = now() where issue_id = p_issue and asked is not null and answered_at is null;
  insert into public.repair_entries (issue_id, kind, body) values (p_issue, 'resolved', p_result) returning id into v_entry;
  insert into public.repair_media (issue_id, entry_id, path)
  select p_issue, v_entry, m from unnest(p_media) with ordinality t(m, n) order by n;
  perform public.repair_tell(p_issue, array[v.reported_by, v.planned_by],
    public.repair_name(auth.uid()) || ' resolved ' || public.repair_label(v), p_result);
end;
$$;

-- A fresh start: what was approved before does not cover new work.
create function public.repair_reopen(p_issue uuid, p_version integer, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v public.repair_issues%rowtype := public.repair_open_for(p_issue, p_version, 'edit');
begin
  if v.status <> 'resolved' then raise exception 'This issue is already open.' using errcode = '22023'; end if;
  if nullif(btrim(p_reason), '') is null then raise exception 'Write what happened.' using errcode = '22023'; end if;
  update public.repair_issues set status = 'to_plan', resolved_at = null, approval_due = false, approved_cost = null, version = version + 1
   where id = p_issue;
  insert into public.repair_entries (issue_id, kind, body) values (p_issue, 'reopened', p_reason);
  perform public.repair_tell(p_issue, array(select public.repair_handlers()) || v.reported_by,
    public.repair_name(auth.uid()) || ' opened ' || public.repair_label(v) || ' again', p_reason);
end;
$$;

-- What waits on the caller: ONE read for the module's own list, its count and the For you column.
--   approve  a plan to approve          asked  a question to answer
--   plan     no plan, or sent back      check  the finish date has come and it is not resolved
create function public.repair_waiting()
returns table (id uuid, label text, why text, who text, cost integer, note text, since timestamptz, version integer)
language sql stable security definer set search_path = public, pg_temp
as $$
  with me as (
    select public.repairs_can('view') as v, public.repairs_can('approve') as a,
           auth.uid() in (select public.repair_handlers()) as h),
  w as (
    select i.*, 1 as rank, 'approve' as why, public.repair_name(i.planned_by) as who_name, i.plan as note, i.updated_at as at
      from public.repair_issues i, me where me.v and me.a and i.status = 'approval'
    union all
    select i.*, 2, 'asked', public.repair_name(e.author), e.body, e.created_at
      from public.repair_issues i join public.repair_entries e on e.issue_id = i.id, me
     where me.v and e.asked = auth.uid() and e.answered_at is null and i.status <> 'resolved'
    union all
    select i.*, 3, case when i.status = 'to_plan' then 'plan' else 'check' end, public.repair_name(i.reported_by), i.problem, i.updated_at
      from public.repair_issues i, me
     where me.v and me.h and (i.status = 'to_plan'
        or (i.status = 'repair' and i.finish_by <= (now() at time zone 'Asia/Kolkata')::date)))
  select x.id, x.label, x.why, x.who_name, x.cost, x.note, x.at, x.version from (
    select distinct on (w.id) w.id, coalesce(w.product_code, 'Order ' || w.order_number) || ', ' || w.project as label,
           w.why, w.who_name, w.cost, w.note, w.at, w.version, w.rank
    from w order by w.id, w.rank, w.at) x
  order by x.rank, x.at;
$$;

-- The client's contact, for the people who handle or approve repairs.
create function public.repair_contact(p_issue uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'name', coalesce(nullif(btrim(s.ship_to_name), ''), nullif(btrim(s.bill_to_name), '')),
    'phone', coalesce(nullif(btrim(s.contact_number), ''), nullif(btrim(s.ship_to_phone), ''), nullif(btrim(d.fields->>'Phone'), '')),
    'salesperson', case when o.id is not null then public.repair_name(coalesce(o.assigned_to, o.requested_by)) end)
  from public.repair_issues i
  left join public.orders o on o.id = i.order_id
  left join public.order_submissions s on s.id = o.source_order_submission_id
  left join public.clickup_draft_orders d on d.id = i.old_order_id
  where i.id = p_issue and (public.repairs_can('edit') or public.repairs_can('approve'));
$$;

-- A vendor's finished repairs, for everyone in the module: the point of saving a vendor. No cost, no client contact.
create function public.repair_vendor_work()
returns table (vendor_id uuid, label text, plan text, resolved_at timestamptz)
language sql stable security definer set search_path = public, pg_temp
as $$
  select i.vendor_id, public.repair_label(i), i.plan, i.resolved_at
  from public.repair_issues i
  where public.repairs_can('view') and i.status = 'resolved' and i.vendor_id is not null
  order by i.resolved_at desc;
$$;

do $$
declare
  f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p
           where p.pronamespace = 'public'::regnamespace and (p.proname like 'repair\_%' or p.proname = 'repairs_can') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;
grant execute on function
  public.repairs_can(text), public.repair_was_asked(uuid), public.repair_media_used(text), public.repair_people(),
  public.repair_old_orders(text), public.repair_orders(text), public.repair_old_products(uuid), public.repair_products(text, uuid),
  public.repair_report(text, uuid, uuid, text, text, integer, text, text[]), public.repair_comment(uuid, text, uuid, text[]),
  public.repair_plan(uuid, integer, text, uuid, jsonb, text, date, integer, boolean),
  public.repair_decide(uuid, integer, boolean, text), public.repair_resolve(uuid, integer, text, text[]),
  public.repair_reopen(uuid, integer, text), public.repair_waiting(), public.repair_contact(uuid), public.repair_vendor_work()
to authenticated;
