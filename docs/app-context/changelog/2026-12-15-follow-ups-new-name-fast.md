# 2026-12-15 — Tasks › Follow-ups: a new name opens its box at once

Owner, with a screenshot of Follow-ups: "When i add a new name it takes very long around 7-8 seconds".

No SQL. No data changes.

- **Why it was slow.** Picking a name that had no box saved the name and then reloaded the whole board before showing the box. That reload includes `/api/tasks/people`, a server route that checks sign-in, the account and the permission one after another (and may first have to start up). The box waited for all of it.
- **Now.** The name is saved (two quick database calls) and the new box goes straight into the page's data, with the cursor in it. No full reload. A failed save still shows "That did not save" and reloads.
- **Unchanged.** Adding a point, Move and Done still reload after the write (the point shows at once while it saves).
- Code: `startBox` in `src/components/followUps/FollowUpsBoard.tsx`. Dossier 11, Follow-ups "New name, faster"; the table row in `01_APP_CONTEXT.md`.
