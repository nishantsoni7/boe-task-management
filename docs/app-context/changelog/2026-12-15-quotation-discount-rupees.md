# 2026-12-15 — Quotations: the discount as a % or a ₹ amount

Owner: "there should be an option to add number in discount also. Eitehr percentage or number"; approved a working mockup with "Yes, build both".

**SQL:** `20271022000000_quotation_discount_amount.sql`, one column (`quotations.discount_amount`, NULL for every existing quotation) and five functions restated (`quotation_save`, `quotation_value_before_gst`, `quotation_price_fingerprint`, `quotation_price_check`, `quotation_client_doc`). No data changed. Take a backup, then apply before the merge.

- **Builder.** Discount has a % | ₹ switch; the other figure shows under the box; switching keeps the same rupees off.
- **Everywhere the discount is counted.** Totals, the list value, the client PDF and link, versions, the client Excel and the PI workbook use the amount when it is set (never more than the products).
- **Price approval.** A ₹ discount is checked against the % limit as its share of the products, worked out by the database. Existing approvals and fingerprints are unchanged.
- Tests: `discountAmount.test.ts`, `clientWorkbook.test.ts`, the PGlite suite. Dossier 29 §61, §3 and the table row.
