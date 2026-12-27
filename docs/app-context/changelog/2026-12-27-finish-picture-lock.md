# Finishes pictures locked and watermarked; arrows in the details window (27 Dec 2026)

Branch `feat/finish-picture-lock`. Owner: stop staff and other companies copying the shade and chair pictures.

- Every finish picture now comes from the server, small and watermarked: staff see "BOE · their name · day" (400 px cards, 560 x 700 pop-up and chair), a copy kept on an Order says "BOE" (700 px), so the client page, PDF and Excel carry it. The chair is painted on the server; its photos moved from `public/finishes/` to `assets/finishes/`.
- Routes: `GET /api/finishes/standard/[id]?view=thumb|close|copy|chair` (signed in; the table's RLS says who), `GET /api/finishes/[token]/chair?item=&n=` (client link).
- Shade details has Previous / Next buttons and the arrow keys, through the shades listed on screen. Right-click, drag and long-press save are blocked (a deterrent only).
- Migration `20271079000000_finish_pictures_private.sql` (bucket `finish-standards` public -> false): **NOT APPLIED. Apply only after this code is live**, or pictures vanish. Rollback: set `public = true`.
- Limits: screenshots and AI watermark removal still work. Copies already on Orders stay clean. Old public addresses may be cached by the CDN for a while. The repository is public and holds the old chair photos in its history. Other picture areas (fabrics, catalog, quotations, stock) are unchanged.
- Owner after trying it (27 Dec): smaller, lighter mark (staff 14 px at 0.3, client 18 px at 0.3); **metal swatches carry no mark**, their chair does; shade pictures are shown whole and square in the pop-up (card and pop-up pictures are now 400 and 700 px on the longer side, uncropped; this replaces the sizes above).
