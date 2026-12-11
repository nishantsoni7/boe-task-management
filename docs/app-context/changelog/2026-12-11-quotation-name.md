# 2026-12-11 — Quotations: a name for each quotation, seen only inside BOE

Owner: "When we create multiple quotations for same customer, we should be able to rename it so we can differentiate from the name how the given quotations are different from each other", then "Yes, build it". This change has a migration: `20271007000000_quotation_name.sql` (it adds a column, so a backup comes first). APPLIED to production 11 Dec 2026 about 12:05 IST, after a verified backup, a dry run and a rolled-back rehearsal on the live schema.

- The list shows the name after the client ("Jaivardhan · Teak, no fabric"), and search finds it. A pencil on the row renames it, for whoever may edit that quotation.
- The quotation page shows it in the title. **Rename…** is in its ⋯ menu and works with unsaved changes on screen.
- Duplicate asks for a name for the copy. The original's name is never copied.
- It is never printed, never on the client link and never in the WhatsApp message. Renaming works at any status.
- Code: `quotation_rename` and `quotation_list` in the migration; `renameQuotation` and `quote_name` in `api.ts`; `RenameQuotationDialog.tsx`, `ListScreen.tsx`, `TopPanel.tsx`, `BuilderScreen.tsx`, `DuplicateQuotationDialog.tsx` and `duplicate.ts`. Tests: PGlite suite (13 checks), `duplicate.test.ts` and `listColumns.dom.test.tsx`. Dossier 29 section 52.
- Rollback: re-create `quotation_list` from `20270817000000`; drop function `public.quotation_rename(uuid, text, timestamptz)`; drop column `quotations.quote_name`. Then revert the code.
