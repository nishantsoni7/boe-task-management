// Database regression suite for 20271033000000 (Orders: Sales performance, piece 1).
//
// Applies the REAL migration on an in-memory Postgres (PGlite) over a small
// stand-in for what it depends on: auth.uid() (a session setting), the
// permission tables, actor_has_module_permission (a grants table + the admin
// role), module_entry_open, order_advance_position (a table of answers), and
// only the columns of orders / order_submissions / order_pi_versions /
// scoreboard_targets the read touches. It also applies the REAL
// 20271029000000 (dispatch_plan_sales) on the same rows, to prove both count a
// sale the same way (the Revenue card's rule).
//
// NOT part of npm test (PGlite is not a dependency of the app). Run it with a
// directory that has @electric-sql/pglite installed:
//   node supabase/tests/sales_performance_pglite.mjs <dir with node_modules/@electric-sql/pglite>
// Expected last line: "all N checks passed".
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const PGLITE_DIR = process.argv[2]
if (!PGLITE_DIR) { console.error('usage: node sales_performance_pglite.mjs <dir with @electric-sql/pglite installed>'); process.exit(2) }
const require = createRequire(resolve(PGLITE_DIR) + '/')
const { PGlite } = require('@electric-sql/pglite')
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const sql = name => readFileSync(`${REPO}/supabase/migrations/${name}`, 'utf8').replace(/\r/g, '')

const U = {
  admin:  '00000000-0000-4000-8000-0000000000a1', // sees it through the admin role
  head:   '00000000-0000-4000-8000-0000000000b1', // holds view_sales_performance
  sales1: '00000000-0000-4000-8000-0000000000c1', // salesperson, no grant
  sales2: '00000000-0000-4000-8000-0000000000c2', // salesperson with a target only
  gone:   '00000000-0000-4000-8000-0000000000c3', // left the company, sold last month
  noentry:'00000000-0000-4000-8000-0000000000d1', // holds the grant, cannot open Orders
}

const db = new PGlite()
await db.exec(`
create schema if not exists auth;
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
grant usage on schema public, auth to anon, authenticated, service_role;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;

create table public.users (id uuid primary key, role text not null default 'employee', full_name text, is_active boolean not null default true);
create table public.permission_modules (id serial primary key, module_key text unique not null);
create table public.permission_actions (id serial primary key, action_key text unique not null, display_name text, is_system boolean);
create table public.module_permission_actions (module_id int, action_id int, default_allowed boolean, unique (module_id, action_id));
insert into public.permission_modules (module_key) values ('orders');

create table public.test_grants (user_id uuid, module text, action text);
create table public.test_entry (user_id uuid);
create function public.module_entry_open(p text) returns boolean language sql stable as $$
  select exists (select 1 from public.test_entry where user_id = auth.uid()) $$;
create function public.actor_has_module_permission(p_module text, p_action text) returns boolean language sql stable as $$
  select exists (select 1 from public.users where id = auth.uid() and role = 'admin' and is_active)
      or exists (select 1 from public.test_grants where user_id = auth.uid() and module = p_module and action = p_action) $$;

create table public.order_submissions (id uuid primary key default gen_random_uuid(), gross_product_amount numeric, discount_amount numeric,
  subtotal_after_discount numeric, salesperson_id uuid, status text not null default 'approved', deletion_claim_token uuid, rejected_at timestamptz);
create table public.orders (id uuid primary key default gen_random_uuid(), assigned_to uuid, total_product_value numeric, confirm_date date,
  status text not null default 'running', is_test_data boolean, source_order_submission_id uuid);
create table public.order_pi_versions (order_id uuid, submission_id uuid, status text, version_number int);
create table public.scoreboard_targets (month date not null, employee_id uuid not null, sales_target numeric(14,2), primary key (month, employee_id));

create table public.test_advance (order_id uuid primary key, pos jsonb);
create function public.order_advance_position(p uuid) returns jsonb language sql stable as $$
  select coalesce((select pos from public.test_advance where order_id = p), '{"value_known": false}'::jsonb) $$;
-- 20271029000000 checks that the Dispatch plan exists; only its presence matters here.
create function public.dispatch_plan_for_you() returns jsonb language sql stable as $$ select '[]'::jsonb $$;
`)
await db.query(`insert into public.users (id, role, full_name, is_active) values
  ($1, 'admin', 'Owner', true), ($2, 'employee', 'Head of Sales', true), ($3, 'employee', 'Aarav Mehta', true),
  ($4, 'employee', 'Kavya Rathore', true), ($5, 'employee', 'Rohan Old', false), ($6, 'employee', 'No Entry', true)`,
  [U.admin, U.head, U.sales1, U.sales2, U.gone, U.noentry])
await db.query(`insert into public.test_entry (user_id) values ($1), ($2), ($3), ($4)`, [U.admin, U.head, U.sales1, U.sales2])
await db.query(`insert into public.test_grants (user_id, module, action) values ($1, 'orders', 'view_sales_performance'), ($2, 'orders', 'view_sales_performance'),
  ($3, 'orders', 'plan_dispatch')`, [U.head, U.noentry, U.admin])

// Dates in India time, the way the function counts them.
const istToday = (await db.query(`select timezone('Asia/Kolkata', now())::date::text as d`)).rows[0].d
const shift = (months, day) => {
  const [y, m] = istToday.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1 + months, day))
  return dt.toISOString().slice(0, 10)
}
const ym = d => d.slice(0, 7)
const curM = ym(istToday), lastM = ym(shift(-1, 1)), beforeM = ym(shift(-2, 1))

let checks = 0
const ok = (cond, msg) => { assert.ok(cond, msg); checks++ }
const eq = (a, b, msg) => { assert.deepEqual(a, b, msg); checks++ }
const as = async uid => db.query(`select set_config('test.uid', $1, false)`, [uid ?? ''])
const one = async (q, p = []) => (await db.query(q, p)).rows[0]
const fails = async (q, p, code, msg) => {
  let err = null
  try { await db.query(q, p) } catch (e) { err = e }
  ok(err && err.code === code, `${msg} (got ${err?.code ?? 'no error'})`)
}

// ── Apply: the real migrations ──────────────────────────────────────────────
await db.exec(sql('20271029000000_dispatch_plan_fair_share.sql'))
await db.exec(sql('20271033000000_sales_performance.sql'))
ok(true, 'the migration applies, its own assertions included')
await db.exec(sql('20271033000000_sales_performance.sql'))
ok(true, 'it applies a second time (idempotent)')
eq((await one(`select count(*)::int as n from public.module_permission_actions mpa join public.permission_actions pa on pa.id = mpa.action_id
               where pa.action_key = 'view_sales_performance' and not mpa.default_allowed`)).n, 1, 'one deny-by-default action, not duplicated')

// ── Seed ────────────────────────────────────────────────────────────────────
// A PI with a discount whose Order still carries the gross: the subtotal counts.
const piDisc = (await one(`insert into public.order_submissions (gross_product_amount, discount_amount, subtotal_after_discount)
                           values (1000000, 100000, 900000) returning id`)).id
// A revised PI in force (approved version) with no discount.
const piV2 = (await one(`insert into public.order_submissions (gross_product_amount, discount_amount, subtotal_after_discount)
                         values (500000, 0, 500000) returning id`)).id
const order = async (who, value, date, extra = {}) => (await one(
  `insert into public.orders (assigned_to, total_product_value, confirm_date, status, is_test_data, source_order_submission_id)
   values ($1, $2, $3, $4, $5, $6) returning id`,
  [who, value, date, extra.status ?? 'running', extra.test ?? false, extra.pi ?? null])).id

const o1 = await order(U.sales1, 1000000, shift(0, 1), { pi: piDisc })      // this month, discount → 9,00,000
const o2 = await order(U.sales1, 300000, shift(-1, 5))                       // last month
const o3 = await order(U.sales1, 500000, shift(-2, 10))                      // month before; revised PI in force
await db.query(`insert into public.order_pi_versions values ($1, $2, 'approved', 2)`, [o3, piV2])
await order(U.gone, 700000, shift(-1, 20), { status: 'dispatched' })        // dispatched still counts
await order(null, 200000, shift(-1, 2))                                      // nobody assigned
await order(U.sales1, 999999, shift(0, 1), { status: 'cancelled' })          // left out
await order(U.sales1, 888888, shift(0, 1), { test: true })                   // left out
await order(U.sales2, null, shift(0, 1))                                     // no value: counted apart
await order(U.sales1, 123456, shift(-30, 1))                                 // older than 24 months: outside
await order(U.sales1, 654321, shift(1, 1))                                   // confirmed after today: future
await db.query(`insert into public.test_advance values ($1, '{"value_known": true, "shortfall": 64000.4}'), ($2, '{"value_known": true, "shortfall": 0}')`, [o1, o2])
await db.query(`insert into public.scoreboard_targets values ($1, $2, 2200000), ($1, $3, 1400000), ($4, $3, 1200000)`,
  [`${curM}-01`, U.sales1, U.sales2, `${shift(-40, 1)}`.slice(0, 8) + '01'])
await db.query(`insert into public.order_submissions (salesperson_id, status, rejected_at, deletion_claim_token) values
  ($1, 'submitted', null, null), ($1, 'needs_changes', null, null), ($1, 'rejected', now(), null),
  ($1, 'rejected', now() - interval '70 days', null), ($1, 'submitted', null, gen_random_uuid()), ($2, 'submitted', null, null)`, [U.sales1, U.sales2])

// ── Access ──────────────────────────────────────────────────────────────────
const read = async () => (await one(`select public.sales_performance_read() as r`)).r
await as(null);       await fails(`select public.sales_performance_read()`, [], '42501', 'no caller is refused')
await as(U.sales1);   await fails(`select public.sales_performance_read()`, [], '42501', 'a salesperson without the grant is refused')
await as(U.noentry);  await fails(`select public.sales_performance_read()`, [], '42501', 'the grant alone does not pass a closed Orders gate')
await as(U.head);     ok((await read()).people.length > 0, 'a holder of view_sales_performance reads it')
await as(U.admin);
const r = await read()
ok(Array.isArray(r.orders), 'an admin reads it through the admin role')
ok(!(await one(`select has_function_privilege('anon', 'public.sales_performance_read()', 'execute') as x`)).x, 'anon cannot execute it')

// ── What it counts ──────────────────────────────────────────────────────────
eq(r.today, istToday, 'today is the India date')
eq(r.from, shift(-23, 1), 'the window starts 23 months before this month')
const byMonth = (m, p) => r.orders.filter(x => ym(x.d) === m && (p === undefined || x.p === p)).reduce((s, x) => s + x.v, 0)
eq(byMonth(curM, U.sales1), 900000, 'the discounted PI counts its after-discount subtotal; cancelled and test Orders are left out')
eq(byMonth(beforeM, U.sales1), 500000, 'the approved revised PI is the one in force')
eq(byMonth(lastM, U.gone), 700000, 'a dispatched Order of someone who left still counts')
eq(byMonth(lastM, null), 200000, 'an Order with no salesperson is kept, with p null')
eq(r.orders.length, 5, 'five Orders in the window with a value (outside, future, no-value, cancelled and test ones are not rows)')
eq(r.noValue, [{ m: curM, n: 1 }], 'the Order with no Product Value is counted apart, by month')
eq(r.future, 1, 'the Order confirmed after today is counted apart')

const person = id => r.people.find(p => p.id === id)
eq(r.people.map(p => p.name).sort(), ['Aarav Mehta', 'Kavya Rathore', 'Rohan Old'], 'people = anyone with a sale or a target in the window')
eq(person(U.sales1).targets, { [curM]: 2200000 }, 'targets by month; one older than the window is not sent')
eq(person(U.sales2).targets, { [curM]: 1400000 }, 'someone with a target and no valued sale is still listed')
eq(person(U.gone).active, false, 'someone who left is marked inactive')
eq(person(U.sales1).lastOrder, shift(0, 1), 'last order = latest confirm date up to today (not the future one)')
eq([person(U.sales1).advanceDue, person(U.sales1).advanceOrders], [64000, 1], 'advance due = the gate\'s own shortfall on open Orders, rounded; none-short Orders not counted')
eq([person(U.sales1).waiting, person(U.sales1).returned, person(U.sales1).lost], [1, 1, 1],
  'PIs waiting and returned now, lost this month; an older loss and a PI reserved for deletion are not counted')
eq(person(U.sales2).waiting, 1, 'waiting PIs counted per salesperson')

// ── Same rule as dispatch_plan_sales (the Revenue card's rule) ─────────────
// dispatch_plan_sales(this month) covers the two months before it: last month and the month before.

const dps = (await one(`select public.dispatch_plan_sales($1) as r`, [curM])).r
const twoMonths = id => byMonth(lastM, id) + byMonth(beforeM, id)
for (const p of dps.people) {
  const id = r.people.find(x => x.name === p.name)?.id
  eq(twoMonths(id), p.value, `same two-month sales as dispatch_plan_sales for ${p.name}`)
}
eq(byMonth(lastM, null) + byMonth(beforeM, null), dps.unassigned.value, 'same unassigned total as dispatch_plan_sales')

// ── Rollback restores ───────────────────────────────────────────────────────
await db.exec(`drop function public.sales_performance_read();
  delete from public.module_permission_actions where action_id = (select id from public.permission_actions where action_key = 'view_sales_performance');
  delete from public.permission_actions where action_key = 'view_sales_performance';`)
eq((await one(`select count(*)::int as n from public.permission_actions where action_key = 'view_sales_performance'`)).n, 0, 'the written rollback removes the action')
ok((await one(`select to_regprocedure('public.sales_performance_read()') is null as x`)).x, 'the written rollback removes the function')

console.log(`all ${checks} checks passed`)
