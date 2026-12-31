## 2026-12-31: Every PI alert is sent by the server, not the browser (branch `fix/pi-alerts-from-database`; migration `20271099000000`, NOT YET APPLIED)

- **Why:** the browser sent these after the action, so a closed tab or a lost connection lost them (PID-00042's did). `pi_exception_requested` was moved first (#1489, `20271097000000`, applied 31 Dec 2026).
- **By the database, in the same transaction:** exception approved / refused, correction asked for / answered, revised PI sent / rejected. One trigger on `order_submission_activity` replaces the one from `20271097000000`. Same people, same words.
- **By the approving routes:** revised PI approved (`tellRevisionApproved`, called by `pi-revisions/approve` and `pi-edits`). It names the approver's new prices, which are saved after the approval commits, so a trigger would miss them.
- The browser still sends its copy; the 2-minute rule skips it.
- Code and migration can go live in either order. Rehearsed on the linked database and rolled back.
- **Rollback:** drop the trigger and function `order_submission_activity_notify`, then re-run `20271097000000`.
