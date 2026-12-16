# 2026-12-16 — Orders: Dispatch plan, piece 2 (Track and Close month)

Owner: see how the month is going from each new sheet, and at month end carry what was not packed into the next month with a reason, so nothing is forgotten.

Migration `20271028000000_dispatch_plan_reminders.sql` only replaces the read-only `dispatch_plan_for_you()` (two reminder keys). Applied to production 16 Dec 2026 12:17 IST.

- **Track tab**: the open month so far: packed % per order, ₹ packed of ₹ planned, the target, buffer packed early and anything packed outside the plan.
- **Close month** (planners): each order not fully packed, ticked with a reason (Material not ready, Factory was behind, Client not ready, Payment pending, No reason noted). Ticked ones go to the top of the next month marked "from Dec"; unticked ones go back to Decide first. The next month starts counting packing from the close.
- **Reminders** in For you: close the month once it has ended (planners), and upload the pending sheet when the newest is over 7 days old (Operations).
- **Not built yet**: Fair share (piece 3). Dossier 01 "Dispatch plan, piece 2".
