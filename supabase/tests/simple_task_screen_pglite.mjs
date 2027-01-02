// Database regression suite for 20271106000000 (the simple task screen: who is offered it, and who opened a task).
//
// Applies the REAL migration on an in-memory Postgres (PGlite). Stubbed, and said so: auth.uid(), users, tasks, the
// permission tables (the columns and unique keys the inserts need) and module_entry_open (a switch here).
// It proves the SQL runs and who may read and write; it does not prove the live database has the same shape.
//
// NOT part of npm test (PGlite is not an app dependency). Run:
//   node supabase/tests/simple_task_screen_pglite.mjs <dir with @electric-sql/pglite installed>
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import assert from 'node:assert/strict'

const PGLITE_DIR = process.argv[2]
if (!PGLITE_DIR) { console.error('usage: node simple_task_screen_pglite.mjs <dir with @electric-sql/pglite installed>'); process.exit(2) }
const require = createRequire(resolve(PGLITE_DIR) + '/')
const { PGlite } = require('@electric-sql/pglite')
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const MIGRATION = readFileSync(`${REPO}/supabase/migrations/20271106000000_simple_task_screen.sql`, 'utf8')

const id = n => `00000000-0000-0000-0000-0000000000${n}`
const OWNER = id('a1'), GIVER = id('b2'), DOER = id('c3'), STRANGER = id('d4'), TASK = id('e5'), OTHER_TASK = id('f6')

const db = new PGlite()
await db.exec(`
create role anon nologin; create role authenticated nologin;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
create table public.users (id uuid primary key, employee_code text);
create table public.tasks (id uuid primary key, created_by uuid, assigned_to uuid);
create table public.permission_modules (id uuid primary key default gen_random_uuid(), module_key text unique not null);
create table public.permission_actions (id uuid primary key default gen_random_uuid(), action_key text unique not null, display_name text, is_system boolean);
create table public.module_permission_actions (module_id uuid not null, action_id uuid not null, default_allowed boolean not null default false, unique (module_id, action_id));
create table public.role_permissions (role text not null, module_id uuid not null, action_id uuid not null, allowed boolean not null);
create table public.employee_permission_overrides (user_id uuid not null, module_id uuid not null, action_id uuid not null, allowed boolean not null,
  granted_by uuid not null, granted_at timestamptz not null, revoked_by uuid, revoked_at timestamptz, unique (user_id, module_id, action_id));
create function public.module_entry_open(text) returns boolean language sql stable security definer as $$ select coalesce(current_setting('test.door', true), 'open') <> 'shut' $$;
insert into public.permission_modules (module_key) values ('task_management');
insert into public.users values ('${OWNER}', 'TEST-001'), ('${GIVER}', 'B'), ('${DOER}', 'C'), ('${STRANGER}', 'D');
insert into public.tasks values ('${TASK}', '${GIVER}', '${DOER}'), ('${OTHER_TASK}', '${OWNER}', '${STRANGER}');
`)
await db.exec(MIGRATION)

let checks = 0
const check = (name, actual, expected) => { assert.deepEqual(actual, expected, name); checks++; console.log('ok', name) }
async function as(role, uid, sql, params) {
  await db.exec(`set request.jwt.claim.sub = '${uid ?? ''}'; set role ${role}`)
  try { return (await db.query(sql, params)).rows } catch (e) { return e.code } finally { await db.exec('reset role') }
}
const open = (uid, task = TASK, flag = null, role = 'authenticated') => as(role, uid, 'select public.mark_task_read($1, $2)', [task, flag])
const sees = async uid => (await as('authenticated', uid, 'select user_id from public.task_reads order by user_id')).map(r => r.user_id)
const mark = async () => (await db.query(`select reply_not_needed_at is not null as set from public.task_reads where user_id = '${DOER}'`)).rows[0]?.set

check('only the owner is offered the screen', (await db.query('select user_id, allowed from public.employee_permission_overrides')).rows, [{ user_id: OWNER, allowed: true }])
check('a stranger cannot mark the task', await open(STRANGER), '42501')
check('nobody signed in cannot', await open(null), '42501')
check('anon cannot call it at all', await open(DOER, TASK, null, 'anon'), '42501')
check('a task that does not exist is refused the same way', await open(DOER, id('99')), '42501')
await open(DOER); await open(GIVER); await open(STRANGER, OTHER_TASK)
check('the giver sees both marks', await sees(GIVER), [GIVER, DOER])
check('the doer sees only their own', await sees(DOER), [DOER])
check('a stranger sees nothing of this task', await sees(STRANGER), [STRANGER])
check('opening leaves the "not needed" mark unset', await mark(), false)
await open(DOER, TASK, true)
check('"Not needed" sets it', await mark(), true)
await open(DOER)
check('opening again keeps it', await mark(), true)
await open(DOER, TASK, false)
check('Undo takes it back', await mark(), false)
check('one row per person and task', (await db.query('select count(*)::int n from public.task_reads')).rows[0].n, 3)
for (const [name, sql] of [
  ['insert', `insert into public.task_reads (task_id, user_id) values ('${OTHER_TASK}', '${DOER}')`],
  ['update', 'update public.task_reads set read_at = now()'],
  ['delete', 'delete from public.task_reads'],
]) check(`no direct ${name}`, await as('authenticated', DOER, sql), '42501')
await db.exec(`set test.door = 'shut'`)
check('no marks are read once Task Management is closed to a person', await sees(DOER), [])
check('nor written', await open(DOER), '42501')
await db.exec(`set test.door = 'open'`)
await db.query(`delete from public.tasks where id = '${TASK}'`)
check('a deleted task takes its marks with it', (await db.query('select count(*)::int n from public.task_reads')).rows[0].n, 1)
console.log(`all ${checks} checks passed`)
