# 2026-12-10 — Quotations: duplicate a quotation

The owner asked for a way to duplicate a quotation, asking whether it is for the same lead or a different one. No SQL.

- **Duplicate…** in the quotation's ⋯ menu (for anyone who may start quotations; "Save first" while there are unsaved changes).
- It asks **Same lead** or **A different lead**; a different lead opens the usual lead picker. The copy is a new Draft with its own number and opens at once.
- Rooms, products, pictures, prices and terms are copied. On a different lead the client's details come from that lead. History, versions, price approval, client link and PI are not copied.
- Code: `src/lib/quotations/duplicate.ts` (with `duplicate.test.ts`), `DuplicateQuotationDialog.tsx`, the menu item in `TopPanel.tsx`, wired in `BuilderScreen.tsx`; `Quotation.lead_id` added in `api.ts`. Dossier 29, section 51.
