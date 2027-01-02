// Database regression suite for 20271109000000 (messages between two people on the simple task screen).
//
// Applies the REAL migration on an in-memory Postgres (PGlite) with its policies in force. Stubbed, and said so: auth.uid(),
// users, tasks, notifications, the permission tables and resolver (a plain table of grants), module_entry_open, and
// storage.buckets / storage.objects / storage.foldername.
// It proves the SQL runs and who may read and write what; it does not prove the live database has the same shape.
//
// NOT part of npm test (PGlite is not an app dependency). Run:
//   node supabase/tests/direct_messages_pglite.mjs <dir with @electric-sql/pglite installed>
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import assert from 'node:assert/strict'

const PGLITE_DIR = process.argv[2]
if (!PGLITE_DIR) { console.error('usage: node direct_messages_pglite.mjs <dir with @electric-sql/pglite installed>'); process.exit(2) }
const { PGlite } = createRequire(resolve(PGLITE_DIR) + '/')('@electric-sql/pglite')
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const sql = name => readFileSync(`${REPO}/supabase/migrations/${name}.sql`, 'utf8')

const id = n => `00000000-0000-0000-0000-0000000000${n}`
const OWNER = id('a1'), ASHOK = id('b2'), MAHENDRA = id('c3'), OTHER = id('d4'), ADMIN = id('e5'), OFF = id('f6'), TASK = id('01'), BACK = id('02')

const db = new PGlite()
await db.exec(`
create role anon nologin; create role authenticated nologin;
create schema auth; create schema storage;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth, public, storage to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
create type public.notification_type as enum ('task_assigned');
create table public.users (id uuid primary key, full_name text, role text, employee_code text, is_active boolean not null default true, is_deleted boolean not null default false);
create table public.tasks (id uuid primary key, created_by uuid, assigned_to uuid);
create table public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid not null, task_id uuid, entity_id uuid, type public.notification_type not null, title text not null, body text,
  is_read boolean not null default false, read_at timestamptz, created_at timestamptz not null default now());
create table public.permission_modules (id int primary key, module_key text);
create table public.permission_actions (id int generated always as identity primary key, action_key text unique, display_name text, is_system boolean);
create table public.module_permission_actions (module_id int, action_id int, default_allowed boolean, unique (module_id, action_id));
create table public.role_permissions (action_id int, allowed boolean);
create table public.employee_permission_overrides (user_id uuid, module_id int, action_id int, allowed boolean, granted_by uuid, granted_at timestamptz, revoked_by uuid, revoked_at timestamptz, unique (user_id, module_id, action_id));
create function public.resolve_permission(p_user uuid, p_module text, p_action text) returns boolean language sql stable security definer as $$
  select exists (select 1 from public.employee_permission_overrides o join public.permission_actions a on a.id = o.action_id where o.user_id = p_user and a.action_key = p_action and o.allowed and o.revoked_at is null) $$;
create function public.actor_has_permission(p_module text, p_action text) returns boolean language sql stable security definer as $$ select public.resolve_permission(auth.uid(), p_module, p_action) $$;
create function public.module_entry_open(text) returns boolean language sql stable security definer as $$ select coalesce(current_setting('test.door', true), 'open') <> 'shut' $$;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (bucket_id text, name text); alter table storage.objects enable row level security; grant all on storage.objects to authenticated;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
insert into public.permission_modules values (1, 'task_management');
insert into public.permission_actions (action_key) values ('use_simple_tasks');
insert into public.users (id, full_name, role, employee_code) values ('${OWNER}', 'Nishant', 'admin', 'TEST-001'), ('${ASHOK}', 'Ashok', 'member', '1'), ('${MAHENDRA}', 'Mahendra', 'member', '2'),
  ('${OTHER}', 'Shravi', 'member', '3'), ('${ADMIN}', 'Second admin', 'admin', '4'), ('${OFF}', 'Not switched on', 'member', '5');
insert into public.employee_permission_overrides (user_id, module_id, action_id, allowed) select u.id, 1, 1, true from public.users u where u.id <> '${OFF}';
insert into public.tasks values ('${TASK}', '${ASHOK}', '${MAHENDRA}'), ('${BACK}', '${MAHENDRA}', '${ASHOK}');
`)
await db.exec(sql('20271109000000_direct_messages'))

let checks = 0
const check = (name, actual, expected) => { assert.deepEqual(actual, expected, name); checks++; console.log('ok', name) }
async function as(uid, text, params = [], role = 'authenticated') {
  await db.exec(`set request.jwt.claim.sub = '${uid ?? ''}'; set role ${role}`)
  try { return (await db.query(text, params)).rows } catch (e) { return e.message.split(':')[0].replace(/ for table.*| on table.*/, '') } finally { await db.exec('reset role') }
}
const count = async (uid, where = 'true') => { const r = await as(uid, `select count(*)::int n from public.direct_messages where ${where}`); return Array.isArray(r) ? r[0].n : r }
const send = (uid, to, over = {}) => {
  const row = { recipient_id: to, body: 'Is the chair ready?', ...over }, keys = Object.keys(row)
  return as(uid, `insert into public.direct_messages (${keys}) values (${keys.map((_, i) => `$${i + 1}`)})`, Object.values(row))
}
const RLS = 'new row violates row-level security policy'

check('a person writes to another', await send(ASHOK, MAHENDRA, { id: id('11') }), [])
check('the same send repeated is one message', await send(ASHOK, MAHENDRA, { id: id('11') }), 'duplicate key value violates unique constraint "direct_messages_pkey"')
check('the sender is who is signed in', (await as(ASHOK, 'select sender_id, read_at from public.direct_messages'))[0], { sender_id: ASHOK, read_at: null })
check('the other person reads it', await count(MAHENDRA), 1)
check('a third person does not', await count(OTHER), 0)
check('nor a second administrator', await count(ADMIN), 0)
check('the owner does', await count(OWNER), 1)
check('nobody signed out', await as(null, 'select * from public.direct_messages', [], 'anon'), 'permission denied')

check('not as somebody else', await as(OTHER, `insert into public.direct_messages (sender_id, recipient_id, body) values ('${ASHOK}', '${MAHENDRA}', 'x')`), 'permission denied')
check('not already seen', await as(OTHER, `insert into public.direct_messages (recipient_id, body, read_at) values ('${MAHENDRA}', 'x', now())`), 'permission denied')
check('not to somebody without the screen', await send(ASHOK, OFF), RLS)
check('not from somebody without the screen', await send(OFF, ASHOK), RLS)
await db.exec(`update public.users set is_active = false where id = '${OTHER}'`)
check('not to somebody who left', await send(ASHOK, OTHER), RLS)
await db.exec(`update public.users set is_active = true where id = '${OTHER}'`)
check('not to oneself', await send(ASHOK, ASHOK), 'new row for relation "direct_messages" violates check constraint "direct_messages_two_people"')
check('not an empty one', await send(ASHOK, MAHENDRA, { body: '  ' }), 'new row for relation "direct_messages" violates check constraint "direct_messages_not_empty"')
check('nobody changes one', await as(ASHOK, `update public.direct_messages set body = 'y'`), 'permission denied')
check('nobody deletes one', await as(OWNER, 'delete from public.direct_messages'), 'permission denied')

check('with the task I gave them', await send(ASHOK, MAHENDRA, { task_id: TASK, body: 'Photo of the chair' }), [])
check('not with a task they gave me', await send(ASHOK, MAHENDRA, { task_id: BACK }), RLS)
check('not with my task to somebody else', await send(ASHOK, OTHER, { task_id: TASK }), RLS)

const alerts = async uid => (await db.query(`select title, is_read from public.notifications where user_id = '${uid}' order by created_at`)).rows
check('one alert, without the words; the task made none', await alerts(MAHENDRA), [{ title: 'Ashok sent you a message', is_read: false }])
await send(ASHOK, MAHENDRA)
check('no second alert within ten minutes', (await alerts(MAHENDRA)).length, 1)
await db.exec(`update public.notifications set created_at = now() - interval '11 minutes'`)
await send(ASHOK, MAHENDRA)
check('a new one after that', (await alerts(MAHENDRA)).length, 2)
await send(MAHENDRA, ASHOK, { id: id('12'), body: 'Tomorrow' })
await send(OTHER, MAHENDRA, { body: 'Hello' })

const chats = (uid, person = uid) => as(uid, 'select other_id, sender_id, body, unread from public.message_conversations($1)', [person])
check('my chats, newest first, with what is unread', await chats(MAHENDRA), [
  { other_id: OTHER, sender_id: OTHER, body: 'Hello', unread: 1 }, { other_id: ASHOK, sender_id: MAHENDRA, body: 'Tomorrow', unread: 4 }])
check('somebody else\'s chats are not mine to list', await chats(ASHOK, MAHENDRA), [])
await db.exec(`update public.users set is_active = false where id = '${OTHER}'`)
check('a chat with somebody who left stays', (await as(MAHENDRA, 'select other_name from public.message_conversations($1)', [MAHENDRA])).map(c => c.other_name), ['Shravi', 'Ashok'])
await db.exec(`update public.users set is_active = true where id = '${OTHER}'`)
check('the owner sees them all', (await chats(OWNER, MAHENDRA)).map(c => c.other_id), [OTHER, ASHOK])
check('a second administrator sees none', await chats(ADMIN, MAHENDRA), [])

const unread = uid => count(uid, `recipient_id = '${MAHENDRA}' and sender_id = '${ASHOK}' and read_at is null`)
await as(OWNER, 'select public.mark_messages_read($1, now())', [ASHOK])
check('the owner\'s reading leaves no mark', await unread(OWNER), 4)
await as(MAHENDRA, `select public.mark_messages_read($1, '2020-01-01')`, [ASHOK])
check('what arrived after the screen was drawn stays unread', await unread(MAHENDRA), 4)
await as(MAHENDRA, 'select public.mark_messages_read($1, now())', [ASHOK])
check('seen, by the person it was sent to', await unread(MAHENDRA), 0)
check('and only that chat', await count(MAHENDRA, `sender_id = '${OTHER}' and read_at is null`), 1)
check('its alerts are read too', (await alerts(MAHENDRA)).filter(a => a.title.startsWith('Ashok')).every(a => a.is_read), true)
check('my own are not marked by me', await count(MAHENDRA, `id = '${id('12')}' and read_at is null`), 1)

const people = async uid => (await as(uid, 'select * from public.message_people() p order by 1')).map(r => r.p)
check('who I can write to', await people(ASHOK), [OWNER, MAHENDRA, OTHER, ADMIN])
check('nobody, without the screen', await people(OFF), [])

const put = (uid, name) => as(uid, `insert into storage.objects values ('message-files', $1)`, [name])
const files = async uid => (await as(uid, 'select count(*)::int n from storage.objects'))[0].n
const PATH = `${ASHOK}/${id('13')}.jpg`
check('a file goes into my own folder', await put(ASHOK, PATH), [])
check('not into somebody else\'s', await put(OTHER, `${ASHOK}/x.jpg`), RLS)
check('not without the screen', await put(OFF, `${OFF}/x.jpg`), RLS)
check('unsent, only I can open it', [await files(ASHOK), await files(MAHENDRA)], [1, 0])
check('somebody else\'s file cannot be sent', await send(OTHER, MAHENDRA, { file_path: PATH, file_name: 'a.jpg' }), 'new row for relation "direct_messages" violates check constraint "direct_messages_own_file"')
check('a photo needs no words', await send(ASHOK, MAHENDRA, { body: '', file_path: PATH, file_name: 'a.jpg' }), [])
check('sent: the two people and the owner', [await files(ASHOK), await files(MAHENDRA), await files(OWNER), await files(OTHER), await files(ADMIN)], [1, 1, 1, 0, 0])

await db.exec(`set test.door = 'shut'`)
check('nothing when Task Management is shut', [await count(MAHENDRA), await chats(MAHENDRA), await send(MAHENDRA, ASHOK)], [0, [], RLS])
await db.exec(`set test.door = 'open'; alter table public.notifications rename to gone`)
check('a failed alert does not stop the message', await send(ASHOK, MAHENDRA), [])
console.log(`all ${checks} checks passed`)
