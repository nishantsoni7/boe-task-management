# 2026-12-06 — Quotations: the Excel shows fabric and packing as a table

The Excel download of a quotation showed fabric and packing only as words on its "Client choices" sheet ("₹3,250 per piece", "Packing · ₹600 per piece"). The owner asked for the same table the builder shows.

The Excel now has a sheet named "Fabric and packing": one row per product with its picture, quantity, metres per piece, rate per metre, fabric per piece, fabric × quantity, packing type, packing per piece and packing × quantity, and an "All pieces" row with the totals. The amounts are live formulas: a quantity changed on the first sheet, or a metre, rate or packing price changed here, updates the Fabric and Packing lines and the total of the quotation.

The "Client choices" sheet no longer carries prices and lists only products that have a real choice (fabric, finish or another choice), as the second PDF does.

No database change. Section 39 of the Quotations dossier is corrected: migration `20270914000000` was applied on 6 Dec 2026.
