# 22. Announcements

Verified against checkout `852e0493`. Shipped by #215 (`528d3557`), form fix #216, launcher integration #218 and #262 (`994129e0`, "quieter announcement"). Not a module in the permission registry: announcements live in the BOE OS shell beside Home.

## 1. Purpose & users

- An administrator publishes a short notice (title, full text and, since 2026-12-11, up to 10 files: PDF, Word, Excel, PowerPoint or pictures) to NAMED employees for a window of India dates. While active, each recipient sees it on the Modules page until they open it (since 2026-12-14 opening it marks it read; there is no button), and can reopen it from Announcements for the rest of the window. Nobody else sees it at all.
- Users: administrators (`users.role = 'admin'`, active, not deleted) write and see who opened each one, when and how often; named recipients read. An administrator may also be a recipient (their own banner follows).

## 2. Status at commit 852e0493

- SHIPPED. One migration, `20270110000000_announcements.sql`, idempotent and purely additive (touches no existing table, function, policy, `notifications` or the `notification_type` enum). Production apply state not recorded in memory; the feature is on the Modules launcher in released code (#218/#262), so it is applied in practice (unverified; check `supabase migration list --linked`).
- 2026-12-11 (branch `feat/announcement-picture-attachment`, PR #1246): `20271012000000_announcement_attachments.sql` moves files to their own table, up to 10 per announcement, in several formats. APPLIED to production 11 Dec 2026 13:11 IST, after a verified backup, after a rolled-back rehearsal on the live database passed and the dry run listed only this file. See section 13.
- No memory notes exist for this module; this dossier is derived from code and the migration header.

## 3. Pages and API routes

- `/announcements` (list of the caller's active announcements; `AnnouncementsShell.tsx` shell, available to every signed-in employee), `/announcements/[id]` (full text + PDF).
- `/admin/control-center/announcements` (admin only; `page.tsx` + `AnnouncementForm.tsx`; tabs Current / etc.; Control Center layout admits admins only as the UI half).
- Components: `src/components/announcements/AnnouncementBanner.tsx` (Modules page banner; shows up to `ANNOUNCEMENT_BANNER_MAX_ROWS = 3` unread plus "more" count), `AnnouncementBell.tsx` (header panel). Used by `src/app/modules/page.tsx`.
- No API routes. Everything is Supabase RPC + Storage from the browser.

## 4. Database

Tables (RLS enabled and FORCED on all three; no client holds INSERT/UPDATE/DELETE; all writes via functions):

| Table | Notes |
|---|---|
| `announcements` | `title` 1-120, `summary` 1-280, `body` 1-20000 chars (CHECKs on btrim); `starts_on`, `ends_on` dates (`ends_on >= starts_on`); `ended_at/ended_by` set only by `end_announcement()` (pair CHECK); created_by/at, updated_by/at. Until `20271012000000` it also held one attachment in `attachment_path/name/size`; those columns are dropped there |
| `announcement_attachments` | (`20271012000000`) one row per file: `path` (unique, must start with the announcement id), `name` 1-255, `size` 1 B-10 MiB, `position` 0-9 (unique per announcement); cascade-deleted with the announcement; written only by `announcement_set_attachments()` |
| `announcement_recipients` | who may see each one (named people, never "everyone"); index by user |
| `announcement_reads` | one row per person per announcement, `read_at`; written only by `acknowledge_announcement()`; NOT in `public.notifications`; deleted 15 days after the announcement is over (`20271018000000`) |
| `announcement_views` | (`20271018000000`) one row per opening (`viewed_at`); admins only may read; written only by `acknowledge_announcement()`; deleted 15 days after the announcement is over |

Functions: helpers `announcement_india_date(timestamptz default now())`, `announcement_is_live(...)` (pure window rule), `announcement_caller_is_admin()` (SECURITY DEFINER, because `users` RLS hides rows), `announcement_visible_to_caller(uuid)`, `announcement_file_announcement_id(text)` (never raises, so storage policies fail closed); validator `announcement_validate_recipients(uuid[])`; internal writer `announcement_set_attachments(uuid, jsonb)` (no client may call it; replaces the files with the list given, in order; at most 10; each must already be in the bucket under the announcement id); writes `create_announcement(..., p_attachments jsonb)`, `update_announcement(..., p_attachments jsonb)`, `end_announcement(uuid)` (admin only); `acknowledge_announcement(uuid)` (the only employee write; no user parameter; called on every opening since 2026-12-14: keeps first `read_at`, adds one view, clears activity of announcements over for more than 15 days (`announcement_activity_cleared`); refused when the announcement is not currently visible, `ANNOUNCEMENT_NOT_VISIBLE`); reader `my_announcements()` (active list for the caller with own `read_at` and `attachments` jsonb `[{path, name, size}]` in order, newest first). Errors use `ANNOUNCEMENT_<CODE>: message` shown as-is: NO_RECIPIENTS, RECIPIENT_INACTIVE, ATTACHMENT_INCOMPLETE/PATH/MISSING/TOO_MANY, FORBIDDEN, ID_REQUIRED, DATES, NOT_FOUND, NOT_VISIBLE (the form adds UPLOAD for a failed upload).

Row security: announcements: admin all, others only those `announcement_visible_to_caller`; recipients and reads: admin all, others own rows.

Storage: bucket `announcement-files` PRIVATE, 10 MiB a file. Since `20271012000000` it takes PDF, JPEG, PNG, WebP, Word (doc, docx), Excel (xls, xlsx, csv) and PowerPoint (ppt, pptx); no macro formats. Policies: SELECT admin OR a recipient for whom the announcement is live AND an `announcement_attachments` row names exactly this object (a removed file or an ended announcement cannot be opened by employees); INSERT admin only under `{uuid}/{name}.{one of those endings}` (the policy is unchanged, the key reader `announcement_file_announcement_id` decides); DELETE admin only and only an object no `announcement_attachments` row names (orphans); no UPDATE. The browser uploads first, then calls create/update, which refuse a path naming a missing object.

Dates: INDIA dates, both ends inclusive (visible from 00:00 IST on `starts_on` to 23:59:59 IST on `ends_on`), computed on every read: no scheduled job. Verification block at the end of the migration raises if any object did not take.

Migration: `20270110000000_announcements.sql`. Local proof: `supabase/tests/run_announcements_local.sh` + `announcements_assertions.sql`.

## 5. Permissions & access

- No module key, no permission rows. Write authority = active non-deleted `users.role = 'admin'` checked INSIDE every write function (`announcement_caller_is_admin()`), plus Control Center layout (UI half).
- Read authority = named recipient + live today in India + active account. No role is consulted for reading.
- Because there is no permission module, `npm run permissions:check` does not cover it and Control Center cannot grant "who may publish"; adding a non-admin publisher would need a new design.
- Recipients removed on edit lose sight immediately; their read row stays as history. Edits keep everybody's acknowledgements (a typo fix is not a new notice).

## 6. Business rules

- Audience must be at least one named, ACTIVE employee; otherwise refused.
- Default window in the form: today (IST) through day 15 inclusive (`ANNOUNCEMENT_DEFAULT_DAYS = 15` => `defaultAnnouncementWindow`). Creating with an end date already passed is refused (`ANNOUNCEMENT_DATES: the end date has already passed`).
- Admin may end one early (`end_announcement`, recorded: `ended_at/by`). Status labels for admin rows (`announcementStatus`): scheduled, active, expired, ended (UI mirror of `announcement_is_live`; the database decides visibility).
- Files (since 2026-12-11): up to `ANNOUNCEMENT_MAX_FILES` = 10 per announcement, each > 0 bytes and under 10 MB (`ANNOUNCEMENT_FILE_MAX_BYTES`); types in `ANNOUNCEMENT_FILE_TYPES` (must equal the bucket list, in order; `announcementsMigration.test.ts` checks it), picker list `ANNOUNCEMENT_FILE_ACCEPT`; a blank reported type falls back to the extension, a reported type the bucket refuses is refused whatever the name; object key `{announcementId}/{timestamp}_{random}.{ending}` (`buildAnnouncementFilePath`); signed URL TTL 300 s (`ANNOUNCEMENT_FILE_URL_TTL_SECONDS`), re-signed before expiry. `announcementFileKind(path)`: picture (inline), pdf (Open), download (Word, Excel, PowerPoint, saved under the uploaded name). No GIF, SVG, HEIC or macro formats.
- Limits in `ANNOUNCEMENT_LIMITS`: title 120, summary 280, body 20000.
- Summary (2026-12-11, owner: "remove the short summary that is not required"): the form has no summary box. The column is still required (1-280), so the form writes it from the full text (`announcementSummaryFromBody`: whitespace collapsed to one line, cut at 280 code points with "…"); the banner and lists show it as a two-line preview. The announcement page no longer shows a summary line (it would repeat the start of the text), also for older announcements that had a typed one. No migration.
- One query feeds banner, header panel and list: React Query key `['announcements','mine', userId]`, `staleTime` 60 s; opening an announcement updates all three. Since 2026-12-14 opening `/announcements/[id]` writes (one view, first read); every other page load writes nothing. Admin list key `['announcements','admin']`.
- The left-nav "Announcements" entry is drawn by `BoeOsLayout` only while `my_announcements()` returns at least one row (read or not) and not in View As; admins follow the same rule. The layout loads the list itself (no prop), so every page using it agrees.
- Not a notification: reading/marking/deleting ordinary notifications cannot affect announcement read state.
- Views and reads are kept until 15 India days after the last day (end date, or the day ended early if sooner), then deleted (section 14).

## 7. Key components & lib files

`src/lib/announcements.ts` (constants, `indiaDate`, `addDays`, `defaultAnnouncementWindow`, `formatAnnouncementDate`, `announcementStatus`, `bannerContent`, `announcementSummaryFromBody`, `ANNOUNCEMENT_FILE_TYPES`, `ANNOUNCEMENT_FILE_ACCEPT`, `ANNOUNCEMENT_MAX_FILES`, `announcementFileType`, `validateAnnouncementFile`, `buildAnnouncementFilePath`, `announcementFileKind`, `announcementFileCount`), `src/hooks/queries/useAnnouncements.ts` (`useMyAnnouncements`, `useAcknowledgeAnnouncement`, `announcementKeys`, `signAnnouncementFile`), `src/app/announcements/*`, `src/app/admin/control-center/announcements/*`, `src/components/announcements/*`, `src/app/modules/page.tsx` (banner integration, "latest announcement" in the compact launcher).

## 8. Decisions made & why

- Named recipients only, never "everyone": prevents accidental broadcast; no recipients = refused.
- Own `announcement_reads` table, not `notifications`: reading/deleting a notification must never clear an acknowledgement, and nothing is written because a page loaded.
- India dates computed on read: expiry needs no scheduler (BOE has no application cron; only the Image Editor cleanup cron exists).
- Writes only through admin-checked functions; RLS only decides SELECT. FORCE RLS to bind even the table owner.
- Private bucket with policies tied to the same visibility rule so a file can never be seen by someone the list hides it from.
- Launcher integration made "quieter" in #262 (one latest announcement, compact).
- 2026-10-29: on the launcher the announcement is no longer a row above the tiles. The newest UNREAD one is the first
  item of the For you panel (`src/app/modules/AttentionPanel.tsx`, `AnnouncementItem`); opening it acknowledges it on
  `/announcements/[id]` and it leaves the panel. Same `useMyAnnouncements` list; the bell is unchanged.

## 9. Known traps, gotchas, unfixed defects

- The `announcements.render.test.tsx` and migration tests pin source text; adding a migration may require ledger-pin updates (see other dossiers) and `announcementsMigration.test.ts` reads the migration file, so edits to it fail the test (never edit an applied migration anyway).
- `announcement_caller_is_admin()` is SECURITY DEFINER for a reason (users RLS); do not inline `users` subqueries into policies for non-admin callers.
- Date maths: `announcement_india_date` takes the instant as a parameter for testing; UI uses `Intl.DateTimeFormat('en-CA', timeZone Asia/Kolkata)`; do not use `new Date().toISOString().slice(0,10)` (UTC) for "today".
- The form grid once overflowed (fix #216: `minmax(0, 1fr)`); keep the pattern in new form columns.
- A removed file cannot be opened by employees even if they have the old signed URL after 300 s.
- The nav entry disappears when the last announcement expires or is ended; a cached list can keep it up to 60 s (staleTime).
- No push/email notification when an announcement is published: recipients only see it by opening the Modules page (design choice, not a bug).
- Stale staleTime 60 s: a new announcement can take up to a minute to show in an open tab.

## 10. Tests that guard it

- `src/lib/announcements.test.ts` (window, status, banner, file validation for every type, keys, page kinds, summary), `src/lib/announcementsMigration.test.ts` (migration contract, including that the bucket types equal `ANNOUNCEMENT_FILE_TYPES`), `src/components/announcements/announcements.render.test.tsx`. Run `npx tsx --test src/lib/announcements.test.ts src/lib/announcementsMigration.test.ts src/components/announcements/announcements.render.test.tsx`.
- SQL: `supabase/tests/announcements_assertions.sql` via `run_announcements_local.sh` (disposable DB only).

## 11. Open items / next planned work

- None recorded. Ideas implied by the design: a way for non-admin publishers, push notification, audience by department.
- Confirm apply state on production and that at least one end-to-end test announcement was acknowledged by a non-admin (not recorded).

## 12. Recheck before changing this module

- Read: `20270110000000_announcements.sql` (header + sections 4-9), `src/lib/announcements.ts`, `useAnnouncements.ts`, `src/app/modules/page.tsx` banner usage, `src/app/admin/control-center/announcements/page.tsx`.
- Query: `select * from my_announcements()` as a recipient (with `request.jwt.claims` set in a disposable DB), storage policies on `announcement-files`.
- Run: the three test files above and `run_announcements_local.sh` (it covers the first migration only); manually test as admin and as a named non-admin: banner, acknowledge, several files (picture inline, PDF opens, Word/Excel download under its own name), ended early, expired.

## 13. Several files per announcement (2026-12-11)

- Owner, in order: "Images as attachments should also be allowed" ("Yes, one file"), then "allow mutiple attachment upload like PDF, excel, image" and "More than once doc should also be allowed in different format", then "Yes, build it" to: up to 10 files, PDF, Word, Excel, PowerPoint, pictures. The one-picture migration was never applied; it was replaced by this one, renumbered to `20271012000000` because other sessions had already applied `20271009000000` and `20271011000000`.
- Migration `20271012000000_announcement_attachments.sql`: table `announcement_attachments` (RLS forced, clients SELECT only); every existing attachment copied in at position 0 (3 rows in the rehearsal), then the three columns, their two CHECKs and `announcement_check_attachment` dropped; bucket types widened; key reader widened; SELECT and DELETE storage policies read the new table; create/update take `p_attachments jsonb`; `my_announcements` returns `attachments jsonb` (dropped and created again, its return type changed). Adds a table and moves data, so a backup came first (taken and verified 11 Dec 13:09 IST). APPLIED to production 11 Dec 2026 13:11 IST, after a verified backup. Between applying and the merge going live, Control Center > Announcements errors and publishing fails; the Modules banner keeps working. Checked after: 3 file rows, each with its stored file; old columns gone; bucket private with 11 types; RLS forced.
- Screens: the form lists the kept and new files with Remove, "Choose files…" / "Add files…" (multiple), at most 10, each checked before upload (`validateAnnouncementFile`, the file's name in each message); uploads one by one, then one RPC with the whole list; removes the new uploads on failure and the dropped old files on success. The page shows pictures inline (tap: full size), PDFs with Open (new tab), other files with Download (the signed link carries the uploaded name, `signAnnouncementFile(path, ttl, downloadAs)`); a file that cannot be signed shows its own message. The desktop PDF preview (iframe) is gone. Lists show a paperclip and "N files".
- Key ending: the file's own when it matches its type (.jpeg stays .jpeg), else the type's; a .csv that Windows reports as an Excel file is stored as .xls and still downloads as its own name.
- Proof before merge: a rolled-back rehearsal on the live database (the migration's self-check; an admin published with Word, Excel and a picture, edited to a picture and a PowerPoint in that order; 11 files and a missing file refused; a GIF upload refused; the employee saw exactly the two files in order and could neither upload nor edit), a residue check (live bucket still PDF only, no new table), and `db push --dry-run` listing only this file.
- Rollback: restore from the backup taken before applying (the migration header lists the steps by hand).
- Same branch, same day: the Short summary box was removed from the form (owner: "remove the short summary that is not required"); see section 6. No migration: the `summary` column and its CHECK stay, filled from the full text.

## 14. Opening marks it read; who opened it, when and how often (2026-12-14)

- Owner: "remove the I have read button. no one presses it"; opening the announcement page counts as read; "an option to view who viewed the annoucements and when and how many times"; the record is not needed after the announcement is over, delete it 15 days later; "Yes, build it".
- Migration `20271018000000_announcement_views.sql` (APPLIED to production 14 Dec 2026 15:47 IST, after a verified backup and a rolled-back rehearsal on the live database; 15 existing reads copied in as 15 views): table `announcement_views` (id, announcement_id, user_id, viewed_at; RLS forced; SELECT admin only; no client writes), filled with one row per existing read at its read time; helper `announcement_activity_cleared(ends_on, ended_at, on)` (true once 15 India days have passed since the last day = end date, or the India day it was ended early if sooner; no client may call it); `acknowledge_announcement(uuid)` restated: same signature, checks and return (first read time), and now also inserts one view and deletes the views and reads of every announcement whose activity is cleared.
- No scheduled job: the cleanup runs whenever anyone opens any announcement (shortcut, commented in the migration; a daily job would be the upgrade). The first opening after the apply clears every announcement already past the 15 days.
- The page (`/announcements/[id]`) calls it once per opening from an effect (a ref keyed on the id, so the list refetch and StrictMode do not record twice); a refresh is a new opening. Footer: "Read on …", or the error if the opening could not be recorded. An admin previewing an announcement they are not a recipient of records nothing.
- Control Center: the list reads `announcement_views(user_id, viewed_at)`; "N of M read" (still from `announcement_reads`) opens per-person lines ("Opened 14 Dec, 3:05 pm", "Opened 3 times · first … · last …", "Not opened yet") via `summariseViews` and `formatAnnouncementTime`; once `announcementActivityCleared` (the TS mirror) it shows "Viewing record deleted".
- Tests: `announcements.test.ts` (cleared rule incl. the IST day of an early end, view summary), `announcementsMigration.test.ts` (20271018000000 contract, page has no button), `participantAndOrderTotalSecurity.test.ts` (two migration lists).
