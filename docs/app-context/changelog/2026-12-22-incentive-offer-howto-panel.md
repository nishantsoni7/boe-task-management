# 2026-12-22 — Incentives: a "How to read this page" panel on the offer page

Owner request, 22 Dec 2026: the guide for the two seniors should be in the app, not a download. Branch `feat/incentive-offer-howto`. No SQL.

- `MyOfferScreen.tsx`: above the person's own page, a small open-by-default panel (it can be closed) says to read from the top or use the tabs, to start with "What you can earn", and to note anything that looks different or any question before the discussion. It holds no figures and is drawn only when the page is.
- Styles `.howTo` in `incentive.module.css`.

Checks: `offer.test.ts` (the panel sits only on a drawn page and holds no figures); incentive tests, type check, lint and the private figure scan are clean.
