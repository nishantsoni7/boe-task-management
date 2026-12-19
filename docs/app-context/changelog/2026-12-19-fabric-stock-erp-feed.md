# Fabric Stock: reads Nitish's ERP stock feed (19 Dec 2026)

- **What.** The Fabric Stock sync now reads the read-only stock feed Nitish built for BOE One (guide v2, 18 Dec 2026) instead of the Base44 Apps API. Each row is one roll: Roll id, fabric, shade, meters and photo. The feed sends no rate, so none is shown.
- **Rolls that leave stock** (issued to the workshop, used up, given to a project) are hidden from the page and come back when the roll returns to a rack. The In stock / All switch and the "Not in ERP" pill are gone.
- **Errors.** A refused key, a busy ERP or no answer changes nothing and is shown under the title.
- **Database.** No SQL. Same tables as 16 Dec.
- **Setup.** Vercel needs `ERP_STOCK_FEED_URL` and `ERP_STOCK_FEED_KEY` (the key from Nitish). The `BASE44_*` variables are no longer used.
- **Next.** Piece B: the stock screen from section 9 of Nitish's guide, in BOE One's own look.
- **Dossier.** `modules/17-inventory.md` §15.
