// Database regression suite for 20271112000000 (the Operations screen).
//
// Applies the REAL 20271106000000 (task_reads) and then 20271112000000 on an in-memory Postgres (PGlite). Stubbed, and said so:
// auth.uid(), users, tasks, the permission tables and resolver, module_entry_open, and messages_open_for as 20271109000000 left it.
// It proves the SQL runs and what it decides; it does not prove the live database has the same shape.
//
// NOT part of npm test (PGlite is not an app dependency). Run:
//   node supabase/tests/operations_screen_pglite.mjs <dir with @electric-sql/pglite installed>
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import assert from 'node:assert/strict'

const PGLITE_DIR = process.argv[2]
if (!PGLITE_DIR) { console.error('usage: node operations_screen_pglite.mjs <dir with @electric-sql/pglite installed>'); process.exit(2) }
const { PGlite } = createRequire(resolve(PGLITE_DIR) + '/')('@electric-sql/pglite')
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const sql = name => readFileSync(`${REPO}/supabase/migrations/${name}.sql`, 'utf8')

const id = n => `00000000-0000-0000-0000-0000000000${n}`
const OWNER = id('a1'), ASHOK = id('b2'), MAHENDRA = id('c3'), OFF = id('d4'), TASK = id('01')

const db = new PGlite()
await db.exec(`
create role anon nologin; create role authenticated nologin;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
create table public.users (id uuid primary key, employee_code text, is_active boolean not null default true, is_deleted boolean not null default false);
create table public.tasks (id uuid primary key, created_by uuid, assigned_to uuid);
create table public.permission_modules (id int primary key, module_key text);
create table public.permission_actions (id int generated always as identity primary key, action_key text unique, display_name text, is_system boolean);
create table public.module_permission_actions (module_id int, action_id int, default_allowed boolean, unique (module_id, action_id));
create table public.role_permissions (action_id int, allowed boolean);
create table public.employee_permission_overrides (user_id uuid, module_id int, action_id int, allowed boolean, granted_by uuid, granted_at timestamptz, revoked_by uuid, revoked_at timestamptz, unique (user_id, module_id, action_id));
create function public.resolve_permission(p_user uuid, p_module text, p_action text) returns boolean language sql stable security definer as $$
  select exists (select 1 from public.employee_permission_overrides o join public.permission_actions a on a.id = o.action_id where o.user_id = p_user and a.action_key = p_action and o.allowed and o.revoked_at is null) $$;
create function public.module_entry_open(text) returns boolean language sql stable security definer as $$ select coalesce(current_setting('test.door', true), 'open') <> 'shut' $$;
create function public.messages_open_for(p_user uuid) returns boolean language sql stable security definer as $$ select public.resolve_permission(p_user, 'task_management', 'use_simple_tasks') $$;
revoke all on function public.messages_open_for(uuid) from public, anon;
grant execute on function public.messages_open_for(uuid) to authenticated;
insert into public.permission_modules values (1, 'task_management');
insert into public.users (id, employee_code) values ('${OWNER}', 'TEST-001'), ('${ASHOK}', '1'), ('${MAHENDRA}', '2'), ('${OFF}', '3');
insert into public.tasks values ('${TASK}', '${ASHOK}', '${MAHENDRA}');
`)
await db.exec(sql('20271106000000_simple_task_screen'))
const granted = async () => (await db.query('select count(*)::int n from public.employee_permission_overrides')).rows[0].n
const before = await granted()
await db.exec(sql('20271112000000_operations_screen'))

let checks = 0
const check = (name, actual, expected) => { assert.deepEqual(actual, expected, name); checks++; console.log('ok', name) }
async function as(uid, text, role = 'authenticated') {
  await db.exec(`set request.jwt.claim.sub = '${uid ?? ''}'; set role ${role}`)
  try { return (await db.query(text)).rows } catch (e) { return e.code } finally { await db.exec('reset role') }
}
const grant = (uid, action) => db.exec(`insert into public.employee_permission_overrides (user_id, module_id, action_id, allowed) select '${uid}', 1, id, true from public.permission_actions where action_key = '${action}'`)
const openFor = async uid => (await as(ASHOK, `select public.messages_open_for('${uid}') as ok`))[0].ok
const mark = async uid => (await db.query(`select read_at = 'epoch' as unread from public.task_reads where user_id = '${uid}'`)).rows[0]?.unread

check('the migration switches nobody on', await granted(), before)
check('no Messages before the switch', await openFor(MAHENDRA), false)
await grant(MAHENDRA, 'use_operations_screen')
await grant(ASHOK, 'use_simple_tasks')
check('the Operations screen has Messages', await openFor(MAHENDRA), true)
check('the simple task screen still has', await openFor(ASHOK), true)
check('nobody else', await openFor(OFF), false)
await db.exec(`update public.users set is_active = false where id = '${MAHENDRA}'`)
check('nobody who left', await openFor(MAHENDRA), false)
await db.exec(`update public.users set is_active = true where id = '${MAHENDRA}'`)
check('a visitor cannot ask', await as(null, `select public.messages_open_for('${MAHENDRA}')`, 'anon'), '42501')

await as(MAHENDRA, `select public.mark_task_read('${TASK}')`)
await as(ASHOK, `select public.mark_task_read('${TASK}')`)
await as(OFF, `select public.mark_task_unread('${TASK}')`)
check('a stranger changes nobody\'s mark', [await mark(MAHENDRA), await mark(ASHOK)], [false, false])
await as(MAHENDRA, `select public.mark_task_unread('${TASK}')`)
check('unread is mine only, and the mark stays', [await mark(MAHENDRA), await mark(ASHOK)], [true, false])
await as(MAHENDRA, `select public.mark_task_read('${TASK}')`)
check('opening it again reads it', await mark(MAHENDRA), false)
check('a visitor cannot', await as(null, `select public.mark_task_unread('${TASK}')`, 'anon'), '42501')
await db.exec(`set test.door = 'shut'`)
await as(MAHENDRA, `select public.mark_task_unread('${TASK}')`)
check('nothing when Task Management is shut', await mark(MAHENDRA), false)
console.log(`all ${checks} checks passed`)
