// Database regression suite for 20271067000000 and 20271070000000 (Orders: the client's fabric and finish approvals, and their rounds).
//
// Applies the REAL migration on an in-memory Postgres (PGlite) over a small stand-in for what it depends on. Stubbed: auth.uid(), the
// module gates, who may read or edit a PI's sheet, and storage. Everything the migration itself defines is the real thing.
//
// NOT part of npm test (PGlite is not a dependency of the app):
//   node supabase/tests/order_finish_approvals_pglite.mjs <dir with node_modules/@electric-sql/pglite>
// Expected last line: "all N checks passed".
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

if (!process.argv[2]) { console.error('usage: node order_finish_approvals_pglite.mjs <dir with @electric-sql/pglite installed>'); process.exit(2) }
const { PGlite } = createRequire(resolve(process.argv[2]) + '/')('@electric-sql/pglite')
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const id = n => `00000000-0000-0000-0000-0000000000${n}`
const SALES = id('b1'), OPS = id('b2'), NOBODY = id('b3'), PI = id('e1'), ORDER = id('f1'), DRAFT = id('e2')
const pic = (c, seq = 'B1') => `submissions/${PI}/fabric-finish/${seq}/${c.repeat(64)}.jpg`

const db = new PGlite()
let checks = 0
const ok = name => { checks += 1; console.log(`  ok  ${name}`) }
await db.exec(`
create schema auth; create schema storage; create role anon nologin; create role authenticated nologin; create role service_role nologin;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (bucket_id text, name text, owner_id text); alter table storage.objects enable row level security;
create table public.users (id uuid primary key, full_name text, role text default 'employee', team text, is_active boolean default true, is_deleted boolean default false);
create table public.order_submissions (id uuid primary key, order_id uuid, client_name text, salesperson_id uuid);
create table public.orders (id uuid primary key, display_number text, status text default 'running', assigned_to uuid);
create table public.order_submission_items (id uuid primary key default gen_random_uuid(), submission_id uuid, item_sequence text, product_name text, source_product_code text, quantity numeric, sort_order int);
create table public.order_operations_reviewers (duty text primary key, user_id uuid);
create table public.sample_dispatches (id uuid default gen_random_uuid(), catalog_type text not null, catalog_name text not null, client_name text not null, requested_by uuid not null, status text, notes text);
create table public.order_approval_events (id uuid default gen_random_uuid(), order_id uuid, approval_kind text, status text, evidence_path text, actor_id uuid not null, created_at timestamptz default now(),
  constraint order_approval_events_evidence_matches_status check ((status in ('partially_approved', 'fully_approved')) = (nullif(btrim(coalesce(evidence_path, '')), '') is not null)));
create function public.module_entry_open(m text) returns boolean language sql stable as $$ select auth.uid() is not null $$;
create function public.fabric_can_manage() returns boolean language sql stable as $$ select auth.uid() = '${OPS}' $$;
create function public.operations_reviewer_can_open_order(u uuid, o uuid) returns boolean language sql stable as $$ select u <> '${NOBODY}' $$;
create function public.can_edit_order_submission_fabric_finish(p uuid) returns boolean language sql stable as $$ select auth.uid() = '${SALES}' $$;
create function public.can_view_order_submission_fabric_finish(p uuid) returns boolean language sql stable as $$ select auth.uid() in ('${SALES}', '${OPS}') $$;
insert into public.users (id, full_name) values ('${SALES}', 'Sales'), ('${OPS}', 'Ops'), ('${NOBODY}', 'Nobody');
insert into public.order_operations_reviewers values ('pi_handoff', '${OPS}');
insert into public.orders values ('${ORDER}', '0556', 'running', '${SALES}');
insert into public.order_submissions values ('${PI}', '${ORDER}', 'Client', '${SALES}'), ('${DRAFT}', null, 'Draft', '${SALES}');
insert into public.order_submission_items (submission_id, item_sequence, product_name, quantity, sort_order) values ('${PI}', 'B1', 'Chair', 50, 0), ('${PI}', 'B2', 'Table', 10, 1), ('${PI}', 'B3', 'Mirror', 2, 2);
`)
await db.exec(readFileSync(`${REPO}/supabase/migrations/20271067000000_order_finish_approvals.sql`, 'utf8'))
await db.exec(readFileSync(`${REPO}/supabase/migrations/20271069000000_finish_type.sql`, 'utf8'))
await db.exec(readFileSync(`${REPO}/supabase/migrations/20271070000000_order_finish_rounds.sql`, 'utf8'))
await db.exec(readFileSync(`${REPO}/supabase/migrations/20271087000000_order_finish_client_supplies.sql`, 'utf8'))
// What order_client_fabric_read (20271090000000) reads, and the function itself as that migration left its grants.
await db.exec(`
alter table public.order_submissions add column fabric_responsibility text, add column fabric_cost numeric;
create table public.order_pi_versions (submission_id uuid, version_number int, status text, proposal jsonb);
create table public.order_submission_fabric_finish_lines (submission_id uuid, item_sequence text, typed_fabric_metres_per_piece numeric, sheet_fabric_metres_per_piece numeric,
  typed_fabric_price_per_metre numeric, sheet_fabric_price_per_metre numeric);
insert into public.order_submission_fabric_finish_lines values ('${PI}', 'B2', null, 1.25, null, 1250);
create function public.order_client_fabric_read(p_submission_id uuid) returns jsonb language sql as $$ select null::jsonb $$;
revoke all on function public.order_client_fabric_read(uuid) from public, anon; grant execute on function public.order_client_fabric_read(uuid) to authenticated;
`)
await db.exec(readFileSync(`${REPO}/supabase/migrations/20271093000000_order_finish_client_fabric_not_chosen.sql`, 'utf8'))
ok('the migrations apply, self-checks included')

const as = uid => db.query(`select set_config('test.uid', $1, false)`, [uid ?? ''])
const q = async (sql, p = []) => (await db.query(sql, p)).rows
const refused = async (fn, re, name) => {
  try { await fn() } catch (e) { assert.match(String(e.message), re, `${name}: ${e.message}`); ok(name); return }
  assert.fail(`${name}: expected a refusal`)
}
const save = products => q('select public.order_finish_save($1, $2)', [PI, JSON.stringify(products)])
const read = async () => (await q('select public.order_finish_read($1) as r', [PI]))[0].r
const pub = async () => (await q('select public.order_finish_public($1, true) as r', [token]))[0].r
const answer = (ids, action, pick = null, note = null) => q('select public.order_finish_public_answer($1, $2, $3, $4, $5)', [token, ids, action, pick, note])
const sign = (ids, name = 'Mr Client') => q('select public.order_finish_public_sign($1, $2, $3)', [token, ids, name])
const old = async () => (await q(`select distinct on (approval_kind) approval_kind k, status s from public.order_approval_events order by approval_kind, created_at desc`)).map(x => `${x.k}:${x.s}`).join(' ')
const wood = { source: 'standard', name: 'Walnut', code: 'WD-3', image_path: pic('a') }
const olive = { source: 'stock', name: 'Olive', code: 'R-118', image_path: pic('b'), ref: 'O:118' }
const forest = { source: 'library', name: 'Forest', code: 'F-2', image_path: pic('c') }
const own = { source: 'client', name: 'Client sand', image_path: pic('d') }
let token, by
const refresh = async () => { const r = await read(); by = Object.fromEntries(r.items.map(i => [`${i.item_sequence}/${i.material}/${i.part}`, i])); token = r.sheet.token ?? token; return r }
const line = k => { const i = by[k]; return { id: i.id, material: i.material, part: i.part, options: i.options } }
const W = 'B1/wood/Full product', SEAT = 'B1/fabric/Seat', CUSH = 'B1/fabric/Cushion', T = 'B2/wood/Full product'

// 20271069000000: the finish type
await db.exec(`insert into storage.objects (bucket_id, name) values ('finish-standards', '${OPS}/${OPS}.jpg')`)
const shade = { material: 'metal', name: 'Black Satin', code: 'H8N1', image_path: `${OPS}/${OPS}.jpg` }
const saveShade = (sid, d) => q('select public.finish_standard_save($1, $2) as id', [sid, JSON.stringify(d)])
const typeOf = async sid => (await q('select finish_type t from public.finish_standards where id = $1', [sid]))[0].t
await as(SALES); await refused(() => saveShade(null, { ...shade, finish_type: 'satin' }), /FINISH_FORBIDDEN/, 'only who manages fabrics adds a shade')
await as(OPS)
const [{ id: sid }] = await saveShade(null, { ...shade, finish_type: 'satin' })
assert.equal(await typeOf(sid), 'satin'); ok('a shade keeps its finish type')
await saveShade(sid, shade); assert.equal(await typeOf(sid), 'satin'); ok('a page that does not know the finish type does not wipe it')
await saveShade(sid, { ...shade, finish_type: null }); assert.equal(await typeOf(sid), null)
await refused(() => saveShade(sid, { ...shade, finish_type: 'shiny' }), /FINISH_INVALID/, 'an unknown finish type is refused')
const checked = async o => (await q('select public.order_finish_check_options($1, $2, null) as r', [PI, JSON.stringify([o])]))[0].r[0]
assert.equal((await checked({ source: 'standard', name: 'B', image_path: pic('a'), finish: 'satin' })).finish, 'satin')
assert.equal((await checked({ source: 'standard', name: 'B', image_path: pic('a'), finish: '<b>' })).finish, undefined)
assert.equal((await checked({ source: 'custom', name: 'B', image_path: pic('a'), finish: 'satin' })).finish, undefined); ok('an option keeps a known finish type, of a standard shade only')

await as(NOBODY)
await refused(() => read(), /FINISH_FORBIDDEN/, 'a stranger cannot read')
await refused(() => save([]), /FINISH_FORBIDDEN/, 'a stranger cannot save')
await as(SALES)
await refused(() => q('select public.order_finish_save($1, $2)', [DRAFT, '[]']), /FINISH_NO_ORDER/, 'a PI that is not an Order has no sheet')
await refused(() => save([{ seq: 'B1', items: [{ material: 'wood', part: 'Full product', options: [{ source: 'custom', name: 'Teak' }] }] }]), /FINISH_PHOTO_NEEDED/, 'a custom finish needs a photo')
await refused(() => save([{ seq: 'B1', items: [{ material: 'wood', part: 'Full product', options: [{ ...wood, image_path: pic('a').replace(PI, DRAFT) }] }] }]), /does not belong/, 'a picture of another order is refused')
await save([
  { seq: 'B1', items: [{ material: 'wood', part: 'Full product', options: [wood] }, { material: 'fabric', part: 'Seat', options: [{ ...own, ops_ok: true }] }, { material: 'fabric', part: 'Cushion', options: [olive, forest] }] },
  { seq: 'B2', items: [{ material: 'wood', part: 'Full product', options: [wood] }] }])
await refresh()
assert.deepEqual([W, SEAT, CUSH, T].map(k => by[k].state), ['ready', 'ops_check', 'ready', 'ready'])
ok('standard and stock are ready; the client’s own fabric goes to Operations, whatever the browser claims')
await refused(() => save([{ seq: 'B2', items: [line(T), { material: 'wood', part: 'full product ', options: [] }] }]), /FINISH_PART_TWICE/, 'the same part twice is refused')

await as(null)
await refused(() => q('select public.order_finish_public($1)', [token]), /FINISH_LINK_OFF/, 'nothing is on the link before it is sent')
await as(SALES)
assert.equal((await q('select public.order_finish_send($1, $2) as n', [PI, '2026-12-31']))[0].n, 3)
await as(null)
let c = await pub()
assert.equal(c.items.length, 3); assert.ok(!JSON.stringify(c).includes('O:118')); assert.ok(!JSON.stringify(c).includes('ops_ok'))
ok('the client sees the three that were sent, without the stock reference')
await as(SALES); assert.ok((await refresh()).sheet.opened_at); ok('opening is recorded')

await as(null)
await refused(() => answer([by[CUSH].id], 'approve'), /FINISH_STALE/, 'two options need a pick')
await refused(() => answer([by[SEAT].id], 'approve'), /FINISH_STALE/, 'a finish still with Operations cannot be approved')
await answer([by[CUSH].id], 'approve', 1)
await answer([by[W].id, by[T].id], 'approve')
await answer([by[T].id], 'undo')
await refused(() => answer([by[T].id], 'change'), /FINISH_NOTE_NEEDED/, 'a change needs a word or a photo')
await answer([by[T].id], 'change', null, 'Darker')
await refused(() => sign([by[W].id]), /FINISH_STALE/, 'a signature must list exactly what was approved')
await refused(() => sign([by[W].id, by[CUSH].id], ' '), /FINISH_NAME_NEEDED/, 'a signature needs a name')
await sign([by[W].id, by[CUSH].id])
await as(SALES); await refresh()
assert.deepEqual([W, SEAT, CUSH, T].map(k => by[k].state), ['approved', 'ops_check', 'approved', 'change']); assert.equal(by[CUSH].picked, 1)
assert.equal(await old(), 'fabric:partially_approved finish:partially_approved')
ok('signed ones are approved, the change is with Sales, and the Order’s old status follows')
await refused(() => q(`insert into public.order_approval_events (order_id, approval_kind, status, actor_id) values ('${ORDER}', 'fabric', 'not_approved', '${SALES}')`), /ORDER_APPROVAL_FROM_SHEET/, 'the old status cannot be set by hand beside a sheet')

await save([{ seq: 'B2', items: [{ ...line(T), options: [{ ...wood, name: 'Dark walnut', code: 'WD-9', image_path: pic('e') }] }] }])
await as(null); c = await pub()
const mine = c.items.find(i => i.id === by[T].id)
assert.equal(mine.state, 'with_boe'); assert.equal(mine.options[0].name, 'Walnut'); ok('a new choice stays hidden from the client until it is sent')
await as(OPS)
await refused(() => q('select public.order_finish_send($1)', [PI]), /FINISH_FORBIDDEN/, 'Operations cannot send')
await q(`select public.order_finish_ops($1, 'can_make')`, [by[SEAT].id])
await q(`select public.order_finish_ops($1, 'problem', 'Slabs short', $2)`, [by[W].id, JSON.stringify({ source: 'standard', name: 'Java 50', code: 'WD-2', image_path: pic('f') })])
await as(SALES); await refresh()
assert.equal(by[SEAT].state, 'ready'); assert.equal(by[W].state, 'ops_problem'); assert.equal(by[W].resume, 'approved')
await save([{ seq: 'B1', items: [line(W), line(SEAT), line(CUSH)] }]); await refresh()
assert.deepEqual([W, SEAT, CUSH].map(k => by[k].state), ['ops_problem', 'ready', 'approved']); ok('saving a product again changes nothing that was not touched')
await q(`select public.order_finish_sales($1, 'use_suggestion')`, [by[W].id])
await q('select public.order_finish_send($1)', [PI])
await as(null)
await answer([by[SEAT].id], 'sample', null, 'Want to feel it')
assert.equal((await q('select catalog_type t, requested_by r, status s from public.sample_dispatches'))[0].r, SALES); ok('asking for a sample makes a request in Sample Tracking')
await answer([by[W].id, by[T].id], 'approve'); await sign([by[W].id, by[T].id])
await as(SALES)
await refused(() => q('select public.order_finish_record($1, $2, $3, null)', [PI, JSON.stringify({ [by[SEAT].id]: 0 }), 'Mr Client']), /FINISH_PROOF_NEEDED/, 'an approval given another way needs its proof')
await q('select public.order_finish_record($1, $2, $3, $4)', [PI, JSON.stringify({ [by[SEAT].id]: 0 }), 'Mr Client', pic('9', 'proof').replace('.jpg', '.pdf')])
let r = await refresh()
assert.equal(r.complete, false); ok('not complete while a product has nothing chosen')
await as(OPS); await refused(() => q('select public.order_finish_accept($1)', [PI]), /FINISH_NOT_COMPLETE/, 'Operations cannot accept an unfinished list')
await as(SALES); await save([{ seq: 'B3', items: [], no_finish: true }]); r = await refresh()
assert.equal(r.complete, true); assert.equal(await old(), 'fabric:fully_approved finish:fully_approved'); ok('everything approved: complete, and the Order says fully approved')

await as(OPS)
let w = (await q('select public.order_finish_my_work() as r'))[0].r
assert.equal(w.ready.length, 1); assert.equal(w.ops.length, 1); ok('Operations sees the order to accept and the client’s fabric to receive')
await q(`select public.order_finish_ops($1, 'received', null, null, 30)`, [by[SEAT].id])
await q('select public.order_finish_accept($1)', [PI])
await as(SALES)
await refused(() => save([{ seq: 'B2', items: [{ ...line(T), options: [olive] }] }]), /FINISH_LOCKED/, 'after the final list nothing is changed')
await refused(() => save([{ seq: 'B2', items: [] }]), /FINISH_LOCKED/, 'nor removed')
await q(`select public.order_finish_sales($1, 'ask_change', 'Client changed their mind')`, [by[T].id])
await as(OPS); await q(`select public.order_finish_ops($1, 'refuse_change', 'Already polished')`, [by[T].id])
await as(SALES); r = await refresh(); assert.equal(by[T].state, 'approved'); assert.ok(r.sheet.accepted_at); assert.equal(r.complete, true); ok('a refused change leaves the final list as it was')
await q(`select public.order_finish_sales($1, 'ask_change', 'Please')`, [by[T].id])
await as(OPS); await q(`select public.order_finish_ops($1, 'allow_change')`, [by[T].id])
await as(SALES); r = await refresh(); assert.equal(by[T].state, 'change'); assert.equal(r.sheet.accepted_at, null); ok('an agreed change reopens that finish and the final list')
w = (await q('select public.order_finish_my_work() as r'))[0].r
assert.equal(w.sales.length, 1); assert.equal(w.ops.length, 0); ok('it is Sales’ turn, and Sales sees no Operations work')

await db.exec(`update public.order_submission_items set quantity = 80 where item_sequence = 'B1'`)
await as(OPS); w = (await q('select public.order_finish_my_work() as r'))[0].r
assert.deepEqual(w.ops.map(i => i.part), ['Seat']); ok('more pieces on the PI asks Operations about stock and client fabric again')

// 20271070000000: the to and fro
const act = (k, action, note = null) => q('select public.order_finish_sales($1, $2, $3)', [by[k].id, action, note])
const seen = async k => { await as(null); return (await pub()).items.find(i => i.id === by[k].id) }
const offer = async (o) => { await as(SALES); await refresh(); await save([{ seq: 'B2', items: [{ ...line(T), options: [o] }] }]); await refresh() }
await as(SALES); await refresh()
await offer({ ...wood, name: 'Smoke', code: 'WD-7', image_path: pic('7') })
await act(T, 'terms', 'No change in price or delivery'); await q('select public.order_finish_send($1, $2)', [PI, '2020-01-01'])
c = await seen(T)
assert.equal(c.asked, null); assert.equal(c.terms, 'No change in price or delivery'); assert.equal(c.round, 3); ok('the round is counted, and the client reads about price and delivery')
await as(SALES); w = (await q('select public.order_finish_my_work() as r'))[0].r
assert.equal(w.sales[0].late, 1); ok('a client who is late is on the list of Sales')
await q("select public.order_finish_link($1, 'reminded')", [PI]); w = (await q('select public.order_finish_my_work() as r'))[0].r
assert.equal(w.sales.length, 0); ok('and leaves it once reminded')
await as(null); await refused(() => answer([by[T].id], 'question'), /FINISH_NOTE_NEEDED/, 'a question needs words')
await answer([by[T].id], 'question', null, 'Is it matt?')
await as(SALES); w = (await q('select public.order_finish_my_work() as r'))[0].r; assert.equal(w.sales[0].asks, 1)
await act(T, 'reply', 'Yes, fully matt'); w = (await q('select public.order_finish_my_work() as r'))[0].r; assert.equal(w.sales.length, 0)
c = await seen(T); assert.deepEqual([c.state, c.question, c.answer], ['with_client', 'Is it matt?', 'Yes, fully matt']); ok('a question is answered while the client can still approve')
await answer([by[T].id], 'change', null, 'Darker'); await answer([by[T].id], 'change', null, 'Lighter'); c = await seen(T)
assert.deepEqual([c.can_edit, c.client_note], [true, 'Lighter']); await answer([by[T].id], 'withdraw'); c = await seen(T); assert.deepEqual([c.state, c.can_edit, c.question], ['with_client', false, null]); ok('a request is corrected or taken back before Sales answers it')
await answer([by[T].id], 'change', null, 'Much lighter')
await offer(wood); await as(null); await refused(() => answer([by[T].id], 'withdraw'), /FINISH_STALE/, 'but not once another is chosen')
await as(SALES); await q('select public.order_finish_send($1)', [PI]); c = await seen(T)
assert.deepEqual([c.asked, c.terms, c.previous.name, c.round], ['Much lighter', null, 'Smoke', 4]); ok('the client reads their own words beside the next choice, and old terms do not carry over')
await as(SALES); r = await refresh(); const sent = r.events.filter(e => e.item_id === by[T].id && e.data?.kind === 'sent')
assert.deepEqual(sent.map(e => e.data.options[0].name), ['Walnut', 'Smoke', 'Dark walnut', 'Walnut']); ok('each round keeps what was offered')
await act(T, 'client_said', 'Wants it darker'); await refresh(); assert.equal(by[T].state, 'change'); ok('what the client said by phone is a request too')
await offer({ ...wood, name: 'Smoke', code: 'WD-7', image_path: pic('7') }); await q('select public.order_finish_send($1)', [PI]); assert.equal((await seen(T)).asked, 'Wants it darker')
await refused(() => answer([by[T].id], 'wish', null, 'x'), /FINISH_STALE/, 'a wish is only for what is signed')
await answer([by[T].id], 'approve'); await sign([by[T].id])
await answer([by[T].id], 'wish', null, 'Olive after all'); await as(SALES); r = await refresh()
assert.deepEqual([by[T].state, by[T].wish, r.complete], ['approved', 'Olive after all', true]); ok('a wish after signing leaves the signed choice in force')
w = (await q('select public.order_finish_my_work() as r'))[0].r; assert.equal(w.sales[0].asks, 1)
await as(OPS); await refused(() => q('select public.order_finish_accept($1)', [PI]), /FINISH_WISH_OPEN/, 'Operations does not accept the list over an open wish'); assert.equal((await q('select public.order_finish_my_work() as r'))[0].r.ready.length, 0)
await as(null); await answer([by[T].id], 'unwish'); await answer([by[T].id], 'wish', null, 'Olive after all')
await as(SALES); await refused(() => act(T, 'wish_no'), /FINISH_STALE/, 'a no needs words for the client'); await act(T, 'wish_no', 'It is already polished')
assert.deepEqual([(await seen(T)).wish, (await seen(T)).wish_answer], [null, 'It is already polished']); ok('a no is told to the client, and the approval stays')
await as(OPS); await q('select public.order_finish_accept($1)', [PI])
await as(SALES); await refused(() => act(T, 'client_said', 'x'), /FINISH_STALE/, 'after the final list the phone does not reopen it')
await as(null); await answer([by[T].id], 'wish', null, 'Please, olive')
await as(SALES); await act(T, 'wish_yes'); await refresh(); assert.equal(by[T].state, 'reopen')
await as(OPS); await q("select public.order_finish_ops($1, 'refuse_change', 'Already cut')", [by[T].id])
await as(SALES); await refresh(); assert.deepEqual([by[T].state, by[T].wish, by[T].ops_note], ['approved', 'Please, olive', 'Already cut']); ok('Operations’ no returns the wish to Sales, to tell the client')
await act(T, 'wish_yes'); await as(OPS); await q("select public.order_finish_ops($1, 'allow_change')", [by[T].id])
await as(SALES); r = await refresh(); assert.deepEqual([by[T].state, by[T].wish, r.sheet.accepted_at], ['change', null, null]); ok('Operations’ yes starts another round')
await as(NOBODY); await refused(() => act(T, 'client_said', 'x'), /FINISH_FORBIDDEN/, 'a stranger cannot speak for the client')

await as(SALES); await q(`select public.order_finish_link($1, 'new_link')`, [PI])
await as(null); await refused(() => pub(), /FINISH_LINK_OFF/, 'the old link stops when a new one is made')
await as(SALES); await refresh(); await db.exec(`update public.orders set status = 'cancelled'`)
await as(null); await refused(() => pub(), /FINISH_LINK_OFF/, 'a cancelled Order’s link is off')
// 20271087000000: the client sends the material
await db.exec(`update public.orders set status = 'running'`)
await as(SALES); await refresh()
const supply = (ids, on) => q('select public.order_finish_supply($1, $2)', [ids, on])
await as(OPS); await refused(() => supply([by[W].id], true), /FINISH_FORBIDDEN/, 'only Sales says the client sends it')
await as(SALES); const before = by[W].state; await supply([by[W].id], true); await refresh()
assert.ok(by[W].client_supplies_at); assert.equal(by[W].state, before); ok('the mark leaves the approval as it is')
await as(OPS); w = (await q('select public.order_finish_my_work() as r'))[0].r; assert.ok(w.ops.some(i => i.id === by[W].id)); ok('Operations waits for the material')
await q(`select public.order_finish_ops($1, 'received', 'sq ft', null, 40)`, [by[W].id])
await as(SALES); r = await refresh(); assert.ok(r.events.some(e => e.text.endsWith('40 sq ft'))); ok('it is received in square feet')
await refused(() => supply([by[W].id], false), /FINISH_RECEIVED/, 'not undone once it has arrived')
await q(`select public.order_finish_link($1, 'new_link')`, [PI]); await refresh()
await as(null); assert.equal((await pub()).items.find(i => i.id === by[W].id).client_supplies, true); ok('the client page says so')
// 20271093000000: the client sends a fabric they have not chosen yet
await db.exec(`delete from public.order_finish_sheets`)
await as(SALES)
const F = 'B2/fabric/Full product', M = 'B2/wood/Full product', empty = { material: 'fabric', part: 'Full product', options: [] }
const charged = async () => (await q('select public.order_client_fabric_read($1) as r', [PI]))[0].r.products.find(p => p.seq === 'B2')
const approve = async k => { await q('select public.order_finish_record($1, $2, $3, $4)', [PI, JSON.stringify({ [by[k].id]: 0 }), 'Mr Client', pic('9', 'proof').replace('.jpg', '.pdf')]); return refresh() }
await save([{ seq: 'B1', items: [], no_finish: true }, { seq: 'B3', items: [], no_finish: true }, { seq: 'B2', items: [{ material: 'wood', part: 'Full product', options: [wood] }, empty] }])
await refresh(); r = await approve(M)
assert.equal(r.complete, false); assert.deepEqual(await charged(), { seq: 'B2', name: 'Table', marked: false, has_fabric: false, cost: 15625 }); ok('a fabric nobody chose holds the order')
await save([{ seq: 'B2', items: [line(M), { ...line(F), client_sends: true }] }]); r = await refresh()
assert.equal(r.complete, true); assert.equal(by[F].state, 'draft'); assert.ok(by[F].client_supplies_at); assert.equal(await old(), 'fabric:fully_approved finish:fully_approved'); ok('marked as sent by the client, it does not')
assert.deepEqual([(await charged()).marked, (await charged()).has_fabric], [true, true]); ok('the Order asks for its cost to come off the PI')
await save([{ seq: 'B2', items: [line(M), line(F)] }]); r = await refresh(); assert.ok(by[F].client_supplies_at); ok('a save that does not speak of it keeps the mark')
await as(OPS); w = (await q('select public.order_finish_my_work() as r'))[0].r
assert.equal(w.ready.length, 1); assert.deepEqual(w.ops.map(i => i.id), [by[F].id]); ok('Operations can accept the list, and sees the fabric to receive')
await q('select public.order_finish_accept($1)', [PI])
await as(SALES); await save([{ seq: 'B2', items: [line(M), { ...line(F), client_sends: false }] }]); r = await refresh()
assert.deepEqual([r.complete, r.sheet.accepted_at, by[F].client_supplies_at], [false, null, null]); ok('taking the mark off holds the order again')
await save([{ seq: 'B2', items: [line(M), { ...line(F), client_sends: true }] }]); await refresh(); await as(OPS); await q('select public.order_finish_accept($1)', [PI])
await as(SALES); await save([{ seq: 'B2', items: [line(M), { ...line(F), options: [olive] }] }]); r = await refresh()
assert.deepEqual([by[F].state, r.complete, r.sheet.accepted_at, by[M].state], ['ready', false, null, 'approved']); assert.ok(by[F].client_supplies_at); ok('once chosen, the client approves it; what was approved stays')
r = await approve(F); assert.equal(r.complete, true); ok('and the list is complete again')
await save([{ seq: 'B2', items: [line(M), line(F), { material: 'marble', part: 'Top', options: [], client_sends: true }] }]); r = await refresh()
assert.deepEqual([r.complete, by['B2/marble/Top'].client_supplies_at], [false, null]); ok('fabric only: any other material must still be chosen')
console.log(`all ${checks} checks passed`)
