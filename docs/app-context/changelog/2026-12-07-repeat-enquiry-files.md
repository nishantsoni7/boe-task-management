# 2026-12-07 — Add lead: photos and files with a repeat enquiry too

The owner: "Add files to the repeat enquiry too".

**What is new**

- When the typed number is already a lead, the warning offers "Same customer: record a repeat enquiry". With photos or
  files queued it now reads "... record a repeat enquiry with N files", and the files go on that existing lead as one entry
  in its activity: "Photos and files from the repeat enquiry." Nothing else on the lead moves.
- The person recording it often does not hold the lead and may not see it. They may add the files for 30 minutes after
  recording the enquiry; the holder sees them on the Lead Board.
- If a file does not upload, the enquiry stays recorded and the button stays: pressing it again sends the files without
  recording the enquiry twice.

**Database:** migration `20270924000000_sales_repeat_enquiry_files.sql` re-creates `sales_lead_files_can_write` and
`add_sales_lead_enquiry_files` (same signatures and grants). No table, column, policy or row is changed, so no backup is
needed first. Rehearsed on the live database in a rolled-back transaction: 9 checks passed, then no residue.
**APPLIED 2026-12-07 17:22 IST** (`db push`, dry run listed only this file; recorded in the migration history), before the code was merged.

**Rollback:** re-run sections 1 and 2 of `20270923000000_sales_add_lead_files.sql`. Entries already added stay.
