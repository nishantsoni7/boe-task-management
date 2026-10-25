// Database regression suite for 20270421000000 (minop_punches) and
// 20270421000100 (users.minop_user_id).
//
// Applies the REAL migrations on an in-memory Postgres (PGlite). Stubbed, and
// said so: minop_webhook_deliveries (id, received_at only), users (id only).
//
// NOT part of npm test (PGlite is not an app dependency). Run:
//   node supabase/tests/minop_punches_pglite.mjs <dir with @electric-sql/pglite installed>
// Expected last line: "all 9 checks passed".
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import assert from 'node:assert/strict'

const PGLITE_DIR = process.argv[2]
if (!PGLITE_DIR) { console.error('usage: node minop_punches_pglite.mjs <dir with @electric-sql/pglite installed>'); process.exit(2) }
const require = createRequire(resolve(PGLITE_DIR) + '/')
const { PGlite } = require('@electric-sql/pglite')
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const PUNCHES = readFileSync(`${REPO}/supabase/migrations/20270421000000_minop_punches.sql`, 'utf8')
const USERS = readFileSync(`${REPO}/supabase/migrations/20270421000100_users_minop_user_id.sql`, 'utf8')

const D1 = '00000000-0000-4000-8000-0000000000d1'
const D2 = '00000000-0000-4000-8000-0000000000d2'

const db = new PGlite()
await db.exec(`
create role anon nologin; create role authenticated nologin; create role service_role nologin;
create table public.users (id uuid primary key default gen_random_uuid());
create table public.minop_webhook_deliveries (id uuid primary key, received_at timestamptz not null);
insert into public.minop_webhook_deliveries values ('${D1}', '2026-10-13 09:00:00+00'), ('${D2}', '2026-10-13 08:00:00+00');
grant usage on schema public to anon, authenticated, service_role;
-- As on Supabase: new tables are granted to anon and authenticated unless the migration revokes them.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`)
await db.exec(PUNCHES)
await db.exec(USERS)

let passed = 0
const check = async (name, fn) => { await fn(); passed += 1; console.log('ok', passed, '-', name) }
const as = async (role, sql, params) => {
  await db.exec(`set role ${role};`)
  try { return await db.query(sql, params) } finally { await db.exec('reset role;') }
}
const rejects = async (fn, pattern) => {
  let err = null
  try { await fn() } catch (e) { err = e }
  assert.ok(err, 'expected an error')
  if (pattern) assert.match(String(err.message), pattern)
}
const punch = (txn, user = '1', at = '2026-09-24 15:23:14') => ({
  dvc_id: '1', txn_id: txn, minop_user_id: user, punch_local: at, punch_at: '2026-09-24T09:53:14.000Z', mode: '8',
})
const record = (delivery, punches, role = 'service_role') =>
  as(role, 'select public.minop_record_punches($1::uuid, $2::jsonb) as n', [delivery, JSON.stringify(punches)])

await check('service_role records a punch once: 1 new punch, 1 sighting', async () => {
  const r = await record(D1, [punch('41')])
  assert.equal(r.rows[0].n, 1)
  const c = await db.query('select (select count(*) from public.minop_punches)::int p, (select count(*) from public.minop_punch_sightings)::int s')
  assert.deepEqual(c.rows[0], { p: 1, s: 1 })
})

await check('the same punch re-sent in another delivery adds a sighting, not a punch', async () => {
  const r = await record(D2, [punch('41')])
  assert.equal(r.rows[0].n, 0)
  const c = await db.query('select (select count(*) from public.minop_punches)::int p, (select count(*) from public.minop_punch_sightings)::int s')
  assert.deepEqual(c.rows[0], { p: 1, s: 2 })
})

await check('first_seen_at is the EARLIEST delivery, even if recorded out of order', async () => {
  const r = await db.query('select extract(epoch from first_seen_at)::bigint as t from public.minop_punches')
  assert.equal(Number(r.rows[0].t), Date.parse('2026-10-13T08:00:00.000Z') / 1000)
})

await check('re-running the same delivery changes nothing (the backfill is idempotent)', async () => {
  await record(D1, [punch('41')])
  const c = await db.query('select (select count(*) from public.minop_punches)::int p, (select count(*) from public.minop_punch_sightings)::int s')
  assert.deepEqual(c.rows[0], { p: 1, s: 2 })
})

await check('a delivery that does not exist is refused', async () => {
  await rejects(() => record('00000000-0000-4000-8000-00000000ffff', [punch('9')]), /not found/)
})

await check('anon and authenticated can read nothing and cannot call the function', async () => {
  for (const role of ['anon', 'authenticated']) {
    await rejects(() => as(role, 'select * from public.minop_punches'), /permission denied/)
    await rejects(() => as(role, 'select * from public.minop_punch_sightings'), /permission denied/)
    await rejects(() => record(D1, [punch('50')], role), /permission denied/)
  }
})

await check('a blank Minop id is refused by the table', async () => {
  await rejects(() => record(D1, [punch('51', '  ')]), /minop_punches_user_not_blank|violates check/)
})

await check('users.minop_user_id: two employees cannot share an ID; blanks are refused; NULLs repeat freely', async () => {
  await db.exec("insert into public.users (minop_user_id) values ('1'), (null), (null)")
  await rejects(() => db.exec("insert into public.users (minop_user_id) values ('1')"), /users_minop_user_id_key|duplicate key/)
  await rejects(() => db.exec("insert into public.users (minop_user_id) values ('  ')"), /users_minop_user_id_not_blank|violates check/)
})

await check('the migrations touch no attendance or payroll object', async () => {
  const sql = (PUNCHES + USERS).replace(/--.*$/gm, '')
  assert.doesNotMatch(sql, /attendance_records|payroll_/)
})

console.log(`all ${passed} checks passed`)
