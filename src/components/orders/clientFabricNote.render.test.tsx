// The "Fabric price not updated yet" box, and which product's panel shows it.
// Run: npm run test:file -- src/components/orders/clientFabricNote.render.test.tsx

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { parseClientFabricRead } from '@/lib/orders/clientFabric'
import { ClientFabricNote, clientFabricKey } from './ClientFabricNote'

process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'http://127.0.0.1:1'
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'test'

const draw = (seq?: string, canUpdate = true) => {
  const qc = new QueryClient()
  qc.setQueryData(clientFabricKey('s1'), parseClientFabricRead({
    in_force: null, waiting: null, all_client: false, pi_fabric_cost: 64500,
    products: [{ seq: 'B002', name: 'Chair', marked: true, has_fabric: true, cost: 33250 }, { seq: 'B003', name: 'Outdoor Chair', marked: false, has_fabric: true, cost: 31250 }],
  }))
  return renderToStaticMarkup(<QueryClientProvider client={qc}><ClientFabricNote submissionId="s1" orderId="o1" canUpdate={canUpdate} seq={seq} /></QueryClientProvider>)
}

test('the product’s own panel says it and opens Edit PI; another product’s panel does not', () => {
  assert.match(draw('B002'), /The PI still charges ₹33,250 for it[\s\S]*href="\/orders\/o1\/edit-pi\?clientFabric=B002"/)
  assert.equal(draw('B003'), '')
  assert.match(draw(), /Fabric price not updated yet/)
})
test('without the right to change it, there is no button', () => {
  assert.doesNotMatch(draw('B002', false), /Update the PI/)
})
