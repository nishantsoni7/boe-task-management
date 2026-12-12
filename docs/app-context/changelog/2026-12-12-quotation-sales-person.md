# 2026-12-12 — Quotations: always asked who a quotation is for, and the sales person can be changed

Owner: "it should always ask whether i am creating this new lead for me or for sales team ... or allow me to modify the sales person of a created lead", then "Yes, build it". Cause: Duplicate and "Make quotation" on a lead gave the quotation to whoever pressed the button. This change has a migration: `20271013000000_quotation_set_owner.sql` (one new function; no table or data change, so no backup is needed). APPLIED to production 12 Dec 2026 about 14:42 IST after a dry run (one file) and a rolled-back rehearsal on the live schema.

- An administrator or the pricing desk is asked "Who is this quotation for?" (Me, or a sales person) with nothing pre-selected: New quotation, From client's message or file, Duplicate, and Make quotation on a Sales lead.
- The sales person of a quotation can be changed from the list's Sales person name or the quotation's ⋯ menu. The quotation number stays; the printed contact details and My quotations follow the new person.
- Code: `SalesPerson.tsx` (new), `LeadStep.tsx`, `DuplicateQuotationDialog.tsx`, `ListScreen.tsx`, `TopPanel.tsx`, `BuilderScreen.tsx`, `LeadQuotes.tsx`, `ConvertDialog.tsx`, `api.ts`. Dossier 29 section 55.
- Rollback: drop function `public.quotation_set_owner(uuid, uuid)`; revert the code.
