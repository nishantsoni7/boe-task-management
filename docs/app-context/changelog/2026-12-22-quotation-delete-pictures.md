# 2026-12-22 — Quotations: deleting a quotation also removes its picture files

Owner, 22 Dec 2026 ("Fix the app so deleting a quotation also removes its swatch copies": yes). Branch `fix/quotation-delete-pictures`. SQL: one new function.

- Delete now goes through `POST /api/quotations/delete`: `quotation_delete` as the caller (same rule), then the quotation's product pictures, reference pictures and choice swatches that nothing else still holds are removed from `quotation-originals` and `quotation-images`.
- "Nothing else holds it" is `quotation_pictures_unused(paths)` (migration `20271048000000`, service role only): no quotation line (picture, reference, choice swatch) and no sent version. A duplicate's shared pictures stay.
- A failed clean-up never fails the delete; the files just stay, as before.
- Follow-up (same day, migration `20271049000000`): the storage delete policy `quotation_images_delete` is gone, so nobody can delete a quotation picture from the browser. It compared the line's picture with the line's own name and read `quotation_lines`, which signed-in people cannot read, so it only blocked by failing.
