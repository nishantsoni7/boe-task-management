# 2026-12-04 — Hotel Catalog: each collection gets its own range, from a design theme (migration 20270911000000, APPLIED 2026-12-04 14:40 IST)

- **Why.** Owner, 4 Dec 2026 (Trial 2): the bedside table was the same as Trial 1's. Every collection needs its own range designed from its bed.
- **What.** New column `hotel_catalog_collections.design_theme`. On the collection page, "Write it from the photos" has Claude write a short design theme from the photographs of the real bed (editable, saved). With a theme the bed picture's bedside tables and every room piece take their style (materials, legs or base, edges, pulls) from it and keep every part their tuned words name. Without a theme nothing changes. One Anthropic API request per write, no picture credits.
- **Release.** The migration was applied before the merge (the collection reads select the new column), after a verified full backup (299 tables, 481,181 rows, 0 errors), on the owner's yes.
- **Tests.** `src/lib/hotelCatalog/*.test.ts` + `imageCredits.test.ts` + the migration ledger test: 148 pass; eslint and a type check of the changed files clean.
- **Not checked.** Not seen in a browser; the theme writer has not called the real API; no paid picture with a theme yet.
