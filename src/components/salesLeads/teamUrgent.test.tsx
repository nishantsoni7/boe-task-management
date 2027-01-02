import { mount } from '@/lib/testing/domHarness'
import '@/lib/testing/cssModuleStub'
import { act } from 'react'
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { TeamData, TeamPersonRow, TeamRisk } from '@/lib/salesLeads/api'
import { OldLeads, TeamUrgent } from './TeamUrgent'

// The top of the Team page. Run: npm run test:file -- src/components/salesLeads/teamUrgent.test.tsx

const TODAY = '2027-01-02'
const NOW = Date.parse('2027-01-02T12:00:00+05:30')
const person = (id: string, name: string, over: Partial<TeamPersonRow> = {}) => ({ id, name, active: true, updates: 100, old: 0, ...over }) as TeamPersonRow
let n = 0
const lead = (holder: string, problem: TeamRisk['problem']) => ({
  id: `l${++n}`, name: `Client ${n}`, phone: '+919800000001', assigned_to: holder, problem, urgent: problem, received_on: '2026-12-25', next_due_on: '2026-12-24',
  assigned_at: '2026-12-25T10:00:00Z', last_activity_at: '2026-12-20T10:00:00Z', no_answer_streak: 3, expected_value_paise: null,
}) as unknown as TeamRisk

const DATA = {
  people: [person('a', 'Ashok', { updates: 3, old: 236 }), person('p', 'Prerna'), person('m', 'Mohit', { active: false, updates: 50 }), person('z', 'Zoya')],
  at_risk: [lead('a', 'hot'), lead('a', 'hot'), lead('a', 'new'), lead('p', 'negotiation'), lead('m', 'hot')], at_risk_total: 5,
} as unknown as TeamData

function show(data = DATA, over: Record<string, unknown> = {}) {
  const calls: unknown[][] = []
  const on = (name: string) => (...a: unknown[]) => { calls.push([name, ...a]) }
  const view = mount(<TeamUrgent data={data} today={TODAY} now={NOW} canAssign readOnly={false} onOpen={on('open')} onRemind={on('remind')}
    onRemindAll={on('remindAll')} onChange={on('change')} onGive={on('give')} {...over} />)
  const root = document.body
  const buttons = (text: string) => [...root.querySelectorAll('button')].filter(x => (x.getAttribute('aria-label') ?? x.textContent ?? '').includes(text))
  return { view, calls, root, buttons }
}

describe('leads that need someone now', () => {
  test('people with few updates, or an inactive account, are apart from the active ones; somebody with nothing urgent is not drawn', () => {
    const { root, view } = show()
    const groups = [...root.querySelectorAll('[role=group]')]
    assert.deepEqual(groups.map(g => g.getAttribute('aria-label')), ['Few updates in BOE One', 'Active in BOE One'])
    assert.match(groups[0].textContent ?? '', /Ashok.*Mohit/)
    assert.match(groups[0].textContent ?? '', /Account inactive/)
    assert.match(groups[1].textContent ?? '', /Prerna/)
    assert.ok(!/Zoya/.test(root.textContent ?? ''))
    assert.match(root.textContent ?? '', /4 of them are with people who have made few updates/)
    view.unmount()
  })
  test('a number opens exactly the leads it counts, and "Show all" the rest', () => {
    const { root, buttons, view } = show()
    view.click(buttons('Ashok: 2 Hot and late')[0])
    assert.equal(buttons('Change holder').length, 2)
    assert.match(root.textContent ?? '', /Ashok: 2 of 3 leads, hot and late/)
    view.click(buttons('Show all 3')[0])
    assert.equal(buttons('Change holder').length, 3)
    view.unmount()
  })
  test('Give hands over every urgent lead of that person; the active one gets Remind', () => {
    const { calls, buttons, view } = show()
    view.click(buttons('Give to someone else')[0])
    assert.equal(calls[0][0], 'give')
    assert.equal((calls[0][2] as unknown[]).length, 3)
    view.click(buttons('Remind')[0])
    assert.deepEqual([calls[1][0], (calls[1][1] as TeamPersonRow).name], ['remindAll', 'Prerna'])
    view.unmount()
  })
  test('a size narrows the table, the numbers and what Give hands over; the reminder still says it covers everything', () => {
    const read = (rooms: number) => ({ read: { summary: '', project: 'hotel', seats: 0, pieces: 0, rooms, city: '', products: [], days: 0, asker: 'unknown', buyer: 'yes' } })
    const [a1, a2, a3, p1, m1] = DATA.at_risk
    const { calls, buttons, root, view } = show({ ...DATA, at_risk: [{ ...a1, ...read(40) }, { ...a2, ...read(12) }, a3, { ...p1, ...read(30) }, m1, { ...p1, id: 'p2' }] as TeamRisk[], at_risk_total: 6 })
    const pick = (value: string) => act(() => {
      const select = root.querySelector<HTMLSelectElement>('select[aria-label^=Size]')!
      select.value = value
      select.dispatchEvent(new window.Event('change', { bubbles: true }))
    })
    pick('big_medium')
    assert.match(root.textContent ?? '', /^3leads need someone now/)
    assert.ok(!/Mohit/.test(root.textContent ?? ''))
    view.click(buttons('Give to someone else')[0])
    assert.deepEqual((calls[0][2] as TeamRisk[]).map(l => l.id), [a1.id, a2.id])
    assert.equal(buttons('Remind of all 2').length, 1)
    pick('big')
    assert.equal(buttons('Ashok: 1 Hot and late').length, 1)
    pick('')
    assert.match(root.textContent ?? '', /^6leads need someone now/)
    view.unmount()
  })
  test('a size with nothing urgent keeps the choice on the page', () => {
    const { root, view } = show()
    act(() => { const select = root.querySelector('select')!; select.value = 'big'; select.dispatchEvent(new window.Event('change', { bubbles: true })) })
    assert.match(root.textContent ?? '', /Nothing urgent is of this size/)
    assert.ok(root.querySelector('select'))
    view.unmount()
  })
  test('without the assign right nobody is offered Give or Change holder, and an inactive account cannot be reminded', () => {
    const { buttons, view } = show(DATA, { canAssign: false })
    assert.equal(buttons('Give to someone else').length, 0)
    assert.deepEqual(buttons('Remind').map(x => (x as HTMLButtonElement).disabled), [false, true, false])
    view.unmount()
  })
  test('the two rare reasons have a column only when there is one', () => {
    const a = show()
    assert.ok(!/Enquired again|Opened quotation/.test(a.root.textContent ?? ''))
    a.view.unmount()
    const b = show({ ...DATA, at_risk: [...DATA.at_risk, lead('p', 'opened')], at_risk_total: 6 })
    assert.match(b.root.textContent ?? '', /Opened quotation/)
    b.view.unmount()
  })
  test('nothing urgent says so; old leads are counted by person', () => {
    const a = show({ ...DATA, at_risk: [], at_risk_total: 0 })
    assert.match(a.root.textContent ?? '', /No lead needs anyone right now/)
    a.view.unmount()
    const v = mount(<OldLeads people={DATA.people} />)
    assert.match(document.body.textContent ?? '', /Old leads from ClickUp: 236/)
    v.unmount()
  })
})
