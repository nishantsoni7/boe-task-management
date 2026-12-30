// The right side of a product's finishes (owner, 30 Dec 2026): where the fabric comes from is asked first, in three large cards.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import '@/lib/testing/cssModuleStub'
import type { FinishOption, Material } from '@/lib/orders/finishApprovals'

process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'http://127.0.0.1:54321'
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= 'test-anon-key'

const draw = async (p: { material?: Material; options?: FinishOption[]; sends?: boolean; received?: boolean; max?: 1 | 3 }) => {
  const { FinishChooser } = await import('./FinishChooser')
  return renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(FinishChooser, {
    submissionId: 's', seq: 'B003', material: 'fabric', forWhat: 'Chair', pieces: 20, options: [], onChange: () => {}, urls: {}, onUrl: () => {}, ...p,
  })))
}
const card = (html: string, name: string) => html.match(new RegExp(`<button[^>]*>(?:(?!</button>).)*<b>${name}</b>`))?.[0] ?? ''
const linen: FinishOption = { source: 'library', name: 'Linen', code: 'LW-204' }

test('nothing chosen: the three sources, the library open below, and no second option yet', async () => {
  const html = await draw({ sends: false })
  assert.match(card(html, 'Fabric Library'), /aria-pressed="true"/)
  assert.match(card(html, 'In stock'), /aria-pressed="false"/)
  assert.match(card(html, 'Client sends it'), /aria-pressed="false"/)
  assert.ok(html.includes('Search any fabric code'))
  assert.ok(!html.includes('Add another option') && !html.includes('It will not hold the order'))
})

test('the client sends it, not chosen: said to hold nothing up, with the photo and name asked only on request', async () => {
  const html = await draw({ sends: true })
  assert.match(card(html, 'Client sends it'), /aria-pressed="true"/)
  assert.ok(html.includes('It will not hold the order') && html.includes('The client has already chosen'))
  assert.ok(!html.includes('Fabric name') && !html.includes('Search any fabric code'))
})

test('where the mark cannot be kept, the client’s fabric is asked for by photo and name', async () => {
  const html = await draw({ options: [{ source: 'client', name: 'Own' }], max: 1 })
  assert.match(card(html, 'Client sends it'), /aria-pressed="true"/)
  assert.ok(html.includes('Add its photo and name') && !html.includes('Can be chosen later') && !html.includes('Add another option'))
})

test('one chosen can be changed or joined by another; three are the most', async () => {
  const one = await draw({ options: [linen], sends: false })
  assert.ok(one.includes('Change Linen') && one.includes('Add another option') && !one.includes('Search any fabric code'))
  const three = await draw({ options: [linen, { ...linen, code: '2' }, { ...linen, code: '3' }], sends: false })
  assert.equal(three.match(/Take out Linen/g)?.length, 3)
  assert.ok(!three.includes('Add another option'))
})

test('a library fabric the client sends keeps its mark, and once received BOE cannot become the supplier', async () => {
  const html = await draw({ options: [linen], sends: true, received: true })
  assert.ok(html.includes('Client sends it</div>') && html.includes('Take out Linen'))
  assert.match(card(html, 'Fabric Library'), /disabled=""/)
  assert.doesNotMatch(card(html, 'Client sends it'), /disabled=""/)
})

test('any other material has BOE standard and Custom', async () => {
  const html = await draw({ material: 'metal' })
  assert.ok(card(html, 'BOE standard') && card(html, 'Custom') && !card(html, 'Client sends it'))
})
