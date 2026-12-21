# 2026-12-21 — Orders: where each fabric / finish choice comes from; a quotation's choices go onto its PI

Fabric selection plan step 3 (owner, 21 Dec 2026). Branch `feat/order-fabric-areas`.

- **Products → Approvals** on a PI Draft or a Confirmed Order: each heading (Fabric Approval, Seat Fabric, Metal Finish…) gets a **Comes from** box with the quotation's five sources: Our stock, BOE Standard, Client supplies it, Custom catalogue (client pays), Other. Our stock and BOE Standard open the quotation's pickers and fill the name, code and picture; a stock pick shows the metres in stock (staff only); custom catalogue asks the catalogue's name.
- **+ Fabric area** adds a heading such as Seat, Back, Arms, Piping or Cushion; these count as fabric in the approval columns.
- **Make PI draft** now carries each product's client choices from the quotation onto the new PI's Approvals tab, pictures included. Anything that did not carry is said on the PI draft; the PI is made either way.
- **SQL:** `20271043000000_order_submission_fabric_finish_sources.sql` re-creates one function (`order_submission_fabric_finish_check_finish`) so a choice may keep source, code, catalogue and stock reference. No table or row changes; no backup needed. Apply before merging.
- **Not changed:** the Fabric / Finish approval status and ERP screenshots, who may edit, the fabric price on F&P Cost.
