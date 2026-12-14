# 2026-12-14 — Quotations: Save no longer fails on a product whose room type is gone

Owner, from a screenshot of QT-D-01037 (Hilton Jaipur): Save showed "Check the quotation: a line names a room type that is not in the quotation" and the quotation could not be saved.

No SQL. No data changes.

- Cause: a product on screen still pointed to a room type that was no longer in the quotation. The builder shows such a product outside any room type, but `quotation_save` refuses an unknown `area_key`. One way in: "Product removed", then remove a room type, then Undo (the Undo restores the old product list with its old room-type keys).
- Fix: `saveDoc` (`src/lib/quotations/api.ts`) sends `area_key: null` for a product whose room type is not in the quotation, so it saves outside any room type, as the screen shows it. Totals are unchanged (`lineQty` already counts it as quantity × 1).
- Test: `quotations.test.tsx`, "a product whose room type is gone saves outside any room type". Dossier 29, section 7 (Traps).
