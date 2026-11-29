import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { istToday } from '@/lib/istDate'
import { MONTH_RE, previewChoice, readMonth } from '@/lib/incentive/api'

// "What would I earn?" for one of the signed-in person's own Orders, for a choice not yet saved: the month is
// worked out again with the choice in place, with and without the senior's help. Nothing is written. The
// answer carries the person's own figures only (the same as their month view).
const NO_STORE = { 'Cache-Control': 'no-store' }
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type Body = { month?: unknown; clientKind?: unknown; clientRepeat?: unknown }

export async function POST(request: NextRequest, context: { params: Promise<{ orderId: string }> }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'UNAUTHENTICATED', message: 'Please sign in again.' }, { status: 401, headers: NO_STORE })

  const { orderId } = await context.params
  if (!UUID_RE.test(orderId)) return NextResponse.json({ error: 'ORDER', message: 'That is not an order.' }, { status: 400, headers: NO_STORE })

  let body: Body
  try { body = (await request.json()) as Body } catch { body = {} }
  const month = typeof body.month === 'string' ? body.month : istToday().slice(0, 7)
  const clientKind = typeof body.clientKind === 'string' ? body.clientKind.trim() : ''
  if (!MONTH_RE.test(month) || !clientKind || (body.clientRepeat !== 'new' && body.clientRepeat !== 'repeat')) {
    return NextResponse.json({ error: 'CHOICE', message: 'Choose the client kind and new or repeat first.' }, { status: 400, headers: NO_STORE })
  }

  const read = await readMonth(supabase, month)
  if (!read.ok) return NextResponse.json({ error: read.failure.code, message: read.failure.message }, { status: read.failure.status, headers: NO_STORE })
  if (!read.facts.some(f => f.order_id === orderId && f.salesperson_id === user.id)) {
    return NextResponse.json({ error: 'NOT_FOUND', message: 'That order is not one of yours this month.' }, { status: 404, headers: NO_STORE })
  }

  // The person's own pod senior (the one who could be named), if they belong to a pod this month.
  const pod = (read.config.pods ?? []).find(p => p.juniors.includes(user.id))
  const answer = previewChoice({
    subjectId: user.id, month, config: read.config, facts: read.facts, orderId,
    choice: { clientKind, clientRepeat: body.clientRepeat, helpedBySenior: false },
    seniorId: pod?.senior_id ?? null,
  })
  return NextResponse.json(answer, { headers: NO_STORE })
}
