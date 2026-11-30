import { NextRequest } from 'next/server'
import { failed, json, refused, signedIn, unauthenticated } from '@/lib/incentive/routeSupport'
import { saveProfile } from '@/lib/incentive/teamApi'

// Put a person on the scheme, or change their role, switch them on or off, or set a structure override (with its reason).
// The door refuses a role change or a switch-off while the person is in a pod now or later.
export async function POST(request: NextRequest) {
  const { supabase, user } = await signedIn()
  if (!user) return unauthenticated()
  let body: Record<string, unknown>
  try { body = (await request.json()) as Record<string, unknown> } catch { return refused('BODY', 'Send the person and their role.') }
  const answer = await saveProfile(supabase, {
    userId: String(body.userId ?? ''),
    role: body.role as 'senior' | 'junior',
    active: body.active !== false,
    structureOverride: typeof body.structureOverride === 'string' ? body.structureOverride : null,
    overrideReason: typeof body.overrideReason === 'string' ? body.overrideReason : null,
  })
  if (!answer.ok) return failed(answer.failure)
  return json({ ok: true })
}
