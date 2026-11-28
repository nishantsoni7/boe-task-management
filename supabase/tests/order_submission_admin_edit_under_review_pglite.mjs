// Database regression suite for 20270511000000 (a PI with management is locked
// for Sales, not for an admin).
//
// Applies the REAL migration on an in-memory Postgres (PGlite) over a small
// stand-in for what it depends on. The pieces the change must cooperate with are
// taken VERBATIM from the migrations that define them, not retyped:
//   the four doors as they stood before it (so the drop and restate are exercised),
//   can_edit_order_submission, can_write_order_submission_file (20260908),
//   can_admin_edit_order_submission (20260927),
//   the document tables, guards, key parts, event log and the trigger that
//   carries documents with the PI (20270112),
//   the internal-details guard (20270122).
// Stubbed: auth.uid() (a session setting), resolve_permission, the reviewer's
// open-order check, and order_submissions reduced to the columns these functions
// read. The status-transition trigger is not installed: the approve and return
// checks set the status directly, as only the document trigger is under test.
//
// NOT part of npm test (PGlite is not a dependency of the app). Run it with a
// directory that has @electric-sql/pglite installed:
//   node supabase/tests/order_submission_admin_edit_under_review_pglite.mjs <dir>
// Expected last line: "all N checks passed".
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const PGLITE_DIR = process.argv[2]
if (!PGLITE_DIR) { console.error('usage: node order_submission_admin_edit_under_review_pglite.mjs <dir with @electric-sql/pglite installed>'); process.exit(2) }
const require = createRequire(resolve(PGLITE_DIR) + '/')
const { PGlite } = require('@electric-sql/pglite')
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (name) => readFileSync(`${REPO}/supabase/migrations/${name}`, 'utf8').replace(/\r\n/g, '\n')

const F = {
  pi: '20260908000000_order_pi_submissions.sql',
  admin: '20260927000000_order_submission_admin_amendment.sql',
  docs: '20270112000000_order_document_submissions.sql',
  internal: '20270122000000_order_submission_internal_details.sql',
  highlight: '20270210000000_order_submission_highlight_remark.sql',
  sales: '20270211000000_order_submission_sales_order_details.sql',
  sample: '20270320000000_order_submission_sample_type.sql',
  change: '20270511000000_order_submission_admin_edit_under_review.sql',
}

/** The real `create or replace function public.<name>(` … `$$;` block from a migration. */
function fnFrom(file, name) {
  const sql = read(file)
  const start = sql.lastIndexOf(`create or replace function public.${name}(`)
  assert.ok(start >= 0, `${name} not found in ${file}`)
  const end = sql.indexOf('\n$$;', sql.indexOf('as $$', start))
  assert.ok(end > start, `${name} has no end in ${file}`)
  return sql.slice(start, end + 4)
}
const between = (file, from, to) => {
  const sql = read(file)
  const start = sql.indexOf(from)
  const end = sql.indexOf(to, start)
  assert.ok(start >= 0 && end > start, `no slice ${from}`)
  return sql.slice(start, end)
}

const U = {
  admin: '00000000-0000-0000-0000-0000000000a1',
  gone: '00000000-0000-0000-0000-0000000000a2',     // an admin who has left
  sales: '00000000-0000-0000-0000-0000000000b1',    // owns the PI
  approver: '00000000-0000-0000-0000-0000000000b2', // reviews PIs, is not an admin
}
const PI = {
  submitted: '10000000-0000-0000-0000-000000000001',
  draft: '10000000-0000-0000-0000-000000000002',
  order: '10000000-0000-0000-0000-000000000003',
  returned: '10000000-0000-0000-0000-000000000004',
  bare: '10000000-0000-0000-0000-000000000005',
  rejected: '10000000-0000-0000-0000-000000000006',
}
const ORDER = '20000000-0000-0000-0000-000000000001'
const SET = (n) => `30000000-0000-0000-0000-00000000000${n}`
const FILE = (n) => `40000000-0000-0000-0000-00000000000${n}`
const key = (pi, set, category, n, ext = 'pdf') => `pi-documents/${pi}/${set}/${category}/${FILE(n)}.${ext}`

const db = new PGlite()
let checks = 0
const ok = (name) => { checks += 1; console.log(`  ok  ${name}`) }
const as = (uid) => db.exec(`select set_config('test.uid', '${uid ?? ''}', false)`)
const one = async (sql, params = []) => (await db.query(sql, params)).rows[0]
const rpc = async (name, args) => {
  const list = args.map((_, i) => `$${i + 1}`).join(', ')
  return (await db.query(`select public.${name}(${list}) as r`, args)).rows[0].r
}
async function refused(promise, marker, name) {
  await assert.rejects(promise, (e) => { assert.match(String(e.message), new RegExp(marker)); return true })
  ok(name)
}

const highlight = (pi, text) => rpc('set_order_submission_highlight_remark', [pi, text, null])
const sample = (pi, type) => rpc('set_order_submission_sample_type', [pi, type, null])
const salesDetails = (pi, lead, reason) => (reason === undefined
  ? rpc('set_order_submission_sales_details', [pi, null, lead, null])
  : rpc('set_order_submission_sales_details', [pi, null, lead, null, reason]))
const details = { order_confirmation_date: '2026-10-20', due_date: '2026-12-15', middleman_commission: 'no' }
const internal = (pi, d, reason) => (reason === undefined
  ? rpc('save_order_submission_internal_details', [pi, JSON.stringify(d), null, false])
  : rpc('save_order_submission_internal_details', [pi, JSON.stringify(d), null, false, reason]))
const amend = (pi, replaces, id, files) => rpc('amend_order_submission_documents', [pi, replaces, id, JSON.stringify(files)])
const uploaded = (path, owner, mime = 'application/pdf', size = 1000) => db.query(
  `insert into storage.objects (bucket_id, name, owner_id, metadata) values ('order-files', $1, $2, $3)`,
  [path, owner, JSON.stringify({ mimetype: mime, size: String(size) })])
const docStatus = async (id) => (await one('select status from public.order_document_submissions where id = $1', [id]))?.status
/** A submission recorded the way Sending the PI records it, without going through submit. */
async function sendSet(pi, set, paths) {
  for (const p of paths) await uploaded(p, U.sales)
  await db.exec(`select set_config('test.skip', '', false)`)
  await db.query(`insert into public.order_document_submissions
    (id, stage, pi_submission_id, includes_design_files, includes_client_po, design_mode, status, snapshot_sha256, file_count, submitted_by)
    values ($1, 'initial', $2, $3, $4, $5, 'pending_admin', $6, $7, $8)`,
    [set, pi, paths.some(p => p.includes('/design_files/')), paths.some(p => p.includes('/client_po/')),
     paths.some(p => p.includes('/design_files/')) ? 'add' : null, 'a'.repeat(64), paths.length, U.sales])
  await db.query(`insert into public.order_document_submission_files
    (submission_id, category, storage_path, storage_object_id, file_name, mime_type, size_bytes)
    select $1, split_part(o.name, '/', 4), o.name, o.id, split_part(o.name, '/', 5), 'application/pdf', 1000
      from storage.objects o where o.name = any($2::text[])`, [set, paths])
}

// ═══ The stand-in ═══════════════════════════════════════════════════════════
await db.exec(`
create schema if not exists auth;
create schema if not exists storage;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;

create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner_id text, metadata jsonb);

create table public.users (id uuid primary key, role text not null default 'member',
  is_active boolean not null default true, is_deleted boolean not null default false);
create table public.orders (id uuid primary key);
create table public.order_activity_log (id uuid primary key default gen_random_uuid(), order_id uuid, actor_id uuid,
  event_type text, payload jsonb);
create table public.order_operations_reviewers (user_id uuid, duty text);
create table public.order_submissions (
  id uuid primary key, status text not null, order_id uuid references public.orders(id),
  created_by uuid, submitted_by uuid, approved_by uuid, rejected_by uuid, review_note text,
  row_version integer not null default 1, updated_at timestamptz,
  grand_total numeric, order_highlight_remark text, sample_type text, salesperson_id uuid, lead_source text,
  order_confirmation_date date, due_date date,
  internal_details_confirmed_at timestamptz, internal_details_confirmed_by uuid,
  source_workbook_sha256 text);
create table public.order_submission_activity (id uuid primary key default gen_random_uuid(), submission_id uuid, actor_id uuid,
  action text, previous_status text, new_status text, note text, metadata jsonb);
create table public.order_submission_middleman_commissions (submission_id uuid primary key,
  middleman_commission text, middleman_recipient text, middleman_commission_basis text, middleman_commission_amount numeric,
  middleman_commission_percent numeric, middleman_commission_percent_of text, updated_at timestamptz, updated_by uuid);

create function public.in_test_data_cleanup() returns boolean language sql stable as $$ select false $$;
create function public.resolve_permission(uuid, text, text) returns boolean language sql stable as $$ select true $$;
create function public.operations_reviewer_can_open_order(uuid, uuid) returns boolean language sql stable as $$ select true $$;
create function public.order_submission_internal_details_problem(uuid) returns text language sql stable as $$ select null::text $$;
`)

for (const [file, name] of [
  [F.pi, 'assert_order_submission_actor'], [F.pi, 'log_order_submission_activity'],
  [F.pi, 'can_edit_order_submission'], [F.pi, 'can_write_order_submission_file'],
  [F.admin, 'can_admin_edit_order_submission'],
  [F.docs, 'order_pi_document_key_parts'],
  [F.highlight, 'set_order_submission_highlight_remark'], [F.sample, 'set_order_submission_sample_type'],
  [F.sales, 'set_order_submission_sales_details'], [F.internal, 'save_order_submission_internal_details'],
]) await db.exec(fnFrom(file, name))

await db.exec(between(F.docs, 'create table if not exists public.order_document_submissions (',
  'comment on table public.order_document_submission_events'))
await db.exec(fnFrom(F.docs, 'order_document_log_event'))
await db.exec(fnFrom(F.docs, 'can_upload_pi_document_file'))
await db.exec(fnFrom(F.docs, 'order_document_submissions_guard'))
await db.exec(fnFrom(F.docs, 'order_document_append_only_guard'))
await db.exec(fnFrom(F.docs, 'order_submissions_carry_initial_documents'))
await db.exec(fnFrom(F.internal, 'order_submissions_internal_details_guard'))
await db.exec(`
create trigger order_document_submissions_guard before insert or update or delete on public.order_document_submissions
  for each row execute function public.order_document_submissions_guard();
create trigger order_document_submission_files_guard before update or delete on public.order_document_submission_files
  for each row execute function public.order_document_append_only_guard();
create trigger order_submissions_carry_initial_documents after update of status, order_id on public.order_submissions
  for each row execute function public.order_submissions_carry_initial_documents();
create trigger order_submissions_internal_details_guard before update on public.order_submissions
  for each row execute function public.order_submissions_internal_details_guard();
`)

await db.query(`insert into public.users (id, role, is_active) values
  ($1, 'admin', true), ($2, 'admin', false), ($3, 'member', true), ($4, 'member', true)`, [U.admin, U.gone, U.sales, U.approver])
await db.query(`insert into public.orders (id) values ($1)`, [ORDER])
const stamp = '2026-10-30T05:00:00Z'
for (const [id, status, order] of [
  [PI.submitted, 'submitted', null], [PI.draft, 'draft', null], [PI.order, 'approved', ORDER],
  [PI.returned, 'needs_changes', null], [PI.bare, 'submitted', null], [PI.rejected, 'rejected', null],
]) {
  await db.query(`insert into public.order_submissions
    (id, status, order_id, created_by, submitted_by, order_confirmation_date, due_date, internal_details_confirmed_at, internal_details_confirmed_by, lead_source)
    values ($1, $2, $3, $4, $4, '2026-10-20', '2026-12-10', $5, $4, 'website')`, [id, status, order, U.sales, stamp])
}

// ═══ The real migration ═════════════════════════════════════════════════════
await db.exec(read(F.change))
ok('the migration applies, and its own proof block passes')

assert.equal((await one(`select count(*)::int as n from pg_proc where proname = 'save_order_submission_internal_details'`)).n, 1)
assert.equal((await one(`select count(*)::int as n from pg_proc where proname = 'set_order_submission_sales_details'`)).n, 1)
ok('exactly one signature of each changed door remains')

// ═══ Who may change a PI with management ════════════════════════════════════
await as(U.sales)
await refused(highlight(PI.submitted, 'x'), 'ORDER_SUBMISSION_NOT_EDITABLE', 'Sales cannot change the highlight of a PI with management')
await refused(sample(PI.submitted, 'sample_order'), 'ORDER_SUBMISSION_NOT_EDITABLE', 'nor the sample choice')
await refused(salesDetails(PI.submitted, 'reference', 'because'), 'ORDER_SUBMISSION_NOT_EDITABLE', 'nor the lead source, even with a reason')
await refused(internal(PI.submitted, details, 'because'), 'ORDER_SUBMISSION_NOT_EDITABLE', 'nor the dates, even with a reason')

await as(U.approver)
await refused(highlight(PI.submitted, 'x'), 'ORDER_SUBMISSION_NOT_EDITABLE', 'an approver who is not an admin cannot either')

await as(U.gone)
await refused(highlight(PI.submitted, 'x'), 'ORDER_SUBMISSION_NOT_EDITABLE', 'an admin who has left cannot either')

await as(U.admin)
assert.equal((await one('select public.can_edit_order_submission($1) as v', [PI.submitted])).v, false)
ok('can_edit_order_submission stays the owner rule: false for an admin on a submitted PI')

await highlight(PI.submitted, 'Fragile, ship last')
assert.equal((await one('select order_highlight_remark as v from public.order_submissions where id = $1', [PI.submitted])).v, 'Fragile, ship last')
ok('an admin changes the highlight on a PI with management, with no reason')

await sample(PI.submitted, 'sample_order')
assert.equal((await one('select sample_type as v from public.order_submissions where id = $1', [PI.submitted])).v, 'sample_order')
ok('an admin changes the sample choice, with no reason')

await refused(salesDetails(PI.submitted, 'reference'), 'ORDER_SUBMISSION_REASON_REQUIRED', 'a lead source change without a reason is refused')
await refused(salesDetails(PI.submitted, 'reference', '   '), 'ORDER_SUBMISSION_REASON_REQUIRED', 'a blank reason is no reason')
await refused(salesDetails(PI.submitted, 'reference', 'x'.repeat(501)), 'ORDER_SUBMISSION_REASON_TOO_LONG', 'a reason over 500 characters is refused')
await salesDetails(PI.submitted, 'reference', 'Client came by reference')
let row = await one(`select note from public.order_submission_activity
  where submission_id = $1 and metadata ? 'sales_details_changed' order by note desc limit 1`, [PI.submitted])
assert.equal(row.note, 'Client came by reference')
ok('with a reason it saves, and the reason is in the activity trail')

await refused(internal(PI.submitted, details), 'ORDER_SUBMISSION_REASON_REQUIRED', 'a date change without a reason is refused')
await internal(PI.submitted, details, 'Client moved the date')
row = await one(`select due_date::text as due, internal_details_confirmed_at as at, internal_details_confirmed_by as who
  from public.order_submissions where id = $1`, [PI.submitted])
assert.equal(row.due, '2026-12-15')
ok('with a reason the dates save')
assert.ok(row.at, 'the confirmation stamp must stay')
assert.equal(row.who, U.sales)
ok('an admin change leaves Sales\' confirmation of the internal details in place')
row = await one(`select note from public.order_submission_activity where submission_id = $1 and metadata ? 'commission_changed'
  and note = 'Client moved the date'`, [PI.submitted])
assert.ok(row)
ok('the date reason is in the activity trail')

// ═══ What did not move ══════════════════════════════════════════════════════
await as(U.sales)
await highlight(PI.draft, 'Own draft')
ok('the owner still edits a draft, no reason asked')
await internal(PI.draft, details)
row = await one('select internal_details_confirmed_at as at from public.order_submissions where id = $1', [PI.draft])
assert.equal(row.at, null)
ok('and a draft save still clears the confirmation, so Sales confirms again before submitting')
await salesDetails(PI.draft, 'whatsapp', 'ignored')
row = await one(`select note from public.order_submission_activity where submission_id = $1 and metadata ? 'sales_details_changed'`, [PI.draft])
assert.equal(row.note, null)
ok('a reason on the owner\'s path is not recorded as an admin amendment')

await as(U.admin)
await highlight(PI.returned, 'Admin on a returned PI')
ok('an admin on a returned PI passes the owner rule as before, no reason asked')
await refused(highlight(PI.order, 'x'), 'ORDER_SUBMISSION_NOT_EDITABLE', 'a PI that is an Order refuses the highlight')
await refused(salesDetails(PI.order, 'reference', 'because'), 'ORDER_SUBMISSION_NOT_EDITABLE', 'and the lead source')
await refused(internal(PI.order, details, 'because'), 'ORDER_SUBMISSION_NOT_EDITABLE', 'and the dates: an Order changes as a new version')
await refused(highlight(PI.rejected, 'x'), 'ORDER_SUBMISSION_NOT_EDITABLE', 'a closed PI is not with management either')
assert.equal((await one('select public.can_amend_order_submission_under_review($1) as v', [PI.rejected])).v, false)
ok('and the authority says so')

// ═══ The upload rule ════════════════════════════════════════════════════════
const canUpload = async (path) => (await one('select public.can_upload_pi_document_file($1) as v', [path])).v
const NEW_KEY = key(PI.submitted, SET(9), 'client_po', 9)
await as(U.admin)
assert.equal(await canUpload(NEW_KEY), true)
ok('an admin may upload to a PI with management, under a new id')
assert.equal(await canUpload(key(PI.order, SET(9), 'client_po', 9)), false)
ok('but not to a PI that is an Order')
await as(U.sales)
assert.equal(await canUpload(NEW_KEY), false)
ok('Sales may not upload to a PI with management')
assert.equal(await canUpload(key(PI.draft, SET(9), 'client_po', 9)), true)
ok('and still may to their own draft')
await as(U.approver)
assert.equal(await canUpload(NEW_KEY), false)
ok('an approver who is not an admin may not upload')

// ═══ Changing the files ═════════════════════════════════════════════════════
const PO = key(PI.submitted, SET(1), 'client_po', 1)
const PLAN = key(PI.submitted, SET(1), 'design_files', 2)
await sendSet(PI.submitted, SET(1), [PO, PLAN])
const carried = [{ path: PO, file_name: 'po.pdf' }, { path: PLAN, file_name: 'plan.pdf' }]

await as(U.admin)
assert.equal(await canUpload(key(PI.submitted, SET(1), 'client_po', 9)), false)
ok('a set already recorded stays sealed, even to an admin')

await as(U.sales)
await refused(amend(PI.submitted, SET(1), SET(2), carried), 'ORDER_SUBMISSION_NOT_EDITABLE', 'Sales cannot change the files of a PI with management')
await as(U.approver)
await refused(amend(PI.submitted, SET(1), SET(2), carried), 'ORDER_SUBMISSION_NOT_EDITABLE', 'nor can an approver who is not an admin')
await as(U.admin)
await refused(amend(PI.order, null, SET(2), []), 'ORDER_SUBMISSION_NOT_EDITABLE', 'nor can an admin once the PI is an Order')
await refused(amend(PI.submitted, SET(7), SET(2), carried), 'ORDER_DOCUMENT_STALE', 'a screen showing an older set is refused')
assert.equal(await docStatus(SET(1)), 'pending_admin')

const ADDED = key(PI.submitted, SET(2), 'design_files', 3)
await refused(amend(PI.submitted, SET(1), SET(2), [...carried, { path: ADDED, file_name: 'new.pdf' }]),
  'ORDER_DOCUMENT_FILE_MISSING', 'a file that was never uploaded is refused')
await uploaded(ADDED, U.sales)
await refused(amend(PI.submitted, SET(1), SET(2), [...carried, { path: ADDED, file_name: 'new.pdf' }]),
  'ORDER_DOCUMENT_FILE_NOT_YOURS', 'a new file must be the caller\'s own upload')
await db.query('update storage.objects set owner_id = $1 where name = $2', [U.admin, ADDED])
await refused(amend(PI.submitted, SET(1), SET(2), [...carried, { path: key(PI.draft, SET(2), 'client_po', 4), file_name: 'x.pdf' }]),
  'ORDER_DOCUMENT_FILE_PATH_INVALID', 'a file of another PI is refused')
await refused(amend(PI.submitted, SET(1), SET(2), [...carried, carried[0]]), 'ORDER_DOCUMENT_FILE_DUPLICATE', 'a file listed twice is refused')
assert.equal(await docStatus(SET(1)), 'pending_admin')
ok('every refusal left the set on show untouched')

const WRONG = key(PI.submitted, SET(2), 'client_po', 5)
await uploaded(WRONG, U.admin, 'text/plain')
await refused(amend(PI.submitted, SET(1), SET(2), [...carried, { path: WRONG, file_name: 'x.pdf' }]),
  'ORDER_DOCUMENT_FILE_TYPE', 'a file of the wrong type is refused')
await db.query(`delete from storage.objects where name = $1`, [WRONG])

// Add: the whole new set is recorded, the old one retired.
await amend(PI.submitted, SET(1), SET(2), [...carried, { path: ADDED, file_name: 'new.pdf' }])
row = await one(`select status, admin_reason, admin_decided_by from public.order_document_submissions where id = $1`, [SET(1)])
assert.equal(row.status, 'rejected_admin')
assert.match(row.admin_reason, /^Replaced by an administrator/)
assert.equal(row.admin_decided_by, U.admin)
ok('adding a file retires the set on show, saying why')
row = await one(`select status, file_count, resubmission_of, includes_design_files, includes_client_po, submitted_by
  from public.order_document_submissions where id = $1`, [SET(2)])
assert.deepEqual(row, { status: 'pending_admin', file_count: 3, resubmission_of: SET(1),
  includes_design_files: true, includes_client_po: true, submitted_by: U.admin })
ok('and records the whole new set as the pending one, linked to the old')
assert.equal((await one('select count(*)::int as n from public.order_document_submission_files where submission_id = $1', [SET(1)])).n, 2)
ok('the old set\'s files stay in the history')
assert.equal((await one(`select count(*)::int as n from public.order_document_submission_events
  where submission_id = $1 and event = 'admin_rejected'`, [SET(1)])).n, 1)
assert.equal((await one(`select count(*)::int as n from public.order_document_submission_events
  where submission_id = $1 and event = 'submitted'`, [SET(2)])).n, 1)
ok('both moves are in the document trail')
assert.ok(await one(`select 1 as y from public.order_submission_activity where submission_id = $1 and metadata ? 'documents_changed'`, [PI.submitted]))
ok('and the PI\'s activity trail says the files changed')

// Remove: the same door, a smaller set.
await amend(PI.submitted, SET(2), SET(3), [{ path: PLAN, file_name: 'plan.pdf' }, { path: ADDED, file_name: 'new.pdf' }])
row = await one(`select includes_client_po, includes_design_files, file_count from public.order_document_submissions where id = $1`, [SET(3)])
assert.deepEqual(row, { includes_client_po: false, includes_design_files: true, file_count: 2 })
ok('removing the PO records a set without it')
await refused(amend(PI.submitted, SET(3), SET(4), [{ path: PO, file_name: 'po.pdf' }]),
  'ORDER_DOCUMENT_FILE_PATH_INVALID', 'a file already removed cannot be carried back in')

// Empty: nothing pending is left.
await amend(PI.submitted, SET(3), null, [])
assert.equal((await one(`select count(*)::int as n from public.order_document_submissions
  where pi_submission_id = $1 and status = 'pending_admin'`, [PI.submitted])).n, 0)
ok('removing the last file leaves the PI with no pending set')

// A PI sent with nothing can be given its first file.
const FIRST = key(PI.bare, SET(5), 'client_po', 6)
await uploaded(FIRST, U.admin)
await refused(amend(PI.bare, SET(1), SET(5), [{ path: FIRST, file_name: 'po.pdf' }]), 'ORDER_DOCUMENT_STALE',
  'a PI with no set refuses a screen that thinks it has one')
await amend(PI.bare, null, SET(5), [{ path: FIRST, file_name: 'po.pdf' }])
assert.equal(await docStatus(SET(5)), 'pending_admin')
ok('a PI sent with no files can be given one')

// The new set is decided with the PI, by the real trigger.
await db.query(`update public.order_submissions set status = 'approved', order_id = $1, approved_by = $2 where id = $3`, [ORDER, U.admin, PI.bare])
assert.equal(await docStatus(SET(5)), 'awaiting_operations')
ok('approval carries the admin\'s set to Operations, as it carries Sales\' set')

const BACK = key(PI.returned, SET(6), 'client_po', 7)
await db.query(`update public.order_submissions set status = 'submitted' where id = $1`, [PI.returned])
await uploaded(BACK, U.admin)
await amend(PI.returned, null, SET(6), [{ path: BACK, file_name: 'po.pdf' }])
await db.query(`update public.order_submissions set status = 'needs_changes', review_note = 'Fix it', rejected_by = $1 where id = $2`, [U.admin, PI.returned])
row = await one('select status, admin_reason from public.order_document_submissions where id = $1', [SET(6)])
assert.equal(row.status, 'rejected_admin')
assert.match(row.admin_reason, /^PI returned for changes: Fix it/)
ok('a return sends the admin\'s set back with the PI\'s own reason')
await refused(amend(PI.returned, null, SET(7), []), 'ORDER_SUBMISSION_NOT_EDITABLE', 'and the door closes the moment the PI leaves management')

await refused(db.query('delete from public.order_document_submission_files where submission_id = $1', [SET(1)]),
  'ORDER_DOCUMENT_HISTORY_IMMUTABLE', 'the file history is still append-only')

console.log(`all ${checks} checks passed`)
