// THE FOUR STATEMENT-DATE READS CAN START BEFORE ANY PAYMENT IS KNOWN (2026-12-01).
//
// loadBankState used to make them inside its own batch, so on the Pending tab they waited for the
// list of every pending payment. They name no payment, so loadBankCoverage makes them alone and a
// caller may hand the answer on. These tests pin: the coverage is the same first/last dates as before,
// a handed-on read means loadBankState makes none of its own, and with nothing handed on it still
// makes the four.
//
// Run with: npx tsx --test "src/lib/finance/bankCoverageRead.test.ts"

import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { loadBankCoverage, loadBankState, type MarkPayment } from './bankMarks'

type Client = Parameters<typeof loadBankState>[0]

/** A client whose statement-date reads (the ones that end in .limit(1)) are counted, per account. */
function countingClient() {
  const coverageReads: string[] = []
  const from = (table: string) => {
    let account = ''
    let ascending = true
    const q: Record<string, unknown> = {
      then: (done: (r: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(done),
    }
    for (const m of ['select', 'in', 'is', 'gt', 'gte', 'lte', 'range']) q[m] = () => q
    q.eq = (column: string, value: string) => { if (column === 'account') account = value; return q }
    q.order = (_column: string, opts?: { ascending?: boolean }) => { ascending = opts?.ascending !== false; return q }
    q.limit = () => {
      coverageReads.push(`${table}:${account}:${ascending ? 'first' : 'last'}`)
      const date = account === 'hdfc' ? (ascending ? '2026-08-01' : '2026-10-19') : (ascending ? '2026-09-01' : '2026-10-30')
      return Promise.resolve({ data: [{ line_date: date }], error: null })
    }
    return q
  }
  return { client: { from } as unknown as Client, coverageReads }
}

const pay = (over: Partial<MarkPayment> = {}): MarkPayment => ({
  id: 'P1', human_payment_id: 'P-AA-0001', client_name: 'Green Sky Hospitality LLP', amount: 50000, remaining: 50000,
  payment_date: '2026-10-05', payment_mode: 'hdfc', proof_note: null, status: 'pending_approval', ...over,
})

describe('loadBankCoverage', () => {
  test('is the first and the last line date of each account, four reads and no payment', async () => {
    const { client, coverageReads } = countingClient()
    const coverage = await loadBankCoverage(client)
    assert.deepEqual(coverage, {
      hdfc: { first: '2026-08-01', last: '2026-10-19' },
      hdfc_sec: { first: '2026-09-01', last: '2026-10-30' },
    })
    assert.equal(coverageReads.length, 4)
  })

  test('an account with no statement yet has no coverage', async () => {
    const empty = { from: () => {
      const q: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'order']) q[m] = () => q
      q.limit = () => Promise.resolve({ data: [], error: null })
      return q
    } } as unknown as Client
    assert.deepEqual(await loadBankCoverage(empty), {})
  })
})

describe('loadBankState with the coverage handed on', () => {
  test('makes none of the four statement-date reads itself and returns the handed-on coverage', async () => {
    const { client, coverageReads } = countingClient()
    const handedOn = { hdfc: { first: '2026-01-01', last: '2026-02-01' } }
    const state = await loadBankState(client, [pay()], Promise.resolve(handedOn))
    assert.equal(coverageReads.length, 0)
    assert.deepEqual(state.coverage, handedOn)
  })

  test('a handed-on read that fails fails the state, as the four reads failing did', async () => {
    const { client } = countingClient()
    await assert.rejects(loadBankState(client, [pay()], Promise.reject(new Error('network'))), /network/)
  })

  test('with nothing handed on it still makes the four reads beside the others', async () => {
    const { client, coverageReads } = countingClient()
    const state = await loadBankState(client, [pay()])
    assert.equal(coverageReads.length, 4)
    assert.deepEqual(state.coverage.hdfc, { first: '2026-08-01', last: '2026-10-19' })
  })

  test('a list with nothing to look for makes no read at all, handed-on coverage or not', async () => {
    const { client, coverageReads } = countingClient()
    const state = await loadBankState(client, [pay({ payment_mode: 'cash' })], Promise.resolve({}))
    assert.equal(coverageReads.length, 0)
    assert.equal(state.marks.size, 0)
  })
})
