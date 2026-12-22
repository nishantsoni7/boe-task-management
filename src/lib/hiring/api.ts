import type { createClient } from '@/lib/supabase/client'
import type { ReadResumeReply } from './resumeReader'
import { FIELD_LABELS } from './constants'
import type { CandidateDetail, CandidateFit, CandidatePage, Decision, Department, FileKind, Interview, InterviewDetail, InterviewStatus, MyInterview, NotSuitableReason, OfferStatus, Opening, OpeningStatus, OverdueCard, Place, Relocate, Role, Round, SalaryFit, ScorePoint, Sort, Source, Stage } from './constants'

// Thin typed wrappers over the database functions (20271034000000). No API route in between, as in Vendors: every
// function reads auth.uid() itself and checks the caller's access level, so the browser's own session IS the identity.

type Supabase = ReturnType<typeof createClient>

export type HiringErrorKind = 'auth' | 'forbidden' | 'not_found' | 'duplicate_phone' | 'invalid' | 'uncertain' | 'unknown'

export class HiringRequestError extends Error {
  readonly kind: HiringErrorKind
  constructor(kind: HiringErrorKind, message: string) {
    super(message)
    this.name = 'HiringRequestError'
    this.kind = kind
  }
}

type Raw = { message?: string; code?: string; status?: number } | null | undefined

/** Turn what the database or the network says into a sentence a person can act on. */
export function classifyHiringError(err: Raw): HiringRequestError {
  const message = (err?.message ?? '').trim()
  const code = err?.code ?? ''
  if (/JWT|not authenticated|Auth session missing/i.test(message) || code === 'PGRST301' || err?.status === 401) {
    return new HiringRequestError('auth', 'Your session has expired. Sign in again — what you typed is kept on this page.')
  }
  if (message.startsWith('HIRING_FORBIDDEN') || code === '42501') {
    return new HiringRequestError('forbidden', 'Your access level does not allow this.')
  }
  if (message.startsWith('HIRING_NOT_FOUND')) return new HiringRequestError('not_found', 'This is not there any more.')
  if (message.startsWith('HIRING_DUPLICATE_PHONE')) {
    return new HiringRequestError('duplicate_phone', 'Another candidate already has this phone number.')
  }
  if (message.startsWith('HIRING_INVALID')) {
    return new HiringRequestError('invalid', message.replace(/^HIRING_INVALID:\s*/, '') || 'Check the details and try again.')
  }
  if (/failed to fetch|networkerror|load failed|network request failed|timeout|aborted/i.test(message) || err?.status === 0) {
    return new HiringRequestError('uncertain', 'Could not confirm the save. Nothing is lost — try again.')
  }
  return new HiringRequestError('unknown', 'Something went wrong. Nothing was confirmed saved — try again.')
}

type Result<T> = { data: T | null; error: Raw }

async function call<T>(run: () => PromiseLike<Result<T>>): Promise<T> {
  let res: Result<T>
  try {
    res = await run()
  } catch (e) {
    throw classifyHiringError({ message: e instanceof Error ? e.message : 'Failed to fetch', status: 0 })
  }
  if (res.error) throw classifyHiringError(res.error)
  return res.data as T
}

export type HiringAccess = { can_create: boolean; can_edit: boolean; can_manage: boolean }
export const fetchMyAccess = (s: Supabase) => call<HiringAccess>(() => s.rpc('hiring_my_access'))

export type CandidateFilter = {
  q?: string
  /** A department id, or 'unsorted' for people with no role yet. */
  department_id?: string
  role_id?: string
  source?: Source | ''
  /** A stage; 'idle' = not joined and nothing has happened for 24 months; 'not_joined' = anyone but Joined. */
  stage?: Stage | 'idle' | 'not_joined'
  /** People put forward for this opening. */
  opening_id?: string
  /** People NOT on this opening ("from your pool"). */
  not_opening_id?: string
  rating_min?: number
  exp_min?: number
  exp_max?: number
  salary_max?: number
  needs_details?: boolean
  from?: string
  to?: string
  sort?: Sort
  limit?: number
  offset?: number
}
export const fetchCandidatePage = (s: Supabase, filter: CandidateFilter) =>
  call<CandidatePage>(() => s.rpc('hiring_candidate_list', { p_filter: filter }))

export const fetchCandidate = (s: Supabase, id: string) =>
  call<CandidateDetail>(() => s.rpc('get_hiring_candidate', { p_candidate_id: id }))

/** Every department and role, switched-off ones included (the screens decide what to offer). */
export async function fetchCatalog(s: Supabase): Promise<{ departments: Department[]; roles: Role[] }> {
  const [d, r] = await Promise.all([
    call<Department[]>(() => s.from('hiring_departments').select('id, name, sort_order, is_active').order('sort_order').order('name')),
    call<Role[]>(() => s.from('hiring_roles').select('id, department_id, name, sort_order, is_active').order('sort_order').order('name')),
  ])
  return { departments: d ?? [], roles: r ?? [] }
}

/** What the candidate form sends. Text stays text; the database parses and checks it again. */
export type CandidateInput = {
  full_name: string
  phone: string
  email: string
  city: string
  current_company: string
  current_job_title: string
  total_experience_years: string
  furniture_experience_years: string
  current_salary: string
  expected_salary: string
  notice_period: string
  languages: string
  /** A list, or one comma-separated line: the database splits and de-duplicates either. */
  skills: string[] | string
  rating: number | null
  summary: string
  notes: string
  source: Source
  source_detail: string
  role_ids: string[]
  consent: boolean
  consent_how: string
}

export type SaveCandidateResult = { status: 'created' | 'saved' | 'duplicate'; id: string; full_name: string; candidate_no: number }

export const saveCandidate = (s: Supabase, submissionId: string | null, candidateId: string | null, input: Partial<CandidateInput>) =>
  call<SaveCandidateResult>(() => s.rpc('save_hiring_candidate', { p_submission_id: submissionId, p_candidate_id: candidateId, p: input }))

export type FileRecord = { path: string; file_name: string; mime_type: string; size_bytes: number; kind: FileKind }
export const addFiles = (s: Supabase, candidateId: string, files: FileRecord[]) =>
  call<{ added: number }>(() => s.rpc('add_hiring_files', { p_candidate_id: candidateId, p_files: files }))

export const removeFile = (s: Supabase, fileId: string) =>
  call<{ path: string; candidate_id: string }>(() => s.rpc('remove_hiring_file', { p_file_id: fileId }))

export type ImportRow = Partial<Omit<CandidateInput, 'skills' | 'role_ids' | 'consent' | 'rating'>> & { row: number; skills?: string }
export type ImportResult = {
  created: number
  duplicates: { row: number; id: string; full_name: string }[]
  refused: { row: number; why: string }[]
}
export const importCandidates = (s: Supabase, source: Source, sourceDetail: string, rows: ImportRow[]) =>
  call<ImportResult>(() => s.rpc('import_hiring_candidates', { p_source: source, p_source_detail: sourceDetail || null, p_rows: rows }))

export const saveDepartment = (s: Supabase, id: string | null, name: string, isActive: boolean) =>
  call<Department>(() => s.rpc('save_hiring_department', { p_id: id, p_name: name, p_is_active: isActive }))

export const saveRole = (s: Supabase, id: string | null, departmentId: string | null, name: string, isActive: boolean) =>
  call<Role>(() => s.rpc('save_hiring_role', { p_id: id, p_department_id: departmentId, p_name: name, p_is_active: isActive }))

export type SetStageResult = { status: 'moved' | 'unchanged'; stage: Stage; stage_reason: NotSuitableReason | null }
export const setStage = (s: Supabase, candidateId: string, stage: Stage, reason: NotSuitableReason | null = null, note = '') =>
  call<SetStageResult>(() => s.rpc('set_hiring_stage', { p_candidate_id: candidateId, p_stage: stage, p_reason: reason, p_note: note || null }))

// ── Openings (20271036000000) ───────────────────────────────────────────────

type OpeningRow = Omit<Opening, 'stages'> & { hiring_candidate_openings: { hiring_candidates: { stage: Stage } | null }[] }
const OPENING_SELECT = 'id, opening_no, role_id, title, seats, urgent, salary_min, salary_max, must_haves, target_date, notes, status, closed_at, created_at, role:hiring_roles(name, department_id), hiring_candidate_openings(hiring_candidates(stage))'
const toOpening = ({ hiring_candidate_openings: links, ...o }: OpeningRow): Opening =>
  ({ ...o, stages: links.map(l => l.hiring_candidates?.stage).filter((x): x is Stage => !!x) })

/** Every opening with the stage of each person on it (a direct read: the table's policy checks access). */
export async function fetchOpenings(s: Supabase): Promise<Opening[]> {
  const rows = await call<OpeningRow[]>(() => s.from('hiring_openings').select(OPENING_SELECT).order('created_at', { ascending: false }))
  return (rows ?? []).map(toOpening)
}

export async function fetchOpening(s: Supabase, id: string): Promise<Opening> {
  const row = await call<OpeningRow | null>(() => s.from('hiring_openings').select(OPENING_SELECT).eq('id', id).maybeSingle())
  if (!row) throw new HiringRequestError('not_found', 'This opening is not there any more.')
  return toOpening(row)
}

/** The openings one candidate is on. */
export async function fetchCandidateOpenings(s: Supabase, candidateId: string): Promise<string[]> {
  const rows = await call<{ opening_id: string }[]>(() => s.from('hiring_candidate_openings').select('opening_id').eq('candidate_id', candidateId))
  return (rows ?? []).map(r => r.opening_id)
}

export type OpeningInput = {
  role_id: string
  title: string
  seats: string
  urgent: boolean
  salary_min: string
  salary_max: string
  must_haves: string[]
  target_date: string
  notes: string
  status: OpeningStatus
}
export const saveOpening = (s: Supabase, id: string | null, input: OpeningInput) =>
  call<{ id: string; opening_no: number; status: OpeningStatus }>(() => s.rpc('save_hiring_opening', { p_id: id, p: input }))

export const setCandidateOpening = (s: Supabase, candidateId: string, openingId: string, on: boolean) =>
  call<{ status: 'added' | 'removed' | 'unchanged' }>(() =>
    s.rpc('set_hiring_candidate_opening', { p_candidate_id: candidateId, p_opening_id: openingId, p_on: on }))

export type ScreeningInput = {
  expected_salary: string
  notice_period: string
  furniture_experience_years: string
  will_relocate: Relocate | ''
  leaving_reason: string
}
export const saveScreening = (s: Supabase, candidateId: string, input: ScreeningInput) =>
  call<{ status: 'saved' | 'unchanged' }>(() => s.rpc('save_hiring_screening', { p_candidate_id: candidateId, p: input }))

// ── Strengths and weaknesses (20271050000000) ──
export const saveAssessment = (s: Supabase, candidateId: string, input: { strengths: string; weaknesses: string }) =>
  call<{ status: 'saved' | 'unchanged' }>(() => s.rpc('save_hiring_assessment', { p_candidate_id: candidateId, p: input }))

// ── Piece 4a: interviews (20271037000000) ──
export const fetchPeople = (s: Supabase) => call<{ id: string; full_name: string | null }[]>(() => s.rpc('hiring_people'))

export type InterviewInput = {
  candidate_id: string; opening_id: string | null; round: Round; scheduled_at: string; place: Place
  place_detail: string; notes: string; panel: string[]
}
export const saveInterview = (s: Supabase, id: string | null, input: InterviewInput) =>
  call<{ id: string; interview_no: number }>(() => s.rpc('save_hiring_interview', { p_id: id, p: input }))
export const setInterviewStatus = (s: Supabase, id: string, status: InterviewStatus) =>
  call<{ status: 'saved' | 'unchanged' }>(() => s.rpc('set_hiring_interview_status', { p_id: id, p_status: status }))

export type ScorecardInput = Record<ScorePoint, number | null> & { salary_fit: SalaryFit | ''; decision: Decision | ''; remarks: string }
export const saveScorecard = (s: Supabase, interviewId: string, input: ScorecardInput) =>
  call<{ status: 'submitted' | 'updated' }>(() => s.rpc('save_hiring_scorecard', { p_interview_id: interviewId, p: input }))
export const savePrivateNote = (s: Supabase, candidateId: string, body: string) =>
  call<{ status: 'saved' | 'removed' }>(() => s.rpc('save_hiring_private_note', { p_candidate_id: candidateId, p_body: body }))

export const fetchMyInterviews = (s: Supabase) => call<MyInterview[]>(() => s.rpc('my_hiring_interviews'))
export const fetchInterview = (s: Supabase, id: string) => call<InterviewDetail>(() => s.rpc('get_hiring_interview', { p_id: id }))
export const fetchCandidateInterviews = (s: Supabase, candidateId: string) =>
  call<{ interviews: Interview[]; my_note: { body: string; updated_at: string } | null }>(() =>
    s.rpc('hiring_candidate_interviews', { p_candidate_id: candidateId }))
export const fetchOverdueScorecards = (s: Supabase) => call<OverdueCard[]>(() => s.rpc('hiring_overdue_scorecards'))

// ── Piece 4b: the offer (20271038000000) ──
export type OfferInput = { salary: string; joining_date: string; status: OfferStatus; reason: string }
export const saveOffer = (s: Supabase, candidateId: string, input: OfferInput) =>
  call<{ status: 'saved' | 'unchanged' }>(() => s.rpc('save_hiring_offer', { p_candidate_id: candidateId, p: input }))

// ── Piece 5: the AI resume reader (/api/hiring/read-resume, 20271041000000) ──
/** Read the candidate's newest resume with AI. Never throws: a failure comes back as { ok: false, error }. */
export async function readResume(s: Supabase, candidateId: string): Promise<ReadResumeReply> {
  const { data: { session } } = await s.auth.getSession()
  if (!session) return { ok: false, code: 'auth', error: 'Sign in again.' }
  try {
    const res = await fetch('/api/hiring/read-resume', {
      method: 'POST', body: JSON.stringify({ candidateId }),
      headers: { 'content-type': 'application/json', Authorization: `Bearer ${session.access_token}` },
    })
    const body = await res.json().catch(() => null) as ReadResumeReply | null
    return body ?? { ok: false, code: 'failed', error: 'The resume could not be read. Try again.' }
  } catch {
    return { ok: false, code: 'failed', error: 'No connection. Check the network and try again.' }
  }
}

/** What a reading did, in one sentence. */
export function readResumeNote(r: ReadResumeReply): string {
  if (!r.ok) return r.error
  const names = [...new Set(r.filled.map(f => FIELD_LABELS[f] ?? f))]
  const filled = names.length ? `AI filled ${names.join(', ')}.` : 'AI found nothing new to fill.'
  return r.phone_taken_by ? `${filled} The phone number on it is already on candidate #${r.phone_taken_by}.` : filled
}

/** The must-have checks of one candidate, or of everyone on one opening (a direct read: the table's policy checks access). */
export async function fetchFits(s: Supabase, by: { candidateId: string } | { openingId: string }): Promise<CandidateFit[]> {
  const q = s.from('hiring_candidate_openings').select('candidate_id, opening_id, fit_for, fit_missing')
  return (await call<CandidateFit[]>(() => ('candidateId' in by ? q.eq('candidate_id', by.candidateId) : q.eq('opening_id', by.openingId)))) ?? []
}

/** The ids of the list page a candidate was opened from, for Previous / Next. Lost on reload. */
export const listOrder: { ids: string[] } = { ids: [] }
