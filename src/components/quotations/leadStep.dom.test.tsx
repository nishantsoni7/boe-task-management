// Every quotation starts from a Sales lead (owner, 20 Nov 2026): the lead step shows what will be copied, never asks for the client, and
// lets the desk put the quotation on a salesperson's page. Runs the real component in jsdom against a fake database.
import { mount } from '@/lib/testing/domHarness'
import '@/lib/testing/cssModuleStub'
import { afterEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { act, createElement } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { LeadStep, type StartChoice } from './LeadStep'

// next/link (inside AppLink, the New lead window's link to Sales) calls `self.requestIdleCallback`; node has no `self`.
Object.defineProperty(globalThis, 'self', { value: globalThis, configurable: true, writable: true })

const LEAD = { id: 'lead-1', lead_no: 12406, name: 'Babylon Resort', phone: '+919876543210', email: 'gm@example.invalid', location: 'Hyderabad', requirement: '56 rooms, teak, ready in 12 weeks', assigned_to: 'u-mohit', holder_name: 'Mohit Sharma' }
const NAMELESS = { ...LEAD, id: 'lead-2', lead_no: 12407, name: null, email: null, location: null, requirement: null, assigned_to: null, holder_name: null }

function fake(makers: Array<{ id: string; full_name: string }> = [], more: Record<string, (args: Record<string, unknown>) => unknown> = {}) {
  const calls: string[] = []
  const args: Record<string, Record<string, unknown>> = {}
  return {
    calls, args,
    client: {
      rpc: async (fn: string, a: Record<string, unknown> = {}) => {
        calls.push(fn); args[fn] = a
        if (more[fn]) return { data: more[fn](a), error: null }
        if (fn === 'sales_leads_page') return { data: { periods: {}, everyone: 2, unallotted: 1, holders: [], total: 2, rows: [LEAD, NAMELESS] }, error: null }
        if (fn === 'quotation_makers') return { data: makers, error: null }
        return { data: null, error: null }
      },
    },
  }
}

const mounted: Array<{ unmount: () => void }> = []
afterEach(() => { for (const m of mounted.splice(0)) m.unmount() })
function ui(sb: ReturnType<typeof fake>, o: { canAssign?: boolean; askSent?: boolean; onPick?: (c: StartChoice) => Promise<void>; alt?: { label: string; onPick: (c: StartChoice) => Promise<void> }; hint?: string; canAddLead?: boolean; initialLeadId?: string } = {}) {
  const picks: StartChoice[] = []
  const m = mount(createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } }) },
    createElement(LeadStep, {
      supabase: sb.client as never, userId: 'u-me', canAssign: o.canAssign ?? false, askSent: o.askSent, title: 'New quotation', action: 'Start quotation',
      alt: o.alt, hint: o.hint, canAddLead: o.canAddLead, initialLeadId: o.initialLeadId, onClose: () => {}, onPick: o.onPick ?? (async c => { picks.push(c) }),
    })))
  mounted.push(m)
  return { u: m, picks }
}
const ready = async (u: { settle: () => Promise<void> }) => { await u.settle(); await u.settle(); await u.settle() }
/** Every quotation is named as it is started (12 Dec 2026). */
const name = (u: ReturnType<typeof ui>['u'], text = 'Budget option') => u.type(u.one<HTMLInputElement>('input[placeholder="e.g. Teak, no fabric"]'), text)

describe('New quotation: choose the lead', () => {
  test('lists the leads the person may see; nothing is typed about the client; Start waits for a lead', async () => {
    const sb = fake(); const { u } = ui(sb); await ready(u)
    assert.match(u.text(), /Babylon Resort/); assert.match(u.text(), /Lead 12407/)
    assert.equal(u.all('input').length, 1, 'only the search box: no client, phone or project fields')
    assert.equal(u.button('Start quotation').disabled, true)
    assert.ok(!sb.calls.includes('quotation_makers'), 'a salesperson does not even ask who it could be put on')
  })
  test('choosing a lead shows what will be copied, and Start hands it on (own page: no owner)', async () => {
    const sb = fake(); const { u, picks } = ui(sb); await ready(u)
    u.click(u.button(/Babylon Resort/)); await u.settle()
    assert.match(u.text(), /Hyderabad/); assert.match(u.text(), /56 rooms, teak/); assert.match(u.text(), /gm@example\.invalid/); assert.match(u.text(), /Mohit Sharma/)
    assert.match(u.text(), /copied into the quotation/)
    assert.equal(u.button('Start quotation').disabled, true, 'it has no name yet')
    name(u, '   '); await u.settle()
    assert.equal(u.button('Start quotation').disabled, true, 'spaces are no name')
    name(u, '  Teak, no fabric '); await u.settle()
    u.click(u.button('Start quotation')); await ready(u)
    assert.equal(picks[0].name, 'Teak, no fabric')
    assert.equal(picks.length, 1); assert.equal(picks[0].lead.id, 'lead-1'); assert.equal(picks[0].ownerId, null); assert.equal(picks[0].alreadySent, false)
  })
  test('a lead with no name is offered as "Lead N"; Change lead goes back to the list', async () => {
    const { u } = ui(fake()); await ready(u)
    u.click(u.button(/Lead 12407/)); await u.settle()
    assert.match(u.text(), /Lead 12407/); assert.match(u.text(), /nobody yet/)
    u.click(u.button('Change lead')); await u.settle()
    assert.match(u.text(), /Babylon Resort/)
  })
  const DESK = [{ id: 'u-me', full_name: 'Nitish Bansal' }, { id: 'u-mohit', full_name: 'Mohit Sharma' }, { id: 'u-prerna', full_name: 'Prerna Purohit' }]
  const choose = (sel: HTMLSelectElement, value: string) => {
    const w = sel.ownerDocument.defaultView!
    act(() => { Object.getOwnPropertyDescriptor(w.HTMLSelectElement.prototype, 'value')!.set!.call(sel, value); sel.dispatchEvent(new w.Event('change', { bubbles: true })) })
  }
  test('the desk is always asked who it is for: nothing is chosen beforehand, and it cannot start until answered', async () => {
    const sb = fake(DESK); const { u, picks } = ui(sb, { canAssign: true, askSent: true, alt: { label: 'Start empty', onPick: async () => {} } }); await ready(u)
    u.click(u.button(/Babylon Resort/)); await ready(u)
    assert.match(u.text(), /Who is this quotation for\?/)
    assert.equal(u.all('select').length, 0, 'no person is pre-selected, not even the lead\'s holder')
    assert.deepEqual([u.button('Start quotation').disabled, u.button('Start empty').disabled], [true, true])
    u.click(u.button('A sales person')); await u.settle()
    const sel = u.one<HTMLSelectElement>('select')
    assert.equal(sel.value, ''); assert.match(u.text(), /Mohit Sharma · holds the lead/); assert.ok(![...sel.options].some(o => o.value === 'u-me'), '"Me" is its own button')
    assert.equal(u.button('Start quotation').disabled, true, 'choosing "A sales person" is not yet an answer')
    choose(sel, 'u-mohit')
    name(u)
    u.click(u.one<HTMLInputElement>('input[type="checkbox"]'))
    u.click(u.button('Start quotation')); await ready(u)
    assert.equal(picks[0].ownerId, 'u-mohit'); assert.equal(picks[0].alreadySent, true)
  })
  test('the desk answering "Me" starts it on their own page (no owner is sent); changing to a sales person asks which one again', async () => {
    const sb = fake(DESK); const { u, picks } = ui(sb, { canAssign: true }); await ready(u)
    u.click(u.button(/Lead 12407/)); await ready(u)
    name(u)
    u.click(u.button('Me')); await u.settle()
    assert.equal(u.button('Start quotation').disabled, false)
    u.click(u.button('A sales person')); await u.settle()
    assert.equal(u.button('Start quotation').disabled, true)
    u.click(u.button('Me')); await u.settle()
    u.click(u.button('Start quotation')); await ready(u)
    assert.equal(picks[0].ownerId, null)
  })
  test('a refusal from the database shows its reason and the button works again', async () => {
    const { u } = ui(fake(), { onPick: async () => { throw new Error('Lead 12406 is marked Dead; reopen the lead on the Lead Board before making a quotation') } }); await ready(u)
    u.click(u.button(/Babylon Resort/)); await u.settle()
    name(u)
    u.click(u.button('Start quotation')); await ready(u)
    assert.match(u.text(), /marked Dead/); assert.equal(u.button('Start quotation').disabled, false)
  })
})

describe('New quotation: its own name (12 Dec 2026)', () => {
  test('the names already on the lead are shown, and none of them can be used again, capitals and spaces aside', async () => {
    const sb = fake([], { quotation_for_lead: () => ({ open: true, may_create: true, quotations: [{ id: 'q1', quote_name: 'Teak, no fabric' }, { id: 'q2', quote_name: null }] }) })
    const { u, picks } = ui(sb); await ready(u)
    u.click(u.button(/Babylon Resort/)); await ready(u)
    assert.equal(sb.args.quotation_for_lead.p_lead, 'lead-1')
    assert.match(u.text(), /Already on this lead: Teak, no fabric\./)
    name(u, 'TEAK,  no fabric '); await u.settle()
    assert.match(u.text(), /already has a quotation with that name/); assert.equal(u.button('Start quotation').disabled, true)
    name(u, 'Teak with fabric'); await u.settle()
    u.click(u.button('Start quotation')); await ready(u)
    assert.equal(picks[0].name, 'Teak with fabric')
  })
})

describe('New quotation reads the client\'s message or file first (6 Dec 2026)', () => {
  test('the hint is on top; the second button waits for a lead and hands it to its own step', async () => {
    const alts: StartChoice[] = []
    const { u, picks } = ui(fake(), { hint: 'Has the client sent a message, photos or a file?', alt: { label: 'Start empty', onPick: async c => { alts.push(c) } } }); await ready(u)
    assert.match(u.text(), /Has the client sent a message/)
    assert.equal(u.button('Start empty').disabled, true)
    u.click(u.button(/Babylon Resort/)); await u.settle()
    name(u)
    u.click(u.button('Start empty')); await ready(u)
    assert.equal(alts.length, 1); assert.equal(alts[0].lead.id, 'lead-1'); assert.equal(picks.length, 0)
  })
  test('the list screen: New quotation\'s main button opens the reader on the chosen lead, Start empty starts as before', () => {
    const list = readFileSync('src/components/quotations/ListScreen.tsx', 'utf8')
    assert.match(list, /title="New quotation" action="Read the client’s message or file"/)
    assert.match(list, /onPick=\{async c => \{ setPicked\(c\); setFlow\('file'\); closeNew\(\) \}\} alt=\{\{ label: 'Start empty', onPick: begin \}\}/)
    const builder = readFileSync('src/components/quotations/BuilderScreen.tsx', 'utf8')
    assert.match(builder, /editable && profile && !lines\.some\(l => l\.name\.trim\(\)\) && \(\s*<div className=\{s\.notice\}>/)
  })
})

describe('the old typed-in start is gone', () => {
  test('the list screen no longer has a client form or createQuotation, and every start goes through quotation_start', () => {
    const list = readFileSync('src/components/quotations/ListScreen.tsx', 'utf8')
    assert.ok(!/createQuotation|NewQuotation|client_name: /.test(list))
    assert.match(list, /startQuotation\(supabase, c\.lead\.id/)
    const api = readFileSync('src/lib/quotations/api.ts', 'utf8')
    assert.ok(!/rpc\('quotation_create'/.test(api)); assert.match(api, /rpc\('quotation_start'/)
    const popup = readFileSync('src/components/salesLeads/LeadQuotes.tsx', 'utf8')
    assert.ok(!/createQuotation|linkLead|startQuotation/.test(popup)); assert.match(popup, /router\.push\(newQuotationHref\(lead\.id\)\)/)
  })
})

// No lead yet (owner, 9 Dec 2026): add it in the same window and go straight on; or go to Sales' full Add lead and come back with it chosen.
describe('New quotation: a client who is not a lead yet', () => {
  const NEW = { id: 'lead-new', lead_no: 15074, name: 'Hotel Saffron', phone: '+919812345678', email: null, location: 'Jaipur', requirement: null, assigned_to: 'u-me', holder_name: 'Me', stage: 'new' }
  const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
  const debounced = async (u: { settle: () => Promise<void> }) => { await wait(400); await ready(u); await wait(400); await ready(u) }

  test('without the Sales Create right there is no New lead button, and the reason is said', async () => {
    const sb = fake([], { sales_leads_page: () => ({ periods: {}, everyone: 0, unallotted: 0, holders: [], total: 0, rows: [] }) })
    const { u } = ui(sb); await ready(u)
    assert.ok(!u.all('button').some(b => /New lead/.test(b.textContent ?? '')))
    assert.match(u.text(), /Create right on Sales/)
  })

  test('the search becomes the number, the lead is saved through create_sales_lead, and the quotation goes on with it', async () => {
    const sb = fake([], { sales_lead_phone_check: a => ({ state: 'free', phone: a.p_phone }), create_sales_lead: () => ({ status: 'created', lead: NEW }) })
    const { u, picks } = ui(sb, { canAddLead: true }); await ready(u)
    u.type(u.one<HTMLInputElement>('#leadstep-search'), '98123 45678'); await debounced(u)
    u.click(u.button(/New lead/)); await ready(u)
    assert.equal(u.one<HTMLInputElement>('#quote-lead-phone').value, '9812345678')
    assert.equal(u.button('Save lead and continue').disabled, true, 'the source is still needed')
    assert.ok(!u.all('button').some(b => (b.textContent ?? '').trim() === 'Start quotation'), 'the quotation buttons wait while the lead is being added')
    await debounced(u)
    u.click(u.button('WhatsApp'))
    u.type(u.one<HTMLInputElement>('#quote-lead-name'), 'Hotel Saffron'); await ready(u)
    u.click(u.button('Save lead and continue')); await ready(u)
    assert.equal(sb.args.create_sales_lead.p_phone, '+919812345678'); assert.equal(sb.args.create_sales_lead.p_source, 'whatsapp'); assert.equal(sb.args.create_sales_lead.p_name, 'Hotel Saffron')
    assert.match(u.text(), /Hotel Saffron/); assert.match(u.text(), /copied into the quotation/)
    name(u)
    u.click(u.button('Start quotation')); await ready(u)
    assert.equal(picks[0].lead.id, 'lead-new')
  })

  test('a number that is already a lead the person may open: one button uses that lead, nothing is created', async () => {
    const sb = fake([], { sales_lead_phone_check: a => ({ state: 'exists', phone: a.p_phone, lead: { ...LEAD, stage: 'contacted', source: 'website', received_on: '2026-12-01' } }) })
    const { u, picks } = ui(sb, { canAddLead: true }); await ready(u)
    u.click(u.button(/New lead/)); await ready(u)
    u.type(u.one<HTMLInputElement>('#quote-lead-phone'), '9876543210'); await debounced(u)
    assert.match(u.text(), /already in Lead Master/)
    u.click(u.button('Make the quotation for lead #12406')); await ready(u)
    name(u)
    u.click(u.button('Start quotation')); await ready(u)
    assert.equal(picks[0].lead.id, 'lead-1'); assert.ok(!sb.calls.includes('create_sales_lead'))
  })

  test('words in the search become the name; Back to the list returns to the search', async () => {
    const { u } = ui(fake(), { canAddLead: true }); await ready(u)
    u.type(u.one<HTMLInputElement>('#leadstep-search'), 'Hotel Saffron'); await debounced(u)
    u.click(u.button(/New lead/)); await ready(u)
    assert.equal(u.one<HTMLInputElement>('#quote-lead-name').value, 'Hotel Saffron')
    assert.match(u.one('a').getAttribute('href') ?? '', /\/sales\/lead-master\/new\?for=quotation/)
    u.click(u.button('Back to the list')); await ready(u)
    assert.ok(u.one('#leadstep-search'))
  })

  test('back from Sales: the lead in the address is already chosen', async () => {
    const sb = fake([], { get_sales_lead: () => ({ lead: NEW, events: [] }) })
    const { u, picks } = ui(sb, { initialLeadId: 'lead-new' }); await ready(u)
    assert.equal(sb.args.get_sales_lead.p_id, 'lead-new')
    assert.match(u.text(), /Lead 15074/); assert.match(u.text(), /Jaipur/)
    name(u)
    u.click(u.button('Start quotation')); await ready(u)
    assert.equal(picks[0].lead.id, 'lead-new')
  })

  test('the wiring: the list passes the right and the lead; Sales Add lead goes back to the quotation with it', () => {
    const list = readFileSync('src/components/quotations/ListScreen.tsx', 'utf8')
    assert.match(list, /canAddLead=\{canAddLead\} initialLeadId=\{params\.get\('lead'\)\} title="New quotation"/)
    const add = readFileSync('src/components/salesLeads/AddLeadScreen.tsx', 'utf8')
    assert.match(add, /router\.push\(forQuote \? `\/quotations\?new=1&lead=\$\{lead\.id\}` : '\/sales\/lead-master'\)/)
    assert.match(readFileSync('src/app/sales/lead-master/new/page.tsx', 'utf8'), /<Suspense/)
  })
})
