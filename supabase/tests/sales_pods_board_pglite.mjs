// Rehearsal of 20271057000000 (Sales pods board) on an in-memory Postgres, with the applied incentive tables and doors
// cut from their own migrations. NOT part of npm test. Run with a directory that has @electric-sql/pglite installed:
//   node supabase/tests/sales_pods_board_pglite.mjs <dir>
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const DIR = process.argv[2]
if (!DIR) { console.error('usage: node sales_pods_board_pglite.mjs <dir with @electric-sql/pglite installed>'); process.exit(2) }
const { PGlite } = createRequire(resolve(DIR) + '/')('@electric-sql/pglite')
const HERE = dirname(fileURLToPath(import.meta.url))
const mig = f => readFileSync(resolve(HERE, '../migrations', f), 'utf8').replace(/\r/g, '')
const base = mig('20270831000000_incentives_foundation.sql'), doors = mig('20270902000000_incentives_team_doors.sql')
const cut = (sql, start, end) => { const a = sql.indexOf(start); assert.ok(a >= 0, start); return sql.slice(a, sql.indexOf(end, a) + end.length) }
const fn = (sql, name) => { const a = sql.indexOf(`create or replace function public.${name}(`); assert.ok(a >= 0, name); const tag = sql.slice(a).match(/as (\$\w*\$)/)[1]; const b = sql.indexOf(tag, a); return sql.slice(a, sql.indexOf(tag + ';', b + tag.length) + tag.length + 1) }

const id = n => `00000000-0000-4000-8000-0000000000${n}`
const U = { owner: id('01'), ash: id('a1'), dhr: id('a2'), pre: id('b1'), sak: id('b2'), shr: id('b3'), nam: id('b4'), moh: id('b5'), gone: id('c1'), ops: id('c2') }
const db = new PGlite()
await db.exec(`
create role anon nologin; create role authenticated nologin; create schema auth;
grant usage on schema auth to authenticated;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create table public.users (id uuid primary key, full_name text, employee_code text, joining_date date, exit_date date, team text, is_active boolean default true, is_deleted boolean default false);
create table public.orders (id serial primary key, assigned_to uuid, requested_by uuid, status text default 'running', is_test_data boolean default false);
create function public.set_updated_at() returns trigger language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
create function public.incentive_assert_action(a text) returns uuid language plpgsql stable security definer as $$ begin
  if auth.uid() is distinct from '${U.owner}'::uuid then raise exception 'INCENTIVE_FORBIDDEN: incentives.% is required', a using errcode = '42501'; end if; return auth.uid(); end $$;
`)
await db.exec(fn(base, 'incentive_month_ok'))
for (const t of ['incentive_profiles', 'incentive_pods', 'incentive_pod_members', 'incentive_audit']) await db.exec(cut(base, `create table public.${t} (`, '\n);'))
for (const f of ['incentive_log', 'incentive_pod_save']) await db.exec(fn(base, f))
for (const f of ['incentive_this_month', 'incentive_month_add', 'incentive_profile_save', 'incentive_pod_end']) await db.exec(fn(doors, f))
await db.exec(mig('20271057000000_sales_pods_board.sql'))
for (const [k, v] of Object.entries(U)) await db.query('insert into users (id, full_name, team, is_active) values ($1,$2,$3,$4)', [v, k, k === 'ops' || k === 'owner' ? 'operations' : 'sales', k !== 'gone'])
await db.query("insert into orders (assigned_to, status) values ($1,'running'),($1,'dispatched'),(null,'running')", [U.pre])

let n = 0
const ok = (c, m) => { assert.ok(c, m); n++ }
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++ }
const as = async (who, sql, args = []) => { await db.query("select set_config('test.uid',$1,false)", [who]); await db.exec('set role authenticated'); try { return (await db.query(sql, args)).rows } finally { await db.exec('reset role') } }
const board = async m => (await as(U.owner, 'select public.incentive_pod_board($1) b', [m]))[0].b
const save = (m, seen, pods, off = [], on = [], who = U.owner) => as(who, 'select public.incentive_pod_board_save($1,$2,$3,$4,$5)', [m, JSON.stringify(seen), JSON.stringify(pods), off, on])
const no = async (p, re) => { await assert.rejects(p, e => re.test(e.message) || (console.error(e.message), false)); n++ }
const shape = b => b.pods.map(p => [p.name, p.senior, [...p.juniors].sort()])
const month = async by => (await db.query("select public.incentive_month_add(public.incentive_this_month(), $1) m", [by])).rows[0].m
const M = await month(0), NEXT = await month(1), LAST = await month(-1), OLD = await month(-3)
const pod = (name, senior, juniors, i = null) => ({ id: i, name, senior, juniors: [...juniors].sort() })

let b = await board(M)
eq(b.pods, []); eq(b.plannedLater, false)
eq(b.people.map(p => p.name), ['ash', 'dhr', 'moh', 'nam', 'pre', 'sak', 'shr'], 'only the active sales team')
eq(b.people.find(p => p.name === 'pre').openOrders, 1)

// First save, from nothing: profiles are made from where people stand.
await save(M, b.pods, [pod('Pod A', U.ash, [U.pre, U.sak]), pod('Pod B', U.dhr, [U.shr, U.nam])], [U.moh])
b = await board(M)
eq(shape(b), [['Pod A', U.ash, [U.pre, U.sak]], ['Pod B', U.dhr, [U.shr, U.nam]]])
eq(b.people.find(p => p.name === 'moh').off, true); eq(b.people.find(p => p.name === 'ash').podRole, 'senior')

// Move across two pods in one save; the untouched pod keeps its id.
await db.query('update incentive_pods set effective_from = $1', [OLD])                     // as if both had been running for months
b = await board(M)
const [A, B] = b.pods
await save(M, b.pods, [pod('Pod A', U.ash, [U.sak], A.id), pod('Pod B', U.dhr, [U.shr, U.nam, U.pre], B.id)])
let past = (await db.query('select name, effective_to from incentive_pods where effective_from=$1 order by name', [OLD])).rows
eq(past, [{ name: 'Pod A', effective_to: LAST }, { name: 'Pod B', effective_to: LAST }], 'past months keep the old pods')
b = await board(M)
eq(shape(b), [['Pod A', U.ash, [U.sak]], ['Pod B', U.dhr, [U.shr, U.nam, U.pre].sort()]])

// Unchanged pod is left alone while another is renamed; swap senior and junior in the same pod.
const keep = b.pods[0].id
await save(M, b.pods, [pod('Pod A', U.ash, [U.sak], keep), pod('Pod Delhi', U.shr, [U.dhr, U.nam, U.pre], b.pods[1].id)])
b = await board(M)
eq(b.pods[0].id, keep); eq(shape(b)[1], ['Pod Delhi', U.shr, [U.dhr, U.nam, U.pre].sort()])

// Refusals save nothing at all.
const before = JSON.stringify((await db.query('select * from incentive_pods order by id')).rows) + JSON.stringify((await db.query('select user_id, role, is_active from incentive_profiles order by user_id')).rows)
const same = b.pods
await no(save(M, [], same), /POD_STALE/)
await no(save(M, same, [pod('Pod A', U.ash, [])]), /at least one junior/)
await no(save(M, same, [pod('Pod A', null, [U.sak])]), /needs a senior/)
await no(save(M, same, [pod('Pod A', U.ash, [U.sak]), pod('B', U.shr, [U.sak])]), /only one place/)
await no(save(M, same, [pod('Pod A', U.ash, [U.sak])], [U.sak]), /only one place/)
await no(save(M, same, [pod('Pod A', U.ash, [U.ops])]), /ops is not an active member/)
await no(save(M, same, [pod('Pod A', U.ash, [U.gone])]), /gone is not an active member/)
await no(save(M, same, [pod('  ', U.ash, [U.sak])]), /name/)
await no(save(LAST, same, same), /past months/)
await no(save(NEXT, same, [pod('Pod A', U.sak, [U.ash])]), /out of their pod first/)      // a role cannot flip under this month's pod
await no(save(M, same, [], [], [], U.ash), /FORBIDDEN/)
await no(as(U.ash, 'select public.incentive_pod_board($1)', [M]), /FORBIDDEN/)
await no(as(U.owner, 'select public.incentive_pod_board_pods($1)', [M]), /permission denied/)
eq(JSON.stringify((await db.query('select * from incentive_pods order by id')).rows) + JSON.stringify((await db.query('select user_id, role, is_active from incentive_profiles order by user_id')).rows), before, 'nothing half-saved')

// A plan for next month leaves this month alone; then this month's save replaces the plan.
b = await board(NEXT)
await save(NEXT, b.pods, [pod('Pod A', U.ash, [U.sak, U.moh], keep), b.pods[1]], [], [])
eq(shape(await board(M)), shape({ pods: same })); eq(shape(await board(NEXT))[0], ['Pod A', U.ash, [U.sak, U.moh].sort()])
b = await board(M); eq(b.plannedLater, true)
await save(M, b.pods, [pod('Pod A', U.ash, [U.sak], b.pods[0].id)], [U.pre])                // Pod Delhi ends, the January plan goes
b = await board(M); eq(shape(b), [['Pod A', U.ash, [U.sak]]]); eq(b.plannedLater, false); eq(b.pods[0].id, keep)
eq(shape(await board(NEXT)), shape(b)); eq(b.people.find(p => p.name === 'pre').off, true)

// Back from Inactive. A structure set by hand survives a change of place.
await db.query("update incentive_profiles set structure_override='Old', override_reason='by hand' where user_id=$1", [U.pre])
await save(M, b.pods, b.pods, [], [U.pre])
b = await board(M); eq(b.people.find(p => p.name === 'pre').off, false)
await save(M, b.pods, [...b.pods, pod('Pod B', U.pre, [U.nam])])
eq((await db.query('select role, structure_override s from incentive_profiles where user_id=$1', [U.pre])).rows[0], { role: 'senior', s: 'Old' })

// Somebody leaves the company: seen on the board, and the pods save again once they are out.
await db.query('update users set is_active=false where id=$1', [U.nam])
b = await board(M); eq(b.people.find(p => p.name === 'nam').eligible, false)
await no(save(M, b.pods, b.pods), /nam is not an active member/)
await save(M, b.pods, [b.pods[0], pod('Pod B', U.pre, [U.shr], b.pods[1].id)])
ok(!(await board(M)).people.some(p => p.name === 'nam'))
await save(M, (await board(M)).pods, [])
eq((await board(M)).pods, [])
console.log(`all ${n} checks passed`)
