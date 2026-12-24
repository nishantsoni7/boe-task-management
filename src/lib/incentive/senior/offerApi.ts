/**
 * Sharing a structure page with the person it is about (20271046000000), read AS THE SIGNED-IN PERSON.
 * The owner's doors (people, share) ask for the owner_tools grant AND the owner's account, like every owner door.
 * The person's door takes nothing: it answers for the caller alone, so no key, id or filter is ever sent from here.
 * Kept apart from the route files so a test can hand it a fake client.
 */
import type { RpcClient } from '../api'
import type { OfferChange, OfferEntry } from './offerView'
import { mapOwnerError, NOT_AVAILABLE, OWNER_DOC_KEY_RE, type OwnerFailure } from './ownerApi'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The person's own page: its words and months, the owner's saved figures, and the shared rule set without its pay. */
export type MyOffer = { title: string; payload: unknown; figures: unknown; updated_at: string; shared_at: string | null; rules: unknown
  /** Once the owner locked a final offer (20271060000000): the version shown, whether it waits for this person, and the history. */
  version_id?: string; version?: number; can_accept?: boolean; history?: OfferEntry[]
}
/** One version as it was locked. */
export type OfferVersion = { title: string; payload: unknown; figures: unknown; rules: unknown; version: number }
/** Where the owner's page stands: its history, the newest copy, and whether the working page still equals it. */
export type OfferState = { history: OfferEntry[]; last: Omit<OfferVersion, 'title'> | null; same: boolean }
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

type Answer<T> = { ok: true; value: T } | { ok: false; failure: OwnerFailure }
async function ask<T>(client: RpcClient, fn: string, args: Record<string, unknown>): Promise<Answer<T>> {
  const { data, error } = await client.rpc(fn, args)
  if (error) return { ok: false, failure: mapOwnerError(error) }
  return data && typeof data === 'object' ? { ok: true, value: data as T } : { ok: false, failure: NOT_AVAILABLE }
}

export async function readOfferState(client: RpcClient, key: string): Promise<Answer<OfferState>> {
  return OWNER_DOC_KEY_RE.test(key) ? ask(client, 'incentive_owner_offer_state', { p_key: key }) : { ok: false, failure: NOT_AVAILABLE }
}

export type LockRequest = { note: string; changes: OfferChange[]; pageAt: string; figuresAt: string | null }

/** Lock the page as the owner sees it; the database refuses when the page or its figures moved on since it was opened. */
export async function lockOffer(client: RpcClient, key: string, r: LockRequest): Promise<Answer<{ version: number }>> {
  if (!OWNER_DOC_KEY_RE.test(key)) return { ok: false, failure: NOT_AVAILABLE }
  return ask(client, 'incentive_offer_lock', { p_key: key, p_note: r.note, p_changes: r.changes, p_page_at: r.pageAt, p_figures_at: r.figuresAt })
}

/** Accept the version that was read, as the signed-in person. */
export async function acceptOffer(client: RpcClient, versionId: string, name: string): Promise<Answer<{ version: number; accepted_at: string }>> {
  return UUID_RE.test(versionId) ? ask(client, 'incentive_offer_accept', { p_version: versionId, p_name: name }) : { ok: false, failure: NOT_AVAILABLE }
}

export async function readOfferVersion(client: RpcClient, versionId: string): Promise<Answer<OfferVersion>> {
  return UUID_RE.test(versionId) ? ask(client, 'incentive_offer_version_read', { p_version: versionId }) : { ok: false, failure: NOT_AVAILABLE }
}
