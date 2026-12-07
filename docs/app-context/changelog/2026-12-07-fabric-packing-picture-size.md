# 2026-12-07 — Quotations: the picture in Fabric and packing is its full size again

Owner, with a screenshot of QT-S-01020: "in the fabric and packing section of quotation, the images are not clearly visible and is getting cut."

- **What was wrong.** The Fabric and packing table (`CostingPage.tsx`) and the Client choices "Copy to…" list (`ChoicesPanel.tsx`) both used the class `.cpThumb` in `quotations.module.css`. The Copy to… rule (36 × 30 px, a grid) was added lower in the file on 25 Nov 2026 (#1041) and won, so the table's picture was drawn at 36 × 30 instead of 70 px wide, and a tall picture was cropped inside that box.
- **The fix.** The table's picture tile has its own class, `.cpProdThumb` (70 px wide, 160:136, whole picture shown; 44 px on a phone). The Copy to… list keeps `.cpThumb` and looks as before.
- No SQL. Files: `CostingPage.tsx`, `quotations.module.css`.
- **Checked.** The five test files that read these two files pass (123 tests). Not seen in a browser.
