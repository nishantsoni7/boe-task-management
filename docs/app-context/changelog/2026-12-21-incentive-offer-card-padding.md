# 2026-12-21 — Incentives: the offer card gets its padding and the name "Salary and Incentive"

The card on My Incentive (PR #1341) drew its text against its border. It now has the same inner space as the boxes beneath it, and its title uses the same heading style. The card is also renamed from "Your offer" to "Salary and Incentive" (label and description). Otherwise CSS only (`.offerCard`, `.offerCardTitle` in `incentive.module.css`); no logic, no SQL.

## Also (owner, 22 Dec)

- The card heading is now "Your role, salary and incentive" (it showed the page's own title, which named only the incentive).
- `/my-offer` now sits inside the shared Incentives layout, so the left navigation shows as on every other page.
