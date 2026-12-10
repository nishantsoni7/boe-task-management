# 2026-12-10 — Quotations: Duplicate on each row of the list

The owner asked for the Duplicate option on each quotation row in the list. No SQL.

- A copy icon beside the bin on each row of `/quotations` (for anyone who may start quotations) opens the same "Same lead or a different lead?" window as the quotation's ⋯ menu.
- The window now reads the quotation itself by id (`DuplicateQuotationDialog.tsx`), shared with the quotation page's cache.
- Code: `ListScreen.tsx` (row button and window), `DuplicateQuotationDialog.tsx`, `BuilderScreen.tsx` (passes the id); test in `listColumns.dom.test.tsx`. Dossier 29, section 51.
