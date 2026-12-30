-- One fabric priced on its own (owner, 27 Dec 2026): its own percentage, or its own selling price, in place of the main
-- percentage of /inventory/vendor-prices; and, if wanted, its own limit on how far Sales may reduce.
-- PUBLIC REPOSITORY: no price and no percentage is in this file.
--
-- The three columns sit on the private table fabric_vendor_prices, so everything 20271075000000 proved about it holds.
-- All null = the main percentages. An own selling price is used exactly as typed; an own percentage is rounded like the rest.
--
-- ROLLBACK: put fabric_vendor_rate_guard, _publish, _book and _save_rules back from 20271075000000, drop
-- fabric_vendor_save_own and fabric_vendor_price_rates, then the three columns.

alter table public.fabric_vendor_prices
  add column own_add_pct    numeric(5,2) check (own_add_pct between 0 and 500),
  add column own_sell       integer      check (own_sell between 1 and 1000000),
  add column own_reduce_pct numeric(5,2) check (own_reduce_pct between 0 and 90),
  add constraint fabric_vendor_prices_one_own check (own_add_pct is null or own_sell is null);

-- Twin of priceRates() in src/lib/inventory/vendorPrices.ts.
create function public.fabric_vendor_price_rates(p public.fabric_vendor_prices, u public.fabric_vendor_rules, out sell integer, out lowest integer)
language plpgsql immutable
set search_path = public, pg_temp
as $$
declare v_reduce numeric := coalesce(p.own_reduce_pct, u.reduce_pct);
begin
  if p.own_sell is null then
    select r.sell, r.lowest into sell, lowest
      from public.fabric_vendor_rates(p.cut_rate, coalesce(p.own_add_pct, u.add_pct), v_reduce, u.round_to, u.always_up) r;
  else
    sell := p.own_sell;
    lowest := least(sell, (ceil(sell * (1 - v_reduce / 100) / 25) * 25)::integer);
  end if;
end;
$$;
revoke all on function public.fabric_vendor_price_rates(public.fabric_vendor_prices, public.fabric_vendor_rules) from public, anon, authenticated;

-- The guard, the publisher and the owner's list, unchanged but for where a rate comes from.
do $patch$
declare
  x record; v_def text; v_new text;
  c_was constant text := 'public.fabric_vendor_rates(p.cut_rate, u.add_pct, u.reduce_pct, u.round_to, u.always_up)';
begin
  for x in select * from (values
    ('public.fabric_vendor_rate_guard()', c_was, 'public.fabric_vendor_price_rates(p, u)'),
    ('public.fabric_vendor_publish(uuid)', c_was, 'public.fabric_vendor_price_rates(p, u)'),
    ('public.fabric_vendor_book()', '''list_date'', p.list_date,',
     '''list_date'', p.list_date, ''own_add_pct'', p.own_add_pct, ''own_sell'', p.own_sell, ''own_reduce_pct'', p.own_reduce_pct,')
  ) t(fn, was, now_) loop
    v_def := pg_get_functiondef(x.fn::regprocedure);
    v_new := replace(v_def, x.was, x.now_);
    if v_new = v_def then raise exception 'PATCH: % is not the version this migration expects', x.fn; end if;
    execute v_new;
  end loop;
end $patch$;

create or replace function public.fabric_vendor_save_rules(p_add numeric, p_reduce numeric, p_round integer, p_up boolean)
returns integer
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare v_uid uuid := public.fabric_vendor_owner(); v_bad integer; v_rules public.fabric_vendor_rules;
begin
  if p_add is null or p_add < 0 or p_add > 500 or p_reduce is null or p_reduce < 0 or p_reduce > 90
     or p_round is null or p_round not in (25, 50) or p_up is null then
    raise exception 'FABRIC_INVALID: Add 0 to 500 percent, reduce 0 to 90 percent, and round to 25 or 50' using errcode = '22023';
  end if;
  v_rules.id := true; v_rules.add_pct := p_add; v_rules.reduce_pct := p_reduce;
  v_rules.round_to := p_round; v_rules.always_up := p_up; v_rules.updated_at := now();
  select count(*) into v_bad from public.fabric_vendor_prices p
    cross join lateral public.fabric_vendor_price_rates(p, v_rules) r where r.lowest < p.cut_rate;
  if v_bad > 0 then
    raise exception 'FABRIC_INVALID: At the lowest price, % of the fabrics would sell for less than you pay. Add more, or let Sales reduce less', v_bad using errcode = '22023';
  end if;
  insert into public.fabric_vendor_rules select v_rules.*
  on conflict (id) do update set add_pct = excluded.add_pct, reduce_pct = excluded.reduce_pct,
    round_to = excluded.round_to, always_up = excluded.always_up, updated_at = now();
  return public.fabric_vendor_publish(v_uid);
end;
$$;

-- Price one fabric on its own: a percentage or a selling price, never both. All null = back to the main percentages.
create function public.fabric_vendor_save_own(p_price_id uuid, p_add numeric, p_sell integer, p_reduce numeric)
returns integer
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare v_uid uuid := public.fabric_vendor_owner(); v_bad boolean;
begin
  if (p_add is not null and p_sell is not null) or p_add < 0 or p_add > 500 or p_sell < 1 or p_sell > 1000000 or p_reduce < 0 or p_reduce > 90 then
    raise exception 'FABRIC_INVALID: Give a percentage of 0 to 500 or a selling price, and let Sales reduce 0 to 90 percent' using errcode = '22023';
  end if;
  if not exists (select 1 from public.fabric_vendor_rules) then
    raise exception 'FABRIC_INVALID: Save the main percentages first' using errcode = '22023';
  end if;
  update public.fabric_vendor_prices set own_add_pct = p_add, own_sell = p_sell, own_reduce_pct = p_reduce where id = p_price_id;
  if not found then raise exception 'FABRIC_NOT_FOUND: That fabric no longer exists' using errcode = 'P0002'; end if;
  select r.lowest < p.cut_rate into v_bad from public.fabric_vendor_prices p cross join public.fabric_vendor_rules u
    cross join lateral public.fabric_vendor_price_rates(p, u) r where p.id = p_price_id;
  if v_bad then
    raise exception 'FABRIC_INVALID: At the lowest price this fabric would sell for less than you pay. Raise the price, or let Sales reduce less' using errcode = '22023';
  end if;
  return public.fabric_vendor_publish(v_uid);
end;
$$;
revoke all on function public.fabric_vendor_save_own(uuid, numeric, integer, numeric) from public, anon;
grant execute on function public.fabric_vendor_save_own(uuid, numeric, integer, numeric) to authenticated;

do $chk$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if has_any_column_privilege(r, 'public.fabric_vendor_prices', 'SELECT, INSERT, UPDATE, REFERENCES')
       or has_function_privilege(r, 'public.fabric_vendor_price_rates(public.fabric_vendor_prices, public.fabric_vendor_rules)', 'EXECUTE')
       or has_function_privilege(r, 'public.fabric_vendor_publish(uuid)', 'EXECUTE') then
      raise exception 'ASSERT: % must not reach the vendor prices', r;
    end if;
  end loop;
  if has_function_privilege('anon', 'public.fabric_vendor_save_own(uuid, numeric, integer, numeric)', 'EXECUTE') then
    raise exception 'ASSERT: anon must not call fabric_vendor_save_own';
  end if;
end $chk$;
