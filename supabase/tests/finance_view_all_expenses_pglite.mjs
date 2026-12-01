// Database regression suite for 20270904000000 (Finance: view all expenses, and
// hide Cash journeys).
//
// Applies the REAL migration on an in-memory Postgres (PGlite) over a small
// stand-in for what it depends on: users, the permission registry tables,
// employee_permission_overrides and an `expenses` table with row-level security.
// The expenses policies and the OLD can_view_expense() are NOT retyped here: they
// are cut out of the real migrations 20261220000000 and 20270205120000 and run as
// they are, so the proof is about the policies the application really has.
// Stubbed: auth.uid() (a session setting), module_entry_open (admin, or a 'view'
// row in test_grants) and actor_has_permission (an active, unrevoked, allowed
// override), actor_has_module_permission (admin, or actor_has_permission).
//
// NOT part of npm test (PGlite is not a dependency of the app). Run it with a
// directory that has @electric-sql/pglite installed:
//   node supabase/tests/finance_view_all_expenses_pglite.mjs <dir with node_modules/@electric-sql/pglite>
// Expected last line: "all N checks passed".
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const PGLITE_DIR = process.argv[2]
if (!PGLITE_DIR) { console.error('usage: node finance_view_all_expenses_pglite.mjs <dir with @electric-sql/pglite installed>'); process.exit(2) }
const require = createRequire(resolve(PGLITE_DIR) + '/')
const { PGlite } = require('@electric-sql/pglite')
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const mig = (name) => readFileSync(`${REPO}/supabase/migrations/${name}`, 'utf8')
const migration = mig('20270904000000_finance_view_all_expenses_and_hide_cash_journeys.sql')

// The REAL expenses policies and the REAL previous can_view_expense().
const expensesMigration = mig('20261220000000_finance_expenses.sql')
const billsMigration = mig('20270205120000_expense_reimbursements_and_bills.sql')
const realPolicies = [...expensesMigration.matchAll(/create policy expenses_\w+\s+on public\.expenses[\s\S]*?;/g)].map(m => m[0])
const paidByPolicy = billsMigration.match(/create policy expenses_paid_by_select[\s\S]*?;/)?.[0]
const oldCanView = billsMigration.match(/create or replace function public\.can_view_expense[\s\S]*?\$fn\$;/)?.[0]
assert.ok(realPolicies.length >= 7, `expected the seven real expenses policies, found ${realPolicies.length}`)
assert.ok(paidByPolicy && oldCanView, 'the real payer policy and can_view_expense() must be found in 20270205120000')

const U = {
  admin: '00000000-0000-0000-0000-0000000000a1',
  alice: '00000000-0000-0000-0000-0000000000b1',   // holds view_all_expenses, has Finance entry
  bob:   '00000000-0000-0000-0000-0000000000b2',   // Finance entry only
  carol: '00000000-0000-0000-0000-0000000000b3',   // Finance entry only
  dave:  '00000000-0000-0000-0000-0000000000b4',   // holds view_all_expenses, NO Finance entry
  erin:  '00000000-0000-0000-0000-0000000000b5',   // grant revoked
  fred:  '00000000-0000-0000-0000-0000000000b6',   // holds the old, wider view_all
  gina:  '00000000-0000-0000-0000-0000000000b7',   // inactive account holding the grant
}
const E = {
  alice: '00000000-0000-0000-0000-00000000e001',
  bob:   '00000000-0000-0000-0000-00000000e002',
  carol: '00000000-0000-0000-0000-00000000e003',   // paid for by bob
  gone:  '00000000-0000-0000-0000-00000000e004',   // soft-deleted
}
const FINANCE = '00000000-0000-0000-0000-00000000f001'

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

create table public.users (id uuid primary key, full_name text, role text not null default 'member',
  is_active boolean not null default true, is_deleted boolean not null default false);
grant select on public.users to authenticated;
create table public.permission_modules (id uuid primary key default gen_random_uuid(), module_key text unique not null);
create table public.permission_actions (id uuid primary key default gen_random_uuid(), action_key text unique not null,
  display_name text not null, is_system boolean not null default false);
create table public.module_permission_actions (module_id uuid references public.permission_modules(id),
  action_id uuid references public.permission_actions(id), default_allowed boolean not null default false,
  unique (module_id, action_id));
create table public.employee_permission_overrides (id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id), module_id uuid not null references public.permission_modules(id),
  action_id uuid not null references public.permission_actions(id), allowed boolean not null,
  granted_by uuid, granted_at timestamptz, revoked_by uuid, revoked_at timestamptz,
  unique (user_id, module_id, action_id));
create table public.test_grants (uid uuid, action text);

create function public.module_entry_open(m text) returns boolean language sql stable security definer as $$
  select exists (select 1 from public.users u where u.id = auth.uid() and u.role = 'admin')
      or exists (select 1 from public.test_grants g where g.uid = auth.uid() and g.action = 'view') $$;
create function public.actor_has_permission(m text, a text) returns boolean language sql stable security definer as $$
  select exists (
    select 1 from public.employee_permission_overrides o
      join public.users u on u.id = o.user_id and u.is_active and not u.is_deleted
      join public.permission_modules pm on pm.id = o.module_id and pm.module_key = m
      join public.permission_actions pa on pa.id = o.action_id and pa.action_key = a
     where o.user_id = auth.uid() and o.allowed and o.revoked_at is null) $$;
create function public.actor_has_module_permission(m text, a text) returns boolean language sql stable security definer as $$
  select exists (select 1 from public.users u where u.id = auth.uid() and u.role = 'admin' and u.is_active and not u.is_deleted)
      or public.actor_has_permission(m, a) $$;

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null, updated_by uuid, paid_by uuid,
  amount numeric not null default 0, payee text, deleted_at timestamptz);
alter table public.expenses enable row level security;
grant select, insert, update, delete on public.expenses to authenticated;

insert into public.permission_modules (id, module_key) values ('${FINANCE}', 'finance');
insert into public.permission_actions (action_key, display_name) values ('view', 'View'), ('view_all', 'View All Payments & Finance');
insert into public.users (id, full_name, role, is_active) values
  ('${U.admin}', 'Admin', 'admin', true), ('${U.alice}', 'Alice', 'member', true), ('${U.bob}', 'Bob', 'member', true),
  ('${U.carol}', 'Carol', 'member', true), ('${U.dave}', 'Dave', 'member', true), ('${U.erin}', 'Erin', 'member', true),
  ('${U.fred}', 'Fred', 'member', true), ('${U.gina}', 'Gina', 'member', false);
insert into public.test_grants values ('${U.alice}', 'view'), ('${U.bob}', 'view'), ('${U.carol}', 'view'),
  ('${U.erin}', 'view'), ('${U.fred}', 'view'), ('${U.gina}', 'view');
insert into public.expenses (id, created_by, paid_by, amount, payee, deleted_at) values
  ('${E.alice}', '${U.alice}', null, 100, 'Alice diesel', null),
  ('${E.bob}',   '${U.bob}',   null, 200, 'Bob tea', null),
  ('${E.carol}', '${U.carol}', '${U.bob}', 300, 'Carol courier', null),
  ('${E.gone}',  '${U.carol}', null, 400, 'Carol removed', now());
`)
// The grants a person gets before this migration: only the old, wider view_all.
await db.exec(`
insert into public.employee_permission_overrides (user_id, module_id, action_id, allowed)
select '${U.fred}', '${FINANCE}', id, true from public.permission_actions where action_key = 'view_all';
`)
for (const sql of realPolicies) await db.exec(sql)
await db.exec(paidByPolicy)
await db.exec(oldCanView)
await db.exec(`revoke all on function public.can_view_expense(uuid) from public, anon; grant execute on function public.can_view_expense(uuid) to authenticated;`)

const as = async (uid) => { await db.query(`select set_config('test.uid', $1, false)`, [uid ?? '']) }
const asRole = async (uid) => { await db.exec('reset role'); await as(uid); await db.exec('set role authenticated') }
const asOwner = async () => { await db.exec('reset role'); await as(null) }
const ids = async (sql = `select id from public.expenses order by amount`) => (await db.query(sql)).rows.map(r => r.id)
const names = async () => (await db.query(`select payee from public.expenses order by amount`)).rows.map(r => r.payee)
const canView = async (id) => (await db.query(`select public.can_view_expense($1) as v`, [id])).rows[0].v
const grant = async (uid, action, revoked = false) => {
  await asOwner()
  await db.query(`insert into public.employee_permission_overrides (user_id, module_id, action_id, allowed, revoked_at)
                  select $1, $2, pa.id, true, ${revoked ? 'now()' : 'null'} from public.permission_actions pa where pa.action_key = $3`,
                 [uid, FINANCE, action])
}

// ── Before: nobody but the wider view_all holder and the admin reads other people's expenses ──
await asRole(U.alice)
assert.deepEqual(await names(), ['Alice diesel'])
await asRole(U.bob)
assert.deepEqual(await names(), ['Bob tea', 'Carol courier'])
await asRole(U.fred)
assert.equal((await names()).length, 4)
ok('before the migration: an ordinary person reads their own (and what they paid for); view_all reads all four')

// ── Apply ──
await asOwner()
await db.exec(migration)
ok('the migration applies, self-checks included')
await db.exec(migration)
ok('and applies a second time with no error (idempotent)')

// ── Registration ──
{
  const rows = (await db.query(`select pa.action_key, mpa.default_allowed from public.module_permission_actions mpa
      join public.permission_actions pa on pa.id = mpa.action_id join public.permission_modules pm on pm.id = mpa.module_id
     where pm.module_key = 'finance' and pa.action_key in ('view_all_expenses', 'hide_cash_journeys') order by 1`)).rows
  assert.deepEqual(rows, [{ action_key: 'hide_cash_journeys', default_allowed: false }, { action_key: 'view_all_expenses', default_allowed: false }])
  ok('both actions are registered against Finance, deny-by-default')
  const g = (await db.query(`select count(*)::int as n from public.employee_permission_overrides o
      join public.permission_actions pa on pa.id = o.action_id and pa.action_key in ('view_all_expenses', 'hide_cash_journeys')`)).rows[0].n
  assert.equal(g, 0)
  ok('the migration grants nothing to anybody')
}

// ── Nothing changes until somebody is granted ──
await asRole(U.alice)
assert.deepEqual(await names(), ['Alice diesel'])
ok('with no grant, Alice still reads only her own expense')

// ── Grant Alice the new action ──
await grant(U.alice, 'view_all_expenses')
await grant(U.dave, 'view_all_expenses')
await grant(U.erin, 'view_all_expenses', true)
await grant(U.gina, 'view_all_expenses')

await asRole(U.alice)
assert.deepEqual(await names(), ['Alice diesel', 'Bob tea', 'Carol courier', 'Carol removed'])
ok('a holder reads every expense in the company (the screen already hides soft-deleted ones)')

await asRole(U.bob)
assert.deepEqual(await names(), ['Bob tea', 'Carol courier'])
ok('an ordinary person is unchanged: their own and what they paid for')

await asRole(U.dave)
assert.deepEqual(await names(), [])
ok('a holder WITHOUT Finance entry reads nothing (the module gate still applies)')

await asRole(U.erin)
assert.deepEqual(await names(), [])
ok('a revoked grant reads nothing')

await asRole(U.gina)
assert.deepEqual(await names(), [])
ok('an inactive account holding the grant reads nothing')

await asRole(U.fred)
assert.equal((await names()).length, 4)
await asRole(U.carol)
assert.deepEqual(await names(), ['Carol courier', 'Carol removed'])
ok('the wider view_all still reads all four, and an ordinary author is unchanged')

await asRole(U.admin)
assert.equal((await names()).length, 4)
ok('an administrator still reads everything')

// ── Read only: the holder can change nothing that is not theirs ──
await asRole(U.alice)
{
  const upd = await db.query(`update public.expenses set amount = 999, updated_by = $1 where id = $2 returning id`, [U.alice, E.bob])
  assert.equal(upd.rows.length, 0)
  const forged = await db.query(`update public.expenses set amount = 999, updated_by = $1, created_by = $1 where id = $2 returning id`, [U.alice, E.bob])
  assert.equal(forged.rows.length, 0)
  const del = await db.query(`delete from public.expenses where id = $1 returning id`, [E.bob])
  assert.equal(del.rows.length, 0)
  const delRows = await db.query(`delete from public.expenses where id = any($1) returning id`, [[E.carol, E.gone]])
  assert.equal(delRows.rows.length, 0)
  await asOwner()
  const after = (await db.query(`select id, amount from public.expenses where id = any($1) order by amount`, [[E.bob, E.carol, E.gone]])).rows
  assert.deepEqual(after.map(r => Number(r.amount)), [200, 300, 400])
  ok('a holder cannot edit, re-author or delete anybody else’s expense (rows untouched)')
}
await asRole(U.alice)
{
  const own = await db.query(`update public.expenses set amount = 150, updated_by = $1 where id = $2 returning id`, [U.alice, E.alice])
  assert.equal(own.rows.length, 1)
  ok('a holder can still correct their OWN expense')
  const ownDel = await db.query(`delete from public.expenses where id = $1 returning id`, [E.alice])
  assert.equal(ownDel.rows.length, 0)
  ok('and, as for everybody, no client role hard-deletes (a removal is a soft delete the app makes)')
  await assert.rejects(
    () => db.query(`insert into public.expenses (created_by, amount) values ($1, 1)`, [U.bob]),
    /row-level security/)
  ok('a holder cannot record an expense in somebody else’s name either')
}

// ── The bills door: can_view_expense() ──
await asRole(U.alice)
assert.equal(await canView(E.bob), true)
assert.equal(await canView(E.carol), true)
await asRole(U.bob)
assert.equal(await canView(E.alice), false)
assert.equal(await canView(E.carol), true)   // the payer
await asRole(U.carol)
assert.equal(await canView(E.alice), false)
assert.equal(await canView(E.carol), true)   // the author
await asRole(U.dave)
assert.equal(await canView(E.bob), false)
await asRole(U.fred)
assert.equal(await canView(E.bob), true)
await asRole(U.erin)
assert.equal(await canView(E.bob), false)
await asRole(null)
assert.equal(await canView(E.bob), false)
ok('can_view_expense(): holder, payer, author, view_all yes; non-holder, no entry, revoked, signed out no')

// ── Shape ──
await asOwner()
{
  const pol = (await db.query(`select policyname, cmd from pg_policies where schemaname = 'public' and tablename = 'expenses'
                                  and (coalesce(qual, '') || coalesce(with_check, '')) like '%view_all_expenses%'`)).rows
  assert.deepEqual(pol, [{ policyname: 'expenses_view_all_expenses_select', cmd: 'SELECT' }])
  ok('exactly one policy names the new action, and it is a SELECT')
  const fn = (await db.query(`select count(*)::int as n from pg_proc where prosrc like '%hide_cash_journeys%'`)).rows[0].n
  const pols = (await db.query(`select count(*)::int as n from pg_policies where (coalesce(qual, '') || coalesce(with_check, '')) like '%hide_cash_journeys%'`)).rows[0].n
  assert.equal(fn + pols, 0)
  ok('no database function or policy reads hide_cash_journeys: it is a restriction the app draws')
  const anon = (await db.query(`select has_function_privilege('anon', 'public.can_view_expense(uuid)', 'execute') as a,
                                       has_function_privilege('authenticated', 'public.can_view_expense(uuid)', 'execute') as b`)).rows[0]
  assert.deepEqual(anon, { a: false, b: true })
  ok('can_view_expense(): anon cannot run it, authenticated can')
}

// ── The migration refuses to leave a write policy behind ──
{
  await db.exec(`create policy sneaky_write on public.expenses for update to authenticated
                   using (public.actor_has_permission('finance', 'view_all_expenses'))`)
  await assert.rejects(() => db.exec(migration), /no write policy may depend on view_all_expenses/)
  await db.exec(`drop policy sneaky_write on public.expenses`)
  await db.exec(migration)
  ok('a write policy naming the new action makes the migration abort; without it, it applies again')
}

console.log(`all ${checks} checks passed`)
