'use client'

// New quotation, but the client is not a lead yet (owner, 9 Dec 2026): add the lead HERE, in the same window, instead of going
// Modules → Sales → Lead Master → Add lead and back. The same fields and checks as Sales' Add lead (LeadFields.tsx: the number is
// checked as it is typed, one lead per number), and create_sales_lead decides who holds it, exactly as from Sales. The saved lead
// goes straight on to the quotation. No files here: the next step reads the client's message or file anyway; the link at the
// bottom opens Sales' full Add lead, which brings the person back to this window with the lead chosen.

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ExternalLink } from 'lucide-react'
import { AppLink as Link } from '@/components/ui/AppLink'
import type { createClient } from '@/lib/supabase/client'
import { createLead, SALES_KEY, SalesRequestError, type SalesLead } from '@/lib/salesLeads/api'
import { EMPTY_FORM, toInput, validateLead, type LeadForm } from '@/lib/salesLeads/validation'
import { ContactFields, phoneCanSave, PhoneField, RequirementField, SourceField, usePhoneStatus } from '@/components/salesLeads/LeadFields'
import s from './quotations.module.css'

type Supabase = ReturnType<typeof createClient>

/** Sales' Add lead, which comes back to New quotation with the saved lead chosen (AddLeadScreen reads `for`). */
export const FULL_ADD_LEAD = '/sales/lead-master/new?for=quotation'

/** What was typed in the lead search becomes the start of the form: a number goes in the number, anything else is the name. */
export function formFromSearch(typed: string): LeadForm {
  const t = typed.trim()
  if (!t) return EMPTY_FORM
  if (/^[+\d\s()-]+$/.test(t)) {
    const digits = t.replace(/\D/g, '')
    // +91 98765 43210 or 919876543210: the country code is already chosen as 91.
    return { ...EMPTY_FORM, number: digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits }
  }
  return { ...EMPTY_FORM, name: t }
}

export function NewLeadInline({ supabase, typed, onBack, onLead }: {
  supabase: Supabase
  typed: string
  onBack: () => void
  /** The new lead, or the existing one the person chose to use instead. */
  onLead: (lead: SalesLead) => void
}) {
  const qc = useQueryClient()
  const [form, setForm] = useState<LeadForm>(() => formFromSearch(typed))
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState('')
  /** The number was free when checked but somebody added it before the save. */
  const [raced, setRaced] = useState<SalesLead | null>(null)
  const phone = usePhoneStatus(supabase, form.countryCode, form.number)
  const errors = validateLead(form)
  const existing = phone.kind === 'taken' ? phone.lead : raced
  // 'stage' only comes back for a lead this person may open (sales_lead_json): only such a lead can carry their quotation.
  const usable = existing && 'stage' in existing ? existing : null
  const canSave = !existing && phoneCanSave(phone) && Object.keys(errors).length === 0

  const change = (patch: Partial<LeadForm>) => {
    setForm(f => ({ ...f, ...patch }))
    setProblem('')
    if ('number' in patch || 'countryCode' in patch) setRaced(null)
  }

  async function save() {
    if (!canSave || saving) return
    setSaving(true); setProblem('')
    try {
      const result = await createLead(supabase, toInput(form))
      void qc.invalidateQueries({ queryKey: [SALES_KEY] })
      if (result.status === 'duplicate') { setRaced(result.lead); return }
      void qc.invalidateQueries({ queryKey: ['quotations', 'lead-pick'] })
      onLead(result.lead)
    } catch (e) {
      setProblem(e instanceof SalesRequestError ? e.message : 'Something went wrong. Nothing was confirmed saved: try again.')
    } finally {
      setSaving(false)
    }
  }

  const missing: string[] = []
  if (!phoneCanSave(phone) && !existing) missing.push('a valid mobile number')
  if (errors.source) missing.push('a lead source')
  const why = problem || (missing.length > 0 ? `Still needed: ${missing.join(' and ')}` : '')

  return (
    <div className={s.newLead}>
      <div className={s.row}><b>New lead</b><span className={`${s.small} ${s.muted}`}>saved in Sales, received today</span><span className={s.spacer} />
        <button type="button" className={`${s.btn} ${s.btnSm}`} disabled={saving} onClick={onBack}>Back to the list</button></div>
      <fieldset className={s.newLeadFields} disabled={saving}>
        <PhoneField form={form} onChange={change} status={phone} inputId="quote-lead-phone" />
        {raced && phone.kind !== 'taken' && <div className={`${s.notice} ${s.noticeWarn}`} role="alert">Somebody added this number as lead #{raced.lead_no} a moment ago.</div>}
        {existing && (usable
          ? <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={() => onLead(usable)}>Make the quotation for lead #{usable.lead_no}</button>
          : <p className={`${s.small} ${s.muted}`} style={{ margin: 0 }}>That lead is not one you can open, so the quotation cannot be made on it here. Ask {existing.holder_name ?? 'whoever allots leads'}.</p>)}
        {!existing && (
          <>
            <SourceField form={form} onChange={change} />
            <ContactFields form={form} onChange={change} errors={errors} idPrefix="quote-lead" />
            <RequirementField form={form} onChange={change} errors={errors} idPrefix="quote-lead" rows={2} />
          </>
        )}
      </fieldset>
      {!existing && (
        <div className={s.row} style={{ gap: 10, flexWrap: 'wrap' }}>
          <button type="button" className={`${s.btn} ${s.btnPrimary}`} disabled={!canSave || saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save lead and continue'}</button>
          <span className={`${s.small} ${problem ? s.bad : s.muted}`} role={problem ? 'alert' : undefined} aria-live="polite">{why}</span>
        </div>
      )}
      <Link className={`${s.small} ${s.newLeadFull}`} href={FULL_ADD_LEAD}>Need to attach files? Open the full Add lead in Sales <ExternalLink size={12} aria-hidden /></Link>
    </div>
  )
}
