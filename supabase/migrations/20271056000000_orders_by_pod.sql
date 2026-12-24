-- 20271056000000_orders_by_pod.sql
--
-- ORDER MANAGEMENT BY POD (owner, 24 Dec 2026).
--
--   SENIOR  sees their juniors' orders, PI drafts, payments and pending approvals. READ ONLY.
--   JUNIOR  sees the pod's other orders through pod_orders() / pod_order() only: no price, payment, approval, PI or file.
--   NOBODY  sees another pod. Admin, Operations, Finance and orders.view_all are unchanged.
--
-- THE POD LIST is the one the Incentives module already keeps (incentive_pods / incentive_pod_members); no second list.
-- An order follows its CURRENT salesperson, so moving a junior or an order moves the access with it. With no pod saved
-- this migration changes nothing for anybody.
--
-- A JUNIOR GETS NO ROW ACCESS. Row security hides rows, not columns, so a row would carry the price with it.
--
-- READ NEVER BECOMES WRITE. Every write door has its own check (PI owner, named reviewer, or a granted action) except
-- naming a PI or Order as the target of a payment; order_pod_payment_guard() closes that one for a pod-only reader.
--
-- No table, column or row changes: functions, policies and two triggers.
--
-- ROLLBACK: drop the triggers, policies and functions created here, then recreate can_view_order_unscoped (20270221000000),
--   can_view_order_submission (20260908000000) and salesperson_orders_dashboard() (20270508000000) from those files.

do $dep$
begin
  if to_regclass('public.incentive_pods') is null or to_regclass('public.incentive_pod_members') is null then
    raise exception 'DEPENDENCY MISSING: the incentive pod tables must exist';
  end if;
  if to_regprocedure('public.salesperson_orders_dashboard()') is null
     or to_regprocedure('public.order_dispatch_pieces(uuid)') is null then
    raise exception 'DEPENDENCY MISSING: salesperson_orders_dashboard() and order_dispatch_pieces(uuid) must exist';
  end if;
end $dep$;

-- ── Who is in my pod, this month (India) ─────────────────────────────────────

create function public.order_pod_juniors()
returns setof uuid
language sql stable security definer set search_path to 'public', 'pg_temp'
as $$
  select m.junior_id
    from public.incentive_pods p
    join public.incentive_pod_members m on m.pod_id = p.id
    join public.users u on u.id = p.senior_id and u.is_active and coalesce(u.is_deleted, false) = false
   where p.senior_id = auth.uid()
     and to_char(timezone('Asia/Kolkata', now()), 'YYYY-MM') between p.effective_from and coalesce(p.effective_to, '9999-12')
     and public.module_entry_open('orders')
$$;
comment on function public.order_pod_juniors() is
  'The signed-in senior''s juniors this month (India). Empty for everybody else.';

-- The senior and fellow juniors of the signed-in junior: whose orders pod_orders() may show.
create function public.order_pod_peers()
returns setof uuid
language sql stable security definer set search_path to 'public', 'pg_temp'
as $$
  select x.id
    from public.incentive_pod_members me
    join public.incentive_pods p on p.id = me.pod_id
    join public.users u on u.id = me.junior_id and u.is_active and coalesce(u.is_deleted, false) = false
   cross join lateral (
     select p.senior_id as id
     union
     select m.junior_id from public.incentive_pod_members m where m.pod_id = p.id) x
   where me.junior_id = auth.uid()
     and x.id <> auth.uid()
     and to_char(timezone('Asia/Kolkata', now()), 'YYYY-MM') between p.effective_from and coalesce(p.effective_to, '9999-12')
     and public.module_entry_open('orders')
$$;
comment on function public.order_pod_peers() is
  'The rest of the signed-in junior''s pod this month (India). Empty for everybody else. Gives no row access by itself.';

-- ── The senior: the two central read checks, and the rows themselves ─────────

create or replace function public.can_view_order_unscoped(p_order_id uuid)
returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp'
as $$
  select exists (
    select 1
      from public.orders o
     where o.id = p_order_id
       and public.module_entry_open('orders')
       and (
         exists (select 1 from public.users u where u.id = auth.uid() and u.role = 'admin')
         or exists (select 1 from public.users u where u.id = auth.uid() and u.team = 'operations')
         or o.requested_by = auth.uid()
         or o.assigned_to  = auth.uid()
         or public.resolve_permission(auth.uid(), 'orders', 'view_all')
         or coalesce(o.assigned_to, o.requested_by) in (select public.order_pod_juniors())
       )
  );
$$;

create or replace function public.can_view_order_submission(p_submission_id uuid)
returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp'
as $$
  select exists (
    select 1 from public.order_submissions s
    where s.id = p_submission_id
      and (
        s.created_by  = auth.uid()
        or s.submitted_by = auth.uid()
        or s.assigned_to  = auth.uid()
        or public.actor_has_module_permission('orders', 'approve_order')
        or (s.status in ('submitted', 'approved') and public.can_verify_pi_finance())
        -- An approved PI belongs to its Order's CURRENT salesperson; before that, to the PI's own.
        or case when s.order_id is not null
             then exists (select 1 from public.orders o where o.id = s.order_id
                             and coalesce(o.assigned_to, o.requested_by) in (select public.order_pod_juniors()))
             else coalesce(s.salesperson_id, s.submitted_by, s.created_by) in (select public.order_pod_juniors())
           end
      )
  );
$$;

create policy orders_pod_senior_select on public.orders for select to authenticated
  using (coalesce(assigned_to, requested_by) in (select public.order_pod_juniors()));

-- An approved PI is already read through its Order (order_submissions_confirmed_order_select).
create policy order_submissions_pod_senior_select on public.order_submissions for select to authenticated
  using (order_id is null and coalesce(salesperson_id, submitted_by, created_by) in (select public.order_pod_juniors()));

create policy order_activity_log_pod_senior_select on public.order_activity_log for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_activity_log.order_id
                    and coalesce(o.assigned_to, o.requested_by) in (select public.order_pod_juniors())));

-- A payment put on a junior's order or PI already follows it (can_read_payment_as_participant). This adds the ones the
-- junior submitted that are still waiting, unless they name a record outside the pod.
create function public.order_pod_payment_visible(p_payment_id uuid, p_submitted_by uuid)
returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp'
as $$
  select p_submitted_by in (select public.order_pod_juniors())
     and not exists (
       select 1 from (
         select a.order_id, a.order_submission_id from public.finance_payment_allocations a
          where a.payment_request_id = p_payment_id and a.status = 'active'
         union all
         select i.order_id, i.order_submission_id from public.finance_payment_allocation_intents i
          where i.payment_request_id = p_payment_id and i.status <> 'cancelled') t
        where (t.order_id is not null and not public.can_view_order_unscoped(t.order_id))
           or (t.order_submission_id is not null and not public.can_view_order_submission(t.order_submission_id)))
$$;

create policy finance_payment_requests_pod_senior_select on public.finance_payment_requests for select to authenticated
  using (public.order_pod_payment_visible(id, submitted_by));

-- The payment details and totals read through this copy of the payment policies: the same line, so a payment a senior sees
-- also says what it is for. The rest is the live body.
CREATE OR REPLACE FUNCTION public.received_payment_visible_to_actor(p_payment_request_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_actor uuid := auth.uid();
  v_pay   public.finance_payment_requests%rowtype;
begin
  if v_actor is null or p_payment_request_id is null then
    return false;
  end if;

  select * into v_pay from public.finance_payment_requests f where f.id = p_payment_request_id;
  if not found then
    return false;
  end if;

  return coalesce(
    -- finance_payment_requests_own_select
    v_pay.submitted_by = v_actor
    -- finance_payment_requests_pod_senior_select
    or public.order_pod_payment_visible(v_pay.id, v_pay.submitted_by)
    -- finance_payment_requests_admin_select
    or exists (select 1 from public.users u where u.id = v_actor and u.role = 'admin')
    -- finance_payment_requests_view_all_select
    or coalesce(public.resolve_permission(v_actor, 'finance', 'view_all'), false)
    -- finance_payment_requests_participant_select
    or coalesce(public.can_read_payment_as_participant(v_pay.id), false)
    -- finance_payment_requests_order_request_owner_select
    or (v_pay.order_request_id is not null and exists (
          select 1 from public.order_requests r
          where r.id = v_pay.order_request_id
            and (r.created_by = v_actor or r.requested_by = v_actor)))
    or (v_pay.order_id is not null and exists (
          select 1 from public.order_requests r
          where r.converted_order_id = v_pay.order_id
            and (r.created_by = v_actor or r.requested_by = v_actor)))
    -- finance_payment_requests_order_request_assignee_select
    or (v_pay.order_request_id is not null and exists (
          select 1 from public.order_requests r
          where r.id = v_pay.order_request_id
            and r.assigned_to = v_actor))
    or (v_pay.order_id is not null and exists (
          select 1 from public.order_requests r
          where r.converted_order_id = v_pay.order_id
            and r.assigned_to = v_actor)),
    false);
end;
$function$;

-- ── Seeing a record is not permission to put money on it ─────────────────────

create function public.order_pod_payment_guard()
returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp'
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null or not exists (select 1 from public.order_pod_juniors())
     or public.actor_has_module_permission('finance', 'allocate')
     or public.actor_has_module_permission('finance', 'approve')
     or public.actor_has_module_permission('orders', 'approve_order') then
    return new;
  end if;
  if exists (select 1 from public.orders o
              where o.id = new.order_id
                and coalesce(o.assigned_to, o.requested_by) in (select public.order_pod_juniors())
                and o.requested_by is distinct from v_actor)
     or exists (select 1 from public.order_submissions s
                 where s.id = new.order_submission_id
                   and coalesce(s.salesperson_id, s.submitted_by, s.created_by) in (select public.order_pod_juniors())
                   and s.created_by is distinct from v_actor
                   and s.submitted_by is distinct from v_actor
                   and s.assigned_to is distinct from v_actor) then
    raise exception 'ORDER_POD_VIEW_ONLY: this belongs to a junior in your pod. You can see it, but only they can record a payment on it.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger order_pod_payment_guard before insert on public.finance_payment_allocations
  for each row execute function public.order_pod_payment_guard();
create trigger order_pod_payment_guard before insert on public.finance_payment_allocation_intents
  for each row execute function public.order_pod_payment_guard();

-- ── Which pod view the screens draw ──────────────────────────────────────────

-- 'all' (sees every order: the pods, as a filter), 'senior' (their juniors), 'junior' (their pod's names), or 'none'.
create function public.order_pod_context()
returns jsonb
language sql stable security definer set search_path to 'public', 'pg_temp'
as $$
  with live as (
    select p.id, p.name, p.senior_id, p.senior_id = auth.uid() as leads
      from public.incentive_pods p
     where public.module_entry_open('orders')
       and to_char(timezone('Asia/Kolkata', now()), 'YYYY-MM') between p.effective_from and coalesce(p.effective_to, '9999-12')
  ), me as (
    select case
             when exists (select 1 from public.users u where u.id = auth.uid() and u.role = 'admin')
               or public.resolve_permission(auth.uid(), 'orders', 'view_all') then 'all'
             when exists (select 1 from public.order_pod_juniors()) then 'senior'
             when exists (select 1 from public.order_pod_peers()) then 'junior'
             else 'none' end as kind
  )
  select jsonb_build_object(
    'kind', me.kind,
    'pods', coalesce((
      select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'people', (
               select jsonb_agg(jsonb_build_object('id', u.id, 'name', u.full_name) order by (u.id = l.senior_id) desc, u.full_name)
                 from public.users u
                where u.id = l.senior_id
                   or u.id in (select m.junior_id from public.incentive_pod_members m where m.pod_id = l.id)))
             order by l.name)
        from live l
       where me.kind = 'all'
          or (me.kind = 'senior' and l.leads)
          or (me.kind = 'junior' and exists (select 1 from public.incentive_pod_members m
                                              where m.pod_id = l.id and m.junior_id = auth.uid()))), '[]'::jsonb))
    from me
$$;

-- ── The junior: a fixed list of columns, and nothing else ────────────────────
-- Adding a column here shows it to every junior. Never a price, payment, percentage, approval, note, contact or file name.

create function public.pod_orders()
returns table (order_id uuid, display_number text, client_name text, salesperson text, confirm_date date, due_date date,
               status text, in_production boolean, ordered numeric, dispatched numeric)
language sql stable security definer set search_path to 'public', 'pg_temp'
as $$
  select o.id, o.display_number, o.client_name, u.full_name, o.confirm_date, o.due_date, o.status,
         coalesce(o.production_alignment = 'aligned', false), p.ordered, p.dispatched
    from public.orders o
    left join public.users u on u.id = coalesce(o.assigned_to, o.requested_by)
    left join lateral public.order_dispatch_pieces(o.id) p on true
   where coalesce(o.assigned_to, o.requested_by) in (select public.order_pod_peers())
     and coalesce(o.is_test_data, false) = false
     and o.status <> 'cancelled'
$$;

create function public.pod_order(p_order_id uuid)
returns jsonb
language sql stable security definer set search_path to 'public', 'pg_temp'
as $$
  select to_jsonb(o) || jsonb_build_object('products', coalesce((
           select jsonb_agg(jsonb_build_object(
                    'name', i.product_name, 'size', i.dimensions, 'quantity', i.quantity,
                    'pictures', coalesce((select jsonb_agg(g.storage_path order by g.position)
                                            from public.order_submission_item_images g
                                           where g.item_id = i.id and g.role = 'representative'), '[]'::jsonb))
                  order by i.sort_order, i.id)
             from public.orders r
             join public.order_submission_items i on i.submission_id = r.source_order_submission_id
            where r.id = o.order_id), '[]'::jsonb))
    from public.pod_orders() o
   where o.order_id = p_order_id
$$;

-- A product picture of a pod order, by its exact name. The PI workbook sits in the same folder and is never matched.
create function public.can_view_pod_picture(p_name text)
returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp'
as $$
  select exists (
    select 1
      from public.order_submission_item_images g
      join public.orders o on o.source_order_submission_id = g.submission_id
     where g.submission_id = public.order_file_submission_id(p_name)
       and g.storage_path = p_name
       and g.role = 'representative'
       and o.status <> 'cancelled'
       and coalesce(o.assigned_to, o.requested_by) in (select public.order_pod_peers()))
$$;

create policy order_files_pod_picture_select on storage.objects for select to authenticated
  using (bucket_id = 'order-files' and public.can_view_pod_picture(name));

-- ── The salesperson dashboard, for one junior or the whole pod ───────────────
-- The live body (20270508000000 as amended) with the caller replaced by a list of people. No argument = as before.

drop function public.salesperson_orders_dashboard();

create function public.salesperson_orders_dashboard(p_person uuid default null, p_pod boolean default false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_actor      uuid := public.assert_order_submission_actor();
  -- Whose dashboard: the caller's own, one junior of theirs, or the caller and every junior.
  v_people     uuid[] := array[v_actor];
  v_now        timestamptz := now();
  v_today      date := timezone('Asia/Kolkata', now())::date;
  -- Inclusive month start, exclusive next-month start, in the business timezone.
  v_month_from date := date_trunc('month', timezone('Asia/Kolkata', now()))::date;
  v_month_to   date := (date_trunc('month', timezone('Asia/Kolkata', now())) + interval '1 month')::date;
  -- The previous calendar month, inclusive start; it ends where this month starts.
  v_prev_from  date := (date_trunc('month', timezone('Asia/Kolkata', now())) - interval '1 month')::date;
  v_result     jsonb;
begin
  if not public.module_entry_open('orders') then
    raise exception 'The Orders module is not open to this account' using errcode = '42501';
  end if;

  if not (
    public.is_eligible_order_assignee(v_actor)
    and not exists (select 1 from public.users u
                     where u.id = v_actor and (u.role = 'admin' or u.team = 'operations'))
  ) then
    return jsonb_build_object('applicable', false);
  end if;

  if p_pod then
    v_people := v_people || array(select public.order_pod_juniors());
  elsif p_person is not null and p_person <> v_actor then
    if p_person not in (select public.order_pod_juniors()) then
      raise exception 'ORDER_POD_NOT_YOURS: that person is not in your pod' using errcode = '42501';
    end if;
    v_people := array[p_person];
  end if;

  with confirmed as materialized (
    -- THE CONFIRMED-ORDER DEFINITION every Orders surface uses: a row in
    -- public.orders (it exists only once the PI was approved), not test data, not
    -- cancelled. Dispatched Orders are confirmed Orders and stay in the total.
    -- Orders cannot be deleted (orders_prevent_delete). One row per Order by
    -- construction: no PI version or payment row is joined here.
    select o.id, o.display_number, o.client_name, o.status, o.confirm_date, o.due_date,
           o.created_at, o.total_value, o.total_product_value,
           (select u.full_name from public.users u where p_pod and u.id = o.assigned_to) as person
      from public.orders o
     where o.assigned_to = any (v_people)
       and coalesce(o.is_test_data, false) = false
       and o.status <> 'cancelled'
  ),
  open_orders as materialized (
    select c.* from confirmed c where c.status <> 'dispatched'
  ),
  rev as (
    -- PRODUCT VALUE AFTER DISCOUNT, excl. GST and other charges — the same
    -- derivation as `rev` in orders_dashboard_summary() (20270221000000): the
    -- Order's own figure is the PI's gross; where the PI in force states a
    -- discount and the Order still carries that gross, the PI's after-discount
    -- subtotal is the product value. Each Order once, by its confirm_date.
    -- 20270508000000: this month AND last month, told apart by `this_month`.
    select c.id,
           (c.confirm_date >= v_month_from) as this_month,
           case
             when c.total_product_value is null or c.total_product_value = 'NaN'::numeric then null
             when coalesce(pi.d, 0) <> 0 and pi.g is not null and c.total_product_value = pi.g and pi.st is not null
               then pi.st
             else c.total_product_value end as pv,
           (coalesce(pi.d, 0) <> 0
             and not (pi.g is not null and c.total_product_value = pi.g and pi.st is not null)) as before_discount
      from confirmed c
      left join lateral (
        select s.gross_product_amount as g, s.discount_amount as d, s.subtotal_after_discount as st
          from public.order_submissions s
         where s.id = coalesce(
                 (select v.submission_id from public.order_pi_versions v
                   where v.order_id = c.id and v.status = 'approved'
                   order by v.version_number desc limit 1),
                 (select o2.source_order_submission_id from public.orders o2 where o2.id = c.id))) pi on true
     where c.confirm_date >= v_prev_from and c.confirm_date < v_month_to
  ),
  pending as (
    -- Submitted, awaiting the existing final order approval (status 'submitted';
    -- it becomes 'approved' with an Order at approval). Drafts, returned and
    -- rejected PIs are other statuses. A PI reserved for deletion is excluded.
    -- PI revisions of an existing Order, payment verification and advance
    -- exceptions are separate records and are not here.
    select s.id, s.draft_reference, s.client_name,
           coalesce(s.submitted_at, s.updated_at) as since,
           public.can_view_order_submission(s.id) as can_open,
           (select u.full_name from public.users u where p_pod and u.id = coalesce(s.salesperson_id, s.submitted_by, s.created_by)) as person
      from public.order_submissions s
     where s.salesperson_id = any (v_people)
       and s.status = 'submitted'
       and s.deletion_claim_token is null
  ),
  returned as (
    -- THE ONE DEFINITION (20270507000000), also read by the Modules card.
    select distinct on (t.submission_id) t.submission_id as id, t.reference as draft_reference, t.client_name, t.review_note,
           t.returned_at as since, t.returned_by as by_id,
           public.can_view_order_submission(t.submission_id) as can_open,
           (select u.full_name from public.order_submissions s join public.users u
               on u.id = coalesce(s.salesperson_id, s.submitted_by, s.created_by)
             where p_pod and s.id = t.submission_id) as person
      from unnest(v_people) w(who)
     cross join lateral public.order_submissions_returned_to(w.who) t
     order by t.submission_id
  ),
  rejected as (
    select s.id, s.draft_reference, s.client_name, s.review_note,
           s.rejected_at as since, s.rejected_by as by_id,
           public.can_view_order_submission(s.id) as can_open,
           (select u.full_name from public.users u where p_pod and u.id = coalesce(s.salesperson_id, s.submitted_by, s.created_by)) as person
      from public.order_submissions s
     where (s.salesperson_id = any (v_people) or s.submitted_by = any (v_people) or s.created_by = any (v_people))
       and s.status = 'rejected'
       and s.rejected_at >= v_now - interval '7 days'
       and s.deletion_claim_token is null
  ),
  pos as materialized (
    select c.id as order_id, public.order_advance_position(c.id) as pos
      from open_orders c
  ),
  advance as (
    -- The gate's own measure: verified advance short of 40% of the CURRENT Order
    -- value (shortfall > 0). Exactly 40% has no shortfall. Unverified, rejected
    -- and reversed payments are not in `verified`. An approved exception does NOT
    -- remove the Order: the actual verified figure decides. An Order with no
    -- recoverable total before GST has no percentage: it is counted, never given a fabricated one.
    select c.id, c.display_number, c.client_name, c.status, c.confirm_date, c.person,
           (p.pos ->> 'verified')::numeric as verified,
           -- The helper's OWN truncated percentage (verified ÷ total BEFORE GST, #281 / 20270226000000): this
           -- list divides by nothing, so the rule has exactly one definition.
           (p.pos ->> 'percent')::numeric as percent,
           -- 20270508000000: the rupees still needed to reach 40%, the helper's own figure.
           (p.pos ->> 'shortfall')::numeric as shortfall,
           (jsonb_typeof(p.pos -> 'exception') = 'object') as exception_approved
      from open_orders c join pos p on p.order_id = c.id
     where coalesce((p.pos ->> 'value_known')::boolean, false)
       and coalesce((p.pos ->> 'shortfall')::numeric, 0) > 0
  ),
  ff as (
    -- Fabric and finish, each on its own: the newest recorded event, or — for an
    -- Order created since tracking began — "no approval recorded" (required, not
    -- given). Only 'fully_approved' is complete; an uploaded screenshot is not.
    -- An Order older than tracking with NO record is ambiguous history, not a
    -- confirmed pending: it is counted separately and never listed as pending.
    -- (There is no explicit "not applicable" state in the approval log.)
    select c.id, c.display_number, c.client_name, c.status, c.confirm_date,
           case when c.confirm_date is null then null else v_today - c.confirm_date end as days_since,
           k.kind,
           coalesce(k.recorded_status,
                    case when c.created_at >= (select st.fabric_finish_tracking_from
                                                 from public.orders_dashboard_settings st where st.id)
                         then 'no_approval_recorded' end) as effective_status
      from open_orders c
     cross join lateral (
       select kinds.kind,
              (select e.status from public.order_approval_events e
                where e.order_id = c.id and e.approval_kind = kinds.kind
                order by e.created_at desc, e.id desc limit 1) as recorded_status
         from (values ('fabric'), ('finish')) as kinds(kind)) k
  ),
  ff_orders as (
    select f.id, f.display_number, f.client_name, f.status, f.confirm_date, max(f.days_since) as days_since,
           jsonb_agg(f.kind order by f.kind)
             filter (where f.effective_status is not null and f.effective_status <> 'fully_approved') as pending_kinds,
           jsonb_agg(jsonb_build_object('kind', f.kind, 'status', f.effective_status) order by f.kind)
             filter (where f.effective_status is not null and f.effective_status <> 'fully_approved') as pending_items,
           -- NO RECORD AT ALL on an order that predates tracking: the status is UNKNOWN. It is not
           -- approved and it is not "not applicable"; it is said, and listed apart from the pending.
           coalesce(jsonb_agg(f.kind order by f.kind) filter (where f.effective_status is null), '[]'::jsonb) as unknown_kinds
      from ff f
     group by f.id, f.display_number, f.client_name, f.status, f.confirm_date
  ),
  ready as (
    -- The Order's own status, set by the existing workflow (running →
    -- ready_for_dispatch, by Operations or an admin). Nothing is inferred.
    -- 20270508000000: when it last moved to ready_for_dispatch, from the
    -- status_changed entry the Order page writes; null when there is none.
    select c.id, c.display_number, c.client_name, c.status, c.due_date, c.person,
           (select max(a.created_at)
              from public.order_activity_log a
             where a.order_id = c.id and a.event_type = 'status_changed'
               and a.payload ->> 'to' = 'ready_for_dispatch') as ready_since
      from open_orders c
     where c.status = 'ready_for_dispatch'
  )
  select jsonb_build_object(
    'applicable', true,
    'today', v_today,
    'now', v_now,
    'month_from', v_month_from,
    'total_orders', (select count(*) from confirmed),
    'revenue', jsonb_build_object(
      'amount', coalesce((select sum(pv) from rev where this_month), 0),
      'orders', (select count(*) from rev where this_month and pv is not null),
      'no_product_value', (select count(*) from rev where this_month and pv is null),
      'before_discount', (select count(*) from rev where this_month and before_discount)),
    -- 20270508000000: the previous calendar month, by the same rule.
    'revenue_last_month', jsonb_build_object(
      'month_from', v_prev_from,
      'amount', coalesce((select sum(pv) from rev where not this_month), 0),
      'orders', (select count(*) from rev where not this_month and pv is not null),
      'no_product_value', (select count(*) from rev where not this_month and pv is null),
      'before_discount', (select count(*) from rev where not this_month and before_discount)),
    'pending_total', (select count(*) from pending),
    'pending', coalesce((
      select jsonb_agg(jsonb_build_object(
               'submission_id', p.id, 'reference', p.draft_reference, 'client_name', p.client_name,
               'since', p.since, 'waiting_seconds', greatest(extract(epoch from (v_now - p.since)), 0),
               'can_open', p.can_open, 'person', p.person)
             order by p.since asc, p.id)
        from pending p), '[]'::jsonb),
    'returned_total', (select count(*) from returned),
    'returned', coalesce((
      select jsonb_agg(jsonb_build_object(
               'submission_id', r.id, 'reference', r.draft_reference, 'client_name', r.client_name,
               'note', r.review_note, 'by_name', u.full_name, 'since', r.since,
               'waiting_seconds', greatest(extract(epoch from (v_now - coalesce(r.since, v_now))), 0),
               'can_open', r.can_open, 'person', r.person)
             order by r.since asc nulls last, r.id)
        from returned r left join public.users u on u.id = r.by_id), '[]'::jsonb),
    'rejected_total', (select count(*) from rejected),
    'rejected', coalesce((
      select jsonb_agg(jsonb_build_object(
               'submission_id', r.id, 'reference', r.draft_reference, 'client_name', r.client_name,
               'note', r.review_note, 'by_name', u.full_name, 'since', r.since,
               'waiting_seconds', greatest(extract(epoch from (v_now - r.since)), 0),
               'can_open', r.can_open, 'person', r.person)
             order by r.since desc, r.id)
        from rejected r left join public.users u on u.id = r.by_id), '[]'::jsonb),
    'advance', coalesce((
      select jsonb_agg(jsonb_build_object(
               'order_id', a.id, 'display_number', a.display_number, 'client_name', a.client_name,
               'status', a.status, 'verified', a.verified, 'percent', a.percent, 'shortfall', a.shortfall,
               'exception_approved', a.exception_approved, 'person', a.person, 'confirm_date', a.confirm_date,
               'days_since_confirmation', case when a.confirm_date is null then null else v_today - a.confirm_date end)
             order by a.percent asc, a.confirm_date asc nulls last, a.display_number)
        from advance a), '[]'::jsonb),
    -- ORDERS WHOSE ADVANCE CANNOT BE CHECKED (no total before GST is recoverable): LISTED, not merely counted, so they
    -- never read as cleared and never vanish behind a number. Oldest confirmation first, like the lists beside it.
    'advance_unchecked', coalesce((
      select jsonb_agg(jsonb_build_object(
               'order_id', c.id, 'display_number', c.display_number, 'client_name', c.client_name,
               'status', c.status, 'person', c.person, 'confirm_date', c.confirm_date)
             order by c.confirm_date asc nulls last, c.display_number)
        from open_orders c join pos p on p.order_id = c.id
       where not coalesce((p.pos ->> 'value_known')::boolean, false)), '[]'::jsonb),
    'fabric_finish', coalesce((
      select jsonb_agg(jsonb_build_object(
               'order_id', f.id, 'display_number', f.display_number, 'client_name', f.client_name,
               'status', f.status, 'confirm_date', f.confirm_date,
               'days_since_confirmation', f.days_since, 'over_15_days', coalesce(f.days_since > 15, false),
               'pending', f.pending_items, 'unknown', f.unknown_kinds)
             order by f.confirm_date asc nulls last, f.display_number)
        from ff_orders f where f.pending_kinds is not null), '[]'::jsonb),
    'fabric_finish_unknown', coalesce((
      select jsonb_agg(jsonb_build_object(
               'order_id', f.id, 'display_number', f.display_number, 'client_name', f.client_name,
               'status', f.status, 'confirm_date', f.confirm_date,
               'days_since_confirmation', f.days_since, 'unknown', f.unknown_kinds)
             order by f.confirm_date asc nulls last, f.display_number)
        from ff_orders f where f.pending_kinds is null and jsonb_array_length(f.unknown_kinds) > 0), '[]'::jsonb),
    'ready_for_dispatch', coalesce((
      select jsonb_agg(jsonb_build_object(
               'order_id', r.id, 'display_number', r.display_number, 'client_name', r.client_name,
               'status', r.status, 'person', r.person, 'planned_dispatch_date', r.due_date,
               'ready_since', r.ready_since,
               'ready_days', case when r.ready_since is null then null
                                  else v_today - timezone('Asia/Kolkata', r.ready_since)::date end)
             order by r.due_date asc nulls last, r.display_number)
        from ready r), '[]'::jsonb))
  into v_result;

  return v_result;
end;
$function$;

-- ── Who may call what ────────────────────────────────────────────────────────

revoke all on function public.order_pod_juniors(), public.order_pod_peers(), public.order_pod_payment_visible(uuid, uuid),
  public.order_pod_payment_guard(), public.order_pod_context(), public.pod_orders(), public.pod_order(uuid),
  public.can_view_pod_picture(text), public.salesperson_orders_dashboard(uuid, boolean) from public, anon;
grant execute on function public.order_pod_juniors(), public.order_pod_peers(), public.order_pod_payment_visible(uuid, uuid),
  public.order_pod_context(), public.pod_orders(), public.pod_order(uuid), public.can_view_pod_picture(text),
  public.salesperson_orders_dashboard(uuid, boolean) to authenticated;
revoke all on function public.order_pod_payment_guard() from authenticated;

notify pgrst, 'reload schema';
