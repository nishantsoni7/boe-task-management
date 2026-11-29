import { NextRequest } from 'next/server'
import { decideOrder, type Adjust } from '@/lib/incentive/approvalsApi'
import { failed, json, refused, signedIn, unauthenticated, UUID_RE } from '@/lib/incentive/routeSupport'

// Approve (after any correction the approver made) or return one note. The doors decide everything that matters:
// approve_incentives only, never your own sale, the value and commission must be known, the client type must exist in
// the rules, the helping senior must have answered, and a return needs words.
type Body = {
  approve?: unknown
  note?: unknown
  adjust?: { clientKind?: unknown; clientRepeat?: unknown; shortPaymentPaise?: unknown; shortPaymentNote?: unknown }
}

export async function POST(request: NextRequest, context: { params: Promise<{ orderId: string }> }) {
  const { supabase, user } = await signedIn()
  if (!user) return unauthenticated()
  const { orderId } = await context.params
  if (!UUID_RE.test(orderId)) return refused('ORDER', 'That is not an order.')

  let body: Body
  try { body = (await request.json()) as Body } catch { body = {} }
  if (typeof body.approve !== 'boolean') return refused('DECISION', 'Say whether to approve or return it.')

  const a = body.adjust
  const adjust: Adjust | undefined = a && body.approve
    ? {
        ...(typeof a.clientKind === 'string' ? { clientKind: a.clientKind.trim().toLowerCase() } : {}),
        ...(a.clientRepeat === 'new' || a.clientRepeat === 'repeat' ? { clientRepeat: a.clientRepeat } : {}),
        ...(typeof a.shortPaymentPaise === 'number' ? { shortPaymentPaise: a.shortPaymentPaise } : {}),
        ...(typeof a.shortPaymentNote === 'string' ? { shortPaymentNote: a.shortPaymentNote.trim() || null } : {}),
      }
    : undefined

  const answer = await decideOrder(supabase, orderId, { approve: body.approve, note: typeof body.note === 'string' ? body.note : undefined, adjust })
  if (!answer.ok) return failed(answer.failure)
  return json({ ok: true, status: answer.status })
}
