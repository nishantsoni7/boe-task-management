# 2026-12-14 — Attendance: Month register, everyone's month one row each

Owner, on the Today page: "This is really not the correct way to view attendance", asking for each person's whole month in a row, after looking at the best attendance software. Two mockups were shown; the owner chose Option A ("Build Option A"). No migration.

- New page `/attendance/month`, the first Attendance tab and where the sidebar lands. Today stays as the next tab.
- One row per person; a code per day (P, LT, LE, MP, HD, A, LV, H), Sundays striped, today live from the machine.
- On the right: on time, late or early, missing punch, half day, absent, leave, and the score. Tiles above, a name search, a Needs attention filter and Download Excel.
- Clicking a day shows its in and out times and hours, with a link to Monthly Review.
- The Overview route now also sends each day's punches and hours and each person's Machine ID. Nothing else changes.
- Rollback: revert the commit. Dossier 03 section 13.
