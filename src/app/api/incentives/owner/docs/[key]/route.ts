import { isPreviewRequest } from '@/lib/viewAs'
import { json, signedIn, unauthenticated } from '@/lib/incentive/routeSupport'
import { NOT_AVAILABLE, readOwnerDoc } from '@/lib/incentive/senior/ownerApi'

// One private page or rule set, with its content. As the signed-in person; the database door refuses everybody but
// the owner's account, and a refusal looks exactly like a page that is not there. Refused while View As is on.
export async function GET(request: Request, { params }: { params: Promise<{ key: string }> }) {
  if (isPreviewRequest(request.headers)) return json({ error: NOT_AVAILABLE.code, message: NOT_AVAILABLE.message }, NOT_AVAILABLE.status)
  const { key } = await params
  const { supabase, user } = await signedIn()
  if (!user) return unauthenticated()
  const answer = await readOwnerDoc(supabase, key)
  if (!answer.ok) return json({ error: answer.failure.code, message: answer.failure.message }, answer.failure.status)
  return json(answer.doc)
}
