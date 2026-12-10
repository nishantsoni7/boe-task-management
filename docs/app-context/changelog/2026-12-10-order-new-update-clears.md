# 2026-12-10 — Opening an order clears its "New update" again

No SQL.

- **The problem (owner).** On Confirmed Orders, an order with a blue "New update" kept it after the owner opened the order and came back.
- **Why.** Opening an order asks `/api/notifications/mark-read` to mark the reader's notices about it read (`{ entityId }`, no category). The route then treated the request as a Task notice and only looked at the Task feed's rows. The routine Order-update rows (`order_update_*`) are in no inbox category since the major-only inbox (23 Nov), so nothing was marked and the mark stayed.
- **The fix.** `entityId` has its own path in the route: it marks every unread row of the caller whose `entity_id` is that record. It is still limited to the caller's own rows (`user_id = caller`), so another reader keeps their own mark.
- **Tests.** A new end-to-end case in `src/app/api/notifications/routeBehaviour.test.ts` (sends exactly what the Order page sends); `taskGroupScope.test.ts` updated for the new branch.
- Not seen signed in yet. Rows marked before this fix are not changed: the mark on order 550 clears the next time the order is opened.
