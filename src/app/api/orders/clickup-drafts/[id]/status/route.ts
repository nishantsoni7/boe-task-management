import { NextRequest, NextResponse } from 'next/server'

import { isUuid } from '@/lib/orders/submissionPayload'
import { DRAFT_STATUS_TABS, type DraftOrder } from '@/lib/orders/clickupDrafts'
import { fail, requireDraftsAdmin } from '../../guard'

// POST /api/orders/clickup-drafts/{id}/status { from, to } → move the order to another status.
// The change joins the status history with who and when. An entry with a name marks a status set HERE: a later
// ClickUp import leaves such an order's status alone (../../import). Administrator only (guard.ts).

export const runtime = 'nodejs'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!isUuid(id)) return fail(400, 'BAD_REQUEST', 'This order id is not valid.')
  const gate = await requireDraftsAdmin()
  if (!gate.ok) return gate.response
  const body = await req.json().catch(() => null) as { from?: unknown; to?: unknown } | null
  const to = DRAFT_STATUS_TABS.find(t => t.key === body?.to)?.key
  if (!to || typeof body?.from !== 'string' || body.from === to) return fail(400, 'BAD_REQUEST', 'Choose another status.')

  const table = gate.service.from('clickup_draft_orders')
  const [found, me] = await Promise.all([
    table.select('status, status_history').eq('id', id).maybeSingle(),
    gate.service.from('users').select('full_name').eq('id', gate.userId).maybeSingle(),
  ])
  if (found.error) {
    console.error('[clickup-drafts] status lookup failed', { code: found.error.code })
    return fail(500, 'DB_ERROR', 'The status could not be changed. Please try again.')
  }
  if (!found.data) return fail(404, 'NOT_FOUND', 'This draft order does not exist.')
  const CHANGED = () => fail(409, 'STATUS_CHANGED', 'Somebody changed this status meanwhile. Reload the page and try again.')
  if (found.data.status !== body.from) return CHANGED()

  const history = [
    ...((found.data.status_history ?? []) as NonNullable<DraftOrder['status_history']>),
    { status: to, since: new Date().toISOString(), by: me.data?.full_name || 'an Administrator' },
  ]
  // Only while the status is still the one the person saw: two changes at once never lose one.
  const { data, error } = await gate.service.from('clickup_draft_orders')
    .update({ status: to, status_history: history }).eq('id', id).eq('status', body.from).select('id')
  if (error) {
    console.error('[clickup-drafts] status change failed', { code: error.code })
    return fail(500, 'DB_ERROR', 'The status could not be changed. Please try again.')
  }
  return data.length === 1 ? NextResponse.json({ status: to }) : CHANGED()
}
