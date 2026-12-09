# 2026-12-09 — Quotations: Import reads the Description column

The owner imported an older BOE quotation Excel (Product and Description columns) and got no size and no material. No SQL.

- Before: Description was dropped whenever the sheet also had a Product column.
- Now: Product is the name; a Description of the form `size - material` fills Dimensions and Material; any other Description goes into Remarks.
- Code: `headerCols` and `splitDescription` in `src/lib/quotations/importBoq.ts`, with a test in `importBoq.test.ts`. Dossier section 48.
