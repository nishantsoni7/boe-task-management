-- Fabric Stock (owner, 27 Dec 2026): the MRP of a stock fabric and the discount BOE may give on it. For staff only:
-- nothing that a client sees (quotations, lists, PDFs) reads this table.
--
-- One row per fabric, keyed by the same ref a quotation keeps ("R:SULA / 114", "O:1061"), so the nightly ERP sync,
-- which rewrites fabric_stock_items, never touches it.
--
--   inventory / quotations entry   read
--   inventory.manage_fabrics       write, through fabric_stock_set_price() only
--
-- ROLLBACK: drop function public.fabric_stock_set_price(text, integer, numeric); drop table public.fabric_stock_prices.

do $dep$
begin
  if to_regprocedure('public.fabric_manager()') is null or to_regprocedure('public.module_entry_open(text)') is null then
    raise exception 'DEPENDENCY MISSING: fabric_manager() and module_entry_open() must exist';
  end if;
end $dep$;

create table public.fabric_stock_prices (
  ref          text primary key check (char_length(ref) between 3 and 80),
  mrp          integer not null check (mrp between 1 and 1000000),
  discount_pct numeric(5,2) check (discount_pct between 0 and 90),
  updated_by   uuid references public.users(id) on delete set null,
  updated_at   timestamptz not null default now()
);

alter table public.fabric_stock_prices enable row level security;
alter table public.fabric_stock_prices force row level security;
revoke all on public.fabric_stock_prices from anon, authenticated, public;
grant select on public.fabric_stock_prices to authenticated, service_role;

create policy fabric_stock_prices_select on public.fabric_stock_prices
  for select to authenticated
  using (public.module_entry_open('inventory') or public.module_entry_open('quotations'));

-- p_mrp null removes the price.
create function public.fabric_stock_set_price(p_ref text, p_mrp integer, p_discount numeric)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public.fabric_manager();
begin
  if p_mrp is null then
    delete from public.fabric_stock_prices where ref = p_ref;
    return;
  end if;
  if coalesce(char_length(p_ref), 0) not between 3 and 80 or p_mrp not between 1 and 1000000
     or p_discount not between 0 and 90 then
    raise exception 'FABRIC_INVALID: Give an MRP in whole rupees and a discount from 0 to 90 percent' using errcode = '22023';
  end if;
  insert into public.fabric_stock_prices (ref, mrp, discount_pct, updated_by)
  values (p_ref, p_mrp, p_discount, v_uid)
  on conflict (ref) do update
    set mrp = excluded.mrp, discount_pct = excluded.discount_pct, updated_by = excluded.updated_by, updated_at = now();
end;
$$;
revoke all on function public.fabric_stock_set_price(text, integer, numeric) from public, anon;
grant execute on function public.fabric_stock_set_price(text, integer, numeric) to authenticated;

do $chk$
begin
  if has_table_privilege('authenticated', 'public.fabric_stock_prices', 'INSERT')
     or has_table_privilege('authenticated', 'public.fabric_stock_prices', 'UPDATE')
     or has_table_privilege('authenticated', 'public.fabric_stock_prices', 'DELETE')
     or has_table_privilege('anon', 'public.fabric_stock_prices', 'SELECT')
     or has_function_privilege('anon', 'public.fabric_stock_set_price(text, integer, numeric)', 'EXECUTE') then
    raise exception 'ASSERT: stock fabric prices are read-only to clients and closed to signed-out visitors';
  end if;
end $chk$;
