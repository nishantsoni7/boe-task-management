## 2026-12-28 — Quotation import: pictures from old .xls files, and L | W | H headings

- An old-format `.xls` (also what WPS saves) now brings its pictures: `src/lib/quotations/xlsPictures.ts` reads the workbook's drawing records (JPEG and PNG; EMF, WMF and BMP are skipped). Before, pictures came from `.xlsx` only and the rows arrived without them, with no warning.
- A sheet headed `L | W | H` with no Size column: numbers become one size; a whole size typed under L is kept as written and a description typed under H becomes Material (Remarks when over 120 characters).
- No SQL.
