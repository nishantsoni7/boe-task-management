## 2026-12-30: The client sends the fabric, but has not chosen it yet

- **Approvals, Fabric** has a tick box, "The client sends this fabric". It works with no fabric chosen. The product then reads "Not chosen yet, Client will choose" and no longer holds the final list, so everything else can go to production.
- **Operations** sees it in their list: BOE does not buy this fabric, not received yet. They can enter the material when it arrives. The approved copy and Excel say the same.
- **Price:** the Order asks for that product's fabric cost to come off, with **Update the PI**. It is still an ordinary revised PI: approver first, then Operations.
- **Later**, choosing the fabric sends it for the client's approval, and Operations accepts the final list again.
- Fabric only. Every other material must still be chosen.
- **Known gap:** the client's own page does not list this fabric until one is chosen.
- **SQL:** `20271093000000_order_finish_client_fabric_not_chosen.sql`, five functions re-created, no table or row changes. Applied 30 Dec 2026 15:29 IST, before the app was deployed.
