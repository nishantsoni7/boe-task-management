-- Pricing > Standards: the sizes BOE treats as standard (owner, 28 Nov 2026, from the mock-up he approved the same night: "a
-- common section through which we should be able to define standards"): dining chair with and without arms, lounge chair, high
-- chair with and without arms, King and Queen bed, 2, 3 and 4 seater sofa, booth sofa by seating capacity, the seat height of a
-- chair, high chair and lounge chair, and the height of a dining table. His lines say "Standard Dimension, seating height 18"",
-- which no one can read as a size: 49 of 60 chair prices have no readable size, and the estimator lowers such a price by about a
-- fifth. A quotation line and a Training case can take a size from here when a person asks for it.
--
-- Adds ONLY new things; no existing table, function, trigger or row is changed:
--   pricing_standards          (closed) one row per standard: key, group, name, detail, three sizes in inches a, b, c (their meaning
--                              depends on the group: chairs width, depth, height; beds width, length, headboard height; sofas
--                              length, depth, height; booth depth and height, or the length for a capacity; heights one height)
--   pricing_standard_history   (closed) every size ever set, with who and when; written by a trigger, never updated or deleted
--   pricing_standards_list(), pricing_standard_save(...), pricing_standard_remove(text), pricing_standard_history_list()
-- Reading the list is open to anyone for whom Quotations or Pricing is open (a salesperson needs the sizes on a line), like the
-- taught library; the history needs Pricing view; adding or changing a size needs Pricing create.
-- The 19 standards start with NO sizes: the owner enters them. Nothing here changes a price or a line.
--
-- Rollback: drop trigger pricing_standards_history on public.pricing_standards;
--   drop function public.pricing_standards_list(), public.pricing_standard_save(text, numeric, numeric, numeric, integer),
--     public.pricing_standard_remove(text), public.pricing_standard_history_list(), public.pricing_standard_history_note();
--   drop table public.pricing_standard_history, public.pricing_standards;

begin;

create table public.pricing_standards (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  grp text not null check (grp in ('chairs', 'beds', 'sofas', 'booth', 'heights')),
  name text not null check (char_length(btrim(name)) between 2 and 60),
  detail text not null default '' check (char_length(detail) <= 80),
  position int not null default 100,
  -- A standard the owner named cannot be removed, only changed or cleared; a booth capacity he adds can.
  seeded boolean not null default true,
  a numeric(8,2) check (a is null or (a > 0 and a < 1000)),
  b numeric(8,2) check (b is null or (b > 0 and b < 1000)),
  c numeric(8,2) check (c is null or (c > 0 and c < 1000)),
  updated_by uuid references public.users(id),
  updated_at timestamptz not null default now()
);
alter table public.pricing_standards enable row level security;
revoke all on public.pricing_standards from public, anon, authenticated;

create table public.pricing_standard_history (
  id bigint generated always as identity primary key,
  key text not null,
  name text not null,
  a numeric(8,2),
  b numeric(8,2),
  c numeric(8,2),
  set_by uuid references public.users(id),
  set_at timestamptz not null default now()
);
create index pricing_standard_history_at_idx on public.pricing_standard_history (set_at desc);
alter table public.pricing_standard_history enable row level security;
revoke all on public.pricing_standard_history from public, anon, authenticated;

-- A size written to the list is also written to the history, whenever it is new or different. Clearing a standard is not a size.
create or replace function public.pricing_standard_history_note()
returns trigger language plpgsql
set search_path = public, pg_temp
as $$
begin
  if (new.a is null and new.b is null and new.c is null)
     or (tg_op = 'UPDATE' and new.a is not distinct from old.a and new.b is not distinct from old.b and new.c is not distinct from old.c) then
    return null;
  end if;
  insert into public.pricing_standard_history (key, name, a, b, c, set_by)
  values (new.key, new.name || case when new.detail <> '' then ', ' || new.detail else '' end, new.a, new.b, new.c, new.updated_by);
  return null;
end $$;
revoke all on function public.pricing_standard_history_note() from public, anon, authenticated;
create trigger pricing_standards_history after insert or update of a, b, c on public.pricing_standards
  for each row execute function public.pricing_standard_history_note();

-- The owner's eight lists, with no sizes yet.
insert into public.pricing_standards (key, grp, name, detail, position, seeded) values
  ('dining_no',  'chairs',  'Dining chair',               'without arms',          10, true),
  ('dining_arm', 'chairs',  'Dining chair',               'with arms',             20, true),
  ('lounge',     'chairs',  'Lounge chair',               '',                      30, true),
  ('high_no',    'chairs',  'High chair',                 'without arms',          40, true),
  ('high_arm',   'chairs',  'High chair',                 'with arms',             50, true),
  ('bed_king',   'beds',    'King size bed',              '',                      10, true),
  ('bed_queen',  'beds',    'Queen size bed',             '',                      20, true),
  ('sofa2',      'sofas',   '2 seater sofa',              '',                      10, true),
  ('sofa3',      'sofas',   '3 seater sofa',              '',                      20, true),
  ('sofa4',      'sofas',   '4 seater sofa',              '',                      30, true),
  ('booth_all',  'booth',   'Every booth',                'depth and height',       1, true),
  ('booth_2',    'booth',   '2 seats',                    '',                       2, true),
  ('booth_4',    'booth',   '4 seats',                    '',                       4, true),
  ('booth_6',    'booth',   '6 seats',                    '',                       6, true),
  ('booth_8',    'booth',   '8 seats',                    '',                       8, true),
  ('sh_chair',   'heights', 'Seat height',                'chair',                 10, true),
  ('sh_high',    'heights', 'Seat height',                'high chair',            20, true),
  ('sh_lounge',  'heights', 'Seat height',                'lounge chair',          30, true),
  ('table_h',    'heights', 'Height of a dining table',   '',                      40, true);

create or replace function public.pricing_standards_list()
returns jsonb language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare v_uid uuid := auth.uid(); v_active boolean;
begin
  if v_uid is not null then
    select true into v_active from public.users u where u.id = v_uid and u.is_active and not coalesce(u.is_deleted, false);
  end if;
  if v_active is null or not (public.module_entry_open('quotations') or public.module_entry_open('pricing')) then
    raise exception 'PRICING_STANDARDS_FORBIDDEN: neither Quotations nor Pricing is open to you' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('key', s.key, 'grp', s.grp, 'name', s.name, 'detail', s.detail, 'seeded', s.seeded,
             'a', s.a, 'b', s.b, 'c', s.c, 'updated_at', s.updated_at,
             'updated_by_name', (select u.full_name from public.users u where u.id = s.updated_by))
           order by case s.grp when 'chairs' then 1 when 'beds' then 2 when 'sofas' then 3 when 'booth' then 4 else 5 end, s.position, lower(s.name))
    from public.pricing_standards s), '[]'::jsonb);
end $$;
revoke all on function public.pricing_standards_list() from public, anon;
grant execute on function public.pricing_standards_list() to authenticated;

-- Set the sizes of a listed standard (a size left empty is cleared, so "clear" is a save with all three empty), or, with no key and a
-- number of seats, add a booth capacity ("10 seats"). Returns the key.
create or replace function public.pricing_standard_save(p_key text, p_a numeric, p_b numeric, p_c numeric, p_seats integer)
returns text language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare a record; v_key text := btrim(coalesce(p_key, ''));
begin
  select * into a from public.pricing_training_actor();
  if not a.p_create then
    raise exception 'PRICING_STANDARDS_FORBIDDEN: you may not change the standards' using errcode = '42501';
  end if;
  begin
    if v_key <> '' then
      if not exists (select 1 from public.pricing_standards where key = v_key) then
        raise exception 'PRICING_STANDARDS_INVALID: there is no standard called %', v_key using errcode = '22023';
      end if;
      update public.pricing_standards set a = p_a, b = p_b, c = p_c, updated_by = a.p_uid, updated_at = now() where key = v_key;
    else
      if p_seats is null or p_seats < 1 or p_seats > 30 then
        raise exception 'PRICING_STANDARDS_INVALID: give a number of seats from 1 to 30' using errcode = '22023';
      end if;
      v_key := 'booth_' || p_seats;
      insert into public.pricing_standards (key, grp, name, detail, position, seeded, a, b, c, updated_by)
      values (v_key, 'booth', p_seats || case when p_seats = 1 then ' seat' else ' seats' end, '', p_seats, false, p_a, p_b, p_c, a.p_uid)
      on conflict (key) do update set a = excluded.a, b = excluded.b, c = excluded.c, updated_by = a.p_uid, updated_at = now();
    end if;
  exception when check_violation or numeric_value_out_of_range then
    raise exception 'PRICING_STANDARDS_INVALID: a size is a number above zero and under 1000 inches' using errcode = '22023';
  end;
  return v_key;
end $$;
revoke all on function public.pricing_standard_save(text, numeric, numeric, numeric, integer) from public, anon;
grant execute on function public.pricing_standard_save(text, numeric, numeric, numeric, integer) to authenticated;

-- Only a booth capacity the owner added can be removed; the eight lists can be changed or cleared.
create or replace function public.pricing_standard_remove(p_key text)
returns void language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare a record;
begin
  select * into a from public.pricing_training_actor();
  if not a.p_create then
    raise exception 'PRICING_STANDARDS_FORBIDDEN: you may not change the standards' using errcode = '42501';
  end if;
  if exists (select 1 from public.pricing_standards where key = btrim(coalesce(p_key, '')) and seeded) then
    raise exception 'PRICING_STANDARDS_INVALID: this is one of your standards, so it can be changed or cleared but not removed' using errcode = '22023';
  end if;
  delete from public.pricing_standards where key = btrim(coalesce(p_key, '')) and not seeded;
end $$;
revoke all on function public.pricing_standard_remove(text) from public, anon;
grant execute on function public.pricing_standard_remove(text) to authenticated;

create or replace function public.pricing_standard_history_list()
returns jsonb language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare a record;
begin
  select * into a from public.pricing_training_actor();
  return coalesce((
    select jsonb_agg(x order by x.set_at desc, x.id desc) from (
      select h.id, h.key, h.name, h.a, h.b, h.c, h.set_at, (select u.full_name from public.users u where u.id = h.set_by) as set_by_name
      from public.pricing_standard_history h order by h.set_at desc, h.id desc limit 300) x), '[]'::jsonb);
end $$;
revoke all on function public.pricing_standard_history_list() from public, anon;
grant execute on function public.pricing_standard_history_list() to authenticated;

-- Self-assertions, run at apply time: both tables closed, no function open to anon, the 19 standards listed without sizes.
do $$
begin
  if has_table_privilege('authenticated', 'public.pricing_standards', 'select') or has_table_privilege('anon', 'public.pricing_standards', 'select')
     or has_table_privilege('authenticated', 'public.pricing_standard_history', 'select') or has_table_privilege('anon', 'public.pricing_standard_history', 'select') then
    raise exception 'pricing_standards: the tables must be closed';
  end if;
  if has_function_privilege('anon', 'public.pricing_standards_list()', 'execute')
     or has_function_privilege('anon', 'public.pricing_standard_save(text, numeric, numeric, numeric, integer)', 'execute')
     or has_function_privilege('anon', 'public.pricing_standard_remove(text)', 'execute')
     or has_function_privilege('anon', 'public.pricing_standard_history_list()', 'execute') then
    raise exception 'pricing_standards: no function may be open to anon';
  end if;
  if (select count(*) from public.pricing_standards) <> 19 or (select count(*) from public.pricing_standards where a is not null or b is not null or c is not null) <> 0 then
    raise exception 'pricing_standards: expected 19 standards with no sizes';
  end if;
  if (select count(*) from public.pricing_standard_history) <> 0 then
    raise exception 'pricing_standards: the history must start empty';
  end if;
end $$;

commit;
