/**
 * "Already in the bank" (20271021000000): the helpers the PI page uses, and the migration's
 * own promises read from its text. The behaviour of the two doors was rehearsed on the live
 * database inside a rolled-back transaction (PR notes); these tests keep the text honest.
 *
 * Run: npm run test:file -- src/lib/finance/bankMoneyClaim.test.ts
 */
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  bankMoneyClaimedNotice,
  bankMoneyErrorMessage,
  bankMoneyStartQuery,
  canSearchBankMoney,
  claimBankMoney,
  describeBankMoneyRow,
  searchBankMoney,
  type BankMoneyRow,
} from './bankMoneyClaim'

const MIGRATION = 'supabase/migrations/20271021000000_add_payment_find_bank_money.sql'
const sql = readFileSync(MIGRATION, 'utf8').replace(/\r\n/g, '\n')
const lf = (path: string) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n')

function fakeClient(reply: { data?: unknown; error?: { message: string } | null }) {
  const calls: { fn: string; args: Record<string, unknown> }[] = []
  return {
    calls,
    rpc: async (fn: string, args: Record<string, unknown>) => { calls.push({ fn, args }); return { data: reply.data ?? null, error: reply.error ?? null } },
  }
}

describe('bankMoneyClaim helpers', () => {
  test('the search starts on the first real word of the client name', () => {
    assert.equal(bankMoneyStartQuery('Isprout Business Centres Pvt Ltd'), 'Isprout')
    assert.equal(bankMoneyStartQuery('M/s. Sharma Interiors'), 'Sharma')
    assert.equal(bankMoneyStartQuery('The  Pvt Ltd'), '')
    assert.equal(bankMoneyStartQuery(null), '')
  })

  test('a query needs two characters that are not spaces or commas', () => {
    assert.equal(canSearchBankMoney(' a '), false)
    assert.equal(canSearchBankMoney('₹ ,'), false)
    assert.equal(canSearchBankMoney('24,000'), true)
  })

  test('search: one call to find_bank_money; nothing asked for a short query; null on failure', async () => {
    const ok = fakeClient({ data: [] })
    assert.deepEqual(await searchBankMoney(ok, 'pi-1', '  Isprout '), [])
    assert.deepEqual(ok.calls, [{ fn: 'find_bank_money', args: { p_submission_id: 'pi-1', p_query: 'Isprout' } }])
    const none = fakeClient({ data: [] })
    assert.deepEqual(await searchBankMoney(none, 'pi-1', 'a'), [])
    assert.equal(none.calls.length, 0)
    assert.equal(await searchBankMoney(fakeClient({ error: { message: 'boom' } }), 'pi-1', 'Isprout'), null)
  })

  test('claim names exactly one of the credit or the payment', async () => {
    const c = fakeClient({ data: { payment_request_id: 'p', payment_number: 'P-AA-0121', request_number: 'PAY-REQ-2026-0140', amount: 24000, kind: 'credit', was_verified: false } })
    const r = await claimBankMoney(c, 'pi-1', { kind: 'credit', id: 'line-1' })
    assert.deepEqual(c.calls[0], { fn: 'claim_bank_money', args: { p_submission_id: 'pi-1', p_payment_id: null, p_line_id: 'line-1' } })
    assert.equal(r.ok, true)
    if (r.ok) {
      assert.equal(r.paymentNumber, 'P-AA-0121')
      assert.equal(bankMoneyClaimedNotice(r), 'P-AA-0121 (₹24,000.00) is now on this PI. It counts once Finance confirms it.')
    }
    const p = fakeClient({ data: {} })
    await claimBankMoney(p, 'pi-1', { kind: 'payment', id: 'pay-1' })
    assert.deepEqual(p.calls[0].args, { p_submission_id: 'pi-1', p_payment_id: 'pay-1', p_line_id: null })
  })

  test('every refusal becomes a fixed sentence; database text never reaches the screen', async () => {
    const r = await claimBankMoney(fakeClient({ error: { message: 'BANK_LINE_ALREADY_LINKED: this credit is already linked to a payment.' } }), 'pi-1', { kind: 'credit', id: 'x' })
    assert.deepEqual(r, { ok: false, message: 'Someone has just put this money on a payment. Search again.' })
    assert.equal(bankMoneyErrorMessage('BANK_PAYMENT_POSSIBLE_DUPLICATE: this may already be recorded as P-AA-0100.'),
      'This client already has a payment of this amount recorded around that date. Ask Finance to match it to this credit instead.')
    assert.equal(bankMoneyErrorMessage('relation "x" does not exist'), 'Could not put this money on the PI. Please try again.')
    // Every code the door raises has its own sentence.
    const claimBody = sql.slice(sql.indexOf('create or replace function public.claim_bank_money'))
    for (const code of claimBody.match(/raise exception '([A-Z_]+):/g)!.map(m => m.slice(17, -1))) {
      assert.notEqual(bankMoneyErrorMessage(code + ': x'), 'Could not put this money on the PI. Please try again.', code)
    }
  })

  test('a row reads Date, Paid by, Account, UTR, Amount and says what it is', () => {
    const row: BankMoneyRow = { kind: 'payment', id: 'p', payment_date: '2026-10-05', amount: 50000, account: 'paytm', payer: null, utr: null, payment_number: 'P-AA-0028', status: 'pending_approval', verified: false }
    assert.deepEqual(describeBankMoneyRow(row), {
      date: '5 Oct 2026', payer: 'No bank details recorded', account: 'Paytm', utr: null, amount: '₹50,000.00', tag: 'Not identified payment P-AA-0028',
    })
  })
})

describe('20271021000000 — the migration', () => {
  test('both doors are the PI payment door, open when signed in, closed signed out', () => {
    for (const fn of ['find_bank_money(uuid, text)', 'claim_bank_money(uuid, uuid, uuid)']) {
      assert.ok(sql.includes(`revoke all on function public.${fn} from public, anon;`), fn)
      assert.ok(sql.includes(`grant execute on function public.${fn} to authenticated;`), fn)
    }
    assert.equal(sql.split("perform public.assert_finance_payment_door('record_pi_submission_payment', p_submission_id);").length - 1, 2)
    assert.ok(sql.includes('revoke execute on function public.in_bank_money_claim(uuid) from public, anon, authenticated;'))
  })

  test('the search returns at most 20 rows from the last 12 months, never a marked or linked credit', () => {
    assert.match(sql, /limit 20\n/)
    assert.match(sql, /v_since  date := current_date - 365;/)
    assert.match(sql, /and l\.classification is null/)
    assert.match(sql, /not exists \(select 1 from public\.bank_line_payment_links k\n\s+where k\.line_id = l\.id and k\.unlinked_at is null\)/)
    assert.match(sql, /and p\.client_name is null/)
  })

  test('the claim locks the PI before the credit or the payment', () => {
    const body = sql.slice(sql.indexOf('create or replace function public.claim_bank_money'))
    const pi = body.indexOf('from public.order_submissions where id = p_submission_id for update')
    assert.ok(pi > 0)
    assert.ok(body.indexOf('from public.bank_statement_lines where id = p_line_id for update') > pi)
    assert.ok(body.indexOf('from public.finance_payment_requests where id = p_payment_id for update') > pi)
  })

  test('verified money goes back to waiting only inside the flag, which is cleared at once', () => {
    assert.match(sql, /perform set_config\('boe\.bank_money_claim', p_payment_id::text, true\);\n\s+update public\.finance_payment_requests\n\s+set status     = 'pending_approval',\n\s+updated_at = now\(\)\n\s+where id = p_payment_id;\n\s+perform set_config\('boe\.bank_money_claim', '', true\);/)
  })

  test('the two guards are their latest bodies with ONE line changed each', () => {
    const between = (txt: string, start: string, end = '\n$$;') => {
      const i = txt.indexOf(start)
      assert.ok(i >= 0, start)
      return txt.slice(i, txt.indexOf(end, i) + end.length)
    }
    const ga = 'create or replace function public.finance_payment_requests_guard_approved()'
    const gd = 'create or replace function public.finance_payment_requests_guard_decision_status()'
    const oldA = between(lf('supabase/migrations/20260901000000_finance_orders_permission_enforcement.sql'), ga)
    const oldD = between(lf('supabase/migrations/20261211000000_finance_payment_decisions_belong_to_verifiers.sql'), gd)
    const newA = between(sql, ga)
    const newD = between(sql, gd)
    assert.equal(newA, oldA.replace('     or new.status             is distinct from old.status\n',
      '     -- 20271021000000: claim_bank_money may send THIS payment back to waiting, nothing else.\n' +
      "     or (new.status is distinct from old.status\n         and not (public.in_bank_money_claim(old.id) and new.status = 'pending_approval'))\n"))
    assert.equal(newD, oldD.replace('    elsif v_was_verified and not v_is_verified then\n',
      '    -- 20271021000000: claim_bank_money may send THIS payment back to waiting.\n' +
      "    elsif v_was_verified and not v_is_verified\n          and not (public.in_bank_money_claim(old.id) and new.status = 'pending_approval') then\n"))
  })
})
