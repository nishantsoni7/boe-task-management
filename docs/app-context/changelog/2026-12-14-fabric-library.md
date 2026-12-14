# 2026-12-14 — Fabric Library: BOE Standard catalogs in Inventory, picked in Quotations

Owner: a place to upload our standard fabric catalogs (catalog name, fabric code, photo, price) that the quotation shows when a salesperson picks a BOE Standard fabric, catalog first and then the code, with photos to check it is the right fabric; rates changeable for a whole catalog or per code. Answers on 14 Dec: name it Fabric Library; the rate is the rate for the client; uploads by whoever is given the right (the social media person, the owner, Nitish). Stock fabrics from Nitish's ERP come later (phase 3).

Migration `20271019000000_fabric_library.sql` (APPLIED 14 Dec 2026 16:56 IST after a verified backup): three tables, a public photo bucket, six write functions, protected action `inventory.manage_fabrics`, `inventory_my_access` restated. Rehearsed on the live database in a rolled-back transaction; nothing left behind.

- Inventory › Fabric Library: catalog cards; a catalog page with every shade's photo, code, colour and rate. Managers add catalogs, drop in many shade photos at once (the file name gives the code), select shades to change their rate, hide, show or remove them, and change the whole catalog's rate by an amount or a percent, with a preview and a history.
- Quotations: the Fabric choice has "Pick from BOE Standard": catalog → shade photo → Use. The name, code and photo fill the choice; the rate goes into Fabric and packing. The rate is copied, so later library changes never move an old quotation.
- After applying: grant `inventory.manage_fabrics` and `inventory.view` in Control Center to the uploaders.
- Code: `src/lib/inventory/fabrics.ts` (+ test), `FabricLibraryScreen.tsx`, `FabricCatalogScreen.tsx`, `FabricSheets.tsx`, `fabrics.module.css`, `src/app/inventory/fabrics/`, `FabricPicker.tsx`, `fabricPicker.module.css`, `ChoicesPanel.tsx`, `ProductLine.tsx`, `InventoryLayout.tsx`, `errors.ts`, `images.ts`, `modules.ts`, `levels.ts`. Dossiers 17 §14 and 29 §35.
