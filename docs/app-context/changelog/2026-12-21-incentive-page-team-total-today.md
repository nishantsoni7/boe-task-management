# 2026-12-21 — Incentives: a structure page can compare with a "today" paid on the whole team's month

Owner request, 21 Dec 2026 (late evening): the second senior's old scheme did not pay on his own orders. It paid only on the whole sales team's monthly total above a line, at a rate that rose in steps, with a share of any shortfall below a lower line taken off. His page must compare against that, not against the shared old scheme. Branch `feat/incentive-team-total-today`. No SQL.

## What changed

- `structure.ts`: an optional `todayTeam` block (`line`, `slabs` of `from` + `bp` that start at the line and rise, `shortBelow`, `shortBp`) and, when it is there, a `teamTotalLakh` on every month (the whole team's net sales that month). The parser refuses a page with a team scheme and a month without its team total, or steps that start below the line or do not rise. `teamToday()` works one month: nothing up to the line; above it, the rate of the highest step passed, on the part above the line; below `shortBelow`, `shortBp` of the shortfall taken off (the month can then be under the fixed pay).
- `page.ts`: on such a page, Today = fixed pay + `teamToday().net`, and the month's gain and the typical year's split follow. The change table's today side describes the team scheme (whole team above the line, the steps, the shortfall rule, no top amount per order). No lower-rate-today marks.
- `StructureBody.tsx`: an opened month shows a small team table on the Today side (the whole team's month, the part above the line, the rate, the incentive, any shortfall taken off, fixed pay, in hand) instead of the old order table.
- Pages without `todayTeam` are unchanged.
- The stored page content (private, outside git) carries the real values and is loaded only on the owner's yes.

## Checks

- `page.test.ts`: hand-worked months on fictional figures (a shortfall month under the fixed pay, a month on the first step, a month on the second), the change table, the parser's refusals, and that a page without the block is unchanged.
- The incentive tests pass; type check and lint are clean.
