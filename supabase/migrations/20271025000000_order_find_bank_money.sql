-- ═════════════════════════════════════════════════════════════════════════════
-- 20271025000000 — Order page: find the client's money already in the bank
-- ═════════════════════════════════════════════════════════════════════════════
--
-- WHY (owner, 16 Dec 2026). "Already in the bank" (20271021000000) works on a
-- PI. Once the PI is an Order, the Order page offered only Finance's own
-- Record Payment form, so the money a client sent before the order was
-- confirmed could not be found from there. The owner asked for the same search
-- on the Order page, for the same people.
--
-- THE OWNER'S RULES (unchanged from 20271021000000)
--   * Both kinds: HDFC credits with no payment linked, and wholly unused
--     Not identified payments. Last 12 months, at most 20 rows.
--   * Nothing counts until Finance confirms; a verified Not identified payment
--     goes back to Waiting for Finance.
--   * Who: the people on the Order's original PI (creator, submitter,
--     assignee) and finance.allocate holders, through the PI payment door with
--     the Order's source PI. An Order with no source PI: finance.allocate only.
--
-- WHAT THIS ADDS
--   find_order_bank_money(order, q)              the search, on an Order
--   claim_order_bank_money(order, payment|line)  puts it on the Order
--
-- WHAT THIS RESTATES (no behaviour change)
--   find_bank_money and claim_bank_money (20271021000000) now share the
--   search and the checks with the Order versions through three internal
--   functions, so the two pages cannot drift apart:
--     bank_money_matches(q)            the search itself
--     bank_money_take_line(line, client)   lock + checks of a credit
--     bank_money_take_payment(payment)     lock + checks of a Not identified
--                                          payment; a verified one goes back
--                                          to pending_approval (the claim flag
--                                          of 20271021000000)
--   None of the three is callable from a browser.
--
-- REFUSED, IN THE DATABASE: every refusal of 20271021000000, plus
--   ORDER_NOT_FOUND, ALLOCATION_TARGET_NOT_ACTIVE (cancelled Order) and
--   ORDER_SUBMISSION_NO_CLIENT (an Order with no client name, credit only).
--
-- ROLLBACK
--   drop function public.claim_order_bank_money(uuid, uuid, uuid);
--   drop function public.find_order_bank_money(uuid, text);
--   re-run find_bank_money and claim_bank_money from 20271021000000;
--   drop function public.bank_money_take_payment(uuid);
--   drop function public.bank_money_take_line(uuid, text);
--   drop function public.bank_money_matches(text);
--   Payments already claimed stay where they are (ordinary payments).
-- ═════════════════════════════════════════════════════════════════════════════

do $$
begin
  if to_regprocedure('public.find_bank_money(uuid, text)') is null
     or to_regprocedure('public.claim_bank_money(uuid, uuid, uuid)') is null
     or to_regprocedure('public.in_bank_money_claim(uuid)') is null then
    raise exception 'DEPENDENCY MISSING: 20271021000000 must be applied first';
  end if;
end $$;


-- ═══ 1. The search (body of 20271021000000's find_bank_money, unchanged) ═══════

create or replace function public.bank_money_matches(p_query text)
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

revoke execute on function public.bank_money_matches(text) from public, anon, authenticated;


-- ═══ 2. A credit: lock and check (from 20271021000000's claim_bank_money) ═════
--
-- Returns the reference to record (the bank's longest UTR-like token).

create or replace function public.bank_money_take_line(p_line_id uuid, p_client_name text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_line   public.bank_statement_lines%rowtype;
  v_tokens text[];
  v_dup    text;
begin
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
     and public.client_name_key(p.client_name) = public.client_name_key(p_client_name)
     and p.amount = v_line.deposit
     and p.payment_date between v_line.line_date - 21 and v_line.line_date + 21
     and not exists (select 1 from public.bank_line_payment_links k
                      where k.payment_id = p.id and k.unlinked_at is null);
  if v_dup is not null then
    raise exception 'BANK_PAYMENT_POSSIBLE_DUPLICATE: this may already be recorded as %.', v_dup
      using errcode = '22023';
  end if;

  return coalesce(
    (select tk from unnest(v_tokens) tk order by length(tk) desc, tk limit 1),
    'bank statement line');
end;
$fn$;

revoke execute on function public.bank_money_take_line(uuid, text) from public, anon, authenticated;


-- ═══ 3. A Not identified payment: lock, check, back to waiting ════════════════
--
-- Returns whether it had been verified. The flag in_bank_money_claim
-- (20271021000000) lets the two payment guards accept verified ->
-- pending_approval for this one payment, inside this transaction only.

create or replace function public.bank_money_take_payment(p_payment_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_pay      public.finance_payment_requests%rowtype;
  v_verified boolean;
begin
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
  -- until a verifier has accepted the match (owner, 15 Dec 2026).
  v_verified := public.finance_payment_status_is_verified(v_pay.status);
  if v_verified then
    perform set_config('boe.bank_money_claim', p_payment_id::text, true);
    update public.finance_payment_requests
       set status     = 'pending_approval',
           updated_at = now()
     where id = p_payment_id;
    perform set_config('boe.bank_money_claim', '', true);
  end if;

  return v_verified;
end;
$fn$;

revoke execute on function public.bank_money_take_payment(uuid) from public, anon, authenticated;


-- ═══ 4. The PI doors, restated on the shared parts (same behaviour) ═══════════

create or replace function public.find_bank_money(
  p_submission_id uuid,
  p_query         text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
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

  return public.bank_money_matches(p_query);
end;
$fn$;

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
  v_ref      text;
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
    v_ref := public.bank_money_take_line(p_line_id, v_sub.client_name);
    select * into v_line from public.bank_statement_lines where id = p_line_id;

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
    v_verified := public.bank_money_take_payment(p_payment_id);
    select * into v_pay from public.finance_payment_requests where id = p_payment_id;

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


-- ═══ 5. The Order doors ═══════════════════════════════════════════════════════
--
-- The door is the PI payment door with the Order's source PI: its people, or
-- finance.allocate. An Order with no source PI passes for finance.allocate only.

create or replace function public.find_order_bank_money(
  p_order_id uuid,
  p_query    text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_ord public.orders%rowtype;
begin
  select * into v_ord from public.orders where id = p_order_id;
  perform public.assert_finance_payment_door('record_pi_submission_payment', v_ord.source_order_submission_id);

  if v_ord.id is null or v_ord.status = 'cancelled' then
    return '[]'::jsonb;
  end if;

  return public.bank_money_matches(p_query);
end;
$fn$;

comment on function public.find_order_bank_money(uuid, text) is
  'Order page, "Already in the bank": the search of find_bank_money on a Confirmed Order. The PI payment door with the Order''s source PI. 20271025000000.';

revoke all on function public.find_order_bank_money(uuid, text) from public, anon;
grant execute on function public.find_order_bank_money(uuid, text) to authenticated;

create or replace function public.claim_order_bank_money(
  p_order_id   uuid,
  p_payment_id uuid default null,
  p_line_id    uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor    uuid := public.assert_order_submission_actor();
  v_source   uuid;
  v_ord      public.orders%rowtype;
  v_line     public.bank_statement_lines%rowtype;
  v_pay      public.finance_payment_requests%rowtype;
  v_client   text;
  v_ref      text;
  v_pay_id   uuid;
  v_verified boolean := false;
  v_human    text;
  v_number   text;
  v_amount   numeric;
begin
  if num_nonnulls(p_payment_id, p_line_id) <> 1 then
    raise exception 'BANK_MONEY_PICK_ONE: pick one bank credit or one payment.' using errcode = '22023';
  end if;

  select source_order_submission_id into v_source from public.orders where id = p_order_id;
  perform public.assert_finance_payment_door('record_pi_submission_payment', v_source);

  -- The Order first.
  select * into v_ord from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND: that Order no longer exists' using errcode = 'P0002';
  end if;
  if v_ord.status = 'cancelled' then
    raise exception 'ALLOCATION_TARGET_NOT_ACTIVE: Order % is cancelled and cannot receive an allocation.', v_ord.display_number
      using errcode = 'P0001';
  end if;

  if p_line_id is not null then
    v_client := nullif(btrim(coalesce(v_ord.client_name, '')), '');
    if v_client is null then
      raise exception 'ORDER_SUBMISSION_NO_CLIENT: this Order has no client name on file, so a payment cannot be attributed.'
        using errcode = 'P0001';
    end if;

    v_ref := public.bank_money_take_line(p_line_id, v_client);
    select * into v_line from public.bank_statement_lines where id = p_line_id;

    -- As record_pi_submission_payment_core records one (20261014000000), but
    -- against the Order: pending, with the Order's client.
    insert into public.finance_payment_requests
      (client_name, amount, payment_date, payment_mode, status, submitted_by, sales_note, order_number)
    values
      (v_client, v_line.deposit, v_line.line_date, v_line.account, 'pending_approval', v_actor,
       case when v_line.statement_no is null then 'Found in the bank statement'
            else format('Found in the bank statement (BS-%s)', v_line.statement_no) end,
       left(v_ref, 200))
    returning id into v_pay_id;

    perform public.allocate_payment_to_target_internal(
      p_payment_request_id  => v_pay_id,
      p_order_submission_id => null,
      p_order_id            => p_order_id,
      p_allocated_amount    => v_line.deposit
    );

    insert into public.bank_line_payment_links (line_id, payment_id, amount, linked_by)
    values (p_line_id, v_pay_id, v_line.deposit, v_actor);

    v_amount := v_line.deposit;
  else
    v_verified := public.bank_money_take_payment(p_payment_id);
    select * into v_pay from public.finance_payment_requests where id = p_payment_id;

    perform public.allocate_payment_to_target_internal(
      p_payment_request_id  => p_payment_id,
      p_order_submission_id => null,
      p_order_id            => p_order_id,
      p_allocated_amount    => v_pay.amount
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

comment on function public.claim_order_bank_money(uuid, uuid, uuid) is
  'Order page, "Already in the bank": puts one HDFC credit (recorded as a payment on the Order and linked) or one wholly unused Not identified payment (allocated; a verified one goes back to pending_approval) on the Order. Always waits for Finance. 20271025000000.';

revoke all on function public.claim_order_bank_money(uuid, uuid, uuid) from public, anon;
grant execute on function public.claim_order_bank_money(uuid, uuid, uuid) to authenticated;


-- ═══ 6. Self-check ════════════════════════════════════════════════════════════

do $assert$
declare
  f text;
begin
  foreach f in array array['public.bank_money_matches(text)', 'public.bank_money_take_line(uuid, text)',
                           'public.bank_money_take_payment(uuid)', 'public.in_bank_money_claim(uuid)'] loop
    if has_function_privilege('authenticated', f, 'execute') then
      raise exception '% must not be callable from a browser', f;
    end if;
  end loop;
  foreach f in array array['public.find_bank_money(uuid, text)', 'public.claim_bank_money(uuid, uuid, uuid)',
                           'public.find_order_bank_money(uuid, text)', 'public.claim_order_bank_money(uuid, uuid, uuid)'] loop
    if not has_function_privilege('authenticated', f, 'execute') then
      raise exception '% must be callable when signed in', f;
    end if;
    if has_function_privilege('anon', f, 'execute') then
      raise exception '% must not be callable signed out', f;
    end if;
  end loop;
end
$assert$;
