/**
 * THE PROGRESS TRAIL (owner, 2026-12-08): Quotation → PI draft → In review → Order confirmed → Aligned, on the lead, the
 * quotation and the Converted list. The words and steps are executed; the trail is drawn from the real components; the
 * database function is executed in supabase/tests/quotations_pglite.mjs.
 *
 * Run:
 *   npm run test:file -- src/lib/quotations/trail.test.tsx
 */

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import '@/lib/testing/cssModuleStub'
import { renderToStaticMarkup } from 'react-dom/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { OrderTrail } from '@/components/quotations/OrderTrail'
import { OrderRowView } from '@/components/quotations/TopPanel'
import { buildTrail, fetchTrails, trailByLead, type TrailRow } from './trail'

const row = (o: Partial<TrailRow> = {}): TrailRow => ({
  quotation_id: 'q1', lead_id: 'l1', quote_no: 'QT-NS-01018', pi_reference: 'PID-00318', pi_status: 'draft',
  order_number: null, order_cancelled: false, aligned: false, ...o,
})
const approved = (o: Partial<TrailRow> = {}) => row({ pi_status: 'approved', order_number: '561', ...o })
const states = (r: TrailRow) => buildTrail(r).steps.map(s => s.state).join(' ')
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
const src = (path: string) => readFileSync(path, 'utf8')

describe('the five steps', () => {
  test('always the same five, in the order the work is done', () => {
    assert.deepEqual(buildTrail(row()).steps.map(s => s.label), ['Quotation', 'PI draft', 'In review', 'Order confirmed', 'Aligned'])
    assert.equal(buildTrail(approved({ aligned: true })).steps[4].label, 'Aligned')
  })

  test('while the Order waits for Operations the last step does not claim it is aligned', () => {
    assert.equal(buildTrail(approved()).steps[4].label, 'To be aligned')
  })

  test('exactly one step is current until the Order is aligned', () => {
    assert.equal(states(row()), 'done now todo todo todo')
    assert.equal(states(row({ pi_status: 'needs_changes' })), 'done now todo todo todo')
    assert.equal(states(row({ pi_status: 'submitted' })), 'done done now todo todo')
    assert.equal(states(approved()), 'done done done done now')
    assert.equal(states(approved({ aligned: true })), 'done done done done done')
  })

  test('a rejected PI and a cancelled Order stop the trail where it happened', () => {
    assert.equal(states(row({ pi_status: 'rejected' })), 'done done stopped todo todo')
    assert.equal(states(approved({ order_cancelled: true, aligned: true })), 'done done done stopped todo')
  })
})

describe('the words', () => {
  test('one sentence says where it stands and what happens next', () => {
    assert.equal(buildTrail(row()).now, 'PI PID-00318 is a draft, not submitted yet. Open it and submit it for approval.')
    assert.equal(buildTrail(row({ pi_status: 'needs_changes' })).now, 'PI PID-00318 was returned for changes. Open it, correct it and submit it again.')
    assert.equal(buildTrail(row({ pi_status: 'submitted' })).now, 'PI PID-00318 is with management for approval.')
    assert.equal(buildTrail(row({ pi_status: 'rejected' })).now, 'PI PID-00318 was rejected.')
    assert.equal(buildTrail(approved()).now, 'Order 561 is confirmed. Operations has not aligned it yet.')
    assert.equal(buildTrail(approved({ aligned: true })).now, 'Order 561 is confirmed and aligned with Operations.')
    assert.equal(buildTrail(approved({ order_cancelled: true })).now, 'Order 561 was cancelled.')
  })

  test('the few words for a card, with a tone', () => {
    const short = (r: TrailRow) => { const t = buildTrail(r); return `${t.tone}: ${t.short}` }
    assert.equal(short(row()), 'warn: PI draft · not submitted')
    assert.equal(short(row({ pi_status: 'needs_changes' })), 'alert: PI returned for changes')
    assert.equal(short(row({ pi_status: 'submitted' })), 'info: In review')
    assert.equal(short(row({ pi_status: 'rejected' })), 'alert: PI rejected')
    assert.equal(short(approved()), 'info: Order 561 · not aligned yet')
    assert.equal(short(approved({ aligned: true })), 'good: Order 561 · aligned')
    assert.equal(short(approved({ order_cancelled: true })), 'alert: Order 561 cancelled')
  })

  test('a missing reference or number, and a status this build does not know, never break the sentence', () => {
    assert.equal(buildTrail(row({ pi_reference: null })).now, 'The PI is a draft, not submitted yet. Open it and submit it for approval.')
    assert.equal(buildTrail(approved({ order_number: null })).short, 'The Order · not aligned yet')
    assert.equal(states(row({ pi_status: 'something_new' })), 'done now todo todo todo')
  })
})

describe('the read', () => {
  const client = (answer: unknown, calls: unknown[] = []) => ({ rpc: (...a: unknown[]) => { calls.push(a); return Promise.resolve(answer) } }) as unknown as SupabaseClient

  test('asks the one function with both lists, and asks nothing when there is nothing to ask about', async () => {
    const calls: unknown[] = []
    assert.deepEqual(await fetchTrails(client({ data: [row()], error: null }, calls), ['l1'], []), [row()])
    assert.deepEqual(calls, [['quotation_trails', { p_leads: ['l1'], p_quotations: [] }]])
    assert.deepEqual(await fetchTrails(client({ data: [row()], error: null }, calls), [], []), [])
    assert.equal(calls.length, 1)
  })

  test('a database without the function, a failed read or an answer of another shape draws no trail', async () => {
    assert.deepEqual(await fetchTrails(client({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }), ['l1'], []), [])
    assert.deepEqual(await fetchTrails(client({ data: { not: 'a list' }, error: null }), ['l1'], []), [])
    assert.deepEqual(await fetchTrails(client({ data: [null, { quotation_id: 'q9' }, row()], error: null }), ['l1'], []), [row()])
  })

  test('a lead with two confirmed quotations shows the newest', () => {
    const m = trailByLead([row({ quotation_id: 'new' }), row({ quotation_id: 'old' }), row({ quotation_id: 'x', lead_id: 'l2' }), row({ quotation_id: 'loose', lead_id: null })])
    assert.deepEqual([...m.entries()].map(([k, v]) => `${k}=${v.quotation_id}`), ['l1=new', 'l2=x'])
  })
})

describe('drawn', () => {
  test('five steps with the current one marked for a screen reader, then the sentence', () => {
    const html = renderToStaticMarkup(<OrderTrail row={row({ pi_status: 'submitted' })} />)
    assert.equal((html.match(/<li /g) ?? []).length, 5)
    assert.equal((html.match(/aria-current="step"/g) ?? []).length, 1)
    assert.match(html, /data-state="now" aria-current="step"><span class="q2o-dot" aria-hidden="true"><\/span><span>In review<\/span>/)
    assert.ok(text(html).includes('Quotation , done'))
    assert.ok(text(html).endsWith('PI PID-00318 is with management for approval.'))
    assert.ok(!/<(a|button)\b/.test(html), 'information only: no links and no buttons')
  })

  test('the quotation is named where more than one can show', () => {
    assert.ok(text(renderToStaticMarkup(<OrderTrail row={row()} showQuote />)).includes('QT-NS-01018: PI PID-00318 is a draft'))
  })

  test('the quotation page: an "Order" row in the top panel', () => {
    const t = text(renderToStaticMarkup(<OrderRowView row={approved({ aligned: true })} />))
    assert.ok(t.startsWith('Order ✓ Quotation , done'), t)
    assert.ok(t.endsWith('Order 561 is confirmed and aligned with Operations.'))
  })
})

describe('where it shows, and what it costs', () => {
  test('the lead popup asks only when a quotation is Confirmed (the one status that has a PI)', () => {
    const s = src('src/components/salesLeads/LeadQuotes.tsx')
    assert.ok(s.includes("enabled: data.quotations.some(x => x.status === 'confirmed')"))
    assert.ok(s.includes("queryKey: [SALES_KEY, 'trail', lead.id]"), 'refreshed with the lead')
    assert.ok(s.includes('<OrderTrail key={t.quotation_id} row={t}'))
  })

  test('the board asks for the Converted list only, in one read for the cards shown', () => {
    const s = src('src/components/salesLeads/BoardScreen.tsx')
    assert.ok(s.includes("stage === 'converted' ? rows.map(r => r.id) : []"))
    assert.ok(s.includes('enabled: leadIds.length > 0'))
    assert.ok(s.includes('trail={trailOf.get(lead.id)}'))
    assert.ok(s.includes('{trail && <TrailLine row={trail} />}'))
  })

  test('the quotation page asks only when the quotation has a PI', () => {
    assert.ok(src('src/components/quotations/TopPanel.tsx').includes('{base.pi && <OrderRow key={`${base.pi.id}:${base.pi.status}`} supabase={supabase} id={id} />}'))
  })
})

describe('the database function (20271002000000)', () => {
  const sql = src('supabase/migrations/20271002000000_quotation_trails.sql')

  test('read-only: one stable function, nothing else', () => {
    assert.match(sql, /create or replace function public\.quotation_trails\(p_leads uuid\[\], p_quotations uuid\[\]\)/)
    assert.match(sql, /\bstable\b/)
    const code = sql.replace(/--.*$/gm, '')
    for (const word of ['insert into', 'update ', 'delete from', 'alter table', 'create table', 'drop ', 'create policy', 'create trigger']) {
      assert.ok(!code.toLowerCase().includes(word), `no "${word}"`)
    }
    assert.equal((code.match(/create or replace function/g) ?? []).length, 1)
  })

  test('who may see a row is the Quotations rule itself, and signed-out callers are refused', () => {
    assert.ok(sql.includes('select * into a from public.quotation_actor();'))
    assert.ok(sql.includes('public.quotation_sees(q.owner_id, q.created_by, a.p_uid, a.p_admin, a.p_view_all)'))
    assert.ok(sql.includes('revoke all on function public.quotation_trails(uuid[], uuid[]) from public, anon;'))
    assert.ok(sql.includes('grant execute on function public.quotation_trails(uuid[], uuid[]) to authenticated;'))
  })

  test('it answers no id that opens anything and no money', () => {
    const body = sql.slice(sql.indexOf('select q.id as quotation_id'), sql.indexOf('from public.quotations q'))
    assert.ok(!/s\.id|o\.id|total|value|amount|grand/i.test(body), body)
  })
})
