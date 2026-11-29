import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { mapIncentiveError } from '@/lib/incentive/api'

// Save (or send for approval) the incentive details of one of the signed-in person's own Orders. The database
// door decides everything that matters (own Order only, short payment is the approver's, a sent note is locked,
// the senior must lead the junior's pod); this route only carries the request. Short payment is never sent from
// here, so a salesperson cannot touch it even by hand-made requests.
const NO_STORE = { 'Cache-Control': 'no-store' }
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type Body = { clientKind?: unknown; clientRepeat?: unknown; assistedBy?: unknown; submit?: unknown }

export async function POST(request: NextRequest, context: { params: Promise<{ orderId: string }> }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'UNAUTHENTICATED', message: 'Please sign in again.' }, { status: 401, headers: NO_STORE })

  const { orderId } = await context.params
  if (!UUID_RE.test(orderId)) return NextResponse.json({ error: 'ORDER', message: 'That is not an order.' }, { status: 400, headers: NO_STORE })

  let body: Body
  try { body = (await request.json()) as Body } catch { body = {} }

  const clientKind = typeof body.clientKind === 'string' && body.clientKind.trim() ? body.clientKind.trim() : null
  const clientRepeat = body.clientRepeat === 'new' || body.clientRepeat === 'repeat' ? body.clientRepeat : null
  const assistedBy = typeof body.assistedBy === 'string' && UUID_RE.test(body.assistedBy) ? body.assistedBy : null
  if (body.assistedBy != null && !assistedBy) {
    return NextResponse.json({ error: 'SENIOR', message: 'That is not a senior.' }, { status: 400, headers: NO_STORE })
  }

  const { data, error } = await supabase.rpc('incentive_order_note_save', {
    p_order_id: orderId,
    p_client_kind: clientKind,
    p_client_repeat: clientRepeat,
    p_short_payment_paise: 0, // the approver's to enter (the door refuses a salesperson who sends anything else)
    p_short_payment_note: null,
    p_assisted_by: assistedBy,
    p_submit: body.submit === true,
  })
  if (error) {
    const failure = mapIncentiveError(error)
    return NextResponse.json({ error: failure.code, message: failure.message }, { status: failure.status, headers: NO_STORE })
  }
  return NextResponse.json({ ok: true, status: data }, { headers: NO_STORE })
}
