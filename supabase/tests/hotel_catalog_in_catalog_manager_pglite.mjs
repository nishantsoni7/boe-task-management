// Database regression suite for 20271092000000 (the Hotel Catalog moves into the Catalog Manager).
//
// Applies the REAL migrations 20271091000000 and 20271092000000 on an in-memory Postgres (PGlite). Stubbed, and said
// so: auth.uid(), users, the permission tables (the columns and unique keys the inserts need), module_entry_open (always
// open), set_updated_at, the two storage tables, and resolve_permission, which here reads a person's own grant first
// and a "team_grants" row second (the real one adds the role and the default below those).
// It proves the SQL runs and carries access as written; it does not prove the live database has the same shape.
//
// NOT part of npm test (PGlite is not an app dependency). Run:
//   node supabase/tests/hotel_catalog_in_catalog_manager_pglite.mjs <dir with @electric-sql/pglite installed>
// Expected last line: "all 8 checks passed".
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import assert from 'node:assert/strict'

const PGLITE_DIR = process.argv[2]
if (!PGLITE_DIR) { console.error('usage: node hotel_catalog_in_catalog_manager_pglite.mjs <dir with @electric-sql/pglite installed>'); process.exit(2) }
const require = createRequire(resolve(PGLITE_DIR) + '/')
const { PGlite } = require('@electric-sql/pglite')
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const FIRST = readFileSync(`${REPO}/supabase/migrations/20271091000000_catalog_manager.sql`, 'utf8')
const MIGRATION = readFileSync(`${REPO}/supabase/migrations/20271092000000_hotel_catalog_in_catalog_manager.sql`, 'utf8')

const id = n => `00000000-0000-0000-0000-0000000000${n}`
const U = {
  admin: id('d4'),
  designer: id('e1'),  // Catalog Manager view + create + edit, own grants
  maker: id('c2'),     // Image Editor: Hotel Catalog + make pictures, own grants
  team: id('b3'),      // Image Editor: Hotel Catalog through a team rule only
  dormant: id('a4'),   // Hotel Catalog + approve stored, but the Image Editor's door is off
  removed: id('f5'),   // Hotel Catalog + approve; the Catalog Manager's door was switched OFF by name
  both: id('a6'),      // Catalog Manager through a team rule, and the Hotel Catalog
  revoked: id('a7'),   // Catalog Manager grant that was revoked; no Hotel Catalog
  nobody: id('a8'),
}

const SETUP = `
create role anon nologin; create role authenticated nologin;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table public.users (id uuid primary key, role text not null default 'member', is_active boolean not null default true, is_deleted boolean, created_at timestamptz not null default now());
create table public.team_grants (user_id uuid, module text, action text);
create table public.app_modules (id uuid primary key default gen_random_uuid(), module_key text unique not null, module_name text not null, description text,
  route_path text not null, visibility_type text not null default 'live', allowed_department text, sort_order int not null default 100);
create table public.permission_modules (id uuid primary key default gen_random_uuid(), module_key text unique not null, display_name text not null, description text);
create table public.permission_actions (id uuid primary key default gen_random_uuid(), action_key text unique not null, display_name text, is_system boolean);
create table public.module_permission_actions (module_id uuid not null, action_id uuid not null, default_allowed boolean not null default false, unique (module_id, action_id));
create table public.role_permissions (role text not null, module_id uuid not null, action_id uuid not null, allowed boolean not null, unique (role, module_id, action_id));
create table public.employee_permission_overrides (id uuid primary key default gen_random_uuid(), user_id uuid not null, module_id uuid not null, action_id uuid not null,
  allowed boolean not null, granted_by uuid not null references public.users(id), granted_at timestamptz not null default now(), revoked_by uuid, revoked_at timestamptz,
  unique (user_id, module_id, action_id));
insert into public.permission_actions (action_key) values ('view'), ('create'), ('edit'), ('approve'), ('use_studio'), ('use_hotel_catalog'), ('make_catalog_pictures');
insert into public.permission_modules (module_key, display_name) values ('image_editor', 'Image Editor');
create function public.module_entry_open(text) returns boolean language sql stable security definer as $$ select true $$;
create function public.resolve_permission(p_user uuid, p_module text, p_action text) returns boolean language sql stable security definer as $$
  select coalesce(
    (select o.allowed from public.employee_permission_overrides o
       join public.permission_modules pm on pm.id = o.module_id and pm.module_key = p_module
       join public.permission_actions pa on pa.id = o.action_id and pa.action_key = p_action
      where o.user_id = p_user and o.revoked_at is null),
    exists (select 1 from public.team_grants where user_id = p_user and module = p_module and action = p_action)) $$;
create function public.set_updated_at() returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end $$;
create schema storage;
create table storage.buckets (id text primary key, name text not null, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text);
alter table storage.objects enable row level security;
grant usage on schema public, auth, storage to anon, authenticated;
grant all on storage.objects to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
`

const give = (user, module, action, allowed = true, extra = '') => `
insert into public.employee_permission_overrides (user_id, module_id, action_id, allowed, granted_by${extra ? ', revoked_at' : ''})
select '${user}', pm.id, pa.id, ${allowed}, '${U.admin}'${extra ? ', now()' : ''} from public.permission_modules pm, public.permission_actions pa
where pm.module_key = '${module}' and pa.action_key = '${action}';`

async function fresh(people) {
  const db = new PGlite()
  await db.exec(SETUP)
  await db.exec(`insert into public.users (id, role) values ${people.map(([uid, role]) => `('${uid}', '${role}')`).join(', ')};`)
  await db.exec(FIRST)
  return db
}

const db = await fresh([[U.admin, 'admin'], ...Object.entries(U).filter(([k]) => k !== 'admin').map(([, uid]) => [uid, 'member'])])
await db.exec([
  give(U.designer, 'catalog_manager', 'view'), give(U.designer, 'catalog_manager', 'create'), give(U.designer, 'catalog_manager', 'edit'),
  give(U.maker, 'image_editor', 'view'), give(U.maker, 'image_editor', 'use_hotel_catalog'), give(U.maker, 'image_editor', 'make_catalog_pictures'),
  give(U.dormant, 'image_editor', 'view', false), give(U.dormant, 'image_editor', 'use_hotel_catalog'), give(U.dormant, 'image_editor', 'approve'),
  give(U.removed, 'image_editor', 'view'), give(U.removed, 'image_editor', 'use_hotel_catalog'), give(U.removed, 'image_editor', 'approve'),
  give(U.removed, 'catalog_manager', 'view', false), give(U.removed, 'catalog_manager', 'edit', false),
  give(U.both, 'image_editor', 'view'), give(U.both, 'image_editor', 'use_hotel_catalog'),
  give(U.revoked, 'catalog_manager', 'view', true, 'revoked'),
  `insert into public.team_grants values ('${U.team}', 'image_editor', 'view'), ('${U.team}', 'image_editor', 'use_hotel_catalog'), ('${U.both}', 'catalog_manager', 'view');`,
].join('\n'))

let passed = 0
const check = async (name, fn) => { await fn(); passed += 1; console.log('ok', passed, '-', name) }
const as = async (uid, sql) => {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`)
  try { return await db.query(sql) } finally { await db.exec('reset role;') }
}
const rejects = async (fn, pattern) => {
  let err = null
  try { await fn() } catch (e) { err = e }
  assert.ok(err, 'expected an error')
  assert.match(String(err.message), pattern)
}
/** What a person holds in the Catalog Manager, as the app asks: the door, then the section, then the tick. */
const holds = async uid => {
  const { rows } = await db.query(`select
    r('view') and r('use_product_catalogues') as product, r('view') and r('use_product_catalogues') and r('edit') as edit,
    r('view') and r('use_hotel_catalog') as hotel, r('view') and r('use_hotel_catalog') and r('make_catalog_pictures') as make,
    r('view') and r('use_hotel_catalog') and r('approve') as approve
    from (select 1) one, lateral (select 1) two`.replaceAll(/r\('(\w+)'\)/g, `public.resolve_permission('${uid}', 'catalog_manager', '$1')`))
  return rows[0]
}
const no = { product: false, edit: false, hotel: false, make: false, approve: false }
const imageEditorRows = async () => (await db.query(`select count(*) as n, coalesce(sum(allowed::int), 0) as on_ from public.employee_permission_overrides o
  join public.permission_modules pm on pm.id = o.module_id and pm.module_key = 'image_editor'`)).rows[0]

const before = await imageEditorRows()
let book
await check('before: the designer reads the catalogue with `view` alone', async () => {
  book = (await as(U.admin, `insert into public.catalog_books (name) values ('Metal Chairs 2026') returning id`)).rows[0].id
  assert.equal(Number((await as(U.designer, 'select count(*) as n from public.catalog_books')).rows[0].n), 1)
})

await check('the real migration applies and its own proof passes', async () => {
  await db.exec(MIGRATION)
  const { rows } = await db.query(`select count(*) as n from public.role_permissions rp join public.permission_modules pm on pm.id = rp.module_id and pm.module_key = 'catalog_manager' where rp.role = 'admin' and rp.allowed`)
  assert.equal(Number(rows[0].n), 7)
})

await check('applying it twice stops at once', async () => {
  await rejects(() => db.exec(MIGRATION), /ALREADY APPLIED/)
})

await check('everyone holds in the Catalog Manager exactly what they held before', async () => {
  assert.deepEqual(await holds(U.designer), { ...no, product: true, edit: true })
  assert.deepEqual(await holds(U.maker), { ...no, hotel: true, make: true })
  assert.deepEqual(await holds(U.team), { ...no, hotel: true })
  assert.deepEqual(await holds(U.dormant), no)
  assert.deepEqual(await holds(U.removed), { ...no, hotel: true, approve: true })
  assert.deepEqual(await holds(U.both), { ...no, product: true, hotel: true })
  assert.deepEqual(await holds(U.revoked), no)
  assert.deepEqual(await holds(U.nobody), no)
})

await check('the copied grants name a granter: the person who gave the old one, or an administrator', async () => {
  const { rows } = await db.query(`select distinct o.granted_by from public.employee_permission_overrides o
    join public.permission_modules pm on pm.id = o.module_id and pm.module_key = 'catalog_manager'`)
  assert.deepEqual(rows.map(r => r.granted_by), [U.admin])
})

await check('the Image Editor rows are untouched', async () => {
  assert.deepEqual(await imageEditorRows(), before)
})

await check('the product catalogue door asks for its section: the Hotel Catalog alone, or `view` alone, reads nothing', async () => {
  const count = async uid => Number((await as(uid, 'select count(*) as n from public.catalog_books')).rows[0].n)
  assert.equal(await count(U.designer), 1)
  assert.equal(await count(U.both), 1)
  assert.equal(await count(U.maker), 0)
  assert.equal(await count(U.removed), 0)
  // The designer still changes the catalogue; a Hotel Catalog approver does not.
  assert.equal((await as(U.designer, `update public.catalog_books set name = 'Metal Chair Catalog 2026' where id = '${book}'`)).affectedRows, 1)
  assert.equal((await as(U.removed, `update public.catalog_books set name = 'x' where id = '${book}'`)).affectedRows, 0)
  // The old Access screen in the gap before the merge: `view` without the section.
  await db.exec(give(U.nobody, 'catalog_manager', 'view'))
  assert.equal(await count(U.nobody), 0)
})

await check('with no active administrator to name as granter, access from a team rule stops the migration', async () => {
  const other = await fresh([[U.team, 'member']])
  await other.exec(`insert into public.team_grants values ('${U.team}', 'image_editor', 'view'), ('${U.team}', 'image_editor', 'use_hotel_catalog');`)
  let err = null
  try { await other.exec(MIGRATION) } catch (e) { err = e }
  assert.match(String(err?.message), /NO GRANTER/)
})

console.log(`all ${passed} checks passed`)
