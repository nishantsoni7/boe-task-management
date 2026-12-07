// Pricing > Training, the same product taught twice (TaughtTwice.tsx), run for real in jsdom: the admin's side-by-side block on
// the Training list ("Keep this one" asks first, "Not the same" is final) and the note on a product's page (where a hidden
// entry went, and the way back). Names and amounts are EXAMPLES, made up.
// Run: npm run test:file -- src/components/pricing/training/TaughtTwice.dom.test.tsx
import { mount } from '@/lib/testing/domHarness'
import '@/lib/testing/cssModuleStub'
import { afterEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement, type ReactElement } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MergedNote, TaughtTwice } from './TaughtTwice'
import type { CaseRow, MergeState } from '@/lib/pricing/training/api'
import type { ReviewCase, ReviewLine } from '@/lib/pricing/training/parts'

// next/link looks for `self`, which the jsdom harness does not copy across.
Object.defineProperty(globalThis, 'self', { value: globalThis, configurable: true, writable: true })

let cleanup: (() => void) | null = null
afterEach(() => { cleanup?.(); cleanup = null })

const line = (position: number, element: string, amount: number): ReviewLine => ({ position, element, material: null, quantity: null, unit: null, rate: null, amount, part: null, kind: 'material', calc_type: null, pct: null })
const kase = (case_no: number, name: string, amount: number, more: Partial<ReviewCase> = {}): ReviewCase => ({ id: `c${case_no}`, case_no, name, status: 'submitted', family: 'wooden_chair', image_path: null, width_in: null, depth_in: null, height_in: null, answers: {}, lines: [line(1, 'Wooden structure', amount)], ...more })
const CASES = [kase(11, '100-AB002 Chair', 4000, { width_in: 20, depth_in: 22 }), kase(12, 'Dining chair 100-AB002', 4300, { status: 'draft' }), kase(24, 'T-1 Table', 9000)]
const ROWS = [{ id: 'c11', created_by_name: 'Asha', created_at: '2026-12-01T05:00:00Z' }, { id: 'c12', created_by_name: null, created_at: '2026-12-03T05:00:00Z' }] as CaseRow[]
const HIDDEN: MergeState['merged'][number] = { id: 'c12', case_no: 12, name: 'Dining chair 100-AB002', into: 'c11', into_no: 11, into_name: '100-AB002 Chair', at: '2026-12-07T06:00:00Z', by_name: 'Asha' }

type Call = { fn: string; args?: Record<string, unknown> }
/** A database that remembers a merge, an undo and a "Not the same", so the screen is seen after its own re-read. */
function fake(start: Partial<MergeState> = {}, refuse?: string) {
  const calls: Call[] = []
  const state: MergeState = { merged: [...(start.merged ?? [])], not_same: [...(start.not_same ?? [])] }
  const rpc = async (fn: string, args?: Record<string, unknown>) => {
    calls.push({ fn, args })
    const writes = ['pricing_training_merge', 'pricing_training_unmerge', 'pricing_training_not_same']
    if (refuse && (writes.includes(fn) || refuse === fn)) return { data: null, error: { message: refuse === fn ? 'Could not find the function' : refuse, code: refuse === fn ? 'PGRST202' : '22023' } }
    if (fn === 'pricing_training_parts_review') return { data: CASES.filter(c => !state.merged.some(m => m.id === c.id)), error: null }
    if (fn === 'pricing_training_merge_state') return { data: { merged: [...state.merged], not_same: [...state.not_same] }, error: null }
    if (fn === 'pricing_training_merge') state.merged.push({ ...HIDDEN, id: String(args!.p_hide), into: String(args!.p_keep) })
    if (fn === 'pricing_training_unmerge') state.merged = state.merged.filter(m => m.id !== args!.p_id)
    if (fn === 'pricing_training_not_same') state.not_same.push([String(args!.p_a), String(args!.p_b)])
    return { data: null, error: null }
  }
  return { calls, client: { rpc, storage: { from: () => ({ getPublicUrl: (p: string) => ({ data: { publicUrl: `https://photos.test/${p}` } }) }) } } as never }
}
async function show(make: (client: never) => ReactElement, db = fake()) {
  const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })
  const ui = mount(createElement(QueryClientProvider, { client: qc }, make(db.client)))
  cleanup = () => ui.unmount()
  const settle = async () => { for (let i = 0; i < 8; i++) await ui.settle() }
  for (let i = 0; i < 20 && !db.calls.length; i++) await ui.settle()
  await settle()
  return { ui, settle, calls: db.calls, writes: () => db.calls.filter(c => !['pricing_training_parts_review', 'pricing_training_merge_state'].includes(c.fn)) }
}
const block = (db = fake()) => show(client => createElement(TaughtTwice, { rows: ROWS, client }), db)

describe('"Taught twice?" on the Training list', () => {
  test('the two entries stand side by side: name, number, size, price, who taught it; nothing is written by looking', async () => {
    const { ui, writes } = await block()
    const card = ui.one('section[aria-label="Taught twice?"]')
    assert.match(card.textContent ?? '', /Taught twice\? · 1/)
    assert.match(card.textContent ?? '', /100-AB002 Chair#11 · 20 × 22 in₹4,000Taught by Asha/)
    assert.match(card.textContent ?? '', /Dining chair 100-AB002#12 · draft₹4,300Taught by someone/)
    assert.doesNotMatch(card.textContent ?? '', /T-1 Table/, 'a product with no twin is not listed')
    assert.deepEqual(ui.all<HTMLAnchorElement>('section[aria-label="Taught twice?"] a').map(a => a.getAttribute('href')), ['/pricing/training/c11', '/pricing/training/c12'])
    assert.deepEqual(writes(), [])
  })

  test('"Keep this one" asks first, says which entry is hidden, and only "Yes, merge" merges; the pair then leaves the block', async () => {
    const { ui, settle, writes } = await block()
    ui.click(ui.one('button[aria-label="Keep #11"]'))
    assert.match(ui.text(), /Keep #11 and hide #12\? #12 leaves this list, the estimator and the quotation picker\. You can undo it later\./)
    assert.deepEqual(writes(), [], 'nothing happens before the yes')
    ui.click(ui.button('Cancel'))
    assert.doesNotMatch(ui.text(), /Keep #11 and hide #12/)
    ui.click(ui.one('button[aria-label="Keep #12"]'))
    assert.match(ui.text(), /Keep #12 and hide #11\?/)
    ui.click(ui.button('Yes, merge'))
    await settle()
    assert.deepEqual(writes(), [{ fn: 'pricing_training_merge', args: { p_keep: 'c12', p_hide: 'c11' } }])
    assert.equal(ui.all('section[aria-label="Taught twice?"]').length, 0)
  })

  test('"Not the same" asks first because it is final, then the pair is never offered again', async () => {
    const { ui, settle, writes } = await block()
    ui.click(ui.button('Not the same'))
    assert.match(ui.text(), /Never ask about #11 and #12 again\? This cannot be changed later\./)
    assert.deepEqual(writes(), [])
    ui.click(ui.button('Yes, not the same'))
    await settle()
    assert.deepEqual(writes(), [{ fn: 'pricing_training_not_same', args: { p_a: 'c11', p_b: 'c12' } }])
    assert.equal(ui.all('section[aria-label="Taught twice?"]').length, 0)
  })

  test('a pair already decided is not shown, whichever way round it was said', async () => {
    assert.equal((await block(fake({ not_same: [['c12', 'c11']] }))).ui.text(), '')
  })

  test('when the decided pairs cannot be read, nothing is offered at all', async () => {
    assert.equal((await block(fake({}, 'pricing_training_merge_state'))).ui.text(), '')
  })

  test('a refusal from the database is shown in its own words, and the pair stays', async () => {
    const { ui, settle } = await block(fake({}, 'PRICING_TRAINING_INVALID: one of these was already merged. Reload the page.'))
    ui.click(ui.one('button[aria-label="Keep #11"]'))
    ui.click(ui.button('Yes, merge'))
    await settle()
    assert.equal(ui.one('[role="alert"]').textContent, 'one of these was already merged. Reload the page.')
    assert.equal(ui.all('section[aria-label="Taught twice?"]').length, 1)
  })
})

describe('the note on a product page', () => {
  const note = (id: string, admin: boolean, db = fake({ merged: [HIDDEN] })) => show(client => createElement(MergedNote, { id, admin, client }), db)

  test('a hidden entry says where it went, and an admin can undo it', async () => {
    const { ui, settle, writes } = await note('c12', true)
    assert.match(ui.text(), /This entry was merged into #11 100-AB002 Chair\./)
    assert.match(ui.text(), /by Asha\. It is kept whole, but it is not used for any price and cannot be changed while it is merged\./)
    assert.equal(ui.one<HTMLAnchorElement>('a').getAttribute('href'), '/pricing/training/c11')
    ui.click(ui.button('Undo merge'))
    await settle()
    assert.deepEqual(writes(), [{ fn: 'pricing_training_unmerge', args: { p_id: 'c12' } }])
    assert.equal(ui.text(), '', 'the note goes once the entry is back')
  })

  test('someone who is not an admin reads the note but has no undo', async () => {
    const { ui } = await note('c12', false)
    assert.match(ui.text(), /This entry was merged into #11/)
    assert.equal(ui.all('button').length, 0)
  })

  test('the kept product links to what was merged into it; a product with no merge shows nothing', async () => {
    const kept = await note('c11', true)
    assert.match(kept.ui.text(), /Merged from #12 Dining chair 100-AB002\. That entry is hidden, not deleted: open one to undo the merge\./)
    assert.equal(kept.ui.one<HTMLAnchorElement>('a').getAttribute('href'), '/pricing/training/c12')
    assert.equal(kept.ui.all('button').length, 0)
    cleanup?.()
    assert.equal((await note('c24', true)).ui.text(), '')
  })
})
