# 2026-12-23 - Picture credits page: who, what, new or edit; repeat warning

- `/image-editor/usage` rebuilt: date and person filters, totals, three pie charts (person, tool, new / made again / edit), daily and time-of-day pattern, per-person table, items that took the most tries, every press. Switches and allowances are on a second tab, "Limits".
- Migration `20271053000000_picture_credit_press_detail.sql` (two nullable columns on `image_credit_ledger`): **NOT APPLIED** at the time of writing. The page works without it; apply it before or soon after merging so new presses are labelled.
- Hotel Catalog asks before making a fresh picture of something that already has one.
