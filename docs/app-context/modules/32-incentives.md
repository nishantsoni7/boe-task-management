# 32. Sales Incentives (monthly incentive on net order value)

Verified against `origin/main` at `df6c024a` (2026-11-29). **Status: the calculation engine only (PR 1 of 6). No page, route, table, permission, notification or launcher card exists yet.** Nothing imports the engine, so production behaviour is unchanged.

## 1. Purpose & users

- BOE pays its sales team a monthly incentive on top of salary. Today it is worked out in Google Sheets, one sheet per person per month. This module replaces that: it calculates every salesperson's incentive order by order under the owner's rules, shows each person and management the result, keeps the history, and lets the rules change without breaking old months.
- Intended users (spec section 7, none built yet): **Admin** (everything), **Accounts** (view all, enter deductions, record payments, lock months), **Senior** and **Junior** (their own numbers; a senior also sees the junior in their pod, read-only), **Viewer** (reports). Salespeople never see anyone else's incentive.
- **The owner's spec** is `C:\BOE New\HR\Incentive\BOE_Incentive_Module_Spec.md` (v1.0, 29 Nov 2026). It is kept OUTSIDE the repository on purpose: the repository is public and the spec carries individual people's targets. The business rules are decisions of the owner; do not invent them. **The real numbers (rates, per-order caps, band edges, targets, pod values, cut-off date) are NOT in this repository**: see decision 9 in section 8.

## 2. Status at commit df6c024a

| Piece | State |
|---|---|
| 1. Calculation engine + the spec's ten test cases | **Built** (this PR, code only, no SQL) |
| 2. Database, access rules, permissions, hidden launcher card, seed rules | Not built |
| 3. Order entry, CSV import, deductions, stages, My Incentive, order breakdown | Not built |
| 4. Admin dashboard, payouts, payments, adjustments, month locking | Not built |
| 5. Rules editor with versions and impact preview, simulator | Not built |
| 6. Exports, audit log, phone checks | Not built |
| Later: BOE One order sync, notifications | Not built |

Owner agreed on 29 Nov 2026 to start with piece 1. The answers to the open questions in section 11 are not yet given.

## 3. Pages and API routes

None yet.

## 4. Database

None yet. Planned (spec section 6): employee incentive profile, pods, custom targets, client types, orders, deductions, credits, rule versions, month results, payout lines, payments, audit log. Decisions already taken for it: money as integer paise (`bigint`), rates as basis points, every configuration table versioned by effective-from month, writes through `SECURITY DEFINER` functions.

## 5. Permissions & access

None yet. Plan: a new permission module, **nobody holds it by default**, grants per employee (never role inheritance, see dossier 09), a self-service `/my-incentive` pinned to the signed-in person (as `/my-payroll` is), and the launcher card hidden until the owner opens it.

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
- **Not the engine's job:** dispatch month, what is payable now, what has been paid, adjustments and clawbacks. An order's sales month fixes its band, cap, target and tenure for ever; when it is paid is the payout layer's decision (piece 4).

## 7. Key components & lib files

- `src/lib/incentive/types.ts` — every shape in and out; units stated at the top.
- `src/lib/incentive/engine.ts` — `calculateMonth` plus the exported helpers `structureFor`, `tenureYearFor`, `completedMonths`, `targetFor`, `bandFor`, `netOrderValue`, `creditNetValue`, `salesMonthOf`, and `IncentiveInputError`.
- `src/lib/incentive/exampleRules.ts` — a FICTIONAL rule set (`EXAMPLE_RULES`) for tests and demos, same shape as a real one, every figure invented. Not the owner's scheme; never "correct" it towards the real one.
- `src/lib/incentive/engine.test.ts` — the tests.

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

## 9. Known traps, gotchas, unfixed defects

- `tsx --test` does not type-check. Run `npx tsc --noEmit` as well (it caught a real error in this PR).
- `tsconfig` targets ES2017: no BigInt literals (`10n`); use `BigInt(10)`.
- The caller must pick the **rule version by sales month**, not by today's date, or an old month changes when the rules do.
- An employee on the older structure cannot be in Year 2 in a sales month this long after the cut-off (everyone on it has served more than two years by then), so the engine test for "the other structure" uses the admin override. This is correct, not a bug.
- Do not "simplify" the BigInt arithmetic to `number`; the exactness only matters on very large orders, so it would pass every ordinary test and fail in production later.
- The spec file, and every real figure in it, stay outside the repository on purpose (decision 9). Do not copy them in, not even as a "just an example" in a comment.
- A mutation check found that no test failed when a senior wrongly earned a percentage on a credit: in the spec's own case the credit is fully used up by the target, so it earns 0 either way. A test where the credit sits after the target now covers it. When adding a rule, check a test can fail for it.

## 10. Tests that guard it

`src/lib/incentive/engine.test.ts`, 54 tests on the FICTIONAL rule set: ten scenarios that mirror the spec's ten cases (target crossing and caps, the other structure, target not met and no carry-forward, custom target and the top band, assisted order with the senior's credit, band edges, later dispatch, cancellation after payment, tenure and structure, net value), plus rounding, a 100-crore order, each pod setting, ordering and ties, stage flags, custom-target windows and every input error. Every result also passes an invariant check (lines add up, no incentive above the cap, target used equals what lines absorbed). Mutation-checked: five deliberate bugs (band edge, rounding, target absorption, a senior earning on a credit, the junior multiplier) each fail the suite.

```powershell
npx tsx --test src/lib/incentive/engine.test.ts
```

The same ten cases with the owner's real numbers run privately (decision 9) and passed on 29 Nov 2026. Re-run that check after any change to the engine; it is the only place the real figures are proven.

## 11. Open items / next planned work

**Owner decisions, 29 Nov 2026** (they shape piece 2):
1. **Incentives read BOE One's own Orders** (option B), not a separate order list. Nothing is typed twice, and the PI form and the Orders module are NOT changed. What Orders does not hold lives in the incentive module's own per-order record: client kind (the kinds are rule data, kept with the real scheme outside git), new/repeat correction, short payment, and "assisted by" a senior.
2. **The value that counts is the Orders "Product Value"** (products minus discount, `orderListSubtotal` in `src/lib/orders/orderListValue.ts`), **minus the middleman commission**. Fabric, packing, transport and GST never count. Worked example: products 10,00,000, discount 50,000, commission 40,000 gives 9,10,000 (not the other way, which would keep transport in). Short payment, when entered, is a further deduction. The middleman commission is an amount OR a percentage of one of four named PI figures (`order_submission_middleman_commissions`: `gross_product_amount`, `subtotal_after_discount`, `total_before_gst`, `grand_total`), so the reader works the rupee amount out.
3. **The sale's month is the month of the first advance payment Finance has confirmed** (earliest `payment_date` of a verified, active payment allocation to the Order or its source PI). When an old Order has no payment entered, the `orders.confirm_date` Sales typed is used.
4. **The salesperson enters the client kind and "assisted by" on a small incentive screen for their own orders; the owner, as an administrator, verifies and approves it.** What an order counts for until it is approved is not decided yet (see below).

**Owner answers still owed:** (a) a new "Incentives" module, or a section inside Sales; (b) which month goes live first, and whether the November Google Sheets history is imported; (c) what an order that is not yet approved does (counts provisionally and shows "awaiting approval", or does not count at all). The six defaults in spec section 14 stand unless he says otherwise (Running counts like On Hold; junior multiplier after the cap; senior earns no percentage on the credit; clawback on; tenure counted on the first of the month; only Accounts/Operations change stage and deductions).

**Piece 2 must get the real rule version into the database WITHOUT committing it** (decision 9): a migration with the real figures in it would publish them. Options to settle with the owner before writing it: the migration creates empty tables and the owner applies a private SQL file from the private folder; or the real values are typed through the rules editor (piece 5, which would then have to come first). Do not seed the real scheme from a committed file.

**Not in the engine, by design or for later:**
- The spec's "junior's full order counts towards own target and band" toggle: the spec does not say what the alternative is, so only the default (full order counts) exists. Ask before adding.
- A per-employee custom cap matrix (spec section 9).
- Payable month, payments, adjustments and clawback (piece 4; the spec's later-dispatch and cancellation-after-payment cases are payout-layer rules; the engine gives the recalculated month and the caller subtracts what was paid).
- When BOE One orders are synced (later): map `ready_for_dispatch` (not a spec stage) and partial dispatch lots (the spec has one Dispatched state).

## 12. Recheck before changing this module

- Re-read the spec and the owner's answers to section 11 first, and run the private real-number check (section 8, decision 9) after touching the engine.
- Before every commit, search the diff for real figures (see decision 9); a public repository cannot take them back.
- `git fetch origin`; read from `origin/main` (the primary checkout can be hundreds of commits behind).
- Before piece 2: the latest migration timestamp, the permission registry (`src/lib/permissions/modules.ts`), the launcher card list, `resolveModuleAccess`, and dossier 09 and 05 (payroll has an `incentive` adjustment category: decide whether a paid incentive ever feeds payroll; the spec puts payroll out of scope).
- Show the owner a finished-looking mock-up of "My Incentive" before building piece 3.
