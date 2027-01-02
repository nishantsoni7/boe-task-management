# 05 - Payroll

Verified against checkout `852e0493`. Part of "Attendance & Payroll" (03 Attendance feeds it; 06 BOE Credits adds a settlement line; 07 covers employee issues). The code is authoritative: `src/lib/payroll/rules.ts` + `settings.ts` supersede `docs/Module Docs/PAYROLL_RULES_V1.md` (marked superseded); current prose is `docs/Module Docs/PAYROLL_ATTENDANCE_RULES.md`.

## 1. Purpose & users

- Turns each employee's month of attendance into gross salary, attendance deductions, adjustments, a settlement (carry-forward, payment, closing balance) and a payslip; supports admin correction, locking/unlocking, deletion of test periods, a salary-processing report with WhatsApp text, and an employee self-service payslip.
- **Admin**: all `/payroll/*` and `/api/payroll/*` management (generate, correct, adjust, settle, lock, unlock, delete, settings, participation, reports). Admin only; no Control Center grant widens it.
- **Who gets My Payroll at all** is `app_modules.payroll`, a list of people edited in Control Center > Staff experience > Own payslips (24 Dec 2026).
- **Employee**: `/my-payroll` and `/my-payroll/[periodId]` (own payslip; mark as reviewed; raise an issue; apply/redeem BOE Credits, see 06), and `/payroll/how-it-works` (the only `/payroll` route an employee may open).
- **Manager role**: no payroll access.

## 2. Status at commit 852e0493

| Capability | Status |
|---|---|
| Idempotent period creation, generation, regeneration, out-of-date detection | Shipped |
| Central Payroll Settings (append-only, per-period snapshot) | Shipped (`/payroll/settings`) |
| Whole-rupee money rule | Shipped |
| Attendance correction on payslip page | Shipped |
| Adjustments with categories, void instead of delete | Shipped |
| Settlement (carry-forward, payment, closing balance) | Shipped |
| Lock / Unlock (with audit events) | Shipped |
| Controlled permanent deletion (`delete_payroll_period`) | Shipped |
| Salary report + WhatsApp text | Shipped |
| Salary Sheet CSV download for the accounts department (`prepareSalaryCsv`) | Shipped 2026-11-06 (PR #630 as 028e4f21); no SQL. Not yet opened signed in on real October figures. See "Salary Sheet CSV" at the end |
| Company-paid leave (earned paid leave absorbs earliest item) | Shipped |
| Holiday half-day | Shipped |
| Month-end rule + attendance-ack lock gate | Shipped in code (needs migration `20270215000000`, see 03) |
| Participation (exclude members) | Shipped |
| Half a paid leave stored on a payslip (11-15 days present) | Engine always did it; the DATABASE could not hold it until `20270604000000` (columns now `numeric(3,1)`). Apply state: see CHANGELOG |
| Ask About Your Salary (LLM Q&A on How Payroll Works) | Shipped; needs `ANTHROPIC_API_KEY` else reports `configured:false` |
| Per-result locking, payslip approval workflow, payroll audit history | NOT BUILT (roadmap; `payroll_results.status` is always written `'draft'`; period-level lock is the only lock) |
| Salary advances recovered in monthly EMIs (`/payroll/advances`) | LIVE 2027-01-02 (#1497), `20271102000000` applied. Settling a balance, the history and the employee's own balance: branch `feat/payroll-advances-settle`, `20271105000000`. See "Salary advances" at the end |
| Overtime, tax/PF, bonuses calculation | Deliberately NOT calculated (bonuses arrive as adjustments) |

## 3. Pages and API routes

### Pages (admin, `PayrollGuard` in `src/app/payroll/layout.tsx`)
`/payroll` (Payroll Runs; create period, generate, lock/unlock/delete, participation), `/payroll/results/[periodId]` (run), `/payroll/results/[periodId]/pay` (Pay and close), `/payroll/results/[periodId]/[employeeId]` (payslip detail; page not popup; correction + settlement + issue review), `/payroll/results/[periodId]/salary-report`, `/payroll/monthly-review` + `/[userId]` (Payroll Monthly Preview, read-only engine run), `/payroll/settings`, `/payroll/advances`, `/payroll/credits` (06), `/payroll/how-it-works`, `/payroll/notifications`. Guard states: manager / guide_only / denied / unknown; guide-only users are bounced to `/my-payroll` from every route except `PAYROLL_GUIDE_PATH`.
### Pages (employee) `/my-payroll`, `/my-payroll/[periodId]`.

### API (`src/app/api/payroll/`)
| Route | Verbs | Auth |
|---|---|---|
| `periods` | GET, POST | `requireAdmin` for GET (header comment saying Custom members may read is STALE); POST inline admin check; idempotent: returns existing non-locked period (200), 409 if locked |
| `generate` | POST | admin; 422 locked; 422 `payroll_month_in_progress`; body `payroll_period_id`, optional `employee_ids`, `recalculate_with_current_settings` |
| `attendance-correction` | POST | admin (shared `applyAttendanceCorrection` service) |
| `adjustments` | GET, POST | admin; refuses locked month |
| `adjustments/[id]` | DELETE | admin; VOIDS (status `cancelled`+reason/actor/time), refuses locked month |
| `advances` | GET, POST | `requireAdmin`; the ledger and the payroll people; records an advance and its EMIs |
| `advances/[id]` | PATCH | `requireAdmin`; `skip` one EMI, or `cancel` before any EMI is deducted |
| `settlement` | PATCH | `requireAdmin`; actions `carry_forward` (override/reset) and `payment` (record/correct/clear); never calls the engine; locked -> 422 and DB trigger |
| `payments` | POST | `requireAdmin`; records several unrecorded payments on one date (`recordPayments.ts`); per-person `problems` in the answer; locked -> 422 |
| `lock`, `unlock` | POST | admin; lock refuses while a payment is unrecorded; unlock needs a non-blank `reason` |
| `delete` | GET (facts), POST | `requireAdmin` |
| `settings` | GET, PUT | `requireAdmin` |
| `participation` | GET, PATCH | admin only (returns salaries) |
| `results`, `results/detail`, `monthly-review`, `monthly-review/detail`, `salary-report` | GET | `requireAdmin` |
| `rules` | GET | any signed-in employee; the saved rule numbers alone (no author, no history, nobody's pay) |
| `my-result` | GET | any authenticated user, pinned to own rows (caller id from token; no employee_id parameter) |
| `my-result/review` | POST | own result; 422 when the period is locked |
| `ask` | POST | any authenticated user; reads NO payroll record (rules-only grounding) |

## 4. Database

### Tables (defining migration)
- `payroll_periods` (`20260611_create_payroll_periods.sql`; `20260616` adds 'generated'; `20260618` lock metadata): `status` CHECK `draft|generated|locked`; UNIQUE `(payroll_month, payroll_year)`; `settings_snapshot jsonb` nullable (`20260828000000`, no backfill); `locked_at/locked_by` never cleared by unlock.
- `payroll_results`, `payroll_deduction_lines` (`20260612000000`; engine fields `20260614`; `20260617` `employee_reviewed_at`), `payroll_generation` (`20260615`): results store `gross_salary`, `total_deductions`, `net_salary`, `days_present` numeric(4,1), `pending_adjustment_total` (engine-time snapshot), etc. Deduction lines cascade from results; `is_overridden/override_reason` are dead columns. Lines are deleted and recreated on every regeneration.
- **Paid-leave columns.** `payroll_results.paid_leave_available` and `paid_leave_used` were `smallint` ("always 1 in Phase 1", `20260612000000`); `20270604000000` makes them `numeric(3,1)` like `days_present`, because the rules award 0.5 for 11-15 days present. Existing 0 and 1 are kept. `half_day_count` and `working_days_in_month` stay `smallint` (whole counts).
- `payroll_pending_adjustments` (`20260612000000`, `20260636` adds `adjustment_type` addition|deduction and always-positive amount, `20260809000000` repair, `20260826000000` void columns, `20260829000000` `adjustment_category` + direction CHECK). Status pending|applied|cancelled; `applied_in_period_id` stamped on generation.
- `payroll_settlements` + `payroll_settlement_events` (`20260826000000`): carry-forward (with source period and proposed vs override + reason), `amount_paid` (NULL = not recorded; 0 = recorded), BEFORE INSERT/UPDATE/DELETE lock guard `payroll_settlements_lock_guard` reads the period status. Totals are COMPUTED at read time and never stored.
- `payroll_settings` (`20260828000000`): append-only (trigger `payroll_settings_no_update` blocks UPDATE/DELETE even for service role), newest row active, admin-only RLS, no employee policy; seeded with one row that must equal code defaults (guarded by `settingsMigrationSeed.test.ts`).
- `payroll_period_status_events` (`20260811000000`): append-only lock/unlock trail (one SELECT policy, zero write policies, no immutability trigger on purpose so tests can delete periods).
- `payroll_deletion_audit` (`20260830000000`): NO FK to periods on purpose; counts only, never amounts; admin SELECT only.
- `payroll_holidays` (see 03; trigger `payroll_holidays_lock_guard` refuses a write in a month whose period is locked, `20270921000000`, APPLIED 2026-12-07 11:52 IST). `attendance_day_corrections` (03).
- `payroll_lock_attendance_acknowledgements` (`20270215000000`, see 03).
- Credits tables (06) reference `payroll_periods`.

### Key functions
- `delete_payroll_period(...)` SECURITY DEFINER, EXECUTE revoked from anon/authenticated (service role + postgres only); actor passed as parameter and verified admin; refusals: locked, payment recorded, result locked, generation running, non-zero carry-forward dependency, identity mismatch (month/year must match id), credits in use (Phase 1D). Detaches (not deletes) `attendance_day_corrections.payroll_period_id` and returns adjustments to `pending`; NULLs zero-value carry-forward pointers.
- `lock_payroll_period_with_attendance_ack(...)` (03).
- RLS (`20260812000000_attendance_payroll_isolation.sql`, applied 2026-08-03): own-row SELECT (`employee_id = auth.uid()`) on results; deduction lines and periods derive ownership through results; admin keeps `FOR ALL`. Before this, every employee could read every salary. No views, materialized views or security-definer functions touch payroll except the ones above. No payslip storage bucket.
- Apply-state (from memory, unverified here): 20260807-09, 20260811, 20260812, 20260826 (in use by the 2026-08-10 settlement summaries), 20260827-30 all applied; `payroll_settings.settings_snapshot` is NULL for the three legacy periods (May/June/July 2026 era) - legacy periods resolve to `LEGACY_PAYROLL_SETTINGS`.

## 5. Permissions & access
- Admin = `users.role = 'admin'` re-asserted in every route (no module key). Controls: `canCorrectAttendance`, `canUnlockPayroll`, `canDeletePayrollPeriod` (admin only; "Control Center Payroll membership never granted generate/lock/unlock/delete").
- Control Center `payroll` module visibility governs only whether employees see the self-service card; `hidden` closes everything.
- Employee reads go through `/api/payroll/my-result` (service role pinned to caller id) and RLS own-row policies; no client component reads `payroll_*` directly.
- An employee sees a payslip as soon as the period is `generated` (employee review window) - not only after locking.
- `monthly_salary`/`payroll_notes` are column-privilege protected on `users`; the payroll participation API is deliberately not opened to Custom members because it returns salaries.
- Notifications: `attendance_payroll` category feed (no admin-only gate; `ADMIN_ONLY_CATEGORIES = []`).

## 6. Business rules (exact)

### Salary basis
- Per-day rate = monthly salary / **26** (`PER_DAY_DIVISOR`; PAYROLL_RULES_V1 says 30 - wrong). Per-hour rate = per-day / **8.5**. Half day = **0.5** of a day. Working days = every calendar day except Sundays, company holidays (full-day) and dates before `joining_date`.
- Missing punch = flat **2 h**. Late arrival/early departure: 0-15 min free, then round UP to 30-minute blocks at 0.5 h each. Classification bands and schedule: see 03 section 6. `half_day_fraction`, thresholds, schedule, paid-leave bands are ALL in `PayrollSettings` (editable), defaults built from the old constants.
- **Whole rupees**: each LINE is rounded as built (`roundRupees`, half-up AWAY from zero; `Math.round(-10.5)` would be -10); every total = SUM of rounded lines (`sumRupees` throws on non-integer). Three 1 h late lines at 117.647 = 354, not 353. Settlement does NOT round on read (pre-rule months stay as stored).
- A month with `days_present = 0` pays 0 (salary after attendance floored).

### Paid leave ("first paid leave is on the company")
- Earned from days present in the same month: **>=16 days -> 1**, **11-15 -> 0.5**, **<=10 -> 0** (`PAID_LEAVE_TIERS`, editable bands; `MAX_PAID_LEAVE_BANDS = 12`; settings parser rejects duplicate `min_days_present` and non-monotonic bands). Recomputed from attendance every run, so regeneration/corrections cannot spend it twice. No separate counter exists and none must be added.
- Spent on the EARLIEST item by attendance date, in order (`applyLeaveAbsorption`, one stage per month, the first that fits): (1) one absent day, needs a whole leave; (2) 2 half days (`half_days_per_paid_leave`), whole leave; (2b) one half day against a 0.5 allowance; (2c) **a 0.5 allowance with no half day takes HALF of the earliest absent day** (added 17 Nov 2026, #869 `e055668f`; before it a half leave could not touch an absence and went to late lines, one employee's October 2026 payslip: Rs 407 saved instead of Rs 692); (3) up to 8.5 h (`hours_per_paid_leave`) of late/early/missing-punch/short-hours lines, the EARLIEST by date first, reached only when nothing above applies (changed 2026-12-07; it was all-or-nothing, so a month with more hours than one leave covers lost the leave). Lines that fit are zeroed (`waived_by = 'paid_leave'`); the one that straddles the end of the allowance is PART-covered: `hours_deducted` and `amount_deducted` are what is left, `explain.gross_amount` the whole line, the same `waived_by` + charge > 0 mark as 2c (note "Part covered by company paid leave", `partCoveredNote`). `LeaveState.hourly_hours_covered` carries the budget. The leave is spent whole whenever any hourly line exists. Absorbed lines stay visible at Rs 0 with `waived_by = 'paid_leave'` ("Paid Leave - Company Paid"); BOE Credits coverage uses `waived_by = 'boe_credits'`.
- **Part-covered day (2c).** The earliest absent day stays an absent day (still in `days_absent` and `remaining_absent_days`; `LeaveState.absent_day_leave_cover = 0.5`). Its line carries `waived_by = 'paid_leave'` AND a charge: `amount_deducted = roundRupees(per_day_rate x 0.5)` (Rs 692 at Rs 36,000), `hours_deducted` 4.25, `explain.gross_amount` the whole day (Rs 1,385), so the popup shows `- (gross - charged)` = Rs 693. **`waived_by = 'paid_leave'` with `amount_deducted > 0` means part-covered** (`isPartlyCoveredByPaidLeave`, `deductionExplanation.ts`); the row keeps the name Absent with the note "Half covered by company paid leave". BOE Credits are refused on that day (`part_company_paid`) and a stored redemption on it is reversed by the existing reconciliation.
- **A waiver means "on time" (2026-12-07).** Under `day_treatment = auto`, a ticked "Waive early exit" classifies the day as if the person left at the schedule's end (18:30, or the working half's end on a half-day holiday); "Waive late arrival" as if they arrived at the schedule's start (`punchesAsIfWaivedWereOnTime` in `engine.ts`). Only a complete, ordered pair is adjusted; a missing punch is not. The adjusted times feed the classifier only: the day still shows the real punches. Before this a waiver only dropped the line, so a 10:19-16:06 day (4h47 after lunch, under the 5 h a present day needs) stayed a half day.
- Forced `day_treatment`: `'full_day'` = zero charge; `'half_day'`/`'absent'` still raise the aggregate day charge unless absorbed.

### Settings and snapshot
- `settingsForPeriod`: period with snapshot -> its snapshot; DRAFT without snapshot -> adopts active settings; GENERATED without snapshot -> `LEGACY_PAYROLL_SETTINGS`, never today's. `pinSettingsToPeriod` writes the snapshot BEFORE the first employee is calculated; an existing pin is KEPT unless `recalculate_with_current_settings: true` (so a correction can't smuggle in a settings change). That flag is reachable from the Payroll Runs row of a GENERATED month (admin only): the secondary icon "Regenerate with today's rules" (`regenerate_today` in `periodActions.ts`, confirm first, then `handleGenerate(period, true)` in `page.tsx`). The plain "Regenerate Payroll" still keeps the pin. Added 2026-12-07 so a changed Payroll Rules value (e.g. "Present (short hours) needs") can reach a month already generated; locked months still need Unlock first. Correction route also uses `settingsForPeriod` (previously used defaults).

### Settlement (`src/lib/payroll/settlement.ts`, pure)
```
salary_after_attendance = gross - total_deductions        (0 if days_present = 0)
net_adjustments         = carry_forward + other_adjustments (pending_adjustment_total)
boe_credit_addition     = active application's credit_amount_snapshot (>=0) or 0
salary_payable          = salary_after_attendance + net_adjustments + boe_credit_addition   (may be negative)
closing_balance         = salary_payable - amount_paid     (NULL until a payment is recorded)
```
- NEVER build settlement on `net_salary` (it already contains adjustments, is clamped at 0, and carries no carry-forward). Unknown payment is NOT zero. A month whose payment is unrecorded carries NOTHING forward. The preceding period is the previous period in the PAYROLL SEQUENCE (if June never ran, July's predecessor is May).
- Carry-forward is materialised during generation; manual override (reason required, proposed amount kept) and recorded payment survive regeneration. Recording a payment never reruns attendance.
- List columns "Net Payable" (My Payroll / Payroll Runs) stay the engine figure; Salary Payable is stated on the payslip, settlement route, report/WhatsApp.
- **Review credits on the payslip (display only).** The detail payload (`buildResultDetailPayload`, both readers) carries `review_credits` from `src/lib/payroll/reviewCredits.ts`: the employee's approved reviews of the PAYROLL month (`boe_credit_review_rewards.review_month`, the IST month of submission), one row each with its credit, then earned / applied to this salary / spendable now and the month's target sentence. `ReviewCreditsCard` renders it under Salary Calculation and Adjustments for admin AND employee. Null (no card) when the month has no review credit or the read fails (logged, the payslip still opens). It never feeds `computeSettlement`: the addition is still only the stored application, and credits reach salary only when the employee applies them (06). TRAP: the block deliberately holds no "applied" figure. The employee page refreshes `settlement` and `credits` in place after Apply / Change / Remove but not the rest of the payload, so the card reads "Applied" from `settlement.credits` and the live balance via `withLiveSpendable(block, data.credits?.spendable_credits)`; a copy inside the block would go stale until a reload. The pure code is `reviewCredits.ts`; the database read is `reviewCreditsStore.ts` (the settlement / settlementStore split, so the browser bundle imports no credits service).
- WhatsApp text prints Gross, Attendance Deduction, Salary to be Booked, Advance, Amount Payable (no day counts, never `amount_paid`). Advance = signed sum of the report's own itemised adjustment lines (`pending_adjustment_total` is a generation-time SNAPSHOT, stale after later adjustments). Preview/Copy text ends at Salary payable too (2027-01-02).

### Adjustments
- Categories: additions `previous_salary_pending, incentive, bonus, reimbursement, other_addition`; deductions `advance_recovery, other_deduction`; direction enforced by API and a DB CHECK. Amount stored positive; `toSignedAdjustment` converts. Month-scoped (`payroll_month/year`) and stamped `applied_in_period_id` on generation; a second run re-reads rows applied by the same period.

### Period lifecycle
- `draft -> generated -> locked`; `locked -> generated` via Unlock (reason mandatory; status moved FIRST, audit row second, revert to locked if the audit write fails; conditional `.eq('status','locked')` makes double-submit a 409). Lock only from `generated`. Locked period: no regeneration, no correction, no adjustment/settlement write (route 422 + DB trigger for settlements), no employee review, no credit changes.
- **Month-end rule** (`periodCompletion.ts`): generate, correct, or lock only from 00:00 IST on the 1st of the next month (`422 payroll_month_in_progress`). Payroll Monthly Preview trims the in-progress month to yesterday via engine option `calendarThrough`. Write paths never pass it.
- **Lock gate** (`lockPeriod.ts`): a payslip with no recorded payment -> 422 `payments_not_recorded` (2027-01-02). Then: no open attendance items -> plain lock. Open items -> 409 `attendance_unresolved` (counts, employees, sha-256 fingerprint of open events); retry with `attendance_acknowledgement:{fingerprint, reason}`; stale -> 409 `attendance_ack_stale`; unreadable review -> 503 `attendance_review_unavailable` (retryable, nothing locked); blank reason -> 400.
- Deletion refused while credits are in use against the period.

### Generation behaviour
- Per-employee fetches in parallel; skipped reasons `period_locked`, `employee_inactive`, `no_salary_configured`; `payroll_active = false` employees never reach the engine ("every employee named is excluded" -> 422). Settlement materialised non-fatally; credits coverage reconciled before the result is written.
- `GET /periods` `out_of_date` = MAX(`attendance_records.updated_at`) in the month > last generation `completed_at` (paged reads), OR `adjustments_waiting`: a `pending` adjustment for that month belongs to somebody who already has a payslip (`periodsMissingAdjustments`, 2027-01-02). Employee count comes from `payroll_results`, not the last run (a one-employee correction regeneration once showed 1 instead of 12).

## 7. Key components & lib files
- `src/lib/payroll/`: `engine.ts` (972 lines; `generatePayrollForEmployee`, `classifySingleDay`, `applyLeaveAbsorption`, `buildFinalDeductionLines`), `rules.ts`, `settings.ts`, `settingsStore.ts`, `store.ts`, `settlement.ts`, `settlementStore.ts`, `money.ts`, `adjustments.ts`, `adjustmentCategories.ts`, `corrections` (`correctionRules.ts`, `correctionContext.ts`, `attendanceCorrectionService.ts`), `lockGuard.ts`, `lockPeriod.ts`, `periodCompletion.ts`, `unlockRules.ts`, `deletionRules.ts`, `periodActions.ts`, `creditCoverage.ts`, `halfDayHoliday.ts`, `participation.ts`, `paidLeaveBands.ts`, `resultDetailPayload.ts`, `reviewCredits.ts` + `reviewCreditsStore.ts` (+ `src/components/payroll/ReviewCreditsCard.tsx`), `resultTabs.ts`, `deductionExplanation.ts`, `salaryReport.ts`, `askGrounding.ts`.
- Pages/components: `src/app/payroll/{page.tsx,CreatePeriodModal,DeletePayrollModal,ParticipationModal,UnlockPayrollModal,PayrollRowActions}`, `src/app/payroll/how-it-works/{page,guideContent.ts,GuideVisuals}` (every number from the saved settings through `GET /api/payroll/rules`), `src/components/payroll/PayrollModal.tsx`, `src/components/layout/attendancePayrollNav.tsx`.

## 8. Decisions made and why
- Settings are data pinned to the period so an edit never restates a closed month; legacy periods use the historical constants.
- Rules statement lives in code (`rules.ts`), not docs; explanatory UI is generated from it.
- Whole-rupee lines (totals always add up).
- Entire 2-5 h band is a half day (monotonic cost). OPEN owner decision: a) retire `threshold_half_day_hours`, b) raise presence floor to 3.75 h, c) give 2-3.75 h its own fraction. Do not change unilaterally; get it in writing.
- Deletion exists for pre-July-2026 test periods that employees would read as real salary; never to hide a calculation defect (regenerate instead).
- Excluded members keep imported history; exclusion hides from calculation and counts only.
- Month-end rule has no bypass (no final-settlement path exists; `users.exit_date` unused by engine).
- Unlock target is `generated` (no new status).
- A payroll issue = report only (07). An approved ATTENDANCE issue or late/early request changes the salary (07 section 6a): `excused_late_minutes` / `excused_early_minutes` on the day's correction make the engine charge only the minutes not approved (`clockLine` in `engine.ts`; `explain.approved_minutes`). `uses_machine_punches = true` means the correction does not replace the punches. `dayChargeBeforeLeave` is the figure shown before and after.

## 9. Known traps / gotchas / unfixed defects
- **A whole-number column cannot hold what the engine produces.** Until `20270604000000` a payslip in the 11-15 days-present band could not be saved (`22P02 invalid input syntax for type smallint: "0.5"`). First hit for October 2026: two employees with 15 and 14 days present were left off the run. Before adding or changing an engine output, check the column type that stores it; `halfPaidLeaveColumns.test.ts` guards these two.
- **Generation keeps who failed, not why.** `payroll_generation.failed_employee_ids` holds the ids and a count; the error text only goes back in the HTTP response of that one call. A failed employee has no result and no recorded reason (see section 11).
- **A correction is undone when the payslip cannot be saved.** `applyAttendanceCorrection` saves the correction, then regenerates that employee's payslip; if that write fails the correction is deleted ("Nothing was changed"). Before `20270604000000` this meant days could not be corrected one at a time through the 11-15 band (14 to 15 present days).
- `net_salary` is clamped and excludes carry-forward/credits: never use it as "payable".
- `pending_adjustment_total` is a generation-time snapshot: stale after any later adjustment.
- `payroll_pending_adjustments`: before the 20260809 repair the `adjustment_type` columns were recorded-as-applied but missing; and `fetchPendingAdjustments` had read signed amounts (a deduction increased net) and had no month scope. Both fixed; keep `src/lib/payroll/adjustments.ts` as the only conversion.
- Settlement locks: a locked fixture cannot be populated or cleaned (BEFORE trigger); build generated, lock last, unlock before cleanup. July 2026's 11 settlements point at June with carry-forward 0.00 (zero pointers are NULLed on delete; non-zero blocks it).
- Regenerating periods without `settings_snapshot` (May/June 2026) stamps TODAY's settings onto them.
- Unlock/deletion/month-end comments drift: `correctionRules.ts` still says "no unlock workflow"; `periods/route.ts` header says Custom members may GET; `PAYROLL_RULES_V1.md` says /30 and a flat 1 leave/month; `engine.validate.ts` scenario S18 expected 0.25 h for 10:30 (engine and rules say 0.5 h; historic baseline failure).
- Dead columns `payroll_deduction_lines.is_overridden/override_reason`.
- `CHECK (btrim(x) <> '')` does not reject tabs/newlines (use `x ~ '\S'`); `E'...'` escape strings in migrations can be altered in transit.
- PowerShell round-trips corrupt UTF-8 repo files; Git Bash heredocs eat backslashes in generated regex; `sed -i` converts CRLF files to LF.
- `db push` from a worktree whose `supabase/config.toml` has `[db.migrations] enabled = false` silently no-ops ("Remote database is up to date"). That setting is local-test-only.
- `src/lib/payroll/settlementPolicy.test.ts` earlier had a fake client missing `.is`, silently hitting the degraded branch (23/23 green); fake query builders must model every operator the production query uses.
- Payroll delete suite: cleanup runs in `beforeEach` as well as `afterEach` (self-healing); year-2999 fixtures leak through `payroll_pending_adjustments` and `payroll_deletion_audit` (no FK) - clean by `payroll_year` first. Fixture periods are briefly visible on the real dashboard while the suite runs.
- `ASK` feature depends on `ANTHROPIC_API_KEY`; absent -> honest disabled state, never a canned answer.
- Paid-leave gaps of the same family, NOT fixed (owner decides): a full 1.0 leave with exactly one half day and no absence leaves the half day charged (stage 2 needs two); stage 3 is no longer all-or-nothing (2026-12-07, see above); the settings screen accepts leave bands up to 31 days in 0.5 steps but the engine spends at most ONE absent day. `engine.validate.ts` (manual script, not in `npm test`) S10 was updated for 2c; 9 other scenarios in it fail on main too (stale, pre whole-rupee expectations) and were left alone.
- Open policy gaps: leavers (`exit_date`) charged as absent after exit; no per-day cap for a confirmed 19:00 arrival + missing punch-out (~11 h).

## 10. Tests that guard it
Run all: `npx tsx --test "src/**/*.test.ts" "src/**/*.test.tsx"`; payroll only: `npx tsx --test src/lib/payroll/*.test.ts`. Live-DB suites skip without a test DB (`skipLiveDbSuite`; `REQUIRE_LIVE_DB_TESTS=1` to enforce); never run two suites concurrently.
- Engine/rules: `engine.{corrections,missingPunch,rounding,companyPaidLeave,creditRedemption,halfLeaveAbsentDay}.test.ts` (the last replays one employee's October 2026 punches: Rs 21,874 deductions, Rs 14,126 after attendance), `halfPaidLeaveColumns.test.ts` (the engine's 0.5 against the latest column type; the executed proof is `supabase/tests/payroll_half_paid_leave_pglite.mjs`, run by hand with a PGlite folder, not in `npm test`), `rulesSource.test.ts`, `settings.test.ts`, `settingsSnapshot.test.ts`, `settingsMigrationSeed.test.ts`, `paidLeaveBands.test.ts`, `money.test.ts`, `halfDayHoliday*.test.ts`, `periodCompletion.test.ts`, `staleRecalculation.test.ts`.
- Review credits card: `reviewCredits.test.ts` (builder, IST day, reversals, hundredths, live spendable, wording; the reader through a fake that applies eq/in), `resultDetailPayload.reviewCredits.test.ts` (both readers get the block, the settlement is identical with and without it, a failed read drops only the card), `src/components/payroll/ReviewCreditsCard.test.tsx` (what a reader sees, "Applied" follows the settlement, admin-only line).
- Settlement/reports: `settlement.test.ts`, `settlementPolicy.test.ts`, `salaryReport.test.ts`, `adjustments*.test.ts`, `resultTabs.test.ts`, `resultDetailPayload.stale.test.ts`, `deductionExplanation.test.ts`, `generatedAt.test.ts`, `src/app/api/payroll/{salaryReportAuth,monthlyReviewConsistency (pins engine-call arg list),settlementAuth}.test.ts`.
- Lifecycle: `unlockRules.test.ts`, `deletionRules.test.ts`, `periodActions.test.ts`, `correctionRules.test.ts`, `correctionContext.test.ts`, `src/app/payroll/PayrollRowActions.test.tsx`, live-DB: `src/app/api/payroll/{periods,delete,unlock}/route.test.ts` (sandbox years 2999/2996/2998).
- Guide/access: `src/app/payroll/how-it-works/guide.test.tsx` (asserts described bands against the classifier's behaviour), `payrollGuideAccess.test.ts`, `askGrounding.test.ts`.
- Security: `src/lib/security/attendancePayroll*.test.ts`.
- Migration-ledger tests (about 10-13 files) pin the migration list; since #327 use `assertNamedSuccessors`.

## 11. Open items / next planned work
- After the half-leave change ships: the owner decides when to Generate October again (it restates every payslip in the 11-15 band; the employee who raised it gains Rs 286); take a backup first, a locked month is never touched. The three paid-leave gaps in section 9 are open decisions.
- Keep the failure reason per employee on a generation run (today only the ids; see section 9).
- No bulk way to record company-duty days (for example an exhibition trip): each day is a one-day "full day" correction with a remark. October 2026 needed 42 for five people.
- Owner decision on the 2-5 h threshold strategy (section 8).
- Per-result locking, payslip approval workflow, audit history (roadmap order).
- Final-settlement rule for leavers.
- Denormalised `attendance_last_changed_at` on periods was explicitly REJECTED for now (scale tens of employees); revisit only on measured latency.
- Confirm owner sign-off on the lock-acknowledgement step and prod apply of `20270215000000`.

## 12. Recheck before changing this module
1. `src/lib/payroll/rules.ts`, `settings.ts`, `settingsStore.ts` (`settingsForPeriod`, `pinSettingsToPeriod`), `engine.ts`, `src/lib/attendance/classification.ts`.
2. `settlement.ts` + `settlementStore.ts`; `supabase/migrations/20260826000000_payroll_settlements.sql`, `20260828000000_payroll_settings.sql`, `20260830000000_payroll_period_deletion.sql` headers (FK list).
3. `src/app/api/payroll/{generate,lock,unlock,attendance-correction,settlement,adjustments}/route.ts` and `lockPeriod.ts`, `periodCompletion.ts`.
4. `docs/Module Docs/PAYROLL_ATTENDANCE_RULES.md`, `ATTENDANCE_REQUESTS.md` (sections 3, 3b).
5. Live-state queries (read-only): `supabase migration list --linked`; periods with NULL `settings_snapshot`; probe actual columns after any migration.
6. Run the section 10 suites; for DB-touching work also `supabase/tests` runners (bare postgres:16-alpine recipe per memory) because text tests can pass while an apply aborts.

## Salary Sheet CSV (2026-11-06, owner; no SQL; PR #630 merged as 028e4f21)
`/payroll/results/[periodId]/salary-report` has a **Download CSV** button next to Copy. It follows the ticked employees, builds the file in the browser from the report the page already holds (`prepareSalaryCsv` in `src/lib/payroll/salaryReport.ts`), and adds no route and no salary arithmetic.
- **The format is the department's, copied from their sample ("Salary Sheet as per ERP.csv").** UTF-8 BOM, then a NON-BREAKING SPACE (U+00A0) before "Salary Month" in the header (looks like a typo; reproduced on purpose because the importer is a system we cannot see), `Salary Month,Salary Year,Employee Code,Employee Name,Salary`, CRLF line endings with a closing CRLF, month not zero-padded, no quotes unless a name holds a comma, quote or line break. Do not "tidy" the header.
- **Salary column = Salary to be Booked** (gross minus attendance deduction; owner choice 2026-11-06), not gross, not `net_salary`, not Amount Payable. It leaves out advances, carry-forward and BOE Credits. The page's own "Salary" column is gross, so the page says which figure the file holds.
- **Employee Code = `users.employee_code`** as stored (owner confirmed it reads like the sheet's numbers). A ticked employee with no code makes the download refuse and name them; nothing is written.
- Row order is the report's (by name). The sample's order looks like the ERP's own and was not copied. No spreadsheet-formula neutralising on names.
- Tests: `salaryReport.test.ts`, group "the department salary CSV" (header bytes, CRLF, which figure, selection, rounding, quoting, missing code, empty selection, filename).

## Last month's salary on the admin payslip (2026-12-07, owner; no SQL)
Owner request: employees often say something is pending from last month, and checking meant leaving the payslip. `/payroll/results/[periodId]/[employeeId]` now has a **Last month · <month>** button in the identity card, beside the name.
- **Which month.** `buildResultDetailPayload` adds `previous_period` (`{ id, payroll_month, payroll_year }` or null) from `fetchPrecedingPeriod`, the SAME predecessor the carry-forward uses (payroll sequence, not calendar). A failed read logs and returns null: the payslip still opens, without the button. Both readers receive the field and both pages pass `onViewPreviousMonth` (the employee's from 2026-12-07, below).
- **The pop-up** (`PreviousMonthModal.tsx`, `PayrollModal` in `sheet` mode) fetches the existing `/api/payroll/results/detail` for the previous period and the same employee on open. No new route and no arithmetic: it renders that payload's `settlement.figures` and `result.adjustments` with the shared `SettlementRow`. A 404 reads "<name> has no payslip in <month>". A month with no settlement block falls back to the three stored totals.
- **The verdict sentence** is `previousMonthVerdict` (`src/lib/payroll/previousMonth.ts`, pure): what last month left (payment not recorded / paid in full / unpaid / overpaid) and what this month carries (`settlement.figures.carry_forward` of the page underneath). Tone `warn` when last month's payment is unrecorded or the two figures differ (an unpaid amount not carried, or a hand-entered balance last month does not explain).
- TRAP: the button is the SECOND child of `.payroll-identity-card`. `myPayroll.module.css` hides `> div:first-child` and the phone CSS styles `.payroll-identity-meta > div:nth-child(3)`; keep the button out of both.
- Tests: `previousMonth.test.ts` (every sentence and tone), `resultDetailPayload.stale.test.ts` (the payload names the predecessor across a skipped month).
- **Employee's own payslip (2026-12-07, owner asked, no SQL).** `/my-payroll/[periodId]` shows the same button and passes NO `employeeId` to `PreviousMonthModal`; the pop-up then reads `/api/payroll/my-result?period_id=` (person from the token, no employee parameter) and its Open link goes to `/my-payroll/<id>`. Wording changes for the reader: "You have no payslip in <month>", no name or code in the subtitle. Guard: `attendancePayrollSelfService.test.ts` ("the employee's Last month pop-up names no employee"). On a phone the employee's identity card hides its FIRST child (name), so the button, the second child, stays.
- Not built: a hint on what to do when last month's payment is unrecorded (recording it on a locked month is refused, so no single instruction is right).

## Phones: content first, Phase 3 (2026-11-05, owner; no SQL; PR pending)
Below 768px only; desktop and tablet unchanged. Shared pieces in `src/components/attendancePayroll/`: `HeaderActions.tsx` (a page's header buttons stay on a desktop and move into the shared `PhoneHeaderMenu` ⋯ / + on a phone). The Filter / Download button with its bottom sheet is the shared `PhoneFilterSheet` (`components/ui/PhoneFilters.tsx` since 2026-11-05, was `attendancePayroll/PhoneSheet.tsx`), given this module's `phoneOnly sheetTrigger` / `sheet` classes; `ui.module.css` gained `.phoneOnly`, `.phoneTools`, `.sheetActions`. Pinned by `src/components/attendancePayroll/phoneAttendancePayroll.render.test.tsx`.
- `/my-payroll`: a card per month (month, gross and deductions, net, review status; the whole row opens the payslip; an issue already raised shows its status, History and Raise again); the BOE Credits card is one row.
- `/my-payroll/[periodId]` and `/payroll/results/[periodId]/[employeeId]`: 44px Back; the identity card is one line (month · status · generated; the employee's own view drops the name); every button in the payslip workspace is 44px (`payroll/results/payrollResultsPhone.module.css`, imported by `PayrollDetailView`).
- `/payroll/results/[periodId]/salary-report`: 44px toolbar, larger boxes, and tapping a row includes or leaves out the employee (on every screen size; the checkbox stops the row's click so it does not toggle twice).
- `/payroll/monthly-review`: "Preview only" and both warnings fold into one line; month and Preview on one row; shorter employee cards that open the detail.
- `/payroll/credits`: balances first, then month close, then the settings form folded behind one row.
- `/payroll/how-it-works`: the two guide tables stack ("Column: value") instead of a 620px sideways scroll.
- Header text buttons (Payroll Runs, Results, Credits) are in the ⋯ / + menu on a phone.

- **The shell no longer reads it again (2026-11-12, branch `perf/context-reuses-profile`, no SQL).** These pages are not behind a ModuleGuard, so the page reads the profile first; the shell's permission context now reuses that row on its first resolve instead of reading it again (see dossier 08).
- **One read of your own row (2026-11-12, #711 merged as `72c57977`, no SQL).** The Payroll layout guard, `/payroll`, credits, how-it-works, monthly-review (list and `[userId]`), results (`[periodId]`, `[employeeId]`, salary-report), settings and `/my-payroll` (list and `[periodId]`) read the profile through `profileQueryOptions`. The layout still reads `app_modules` itself, because `resolveManagementAccess` needs it. The cached copy is the one the module shell already loaded through `usePermissionContext`. Before this, each screen read the signed-in person's `users` row again, mostly with `USER_PROFILE_COLUMNS`. No screen used a field outside the 8 shared columns.

## Salary advances (2027-01-02, owner; migrations `20271102000000`, `20271105000000`)
Owner request: advances were paid with nowhere to record them, and should come back in EMIs the employee can see.
- **An EMI is an ordinary adjustment.** `salary_advances` holds the advance (employee, amount, given on, reason). Each EMI is a `payroll_pending_adjustments` row (`deduction`, `advance_recovery`) for one salary month with `advance_id` set, so the engine, settlement, salary report and WhatsApp text needed no change. Generating the month deducts it.
- **Recovered, balance, EMI number and status are worked out, never stored** (`advanceLedger`, `src/lib/payroll/advances.ts`). "Not deducted" = its month is generated but the EMI was not applied; such an EMI is never picked up by a later month, so Skip it forward.
- **Writes are four server-only functions** (`create_salary_advance`, `skip_salary_advance_emi`, `settle_salary_advance`, `cancel_salary_advance`): a `P0001` message is shown to the admin as it is. First month must be after every generated month; 1 to 24 whole-rupee EMIs, the last takes the difference. Skip moves the EMI past the last one; a deducted EMI cannot be skipped. Cancel only before any EMI is deducted.
- **Settling is always the whole balance**, with a note, and cannot be undone from the screen. `settle_salary` turns the EMIs still due into one, in the next salary not generated yet; `paid_back` and `written_off` cancel them. Only those two lower the balance without an EMI row, so **balance = amount - EMIs deducted - `settledOutside(events)`**; status `settled` means that is how it ended.
- **`salary_advance_events` is the history** (who skipped or settled, when, from and to which month). The server can add to it, never change or delete it. Giving and cancelling are on the advance and its EMI rows, not here.
- **"On payroll" decides, not "active".** Generation reads `payroll_active` (the participation switch) and `is_deleted`; making somebody inactive does NOT stop their payroll or their EMIs. So a leaver's last salary must be generated before they are excluded from payroll; after that only the two outside-salary choices are offered. "Left, balance due" shows for either.
- **Warnings, never a block** (`emiWarning`): a month's EMIs above `users.monthly_salary`, counting the employee's other advances, or no salary set. Same check when settling from salary.
- **The same person, amount and date is asked about before it is saved twice** (`duplicateWarning`, 2027-01-02): POST answers 409 `duplicate` and the form offers "Save a second advance" (`allow_duplicate`). The database is asked, not the list on screen, because a slow save can land without the page knowing.
- The form starts on the month after the newest generated one (`nextSalaryMonth`), even when that month is already over.
- **Employees see their own balance on My Payroll** (`AdvanceCard`): `my-result` returns one figure for their running advances (`myAdvance`), without reason, note or history; nothing shows without a running advance. A failed read says so and the payslips still list.
- **The tables have no policy and no browser grant.** On a payslip an EMI is `result.adjustments[].advance` (`fetchAdvanceEmiNotes`), worded by `adjustmentLine` in `PayrollDetailView.tsx` so Hide amounts masks it.
- `DELETE /adjustments/[id]` refuses an EMI (it would leave the advance short of its total).
- An EMI larger than the month's pay takes Salary Payable below zero, like any recovery.
- Not built: interest, requests and approvals, part repayments, a link to bank entries.
- Tests: `advances.test.ts`, `SettleForm.render.test.tsx`; the executed proof is `supabase/tests/salary_advances_pglite.mjs` (by hand).

## One Salary Payable on every screen (2027-01-02, owner; no SQL)
Before this, lists ended at `net_salary` and the payslip at Salary Payable, so they differed wherever a previous balance or BOE Credits applied (10 of 51 payslips).
- **`listFigures(computeSettlement(...))`** (`settlement.ts`) gives a list row `total_adjustments` (adjustments + previous balance + BOE Credits) and `salary_payable`. Used by `results`, `my-result` (list), `monthly-review`; the inputs come from `fetchSettlementInputs` (`settlementStore.ts`), which throws instead of answering with part of it. `net_salary` is no longer sent to any list.
- **Both previews resolve the month the same way**: `fetchPreviewContext` (period + `settingsForPeriod`), `adjustmentScope` (`store.ts`, the filter generation uses: pending for the month plus applied by this period) and `previewSettlement` (the stored balance, or for a month not generated yet the one generation would bring forward). The detail used to run on built-in defaults and both lost their adjustments once the month was generated.
- A month still running brings no balance forward; the screen says so.
- A preview of an old month uses the employee's salary TODAY, so it can differ from a payslip generated under an earlier salary. That is what regenerating would give, not a fault.
- **How Payroll Works and its assistant state the saved rules.** `rulesContent(n)` / `guideFor(n)` take `RuleNumbers`; `ruleNumbers(settings)` fills them. If the saved rules cannot be read the page says it is showing the standard ones. A half day is still written as "half" and the weekly off as "Sunday".
- An issue raised on a payslip now snapshots `payable`, not `net`; older issues keep their text.
- Test: `src/lib/payroll/salaryPayableEverywhere.test.ts`.

## Pay and close (2027-01-02, owner; no SQL)
Step 2 of the payroll review: payments were recorded on 9 of 51 payslips and no month was ever locked, so balances rarely moved forward.
- **`/payroll/results/[periodId]/pay`** (`page.tsx`, `PaymentsList.tsx`) lists the month's payslips with Salary Payable, amount paid and what that leaves. It is the only place a month is locked from: the row action in Payroll Runs (still `lock` in code) and the button on the run page both lead here. A locked month opens read-only.
- **Recording is one function**, `recordPayment` (`settlementStore.ts`), used by the payslip's dialog and by `recordPayments.ts` behind `POST /api/payroll/payments`. The list only fills in unrecorded payments; a recorded one is corrected on the payslip ("Change"), where the remark is.
- **Each payment carries the Salary Payable on screen.** If it has changed, that payment is not saved and its row says so; the others are saved. Nothing overwrites a payment somebody else recorded first.
- **Closing needs every payment recorded**, ₹0 included; the server refuses otherwise. The attendance acknowledgement and the Day Close held-days note are unchanged.
- **Where a balance goes** (`payAndClose.ts`): "goes to December" only while the next payroll month is not generated. Carry-forward is written by generation, so once it is generated the screen says "still owed" and that the month must be generated again.
- It records payments; it never sends money. Not built: bank file, payment slips, part payments on different dates.
- Tests: `recordPayments.test.ts`, `PaymentsList.render.test.tsx`, the lock gate in `requestHandlers.test.ts`.
