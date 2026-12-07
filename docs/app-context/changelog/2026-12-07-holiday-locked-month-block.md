# 2026-12-07 — Holidays: no changes in a month whose payroll is locked

Owner: "block holiday changes when the month is locked".

A locked payroll is final until it is unlocked, so its holiday list no longer moves under it.

- Adding, editing or deleting a holiday whose date is in a **locked** month is refused: "Payroll for October 2026 is locked, so this holiday cannot be added, changed or deleted. Unlock that payroll in Payroll Runs first."
- Moving a holiday is refused when either the old month or the new month is locked.
- Changing only the **name** is still allowed: the name does not change pay.
- A month that is **generated but not locked** is unchanged: the holiday is saved and the warning to generate the run again is shown.
- If the app cannot read whether the month is locked, nothing is changed and it says so.

Where it is enforced: in the route (`payrollCheck` in `src/app/api/attendance/holidays/route.ts`, rules in `src/lib/payroll/holidayInput.ts`), before the write, answer 422. The Holidays page shows the refusal in its red notice; the page itself did not change.

Not closed: an admin could still write the `payroll_holidays` table directly, without the app's screens, because its row policy allows admins every action. No screen does this. Closing it needs a database trigger, which is a migration.

No migration. Test: `src/lib/payroll/holidayInput.test.ts`.

Rollback: revert this pull request. Nothing in the database changes.
