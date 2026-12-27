# Fabric Stock: a fabric opens with its details, MRP and allowed discount

**Fabric detail view (owner, 27 Dec 2026; branch `feat/fabric-stock-details`; migration `20271078000000`, APPLIED 27 Dec 2026 after a verified backup; rehearsed first, REHEARSAL OK).**
- A card opens a window with the big photo, type, colour, catalogue, code, metres and each roll. Rub count, weight, width, weave and care come from the Fabric Library shade of the same catalogue and code; the ERP feed sends none, so other fabrics show none.
- **MRP per metre and "discount up to %"**, with the lowest price worked out. Read by anyone with Inventory or Quotations; written only by `manage_fabrics` through `fabric_stock_set_price()`. Never shown to a client: no quotation, list or PDF reads `fabric_stock_prices`.
- The price is keyed by the quotation's fabric ref (`stockRef`), so the nightly sync does not touch it.
- **Proof:** `fabricStockView.test.ts` and `supabase/tests/fabric_stock_prices_rehearsal_footer.sql`. Not seen in a browser before the merge.
- **Rollback:** revert the pull request; the SQL rollback is at the top of the migration.
