-- Pricing > Training: the same product taught twice is merged on the admin's say-so (owner, 6 and 7 Dec 2026, piece 3 part 2).
-- The owner's rules: only Training cases; a look-alike that differs is only marked related (part 1, on the screen); he picks
-- which entry stays; "Not the same" is final for that pair. The screen (related.ts) decides which pairs to offer; this
-- migration is where a merge, its undo and a "Not the same" are kept, and what keeps a merged entry out of everything.
--
--   pricing_training_cases          a third status, 'merged', and four columns: merged_into (the entry that was kept),
--                                   merged_at, merged_by, merged_from_status (what it was, for the undo). A merged entry is
--                                   NOT deleted: its rows, photos, notes and answers stay whole. Everything that prices reads
--                                   status = 'submitted', so a merged entry leaves the estimator, the taught-price picker
--                                   and the re-pricing list by itself.
--   pricing_training_cases_merged_guard  a trigger: a merged entry's status changes only through the undo, so a save or a
--                                   submit can never bring it back by accident.
--   pricing_training_pairs          the pairs an admin called "Not the same". Closed to the browser.
--   pricing_training_events.what    may also be 'merged' and 'unmerged' (written on the entry that was hidden).
--   pricing_training_merge(keep, hide)   the ADMIN only. Hides one entry into the other. Entries merged into the hidden one
--                                   earlier follow it to the kept one. No row, photo, note or price is copied or changed.
--   pricing_training_unmerge(id)    the ADMIN only. Puts a merged entry back exactly as it was.
--   pricing_training_not_same(a, b) the ADMIN only. Remembers the pair for good.
--   pricing_training_merge_state()  for anyone Pricing is open to: the merged entries and the "Not the same" pairs, so the
--                                   screen can link "Merged from #11" and stop offering a decided pair.
--   pricing_training_list(), pricing_training_parts_review()  re-created, the same but without merged entries.
--   pricing_training_library()      re-created, the same plus merged_nos on each case: the numbers of the entries merged into
--                                   it, so a quotation line that picked a hidden entry follows the kept one.
--
-- No existing row or price is changed by this migration.
-- Numbered 20270922000000 because 20270921000000 was taken the same morning by payroll_holiday_lock_guard (another piece of work).
--
-- Rollback: undo every merge first (pricing_training_unmerge), then: restore pricing_training_list from 20270724000000,
--   pricing_training_parts_review from 20270918000000 and pricing_training_library from 20270906000000; drop function
--   public.pricing_training_merge(uuid, uuid), public.pricing_training_unmerge(uuid), public.pricing_training_not_same(uuid, uuid),
--   public.pricing_training_merge_state(); drop trigger pricing_training_cases_merged_guard on public.pricing_training_cases;
--   drop function public.pricing_training_cases_merged_guard(); drop table public.pricing_training_pairs;
--   delete from public.pricing_training_events where what in ('merged', 'unmerged'); put both checks back;
--   alter table public.pricing_training_cases drop column merged_into, drop column merged_at, drop column merged_by,
--   drop column merged_from_status.

begin;

alter table public.pricing_training_cases drop constraint pricing_training_cases_status_check;
alter table public.pricing_training_cases
  add constraint pricing_training_cases_status_check check (status in ('draft', 'submitted', 'merged')),
  add column merged_into uuid references public.pricing_training_cases(id),
  add column merged_at timestamptz,
  add column merged_by uuid references public.users(id),
  add column merged_from_status text check (merged_from_status is null or merged_from_status in ('draft', 'submitted')),
  add constraint pricing_training_cases_merged_whole check (
    (status = 'merged') = (merged_into is not null) and (status = 'merged') = (merged_from_status is not null)
    and merged_into is distinct from id);
create index pricing_training_cases_merged_into_idx on public.pricing_training_cases (merged_into) where merged_into is not null;

alter table public.pricing_training_events drop constraint pricing_training_events_what_check;
alter table public.pricing_training_events
  add constraint pricing_training_events_what_check check (what in ('saved', 'submitted', 'merged', 'unmerged'));

create table public.pricing_training_pairs (
  a uuid not null references public.pricing_training_cases(id) on delete cascade,
  b uuid not null references public.pricing_training_cases(id) on delete cascade,
  decided_by uuid not null references public.users(id),
  decided_at timestamptz not null default now(),
  primary key (a, b),
  constraint pricing_training_pairs_ordered check (a < b)
);
alter table public.pricing_training_pairs enable row level security;
revoke all on public.pricing_training_pairs from public, anon, authenticated;

-- A merged entry stays merged until the undo says otherwise: pricing_training_save sets a case back to draft and
-- pricing_training_submit to submitted, and neither knows about merging.
create or replace function public.pricing_training_cases_merged_guard()
returns trigger language plpgsql
set search_path = public, pg_temp
as $$
begin
  if old.status = 'merged' and new.status is distinct from 'merged'
     and coalesce(current_setting('pricing_training.unmerging', true), '') <> 'on' then
    raise exception 'PRICING_TRAINING_INVALID: this entry was merged into another product. Undo the merge before changing it.' using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function public.pricing_training_cases_merged_guard() from public, anon, authenticated;
create trigger pricing_training_cases_merged_guard before update on public.pricing_training_cases
  for each row execute function public.pricing_training_cases_merged_guard();

create or replace function public.pricing_training_merge(p_keep uuid, p_hide uuid)
returns void language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare a record; v_keep text; v_hide text;
begin
  select * into a from public.pricing_training_actor();
  if not a.p_admin then
    raise exception 'PRICING_TRAINING_FORBIDDEN: only an admin merges products' using errcode = '42501';
  end if;
  if p_keep is null or p_hide is null or p_keep = p_hide then
    raise exception 'PRICING_TRAINING_INVALID: choose two different products' using errcode = '22023';
  end if;
  -- Both rows are locked in one order, so two people deciding the same pair wait for each other.
  perform 1 from public.pricing_training_cases where id in (p_keep, p_hide) order by id for update;
  select status into v_keep from public.pricing_training_cases where id = p_keep;
  select status into v_hide from public.pricing_training_cases where id = p_hide;
  if v_keep is null or v_hide is null then
    raise exception 'PRICING_TRAINING_NOT_FOUND: one of these products does not exist' using errcode = 'P0002';
  end if;
  if v_keep = 'merged' or v_hide = 'merged' then
    raise exception 'PRICING_TRAINING_INVALID: one of these was already merged. Reload the page.' using errcode = '22023';
  end if;
  if exists (select 1 from public.pricing_training_pairs p where p.a = least(p_keep, p_hide) and p.b = greatest(p_keep, p_hide)) then
    raise exception 'PRICING_TRAINING_INVALID: these two were marked "Not the same"' using errcode = '22023';
  end if;
  update public.pricing_training_cases set merged_into = p_keep where merged_into = p_hide;
  update public.pricing_training_cases
    set status = 'merged', merged_from_status = v_hide, merged_into = p_keep, merged_at = now(), merged_by = a.p_uid
    where id = p_hide;
  insert into public.pricing_training_events (case_id, created_by, what, total)
  values (p_hide, a.p_uid, 'merged', coalesce((select sum(l.amount) from public.pricing_training_lines l where l.case_id = p_hide), 0));
end $$;
revoke all on function public.pricing_training_merge(uuid, uuid) from public, anon;
grant execute on function public.pricing_training_merge(uuid, uuid) to authenticated;

create or replace function public.pricing_training_unmerge(p_id uuid)
returns void language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare a record; v_status text; v_was text;
begin
  select * into a from public.pricing_training_actor();
  if not a.p_admin then
    raise exception 'PRICING_TRAINING_FORBIDDEN: only an admin undoes a merge' using errcode = '42501';
  end if;
  select status, merged_from_status into v_status, v_was from public.pricing_training_cases where id = p_id for update;
  if not found then
    raise exception 'PRICING_TRAINING_NOT_FOUND: this product does not exist' using errcode = 'P0002';
  end if;
  if v_status <> 'merged' then
    raise exception 'PRICING_TRAINING_INVALID: this product is not merged. Reload the page.' using errcode = '22023';
  end if;
  perform set_config('pricing_training.unmerging', 'on', true);
  update public.pricing_training_cases
    set status = v_was, merged_into = null, merged_at = null, merged_by = null, merged_from_status = null
    where id = p_id;
  perform set_config('pricing_training.unmerging', '', true);
  insert into public.pricing_training_events (case_id, created_by, what, total)
  values (p_id, a.p_uid, 'unmerged', coalesce((select sum(l.amount) from public.pricing_training_lines l where l.case_id = p_id), 0));
end $$;
revoke all on function public.pricing_training_unmerge(uuid) from public, anon;
grant execute on function public.pricing_training_unmerge(uuid) to authenticated;

create or replace function public.pricing_training_not_same(p_a uuid, p_b uuid)
returns void language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare a record;
begin
  select * into a from public.pricing_training_actor();
  if not a.p_admin then
    raise exception 'PRICING_TRAINING_FORBIDDEN: only an admin decides this' using errcode = '42501';
  end if;
  if p_a is null or p_b is null or p_a = p_b
     or (select count(*) from public.pricing_training_cases where id in (p_a, p_b)) <> 2 then
    raise exception 'PRICING_TRAINING_NOT_FOUND: one of these products does not exist' using errcode = 'P0002';
  end if;
  insert into public.pricing_training_pairs (a, b, decided_by) values (least(p_a, p_b), greatest(p_a, p_b), a.p_uid)
  on conflict do nothing;
end $$;
revoke all on function public.pricing_training_not_same(uuid, uuid) from public, anon;
grant execute on function public.pricing_training_not_same(uuid, uuid) to authenticated;

create or replace function public.pricing_training_merge_state()
returns jsonb language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare a record;
begin
  select * into a from public.pricing_training_actor();
  return jsonb_build_object(
    'merged', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'case_no', c.case_no, 'name', c.name, 'into', c.merged_into, 'into_no', k.case_no, 'into_name', k.name, 'at', c.merged_at,
                          'by_name', (select u.full_name from public.users u where u.id = c.merged_by)) order by c.case_no)
                        from public.pricing_training_cases c join public.pricing_training_cases k on k.id = c.merged_into where c.status = 'merged'), '[]'::jsonb),
    'not_same', coalesce((select jsonb_agg(jsonb_build_array(p.a, p.b)) from public.pricing_training_pairs p), '[]'::jsonb));
end $$;
revoke all on function public.pricing_training_merge_state() from public, anon;
grant execute on function public.pricing_training_merge_state() to authenticated;

-- ── the three reads, the same as before except where the comment at the top says ──
create or replace function public.pricing_training_list()
returns jsonb language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare a record;
begin
  select * into a from public.pricing_training_actor();
  return coalesce((
    select jsonb_agg(x order by x.updated_at desc) from (
      select c.id, c.case_no, c.name, c.variant, c.status, c.image_path, c.created_by, c.created_at, c.updated_at,
             c.width_in, c.depth_in, c.height_in, c.sold_price, c.submit_count, c.submitted_at,
             (select u.full_name from public.users u where u.id = c.created_by) as created_by_name,
             (select u.full_name from public.users u where u.id = c.submitted_by) as submitted_by_name,
             coalesce((select sum(l.amount) from public.pricing_training_lines l where l.case_id = c.id), 0) as total,
             (select count(*) from public.pricing_training_lines l where l.case_id = c.id) as line_count
      from public.pricing_training_cases c
      where c.status <> 'merged'
      order by c.updated_at desc
      limit 500
    ) x), '[]'::jsonb);
end $$;
revoke all on function public.pricing_training_list() from public, anon;
grant execute on function public.pricing_training_list() to authenticated;

create or replace function public.pricing_training_parts_review()
returns jsonb language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare a record;
begin
  select * into a from public.pricing_training_actor();
  return coalesce((
    select jsonb_agg(x order by x.case_no) from (
      select c.id, c.case_no, c.name, c.status, c.family, c.image_path, c.width_in, c.depth_in, c.height_in,
             coalesce((select jsonb_object_agg(w.key, w.value) from public.pricing_training_answers w where w.case_id = c.id), '{}'::jsonb) as answers,
             coalesce((select jsonb_agg(jsonb_build_object('position', l.position, 'element', l.element, 'material', l.material,
                         'quantity', l.quantity, 'unit', l.unit, 'rate', l.rate, 'amount', l.amount, 'part', l.part,
                         'kind', l.kind, 'calc_type', l.calc->>'type', 'pct', l.calc->>'pct') order by l.position)
                       from public.pricing_training_lines l where l.case_id = c.id), '[]'::jsonb) as lines
      from public.pricing_training_cases c
      where c.status <> 'merged'
      order by c.case_no
      limit 500
    ) x), '[]'::jsonb);
end $$;
revoke all on function public.pricing_training_parts_review() from public, anon;
grant execute on function public.pricing_training_parts_review() to authenticated;

create or replace function public.pricing_training_library()
returns jsonb language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare v_uid uuid := auth.uid(); v_admin boolean; v_sees boolean;
begin
  if v_uid is not null then
    select (u.role = 'admin') into v_admin from public.users u
    where u.id = v_uid and u.is_active and not coalesce(u.is_deleted, false);
  end if;
  if v_admin is null or not (public.module_entry_open('quotations') or public.module_entry_open('pricing')) then
    raise exception 'PRICING_FORBIDDEN: neither Quotations nor Pricing is open to you' using errcode = '42501';
  end if;
  v_sees := public.module_entry_open('pricing') and (v_admin or public.resolve_permission(v_uid, 'pricing', 'view'));

  return jsonb_build_object(
    'woods', coalesce((select jsonb_agg(w.name order by lower(w.name)) from public.pricing_woods w), '[]'::jsonb),
    'cases', coalesce((
      select jsonb_agg(
        jsonb_build_object('id', c.id, 'case_no', c.case_no, 'name', c.name, 'variant', c.variant, 'image_path', c.image_path, 'moq', c.moq,
          'total', t.total, 'wood', s.material, 'wood_amount', s.wood_amount,
          -- The entries merged into this one: a quotation line that picked one of them follows this case.
          'merged_nos', coalesce((select jsonb_agg(m.case_no order by m.case_no) from public.pricing_training_cases m where m.merged_into = c.id), '[]'::jsonb),
          'in_wood', coalesce((
            select jsonb_object_agg(lower(btrim(w.name)), round(t.total - s.wood_amount + s.wood_amount * w.rate / own.rate))
            from public.pricing_woods own, public.pricing_woods w
            where lower(btrim(own.name)) = lower(btrim(s.material)) and own.rate is not null and s.wood_amount is not null
              and w.rate is not null and w.id <> own.id), '{}'::jsonb))
        -- The elements a line may leave out or borrow: never the structure, overhead or margin. Their amounts go to
        -- everyone who can quote, because leaving one out changes the price by exactly that amount anyway.
        || jsonb_build_object('parts', coalesce((
             select jsonb_agg(jsonb_build_object('element', l.element, 'kind', l.kind, 'amount', l.amount) order by l.position)
             from public.pricing_training_lines l where l.case_id = c.id and l.kind in ('material', 'labour', 'other')), '[]'::jsonb))
        || case when v_sees then jsonb_build_object('lines', (
             select jsonb_agg(jsonb_build_object('element', l.element, 'kind', l.kind, 'amount', l.amount, 'material', l.material) order by l.position)
             from public.pricing_training_lines l where l.case_id = c.id)) else '{}'::jsonb end
        order by c.case_no desc)
      from public.pricing_training_cases c
      cross join lateral (select coalesce(sum(l.amount), 0) as total from public.pricing_training_lines l where l.case_id = c.id) t
      -- The first structure row that names a wood: that is the wood the case was priced in.
      left join lateral (select l.material, l.wood_amount from public.pricing_training_lines l
                         where l.case_id = c.id and l.kind = 'structure' and btrim(coalesce(l.material, '')) <> ''
                         order by l.position limit 1) s on true
      where c.status = 'submitted'), '[]'::jsonb));
end $$;
revoke all on function public.pricing_training_library() from public, anon;
grant execute on function public.pricing_training_library() to authenticated;

-- ── self-assertion ──
do $$
begin
  if (select count(*) from public.pricing_training_cases where status = 'merged' or merged_into is not null) <> 0 then
    raise exception 'no product may be merged by this migration';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.pricing_training_pairs'::regclass)
     or has_table_privilege('authenticated', 'public.pricing_training_pairs', 'select')
     or has_table_privilege('anon', 'public.pricing_training_pairs', 'select') then
    raise exception 'pricing_training_pairs: must be closed to the browser';
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.pricing_training_cases'::regclass and tgname = 'pricing_training_cases_merged_guard' and tgenabled <> 'D') then
    raise exception 'pricing_training_cases: the merged guard is missing';
  end if;
  if position('p_admin' in pg_get_functiondef('public.pricing_training_merge(uuid, uuid)'::regprocedure)) = 0
     or position('p_admin' in pg_get_functiondef('public.pricing_training_unmerge(uuid)'::regprocedure)) = 0
     or position('p_admin' in pg_get_functiondef('public.pricing_training_not_same(uuid, uuid)'::regprocedure)) = 0 then
    raise exception 'merge, undo and "Not the same" must be the admin''s';
  end if;
  if has_function_privilege('anon', 'public.pricing_training_merge(uuid, uuid)', 'execute')
     or has_function_privilege('anon', 'public.pricing_training_unmerge(uuid)', 'execute')
     or has_function_privilege('anon', 'public.pricing_training_not_same(uuid, uuid)', 'execute')
     or has_function_privilege('anon', 'public.pricing_training_merge_state()', 'execute') then
    raise exception 'the merge functions are for signed-in people only';
  end if;
  if position('status <> ''merged''' in pg_get_functiondef('public.pricing_training_list()'::regprocedure)) = 0
     or position('status <> ''merged''' in pg_get_functiondef('public.pricing_training_parts_review()'::regprocedure)) = 0 then
    raise exception 'the list and the review must leave merged entries out';
  end if;
  if position('merged_nos' in pg_get_functiondef('public.pricing_training_library()'::regprocedure)) = 0
     or position('c.status = ''submitted''' in pg_get_functiondef('public.pricing_training_library()'::regprocedure)) = 0 then
    raise exception 'pricing_training_library: must carry merged_nos and still read submitted cases only';
  end if;
end $$;

commit;
