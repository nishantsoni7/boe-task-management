# 2026-12-09 — Customization pictures in Edit PI

Sales can now add several pictures to each product while editing a PI: sketches, reference photos, fabric swatches, drawings of what the client wants changed. Before, these could only arrive through the workbook import.

**What changed on Edit PI**

- Under Customization / Remarks, each product has a **Customization pictures** strip, up to **8** per product. **Add pictures** takes several files at once, by click, by dropping them on the strip, or by pasting.
- Each picture is made smaller in the browser first (at most 1600 px, JPEG), so the PI stays light. Each has a number and a remove button, and **Undo** after a removal.
- The fields are now: Code, Name, Qty, Price per piece on the first row; Dimensions and Material on the second; Customization / Remarks on the third (renamed from "Customization / description").
- **Customize image**, **Replace photo** and **Remove photo** are now one row of icon buttons under the product photo, as in Quotations. Hover shows the name.
- The pictures are saved with the PI edit, on a draft and on an approved PI (as a proposed version). The PI pages already show them as thumbnails and open them in the viewer.
- A change to pictures alone counts as a change: the review lists "Customization pictures 2 → 3".

**Not in this release (by choice)**

- A note on each picture, and reordering. A note needs a new column; reordering needs the stored files copied. Both can follow if wanted.
- The Gallery view on the PI products page (release 2).

**Technical**

- No SQL. The image table already holds `customization` rows with free slots; the save and the database's own key check already accepted them.
- `pi-edits/photo` takes `role` and `position`; `pi-edits` checks every picture key is this PI's own for this line, role, slot and bytes; `validateEdit` caps 8 and refuses a repeated slot.
- Tests: `src/lib/orders/piEdit.test.ts` (new block), `src/components/orders/piPictureStrip.render.test.tsx`.
- Not seen signed in.
