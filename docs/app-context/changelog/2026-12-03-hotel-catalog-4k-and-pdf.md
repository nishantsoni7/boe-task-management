# 2026-12-03 — Image Editor: Hotel Catalog, step 4: the 4K pictures and the catalog PDF (no SQL)

- **Why.** Owner, 3 Dec 2026: "Start step 4" after agreeing the plan: enlarge the locked picture to 4K, one PDF to send with sizes and materials and no prices, the 4K pictures downloaded on their own.
- **What.** Locking a piece or a room picture also makes its 4K picture (the locked picture enlarged by SeedVR, then resized to its exact shape), and the locked picture shows "Download 4K". A "Catalog PDF" card makes one A4 landscape PDF from the locked pictures: a cover, the room pictures, one page per piece with its size in inches and cm, materials and a typed finish line, and a back page with BOE's address. Pieces that are not locked are left out.
- **Database.** None. A 4K picture is a file at `<collection>/final/<picture id>.jpg` in the existing private bucket; the PDF is answered directly and not stored.
- **Cost.** No picture credits. A 4K picture costs about $0.01 and is made once per locked picture; the PDF makes no provider call.
- **Tested before shipping.** Six pictures enlarged with the test script (24-28 s each, sharper than plain resizing, design unchanged); a sample PDF made by this code was sent to the owner (1.95 MB, 20 pages).
- **Good to know.** Locking now takes about 25-30 s. Pictures locked before this change get their 4K picture from "Make the 4K picture". The PDF is kept under 4.2 MB (Vercel's limit is about 4.5 MB) by making its pictures smaller only when needed. Detail: `modules/21-image-editor.md` section 17.
- **Rollback.** Revert the pull request. The 4K files stay in the bucket unused.
