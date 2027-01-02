## 2027-01-02: The simple task screen, step 2, and the new-task alert (branch `feat/simple-task-screen-2`; migration `20271108000000`, apply BEFORE the merge)

- **Everybody:** a person is alerted when somebody else gives them a task (owner, 2 Jan: "Yes Alerts should be sent"; off since September 2026). Never for a task for oneself. The 99 old hidden alerts stay hidden. On a phone it arrives once that phone is registered.
- **People switched on for `/tasks/work` (the owner only so far):** New task in one line with person, order, date, High and files; files in replies; search over open and finished tasks and their comments; filter; "Who is late"; a three-dot menu (edit text, pin, on hold, copy, meeting, cancel); due date, priority and order changed in the open task. The Task Management tile and task notifications open this screen.
- **New column `tasks.order_number`.** Empty for every existing task: those are still read from the title.
- **A giver may pass an unopened task to somebody else** (`reassign_unopened_task`). Once it was opened, the old rule holds: cancel and copy.
- **Not in this step:** redirects from the old task pages, Messages, the Operations screen, quotation requests on this screen, a history line for a changed order number.
- **Database:** one column, one function; `tasks_enforce_review_path()` and `notifications_push_dispatch()` replaced with one condition changed in each. Alters `tasks`, so a backup first.
- **Rollback:** revert the commit first (the screen reads the column), then the statements at the top of the migration.
