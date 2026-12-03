# 2026-12-03 — Image Editor: Hotel Catalog, step 3: the room pictures, built from the locked pieces (PR #1105; no SQL)

- **Why.** Owner, 3 Dec 2026: "Start step 3". Steps 1 and 2 make and lock the bed and the 13 room pieces one at a time on a studio background; a hotel buyer wants to see them in a room.
- **What.** The collection page gains a row "Room pictures": Business hotel and Resort, each as a bed wall and a TV wall (his choice: two views, so every piece appears in a room). One press places the LOCKED pieces in that room; a piece that is not locked is left out and the screen says so first. A bed wall needs the king bed locked (twin beds can be chosen once they are locked); a TV wall needs the TV unit locked. Each room picture has versions, "Change this" in one sentence and its own lock.
- **Database.** None. A room picture is a row in `hotel_catalog_pictures` with the room's key in `piece`; the step 2 lock columns and index cover it.
- **Cost.** 2 picture credits a room picture, like every catalog picture; one request, never retried.
- **Tested before shipping.** 10 paid pictures with the test script (the owner's yes, 3 Dec). The TV wall words were tightened after round 1 (the model drew the foot of a bed and once a built-in cupboard). Two ready-made changes were proved: "Remove the bed at the bottom of the picture." and "Remove the framed picture from the wall."
- **Good to know.** Small details can drift in a room (a coffee table base, a slightly paler wood). Detail, limits and what is not built: `modules/21-image-editor.md` section 16.
- **Rollback.** Revert the pull request. Room pictures already made stay as rows nobody can open from the screen; nothing else reads them.
