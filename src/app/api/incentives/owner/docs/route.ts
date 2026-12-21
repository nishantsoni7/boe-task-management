import { isPreviewRequest } from '@/lib/viewAs'
import { json, signedIn, unauthenticated } from '@/lib/incentive/routeSupport'
import { listOwnerDocs, NOT_AVAILABLE } from '@/lib/incentive/senior/ownerApi'

// The owner's private pages, titles only. Runs as the signed-in person: the database door asks for the explicit
// owner_tools grant AND the owner's own account, so everybody else gets the same plain "not available" as for a page
// that does not exist. Refused while View As is on. Never cached.
export async function GET(request: Request) {
  if (isPreviewRequest(request.headers)) return json({ error: NOT_AVAILABLE.code, message: NOT_AVAILABLE.message }, NOT_AVAILABLE.status)
  const { supabase, user } = await signedIn()
  if (!user) return unauthenticated()
  const answer = await listOwnerDocs(supabase)
  if (!answer.ok) return json({ error: answer.failure.code, message: answer.failure.message }, answer.failure.status)
  return json({ docs: answer.docs })
}
