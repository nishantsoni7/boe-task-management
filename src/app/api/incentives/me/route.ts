import { readHelp, readQueue } from '@/lib/incentive/approvalsApi'
import { json, signedIn, unauthenticated } from '@/lib/incentive/routeSupport'

// What the menu needs: does this person approve, are they a senior, and how many things wait for them. Two small reads
// through the doors (the approver's queue refuses everybody else; the help read answers "not a senior" to the rest), so
// the menu can never offer a page the database would refuse.
export async function GET() {
  const { supabase, user } = await signedIn()
  if (!user) return unauthenticated()
  const [queue, help] = await Promise.all([readQueue(supabase), readHelp(supabase)])
  return json({
    canApprove: queue.ok,
    approvalsWaiting: queue.ok ? queue.rows.length : 0,
    isSenior: help.ok ? help.help.is_senior : false,
    helpWaiting: help.ok ? help.help.requests.length : 0,
  })
}
