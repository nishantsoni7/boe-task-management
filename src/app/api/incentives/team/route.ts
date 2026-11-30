import { istToday } from '@/lib/istDate'
import { failed, json, signedIn, unauthenticated } from '@/lib/incentive/routeSupport'
import { loadTeam } from '@/lib/incentive/teamApi'

// The Team and pods screen's one read: everybody on the scheme, the pods running this month or starting next, and who
// cannot be worked out yet. Runs as the signed-in person; the manage-only people door refuses everybody else. Never cached.
export async function GET() {
  const { supabase, user } = await signedIn()
  if (!user) return unauthenticated()
  const answer = await loadTeam(supabase, istToday())
  if (!answer.ok) return failed(answer.failure)
  return json(answer.view)
}
