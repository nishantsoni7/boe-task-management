import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { NormalizedLine, PiDiff } from './piEdit'
import {
  canWithdrawRevision, describeWithdrawFailure, revisionChangeRows, revisionValue, withdrawBlockedNote, withdrawNote,
} from './piRevisionWithdraw'

const SQL = readFileSync(join(process.cwd(), 'supabase', 'migrations', '20271017000000_order_submission_pi_withdraw.sql'), 'utf8')
const section = (name: string) => {
  const at = SQL.toLowerCase().indexOf(`create or replace function public.${name}(`)
  assert.ok(at >= 0, `${name} is defined`)
  return SQL.slice(at, SQL.indexOf('$$;', SQL.indexOf('$$', at) + 2))
}

describe('the migration keeps its promises (owner, 14 Dec 2026)', () => {
  test('no advance hold is opened any more, and holds stuck on aligned Orders are retired', () => {
    assert.match(section('order_advance_hold_recheck'), /return false;/)
    assert.match(SQL, /resolution in \('realigned', ?'retired'\)/i)
    assert.match(SQL, /production_alignment = 'aligned'/)
  })
  test('a flag on a version Operations never accepted does not take the Order off the ERP', () => {
    assert.match(section('decide_order_operations_handoff'), /if v_withdraw then\s+perform public\.order_operations_handoff_set_alignment/)
  })
  test('the withdraw is for approvers only, refuses an accepted version, and leaves a record', () => {
    const fn = section('withdraw_order_pi_revision')
    assert.match(fn, /user_holds_permission\(v_actor, 'orders', 'approve_order'\)/)
    for (const code of ['ORDER_PI_WITHDRAW_ALREADY_ACCEPTED', 'ORDER_PI_WITHDRAW_OTHER_OPEN', 'ORDER_PI_WITHDRAW_DISPATCH_PLANNED',
      'ORDER_PI_WITHDRAW_COMMENT_REQUIRED', 'ORDER_PI_WITHDRAW_ORDER_CLOSED']) assert.ok(fn.includes(code), code)
    assert.match(fn, /'pi_revision_withdrawn'/)
    assert.match(fn, /order_operations_review_requested/)
    assert.doesNotMatch(fn, /production_alignment\s*=/, 'the ERP status is never written by the withdraw')
    assert.match(SQL, /grant\s+execute on function public\.withdraw_order_pi_revision\(uuid, boolean, text\) to authenticated/i)
    assert.match(SQL, /revoke\s+execute on function public\.withdraw_order_pi_revision\(uuid, boolean, text\) from public, anon/i)
  })
})

describe('who is offered the two buttons', () => {
  const ok = { mayApproveRevision: true, viewingAs: false, orderStatus: 'running', liveVersionNumber: 2, liveHandoffStatus: 'awaiting' }
  test('an approver, on a revision Operations has not accepted', () => {
    assert.equal(canWithdrawRevision(ok), true)
    assert.equal(canWithdrawRevision({ ...ok, liveHandoffStatus: 'clarification_needed' }), true)
  })
  test('nobody else, and never V1, an accepted version, a closed Order or under View As', () => {
    assert.equal(canWithdrawRevision({ ...ok, mayApproveRevision: false }), false)
    assert.equal(canWithdrawRevision({ ...ok, viewingAs: true }), false)
    assert.equal(canWithdrawRevision({ ...ok, liveVersionNumber: 1 }), false)
    assert.equal(canWithdrawRevision({ ...ok, liveHandoffStatus: 'accepted' }), false)
    assert.equal(canWithdrawRevision({ ...ok, orderStatus: 'dispatched' }), false)
    assert.equal(canWithdrawRevision({ ...ok, orderStatus: 'cancelled' }), false)
  })
  test('the dialog says what happens to each side', () => {
    assert.match(withdrawNote('withdraw', 2, 1), /PI V1 becomes the PI in force again.*ERP and production status do not change.*waits for your decision/)
    assert.match(withdrawNote('to_sales', 2, 1), /goes back to the salesperson/)
  })
  test('while a later in-app revision waits, only "Withdraw request" works (owner, 29 Dec 2026)', () => {
    const v4 = { version: 4, edited: true }
    assert.equal(withdrawBlockedNote('withdraw', v4, null), null)
    assert.equal(withdrawBlockedNote('withdraw', v4, { version: 5, mergeable: true }), null)
    assert.match(withdrawBlockedNote('to_sales', v4, { version: 5, mergeable: true }) ?? '', /Send V5 back to Sales instead/)
    assert.match(withdrawBlockedNote('withdraw', v4, { version: 5, mergeable: false }) ?? '', /Decide it first/)
    assert.match(withdrawBlockedNote('withdraw', { version: 4, edited: false }, { version: 5, mergeable: true }) ?? '', /Decide it first/)
    assert.match(withdrawNote('withdraw', 4, 2, 5), /PI V2 becomes the PI in force again.*PI V5 still waits for your decision and carries PI V4's changes too/)
    assert.doesNotMatch(withdrawNote('withdraw', 4, 2, 5), /V4 waits/)
  })
  test("the database's refusal is read in words", () => {
    assert.equal(describeWithdrawFailure('ORDER_PI_WITHDRAW_ALREADY_ACCEPTED: operations has already accepted PI V2; it can no longer be withdrawn'),
      'Operations has already accepted PI V2; it can no longer be withdrawn')
    assert.match(describeWithdrawFailure('Could not find the function public.withdraw_order_pi_revision'), /database update/)
    assert.match(describeWithdrawFailure(null), /Nothing was changed/)
  })
})

describe('the change list asked of Operations', () => {
  const line = (over: Partial<NormalizedLine>): NormalizedLine => ({
    id: 'x', name: 'Lounge chair', code: '', description: '', dimensions: '', material: '', customization: '',
    quantity: 4, rate: 6450, total: 25800, photo: null, pictures: [], pictureNotes: [], ...over,
  } as NormalizedLine)
  const diff: PiDiff = {
    changed: [{ id: 'a', name: 'Dining chair', quantityDelta: 6, rateDelta: null, totalDelta: 38700, photoChanged: false, changes: [
      { label: 'Quantity', before: '24', after: '30' },
      { label: 'Price', before: '6450', after: '6200' },
      { label: 'Line total', before: '154800', after: '186000' },
    ] }],
    added: [line({ id: 'b', name: 'Bar stool' })],
    removed: [line({ id: 'c', name: 'Side table', quantity: 2, rate: 3000 })],
    fields: [
      { key: 'grand_total', label: 'Grand total', before: '1', after: '2' },
      { key: 'transportation_text', label: 'Transport', before: '', after: 'Extra, at actuals' },
    ],
    grandTotalDelta: 1,
  }
  test('one row per change: product, what changed, what it was, what it is now', () => {
    assert.deepEqual(revisionChangeRows(diff, 1).map(r => [r.product, r.what, r.was, r.now]), [
      ['Dining chair', 'Quantity', '24', '30'],
      ['Dining chair', 'Price', '₹6,450', '₹6,200'],
      ['Bar stool', 'New product', 'Not in PI V1', '4 × ₹6,450'],
      ['Side table', 'Removed', '2 × ₹3,000', 'Removed'],
      ['Whole PI', 'Transport', '—', 'Extra, at actuals'],
    ])
  })
  test('a cleared detail says Removed, and a replaced photo says which is which', () => {
    const changed = [{ ...diff.changed[0], changes: [
      { label: 'Customization', before: 'Brass-coated SS inlay.', after: '' },
      { label: 'Photo', before: 'Photo', after: 'New photo' },
      { label: 'Customization pictures', before: '0', after: '2' },
    ] }]
    assert.deepEqual(revisionChangeRows({ ...diff, changed, added: [], removed: [], fields: [] }, 2).map(r => [r.was, r.now]),
      [['Brass-coated SS inlay.', 'Removed'], ['Previous photo', 'New photo'], ['None', '2 pictures']])
  })
  test('the Order value, before and after', () => {
    assert.deepEqual(revisionValue(2192145, 2147305), { was: '₹21,92,145', now: '₹21,47,305', delta: '−₹44,840' })
    assert.equal(revisionValue(500, 500)?.delta, null)
    assert.equal(revisionValue(null, 500), null)
  })
})
