# 2026-12-21 — Incentives: the owner's structure page speaks positively; the bands read one at a time

Owner request, 21 Dec 2026, after seeing the live page: band A was never explained in the "Adjust figures" panel, and the page used discouraging words such as "Most one order can pay". The page is meant to make people feel great. Branch `fix/incentive-figures-bands`. No SQL. The rules and every figure are unchanged; only the words and the order of the panel's boxes change.

## What changed

- **Adjust figures:** the bands are listed one at a time, each band's start next to its top amount. Band A has no start box, because it always starts at 0, and a note under it now says so ("The month's total net sales decide its band. Band A starts at 0 and runs up to where band B starts.").
- **Positive words on the page** (`page.ts`, `StructureBody.tsx`):
  - "Most one order can pay" and "Cap on one order" become "Top amount on one order" and "Earns up to, per order".
  - The four steps become "Reach your target", "Earn … on the rest", "Go for a big month" and "Bigger months, bigger orders".
  - "absorbed" becomes "builds your target"; "held to the cap" becomes "the top amount for one order this month"; "nothing" in the workings becomes a dash.
  - The month's rate line, the team limit, the good-to-know lines and the "What changes" rows say what is earned, not what is not.
- The owner's calculator uses the same "Top amount on one order".
- The stored page content (private, outside git) is reworded the same way and is loaded only on the owner's yes.

## Checks

- `page.test.ts` (the band order and band A's note, the new example sentence), `structure.test.ts`, `ownerTools.test.ts`, `senior.test.ts`: all pass. Type check and lint clean. No private figure or name in the change.
- The private check outside git still matches every figure on the real content.
- Seen in a browser on a local server (no production data): the page at 1514 px and the panel at 375 px.
