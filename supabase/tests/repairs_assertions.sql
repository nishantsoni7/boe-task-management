-- Run inside the rolled-back rehearsal, right after 20271098000000_repairs.sql (see changelog/2026-12-31-repairs.md).
-- Every check raises on failure; the last line of output is the proof that all of them ran.
create temp table t (k text primary key, v uuid);
grant select on t to authenticated;
insert into t select 'admin', id from users where role = 'admin' and is_active limit 1;
insert into t select 'reporter', o.assigned_to from orders o join users u on u.id = o.assigned_to where u.role = 'member' and u.team = 'sales' and u.is_active group by 1, 2 limit 1;
insert into t select 'other', id from users u where role = 'member' and team = 'sales' and is_active and id <> (select v from t where k = 'reporter')
  and not public.resolve_permission(u.id, 'orders', 'view_all') limit 1;
insert into t select 'handler', id from users where role = 'manager' and team = 'operations' and is_active limit 1;
insert into t select 'approver', id from users where role = 'manager' and team = 'sales' and is_active limit 1;
insert into t select 'nobody', id from users where team = 'design' and is_active limit 1;
insert into employee_permission_overrides (user_id, module_id, action_id, allowed, granted_by)
select t.v, pm.id, pa.id, true, (select v from t where k = 'admin') from t
join permission_modules pm on pm.module_key = 'repairs'
join permission_actions pa on (t.k in ('reporter', 'other') and pa.action_key in ('view', 'create'))
  or (t.k = 'handler' and pa.action_key in ('view', 'edit')) or (t.k = 'approver' and pa.action_key in ('view', 'approve'));
insert into t select 'order', o.id from orders o join order_product_codes c on c.order_id = o.id
  where o.assigned_to = (select v from t where k = 'reporter') limit 1;
insert into t select 'product', c.id from order_product_codes c where c.order_id = (select v from t where k = 'order') order by boe_sequence limit 1;
insert into t select 'old', i.draft_id from clickup_order_items i join clickup_draft_orders d on d.id = i.draft_id and d.status = 'dispatched' where i.quantity > 1 and i.image_path is not null limit 1;
insert into t select 'oldproduct', id from clickup_order_items where draft_id = (select v from t where k = 'old') and quantity > 1 and image_path is not null limit 1;
insert into storage.objects (bucket_id, name, metadata)
select 'repair-media', t.v || '/' || x.f, jsonb_build_object('mimetype', x.m) from t, (values ('a.jpg', 'image/jpeg'), ('b.mp4', 'video/mp4'), ('c.jpg', 'image/jpeg')) x(f, m)
where t.k in ('reporter', 'handler');

create function pg_temp.u(p text) returns uuid language sql as $$ select v from t where k = p $$;
create function pg_temp.be(p text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true); end $$;
create function pg_temp.ok(p boolean, p_what text) returns void language plpgsql as $$
begin if p is not true then raise exception 'CHECK FAILED: %', p_what; end if; perform set_config('t.n', (coalesce(nullif(current_setting('t.n', true), ''), '0')::int + 1)::text, true); end $$;
create function pg_temp.refused(p_sql text, p_like text) returns void language plpgsql as $$
begin
  begin execute p_sql; exception when others then
    if sqlerrm not ilike '%' || p_like || '%' then raise exception 'CHECK FAILED: wrong refusal "%" for %', sqlerrm, p_sql; end if;
    perform pg_temp.ok(true, ''); return; end;
  raise exception 'CHECK FAILED: allowed: %', p_sql;
end $$;

do $$ begin perform pg_temp.ok(count(*) = 10 and bool_and(v is not null), 'fixtures') from t; end $$;
set local role authenticated;
do $$
declare
  v_id uuid; v_old uuid; v_ver int; n int; r record; v_vendor uuid;
begin
  -- somebody with no access
  perform pg_temp.be('nobody');
  perform pg_temp.ok((select count(*) from public.repair_orders('')) <= (select count(*) from orders), 'no old orders without access');
  perform pg_temp.ok(not exists (select 1 from public.repair_orders('') where kind = 'old'), 'old orders closed');
  perform pg_temp.ok(not exists (select 1 from public.repair_people()), 'people closed');
  perform pg_temp.refused(format('select public.repair_report(''old'', %L, %L, null, ''Pune'', 1, ''x'', null)', pg_temp.u('old'), pg_temp.u('oldproduct')), 'row-level security');

  -- report
  perform pg_temp.be('reporter');
  perform pg_temp.ok(exists (select 1 from public.repair_orders('') where kind = 'old'), 'old orders offered');
  perform pg_temp.ok((select count(*) from public.repair_products('boe', pg_temp.u('order'))) > 0, 'products of an order');
  perform pg_temp.ok((select count(*) from public.repair_products('old', pg_temp.u('old'))) > 0, 'products of an old order');
  v_id := public.repair_report('boe', pg_temp.u('order'), pg_temp.u('product'), 'made up name', 'Pune', 1, ' Leg cracked ',
    array[pg_temp.u('reporter') || '/a.jpg', pg_temp.u('reporter') || '/b.mp4']);
  select * into r from repair_issues where id = v_id;
  perform pg_temp.ok(r.product_code ~ '^[0-9]+-BE[0-9]{4}$' and r.product_name <> 'made up name' and r.image_bucket = 'order-files', 'copied from the order');
  perform pg_temp.ok(r.reported_by = auth.uid() and r.status = 'to_plan' and r.problem = 'Leg cracked' and r.version = 0, 'a new issue');
  perform pg_temp.ok((select array_agg(is_video order by created_at) from repair_media where issue_id = v_id) = '{f,t}', 'photo then video');
  perform pg_temp.refused(format('select public.repair_report(''boe'', %L, %L, null, ''Pune'', 99999, ''x'', null)', pg_temp.u('order'), pg_temp.u('product')), 'has only');
  perform pg_temp.refused(format('select public.repair_report(''boe'', %L, %L, null, ''Pune'', 1, ''x'', null)', pg_temp.u('order'), pg_temp.u('oldproduct')), 'not on this order');
  perform pg_temp.refused(format('select public.repair_report(''boe'', %L, %L, null, ''Pune'', 1, ''x'', array[%L])', pg_temp.u('order'), pg_temp.u('product'), pg_temp.u('handler') || '/c.jpg'), 'did not finish uploading');
  perform pg_temp.refused(format('insert into repair_issues (order_id, product_name, city, pieces, problem, image_path) values (%L, ''x'', ''x'', 1, ''x'', ''x'')', pg_temp.u('order')), 'permission denied');
  perform pg_temp.refused(format('update repair_issues set status = ''resolved'' where id = %L', v_id), 'permission denied');
  perform pg_temp.refused(format('select public.repair_plan(%L, 0, ''team'', null, null, ''x'', current_date + 5, 0, false)', v_id), 'do not have access');
  v_old := public.repair_report('old', pg_temp.u('old'), pg_temp.u('oldproduct'), null, 'Goa', 1, 'Rust', null);
  perform pg_temp.ok((select image_bucket from repair_issues where id = v_old) = 'clickup-draft-files', 'old order picture');
  perform pg_temp.ok(public.repair_contact(v_id) is null, 'the client contact is for handlers');
  perform pg_temp.ok(not exists (select 1 from public.repair_waiting()), 'nothing waits on the reporter');

  -- another salesperson sees neither
  perform pg_temp.be('other');
  perform pg_temp.ok(not exists (select 1 from repair_issues), 'other salesperson sees nothing');
  perform pg_temp.ok(not exists (select 1 from repair_media) and not exists (select 1 from storage.objects where bucket_id = 'repair-media'), 'nor its photos');
  perform pg_temp.refused(format('select public.repair_comment(%L, ''hi'', null, null)', v_id), 'row-level security');
  perform pg_temp.refused(format('select public.repair_report(''boe'', %L, %L, null, ''Pune'', 1, ''x'', null)', pg_temp.u('order'), pg_temp.u('product')), 'row-level security');

  -- plan
  perform pg_temp.be('handler');
  perform pg_temp.ok((select count(*) from public.repair_waiting() where why = 'plan') = 2, 'both wait on the handler');
  perform pg_temp.ok((select count(*) from storage.objects where bucket_id = 'repair-media' and name like pg_temp.u('reporter') || '/%') = 2, 'handler opens only the sent photos');
  perform pg_temp.refused(format('select public.repair_plan(%L, 0, ''team'', null, null, ''x'', current_date - 5, 0, false)', v_id), 'today or a later');
  perform pg_temp.refused(format('select public.repair_plan(%L, 0, ''vendor'', null, null, ''x'', current_date + 5, 0, false)', v_id), 'Choose who');
  perform public.repair_plan(v_id, 0, 'vendor', null, '{"name":" Ramesh ","phone":"9000055511","skills":["Wood"],"brief":""}', 'Glue the leg', current_date + 5, 6500, true);
  select * into r from repair_issues where id = v_id;
  v_vendor := r.vendor_id;
  perform pg_temp.ok(r.status = 'approval' and r.approval_due and r.version = 1, 'waiting for approval');
  perform pg_temp.ok((select name || city || (brief is null) from repair_vendors where id = v_vendor) = 'RameshPunetrue', 'vendor saved in the issue city');
  perform pg_temp.refused(format('select public.repair_plan(%L, 1, ''team'', null, null, ''x'', current_date + 5, 0, false)', v_id), 'needs approval');
  perform pg_temp.refused(format('select public.repair_decide(%L, 1, true, null)', v_id), 'do not have access');
  perform pg_temp.refused(format('select public.repair_resolve(%L, 1, ''x'', null)', v_id), 'cannot be resolved');
  perform pg_temp.refused(format('select public.repair_plan(%L, 0, ''vendor'', null, ''{"name":"B","phone":"9000055511","skills":["Wood"]}'', ''x'', current_date + 5, 0, false)', v_old), 'already saved');
  -- a question does not hide the approval
  perform public.repair_comment(v_id, 'Is the client open that day?', pg_temp.u('reporter'), null);
  perform pg_temp.refused(format('select public.repair_comment(%L, ''x'', %L, null)', v_id, pg_temp.u('nobody')), 'cannot open Repairs');
  perform pg_temp.refused(format('select public.repair_comment(%L, '' '', null, null)', v_id), 'Write a comment');

  perform pg_temp.be('approver');
  perform pg_temp.ok((select why || who || cost from public.repair_waiting()) = (select 'approve' || full_name || '6500' from users where id = pg_temp.u('handler')), 'waits on the approver');
  perform pg_temp.refused(format('select public.repair_decide(%L, 0, true, null)', v_id), 'changed this issue');
  perform pg_temp.refused(format('select public.repair_decide(%L, 1, false, '' '')', v_id), 'Write a reason');
  perform public.repair_decide(v_id, 1, false, 'Too costly');
  perform pg_temp.ok(not exists (select 1 from public.repair_waiting()), 'leaves the approver');

  perform pg_temp.be('reporter');
  perform pg_temp.ok((select why from public.repair_waiting()) = 'asked', 'the question waits on the reporter');
  perform public.repair_comment(v_id, 'Yes', null, null);
  perform pg_temp.ok(not exists (select 1 from public.repair_waiting()), 'answered');

  perform pg_temp.be('handler');
  perform pg_temp.refused(format('select public.repair_plan(%L, 2, ''vendor'', %L, null, ''x'', current_date + 5, 0, false)', v_id, v_vendor), 'needs approval');
  perform public.repair_plan(v_id, 2, 'vendor', v_vendor, null, 'Glue the leg', current_date + 5, 5000, true);
  perform public.repair_comment(v_id, 'Fine for you?', pg_temp.u('approver'), null);
  perform pg_temp.be('approver');
  perform pg_temp.ok((select count(*) from public.repair_waiting()) = 1, 'one row, though asked twice');
  perform public.repair_decide(v_id, 3, true, 'Yes, match the polish');
  perform pg_temp.ok(not exists (select 1 from public.repair_waiting()), 'approving with a comment answers the question');

  perform pg_temp.be('handler');
  perform pg_temp.refused(format('select public.repair_plan(%L, 4, ''vendor'', %L, null, ''x'', current_date + 5, 9000, false)', v_id, v_vendor), 'approved cost was');
  perform public.repair_plan(v_id, 4, 'vendor', v_vendor, null, 'Glue the leg', current_date, 4500, false);
  perform pg_temp.ok((select why from public.repair_waiting() where id = v_id) = 'check', 'the finish date has come');
  perform public.repair_resolve(v_id, 5, 'All good', array[pg_temp.u('handler') || '/c.jpg']);
  perform pg_temp.ok((select status = 'resolved' and resolved_at is not null from repair_issues where id = v_id), 'resolved');
  perform pg_temp.refused(format('select public.repair_comment(%L, ''x'', %L, null)', v_id, pg_temp.u('reporter')), 'is resolved');
  perform pg_temp.ok((select array_agg(kind order by created_at) from repair_entries where issue_id = v_id and kind <> 'comment')
    = '{asked_approval,rejected,asked_approval,approved,changed,resolved}', 'the history');

  perform pg_temp.be('other');
  perform pg_temp.ok((select count(*) from public.repair_vendor_work() where vendor_id = v_vendor) = 1, 'everyone sees what a vendor did');
  update repair_vendors set brief = 'Good with legs' where id = v_vendor;
  perform pg_temp.ok((select brief from repair_vendors where id = v_vendor) = 'Good with legs', 'vendor changed');
  perform pg_temp.refused('delete from repair_vendors', 'permission denied');

  perform pg_temp.be('handler');
  perform public.repair_reopen(v_id, 6, 'Broke again');
  select * into r from repair_issues where id = v_id;
  perform pg_temp.ok(r.status = 'to_plan' and r.approved_cost is null and not r.approval_due, 'a fresh start');
  perform public.repair_resolve(v_old, 0, 'Client fixed it', null);
  perform pg_temp.ok(public.repair_contact(v_old) ? 'phone', 'contact for the handler');
end $$;
reset role;
do $$
declare v text;
begin
  -- notices: never to the actor, and only to people with access
  perform pg_temp.ok(not exists (select 1 from notifications n join repair_issues i on i.id = n.entity_id where n.user_id = pg_temp.u('nobody')), 'no notice without access');
  perform pg_temp.ok((select count(*) from notifications n join repair_issues i on i.id = n.entity_id where n.user_id = pg_temp.u('handler') and n.title like '%reported a repair%') = 2, 'the handler is told of each report');
  perform pg_temp.ok((select count(*) from notifications n join repair_issues i on i.id = n.entity_id where n.user_id = pg_temp.u('approver') and n.title like '%asks for your approval%') = 2, 'the approver is told twice');
  perform pg_temp.ok(exists (select 1 from notifications n join repair_issues i on i.id = n.entity_id where n.body like '₹6,500.%'), 'rupees written the Indian way');
  -- an Order can still be deleted
  update repair_issues set order_id = null where order_id is not null;
  -- access of every function
  select string_agg(p.oid::regprocedure::text, ', ') into v from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname ~ '^repairs?_' and has_function_privilege('anon', p.oid, 'execute');
  perform pg_temp.ok(v is null, 'anon may run ' || coalesce(v, ''));
  perform pg_temp.ok(not has_function_privilege('authenticated', 'public.repair_tell(uuid, uuid[], text, text)', 'execute'), 'repair_tell is internal');
end $$;
select 'REHEARSAL OK, ' || current_setting('t.n') || ' checks' as result;
