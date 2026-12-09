# 2026-12-09 — Notes, reordering and "Add to pictures" for customization pictures

Release 3 of customization pictures (releases 1 and 2 are #1217 and #1219).

**What changed**

- **A note on each picture** in Edit PI: a one-line field under every customization picture (at most 200 characters; blank means none). The note shows as the label on the picture's tile in the **Gallery** view and after the product name in the **viewer**.
- **Reorder:** each picture has move-earlier and move-later buttons. The order you set is the order everyone sees.
- **Add to pictures** on **Customize image**: next to "Use this image", it adds the generated picture to the product's pictures and keeps the product photo as it is.
- A note-only change counts as a change: the review lists "Customization picture notes 0 notes to 1 note".

**Technical**

- One migration, `20271005000000_order_submission_picture_notes.sql` (**applied to production on 9 Dec 2026 about 3:30 pm IST**, after a fresh verified backup, and checked there: column and check in place, function writes `note`, still service role only, no row has a note): a nullable `note` column on `order_submission_item_images` (check: 1 to 200 characters, no surrounding spaces) and `replace_order_submission_parse` restated in full with the insert writing `note`. A test holds the restated function to the 20270122000000 text with only those lines different. Grants unchanged (service role only). No existing row changes.
- Notes travel through every approval path with no further SQL: the version snapshots store each picture row with `to_jsonb(m)` and the approvals rebuild the PI through `replace_order_submission_parse`.
- Reordering needs no SQL: the slot is part of a picture's storage key, so a move stores each of the two pictures again under the other's slot through `pi-edits/photo`.
- The page reads notes in one small separate read (`usePictureNotes`), quiet on failure, so a database without the column simply shows no notes. Edit PI itself selects `note`, so the migration must be applied before this code is merged.
- Tests: `pictureNotesMigration.test.ts`, new blocks in `piEdit.test.ts`, `piPictureStrip.render.test.tsx`, `piProductGallery.render.test.tsx`. Not seen signed in.
