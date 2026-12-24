// Rehearsal of 20271056000000 (Orders by pod) on an in-memory Postgres: who sees what, under real row security.
//
// The tables are small stand-ins; the functions the migration builds on are the live bodies (_orders_by_pod_before.sql).
// NOT part of npm test. Run with a directory that has @electric-sql/pglite installed:
//   node supabase/tests/orders_by_pod_pglite.mjs <dir>
// Expected last line: "all N checks passed".
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const DIR = process.argv[2]
if (!DIR) { console.error('usage: node orders_by_pod_pglite.mjs <dir with @electric-sql/pglite installed>'); process.exit(2) }
const { PGlite } = createRequire(resolve(DIR) + '/')('@electric-sql/pglite')
const HERE = dirname(fileURLToPath(import.meta.url))
const read = p => readFileSync(resolve(HERE, p), 'utf8').replace(/\r/g, '')

const id = n => `00000000-0000-4000-8000-0000000000${n}`
const U = { owner: id('a1'), ops: id('a2'), seniorA: id('b1'), juniorA: id('b2'), juniorA2: id('b3'), seniorB: id('c1'), juniorB: id('c2'), loner: id('d1') }
const O = Object.fromEntries(['seniorA', 'juniorA', 'juniorA2', 'seniorB', 'juniorB', 'loner'].map((k, i) => [k, id(`e${i}`)]))
const S = Object.fromEntries(Object.keys(O).map((k, i) => [k, id(`f${i}`)]))          // the approved PI behind each order
const D = Object.fromEntries(Object.keys(O).map((k, i) => [k, id(`9${i}`)]))          // a PI still waiting for approval
const P = Object.fromEntries(Object.keys(O).map((k, i) => [k, id(`8${i}`)]))          // a verified payment on each order
const W = Object.fromEntries(Object.keys(O).map((k, i) => [k, id(`7${i}`)]))          // a payment still waiting, naming no record

const db = new PGlite()
await db.exec(`
create schema auth; create schema storage;
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
grant usage on schema public, auth, storage to anon, authenticated, service_role;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create type public.user_role as enum ('admin', 'manager', 'employee');
create table public.users (id uuid primary key, role public.user_role not null default 'employee', team text, full_name text, is_active boolean default true, is_deleted boolean default false);
create table public.test_grants (user_id uuid, module text, action text);
create function public.resolve_permission(p uuid, m text, a text) returns boolean language sql stable security definer as $$
  select exists (select 1 from public.test_grants where user_id = p and module = m and action = a) $$;
create function public.actor_has_module_permission(m text, a text) returns boolean language sql stable security definer as $$
  select exists (select 1 from public.users where id = auth.uid() and role = 'admin') and a <> 'approve_order' or public.resolve_permission(auth.uid(), m, a) $$;
create function public.actor_has_permission(m text, a text) returns boolean language sql stable security definer as $$ select public.actor_has_module_permission(m, a) $$;
create function public.can_verify_pi_finance() returns boolean language sql stable security definer as $$ select public.actor_has_module_permission('finance', 'approve') $$;
create function public.module_entry_open(m text) returns boolean language sql stable security definer as $$
  select exists (select 1 from public.users where id = auth.uid() and role = 'admin') or public.resolve_permission(auth.uid(), m, 'view') $$;

create table public.incentive_pods (id uuid primary key default gen_random_uuid(), name text, senior_id uuid, effective_from text, effective_to text);
create table public.incentive_pod_members (pod_id uuid, junior_id uuid);

create table public.orders (id uuid primary key, display_number text, client_name text, requested_by uuid, assigned_to uuid, confirm_date date, due_date date,
  total_value numeric, total_product_value numeric, status text default 'running', created_at timestamptz default now(), is_test_data boolean default false,
  source_order_submission_id uuid, production_alignment text);
create table public.order_submissions (id uuid primary key, order_id uuid, client_name text, draft_reference text, status text, created_by uuid, submitted_by uuid, assigned_to uuid,
  salesperson_id uuid, submitted_at timestamptz default now(), updated_at timestamptz default now(), rejected_at timestamptz, rejected_by uuid, review_note text,
  deletion_claim_token uuid, grand_total numeric, gross_product_amount numeric, discount_amount numeric, subtotal_after_discount numeric);
create table public.order_submission_items (id uuid primary key default gen_random_uuid(), submission_id uuid, item_sequence text, product_name text, quantity numeric, dimensions text,
  cost_per_piece numeric, total_amount numeric, sort_order int);
create table public.order_submission_item_images (submission_id uuid, item_id uuid, role text, position int, storage_path text);
create table public.order_submission_middleman_commissions (submission_id uuid, middleman_commission numeric);
create table public.order_pi_versions (order_id uuid, submission_id uuid, status text, version_number int);
create table public.order_submission_activity (submission_id uuid, new_status text, actor_id uuid, created_at timestamptz);
create table public.order_activity_log (order_id uuid, event_type text, payload jsonb, created_at timestamptz default now());
create table public.order_approval_events (id uuid default gen_random_uuid(), order_id uuid, approval_kind text, status text, created_at timestamptz default now());
create table public.orders_dashboard_settings (id boolean, fabric_finish_tracking_from timestamptz);
create table public.order_dispatch_lots (id uuid, order_id uuid, status text, dispatched_on date);
create table public.order_dispatch_lot_lines (lot_id uuid, item_sequence text, quantity numeric);
create table public.finance_payment_requests (id uuid primary key, submitted_by uuid, amount numeric, status text, order_id uuid, order_request_id uuid);
create table public.order_requests (id uuid, created_by uuid, requested_by uuid, assigned_to uuid, converted_order_id uuid);
create table public.finance_payment_allocations (id uuid default gen_random_uuid(), payment_request_id uuid, order_id uuid, order_submission_id uuid, allocated_amount numeric, status text default 'active');
create table public.finance_payment_allocation_intents (id uuid default gen_random_uuid(), payment_request_id uuid, order_id uuid, order_submission_id uuid, status text default 'pending');
create table storage.objects (bucket_id text, name text);
create function public.order_advance_position(p uuid) returns jsonb language sql as $$ select '{"value_known": true, "verified": 10, "percent": 10, "shortfall": 30}'::jsonb $$;
`)
await db.exec(read('_orders_by_pod_before.sql'))
await db.exec(`
alter table public.orders enable row level security;
create policy a on public.orders for select using (exists (select 1 from public.users where id = auth.uid() and role = 'admin'));
create policy b on public.orders for select using (exists (select 1 from public.users where id = auth.uid() and team = 'operations'));
create policy c on public.orders for select using (requested_by = auth.uid() or assigned_to = auth.uid());
create policy d on public.orders for select using (public.resolve_permission(auth.uid(), 'orders', 'view_all'));
create policy e on public.orders as restrictive using (public.module_entry_open('orders'));
alter table public.order_submissions enable row level security;
create policy a on public.order_submissions for select using (public.can_view_order_submission_via_order(id));
create policy b on public.order_submissions for select using (created_by = auth.uid() or submitted_by = auth.uid() or assigned_to = auth.uid()
  or public.actor_has_module_permission('orders', 'approve_order') or (status in ('submitted', 'approved') and public.can_verify_pi_finance()));
create policy c on public.order_submissions as restrictive using (public.module_entry_open('orders'));
alter table public.order_submission_items enable row level security;
create policy a on public.order_submission_items for select using (public.can_view_order_submission(submission_id) or public.can_view_order_submission_via_order(submission_id));
alter table public.order_submission_item_images enable row level security;
create policy a on public.order_submission_item_images for select using (public.can_view_order_submission(submission_id) or public.can_view_order_submission_via_order(submission_id));
alter table public.order_submission_middleman_commissions enable row level security;
create policy a on public.order_submission_middleman_commissions for select using (public.can_read_order_submission_commission(submission_id));
alter table public.order_approval_events enable row level security;
create policy a on public.order_approval_events for select using (public.can_view_order(order_id));
create policy b on public.order_approval_events for insert with check (public.can_record_order_approval(order_id));
alter table public.order_activity_log enable row level security;
alter table public.finance_payment_requests enable row level security;
create policy a on public.finance_payment_requests for select using (submitted_by = auth.uid());
create policy b on public.finance_payment_requests for select using (public.can_read_payment_as_participant(id));
create policy d on public.finance_payment_requests for select using (exists (select 1 from public.users where id = auth.uid() and role = 'admin'));
create policy c on public.finance_payment_requests as restrictive using (public.module_entry_open('finance') or public.can_read_payment_as_participant(id));
alter table public.finance_payment_allocations enable row level security;
create policy a on public.finance_payment_allocations for select using (order_id is not null and public.can_view_order_unscoped(order_id));
create policy b on public.finance_payment_allocations for select using (order_submission_id is not null and public.can_view_order_submission(order_submission_id));
alter table storage.objects enable row level security;
create policy a on storage.objects for select using (bucket_id = 'order-files' and (public.can_view_order_submission(public.order_file_submission_id(name))
  or public.can_view_order_submission_via_order(public.order_file_submission_id(name))));
grant select, insert, update, delete on all tables in schema public, storage to authenticated;
`)
await db.query(`insert into public.users (id, role, team, full_name) values ($1,'admin',null,'Owner'),($2,'employee','operations','Ops'),($3,'employee','sales','Senior A'),
  ($4,'employee','sales','Junior A'),($5,'employee','sales','Junior A2'),($6,'employee','sales','Senior B'),($7,'employee','sales','Junior B'),($8,'employee','sales','Loner')`, Object.values(U))
for (const u of Object.values(U)) for (const m of ['orders', 'finance']) await db.query(`insert into public.test_grants values ($1,$2,'view')`, [u, m])
await db.query(`insert into public.orders_dashboard_settings values (true, now() - interval '1 year')`)
for (const k of Object.keys(O)) {
  await db.query(`insert into public.order_submissions (id, order_id, client_name, draft_reference, status, created_by, submitted_by, salesperson_id, grand_total) values ($1,$2,$3,'PI','approved',$4,$4,$4,99999)`, [S[k], O[k], `Client ${k}`, U[k]])
  await db.query(`insert into public.orders (id, display_number, client_name, requested_by, assigned_to, confirm_date, total_value, total_product_value, source_order_submission_id) values ($1,$2,$3,$4,$4,current_date,99999,88888,$5)`, [O[k], k, `Client ${k}`, U[k], S[k]])
  await db.query(`insert into public.order_submissions (id, client_name, draft_reference, status, created_by, submitted_by, salesperson_id, grand_total) values ($1,$2,'PI','submitted',$3,$3,$3,77777)`, [D[k], `Waiting ${k}`, U[k]])
  const { rows: [i] } = await db.query(`insert into public.order_submission_items (submission_id, item_sequence, product_name, quantity, dimensions, cost_per_piece, total_amount, sort_order) values ($1,'1','Chair',4,'2 x 2 ft',5555,22220,1) returning id`, [S[k]])
  await db.query(`insert into public.order_submission_item_images values ($1,$2,'representative',0,$3),($1,$2,'customization',1,$4)`, [S[k], i.id, `submissions/${S[k]}/a/chair.png`, `submissions/${S[k]}/a/note.png`])
  for (const f of ['chair.png', 'note.png', 'pi.xlsx']) await db.query(`insert into storage.objects values ('order-files',$1)`, [`submissions/${S[k]}/a/${f}`])
  await db.query(`insert into public.order_submission_middleman_commissions values ($1, 1234)`, [S[k]])
  await db.query(`insert into public.order_approval_events (order_id, approval_kind, status) values ($1,'fabric','not_approved')`, [O[k]])
  await db.query(`insert into public.order_activity_log (order_id, event_type) values ($1,'created')`, [O[k]])
  await db.query(`insert into public.finance_payment_requests values ($1,$2,100,'approved_linked'),($3,$2,50,'pending_approval')`, [P[k], U[k], W[k]])
  await db.query(`insert into public.finance_payment_allocations (payment_request_id, order_id, allocated_amount) values ($1,$2,100)`, [P[k], O[k]])
}

let n = 0
const ok = (what, got, want) => { assert.deepEqual(got, want, what); n++ }
/** Runs as a signed-in person, under row security. */
const as = async (who, sql, args = []) => {
  await db.exec(`set test.uid = '${U[who]}'; set role authenticated`)
  try { return (await db.query(sql, args)).rows } finally { await db.exec(`reset role`) }
}
const refuses = async (what, p, re) => { await assert.rejects(p, re, what); n++ }
const seen = async (who, table, map) => {
  const got = new Set((await as(who, `select id from ${table}`)).map(r => r.id))
  return Object.keys(map).filter(k => got.has(map[k]))
}
const everything = async who => ({
  orders: await seen(who, 'public.orders', O), approvedPis: await seen(who, 'public.order_submissions', S), waitingPis: await seen(who, 'public.order_submissions', D),
  payments: await seen(who, 'public.finance_payment_requests', P), waitingPayments: await seen(who, 'public.finance_payment_requests', W),
  prices: (await as(who, 'select submission_id s from public.order_submission_items')).map(r => Object.keys(S).find(k => S[k] === r.s)),
  approvals: (await as(who, 'select order_id o from public.order_approval_events')).map(r => Object.keys(O).find(k => O[k] === r.o)),
  files: (await as(who, `select name from storage.objects where name like '%xlsx'`)).length,
})
const all = list => ({ orders: list, approvedPis: list, waitingPis: list, payments: list, waitingPayments: list, prices: list, approvals: list, files: list.length })

const before = {}
for (const who of Object.keys(U)) before[who] = await everything(who)
await db.exec(read('../migrations/20271056000000_orders_by_pod.sql'))

// ── With no pod saved, nothing changes for anybody ──
for (const who of Object.keys(U)) ok(`no pods: ${who} unchanged`, await everything(who), before[who])
for (const who of Object.keys(U)) ok(`no pods: ${who} has no pod list`, await as(who, 'select * from public.pod_orders()'), [])

const pod = async (name, senior, juniors, from = '2020-01', to = null) => {
  const { rows: [p] } = await db.query(`insert into public.incentive_pods (name, senior_id, effective_from, effective_to) values ($1,$2,$3,$4) returning id`, [name, senior, from, to])
  for (const j of juniors) await db.query(`insert into public.incentive_pod_members values ($1,$2)`, [p.id, j])
  return p.id
}
const podA = await pod('Pod A', U.seniorA, [U.juniorA, U.juniorA2])
await pod('Pod B', U.seniorB, [U.juniorB])

// ── Row access: seniors gain exactly their juniors; nobody else gains anything ──
ok('senior A sees the whole pod', await everything('seniorA'), all(['seniorA', 'juniorA', 'juniorA2']))
ok('senior B sees only pod B', await everything('seniorB'), all(['seniorB', 'juniorB']))
for (const who of ['juniorA', 'juniorA2', 'juniorB', 'loner', 'owner', 'ops']) ok(`${who}: row access unchanged`, await everything(who), before[who])
ok('a senior never sees a junior\'s commission', (await as('seniorA', 'select submission_id s from public.order_submission_middleman_commissions')).map(r => r.s), [S.seniorA])
ok('a senior sees a junior\'s order history', (await as('seniorA', 'select 1 from public.order_activity_log where order_id = $1', [O.juniorA])).length, 1)

// ── The junior's limited view ──
const list = async who => (await as(who, 'select display_number d from public.pod_orders() order by 1')).map(r => r.d)
ok('junior A: the senior and the fellow junior, not themself', await list('juniorA'), ['juniorA2', 'seniorA'])
ok('junior B: only their senior', await list('juniorB'), ['seniorB'])
ok('senior: no limited list', await list('seniorA'), [])
ok('loner: no limited list', await list('loner'), [])
ok('the limited list has exactly these columns', Object.keys((await as('juniorA', 'select * from public.pod_orders() limit 1'))[0]).sort(),
  ['client_name', 'confirm_date', 'dispatched', 'display_number', 'due_date', 'in_production', 'order_id', 'ordered', 'salesperson', 'status'])
const detail = async (who, order) => (await as(who, 'select public.pod_order($1) d', [order]))[0]?.d ?? null
const card = await detail('juniorA', O.seniorA)
ok('one product, four fields', card.products.map(p => Object.keys(p).sort()), [['name', 'pictures', 'quantity', 'size']])
ok('only the product picture', card.products[0].pictures, [`submissions/${S.seniorA}/a/chair.png`])
ok('no price anywhere in the card', /99999|88888|5555|22220|1234/.test(JSON.stringify(card)), false)
ok('another pod\'s order is refused', await detail('juniorA', O.seniorB), null)
ok('own order is not in the limited view', await detail('juniorA', O.juniorA), null)
const files = async who => (await as(who, 'select name from storage.objects')).map(r => r.name).sort()
ok('junior files: own three, and one picture of each pod order', await files('juniorA'),
  [...['chair.png', 'note.png', 'pi.xlsx'].map(f => `submissions/${S.juniorA}/a/${f}`), `submissions/${S.seniorA}/a/chair.png`, `submissions/${S.juniorA2}/a/chair.png`].sort())

// ── Seeing never becomes doing ──
await refuses('senior cannot record a junior\'s fabric approval', as('seniorA', `insert into public.order_approval_events (order_id, approval_kind, status) values ($1,'fabric','fully_approved')`, [O.juniorA]), /row-level security/)
ok('senior cannot edit a junior\'s waiting PI', (await as('seniorA', 'select public.can_edit_order_submission($1) c', [D.juniorA]))[0].c, false)
ok('senior cannot revise a junior\'s PI', (await as('seniorA', 'select public.can_propose_order_pi_edit($1) c', [O.juniorA]))[0].c, false)
ok('senior cannot open a junior\'s payment screenshot', (await as('seniorA', 'select public.can_open_payment_proof($1) c', [P.juniorA]))[0].c, false)
// The payment doors are SECURITY DEFINER: they insert as the table owner, with auth.uid() still the caller.
const door = async (who, table, col, target) => { await db.exec(`set test.uid = '${U[who]}'`); return db.query(`insert into public.${table} (payment_request_id, ${col}) values ($1,$2)`, [W[who], target]) }
for (const table of ['finance_payment_allocations', 'finance_payment_allocation_intents']) {
  await refuses(`${table}: senior on a junior's order`, door('seniorA', table, 'order_id', O.juniorA), /ORDER_POD_VIEW_ONLY/)
  await refuses(`${table}: senior on a junior's PI`, door('seniorA', table, 'order_submission_id', D.juniorA), /ORDER_POD_VIEW_ONLY/)
}
await door('seniorA', 'finance_payment_allocation_intents', 'order_id', O.seniorA); n++
await door('juniorA', 'finance_payment_allocation_intents', 'order_id', O.juniorA); n++
ok('the junior\'s waiting payment on their own order is still the senior\'s to see', (await seen('seniorA', 'public.finance_payment_requests', W)), ['seniorA', 'juniorA', 'juniorA2'])
await db.query('insert into public.finance_payment_allocation_intents (payment_request_id, order_id) values ($1,$2)', [W.juniorA2, O.seniorB])
ok('a waiting payment that names another pod\'s order is not', (await seen('seniorA', 'public.finance_payment_requests', W)), ['seniorA', 'juniorA'])

// The payment details read through a copy of the payment policies: it must answer exactly what row security answers.
for (const who of Object.keys(U)) for (const [label, map] of [['verified', P], ['waiting', W]]) {
  const byRows = await seen(who, 'public.finance_payment_requests', map)
  await db.exec(`set test.uid = '${U[who]}'`)
  const byHelper = []
  for (const k of Object.keys(map)) if ((await db.query('select public.received_payment_visible_to_actor($1) v', [map[k]])).rows[0].v) byHelper.push(k)
  ok(`${who}: ${label} payments, helper and row security agree`, byHelper, byRows)
}

// ── The dashboard ──
const dash = async (who, args = '') => (await as(who, `select public.salesperson_orders_dashboard(${args}) d`))[0].d
ok('dashboard, own', [(await dash('seniorA')).total_orders, (await dash('seniorA')).pending.map(p => p.client_name)], [1, ['Waiting seniorA']])
ok('dashboard, own rows carry no name', (await dash('seniorA')).pending[0].person, null)
ok('dashboard, one junior', (await dash('seniorA', `'${U.juniorA}'`)).pending.map(p => [p.client_name, p.can_open]), [['Waiting juniorA', true]])
const whole = await dash('seniorA', 'null, true')
ok('dashboard, whole pod', [whole.total_orders, whole.pending.map(p => p.person).sort(), whole.advance.map(p => p.person).sort()], [3, ['Junior A', 'Junior A2', 'Senior A'], ['Junior A', 'Junior A2', 'Senior A']])
await refuses('dashboard of another pod', dash('seniorA', `'${U.juniorB}'`), /ORDER_POD_NOT_YOURS/)
await refuses('a junior cannot open the senior\'s dashboard', dash('juniorA', `'${U.seniorA}'`), /ORDER_POD_NOT_YOURS/)
ok('a junior asking for the whole pod gets their own', (await dash('juniorA', 'null, true')).total_orders, 1)

// ── What the screens are told ──
const ctx = async who => { const c = (await as(who, 'select public.order_pod_context() c'))[0].c; return [c.kind, c.pods.map(p => p.people.map(x => x.name))] }
ok('context: owner', await ctx('owner'), ['all', [['Senior A', 'Junior A', 'Junior A2'], ['Senior B', 'Junior B']]])
ok('context: senior', await ctx('seniorA'), ['senior', [['Senior A', 'Junior A', 'Junior A2']]])
ok('context: junior', await ctx('juniorB'), ['junior', [['Senior B', 'Junior B']]])
ok('context: no pod', await ctx('loner'), ['none', []])

// ── The access moves with the pod and with the order ──
await db.query('update public.orders set assigned_to = $1 where id = $2', [U.juniorB, O.juniorA])
ok('a reassigned order leaves senior A', (await seen('seniorA', 'public.orders', O)), ['seniorA', 'juniorA2'])
ok('and its PI goes with it', (await seen('seniorA', 'public.order_submissions', S)), ['seniorA', 'juniorA2'])
ok('and reaches senior B', (await seen('seniorB', 'public.orders', O)), ['juniorA', 'seniorB', 'juniorB'])
await db.query(`update public.incentive_pods set effective_to = '2020-02' where id = $1`, [podA])
ok('an ended pod shows the senior nothing', (await seen('seniorA', 'public.orders', O)), ['seniorA'])
ok('nor the junior', await list('juniorA'), [])
await pod('Future', U.seniorA, [U.juniorA], '2999-01')
ok('a future pod shows nothing yet', (await seen('seniorA', 'public.orders', O)), ['seniorA'])
await db.query(`delete from public.test_grants where user_id = $1 and module = 'orders'`, [U.seniorB])
ok('without Orders, a senior sees nothing', (await seen('seniorB', 'public.orders', O)), [])

console.log(`all ${n} checks passed`)
