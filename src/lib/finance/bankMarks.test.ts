import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { MAX_CANDIDATES, creditHolderAdvice, deriveBankMarks, isBankCheckable, loadBankState, markCandidates, parseSearchDate, searchCandidate, type BankHolder, type MarkLine, type MarkLink, type MarkPayment } from './bankMarks'
import { suggestLinesForPayment } from './bankMatching'

const pay = (over: Partial<MarkPayment>): MarkPayment => ({
  id: 'P1', human_payment_id: 'P-AA-0001', client_name: 'Green Sky Hospitality LLP', amount: 50000, remaining: 50000,
  payment_date: '2026-10-05', payment_mode: 'hdfc', proof_note: null, status: 'pending_approval', ...over,
})
const line = (over: Partial<MarkLine>): MarkLine => ({
  statementNo: 412, id: 'L1', account: 'hdfc', line_date: '2026-10-06',
  narration: 'NEFT CR-KKBK0000958-GREEN SKY HOSPITALITY LLP-BEST OF EXPORTS JODHPUR-KKBKH26279861023',
  bank_ref: 'KKBKH26279861023', deposit: 50000, linkedAmount: 0, ...over,
})
const COVER = { hdfc: { first: '2026-08-01', last: '2026-10-19' } }
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8').replace(/\r\n/g, '\n')

describe('what a person answered and searched', () => {
  test('a rejected credit is not suggested for that payment, and the answer stays on the mark', () => {
    const m = deriveBankMarks([pay({})], [], [line({})], COVER, [{ payment_id: 'P1', line_id: 'L1' }]).get('P1')!
    assert.deepEqual(markCandidates(m), [])
    assert.deepEqual(m.dismissed, [{ lineId: 'L1', statementNo: 412 }])
  })

  test('it is rejected only for that payment', () => {
    const other = pay({ id: 'P2' })
    const marks = deriveBankMarks([pay({}), other], [], [line({})], COVER, [{ payment_id: 'P1', line_id: 'L1' }])
    assert.equal(markCandidates(marks.get('P2')).length, 1)
  })

  test('dates as people type them, and nothing that is not one', () => {
    assert.equal(parseSearchDate('31 Oct 2026'), '2026-10-31')
    assert.equal(parseSearchDate('31 October 2026'), '2026-10-31')
    assert.equal(parseSearchDate('31/10/2026'), '2026-10-31')
    assert.equal(parseSearchDate('31-10-2026'), '2026-10-31')
    assert.equal(parseSearchDate('2026-10-31'), '2026-10-31')
    for (const t of ['31 Feb 2026', '32/10/2026', '10/13/2026', 'BS-00412', '375000', 'sample', '']) assert.equal(parseSearchDate(t), null, t)
  })

  test('a picked credit carries the same facts as a suggestion, and nothing is thrown out', () => {
    const p = { client_name: 'Sample Hotels', payment_date: '2026-10-06', payment_mode: 'hdfc', proof_note: 'SAMP26279000111' }
    const c = { lineId: 'L9', statementNo: 9, account: 'hdfc_sec' as const, lineDate: '2026-10-16', deposit: 90, remaining: 90, narration: 'NEFT CR-DEMO FOODS-X', bankRef: 'OTHER00000' }
    const f = searchCandidate(p, 100, c)
    assert.deepEqual([f.amountExact, f.referenceMatch, f.daysApart, f.sameAccount], [false, false, 10, false])
    assert.equal(searchCandidate({ ...p, payment_mode: 'hdfc_sec' }, 90, { ...c, bankRef: 'SAMP26279000111' }).referenceMatch, true)
  })
})

describe('who holds a credit', () => {
  const holder = (clientName: string | null): BankHolder => ({ paymentId: 'P9', humanId: 'P-ZZ-0009', clientName, status: 'approved_unlinked' })

  test('the advice follows the holder, and never says it is the same money', () => {
    assert.match(creditHolderAdvice([holder(null)], 'Sample Hotels'), /old bank sync. If this is the same money/)
    assert.match(creditHolderAdvice([holder('  ')], 'Sample Hotels'), /old bank sync/)
    assert.match(creditHolderAdvice([holder('SAMPLE hotels')], 'Sample Hotels'), /Same client/)
    assert.match(creditHolderAdvice([holder('Demo Foods')], 'Sample Hotels'), /If it is a different client, it is not a duplicate/)
    assert.match(creditHolderAdvice([], 'Sample Hotels'), /Open the credit/)
  })

  test('any holder with no client is the one that matters', () => {
    assert.match(creditHolderAdvice([holder('Demo Foods'), holder(null)], 'Sample Hotels'), /old bank sync/)
  })

  // One table's answer, for the chain the loader builds.
  const answer = (result: unknown) => {
    const q: Record<string, unknown> = { then: (done: (r: unknown) => unknown) => Promise.resolve(result).then(done) }
    for (const m of ['select', 'in', 'is', 'gt', 'gte', 'lte', 'order', 'eq', 'range']) q[m] = () => q
    q.limit = () => answer({ data: [{ line_date: '2026-10-01' }], error: null })
    return q
  }
  const client = (payments: unknown) => ({
    from: (t: string) => answer(
      t === 'finance_payment_requests' ? payments
        : t === 'bank_line_payment_links' ? { data: [], error: null }
          : {
              data: [{
                id: 'L1', account: 'hdfc', line_date: '2026-10-06', deposit: 50000, narration: 'NEFT', bank_ref: null, statement_no: 412,
                bank_line_payment_links: [
                  { amount: 50000, unlinked_at: null, payment_id: 'P9' },
                  { amount: 50000, unlinked_at: '2026-10-07', payment_id: 'P8' },
                ],
              }],
              error: null,
            }),
  }) as unknown as Parameters<typeof loadBankState>[0]

  test('the loader names only who holds it now, not who held it', async () => {
    // P8 is readable too, so only the unlink can keep it off the list.
    const payments = {
      data: ['P9', 'P8'].map(id => ({ id, human_payment_id: null, client_name: null, status: 'approved_unlinked' })),
      error: null,
    }
    const m = (await loadBankState(client(payments), [pay({})])).marks.get('P1')!
    assert.equal(m.kind, 'lookalike')
    assert.deepEqual(m.kind === 'lookalike' && m.holders.map(h => h.paymentId), ['P9'])
  })

  test('a failed read of the names leaves the warning standing', async () => {
    const m = (await loadBankState(client({ data: null, error: { message: 'no' } }), [pay({})])).marks.get('P1')!
    assert.equal(m.kind, 'lookalike')
    assert.deepEqual(m.kind === 'lookalike' && m.holders, [])
  })
})

describe('deriveBankMarks', () => {
  test('a payment that matches a credit is marked suggested, with the credit and the reasons', () => {
    const m = deriveBankMarks([pay({})], [], [line({})], COVER).get('P1')!
    assert.equal(m.kind, 'suggested')
    if (m.kind !== 'suggested') return
    assert.equal(m.candidates[0].lineId, 'L1')
    assert.equal(m.candidates[0].confidence, 'strong')
    assert.ok(m.candidates[0].reasons.includes('Exact amount'))
  })

  test('a payment already linked says so, and says whether the link is complete', () => {
    const links: MarkLink[] = [{ payment_id: 'P1', line_id: 'L1', amount: 50000, line_date: '2026-10-06', narration: 'x', account: 'hdfc' as const }]
    const full = deriveBankMarks([pay({})], links, [line({ linkedAmount: 50000 })], COVER).get('P1')!
    assert.deepEqual(full.kind === 'linked' && full.complete, true)
    const part = deriveBankMarks([pay({ amount: 80000, remaining: 80000 })], links, [], COVER).get('P1')!
    assert.deepEqual(part.kind === 'linked' && part.complete, false)
  })

  test('a credit already used up by another payment is not offered, and the verifier is told it may be the same money', () => {
    const m = deriveBankMarks([pay({})], [], [line({ linkedAmount: 50000 })], COVER).get('P1')!
    assert.equal(m.kind, 'lookalike')
    if (m.kind !== 'lookalike') return
    assert.equal(m.lineDate, '2026-10-06'); assert.equal(m.deposit, 50000)
    assert.equal(m.lineId, 'L1')
    assert.deepEqual(m.holders, [])
  })

  test('a near amount is the same warning; a far date or another amount is not', () => {
    assert.equal(deriveBankMarks([pay({ amount: 50400, remaining: 50400 })], [], [line({ linkedAmount: 50000 })], COVER).get('P1')!.kind, 'lookalike')
    assert.equal(deriveBankMarks([pay({ payment_date: '2026-09-01' })], [], [line({ linkedAmount: 50000 })], COVER).get('P1')!.kind, 'none')
    assert.equal(deriveBankMarks([pay({ amount: 90000, remaining: 90000 })], [], [line({ linkedAmount: 50000 })], COVER).get('P1')!.kind, 'none')
  })

  test('no match inside the stored statements is "none"; outside them it is "uncovered", never a false alarm', () => {
    assert.equal(deriveBankMarks([pay({})], [], [], COVER).get('P1')!.kind, 'none')
    assert.equal(deriveBankMarks([pay({ payment_date: '2026-10-25' })], [], [], COVER).get('P1')!.kind, 'uncovered')
    assert.equal(deriveBankMarks([pay({ payment_date: '2026-05-01' })], [], [], COVER).get('P1')!.kind, 'uncovered')
    assert.equal(deriveBankMarks([pay({ payment_mode: 'hdfc_sec' })], [], [], COVER).get('P1')!.kind, 'uncovered')
  })

  test('only HDFC payments that are not rejected are looked for in the bank', () => {
    for (const mode of ['pnb', 'paytm', 'canara', 'cash', 'upi']) {
      assert.equal(isBankCheckable({ payment_mode: mode, status: 'pending_approval' }), false)
      assert.equal(deriveBankMarks([pay({ payment_mode: mode })], [], [line({})], COVER).has('P1'), false)
    }
    assert.equal(deriveBankMarks([pay({ status: 'rejected' })], [], [line({})], COVER).has('P1'), false)
    assert.equal(isBankCheckable({ payment_mode: 'hdfc', status: 'approved_unlinked' }), true)
  })

  test('the same payment and credit score the same in both directions', () => {
    const [s] = suggestLinesForPayment(pay({}), [{
      id: 'L1', account: 'hdfc', line_date: '2026-10-06', narration: line({}).narration, bank_ref: 'KKBKH26279861023', remaining: 50000,
    }])
    assert.equal(s.confidence, 'strong')
  })
})

// The owner's rule (2026-12-01): the same amount on a close date is asked about again. A credit TWO payments
// fit is the half of that nobody could see: each window showed "Match found" for the same credit.
describe('a credit two payments fit, and how many credits one payment is shown', () => {
  const rivals = (m: ReturnType<typeof deriveBankMarks>, id: string) => markCandidates(m.get(id))[0].rivals

  test('another payment still looking for the same amount is named on the credit, in both directions', () => {
    const a = pay({ client_name: 'Satish Ji' })
    const b = pay({ id: 'P2', human_payment_id: 'P-AA-0002', client_name: 'Sukhdeep Sir', payment_date: '2026-10-02' })
    const marks = deriveBankMarks([a, b], [], [line({})], COVER)
    assert.deepEqual(rivals(marks, 'P1'), [{ paymentId: 'P2', humanId: 'P-AA-0002', clientName: 'Sukhdeep Sir', paymentDate: '2026-10-02' }])
    assert.deepEqual(rivals(marks, 'P2')?.map(r => r.paymentId), ['P1'])
  })

  test('a payment that is not on this page counts too, until a credit of its own covers it', () => {
    const waiting = pay({ id: 'P2', human_payment_id: 'P-AA-0002' })
    assert.deepEqual(rivals(deriveBankMarks([pay({})], [], [line({})], COVER, [], [waiting]), 'P1')?.map(r => r.paymentId), ['P2'])
    const held: MarkLink[] = [{ payment_id: 'P2', line_id: 'L9', amount: 50000, line_date: '2026-10-05', narration: 'NEFT', account: 'hdfc' }]
    assert.deepEqual(rivals(deriveBankMarks([pay({})], held, [line({})], COVER, [], [waiting]), 'P1'), [])
  })

  test('another amount, the other account or a rejected payment is no rival, and a payment is never its own', () => {
    const others = [
      pay({ id: 'P2', amount: 60000, remaining: 60000 }), pay({ id: 'P3', payment_mode: 'hdfc_sec' }), pay({ id: 'P4', status: 'rejected' }), pay({}),
    ]
    assert.deepEqual(rivals(deriveBankMarks([pay({})], [], [line({})], COVER, [], others), 'P1'), [])
  })

  test('every credit of the amount is on the list to be compared, not only the best three', () => {
    const lines = Array.from({ length: 10 }, (_, i) => line({ id: `L${i}`, statementNo: 400 + i, bank_ref: null, line_date: `2026-10-0${(i % 9) + 1}` }))
    assert.equal(MAX_CANDIDATES, 8)
    assert.equal(markCandidates(deriveBankMarks([pay({})], [], lines, COVER).get('P1')).length, MAX_CANDIDATES)
  })
})

describe('the marker is for reconcilers only, and a decision goes through its own doors', () => {
  test('the page loads and draws marks only for finance.reconcile', () => {
    const src = read('src/app/finance/page.tsx')
    assert.ok(src.includes("caps.canReconcileBank && activeTab !== 'pending' ? visibleMarkRows : []"))
    // The Pending reads start beside the list, so they wait for the same finance.reconcile answer taken at the first
    // render (derived exactly as `caps` is) rather than for `caps`, which is filled in after the rows land.
    assert.ok(src.includes('if (!canReadBankEarly || activeTab !== \'pending\') return'))
    assert.ok(src.includes(".get('finance') ?? []).canReconcileBank"))
    assert.ok(src.includes('const bankMarks = caps.canReconcileBank &&'))
  })

  test('the marker files call the bank doors and no other decision, edit or allocation RPC, and write no table', () => {
    for (const f of ['src/app/finance/bankMarkUi.tsx', 'src/lib/finance/bankMarks.ts']) {
      const src = read(f)
      for (const rpc of ['approve_finance_payment_request', 'reject_finance_payment_request', 'request_finance_payment_clarification',
        'allocate_payment_to_target', 'edit_payment_request', 'complete_payment_entry']) {
        assert.ok(!src.includes(rpc), `${f} must not call ${rpc}`)
      }
      assert.ok(!/\.(insert|update|delete|upsert)\(/.test(src), `${f} writes a table directly`)
      for (const m of src.matchAll(/\.rpc\('([a-z_]+)'/g)) {
        // switch_payment_bank_account (20270905000000) is the ONE edit this window may make: payment_mode, between the
        // two HDFC accounts, on a pending payment, for a holder of finance.reconcile and finance.approve. Nothing wider.
        assert.ok(['link_bank_line_to_payment', 'verify_payment_with_bank', 'verify_payment_bank_check_pending', 'dismiss_bank_match', 'restore_bank_match', 'search_bank_unmatched', 'finance_bank_check_pending', 'switch_payment_bank_account'].includes(m[1]), m[1])
      }
    }
  })

  test('the payment popup only draws the slot it is handed', () => {
    const src = read('src/app/finance/paymentRequestsDetails.tsx')
    assert.ok(src.includes('body={bankWindow && !showDetails ? bankPanel : undefined}'))
    assert.ok(src.includes('{!bankWindow && bankPanel}'))
    assert.ok(!src.includes('bank_statement'))
  })

  // Caught while building the match window (2026-12-01): its rows were first named .bank-row, which the
  // Bank Statements windows already use, and the later rule would have redrawn theirs as a six-column grid.
  test('the match window styles its own rows and leaves the Bank Statements rows alone', () => {
    const css = read('src/app/globals.css')
    assert.equal((css.match(/^\.bank-row \{/gm) ?? []).length, 1, '.bank-row belongs to the Bank Statements windows')
    assert.ok(css.includes('.bank-match-head, .bank-match-row { display: grid;'))
    const panel = read('src/app/finance/bankMarkUi.tsx')
    assert.ok(!/className="[^"]*\bbank-row\b/.test(panel))
    for (const f of ['src/app/finance/bank/bankLineModal.tsx', 'src/app/finance/bank/bankDebitPanel.tsx']) assert.ok(read(f).includes('className="bank-row"'), f)
  })
})
