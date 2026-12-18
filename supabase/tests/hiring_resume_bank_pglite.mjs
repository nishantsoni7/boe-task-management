// Database regression suite for 20271034000000 (Hiring, piece 1: the resume bank) 20271035000000 (piece 2: stages) and 20271036000000 (piece 3: openings). Runs the REAL migration in an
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
    ('${U.manager}', 'Manager', 'employee'), ('${U.nobody}', 'No Access', 'employee');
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

// ── Grants ───────────────────────────────────────────────────────────────
{
  const r = await db.query(`select p.oid::regprocedure::text fn from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                             where n.nspname = 'public' and (p.proname like 'hiring%' or p.proname in
                               ('save_hiring_candidate','add_hiring_files','remove_hiring_file','import_hiring_candidates',
                                'save_hiring_department','save_hiring_role','get_hiring_candidate','set_hiring_stage','save_hiring_opening','set_hiring_candidate_opening','save_hiring_screening'))`)
  for (const { fn } of r.rows) assert.equal((await db.query(`select has_function_privilege('anon', $1::regprocedure, 'EXECUTE') x`, [fn])).rows[0].x, false, fn)
  ok(`anon can execute none of the ${r.rows.length} hiring functions`)
}

console.log(`all ${checks} checks passed`)
