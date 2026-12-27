-- Executed rehearsal of the latest vendor price migration, 20271076000000 (on top of 20271075000000), inside begin ... rollback:
--   node scripts/dev/rehearse-migration.mjs supabase/migrations/20271076000000_fabric_vendor_own_pricing.sql supabase/tests/fabric_vendor_prices_rehearsal_footer.sql <out.sql>
--   supabase db query --linked --file <out.sql>
-- Every price and percentage is made up. The last row must say REHEARSAL OK.
create temp table zz on commit drop as
select (select id from public.users where employee_code = 'TEST-001') as owner,
       (select u.id from public.users u where u.is_active and not coalesce(u.is_deleted, false) and u.role <> 'admin'
          and public.resolve_permission(u.id, 'inventory', 'view') and public.resolve_permission(u.id, 'inventory', 'use_fabric_library')
          and public.resolve_permission(u.id, 'inventory', 'manage_fabrics') limit 1) as manager,
       (select u.id from public.users u where u.is_active and not coalesce(u.is_deleted, false) and u.role <> 'admin'
          and public.resolve_permission(u.id, 'quotations', 'view') and public.resolve_permission(u.id, 'quotations', 'use_quotations')
          and not public.resolve_permission(u.id, 'inventory', 'manage_fabrics') limit 1) as sales,
       gen_random_uuid() as p1, gen_random_uuid() as p2, gen_random_uuid() as c1, gen_random_uuid() as c2,
       gen_random_uuid() as s1, gen_random_uuid() as s2, gen_random_uuid() as s3;
grant select on zz to authenticated, anon;

create function public.zz_expect(p_sql text, p_want text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'NOT REFUSED: %', p_sql;
exception when others then
  if sqlerrm like 'NOT REFUSED%' or sqlerrm not like '%' || p_want || '%' then raise exception 'wanted "%" from % but got: %', p_want, p_sql, sqlerrm; end if;
end $$;
create function public.zz_is(p_got text, p_want text, p_what text) returns void language plpgsql as $$
begin if p_got is distinct from p_want then raise exception '%: got %, wanted %', p_what, p_got, p_want; end if; end $$;
grant execute on function public.zz_expect(text, text), public.zz_is(text, text, text) to authenticated, anon;

do $$ begin
  if (select owner is null or manager is null or sales is null from zz) then raise exception 'REHEARSAL: a test person is missing'; end if;
end $$;
-- start as on the first day, before any percentage was saved (undone by the rollback)
delete from public.fabric_vendor_rules;
insert into public.fabric_vendor_prices (id, vendor, item, roll_rate, cut_rate, list_date)
select p1, 'ZZ Vendor', 'ZZ ONE', 900, 1000, date '2026-01-01' from zz union all select p2, 'ZZ Vendor', 'ZZ TWO', 2000, 2010, date '2026-01-01' from zz;
insert into public.fabric_catalogs (id, name, rate, shown_to_sales, created_by, updated_by)
select c1, 'ZZ whole', 650, true, owner, owner from zz union all select c2, 'ZZ mixed', 0, true, owner, owner from zz;
insert into public.fabric_shades (id, catalog_id, code, photo_path, created_by, updated_by)
select x.s, x.c, x.k, gen_random_uuid() || '/' || gen_random_uuid() || '.jpg', owner, owner from zz, lateral (values (s1, c1, '01'), (s2, c2, '01'), (s3, c2, '02')) x(s, c, k);

-- ── The owner ──
select set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true) from zz;
set local role authenticated;
do $$
declare z zz%rowtype;
begin
  select * into z from zz;
  perform public.fabric_vendor_connect(z.p1, z.c1, null);
  perform public.zz_is((select rate::text from public.fabric_catalogs where id = z.c1), '650', 'no rules yet: the rate stays');
  perform public.fabric_vendor_save_rules(20, 5, 50, false);
  perform public.zz_is((select rate || '/' || lowest_rate from public.fabric_catalogs where id = z.c1), '1200/1150', 'whole catalog');
  perform public.fabric_vendor_connect(z.p2, z.c2, array[z.s2]);
  perform public.zz_is((select own_rate || '/' || own_lowest_rate from public.fabric_shades where id = z.s2), '2400/2300', 'one shade');
  perform public.zz_is((select coalesce(own_rate::text, 'none') from public.fabric_shades where id = z.s3), 'none', 'an unconnected shade');
  perform public.zz_is((select rate::text from public.fabric_catalogs where id = z.c2), '0', 'the mixed catalog');
  perform public.zz_expect('select public.fabric_vendor_save_rules(5, 50, 50, false)', 'for less than you pay');
  perform public.zz_expect('select public.fabric_vendor_save_rules(5, 5, 10, false)', 'round to 25 or 50');
  perform public.zz_is((select (public.fabric_vendor_book() -> 'rules' ->> 'add_pct')), '20.00', 'the refused save changed nothing');
  perform public.zz_expect(format('select public.fabric_set_rates(%L, null, ''set'', 5)', z.c1), 'changed only by the owner');
  perform public.fabric_vendor_save_rules(20, 5, 25, true);
  perform public.zz_is((select own_rate || '/' || own_lowest_rate from public.fabric_shades where id = z.s2), '2425/2325', 'new rounding');
  -- one fabric on its own
  perform public.fabric_vendor_save_own(z.p1, 42, null, null);
  perform public.zz_is((select rate || '/' || lowest_rate from public.fabric_catalogs where id = z.c1), '1425/1375', 'own percentage');
  perform public.zz_is((select own_rate || '/' || own_lowest_rate from public.fabric_shades where id = z.s2), '2425/2325', 'the other fabric is untouched');
  perform public.fabric_vendor_save_own(z.p1, null, 1333, 0);
  perform public.fabric_vendor_save_rules(30, 5, 50, false);
  perform public.zz_is((select rate || '/' || lowest_rate from public.fabric_catalogs where id = z.c1), '1333/1333', 'own price survives new main percentages');
  perform public.zz_is((select x ->> 'own_sell' from jsonb_array_elements(public.fabric_vendor_book() -> 'prices') x where x ->> 'id' = z.p1::text), '1333', 'the list carries it');
  perform public.zz_expect(format('select public.fabric_vendor_save_own(%L, 10, 1200, null)', z.p1), 'a percentage of 0 to 500 or a selling price');
  perform public.zz_expect(format('select public.fabric_vendor_save_own(%L, null, 990, 0)', z.p1), 'less than you pay');
  perform public.zz_expect(format('select public.fabric_vendor_save_own(%L, null, 1050, 20)', z.p1), 'less than you pay');
  perform public.zz_expect(format('select public.fabric_vendor_save_own(%L, null, null, null)', z.c1), 'no longer exists');
  perform public.zz_expect(format('select public.fabric_set_rates(%L, null, ''set'', 5)', z.c1), 'changed only by the owner');
  perform public.fabric_vendor_save_own(z.p1, null, null, null);
  perform public.fabric_vendor_save_rules(20, 5, 50, false);
  perform public.zz_is((select rate || '/' || lowest_rate from public.fabric_catalogs where id = z.c1), '1200/1150', 'back to the main percentages');
  -- the tables stay closed even to the owner
  perform public.zz_expect('select * from public.fabric_vendor_prices', 'permission denied');
end $$;
reset role;

-- ── A fabric manager and a salesperson ──
do $$
declare z zz%rowtype; who uuid; label text; t text;
begin
  select * into z from zz;
  for who, label in select x.u, x.l from (values (z.manager, 'manager'), (z.sales, 'sales')) x(u, l) loop
    perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
    set local role authenticated;
    foreach t in array array['fabric_vendor_prices', 'fabric_vendor_links', 'fabric_vendor_rules'] loop
      perform public.zz_expect('select * from public.' || t, 'permission denied');
      perform public.zz_expect('delete from public.' || t, 'permission denied');
    end loop;
    perform public.zz_expect('select public.fabric_vendor_book()', 'FABRIC_FORBIDDEN');
    perform public.zz_expect('select public.fabric_vendor_save_rules(1, 1, 50, true)', 'FABRIC_FORBIDDEN');
    perform public.zz_expect(format('select public.fabric_vendor_connect(%L, %L, null)', z.p1, z.c2), 'FABRIC_FORBIDDEN');
    perform public.zz_expect(format('select public.fabric_vendor_disconnect(%L, %L)', z.p1, z.c1), 'FABRIC_FORBIDDEN');
    perform public.zz_expect('select public.fabric_vendor_rates(1000, 1, 1, 50, true)', 'permission denied');
    perform public.zz_expect('select public.fabric_vendor_publish(null)', 'permission denied');
    perform public.zz_expect(format('select public.fabric_vendor_save_own(%L, 1, null, null)', z.p1), 'FABRIC_FORBIDDEN');
    perform public.zz_expect('select public.fabric_vendor_owner()', 'permission denied');
    perform public.zz_is((select rate || '/' || lowest_rate from public.fabric_catalogs where id = z.c1), '1200/1150', label || ' reads the selling and lowest rate');
    reset role;
  end loop;

  perform set_config('request.jwt.claims', json_build_object('sub', z.manager, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.zz_expect(format('select public.fabric_set_rates(%L, null, ''percent'', 10)', z.c1), 'changed only by the owner');
  perform public.zz_expect(format('select public.fabric_set_rates(%L, array[%L]::uuid[], ''set'', 700)', z.c1, z.s1), 'changed only by the owner');
  perform public.zz_expect(format('select public.fabric_set_rates(%L, array[%L]::uuid[], ''clear'', null)', z.c2, z.s2), 'changed only by the owner');
  perform public.zz_is(coalesce((select string_agg(detail::text, ' ') from public.fabric_events where catalog_id in (z.c1, z.c2) and detail::text ~ '(1000|2010|add_pct|reduce|own_)'), 'clean'), 'clean', 'the history managers read');
  -- what a manager may still do
  perform public.fabric_save_catalog(z.c1, '{"name":"ZZ whole 2","use_for":"indoor","rate":1200,"shown_to_sales":true}');
  perform public.fabric_change_shades(z.c1, array[z.s1], 'hide');
  perform public.fabric_set_rates(z.c2, array[z.s3], 'set', 800);
  perform public.zz_is((select own_rate::text from public.fabric_shades where id = z.s3), '800', 'an unconnected shade is still theirs');
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', z.owner, 'role', 'authenticated')::text, true);
  perform public.fabric_vendor_disconnect(z.p1, z.c1);
  perform public.zz_is((select rate || '/' || coalesce(lowest_rate::text, 'none') from public.fabric_catalogs where id = z.c1), '1200/none', 'disconnected');
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  set local role anon;
  perform public.zz_expect('select public.fabric_vendor_book()', 'permission denied');
  perform public.zz_expect(format('select public.fabric_vendor_save_own(%L, 1, null, null)', z.p1), 'permission denied');
  perform public.zz_expect('select * from public.fabric_vendor_prices', 'permission denied');
  perform public.zz_expect('select lowest_rate from public.fabric_catalogs', 'permission denied');
  reset role;
end $$;
select 'REHEARSAL OK' as result;
