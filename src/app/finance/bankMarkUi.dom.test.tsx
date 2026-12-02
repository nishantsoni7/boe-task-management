/**
 * THE BANK SECTION OF THE PAYMENT WINDOW — behaviour, run for real in a DOM.
 *
 * Where an HDFC payment is verified: what a person can press, and exactly what each
 * press sends. The rules behind it are the database's
 * (supabase/tests/bank_proof_before_verify_pglite.mjs proves them).
 *
 * THE WINDOW ASKS ONE QUESTION (owner 2026-12-01): which bank credit is this payment?
 * What Sales entered and what the bank shows are rows of one table with the same columns.
 * One credit that fits is one press; the same amount on a close date never is.
 *
 * Run: npm run test:file -- src/app/finance/bankMarkUi.dom.test.tsx
 */
import { mount } from '@/lib/testing/domHarness'
import { afterEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { useMemo, useState, type ReactNode } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { BANK_CHECK_ACTION, BANK_CHECK_DEFAULT_REASON, BankMatchPanel, bankMarkText } from './bankMarkUi'
import { BankWindowBar, BankWindowFootContext, type BankWindowClarify, type BankWindowFoot } from './bankWindowBar'
import { deriveBankMarks, markCandidates, type BankHolder, type BankMark, type MarkLine, type MarkLink, type MarkPayment } from '@/lib/finance/bankMarks'

// next/link reads `self`, which the DOM harness does not define.
Object.defineProperty(globalThis, 'self', { value: globalThis, configurable: true, writable: true })

let cleanup: (() => void) | null = null
afterEach(() => { cleanup?.(); cleanup = null })

const pay = (over: Partial<MarkPayment> = {}): MarkPayment => ({
  id: 'P1', human_payment_id: 'P-ZZ-0101', client_name: 'Sample Hotels LLP', amount: 375000, remaining: 375000,
  payment_date: '2026-10-06', payment_mode: 'hdfc', proof_note: 'SAMP26279000111', status: 'pending_approval', ...over,
})
const credit = (over: Partial<MarkLine> = {}): MarkLine => ({
  statementNo: 412, id: 'L1', account: 'hdfc', line_date: '2026-10-06',
  narration: 'NEFT CR-SAMP0000111-SAMPLE HOTELS LLP-BEST OF EXPORTS-SAMP26279000111',
  bank_ref: 'SAMP26279000111', deposit: 375000, linkedAmount: 0, ...over,
})
const other = (over: Partial<MarkLine> = {}) => credit({
  id: 'L2', statementNo: 413, line_date: '2026-10-07', narration: 'NEFT CR-SAMP0000222-DEMO FOODS PVT LTD-BEST OF EXPORTS-SAMP26280000222',
  bank_ref: 'SAMP26280000222', ...over,
})
const COVER = { hdfc: { first: '2026-09-01', last: '2026-10-28' } }
const markFor = (p: MarkPayment, lines: MarkLine[], links: MarkLink[] = [], others: MarkPayment[] = []): BankMark =>
  deriveBankMarks([p], links, lines, COVER, [], others).get(p.id)!

type Opts = {
  canVerify?: boolean; urgent?: boolean; refuse?: string; label?: string; failed?: boolean; found?: unknown[]; searchFails?: boolean; canMove?: boolean
  /** Rows a table read answers with. Without it the reads fail, as they do for a person with no access: the window must still work. */
  tables?: (table: string, columns: string) => unknown[]
  /** Draw the window's pinned bar around the match. */
  inWindow?: boolean
}

/** The window as DetailsModal builds it: the bar below, and the two places the match draws into. */
function Window({ children, asked }: { children: ReactNode; asked: unknown[][] }) {
  const [actions, setActions] = useState<HTMLElement | null>(null)
  const [ask, setAsk] = useState<HTMLElement | null>(null)
  const [asking, setAsking] = useState(false)
  const [clarify, setClarify] = useState<BankWindowClarify | null>(null)
  const foot = useMemo<BankWindowFoot>(() => ({ actions, ask, setAsking, setClarify }), [actions, ask])
  return (
    <BankWindowFootContext.Provider value={foot}>
      <div id="body">{children}</div>
      <div id="foot">
        <BankWindowBar details={false} action={null} note="" sending={false} error={null} manage={null} asking={asking} clarify={clarify}
          actionsRef={setActions} askRef={setAsk} onToggleDetails={() => {}} onAsk={(a, note) => { asked.push([a, note]) }} onNote={() => {}} onCancel={() => {}} onSend={() => {}} />
      </div>
    </BankWindowFootContext.Provider>
  )
}

async function open(p: MarkPayment, mark: BankMark | undefined, opts: Opts = {}) {
  const sent: { fn: string; args: unknown }[] = []
  const moved: string[] = []
  const asked: unknown[][] = []
  let verified = 0
  let changed = 0
  const read = (table: string) => {
    let columns = ''
    const q: Record<string, unknown> = { then: (done: (r: unknown) => unknown) => done({ data: opts.tables!(table, columns), error: null }) }
    for (const m of ['eq', 'neq', 'in', 'is', 'gte', 'lte', 'gt', 'order', 'limit', 'range']) q[m] = () => q
    q.select = (c: string) => { columns = c; return q }
    return q
  }
  const supabase = {
    rpc: async (fn: string, args: unknown) => {
      if (fn === 'received_payment_allocation_targets' || fn === 'finance_payment_destinations') return { data: [], error: null }
      sent.push({ fn, args })
      if (fn === 'search_bank_unmatched') return { data: opts.found ?? [], error: opts.searchFails ? { message: 'no' } : null }
      return { data: null, error: opts.refuse ? { message: opts.refuse } : null }
    },
    ...(opts.tables ? { from: read } : {}),
  } as unknown as SupabaseClient
  const panel = (
    <BankMatchPanel
      supabase={supabase}
      payment={p}
      mark={mark}
      markFailed={opts.failed}
      canVerify={opts.canVerify ?? true}
      canVerifyUrgent={opts.urgent ?? false}
      confirmLabel={opts.label}
      onChanged={() => { changed++ }}
      onVerified={() => { verified++ }}
      onAccountChanged={opts.canMove ? a => { moved.push(a) } : undefined}
    />
  )
  const ui = mount(opts.inWindow ? <Window asked={asked}>{panel}</Window> : panel)
  cleanup = () => ui.unmount()
  // The reads beside the match (other payments, history, who the payer paid for) answer or fail first.
  await ui.settle()
  return { ui, sent, moved, asked, verified: () => verified, changed: () => changed }
}

type Ui = Awaited<ReturnType<typeof open>>['ui']
const primary = (ui: Ui) => ui.all('.boe-btn-primary').map(b => (b.textContent ?? '').trim())
const radios = (ui: Ui) => ui.all<HTMLInputElement>('.bank-match input[type="radio"]')
const tags = (ui: Ui) => ui.all('.bank-fit').map(t => (t.textContent ?? '').trim())
const cells = (ui: Ui, row: string) => ui.all(`${row} > *`).map(c => (c.textContent ?? '').trim())

describe('one question: which bank credit is this payment?', () => {
  test('what Sales entered is the first row of the same table as the bank credit, fact under fact', async () => {
    const p = pay()
    const { ui } = await open(p, markFor(p, [credit()]))
    assert.ok(ui.text().includes('Which bank credit is this payment?'))
    assert.deepEqual(cells(ui, '.bank-match-head'), ['', '', 'Date', 'Name', 'Account', 'Amount'])
    assert.deepEqual(cells(ui, '.bank-pick--sales .bank-match-row'),
      ['', 'Sales entered', '6 Oct 2026P-ZZ-0101', 'Sample Hotels LLPUTR SAMP26279000111', 'HDFC PRI', '₹3,75,000.00'])
    assert.deepEqual(cells(ui, 'label.bank-match-row').slice(0, 6),
      ['', 'Bank', '6 Oct 2026BS-00412', 'SAMPLE HOTELS LLPNEFT CR-SAMP0000111-SAMPLE HOTELS LLP-BEST OF EXPORTS-SAMP26279000111', 'HDFC PRI', '₹3,75,000.00'])
    assert.deepEqual(tags(ui), ['Same UTR', 'Same amount', 'Same day', 'Same name'])
  })

  test('one credit that fits is ready: one press sends the credit and verifies', async () => {
    const p = pay({ proof_note: null })
    const { ui, sent, verified } = await open(p, markFor(p, [credit({ bank_ref: null })]))
    assert.ok(ui.text().includes('One credit fits.'))
    assert.deepEqual(radios(ui).map(r => r.checked), [true])
    assert.deepEqual(primary(ui), ['Match and verify'])
    ui.click(ui.button('Match and verify'))
    await ui.settle()
    assert.deepEqual(sent, [{ fn: 'verify_payment_with_bank', args: { p_payment_id: 'P1', p_line_ids: ['L1'] } }])
    assert.equal(verified(), 1)
  })

  test('a payment already fully matched verifies with no credit to name', async () => {
    const p = pay()
    const links = [{ payment_id: 'P1', line_id: 'L1', amount: 375000, line_date: '2026-10-06', narration: 'NEFT', account: 'hdfc' as const }]
    const { ui, sent } = await open(p, markFor(p, [credit({ linkedAmount: 375000 })], links))
    assert.ok(ui.text().includes('Matched to its bank credit.'))
    ui.click(ui.button('Verify'))
    await ui.settle()
    assert.deepEqual(sent, [{ fn: 'verify_payment_with_bank', args: { p_payment_id: 'P1', p_line_ids: [] } }])
  })

  test('a refusal stays on the window, in a sentence, and nothing is announced', async () => {
    const p = pay()
    const { ui, verified } = await open(p, markFor(p, [credit()]), { refuse: 'BANK_LINE_OVER_LINKED: this credit is already fully linked' })
    ui.click(ui.button('Match and verify'))
    await ui.settle()
    assert.equal(verified(), 0)
    assert.match(ui.one('[role="alert"]').textContent ?? '', /already used by another payment/)
  })

  test('without the right to verify there is no Verify button, only the match', async () => {
    const p = pay()
    const { ui, sent, changed } = await open(p, markFor(p, [credit()]), { canVerify: false, label: 'Confirm match' })
    assert.deepEqual(primary(ui), [])
    ui.click(ui.button('Confirm match'))
    await ui.settle()
    assert.deepEqual(sent, [{ fn: 'link_bank_line_to_payment', args: { p_line_id: 'L1', p_payment_id: 'P1' } }])
    assert.equal(changed(), 1)
  })
})

describe('the same amount on a close date is never one press', () => {
  const twoOfTheAmount = () => [
    credit({ bank_ref: null, narration: 'NEFT CR-SAMPLE HOTELS LLP-BEST OF EXPORTS' }),
    other({ bank_ref: null, narration: 'NEFT CR-DEMO FOODS PVT LTD-BEST OF EXPORTS' }),
  ]

  test('two credits of the amount: nothing is picked for anybody, and the pick is confirmed in words', async () => {
    const p = pay({ proof_note: null })
    const { ui, sent } = await open(p, markFor(p, twoOfTheAmount()))
    assert.ok(ui.text().includes('2 credits fit.'))
    assert.deepEqual(radios(ui).map(r => r.checked), [false, false])
    assert.equal(ui.button('Match and verify').disabled, true)
    assert.ok(ui.text().includes('Pick a credit to continue'))
    ui.click(radios(ui)[1])
    assert.equal(ui.button('Match and verify').disabled, false)
    ui.click(ui.button('Match and verify'))
    assert.deepEqual(sent, [], 'one press on a credit with a twin sends nothing')
    assert.ok(ui.text().includes('Match P-ZZ-0101 to BS-00413?'))
    assert.ok(ui.text().includes('You did not pick BS-00412'))
    assert.ok(ui.text().includes('It stays free.'))
    ui.click(ui.button('Yes, match and verify'))
    await ui.settle()
    assert.deepEqual(sent, [{ fn: 'verify_payment_with_bank', args: { p_payment_id: 'P1', p_line_ids: ['L2'] } }])
  })

  test('Back leaves the question, and picking the other credit starts again', async () => {
    const p = pay({ proof_note: null })
    const { ui, sent } = await open(p, markFor(p, twoOfTheAmount()))
    ui.click(radios(ui)[0])
    ui.click(ui.button('Match and verify'))
    assert.ok(ui.text().includes('Match P-ZZ-0101 to BS-00412?'))
    ui.click(ui.button('Back'))
    assert.ok(!ui.text().includes('Match P-ZZ-0101 to'))
    ui.click(ui.button('Match and verify'))
    ui.click(radios(ui)[1])
    assert.ok(!ui.text().includes('Match P-ZZ-0101 to'), 'a new pick is a new question')
    assert.deepEqual(sent, [])
  })

  test('a credit another waiting payment fits as well says so, and is confirmed even when it is the only credit', async () => {
    const p = pay({ proof_note: null })
    const waiting = pay({ id: 'P2', human_payment_id: 'P-ZZ-0102', client_name: 'Demo Foods', proof_note: null })
    const { ui, sent } = await open(p, markFor(p, [credit({ bank_ref: null })], [], [waiting]))
    assert.ok(tags(ui).includes('Also fits P-ZZ-0102 · Demo Foods · 6 Oct'))
    assert.ok(ui.text().includes('One credit fits, with something to check.'))
    ui.click(ui.button('Match and verify'))
    assert.deepEqual(sent, [])
    assert.ok(ui.text().includes('P-ZZ-0102 · Demo Foods fits this credit too, and will still need one.'))
  })

  test('a different name is said and stops nothing: the client usually pays through a company', async () => {
    const p = pay({ client_name: 'Another Client', proof_note: null })
    const { ui, sent, verified } = await open(p, markFor(p, [credit({ bank_ref: null })]))
    assert.ok(tags(ui).includes('Name differs, normal when a company pays'))
    assert.deepEqual(primary(ui), ['Match and verify'], 'amount, account and date fit: the name alone does not take the button away')
    ui.click(ui.button('Match and verify'))
    await ui.settle()
    assert.deepEqual(sent, [{ fn: 'verify_payment_with_bank', args: { p_payment_id: 'P1', p_line_ids: ['L1'] } }])
    assert.equal(verified(), 1)
  })

  test('a far date is amber and asks first, and the name is still not the reason', async () => {
    const p = pay({ client_name: 'Another Client', proof_note: null, payment_date: '2026-10-01' })
    const { ui, sent } = await open(p, markFor(p, [credit({ bank_ref: null })]))
    assert.ok(tags(ui).includes("5 days after Sales' date"))
    assert.equal(ui.all('.bank-fit--warn').length, 1)
    ui.click(ui.button('Match and verify'))
    assert.deepEqual(sent, [])
    assert.ok(ui.text().includes('Check first: the dates are 5 days apart.'))
    assert.ok(!ui.text().includes('the name does not match'))
  })

  test('the other HDFC account offers no way to match: the payment is corrected first', async () => {
    const p = pay({ payment_mode: 'hdfc_sec' })
    const { ui } = await open(p, markFor(p, [credit()]))
    assert.ok(tags(ui).includes('In HDFC PRI'))
    assert.ok(ui.text().includes("correct the payment's account first"))
    assert.equal(ui.button('Match and verify').disabled, true)
    assert.ok(ui.text().includes('Change the account first'))
  })
})

describe('in the window the match draws into the pinned bar', () => {
  test('its button sits in the bar beside the whole-payment decisions', async () => {
    const p = pay()
    const { ui, sent } = await open(p, markFor(p, [credit()]), { inWindow: true })
    assert.deepEqual(ui.all('#foot button').map(b => (b.textContent ?? '').trim()), ['Details', 'Reject payment', 'Needs clarification', 'Match and verify'])
    assert.equal(ui.all('#body .boe-btn-primary').length, 0)
    ui.click(ui.button('Match and verify'))
    await ui.settle()
    assert.deepEqual(sent, [{ fn: 'verify_payment_with_bank', args: { p_payment_id: 'P1', p_line_ids: ['L1'] } }])
  })

  test('two credits fit: Sales can be asked in one press, with the question ready', async () => {
    const p = pay({ proof_note: null })
    const { ui, asked } = await open(p, markFor(p, [credit({ bank_ref: null }), other({ bank_ref: null })]), { inWindow: true })
    assert.ok(ui.text().includes('Pick the right one, or ask Sales.'))
    ui.click(ui.button('Ask Sales which one'))
    assert.equal(asked.length, 1)
    assert.equal(asked[0][0], 'needs_clarification')
    assert.match(String(asked[0][1]), /Please send the UTR/)
    assert.ok(!/BS-|₹/.test(String(asked[0][1])), 'Sales cannot see the bank: the question names no credit')
  })

  test('the confirm takes the bar: the other decisions step aside until it is answered', async () => {
    const p = pay({ proof_note: null })
    const { ui } = await open(p, markFor(p, [credit({ bank_ref: null }), other({ bank_ref: null })]), { inWindow: true })
    ui.click(radios(ui)[0])
    ui.click(ui.button('Match and verify'))
    await ui.settle()
    assert.deepEqual(ui.all('#foot button').map(b => (b.textContent ?? '').trim()), ['Back', 'Yes, match and verify'])
    ui.click(ui.button('Back'))
    await ui.settle()
    assert.ok(ui.all('#foot button').some(b => b.textContent === 'Details'))
  })
})

describe('moving the payment to the credit’s HDFC account', () => {
  const wrong = () => pay({ payment_mode: 'hdfc_sec' })
  const inPri = () => markFor(wrong(), [credit()])

  test('the credit is in the other account: one button, and pressing it sends only the account and tells the page', async () => {
    const { ui, sent, moved } = await open(wrong(), inPri(), { canMove: true })
    assert.ok(ui.text().includes('To use it, change the payment to that account.'))
    assert.equal(ui.button('Match and verify').disabled, true)
    ui.click(ui.button('Change this payment to HDFC PRI'))
    await ui.settle()
    assert.deepEqual(sent, [{ fn: 'switch_payment_bank_account', args: { p_payment_id: 'P1', p_account: 'hdfc' } }])
    assert.deepEqual(moved, ['hdfc'])
  })

  test('nobody is offered the move who may not decide this payment, or where the page does not allow it', async () => {
    const a = await open(wrong(), inPri(), { canMove: true, canVerify: false })
    assert.equal(a.ui.all('button').filter(b => /Change this payment/.test(b.textContent ?? '')).length, 0)
    assert.ok(a.ui.text().includes("correct the payment's account first"))
    a.ui.unmount(); cleanup = null
    const b = await open(wrong(), inPri())
    assert.equal(b.ui.all('button').filter(x => /Change this payment/.test(x.textContent ?? '')).length, 0)
  })

  test('a credit already in the payment’s account has no such button', async () => {
    const p = pay()
    const { ui } = await open(p, markFor(p, [credit()]), { canMove: true })
    assert.equal(ui.all('button').filter(b => /Change this payment/.test(b.textContent ?? '')).length, 0)
  })

  test('a refusal is said in words, the buttons come back, and the page is not told', async () => {
    const { ui, moved } = await open(wrong(), inPri(), { canMove: true, refuse: 'BANK_PAYMENT_HAS_LINKS: this payment is linked' })
    ui.click(ui.button('Change this payment to HDFC PRI'))
    await ui.settle()
    assert.match(ui.one('[role="alert"]').textContent ?? '', /Unlink that credit on Bank Statements first/)
    assert.equal(ui.button('Change this payment to HDFC PRI').hasAttribute('disabled'), false)
    assert.deepEqual(moved, [])
  })

  test('a payment that is no longer waiting says so', async () => {
    const { ui } = await open(wrong(), inPri(), { canMove: true, refuse: 'BANK_PAYMENT_NOT_PENDING: only a payment waiting' })
    ui.click(ui.button('Change this payment to HDFC PRI'))
    await ui.settle()
    assert.match(ui.one('[role="alert"]').textContent ?? '', /no longer waiting for Finance/)
  })
})

describe('part of the money', () => {
  test('a smaller credit from the client matches as a part, and verifies nothing', async () => {
    const p = pay({ amount: 500000, remaining: 500000, proof_note: null })
    const { ui, sent } = await open(p, markFor(p, [credit({ deposit: 300000, bank_ref: null })]))
    assert.ok(tags(ui).includes('₹2,00,000.00 less than this payment'))
    assert.ok(ui.text().includes('Nothing fits exactly.'))
    ui.click(ui.button('Match this part'))
    await ui.settle()
    assert.equal(sent[0].fn, 'link_bank_line_to_payment')
  })

  test('with one part matched it says what is left and offers the rest', async () => {
    const p = pay({ amount: 500000, remaining: 500000, proof_note: null })
    const links = [{ payment_id: 'P1', line_id: 'L1', amount: 300000, line_date: '2026-10-06', narration: 'NEFT', account: 'hdfc' as const }]
    const { ui } = await open(p, markFor(p, [credit({ deposit: 300000, linkedAmount: 300000, bank_ref: null }), other({ deposit: 200000, bank_ref: null, narration: 'NEFT CR-SAMPLE HOTELS LLP-BEST OF EXPORTS' })], links))
    assert.ok(ui.text().includes('₹2,00,000.00 of this payment still needs a bank credit.'))
    assert.ok(cells(ui, '.bank-pick--sales .bank-match-row')[5].includes('₹2,00,000.00 still needed'))
    assert.deepEqual(primary(ui), ['Match and verify'])
  })

  test('a credit a little short of the payment says how to finish it', async () => {
    const p = pay({ amount: 100000, remaining: 100000, proof_note: null })
    const { ui } = await open(p, markFor(p, [credit({ deposit: 99950, bank_ref: null })]))
    assert.ok(ui.text().includes('edit this payment to ₹99,950.00'))
  })

  test('with part already matched it quotes the whole payment, not just this credit', async () => {
    const p = pay({ amount: 100000, remaining: 100000, proof_note: null })
    const links = [{ payment_id: 'P1', line_id: 'L1', amount: 60000, line_date: '2026-10-06', narration: 'NEFT', account: 'hdfc' as const }]
    const { ui } = await open(p, markFor(p, [credit({ deposit: 60000, linkedAmount: 60000, bank_ref: null }), other({ deposit: 39900, bank_ref: null, narration: 'NEFT CR-SAMPLE HOTELS LLP-BEST OF EXPORTS' })], links))
    assert.ok(ui.text().includes('edit this payment to ₹99,900.00'))
  })

  test('the list says the difference', () => {
    const p = pay({ amount: 100000, remaining: 100000, proof_note: null })
    assert.equal(bankMarkText(markFor(p, [credit({ deposit: 99950, bank_ref: null })])).text, '₹50.00 less in the bank')
  })
})

describe('one transfer paying for more than one request', () => {
  const big = () => credit({ deposit: 475000 })

  test('it says what is matched and what stays free, and asks before a bigger credit is used', async () => {
    const p = pay()
    const { ui, sent } = await open(p, markFor(p, [big()]))
    assert.ok(ui.text().includes('This matches ₹3,75,000.00. The other ₹1,00,000.00 of this credit stays free for another payment.'))
    assert.ok(tags(ui).includes('₹1,00,000.00 more than this payment'))
    ui.click(ui.button('Match and verify'))
    assert.deepEqual(sent, [])
    assert.ok(ui.text().includes('Match P-ZZ-0101 to BS-00412?'))
  })

  test('the next payment sees only what is left of the credit, as one that fits', async () => {
    const p = pay({ id: 'P2', amount: 100000, remaining: 100000 })
    const { ui } = await open(p, markFor(p, [big()].map(l => ({ ...l, linkedAmount: 375000 }))))
    assert.ok(cells(ui, 'label.bank-match-row')[5].includes('₹1,00,000.00left of ₹4,75,000.00'))
    assert.ok(!ui.text().includes('stays free'))
  })

  test('a credit of exactly the payment says nothing about the rest', async () => {
    const p = pay()
    const { ui } = await open(p, markFor(p, [credit()]))
    assert.ok(!ui.text().includes('stays free'))
  })
})

describe('Not this one', () => {
  test('it records the answer and reads the marks again, and verifies nothing', async () => {
    const p = pay()
    const { ui, sent, changed, verified } = await open(p, markFor(p, [credit()]))
    ui.click(ui.button('Not this one'))
    await ui.settle()
    assert.deepEqual(sent, [{ fn: 'dismiss_bank_match', args: { p_payment_id: 'P1', p_line_id: 'L1' } }])
    assert.equal(changed(), 1)
    assert.equal(verified(), 0)
  })

  test('it is offered on the picked credit only, so a list of several stays clean', async () => {
    const p = pay({ proof_note: null })
    const { ui } = await open(p, markFor(p, [credit({ bank_ref: null }), other({ bank_ref: null })]))
    assert.equal(ui.all('button').filter(b => b.textContent === 'Not this one').length, 0)
    ui.click(radios(ui)[1])
    assert.equal(ui.all('button').filter(b => b.textContent === 'Not this one').length, 1)
  })

  test('a rejected credit is no longer suggested, the next one takes its place, and it can be undone', async () => {
    const p = pay({ proof_note: null })
    const lines = [credit({ bank_ref: null }), other({ bank_ref: null })]
    const mark = deriveBankMarks([p], [], lines, COVER, [{ payment_id: 'P1', line_id: 'L1' }]).get('P1')!
    const { ui, sent } = await open(p, mark)
    assert.deepEqual(markCandidates(mark).map(c => c.lineId), ['L2'])
    assert.ok(ui.text().includes('Not this one: BS-00412'))
    ui.click(ui.button('Undo'))
    await ui.settle()
    assert.deepEqual(sent, [{ fn: 'restore_bank_match', args: { p_payment_id: 'P1', p_line_id: 'L1' } }])
  })

  test('with nothing else to suggest the search is there at once', async () => {
    const p = pay()
    const mark = deriveBankMarks([p], [], [credit()], COVER, [{ payment_id: 'P1', line_id: 'L1' }]).get('P1')!
    assert.equal(mark.kind, 'none')
    const { ui } = await open(p, mark)
    assert.ok(ui.text().includes('Nothing in the bank fits yet.'))
    assert.equal(ui.all('.bank-search input').length, 1)
  })

  test('the bank check list reads the marks again without closing', async () => {
    const p = pay()
    let reread = 0
    let closed = 0
    const supabase = { rpc: async () => ({ data: null, error: null }) } as unknown as SupabaseClient
    const ui = mount(<BankMatchPanel supabase={supabase} payment={p} mark={markFor(p, [credit()])} canVerify={false} canVerifyUrgent={false}
      onChanged={() => { closed++ }} onReread={() => { reread++ }} onVerified={() => {}} />)
    cleanup = () => ui.unmount()
    await ui.settle()
    ui.click(ui.button('Not this one'))
    await ui.settle()
    assert.deepEqual([reread, closed], [1, 0])
  })
})

describe('searching by hand', () => {
  const row = (over: Record<string, unknown> = {}) => ({
    line_id: 'L9', statement_no: 431, account: 'hdfc', line_date: '2026-10-08', deposit: '375000', remaining: '375000',
    narration: 'NEFT CR-SAMP0000999-SAMPLE HOTELS LLP-BEST OF EXPORTS-SAMP26279000999', bank_ref: 'SAMP26279000999', ...over,
  })
  const search = async (ui: Ui, text: string) => {
    if (ui.all('.bank-search input').length === 0) ui.click(ui.button('Search the bank statement'))
    ui.type(ui.one<HTMLInputElement>('.bank-search input'), text)
    ui.click(ui.button('Search'))
    await ui.settle()
  }

  test('it is offered under the suggestions, and sends what was typed', async () => {
    const p = pay()
    const { ui, sent } = await open(p, markFor(p, [credit()]), { found: [row()] })
    await search(ui, 'BS-00431')
    assert.deepEqual(sent, [{ fn: 'search_bank_unmatched', args: { p_query: 'BS-00431', p_date: null } }])
    assert.ok(ui.text().includes('BS-00431'))
    ui.click(ui.button('Back to the suggestions'))
    assert.equal(ui.all('.bank-search input').length, 0)
    assert.deepEqual(primary(ui), ['Match and verify'])
  })

  test('a typed date is sent as a date', async () => {
    const { ui, sent } = await open(pay(), { kind: 'none' })
    await search(ui, '31 Oct 2026')
    assert.deepEqual(sent, [{ fn: 'search_bank_unmatched', args: { p_query: '31 Oct 2026', p_date: '2026-10-31' } }])
  })

  test('a picked credit joins the same table, and matches only when pressed', async () => {
    const p = pay({ proof_note: null })
    const { ui, sent } = await open(p, { kind: 'none' }, { found: [row()] })
    await search(ui, 'sample')
    ui.click(ui.button('Compare'))
    assert.equal(cells(ui, 'label.bank-match-row')[2], '8 Oct 2026BS-00431')
    assert.ok(tags(ui).includes("2 days after Sales' date"))
    assert.equal(sent.length, 1, 'picking sends nothing')
    ui.click(ui.button('Match and verify'))
    await ui.settle()
    assert.deepEqual(sent[1], { fn: 'verify_payment_with_bank', args: { p_payment_id: 'P1', p_line_ids: ['L9'] } })
  })

  test('a picked credit that does not fit says so and asks first', async () => {
    const p = pay({ client_name: 'Another Client', proof_note: null })
    const { ui, sent } = await open(p, { kind: 'none' }, { found: [row({ line_date: '2026-09-20' })] })
    await search(ui, 'sample')
    ui.click(ui.button('Compare'))
    assert.ok(tags(ui).includes("16 days before Sales' date"))
    ui.click(ui.button('Match and verify'))
    assert.equal(sent.length, 1, 'only the search was sent')
    assert.ok(ui.text().includes('Check first: the dates are 16 days apart.'))
  })

  test('back returns to the results, and a picked credit cannot be rejected', async () => {
    const { ui } = await open(pay(), { kind: 'none' }, { found: [row()] })
    await search(ui, 'sample')
    ui.click(ui.button('Compare'))
    assert.equal(ui.all('button').filter(b => b.textContent === 'Not this one').length, 0)
    ui.click(ui.button('Back to the results'))
    assert.equal(ui.all('.bank-search input').length, 1)
    assert.equal(ui.all('label.bank-match-row').length, 0)
  })

  test('a credit in the other account is found, flagged, and cannot be matched until corrected', async () => {
    const { ui } = await open(pay(), { kind: 'none' }, { found: [row({ account: 'hdfc_sec' })] })
    await search(ui, 'sample')
    assert.equal(ui.all('.bank-result.is-other').length, 1)
    ui.click(ui.button('Compare'))
    assert.ok(ui.text().includes("correct the payment's account first"))
    assert.equal(ui.button('Match and verify').disabled, true)
  })

  test('a credit picked in the other account offers the move too, in the payment’s own words', async () => {
    const { ui, sent, moved } = await open(pay(), { kind: 'none' }, { found: [row({ account: 'hdfc_sec' })], canMove: true })
    await search(ui, 'sample')
    ui.click(ui.button('Compare'))
    ui.click(ui.button('Change this payment to HDFC SEC'))
    await ui.settle()
    assert.deepEqual(sent.filter(s => s.fn !== 'search_bank_unmatched'), [{ fn: 'switch_payment_bank_account', args: { p_payment_id: 'P1', p_account: 'hdfc_sec' } }])
    assert.deepEqual(moved, ['hdfc_sec'])
  })

  test('a credit answered Not this one earlier is marked, and can still be picked', async () => {
    const p = pay()
    const mark = deriveBankMarks([p], [], [credit()], COVER, [{ payment_id: 'P1', line_id: 'L1' }]).get('P1')!
    const { ui } = await open(p, mark, { found: [row({ line_id: 'L1', statement_no: 412 })] })
    await search(ui, 'sample')
    assert.ok(ui.text().includes('Not this one earlier'))
    assert.ok(ui.all('button').some(b => b.textContent === 'Compare'))
  })

  test('nothing found says so, a failure says so, and too short sends nothing', async () => {
    const a = await open(pay(), { kind: 'none' })
    assert.equal(a.ui.button('Search').disabled, true)
    a.ui.type(a.ui.one<HTMLInputElement>('.bank-search input'), 'x')
    assert.equal(a.ui.button('Search').disabled, true)
    await search(a.ui, 'nobody')
    assert.ok(a.ui.text().includes('No credit with money left fits that.'))
    a.ui.unmount(); cleanup = null
    const b = await open(pay(), { kind: 'none' }, { searchFails: true })
    await search(b.ui, 'nobody')
    assert.match(b.ui.one('[role="alert"]').textContent ?? '', /could not be searched/)
  })

  test('a look-alike can be searched too, because the money may be another credit', async () => {
    const { ui } = await open(pay(), { kind: 'lookalike', lineId: 'L1', lineDate: '2026-10-06', deposit: 1, narration: 'NEFT', holders: [] })
    assert.equal(ui.all('.bank-search input').length, 1)
  })

  test('a payment already covered has nothing to search', async () => {
    const p = pay()
    const links = [{ payment_id: 'P1', line_id: 'L1', amount: 375000, line_date: '2026-10-06', narration: 'NEFT', account: 'hdfc' as const }]
    const { ui } = await open(p, markFor(p, [credit({ linkedAmount: 375000 })], links))
    assert.equal(ui.all('.bank-search').length, 0)
    assert.ok(!ui.text().includes('Search the bank statement'))
  })
})

describe('Verify, bank check pending', () => {
  test('nothing in the bank yet: an admin sees it at once, with a reason ready, and it is not the red button', async () => {
    const p = pay()
    const { ui, sent, verified } = await open(p, { kind: 'uncovered' }, { urgent: true })
    assert.equal((ui.one('.bank-form input') as HTMLInputElement).value, BANK_CHECK_DEFAULT_REASON)
    assert.deepEqual(primary(ui), [])
    ui.click(ui.button(BANK_CHECK_ACTION))
    await ui.settle()
    assert.deepEqual(sent, [{ fn: 'verify_payment_bank_check_pending', args: { p_payment_id: 'P1', p_reason: BANK_CHECK_DEFAULT_REASON } }])
    assert.equal(verified(), 1)
  })

  test('a reason is needed', async () => {
    const { ui } = await open(pay(), { kind: 'none' }, { urgent: true })
    ui.type(ui.one<HTMLInputElement>('.bank-form input'), '  ')
    assert.equal(ui.button(BANK_CHECK_ACTION).disabled, true)
  })

  test('with a match on the window it stays out of the way until asked for', async () => {
    const p = pay()
    const { ui } = await open(p, markFor(p, [credit()]), { urgent: true })
    assert.equal(ui.all('.bank-form').length, 0)
    ui.click(ui.button('The money is in the bank but not on a statement yet'))
    assert.equal(ui.all('.bank-form').length, 1)
  })

  test('nobody else is offered it', async () => {
    const { ui } = await open(pay(), { kind: 'uncovered' }, { urgent: false })
    assert.equal(ui.all('.bank-form').length, 0)
  })

  test('a payment already covered has nothing to wait for', async () => {
    const p = pay()
    const links = [{ payment_id: 'P1', line_id: 'L1', amount: 375000, line_date: '2026-10-06', narration: 'NEFT', account: 'hdfc' as const }]
    const { ui } = await open(p, markFor(p, [credit({ linkedAmount: 375000 })], links), { urgent: true })
    assert.equal(ui.all('.bank-form').length, 0)
  })
})

describe('no match', () => {
  const twin = (holders: BankHolder[] = []): BankMark => ({
    kind: 'lookalike', lineId: 'L1', lineDate: '2026-10-06', deposit: 375000, narration: 'NEFT', holders,
  })
  const held = (over: Partial<BankHolder> = {}): BankHolder => ({ paymentId: 'P9', humanId: 'P-ZZ-0009', clientName: null, status: 'approved_unlinked', ...over })
  const hrefs = (ui: Ui) => ui.all('a').map(a => a.getAttribute('href'))

  test('a look-alike says it cannot be verified as it stands', async () => {
    const { ui } = await open(pay(), twin())
    assert.ok(ui.text().includes('May be a duplicate.'))
    assert.ok(ui.text().includes('is already on another payment'))
    assert.deepEqual(primary(ui), [])
  })

  test('it names who holds the credit, and opens that payment and that credit', async () => {
    const { ui } = await open(pay(), twin([held()]))
    assert.ok(ui.text().includes('Suspense payment (no client)'))
    assert.ok(ui.text().includes('P-ZZ-0009'))
    assert.ok(ui.text().includes('unlink that payment, delete it in Confirmed Payments'))
    assert.deepEqual(hrefs(ui), ['/finance/received?payment=P9', '/finance/bank?month=2026-10&credit=L1'])
  })

  test('with no names read it still says where to look, and opens the credit', async () => {
    const { ui } = await open(pay(), twin())
    assert.ok(ui.text().includes('Open the credit to see which payment holds it.'))
    assert.deepEqual(hrefs(ui), ['/finance/bank?month=2026-10&credit=L1'])
  })

  test('the urgent form stays closed on a possible second record, for an admin too', async () => {
    const { ui } = await open(pay(), twin([held()]), { urgent: true })
    assert.equal(ui.all('.bank-form').length, 0)
    assert.ok(ui.text().includes('This is different money, and it cannot wait'))
    assert.ok(!ui.text().includes(BANK_CHECK_ACTION))
  })

  test('opened anyway, it warns of counting twice and asks for a reason of their own', async () => {
    const { ui } = await open(pay(), twin([held()]), { urgent: true })
    ui.click(ui.button('This is different money, and it cannot wait'))
    assert.ok(ui.text().includes('counts the same money twice'))
    assert.equal((ui.one('.bank-form input') as HTMLInputElement).value, '')
    assert.equal(ui.button(BANK_CHECK_ACTION).hasAttribute('disabled'), true)
  })

  test('with no twin the urgent form opens as it always did, with the usual reason', async () => {
    const { ui } = await open(pay(), { kind: 'none' }, { urgent: true })
    assert.equal((ui.one('.bank-form input') as HTMLInputElement).value, BANK_CHECK_DEFAULT_REASON)
    assert.ok(!ui.text().includes('counts the same money twice'))
  })

  test('a cash payment draws nothing', async () => {
    const { ui } = await open(pay({ payment_mode: 'paytm' }), undefined)
    assert.equal(ui.all('.bank-panel').length, 0)
  })

  test('an HDFC payment is never left blank: it says it is reading, or that the read failed', async () => {
    const reading = await open(pay(), undefined)
    assert.ok(reading.ui.text().includes('Reading the bank statement'))
    reading.ui.unmount(); cleanup = null
    const failed = await open(pay(), undefined, { failed: true })
    assert.match(failed.ui.one('[role="alert"]').textContent ?? '', /could not be read/)
  })

  test('nothing on a statement keeps the Sales row, and says how to bring in a bigger transfer', async () => {
    const { ui } = await open(pay(), { kind: 'none' })
    assert.ok(ui.text().includes('Nothing in the bank fits yet.'))
    assert.equal(ui.all('.bank-pick--sales').length, 1)
    assert.ok(ui.text().includes('add the UTR to this payment'))
  })

  test('a match in the other account says what to do, and an admin can still go on', async () => {
    const p = pay({ payment_mode: 'hdfc_sec' })
    const links = [{ payment_id: 'P1', line_id: 'L1', amount: 375000, line_date: '2026-10-06', narration: 'NEFT', account: 'hdfc' as const }]
    const { ui } = await open(p, markFor(p, [credit({ linkedAmount: 375000 })], links), { urgent: true })
    assert.ok(ui.text().includes('in the other HDFC account'))
    assert.deepEqual(primary(ui), [])
    assert.equal(ui.all('.bank-form').length, 1)
  })
})

describe('what the window reads beside the match', () => {
  const history = [{
    linked_at: '2026-10-06T06:30:00Z', unlinked_at: '2026-10-07T08:10:00Z', unlink_reason: 'Wrong client',
    bank_statement_lines: { statement_no: 412 }, linked: { full_name: 'Asha Rao' }, unlinked: { full_name: 'Asha Rao' },
  }]
  const paidBefore = [{
    payment_id: 'P7', bank_statement_lines: { id: 'L7', narration: 'NEFT CR-SAMP0000111-SAMPLE HOTELS LLP-BEST OF EXPORTS-OLDREF0001', line_date: '2026-09-12' },
    finance_payment_requests: { client_name: 'Another Client' },
  }]
  const tables = (table: string, columns: string) =>
    table !== 'bank_line_payment_links' ? [] : columns.includes('unlink_reason') ? history : columns.includes('client_name') ? paidBefore : []

  test('every match and every removal is on the window, with who, when and why, in India time', async () => {
    const p = pay()
    const { ui } = await open(p, markFor(p, [credit()]), { tables })
    assert.ok(ui.text().includes('Bank match history'))
    assert.ok(ui.text().includes('Asha Rao matched it to BS-00412.'))
    assert.ok(ui.text().includes('Asha Rao removed the match to BS-00412: “Wrong client”.'))
    assert.match(ui.one('.bank-history').textContent ?? '', /6 Oct 2026, 12:00 pm/i)
  })

  test('who the payer paid for before sits on the row, as evidence for a name that differs', async () => {
    const p = pay({ client_name: 'Another Client', proof_note: null })
    const { ui } = await open(p, markFor(p, [credit({ bank_ref: null })]), { tables })
    assert.ok(tags(ui).some(t => /^Paid for Another Client before · 12 Sep/.test(t)), tags(ui).join(' | '))
  })

  test('with none of those reads the window still matches: they are help, not a gate', async () => {
    const p = pay({ proof_note: null })
    const { ui, sent } = await open(p, markFor(p, [credit({ bank_ref: null })]))
    assert.ok(!ui.text().includes('Bank match history'))
    ui.click(ui.button('Match and verify'))
    await ui.settle()
    assert.equal(sent.length, 1)
  })
})
