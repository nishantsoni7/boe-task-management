# 2026-12-09 — New quotation: add the lead without leaving

Branch `feat/quote-new-lead`, PR pending. No SQL, no migration, no permission change. Rollback: revert the PR.

The owner kept starting a quotation and finding the client was not a lead yet, then going Modules → Sales → Lead Master → Add lead and back.

- **New lead** in the New quotation window (and in "From client's message or file"), for people with the Create right on Sales. What was typed in the search fills the number or the name. The same fields and checks as Sales' Add lead; saving makes the lead in Sales and goes straight on to the quotation. A number that is already a lead the person can open gives **Make the quotation for lead #N** instead.
- **Open the full Add lead in Sales** (for files): Add lead shows it is for a quotation, and saving returns to New quotation with the new lead already chosen.
- Files: `src/components/quotations/NewLeadInline.tsx` (new), `LeadStep.tsx`, `ListScreen.tsx`, `quotations.module.css`, `src/components/salesLeads/AddLeadScreen.tsx`, `src/app/sales/lead-master/new/page.tsx`, `leadStep.dom.test.tsx`. Dossiers 27 (section 14) and 29.
