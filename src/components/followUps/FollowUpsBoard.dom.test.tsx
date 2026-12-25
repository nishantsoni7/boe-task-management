// The board, run for real in jsdom: a person with nothing to discuss has no box, and one being written to keeps it.
// Run: npm run test:file -- src/components/followUps/FollowUpsBoard.dom.test.tsx
import { mount } from '@/lib/testing/domHarness'
import '@/lib/testing/cssModuleStub'
import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { act, createElement } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { FollowUpItem } from '@/lib/followUps/followUps'
import { FollowUpsBoard } from './FollowUpsBoard'

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver

let cleanup: (() => void) | null = null
afterEach(() => { cleanup?.(); cleanup = null })

const point = (id: string, person_id: string, over: Partial<FollowUpItem> = {}): FollowUpItem =>
  ({ id, person_id, task_id: null, title: id, details: null, hidden_until: null, done_at: null, created_at: '2026-12-01T06:00:00Z', ...over })

function open() {
  const people = ['Asha', 'Bina', 'Chand', 'Deep'].map(name => ({ id: name, user_id: null, name }))
  const items = [point('one', 'Asha'), point('two', 'Bina', { done_at: '2026-12-02T06:00:00Z' }), point('three', 'Chand', { hidden_until: '2999-01-01' })]
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, gcTime: Infinity, retry: false } } })
  const load = (list: FollowUpItem[]) => client.setQueryData(['follow-ups'], { people, items: list, notes: [], taskStatus: {}, team: [] })
  load(items)
  const ui = mount(createElement(QueryClientProvider, { client }, createElement(FollowUpsBoard)))
  cleanup = () => { ui.unmount(); client.clear() }
  return {
    ui, items,
    boxes: () => ui.all('section[aria-label]').map(el => el.getAttribute('aria-label')),
    reload: async (list: FollowUpItem[]) => { act(() => { load(list) }); await ui.settle() },
  }
}

test('only people with a point to discuss have a box; it goes with the last point and returns with a new one', async () => {
  const t = open()
  assert.deepEqual(t.boxes(), ['Asha'])
  await t.reload([])
  assert.deepEqual(t.boxes(), [])
  await t.reload([point('four', 'Deep')])
  assert.deepEqual(t.boxes(), ['Deep'])
})

test('+ Person opens the box of someone with no points', async () => {
  const t = open()
  t.ui.press('n')
  t.ui.type(t.ui.one<HTMLInputElement>('dialog input'), 'Deep')
  t.ui.click(t.ui.one('dialog [role="option"]'))
  await t.ui.settle()
  assert.deepEqual(t.boxes().sort(), ['Asha', 'Deep'])
})

test('a half-typed point keeps the box when the last point goes', async () => {
  const t = open()
  const line = () => t.ui.one<HTMLInputElement>('input[aria-label="Add a point for Asha"]')
  t.ui.type(line(), 'half a thought')
  await t.reload([])
  assert.equal(line().value, 'half a thought')
})
