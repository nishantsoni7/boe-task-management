# 25 Dec 2026: the client's fabric and finish approvals

- Confirmed Order, Products, Approvals: each product's wood, metal, fabric, marble, rope and wicker finishes, for the full product or a part, from BOE standard shades, the Fabric Library, stock, a custom photo or the client's own fabric. Up to 3 options for the client to pick from.
- Each finish shows whose turn it is: Sales, client or Operations. Only the client's answer (or a recorded signed copy) counts as approved, not a typed name.
- The client answers on `/f/[token]`, without a login: Approve, Change (with a photo) or ask for a sample, then one signature. Their PDF, the approved copy and an Excel file with pictures.
- Operations: `/orders/finishes` ("Finishes to check") and a For you card. Inventory, Standard finishes: BOE's own shades.
- Migration `20271067000000_order_finish_approvals.sql`: new tables, a public bucket for the standard shades, and `order_approval_events.from_finish_sheet`. APPLIED 25 Dec 2026, 14:27 IST, after a verified backup.
- Dossier 01, last section.
