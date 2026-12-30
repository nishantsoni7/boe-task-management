# 2026-12-30: Catalog Manager (branch `feat/catalog-manager`)

New module at `/catalog-manager`: the product catalogue kept in the app (products, photos with fixed frames, sections
and families, settings) and printed as a PDF from a live preview. Dossier `modules/35-catalog-manager.md`.

- Migration `20271091000000_catalog_manager.sql` (five new tables, private bucket, module registration). **Applied 30 Dec 2026**, before the merge.
- Order: migration (done), then merge (done: #1464, 30 Dec 2026). Twelve reference chairs loaded 30 Dec; the rest come from the designers.
- Rollback: the block at the top of the migration.
