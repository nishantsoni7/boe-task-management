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
}

export type CandidatePage = {
  total: number
  counts: { all: number; unsorted: number; by_department: Record<string, number> }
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
  kind: 'added' | 'edited' | 'files_added' | 'file_removed' | 'imported'
  detail: { fields?: string[]; files?: string[]; file?: string; source?: string; source_detail?: string | null }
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
}
