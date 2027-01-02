// Database regression suite for 20271108000000 (order number on a task; giving an unopened task to somebody else; a new task reaches a phone).
//
// Applies the REAL review-path migration (20260834000000) and then this one on an in-memory Postgres (PGlite). Stubbed, and
// said so: auth.uid(), users, tasks, task_reads, notifications, user_top_tasks, the history table, module_entry_open, push_subscriptions, the vault
// and net.http_post (which here writes down who would be alerted).
// It proves the SQL runs and who may do what; it does not prove the live database has the same shape.
//
// NOT part of npm test (PGlite is not an app dependency). Run:
//   node supabase/tests/simple_task_screen_step_2_pglite.mjs <dir with @electric-sql/pglite installed>
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import assert from 'node:assert/strict'

const PGLITE_DIR = process.argv[2]
if (!PGLITE_DIR) { console.error('usage: node simple_task_screen_step_2_pglite.mjs <dir with @electric-sql/pglite installed>'); process.exit(2) }
const { PGlite } = createRequire(resolve(PGLITE_DIR) + '/')('@electric-sql/pglite')
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const sql = name => readFileSync(`${REPO}/supabase/migrations/${name}.sql`, 'utf8')

const id = n => `00000000-0000-0000-0000-0000000000${n}`
const GIVER = id('b2'), DOER = id('c3'), NEXT = id('d4'), GONE = id('e5'), TASK = id('01')

const db = new PGlite()
await db.exec(`
create role anon nologin; create role authenticated nologin;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
create type public.task_status as enum ('pending','started','working','waiting','blocked','pending_approval','completed','cancelled');
create type public.activity_action as enum ('created','acknowledged','status_changed','delegated','note_added');
create table public.users (id uuid primary key, full_name text, is_active boolean not null default true, is_deleted boolean not null default false);
create table public.tasks (id uuid primary key, title text, created_by uuid, assigned_to uuid, status public.task_status not null default 'pending',
  task_type text, acknowledged_at timestamptz, last_update_at timestamptz);
create table public.task_reads (task_id uuid, user_id uuid);
create table public.notifications (id int generated always as identity, task_id uuid, user_id uuid, type text, is_digest boolean not null default false);
create table public.push_subscriptions (user_id uuid);
create schema vault; create table vault.decrypted_secrets (name text, decrypted_secret text);
create schema net; create table net.sent (id int);
create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int) returns void language sql as $$ insert into net.sent values ((body->>'notification_id')::int) $$;
create table public.user_top_tasks (task_id uuid, user_id uuid);
create table public.task_activity_log (task_id uuid, actor_id uuid, action public.activity_action, old_val text, new_val text);
create function public.module_entry_open(text) returns boolean language sql stable security definer as $$ select coalesce(current_setting('test.door', true), 'open') <> 'shut' $$;
insert into public.users values ('${GIVER}', 'Ashok', true), ('${DOER}', 'Mahendra', true), ('${NEXT}', 'Nitish', true), ('${GONE}', 'Left', false);
`)
await db.exec(sql('20260834000000_task_creator_approval_enforcement'))
await db.exec(sql('20271108000000_simple_task_screen_step_2'))
await db.exec('create trigger t after insert on public.notifications for each row execute function public.notifications_push_dispatch()')

let checks = 0
const check = (name, actual, expected) => { assert.deepEqual(actual, expected, name); checks++; console.log('ok', name) }
async function as(uid, text, params, role = 'authenticated') {
  await db.exec(`set request.jwt.claim.sub = '${uid ?? ''}'; set role ${role}`)
  try { return (await db.query(text, params)).rows } catch (e) { return e.message.split(':')[0] } finally { await db.exec('reset role') }
}
const give = (uid, to = NEXT, task = TASK, role) => as(uid, 'select public.reassign_unopened_task($1, $2)', [task, to], role)
const holder = async () => (await db.query(`select assigned_to from public.tasks where id = '${TASK}'`)).rows[0].assigned_to
/** A fresh task from GIVER to DOER, with the alert and pin DOER would have. */
const fresh = (over = '') => db.exec(`
  set request.jwt.claim.sub = '';
  delete from public.tasks; delete from public.task_reads; delete from public.task_activity_log; delete from public.notifications; delete from public.user_top_tasks;
  insert into public.tasks (id, title, created_by, assigned_to) values ('${TASK}', 'Photo of the chair', '${GIVER}', '${DOER}');
  insert into public.task_activity_log values ('${TASK}', '${GIVER}', 'created');
  insert into public.notifications (task_id, user_id) values ('${TASK}', '${DOER}'), ('${TASK}', '${GIVER}'); insert into public.user_top_tasks values ('${TASK}', '${DOER}'); ${over}`)

await fresh()
check('the person it was given to cannot pass it on', await give(DOER), 'TASK_REASSIGN_FORBIDDEN')
check('nor a stranger', await give(NEXT), 'TASK_REASSIGN_FORBIDDEN')
check('nor somebody signed out', await give(null), 'TASK_REASSIGN_FORBIDDEN')
check('a task that does not exist is refused the same way', await give(GIVER, NEXT, id('99')), 'TASK_REASSIGN_FORBIDDEN')
check('anon cannot call it', await give(GIVER, NEXT, TASK, 'anon'), 'permission denied for function reassign_unopened_task')
check('not to somebody who left', await give(GIVER, GONE), 'TASK_REASSIGN_PERSON')
check('not to oneself', await give(GIVER, GIVER), 'TASK_REASSIGN_PERSON')
check('not to the same person', await give(GIVER, DOER), 'TASK_REASSIGN_PERSON')
check('nothing moved so far', await holder(), DOER)
await give(GIVER)
check('the giver can, while it is unopened', await holder(), NEXT)
check('history says who and to whom', (await db.query(`select old_val, new_val from public.task_activity_log where action = 'delegated'`)).rows, [{ old_val: 'Mahendra', new_val: 'Nitish' }])
check('the first person keeps no alert; the giver keeps theirs', (await db.query('select user_id from public.notifications')).rows, [{ user_id: GIVER }])
check('nor a pin', (await db.query('select count(*)::int n from public.user_top_tasks')).rows[0].n, 0)

const OPENED = [
  ['opened on the new screen', `insert into public.task_reads values ('${TASK}', '${DOER}')`],
  ['answered', `insert into public.task_activity_log values ('${TASK}', '${DOER}', 'note_added')`],
  ['acknowledged', 'update public.tasks set acknowledged_at = now()'],
  ['started', `update public.tasks set status = 'working'`],
]
for (const [name, over] of OPENED) { await fresh(over); check(`not once it was ${name}`, await give(GIVER), 'TASK_ALREADY_OPENED') }
await fresh(`update public.tasks set task_type = 'quotation_request'`)
check('not a quotation request', await give(GIVER), 'TASK_REASSIGN_NOT_HERE')
await fresh(`update public.tasks set assigned_to = '${GIVER}'`)
check('not a task for oneself', await give(GIVER), 'TASK_REASSIGN_NOT_HERE')
await fresh()
await db.exec(`set test.door = 'shut'`)
check('not with Task Management closed', await give(GIVER), 'TASK_REASSIGN_FORBIDDEN')
await db.exec(`set test.door = 'open'`)

check('a direct change of person is still refused', await as(GIVER, `update public.tasks set assigned_to = '${NEXT}'`), 'TASK_OWNERSHIP_IMMUTABLE')
await give(GIVER)
check('also right after a permitted one', await as(GIVER, `update public.tasks set assigned_to = '${DOER}'`), 'TASK_OWNERSHIP_IMMUTABLE')
check('a change of giver too', await as(GIVER, `update public.tasks set created_by = '${NEXT}'`), 'TASK_OWNERSHIP_IMMUTABLE')
check('finishing without approval is still refused', await as(NEXT, `update public.tasks set status = 'completed'`), 'TASK_APPROVAL_REQUIRED')

for (const ok of ['557', '', null]) check(`order number ${JSON.stringify(ok)} is kept`, await as(GIVER, 'update public.tasks set order_number = $1 returning order_number', [ok]), [{ order_number: ok }])
for (const bad of ['0557', 'BE0007', '55 7', '1234567']) check(`"${bad}" is refused`, await as(GIVER, 'update public.tasks set order_number = $1', [bad]), 'new row for relation "tasks" violates check constraint "tasks_order_number_shape"')

await db.exec(`insert into public.push_subscriptions values ('${DOER}'); insert into vault.decrypted_secrets values ('push_dispatch_url', 'x'), ('push_dispatch_secret', 'x'); delete from net.sent`)
for (const [type, user, phones] of [['task_assigned', DOER, 1], ['task_acknowledged', DOER, 1], ['overdue', DOER, 0], ['task_assigned', GIVER, 0]]) {
  await db.query('insert into public.notifications (user_id, type) values ($1, $2)', [user, type])
  check(`${type} for somebody ${user === DOER ? 'with' : 'without'} a phone: ${phones} alert`, (await db.query('with d as (delete from net.sent returning 1) select count(*)::int n from d')).rows[0]?.n ?? 0, phones)
}
console.log(`all ${checks} checks passed`)
