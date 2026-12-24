// The browser side of the owner's private Incentives pages: plain fetches of /api/incentives/owner/*. A refusal and a
// missing page read the same ("This page is not available."), by design: nothing here says whether the tool exists.
// These queries are never saved to the device's copy of the cache (queryPersist allows only listed families).
import type { OwnerDoc, OwnerDocListItem } from '@/lib/incentive/senior/ownerApi'
import type { LockRequest, MyOffer, OfferState, OfferVersion, SharePerson } from '@/lib/incentive/senior/offerApi'

export const ownerKeys = {
  docs: ['incentive', 'owner', 'docs'] as const,
  doc: (key: string) => ['incentive', 'owner', 'doc', key] as const,
  people: ['incentive', 'owner', 'people'] as const,
  /** The signed-in person's own shared page: a family the device cache never keeps. */
  myOffer: ['incentive', 'my-offer'] as const,
  offerState: (key: string) => ['incentive', 'owner', 'offer', key] as const,
  offerVersion: (id: string) => ['incentive', 'offer-version', id] as const,
}

async function readError(res: Response): Promise<Error> {
  try {
    const body = (await res.json()) as { message?: string }
    return new Error(body.message || 'This page is not available.')
  } catch {
    return new Error('This page is not available.')
  }
}

export async function fetchOwnerDocs(): Promise<OwnerDocListItem[]> {
  const res = await fetch('/api/incentives/owner/docs', { cache: 'no-store' })
  if (!res.ok) throw await readError(res)
  return ((await res.json()) as { docs: OwnerDocListItem[] }).docs
}

export async function fetchOwnerDoc(key: string): Promise<OwnerDoc> {
  const res = await fetch(`/api/incentives/owner/docs/${encodeURIComponent(key)}`, { cache: 'no-store' })
  if (!res.ok) throw await readError(res)
  return (await res.json()) as OwnerDoc
}

/** Save the figures the owner set on a structure page. expectedAt is the time the page was opened with (null: nothing saved yet). */
export async function saveFigures(key: string, figures: unknown, expectedAt: string | null): Promise<{ savedAt: string }> {
  const res = await fetch(`/api/incentives/owner/docs/${encodeURIComponent(key)}/figures`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ figures, expectedAt }),
  })
  if (!res.ok) throw await readError(res)
  return (await res.json()) as { savedAt: string }
}

/** The people the owner can share a page with (active accounts, by name). */
export async function fetchSharePeople(): Promise<SharePerson[]> {
  const res = await fetch('/api/incentives/owner/people', { cache: 'no-store' })
  if (!res.ok) throw await readError(res)
  return ((await res.json()) as { people: SharePerson[] }).people
}

/** Share one structure page with one person, or stop sharing it (null). */
export async function shareDoc(key: string, userId: string | null): Promise<void> {
  const res = await fetch(`/api/incentives/owner/docs/${encodeURIComponent(key)}/share`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId }),
  })
  if (!res.ok) throw await readError(res)
}

/** The signed-in person's own page, or null when nothing is shared with them. */
export async function fetchMyOffer(): Promise<MyOffer | null> {
  const res = await fetch('/api/incentives/my-offer', { cache: 'no-store' })
  if (!res.ok) throw await readError(res)
  return ((await res.json()) as { offer: MyOffer | null }).offer
}

async function send(url: string, body: unknown): Promise<void> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  if (!res.ok) throw await readError(res)
}

/** Where the owner's page stands: its versions, and whether it still equals the newest one. */
export async function fetchOfferState(key: string): Promise<OfferState> {
  const res = await fetch(`/api/incentives/owner/docs/${encodeURIComponent(key)}/offer`, { cache: 'no-store' })
  if (!res.ok) throw await readError(res)
  return (await res.json()) as OfferState
}

export const lockFinalOffer = (key: string, r: LockRequest) => send(`/api/incentives/owner/docs/${encodeURIComponent(key)}/offer`, r)

export const acceptMyOffer = (versionId: string, name: string) => send('/api/incentives/my-offer/accept', { versionId, name })

/** One earlier version, for the owner or the person it was made for. */
export async function fetchOfferVersion(id: string): Promise<OfferVersion> {
  const res = await fetch(`/api/incentives/my-offer/versions/${encodeURIComponent(id)}`, { cache: 'no-store' })
  if (!res.ok) throw await readError(res)
  return (await res.json()) as OfferVersion
}
