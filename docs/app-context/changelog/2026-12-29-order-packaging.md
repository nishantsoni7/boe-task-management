# 2026-12-29: packaging per product on orders

- Sales records BCF (bubble + foam + corrugate) or Carton per product, one or many at once, and for cartons whether the cost was charged.
- New Orders menu page Packaging: each open order as Fully BCF, Fully Carton, part and part or not filled; a printable PDF per order and an Excel sheet. No money in either.
- A packaging box on the PI draft and the Confirmed Order. Nothing is blocked by it.
- Migration `20271086000000_order_packaging.sql`: APPLIED 29 Dec 2026 (verified backup 17:38 IST, rehearsed first).
- Rollback: revert the pull request; the table and three functions can stay (nothing else reads them) or be dropped as the migration header says.
