## 2026-12-29: Fabric Library loads every shade

The library held 1039 shades but showed 1000: the server answers at most 1000 rows, whatever range is asked. `fetchShades` now reads page by page (`fetchAllRows`), so card counts, pictures and search by code cover every shade. No SQL.
