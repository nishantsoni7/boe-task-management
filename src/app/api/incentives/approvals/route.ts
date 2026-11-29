import { loadApprovals } from '@/lib/incentive/approvalsApi'
import { failed, json, signedIn, unauthenticated } from '@/lib/incentive/routeSupport'

// Everything waiting for the approver, with each note's flags and what approving would do. The database door
// (incentive_approval_queue) lets only a holder of approve_incentives read it, and never shows them their own sales.
export async function GET() {
  const { supabase, user } = await signedIn()
  if (!user) return unauthenticated()
  const answer = await loadApprovals(supabase)
  if (!answer.ok) return failed(answer.failure)
  return json({ rows: answer.rows })
}
