# 2026-12-12 — Quotations list: grouped by lead, simpler rows, a choice of order

Owner: the list "is looking messy. non important details can be removed"; chose design B; then "Pending from should be removed and Last Activity should be shown" and the order "editable as per Quote no or Last Activity". This change has a migration: `20271016000000_quotation_list_lead.sql` (one function restated so the list knows each quotation's lead). APPLIED to production 12 Dec 2026 17:59 IST. No table or data change.

- Each lead's name appears once, with its quotations beside it.
- Gone: the line count, the waiting time, the Lost and Archived filters while empty. Rename, Duplicate and Delete are in a ⋯ menu.
- Last activity is the later of a change and the client opening the quotation.
- Order by Last activity or Quote no, newest or oldest.
- Rollback: run `quotation_list` from 20271014000000 again, revert the code. Dossier 29 section 58.
