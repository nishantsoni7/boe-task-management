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
- **Every band in "What one order earns, by size":** one column per band (a band that the big-month line cuts through gets both rates), so no band is left out. With more than three columns the two tables stack, and on a phone the size table scrolls sideways.
- **The team reward counts only junior orders above a set size** (owner, 21 Dec 2026): the junior's month must still reach the minimum (every order counts towards it); then only orders above the size earn, each up to the top amount. A new rule value `team.orderMin` (a page may set `teamOrderMin`); 0 or absent means every order, so anything without it works as before. The owner's calculator has a box for it. The Adjust figures panel does not (yet).
- The team card on the page can now say what one junior order can earn (`teamOrderMin` placeholder added).
- The stored page content (private, outside git) is reworded the same way and is loaded only on the owner's yes.

## Checks

- `senior.test.ts` gains the order-size rule by hand (an order at exactly the size earns nothing; small orders still build the month; the top amount still applies; 0 = every order). `page.test.ts` (the band order and band A's note, the new example sentence, a column for every band), `structure.test.ts`, `ownerTools.test.ts`, `senior.test.ts`: all pass. Type check and lint clean. No private figure or name in the change.
- The private check outside git still matches every figure on the real content.
- Seen in a browser on a local server (no production data): the page at 1514 px and the panel at 375 px.
