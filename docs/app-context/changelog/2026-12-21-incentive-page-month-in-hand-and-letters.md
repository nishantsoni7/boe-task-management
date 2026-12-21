# 2026-12-21 — Incentives: the month in hand at a glance, an owner section and a closing note

Owner request, 21 Dec 2026 (night): each senior must see at once what they take home in each sample month, with the salary in every case; the page should speak to them in the owner's own words; and the top amounts must say which year of service they are for. Branch `feat/incentive-page-four-months`. No SQL.

## What changed

- `page.ts`: each month carries `salary` (the new fixed pay in hand; 0 on an incentive-only page), so salary + incentive + team reward = in hand. Two optional blocks pass through as `owner` and `closing`; the menu lists them as "Your role" (after the months) and "A note from us" (last). The change table's top-amount row names the year of service.
- `structure.ts`: optional `owner` and `closing` blocks (`title`, 1 to 8 `paras`, optional `sign`), refused without paragraphs.
- `StructureBody.tsx` + `ownerPage.module.css`: on a page with fixed pay, the earn section opens with "Your month, in hand" (sales, salary, incentive, team reward, in hand, a year at that pace), one labelled card per month on a phone. The two letter sections draw as a panel with a side rule. The top-amount panel says the amounts are for the page's year of service.
- `structure.ts` / `page.ts` / `StructureBody.tsx`: an optional `bonus` block (`title`, `lede`, 1 to 4 `cards` of label, value and note, up to 10 `rows`) draws as a section of its own after the months, "Pod bonus" in the menu: the quarterly pod award, out of the earn-more cards and the working-together rows.
- Pages without the new blocks are unchanged. The stored content (private, outside git) sets the months, the words and an empty order-size list; it is loaded only on the owner's yes.

## Checks

- `page.test.ts`: salary + incentive + team reward = in hand; the two blocks drawn word for word and placed in the menu; optional; refused without paragraphs.
- Incentive tests pass; type check and lint clean; private checks and figure scan: no hits. Both pages seen in a local browser at desktop and phone width.
