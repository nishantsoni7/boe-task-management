import { readHelp } from '@/lib/incentive/approvalsApi'
import { failed, json, signedIn, unauthenticated } from '@/lib/incentive/routeSupport'

// The signed-in senior's own help requests (waiting, and the last answered). The door reads auth.uid(): nobody can ask
// for somebody else's, and somebody who is not a senior gets an empty answer.
export async function GET() {
  const { supabase, user } = await signedIn()
  if (!user) return unauthenticated()
  const answer = await readHelp(supabase)
  if (!answer.ok) return failed(answer.failure)
  return json(answer.help)
}
