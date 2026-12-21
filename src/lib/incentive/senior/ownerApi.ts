/**
 * The owner's private Incentives documents, read through the two database doors AS THE SIGNED-IN PERSON. The doors
 * ask for the explicit incentives.owner_tools grant AND the owner's own account (20271044000000); nothing here
 * widens that. A refused caller and a page that does not exist get the SAME answer, so nobody can tell whether the
 * tool exists. Kept apart from the route files so a test can hand it a fake client.
 */
import type { RpcClient, RpcError } from '../api'
import { SENIOR_RULES_DOC_KEY } from './rules'

export type OwnerDocKind = 'page' | 'rules' | 'structure'
export type OwnerDocListItem = { doc_key: string; title: string; kind: OwnerDocKind; updated_at: string }
export type OwnerDoc = OwnerDocListItem & { body: string | null; payload: unknown }

export type OwnerFailure = { status: 401 | 404 | 500; code: string; message: string }

/** The page keys the database accepts (its own check says the same). */
export const OWNER_DOC_KEY_RE = /^[a-z0-9][a-z0-9-]{0,39}$/

export const NOT_AVAILABLE: OwnerFailure = { status: 404, code: 'NOT_FOUND', message: 'This page is not available.' }

/** Every refusal, and every missing page, is the same plain "not available". Only "sign in again" and a real failure differ. */
export function mapOwnerError(error: RpcError): OwnerFailure {
  const m = error.message ?? ''
  if (/INCENTIVE_UNAUTHENTICATED/.test(m) || error.code === '28000') {
    return { status: 401, code: 'UNAUTHENTICATED', message: 'Please sign in again.' }
  }
  if (/INCENTIVE_FORBIDDEN|INCENTIVE_OWNER_DOC_NOT_FOUND/.test(m) || error.code === '42501' || error.code === 'P0002') return NOT_AVAILABLE
  return { status: 500, code: 'FAILED', message: 'Something went wrong. Please try again.' }
}

export type ListAnswer = { ok: true; docs: OwnerDocListItem[] } | { ok: false; failure: OwnerFailure }
export type DocAnswer = { ok: true; doc: OwnerDoc } | { ok: false; failure: OwnerFailure }

export async function listOwnerDocs(client: RpcClient): Promise<ListAnswer> {
  const { data, error } = await client.rpc('incentive_owner_docs_list')
  if (error) return { ok: false, failure: mapOwnerError(error) }
  return { ok: true, docs: Array.isArray(data) ? (data as OwnerDocListItem[]) : [] }
}

export async function readOwnerDoc(client: RpcClient, key: string): Promise<DocAnswer> {
  // A key the database would never hold is not even sent.
  if (!OWNER_DOC_KEY_RE.test(key)) return { ok: false, failure: NOT_AVAILABLE }
  const { data, error } = await client.rpc('incentive_owner_doc_read', { p_key: key })
  if (error) return { ok: false, failure: mapOwnerError(error) }
  if (!data || typeof data !== 'object') return { ok: false, failure: NOT_AVAILABLE }
  return { ok: true, doc: data as OwnerDoc }
}

/**
 * What the hub draws: a card for EVERY page and every structure page the database lists, in the order it lists them
 * (the door sorts them), and the calculator when its rule set is there. A new person's page is one more row in the
 * table: nothing in the code names a person or a key, so it appears here by itself.
 */
export function hubCards(docs: OwnerDocListItem[]): { pages: OwnerDocListItem[]; calculator: boolean } {
  return {
    pages: docs.filter(d => d.kind === 'page' || d.kind === 'structure'),
    calculator: docs.some(d => d.doc_key === SENIOR_RULES_DOC_KEY && d.kind === 'rules'),
  }
}
