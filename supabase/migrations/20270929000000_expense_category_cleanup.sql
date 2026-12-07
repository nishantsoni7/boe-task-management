-- ════════════════════════════════════════════════════════════════════════════
-- 20270929000000 — EXPENSE CATEGORY CLEAN-UP (owner, 8 Dec 2026)
-- ════════════════════════════════════════════════════════════════════════════
--
-- Three things, all on public.expense_categories / public.expenses, all data:
--
--   1. RENAME  "Software Susbcription" -> "Software Subscription". An expense
--      points at its category by id, so its 5 expenses follow with no rewrite.
--
--   2. MOVE 19 live expenses to the category they belong in. ONLY category_id
--      changes: date, amount, payee, remark, who paid and the bill are untouched.
--      Each is found by its category + payee + date + amount, so the statement
--      can only ever touch the exact rows the owner approved.
--
--        Maintenance        Shree Krishna Auto Sales 18 Sep 676      -> Vehicle Maintenance
--        Maintenance        Car Wash 18 Oct 300                      -> Vehicle Maintenance
--        Maintenance        Jodhpur Trucks 26 Oct 2000               -> Vehicle Maintenance
--        Maintenance        Vikram 16 Nov 5000 (Jaipur visit)        -> Travelling
--        Repairing          paytm.s25f9ib@pty 13 Oct 4000            -> Machine Repair & Spares
--        Office Maintenance Airtel 4 Oct 5590.84, Airtel 12 Nov 5590,
--                           BSNL 24 Oct 1179, BSNL 12 Nov 1226,
--                           Railwire 16 Nov 1768.82                  -> Internet & Phone
--        Office Maintenance Krishna IT Solution 26 Sep 11000 and 3 Oct 2183,
--                           Flipkart 29 Sep 2807,
--                           Techno Vision 14 Oct 20312               -> Equipment & Electronics
--        Office Maintenance Time Attendance Machine 15 Oct 885       -> Software Subscription
--        Office Maintenance CCTV Guy 1 Oct 100 (petrol)              -> Fuel
--        Office Maintenance Saksham 23 Nov 690 (cake)                -> Staff Welfare
--        Miscellaneous      Pandit ji (Sandeep Dave) 8 Nov 7700      -> Pooja & Donations
--        Miscellaneous      Janta Sweet Home 9 Nov 1350              -> Client Hospitality
--
--      TO UNDO: update public.expenses back from the destination to the source
--      shown above, row by row, by the same four keys. Nothing is deleted.
--
--   3. RETIRE "Maintenance" and "Repairing" once nothing live is left in them.
--      Retired, never deleted: an expense still reads its category, and a
--      deleted expense (which nobody may edit, 20261222000000) keeps pointing at
--      whatever it pointed at. Office Maintenance and Miscellaneous stay active.
--
-- GUARDS. It aborts, changing nothing, if a destination category is missing or
-- retired, if the move does not touch EXACTLY 19 rows, or if a live expense is
-- still left in Maintenance or Repairing. On a database that has no
-- "Maintenance" category (a fresh replay) it does nothing.
--
-- NO SCHEMA CHANGE, NO ROW DELETED. Alters data, so a verified backup is taken
-- first. Apply order does not matter to the code: no code reads these names.
-- ════════════════════════════════════════════════════════════════════════════

do $cleanup$
declare
  v_moved   integer;
  v_missing text;
  v_left    integer;
begin
  if not exists (select 1 from public.expense_categories where name = 'Maintenance') then
    raise notice 'expense category clean-up: no "Maintenance" category here, nothing to do';
    return;
  end if;

  -- Every destination must exist and be active, or an expense would land in a
  -- category the picker no longer offers.
  select string_agg(distinct m.to_cat, ', ') into v_missing
    from (values
      ('Vehicle Maintenance'), ('Travelling'), ('Machine Repair & Spares'), ('Internet & Phone'),
      ('Equipment & Electronics'), ('Software Subscription'), ('Fuel'), ('Staff Welfare'),
      ('Pooja & Donations'), ('Client Hospitality')
    ) as m(to_cat)
   where not exists (
     select 1 from public.expense_categories c where c.name = m.to_cat and c.is_active
   )
     -- "Software Subscription" only exists after step 1 below.
     and m.to_cat <> 'Software Subscription';
  if v_missing is not null then
    raise exception 'expense category clean-up: destination categories missing or retired: %', v_missing;
  end if;

  -- ── 1. The rename ──────────────────────────────────────────────────────
  update public.expense_categories
     set name = 'Software Subscription'
   where name = 'Software Susbcription';
  if not exists (select 1 from public.expense_categories where name = 'Software Subscription' and is_active) then
    raise exception 'expense category clean-up: "Software Subscription" does not exist after the rename';
  end if;

  -- ── 2. The 19 moves ────────────────────────────────────────────────────
  update public.expenses e
     set category_id = d.id
    from (values
      ('Maintenance',        'Vehicle Maintenance',     '2026-09-18', '676',      'Shree Krishna Auto Sales'),
      ('Maintenance',        'Vehicle Maintenance',     '2026-10-18', '300',      'Car Wash'),
      ('Maintenance',        'Vehicle Maintenance',     '2026-10-26', '2000',     'Jodhpur Trucks'),
      ('Maintenance',        'Travelling',              '2026-11-16', '5000',     'Vikram'),
      ('Repairing',          'Machine Repair & Spares', '2026-10-13', '4000',     'paytm.s25f9ib@pty'),
      ('Office Maintenance', 'Internet & Phone',        '2026-10-04', '5590.84',  'Airtel'),
      ('Office Maintenance', 'Internet & Phone',        '2026-11-12', '5590',     'Airtel'),
      ('Office Maintenance', 'Internet & Phone',        '2026-10-24', '1179',     'BSNL'),
      ('Office Maintenance', 'Internet & Phone',        '2026-11-12', '1226',     'BSNL'),
      ('Office Maintenance', 'Internet & Phone',        '2026-11-16', '1768.82',  'Railwire'),
      ('Office Maintenance', 'Equipment & Electronics', '2026-09-26', '11000',    'Krishna IT Solution'),
      ('Office Maintenance', 'Equipment & Electronics', '2026-10-03', '2183',     'Krishna IT Solution'),
      ('Office Maintenance', 'Equipment & Electronics', '2026-09-29', '2807',     'Flipkart'),
      ('Office Maintenance', 'Equipment & Electronics', '2026-10-14', '20312',    'Techno Vision'),
      ('Office Maintenance', 'Software Subscription',   '2026-10-15', '885',      'Time Attendance Machine'),
      ('Office Maintenance', 'Fuel',                    '2026-10-01', '100',      'CCTV Guy'),
      ('Office Maintenance', 'Staff Welfare',           '2026-11-23', '690',      'Saksham'),
      ('Miscellaneous',      'Pooja & Donations',       '2026-11-08', '7700',     'Pandit ji (Sandeep Dave)'),
      ('Miscellaneous',      'Client Hospitality',      '2026-11-09', '1350',     'Janta Sweet Home')
    ) as m(from_cat, to_cat, expense_date, amount, paid_to)
    join public.expense_categories f on f.name = m.from_cat
    join public.expense_categories d on d.name = m.to_cat
   where e.category_id  = f.id
     and e.deleted_at   is null
     and e.expense_date = m.expense_date::date
     and e.amount       = m.amount::numeric
     and e.paid_to      = m.paid_to;

  get diagnostics v_moved = row_count;
  if v_moved <> 19 then
    raise exception 'expense category clean-up: expected to move exactly 19 expenses, would have moved %', v_moved;
  end if;

  -- ── 3. Retire the two emptied categories ───────────────────────────────
  select count(*) into v_left
    from public.expenses e
    join public.expense_categories c on c.id = e.category_id
   where c.name in ('Maintenance', 'Repairing') and e.deleted_at is null;
  if v_left <> 0 then
    raise exception 'expense category clean-up: % live expense(s) are still in Maintenance or Repairing', v_left;
  end if;

  update public.expense_categories
     set is_active = false
   where name in ('Maintenance', 'Repairing') and is_active;
end
$cleanup$;
