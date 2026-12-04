# 2026-12-04 — Hotel Catalog: the desk is the first piece from the window on the entrance side (no SQL)

- **Why.** Trial 1 Entrance side version 2: the finish matched, but the TV unit stood nearest the window and the desk beyond it, toward the door; the owner's layout has the desk nearest the window. The luggage rack was hard to see.
- **Cause.** The TV unit was placed "exactly opposite the foot of the bed"; in this view the bed is near the window end, so the TV unit took the window end.
- **What.** `src/lib/hotelCatalog/rooms.ts`: the study table is the first piece on the TV WALL from the window; the TV unit stands just beyond it, opposite the bed; `tvWallOrder` reads from the window and names the luggage rack in front of the wardrobe; the rack is asked to be clearly visible.
- **Tests.** `src/lib/hotelCatalog/*.test.ts` 55 pass; eslint clean.
- **Not checked.** Not run on a paid picture before merging.
