// The box that asks for what a lead still needs before it moves (owner, 14 Dec 2026): a New lead's first contact is written
// here as a brief of the conversation, instead of sending the person back to the lead to log it.
// Run: npm run test:file -- src/components/salesLeads/gateDialog.dom.test.tsx
import { mount } from '@/lib/testing/domHarness'
import '@/lib/testing/cssModuleStub'
import { afterEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import type { NeededFact } from '@/lib/salesLeads/board'
import { GateDialog } from './useLeadWork'

const LEAD = { id: 'lead-1', lead_no: 15108, name: 'Isprout', phone: '+918712623543', stage: 'new' }
const mounted: Array<{ unmount: () => void }> = []
afterEach(() => { for (const m of mounted.splice(0)) m.unmount() })

function ui(missing: NeededFact[]) {
  const got: Array<[unknown, unknown]> = []
  const u = mount(createElement(GateDialog, {
    lead: LEAD as never, to: 'converted', missing, busy: false, onClose: () => {}, onConfirm: (facts, contact) => { got.push([facts, contact]) },
  }))
  mounted.push(u)
  return { u, got }
}

describe('Before Converted — the first contact', () => {
  test('only the contact is missing: it is asked here, and Save waits for a line', () => {
    const { u, got } = ui(['contact'])
    assert.match(u.text(), /One fact before Converted/)
    assert.doesNotMatch(u.text(), /Open the lead and log it/)
    assert.match(u.text(), /has no conversation logged yet\. Write a short brief of it/); assert.match(u.text(), /Brief of your conversation with the client/)
    assert.match(u.one<HTMLTextAreaElement>('#gate-contact').placeholder, /what they confirmed/)
    assert.equal(u.button(/Save and move/).disabled, true)
    u.type(u.one<HTMLTextAreaElement>('#gate-contact'), '  Spoke to them, order confirmed  ')
    assert.equal(u.button(/Save and move/).disabled, false)
    u.click(u.button(/Save and move/))
    assert.deepEqual(got, [[{}, 'Spoke to them, order confirmed']])
  })
  test('contact and a typed fact: both are asked, and both are handed on', () => {
    const { u, got } = ui(['contact', 'requirement'])
    assert.match(u.text(), /Before Converted/)
    u.type(u.one<HTMLTextAreaElement>('#gate-contact'), 'Called, they want it')
    assert.equal(u.button(/Save and move/).disabled, true)
    u.type(u.one<HTMLInputElement>('#gate-requirement'), 'Bar stools')
    u.click(u.button(/Save and move/))
    assert.deepEqual(got, [[{ requirement: 'Bar stools' }, 'Called, they want it']])
  })
  test('no contact missing: nothing about it is asked and nothing is handed on', () => {
    const { u, got } = ui(['requirement'])
    assert.equal(u.all('#gate-contact').length, 0)
    u.type(u.one<HTMLInputElement>('#gate-requirement'), 'Bar stools')
    u.click(u.button(/Save and move/))
    assert.deepEqual(got, [[{ requirement: 'Bar stools' }, undefined]])
  })
  test('a quotation still has to be logged on the lead: no Save button', () => {
    const { u } = ui(['contact', 'quotation'])
    assert.match(u.text(), /needs first contact and quotation logged first\. Open the lead and log it/)
    assert.equal(u.all('#gate-contact').length, 0)
    assert.throws(() => u.button(/Save and move/))
  })
})
