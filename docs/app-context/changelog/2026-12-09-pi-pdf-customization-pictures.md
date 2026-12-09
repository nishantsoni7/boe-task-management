# 2026-12-09 — Customization pictures on the PI PDF

The PI PDF now prints each product's customization pictures on pages after the product table and totals.

**What changed**

- A section titled "Customization pictures": for each product that has them, a heading (code and name) and its pictures in a grid of three across, up to eight, in the order set in Edit PI. Each picture has "Picture N" and its note beneath (long notes are cut with "…").
- A product that runs onto a second page repeats its heading marked "(continued)". A picture that cannot be read is left out and the others keep their numbers.
- Applies to the Confirmed Order PDF and every PI version PDF. A PI with no customization pictures prints exactly as before. The page count in each footer includes the new pages.
- The notes still also print in the table's Customization cell (previous change).

**Technical**

- No SQL. New `src/lib/orders/confirmedPdfGallery.ts` (`customizationGallery`: this PI's own canonical keys only; `paginateGallery`: whole bands, never straddling a page). `renderConfirmedPdf` takes `gallery` and `loadGalleryImage`, fetches the pictures before drawing, shrinks each to at most 600 px as a JPEG so the file stays a sensible size, and draws the pages after the product pages.
- Both routes pass the rows and a reader that re-checks the canonical key before the service-role read; `piVersionPdfSource` now also returns the version's stored `imageRows`.
- Tests: `confirmedPdfGallery.test.ts`. Not seen signed in.
