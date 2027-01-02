## 2027-01-02: The simple task screen, step 1 (branch `feat/simple-task-screen`; migration `20271106000000`, apply BEFORE the merge)

- Owner: "I really want ease of use"; look and steps approved in the mock-up, plan approved 2 Jan. New page `/tasks/work`: one list with the open task beside it. Reply, finish, approve and send back without changing page.
- Offered person by person: the protected action `use_simple_tasks`, granted to the owner only. Everyone else sees no change.
- Undo for 5 seconds after finishing, approving or sending back: nothing is sent until then. Leaving the page sends it.
- "Not opened" comes from the new `task_reads` (also written by today's Task Detail), not from Acknowledge, which counts as an active day.
- `approveTaskFromList` is now one case of `reviewTaskFromList` (submit, approve, return); Assigned By Me behaves as before.
- **Not in this step:** the one-line New task, photos in a reply, the order number field, search, filters, Who is late, pin, edit, redirects from the old pages, an alert for a new task, Messages, the Operations screen.
- **Database:** new objects only (one action, its owner grant, one table, one function). No existing table or row changes.
- **Rollback:** revert the commit; then, if wanted, the drop statements at the top of the migration.
