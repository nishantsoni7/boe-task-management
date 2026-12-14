# 2026-12-14 — Follow-ups one click from Home

Owner: open Follow-ups "in a blink", without going into Task Management and its left navigation.

No SQL. No data changes.

- Home's Quick Actions gain "Follow-ups" (last in the list), a link to `/tasks/follow-ups`. On a computer it is in the sidebar under Home; on a phone above the modules.
- Shown only with the explicit `task_management.use_follow_ups` grant and never while previewing somebody else (`useCanUseFollowUps`, the same check as the Task Management sidebar link). It grants nothing: the page and the database decide.
- Code: `QuickActions.tsx` (gate `canOpenFollowUps` and the entry), `src/app/modules/page.tsx`; `expenseSurfaces.test.ts` now names four gates. Dossiers 08 (Quick Actions) and 11 (Follow-ups).
