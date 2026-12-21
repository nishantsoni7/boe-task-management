# 2026-12-22 — My Incentive: the page (and the offer card on it) is wider

Owner, 21 Dec 2026, tried on localhost first, then locked. Branch `feat/incentive-page-width`. No SQL.

- `src/components/incentive/incentive.module.css`: new `.pageWide { max-width: 1200px }` (the shared `.page` stays 1100px).
- `MyIncentiveScreen.tsx` adds that class to its page wrapper. Other incentive pages are unchanged.
