# 25 Dec 2026: product list PDF with the columns you pick

- **Product list PDF** on the Confirmed Order and the PI draft (Products card, Product details tab) and on the quotation's print page. Tick the columns, see the sheet, then print it or save it as a PDF.
- Prices and customization pictures start off; an empty Remarks column to write in starts on. The client's name is never on it.
- The page turns sideways when the columns need it, and the headings repeat on every page.
- `savePdf` moved from `DocumentScreens.tsx` to `src/lib/savePdf.ts` (still exported from the old place).
- No SQL. Dossiers 01 and 29.
