-- Vendor prices for fabrics (owner, 27 Dec 2026): what BOE pays, seen by the owner ONLY, and the rate and lowest rate
-- Sales work with, worked out from it.
--
-- PUBLIC REPOSITORY: no vendor price and no percentage is in this file. The prices are loaded from a private SQL file
-- kept outside git; the owner types the percentages on /inventory/vendor-prices.
--
-- PRIVATE (no policy, no client privilege, read only through functions that ask is_orders_owner() first):
--   fabric_vendor_prices   one row per line of a vendor's price list
--   fabric_vendor_links    which catalog (shade_id null) or which shades of it are bought at that price
--   fabric_vendor_rules    one row: percent added, rounding, how far Sales may reduce. Empty until the owner saves.
-- PUBLISHED into the fabric rows, for everyone who may read them:
--   fabric_catalogs.rate / fabric_shades.own_rate                  the selling rate (columns unchanged)
--   fabric_catalogs.lowest_rate / fabric_shades.own_lowest_rate    the lowest rate Sales may give; null = none set
-- The lowest rate comes from its own percentage of the SELLING rate, so it says nothing about the vendor price.
-- A trigger keeps a priced fabric's rate equal to what the rules give: nobody changes it by hand.
-- service_role keeps SELECT, for the nightly encrypted backup. No app route reads these tables.
--
-- ROLLBACK: drop the triggers fabric_catalogs_vendor_rate and fabric_shades_vendor_rate, the fabric_vendor_* functions
-- and tables, and the two lowest-rate columns. Rates already published stay.

do $dep$
begin
  if to_regprocedure('public.is_orders_owner()') is null or to_regclass('public.fabric_shades') is null then
    raise exception 'DEPENDENCY MISSING: is_orders_owner() and the Fabric Library must exist';
  end if;
end $dep$;

create table public.fabric_vendor_prices (
  id         uuid primary key default gen_random_uuid(),
  vendor     text not null check (char_length(vendor) between 1 and 80),
  item       text not null check (char_length(item) between 1 and 120),
  spec       text check (char_length(spec) <= 120),
  roll_rate  integer not null check (roll_rate between 1 and 1000000),
  cut_rate   integer not null check (cut_rate between 1 and 1000000),
  colours    integer check (colours >= 0),
  list_date  date not null,
  list_page  integer,
  unique (vendor, item)
);

create table public.fabric_vendor_links (
  price_id    uuid not null references public.fabric_vendor_prices(id) on delete cascade,
  catalog_id  uuid not null references public.fabric_catalogs(id) on delete cascade,
  shade_id    uuid references public.fabric_shades(id) on delete cascade
);
create unique index fabric_vendor_links_catalog on public.fabric_vendor_links (catalog_id) where shade_id is null;
create unique index fabric_vendor_links_shade on public.fabric_vendor_links (shade_id) where shade_id is not null;
create index fabric_vendor_links_price on public.fabric_vendor_links (price_id);

create table public.fabric_vendor_rules (
  id          boolean primary key default true check (id),
  add_pct     numeric(5,2) not null check (add_pct between 0 and 500),
  reduce_pct  numeric(5,2) not null check (reduce_pct between 0 and 90),
  round_to    integer not null check (round_to in (25, 50)),
  always_up   boolean not null,
  updated_at  timestamptz not null default now()
);

alter table public.fabric_vendor_prices enable row level security;
alter table public.fabric_vendor_links  enable row level security;
alter table public.fabric_vendor_rules  enable row level security;
revoke all on public.fabric_vendor_prices, public.fabric_vendor_links, public.fabric_vendor_rules
  from public, anon, authenticated, service_role;
grant select on public.fabric_vendor_prices, public.fabric_vendor_links, public.fabric_vendor_rules to service_role;

alter table public.fabric_catalogs add column lowest_rate     integer check (lowest_rate between 0 and 1000000);
alter table public.fabric_shades   add column own_lowest_rate integer check (own_lowest_rate between 0 and 1000000);

-- The selling and the lowest rate for a cut rate. Twin of vendorRates() in src/lib/inventory/vendorPrices.ts.
create or replace function public.fabric_vendor_rates(p_cut integer, p_add numeric, p_reduce numeric, p_round integer, p_up boolean,
                                                      out sell integer, out lowest integer)
language plpgsql immutable
set search_path = public, pg_temp
as $$
declare v numeric := p_cut * (1 + p_add / 100) / p_round;
begin
  sell := (case when p_up then ceil(v) else round(v) end * p_round)::integer;
  -- rounding down never sells below what BOE pays
  if sell < p_cut then sell := (ceil(p_cut::numeric / p_round) * p_round)::integer; end if;
  lowest := least(sell, (ceil(sell * (1 - p_reduce / 100) / 25) * 25)::integer);
end;
$$;
revoke all on function public.fabric_vendor_rates(integer, numeric, numeric, integer, boolean) from public, anon, authenticated;

create or replace function public.fabric_vendor_owner()
returns uuid
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
begin
  if not coalesce(public.is_orders_owner(), false) then
    raise exception 'FABRIC_FORBIDDEN: This page is not available' using errcode = '42501';
  end if;
  return auth.uid();
end;
$$;
revoke all on function public.fabric_vendor_owner() from public, anon, authenticated;

-- A priced fabric's rate is always what the rules give (every write door of the library runs through this).
create or replace function public.fabric_vendor_rate_guard()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_catalog uuid; v_shade uuid; v_rate integer; v_low integer; v_link_shade uuid; v_sell integer; v_lowest integer; v_found boolean;
begin
  if tg_table_name = 'fabric_catalogs' then
    if tg_op = 'UPDATE' and new.rate is not distinct from old.rate and new.lowest_rate is not distinct from old.lowest_rate then return new; end if;
    v_catalog := new.id; v_rate := new.rate; v_low := new.lowest_rate;
  else
    if tg_op = 'UPDATE' and new.own_rate is not distinct from old.own_rate and new.own_lowest_rate is not distinct from old.own_lowest_rate then return new; end if;
    v_catalog := new.catalog_id; v_shade := new.id; v_rate := new.own_rate; v_low := new.own_lowest_rate;
  end if;

  select l.shade_id, r.sell, r.lowest into v_link_shade, v_sell, v_lowest
    from public.fabric_vendor_links l
    join public.fabric_vendor_prices p on p.id = l.price_id
    cross join public.fabric_vendor_rules u
    cross join lateral public.fabric_vendor_rates(p.cut_rate, u.add_pct, u.reduce_pct, u.round_to, u.always_up) r
   where l.catalog_id = v_catalog and (l.shade_id is null or l.shade_id = v_shade)
   limit 1;
  v_found := found;
  -- A shade of a catalog priced as a whole takes the catalog's rate.
  if v_found and v_shade is not null and v_link_shade is null then v_sell := null; v_lowest := null; end if;
  if not v_found then v_sell := v_rate; v_lowest := null; end if;
  if v_rate is distinct from v_sell or v_low is distinct from v_lowest then
    raise exception 'FABRIC_INVALID: This rate comes from the owner''s price list and is changed only by the owner' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function public.fabric_vendor_rate_guard() from public, anon, authenticated;
create trigger fabric_catalogs_vendor_rate before insert or update on public.fabric_catalogs
  for each row execute function public.fabric_vendor_rate_guard();
create trigger fabric_shades_vendor_rate before insert or update on public.fabric_shades
  for each row execute function public.fabric_vendor_rate_guard();

-- Internal: write the selling and lowest rates of every priced fabric, and take the lowest rate off fabrics no longer
-- priced. The history gets the selling rates only, never the percentage.
create or replace function public.fabric_vendor_publish(p_uid uuid)
returns integer
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare v_n integer := 0; v_m integer;
begin
  update public.fabric_catalogs c set lowest_rate = null, updated_by = p_uid
   where c.lowest_rate is not null
     and not exists (select 1 from public.fabric_vendor_links l where l.catalog_id = c.id and l.shade_id is null);
  update public.fabric_shades s set own_lowest_rate = null, updated_by = p_uid
   where s.own_lowest_rate is not null
     and not exists (select 1 from public.fabric_vendor_links l where l.shade_id = s.id);

  -- shades of a catalog priced as a whole
  update public.fabric_shades s set own_rate = null, own_lowest_rate = null, updated_by = p_uid
   where (s.own_rate is not null or s.own_lowest_rate is not null)
     and exists (select 1 from public.fabric_vendor_links l, public.fabric_vendor_rules where l.catalog_id = s.catalog_id and l.shade_id is null);

  with want as (
    select l.catalog_id, r.sell, r.lowest, c.rate as was
      from public.fabric_vendor_links l
      join public.fabric_vendor_prices p on p.id = l.price_id
      join public.fabric_catalogs c on c.id = l.catalog_id and c.deleted_at is null
      cross join public.fabric_vendor_rules u
      cross join lateral public.fabric_vendor_rates(p.cut_rate, u.add_pct, u.reduce_pct, u.round_to, u.always_up) r
     where l.shade_id is null and (c.rate, c.lowest_rate) is distinct from (r.sell, r.lowest)
  ), ch as (
    update public.fabric_catalogs c set rate = w.sell, lowest_rate = w.lowest, updated_by = p_uid
      from want w where c.id = w.catalog_id returning c.id
  ), ev as (
    insert into public.fabric_events (catalog_id, kind, detail, actor)
    select w.catalog_id, 'rates_changed', jsonb_build_object('scope', 'catalog', 'mode', 'set', 'from', w.was, 'to', w.sell), p_uid
      from want w where w.was <> w.sell
  )
  select count(*) into v_n from ch;

  with want as (
    select s.id, s.catalog_id, s.code, r.sell, r.lowest, s.own_rate as was
      from public.fabric_vendor_links l
      join public.fabric_vendor_prices p on p.id = l.price_id
      join public.fabric_shades s on s.id = l.shade_id and s.deleted_at is null
      cross join public.fabric_vendor_rules u
      cross join lateral public.fabric_vendor_rates(p.cut_rate, u.add_pct, u.reduce_pct, u.round_to, u.always_up) r
     where (s.own_rate, s.own_lowest_rate) is distinct from (r.sell, r.lowest)
  ), ch as (
    update public.fabric_shades s set own_rate = w.sell, own_lowest_rate = w.lowest, updated_by = p_uid
      from want w where s.id = w.id returning s.id
  ), ev as (
    insert into public.fabric_events (catalog_id, kind, detail, actor)
    select w.catalog_id, 'rates_changed',
           jsonb_build_object('scope', 'shades', 'mode', 'set', 'value', w.sell, 'shades', count(*),
                              'codes', to_jsonb((array_agg(w.code order by w.code))[1:50])), p_uid
      from want w where w.was is distinct from w.sell group by w.catalog_id, w.sell
  )
  select count(*) into v_m from ch;
  return v_n + v_m;
end;
$$;
revoke all on function public.fabric_vendor_publish(uuid) from public, anon, authenticated;

-- ═══ The owner's doors ══════════════════════════════════════════════════════

create or replace function public.fabric_vendor_book()
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
begin
  perform public.fabric_vendor_owner();
  return jsonb_build_object(
    'rules', (select to_jsonb(u) - 'id' from public.fabric_vendor_rules u),
    'prices', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', p.id, 'vendor', p.vendor, 'item', p.item, 'spec', p.spec, 'roll_rate', p.roll_rate, 'cut_rate', p.cut_rate,
               'colours', p.colours, 'list_date', p.list_date,
               'links', coalesce((
                 select jsonb_agg(jsonb_build_object('catalog_id', x.catalog_id, 'catalog', x.name, 'codes', x.codes) order by x.name)
                   from (select l.catalog_id, c.name, jsonb_agg(s.code order by s.code) filter (where s.id is not null) as codes
                           from public.fabric_vendor_links l
                           join public.fabric_catalogs c on c.id = l.catalog_id and c.deleted_at is null
                           left join public.fabric_shades s on s.id = l.shade_id and s.deleted_at is null
                          where l.price_id = p.id and (l.shade_id is null or s.id is not null)
                          group by l.catalog_id, c.name) x), '[]'::jsonb)
             ) order by p.vendor, p.item)
        from public.fabric_vendor_prices p), '[]'::jsonb));
end;
$$;

create or replace function public.fabric_vendor_save_rules(p_add numeric, p_reduce numeric, p_round integer, p_up boolean)
returns integer
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare v_uid uuid := public.fabric_vendor_owner(); v_bad integer;
begin
  if p_add is null or p_add < 0 or p_add > 500 or p_reduce is null or p_reduce < 0 or p_reduce > 90
     or p_round is null or p_round not in (25, 50) or p_up is null then
    raise exception 'FABRIC_INVALID: Add 0 to 500 percent, reduce 0 to 90 percent, and round to 25 or 50' using errcode = '22023';
  end if;
  select count(*) into v_bad from public.fabric_vendor_prices p
    cross join lateral public.fabric_vendor_rates(p.cut_rate, round(p_add, 2), round(p_reduce, 2), p_round, p_up) r where r.lowest < p.cut_rate;
  if v_bad > 0 then
    raise exception 'FABRIC_INVALID: At the lowest price, % of the fabrics would sell for less than you pay. Add more, or let Sales reduce less', v_bad using errcode = '22023';
  end if;
  insert into public.fabric_vendor_rules (id, add_pct, reduce_pct, round_to, always_up)
  values (true, p_add, p_reduce, p_round, p_up)
  on conflict (id) do update set add_pct = excluded.add_pct, reduce_pct = excluded.reduce_pct,
    round_to = excluded.round_to, always_up = excluded.always_up, updated_at = now();
  return public.fabric_vendor_publish(v_uid);
end;
$$;

-- Say which fabric in the app is bought at this price. p_shade_ids null = the whole catalog. Replaces what was connected.
create or replace function public.fabric_vendor_connect(p_price_id uuid, p_catalog_id uuid, p_shade_ids uuid[])
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare v_uid uuid := public.fabric_vendor_owner();
begin
  perform 1 from public.fabric_catalogs where id = p_catalog_id and deleted_at is null for update;
  if not found or not exists (select 1 from public.fabric_vendor_prices where id = p_price_id) then
    raise exception 'FABRIC_NOT_FOUND: That fabric no longer exists' using errcode = 'P0002';
  end if;
  if p_shade_ids is null then
    delete from public.fabric_vendor_links where catalog_id = p_catalog_id;
    insert into public.fabric_vendor_links (price_id, catalog_id) values (p_price_id, p_catalog_id);
  else
    if cardinality(p_shade_ids) = 0 or (select count(*) from public.fabric_shades where id = any (p_shade_ids) and catalog_id = p_catalog_id and deleted_at is null)
         <> (select count(distinct x) from unnest(p_shade_ids) x) then
      raise exception 'FABRIC_INVALID: Pick shades of this catalog' using errcode = '22023';
    end if;
    delete from public.fabric_vendor_links where catalog_id = p_catalog_id and (shade_id is null or shade_id = any (p_shade_ids));
    insert into public.fabric_vendor_links (price_id, catalog_id, shade_id)
    select p_price_id, p_catalog_id, x from (select distinct unnest(p_shade_ids) x) d;
  end if;
  perform public.fabric_vendor_publish(v_uid);
end;
$$;

-- The rate already published stays; the lowest rate goes.
create or replace function public.fabric_vendor_disconnect(p_price_id uuid, p_catalog_id uuid)
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare v_uid uuid := public.fabric_vendor_owner();
begin
  delete from public.fabric_vendor_links where price_id = p_price_id and catalog_id = p_catalog_id;
  perform public.fabric_vendor_publish(v_uid);
end;
$$;

revoke all on function public.fabric_vendor_book() from public, anon;
revoke all on function public.fabric_vendor_save_rules(numeric, numeric, integer, boolean) from public, anon;
revoke all on function public.fabric_vendor_connect(uuid, uuid, uuid[]) from public, anon;
revoke all on function public.fabric_vendor_disconnect(uuid, uuid) from public, anon;
grant execute on function public.fabric_vendor_book() to authenticated;
grant execute on function public.fabric_vendor_save_rules(numeric, numeric, integer, boolean) to authenticated;
grant execute on function public.fabric_vendor_connect(uuid, uuid, uuid[]) to authenticated;
grant execute on function public.fabric_vendor_disconnect(uuid, uuid) to authenticated;

do $chk$
declare t text; r text; f text;
begin
  foreach t in array array['fabric_vendor_prices', 'fabric_vendor_links', 'fabric_vendor_rules'] loop
    foreach r in array array['anon', 'authenticated'] loop
      if has_table_privilege(r, 'public.' || t, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
         or has_any_column_privilege(r, 'public.' || t, 'SELECT, INSERT, UPDATE, REFERENCES') then
        raise exception 'ASSERT: % must hold nothing on %', r, t;
      end if;
    end loop;
    if not (select relrowsecurity from pg_class where oid = ('public.' || t)::regclass)
       or exists (select 1 from pg_policies where schemaname = 'public' and tablename = t) then
      raise exception 'ASSERT: % must have row security on and no policy', t;
    end if;
  end loop;
  foreach f in array array['fabric_vendor_rates(integer, numeric, numeric, integer, boolean)', 'fabric_vendor_owner()', 'fabric_vendor_publish(uuid)', 'fabric_vendor_rate_guard()'] loop
    if has_function_privilege('authenticated', 'public.' || f, 'EXECUTE') or has_function_privilege('anon', 'public.' || f, 'EXECUTE') then
      raise exception 'ASSERT: % is internal', f;
    end if;
  end loop;
  foreach f in array array['fabric_vendor_book()', 'fabric_vendor_save_rules(numeric, numeric, integer, boolean)', 'fabric_vendor_connect(uuid, uuid, uuid[])', 'fabric_vendor_disconnect(uuid, uuid)'] loop
    if has_function_privilege('anon', 'public.' || f, 'EXECUTE') then
      raise exception 'ASSERT: anon must not call %', f;
    end if;
  end loop;
end $chk$;
