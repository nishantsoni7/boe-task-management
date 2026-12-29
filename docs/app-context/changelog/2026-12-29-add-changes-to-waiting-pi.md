# 29 Dec 2026: add changes to a revised PI that still waits

Owner: V4 was with Operations, V5 waited for the approver, and more changes kept coming. Sales could not touch V5 until it was decided.

- **Add changes to V5.** While a revised PI made with Edit PI waits for the approver, the Edit PI button reads "Add changes to V5". The editor opens with V5's changes and reason filled in. Saving records V6 with all of them and closes V5 as "Merged into V6" (never "Rejected", no rejection notice). There is always one version to decide.
- **An approver's own save** is in force at once and goes to Operations, as Edit PI already did; the button says "Save and send to Operations".
- **The waiting PI's box** on the Order says what passing it does to a version Operations has not answered (the sentence was only inside Review changes). Operations already gets one combined list (20271039000000).
- **Withdraw request / Withdraw and send to sales** are greyed out, with the reason, while a later revision waits. The database already refused them.

Not covered: a revised PI uploaded as an Excel workbook is decided first, as before. "Save and continue later" is not offered while adding, because the one saved draft belongs to the PI in force.

Migration `20271088000000_order_pi_add_changes_to_waiting_revision.sql`: one new function, `merge_order_pi_edit_revision()`, service role only; no table, data or existing function changes. APPLIED 29 Dec 2026 19:00 IST, before the merge, after a rolled-back rehearsal on the live database (on the real waiting V5).

Checked: `supabase/tests/pi_add_changes_pglite.mjs` (9 checks, the real functions on an in-memory Postgres), `piAddChanges.dom.test.tsx`, `piEdit.test.ts`, `orderPiVersions.test.ts`, type-check, lint. Not checked: signed in, on a real Order.
