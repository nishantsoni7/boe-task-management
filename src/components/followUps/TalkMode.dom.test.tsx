// Talk screen, run for real in jsdom: moving between points, the typed notes that must survive it, and finishing.
// Run: npm run test:file -- src/components/followUps/TalkMode.dom.test.tsx
import { mount } from '@/lib/testing/domHarness'
import '@/lib/testing/cssModuleStub'
import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { act, createElement } from 'react'
import { TalkMode } from './TalkMode'

let cleanup: (() => void) | null = null
afterEach(() => { cleanup?.(); cleanup = null })

function open(count: number, saves = true) {
  const calls: string[] = []
  let closed = 0
  const queue = Array.from({ length: count }, (_, i) => ({
    id: `i${i + 1}`, person_id: 'p', task_id: null, title: `Point ${i + 1}`, details: i ? null : 'Ask for the walnut sample', hidden_until: null, done_at: null, created_at: new Date().toISOString(),
  }))
  const ui = mount(createElement(TalkMode, {
    person: { id: 'p', user_id: null, name: 'Zoya Sample' }, queue, notes: [], tint: {}, taskLabel: () => null,
    onAnswer: async (item, how, note) => { calls.push(`${item.id} ${how} ${note}`.trim()); return saves },
    onClose: () => { closed++ },
  }))
  cleanup = () => ui.unmount()
  const box = () => ui.one<HTMLTextAreaElement>('#talk-note')
  return {
    ui, calls, box, closed: () => closed,
    on: () => ui.one('h3').textContent,
    label: (name: string) => ui.one<HTMLButtonElement>(`button[aria-label="${name}"]`),
    keyIn: (key: string) => act(() => { box().dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true })) }),
    answer: async (name: string) => { ui.click(ui.button(name)); await ui.settle() },
  }
}

test('the arrow keys and the on-screen arrows move, stop at both ends and save nothing', () => {
  const t = open(3)
  assert.match(t.ui.one('h3').parentElement!.textContent!, /Ask for the walnut sample/)
  assert.equal(t.label('Previous point').disabled, true)
  t.ui.press('ArrowLeft')
  assert.equal(t.on(), 'Point 1')
  t.ui.press('ArrowRight')
  assert.equal(t.on(), 'Point 2')
  t.ui.click(t.label('Next point'))
  assert.equal(t.on(), 'Point 3')
  assert.equal(t.label('Next point').disabled, true)
  t.ui.press('ArrowRight')
  assert.equal(t.on(), 'Point 3')
  t.ui.click(t.label('Previous point'))
  assert.equal(t.on(), 'Point 2')
  assert.deepEqual(t.calls, [])
})

test('inside a typed note the arrows move the cursor; in an empty one they move the point', () => {
  const t = open(2)
  t.ui.type(t.box(), 'called him')
  t.keyIn('ArrowRight')
  assert.equal(t.on(), 'Point 1')
  t.ui.type(t.box(), '')
  t.keyIn('ArrowRight')
  assert.equal(t.on(), 'Point 2')
})

test('a typed note stays with its own point, and closing asks before dropping it', () => {
  const t = open(3)
  t.ui.type(t.box(), 'half a note')
  t.ui.press('ArrowRight')
  assert.equal(t.box().value, '')
  assert.match(t.ui.one('nav').textContent!, /Point 1Note not saved/)
  t.ui.click(t.label('Close'))
  assert.equal(t.closed(), 0)
  assert.match(t.ui.text(), /1 note is typed but not saved/)
  t.ui.click(t.ui.button('Keep talking'))
  t.ui.click(t.ui.all('nav button')[0])
  assert.equal(t.box().value, 'half a note')
  t.ui.click(t.label('Close'))
  t.ui.click(t.ui.button('Close without saving'))
  assert.equal(t.closed(), 1)
  assert.deepEqual(t.calls, [])
})

test('an answer goes to the next unanswered point, back to skipped ones, and finishes only when all are answered', async () => {
  const t = open(3)
  t.ui.press('ArrowRight')
  t.ui.type(t.box(), 'agreed')
  await t.answer('✓ Done')
  assert.equal(t.on(), 'Point 3')
  t.ui.press('ArrowLeft')
  assert.match(t.ui.text(), /Answered: Done/)
  assert.equal(t.ui.all('#talk-note').length, 0)
  t.ui.press('ArrowRight')
  await t.answer('Keep open →')
  assert.equal(t.on(), 'Point 1')
  await t.answer('Hide 3 days')
  assert.match(t.ui.text(), /That’s Zoya done.*3 points covered · 1 note saved/)
  assert.deepEqual(t.calls, ['i2 done agreed', 'i3 keep', 'i1 later'])
})

test('a failed save keeps the point and the note', async () => {
  const t = open(2, false)
  t.ui.type(t.box(), 'agreed')
  await t.answer('✓ Done')
  assert.equal(t.on(), 'Point 1')
  assert.equal(t.box().value, 'agreed')
  assert.match(t.ui.text(), /did not save/)
})

test('one point only: no arrows and no list', () => {
  const t = open(1)
  assert.equal(t.ui.all('nav, button[aria-label="Next point"]').length, 0)
})
