# 2026-12-22 — Incentives: the offer card says what it holds, and the offer page gets the left navigation

Owner feedback, 22 Dec 2026. Branch `feat/incentive-offer-nav`. No SQL.

- `OfferCard.tsx`: the card heading is now "Your role, salary and incentive". It showed the page's own title, which named only the incentive.
- `MyOfferScreen.tsx`: `/my-offer` now sits inside the shared Incentives layout (title "Salary and Incentive"), so the left navigation shows as on every other page. Nothing about what the page asks or shows changes.

Checks: incentive tests pass; type check and lint clean; private figure scan: no hits.
