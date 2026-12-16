// Database regression suite for 20271027000000 (Orders: Dispatch plan) 20271028000000 (its reminders, piece 2), 20271029000000 (sales for Fair share, piece 3) and 20271031000000 (find an order not on the sheet).
//
// Applies the REAL migration on an in-memory Postgres (PGlite) over a small
// stand-in for what it depends on: auth.uid() (a session setting), the
// permission tables, actor_has_module_permission / user_holds_permission (a
// grants table + the admin role), module_entry_open, notifications, and the three Orders tables the sales
// read needs (orders, order_submissions, order_pi_versions), only their columns it reads.
//
// NOT part of npm test (PGlite is not a dependency of the app). Run it with a
// directory that has @electric-sql/pglite installed:
//   node supabase/tests/dispatch_plan_pglite.mjs <dir with node_modules/@electric-sql/pglite>
// Expected last line: "all N checks passed".
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const PGLITE_DIR = process.argv[2]
if (!PGLITE_DIR) { console.error('usage: node dispatch_plan_pglite.mjs <dir with @electric-sql/pglite installed>'); process.exit(2) }
const require = createRequire(resolve(PGLITE_DIR) + '/')
const { PGlite } = require('@electric-sql/pglite')
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const sql = name => readFileSync(`${REPO}/supabase/migrations/${name}`, 'utf8').replace(/\r/g, '')

const U = {
  admin:    '00000000-0000-4000-8000-0000000000a1', // plans through the admin role
  ops:      '00000000-0000-4000-8000-0000000000b1', // holds view_dispatch_plan
  ops2:     '00000000-0000-4000-8000-0000000000b2', // holds view_dispatch_plan
  planner:  '00000000-0000-4000-8000-0000000000b3', // holds plan_dispatch (not admin)
  sales:    '00000000-0000-4000-8000-0000000000c1', // opens Orders, no grant
  noentry:  '00000000-0000-4000-8000-0000000000c2', // holds view_dispatch_plan, cannot open Orders
  gone:     '00000000-0000-4000-8000-0000000000c3', // holds view_dispatch_plan, inactive
}

const db = new PGlite()
await db.exec(`
create schema if not exists auth;
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
grant usage on schema public, auth to anon, authenticated, service_role;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;

create table public.users (id uuid primary key, role text not null default 'employee', full_name text, is_active boolean not null default true, is_deleted boolean not null default false);
create table public.permission_modules (id serial primary key, module_key text unique not null);
create table public.permission_actions (id serial primary key, action_key text unique not null, display_name text, is_system boolean);
create table public.module_permission_actions (module_id int, action_id int, default_allowed boolean, unique (module_id, action_id));
insert into public.permission_modules (module_key) values ('orders');

create table public.test_grants (user_id uuid, module text, action text);
create table public.test_entry (user_id uuid);
create function public.module_entry_open(p text) returns boolean language sql stable as $$
  select exists (select 1 from public.test_entry where user_id = auth.uid()) $$;
create function public.user_holds_permission(p_user uuid, p_module text, p_action text) returns boolean language sql stable as $$
  select exists (select 1 from public.test_grants where user_id = p_user and module = p_module and action = p_action) $$;
create function public.actor_has_module_permission(p_module text, p_action text) returns boolean language sql stable as $$
  select exists (select 1 from public.users where id = auth.uid() and role = 'admin' and is_active)
      or public.user_holds_permission(auth.uid(), p_module, p_action) $$;

create type notification_type as enum ('task_acknowledged');
create table public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, task_id uuid, entity_id uuid,
  type notification_type, title text, body text, is_push_sent boolean, created_at timestamptz default now());

create table public.order_submissions (id uuid primary key, gross_product_amount numeric, discount_amount numeric, subtotal_after_discount numeric);
create table public.orders (id uuid primary key, assigned_to uuid, total_product_value numeric, confirm_date date, status text not null,
  is_test_data boolean, source_order_submission_id uuid, display_number text, client_name text);
create table public.order_pi_versions (order_id uuid, submission_id uuid, status text, version_number int);

-- What dispatch_plan_find_orders reads (20271031000000), only its columns.
create function public.order_operational_number(p_number text) returns text language sql immutable as $$ select nullif(ltrim(p_number, '0'), '') $$;
create table public.order_submission_items (id uuid primary key default gen_random_uuid(), submission_id uuid, source_row int not null,
  item_sequence text, product_name text, quantity numeric not null, cost_per_piece numeric not null, sort_order int not null);
create table public.order_product_codes (order_id uuid, submission_item_id uuid, boe_sequence int not null);
create table public.order_dispatch_lots (id uuid primary key, order_id uuid, status text not null);
create table public.order_dispatch_lot_lines (lot_id uuid, item_sequence text, quantity numeric not null);
create table public.clickup_draft_orders (id uuid primary key, order_no text, name text not null default '', client_name text not null default '',
  status text not null default '', assignees text[] not null default '{}');
create table public.clickup_order_sheets (draft_id uuid primary key, state text not null);
create table public.clickup_order_items (draft_id uuid, sheet_row int not null, code text, name text, quantity numeric, rate numeric, total numeric);
`)
await db.query(`insert into public.users (id, role, full_name, is_active) values
  ($1, 'admin', 'Owner', true), ($2, 'employee', 'Nitish Ops', true), ($3, 'employee', 'Second Ops', true),
  ($4, 'employee', 'A Planner', true), ($5, 'employee', 'A Salesperson', true), ($6, 'employee', 'No Entry', true),
  ($7, 'employee', 'Left', false)`, [U.admin, U.ops, U.ops2, U.planner, U.sales, U.noentry, U.gone])
for (const id of [U.admin, U.ops, U.ops2, U.planner, U.sales, U.gone]) await db.query(`insert into public.test_entry values ($1)`, [id])
for (const id of [U.ops, U.ops2, U.noentry, U.gone]) await db.query(`insert into public.test_grants values ($1, 'orders', 'view_dispatch_plan')`, [id])
await db.query(`insert into public.test_grants values ($1, 'orders', 'plan_dispatch')`, [U.planner])

await db.exec(sql('20271027000000_dispatch_plan.sql'))
await db.exec(sql('20271028000000_dispatch_plan_reminders.sql'))
await db.exec(sql('20271029000000_dispatch_plan_fair_share.sql'))
await db.exec(sql('20271031000000_dispatch_plan_find_orders.sql'))

let n = 0
const check = (name, ok) => { n += 1; assert.ok(ok, name); console.log(`  ok ${n} - ${name}`) }
const as = async who => db.exec(`reset role; set test.uid = '${who ?? ''}'; set role authenticated`)
const one = async (q, args) => (await db.query(q, args)).rows[0]
const fails = async (q, args, code, name) => {
  try { await db.query(q, args) } catch (e) { check(`${name} (${e.code})`, e.code === code); return e }
  check(`${name}: should have failed`, false)
}
const read = async () => (await one(`select public.dispatch_plan_read() as r`)).r
const save = async (version, state, shared = false, notice = null) =>
  (await one(`select public.dispatch_plan_save($1, $2, $3, $4) as v`, [version, JSON.stringify(state), shared, notice])).v
const addSheet = async (data, at = null) => {
  const id = (await one(`select public.dispatch_plan_sheet_add('Pending project.xlsx', null, $1) as id`, [JSON.stringify(data)])).id
  if (at) { await db.exec(`reset role`); await db.query(`update public.dispatch_plan_sheets set uploaded_at = $1 where id = $2`, [at, id]); await db.exec(`set role authenticated`) }
  return id
}
const L = (code, packed, toPack, rate) => ({ code, no: code.split('-')[0], item: 'Bed', ordered: packed + toPack, packed, toPack, rate, urgent: false, wood: '', metal: '' })
const O = no => ({ no, client: `Client ${no}`, agent: 'Ashok', urgent: false, packing: '' })

// 1. The migration
check('the migration applied, its self-checks included', (await one(`select count(*)::int c from public.dispatch_plan_book`)).c === 1)
check('the two actions are registered, denied by default',
  (await one(`select count(*)::int c from public.module_permission_actions m join public.permission_actions a on a.id = m.action_id
    where a.action_key in ('plan_dispatch', 'view_dispatch_plan') and not m.default_allowed`)).c === 2)
check('the notification type exists', (await one(`select 'dispatch_plan_shared'::notification_type::text t`)).t === 'dispatch_plan_shared')

// 2. Who may do what
await as(U.admin)
check('an admin may plan', (await read()).canPlan === true)
await as(U.planner)
check('a plan_dispatch holder may plan', (await read()).canPlan === true)
await as(U.ops)
check('Operations may see, not plan', (await read()).canPlan === false)
await as(U.sales)
await fails(`select public.dispatch_plan_read()`, [], '42501', 'someone without a grant cannot read')
await as(U.noentry)
await fails(`select public.dispatch_plan_read()`, [], '42501', 'a grant without the Orders entry opens nothing')
await as(null)
await fails(`select public.dispatch_plan_read()`, [], '42501', 'no session reads nothing')
await as(U.ops)
await fails(`select public.dispatch_plan_save(0, '{"months":{}}', false, null)`, [], '42501', 'Operations cannot save the plan')
await as(U.sales)
await fails(`select public.dispatch_plan_sheet_add('x.xlsx', null, $1)`, [JSON.stringify({ orders: [O('1')], lines: [L('1-BE0001', 0, 1, 1)] })], '42501', 'someone without a grant cannot upload a sheet')

// 3. Sheets
await as(U.ops)
await fails(`select public.dispatch_plan_sheet_add('x.xlsx', null, '{"orders":[],"lines":[]}')`, [], '22023', 'an empty sheet is refused')
await fails(`select public.dispatch_plan_sheet_add('x.xlsx', null, $1)`, [JSON.stringify({ orders: [O('1')], lines: [L('1-BE0001', -1, 1, 1)] })], '22023', 'negative packed is refused')
await fails(`select public.dispatch_plan_sheet_add('x.xlsx', null, $1)`, [JSON.stringify({ orders: [O('1')], lines: [{ ...L('1-BE0001', 0, 1, 1), rate: '5' }] })], '22023', 'a rate as text is refused')
// Nov sheet: 457 and 509. Dec sheet: 457 (4 more packed), 509 gone, 528 new.
await addSheet({ orders: [O('457'), O('509')], lines: [L('457-BE0001', 10, 20, 1000), L('509-BE0001', 0, 5, 2000)] }, '2026-11-28T10:00:00Z')
await addSheet({ orders: [O('457'), O('528')], lines: [L('457-BE0001', 14, 16, 1000), L('528-BE0001', 0, 3, 4000)] }, '2026-12-08T10:00:00Z')
await as(U.ops)
let r = await read()
check('the newest sheet is the one served', r.sheet.data.lines.length === 2 && r.sheet.data.orders.some(o => o.no === '528'))
check('the value is worked out in the database', r.sheets[0].value_rupees === 16 * 1000 + 3 * 4000 && r.sheets[0].uploaded_by === 'Nitish Ops')
check('an order the newest sheet no longer lists is kept as last seen', r.gone.orders.some(o => o.no === '509') && r.gone.lines.some(l => l.code === '509-BE0001'))
check('with no month opened, packed counts from the first sheet', r.startPacked['457-BE0001'] === 10 && r.startPacked['528-BE0001'] === 0)

// 4. Saving
await as(U.admin)
const state = (extra = {}) => ({ open: '2026-12', openedAt: '2026-12-01T00:00:00+05:30', defaults: { target: 1, buffer: 1 }, promises: {}, later: {}, took: {}, months: {}, ...extra })
const dec = (pr, sharedAt = null, shared = null) => ({ target: 100, buffer: 10, sharedAt, sharedBy: null, shared, pr, bu: [], alloc: Object.fromEntries(pr.map(id => [id, { p: { [`${id}-BE0001`]: 1 }, b: {} }])), from: {}, log: [] })
check('a first save makes version 1', (await save(0, state({ months: { '2026-12': dec(['457']) } }))) === 1)
await fails(`select public.dispatch_plan_save(0, $1, false, null)`, [JSON.stringify(state())], '40001', 'a save on an older copy is refused')
await fails(`select public.dispatch_plan_save(1, '{"months":[]}', false, null)`, [], '22023', 'a plan with no months object is refused')
r = await read()
check('packed now counts from the start of the open month', r.startPacked['457-BE0001'] === 10 && r.startPacked['528-BE0001'] === 0)
check('a planner sees the draft', r.state.months['2026-12'].pr[0] === '457')
await as(U.ops)
r = await read()
check('Operations does not see a month that was never shared', Object.keys(r.state.months).length === 0)
await as(U.ops)
check('nothing shared: no For you item', (await one(`select public.dispatch_plan_for_you() f`)).f.due === false)

// 5. Sharing
await as(U.admin)
const snap = { pr: ['457'], bu: [], alloc: { 457: { p: { '457-BE0001': 1 }, b: {} } }, from: {} }
check('sharing saves version 2', (await save(1, state({ months: { '2026-12': dec(['457'], '2026-12-16T10:00:00Z', snap) } }), true, 'December dispatch plan shared by Owner')) === 2)
await db.exec(`reset role`)
const told = (await db.query(`select user_id, title from public.notifications where type = 'dispatch_plan_shared'`)).rows
check('active grant holders who can be told are told, once', told.length === 3 && [U.ops, U.ops2, U.noentry].every(id => told.some(t => t.user_id === id)))
check('the planner and people without a grant are not told', !told.some(t => [U.admin, U.planner, U.sales, U.gone].includes(t.user_id)))
// The planner changes the shared month without sharing: Operations still sees the shared copy.
await as(U.admin)
check('an unshared change saves version 3', (await save(2, state({ months: { '2026-12': { ...dec(['528', '457'], '2026-12-16T10:00:00Z', snap), log: [{ t: '528 added', at: '', by: 'Owner' }] } } }))) === 3)
await db.exec(`reset role`)
check('an unshared change tells nobody', (await one(`select count(*)::int c from public.notifications`)).c === 3)
await as(U.ops)
check('Operations has a For you item', (await one(`select public.dispatch_plan_for_you() f`)).f.due === true)
await as(U.ops2)
check('and so has the second Operations person', (await one(`select public.dispatch_plan_for_you() f`)).f.due === true)
await as(U.ops)
r = await read()
const m = r.state.months['2026-12']
check('Operations sees the copy that was shared, not the change since', m.pr.length === 1 && m.pr[0] === '457')
check('and not the change log', m.log.length === 0 && m.shared === null)
check('opening the plan clears their For you item', (await one(`select public.dispatch_plan_for_you() f`)).f.due === false)
await as(U.ops2)
check('but not the other person’s', (await one(`select public.dispatch_plan_for_you() f`)).f.due === true)
await as(U.admin)
check('the planner gets no For you item', (await one(`select public.dispatch_plan_for_you() f`)).f.due === false)

// 5. Piece 2 reminders: close an ended month (planners), a sheet over 7 days old (Operations)
const fy = async () => (await one(`select public.dispatch_plan_for_you() f`)).f
const nowMonth = (await one(`select to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM') m`)).m
await as(U.admin)
check('this month has not ended: no close reminder', (await save(3, state({ open: nowMonth, months: {} }))) === 4 && (await fy()).closeMonth === undefined)
check('an ended month: the admin is reminded to close it', (await save(4, state({ open: '2000-01', months: {} }))) === 5 && (await fy()).closeMonth === '2000-01')
await as(U.planner)
check('and so is a plan_dispatch holder', (await fy()).closeMonth === '2000-01')
await as(U.ops)
check('Operations is not reminded to close', (await fy()).closeMonth === undefined)
await as(U.sales)
check('nor is someone without a grant', JSON.stringify(await fy()) === '{"due":false}')
await as(U.ops)
await addSheet({ orders: [O('457')], lines: [L('457-BE0001', 12, 4, 1000)] })
check('a fresh sheet: no sheet reminder', (await fy()).sheetAt === undefined)
await db.exec(`reset role`)
await db.query(`update public.dispatch_plan_sheets set uploaded_at = now() - interval '8 days' where uploaded_at = (select max(uploaded_at) from public.dispatch_plan_sheets)`)
await db.query(`update public.dispatch_plan_sheets set uploaded_at = least(uploaded_at, now() - interval '9 days')`)
await as(U.ops)
check('the newest sheet is over 7 days old: Operations is reminded', typeof (await fy()).sheetAt === 'string')
check('the plan-changed answer still comes with it', typeof (await fy()).due === 'boolean')
await as(U.admin)
check('the planner is not reminded about the sheet', (await fy()).sheetAt === undefined)
await as(U.sales)
check('nor is someone without a grant, about anything', JSON.stringify(await fy()) === '{"due":false}')
await db.exec(`reset role; set test.uid = ''; set role authenticated`)
check('no signed-in person: nothing due', JSON.stringify(await fy()) === '{"due":false}')

// 6. Client roles reach nothing directly
for (const role of ['authenticated', 'anon']) {
  await db.exec(`reset role; set role ${role}`)
  for (const t of ['dispatch_plan_book', 'dispatch_plan_sheets', 'dispatch_plan_seen']) {
    await fails(`select * from public.${t}`, [], '42501', `${role} cannot read ${t}`)
  }
}
await db.exec(`reset role; set role anon`)
await fails(`select public.dispatch_plan_read()`, [], '42501', 'anon cannot call the read')

// 7. Piece 3: sales per salesperson for Fair share (planners only)
await db.exec(`reset role`)
await db.query(`insert into public.order_submissions (id, gross_product_amount, discount_amount, subtotal_after_discount) values
  ('00000000-0000-4000-8000-00000000f001', 1000000, 100000, 900000)`)
await db.query(`insert into public.orders (id, assigned_to, total_product_value, confirm_date, status, is_test_data, source_order_submission_id) values
  ('00000000-0000-4000-8000-00000000e001', $1, 1000000, '2026-10-05', 'confirmed', false, '00000000-0000-4000-8000-00000000f001'),
  ('00000000-0000-4000-8000-00000000e002', $1, 500000, '2026-11-30', 'confirmed', false, null),
  ('00000000-0000-4000-8000-00000000e003', $2, 300000, '2026-11-02', 'confirmed', false, null),
  ('00000000-0000-4000-8000-00000000e004', $2, 999999, '2026-11-03', 'cancelled', false, null),
  ('00000000-0000-4000-8000-00000000e005', $2, 999999, '2026-11-04', 'confirmed', true, null),
  ('00000000-0000-4000-8000-00000000e006', $2, 999999, '2026-09-30', 'confirmed', false, null),
  ('00000000-0000-4000-8000-00000000e007', $2, 999999, '2026-12-01', 'confirmed', false, null),
  ('00000000-0000-4000-8000-00000000e008', null, 200000, '2026-10-10', 'confirmed', false, null),
  ('00000000-0000-4000-8000-00000000e009', $1, null, '2026-10-11', 'confirmed', false, null)`, [U.sales, U.ops])
const sales = async m => (await one(`select public.dispatch_plan_sales($1) as r`, [m])).r
await as(U.admin)
const decS = await sales('2026-12')
check('December reads October and November', decS.from === '2026-10-01' && decS.to === '2026-11-30')
check('each salesperson once, largest first, after the PI discount; cancelled, test and outside the window left out',
  JSON.stringify(decS.people) === JSON.stringify([{ name: 'A Salesperson', value: 1400000, orders: 2 }, { name: 'Nitish Ops', value: 300000, orders: 1 }]))
check('an Order with no salesperson is counted apart', decS.unassigned.value === 200000 && decS.unassigned.orders === 1)
check('an Order with no Product Value is counted, not summed', decS.noValue === 1)
const jan = await sales('2027-01')
check('January reads November and December', jan.from === '2026-11-01' && jan.to === '2026-12-31'
  && jan.people.find(p => p.name === 'Nitish Ops').value === 1299999)
await as(U.planner)
check('a plan_dispatch holder sees sales', (await sales('2026-12')).people.length === 2)
await fails(`select public.dispatch_plan_sales('2026-13')`, [], '22023', 'a month that is not a month is refused')
await as(U.ops)
await fails(`select public.dispatch_plan_sales('2026-12')`, [], '42501', 'Operations (view only) does not see sales')
await as(U.sales)
await fails(`select public.dispatch_plan_sales('2026-12')`, [], '42501', 'a salesperson without a grant does not see sales')
await db.exec(`reset role; set role anon`)
await fails(`select public.dispatch_plan_sales('2026-12')`, [], '42501', 'anon cannot call sales')

// 8. Find an order not on the sheet (20271031000000; planners only)
await db.exec(`reset role`)
const ID = n => `00000000-0000-4000-8000-0000000d${String(n).padStart(4, '0')}`
await db.query(`insert into public.orders (id, assigned_to, status, is_test_data, source_order_submission_id, display_number, client_name) values
  ($1, $6, 'running', false, $5, '0546', 'Hotel Sunrise'),
  ($2, null, 'cancelled', false, null, '0547', 'Cancelled Client'),
  ($3, null, 'running', true, null, '0548', 'Test Client'),
  ($4, null, 'running', false, null, '0524', '100% Cotton Co')`, [ID(1), ID(2), ID(3), ID(4), ID(11), U.sales])
await db.query(`insert into public.order_pi_versions values ($1, $2, 'approved', 2), ($1, $3, 'superseded', 1)`, [ID(1), ID(12), ID(11)])
await db.query(`insert into public.order_submission_items (id, submission_id, source_row, item_sequence, product_name, quantity, cost_per_piece, sort_order) values
  ($1, $4, 3, 'B001', 'Old sofa', 9, 1, 0),
  ($2, $5, 4, 'B001', 'Sofa', 4, 20000, 0),
  ($3, $5, 5, 'B002', 'Table', 2, 5000, 1)`, [ID(21), ID(22), ID(23), ID(11), ID(12)])
await db.query(`insert into public.order_product_codes values ($1, $2, 1), ($1, $3, 12)`, [ID(1), ID(22), ID(23)])
await db.query(`insert into public.order_dispatch_lots values ($1, $3, 'dispatched'), ($2, $3, 'planned')`, [ID(31), ID(32), ID(1)])
await db.query(`insert into public.order_dispatch_lot_lines values ($1, 'B001', 1), ($2, 'B001', 2)`, [ID(31), ID(32)])
await db.query(`insert into public.clickup_draft_orders (id, order_no, name, client_name, status, assignees) values
  ($1, '487', 'Sunrise lobby', 'Hotel Sunrise', 'running orders', '{Prerna Purohit}'),
  ($2, '488', '', 'Not Read Co', 'running orders', '{}'),
  ($3, '489', '', 'Gone Client', 'cancelled', '{}'),
  ($4, '524', '', 'Also Confirmed', 'dispatched', '{}'),
  ($5, '312', 'Lobby 546 chairs', 'Digits In Name', 'running orders', '{}')`, [ID(41), ID(42), ID(43), ID(44), ID(45)])
await db.query(`insert into public.clickup_order_sheets values ($1, 'saved'), ($2, 'not_read'), ($3, 'saved')`, [ID(41), ID(42), ID(44)])
await db.query(`insert into public.clickup_order_items values ($1, 3, '487-B001', 'Bed', 2, null, 3000), ($1, 4, null, 'Lamp', 1, 500, 500)`, [ID(41)])
const find = async q => (await one(`select public.dispatch_plan_find_orders($1) as r`, [q])).r.results
await as(U.admin)
const by54 = await find('54')
check('a number finds Confirmed Orders from its start; cancelled and test ones are left out', JSON.stringify(by54.map(r => r.no)) === '["546"]')
const o546 = by54[0]
check('a Confirmed Order answers its client and salesperson', o546.source === 'confirmed' && o546.client === 'Hotel Sunrise' && o546.agent === 'A Salesperson')
check('its products come from the PI in force, with Order Product Codes and rates before GST',
  JSON.stringify(o546.lines.map(l => [l.code, l.item, Number(l.qty), Number(l.rate)])) === JSON.stringify([['546-BE0001', 'Sofa', 4, 20000], ['546-BE0012', 'Table', 2, 5000]]))
check('only pieces in dispatched lots count as sent', JSON.stringify(o546.lines.map(l => Number(l.sent))) === '[1,0]')
const byName = await find('sunrise')
check('a client name finds both sources, Confirmed first', JSON.stringify(byName.map(r => [r.source, r.no])) === '[["confirmed","546"],["clickup","487"]]')
const o487 = byName[1]
check('an Old Order answers its salesperson and the products saved from its Excel',
  o487.agent === 'Prerna Purohit' && o487.state === 'saved'
  && JSON.stringify(o487.lines.map(l => [l.code, l.row, l.item, Number(l.qty), Number(l.rate)])) === JSON.stringify([['487-B001', 3, 'Bed', 2, 1500], ['', 4, 'Lamp', 1, 500]]))
const by48 = await find('48')
check('an Old Order without saved products answers no lines; a cancelled one is left out',
  JSON.stringify(by48.map(r => [r.no, r.state, r.lines.length])) === '[["488","not_read",0],["487","saved",2]]')
check('an Old Order number that is also a Confirmed Order is left out', JSON.stringify((await find('524')).map(r => r.source)) === '["confirmed"]')
check('% in a search is a character, not a wildcard', JSON.stringify((await find('100%')).map(r => r.no)) === '["524"]'
  && (await find('%')).length === 1)
check('a number searches order numbers only, not names with those digits', JSON.stringify((await find('546')).map(r => r.no)) === '["546"]'
  && JSON.stringify((await find('lobby 546')).map(r => r.no)) === '["312"]')
check('nothing matching answers an empty list', (await find('zzz')).length === 0)
await fails(`select public.dispatch_plan_find_orders('   ')`, [], '22023', 'an empty search is refused')
await fails(`select public.dispatch_plan_find_orders($1)`, ['x'.repeat(61)], '22023', 'a search over 60 characters is refused')
await as(U.planner)
check('a plan_dispatch holder may search', (await find('546')).length === 1)
await as(U.ops)
await fails(`select public.dispatch_plan_find_orders('546')`, [], '42501', 'Operations (view only) cannot search')
await as(U.sales)
await fails(`select public.dispatch_plan_find_orders('546')`, [], '42501', 'a salesperson without a grant cannot search')
await db.exec(`reset role; set role anon`)
await fails(`select public.dispatch_plan_find_orders('546')`, [], '42501', 'anon cannot search')

console.log(`all ${n} checks passed`)
