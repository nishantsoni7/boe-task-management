// Database suite for 20271071000000 (attendance issue decisions), on an in-memory
// Postgres (PGlite) with the REAL migrations it alters.
//
// NOT part of npm test (PGlite is not an app dependency). Run:
//   node supabase/tests/attendance_issue_decisions_pglite.mjs <dir with @electric-sql/pglite installed>
// Expected last line: "all N checks passed".
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import assert from 'node:assert/strict'

const PGLITE_DIR = process.argv[2]
if (!PGLITE_DIR) { console.error('usage: node attendance_issue_decisions_pglite.mjs <dir with @electric-sql/pglite installed>'); process.exit(2) }
const { PGlite } = createRequire(resolve(PGLITE_DIR) + '/')('@electric-sql/pglite')
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = rel => readFileSync(`${REPO}/${rel}`, 'utf8')
const mig = name => read(`supabase/migrations/${name}`)

const ADMIN = '00000000-0000-4000-8000-0000000000ad', EMP = '00000000-0000-4000-8000-000000000001', OTHER = '00000000-0000-4000-8000-000000000002'
const db = new PGlite()
for (const sql of [
  read('supabase/tests/bootstrap/002_boe_credits_baseline.sql'),
  mig('20260611_create_payroll_periods.sql'),
  mig('20260612000000_create_payroll_generation_tables.sql'),
  mig('20260616_add_generated_status_to_payroll_periods.sql'),
  mig('20260807000000_attendance_day_corrections.sql'),
  mig('20260808000000_attendance_correction_remark_whitespace.sql'),
  mig('20260823000000_employee_record_objections.sql'),
  mig('20270215000000_attendance_requests.sql'),
]) await db.exec(sql)
for (const [id, role] of [[ADMIN, 'admin'], [EMP, 'member'], [OTHER, 'member']])
  await db.query(`insert into public.users (id, full_name, role) values ($1::uuid, $1::text, $2::public.user_role)`, [id, role])

// Supabase grants these by default; a bare Postgres does not.
await db.exec('grant select on public.users, public.payroll_results to authenticated')

// Rows that exist before the migration must survive it unchanged.
await db.query(`insert into public.attendance_day_corrections (user_id, attendance_date, remark, corrected_by) values ($1, '2026-10-01', 'old', $2)`, [EMP, ADMIN])
await db.query(`insert into public.employee_record_objections (employee_id, attendance_date, reason, subject_snapshot, status, reviewed_by, reviewed_at) values ($1, '2026-10-02', 'old one', 's', 'approved', $2, now())`, [EMP, ADMIN])
await db.exec(mig('20271071000000_attendance_issue_decisions.sql'))
await db.exec(mig('20271071000000_attendance_issue_decisions.sql')) // running it twice is harmless

let n = 0
const ok = async (name, fn) => { await fn(); n++; console.log('ok', name) }
const as = async (uid, fn) => {
  await db.exec(`select set_config('request.jwt.claims', '{"sub":"${uid}"}', false); set role authenticated;`)
  try { return await fn() } finally { await db.exec(`reset role; select set_config('request.jwt.claims', '', false);`) }
}
const correction = async (user, date, extra = '') => (await db.query(
  `insert into public.attendance_day_corrections (user_id, attendance_date, remark, corrected_by, excused_late_minutes, uses_machine_punches, decision_source ${extra && ', is_current, superseded_at'})
   values ($1, $2, 'r', $3, 15, true, 'issue' ${extra}) returning id`, [user, date, ADMIN])).rows[0].id
const raise = async (user, date) => (await db.query(
  `insert into public.employee_record_objections (employee_id, attendance_date, reason, subject_snapshot, issue_kind, reason_code, asked_minutes)
   values ($1, $2, 'late', 's', 'late_arrival', 'company_vehicle', 30) returning id`, [user, date])).rows[0].id
const decide = (uid, id, status, o = {}) => as(uid, () => db.query(
  `select * from public.decide_attendance_issue($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
  [id, status, o.note ?? null, o.kind ?? 'late_arrival', o.reason ?? 'company_vehicle', o.effect ?? null, o.minutes ?? null, o.in ?? null, o.out ?? null, o.correction ?? null]))
  .then(r => r.rows[0])

await ok('older rows keep their meaning', async () => {
  const c = (await db.query(`select excused_late_minutes l, excused_early_minutes e, uses_machine_punches m, decision_source s from public.attendance_day_corrections where remark = 'old'`)).rows[0]
  assert.deepEqual(c, { l: 0, e: 0, m: false, s: null })
})
await ok('an employee files the report but cannot write the decision', async () => {
  const insert = extra => as(EMP, () => db.query(`insert into public.employee_record_objections (employee_id, attendance_date, reason, subject_snapshot ${extra[0]}) values ('${EMP}', '2026-10-20', 'x', 's' ${extra[1]})`))
  for (const extra of [[', decision_effect', `, 'full'`], [', approved_minutes', ', 30'], [', approved_in', `, '10:00'`]])
    await assert.rejects(insert(extra), /row-level security/)
  await insert([', issue_kind, reason_code, asked_minutes', `, 'late_arrival', 'traffic', 10`])
})
await ok('an employee cannot decide', async () => {
  const id = await raise(EMP, '2026-10-03')
  await assert.rejects(decide(EMP, id, 'rejected', { note: 'x' }), /OBJECTION_FORBIDDEN/)
})
await ok('part approval is recorded with its correction, then can be changed but not rejected', async () => {
  const id = await raise(EMP, '2026-10-06')
  const c = await correction(EMP, '2026-10-06')
  const row = await decide(ADMIN, id, 'approved', { effect: 'part', minutes: 15, correction: c })
  assert.deepEqual([row.status, row.approved_minutes, row.applied_correction_id, row.reviewed_by], ['approved', 15, c, ADMIN])
  const again = await decide(ADMIN, id, 'approved', { effect: 'full', correction: c })
  assert.deepEqual([again.decision_effect, again.approved_minutes], ['full', null])
  await assert.rejects(decide(ADMIN, id, 'rejected', { note: 'x' }), /OBJECTION_ALREADY_REVIEWED/)
  await assert.rejects(decide(ADMIN, id, 'approved', { effect: 'none' }), /OBJECTION_INVALID_DECISION/)
})
await ok('an approval without its salary change is refused', async () => {
  const id = await raise(EMP, '2026-10-07')
  await assert.rejects(decide(ADMIN, id, 'approved', { effect: 'full' }), /OBJECTION_NOT_APPLIED/)
  const theirs = await correction(OTHER, '2026-10-07')
  await assert.rejects(decide(ADMIN, id, 'approved', { effect: 'full', correction: theirs }), /OBJECTION_NOT_APPLIED/)
  const old = await correction(EMP, '2026-10-07', ', false, now()')
  await assert.rejects(decide(ADMIN, id, 'approved', { effect: 'full', correction: old }), /OBJECTION_NOT_APPLIED/)
})
await ok('a rejection needs a reason and is final', async () => {
  const id = await raise(EMP, '2026-10-08')
  await assert.rejects(decide(ADMIN, id, 'rejected'), /OBJECTION_NOTE_REQUIRED/)
  assert.equal((await decide(ADMIN, id, 'rejected', { note: 'no' })).decision_effect, null)
  await assert.rejects(decide(ADMIN, id, 'approved', { effect: 'none' }), /OBJECTION_ALREADY_REVIEWED/)
})
await ok('an issue resolved before this migration can be given its salary effect', async () => {
  const id = (await db.query(`select id from public.employee_record_objections where reason = 'old one'`)).rows[0].id
  const c = await correction(EMP, '2026-10-02')
  assert.equal((await decide(ADMIN, id, 'approved', { effect: 'full', correction: c })).applied_correction_id, c)
})
await ok('a request carries minutes only as a part approval of a late or early request', async () => {
  const ins = (type, effect, minutes) => db.query(
    `insert into public.attendance_requests (employee_id, request_type, start_date, end_date, expected_arrival_time, half_session, reason_code, reason_note, shift_start_at, informed_before_shift, pay_effect, pay_minutes)
     values ($1, $2, '2026-10-21', '2026-10-21', $5, $6, 'traffic', 'x', now(), true, $3, $4)`,
    [EMP, type, effect, minutes, type === 'late_arrival' ? '10:30' : null, type === 'half_day' ? 'first_half' : null])
  await assert.rejects(ins('late_arrival', 'part', null), /pay_shape/)
  await assert.rejects(ins('half_day', 'full', null), /pay_shape/)
  await ins('late_arrival', 'part', 20)
})
console.log(`all ${n} checks passed`)
