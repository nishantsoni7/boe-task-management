# 2026-12-07 — Holidays: a warning when the month's payroll is already generated

Owner: "add a warning when a holiday changes after payroll is generated".

A payroll run reads the holiday list when it is generated, so a holiday added, changed or deleted afterwards does not reach the salaries already saved. The Holidays page now says so, right after the change is saved:

- Month already **generated**: "Payroll for November 2026 was generated before this change. Generate it again in Payroll Runs so the salaries use the new holiday list."
- Month **locked**: "Payroll for November 2026 is locked, so the salaries already worked out for it do not change."
- A holiday moved from one month to another is checked for both months.
- Changing only the name shows nothing: the name does not change pay.
- A month with no payroll run yet shows nothing.

It is a warning only. The holiday is saved either way, and nothing is generated again by itself.

No migration. `POST`, `PATCH` and `DELETE /api/attendance/holidays` now also return `warning`. Test: `src/lib/payroll/holidayInput.test.ts`.

Rollback: revert this pull request. Nothing in the database changes.
