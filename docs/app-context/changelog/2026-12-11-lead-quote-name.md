# 2026-12-11 — Lead Management: the quotation's name on the lead

Owner: "show the name on the lead page too", after quotations got an internal name earlier the same day (#1245). This change has a migration: `20271009000000_quotation_for_lead_name.sql`. It is read-only (one function restated), so it needs no new backup. APPLIED to production 11 Dec 2026 about 12:31 IST, after a dry run that listed only this file.

- The lead panel's Quotations line shows the name after the number, on the first line and in the "+N more" rows. A long name is cut with … and shown whole on hover.
- The "Client confirmed the order?" box shows "QT-… · name" beside each quotation, so the right one is picked.
- No name shows nothing. Renaming stays in Quotations.
- Code: `quotation_for_lead` in the migration; `quote_name` on `LeadQuotation` in `api.ts`; `LeadQuotes.tsx`, `ConvertDialog.tsx`, `leadBoard.module.css` (`.qName`). Tests: PGlite suite (2 checks), `leadQuotes.dom.test.tsx`, `convertDialog.dom.test.tsx`, the migration ledger in `participantAndOrderTotalSecurity.test.ts`.
- Rollback: re-create `quotation_for_lead` from `20270812000000`, then revert the code.
