# 2026-12-24: Fabric Catalog Images, many photos at once

Branch `feat/fabric-catalog-batch`. No SQL, no new dependency, no picture credits.

- Up to 50 swatch photos in one go on `/image-editor/fabric-catalog`: made one after another, each checked beside its photo and ticked by a person.
- Ticked pictures are saved to a Fabric Library catalog through the existing Add shades sheet (people who manage fabrics only), or downloaded as one ZIP. A shade that already has a photo keeps it unless "replace its photo" is ticked.
- The page asks before leaving while finished pictures are neither saved nor downloaded.
- `AddShadesSheet` takes ready pictures; the Fabric Library page itself works as before.

Rollback: revert the pull request.
