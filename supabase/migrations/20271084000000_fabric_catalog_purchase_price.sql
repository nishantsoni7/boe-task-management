-- The owner types a purchase price on a catalog page (owner, 29 Dec 2026), for a catalog that is on no vendor price list.
-- It becomes one price-list line (vendor 'Typed by hand') connected to the whole catalog, so everything
-- 20271075000000 and 20271076000000 proved about privacy and the rate guard holds. The selling price is used as typed.
-- PUBLIC REPOSITORY: no price and no percentage is in this file.
--
-- ROLLBACK: drop function public.fabric_vendor_save_catalog_price(uuid, integer, integer). Lines already typed stay.

create function public.fabric_vendor_save_catalog_price(p_catalog_id uuid, p_cost integer, p_sell integer)
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare v_uid uuid := public.fabric_vendor_owner(); v_name text; v_item text; v_id uuid; v_bad boolean;
begin
  if p_cost is null or p_cost < 1 or p_cost > 1000000 or p_sell is null or p_sell < 1 or p_sell > 1000000 then
    raise exception 'FABRIC_INVALID: Give the purchase price and the selling price in whole rupees' using errcode = '22023';
  end if;
  if not exists (select 1 from public.fabric_vendor_rules) then
    raise exception 'FABRIC_INVALID: Save the main percentages on Fabric Pricing first' using errcode = '22023';
  end if;
  select c.name into v_name from public.fabric_catalogs c where c.id = p_catalog_id and c.deleted_at is null for update;
  if not found then raise exception 'FABRIC_NOT_FOUND: That catalog no longer exists' using errcode = 'P0002'; end if;

  select p.id into v_id from public.fabric_vendor_links l join public.fabric_vendor_prices p on p.id = l.price_id
   where l.catalog_id = p_catalog_id and l.shade_id is null and p.vendor = 'Typed by hand';
  if v_id is not null then
    update public.fabric_vendor_prices
       set roll_rate = p_cost, cut_rate = p_cost, own_sell = p_sell, own_add_pct = null, list_date = current_date
     where id = v_id;
  else
    if exists (select 1 from public.fabric_vendor_links where catalog_id = p_catalog_id) then
      raise exception 'FABRIC_INVALID: This catalog is already priced from a vendor list' using errcode = '22023';
    end if;
    -- connecting a whole catalog would clear them
    if exists (select 1 from public.fabric_shades where catalog_id = p_catalog_id and deleted_at is null and own_rate is not null) then
      raise exception 'FABRIC_INVALID: Some shades have their own price. Put them back to the catalog price first' using errcode = '22023';
    end if;
    v_item := left(v_name, 120);
    if exists (select 1 from public.fabric_vendor_prices p join public.fabric_vendor_links l on l.price_id = p.id
                where p.vendor = 'Typed by hand' and p.item = v_item and l.catalog_id <> p_catalog_id) then
      v_item := left(v_name, 108) || ' · ' || left(p_catalog_id::text, 8);
    end if;
    insert into public.fabric_vendor_prices (vendor, item, roll_rate, cut_rate, list_date, own_sell)
    values ('Typed by hand', v_item, p_cost, p_cost, current_date, p_sell)
    on conflict (vendor, item) do update set roll_rate = excluded.roll_rate, cut_rate = excluded.cut_rate,
      list_date = excluded.list_date, own_sell = excluded.own_sell, own_add_pct = null
    returning id into v_id;
    insert into public.fabric_vendor_links (price_id, catalog_id) values (v_id, p_catalog_id);
  end if;

  select r.lowest < p.cut_rate into v_bad from public.fabric_vendor_prices p cross join public.fabric_vendor_rules u
    cross join lateral public.fabric_vendor_price_rates(p, u) r where p.id = v_id;
  if v_bad then
    raise exception 'FABRIC_INVALID: At the lowest price this fabric would sell for less than you pay. Raise the selling price' using errcode = '22023';
  end if;
  perform public.fabric_vendor_publish(v_uid);
end;
$$;
revoke all on function public.fabric_vendor_save_catalog_price(uuid, integer, integer) from public, anon;
grant execute on function public.fabric_vendor_save_catalog_price(uuid, integer, integer) to authenticated;

do $chk$
begin
  if has_function_privilege('anon', 'public.fabric_vendor_save_catalog_price(uuid, integer, integer)', 'EXECUTE') then
    raise exception 'ASSERT: anon must not call fabric_vendor_save_catalog_price';
  end if;
end $chk$;
