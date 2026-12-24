# 24 Dec 2026: one switch per section for Finance

- Six sections can each be given alone: Payments (Payment Requests and Confirmed Payments), Expenses, Bank statements, Reimbursements, Cash journeys and Founders' payouts. A section that is off is gone from the menu and its address goes to the first section the person holds.
- Payments and expenses no longer share a permission: "Add expenses" and "Edit or delete others' expenses" are their own ticks, and "See everyone's cash" is separate from "See all company payments".
- "Hide Cash journeys" is retired; Cash journeys is a normal switch. Somebody handed cash is still told and can still accept it.
- Reimbursements needs "See all company expenses", no longer every payment. Bank statements still needs every payment.
- On the Access page a section that builds on another one now switches it on, and goes off with it.
- Migration `20271065000000_finance_sections.sql` (six actions, a copy of what people hold today, 25 functions and 19 row rules narrowed, one duplicate row rule dropped; nobody gains or loses access) must be applied BEFORE the deploy. Rollback is in its header. Dossiers 02 and 09.
