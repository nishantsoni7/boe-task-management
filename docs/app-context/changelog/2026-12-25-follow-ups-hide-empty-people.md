# 2026-12-25 — Follow-ups: a person with no points is not shown

Owner request: someone who has left, or whom he has not spoken to for long, should not take up space. Branch `feat/follow-ups-hide-empty-people`. No SQL.

- A box shows only while the person has a point to discuss. Done, Hide, Move or Delete on the last point removes the box; Undo brings it back.
- "+ Person" opens anyone's box again; a point returning from Hidden does too.
- A box with a half-typed point stays. The name search says "on your list" instead of "on your board".
- Nothing is deleted: Hidden and Done are unchanged.
