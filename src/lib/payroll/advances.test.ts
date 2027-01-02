import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { advanceLedger, fromMonthIndex, monthIndex, splitEmis, type AdvanceEmi } from './advances'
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

describe('the payslip note', () => {
  const tables: Record<string, Record<string, unknown>[]> = {
    salary_advances: [{ id: 'a1', amount: 10_000, given_on: '2027-01-02' }],
    payroll_pending_adjustments: [emi(2027, 1, 'applied'), emi(2027, 2), emi(2027, 3), emi(2027, 4)].map(e => ({ ...e, advance_id: 'a1' })),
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
