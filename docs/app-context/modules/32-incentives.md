# 32. Sales Incentives (monthly incentive on net order value)

Verified against `origin/main` at `df6c024a` (2026-11-29). **Status: pieces 1, 2, 3a and 3b of 6. The calculation engine (merged), the module's records, permissions and the reader of BOE One's Orders (merged, and the two migrations APPLIED to production on 29 Nov 2026 at 22:15 IST), the salesperson's screens (piece 3a, PR #1076, merged 29 Nov 2026 at 23:37 IST), and the approver's page and the helping senior's confirmation (piece 3b, PR #1077, merged at 23:48 IST; its third migration was APPLIED to production at 23:41 IST).** The module is hidden and nobody holds a permission, so staff see nothing until the owner loads the real rules and grants access.

## 1. Purpose & users

- BOE pays its sales team a monthly incentive on top of salary. Today it is worked out in Google Sheets, one sheet per person per month. This module replaces that: it calculates every salesperson's incentive order by order under the owner's rules, shows each person and management the result, keeps the history, and lets the rules change without breaking old months.
- Intended users (spec section 7, none built yet): **Admin** (everything), **Accounts** (view all, enter deductions, record payments, lock months), **Senior** and **Junior** (their own numbers; a senior also sees the junior in their pod, read-only), **Viewer** (reports). Salespeople never see anyone else's incentive.
- **The owner's spec** is `C:\BOE New\HR\Incentive\BOE_Incentive_Module_Spec.md` (v1.0, 29 Nov 2026). It is kept OUTSIDE the repository on purpose: the repository is public and the spec carries individual people's targets. The business rules are decisions of the owner; do not invent them. **The real numbers (rates, per-order caps, band edges, targets, pod values, cut-off date) are NOT in this repository**: see decision 9 in section 8.

## 2. Status at commit df6c024a

| Piece | State |
|---|---|
| 1. Calculation engine + the spec's ten test cases | **Built** (PR #1072, code only, no SQL) |
| 2. Database, permissions, the hidden module, the reader of BOE One's Orders, per-order notes and their approval | **Built, merged (PR #1073) and APPLIED** (29 Nov 2026, 22:15 IST, Mumbai) |
| 3a. The salesperson's screens: My Incentive, one order step by step, the details form, How it works | **Built and merged** (PR #1076, 23:37 IST; no migration) |
| 3b. The approver's page (queue, flags, effect, approve or return, approve all clean), the helping senior's confirmation, Help requests page | **Built, merged (PR #1077, 23:48 IST) and APPLIED** (migration `20270901000000`, 23:41 IST) |
| 3c. "Waiting for you" cards on the Modules page, the pod overview, notifications | Not built |
| 4. Admin dashboard, payouts, payments, adjustments, month locking | Not built |
| 5. Rules editor with versions and impact preview, simulator | Not built |
| 6. Exports, audit log, phone checks | Not built |
| Later: BOE One order sync, notifications | Not built |

Owner agreed on 29 Nov 2026 to start with piece 1, then answered where incentives get their orders (section 11), then said "Yes, start piece 2" to a plan that stated his remaining three answers.

## 3. Pages and API routes

**Pages** (all under one guarded layout, `src/app/my-incentive/layout.tsx`: signed in, then `ModuleGuard moduleKey="incentives"`; a hidden module draws a launcher card only for a person who may open it):
- `/my-incentive` — the salesperson's month: the money in three honest states (ready, coming, coming but not final), the target, the band and the cap in plain words, the next band, credits (for a senior), the order list with filters, and every bad-day state (not live, not on the scheme, no joining date, a gap in the rules, loading, error).
- `/my-incentive/orders/[orderId]?month=` — one order step by step (value, target held back, rate, cap, the senior's help), the result first.
- `/my-incentive/orders/[orderId]/details?month=` — the details form: client kind, new or repeat, senior help, a "preview, not final" with and without help, Send for approval, Save draft. Short payment is not on it (the approver's).
- `/my-incentive/how-it-works` — the idea in four steps and the words explained (`glossary.ts`).

**API routes** (all as the signed-in person through the cookie session client, never the service role; `Cache-Control: no-store`):
- `GET /api/incentives/month?month=YYYY-MM` — reads `incentive_config_read` and `incentive_order_facts`, works the month out on the server and returns only the person's own view. There is no parameter for anybody else's month. The rule table never reaches the browser.
- `POST /api/incentives/orders/[orderId]/note` — `incentive_order_note_save` with `p_short_payment_paise` always 0.
- `POST /api/incentives/orders/[orderId]/preview` — the month worked out again with a choice in place, with and without the senior; nothing is saved.

**View As is not supported:** the doors read `auth.uid()`, so an administrator previewing someone sees their OWN incentive; the page says so in a notice (My Payroll behaves the same way).

**Piece 3b adds** (same guarded layout; the menu offers a page only when the database says the person may use it, from `GET /api/incentives/me`):
- `/my-incentive/approvals` — for a holder of `approve_incentives`: every note with the approver across all months, longest waiting first. Each row carries its FLAGS (a "block" is what the database would refuse anyway: no value, a commission without a figure, a client type the rules lack, help not yet answered, no month; a "look" is worth a glance: commission never answered, value before discount, new/repeat against the client's order history, help declined, no payment confirmed), whether it is CLEAN (no flag at all), and what approving would do (the salesperson's figure; for confirmed help the senior's credit and band with and without it). The approver can correct the client kind, new or repeat and short payment, then Approve; or Return with words; or "Approve N clean orders" after seeing the list.
- `/my-incentive/help` — for a senior: help requests waiting for an answer (Yes, I helped / I did not help), and the last twenty answered (changeable until the approver approves).
- Routes: `GET /api/incentives/approvals`, `POST /api/incentives/orders/[orderId]/decision`, `POST /api/incentives/approvals/approve-clean` (ids only: the server decides what is clean, now, from the queue it reads itself), `GET /api/incentives/help`, `POST /api/incentives/orders/[orderId]/help`, `GET /api/incentives/me`. All as the signed-in person through `routeSupport.ts` (cookie session, never the service role, `no-store`).

## 4. Database

Two migrations, **APPLIED to production on 29 Nov 2026 at 22:15 IST** (owner: "Apply the migrations now"; applied with `db query --linked --file` on the files as merged, then `migration repair --status applied`; before: exactly these two pending, after: none, no other history entry changed; a full backup had finished its database export just before): `20270831000000_incentives_foundation.sql` and `20270831000100_incentives_orders_and_facts.sql`. They change no existing table, function or row (they insert the module's registration rows) and seed nothing. Checked read-only afterwards: 7 tables with RLS and no client grant, 19 incentive functions with pinned search paths, the module hidden, 5 actions default off, no person or role grant, no rule version, no audit row, anon refused, internal helpers closed to signed-in users.

Note: `app_modules.route_path` for `incentives` is `/incentives`, but the pages live at `/my-incentive`; the launcher card goes to the right place. Align the row (a one-line migration) or leave it: `route_path` is only shown in Control Center.

**A third migration (piece 3b), `20270901000000_incentives_approvals_and_help.sql`, APPLIED to production on 29 Nov 2026 at 23:41 IST** (owner: "Apply the migrations now"; the last full backup had finished at 22:20 and none was running; applied with `db query --linked --file` on the file as merged, byte-identical to the rehearsed one, then `migration repair --status applied`; before, only it was pending, after, none, and no other history entry changed; 22 read-only checks afterwards all matched): adds `assist_response` and `assist_responded_at` to the notes (check constraints: both or neither; an answer needs a named helper); recreates `incentive_order_note_save` and `incentive_order_note_decide` with the named edits (same text as the applied versions otherwise); drops and recreates `incentive_order_facts` (its result grew by the two columns); adds three doors: `incentive_assist_respond(order, confirm)` (only the named senior), `incentive_approval_queue()` (approve_incentives only; never the approver's own sales; commission components by the usual rule; includes `earlier_orders_same_client`, a name match shown as a hint, never a rule) and `incentive_help_requests()` (the caller's own requests and the last twenty answered; no commission component). Rehearsed on the live schema in a rolled-back transaction: `REHEARSAL OK` with every new check executed, and a read-only look afterwards found nothing left behind.

**Tables** (seven; every one closed to every client role: RLS on, no policy, no grant; the functions below are the only door):
- `incentive_profiles`: who earns incentive (senior or junior), an optional structure override (always with a reason). The joining date is read from `users`, never copied.
- `incentive_custom_targets`: an individual monthly target (paise) for a window of months.
- `incentive_pods` and `incentive_pod_members`: a senior with juniors for a window of months; a junior is in one pod at a time.
- `incentive_rule_versions`: the engine's whole rule set as json from an effective month. **Append only; created EMPTY** (decision 11). A correction is a newer version.
- `incentive_audit`: append-only history of every change made through a door.
- `incentive_order_notes`: one row per Order: client kind, new/repeat correction, short payment (paise), assisted-by and when it was asked, its status (draft, submitted, approved, returned) with who decided and why, and **the sale's month, FIXED at approval** (`sales_month`, `sales_month_source`; null in every other status, enforced by a check).

**Functions** (all `SECURITY DEFINER`, search path pinned). Doors, open to signed-in users and each re-checking the caller: `incentive_profile_save`, `incentive_custom_target_save`, `incentive_pod_save`, `incentive_rule_version_add` (manage); `incentive_order_note_save` (edit, or an approver), `incentive_order_note_decide` (approve_incentives); readers `incentive_config_read(month)` (rules in force, people, targets, pods; a plain viewer gets only a SLICE of the rules) and `incentive_order_facts(month, user)` (the Orders of a month). Internal helpers with no client grant: `incentive_assert_entry`, `incentive_assert_action`, `incentive_log`, `incentive_people_in_scope`, `incentive_first_advance`, `incentive_month_ok`, `incentive_forbid_change`, and (amendment of 29 Nov evening) `incentive_order_values` (the ONE definition of an Order's value and commission), `incentive_rules_for` (the rule set of a month), `incentive_assert_client_type` and `incentive_assert_assist` (checks shared by both doors). Money is `bigint` paise; months are `YYYY-MM` text.

Still to come (spec section 6): payout lines, payments, adjustments, month results and the month lock (piece 4).

## 5. Permissions & access

Module `incentives` (registered in `src/lib/permissions/modules.ts`, an `app_modules` row that is **hidden**, engine-gated, claimed "enforced" in `enforcement.ts`). Five actions, **none allowed by default and none granted to anybody, the Admin role included**: every door asks for an explicit grant, because `actor_has_permission` has no administrator branch (the same rule as Founders' payouts, dossier 02). An administrator keeps only module entry.

| Action | What it opens |
|---|---|
| `view` | Open the module; your own numbers, the juniors of a pod you lead that month, and Orders you were named on as the assisting senior (who must lead the junior's pod). **Commission amounts are not part of it** (see `view_all`). The rules come as a slice: only the caps of the structures of the people you may see, and default targets and caps for tenure years up to theirs plus one. |
| `edit` | Enter the incentive details of your OWN Orders. |
| `view_all` (protected) | Every salesperson's numbers and the whole rule set, **including middleman commission amounts**: granting it reveals them. Without it, commission components (product value, commission, its state) reach only a person Orders itself lets read that PI's commission (its salesperson, its reviewer, `view_pi_commission`); everyone else gets only the order value (product value minus commission). |
| `manage` (protected) | Profiles, custom targets, pods, rule versions. |
| `approve_incentives` (protected, a NEW action key; depends on `view_all`) | Verify and approve what a salesperson entered; may also enter short payment. Nobody approves their own sale. |

The owner grants these in Control Center → Access → Incentives; no migration does it. A salesperson's own screen will be a self-service page pinned to the signed-in person (as `/my-payroll` is) in piece 3.

## 6. Business rules (as built in the engine)

All of these are inputs (`IncentiveRules`), not constants; the engine is handed the rule set of the sales month and never reads the clock.

- **Structure.** The entry with the latest `joinedOnOrAfter` that is on or before the joining date; an admin override wins. The cut-off date and the structure names are rule data.
- **Tenure year.** Completed months of service on the first day of the sales month (a setting: or the last day), divided by 12, plus 1, capped at the last year. A month completes on the joining day-of-month, or on the month's last day when that day does not exist. Never below Year 1.
- **Target.** A custom target replaces the default for the months it covers; when two cover a month the later start wins. Nothing carries forward, in either direction (the engine has no memory of other months).
- **Which lines.** Orders and senior credits whose **first-advance date** is in the sales month. Order of use: first-advance date, then created time, then id.
- **Band.** The band holding the total net value of the lines that count for band (credits included, cancelled excluded). Lower edge inclusive, upper edge exclusive (a total exactly on a band's lower edge is in that band).
- **Cap.** Maximum incentive per order, `caps[structure][tenure year][band]`.
- **Per order.** The target absorbs net value oldest order first; the rest earns `eligible x client-type %`, capped, then (for an assisted junior order) times the junior multiplier. Default: multiplier after the cap (a setting). Rounded half-up to the whole rupee once, per order, never on a sum.
- **Stages.** Each stage has three independent flags: counts for band, counts for target, incentive status (`realised` / `unrealised` / `none`). Seed: Running and On Hold unrealised, Dispatched realised, Cancelled none and out of everything.
- **Senior credit.** A credit is the configured share of the parent order's net value, half-up to the paisa; it follows the parent's stage (a cancelled parent removes it); it counts for the senior's target and band by setting; it earns a percentage only if the setting says so (default: no), at the parent's client-type %.
- **Pod scheme off for the month.** An assisted flag is ignored and credits do not exist.
- **Net order value.** Gross minus every deduction, never below 0 (`netOrderValue`). Where the figures come from for real orders is decided in section 11 (owner decisions, 29 Nov 2026): the Orders "Product Value" minus the middleman commission.
**From BOE One's Orders to the engine (piece 2: the reader `incentive_order_facts`).** One row per Order of a sales month, as SOURCE FACTS, not an answer:
- **Which Orders:** not test data; the sale's month (below) is the month asked for. Cancelled Orders are returned too (the engine shows them as excluded).
- **Salesperson:** `orders.assigned_to`. An Order with none is returned only to `view_all` holders and cannot take a note.
- **Value (`incentive_order_values`, one definition read by the reader and by the approver's door):** the Orders list's "Product Value" rule: the source PI's `subtotal_after_discount` while that PI's grand total IS the Order's value, otherwise the Order's own `total_product_value` (which on a discounted Order is the figure BEFORE discount; `value_basis` says which, so an approver can look). The middleman commission is worked out (an amount, or a percentage of one of four named PI figures) with its state: `none` (declared no), `known`, `incomplete` (said yes, no figure) or `unknown` (never declared). **The reader returns `order_value_paise` = product value minus commission** (null when there is no product value or the commission is `incomplete`), plus a `value_flag`; the caller subtracts short payment to get the engine's net value. The product value, the commission and its state come back only for people who may read the commission (see section 5).
- **Sale's month:** the earliest `payment_date` of a Finance-verified, ACTIVE allocation to the Order (`incentive_first_advance`: the same "verified" as the 40% advance gate, test payments never count), else the Order's `confirm_date`; each row says which (`advance_source`). **Once the note is approved the month is FIXED** (`sales_month` on the note): the reader returns the fixed month, still reports where the Order would count today (`live_sales_month`) and flags `month_drift` when they differ, so a Finance correction or a re-used payment can never move an approved Order and re-price the band and cap of every other Order of both months. A returned note releases the month.
- **New or repeat:** the note's correction, else `lead_source = repeat_customer`; **approval writes the resolved value into the note**, so a later amendment of the lead source cannot flip an approved Order's percentage. **The engine's client type id** is the client kind, an underscore, and `new` or `repeat` (`clientTypeIdFor` in `orderFacts.ts`); the rules name their client types the same way.
- **Help from a senior (`assisted_by`):** only for a JUNIOR who is a member, in the sale's month, of a pod led by the named senior (spec 4.7); nobody names themselves; the named senior cannot approve it (`INCENTIVE_ASSIST_OWN`). One refusal (`INCENTIVE_ASSIST_NOT_IN_POD`) for every way the senior can be wrong, so it cannot be used to find out who is a senior. **The senior must confirm (piece 3b, migration `20270901000000`):** the note records their answer (`assist_response` confirmed or declined, `assist_responded_at`); help counts for pay and credit ONLY when confirmed (the mapper treats a waiting or declined help as no help); the approver cannot APPROVE while the help is waiting (`INCENTIVE_ASSIST_PENDING`); naming a different senior, or nobody, clears the answer; only the named senior can answer, only for a sent and unapproved note (`incentive_assist_respond`).
- **Stage:** the Order's own status, unchanged. `ready_for_dispatch` has no stage in the spec, so the rules must map it (the private loader maps it like Running).
- **The note's life:** the salesperson saves (draft) and sends (submitted); an approver approves it, or returns it with words (returned; the salesperson fixes it and sends again). A sent or approved note is locked to the salesperson. Approving needs a rule version in force for the month that has the order's client type, a known value (`INCENTIVE_NO_VALUE`) and a commission that is not `incomplete` (`INCENTIVE_COMMISSION_INCOMPLETE`; `unknown` is approvable, with a flag). An approver's change to an approved note is held to the same client-type check in its fixed month. Short payment is the approver's to enter. Nobody approves their own sale, and an approver who is also the Order's salesperson acts as the salesperson on it (an approved note is locked to them). Two first saves of one Order cannot race (an advisory lock per Order).

- **Not the engine's job:** dispatch month, what is payable now, what has been paid, adjustments and clawbacks. An order's sales month fixes its band, cap, target and tenure for ever; when it is paid is the payout layer's decision (piece 4).

## 7. Key components & lib files

- `src/lib/incentive/types.ts` — every shape in and out; units stated at the top.
- `src/lib/incentive/engine.ts` — `calculateMonth` plus the exported helpers `structureFor`, `tenureYearFor`, `completedMonths`, `targetFor`, `bandFor`, `netOrderValue`, `creditNetValue`, `salesMonthOf`, and `IncentiveInputError`.
- `src/lib/incentive/exampleRules.ts` — a FICTIONAL rule set (`EXAMPLE_RULES`) for tests and demos, same shape as a real one, every figure invented. Not the owner's scheme; never "correct" it towards the real one.
- `src/lib/incentive/engine.test.ts` — the engine's tests.
- `src/lib/incentive/orderFacts.ts` — the type of one reader row, its column list (pinned to the SQL by a test) and `clientTypeIdFor`.
- `src/lib/incentive/foundation.test.ts` — source-pinned checks of the migrations, the registry and the reader contract.
- `src/lib/incentive/monthView.ts` — (3a) THE mapper: `incentive_config_read` + `incentive_order_facts` to an engine input, and the engine's answer to a view. Pure. An order with no client kind (or a returned one) counts for band and target but earns nothing: it is priced at 0% with a stand-in client type that exists only inside a copy of the rules. A submitted or draft-with-kind order is priced but "not final". An order the engine cannot take (no value, no date, a stage the rules lack) is left out and said so, never guessed at. An approved order keeps its FIXED month even if its live date moved. A senior's credits come from the orders that name them as helper. The next band, its cap and "how much more" come straight from the rules.
- `src/lib/incentive/api.ts` — (3a) the reads and the refusal wording (`mapIncentiveError`: `INCENTIVE_FORBIDDEN` is said in words, never as a permission key; anything unknown is a plain 500), `loadMonthView` (the subject is always the signed-in person), `previewChoice`.
- `src/lib/incentive/format.ts`, `glossary.ts` — (3a) display helpers (Indian grouping, lakhs, months, state labels) and the glossary. Both are safe for the browser; nothing a screen imports as code pulls in the engine.
- `src/components/incentive/*`, `src/components/layout/IncentivesLayout.tsx`, `src/hooks/useIncentiveSession.ts`, `src/app/my-incentive/*`, `src/app/api/incentives/*` — (3a) the screens and routes of section 3.
- (3b) `src/lib/incentive/approvalsView.ts` (the queue row, the flags, clean or blocked, the effect lines; pure), `approvalsApi.ts` (the reads and decisions through the doors: `readQueue`, `loadApprovals`, `decideOrder` with its validated corrections, `approveClean`, `readHelp`, `answerHelp`), `routeSupport.ts` (the shared signed-in helper), `src/components/incentive/ApprovalsScreen.tsx` and `HelpRequestsScreen.tsx`.
- Optional client-kind wording lives in the RULE DATA (`clientKinds` in the payload: label and description per kind), so the real kind names stay out of git; without it a kind shows as its id made tidy.
- `supabase/migrations/20270831000000_incentives_foundation.sql` and `20270831000100_incentives_orders_and_facts.sql`.
- `supabase/tests/incentives_rehearsal_footer.sql` — the executed rehearsal (section 10).
- Outside git, in `%USERPROFILE%\BOE-Development\private\incentive\`: `load-rules.sql` (the owner's real rules as two rule versions, generated by `make-load-sql.ts`).

Every line of a result carries its working (absorbed, eligible, rate, uncapped, cap, cap applied, multiplier, final, status) so a screen can explain each rupee.

## 8. Decisions made & why

Where the engine differs from the spec's pseudo-code (section 5 of the spec), on purpose:

1. **The three stage flags are independent.** The spec's pseudo-code keeps only lines that count for target and then totals those that count for band, so a stage that counts for band but not for target would silently vanish. The spec also says all three are configurable per stage, so the engine honours each flag on its own.
2. **Excluded lines are returned, not dropped** (`included: false`, all figures 0), so a screen can show a cancelled order as "excluded".
3. **A credit carries its parent's figures, not a stored amount.** A changed deduction or a cancelled parent can never leave a stale credit; the amount is worked out each time (`creditNetValue`).
4. **A credit that earns a percentage** (setting on) is rounded and given a status like any order; the pseudo-code left it unrounded and without one.
5. **Ties are broken by id** after created time, so the answer never depends on the order rows arrive in.
6. **Bad input throws `IncentiveInputError`** (unknown stage or client type, float money, duplicate ids, a rule set with no band, cap or target for the case) instead of paying a wrong amount. Deactivated client types must stay in the rule set so old orders still calculate.
7. **Money is integer paise, rates are basis points, products are BigInt.** Amount x rate x multiplier passes 2^53 around a 100-crore order.
8. **Rounding is half-up only** (`shortcut:` upgrade if the owner wants down or banker's rounding).
9. **The real numbers are kept out of git (owner decision, 29 Nov 2026).** The repository is public and the scheme is pay information. It holds only the engine, a fictional rule set (`exampleRules.ts`) and tests built on that set, with every expected value derived by hand. The owner's real scheme and a private copy of the spec's ten cases live OUTSIDE any repository, in `%USERPROFILE%\BOE-Development\private\incentive\` (`realRules.ts`, `specCases.test.ts`, `run-spec-check.ps1`; not a git repository). That folder is only a transcription of the spec, so losing it loses nothing. Run the real-number check against any checkout that has the engine:

   ```powershell
   powershell -File "$env:USERPROFILE\BOE-Development\private\incentive\run-spec-check.ps1" -Repo "<checkout or worktree>"
   ```

   Never put a real figure (rate, cap, band edge, target, multiplier, credit share, cut-off date) into code, tests, docs, comments, migrations, commit messages or PR text.
10. **Explicit grants only; administrators are not let in by role** (piece 2). It is pay information, so every door asks `actor_has_permission` (no administrator branch) after module entry, the same rule as Founders' payouts. `approve_incentives` is a new protected action key rather than a reuse of `approve`, because `approve` is a standard action in other modules and making it protected would change them.
11. **The rule table starts empty and the real scheme arrives from a private file.** A migration with the figures in it would publish them. The owner applies `load-rules.sql` (private folder) in the SQL editor after the migrations: two versions, one for November 2026 without the pod scheme (only to compare against the Google Sheets) and one from December 2026 with it, `ready_for_dispatch` mapped like Running. It was round-tripped through the engine (parsed json calculates exactly as the typed rules) and rehearsed (applied inside a rolled-back transaction).
12. **Orders and the PI form are not changed.** What Orders lacks lives in `incentive_order_notes`; the reader reads Orders and Finance and writes neither.
13. **A refusal reveals nothing.** The caller's right is checked before the Order is even looked up. The rehearsal caught an earlier order of checks that told a person with no right whether the salesperson was on the scheme.

## 9. Known traps, gotchas, unfixed defects

- `tsx --test` does not type-check. Run `npx tsc --noEmit` as well (it caught a real error in this PR).
- `tsconfig` targets ES2017: no BigInt literals (`10n`); use `BigInt(10)`.
- The caller must pick the **rule version by sales month**, not by today's date, or an old month changes when the rules do.
- An employee on the older structure cannot be in Year 2 in a sales month this long after the cut-off (everyone on it has served more than two years by then), so the engine test for "the other structure" uses the admin override. This is correct, not a bug.
- Do not "simplify" the BigInt arithmetic to `number`; the exactness only matters on very large orders, so it would pass every ordinary test and fail in production later.
- The spec file, and every real figure in it, stay outside the repository on purpose (decision 9). Do not copy them in, not even as a "just an example" in a comment.
- **Order of application:** migration `20270831000000`, then `20270831000100`, then the private `load-rules.sql`. The loader before the migrations fails (no table); approving a note before the rules are loaded fails (`INCENTIVE_NO_RULES`).
- Granting `view_all` reveals middleman commission amounts for EVERY Order; they are otherwise private to the PI's salesperson, the reviewer and `view_pi_commission` holders (the reader asks Orders' own `can_read_order_submission_commission`). **A defect of the first version of this PR** returned commission to pod seniors and named seniors; fixed in the amendment of 29 Nov evening, and a rehearsal check pins it.
- The first version fixed nothing at approval (sale month and new/repeat were recomputed live), let any senior be named as helper, and handed every `view` holder the whole rule table. The amendment fixes those four things (month fixed, resolved new/repeat, help tied to the pod, a slice of the rules); the migrations were still unapplied, so they were amended in place.
- The slice of the rules a plain viewer gets is computed in SQL from the joining date; if the engine's way of counting tenure ever changes, the "plus one year" margin in `incentive_config_read` must be re-checked.
- **Known and NOT yet fixed (found by the 29 Nov review; each needs an owner decision or belongs to a later piece):** no month lock or results snapshot yet (a later rule version, a profile or pod edit, or a changed joining date can still rewrite a past month: piece 4 must refuse changes to a locked month and `incentive_rule_version_add` must refuse an `effective_from` at or before the last locked month); one bad row (a stage the rules lack, a client type with no percentage, a null value, a free-text `structure_override`) still makes the ENGINE refuse a whole person-month, so the piece 3 mapper must return per-order problems instead of throwing, and `incentive_rule_version_add` should check that `stages` covers all five order statuses; `dispatched_on` is the last dispatched lot, so a part-shipped Running project looks paid (payable only when the Order's status is `dispatched`); pod members have no dates of their own; the permanent-delete-user route (lines 141-186) is not atomic against the new foreign keys; the named senior is not asked to confirm; no same-client prior-order count for the approver; pod windows are whole months.
- An Order whose salesperson has no active incentive profile cannot take a note (`INCENTIVE_NO_PROFILE`); an Order with no salesperson cannot either, and the module cannot give it one (`assigned_to` is not amendable in Orders).
- The sale's month ignores allocations made to an OLD order number that is not in the system (`legacy_order_no`); those orders have no salesperson or stage here.
- `users.role` is a database enum: write `u.role is distinct from 'admin'`, never `coalesce(u.role, '')`.
- The reader runs `incentive_first_advance()` over every Order on each call (one aggregate pass, fine at today's size; revisit if Orders grow into the tens of thousands).
- The rehearsal picks its Order and people at run time, so every "sees only" check is "sees nothing that is not theirs", never a row count (a fixture person may own other Orders that month).
- A mutation check found that no test failed when a senior wrongly earned a percentage on a credit: in the spec's own case the credit is fully used up by the target, so it earns 0 either way. A test where the credit sits after the target now covers it. When adding a rule, check a test can fail for it.

## 10. Tests that guard it

`src/lib/incentive/engine.test.ts`, 54 tests on the FICTIONAL rule set: ten scenarios that mirror the spec's ten cases (target crossing and caps, the other structure, target not met and no carry-forward, custom target and the top band, assisted order with the senior's credit, band edges, later dispatch, cancellation after payment, tenure and structure, net value), plus rounding, a 100-crore order, each pod setting, ordering and ties, stage flags, custom-target windows and every input error. Every result also passes an invariant check (lines add up, no incentive above the cap, target used equals what lines absorbed). Mutation-checked: five deliberate bugs (band edge, rounding, target absorption, a senior earning on a credit, the junior multiplier) each fail the suite.

```powershell
npx tsx --test src/lib/incentive/engine.test.ts
```

The same ten cases with the owner's real numbers run privately (decision 9) and passed on 29 Nov 2026. Re-run that check after any change to the engine; it is the only place the real figures are proven.

**Piece 3b.** `approvals.test.ts` (the flags and clean or blocked, the effect lines including a credit that lifts a senior across a band, carrying a decision through fake doors: a correction is saved first keeping the named senior, a refusal comes back in words, a return passes the words; "Approve all clean" approves only what the SERVER finds clean and reports the skipped; the senior's answer; rupees to paise; and the migration and routes pinned in the source) and additions to `monthView.test.ts` (help counts only when confirmed), `screens.test.ts` and `api.test.ts`. The rehearsal footer now also drives the new doors: the queue lists the note with its facts and never shows an approver their own sale; a person who is not a senior sees no requests; only the named senior can answer; declining then confirming; the answer is on the reader; removing or re-naming the helper clears it; approval is refused until the answer; an approved note's answer is locked.

**Piece 3a.** `monthView.test.ts` (the states, what each order is and earns on the fictional rules, orders the month cannot take, the fixed month, a senior's credit, the band and the next band), `api.test.ts` (refusal wording, the reads, the subject is always the signed-in person, the preview, formatting, the routes pinned in the source: session client only, no service role, no way to ask for another person's month, short payment never sent, no screen imports the engine as code) and `screens.test.ts` (the guarded layout, the launcher card, the layout standard, the View As notice, the words, no digits in the glossary, payment on request). 51 tests.

**Piece 2.** `src/lib/incentive/foundation.test.ts` (25 tests, source-pinned: tables closed, search paths pinned, doors and helpers granted correctly, no seeded permission, no door looking at `users.role`, the rule table never seeded by a migration, the value and commission defined in ONE function, commission components masked by Orders' own rule, the month fixed at approval and released on return, approval fixing new/repeat and refusing a missing value or incomplete commission, help tied to the pod, an approver acting as salesperson on their own Order, the slice of the rules, the reader's SQL column list equal to `INCENTIVE_ORDER_FACT_COLUMNS`, the registry equal to the migration). These do not run the SQL. **The executed proof is `supabase/tests/incentives_rehearsal_footer.sql`**, run on 29 Nov 2026 against the live schema (project `axgygvxbtujkhgevwzim`) inside a transaction that was rolled back: both migrations, then a real Order with its real payments, seven commission shapes (declared no, a fixed amount, a percentage of each of the four PI figures, no declaration), every door driven as a salesperson, a senior, an approver, a person who may only look and an administrator holding no grant (refused every door), the closed tables refused to a person holding every right, anon refused, append-only history refused even to the owner of the database. Result `REHEARSAL OK`; a read-only look afterwards found no table, row, function or grant left behind. It also caught one real defect (decision 13) before any migration was applied. **Re-run on 29 Nov 2026 (evening) after the amendment**, with the new checks, all executed (none skipped): a pod senior is shown no commission component but does see the order value; the approver sees them; an incomplete commission (said yes, no figure) leaves the value null and is refused at approval; a never-declared commission is flagged but approvable; help refused when no pod exists, for a non-senior, and for a senior who does not lead the junior's pod; the named senior refused as approver; an approver who is the salesperson locked out of their own approved note; the approved month stays put when Finance's payment date is moved afterwards (with triggers switched off inside the rolled-back transaction) and is flagged as drift, and the Order does not appear in its live month; the resolved new/repeat does not follow a changed lead source; a plain viewer's slice of the rules lacks the other structure and any tenure year beyond theirs plus one, while the approver gets the whole rules. The fixture people are chosen not to be the PI's creator, submitter or reviewer and not to hold `view_pi_commission` (a first run showed such a person CAN read it, as designed). Re-run it after any change to either migration:

```powershell
# join the two migrations into one file, then:
node scripts/dev/rehearse-migration.mjs <both-migrations.sql> supabase/tests/incentives_rehearsal_footer.sql <out.sql>
supabase db query --linked --file <out.sql>     # Windows path, MSYS_NO_PATHCONV=1; the last row must say REHEARSAL OK
```

## 11. Open items / next planned work

**Owner decisions, 29 Nov 2026** (they shape piece 2):
1. **Incentives read BOE One's own Orders** (option B), not a separate order list. Nothing is typed twice, and the PI form and the Orders module are NOT changed. What Orders does not hold lives in the incentive module's own per-order record: client kind (the kinds are rule data, kept with the real scheme outside git), new/repeat correction, short payment, and "assisted by" a senior.
2. **The value that counts is the Orders "Product Value"** (products minus discount, `orderListSubtotal` in `src/lib/orders/orderListValue.ts`), **minus the middleman commission**. Fabric, packing, transport and GST never count. Worked example: products 10,00,000, discount 50,000, commission 40,000 gives 9,10,000 (not the other way, which would keep transport in). Short payment, when entered, is a further deduction. The middleman commission is an amount OR a percentage of one of four named PI figures (`order_submission_middleman_commissions`: `gross_product_amount`, `subtotal_after_discount`, `total_before_gst`, `grand_total`), so the reader works the rupee amount out.
3. **The sale's month is the month of the first advance payment Finance has confirmed** (earliest `payment_date` of a verified, active payment allocation to the Order or its source PI). When an old Order has no payment entered, the `orders.confirm_date` Sales typed is used.
4. **The salesperson enters the client kind and "assisted by" on a small incentive screen for their own orders; the owner, as an administrator, verifies and approves it.** What an order counts for until it is approved: see item 7.
5. **Incentives is its own module** (hidden until the owner opens it), not a section of Sales. Accepted 29 Nov 2026 with "Yes, start piece 2", to a plan that stated it as my suggestion.
6. **The first live month is December 2026.** The November Google Sheets history is used only to compare against the system, not paid from it. Accepted the same way.
7. **Until it is approved, an order shows the salesperson a provisional figure marked "not final" and is never paid.** Accepted the same way; screens and payouts (pieces 3 and 4) build it.

**Nothing is owed by the owner to APPLY piece 2.** The six defaults in spec section 14 stand unless he says otherwise (Running counts like On Hold; junior multiplier after the cap; senior earns no percentage on the credit; clawback on; tenure counted on the first of the month; only Accounts/Operations change stage and deductions).

**Decisions of 29 Nov 2026 (evening), on the eight questions the review raised.** The owner told Claude to answer them ("Answer the eight questions") and then to record the answers here ("Yes, record them in the dossier"). The answers are Claude's recommendations, adopted by that instruction: change any of them and this section changes with it. **None of them blocks applying piece 2.** Marked BUILT, NOT BUILT or LATER so nobody assumes more is in the code than is.
1. **Sale's month: the month of the first payment Finance confirmed, fixed when the note is approved** (the owner's own rule of 29 Nov, item 3 above). The order's confirm date is used only when no confirmed payment exists, and then the reader says so (`advance_source`). BUILT in PR #1073. Revisit only if token advances turn out to be common (2 of 19 orders differed between first payment and the month the advance gate was reached).
2. **Orders shipped in lots are paid when the last lot ships and stay in their sale month. An On Hold order stops counting towards the band after 30 days.** LATER (piece 4, the payout layer; the reader already gives `dispatched_on` and the Order's status, and payable must mean status `dispatched`, not "a lot has shipped").
3. **Sample-only orders earn nothing. A joiner's target in the first month is pro-rated by days.** NOT BUILT: the engine gives a joiner a full month's target today, so pro-rating needs an engine change (and a test) before go-live; sample-only needs a marker the reader does not return yet.
4. **The helping senior must lead the junior's own pod AND confirm the help; no help from outside the pod; one senior per order.** The pod tie is BUILT (`incentive_assert_assist`). The senior's confirmation is BUILT in piece 3b (migration `20270901000000`, not yet applied): an unconfirmed or declined help gives the junior no multiplier and the senior no credit.
5. **One salesperson per order in version 1.** A wrong salesperson has to be corrected in Orders (`assigned_to` is not amendable there today), outside this module.
6. **An order not approved by month end counts for the band, earns nothing, is paid in the payout after approval and keeps its sale month. A return or credit note after dispatch becomes an adjustment in the next payout. When a cancellation drops the band, OTHER orders are re-priced only while that month is open; once it is locked only the changed order is adjusted.** LATER (piece 4: month lock, adjustments, payouts).
7. **The approver enters short payment** (BUILT). **The owner fills in the missing joining dates before go-live** (9 of 13 active people have none, and the engine refuses a person without one). **One backup approver is named**, so approvals never wait on a single person (an owner step in Control Center).
8. **Orders from before BOE One (the Google Sheets era) stay in the Sheets. An order counts here when its first confirmed payment falls on or after 1 December 2026.** LATER (piece 3 mapper and piece 4: the cut-off belongs in the rules, not in code).

**Two more decisions of 29 Nov 2026 (evening), for piece 3.** (a) **There is NO fixed pay day.** An incentive is paid when it is ready and the salesperson asks for it, so the screens say "Ready to be paid: ask for it when you want it" and show no date. A request-payment flow, who pays it and how it is recorded belong to piece 4. (b) **The scheme's words stay** (band, cap, credit), each explained in one line on screen and on the How it works page; the owner left the wording to Claude.

**Piece 3b defaults, 29 Nov 2026 (the owner approved the plan: "Yes, build 3b").** (1) A senior who has not answered blocks the approval; there is no timeout. (2) The approver may correct the client kind, new or repeat, and enter short payment on a submitted note before approving (every change is logged by the doors). (3) "Approve all clean" takes only rows with no flag of either kind, shows the list, and asks first; the server re-checks. (4) The earlier-orders count is a name match, a hint only.

**To put it live** (state at 29 Nov 2026, 23:55 IST):
1. DONE: PR #1072 merged 21:22 IST, PR #1073 merged 22:11 IST, production deployment succeeded.
2. DONE: both migrations applied to production at 22:15 IST (see section 4).
3. THE OWNER: apply the private `load-rules.sql` in the SQL editor (the real rules; decision 11). Until then every month reads "not live".
4. THE OWNER: add the missing joining dates (9 of 13 active people have none; the page says so in words) and grant the Incentives permissions in Control Center → Access → Incentives to the people who need them.
5. Merge the piece 3a pull request (no migration, nothing changes for anybody who holds no grant).
6. DONE (29 Nov 2026): PR #1076 merged 23:37 IST; migration `20270901000000` applied 23:41 IST; PR #1077 merged 23:48 IST. Steps 3 and 4 are still the owner's.

Nothing is reachable by staff until step 4: the module is hidden and nobody holds a permission. **Pieces 3 to 6 must keep every real figure out of git** (decision 9).

**Not in the engine, by design or for later:**
- The spec's "junior's full order counts towards own target and band" toggle: the spec does not say what the alternative is, so only the default (full order counts) exists. Ask before adding.
- A per-employee custom cap matrix (spec section 9).
- Payable month, payments, adjustments and clawback (piece 4; the spec's later-dispatch and cancellation-after-payment cases are payout-layer rules; the engine gives the recalculated month and the caller subtracts what was paid).
- When BOE One orders are synced (later): map `ready_for_dispatch` (not a spec stage) and partial dispatch lots (the spec has one Dispatched state).

## 12. Recheck before changing this module

- Re-read the spec and the owner's answers to section 11 first, and run the private real-number check (section 8, decision 9) after touching the engine.
- Before every commit, search the diff for real figures (see decision 9); a public repository cannot take them back.
- `git fetch origin`; read from `origin/main` (the primary checkout can be hundreds of commits behind).
- Before piece 3: the launcher's card list (cards are drawn from a fixed list in `src/app/modules/page.tsx`; a hidden `app_modules` row draws none), `resolveModuleAccess`, the Control Center access screens (`accessCatalog.ts`) now that `incentives` is registered, and dossier 05 (payroll has an `incentive` adjustment category: decide whether a paid incentive ever feeds payroll; the spec puts payroll out of scope).
- Rehearse any change to either migration with the recipe in section 10 before it is applied: the rehearsal found a real defect in this piece.
- Show the owner a finished-looking mock-up of "My Incentive" before building piece 3.
