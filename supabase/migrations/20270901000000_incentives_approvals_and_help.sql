-- 20270901000000_incentives_approvals_and_help.sql
--
-- Sales Incentives, piece 3b: what the approver and the helping senior need.
-- Needs 20270831000000 and 20270831000100 (both applied to production on 29 Nov 2026).
--
-- THE DESIGN (owner, 29 Nov 2026)
--   * A senior named as the helper must CONFIRM the help (or say they did not help). Until they confirm, the help
--     counts for nothing: no reduced share for the junior, no credit for the senior. Declined = help ignored.
--   * An order whose help is still waiting for an answer cannot be APPROVED (the figure would move two people's pay
--     after the approval).
--   * The approver gets ONE read of everything waiting for them, across all months, with the facts they need to
--     check it (value, flags, who helped, how many earlier orders carry the same client name).
--   * The senior gets one read of the help requests waiting for them.
--
-- WHAT THIS CHANGES
--   incentive_order_notes          + assist_response, assist_responded_at (the senior's answer, and when)
--   incentive_order_note_save      the answer is kept only while the SAME senior is named
--   incentive_order_note_decide    refuses while the help has not been answered
--   incentive_order_facts          returns the two new columns (dropped and recreated: its result type grew)
--   incentive_assist_respond (NEW) the named senior answers: only they, only for a sent, unapproved note
--   incentive_approval_queue (NEW) approve_incentives only: every note with the approver, never their own sales
--   incentive_help_requests  (NEW) the signed-in senior's requests (waiting, and the last answered)
--
-- ROLLBACK (nothing else depends on it; no rows exist yet when it is applied):
--   drop function public.incentive_help_requests(), public.incentive_approval_queue(), public.incentive_assist_respond(uuid, boolean);
--   drop function public.incentive_order_facts(text, uuid);   then re-run its definition from 20270831000100
--   re-run the incentive_order_note_save and incentive_order_note_decide definitions from 20270831000100
--   alter table public.incentive_order_notes drop constraint incentive_order_notes_response_needs_helper,
--     drop constraint incentive_order_notes_assist_response_pair, drop column assist_response, drop column assist_responded_at;

do $dep$
begin
  if to_regclass('public.incentive_order_notes') is null
     or to_regprocedure('public.incentive_order_note_save(uuid, text, text, bigint, text, uuid, boolean)') is null
     or to_regprocedure('public.incentive_order_note_decide(uuid, boolean, text)') is null
     or to_regprocedure('public.incentive_order_facts(text, uuid)') is null
     or to_regprocedure('public.incentive_order_values(uuid)') is null
     or to_regprocedure('public.incentive_assert_assist(uuid, uuid, text)') is null then
    raise exception 'DEPENDENCY MISSING: apply 20270831000000 and 20270831000100 first';
  end if;
end $dep$;


-- ═══ 1. The senior's answer, on the note ═════════════════════════════════════════════════════════════

alter table public.incentive_order_notes
  add column assist_response     text check (assist_response is null or assist_response in ('confirmed', 'declined')),
  add column assist_responded_at timestamptz,
  add constraint incentive_order_notes_assist_response_pair check ((assist_response is null) = (assist_responded_at is null)),
  add constraint incentive_order_notes_response_needs_helper check (assist_response is null or assisted_by is not null);


-- ═══ 2. The two doors that learn about the answer (same bodies as 20270831000100, with the named edits) ═══

create or replace function public.incentive_order_note_save(
  p_order_id uuid, p_client_kind text, p_client_repeat text,
  p_short_payment_paise bigint, p_short_payment_note text,
  p_assisted_by uuid, p_submit boolean
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor      uuid := public.incentive_assert_entry();
  v_approver   boolean := public.actor_has_permission('incentives', 'approve_incentives');
  v_as_approver boolean;
  v_o          public.orders%rowtype;
  v_n          public.incentive_order_notes%rowtype;
  v_exists     boolean;
  v_kind       text := nullif(lower(btrim(p_client_kind)), '');
  v_repeat     text := nullif(btrim(p_client_repeat), '');
  v_short      bigint := coalesce(p_short_payment_paise, 0);
  v_short_note text := nullif(btrim(p_short_payment_note), '');
  v_status     text;
  v_assist_at  timestamptz;
  v_sub_at     timestamptz;
  v_dec_by     uuid;
  v_dec_at     timestamptz;
  v_dec_note   text;
  v_first      date;
  v_month      text;
  v_sm         text;
  v_sm_src     text;
  v_resp       text;
  v_resp_at    timestamptz;
begin
  -- WHO MAY ASK COMES FIRST. A refusal must never reveal anything about the Order or its salesperson
  -- (the rehearsal caught an earlier order of checks that told a person with no right whether the
  -- salesperson was on the scheme).
  if not v_approver and not public.actor_has_permission('incentives', 'edit') then
    raise exception 'INCENTIVE_FORBIDDEN: incentives.edit is required' using errcode = '42501';
  end if;
  select * into v_o from public.orders o where o.id = p_order_id and coalesce(o.is_test_data, false) = false;
  if not found then
    raise exception 'INCENTIVE_ORDER_NOT_FOUND: no such Order' using errcode = 'P0002';
  end if;
  -- An approver who is also this Order's salesperson acts as the salesperson on it: they cannot touch short
  -- payment, keep an approved note, or approve it (the approver's door refuses their own sale too).
  v_as_approver := v_approver and v_o.assigned_to is distinct from v_actor;
  if not v_as_approver and not public.actor_has_permission('incentives', 'edit') then
    raise exception 'INCENTIVE_FORBIDDEN: incentives.edit is required' using errcode = '42501';
  end if;
  if not v_as_approver and v_o.assigned_to is distinct from v_actor then
    raise exception 'INCENTIVE_NOT_YOUR_ORDER: you can enter details only for your own Orders' using errcode = '42501';
  end if;
  if v_o.assigned_to is null then
    raise exception 'INCENTIVE_NO_SALESPERSON: this Order has no salesperson, so it has no incentive' using errcode = '22023';
  end if;
  if v_o.status = 'cancelled' then
    raise exception 'INCENTIVE_ORDER_CANCELLED: a cancelled Order takes no part' using errcode = '22023';
  end if;
  if not exists (select 1 from public.incentive_profiles p where p.user_id = v_o.assigned_to and p.is_active) then
    raise exception 'INCENTIVE_NO_PROFILE: this Order''s salesperson is not on the incentive scheme' using errcode = '22023';
  end if;

  if v_kind is not null and v_kind !~ '^[a-z0-9_]{1,40}$' then
    raise exception 'INCENTIVE_KIND_NAME: a client kind is letters, digits and underscores, up to 40' using errcode = '22023';
  end if;
  if v_repeat is not null and v_repeat not in ('new', 'repeat') then
    raise exception 'INCENTIVE_REPEAT: new or repeat' using errcode = '22023';
  end if;
  if v_short < 0 then
    raise exception 'INCENTIVE_AMOUNT: short payment must be 0 or more paise' using errcode = '22023';
  end if;
  if v_short_note is not null and char_length(v_short_note) > 300 then
    raise exception 'INCENTIVE_NOTE_LENGTH: keep the short-payment note under 300 characters' using errcode = '22023';
  end if;

  -- Two first saves of the same Order would both find no row to lock; this serialises them.
  perform pg_advisory_xact_lock(hashtext('incentive_note:' || p_order_id::text));
  select * into v_n from public.incentive_order_notes n where n.order_id = p_order_id for update;
  v_exists := found;

  -- The month the help is judged in: the fixed month once approved, else where the Order would count now.
  select fa.first_advance into v_first from public.incentive_first_advance() fa where fa.order_id = p_order_id;
  v_month := coalesce(v_n.sales_month, to_char(coalesce(v_first, v_o.confirm_date), 'YYYY-MM'),
                      to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM'));
  perform public.incentive_assert_assist(v_o.assigned_to, p_assisted_by, v_month);
  -- The time help was asked for is recorded once, and again only if a different senior is named.
  v_assist_at := case
    when p_assisted_by is null then null
    when v_exists and v_n.assisted_by is not distinct from p_assisted_by then v_n.assist_requested_at
    else now()
  end;
  -- The senior's answer stays only while the SAME senior is named; naming another (or nobody) clears it.
  v_resp := case when p_assisted_by is not null and v_exists and v_n.assisted_by is not distinct from p_assisted_by then v_n.assist_response end;
  v_resp_at := case when v_resp is not null then v_n.assist_responded_at end;

  if v_as_approver then
    v_status := case when v_exists then v_n.status else 'draft' end;
  else
    if v_exists and v_n.status in ('submitted', 'approved') then
      raise exception 'INCENTIVE_NOTE_LOCKED: this is already with the approver; ask for it to be returned to change it'
        using errcode = '42501';
    end if;
    -- Short payment is a deduction from Accounts, not from the salesperson.
    if v_short <> coalesce(v_n.short_payment_paise, 0) or v_short_note is distinct from v_n.short_payment_note then
      raise exception 'INCENTIVE_SHORT_PAYMENT_APPROVER_ONLY: short payment is entered by the approver' using errcode = '42501';
    end if;
    v_status := case
      when coalesce(p_submit, false) then 'submitted'
      when v_exists and v_n.status = 'returned' then 'returned'
      else 'draft'
    end;
  end if;
  if v_status in ('submitted', 'approved') and v_kind is null then
    raise exception 'INCENTIVE_KIND_REQUIRED: choose the client kind before sending it for approval' using errcode = '22023';
  end if;
  -- An approver's change to an APPROVED note keeps it approved, so it must still be a note the engine can price:
  -- the client type must exist in the rules of its fixed month, and new/repeat stays fixed as resolved.
  if v_status = 'approved' then
    v_repeat := coalesce(v_repeat, case when v_o.lead_source = 'repeat_customer' then 'repeat' else 'new' end);
    perform public.incentive_assert_client_type(v_n.sales_month, v_kind, v_repeat);
    v_sm := v_n.sales_month;
    v_sm_src := v_n.sales_month_source;
  end if;

  v_sub_at := case
    when v_status = 'submitted' and (not v_exists or v_n.status is distinct from 'submitted') then now()
    when v_exists then v_n.submitted_at
    else null
  end;
  -- An approver who changes an approved note takes responsibility for it: the stamp becomes theirs.
  if v_status = 'approved' then
    v_dec_by := v_actor; v_dec_at := now(); v_dec_note := v_n.decision_note;
  elsif v_status = 'returned' then
    v_dec_by := v_n.decided_by; v_dec_at := v_n.decided_at; v_dec_note := v_n.decision_note;
  else
    v_dec_by := null; v_dec_at := null; v_dec_note := null;
  end if;

  insert into public.incentive_order_notes
    (order_id, client_kind, client_repeat, short_payment_paise, short_payment_note, assisted_by, assist_requested_at,
     status, entered_by, submitted_at, decided_by, decided_at, decision_note, sales_month, sales_month_source,
     assist_response, assist_responded_at)
  values
    (p_order_id, v_kind, v_repeat, v_short, v_short_note, p_assisted_by, v_assist_at,
     v_status, v_actor, v_sub_at, v_dec_by, v_dec_at, v_dec_note, v_sm, v_sm_src,
     v_resp, v_resp_at)
  on conflict (order_id) do update
    set client_kind         = excluded.client_kind,
        client_repeat       = excluded.client_repeat,
        short_payment_paise = excluded.short_payment_paise,
        short_payment_note  = excluded.short_payment_note,
        assisted_by         = excluded.assisted_by,
        assist_requested_at = excluded.assist_requested_at,
        status              = excluded.status,
        submitted_at        = excluded.submitted_at,
        decided_by          = excluded.decided_by,
        decided_at          = excluded.decided_at,
        decision_note       = excluded.decision_note,
        sales_month         = excluded.sales_month,
        sales_month_source  = excluded.sales_month_source,
        assist_response     = excluded.assist_response,
        assist_responded_at = excluded.assist_responded_at;

  perform public.incentive_log('note_saved', 'incentive_order_note', p_order_id::text,
    case when v_exists then to_jsonb(v_n) else null end,
    (select to_jsonb(n) from public.incentive_order_notes n where n.order_id = p_order_id), null);
  return v_status;
end;
$fn$;

create or replace function public.incentive_order_note_decide(p_order_id uuid, p_approve boolean, p_note text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor  uuid := public.incentive_assert_action('approve_incentives');
  v_o      public.orders%rowtype;
  v_n      public.incentive_order_notes%rowtype;
  v_note   text := nullif(btrim(p_note), '');
  v_first  date;
  v_month  text;
  v_src    text;
  v_repeat text;
  v_status text;
  v_val    record;
begin
  if p_approve is null then
    raise exception 'INCENTIVE_DECISION: say whether to approve or return it' using errcode = '22023';
  end if;
  select * into v_o from public.orders o where o.id = p_order_id and coalesce(o.is_test_data, false) = false;
  if not found then
    raise exception 'INCENTIVE_ORDER_NOT_FOUND: no such Order' using errcode = 'P0002';
  end if;
  -- Nobody decides on the incentive details of their own sale.
  if v_o.assigned_to is not distinct from v_actor then
    raise exception 'INCENTIVE_OWN_SALE: you cannot approve the incentive details of your own sale' using errcode = '42501';
  end if;
  if v_o.status = 'cancelled' then
    raise exception 'INCENTIVE_ORDER_CANCELLED: a cancelled Order takes no part' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('incentive_note:' || p_order_id::text));
  select * into v_n from public.incentive_order_notes n where n.order_id = p_order_id for update;
  if not found then
    raise exception 'INCENTIVE_NOTE_NOT_FOUND: nothing has been entered for this Order yet' using errcode = 'P0002';
  end if;
  if v_note is not null and char_length(v_note) > 500 then
    raise exception 'INCENTIVE_NOTE_LENGTH: keep the note under 500 characters' using errcode = '22023';
  end if;

  if p_approve then
    -- A returned note is waiting for the salesperson; it is approved after they send it again.
    if v_n.status not in ('submitted', 'draft') then
      raise exception 'INCENTIVE_NOT_APPROVABLE: only a note that is with the approver can be approved (this one is %)', v_n.status
        using errcode = '22023';
    end if;
    if v_n.client_kind is null then
      raise exception 'INCENTIVE_KIND_REQUIRED: the client kind is not chosen' using errcode = '22023';
    end if;
    -- The value must be known: no figure, or a commission answered "yes" without one, would overpay.
    select * into v_val from public.incentive_order_values(p_order_id);
    if v_val.product_value is null then
      raise exception 'INCENTIVE_NO_VALUE: the Order has no product value, so there is nothing to pay on' using errcode = '22023';
    end if;
    if v_val.commission_state = 'incomplete' then
      raise exception 'INCENTIVE_COMMISSION_INCOMPLETE: the PI says there is a middleman commission but gives no figure; complete it first'
        using errcode = '22023';
    end if;
    -- The month it will count in, FIXED from now on (until the note is returned).
    select fa.first_advance into v_first from public.incentive_first_advance() fa where fa.order_id = p_order_id;
    v_month := to_char(coalesce(v_first, v_o.confirm_date), 'YYYY-MM');
    if v_month is null then
      raise exception 'INCENTIVE_NO_SALE_DATE: the Order has no confirmed advance and no confirm date, so its month is unknown'
        using errcode = '22023';
    end if;
    v_src := case when v_first is not null then 'payment' else 'confirm_date' end;
    -- What the approval vouches for is fixed: new/repeat is resolved now, so a later change of the Order's lead
    -- source cannot flip the percentage of an approved Order.
    v_repeat := coalesce(v_n.client_repeat, case when v_o.lead_source = 'repeat_customer' then 'repeat' else 'new' end);
    perform public.incentive_assert_client_type(v_month, v_n.client_kind, v_repeat);
    if v_n.assisted_by is not null then
      if v_n.assisted_by = v_actor then
        raise exception 'INCENTIVE_ASSIST_OWN: you are the senior named on this Order, so you cannot approve it' using errcode = '42501';
      end if;
      -- The help is a figure that moves two people's pay: it must be answered before it is approved, so it cannot
      -- change afterwards. A declined help is simply ignored (the Order counts as unassisted).
      if v_n.assist_response is null then
        raise exception 'INCENTIVE_ASSIST_PENDING: the helping senior has not said yet whether they helped; wait for their answer' using errcode = '22023';
      end if;
      if v_n.assist_response = 'confirmed' then
        perform public.incentive_assert_assist(v_o.assigned_to, v_n.assisted_by, v_month);
      end if;
    end if;
    v_status := 'approved';
  else
    if v_note is null or char_length(v_note) < 3 then
      raise exception 'INCENTIVE_RETURN_NOTE: say what to fix, in a few words' using errcode = '22023';
    end if;
    if v_n.status not in ('submitted', 'approved') then
      raise exception 'INCENTIVE_NOT_RETURNABLE: only a note that is with the approver, or approved, can be returned (this one is %)', v_n.status
        using errcode = '22023';
    end if;
    v_status := 'returned';
  end if;

  -- Approved: the month and the resolved new/repeat are written down. Returned: the month is released.
  update public.incentive_order_notes
     set status = v_status, decided_by = v_actor, decided_at = now(), decision_note = v_note,
         client_repeat      = case when v_status = 'approved' then v_repeat else client_repeat end,
         sales_month        = case when v_status = 'approved' then v_month end,
         sales_month_source = case when v_status = 'approved' then v_src end
   where order_id = p_order_id;

  perform public.incentive_log(case when p_approve then 'note_approved' else 'note_returned' end,
    'incentive_order_note', p_order_id::text, to_jsonb(v_n),
    (select to_jsonb(n) from public.incentive_order_notes n where n.order_id = p_order_id), v_note);
  return v_status;
end;
$fn$;

-- The reader's result type grew (the senior's answer), so it is dropped and recreated: nothing depends on it.
drop function public.incentive_order_facts(text, uuid);

create or replace function public.incentive_order_facts(p_month text, p_user uuid default null)
returns table (
  order_id            uuid,
  order_number        text,
  client_name         text,
  salesperson_id      uuid,
  salesperson_name    text,
  status              text,
  -- The value the incentive is worked out on, before short payment: product value minus commission. Null when it
  -- cannot be known yet (no product value, or a commission answered "yes" without a figure).
  order_value_paise   bigint,
  -- 'pi_subtotal' (products minus discount, from the PI) or 'order_product_value' (the Order's own figure, which on
  -- a discounted Order is BEFORE discount: an approver should look).
  value_basis         text,
  -- null when nothing is wrong; 'no_value'; and, for people who may see commission only,
  -- 'commission_incomplete' or 'commission_unknown' (never answered: approvable, but worth a look).
  value_flag          text,
  -- The three below are null unless the caller may read the PI's commission (see WHO SEES WHAT).
  product_value_paise bigint,
  commission_paise    bigint,
  commission_state    text,
  short_payment_paise bigint,
  first_advance_date  date,
  advance_source      text,
  confirm_date        date,
  -- The month the Order counts in: the FIXED month once approved, else where it would count today.
  sales_month         text,
  live_sales_month    text,
  month_fixed         boolean,
  -- Approved, but the first advance / confirm date now points to a different month: Finance or Sales changed
  -- something after approval. The fixed month still counts; someone should look.
  month_drift         boolean,
  lead_source         text,
  is_repeat           boolean,
  client_kind         text,
  client_repeat       text,
  note_status         text,
  assisted_by         uuid,
  assist_requested_at timestamptz,
  -- The senior's answer: null = not answered yet, 'confirmed', or 'declined'. Help counts only when confirmed.
  assist_response     text,
  assist_responded_at timestamptz,
  decision_note       text,
  dispatched_on       date,
  order_created_at    timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
#variable_conflict use_column
declare
  v_actor uuid := public.incentive_assert_entry();
  v_all   boolean := public.actor_has_permission('incentives', 'view_all');
begin
  if not public.incentive_month_ok(p_month) then
    raise exception 'INCENTIVE_MONTH: months are written like 2026-12' using errcode = '22023';
  end if;
  if not v_all and not public.actor_has_permission('incentives', 'view') then
    raise exception 'INCENTIVE_FORBIDDEN: incentives.view is required' using errcode = '42501';
  end if;

  return query
  select
    o.id,
    o.display_number,
    o.client_name,
    o.assigned_to,
    u.full_name,
    o.status,
    -- THE VALUE (see incentive_order_values): product value minus commission, for everyone who may see the Order.
    case when v.product_value is null or v.commission_state = 'incomplete' then null
         else round((v.product_value - coalesce(v.commission, 0)) * 100)::bigint end,
    v.value_basis,
    case when v.product_value is null or v.commission_state = 'incomplete'
           then case when k.can and v.product_value is not null then 'commission_incomplete' else 'no_value' end
         when k.can and v.commission_state = 'unknown' then 'commission_unknown'
    end,
    -- Commission components: only for people who may read the PI's commission.
    case when k.can and v.product_value is not null then round(v.product_value * 100)::bigint end,
    case when k.can then round(coalesce(v.commission, 0) * 100)::bigint end,
    case when k.can then v.commission_state end,
    coalesce(n.short_payment_paise, 0),
    fa.first_advance,
    case when fa.first_advance is not null then 'payment'
         when o.confirm_date is not null then 'confirm_date'
         else null end,
    o.confirm_date,
    m.sales_month,
    m.live_month,
    n.sales_month is not null,
    n.sales_month is not null and m.live_month is distinct from n.sales_month,
    o.lead_source,
    case when n.client_repeat is not null then n.client_repeat = 'repeat'
         else coalesce(o.lead_source = 'repeat_customer', false) end,
    n.client_kind,
    n.client_repeat,
    n.status,
    n.assisted_by,
    n.assist_requested_at,
    n.assist_response,
    n.assist_responded_at,
    n.decision_note,
    (select max(l.dispatched_on) from public.order_dispatch_lots l where l.order_id = o.id and l.status = 'dispatched'),
    o.created_at
  from public.orders o
  left join public.incentive_order_values() v on v.order_id = o.id
  left join public.incentive_first_advance() fa on fa.order_id = o.id
  left join public.incentive_order_notes n on n.order_id = o.id
  left join public.users u on u.id = o.assigned_to
  cross join lateral (
    -- Orders' own rule for who may read a PI's commission, or incentives.view_all.
    select v_all or public.can_read_order_submission_commission(o.source_order_submission_id) as can
  ) k
  cross join lateral (
    select to_char(coalesce(fa.first_advance, o.confirm_date), 'YYYY-MM') as live_month,
           coalesce(n.sales_month, to_char(coalesce(fa.first_advance, o.confirm_date), 'YYYY-MM')) as sales_month
  ) m
  where coalesce(o.is_test_data, false) = false
    and m.sales_month = p_month
    and (p_user is null or o.assigned_to = p_user)
    and (v_all
         or o.assigned_to in (select s2.user_id from public.incentive_people_in_scope(v_actor, p_month) s2)
         or n.assisted_by = v_actor)
  order by coalesce(fa.first_advance, o.confirm_date), o.created_at, o.id;
end;
$fn$;


-- ═══ 3. The named senior answers ═════════════════════════════════════════════════════════════════════

-- Only the senior named on the note, only once the salesperson has SENT it, only until it is approved. "Not found"
-- and "not yours" are one answer, so nobody can probe which Orders have a help request.
create or replace function public.incentive_assist_respond(p_order_id uuid, p_confirm boolean)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor uuid := public.incentive_assert_action('view');
  v_o     public.orders%rowtype;
  v_n     public.incentive_order_notes%rowtype;
  v_first date;
  v_month text;
  v_resp  text;
begin
  if p_confirm is null then
    raise exception 'INCENTIVE_DECISION: say whether you helped' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('incentive_note:' || p_order_id::text));
  select * into v_n from public.incentive_order_notes n where n.order_id = p_order_id for update;
  if not found or v_n.assisted_by is distinct from v_actor then
    raise exception 'INCENTIVE_HELP_REQUEST_NOT_FOUND: there is no help request for you on this Order' using errcode = 'P0002';
  end if;
  select * into v_o from public.orders o where o.id = p_order_id and coalesce(o.is_test_data, false) = false;
  if not found then
    raise exception 'INCENTIVE_ORDER_NOT_FOUND: no such Order' using errcode = 'P0002';
  end if;
  if v_o.status = 'cancelled' then
    raise exception 'INCENTIVE_ORDER_CANCELLED: a cancelled Order takes no part' using errcode = '22023';
  end if;
  if v_n.status = 'approved' then
    raise exception 'INCENTIVE_NOTE_LOCKED: this is already approved; ask the approver to return it to change it' using errcode = '42501';
  end if;
  if v_n.status = 'draft' then
    raise exception 'INCENTIVE_HELP_NOT_ASKED_YET: the salesperson has not sent these details yet' using errcode = '22023';
  end if;
  if p_confirm then
    -- Confirming is held to the same rule as naming: you must lead the pod this junior belongs to in the sale's month.
    select fa.first_advance into v_first from public.incentive_first_advance() fa where fa.order_id = p_order_id;
    v_month := coalesce(to_char(coalesce(v_first, v_o.confirm_date), 'YYYY-MM'), to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM'));
    perform public.incentive_assert_assist(v_o.assigned_to, v_actor, v_month);
  end if;
  v_resp := case when p_confirm then 'confirmed' else 'declined' end;

  update public.incentive_order_notes
     set assist_response = v_resp, assist_responded_at = now()
   where order_id = p_order_id;

  perform public.incentive_log('help_answered', 'incentive_order_note', p_order_id::text, to_jsonb(v_n),
    (select to_jsonb(n) from public.incentive_order_notes n where n.order_id = p_order_id), null);
  return v_resp;
end;
$fn$;


-- ═══ 4. What waits for the approver ══════════════════════════════════════════════════════════════════

-- ONE read of every note with the approver, across all months, longest waiting first, with the facts needed to check
-- it. approve_incentives only (the door that approves asks the same). Never their own sales. Commission components
-- follow the reader's own rule: the PI's salesperson/reviewer/view_pi_commission, or incentives.view_all.
create or replace function public.incentive_approval_queue()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor uuid := public.incentive_assert_action('approve_incentives');
  v_all   boolean := public.actor_has_permission('incentives', 'view_all');
begin
  return coalesce((
    select jsonb_agg(x.j order by x.submitted_at, x.order_number)
    from (
      select n.submitted_at, o.display_number as order_number,
        jsonb_build_object(
          'order_id', o.id,
          'order_number', o.display_number,
          'client_name', o.client_name,
          'salesperson_id', o.assigned_to,
          'salesperson_name', u.full_name,
          'order_status', o.status,
          'order_value_paise', case when v.product_value is null or v.commission_state = 'incomplete' then null
                                    else round((v.product_value - coalesce(v.commission, 0)) * 100)::bigint end,
          'value_basis', v.value_basis,
          'value_flag', case when v.product_value is null then 'no_value'
                             when v.commission_state = 'incomplete' then 'commission_incomplete'
                             when v.commission_state = 'unknown' then 'commission_unknown' end,
          'product_value_paise', case when k.can and v.product_value is not null then round(v.product_value * 100)::bigint end,
          'commission_paise', case when k.can then round(coalesce(v.commission, 0) * 100)::bigint end,
          'commission_state', case when k.can then v.commission_state end,
          'short_payment_paise', n.short_payment_paise,
          'short_payment_note', n.short_payment_note,
          'client_kind', n.client_kind,
          'client_repeat', n.client_repeat,
          'resolved_repeat', coalesce(n.client_repeat, case when o.lead_source = 'repeat_customer' then 'repeat' else 'new' end),
          'lead_source', o.lead_source,
          -- does the rule set of the month it would count in know this client type? null when no rules are in force.
          'kind_known', case when public.incentive_rules_for(m.live_month) is null then null
                             else coalesce(jsonb_exists(public.incentive_rules_for(m.live_month) -> 'clientTypePctBp',
                                    n.client_kind || '_' || coalesce(n.client_repeat, case when o.lead_source = 'repeat_customer' then 'repeat' else 'new' end)), false) end,
          'assisted_by', n.assisted_by,
          'assisted_by_name', h.full_name,
          'assist_response', n.assist_response,
          'submitted_at', n.submitted_at,
          'first_advance_date', fa.first_advance,
          'advance_source', case when fa.first_advance is not null then 'payment' when o.confirm_date is not null then 'confirm_date' end,
          'live_sales_month', m.live_month,
          -- A hint for "new or repeat", never a rule: earlier orders with the same client name (trimmed, any case).
          'earlier_orders_same_client', (select count(*) from public.orders o2
                                          where o2.id <> o.id and coalesce(o2.is_test_data, false) = false and o2.status <> 'cancelled'
                                            and lower(btrim(o2.client_name)) = lower(btrim(o.client_name))
                                            and o2.created_at < o.created_at),
          'source_submission_id', o.source_order_submission_id
        ) as j
      from public.incentive_order_notes n
      join public.orders o on o.id = n.order_id
      left join public.users u on u.id = o.assigned_to
      left join public.users h on h.id = n.assisted_by
      left join public.incentive_order_values() v on v.order_id = o.id
      left join public.incentive_first_advance() fa on fa.order_id = o.id
      cross join lateral (select v_all or public.can_read_order_submission_commission(o.source_order_submission_id) as can) k
      cross join lateral (select to_char(coalesce(fa.first_advance, o.confirm_date), 'YYYY-MM') as live_month) m
      where n.status = 'submitted'
        and coalesce(o.is_test_data, false) = false
        and o.status <> 'cancelled'
        and o.assigned_to is distinct from v_actor
    ) x
  ), '[]'::jsonb);
end;
$fn$;


-- ═══ 5. What waits for the helping senior ════════════════════════════════════════════════════════════

-- The signed-in senior's own requests: the ones waiting for an answer, and the last twenty answered. Reads only what
-- the CALLER was named on (auth.uid()); nobody can ask for somebody else's. The value shown is the order value
-- (product value minus commission), never the commission itself.
create or replace function public.incentive_help_requests()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor  uuid := public.incentive_assert_action('view');
  v_senior boolean := exists (select 1 from public.incentive_profiles p where p.user_id = v_actor and p.is_active and p.role = 'senior');
begin
  if not v_senior then
    return jsonb_build_object('is_senior', false, 'requests', '[]'::jsonb, 'answered', '[]'::jsonb);
  end if;
  return jsonb_build_object(
    'is_senior', true,
    'requests', coalesce((
      select jsonb_agg(r.j order by r.at)
        from (
          select n.submitted_at as at, jsonb_build_object(
            'order_id', o.id, 'order_number', o.display_number, 'client_name', o.client_name,
            'salesperson_name', u.full_name, 'note_status', n.status,
            'order_value_paise', case when v.product_value is null or v.commission_state = 'incomplete' then null
                                      else round((v.product_value - coalesce(v.commission, 0)) * 100)::bigint end,
            'requested_at', n.assist_requested_at, 'submitted_at', n.submitted_at) as j
            from public.incentive_order_notes n
            join public.orders o on o.id = n.order_id
            left join public.users u on u.id = o.assigned_to
            left join public.incentive_order_values() v on v.order_id = o.id
           where n.assisted_by = v_actor and n.assist_response is null and n.status in ('submitted', 'returned')
             and coalesce(o.is_test_data, false) = false and o.status <> 'cancelled'
        ) r), '[]'::jsonb),
    'answered', coalesce((
      select jsonb_agg(r.j order by r.at desc)
        from (
          select n.assist_responded_at as at, jsonb_build_object(
            'order_id', o.id, 'order_number', o.display_number, 'client_name', o.client_name,
            'salesperson_name', u.full_name, 'note_status', n.status,
            'response', n.assist_response, 'responded_at', n.assist_responded_at) as j
            from public.incentive_order_notes n
            join public.orders o on o.id = n.order_id
            left join public.users u on u.id = o.assigned_to
           where n.assisted_by = v_actor and n.assist_response is not null
             and coalesce(o.is_test_data, false) = false
           order by n.assist_responded_at desc
           limit 20
        ) r), '[]'::jsonb)
  );
end;
$fn$;


-- ═══ 6. Grants ═══════════════════════════════════════════════════════════════════════════════════════

revoke all on function public.incentive_order_facts(text, uuid)            from public, anon;
grant execute on function public.incentive_order_facts(text, uuid)         to authenticated;
revoke all on function public.incentive_assist_respond(uuid, boolean)      from public, anon;
grant execute on function public.incentive_assist_respond(uuid, boolean)   to authenticated;
revoke all on function public.incentive_approval_queue()                   from public, anon;
grant execute on function public.incentive_approval_queue()                to authenticated;
revoke all on function public.incentive_help_requests()                    from public, anon;
grant execute on function public.incentive_help_requests()                 to authenticated;


-- ═══ 7. Self-check (runs with the migration; a failure aborts it) ═══════════════════════════════════════

do $check$
begin
  if (select count(*) from information_schema.columns
       where table_schema = 'public' and table_name = 'incentive_order_notes' and column_name in ('assist_response', 'assist_responded_at')) <> 2 then
    raise exception 'SELF-CHECK: the help answer columns are missing';
  end if;
  if has_table_privilege('anon', 'public.incentive_order_notes', 'select, insert, update, delete')
     or has_table_privilege('authenticated', 'public.incentive_order_notes', 'select, insert, update, delete') then
    raise exception 'SELF-CHECK: a client role can touch incentive_order_notes directly';
  end if;
  if has_function_privilege('anon', 'public.incentive_order_facts(text, uuid)', 'execute')
     or has_function_privilege('anon', 'public.incentive_assist_respond(uuid, boolean)', 'execute')
     or has_function_privilege('anon', 'public.incentive_approval_queue()', 'execute')
     or has_function_privilege('anon', 'public.incentive_help_requests()', 'execute') then
    raise exception 'SELF-CHECK: a door is open to anon';
  end if;
  if not has_function_privilege('authenticated', 'public.incentive_order_facts(text, uuid)', 'execute')
     or not has_function_privilege('authenticated', 'public.incentive_assist_respond(uuid, boolean)', 'execute')
     or not has_function_privilege('authenticated', 'public.incentive_approval_queue()', 'execute')
     or not has_function_privilege('authenticated', 'public.incentive_help_requests()', 'execute') then
    raise exception 'SELF-CHECK: a door is closed to signed-in users';
  end if;
  if exists (select 1
               from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname like 'incentive\_%' and p.prosecdef
                and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) as cfg where cfg like 'search_path=%')) then
    raise exception 'SELF-CHECK: every incentive definer function must pin its search_path';
  end if;
end $check$;
