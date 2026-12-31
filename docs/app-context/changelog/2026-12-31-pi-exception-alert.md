## 2026-12-31: A PI sent below 40% always alerts its approvers (branch `fix/pi-exception-alert-from-database`; migration `20271097000000`, APPLIED 31 Dec 2026)

- **What went wrong:** PID-00042 asked for an exception and no approver was alerted. The alert was sent only by the salesperson's browser after the submit; the live table held no `pi_exception_requested` row for it, for either approver.
- **Now:** a trigger on `order_submission_activity` writes the alert in the same transaction as the request. The browser still sends it too; the existing 2-minute rule skips the second one. A take back alerts nobody.
- **Setting changed by hand, 31 Dec 2026 (no code):** Control Center → For you, "PI waiting for approval" is **Always on** (it was Off), so a submitted PI stays on every approver's Modules page until it is decided.
- Code and migration can go live in either order. Rehearsed on the linked database and rolled back; nothing was left behind.
- **Rollback:** drop the trigger `order_submission_activity_exception_notify` and the function `order_submission_exception_notify()`.
