# Fabric Stock: stock fabrics from the ERP (16 Dec 2026)

- **What.** New page Inventory › Fabric Stock lists the stock fabrics from Nitish's Base44 ERP: photo, code, name, colour, rate per metre and quantity, with search and In stock / All.
- **How it updates.** Once a night (02:00 IST) and when a fabric manager presses Sync now. BOE One only reads the ERP; it never writes to it. A fabric removed from the ERP stays, marked "Not in ERP".
- **Database.** Migration `20271024000000_fabric_stock.sql` (APPLIED 16 Dec 2026 06:23 IST after a verified backup): two read-only tables, `fabric_stock_items` and `fabric_stock_syncs`.
- **Not working yet.** Needs `BASE44_APP_ID`, `BASE44_API_TOKEN` (a read-only personal access token) and `BASE44_FABRIC_ENTITY` in Vercel, and Nitish's field names. Until then the page says "Not connected to the ERP yet".
- **Next.** Piece 2: "Pick from stock" in quotations, with holds (15 days, kept at PI).
- **Dossier.** `modules/17-inventory.md` §15.
