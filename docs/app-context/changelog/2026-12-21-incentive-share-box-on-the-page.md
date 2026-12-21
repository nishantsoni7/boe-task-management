# 2026-12-21 — Incentives: the share box also sits at the top of a structure page

Owner feedback, 21 Dec 2026 (night): he looked for "Share" inside the person's page, but it was only on the Owner only list. Branch `feat/incentive-share-on-page`. No SQL.

## What changed

- `OwnerScreens.tsx` (`OwnerPageScreen`): on a structure page, the same `ShareControl` as on the hub is drawn above the page ("Share with…" / "Shared with … / Stop sharing"). It reads the owner's page list and people list through the same owner-only doors, only when the open page is a structure page, and never under View As. The structure view itself is unchanged and still lists no other page.

## Checks

- `ownerTools.test.ts`: the count of queries held back under View As now covers the page screen's two new ones.
- Incentive tests pass; type check and lint clean; private figure scan: no hits.
