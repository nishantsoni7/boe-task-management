-- Rehearsal checks for Sales Incentives pieces 2 and 3b (20270831000000 + 20270831000100 + 20270901000000).
-- Pieces 2 and 3b are rehearsed TOGETHER from scratch by joining all three migrations, as long as the first two are not
-- yet applied; once they are applied, join only the third and the footer's fixtures still work (it creates nothing of its own).
--
-- HOW TO USE (everything is rolled back; nothing remains):
--   1. cat the migration(s) into one file, then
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
  exp_first date, exp_source text, exp_product_paise bigint, exp_years int
);
grant select on zz_ctx to anon, authenticated;
create temp table zz_notes (note text);
grant select, insert on zz_notes to anon, authenticated;

-- ── Block 0: fixture, independent expectations, grants (as the database owner) ───────────────────────
do $t$
declare
  v_order uuid; v_a uuid; v_month text; v_first date; v_conf date; v_prod numeric;
  v_others uuid[]; v_admin uuid; v_years int; v_asof date;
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
  v_asof := (to_date(v_month || '-01', 'YYYY-MM-DD') + interval '1 month - 1 day')::date;

  -- the INDEPENDENT product value: the Orders list rule, written again with a tolerance instead of rounding
  select case when s.subtotal_after_discount is not null and s.subtotal_after_discount >= 0
                and s.grand_total is not null and o.total_value is not null
                and abs(s.grand_total - o.total_value) < 0.005
              then s.subtotal_after_discount else o.total_product_value end
    into v_prod
    from public.orders o left join public.order_submissions s on s.id = o.source_order_submission_id
   where o.id = v_order;
  if v_prod is null then raise exception 'REHEARSAL: the fixture Order has no product value, so it cannot be approved'; end if;

  -- ORDINARY staff for the three test roles (newest accounts first), so that an administrator is left over for the
  -- check that matters most: an administrator without a grant is refused.
  v_others := array(select u.id from public.users u
                     where u.is_active and coalesce(u.is_deleted, false) = false and u.id <> v_a
                       and u.role is distinct from 'admin'
                       -- nobody who made, submitted or owns the fixture Order's PI: they may read its commission, which the
                       -- masking check below needs a plain person not to be able to
                       and not exists (select 1 from public.orders o2 join public.order_submissions s on s.id = o2.source_order_submission_id
                                        where o2.id = v_order and u.id in (s.created_by, s.submitted_by, s.assigned_to))
                       -- ...nor anyone granted orders.view_pi_commission
                       and not exists (select 1 from public.employee_permission_overrides epo
                                         join public.permission_actions pa on pa.id = epo.action_id
                                        where epo.user_id = u.id and pa.action_key = 'view_pi_commission' and epo.allowed)
                     order by u.created_at desc limit 3);
  if cardinality(v_others) < 3 then raise exception 'REHEARSAL: need three other active people who are not administrators'; end if;
  select u.id into v_admin from public.users u
   where u.role = 'admin' and u.is_active and coalesce(u.is_deleted, false) = false
     and u.id <> v_a and u.id <> all (v_others)
   order by u.created_at limit 1;

  -- the highest tenure year among the people a plain viewer in this rehearsal can see (the junior and the senior)
  select max(date_part('year', age(v_asof, u.joining_date))::int + 1) into v_years
    from public.users u where u.id in (v_a, v_others[1]) and u.joining_date is not null;

  insert into zz_ctx values (v_order, v_a, v_others[1], v_others[2], v_others[3], v_admin, v_month,
    v_first, case when v_first is not null then 'payment' else 'confirm_date' end,
    round(v_prod * 100)::bigint, v_years);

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
  c zz_ctx%rowtype; r record; v_sub uuid; v_ok boolean; v_fig numeric; v_expected bigint; v_figure text; v_inc boolean;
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
      if r.order_value_paise is distinct from c.exp_product_paise or r.value_flag is not null then
        raise exception 'REHEARSAL: no commission => order value = product value, got % / flag %', r.order_value_paise, r.value_flag;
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
      if r.order_value_paise is distinct from c.exp_product_paise - 123456 then
        raise exception 'REHEARSAL: order value should be product value minus commission, got % (product %)', r.order_value_paise, c.exp_product_paise;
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
        -- a commission answered yes without a figure leaves the value unknown, for the approver and as a flag
        v_inc := (v_fig is null);
        if v_inc and (r.order_value_paise is not null or r.value_flag is distinct from 'commission_incomplete') then
          raise exception 'REHEARSAL: an incomplete commission must leave the value null and flagged, got % / %', r.order_value_paise, r.value_flag;
        end if;
        if not v_inc and r.order_value_paise is distinct from c.exp_product_paise - v_expected then
          raise exception 'REHEARSAL: % of % => order value should be product minus %, got %', v_figure, v_fig, v_expected, r.order_value_paise;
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
      if r.value_flag is distinct from 'commission_unknown' or r.order_value_paise is distinct from c.exp_product_paise then
        raise exception 'REHEARSAL: never declared => flagged commission_unknown with the product value, got % / %', r.value_flag, r.order_value_paise;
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
  c zz_ctx%rowtype; st text; n int; tid uuid; v_ok boolean; r2 record; v_q jsonb; v_e jsonb; v_h jsonb;
  -- two structures, so that a plain viewer's slice of the rules can be told from the whole
  v_rules text := '{"structures":[{"joinedOnOrAfter":null,"structureId":"zzA"},{"joinedOnOrAfter":"2099-01-01","structureId":"zzB"}],' ||
                  '"clientTypePctBp":{"zz_new":100,"zz_repeat":100},"maxTenureYear":5,' ||
                  '"defaultTargets":{"1":100,"2":200,"3":300,"4":400,"5":500},"tenureAsOf":"month_start","bands":[],' ||
                  '"caps":{"zzA":{"1":{"a":1},"2":{"a":2},"3":{"a":3},"4":{"a":4},"5":{"a":5}},"zzB":{"1":{"a":9}}},' ||
                  '"stages":{},"pod":{},"roundToPaise":100}';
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
  perform public.incentive_profile_save(c.c, 'senior', null, null, true);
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
  -- the help must come from the senior of the junior's own pod: no pod yet, a non-senior, and a senior of no pod of theirs
  perform public.zz_expect(format('select public.incentive_order_note_save(%L, ''zz'', null, 0, null, %L, false)', c.order_id, c.b), 'INCENTIVE_ASSIST_NOT_IN_POD');
  perform public.zz_expect(format('select public.incentive_order_note_save(%L, ''zz'', null, 0, null, %L, false)', c.order_id, c.d), 'INCENTIVE_ASSIST_NOT_IN_POD');
  perform public.zz_expect(format('select public.incentive_order_note_save(%L, ''zz'', null, 0, null, %L, false)', c.order_id, c.c), 'INCENTIVE_ASSIST_NOT_IN_POD');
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

  -- a commission the PI answers "yes" without a figure leaves the value unknown: it cannot be approved (try it, then put it right)
  execute 'reset role';
  v_ok := true;
  begin
    insert into public.order_submission_middleman_commissions
      (submission_id, middleman_commission, middleman_recipient, middleman_commission_basis, middleman_commission_amount)
    select o.source_order_submission_id, 'yes', 'rehearsal', 'amount', null
      from public.orders o where o.id = c.order_id and o.source_order_submission_id is not null
    on conflict (submission_id) do update set middleman_commission = 'yes', middleman_recipient = 'rehearsal',
      middleman_commission_basis = 'amount', middleman_commission_amount = null,
      middleman_commission_percent = null, middleman_commission_percent_of = null;
    get diagnostics n = row_count;
    if n = 0 then v_ok := false; end if;
  exception when others then v_ok := false; insert into zz_notes values (format('incomplete commission not writable here (%s); approval refusal skipped', sqlerrm)); end;
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', c.c, 'role', 'authenticated')::text, true);
  if v_ok then
    perform public.zz_expect(format('select public.incentive_order_note_decide(%L, true, null)', c.order_id), 'INCENTIVE_COMMISSION_INCOMPLETE');
    execute 'reset role';
    update public.order_submission_middleman_commissions set middleman_commission = 'no', middleman_recipient = null,
      middleman_commission_basis = null, middleman_commission_amount = null
     where submission_id = (select o.source_order_submission_id from public.orders o where o.id = c.order_id);
    execute 'set local role authenticated';
    perform set_config('request.jwt.claims', json_build_object('sub', c.c, 'role', 'authenticated')::text, true);
  end if;
  st := public.incentive_order_note_save(c.order_id, 'zz', null, 4200, 'short by two thousand', null, false);
  st := public.incentive_order_note_decide(c.order_id, true, null);
  if st <> 'approved' then raise exception 'REHEARSAL: approve => approved, got %', st; end if;
  perform public.zz_expect(format('select public.incentive_order_note_decide(%L, true, null)', c.order_id), 'INCENTIVE_NOT_APPROVABLE');
  st := public.incentive_order_note_decide(c.order_id, false, 'please name the senior');
  if st <> 'returned' then raise exception 'REHEARSAL: return => returned, got %', st; end if;

  -- a pod: b leads it and a belongs to it, from the beginning of the rules' time, open ended
  perform public.incentive_pod_save(null, 'zz pod', c.b, array[c.a], '2000-01', null);

  -- the salesperson fixes it, names the senior who helped, and sends it again (short payment stays the approver's)
  perform set_config('request.jwt.claims', json_build_object('sub', c.a, 'role', 'authenticated')::text, true);
  perform public.zz_expect(format('select public.incentive_order_note_save(%L, ''zz'', null, 0, null, null, false)', c.order_id), 'INCENTIVE_SHORT_PAYMENT_APPROVER_ONLY');
  -- with the pod in place, a senior who does not lead THIS junior's pod is still refused
  perform public.zz_expect(format('select public.incentive_order_note_save(%L, ''zz'', null, 4200, ''short by two thousand'', %L, true)', c.order_id, c.c), 'INCENTIVE_ASSIST_NOT_IN_POD');
  st := public.incentive_order_note_save(c.order_id, 'zz', null, 4200, 'short by two thousand', c.b, true);
  if st <> 'submitted' then raise exception 'REHEARSAL: re-sending => submitted, got %', st; end if;

  -- the senior named on an Order cannot approve it, even holding the approval right (grant it to b, inside the transaction)
  execute 'reset role';
  insert into public.employee_permission_overrides (user_id, module_id, action_id, allowed, granted_by, granted_at)
  select c.b, pm.id, pa.id, true, c.b, now()
    from public.permission_actions pa
   cross join (select id from public.permission_modules where module_key = 'incentives') pm
   where pa.action_key = 'approve_incentives';
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', c.b, 'role', 'authenticated')::text, true);
  perform public.zz_expect(format('select public.incentive_order_note_decide(%L, true, null)', c.order_id), 'INCENTIVE_ASSIST_OWN');

  -- nobody approves their own sale (grant A the approval right, inside the transaction, and try)
  execute 'reset role';
  insert into public.employee_permission_overrides (user_id, module_id, action_id, allowed, granted_by, granted_at)
  select c.a, pm.id, pa.id, true, c.a, now()
    from public.permission_actions pa
   cross join (select id from public.permission_modules where module_key = 'incentives') pm
   where pa.action_key = 'approve_incentives';
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', c.a, 'role', 'authenticated')::text, true);
  perform public.zz_expect(format('select public.incentive_order_note_decide(%L, true, null)', c.order_id), 'INCENTIVE_OWN_SALE');

  perform set_config('request.jwt.claims', json_build_object('sub', c.c, 'role', 'authenticated')::text, true);

  -- ── piece 3b: the approver's queue, and the helping senior must ANSWER before an approval ──
  v_q := public.incentive_approval_queue();
  select e into v_e from jsonb_array_elements(v_q) e where e ->> 'order_id' = c.order_id::text;
  if v_e is null then raise exception 'REHEARSAL: the approval queue must list the submitted note'; end if;
  if (v_e ->> 'assisted_by')::uuid is distinct from c.b or v_e ->> 'assist_response' is not null
     or (v_e ->> 'kind_known')::boolean is not true or jsonb_typeof(v_e -> 'earlier_orders_same_client') <> 'number'
     or v_e ->> 'salesperson_id' is distinct from c.a::text then
    raise exception 'REHEARSAL: the queue row is wrong: %', v_e;
  end if;
  perform public.zz_expect(format('select public.incentive_order_note_decide(%L, true, null)', c.order_id), 'INCENTIVE_ASSIST_PENDING');

  -- the person who may only look is not an approver; the salesperson (holding approve) never sees their own sale queued
  perform set_config('request.jwt.claims', json_build_object('sub', c.d, 'role', 'authenticated')::text, true);
  perform public.zz_expect('select public.incentive_approval_queue()', 'INCENTIVE_FORBIDDEN');
  perform public.zz_expect(format('select public.incentive_assist_respond(%L, true)', c.order_id), 'INCENTIVE_HELP_REQUEST_NOT_FOUND');
  v_h := public.incentive_help_requests();
  if (v_h ->> 'is_senior')::boolean is not false or jsonb_array_length(v_h -> 'requests') <> 0 then
    raise exception 'REHEARSAL: somebody who is not a senior must see no help requests, got %', v_h;
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', c.a, 'role', 'authenticated')::text, true);
  perform public.zz_expect(format('select public.incentive_assist_respond(%L, true)', c.order_id), 'INCENTIVE_HELP_REQUEST_NOT_FOUND');
  if exists (select 1 from jsonb_array_elements(public.incentive_approval_queue()) e where e ->> 'order_id' = c.order_id::text) then
    raise exception 'REHEARSAL: the queue must never show the approver their own sale';
  end if;

  -- the senior sees the request, declines, changes their mind, and confirms; nobody can answer for them
  perform set_config('request.jwt.claims', json_build_object('sub', c.b, 'role', 'authenticated')::text, true);
  v_h := public.incentive_help_requests();
  if (v_h ->> 'is_senior')::boolean is not true or jsonb_array_length(v_h -> 'requests') <> 1
     or v_h -> 'requests' -> 0 ->> 'order_id' is distinct from c.order_id::text then
    raise exception 'REHEARSAL: the senior should see exactly this help request, got %', v_h;
  end if;
  if jsonb_exists(v_h -> 'requests' -> 0, 'commission_paise') or jsonb_exists(v_h -> 'requests' -> 0, 'product_value_paise') then
    raise exception 'REHEARSAL: the senior must never be shown a commission component';
  end if;
  st := public.incentive_assist_respond(c.order_id, false);
  if st <> 'declined' then raise exception 'REHEARSAL: declining => declined, got %', st; end if;
  st := public.incentive_assist_respond(c.order_id, true);
  if st <> 'confirmed' then raise exception 'REHEARSAL: confirming => confirmed, got %', st; end if;
  v_h := public.incentive_help_requests();
  if jsonb_array_length(v_h -> 'requests') <> 0 or jsonb_array_length(v_h -> 'answered') <> 1 then
    raise exception 'REHEARSAL: an answered request leaves the waiting list and joins the answered one, got %', v_h;
  end if;

  -- the answer is on the reader; naming nobody, or somebody else, clears it (the approver edits a submitted note)
  perform set_config('request.jwt.claims', json_build_object('sub', c.c, 'role', 'authenticated')::text, true);
  select f.assist_response into st from public.incentive_order_facts(c.month) f where f.order_id = c.order_id;
  if st is distinct from 'confirmed' then raise exception 'REHEARSAL: the reader should carry the senior''s answer, got %', st; end if;
  perform public.incentive_order_note_save(c.order_id, 'zz', null, 4200, 'short by two thousand', null, false);
  select f.assist_response into st from public.incentive_order_facts(c.month) f where f.order_id = c.order_id;
  if st is not null then raise exception 'REHEARSAL: removing the helper must clear the answer, got %', st; end if;
  perform public.incentive_order_note_save(c.order_id, 'zz', null, 4200, 'short by two thousand', c.b, false);
  select f.assist_response into st from public.incentive_order_facts(c.month) f where f.order_id = c.order_id;
  if st is not null then raise exception 'REHEARSAL: naming the helper afresh must start without an answer, got %', st; end if;
  perform public.zz_expect(format('select public.incentive_order_note_decide(%L, true, null)', c.order_id), 'INCENTIVE_ASSIST_PENDING');
  perform set_config('request.jwt.claims', json_build_object('sub', c.b, 'role', 'authenticated')::text, true);
  st := public.incentive_assist_respond(c.order_id, true);
  perform set_config('request.jwt.claims', json_build_object('sub', c.c, 'role', 'authenticated')::text, true);

  st := public.incentive_order_note_decide(c.order_id, true, 'ok');
  if st <> 'approved' then raise exception 'REHEARSAL: second approval => approved, got %', st; end if;
  select * into r2 from public.incentive_order_facts(c.month) f where f.order_id = c.order_id;
  if r2.month_fixed is not true or r2.sales_month is distinct from c.month or r2.month_drift is not false
     or r2.client_repeat is null or r2.value_basis is null then
    raise exception 'REHEARSAL: an approved Order must carry its fixed month and its resolved new/repeat, got fixed=% month=% drift=% repeat=%',
      r2.month_fixed, r2.sales_month, r2.month_drift, r2.client_repeat;
  end if;
  -- once approved, the senior's answer is locked too
  perform set_config('request.jwt.claims', json_build_object('sub', c.b, 'role', 'authenticated')::text, true);
  perform public.zz_expect(format('select public.incentive_assist_respond(%L, false)', c.order_id), 'INCENTIVE_NOTE_LOCKED');
  perform set_config('request.jwt.claims', json_build_object('sub', c.c, 'role', 'authenticated')::text, true);
  -- a (who holds the approval right) is this Order's salesperson: on it they are a salesperson, and an approved note is locked to them
  perform set_config('request.jwt.claims', json_build_object('sub', c.a, 'role', 'authenticated')::text, true);
  perform public.zz_expect(format('select public.incentive_order_note_save(%L, ''zz'', null, 0, null, null, false)', c.order_id), 'INCENTIVE_NOTE_LOCKED');
  perform set_config('request.jwt.claims', json_build_object('sub', c.c, 'role', 'authenticated')::text, true);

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

-- ── Block 2b: the pod makes the junior's whole month the senior's to see, and a plain viewer gets a slice of the rules ─
do $t$
declare
  c zz_ctx%rowtype; n int; n_all int; r jsonb; k text; s2 text; v_cap_years int; v_row record;
begin
  select * into c from zz_ctx;
  v_cap_years := least(5, coalesce(c.exp_years, 1) + 1);

  -- the junior's whole month is the senior's to see; nothing that is not theirs or their pod's
  perform set_config('request.jwt.claims', json_build_object('sub', c.c, 'role', 'authenticated')::text, true);
  select count(*) into n_all from public.incentive_order_facts(c.month) f where f.salesperson_id = c.a;
  perform public.zz_expect(format('select public.incentive_pod_save(null, ''zz pod 2'', %L, array[%L]::uuid[], ''2026-12'', null)', c.b, c.a), 'INCENTIVE_POD_OVERLAP');
  perform public.zz_expect(format('select public.incentive_pod_save(null, ''zz pod 3'', %L, array[%L]::uuid[], ''2000-01'', null)', c.a, c.b), 'INCENTIVE_POD_SENIOR');
  perform public.zz_expect(format('select public.incentive_pod_save(null, ''zz pod 4'', %L, array[]::uuid[], ''2000-01'', null)', c.b), 'INCENTIVE_POD_JUNIORS');
  perform set_config('request.jwt.claims', json_build_object('sub', c.b, 'role', 'authenticated')::text, true);
  select count(*) into n from public.incentive_order_facts(c.month) f where f.salesperson_id = c.a;
  if n <> n_all then raise exception 'REHEARSAL: with a pod the senior should see all % of the junior''s Orders, saw %', n_all, n; end if;
  select count(*) into n from public.incentive_order_facts(c.month) f where f.salesperson_id not in (c.a, c.b) and f.assisted_by is distinct from c.b;
  if n <> 0 then raise exception 'REHEARSAL: the senior saw % Order(s) outside their pod', n; end if;

  -- COMMISSION IS NOT THE SENIOR'S TO SEE (they are not the PI's salesperson or reviewer, and hold no view_pi_commission):
  -- the order value is there, the product value, the commission and its state are not
  select * into v_row from public.incentive_order_facts(c.month) f where f.order_id = c.order_id;
  if v_row.product_value_paise is not null or v_row.commission_paise is not null or v_row.commission_state is not null then
    raise exception 'REHEARSAL: a pod senior was shown a commission component (%, %, %) [diag: view_all=% orders.view_pi_commission=% can_read=% sub=%]',
      v_row.product_value_paise, v_row.commission_paise, v_row.commission_state,
      public.actor_has_permission('incentives', 'view_all'), public.actor_has_module_permission('orders', 'view_pi_commission'),
      public.can_read_order_submission_commission((select o.source_order_submission_id from public.orders o where o.id = c.order_id)),
      (select o.source_order_submission_id from public.orders o where o.id = c.order_id);
  end if;
  if v_row.order_value_paise is null or v_row.value_basis is null then
    raise exception 'REHEARSAL: a pod senior should still see the order value';
  end if;

  r := public.incentive_config_read(c.month);
  if jsonb_array_length(r -> 'profiles') <> 2 or jsonb_array_length(r -> 'pods') <> 1 then
    raise exception 'REHEARSAL: with a pod the senior sees two profiles and the pod, got % and %',
      jsonb_array_length(r -> 'profiles'), jsonb_array_length(r -> 'pods');
  end if;
  if r -> 'rules' is null or r -> 'rules' -> 'payload' is null then raise exception 'REHEARSAL: the rules in force are missing from the config'; end if;

  -- A PLAIN VIEWER GETS A SLICE OF THE RULES: not the other structure, no tenure year beyond theirs plus one
  if (r ->> 'rules_complete')::boolean is not false then raise exception 'REHEARSAL: a plain viewer must be told the rules are a slice'; end if;
  if jsonb_exists(r -> 'rules' -> 'payload' -> 'caps', 'zzB') then raise exception 'REHEARSAL: a plain viewer was shown another structure''s caps'; end if;
  if not jsonb_exists(r -> 'rules' -> 'payload' -> 'clientTypePctBp', 'zz_new') then raise exception 'REHEARSAL: the client types must stay in the slice'; end if;
  for k in select jsonb_object_keys(r -> 'rules' -> 'payload' -> 'defaultTargets') loop
    if k::int > v_cap_years then raise exception 'REHEARSAL: default target for year % shown, the viewer may see up to %', k, v_cap_years; end if;
  end loop;
  for s2 in select jsonb_object_keys(r -> 'rules' -> 'payload' -> 'caps') loop
    for k in select jsonb_object_keys(r -> 'rules' -> 'payload' -> 'caps' -> s2) loop
      if k::int > v_cap_years then raise exception 'REHEARSAL: caps for year % shown, the viewer may see up to %', k, v_cap_years; end if;
    end loop;
  end loop;

  -- the approver sees everybody, the one target, and the whole rules
  perform set_config('request.jwt.claims', json_build_object('sub', c.c, 'role', 'authenticated')::text, true);
  r := public.incentive_config_read(c.month);
  if (r ->> 'all_people')::boolean is not true or jsonb_array_length(r -> 'custom_targets') <> 1 then
    raise exception 'REHEARSAL: the approver should see everyone and the one target';
  end if;
  if (r ->> 'rules_complete')::boolean is not true or not jsonb_exists(r -> 'rules' -> 'payload' -> 'caps', 'zzB')
     or not jsonb_exists(r -> 'rules' -> 'payload' -> 'defaultTargets', '5') then
    raise exception 'REHEARSAL: the approver should see the whole rules';
  end if;
  -- ...and the commission components of the Order
  select * into v_row from public.incentive_order_facts(c.month) f where f.order_id = c.order_id;
  if v_row.product_value_paise is distinct from c.exp_product_paise or v_row.commission_state is null then
    raise exception 'REHEARSAL: the approver should see the product value and the commission state';
  end if;

  -- a person who may only look, with no profile and no pod, sees nothing that is not theirs and no people or targets
  perform set_config('request.jwt.claims', json_build_object('sub', c.d, 'role', 'authenticated')::text, true);
  select count(*) into n from public.incentive_order_facts(c.month) f where f.salesperson_id is distinct from c.d and f.assisted_by is distinct from c.d;
  if n <> 0 then raise exception 'REHEARSAL: a person with no pod saw % Order(s) that are not theirs', n; end if;
  r := public.incentive_config_read(c.month);
  if jsonb_array_length(r -> 'profiles') <> 0 or jsonb_array_length(r -> 'custom_targets') <> 0 then
    raise exception 'REHEARSAL: a person with nothing to see was shown people or targets';
  end if;
  if jsonb_exists(r -> 'rules' -> 'payload' -> 'caps', 'zzA') or jsonb_exists(r -> 'rules' -> 'payload' -> 'caps', 'zzB') then
    raise exception 'REHEARSAL: a person with nobody in scope was shown caps';
  end if;
end $t$;

-- ── Block 2d: an approved month stays put when the live date moves, and approved new/repeat stays put ──────
do $t$
declare
  c zz_ctx%rowtype; r record; v_moved boolean := false; n int; v_cr text;
begin
  select * into c from zz_ctx;
  execute 'reset role';

  -- Orders and Finance guard these fields against edits, so the rehearsal switches triggers off for these two writes only
  -- (inside the transaction that is rolled back) to play the part of "Finance corrected a payment after approval".
  begin
    execute 'set local session_replication_role = replica';
    if c.exp_source = 'confirm_date' then
      update public.orders set confirm_date = confirm_date - 100 where id = c.order_id;
    else
      update public.finance_payment_requests f set payment_date = f.payment_date - 100
       where f.id in (select a.payment_request_id from public.finance_payment_allocations a where a.order_id = c.order_id and a.status = 'active');
    end if;
    execute 'set local session_replication_role = origin';
    v_moved := true;
  exception when others then insert into zz_notes values (format('the live date is not editable here (%s); the month drift check was skipped', sqlerrm)); end;

  select n2.client_repeat into v_cr from public.incentive_order_notes n2 where n2.order_id = c.order_id;
  if v_cr is null then raise exception 'REHEARSAL: approval must write the resolved new/repeat into the note'; end if;
  begin
    execute 'set local session_replication_role = replica';
    update public.orders set lead_source = case when lead_source = 'repeat_customer' then null else 'repeat_customer' end where id = c.order_id;
    execute 'set local session_replication_role = origin';
  exception when others then insert into zz_notes values (format('lead source not editable here (%s); the flip check ran on the stored value only', sqlerrm)); end;

  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', c.c, 'role', 'authenticated')::text, true);
  select * into r from public.incentive_order_facts(c.month) f where f.order_id = c.order_id;
  if not found or r.month_fixed is not true or r.sales_month is distinct from c.month then
    raise exception 'REHEARSAL: the approved Order must stay in its fixed month % after its live date moved', c.month;
  end if;
  if v_moved and (r.month_drift is not true or r.live_sales_month is not distinct from c.month) then
    raise exception 'REHEARSAL: moving the live date must be flagged as drift, got drift=% live=%', r.month_drift, r.live_sales_month;
  end if;
  if r.is_repeat is distinct from (v_cr = 'repeat') then
    raise exception 'REHEARSAL: an approved Order''s new/repeat must not follow the lead source (stored %, reader %)', v_cr, r.is_repeat;
  end if;
  if v_moved then
    select count(*) into n from public.incentive_order_facts(r.live_sales_month) f where f.order_id = c.order_id;
    if n <> 0 then raise exception 'REHEARSAL: an Order fixed in % must not also appear in its live month', c.month; end if;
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
  perform public.zz_expect('select public.incentive_order_values()', 'permission denied');
  perform public.zz_expect('select public.incentive_rules_for(''2026-12'')', 'permission denied');
  perform public.zz_expect('select public.incentive_assert_client_type(''2026-12'', ''zz'', ''new'')', 'permission denied');
  perform public.zz_expect(format('select public.incentive_assert_assist(%L, %L, ''2026-12'')', c.a, c.b), 'permission denied');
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
  perform public.zz_expect('select public.incentive_approval_queue()', 'permission denied');
  perform public.zz_expect('select public.incentive_help_requests()', 'permission denied');
  perform public.zz_expect(format('select public.incentive_assist_respond(%L, true)', c.order_id), 'permission denied');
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
