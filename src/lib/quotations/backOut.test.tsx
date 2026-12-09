/**
 * THE CLIENT BACKS OUT (owner, 2026-12-08, decision 4): deleting a PI made from a quotation reopens the quotation (the
 * database, 20271003000000, executed in supabase/tests/quotations_pglite.mjs) and asks where the lead goes. The reads,
 * the moves, the words and the two dialogs, drawn from the real components.
 *
 * Run:
 *   npm run test:file -- src/lib/quotations/backOut.test.tsx
 */

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import '@/lib/testing/cssModuleStub'
import { renderToStaticMarkup } from 'react-dom/server'
import { BackOutDialog } from '@/components/salesLeads/BackOutDialog'
import { PiDeleteConfirmModal } from '@/components/orders/piReviewModals'
import type { createClient } from '@/lib/supabase/client'
import { asksWhereLeadGoes, backOutDone, backOutNotice, moveAfterBackOut, readBackOut, type BackOutContext, type BackOutLead } from './backOut'

type Supabase = ReturnType<typeof createClient>
type Answer = { data: unknown; error: unknown }
const fake = (answers: Record<string, Answer | (() => Answer)>, calls: [string, unknown][] = []) =>
  ({
    rpc: (name: string, args: unknown) => {
      calls.push([name, args])
      const a = answers[name]
      return Promise.resolve(typeof a === 'function' ? a() : a ?? { data: null, error: { message: 'not stubbed' } })
    },
  }) as unknown as Supabase

const LEAD = { id: 'l1', lead_no: 7, name: 'Hotel Aravali', stage: 'converted', holder_name: 'Mohit', dead_reason: null, next_step: null, next_due_on: null, may_work: true, last_logged_at: null }
const ctx = (lead: Partial<BackOutLead> | null = {}): BackOutContext => ({
  quotationId: 'q1', quoteNo: 'QT-NS-01018', lead: lead && { id: 'l1', name: 'Hotel Aravali', stage: 'converted', mayWork: true, ...lead },
})
const asked = ctx() as BackOutContext & { lead: BackOutLead }
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
const src = (path: string) => readFileSync(path, 'utf8')

describe('what is read before the delete', () => {
  test('the quotation of the PI, then its lead', async () => {
    const calls: [string, unknown][] = []
    const s = fake({
      quotation_for_pi: { data: { id: 'q1', quote_no: 'QT-NS-01018', version_no: 3 }, error: null },
      quotation_lead_info: { data: { sales_open: true, linked: true, lead: LEAD, suggest: null, version_no: 3, value: 1 }, error: null },
    }, calls)
    assert.deepEqual(await readBackOut(s, 'pi1'), ctx())
    assert.deepEqual(calls, [['quotation_for_pi', { p_submission_id: 'pi1' }], ['quotation_lead_info', { p_id: 'q1' }]])
  })

  test('not made from a quotation, or not visible: nothing to say and nothing to ask', async () => {
    assert.equal(await readBackOut(fake({ quotation_for_pi: { data: null, error: null } }), 'pi1'), null)
    assert.equal(await readBackOut(fake({ quotation_for_pi: { data: null, error: { code: 'PGRST202', message: 'missing' } } }), 'pi1'), null)
    assert.equal(await readBackOut(fake({ quotation_for_pi: { data: { id: 7 }, error: null } }), 'pi1'), null)
  })

  test('a lead that cannot be read (no Sales access, or the read fails) still lets the delete go on', async () => {
    const q = { quotation_for_pi: { data: { id: 'q1', quote_no: 'QT-NS-01018' }, error: null } }
    assert.deepEqual(await readBackOut(fake({ ...q, quotation_lead_info: { data: { lead: null }, error: null } }), 'pi1'), ctx(null))
    assert.deepEqual(await readBackOut(fake({ ...q, quotation_lead_info: { data: null, error: { message: 'boom' } } }), 'pi1'), ctx(null))
  })
})

describe('the words', () => {
  test('the delete dialog says what happens to the quotation', () => {
    assert.equal(backOutNotice(ctx()), 'Made from quotation QT-NS-01018. Deleting it opens QT-NS-01018 again, so it can be changed and made into a PI later.')
  })

  test('the lead is asked about only while it is Converted and the reader may move it', () => {
    assert.equal(asksWhereLeadGoes(ctx()), true)
    assert.equal(asksWhereLeadGoes(ctx({ stage: 'negotiation' })), false)
    assert.equal(asksWhereLeadGoes(ctx({ mayWork: false })), false)
    assert.equal(asksWhereLeadGoes(ctx(null)), false)
    assert.equal(asksWhereLeadGoes(null), false)
  })

  test('when nothing is asked, the success line still says the quotation is open again', () => {
    assert.equal(backOutDone(ctx(), 'The PI was deleted.'), 'The PI was deleted. QT-NS-01018 is open again.')
    assert.equal(backOutDone(null, 'The PI was deleted.'), 'The PI was deleted.')
  })
})

describe('moving the lead', () => {
  test('back to Negotiation: the lead\'s own door, from Converted, with a next step; the quotation is left open', async () => {
    const calls: [string, unknown][] = []
    const said = await moveAfterBackOut(fake({ move_sales_lead: { data: { status: 'moved' }, error: null } }, calls), asked, { to: 'negotiation' })
    assert.equal(said, 'Hotel Aravali is back in Negotiation, and QT-NS-01018 is open again.')
    assert.deepEqual(calls.map(c => c[0]), ['move_sales_lead'])
    assert.deepEqual(calls[0][1], { p_id: 'l1', p_to: 'negotiation', p_expected_from: 'converted', p_reason: null, p_note: null, p_next_step: 'Talk to the client again', p_next_due: null })
  })

  test('Dead: the lead with its reason, then the quotation Lost with the same reason', async () => {
    const calls: [string, unknown][] = []
    const said = await moveAfterBackOut(fake({ move_sales_lead: { data: { status: 'moved' }, error: null }, quotation_set_status: { data: 'lost', error: null } }, calls),
      asked, { to: 'dead', reason: 'price_too_high', note: '' })
    assert.equal(said, 'Hotel Aravali is now Dead, and QT-NS-01018 is marked Lost.')
    assert.deepEqual(calls.map(c => c[0]), ['move_sales_lead', 'quotation_set_status'])
    assert.equal((calls[0][1] as { p_reason: string }).p_reason, 'price_too_high')
    assert.deepEqual(calls[1][1], { p_id: 'q1', p_status: 'lost', p_note: '', p_reason: 'price_too_high' })
  })

  test('a lead that could not move changes nothing else and says why; a quotation that could not be marked Lost is named', async () => {
    const calls: [string, unknown][] = []
    await assert.rejects(moveAfterBackOut(fake({ move_sales_lead: { data: null, error: { message: 'SALES_CHANGED: This lead has moved since you opened it.' } } }, calls),
      asked, { to: 'dead', reason: 'other', note: 'Budget cut' }), /moved since you opened it/)
    assert.deepEqual(calls.map(c => c[0]), ['move_sales_lead'])
    const said = await moveAfterBackOut(fake({ move_sales_lead: { data: { status: 'moved' }, error: null }, quotation_set_status: { data: null, error: { message: 'QUOTATIONS_FORBIDDEN' } } }),
      asked, { to: 'dead', reason: 'not_responding', note: '' })
    assert.equal(said, 'Hotel Aravali is now Dead. QT-NS-01018 could not be marked Lost: open it and mark it Lost.')
  })
})

describe('drawn', () => {
  const noop = () => {}

  test('"Where does the lead go now?": Negotiation first and picked, Dead beside it, Decide later', () => {
    const html = renderToStaticMarkup(<BackOutDialog ctx={asked} busy={false} error="" onLater={noop} onMove={noop} />)
    const t = text(html)
    assert.ok(t.startsWith('Where does the lead go now? The PI draft is deleted and QT-NS-01018 is open again. Hotel Aravali is still marked Converted.'), t)
    assert.ok(t.indexOf('Back to Negotiation') < t.indexOf('Dead The client is not going ahead. QT-NS-01018 is marked Lost'))
    assert.equal((html.match(/checked=""/g) ?? []).length, 1)
    assert.ok(t.endsWith('Decide later Move to Negotiation'))
    assert.ok(!t.includes('Price too high'), 'the reasons show only once Dead is picked')
  })

  test('busy and a refusal', () => {
    const t = text(renderToStaticMarkup(<BackOutDialog ctx={asked} busy error="This lead has moved since you opened it." onLater={noop} onMove={noop} />))
    assert.ok(t.includes('This lead has moved since you opened it.'))
    assert.ok(t.endsWith('Decide later Saving…'))
  })

  test('the delete dialog draws the quotation line only when there is one', () => {
    const draw = (notice?: string | null) => renderToStaticMarkup(
      <PiDeleteConfirmModal client="Hotel Aravali" status="draft" deleting={false} failure={null} onCancel={noop} onConfirm={noop} notice={notice} />)
    assert.ok(text(draw(backOutNotice(ctx()))).includes('Made from quotation QT-NS-01018.'))
    assert.ok(!draw(null).includes('data-back-out-notice'))
    assert.ok(!draw().includes('data-back-out-notice'))
  })
})

describe('wired into PI Drafts', () => {
  const page = src('src/app/orders/drafts/page.tsx')

  test('read when the delete dialog opens, used only for that PI', () => {
    assert.ok(page.includes('void readBackOut(supabase, pendingId)'))
    assert.ok(page.includes('const ctx = backOut?.id === entry.id ? backOut.ctx : null'))
    assert.ok(page.includes('notice={backOut?.id === pendingDelete.id && backOut.ctx ? backOutNotice(backOut.ctx) : null}'))
  })

  test('after the delete: ask about a Converted lead, otherwise say the quotation is open again', () => {
    assert.ok(page.includes("if (asksWhereLeadGoes(ctx)) { setMoveError(''); setAskLead(ctx) } else setDeleted(backOutDone(ctx, DELETE_PI_SUCCESS))"))
    assert.ok(page.includes('<BackOutDialog ctx={askLead}'))
  })
})

describe('the database part (20271003000000)', () => {
  const sql = src('supabase/migrations/20271003000000_quotation_reopens_when_pi_deleted.sql')
  const code = sql.replace(/--.*$/gm, '')

  test('one trigger before a PI is deleted, reopening only a Confirmed quotation as Negotiating', () => {
    assert.match(code, /before delete on public\.order_submissions\s+for each row execute function public\.quotation_reopen_when_pi_deleted\(\)/)
    assert.match(code, /set status = 'negotiating', pi_submission_id = null, pi_linked_at = null\s+where pi_submission_id = old\.id and status = 'confirmed'/)
    assert.ok(code.includes('return old;'))
  })

  test('it can never stop a deletion, and clients cannot call it', () => {
    assert.match(code, /exception when others then\s+raise warning/)
    assert.ok(code.includes('revoke all on function public.quotation_reopen_when_pi_deleted() from public, anon, authenticated;'))
  })

  test('nothing else: no table, column, policy or grant change, and no existing row is touched on apply', () => {
    for (const word of ['alter table', 'create table', 'create policy', 'grant ', 'drop table', 'drop function']) assert.ok(!code.toLowerCase().includes(word), word)
    assert.equal((code.match(/\bupdate public\./g) ?? []).length, 1, 'the one update is inside the trigger')
  })
})
