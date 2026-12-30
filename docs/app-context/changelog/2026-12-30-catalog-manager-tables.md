## 2026-12-30: The Catalog Manager makes tables catalogues

- A new catalogue is now of **chairs or tables**, chosen when it is created (Settings, Start another catalogue). Existing catalogues are chairs and do not change.
- A table is **one design with a list of sizes**: shape, size in inches, seats, and a matching bench if it has one. Top, base and height are typed once.
- **Photos:** one wide frame for every table. A cut-out PNG stands on the page with no box; each size can have its own photo and otherwise shows the main one. The Photos screen gives the standard for tables.
- **Pages:** a page of its own for every table made in more than one size, six small tables to a page for the rest, a seating guide, and Tops and finishes pages. The layout is the mock-up approved the same day: two columns on every page, no bands or boxes, no swatches on a product page.
- **Settings** of a tables catalogue hold the swatches (Wood, Stone, Terrazzo; add many photos at once), the base colours and the seating guide's rules.
- The code index of a tables catalogue lists code, model, sizes and page.
- **SQL: `20271094000000_catalog_manager_tables.sql`** adds `catalog_products.sizes` and allows a photo for each size. Apply it BEFORE the merge.
