# Upload boxes: a picture of the chosen image and View large, before it is saved (16 Dec 2026)

- **What.** Owner's request: when a picture is chosen in an upload box, show it, so it can be checked before it goes up, and let it be opened large. Owner picked "only the boxes that show just a name" (16 Dec).
- **Where (11 boxes).** Tasks: New Task for Team, Self Task, New task on Assigned by me and My Tasks, and the comment box on a task and on a quotation task. Announcements form. Assets: Upload document. Expenses: bills chosen before saving. Orders: evidence screenshot in Approval status, evidence when approving a pendency, design and PO files in Submit documents.
- **How.** One shared piece, `src/components/ui/ChosenFilePreview.tsx`: `ChosenFileThumb` takes the place of the row's file icon and shows a small picture for JPG, PNG, WebP and GIF; `ViewLargeButton` opens the image or a PDF in the existing `AttachmentPreviewModal`. The picture is read from the user's own computer; nothing is uploaded earlier than before. Other file types look as they did.
- **Pop-ups.** `AssetModal`, `MeetingModal`, `OrderModal` and the order page's own modal now ignore Escape and Tab while a large view is open (`chosenFileViewOpen()`), so Escape closes the picture and not the form holding the chosen file.
- **Not changed.** The 5 Excel-only boxes; boxes that already show a picture or upload at once; `PiSupportingDocumentsPicker` (not used on any screen). Addresses, access, the database. No SQL.
- **Dossier.** `modules/08-platform-core.md`.
