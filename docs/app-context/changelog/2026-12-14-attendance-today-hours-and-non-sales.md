# 2026-12-14 — Attendance Today: 7-day hours, and Non Sales staff in the same layout

Owner: "add the hours total to each Today row", then "For the non sales staff the layout is still the old one only. should be same everywhere". No migration.

- **7-day hours:** each Today row has a total of the hours worked on its last 7 working days. On desktop it's a column; on phone cards it's a line under the cells. Absent days count as nothing.
- **Non Sales staff:** the folded section is now drawn exactly like the staff list above it:
  - name with Machine ID and type, the last 7 working days as time cells, 7-day hours, In, Out, Hours, Status
  - phone cards the same as the staff cards
- **Where their week comes from:** the Today route now also reads the machine punches for the 7 working days before the day, plus the holidays in that range. Their in/out and after-lunch hours use the same rules as a BOE One row.
- **No late mark:** Non Sales staff have no schedule, so their days read P, MP, A or H.
- **Rollback:** revert the commit. See dossiers 03 (section 13) and 04.
