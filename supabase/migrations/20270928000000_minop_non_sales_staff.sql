-- Names for the Machine IDs of people who are NOT BOE One employees: the
-- factory and operations staff who punch on the same Minop machine.
--
-- They are deliberately not rows in public.users. A users row is an account:
-- it enters payroll, late marks, task pickers and the scoreboard. These people
-- are only looked up, when the owner asks to see them.
--
-- A register of names, nothing more. It never writes attendance_records or
-- payroll. Who a punch belongs to is still resolved at read time: a Machine ID
-- set on a BOE One employee (users.minop_user_id) wins over a row here.
--
-- No rows are loaded by this file: the repository is public and the list is
-- people's names. The owner's staff sheet is loaded straight into production.

create table public.minop_non_sales_staff (
  -- Exactly as the machine sends it ("102", never "0102").
  minop_user_id   text primary key,
  full_name       text not null,
  -- As the staff sheet words it: COMPANY STAFF, MANUFACTURING, HELPERS, LADIES.
  staff_type      text,
  department      text,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  constraint minop_non_sales_staff_id_not_blank check (btrim(minop_user_id) <> ''),
  constraint minop_non_sales_staff_name_not_blank check (btrim(full_name) <> '')
);

alter table public.minop_non_sales_staff enable row level security;
-- No policies on purpose: only the admin-gated service-role routes read it.
revoke all on public.minop_non_sales_staff from anon, authenticated;
grant all on public.minop_non_sales_staff to service_role;

do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'public.minop_non_sales_staff'::regclass) then
    raise exception 'minop_non_sales_staff: row level security is not on';
  end if;
  if has_table_privilege('anon', 'public.minop_non_sales_staff', 'select')
     or has_table_privilege('authenticated', 'public.minop_non_sales_staff', 'select') then
    raise exception 'minop_non_sales_staff: a browser role can read it';
  end if;
end $$;
