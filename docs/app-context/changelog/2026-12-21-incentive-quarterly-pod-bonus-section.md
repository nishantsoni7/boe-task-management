# 2026-12-21 — Incentives: a section of its own for the quarterly pod bonus

Owner request, 21 Dec 2026 (night): the quarterly pod award gets its own section, not a card among the ways to earn more or a row in "Working together". Branch `feat/incentive-pod-bonus`. No SQL. This change was pushed to #1335 after that PR had merged, so it ships on its own.

## What changed

- `structure.ts`: an optional `bonus` block: `title`, `lede`, 1 to 4 `cards` (label, value, optional note) and up to 10 `rows` (name, text). A block without figure cards is refused.
- `page.ts`: placeholders are filled as elsewhere. The menu lists it as "Pod bonus", right after "What you can earn".
- `StructureBody.tsx` + `ownerPage.module.css`: the figure cards are drawn like the overview cards (the first one highlighted), then the rules as rows.
- Pages without the block are unchanged. The real figures live only in the private page content, loaded on the owner's yes after this merges.

## Checks

- `page.test.ts`: the block is drawn after the months, with its figures and placeholders filled; it is optional; it is refused without figures.
- Incentive tests pass; type check and lint clean; private figure scan: no hits. Both pages seen in a local browser.
