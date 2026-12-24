# 2026-12-24 — Sales pods board: drag people between pods and save it all together

Owner request and plan approved 24 Dec 2026 ("Yes, build it", on a mockup). Branch `feat/sales-pods-board`. SQL: `20271057000000_sales_pods_board.sql` (three functions; no table, column, policy, permission or row changes). APPLIED 24 Dec 2026, 2:05 pm IST, before the merge, after a rolled-back trial on the live database.

- My Role & Pay, Team and pods now opens with the **Sales pods** board. It replaces the New pod, Change pod and End pod forms.
- Drag a person to a pod's Senior or Juniors area, to an empty pod, to **Not in a pod** or to **Inactive**. The ⋯ button on each card does the same without dragging. A pod is renamed in place and ended from its ⋯ menu.
- Nothing changes until **Review and save**, which names who gains and loses sight of whose orders. Undo and Discard until then. Everything is saved in one transaction or not at all; if the pods changed elsewhere meanwhile, nothing is saved.
- **Now** or **From next month**. Earlier months keep the pods they had. Saving Now replaces a plan made for next month.
- Only the active sales team can stand in a pod. Where a person stands sets their senior or junior profile. Inactive switches their profile off; it does not touch their login.
- Order access follows at once, because Orders reads the same pods.

Checks: `supabase/tests/sales_pods_board_pglite.mjs` (39 checks), `podBoard.test.ts`, `team.test.ts`.
