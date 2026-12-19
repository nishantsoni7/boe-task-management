# Dispatch plan: Remove takes the whole order out, straight to Waiting (19 Dec 2026)

- **Owner's report.** "As I remove it from a month it goes to Decide first section and is not removed from right section" (orders 500 and 510 in December, after #1320).
- **Cause 1.** Pieces packed this month were always kept in the open month, so Remove took out only the unpacked part; the packed part stayed in the list as "Partial … Done".
- **Cause 2.** Taking an order out of a month that had been shared marked it `took`, which lists it in Decide first.
- **Now.** Remove from a month (or dragging a row to Not planned) takes every piece out of that month, packed ones too; those packed pieces count as "packed outside the plan" on Track, and adding the order back puts them in again. It is no longer marked, so it lands in Waiting with what is left to pack. When nothing is left to pack, the message says "removed; nothing is left to pack" (the order then shows in neither list). Moving an order on to the next month still leaves its packed pieces in the open month.
- **Already removed.** Orders taken out by hand before this change (marked with a month still on screen and no reason) leave Decide first and show in Waiting. Decide first keeps only orders the sheet changed and orders a closed month sent back.
- **No SQL.** `model.ts` (`move`, `decideList`), the page's Remove item.
- **Tests.** `model.test.ts`: Remove takes packed pieces out and back; a shared month's removal is not in Decide first; an old mark from an open month is ignored, a closed month's is kept. 40 dispatch plan tests pass.
- **Rollback.** Revert the PR.
