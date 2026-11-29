-- 20270831000100_incentives_orders_and_facts.sql
--
-- Sales Incentives, piece 2 of 6 (part 2 of 2): what Orders does not hold, the approval of it, and the reader
-- of BOE One's own Orders. Needs 20270831000000 (the module, its permissions and the tables).
--
-- THE DESIGN (owner, 29 Nov 2026)
--   * Incentives read BOE One's Orders live. Nothing is typed twice and the PI form and the Orders module are
--     NOT changed.
--   * The value that counts is the Orders "Product Value" (products minus discount) MINUS the middleman
--     commission. Fabric, packing, transport and GST never count. Short payment, when entered, comes off too.
--   * The sale's month is the month of the FIRST ADVANCE Finance has confirmed (earliest payment_date of a
--     verified, active allocation to the Order); when no payment is on record the Order's confirm_date.
--     THE MONTH IS FIXED WHEN THE NOTE IS APPROVED (sales_month on the note) and the reader returns the fixed
--     month from then on, so a Finance correction, a re-used payment or an edited date can never move an
--     approved Order into another month (and so re-price the band and cap of every other Order in both).
--     The reader still says what the live month would be, and flags the difference (month_drift).
--   * The salesperson enters the client kind and "assisted by" for their own orders; an approver (explicit
--     grant) verifies and approves it. Nobody approves their own sale, and an approver who is also the
--     salesperson of an Order acts as a salesperson on it.
--   * "Assisted by" is for a JUNIOR who is a member of a pod in the sale's month, and the named senior must be
--     the senior of that pod (spec 4.7). Nobody can name themselves, and the named senior cannot approve it.
--   * Approval FIXES what it vouches for: the month, and the resolved new/repeat (a later change of the Order's
--     lead source cannot flip an approved Order's percentage). It is refused while the Order has no value or a
--     middleman commission that was answered "yes" without a figure, and when the rules in force for the month
--     have no such client type.
--
-- SHAPE
--   incentive_order_notes   one row per Order the incentive module has a note about: client kind, new/repeat
--                           correction, short payment, assisted-by + when asked, the fixed month, and where it
--                           stands: draft -> submitted -> approved, or returned (with the approver's words) -> submitted.
--   incentive_first_advance()   internal: the first confirmed advance of every Order, in one pass.
--   incentive_order_values(order)  internal: the value of every Order (or one), its commission and what is
--                           known about it. ONE definition, read by the approver's door and by the reader.
--   incentive_rules_for(month) / incentive_assert_client_type / incentive_assert_assist   internal checks shared
--                           by both doors.
--   incentive_order_note_save   the salesperson's door (and an approver's: they may also set short payment).
--   incentive_order_note_decide the approver's door: approve, or return with a note.
--   incentive_order_facts       THE READER: one row per Order of the month with everything the engine needs.
--
-- WHAT THE READER RETURNS IS SOURCE DATA, NOT AN ANSWER. The engine (src/lib/incentive) turns it into an
-- incentive; the client type it is given is  client_kind || '_' || (repeat | new),  e.g. kind "x" + repeat is the
-- type "x_repeat" (the rules name their types the same way).
--
-- WHO SEES WHAT. incentives.view_all: every Order. incentives.view: your own Orders, the Orders of the juniors of
-- a pod you lead that month, and the Orders you were named on as the assisting senior. Nothing else.
-- COMMISSION follows Orders' own rule (can_read_order_submission_commission: the PI's salesperson, its reviewer,
-- orders.view_pi_commission) or incentives.view_all. For everyone else the reader returns only the order value
-- (product value minus commission), never the product value, the commission, or whether there is one.
--
-- ACCESS. incentive_order_notes is closed like the other tables (RLS on, no policy, no grant); the functions
-- below are the only door and each re-checks the caller.
--
-- ROLLBACK:
--   drop function public.incentive_order_facts(text, uuid), public.incentive_order_note_decide(uuid, boolean, text),
--     public.incentive_order_note_save(uuid, text, text, bigint, text, uuid, boolean),
--     public.incentive_assert_assist(uuid, uuid, text), public.incentive_assert_client_type(text, text, text),
--     public.incentive_rules_for(text), public.incentive_order_values(uuid), public.incentive_first_advance();
--   drop table public.incentive_order_notes;

do $dep$
begin
  if to_regclass('public.incentive_profiles') is null or to_regclass('public.incentive_rule_versions') is null
     or to_regprocedure('public.incentive_assert_entry()') is null
     or to_regprocedure('public.incentive_assert_action(text)') is null then
    raise exception 'DEPENDENCY MISSING: apply 20270831000000_incentives_foundation first';
  end if;
  if to_regclass('public.orders') is null or to_regclass('public.order_submissions') is null
     or to_regclass('public.order_submission_middleman_commissions') is null
     or to_regclass('public.finance_payment_allocations') is null
     or to_regclass('public.finance_payment_requests') is null
     or to_regclass('public.order_dispatch_lots') is null
     or to_regprocedure('public.finance_payment_status_is_verified(text)') is null then
    raise exception 'DEPENDENCY MISSING: Orders and Finance tables the reader reads';
  end if;
end $dep$;


-- ═══ 1. The note ═════════════════════════════════════════════════════════════════════════════════════

create table public.incentive_order_notes (
  order_id            uuid primary key references public.orders(id) on delete cascade,
  -- Rule data: which kinds exist lives in the rule version, so the table only keeps the name.
  client_kind         text check (client_kind is null or client_kind ~ '^[a-z0-9_]{1,40}$'),
  -- null = follow the Order's lead source (repeat_customer = repeat, anything else = new).
  client_repeat       text check (client_repeat is null or client_repeat in ('new', 'repeat')),
  short_payment_paise bigint not null default 0 check (short_payment_paise >= 0),
  short_payment_note  text check (short_payment_note is null or char_length(short_payment_note) <= 300),
  assisted_by         uuid references public.users(id),
  assist_requested_at timestamptz,
  status              text not null default 'draft' check (status in ('draft', 'submitted', 'approved', 'returned')),
  entered_by          uuid references public.users(id),
  submitted_at        timestamptz,
  decided_by          uuid references public.users(id),
  decided_at          timestamptz,
  decision_note       text check (decision_note is null or char_length(decision_note) <= 500),
  -- The sale's month, FIXED at approval (null in every other status). source = where it came from then.
  sales_month         text check (sales_month is null or sales_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  sales_month_source  text check (sales_month_source is null or sales_month_source in ('payment', 'confirm_date')),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint incentive_order_notes_assist_pair check ((assisted_by is null) = (assist_requested_at is null)),
  constraint incentive_order_notes_decision_pair check ((decided_by is null) = (decided_at is null)),
  constraint incentive_order_notes_decided_when_closed check ((status in ('approved', 'returned')) = (decided_at is not null)),
  constraint incentive_order_notes_kind_when_filed check (status not in ('submitted', 'approved') or client_kind is not null),
  constraint incentive_order_notes_month_when_approved
    check ((status = 'approved') = (sales_month is not null) and (sales_month is null) = (sales_month_source is null))
);
create index incentive_order_notes_status_idx on public.incentive_order_notes (status);
create index incentive_order_notes_assisted_idx on public.incentive_order_notes (assisted_by) where assisted_by is not null;
create trigger incentive_order_notes_set_updated_at before update on public.incentive_order_notes
  for each row execute function public.set_updated_at();

alter table public.incentive_order_notes enable row level security;
revoke all on public.incentive_order_notes from anon, authenticated;

comment on table public.incentive_order_notes is
  'Sales Incentives: what Orders does not hold (client kind, new/repeat correction, short payment, assisted-by) and its approval. Closed table; reached only through incentive_order_note_* functions (20270831000100).';


-- ═══ 2. The first confirmed advance of every Order (internal, one definition) ═════════════════════════

-- "Confirmed" is Finance's own word: finance_payment_status_is_verified, and only ACTIVE allocations to the
-- Order itself (the same rows the 40% advance gate counts). Test payments never count.
create or replace function public.incentive_first_advance()
returns table (order_id uuid, first_advance date)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select a.order_id, min(f.payment_date)
    from public.finance_payment_allocations a
    join public.finance_payment_requests f on f.id = a.payment_request_id
   where a.order_id is not null
     and a.status = 'active'
     and public.finance_payment_status_is_verified(f.status)
     and coalesce(f.is_test_data, false) = false
   group by a.order_id
$$;


-- ═══ 2b. Value, rules and pod checks: ONE definition each, shared by the doors and the reader ═════════

-- The value of every Order (or of one): the Orders list's own "Product Value" rule. The source PI's subtotal
-- (products minus discount) counts only while that PI's grand total IS the Order's value; otherwise the Order's
-- own product value (which on a discounted Order is the figure BEFORE discount: value_basis says which).
-- The commission is an amount, or a percentage of one of four named PI figures. commission_state:
--   none (answered no) | known | incomplete (answered yes, no figure) | unknown (never answered).
create or replace function public.incentive_order_values(p_order_id uuid default null)
returns table (order_id uuid, product_value numeric, commission numeric, commission_state text, value_basis text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    o.id,
    v.product_value,
    v.commission,
    case
      when c.middleman_commission = 'no' then 'none'
      when c.middleman_commission = 'yes' and v.commission is not null then 'known'
      when c.middleman_commission = 'yes' then 'incomplete'
      else 'unknown'
    end,
    case when b.pi_subtotal then 'pi_subtotal' else 'order_product_value' end
  from public.orders o
  left join public.order_submissions s on s.id = o.source_order_submission_id
  left join public.order_submission_middleman_commissions c on c.submission_id = o.source_order_submission_id
  cross join lateral (
    select coalesce(s.subtotal_after_discount >= 0
                    and round(s.grand_total * 100) = round(o.total_value * 100), false) as pi_subtotal
  ) b
  cross join lateral (
    select
      case when b.pi_subtotal then s.subtotal_after_discount else o.total_product_value end as product_value,
      case when c.middleman_commission = 'yes' then
        case c.middleman_commission_basis
          when 'amount'  then c.middleman_commission_amount
          when 'percent' then c.middleman_commission_percent / 100 *
            case c.middleman_commission_percent_of
              when 'gross_product_amount'    then s.gross_product_amount
              when 'subtotal_after_discount' then s.subtotal_after_discount
              when 'total_before_gst'        then s.total_before_gst
              when 'grand_total'             then s.grand_total
            end
        end
      end as commission
  ) v
  where p_order_id is null or o.id = p_order_id
$$;

-- The rule set in force for a sales month (the same pick incentive_config_read makes).
create or replace function public.incentive_rules_for(p_month text)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select r.payload
    from public.incentive_rule_versions r
   where r.effective_from <= p_month
   order by r.effective_from desc, r.created_at desc
   limit 1
$$;

-- The rules in force for the month must know the client type kind + '_' + repeat, or the engine would refuse
-- the whole person-month. Used by BOTH doors that can leave a note approved.
create or replace function public.incentive_assert_client_type(p_month text, p_kind text, p_repeat text)
returns void
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_rules jsonb := public.incentive_rules_for(p_month);
begin
  if v_rules is null then
    raise exception 'INCENTIVE_NO_RULES: no rule version is in force for %; load the rules first', p_month using errcode = '22023';
  end if;
  if not coalesce(jsonb_exists(v_rules -> 'clientTypePctBp', p_kind || '_' || p_repeat), false) then
    raise exception 'INCENTIVE_UNKNOWN_CLIENT_TYPE: the rules in force for % have no client type "%"', p_month, p_kind || '_' || p_repeat
      using errcode = '22023';
  end if;
end;
$fn$;

-- "Assisted by" is for a JUNIOR who is a member, in the sale's month, of a pod led by the named senior (spec 4.7).
-- One refusal for every way the senior can be wrong, so the message cannot be used to probe who is a senior.
create or replace function public.incentive_assert_assist(p_salesperson uuid, p_senior uuid, p_month text)
returns void
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
begin
  if p_senior is null then
    return;
  end if;
  if p_senior = p_salesperson then
    raise exception 'INCENTIVE_ASSIST_SELF: a salesperson cannot assist their own order' using errcode = '22023';
  end if;
  if not exists (select 1 from public.incentive_profiles j
                  where j.user_id = p_salesperson and j.is_active and j.role = 'junior') then
    raise exception 'INCENTIVE_ASSIST_JUNIOR: only a junior can be helped by a senior on an order' using errcode = '22023';
  end if;
  if not exists (select 1
                   from public.incentive_pods pd
                   join public.incentive_pod_members m on m.pod_id = pd.id and m.junior_id = p_salesperson
                   join public.incentive_profiles sp on sp.user_id = pd.senior_id and sp.is_active and sp.role = 'senior'
                  where pd.senior_id = p_senior
                    and pd.effective_from <= p_month
                    and (pd.effective_to is null or pd.effective_to >= p_month)) then
    raise exception 'INCENTIVE_ASSIST_NOT_IN_POD: the helping senior must lead the pod this junior belongs to in %', p_month
      using errcode = '22023';
  end if;
end;
$fn$;


-- ═══ 3. The salesperson's door ═══════════════════════════════════════════════════════════════════════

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
     status, entered_by, submitted_at, decided_by, decided_at, decision_note, sales_month, sales_month_source)
  values
    (p_order_id, v_kind, v_repeat, v_short, v_short_note, p_assisted_by, v_assist_at,
     v_status, v_actor, v_sub_at, v_dec_by, v_dec_at, v_dec_note, v_sm, v_sm_src)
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
        sales_month_source  = excluded.sales_month_source;

  perform public.incentive_log('note_saved', 'incentive_order_note', p_order_id::text,
    case when v_exists then to_jsonb(v_n) else null end,
    (select to_jsonb(n) from public.incentive_order_notes n where n.order_id = p_order_id), null);
  return v_status;
end;
$fn$;


-- ═══ 4. The approver's door ══════════════════════════════════════════════════════════════════════════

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
      perform public.incentive_assert_assist(v_o.assigned_to, v_n.assisted_by, v_month);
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


-- ═══ 5. THE READER ═══════════════════════════════════════════════════════════════════════════════════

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


-- ═══ 6. Grants ═══════════════════════════════════════════════════════════════════════════════════════

revoke all on function public.incentive_first_advance() from public, anon, authenticated;
revoke all on function public.incentive_order_values(uuid)                       from public, anon, authenticated;
revoke all on function public.incentive_rules_for(text)                          from public, anon, authenticated;
revoke all on function public.incentive_assert_client_type(text, text, text)     from public, anon, authenticated;
revoke all on function public.incentive_assert_assist(uuid, uuid, text)          from public, anon, authenticated;

revoke all on function public.incentive_order_note_save(uuid, text, text, bigint, text, uuid, boolean) from public, anon;
revoke all on function public.incentive_order_note_decide(uuid, boolean, text)                          from public, anon;
revoke all on function public.incentive_order_facts(text, uuid)                                         from public, anon;
grant execute on function public.incentive_order_note_save(uuid, text, text, bigint, text, uuid, boolean) to authenticated;
grant execute on function public.incentive_order_note_decide(uuid, boolean, text)                          to authenticated;
grant execute on function public.incentive_order_facts(text, uuid)                                         to authenticated;


-- ═══ 7. Self-check (runs with the migration; a failure aborts it) ═══════════════════════════════════════

do $check$
begin
  if not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                  where n.nspname = 'public' and c.relname = 'incentive_order_notes' and c.relrowsecurity) then
    raise exception 'SELF-CHECK: incentive_order_notes is missing or has no row level security';
  end if;
  if has_table_privilege('anon', 'public.incentive_order_notes', 'select, insert, update, delete')
     or has_table_privilege('authenticated', 'public.incentive_order_notes', 'select, insert, update, delete') then
    raise exception 'SELF-CHECK: a client role can touch incentive_order_notes directly';
  end if;
  if has_function_privilege('anon', 'public.incentive_order_facts(text, uuid)', 'execute')
     or has_function_privilege('anon', 'public.incentive_order_note_save(uuid, text, text, bigint, text, uuid, boolean)', 'execute')
     or has_function_privilege('authenticated', 'public.incentive_first_advance()', 'execute')
     or has_function_privilege('authenticated', 'public.incentive_order_values(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.incentive_rules_for(text)', 'execute')
     or has_function_privilege('authenticated', 'public.incentive_assert_client_type(text, text, text)', 'execute')
     or has_function_privilege('authenticated', 'public.incentive_assert_assist(uuid, uuid, text)', 'execute') then
    raise exception 'SELF-CHECK: a door is open to anon, or an internal helper is open to clients';
  end if;
  if exists (select 1
               from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname like 'incentive\_%' and p.prosecdef
                and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) as cfg where cfg like 'search_path=%')) then
    raise exception 'SELF-CHECK: every incentive definer function must pin its search_path';
  end if;
end $check$;
