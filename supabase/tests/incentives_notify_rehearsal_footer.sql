-- Rehearsal checks for Sales Incentives piece 3c-B (20270903000100 the trigger, 20270903000200 the mute list).
--
-- HOW TO USE (everything is rolled back; nothing remains):
--   1. APPLY 20270903000000 (the four notification types) FIRST: Postgres cannot use a new enum value in the transaction that adds it,
--      so the values cannot be rehearsed in a rollback. This footer stops with a clear message when they are missing.
--   2. cat 20270903000100_incentive_notifications.sql and 20270903000200_push_mute_list_sales_incentive.sql into one file, then
--        node scripts/dev/rehearse-migration.mjs <both.sql> supabase/tests/incentives_notify_rehearsal_footer.sql <out.sql>
--   3. supabase db query --linked --file <out.sql>      (Windows path, MSYS_NO_PATHCONV=1)
-- The last row printed must be REHEARSAL OK. It needs the four earlier incentive migrations applied, and it loads its OWN rule
-- version (effective 2000-01) inside the transaction, so run it BEFORE the real rules are loaded (a later real version would win).
--
-- It runs against the real schema and real data and picks its own fixture: the newest Order that has a salesperson and a date,
-- and two other ordinary people. It drives the real doors (save, answer, return, approve) as each person and counts the
-- notification rows each of them receives after every step.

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

create function public.zz_as(p_user uuid)
returns void
language plpgsql
as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;
grant execute on function public.zz_as(uuid) to anon, authenticated;

create function public.zz_owner()
returns void
language plpgsql
as $$
begin
  execute 'reset role';
end;
$$;
grant execute on function public.zz_owner() to anon, authenticated;

-- How many incentive notifications a person holds, optionally of one type and for the fixture order.
create function public.zz_count(p_user uuid, p_type text default null)
returns int
language sql
as $$
  select count(*)::int from public.notifications n
   where n.user_id = p_user and n.type::text like 'incentive\_%' and (p_type is null or n.type::text = p_type)
$$;
grant execute on function public.zz_count(uuid, text) to anon, authenticated;

-- A text is free of figures when, once the order's number and the client's name are taken out, no digit, no "rupee", no
-- rupee sign, no "lakh", no "Rs" and no stray "%" is left (a stray % would be an unfilled format placeholder).
create function public.zz_clean(p_text text, p_order uuid)
returns boolean
language sql
as $$
  select regexp_replace(
           replace(replace(p_text,
             coalesce((select nullif(o.display_number, '') from public.orders o where o.id = p_order), left(p_order::text, 8)), ''),
             coalesce((select btrim(o.client_name) from public.orders o where o.id = p_order), ''), ''),
           '\s+', ' ', 'g') !~* '[0-9]|rupee|₹|lakh|\mrs\M|%'
$$;
grant execute on function public.zz_clean(text, uuid) to anon, authenticated;

create temp table zz_ctx (order_id uuid, a uuid, s uuid, m uuid, month text);
grant select on zz_ctx to anon, authenticated;
create temp table zz_notes (note text);
grant select, insert on zz_notes to anon, authenticated;

-- ── Block 0: the fixture, and the proof that the migrations' dependencies are there ──────────────────
do $t$
declare v_order uuid; v_a uuid; v_people uuid[]; v_month text; v_first date; v_conf date;
begin
  if not exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'notification_type' and e.enumlabel = 'incentive_note_approved') then
    raise exception 'REHEARSAL: apply 20270903000000 (the notification types) first';
  end if;
  if exists (select 1 from public.incentive_rule_versions) then
    raise exception 'REHEARSAL: rules are already loaded; this footer adds its own rule version and must run before the real ones';
  end if;

  select o.id, o.assigned_to into v_order, v_a
    from public.orders o
    join public.users u on u.id = o.assigned_to and u.is_active and coalesce(u.is_deleted, false) = false
   where o.status <> 'cancelled' and coalesce(o.is_test_data, false) = false
     and (o.confirm_date is not null or exists (select 1 from public.finance_payment_allocations a2 where a2.order_id = o.id))
   order by o.created_at desc limit 1;
  if v_order is null then raise exception 'REHEARSAL: no Order with a salesperson and a date to use as a fixture'; end if;

  select min(f.payment_date) into v_first
    from public.finance_payment_allocations a join public.finance_payment_requests f on f.id = a.payment_request_id
   where a.order_id = v_order and a.status = 'active'
     and f.status in ('approved_unlinked', 'approved_linked') and coalesce(f.is_test_data, false) = false;
  select o.confirm_date into v_conf from public.orders o where o.id = v_order;
  v_month := to_char(coalesce(v_first, v_conf), 'YYYY-MM');

  -- two other ordinary people, with no incentive profile or grant yet and none of the fixture order's PI people
  v_people := array(select u.id from public.users u
                     where u.is_active and coalesce(u.is_deleted, false) = false and u.id <> v_a and u.role is distinct from 'admin'
                       and not exists (select 1 from public.incentive_profiles ip where ip.user_id = u.id)
                       and not exists (select 1 from public.employee_permission_overrides epo join public.permission_modules pm on pm.id = epo.module_id
                                        where epo.user_id = u.id and pm.module_key = 'incentives')
                       and not exists (select 1 from public.orders o2 join public.order_submissions s on s.id = o2.source_order_submission_id
                                        where o2.id = v_order and u.id in (s.created_by, s.submitted_by, s.assigned_to))
                     order by u.created_at desc limit 2);
  if cardinality(v_people) < 2 then raise exception 'REHEARSAL: need two other ordinary active people with no incentive profile or grant'; end if;
  if exists (select 1 from public.incentive_profiles where user_id = v_a) then raise exception 'REHEARSAL: the fixture salesperson already has a profile'; end if;

  insert into zz_ctx values (v_order, v_a, v_people[1], v_people[2], v_month);

  insert into public.employee_permission_overrides (user_id, module_id, action_id, allowed, granted_by, granted_at)
  select g.u, pm.id, pa.id, true, g.u, now()
    from (values (v_a, 'view'), (v_a, 'edit'),
                 (v_people[1], 'view'),
                 (v_people[2], 'view'), (v_people[2], 'view_all'), (v_people[2], 'manage'), (v_people[2], 'approve_incentives')) as g(u, act)
    join public.permission_actions pa on pa.action_key = g.act
   cross join (select id from public.permission_modules where module_key = 'incentives') pm;

  -- the fixture person must hold no incentive notification yet
  if exists (select 1 from public.notifications n where n.user_id in (v_a, v_people[1], v_people[2]) and n.type::text like 'incentive\_%') then
    raise exception 'REHEARSAL: the fixture people already hold incentive notifications';
  end if;
end $t$;

-- ── Block 1: the scheme, the rules and the PI's commission (setup; nobody is told anything yet) ──────
do $t$
declare
  c zz_ctx%rowtype; v_ok boolean;
  v_rules text := '{"structures":[{"joinedOnOrAfter":null,"structureId":"zzA"}],' ||
                  '"clientTypePctBp":{"zz_new":100,"zz_repeat":100},"maxTenureYear":5,' ||
                  '"defaultTargets":{"1":100,"2":200,"3":300,"4":400,"5":500},"tenureAsOf":"month_start","bands":[],' ||
                  '"caps":{"zzA":{"1":{"a":1},"2":{"a":2},"3":{"a":3},"4":{"a":4},"5":{"a":5}}},' ||
                  '"stages":{},"pod":{},"roundToPaise":100}';
begin
  select * into c from zz_ctx;
  perform public.zz_as(c.m);
  perform public.incentive_profile_save(c.a, 'junior', null, null, true);
  perform public.incentive_profile_save(c.s, 'senior', null, null, true);
  perform public.incentive_rule_version_add('2000-01', v_rules::jsonb, 'rehearsal');
  perform public.incentive_pod_save(null, 'Rehearsal pod', c.s, array[c.a], '2000-01', null);
  perform public.zz_owner();

  -- the PI answers "no commission", so the value is known and the note can be approved
  v_ok := true;
  begin
    insert into public.order_submission_middleman_commissions (submission_id, middleman_commission)
    select o.source_order_submission_id, 'no' from public.orders o where o.id = c.order_id and o.source_order_submission_id is not null
    on conflict (submission_id) do update set middleman_commission = 'no', middleman_recipient = null, middleman_commission_basis = null,
      middleman_commission_amount = null, middleman_commission_percent = null, middleman_commission_percent_of = null;
  exception when others then v_ok := false; insert into zz_notes values (format('commission not writable here (%s)', sqlerrm)); end;

  if public.zz_count(c.a) + public.zz_count(c.s) + public.zz_count(c.m) <> 0 then raise exception 'REHEARSAL: setting up the scheme must tell nobody anything'; end if;
end $t$;

-- ── Block 2: the whole life of one note, counting what each person is told after every step ──────────
do $t$
declare
  c zz_ctx%rowtype; st text; r record; before_a int; before_s int; before_m int;
begin
  select * into c from zz_ctx;

  -- 1. a draft names the senior: nothing is sent to anybody
  perform public.zz_as(c.a);
  st := public.incentive_order_note_save(c.order_id, 'zz', null, 0, null, c.s, false);
  perform public.zz_owner();
  if public.zz_count(c.a) + public.zz_count(c.s) + public.zz_count(c.m) <> 0 then raise exception 'REHEARSAL: a draft must tell nobody anything'; end if;

  -- 2. the note is SENT: the senior is asked, the salesperson and the approver are not told
  perform public.zz_as(c.a);
  st := public.incentive_order_note_save(c.order_id, 'zz', null, 0, null, c.s, true);
  perform public.zz_owner();
  if public.zz_count(c.s, 'incentive_help_requested') <> 1 or public.zz_count(c.s) <> 1 then raise exception 'REHEARSAL: the senior should have exactly one help request'; end if;
  if public.zz_count(c.a) <> 0 then raise exception 'REHEARSAL: the salesperson must not be told about their own action'; end if;
  if public.zz_count(c.m) <> 0 then raise exception 'REHEARSAL: approvers are not pinged for every note sent'; end if;
  select * into r from public.notifications n where n.user_id = c.s and n.type::text = 'incentive_help_requested';
  if r.entity_id is distinct from c.order_id or r.is_read or r.task_id is not null then raise exception 'REHEARSAL: the help request row is wrong: %', to_jsonb(r); end if;
  if r.title !~ '^Help requested: order ' or r.body !~ 'Please confirm' then raise exception 'REHEARSAL: the help request text is wrong: % / %', r.title, r.body; end if;
  if (r.title || ' ' || r.body) ~ '[₹]|Rs\.?\s*[0-9]|lakh' then raise exception 'REHEARSAL: a help request must carry no figure'; end if;

  -- 3. the senior answers, three times: each answer tells the salesperson, never the senior
  before_a := public.zz_count(c.a); before_s := public.zz_count(c.s); before_m := public.zz_count(c.m);
  perform public.zz_as(c.s);
  perform public.incentive_assist_respond(c.order_id, true);
  perform public.incentive_assist_respond(c.order_id, false);
  perform public.incentive_assist_respond(c.order_id, true);
  perform public.zz_owner();
  if public.zz_count(c.a, 'incentive_help_answered') <> 3 then raise exception 'REHEARSAL: three answers should tell the salesperson three times, got %', public.zz_count(c.a, 'incentive_help_answered'); end if;
  if public.zz_count(c.s) <> before_s then raise exception 'REHEARSAL: the senior must not be told about their own answer'; end if;
  if not exists (select 1 from public.notifications n where n.user_id = c.a and n.title like 'Help confirmed: order %')
     or not exists (select 1 from public.notifications n where n.user_id = c.a and n.title like 'Help not confirmed: order %') then
    raise exception 'REHEARSAL: both outcomes should have been written';
  end if;
  -- answering the SAME way twice in a row changes nothing, so it tells nobody again
  perform public.zz_as(c.s);
  perform public.incentive_assist_respond(c.order_id, true);
  perform public.zz_owner();
  if public.zz_count(c.a, 'incentive_help_answered') <> 3 then raise exception 'REHEARSAL: repeating the same answer must not notify again'; end if;

  -- 4. the approver RETURNS the note: the salesperson is told, with the approver's own words
  perform public.zz_as(c.m);
  st := public.incentive_order_note_decide(c.order_id, false, 'please check the client kind');
  perform public.zz_owner();
  if public.zz_count(c.a, 'incentive_note_returned') <> 1 then raise exception 'REHEARSAL: a return should tell the salesperson once'; end if;
  select * into r from public.notifications n where n.user_id = c.a and n.type::text = 'incentive_note_returned';
  if r.body not like '%please check the client kind%' or r.entity_id is distinct from c.order_id then raise exception 'REHEARSAL: the return text should carry the approver''s words: %', to_jsonb(r); end if;
  if public.zz_count(c.m) <> 0 then raise exception 'REHEARSAL: the approver must not be told about their own action'; end if;

  -- 5. the salesperson sends it again with the same senior, whose answer stands: the senior is NOT asked a second time
  perform public.zz_as(c.a);
  st := public.incentive_order_note_save(c.order_id, 'zz', null, 0, null, c.s, true);
  perform public.zz_owner();
  if public.zz_count(c.s, 'incentive_help_requested') <> 1 then raise exception 'REHEARSAL: an answer that still stands must not be asked for again, got %', public.zz_count(c.s, 'incentive_help_requested'); end if;

  -- 6. the approver APPROVES: the salesperson is told what happens next, with no figure
  perform public.zz_as(c.m);
  st := public.incentive_order_note_decide(c.order_id, true, null);
  perform public.zz_owner();
  if st <> 'approved' then raise exception 'REHEARSAL: approve => approved, got %', st; end if;
  if public.zz_count(c.a, 'incentive_note_approved') <> 1 then raise exception 'REHEARSAL: an approval should tell the salesperson once'; end if;
  select * into r from public.notifications n where n.user_id = c.a and n.type::text = 'incentive_note_approved';
  if r.body !~ 'paid once the order has shipped' or (r.title || ' ' || r.body) ~ '[₹]|Rs\.?\s*[0-9]|lakh|%' then raise exception 'REHEARSAL: the approval text is wrong: %', to_jsonb(r); end if;

  -- no text it wrote carries a figure (the order number and the client's name taken out, no digit or money word is left)
  if exists (select 1 from public.notifications n where n.user_id in (c.a, c.s, c.m) and n.type::text like 'incentive\_%'
              and not public.zz_clean(n.title || ' ' || n.body, c.order_id)) then
    raise exception 'REHEARSAL: a text carries a figure: %', (select string_agg(n.title || ' / ' || n.body, ' | ')
      from public.notifications n where n.user_id in (c.a, c.s, c.m) and n.type::text like 'incentive\_%' and not public.zz_clean(n.title || ' ' || n.body, c.order_id));
  end if;

  -- totals: salesperson 3 answers + 1 return + 1 approval; senior 1 request; approver nothing
  if public.zz_count(c.a) <> 5 or public.zz_count(c.s) <> 1 or public.zz_count(c.m) <> 0 then
    raise exception 'REHEARSAL: totals wrong: salesperson %, senior %, approver %', public.zz_count(c.a), public.zz_count(c.s), public.zz_count(c.m);
  end if;

  -- every row is in the Incentives feed's four types and nothing else, addressed to a person and never to a task
  if exists (select 1 from public.notifications n where n.type::text like 'incentive\_%' and n.user_id in (c.a, c.s, c.m)
              and (n.type::text not in ('incentive_help_requested', 'incentive_help_answered', 'incentive_note_returned', 'incentive_note_approved') or n.task_id is not null)) then
    raise exception 'REHEARSAL: an unexpected row';
  end if;
end $t$;

-- ── Block 3: nobody is told about their own action, and a notification can never block the action ────
do $t$
declare c zz_ctx%rowtype; n_before int; v_status text;
begin
  select * into c from zz_ctx;

  -- the actor is the recipient: the return is written by the salesperson themselves (claims say so), so nobody is told
  n_before := public.zz_count(c.a, 'incentive_note_returned');
  perform set_config('request.jwt.claims', json_build_object('sub', c.a, 'role', 'authenticated')::text, true);
  update public.incentive_order_notes
     set status = 'returned', decided_by = c.m, decided_at = now(), decision_note = 'self', sales_month = null, sales_month_source = null
   where order_id = c.order_id;
  if public.zz_count(c.a, 'incentive_note_returned') <> n_before then raise exception 'REHEARSAL: a person must never be told about their own action'; end if;

  -- a block on the notifications table: the action still goes through, the row is simply not written
  alter table public.notifications add constraint zz_block check (type::text not like 'incentive\_%') not valid;
  n_before := public.zz_count(c.a, 'incentive_note_returned');
  perform set_config('request.jwt.claims', json_build_object('sub', c.m, 'role', 'authenticated')::text, true);
  update public.incentive_order_notes set status = 'submitted', decided_by = null, decided_at = null, decision_note = null where order_id = c.order_id;
  update public.incentive_order_notes
     set status = 'returned', decided_by = c.m, decided_at = now(), decision_note = 'blocked' where order_id = c.order_id;
  select status into v_status from public.incentive_order_notes where order_id = c.order_id;
  if v_status <> 'returned' then raise exception 'REHEARSAL: a failing notification must not stop the action'; end if;
  if public.zz_count(c.a, 'incentive_note_returned') <> n_before then raise exception 'REHEARSAL: the blocked row should not exist'; end if;
  alter table public.notifications drop constraint zz_block;

  -- the function and trigger are not reachable by a client role
  if has_function_privilege('anon', 'public.incentive_notes_notify()', 'execute') or has_function_privilege('authenticated', 'public.incentive_notes_notify()', 'execute') then
    raise exception 'REHEARSAL: the trigger function must be closed to clients';
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'incentive_order_notes_notify' and tgrelid = 'public.incentive_order_notes'::regclass and not tgisinternal) then
    raise exception 'REHEARSAL: the trigger is missing';
  end if;
end $t$;

-- ── Block 4: the phone-alert mute list ───────────────────────────────────────────────────────────────
do $t$
declare c zz_ctx%rowtype;
begin
  select * into c from zz_ctx;
  perform public.zz_owner();
  insert into public.push_preferences (user_id, muted_categories) values (c.a, array['incentive', 'sales']);
  update public.push_preferences set muted_categories = array['task','finance','order','asset','attendance_payroll','review','inventory','sales','incentive'] where user_id = c.a;
  perform public.zz_expect(format('update public.push_preferences set muted_categories = array[''bogus''] where user_id = %L', c.a), 'new row for relation');
  if (select pg_get_constraintdef(oid) from pg_constraint where conname = 'push_preferences_muted_categories_check' and conrelid = 'public.push_preferences'::regclass) not like '%incentive%' then
    raise exception 'REHEARSAL: the new mute list is not in place';
  end if;
end $t$;

drop function public.zz_expect(text, text);
drop function public.zz_as(uuid);
drop function public.zz_owner();
drop function public.zz_count(uuid, text);
drop function public.zz_clean(text, uuid);
select 'REHEARSAL OK' as result, coalesce((select string_agg(note, ' | ') from zz_notes), 'every check ran') as notes;
