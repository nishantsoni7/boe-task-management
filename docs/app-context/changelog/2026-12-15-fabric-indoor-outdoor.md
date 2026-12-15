# 2026-12-15 — Fabric Library: Indoor / Outdoor per catalog, with a filter

Owner: "having a filter to update whether it is a indoor or Outdoor Fabric so selections can be done accordingly." Agreed plan: one required choice per catalog (Indoor, Outdoor or Both), filters in the library and the quotation picker.

Migration `20271020000000_fabric_indoor_outdoor.sql` (APPLIED 15 Dec 2026 10:42 IST after a verified backup): `fabric_catalogs.use_for` ('indoor' | 'outdoor' | 'both', default 'indoor'), `fabric_save_catalog` restated to require it. Rehearsed on the live database in a rolled-back transaction; nothing left behind.

- Catalog form: "Used for" with Indoor / Outdoor / Indoor & outdoor; a new catalog cannot be saved without it.
- Inventory › Fabric Library and the quotation's Pick from BOE Standard: All / Indoor / Outdoor buttons; "both" shows under either. Cards, the catalog page and picker rows show the label.
- Code: `src/lib/inventory/fabrics.ts` (+ test), `FabricUseFilter.tsx` (new), `FabricSheets.tsx`, `FabricLibraryScreen.tsx`, `FabricCatalogScreen.tsx`, `FabricPicker.tsx`, `participantAndOrderTotalSecurity.test.ts`. Dossiers 17 §14, 29 §35.
