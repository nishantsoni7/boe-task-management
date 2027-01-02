## 2027-01-02: "Needs you now": the leads being lost come first (branch `feat/needs-you-now`; migration `20271103000000_sales_needs_you_now.sql`)

- Owner approved a clickable preview. The old At risk list caught about 790 of 1,070 open leads, so nobody could act on it. One rule with six reasons now picks about 55.
- **My day** opens on "Needs you now", with the reason on each lead. Leads from ClickUp nobody has worked are in "Old leads" at the end.
- **Team** starts with a table by salesperson: updates in 14 days, how many leads need action, and why. Every number opens its leads. People with few updates get "Give to someone else" (with Undo), active people get "Remind".
- **Morning alert:** "6 leads need you now", what they are, and how many others can wait.
- **Database:** functions only. No lead was changed. Five new functions, four replaced (each still answers everything it did before).
- **Different from the preview:** My day's bar says how many are done today and how many still need you, because the database does not keep how many were urgent this morning. The "Enquired again" and "Opened quotation" columns show only when there is one.
- **Rollback:** revert the commit, then follow the ROLLBACK note at the top of the migration.
