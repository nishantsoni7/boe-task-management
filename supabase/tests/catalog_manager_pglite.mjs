// Database regression suite for 20271091000000 (Catalog Manager).
//
// Applies the REAL migration on an in-memory Postgres (PGlite). Stubbed, and said so: auth.uid(), users, the
// permission tables (the columns and unique keys the migration's inserts need), resolve_permission (a grants row:
// the shape of the real one), module_entry_open (a switch), set_updated_at and the two storage tables.
// It proves the SQL runs and behaves; it does not prove the live database has the same shape.
//
// NOT part of npm test (PGlite is not an app dependency). Run:
//   node supabase/tests/catalog_manager_pglite.mjs <dir with @electric-sql/pglite installed>
// Expected last line: "all 13 checks passed".
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import assert from 'node:assert/strict'

const PGLITE_DIR = process.argv[2]
if (!PGLITE_DIR) { console.error('usage: node catalog_manager_pglite.mjs <dir with @electric-sql/pglite installed>'); process.exit(2) }
const require = createRequire(resolve(PGLITE_DIR) + '/')
const { PGlite } = require('@electric-sql/pglite')
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const MIGRATION = readFileSync(`${REPO}/supabase/migrations/20271091000000_catalog_manager.sql`, 'utf8')

const U = {
  admin:   '00000000-0000-0000-0000-0000000000d4',
  editor:  '00000000-0000-0000-0000-0000000000e1', // view + create + edit
  creator: '00000000-0000-0000-0000-0000000000c2', // view + create
  viewer:  '00000000-0000-0000-0000-0000000000b3', // view
  nobody:  '00000000-0000-0000-0000-0000000000a4', // signed in, no access
  orphan:  '00000000-0000-0000-0000-0000000000f5', // edit without view: the parent gate must refuse
}

const db = new PGlite()
await db.exec(`
create role anon nologin; create role authenticated nologin;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table public.users (id uuid primary key, role text not null default 'member', is_active boolean not null default true, is_deleted boolean);
create table public.grants (user_id uuid, module text, action text);
create table public.gate (open boolean not null);
insert into public.gate values (true);
create table public.app_modules (id uuid primary key default gen_random_uuid(), module_key text unique not null, module_name text not null, description text,
  route_path text not null, visibility_type text not null default 'live', allowed_department text, sort_order int not null default 100);
create table public.permission_modules (id uuid primary key default gen_random_uuid(), module_key text unique not null, display_name text not null, description text);
create table public.permission_actions (id uuid primary key default gen_random_uuid(), action_key text unique not null);
create table public.module_permission_actions (module_id uuid not null, action_id uuid not null, default_allowed boolean not null default false, unique (module_id, action_id));
create table public.role_permissions (role text not null, module_id uuid not null, action_id uuid not null, allowed boolean not null, unique (role, module_id, action_id));
insert into public.permission_actions (action_key) values ('view'), ('create'), ('edit'), ('approve');
create function public.module_entry_open(text) returns boolean language sql stable security definer as $$ select open from public.gate $$;
create function public.resolve_permission(p_user uuid, p_module text, p_action text) returns boolean language sql stable security definer as $$
  select exists (select 1 from public.grants where user_id = p_user and module = p_module and action = p_action) $$;
create function public.set_updated_at() returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end $$;
create schema storage;
create table storage.buckets (id text primary key, name text not null, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text);
alter table storage.objects enable row level security;
grant usage on schema public, auth, storage to anon, authenticated;
grant all on storage.objects to anon, authenticated;
-- As on Supabase: every new table in public is granted to anon and authenticated unless the migration revokes it.
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
insert into public.users (id, role) values ('${U.admin}', 'admin'), ('${U.editor}', 'member'), ('${U.creator}', 'member'), ('${U.viewer}', 'member'), ('${U.nobody}', 'member'), ('${U.orphan}', 'member');
insert into public.grants values
  ('${U.editor}', 'catalog_manager', 'view'), ('${U.editor}', 'catalog_manager', 'create'), ('${U.editor}', 'catalog_manager', 'edit'),
  ('${U.creator}', 'catalog_manager', 'view'), ('${U.creator}', 'catalog_manager', 'create'),
  ('${U.viewer}', 'catalog_manager', 'view'), ('${U.orphan}', 'catalog_manager', 'edit');
`)

let passed = 0
const check = async (name, fn) => { await fn(); passed += 1; console.log('ok', passed, '-', name) }
const as = async (uid, sql, role = 'authenticated') => {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false);`)
  try { return await db.query(sql) } finally { await db.exec('reset role;') }
}
const rejects = async (fn, pattern) => {
  let err = null
  try { await fn() } catch (e) { err = e }
  assert.ok(err, 'expected an error')
  if (pattern) assert.match(String(err.message), pattern)
}
const count = async (uid, table) => Number((await as(uid, `select count(*) as n from ${table}`)).rows[0].n)

await check('the real migration applies and its own four checks pass', async () => {
  await db.exec(MIGRATION)
  const { rows } = await db.query(`select route_path, visibility_type from public.app_modules where module_key = 'catalog_manager'`)
  assert.deepEqual(rows, [{ route_path: '/catalog-manager', visibility_type: 'live' }])
  const granted = await db.query(`select count(*) as n from public.role_permissions where role = 'admin' and allowed`)
  assert.equal(Number(granted.rows[0].n), 3) // view, create, edit; not approve
})

await check('applying it twice stops at once and changes nothing', async () => {
  await rejects(() => db.exec(MIGRATION), /ALREADY APPLIED/)
})

let book, section, group, product
await check('an administrator builds a catalogue: book, section, family, product', async () => {
  book = (await as(U.admin, `insert into public.catalog_books (name) values ('Metal Chairs 2026') returning id`)).rows[0].id
  section = (await as(U.admin, `insert into public.catalog_sections (book_id, name, position) values ('${book}', 'Rope & Weave', 1) returning id`)).rows[0].id
  group = (await as(U.admin, `insert into public.catalog_groups (section_id, name, position) values ('${section}', 'Dining armchairs', 1) returning id`)).rows[0].id
  product = (await as(U.admin, `insert into public.catalog_products (book_id, group_id, code, name, width_in) values ('${book}', '${group}', 'BOE-CM-005', 'Kelvar', 29) returning id`)).rows[0].id
})

await check('nobody outside sees a row: anon, a person with no access, and Edit without View', async () => {
  await rejects(() => as(null, 'select 1 from public.catalog_products', 'anon'), /permission denied/)
  for (const uid of [U.nobody, U.orphan]) {
    for (const table of ['catalog_books', 'catalog_sections', 'catalog_groups', 'catalog_products', 'catalog_photos']) assert.equal(await count(uid, `public.${table}`), 0)
    await rejects(() => as(uid, `insert into public.catalog_books (name) values ('x')`), /row-level security/)
  }
})

await check('View reads everything and writes nothing', async () => {
  assert.equal(await count(U.viewer, 'public.catalog_products'), 1)
  await rejects(() => as(U.viewer, `insert into public.catalog_products (book_id, code, name) values ('${book}', 'X-1', 'X')`), /row-level security/)
  assert.equal((await as(U.viewer, `update public.catalog_products set name = 'Changed' where id = '${product}'`)).affectedRows, 0)
  assert.equal((await as(U.viewer, `delete from public.catalog_groups where id = '${group}'`)).affectedRows, 0)
})

let second
await check('Create adds a product and its photo, and changes nothing that exists', async () => {
  second = (await as(U.creator, `insert into public.catalog_products (book_id, group_id, code, name) values ('${book}', '${group}', 'BOE-CM-015', 'Valora') returning id`)).rows[0].id
  await as(U.creator, `insert into public.catalog_photos (product_id, role, path, width, height) values ('${second}', 'front', '${second}/a.jpg', 2400, 1600)`)
  assert.equal((await as(U.creator, `update public.catalog_products set name = 'Changed' where id = '${product}'`)).affectedRows, 0)
  assert.equal((await as(U.creator, `delete from public.catalog_photos where product_id = '${second}'`)).affectedRows, 0)
  await rejects(() => as(U.creator, `insert into public.catalog_sections (book_id, name) values ('${book}', 'x')`), /row-level security/)
})

await check('nobody can write who created a row, and a row is created as the caller', async () => {
  await rejects(() => as(U.creator, `insert into public.catalog_products (book_id, code, name, created_by) values ('${book}', 'X-2', 'X', '${U.admin}')`), /permission denied/)
  const { rows } = await db.query(`select created_by from public.catalog_products where id = '${second}'`)
  assert.equal(rows[0].created_by, U.creator)
})

await check('Edit changes, hides and removes a product; no one can delete one', async () => {
  const done = await as(U.editor, `update public.catalog_products set name = 'Kelvar II', visible = false, removed_at = now() where id = '${product}'`)
  assert.equal(done.affectedRows, 1)
  for (const uid of [U.editor, U.admin]) await rejects(() => as(uid, `delete from public.catalog_products where id = '${product}'`), /permission denied/)
  await as(U.editor, `update public.catalog_products set removed_at = null, visible = true where id = '${product}'`)
})

await check('a code names one product of a catalogue, whatever its capitals; a removed product frees its code', async () => {
  await rejects(() => as(U.editor, `insert into public.catalog_products (book_id, code, name) values ('${book}', ' boe-cm-005 ', 'Copy')`), /catalog_products_code_key/)
  await as(U.editor, `update public.catalog_products set removed_at = now() where id = '${product}'`)
  const reuse = (await as(U.editor, `insert into public.catalog_products (book_id, code, name) values ('${book}', 'BOE-CM-005', 'New Kelvar') returning id`)).rows[0].id
  // restoring the old one now collides, so two live products never share a code
  await rejects(() => as(U.editor, `update public.catalog_products set removed_at = null where id = '${product}'`), /catalog_products_code_key/)
  await as(U.editor, `update public.catalog_products set code = 'BOE-CM-005B' where id = '${reuse}'`)
  await as(U.editor, `update public.catalog_products set removed_at = null where id = '${product}'`)
})

await check('a photo lives under its product, one per view, and only its file and framing can change', async () => {
  await rejects(() => as(U.editor, `insert into public.catalog_photos (product_id, role, path, width, height) values ('${product}', 'front', 'elsewhere/a.jpg', 10, 10)`), /check constraint/)
  await rejects(() => as(U.editor, `insert into public.catalog_photos (product_id, role, path, width, height) values ('${second}', 'front', '${second}/b.jpg', 10, 10)`), /duplicate key/)
  await rejects(() => as(U.editor, `insert into public.catalog_photos (product_id, role, path, width, height) values ('${second}', 'side', '${second}/c.jpg', 10, 10)`), /check constraint/)
  await as(U.editor, `update public.catalog_photos set crop = '{"card":{"x":0.2,"y":0.1,"w":0.5,"h":0.8}}', path = '${second}/d.jpg' where product_id = '${second}'`)
  await rejects(() => as(U.editor, `update public.catalog_photos set role = 'angle' where product_id = '${second}'`), /permission denied/)
})

await check('deleting a family or a section leaves its products in the catalogue, not placed', async () => {
  await as(U.editor, `delete from public.catalog_groups where id = '${group}'`)
  const { rows } = await db.query(`select count(*) as n from public.catalog_products where book_id = '${book}' and group_id is null`)
  assert.equal(Number(rows[0].n), 3)
  const g2 = (await as(U.editor, `insert into public.catalog_groups (section_id, name) values ('${section}', 'Cane') returning id`)).rows[0].id
  await as(U.editor, `update public.catalog_products set group_id = '${g2}' where id = '${product}'`)
  await as(U.editor, `delete from public.catalog_sections where id = '${section}'`)
  assert.equal(Number((await db.query('select count(*) as n from public.catalog_groups')).rows[0].n), 0)
  assert.equal(Number((await db.query('select count(*) as n from public.catalog_products')).rows[0].n), 3)
})

await check('the photo store is private: View reads, Create adds, only Edit removes', async () => {
  const { rows } = await db.query(`select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'catalog-photos'`)
  assert.deepEqual(rows, [{ public: false, file_size_limit: 8388608, allowed_mime_types: ['image/jpeg'] }])
  await as(U.creator, `insert into storage.objects (bucket_id, name) values ('catalog-photos', '${second}/a.jpg')`)
  await rejects(() => as(U.viewer, `insert into storage.objects (bucket_id, name) values ('catalog-photos', 'x.jpg')`), /row-level security/)
  assert.equal(await count(U.viewer, 'storage.objects'), 1)
  assert.equal(await count(U.nobody, 'storage.objects'), 0)
  assert.equal((await as(U.creator, `delete from storage.objects where bucket_id = 'catalog-photos'`)).affectedRows, 0)
  assert.equal((await as(U.editor, `delete from storage.objects where bucket_id = 'catalog-photos'`)).affectedRows, 1)
})

await check('with the module switched off, the tables are closed to everybody', async () => {
  await db.exec('update public.gate set open = false')
  for (const uid of [U.admin, U.editor]) {
    assert.equal(await count(uid, 'public.catalog_products'), 0)
    await rejects(() => as(uid, `insert into public.catalog_books (name) values ('x')`), /row-level security/)
  }
  await db.exec('update public.gate set open = true')
  assert.equal(await count(U.admin, 'public.catalog_products'), 3)
})

console.log(`all ${passed} checks passed`)
