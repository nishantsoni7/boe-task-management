# 2026-12-21 — Page speed: hiring rounds and the Dispatch plan join the For you call

Owner asked to trim the Modules launcher's start-up requests (21 Dec 2026), then chose "Build step 2". Branch `perf/for-you-bundle-two-more`. **Migration `20271047000000_for_you_bundle_hiring_dispatch.sql` — NOT APPLIED until the owner says so** (re-issues `for_you_bundle`, same signature, still security invoker; no table or data change, so no backup).

- `for_you_bundle` gains two parts, `hiring_interviews` (runs `my_hiring_interviews()`) and `dispatch_plan` (runs `dispatch_plan_for_you()`). Both are STABLE and read-only and check `auth.uid()` themselves. The six older parts are unchanged line for line; a part that raises is still left out.
- `forYouBundle.ts` knows the two new part names; the two hooks in `useForYouWork.ts` read through `bundledRead`, with their own function as the fallback (function missing, bundle failing, or a part left out).
- Effect: when they start in the same 10 ms window as the other settings-gated For you reads (returned/flagged PIs), they travel in that one call instead of their own requests. Polls start at different moments, so a poll that has only one part asks for it alone, as before.
- Checked and NOT done (reason in dossier 08): merging the first and second `for_you_bundle` calls (the second waits on the settings answer, so merging would fetch items an admin switched off) and moving the attendance badge into the combined count call (it waits on a different read, so the 10 ms window misses it).

Checks: rehearsed on the live database inside a rolled-back transaction as an admin (bundle answers equal the direct reads; live function unchanged afterwards); bundle tests 9 pass; 216 related tests pass; type check and lint clean.
