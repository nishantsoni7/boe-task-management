# 2026-12-21 — CI: Types, Lint and Tests run side by side

Owner, 21 Dec 2026 ("why does the PR take so long to get green" → "Yes, split it"). Branch `ci/parallel-checks`. No SQL, no app code.

- Before: one Windows job ran Types (~1.3 min), Lint (~2.6 min) and Tests (~3.5-4 min) one after another, so a pull request took 7-9 minutes to go green.
- Now `.github/workflows/ci.yml` runs them as three jobs at the same time; the wait is the slowest one plus setup, about 4-5 minutes.
- The required check is still called `verify`: a small last job that is green only when all three pass. It fails (never skips) when one fails, because GitHub counts a skipped required check as passed. The rulesets need no change.
- A failing job no longer stops the other two, so one red run shows every problem.
- `APP_INVENTORY.generated.md` refreshed: it was already stale from PR #1336.
