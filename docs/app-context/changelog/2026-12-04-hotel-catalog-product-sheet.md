# 2026-12-04 — Hotel Catalog: product sheets in the catalog PDF, dimension view for the king bed (no SQL)

- **Why.** The owner shared a reference product sheet and asked for its good parts: a product code, a details table and a dimension view. The dimension view is for the bed only; the other pieces keep one picture.
- **What.**
  - `src/lib/hotelCatalog/catalogPdf.ts`: product-sheet piece pages with a serif code, the name in spaced capitals, one line and a details table (sizes now in mm first, then inches). The king bed page adds a front and side dimension view in mm. The cover, room headings and back page use the serif on a warm off-white page.
  - The PDF route accepts an optional `code`. The Catalog PDF card has a **Code** box: typing T1 gives BOE-T1-KB, BOE-T1-ST and so on.
- **Tests.** `src/lib/hotelCatalog/*.test.ts` 57 pass; eslint and a type check of the changed files are clean.
- **Checked.** A sample PDF made by this code from Trial 1 pictures (7 pages, 0.68 MB) was rendered and read page by page.
- **Not checked.** Not made from the live app; the Code box was not seen in a browser.
