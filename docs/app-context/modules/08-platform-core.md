# 08 - Platform core (auth, roles, clients, shell, launcher, View As, rebrand, Vercel)

Verified against checkout `852e0493` (origin/main). Memory notes were checked against code; anything not
verifiable here is labelled "(unverified, from memory)".

## 1. Purpose & users

The shared plumbing every module stands on: sign-in and password reset, the three system roles, the three
Supabase clients, the per-module app shell and sidebar, the Modules launcher (`/modules`), the Task Management
Dashboard (`/dashboard`), Account Settings, View As (admin previews an employee's screen), the BOE One visual
identity, and `vercel.json`.

| Who | What they use |
|---|---|
| Every signed-in person | `/login`, `/forgot-password`, `/reset-password`, `/modules`, `/account`, their module shells |
| Admin | everything above + View As + Control Center (see module 10) |
| Manager (`users.role='manager'`) | no platform privilege of its own; see section 5 |

System roles (`UserRole` in `src/lib/types.ts`): `'admin' | 'manager' | 'member'`. The employee role is stored as
**`member`**, not "employee" - do not search the code for `'employee'`.

## 2. Status at commit 852e0493

- Shipped: everything below. Latest platform-affecting commits: #321 (Vercel `hnd1`), #315 (forgot/reset password),
  #309/#311/#312/#314 (BOE One rebrand), #307 (Control Center hubs), #322 (task navigation warm-up).
- No `middleware.ts` / `proxy.ts` exists anywhere in the repo (searched). **Authentication is not enforced by
  Next middleware.** It is enforced by (a) client layouts/guards (`ModuleGuard`, Control Center layout) and (b) each
  API route re-verifying a bearer token or cookie session. A page that forgets its guard is reachable (data is still
  protected by RLS / API checks).
- `AGENTS.md` warns this is Next.js 16.2.6 with breaking changes: read `node_modules/next/dist/docs/` before writing
  framework code. React 19.2.4.

## 3. Pages and API routes

Pages (this module): `/phone` (+ `/attendance`, `/tasks`, `/money`, `/orders`, `/request`: the phone version, see the section "The phone version"), `/` (server redirect to `/modules?start=1`; a phone goes to `/phone?start=1`; `start` sends people on the Operations screen on to `/tasks/work`), `/login`, `/forgot-password`, `/reset-password`, `/modules`,
`/dashboard`, `/account`, `/coming-soon` (shared "not available" landing for denied module entry), `/quick-start-guide`,
`/settings` (+ `/settings/roles`, `/settings/positions`: no longer in any navigation, still routable; see module 10).

API routes: `/api/view-as/subject` (GET only). Sign-in/out and password change use the Supabase browser client
directly (`signInWithPassword`, `resetPasswordForEmail`, `verifyOtp`, `updateUser({password})`) - there is no `/api/login`.
`/api/reset-password` (POST) is the **admin** "set someone's password" route (min 6 chars; the self-service UI minimum
is 8 - `MIN_PASSWORD_LENGTH` in `src/lib/auth/recoveryLink.ts`; the two minimums differ).
`/api/image-editor/cleanup` is the only Vercel cron target (see section 4 Vercel).
`/api/daily-headlines` (GET) is PUBLIC on purpose: it returns only public RSS headlines (`src/lib/dailySplash/headlines.ts`), takes no input, reads nothing from BOE One, answers `Cache-Control: public, s-maxage=3600` (300 s when every feed failed), and reads each upstream feed at most once an hour. Feeds and the keyword filter are in `headlines.ts`; the user agent is generic on purpose.

Auth flow details:
- `/login` (`src/app/login/page.tsx`): `signInWithPassword`; then `router.push(safeReturnPath(?redirect) ?? '/')`.
  `safeReturnPath` (`src/lib/safeReturnPath.ts`) rejects `//host`, `/\host`, control chars, >2048 chars, cross-origin.
  `/` redirects to `/modules`.
- `/forgot-password`: `resetPasswordForEmail(email, {redirectTo: <origin>/reset-password})`. The confirmation text is
  identical whether or not the address exists (no account enumeration). HTTP 429 -> "Too many reset requests".
- `/reset-password` (`src/lib/auth/recoveryLink.ts`): understands three link shapes: `?token_hash=..&type=recovery`
  (verifyOtp; works on any device), `?code=` (PKCE; only works in the browser that asked), `?error=`/`#error=`
  (`otp_expired` -> fixed expired message). A session counts as "from a reset link" only if the JWT `amr` claim has
  `recovery` or `otp` with a timestamp <= 3600 s old (`RECOVERY_SESSION_MAX_AGE_SECONDS`) - this stops a colleague's
  still-open session on a shared PC from having its password changed.
- `/account`: change own password (`supabase.auth.updateUser`), `?returnTo=` validated by `safeReturnPath`
  (default `/modules`). Reads a named column list from `users` (never `*`).

## 4. Database, clients, storage, Vercel

Tables touched by the platform: `users` (never created by a migration - see below), `app_modules`, `user_module_order`,
`positions`, `departments`. Auth itself is Supabase Auth.

- **`public.users`, `public.tasks`, `public.task_activity_log`, `public.notifications` are NOT created by any migration**
  (`docs/migrations-are-not-self-contained.md`: the history starts after the schema it depends on; an empty database
  cannot be built from `supabase/migrations`). Production-read facts about them live in docs and in this app-context set.
- **Column-level privilege on `users`** (`20260813000000_users_private_column_grants.sql`): table-level SELECT was
  revoked from `anon`/`authenticated`; only named columns are granted. `monthly_salary`, `payroll_notes` and
  `performance_tracking_note` are private (`USER_PRIVATE_COLUMNS` in `src/lib/users/safeColumns.ts`). **`select('*')` on
  `users` from a browser client is an error (42501)**, not a wide read. Adding a column to `users` needs a
  `GRANT SELECT (col) ... TO authenticated` migration AND an entry in `USER_PROFILE_COLUMNS`, or the live
  `usersPrivateColumns.test.ts` fails with 42703. `src/lib/users/noStarSelect.test.ts` guards `select('*')`.
- **Supabase clients** (`src/lib/supabase/`):
  - `client.ts` - browser singleton (`createBrowserClient`, anon key). Module-level `_client` so every page shares one
    GoTrue instance. It passes its own `lock` (2026-12-30): the library's default is a browser lock shared by every open
    window, and a phone window that is asleep keeps it, so the next window waited for ever on "Loading...". Never put the
    default back. A sign-in renewal gives up after 8 s and is asked again (2026-12-30); no other request has a limit. Guard: `client.dom.test.ts`.
  - `server.ts` - cookie-based server client (`createServerClient`), used by routes that read the session cookie
    (e.g. `/api/view-as/subject`, notifications).
  - `admin.ts` - `adminClient()` returns `{ok:true, client}` or `{ok:false, missing:[names]}` (never throws) built from
    `NEXT_PUBLIC_SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` (the single canonical server credential name). BUT most
    routes still build inline `createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!)` (inventory counts 137 raw
    reads of the env name) - the helper is not yet universal. `adminClient.test.ts` fails if any `'use client'` file
    imports it.
  - Typical API route pattern: read `Authorization: Bearer <token>` (116 client call sites send it), `auth.getUser(token)`
    with a service client, load `users.role/is_active/is_deleted`, then act. Many routes authorize on `users.role`
    only; **`is_active=false` / soft-deleted users keep a valid Supabase session** (deactivation does not revoke
    sessions), so newer routes also check `is_active` and `is_deleted`.
- **Vercel** (`vercel.json`): `regions: ["bom1"]` (Mumbai, next to the Supabase DB in ap-south-1 since 29 Nov 2026; was hnd1 / Tokyo until then; PR #321, measured
  medians e.g. performance-metrics/team 7.41 s -> 1.30 s). One cron: `GET /api/image-editor/cleanup` at `0 3 * * *`
  (03:00 UTC), authorized by `Authorization: Bearer $CRON_SECRET`; with `CRON_SECRET` unset it answers 503 and does
  nothing. The hourly `run_task_health_check` job is a Postgres pg_cron job, not in `vercel.json` (see module 11/12).
  Vercel builds previews for PRs only (a bare branch push builds nothing) and previews talk to the **production**
  database (unverified, from memory).
- **Vercel build cost (3 Dec 2026, PR #1099).** Builds are billed by the CPU minute (build minutes x vCPUs, each
  build rounded up to a whole minute): November 2026 was 1,538 builds and $61.32. Three settings keep it down, and
  each can be undone on its own: (1) the project's Build Machine is **Basic** (2 vCPU; Vercel > Settings > Build and
  Deployment; it was Elastic at 4 vCPU); (2) `next.config.ts` sets `typescript.ignoreBuildErrors` when
  `process.env.VERCEL` is set, because the type check was 108 s of a 165 s build and the required CI job `verify`
  already runs `npx tsc --noEmit`: if that CI step ever goes, this must go with it; (3) `vercel.json` `ignoreCommand`
  runs `scripts/vercel-ignore-build.sh`, which (a) builds **no preview unless asked** (owner, 3 Dec 2026: he rarely
  opens one; two of three builds were previews and most pull requests merged about 7 minutes after their last one)
  and (b) on `main` skips the build when nothing outside `docs/` and `*.md` changed since the last successful
  deployment (any doubt builds), and (c) always builds a **Redeploy** of the live commit (`VERCEL_GIT_PREVIOUS_SHA` = `VERCEL_GIT_COMMIT_SHA`), because (b) used to skip it and a new Vercel environment variable then never took effect (19 Dec 2026, `ERP_STOCK_FEED_KEY`). To get a preview, push a commit whose message contains `[preview]`
  (`git commit --allow-empty -m "[preview] try it"`); so never write that word in square brackets in an ordinary
  commit message (the commit that added this rule did, and was built). A skipped build still reports the required `Vercel` status as
  success ("Canceled by Ignored Build Step"). Two things follow: a docs-only merge makes **no new production
  deployment** (the newest deployment can be older than `main`, which is correct, not a failed deploy), and the
  production build after the merge is now the **first** real `next build` of a change, so check it after every code
  merge (Sheet section 8 step 4); a failed build leaves the previous deployment live.
- `next.config.ts`: `serverExternalPackages: ['pdfkit']`; `outputFileTracingIncludes` ships the sharp native libvips
  `.so` for 6 routes (image-editor studio/convert, orders documents, PI-version PDF, showroom quotation, custom review
  submissions) - without it production died with `ERR_DLOPEN_FAILED libvips-cpp.so.8.18.3`; image `qualities`
  `[THUMB_QUALITY, PREVIEW_QUALITY, 75]`, `minimumCacheTTL` 31 days; a 307 redirect from
  `/attendance/requests?tab=review` to `/attendance/monthly-review?view=decisions`.
- Env var names the code reads: see `docs/app-context/APP_INVENTORY.generated.md` (names only; never record values).
- Migration ledger rule: a migration file is **immutable once applied**; corrections are new, later migrations.
  `src/lib/finance/participantAndOrderTotalSecurity.test.ts` pins SHA-256 of applied files in a `FROZEN` list (do not add
  an unapplied file to it) and keeps an exact pending list; many source/ledger tests hard-code migration filenames, so
  adding a migration touches several tests (PR #327 made the named-successor suites tolerate new files at the end).
  Migration header comments saying "NOT APPLIED" are often stale (e.g. `20261015000000`, `20261016000000` say so but the
  FROZEN list records both APPLIED).

## 5. Permissions & access (platform level)

- `users.role`: `admin` is the authority everywhere; `manager` and `member` carry **no module access by role**. A
  manager opens FEWER modules than some members unless granted (see module 09). Control Center is admin-only by role.
- Module entry is decided by one function family (module 09): `ModuleGuard` -> `canAccessManagementModule` for the 12
  engine-gated modules; `app_modules.visibility_type` still drives Attendance/Payroll self-service cards and Showroom QR's
  department rule.
- `ModuleGuard` (`src/components/layout/ModuleGuard.tsx`): renders `children` ONLY in the `allowed` state (loading screen
  for checking and denied, so protected screens never mount). No session -> `/login`; denied -> `/coming-soon`. It reads
  the **display subject** (View As target), not the actor. UI half only: RLS and route checks refuse the data.
- `ModuleGuardStartsEarly` (`src/components/layout/ModuleGuardStartsEarly.tsx`, 19 Nov 2026, PR #948): ModuleGuard's sibling for a module whose page may START while the permission
  answer is on its way. Used by Task Management (`src/app/tasks/layout.tsx`, `src/app/dashboard/layout.tsx`), Sales, and since 3 Dec 2026 Finance and Quotations; every other module keeps ModuleGuard (pinned by
  `startDuringCheckTasks.test.ts`). Until the context has answered for the FIRST time the page is built HIDDEN and INERT (display none) next to the spinner, only in the
  browser after hydration (the server HTML is the spinner, as before). Yes -> the same page is shown (wrapper kept, not rebuilt); no or no session -> the page is removed,
  the spinner stays and the redirects are ModuleGuard's. After the first answer, a return to "checking" (View As switching person) unmounts the page like ModuleGuard.
  `useModuleShown()` (`src/lib/moduleShown.ts`) is false until shown: anything a page does on opening beyond READING must wait for it. The same decision function
  (`canAccessManagementModule` over the display subject). Orders has its own version (`OrdersShownContext`, #897/#898). `startDuringCheckTasks.test.ts` fails when a new
  effect in the Task Management tree writes on mount without being listed there with the reason it is safe.
- Admin gate for Control Center (`src/app/admin/control-center/layout.tsx`): no session -> `/login`; not admin ->
  `/dashboard`; admin with View As active -> View As is exited then `/dashboard` (Control Center has no meaning as someone
  else).
- Role-based leftovers still in the platform (not engine-based): `/manager` and `/tasks/all` require role admin|manager
  (page-level redirect to `/dashboard` / `/tasks/my`); `/super-admin` requires admin; `/api/task-detail` is admin|manager.

## 6. Business / behaviour rules

Permission-context caching (`src/hooks/queries/usePermissionContext.ts`):
- ONE resolution per signed-in user: key `['permission-context', userId]`, `PERMISSION_STALE_MS = 30_000`,
  `PERMISSION_GC_MS = 5 min`. Calls `resolve_effective_permissions_for_user` (all modules, one RPC). `useSignedInUserId`
  (key `['signed-in-user-id']`) reads the local session (`getSession`, no network).
- Fail closed, independently: profile read fails -> role null -> everyone (even admins) denied; permission RPC fails ->
  empty map -> non-admins denied, admin passes on role alone. Background refetch rejects rather than overwriting a good
  answer with a fail-closed one. `ready` is not `allowed`: render nothing until `ready`.
- ONE READ OF THE SIGNED-IN ROW PER PAGE (2026-11-12, owner: "remove the duplicate requests"). Before this, a page load
  read the person's own `users` row 4-6 times. What changed:
  - `useProfile` / `loadProfile` join a `['permission-context', uid]` read that is already on its way instead of asking
    again. On a hard load both start in the same render. The key literal is duplicated in `useProfile.ts` because
    `usePermissionContext` imports that file.
  - Screens that load in an effect use `queryClient.ensureQueryData(profileQueryOptions(qc, uid))`.
  - `LoginAsMemberWidget` reads `role` once per signed-in person, kept in a ref; a failed read is not kept. It used to
    read again on every auth event, because supabase-js replays INITIAL_SESSION to each new listener.
  - `NotificationsNavItem` no longer fetches the Task count when a module passes its own `count`.
  - Kept apart on purpose: UserMenu's `position, designation_level` read (the shared profile must not carry it), and the
    launcher's `payroll_active, is_deleted` read.
  - Extended to other modules (2026-11-12, #711 merged as `72c57977`): 28 own-row reads now go through
    `ensureQueryData(profileQueryOptions(qc, session.user.id))`. They cover the Quotations, Vendors, Inventory and
    Exhibition Leads hooks, Image Editor, Performance, My Attendance, the Payroll family, My Credits, My Payroll and the
    seven Showroom QR pages. The baseline per page is 3 own-row reads (profile, role, designation) and 1 `_for_user`
    call. Verified live 2026-11-12 ~22:30 IST.
  - Found in that recount: on Payroll, My Attendance, My Credits and My Payroll the page is not behind a ModuleGuard, so
    it reads the 8-column row before the shell's `usePermissionContext` starts, and the context read the identical row
    again about 1.2 s later (4 own-row reads instead of 3). Fixed (branch `perf/context-reuses-profile`): `profileForFirstResolve(qc, uid)`
    hands the context's FIRST resolve a `['profile', uid]` row read in the last `PERMISSION_STALE_MS` (30 s) and not
    invalidated. A refetch always reads the row itself, so a role change still reaches an open page within 30 s, and a
    null row is never reused, so a failed read still denies. The two directions cannot wait on each other: the
    context only reuses a settled row, never one still being read.
  - Module hooks reuse the gate's permission answer (2026-11-12, #712 merged as `3e26083e`): `cachedModulePermissions(qc, userId,
    moduleKey)` returns a copy of one module's rows from `['permission-context', uid]` only while it is under
    `PERMISSION_STALE_MS` (30 s) old, else null and the caller asks the database. Used on first load by `useMeetings`,
    `useCustomerReviews`, Samples and Assets. The Meetings and Review Workflow gates now read the context, like Orders.
- `Providers.tsx` (`AuthIdentityBoundary`): one auth listener. `SIGNED_OUT` -> `queryClient.clear()` +
  `clearPersistedUnreadCounts()`. `SIGNED_IN` for the SAME user (session recovery) is ignored. A different user in the same
  tab -> `queryClient.clear()`. `USER_UPDATED` same user -> invalidate `['permission-context']` and `['signed-in-user-id']`
  by prefix only (the two key literals are duplicated there on purpose so the root bundle stays small). Defaults:
  `staleTime 30s`, `gcTime 5 min`, `retry 1`, `refetchOnWindowFocus false`.

Modules launcher (`src/app/modules/page.tsx`):
- Once-a-day splash (`src/components/DailyQuoteLoader.tsx`, wraps the launcher; the children stay mounted and `inert` underneath): once per local day per browser (`boe_daily_quote_seen_<date>`, written when it is SHOWN) it covers the page for 2.5 to 4.5 s (longer lines stay longer) with a labelled line from the same 304-line library as the loader (`src/lib/dailySplash`), picked by `chooseTodaysSplash`: this browser's memory (`boe_daily_splash_v1`) keeps it from repeating until every line has been shown (about a year of workdays), and the same kind never shows two days running. Tap, Escape, Enter or Space dismisses it. It used to be 1 of 50 quotes chosen by the day of the year. Four seconds after mount (never before the splash decides) it asks `/api/daily-headlines` for fresh headlines, at most every 6 h, and stores them (`boe_daily_headlines_v1`) for the NEXT splash and for the loader; a headline older than 3 days is not used.
- Cards are built from the permission engine first; `canOpenModule(key)` per card. Order = canonical array, then the
  person's saved order (`src/lib/modules/moduleOrder.ts`, `user_module_order` table, migration `20261228000000`): stores
  card KEYS only; the function returns a permutation of the already-gated array, so a stored key can never grant a card.
  Allowed cards the saved order omits are appended in canonical order. WHICH cards are the big "essentials" blocks is
  the person's own choice since 2026-11-23 (see "Big blocks and a count on every tile" below); the fixed
  `ESSENTIAL_MODULE_KEYS` list is gone (`DEFAULT_BIG_MODULE_KEYS` = tasks, orders, finance, sales, topped up to four by
  `defaultBigModuleKeys`, 2026-12-01).
- Cards present: tasks (`/dashboard`), orders, samples, attendance_payroll (ONE card: admin -> `/payroll`; else
  `/my-attendance` if attendance visible, else `/my-payroll`), showroom (`/showroom-admin`), assets, members (Employee
  Records -> `/admin/control-center/people`), performance (always `/performance`), finance, meetings, customer_reviews
  (Review Workflow), image_editor, exhibition_leads, inventory, plus personal pages (my credits etc.). The newest
  unread announcement (module 22) is the first item of the For you panel, not a row above the tiles (2026-10-29).
- The punch-in strip (`PunchStrip.tsx`, 2026-11-07) is the FIRST child of the page body, above Quick Actions: green or
  amber for 30 minutes after a punch, red from 10:15 until they punch or "Hide for today" (this device only). It is not
  drawn while arranging the cards or while previewing with View As, and a failed read draws nothing. Rules, silent cases
  and the route are in module 04 section 6.
- Counts via `useUnreadCountState(<category>)`, only when the person may open that module (since 2026-11-23 for 9 modules,
  not 3: see "Big blocks and a count on every tile").
- Phone layout (2026-10-27 redesign; the big-block part was REPLACED 2026-11-23, see below), measured on the launcher's own width with container queries in
  `src/app/modules/modules.module.css`: up to 719 px the big blocks were ONE row of equal tiles (icon over name,
  ~100 px, `grid-auto-flow: column` so 1-2 Essentials share the width; now two by two); up to 479 px "All modules" is ONE rounded
  white surface of 52 px rows (32 px icon chip, 15 px name, chevron) split by hairlines. The chevron
  (`styles.cardChevron`, compact tiles only, not in edit mode) is `display: none` at every other size. Edit order
  uses the same list (dashed hairlines; the held card gets its own ink edge). Layout values live in the CSS
  module because inline `style` beats media queries. Pinned by `moduleCardSurface.test.ts` (PHONE_LIST /
  PHONE_ESSENTIALS) and the dimension list in `src/lib/modules/moduleOrderStorage.test.ts`.
- **A+ refinement (2026-11-02, owner chose it from three mock-ups; desktop and tablet only, the phone above is
  untouched).** From 720 px of launcher width an Essentials tile is 148 px with an ink icon tile (BOE red while the
  tile is pointed at) and, under the name, the count in words: a pale-red chip "3 unread", or a tick and "Nothing new"
  only for a count KNOWN to be zero; a count that has not arrived leaves the row blank, at the same height, so nothing
  moves when it lands. There the badge is hidden (`.cardEssential .badge`); on a phone and on every compact tile the
  badge on the icon is unchanged. The root of a tile carries `aria-label` "Name, N unread" while it is a button.
  Compact tiles are 68 px (were 88; tap floor now 64) with a 38 px icon; "All modules" has a count chip beside its
  heading (hidden on a phone); section titles are 15 px; Edit order draws a darker dashed edge (`#857F76`) and a 36 px
  handle. Finance's icon is the rupee sign and Sales has its own (`ChartNoAxesCombined`); `ModuleIcons.tsx` is shared
  with the Control Center Access screens, so both change. The Edit order controls, the For you panel and `globals.css`
  were not touched. Decisions the owner approved: the chip reverses "the badge is the only count on a tile" for wide
  Essentials only; no pale-pink hover wash (the "no pink" pin stays).
- **Big blocks and a count on every tile (2026-11-23, owner ask; mock-up approved first; migration `20270821000000`,
  APPLIED to production 2026-11-23 14:02 IST; this section supersedes the Essentials/badge/phone wording above).**
  - *Which modules are big is the person's choice, up to four.* Until they choose, the four are Task, Order, Finance and
    Sales (`DEFAULT_BIG_MODULE_KEYS`). **From 2026-12-01 (owner ask; branch `feat/launcher-big-fill-four`, no SQL) a place
    that a module they cannot open leaves empty is filled by the next modules in the application's own (canonical)
    order until there are four (`defaultBigModuleKeys` in `src/lib/modules/moduleOrder.ts`).** Somebody with four modules
    or fewer sees every one of them big and has no "All modules" section (for example Task, Order, Finance and Assets &
    Access); somebody with more has four big blocks and the rest below. Before that change somebody without Sales had
    three. The top-up reads the canonical order, not the person's arrangement, so moving a card in Edit order never
    changes which card is a default big block. A SAVED choice (including "none") is never touched; Reset restores this
    default. "Edit order" gains a "Make big / Big block" button on every card and an "N of 4 big
    blocks" note; at four the other buttons are disabled; Reset to default restores the default order AND the default four.
    The row's sequence follows the card order. While previewing somebody (View As) the default four are shown.
  - *Storage.* One more column on the SAME row as the order: `user_module_order.big_module_keys text[]`, NULL = never
    chosen (default applies), `{}` = chose none, at most 4 keys (check `user_module_order_big_keys_valid`, reusing the
    shape validator of 20261228000000). `useModuleOrder` reads both lists in one request (it falls back to the order
    alone if the new column is not there yet, so a deploy can never lose the order); the cache entry
    `['module-order', userId]` now holds `{ order, big }` and an older saved copy (a bare list) is still read
    (`toModulePreference`). `saveModuleOrder(userId, keys, big?)` writes `big_module_keys` ONLY when the choice changed,
    so an order-only save keeps NULL as NULL. Pure rules: `splitBigModules`, `toggleBigModuleKey`, `sameBigModules`,
    `normalizeStoredBigModules` and the `toggleBig` reducer action in `src/lib/modules/moduleOrder.ts`.
  - *The count, on every tile, in words (SUPERSEDED the same evening: see "Quiet tiles" below; the wording here is what #985 shipped).* Both sizes draw the same line under the name: a red chip "N unread"
    (Quotations: "N waiting", requests waiting for the person, not an inbox), a tick and "Nothing new" for a count KNOWN
    to be zero, grey "No alerts" for a module with no notifications at all (`notificationCount: null`), nothing while
    unknown or after a failed request (never "No alerts" for a failure; Sample Tracking maps its failure to undefined).
    The red number on a small tile's icon is GONE (`.badge` removed). On a phone's list rows the chip sits at the
    right-hand end of the row and "No alerts" is not drawn. `aria-label` is "Name, N unread|waiting" while it is a button.
  - *Counts now read for 9 modules.* Task, Finance, Order (as before), Sample Tracking (own endpoint, as before) and,
    new: Sales (`sales`), Assets & Access (`asset`), Inventory (`inventory`), Review Workflow (`review`, asked only when
    the person resolves `verify`, as its sidebar does; anybody else is "No alerts"), Attendance & Payroll
    (`attendance_payroll`, asked when the one card exists) and Quotations (`quotation_requests_count`, the cache entry
    `['quotations','requests-count']` = `askKeys.count`, NOT asked while previewing because the RPC is `auth.uid()`-based).
    All category reads go through the same batched `/api/notifications/counts` request, each only for a module the
    person may open. Still no notifications at all: Marketing, Admin Control Center, Meetings, Showroom QR, Employee
    Records, Image Editor, Exhibition Leads, Vendors, Pricing, SEO.
  - *Layout (container width).* Four across from 1040 px; two by two from 480 to 1039 px (wide tile, icon beside the name,
    from 720 px; icon over name below that); "All modules" was 5/4/3/2 columns here (superseded 2026-11-28: columns now follow a minimum tile width, see "Names that never break"); the phone list below 480 px is unchanged.
  - *Tests.* `src/app/modules/launcherBigBlocks.test.ts` (new: the rules executed, the count wiring and the migration read
    as text); `moduleCardSurface.test.ts`, `moduleOrderStorage.test.ts`, `notificationCountCache.test.ts` and the two migration
    ledgers in `participantAndOrderTotalSecurity.test.ts` updated. The migration was rehearsed in an in-memory Postgres
    (PGlite, 23 checks) on top of the real `20261228000000`, and again on the live database inside `begin … rollback` before it was applied.
  - *Traps.* Ship order: the migration FIRST, then the code. Do not turn the big-block choice into role inheritance: a stored
    key is never access. The quotation count and the category counts are display only.
- **Quiet tiles (2026-11-23 evening, owner chose "A" from two mock-ups; PR #998 merged as `6c3063dc` 2026-11-23 20:18 IST, live 20:20 IST, no SQL; supersedes the count wording and the 148 px / 5-column parts of the section above).** Why: on his own screen 20 tiles carried a status line and 19 said "Nothing new" (9) or "No alerts" (10). A tile with nothing to say says nothing.
  - *Rule.* The count is DRAWN only when it is above zero (`hasNotif`), as a red chip inside `.status`. A known zero (`0`), a module with no notifications (`null`) and a count not yet known (`undefined`, also a failed read) draw nothing; the first two put their old words in the tile's hover text (`title` "Nothing new" / "No alerts", not while arranging, so a hover cannot reach a drag). The data is unchanged (`notificationCount` keeps its four states and `launcherBigBlocks.test.ts` still pins which modules pass `null`). The status line was `aria-hidden`, so no screen reader loses anything; the button's `aria-label` ("Name, N unread|waiting") is unchanged.
  - *Look.* The chip is OUT OF FLOW (`position: absolute`, no reserved row), so a count that arrives late moves nothing. A big block (from 720 px) says it in words, "3 unread", in its top row beside the arrow (`top: 22px` for the two-by-two tile, `32px` four across: the chip's centre on the arrow's); a small tile and a phone's big block (up to 719 px) draw the number alone, in the tile's corner (`8px / 8px`) or at its right end (`.chipDot` and `.chipWord` are hidden there; the word is the chip's `title`). Wide big block 128 px (was 148), 88 px two by two (was 100), 104 px on a phone (was 116). The phone's All modules list keeps its grouped surface and puts the number in its own column before the chevron (`position: static`).
  - *Surface.* In NORMAL mode the "All modules" grid is `.grid` plus `.gridQuiet`: from 480 px of launcher width ONE white rounded surface (`#fff`, `#E4DED7` edge, 16 px radius) holds the small tiles, each a 64 px borderless row with its own hover (`#F7F5F1`), focus (the ink ring) and press (`#F1EEE9`) states; its columns follow a minimum tile width since 2026-11-28 (was: six across from 1120 px, then 4 / 3 / 2 steps, and 34 px of right padding on a name that has a number; see "Names that never break"). EDIT ORDER KEEPS THE PLAIN `.grid`: every card there is a bordered, dashed, movable box (its columns follow a minimum tile width too, 260 px). Below 480 px nothing changed but the lost lines.
  - *Gone.* `.calm`, `.none`, the tick icon, the reserved status row (`min-height` 22/24 px).
  - *Tests.* `moduleCardSurface.test.ts` ("a tile says its count only when there is one"), `moduleOrderStorage.test.ts` (128 px), `notificationCountCache.test.ts`.
  - *Not decided / open.* Grouping the modules by job (mock-up "B": Operations, Sales and marketing, People, Finance and admin, with group totals) was drawn and NOT chosen; it would need the owner to decide the groups and would help mostly the few people who can open 16+ modules. A small Quotations tile shows a bare number (its "waiting" is in the tooltip and the `aria-label`).
- **PIs waiting on the Order Management tile (2026-12-31, PR #1494, live; revised PIs added by branch `feat/tile-counts-revised-pis`; no SQL).** For a person who can approve PIs (`orders.approve_order`) the tile says "N waiting" = every PI in `submitted` plus every revised PI in `pending` (`order_pi_versions`, `useRevisedPisWaiting`, a count only, the rule of `splitRevisionQueue`), until each is decided; only at zero does it fall back to "N unread". Why: the tile counted unread notices only, "PI submitted" notices are hidden from that feed (module 12 §8f), and reading a notice clears it. The number is `usePisWaitingApproval` (`useForYouWork.ts`), the For you card's own read and cache entry, but asked whatever the For you settings say, so Off, a personal choice or Clear all never removes it. Not asked under View As. NOT counted: change requests, documents (they are in Orders "Needs your decision"). Revised PIs have no For you card.
- **Names that never break (2026-11-28, owner: "Look at how the text is getting cut in the bottom section modules name"; chose Option A, "Fitted rows", from two mock-ups; PR #1049, merged as `e8bd53dc` 2026-11-28 19:50 IST, live 19:52 IST, not checked signed in; no SQL; supersedes the column steps, the 34 px chip padding and `overflow-wrap: anywhere` above).** Why: at his launcher width (about 1130 px: a 1536 px window with the For you panel docked) "All modules" drew six 183 px tiles, which left a name about 110 px (75 px beside a count), and `.title` could break anywhere, so "Attendance & Payroll" read "Attendanc / e & Payroll" and other names wrapped unevenly.
  - *Rule.* `.grid` is `repeat(auto-fill, minmax(min(100%, var(--tile-min)), 1fr))` from 480 px of launcher width: a tile is never narrower than `--tile-min` and there is no fixed column count. `--tile-min` is 224 px on the quiet All modules surface (`.gridQuiet`) and 260 px on Arrange your modules (the plain `.grid`; it adds the 60 px handle gutter). 1130 px is four across (16 modules make 4 x 4), 700 px three, 1400 px six. `min(100%, ...)` keeps a launcher narrower than a tile from overflowing. Below 480 px the one-column list is unchanged.
  - *Name.* `.title` is `overflow-wrap: break-word`: it wraps at spaces, and a word breaks only when that one word is wider than its own tile (about 16 letters beside a count), inside the tile. No clamp and no ellipsis, as before. Never use `anywhere` or `break-all` on it: `moduleCardSurface.test.ts` fails on both.
  - *Count chip.* A small tile's chip is IN THE ROW (`.cardCompact .status { position: static; flex: none }`). From 480 px `.titleWrap` is a flex row (`gap: 8px`) and the name is `flex: 1 1 0; min-width: 0`, so the number keeps its width and the name takes the rest. The guessed 34 px padding (`:has(.chip)`) is gone. A big block's chip is still out of flow (see Quiet tiles). A count that arrives late narrows the name's line; a name that then wraps still fits the tile's 64 px floor.
  - *Verified.* Headless Edge, the real modified stylesheet and the tile markup, 21 launcher widths (288-1400 px), the 16 real names and five long ones, normal mode and Arrange: 0 broken words, 0 names under a badge (before the change the owner's width broke a word). NOT checked signed in. Option B (stacked tiles, six across) was drawn and not chosen.
  - *Tests.* `moduleCardSurface.test.ts`: the minimum-tile rule, no fixed count, the in-row chip, `break-word`, and the arithmetic of every launcher width from 480 to 1400 px against the longest real module word; `moduleOrderStorage.test.ts` follows the rule.
  - *Traps.* A future module with one word longer than about 16 letters would split inside its tile: raise `--tile-min` (the test's letter-width check says when). The column rule lives on `.grid` only; `.gridQuiet` sets `--tile-min` and draws the surface.
- Quick Actions, phone copy (<= 767 px, `globals.css` `.boe-quick-actions-page`): a visible "Quick Actions" label
  over a grid of equal tiles (`repeat(auto-fit, minmax(140px, 1fr))`, 52 px, icon in a 32 px neutral chip); one
  action spans the row, the featured Add Exhibition Lead always takes its own row. The sidebar copy is unchanged.
  "Attendance request" is offered only when the signed-in member takes part in Attendance & Payroll
  (`users.payroll_active`), so members switched out (owners, non-salaried accounts) do not see it. The launcher reads
  that column itself (`['payroll-participation', userId]`, `select('payroll_active, is_deleted')` on the own row):
  the shared `usePermissionContext` profile does NOT select `payroll_active`, so testing it there always read
  "included" (the #467 defect). Until the read lands the button is held back; if it fails the button is offered.
  "Follow-ups" (owner, 14 Dec 2026, no SQL) is the last action, a link to `/tasks/follow-ups`, gated by
  `useCanUseFollowUps` (the explicit `task_management.use_follow_ups` grant, off while previewing); the gates passed
  to `buildQuickActions` are now four (`expenseSurfaces.test.ts` names them).
- The Task Management sidebar (`DashboardLayout`) starts with "New task screen" (`/tasks/work`) for people with the explicit `task_management.use_simple_tasks` grant (2 Jan 2027); that screen has its own small menu, not this sidebar. For them the Task Management tile on `/modules` and task notifications open it too (`onSimpleScreen`). `task_management.use_operations_screen` gives the same address the Operations look, and the app opens there (module 11).
- The Task Management tile on `/modules` adds unread private messages to its count for those same people (2 Jan 2027). Nobody else makes that read.
- "For you" panel (`src/app/modules/AttentionPanel.tsx`; #481, #483, focused 2026-10-29): a 280 px column docked to
  the window's RIGHT EDGE holding ONLY what the owner asked for, each as ONE brief card (`.card`: label · age, bold
  brief, optional muted line) with ONE button (Read / Accept / Review), in this order. No notification previews, no
  Orders group.
  1. The newest UNREAD announcement (`latestAnnouncement` = first row of `useMyAnnouncements`, not while previewing),
     linking to `/announcements/[id]`, which is where it is acknowledged; then it leaves the panel.
  2. The viewer's OWN cash, hand to hand until a company cash custodian (Nitish) accepts it, for EVERYONE (owner
     2026-10-29: "both see it till it changes hands"):
     - "Handed to you" (light red ground): open handovers where `handoverRole === 'recipient' && canAccept`, "₹N from
       X · Not accepted yet", Accept -> `HandoverConfirmDialog` (exported from HandoverCard; "Yes, I received ₹X") ->
       `useHandoverActions().accept` (`accept_cash_handover`). On success, unless `viewerIsCustodian` (from
       `finance_unclosed_funds`; their accepting closes the journey), `HandoverModal` opens at once with the accepted
       payments ticked (`initialPaymentIds`): who did you give it to? The modal's open state lives in the PANEL (the
       card leaves the list once accepted) and is drawn even when the panel itself has nothing left to show.
       Custody only: accepting never approves a payment (20270417000000), Finance still verifies.
     - "Waiting for X" (`WaitingCard`): open handovers where the viewer is the giver, "You handed ₹N to X · X has not
       accepted yet", Remind (`remind_cash_handover`, shown while `canRemind`; the server refuses within 4 hours and
       its sentence is shown).
     - "With you" (light red ground): the viewer's held payments in no open handover (`holderId === viewerId &&
       !openHandover`), one card "You hold ₹N", Hand over -> `HandoverModal` (nothing ticked) when any `canHandOver`.
       A custodian's cash is with the company, so it never appears.
  2b. Records waiting on the viewer (owner 2026-10-31; `src/lib/modules/forYouWork.ts`, `src/hooks/queries/useForYouWork.ts`):
     one short read per item, under the reader's own RLS, running only while that item is on for this person. Five
     cards, then "N more" (reads 20 + an exact count). Each button opens the record's existing page; a failed read says so.
     - New payment request: `finance_payment_requests` `pending_approval`, NEWEST first, for `canApprovePayment` AND
       `canViewAllFinance` (`approve` alone gives no read of other people's payments). Own payments are left out
       unless `verify_own_payment`. Review -> `/finance?tab=pending&request=<id>`, which opens the payment. It leaves
       when decided or sent back; a resubmitted payment returns (`updated_at` is in its Clear all key).
       **Only where the viewer can act (owner 2026-11-11, `verifyCardApplies` in `forYouWork.ts`):** the read now takes
       up to 100 pending payments (`FOR_YOU_PAYMENT_SCAN_LIMIT`, then the cards are filtered; the rest are only counted
       as "N more") and keeps a bank (HDFC, no cash chain) payment for every verifier, and a PNB/Paytm/Canara payment
       only once its cash is WITH THE COMPANY (not in `finance_unclosed_funds`) and only for whoever recorded it (if
       they may decide their own) or a company cash custodian. While it is still on its way, item 3 says who it is
       pending from instead. If the cash list is unknown or not "all", cash-route payments are not shown, and the group
       says "could not be loaded". A DISPLAY rule: Finance still lets any approver open and decide any payment, and
       "in the chain" means recorder or custodian only (a past giver is not in it).
     - A PI Operations flagged (owner 2026-11-11, `pi_flagged_by_operations`, ALWAYS ON by default): `my_flagged_pis()`
       (20270611000000) is the one read; the card is urgent-styled, "Respond" opens `/orders/<id>`, where the red banner holds
       Respond and resubmit. Whoever the answer door lets answer sees it (PI creator/submitter with orders.create, or an
       active admin); it leaves when answered, accepted, replaced or cancelled. A database without the function shows nothing.
     - A PI draft to finish (owner 2026-12-08, `pi_draft_unsent`, Optional and ON by default, people with Order
       Management; PR #1208 merged as `aa8a49a3`, live 8 Dec 2026 21:27 IST; no SQL): one card per PI draft the reader MADE and has not submitted
       ("PI draft to finish · 2 days", the client, the reference and the next step; "Open PI draft" opens
       `/orders/drafts/<id>`; urgent-styled from the third day). `unsentDraftsQuery` (`src/lib/orders/unsentDrafts.ts`)
       reads `order_submissions` under the reader's own RLS (`status = 'draft'`, `created_by` = the reader, not
       reserved for deletion, oldest first). The "PI drafts to finish" strip on the Orders dashboard (dossier 01)
       calls the same function, so the two cannot disagree. It leaves when the PI is submitted or deleted. By
       MAKER: a draft somebody else made for a salesperson shows for the maker, not the salesperson.
     - Four more, OFF by default, added from Control Center: Payment sent back to you (own `needs_clarification`),
       PI waiting for approval (`orders.approve_order`), Order change request (admins, because the Order page offers
       the review to an acting admin alone), PI waiting for Operations (own `awaiting` handoff, cancelled Orders dropped).
     - Dispatch plan changed (2026-12-16, `dispatch_plan_changed`, OPTIONAL and on by default, migration 20271027000000): for holders of
       `orders.view_dispatch_plan` (not admins through the role), ONE card while the plan was shared or a shared month changed
       since they last opened /orders/dispatch-plan (`dispatch_plan_for_you`; opening the page is `dispatch_plan_read`, which clears it).
     - Close the month and Upload the pending sheet (2026-12-16, Dispatch plan piece 2, `dispatch_plan_close_month` /
       `dispatch_plan_sheet_old`, OPTIONAL and on by default, migration 20271028000000): the same `dispatch_plan_for_you` read. Planners
       (plan_dispatch or admin) get one card once the open month has ended (IST) until it is closed on Track; view_dispatch_plan grant
       holders get one while the newest sheet is more than 7 days old.
     - Rates to review (Price Brain v2 phase 4, 2026-11-24, `pricing_rates_due`, OPTIONAL by default): for people who teach
       prices (admin, or Pricing view + create), ONE card while a steel rate is 30+ days old, a wood rate 90+, or a rate is
       missing (`src/lib/pricing/rateReview.ts`); Review rates opens `/pricing/woods`, where Still right marks one reviewed.
       "Hide for 30 days" on the card (owner, 2026-12-25) hides it in this browser only (localStorage `boe.forYou.cleared.<userId>.rates`,
       apart from Clear all); no rate is changed or marked reviewed, and another rate falling due brings it back (`isCardHidden`).
     - Sales Incentives (piece 3c-A, 2026-11-29, three items, OPTIONAL by default, module 32): Incentive details needed (`incentive_details_needed`: your orders of this month and last with no details or sent back), Senior help to confirm (`incentive_help_asked`), Incentive notes waiting (`incentive_approvals_waiting`, `approve_incentives`). ONE card per kind, no rupee figure, one read for whichever are on (`GET /api/incentives/waiting`, the engine runs on the server). Access is the module's own grants (`view` or `view_all`), never the administrator role.
     - Hiring interviews (piece 4b, 2026-12-19, `hiring_interviews`, OPTIONAL by default, for everyone, module 33): the rounds the reader sits on in the next 48 h (urgent within the hour) and scorecards they owe after a round (urgent after 24 h), from `my_hiring_interviews` (the database returns only the reader's own rounds; an interviewer needs no Hiring access). Built in `forYouWork.ts` (`hiringInterviewCards`), read in `useForYouWork`.
  3. "Cash not with the company", EVERYBODY ELSE's: `useUnclosedFunds()` (`finance_unclosed_funds`: all for admin /
     custodian / view_all, else the viewer's own), minus the viewer's own held payments and payments whose open
     handover is TO the viewer (item 2). **One card per PAYMENT since 2026-11-11 (owner: "Pending from Dhruv · 3
     days", `src/lib/modules/forYouPending.ts`), oldest first; it was one card per holder, "X holds ₹N".** Label "Pending
     from <name> · age": the receiver of an open handover (age from the handover's `created_at`), else the holder (age
     from `holderSince`), the giver when the receiver marked it not received. Brief "₹N · client"; detail says who
     handed it to whom, or that the holder has not handed it on. NO button: it is somebody else's move. The only
     exception is a company cash custodian (`canReceive`), who gets Review -> `/finance/handovers?holder=` ONLY when
     `financeAllowed` (Finance route). Clear all key = payment + handover id/status (or holder), so a hand-on is new.
     The Control Center item keeps its name "Cash not with the company".
  4. Leave and late arrival (admin): `PendingApprovals.tsx`, filtered to `LAUNCHER_REQUEST_TYPES` (late_arrival,
     half_day, full_day_leave); early departure and time out stay in Attendance.
  - Header "For you" + count + "Clear all": hides every card showing for 24 hours, in this browser per user
    (`src/lib/modules/forYouSnooze.ts`, localStorage `boe.forYou.cleared.<userId>`; a key names the thing AND what it
    says, so a new or changed item shows at once; a timer brings everything back at `until`; an event keeps the panel
    and the strip in step). Nothing is deleted, decided or marked read.
  - Which items show (owner 2026-10-31; `src/lib/modules/forYouCatalogue.ts`, the one list of 19 items, each with its
    words, default and who it applies to). Control Center › For you sets each item Off, Optional or Always on through
    `set_for_you_item_mode` (active admin, database-enforced), stored in `for_you_item_settings`; no row = the default
    in the list, so a new item needs no seed. Each person turns Optional items off in Account Settings
    (`ForYouChoicesCard`, `user_for_you_preferences`, own row only); the sliders button in the panel header links there
    because an empty panel is not drawn. Always on ignores the person's choice. "Cash handed to you" and "PI flagged by Operations" default to Always
    on (owner). THESE SETTINGS ONLY HIDE: they grant nothing and no guard reads them. Until both are known the panel
    shows nothing, so nothing flashes and no read runs for an item that is off. A failed read = the defaults, so the
    launcher never breaks; the two editing screens refuse to save over something they could not read. Control Center
    can only offer items in the list: a new kind of card needs its own read and access rule in code.
  - NOTHING TO SHOW = NO PANEL (`itemCount === 0` and no read error; only an open "Hand over cash" is still drawn): not drawn at all, no "caught up" line, and
    the reserved width goes with it, so the tiles take the whole width.
  - Layout: from 1132 px of window `.attention` is `position: fixed; top/right/bottom: 0; width: 280px`, own
    scroll, sticky head, 150 px bottom room for the app's floating round buttons; `.boe-main-content:has(.attention)`
    gives the page header and body `padding-right: 280px + 24px` (rules in attentionPanel.module.css). Narrower it
    is `flex: 1 1 100%` in `.launcherShell` (modules.module.css, flex-wrap; `.launcher` still the size container,
    `flex: 999 1 640px`), so it wraps BELOW the tiles, and `AttentionStrip` ("N waiting on you" = handovers to accept
    + held cash to hand over + requests; not the viewer's "Waiting for" cards, `@media (max-width: 1131px)`) at the top jumps to `#for-you`. Not drawn while arranging cards.
  - The panel's CSS is its own `attentionPanel.module.css`, keeping the tiles' stylesheet free of anything its tests
    forbid (moduleCardSurface.test.ts). `useAttentionSummary` is shared by panel and strip; queries dedupe by key.
    The HandoverBanner is not on the launcher (Finance pages keep it). Pinned by `attentionPanel.test.ts`,
    `pendingApprovals.test.ts`, `moduleCardSurface.test.ts`, `handover.test.ts`.
- Leave and late-arrival requests (`PendingApprovals.tsx`, helpers `src/lib/attendance/pendingApprovals.ts`): ADMIN
  only (`profile.role === 'admin'`, not while previewing). `usePendingApprovalQueue` reads
  `/api/attendance-requests?scope=queue&status=pending` (key `['attendance-requests','home-pending',userId]`, not even
  asked unless that gate passed), drops the admin's own requests, keeps the launcher types, shows the oldest 5
  (type · "Xh ago" from `submitted_at`, name, `requestSummary`, Review) then "N more requests ->"
  `/attendance/requests`. Decides through `/api/attendance-requests/[id]/decision`; no rule moved.

Dashboard (`/dashboard`, Task Management home): bands "Top 3 Focus", "Needs Your Attention", and an "At a glance" bar (counters +
Tasks Created) docked to the right edge from a 1132 px window, like the Modules "For you" panel (2026-10-29). Primary data is one
React Query entry `['tasks','assigned-to',<effective uid>,'dashboard-active']`. Refresh uses `manualRefreshKey` only
(tab visibility must never refetch it). It warms My Tasks' DATA (`warmMyTasksCaches`, never under View As); it
no longer prefetches the `/tasks/my` or `/notifications` PAGES (2026-11-12, trap 14). Details in module 11.

View As (`src/lib/viewAs.ts`, `src/contexts/ViewAsContext.tsx`, `src/hooks/queries/useDisplaySubject.ts`):
- State in `localStorage['adminViewAs']`. READ identity = display subject (viewed employee); WRITE authority = the real
  actor. The subject's profile + permissions come from `GET /api/view-as/subject?userId=` which decides from the session:
  caller must be an active, non-deleted admin; subject must be active and non-deleted (else 404 "Employee not available for
  preview"); returns profile (`USER_PROFILE_COLUMNS`) + `permissionsByModule` from the same bulk resolver a real login uses.
  `useDisplaySubject` fails closed (null role, empty map) until the server answers.
- "No writes while previewing" is a UI rule per screen plus a server refusal ONLY on the four `/api/notifications` write
  paths (header `x-boe-view-as`, `PREVIEW_WRITE_REFUSED` 403). Other routes act on the admin's own session. The header can
  only remove authority.
- Performance app-open recording while previewing records the admin, not the employee (verified in memory; route comment says so).
- LOGIN AS MEMBER (2026-10-23, separate from the read-only preview above): floating admin-only icon
  (`src/components/layout/LoginAsMemberWidget.tsx`, rules in `src/lib/impersonation.ts`) performs a REAL session swap via
  `/api/impersonation/{members,start,end}` and audits to `admin_impersonation_sessions`. The sidebar Switch User dropdown
  is gone. See CHANGELOG 2026-10-23 for traps (no signOut during swap; stash before verifyOtp; single-use refresh tokens).
  AFTER A SWAP, or after Return to admin, the page is reloaded in place (`stayOnThisPage()`, 2026-11-25, owner request), so the admin sees
  the SAME page as the member; it used to go to `/modules`. A full reload on purpose: it drops the previous session's browser cache. Pinned in `impersonation.test.ts`.
  MOVABLE (2026-11-25, PR #1033 merged as `592bea9f`, live 10:31 IST; owner request: it sat on top of page content): drag the round button, the Acting as pill or the return button anywhere;
  the spot is saved per browser (`boeLoginAsPosition`, px from the right and bottom edges; `clampPosition`, `readPosition`, `writePosition` in
  `impersonation.ts`) and clamped back inside the window on first show, resize and when the row grows. The slim phone tab slides up and down its edge only.
  The open list grows toward the roomier side (`flip` in the widget). A drag does not open the list: pointer capture starts after 6 px and the click that ends
  a drag is swallowed. Lint trap: `react-hooks/set-state-in-effect` is on, so no setState in an effect body (`useSyncExternalStore` for the phone width, a
  ResizeObserver callback for the clamp). Pinned in `impersonation.test.ts`.
  FAST LIST (owner, 2026-12-10: the member list was very slow to appear): the list the admin last loaded is kept for the tab (`boeLoginAsMembers` in
  sessionStorage, tied to that admin id, cleared on sign-out; `readMembersCache`, `writeMembersCache` in `impersonation.ts`) and shown at once, then refreshed by one
  server read per page, started on hover or focus of the button (never on page load, the load-on-click rule) or on opening. `/api/impersonation/members` reads
  the list beside `requireAdmin` (Promise.all) and sends nothing until the check passes; no bearer token = 401 before any read. Search uses one
  lower-cased string per member (`memberSearchText`) and `useDeferredValue`. Pinned in `impersonation.test.ts`.
  ON A PHONE (owner, 2026-11-04, PR #610 squash-merged as d3c61d98, deployed): below 768px the round button is a slim tab (24px) flush with the right edge,
  because it covered search boxes and rows (Confirmed Orders). Position and trigger shape are CSS (`.boe-viewas`,
  `.boe-viewas-trigger` in globals.css), not inline styles, so the phone rule can win. While acting as a member the
  "Acting as" pill and the return button keep their full size on purpose (`.is-acting`). Pinned in `impersonation.test.ts`.
- View As never lends permissions to a screen that resolves the actor (e.g. `useAssetsAccess`), so it cannot test
  non-admin visibility there; that needs a real non-admin login.

Shell & navigation standards (`docs/BOE Master Context/BOE_GLOBAL_NAVIGATION_STANDARD.md`, `BOE_MODULE_LAYOUT_STANDARD.md`):
every module has its own two-column layout: sidebar (module icon+name+Home -> `/modules`; module-only nav; bottom: user
profile, Account Settings, View As switcher for admins, Sign Out last) + content. No cross-module links; desktop and mobile
nav come from one source. Shell components live in `src/components/layout/` (`DashboardLayout` for Task Management,
`BoeOsLayout`, `OrdersLayout`, `FinanceLayout`, `AttendancePayrollLayout`, `ControlCenterLayout`, `MobileBottomNav`,
`NotificationsNavItem`, ...). Known deviation from the standard: `ModuleSwitchButton` (Finance <-> Orders) is a deliberate
cross-module link, shown only if the person can enter the other module (`canAccessManagementModule`).
Task Management's sidebar holds task work only (Dashboard, New Quotation Request when `canCreateQuotations`, My Tasks,
Assigned By Me, Quotation Requests when `canViewQuotations`, Notifications); Performance, Settings and Super Admin were
removed from it.

Hover rail (2026-10-28): on a desktop with a mouse (>= 768 px, `hover: hover`, `pointer: fine`) every module sidebar rests as a 64 px icon rail
and opens to 260 px OVER the page on hover (100 ms intent delay), on keyboard focus, while its account menu (`[aria-haspopup][aria-expanded="true"]`) is open, or when pinned (`localStorage['boe.sidebar.pinned']`).
Motion (2026-10-29): nothing inside changes height between the two states (whole rail `white-space: nowrap`, fixed 38 px rows; captions `boe-rail-ghost` keep their height and fade; sub-lists `boe-rail-tree` show as a guide line with an active tick while closed; search boxes `boe-rail-search` keep box and icon; the notification card `boe-rail-hide` appears only when pinned; no scrollbar on the unpinned rail); only the panel width animates, on `cubic-bezier(0.32, 0.72, 0, 1)` (0.44 s open, 0.32 s close); count badges keep one size and move by transform only (icon corner -> row end).
Checked by measuring every sidebar element closed vs open on all 16 module shells: 0 move. A new sidebar element must keep its height in both states (pick one of the classes above), never `display: none` it on hover.
A shell opts in with `railShellClass` and `useSidebarPinned` from `src/components/layout/RailControls.tsx`; labels carry `boe-rail-label` / `boe-rail-hide` / `boe-rail-ghost` / `boe-nav-count`
(CSS: "HOVER RAIL SIDEBAR" in `globals.css`). Touch, tablets and the phone drawer are unchanged. A new module layout must opt in or keeps the full sidebar.

BOE One identity (`docs/BOE_VISUAL_IDENTITY.md`; values in `:root` of `src/app/globals.css`, mirrored in `src/lib/tokens.ts`):
terracotta `#B9472E` = actions/selection only; charcoal `#303536` text; canvas `#F7F5F1`; input border `#8C8379`
(corrected from `#B9B2A9` for WCAG 1.4.11); error `#B42332`; status pairs (pending/working/waiting/blocked/completed) never
recoloured to brand. Fonts Manrope (headings) + Inter (body), self-hosted woff2 via `next/font/local` in `src/app/fonts`
(no Google fetch; Syne was removed after a build-time fetch failure); latin-ext files carry the rupee sign and load by
`unicode-range`. Geometry: controls 8 px, panels 12 px, badges 6 px; focus ring 2 px terracotta `!important`. Visible app
name is "BOE One" (`metadata.title`); every module sidebar header reads "BOE One" and the signed-out frame (`AuthShell`) shows a text wordmark "BOE One" in brand colours instead of the logo image; logo files in `public/branding/` (`boe-one-logo-full.png`, `boe-one-logo-horizontal.png`,
`boe-icon.png`, `favicon.png`). No dark mode. PDFs/print layouts/Excel exports deliberately keep their own colours
(PR #314 matched only the PDF accent red). `.boe-badge-urgent` was once referenced but undefined - now defined next to
`.boe-badge-blocked`.

## 7. Key components & lib files

- Auth: `src/app/login|forgot-password|reset-password/page.tsx`, `src/components/auth/AuthShell.tsx`,
  `src/lib/auth/recoveryLink.ts`, `src/lib/safeReturnPath.ts`.
- Clients: `src/lib/supabase/{client,server,admin}.ts`, `src/lib/users/safeColumns.ts`.
- Shell: `src/components/layout/{ModuleGuard,DashboardLayout,BoeOsLayout,Providers,ModuleSwitchButton,MobileBottomNav,
  NotificationsNavItem,AdminViewModeControls,BoeBrandIcon,PageShell,ModuleRouteFallback}.tsx`, `src/contexts/{ViewAsContext,RefreshContext}.tsx`.
- Permission context: `src/hooks/queries/{usePermissionContext,useDisplaySubject,useProfile}.ts`.
- Launcher: `src/app/modules/page.tsx`, `modules.module.css`, `src/lib/modules/moduleOrder.ts`, `src/hooks/queries/useModuleOrder.ts`.
- Loading lines and the daily splash: `src/lib/dailySplash/{items,splash,headlines}.ts`, `src/components/ui/BoeOneLoader.tsx`, `src/components/DailyQuoteLoader.tsx`, `src/app/api/daily-headlines/route.ts`.
- View As: `src/lib/viewAs.ts`, `src/app/api/view-as/subject/route.ts`, `src/app/super-admin/view-user/[userId]/page.tsx`.
- Navigation helpers: `src/lib/navigation/{appHistory,backTarget,leaveGuard,moduleNav,recordReturn,urlMirror}.ts`, `src/lib/listState.ts`, `src/hooks/useListUrlState.ts`.
- The one Back button: `src/components/layout/PageBackButton.tsx` (rendered by every `*Layout.tsx` header and by the four standalone pages named in section 8), `.boe-back-btn` in `globals.css`.
- Slow-move loader and first-load bar (2026-11-28): `src/components/layout/{NavWaitRouter,FirstLoadBar}.tsx`, `FirstLoadBar.module.css`, `src/lib/navigation/navWait.ts`, mounted in `Providers.tsx`.
- Chosen-file preview (2026-12-16): `src/components/ui/ChosenFilePreview.tsx` (`ChosenFileThumb`, `ViewLargeButton`, `chosenFileViewOpen`), see the section at the end.
- Error boundaries: `src/app/error.tsx`, `src/app/global-error.tsx` (PR #234: Try again / Reload / Go to Modules).

## 8. Decisions made & why

- Roles carry no module access; access is per-person (module 09). A manager is not special.
- Fail closed everywhere a permission answer is unresolved (guard shows loading, never content).
- The permission resolution lives in a hook, not the root provider: hoisting it was measured and reverted (+4 KB on every
  route, requests on pages that do not need them).
- Cards from the engine first, personal order second; a preference table grants nothing.
- Region moved to hnd1 to sit beside the database; functions are not edge.
- Rebrand left generated documents (PI/quotation PDFs, QR export, approval slip) untouched on purpose.
- No dark mode.
- **One Back button on every page (2026-11-24, owner: "there should always be an option to go back"; placement A, "beside the title", chosen from five previews; PR #1016, no SQL).** `PageBackButton` (44 px, terracotta tint, arrow icon; its tooltip names the place when it is known, "Back" when not) is drawn by each of the 21 shared headers (the `*Layout.tsx` files and `ComingSoonModule`) just before `.boe-page-title-group`, and by four standalone pages that have no module header (announcement, cash handover, quick-start guide, sample dispatch). Where it goes is decided in one place, `src/lib/navigation/backTarget.ts`: if this document pushed an entry of its own (`appHistory.hasInAppHistory`) it pops (`router.back()`), so the list returns with its filters and scroll; otherwise it goes to the validated `returnTo`, else one level up (`parentPathFor`: the last segment dropped, a module home goes to `/modules`, `PARENT_OVERRIDES` for folders that are not pages). `/modules` shows no button. Pages must not draw a Back of their own: about 25 per-page Back links, `RecordBackLink` and Task Detail's `taskBackTarget` were removed in the same change. Kept on purpose: step buttons inside forms and pop-ups ("Back to the results"), buttons in a not-found or refused state, "Back to sign in".

## 9. Known traps / gotchas / unfixed defects

- **Claude: never force a tool (2026-11-15).** Claude Sonnet 5.5 and Opus 5.5 answer `tool_choice: { type: 'tool' | 'any' }` with a 400 (Haiku 5.5 still accepts it). To get JSON back use structured output: `output_config: { format: jsonFormat(schema) }` and `answerJson(answer)` from `src/lib/ai/structuredOutput.ts`; `structuredOutput.test.ts` fails on a forced tool anywhere in `src`. A schema with many optional fields can be refused as "Schema is too complex" after minutes of compiling: make every field required, an empty value meaning "not there". An unforced tool (`tools` without `tool_choice`, as the exhibition, vendor and dispatch-paper scans do) is allowed but does not guarantee a call.

1. `src/lib/permissions/moduleParentGate.test.ts` is a SOURCE-CONTRACT test: it pins `ModuleGuard.tsx` and
   `modules/page.tsx` wiring (three-hop path `ModuleGuard / launcher -> usePermissionContext -> getEffectivePermissionsForUser`)
   and `employee_records -> src/app/admin/members/layout.tsx`. Any edit there breaks it by design - that is why
   `/admin/members` still has a layout with a ModuleGuard though the page only redirects.
2. About 9 test files literal-string-pin `src/app/modules/page.tsx`; change it and read them first.
3. `router.prefetch(` matches the naive `/fetch\(/g`; use `/(?<!pre)fetch\(/g` in source-count tests.
4. supabase-js returns `{data:null, error}` and does not throw: always `if (error) throw error` inside a `queryFn`, or an
   empty result is cached for the whole stale window.
5. An inline `style` beats any media query; mobile overrides need CSS-module classes.
6. No middleware: do not assume an unauthenticated request is bounced before a page renders.
7. Deactivating or soft-deleting a user does NOT end their Supabase session (see section 4).
8. **Back is a button, not a link, so a page with unsaved edits must guard it.** `askBeforeLeaving` (the quotation builder, the PI editor) matches `.boe-back-btn` as well as `a[href]`; a new page that registers its own guard must do the same or Back discards the edits silently. The browser's own Back is still not covered.
9. **A new route whose parent folder is not a page needs a `PARENT_OVERRIDES` line** in `backTarget.ts`; `backTarget.test.ts` walks every `page.tsx` and fails otherwise. A new page with no module header must render `<PageBackButton />` itself.
10. `hasInAppHistory()` stays true after Back has returned to the page the app opened on (`history.length` does not shrink), so one more press can leave the app or do nothing. Accepted, as it was for Task Detail.
11. **Not changed on purpose (still carry their own link):** the showroom QR flow (`/showroom/*`), the client's shared quotation link (`/q/*`), the sign-in pages, the quotation print page ("Back to the quotation"), the Pricing Training case arrow, Showroom Admin product edit (own return rule and unsaved dialog), the Meetings guide's end-of-page buttons. The old classes of the removed links (`.order-back`, `.opp-back`, `.pi-edit-back`, `.boe-announce-back`) are still in the stylesheets, unused. Task Detail with nothing behind it and no `returnTo` now goes to My Tasks (a quotation task used to go to Quotation Requests); every in-app entry point sets `returnTo`.
8. `/api/reset-password` min 6 chars vs UI 8; `/api/update-employee` and `/api/create-employee` have different role
   allow-lists (`update-employee` = admin only at this commit; `create-employee` = admin or manager).
9. `/api/performance` (module 13) and some role-based leftovers (`/manager`, `/tasks/all`, `/api/task-detail`) predate the
   permission engine.
10. A route added under `src/app` leaves a stale `.next/dev/types/validator.ts`; delete `.next/dev/types` before `tsc`/`next build`.
    Folders starting with `_` are not routes. Any page that calls `useSearchParams` needs a `<Suspense>` boundary or `next build` fails.
11. JSX whitespace in Next 16.2.6: write `{' '}` after an inline element before an entity. A heredoc eats backslashes in
    generated regex source (memory); the rebrand also had ES2017 regex-flag issues that only fail `next build`.
12. The local `supabase/config.toml` is gitignored and may ship `[db.migrations] enabled=false`, which makes
    `supabase db push --linked` silently report "up to date" (unverified, from memory).
13. `vercel link` pulls `.env.local` (production credentials). Never give test suites `.env.local`: the only configured
    project is production and live-DB suites write fixtures.
14. **NO PAGE IS LOADED IN ADVANCE (owner decision 2026-11-12, "Yes, load on click").** A page loads when it is clicked. Every link is `AppLink` (`src/components/ui/AppLink.tsx`: `next/link` with `prefetch={false}` forced after the caller's props), imported as `import { AppLink as Link } from '@/components/ui/AppLink'`; nothing else may import `next/link`, and nothing calls `router.prefetch`. WHY: a prefetched page brings its stylesheet, which the current page never applies; Chrome logs "preloaded but not used" and keeps re-reporting every still-unused file as the person moves around a long-open tab, so 2-3 files became 40-170 warnings on every page. Narrowing WHEN pages loaded (#649 Modules cards on a 250 ms rest, #651 shell Home button and task lists, #656 Orders/Finance switch, #658 side menus, #659 rail Home link) cut it down but could not end it: any rest without a click left one more file. COST, accepted by the owner: the first click to a page waits for it (its `loading.tsx` skeleton shows) instead of being ready. React Query DATA warm-ups (`prefetchQuery`, e.g. the Dashboard's `warmMyTasksCaches`) are not page loads, bring no stylesheet, and stay. Guard: `src/lib/navigation/noBackgroundPrefetch.test.ts`, tightened 2026-11-12 after a full console sweep found 0 BOE errors. It fails on `next/link` in any spelling (single or double quotes, `import()`, `require()`) outside AppLink; any `next/form`, which also loads its target page early; `router.prefetch`, including `?.(`; and any hand-written `rel="preload|prefetch|modulepreload"` or React `preload()`/`preinit()`. The two fonts are preloaded by next/font in `src/app/layout.tsx` and are used on every page.
15. **THE BOE ONE LOADER (owner ask 2026-11-14: a full-screen loading screen when a page takes long; PR #770, merged as `3dd0cc93`).** `LoadingScreen` (`src/components/ui/atoms.tsx`, about 190 call sites) is `BoeOneLoader` (`src/components/ui/BoeOneLoader.tsx`): the brand logo path (unchanged, pinned against `public/brand/svg/boe-one-symbol-charcoal.svg`) is drawn as an outline, floods to terracotta, takes one sweep of light, lets go and repeats (3.6 s). It covers the whole screen (`position: fixed`, z-index 10000, above the modals) and is TRANSPARENT for its first 0.8 s by a CSS animation delay, with no script, so a quick page never flashes it and it works in the server-rendered HTML before any script runs; from 1 s after it shows, a creative one-liner under the logo lifts the mood (`CHEER_LINES` in `BoeOneLoader.tsx`: 8 lines, one every 4.5 s, a 36 s cycle in pure CSS, fixed order so server and browser agree, `aria-hidden`; the owner asked for these INSTEAD of a "taking longer than usual" notice, so the loader never talks about the connection; keep each line to 60 characters or fewer, two lines of room, and add or remove a line only together with the cycle length and the 12.5% step in `globals.css`, which `BoeOneLoader.test.tsx` pins). `cheer={false}` for a screen that is not a wait (Task not found). Reduced motion shows the finished logo and the first line, still. A SECOND copy sits hidden in the root layout (`.boe-nav-loader`): `AppLink` holds a render-nothing `NavPendingProbe` (`useLinkStatus`) that marks `<html data-boe-nav-pending>` through `src/lib/navigation/navWait.ts` while a clicked link to a DIFFERENT PAGE waits (query- or hash-only links do not count), and CSS shows it after 1.2 s; it lets clicks through (`pointer-events: none`). This answers the cost accepted in trap 14: a slow click is no longer silent. NOT covered: a page opened by code (`router.push` after a save), and a first request whose HTML never arrives (the browser's own blank page). TRAPS: the old `.boe-loading` and `.boe-loading-spinner` rules stay (the payroll `SavingOverlay` and the task-load error box use them); the loader's SVG ids come from `useId` because two loaders can be on the page; `AppLink` is now a client component, and the guard pins `<Link {...props} prefetch={false}>` rather than the old one-line return; the `manifest.json` `ERR_TIMED_OUT` that prompted this was NOT BOE: from outside it answered in 0.13-0.40 s, and the same day the owner's PC was found overloaded (see trap 16).
    **The loader's lines come from a library (2026-11-17, PR #882, merged 17 Nov 2026 18:18 IST as `0a7be599`, live 18:20 IST, no SQL; owner ask: "the loading screen shows the same set of texts in a loop").** The 8 `CHEER_LINES` are now only the FALLBACK: the server HTML, the first browser render and a browser without JavaScript show them (fixed order, so hydration agrees; keep each at 60 characters or fewer). Right after mount `BoeOneLoader` (now `'use client'`) swaps them for `drawLoaderLines()` from `src/lib/dailySplash/splash.ts`: 8 DIFFERENT lines from 304 (`items.ts`: Fun fact, Did you know?, Work hack, One-liner, Jingle, Motivation, plus In the news when a headline is stored), never the same kind twice in a row, nothing remembered between showings. Each drawn line has a small label (`.boe-loader-kind`) and a headline its publisher (`.boe-loader-by`). The 8 slots, 4.5 s each and the 36 s cycle are UNCHANGED, so the cycle test still holds; the box is `min(44ch, 90vw)` x `6.4em` (was 36ch x 3.1em) for a label and three lines, and a drawn line may be up to 110 characters. The hidden copy in the root layout (`className === 'boe-nav-loader'`) redraws each time `data-boe-nav-pending` is set, through a MutationObserver. TRAPS: the library (`splash.ts` + `items.ts`, about 13 KB gzipped) is loaded by a DYNAMIC import inside the effect, never statically, because this component is in the root layout and a static import would weigh on every page (`BoeOneLoader.test.tsx` pins that only `kinds.ts` is imported statically); the hidden nav copy loads it only when a slow click reveals it; the state update happens in the import's callback, which also keeps the lint rule `react-hooks/set-state-in-effect` quiet; add a line to `items.ts` at the END of its list and never above 110 characters (the library test fails otherwise); a `LoadingScreen` with `cheer={false}` draws nothing.
16. **PAGE-SPEED PROGRAMME (owner ask 2026-11-14: pages take 4-6 s, want under 1 s; front end and features must stay intact).** FIRST: most of that was the owner's PC (CPU 100%, paging about 4,800 pages a second, 0.3 GB RAM free, C: down to 0.10 GB free, other sessions' tsc/eslint, Windows Update); from that PC with curl the app is fast (HTML 0.15-0.5 s from the Mumbai edge, database gateway 0.05-0.08 s warm). Measure on a healthy machine and run ONE heavy check at a time before blaming code. THE TOOL: `node scripts/audit-page-load.mjs` writes `PAGE_LOAD_AUDIT.generated.md` (every page: how it is served, data calls, reads with no limit, fetch-all loops, polling); it reads source only, so a number is a pointer to look. PART 1 (DONE, PR #775 merged as `39fadbcf`, deployed 19:07 IST, verified live: `x-vercel-cache: HIT`, 0.23-0.28 s on repeat, first open of a new address 0.8-1.6 s): every record page is PREPARED ONCE AND CACHED: a `[param]` folder needs a server `layout.tsx` that exports an empty `generateStaticParams` and passes its children through (copy `src/app/tasks/[id]/layout.tsx`); a NESTED dynamic segment needs its own (Next reports it as dynamic otherwise); the page must be a client component or a thin wrapper, and nothing under it may read cookies, headers or the session on the server; `src/lib/performance/recordPagesCached.test.ts` fails for a new `[param]` page without the layout (short exception list in the test) and checks `/brand/*` and `/manifest.json` are sent with a day of max-age. Benefit: an address opened before is served from the edge (about 0.27 s) instead of a Tokyo function (about 0.46 s, plus the odd cold start); a first open of a new address is unchanged. PART 3 (`fetchAllRows` loading pages in parallel) was DROPPED, MEASURED: the busiest person's long reads return 46-728 rows, so each is one request (bank lines, 1,079 rows, need two); revisit only past about 3,000 rows read at once. PART 5 (DONE, PR #782 merged as `4c215ba9`, deployed 20:56 IST, verified live: `/orders/drafts` 8 -> 5 requests, every other module page one fewer): the Login-as-member widget no longer reads `users.role` (one request fewer in the first step of every page), the permission context joins a profile read already running, and PI Drafts, the PI draft and the Confirmed Order read their profile and permissions through `callerProfile` / `callerModulePermissions` (the guard's answer under 30 s old, else the database). THE MODEL: a database call is about 230-270 ms, of which the network to Tokyo is only 45-65 ms; a request waiting beside n-1 others finishes at about 230 + 70 x (n-1) ms, so FEWER CONCURRENT REQUESTS in a step is the lever, and a compute upgrade (the database is Micro-sized, 60 connections; owner decision, costs money) is the other; moving to Mumbai would save only about 50 ms per step. PART 6 (DONE, PR #785 merged as `e4ba4410`, deployed 21:39 IST, verified live: 4 calls -> `/api/day-close/launcher`, 2 `users` reads -> 1; the cold launcher also fires THREE `/api/notifications` calls, one per badge category, a follow-up): the Modules launcher's four Day Close / Scoreboard calls (`/api/day-close/prompt`, `/api/scoreboard/me`, `/vote`, `/star-seller`; paused in production, `day_close_settings.team_live` false, so each answered "nothing" after its own caller check and settings read) now travel as ONE request, `GET /api/day-close/launcher?parts=...` (`src/lib/dayClose/launcherBatch.ts`, the browser side `src/components/dayClose/batchedGet.ts`: callers within 10 ms share a request, one caller goes to its own route, ANY failure falls back to the four routes, which stay), and the launcher's attendance rule and the account menu's designation line share ONE read of the signed-in row (`useOwnRowExtras`: payroll_active, is_deleted, position, designation_level; a separate cache entry because the shared permission profile must never carry designation_level). PART 7 (DONE, PR #789 merged as `1e80e23c`, deployed 22:46 IST, verified live: a cold launcher makes one `/api/notifications/counts` request instead of four, 18 requests and 5 function calls against 22 and 8): a COLD launcher's four badge counts (Task, Finance, Orders through `useUnreadCountState`, Sample Tracking through the launcher's own effect) travel as ONE request, `GET /api/notifications/counts?parts=...` (`src/lib/notifications/countBatch.ts`: it calls the UNCHANGED `GET` handlers of `/api/notifications` and `/api/samples/notifications` with the caller's cookies and each caller's own query string; the browser side `src/lib/notifications/batchedCounts.ts` batches only those two count routes within 10 ms, groups by preview subject, fetches a lone count at its own URL, and falls back to the two routes on ANY failure). PART 8 (DONE, PR #796 merged as `27deb4f7`, deployed 09:50 IST, verified live: administrator cold launcher 3 server calls; machine + queue form a second batch because they start after the profile): the launcher's punch strip and, for an administrator, the machine's health and the pending requests are three more parts (`punch`, `machine`, `queue`) of `/api/day-close/launcher`, each its route's unchanged `GET` handler run with the caller's headers; `batchedGet` knows their exact addresses (only the pending queue). PART 9 (DONE, PR #801 merged as `90c60493`, deployed 11:13 IST, verified live): eight more Orders pages use `callerProfile` / `callerModulePermissions`; Upload PI stays untouched on purpose (byte-for-byte guard). PART 12 (PR pending, branch `perf/persisted-cache-a`): PERSISTED CACHE phase A. A saved copy (core dehydrate/hydrate, localStorage `boe-qcache:v1`) of an allowlisted set of query families (launcher, profile, own open task list), per person, 12 hours, wiped on sign-out / another person, kill switch `boe-qcache-off`; display only: `usePermissionContext.ready` refuses a copy older than the page session (guards unchanged), `displayReady` lets the launcher paint. PHASE C (branch `perf/persisted-cache-c`): ONLY PI Drafts (`['orders', 'pi-drafts-list']`, held with `skipToken`); the saver now MERGES with the earlier copy so a list the memory cache forgot (5 min) is not lost; All Orders and the dashboard are not converted. PHASE B (branch `perf/persisted-cache-b`): Sales leads list (no search), people, board, My Day and the quotations list are saved too, listed by hand in `isSalesOrQuotationKey` (their keys carry no person id; the copy names one owner and the cache clears on identity change); held chats, lead detail, phone check, team figures and the quotation access answer are not. Owner chose all four areas (launcher/profile, tasks, Orders + PI lists, Sales); phase C (Orders lists, to be converted from effects to React Query) not built; Finance, Payroll, Attendance and salary are never saved. PART 11 (DONE, PR #807 merged as `bb407054`, deployed 13:49 IST, migration 20270719000000 APPLIED 15 Nov, verified live): the Payment Requests page counts its four tab badges with `finance_payment_request_tab_counts` (SECURITY INVOKER, same rules as `paymentRequestsQuery.ts`) when no search is typed, falling back to the four requests on any failure. PART 10 (DONE, PR #803 merged as `5c6f2118`, deployed 12:07 IST, verified live): the Attendance guard reads the shared profile through `callerProfile` and its 13 pages reuse it. STILL OPEN: its For you reads (cash journeys, flagged and returned PIs, payment requests, two settings tables) and `my_announcements`; the Finance counters make six `finance_payment_requests` reads. REMAINING PARTS: 4 the biggest pages (`/orders/[id]`, `/orders/drafts/[id]`, `/finance`) read what is below the fold after first paint; 2 a persisted query cache (instant repeat views, as Notion and Linear do) and 7 a compute upgrade or a Mumbai database need the owner's decision (what may be stored on a device; cost and risk; Mumbai saves little); 6 bundle and CSS need a measured build analysis first. What the big apps publish (Notion: a browser SQLite cache raced against the network, about 20% faster navigation; Linear: a local replica in IndexedDB so navigation does not wait on the network; Monday: years of board-load caching and query work, CDN and code splitting): the shell already seeds the unread badge from storage, the same idea.
    **Saved copy, one more list (16 Dec 2026, no SQL):** the ClickUp orders list (`['orders','clickup-list']`, Administrators only) is allowlisted in `persistedCache.ts` beside the PI Drafts list, under the same owner decision (Orders lists may be kept). One order is never saved.
    **For you bundle, two more parts (2026-12-21, branch `perf/for-you-bundle-two-more`, migration `20271047000000` NOT APPLIED until the owner says so, no table change):** `for_you_bundle` also answers `hiring_interviews` (`my_hiring_interviews()`) and `dispatch_plan` (`dispatch_plan_for_you()`); `useForYouWork` reads both through `bundledRead`. RE-CHECKED the same day and deliberately left alone: the SECOND `for_you_bundle` call on a cold launcher (returned/flagged PIs and these two) waits for the settings answer, because `wanted()`/`on()` decide which items run, so one call would fetch items an admin switched off; and the Attendance & Payroll badge count starts after the visible-modules read, not the permissions read, so it misses the 10 ms count window (widening the window would delay every badge). Do not re-propose either without a new reason.
    **For you in one call (2026-11-17, PR #875, merged 17 Nov 2026 16:31 IST as `a644cf19`, live 16:33 IST, migration `20270730000000` adds `for_you_bundle`, APPLIED 17 Nov 2026 ~16:15 IST, no table change):** the Modules For you column's settings, choices, open handovers, cash on its way, returned and flagged PIs travel as one `for_you_bundle` call (SECURITY INVOKER: each read as the caller) via `src/lib/modules/forYouBundle.ts` (10 ms window; alone, missing, failing or left out = the old read). Cold launcher: everyone up to 4 requests to 1, Orders users up to 6 to 2 (counted from the code: a read another screen already made is not asked again) (returned/flagged wait for the settings, so they are a second call). Rehearsed on production in a rolled-back transaction: every part equals the person's own read. TRAP: a new For you read that should join must be added to BOTH the function and `BUNDLE_PARTS` (the test checks they match).
    **No double ask (2026-11-17, PR #891, merged 17 Nov 2026 21:51 IST as `c5fe668a`, live 21:52 IST, no SQL; live: permissions and profile asked once):** the invalidation on restore uses `cancelRefetch: false`; the default cancelled reads already on their way and sent them again (permissions and profile asked twice on every page). TRAP: never invalidate restored entries with the default cancelRefetch.
    **Third try 17 Nov 2026 (PR #889, merged 17 Nov 2026 21:10 IST as `6aa09ddd`, live 21:12 IST, no SQL; live: 27 module pages twice, none stuck; launcher 0.42 s vs 0.65 s):** the Quotations freeze was a put-back permission answer counting as fresh for 30 s, so ModuleGuard's "fetched in this visit" never came; `restorePersistedCache` now invalidates what it put back, with #886's Set tag, `survivesSaving()`, version 2 and the sign-in change. TRAP: a put-back result must be invalidated, never trusted as fresh by its timestamp; `persistedCache.test.ts` pins it with a QueryObserver.
    **#886 REVERTED 17 Nov 2026 (it froze Quotations: full-page Loading, no request, with a restored copy; cause not found; PR #887, merged 17 Nov 2026 19:38 IST as `d463a576`, live 19:41 IST; Quotations and My Tasks checked live 19:43 IST: both load). Before a retry: find the Quotations wait, and check EVERY module page live, not only the restored screens.**
    **Retried 17 Nov 2026 (branch `fix/saved-copy-sets`, no SQL):** Set tagged like Map, `survivesSaving()` skips results JSON cannot bring back, `PERSIST_VERSION` 2 (the v1 copy is deleted, never read), and #880's sign-in change again. TRAP: anything a saved family returns must survive JSON (or be tagged); `persistedCache.test.ts` pins the pinned-ids Set.
    **REVERTED 17 Nov 2026 (it crashed My Tasks: a Set in a task list came back from the saved JSON as a plain object; PR #883, merged 17 Nov 2026 18:27 IST as `08012448`, live 18:30 IST; My Tasks checked live 18:31 IST: loads, no crash). Before trying again: tag Set like Map, bump PERSIST_VERSION, round-trip test every restored family, live check of every restored screen.** **Saved copy put back after sign-in (2026-11-17, PR #880, merged 17 Nov 2026 17:36 IST as `2cd29029`, live 17:38 IST, no SQL; live: no freeze in 40 loads, PI Drafts rows 0.53 s vs 0.88 s, launcher 0.30 s vs 0.76 s):** `AuthIdentityBoundary` restores the saved copy ONLY from the getSession() seed, after auth-js has initialised; its first SIGNED_IN only adopts the identity. TRAP (twice bitten): never attach with a restore, hydrate, or call back into Supabase inside `onAuthStateChange` (auth-js awaits it during initialise; #855 hung the app), and never attach there without a restore before the seed (the seed's attach is then a no-op: 16 Nov, no gain). `persistedCache.test.ts` pins both.
17. **EVERY MOVE TO ANOTHER PAGE SHOWS THE LOADER, AND A SLOW FIRST READ SHOWS A THIN BAR (owner ask 2026-11-28: "till we are not able to reduce the speed beyond a certain point then at least it should show the loading screen on all instances"; PR #1047, merged as `ec4bd550` 2026-11-28 17:11 IST, live 17:13 IST, checked live; no SQL).** Found by reading the code and probing about 130 pages live (`docs/app-context/PAGE_EMPTY_STATE_PROBE.md`): pages already hold a loader or skeleton for their first read and none was found drawing an empty state before its data (every probe hit was static copy or an answer already loaded). Three things WERE silent: (1) a move made by code, `router.push` / `router.replace`, the global Back button, a table row, a save that sends you on (195 files), because only `AppLink` told the loader; (2) the browser's own Back and Forward; (3) data arriving late on a page that is already drawn (the Modules For you column, an Order's side panels). `NavWaitRouter` (`src/components/layout/NavWaitRouter.tsx`, outermost in `Providers`) hands every descendant a router whose push and replace mark `<html>` when the move leaves the page, and a `popstate` listener does the same for Back and Forward; the CSS then shows the BOE One loader after its own 1.2 s pause, so a quick move never flashes it; the wait ends when the pathname changes, or after 15 s. `FirstLoadBar` (`FirstLoadBar.tsx` + `FirstLoadBar.module.css`, inside the QueryClientProvider) draws a 3 px terracotta bar across the top after 0.5 s while any React Query read that has NO data yet is fetching; a refresh of data already on screen, a poll and a switched-off query never count. TRAPS: Next's `useRouter()` reads `AppRouterContext` from `next/dist/shared/lib/app-router-context.shared-runtime`, an internal path; if a Next upgrade moves it, `NavWaitRouter.dom.test.tsx` fails (nothing breaks for a person: the move is simply silent again). The provider must stay OUTSIDE everything that calls `useRouter`. A move to the same path (a filter, a tab) never marks. A move to a path that redirects back to the page it started on keeps the loader up until the 15 s give-up. Tile badges on Modules stay silent until known (owner 2026-11-23) and the For you column is six independent reads, so neither got a placeholder: the bar covers them. The probe is the re-runnable check for "empty state before data"; it is a console script, not a test.
18. **THE LAUNCHER'S READS START FROM THE SAVED PERMISSION COPY (2026-11-28, page speed; owner: "Build it").** On a revisit the cards are drawn from the copy of the person's permissions saved at the last visit (`permsDisplayReady`); the unread counts, the For you reads, the Sample Tracking and quotation counts and the exhibitions read now START with them (`readsMayStart` in `src/app/modules/page.tsx`; `useForYouAccess` reads `displayReady`), instead of waiting about half a second for `permsReady`, an answer fetched in this visit. WHY: the Vercel logs showed the server was not slow (the notification list call 1.2 s on the server against 3.75 s in the owner's DevTools; `/api/notifications` average 261 ms, 95th percentile 335 ms, cold starts 5.6%), and a timing probe showed the waiting was the round trip, with a second wave held behind that permissions answer. RULES: a saved copy is still never trusted to DECIDE: `permsReady` still guards the sign-in redirect and the quick-add and customer-review cards, every route and RLS still decide what a read returns, and a module the fresh answer takes away stops with its card (a stale copy can show a failed-read line for a moment). While previewing somebody else `displayReady` equals `ready`, so nothing starts from a copy there. A first visit has no copy and is unchanged. Pinned by `src/app/modules/readsStartFromSavedCopy.test.ts`. NOT DONE ON PURPOSE: the two pricing reads (people who teach prices only, off the critical path) and the server routes. The expected gain is about 0.5 s today and less after the Mumbai database move; re-run the timing probe afterwards (the notes of 28 Nov: a hidden same-origin iframe of /modules, list each fetch's start and end). LIVE CHECK 2026-11-29 (admin, read-only): the counts, exhibitions and quotation reads now start in the first wave; the For you reads begin only when the launcher stops loading (the app-modules read and the saved card order answered, the page's `loading` gate), about 245-384 ms after the first request instead of 520-540 ms, and that gate is now their limit. Not checked: an ordinary employee, a first visit with no saved copy, a phone.

## 10. Tests that guard it

- **Styles, every screen (2026-10-31):** `src/app/stylesDefined.test.ts` fails when a className names a class with no rule, or a `styles.x` its module does not define; `NO_RULE_NEEDED` holds the reasoned exceptions and fails when one goes stale. `ui` and `cc` hand stylesheets on under other names: a new one like them goes in `HANDED_ON`. It cannot see a run-time name, or a rule gone while the name survives in another rule, as `.od-pair` did (pinned in `orderDashboardSummary.test.ts`). `.boe-spin` in `globals.css` is the busy icon.

- **One Back button (2026-11-24):** `src/lib/navigation/backTarget.test.ts` (the rules, `returnTo` refusals, and a walk of every `page.tsx` that proves each parent is a real page), `src/lib/navigation/leaveGuard.dom.test.ts` (Back asks when there are unsaved edits); `ordersFinanceUsability`, `uiConsistencyPass`, `orderDetailArchitecture`, `piDetail.render`, `amountMask`, `paymentPlanOutputs` and `controlCenterNav` now assert that a page draws no Back of its own.
- **For you in one call (2026-11-17):** `src/lib/modules/forYouBundle.test.ts` (the browser batcher and the migration's parts, grants and invoker rule).
- **Page speed part 7 (2026-11-14):** `src/lib/notifications/batchedCounts.test.ts` (the browser batcher), `src/lib/notifications/countBatch.test.ts` (the server batch and the wiring).
- **Page speed part 6 (2026-11-14):** `src/components/dayClose/batchedGet.test.ts` (the browser batcher), `src/lib/dayClose/launcherBatch.test.ts` (the server batch and the wiring), `src/hooks/queries/useOwnRowExtras.test.ts` (the shared own-row read).
- **Page speed part 5 (2026-11-14):** `src/hooks/queries/sharedReads.test.ts` (the shared profile and permission reads), `src/lib/orders/orderStartupShape.test.ts` (query counts per Orders page).
- **Page speed (2026-11-14):** `src/lib/performance/recordPagesCached.test.ts` (every dynamic page is prepared and cached; the brand and manifest Cache-Control rules), beside `src/lib/orders/recordPagesCached.test.ts` (the two order pages).
- **Loader lines and daily splash (2026-11-17):** `src/lib/dailySplash/dailySplash.test.ts` (the library, the no-repeat draw, `drawLoaderLines`, storage failures, headline storage), `src/lib/dailySplash/headlines.test.ts` (RSS parsing, the keyword filter, the route), `src/components/ui/BoeOneLoader.dom.test.tsx` (the real loader in a simulated browser: fallback first, then a draw, a headline, the slow-click copy), `src/components/dailyQuoteLoader.render.test.tsx`; `BoeOneLoader.test.tsx` gained the fallback and box pins.
- **Every move shows the loader, first-load bar (2026-11-28):** `src/components/layout/NavWaitRouter.dom.test.tsx` (push and replace to another page mark `<html>`, a filter does not, the mark ends when the page arrives or after the give-up, popstate Back/Forward, the router is one stable object), `FirstLoadBar.dom.test.tsx` (slow first read shows the bar after the pause, a quick answer never flashes it, a refresh of data on screen and a switched-off read do not count).
- **Loader (2026-11-14):** `src/components/ui/BoeOneLoader.test.tsx` (the logo path is the brand path, the delay before it shows, the hidden click-wait copy, reduced motion, the old spinner rules kept) and `src/lib/navigation/navWait.test.ts` (which clicks count; the counter against a real DOM).

Run one file: `npx tsx --test <file>`; whole suite: `npm test` (`tsx --test "src/**/*.test.ts" "src/**/*.test.tsx" "scripts/**/*.test.mjs"`).
At #327 a clean `main` has 0 failures without a database (live-DB suites SKIP; `REQUIRE_LIVE_DB_TESTS=1` turns the skip
into a failure). Never run two suites at once against the same linked project (shared fixtures).
Relevant: `src/lib/auth/recoveryLink.test.ts`, `src/lib/safeReturnPath.test.ts`, `src/lib/supabase/adminClient.test.ts`,
`src/lib/viewAs.test.ts`, `src/lib/modules/moduleOrder.test.ts`, `moduleOrderStorage.test.ts`,
`src/lib/modules/forYouCatalogue.test.ts`, `forYouWork.test.ts`, `src/lib/orders/unsentDrafts.test.tsx`, `forYouPending.test.ts`, `src/app/modules/forYouSettings.test.ts`,
`src/lib/permissions/moduleParentGate.test.ts`, `moduleVisibility.test.ts`, `uiEnforcement.test.ts`,
`src/lib/users/noStarSelect.test.ts`, `src/lib/security/usersPrivateColumns.test.ts` (live DB),
`src/lib/navigation/*.test.ts*`, `src/components/layout/controlCenterNav.test.ts`, `boeOsDrawerInert.test.ts`,
`attendancePayrollNav.test.tsx`, `src/hooks/useScrollLock.test.ts`, `src/lib/testDiscovery.test.ts`.

## 11. Open items / next planned work

- Repo contains stray root files (`dashboardlayout-diff.txt`, `hboardlayout-diff.txt`, `diag_xls.js`, `read_xls.js`,
  a PNG, `CLAUDE_START_HERE.md.txt`) - cleanup candidates.
- Dead local task-creation modals (module 11) and the orphan `/api/performance` route.
- Universal use of `adminClient()` is not done.
- Notification-region proposal `docs/proposals/notifications-function-region.md` is superseded by #321 (hnd1 applied).
- Migration-from-empty-database blocker (`docs/migrations-are-not-self-contained.md`) is open.

## 12. Recheck before changing this module

Read first: `src/components/layout/ModuleGuard.tsx`, `src/hooks/queries/usePermissionContext.ts`, `useDisplaySubject.ts`,
`src/components/layout/Providers.tsx`, `src/lib/permissions/moduleVisibility.ts`, `src/lib/viewAs.ts`, `vercel.json`,
`docs/BOE_VISUAL_IDENTITY.md`, `docs/BOE Master Context/BOE_GLOBAL_NAVIGATION_STANDARD.md`.
Run: `npx tsx --test src/lib/permissions/moduleParentGate.test.ts src/lib/viewAs.test.ts src/lib/modules/moduleOrder.test.ts`,
then `npm run lint`, `npx tsc --noEmit`, `npm run build` (build catches Suspense/regex-flag issues tests miss).
Query (read-only, linked project): `select module_key, visibility_type, allowed_user_ids from app_modules;` and
`npx supabase migration list --linked` (needs a non-empty `remote` column to prove a migration is applied).

## The phone version, /phone (2026-12-30, owner; mockup approved, "Build the phone version"; no SQL; PR pending)
- **Why.** The owner: "mobile is just for glancing". A phone got the desktop pages, 3 to 4.5 s each, and up to 28 data calls.
- **What.** Five buttons (Home, Attendance, Tasks, Money, Orders) plus one attendance request. Everybody gets it on a phone and sees only what they already may. Every other module is in the full version. The desktop pages are not changed.
- **Getting there.** `PHONE_REDIRECTS` (`src/lib/phone/fullVersion.ts`, used by `next.config.ts`): a phone browser (Android with "Mobile", or iPhone) asking for `/`, `/modules` or `/attendance/requests?request=` is sent to `/phone` or `/phone/request`. "Open the full version" sets the cookie `boe_full_version=1`, which switches that off on that phone; Modules then shows "Back to the phone version". So on a phone any link to `/modules` is a link to the phone home.
- **One page, one call per screen.** `src/app/phone/[[...screen]]/page.tsx` is static and holds every screen (`src/components/phone/`); moving between them is `history.pushState` (`PhoneLink`), so no page loads. Each screen asks `GET /api/phone/[screen]` once and gets rows already worded (`src/lib/phone/phoneServer.ts`, shapes in `types.ts`). To add something to a screen, add it to that answer, not a second request. Home also draws the existing `PunchStrip` and `DayStrip`, which ask for themselves.
- **Who sees what.** Tasks, payments, expenses, orders, announcements and cash are read with the person's own token, so the database decides, as on the desktop. Attendance is on the service role: the team's day and a request are for an admin only, anybody else gets their own requests. `me.tabs` only decides which buttons show and refuses a closed module with 403.
- **Rules.** Nothing loads for ever: 20 s, then a message and Try again. A part of Home that fails is named, never shown as empty. The key family `phone` is not on the saved-copy list (`persistedCache.ts`): attendance and money are never stored on the device. Screens re-read when the app is reopened, except Money (the owner's older Finance rule).
- **Traps.** Never redirect `/phone` by screen width: a phone held sideways is wide, `/modules` would send it back, and it would loop. The `Login as member` tab is hidden on `/phone` (globals.css), except while acting.
- **Tests.** `src/lib/phone/phone.test.ts`, `src/components/phone/phoneRequest.dom.test.tsx`.

## Phones: content first, Phase 1 (2026-11-05, owner; plan approved "yes to all"; no SQL; PR pending)
- **Why.** An audit of all 182 pages at 390px (six reviewers, code-read estimates) scored most pages 4 to 6.5 of 10 on a phone: a 125 to 220px sticky header, number-card grids of 200 to 650px, filter rows of 2 or 3 lines, ~15 tables scrolling sideways, and many controls under 44px. The owner asked for 8.5 to 9 on every page, phones only, using the UI/UX Pro Max skill (now in `.claude/skills/ui-ux-pro-max`, MIT, from nextlevelbuilder/ui-ux-pro-max-skill).
- **Phase 1 (shared, this PR).** (1) Header: one row on every layout (`globals.css` "PHONES: CONTENT FIRST"); title and subtitle one line each. `PhoneHeaderMenu` (`components/layout/PhoneHeaderMenu.tsx`) holds layout-owned actions on a phone: Finance's Hand over cash and the Orders/Finance switch, Orders' switch, Task Management's Self/Delegate Task as one "+". `useModuleSwitch(target)` in `ModuleSwitchButton.tsx` is the one visibility rule for both the button and the menu item. Meetings' help button is an icon. Control Center's group label is hidden. Attendance & Payroll's actions no longer take a row of their own. Samples gained the ☰ button (its tabs and Notifications were unreachable on a phone). (2) `.fin-stats` is a sideways chip row. (3) `FilterChip` panels open as bottom sheets; the search is 44px. (4) `PhoneTableCards` (`components/ui/PhoneTableCards.tsx`) labels cells from the `<thead>` and shows rows as cards below 768px; `CcTable` uses it. (5) NotificationsView tools are 44px icons and its pills 40px; `StatusTabs` are 44px.
- **Traps.** The new sheet classes are `boe-psheet*`: `.boe-sheet`, `.boe-sheet-head` and `.boe-sheet-close` already belong to `PayrollModal`. `.boe-desktop-only` / `.boe-phone-only` use `!important`. `PhoneTableCards` sets `data-label` after every render (an effect), so the first paint on a phone has unlabelled cells for one frame. Checked at 390px with a static copy of the markup and the real `globals.css` (Playwright); not seen signed in.
- **Phase 2 (same PR).** The pages that were broken on a phone: Showroom inquiry detail (inline `1fr 340px` grid left the main column almost no room; `.sra-inq-*` stack it), Quotation Requests (six columns needed ~700px and Notes/View were cut off; `.qtn-row` is a three-line card), Sales Notifications (SalesLayout had no `actions`, so Mark all read / Delete all never rendered), Manager (Live and Assign Task are desktop-only; the header's "+" covers Assign) and All Tasks (the back link is an arrow on a phone).
- **Phase 1-2 merged** as #612 (cf3591be), deployed 2026-11-05.
- **Phase 3 (2026-11-05, PR pending, no SQL).** Per-module phone redesigns, built in five parallel worktrees and merged here. Each module's phone CSS is one block at the end of `globals.css` headed `PHONE PHASE 3 — <MODULE>` (Finance, Orders, Sales/Leads/Showroom/Reviews/SEO/Marketing, Tasks/Meetings/Admin) or in the module's CSS modules (Attendance & Payroll). Estimated phone scores after (static 390px harness renders, not signed in): Finance 8-9 (Payment Requests and Bank as 3-line cards, Reimbursements search + Filter sheet, the notices strip one expandable line); Orders 8-8.5 (dashboard tiles 2×3, Drafts and BDPI 3-line cards, payment plan cards, Confirmed Order header 24px number); Attendance & Payroll 8-8.5 (My Attendance requests as one line, My Payroll month cards, ObjectionQueue cards, credits balances first; `HeaderActions` and `PhoneSheet` in `components/attendancePayroll/`, dossiers 03 and 05); Tasks/Meetings/Admin 8-8.5 (`components/tasks/PhoneListTools.tsx` chips + search + Filter sheet, meeting actions in ⋯, Control Center tabs/controls 44px, Permissions list folds to the chosen person, Team Performance and Assets filters in sheets, `/super-admin` added to the task-create hidden routes); Sales/Leads/Vendors/Showroom/Reviews/SEO/Marketing 8-8.5 (`components/phoneFilters/PhoneFilterSheet.tsx` and `useIsPhone.ts`, Exhibition Leads one Filters button, Product Master cards with a ⋯ menu, SEO `VerdictPanel`, campaign cards, charts drawn narrower on phones). Shared fixes found on the way: the compact header could wrap, Orders chips 40px, sheet Close/Clear 44px, Attendance title basis 140px.
- **Phase 3 traps.** Three near-identical filter-sheet components were left (`orders/all/PhoneListControls`, `tasks/PhoneListTools`, `phoneFilters/PhoneFilterSheet`, plus `attendancePayroll/PhoneSheet`) because the first hard-codes "Show N orders"; folded into one set on 2026-11-05 (see "Phones: one filter set" below). Charts that switch size with `useIsPhone` draw the desktop size for the first frame. The phone-block tests (`phoneOrders`, `phoneFinance`) slice `globals.css` from their heading to the next `PHONE PHASE 3 —` heading, so keep those headings. Not seen signed in or on a device.
- **Phase 3 merged** as #613 (b5dc116f), deployed 2026-11-05.
- **Phase 4 (2026-11-05, PR #614 squash-merged as 5a66c28, no SQL).** A second read-only scoring pass over every page (four reviewers, code-read estimates) listed every page still below 8.5; four worktrees fixed them, merged here. (1) **Sticky works on phones now:** `.boe-main-content` is `overflow-x: clip` below 768px (was `hidden`, which made it the scroll container, so the page header and every sticky save bar scrolled away; checked with Playwright: header top 0 after a 1200px scroll, -1200 before). (2) Attendance & Payroll: employee detail and list, upload (sticky Confirm), correction log (ObjectionQueue folds to one line on a phone), requests, Minop, today, monthly review, payroll runs, settings (save bar only when dirty), results, two 11px labels. (3) Tasks, core, admin: Quick Start Guide, `NotificationRow` on phones (auto right column, 44px trash/checkbox, row tap), task/self-task/quotation forms stacked with 44px controls (`type="tel"` phone), Quotation Requests search + Filter sheet, Account, Meetings guide, Control Center For you / data management / test-data cleanup / order notifications / announcements, Settings roles, My Credits, All Tasks pager, login/forgot/reset (44px links, `autoComplete`), Coming soon. (4) Sales, Showroom, Samples: Samples cards stack with a status chip row and 44px actions, Samples notifications icons, Showroom categories and QR, vendor forms 44px, Sales board phone breakpoint 700→767 with Call + ⋯ per card, import, public Showroom join/scan/product (16px inputs, sticky Add), Lead Master new, Exhibition Leads ranking (its "How is this counted?" was hidden by Phase 3's `.scopeLine` rule; fixed) and exhibitions, Inventory detail. (5) Orders & Finance: Edit PI (sticky save bar), Founders (month grid as cards, sheet filters), Expenses and Received header icons, Orders import chips, dispatch heading and sticky save, Operations view sizes, PI draft header icons, payment plan sticky bar, customize-learning, the Confirmed Orders filter sheet 40px options.
- **Phase 4 traps.** The Add lead Save bar, the attendance upload Confirm bar and the Payroll Rules save bar (only while unsaved) are `position: fixed` on a phone (built before the clip change; they still work). On a phone ObjectionQueue folds to one line on the correction log, payroll results and monthly preview. The phone test files slice `globals.css` from their own `PHONE PHASE 3/4 — …` heading to the next one; keep those headings. `finalApprovalScope.test.ts` holds the Orders import screen's cards byte-for-byte against commit 700a30c7, so their 20px side padding stays on a phone; in a shallow clone that commit is missing and the test skips silently, so fetch it (`git fetch --depth=1 origin 700a30c7a978ee0f6bcc92c5616bd9d6b39978f8`) before trusting a local run. For you and data management keep the desktop legend/lists and add a folded phone copy hidden by CSS. Product new/edit `.field-helper` needs `!important` to beat the page's own `<style>`. Not seen signed in or on a device.
- **Next.** The owner scores the preview; anything still below 8.5 gets a follow-up.
- **Tests.** `components/layout/phoneShell.render.test.tsx`.

## Phones: one filter set (2026-11-05, owner; plan agreed "yes, go ahead"; no SQL; PR #616 squash-merged as f6d855a2)
- **Why.** Phases 3 and 4 left four near-identical phone filter sheets. They had the same markup but different names ("Show N orders" was hard-coded), so every fix had to be made four times.
- **What.** One set in `src/components/ui/PhoneFilters.tsx`: `PhoneChips` (sideways chip row; `label` is the group's aria label, `rowClassName` defaults to `boe-p3-chips`, Orders passes `orders-phone-chips`), `PhoneSearchBox`, `PhoneSearchFilter` (the `boe-p3-tools` row: search + one Filter button + extras; "Show N <noun>"), `PhoneFilterSheet` (the button + bottom sheet: `label`, `title`, `ariaLabel` (defaults to `title`), `icon` (sliders by default, `null` for none), `activeCount` badge, option `groups` and/or `children`, optional `onClearAll`, `applyLabel` + `onApply`, `triggerClassName` / `sheetClassName`), `PhoneOptionGroup`, `PhoneMultiGroup`, `PhoneSheetField`, `showResultsLabel(n, [one, many])`. `useIsPhone` moved to `src/components/ui/useIsPhone.ts`. Deleted: `app/orders/all/PhoneListControls.tsx`, `components/tasks/PhoneListTools.tsx`, `components/phoneFilters/` and `components/attendancePayroll/PhoneSheet.tsx`.
- **Callers.** Orders (`/orders/all`), every Tasks list, Quotation Requests, Meetings and Follow-ups, Control Center members, Team Performance, Assets, the cancelled archives, Lead Master, Sales Team, Vendors, Customer Reviews reports and custom submissions, Attendance records, employee detail and Minop incoming, and the two charts that use `useIsPhone` (Reviews, SEO).
- **Phone markup unchanged.** Each caller passes the classes it had before: Tasks get `boe-p3-filter` (from `PhoneSearchFilter`); Sales/Vendors/Reviews get `boe-phone-only p3-filter` + `p3-sheet`; Attendance gets its module's `phoneOnly sheetTrigger` + `sheet` and `ariaLabel="Filter"`, and the employee page `icon={null}`. Desktop draws nothing new; no CSS rule changed (comments only).
- **Traps.** The sheet's group headings are `p3-sheet-<id>` everywhere now (Orders' were `orders-sheet-<id>`; only `aria-labelledby` used them). The class order on some buttons moved (`orders-phone-filter` first). A new phone list should use this set; `phoneFilters.render.test.tsx` fails if another file draws `orders-sheet-head` itself.
- **Tests.** `components/ui/phoneFilters.render.test.tsx` (new). Retargeted on purpose: `app/orders/all/phoneListControls.render.test.tsx`, `app/tasks/phoneTasksAdmin.render.test.tsx`, `components/phoneSalesShowroom.render.test.tsx`, `components/attendancePayroll/phoneAttendancePayroll.render.test.tsx` (each also checks its pages pass their classes).

## Upload boxes: picture of the chosen image + View large (2026-12-16, owner; picked "only the 12" name-only boxes; no SQL; PR pending)

- **What.** `src/components/ui/ChosenFilePreview.tsx`. `ChosenFileThumb` replaces a row's file icon with a small picture of a chosen JPG/PNG/WebP/GIF (a local `blob:` address made and freed in one effect); `ViewLargeButton` opens an image or PDF in the existing `AttachmentPreviewModal`, portalled to `<body>` inside `[data-chosen-file-view]`. Nothing is uploaded earlier than before.
- **Callers (11).** `tasks/create`, `tasks/create-self`, `tasks/assigned-by-me`, `tasks/my` (new task rows); `tasks/[id]` and `components/tasks/QuotationDetailView` (comment queue rows, `a.file`); `AnnouncementForm`; `AssetActionModals` (Upload document); `finance/expenses/ExpenseBills` (`PendingBillPicker`); `orders/[id]/OrderApprovalModal`, `OrderPendencies`, `OrderDocumentSubmissions` (`ChosenFiles`). The owner counted 12: the 12th, `PiSupportingDocumentsPicker`, is rendered nowhere.
- **Trap.** Form modals close on Escape from a window capture listener that runs before the viewer's own. `AssetModal`, `MeetingModal`, `OrderModal` and the order page `Modal` (`OrderStatusWorkspace`) return early while `chosenFileViewOpen()` is true. A new modal that hosts a chosen-file row needs the same line.
- **Tests.** `components/ui/ChosenFilePreview.test.tsx` (new).
