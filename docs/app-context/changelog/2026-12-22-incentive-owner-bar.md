# 2026-12-22 — Incentives: one tidy owner bar on the structure pages

Owner feedback, 22 Dec 2026: the share box and the row of tabs with "Adjust figures" looked out of place and messy. Branch `feat/incentive-owner-bar`. CSS and layout only, no SQL.

- `OwnerScreens.tsx`: the sharing control is no longer a separate box above the page; it is passed to `StructureView` as `bar`.
- `OwnerStructureScreen.tsx`: one "Owner controls" bar holds the sharing control on the left and "Adjust figures" on the right, above the tabs. The tabs now sit alone in their strip.
- `ownerPage.module.css`: `.ownerBar`, `.ownerTools`.

Checks: incentive tests 402 of 402, type check, lint and the private figure scan are clean. Not seen in a browser.
