// "Client confirmed the order?" (owner, 8 Dec 2026): the real pop-up in jsdom, with the database calls answered here.
// Run: npm run test:file -- src/components/salesLeads/convertDialog.dom.test.tsx
import { mount } from '@/lib/testing/domHarness'
import '@/lib/testing/cssModuleStub'
import { afterEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime'
import type { LeadQuotation, LeadQuotations } from '@/lib/quotations/api'
import { convertNeeds } from '@/lib/salesLeads/board'
import { draftMadeHref, draftMadeNotice } from '@/lib/orders/draftsView'
import { convertChecks, ConvertDialog, ConvertLead } from './ConvertDialog'

const LEAD = { id: 'lead-1', lead_no: 1201, name: 'Hotel Aravali', phone: '+919876543210', stage: 'negotiation' }
const quote = (n: number, o: Partial<LeadQuotation> = {}): LeadQuotation => ({
  id: `q${n}`, quote_no: `QT-MS-0100${n}`, status: 'sent', updated_at: '2026-11-19T10:00:00Z', owner_name: 'Mohit Sharma', version_no: null, value: 450000, ...o })
const data = (o: Partial<LeadQuotations> = {}): LeadQuotations => ({ open: true, may_create: true, quotations: [quote(1)], ...o })
const line = (o: Record<string, unknown> = {}) => ({ id: 'l1', area_id: null, name: 'Chair', size_text: '18 × 21', spec: '', material: 'Ash', finish: null,
  qty_per_unit: null, qty_fixed: 10, unit_price: 5000, tax_rate: 18, image_path: 'p/chair.jpg', is_optional: false, client_note: '', ...o })
const got = (o: Record<string, unknown> = {}) => ({ quotation: { id: 'q1', quote_no: 'QT-MS-01001', status: 'sent' }, owner_name: 'Mohit Sharma', may_edit: true,
  areas: [], lines: [line()], events: [], pi: null, ...o })
const HAS_PI = got({ pi: { id: 'sub-9', draft_reference: 'D-9', status: 'draft' } })
const doc = (price: number) => ({ client_name: 'Hotel Aravali', project_name: null, gst_mode: 'cgst_sgst', discount_pct: 0, fabric_amount: 0, packing_amount: 0,
  transport_note: null, valid_days: 15, notes: null, areas: [], lines: [line({ unit_price: price })] })

type Reply = { data: unknown; error: { message: string } | null }
function fake(d: LeadQuotations, o: { got?: unknown; refuse?: Record<string, string>; move?: unknown; versions?: Record<number, unknown> } = {}) {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = []
  return {
    calls,
    client: {
      rpc: async (fn: string, args: Record<string, unknown> = {}): Promise<Reply> => {
        calls.push({ fn, args })
        if (o.refuse && fn in o.refuse) return { data: null, error: { message: o.refuse[fn] } }
        if (fn === 'quotation_for_lead') return { data: d, error: null }
        if (fn === 'quotation_my_access') return { data: { create: true, edit: false, view_all: false, admin: false }, error: null }
        if (fn === 'quotation_start') return { data: 'new-q', error: null }
        if (fn === 'quotation_get') return { data: o.got ?? got(), error: null }
        if (fn === 'quotation_version_get') return { data: o.versions?.[args.p_version_no as number] ?? null, error: null }
        if (fn === 'move_sales_lead') return { data: o.move ?? { status: 'moved', lead: { ...LEAD, stage: 'converted' } }, error: null }
        return { data: null, error: null }
      },
    },
  }
}

const mounted: Array<{ unmount: () => void }> = []
const realFetch = globalThis.fetch
afterEach(() => { for (const m of mounted.splice(0)) m.unmount(); globalThis.fetch = realFetch })
/** Stands in for /api/quotations/make-pi; returns what the pop-up asked. */
function server(answer: () => Response) {
  const asked: Array<{ url: string; body: unknown }> = []
  globalThis.fetch = (async (url: string, init?: RequestInit) => { asked.push({ url: String(url), body: JSON.parse(String(init?.body ?? 'null')) }); return answer() }) as typeof fetch
  return asked
}
function ui(sb: ReturnType<typeof fake>, o: { lead?: Record<string, unknown>; pick?: string | null; mayMakePi?: boolean } = {}) {
  const seen = { pushes: [] as string[], moved: [] as string[], needs: [] as unknown[], closed: 0 }
  const router = { push: (href: string) => { seen.pushes.push(href) }, replace() {}, prefetch() {}, back() {}, forward() {}, refresh() {} }
  const m = mount(
    createElement(AppRouterContext.Provider, { value: router as never },
      // gcTime Infinity: the default five-minute timer would keep the test process alive after the last test.
      createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } }) },
        createElement(ConvertLead, {
          lead: { ...LEAD, ...o.lead } as never, pick: o.pick ?? null, supabase: sb.client as never, mayMakePi: o.mayMakePi ?? true, mayMakeQuotation: true,
          onClose: () => { seen.closed++ }, onMoved: (l, from) => { seen.moved.push(`${from}>${l.stage}`) }, onNeeds: (_l, missing, q) => { seen.needs.push([missing, q]) },
        }))))
  mounted.push(m)
  return { u: m, seen }
}
// The pop-up reads the list, then the picked quotation, then loads the PI code on demand: wait for the words, not a number of turns.
async function until(u: { settle: () => Promise<void>; text: () => string }, re: RegExp) { for (let i = 0; i < 60 && !re.test(u.text()); i++) await u.settle() }
const called = (sb: ReturnType<typeof fake>, fn: string) => sb.calls.filter(c => c.fn === fn)

describe('Client confirmed the order? — what it shows', () => {
  test('one quotation is picked for the person; its checks and what will happen are said before anything is written', async () => {
    const sb = fake(data()); const { u } = ui(sb); await until(u, /each with a name/)
    assert.match(u.text(), /Hotel Aravali moves from Negotiation to Converted once its PI draft is made\./)
    assert.match(u.text(), /1 product, each with a name, quantity, price and picture/); assert.match(u.text(), /You can make PIs in Order Management/)
    assert.match(u.text(), /Nothing is sent to anyone: the PI stays a Draft until you submit it there\./)
    assert.equal(u.button(/Make PI draft/).disabled, false)
    assert.deepEqual([...new Set(sb.calls.map(c => c.fn))], ['quotation_for_lead', 'quotation_get'], 'opening the pop-up only reads')
  })
  test('several quotations: nothing is picked for the person, and the button waits for the choice; Lost and Archived are not offered', async () => {
    const sb = fake(data({ quotations: [quote(1, { quote_name: 'Teak, no fabric' }), quote(2), quote(3, { status: 'lost' }), quote(4, { status: 'archived' })] })); const { u } = ui(sb); await until(u, /QT-MS-01002/)
    assert.equal(u.all('input[type=radio]').length, 2); assert.equal(u.button(/Make PI draft/).disabled, true)
    // the internal name (11 Dec 2026) tells the two apart; a quotation with none shows its number alone
    assert.deepEqual(u.all('label b').map(b => b.textContent), ['QT-MS-01001 · Teak, no fabric', 'QT-MS-01002'])
    assert.equal(called(sb, 'quotation_get').length, 0)
    u.click(u.all('input[type=radio]')[1]); await until(u, /each with a name/)
    assert.equal(called(sb, 'quotation_get')[0].args.p_id, 'q2'); assert.equal(u.button(/Make PI draft/).disabled, false)
  })
  test('"Create PI draft" on a quotation line opens it with that quotation picked', async () => {
    const sb = fake(data({ quotations: [quote(1), quote(2)] })); const { u } = ui(sb, { pick: 'q2' }); await until(u, /each with a name/)
    assert.equal(u.all<HTMLInputElement>('input[type=radio]')[1].checked, true)
  })
  test('a product without a picture stops it: the line says so and the button opens the quotation instead', async () => {
    const sb = fake(data(), { got: got({ lines: [line({ image_path: null })] }) }); const { u, seen } = ui(sb); await until(u, /before this can become a PI/)
    assert.match(u.text(), /1 product needs a picture .* before this can become a PI\./)
    assert.ok(!u.all('button').some(b => /Make PI draft/.test(b.textContent ?? '')))
    u.click(u.button(/Open the quotation/))
    assert.deepEqual(seen.pushes, ['/quotations/q1']); assert.equal(seen.closed, 1)
    assert.equal(called(sb, 'move_sales_lead').length + called(sb, 'quotation_set_status').length, 0, 'nothing was changed')
  })
  test('the saved quotation differs from the version last sent: a warning that does not stop', async () => {
    const sb = fake(data({ quotations: [quote(1, { version_no: 2 })] }), { versions: { 2: doc(5000), 0: doc(5500) } }); const { u } = ui(sb); await until(u, /changed after v2/)
    assert.match(u.text(), /The saved quotation was changed after v2 was sent\. The PI is made from the saved copy/)
    assert.equal(u.button(/Make PI draft/).disabled, false)
  })
  test('the same as the version last sent, or the versions cannot be read: no warning, and it is not stopped', async () => {
    const same = ui(fake(data({ quotations: [quote(1, { version_no: 2 })] }), { versions: { 2: doc(5000), 0: doc(5000) } })); await until(same.u, /each with a name/)
    assert.ok(!/changed after/.test(same.u.text()))
    const unread = ui(fake(data({ quotations: [quote(1, { version_no: 2 })] }), { refuse: { quotation_version_get: 'boom' } })); await until(unread.u, /each with a name/)
    assert.ok(!/changed after/.test(unread.u.text())); assert.equal(unread.u.button(/Make PI draft/).disabled, false)
  })
  test('no Order Management → Create: said before anything is tried, and nothing can be made', async () => {
    const { u } = ui(fake(data()), { mayMakePi: false }); await until(u, /Order Management → Create/)
    assert.equal(u.button(/Make PI draft/).disabled, true)
  })
  test('no quotation yet: make the quotation first (owner decision 1), and the button opens New quotation with this lead', async () => {
    const sb = fake(data({ quotations: [] })); const { u, seen } = ui(sb); await until(u, /has no quotation yet/)
    assert.match(u.text(), /A PI you already have in Excel can be imported into it\./)
    u.click(u.button(/Make quotation/)); for (let i = 0; i < 20 && seen.pushes.length === 0; i++) await u.settle()
    assert.equal(called(sb, 'quotation_start').length, 0, 'the New quotation window asks its name and makes it'); assert.deepEqual(seen.pushes, ['/quotations?new=1&lead=lead-1'])
    assert.equal(called(sb, 'move_sales_lead').length, 0, 'the lead stays where it is')
  })
  test('only Lost or Archived quotations: said as it is', async () => {
    const a = ui(fake(data({ quotations: [quote(1, { status: 'lost' })] }))); await until(a.u, /has only Lost or Archived quotations/)
    assert.ok(a.u.button(/Make quotation/))
  })
  test('no Quotations access: said, with only the way out', async () => {
    const b = ui(fake({ open: false, may_create: false, quotations: [] })); await until(b.u, /do not have Quotations access/)
    assert.deepEqual(b.u.all('button').map(x => x.textContent), ['Keep it where it is'])
  })
})

describe('Client confirmed the order? — what it does', () => {
  test('a quotation that already has its PI: only the lead moves, then the draft opens (pressing again never makes a second PI)', async () => {
    const sb = fake(data(), { got: HAS_PI }); const { u, seen } = ui(sb); await until(u, /already has its PI draft/)
    u.click(u.button(/Move to Converted/)); for (let i = 0; i < 40 && seen.pushes.length === 0; i++) await u.settle()
    const move = called(sb, 'move_sales_lead')
    assert.equal(move.length, 1); assert.deepEqual({ id: move[0].args.p_id, to: move[0].args.p_to, from: move[0].args.p_expected_from }, { id: 'lead-1', to: 'converted', from: 'negotiation' })
    assert.deepEqual(seen.moved, ['negotiation>converted']); assert.deepEqual(seen.pushes, ['/orders/drafts/sub-9']); assert.equal(seen.closed, 1)
    assert.equal(called(sb, 'create_order_submission').length + called(sb, 'quotation_set_status').length, 0)
  })
  test('the lead cannot be moved: the person is told the PI draft exists and the lead is where it was; nothing opens', async () => {
    const sb = fake(data(), { got: HAS_PI, refuse: { move_sales_lead: 'SALES_CHANGED: This lead has moved since you opened it. The board has been refreshed.' } })
    const { u, seen } = ui(sb); await until(u, /already has its PI draft/)
    u.click(u.button(/Move to Converted/)); await until(u, /was not moved to Converted/)
    assert.match(u.text(), /The PI draft is made \(Orders → PI Drafts\), but the lead was not moved to Converted: This lead has moved since you opened it\./)
    assert.deepEqual(seen.pushes, []); assert.deepEqual(seen.moved, []); assert.equal(u.button(/Move to Converted/).disabled, false, 'it can be tried again')
  })
  test('the database asks for a fact on the lead: the usual box is asked to, with the quotation remembered', async () => {
    const sb = fake(data(), { got: HAS_PI, move: { status: 'needs', missing: ['value'], lead: LEAD } }); const { u, seen } = ui(sb); await until(u, /already has its PI draft/)
    u.click(u.button(/Move to Converted/)); for (let i = 0; i < 40 && seen.needs.length === 0; i++) await u.settle()
    assert.deepEqual(seen.needs, [[['value'], 'q1']]); assert.deepEqual(seen.pushes, []); assert.deepEqual(seen.moved, [])
  })
  test('a lead that is already Converted only has its PI draft opened: nothing moves', async () => {
    const sb = fake(data(), { got: HAS_PI }); const { u, seen } = ui(sb, { lead: { stage: 'converted' } }); await until(u, /already has its PI draft/)
    assert.match(u.text(), /is already Converted/)
    u.click(u.button(/Open the PI draft/))
    assert.deepEqual(seen.pushes, ['/orders/drafts/sub-9']); assert.equal(called(sb, 'move_sales_lead').length, 0)
  })
  test('the quotation lost its picture while the pop-up was open: the server says so, the pop-up reads it again, nothing is made', async () => {
    const o: { got: unknown } = { got: got() }
    const sb = fake(data(), o); const { u, seen } = ui(sb); await until(u, /each with a name/)
    o.got = got({ lines: [line({ image_path: null })] })
    const asked = server(() => new Response(JSON.stringify({ error: 'CHANGED' }), { status: 409 }))
    u.click(u.button(/Make PI draft/)); await until(u, /before this can become a PI/)
    assert.match(u.text(), /before this can become a PI/)
    assert.deepEqual(asked, [{ url: '/api/quotations/make-pi', body: { quotationId: 'q1' } }], 'one request')
    assert.deepEqual(seen.pushes, []); assert.equal(called(sb, 'move_sales_lead').length, 0)
  })
  test('made on the server: one request, then the lead moves and the new PI opens with what made it', async () => {
    const sb = fake(data()); const { u, seen } = ui(sb); await until(u, /each with a name/)
    const asked = server(() => new Response(JSON.stringify({ submissionId: 'sub-1', draftReference: 'D-1', linkError: null, extrasLeftOut: 2, existed: false })))
    u.click(u.button(/Make PI draft/)); for (let i = 0; i < 40 && seen.pushes.length === 0; i++) await u.settle()
    assert.equal(asked.length, 1)
    assert.deepEqual(seen.moved, ['negotiation>converted']); assert.deepEqual(seen.pushes, ['/orders/drafts/sub-1?made=QT-MS-01001&extras=2'])
    assert.equal(called(sb, 'create_order_submission').length + called(sb, 'quotation_set_status').length, 0, 'the browser makes nothing itself')
  })
  test('no answer from the server: the person is told to look in PI Drafts first, and the lead stays', async () => {
    const sb = fake(data()); const { u, seen } = ui(sb); await until(u, /each with a name/)
    server(() => { throw new TypeError('Failed to fetch') })
    u.click(u.button(/Make PI draft/)); await until(u, /No answer from the server/)
    assert.match(u.text(), /Look in Orders → PI Drafts before trying again, so you do not make it twice\./)
    assert.deepEqual(seen.pushes, []); assert.equal(called(sb, 'move_sales_lead').length, 0)
    assert.equal(u.button(/Make PI draft/).disabled, false, 'it can be tried again')
  })
})

describe('Client confirmed the order? — while the PI is made (9 Dec 2026)', () => {
  test('each step is listed as it starts: the finished ones ticked, the one under way named, the button busy', () => {
    const m = mount(createElement(ConvertDialog, {
      lead: LEAD as never, quotes: [quote(1)], picked: 'q1', checks: [], hasPi: false, done: false, closedOnly: false, blank: null,
      mayMakeQuotation: true, running: 'Storing the PI…', steps: ['Checking the quotation…', 'Collecting the pictures…', 'Storing the PI…'], error: '',
      onPick() {}, onClose() {}, onGo() {}, onMakeQuotation() {}, onOpenQuotation: null,
    }))
    mounted.push(m)
    const items = m.all('ol[aria-label="Making the PI draft"] li')
    assert.deepEqual(items.map(li => li.textContent), ['Checking the quotation…', 'Collecting the pictures…', 'Storing the PI…'])
    assert.equal(items.filter(li => li.className).length, 1, 'only the last one is the step under way')
    assert.equal(m.button(/Storing the PI…/).disabled, true)
    assert.doesNotMatch(m.text(), /Makes a PI draft in Orders/, 'the explanation gives way to the progress')
  })
  test('one press runs once: a second press while it runs is ignored', () => {
    const src = readFileSync('src/components/salesLeads/ConvertDialog.tsx', 'utf8')
    assert.ok(src.includes('if (!x || busy.current) return'))
    assert.ok(src.includes('busy.current = false'), 'and is released when the run ends, so a failure can be tried again')
  })
  test('a PI made here opens with what made it; left-off pictures are said there, a failed link is said here', () => {
    assert.equal(draftMadeHref('sub-1', 'QT-N-01031', 0), '/orders/drafts/sub-1?made=QT-N-01031')
    assert.equal(draftMadeHref('sub-1', 'QT-N-01031', 2), '/orders/drafts/sub-1?made=QT-N-01031&extras=2')
    assert.deepEqual(draftMadeNotice('QT-N-01031', null), { made: 'PI draft made from QT-N-01031. Check it, then follow the next steps.', extrasNote: null, choicesNote: null })
    assert.match(draftMadeNotice('QT-N-01031', '2')?.extrasNote ?? '', /^2 of the client's extra pictures were left off the PI/)
    assert.equal(draftMadeNotice(null, '2'), null); assert.equal(draftMadeNotice('x'.repeat(41), null), null)
    assert.equal(draftMadeNotice('QT-1', 'abc')?.extrasNote, null); assert.equal(draftMadeNotice('QT-1', '-1')?.extrasNote, null)
    // Client choices that did not reach Approvals (fabric selection step 3): a count, or -1 when the copying stopped.
    assert.equal(draftMadeHref('sub-1', 'QT-N-01031', 0, 2), '/orders/drafts/sub-1?made=QT-N-01031&choices=2')
    assert.match(draftMadeNotice('QT-1', null, '2')?.choicesNote ?? '', /^The client choices of 2 products did not all reach Approvals/)
    assert.match(draftMadeNotice('QT-1', null, '-1')?.choicesNote ?? '', /could not be copied to Approvals/)
    assert.equal(draftMadeNotice('QT-1', null, 'x')?.choicesNote, null); assert.equal(draftMadeNotice('QT-1', null, '0')?.choicesNote, null)
    const src = readFileSync('src/components/salesLeads/ConvertDialog.tsx', 'utf8')
    assert.ok(src.includes('if (linkError) setError('), 'a failed link stays on the pop-up: the quotation could otherwise make a second PI')
    assert.ok(src.includes('else leave(madeHere ? draftMadeHref(id, x.quote_no, extrasLeftOut, choicesLeftOut) : draftDetailHref(id))'))
  })
})

describe('Client confirmed the order? — the rules behind it', () => {
  const check = (o: Partial<Parameters<typeof convertChecks>[0]> = {}) =>
    convertChecks({ quoteNo: 'QT-1', status: 'sent', hasPi: false, mayEdit: true, waits: null, products: 24, mayMakePi: true, changedSince: null, ...o })
  test('the lines and whether the quotation is where the stop is fixed', () => {
    assert.deepEqual(check().checks.map(c => c.state), ['ok', 'ok']); assert.match(check().checks[0].text, /^24 products, /)
    assert.deepEqual(check({ changedSince: 3 }).checks.map(c => c.state), ['ok', 'ok', 'warn'])
    assert.deepEqual([check({ waits: 'x' }).checks[0], check({ waits: 'x' }).fixable], [{ state: 'stop', text: 'x' }, true])
    assert.equal(check({ waits: 'x', changedSince: 3 }).checks.length, 2, 'no warning on top of a stop')
    const mayNot = check({ mayEdit: false }); assert.match(mayNot.checks[0].text, /Only the owner of QT-1/); assert.equal(mayNot.fixable, false)
    assert.match(check({ status: 'confirmed' }).checks[0].text, /confirmed without a PI/)
    assert.deepEqual(check({ hasPi: true, status: 'confirmed', mayEdit: false, mayMakePi: false }).checks, [{ state: 'ok', text: 'QT-1 already has its PI draft' }])
    assert.equal(check({ mayMakePi: false }).fixable, false)
  })
  test('what the lead itself needs is asked BEFORE the PI draft is made: the same facts move_sales_lead asks for Converted', () => {
    const lead = { stage: 'negotiation' as const, first_contact_at: null, requirement: 'Chairs', expected_value_paise: 100 }
    assert.deepEqual(convertNeeds(lead), [])
    assert.deepEqual(convertNeeds({ ...lead, requirement: null, expected_value_paise: null }), ['requirement', 'value'])
    assert.deepEqual(convertNeeds({ ...lead, stage: 'new' }), ['contact']); assert.deepEqual(convertNeeds({ ...lead, stage: 'new', first_contact_at: '2026-12-01' }), [])
    const sql = readFileSync('supabase/migrations/20270728000100_sales_potential_without_value.sql', 'utf8')
    for (const rule of ["v_from_rank <= 1 and p_to <> 'visit_meeting' and v_row.first_contact_at is null", 'v_rank >= 3 and v_row.requirement is null', 'v_rank >= 4 and v_row.expected_value_paise is null']) assert.ok(sql.includes(rule), rule)
  })
  test('the order is the safety: the PI draft is made first, the lead moves after; every move to Converted opens the pop-up', () => {
    const src = readFileSync('src/components/salesLeads/ConvertDialog.tsx', 'utf8')
    const made = src.indexOf("await fetch('/api/quotations/make-pi'"), moved = src.indexOf("await moveLead(supabase, lead.id, 'converted'")
    assert.ok(made > 0 && moved > made)
    assert.match(readFileSync('src/app/api/quotations/make-pi/route.ts', 'utf8'), /const ready = q\.status === 'draft' \? setStatus\(s as never, q\.id, 'negotiating'\) : null\s*ready\?\.catch[\s\S]{0,200}const made = await makePiDraft\(s, q, \{/) // the server moves it while the pictures load
    const work = readFileSync('src/components/salesLeads/useLeadWork.tsx', 'utf8')
    assert.ok(work.includes("if (to === 'converted') return openConvert(lead)"))
    assert.ok(work.includes("if (to === 'converted') return setDialog({ type: 'convert', lead: now, pick })"), 'the box that asks a fact hands over to the pop-up, it does not move the lead')
    assert.ok(readFileSync('src/components/salesLeads/LeadQuotes.tsx', 'utf8').includes('work.openConvert(lead, x.id)'), 'one door (owner decision 3)')
  })
})

describe('Make PI draft, faster (phase 3, 9 Dec 2026), and on the server (9 Dec 2026)', () => {
  const src = (p: string) => readFileSync(p, 'utf8').replace(/\r/g, '')
  const ROUTE = 'src/app/api/quotations/make-pi/route.ts'
  test('the moved status is waited for after the pictures and BEFORE anything is created, so its failure still makes nothing', () => {
    const lib = src('src/lib/quotations/toPiDraft.ts')
    const built = lib.indexOf('const { bytes, extrasLeftOut } = await piWorkbookFor(s, q, how.shrink)')
    const ready = lib.indexOf('await how.ready', built)
    const create = lib.indexOf("s.rpc('create_order_submission'")
    assert.ok(built > 0 && built < ready && ready < create)
    assert.ok(src(ROUTE).includes('ready?.catch(() => {})'), 'an early failure is not reported as unhandled')
  })
  test('the main pictures and the extras download in one wave; a missing main picture still stops it, a missing extra never does', () => {
    const lib = src('src/lib/quotations/toPiDraft.ts')
    const body = lib.slice(lib.indexOf('export async function loadPictures'), lib.indexOf('export async function piWorkbookFor'))
    assert.ok(body.includes('const [, loaded] = await Promise.all([') && (body.match(/await Promise\.all\(/g) ?? []).length === 1, 'one wait, not two in a row')
    assert.ok(body.includes("throw new Error('A product picture could not be loaded.") && body.includes('} catch { return null }'))
  })
  test('the server makes it with the CALLER\'s session and Orders\' own checks: no privilege of its own, the workbook still stored', () => {
    const route = src(ROUTE)
    assert.ok(route.includes("import { createClient } from '@/lib/supabase/server'") && !route.includes('adminClient'), 'the caller\'s cookies, never the service role')
    assert.ok(route.includes('process: (submissionId, sourceWorkbookPath) => processDraftFor(user.id, { submissionId, sourceWorkbookPath })'), 'the same checks, lease, parse and save as an uploaded PI')
    const lib = src('src/lib/quotations/toPiDraft.ts')
    assert.ok(lib.includes("s.storage.from('order-files').upload(path,") && !lib.includes('fetch('), 'the workbook is stored under the draft; nothing goes back over the office line')
    const pd = src('src/app/api/orders/import/process-draft/route.ts')
    const post = pd.slice(pd.indexOf('export async function POST'), pd.indexOf('export async function processDraftFor'))
    assert.ok(post.includes('await authClient.auth.getUser()') && post.includes('return processDraftFor(user.id, body)'), 'an upload still signs in from its own session first')
    assert.ok(route.includes(".resize(EXTRA_EDGE_PX, EXTRA_EDGE_PX, { fit: 'inside', withoutEnlargement: true })") && route.includes(".flatten({ background: '#ffffff' })") && route.includes('.jpeg({ quality: 82 })'), 'extra pictures as the browser made them')
    assert.ok(route.includes("return NextResponse.json({ error: 'CHANGED' }, { status: 409 })") && route.includes('existed: true'), 'a changed quotation makes nothing; one with its PI only says which')
  })
  test('the pop-up presses once: one request to the server, then the lead moves', () => {
    const dialog = src('src/components/salesLeads/ConvertDialog.tsx')
    assert.equal((dialog.match(/fetch\('\/api\/quotations\/make-pi'/g) ?? []).length, 1)
    assert.ok(!dialog.includes('makePiDraft') && !dialog.includes('preloadPiWorkbook'), 'no Excel code in the browser any more')
    assert.ok(dialog.includes("if (res.status === 409 && r.error === 'CHANGED') { await read.refetch(); return }"))
  })
})
