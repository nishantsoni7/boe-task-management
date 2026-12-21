# 2026-12-21 — Incentives: a structure page with fixed pay and no today column reads "In hand"

Owner request, 21 Dec 2026 (evening): the second senior's page gets a fixed salary, while it still has no today column (its today carries personal exceptions the engine cannot show). Branch `fix/incentive-pay-no-compare`. No SQL.

## What changed

- `StructureBody.tsx`: on a page with no today column, the month columns and each month's card read "In hand" and "In hand with team" when the page has fixed pay, and "Your incentive" and "With team reward" when it has none (`oneLabel`). Before, a page with pay but no comparison labelled in-hand figures (salary included) as "Your incentive".
- The opened month's own table is headed "Your pay" on such a page, and the team line reads "With your team" (not "New with your team").
- The note "Today's figures assume no deduction…" shows only on a page that has a today column.
- Pages with a today column, and pages without fixed pay, look exactly as before.
- The stored page content (private, outside git) is changed separately and loaded only on the owner's yes.

## Checks

- `structure.test.ts`: the one-column labels follow `showPay`; no label hard-codes "Your incentive" any more.
- The incentive tests (senior, page, structure, owner tools) pass; type check and lint are clean.
- Seen in a local browser at desktop and phone width with the real content: the salary card, "In hand" columns, opened workings, no sideways scroll; the page with a today column is unchanged.
