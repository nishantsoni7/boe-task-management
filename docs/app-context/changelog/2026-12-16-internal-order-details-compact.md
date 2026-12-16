# Internal order details: compact form (16 Dec 2026)

- **What.** On the PI Draft, Complete / Edit details in Internal order details opens a compact grid of dropdowns, four to a row, instead of rows of option buttons with gaps. Owner's request after a screenshot of Hilton Jaipur (PID-00038) where the form looked distorted; layout agreed on a mockup.
- **Rows.** Confirmation date, Dispatch date, Assigned salesperson, Lead source · Fabric responsibility, Billing %, Payment terms · under a hairline: Middleman commission, and on Yes: Who receives it, Commission is, Percentage (or Amount).
- **Commission is.** One dropdown: % of Total before GST, % of Sub Total, % of Total with GST, or A fixed amount (₹). It saves the same two stored fields as before. "Sub Total" is the PI footer's Sub Total (`subtotal_after_discount`); "Total with GST" is `grand_total`. Gross product amount is no longer offered; a PI that saved it keeps it and still shows it.
- **Bug fixed.** The empty band under the Salesperson row: the Billing % box's 120px flex-basis became its height inside the form's column.
- **Not changed.** The read view, what each field saves, the checks, access. No SQL.
- **Rollback.** Revert the PR.
- **Dossier.** `modules/01-orders.md`.
