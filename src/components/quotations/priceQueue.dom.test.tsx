// The pricing desk's "Waiting for price approval" card shows each quotation's internal name after its number (owner, 11 Dec 2026:
// "show the name in the price review queue too"; 20271011000000).
import { mount } from '@/lib/testing/domHarness'
import '@/lib/testing/cssModuleStub'
import { afterEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime'
import type { QueueRow } from '@/lib/quotations/api'
import { PriceQueue } from './PricingDesk'

if (typeof (globalThis as { self?: unknown }).self === 'undefined') (globalThis as { self?: unknown }).self = globalThis

const row = (n: number, o: Partial<QueueRow> = {}): QueueRow => ({
  id: `q${n}`, quote_no: `QT-NS-0104${n}`, client_name: 'Jaivardhan', project_name: null, owner_name: 'Saksham',
  value_before_gst: 450000, requested_at: '2026-12-11T06:00:00Z', reasons: [], ...o })

const mounted: Array<{ unmount: () => void }> = []
afterEach(() => { for (const m of mounted.splice(0)) m.unmount() })

async function show(rows: QueueRow[]) {
  const supabase = { rpc: async () => ({ data: rows, error: null }) }
  const router = { push() {}, replace() {}, prefetch() {}, back() {}, forward() {}, refresh() {} }
  const u = mount(
    createElement(AppRouterContext.Provider, { value: router as never },
      createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } }) },
        createElement(PriceQueue, { supabase: supabase as never }))))
  mounted.push(u)
  for (let i = 0; i < 40 && !/Waiting for price approval/.test(u.text()); i++) await u.settle()
  return u
}

describe('the price-approval queue', () => {
  test('the name follows the number; a quotation with no name shows its number alone', async () => {
    const u = await show([row(4, { quote_name: 'Teak, no fabric' }), row(8)])
    const cells = u.all('tbody tr').map(tr => tr.querySelector('td')?.textContent)
    assert.deepEqual(cells, ['QT-NS-01044 · Teak, no fabricJaivardhan · Saksham', 'QT-NS-01048Jaivardhan · Saksham'])
  })
})
