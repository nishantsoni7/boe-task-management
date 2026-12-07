// Pricing > Training: the browser's calls. Every read and write is one database function (20270720000000);
// the tables themselves are closed.
import type { createClient } from '@/lib/supabase/client'
import { toJpeg } from '@/lib/inventory/images'
import { parseReading, type CaseForm, type Line, type Reading, saveDoc } from './doc'
import type { Draft } from './draft'
import type { SheetReading } from './workings'

type Supabase = ReturnType<typeof createClient>
export const TRAINING_BUCKET = 'pricing-training'
/** Private: a pricing sheet shows costs (20270906000000). */
export const WORKINGS_BUCKET = 'pricing-workings'
export const trainingKeys = { access: ['pricing', 'training', 'access'] as const, list: ['pricing', 'training', 'list'] as const, woods: ['pricing', 'woods'] as const, metals: ['pricing', 'metals'] as const, rateHistory: ['pricing', 'rates', 'history'] as const, partRates: ['pricing', 'rates', 'parts'] as const, followers: ['pricing', 'training', 'followers'] as const, standards: ['pricing', 'standards'] as const, standardHistory: ['pricing', 'standards', 'history'] as const, partRateHistory: ['pricing', 'rates', 'parts', 'history'] as const, library: ['pricing', 'training', 'library'] as const, quotes: ['pricing', 'training', 'quotes'] as const, partsReview: ['pricing', 'training', 'parts-review'] as const, questions: ['pricing', 'training', 'questions'] as const, merges: ['pricing', 'training', 'merges'] as const, one: (id: string) => ['pricing', 'training', 'case', id] as const }

/** 'merged' (20270922000000): hidden into another case; kept whole, used for no price. */
export type Status = 'draft' | 'submitted' | 'merged'
export type Access = { uid: string; admin: boolean; create: boolean }
export type CaseRow = { id: string; case_no: number; name: string; variant: string | null; status: Status; image_path: string | null; created_by: string; created_by_name: string | null; submitted_by_name: string | null; submit_count: number; submitted_at: string | null; created_at: string; updated_at: string; total: number; line_count: number; sold_price: number | null }
export type SavedLine = { element: string; kind: string; material: string | null; quantity: number | null; unit: string | null; rate: number | null; amount: number; reasoning: string | null; from_ai: boolean; wood_amount: number | null; calc?: unknown; rate_key?: string | null
  /** 20270917000000; absent until that migration is applied. */
  part?: string | null }
export type Message = { id: string; body: string; created_at: string; created_by: string; created_by_name: string | null }
export type CaseEvent = { what: 'saved' | 'submitted' | 'merged' | 'unmerged'; created_at: string; created_by: string; created_by_name: string | null; total: number }
export type CaseFull = Omit<CaseRow, 'total' | 'line_count'> & { width_in: number | null; depth_in: number | null; height_in: number | null; notes: string | null; ai_reading: unknown; updated_by_name: string | null; may_edit: boolean; lines: SavedLine[]; messages: Message[]; events: CaseEvent[]
  /** 20270823000000; absent until that migration is applied. */
  price_level?: unknown; includes?: unknown; per_set?: unknown
  /** 20270906000000; absent until that migration is applied. */
  moq?: number | null; scan_path?: string | null
  /** 20270830000100: when a person last said "keep as taught"; absent until that migration is applied. */
  rates_checked_at?: string | null
  /** The kind of product; 'wooden_chair' (the column's first default) means not chosen (20270917000000). */
  family?: string
  /** 20270922000000: the case this entry was merged into. */
  merged_into?: string | null }
/** A submitted case with a row that follows Rates, with every row (20270830000100). */
export type Follower = { id: string; case_no: number; name: string; variant: string | null; status: Status; width_in: number | null; depth_in: number | null; height_in: number | null; rates_checked_at: string | null; updated_at: string; lines: SavedLine[] }

export class TrainingError extends Error {
  constructor(public kind: 'not_set_up' | 'forbidden' | 'invalid' | 'locked' | 'not_found' | 'network' | 'unknown', message: string) { super(message) }
}
type RpcError = { message?: string; code?: string } | null
function classify(e: NonNullable<RpcError>): TrainingError {
  const m = e.message ?? ''
  const said = m.replace(/^.*PRICING_TRAINING_[A-Z_]+:\s*/, '')
  if (/PRICING_(WOODS|METALS|RATES|STANDARDS)_FORBIDDEN/.test(m)) return new TrainingError('forbidden', m.replace(/^.*PRICING_(WOODS|METALS|RATES|STANDARDS)_[A-Z_]+:\s*/, ''))
  if (/PRICING_(WOODS|METALS|RATES|STANDARDS)_INVALID/.test(m)) return new TrainingError('invalid', m.replace(/^.*PRICING_(WOODS|METALS|RATES|STANDARDS)_[A-Z_]+:\s*/, ''))
  if (/PRICING_TRAINING_FORBIDDEN/.test(m)) return new TrainingError('forbidden', said)
  if (/PRICING_TRAINING_LOCKED/.test(m)) return new TrainingError('locked', said)
  if (/PRICING_TRAINING_INVALID/.test(m)) return new TrainingError('invalid', said)
  if (/PRICING_TRAINING_NOT_FOUND/.test(m)) return new TrainingError('not_found', said)
  if (e.code === 'PGRST202' || e.code === '42883' || /Could not find the function|does not exist/i.test(m)) return new TrainingError('not_set_up', 'Training is being set up: its database part has not been applied yet.')
  if (e.code === '42501') return new TrainingError('forbidden', 'Pricing is not open to you.')
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return new TrainingError('network', 'No connection. Check the network and try again.')
  return new TrainingError('unknown', m || 'Something went wrong. Try again.')
}
async function call<T>(run: () => PromiseLike<{ data: unknown; error: RpcError }>): Promise<T> {
  let res: { data: unknown; error: RpcError }
  try { res = await run() } catch (e) { throw classify({ message: e instanceof Error ? e.message : 'Failed to fetch' }) }
  if (res.error) throw classify(res.error)
  return res.data as T
}

export const fetchAccess = (s: Supabase) => call<Access>(() => s.rpc('pricing_training_access'))
export const fetchCases = (s: Supabase) => call<CaseRow[]>(() => s.rpc('pricing_training_list'))
export const fetchCase = (s: Supabase, id: string) => call<CaseFull>(() => s.rpc('pricing_training_get', { p_id: id }))
export const saveCase = (s: Supabase, id: string | null, form: CaseForm, lines: readonly Line[]) => call<string>(() => s.rpc('pricing_training_save', { p_id: id, p_doc: saveDoc(form, lines) }))
export const submitCase = (s: Supabase, id: string) => call<null>(() => s.rpc('pricing_training_submit', { p_id: id }))
/** Every case with its rows, for "Check the old cases" (20270917000000). */
export const fetchPartsReview = (s: Supabase) => call<import('./parts').ReviewCase[]>(() => s.rpc('pricing_training_parts_review'))
/** Sets a case's kind (null: leave it) and its rows' parts by position, and nothing else: the case stays submitted and no price moves. */
export const tagCase = (s: Supabase, id: string, family: string | null, parts: Record<number, string>) => call<null>(() => s.rpc('pricing_training_tag', { p_id: id, p_family: family, p_parts: parts }))
/** Keeps the answer to one question about a case (20270918000000). `facts` may fill a blank size, a row's blank material or a row's
 *  part; nothing else is touched, so the case stays submitted and no price moves. */
export type AnswerFacts = { size?: { width_in?: number; depth_in?: number; height_in?: number }; rows?: { position: number; element: string; material?: string; part?: string }[] }
export const answerCase = (s: Supabase, id: string, key: string, value: Record<string, unknown>, facts: AnswerFacts | null = null) => call<null>(() => s.rpc('pricing_training_answer', { p_id: id, p_key: key, p_value: value, p_facts: facts }))
/** The admin's question list (20270919000000): the six built-in questions with their on/off switch, and his own. */
export const fetchQuestions = (s: Supabase) => call<import('./ask').Question[]>(() => s.rpc('pricing_training_questions_list'))
/** Admin only. No key: a new question of his own. A built-in key: only `active` is read. A proposal's key with its `rule`: the
 *  admin's decision on it (20270920000000; `active` false declines). Returns the question's key. */
export const saveQuestion = (s: Supabase, key: string | null, doc: Partial<Pick<import('./ask').Question, 'family' | 'ask' | 'answer' | 'unit' | 'active' | 'rule' | 'part'>>) => call<string>(() => s.rpc('pricing_training_question_save', { p_key: key, p_doc: doc }))
/** Forgets one answer, so its question is asked again. Nothing on the case moves. */
export const clearAnswer = (s: Supabase, id: string, key: string) => call<null>(() => s.rpc('pricing_training_answer_clear', { p_id: id, p_key: key }))

/** The same product taught twice (20270922000000). The merged entries, and the pairs an admin called "Not the same". */
export type MergeState = { merged: { id: string; case_no: number; name: string; into: string; into_no: number; into_name: string; at: string; by_name: string | null }[]; not_same: [string, string][] }
export const fetchMergeState = (s: Supabase) => call<MergeState>(() => s.rpc('pricing_training_merge_state'))
/** Admin only. Hides one entry into the other: it leaves the list, the estimator and the picker. Nothing is copied or deleted. */
export const mergeCases = (s: Supabase, keep: string, hide: string) => call<null>(() => s.rpc('pricing_training_merge', { p_keep: keep, p_hide: hide }))
/** Admin only. Puts a merged entry back exactly as it was. */
export const unmergeCase = (s: Supabase, id: string) => call<null>(() => s.rpc('pricing_training_unmerge', { p_id: id }))
/** Admin only, and final: this pair is never offered for merging again. */
export const notSameCases = (s: Supabase, a: string, b: string) => call<null>(() => s.rpc('pricing_training_not_same', { p_a: a, p_b: b }))

export const sendMessage = (s: Supabase, id: string, body: string) => call<string>(() => s.rpc('pricing_training_message', { p_id: id, p_body: body }))

export const photoUrl = (s: Supabase, path: string) => s.storage.from(TRAINING_BUCKET).getPublicUrl(path).data.publicUrl

/** Shrinks the photo to a JPEG, stores it under the uploader's folder, and returns its path and the JPEG. */
export async function uploadPhoto(s: Supabase, userId: string, file: Blob): Promise<{ path: string; jpeg: Blob }> {
  let jpeg: Blob
  try { jpeg = await toJpeg(file) } catch { throw new TrainingError('invalid', 'This file is not a picture I can open. Choose a JPEG or PNG photo.') }
  const path = `${userId}/${crypto.randomUUID()}.jpg`
  const { error } = await s.storage.from(TRAINING_BUCKET).upload(path, jpeg, { contentType: 'image/jpeg', upsert: false, cacheControl: '31536000' })
  if (error) throw new TrainingError(/bucket/i.test(error.message) ? 'not_set_up' : 'unknown', /bucket/i.test(error.message) ? 'Training is being set up: its database part has not been applied yet.' : 'The photo could not be uploaded. Try again.')
  return { path, jpeg }
}

/** Asks the server to read the photo. A failure is a sentence to show; the person can always add materials by hand. */
export async function readPhoto(s: Supabase, jpeg: Blob): Promise<Reading> {
  const { data: { session } } = await s.auth.getSession()
  if (!session) throw new TrainingError('forbidden', 'Your session ended. Sign in again.')
  const body = new FormData()
  body.set('file', new File([jpeg], 'product.jpg', { type: 'image/jpeg' }))
  let res: Response
  try { res = await fetch('/api/pricing/training/read', { method: 'POST', body, headers: { Authorization: `Bearer ${session.access_token}` } }) } catch { throw new TrainingError('network', 'No connection. Check the network and try again.') }
  const json = await res.json().catch(() => null) as { ok: true; reading: unknown } | { ok: false; error: string } | null
  if (!json) throw new TrainingError('unknown', `Could not read the photo right now (the server answered ${res.status}). You can still add the materials yourself.`)
  if (!json.ok) throw new TrainingError('unknown', json.error)
  const reading = parseReading(json.reading)
  if (!reading) throw new TrainingError('unknown', 'I could not read this photo. You can still add the materials yourself.')
  return reading
}

/** Asks the server to draft rows from a pricing note ("In your words"). A failure is a sentence to show. */
export async function draftFromNote(s: Supabase, note: string): Promise<Draft> {
  const { data: { session } } = await s.auth.getSession()
  if (!session) throw new TrainingError('forbidden', 'Your session ended. Sign in again.')
  let res: Response
  try { res = await fetch('/api/pricing/training/draft', { method: 'POST', body: JSON.stringify({ note }), headers: { 'content-type': 'application/json', Authorization: `Bearer ${session.access_token}` } }) } catch { throw new TrainingError('network', 'No connection. Check the network and try again.') }
  const json = await res.json().catch(() => null) as { ok: true; draft: Draft } | { ok: false; error: string } | null
  if (!json) throw new TrainingError('unknown', `Could not draft from the note right now (the server answered ${res.status}). You can still type the elements yourself.`)
  if (!json.ok) throw new TrainingError('unknown', json.error)
  return json.draft // the route ran parseDraft; a second run reads the AI's field names and loses the total and size
}

/** Asks the server to read one pricing sheet (a page picture as base64 JPEG). The answer is already cut to shape there. */
export async function readSheet(s: Supabase, jpeg: string): Promise<SheetReading> {
  const { data: { session } } = await s.auth.getSession()
  if (!session) throw new TrainingError('forbidden', 'Your session ended. Sign in again.')
  let res: Response
  try { res = await fetch('/api/pricing/training/draft', { method: 'POST', body: JSON.stringify({ sheet: jpeg }), headers: { 'content-type': 'application/json', Authorization: `Bearer ${session.access_token}` } }) } catch { throw new TrainingError('network', 'No connection. Check the network and try again.') }
  const json = await res.json().catch(() => null) as { ok: true; sheet: SheetReading } | { ok: false; error: string } | null
  if (!json) throw new TrainingError('unknown', `Could not read the sheet right now (the server answered ${res.status}). Try again.`)
  if (!json.ok) throw new TrainingError('unknown', json.error)
  return json.sheet
}

/** Keeps the sheet itself (the page picture already prepared for reading, a small JPEG), privately, under the uploader's folder. */
export async function uploadScan(s: Supabase, userId: string, file: Blob): Promise<string> {
  const path = `${userId}/${crypto.randomUUID()}.jpg`
  const { error } = await s.storage.from(WORKINGS_BUCKET).upload(path, file, { contentType: 'image/jpeg', upsert: false })
  if (error) throw new TrainingError(/bucket/i.test(error.message) ? 'not_set_up' : 'unknown', /bucket/i.test(error.message) ? 'Training is being set up: its database part has not been applied yet.' : 'The sheet could not be uploaded. Try again.')
  return path
}

/** A link to a kept sheet that works for an hour. */
export async function scanUrl(s: Supabase, path: string): Promise<string> {
  const { data, error } = await s.storage.from(WORKINGS_BUCKET).createSignedUrl(path, 3600)
  if (error || !data) throw new TrainingError('unknown', 'The sheet could not be opened. Try again.')
  return data.signedUrl
}

export type Wood = { name: string; rate: number | null; updated_at: string; updated_by_name: string | null }
export const fetchWoods = (s: Supabase) => call<Wood[]>(() => s.rpc('pricing_woods_list'))
export const saveWood = (s: Supabase, name: string, rate: number | null) => call<null>(() => s.rpc('pricing_wood_save', { p_name: name, p_rate: rate }))
export const removeWood = (s: Supabase, name: string) => call<null>(() => s.rpc('pricing_wood_remove', { p_name: name }))
/** Metals and what they cost per kg (20270823000000): a metal frame row picks one. */
export type Metal = { name: string; density: number; rate: number | null; updated_at: string; updated_by_name: string | null }
export const fetchMetals = (s: Supabase) => call<Metal[]>(() => s.rpc('pricing_metals_list'))
/** A null density or rate leaves it as it is (a new metal takes mild steel's 7,850). */
export const saveMetal = (s: Supabase, name: string, density: number | null, rate: number | null) => call<null>(() => s.rpc('pricing_metal_save', { p_name: name, p_density: density, p_rate: rate }))
export const removeMetal = (s: Supabase, name: string) => call<null>(() => s.rpc('pricing_metal_remove', { p_name: name }))
/** Every rate ever set, newest first: a rate is never lost when it changes. */
export type RateChange = { kind: 'wood' | 'metal'; name: string; rate: number | null; set_at: string; set_by_name: string | null }
export const fetchRateHistory = (s: Supabase) => call<RateChange[]>(() => s.rpc('pricing_rate_history_list'))
/** The chair's own rates (cane, cushion, polish, structure, percentages; 20270829000000) and their history. Saving a listed key changes its
 *  rate (unchanged is "still right"); a new name adds a rate. Only a rate added by the owner can be removed. */
export const fetchFollowers = (s: Supabase) => call<Follower[]>(() => s.rpc('pricing_training_followers'))
export const keepCaseRpc = (s: Supabase, id: string) => call<null>(() => s.rpc('pricing_training_keep', { p_id: id }))
export const fetchPartRates = (s: Supabase) => call<import('@/lib/pricing/partRates').PartRate[]>(() => s.rpc('pricing_part_rates_list'))
export const fetchPartRateHistory = (s: Supabase) => call<import('@/lib/pricing/partRates').PartRateChange[]>(() => s.rpc('pricing_part_rate_history_list'))
export const savePartRate = (s: Supabase, rate: { key: string | null; name?: string; detail?: string; unit?: string; rate: number }) =>
  call<string>(() => s.rpc('pricing_part_rate_save', { p_key: rate.key, p_name: rate.name ?? null, p_detail: rate.detail ?? null, p_unit: rate.unit ?? null, p_rate: rate.rate }))
export const removePartRate = (s: Supabase, key: string) => call<null>(() => s.rpc('pricing_part_rate_remove', { p_key: key }))
/** The standard sizes (20270829000100): chairs, beds, sofas, booth sofa, heights. The list is open to anyone for whom Quotations or Pricing is open;
 *  the history and every change need Pricing. A key with its sizes (an empty size is cleared); no key and seats add a booth capacity. */
export const fetchStandards = (s: Supabase) => call<import('@/lib/pricing/standards').Standard[]>(() => s.rpc('pricing_standards_list'))
export const fetchStandardHistory = (s: Supabase) => call<import('@/lib/pricing/standards').StandardChange[]>(() => s.rpc('pricing_standard_history_list'))
export const saveStandard = (s: Supabase, std: { key: string | null; a?: number | null; b?: number | null; c?: number | null; seats?: number | null }) =>
  call<string>(() => s.rpc('pricing_standard_save', { p_key: std.key, p_a: std.a ?? null, p_b: std.b ?? null, p_c: std.c ?? null, p_seats: std.seats ?? null }))
export const removeStandard = (s: Supabase, key: string) => call<null>(() => s.rpc('pricing_standard_remove', { p_key: key }))
/** Submitted cases for the quotation screen to pick from (20270726000000). Open to Quotations people too. */
export const fetchLibrary = (s: Supabase) => call<import('./match').Library>(() => s.rpc('pricing_training_library'))
/** Priced quotation lines that picked a taught product (20270729000000). Pricing people only. */
export const fetchTaughtQuotes = (s: Supabase) => call<import('./match').TaughtQuote[]>(() => s.rpc('pricing_taught_quotes'))

/** One quotation line that picked a taught case, as the server needs it to work the price out again. */
export type ReworkAsk = { key: string; caseNo: number; size: string | null; wood: string | null }
/** A taught price worked out for a line. `rows` and `changes` come only to people who may open Pricing. */
export type ReworkAnswer = { key: string; caseNo: number; taught: number; price: number; sized: boolean; wood: string | null; rows?: { element: string; kind: string; amount: number; note: string }[]; changes?: string[]
  /** Said to EVERYONE who may quote: the line's size was not used, or a part adds nothing. Optional, because a tab
   * left open across the deploy is answered by the older server, which sends none. */
  warn?: string[] }
/** Asks the server to work out each picked case for its line (POST /api/pricing/taught/rework). */
export async function fetchRework(s: Supabase, lines: readonly ReworkAsk[]): Promise<Map<string, ReworkAnswer>> {
  const { data: { session } } = await s.auth.getSession()
  if (!session) throw new TrainingError('forbidden', 'Your session ended. Sign in again.')
  let res: Response
  try { res = await fetch('/api/pricing/taught/rework', { method: 'POST', body: JSON.stringify({ lines }), headers: { 'content-type': 'application/json', Authorization: `Bearer ${session.access_token}` } }) } catch { throw new TrainingError('network', 'No connection.') }
  const json = await res.json().catch(() => null) as { ok: true; results: ReworkAnswer[] } | { ok: false; error: string } | null
  if (!json || !json.ok) throw new TrainingError('unknown', json && !json.ok ? json.error : `The server answered ${res.status}.`)
  return new Map(json.results.map(r => [r.key, r]))
}
