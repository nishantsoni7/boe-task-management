import { NextRequest } from 'next/server'
import { istToday } from '@/lib/istDate'
import { readMonth } from '@/lib/incentive/api'
import { MONTH_RE } from '@/lib/incentive/format'
import { buildMemberMonth } from '@/lib/incentive/podView'
import { failed, json, refused, signedIn, unauthenticated, UUID_RE } from '@/lib/incentive/routeSupport'

// One junior's month for the senior who leads their pod, read-only and without the junior's rupee incentive. A person
// who is not in a pod the caller leads this month is "not found", exactly like a person who does not exist.
export async function GET(request: NextRequest, context: { params: Promise<{ userId: string }> }) {
  const { supabase, user } = await signedIn()
  if (!user) return unauthenticated()
  const { userId } = await context.params
  if (!UUID_RE.test(userId)) return refused('PERSON', 'That is not a person.')
  const month = request.nextUrl.searchParams.get('month') ?? istToday().slice(0, 7)
  if (!MONTH_RE.test(month)) return refused('MONTH', 'Months are written like 2026-12.')
  const read = await readMonth(supabase, month)
  if (!read.ok) return failed(read.failure)
  const member = buildMemberMonth({ me: user.id, memberId: userId, month, config: read.config, facts: read.facts })
  if (!member) return json({ error: 'NOT_FOUND', message: 'That person is not in a pod you lead this month.' }, 404)
  return json(member)
}
