// Database suite for 20271088000000 (add changes to a waiting revised PI).
//
// Runs the REAL migration, the REAL propose_order_pi_edit_revision()
// (20270115000000) and the REAL order_pi_versions_guard() (20271017000000) on
// an in-memory Postgres (PGlite), over small stand-ins for the tables and the
// permission helper they read.
//
//   node supabase/tests/pi_add_changes_pglite.mjs <dir with node_modules/@electric-sql/pglite>
// Expected last line: "all N checks passed".
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, resolve } from 'node:path'

const req = createRequire(resolve(process.argv[2] ?? '.', 'package.json'))
const { PGlite } = await import(pathToFileURL(req.resolve('@electric-sql/pglite')).href)
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const sql = name => readFileSync(`${REPO}/supabase/migrations/${name}`, 'utf8').replace(/\r/g, '')
function extract(text, fn) {
  const lines = text.split('\n')
  const start = lines.findIndex(l => l.startsWith(`create or replace function public.${fn}(`))
  assert.ok(start >= 0, `cannot extract ${fn}`)
  return lines.slice(start, lines.findIndex((l, i) => i > start && l === '$$;') + 1).join('\n')
}

const ADMIN = '00000000-0000-4000-8000-0000000000a1'
const SALES = '00000000-0000-4000-8000-0000000000b1'
const OTHER = '00000000-0000-4000-8000-0000000000c1'
const db = new PGlite()
await db.exec(`
create role anon nologin; create role authenticated nologin; create role service_role nologin;
create schema storage; create table storage.objects (bucket_id text, name text);
create table public.users (id uuid primary key, role text, is_active boolean default true, is_deleted boolean);
insert into public.users (id, role) values ('${ADMIN}','admin'), ('${SALES}','employee'), ('${OTHER}','employee');
create table public.orders (id uuid primary key default gen_random_uuid(), display_number text, status text default 'running', source_order_submission_id uuid);
create table public.order_submissions (id uuid primary key default gen_random_uuid(), status text default 'approved', order_id uuid, created_by uuid, submitted_by uuid,
  deletion_claim_token uuid, source_workbook_path text, source_workbook_name text, source_workbook_sha256 text);
create table public.order_pi_versions (id uuid primary key default gen_random_uuid(), order_id uuid not null, submission_id uuid not null,
  version_number int not null, status text not null, workbook_path text, workbook_name text, workbook_sha256 text,
  uploaded_by uuid, uploaded_at timestamptz default now(), revision_reason text, decided_by uuid, decided_at timestamptz, decision_reason text,
  superseded_at timestamptz, superseded_by_version_id uuid, operations_reviewer uuid, operations_decided_by uuid, operations_decided_at timestamptz,
  operations_reason text, applied_at timestamptz, source_kind text default 'workbook', proposal jsonb, created_at timestamptz default now(),
  unique (order_id, version_number));
create unique index one_open on public.order_pi_versions (order_id) where status in ('pending', 'admin_approved');
create unique index one_current on public.order_pi_versions (order_id) where status = 'approved';
create table public.order_pi_edit_drafts (order_id uuid, author_id uuid);
create table public.order_activity_log (order_id uuid, actor_id uuid, event_type text, payload jsonb);
create function public.actor_has_module_permission(text, text) returns boolean language sql as $$ select true $$;
create function public.order_pi_image_key_is_canonical(uuid, text, text, text default null, text default null, text default null) returns boolean language sql as $$ select true $$;
create function public.log_order_submission_activity(uuid, uuid, text, text, text, text, jsonb) returns void language sql as $$ select $$;
create function public.in_test_data_cleanup() returns boolean language sql as $$ select false $$;
create function public.in_pi_submission_approval(uuid) returns boolean language sql as $$ select false $$;
`)
await db.exec(extract(sql('20270115000000_order_submission_pi_edit_revisions.sql'), 'propose_order_pi_edit_revision'))
await db.exec(extract(sql('20271017000000_order_submission_pi_withdraw.sql'), 'order_pi_versions_guard'))
await db.exec(sql('20271088000000_order_pi_add_changes_to_waiting_revision.sql'))
await db.exec(sql('20271088000000_order_pi_add_changes_to_waiting_revision.sql')) // re-runs cleanly

const rows = async (q, p) => (await db.query(q, p)).rows
const proposal = tag => JSON.stringify({ payload: { items: [{ id: null, product_name: tag }], seed_terms: {}, source: { workbook_path: 'w.xlsx' } }, change_summary: [tag] })

// The owner's case: V4 in force (with Operations), V5 waiting for the approver.
async function newCase(kind = 'edit') {
  const [o] = await rows(`insert into public.orders (display_number) values ('0551') returning id`)
  const [s] = await rows(`insert into public.order_submissions (order_id, created_by, submitted_by, source_workbook_path) values ($1, $2, $2, 'w.xlsx') returning id`, [o.id, SALES])
  await db.query(`update public.orders set source_order_submission_id = $1 where id = $2`, [s.id, o.id])
  await db.query(`insert into public.order_pi_versions (order_id, submission_id, version_number, status, decided_by, decided_at) values ($1, $2, 4, 'approved', $3, now())`, [o.id, s.id, ADMIN])
  const [v5] = await rows(`insert into public.order_pi_versions (order_id, submission_id, version_number, status, uploaded_by, revision_reason, source_kind, proposal)
    values ($1, $2, 5, 'pending', $3, 'umbrella hole', $4, $5) returning id`, [o.id, s.id, SALES, kind, proposal('hole')])
  return { order: o.id, v5: v5.id }
}
const merge = (c, actor = SALES, reason = 'umbrella hole. Taller legs.', v = c.v5) =>
  rows(`select public.merge_order_pi_edit_revision($1, $2, $3, $4, $5) as r`, [c.order, actor, proposal('hole + legs'), reason, v]).then(r => r[0].r)
const versions = c => rows(`select version_number n, status, decision_reason why, revision_reason reason from public.order_pi_versions where order_id = $1 order by 1`, [c.order])
const untouched = [{ n: 4, status: 'approved' }, { n: 5, status: 'pending' }]
const short = v => v.map(({ n, status }) => ({ n, status }))

let checks = 0
const ok = name => { checks++; console.log('ok  ' + name) }
await db.exec(`create trigger g before insert or update or delete on public.order_pi_versions for each row execute function public.order_pi_versions_guard(); alter table public.order_pi_versions disable trigger g;`)
const guarded = async kind => {
  await db.exec('alter table public.order_pi_versions disable trigger g')
  const c = await newCase(kind)
  await db.exec('alter table public.order_pi_versions enable trigger g')
  return c
}

{
  const c = await guarded()
  const r = await merge(c)
  assert.equal(r.version_number, 6); assert.equal(r.merged_version_number, 5); assert.equal(r.status, 'pending')
  assert.deepEqual(await versions(c), [
    { n: 4, status: 'approved', why: null, reason: null },
    { n: 5, status: 'rejected', why: 'Merged into PI V6', reason: 'umbrella hole' },
    { n: 6, status: 'pending', why: null, reason: 'umbrella hole. Taller legs.' }])
  ok('V5 closes as merged, V6 waits, V4 stays in force')

  await assert.rejects(merge(c), /ORDER_PI_MERGE_NOT_WAITING/)
  assert.equal((await versions(c)).length, 3)
  ok('a second save on V5 (double click, stale tab) is refused')

  const [v6] = await rows(`select id from public.order_pi_versions where order_id = $1 and version_number = 6`, [c.order])
  assert.equal((await merge(c, ADMIN, 'and more', v6.id)).version_number, 7)
  assert.deepEqual(short(await versions(c)).slice(2), [{ n: 6, status: 'rejected' }, { n: 7, status: 'pending' }])
  ok('changes can be added again (V7), here by an administrator')
}
{
  const c = await guarded()
  await assert.rejects(merge(c, OTHER), /ORDER_PI_REVISION_NOT_OWNER/)
  assert.deepEqual(short(await versions(c)), untouched)
  ok('someone who does not own the PI is refused and V5 still waits')
  await assert.rejects(merge(c, SALES, '  '), /REASON_REQUIRED/)
  await assert.rejects(merge(c, SALES, 'x'.repeat(501)), /REASON_TOO_LONG/)
  assert.deepEqual(short(await versions(c)), untouched)
  ok('a missing or too long reason leaves V5 waiting')
  await db.query(`update public.orders set status = 'cancelled' where id = $1`, [c.order])
  await assert.rejects(merge(c), /ORDER_CLOSED/)
  assert.deepEqual(short(await versions(c)), untouched)
  ok('a cancelled Order is refused')
}
{
  const c = await guarded()
  await db.exec('alter table public.order_pi_versions disable trigger g')
  await db.query(`update public.order_pi_versions set status = 'superseded' where order_id = $1 and version_number = 4`, [c.order])
  await db.query(`update public.order_pi_versions set status = 'approved' where id = $1`, [c.v5])
  await db.exec('alter table public.order_pi_versions enable trigger g')
  await assert.rejects(merge(c), /ORDER_PI_MERGE_NOT_WAITING/)
  assert.deepEqual(short(await versions(c)), [{ n: 4, status: 'superseded' }, { n: 5, status: 'approved' }])
  ok('the approver passed V5 first: the save is refused, V5 stays in force')
}
{
  const [a, b] = [await guarded(), await guarded()]
  await assert.rejects(merge({ order: a.order, v5: b.v5 }), /ORDER_PI_MERGE_NOT_WAITING/)
  ok('a version of another Order is refused')
  const w = await guarded('workbook')
  await assert.rejects(merge(w), /ORDER_PI_MERGE_NOT_WAITING/)
  assert.deepEqual(short(await versions(w)), untouched)
  ok('an uploaded workbook revision is refused')
}
console.log(`all ${checks} checks passed`)
