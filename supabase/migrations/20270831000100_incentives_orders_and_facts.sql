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
--   * The salesperson enters the client kind and "assisted by" for their own orders; an approver (explicit
--     grant) verifies and approves it. Nobody approves their own sale.
--
-- SHAPE
--   incentive_order_notes   one row per Order the incentive module has a note about: client kind, new/repeat
--                           correction, short payment, assisted-by + when asked, and where it stands:
--                           draft -> submitted -> approved, or returned (with the approver's words) -> submitted.
--   incentive_first_advance()   internal: the first confirmed advance of every Order, in one pass.
--   incentive_order_note_save   the salesperson's door (and an approver's: they may also set short payment).
--   incentive_order_note_decide the approver's door: approve, or return with a note.
--   incentive_order_facts       THE READER: one row per Order of the month with everything the engine needs.
--
-- WHAT THE READER RETURNS IS SOURCE DATA, NOT AN ANSWER. The engine (src/lib/incentive) turns it into an
-- incentive; the client type it is given is  client_kind || '_' || (repeat | new),  e.g. kind "x" + repeat is the
-- type "x_repeat" (the rules name their types the same way).
--
-- WHO SEES WHAT. incentives.view_all: every Order, with commission amounts (granting it reveals them).
-- incentives.view: your own Orders, the Orders of the juniors of a pod you lead that month, and the Orders you
-- were named on as the assisting senior. Nothing else.
--
-- ACCESS. incentive_order_notes is closed like the other tables (RLS on, no policy, no grant); the functions
-- below are the only door and each re-checks the caller.
--
-- ROLLBACK:
--   drop function public.incentive_order_facts(text, uuid), public.incentive_order_note_decide(uuid, boolean, text),
--     public.incentive_order_note_save(uuid, text, text, bigint, text, uuid, boolean), public.incentive_first_advance();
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
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint incentive_order_notes_assist_pair check ((assisted_by is null) = (assist_requested_at is null)),
  constraint incentive_order_notes_decision_pair check ((decided_by is null) = (decided_at is null)),
  constraint incentive_order_notes_decided_when_closed check ((status in ('approved', 'returned')) = (decided_at is not null)),
  constraint incentive_order_notes_kind_when_filed check (status not in ('submitted', 'approved') or client_kind is not null)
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
  if not v_approver and v_o.assigned_to is distinct from v_actor then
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

  select * into v_n from public.incentive_order_notes n where n.order_id = p_order_id for update;
  v_exists := found;

  if p_assisted_by is not null then
    if p_assisted_by = v_o.assigned_to then
      raise exception 'INCENTIVE_ASSIST_SELF: a salesperson cannot assist their own order' using errcode = '22023';
    end if;
    if not exists (select 1 from public.incentive_profiles p where p.user_id = p_assisted_by and p.is_active and p.role = 'senior') then
      raise exception 'INCENTIVE_ASSIST_SENIOR: the assisting person must be an active senior on the scheme' using errcode = '22023';
    end if;
  end if;
  -- The time help was asked for is recorded once, and again only if a different senior is named.
  v_assist_at := case
    when p_assisted_by is null then null
    when v_exists and v_n.assisted_by is not distinct from p_assisted_by then v_n.assist_requested_at
    else now()
  end;

  if v_approver then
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
     status, entered_by, submitted_at, decided_by, decided_at, decision_note)
  values
    (p_order_id, v_kind, v_repeat, v_short, v_short_note, p_assisted_by, v_assist_at,
     v_status, v_actor, v_sub_at, v_dec_by, v_dec_at, v_dec_note)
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
        decision_note       = excluded.decision_note;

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
  v_rules  jsonb;
  v_repeat text;
  v_type   text;
  v_status text;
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
    select fa.first_advance into v_first from public.incentive_first_advance() fa where fa.order_id = p_order_id;
    v_month := to_char(coalesce(v_first, v_o.confirm_date), 'YYYY-MM');
    if v_month is null then
      raise exception 'INCENTIVE_NO_SALE_DATE: the Order has no confirmed advance and no confirm date, so its month is unknown'
        using errcode = '22023';
    end if;
    select r.payload into v_rules
      from public.incentive_rule_versions r
     where r.effective_from <= v_month
     order by r.effective_from desc, r.created_at desc
     limit 1;
    if v_rules is null then
      raise exception 'INCENTIVE_NO_RULES: no rule version is in force for %; load the rules first', v_month using errcode = '22023';
    end if;
    v_repeat := coalesce(v_n.client_repeat, case when v_o.lead_source = 'repeat_customer' then 'repeat' else 'new' end);
    v_type := v_n.client_kind || '_' || v_repeat;
    if not coalesce(jsonb_exists(v_rules -> 'clientTypePctBp', v_type), false) then
      raise exception 'INCENTIVE_UNKNOWN_CLIENT_TYPE: the rules in force for % have no client type "%"', v_month, v_type
        using errcode = '22023';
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

  update public.incentive_order_notes
     set status = v_status, decided_by = v_actor, decided_at = now(), decision_note = v_note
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
  product_value_paise bigint,
  commission_paise    bigint,
  commission_state    text,
  short_payment_paise bigint,
  first_advance_date  date,
  advance_source      text,
  confirm_date        date,
  sales_month         text,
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
    -- THE VALUE: the Orders list's own "Product Value" rule. The source PI's subtotal (products minus discount)
    -- counts only while that PI's grand total IS the Order's value; otherwise the Order's own product value.
    case when v.product_value is null then null else round(v.product_value * 100)::bigint end,
    round(coalesce(v.commission, 0) * 100)::bigint,
    case
      when c.middleman_commission = 'no' then 'none'
      when c.middleman_commission = 'yes' and v.commission is not null then 'known'
      when c.middleman_commission = 'yes' then 'incomplete'
      else 'unknown'
    end,
    coalesce(n.short_payment_paise, 0),
    fa.first_advance,
    case when fa.first_advance is not null then 'payment'
         when o.confirm_date is not null then 'confirm_date'
         else null end,
    o.confirm_date,
    to_char(coalesce(fa.first_advance, o.confirm_date), 'YYYY-MM'),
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
  left join public.order_submissions s on s.id = o.source_order_submission_id
  left join public.order_submission_middleman_commissions c on c.submission_id = o.source_order_submission_id
  left join public.incentive_first_advance() fa on fa.order_id = o.id
  left join public.incentive_order_notes n on n.order_id = o.id
  left join public.users u on u.id = o.assigned_to
  cross join lateral (
    select
      case when s.subtotal_after_discount is not null and s.subtotal_after_discount >= 0
                and s.grand_total is not null and o.total_value is not null
                and round(s.grand_total * 100) = round(o.total_value * 100)
           then s.subtotal_after_discount
           else o.total_product_value end as product_value,
      -- The commission is an amount, or a percentage of one of four named PI figures.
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
  where coalesce(o.is_test_data, false) = false
    and to_char(coalesce(fa.first_advance, o.confirm_date), 'YYYY-MM') = p_month
    and (p_user is null or o.assigned_to = p_user)
    and (v_all
         or o.assigned_to in (select s2.user_id from public.incentive_people_in_scope(v_actor, p_month) s2)
         or n.assisted_by = v_actor)
  order by coalesce(fa.first_advance, o.confirm_date), o.created_at, o.id;
end;
$fn$;


-- ═══ 6. Grants ═══════════════════════════════════════════════════════════════════════════════════════

revoke all on function public.incentive_first_advance() from public, anon, authenticated;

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
     or has_function_privilege('authenticated', 'public.incentive_first_advance()', 'execute') then
    raise exception 'SELF-CHECK: a door is open to anon, or an internal helper is open to clients';
  end if;
  if exists (select 1
               from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname like 'incentive\_%' and p.prosecdef
                and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) as cfg where cfg like 'search_path=%')) then
    raise exception 'SELF-CHECK: every incentive definer function must pin its search_path';
  end if;
end $check$;
