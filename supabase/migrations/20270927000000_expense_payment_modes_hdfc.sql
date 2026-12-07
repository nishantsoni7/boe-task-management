-- ════════════════════════════════════════════════════════════════════════════
-- 20270927000000 — AN EXPENSE'S PAYMENT MODE SAYS WHICH POCKET PAID
-- ════════════════════════════════════════════════════════════════════════════
--
-- Owner, 7 Dec 2026: the expense form offers HDFC Prim, HDFC Sec, Cash and
-- Other. UPI, Bank Transfer, Credit Card, Debit Card and Cheque are no longer
-- offered.
--
-- WHAT CHANGES. The two CHECK constraints that list an expense's payment modes
-- (public.expenses.payment_mode, public.expense_drafts.parsed_payment_mode)
-- learn 'hdfc' and 'hdfc_sec'. Nothing else.
--
-- NO ROW IS REWRITTEN. The five retired values stay in both CHECKs, so every
-- older expense and capture stays stored and readable exactly as recorded.
-- Nobody knows which HDFC account an old 'upi' left from, so none is converted.
-- That they are no longer OFFERED is the form's rule (EXPENSE_PAYMENT_MODES in
-- src/lib/finance/expenses.ts); the database does not refuse them, because an
-- older expense must stay editable without changing its mode.
--
-- ORDERING. Apply BEFORE the code that offers the two HDFC modes is deployed:
-- without it the database refuses 'hdfc' and the form shows the generic save
-- error. Additive, so the OLD code keeps working after it is applied.
-- Rollback (only while no hdfc / hdfc_sec row exists in either table): restore
-- the seven-value CHECKs from 20261220000000 and 20261222000000.
-- ════════════════════════════════════════════════════════════════════════════

do $dep$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.expenses'::regclass
       and conname  = 'expenses_payment_mode_known'
  ) then
    raise exception 'DEPENDENCY MISSING: expenses_payment_mode_known (20261220000000)';
  end if;
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.expense_drafts'::regclass
       and conname  = 'expense_drafts_payment_mode_known'
  ) then
    raise exception 'DEPENDENCY MISSING: expense_drafts_payment_mode_known (20261222000000)';
  end if;
end
$dep$;

-- ── 1. public.expenses ──────────────────────────────────────────────────────
alter table public.expenses
  drop constraint expenses_payment_mode_known;

alter table public.expenses
  add constraint expenses_payment_mode_known
  check (payment_mode in (
    -- CURRENT: the four the form offers.
    'hdfc', 'hdfc_sec', 'cash', 'other',
    -- RETIRED: older expenses only, kept readable and editable.
    'upi', 'bank_transfer', 'credit_card', 'debit_card', 'cheque'
  ));

comment on column public.expenses.payment_mode is
  'Which pocket PAID the expense. Offered: hdfc (HDFC Prim) | hdfc_sec (HDFC Sec) | cash | other. Retired on 7 Dec 2026 but still storable so older rows read as recorded: upi | bank_transfer | credit_card | debit_card | cheque. Its own domain: finance_payment_requests.payment_mode names the BOE account money arrives INTO. 20270927000000.';

-- ── 2. public.expense_drafts ────────────────────────────────────────────────
alter table public.expense_drafts
  drop constraint expense_drafts_payment_mode_known;

alter table public.expense_drafts
  add constraint expense_drafts_payment_mode_known
  check (
    parsed_payment_mode is null
    or parsed_payment_mode in (
      'hdfc', 'hdfc_sec', 'cash', 'other',
      'upi', 'bank_transfer', 'credit_card', 'debit_card', 'cheque'
    )
  );

-- ── 3. Self-assertion (executed, not just written) ──────────────────────────
do $assert$
declare
  v_table text;
  v_name  text;
  v_def   text;
begin
  foreach v_table in array array['expenses', 'expense_drafts'] loop
    select pg_get_constraintdef(oid) into v_def
      from pg_constraint
     where conrelid = ('public.' || v_table)::regclass
       and conname  = v_table || '_payment_mode_known';
    if v_def is null then
      raise exception '%_payment_mode_known was not installed', v_table;
    end if;
    foreach v_name in array array[
      'hdfc', 'hdfc_sec', 'cash', 'other',
      'upi', 'bank_transfer', 'credit_card', 'debit_card', 'cheque'
    ] loop
      if v_def not like '%''' || v_name || '''%' then
        raise exception '%_payment_mode_known does not accept %', v_table, v_name;
      end if;
    end loop;
  end loop;
end
$assert$;
