# 2026-12-04 — Hotel Catalog: study chair back like the owner's photo (no SQL)

- **Why.** Owner, 4 Dec 2026: "for chair back upholstery will be only on frnt side", then a photo of the chair back he wants ("make the chair from back like this"), and on being asked about the panel: exactly like the photo.
- **What.** `src/lib/hotelCatalog/pieces.ts`: the study chair back is a solid-wood frame (side posts that continue into the back legs, a top rail with a slim open hand-hold slot) around a flat upholstered panel set inside it; from behind the wood frame shows all round; no buttons, piping or stitching. `src/lib/hotelCatalog/rooms.ts`: the entrance side, which sees the chair from behind, says the same.
- **Tests.** `src/lib/hotelCatalog/*.test.ts` 55 pass (one new); eslint clean.
- **Not checked.** Not run on a paid picture. Chair pictures made before keep their look.
