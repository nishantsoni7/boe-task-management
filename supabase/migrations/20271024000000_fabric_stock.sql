-- Fabric Stock, piece 1 (owner, 16 Dec 2026): the stock fabrics from Nitish's Base44 ERP, copied into BOE One once a
-- night (and on a manager's "Sync now"), so Inventory can list them with photo, code, colour, rate and quantity.
-- Piece 2 (the quotation picker and holds) comes later and adds its own table.
--
-- WHO DOES WHAT
--   inventory.view / quotations entry   READ the stock fabrics and the sync log.
--   inventory.manage_fabrics            press Sync now (checked by the route, through fabric_can_manage()).
--   The sync itself writes with the service role, server side only. Clients write nothing here.
--
-- THE ERP STAYS THE SOURCE: BOE One never writes to Base44 (owner, 16 Dec). A fabric that disappears from the ERP is
-- kept, marked in_erp = false, so a later quotation that used it still finds its row.
--
-- raw keeps the whole ERP record, so a change to which ERP field means what needs no new pull.
--
-- ROLLBACK: drop table public.fabric_stock_syncs, public.fabric_stock_items.

do $dep$
begin
  if to_regprocedure('public.module_entry_open(text)') is null
     or to_regprocedure('public.fabric_can_manage()') is null
     or to_regprocedure('public.set_updated_at()') is null
     or to_regclass('public.users') is null then
    raise exception 'DEPENDENCY MISSING: module_entry_open, fabric_can_manage, set_updated_at and users must exist';
  end if;
end $dep$;

create table public.fabric_stock_items (
  id             uuid primary key default gen_random_uuid(),
  erp_id         text not null unique check (char_length(erp_id) between 1 and 200),
  code           text,
  name           text,
  colour         text,
  photo_url      text check (photo_url is null or photo_url ~ '^https://'),
  rate           numeric(12, 2) check (rate is null or rate >= 0),
  quantity       numeric(14, 2),
  unit           text,
  raw            jsonb not null,
  raw_hash       text not null,
  in_erp         boolean not null default true,
  erp_updated_at timestamptz,
  first_seen_at  timestamptz not null default now(),
  last_seen_at   timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index fabric_stock_items_code_idx on public.fabric_stock_items (lower(code));
create trigger fabric_stock_items_updated_at before update on public.fabric_stock_items
  for each row execute function public.set_updated_at();

comment on table public.fabric_stock_items is
  'Stock fabrics copied from the Base44 ERP by /api/inventory/fabric-stock/sync. One row per ERP record (erp_id). Written only by the service role.';

create table public.fabric_stock_syncs (
  id          uuid primary key default gen_random_uuid(),
  trigger     text not null check (trigger in ('nightly', 'manual')),
  started_by  uuid references public.users(id) on delete set null,
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  status      text not null default 'running' check (status in ('running', 'ok', 'failed')),
  seen        integer not null default 0,
  added       integer not null default 0,
  changed     integer not null default 0,
  gone        integer not null default 0,
  error       text check (error is null or char_length(error) <= 500)
);
create index fabric_stock_syncs_started_idx on public.fabric_stock_syncs (started_at desc);

comment on table public.fabric_stock_syncs is
  'One row per pull from the Base44 ERP: when, who, how many records were seen, added, changed and gone, and any error.';

alter table public.fabric_stock_items enable row level security;
alter table public.fabric_stock_syncs enable row level security;
alter table public.fabric_stock_items force row level security;
alter table public.fabric_stock_syncs force row level security;

revoke all on public.fabric_stock_items, public.fabric_stock_syncs from anon, authenticated, public;
grant select on public.fabric_stock_items, public.fabric_stock_syncs to authenticated;

create policy fabric_stock_items_select on public.fabric_stock_items
  for select to authenticated
  using (public.module_entry_open('inventory') or public.module_entry_open('quotations'));

create policy fabric_stock_syncs_select on public.fabric_stock_syncs
  for select to authenticated
  using (public.module_entry_open('inventory'));

do $chk$
begin
  if has_table_privilege('authenticated', 'public.fabric_stock_items', 'INSERT')
     or has_table_privilege('authenticated', 'public.fabric_stock_items', 'UPDATE')
     or has_table_privilege('authenticated', 'public.fabric_stock_syncs', 'INSERT')
     or has_table_privilege('anon', 'public.fabric_stock_items', 'SELECT') then
    raise exception 'ASSERT: clients must only read the fabric stock tables';
  end if;
  if exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
              where n.nspname = 'public' and c.relname in ('fabric_stock_items', 'fabric_stock_syncs')
                and not (c.relrowsecurity and c.relforcerowsecurity)) then
    raise exception 'ASSERT: row security must be on and forced for the fabric stock tables';
  end if;
end $chk$;
