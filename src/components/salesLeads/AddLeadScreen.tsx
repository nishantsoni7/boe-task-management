'use client'

import { AppLink as Link } from '@/components/ui/AppLink'
import { useMemo, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useQueryClient } from '@tanstack/react-query'
import { Lock, Upload } from 'lucide-react'
import { LoadingScreen } from '@/components/ui/atoms'
import { usePermissionContext } from '@/hooks/queries/usePermissionContext'
import { useSalesAccess } from '@/hooks/useSalesAccess'
import { createLead, recordEnquiry, SALES_KEY, SalesRequestError, type SalesLead } from '@/lib/salesLeads/api'
import { sourceLabel } from '@/lib/salesLeads/constants'
import { dayLabelLong } from '@/lib/salesLeads/format'
import { EMPTY_FORM, toInput, validateLead, type LeadForm } from '@/lib/salesLeads/validation'
import { istToday } from '@/lib/istDate'
import { createClient } from '@/lib/supabase/client'
import { EnquiryFilesField, useEnquiryFiles, usePageFiles } from './AddLeadFiles'
import { ContactFields, DupCallout, phoneCanSave, PhoneField, RequirementField, SourceField, usePhoneStatus } from './LeadFields'
import { SalesFrame } from './SalesFrame'
import s from './salesLeads.module.css'

// Add lead: the number, where it came from, and whatever else is known. The database gives the lead to the person
// who adds it when they work leads themselves (a salesperson); otherwise it is saved NOT allotted and chosen later,
// from the list. This screen only reads the answer. The received date is today in India, filled in by the database.
// Since 2026-12-07 the screen is two columns (who it is, what they asked for) so it needs no scrolling on a laptop, and the
// photos and files of the enquiry go with the lead (AddLeadFiles.tsx).
// Opened from New quotation (`?for=quotation`, 9 Dec 2026): saving goes back to the New quotation window with this lead chosen,
// and "Back to the quotation" returns without saving.

const filesWord = (n: number) => (n === 1 ? '1 file' : `${n} files`)

export function AddLeadScreen() {
  const { ready } = usePermissionContext()
  const { canCreate, canAssign } = useSalesAccess()
  const router = useRouter()
  const forQuote = useSearchParams().get('for') === 'quotation'
  const queryClient = useQueryClient()
  const supabase = useMemo(() => createClient(), [])
  const [form, setForm] = useState<LeadForm>(EMPTY_FORM)
  /** Saving the lead, then uploading its files. */
  const [phase, setPhase] = useState<'idle' | 'saving' | 'files'>('idle')
  const saving = phase !== 'idle'
  const [problem, setProblem] = useState<string | null>(null)
  /** A number somebody else added a moment ago, found out only when saving. */
  const [raced, setRaced] = useState<SalesLead | null>(null)
  const [justSaved, setJustSaved] = useState<SalesLead | null>(null)
  /** The lead is saved but not every file went up: the form is locked until the person tries again or goes on without them. */
  const [after, setAfter] = useState<{ lead: SalesLead; andAnother: boolean } | null>(null)
  const numberBox = useRef<HTMLDivElement>(null)
  /** Recording a repeat enquiry and sending its files. */
  const [repeating, setRepeating] = useState(false)
  const repeated = useRef(new Set<string>())
  const files = useEnquiryFiles(supabase)
  const dropping = usePageFiles(files.add, ready && canCreate && !after && !saving && !repeating)

  const phone = usePhoneStatus(supabase, form.countryCode, form.number)
  const errors = validateLead(form)
  const canSave = phoneCanSave(phone) && Object.keys(errors).length === 0

  const change = (patch: Partial<LeadForm>) => {
    setForm(f => ({ ...f, ...patch }))
    setProblem(null)
    if ('number' in patch || 'countryCode' in patch) setRaced(null)
  }

  function done(lead: SalesLead, andAnother: boolean) {
    void queryClient.invalidateQueries({ queryKey: [SALES_KEY] })
    setAfter(null)
    if (andAnother) {
      setForm(EMPTY_FORM)
      setJustSaved(lead)
      numberBox.current?.querySelector('input')?.focus()
    } else {
      router.push(forQuote ? `/quotations?new=1&lead=${lead.id}` : '/sales/lead-master')
    }
  }

  /** Uploads what is not up yet and puts the files on the saved lead. Anything short of that keeps the person here. */
  async function sendFiles(lead: SalesLead, andAnother: boolean) {
    setPhase('files')
    const allUp = await files.upload(lead.id)
    if (!allUp) { setAfter({ lead, andAnother }); return }
    try {
      await files.attach(lead.id)
      done(lead, andAnother)
    } catch (e) {
      setAfter({ lead, andAnother })
      setProblem(e instanceof SalesRequestError ? e.message : 'The files could not be added. Try again.')
    }
  }

  async function submit(andAnother: boolean) {
    if (!canSave || saving || after) return
    setPhase('saving')
    setProblem(null)
    try {
      const result = await createLead(supabase, toInput(form))
      if (result.status === 'duplicate') {
        setRaced(result.lead)
        // The number was free when it was last checked and is not now: look again, so the page agrees with itself.
        await queryClient.invalidateQueries({ queryKey: [SALES_KEY, 'phone'] })
        return
      }
      if (files.items.length > 0) await sendFiles(result.lead, andAnother)
      else done(result.lead, andAnother)
    } catch (e) {
      setProblem(e instanceof SalesRequestError ? e.message : 'Something went wrong. Nothing was confirmed saved: try again.')
    } finally {
      setPhase('idle')
    }
  }

  async function retryFiles() {
    if (!after || saving) return
    setProblem(null)
    try { await sendFiles(after.lead, after.andAnother) } finally { setPhase('idle') }
  }

  // The files that went up stay with the lead; the ones that did not are dropped.
  async function goOnWithout() {
    if (!after || saving) return
    setPhase('files')
    try { await files.attach(after.lead.id) } catch { files.clear(false) }
    setPhase('idle')
    done(after.lead, after.andAnother)
  }

  // The same customer asked again: it goes on the lead they already are, and back to the top of its holder's day. The queued
  // photos and files go on that lead too (20270924000000). A retry after a file failed does not record the enquiry twice.
  // A returned sentence means the enquiry is recorded but the files are not on the lead yet.
  async function repeatEnquiry(lead: SalesLead): Promise<string | void> {
    setRepeating(true)
    try {
      if (!repeated.current.has(lead.id)) {
        await recordEnquiry(supabase, lead.id, form.source ? sourceLabel(form.source) : 'Not said', form.requirement)
        repeated.current.add(lead.id)
        void queryClient.invalidateQueries({ queryKey: [SALES_KEY] })
      }
      if (files.items.length === 0) return
      if (!(await files.upload(lead.id))) return 'The enquiry is recorded. Not every file uploaded: try again, or remove the ones marked.'
      try {
        await files.attach(lead.id)
      } catch (e) {
        return `The enquiry is recorded. ${e instanceof SalesRequestError ? e.message : 'The files could not be added. Try again.'}`
      }
    } finally {
      setRepeating(false)
    }
  }

  const missing: string[] = []
  if (!phoneCanSave(phone)) missing.push('a valid mobile number')
  if (errors.source) missing.push('a lead source')
  const queued = files.items.length
  const base = raced || phone.kind === 'taken'
    ? 'Change the number, it is already a lead'
    : missing.length > 0 ? `Still needed: ${missing.join(' and ')}` : canAssign ? 'Received today · you allot it from the list' : 'Received today'
  const failed = files.items.filter(f => f.status === 'failed').length
  const why = after
    ? `Lead #${after.lead.lead_no} is saved. ${failed > 0 ? `${filesWord(failed)} did not upload.` : 'Its files are not added yet.'}`
    : queued > 0 && missing.length === 0 && !raced && phone.kind !== 'taken' ? `${base} · ${filesWord(queued)} will be attached` : base

  let body: React.ReactNode
  if (!ready) {
    body = <LoadingScreen message="Loading..." />
  } else if (!canCreate) {
    body = (
      <div className="boe-empty">
        <p className="boe-empty-title">You cannot add leads here</p>
        <p>Ask an administrator for the Create right on Sales.</p>
        <Link className="boe-btn boe-btn-secondary" href="/sales/lead-master">Back to the Lead Master</Link>
      </div>
    )
  } else {
    body = (
      <div className={`${s.wrap} ${s.wrapForm} ${s.wrapWide}`}>
        {forQuote && (
          <div className="boe-callout" role="status" style={{ marginBottom: 14 }}>
            <div>
              <span className="boe-callout-title">Adding the lead for a new quotation</span>
              <span>Save it and you go straight back to the quotation, with this lead chosen.</span>
              <Link className="boe-btn boe-btn-secondary" style={{ marginTop: 8, alignSelf: 'flex-start' }} href="/quotations?new=1">Back to the quotation without saving</Link>
            </div>
          </div>
        )}
        {justSaved && (
          <div className="boe-callout boe-callout-success" role="status" style={{ marginBottom: 14 }}>
            <div>
              <span className="boe-callout-title">Lead #{justSaved.lead_no} saved</span>
              <span>{justSaved.assigned_at ? 'It is on your list, to call today. Add the next one.' : 'It is waiting to be allotted. Add the next one, or allot from the list.'}</span>
            </div>
          </div>
        )}
        <form className={`${s.panel} ${s.addPanel}`} onSubmit={e => { e.preventDefault(); void submit(false) }} noValidate>
          <div className={s.panelHead}>
            <div>
              <h2 className={s.panelTitle}>New lead</h2>
              <div className={s.panelSub}>{canAssign ? 'Only the number and the source are needed. Allot it later, from the list.' : 'Only the number and the source are needed. A salesperson keeps the leads they add.'}</div>
            </div>
            <div className={s.received} title="Filled in automatically. It stands for the day the lead was received.">
              <Lock aria-hidden="true" />
              Received {dayLabelLong(istToday())} <span>· today</span>
            </div>
          </div>

          <fieldset className={s.addBody} disabled={after !== null}>
            <div className={s.addCol}>
              <div className={s.divider}>Contact</div>
              <div ref={numberBox}>
                <PhoneField form={form} onChange={change} status={phone} inputId="sales-add-phone" onRepeat={repeatEnquiry} repeatFiles={queued} />
                {raced && phone.kind !== 'taken' && <DupCallout lead={raced} onRepeat={repeatEnquiry} files={queued} />}
              </div>
              <SourceField form={form} onChange={change} error={undefined} />
              <ContactFields form={form} onChange={change} errors={errors} idPrefix="sales-add" />
            </div>
            <div className={s.addCol}>
              <div className={s.divider}>Enquiry <span>· optional, add what you know</span></div>
              <RequirementField form={form} onChange={change} errors={errors} idPrefix="sales-add" rows={5} />
              <EnquiryFilesField files={files} locked={saving || after !== null || repeating} />
            </div>
          </fieldset>

          <div className={s.actions}>
            {after ? (
              <>
                <button type="button" className="boe-btn boe-btn-primary" disabled={saving} onClick={() => void retryFiles()}>{saving ? 'Uploading files…' : 'Try the files again'}</button>
                <button type="button" className="boe-btn boe-btn-secondary" disabled={saving} onClick={() => void goOnWithout()}>Go on without them</button>
              </>
            ) : (
              <>
                <button type="submit" className="boe-btn boe-btn-primary" disabled={!canSave || saving}>{phase === 'files' ? 'Uploading files…' : saving ? 'Saving…' : forQuote ? 'Save lead and make the quotation' : 'Save lead'}</button>
                {!forQuote && <button type="button" className="boe-btn boe-btn-secondary" disabled={!canSave || saving} onClick={() => void submit(true)}>Save and add another</button>}
              </>
            )}
            <span className={`${s.actionsWhy}${after ? ` ${s.actionsWarn}` : ''}`} aria-live="polite">{problem ?? why}</span>
          </div>

          {dropping && <div className={s.dropOver} aria-hidden="true"><Upload />Drop to attach to this lead</div>}
        </form>
      </div>
    )
  }

  return <SalesFrame title="Add lead" subtitle="Lead Master">{body}</SalesFrame>
}
