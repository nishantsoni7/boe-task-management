import { NextRequest } from 'next/server'
import { istToday } from '@/lib/istDate'
import { json, refused, signedIn, unauthenticated } from '@/lib/incentive/routeSupport'
import { loadWaiting, readParts } from '@/lib/incentive/waiting'

// What waits for the signed-in person, for the Modules page's For you cards. Which parts to read is the caller's
// choice (?parts=details,approvals,help), so a card that is switched off costs no read. Runs as the signed-in person
// through the module's own doors; a person without the grant simply has nothing waiting. Never cached.
export async function GET(request: NextRequest) {
  const { supabase, user } = await signedIn()
  if (!user) return unauthenticated()
  const parts = readParts(request.nextUrl.searchParams.get('parts'))
  if (!parts) return refused('PARTS', 'Say which of details, approvals and help to read.')
  return json(await loadWaiting(supabase, user.id, istToday().slice(0, 7), parts))
}
