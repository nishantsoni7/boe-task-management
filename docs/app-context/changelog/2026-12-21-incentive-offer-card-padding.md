# 2026-12-21 — Incentives: the "Your offer" card gets its padding

The card on My Incentive (PR #1341) drew its text against its border. It now has the same inner space as the boxes beneath it, and its title uses the same heading style. CSS only (`.offerCard`, `.offerCardTitle` in `incentive.module.css`); no logic, no SQL.
