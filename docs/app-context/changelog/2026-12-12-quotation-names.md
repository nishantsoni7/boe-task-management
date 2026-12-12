# 2026-12-12 — Quotations: every quotation has its own name, shown apart from the lead

Owner: "Quotation name to be kept seperate then the Lead Name" and "each quotation will require its own unique name", then "Yes, build it". This change has a migration: `20271015000000_quotation_name_unique_per_lead.sql` (one unique index, four functions restated). Applied to production on 12 Dec 2026, before the merge, after a verified backup.

- A name is asked whenever a quotation is started, including a duplicate. No two quotations on one lead share it.
- Requests and the Quotations list have separate Lead and Quotation columns.
- "Make quotation" on a lead opens the New quotation window for everybody.
- Old quotations with no name stay as they are ("Add name"), and need one before they go to a senior.
- Rollback: drop index `quotations_lead_name_key`, run the four functions from their earlier migrations, revert the code. Dossier 29 section 57.
