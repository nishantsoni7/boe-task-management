-- Finance: change a pending HDFC payment between the two HDFC accounts, from the
-- bank match window.
--
-- WHY. Sales sometimes enters HDFC PRI when the money landed in HDFC SEC (or the
-- other way round). The bank match window then shows the credit as "Different
-- account" and offers no way to use it: "correct the payment's account first". The
-- only way to correct it was Edit, which closes the window, asks for the whole
-- payment again (destination, amount, date, notes) and is open only to the person who
-- submitted the payment or an admin. A verifier looking at the credit could not fix
-- the one field that was wrong.
--
-- WHAT. One narrow door, switch_payment_bank_account(payment, account):
--   * who: finance.reconcile (the window's own door) AND finance.approve (the verifier
--     decision this serves). An admin holds both through the helpers' admin branch.
--   * what: ONLY payment_mode, ONLY between 'hdfc' and 'hdfc_sec', ONLY on a payment
--     still waiting for Finance (pending_approval). Nothing else on the payment moves:
--     not the amount, the date, the destination, the notes or the status.
--   * refused while the payment holds a live bank link to a credit in the account it
--     is LEAVING: moving the payment under it would leave that link in the other
--     account. Unlink on Bank Statements first. A link already in the account it is
--     going TO does not stop it (the move makes it consistent).
--   * already in that account: nothing to do, no history line (changed = false), so
--     two people pressing the button together cannot write two lines.
--   * the payment's history learns it: payment_account_changed, with the old account,
--     the new one and who did it. Edit does not write one, and a verifier changing a
--     salesperson's entry should leave a trace.
--
-- NO DATA CHANGES at apply. A new function, and the history's event list widened by one
-- value (the FULL current set from 20270701000000, plus one).
--
-- ROLLBACK: drop function public.switch_payment_bank_account(uuid, text); then
-- re-add finance_payment_request_activity_log_event_type_check from 20270701000000
-- (only if no payment_account_changed row exists; delete those rows first).

-- ═══ §1. The history learns the change ══════════════════════════════════════

alter table public.finance_payment_request_activity_log
  drop constraint if exists finance_payment_request_activity_log_event_type_check;

alter table public.finance_payment_request_activity_log
  add constraint finance_payment_request_activity_log_event_type_check
  check (event_type in (
    'request_submitted',
    'order_linked',
    'order_unlinked',
    'order_link_changed',
    'order_request_linked',
    'order_request_unlinked',
    'target_changed',
    'status_changed',
    'collection_details_updated',
    'cash_handover_recorded',
    'allocation_created',
    'allocation_reversed',
    'allocation_moved',
    'request_deleted',
    'request_merged',
    'request_merged_in',
    'allocation_legacy_client_corrected',
    'payment_account_changed'
  ));

-- ═══ §2. The door ═══════════════════════════════════════════════════════════

create or replace function public.switch_payment_bank_account(
  p_payment_id uuid,
  p_account    text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor uuid;
  v_pay   public.finance_payment_requests%rowtype;
begin
  v_actor := public.assert_bank_reconcile_door();

  if not coalesce(public.actor_has_module_permission('finance', 'approve'), false) then
    raise exception 'BANK_FORBIDDEN: finance.approve is required' using errcode = '42501';
  end if;

  if p_account is null or p_account not in ('hdfc', 'hdfc_sec') then
    raise exception 'BANK_ACCOUNT_INVALID: choose HDFC PRI or HDFC SEC' using errcode = '22023';
  end if;

  select * into v_pay from public.finance_payment_requests where id = p_payment_id for update;
  if not found or v_pay.deleted_at is not null then
    raise exception 'BANK_PAYMENT_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_pay.status <> 'pending_approval' then
    raise exception 'BANK_PAYMENT_NOT_PENDING: only a payment waiting for Finance can change account here' using errcode = '22023';
  end if;
  if v_pay.payment_mode not in ('hdfc', 'hdfc_sec') then
    raise exception 'BANK_PAYMENT_NOT_IN_A_BANK_ACCOUNT: only an HDFC payment can switch HDFC account' using errcode = '22023';
  end if;

  if v_pay.payment_mode = p_account then
    return jsonb_build_object('payment_id', v_pay.id, 'account', p_account, 'changed', false);
  end if;

  -- A live link in the account the payment is LEAVING would be left behind in the
  -- other account. A link already in the account it is going TO is made right by
  -- the move, so it does not stop it.
  if exists (
    select 1
      from public.bank_line_payment_links k
      join public.bank_statement_lines l on l.id = k.line_id
     where k.payment_id = v_pay.id and k.unlinked_at is null and l.account <> p_account
  ) then
    raise exception 'BANK_PAYMENT_HAS_LINKS: this payment is linked to a credit in the account it would leave. Unlink that credit on Bank Statements first.' using errcode = '22023';
  end if;

  update public.finance_payment_requests
     set payment_mode = p_account,
         updated_at   = now()
   where id = v_pay.id;

  insert into public.finance_payment_request_activity_log
    (payment_request_id, actor_id, event_type, payload)
  values (
    v_pay.id, v_actor, 'payment_account_changed',
    jsonb_build_object('from_account', v_pay.payment_mode, 'to_account', p_account)
  );

  return jsonb_build_object(
    'payment_id',   v_pay.id,
    'from_account', v_pay.payment_mode,
    'account',      p_account,
    'changed',      true
  );
end;
$fn$;

comment on function public.switch_payment_bank_account(uuid, text) is
  'Moves a payment that is still waiting for Finance between HDFC PRI and HDFC SEC, from the bank match window. Needs finance.reconcile and finance.approve. Changes payment_mode only; refused while the payment holds a live bank link; writes payment_account_changed on its history. 20270905000000.';

revoke all on function public.switch_payment_bank_account(uuid, text) from public, anon;
grant execute on function public.switch_payment_bank_account(uuid, text) to authenticated;

-- ═══ §3. Apply-time assertions ══════════════════════════════════════════════

do $$
declare
  v_def text;
begin
  if to_regprocedure('public.switch_payment_bank_account(uuid, text)') is null then
    raise exception 'ASSERT: switch_payment_bank_account must exist';
  end if;
  if has_function_privilege('anon', 'public.switch_payment_bank_account(uuid, text)', 'execute')
     or not has_function_privilege('authenticated', 'public.switch_payment_bank_account(uuid, text)', 'execute') then
    raise exception 'ASSERT: switch_payment_bank_account must be callable by authenticated only';
  end if;

  select pg_get_constraintdef(c.oid) into v_def
    from pg_constraint c
   where c.conrelid = 'public.finance_payment_request_activity_log'::regclass
     and c.conname = 'finance_payment_request_activity_log_event_type_check';
  if v_def is null
     or position('payment_account_changed' in v_def) = 0
     or position('allocation_legacy_client_corrected' in v_def) = 0
     or position('request_merged_in' in v_def) = 0 then
    raise exception 'ASSERT: the history event list must hold the new event and every earlier one';
  end if;
end $$;
