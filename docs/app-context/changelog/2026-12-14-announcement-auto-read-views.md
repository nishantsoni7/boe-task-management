# 2026-12-14 — Announcements: opening one marks it read; who opened it, when and how often

Owner: remove the "I have read this" button ("no one presses it"); opening the announcement counts as read; an option to see who viewed each announcement, when and how many times; this record is not needed after the announcement is over, so delete it 15 days later. "Yes, build it" to the plan.

Migration `20271018000000_announcement_views.sql` (adds a table and a step that deletes rows: backup before applying). APPLIED to production 14 Dec 2026 15:47 IST, after a verified backup and a rolled-back rehearsal on the live database (dry run listed only this file). Checked after: RLS forced, the 15 existing reads copied in as 15 views, recorded in the migration history, the cleanup helper not callable by clients, no rehearsal rows left.

- New table `announcement_views`: one row each time a recipient opens an announcement. RLS forced; admins only may read; clients write nothing. Every existing read was copied in as one opening at its read time.
- `acknowledge_announcement(uuid)` keeps its name, signature and checks. The announcement page now calls it on every opening (no button): first read time kept, one view added each time.
- Cleanup: 15 India days after an announcement's last day (its end date, or the day it was ended early if sooner), its views and reads are deleted (`announcement_activity_cleared`). There is no scheduled job: the cleanup runs whenever anyone opens any announcement. The first opening after the apply clears every announcement already past that point.
- Announcement page: no button; a "Read on …" line; an error line if the opening could not be recorded. Each page open (a refresh too) counts once.
- Control Center › Announcements: "N of M read" opens the list with, per person, "Opened 14 Dec, 3:05 pm" or "Opened 3 times · first … · last …", or "Not opened yet". Past announcements whose record was deleted say "Viewing record deleted".
- Code: `src/app/announcements/[id]/page.tsx`, `src/app/admin/control-center/announcements/page.tsx`, `src/lib/announcements.ts` (`announcementActivityCleared`, `summariseViews`, `formatAnnouncementTime`), `useAnnouncements.ts` (comments), tests. Dossier 22, section 14.
