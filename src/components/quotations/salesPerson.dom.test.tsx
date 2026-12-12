// Whose quotation it is (owner, 12 Dec 2026): Duplicate asks an administrator or the pricing desk who the copy is for (a copy used to go to
// whoever pressed the button), and a quotation already made can be moved to another sales person.

import { mount } from '@/lib/testing/domHarness'
import '@/lib/testing/cssModuleStub'
import { afterEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { act, createElement, type ReactElement } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { DuplicateQuotationDialog } from './DuplicateQuotationDialog'
import { ChangeSalesPersonDialog } from './SalesPerson'

const PEOPLE = [{ id: 'u-me', full_name: 'Nishant Soni' }, { id: 'u-saksham', full_name: 'Saksham' }]
const SOURCE = { quotation: { id: 'q1', quote_no: 'QT-S-01044', status: 'draft', lead_id: 'lead-1', client_name: 'Jaivardhan', owner_id: 'u-saksham' }, owner_name: 'Saksham', may_edit: true, areas: [], lines: [], events: [], pi: null }

function fake() {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = []
  return {
    calls,
    client: {
      rpc: async (fn: string, args: Record<string, unknown> = {}) => {
        calls.push({ fn, args })
        const data = fn === 'quotation_get' ? SOURCE : fn === 'quotation_makers' ? PEOPLE : fn === 'quotation_start' ? 'new-q' : null
        return { data, error: null }
      },
    },
  }
}

const mounted: Array<{ unmount: () => void }> = []
afterEach(() => { for (const m of mounted.splice(0)) m.unmount() })
function ui(el: ReactElement) {
  const m = mount(createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } }) }, el))
  mounted.push(m)
  return m
}
const ready = async (u: { settle: () => Promise<void> }) => { await u.settle(); await u.settle(); await u.settle() }
const choose = (sel: HTMLSelectElement, value: string) => {
  const w = sel.ownerDocument.defaultView!
  act(() => { Object.getOwnPropertyDescriptor(w.HTMLSelectElement.prototype, 'value')!.set!.call(sel, value); sel.dispatchEvent(new w.Event('change', { bubbles: true })) })
}

describe('Duplicate, same lead', () => {
  const dup = (sb: ReturnType<typeof fake>, canAssign: boolean) => ui(createElement(DuplicateQuotationDialog, {
    supabase: sb.client as never, id: 'q1', userId: 'u-me', canAssign, canAddLead: false, onClose: () => {}, onMade: () => {} }))
  const start = (sb: ReturnType<typeof fake>) => sb.calls.find(c => c.fn === 'quotation_start')
  const name = (u: ReturnType<typeof dup>) => u.type(u.one<HTMLInputElement>('input[placeholder="e.g. Teak, no fabric"]'), 'Budget option')

  test('the desk must say who the copy is for, and it goes to that sales person', async () => {
    const sb = fake(); const u = dup(sb, true); await ready(u)
    assert.match(u.text(), /The original is under Saksham\./)
    assert.equal(u.button(/^Same lead/).disabled, true)
    u.click(u.button('A sales person')); await ready(u)
    choose(u.one<HTMLSelectElement>('select'), 'u-saksham')
    assert.equal(u.button(/^Same lead/).disabled, true, 'the copy has no name yet')
    name(u); await ready(u)
    u.click(u.button(/^Same lead/)); await ready(u)
    assert.equal((start(sb)!.args.p_data as { owner_id?: string }).owner_id, 'u-saksham')
    assert.equal((start(sb)!.args.p_data as { quote_name?: string }).quote_name, 'Budget option')
  })
  test('a sales person is not asked: the copy is theirs', async () => {
    const sb = fake(); const u = dup(sb, false); await ready(u)
    assert.ok(!/Who is this quotation for/.test(u.text()))
    name(u); await ready(u)
    u.click(u.button(/^Same lead/)); await ready(u)
    assert.ok(!('owner_id' in (start(sb)!.args.p_data as object)))
  })
})

describe('Change sales person', () => {
  test('offers everyone but the present one, and moves the quotation in one database call', async () => {
    const sb = fake(); let changed = 0
    const u = ui(createElement(ChangeSalesPersonDialog, { supabase: sb.client as never, id: 'q2', quoteNo: 'QT-NS-01048', ownerId: 'u-me', ownerName: 'Nishant Soni', userId: 'u-me', onClose: () => {}, onChanged: () => { changed++ } }))
    await ready(u)
    const sel = u.one<HTMLSelectElement>('select')
    assert.deepEqual([...sel.options].map(o => o.value), ['', 'u-saksham'])
    assert.equal(u.button('Change sales person').disabled, true)
    choose(sel, 'u-saksham')
    u.click(u.button('Change sales person')); await ready(u)
    assert.deepEqual(sb.calls.find(c => c.fn === 'quotation_set_owner')!.args, { p_id: 'q2', p_owner: 'u-saksham' })
    assert.equal(changed, 1)
  })
})
