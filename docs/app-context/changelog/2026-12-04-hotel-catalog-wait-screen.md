# 2026-12-04 — Hotel Catalog: a full-screen wait while a picture is being made (no SQL)

- **Why.** Owner, 4 Dec 2026: during a half-minute wait the whole collection page stayed open and only the button's words changed, so a person could think it had hung and keep pressing.
- **What.** `src/app/image-editor/catalog/[id]/page.tsx` renders `LoadingScreen` (the BOE One loader with its changing one-liners) while any action runs: making a picture, "Change this", locking and its 4K picture, unlocking, adding or removing a photograph, the catalog PDF. A line under the logo says which (`WAIT`). Invisible for the first 0.8 s, so quick actions never flash it; clicks are blocked from the start. No new component or CSS.
- **Tests.** `src/lib/hotelCatalog/*.test.ts` 56 pass (one new: the loader while busy, a line per action); eslint clean on the two changed files.
- **Not checked.** Not seen in a browser; the picture is hidden during the wait (owner's choice); no Cancel; the keyboard can still type in the "Change this" box behind the loader.
