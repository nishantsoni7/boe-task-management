/**
 * Sharing a structure page with the person it is about (20271046000000), read AS THE SIGNED-IN PERSON.
 * The owner's doors (people, share) ask for the owner_tools grant AND the owner's account, like every owner door.
 * The person's door takes nothing: it answers for the caller alone, so no key, id or filter is ever sent from here.
 * Kept apart from the route files so a test can hand it a fake client.
 */
import type { RpcClient } from '../api'
import { mapOwnerError, NOT_AVAILABLE, OWNER_DOC_KEY_RE, type OwnerFailure } from './ownerApi'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The person's own page: its words and months, the owner's saved figures, and the shared rule set without its pay. */
export type MyOffer = { title: string; payload: unknown; figures: unknown; updated_at: string; shared_at: string | null; rules: unknown }
export type SharePerson = { id: string; name: string }

export type OfferAnswer = { ok: true; offer: MyOffer | null } | { ok: false; failure: OwnerFailure }
export type PeopleAnswer = { ok: true; people: SharePerson[] } | { ok: false; failure: OwnerFailure }
export type ShareAnswer = { ok: true } | { ok: false; failure: OwnerFailure }

export async function readMyOffer(client: RpcClient): Promise<OfferAnswer> {
  const { data, error } = await client.rpc('incentive_my_offer')
  if (error) return { ok: false, failure: mapOwnerError(error) }
  return { ok: true, offer: data && typeof data === 'object' ? (data as MyOffer) : null }
}

export async function listSharePeople(client: RpcClient): Promise<PeopleAnswer> {
  const { data, error } = await client.rpc('incentive_owner_share_people')
  if (error) return { ok: false, failure: mapOwnerError(error) }
  return { ok: true, people: Array.isArray(data) ? (data as SharePerson[]) : [] }
}

/** Share one structure page with one person (their account id), or stop sharing it (null). */
export async function shareOwnerDoc(client: RpcClient, key: string, userId: string | null): Promise<ShareAnswer> {
  if (!OWNER_DOC_KEY_RE.test(key)) return { ok: false, failure: NOT_AVAILABLE }
  if (userId !== null && !UUID_RE.test(userId)) return { ok: false, failure: mapOwnerError({ message: 'INCENTIVE_SHARE_INVALID: not an account id' }) }
  const { error } = await client.rpc('incentive_owner_doc_share', { p_key: key, p_user: userId })
  if (error) return { ok: false, failure: mapOwnerError(error) }
  return { ok: true }
}
