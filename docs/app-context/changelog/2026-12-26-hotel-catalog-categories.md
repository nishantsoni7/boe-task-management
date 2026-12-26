# 26 Dec 2026: Hotel Catalog categories, and the edition is chosen when a collection is made

- The team sorts the beds under its own categories (Cane, Upholstery and Wood to start). A bed can be in several. Categories can be added, renamed and deleted; deleting one never deletes a collection.
- The Hotel Catalog page has a tab per category with its count, and "Not sorted". It works together with the filters that were there.
- One bed is sorted from its card; many are ticked and sorted together. The Resort and Business hotel editions of one bed share its categories.
- "New collection" asks for the edition first. Business hotel takes a bed that is already locked (a free copy), or starts from photographs of its own.
- Any collection can be ticked now. A catalogue still takes only those with a locked bed, and the bar says how many are left out.
- Migrations `20271072000000_hotel_catalog_categories.sql` (two new tables) and `20271073000000_hotel_catalog_business_from_photos.sql` (one check relaxed): apply BEFORE the code. NOT APPLIED when this was written.
- Rollback: revert the code, then drop the two tables in a new migration. The old check can come back only when no Business hotel collection stands alone.
- Dossier 21, section 39.
