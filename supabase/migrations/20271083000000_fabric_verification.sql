-- Fabric Library verification (owner, 29 Dec 2026): a new catalog is a draft until the OWNER verifies it; shades added
-- to a verified catalog wait for the owner too; who added each catalog is shown, with "via Claude" where Claude did it.
-- Depends: is_orders_owner(), is_permanent_order_approver(uuid), the Fabric Library (20271019000000).
-- ROLLBACK: drop triggers fabric_catalogs_verify_guard, fabric_shades_verify_guard; drop functions
--   fabric_catalog_verify_guard(), fabric_shade_verify_guard(), fabric_verify_catalog(uuid), fabric_set_via_claude(uuid,boolean);
--   drop columns fabric_catalogs.verified_at, verified_by, via_claude and fabric_shades.needs_verify.

alter table public.fabric_catalogs
  add column verified_at timestamptz,
  add column verified_by uuid references public.users(id),
  add column via_claude  boolean not null default false;
alter table public.fabric_shades add column needs_verify boolean not null default false;

alter table public.fabric_events drop constraint fabric_events_kind_check;
alter table public.fabric_events add constraint fabric_events_kind_check check (kind in (
  'catalog_created', 'catalog_updated', 'catalog_removed', 'shades_added', 'shade_updated', 'shades_shown',
  'shades_hidden', 'shades_removed', 'rates_changed', 'catalog_verified'));

-- What is on file today (run before the guards exist). Under the owner's login, every catalog so far was loaded by
-- Claude; a catalog sales already see stays visible and counts as verified.
update public.fabric_catalogs set via_claude = true where public.is_permanent_order_approver(created_by);
update public.fabric_catalogs
   set verified_at = now(),
       verified_by = (select u.id from public.users u where public.is_permanent_order_approver(u.id) and u.is_active limit 1)
 where shown_to_sales;

create or replace function public.fabric_catalog_verify_guard()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    new.verified_at := null;
    new.verified_by := null;
    if new.shown_to_sales then
      raise exception 'FABRIC_INVALID: A new catalog stays hidden until the owner verifies it' using errcode = '22023';
    end if;
    return new;
  end if;
  if (new.verified_at, new.verified_by) is distinct from (old.verified_at, old.verified_by)
     and not coalesce(public.is_orders_owner(), false) then
    raise exception 'FABRIC_FORBIDDEN: Only the owner can verify a catalog' using errcode = '42501';
  end if;
  if new.shown_to_sales and not old.shown_to_sales and new.verified_at is null then
    raise exception 'FABRIC_INVALID: The owner has to verify this catalog before sales can see it' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function public.fabric_catalog_verify_guard() from public, anon, authenticated;
create trigger fabric_catalogs_verify_guard before insert or update on public.fabric_catalogs
  for each row execute function public.fabric_catalog_verify_guard();

create or replace function public.fabric_shade_verify_guard()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    new.needs_verify := exists (select 1 from public.fabric_catalogs c where c.id = new.catalog_id and c.verified_at is not null);
    if new.needs_verify then
      new.shown_to_sales := false;
    end if;
    return new;
  end if;
  if old.needs_verify and (new.shown_to_sales or not new.needs_verify) then
    if not coalesce(public.is_orders_owner(), false) then
      raise exception 'FABRIC_FORBIDDEN: Only the owner can verify new shades' using errcode = '42501';
    end if;
    new.needs_verify := false;
  end if;
  return new;
end;
$$;
revoke all on function public.fabric_shade_verify_guard() from public, anon, authenticated;
create trigger fabric_shades_verify_guard before insert or update on public.fabric_shades
  for each row execute function public.fabric_shade_verify_guard();

-- The owner's approval: a draft catalog becomes visible to sales; on a verified one, the waiting shades do.
create or replace function public.fabric_verify_catalog(p_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_cat public.fabric_catalogs;
  v_new integer;
begin
  if not coalesce(public.is_orders_owner(), false) then
    raise exception 'FABRIC_FORBIDDEN: Only the owner can verify a catalog' using errcode = '42501';
  end if;
  select * into v_cat from public.fabric_catalogs where id = p_id and deleted_at is null for update;
  if not found then
    raise exception 'FABRIC_NOT_FOUND: This catalog no longer exists' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.fabric_shades s where s.catalog_id = p_id and s.deleted_at is null) then
    raise exception 'FABRIC_INVALID: Add shades before verifying' using errcode = '22023';
  end if;
  if exists (select 1 from public.fabric_shades s where s.catalog_id = p_id and s.deleted_at is null
              and (s.shown_to_sales or s.needs_verify) and coalesce(s.own_rate, v_cat.rate) = 0) then
    raise exception 'FABRIC_INVALID: Give every fabric a rate before verifying' using errcode = '22023';
  end if;
  update public.fabric_shades set needs_verify = false, shown_to_sales = true, updated_by = v_uid
   where catalog_id = p_id and deleted_at is null and needs_verify;
  get diagnostics v_new = row_count;
  if v_cat.verified_at is null then
    update public.fabric_catalogs set verified_at = now(), verified_by = v_uid, shown_to_sales = true, updated_by = v_uid
     where id = p_id;
  end if;
  insert into public.fabric_events (catalog_id, kind, detail, actor)
  values (p_id, 'catalog_verified', jsonb_build_object('new_shades', v_new), v_uid);
end;
$$;
revoke all on function public.fabric_verify_catalog(uuid) from public, anon;
grant execute on function public.fabric_verify_catalog(uuid) to authenticated;

-- Claude works under the owner's login, so the app cannot tell: the owner (or Claude for them) marks it.
create or replace function public.fabric_set_via_claude(p_id uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not coalesce(public.is_orders_owner(), false) then
    raise exception 'FABRIC_FORBIDDEN: Only the owner can change this' using errcode = '42501';
  end if;
  update public.fabric_catalogs set via_claude = coalesce(p_on, false), updated_by = auth.uid() where id = p_id and deleted_at is null;
  if not found then
    raise exception 'FABRIC_NOT_FOUND: This catalog no longer exists' using errcode = 'P0002';
  end if;
end;
$$;
revoke all on function public.fabric_set_via_claude(uuid, boolean) from public, anon;
grant execute on function public.fabric_set_via_claude(uuid, boolean) to authenticated;
