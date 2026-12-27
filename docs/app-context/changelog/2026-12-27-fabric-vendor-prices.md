# Fabric vendor prices, the owner only

**Vendor prices, the owner only (owner, 27 Dec 2026; branch `feat/fabric-vendor-prices`; migration `20271075000000`).**
- `/inventory/vendor-prices` (menu entry with a lock) shows what BOE pays per metre. The page and every `fabric_vendor_*` function answer only the owner's own account (`is_orders_owner()`); an administrator or a `manage_fabrics` holder is refused. Not offered in View As, never in the saved device cache.
- **Private tables** `fabric_vendor_prices`, `fabric_vendor_links`, `fabric_vendor_rules`: row security on, no policy, no client privilege. `service_role` keeps SELECT for the encrypted backup only; no app route may read them.
- **One percentage** added to the cut rate gives the selling rate, rounded to 50 or 25, nearest or always up. A second percentage is how far Sales may reduce. Saving writes `rate` / `own_rate` and the new `lowest_rate` / `own_lowest_rate`; it is refused when the lowest price would be under the vendor price. The formula lives twice, `fabric_vendor_rates()` and `vendorRates()`: change both.
- **Sales see** the selling rate and the lowest rate (Fabric Library shade window, FabricPicker). It is guidance: a quotation still accepts a lower typed rate. The lowest rate never goes to the client.
- **A connected fabric's rate cannot be changed by hand:** a trigger refuses it. Everything else on the catalog can still be edited.
- **Connect** ties a price to a whole catalog or to chosen shades, for catalogs added later. Disconnect keeps the rate and removes the lowest rate.
- **PUBLIC REPOSITORY:** real vendor prices and percentages never go into git, tests, PR text or the changelog. They are loaded from a private SQL file outside the repository.
- Proof: `src/lib/inventory/vendorPrices.test.ts`; `supabase/tests/fabric_vendor_prices_rehearsal_footer.sql` run on the live database and rolled back (owner, fabric manager, salesperson, signed out).
