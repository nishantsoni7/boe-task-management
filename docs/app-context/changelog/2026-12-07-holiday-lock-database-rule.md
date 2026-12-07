# 2026-12-07 — Holidays: the database refuses changes in a locked payroll month

Owner: "add the database rule for locked months too".

The Holidays screen's route already refuses to add, change or delete a holiday in a month whose payroll is locked. That check lives in the app, so anything that writes the table directly (a service-role script, or an admin using the database's row policy) went past it. The database now says the same thing for every caller.

- New migration `20270921000000_payroll_holiday_lock_guard.sql`: one function, `payroll_holiday_lock_guard()`, and one trigger, `payroll_holidays_lock_guard`, on `payroll_holidays` (before insert, update or delete, per row).
- Adding or deleting a holiday looks at its month. Moving one looks at the old month and the new month. A locked month refuses with the same sentence the Holidays page already shows: "Payroll for October 2026 is locked, so this holiday cannot be added, changed or deleted. Unlock that payroll in Payroll Runs first."
- Changing only the **name** is still allowed. Months with no payroll yet, draft or generated are unchanged (generated still gets the page's warning).
- No table, column, row or policy is changed, and no existing holiday is read or rewritten. **No backup is needed before applying**: it only adds a function and a trigger, and the rollback below removes them.

**Apply state: APPLIED to production 2026-12-07 11:52 IST** on the owner's yes (`supabase db push`, only this file was pending). Checked on the live database afterwards: the function exists, is security definer with `search_path = public, pg_temp`, the trigger is enabled, no rehearsal fixture is left, the four existing holidays are untouched, and `supabase migration list --linked` shows `20270921000000` on the remote. Before applying, it was rehearsed against the linked database (Mumbai) inside a transaction that was rolled back: all 11 assertions pass (insert, delete, move out, move in, type change, two locked months named, error code, unlock), the same assertions fail when the trigger is absent, and nothing was left behind.

Not covered: the trigger takes no lock on the payroll period, so a payroll lock taken in the very same instant as a holiday write could lose the race (the settlement guard works the same way).

Test: `src/lib/payroll/holidayLockGuardMigration.test.ts` (reads the migration's text; the behaviour was proved by the rehearsal). The migration is also listed in both ledgers in `participantAndOrderTotalSecurity.test.ts`.

Rollback: `drop trigger payroll_holidays_lock_guard on public.payroll_holidays;` then `drop function public.payroll_holiday_lock_guard();`. Nothing else is touched.
