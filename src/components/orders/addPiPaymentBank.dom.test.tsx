/**
 * ADD PAYMENT › "ALREADY IN THE BANK" (owner, 15 Dec 2026) — behaviour, run for real in a DOM.
 *
 * The switch appears only when the page offers the search; the search starts on the client's
 * name; a picked row says what will happen; "Put on this PI" sends exactly the picked money once,
 * says so when nothing is picked, and keeps the form open with a fixed sentence when refused.
 *
 * Run: npm run test:file -- src/components/orders/addPiPaymentBank.dom.test.tsx
 */
import { mount } from '@/lib/testing/domHarness'
import { afterEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { act, createElement } from 'react'
import { AddPiPaymentModal } from './PiPaymentCard'
import type { BankMoneyRow } from '@/lib/finance/bankMoneyClaim'

const CREDIT: BankMoneyRow = {
  kind: 'credit', id: 'line-1', payment_date: '2026-10-12', amount: '24000.00', account: 'hdfc',
  payer: 'NEFT CR-HDFC0000240-ISPROUT  BUSINESS CENTRES PVT', utr: 'HDFCN52026101212345678',
  payment_number: null, status: null, verified: false,
}
const UNIDENTIFIED: BankMoneyRow = {
  kind: 'payment', id: 'pay-1', payment_date: '2026-10-20', amount: '6000', account: 'hdfc_sec',
  payer: null, utr: null, payment_number: 'P-AA-0090', status: 'approved_unlinked', verified: true,
}

const wait = (ms: number) => act(async () => { await new Promise(r => setTimeout(r, ms)) })

function open(over: { bank?: boolean; rows?: BankMoneyRow[] | null; reply?: string | null } = {}) {
  const asked: string[] = []
  const claimed: BankMoneyRow[] = []
  const ui = mount(createElement(AddPiPaymentModal, {
    todayIso: '2026-12-15',
    saving: false,
    onClose: () => {},
    onSubmit: async () => null,
    bankMoney: over.bank === false ? undefined : {
      initialQuery: 'Isprout',
      search: async (q: string) => { asked.push(q); return over.rows === undefined ? [CREDIT, UNIDENTIFIED] : over.rows },
      claim: async (row: BankMoneyRow) => { claimed.push(row); return over.reply ?? null },
    },
  }))
  return { ui, asked, claimed }
}

let current: ReturnType<typeof open> | null = null
afterEach(() => { current?.ui.unmount(); current = null })

describe('Add payment — Already in the bank', () => {
  test('no switch when the page does not offer the search', () => {
    current = open({ bank: false })
    assert.throws(() => current!.ui.button('Already in the bank'))
    assert.ok(current.ui.button('Record payment'))
  })

  test('the form starts on New payment, exactly as before', () => {
    current = open()
    assert.equal(current.ui.button('New payment').getAttribute('aria-pressed'), 'true')
    assert.ok(current.ui.button('Record payment'))
    assert.deepEqual(current.asked, [], 'nothing is searched until the person switches')
  })

  test('switching searches on the client name and draws each row in one order', async () => {
    current = open()
    const { ui, asked } = current
    ui.click(ui.button('Already in the bank'))
    assert.equal(ui.one<HTMLInputElement>('#bank-money-query').value, 'Isprout')
    await wait(400)
    assert.deepEqual(asked, ['Isprout'])
    const text = ui.text()
    assert.match(text, /12 Oct 2026/)
    assert.match(text, /NEFT CR-HDFC0000240-ISPROUT BUSINESS CENTRES PVT/, 'the payer text, spaces tidied')
    assert.match(text, /HDFC PRI · UTR HDFCN52026101212345678/)
    assert.match(text, /Bank credit, not recorded yet/)
    assert.match(text, /Not identified payment P-AA-0090/)
    assert.match(text, /No bank details recorded/)
    assert.ok(ui.button('Put on this PI'))
  })

  test('Put on this PI with nothing picked says so and sends nothing', async () => {
    current = open()
    const { ui, claimed } = current
    ui.click(ui.button('Already in the bank'))
    await wait(400)
    const put = ui.button('Put on this PI')
    assert.equal(put.disabled, false, 'never greyed out')
    ui.click(put)
    await ui.settle()
    assert.equal(claimed.length, 0)
    assert.match(ui.text(), /Pick the client’s payment from the list first\./)
  })

  test('a picked verified payment says it goes back to Finance; one press sends it once', async () => {
    current = open()
    const { ui, claimed } = current
    ui.click(ui.button('Already in the bank'))
    await wait(400)
    const row = ui.all<HTMLButtonElement>('ul[aria-label="Money in the bank"] button')[1]
    ui.click(row)
    assert.equal(row.getAttribute('aria-pressed'), 'true')
    assert.match(ui.text(), /₹6,000\.00 from 20 Oct 2026 \(HDFC SEC\) goes on this PI as Waiting for Finance/)
    assert.match(ui.text(), /Finance had verified it as Not identified, so it goes back to them\./)
    ui.click(ui.button('Put on this PI'))
    ui.click(ui.button(/Putting it on|Put on this PI/))
    await ui.settle()
    assert.equal(claimed.length, 1, 'a second press in the same tick is refused')
    assert.equal(claimed[0].id, 'pay-1')
  })

  test('a refusal keeps the form open with the sentence, and the person can try again', async () => {
    current = open({ reply: 'Someone has just put this money on a payment. Search again.' })
    const { ui, claimed } = current
    ui.click(ui.button('Already in the bank'))
    await wait(400)
    ui.click(ui.all<HTMLButtonElement>('ul[aria-label="Money in the bank"] button')[0])
    ui.click(ui.button('Put on this PI'))
    await ui.settle()
    assert.match(ui.text(), /Someone has just put this money on a payment\. Search again\./)
    assert.equal(ui.button('Put on this PI').disabled, false)
    ui.click(ui.button('Put on this PI'))
    await ui.settle()
    assert.equal(claimed.length, 2)
  })

  test('typing a new search clears the pick and asks again', async () => {
    current = open()
    const { ui, asked } = current
    ui.click(ui.button('Already in the bank'))
    await wait(400)
    ui.click(ui.all<HTMLButtonElement>('ul[aria-label="Money in the bank"] button')[0])
    ui.type(ui.one<HTMLInputElement>('#bank-money-query'), '24000')
    await wait(400)
    assert.deepEqual(asked, ['Isprout', '24000'])
    assert.equal(ui.all('ul[aria-label="Money in the bank"] button[aria-pressed="true"]').length, 0)
  })

  test('nothing found, and a failed search, each say so', async () => {
    current = open({ rows: [] })
    current.ui.click(current.ui.button('Already in the bank'))
    await wait(400)
    assert.match(current.ui.text(), /Nothing in the bank matches “Isprout”/)
    current.ui.unmount()
    current = open({ rows: null })
    current.ui.click(current.ui.button('Already in the bank'))
    await wait(400)
    assert.match(current.ui.text(), /The search did not work/)
  })
})
