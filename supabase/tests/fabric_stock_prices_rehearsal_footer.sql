-- Executed rehearsal of 20271078000000 inside begin ... rollback:
--   node scripts/dev/rehearse-migration.mjs supabase/migrations/20271078000000_fabric_stock_prices.sql supabase/tests/fabric_stock_prices_rehearsal_footer.sql <out.sql>
--   supabase db query --linked --file <out.sql>
-- Every price is made up. The last row must say REHEARSAL OK.
create temp table zz on commit drop as
select (select id from public.users where employee_code = 'TEST-001') as owner,
       (select u.id from public.users u where u.is_active and not coalesce(u.is_deleted, false) and u.role <> 'admin'
          and public.resolve_permission(u.id, 'quotations', 'view') and public.resolve_permission(u.id, 'quotations', 'use_quotations')
          and not public.resolve_permission(u.id, 'inventory', 'manage_fabrics') limit 1) as sales;
grant select on zz to authenticated;
do $$ begin
  if (select owner is null or sales is null from zz) then raise exception 'REHEARSAL: a test person is missing'; end if;
end $$;

select set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true) from zz;
set local role authenticated;
do $$ begin
  perform public.fabric_stock_set_price('O:ZZ1', 1000, 20);
  perform public.fabric_stock_set_price('O:ZZ1', 1200, null);
  if (select mrp || '/' || coalesce(discount_pct::text, 'none') from public.fabric_stock_prices where ref = 'O:ZZ1') is distinct from '1200/none' then
    raise exception 'owner: the price was not saved'; end if;
  begin
    perform public.fabric_stock_set_price('O:ZZ1', 100, 91);
    raise exception 'NOT REFUSED';
  exception when others then if sqlerrm not like '%FABRIC_INVALID%' then raise; end if; end;
end $$;
reset role;

select set_config('request.jwt.claims', json_build_object('sub', sales, 'role', 'authenticated')::text, true) from zz;
set local role authenticated;
do $$ begin
  if (select count(*) from public.fabric_stock_prices where ref = 'O:ZZ1') <> 1 then raise exception 'sales: cannot read the price'; end if;
  begin
    perform public.fabric_stock_set_price('O:ZZ1', 1, 90);
    raise exception 'NOT REFUSED';
  exception when others then if sqlerrm not like '%FABRIC_FORBIDDEN%' then raise; end if; end;
end $$;
reset role;

select set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true) from zz;
set local role authenticated;
do $$ begin
  perform public.fabric_stock_set_price('O:ZZ1', null, null);
  if exists (select 1 from public.fabric_stock_prices where ref = 'O:ZZ1') then raise exception 'owner: the price was not removed'; end if;
end $$;
reset role;
select 'REHEARSAL OK' as result;
