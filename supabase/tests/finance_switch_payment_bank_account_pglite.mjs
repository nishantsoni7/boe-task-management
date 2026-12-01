// Database regression suite for 20270905000000 (Finance: change a pending HDFC
// payment between HDFC PRI and HDFC SEC, from the bank match window).
//
// Applies the REAL migration on an in-memory Postgres (PGlite) over a small stand-in
// for what it depends on: users, finance_payment_requests, bank_statement_lines,
// bank_line_payment_links and the history table. The two things the function leans
// on that are NOT retyped are cut out of the real migrations and run as they are:
// assert_bank_reconcile_door() (20270329000000) and the history's earlier event list
// (20270701000000), so the proof is about the door and the list the application has.
// Stubbed: auth.uid() (a session setting), module_entry_open (admin, or a 'view' grant)
// and actor_has_module_permission (admin, or a grant row named for the action).
//
// NOT part of npm test (PGlite is not a dependency of the app). Run it with a
// directory that has @electric-sql/pglite installed:
//   node supabase/tests/finance_switch_payment_bank_account_pglite.mjs <dir with node_modules/@electric-sql/pglite>
// Expected last line: "all N checks passed".
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const PGLITE_DIR = process.argv[2]
if (!PGLITE_DIR) { console.error('usage: node finance_switch_payment_bank_account_pglite.mjs <dir with @electric-sql/pglite installed>'); process.exit(2) }
const require = createRequire(resolve(PGLITE_DIR) + '/')
const { PGlite } = require('@electric-sql/pglite')
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const mig = (name) => readFileSync(`${REPO}/supabase/migrations/${name}`, 'utf8').replace(/\r\n/g, '\n')
const migration = mig('20270905000000_finance_switch_payment_bank_account.sql')

const realDoor = mig('20270329000000_finance_bank_statements.sql').match(/create or replace function public\.assert_bank_reconcile_door\(\)[\s\S]*?\$fn\$;/)?.[0]
const earlierEvents = mig('20270701000000_finance_confirmed_payments_order_search.sql')
  .match(/alter table public\.finance_payment_request_activity_log\s+add constraint finance_payment_request_activity_log_event_type_check[\s\S]*?\);/)?.[0]
assert.ok(realDoor && earlierEvents, 'the real door and the earlier event list must be found in their migrations')

const U = {
  admin:  '00000000-0000-0000-0000-0000000000a1',
  verify: '00000000-0000-0000-0000-0000000000b1',   // finance.reconcile AND finance.approve
  recOnly:'00000000-0000-0000-0000-0000000000b2',   // finance.reconcile only
  appOnly:'00000000-0000-0000-0000-0000000000b3',   // finance.approve only
  nobody: '00000000-0000-0000-0000-0000000000b4',   // Finance entry, no grant
}
const P = {
  pri:      '00000000-0000-0000-0000-00000000c001',   // pending, HDFC PRI
  pri2:     '00000000-0000-0000-0000-00000000c002',   // pending, HDFC PRI (more cases)
  sec:      '00000000-0000-0000-0000-00000000c003',   // pending, HDFC SEC
  pnb:      '00000000-0000-0000-0000-00000000c004',   // pending, PNB
  verified: '00000000-0000-0000-0000-00000000c005',
  rejected: '00000000-0000-0000-0000-00000000c006',
  asked:    '00000000-0000-0000-0000-00000000c007',   // needs clarification
  gone:     '00000000-0000-0000-0000-00000000c008',   // soft-deleted
  linked:   '00000000-0000-0000-0000-00000000c009',   // PRI, linked to a PRI credit
  linkedTo: '00000000-0000-0000-0000-00000000c00a',   // SEC, linked to a PRI credit (the other-account state)
}
const L = {
  pri:  '00000000-0000-0000-0000-00000000d001',
  pri2: '00000000-0000-0000-0000-00000000d002',
  sec:  '00000000-0000-0000-0000-00000000d003',
}

const db = new PGlite()
let checks = 0
const ok = (name) => { checks += 1; console.log(`  ok  ${name}`) }

await db.exec(`
create schema if not exists auth;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
grant usage on schema public to anon, authenticated, service_role;
grant usage on schema auth to anon, authenticated, service_role;

create table public.users (id uuid primary key, full_name text, role text not null default 'member');
create table public.test_grants (uid uuid, action text);

create function public.module_entry_open(m text) returns boolean language sql stable security definer as $$
  select exists (select 1 from public.users u where u.id = auth.uid() and u.role = 'admin')
      or exists (select 1 from public.test_grants g where g.uid = auth.uid() and g.action = 'view') $$;
create function public.actor_has_module_permission(m text, a text) returns boolean language sql stable security definer as $$
  select exists (select 1 from public.users u where u.id = auth.uid() and u.role = 'admin')
      or exists (select 1 from public.test_grants g where g.uid = auth.uid() and g.action = a) $$;

create table public.finance_payment_requests (
  id uuid primary key, request_number text, status text not null, payment_mode text not null,
  amount numeric not null, payment_date date not null, client_name text, deleted_at timestamptz,
  updated_at timestamptz not null default now());
create table public.bank_statement_lines (id uuid primary key, account text not null);
create table public.bank_line_payment_links (
  id uuid primary key default gen_random_uuid(), payment_id uuid not null, line_id uuid not null,
  amount numeric not null, unlinked_at timestamptz);
create table public.finance_payment_request_activity_log (
  id uuid primary key default gen_random_uuid(), payment_request_id uuid not null, actor_id uuid,
  event_type text not null, payload jsonb not null default '{}'::jsonb, created_at timestamptz not null default now());
`)
await db.exec(realDoor)
await db.exec(`revoke all on function public.assert_bank_reconcile_door() from public, anon; grant execute on function public.assert_bank_reconcile_door() to authenticated;`)
await db.exec(earlierEvents)

await db.exec(`
insert into public.users (id, full_name, role) values
  ('${U.admin}', 'Admin', 'admin'), ('${U.verify}', 'Verifier', 'member'), ('${U.recOnly}', 'Reconciler', 'member'),
  ('${U.appOnly}', 'Approver', 'member'), ('${U.nobody}', 'Nobody', 'member');
insert into public.test_grants values
  ('${U.verify}', 'view'),  ('${U.verify}', 'reconcile'),  ('${U.verify}', 'approve'),
  ('${U.recOnly}', 'view'), ('${U.recOnly}', 'reconcile'),
  ('${U.appOnly}', 'view'), ('${U.appOnly}', 'approve'),
  ('${U.nobody}', 'view');
insert into public.finance_payment_requests (id, request_number, status, payment_mode, amount, payment_date, client_name, deleted_at, updated_at) values
  ('${P.pri}',      'PAY-REQ-2026-0001', 'pending_approval',    'hdfc',     57997, '2026-11-28', 'Siddharth Sir', null, '2026-01-01'),
  ('${P.pri2}',     'PAY-REQ-2026-0002', 'pending_approval',    'hdfc',     10000, '2026-11-28', 'Second Co',    null, '2026-01-01'),
  ('${P.sec}',      'PAY-REQ-2026-0003', 'pending_approval',    'hdfc_sec', 20000, '2026-11-28', 'Third Co',     null, '2026-01-01'),
  ('${P.pnb}',      'PAY-REQ-2026-0004', 'pending_approval',    'pnb',      30000, '2026-11-28', 'Fourth Co',    null, '2026-01-01'),
  ('${P.verified}', 'PAY-REQ-2026-0005', 'approved_unlinked',   'hdfc',     40000, '2026-11-28', 'Fifth Co',     null, '2026-01-01'),
  ('${P.rejected}', 'PAY-REQ-2026-0006', 'rejected',            'hdfc',     50000, '2026-11-28', 'Sixth Co',     null, '2026-01-01'),
  ('${P.asked}',    'PAY-REQ-2026-0007', 'needs_clarification', 'hdfc',     60000, '2026-11-28', 'Seventh Co',   null, '2026-01-01'),
  ('${P.gone}',     'PAY-REQ-2026-0008', 'pending_approval',    'hdfc',     70000, '2026-11-28', 'Eighth Co',    now(), '2026-01-01'),
  ('${P.linked}',   'PAY-REQ-2026-0009', 'pending_approval',    'hdfc',     80000, '2026-11-28', 'Ninth Co',     null, '2026-01-01'),
  ('${P.linkedTo}', 'PAY-REQ-2026-0010', 'pending_approval',    'hdfc_sec', 90000, '2026-11-28', 'Tenth Co',     null, '2026-01-01');
insert into public.bank_statement_lines (id, account) values ('${L.pri}', 'hdfc'), ('${L.pri2}', 'hdfc'), ('${L.sec}', 'hdfc_sec');
insert into public.bank_line_payment_links (payment_id, line_id, amount) values
  ('${P.linked}',   '${L.pri}',  80000),
  ('${P.linkedTo}', '${L.pri2}', 90000);
`)

const as = async (uid) => { await db.query(`select set_config('test.uid', $1, false)`, [uid ?? '']) }
// Who is asking is auth.uid() (as(uid)); the database role is set here, so the readers below can always read.
const call = async (payment, account, role = 'authenticated') => {
  await db.exec('reset role'); await db.exec(`set role ${role}`)
  return (await db.query(`select public.switch_payment_bank_account($1, $2) as r`, [payment, account])).rows[0].r
}
const refused = async (code, payment, account) => {
  await assert.rejects(() => call(payment, account), (e) => e.message.includes(code), `expected ${code}`)
}
const mode = async (id) => (await db.exec('reset role'), await db.query(`select payment_mode from public.finance_payment_requests where id = $1`, [id])).rows[0].payment_mode
const history = async (id) => (await db.exec('reset role'), await db.query(
  `select event_type, actor_id, payload from public.finance_payment_request_activity_log where payment_request_id = $1 order by created_at, id`, [id])).rows
const rest = async (id) => (await db.exec('reset role'), await db.query(
  `select to_jsonb(p) - 'payment_mode' - 'updated_at' as r from public.finance_payment_requests p where id = $1`, [id])).rows[0].r

// ── Apply ──
await as(null)
await db.exec(migration)
ok('the migration applies, self-checks included')
await db.exec(migration)
ok('and applies a second time with no error (idempotent)')

// ── The history's event list ──
{
  const probe = async (type) => db.query(`insert into public.finance_payment_request_activity_log (payment_request_id, event_type) values ($1, $2)`, [P.pri2, type])
  for (const t of ['request_submitted', 'request_merged_in', 'allocation_legacy_client_corrected', 'payment_account_changed']) await probe(t)
  await assert.rejects(() => probe('something_else'), /event_type_check/)
  await db.query(`delete from public.finance_payment_request_activity_log where payment_request_id = $1`, [P.pri2])
  ok('the history still saves every earlier event, saves the new one, and refuses an unknown one')
}

// ── Who ──
await as(null)
await refused('BANK_UNAUTHENTICATED', P.pri, 'hdfc_sec')
ok('nobody signed in is refused')
await as(U.nobody)
await refused('BANK_FORBIDDEN', P.pri, 'hdfc_sec')
ok('a person with Finance entry and no grant is refused')
await as(U.recOnly)
await refused('finance.approve is required', P.pri, 'hdfc_sec')
ok('a person who may reconcile but not verify is refused (approve)')
await as(U.appOnly)
await refused('finance.reconcile is required', P.pri, 'hdfc_sec')
ok('a person who may verify but not reconcile is refused (reconcile)')
await as(U.verify)
await assert.rejects(() => call(P.pri, 'hdfc_sec', 'anon'), /permission denied/)
ok('anon cannot execute it at all')
assert.equal(await mode(P.pri), 'hdfc')
ok('after every refusal the payment is still in HDFC PRI')

// ── The move ──
const before = await rest(P.pri)
await as(U.verify)
const moved = await call(P.pri, 'hdfc_sec')
assert.deepEqual(moved, { payment_id: P.pri, from_account: 'hdfc', account: 'hdfc_sec', changed: true })
assert.equal(await mode(P.pri), 'hdfc_sec')
ok('a verifier moves a pending payment from HDFC PRI to HDFC SEC')
assert.deepEqual(await rest(P.pri), before)
ok('nothing else on the payment moved: amount, date, status, client, number are as they were')
await as(null)
{
  const stamp = (await db.query(`select updated_at > '2026-06-01' as moved from public.finance_payment_requests where id = $1`, [P.pri])).rows[0].moved
  assert.equal(stamp, true)
  const h = await history(P.pri)
  assert.deepEqual(h, [{ event_type: 'payment_account_changed', actor_id: U.verify, payload: { from_account: 'hdfc', to_account: 'hdfc_sec' } }])
  ok('updated_at moved, and the history holds one line: who, from PRI, to SEC')
}

await as(U.verify)
assert.deepEqual(await call(P.pri, 'hdfc_sec'), { payment_id: P.pri, account: 'hdfc_sec', changed: false })
await as(null)
assert.equal((await history(P.pri)).length, 1)
ok('asking for the account it is already in changes nothing and writes no second line')

await as(U.admin)
assert.equal((await call(P.pri, 'hdfc')).changed, true)
assert.equal(await mode(P.pri), 'hdfc')
await as(null)
assert.equal((await history(P.pri)).length, 2)
ok('an admin can move it back, and the history keeps both moves')

await as(U.verify)
assert.equal((await call(P.sec, 'hdfc')).changed, true)
assert.equal(await mode(P.sec), 'hdfc')
ok('the other direction works too (SEC to PRI)')

// ── What it will not do ──
await as(U.verify)
for (const bad of ['pnb', 'paytm', 'canara', 'HDFC', '', 'cash']) await refused('BANK_ACCOUNT_INVALID', P.pri2, bad)
await refused('BANK_ACCOUNT_INVALID', P.pri2, null)
assert.equal(await mode(P.pri2), 'hdfc')
ok('only the two HDFC accounts are accepted (not PNB, Paytm, Canara, a capital, blank or null)')

await refused('BANK_PAYMENT_NOT_IN_A_BANK_ACCOUNT', P.pnb, 'hdfc')
assert.equal(await mode(P.pnb), 'pnb')
ok('a PNB payment is not touched')

for (const id of [P.verified, P.rejected, P.asked]) await refused('BANK_PAYMENT_NOT_PENDING', id, 'hdfc_sec')
for (const id of [P.verified, P.rejected, P.asked]) assert.equal(await mode(id), 'hdfc')
ok('a verified, a rejected and a sent-back payment are not touched: only one waiting for Finance moves')

await refused('BANK_PAYMENT_NOT_FOUND', P.gone, 'hdfc_sec')
await refused('BANK_PAYMENT_NOT_FOUND', '00000000-0000-0000-0000-0000000fffff', 'hdfc_sec')
ok('a deleted or unknown payment is refused as not found')

// ── Bank links ──
await refused('BANK_PAYMENT_HAS_LINKS', P.linked, 'hdfc_sec')
assert.equal(await mode(P.linked), 'hdfc')
ok('a payment linked to a credit in the account it would leave stays where it is')

assert.equal((await call(P.linkedTo, 'hdfc')).changed, true)
assert.equal(await mode(P.linkedTo), 'hdfc')
ok('a payment whose link is already in the account it is going to may move: the move makes it consistent')

await as(null)
await db.query(`update public.bank_line_payment_links set unlinked_at = now() where payment_id = $1`, [P.linked])
await as(U.verify)
assert.equal((await call(P.linked, 'hdfc_sec')).changed, true)
ok('once the link is taken off (unlinked) it moves')

await as(null)
assert.equal((await history(P.pri2)).length, 0)
ok('every refused call left no history line behind')

console.log(`all ${checks} checks passed`)
