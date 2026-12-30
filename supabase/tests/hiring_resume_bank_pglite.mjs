// Database regression suite for 20271034000000 (Hiring, piece 1: the resume bank) 20271035000000 (piece 2: stages), 20271036000000 (piece 3: openings), 20271037000000 (piece 4a: interviews) 20271038000000 (piece 4b: offers) and 20271041000000 (piece 5: the AI resume reader). Runs the REAL migration in an
// in-memory Postgres (PGlite) against small stubs of the platform objects it depends on (users, auth.uid(),
// module_entry_open, resolve_permission, storage). Run:
//   node supabase/tests/hiring_resume_bank_pglite.mjs <dir with @electric-sql/pglite installed>
// Expected last line: "all N checks passed".
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import assert from 'node:assert/strict'

const PGLITE_DIR = process.argv[2]
if (!PGLITE_DIR) { console.error('usage: node hiring_resume_bank_pglite.mjs <dir with @electric-sql/pglite installed>'); process.exit(2) }
const require = createRequire(resolve(PGLITE_DIR) + '/')
const { PGlite } = require('@electric-sql/pglite')
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const mig = f => readFileSync(`${REPO}/supabase/migrations/${f}`, 'utf8').replace(/\r/g, '')

// The real phone normaliser, extracted from the Exhibition Leads migration.
function extract(text, fnName) {
  const lines = text.split('\n')
  const start = lines.findIndex(l => l.toLowerCase().startsWith(`create or replace function public.${fnName.toLowerCase()}(`))
  if (start < 0) throw new Error('cannot extract ' + fnName)
  const out = []
  let tag = null
  for (let i = start; i < lines.length; i++) {
    const line = lines[i]
    out.push(line)
    if (!tag) {
      const m = /(\$[a-z_]*\$)/i.exec(line)
      if (m) { tag = m[1]; if (line.slice(m.index + tag.length).includes(tag) && /;\s*$/.test(line)) break }
      continue
    }
    if (line.includes(tag) && /;\s*$/.test(line)) break
  }
  return out.join('\n')
}

const U = {
  admin:   '00000000-0000-0000-0000-0000000000a1',
  jasvi:   '00000000-0000-0000-0000-0000000000b2', // view + create + edit (Contributor)
  viewer:  '00000000-0000-0000-0000-0000000000c3', // view only
  manager: '00000000-0000-0000-0000-0000000000d4', // view + approve
  nobody:  '00000000-0000-0000-0000-0000000000e5',
  head:    '00000000-0000-0000-0000-0000000000f6', // a department head: no Hiring access, interviews
}

const db = new PGlite()
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin;
  create schema auth; create schema storage;
  grant usage on schema public, auth, storage to anon, authenticated;
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

  create table public.users (id uuid primary key, full_name text, role text not null default 'employee',
    is_active boolean not null default true, is_deleted boolean default false);
  create table public.grants (user_id uuid, module_key text, action_key text);
  create function public.resolve_permission(p_uid uuid, p_module text, p_action text) returns boolean
    language sql stable as $$ select exists (select 1 from public.grants g where g.user_id = p_uid and g.module_key = p_module and g.action_key = p_action) $$;
  create function public.module_entry_open(p text) returns boolean language sql stable as $$ select true $$;
  create function public.set_updated_at() returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end $$;

  create table public.app_modules (module_key text primary key, module_name text, description text, route_path text,
    visibility_type text, allowed_department text, sort_order int);
  create table public.permission_modules (id uuid primary key default gen_random_uuid(), module_key text unique, display_name text, description text);
  create table public.permission_actions (id uuid primary key default gen_random_uuid(), action_key text unique);
  insert into public.permission_actions (action_key) values ('view'), ('create'), ('edit'), ('approve'), ('export');
  create table public.module_permission_actions (module_id uuid, action_id uuid, default_allowed boolean, unique (module_id, action_id));
  create table public.role_permissions (role text, module_id uuid, action_id uuid, allowed boolean, unique (role, module_id, action_id));

  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner_id text);
  alter table storage.objects enable row level security;
  grant all on storage.objects to authenticated;

  insert into public.users (id, full_name, role) values
    ('${U.admin}', 'Owner', 'admin'), ('${U.jasvi}', 'Jasvi', 'employee'), ('${U.viewer}', 'Viewer', 'employee'),
    ('${U.manager}', 'Manager', 'employee'), ('${U.nobody}', 'No Access', 'employee'), ('${U.head}', 'Head', 'employee');
  insert into public.grants values
    ('${U.jasvi}', 'hiring', 'view'), ('${U.jasvi}', 'hiring', 'create'), ('${U.jasvi}', 'hiring', 'edit'),
    ('${U.viewer}', 'hiring', 'view'),
    ('${U.manager}', 'hiring', 'view'), ('${U.manager}', 'hiring', 'approve');
`)
await db.exec(extract(mig('20270305000000_exhibition_leads.sql'), 'normalize_lead_phone'))

let checks = 0
const ok = (name) => { checks++; console.log(`  ok - ${name}`) }

// The migration under test, whole (its own self-check runs here).
await db.exec(mig('20271034000000_hiring_resume_bank.sql'))
ok('the migration applies and its self-check passes')

async function as(uid, sql, params = []) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false); set role authenticated;`)
  try { return await db.query(sql, params) } finally { await db.exec('reset role;') }
}
const fails = (uid, sql, params, pattern) => assert.rejects(() => as(uid, sql, params), pattern)
const rpc = async (uid, fn, ...args) => {
  const ph = args.map((_, i) => `$${i + 1}`).join(', ')
  const r = await as(uid, `select public.${fn}(${ph}) as r`, args)
  return r.rows[0].r
}
const sub = () => crypto.randomUUID()
const roleId = async name => (await db.query(`select id from public.hiring_roles where name = $1`, [name])).rows[0].id
const deptId = async name => (await db.query(`select id from public.hiring_departments where name = $1`, [name])).rows[0].id

// ── Registration ─────────────────────────────────────────────────────────
{
  const r = await db.query(`select count(*)::int n from public.role_permissions rp join public.permission_modules pm on pm.id = rp.module_id where pm.module_key = 'hiring'`)
  assert.equal(r.rows[0].n, 4)
  const a = await db.query(`select visibility_type, route_path from public.app_modules where module_key = 'hiring'`)
  assert.deepEqual(a.rows[0], { visibility_type: 'live', route_path: '/hiring' })
  ok('registered: four Admin actions, a live module at /hiring')
  await assert.rejects(() => db.exec(mig('20271034000000_hiring_resume_bank.sql')), /ALREADY APPLIED/)
  ok('a second apply stops at the guard, before changing anything')
}

// ── Access ───────────────────────────────────────────────────────────────
await fails(U.nobody, `select public.hiring_my_access()`, [], /HIRING_FORBIDDEN/)
await fails(null, `select public.hiring_candidate_list('{}'::jsonb)`, [], /HIRING_FORBIDDEN/)
ok('no grant (or no session): every read is refused')
assert.deepEqual(await rpc(U.viewer, 'hiring_my_access'), { can_create: false, can_edit: false, can_manage: false })
assert.deepEqual(await rpc(U.jasvi, 'hiring_my_access'), { can_create: true, can_edit: true, can_manage: false })
assert.deepEqual(await rpc(U.admin, 'hiring_my_access'), { can_create: true, can_edit: true, can_manage: true })
ok('hiring_my_access says what each level may do')
await fails(U.viewer, `select public.save_hiring_candidate($1, null, $2)`, [sub(), { full_name: 'X' }], /HIRING_FORBIDDEN/)
ok('a Viewer cannot add a candidate')
assert.equal((await as(U.nobody, `select count(*)::int n from public.hiring_candidates`)).rows[0].n, 0)
assert.equal((await as(U.viewer, `select count(*)::int n from public.hiring_departments`)).rows[0].n, 10)
ok('table reads: nothing for no grant, the list for a Viewer')
await fails(U.jasvi, `insert into public.hiring_candidates (full_name, created_by) values ('Direct', $1)`, [U.jasvi], /permission denied/)
ok('the browser cannot write a table directly')

// ── Create, duplicate, retry ─────────────────────────────────────────────
const carpenter = await roleId('Carpenter')
const designer = await roleId('Furniture designer')
const s1 = sub()
const created = await rpc(U.jasvi, 'save_hiring_candidate', s1, null, {
  full_name: 'Ramesh Kumar', phone: '98765 43210', city: 'Jodhpur', total_experience_years: '6.5',
  expected_salary: '25,000', skills: ['Teak', 'teak', ' Polish '], source: 'walk_in', role_ids: [carpenter],
  consent: true, consent_how: 'Said yes at the gate',
})
assert.equal(created.status, 'created')
const ramesh = created.id
{
  const c = (await db.query(`select * from public.hiring_candidates where id = $1`, [ramesh])).rows[0]
  assert.equal(c.phone_e164, '+919876543210')
  assert.equal(Number(c.total_experience_years), 6.5)
  assert.equal(c.expected_salary, 25000)
  assert.deepEqual(c.skills, ['Teak', 'Polish'])
  assert.ok(c.consent_at)
}
ok('a candidate is saved: phone in one format, numbers read, skills de-duplicated, consent stamped')
assert.equal((await rpc(U.jasvi, 'save_hiring_candidate', s1, null, { full_name: 'Ramesh Kumar', phone: '9876543210' })).id, ramesh)
ok('a retry of the same save returns the first candidate')
const dup = await rpc(U.jasvi, 'save_hiring_candidate', sub(), null, { full_name: 'Somebody Else', phone: '+91 98765-43210' })
assert.deepEqual([dup.status, dup.id, dup.full_name], ['duplicate', ramesh, 'Ramesh Kumar'])
ok('the same number again creates nothing and names who holds it')
await fails(U.jasvi, `select public.save_hiring_candidate($1, null, $2)`, [sub(), { full_name: 'Bad', phone: '12' }], /Phone number does not look right/)
await fails(U.jasvi, `select public.save_hiring_candidate($1, null, $2)`, [sub(), { full_name: 'Bad', email: 'nope' }], /Email does not look right/)
await fails(U.jasvi, `select public.save_hiring_candidate($1, null, $2)`, [sub(), { full_name: ' ' }], /Name is required/)
await fails(U.jasvi, `select public.save_hiring_candidate($1, null, $2)`, [sub(), { full_name: 'Bad', total_experience_years: '70' }], /between 0 and 60/)
await fails(U.jasvi, `select public.save_hiring_candidate($1, null, $2)`, [sub(), { full_name: 'Bad', source: 'tiktok' }], /Source is not on the list/)
ok('bad phone, email, name, experience and source are refused in words')
const nameOnly = (await rpc(U.jasvi, 'save_hiring_candidate', sub(), null, { full_name: 'Priya Resume', source: 'old_resume' })).id
ok('a candidate with only a name (a bulk-uploaded resume) is allowed')

// ── Edit and history ─────────────────────────────────────────────────────
await rpc(U.jasvi, 'save_hiring_candidate', null, ramesh, {
  full_name: 'Ramesh Kumar', phone: '9876543210', city: 'Jodhpur', total_experience_years: '6.5',
  expected_salary: '28000', skills: ['Teak', 'Polish'], source: 'walk_in', role_ids: [carpenter, designer], rating: 4,
})
{
  const ev = (await db.query(`select kind, detail from public.hiring_candidate_events where candidate_id = $1 order by id`, [ramesh])).rows
  assert.deepEqual(ev.map(e => e.kind), ['added', 'edited'])
  assert.deepEqual(ev[1].detail.fields, ['expected_salary', 'rating', 'roles'])
  assert.ok(!JSON.stringify(ev[1].detail).includes('28000'), 'the history names fields, never salaries')
}
{
  const c = (await db.query(`select consent_at from public.hiring_candidates where id = $1`, [ramesh])).rows[0]
  assert.ok(c.consent_at, 'consent left out of an edit stays')
}
ok('an edit is logged by field name (never the value); consent left out of an edit stays')
await fails(U.viewer, `select public.save_hiring_candidate(null, $1, $2)`, [ramesh, { full_name: 'X' }], /HIRING_FORBIDDEN/)
const other = (await rpc(U.jasvi, 'save_hiring_candidate', sub(), null, { full_name: 'Other', phone: '9123456789' })).id
await fails(U.jasvi, `select public.save_hiring_candidate(null, $1, $2)`, [other, { full_name: 'Other', phone: '9876543210' }], /HIRING_DUPLICATE_PHONE/)
ok('a Viewer cannot edit; an edit cannot take another person\'s number')
await assert.rejects(() => db.query(`update public.hiring_candidate_events set kind = 'added'`), /HIRING_HISTORY_IMMUTABLE/)
ok('the history cannot be changed')

// ── List, search, filters, counts ────────────────────────────────────────
{
  const all = await rpc(U.viewer, 'hiring_candidate_list', {})
  assert.equal(all.total, 3)
  assert.equal(all.counts.unsorted, 2)
  const prod = await deptId('Production (factory)')
  assert.equal(all.counts.by_department[prod], 1)
  const q = await rpc(U.viewer, 'hiring_candidate_list', { q: 'carpenter JODHPUR' })
  assert.deepEqual(q.rows.map(r => r.full_name), ['Ramesh Kumar'])
  const byPhone = await rpc(U.viewer, 'hiring_candidate_list', { q: '98765 43210' })
  assert.equal(byPhone.total, 1)
  assert.equal((await rpc(U.viewer, 'hiring_candidate_list', { department_id: prod })).total, 1)
  assert.equal((await rpc(U.viewer, 'hiring_candidate_list', { department_id: 'unsorted' })).total, 2)
  assert.equal((await rpc(U.viewer, 'hiring_candidate_list', { role_id: designer })).total, 1)
  assert.equal((await rpc(U.viewer, 'hiring_candidate_list', { salary_max: 20000 })).total, 2, 'no expected salary is kept')
  assert.equal((await rpc(U.viewer, 'hiring_candidate_list', { rating_min: 4 })).total, 1)
  assert.equal((await rpc(U.viewer, 'hiring_candidate_list', { needs_details: true })).total, 1)
  assert.equal((await rpc(U.viewer, 'hiring_candidate_list', { q: 'carpenter', department_id: 'unsorted' })).counts.all, 1)
  const named = await rpc(U.viewer, 'hiring_candidate_list', { sort: 'name', limit: 2 })
  assert.deepEqual(named.rows.map(r => r.full_name), ['Other', 'Priya Resume'])
  assert.equal(named.total, 3)
  await fails(U.viewer, `select public.hiring_candidate_list($1)`, [{ department_id: 'not-a-uuid' }], /a filter is not valid/)
}
ok('search (any order, any case, phone with spaces), department, Not sorted, role, salary, rating, needs details, sort, paging')

// ── Import ───────────────────────────────────────────────────────────────
{
  const res = await rpc(U.jasvi, 'import_hiring_candidates', 'naukri', 'Naukri December', [
    { row: 2, full_name: 'Anil Sharma', phone: '9000000001', current_job_title: 'Accountant', skills: 'Tally, GST' },
    { row: 3, full_name: 'Ramesh Again', phone: '+919876543210' },
    { row: 4, full_name: 'No Phone' },
    { row: 5, full_name: 'Bad Years', phone: '9000000002', total_experience_years: 'lots' },
  ])
  assert.equal(res.created, 1)
  assert.deepEqual(res.duplicates.map(d => [d.row, d.full_name]), [[3, 'Ramesh Kumar']])
  assert.deepEqual(res.refused.map(r => [r.row, r.why]), [[4, 'no phone number'], [5, 'Total experience must be a number']])
  const anil = (await db.query(`select source, source_detail, skills from public.hiring_candidates where phone_e164 = '+919000000001'`)).rows[0]
  assert.deepEqual(anil, { source: 'naukri', source_detail: 'Naukri December', skills: ['Tally', 'GST'] })
  const again = await rpc(U.jasvi, 'import_hiring_candidates', 'naukri', null, [{ row: 2, full_name: 'Anil Sharma', phone: '9000000001' }])
  assert.equal(again.created, 0)
  await fails(U.viewer, `select public.import_hiring_candidates('naukri', null, $1)`, [[{ full_name: 'A', phone: '9000000009' }]], /HIRING_FORBIDDEN/)
}
ok('import: new rows added, known numbers named, bad rows refused with the row number, a second import adds nothing')

// ── Files ────────────────────────────────────────────────────────────────
{
  const path = `${ramesh}/abc-resume.pdf`
  await as(U.jasvi, `insert into storage.objects (bucket_id, name, owner_id) values ('hiring-files', $1, $2)`, [path, U.jasvi])
  ok('a Contributor uploads into a candidate\'s folder')
  await fails(U.viewer, `insert into storage.objects (bucket_id, name, owner_id) values ('hiring-files', $1, $2)`, [`${ramesh}/x.pdf`, U.viewer], /row-level security/)
  await fails(U.jasvi, `insert into storage.objects (bucket_id, name, owner_id) values ('hiring-files', $1, $2)`, [`${crypto.randomUUID()}/x.pdf`, U.jasvi], /row-level security/)
  await fails(U.jasvi, `insert into storage.objects (bucket_id, name, owner_id) values ('hiring-files', $1, $2)`, [`${ramesh}/a/b.pdf`, U.jasvi], /row-level security/)
  ok('no upload by a Viewer, into a folder that is no candidate, or deeper than one level')
  const file = { path, file_name: 'Ramesh resume.pdf', mime_type: 'application/pdf', size_bytes: 120000, kind: 'resume' }
  assert.equal((await rpc(U.jasvi, 'add_hiring_files', ramesh, [file])).added, 1)
  assert.equal((await rpc(U.jasvi, 'add_hiring_files', ramesh, [file])).added, 0)
  ok('a file is recorded once, and a retry records nothing new')
  await fails(U.jasvi, `select public.add_hiring_files($1, $2)`, [ramesh, [{ ...file, path: `${ramesh}/never-uploaded.pdf` }]], /did not finish uploading/)
  await fails(U.jasvi, `select public.add_hiring_files($1, $2)`, [ramesh, [{ ...file, path: `${other}/abc.pdf` }]], /not in this candidate's folder/)
  await fails(U.viewer, `select public.add_hiring_files($1, $2)`, [ramesh, [file]], /HIRING_FORBIDDEN/)
  ok('a file that never uploaded, or sits in another person\'s folder, or comes from a Viewer, is refused')
  assert.equal((await as(U.viewer, `select count(*)::int n from storage.objects where bucket_id = 'hiring-files'`)).rows[0].n, 1)
  assert.equal((await as(U.nobody, `select count(*)::int n from storage.objects where bucket_id = 'hiring-files'`)).rows[0].n, 0)
  ok('a Viewer can open the resume; somebody without access cannot')
  const detail = await rpc(U.viewer, 'get_hiring_candidate', ramesh)
  assert.equal(detail.files.length, 1)
  assert.deepEqual(detail.roles.map(r => r.name).sort(), ['Carpenter', 'Furniture designer'])
  assert.equal(detail.candidate.phone, '+919876543210')
  assert.ok(!('submission_id' in detail.candidate))
  assert.deepEqual(detail.events.map(e => e.kind), ['files_added', 'edited', 'added'])
  assert.equal(detail.events[0].actor_name, 'Jasvi')
  ok('the candidate page: fields, roles with departments, files, history newest first with names')
  await as(U.jasvi, `delete from storage.objects where name = $1`, [path])
  assert.equal((await db.query(`select count(*)::int n from storage.objects where name = $1`, [path])).rows[0].n, 1, 'a recorded file cannot be deleted from storage')
  const removed = await rpc(U.jasvi, 'remove_hiring_file', detail.files[0].id)
  assert.equal(removed.path, path)
  await as(U.jasvi, `delete from storage.objects where name = $1`, [path])
  assert.equal((await db.query(`select count(*)::int n from storage.objects where name = $1`, [path])).rows[0].n, 0)
  const ev = (await db.query(`select detail from public.hiring_candidate_events where candidate_id = $1 and kind = 'file_removed'`, [ramesh])).rows
  assert.equal(ev[0].detail.file, 'Ramesh resume.pdf')
  await fails(U.viewer, `select public.remove_hiring_file($1)`, [crypto.randomUUID()], /HIRING_FORBIDDEN/)
  ok('removing a file: logged with its name, then its stored copy may be deleted; a Viewer cannot remove')
}

// ── Settings ─────────────────────────────────────────────────────────────
{
  await fails(U.jasvi, `select public.save_hiring_department(null, 'Security', true)`, [], /HIRING_FORBIDDEN/)
  const dep = await rpc(U.manager, 'save_hiring_department', null, 'Security', true)
  assert.equal(dep.sort_order, 110)
  await fails(U.manager, `select public.save_hiring_department(null, ' security ', true)`, [], /already a department/)
  const guard = await rpc(U.manager, 'save_hiring_role', null, dep.id, 'Guard', true)
  await fails(U.manager, `select public.save_hiring_role(null, $1, 'GUARD', true)`, [dep.id], /already has a role/)
  ok('a Manager adds a department and a role; repeats (any case) are refused; a Contributor cannot')
  await rpc(U.jasvi, 'save_hiring_candidate', null, other, { full_name: 'Other', phone: '9123456789', role_ids: [guard.id] })
  await rpc(U.manager, 'save_hiring_role', guard.id, null, 'Guard', false)
  await rpc(U.jasvi, 'save_hiring_candidate', null, other, { full_name: 'Other', phone: '9123456789', role_ids: [guard.id] })
  await fails(U.jasvi, `select public.save_hiring_candidate(null, $1, $2)`, [nameOnly, { full_name: 'Priya Resume', role_ids: [guard.id] }], /a role is not on the list/)
  ok('a switched-off role stays on the person who has it, but cannot be newly chosen')
}

// ── Piece 2: stages (20271035000000) ─────────────────────────────────────
await db.exec(mig('20271035000000_hiring_stages.sql'))
ok('the stages migration applies and its self-check passes')
await assert.rejects(() => db.exec(mig('20271035000000_hiring_stages.sql')), /ALREADY APPLIED/)
ok('a second apply of the stages migration stops at the guard')
{
  const ramesh = (await db.query(`select id from public.hiring_candidates where full_name = 'Ramesh Kumar'`)).rows[0].id
  const priya = (await db.query(`select id from public.hiring_candidates where full_name = 'Priya Resume'`)).rows[0].id
  const start = await rpc(U.viewer, 'hiring_candidate_list', {})
  assert.deepEqual(start.counts.by_stage, { new: start.total })
  assert.equal(start.rows[0].stage, 'new')
  ok('everybody already in the bank starts at New')

  const move = (uid, id, stage, reason = null, note = null) =>
    rpc(uid, 'set_hiring_stage', id, stage, reason, note)
  await fails(U.viewer, `select public.set_hiring_stage($1, 'shortlisted')`, [ramesh], /HIRING_FORBIDDEN/)
  await fails(U.jasvi, `update public.hiring_candidates set stage = 'joined' where id = $1`, [ramesh], /permission denied/)
  ok('a Viewer cannot move anybody, and nobody can set a stage directly')

  assert.deepEqual(await move(U.jasvi, ramesh, 'shortlisted'), { status: 'moved', stage: 'shortlisted', stage_reason: null })
  assert.equal((await move(U.jasvi, ramesh, 'shortlisted')).status, 'unchanged')
  const ev = (await rpc(U.viewer, 'get_hiring_candidate', ramesh)).events.filter(e => e.kind === 'stage')
  assert.equal(ev.length, 1, 'a repeat writes no second history line')
  assert.deepEqual(ev[0].detail, { from: 'new', to: 'shortlisted', reason: null, note: null })
  assert.equal(ev[0].actor_name, 'Jasvi')
  ok('a Contributor shortlists: one history line with from and to; a repeat changes nothing')

  await fails(U.jasvi, `select public.set_hiring_stage($1, 'not_suitable')`, [priya], /choose why/)
  await fails(U.jasvi, `select public.set_hiring_stage($1, 'not_suitable', 'too_cheap')`, [priya], /not a reason/)
  await fails(U.jasvi, `select public.set_hiring_stage($1, 'not_suitable', 'other', '  ')`, [priya], /few words/)
  await fails(U.jasvi, `select public.set_hiring_stage($1, 'hired')`, [priya], /not a stage/)
  await fails(U.jasvi, `select public.set_hiring_stage($1, 'talent_pool', null, $2)`, [priya, 'x'.repeat(301)], /300/)
  await fails(U.jasvi, `select public.set_hiring_stage($1, 'new')`, [crypto.randomUUID()], /HIRING_NOT_FOUND/)
  ok('Not suitable needs a reason from the list ("other" needs words); unknown stages, long notes, unknown people refused')

  await move(U.jasvi, priya, 'not_suitable', 'salary_too_high', 'Asks Rs 60,000')
  let c = (await rpc(U.viewer, 'get_hiring_candidate', priya)).candidate
  assert.equal(c.stage_reason, 'salary_too_high')
  assert.equal(c.stage_note, 'Asks Rs 60,000')
  assert.equal((await rpc(U.viewer, 'hiring_candidate_list', { q: '60,000' })).total, 1, 'the search reads the stage note')
  await move(U.jasvi, priya, 'talent_pool', 'salary_too_high')
  c = (await rpc(U.viewer, 'get_hiring_candidate', priya)).candidate
  assert.equal(c.stage, 'talent_pool')
  assert.equal(c.stage_reason, null, 'a reason only stays with Not suitable')
  assert.equal(c.stage_changed_by, U.jasvi)
  assert.equal(c.stage_note, null, 'a move writes its own note (the history keeps the old one)')
  ok('Not suitable keeps its reason and note; the note is searchable; moving on to the pool clears both')

  const shortlisted = await rpc(U.viewer, 'hiring_candidate_list', { stage: 'shortlisted' })
  assert.deepEqual(shortlisted.rows.map(r => r.full_name), ['Ramesh Kumar'])
  assert.deepEqual(shortlisted.counts.by_stage, { new: start.total - 2, shortlisted: 1, talent_pool: 1 }, 'stage counts ignore the stage filter')
  assert.equal(shortlisted.counts.stages_all, start.total)
  assert.equal(shortlisted.counts.all, 1, 'department counts follow the stage filter')
  const prod = await deptId('Production (factory)')
  const inProd = await rpc(U.viewer, 'hiring_candidate_list', { department_id: prod })
  assert.deepEqual(inProd.counts.by_stage, { shortlisted: 1 }, 'stage counts follow the department')
  await fails(U.viewer, `select public.hiring_candidate_list($1)`, [{ stage: 'hired' }], /a filter is not valid/)
  ok('the stage filter, and counts per stage and per department that each ignore only their own filter')

  // Two people whose last activity is 25 months old (written as the database owner): one still in the line, one joined.
  await db.query(`insert into public.hiring_candidates (full_name, created_by, created_at) values ('Old Applicant', $1, now() - interval '25 months')`, [U.jasvi])
  await db.query(`insert into public.hiring_candidates (full_name, created_by, created_at, stage) values ('Old Joiner', $1, now() - interval '25 months', 'joined')`, [U.jasvi])
  const idle = await rpc(U.viewer, 'hiring_candidate_list', { stage: 'idle' })
  assert.deepEqual(idle.rows.map(r => r.full_name), ['Old Applicant'])
  assert.equal(idle.counts.idle, 1)
  const old = idle.rows[0]
  await move(U.jasvi, old.id, 'talent_pool')
  assert.equal((await rpc(U.viewer, 'hiring_candidate_list', { stage: 'idle' })).total, 0, 'any new history line makes a person active again')
  ok('No activity for 24 months: lists people not joined with no history line for 24 months; a move makes them active')
}

// ── Piece 3: openings (20271036000000) ──────────────────────────────────
await db.exec(mig('20271036000000_hiring_openings.sql'))
ok('the openings migration applies and its self-check passes')
await assert.rejects(() => db.exec(mig('20271036000000_hiring_openings.sql')), /ALREADY APPLIED/)
ok('a second apply of the openings migration stops at the guard')
{
  const carp = await roleId('Carpenter')
  const ramesh = (await db.query(`select id from public.hiring_candidates where full_name = 'Ramesh Kumar'`)).rows[0].id
  const priya = (await db.query(`select id from public.hiring_candidates where full_name = 'Priya Resume'`)).rows[0].id
  const draft = { role_id: carp, seats: '2', urgent: true, salary_min: '18,000', salary_max: 25000,
    must_haves: ['Modular kitchens', ' 2 years ', 'Modular kitchens', ''], target_date: '2027-01-31', notes: 'For the new line' }

  await fails(U.jasvi, `select public.save_hiring_opening(null, $1)`, [draft], /HIRING_FORBIDDEN/)
  const op = await rpc(U.manager, 'save_hiring_opening', null, draft)
  assert.equal(op.status, 'open')
  let row = (await db.query(`select * from public.hiring_openings where id = $1`, [op.id])).rows[0]
  assert.deepEqual(row.must_haves, ['Modular kitchens', '2 years'])
  assert.equal(row.salary_min, 18000)
  assert.equal(row.seats, 2)
  assert.equal(row.urgent, true)
  ok('a Manager opens a vacancy (salary read, must-haves trimmed and de-duplicated); a Contributor cannot')

  await fails(U.manager, `select public.save_hiring_opening(null, $1)`, [{ seats: 1 }], /choose the role/)
  await fails(U.manager, `select public.save_hiring_opening(null, $1)`, [{ ...draft, salary_min: 30000 }], /lowest salary is above/)
  await fails(U.manager, `select public.save_hiring_opening(null, $1)`, [{ ...draft, must_haves: ['a', 'b', 'c', 'd', 'e', 'f'] }], /five must-haves/)
  await fails(U.manager, `select public.save_hiring_opening(null, $1)`, [{ ...draft, seats: 0 }], /Seats must be between/)
  await fails(U.manager, `select public.save_hiring_opening(null, $1)`, [{ ...draft, status: 'filled' }], /not an opening status/)
  await fails(U.manager, `select public.save_hiring_opening(null, $1)`, [{ ...draft, target_date: 'soon' }], /not valid/)
  await fails(U.jasvi, `insert into public.hiring_openings (role_id, created_by) values ($1, $2)`, [carp, U.jasvi], /permission denied/)
  ok('an opening needs a role; bad salary range, six must-haves, zero seats, unknown status and dates are refused; no direct writes')

  await fails(U.viewer, `select public.set_hiring_candidate_opening($1, $2, true)`, [ramesh, op.id], /HIRING_FORBIDDEN/)
  assert.equal((await rpc(U.jasvi, 'set_hiring_candidate_opening', ramesh, op.id, true)).status, 'added')
  assert.equal((await rpc(U.jasvi, 'set_hiring_candidate_opening', ramesh, op.id, true)).status, 'unchanged')
  const onOpening = await rpc(U.viewer, 'hiring_candidate_list', { opening_id: op.id })
  assert.deepEqual(onOpening.rows.map(r => r.full_name), ['Ramesh Kumar'])
  assert.deepEqual(onOpening.counts.by_stage, { shortlisted: 1 })
  const pool = await rpc(U.viewer, 'hiring_candidate_list', { role_id: carp, not_opening_id: op.id, stage: 'not_joined' })
  assert.equal(pool.rows.some(r => r.full_name === 'Ramesh Kumar'), false, 'the pool leaves out who is already on it')
  const ev = (await rpc(U.viewer, 'get_hiring_candidate', ramesh)).events.filter(e => e.kind === 'opening_added')
  assert.equal(ev.length, 1)
  ok('a Contributor puts a candidate forward (once); the opening lists them by stage; the pool leaves them out')

  await rpc(U.manager, 'save_hiring_opening', op.id, { ...draft, status: 'closed' })
  row = (await db.query(`select status, closed_at from public.hiring_openings where id = $1`, [op.id])).rows[0]
  assert.equal(row.status, 'closed')
  assert.ok(row.closed_at)
  await fails(U.jasvi, `select public.set_hiring_candidate_opening($1, $2, true)`, [priya, op.id], /this opening is closed/)
  assert.equal((await rpc(U.jasvi, 'set_hiring_candidate_opening', ramesh, op.id, false)).status, 'removed')
  assert.equal((await rpc(U.jasvi, 'set_hiring_candidate_opening', ramesh, op.id, false)).status, 'unchanged')
  await rpc(U.manager, 'save_hiring_opening', op.id, { ...draft, status: 'open' })
  assert.equal((await db.query(`select closed_at from public.hiring_openings where id = $1`, [op.id])).rows[0].closed_at, null)
  ok('a closed opening takes nobody new but people can come off it; reopening clears the closed time')

  await fails(U.viewer, `select public.save_hiring_screening($1, $2)`, [priya, {}], /HIRING_FORBIDDEN/)
  await fails(U.jasvi, `select public.save_hiring_screening($1, $2)`, [priya, { will_relocate: 'perhaps' }], /yes, no or maybe/)
  const answers = { expected_salary: '22,000', notice_period: '15 days', furniture_experience_years: '3', will_relocate: 'yes', leaving_reason: 'Factory closing' }
  assert.equal((await rpc(U.jasvi, 'save_hiring_screening', priya, answers)).status, 'saved')
  assert.equal((await rpc(U.jasvi, 'save_hiring_screening', priya, answers)).status, 'unchanged')
  const c = (await rpc(U.viewer, 'get_hiring_candidate', priya))
  assert.equal(c.candidate.expected_salary, 22000)
  assert.equal(c.candidate.will_relocate, 'yes')
  assert.equal(c.candidate.leaving_reason, 'Factory closing')
  const sc = c.events.filter(e => e.kind === 'screened')
  assert.equal(sc.length, 1)
  assert.ok(!JSON.stringify(sc[0].detail).includes('22000'), 'the history names fields, never the salary')
  ok('the screening call saves its five answers once, logs field names only, and a Viewer cannot')

  await rpc(U.jasvi, 'save_hiring_candidate', null, priya, { full_name: 'Priya Resume', source: 'old_resume' })
  const after = (await rpc(U.viewer, 'get_hiring_candidate', priya)).candidate
  assert.equal(after.will_relocate, 'yes', 'the edit form does not clear the screening answers it does not show')
  assert.equal(after.leaving_reason, 'Factory closing')
  ok('saving the edit form keeps the relocation and leaving answers')
}

// ── Piece 4a: interviews, scorecards, private remarks (20271037000000) ────────────────────
await db.exec(mig('20271037000000_hiring_interviews.sql'))
ok('the interviews migration applies and its self-check passes')
await assert.rejects(() => db.exec(mig('20271037000000_hiring_interviews.sql')), /ALREADY APPLIED/)
ok('a second apply of the interviews migration stops at the guard')
{
  const ramesh = (await db.query(`select id from public.hiring_candidates where full_name = 'Ramesh Kumar'`)).rows[0].id
  const priya = (await db.query(`select id from public.hiring_candidates where full_name = 'Priya Resume'`)).rows[0].id
  const when = '2027-01-05T11:00:00+05:30'
  const booking = { candidate_id: ramesh, round: 'trade_test', scheduled_at: when, place: 'factory', place_detail: 'Gate 2', panel: [U.head, U.manager] }

  const people = await rpc(U.jasvi, 'hiring_people')
  assert.ok(people.some(x => x.full_name === 'Head'))
  await fails(U.viewer, `select public.hiring_people()`, [], /HIRING_FORBIDDEN/)
  await fails(U.viewer, `select public.save_hiring_interview(null, $1)`, [booking], /HIRING_FORBIDDEN/)
  await fails(U.jasvi, `select public.save_hiring_interview(null, $1)`, [{ ...booking, panel: [] }], /one to five interviewers/)
  await fails(U.jasvi, `select public.save_hiring_interview(null, $1)`, [{ ...booking, round: 'chat' }], /choose the round/)
  await fails(U.jasvi, `select public.save_hiring_interview(null, $1)`, [{ ...booking, scheduled_at: 'next week maybe' }], /not valid/)
  await db.query(`update public.users set is_active = false where id = $1`, [U.nobody])
  await fails(U.jasvi, `select public.save_hiring_interview(null, $1)`, [{ ...booking, panel: [U.nobody] }], /not active staff/)
  await db.query(`update public.users set is_active = true where id = $1`, [U.nobody])
  ok('booking needs Contributor, a round, a valid time and one to five active interviewers; staff list for Contributors only')

  const iv = await rpc(U.jasvi, 'save_hiring_interview', null, booking)
  let cand = (await rpc(U.viewer, 'get_hiring_candidate', ramesh))
  assert.equal(cand.candidate.stage, 'interview', 'booking moves a shortlisted person to Interview')
  assert.ok(cand.events.some(e => e.kind === 'interview' && e.detail.action === 'booked'))
  ok('a Contributor books a round; the person moves to Interview and the history says so')

  const mine = await rpc(U.head, 'my_hiring_interviews')
  assert.deepEqual(mine.map(x => [x.candidate_name, x.submitted]), [['Ramesh Kumar', false]])
  let seen = await rpc(U.head, 'get_hiring_interview', iv.id)
  assert.equal(seen.candidate.full_name, 'Ramesh Kumar')
  assert.equal(seen.can_manage, false)
  assert.equal(seen.on_panel, true)
  await fails(U.head, `select public.hiring_candidate_list('{}'::jsonb)`, [], /HIRING_FORBIDDEN/)
  await fails(U.head, `select public.get_hiring_candidate($1)`, [ramesh], /HIRING_FORBIDDEN/)
  await fails(U.nobody, `select public.get_hiring_interview($1)`, [iv.id], /not yours to open/)
  assert.deepEqual(await rpc(U.nobody, 'my_hiring_interviews'), [])
  const file = `${ramesh}/round-resume.pdf`
  await db.query(`insert into public.hiring_candidate_files (candidate_id, path, file_name, mime_type, size_bytes, uploaded_by) values ($1, $2, 'r.pdf', 'application/pdf', 10, $3)`, [ramesh, file, U.jasvi])
  assert.equal(await rpc(U.head, 'hiring_file_can_read', file), true)
  assert.equal(await rpc(U.nobody, 'hiring_file_can_read', file), false)
  assert.equal(await rpc(U.head, 'hiring_file_can_read', `${priya}/x.pdf`), false, 'only the candidate of their own round')
  ok('an interviewer with no Hiring access sees their round, its candidate and resume, and nothing else in the bank')

  const card = { skill: 4, experience: '3', communication: 4, attitude: 5, stability: 3, salary_fit: 'within', decision: 'yes', remarks: 'Clean joints' }
  await fails(U.nobody, `select public.save_hiring_scorecard($1, $2)`, [iv.id, card], /only an interviewer on this round/)
  await fails(U.jasvi, `select public.save_hiring_scorecard($1, $2)`, [iv.id, card], /only an interviewer on this round/)
  await fails(U.head, `select public.save_hiring_scorecard($1, $2)`, [iv.id, { ...card, skill: 6 }], /from 1 to 5/)
  await fails(U.head, `select public.save_hiring_scorecard($1, $2)`, [iv.id, { ...card, decision: 'hire' }], /choose a decision/)
  assert.equal((await rpc(U.head, 'save_hiring_scorecard', iv.id, card)).status, 'submitted')
  assert.equal((await rpc(U.head, 'save_hiring_scorecard', iv.id, { ...card, skill: 5 })).status, 'updated')
  ok('only a panel member fills a card; every point 1-5, a salary fit and a decision; a second save corrects it')

  seen = await rpc(U.manager, 'get_hiring_interview', iv.id)
  assert.deepEqual(seen.cards, [], 'a panel member who has not submitted sees no other card')
  assert.deepEqual(seen.panel.map(p => [p.full_name, p.submitted]), [['Head', true], ['Manager', false]])
  assert.equal((await rpc(U.head, 'get_hiring_interview', iv.id)).cards.length, 1)
  const all = await rpc(U.viewer, 'hiring_candidate_interviews', ramesh)
  assert.equal(all.interviews[0].cards[0].skill, 5, 'a Viewer not on the panel sees the cards')
  await rpc(U.manager, 'save_hiring_scorecard', iv.id, { ...card, decision: 'maybe' })
  assert.equal((await rpc(U.manager, 'get_hiring_interview', iv.id)).cards.length, 2, 'after submitting, the others show')
  cand = await rpc(U.viewer, 'get_hiring_candidate', ramesh)
  const cardEvents = cand.events.filter(e => e.kind === 'interview' && e.detail.action === 'scorecard')
  assert.equal(cardEvents.length, 2, 'one history line per card, not per correction')
  assert.ok(!JSON.stringify(cardEvents).includes('Clean joints'), 'the history never carries the scores or remarks')
  await fails(U.viewer, `select count(*) from public.hiring_scorecards`, [], /permission denied/)
  await fails(U.viewer, `select count(*) from public.hiring_interviews`, [], /permission denied/)
  ok('blind cards: hidden from a panel member until they submit; the history says a card came in, never what it says; tables closed')

  await rpc(U.jasvi, 'save_hiring_interview', iv.id, { ...booking, scheduled_at: '2027-01-06T11:00:00+05:30', panel: [U.head] })
  assert.deepEqual((await rpc(U.manager, 'my_hiring_interviews')), [], 'taken off the panel, the round leaves their list')
  cand = await rpc(U.viewer, 'get_hiring_candidate', ramesh)
  assert.ok(cand.events.some(e => e.kind === 'interview' && e.detail.action === 'moved'))
  assert.equal((await rpc(U.jasvi, 'set_hiring_interview_status', iv.id, 'done')).status, 'saved')
  assert.equal((await rpc(U.jasvi, 'set_hiring_interview_status', iv.id, 'done')).status, 'unchanged')
  await fails(U.jasvi, `select public.set_hiring_interview_status($1, 'gone')`, [iv.id], /not an interview result/)
  await rpc(U.jasvi, 'set_hiring_interview_status', iv.id, 'cancelled')
  await fails(U.head, `select public.get_hiring_interview($1)`, [iv.id], /not yours to open/)
  assert.equal(await rpc(U.head, 'hiring_file_can_read', file), false)
  await fails(U.head, `select public.save_hiring_scorecard($1, $2)`, [iv.id, card], /was cancelled/)
  ok('moving a round logs "moved" and replaces the panel; came / cancelled; a cancelled round closes to its interviewer')

  await fails(U.head, `select public.save_hiring_private_note($1, 'x')`, [ramesh], /HIRING_FORBIDDEN/)
  assert.equal((await rpc(U.jasvi, 'save_hiring_private_note', ramesh, ' Strong hands, slow talker ')).status, 'saved')
  assert.equal((await rpc(U.jasvi, 'hiring_candidate_interviews', ramesh)).my_note.body, 'Strong hands, slow talker')
  assert.equal((await rpc(U.viewer, 'hiring_candidate_interviews', ramesh)).my_note, null, 'nobody else reads it')
  assert.ok(!JSON.stringify((await rpc(U.admin, 'get_hiring_candidate', ramesh)).events).includes('slow talker'))
  assert.equal((await rpc(U.jasvi, 'save_hiring_private_note', ramesh, '  ')).status, 'removed')
  ok('a private remark is read by its author alone, never in the history; empty removes it')

  await db.query(`insert into public.hiring_interviews (candidate_id, round, scheduled_at, place, created_by) values ($1, 'first_meeting', now() - interval '2 days', 'office', $2)`, [priya, U.jasvi])
  await db.query(`insert into public.hiring_interview_panel select id, $1 from public.hiring_interviews where candidate_id = $2`, [U.head, priya])
  const overdue = await rpc(U.viewer, 'hiring_overdue_scorecards')
  assert.deepEqual(overdue.map(o => [o.candidate_name, o.missing]), [['Priya Resume', ['Head']]])
  await fails(U.head, `select public.hiring_overdue_scorecards()`, [], /HIRING_FORBIDDEN/)
  ok('a card missing 24 hours after a round shows as overdue with who owes it (cancelled rounds left out)')
}

// ── Piece 4b: the offer (20271038000000) ──────────────────────────────────────
await db.exec(mig('20271038000000_hiring_offers.sql'))
ok('the offers migration applies and its self-check passes')
await assert.rejects(() => db.exec(mig('20271038000000_hiring_offers.sql')), /ALREADY APPLIED/)
ok('a second apply of the offers migration stops at the guard')
{
  const priya = (await db.query(`select id from public.hiring_candidates where full_name = 'Priya Resume'`)).rows[0].id
  await db.query(`update public.hiring_candidates set stage = 'interview' where id = $1`, [priya])
  const offer = { salary: '24,000', joining_date: '2027-02-01', status: 'offered' }

  await fails(U.viewer, `select public.save_hiring_offer($1, $2)`, [priya, offer], /HIRING_FORBIDDEN/)
  await fails(U.jasvi, `select public.save_hiring_offer($1, $2)`, [priya, { ...offer, status: 'maybe' }], /offered, accepted or declined/)
  await fails(U.jasvi, `select public.save_hiring_offer($1, $2)`, [priya, { ...offer, joining_date: 'next month' }], /joining date is not valid/)
  await fails(U.jasvi, `select public.save_hiring_offer($1, $2)`, [priya, { ...offer, status: 'declined' }], /Why they declined/)
  ok('an offer needs Contributor, a known status, a real date, and a reason to decline')

  assert.equal((await rpc(U.jasvi, 'save_hiring_offer', priya, offer)).status, 'saved')
  assert.equal((await rpc(U.jasvi, 'save_hiring_offer', priya, offer)).status, 'unchanged')
  let d = await rpc(U.viewer, 'get_hiring_candidate', priya)
  assert.equal(d.candidate.offer_salary, 24000)
  assert.equal(d.candidate.offer_joining_date, '2027-02-01')
  assert.equal(d.candidate.stage, 'offer', 'making an offer moves an interviewed person to Offer')
  assert.ok(d.candidate.offer_changed_at)
  const offerEvents = d.events.filter(e => e.kind === 'offer')
  assert.equal(offerEvents.length, 1)
  assert.ok(!JSON.stringify(offerEvents).includes('24000'), 'the history never carries the salary')
  ok('an offer saves once, moves the person to Offer, and logs what changed without the salary')

  await rpc(U.jasvi, 'save_hiring_offer', priya, { ...offer, status: 'declined', reason: ' Took another job ' })
  d = await rpc(U.viewer, 'get_hiring_candidate', priya)
  assert.equal(d.candidate.offer_status, 'declined')
  assert.equal(d.candidate.offer_reason, 'Took another job')
  assert.equal(d.candidate.stage, 'offer', 'a decline moves nobody')
  await rpc(U.jasvi, 'save_hiring_offer', priya, { ...offer, status: 'accepted', reason: 'ignored' })
  d = await rpc(U.viewer, 'get_hiring_candidate', priya)
  assert.equal(d.candidate.offer_reason, null, 'a reason only stays with a decline')
  await rpc(U.jasvi, 'save_hiring_candidate', null, priya, { full_name: 'Priya Resume', source: 'old_resume' })
  assert.equal((await rpc(U.viewer, 'get_hiring_candidate', priya)).candidate.offer_status, 'accepted', 'the edit form keeps the offer')
  await fails(U.jasvi, `update public.hiring_candidates set offer_status = 'accepted' where id = $1`, [priya], /permission denied/)
  ok('declined keeps its reason, accepted clears it, nobody moves; the edit form keeps the offer; no direct writes')
}

// ── Piece 5: the AI resume reader (20271041000000) ─────────────────────────
await db.exec(mig('20271041000000_hiring_ai_reader.sql'))
ok('the AI reader migration applies and its self-check passes')
await assert.rejects(() => db.exec(mig('20271041000000_hiring_ai_reader.sql')), /ALREADY APPLIED/)
ok('a second apply of the AI reader migration stops at the guard')
{
  const priya = (await db.query(`select id from public.hiring_candidates where full_name = 'Priya Resume'`)).rows[0].id
  await db.query(`update public.hiring_candidates set city = 'Jodhpur', skills = '{}', summary = null, email = null where id = $1`, [priya])
  await db.query(`delete from public.hiring_candidate_roles where candidate_id = $1`, [priya])
  const op = (await db.query(`select id, must_haves from public.hiring_openings where cardinality(must_haves) = 2 limit 1`)).rows[0]
  await rpc(U.jasvi, 'set_hiring_candidate_opening', priya, op.id, true)
  const read = {
    full_name: 'Priya Sharma', phone: '+91 98765 43210', email: 'Priya@Example.com', city: 'Delhi',
    current_company: 'Woodcraft Pvt Ltd', total_experience_years: '4.25', languages: 'Hindi, English',
    skills: ['AutoCAD', 'autocad ', 'Modular kitchens', ''], summary: 'Designer of modular kitchens for four years.',
    role_id: designer,
    fits: [{ opening_id: op.id, must_haves: op.must_haves, missing: ['1', '7', 'x'] },
           { opening_id: op.id, must_haves: ['Something else'], missing: [] }],
  }

  await fails(U.viewer, `select public.save_hiring_ai_reading($1, $2)`, [priya, read], /HIRING_FORBIDDEN/)
  ok('saving an AI reading needs Contributor')

  const r = await rpc(U.jasvi, 'save_hiring_ai_reading', priya, read)
  const d = await rpc(U.viewer, 'get_hiring_candidate', priya)
  const c = d.candidate
  assert.equal(c.full_name, 'Priya Sharma', 'the file-name guess is replaced while there is no phone')
  assert.equal(c.phone, null, "Ramesh's number is not copied onto a second person")
  assert.equal(r.phone_taken_by, (await db.query(`select candidate_no from public.hiring_candidates where id = $1`, [ramesh])).rows[0].candidate_no)
  assert.equal(c.email, 'priya@example.com')
  assert.equal(c.city, 'Jodhpur', 'a box a person filled is never replaced')
  assert.equal(Number(c.total_experience_years), 4.3)
  assert.deepEqual(c.skills, ['AutoCAD', 'Modular kitchens'])
  assert.ok(c.ai_read_at)
  const roles = (await db.query(`select role_id from public.hiring_candidate_roles where candidate_id = $1`, [priya])).rows.map(x => x.role_id)
  assert.deepEqual(roles, [designer], 'a role is added when the person has none')
  assert.ok(!r.filled.includes('city') && r.filled.includes('full_name') && r.filled.includes('role'))
  const ev = d.events.filter(e => e.kind === 'ai_read')
  assert.equal(ev.length, 1)
  ok('a reading fills only empty boxes, replaces a file-name guess, skips a number already in the bank, adds a missing role, and logs it')

  const fit = (await db.query(`select fit_for, fit_missing from public.hiring_candidate_openings where candidate_id = $1 and opening_id = $2`, [priya, op.id])).rows[0]
  assert.deepEqual(fit.fit_for, op.must_haves)
  assert.deepEqual(fit.fit_missing, [op.must_haves[1]], 'only valid indexes count')
  assert.equal(r.fits, 1, 'a check made against an older list of must-haves is not kept')
  ok('the must-have check keeps what is missing, only against the current list')

  const again = await rpc(U.jasvi, 'save_hiring_ai_reading', priya, { ...read, full_name: 'Someone Else', city: 'Pune', role_id: carpenter, fits: [] })
  assert.equal(again.filled.length, 0)
  assert.equal((await rpc(U.viewer, 'get_hiring_candidate', priya)).candidate.full_name, 'Priya Sharma')
  assert.equal((await db.query(`select count(*)::int n from public.hiring_candidate_roles where candidate_id = $1`, [priya])).rows[0].n, 1)
  assert.equal((await rpc(U.viewer, 'get_hiring_candidate', priya)).events.filter(e => e.kind === 'ai_read').length, 1, 'nothing filled, nothing logged')
  await fails(U.jasvi, `update public.hiring_candidate_openings set fit_missing = '{}' where candidate_id = $1`, [priya], /permission denied/)
  ok('a second reading changes nothing already filled, logs nothing, and the browser cannot write a fit')
}

// ── Strengths and weaknesses (20271050000000) ─────────────────────────────
await db.exec(mig('20271050000000_hiring_assessment.sql'))
await assert.rejects(() => db.exec(mig('20271050000000_hiring_assessment.sql')), /ALREADY APPLIED/)
{
  const id = (await db.query(`select id from public.hiring_candidates order by created_at limit 1`)).rows[0].id
  const get = async () => (await rpc(U.viewer, 'get_hiring_candidate', id))
  assert.equal((await rpc(U.jasvi, 'save_hiring_assessment', id, { strengths: ' Zebrawood veneer ', weaknesses: 'Quokka speed' })).status, 'saved')
  assert.equal((await rpc(U.jasvi, 'save_hiring_assessment', id, { strengths: 'Zebrawood veneer', weaknesses: 'Quokka speed' })).status, 'unchanged')
  const d = await get()
  assert.equal(d.candidate.strengths, 'Zebrawood veneer')
  assert.ok(!JSON.stringify(d.events).includes('Zebrawood'), 'the history never carries the words')
  for (const q of ['zebrawood', 'quokka']) assert.equal((await rpc(U.viewer, 'hiring_candidate_list', { q })).total, 1, q)
  await assert.rejects(() => rpc(U.viewer, 'save_hiring_assessment', id, { strengths: 'x', weaknesses: '' }))
  await assert.rejects(() => rpc(U.jasvi, 'save_hiring_assessment', id, { strengths: 'x'.repeat(1001), weaknesses: '' }))
  ok('strengths and weaknesses: saved by a Contributor, found by search, kept out of the history')
}

// ── Reject reasons (20271081000000) ───────────────────────────────────────
{
  const [a, b] = (await db.query(`select id from public.hiring_candidates order by created_at limit 2`)).rows.map(r => r.id)
  await rpc(U.jasvi, 'set_hiring_stage', a, 'not_suitable', 'other', ' Age Limit ')
  await rpc(U.jasvi, 'set_hiring_stage', b, 'not_suitable', 'other', 'Looking for a remote job')
  await db.exec(mig('20271081000000_hiring_reject_reasons.sql'))
  await assert.rejects(() => db.exec(mig('20271081000000_hiring_reject_reasons.sql')), /ALREADY APPLIED/)
  const row = async id => (await rpc(U.viewer, 'hiring_candidate_list', {})).rows.find(r => r.id === id)
  assert.deepEqual([(await row(a)).stage_reason, (await row(a)).stage_note], ['age_limit', 'Age Limit'])
  assert.deepEqual([(await row(b)).stage_reason, (await row(b)).stage_note], ['other', 'Looking for a remote job'])
  assert.equal((await rpc(U.jasvi, 'set_hiring_stage', b, 'not_suitable', 'over_experienced')).stage_reason, 'over_experienced')
  ok('new reasons are accepted, old Other notes are re-filed, and the list carries the note')
}

// ── Grants ───────────────────────────────────────────────────────────────
{
  const r = await db.query(`select p.oid::regprocedure::text fn from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                             where n.nspname = 'public' and (p.proname like 'hiring%' or p.proname in
                               ('save_hiring_candidate','add_hiring_files','remove_hiring_file','import_hiring_candidates',
                                'save_hiring_department','save_hiring_role','get_hiring_candidate','set_hiring_stage','save_hiring_opening','set_hiring_candidate_opening','save_hiring_screening',
                                'save_hiring_interview','set_hiring_interview_status','save_hiring_scorecard','save_hiring_private_note',
                                'my_hiring_interviews','get_hiring_interview','save_hiring_offer','save_hiring_ai_reading','save_hiring_assessment'))`)
  for (const { fn } of r.rows) assert.equal((await db.query(`select has_function_privilege('anon', $1::regprocedure, 'EXECUTE') x`, [fn])).rows[0].x, false, fn)
  ok(`anon can execute none of the ${r.rows.length} hiring functions`)
}

console.log(`all ${checks} checks passed`)
