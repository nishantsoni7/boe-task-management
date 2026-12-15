# 2026-12-15 — Edit PI: asks for the reason before Save, and wakes the connection on Review changes

Owner: "Edit PI save takes very long" (PID-00036). Follows `2026-12-15-pi-save-timing.md`.

No SQL. No data changes.

## What the timing showed
Three real saves of PID-00036 from the owner's Chrome (with the owner's yes; the test change was undone). The server took 1.0–1.4 s each time. Once, Chrome held the request 10.0 s before it even looked up the server's address, then opened a fresh connection. This matches how Chrome gives up on a connection that died silently while idle. The page itself never froze. The other two saves had no wait.

## Changes
- **Reason asked before Save.** A PI past `draft` / `needs_changes` (an admin editing a PI under review) needs a reason; the database refuses without one (`ORDER_SUBMISSION_WORKBOOK_REASON_REQUIRED`, 20261003000000). The editor now marks Reason as required for such a PI, keeps Save disabled until it is filled, and says "Say why the PI is changing, in Reason, to save it". Review changes opens without the reason, because the Reason box is inside the review.
- **Clear refusal.** `describePiEditFailure` (`src/lib/orders/piEditServer.ts`) answers that refusal as 400 `REASON_REQUIRED` "This PI is under review: say why it is changing, in Reason." Before, it was a 500 `EDIT_FAILED` "could not be saved just now… Please try again".
- **Connection warm-up.** Review changes sends a `HEAD /manifest.json` (static, no function runs, not cached). If the connection died while the form was being filled, Chrome's wait happens while the review is read, not after Save.
- Tests: `piEditor.render.test.tsx` (reason rule, gates, warm-up), `piEdit.test.ts` (refusal wording). Dossier 01, section 3 (`pi-edits` row).
