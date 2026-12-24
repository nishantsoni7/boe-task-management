import { isPreviewRequest } from '@/lib/viewAs'
import { failed, json, signedIn, unauthenticated } from '@/lib/incentive/routeSupport'
import { NOT_AVAILABLE } from '@/lib/incentive/senior/ownerApi'
import { lockOffer, readOfferState } from '@/lib/incentive/senior/offerApi'
import type { OfferChange } from '@/lib/incentive/senior/offerView'

// The final offer of one structure page: where it stands (GET), and locking the page as the next version (POST). Both
// database doors ask for the owner_tools grant AND the owner's own account; the lock copies the page inside the
// database, so nothing sent from here can become its content. Refused while View As is on. Never cached.
type Context = { params: Promise<{ key: string }> }

export async function GET(request: Request, { params }: Context) {
  if (isPreviewRequest(request.headers)) return json({ error: NOT_AVAILABLE.code, message: NOT_AVAILABLE.message }, NOT_AVAILABLE.status)
  const { key } = await params
  const { supabase, user } = await signedIn()
  if (!user) return unauthenticated()
  const answer = await readOfferState(supabase, key)
  if (!answer.ok) return failed(answer.failure)
  return json(answer.value)
}

export async function POST(request: Request, { params }: Context) {
  if (isPreviewRequest(request.headers)) return json({ error: NOT_AVAILABLE.code, message: NOT_AVAILABLE.message }, NOT_AVAILABLE.status)
  const { key } = await params
  const { supabase, user } = await signedIn()
  if (!user) return unauthenticated()
  let b: { note?: unknown; changes?: unknown; pageAt?: unknown; figuresAt?: unknown }
  try { b = (await request.json()) as typeof b } catch { b = {} }
  const answer = await lockOffer(supabase, key, {
    note: typeof b.note === 'string' ? b.note : '',
    changes: Array.isArray(b.changes) ? (b.changes as OfferChange[]) : [], // its shape is checked in the database
    pageAt: typeof b.pageAt === 'string' ? b.pageAt : '',
    figuresAt: typeof b.figuresAt === 'string' ? b.figuresAt : null,
  })
  if (!answer.ok) return failed(answer.failure)
  return json({ ok: true, version: answer.value.version })
}
