-- Pricing > Rates: the rates of a chair that are not wood or metal, editable as prices rise (owner, 28 Nov 2026, from the
-- mock-up he approved the same night; "cane is Rs 350 a sq ft today but it should be editable as the price increases").
-- A chair is priced from a wooden structure (one price per kind of chair), polish, cane by area, a cushion or upholstery,
-- fittings and Rs 200 miscellaneous, then factory expense and margin as percentages of the cost (his notes of 15, 20, 23 and
-- 28 Nov, Chair #3 = Rs 4,795). Today those rates are typed again in every case. They become one dated list.
--
-- Adds ONLY new things; no existing table, function, trigger or row is changed:
--   pricing_part_rates          (closed) key, name, detail, unit, group, rate, who and when; seeded with the owner's own rates
--   pricing_part_rate_history   (closed) every rate ever set, with who and when; written by a trigger, never updated or deleted
--   pricing_part_rates_list(), pricing_part_rate_save(...), pricing_part_rate_remove(text), pricing_part_rate_history_list()
-- Reading needs Pricing view; adding or changing a rate needs Pricing create (the same gate as the wood and metal rates).
-- The wood and metal history (pricing_rate_history) is not touched: its kind check allows only wood and metal.
-- Nothing here changes a price anywhere; a case keeps the rate it was typed with.
--
-- Rollback: drop trigger pricing_part_rates_history on public.pricing_part_rates;
--   drop function public.pricing_part_rates_list(), public.pricing_part_rate_save(text, text, text, text, numeric),
--     public.pricing_part_rate_remove(text), public.pricing_part_rate_history_list(), public.pricing_part_rate_history_note();
--   drop table public.pricing_part_rate_history, public.pricing_part_rates;

begin;

create table public.pricing_part_rates (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  name text not null check (char_length(btrim(name)) between 2 and 60),
  detail text not null default '' check (char_length(detail) <= 80),
  unit text not null check (char_length(btrim(unit)) between 1 and 20),
  grp text not null check (grp in ('structure', 'parts', 'percent')),
  position int not null default 100,
  -- A rate the screens rely on (the chair recipe) cannot be removed, only changed.
  seeded boolean not null default false,
  rate numeric(12,2) check (rate is null or (rate > 0 and rate < 10000000)),
  updated_by uuid references public.users(id),
  updated_at timestamptz not null default now(),
  constraint pricing_part_rates_percent_check check (unit <> '%' or rate is null or rate <= 500)
);
alter table public.pricing_part_rates enable row level security;
revoke all on public.pricing_part_rates from public, anon, authenticated;

create table public.pricing_part_rate_history (
  id bigint generated always as identity primary key,
  key text not null,
  name text not null,
  unit text not null,
  rate numeric(12,2) not null,
  set_by uuid references public.users(id),
  set_at timestamptz not null default now()
);
create index pricing_part_rate_history_at_idx on public.pricing_part_rate_history (set_at desc);
alter table public.pricing_part_rate_history enable row level security;
revoke all on public.pricing_part_rate_history from public, anon, authenticated;

-- A rate written to the list is also written to the history, whenever it is new or different.
create or replace function public.pricing_part_rate_history_note()
returns trigger language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.rate is null or (tg_op = 'UPDATE' and new.rate is not distinct from old.rate) then
    return null;
  end if;
  -- The name is kept with its detail ("Polish, armchair"), because two rates share a name.
  insert into public.pricing_part_rate_history (key, name, unit, rate, set_by)
  values (new.key, new.name || case when new.detail <> '' then ', ' || new.detail else '' end, new.unit, new.rate, new.updated_by);
  return null;
end $$;
revoke all on function public.pricing_part_rate_history_note() from public, anon, authenticated;
create trigger pricing_part_rates_history after insert or update of rate on public.pricing_part_rates
  for each row execute function public.pricing_part_rate_history_note();

-- The owner's rates, as he wrote them (notes of 15, 20, 23 and 28 Nov 2026). He edits them on the Rates page.
insert into public.pricing_part_rates (key, name, detail, unit, grp, position, seeded, rate) values
  ('struct_le40',  'Chair without arms',           'up to 40 pieces',         'each',      'structure', 10, true, 1900),
  ('struct_gt40',  'Chair without arms',           'above 40 pieces',         'each',      'structure', 20, true, 1700),
  ('struct_arm',   'Armchair',                     'any number of pieces',    'each',      'structure', 30, true, 2200),
  ('cane',         'Cane weaving',                 'by area of the panel',    'per sq ft', 'parts',     10, true, 350),
  ('cushion',      'Seat cushion',                 'chair',                   'each',      'parts',     20, true, 350),
  ('uph_arm',      'Seat upholstery',              'armchair',                'each',      'parts',     30, true, 650),
  ('polish',       'Polish',                       'chair without arms',      'each',      'parts',     40, true, 450),
  ('polish_arm',   'Polish',                       'armchair',                'each',      'parts',     50, true, 700),
  ('caps',         'Brass caps',                   'four on a chair',         'each',      'parts',     60, true, 100),
  ('misc',         'Miscellaneous',                'standard for every chair','per chair', 'parts',     70, true, 200),
  ('oh',           'Overhead (factory expense)',   'chairs, on the cost',     '%',         'percent',   10, true, 20),
  ('mg',           'Margin',                       'chairs, on the cost',     '%',         'percent',   20, true, 20);

create or replace function public.pricing_part_rates_list()
returns jsonb language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare a record;
begin
  select * into a from public.pricing_training_actor();
  return coalesce((
    select jsonb_agg(jsonb_build_object('key', r.key, 'name', r.name, 'detail', r.detail, 'unit', r.unit, 'grp', r.grp,
             'seeded', r.seeded, 'rate', r.rate, 'updated_at', r.updated_at,
             'updated_by_name', (select u.full_name from public.users u where u.id = r.updated_by))
           order by case r.grp when 'structure' then 1 when 'parts' then 2 else 3 end, r.position, lower(r.name))
    from public.pricing_part_rates r), '[]'::jsonb);
end $$;
revoke all on function public.pricing_part_rates_list() from public, anon;
grant execute on function public.pricing_part_rates_list() to authenticated;

-- Change the rate of a listed row (saving it unchanged stamps its date: that is what "still right" means), or add a new row.
-- A new row's key is made here from its name, so the page never invents one. Returns the key.
create or replace function public.pricing_part_rate_save(p_key text, p_name text, p_detail text, p_unit text, p_rate numeric)
returns text language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare a record; v_key text := btrim(coalesce(p_key, '')); v_name text := btrim(coalesce(p_name, ''));
begin
  select * into a from public.pricing_training_actor();
  if not a.p_create then
    raise exception 'PRICING_RATES_FORBIDDEN: you may not change the rates' using errcode = '42501';
  end if;
  if p_rate is null then
    raise exception 'PRICING_RATES_INVALID: give a rate above zero' using errcode = '22023';
  end if;
  begin
    if v_key <> '' and exists (select 1 from public.pricing_part_rates where key = v_key) then
      update public.pricing_part_rates set rate = p_rate, updated_by = a.p_uid, updated_at = now() where key = v_key;
    else
      if v_name = '' or btrim(coalesce(p_unit, '')) = '' then
        raise exception 'PRICING_RATES_INVALID: give the rate a name and a unit' using errcode = '22023';
      end if;
      v_key := 'x_' || trim(both '_' from left(regexp_replace(lower(v_name), '[^a-z0-9]+', '_', 'g'), 36));
      insert into public.pricing_part_rates (key, name, detail, unit, grp, position, seeded, rate, updated_by)
      values (v_key, v_name, btrim(coalesce(p_detail, '')), btrim(p_unit), 'parts',
              (select coalesce(max(position), 0) + 10 from public.pricing_part_rates where grp = 'parts'), false, p_rate, a.p_uid)
      on conflict (key) do update set rate = excluded.rate, updated_by = a.p_uid, updated_at = now();
    end if;
  exception when check_violation or numeric_value_out_of_range then
    raise exception 'PRICING_RATES_INVALID: give a name of 2 to 60 letters, a unit and a rate above zero (a percentage up to 500)' using errcode = '22023';
  end;
  return v_key;
end $$;
revoke all on function public.pricing_part_rate_save(text, text, text, text, numeric) from public, anon;
grant execute on function public.pricing_part_rate_save(text, text, text, text, numeric) to authenticated;

-- Only a rate the owner added can be removed; the ones the chair recipe reads can only be changed.
create or replace function public.pricing_part_rate_remove(p_key text)
returns void language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare a record;
begin
  select * into a from public.pricing_training_actor();
  if not a.p_create then
    raise exception 'PRICING_RATES_FORBIDDEN: you may not change the rates' using errcode = '42501';
  end if;
  if exists (select 1 from public.pricing_part_rates where key = btrim(coalesce(p_key, '')) and seeded) then
    raise exception 'PRICING_RATES_INVALID: this rate is read by the chair recipe, so it can be changed but not removed' using errcode = '22023';
  end if;
  delete from public.pricing_part_rates where key = btrim(coalesce(p_key, '')) and not seeded;
end $$;
revoke all on function public.pricing_part_rate_remove(text) from public, anon;
grant execute on function public.pricing_part_rate_remove(text) to authenticated;

create or replace function public.pricing_part_rate_history_list()
returns jsonb language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare a record;
begin
  select * into a from public.pricing_training_actor();
  return coalesce((
    select jsonb_agg(x order by x.set_at desc, x.id desc) from (
      select h.id, h.key, h.name, h.unit, h.rate, h.set_at, (select u.full_name from public.users u where u.id = h.set_by) as set_by_name
      from public.pricing_part_rate_history h order by h.set_at desc, h.id desc limit 300) x), '[]'::jsonb);
end $$;
revoke all on function public.pricing_part_rate_history_list() from public, anon;
grant execute on function public.pricing_part_rate_history_list() to authenticated;

-- Self-assertions, run at apply time: the tables are closed, no function is open to anon, the list holds the twelve rates,
-- and each started in the history.
do $$
begin
  if has_table_privilege('authenticated', 'public.pricing_part_rates', 'select') or has_table_privilege('anon', 'public.pricing_part_rates', 'select')
     or has_table_privilege('authenticated', 'public.pricing_part_rate_history', 'select') or has_table_privilege('anon', 'public.pricing_part_rate_history', 'select') then
    raise exception 'pricing_part_rates: the tables must be closed';
  end if;
  if has_function_privilege('anon', 'public.pricing_part_rates_list()', 'execute')
     or has_function_privilege('anon', 'public.pricing_part_rate_save(text, text, text, text, numeric)', 'execute')
     or has_function_privilege('anon', 'public.pricing_part_rate_remove(text)', 'execute')
     or has_function_privilege('anon', 'public.pricing_part_rate_history_list()', 'execute') then
    raise exception 'pricing_part_rates: no function may be open to anon';
  end if;
  if (select count(*) from public.pricing_part_rates) <> 12 or (select count(*) from public.pricing_part_rate_history) <> 12 then
    raise exception 'pricing_part_rates: expected 12 seeded rates and 12 history rows';
  end if;
  if (select rate from public.pricing_part_rates where key = 'cane') <> 350 then
    raise exception 'pricing_part_rates: the cane rate is not 350';
  end if;
end $$;

commit;
