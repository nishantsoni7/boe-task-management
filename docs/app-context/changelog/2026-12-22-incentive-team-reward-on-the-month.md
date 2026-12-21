# 2026-12-22 — Incentives: the senior's team reward is on the part of the junior's month above a line

Owner decision, 22 Dec 2026: the senior earns on the part of a junior's month above a line, with a cap per order (the figures are in the database, not here). Chosen from three readings. Branch `feat/incentive-team-reward-month`. No SQL.

## What changed

- `calculate.ts`: a junior's orders are stacked in order; each order earns the rate on the slice of it that lies above the line (the rule's `team.juniorMin`), then is held to the cap one order at a time. Before, an order counted whole once the month reached the line, and only above an order size. The line itself earns nothing (the month must go above it).
- The "order size" knob (`teamOrderMin`) is gone from the engine, the calculator screen, the form, the figures and the page overrides. A stored rule or page that still names it is read and ignored (unknown keys are left alone); the page token `teamOrderMin` still resolves, to the same line as `teamMin`, so an older page keeps drawing until its words are updated.
- The page wording (stat card, "What changes" row, team box, rules) and the example steps say "of each junior's sales above <line> in the month". The illustration tokens `teamAtLine`, `teamAtDouble`, `teamTwoAtLine` keep their names but now mean a junior month at twice and three times the line, and two juniors at twice the line (the line itself earns nothing).
- The team table's column reads "Above the line?" in place of "Reaches the line?".

## Checks

- `senior.test.ts` and `page.test.ts`: the team tests rewritten for the new rule and every hand-checked figure that included a team reward worked out again by hand; all incentive tests pass; type check and lint clean; private figure scan: no hits.
- The rule values are in the database, not the code; the owner's private pages need their words and figures re-checked after this lands (done outside git).
