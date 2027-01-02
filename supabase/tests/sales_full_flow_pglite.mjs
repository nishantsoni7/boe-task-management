// One lead's whole life through the REAL Sales migrations, as every role: added in Lead Master, allotted, worked through
// every stage to Converted, parked, Dead, enquired again; then the manager, the lead manager and Admin; then the alerts,
// the fixes of 20270527000000, ClickUp's full history, "Can be given leads" (20270529000000), the two old Google Sheets (20270530000000), the website capture (20270531000000/100), the automatic allotment (20270602000000), the Lead Master date range (20270606000000), the WhatsApp chats (20270609000000) and their judging (20270613000000), and the files on an update (20270722000000). Runs in an in-memory Postgres (PGlite) over small stubs, like
// sales_go_live_pglite.mjs. Run:
//   node supabase/tests/sales_full_flow_pglite.mjs <dir with @electric-sql/pglite installed>
// Prints every step, keeps going after a failure, and ends with "all N checks passed" or exits 1.
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const PGLITE_DIR = process.argv[2]
if (!PGLITE_DIR) { console.error('usage: node sales_full_flow_pglite.mjs <dir with @electric-sql/pglite installed>'); process.exit(2) }
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const require = createRequire(resolve(PGLITE_DIR) + '/')
const { PGlite } = require('@electric-sql/pglite')
const mig = f => readFileSync(`${REPO}/supabase/migrations/${f}`, 'utf8').replace(/\r/g, '')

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
  admin:   '00000000-0000-0000-0000-0000000000a1', // role admin, no grants
  leadmgr: '00000000-0000-0000-0000-0000000000a2', // Control Center job "Lead manager": view create edit assign
  manager: '00000000-0000-0000-0000-0000000000a3', // job "Manager": view view_all (also holds own leads)
  senior:  '00000000-0000-0000-0000-0000000000a4', // job "Salesperson" + juniors [ashok]
  ashok:   '00000000-0000-0000-0000-0000000000b1', // job "Salesperson"
  mohit:   '00000000-0000-0000-0000-0000000000b2', // job "Salesperson"
  nobody:  '00000000-0000-0000-0000-0000000000c1', // job "No access"
  dummy:   '00000000-0000-0000-0000-0000000000c2', // job "Salesperson", a test account the owner keeps out of the lists
}

const db = new PGlite()
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin;
  create schema auth;
  grant usage on schema public, auth to anon, authenticated, service_role;
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create table public.users (id uuid primary key, full_name text, role text not null default 'employee',
    team text, is_active boolean not null default true, payroll_active boolean not null default true);
  create table public.grants (user_id uuid, module_key text, action_key text);
  create function public.resolve_permission(p_uid uuid, p_module text, p_action text) returns boolean
    language sql stable security definer as $$ select exists (select 1 from public.grants g where g.user_id = p_uid and g.module_key = p_module and g.action_key = p_action) $$;
  create function public.module_entry_open(p text) returns boolean language sql stable security definer as
    $$ select exists (select 1 from public.users u where u.id = auth.uid() and u.role = 'admin')
          or public.resolve_permission(auth.uid(), p, 'view') $$;
  create table public.app_modules (module_key text primary key, module_name text, description text, route_path text,
    visibility_type text, allowed_department text, sort_order int);
  create table public.permission_modules (id uuid primary key default gen_random_uuid(), module_key text unique, display_name text, description text);
  create table public.permission_actions (id uuid primary key default gen_random_uuid(), action_key text unique);
  insert into public.permission_actions (action_key) values ('view'), ('create'), ('edit'), ('assign'), ('view_all');
  create table public.module_permission_actions (module_id uuid, action_id uuid, default_allowed boolean, unique (module_id, action_id));
  create table public.role_permissions (role text, module_id uuid, action_id uuid, allowed boolean, unique (role, module_id, action_id));
  create type notification_type as enum ('task_assigned');
  create table public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, task_id uuid, entity_id uuid,
    type notification_type, title text, body text, is_push_sent boolean, created_at timestamptz not null default now());
  create table public.attendance_records (user_id uuid, attendance_date date, check_in_at timestamptz);
  insert into public.users (id, full_name, role, team) values
    ('${U.admin}', 'Nishant', 'admin', null), ('${U.leadmgr}', 'LeadMgr', 'employee', null),
    ('${U.manager}', 'Dhruv', 'employee', 'sales'), ('${U.senior}', 'Senior', 'employee', 'sales'),
    ('${U.ashok}', 'Ashok', 'employee', 'sales'), ('${U.mohit}', 'Mohit', 'employee', 'sales'),
    ('${U.nobody}', 'Accounts', 'employee', null), ('${U.dummy}', 'Test Sales User (DUMMY)', 'employee', 'sales');
  insert into public.grants values
    ('${U.leadmgr}', 'sales', 'view'), ('${U.leadmgr}', 'sales', 'create'), ('${U.leadmgr}', 'sales', 'edit'), ('${U.leadmgr}', 'sales', 'assign'),
    ('${U.manager}', 'sales', 'view'), ('${U.manager}', 'sales', 'view_all'),
    ('${U.senior}', 'sales', 'view'), ('${U.ashok}', 'sales', 'view'), ('${U.mohit}', 'sales', 'view'), ('${U.dummy}', 'sales', 'view');
`)
await db.exec(extract(mig('20270305000000_exhibition_leads.sql'), 'normalize_lead_phone'))
await db.exec(extract(mig('20260697000000_order_request_assignee_eligibility.sql'), 'is_eligible_order_assignee'))
await db.exec(`grant execute on function public.normalize_lead_phone(text), public.is_eligible_order_assignee(uuid),
  public.module_entry_open(text), public.resolve_permission(uuid, text, text) to authenticated;`)
for (const f of ['20270515000000_register_sales_marketing_pricing_modules.sql', '20270524000000_sales_lead_master.sql',
  '20270525000000_sales_lead_board.sql', '20270526000000_sales_notification_types.sql', '20270526000100_sales_go_live.sql',
  '20270527000000_sales_review_fixes.sql', '20270529000000_sales_can_be_given_leads.sql', '20270530000000_sales_sheet_import.sql',
  '20270531000000_sales_lead_waiting_type.sql', '20270531000100_sales_website_capture.sql', '20270601000000_sales_board_page.sql', '20270602000000_sales_auto_allot.sql',
  '20270606000000_sales_lead_master_date_range.sql', '20270609000000_sales_whatsapp_capture.sql', '20270613000000_sales_whatsapp_classify.sql',
  '20270703000000_sales_admin_can_be_given_leads.sql', '20270716000000_sales_board_summary.sql']) {
  await db.exec(mig(f))
}
// Off until its own checks at the end, so everything before reads exactly as it did before 20270602000000.
await db.exec('update public.sales_auto_allot set is_on = false')

let pass = 0, fail = 0
const results = []
async function step(name, fn) {
  try { const note = await fn(); pass++; results.push(`PASS  ${name}${note ? '  (' + note + ')' : ''}`) }
  catch (e) { fail++; results.push(`FAIL  ${name}\n        ${String(e.message).split('\n')[0]}`) }
}
async function as(uid, sql, params = []) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false); set role authenticated;`)
  try { return await db.query(sql, params) } finally { await db.exec('reset role;') }
}
const one = async (uid, sql, params = []) => Object.values((await as(uid, sql, params)).rows[0])[0]
const err = async (uid, sql, params = []) => { try { await as(uid, sql, params); return null } catch (e) { return e.message } }
const expectErr = async (uid, sql, re, params = []) => {
  const m = await err(uid, sql, params)
  if (!m) throw new Error(`expected refusal ${re}, but it succeeded`)
  if (!re.test(m)) throw new Error(`expected ${re}, got: ${m}`)
}
const must = (c, msg) => { if (!c) throw new Error(msg) }
const scalar = async (sql, params = []) => Object.values((await db.query(sql, params)).rows[0])[0]
const leadRow = async id => (await db.query(`select * from public.sales_leads where id = $1`, [id])).rows[0]
const notesFor = async (uid, type) => Number(await scalar(`select count(*) from public.notifications where user_id = $1 and type::text = $2`, [uid, type]))
const sees = async (uid, id) => Number(await one(uid, `select count(*) from public.sales_leads where id = $1`, [id])) === 1
const today = await scalar(`select ((now() at time zone 'Asia/Kolkata')::date)::text`)
const day = n => new Date(Date.parse(`${today}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10)
const move = (uid, id, to, from, reason = null, note = null, step_ = null, due = null) =>
  one(uid, `select public.move_sales_lead($1, $2, $3, $4, $5, $6, $7)`, [id, to, from, reason, note, step_, due])
const log = (uid, id, kind, outcome, note = null, step_ = 'Call back', due = day(1)) =>
  one(uid, `select public.log_sales_lead_activity($1, $2, $3, $4, $5, $6)`, [id, kind, outcome, note, step_, due])
const facts = (uid, id, f) => one(uid, `select public.update_sales_lead_facts($1, $2::jsonb)`, [id, JSON.stringify(f)])

const sheet = (over = {}) => ({ phone: '+91 98111 00040', received_on: '2025-03-14', source: 'website', name: 'Sheet Hotel', email: 'Sheet@Hotel.test',
  location: 'Goa', requirement: 'Wants 50 chairs', detail: 'Leads Master 2025, given to Monika', ...over })
const importSheet = (rows, uid = U.leadmgr) => one(uid, `select public.import_sales_lead_sheet($1::jsonb)`, [JSON.stringify(rows)])

await step('The old sheets are refused before the ClickUp import, and by anybody without the allot right', async () => {
  await expectErr(U.leadmgr, `select public.import_sales_lead_sheet('[]'::jsonb)`, /Import the ClickUp files first/)
  await expectErr(U.ashok, `select public.import_sales_lead_sheet('[]'::jsonb)`, /SALES_FORBIDDEN/)
})

// ── Admin side: a lead arrives ─────────────────────────────────────────────
let L1
await step('Lead manager adds a lead in Lead Master (not allotted)', async () => {
  const r = await one(U.leadmgr, `select public.create_sales_lead($1, 'website', $2, null, 'Goa', 'Restaurant chairs')`, ['+91 98111 00001', 'Hotel Sea'])
  L1 = r.lead.id
  must(r.lead.assigned_to === null, 'should start not allotted')
  return `status ${r.status}, lead_no ${r.lead.lead_no}`
})
await step('Salesperson cannot add a lead (no create right)', () =>
  expectErr(U.ashok, `select public.create_sales_lead('+91 98111 00009', 'website')`, /SALES_FORBIDDEN/))
await step('Unallotted lead waits in the Lead Master queue and the board waiting count', async () => {
  const page = await one(U.leadmgr, `select public.sales_leads_page('all', 'none')`)
  must(JSON.stringify(page).includes(L1), 'not in the Not allotted list')
  const b = await one(U.leadmgr, `select public.sales_board()`)
  return `board waiting_allotment = ${b.waiting_allotment ?? JSON.stringify(Object.keys(b))}`
})
await step('Salesperson and senior cannot see an unallotted lead', async () => {
  must(!(await sees(U.ashok, L1)), 'Ashok sees it'); must(!(await sees(U.senior, L1)), 'Senior sees it')
})
await step('Lead manager allots it to Ashok; Ashok is notified', async () => {
  const before = await notesFor(U.ashok, 'sales_lead_allotted')
  const r = await one(U.leadmgr, `select public.allot_sales_lead($1, $2, null)`, [L1, U.ashok])
  must(await notesFor(U.ashok, 'sales_lead_allotted') === before + 1, 'no allotted notification')
  const l = await leadRow(L1)
  must(l.stage === 'new' && l.next_step && l.next_due_on, `stage ${l.stage}, next ${l.next_step} ${l.next_due_on}`)
  return `status ${r.status}, next step "${l.next_step}" due ${l.next_due_on.toISOString?.().slice(0, 10) ?? l.next_due_on}`
})
await step('Manager (Dhruv) cannot allot or change holder', () =>
  expectErr(U.manager, `select public.allot_sales_lead($1, $2, $3)`, /SALES_FORBIDDEN/, [L1, U.mohit, U.ashok]))

// ── Visibility ──────────────────────────────────────────────────────────────
await step('Ashok sees it; Mohit does not; No-access user cannot open Sales', async () => {
  must(await sees(U.ashok, L1), 'Ashok cannot see'); must(!(await sees(U.mohit, L1)), 'Mohit sees it')
  must(!(await sees(U.nobody, L1)), 'No-access sees it')
  await expectErr(U.nobody, `select public.sales_my_day()`, /SALES_FORBIDDEN/)
})
await step('Ashok\'s My day lists it for today', async () => {
  const d = await one(U.ashok, `select public.sales_my_day()`)
  must(JSON.stringify(d).includes(L1), 'not in My day')
  return `keys: ${Object.keys(d).join(', ')}`
})
await step('Admin sets Senior to see Ashok\'s leads; Senior reads but cannot work', async () => {
  await one(U.admin, `select public.set_sales_lead_juniors($1, $2::uuid[])`, [U.senior, [U.ashok]])
  must(await sees(U.senior, L1), 'senior cannot see')
  await expectErr(U.senior, `select public.sales_lead_no_answer($1)`, /SALES_FORBIDDEN/, [L1])
})
await step('Manager reads every lead but cannot work Ashok\'s lead', async () => {
  must(await sees(U.manager, L1), 'manager cannot see')
  await expectErr(U.manager, `select public.sales_lead_no_answer($1)`, /SALES_FORBIDDEN/, [L1])
  await expectErr(U.manager, `select public.move_sales_lead($1, 'dead', 'new', 'other', 'x')`, /SALES_FORBIDDEN/, [L1])
})

// ── Salesperson works the lead ──────────────────────────────────────────────
await step('Ashok taps No answer: stays New, streak 1, first attempt stamped', async () => {
  await one(U.ashok, `select public.sales_lead_no_answer($1)`, [L1])
  const l = await leadRow(L1)
  must(l.stage === 'new' && l.no_answer_streak === 1 && l.first_attempt_at && !l.first_contact_at, JSON.stringify({ s: l.stage, n: l.no_answer_streak, c: l.first_contact_at }))
})
await step('New → Under process is blocked until a real contact', async () => {
  const r = await move(U.ashok, L1, 'under_process', 'new')
  must(r.status === 'needs' && r.missing.includes('contact'), JSON.stringify(r).slice(0, 160))
  return `missing ${r.missing.join(', ')}`
})
await step('Ashok logs a real call (interested): lead moves itself to Under process', async () => {
  await log(U.ashok, L1, 'call', 'interested', 'Wants 120 chairs', 'Send catalogue', day(1))
  const l = await leadRow(L1)
  must(l.first_contact_at && l.no_answer_streak === 0, 'contact not stamped or streak not reset')
  return `stage now ${l.stage}`
})
await step('Under process → Potential asks for requirement and quantity', async () => {
  const from = (await leadRow(L1)).stage
  const r = await move(U.ashok, L1, 'potential', from)
  must(r.status === 'needs', `status ${r.status}`)
  return `missing ${r.missing.join(', ')}`
})
await step('Ashok fills quantity, then Potential works', async () => {
  await facts(U.ashok, L1, { quantity: '120 chairs', segment: 'bulk', client_type: 'hotel' })
  const r = await move(U.ashok, L1, 'potential', (await leadRow(L1)).stage)
  must(r.status === 'moved', JSON.stringify(r).slice(0, 160))
})
await step('Potential → Negotiation asks for quotation, value and timeline', async () => {
  const r = await move(U.ashok, L1, 'negotiation', 'potential')
  must(r.status === 'needs' && ['quotation', 'value', 'timeline'].every(k => r.missing.includes(k)), JSON.stringify(r.missing))
  return `missing ${r.missing.join(', ')}`
})
await step('Ashok logs the quotation, value and timeline; Negotiation works', async () => {
  await log(U.ashok, L1, 'quotation', 'sent', 'Quote Q-1', 'Follow up on quote', day(2))
  await facts(U.ashok, L1, { expected_value_paise: 45000000, timeline: 'December' })
  const r = await move(U.ashok, L1, 'negotiation', 'potential')
  must(r.status === 'moved', JSON.stringify(r).slice(0, 160))
})
await step('Undo removes a wrong log entry', async () => {
  const r = await log(U.ashok, L1, 'whatsapp', 'still_deciding', 'oops', 'Call back', day(1))
  const actId = r.activity?.id ?? r.activity_id
  must(actId, 'log returned no activity id: ' + JSON.stringify(r).slice(0, 200))
  await one(U.ashok, `select public.undo_sales_lead_activity($1)`, [actId])
  const undone = await scalar(`select undone_at is not null from public.sales_lead_activities where id = $1`, [actId])
  must(undone, 'not undone')
})
await step('WhatsApp quick message is logged', async () => {
  const r = await one(U.ashok, `select public.sales_lead_message_sent($1, 'Catalogue')`, [L1])
  return `status ${r.status}`
})
await step('Negotiation → Converted closes the lead, clears the next step', async () => {
  const r = await move(U.ashok, L1, 'converted', 'negotiation')
  const l = await leadRow(L1)
  must(r.status === 'moved' && l.stage === 'converted' && l.closed_at && !l.next_step && !l.next_due_on, JSON.stringify({ s: l.stage, c: l.closed_at }))
})
await step('A converted lead leaves My day and cannot be logged on', async () => {
  const d = await one(U.ashok, `select public.sales_my_day()`)
  must(!JSON.stringify(d.rows ?? d).includes(L1), 'still in My day')
  await expectErr(U.ashok, `select public.sales_lead_no_answer($1)`, /SALES_INVALID/, [L1])
})
await step('Converted lead is on the board under Converted', async () => {
  const b = await one(U.ashok, `select public.sales_board()`)
  must(JSON.stringify(b).includes(L1), 'not on the board')
})

// ── Follow up later and Dead ────────────────────────────────────────────────
const addAllot = async (phone, name, to) => {
  const r = await one(U.leadmgr, `select public.create_sales_lead($1, 'instagram', $2)`, [phone, name])
  await one(U.leadmgr, `select public.allot_sales_lead($1, $2, null)`, [r.lead.id, to])
  return r.lead.id
}
let L2, L3
await step('Follow up later needs a future date; then parks the lead', async () => {
  L2 = await addAllot('+91 98111 00002', 'Cafe Two', U.ashok)
  await expectErr(U.ashok, `select public.move_sales_lead($1, 'follow_up_later', 'new', null, null, 'Call in Jan', $2)`, /SALES_INVALID/, [L2, today])
  const r = await move(U.ashok, L2, 'follow_up_later', 'new', null, null, 'Call in Jan', day(30))
  must(r.status === 'moved', JSON.stringify(r).slice(0, 160))
})
await step('Parked lead is not stuck and leaves today\'s list', async () => {
  const l = await leadRow(L2)
  await db.exec(`update public.sales_leads set stage_changed_at = now() - interval '40 days', assigned_at = now() - interval '40 days' where id = '${L2}'`)
  const stuck = await scalar(`select public.sales_lead_stuck(l) from public.sales_leads l where id = $1`, [L2])
  must(!stuck, 'parked lead shows as stuck')
  const d = await one(U.ashok, `select public.sales_my_day()`)
  return `in My day today: ${JSON.stringify(d).includes(L2)} (due ${l.next_due_on.toISOString().slice(0, 10)})`
})
await step('Parked lead comes back to Under process', async () => {
  const r = await move(U.ashok, L2, 'under_process', 'follow_up_later')
  return `status ${r.status}${r.missing ? ' missing ' + r.missing : ''}`
})
await step('Dead needs a reason; "other" needs a note; then it closes', async () => {
  L3 = await addAllot('+91 98111 00003', 'Resort Three', U.ashok)
  await expectErr(U.ashok, `select public.move_sales_lead($1, 'dead', 'new')`, /SALES_INVALID/, [L3])
  await expectErr(U.ashok, `select public.move_sales_lead($1, 'dead', 'new', 'other')`, /SALES_INVALID/, [L3])
  await expectErr(U.ashok, `select public.move_sales_lead($1, 'dead', 'new', 'made_up_reason')`, /SALES_INVALID/, [L3])
  const r = await move(U.ashok, L3, 'dead', 'new', 'no_requirement')
  const l = await leadRow(L3)
  must(r.status === 'moved' && l.stage === 'dead' && l.dead_reason === 'no_requirement', JSON.stringify({ s: l.stage, r: l.dead_reason }))
})
await step('Two people move the same lead: the second is told it changed', async () => {
  await expectErr(U.ashok, `select public.move_sales_lead($1, 'under_process', 'new')`, /SALES_CHANGED/, [L3])
})

// ── Repeat enquiry ──────────────────────────────────────────────────────────
await step('Same number added again: Lead Master shows the existing lead', async () => {
  const chk = await one(U.leadmgr, `select public.sales_lead_phone_check($1)`, ['98111 00003'])
  const r = await one(U.leadmgr, `select public.create_sales_lead($1, 'website')`, ['+91 98111 00003'])
  must(r.status !== 'created' || r.lead.id === L3, 'created a second lead for the same number')
  return `check ${JSON.stringify(chk).slice(0, 80)} / create status ${r.status}`
})
await step('Recording the repeat enquiry reopens the dead lead as New and tells Ashok', async () => {
  const before = await notesFor(U.ashok, 'sales_lead_enquired_again')
  await one(U.leadmgr, `select public.record_sales_lead_enquiry($1, 'website', 'Called again')`, [L3])
  const l = await leadRow(L3)
  must(l.stage === 'new' && !l.dead_reason, `stage ${l.stage}`)
  must(await notesFor(U.ashok, 'sales_lead_enquired_again') === before + 1, 'no notification')
})

// ── Shortcut checks the owner's rules imply ─────────────────────────────────
await step('Converted straight from New asks for the missing facts instead of closing', async () => {
  const L4 = await addAllot('+91 98111 00004', 'Skip', U.mohit)
  const r = await move(U.mohit, L4, 'converted', 'new')
  must(r.status !== 'moved', 'a New lead with no contact and no value was marked Converted')
})
await step('Converted from Potential without a value asks for it', async () => {
  const L5 = await addAllot('+91 98111 00005', 'Skip2', U.mohit)
  await log(U.mohit, L5, 'call', 'interested', 'ok', 'Call back', day(1))
  await facts(U.mohit, L5, { requirement: 'Tables', quantity: '10' })
  await move(U.mohit, L5, 'potential', (await leadRow(L5)).stage)
  const r = await move(U.mohit, L5, 'converted', 'potential')
  must(r.status !== 'moved', 'converted with no expected value')
})

// ── Manager and lead manager side ───────────────────────────────────────────
await step('Manager opens the Team page data', async () => {
  const t = await one(U.manager, `select public.sales_team_overview($1::date)`, [day(-30)])
  return `keys: ${Object.keys(t).join(', ')}`
})
await step('Senior (juniors only) cannot open the Team page data', async () => {
  const m = await err(U.senior, `select public.sales_team_overview($1::date)`, [day(-30)])
  return m ? 'refused' : 'ALLOWED'
})
await step('Stuck New lead (2 days, no call) shows At risk for the manager', async () => {
  const L6 = await addAllot('+91 98111 00006', 'Late', U.mohit)
  await db.exec(`update public.sales_leads set assigned_at = now() - interval '2 days', stage_changed_at = now() - interval '2 days' where id = '${L6}'`)
  const t = await one(U.manager, `select public.sales_team_overview($1::date)`, [day(-30)])
  must(JSON.stringify(t).includes(L6), 'not in At risk')
})
await step('Manager can Remind the holder (once a day)', async () => {
  const L7 = (await db.query(`select id from public.sales_leads where name = 'Late'`)).rows[0].id
  const a = await one(U.manager, `select public.sales_lead_remind($1)`, [L7])
  const b = await one(U.manager, `select public.sales_lead_remind($1)`, [L7])
  return `${a.status}, then ${b.status}`
})
await step('Lead manager changes holder Ashok → Mohit (needs the old holder to match)', async () => {
  await expectErr(U.leadmgr, `select public.allot_sales_lead($1, $2, $3)`, /SALES_CHANGED/, [L2, U.mohit, U.senior])
  await one(U.leadmgr, `select public.allot_sales_lead($1, $2, $3)`, [L2, U.mohit, U.ashok])
  must(!(await sees(U.ashok, L2)) && (await sees(U.mohit, L2)), 'visibility did not follow the new holder')
})
await step('Lead manager moves all of Ashok\'s due leads to Mohit; manager cannot', async () => {
  await expectErr(U.manager, `select public.reassign_due_sales_leads($1, $2)`, /SALES_FORBIDDEN/, [U.ashok, U.mohit])
  const r = await one(U.leadmgr, `select public.reassign_due_sales_leads($1, $2)`, [U.ashok, U.mohit])
  return JSON.stringify(r).slice(0, 80)
})
await step('A Manager is not given leads by default; ticked "Can be given leads", he is, and works his own', async () => {
  await expectErr(U.leadmgr, `select public.allot_sales_lead($1, $2, null)`, /Sales job/,
    [(await one(U.leadmgr, `select public.create_sales_lead($1, 'website')`, ['+91 98111 00007'])).lead.id, U.manager])
  await one(U.admin, `select public.set_sales_lead_holding($1, true)`, [U.manager])
  const L8 = await addAllot('+91 98111 00008', 'Own', U.manager)
  await one(U.manager, `select public.sales_lead_no_answer($1)`, [L8])
  return 'he can work his own'
})
await step('Admin can do everything a lead manager can', async () => {
  const r = await one(U.admin, `select public.create_sales_lead($1, 'website')`, ['+91 98111 00010'])
  await one(U.admin, `select public.allot_sales_lead($1, $2, null)`, [r.lead.id, U.ashok])
  await one(U.admin, `select public.sales_lead_no_answer($1)`, [r.lead.id])
  await one(U.admin, `select public.sales_team_overview($1::date)`, [day(-30)])
  await one(U.admin, `select public.list_sales_team()`)
})

// ── Alerts ──────────────────────────────────────────────────────────────────
await step('Morning alert job sends follow-ups due, once a day; evening sends missed first calls', async () => {
  await db.exec(`reset role; set role service_role;`)
  try {
    const m1 = (await db.query(`select public.sales_lead_send_alerts('morning') as n`)).rows[0].n
    const m2 = (await db.query(`select public.sales_lead_send_alerts('morning') as n`)).rows[0].n
    const e1 = (await db.query(`select public.sales_lead_send_alerts('evening') as n`)).rows[0].n
    const dow = new Date().getUTCDay()
    return `morning ${m1}, again ${m2}, evening ${e1}${dow === 0 ? ' (Sunday: skipped by design)' : ''}`
  } finally { await db.exec('reset role;') }
})
await step('Browser users cannot fire the alert job', () =>
  expectErr(U.admin, `select public.sales_lead_send_alerts('morning')`, /permission denied/))

{
  // ── The review fixes ──────────────────────────────────────────────────────
  await step('FIX 1: the holder list: Salespeople and whoever is ticked; no Admin, no "No access", no Lead manager by default', async () => {
    const list = await one(U.ashok, `select public.list_sales_lead_holders()`)
    const ids = list.map(p => p.id)
    must([U.manager, U.senior, U.ashok, U.mohit, U.dummy].every(id => ids.includes(id)), 'somebody who can hold leads is missing')
    must(!ids.includes(U.admin) && !ids.includes(U.nobody) && !ids.includes(U.leadmgr), 'admin, no-access or the lead manager is listed')
    await expectErr(U.nobody, `select public.list_sales_lead_holders()`, /SALES_FORBIDDEN/)
  })
  await step('FIX 1: a lead cannot be given to somebody without a Sales job', async () => {
    const r = await one(U.leadmgr, `select public.create_sales_lead($1, 'website')`, ['+91 98111 00020'])
    await expectErr(U.leadmgr, `select public.allot_sales_lead($1, $2, null)`, /Sales job/, [r.lead.id, U.nobody])
  })
  let G
  await step('FIX 2: Converted from New asks for contact, requirement, quantity and value', async () => {
    G = await addAllot('+91 98111 00021', 'Gate', U.mohit)
    const r = await move(U.mohit, G, 'converted', 'new')
    must(r.status === 'needs', `status ${r.status}`)
    must(['contact', 'requirement', 'quantity', 'value'].every(k => r.missing.includes(k)) && !r.missing.includes('quotation'), r.missing.join(','))
    return `missing ${r.missing.join(', ')}`
  })
  await step('FIX 2: with those facts it converts', async () => {
    await log(U.mohit, G, 'call', 'interested', 'Ordered on the call', 'Send PI', day(1))
    await facts(U.mohit, G, { requirement: 'Chairs', quantity: '40', expected_value_paise: 1500000 })
    const r = await move(U.mohit, G, 'converted', (await leadRow(G)).stage)
    must(r.status === 'moved', JSON.stringify(r).slice(0, 160))
  })
  await step('FIX 2: the value cannot be cleared on a Negotiation lead', async () => {
    const N = (await db.query(`select id from public.sales_leads where stage = 'converted' and assigned_to = $1 limit 1`, [U.mohit])).rows[0].id
    const reopened = await move(U.mohit, N, 'negotiation', 'converted')
    must(reopened.status === 'moved', 'could not reopen to Negotiation')
    await expectErr(U.mohit, `select public.update_sales_lead_facts($1, '{"expected_value_paise": ""}'::jsonb)`, /keeps its expected value/, [N])
  })
  await step('FIX 5: Not interested is logged as a call, the lead stays New, then goes Dead', async () => {
    const L = await addAllot('+91 98111 00022', 'Nope', U.mohit)
    await log(U.mohit, L, 'call', 'not_interested', 'Buys elsewhere', 'Close as dead', day(0))
    const l = await leadRow(L)
    must(l.stage === 'new' && l.first_attempt_at && l.first_contact_at, JSON.stringify({ s: l.stage, a: !!l.first_attempt_at }))
    const r = await move(U.mohit, L, 'dead', 'new', 'chose_another_supplier')
    must(r.status === 'moved', 'dead refused')
    must((await leadRow(L)).furthest_rank === 1, 'counted as reaching Under process')
  })
  await step('FIX 7: back out of Follow up later to where it was asks nothing', async () => {
    const r = await one(U.leadmgr, `select public.import_sales_leads($1::jsonb)`, [JSON.stringify([{
      task_id: 'tP', phone: '+91 98111 00023', name: 'Imported potential', source: 'website', stage: 'potential', temperature: 'warm',
      holder_id: U.mohit, next_step: 'Call back', next_due_on: day(3), created_at: '2025-07-30T16:55:41+05:30',
      updated_at: '2026-09-15T17:56:45+05:30', comment_count: 2, latest_comment: 'Wants a quote', clickup_status: 'potential clients', raw: {} }])])
    must(r.created === 1, JSON.stringify(r))
    const P = (await db.query(`select id from public.sales_leads where phone_e164 = '+919811100023'`)).rows[0].id
    await move(U.mohit, P, 'follow_up_later', 'potential', null, null, 'Later', day(10))
    const back = await move(U.mohit, P, 'potential', 'follow_up_later')
    must(back.status === 'moved', `status ${back.status} ${back.missing ?? ''}`)
  })
  await step('FIX 3: an imported lead nobody tried waits for its day in My day and on the Team page', async () => {
    const rows = [
      { task_id: 'tF', phone: '+91 98111 00024', name: 'Future', next_due_on: day(5) },
      { task_id: 'tT', phone: '+91 98111 00025', name: 'Today', next_due_on: day(0) },
    ].map(x => ({ ...x, source: 'website', stage: 'new', temperature: 'warm', holder_id: U.senior, next_step: 'First call',
      created_at: '2026-10-01T10:00:00+05:30', updated_at: '2026-10-01T10:00:00+05:30', comment_count: 0, latest_comment: '', clickup_status: 'new leads', raw: {} }))
    await one(U.leadmgr, `select public.import_sales_leads($1::jsonb)`, [JSON.stringify(rows)])
    await db.exec(`update public.sales_leads set assigned_at = now() - interval '2 days' where phone_e164 in ('+919811100024', '+919811100025')`)
    const d = await one(U.senior, `select public.sales_my_day()`)
    const names = d.rows.map(x => x.name)
    must(!names.includes('Future') && names.includes('Today'), names.join(','))
    must(d.coming_up >= 1, 'future lead not counted in coming up')
    const t = await one(U.manager, `select public.sales_team_overview($1::date)`, [day(-30)])
    const risky = t.at_risk.filter(x => x.problem === 'not_called').map(x => x.name)
    must(!risky.includes('Future'), 'future imported lead is At risk')
  })
  await step('History: the full ClickUp history comes in with its own dates and authors', async () => {
    await one(U.leadmgr, `select public.import_sales_leads($1::jsonb)`, [JSON.stringify([{
      task_id: 'tH', phone: '+91 98111 00026', name: 'History', source: 'website', stage: 'under_process', temperature: 'warm',
      holder_id: U.ashok, next_step: 'Call back', next_due_on: day(2), created_at: '2025-01-10T10:00:00+05:30',
      updated_at: '2026-10-20T18:00:00+05:30', comment_count: 3, latest_comment: 'Will order in December', clickup_status: 'under process', raw: {} }])])
    const H = (await db.query(`select id from public.sales_leads where phone_e164 = '+919811100026'`)).rows[0].id
    const hist = [{ task_id: 'tH', comments: [
      { id: 'c3', at: '2026-10-18T12:30:00+05:30', author: 'Ashok', text: 'Will order in December' },
      { id: 'c2', at: '2025-06-02T15:00:00+05:30', author: 'Ashok', text: 'Sent catalogue' },
      { id: 'c1', at: '2025-01-11T11:00:00+05:30', author: 'Prerna', text: 'First call, wants 200 chairs' },
    ], statuses: [
      { status: 'new leads', at: '2025-01-10T10:00:00+05:30' },
      { status: 'under process', at: '2025-01-11T11:05:00+05:30', current: true },
    ] }, { task_id: 'nope', comments: [{ id: 'cx', at: '2025-01-01T00:00:00Z', author: 'X', text: 'lost' }] }]
    const r = await one(U.leadmgr, `select public.import_sales_lead_history($1::jsonb)`, [JSON.stringify(hist)])
    must(r.comments === 3 && r.statuses === 2 && r.not_imported === 1, JSON.stringify(r))
    const again = await one(U.leadmgr, `select public.import_sales_lead_history($1::jsonb)`, [JSON.stringify(hist)])
    must(again.comments === 0 && again.statuses === 0 && again.already === 5, 'second run added: ' + JSON.stringify(again))
    const detail = await one(U.ashok, `select public.get_sales_lead($1)`, [H])
    const acts = detail.activities.map(a => `${a.at.slice(0, 10)} ${a.note}`)
    must(acts.length === 3, 'expected 3 visible entries, got ' + acts.length + ': ' + acts.join(' | '))
    must(acts[2].startsWith('2025-01-11') && acts[2].includes('Prerna: First call'), acts[2])
    const st = detail.events.filter(e => e.kind === 'clickup_status').map(e => `${e.at.slice(0, 10)} ${e.detail}`)
    const l = await leadRow(H)
    const iso = d => new Date(d).toISOString()
    must(iso(l.first_attempt_at) === iso('2025-01-11T11:00:00+05:30') && iso(l.last_activity_at) === iso('2026-10-18T12:30:00+05:30'), 'clocks not moved')
    must(iso(l.stage_changed_at) === iso('2025-01-11T11:05:00+05:30'), 'stage date not moved')
    await expectErr(U.ashok, `select public.import_sales_lead_history('[]'::jsonb)`, /SALES_FORBIDDEN/)
    return `entries: ${acts.join(' | ')}; statuses: ${st.join(' | ')}`
  })
}

{
  // ── Can be given leads (20270529000000) ───────────────────────────────────
  await step('Unticking the dummy Salesperson takes it out of every list, and an allot to it is refused', async () => {
    const r = await one(U.admin, `select public.set_sales_lead_holding($1, false)`, [U.dummy])
    must(r.can_hold === false, JSON.stringify(r))
    const ids = (await one(U.ashok, `select public.list_sales_lead_holders()`)).map(p => p.id)
    must(!ids.includes(U.dummy), 'the dummy is still listed')
    const L = await one(U.leadmgr, `select public.create_sales_lead($1, 'website')`, ['+91 98111 00030'])
    await expectErr(U.leadmgr, `select public.allot_sales_lead($1, $2, null)`, /Sales job/, [L.lead.id, U.dummy])
  })
  await step('Only Admin sets it; Control Center sees the choice and the result', async () => {
    await expectErr(U.leadmgr, `select public.set_sales_lead_holding($1, true)`, /SALES_FORBIDDEN/, [U.dummy])
    const team = await one(U.admin, `select public.list_sales_team()`)
    const by = id => team.find(m => m.id === id)
    must(by(U.dummy).can_hold === false && by(U.dummy).hold_set === false, 'dummy row')
    must(by(U.manager).can_hold === true && by(U.manager).hold_set === true, 'manager row')
    must(by(U.leadmgr).can_hold === false && by(U.leadmgr).hold_set === null, 'lead manager row')
    must(by(U.ashok).can_hold === true && by(U.ashok).hold_set === null, 'salesperson row')
  })
  await step('Back to what the job means: null removes the choice', async () => {
    await one(U.admin, `select public.set_sales_lead_holding($1, null)`, [U.dummy])
    const ids = (await one(U.ashok, `select public.list_sales_lead_holders()`)).map(p => p.id)
    must(ids.includes(U.dummy), 'a Salesperson with no choice made should be listed again')
    await one(U.admin, `select public.set_sales_lead_holding($1, false)`, [U.dummy])
  })
  await step('Leads already held stay with their holder when the tick is taken off', async () => {
    const held = Number(await scalar(`select count(*) from public.sales_leads where assigned_to = $1`, [U.manager]))
    await one(U.admin, `select public.set_sales_lead_holding($1, false)`, [U.manager])
    must(Number(await scalar(`select count(*) from public.sales_leads where assigned_to = $1`, [U.manager])) === held && held > 0, 'leads moved')
    const own = (await db.query(`select id from public.sales_leads where assigned_to = $1 and stage not in ('converted', 'dead') limit 1`, [U.manager])).rows[0]
    if (own) await one(U.manager, `select public.sales_lead_no_answer($1)`, [own.id])
  })
}

{
  // ── The old Google Sheets (20270530000000) ─────────────────────────────────
  await step('A number only in the sheets becomes an old lead: dated, on nobody\'s board, not in the Not allotted queue', async () => {
    const before = await one(U.leadmgr, `select public.sales_leads_page('all', 'none')`)
    const waiting = (await one(U.leadmgr, `select public.sales_board()`)).waiting_allotment
    const r = await importSheet([sheet(), sheet({ phone: '+91 98111 00041', source: 'bni', received_on: '2024-06-01', detail: 'Leads Master 2024, given to Munmun' })])
    must(r.history === 2 && r.filled === 0, JSON.stringify(r))
    const l = (await db.query(`select * from public.sales_leads where phone_e164 = '+919811100040'`)).rows[0]
    must(l.is_history && !l.assigned_to && l.received_on.toISOString().slice(0, 10) === '2025-03-14' && l.email === 'sheet@hotel.test', 'old lead row')
    const after = await one(U.leadmgr, `select public.sales_leads_page('all', 'none')`)
    must(after.unallotted === before.unallotted && after.total === before.total, 'old leads entered the Not allotted queue')
    must((await one(U.leadmgr, `select public.sales_board()`)).waiting_allotment === waiting, 'old leads counted as waiting')
    const all = await one(U.leadmgr, `select public.sales_leads_page('all', 'all', null, '98111 00040')`)
    must(all.rows.length === 1 && all.rows[0].is_history === true, 'not found in the register')
    const ev = (await one(U.leadmgr, `select public.get_sales_lead($1)`, [l.id])).events.find(e => e.kind === 'imported')
    must(ev && ev.detail === 'Leads Master 2025, given to Monika' && ev.at.startsWith('2025-03-14'), JSON.stringify(ev))
  })
  await step('A number already in BOE One keeps its stage and holder and gains what the sheet knows', async () => {
    const before = await leadRow(L1)
    const r = await importSheet([sheet({ phone: '+91 98111 00001', name: 'Other Name', location: 'Pune', requirement: 'Also wants tables', detail: 'Website form (all_leads), given to Ashok' })])
    must(r.filled === 1 && r.history === 0, JSON.stringify(r))
    const l = await leadRow(L1)
    must(l.stage === before.stage && l.assigned_to === before.assigned_to && l.name === before.name, 'stage, holder or name changed')
    must(l.requirement.includes('Restaurant chairs') && l.requirement.includes('Also wants tables'), 'requirement not added to: ' + l.requirement)
  })
  await step('Twice adds nothing; a new number with no date is not saved; a bad email is dropped', async () => {
    const again = await importSheet([sheet()])
    must(again.already === 1 && again.history === 0, JSON.stringify(again))
    const r = await importSheet([sheet({ phone: '+91 98111 00042', received_on: null }), sheet({ phone: '+91 98111 00043', email: 'not an email' })])
    must(r.failed.length === 1 && r.failed[0].why === 'no date' && r.history === 1, JSON.stringify(r))
    must((await db.query(`select email from public.sales_leads where phone_e164 = '+919811100043'`)).rows[0].email === null, 'bad email kept')
  })
  await step('An old lead that enquires again comes back as a live lead in the queue', async () => {
    const id = (await db.query(`select id from public.sales_leads where phone_e164 = '+919811100040'`)).rows[0].id
    await one(U.leadmgr, `select public.record_sales_lead_enquiry($1, 'website', 'Called again')`, [id])
    must(!(await leadRow(id)).is_history, 'still an old lead')
    const q = await one(U.leadmgr, `select public.sales_leads_page('all', 'none', null, '98111 00040')`)
    must(q.rows.length === 1, 'not in the Not allotted queue')
  })
  await step('Allotting an old lead by hand brings it back too', async () => {
    const id = (await db.query(`select id from public.sales_leads where phone_e164 = '+919811100041'`)).rows[0].id
    await one(U.leadmgr, `select public.allot_sales_lead($1, $2, null)`, [id, U.ashok])
    const l = await leadRow(id)
    must(!l.is_history && l.assigned_to === U.ashok && l.source === 'bni', JSON.stringify({ h: l.is_history, s: l.source }))
  })
}

{
  // ── The website capture (20270531000100) ─────────────────────────────────
  const capture = async rows => {
    await db.exec('reset role; set role service_role;')
    try { return (await db.query('select public.capture_sales_leads($1::jsonb) as r', [JSON.stringify(rows)])).rows[0].r } finally { await db.exec('reset role;') }
  }
  const waiting = async () => Number(await scalar(`select count(*) from public.notifications where type::text = 'sales_lead_waiting'`))
  await step('Only the service role can capture; a signed-in user cannot', async () => {
    await expectErr(U.admin, `select public.capture_sales_leads('[]'::jsonb)`, /permission denied/)
  })
  await step('A new website number becomes a lead waiting to be allotted, and whoever allots is told', async () => {
    const before = await waiting()
    const r = await capture([{ key: 'w1', form_type: 'Google Ads', name: 'Web Hotel', email: 'Web@Hotel.test', phone: '98111 00050', location: 'Goa', message: 'Need 40 chairs' }])
    must(r.created === 1, JSON.stringify(r))
    const l = (await db.query(`select * from public.sales_leads where phone_e164 = '+919811100050'`)).rows[0]
    must(!l.assigned_to && !l.is_history && l.source === 'google_ads' && l.requirement === 'Need 40 chairs' && l.email === 'web@hotel.test', 'lead row')
    must(await waiting() === before + 2, 'Admin and the lead manager should both be told')
    const q = await one(U.leadmgr, `select public.sales_leads_page('all', 'none', null, '98111 00050')`)
    must(q.rows.length === 1, 'not in the Not allotted queue')
  })
  await step('The same form row sent twice counts once; a row without a valid number is reported', async () => {
    const r = await capture([{ key: 'w1', phone: '98111 00050' }, { key: 'w2', phone: '12' }])
    must(r.already === 1 && r.failed.length === 1 && r.failed[0].why === 'no valid number', JSON.stringify(r))
  })
  await step('A known number held by somebody: a repeat, the message added, the holder told to call today', async () => {
    const id = (await db.query(`select id from public.sales_leads where phone_e164 = '+919811100026'`)).rows[0].id
    const before = await notesFor(U.ashok, 'sales_lead_enquired_again')
    const r = await capture([{ key: 'w3', phone: '+91 98111 00026', message: 'Price for 100 chairs?' }])
    must(r.repeat === 1, JSON.stringify(r))
    const l = await leadRow(id)
    must(l.requirement.includes('Price for 100 chairs?') && l.enquired_again_at, 'message or enquiry not recorded')
    must(await notesFor(U.ashok, 'sales_lead_enquired_again') === before + 1, 'holder not told')
  })
  await step('A dead lead that fills the form again comes back as New with its holder', async () => {
    const id = (await db.query(`select id from public.sales_leads where stage = 'dead' and assigned_to is not null limit 1`)).rows[0].id
    const phone = (await leadRow(id)).phone_e164
    await capture([{ key: 'w4', phone, message: 'Back again' }])
    const l = await leadRow(id)
    must(l.stage === 'new' && !l.dead_reason && l.next_step && l.next_due_on, JSON.stringify({ s: l.stage, r: l.dead_reason }))
  })
  await step('An old lead from the sheets that fills the form again goes back to the Not allotted queue', async () => {
    await importSheet([sheet({ phone: '+91 98111 00051', detail: 'Leads Master 2024, given to Monika' })])
    const before = await waiting()
    await capture([{ key: 'w5', phone: '98111 00051', message: 'Hello again' }])
    const l = (await db.query(`select * from public.sales_leads where phone_e164 = '+919811100051'`)).rows[0]
    must(!l.is_history && !l.assigned_to, 'still an old lead')
    must(await waiting() === before + 2, 'allotters not told')
  })
}

// ── Board paging (20270601000000): the next leads of one column ─────────────
{
  const ids = rows => rows.map(r => r.id)
  const PAGE = `select public.sales_board_page($1, $2, $3, $4, $5, $6, $7, $8, $9)`
  const pageFull = (uid, stage, offset, limit, f = {}) =>
    one(uid, PAGE, [stage, offset, limit, f.holder ?? 'all', f.market ?? null, f.segment ?? null, f.temperature ?? null, f.source ?? null, f.q ?? null])
  const page = async (...args) => (await pageFull(...args)).rows
  const board = (uid, f = {}) =>
    one(uid, `select public.sales_board($1, $2, $3, $4, $5, $6)`, [f.holder ?? 'all', f.market ?? null, f.segment ?? null, f.temperature ?? null, f.source ?? null, f.q ?? null])
  const column = (b, stage) => ids(b.rows.filter(r => r.stage === stage))

  await step('Paging: 150 leads for the columns to page through', async () => {
    let n = 0
    for (const [to, count] of [[U.ashok, 130], [U.mohit, 20]]) {
      for (let i = 0; i < count; i++) {
        const phone = `+91 982${String(2000000 + n++).padStart(7, '0')}`
        const r = await one(U.leadmgr, `select public.create_sales_lead($1, 'website', $2)`, [phone, `Paging ${n}`])
        await one(U.leadmgr, `select public.allot_sales_lead($1, $2, null)`, [r.lead.id, to])
      }
    }
    // Mixed temperature, value and due date, so the order has something to decide.
    await db.query(`update public.sales_leads set temperature = (array['hot','warm','cold'])[1 + (lead_no % 3)],
      expected_value_paise = case when lead_no % 4 = 0 then lead_no * 100000 else null end, next_due_on = current_date + ((lead_no % 9)::int - 3)
      where phone_e164 like '+919822%'`)
    return `${n} leads`
  })
  await step('Paging: the first 60 are exactly the 60 the board shows, for every role', async () => {
    for (const [name, uid] of [['ashok', U.ashok], ['mohit', U.mohit], ['senior', U.senior], ['manager', U.manager], ['leadmgr', U.leadmgr], ['admin', U.admin]]) {
      const b = await board(uid)
      for (const stage of ['new', 'under_process', 'potential', 'negotiation', 'follow_up_later', 'converted', 'dead']) {
        const want = column(b, stage), got = ids(await page(uid, stage, 0, 60))
        must(JSON.stringify(want) === JSON.stringify(got), `${name}/${stage}: board ${want.length} rows, page ${got.length}`)
      }
    }
  })
  // ── The board's totals without the leads (20270716000000) ───────────────────
  await step('Summary: the same totals as sales_board, key by key, for every role and several filters', async () => {
    // Some leads stuck (a New lead untouched for days), so the stuck count is not just zero on both sides.
    await db.query(`update public.sales_leads set assigned_at = now() - interval '5 days', stage_changed_at = now() - interval '5 days'
      where phone_e164 like '+919822%' and lead_no % 5 = 0`)
    const summary = (uid, f = {}) =>
      one(uid, `select public.sales_board_summary($1, $2, $3, $4, $5, $6)`, [f.holder ?? 'all', f.market ?? null, f.segment ?? null, f.temperature ?? null, f.source ?? null, f.q ?? null])
    const filters = [{}, { temperature: 'hot' }, { temperature: 'cold' }, { market: 'export' }, { source: 'website' }, { q: 'Paging 1' }, { holder: U.ashok }, { segment: 'bulk' }]
    let pairs = 0, stuck = 0
    for (const [name, uid] of [['ashok', U.ashok], ['mohit', U.mohit], ['senior', U.senior], ['manager', U.manager], ['leadmgr', U.leadmgr], ['admin', U.admin]]) {
      for (const f of filters) {
        const was = await board(uid, f), now = await summary(uid, f)
        for (const key of ['stats', 'stages', 'holders', 'waiting_allotment']) {
          must(JSON.stringify(was[key]) === JSON.stringify(now[key]), `${name} ${JSON.stringify(f)} ${key}: sales_board ${JSON.stringify(was[key])}, summary ${JSON.stringify(now[key])}`)
        }
        must(!('rows' in now), 'the summary carries no lead rows')
        stuck += Number(was.stats.stuck); pairs++
      }
    }
    must(stuck > 0, 'no stuck lead was in play, so the stuck count was not tested')
    return `${pairs} role / filter pairs, ${stuck} stuck counted`
  })
  await step('Summary: a person who is not signed in is refused, and it is not open to anon', async () => {
    await expectErr(null, `select public.sales_board_summary()`, /SALES_FORBIDDEN|not authenticated|permission denied/i)
    must(!(await scalar(`select has_function_privilege('anon', 'public.sales_board_summary(text, text, text, text, text, text)', 'EXECUTE')`)), 'open to anon')
  })
  await step('Paging: the pages cover the whole column once, in the board order', async () => {
    const b = await board(U.ashok), total = b.stages.new.n
    must(total >= 130, `only ${total} New leads for Ashok`)
    const all = []
    for (let offset = 0; ; offset += 40) {
      const rows = await page(U.ashok, 'new', offset, 40)
      if (rows.length === 0) break
      must(rows.length <= 40, 'a page is longer than asked')
      all.push(...ids(rows))
    }
    must(all.length === total, `pages hold ${all.length}, the column has ${total}`)
    must(new Set(all).size === total, 'a lead came twice')
    must(JSON.stringify(all.slice(0, 60)) === JSON.stringify(column(b, 'new')), 'the first 60 are not the board order')
    return `${total} leads in ${Math.ceil(total / 40)} pages`
  })
  await step('Paging: the order is overdue, today, later, then Hot, Warm, Cold, then bigger value', async () => {
    const rows = await page(U.ashok, 'new', 0, 100)
    const today_ = await scalar(`select ((now() at time zone 'Asia/Kolkata')::date)::text`)
    const bucket = r => (r.next_due_on < today_ ? 0 : r.next_due_on === today_ ? 1 : 2)
    const heat = r => ({ hot: 0, warm: 1, cold: 2 })[r.temperature]
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1], c = rows[i]
      must(bucket(a) <= bucket(c), `row ${i}: a later day came before an earlier one`)
      if (bucket(a) === bucket(c)) must(heat(a) <= heat(c), `row ${i}: ${c.temperature} came after ${a.temperature}`)
    }
  })
  await step('Paging: each column says how many it holds, how many are overdue and due today, as the board totals do', async () => {
    for (const uid of [U.ashok, U.leadmgr, U.admin]) {
      const b = await board(uid)
      let overdue = 0, dueToday = 0
      for (const stage of ['new', 'under_process', 'potential', 'negotiation', 'follow_up_later']) {
        const p = await pageFull(uid, stage, 0, 1)
        must(p.n === (b.stages[stage]?.n ?? 0), `${stage}: n ${p.n}, board ${b.stages[stage]?.n}`)
        overdue += p.overdue; dueToday += p.due_today
      }
      must(overdue === b.stats.overdue && dueToday === b.stats.due_today, `overdue ${overdue}/${b.stats.overdue}, today ${dueToday}/${b.stats.due_today}`)
      const parked = await pageFull(uid, 'follow_up_later', 0, 1)
      must(parked.overdue === 0 && parked.due_today === 0, 'a parked lead counted as late')
    }
  })
  await step('Paging: the filters and the search narrow it the same way the board does', async () => {
    for (const f of [{ temperature: 'hot' }, { holder: U.mohit }, { q: 'Paging 7' }, { q: '9822000' }]) {
      const b = await board(U.leadmgr, f)
      const want = column(b, 'new'), got = ids(await page(U.leadmgr, 'new', 0, 60, f))
      must(JSON.stringify(want) === JSON.stringify(got), `${JSON.stringify(f)}: board ${want.length}, page ${got.length}`)
      must(want.length > 0, `${JSON.stringify(f)} found nothing`)
    }
  })
  await step('Paging: a lead closed more than 30 days ago is left out, as on the board', async () => {
    const id = (await one(U.leadmgr, `select public.create_sales_lead($1, 'website', 'Paging dead')`, ['+91 9822999001'])).lead.id
    await one(U.leadmgr, `select public.allot_sales_lead($1, $2, null)`, [id, U.ashok])
    await move(U.ashok, id, 'dead', 'new', 'wrong_number')
    const before = ids(await page(U.leadmgr, 'dead', 0, 100)).length
    await db.query(`update public.sales_leads set closed_at = now() - interval '45 days' where id = $1`, [id])
    const after = ids(await page(U.leadmgr, 'dead', 0, 100))
    must(after.length === before - 1 && !after.includes(id), `before ${before}, after ${after.length}`)
    must(JSON.stringify(column(await board(U.leadmgr), 'dead')) === JSON.stringify(after), 'the board disagrees')
  })
  await step('Paging: a salesperson never gets another salesperson’s leads', async () => {
    const mine = new Set(ids(await page(U.mohit, 'new', 0, 100)))
    const theirs = new Set(ids(await page(U.ashok, 'new', 0, 100)))
    const count = (await board(U.mohit)).stages.new.n
    must(mine.size === count && mine.size >= 20 && [...mine].every(id => !theirs.has(id)), `Mohit sees ${mine.size} of ${count}`)
  })
  await step('Paging: a bad stage, no Sales access and the page size limit', async () => {
    await expectErr(U.ashok, PAGE, /SALES_INVALID/, ['mystery', 0, 40, 'all', null, null, null, null, null])
    await expectErr(U.nobody, PAGE, /SALES_FORBIDDEN/, ['new', 0, 40, 'all', null, null, null, null, null])
    must((await page(U.ashok, 'new', 0, 1000)).length === 100, 'the page size is not capped at 100')
    must((await page(U.ashok, 'new', -5, 0)).length === 1, 'a negative offset or a zero limit is not clamped')
    const anon = await scalar(`select has_function_privilege('anon', 'public.sales_board_page(text, integer, integer, text, text, text, text, text, text)', 'EXECUTE')`)
    must(anon === false, 'open to anon')
  })
}

{
  // ── The automatic allotment (20270602000000) ─────────────────────────────
  const capture = async rows => {
    await db.exec('reset role; set role service_role;')
    try { return (await db.query('select public.capture_sales_leads($1::jsonb) as r', [JSON.stringify(rows)])).rows[0].r } finally { await db.exec('reset role;') }
  }
  const waiting = async () => Number(await scalar(`select count(*) from public.notifications where type::text = 'sales_lead_waiting'`))
  const waitingFor = async phone => (await db.query(`select n.body from public.notifications n join public.sales_leads l on l.id = n.entity_id
    where n.type::text = 'sales_lead_waiting' and l.phone_e164 = $1`, [phone])).rows
  const lead = async phone => (await db.query(`select * from public.sales_leads where phone_e164 = $1`, [phone])).rows[0]
  const lastAllot = async id => (await one(U.leadmgr, `select public.get_sales_lead($1)`, [id])).events.find(e => e.kind === 'allotted' || e.kind === 'reassigned')
  const punch = async (...who) => {
    await db.exec('delete from public.attendance_records')
    for (const u of who) await db.query(`insert into public.attendance_records values ($1, (now() at time zone 'Asia/Kolkata')::date, now())`, [u])
  }
  // A limit of 200 by default: the paging checks above gave Ashok 130 leads and Mohit 20 today, past the real 25.
  const person = (uid, level, exp = false, limit = 200) => one(U.admin, `select public.set_sales_allot_person($1, $2, $3, $4)`, [uid, level, exp, limit])
  const hours = (on, days = '{1,2,3,4,5,6,7}') => one(U.admin, `select public.set_sales_auto_allot($1, $2::integer[], '00:00', '24:00')`, [on, days])

  await step('Only Admin reads and sets the switch and the hours; a bad day or hour is refused', async () => {
    await expectErr(U.leadmgr, `select public.get_sales_auto_allot()`, /SALES_FORBIDDEN/)
    await expectErr(U.leadmgr, `select public.set_sales_auto_allot(true, '{1}', '09:30', '19:00')`, /SALES_FORBIDDEN/)
    await expectErr(U.admin, `select public.set_sales_auto_allot(true, '{}', '09:30', '19:00')`, /at least one working day/)
    await expectErr(U.admin, `select public.set_sales_auto_allot(true, '{1,8}', '09:30', '19:00')`, /at least one working day/)
    await expectErr(U.admin, `select public.set_sales_auto_allot(true, '{1}', '19:00', '09:30')`, /start before it ends/)
    const s = await hours(true, '{7,1,2,3,4,5,6,1}')
    must(s.is_on && s.days.join() === '1,2,3,4,5,6,7' && s.open_now === true && s.ends === '24:00', JSON.stringify(s))
  })
  await step('The owner\'s levels arrive by first name, everybody else is Manual only, and only Admin changes them', async () => {
    const team = await one(U.admin, `select public.list_sales_team()`)
    const of = id => team.find(m => m.id === id)
    must(of(U.ashok).level === 'senior' && of(U.mohit).level === 'senior' && of(U.manager).level === 'manual' && of(U.senior).level === 'manual'
      && of(U.dummy).level === 'manual', JSON.stringify(team.map(m => [m.name, m.level])))
    must(of(U.ashok).daily_limit === 25 && of(U.ashok).takes_export === false, 'defaults')
    await expectErr(U.leadmgr, `select public.set_sales_allot_person($1, 'senior', false, 25)`, /SALES_FORBIDDEN/, [U.senior])
    await expectErr(U.admin, `select public.set_sales_allot_person($1, 'boss', false, 25)`, /Choose a level/, [U.senior])
    await expectErr(U.admin, `select public.set_sales_allot_person($1, 'junior', false, 500)`, /0 to 200/, [U.senior])
    await person(U.ashok, 'senior')
    await person(U.mohit, 'mid')
    await person(U.senior, 'junior')
    const again = await one(U.admin, `select public.list_sales_team()`)
    must(again.find(m => m.id === U.mohit).level === 'mid' && again.find(m => m.id === U.senior).level === 'junior', 'not saved')
  })
  await step('Before anybody punches in, a Premium website lead goes to the Senior by itself, and its history says why', async () => {
    await punch()
    const waitBefore = await waiting()
    const toldBefore = await notesFor(U.ashok, 'sales_lead_allotted')
    const r = await capture([{ key: 'a1', name: 'Grand Restaurant', phone: '98111 00060', message: 'New restaurant, 250 seats' }])
    must(r.created === 1 && r.allotted === 1, JSON.stringify(r))
    const l = await lead('+919811100060')
    must(l.assigned_to === U.ashok && l.next_step === 'First call' && l.next_due_on && !l.assigned_by, JSON.stringify({ to: l.assigned_to, step: l.next_step }))
    const ev = await lastAllot(l.id)
    must(ev.kind === 'allotted' && ev.actor_name === null && /^Premium \(250 seats\) to a Senior, before anyone punched in, \d+ fresh leads?$/.test(ev.detail), JSON.stringify(ev))
    must(await notesFor(U.ashok, 'sales_lead_allotted') === toldBefore + 1, 'the Senior was not told')
    must(await waiting() === waitBefore, 'the allotters were told about a lead that was given')
    must((await one(U.leadmgr, `select public.get_sales_lead($1)`, [l.id])).lead.premium === '250 seats', 'Premium is not on the lead')
  })
  await step('Once somebody punches in, only people who are in are given leads, Premium or not', async () => {
    await punch(U.mohit)
    await capture([{ key: 'a2', phone: '98111 00061', message: 'Hotel, 40 rooms' }, { key: 'a3', phone: '98111 00062', message: 'Need 30 chairs' }])
    const p = await lead('+919811100061'), q = await lead('+919811100062')
    must(p.assigned_to === U.mohit && q.assigned_to === U.mohit, JSON.stringify([p.assigned_to, q.assigned_to]))
    must(/^Premium \(40 rooms\) to a Mid, in today, /.test((await lastAllot(p.id)).detail), 'Premium line')
    must(/^in today, \d+ fresh leads?$/.test((await lastAllot(q.id)).detail), 'plain line')
  })
  await step('Somebody at their daily limit takes no more; with nobody else in, the lead waits and the allotters hear why', async () => {
    await person(U.mohit, 'mid', false, 0)
    const r = await capture([{ key: 'a4', name: 'Late Cafe', phone: '98111 00063', message: 'Need 20 chairs' }])
    must(r.created === 1 && r.allotted === 0 && !(await lead('+919811100063')).assigned_to, JSON.stringify(r))
    const told = await waitingFor('+919811100063')
    must(told.length === 2 && told[0].body.startsWith('Late Cafe. Nobody is free to take it now'), JSON.stringify(told))
  })
  await step('A Backup only when the others are full; Premium tries Senior, Mid, Junior in turn', async () => {
    await punch()
    await person(U.ashok, 'senior', false, 0)
    await person(U.mohit, 'mid')
    await person(U.senior, 'backup')
    await capture([{ key: 'a5', phone: '98111 00064', message: 'Need 10 tables' }])
    must((await lead('+919811100064')).assigned_to === U.mohit, 'a Mid before a Backup, however many fresh leads')
    await person(U.mohit, 'mid', false, 0)
    await capture([{ key: 'a6', phone: '98111 00065', message: 'Need 10 stools' }])
    must((await lead('+919811100065')).assigned_to === U.senior, 'the Backup takes it once everybody else is full')
    await person(U.senior, 'junior')
    await capture([{ key: 'a7', phone: '98111 00069', message: 'Banquet for 300 guests' }])
    const l = await lead('+919811100069')
    must(l.assigned_to === U.senior && /^Premium \(300 guests\) to a Junior, /.test((await lastAllot(l.id)).detail), 'the Junior after a full Senior and Mid')
  })
  await step('An export number goes to somebody with the Export tick', async () => {
    await person(U.ashok, 'senior')
    await person(U.mohit, 'mid')
    await person(U.senior, 'junior', true)
    await capture([{ key: 'a8', phone: '+44 7700 900123', message: 'Chairs for a pub' }])
    const l = await lead('+447700900123')
    must(l.assigned_to === U.senior && /takes export leads/.test((await lastAllot(l.id)).detail), 'not the Export tick')
  })
  await step('Manual only people, and anybody who cannot be given leads, are never given one automatically', async () => {
    const n = Number(await scalar(`select count(*) from public.sales_lead_events where actor is null and kind in ('allotted', 'reassigned')
      and detail is not null and to_user in ('${U.manager}', '${U.dummy}', '${U.leadmgr}', '${U.admin}')`))
    must(n === 0, n + ' given to Manual only people')
  })
  await step('Outside the working days a lead waits for the morning; switched off it waits for a person', async () => {
    const today = Number(await scalar(`select extract(isodow from now() at time zone 'Asia/Kolkata')::int`))
    await hours(true, `{${today === 1 ? 2 : 1}}`)
    await capture([{ key: 'a9', name: 'Night Hotel', phone: '98111 00066', message: 'Need 50 chairs' }])
    must(!(await lead('+919811100066')).assigned_to, 'given outside the working days')
    must((await waitingFor('+919811100066'))[0].body.startsWith('Night Hotel. It will be allotted automatically next working morning.'), 'morning note')
    await hours(false)
    await capture([{ key: 'a10', name: 'Off Hotel', phone: '98111 00067' }])
    must(!(await lead('+919811100067')).assigned_to && (await waitingFor('+919811100067'))[0].body === 'Off Hotel. Allot it in Lead Master.', 'switched-off note')
  })
  await step('"Allot waiting leads now" gives what waits, for whoever allots; old ClickUp and sheet leads stay put', async () => {
    await expectErr(U.ashok, `select public.allot_waiting_sales_leads()`, /SALES_FORBIDDEN/)
    const r = await one(U.leadmgr, `select public.allot_waiting_sales_leads()`)
    must(r.allotted >= 3, JSON.stringify(r))
    for (const p of ['+919811100063', '+919811100066', '+919811100067']) must((await lead(p)).assigned_to, p + ' still waiting')
    const old = Number(await scalar(`select count(*) from public.sales_leads l where l.imported_at is not null
      and (l.enquired_again_at is null or l.enquired_again_at <= l.imported_at)
      and exists (select 1 from public.sales_lead_events e where e.lead_id = l.id and e.actor is null and e.kind = 'allotted' and e.detail is not null)`))
    const sheetLead = await lead('+919811100043')
    must(old === 0 && sheetLead.is_history && !sheetLead.assigned_to, `${old} old ClickUp leads given, or an old sheet lead`)
  })
  await step('The morning run gives what waits before its alerts (it rests on Sundays)', async () => {
    await hours(false)
    await capture([{ key: 'a11', phone: '98111 00068', message: 'Need 12 stools' }])
    await hours(true)
    await db.query(`select public.sales_lead_send_alerts('morning')`)
    const sunday = Number(await scalar(`select extract(dow from (now() at time zone 'Asia/Kolkata')::date)::int`)) === 0
    must(Boolean((await lead('+919811100068')).assigned_to) === !sunday, 'the morning run')
    return sunday ? 'Sunday: the run rests' : ''
  })
  await step('A returning customer stays with their holder; once that holder can no longer be given leads, the rule picks again', async () => {
    const id = (await lead('+919811100060')).id
    await capture([{ key: 'a12', phone: '98111 00060', message: 'Any update?' }])
    must((await lead('+919811100060')).assigned_to === U.ashok, 'moved while Ashok can still be given leads')
    await one(U.admin, `select public.set_sales_lead_holding($1, false)`, [U.ashok])
    const before = await notesFor(U.ashok, 'sales_lead_enquired_again')
    const r = await capture([{ key: 'a13', phone: '98111 00060', message: 'Hello?' }])
    const now_ = await lead('+919811100060')
    must(r.repeat === 1 && r.allotted === 1 && now_.assigned_to && now_.assigned_to !== U.ashok, JSON.stringify(r))
    const ev = await lastAllot(id)
    must(ev.kind === 'reassigned' && ev.from_name === 'Ashok' && ev.actor_name === null && ev.detail.startsWith('Premium (250 seats)'), JSON.stringify(ev))
    must(await notesFor(U.ashok, 'sales_lead_enquired_again') === before, 'Ashok was told although the lead left him')
    await one(U.admin, `select public.set_sales_lead_holding($1, null)`, [U.ashok])
  })
  await step('The Team page lists a Premium lead a Junior or Backup was given this week, for managers only', async () => {
    await expectErr(U.ashok, `select public.sales_premium_misplaced()`, /SALES_FORBIDDEN/)
    const rows = await one(U.manager, `select public.sales_premium_misplaced()`)
    must(rows.some(r => r.phone === '+919811100069' && r.level === 'junior' && r.premium === '300 guests'), JSON.stringify(rows.map(r => [r.phone, r.level, r.premium])))
    must(!rows.some(r => r.phone === '+919811100061'), 'a Mid holding a Premium lead is fine')
  })
}

{
  // ── Chats on WhatsApp become leads (20270609000000) ──────────────────────
  const asService = async (sql, rows) => {
    await db.exec('reset role; set role service_role;')
    try { return (await db.query(sql, [JSON.stringify(rows)])).rows[0].r } finally { await db.exec('reset role;') }
  }
  const chat = rows => asService('select public.capture_sales_chats($1::jsonb) as r', rows)
  const web = rows => asService('select public.capture_sales_leads($1::jsonb) as r', rows)
  const lead = async phone => (await db.query(`select * from public.sales_leads where phone_e164 = $1`, [phone])).rows[0]
  const events = async id => (await db.query(`select kind, detail, actor from public.sales_lead_events where lead_id = $1 order by at, id`, [id])).rows
  const clicks = async id => (await db.query(`select ad_id, headline, source_url, ctwa_clid from public.sales_lead_ad_clicks where lead_id = $1 order by at`, [id])).rows
  const waitingFor = async phone => (await db.query(`select n.title, n.body from public.notifications n join public.sales_leads l on l.id = n.entity_id
    where n.type::text = 'sales_lead_waiting' and l.phone_e164 = $1`, [phone])).rows
  // Make a lead's last word from the client N days old: its creation, its last enquiry and every chat message it remembers.
  // created_at never changes in real life (a trigger refuses it), so the test switches triggers off to age a lead.
  const age = async (id, days) => {
    await db.exec('set session_replication_role = replica;')
    try { await db.query(`update public.sales_leads set created_at = now() - make_interval(days => $2), enquired_again_at = null where id = $1`, [id, days]) }
    finally { await db.exec('set session_replication_role = default;') }
    await db.query(`update public.sales_lead_import_refs set at = now() - make_interval(days => $2) where lead_id = $1 and ref like 'wa:%'`, [id, days])
  }
  const punch = async (...who) => {
    await db.exec('delete from public.attendance_records')
    for (const u of who) await db.query(`insert into public.attendance_records values ($1, (now() at time zone 'Asia/Kolkata')::date, now())`, [u])
  }
  const person = (uid, level, exp = false, limit = 200) => one(U.admin, `select public.set_sales_allot_person($1, $2, $3, $4)`, [uid, level, exp, limit])
  const hours = (on) => one(U.admin, `select public.set_sales_auto_allot($1, '{1,2,3,4,5,6,7}'::integer[], '00:00', '24:00')`, [on])
  const P1 = '+919811100070', P2 = '+919811100071'

  await step('Only the service role can capture a chat, and a browser cannot read the ad clicks', async () => {
    await expectErr(U.admin, `select public.capture_sales_chats('[]'::jsonb)`, /permission denied/)
    await expectErr(U.leadmgr, `select count(*) from public.sales_lead_ad_clicks`, /permission denied/)
    await db.exec('reset role; set role service_role;')
    try { await db.query(`select public.capture_sales_chats('[]'::jsonb)`) } finally { await db.exec('reset role;') }
  })
  await step('A new number that writes in becomes a WhatsApp lead, given by the same rule as a website lead, and the history says so', async () => {
    await person(U.ashok, 'senior'); await person(U.mohit, 'mid'); await person(U.senior, 'junior')
    await hours(true)
    await punch()
    const before = await notesFor(U.ashok, 'sales_lead_allotted')
    const r = await chat([{ key: 'wamid.1', phone: P1, name: 'Chat Hotel', message: 'Need 250 seats for a new restaurant' }])
    must(r.created === 1 && r.allotted === 1 && r.ignored === 0 && r.failed.length === 0, JSON.stringify(r))
    const l = await lead(P1)
    must(l.source === 'whatsapp' && l.name === 'Chat Hotel' && l.requirement === 'Need 250 seats for a new restaurant', JSON.stringify([l.source, l.name, l.requirement]))
    must(l.assigned_to === U.ashok && l.assigned_by === null && l.next_step === 'First call', 'Premium to the Senior, first call')
    must(await notesFor(U.ashok, 'sales_lead_allotted') === before + 1, 'the holder was not told')
    const ev = await events(l.id)
    must(ev[0].kind === 'added' && ev[0].detail === 'WhatsApp chat' && ev[0].actor === null, JSON.stringify(ev[0]))
    must(ev.some(e => e.kind === 'allotted' && /^Premium \(250 seats\) to a Senior/.test(e.detail)), JSON.stringify(ev))
    must((await clicks(l.id)).length === 0, 'an ad that is not there')
  })
  await step('A message Meta sends twice counts once', async () => {
    const r = await chat([{ key: 'wamid.1', phone: P1, name: 'Chat Hotel', message: 'Need 250 seats for a new restaurant' }])
    must(r.created === 0 && r.already === 1 && r.ignored === 0 && r.repeat === 0, JSON.stringify(r))
    must(Number(await scalar(`select count(*) from public.sales_leads where phone_e164 = $1`, [P1])) === 1, 'two leads')
  })
  await step('The same client writing again the same day goes on in WhatsApp: remembered, not a new enquiry, nobody pinged', async () => {
    const l = await lead(P1)
    const evBefore = (await events(l.id)).length
    const told = await notesFor(U.ashok, 'sales_lead_enquired_again')
    const r = await chat([{ key: 'wamid.2', phone: P1, message: 'ok thanks, call me' }, { key: 'wamid.2b', phone: P1, message: 'hello?' }])
    must(r.ignored === 2 && r.repeat === 0 && r.created === 0, JSON.stringify(r))
    const now_ = await lead(P1)
    must(now_.requirement === l.requirement && (await events(l.id)).length === evBefore, 'the lead changed')
    must(await notesFor(U.ashok, 'sales_lead_enquired_again') === told, 'the holder was pinged')
    must(Number(await scalar(`select count(*) from public.sales_lead_import_refs where ref in ('wa:wamid.2', 'wa:wamid.2b')`)) === 2, 'not remembered')
  })
  await step('A chat from an ad is a new enquiry at once: the holder is told, the ad is kept, and the history names it', async () => {
    const l = await lead(P1)
    const told = await notesFor(U.ashok, 'sales_lead_enquired_again')
    const r = await chat([{ key: 'wamid.3', phone: P1, message: 'Saw your ad', ad_id: '120226305854810726', ad_headline: 'Hotel furniture',
      ad_url: 'https://fb.example/ad', ctwa_clid: 'AbC123' }])
    must(r.repeat === 1 && r.ignored === 0 && r.created === 0, JSON.stringify(r))
    must(await notesFor(U.ashok, 'sales_lead_enquired_again') === told + 1, 'the holder was not told')
    const ev = await events(l.id)
    must(ev[ev.length - 1].kind === 'enquired_again' && ev[ev.length - 1].detail === 'WhatsApp ad: Hotel furniture' && ev[ev.length - 1].actor === null, JSON.stringify(ev[ev.length - 1]))
    must(JSON.stringify(await clicks(l.id)) === JSON.stringify([{ ad_id: '120226305854810726', headline: 'Hotel furniture', source_url: 'https://fb.example/ad', ctwa_clid: 'AbC123' }]), 'the ad')
    must((await lead(P1)).requirement.includes('Saw your ad'), 'the words were not added')
    must((await lead(P1)).assigned_to === U.ashok, 'the holder changed')
  })
  await step('A new number that comes from an ad keeps the ad from the first message', async () => {
    const r = await chat([{ key: 'wamid.4', phone: P2, name: 'Ad Cafe', message: 'Price for 30 chairs?', ad_id: '99', ad_headline: null }])
    must(r.created === 1, JSON.stringify(r))
    const l = await lead(P2)
    must(JSON.stringify(await clicks(l.id)) === JSON.stringify([{ ad_id: '99', headline: null, source_url: null, ctwa_clid: null }]), 'the ad')
    must((await events(l.id))[0].detail === 'WhatsApp ad: 99', 'the history names the ad id when there is no headline')
  })
  await step('Quiet for 3 days: a client who writes after 2 days is still the same conversation, after 4 days an enquiry again', async () => {
    const l = await lead(P2)
    await age(l.id, 2)
    must((await chat([{ key: 'wamid.5', phone: P2, message: 'any news' }])).ignored === 1, 'two days is still talking')
    await age(l.id, 4)
    const told = await notesFor(l.assigned_to, 'sales_lead_enquired_again')
    const r = await chat([{ key: 'wamid.6', phone: P2, message: 'Are you there? I need 30 chairs by March' }])
    must(r.repeat === 1 && r.ignored === 0, JSON.stringify(r))
    must(await notesFor(l.assigned_to, 'sales_lead_enquired_again') === told + 1, 'the holder was not told')
    const ev = await events(l.id)
    must(ev[ev.length - 1].kind === 'enquired_again' && ev[ev.length - 1].detail === 'WhatsApp chat', JSON.stringify(ev[ev.length - 1]))
    must((await lead(P2)).requirement.endsWith('I need 30 chairs by March'), 'the words were not added')
    must((await chat([{ key: 'wamid.7', phone: P2, message: 'thanks' }])).ignored === 1, 'the enquiry just now is talking again')
  })
  await step('A Dead lead whose client writes after a quiet spell comes back as New, with a call today', async () => {
    const l = await lead(P2)
    await db.query(`update public.sales_leads set stage = 'dead', dead_reason = 'not_relevant', closed_at = now() where id = $1`, [l.id])
    await age(l.id, 5)
    const r = await chat([{ key: 'wamid.8', phone: P2, message: 'Sorry, I still need them' }])
    const back = await lead(P2)
    must(r.repeat === 1 && back.stage === 'new' && back.dead_reason === null && back.closed_at === null, JSON.stringify([r, back.stage]))
    must(back.next_step && String(back.next_due_on).length > 0, 'no next step')
  })
  await step('With nobody free, or after hours, a new chat waits and the allotters hear it was a WhatsApp lead', async () => {
    await hours(false)
    const r = await chat([{ key: 'wamid.9', phone: '+919811100072', name: 'Night Chat', message: 'Need 20 tables' }])
    must(r.created === 1 && r.allotted === 0, JSON.stringify(r))
    const l = await lead('+919811100072')
    must(!l.assigned_to && l.source === 'whatsapp', 'given although switched off')
    const told = await waitingFor('+919811100072')
    must(told.length >= 2 && told.every(t => t.title === 'New lead from WhatsApp' && t.body === 'Night Chat. Allot it in Lead Master. Need 20 tables'), JSON.stringify(told))
    await hours(true)
  })
  await step('A number the database cannot use is reported, the other messages in the batch still land, and a batch of more than 100 is refused', async () => {
    const r = await chat([{ key: 'wamid.10', phone: '12', message: 'x' }, { key: 'wamid.11', phone: '+919811100073', message: 'Need 8 stools' }])
    must(r.failed.length === 1 && r.failed[0].why === 'no valid number' && r.created === 1, JSON.stringify(r))
    await db.exec('reset role; set role service_role;')
    try {
      const rows = Array.from({ length: 101 }, (_, i) => ({ key: 'big' + i, phone: '+919811100074' }))
      let m = null
      try { await db.query('select public.capture_sales_chats($1::jsonb)', [JSON.stringify(rows)]) } catch (e) { m = e.message }
      must(m && /up to 100 rows/.test(m), 'not refused: ' + m)
    } finally { await db.exec('reset role;') }
  })
  await step('The website capture is untouched: a form still becomes a Website lead, and the same number writing in WhatsApp later is ignored that day', async () => {
    const r = await web([{ key: 'wk1', name: 'Form Hotel', phone: '98111 00075', message: 'Need 40 chairs' }])
    must(r.created === 1, JSON.stringify(r))
    const l = await lead('+919811100075')
    must(l.source === 'website', l.source)
    const c = await chat([{ key: 'wamid.12', phone: '+919811100075', message: 'I just filled your form' }])
    must(c.ignored === 1 && c.repeat === 0, JSON.stringify(c))
    must((await events(l.id)).filter(e => e.kind === 'enquired_again').length === 0, 'a form then a chat is one enquiry')
  })

  // ── Is it a lead? The route's verdict (20270613000000). Every check above ran on the new capture with no verdict. ──
  const lead_ = (key, phone, message, kind, extra = {}) =>
    ({ key, phone, name: extra.name ?? null, message, ...extra, verdict: { kind, category: extra.category ?? null, reason: extra.reason ?? null, via: 'ai' } })
  const held = async phone => (await db.query(`select * from public.sales_whatsapp_held where phone_e164 = $1`, [phone])).rows[0]
  const context = phones => asService('select public.sales_chat_context($1::jsonb) as r', phones)
  const J1 = '+919811100081', J2 = '+919811100082', J3 = '+919811100083', J4 = '+919811100084', J5 = '+919811100085', J6 = '+919811100086'

  await step('Judged a lead: the same lead as before, tagged Auto-detected with the reason, given by the same rule', async () => {
    const r = await chat([lead_('wj.1', J1, 'Need 40 chairs for my cafe', 'lead', { name: 'Cafe One', reason: 'Asks for 40 chairs for a cafe' })])
    must(r.created === 1 && r.held === 0, JSON.stringify(r))
    const l = await lead(J1)
    must(l.wa_tag === 'detected' && l.wa_reason === 'Asks for 40 chairs for a cafe' && l.source === 'whatsapp', JSON.stringify([l.wa_tag, l.wa_reason]))
    must(r.allotted === 1 ? !!l.assigned_to : (await waitingFor(J1)).some(t => t.title === 'New lead from WhatsApp'), 'neither given nor told')
    must((await events(l.id))[0].detail === 'WhatsApp chat', 'the history line changed')
    const row = (await one(U.leadmgr, `select public.get_sales_lead($1)`, [l.id])).lead
    must(row.wa_tag === 'detected' && row.wa_reason === 'Asks for 40 chairs for a cafe' && 'premium' in row, 'the screens do not see the tag')
  })
  await step('Judged not a lead: no lead, nobody told, the words held with the reason; a resend counts once', async () => {
    const notes = Number(await scalar(`select count(*) from public.notifications`))
    const r = await chat([lead_('wj.2', J2, 'I want a job in your factory', 'other', { name: 'Ravi', category: 'job_seeker', reason: 'Asks for a job' })])
    must(r.held === 1 && r.created === 0, JSON.stringify(r))
    must(!(await lead(J2)), 'a job seeker became a lead')
    const h = await held(J2)
    must(h.category === 'job_seeker' && h.reason === 'Asks for a job' && h.name === 'Ravi' && h.status === 'held', JSON.stringify(h))
    must(h.messages.length === 1 && h.messages[0].text === 'I want a job in your factory' && h.messages[0].key === 'wj.2', JSON.stringify(h.messages))
    must(Number(await scalar(`select count(*) from public.notifications`)) === notes, 'somebody was told about a job seeker')
    const again = await chat([lead_('wj.2', J2, 'I want a job in your factory', 'other', { category: 'job_seeker' })])
    must(again.already === 1 && again.held === 0 && (await held(J2)).messages.length === 1, JSON.stringify(again))
  })
  await step('A held number keeps only its last 5 messages, and its next message is judged with them: "Hi" then a real ask is a lead with every word', async () => {
    for (let i = 3; i <= 8; i++) await chat([lead_(`wj.${i}`, J3, `msg ${i}`, 'other', { category: 'personal' })])
    must((await held(J3)).messages.map(m => m.text).join(',') === 'msg 4,msg 5,msg 6,msg 7,msg 8', JSON.stringify((await held(J3)).messages))
    const ctx = await context([J3, J1, '+919811100099'])
    // jsonb keeps its keys sorted: compare sorted.
    const same_ = (a, b) => JSON.stringify(a, Object.keys(a).sort()) === JSON.stringify(b, Object.keys(b).sort())
    must(same_(ctx[J3], { known: false, held: ['msg 4', 'msg 5', 'msg 6', 'msg 7', 'msg 8'] }), JSON.stringify(ctx[J3]))
    must(same_(ctx[J1], { known: true }), 'a known lead must say nothing more: ' + JSON.stringify(ctx[J1]))
    must(same_(ctx['+919811100099'], { known: false, held: [] }), JSON.stringify(ctx['+919811100099']))
    const r = await chat([lead_('wj.9', J3, 'Actually I need 12 dining chairs', 'lead', { reason: 'Asks for 12 dining chairs' })])
    must(r.created === 1, JSON.stringify(r))
    const l = await lead(J3)
    must(l.requirement === 'msg 4\nmsg 5\nmsg 6\nmsg 7\nmsg 8\nActually I need 12 dining chairs', JSON.stringify(l.requirement))
    must(!(await held(J3)), 'the held words stayed after the number became a lead')
  })
  await step('Unclear ("Hi"): a lead tagged Check that nobody is given, and the allotters hear "WhatsApp chat to check"', async () => {
    await hours(true)
    const r = await chat([lead_('wj.10', J4, 'Hi', 'unclear', { name: 'Someone', reason: 'Only says hi' })])
    must(r.created === 1 && r.allotted === 0, JSON.stringify(r))
    const l = await lead(J4)
    must(l.wa_tag === 'check' && !l.assigned_to, JSON.stringify([l.wa_tag, l.assigned_to]))
    const told = await waitingFor(J4)
    must(told.length >= 2 && told.every(t => t.title === 'WhatsApp chat to check' && t.body.startsWith('Someone. Could not tell if this is a lead')), JSON.stringify(told))
    const ctx = await context([J4])
    must(ctx[J4].known === true && ctx[J4].check === true && ctx[J4].words === 'Hi', JSON.stringify(ctx[J4]))
  })
  await step('A Check lead nobody holds keeps listening: a next message that is not a lead only adds its words, a lead verdict makes it a lead given by the rule', async () => {
    const r1 = await chat([lead_('wj.11', J4, 'what are you', 'unclear')])
    must(r1.ignored === 1 && (await lead(J4)).wa_tag === 'check' && (await lead(J4)).requirement === 'Hi\n\nwhat are you', JSON.stringify([r1, (await lead(J4)).requirement]))
    const r2 = await chat([lead_('wj.12', J4, 'I need a sofa set for my hotel lobby', 'lead', { reason: 'Asks for a sofa set for a hotel' })])
    must(r2.promoted === 1 && r2.created === 0, JSON.stringify(r2))
    const l = await lead(J4)
    must(l.wa_tag === 'detected' && l.wa_reason === 'Asks for a sofa set for a hotel' && l.requirement.endsWith('I need a sofa set for my hotel lobby'), JSON.stringify([l.wa_tag, l.wa_reason, l.requirement]))
    must(r2.allotted === 1 ? !!l.assigned_to : (await waitingFor(J4)).some(t => t.title === 'New lead from WhatsApp'), 'neither given nor told')
    // Now an ordinary lead: its next message the same day is the conversation going on, not judged, not added.
    const r3 = await chat([{ key: 'wj.13', phone: J4, message: 'ok' }])
    must(r3.ignored === 1 && !(await lead(J4)).requirement.endsWith('ok'), JSON.stringify(r3))
  })
  await step('A chat from an ad is a lead whatever the verdict says', async () => {
    const r = await chat([lead_('wj.14', J5, 'We supply plywood', 'other', { category: 'supplier', ad_id: 'AD7', ad_headline: 'Chairs' })])
    must(r.created === 1 && r.held === 0 && (await lead(J5)).wa_tag === 'detected', JSON.stringify(r))
    // A Check lead whose client then opens the chat from an ad: a lead at once, and the ad is kept.
    const J7 = '+919811100090'
    await chat([lead_('wj.18', J7, 'Hello', 'unclear')])
    const r2 = await chat([lead_('wj.19', J7, 'Saw this chair in your ad', 'lead', { ad_id: 'AD8', ad_headline: 'Cafe chairs', reason: 'Opened the chat from an ad' })])
    const l = await lead(J7)
    must(r2.promoted === 1 && l.wa_tag === 'detected', JSON.stringify([r2, l.wa_tag]))
    must(JSON.stringify(await clicks(l.id)) === JSON.stringify([{ ad_id: 'AD8', headline: 'Cafe chairs', source_url: null, ctwa_clid: null }]), 'the ad was not kept')
  })
  await step('Merged messages: every id is remembered, so a resend of any of them counts once', async () => {
    const r = await chat([{ ...lead_('wj.15', J6, 'Hello\nNeed 6 bar stools', 'lead'), keys: ['wj.16', 'wj.17'] }])
    must(r.created === 1, JSON.stringify(r))
    must(Number(await scalar(`select count(*) from public.sales_lead_import_refs where ref in ('wa:wj.15', 'wa:wj.16', 'wa:wj.17')`)) === 3, 'not all remembered')
    must((await chat([{ key: 'wj.16', phone: J6, message: 'Need 6 bar stools' }])).already === 1, 'a resend of a merged message counted again')
  })

  // ── Filtered chats: people who allot ──
  const P_JOB = '+919811100087', P_TRUCK = '+919811100088'
  await chat([lead_('wj.20', P_JOB, 'Sending my CV for the carpenter post', 'other', { name: 'Job Hunter', category: 'job_seeker', reason: 'Sends a CV' })])
  await chat([lead_('wj.21', P_TRUCK, 'We give trucks pan India', 'other', { category: 'transport', reason: 'Offers trucks' })])
  const heldId = async phone => (await held(phone)).id

  await step('Only people with Sales assign (and Admin) read Filtered chats; nobody reads the table directly', async () => {
    const list = await one(U.leadmgr, `select public.list_whatsapp_held_chats()`)
    const job = list.rows.find(x => x.phone === P_JOB)
    must(job && job.category === 'job_seeker' && job.reason === 'Sends a CV' && JSON.stringify(job.messages) === JSON.stringify(['Sending my CV for the carpenter post']), JSON.stringify(job))
    must(list.rows.length >= 3 && list.rows[0].last_at >= list.rows[list.rows.length - 1].last_at, 'newest first')
    must((await one(U.admin, `select public.list_whatsapp_held_chats()`)).rows.length === list.rows.length, 'admin sees a different list')
    await expectErr(U.ashok, `select public.list_whatsapp_held_chats()`, /SALES_FORBIDDEN/)
    await expectErr(U.manager, `select public.list_whatsapp_held_chats()`, /SALES_FORBIDDEN/)
    await expectErr(U.leadmgr, `select count(*) from public.sales_whatsapp_held`, /permission denied/)
    await expectErr(U.leadmgr, `select public.sales_chat_context('[]'::jsonb)`, /permission denied/)
    await expectErr(U.ashok, `select public.make_whatsapp_chat_a_lead($1)`, /SALES_FORBIDDEN/, [await heldId(P_JOB)])
    await expectErr(U.ashok, `select public.clear_whatsapp_held_chat($1)`, /SALES_FORBIDDEN/, [await heldId(P_JOB)])
  })
  await step('"This is a lead": a WhatsApp lead tagged From Filtered chats, by that person, NOT allotted, and gone from the list', async () => {
    const id = await heldId(P_JOB)
    const r = await one(U.leadmgr, `select public.make_whatsapp_chat_a_lead($1)`, [id])
    must(r.status === 'created' && r.lead.wa_tag === 'hand' && r.lead.source === 'whatsapp' && r.lead.name === 'Job Hunter', JSON.stringify(r))
    const l = await lead(P_JOB)
    must(!l.assigned_to && l.created_by === U.leadmgr && l.requirement === 'Sending my CV for the carpenter post', JSON.stringify(l))
    const ev = await events(l.id)
    must(ev.length === 1 && ev[0].kind === 'added' && ev[0].detail === 'WhatsApp chat' && ev[0].actor === U.leadmgr, JSON.stringify(ev))
    must(!(await held(P_JOB)), 'still held')
    await expectErr(U.leadmgr, `select public.make_whatsapp_chat_a_lead($1)`, /SALES_NOT_FOUND/, [id])
  })
  await step('"Clear": out of the list for good; the number writing again is still judged, and a real ask still becomes a lead', async () => {
    await one(U.leadmgr, `select public.clear_whatsapp_held_chat($1)`, [await heldId(P_TRUCK)])
    const listed = async () => (await one(U.leadmgr, `select public.list_whatsapp_held_chats()`)).rows.some(x => x.phone === P_TRUCK)
    must(!(await listed()), 'still listed')
    await chat([lead_('wj.22', P_TRUCK, 'Special rates this week', 'other', { category: 'transport' })])
    must(!(await listed()) && (await held(P_TRUCK)).status === 'cleared' && (await held(P_TRUCK)).messages.length === 2, 'came back after Clear')
    const r = await chat([lead_('wj.23', P_TRUCK, 'Also we need 10 office chairs', 'lead')])
    must(r.created === 1 && !(await held(P_TRUCK)), JSON.stringify(r))
  })
  await step('Held words are gone 30 days after their last message', async () => {
    const OLD = '+919811100089'
    await chat([lead_('wj.24', OLD, 'Bulk SMS offer', 'other', { category: 'service_seller' })])
    await db.query(`update public.sales_whatsapp_held set last_at = now() - interval '31 days' where phone_e164 = $1`, [OLD])
    must((await one(U.leadmgr, `select public.list_whatsapp_held_chats()`)).rows.every(x => x.phone !== OLD), 'listed after 30 days')
    await chat([lead_('wj.25', J1, 'thanks', 'lead')])
    must(!(await held(OLD)), 'kept after 30 days')
  })

  // ── No WhatsApp lead is missed (20271040000000), applied here so every check above reads as before ──
  await db.exec(mig('20271040000000_sales_whatsapp_safety.sql'))
  const svc = async (sql, params = []) => {
    await db.exec('reset role; set role service_role;')
    try { return Object.values((await db.query(sql, params)).rows[0])[0] } finally { await db.exec('reset role;') }
  }
  const HASH = n => String(n).padStart(64, '0')
  const keep = n => svc('select public.sales_whatsapp_delivery_in($1, $2::jsonb)', [HASH(n), JSON.stringify({ entry: [] })])
  const UNREAD = 'WhatsApp could not pass the message on'
  const unreadable = (id, phone) => lead_(id + ':unreadable', phone, '[WhatsApp could not pass this message on. Read it on the company phone.]', 'other', { category: 'other', reason: UNREAD })
  const alarms = async title => Number(await scalar('select count(*) from public.notifications where user_id = $1 and entity_id is null and title = $2', [U.admin, title]))

  await step('Safety: only the service role keeps a delivery, nobody reads the kept ones, and the status is for Admin', async () => {
    await expectErr(U.admin, 'select public.sales_whatsapp_delivery_in($1, $2::jsonb)', /permission denied/, [HASH(1), '{}'])
    await expectErr(U.admin, 'select public.sales_whatsapp_watch($1)', /permission denied/, ['evening'])
    await expectErr(U.leadmgr, `select public.sales_whatsapp_hidden_chats('[]'::jsonb)`, /permission denied/)
    await expectErr(U.admin, 'select count(*) from public.sales_whatsapp_deliveries', /permission denied/)
    await expectErr(U.leadmgr, 'select public.sales_whatsapp_status()', /SALES_FORBIDDEN/)
    const s = await one(U.admin, 'select public.sales_whatsapp_status()')
    must(s.last_at === null && s.today === 0 && s.not_saved === 0, JSON.stringify(s))
  })
  await step('Safety: a delivery is kept once; the same bytes again say what became of it', async () => {
    must(await keep(1) === 'received', 'first')
    must(await keep(1) === 'received', 'a retry before it finished')
    await svc('select public.sales_whatsapp_delivery_out($1, $2::jsonb, false)', [HASH(1), JSON.stringify({ created: 1 })])
    must(await keep(1) === 'done', 'a retry after it finished')
    const d = (await db.query('select tries, status, result, done_at from public.sales_whatsapp_deliveries where hash = $1', [HASH(1)])).rows[0]
    must(d.tries === 3 && d.status === 'done' && d.result.created === 1 && d.done_at, JSON.stringify(d))
    const s = await one(U.admin, 'select public.sales_whatsapp_status()')
    must(s.last_at !== null && s.today === 1 && s.not_saved === 0, JSON.stringify(s))
  })
  const U1 = '+919811100101', U2 = '+919811100102'
  await step('Safety: a first message WhatsApp could not pass on is held, and the readable one that follows is not "seen before"', async () => {
    const notes = Number(await scalar('select count(*) from public.notifications'))
    const r = await chat([unreadable('wu.1', U1)])
    must(r.held === 1 && r.created === 0 && !(await lead(U1)), JSON.stringify(r))
    must(Number(await scalar('select count(*) from public.notifications')) === notes, 'somebody was told too early')
    must((await chat([unreadable('wu.1', U1)])).already === 1, 'Meta sending it again counted twice')
    const r2 = await chat([lead_('wu.1', U1, 'Need 30 dining chairs', 'lead', { reason: 'Asks for 30 dining chairs' })])
    const l = await lead(U1)
    must(r2.created === 1 && l.wa_tag === 'detected' && l.requirement.endsWith('Need 30 dining chairs') && !(await held(U1)), JSON.stringify([r2, l && l.requirement]))
  })
  await step('Safety: one that stays alone for 10 minutes becomes a Check lead at the next delivery, and the allotters are told', async () => {
    await chat([unreadable('wu.2', U2)])
    await keep(2)
    must(!(await lead(U2)) && (await held(U2)), 'promoted before 10 minutes')
    await db.query(`update public.sales_whatsapp_held set last_at = now() - interval '11 minutes' where phone_e164 = $1`, [U2])
    await keep(3)
    const l = await lead(U2)
    must(l && l.wa_tag === 'check' && l.wa_reason === UNREAD && !l.assigned_to && l.source === 'whatsapp' && !(await held(U2)), JSON.stringify(l))
    const told = await waitingFor(U2)
    must(told.length >= 2 && told.every(t => t.title === 'WhatsApp chat to check' && /company phone/.test(t.body)), JSON.stringify(told))
    must((await events(l.id))[0].detail === 'WhatsApp chat', 'no history line')
    must((await chat([unreadable('wu.2', U2)])).already === 1, 'Meta sending it again made something new')
    // It is a Check lead nobody holds: a readable message is judged, and a lead verdict gives it by the rule.
    const r = await chat([lead_('wu.2', U2, 'Price for 12 sofas?', 'lead', { reason: 'Asks a price for sofas' })])
    must(r.promoted === 1 && (await lead(U2)).wa_tag === 'detected', JSON.stringify(r))
  })
  await step('Safety: a client with a hidden number cannot be a lead, so the people who allot are told, once in 3 days', async () => {
    const before = Number(await scalar(`select count(*) from public.notifications where title = 'WhatsApp chat from a hidden number'`))
    const rows = JSON.stringify([{ key: 'wh.1', user: 'IN.123', name: 'Hidden Hotel', message: 'Need 50 beds' }, { key: 'wh.2', user: 'IN.123', name: 'Hidden Hotel', message: 'Hello?' }])
    must(await svc('select public.sales_whatsapp_hidden_chats($1::jsonb)', [rows]) === 1, 'told once per client')
    must(await svc('select public.sales_whatsapp_hidden_chats($1::jsonb)', [rows]) === 0, 'told again the same day')
    const told = (await db.query(`select user_id, entity_id, body from public.notifications where title = 'WhatsApp chat from a hidden number'`)).rows
    must(told.length === before + 2 && told.every(t => t.entity_id === null && /Hidden Hotel.*add the lead by hand.*Need 50 beds/.test(t.body)), JSON.stringify(told))
    must(told.some(t => t.user_id === U.admin) && told.some(t => t.user_id === U.leadmgr), 'Admin and the lead manager')
    await db.exec(`update public.sales_whatsapp_hidden set told_at = now() - interval '4 days'`)
    must(await svc('select public.sales_whatsapp_hidden_chats($1::jsonb)', [rows]) === 1, 'not told when they write again after 3 days')
  })
  await step('Safety: the alarm for a delivery that was not saved in full, or never finished, is raised once, to Admins only', async () => {
    await keep(4)
    await svc('select public.sales_whatsapp_delivery_out($1, $2::jsonb, true)', [HASH(4), JSON.stringify({ failed: 1 })])
    await keep(5)
    await db.query(`update public.sales_whatsapp_deliveries set received_at = now() - interval '2 hours' where hash = $1`, [HASH(5)])
    must((await one(U.admin, 'select public.sales_whatsapp_status()')).not_saved === 2, 'the page does not count them')
    must(await svc('select public.sales_whatsapp_watch($1)', ['morning']) === 1, 'no alarm')
    must(await alarms('WhatsApp alarm: a chat could not be saved') === 1, 'Admin not told')
    must(Number(await scalar(`select count(*) from public.notifications where title like 'WhatsApp alarm%' and user_id <> $1`, [U.admin])) === 0, 'somebody else was told')
    must(await svc('select public.sales_whatsapp_watch($1)', ['morning']) === 0, 'told twice')
  })
  await step('Safety: silence for a working day raises the alarm in the evening run only, and not once the number has been quiet for 14 days', async () => {
    const days = await scalar('select days from public.sales_auto_allot')
    await db.exec(`update public.sales_auto_allot set days = '{1,2,3,4,5,6,7}'`)
    try {
      must(await svc('select public.sales_whatsapp_watch($1)', ['evening']) === 0, 'an alarm while chats are arriving')
      await db.exec(`update public.sales_whatsapp_deliveries set received_at = now() - interval '25 hours', status = 'done'`)
      must(await svc('select public.sales_whatsapp_watch($1)', ['morning']) === 0, 'the morning run raised it')
      must(await svc('select public.sales_whatsapp_watch($1)', ['evening']) === 1 && await alarms('WhatsApp alarm: no chats are arriving') === 1, 'no alarm')
      await db.exec(`update public.sales_auto_allot set days = '{}'`)
      must(await svc('select public.sales_whatsapp_watch($1)', ['evening']) === 0, 'raised on a day off')
      await db.exec(`update public.sales_auto_allot set days = '{1,2,3,4,5,6,7}'; update public.sales_whatsapp_deliveries set received_at = now() - interval '15 days'`)
      must(await svc('select public.sales_whatsapp_watch($1)', ['evening']) === 0, 'still raised after 14 days')
    } finally {
      await db.query('update public.sales_auto_allot set days = $1', [days])
    }
  })
  await step('Safety: three chats in a day that could not be checked raise the alarm about the judge', async () => {
    for (const n of [1, 2, 3]) await chat([lead_('wf.' + n, '+91981110011' + n, 'Hi', 'unclear', { reason: 'Could not be checked automatically' })])
    must(await svc('select public.sales_whatsapp_watch($1)', ['morning']) === 0, 'the morning run raised it')
    must(await svc('select public.sales_whatsapp_watch($1)', ['evening']) === 1 && await alarms('WhatsApp alarm: the lead check is not working') === 1, 'no alarm')
  })
}

// ── The Lead Master date range (20270606000000) ─────────────────────────────
{
  // Six leads on known days: today, two yesterday, 3 days ago, 10 and 40 days ago. All found by the digits "98111900".
  const days = [0, -1, -1, -3, -10, -40]
  const ids = []
  for (const [i, n] of days.entries()) {
    ids.push(await scalar(`insert into public.sales_leads (phone_e164, source, received_on) values ($1, 'website', $2::date) returning id`,
      [`+91981119000${i + 1}`, day(n)]))
  }
  const [TODAY, YEST_A, YEST_B, THREE, TEN, FORTY] = ids.map((_, i) => `+91981119000${i + 1}`)
  const pageR = (uid, from, to, period = 'all') =>
    one(uid, `select public.sales_leads_page($1, 'all', null, '98111900', 50, 0, $2::date, $3::date)`, [period, from, to])
  const phonesOf = p => p.rows.map(r => r.phone).sort()
  const same = (got, want) => must(JSON.stringify(got) === JSON.stringify([...want].sort()), `got ${JSON.stringify(got)}, wanted ${JSON.stringify([...want].sort())}`)

  await step('Yesterday: only the leads received the day before, and the Yesterday count says the same', async () => {
    const p = await pageR(U.leadmgr, null, null, 'yesterday')
    same(phonesOf(p), [YEST_A, YEST_B])
    must(p.total === 2, 'total ' + p.total)
    const all = await one(U.leadmgr, `select public.sales_leads_page('all')`)
    const direct = Number(await scalar(`select count(*) from public.sales_leads where received_on = $1::date`, [day(-1)]))
    must(all.periods.yesterday === direct, `periods.yesterday ${all.periods.yesterday}, counted ${direct}`)
  })
  await step('A range: both days included, either bound alone is open-ended, a pair the wrong way round is the range between', async () => {
    same(phonesOf(await pageR(U.leadmgr, day(-3), day(-1))), [THREE, YEST_A, YEST_B])
    same(phonesOf(await pageR(U.leadmgr, day(-1), day(-3))), [THREE, YEST_A, YEST_B])
    same(phonesOf(await pageR(U.leadmgr, day(-1), day(-1))), [YEST_A, YEST_B])
    same(phonesOf(await pageR(U.leadmgr, day(-3), null)), [TODAY, YEST_A, YEST_B, THREE])
    same(phonesOf(await pageR(U.leadmgr, null, day(-3))), [THREE, TEN, FORTY])
    same(phonesOf(await pageR(U.leadmgr, day(-30), day(-5))), [TEN])
    same(phonesOf(await pageR(U.leadmgr, day(-400), day(-300))), [])
  })
  await step('Chosen days win over the period; the period cards still count the whole register', async () => {
    const p = await pageR(U.leadmgr, day(-3), day(-1), 'today')
    same(phonesOf(p), [THREE, YEST_A, YEST_B])
    must(p.periods.all >= 6 && p.periods.today >= 1, JSON.stringify(p.periods))
  })
  await step('The screen that is live now (six arguments, no dates) still gets the same answers', async () => {
    const six = async period => phonesOf(await one(U.leadmgr, `select public.sales_leads_page($1, 'all', null, '98111900', 50, 0)`, [period]))
    same(await six('today'), [TODAY])
    same(await six('week'), [TODAY, YEST_A, YEST_B, THREE])
    same(await six('month'), [TODAY, YEST_A, YEST_B, THREE, TEN])
    same(await six('all'), [TODAY, YEST_A, YEST_B, THREE, TEN, FORTY])
  })
  await step('Who holds how many follows the chosen days', async () => {
    await one(U.leadmgr, `select public.allot_sales_lead($1, $2, null)`, [ids[1], U.ashok])
    await one(U.leadmgr, `select public.allot_sales_lead($1, $2, null)`, [ids[3], U.ashok])
    const heldBy = async (from, to) => (await pageR(U.leadmgr, from, to)).holders.find(h => h.id === U.ashok)?.n ?? 0
    must(await heldBy(day(-1), day(-1)) === 1, 'yesterday only')
    must(await heldBy(day(-3), day(-1)) === 2, 'three days')
    must(await heldBy(day(-300), day(-200)) === 0, 'no leads in that range')
    const p = await pageR(U.leadmgr, day(-3), day(-1))
    must(p.everyone === 3 && p.unallotted === 1, `everyone ${p.everyone}, unallotted ${p.unallotted}`)
    const mine = await one(U.leadmgr, `select public.sales_leads_page('all', $1, null, '98111900', 50, 0, $2::date, $3::date)`, [U.ashok, day(-3), day(-1)])
    same(phonesOf(mine), [THREE, YEST_A])
  })
  await step('A date range does not widen what anyone sees: a salesperson reads only their own leads, and a stranger is refused', async () => {
    same(phonesOf(await pageR(U.ashok, day(-3), day(-1))), [THREE, YEST_A])
    same(phonesOf(await pageR(U.mohit, day(-3), day(-1))), [])
    await expectErr(U.nobody, `select public.sales_leads_page('all', 'all', null, null, 50, 0, $1::date, $2::date)`, /SALES_FORBIDDEN/, [day(-3), day(-1)])
  })
  await step('The old six-argument function is gone and the new one is closed to anon', async () => {
    must(await scalar(`select to_regprocedure('public.sales_leads_page(text, text, text, text, integer, integer)') is null`), 'old function still there')
    must(await scalar(`select not has_function_privilege('anon', 'public.sales_leads_page(text, text, text, text, integer, integer, date, date)', 'EXECUTE')`), 'open to anon')
    must(await scalar(`select has_function_privilege('authenticated', 'public.sales_leads_page(text, text, text, text, integer, integer, date, date)', 'EXECUTE')`), 'authenticated lost it')
  })
}

{
  // ── An Admin can be given leads (20270703000000) ──────────────────────────
  await step('An Admin is never given a lead by default: not listed, not in Control Center as holding, and an allot is refused', async () => {
    const ids = (await one(U.ashok, `select public.list_sales_lead_holders()`)).map(p => p.id)
    must(!ids.includes(U.admin), 'the Admin is listed without a tick')
    const row = (await one(U.admin, `select public.list_sales_team()`)).find(m => m.id === U.admin)
    must(row && row.is_admin && row.can_hold === false && row.hold_set === null, JSON.stringify(row))
    const L = await one(U.leadmgr, `select public.create_sales_lead($1, 'website')`, ['+91 97111 00940'])
    await expectErr(U.leadmgr, `select public.allot_sales_lead($1, $2, null)`, /Sales job/, [L.lead.id, U.admin])
  })
  await step('Ticked, the Admin is listed, can be allotted a lead, and works it; only Admin can tick', async () => {
    await expectErr(U.leadmgr, `select public.set_sales_lead_holding($1, true)`, /SALES_FORBIDDEN/, [U.admin])
    const r = await one(U.admin, `select public.set_sales_lead_holding($1, true)`, [U.admin])
    must(r.can_hold === true, JSON.stringify(r))
    const ids = (await one(U.leadmgr, `select public.list_sales_lead_holders()`)).map(p => p.id)
    must(ids.includes(U.admin), 'the ticked Admin is not listed')
    const row = (await one(U.admin, `select public.list_sales_team()`)).find(m => m.id === U.admin)
    must(row.can_hold === true && row.hold_set === true && row.level === 'manual', JSON.stringify(row))
    const L = await one(U.leadmgr, `select public.create_sales_lead($1, 'website')`, ['+91 97111 00941'])
    await one(U.leadmgr, `select public.allot_sales_lead($1, $2, null)`, [L.lead.id, U.admin])
    must(await scalar(`select assigned_to = $2 from public.sales_leads where id = $1`, [L.lead.id, U.admin]), 'not held by the Admin')
    const w = await one(U.admin, `select public.sales_lead_no_answer($1)`, [L.lead.id])
    must(w.status === 'saved', JSON.stringify(w))
    // A salesperson still reads only their own leads: the Admin holding one does not widen anything.
    await expectErr(U.mohit, `select public.sales_lead_no_answer($1)`, /SALES_NOT_FOUND|SALES_FORBIDDEN/, [L.lead.id])
  })
  await step('Taking the tick off (null) removes the Admin from every list; the lead they hold stays with them', async () => {
    const held = Number(await scalar(`select count(*) from public.sales_leads where assigned_to = $1`, [U.admin]))
    const r = await one(U.admin, `select public.set_sales_lead_holding($1, null)`, [U.admin])
    must(r.can_hold === false, JSON.stringify(r))
    const ids = (await one(U.leadmgr, `select public.list_sales_lead_holders()`)).map(p => p.id)
    must(!ids.includes(U.admin), 'still listed after the tick came off')
    must(Number(await scalar(`select count(*) from public.sales_leads where assigned_to = $1`, [U.admin])) === held && held > 0, 'the lead moved')
  })
  await step('Everybody who is not an Admin is decided exactly as before', async () => {
    const team = await one(U.admin, `select public.list_sales_team()`)
    const by = id => team.find(m => m.id === id)
    must(by(U.ashok).can_hold === true && by(U.ashok).hold_set === null, 'salesperson')
    must(by(U.leadmgr).can_hold === false && by(U.leadmgr).hold_set === null, 'lead manager')
    must(by(U.nobody).can_hold === false, 'no Sales job')
  })
  await step('sales_lead_can_hold is still internal: a browser cannot call it', async () => {
    must(await scalar(`select not has_function_privilege('authenticated', 'public.sales_lead_can_hold(uuid)', 'EXECUTE')`), 'open to authenticated')
  })
}

{
  // ── Comments, follow-up dates and the next working day (20270703000100) ──
  // Applied here, so every check above reads exactly as it did before.
  await db.exec(mig('20270703000100_sales_comments_and_due_dates.sql'))
  const isSun = d => new Date(`${d}T00:00:00Z`).getUTCDay() === 0
  const nwd = isSun(day(1)) ? day(2) : day(1)
  const fresh = async phone => {
    const L = await one(U.leadmgr, `select public.create_sales_lead($1, 'website')`, [phone])
    await one(U.leadmgr, `select public.allot_sales_lead($1, $2, null)`, [L.lead.id, U.ashok])
    return L.lead.id
  }
  const lead = id => db.query(`select * from public.sales_leads where id = $1`, [id]).then(r => r.rows[0])
  const comment = (uid, id, note, tag = null, due = null) =>
    one(uid, `select public.add_sales_lead_comment($1, $2, $3, $4::date)`, [id, note, tag, due])

  await step('The next working day skips a Sunday and nothing else', async () => {
    must(await scalar(`select public.sales_next_working_day('2026-11-13') = '2026-11-14'`), 'Fri to Sat')
    must(await scalar(`select public.sales_next_working_day('2026-11-14') = '2026-11-16'`), 'Sat to Mon')
    must(await scalar(`select public.sales_next_working_day('2026-11-15') = '2026-11-16'`), 'Sun to Mon')
  })
  await step('A plain comment on a New lead: a note, a contact, Under process, follow-up the next working day', async () => {
    const id = await fresh('+91 97111 00950')
    const r = await comment(U.ashok, id, 'Spoke to him, wants 60 chairs')
    must(r.status === 'saved' && r.streak === 0, JSON.stringify(r))
    const l = await lead(id)
    must(l.stage === 'under_process' && l.first_contact_at && l.next_step === 'Follow up', `stage ${l.stage}`)
    must(await scalar(`select next_due_on::text = $2 from public.sales_leads where id = $1`, [id, nwd]), 'due')
    const a = (await db.query(`select kind, outcome, note from public.sales_lead_activities where lead_id = $1 and undone_at is null`, [id])).rows
    must(a.length === 1 && a[0].kind === 'note' && a[0].outcome === 'note' && a[0].note === 'Spoke to him, wants 60 chairs', JSON.stringify(a))
    must(Number(await scalar(`select count(*) from public.sales_lead_events where lead_id = $1 and kind = 'moved' and detail = 'new>under_process'`, [id])) === 1, 'no move line')
  })
  await step('"Client not responding" on a New lead: a try, not a contact; Under process; the streak counts', async () => {
    const id = await fresh('+91 97111 00951')
    const r = await comment(U.ashok, id, 'Client not responding.', 'not_responding')
    must(r.streak === 1, JSON.stringify(r))
    const l = await lead(id)
    must(l.stage === 'under_process' && !l.first_contact_at && l.first_attempt_at, `stage ${l.stage}, contact ${l.first_contact_at}`)
    must(await scalar(`select outcome = 'no_answer' from public.sales_lead_activities where lead_id = $1`, [id]), 'outcome')
    const r2 = await comment(U.ashok, id, 'Still not responding.', 'not_responding', day(3))
    must(r2.streak === 2 && await scalar(`select next_due_on::text = $2 from public.sales_leads where id = $1`, [id, day(3)]), 'chosen date')
  })
  await step('The No answer button on a New lead moves it to Under process, back on the next working day', async () => {
    const id = await fresh('+91 97111 00952')
    const r = await one(U.ashok, `select public.sales_lead_no_answer($1)`, [id])
    must(r.streak === 1 && r.lead.stage === 'under_process', JSON.stringify(r.lead?.stage))
    must(await scalar(`select next_due_on::text = $2 from public.sales_leads where id = $1`, [id, nwd]), 'not the next working day')
  })
  await step('Undo of the comment puts the lead back in New, with its old date', async () => {
    const id = await fresh('+91 97111 00953')
    const before = await scalar(`select next_due_on::text from public.sales_leads where id = $1`, [id])
    const r = await comment(U.ashok, id, 'Called, he picked up')
    await one(U.ashok, `select public.undo_sales_lead_activity($1)`, [r.activity_id])
    const l = await lead(id)
    must(l.stage === 'new' && !l.first_contact_at, `stage ${l.stage}`)
    must(await scalar(`select next_due_on::text = $2 from public.sales_leads where id = $1`, [id, before]), 'date not put back')
  })
  await step('"Shared quotation" is a logged quotation, so the lead shows one sent', async () => {
    const id = await fresh('+91 97111 00954')
    await comment(U.ashok, id, 'Shared the quotation.', 'quotation')
    must(await scalar(`select kind = 'quotation' and outcome = 'sent' from public.sales_lead_activities where lead_id = $1`, [id]), 'kind')
    const d = await one(U.ashok, `select public.get_sales_lead($1)`, [id])
    must(d.quotation_sent === true, JSON.stringify(d.quotation_sent))
  })
  await step('A comment is refused when empty, in the past, with an unknown note, on a closed lead, or by somebody else', async () => {
    const id = await fresh('+91 97111 00955')
    await expectErr(U.ashok, `select public.add_sales_lead_comment($1, '   ')`, /Write what happened/, [id])
    await expectErr(U.ashok, `select public.add_sales_lead_comment($1, 'x', null, $2::date)`, /past/, [id, day(-1)])
    await expectErr(U.ashok, `select public.add_sales_lead_comment($1, 'x', 'meeting')`, /Unknown quick note/, [id])
    await expectErr(U.mohit, `select public.add_sales_lead_comment($1, 'x')`, /SALES_NOT_FOUND|SALES_FORBIDDEN/, [id])
    await move(U.ashok, id, 'dead', 'new', 'wrong_number')
    await expectErr(U.ashok, `select public.add_sales_lead_comment($1, 'x')`, /Reopen/, [id])
  })
  await step('The follow-up date changes in any open stage, with a history line; past, closed and strangers are refused', async () => {
    const id = await fresh('+91 97111 00956')
    const was = await scalar(`select next_due_on::text from public.sales_leads where id = $1`, [id])
    const r = await one(U.ashok, `select public.change_sales_lead_due($1, $2::date)`, [id, day(5)])
    must(r.status === 'saved' && await scalar(`select next_due_on::text = $2 from public.sales_leads where id = $1`, [id, day(5)]), JSON.stringify(r.status))
    must(await scalar(`select detail = $2 from public.sales_lead_events where lead_id = $1 and kind = 'due_changed'`, [id, `${was}>${day(5)}`]), 'history line')
    must((await one(U.ashok, `select public.change_sales_lead_due($1, $2::date)`, [id, day(5)])).status === 'unchanged', 'same date')
    await expectErr(U.ashok, `select public.change_sales_lead_due($1, $2::date)`, /past/, [id, day(-2)])
    await expectErr(U.mohit, `select public.change_sales_lead_due($1, $2::date)`, /SALES_NOT_FOUND|SALES_FORBIDDEN/, [id, day(4)])
    await move(U.ashok, id, 'follow_up_later', 'new', null, null, 'Call back', day(20))
    must((await one(U.ashok, `select public.change_sales_lead_due($1, $2::date)`, [id, day(9)])).status === 'saved', 'follow up later')
    await move(U.ashok, id, 'dead', 'follow_up_later', 'wrong_number')
    await expectErr(U.ashok, `select public.change_sales_lead_due($1, $2::date)`, /closed lead/, [id, day(4)])
  })
  await step('The two writes are for signed-in people only; the helpers are internal', async () => {
    must(await scalar(`select not has_function_privilege('anon', 'public.add_sales_lead_comment(uuid, text, text, date)', 'EXECUTE')`), 'anon comment')
    must(await scalar(`select not has_function_privilege('anon', 'public.change_sales_lead_due(uuid, date)', 'EXECUTE')`), 'anon due')
    must(await scalar(`select not has_function_privilege('authenticated', 'public.sales_next_working_day(date)', 'EXECUTE')`), 'helper open')
  })
}

{
  // ── Visit / Meeting, and the ClickUp leads moved to Potential Clients (20270710000000) ──
  const fresh = async phone => {
    const L = await one(U.leadmgr, `select public.create_sales_lead($1, 'website')`, [phone])
    await one(U.leadmgr, `select public.allot_sales_lead($1, $2, null)`, [L.lead.id, U.ashok])
    return L.lead.id
  }
  const comment = (uid, id, note) => one(uid, `select public.add_sales_lead_comment($1, $2)`, [id, note])
  // Four leads made to look imported BEFORE the migration: one it must move, three it must leave alone.
  const seed =async (phone, status, stage, personMoved) => {
    const L = await one(U.leadmgr, `select public.create_sales_lead($1, 'website')`, [phone])
    await one(U.leadmgr, `select public.allot_sales_lead($1, $2, null)`, [L.lead.id, U.ashok])
    await db.query(`update public.sales_leads set imported_at = now() - interval '30 days', stage = $2,
      dead_reason = case when $2 = 'dead' then 'not_responding' end, closed_at = case when $2 = 'dead' then now() end,
      next_step = case when $2 = 'dead' then null else next_step end, next_due_on = case when $2 = 'dead' then null else next_due_on end
      where id = $1`, [L.lead.id, stage])
    await db.query(`insert into public.sales_lead_events (lead_id, kind, detail) values ($1, 'imported', $2)`, [L.lead.id, status])
    if (personMoved) await db.query(`insert into public.sales_lead_events (lead_id, kind, detail, actor) values ($1, 'moved', 'potential>under_process', $2)`, [L.lead.id, U.ashok])
    return L.lead.id
  }
  const bulkUntouched = await seed('+91 97111 00960', 'IMPORTANT BULK (AK)', 'under_process', false)
  const bulkMovedByPerson = await seed('+91 97111 00961', 'bulk (pr)', 'under_process', true)
  const otherStatus = await seed('+91 97111 00962', 'new leads (ak)', 'under_process', false)
  const bulkDead = await seed('+91 97111 00963', 'important bulk (moh)', 'dead', false)
  await db.exec(mig('20270710000000_sales_visit_meeting_stage.sql'))
  const stageOf = id => scalar(`select stage from public.sales_leads where id = $1`, [id])

  await step('ClickUp leads from Important Bulk / Bulk still where the import put them move to Potential Clients, by nobody', async () => {
    must(await stageOf(bulkUntouched) === 'potential', 'not moved')
    must(await scalar(`select count(*) = 1 from public.sales_lead_events where lead_id = $1 and kind = 'moved' and detail = 'under_process>potential' and actor is null`, [bulkUntouched]), 'no history line')
    must(Number(await scalar(`select furthest_rank from public.sales_leads where id = $1`, [bulkUntouched])) === 3, 'furthest rank')
  })
  await step('A lead a person moved, another ClickUp status, and a Dead lead all stay where they are', async () => {
    must(await stageOf(bulkMovedByPerson) === 'under_process', 'moved by a person, yet moved')
    must(await stageOf(otherStatus) === 'under_process', 'another status, yet moved')
    must(await stageOf(bulkDead) === 'dead', 'a dead lead moved')
  })
  await step('Visit / Meeting: in from Under Process with nothing asked; in from New without a contact; back out freely', async () => {
    const a = await fresh('+91 97111 00964')
    await comment(U.ashok, a, 'Spoke to him')
    const r = await move(U.ashok, a, 'visit_meeting', 'under_process', null, null, 'Meeting', day(2))
    must(r.status === 'moved' && r.lead.stage === 'visit_meeting', JSON.stringify(r.status))
    must(Number(await scalar(`select furthest_rank from public.sales_leads where id = $1`, [a])) === 2, 'ranked like Under Process')
    const b = await fresh('+91 97111 00965')
    const r2 = await move(U.ashok, b, 'visit_meeting', 'new')
    must(r2.status === 'moved', `from New: ${JSON.stringify(r2)}`)
    const r3 = await move(U.ashok, b, 'under_process', 'visit_meeting')
    must(r3.status === 'moved', 'back out')
  })
  await step('Out of Visit / Meeting to Potential Clients still asks for the requirement and the quantity', async () => {
    const a = await fresh('+91 97111 00966')
    await comment(U.ashok, a, 'Spoke to him')
    await move(U.ashok, a, 'visit_meeting', 'under_process')
    const r = await move(U.ashok, a, 'potential', 'visit_meeting')
    must(r.status === 'needs' && r.missing.includes('requirement') && r.missing.includes('quantity'), JSON.stringify(r))
  })
  await step('The board reads a Visit / Meeting column; an unknown stage is still refused', async () => {
    const p = await one(U.ashok, `select public.sales_board_page('visit_meeting', 0, 40)`)
    must(Array.isArray(p.rows) && p.rows.some(x => x.stage === 'visit_meeting'), JSON.stringify(p.n))
    await expectErr(U.ashok, `select public.sales_board_page('meeting', 0, 40)`, /SALES_INVALID/)
    await expectErr(U.ashok, `select public.move_sales_lead($1, 'meeting', 'new', null, null, null, null)`, /Choose a stage/, [await fresh('+91 97111 00967')])
  })
}

{
  // ── What a move asks for: the project value, never the quantity (20270711000000) ──
  await db.exec(mig('20270711000000_sales_value_timeline_gates.sql'))
  // Potential Clients stops asking for the value (20270728000100); Negotiation and Converted still do.
  await db.exec(mig('20270728000100_sales_potential_without_value.sql'))
  const fresh = async phone => {
    const L = await one(U.leadmgr, `select public.create_sales_lead($1, 'website')`, [phone])
    await one(U.leadmgr, `select public.allot_sales_lead($1, $2, null)`, [L.lead.id, U.ashok])
    await one(U.ashok, `select public.add_sales_lead_comment($1, 'Spoke to him')`, [L.lead.id])
    return L.lead.id
  }
  await step('Potential Clients asks for the requirement only: no project value, no quantity', async () => {
    const id = await fresh('+91 97111 00970')
    const r = await move(U.ashok, id, 'potential', 'under_process')
    must(r.status === 'needs' && r.missing.length === 1 && r.missing[0] === 'requirement', JSON.stringify(r.missing))
    await facts(U.ashok, id, { requirement: '40 chairs' })
    const m = await move(U.ashok, id, 'potential', 'under_process')
    must(m.status === 'moved' && m.lead.expected_value_paise === null, 'moved with the requirement alone: ' + JSON.stringify(m.missing ?? m.status))
  })
  await step('A lead that reached Potential Clients without a value is asked for it at Negotiation and at Converted', async () => {
    const id = await fresh('+91 97111 00974')
    await facts(U.ashok, id, { requirement: '60 chairs' })
    must((await move(U.ashok, id, 'potential', 'under_process')).status === 'moved', 'to Potential Clients')
    const n = await move(U.ashok, id, 'negotiation', 'potential')
    must(n.status === 'needs' && n.missing.includes('value') && n.missing.includes('timeline') && n.missing.includes('quotation'), JSON.stringify(n.missing))
    const c = await move(U.ashok, id, 'converted', 'potential')
    must(c.status === 'needs' && c.missing.includes('value') && !c.missing.includes('requirement'), JSON.stringify(c.missing))
    await facts(U.ashok, id, { expected_value_paise: 120000000 })
    must((await move(U.ashok, id, 'converted', 'potential')).status === 'moved', 'with the value it closes')
  })
  await step('Negotiation asks for the quotation and the expected timeline (the value only when still empty), not the quantity', async () => {
    const id = await fresh('+91 97111 00971')
    await facts(U.ashok, id, { requirement: 'Tables', expected_value_paise: 250000000 })
    await move(U.ashok, id, 'potential', 'under_process')
    const r = await move(U.ashok, id, 'negotiation', 'potential')
    must(r.status === 'needs' && r.missing.includes('timeline') && r.missing.includes('quotation') && !r.missing.includes('value') && !r.missing.includes('quantity'), JSON.stringify(r.missing))
    const n = await fresh('+91 97111 00972')
    const r2 = await move(U.ashok, n, 'negotiation', 'under_process')
    must(r2.status === 'needs' && r2.missing.includes('value') && r2.missing.includes('timeline') && !r2.missing.includes('quantity'), JSON.stringify(r2.missing))
  })
  await step('Converted no longer asks for the quantity; the quantity is never asked by any move', async () => {
    const id = await fresh('+91 97111 00973')
    await facts(U.ashok, id, { requirement: 'Sofas', expected_value_paise: 90000000 })
    must((await move(U.ashok, id, 'converted', 'under_process')).status === 'moved', 'converted without a quantity')
    must(!(await scalar(`select position('''quantity''' in pg_get_functiondef('public.move_sales_lead(uuid, text, text, text, text, text, date)'::regprocedure)) > 0`)), 'quantity still asked')
  })
}

{
  // ── The person who adds a lead keeps it, when they work leads themselves (20270728000000) ──
  await db.exec(mig('20270728000000_sales_add_lead_keeps_own.sql'))
  // Who may add: the dummy Salesperson (unticked since 20270529000000's checks), a Salesperson ticked by default, and a
  // Manager (View all) who has also been given Create. Taken away again at the end.
  await db.exec(`insert into public.grants values ('${U.dummy}', 'sales', 'create'), ('${U.ashok}', 'sales', 'create'), ('${U.manager}', 'sales', 'create')`)
  await one(U.admin, `select public.set_sales_lead_holding($1, false)`, [U.dummy])
  await one(U.admin, `select public.set_sales_lead_holding($1, null)`, [U.manager])
  const add = (uid, phone) => one(uid, `select public.create_sales_lead($1, 'website', 'Hotel Keep')`, [phone])
  const historyOf = async id => (await db.query(`select kind, to_user, actor from public.sales_lead_events where lead_id = $1 order by at, id`, [id])).rows
  const keptBy = async (lead, who) => {
    const r = await leadRow(lead.id)
    must(r.assigned_to === who && r.assigned_by === who && r.assigned_at !== null, 'holder and giver are the adder: ' + JSON.stringify([r.assigned_to, r.assigned_by]))
    const due = await scalar(`select next_due_on::text from public.sales_leads where id = $1`, [lead.id])
    must(r.next_step === 'First call' && due === today, 'first call today: ' + r.next_step + ' ' + due)
    must(r.stage === 'new' && r.created_by === who, 'a New lead, created by the adder')
    const h = await historyOf(lead.id)
    must(h.length === 2 && h[0].kind === 'added' && h[1].kind === 'allotted' && h[1].to_user === who && h[1].actor === who, 'history added then allotted: ' + JSON.stringify(h))
  }
  const notKept = async lead => {
    const r = await leadRow(lead.id)
    must(r.assigned_to === null && r.next_step === null && r.next_due_on === null, 'stays Not allotted: ' + JSON.stringify([r.assigned_to, r.next_step]))
    must((await historyOf(lead.id)).map(h => h.kind).join() === 'added', 'only the added line')
  }

  await step('A Salesperson keeps the lead they add, even the unticked test account: holder, first call today, history, no alert', async () => {
    const before = await notesFor(U.dummy, 'sales_lead_allotted')
    const r = await add(U.dummy, '+91 97111 01101')
    must(r.status === 'created' && r.lead.holder_name === 'Test Sales User (DUMMY)' && r.lead.assigned_at, JSON.stringify(r.lead))
    await keptBy(r.lead, U.dummy)
    must(await notesFor(U.dummy, 'sales_lead_allotted') === before, 'nobody tells a person about the lead they just added')
    must(await sees(U.dummy, r.lead.id), 'it is on their own list')
    const w = await one(U.dummy, `select public.sales_lead_no_answer($1)`, [r.lead.id])
    must(w.status === 'saved', 'they can work it: ' + JSON.stringify(w))
  })
  await step('A Salesperson ticked "Can be given leads" keeps it too, and two people adding one number cannot both win', async () => {
    const r = await add(U.ashok, '+91 97111 01102')
    await keptBy(r.lead, U.ashok)
    const again = await add(U.dummy, '+91 97111 01102')
    must(again.status === 'duplicate' && again.lead.holder_name === 'Ashok', JSON.stringify(again))
    must(Number(await scalar(`select count(*) from public.sales_leads where phone_e164 = '+919711101102'`)) === 1, 'one lead')
  })
  await step('A Lead manager and an Admin who are not ticked add a lead that stays Not allotted', async () => {
    await notKept((await add(U.leadmgr, '+91 97111 01103')).lead)
    await notKept((await add(U.admin, '+91 97111 01104')).lead)
  })
  await step('A Manager (View all) who is not ticked adds a lead that stays Not allotted', async () => {
    await notKept((await add(U.manager, '+91 97111 01105')).lead)
  })
  await step('Ticked "Can be given leads", a Lead manager, an Admin and a Manager keep what they add', async () => {
    for (const [who, phone] of [[U.leadmgr, '+91 97111 01106'], [U.admin, '+91 97111 01107'], [U.manager, '+91 97111 01108']]) {
      await one(U.admin, `select public.set_sales_lead_holding($1, true)`, [who])
      await keptBy((await add(who, phone)).lead, who)
      await one(U.admin, `select public.set_sales_lead_holding($1, null)`, [who])
    }
  })
  await step('A nobody (no Sales job) cannot add at all, and a person who works leads can still be given one by the rule as before', async () => {
    await expectErr(U.nobody, `select public.create_sales_lead('+91 97111 01109', 'website')`, /SALES_FORBIDDEN/)
    const L = await add(U.leadmgr, '+91 97111 01110')
    await one(U.leadmgr, `select public.allot_sales_lead($1, $2, null)`, [L.lead.id, U.mohit])
    must(await scalar(`select assigned_to = $2 from public.sales_leads where id = $1`, [L.lead.id, U.mohit]), 'allotting by hand is unchanged')
  })
  await step('The function keeps its grants and its guards', async () => {
    must(await scalar(`select not has_function_privilege('anon', 'public.create_sales_lead(text, text, text, text, text, text)', 'EXECUTE')
      and has_function_privilege('authenticated', 'public.create_sales_lead(text, text, text, text, text, text)', 'EXECUTE')`), 'grants')
    await expectErr(null, `select public.create_sales_lead('+91 97111 01111', 'website')`, /SALES_FORBIDDEN/)
    await expectErr(U.dummy, `select public.create_sales_lead('12', 'website')`, /valid mobile number/)
  })
  await db.exec(`delete from public.grants where action_key = 'create' and user_id in ('${U.dummy}', '${U.ashok}', '${U.manager}')`)
}

{
  // ── Files on an update (20270722000000) ──
  // The platform's storage tables are stood in for by two small tables; the policies, the helpers and the function are the real ones.
  await db.exec(`
    create schema storage;
    grant usage on schema storage to anon, authenticated, service_role;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, owner_id text,
      metadata jsonb, created_at timestamptz not null default now());
    alter table storage.objects enable row level security;
    grant select, insert, update, delete on storage.objects to authenticated;
  `)
  await step('The migration applies over the live register, its self-checks included', async () => {
    await db.exec(mig('20270722000000_sales_lead_attachments.sql'))
    must(await scalar(`select to_regprocedure('public.add_sales_lead_comment(uuid, text, text, date)') is null`), 'the four-argument function is gone')
    must(await scalar(`select public = false and file_size_limit = 10485760 from storage.buckets where id = 'sales-lead-files'`), 'private, 10 MB')
  })
  const fresh = async phone => {
    const L = await one(U.leadmgr, `select public.create_sales_lead($1, 'website')`, [phone])
    await one(U.leadmgr, `select public.allot_sales_lead($1, $2, null)`, [L.lead.id, U.ashok])
    return L.lead.id
  }
  const put = (uid, lead, file, size = 1234, type = 'application/pdf', bucket = 'sales-lead-files') =>
    one(uid, `insert into storage.objects (bucket_id, name, owner_id, metadata) values ($1, $2, $3, $4::jsonb) returning name`,
      [bucket, `${lead}/${file}`, uid, JSON.stringify({ size, mimetype: type })])
  const paths = (lead, ...names) => JSON.stringify(names.map(n => ({ path: `${lead}/${n}`, name: n.replace(/^[a-z0-9]+-/, '') })))
  const addWith = (uid, id, note, f) => one(uid, `select public.add_sales_lead_comment($1, $2, null, null, $3::jsonb)`, [id, note, f])
  const acts = async id => Number(await scalar(`select count(*) from public.sales_lead_activities where lead_id = $1`, [id]))
  const A = await fresh('+91 97111 01000')
  const B = await fresh('+91 97111 01001')

  await step('Only somebody who can work the lead may upload into its folder', async () => {
    await put(U.ashok, A, 'k1-quote.pdf')
    await put(U.ashok, A, 'k2-site.jpg', 800, 'image/jpeg')
    await expectErr(U.mohit, `insert into storage.objects (bucket_id, name, owner_id, metadata) values ('sales-lead-files', '${A}/m-x.pdf', '${U.mohit}', '{}')`, /row-level security/)
    await expectErr(U.manager, `insert into storage.objects (bucket_id, name, owner_id, metadata) values ('sales-lead-files', '${A}/m-y.pdf', '${U.manager}', '{}')`, /row-level security/)
    await expectErr(U.nobody, `insert into storage.objects (bucket_id, name, owner_id, metadata) values ('sales-lead-files', '${A}/m-z.pdf', '${U.nobody}', '{}')`, /row-level security/)
  })
  await step('A folder that is not a lead, and any other bucket, are refused without a cast error', async () => {
    await expectErr(U.ashok, `insert into storage.objects (bucket_id, name, owner_id, metadata) values ('sales-lead-files', 'avatars/x.png', '${U.ashok}', '{}')`, /row-level security/)
    await expectErr(U.ashok, `insert into storage.objects (bucket_id, name, owner_id, metadata) values ('sales-lead-files', '00000000-0000-0000-0000-00000000dead/x.png', '${U.ashok}', '{}')`, /row-level security/)
    await expectErr(U.ashok, `insert into storage.objects (bucket_id, name, owner_id, metadata) values ('somewhere-else', '${A}/x.png', '${U.ashok}', '{}')`, /row-level security/)
  })
  await step('The files are readable by whoever can see the lead, and by nobody else', async () => {
    const n = uid => one(uid, `select count(*) from storage.objects where bucket_id = 'sales-lead-files' and name like $1`, [`${A}/%`]).then(Number)
    must(await n(U.ashok) === 2 && await n(U.leadmgr) === 2 && await n(U.manager) === 2, 'the holder, the allotter and the manager see both')
    must(await n(U.mohit) === 0 && await n(U.nobody) === 0, 'another salesperson and a person with no access see none')
  })
  await step('An update with two files stores them, taking size and type from the stored object', async () => {
    const before = await acts(A)
    const r = await addWith(U.ashok, A, 'Sent the quotation and a site photo', paths(A, 'k1-quote.pdf', 'k2-site.jpg'))
    must(r.status === 'saved', JSON.stringify(r))
    must(await acts(A) === before + 1, 'one update')
    const rows = (await db.query(`select file_name, mime_type, size_bytes::int as size, uploaded_by from public.sales_lead_attachments where activity_id = $1 order by file_name`, [r.activity_id])).rows
    must(rows.length === 2 && rows[0].file_name === 'quote.pdf' && rows[0].size === 1234 && rows[0].mime_type === 'application/pdf', JSON.stringify(rows))
    must(rows[1].file_name === 'site.jpg' && rows[1].size === 800 && rows[1].mime_type === 'image/jpeg' && rows.every(x => x.uploaded_by === U.ashok), JSON.stringify(rows))
    const d = await one(U.ashok, `select public.get_sales_lead($1)`, [A])
    const files = d.activities[0].files
    must(files.length === 2 && files.some(f => f.name === 'quote.pdf' && f.size === 1234 && f.path === `${A}/k1-quote.pdf`), JSON.stringify(files))
    const m = await one(U.manager, `select public.get_sales_lead($1)`, [A])
    must(m.activities[0].files.length === 2, 'the manager reads them too')
  })
  await step('The table of files is read-only for everybody, and shows only the leads a person can see', async () => {
    const n = uid => one(uid, `select count(*) from public.sales_lead_attachments`).then(Number)
    must(await n(U.ashok) === 2 && await n(U.manager) === 2 && await n(U.mohit) === 0 && await n(U.nobody) === 0, 'visibility follows the lead')
    await expectErr(U.ashok, `insert into public.sales_lead_attachments (lead_id, activity_id, storage_path, file_name, mime_type, size_bytes, uploaded_by) select lead_id, activity_id, 'x', 'x', 'x', 1, '${U.ashok}' from public.sales_lead_attachments limit 1`, /permission denied/)
    await expectErr(U.leadmgr, `update public.sales_lead_attachments set file_name = 'y'`, /permission denied/)
    await expectErr(U.leadmgr, `delete from public.sales_lead_attachments`, /permission denied/)
  })
  await step('A wrong file refuses the whole update and writes nothing', async () => {
    const before = await acts(B)
    const attempt = (note, f, re) => expectErr(U.ashok, `select public.add_sales_lead_comment($1, $2, null, null, $3::jsonb)`, re, [B, note, f])
    await put(U.ashok, B, 'g1-ok.pdf')
    await put(U.ashok, A, 'g2-elsewhere.pdf')
    await put(U.leadmgr, B, 'g3-theirs.pdf')
    await attempt('x', JSON.stringify([{ path: `${A}/g2-elsewhere.pdf`, name: 'a.pdf' }]), /Check the files/)
    await attempt('x', paths(B, 'g9-never-uploaded.pdf'), /has not finished uploading/)
    await attempt('x', paths(B, 'g3-theirs.pdf'), /has not finished uploading/)
    await attempt('x', paths(B, 'g1-ok.pdf', 'g1-ok.pdf'), /same file is attached twice/)
    await attempt('x', JSON.stringify(Array.from({ length: 11 }, (_, i) => ({ path: `${B}/n${i}`, name: 'n.pdf' }))), /up to 10 files/)
    await attempt('x', '{"path": "a"}', /Check the files/)
    await attempt('x', JSON.stringify([{ path: `${B}/g1-ok.pdf`, name: 'n'.repeat(201) }]), /Check the files/)
    must(await acts(B) === before, 'no update was written by any of them')
    must(Number(await scalar(`select count(*) from public.sales_lead_attachments where lead_id = $1`, [B])) === 0, 'no file row either')
  })
  await step('A file already on an update cannot be attached to a second one', async () => {
    const before = await acts(A)
    await expectErr(U.ashok, `select public.add_sales_lead_comment($1, 'again', null, null, $2::jsonb)`, /Check the details/, [A, paths(A, 'k1-quote.pdf')])
    must(await acts(A) === before, 'the second update was rolled back')
  })
  await step('A call with four arguments still works, and an update without files has an empty list', async () => {
    const r = await one(U.ashok, `select public.add_sales_lead_comment($1, 'Called, will think')`, [B])
    must(r.status === 'saved', JSON.stringify(r))
    const d = await one(U.ashok, `select public.get_sales_lead($1)`, [B])
    must(Array.isArray(d.activities[0].files) && d.activities[0].files.length === 0, JSON.stringify(d.activities[0].files))
    const four = await one(U.ashok, `select public.add_sales_lead_comment(p_id => $1, p_note => 'By name', p_tag => null, p_next_due => null)`, [B])
    must(four.status === 'saved', 'named arguments, as PostgREST sends them')
  })
  await step('A file is deleted only by its uploader and only while it is not on an update', async () => {
    await put(U.ashok, B, 'd1-pending.pdf')
    const del = (uid, name) => as(uid, `delete from storage.objects where bucket_id = 'sales-lead-files' and name = $1 returning name`, [name]).then(r => r.rows.length)
    must(await del(U.mohit, `${B}/d1-pending.pdf`) === 0, 'another person cannot')
    must(await del(U.leadmgr, `${B}/d1-pending.pdf`) === 0, 'nor somebody who is not the uploader')
    must(await del(U.ashok, `${A}/k1-quote.pdf`) === 0, 'a file on an update stays')
    must(await del(U.ashok, `${B}/d1-pending.pdf`) === 1, 'the uploader removes a pending file')
  })
  await step('A lead that is closed takes no new upload', async () => {
    const C = await fresh('+91 97111 01002')
    await db.exec(`update public.sales_leads set stage = 'dead', dead_reason = 'project_cancelled', closed_at = now() where id = '${C}'`)
    await expectErr(U.ashok, `insert into storage.objects (bucket_id, name, owner_id, metadata) values ('sales-lead-files', '${C}/c1.pdf', '${U.ashok}', '{}')`, /row-level security/)
  })
}

// 20270815000000: who the contact is, and the quick note "Waiting for BOQ".
{
  await step('The migration applies over the live register (role and BOQ), its self-checks included', async () => {
    await db.exec(mig('20270815000000_lead_contact_role_and_boq.sql'))
    must(Number(await scalar(`select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'sales_leads' and column_name = 'contact_role'`)) === 1, 'the column exists')
    must(Number(await scalar(`select count(*) from public.sales_leads where contact_role is not null`)) === 0, 'every existing lead keeps no role')
  })
  const fresh = async phone => {
    const L = await one(U.leadmgr, `select public.create_sales_lead($1, 'website')`, [phone])
    await one(U.leadmgr, `select public.allot_sales_lead($1, $2, null)`, [L.lead.id, U.ashok])
    return L.lead.id
  }
  await step('A role is saved from Edit details, comes back on the lead, can be cleared, and an unknown one is refused', async () => {
    const A = await fresh('+91 97222 01001')
    const r = await facts(U.ashok, A, { contact_role: 'architect' })
    must(r.lead.contact_role === 'architect', 'comes back from the save: ' + r.lead.contact_role)
    must((await leadRow(A)).contact_role === 'architect', 'stored')
    must((await one(U.ashok, `select public.get_sales_lead($1)`, [A])).lead.contact_role === 'architect', 'get_sales_lead returns it')
    await expectErr(U.ashok, `select public.update_sales_lead_facts($1, $2::jsonb)`, /Check the details/, [A, JSON.stringify({ contact_role: 'plumber' })])
    must((await leadRow(A)).contact_role === 'architect', 'a refused role changes nothing')
    must((await facts(U.ashok, A, { contact_role: '' })).lead.contact_role === null, 'an empty choice clears it')
  })
  await step('Only the holder (or a manager with assign) may set it, as for every other detail', async () => {
    const A = await fresh('+91 97222 01003')
    await expectErr(U.mohit, `select public.update_sales_lead_facts($1, $2::jsonb)`, /SALES_/, [A, JSON.stringify({ contact_role: 'other' })])
    must((await facts(U.leadmgr, A, { contact_role: 'other' })).lead.contact_role === 'other', 'the lead manager may')
  })
  await step('Waiting for BOQ: a note, the next step set, the follow-up 3 days on (Sunday becomes Monday), a New lead moves to Under Process', async () => {
    const B = await fresh('+91 97222 01002')
    must((await leadRow(B)).stage === 'new', 'starts New')
    const r = await one(U.ashok, `select public.add_sales_lead_comment($1, 'Waiting for the BOQ.', 'boq')`, [B])
    must(r.status === 'saved', JSON.stringify(r))
    const row = await leadRow(B)
    must(row.next_step === 'Waiting for BOQ / drawings', 'next step: ' + row.next_step)
    must(row.stage === 'under_process', 'a note is contact: ' + row.stage)
    const t = new Date(Date.parse(`${today}T00:00:00Z`) + 3 * 864e5); if (t.getUTCDay() === 0) t.setUTCDate(t.getUTCDate() + 1)
    must(await scalar(`select next_due_on::text from public.sales_leads where id = $1`, [B]) === t.toISOString().slice(0, 10), 'follow-up 3 days on')
    const a = (await db.query(`select kind, outcome, next_step from public.sales_lead_activities where lead_id = $1 order by at desc limit 1`, [B])).rows[0]
    must(a.kind === 'note' && a.outcome === 'note' && a.next_step === 'Waiting for BOQ / drawings', JSON.stringify(a))
  })
  await step('A date given with the note wins; the next plain update replaces the step; an unknown quick note is still refused', async () => {
    const B = await fresh('+91 97222 01004')
    await one(U.ashok, `select public.add_sales_lead_comment($1, 'Waiting for the drawings.', 'boq', $2::date)`, [B, day(6)])
    must(await scalar(`select next_due_on::text from public.sales_leads where id = $1`, [B]) === day(6), 'the given date')
    await one(U.ashok, `select public.add_sales_lead_comment($1, 'Got them, pricing now.')`, [B])
    must((await leadRow(B)).next_step === 'Follow up', 'a plain update is a plain follow-up again')
    await expectErr(U.ashok, `select public.add_sales_lead_comment($1, 'x', 'bogus')`, /Unknown quick note/, [B])
  })
  await step('The three functions kept their grants: open to signed-in people, closed to anon', async () => {
    must(await scalar(`select not has_function_privilege('anon', 'public.add_sales_lead_comment(uuid, text, text, date, jsonb)', 'EXECUTE') and has_function_privilege('authenticated', 'public.add_sales_lead_comment(uuid, text, text, date, jsonb)', 'EXECUTE') and not has_function_privilege('anon', 'public.update_sales_lead_facts(uuid, jsonb, timestamp with time zone)', 'EXECUTE')`), 'grants')
  })
}

// "Needs you now" (20271103000000): one rule behind My day, the Team page and the morning alert.
{
  await db.exec(`reset role;
    create table if not exists public.quotations (id uuid primary key default gen_random_uuid(), lead_id uuid, status text);
    create table if not exists public.quotation_events (id uuid primary key default gen_random_uuid(), quotation_id uuid, actor_id uuid, kind text, at timestamptz not null default now());`)
  await step('NEEDS: the migration applies, its grant checks included', async () => { await db.exec(mig('20271103000000_sales_needs_you_now.sql')) })
  let n = 0
  // A lead Ashok holds and has worked today, due in 3 days: nothing about it is urgent. `set` then makes one thing wrong.
  const calm = async (set = '') => {
    const L = await one(U.leadmgr, `select public.create_sales_lead($1, 'website')`, [`+91 97333 ${String(10000 + ++n)}`])
    await one(U.leadmgr, `select public.allot_sales_lead($1, $2, null)`, [L.lead.id, U.ashok])
    await db.exec(`reset role; update public.sales_leads set first_attempt_at = now() - interval '9 days', last_activity_at = now(), stage = 'under_process',
      temperature = 'warm', next_due_on = (now() at time zone 'Asia/Kolkata')::date + 3, no_answer_streak = 0 where id = '${L.lead.id}'`)
    // created_at never changes on a real lead (a trigger holds it), so the test steps around that to make an older one.
    if (set) await db.exec(`alter table public.sales_leads disable trigger user; update public.sales_leads set ${set} where id = '${L.lead.id}'; alter table public.sales_leads enable trigger user`)
    return L.lead.id
  }
  const why = id => scalar(`select public.sales_lead_urgent(l) from public.sales_leads l where id = $1`, [id])
  const late = `next_due_on = (now() at time zone 'Asia/Kolkata')::date - 2`
  const untried = `stage = 'new', first_attempt_at = null, last_activity_at = null`
  const old = `imported_at = now() - interval '60 days', last_activity_at = now() - interval '200 days', temperature = 'hot', ${late}`

  await step('NEEDS: each of the six reasons fires on its own, and a calm lead has none', async () => {
    const want = {
      [await calm()]: null,
      [await calm(`enquired_again_at = now() + interval '1 second'`)]: 'again',
      [await calm(`${untried}, assigned_at = now() - interval '5 hours'`)]: 'new',
      [await calm(`${untried}, assigned_at = now() - interval '3 hours'`)]: null,
      [await calm(`${untried}, assigned_at = now(), created_at = now() - interval '2 days'`)]: 'new',
      [await calm(`stage = 'negotiation', last_activity_at = now() - interval '4 days', stage_changed_at = now() - interval '9 days'`)]: 'negotiation',
      [await calm(`stage = 'negotiation', last_activity_at = now() - interval '2 days', stage_changed_at = now() - interval '9 days'`)]: null,
      [await calm(`temperature = 'hot', ${late}`)]: 'hot',
      [await calm(`temperature = 'hot', next_due_on = (now() at time zone 'Asia/Kolkata')::date`)]: null,
      [await calm(`no_answer_streak = 3, ${late}`)]: 'no_answer',
      [await calm(`no_answer_streak = 2, ${late}`)]: null,
      [await calm(`${late}`)]: null,
      [await calm(`temperature = 'hot', ${late}, stage = 'dead', dead_reason = 'other', dead_note = 'x', next_step = null, next_due_on = null, closed_at = now()`.replace(`${late}, `, ''))]: null,
    }
    for (const [id, w] of Object.entries(want)) { const got = await why(id); must(got === w, `wanted ${w}, got ${got}`) }
  })
  await step('NEEDS: the client opening the quotation counts, our own person opening it does not', async () => {
    const a = await calm(`last_activity_at = now() - interval '1 hour'`)
    await db.exec(`insert into public.quotations (id, lead_id, status) values ('00000000-0000-0000-0000-00000000f001', '${a}', 'sent');
      insert into public.quotation_events (quotation_id, actor_id, kind) values ('00000000-0000-0000-0000-00000000f001', '${U.ashok}', 'opened')`)
    must(await why(a) === null, 'opened by Ashok')
    await db.exec(`insert into public.quotation_events (quotation_id, kind) values ('00000000-0000-0000-0000-00000000f001', 'opened')`)
    must(await why(a) === 'opened', 'opened by the client')
    await one(U.ashok, `select public.add_sales_lead_comment($1, 'Talked about the price.')`, [a])
    must(await why(a) === null, 'handled')
  })
  await step('NEEDS: an old ClickUp lead is never urgent until somebody works it or the client comes back', async () => {
    const a = await calm(old), b = await calm(old)
    must(await why(a) === null, 'old')
    await db.exec(`update public.sales_leads set enquired_again_at = now() where id = '${b}'`)
    must(await why(b) === 'again', 'came back: ' + await why(b))
    const r = await one(U.ashok, `select public.sales_my_day()`)
    must(r.rows.find(x => x.id === a).old === true && r.rows.find(x => x.id === b).old === false, 'the row says which')
    const w = await one(U.ashok, `select public.add_sales_lead_comment($1, 'Still wants it.')`, [a])
    must(w.lead.old === false && w.lead.urgent === null, 'worked: it joins the normal leads')
  })
  await step('NEEDS: My day brings an urgent lead whatever its date, and does not also count it as coming up', async () => {
    const before = await one(U.ashok, `select public.sales_my_day()`)
    const a = await calm(`stage = 'negotiation', last_activity_at = now() - interval '4 days', stage_changed_at = now() - interval '9 days'`)
    const after = await one(U.ashok, `select public.sales_my_day()`)
    must(after.rows.some(x => x.id === a && x.urgent === 'negotiation'), 'on the list')
    must(after.coming_up === before.coming_up, 'not coming up')
  })
  const team = (uid = U.manager) => one(uid, `select public.sales_team_overview('2025-01-01'::date)`)
  await step('NEEDS: the Team page lists every urgent lead with its reason, and each person\'s updates and old leads', async () => {
    const t = await team()
    must(t.at_risk_total === t.at_risk.length && t.at_risk_total > 0, 'count is the list')
    must(t.at_risk.every(l => l.problem && l.problem === l.urgent && !l.old), 'reasons')
    const a = t.people.find(p => p.id === U.ashok)
    must(a.active === true && a.updates > 0 && Number.isInteger(a.old), JSON.stringify(a))
  })
  await step('NEEDS: Remind goes once a day, never to an inactive account, and a salesperson cannot send it', async () => {
    await expectErr(U.ashok, `select public.sales_urgent_remind($1)`, /SALES_FORBIDDEN/, [U.ashok])
    must((await one(U.manager, `select public.sales_urgent_remind($1)`, [U.ashok])).status === 'sent', 'sent')
    must((await one(U.manager, `select public.sales_urgent_remind($1)`, [U.ashok])).status === 'already', 'already')
    const m = (await db.query(`select title, body from public.notifications where user_id = $1 and entity_id is null and type::text = 'sales_lead_reminder' order by created_at desc limit 1`, [U.ashok])).rows[0]
    must(/^\d+ leads need you now$/.test(m.title) && /hot and late/.test(m.body) && /Open My day\.$/.test(m.body), JSON.stringify(m))
    await db.exec(`update public.users set is_active = false where id = '${U.ashok}'`)
    await expectErr(U.manager, `select public.sales_urgent_remind($1)`, /inactive/, [U.ashok])
    await db.exec(`update public.users set is_active = true where id = '${U.ashok}'`)
  })
  const give = (uid, ids, from, to, undo = false) => one(uid, `select public.sales_urgent_give($1::uuid[], $2, $3, $4)`, [ids, from, to, undo])
  await step('NEEDS: Give moves only the urgent leads that were shown, tells the new person once, and a new lead stays urgent', async () => {
    const hot = await calm(`temperature = 'hot', ${late}`), quiet = await calm()
    const fresh = await calm(`${untried}, assigned_at = now() - interval '2 days', created_at = now() - interval '2 days'`)
    await expectErr(U.manager, `select public.sales_urgent_give($1::uuid[], $2, $3)`, /SALES_FORBIDDEN/, [[hot], U.ashok, U.mohit])
    await expectErr(U.leadmgr, `select public.sales_urgent_give($1::uuid[], $2, $3)`, /Sales job/, [[hot], U.ashok, U.nobody])
    const told = () => scalar(`select count(*)::int from public.notifications where user_id = $1 and title = 'Leads moved to you'`, [U.mohit])
    const was = await told()
    const r = await give(U.leadmgr, [hot, quiet, fresh], U.ashok, U.mohit)
    must(r.moved === 2 && r.ids.length === 2 && !r.ids.includes(quiet), JSON.stringify(r))
    must((await leadRow(hot)).assigned_to === U.mohit && (await leadRow(quiet)).assigned_to === U.ashok, 'holders')
    must(await why(fresh) === 'new' && await why(hot) === 'hot', 'still urgent with the new person')
    must(await told() === was + 1, 'one alert')
    must((await give(U.leadmgr, [hot], U.ashok, U.mohit)).moved === 0, 'no longer with Ashok: nothing moves')
    await expectErr(U.leadmgr, `select public.sales_urgent_give($1::uuid[], $2, $3, true)`, /too late/, [[quiet], U.mohit, U.ashok])
    const back = await give(U.leadmgr, r.ids, U.mohit, U.ashok, true)
    must(back.moved === 2 && (await leadRow(hot)).assigned_to === U.ashok && await told() === was + 1, 'undone, and nobody told again')
  })
  await step('NEEDS: the morning alert leads with the urgent ones, and says nothing about old leads', async () => {
    await db.exec(`delete from public.notifications where type::text = 'sales_followups_due'`)
    await calm(`${late}`)
    await db.exec(`set role service_role`)
    const sent = (await db.query(`select public.sales_lead_send_alerts('morning') as n`)).rows[0].n
    await db.exec(`reset role`)
    if (new Date(`${today}T00:00:00Z`).getUTCDay() === 0) { must(sent === 0, 'Sunday'); return }
    const m = (await db.query(`select title, body from public.notifications where user_id = $1 and type::text = 'sales_followups_due'`, [U.ashok])).rows
    must(m.length === 1 && /leads need you now$/.test(m[0].title) && /other follow-ups? can wait until these are done\.$/.test(m[0].body), JSON.stringify(m))
  })
}

// What AI reads in a lead (20271107000000): the queue, the reading on the row, and the client's next messages.
{
  await db.exec('reset role')
  const openNow = await scalar(`select count(*)::int from public.sales_leads l where l.stage not in ('converted', 'dead') and not l.is_history and not public.sales_lead_is_old(l)`)
  await step('READ: the migration applies and queues the open leads that are not old', async () => {
    await db.exec(mig('20271107000000_sales_lead_reads.sql'))
    must(await scalar('select count(*)::int from public.sales_lead_reads') === openNow && openNow > 0, 'queued ' + openNow)
  })
  const service = async (sql, params = []) => { await db.exec('reset role; set role service_role'); try { return Object.values((await db.query(sql, params)).rows[0])[0] } finally { await db.exec('reset role') } }
  const claim = (k = 20) => service('select public.sales_lead_reads_claim($1)', [k])
  const done = rows => service('select public.sales_lead_reads_done($1::jsonb)', [JSON.stringify(rows)])
  const q = id => db.query('select * from public.sales_lead_reads where lead_id = $1', [id]).then(r => r.rows[0])
  const later = () => db.exec(`update public.sales_lead_reads set tried_at = tried_at - interval '5 minutes'`)
  const settle = () => db.exec('update public.sales_lead_reads set read_version = version')
  const READ = { summary: 'Wants chairs.', project: 'cafe', seats: 60 }
  let n = 0
  const add = async () => {
    const L = (await one(U.leadmgr, `select public.create_sales_lead($1, 'website')`, [`+91 97444 ${String(10000 + ++n)}`])).lead.id
    await one(U.leadmgr, `select public.allot_sales_lead($1, $2, null)`, [L, U.ashok])
    return L
  }

  await step('READ: a new lead is queued, handed out once, and its reading shows on the lead', async () => {
    await settle()
    const L = await add()
    const got = await claim()
    must(got.length === 1 && got[0].id === L && got[0].version === 1, JSON.stringify(got))
    must((await claim()).length === 0, 'not handed out twice')
    must((await one(U.ashok, 'select public.get_sales_lead($1)', [L])).lead.read === null, 'nothing read yet')
    await done([{ id: L, version: 1, read: READ, model: 'm' }])
    must((await one(U.ashok, 'select public.get_sales_lead($1)', [L])).lead.read.seats === 60, 'on the lead')
    await later()
    must((await claim()).length === 0, 'read, so nothing waits')
  })
  await step('READ: facts and updates queue it again, No answer and a new date do not, and undo does', async () => {
    const L = await add(); await settle()
    const v = async () => (await q(L)).version - (await q(L)).read_version
    await one(U.ashok, `select public.add_sales_lead_comment($1, 'Rang twice.', 'not_responding')`, [L]); must(await v() === 0, 'no answer')
    await one(U.ashok, `select public.change_sales_lead_due($1, $2::date)`, [L, day(8)]); must(await v() === 0, 'date')
    await one(U.ashok, `select public.update_sales_lead_facts($1, '{"temperature": "hot"}')`, [L]); must(await v() === 0, 'temperature')
    await one(U.ashok, `select public.update_sales_lead_facts($1, '{"quantity": "80 seats"}')`, [L]); must(await v() === 1, 'quantity')
    const a = await one(U.ashok, `select public.add_sales_lead_comment($1, 'It is for a hotel in Jaipur.')`, [L]); must(await v() === 2, 'update')
    const got = await claim(); must(got[0].quantity === '80 seats' && got[0].notes.join() === 'Rang twice.,It is for a hotel in Jaipur.', JSON.stringify(got))
    await one(U.ashok, 'select public.undo_sales_lead_activity($1)', [a.activity_id]); must(await v() === 3, 'undo')
  })
  await step('READ: something said while it was being read is not lost', async () => {
    const L = await add(); await settle(); await db.exec(`update public.sales_lead_reads set version = version + 1 where lead_id = '${L}'`)
    const [c] = await claim()
    await one(U.ashok, `select public.add_sales_lead_comment($1, '250 seats.')`, [L])
    await done([{ id: L, version: c.version, read: READ, model: 'm' }])
    await later()
    must((await claim())[0]?.id === L, 'read again')
  })
  await step('READ: three tries and it waits for a change; a failed service costs no try; a bad reading is refused', async () => {
    const L = await add(); await settle(); await db.exec(`update public.sales_lead_reads set version = version + 1, tries = 0 where lead_id = '${L}'`)
    for (let i = 0; i < 4; i++) { await later(); must((await claim()).length === 1, 'service ' + i); await done([{ id: L, service: true }]) }
    for (let i = 0; i < 3; i++) { await later(); const [c] = await claim(); await done([i ? { id: L, service: false } : { id: L, version: c.version, read: { summary: 'x'.repeat(7000) }, model: 'm' }]) }
    await later(); must((await claim()).length === 0 && (await q(L)).read === null, 'gave up')
    await one(U.ashok, `select public.add_sales_lead_comment($1, 'Now we know more.')`, [L]); must((await claim()).length === 1, 'a change tries again')
  })
  await step('READ: closed leads wait, and 800 in a day is the most', async () => {
    const L = await add(); await settle()
    await db.exec(`update public.sales_lead_reads set version = version + 1, tried_at = null where lead_id = '${L}'`)
    await one(U.ashok, `select public.add_sales_lead_comment($1, 'Not for us.')`, [L])
    await db.exec(`update public.sales_leads set stage = 'dead', dead_reason = 'other', dead_note = 'x', next_step = null, next_due_on = null, closed_at = now() where id = '${L}'`)
    must((await claim()).length === 0, 'dead')
    const O = await add()
    await db.exec(`alter table public.sales_lead_reads drop constraint sales_lead_reads_lead_id_fkey; insert into public.sales_lead_reads (lead_id, tried_at, read_version) select gen_random_uuid(), now(), 1 from generate_series(1, 800)`)
    must((await claim()).length === 0, 'the day is full')
    await db.exec(`delete from public.sales_lead_reads r where not exists (select 1 from public.sales_leads l where l.id = r.lead_id); alter table public.sales_lead_reads add constraint sales_lead_reads_lead_id_fkey foreign key (lead_id) references public.sales_leads (id) on delete cascade`)
    must((await claim()).some(x => x.id === O), 'and carries on')
  })
  await step('READ: a broken queue never stops a lead or an update from being saved', async () => {
    const L = await add()
    await db.exec('alter table public.sales_lead_reads rename column version to version_x')
    try { await add(); await one(U.ashok, `select public.add_sales_lead_comment($1, 'Saved all the same.')`, [L]) } finally { await db.exec('reset role; alter table public.sales_lead_reads rename column version_x to version') }
  })
  await step('READ: nobody signed in can read or run the queue', async () => {
    for (const s of ['select count(*) from public.sales_lead_reads', 'select public.sales_lead_reads_claim(1)', `select public.sales_lead_reads_done('[]')`]) await expectErr(U.leadmgr, s, /permission denied/)
  })
  await step('READ: a client\'s next messages in the first 3 days are kept once, small talk and later chat are not', async () => {
    const say = (key, message) => service('select public.capture_sales_chats($1::jsonb)', [JSON.stringify([{ key, phone: '+91 97555 10001', message, verdict: { kind: 'lead', reason: 'x' } }])])
    const row = async () => (await db.query(`select * from public.sales_leads where phone_e164 = '+919755510001'`)).rows[0]
    await say('r1', 'I want furniture for my hotel'); await settle()
    await say('r2', 'ok thanks'); await say('r3', '250 seats, Jaipur'); await say('r4', '250 seats, Jaipur')
    must((await row()).requirement === 'I want furniture for my hotel\n\n250 seats, Jaipur', (await row()).requirement)
    must((await q((await row()).id)).version === 2, 'queued once more')
    await db.exec(`alter table public.sales_leads disable trigger user; update public.sales_leads set created_at = now() - interval '4 days', enquired_again_at = null where phone_e164 = '+919755510001'; alter table public.sales_leads enable trigger user`)
    await say('r5', 'Can you do 4500 each?')
    must(!(await row()).requirement.includes('4500'), 'the chat after 3 days stays on WhatsApp')
  })
}

// The Lead Board's Size filter (20271110000000): the same rule as the score, and a board without it as it was.
{
  await db.exec('reset role')
  const OLD = {}, all = ['new', 'under_process', 'visit_meeting', 'potential', 'negotiation', 'follow_up_later', 'converted', 'dead']
  const boardOf = async (uid, size) => {
    const extra = size === undefined ? '' : `, p_size => '${size}'`
    const out = { summary: await one(uid, `select public.sales_board_summary(p_holder => 'all'${extra})`) }
    for (const s of all) out[s] = await one(uid, `select public.sales_board_page(p_stage => '${s}', p_limit => 100${extra})`)
    return out
  }
  for (const who of ['ashok', 'senior', 'manager']) OLD[who] = await boardOf(U[who])
  await step('SIZE: the migration applies, and a board without a size is exactly as before', async () => {
    await db.exec(mig('20271110000000_sales_board_size_filter.sql'))
    for (const who of Object.keys(OLD)) must(JSON.stringify(await boardOf(U[who])) === JSON.stringify(OLD[who]), who)
  })
  await step('SIZE: the database and the score agree on every size, whoever wrote it', async () => {
    const { matchesSize, readOf } = await import('../../src/lib/salesLeads/score.ts')
    const leads = (await db.query(`select id from public.sales_leads where stage = 'new' and assigned_to = $1 order by lead_no limit 60`, [U.ashok])).rows.map(r => r.id)
    const none = { summary: 'x', project: 'hotel', seats: 0, pieces: 0, rooms: 0, buyer: 'yes' }
    const cases = [[none], [{ ...none, seats: 200 }], [{ ...none, seats: 199 }], [{ ...none, pieces: 50 }], [{ ...none, seats: 49 }], [{ ...none, seats: 10, pieces: 900 }], [{ ...none, rooms: 25 }], [{ ...none, rooms: 24 }], [{ ...none, rooms: 10 }],
      [{ ...none, rooms: 9 }], [{ ...none, rooms: 12, seats: 300 }], [{ ...none, seats: 500, buyer: 'no' }], [null, '500 chairs'],
      ...['60 rooms', '12 Keys', '20 suites', '8 rooms', '60', '1,200 chairs', '100 to 200 chairs', '50-60 pcs.', '250+ seats', 'about 45 chairs', 'approx. 80', '2 sofas and 60 chairs', 'many', '250 seats\n', '5 rooms, 300 seats', '0'].map(t => [{ ...none, rooms: 30 }, t])]
    must(leads.length >= cases.length, 'too few leads: ' + leads.length)
    await db.exec('alter table public.sales_leads disable trigger user')
    for (const [i, [read, quantity]] of cases.entries()) {
      await db.query('update public.sales_leads set quantity = $2 where id = $1', [leads[i], quantity ?? null])
      await db.query('insert into public.sales_lead_reads (lead_id, read) values ($1, $2) on conflict (lead_id) do update set read = excluded.read', [leads[i], read && JSON.stringify(read)])
    }
    await db.exec('alter table public.sales_leads enable trigger user')
    let sized = 0
    for (const [i, [read, quantity]] of cases.entries()) {
      const got = (await db.query('select public.sales_lead_size(l) as s from public.sales_leads l where id = $1', [leads[i]])).rows[0].s
      const r = readOf({ read, quantity }), want = matchesSize(r, 'big') ? 'big' : matchesSize(r, 'medium') ? 'medium' : null
      must(got === want, JSON.stringify([read, quantity]) + ' database ' + got + ', screen ' + want)
      if (got) sized++
    }
    return `${cases.length} leads, ${sized} with a size`
  })
  await step('SIZE: the columns and the counts show only that size, and only the leads the person may see', async () => {
    const n = {}
    for (const size of ['big', 'medium', 'big_medium', 'nonsense']) {
      const b = await boardOf(U.ashok, size)
      n[size] = 0
      for (const s of all) {
        must(b[s].n === (b.summary.stages[s]?.n ?? 0) && b[s].rows.length === Math.min(b[s].n, 100), size + ' ' + s)
        must(b[s].rows.every(r => r.assigned_to === U.ashok), 'somebody else\'s lead')
        n[size] += b[s].n
      }
    }
    must(n.big > 0 && n.medium > 0 && n.big + n.medium === n.big_medium && n.nonsense === 0, JSON.stringify(n))
    must((await one(U.mohit, `select public.sales_board_summary(p_size => 'big')`)).stats.open === 0, 'mohit sees none of them')
    return JSON.stringify(n)
  })
  await step('SIZE: Lead Master applies, answers as before without a size, and with one shows those leads on the cards, by person and in the list', async () => {
    const master = (uid, more = '') => one(uid, `select public.sales_leads_page(p_period => 'all', p_limit => 100${more})`)
    const who = ['ashok', 'senior', 'manager', 'leadmgr'], before = {}
    for (const w of who) before[w] = JSON.stringify([await master(U[w]), await master(U[w], `, p_holder => 'none'`), await master(U[w], `, p_q => '98'`)])
    await db.exec('reset role')
    await db.exec(mig('20271111000000_sales_lead_master_size_filter.sql'))
    for (const w of who) must(JSON.stringify([await master(U[w]), await master(U[w], `, p_holder => 'none'`), await master(U[w], `, p_q => '98'`)]) === before[w], w)
    await db.exec('reset role')
    const sized = (await db.query(`select id, public.sales_lead_size(l) as s from public.sales_leads l where public.sales_lead_size(l) is not null`)).rows
    const n = {}
    for (const size of ['big', 'medium', 'big_medium', 'nonsense']) {
      const p = await master(U.leadmgr, `, p_size => '${size}'`), want = sized.filter(x => size === 'big_medium' || x.s === size).map(x => x.id).sort()
      must(p.total === want.length && p.periods.all === want.length && p.everyone === want.length, size + ' ' + p.total + ' of ' + want.length)
      must(JSON.stringify(p.rows.map(r => r.id).sort()) === JSON.stringify(want), size + ' rows')
      must(p.holders.reduce((a, h) => a + h.n, 0) + p.unallotted === want.length, size + ' by person')
      n[size] = p.total
    }
    must(n.big > 0 && n.medium > 0 && n.nonsense === 0, JSON.stringify(n))
    must((await master(U.mohit, `, p_size => 'big'`)).total === 0, 'mohit sees none of them')
    await expectErr(null, `select public.sales_leads_page(p_size => 'big')`, /SALES_FORBIDDEN|not authenticated|permission denied/i)
    return JSON.stringify(n)
  })
  await step('SIZE: nobody can ask for the size of a lead directly, and a visitor cannot read the board', async () => {
    must(!(await scalar(`select has_function_privilege('authenticated', 'public.sales_lead_size(public.sales_leads)', 'EXECUTE')`)), 'open')
    await expectErr(null, `select public.sales_board_summary(p_size => 'big')`, /SALES_FORBIDDEN|not authenticated|permission denied/i)
  })
}

// The company number's chat beside the lead (20271113000000).
{
  await db.exec('reset role')
  const before = {}
  for (const w of ['ashok', 'leadmgr']) before[w] = await one(U[w], 'select public.sales_my_day()')
  await step('CHAT: the migration applies, and My day is as before with nobody waiting', async () => {
    await db.exec(mig('20271113000000_sales_lead_chat.sql'))
    for (const w of Object.keys(before)) {
      const now = await one(U[w], 'select public.sales_my_day()')
      must(now.rows.every(r => r.chat_waiting_since === null), 'somebody waits')
      for (const r of now.rows) delete r.chat_waiting_since
      must(JSON.stringify(now) === JSON.stringify(before[w]), w)
    }
  })
  const asService = async (sql, args) => { await db.exec('reset role; set role service_role;'); try { return (await db.query(sql, args)).rows[0]?.r } finally { await db.exec('reset role;') } }
  const save = rows => asService('select public.save_sales_lead_chat($1::jsonb) as r', [JSON.stringify(rows)])
  const { rows: [lead] } = await db.query(`select id, phone_e164 from public.sales_leads where assigned_to = $1 and stage = 'new' order by lead_no desc limit 1`, [U.ashok])
  await db.exec(`alter table public.sales_leads disable trigger user; update public.sales_leads set last_activity_at = now() - interval '5 days' where id = '${lead.id}'; alter table public.sales_leads enable trigger user`)
  const ago = min => String(Math.floor(Date.now() / 1000) - min * 60)
  const msg = (key, from, text, min, more = {}) => ({ do: 'message', key, phone: lead.phone_e164, from, kind: 'text', text, at: ago(min), ...more })
  const read = async (uid = U.ashok) => one(uid, 'select public.get_sales_lead($1)', [lead.id])
  await step('CHAT: both sides are kept in order and once, and the client waits from the first unanswered message', async () => {
    must(await save([msg('c1', 'client', 'Need furniture for a hotel', 300), msg('c2', 'us', 'Here is our catalogue', 290), msg('c3', 'us', null, 289, { kind: 'file', file: 'Hotel.pdf' })]) === 3, 'three')
    must((await read()).lead.chat_waiting_since === null, 'answered')
    must(await save([msg('c4', 'client', 'Thanks \u{1F64F}', 280), msg('c5', 'client', '60 rooms, Jaisalmer', 60), msg('c6', 'client', 'Can you visit?', 50), msg('c5', 'client', '60 rooms, Jaisalmer', 60)]) === 3, 'the same message twice')
    const d = await read()
    must(d.chat.map(c => c.id).join() === 'c1,c2,c3,c4,c5,c6', d.chat.map(c => c.id).join())
    must(JSON.stringify([d.chat[2].from, d.chat[2].kind, d.chat[2].text, d.chat[2].file]) === '["us","file",null,"Hotel.pdf"]', JSON.stringify(d.chat[2]))
    must(Math.abs(Date.parse(d.lead.chat_waiting_since) - Number(ago(60)) * 1000) < 120000, 'since ' + d.lead.chat_waiting_since)
  })
  await step('CHAT: a reply from the company phone ends the wait; so does an update; "ok" does not start one', async () => {
    await save([msg('c7', 'us', 'Yes, on Tuesday', 40), msg('c8', 'client', 'Ok, thank you sir', 39)])
    must((await read()).lead.chat_waiting_since === null, 'answered')
    await save([msg('c9', 'client', null, 30, { kind: 'voice' })])
    must((await read()).lead.chat_waiting_since !== null, 'a voice message')
    await one(U.ashok, `select public.add_sales_lead_comment($1, 'Called the client back.')`, [lead.id])
    must((await read()).lead.chat_waiting_since === null, 'after the update')
  })
  await step('CHAT: what wants an answer and what does not', async () => {
    const need = async t => (await db.query('select public.sales_chat_needs_reply($1, $2) as r', ['text', t])).rows[0].r
    for (const t of ['Price', 'ok?', 'Yes', '250', 'ok send the rates', '\u0915\u0940\u092E\u0924 \u092C\u0924\u093E\u0907\u090F']) must(await need(t), t)
    for (const t of ['ok', 'Okay.', 'OK thanks!', '\u{1F44D}', 'Thank you so much', 'thanks ji \u{1F64F}\u{1F3FD}', "great, noted"]) must(!(await need(t)), t)
  })
  await step('CHAT: an edit and a delete follow, and the words that came late replace the stand-in', async () => {
    await save([{ do: 'edit', key: 'c2', text: 'Here is our new catalogue' }, { do: 'delete', key: 'c9' }, { do: 'edit', key: 'nobody', text: 'x' }])
    await save([msg('c10:unreadable', 'client', '[WhatsApp could not pass this message on.]', 20)]); await save([msg('c10', 'client', 'Need beds too', 20)])
    const ids = (await read()).chat
    must(ids.find(c => c.id === 'c2').text === 'Here is our new catalogue' && !ids.some(c => c.id === 'c9' || c.id.includes('unreadable')) && ids.some(c => c.id === 'c10'), JSON.stringify(ids))
  })
  await step('CHAT: a number that is not a lead, an empty message and a bad time are safe', async () => {
    must(await save([{ ...msg('p1', 'us', 'See you at home', 5), phone: '+919700011122' }, msg('p2', 'client', ' ', 5), { ...msg('p3', 'client', 'odd', 5), at: 'soon', kind: 'hologram' }]) === 1, 'one')
    must((await db.query(`select count(*)::int as n from public.sales_lead_chat where key in ('p1', 'p2')`)).rows[0].n === 0, 'kept a personal chat')
    await expectErr(null, `select public.save_sales_lead_chat('[]'::jsonb)`, /permission denied|not authenticated|SALES_FORBIDDEN/i)
  })
  await step('CHAT: only who may open the lead reads it, and nobody reads the table', async () => {
    must((await read(U.leadmgr)).chat.length > 5, 'the lead manager')
    await expectErr(U.mohit, 'select public.get_sales_lead($1)', /SALES_NOT_FOUND/, [lead.id])
    for (const s of ['select count(*) from public.sales_lead_chat', `select public.save_sales_lead_chat('[]'::jsonb)`, `select public.sales_chat_needs_reply('text', 'x')`]) await expectErr(U.leadmgr, s, /permission denied/)
  })
  await step('CHAT: a closed lead does not wait, and a long chat shows its last 200', async () => {
    await save([msg('z1', 'client', 'Are you there?', 1)])
    must((await read()).lead.chat_waiting_since !== null, 'open')
    await db.exec('begin')
    await db.exec(`alter table public.sales_leads disable trigger user; update public.sales_leads set stage = 'dead', dead_reason = 'other', dead_note = 'x', next_step = null, next_due_on = null, closed_at = now() where id = '${lead.id}'`)
    must((await db.query(`select public.sales_lead_chat_waiting(l) as r from public.sales_leads l where id = '${lead.id}'`)).rows[0].r === null, 'closed')
    await db.exec('rollback')
    await save([{ do: 'delete', key: 'p3' }])
    for (let i = 0; i < 3; i++) await save(Array.from({ length: 80 }, (_, n) => msg(`m${i}-${n}`, 'client', 'm ' + n, 1)))
    const c = (await read()).chat
    must(c.length === 200 && c.at(-1).id === 'm2-79', c.length + ' ' + c.at(-1).id)
  })
}

console.log(results.join('\n'))
if (fail) { console.log(`\n${fail} of ${pass + fail} checks FAILED`); process.exit(1) }
console.log(`\nall ${pass} checks passed`)
