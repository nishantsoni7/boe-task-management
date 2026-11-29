import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { istToday } from '@/lib/istDate'
import { loadMonthView, MONTH_RE } from '@/lib/incentive/api'

// A salesperson's own month: the signed-in person's orders, target, band and figures, worked out here so the
// rule table never reaches the browser. The subject is ALWAYS the signed-in person (no parameter asks for
// anybody else's); the database doors re-check who may read what. Pay information: never cached.
const NO_STORE = { 'Cache-Control': 'no-store' }

export async function GET(request: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'UNAUTHENTICATED', message: 'Please sign in again.' }, { status: 401, headers: NO_STORE })

  const month = request.nextUrl.searchParams.get('month') ?? istToday().slice(0, 7)
  if (!MONTH_RE.test(month)) {
    return NextResponse.json({ error: 'MONTH', message: 'Months are written like 2026-12.' }, { status: 400, headers: NO_STORE })
  }

  const answer = await loadMonthView(supabase, user.id, month)
  if (!answer.ok) {
    return NextResponse.json({ error: answer.failure.code, message: answer.failure.message }, { status: answer.failure.status, headers: NO_STORE })
  }
  // The senior's name: a junior's slice of the data names only their own profile, so read the one name asked for.
  const view = answer.view
  if (view.kind === 'ok' && view.podSenior && !view.podSenior.name) {
    const { data } = await supabase.from('users').select('id, full_name').eq('id', view.podSenior.userId).maybeSingle()
    view.podSenior.name = (data as { full_name: string | null } | null)?.full_name ?? null
  }
  return NextResponse.json(view, { headers: NO_STORE })
}
