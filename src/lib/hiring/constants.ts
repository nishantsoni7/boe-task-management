// Hiring — the closed vocabularies and the shapes the database functions answer with
// (migration 20271034000000_hiring_resume_bank.sql). The source keys must match the table's CHECK.

export const HIRING_MODULE_KEY = 'hiring'
export const HIRING_KEY = 'hiring' // react-query key prefix

// The channels BOE uses today come first (owner, 18 Dec 2026): WhatsApp, Instagram, Meta ads, Google Form, Indeed,
// WorkIndia.
export const SOURCES = [
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'instagram', label: 'Instagram' },
  { value: 'meta_ad', label: 'Meta ad (lead form)' },
  { value: 'google_form', label: 'Google Form' },
  { value: 'indeed', label: 'Indeed' },
  { value: 'workindia', label: 'WorkIndia' },
  { value: 'facebook', label: 'Facebook' },
  { value: 'linkedin', label: 'LinkedIn' },
  { value: 'naukri', label: 'Naukri' },
  { value: 'apna', label: 'Apna' },
  { value: 'job_portal', label: 'Other job portal' },
  { value: 'email', label: 'Email' },
  { value: 'website', label: 'Website' },
  { value: 'apply_page', label: 'Apply page' },
  { value: 'walk_in', label: 'Walk-in' },
  { value: 'referral', label: 'Staff referral' },
  { value: 'consultant', label: 'Consultant' },
  { value: 'old_resume', label: 'Old resume' },
  { value: 'other', label: 'Other' },
] as const
export type Source = (typeof SOURCES)[number]['value']

export const FILE_KINDS = [
  { value: 'resume', label: 'Resume' },
  { value: 'portfolio', label: 'Portfolio' },
  { value: 'work_photo', label: 'Photo of work' },
  { value: 'other', label: 'Other' },
] as const
export type FileKind = (typeof FILE_KINDS)[number]['value']

export const SORTS = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'name', label: 'Name A–Z' },
  { value: 'experience', label: 'Most experience' },
  { value: 'rating', label: 'Highest rating' },
] as const
export type Sort = (typeof SORTS)[number]['value']

// Where a candidate stands (20271035000000). The line runs New → Joined; the three exits leave it from any stage, and
// any stage can move to any other (a person in the pool comes back for the next vacancy).
export const LINE_STAGES = [
  { value: 'new', label: 'New' },
  { value: 'screening', label: 'Screening' },
  { value: 'shortlisted', label: 'Shortlisted' },
  { value: 'interview', label: 'Interview' },
  { value: 'offer', label: 'Offer' },
  { value: 'joined', label: 'Joined' },
] as const
export const EXIT_STAGES = [
  { value: 'talent_pool', label: 'Talent pool' },
  { value: 'not_suitable', label: 'Not suitable' },
  { value: 'withdrew', label: 'Withdrew / no reply' },
] as const
export const STAGES = [...LINE_STAGES, ...EXIT_STAGES]
export type Stage = (typeof STAGES)[number]['value']

export const NOT_SUITABLE_REASONS = [
  { value: 'salary_too_high', label: 'Salary too high' },
  { value: 'too_little_experience', label: 'Too little experience' },
  { value: 'over_experienced', label: 'Over experienced' },
  { value: 'age_limit', label: 'Age limit' },
  { value: 'wrong_location', label: 'Wrong location' },
  { value: 'no_furniture_experience', label: 'No furniture experience' },
  { value: 'poor_communication', label: 'Poor communication' },
  { value: 'did_not_come', label: 'Did not come' },
  { value: 'changes_jobs_often', label: 'Changes jobs too often' },
  { value: 'failed_trade_test', label: 'Failed the trade test' },
  { value: 'other', label: 'Other (write why)' },
] as const
export type NotSuitableReason = (typeof NOT_SUITABLE_REASONS)[number]['value']

// Openings (20271036000000).
export const OPENING_STATUSES = [
  { value: 'open', label: 'Open' },
  { value: 'on_hold', label: 'On hold' },
  { value: 'closed', label: 'Closed' },
] as const
export type OpeningStatus = (typeof OPENING_STATUSES)[number]['value']

export const RELOCATE = [
  { value: 'yes', label: 'Yes' },
  { value: 'maybe', label: 'Maybe' },
  { value: 'no', label: 'No' },
] as const
export type Relocate = (typeof RELOCATE)[number]['value']

export type Opening = {
  id: string
  opening_no: number
  role_id: string
  title: string | null
  seats: number
  urgent: boolean
  salary_min: number | null
  salary_max: number | null
  must_haves: string[]
  target_date: string | null
  notes: string | null
  status: OpeningStatus
  closed_at: string | null
  created_at: string
  role: { name: string; department_id: string } | null
  /** The stage of each person put forward. */
  stages: Stage[]
}

/** "Carpenter" or the opening's own title. */
export const openingName = (o: Pick<Opening, 'title' | 'role'>) => o.title || o.role?.name || 'Opening'

export const labelOf = (list: readonly { value: string; label: string }[], value: string | null | undefined) =>
  list.find(o => o.value === value)?.label ?? value ?? ''

export type Department = { id: string; name: string; sort_order: number; is_active: boolean }
export type Role = { id: string; department_id: string; name: string; sort_order: number; is_active: boolean }

export type CandidateSummary = {
  id: string
  candidate_no: number
  full_name: string
  phone: string | null
  city: string | null
  current_company: string | null
  current_job_title: string | null
  total_experience_years: number | null
  expected_salary: number | null
  rating: number | null
  source: Source
  skills: string[]
  created_at: string
  file_count: number
  roles: { id: string; name: string; department_id: string }[]
  stage: Stage
  stage_reason: NotSuitableReason | null
  stage_note: string | null
  last_activity_at: string
}

export type CandidatePage = {
  total: number
  counts: {
    all: number
    unsorted: number
    by_department: Record<string, number>
    stages_all: number
    by_stage: Partial<Record<Stage, number>>
    /** Not joined, and nothing has happened for 24 months. */
    idle: number
  }
  rows: CandidateSummary[]
}

export type Candidate = {
  id: string
  candidate_no: number
  full_name: string
  phone: string | null
  email: string | null
  city: string | null
  current_company: string | null
  current_job_title: string | null
  total_experience_years: number | null
  furniture_experience_years: number | null
  current_salary: number | null
  expected_salary: number | null
  notice_period: string | null
  languages: string | null
  skills: string[]
  rating: number | null
  summary: string | null
  notes: string | null
  source: Source
  source_detail: string | null
  consent_at: string | null
  consent_how: string | null
  stage: Stage
  stage_reason: NotSuitableReason | null
  stage_note: string | null
  stage_changed_at: string | null
  will_relocate: Relocate | null
  leaving_reason: string | null
  strengths: string | null
  weaknesses: string | null
  offer_salary: number | null
  offer_joining_date: string | null
  offer_status: OfferStatus | null
  offer_reason: string | null
  offer_changed_at: string | null
  ai_read_at: string | null
  created_at: string
  created_by_name: string | null
  updated_at: string
  updated_by_name: string | null
}

export type CandidateFile = {
  id: string
  path: string
  file_name: string
  mime_type: string
  size_bytes: number
  kind: FileKind
  created_at: string
  uploaded_by_name: string | null
}

export type CandidateEvent = {
  kind: 'added' | 'edited' | 'files_added' | 'file_removed' | 'imported' | 'stage' | 'opening_added' | 'opening_removed' | 'screened' | 'interview' | 'offer' | 'ai_read'
  detail: {
    phone_taken_by?: number | null
    fields?: string[]; files?: string[]; file?: string; source?: string; source_detail?: string | null
    from?: Stage; to?: Stage; reason?: NotSuitableReason | null; note?: string | null; opening_no?: number
    action?: 'booked' | 'moved' | 'changed' | 'scorecard' | InterviewStatus; interview_no?: number; round?: Round
    status?: OfferStatus
  }
  at: string
  actor_name: string | null
}

export type CandidateDetail = {
  candidate: Candidate
  roles: { id: string; name: string; department_id: string; department_name: string }[]
  files: CandidateFile[]
  events: CandidateEvent[]
}

/** The words for a field name in the history ("Expected salary changed"). */
export const FIELD_LABELS: Record<string, string> = {
  full_name: 'name', phone_e164: 'phone', email: 'email', city: 'city', current_company: 'company',
  current_job_title: 'current job', total_experience_years: 'experience', furniture_experience_years: 'furniture experience',
  current_salary: 'current salary', expected_salary: 'expected salary', notice_period: 'notice period',
  languages: 'languages', skills: 'skills', rating: 'rating', summary: 'why this person', notes: 'notes',
  source: 'source', source_detail: 'source detail', consent_at: 'consent', consent_how: 'consent', roles: 'roles',
  will_relocate: 'will relocate', leaving_reason: 'why leaving',
  offer_salary: 'salary offered', offer_joining_date: 'joining date', offer_status: 'offer status', offer_reason: 'why declined',
  role: 'role', strengths: 'strengths', weaknesses: 'weaknesses',
}

// ── Piece 4a: interviews (20271037000000; every list matches a CHECK there) ──
export const ROUNDS = [
  { value: 'phone_round', label: 'Phone round' },
  { value: 'first_meeting', label: 'First meeting' },
  { value: 'trade_test', label: 'Trade test' },
  { value: 'design_task', label: 'Design task' },
  { value: 'owner_round', label: 'Owner round' },
] as const
export type Round = (typeof ROUNDS)[number]['value']

export const PLACES = [
  { value: 'office', label: 'Office' },
  { value: 'factory', label: 'Factory' },
  { value: 'video', label: 'Video call' },
  { value: 'phone', label: 'Phone' },
] as const
export type Place = (typeof PLACES)[number]['value']

export const INTERVIEW_STATUSES = [
  { value: 'booked', label: 'Booked' },
  { value: 'done', label: 'Came' },
  { value: 'no_show', label: 'Did not come' },
  { value: 'cancelled', label: 'Cancelled' },
] as const
export type InterviewStatus = (typeof INTERVIEW_STATUSES)[number]['value']

export const SCORE_POINTS = [
  { value: 'skill', label: 'Skill for the role' },
  { value: 'experience', label: 'Experience fit' },
  { value: 'communication', label: 'Communication' },
  { value: 'attitude', label: 'Attitude and team fit' },
  { value: 'stability', label: 'Will they stay?' },
] as const
export type ScorePoint = (typeof SCORE_POINTS)[number]['value']

export const SALARY_FITS = [
  { value: 'within', label: 'Within range' },
  { value: 'a_little_above', label: 'A little above' },
  { value: 'too_high', label: 'Too high' },
] as const
export type SalaryFit = (typeof SALARY_FITS)[number]['value']

export const DECISIONS = [
  { value: 'strong_yes', label: 'Strong yes' },
  { value: 'yes', label: 'Yes' },
  { value: 'maybe', label: 'Maybe' },
  { value: 'no', label: 'No' },
] as const
export type Decision = (typeof DECISIONS)[number]['value']

export type Scorecard = Record<ScorePoint, number> & {
  interviewer_id: string; interviewer_name?: string | null; salary_fit: SalaryFit; decision: Decision; remarks: string | null
  submitted_at: string; updated_at: string
}

export type Interview = {
  id: string
  interview_no: number
  candidate_id: string
  round: Round
  scheduled_at: string
  place: Place
  place_detail: string | null
  notes: string | null
  status: InterviewStatus
  created_at: string
  opening: { id: string; opening_no: number; title: string | null; role_name: string; must_haves: string[]; salary_min: number | null; salary_max: number | null } | null
  panel: { id: string; full_name: string | null; submitted: boolean }[]
  my_card: Omit<Scorecard, 'interviewer_name'> | null
  on_panel: boolean
  /** The cards this reader may see: none for a panel member who has not submitted yet. */
  cards: Scorecard[]
}

/** One round opened from /my-interviews: what an interviewer with no Hiring access may see. */
export type InterviewDetail = Interview & {
  can_manage: boolean
  candidate: {
    id: string; candidate_no: number; full_name: string; phone: string | null; city: string | null
    current_company: string | null; current_job_title: string | null; total_experience_years: number | null
    furniture_experience_years: number | null; expected_salary: number | null; notice_period: string | null
    skills: string[]; summary: string | null; will_relocate: Relocate | null; leaving_reason: string | null; stage: Stage
  }
  files: CandidateFile[]
}

export type MyInterview = Pick<Interview, 'id' | 'interview_no' | 'round' | 'scheduled_at' | 'place' | 'place_detail' | 'status'> & {
  candidate_name: string; submitted: boolean
}

export type OverdueCard = { id: string; interview_no: number; round: Round; scheduled_at: string; candidate_id: string; candidate_name: string; missing: string[] }

/** An `<input type="datetime-local">` value, read and written in India time whatever the device's zone. */
export const toIstInput = (iso: string) => new Date(new Date(iso).getTime() + 330 * 60_000).toISOString().slice(0, 16)
export const fromIstInput = (local: string) => (local ? `${local}:00+05:30` : '')

// ── Piece 4b: the offer (20271038000000; matches its CHECK) ──
export const OFFER_STATUSES = [
  { value: 'offered', label: 'Offered' },
  { value: 'accepted', label: 'Accepted' },
  { value: 'declined', label: 'Declined' },
] as const
export type OfferStatus = (typeof OFFER_STATUSES)[number]['value']

// ── Piece 5: the AI's must-have check (20271041000000) ──
export type CandidateFit = { candidate_id: string; opening_id: string; fit_for: string[] | null; fit_missing: string[] | null }

/** "Fits 4 of 5 · missing: 2 years", "Must-haves changed: check again", or null when never checked / nothing to check. */
export function fitLine(fit: Pick<CandidateFit, 'fit_for' | 'fit_missing'> | undefined, mustHaves: string[]): string | null {
  if (mustHaves.length === 0) return null
  if (!fit?.fit_for || !fit.fit_missing) return null
  if (fit.fit_for.join('\u0000') !== mustHaves.join('\u0000')) return 'Must-haves changed: check again'
  const met = fit.fit_for.length - fit.fit_missing.length
  return `Fits ${met} of ${fit.fit_for.length}${fit.fit_missing.length ? ` · missing: ${fit.fit_missing.join(', ')}` : ''}`
}

