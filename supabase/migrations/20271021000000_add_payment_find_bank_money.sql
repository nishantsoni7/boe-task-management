-- ═════════════════════════════════════════════════════════════════════════════
-- 20271021000000 — Add payment: find the client's money already in the bank
-- ═════════════════════════════════════════════════════════════════════════════
--
-- WHY (owner, 15 Dec 2026). A client's transfer often reaches the bank long
-- before its PI exists. Finance cannot tell whose it is, so it sits as a
-- "Not identified" (Suspense) payment, or as a bank credit nobody recorded.
-- Add payment on the PI only offered money already carrying the SAME client
-- name (client_available_payments, 20270506000000), so that money was never
-- found. Sales now search for it from the PI and put it there in one step.
--
-- THE OWNER'S RULES (15 Dec 2026)
--   * Both kinds are found: Not identified payments, and HDFC credits with no
--     payment linked to them. A credit marked old order / not customer money
--     is never shown.
--   * Nothing counts until Finance confirms. Money a Sales person ties to a
--     client always lands on the PI as Waiting for Finance. A Not identified
--     payment that Finance had ALREADY verified goes back to waiting: it stops
--     counting until a verifier accepts the match.
--   * Sales see date, amount, account, the bank's payer text and the UTR, only
--     after typing a name, amount or UTR, at most 20 rows, last 12 months.
--   * Who: the same people as Add payment on that PI (its creator, submitter
--     or assignee, and finance.allocate holders): assert_finance_payment_door
--     ('record_pi_submission_payment'). No new permission.
--
-- WHAT THIS ADDS
--   in_bank_money_claim(id)   internal: true only inside claim_bank_money's
--                             own update of THIS payment (transaction-local).
--   find_bank_money(pi, q)    the search. Read only.
--   claim_bank_money(pi, payment | line)
--                             puts the picked money on the PI, in one
--                             transaction:
--       a bank credit         records a payment on the PI through the PI
--                             payment door's own body (amount, date, account
--                             and UTR from the credit) and links the credit.
--                             It waits for Finance, like every request.
--       a Not identified      is allocated to the PI in full. A verified one
--       payment               is first set back to pending_approval.
--
-- WHAT THIS CHANGES (one line in each of two guards, nothing else)
--   finance_payment_requests_guard_approved and
--   finance_payment_requests_guard_decision_status refused, for a non-admin,
--   any status change of a verified payment. Both now let ONE change through:
--   verified -> pending_approval, of the one payment claim_bank_money is
--   moving, inside its transaction (in_bank_money_claim). Every other column
--   stays refused. Bodies otherwise verbatim from 20260901000000 §4 and
--   20261211000000 §1.
--
-- REFUSED, IN THE DATABASE (the page only explains)
--   BANK_MONEY_PICK_ONE            neither or both of payment and credit
--   BANK_LINE_NOT_AVAILABLE        not a credit, marked, older than a year
--   BANK_LINE_ALREADY_LINKED       a payment is already linked to the credit
--   BANK_PAYMENT_DUPLICATE         a payment already carries the credit's UTR
--   BANK_PAYMENT_POSSIBLE_DUPLICATE
--                                  this client already has a payment of this
--                                  amount within 21 days with no credit
--   BANK_MONEY_ALREADY_IDENTIFIED  the payment belongs to a client
--   BANK_MONEY_ALREADY_USED        part of it is on a PI, Order or old order
--   plus the PI refusals use_available_payment already makes.
--
-- ROLLBACK
--   drop function public.claim_bank_money(uuid, uuid, uuid);
--   drop function public.find_bank_money(uuid, text);
--   re-run finance_payment_requests_guard_approved from 20260901000000 and
--   finance_payment_requests_guard_decision_status from 20261211000000;
--   drop function public.in_bank_money_claim(uuid);
--   Payments already claimed stay where they are (ordinary payments on a PI).
-- ═════════════════════════════════════════════════════════════════════════════

do $$
begin
  if to_regprocedure('public.assert_finance_payment_door(text, uuid)') is null
     or to_regprocedure('public.assert_order_submission_actor()') is null
     or to_regprocedure('public.allocate_payment_to_target_internal(uuid, uuid, uuid, numeric)') is null
     or to_regprocedure('public.record_pi_submission_payment_core(uuid, numeric, date, text, text, text)') is null
     or to_regprocedure('public.log_order_submission_activity(uuid, uuid, text, text, text, text, jsonb)') is null
     or to_regprocedure('public.finance_payment_status_is_verified(text)') is null
     or to_regprocedure('public.client_name_key(text)') is null
     or to_regclass('public.bank_line_payment_links') is null
     or to_regclass('public.finance_payment_allocation_intents') is null then
    raise exception 'DEPENDENCY MISSING: 20270506000000, 20270517000000 and the PI payment doors must be applied first';
  end if;
end $$;


-- ═══ 1. The one sanctioned way out of verified ════════════════════════════════

create or replace function public.in_bank_money_claim(p_payment_id uuid)
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select coalesce(nullif(current_setting('boe.bank_money_claim', true), ''), '')
         = p_payment_id::text
$$;

comment on function public.in_bank_money_claim(uuid) is
  'True only inside claim_bank_money while it sends THIS payment back to Finance. Transaction-local, pinned to one payment id, not callable by a client. 20271021000000.';

revoke execute on function public.in_bank_money_claim(uuid) from public, anon, authenticated;


-- ═══ 2. The two guards step aside for that one change ═════════════════════════
--
-- Verbatim except for the line marked 20271021000000 in each.

create or replace function public.finance_payment_requests_guard_approved()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
begin
  -- Service-role / direct SQL, and admins, are exempt.
  if v_actor is null then
    return new;
  end if;

  -- The post-approval edit lock exempts whoever may correct the record. That
  -- was admin only; it is now admin or an explicit finance.manage grant, which
  -- is the same authority the correction UI is gated on. Everybody else still
  -- hits the raise below.
  if public.actor_has_module_permission('finance', 'manage') then
    return new;
  end if;

  if old.status not in ('approved_unlinked', 'approved_linked') then
    return new;
  end if;

  if new.client_name        is distinct from old.client_name
     or new.amount             is distinct from old.amount
     or new.payment_date       is distinct from old.payment_date
     or new.payment_mode       is distinct from old.payment_mode
     or new.received_in        is distinct from old.received_in
     or new.proof_note         is distinct from old.proof_note
     or new.sales_note         is distinct from old.sales_note
     or new.payment_against    is distinct from old.payment_against
     or new.payment_target_type is distinct from old.payment_target_type
     -- 20271021000000: claim_bank_money may send THIS payment back to waiting, nothing else.
     or (new.status is distinct from old.status
         and not (public.in_bank_money_claim(old.id) and new.status = 'pending_approval'))
     or new.order_id           is distinct from old.order_id
     or new.order_number       is distinct from old.order_number
     or new.submitted_by       is distinct from old.submitted_by
     or new.approved_by        is distinct from old.approved_by
     or new.approved_at        is distinct from old.approved_at
     or new.created_at         is distinct from old.created_at
     or new.admin_note         is distinct from old.admin_note
     or new.collected_by_user_id     is distinct from old.collected_by_user_id
     or new.collected_from_text      is distinct from old.collected_from_text
     or new.handed_over_to_user_id   is distinct from old.handed_over_to_user_id
     or new.handed_over_at           is distinct from old.handed_over_at
     or new.collection_handover_note is distinct from old.collection_handover_note
  then
    raise exception 'Payment % has been approved and can no longer be edited', old.request_number
      using errcode = '42501';
  end if;

  return new;
end;
$$;

create or replace function public.finance_payment_requests_guard_decision_status()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor        uuid := auth.uid();
  v_self         boolean;
  v_was_verified boolean;
  v_is_verified  boolean;
begin
  -- Neither a decision nor the Finance note. Every other column is someone
  -- else's guard.
  if tg_op = 'UPDATE'
     and new.status     is not distinct from old.status
     and new.admin_note is not distinct from old.admin_note then
    return new;
  end if;

  -- Service-role / direct SQL, and admins, exactly as the sibling guards.
  if v_actor is null then
    return new;
  end if;

  if exists (select 1 from public.users u where u.id = v_actor and u.role = 'admin') then
    return new;
  end if;

  -- RECORDING a payment is not deciding it. Every payment-entry RPC inserts
  -- pending_approval with no approver and no Finance note; a hand-written
  -- insert may not do more.
  if tg_op = 'INSERT' then
    if new.status is distinct from 'pending_approval'
       or new.approved_by is not null
       or new.approved_at is not null then
      raise exception 'A payment is recorded as awaiting verification; only Finance can decide it'
        using errcode = '42501';
    end if;
    if new.admin_note is not null then
      raise exception 'FINANCE_NOTE_PROTECTED: the Finance note on a payment is written by Finance, not by the person recording it'
        using errcode = '42501';
    end if;
    return new;
  end if;

  v_self         := old.submitted_by = v_actor or new.submitted_by = v_actor;
  v_was_verified := old.status in ('approved_linked', 'approved_unlinked');
  v_is_verified  := new.status in ('approved_linked', 'approved_unlinked');

  if new.status is distinct from old.status then

    -- SEPARATION OF ENTRY AND DECISION. Checked before anything else, so it
    -- holds inside approve_finance_payment_request() too: the marker proves the
    -- sanctioned door, not that the right person is standing in it.
    if coalesce(v_self, false)
       and ((v_is_verified and not v_was_verified)
            or new.status in ('rejected', 'needs_clarification')) then
      raise exception 'PAYMENT_SELF_DECISION_FORBIDDEN: payment % was recorded by you; another payment verifier must decide it', old.request_number
        using errcode = '42501';
    end if;

    if v_is_verified and not v_was_verified then
      -- VERIFYING is one door. approve_finance_payment_request() has already
      -- required finance.approve, locked the row and confirmed it is pending
      -- when it marks this payment; nothing else sets the marker.
      if not public.in_finance_payment_verification(old.id) then
        raise exception 'Payment % can be verified only through Verify Payment', old.request_number
          using errcode = '42501';
      end if;

    -- 20271021000000: claim_bank_money may send THIS payment back to waiting.
    elsif v_was_verified and not v_is_verified
          and not (public.in_bank_money_claim(old.id) and new.status = 'pending_approval') then
      -- A VERIFIED payment is not un-verified by a status write. Moving between
      -- the two approved statuses (link / unlink) is not caught here.
      raise exception 'Payment % has been verified and its status can no longer be changed', old.request_number
        using errcode = '42501';

    elsif new.status in ('rejected', 'needs_clarification') then
      -- REJECTING or SENDING BACK is the verifier's decision on a pending payment.
      if old.status is distinct from 'pending_approval'
         or not public.actor_has_module_permission('finance', 'approve') then
        raise exception 'Payment % can be rejected or sent back only by a payment verifier while it awaits verification', old.request_number
          using errcode = '42501';
      end if;
      if new.status = 'rejected' and nullif(btrim(coalesce(new.admin_note, '')), '') is null then
        raise exception 'PAYMENT_REJECTION_REASON_REQUIRED: enter a reason before rejecting this payment.'
          using errcode = '22023';
      end if;
    end if;
  end if;

  -- THE FINANCE NOTE. Reaching here with a changed status means the transition
  -- above was allowed, so a pending → rejected / needs_clarification change is
  -- already a permitted verifier decision.
  if new.admin_note is distinct from old.admin_note then
    if coalesce(v_self, false) then
      raise exception 'FINANCE_NOTE_PROTECTED: the Finance note on payment % is written by Finance, not by the person who recorded it', old.request_number
        using errcode = '42501';
    end if;
    if not (
         public.in_finance_payment_verification(old.id)
      or (old.status = 'pending_approval' and new.status in ('rejected', 'needs_clarification'))
      or (v_was_verified and v_is_verified and public.actor_has_module_permission('finance', 'manage'))
    ) then
      raise exception 'FINANCE_NOTE_PROTECTED: the Finance note on payment % changes only with a Finance decision or correction', old.request_number
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;


-- ═══ 3. The search ═════════════════════════════════════════════════════════════
--
-- Every typed word must appear in the payer text or the UTR (company words such
-- as "Pvt" and "Ltd" are ignored, because a bank cuts names short). A query that
-- is only a number is an amount. Nothing is returned for an empty query, for a
-- PI that cannot take money, or for anyone the PI payment door refuses.

create or replace function public.find_bank_money(
  p_submission_id uuid,
  p_query         text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_text   text := btrim(left(coalesce(p_query, ''), 100));
  v_clean  text;
  v_amount numeric;
  v_words  text[];
  v_since  date := current_date - 365;
  v_result jsonb;
begin
  perform public.assert_finance_payment_door('record_pi_submission_payment', p_submission_id);

  if not exists (
    select 1 from public.order_submissions s
     where s.id = p_submission_id
       and s.status in ('draft', 'submitted', 'needs_changes')
       and s.order_id is null
       and s.deletion_claim_token is null
  ) then
    return '[]'::jsonb;
  end if;

  v_clean := regexp_replace(v_text, '[,₹[:space:]]', '', 'g');
  if v_clean ~ '^[0-9]{1,12}(\.[0-9]{1,2})?$' then
    v_amount := v_clean::numeric;
  else
    select coalesce(array_agg(w), '{}') into v_words
      from (
        select lower(x) as w
          from regexp_split_to_table(v_text, '[^[:alnum:]]+') as x
         where length(x) >= 2
           and lower(x) not in ('pvt', 'private', 'ltd', 'limited', 'llp', 'the', 'and',
                                'co', 'company', 'india', 'ms', 'mr', 'mrs', 'pvtltd')
         limit 6
      ) t;
  end if;

  if v_amount is null and cardinality(v_words) = 0 then
    return '[]'::jsonb;
  end if;

  with credits as (
    select 'credit'::text            as kind,
           l.id                      as id,
           l.line_date               as payment_date,
           l.deposit                 as amount,
           l.account                 as account,
           l.narration               as payer,
           nullif(l.bank_ref, '')    as utr,
           null::text                as payment_number,
           null::text                as status,
           false                     as verified,
           lower(l.narration || ' ' || coalesce(l.bank_ref, '')) as haystack
      from public.bank_statement_lines l
     where l.deposit > 0
       and l.classification is null
       and l.line_date >= v_since
       and not exists (select 1 from public.bank_line_payment_links k
                        where k.line_id = l.id and k.unlinked_at is null)
  ),
  unidentified as (
    select 'payment'::text           as kind,
           p.id                      as id,
           p.payment_date            as payment_date,
           p.amount                  as amount,
           p.payment_mode            as account,
           ln.narration              as payer,
           coalesce(nullif(ln.bank_ref, ''), p.proof_note) as utr,
           coalesce(p.human_payment_id, p.request_number) as payment_number,
           p.status                  as status,
           public.finance_payment_status_is_verified(p.status) as verified,
           lower(concat_ws(' ', ln.narration, ln.bank_ref, p.proof_note, p.sales_note)) as haystack
      from public.finance_payment_requests p
      left join lateral (
        select l.narration, l.bank_ref
          from public.bank_line_payment_links k
          join public.bank_statement_lines l on l.id = k.line_id
         where k.payment_id = p.id and k.unlinked_at is null
         order by l.line_date, l.seq
         limit 1
      ) ln on true
     where p.deleted_at is null
       and p.status <> 'rejected'
       and p.client_name is null
       and not coalesce(p.is_test_data, false)
       and p.payment_date >= v_since
       and not exists (select 1 from public.finance_payment_allocations a
                        where a.payment_request_id = p.id and a.status = 'active')
       and not exists (select 1 from public.finance_payment_allocation_intents i
                        where i.payment_request_id = p.id and i.status = 'pending')
  ),
  found as (
    select * from credits
    union all
    select * from unidentified
  )
  select coalesce(jsonb_agg(to_jsonb(f) - 'haystack' order by f.payment_date desc, f.amount desc), '[]'::jsonb)
    into v_result
    from (
      select * from found x
       where (v_amount is not null and x.amount = v_amount)
          or (v_amount is null and not exists (
                select 1 from unnest(v_words) w
                 where position(w in x.haystack) = 0))
       order by x.payment_date desc, x.amount desc
       limit 20
    ) f;

  return v_result;
end;
$fn$;

comment on function public.find_bank_money(uuid, text) is
  'Add payment, "Already in the bank": up to 20 HDFC credits with no payment linked and Not identified payments wholly unused, from the last 12 months, matching every typed word of the payer text / UTR, or an amount. The PI payment door. 20271021000000.';

revoke all on function public.find_bank_money(uuid, text) from public, anon;
grant execute on function public.find_bank_money(uuid, text) to authenticated;


-- ═══ 4. Put it on the PI ══════════════════════════════════════════════════════
--
-- Locks the PI first, then the credit or the payment: the project-wide order
-- (target before payment), so a claim cannot race the PI's approval or a second
-- person claiming the same money.

create or replace function public.claim_bank_money(
  p_submission_id uuid,
  p_payment_id    uuid default null,
  p_line_id       uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor    uuid := public.assert_order_submission_actor();
  v_sub      public.order_submissions%rowtype;
  v_line     public.bank_statement_lines%rowtype;
  v_pay      public.finance_payment_requests%rowtype;
  v_tokens   text[];
  v_ref      text;
  v_dup      text;
  v_res      jsonb;
  v_pay_id   uuid;
  v_verified boolean := false;
  v_alloc    jsonb;
  v_human    text;
  v_number   text;
  v_amount   numeric;
begin
  if num_nonnulls(p_payment_id, p_line_id) <> 1 then
    raise exception 'BANK_MONEY_PICK_ONE: pick one bank credit or one payment.' using errcode = '22023';
  end if;

  perform public.assert_finance_payment_door('record_pi_submission_payment', p_submission_id);

  -- The PI first.
  select * into v_sub from public.order_submissions where id = p_submission_id for update;
  if not found then
    raise exception 'ORDER_SUBMISSION_NOT_FOUND: that PI no longer exists' using errcode = 'P0002';
  end if;
  if v_sub.deletion_claim_token is not null then
    raise exception 'ORDER_SUBMISSION_DELETION_CLAIMED: this PI is reserved for deletion and cannot receive a payment'
      using errcode = '55P03';
  end if;
  if v_sub.status = 'approved' or v_sub.order_id is not null then
    raise exception 'ORDER_SUBMISSION_CONVERTED: this PI is now an Order.' using errcode = 'P0001';
  end if;
  if v_sub.status = 'rejected' then
    raise exception 'ORDER_SUBMISSION_REJECTED: a closed PI cannot receive a payment.' using errcode = 'P0001';
  end if;

  if p_line_id is not null then
    -- ── A bank credit nobody recorded ──
    select * into v_line from public.bank_statement_lines where id = p_line_id for update;
    if not found or v_line.deposit <= 0 or v_line.classification is not null
       or v_line.line_date < current_date - 365 then
      raise exception 'BANK_LINE_NOT_AVAILABLE: this credit cannot be used here.' using errcode = '22023';
    end if;
    if exists (select 1 from public.bank_line_payment_links
                where line_id = p_line_id and unlinked_at is null) then
      raise exception 'BANK_LINE_ALREADY_LINKED: this credit is already linked to a payment.' using errcode = '22023';
    end if;

    -- The bank's own reference tokens, as create_payment_from_bank_line reads
    -- them (20270419000000): the statement reference and every long mixed
    -- letters-and-digits word of the narration, never an IFSC.
    select coalesce(array_agg(distinct t), '{}') into v_tokens
      from (
        select upper(x) as t
          from regexp_split_to_table(upper(v_line.narration), '[^A-Z0-9]+') as x
         where length(x) >= 10 and x ~ '[0-9]' and x !~ '^[A-Z]{4}0[A-Z0-9]{6}$'
           and x !~ '^0+$'
        union
        select upper(v_line.bank_ref)
         where v_line.bank_ref is not null and length(v_line.bank_ref) >= 8 and v_line.bank_ref !~ '^0+$'
      ) s;

    if cardinality(v_tokens) > 0 then
      select coalesce(p.human_payment_id, p.request_number) into v_dup
        from public.finance_payment_requests p
       where p.deleted_at is null
         and p.status <> 'rejected'
         and p.proof_note is not null
         and exists (
           select 1 from unnest(v_tokens) tk
            where position(tk in regexp_replace(upper(p.proof_note), '[^A-Z0-9]', '', 'g')) > 0)
       limit 1;
      if found then
        raise exception 'BANK_PAYMENT_DUPLICATE: payment % already carries this bank reference.', v_dup
          using errcode = '22023';
      end if;
    end if;

    -- This client's own payment of the same amount, with no credit yet, is
    -- almost certainly the same money typed in by hand.
    select string_agg(coalesce(p.human_payment_id, p.request_number), ', ') into v_dup
      from public.finance_payment_requests p
     where p.deleted_at is null
       and p.status <> 'rejected'
       and public.client_name_key(p.client_name) = public.client_name_key(v_sub.client_name)
       and p.amount = v_line.deposit
       and p.payment_date between v_line.line_date - 21 and v_line.line_date + 21
       and not exists (select 1 from public.bank_line_payment_links k
                        where k.payment_id = p.id and k.unlinked_at is null);
    if v_dup is not null then
      raise exception 'BANK_PAYMENT_POSSIBLE_DUPLICATE: this may already be recorded as %.', v_dup
        using errcode = '22023';
    end if;

    v_ref := coalesce(
      (select tk from unnest(v_tokens) tk order by length(tk) desc, tk limit 1),
      'bank statement line');

    -- The PI payment door's own body: every payment rule applies, the payment
    -- carries an allocation on this PI and waits for Finance.
    v_res := public.record_pi_submission_payment_core(
      p_submission_id,
      v_line.deposit,
      v_line.line_date,
      v_line.account,
      left(v_ref, 200),
      case when v_line.statement_no is null then 'Found in the bank statement'
           else format('Found in the bank statement (BS-%s)', v_line.statement_no) end);
    v_pay_id := (v_res ->> 'payment_request_id')::uuid;

    insert into public.bank_line_payment_links (line_id, payment_id, amount, linked_by)
    values (p_line_id, v_pay_id, v_line.deposit, v_actor);

    v_amount := v_line.deposit;
  else
    -- ── A Not identified payment ──
    select * into v_pay from public.finance_payment_requests where id = p_payment_id for update;
    if not found or v_pay.deleted_at is not null or coalesce(v_pay.is_test_data, false) then
      raise exception 'PAYMENT_NOT_FOUND: that payment no longer exists' using errcode = 'P0002';
    end if;
    if v_pay.status = 'rejected' then
      raise exception 'PAYMENT_REJECTED: payment % was rejected and cannot be used.',
        coalesce(v_pay.human_payment_id, v_pay.request_number) using errcode = 'P0001';
    end if;
    if v_pay.client_name is not null then
      raise exception 'BANK_MONEY_ALREADY_IDENTIFIED: payment % already belongs to a client.',
        coalesce(v_pay.human_payment_id, v_pay.request_number) using errcode = '22023';
    end if;
    if v_pay.payment_date < current_date - 365 then
      raise exception 'BANK_LINE_NOT_AVAILABLE: this payment cannot be used here.' using errcode = '22023';
    end if;
    if exists (select 1 from public.finance_payment_allocations a
                where a.payment_request_id = p_payment_id and a.status = 'active')
       or exists (select 1 from public.finance_payment_allocation_intents i
                   where i.payment_request_id = p_payment_id and i.status = 'pending') then
      raise exception 'BANK_MONEY_ALREADY_USED: part of payment % is already on a PI or Order.',
        coalesce(v_pay.human_payment_id, v_pay.request_number) using errcode = '22023';
    end if;

    -- Verified money goes back to Finance before it lands, so it never counts
    -- on this PI until a verifier has accepted the match (owner, 15 Dec 2026).
    v_verified := public.finance_payment_status_is_verified(v_pay.status);
    if v_verified then
      perform set_config('boe.bank_money_claim', p_payment_id::text, true);
      update public.finance_payment_requests
         set status     = 'pending_approval',
             updated_at = now()
       where id = p_payment_id;
      perform set_config('boe.bank_money_claim', '', true);
    end if;

    v_alloc := public.allocate_payment_to_target_internal(
      p_payment_request_id  => p_payment_id,
      p_order_submission_id => p_submission_id,
      p_order_id            => null,
      p_allocated_amount    => v_pay.amount
    );

    perform public.log_order_submission_activity(
      p_submission_id, v_actor, 'payment_recorded', v_sub.status, v_sub.status, null,
      jsonb_build_object(
        'payment_request_id', p_payment_id,
        'request_number',     v_pay.request_number,
        'amount',             v_pay.amount,
        'payment_mode',       v_pay.payment_mode,
        'payment_status',     'pending_approval',
        'allocation_id',      v_alloc ->> 'allocation_id',
        'source',             'bank_search',
        'was_verified',       v_verified
      )
    );

    v_pay_id := p_payment_id;
    v_amount := v_pay.amount;
  end if;

  select human_payment_id, request_number into v_human, v_number
    from public.finance_payment_requests where id = v_pay_id;

  return jsonb_build_object(
    'payment_request_id', v_pay_id,
    'request_number',     v_number,
    'payment_number',     coalesce(v_human, v_number),
    'amount',             v_amount,
    'kind',               case when p_line_id is not null then 'credit' else 'payment' end,
    'was_verified',       v_verified
  );
end;
$fn$;

comment on function public.claim_bank_money(uuid, uuid, uuid) is
  'Add payment, "Already in the bank": puts one HDFC credit (recorded as a PI payment and linked) or one wholly unused Not identified payment (allocated; a verified one goes back to pending_approval) on the PI. Always waits for Finance. The PI payment door. 20271021000000.';

revoke all on function public.claim_bank_money(uuid, uuid, uuid) from public, anon;
grant execute on function public.claim_bank_money(uuid, uuid, uuid) to authenticated;


-- ═══ 5. Self-check ════════════════════════════════════════════════════════════

do $assert$
begin
  if has_function_privilege('authenticated', 'public.in_bank_money_claim(uuid)', 'execute') then
    raise exception 'in_bank_money_claim must not be callable from a browser';
  end if;
  if not has_function_privilege('authenticated', 'public.find_bank_money(uuid, text)', 'execute')
     or not has_function_privilege('authenticated', 'public.claim_bank_money(uuid, uuid, uuid)', 'execute') then
    raise exception 'the two Add payment doors must be callable when signed in';
  end if;
  if has_function_privilege('anon', 'public.find_bank_money(uuid, text)', 'execute')
     or has_function_privilege('anon', 'public.claim_bank_money(uuid, uuid, uuid)', 'execute') then
    raise exception 'the two Add payment doors must not be callable signed out';
  end if;
  if position('in_bank_money_claim' in pg_get_functiondef('public.finance_payment_requests_guard_approved()'::regprocedure)) = 0
     or position('in_bank_money_claim' in pg_get_functiondef('public.finance_payment_requests_guard_decision_status()'::regprocedure)) = 0 then
    raise exception 'both guards must carry the claim exemption';
  end if;
  if public.in_bank_money_claim(gen_random_uuid()) then
    raise exception 'the claim exemption must be closed outside claim_bank_money';
  end if;
end
$assert$;
