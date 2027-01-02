## 2027-01-02: The Operations screen (branch `feat/operations-screen`; migration `20271112000000`, apply BEFORE the merge)

- **Nobody sees it until they are switched on** (Control Center, Task Management, "Use the Operations screen"). Everybody else's screens stay as they are.
- **For Operations people:** BOE One opens on a screen laid out like Team Sync: Home, DMs, Tasks, Team, and Alerts and Me at the bottom. Same tasks, same messages, same rules as Sales; only the look and the order of things differ.
- **A message starts as a task**, as in Team Sync. Somebody who does not have Messages yet gets the task, and the screen says so.
- **More than Team Sync has:** Send back with a reason, a tick inside the open task, Undo for five seconds.
- **Not in this step:** voice messages, "Active now", group chats.
- **Start page:** `/` now goes to `/modules?start=1` (phone: `/phone?start=1`), which only Operations people leave.
- **Database:** one permission, one new function (`mark_task_unread`), one function replaced (`messages_open_for`, accepts either screen). No table or data is altered, so no separate backup first.
- **Rollback:** revert the commit first, then the statements at the top of the migration.
