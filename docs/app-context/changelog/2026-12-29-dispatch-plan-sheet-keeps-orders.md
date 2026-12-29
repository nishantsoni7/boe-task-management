# Dispatch plan: a new sheet only updates the orders it lists (29 Dec 2026)

**Why.** A 9-order sheet uploaded over a 48-order one emptied January's plan, because an order the newest
sheet did not list counted as fully packed. Owner: "the priority list will remain fixed till I personally
change it"; a sheet only updates packed figures, for the orders in it.

**What changed** (no SQL).
- On upload, orders not on the new sheet are carried over from the sheet before it (`keepMissing`,
  `lib/orders/dispatchPlan/sheet.ts`), so the stored sheet holds both. Inside a listed order, a missing item
  still counts as packed.
- The upload box lists the orders not on the file. Each can be ticked "fully packed" (a pending sheet never
  lists such an order). When planned orders are missing, Save waits for "I have checked this list".
- The merge runs in the browser: a direct call to `dispatch_plan_sheet_add` still replaces the sheet.
