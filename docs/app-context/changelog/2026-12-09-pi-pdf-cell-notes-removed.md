# 2026-12-09 — Picture notes no longer repeat in the PDF's Customization cell

The notes written on customization pictures print only under their pictures on the PI PDF's picture pages. They are no longer also added to the product table's Customization cell (owner's request, once the pictures were on the PDF).

**Technical**

- No SQL. Removed `pictureNotesByItem` and the `pictureNotes` input from `confirmedPdf.ts`, `piVersionPdf.ts` and both PDF routes. The Customization cell prints the product's customization text alone, as before notes existed. The picture pages (`confirmedPdfGallery.ts`) are unchanged and still show "Picture N" and the note.
