# 2026-12-23 — Quotation drawings and documents on the PI and the Order

Owner request, 23 Dec 2026 ("carry the drawings over to the PI and order also"; client documents too: "Yes, both"). Branch `feat/pi-order-quote-files`. SQL: `20271055000000_quotation_files_on_pi.sql` (two read functions, one storage SELECT policy; no table or row changes). APPLIED to the live database 24 Dec 2026, before the merge; a rolled-back trial there passed. Signed-in try-out of the card still owed.

- PI page and Order page: a "Drawings from the quotation" card with the client's documents and each product's files. Nothing is drawn when there are none.
- A paperclip with the count beside a product, when its name fits exactly one product on both sides.
- Read live from the linked quotation, so PIs already made from a quotation show their files too. Nothing is copied.
- Whoever may open the PI or the Order may open the files. Never on the client's PDF or Excel.
