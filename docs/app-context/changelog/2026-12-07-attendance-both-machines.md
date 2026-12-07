# 2026-12-07 — Attendance: one day from both machines

Owner: in November and still in December the team punches on the old machine, on the new machine, or on both, and nobody is sure the new machine's data is arriving. "Verify data from both, take the maximum by merging both, then calculate the attendance."

- The old machine's Excel can be uploaded for every month again. December 2026 onward used to be refused.
- A day the new machine already saved is joined with the upload: the earliest punch-in and the latest punch-out of the two. Punches under 5 minutes apart are one punch.
- Upload > preview has a new "Both machines" list: per person and day, the old machine (Excel), the new machine and what will be saved. Days that differ show first.
- The new machine's writer joins its day with the day already saved, so a machine punch can make a day longer and never shorter.
- A day only one machine holds is kept as it is.

Found while checking (read-only on production, 7 Dec): no Excel was uploaded for November yet; the 40 machine days of 2-8 Nov are intact; the new machine's last message reached BOE on 2 Dec at 18:27 IST and nothing has come since, for any ID. The receiver answers and its code did not change, so the cause is on the machine or Minop side.

Not in this change: punches under old Machine IDs that are linked to nobody (ID 12, 16 punches 6-30 Nov; ID 3, one punch) are not merged. A joined day cannot be shortened by a second upload; use a correction.

No migration. Code: `src/lib/attendance/bothMachines.ts`, `planMachineDays`, `/api/attendance/preview`, `/api/attendance/import`, `src/app/attendance/upload/page.tsx`. Tests: `bothMachines.test.ts`, `machineAttendance.test.ts`, `stage2Security.test.ts`.

Rollback: revert this pull request. Days already joined stay joined; nothing else in the database changes.
