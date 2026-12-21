// The order's Approvals editor (fabric selection step 3, 21 Dec 2026): each heading says where it comes from, with the quotation's pickers,
// and "+ Fabric area" adds a heading.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import '@/lib/testing/cssModuleStub'
import type { FabricFinishLine, LineValues } from '@/lib/orders/fabricFinishCost'

process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'http://127.0.0.1:54321'
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= 'test-anon-key'

const values = (v: Partial<LineValues>): LineValues => ({ fabricMetresPerPiece: null, fabricPricePerMetre: null, packingCostPerPiece: null, packingType: null, finish: [], ...v })

test('each heading offers the five sources; our stock offers its picker, a code, and the metres in stock; custom catalogue asks its name', async () => {
  const { FabricFinishLineEditor } = await import('./FabricFinishLineEditor')
  const line: FabricFinishLine = {
    itemSequence: 'B001', itemId: null, productName: 'Booth sofa', productCode: null, quantity: 19, sortOrder: 0, typedByName: null, typedAt: null,
    sheet: values({ fabricMetresPerPiece: 1.2, finish: [{ heading: 'Fabric Approval', value: 'PENDING', imagePath: null }] }),
    typed: values({ finish: [
      { heading: 'Seat', value: 'SULA / 114', imagePath: null, source: 'stock', code: '114', ref: 'R:SULA / 114' },
      { heading: 'Back', value: 'Vienna', imagePath: null, source: 'code', code: 'VN-204', supplier: 'D’Decor' },
    ] }),
  }
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() },
    createElement(FabricFinishLineEditor, {
      submissionId: '00000000-0000-0000-0000-000000000001', line, part: 'approvals', headings: ['Fabric Approval', 'Seat', 'Back'],
      pictureUrls: {}, onSaved: () => {}, onCancel: () => {},
    })))
  for (const s of ['Our stock', 'BOE Standard', 'Client supplies it', 'Custom catalogue, client pays', 'Other']) assert.ok(html.includes(`>${s}</option>`), s)
  assert.equal((html.match(/>Comes from…<\/option>/g) ?? []).length, 3, 'one source box per heading')
  assert.ok(html.includes('Pick from our stock'))
  assert.ok(!html.includes('Pick from BOE Standard'), 'no heading is from BOE Standard here')
  assert.ok(html.includes('aria-label="Seat code, Booth sofa"') && html.includes('value="114"'))
  assert.ok(html.includes('aria-label="Back catalogue, Booth sofa"') && html.includes('value="D’Decor"'))
  assert.ok(!html.includes('aria-label="Fabric Approval code, Booth sofa"'), 'a heading with no source asks no code')
  assert.ok(html.includes('placeholder="PENDING"'), 'the workbook’s value still shows underneath')
  assert.ok(html.includes('+ Fabric area') && html.includes('<option value="Piping">'))
  assert.ok(!/rack/i.test(html))
})
