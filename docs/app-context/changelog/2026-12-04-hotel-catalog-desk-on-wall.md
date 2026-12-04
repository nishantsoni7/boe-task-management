# 2026-12-04 — Hotel Catalog: the study table stays against the TV wall, and the whole set is one finish (no SQL)

- **Why.** Owner, 4 Dec 2026, on Trial 1's first Entrance side: "the study table is placed against the wall. why is the position of it changed ... do not change the poistion of furnityre".
- **Cause.** The camera words said the photographer stands "just behind the study chair" and the table and chair are "large in the right foreground"; the model pulled the table into the room.
- **What.** `src/lib/hotelCatalog/rooms.ts`: the study table stands flat against the TV WALL, its long back edge touching it, in one line with the TV unit; the chair is pushed in facing the wall; the camera sees the TV wall at a steep angle with the table nearest at the right edge. The two foreground phrases are gone.
- **One finish.** Owner, same picture: "the color of the entire furniture has to be match. The study table and chair finish has altogether changed." The room words said each piece keeps the wood colour of its own reference picture, so a lighter locked piece stayed lighter. Now the bed (IMAGE 1) is the master: every piece takes its wood colour, tone, sheen and grain, and every upholstered part takes the headboard upholstery, in both room pictures.
- **Tests.** `src/lib/hotelCatalog/*.test.ts` 55 pass; eslint clean.
- **Not checked.** Not run on a paid picture.
