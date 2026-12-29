# 29 Dec 2026: add changes to a revised PI that still waits

Owner: V4 was with Operations, V5 waited for the approver, and more changes kept coming. Sales could not touch V5 until it was decided.

- **Add changes to V5.** While a revised PI made with Edit PI waits for the approver, the Edit PI button reads "Add changes to V5". The editor opens with V5's changes and reason filled in. Saving records V6 with all of them and closes V5 as "Merged into V6" (never "Rejected", no rejection notice). There is always one version to decide.
- **An approver's own save** is in force at once and goes to Operations, as Edit PI already did; the button says "Save and send to Operations".
- **The waiting PI's box** on the Order says what passing it does to a version Operations has not answered (the sentence was only inside Review changes). Operations already gets one combined list (20271039000000).
- **Withdraw request works while a later revision waits** (Order 556). V4 is taken back from Operations, the PI before it is in force again, and V4 closes as "Merged into V5", because V5 was edited on top of it and carries its changes. V5 keeps waiting, so one version goes to Operations. Until V5 is passed, the Order's value is that of the PI in force again. "Withdraw and send to sales" is greyed out with the reason (send V5 back instead), and so are both buttons when either version is an uploaded workbook.

Not covered: a revised PI uploaded as an Excel workbook is decided first, as before. "Save and continue later" is not offered while adding, because the one saved draft belongs to the PI in force.

Migration `20271088000000_order_pi_add_changes_to_waiting_revision.sql`: one new function, `merge_order_pi_edit_revision()`, service role only; no table, data or existing function changes. APPLIED 29 Dec 2026 19:00 IST, before the merge, after a rolled-back rehearsal on the live database (on the real waiting V5).

Migration `20271089000000_order_submission_pi_withdraw_while_later_waits.sql`: `withdraw_order_pi_revision()` re-emitted with that one rule; no table or data changes. NOT APPLIED when written: until then the button shows the old refusal. Rehearsed on the live database on Order 556 and rolled back: V4 withdrawn, V2 in force, V5 passed as one list, ERP status unmoved.

Checked: `supabase/tests/pi_add_changes_pglite.mjs` (9 checks, the real functions on an in-memory Postgres), `piAddChanges.dom.test.tsx`, `piEdit.test.ts`, `orderPiVersions.test.ts`, type-check, lint. Not checked: signed in, on a real Order.
