import { before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import Module from 'node:module'
import { renderToStaticMarkup } from 'react-dom/server'
import type { PaymentsList as List, PaymentRow } from './PaymentsList'

let PaymentsList: typeof List

// The runner cannot load a CSS module, so for this file each class is its own name.
before(async () => {
  const loaders = (Module as unknown as { _extensions: Record<string, (mod: { exports: unknown }) => void> })._extensions
  loaders['.css'] = mod => {
    mod.exports = { __esModule: true, default: new Proxy({}, { get: (_, name) => String(name) }) }
  }
  PaymentsList = (await import('./PaymentsList')).PaymentsList
})

const row = (employee_id: string, salary_payable: number, amount_paid: number | null = null): PaymentRow =>
  ({ employee_id, employee_name: `Employee ${employee_id}`, salary_payable, amount_paid, payment_date: amount_paid == null ? null : '2026-12-05' })
const render = (rows: PaymentRow[], more: Partial<Parameters<typeof List>[0]> = {}) => renderToStaticMarkup(
  <PaymentsList periodId="nov" rows={rows} nextMonth={{ label: 'December', generated: false }} locked={false} busy={null} problems={{}} onRecord={() => {}} onClose={() => {}} {...more} />,
)

describe('the payments list', () => {
  test('unrecorded people start ticked at their full Salary Payable; recorded ones show what was left', () => {
    const html = render([row('A', 22_000), row('B', 24_500), row('D', 20_000, 18_000)])
    assert.match(html, /aria-label="Amount paid to Employee A"[^>]*value="22000"/)
    assert.match(html, /Record 2 payments, ₹46,500/)
    assert.match(html, /₹2,000 goes to December/)
    assert.doesNotMatch(html, /Amount paid to Employee D/)
    assert.match(html, /aria-label="Change payment, Employee D"/)
    assert.match(html, />Full payment</)
    assert.doesNotMatch(html, /Paid in full/, 'nothing says Paid before it is recorded')
    assert.doesNotMatch(html, />Close month</, 'not before every payment is recorded')
  })

  test('Close month appears once every payment is recorded', () => {
    const html = render([row('A', 22_000, 22_000), row('B', 0, 0)])
    assert.match(html, />Close month</)
    assert.doesNotMatch(html, /Record \d/)
  })

  test('a closed month is read-only', () => {
    const html = render([row('A', 22_000, 22_000), row('B', 5_000)], { locked: true })
    assert.doesNotMatch(html, /<input|<button|Change/)
  })

  test('a payment that was not saved says why on its own row', () => {
    assert.match(render([row('A', 22_000)], { problems: { A: 'Not saved: changed' } }), /role="alert"[^>]*>Not saved: changed/)
  })
})
