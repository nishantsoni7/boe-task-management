# 2026-12-10 — Quotations: the note above the totals is saved per quotation and shows on the client link

Owner: "save the note per quotation so it shows on the client link", then "Yes, follow versions". This change has a migration: `20271006000000_quotation_price_note.sql` (it adds a column, so a backup comes first).

- The print page opens with the quotation's saved note.
  - **Save note** keeps what is typed, for whoever may edit the quotation.
  - **Standard note** puts back "Prices shared are ex-factory. Fabric and packing, if not considered, will be charged extra as applicable."
  - Clearing the box and saving means no note.
- The client link prints the note above the totals, from the version the client is seeing. A changed note reaches the client with the next "Send as new version". Links sent before this change show no note until their next version.
- Show prices and Add GST are still for one download only.
- Code: `quotation_price_note_set` and `quotation_client_doc` in the migration; `savePriceNote` and `price_note` in `api.ts`; `PrintScreen` and `PublicScreen` in `DocumentScreens.tsx`; `compareDocs` in `versions.ts`. Tests: PGlite suite (6 checks) and `versions.test.ts`. Dossier 29 section 50.
