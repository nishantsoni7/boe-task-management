// Moving a pending HDFC payment between the two HDFC accounts, from the bank match
// window (20270905000000). The behaviour is the database's:
// supabase/tests/finance_switch_payment_bank_account_pglite.mjs runs the real
// migration. These pins keep the edges of the rule, the page's part in it and the
// words a refusal is told in from drifting apart.
//
// Run: npm run test:file -- src/lib/finance/switchPaymentBankAccount.test.ts

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { bankVerifyRefusal } from './bankMarks'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8').replace(/\r\n/g, '\n')
const SQL = read('supabase/migrations/20270905000000_finance_switch_payment_bank_account.sql')
const PREVIOUS = read('supabase/migrations/20270701000000_finance_confirmed_payments_order_search.sql')

/** The event names inside the LAST `check (event_type in (...))` of a migration. */
const events = (sql: string) => {
  const all = [...sql.matchAll(/check \(event_type in \(([\s\S]*?)\)\);/g)]
  assert.ok(all.length > 0, 'an event list must be there')
  return [...all[all.length - 1][1].matchAll(/'([a-z_]+)'/g)].map(m => m[1])
}

describe('the door', () => {
  test('it asks for the bank window’s own access AND the verifier’s, and for nothing else', () => {
    assert.ok(SQL.includes('v_actor := public.assert_bank_reconcile_door();'))
    assert.ok(SQL.includes("actor_has_module_permission('finance', 'approve')"))
  })

  test('only the two HDFC accounts, only on a payment still waiting for Finance, on a locked row', () => {
    assert.ok(SQL.includes("p_account not in ('hdfc', 'hdfc_sec')"))
    assert.ok(SQL.includes("v_pay.payment_mode not in ('hdfc', 'hdfc_sec')"))
    assert.ok(SQL.includes("v_pay.status <> 'pending_approval'"))
    assert.ok(/from public\.finance_payment_requests where id = p_payment_id for update;/.test(SQL))
  })

  test('it changes payment_mode and the time, and nothing else on the payment', () => {
    const set = SQL.match(/update public\.finance_payment_requests\s+set([\s\S]*?)where/)?.[1] ?? ''
    assert.deepEqual([...set.matchAll(/(\w+)\s*=/g)].map(m => m[1]), ['payment_mode', 'updated_at'])
    assert.equal([...SQL.matchAll(/update public\./g)].length, 1, 'one update, on the payment')
  })

  test('a link in the account it would leave stops it; a link already where it is going does not', () => {
    assert.ok(/join public\.bank_statement_lines l on l\.id = k\.line_id[\s\S]*?k\.unlinked_at is null and l\.account <> p_account/.test(SQL))
    assert.ok(SQL.includes('BANK_PAYMENT_HAS_LINKS'))
  })

  test('already there is a quiet no-op: it answers before it writes anything, so no history line', () => {
    assert.ok(SQL.indexOf("'changed', false") > 0)
    assert.ok(SQL.indexOf("'changed', false") < SQL.indexOf('update public.finance_payment_requests'))
    assert.ok(SQL.indexOf("'changed', false") < SQL.indexOf('insert into public.finance_payment_request_activity_log'))
  })

  test('it is callable by a signed-in person only', () => {
    assert.ok(SQL.includes('revoke all on function public.switch_payment_bank_account(uuid, text) from public, anon;'))
    assert.ok(SQL.includes('grant execute on function public.switch_payment_bank_account(uuid, text) to authenticated;'))
    assert.ok(SQL.includes('set search_path = public, pg_temp'))
  })
})

describe('the history', () => {
  test('its event list is the full earlier list plus one, so no earlier event can fail to save', () => {
    assert.deepEqual(events(SQL), [...events(PREVIOUS), 'payment_account_changed'])
  })

  test('the change is written with who did it and both accounts', () => {
    assert.ok(/'payment_account_changed',\s+jsonb_build_object\('from_account', v_pay\.payment_mode, 'to_account', p_account\)/.test(SQL))
  })
})

describe('the page', () => {
  test('the Payment Requests page puts the new account on its copy and reads the bank again, window open', () => {
    const page = read('src/app/finance/page.tsx')
    const block = page.match(/onAccountChanged=\{account => \{([\s\S]*?)\n {14}\}\}/)?.[1] ?? ''
    assert.ok(block.includes('setDetailMark(null)'), 'no stale suggestion drawn against the new account')
    assert.ok(block.includes('payment_mode: account'))
    assert.ok(block.includes('refreshAfterMutation()'))
    assert.ok(!block.includes('setDetailRequest(null)'), 'the window stays open')
  })

  test('the Bank check pending list, whose payments are already verified, is not given the move', () => {
    assert.ok(!read('src/app/finance/bankCheckPending.tsx').includes('onAccountChanged'))
  })
})

describe('what a refusal says', () => {
  test('a link left behind, and a payment that is no longer waiting, each have a sentence', () => {
    assert.match(bankVerifyRefusal('BANK_PAYMENT_HAS_LINKS: x') ?? '', /Unlink that credit on Bank Statements first/)
    assert.match(bankVerifyRefusal('BANK_PAYMENT_NOT_PENDING: x') ?? '', /no longer waiting for Finance/)
  })
})
