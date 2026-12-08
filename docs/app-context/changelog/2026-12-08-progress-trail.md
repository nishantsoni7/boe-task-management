# 2026-12-08 — One progress trail from the quotation to the aligned Order

Third release, second half, of "a lead marked Converted makes its PI draft". After the PI draft was made, the salesperson had to open Order Management to learn what happened to it. Now one trail says it where they already are.

**The trail**

Five steps: **Quotation, PI draft, In review, Order confirmed, Aligned.** Finished steps show a tick, the current step is marked, and one sentence under it says where things stand:

- "PI PID-00318 is a draft, not submitted yet. Open it and submit it for approval."
- "PI PID-00318 is with management for approval."
- "PI PID-00318 was returned for changes. Open it, correct it and submit it again."
- "Order 561 is confirmed. Operations has not aligned it yet." (the last step reads "To be aligned")
- "Order 561 is confirmed and aligned with Operations."
- A rejected PI and a cancelled Order stop the trail at that step, in red.

**Where it shows**

- **On the lead:** under the Quotations line of the lead popup.
- **On the quotation:** a new row "Order" in the top panel.
- **On the Converted list (Lead Board):** a few words at the foot of each card, for example "PI draft · not submitted" or "Order 561 · aligned". Hovering shows the full sentence.

**Rules**

- The trail appears once the quotation has a PI. Before that, the Create PI draft button is the next step.
- It is information only: no button and no link. Opening a PI or an Order is still decided by Order Management.
- It shows to people who may see the quotation. Somebody with Sales but no Quotations access sees no trail.

**Technical**

- One read-only database function, `quotation_trails` (migration `20271002000000_quotation_trails.sql`). No table, column or data changes. **Applied to production on 8 Dec 2026 at 22:47 IST**, before the merge, and verified there: signed-in people only, read-only, and it answers the one quotation that has a PI today. A database without the function simply shows no trail.
- Rehearsed on in-memory Postgres with the real migration: `supabase/tests/quotations_pglite.mjs` (172 checks pass).
- Tests: `src/lib/quotations/trail.test.tsx`.
- Not seen signed in.

**Still to come, on the owner's go-ahead:** the back-out path (a client backs out: deleting the unsent draft reopens the quotation and asks where the lead goes).
