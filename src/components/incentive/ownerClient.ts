// The browser side of the owner's private Incentives pages: plain fetches of /api/incentives/owner/*. A refusal and a
// missing page read the same ("This page is not available."), by design: nothing here says whether the tool exists.
// These queries are never saved to the device's copy of the cache (queryPersist allows only listed families).
import type { OwnerDoc, OwnerDocListItem } from '@/lib/incentive/senior/ownerApi'

export const ownerKeys = {
  docs: ['incentive', 'owner', 'docs'] as const,
  doc: (key: string) => ['incentive', 'owner', 'doc', key] as const,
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
