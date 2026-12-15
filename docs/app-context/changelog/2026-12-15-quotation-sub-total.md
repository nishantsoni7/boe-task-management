# 2026-12-15 — Quotations: Sub total after the discount (builder, PDF, Excel)

Owner, from a screenshot of QT-D-01037: "In the final calculation show the total after the discount and before the packaging and fabric as Sub total"; approved a mockup with "Yes, build both".

No SQL. No data changes.

- **Sub total.** The Adjustments and totals box shows Products, Discount, then **Sub total** (Products − Discount, bold, with a line above), then Fabric, Packing, Before GST, GST and Grand total. Only when there is a discount. No figure changes.
- **The client's PDF and Excel too** (owner: "Yes, add it there"). With a discount they read Products total, Discount, Sub total (bold; in Excel a live formula), then fabric, packing and the taxable value. With no discount they still read "Subtotal". The Orders PI client document, which reuses the PDF, follows.
- The discount as a ₹ amount is a separate pull request.
- `subTotal.test.tsx` (2 tests); `clientWorkbook.test.ts` and `piClientDocument.test.tsx` updated. Dossier 29 §60 and the table row.
