// Database rehearsal for 20271102000000 (salary advances recovered in EMIs) and 20271105000000 (settling one, and the history).
//
// Applies the REAL migrations on an in-memory Postgres (PGlite): the payroll tables, the adjustment columns and categories, then
// both. Stubbed, and said so: auth.uid(), the three roles, public.users, public.payroll_periods, the void columns.
//
// NOT part of npm test (PGlite is not an app dependency). Run:
//   node supabase/tests/salary_advances_pglite.mjs <dir with @electric-sql/pglite installed>
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import assert from 'node:assert/strict'

const PGLITE_DIR = process.argv[2]
if (!PGLITE_DIR) { console.error('usage: node salary_advances_pglite.mjs <dir with @electric-sql/pglite installed>'); process.exit(2) }
const { PGlite } = createRequire(resolve(PGLITE_DIR) + '/')('@electric-sql/pglite')
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const mig = name => readFileSync(`${REPO}/supabase/migrations/${name}`, 'utf8')

const db = new PGlite()
await db.exec(`
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table public.users (id uuid primary key default gen_random_uuid(), role text, payroll_active boolean not null default true, is_deleted boolean);
create table public.payroll_periods (id uuid primary key default gen_random_uuid(), payroll_year smallint, payroll_month smallint, status text);
grant usage on schema public to anon, authenticated, service_role;
`)
await db.exec(mig('20260612000000_create_payroll_generation_tables.sql'))
await db.exec(mig('20260809000000_repair_payroll_adjustment_columns.sql'))
await db.exec(mig('20260829000000_payroll_adjustment_categories.sql'))
await db.exec(`
alter table public.payroll_pending_adjustments add column voided_by uuid, add column voided_at timestamptz, add column void_reason text;
grant all on all tables in schema public to anon, authenticated, service_role;
`)
await db.exec(mig('20271102000000_salary_advances.sql'))
await db.exec(mig('20271105000000_salary_advance_settlement.sql'))

const EMP = '00000000-0000-0000-0000-0000000000a1'
const ADMIN = '00000000-0000-0000-0000-0000000000b2'
await db.exec(`
insert into public.users (id, role) values ('${EMP}', 'employee'), ('${ADMIN}', 'admin');
insert into public.payroll_periods (payroll_year, payroll_month, status) values (2026, 11, 'generated'), (2026, 12, 'draft');
`)

let passed = 0
const check = async (name, fn) => { await fn(); passed++; console.log('ok', name) }
const refused = async (fn, pattern) => assert.rejects(fn, e => pattern.test(e.message) && (assert.equal(e.code, 'P0001'), true))
const give = async (amount, count, year, month) => (await db.query(
  `select public.create_salary_advance($1, $2, $3, $4, $5, '2027-01-02', ' Family function ', $6) as id`, [EMP, amount, count, year, month, ADMIN])).rows[0].id
const emis = async id => (await db.query(
  `select id, payroll_year y, payroll_month m, amount::int amount, status, adjustment_type t, adjustment_category c, description d
     from public.payroll_pending_adjustments where advance_id = $1 order by payroll_year, payroll_month`, [id])).rows
const months = rows => rows.map(r => `${r.y}-${r.m}:${r.amount}`)
const skip = id => db.query('select public.skip_salary_advance_emi($1, $2)', [id, ADMIN])
const settle = (id, kind, year = null, month = null, note = ' Leaving ') =>
  db.query('select public.settle_salary_advance($1, $2, $3, $4, $5, $6)', [id, kind, year, month, note, ADMIN])
const events = async id => (await db.query(
  `select kind, amount::int amount, from_year fy, from_month fm, to_year ty, to_month tm, note, created_by by
     from public.salary_advance_events where advance_id = $1 order by created_at`, [id])).rows
const due = async id => (await emis(id)).filter(r => r.status === 'pending')
const cancel = id => db.query('select public.cancel_salary_advance($1, $2)', [id, ADMIN])

// Everything below runs as the server does.
await db.exec('set role service_role')

let adv
await check('10,000 in 4 EMIs, across the year end', async () => {
  adv = await give(10000, 4, 2026, 12)
  const rows = await emis(adv)
  assert.deepEqual(months(rows), ['2026-12:2500', '2027-1:2500', '2027-2:2500', '2027-3:2500'])
  assert.ok(rows.every(r => r.t === 'deduction' && r.c === 'advance_recovery' && r.status === 'pending'))
  assert.equal(rows[0].d, 'Advance EMI, advance of 2 Jan 2027')
})
await check('the last EMI takes the difference', async () =>
  assert.deepEqual(months(await emis(await give(10000, 3, 2027, 1))), ['2027-1:3333', '2027-2:3333', '2027-3:3334']))
await check('a generated month, paise and too many EMIs are refused, and leave nothing behind', async () => {
  const count = async () => (await db.query('select count(*)::int n from public.salary_advances')).rows[0].n
  const before = await count()
  await refused(() => give(10000, 4, 2026, 11), /already generated/)
  await refused(() => give(100.5, 1, 2027, 1), /whole rupees/)
  await refused(() => give(10000, 25, 2027, 1), /between 1 and 24/)
  assert.equal(await count(), before)
})
await check('skip moves the EMI to the end and keeps the total', async () => {
  await skip((await emis(adv))[1].id)
  const rows = await emis(adv)
  assert.deepEqual(months(rows), ['2026-12:2500', '2027-2:2500', '2027-3:2500', '2027-4:2500'])
  assert.equal(rows.reduce((s, r) => s + r.amount, 0), 10000)
  assert.deepEqual(await events(adv), [{ kind: 'skip', amount: 2500, fy: 2027, fm: 1, ty: 2027, tm: 4, note: null, by: ADMIN }])
})
await check('a deducted EMI cannot be skipped, and its advance cannot be cancelled', async () => {
  const first = (await emis(adv))[0].id
  await db.query(`update public.payroll_pending_adjustments set status = 'applied' where id = $1`, [first])
  await refused(() => skip(first), /already deducted/)
  await refused(() => cancel(adv), /already deducted/)
})
await check('an EMI its month went past lands after every generated month', async () => {
  const id = await give(5000, 1, 2026, 12)
  await db.query(`update public.payroll_periods set status = 'locked' where payroll_month = 12`)
  await db.query(`insert into public.payroll_periods (payroll_year, payroll_month, status) values (2027, 1, 'generated')`)
  await skip((await emis(id))[0].id)
  assert.deepEqual(months(await emis(id)), ['2027-2:5000'])
})
await check('cancel voids every EMI, once', async () => {
  const id = await give(3000, 3, 2027, 5)
  await cancel(id)
  assert.ok((await emis(id)).every(r => r.status === 'cancelled'))
  await refused(() => cancel(id), /already cancelled/)
  await refused(async () => skip((await emis(id))[0].id), /no longer due/)
})
await check('settle from salary: one EMI for the whole balance, in the month given', async () => {
  // adv: its first EMI is deducted, three are due, and salary is generated up to January 2027.
  await refused(() => settle(adv, 'settle_salary', 2027, 1), /already generated/)
  await settle(adv, 'settle_salary', 2027, 2)
  assert.deepEqual(months(await due(adv)), ['2027-2:7500'])
  const all = await emis(adv)
  assert.equal(all.filter(r => r.status !== 'cancelled').reduce((s, r) => s + r.amount, 0), 10000)
  assert.deepEqual((await events(adv)).at(-1), { kind: 'settle_salary', amount: 7500, fy: null, fm: null, ty: 2027, tm: 2, note: 'Leaving', by: ADMIN })
})
await check('settle outside salary: nothing is left to deduct, and only once', async () => {
  for (const kind of ['paid_back', 'written_off']) {
    const id = await give(9000, 3, 2027, 5)
    await db.query("update public.payroll_pending_adjustments set status = 'applied' where id = $1", [(await emis(id))[0].id])
    await settle(id, kind)
    assert.deepEqual(await due(id), [])
    assert.deepEqual((await events(id)).map(e => [e.kind, e.amount, e.ty]), [[kind, 6000, null]])
    await refused(() => settle(id, kind), /no balance left/)
  }
})
await check('someone off payroll settles outside salary only', async () => {
  const id = await give(4000, 2, 2027, 5)
  const payroll = on => db.exec(`reset role; update public.users set payroll_active = ${on} where id = '${EMP}'; set role service_role`)
  await payroll(false)
  await refused(() => settle(id, 'settle_salary', 2027, 5), /no longer on payroll/)
  await settle(id, 'paid_back')
  await payroll(true)
})
await check('a settlement needs a kind and a note, and a refusal leaves nothing behind', async () => {
  const id = await give(4000, 2, 2027, 5)
  await refused(() => settle(id, 'skip'), /Choose how/)
  await refused(() => settle(id, null), /Choose how/)
  await refused(() => settle(id, 'paid_back', null, null, '  '), /Enter a note/)
  await refused(() => settle(id, 'settle_salary'), /Choose the salary month/)
  await refused(() => settle(EMP, 'paid_back'), /not found/)
  assert.deepEqual(await events(id), [])
  assert.equal((await due(id)).length, 2)
})
await check('the history cannot be rewritten, even by the server', async () => {
  await assert.rejects(() => db.query('update public.salary_advance_events set amount = 1'), /permission denied/)
  await assert.rejects(() => db.query('delete from public.salary_advance_events'), /permission denied/)
})
await check('one EMI per month, and an EMI can only be an advance recovery', async () => {
  const add = (type, category) => db.query(
    `insert into public.payroll_pending_adjustments (employee_id, payroll_year, payroll_month, adjustment_type, adjustment_category, amount, description, advance_id)
     values ($1, 2027, 2, $2, $3, 1, 'x', $4)`, [EMP, type, category, adv])
  await assert.rejects(() => add('deduction', 'advance_recovery'), /advance_month_key/)
  await assert.rejects(() => add('addition', 'bonus'), /advance_check/)
  await assert.rejects(() => add('deduction', null), /advance_check/)
})
await check('a browser role reads no advance and runs none of the functions', async () => {
  for (const role of ['anon', 'authenticated']) {
    await db.exec(`reset role; set role ${role}`)
    await assert.rejects(() => db.query('select * from public.salary_advances'), /permission denied/)
    await assert.rejects(() => give(100, 1, 2027, 6), /permission denied/)
    await assert.rejects(() => db.query('select * from public.salary_advance_events'), /permission denied/)
    await assert.rejects(() => skip(EMP), /permission denied/)
    await assert.rejects(() => settle(adv, 'paid_back'), /permission denied/)
    await assert.rejects(() => cancel(adv), /permission denied/)
  }
  await db.exec('reset role')
})
console.log(`all ${passed} checks passed`)
