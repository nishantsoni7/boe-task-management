# One fabric priced on its own, the owner only

- **One fabric on its own** (27 Dec 2026, branch `feat/fabric-own-pricing`, migration `20271076000000`): "Change price" gives a fabric its own percentage or its own selling price (used exactly as typed), and, if wanted, its own limit for Sales. It is kept when the main percentages change; clearing it goes back to them. It sits on the price-list line (`own_add_pct`, `own_sell`, `own_reduce_pct`), so every catalog or shade connected to that line takes it. Refused when the lowest price would be under the vendor price. `fabric_vendor_price_rates()` and `priceRates()` are twins: change both.
- Proof: `src/lib/inventory/vendorPrices.test.ts`; `supabase/tests/fabric_vendor_prices_rehearsal_footer.sql` run on the live database and rolled back.
