# 2026-12-09 — Picture notes on the PI PDF

The notes written on customization pictures now print on the PI PDF.

**What changed**

- In each product's **Customization** cell the notes follow the customization text, as `Picture 2: gold edge`, separated by ` | `. The number is the picture's place among that product's customization pictures, the same count the Gallery uses. A picture with no note prints nothing; a product with no notes prints exactly what it printed before.
- It applies to the Confirmed Order PDF (made when the order is confirmed) and to every PI version PDF (live, a replaced version, an edit proposal). A version stored before notes existed simply has none.
- The customization pictures themselves are still not on the PDF (owner's choice: text only).

**Technical**

- No SQL. `pictureNotesByItem()` and `pictureNotes` on `buildConfirmedPdfModel` in `src/lib/orders/confirmedPdf.ts`; the documents route and the version PDF route select `note`; `piVersionPdfSource` returns `pictureNotes` for captured and proposal versions.
- Row height is still decided by the longest column; very long notes hit the existing 220 pt row cap like any long customization.
- Tests: a new block in `confirmedPdf.test.ts`. Not seen signed in.
