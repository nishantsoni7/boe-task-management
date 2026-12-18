import { normalizeLeadPhone } from '@/lib/exhibitionLeads/phone'
import type { CandidateInput } from './api'
import type { CandidateDetail, NotSuitableReason, Stage } from './constants'

// The candidate form's state, checks and conversion. The database checks everything again (hiring_parse); these
// checks only say it sooner, next to the box. An edit sends EVERY field: save_hiring_candidate replaces the row.

export type CandidateForm = Omit<CandidateInput, 'skills'> & { skills: string }
export type FormErrors = Partial<Record<keyof CandidateForm, string>>

export const EMPTY_CANDIDATE: CandidateForm = {
  full_name: '', phone: '', email: '', city: '', current_company: '', current_job_title: '',
  total_experience_years: '', furniture_experience_years: '', current_salary: '', expected_salary: '',
  notice_period: '', languages: '', skills: '', rating: null, summary: '', notes: '',
  source: 'walk_in', source_detail: '', role_ids: [], consent: false, consent_how: '',
}

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v))

export function formFromDetail(d: CandidateDetail): CandidateForm {
  const c = d.candidate
  return {
    full_name: c.full_name, phone: str(c.phone), email: str(c.email), city: str(c.city),
    current_company: str(c.current_company), current_job_title: str(c.current_job_title),
    total_experience_years: str(c.total_experience_years), furniture_experience_years: str(c.furniture_experience_years),
    current_salary: str(c.current_salary), expected_salary: str(c.expected_salary),
    notice_period: str(c.notice_period), languages: str(c.languages), skills: c.skills.join(', '),
    rating: c.rating, summary: str(c.summary), notes: str(c.notes), source: c.source, source_detail: str(c.source_detail),
    role_ids: d.roles.map(r => r.id), consent: !!c.consent_at, consent_how: str(c.consent_how),
  }
}

const YEARS = /^\d{1,2}(\.\d)?$/
const MONEY = /^[\d,]{1,9}$/

export function validateCandidate(f: CandidateForm): FormErrors {
  const e: FormErrors = {}
  if (!f.full_name.trim()) e.full_name = 'Enter the name'
  if (f.phone.trim() && !normalizeLeadPhone(f.phone)) e.phone = 'Enter a valid mobile number'
  if (f.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) e.email = 'Enter a valid email'
  for (const k of ['total_experience_years', 'furniture_experience_years'] as const) {
    const v = f[k].trim()
    if (v && (!YEARS.test(v) || Number(v) > 60)) e[k] = 'Years, for example 3 or 2.5'
  }
  for (const k of ['current_salary', 'expected_salary'] as const) {
    if (f[k].trim() && !MONEY.test(f[k].trim())) e[k] = 'Rupees a month, for example 25000'
  }
  if (f.consent && !f.consent_how.trim()) e.consent_how = 'Say how they agreed, for example "Applied through our ad"'
  return e
}

/** Check a move the way the database will, so the person hears it before saving. */
export function stageProblem(stage: Stage, reason: NotSuitableReason | '', note: string): string | null {
  if (stage === 'not_suitable' && !reason) return 'Choose why this person is not suitable.'
  if (stage === 'not_suitable' && reason === 'other' && !note.trim()) return 'Write the reason in a few words.'
  if (note.trim().length > 300) return 'The note can be at most 300 characters.'
  return null
}
