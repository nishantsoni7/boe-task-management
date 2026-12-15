# 2026-12-15 — Quotations › builder: Sub total after the discount

Owner, from a screenshot of QT-D-01037: "In the final calculation show the total after the discount and before the packaging and fabric as Sub total"; approved a mockup with "Yes, build both".

No SQL. No data changes.

- **Sub total.** The Adjustments and totals box shows Products, Discount, then **Sub total** (Products − Discount, bold, with a line above), then Fabric, Packing, Before GST, GST and Grand total. Only when there is a discount. No figure changes.
- The client PDF and the Excel are unchanged (they still print "Subtotal" for the products before the discount); the owner decides. The discount as a ₹ amount is a separate pull request.
- `subTotal.test.tsx` (2 tests). Dossier 29 §60 and the table row.
