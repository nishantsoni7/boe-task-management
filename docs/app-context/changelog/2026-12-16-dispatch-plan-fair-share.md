# 2026-12-16 — Orders: Dispatch plan, piece 3 (Fair share)

Owner: see whether each salesperson's part of the month's dispatch plan matches their part of sales in the two months before, and keep it fair.

Migration `20271029000000_dispatch_plan_fair_share.sql` only adds the read-only `dispatch_plan_sales(month)` (planners only). Applied to production 16 Dec 2026 15:37 IST.

- **Fair share tab** (planners): per salesperson, sales in the two months before, their fair share of the month's target, what is planned for them, a bar with a tick at the share, and a status: Fair, Short (with an Add button for the whole order that brings them closest, if it fits), Over, or No orders left. Click a name to see only their orders.
- **A sale** is a Confirmed Order's Product Value (before GST, after discount), counted in the month it was confirmed, exactly as the Orders dashboard counts revenue. Each month stands alone.
- **Suggest orders** now fills the room with whoever is furthest below their share, after what must be decided.
- Dossier 01 "Dispatch plan, piece 3".
