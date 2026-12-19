# 2026-12-19 — PI change chain: a second change before Operations answered the first

**What happened.** On a confirmed Order, Sales sent PI V2 and the owner passed it to Operations. Within hours the client asked for more and V3 followed. Operations had answered neither, and nobody could see the chain.

**The rule.** The newest version is the only live one, and Operations always sees every change since the version it last accepted. Sales can still raise V3 while V2 waits.

**What changed**

- **One combined change list.** On the Operations dashboard, the changes of an order in production were compared with the version just replaced. If Operations never answered that version, its changes dropped off the list. Now the list starts from the version Operations last accepted, and the card says "V2 was replaced before you answered. Its changes are in this list too."
- **A clear notice.** The notice Operations gets for the new version now begins "PI V2 was replaced before you answered it. Ignore V2: V3 includes its changes." If Operations had flagged V2, it says "PI V3 replaces V2, which you flagged."
- **A warning for the approver.** Review changes shows, before Pass to Operations: "Operations has not answered V2 yet. Passing V3 closes V2: Operations then reviews V3 only, with the changes of V2 included."
- **The chain in PI history.** Each version's card has an Operations line: Accepted (with the time), Flagged, Waiting for an answer since (time), or "Replaced by V3 before Operations answered".

**What it does not do**

- It does not stop Sales from raising V3 while V2 waits.
- It sends no reminders to Operations.
- Answers Operations had half-given on V2 are not carried over. They stay in the record and Operations answers the combined list.
- For an order Operations has not yet aligned, Operations still reviews the whole new version on the Order page, as before. The combined list is for orders already in production.

**How it is built**

Migration `20271039000000_order_pi_change_chain.sql`, functions only: `order_pi_versions_record_operations_handoff()` restated from 20270401000000 with the one notice sentence, and `order_handoff_change_lines()` walking back over replaced versions whose handoff was never accepted (it now also answers `since_version` and `unanswered_versions`). No table, row, grant or trigger changes. Applied to the live database on 19 Dec 2026 at 11:03 IST. Screens: `PiVersionsPanel.tsx` (history line, warning), `OperationsDashboardView.tsx` (card note); words and rules in `lib/orders/operationsHandoff.ts` (`operationsOutcomeByVersion`, `unansweredVersionWarning`) and `lib/orders/operationsDashboard.ts` (`unansweredVersionsNote`). The screens work before the migration is applied; only the combined list and the notice need it.

**Checked:** type-check, lint, the new `piChangeChain.test.ts`, every test file naming the changed code, and the real migration on an in-memory Postgres (`supabase/tests/pi_change_chain_pglite.mjs`, 13 checks, including the old functions on the same rows to show the gap). **Not checked:** signed in, in a browser, on a real revised PI.
