'use client'

import { SOURCES, type Department, type Role, type Source } from '@/lib/hiring/constants'
import type { CandidateForm, FormErrors } from '@/lib/hiring/form'
import { Field } from '@/components/vendors/VendorBits'
import v from '@/components/vendors/vendors.module.css'
import { RatingInput, RolePicker } from './HiringBits'

// Every field of a candidate, in the order a person reads a resume: who, what for, their work, where they came from,
// and our own view. Only the name is required: a resume dropped in by a walk-in is worth keeping before anyone has
// read it.

type Props = {
  value: CandidateForm
  errors: FormErrors
  onChange: (patch: Partial<CandidateForm>) => void
  departments: Department[]
  roles: Role[]
}

export default function CandidateFields({ value, errors, onChange, departments, roles }: Props) {
  const cls = (k: keyof CandidateForm) => `${v.input}${errors[k] ? ` ${v.invalid}` : ''}`
  const text = (k: keyof CandidateForm, id: string, max: number, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input id={id} className={cls(k)} value={value[k] as string} maxLength={max} autoComplete="off"
           onChange={e => onChange({ [k]: e.target.value } as Partial<CandidateForm>)} {...extra} />
  )
  return (
    <>
      <section className={v.section}>
        <h2 className={v.sectionTitle}>The person</h2>
        <Field label="Full name" required error={errors.full_name} htmlFor="h-name">{text('full_name', 'h-name', 120)}</Field>
        <div className={v.grid2}>
          <Field label="Mobile" error={errors.phone} htmlFor="h-phone">
            {text('phone', 'h-phone', 24, { inputMode: 'tel', placeholder: '98765 43210' })}
          </Field>
          <Field label="Email" error={errors.email} htmlFor="h-email">
            {text('email', 'h-email', 160, { inputMode: 'email', type: 'email' })}
          </Field>
        </div>
        <Field label="City" htmlFor="h-city">{text('city', 'h-city', 80, { placeholder: 'Jodhpur' })}</Field>
      </section>

      <section className={v.section}>
        <h2 className={v.sectionTitle}>Applying for</h2>
        <RolePicker departments={departments} roles={roles} value={value.role_ids} onChange={role_ids => onChange({ role_ids })} />
        <div className={v.hint}>Choose every role this person could fill. Leave it empty if nobody has read the resume yet.</div>
      </section>

      <section className={v.section}>
        <h2 className={v.sectionTitle}>Work</h2>
        <div className={v.grid2}>
          <Field label="Current job" htmlFor="h-job">{text('current_job_title', 'h-job', 120, { placeholder: 'Carpenter' })}</Field>
          <Field label="Current company" htmlFor="h-company">{text('current_company', 'h-company', 120)}</Field>
          <Field label="Total experience (years)" error={errors.total_experience_years} htmlFor="h-exp">
            {text('total_experience_years', 'h-exp', 4, { inputMode: 'decimal', placeholder: '0 for a fresher' })}
          </Field>
          <Field label="In furniture (years)" error={errors.furniture_experience_years} htmlFor="h-fexp">
            {text('furniture_experience_years', 'h-fexp', 4, { inputMode: 'decimal' })}
          </Field>
          <Field label="Current salary (Rs a month)" error={errors.current_salary} htmlFor="h-cur">
            {text('current_salary', 'h-cur', 9, { inputMode: 'numeric' })}
          </Field>
          <Field label="Expected salary (Rs a month)" error={errors.expected_salary} htmlFor="h-exp-sal">
            {text('expected_salary', 'h-exp-sal', 9, { inputMode: 'numeric' })}
          </Field>
          <Field label="Notice period" htmlFor="h-notice">{text('notice_period', 'h-notice', 60, { placeholder: '15 days' })}</Field>
          <Field label="Languages" htmlFor="h-lang">{text('languages', 'h-lang', 120, { placeholder: 'Hindi, English' })}</Field>
        </div>
        <Field label="Skills" htmlFor="h-skills" hint="Separate with commas, for example: Sheesham, polishing, AutoCAD">
          {text('skills', 'h-skills', 1200)}
        </Field>
      </section>

      <section className={v.section}>
        <h2 className={v.sectionTitle}>Where they came from</h2>
        <div className={v.grid2}>
          <Field label="Source" htmlFor="h-source">
            <select id="h-source" className={v.select} value={value.source} onChange={e => onChange({ source: e.target.value as Source })}>
              {SOURCES.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </Field>
          <Field label="Which ad, post or person" htmlFor="h-sdetail">
            {text('source_detail', 'h-sdetail', 120, { placeholder: 'Instagram ad, Dec 2026' })}
          </Field>
        </div>
        <label className={v.switchRow}>
          <input type="checkbox" checked={value.consent} onChange={e => onChange({ consent: e.target.checked })} />
          They agreed that we keep their resume for future openings
        </label>
        {value.consent && (
          <Field label="How they agreed" error={errors.consent_how} htmlFor="h-consent">
            {text('consent_how', 'h-consent', 200, { placeholder: 'Applied through our ad' })}
          </Field>
        )}
      </section>

      <section className={v.section}>
        <h2 className={v.sectionTitle}>Our view</h2>
        <Field label="Rating"><RatingInput value={value.rating} onChange={rating => onChange({ rating })} /></Field>
        <Field label="Why this person, in one line" htmlFor="h-summary">{text('summary', 'h-summary', 300)}</Field>
        <Field label="Notes" htmlFor="h-notes">
          <textarea id="h-notes" rows={3} className={v.textarea} value={value.notes} maxLength={4000}
                    onChange={e => onChange({ notes: e.target.value })} />
        </Field>
      </section>
    </>
  )
}
