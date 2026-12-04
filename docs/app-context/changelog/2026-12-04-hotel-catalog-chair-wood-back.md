# 2026-12-04 — Hotel Catalog: study chair back upholstered on the front only (no SQL)

- **Why.** Owner, 4 Dec 2026: "for chair back upholstery will be only on frnt side".
- **What.** `src/lib/hotelCatalog/pieces.ts`: the study chair back is upholstered on its front face only; the rear of the back is plain solid wood in the frame's wood. `src/lib/hotelCatalog/rooms.ts`: the entrance side, which sees the chair from behind, says the same.
- **Tests.** `src/lib/hotelCatalog/*.test.ts` 55 pass (one new); eslint clean.
- **Not checked.** Not run on a paid picture. Chair pictures made before keep their look.
