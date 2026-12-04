# 2026-12-04 — Hotel Catalog: the study table stays against the TV wall on the entrance side (no SQL)

- **Why.** Owner, 4 Dec 2026, on Trial 1's first Entrance side: "the study table is placed against the wall. why is the position of it changed ... do not change the poistion of furnityre".
- **Cause.** The camera words said the photographer stands "just behind the study chair" and the table and chair are "large in the right foreground"; the model pulled the table into the room.
- **What.** `src/lib/hotelCatalog/rooms.ts`: the study table stands flat against the TV WALL, its long back edge touching it, in one line with the TV unit; the chair is pushed in facing the wall; the camera sees the TV wall at a steep angle with the table nearest at the right edge. The two foreground phrases are gone.
- **Tests.** `src/lib/hotelCatalog/*.test.ts` 55 pass; eslint clean.
- **Not checked.** Not run on a paid picture.
