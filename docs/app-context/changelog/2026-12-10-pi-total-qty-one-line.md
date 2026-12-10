# 2026-12-10 — PI products: the total piece count stays on one line

CSS only. No SQL.

- On the PI page's products table, the Total row's piece count (for example 110) broke over two lines, because the Qty column is 52px wide. `.pi-products-total td` in `src/app/globals.css` now has `white-space: nowrap`, so the number uses the cell's padding and stays on one line (fits up to four digits).
