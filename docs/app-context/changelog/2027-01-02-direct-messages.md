## 2027-01-02: Messages between two people (branch `feat/simple-messages`; migration `20271109000000`, apply BEFORE the merge)

- **People switched on for `/tasks/work` (the owner only so far):** a new page, Messages. Words and files to one person, half-written messages kept per person, "sent" and "seen", days as headings, older messages on request. New messages are counted in that screen's menu and on the Task Management tile.
- **Make it a task:** a switch in the message box, off by default. It saves an ordinary task through the same door as New task (due date, High, similar-task question) and shows it in the chat with a link.
- **The owner reads every chat** (owner, 2 Jan: "I as an admin should also be able to read private messages"): "Read team messages", read only, never shown as seen. A protected permission, `read_all_messages`, granted to the owner only; another administrator does not get it by role. One line in Messages tells everybody: "The admin can read messages here."
- **Phone alert:** "New message", without a name or the words, at most once in ten minutes per sender. Follows the Tasks switch. Not listed in Notifications.
- **Not in this step:** editing or deleting a message, groups, live updates (read again every 10 seconds while Messages is open), search inside messages.
- **Database:** new objects only (one table, five functions, one trigger on that table, one private file bucket, one permission, one alert type). No existing table is altered, so no separate backup first.
- **Rollback:** revert the commit first, then the statements at the top of the migration.
