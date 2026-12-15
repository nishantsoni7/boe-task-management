# 2026-12-15 — Tasks › Follow-ups: adding a point and Done save faster

Owner, after the new-name fix (#1276): "Fix the slow add point and Done too".

No SQL. No data changes.

- **Why they were slow.** After every save (add a point, Done, Hide, Move, Delete, Undo, Talk, a note) the board reloaded everything, including the staff names from `/api/tasks/people`, a server route that runs several checks one after another. A new point stayed grey, and the "Done ✓" message waited, until that finished.
- **Now.** The reload reuses the staff names already on the page; they are read once when the page opens (again only if that first read came back empty). A reload is now just the Follow-ups reads.
- **A new point** is put on the board from the saved row itself, so it stops being grey as soon as it is saved.
- **Unchanged.** A failed save still shows "That did not save" and reloads. Add to follow-up on a task works as before.
- Code: `loadFollowUps(knownTeam)` and `addFollowUp` (returns the saved point) in `src/lib/followUps/followUpsData.ts`; the query and `add` in `src/components/followUps/FollowUpsBoard.tsx`. Dossier 11, Follow-ups "Saves, faster"; the table row in `01_APP_CONTEXT.md`.
