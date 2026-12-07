# 2026-12-07 — Holiday lock migration pinned as applied

Owner: "Pin the migration hash in the frozen list".

Test-only change, no app code and no SQL. Migration `20270921000000_payroll_holiday_lock_guard.sql` was applied to production on 2026-12-07 11:52 IST. Its SHA-256 is now in the frozen list in `src/lib/finance/participantAndOrderTotalSecurity.test.ts`, so any later edit to the file fails the test and the database has to be corrected with a new migration instead. The hash is of the file as applied (the bytes have not changed since commit `cb4b99888`, which is what was pushed), with line endings normalised as the other entries are.

Because pinned files leave the "pending" list, the file's entry moved out of that second list; it stays in the full list of migrations.
