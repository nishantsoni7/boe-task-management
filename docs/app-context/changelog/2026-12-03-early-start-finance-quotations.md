# 2026-12-03 — Finance and Quotations start reading while access is checked (page speed, no SQL)

- **Why.** Owner, 3 Dec 2026: opening a page feels slow. On both modules the page's data was only asked for after the module permission check had answered.
- **What.** Both layouts use `ModuleGuardStartsEarly` (already used by Task Management and Sales): the page is built hidden and inert, starts its reads, and is shown only on a yes. Permissions and the database rules are unchanged.
- **Waits for the yes.** Following a `?new=1`, `?request=` or `?payment=` link in Finance, the cursor on New expense, and the `?new=1` box in Quotations.
- **Expected gain.** About 0.1-0.3 s on a fresh open. Not measured until live.
