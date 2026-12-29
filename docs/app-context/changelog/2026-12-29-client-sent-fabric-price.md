## 2026-12-29: Fabric the client sends comes off the PI

- **Edit PI** has a tick box per product, "The client sends the fabric for this product". Its fabric cost comes off the product, the fabric total, GST and the Order value; a part BOE still supplies can be typed. It is an ordinary revised PI: approver first, then Operations.
- **Approvals tab and Order page** say "Fabric price not updated yet" while the approvals and the PI disagree, with **Update the PI**, which opens the editor already ticked. Taking the mark off again asks for the cost back.
- **F&P Cost**, the fabric sheet and the Payment plan follow the PI in force. The client's PI PDF names the products whose fabric they send.
- **SQL:** `20271090000000_order_client_fabric.sql`, functions only (one new, three re-created). Applied 29 Dec 2026 21:59 IST.
