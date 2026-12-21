# BOE One — Master Instruction Sheet

**Audience:** any engineer or AI session about to add, change, or fix anything in BOE One (repository `boe-task-management`).
**Authority:** this sheet is the process. `01_APP_CONTEXT.md` + `modules/*.md` are the facts. If they disagree with the code, **the code wins** — then fix the document in the same change.
**Rule zero:** do not write code until Phase 1 (Recall) and Phase 2 (Recheck) are complete and Phase 3 (Plan) has been agreed.

---

## 0. Non-negotiable standing rules

1. **Minimal scope.** Change only what the request needs. No drive-by refactors, no renames, no unrelated formatting. Root cause first, smallest diff that fixes it.
2. **`main` is production.** Merging to `main` deploys to Vercel and the live database is shared with it. Never merge, apply a migration to production, push, or delete anything shared without the owner's explicit yes *for that action*. Approval for one action does not carry to the next.
3. **Prove a migration can apply BEFORE merging** (see §7). A merge that ships code needing an unapplied migration breaks production (this has happened once, PR #119).
4. **Applied migrations are immutable.** Never edit an applied migration file. Correct forward with a new, later-timestamped migration. Several migrations are byte-pinned by SHA-256 in tests.
5. **Clean `main` = 0 test failures, 0 lint warnings.** There is no "pre-existing failure" baseline. If a test fails, either your change caused it or you fix the cause; never excuse it.
6. **Never `git add .` / `git add -A`.** Stage named files. Audit every uncommitted file before committing; never infer ownership from `git status`.
7. **Worktrees, not copies.** Work in `%USERPROFILE%\BOE-Development\worktrees\boe-task-management\<short-task-name>`. Never create anything on either Windows Desktop. Temporary files go to `%USERPROFILE%\BOE-Development\temporary\` or the session scratchpad. Remove a worktree (`git worktree remove`) only after its PR merged and it is clean; delete the `node_modules` junction first.
8. **No secrets in git, chat, memory, logs or docs.** Env var *names* are fine; values never. The repository is **public**.
9. **Never run two test suites at once** (live-DB suites share fixtures). Never run live-DB suites against production `.env.local` except where the UAT guard allows.
10. **Next.js here is not the Next.js you know** (v16.2.6, React 19.2). Read the relevant guide in `node_modules/next/dist/docs/` before writing framework code; heed deprecations.
11. **Grants, not role inheritance.** Access is granted per employee/position; do not infer permission from the Admin/Manager/Employee label. See `modules/09-*`.
12. **No browser testing unless asked**; the owner tests before commit. Report honestly: failing tests, skipped steps and unverified claims are stated, not smoothed over.

---

## 1. Phase 1 — Recall (before reading code)

Do these in order, every time, even for "small" requests:

0. **Owner reminders:** run `node "$HOME/BOE-Development/backups/tools/owner-reminders.mjs" --due` and tell the owner what is due, in plain words, before anything else (`05_OWNER_ROUTINE.md`).
1. Read `docs/app-context/01_APP_CONTEXT.md` (system map, conventions, module status table).
2. Open the dossier(s) in `docs/app-context/modules/` for **every module the request names or touches** — and for every module it *could* touch through shared tables, RPCs, notifications, permissions or navigation. Read the dossier's "Traps" and "Recheck before changing" sections in full.
3. Read the project memory index (`MEMORY.md`) and open each entry relevant to those modules.
4. Read the mandatory platform standards: `docs/BOE Master Context/BOE_GLOBAL_NAVIGATION_STANDARD.md`, `BOE_MODULE_LAYOUT_STANDARD.md`, `docs/BOE_VISUAL_IDENTITY.md`.
5. Run the freshness check so the facts are current:
   ```bash
   git fetch origin && git status -sb && git log --oneline origin/main -10
   node scripts/generate-app-inventory.mjs --check     # fails if APP_INVENTORY.generated.md is stale
   ```
6. Run the backup health check (§9). **If a layer is stale, refresh it before starting.**

## 2. Phase 2 — Recheck (verify the documents against reality)

Documents and memories age. Before planning, re-verify, for the area you will touch:

- `git log --oneline -20 -- <paths>` and `git log -5 --format=%h\ %s origin/main` — has anyone changed it since the dossier was written?
- **Migrations:** `ls supabase/migrations | tail`, and `grep -ril "<table or function>" supabase/migrations` — the *latest* definition of each function/policy/trigger wins; read it, not the first one.
- **Apply state (never assume):** `supabase migration list --linked` must show a non-empty `remote` column for a version before you call it applied. (`db push` is denied by the permission classifier — the owner applies; see §7.)
- **Callers:** `grep -rn "<symbol>" src` across pages, API routes, components, lib and tests — including tests that pin source text.
- **Permissions:** the module-access key and the RLS policies for each table you will read or write.
- **Notifications:** does the change need a new `notifications.type`? That column is a Postgres enum — the migration must land *before* the code that inserts it.
- **Doors (when the request changes who may do, see, or be told something):** list every path that grants that capability *today*, found from the effect and not from the screen the owner mentioned: each RPC / `SECURITY DEFINER` function that performs it; each trigger that fires it or notifies someone (latest definition wins); each list or view function and RLS policy that exposes it; each API route; each screen, queue or card that offers it. Hiding a button is not closing a door. Example (Order 547, 14 Nov): the exchange bypassed the approver through three doors — `respond_order_handoff_clarification` (the reply), the `order_operations_handoff_notify` trigger (the flag notice) and `my_flagged_pis()` (the flag card); a screen-only fix would have left all three open.
- **Open PRs / other sessions:** `gh pr list --state open`, `git worktree list`, and the session list — a parallel session may hold the same branch name or the same files.
- Record every place a document disagreed with the code; you will fix the document in Phase 7.

## 3. Phase 3 — Plan (write it down, get agreement)

Produce a plan containing **all** of:

1. **Goal in one sentence** and who uses it (role, device — most staff use phones).
2. **Journey first:** the user's steps, the screens, the empty / loading / error states. For non-trivial UI, two or three concept options with trade-offs and a recommendation.
3. **Impact map (from Phase 2):** modules, tables, RPCs, routes, components, permissions, notifications, caches, tests that this touches. Anything not on this map is out of scope. **For any change to who may do, see or be told something, add a Doors table:** one row per door from Phase 2 — door · who can use it today · decision (close / change / keep) · where it is enforced (database, route or screen). A door marked "keep" goes to the owner in item 8. A door nobody has checked is listed as "not checked", never left out.
4. **Data design:** new/changed tables, columns, constraints (including money in integer paise / whole-rupee rules where relevant), RLS, RPCs (`SECURITY DEFINER` + fixed `search_path`; see `docs/security/`), indexes. New migration filenames with unique 14-digit timestamps later than the latest one.
5. **Permission design:** which module-access key, who gets it by default (answer is usually "nobody until granted"), and how it is enforced server-side *and* in the database.
6. **Rollout order:** the exact sequence (migration → code → …) and the rollback for each step.
7. **Test plan:** the tests to add, the existing tests that pin related behavior, how each failure mode is proven (§6).
8. **Risks & open questions** for the owner. Ask them *before* building when the answer changes the design (a dispatch gate threshold, who approves, what is visible to whom). Do not guess business rules — they are decisions recorded in the dossiers.
9. **Checkpoints:** numbered, read-only checkpoints with the expected result stated *first*.
10. **Who must act (any state that waits on a person):** name the person by the SAME function the action's own door asks, and plan where it shows on their own screen until it is done: a Modules For you item (default Always on when it must not be missed), a row on the module's own dashboard where it has one, and a test that it leaves when the state changes. A notification alone is never enough (owner, 2026-11-11, PI flagged by Operations). Register and rule: `modules/12-notifications.md` §8e.

Stop and present the plan. Build only after the owner agrees.

## 4. Phase 4 — Branch & build

```powershell
git fetch origin
git worktree add -b <type>/<short-name> "$env:USERPROFILE\BOE-Development\worktrees\boe-task-management\<short-name>" origin/main
```

- Branch types: `feat/`, `fix/`, `perf/`, `chore/`, `docs/`. Before pushing, check no parallel session or remote already uses the name (`git ls-remote --heads origin <name>`).
- A fresh worktree needs dependencies: link/copy `node_modules` per the worktree-junction note, or `npm ci`. Remember the junction trap on removal.
- Follow the visual identity and layout standards; reuse existing components (`src/components/ui`, shared payment-form frame, `src/lib/listState.ts` for URL list state) before creating new ones.
- Every server write goes through an API route or RPC that checks module access; never trust the client. Service-role clients stay server-side.
- `users` has private columns — `select('*')` on it fails with 42501. `PostgREST` caps at 1000 rows — use `fetchAllRows`/`supabasePaging`.
- Write money, dates and counts the way the module already does (IST dates via `src/lib/istDate.ts`; currency via `src/lib/currency.ts`).
- Commit in small, reviewable steps with a message that says *why*. Commit messages end with the standard attribution lines for the tool in use.

## 5. Phase 5 — Database changes

- One concern per migration; `begin`/`commit`-safe; self-asserting `do $$ … $$` blocks are allowed but **must be executed** (a text-only test can pass while the real apply aborts).
- Guard every `SECURITY DEFINER` function: `set search_path = public, pg_temp`, explicit `auth.uid()` checks, `revoke … from public`, explicit `grant execute`.
- Do not leave test fixtures in production: live-DB tests create `@example.invalid` users — use the cleanup helpers, never ad-hoc inserts.
- Destructive SQL (drop/truncate/delete) is blocked by the permission classifier from the shell; write it via the Write tool to a file, and the owner decides.

## 6. Phase 6 — Verify

Each check runs once, in the cheapest place that can run it (owner, 3 Dec 2026: no duplicate steps).

**On this PC, before pushing:**

```bash
npm run test:file -- <the test files for what you changed>   # plus every test that NAMES a changed component: git grep -l <Name> -- "*.test.*"
npm run permissions:check   # only when permissions changed: fails on drift between code and DB permission seed
node scripts/generate-app-inventory.mjs     # refresh APP_INVENTORY.generated.md (changes only when routes, tables, functions, migrations or env names change)
```

**On GitHub (free, the required gate):** the CI runs `npx tsc --noEmit` (Types), `npm run lint` (Lint, baseline 0 errors / 0 warnings) and the whole `npm test` (Tests, baseline 0 failures) as three jobs side by side, and the required check `verify` turns green only when all three pass, on every pull request and on every push to `main`. Do not repeat the three locally as a routine; run one locally only to chase a red CI run, one heavy check at a time.

**On Vercel:** no preview build unless the owner asks for one (a commit message containing `[preview]`). The production build after the merge is the only `next build` (ES2017 regex-flag issues show only there). Do not run `npm run build` locally as a routine. A failed production build leaves the previous deployment live.

- A passing source-text test is not proof of behavior; exercise the real path (route test, executed migration rehearsal, signed-in check) and state exactly what was and was not verified.
- A route move can silently break a query-string contract that a string test still passes — re-read callers after moving anything.
- For migrations use the rollback-rehearsal recipe (`BEGIN … ROLLBACK` against the linked DB via `supabase db query --file`, Windows path + `MSYS_NO_PATHCONV=1`), then confirm zero residue.

## 7. Phase 7 — Document (part of "done")

A change is not done until the knowledge is updated **in the same pull request**:

1. The affected `docs/app-context/modules/NN-*.md` dossier: status, routes, tables/RPCs, rules, decisions, traps, tests, open items.
2. `docs/app-context/01_APP_CONTEXT.md` module table row (status + last-changed PR).
3. Regenerate `APP_INVENTORY.generated.md` (`node scripts/generate-app-inventory.mjs`).
4. Add **a new file** in `docs/app-context/changelog/` named `YYYY-MM-DD-short-name.md` (date, PR, what, migration versions, apply state, rollback). Never edit `CHANGELOG.md` (the archive up to 3 Dec 2026): one file per change is what keeps two pull requests from colliding.
5. If a platform-wide convention changed, update `docs/BOE Master Context/*` and this sheet.
6. Update the project memory index (`MEMORY.md`) and the module's memory file with: PR number + merge SHA, migration versions + **apply state**, new traps, remaining owner steps.

## 8. Phase 8 — Release ritual (every merge)

Follow in order; stop at any failure:

1. Open the PR (squash/rebase only; main requires the `Vercel` and `verify` checks, 0 approvals). Push once, when the change is complete. A pull request does **not** have to be up to date with `main` (since 3 Dec 2026): re-sync only when GitHub reports a real conflict. Bind it to the session and read CI; fix red CI before anything else.
2. **Migrations first:** if the PR has a migration, prove it can apply (§6), then ask the owner to apply it (`supabase db push --dry-run` first; only the intended file may be pending). Confirm with `supabase migration list --linked` that `remote` is populated.
3. Ask the owner for the go-ahead to merge. Merge = production deploy.
4. After merge: confirm the Production deployment succeeded (GitHub deployments API, or the bundle grep recipe in memory `reference_production_deploy_verification`) and that the `verify` run on the merge commit on `main` is green. A docs-only merge makes no deployment: that is correct. A red `verify` on `main` means two changes that were each green do not work together: fix forward at once.
5. **No backup step.** Do not run `backup-all.mjs` after a merge (owner's decision, 2026-11-01): the 9:30 pm task covers everything merged that day, so tell the owner the backup goes with tonight's run. The code is already off this laptop: the GitHub Action "Backup on merge" mirrors every push to `main` to the private repo; check it is green on the merge commit.
6. Update `main` in the primary checkout, remove the finished worktree (clean it first; delete the `node_modules` junction before `git worktree remove`).
7. Update the project memory with the merge. **No separate "Docs: merged and live" pull request** (owner, 3 Dec 2026: 193 of them in November 2026, each with its own check and merge). The merge commit and time are in git; anything learned only after the merge (seen live, owner confirmed, a migration applied later) goes to memory and into the next pull request that touches the module.

## 9. Backup duties (details in `03_BACKUP_AND_RECOVERY.md`)

| When | What |
|---|---|
| Every commit / merge / rebase / push (automatic) | git hooks refresh the local mirror (`post-commit`, `post-merge`, `post-rewrite`, `pre-push`) |
| Every merge to `main` (automatic) | GitHub Action mirrors to the private repo; a verified bundle artifact is stored daily (kept 7 days), not per merge |
| Every night, 9:30 pm (scheduled) | `backup-all.mjs` then `verify-backups.mjs`: everything merged that day, plus the database, uploaded files, memory and env |
| Merged but not yet backed up | `pending-backups.mjs` lists it, live from GitHub. Nobody keeps this record by hand |
| Before any migration is applied to production | `backup-all.mjs` — the database export is your rollback data |
| Start of every session | `owner-reminders.mjs --due`. If it says no complete backup has finished for 2 days, offer to run `backup-all.mjs` once, then `verify-backups.mjs` |

A session that merged something has finished without running a backup. Do not run one to be safe: only the newest 14 database snapshots and 30 code bundles are kept, so every extra run pushes older history out. On 2026-10-31 one day's runs had filled all of them.

## 10. Reporting back to the owner

- Lead with what is now true and what is not yet done or verified.
- Name every irreversible step still waiting on them (apply migration, merge, deploy, disable flag).
- Link PRs, files and commits; never a bare `#123`.
- Keep decisions you took on their behalf to defaults you state; list any you want confirmed.

## 11. Quick decision table

| Situation | Do |
|---|---|
| Request mentions a module | Read its dossier + memory + code, then plan |
| Request spans two modules | Read both dossiers and the shared tables' latest migrations |
| New module | Use `04_NEW_MODULE_CHECKLIST.md`; register in launcher, permissions, notifications, docs, tests, backup coverage |
| Production data looks wrong | Back up first (§9), then diagnose read-only; propose a fix; never repair in place without approval |
| A document disagrees with the code | Trust the code; fix the document in the same PR |
| Tests fail on a clean branch | Stop; it is a real defect or a drifted fixture — fix or report, never baseline it |
| About to run something destructive or shared | Ask first, with the exact command and its blast radius |
