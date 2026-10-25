# Minop shadow mode and the "my punch" banner (Phases 1-2)

Status: Phase 1 BUILT on branch docs/minop-shadow-mode-spec (migrations NOT applied); Phase 2 (daily pairs, comparison tab, banner) still proposal. Date: 2026-10-25.
Related dossiers: `modules/03-attendance.md`, `modules/04-minop-device-integration.md`, `modules/07-*` (issues). Code is the truth; every claim below marked (verified) was checked against production read-only on 2026-10-25 or against the code.

## 1. Goal

Make the new Minop machine trustworthy enough to become the attendance source, without touching payroll yet:

1. **Phase 1 - clean data:** every real punch stored once, mapped to an employee, with unmapped punches visible to admins.
2. **Phase 2 - shadow mode:** a daily in/out pair per employee computed from Minop punches in a SEPARATE table, compared against the official Excel-import record, plus an employee-facing banner ("Punch-in recorded at 10:32", late -> request a review).

Out of scope here: writing `attendance_records`, changing payroll, turning off `MINOP_COLLECTION_ONLY`. That is Phase 3, decided only after the comparison shows agreement.

## 2. Evidence from production (verified 2026-10-25, read-only)

- 197 stored deliveries, all via the secret-URL route (`url-path-token`). One is the synthetic self-test, one has an empty `trans`.
- The 196 punch records are only **14 distinct punches** (distinct `dvcId|txnId` = 14 = distinct `punchId|txnDateTime`). Each punch was delivered about 14 times. `txnId` is therefore a reliable dedupe key.
- Deliveries arrive in bursts (30 Sep, 1, 6, 8, 9, 12, 13 Oct) and **not at all after 13 Oct**. Punch dates only cover 24 Sep - 1 Oct. The device appears to store punches and flush them later, so delivery latency is NOT real time.
- Fields present: `txnId, dvcId, dvcIP, punchId, txnDateTime, mode`. `punchId` arrives as a JSON number, the others as strings. `mode` is always `"8"` - no in/out information.
- `txnDateTime` has no time zone. Assumed IST (device wall clock) - must be confirmed by a live test punch (Checkpoint C2).

## 3. Journey

**Employee (phone-first):** logs in -> Modules home. If they have a Minop punch today, a banner shows "Punch-in recorded at 10:32 AM" for 30 minutes after the punch, then disappears. If that first punch is after 10:15 IST the banner adds "You were late today. Request a review to avoid a salary deduction" with a button opening the existing late-arrival request form (`AttendanceRequestFlow`, type `late_arrival`, date prefilled).

**Admin:** Attendance -> Issues -> new "Minop vs Excel" tab: per employee per day, Minop in/out vs imported in/out, status (Match / Differs / Only Minop / Only Excel), plus an "Unmapped punches" list (Minop ID with no employee) and a feed-health strip (last received, lag between punch time and received time).

States: banner hidden when no punch, punch older than 30 min, user unmapped, or lookup fails (fail silent - never block the Modules page). Empty/loading/error states for the admin tab follow the existing attendance table pattern.

## 4. Impact map

| Area | Change |
|---|---|
| DB | new table `minop_punches`; new view/RPC for daily pairs; no change to `attendance_records`, `minop_webhook_deliveries` or payroll tables |
| Ingestion | the two webhook handlers additionally upsert punches after the raw delivery is stored (best-effort: a punch-upsert failure must NOT change the acknowledgement or lose the raw delivery) + a one-off backfill of the 197 existing deliveries |
| API | `GET /api/attendance/my-punch` (self, banner); `GET /api/attendance/minop-comparison` and `GET /api/attendance/minop-unmapped` (admin) |
| UI | banner component on `src/app/modules/page.tsx`; new admin page under `src/app/attendance/minop/compare`; nav entry in `attendancePayrollNav.tsx` |
| Not touched | payroll engine, `attendance_records`, corrections, import routes, `MINOP_COLLECTION_ONLY` |
| Neighbours to re-read | 05 Payroll (nothing reads shadow data), 07 Issues, notifications (none added), Control Center module visibility |

`MINOP_COLLECTION_ONLY` stays true. The shadow table is derived display data and nothing in the Phase 3 write path (`runProcessing.ts`) is enabled or reused.

## 5. Data design

Migration `20270421000000_minop_punches_shadow.sql` (later than the latest `20270410000100`; one concern; self-asserting block executed in rehearsal).

`public.minop_punches`
- `id uuid pk`, `dvc_id text`, `txn_id text`, `minop_user_id text` (as sent, stringified), `punch_local timestamp` (exactly as sent, no zone), `punch_at timestamptz` (derived assuming IST; see C2), `mode text`, `first_seen_at timestamptz` (earliest carrying delivery).
- `UNIQUE (dvc_id, txn_id)`. Every delivery that carried a punch is recorded in `minop_punch_sightings (punch_id, delivery_id)` (primary key, so recording is idempotent); the replay count is derived from it, and `first_seen_at` is the earliest carrying delivery's `received_at`. Written only by the `minop_record_punches` RPC (service role).
- Mapping is resolved at read time from `users.fingerprint_employee_code` (exact string match, same rule as the CSV importer - `"0014" != "14"`), so fixing Employee Master corrects history automatically. The mapped employee is therefore NOT stored on the punch in v1 (removes a stale-data trap).
- RLS on, no policies, `REVOKE ALL FROM anon, authenticated`, `GRANT ALL TO service_role`; only the service-role routes read it (same pattern as `minop_webhook_deliveries`).
- Index `(punch_at)` and `(minop_user_id, punch_at)`.

Daily pair (computed in SQL/TS, not stored): per mapped employee per IST date, `in = min(punch_at)`, `out = max(punch_at)` only when 2+ distinct punches at least 5 minutes apart (a lone punch is "in only"; direction is never inferred from `mode`). Matches the importer's "first and last are the pair" rule.

Comparison status: Match (both within +/-2 min), Differs, Only Minop, Only Excel. Excel side read from `attendance_records` where `source IS DISTINCT FROM 'minop'`.

## 6. Permission design

- Banner API: `resolveCaller` (any signed-in active employee), returns ONLY the caller's own latest punch; never takes a user id parameter. Off while previewing with View As (no writes anyway).
- Admin APIs and page: `requireAdmin` + `AttendanceGuard` (no new module key). Add to `stage2Security`-style test that no route in `src/lib/minop` or the new routes names a payroll write table.
- DB: RLS on, nothing granted to browser roles.

## 7. Banner rules (exact)

- Source: first `minop_punches` row for the caller's IST date (`min(punch_at)`), caller mapped by `fingerprint_employee_code`.
- Visible while `now - first_seen_at < 30 min` and `punch_at` falls on today's IST date; it shows the real `punch_at` time (decision D2).
- Late = punch IST time-of-day > 10:15 (`GRACE_END_MINUTES` in `scheduleRules.ts`, reuse the constant). Holidays/Sundays: no late prompt (reuse `payroll_holidays` + `WEEKLY_OFF_DAY`); half-day holiday: no late prompt in v1.
- Review button opens `AttendanceRequestFlow` with type `late_arrival` and today's date. Copy states that approval is permission only; the admin's salary decision still applies (see 03 section 6).
- Polling: reuse the 45 s pattern of `/my-attendance`, only while the banner window could still be open; stop otherwise.
- Informational only: the banner never claims attendance is final.

## 8. Rollout order and rollback

1. Migration (owner applies after `backup-all.mjs`; prove with BEGIN/ROLLBACK rehearsal first). Code deployed before it would 500 the webhook upsert, so upsert is wrapped best-effort, but the order is still migration -> code.
2. Code merge (ingestion upsert + backfill script + APIs + pages). Backfill run once by the owner's go-ahead; idempotent via the unique key.
3. Employee Master: owner enters Minop IDs (Phase 1 operational step).
4. Shadow period 1-2 weeks; review comparison daily.
Rollback: revert the PR; the table is additive and can stay or be dropped by a later migration. Webhook behaviour is unchanged if the upsert is removed.

## 9. Test plan

- Unit: dedupe (replay adds a sighting, no second row), numeric `punchId`, missing `txnId` (fallback key `dvc|punchId|txnDateTime`), daily-pair rules (single punch, <5 min apart, many punches, midnight boundary in IST), comparison statuses, banner window/late logic (10:15 boundary, 29:59 vs 30:00, unmapped, Sunday, holiday).
- Route: self-only isolation (employee A cannot read B), admin gating, failure of the shadow upsert does not alter the webhook response (extend `pathTokenWebhook.test.ts`), the collection-only guard still throws.
- Migration: executed rehearsal; ledger test updated for the new filename.
- Existing suites that must stay green: `src/lib/minop/*.test.ts`, `monthAvailability.test.ts`, nav test, `npm run permissions:check`, tsc, lint, build.
- Verified limits to state in the PR: no live Minop push is exercised in tests (simulator only).

## 10. Owner decisions (2026-10-25)

- D1. Device is online (owner). BUT production still shows 197 deliveries, none after 13 Oct 2026 (checked 11:10 UTC on 25 Oct). Online on the device does not mean BOE receives pushes: C1 must pass before the build is useful.
- D2. Late delivery: the banner's 30-minute window starts when BOE RECEIVES the punch (`first_seen_at`); the displayed punch time is the actual punch time. This replaces the "hide if late" default in section 7. A replayed old punch (more than one sighting) never re-triggers a banner, and a backfilled punch whose `punch_at` is not today (IST) is not shown.
- D3. Time zone: PENDING the owner's test-punch check (C2). The build keeps the IST assumption in ONE constant so it can change.
- D4. Late = after 10:15 IST (`GRACE_END_MINUTES`).
- D5. Comparison tab: admin only.
- D6. Separate `users.minop_user_id` column (second migration, `20270421000100_users_minop_user_id.sql`), unique where not null. Mapping uses it and never `fingerprint_employee_code`. Admin edits it in Employee Master.

## 11. Original risks and questions (answered in section 10 except where noted)

- Q1. **Feed freshness:** nothing since 13 Oct. Is the Minop dashboard push still configured and the device online? (Checkpoint C1 decides whether any of this works.)
- Q2. **Late deliveries:** if punches arrive minutes-to-days late, hide the banner (default) or show "Punch recorded at 10:32" regardless of age?
- Q3. **Time zone:** assumed IST; confirm with a test punch (C2).
- Q4. **Late rule:** use the existing 10:15 grace end for the "late" prompt (default)?
- Q5. **Who sees the admin comparison:** admin only (default) - the single admin cannot review their own day, as already designed.
- Q6. **Shared/changed IDs:** the old machine's codes in `fingerprint_employee_code` may differ from Minop IDs. Reusing them could mis-map the Excel import. Default: add a separate `minop_user_id` column to `users` in Phase 1 instead of overloading `fingerprint_employee_code`. This needs a second migration (`users` is a sensitive table; column added to the public-readable list only if needed) - recommend yes, confirm.
- Risk: duplicates inflate any count-based view - mitigated by the unique key. Risk: device clock drift - the feed-health strip shows punch-vs-received lag.

## 11. Checkpoints (expected result first)

- C1: one test punch appears in `/attendance/minop/incoming` within ~2 minutes. Expected: yes. If not, stop and fix the Minop dashboard push.
- C2: the displayed `txnDateTime` equals the wall clock to within 1 minute. Expected: yes, IST.
- C3: after backfill, `minop_punches` has exactly 14 rows (today's data) and `minop_punch_sightings` has 196 rows.
- C4: replaying a delivery via the simulator leaves the punch count unchanged and adds one sighting.
- C5: banner shows for a mapped test employee for 30 min and then hides; late punch (>10:15) shows the review button.
- C6: unmapped ID appears in the admin "Unmapped punches" list; mapping it removes it.
- C7: comparison for a day with a known Excel row reports Match/Differs correctly.

## 12. Phase 3 gate (not part of this work)

Go live only when, over at least 10 working days, comparison shows Match for >= 98% of employee-days (differences explained), feed lag is under 5 minutes, and the owner signs off. Phase 3 then needs its own spec (write path into `attendance_records`, Excel precedence, payroll-lock handling, forgotten punch-out, offline/burst handling, audit trail).
