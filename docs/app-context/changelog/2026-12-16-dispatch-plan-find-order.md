# 2026-12-16 — Orders: Dispatch plan, find an order not on the sheet

Owner: "there should be an option to add other orders also from the Old orders or confirmed orders by searching".

Migration `20271031000000_dispatch_plan_find_orders.sql` only adds the read-only `dispatch_plan_find_orders(q)` (planners only). Applied to production 16 Dec 2026 21:09 IST.

- **Find an order** (button at the top of Not planned, planners): search Confirmed Orders and Old Orders ClickUp by order number (digits search numbers only) or client. Each result shows where it is from, the salesperson, the items and value still to dispatch, and Add, or why it cannot be added (On the sheet, Added, Products not saved, Dispatched, Nothing left to pack).
- **Added orders** go to Waiting, marked "not on the sheet", and are planned like any other. Pieces = ordered less dispatched lots (Confirmed) or the quantities saved from the Excel (Old Orders); rates before GST; codes as the sheet writes them (`487-B001` becomes `487-BE0001`). Stored inside the plan document (`state.added`), so Operations sees them in shared months and on the factory sheet ("Not on your sheet").
- **Track** shows them as "packing not known". When a later sheet lists the order, the sheet takes over; pieces whose codes the sheet does not use drop out and the order shows in Decide first ("Now on the sheet, items changed").
- **Remove from plan** in the row's ⋯ menu takes an added order out of every list.
- Dossier 01 "Dispatch plan: find an order not on the sheet".
