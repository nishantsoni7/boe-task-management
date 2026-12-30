// Database regression suite for 20271094000000 (Catalog Manager, tables).
//
// Applies the REAL migrations 20271091000000 and 20271094000000 on an in-memory Postgres (PGlite), with the same
// stubs as catalog_manager_pglite.mjs: auth.uid(), users, the permission tables, resolve_permission (a grants row),
// module_entry_open, set_updated_at and the two storage tables.
// It proves the SQL runs and behaves; it does not prove the live database has the same shape.
//
// NOT part of npm test (PGlite is not an app dependency). Run:
//   node supabase/tests/catalog_manager_tables_pglite.mjs <dir with @electric-sql/pglite installed>
// Expected last line: "all 7 checks passed".
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import assert from 'node:assert/strict'

const PGLITE_DIR = process.argv[2]
if (!PGLITE_DIR) { console.error('usage: node catalog_manager_tables_pglite.mjs <dir with @electric-sql/pglite installed>'); process.exit(2) }
const require = createRequire(resolve(PGLITE_DIR) + '/')
const { PGlite } = require('@electric-sql/pglite')
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const sql = name => readFileSync(`${REPO}/supabase/migrations/${name}.sql`, 'utf8')
const BASE = sql('20271091000000_catalog_manager'), TABLES = sql('20271094000000_catalog_manager_tables')

const U = {
  admin:   '00000000-0000-0000-0000-0000000000d4',
  editor:  '00000000-0000-0000-0000-0000000000e1', // view + create + edit
  creator: '00000000-0000-0000-0000-0000000000c2', // view + create
  viewer:  '00000000-0000-0000-0000-0000000000b3', // view
}

const db = new PGlite()
await db.exec(`
create role anon nologin; create role authenticated nologin;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table public.users (id uuid primary key, role text not null default 'member', is_active boolean not null default true, is_deleted boolean);
create table public.grants (user_id uuid, module text, action text);
create table public.app_modules (id uuid primary key default gen_random_uuid(), module_key text unique not null, module_name text not null, description text,
  route_path text not null, visibility_type text not null default 'live', allowed_department text, sort_order int not null default 100);
create table public.permission_modules (id uuid primary key default gen_random_uuid(), module_key text unique not null, display_name text not null, description text);
create table public.permission_actions (id uuid primary key default gen_random_uuid(), action_key text unique not null);
create table public.module_permission_actions (module_id uuid not null, action_id uuid not null, default_allowed boolean not null default false, unique (module_id, action_id));
create table public.role_permissions (role text not null, module_id uuid not null, action_id uuid not null, allowed boolean not null, unique (role, module_id, action_id));
insert into public.permission_actions (action_key) values ('view'), ('create'), ('edit');
create function public.module_entry_open(text) returns boolean language sql stable security definer as $$ select true $$;
create function public.resolve_permission(p_user uuid, p_module text, p_action text) returns boolean language sql stable security definer as $$
  select exists (select 1 from public.grants where user_id = p_user and module = p_module and action = p_action) $$;
create function public.set_updated_at() returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end $$;
create schema storage;
create table storage.buckets (id text primary key, name text not null, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text);
alter table storage.objects enable row level security;
grant usage on schema public, auth, storage to anon, authenticated;
-- As on Supabase: every new table in public is granted to anon and authenticated unless the migration revokes it.
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
insert into public.users (id, role) values ('${U.admin}', 'admin'), ('${U.editor}', 'member'), ('${U.creator}', 'member'), ('${U.viewer}', 'member');
insert into public.grants values
  ('${U.editor}', 'catalog_manager', 'view'), ('${U.editor}', 'catalog_manager', 'create'), ('${U.editor}', 'catalog_manager', 'edit'),
  ('${U.creator}', 'catalog_manager', 'view'), ('${U.creator}', 'catalog_manager', 'create'), ('${U.viewer}', 'catalog_manager', 'view');
`)

let passed = 0
const check = async (name, fn) => { await fn(); passed += 1; console.log('ok', passed, '-', name) }
const as = async (uid, text, role = 'authenticated') => {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false);`)
  try { return await db.query(text) } finally { await db.exec('reset role;') }
}
const rejects = async (fn, pattern) => {
  let err = null
  try { await fn() } catch (e) { err = e }
  assert.ok(err, 'expected an error')
  if (pattern) assert.match(String(err.message), pattern)
}
const SIZES = `'[{"id":"aaaaaaa1","shape":"rect","w":72,"d":36,"h":null,"seats":6}]'`

await check('without the Catalog Manager it stops and says what is missing', async () => {
  await rejects(() => db.exec(TABLES), /DEPENDENCY MISSING/)
})

let book, chair, photo
await check('it applies over a catalogue that has products and photos, and changes none of them', async () => {
  await db.exec(BASE)
  book = (await as(U.admin, `insert into public.catalog_books (name) values ('Metal Chairs 2026') returning id`)).rows[0].id
  chair = (await as(U.admin, `insert into public.catalog_products (book_id, code, name, width_in) values ('${book}', 'BOE-CM-005', 'Kelvar', 29) returning id`)).rows[0].id
  photo = (await as(U.admin, `insert into public.catalog_photos (product_id, role, path, width, height) values ('${chair}', 'front', '${chair}/a.jpg', 2400, 1600) returning id`)).rows[0].id
  const before = (await db.query(`select code, name, width_in, updated_at from public.catalog_products`)).rows
  await db.exec(TABLES)
  assert.deepEqual((await db.query(`select code, name, width_in, updated_at from public.catalog_products`)).rows, before)
  assert.deepEqual((await db.query(`select sizes from public.catalog_products`)).rows, [{ sizes: [] }])
  assert.equal((await db.query(`select role from public.catalog_photos where id = '${photo}'`)).rows[0].role, 'front')
})

await check('applying it twice stops at once and changes nothing', async () => {
  await rejects(() => db.exec(TABLES), /ALREADY APPLIED/)
})

await check('sizes are written by the people who write the other columns: Create adds, Edit changes, View only reads', async () => {
  const table = (await as(U.creator, `insert into public.catalog_products (book_id, code, name, sizes) values ('${book}', 'FB-T-INDUS-001', 'Kazan', ${SIZES}) returning id`)).rows[0].id
  assert.equal((await as(U.editor, `update public.catalog_products set sizes = '[]' where id = '${table}'`)).affectedRows, 1)
  assert.equal((await as(U.creator, `update public.catalog_products set sizes = ${SIZES} where id = '${table}'`)).affectedRows, 0)
  assert.equal((await as(U.viewer, `update public.catalog_products set sizes = ${SIZES} where id = '${table}'`)).affectedRows, 0)
  assert.equal((await as(U.viewer, `select sizes from public.catalog_products where id = '${table}'`)).rows.length, 1)
  await rejects(() => as(null, 'select sizes from public.catalog_products', 'anon'), /permission denied/)
})

await check('sizes is a list, and not an endless one', async () => {
  await rejects(() => as(U.editor, `update public.catalog_products set sizes = '{"w":72}' where id = '${chair}'`), /check constraint/)
  await rejects(() => as(U.editor, `update public.catalog_products set sizes = ('["' || repeat('x', 4000) || '"]')::jsonb where id = '${chair}'`), /check constraint/)
})

await check('a photo is the front, the three-quarter view or one size\'s own; nothing else', async () => {
  const add = role => as(U.editor, `insert into public.catalog_photos (product_id, role, path, width, height) values ('${chair}', '${role}', '${chair}/' || gen_random_uuid() || '.jpg', 2400, 1440)`)
  await add('angle')
  await add('size-aaaaaaa1')
  await add('size-0f3b9c21')
  for (const role of ['top', 'size-', 'size-xyz', 'size-AAAAAAA1', 'size-aaaaaaa12', 'xsize-aaaaaaa1']) await rejects(() => add(role), /catalog_photos_role_check/)
})

await check('a product still has one photo for each role', async () => {
  await rejects(() => as(U.editor, `insert into public.catalog_photos (product_id, role, path, width, height) values ('${chair}', 'size-aaaaaaa1', '${chair}/b.jpg', 10, 10)`), /duplicate key/)
})

console.log(`all ${passed} checks passed`)
