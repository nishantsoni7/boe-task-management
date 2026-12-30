# 2026-12-30: the Hotel Catalog moves into the Catalog Manager (branch `feat/hotel-catalog-in-catalog-manager`)

Owner: "Hotel catalog, chairs catalog, table catalog, we'll all be managing it from here only."

- The Hotel Catalog screens are at `/catalog-manager/hotel/**`, in the Catalog Manager's menu (two groups: Product
  catalogues, Hotel Catalog). Old `/image-editor/catalog/**` links redirect. The Image Editor keeps Studio Image, Fabric
  Catalog Images and Picture credits. Nothing about collections, pictures, locks, PDFs or picture credits changes.
- Access: the Catalog Manager has one switch per section, "Product catalogues" (`use_product_catalogues`: Add products,
  Change the catalogue) and "Hotel Catalog" (`use_hotel_catalog`: Make and change pictures, Lock designs and delete a
  collection). The Hotel Catalog leaves the Image Editor's list on the Access screen.
- Migration `20271092000000_hotel_catalog_in_catalog_manager.sql`: registers the four actions under the Catalog Manager,
  copies what every person holds today (it aborts if anybody would gain or lose), and makes `catalog_manager_can` ask
  for the product section. **Applied 30 Dec 2026.**
- Order: apply the migration, then merge straight away (both done 30 Dec 2026, #1467). In between, somebody newly given the Catalog Manager on the old
  Access screen cannot read the product catalogue until "Product catalogues" is switched on for them after the merge.
- Rollback: revert the pull request, then the block at the top of the migration.
- Not done: the Image Editor's three old Hotel Catalog rows stay in the database (retired, nothing reads them); the
  launcher card's sentence still names product catalogues only (it must equal the registered description).
