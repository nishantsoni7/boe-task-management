# 2026-12-24: Fabric Catalog Images (engine and page)

Branch `feat/fabric-catalog-images`. No SQL, no new dependency, no AI, no picture credits.

- New page `/image-editor/fabric-catalog`, in the Image Editor menu for everyone who can view it: upload a swatch photo, mark the fabric, choose a size, check the result, download the JPG. Works on the person's own computer; nothing is stored.
- "Folded or draped" mode: straightens folded cloth from one marked repeat. Always NEEDS REVIEW.
- `src/lib/fabricCatalog/`: makes the picture from the photo's own pixels, measures it and reports PASS, NEEDS REVIEW or LOW RESOLUTION.
- `scripts/fabric-catalog-bench.ts`: runs it on a folder of photos.
- Tried on 13 real photos (dossier 21, section 32). Real plain cloth, boucle and plain velvet still need photos.

Rollback: revert the pull request; nothing else uses these files.
