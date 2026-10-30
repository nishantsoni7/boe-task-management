/**
 * A PI WITH MANAGEMENT IS LOCKED FOR SALES, NOT FOR AN ADMIN (20270511000000).
 *
 * What this pins, reading the migration as text (no database, nothing written):
 *
 *   RESTATED, NOT REWRITTEN  each door has exactly the body of its earlier
 *                            definition but for the named lines, so no check it
 *                            made can have moved with the gate.
 *   THE OWNER RULE STAYS     can_edit_order_submission is not re-emitted.
 *   THE PAGE                 asks the one answer, and hands it to every editor.
 *   THE SAVE PLAN            sends one reason to every door, and the owner's calls
 *                            stay exactly as they were.
 *
 * The behaviour is proven against the real migration on a real Postgres by
 * supabase/tests/order_submission_admin_edit_under_review_pglite.mjs, and in a DOM
 * by src/components/orders/piAdminUnderReview.dom.test.tsx.
 */
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  PI_DOCUMENTS_REPLACED_REASON,
  filesToCarryForward,
  type PersistedDocumentSubmission,
} from './orderDocumentSubmissions'
import { orderDetailsForm, orderDetailsSavePlan, type OrderDetailsRow } from './salesOrderDetails'

const lf = (s: string) => s.replace(/\r\n/g, '\n')
const migration = (file: string) => lf(readFileSync(join(process.cwd(), 'supabase/migrations', file), 'utf8'))
const CHANGE = '20270511000000_order_submission_admin_edit_under_review.sql'
const SQL = migration(CHANGE)

function fn(sql: string, name: string): string[] {
  const start = sql.lastIndexOf(`create or replace function public.${name}(`)
  assert.ok(start >= 0, `${name} is not defined`)
  const end = sql.indexOf('\n$$;', sql.indexOf('as $$', start))
  return sql.slice(start, end + 4).split('\n')
}

/** The lines of `after` that `before` does not have, and the other way round. */
function diff(file: string, name: string) {
  const before = fn(migration(file), name)
  const after = fn(SQL, name)
  return { removed: before.filter(l => !after.includes(l)), added: after.filter(l => !before.includes(l)) }
}

const NOT_EDITABLE = '  if not public.can_edit_order_submission(p_submission_id) then'
const GATE_OR = [
  '  if not (public.can_edit_order_submission(p_submission_id)',
  '          or public.can_amend_order_submission_under_review(p_submission_id)) then',
]
const OWNER_OR = [
  '  v_is_owner := public.can_edit_order_submission(p_submission_id);',
  '  if not (v_is_owner or public.can_amend_order_submission_under_review(p_submission_id)) then',
]
const REASON = [
  '  -- An active admin changing a PI that is with management says why, as every',
  '  -- other door after submission asks.',
  '  if not v_is_owner then',
  "    v_reason := nullif(btrim(coalesce(p_reason, '')), '');",
  '    if v_reason is null then',
  "      raise exception 'ORDER_SUBMISSION_REASON_REQUIRED: editing a submitted PI needs a reason'",
  "        using errcode = 'P0001';",
  '    end if;',
  '    if length(v_reason) > 500 then',
  "      raise exception 'ORDER_SUBMISSION_REASON_TOO_LONG: the reason may be at most 500 characters'",
  '  end if;',
]
const ACTIVITY_NULL = "    p_submission_id, v_actor, 'internal_details_updated', v_sub.status, v_sub.status, null,"
const ACTIVITY_REASON = "    p_submission_id, v_actor, 'internal_details_updated', v_sub.status, v_sub.status, v_reason,"

const only = (lines: string[], allowed: string[]) => {
  const extra = lines.filter(l => !allowed.includes(l))
  assert.deepEqual(extra, [], 'a line changed that this change does not name')
}

describe('the four doors are restated, not rewritten', () => {
  test('the highlight changes only its gate', () => {
    const { removed, added } = diff('20270210000000_order_submission_highlight_remark.sql', 'set_order_submission_highlight_remark')
    assert.deepEqual(removed, ['  -- once it has an Order.', NOT_EDITABLE])
    only(added, ['  -- once it has an Order. An active admin also while it is with management.', ...GATE_OR])
  })

  test('the sample choice changes only its gate', () => {
    const { removed, added } = diff('20270320000000_order_submission_sample_type.sql', 'set_order_submission_sample_type')
    assert.deepEqual(removed, ['  -- once it has an Order — the Order has its own writer below.', NOT_EDITABLE])
    only(added, ['  -- once it has an Order — the Order has its own writer. An active admin also', '  -- while it is with management.', ...GATE_OR])
  })

  test('the salesperson door gains the gate and the reason, and nothing else', () => {
    const { removed, added } = diff('20270211000000_order_submission_sales_order_details.sql', 'set_order_submission_sales_details')
    assert.deepEqual(removed, ['  p_expected_version integer', NOT_EDITABLE, ACTIVITY_NULL])
    only(added, [
      '  p_expected_version integer,', '  p_reason           text default null',
      '  v_is_owner boolean;', '  v_reason  text;', ...OWNER_OR, ...REASON, ACTIVITY_REASON,
    ])
  })

  test('the dates and commission door gains the gate, the reason, and keeps the stamp for an admin', () => {
    const { removed, added } = diff('20270122000000_order_submission_internal_details.sql', 'save_order_submission_internal_details')
    assert.deepEqual(removed, [
      '  p_confirm          boolean',
      "  -- once it has an Order — exactly can_edit_order_submission's answer.",
      NOT_EDITABLE,
      '  -- confirms again before submitting; a confirm stamps it.',
      '    internal_details_confirmed_at   = case when v_stamp then now()   else null end,',
      '    internal_details_confirmed_by   = case when v_stamp then v_actor else null end,',
      ACTIVITY_NULL,
    ])
    only(added, [
      '  p_confirm          boolean,', '  p_reason           text default null',
      '  v_is_owner boolean;', '  v_reason   text;',
      "  -- once it has an Order — exactly can_edit_order_submission's answer. An",
      '  -- active admin also while it is with management.',
      ...OWNER_OR, ...REASON,
      "  -- confirms again before submitting; a confirm stamps it. An admin's change to",
      "  -- a PI with management leaves Sales' confirmation as it stands: the activity",
      '  -- trail is the record there, as the guard above this door already holds.',
      '    internal_details_confirmed_at   = case when v_stamp then now()',
      '                                           when v_is_owner then null',
      '                                           else internal_details_confirmed_at end,',
      '    internal_details_confirmed_by   = case when v_stamp then v_actor',
      '                                           else internal_details_confirmed_by end,',
      ACTIVITY_REASON,
    ])
  })
})

describe('the rule itself', () => {
  test('the owner rule is not re-emitted', () => {
    assert.ok(!SQL.includes('create or replace function public.can_edit_order_submission('))
  })

  test('the new authority ends the moment the PI leaves management', () => {
    const body = fn(SQL, 'can_amend_order_submission_under_review').join('\n')
    assert.match(body, /can_admin_edit_order_submission\(p_submission_id\)/)
    assert.match(body, /s\.status = 'submitted'/)
    assert.match(body, /s\.order_id is null/)
  })

  test('the two old signatures are dropped, so exactly one of each door exists', () => {
    assert.ok(SQL.includes('drop function if exists public.set_order_submission_sales_details(uuid, uuid, text, integer);'))
    assert.ok(SQL.includes('drop function if exists public.save_order_submission_internal_details(uuid, jsonb, integer, boolean);'))
  })

  test('the screen and the database say the same words about a replaced set', () => {
    assert.equal(SQL.split(PI_DOCUMENTS_REPLACED_REASON).length - 1, 2)
  })
})

describe('what a returned PI offers again', () => {
  const FILES = [{ id: 'f', category: 'client_po', storage_path: 'p', file_name: 'n', mime_type: '', size_bytes: 1 }]
  const set = (reason: string) => ({ admin_reason: reason, files: FILES }) as unknown as PersistedDocumentSubmission

  test('the set its return sent back', () => {
    assert.deepEqual(filesToCarryForward(set('PI returned for changes: fix it')), FILES)
  })

  test('not a set an admin took off it: removed files stay removed', () => {
    assert.deepEqual(filesToCarryForward(set(PI_DOCUMENTS_REPLACED_REASON)), [])
  })

  test('nothing when there is none', () => {
    assert.deepEqual(filesToCarryForward(undefined), [])
  })
})

describe('one reason, every door', () => {
  const row = {
    status: 'submitted', order_confirmation_date: '2026-10-20', due_date: '2026-12-10', fabric_responsibility: 'boe',
    middleman_commission: 'no', billing_percentage: 100, lead_source: 'website', payment_terms: 'old',
  } as unknown as OrderDetailsRow
  const changed = {
    ...orderDetailsForm(row), lead_source: 'reference', fabric_responsibility: 'client', payment_terms: 'new',
    billing_percentage: '90', due_date: '2026-12-20',
  } as ReturnType<typeof orderDetailsForm>

  test('an admin\'s reason reaches all five', () => {
    const plan = orderDetailsSavePlan(row, changed, 'Client asked')
    assert.equal(plan.length, 5)
    for (const step of plan) assert.equal(step.args.p_reason, 'Client asked', step.rpc)
  })

  test('the owner\'s calls are as they were', () => {
    const plan = orderDetailsSavePlan(row, changed)
    const by = (rpc: string) => plan.find(s => s.rpc === rpc)?.args ?? {}
    assert.ok(!('p_reason' in by('set_order_submission_sales_details')))
    assert.ok(!('p_reason' in by('save_order_submission_internal_details')))
    assert.equal(by('update_order_submission_pi_terms').p_reason, null)
    assert.equal(by('update_order_submission_schedule_terms').p_reason, null)
    assert.equal(by('set_order_submission_billing_percentage').p_reason, null)
  })
})

describe('the page hands one answer to every editor', () => {
  const page = lf(readFileSync(join(process.cwd(), 'src/app/orders/drafts/[submissionId]/page.tsx'), 'utf8'))

  test('the answer is the admin rule on a PI with management, no role read', () => {
    assert.ok(page.includes('const adminUnderReview = isLocked && canAdminAmend && !piIsOrder'))
    assert.ok(page.includes('const lockedForViewer = isLocked && !adminUnderReview'))
  })

  test('client details and internal details open for it, and stay locked for everybody else', () => {
    assert.equal(page.split('canEdit={canEditDetails}').length - 1, 2)
    assert.equal(page.split('locked={lockedForViewer}').length - 1, 2)
    assert.ok(page.includes('requireReason={adminUnderReview}'))
  })

  test('supporting details open for it', () => {
    assert.ok(page.includes('canAmend={adminUnderReview}'))
  })

  test('the notice says who it is locked for', () => {
    assert.ok(page.includes('title={adminUnderReview ? PI_LOCKED_FOR_SALES_TITLE : PI_LOCKED_TITLE}'))
  })
})
