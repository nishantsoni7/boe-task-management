# 25 Dec 2026: Hotel Catalog, product codes in the client's catalogue

- The Publish window has a "Product codes" list: one box for each locked piece, typed by hand by people with "Lock designs". Empty boxes print nothing.
- The PDF prints the code before the size, and the enquiry email carries it in full. The numbers 01, 02... stay.
- The same code on two pieces of one collection is refused, naming both. Up to 30 characters; about 10 to 12 show under the small pictures.
- No SQL: the codes are kept in `hotel_catalog_collections.catalogue` (`codes`, by piece key).
- Dossier 21, section "Hotel Catalog: the client's catalogue and the master catalogue".
