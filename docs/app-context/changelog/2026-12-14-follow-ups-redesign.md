# 2026-12-14 — Follow-ups: no top banner, boxes stack to fill the gaps, lighter text

Owner, on `/tasks/follow-ups`: boxes of different heights left the page looking unorganised ("two smaller blocks one below each other to balance things out"); remove the "Talk to … first, N points waiting" bar to save space; the points looked bold and not neat. He picked the mockup on 14 Dec.

No SQL. No data changes.

- The "Talk to … first" banner is gone. Talk stays on each person's box.
- Boxes go into columns: in their usual order, each into the shortest column (`placeColumns` in `src/lib/followUps/followUps.ts`), so short boxes stack under each other. The column count follows the board's width (boxes at least 290 px). Boxes then keep their columns while points are added or done, so a box never jumps (and never loses a point being typed); a new box goes to the top of the first column; the whole board is laid out afresh only when the width gives a different column count, or on the next page open.
- Each box's points sit in one white sheet with thin lines between them, with the add line as its first row (a small + in the person's colour). Point text is regular weight (500) at 14 px; names 600; round 34 px initials; smaller ticks and Talk pill. The names row lost its dashed frame.
- Code: `FollowUpsBoard.tsx`, `followUps.module.css`, `followUps.ts` (+ test). Dossier 11, Follow-ups.
