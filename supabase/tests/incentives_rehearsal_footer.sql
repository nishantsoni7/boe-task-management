-- Rehearsal checks for Sales Incentives piece 2 (20270831000000 + 20270831000100).
--
-- HOW TO USE (everything is rolled back; nothing remains):
--   1. cat the two migrations into one file, then
--        node scripts/dev/rehearse-migration.mjs <both-migrations.sql> supabase/tests/incentives_rehearsal_footer.sql <out.sql>
--   2. supabase db query --linked --file <out.sql>      (Windows path, MSYS_NO_PATHCONV=1)
-- The last row printed must be REHEARSAL OK.
--
-- It runs against the real schema and real data, so it picks its own fixture: the newest Order that has a
-- salesperson and a date, and three other active people (plus a spare administrator when there is one). It grants
-- them incentive permissions INSIDE the transaction, drives every door as each of them, and checks both what is
-- allowed and what must be refused. Fixture people may own other Orders in the same month, so every "sees only"
-- check is phrased as "sees nothing that is not theirs", never as a row count.

create function public.zz_expect(p_sql text, p_prefix text)
returns void
language plpgsql
as $$
begin
  execute p_sql;
  raise exception 'REHEARSAL: expected a refusal starting "%" but it succeeded: %', p_prefix, p_sql;
exception when others then
  if sqlerrm like 'REHEARSAL:%' then raise; end if;
  if sqlerrm not like p_prefix || '%' then
    raise exception 'REHEARSAL: wanted a refusal starting "%", got "%" for %', p_prefix, sqlerrm, p_sql;
  end if;
end;
$$;
grant execute on function public.zz_expect(text, text) to anon, authenticated;

create temp table zz_ctx (
  order_id uuid, a uuid, b uuid, c uuid, d uuid, e uuid, month text,
  exp_first date, exp_source text, exp_product_paise bigint
);
grant select on zz_ctx to anon, authenticated;
create temp table zz_notes (note text);
grant select, insert on zz_notes to anon, authenticated;

-- ── Block 0: fixture, independent expectations, grants (as the database owner) ───────────────────────
do $t$
declare
  v_order uuid; v_a uuid; v_month text; v_first date; v_conf date; v_prod numeric;
  v_others uuid[]; v_admin uuid;
begin
  select o.id, o.assigned_to
    into v_order, v_a
    from public.orders o
    join public.users u on u.id = o.assigned_to and u.is_active and coalesce(u.is_deleted, false) = false
   where o.status <> 'cancelled' and coalesce(o.is_test_data, false) = false
     and (o.confirm_date is not null or exists (select 1 from public.finance_payment_allocations a2 where a2.order_id = o.id))
   order by o.created_at desc
   limit 1;
  if v_order is null then raise exception 'REHEARSAL: no Order with a salesperson and a date to use as a fixture'; end if;

  -- the INDEPENDENT first advance: written out again here with the literal statuses, not the helper
  select min(f.payment_date) into v_first
    from public.finance_payment_allocations a
    join public.finance_payment_requests f on f.id = a.payment_request_id
   where a.order_id = v_order and a.status = 'active'
     and f.status in ('approved_unlinked', 'approved_linked') and coalesce(f.is_test_data, false) = false;
  select o.confirm_date into v_conf from public.orders o where o.id = v_order;
  v_month := to_char(coalesce(v_first, v_conf), 'YYYY-MM');
  if v_month is null then raise exception 'REHEARSAL: the fixture Order has no month'; end if;

  -- the INDEPENDENT product value: the Orders list rule, written again with a tolerance instead of rounding
  select case when s.subtotal_after_discount is not null and s.subtotal_after_discount >= 0
                and s.grand_total is not null and o.total_value is not null
                and abs(s.grand_total - o.total_value) < 0.005
              then s.subtotal_after_discount else o.total_product_value end
    into v_prod
    from public.orders o left join public.order_submissions s on s.id = o.source_order_submission_id
   where o.id = v_order;

  -- ORDINARY staff for the three test roles (newest accounts first), so that an administrator is left over for the
  -- check that matters most: an administrator without a grant is refused.
  v_others := array(select u.id from public.users u
                     where u.is_active and coalesce(u.is_deleted, false) = false and u.id <> v_a
                       and u.role is distinct from 'admin'
                     order by u.created_at desc limit 3);
  if cardinality(v_others) < 3 then raise exception 'REHEARSAL: need three other active people who are not administrators'; end if;
  select u.id into v_admin from public.users u
   where u.role = 'admin' and u.is_active and coalesce(u.is_deleted, false) = false
     and u.id <> v_a and u.id <> all (v_others)
   order by u.created_at limit 1;

  insert into zz_ctx values (v_order, v_a, v_others[1], v_others[2], v_others[3], v_admin, v_month,
    v_first, case when v_first is not null then 'payment' else 'confirm_date' end,
    case when v_prod is null then null else round(v_prod * 100)::bigint end);

  -- grants, inside the transaction only: a = salesperson, b = senior, c = approver, d = may only look
  insert into public.employee_permission_overrides (user_id, module_id, action_id, allowed, granted_by, granted_at)
  select g.u, pm.id, pa.id, true, g.u, now()
    from (values (v_a, 'view'), (v_a, 'edit'),
                 (v_others[1], 'view'),
                 (v_others[2], 'view'), (v_others[2], 'edit'), (v_others[2], 'view_all'), (v_others[2], 'manage'),
                 (v_others[2], 'approve_incentives'),
                 (v_others[3], 'view')) as g(u, act)
    join public.permission_actions pa on pa.action_key = g.act
   cross join (select id from public.permission_modules where module_key = 'incentives') pm;
end $t$;

-- ── Block 1: the reader against the real Order, and every commission shape (claims = the approver) ───
do $t$
declare
  c zz_ctx%rowtype; r record; v_sub uuid; v_ok boolean; v_fig numeric; v_expected bigint; v_figure text;
  n_cases int := 0;
begin
  select * into c from zz_ctx;
  perform set_config('request.jwt.claims', json_build_object('sub', c.c, 'role', 'authenticated')::text, true);

  select * into r from public.incentive_order_facts(c.month) f where f.order_id = c.order_id;
  if not found then raise exception 'REHEARSAL: the reader did not return the fixture Order for %', c.month; end if;
  if r.sales_month is distinct from c.month then raise exception 'REHEARSAL: sales month % vs %', r.sales_month, c.month; end if;
  if r.first_advance_date is distinct from c.exp_first then raise exception 'REHEARSAL: first advance % vs expected %', r.first_advance_date, c.exp_first; end if;
  if r.advance_source is distinct from c.exp_source then raise exception 'REHEARSAL: advance source % vs expected %', r.advance_source, c.exp_source; end if;
  if r.product_value_paise is distinct from c.exp_product_paise then
    raise exception 'REHEARSAL: product value % vs the independent figure %', r.product_value_paise, c.exp_product_paise;
  end if;
  if r.salesperson_id is distinct from c.a then raise exception 'REHEARSAL: salesperson'; end if;
  if r.short_payment_paise <> 0 or r.note_status is not null then raise exception 'REHEARSAL: a fresh Order must have no note'; end if;

  -- commission, every shape the PI can hold (writes here are rolled back with everything else)
  select o.source_order_submission_id into v_sub from public.orders o where o.id = c.order_id;
  if v_sub is null then
    insert into zz_notes values ('the fixture Order has no source PI; commission cases skipped');
  else
    v_ok := true;
    begin
      insert into public.order_submission_middleman_commissions (submission_id, middleman_commission)
      values (v_sub, 'no')
      on conflict (submission_id) do update set middleman_commission = 'no', middleman_recipient = null,
        middleman_commission_basis = null, middleman_commission_amount = null,
        middleman_commission_percent = null, middleman_commission_percent_of = null;
    exception when others then v_ok := false; insert into zz_notes values (format('commission "no" not writable here (%s)', sqlerrm)); end;
    if v_ok then
      select * into r from public.incentive_order_facts(c.month) f where f.order_id = c.order_id;
      if r.commission_state <> 'none' or r.commission_paise <> 0 then
        raise exception 'REHEARSAL: declared no => none/0, got %/%', r.commission_state, r.commission_paise;
      end if;
      n_cases := n_cases + 1;
    end if;

    v_ok := true;
    begin
      insert into public.order_submission_middleman_commissions
        (submission_id, middleman_commission, middleman_recipient, middleman_commission_basis, middleman_commission_amount)
      values (v_sub, 'yes', 'rehearsal', 'amount', 1234.56)
      on conflict (submission_id) do update set middleman_commission = 'yes', middleman_recipient = 'rehearsal',
        middleman_commission_basis = 'amount', middleman_commission_amount = 1234.56,
        middleman_commission_percent = null, middleman_commission_percent_of = null;
    exception when others then v_ok := false; insert into zz_notes values (format('commission amount not writable here (%s)', sqlerrm)); end;
    if v_ok then
      select * into r from public.incentive_order_facts(c.month) f where f.order_id = c.order_id;
      if r.commission_state <> 'known' or r.commission_paise <> 123456 then
        raise exception 'REHEARSAL: amount 1234.56 => known/123456, got %/%', r.commission_state, r.commission_paise;
      end if;
      n_cases := n_cases + 1;
    end if;

    foreach v_figure in array array['gross_product_amount', 'subtotal_after_discount', 'total_before_gst', 'grand_total'] loop
      v_ok := true;
      begin
        insert into public.order_submission_middleman_commissions
          (submission_id, middleman_commission, middleman_recipient, middleman_commission_basis,
           middleman_commission_percent, middleman_commission_percent_of)
        values (v_sub, 'yes', 'rehearsal', 'percent', 12.5, v_figure)
        on conflict (submission_id) do update set middleman_commission = 'yes', middleman_recipient = 'rehearsal',
          middleman_commission_basis = 'percent', middleman_commission_amount = null,
          middleman_commission_percent = 12.5, middleman_commission_percent_of = v_figure;
      exception when others then v_ok := false; insert into zz_notes values (format('percent of %s not writable here (%s)', v_figure, sqlerrm)); end;
      if v_ok then
        execute format('select %I from public.order_submissions where id = %L', v_figure, v_sub) into v_fig;
        v_expected := round(coalesce(v_fig, 0) * 12.5 / 100 * 100)::bigint;
        select * into r from public.incentive_order_facts(c.month) f where f.order_id = c.order_id;
        if r.commission_paise <> v_expected
           or r.commission_state <> (case when v_fig is null then 'incomplete' else 'known' end) then
          raise exception 'REHEARSAL: 12.5%% of % (%) => %/%, got %/%', v_figure, v_fig, v_expected,
            case when v_fig is null then 'incomplete' else 'known' end, r.commission_paise, r.commission_state;
        end if;
        n_cases := n_cases + 1;
      end if;
    end loop;

    -- no declaration at all
    v_ok := true;
    begin
      delete from public.order_submission_middleman_commissions where submission_id = v_sub;
    exception when others then v_ok := false; insert into zz_notes values (format('commission row not deletable here (%s)', sqlerrm)); end;
    if v_ok then
      select * into r from public.incentive_order_facts(c.month) f where f.order_id = c.order_id;
      if r.commission_state <> 'unknown' or r.commission_paise <> 0 then
        raise exception 'REHEARSAL: no declaration => unknown/0, got %/%', r.commission_state, r.commission_paise;
      end if;
      n_cases := n_cases + 1;
    end if;
  end if;
  insert into zz_notes values (format('%s commission case(s) checked against the reader', n_cases));
end $t$;

-- ── Block 2: every door, as the people who may and may not use it ────────────────────────────────────
set local role authenticated;

do $t$
declare
  c zz_ctx%rowtype; st text; n int; tid uuid;
  v_rules text := '{"structures":[],"clientTypePctBp":{"zz_new":100,"zz_repeat":100},"maxTenureYear":5,"defaultTargets":{},' ||
                  '"tenureAsOf":"month_start","bands":[],"caps":{},"stages":{},"pod":{},"roundToPaise":100}';
begin
  select * into c from zz_ctx;

  -- not signed in
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated')::text, true);
  perform public.zz_expect('select public.incentive_config_read(''2026-12'')', 'INCENTIVE_UNAUTHENTICATED');

  -- an administrator WITHOUT a grant is refused every door (explicit grant only)
  if c.e is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', c.e, 'role', 'authenticated')::text, true);
    perform public.zz_expect('select public.incentive_config_read(''2026-12'')', 'INCENTIVE_FORBIDDEN');
    perform public.zz_expect(format('select public.incentive_profile_save(%L, ''senior'', null, null, true)', c.e), 'INCENTIVE_FORBIDDEN');
    perform public.zz_expect(format('select public.incentive_order_facts(%L)', c.month), 'INCENTIVE_FORBIDDEN');
  else
    insert into zz_notes values ('no spare administrator found; the explicit-grant check was skipped');
  end if;

  -- a person who may only look cannot change anything
  perform set_config('request.jwt.claims', json_build_object('sub', c.d, 'role', 'authenticated')::text, true);
  perform public.zz_expect(format('select public.incentive_profile_save(%L, ''senior'', null, null, true)', c.d), 'INCENTIVE_FORBIDDEN');
  perform public.zz_expect(format('select public.incentive_order_note_save(%L, ''zz'', null, 0, null, null, false)', c.order_id), 'INCENTIVE_FORBIDDEN');
  perform public.zz_expect(format('select public.incentive_order_note_decide(%L, true, null)', c.order_id), 'INCENTIVE_FORBIDDEN');

  -- ── manage: people, rules, a target ──
  perform set_config('request.jwt.claims', json_build_object('sub', c.c, 'role', 'authenticated')::text, true);
  perform public.incentive_profile_save(c.a, 'junior', null, null, true);
  perform public.incentive_profile_save(c.b, 'senior', null, null, true);
  perform public.zz_expect(format('select public.incentive_profile_save(%L, ''boss'', null, null, true)', c.d), 'INCENTIVE_PROFILE_ROLE');
  perform public.zz_expect(format('select public.incentive_profile_save(%L, ''senior'', ''S9'', null, true)', c.d), 'INCENTIVE_OVERRIDE_REASON');
  perform public.zz_expect('select public.incentive_rule_version_add(''2000-01'', ''{"a":1}''::jsonb, null)', 'new row for relation');
  perform public.zz_expect('select public.incentive_rule_version_add(''2000-13'', ''{}''::jsonb, null)', 'INCENTIVE_MONTH');
  perform public.incentive_rule_version_add('2000-01', v_rules::jsonb, 'rehearsal');
  perform public.zz_expect(format('select public.incentive_custom_target_save(null, %L, 100, ''2026-12'', ''2026-11'', ''why'')', c.a), 'INCENTIVE_MONTH_ORDER');
  perform public.zz_expect(format('select public.incentive_custom_target_save(null, %L, -1, ''2026-12'', null, ''why'')', c.a), 'INCENTIVE_AMOUNT');
  perform public.zz_expect(format('select public.incentive_custom_target_save(null, %L, 100, ''2026-12'', null, ''why'')', c.d), 'INCENTIVE_NO_PROFILE');
  tid := public.incentive_custom_target_save(null, c.a, 1234500, '2026-12', null, 'rehearsal');
  perform public.incentive_custom_target_save(tid, c.a, 2000000, '2026-12', '2027-01', 'rehearsal changed');

  -- ── the salesperson ──
  perform set_config('request.jwt.claims', json_build_object('sub', c.a, 'role', 'authenticated')::text, true);
  st := public.incentive_order_note_save(c.order_id, 'zz', null, 0, null, null, false);
  if st <> 'draft' then raise exception 'REHEARSAL: a first save is a draft, got %', st; end if;
  perform public.zz_expect(format('select public.incentive_order_note_save(%L, ''zz'', null, 5, null, null, false)', c.order_id), 'INCENTIVE_SHORT_PAYMENT_APPROVER_ONLY');
  perform public.zz_expect(format('select public.incentive_order_note_save(%L, ''Bad Kind!'', null, 0, null, null, false)', c.order_id), 'INCENTIVE_KIND_NAME');
  perform public.zz_expect(format('select public.incentive_order_note_save(%L, null, null, 0, null, null, true)', c.order_id), 'INCENTIVE_KIND_REQUIRED');
  perform public.zz_expect(format('select public.incentive_order_note_save(%L, ''zz'', null, 0, null, %L, false)', c.order_id, c.a), 'INCENTIVE_ASSIST_SELF');
  perform public.zz_expect(format('select public.incentive_order_note_save(%L, ''zz'', null, 0, null, %L, false)', c.order_id, c.c), 'INCENTIVE_ASSIST_SENIOR');
  st := public.incentive_order_note_save(c.order_id, 'zz', null, 0, null, null, true);
  if st <> 'submitted' then raise exception 'REHEARSAL: sending it is "submitted", got %', st; end if;
  perform public.zz_expect(format('select public.incentive_order_note_save(%L, ''zz'', null, 0, null, null, false)', c.order_id), 'INCENTIVE_NOTE_LOCKED');
  perform public.zz_expect(format('select public.incentive_order_note_decide(%L, true, null)', c.order_id), 'INCENTIVE_FORBIDDEN');

  -- a person who may edit still cannot touch an Order that is not theirs
  perform set_config('request.jwt.claims', json_build_object('sub', c.b, 'role', 'authenticated')::text, true);
  perform public.zz_expect(format('select public.incentive_order_note_save(%L, ''zz'', null, 0, null, null, false)', c.order_id), 'INCENTIVE_FORBIDDEN');

  -- ── the approver ──
  perform set_config('request.jwt.claims', json_build_object('sub', c.c, 'role', 'authenticated')::text, true);
  -- an approver may change a filed note without changing where it stands; an unknown client type is refused at approval
  st := public.incentive_order_note_save(c.order_id, 'nokind', null, 0, null, null, false);
  if st <> 'submitted' then raise exception 'REHEARSAL: an approver editing leaves the status alone, got %', st; end if;
  perform public.zz_expect(format('select public.incentive_order_note_decide(%L, true, null)', c.order_id), 'INCENTIVE_UNKNOWN_CLIENT_TYPE');
  perform public.zz_expect(format('select public.incentive_order_note_decide(%L, false, null)', c.order_id), 'INCENTIVE_RETURN_NOTE');
  st := public.incentive_order_note_save(c.order_id, 'zz', null, 4200, 'short by two thousand', null, false);
  st := public.incentive_order_note_decide(c.order_id, true, null);
  if st <> 'approved' then raise exception 'REHEARSAL: approve => approved, got %', st; end if;
  perform public.zz_expect(format('select public.incentive_order_note_decide(%L, true, null)', c.order_id), 'INCENTIVE_NOT_APPROVABLE');
  st := public.incentive_order_note_decide(c.order_id, false, 'please name the senior');
  if st <> 'returned' then raise exception 'REHEARSAL: return => returned, got %', st; end if;

  -- the salesperson fixes it, names the senior who helped, and sends it again (short payment stays the approver's)
  perform set_config('request.jwt.claims', json_build_object('sub', c.a, 'role', 'authenticated')::text, true);
  perform public.zz_expect(format('select public.incentive_order_note_save(%L, ''zz'', null, 0, null, null, false)', c.order_id), 'INCENTIVE_SHORT_PAYMENT_APPROVER_ONLY');
  st := public.incentive_order_note_save(c.order_id, 'zz', null, 4200, 'short by two thousand', c.b, true);
  if st <> 'submitted' then raise exception 'REHEARSAL: re-sending => submitted, got %', st; end if;

  -- nobody approves their own sale (grant A the approval right, inside the transaction, and try)
  execute 'reset role';
  insert into public.employee_permission_overrides (user_id, module_id, action_id, allowed, granted_by, granted_at)
  select c.a, pm.id, pa.id, true, c.a, now()
    from public.permission_actions pa
   cross join (select id from public.permission_modules where module_key = 'incentives') pm
   where pa.action_key = 'approve_incentives';
  execute 'set local role authenticated';
  perform public.zz_expect(format('select public.incentive_order_note_decide(%L, true, null)', c.order_id), 'INCENTIVE_OWN_SALE');

  perform set_config('request.jwt.claims', json_build_object('sub', c.c, 'role', 'authenticated')::text, true);
  st := public.incentive_order_note_decide(c.order_id, true, 'ok');
  if st <> 'approved' then raise exception 'REHEARSAL: second approval => approved, got %', st; end if;

  -- ── who sees what ──
  select count(*) into n from public.incentive_order_facts(c.month) f
   where f.order_id = c.order_id and f.client_kind = 'zz' and f.note_status = 'approved'
     and f.assisted_by = c.b and f.short_payment_paise = 4200 and f.assist_requested_at is not null;
  if n <> 1 then raise exception 'REHEARSAL: the approver should see the approved note on the Order, saw % rows', n; end if;

  -- the salesperson sees their own Order and nothing that is not theirs; asking for somebody else's changes nothing
  perform set_config('request.jwt.claims', json_build_object('sub', c.a, 'role', 'authenticated')::text, true);
  select count(*) into n from public.incentive_order_facts(c.month) f where f.salesperson_id is distinct from c.a and f.assisted_by is distinct from c.a;
  if n <> 0 then raise exception 'REHEARSAL: a salesperson saw % Order(s) that are not theirs', n; end if;
  select count(*) into n from public.incentive_order_facts(c.month) f where f.order_id = c.order_id;
  if n <> 1 then raise exception 'REHEARSAL: the salesperson cannot see their own Order'; end if;
  select count(*) into n from public.incentive_order_facts(c.month, c.c) f where f.salesperson_id = c.c;
  if n <> 0 then raise exception 'REHEARSAL: asking for another person''s Orders returned % row(s)', n; end if;
end $t$;

-- ── Block 2b: the assisting senior sees only what they helped with, until a pod makes the juniors theirs ─
do $t$
declare
  c zz_ctx%rowtype; n int; n_all int; pid uuid; r jsonb;
begin
  select * into c from zz_ctx;

  -- as the senior (named on the Order, no pod yet): the Order they helped with, and nothing that is not theirs
  perform set_config('request.jwt.claims', json_build_object('sub', c.b, 'role', 'authenticated')::text, true);
  select count(*) into n from public.incentive_order_facts(c.month) f where f.order_id = c.order_id;
  if n <> 1 then raise exception 'REHEARSAL: the assisting senior cannot see the Order they helped with'; end if;
  select count(*) into n from public.incentive_order_facts(c.month) f where f.salesperson_id is distinct from c.b and f.assisted_by is distinct from c.b;
  if n <> 0 then raise exception 'REHEARSAL: before a pod the senior saw % Order(s) that are not theirs', n; end if;
  r := public.incentive_config_read(c.month);
  if jsonb_array_length(r -> 'profiles') <> 1 then raise exception 'REHEARSAL: before a pod the senior sees only their own profile'; end if;

  -- a pod makes the junior's whole month the senior's to see
  perform set_config('request.jwt.claims', json_build_object('sub', c.c, 'role', 'authenticated')::text, true);
  select count(*) into n_all from public.incentive_order_facts(c.month) f where f.salesperson_id = c.a;
  pid := public.incentive_pod_save(null, 'zz pod', c.b, array[c.a], '2000-01', null);
  perform public.zz_expect(format('select public.incentive_pod_save(null, ''zz pod 2'', %L, array[%L]::uuid[], ''2026-12'', null)', c.b, c.a), 'INCENTIVE_POD_OVERLAP');
  perform public.zz_expect(format('select public.incentive_pod_save(null, ''zz pod 3'', %L, array[%L]::uuid[], ''2000-01'', null)', c.a, c.b), 'INCENTIVE_POD_SENIOR');
  perform public.zz_expect(format('select public.incentive_pod_save(null, ''zz pod 4'', %L, array[]::uuid[], ''2000-01'', null)', c.b), 'INCENTIVE_POD_JUNIORS');
  perform set_config('request.jwt.claims', json_build_object('sub', c.b, 'role', 'authenticated')::text, true);
  select count(*) into n from public.incentive_order_facts(c.month) f where f.salesperson_id = c.a;
  if n <> n_all then raise exception 'REHEARSAL: with a pod the senior should see all % of the junior''s Orders, saw %', n_all, n; end if;
  r := public.incentive_config_read(c.month);
  if jsonb_array_length(r -> 'profiles') <> 2 or jsonb_array_length(r -> 'pods') <> 1 then
    raise exception 'REHEARSAL: with a pod the senior sees two profiles and the pod, got % and %',
      jsonb_array_length(r -> 'profiles'), jsonb_array_length(r -> 'pods');
  end if;
  if r -> 'rules' is null or r -> 'rules' -> 'payload' is null then raise exception 'REHEARSAL: the rules in force are missing from the config'; end if;

  -- the approver sees everybody and the one target
  perform set_config('request.jwt.claims', json_build_object('sub', c.c, 'role', 'authenticated')::text, true);
  r := public.incentive_config_read(c.month);
  if (r ->> 'all_people')::boolean is not true or jsonb_array_length(r -> 'custom_targets') <> 1 then
    raise exception 'REHEARSAL: the approver should see everyone and the one target';
  end if;

  -- a person who may only look, with no profile and no pod, sees nothing that is not theirs and no people or targets
  perform set_config('request.jwt.claims', json_build_object('sub', c.d, 'role', 'authenticated')::text, true);
  select count(*) into n from public.incentive_order_facts(c.month) f where f.salesperson_id is distinct from c.d and f.assisted_by is distinct from c.d;
  if n <> 0 then raise exception 'REHEARSAL: a person with no pod saw % Order(s) that are not theirs', n; end if;
  r := public.incentive_config_read(c.month);
  if jsonb_array_length(r -> 'profiles') <> 0 or jsonb_array_length(r -> 'custom_targets') <> 0 then
    raise exception 'REHEARSAL: a person with nothing to see was shown people or targets';
  end if;
end $t$;

-- ── Block 2c: the tables and internal helpers are closed, even to the person who holds every right ───
do $t$
declare c zz_ctx%rowtype;
begin
  select * into c from zz_ctx;
  perform set_config('request.jwt.claims', json_build_object('sub', c.c, 'role', 'authenticated')::text, true);
  perform public.zz_expect('select count(*) from public.incentive_order_notes', 'permission denied');
  perform public.zz_expect('select count(*) from public.incentive_audit', 'permission denied');
  perform public.zz_expect('select count(*) from public.incentive_rule_versions', 'permission denied');
  perform public.zz_expect('select count(*) from public.incentive_profiles', 'permission denied');
  perform public.zz_expect(format('update public.incentive_order_notes set status = ''approved'' where order_id = %L', c.order_id), 'permission denied');
  perform public.zz_expect('select public.incentive_first_advance()', 'permission denied');
  perform public.zz_expect('select public.incentive_assert_action(''manage'')', 'permission denied');
end $t$;

-- ── Block 3: signed-out callers, history that cannot be rewritten, the audit trail ───────────────────
set local role anon;
do $t$
declare c zz_ctx%rowtype;
begin
  select * into c from zz_ctx;
  perform public.zz_expect(format('select public.incentive_order_facts(%L)', c.month), 'permission denied');
  perform public.zz_expect('select public.incentive_config_read(''2026-12'')', 'permission denied');
  perform public.zz_expect(format('select public.incentive_order_note_save(%L, ''zz'', null, 0, null, null, false)', c.order_id), 'permission denied');
end $t$;
reset role;

do $t$
declare c zz_ctx%rowtype; n int;
begin
  select * into c from zz_ctx;
  -- history is append only, even for the database owner
  perform public.zz_expect('update public.incentive_audit set action = ''x''', 'INCENTIVE_APPEND_ONLY');
  perform public.zz_expect('delete from public.incentive_audit', 'INCENTIVE_APPEND_ONLY');
  perform public.zz_expect('update public.incentive_rule_versions set note = ''x''', 'INCENTIVE_APPEND_ONLY');
  perform public.zz_expect('delete from public.incentive_rule_versions', 'INCENTIVE_APPEND_ONLY');

  -- every write left a trail with the right people in it
  select count(*) into n from public.incentive_audit where entity = 'incentive_order_note' and entity_id = c.order_id::text;
  if n < 7 then raise exception 'REHEARSAL: expected at least 7 audit rows for the note, found %', n; end if;
  if not exists (select 1 from public.incentive_audit where action = 'note_approved' and actor = c.c and entity_id = c.order_id::text)
     or not exists (select 1 from public.incentive_audit where action = 'note_returned' and actor = c.c)
     or not exists (select 1 from public.incentive_audit where action = 'profile_saved' and actor = c.c)
     or not exists (select 1 from public.incentive_audit where action = 'rules_added' and actor = c.c)
     or not exists (select 1 from public.incentive_audit where action = 'pod_added' and actor = c.c)
     or not exists (select 1 from public.incentive_audit where action = 'target_changed' and actor = c.c) then
    raise exception 'REHEARSAL: an expected audit row is missing';
  end if;
  -- the audit row for the rules names the version, never the figures
  if exists (select 1 from public.incentive_audit where action = 'rules_added' and after_json::text like '%zz_new%') then
    raise exception 'REHEARSAL: the audit trail must not copy the rule figures';
  end if;

  -- the module is hidden and holds no default permission
  if (select visibility_type from public.app_modules where module_key = 'incentives') <> 'hidden' then
    raise exception 'REHEARSAL: the module row must be hidden';
  end if;
end $t$;

drop function public.zz_expect(text, text);
select 'REHEARSAL OK' as result, coalesce((select string_agg(note, ' | ') from zz_notes), 'every optional check ran') as notes;
