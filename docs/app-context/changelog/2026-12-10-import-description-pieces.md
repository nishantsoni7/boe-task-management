# 2026-12-10 — Quotations: Import splits every piece of a Description

Follow-up to 2026-12-09-import-description-column. No SQL.

- A Description with several pieces (bed + back panel) fills Dimensions and Material, each piece labelled; before, it went whole into Remarks.
- A size line without a dash (`6'0" x 2'7" x 2'0" Ash Wood Veneer`) splits too; other lines go to Remarks.
- A measure ending in H (`1'6"H`) now becomes inches.
- Code: `splitDescription` in `src/lib/quotations/importBoq.ts`; test in `importBoq.test.ts`. Dossier section 49.
