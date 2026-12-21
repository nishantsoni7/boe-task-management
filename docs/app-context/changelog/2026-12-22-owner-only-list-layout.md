# 2026-12-22 — Owner only list: sharing line inside each card, page 1200px wide

Owner, 21 Dec 2026, tried on localhost and checked in Chrome, then locked. Branch `feat/incentive-tweaks`. No SQL.

- `incentive.module.css`: each item of `.hubCards` is one bordered card holding the page link and, when it has one, its "Shared with … / Stop sharing" line (grey strip under a divider). Before, that line sat between cards and read as belonging to the next one. Scoped to `.hubCards`, so `.orderCard` and `.shareRow` look the same everywhere else.
- `OwnerScreens.tsx`: the Owner only list page uses the existing `.pageWide` (1200px), matching My Incentive. The private structure page and calculator stay at 1100px.
