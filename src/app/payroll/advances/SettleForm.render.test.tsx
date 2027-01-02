import { before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import Module from 'node:module'
import { renderToStaticMarkup } from 'react-dom/server'
import type { SettleForm as Form } from './SettleForm'
import type { AdvanceCard as Card } from '@/app/my-payroll/AdvanceCard'
import { monthIndex } from '@/lib/payroll/advances'
import type { AdvanceView } from '@/lib/payroll/advancesStore'

let SettleForm: typeof Form
let AdvanceCard: typeof Card

// The runner cannot load a CSS module, so for this file each class is its own name.
before(async () => {
  const loaders = (Module as unknown as { _extensions: Record<string, (mod: { exports: unknown }) => void> })._extensions
  loaders['.css'] = mod => {
    mod.exports = { __esModule: true, default: new Proxy({}, { get: (_, name) => String(name) }) }
  }
  SettleForm = (await import('./SettleForm')).SettleForm
  AdvanceCard = (await import('@/app/my-payroll/AdvanceCard')).AdvanceCard
})

const advance = (on_payroll: boolean): AdvanceView => ({
  id: 'a1', employee_id: 'e1', on_payroll, has_left: !on_payroll, employee_name: 'Employee A', employee_code: null,
  amount: 10_000, given_on: '2026-11-02', reason: 'x', history: [], status: 'running', recovered: 2500, balance: 7500, emis: [],
})
const render = (on_payroll: boolean, monthly_salary: number | null = 20_000) => renderToStaticMarkup(
  <SettleForm advance={advance(on_payroll)} person={on_payroll ? { id: 'e1', full_name: 'Employee A', employee_code: null, monthly_salary } : undefined}
    others={[]} nextMonth={monthIndex(2026, 12)} busy={false} onSettle={() => {}} onClose={() => {}} />)

describe('settling a balance', () => {
  test('on payroll: from the next salary, paid back or written off, always the whole balance', () => {
    const html = render(true)
    assert.match(html, /Deduct all of it from the December 2026 salary/)
    assert.match(html, /Paid back to BOE outside salary/)
    assert.match(html, /Write it off/)
    assert.match(html, />Settle ₹7,500</)
    assert.doesNotMatch(html, /Yes, settle it/, 'it asks first')
  })
  test('off payroll: no salary to deduct it from', () => {
    const html = render(false)
    assert.doesNotMatch(html, /Deduct all of it/)
    assert.match(html, /no longer on payroll/)
  })
  test('warns when the balance is more than the salary', () => {
    assert.match(render(true, 5000), /more than the ₹5,000 salary/)
  })
})

describe('the employee\'s own card', () => {
  test('balance, next EMI and EMIs left', () => {
    const html = renderToStaticMarkup(<AdvanceCard advance={{ amount: 10_000, balance: 7500, emis_left: 3, next: { year: 2026, month: 12, amount: 2500 } }} />)
    assert.match(html, /₹7,500 left/)
    assert.match(html, /₹2,500 of ₹10,000 recovered\. Next EMI ₹2,500 from the December 2026 salary, 3 EMIs left\./)
  })
  test('nothing without an advance; a failed read says so', () => {
    assert.equal(renderToStaticMarkup(<AdvanceCard advance={null} />), '')
    assert.match(renderToStaticMarkup(<AdvanceCard advance="unavailable" />), /could not be loaded/)
  })
})
