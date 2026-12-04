# 2026-12-04 — Hotel Catalog: the entrance side gets the hero's golden light (no SQL)

- **Why.** The owner liked the light and mood of Trial 1 Bed (featured) and wanted the same on the Entrance side, which looked flat in plain daylight.
- **What.** `src/lib/hotelCatalog/rooms.ts` `LIGHT.entrance`: warm golden late-afternoon sunlight from the window behind the photographer, long warm patches of light on the floor, rug and bed, glowing lamps, washroom and downlights, rich soft shadows, "an inviting, lived-in five-star mood". The words only; the hero picture is not passed in, because a reference room picture fixes the camera.
- **Tests.** `src/lib/hotelCatalog/*.test.ts` 55 pass; eslint clean.
- **Not checked.** Not run on a paid picture before merging.
