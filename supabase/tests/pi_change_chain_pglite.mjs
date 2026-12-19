// Database regression suite for 20271039000000 (PI change chain).
//
// Applies the REAL migration on an in-memory Postgres (PGlite) over a small
// stand-in for what its two functions touch: orders, order_pi_versions,
// order_operations_handoffs, order_pi_version_contents, order_pi_change_answers,
// the reviewer setting, users, notifications and the activity log.
// order_pi_diff_lines() is the real one from 20270401000000; order_pi_content_of()
// reads a table of answers. The OLD functions (20270401000000) run first on the
// same rows, so the suite shows the gap and proves nothing else moved.
//
// NOT part of npm test (PGlite is not a dependency of the app). Run it with a
// directory that has @electric-sql/pglite installed:
//   node supabase/tests/pi_change_chain_pglite.mjs <dir with node_modules/@electric-sql/pglite>
// Expected last line: "all N checks passed".
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const PGLITE_DIR = process.argv[2]
if (!PGLITE_DIR) { console.error('usage: node pi_change_chain_pglite.mjs <dir with @electric-sql/pglite installed>'); process.exit(2) }
const require = createRequire(resolve(PGLITE_DIR) + '/')
const { PGlite } = require('@electric-sql/pglite')
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const sql = name => readFileSync(`${REPO}/supabase/migrations/${name}`, 'utf8').replace(/\r/g, '')

function extract(text, fnName) {
  const lines = text.split('\n')
  const start = lines.findIndex(l => l.startsWith(`create or replace function public.${fnName}(`))
  if (start < 0) throw new Error('cannot extract ' + fnName)
  const end = lines.findIndex((l, i) => i > start && l === '$$;')
  return lines.slice(start, end + 1).join('\n')
}

const OLD = sql('20270401000000_operations_dashboard.sql')
const U = {
  owner:    '00000000-0000-4000-8000-0000000000a1',
  reviewer: '00000000-0000-4000-8000-0000000000b1',
}

const db = new PGlite()
await db.exec(`
create role anon nologin; create role authenticated nologin;
create type public.notification_type as enum ('order_operations_review_requested');
create table public.users (id uuid primary key, role text not null default 'employee', full_name text,
  is_active boolean not null default true, is_deleted boolean);
insert into public.users (id, role, full_name) values ('${U.owner}', 'admin', 'Owner'), ('${U.reviewer}', 'employee', 'Reviewer');
create table public.orders (id uuid primary key default gen_random_uuid(), display_number text, production_alignment text not null default 'not_aligned');
create table public.order_operations_reviewers (duty text primary key, user_id uuid);
insert into public.order_operations_reviewers values ('pi_handoff', '${U.reviewer}');
create function public.operations_reviewer_can_open_order(uuid, uuid) returns boolean language sql stable as $$ select true $$;
create table public.order_pi_versions (id uuid primary key default gen_random_uuid(), order_id uuid not null, submission_id uuid not null,
  version_number int not null, status text not null, decided_by uuid, decided_at timestamptz, superseded_by_version_id uuid);
create table public.order_operations_handoffs (id uuid primary key default gen_random_uuid(), order_id uuid not null, pi_version_id uuid not null unique,
  submission_id uuid not null, version_number int not null, approved_by uuid, approved_at timestamptz, assigned_to uuid, assigned_at timestamptz,
  unassigned_reason text, production_alignment_at_approval text not null, prior_handoff_status text, status text not null default 'awaiting',
  superseded_at timestamptz, superseded_by_version_id uuid);
create table public.order_activity_log (order_id uuid, actor_id uuid, event_type text, payload jsonb);
create table public.notifications (id serial primary key, user_id uuid, task_id uuid, entity_id uuid, type public.notification_type, title text, body text, is_push_sent boolean);
create table public.order_pi_version_contents (version_id uuid primary key, content jsonb not null);
create table public.order_pi_change_answers (id uuid primary key default gen_random_uuid(), handoff_id uuid, line_key text, decision text, note text, answered_at timestamptz);
create table public.test_live_content (submission_id uuid primary key, content jsonb);
create function public.order_pi_content_of(p uuid) returns jsonb language sql stable as $$ select content from public.test_live_content where submission_id = p $$;
`)
await db.exec(extract(OLD, 'order_pi_diff_lines'))
await db.exec(extract(OLD, 'order_handoff_change_lines'))
await db.exec(extract(OLD, 'order_pi_versions_record_operations_handoff'))
await db.exec(`create trigger order_pi_versions_record_operations_handoff after insert or update of status on public.order_pi_versions
  for each row execute function public.order_pi_versions_record_operations_handoff();`)

const one = async (q, p) => (await db.query(q, p)).rows[0]
const pi = (qty, due) => ({ submission: { due_date: due },
  items: [{ item_sequence: 'B001', product_name: 'Chair', quantity: qty, sort_order: 0, source_row: 32 }] })

async function newOrder(number) {
  const o = await one(`insert into public.orders (display_number) values ($1) returning id`, [number])
  const s = await one(`select gen_random_uuid() as id`)
  await db.query(`insert into public.test_live_content values ($1, '{}')`, [s.id])
  return { id: o.id, submission: s.id }
}
// What approving a version does to the rows these functions read. keep = false: the outgoing content is not captured (older data).
async function approve(o, n, content, keep = true) {
  const prev = await one(`select id from public.order_pi_versions where order_id = $1 and status = 'approved'`, [o.id])
  const v = await one(`insert into public.order_pi_versions (order_id, submission_id, version_number, status, decided_by, decided_at)
    values ($1, $2, $3, 'pending', $4, now()) returning id`, [o.id, o.submission, n, U.owner])
  if (prev) {
    if (keep) await db.query(`insert into public.order_pi_version_contents select $1, content from public.test_live_content where submission_id = $2`, [prev.id, o.submission])
    await db.query(`update public.order_pi_versions set status = 'superseded', superseded_by_version_id = $1 where id = $2`, [v.id, prev.id])
  }
  await db.query(`update public.test_live_content set content = $1 where submission_id = $2`, [JSON.stringify(content), o.submission])
  await db.query(`update public.order_pi_versions set status = 'approved' where id = $1`, [v.id])
  return (await one(`select id from public.order_operations_handoffs where pi_version_id = $1`, [v.id])).id
}
const decide = (handoff, status) => db.query(`update public.order_operations_handoffs set status = $1 where id = $2`, [status, handoff])
const lines = async handoff => (await one(`select public.order_handoff_change_lines($1) as x`, [handoff])).x
const keys = x => x.lines.map(l => l.key)
const lastNotice = async () => (await one(`select body from public.notifications order by id desc limit 1`)).body

let checks = 0
const check = (name, fn) => { fn(); checks++; console.log('ok  ' + name) }

// ── Under the OLD functions: the owner's case. V1 accepted, V2 never answered, V3 follows. ──
const a = await newOrder('BOE-1')
const a1 = await approve(a, 1, pi(10, '2027-01-10'))
await decide(a1, 'accepted')
await db.query(`update public.orders set production_alignment = 'aligned' where id = $1`, [a.id])
const a2 = await approve(a, 2, pi(12, '2027-01-10'))   // quantity changed
const a3 = await approve(a, 3, pi(12, '2027-01-20'))   // then the due date
const oldA2 = await lines(a2)
const oldA3 = await lines(a3)
check('the gap: the old list for V3 has lost the V2 change', () => assert.deepEqual(keys(oldA3), ['group:schedule']))

// ── The real migration ──
await db.exec(sql('20271039000000_order_pi_change_chain.sql'))
await db.exec(sql('20271039000000_order_pi_change_chain.sql'))   // and again: it re-runs cleanly

const newA3 = await lines(a3)
check('V3 lists the V2 change and its own, measured from V1', () => {
  assert.deepEqual(keys(newA3), ['group:schedule', 'item:B001'])
  assert.equal(newA3.since_version, 1)
  assert.deepEqual(newA3.unanswered_versions, [2])
  assert.deepEqual(newA3.lines[1].changes, [{ label: 'Quantity', old: '10', new: '12' }])
})
const newA2 = await lines(a2)
check('V2 (predecessor accepted): same lines as the old function', () => {
  assert.deepEqual(newA2.lines, oldA2.lines)
  assert.equal(newA2.since_version, 1)
  assert.deepEqual(newA2.unanswered_versions, [])
})

await decide(a3, 'accepted')
const a4 = await approve(a, 4, pi(14, '2027-01-20'))
const newA4 = await lines(a4)
check('V4 after an accepted V3: only its own change, since V3', () => {
  assert.deepEqual(keys(newA4), ['item:B001'])
  assert.equal(newA4.since_version, 3)
})
const noticeA4 = await lastNotice()
check('notice for V4 starts as before', () => assert.ok(noticeA4.startsWith('This Order is already in production'), noticeA4))

// ── Under the NEW trigger: notices ──
const b = await newOrder('BOE-2')
const b1 = await approve(b, 1, pi(5, '2027-02-01'))
const noticeB1 = await lastNotice()
check('V1: no earlier version, the notice is unchanged', () =>
  assert.equal(noticeB1, 'Open the Order, review PI V1, then choose Accept for production or Cannot accept.'))
await decide(b1, 'accepted')
const b2 = await approve(b, 2, pi(6, '2027-02-01'))
await decide(b2, 'clarification_needed')
const b3 = await approve(b, 3, pi(7, '2027-02-01'))
const noticeB3 = await lastNotice()
check('V2 was flagged: the notice says V3 replaces it', () =>
  assert.equal(noticeB3, 'PI V3 replaces V2, which you flagged. Open the Order, review PI V3, then choose Accept for production or Cannot accept.'))
const newB3 = await lines(b3)
check('V3 after a flagged V2 is measured from V1', () => {
  assert.equal(newB3.since_version, 1)
  assert.deepEqual(newB3.lines[0].changes, [{ label: 'Quantity', old: '5', new: '7' }])
})
const b4 = await approve(b, 4, pi(8, '2027-02-01'))
const noticeB4 = await lastNotice()
check('V3 never answered: the notice says ignore V3', () =>
  assert.ok(noticeB4.startsWith('PI V3 was replaced before you answered it. Ignore V3: V4 includes its changes. Open the Order, review PI V4'), noticeB4))
const newB4 = await lines(b4)
check('a run of two unanswered versions still reaches V1', () => {
  assert.equal(newB4.since_version, 1)
  assert.deepEqual(newB4.unanswered_versions, [3, 2])
  assert.deepEqual(newB4.lines[0].changes, [{ label: 'Quantity', old: '5', new: '8' }])
})
const handoffsB = (await db.query(`select version_number, status, superseded_at is not null as closed from public.order_operations_handoffs
  where order_id = $1 order by version_number`, [b.id])).rows
check('only the newest handoff is live; the others keep what Operations said', () =>
  assert.deepEqual(handoffsB, [
    { version_number: 1, status: 'accepted', closed: true },
    { version_number: 2, status: 'clarification_needed', closed: true },
    { version_number: 3, status: 'awaiting', closed: true },
    { version_number: 4, status: 'awaiting', closed: false }]))

// ── Older data: V1's content was not kept. Never worse than before. ──
const c = await newOrder('BOE-3')
await approve(c, 1, pi(1, '2027-03-01'))
await approve(c, 2, pi(2, '2027-03-01'), false)
const c3 = await approve(c, 3, pi(3, '2027-03-01'))
const newC3 = await lines(c3)
check('V1 content missing: falls back to the version just replaced', () => {
  assert.equal(newC3.available, true)
  assert.equal(newC3.since_version, 2)
  assert.deepEqual(newC3.lines[0].changes, [{ label: 'Quantity', old: '2', new: '3' }])
})
const d = await newOrder('BOE-4')
await approve(d, 1, pi(1, '2027-03-01'))
const d2 = await approve(d, 2, pi(2, '2027-03-01'), false)
const newD2 = await lines(d2)
check('no content: available = false', () => assert.deepEqual(newD2, { available: false, lines: [] }))

console.log(`all ${checks} checks passed`)
