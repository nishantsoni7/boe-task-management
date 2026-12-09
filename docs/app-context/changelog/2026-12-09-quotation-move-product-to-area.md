# 2026-12-09 — Quotations: move a product to another area

The owner asked (screenshot of QT-D-01037) for a way to move a product into an area made later, or take it out of every area. No SQL.

- Each product on an editable quotation has an **Area** picker in its tools (next to Move up, Move down, Duplicate, Remove), shown when the quotation has at least one area.
- It lists every area, **Not in an area**, and **New area…** (adds "Area N" and moves the product into it).
- The product goes to the bottom of the area picked; totals follow at once; Save keeps it, as any other change.
- Code: `moveLineToArea` in `src/lib/quotations/math.ts` (with a test in `math.test.ts`), the `moveToArea` row action (`rowActions.ts`), the picker in `ProductLine.tsx`, the handler in `BuilderScreen.tsx`.
