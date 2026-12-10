# 2026-12-10 — Quotations: download without prices, before GST, and an ex-factory note

Owner request, 10 Dec 2026. No SQL. Nothing is saved; the client link is unchanged.

- The print page (`/quotations/[id]/print`) has a box of choices above the quotation:
  - **Show prices** off: no Rate or Amount column, no room totals, no totals box, no amount on page 2, and no Fabric and packing PDF. Sizes, material, remarks and pictures stay. This copy is for the client's architect. The file name ends "without prices".
  - **Add GST to the total** off: the totals end at "Total before GST" (the taxable value), with "GST @18% extra, as applicable".
  - **Note above the totals**: starts as "Prices shared are ex-factory. Fabric and packing, if not considered, will be charged extra as applicable." The salesperson may change or clear it. It prints just above Subtotal, and only when prices are shown.
- Code: `PrintOptions` and `PRICE_NOTE_DEFAULT` in `QuotationDocument.tsx`; the choices are in `PrintScreen` (`DocumentScreens.tsx`). Tests are in `clientDocument.test.tsx`. Dossier 29 section 50.
