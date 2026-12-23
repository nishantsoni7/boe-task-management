# 2026-12-23 — Sales: moving a lead to Negotiation asks for the order value only

Owner, 23 Dec 2026. Branch `feat/negotiation-value-only`. SQL: one function re-issued (`move_sales_lead`, migration `20271052000000`); no table or data change.

- A move to Negotiation no longer needs a logged quotation or a timeline, and not the requirement or first contact either (also for a lead that skips stages).
- It asks for the approximate order value, only when the lead has none.
- Potential Clients and Converted are unchanged. Logging a shared quotation still works; it is just not required.
