import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { advanceLedger, duplicateWarning, emiWarning, eventText, fromMonthIndex, monthIndex, myAdvance, nextSalaryMonth, settledOutside, splitEmis, type AdvanceEmi } from './advances'
import { fetchAdvanceEmiNotes } from './advancesStore'

const emi = (payroll_year: number, payroll_month: number, status: AdvanceEmi['status'] = 'pending', amount = 2500): AdvanceEmi =>
  ({ id: `${payroll_year}-${payroll_month}`, payroll_year, payroll_month, amount, status })

describe('splitEmis', () => {
  test('splits evenly, and the last EMI takes the difference', () => {
    assert.deepEqual(splitEmis(10_000, 4), [2500, 2500, 2500, 2500])
    assert.deepEqual(splitEmis(10_000, 3), [3333, 3333, 3334])
    assert.deepEqual(splitEmis(500, 1), [500])
  })

  test('refuses paise, nothing, more than 24 EMIs, and EMIs below a rupee', () => {
    for (const [a, n] of [[100.5, 2], [0, 1], [-5, 1], [10_000, 0], [10_000, 25], [3, 4], [NaN, 1]] as const) {
      assert.equal(splitEmis(a, n), null, `${a} in ${n}`)
    }
  })
})

test('a month index survives December', () => {
  assert.deepEqual(fromMonthIndex(monthIndex(2026, 12)), { year: 2026, month: 12 })
  assert.deepEqual(fromMonthIndex(monthIndex(2026, 12) + 1), { year: 2027, month: 1 })
})

describe('advanceLedger', () => {
  test('one EMI deducted: recovered, balance and the running balance after each', () => {
    // Given out of order: the ledger sorts by salary month, across the year end.
    const l = advanceLedger(10_000, [emi(2027, 2), emi(2026, 12, 'applied'), emi(2027, 1), emi(2027, 3)], monthIndex(2026, 12))
    assert.equal(l.status, 'running')
    assert.equal(l.recovered, 2500)
    assert.equal(l.balance, 7500)
    assert.deepEqual(l.emis.map(e => [e.number, e.payroll_month, e.state, e.balance_after]), [
      [1, 12, 'deducted', 7500], [2, 1, 'upcoming', 5000], [3, 2, 'upcoming', 2500], [4, 3, 'upcoming', 0],
    ])
  })

  test('an EMI its month went past is not deducted, and does not lower the balance', () => {
    const l = advanceLedger(5000, [emi(2027, 1), emi(2027, 2, 'applied')])
    assert.deepEqual(l.emis.map(e => [e.state, e.balance_after]), [['not_deducted', 5000], ['deducted', 2500]])
    assert.equal(l.balance, 2500)
  })

  test('closed when everything is deducted, cancelled when every EMI is', () => {
    assert.equal(advanceLedger(2500, [emi(2027, 1, 'applied')]).status, 'closed')
    const cancelled = advanceLedger(2500, [emi(2027, 1, 'cancelled')])
    assert.deepEqual([cancelled.status, cancelled.balance], ['cancelled', 0])
  })
})

describe('a balance settled outside salary', () => {
  test('lowers the balance, and is not counted as recovered from salary', () => {
    const settled = settledOutside([{ kind: 'skip', amount: 2500 }, { kind: 'settle_salary', amount: 9999 }, { kind: 'paid_back', amount: 7500 }])
    assert.equal(settled, 7500)
    const l = advanceLedger(10_000, [emi(2026, 12, 'applied'), emi(2027, 1, 'cancelled')], monthIndex(2026, 12), settled)
    assert.deepEqual([l.status, l.recovered, l.balance], ['settled', 2500, 0])
    assert.equal(l.emis.at(-1)?.balance_after, 0)
  })

  test('before any EMI was deducted it is settled, not cancelled', () => {
    assert.equal(advanceLedger(2500, [emi(2027, 1, 'cancelled')], -1, 2500).status, 'settled')
  })
})

test('the next salary month is the one after the last generated, even when that month is over', () => {
  assert.equal(nextSalaryMonth(monthIndex(2026, 11), '2027-01-02'), monthIndex(2026, 12))
  assert.equal(nextSalaryMonth(monthIndex(2026, 11), '2027-02-10'), monthIndex(2026, 12))
  assert.equal(nextSalaryMonth(-1, '2027-01-02'), monthIndex(2026, 12))
})

describe('emiWarning', () => {
  const dec = monthIndex(2026, 12)
  const person = { id: 'e1', monthly_salary: 20_000 }
  const other = (employee_id: string, amount: number, status: AdvanceEmi['status'] = 'pending') =>
    ({ employee_id, emis: advanceLedger(amount, [emi(2027, 1, status, amount)]).emis })

  test('silent when the EMIs fit, exactly included', () => {
    assert.equal(emiWarning(person, [20_000], dec, []), null)
    assert.equal(emiWarning(person, [2500, 2500], dec, [other('e1', 17_500)]), null)
  })
  test('names the first month that does not fit', () => {
    assert.match(emiWarning(person, [25_000, 25_000], dec, []) ?? '', /^December 2026: ₹25,000 in EMIs is more than the ₹20,000 salary/)
  })
  test('counts what is still due on their other advances, and nobody else\'s', () => {
    assert.match(emiWarning(person, [5000, 5000], dec, [other('e1', 16_000)]) ?? '', /^January 2027: ₹21,000 in EMIs, with their other advances,/)
    assert.equal(emiWarning(person, [5000, 5000], dec, [other('e2', 16_000), other('e1', 16_000, 'applied')]), null)
  })
  test('no salary set, before an amount is even typed', () => {
    for (const monthly_salary of [null, 0]) assert.match(emiWarning({ id: 'e1', monthly_salary }, [], dec, []) ?? '', /No salary is set/)
  })
})

test('the same person, amount and date is a duplicate, unless the first was cancelled', () => {
  const a = { status: 'running' as const, amount: 7000, given_on: '2027-01-02' }
  assert.equal(duplicateWarning('Employee A', [a], 7000, '2027-01-02'), 'Employee A already has an advance of ₹7,000 given on 2 Jan 2027. Saving again would deduct both.')
  assert.ok(duplicateWarning('Employee A', [{ ...a, status: 'settled' }], 7000, '2027-01-02'))
  for (const own of [[], [{ ...a, status: 'cancelled' as const }], [{ ...a, amount: 7001 }], [{ ...a, given_on: '2027-01-03' }]]) {
    assert.equal(duplicateWarning('Employee A', own, 7000, '2027-01-02'), null)
  }
})

test('the history reads as sentences', () => {
  const at = { from_year: null, from_month: null, to_year: null, to_month: null, note: null, created_at: '2027-01-02T10:00:00Z' }
  assert.equal(eventText({ ...at, kind: 'skip', amount: 2500, from_year: 2026, from_month: 12, to_year: 2027, to_month: 4 }), 'December 2026 skipped, ₹2,500 moved to April 2027')
  assert.equal(eventText({ ...at, kind: 'settle_salary', amount: 7500, to_year: 2026, to_month: 12, note: 'Leaving' }), 'Balance of ₹7,500 moved to the December 2026 salary: Leaving')
  assert.equal(eventText({ ...at, kind: 'paid_back', amount: 7500, note: 'Cash' }), '₹7,500 paid back outside salary: Cash')
  assert.equal(eventText({ ...at, kind: 'written_off', amount: 7500, note: 'Agreed' }), '₹7,500 written off: Agreed')
})

describe('what an employee sees', () => {
  const view = (amount: number, rows: AdvanceEmi[], settled = 0) => ({ amount, ...advanceLedger(amount, rows, monthIndex(2026, 11), settled) })

  test('two running advances add up; the next EMI is that month\'s total', () => {
    assert.deepEqual(myAdvance([
      view(5000, [emi(2026, 11, 'applied'), emi(2026, 12)]),
      view(5000, [emi(2026, 12), emi(2027, 1)]),
      view(2500, [emi(2026, 10, 'applied')]),
    ]), { amount: 10_000, balance: 7500, emis_left: 3, next: { year: 2026, month: 12, amount: 5000 } })
  })
  test('nothing for somebody without a running advance', () => {
    assert.equal(myAdvance([]), null)
    assert.equal(myAdvance([view(2500, [emi(2026, 12, 'cancelled')]), view(2500, [emi(2026, 12, 'cancelled')], 2500)]), null)
  })
  test('a balance whose month went past still shows, without a next EMI', () => {
    assert.deepEqual(myAdvance([view(2500, [emi(2026, 11)])]), { amount: 2500, balance: 2500, emis_left: 0, next: null })
  })
})

describe('the payslip note', () => {
  const tables: Record<string, Record<string, unknown>[]> = {
    salary_advances: [{ id: 'a1', amount: 10_000, given_on: '2027-01-02' }],
    payroll_pending_adjustments: [emi(2027, 1, 'applied'), emi(2027, 2), emi(2027, 3), emi(2027, 4)].map(e => ({ ...e, advance_id: 'a1' })),
    salary_advance_events: [],
  }
  const reads: string[] = []
  const svc = {
    from: (table: string) => ({
      select: () => ({
        in: async (column: string, ids: string[]) => {
          reads.push(table)
          return { data: tables[table].filter(r => ids.includes(String(r[column]))), error: null }
        },
      }),
    }),
  }

  test('says which EMI it is and what is left', async () => {
    const notes = await fetchAdvanceEmiNotes(svc, [{ id: '2027-1', advance_id: 'a1' }, { id: 'bonus', advance_id: null }])
    assert.deepEqual(notes.get('2027-1'), { number: 1, of: 4, advance_amount: 10_000, given_on: '2027-01-02', balance_after: 7500 })
    assert.equal(notes.has('bonus'), false)
  })

  test('a payslip without an EMI reads nothing more', async () => {
    reads.length = 0
    assert.equal((await fetchAdvanceEmiNotes(svc, [{ id: 'bonus' }])).size, 0)
    assert.deepEqual(reads, [])
  })
})
