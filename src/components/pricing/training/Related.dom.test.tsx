// Pricing > Training, on a product's page (Related.tsx), run for real in jsdom: the notice when the product being typed looks
// like one already taught, and the list of related products. It only shows; it calls nothing but the read.
// Amounts are EXAMPLES in made-up rupees. Run: npm run test:file -- src/components/pricing/training/Related.dom.test.tsx
import { mount } from '@/lib/testing/domHarness'
import '@/lib/testing/cssModuleStub'
import { afterEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Related } from './Related'
import type { ReviewCase, ReviewLine } from '@/lib/pricing/training/parts'

// next/link looks for `self`, which the jsdom harness does not copy across.
Object.defineProperty(globalThis, 'self', { value: globalThis, configurable: true, writable: true })

let cleanup: (() => void) | null = null
afterEach(() => { cleanup?.(); cleanup = null })

const line = (position: number, element: string, more: Partial<ReviewLine> = {}): ReviewLine => ({ position, element, material: null, quantity: null, unit: null, rate: null, amount: 1000, part: null, kind: 'material', calc_type: null, pct: null, ...more })
const kase = (case_no: number, name: string, lines: ReviewLine[], more: Partial<ReviewCase> = {}): ReviewCase => ({ id: `c${case_no}`, case_no, name, status: 'submitted', family: 'wooden_chair', image_path: null, width_in: null, depth_in: null, height_in: null, answers: {}, lines, ...more })
const cane = [line(1, 'Wooden structure', { kind: 'structure', amount: 2000 }), line(2, 'Back weaving'), line(3, 'Upholstery')]
const CASES = [kase(11, '100-AB002 Chair', cane), kase(12, '100-AB001 Chair', cane, { status: 'draft' }), kase(24, 'T-1 Table', [line(1, 'Top')]), kase(9, 'Booth Sofa', [line(1, 'Upholstery')], { width_in: 48 })]
const NO_SIZE = { width_in: '', depth_in: '', height_in: '' }

async function open(props: Omit<Parameters<typeof Related>[0], 'client'>, notSame: [string, string][] = []) {
  const calls: string[] = []
  const client = { rpc: async (fn: string) => { calls.push(fn); return { data: fn === 'pricing_training_parts_review' ? CASES : fn === 'pricing_training_merge_state' ? { merged: [], not_same: notSame } : null, error: null } },
    storage: { from: () => ({ getPublicUrl: (p: string) => ({ data: { publicUrl: `https://photos.test/${p}` } }) }) } }
  const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })
  const ui = mount(createElement(QueryClientProvider, { client: qc }, createElement(Related, { ...props, client: client as never })))
  cleanup = () => ui.unmount()
  for (let i = 0; i < 20 && !calls.length; i++) await ui.settle()
  for (let i = 0; i < 6; i++) await ui.settle()
  return { ui, calls }
}

describe('related products on a product page', () => {
  test('a saved product lists the ones made of the same parts, with why and the price', async () => {
    const { ui, calls } = await open({ caseId: 'c11', name: '100-AB002 Chair', family: '', size: NO_SIZE })
    const card = ui.one('section[aria-label="Related products"]')
    assert.match(card.textContent ?? '', /Related products · 1/)
    assert.match(card.textContent ?? '', /100-AB001 Chair#12 · Same parts: wooden structure, cane weaving, upholstery · draft₹4,000/)
    assert.equal(ui.one<HTMLAnchorElement>('section[aria-label="Related products"] a').getAttribute('href'), '/pricing/training/c12')
    assert.doesNotMatch(ui.text(), /already taught/)
    assert.deepEqual([...calls].sort(), ['pricing_training_merge_state', 'pricing_training_parts_review'], 'it only reads')
  })

  test('a product with nothing in common shows nothing at all', async () => {
    const { ui } = await open({ caseId: 'c24', name: 'T-1 Table', family: '', size: NO_SIZE })
    assert.equal(ui.text(), '')
  })
})

describe('the notice while teaching', () => {
  test('a new product with the code of one already taught is told so, with a link; it has no related list yet', async () => {
    const { ui } = await open({ name: 'Dining chair 100-ab002', family: '', size: NO_SIZE })
    assert.match(ui.text(), /This looks like a product that is already taught\./)
    assert.match(ui.text(), /#11 100-AB002 Chair \(₹4,000\)\. If it is the same product, change that one instead of teaching it twice\./)
    assert.equal(ui.one<HTMLAnchorElement>('a').getAttribute('href'), '/pricing/training/c11')
    assert.equal(ui.all('section[aria-label="Related products"]').length, 0)
  })

  test('a size that differs means another piece: no notice', async () => {
    assert.match((await open({ name: 'Booth Sofa', family: '', size: { ...NO_SIZE, width_in: '48' } })).ui.text(), /#9 Booth Sofa/)
    cleanup?.()
    assert.equal((await open({ name: 'Booth Sofa', family: '', size: { ...NO_SIZE, width_in: '72' } })).ui.text(), '')
  })

  test('a pair an admin called "Not the same" is no longer named; the product is then only related', async () => {
    assert.match((await open({ caseId: 'c12', name: '100-AB002 Chair', family: '', size: NO_SIZE })).ui.text(), /already taught/)
    cleanup?.()
    const { ui } = await open({ caseId: 'c12', name: '100-AB002 Chair', family: '', size: NO_SIZE }, [['c11', 'c12']])
    assert.doesNotMatch(ui.text(), /already taught/)
    assert.match(ui.one('section[aria-label="Related products"]').textContent ?? '', /100-AB002 Chair#11/)
  })

  test('inside a quotation the notice names the product without a link, and the list is left out', async () => {
    const { ui } = await open({ caseId: 'c12', name: '100-AB002 Chair', family: '', size: NO_SIZE, embedded: true })
    assert.match(ui.text(), /#11 100-AB002 Chair/)
    assert.equal(ui.all('a').length, 0)
    assert.equal(ui.all('section[aria-label="Related products"]').length, 0)
  })
})
