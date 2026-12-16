# 2026-12-16 — Draft Orders (ClickUp): payments, dispatch and status

Owner: "Yes, build step 2 once this is live". No SQL.

- **Payments and dispatch** on an open Draft Order's own page: the Payment plan every old order (BDPI) has, under the same order number. One uploaded earlier shows by itself; Finance's receipts for the old order number count by themselves.
- **Nothing is guessed.** An Excel with a missing price or total, or totals that do not add up, is refused with the reason. Rows with no quantity and no money are left out and said so. Quotation Excels work too.
- **Status** can be changed (Running orders, Ready for dispatch, On hold, Cancelled, Dispatched). Who and when join the history, and a later ClickUp import does not undo it.
- **On the 84 open orders:** 60 ready, 5 with another Excel of the order, 5 need a corrected PI, 14 have no readable Excel.
- The BDPI upload and this page share one save step (`lib/orders/bdpiStore.ts`). Dossier 01 "Draft Orders (ClickUp)".
