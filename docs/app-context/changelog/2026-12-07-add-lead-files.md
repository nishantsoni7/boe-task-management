# 2026-12-07 — Add lead: two columns, and the enquiry's photos and files

The owner asked for photos and documents (one or several) on Add lead, with drag and drop and copy and paste, and for the
form to fit without scrolling.

**What is new**

- **Two columns.** Left, who it is: mobile number, lead source, name, email, location. Right, what they asked for: the
  requirement and the photos and files. On a laptop (1514 css px at 125%) the whole form and the Save bar show without
  scrolling; below 900 px it is one column, and a phone is unchanged in order.
- **Photos and files.** Choose files, drop them anywhere on the page, or paste a screenshot or files copied in a folder
  (Ctrl + V). Up to 10 files, 10 MB each: photos, PDF, Word, Excel, PowerPoint, CSV or text (the same rule as an update's
  files). A pasted text in a box stays text, even when the clipboard also carries a picture (Excel and Word do that).
- **How they are saved.** Nothing uploads until the lead is saved. Then each file uploads into the lead's folder and all of
  them go on the lead in one call, as one entry in its activity: "Photos and files from the enquiry." The Lead Board shows
  and opens them like an update's files. The entry changes nothing else on the lead: no stage, follow-up, last activity,
  contact or try, and Day Close does not count it.
- **If a file does not upload,** the lead is already saved and the form locks. "Try the files again" or "Go on without
  them" (the files that did go up are kept).

**Database:** migration `20270923000000_sales_add_lead_files.sql`. `sales_lead_files_can_write` re-created with one more way
in (the person who added the lead may upload to it for 30 minutes after adding it); new function
`add_sales_lead_enquiry_files(p_id, p_files)`. No table, column, policy or row is changed, so no backup is needed first.
Rehearsed on the live database in a rolled-back transaction: 13 checks passed, then no residue. **APPLIED 2026-12-07 15:47 IST**
(`db push`, dry run listed only this file; recorded in the migration history), before the code was merged.

**Rollback:** drop `add_sales_lead_enquiry_files(uuid, jsonb)`, re-run `sales_lead_files_can_write` from 20270722000000.
Entries already added stay and read like any update's files.
