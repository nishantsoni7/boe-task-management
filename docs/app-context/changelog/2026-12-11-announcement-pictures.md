# 2026-12-11 — Announcements: attach a picture as well as a PDF

Owner: "Images as attachments should also be allowed", then "Yes, one file". This change has a migration: `20271008000000_announcement_picture_attachments.sql`. It changes one storage bucket setting and one function, and no table or BOE row, so no backup is needed before applying it. NOT APPLIED yet: a rolled-back rehearsal on the live database passed, and the dry run lists only this file.

- The New announcement form has one **Attachment** field: a PDF or a picture (JPG, PNG, WebP), up to 10 MB. Still one file per announcement.
- An employee sees a picture inside the announcement, on a phone too, and a tap opens it full size. A PDF works as before.
- The Announcements list and Control Center → Announcements say **Picture** or **PDF** on each row.
- Who can see the file is unchanged: only the people chosen, only while the announcement is running. GIF, SVG and iPhone HEIC files are refused.
- Code: `src/lib/announcements.ts` (`ANNOUNCEMENT_FILE_TYPES`, `validateAnnouncementFile`, `buildAnnouncementFilePath`, `isAnnouncementPicture`), `AnnouncementForm.tsx`, `/announcements/[id]`, both lists, one CSS rule. Tests: `announcements.test.ts`, `announcementsMigration.test.ts` (the bucket list must equal the form's list), and the migration ledger in `participantAndOrderTotalSecurity.test.ts`. Dossier 22 section 13.
- Rollback (only once no announcement names a picture): re-run section 8 and the `announcement_file_announcement_id` definition of `20270110000000`, then revert the code.
- Same change, owner: "Also remove the short summary that is not required". The form no longer has a Short summary box. The banner and lists show the start of the full text instead, written into the summary automatically (one line, at most 280 characters). The announcement page shows the title and the full text, without a summary line. No database change.
