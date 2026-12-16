// Rehearsal for 20271026000000 (ClickUp draft orders: products saved). Runs the REAL migrations 20270713000000 and
// 20271026000000 in an in-memory Postgres (PGlite) over a stub of what they touch. Run:
//   node supabase/tests/clickup_order_sheets_pglite.mjs <dir with @electric-sql/pglite installed>
// Expected last line: "all N checks passed". It does NOT prove the real database has the same schema.
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import assert from 'node:assert/strict'

const PGLITE_DIR = process.argv[2]
if (!PGLITE_DIR) { console.error('usage: node clickup_order_sheets_pglite.mjs <dir with @electric-sql/pglite installed>'); process.exit(2) }
const { PGlite } = createRequire(resolve(PGLITE_DIR) + '/')('@electric-sql/pglite')
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const sql = name => readFileSync(`${REPO}/supabase/migrations/${name}`, 'utf8').replace(/\r/g, '')

const db = new PGlite()
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create table public.users (id uuid primary key);
  insert into public.users values ('00000000-0000-4000-8000-000000000001');
  create schema storage;
  create table storage.buckets (id text primary key, name text not null, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
  grant usage on schema public, storage to anon, authenticated, service_role;
`)
await db.exec(sql('20270713000000_clickup_draft_orders.sql'))
await db.exec(`grant select on public.clickup_draft_orders to service_role`)
await db.exec(sql('20271026000000_clickup_order_sheets.sql'))

let n = 0
const check = (name, ok) => { n += 1; assert.ok(ok, name); console.log(`  ok ${n} - ${name}`) }
const fails = async (q, code, name) => {
  try { await db.exec(q) } catch (e) { check(`${name} (${e.code})`, e.code === code); return }
  check(`${name}: should have failed`, false)
}
const one = async (q, args) => (await db.query(q, args)).rows[0]
const claim = (v = 1) => one(`select * from public.claim_clickup_order_sheet($1)`, [v])
const save = (c, sheet, items = [], by = null) =>
  one(`select public.save_clickup_order_sheet($1, $2, $3, $4, $5) as gone`, [c.draft_id, c.read_key, JSON.stringify(sheet), JSON.stringify(items), by]).then(r => r.gone)
const sheetOf = id => one(`select * from public.clickup_order_sheets where draft_id = $1`, [id])
const ADMIN = '00000000-0000-4000-8000-000000000001'
const item = (row, image_path = null) => ({ sheet_row: row, code: `C-${row}`, name: 'Bed', quantity: 2, rate: 1000.5, total: 2001, image_path })

await db.exec(`insert into public.clickup_draft_orders (clickup_id, order_no, name, files) values
  ('t1', '050', '050 Old', '[{"id":"a.xlsx"}]'), ('t2', '535', '535 New', '[{"id":"b.xlsx"},{"id":"c.xlsx"}]'), ('t3', null, 'No number', '[]')`)
await db.exec(`set role service_role`)

// 1. The queue
const first = await claim()
check('the newest order number comes first', first.clickup_id === 't2')
check('the key is the reader version and the files', /^1:[0-9a-f]{32}$/.test(first.read_key))
const second = await claim()
const third = await claim()
check('then the older one, then the one with no number', second.clickup_id === 't1' && third.clickup_id === 't3')
check('an order being read is not handed out twice', (await claim()) === undefined)

// 2. Saving
check('a first save leaves no unused picture', (await save(first, { state: 'saved', file_id: 'b.xlsx', header: { kind: 'pi' }, subtotal: 2001, grand_total: 2361.18 }, [item(32, 't2/pi/b.xlsx/32.jpg'), item(33)])).length === 0)
let s = await sheetOf(first.draft_id)
check('the sheet is saved with its figures', s.state === 'saved' && Number(s.subtotal) === 2001 && Number(s.grand_total) === 2361.18 && s.line_count === 2 && s.attempts === 0)
check('a saved order is not read again', (await claim()) === undefined)
const gone = await save(first, { state: 'saved', file_id: 'b.xlsx', header: {}, subtotal: 1 }, [item(40, 't2/pi/b.xlsx/40.jpg')])
check('a second save replaces the lines and names the picture left over', gone.join() === 't2/pi/b.xlsx/32.jpg' && (await sheetOf(first.draft_id)).line_count === 1)
await save(third, { state: 'no_excel', reason: 'No Excel' })
check('an order with no Excel is settled', (await sheetOf(third.draft_id)).state === 'no_excel')

// 3. Failures come back, five times at most
const later = id => db.query(`update public.clickup_order_sheets set claimed_at = now() - interval '11 minutes' where draft_id = $1`, [id])
for (let i = 2; i <= 5; i += 1) { await later(second.draft_id); const again = await claim(); check(`try ${i} of a failing order`, again?.clickup_id === 't1') }
await later(second.draft_id)
check('after five tries it is left alone', (await claim()) === undefined && (await sheetOf(second.draft_id)).attempts === 5)
check('it stays waiting, never shown as saved', (await sheetOf(second.draft_id)).state === 'waiting')

// 4. A pick by hand
await save(first, { state: 'saved', file_id: 'c.xlsx', header: {}, subtotal: 5 }, [item(50, 't2/pi/c.xlsx/50.jpg')], ADMIN)
s = await sheetOf(first.draft_id)
check('an Administrator can pick another Excel', s.file_id === 'c.xlsx' && s.picked_file_id === 'c.xlsx' && s.picked_by === ADMIN)
const refused = await save(first, { state: 'saved', file_id: 'b.xlsx', header: {}, subtotal: 9 }, [item(32, 't2/pi/b.xlsx/32.jpg')])
check('the job never replaces the pick, and hands its own pictures back', refused.join() === 't2/pi/b.xlsx/32.jpg' && Number((await sheetOf(first.draft_id)).subtotal) === 5)

// 5. A better reader, or changed files, read the order again
const better = await claim(2)
check('a higher reader version reads the orders again, with the pick', better.clickup_id === 't2' && better.picked_file_id === 'c.xlsx')
await save(better, { state: 'saved', file_id: 'c.xlsx', header: {}, subtotal: 6 }, [item(50, 't2/pi/c.xlsx/50.jpg')])
check('the pick survives that', (await sheetOf(better.draft_id)).picked_by === ADMIN)
check('an order that had failed gets fresh tries', (await claim(2)).clickup_id === 't1')
await db.exec(`reset role; update public.clickup_draft_orders set files = '[{"id":"d.xlsx"}]' where clickup_id = 't2'; set role service_role`)
const changed = await claim(2)
check('changed files are read again', changed.clickup_id === 't2')
await save(changed, { state: 'saved', file_id: 'd.xlsx', header: {}, subtotal: 7 }, [item(1)])
s = await sheetOf(changed.draft_id)
check('a pick whose Excel is gone no longer holds', s.file_id === 'd.xlsx' && s.picked_file_id === null && s.picked_by === null)

// 6. Refusals and access
await fails(`select public.save_clickup_order_sheet('${first.draft_id}', 'k', '{"state":"waiting"}', '[]')`, '22023', 'an unknown state is refused')
await fails(`select public.save_clickup_order_sheet('${first.draft_id}', 'k', '{}', '[]')`, '22023', 'a sheet with no state is refused')
for (const role of ['authenticated', 'anon']) {
  await db.exec(`reset role; set role ${role}`)
  await fails(`select * from public.clickup_order_sheets`, '42501', `${role} cannot read the sheets`)
  await fails(`select * from public.clickup_order_items`, '42501', `${role} cannot read the lines`)
  await fails(`select * from public.claim_clickup_order_sheet(1)`, '42501', `${role} cannot claim`)
  await fails(`select public.save_clickup_order_sheet('${first.draft_id}', 'k', '{"state":"saved"}', '[]')`, '42501', `${role} cannot save`)
}
await db.exec(`reset role; delete from public.clickup_draft_orders where clickup_id = 't2'`)
check('deleting the draft takes its sheet and lines along', (await one(`select count(*)::int as c from public.clickup_order_items`)).c === 0)

console.log(`all ${n} checks passed`)
