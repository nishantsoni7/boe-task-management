/**
 * THE ORDER PAGE'S "ALREADY IN THE BANK" DIALOG (owner, 16 Dec 2026) — behaviour, run for real in a DOM.
 *
 * It searches on the client's name at once, says the money goes on this Order, sends exactly the
 * picked money once, says so when nothing is picked, and stays open with the sentence when refused.
 *
 * Run: npm run test:file -- src/components/finance/bankMoneyDialog.dom.test.tsx
 */
import { mount } from '@/lib/testing/domHarness'
import { afterEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { act, createElement } from 'react'
import { BankMoneyDialog } from './BankMoneyPanel'
import type { BankMoneyRow } from '@/lib/finance/bankMoneyClaim'

const CREDIT: BankMoneyRow = {
  kind: 'credit', id: 'line-1', payment_date: '2026-10-12', amount: '24000.00', account: 'hdfc',
  payer: 'NEFT CR-HDFC0000240-ISPROUT BUSINESS CENTRES PVT', utr: 'HDFCN52026101212345678',
  payment_number: null, status: null, verified: false,
}

const wait = (ms: number) => act(async () => { await new Promise(r => setTimeout(r, ms)) })

function open(reply: string | null = null) {
  const asked: string[] = []
  const claimed: BankMoneyRow[] = []
  let closed = 0
  const ui = mount(createElement(BankMoneyDialog, {
    initialQuery: 'Isprout',
    search: async (q: string) => { asked.push(q); return [CREDIT] },
    claim: async (row: BankMoneyRow) => { claimed.push(row); return reply },
    onClose: () => { closed++ },
  }))
  return { ui, asked, claimed, closed: () => closed }
}

let current: ReturnType<typeof open> | null = null
afterEach(() => { current?.ui.unmount(); current = null })

describe('Order page — Already in the bank', () => {
  test('searches on the client name at once; nothing picked, nothing sent', async () => {
    current = open()
    const { ui, asked, claimed } = current
    await wait(400)
    assert.deepEqual(asked, ['Isprout'])
    assert.match(ui.text(), /Bank credit, not recorded yet/)
    const put = ui.button('Put on this Order')
    assert.equal(put.disabled, false, 'never greyed out')
    ui.click(put)
    await ui.settle()
    assert.equal(claimed.length, 0)
    assert.match(ui.text(), /Pick the client’s payment from the list first\./)
  })

  test('a picked row says it goes on this Order; one press sends it once', async () => {
    current = open()
    const { ui, claimed } = current
    await wait(400)
    ui.click(ui.all<HTMLButtonElement>('ul[aria-label="Money in the bank"] button')[0])
    assert.match(ui.text(), /₹24,000\.00 from 12 Oct 2026 \(HDFC PRI\) goes on this Order as Waiting for Finance/)
    ui.click(ui.button('Put on this Order'))
    ui.click(ui.button(/Putting it on|Put on this Order/))
    await ui.settle()
    assert.equal(claimed.length, 1)
    assert.equal(claimed[0].id, 'line-1')
  })

  test('a refusal stays open with the sentence, and can be tried again', async () => {
    current = open('Someone has just put this money on a payment. Search again.')
    const { ui, claimed } = current
    await wait(400)
    ui.click(ui.all<HTMLButtonElement>('ul[aria-label="Money in the bank"] button')[0])
    ui.click(ui.button('Put on this Order'))
    await ui.settle()
    assert.match(ui.text(), /Someone has just put this money on a payment\. Search again\./)
    ui.click(ui.button('Put on this Order'))
    await ui.settle()
    assert.equal(claimed.length, 2)
  })
})
