-- Minop shadow mode, step 1: one row per real punch, de-duplicated.
--
-- The Minop device re-sends the same punch many times (production, 2026-10-25:
-- 196 stored punch records were 14 distinct punches). minop_webhook_deliveries
-- keeps every delivery verbatim and is left untouched. This table keeps each
-- punch ONCE, keyed by (device id, transaction id), and records every delivery
-- that carried it in minop_punch_sightings.
--
-- Nothing here writes attendance_records or payroll. Minop stays collection-only
-- (src/lib/minop/collectionMode.ts); this is derived, display-only data.
--
-- Employee mapping is NOT stored: it is resolved at read time from
-- users.minop_user_id (next migration), so fixing Employee Master corrects
-- history automatically.

create table public.minop_punches (
  id              uuid primary key default gen_random_uuid(),
  dvc_id          text not null,
  txn_id          text not null,
  minop_user_id   text not null,
  -- Exactly as the device sent it (no time zone).
  punch_local     timestamp not null,
  -- punch_local converted with the device offset (IST, +05:30) in application
  -- code, so a different offset is a one-line change there, not a migration.
  punch_at        timestamptz not null,
  mode            text,
  -- Earliest received_at of any delivery that carried this punch.
  first_seen_at   timestamptz not null,
  created_at      timestamptz not null default now(),
  constraint minop_punches_device_txn_key unique (dvc_id, txn_id),
  constraint minop_punches_user_not_blank check (btrim(minop_user_id) <> '')
);

create index minop_punches_punch_at_idx on public.minop_punches (punch_at);
create index minop_punches_user_punch_at_idx on public.minop_punches (minop_user_id, punch_at);

create table public.minop_punch_sightings (
  punch_id     uuid not null references public.minop_punches (id) on delete cascade,
  delivery_id  uuid not null references public.minop_webhook_deliveries (id) on delete cascade,
  primary key (punch_id, delivery_id)
);

create index minop_punch_sightings_delivery_idx on public.minop_punch_sightings (delivery_id);

alter table public.minop_punches enable row level security;
alter table public.minop_punch_sightings enable row level security;
-- No policies on purpose: only the service-role routes touch these tables.
revoke all on public.minop_punches from anon, authenticated;
revoke all on public.minop_punch_sightings from anon, authenticated;
grant all on public.minop_punches to service_role;
grant all on public.minop_punch_sightings to service_role;

-- Idempotent: recording the same delivery twice changes nothing, so the
-- one-off backfill can be re-run safely. p_punches is a JSON array of
-- {dvc_id, txn_id, minop_user_id, punch_local, punch_at, mode}. Returns how many
-- punches were new (not seen in any earlier delivery).
create or replace function public.minop_record_punches(p_delivery_id uuid, p_punches jsonb)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_received timestamptz;
  v_item     jsonb;
  v_punch_id uuid;
  v_inserted boolean;
  v_new      integer := 0;
begin
  select received_at into v_received
    from public.minop_webhook_deliveries where id = p_delivery_id;
  if v_received is null then
    raise exception 'minop delivery % not found', p_delivery_id;
  end if;

  for v_item in select * from jsonb_array_elements(coalesce(p_punches, '[]'::jsonb))
  loop
    insert into public.minop_punches
      (dvc_id, txn_id, minop_user_id, punch_local, punch_at, mode, first_seen_at)
    values (
      v_item->>'dvc_id', v_item->>'txn_id', v_item->>'minop_user_id',
      (v_item->>'punch_local')::timestamp, (v_item->>'punch_at')::timestamptz,
      v_item->>'mode', v_received
    )
    on conflict (dvc_id, txn_id)
    do update set first_seen_at = least(public.minop_punches.first_seen_at, excluded.first_seen_at)
    returning id, (xmax = 0) into v_punch_id, v_inserted;

    if v_inserted then v_new := v_new + 1; end if;

    insert into public.minop_punch_sightings (punch_id, delivery_id)
    values (v_punch_id, p_delivery_id)
    on conflict do nothing;
  end loop;

  return v_new;
end;
$$;

revoke all on function public.minop_record_punches(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.minop_record_punches(uuid, jsonb) to service_role;
