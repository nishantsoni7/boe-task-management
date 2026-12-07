# 2026-12-07 — Attendance: Holidays is a tab beside Monthly Review, and a holiday can be edited

Owner: "let me know where to set the holiday as i need to verify whether the holidays were entered into the system before calculating the salary. That should be an option in the Attendance module so it is easy to view and edit."

The Holidays page already existed, under Settings, with Add and Delete only.

- **Where it is now:** Attendance, then the **Holidays** tab, between Monthly Review and Requests. Settings is now the Payroll Rules page alone. The address `/attendance/holidays` is the same, so old links and the Overview shortcut still work.
- **Edit:** each holiday has an **Edit** button beside Delete. It fills the form at the top with that holiday; change the date, the name, full day or half day, then **Save changes** (or Cancel).
- **Same date twice:** adding or moving a holiday onto a date that already has one now says "Another holiday is already saved on this date." instead of a database message.

Admin only, as before. Not changed: adding, editing or deleting a holiday does not check whether payroll for that month is locked, and a payroll run reads the holiday list when it is generated. A holiday changed after a run was generated needs that run generated again.

No migration. New API verb `PATCH /api/attendance/holidays`. Tests: `src/lib/payroll/holidayInput.test.ts`, `src/components/layout/attendancePayrollNav.test.tsx`.

Rollback: revert this pull request. Nothing in the database changes.
