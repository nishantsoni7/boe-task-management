# 2026-12-12 — Quotations: saving covers the page, and "My quotations" is the sales person's own

Owner: "this quotation page save takes toooooo long time ... till it is saving, it should show saving on complete page" and "if i have created a lead and added it to a sales person, it should not show in my lead", then "Build and ship". This change has a migration: `20271014000000_quotation_my_list_holder_only.sql` (two functions restated; no table or data change, so no backup is needed). APPLIED to production 12 Dec 2026 about 16:20 IST after a dry run (one file) and a rolled-back rehearsal on the live schema.

- Save covers the whole page until it finishes; after 30 seconds without an answer it gives up and says so, keeping the typed work.
- A save over 5 seconds says how long it took and how much of that was before it was sent. The cause of the slowness is not yet known: the database saves in under 0.2 s.
- "My quotations" and the Open tile count only quotations you are the sales person of, no longer also ones you made for someone else. All and direct links are unchanged.
- Code: `SavingCover.tsx` and `saveGuard.ts` (new), `BuilderScreen.tsx`, `api.ts`. Dossier 29 section 56.
