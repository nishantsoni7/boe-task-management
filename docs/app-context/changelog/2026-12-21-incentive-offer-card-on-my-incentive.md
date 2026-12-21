# 2026-12-21 — Incentives: My Incentive shows a "Your offer" card when a structure page is shared

Owner request, 21 Dec 2026 (night): the people a structure page is shared with should find it from My Incentive, not only by the /my-offer link. Branch `feat/incentive-offer-link`. No SQL.

## What changed

- `OfferCard.tsx` (new), drawn at the top of `MyIncentiveScreen`: when the reader has a page shared with them, a card shows its title and an "Open" button to `/my-offer`.
  - It asks the same no-argument door as that page (`incentive_my_offer`), so it only ever knows about the reader's own page.
  - With nothing shared, or any error, it draws nothing.
  - Under View As it asks nothing.
- Styles `.offerCard` and `.offerCardTitle` in `incentive.module.css`.

## Checks

- `offer.test.ts`: the card holds back under View As, draws only with a shared page, links to `/my-offer`, and sits on My Incentive.
- Incentive tests pass; type check and lint clean; private figure scan: no hits.
