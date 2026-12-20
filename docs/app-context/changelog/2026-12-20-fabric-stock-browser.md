# Fabric Stock: one card per fabric, filters and "I need" (20 Dec 2026)

- **What.** `/inventory/fabric-stock` becomes the sales view of the ERP stock: one card per fabric with its rolls added up, search across every word, Type, Catalogue (with one pill per regular catalogue), Colour with near families ("Near match"), a "Metres available" card and "I need fabric for N pieces × m per piece" showing only fabrics with enough metres, closest fit first. Library rate shown when the same catalogue and code are in the Fabric Library.
- **Why.** Owner, 20 Dec 2026: salespeople pick fabric with the client and need to know fast what is in stock in enough quantity. Step 1 of the fabric selection plan (preview https://claude.ai/artifact/SVWFzV4WwM1NaCziusrLQv).
- **Database.** No SQL. Reads six named fields of `fabric_stock_items.raw`, never the whole record.
- **Rollback.** Revert the commit.
- **Dossier.** `modules/17-inventory.md` §15, last entry.
