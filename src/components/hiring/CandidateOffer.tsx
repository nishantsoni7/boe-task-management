'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useQueryClient } from '@tanstack/react-query'
import { UserCheck } from 'lucide-react'
import { Field, formatDay } from '@/components/vendors/VendorBits'
import type { createClient } from '@/lib/supabase/client'
import { saveOffer, type OfferInput } from '@/lib/hiring/api'
import { HIRING_KEY, OFFER_STATUSES, labelOf, type Candidate, type OfferStatus } from '@/lib/hiring/constants'
import { giveStaffPrefill } from '@/lib/hiring/makeStaff'
import v from '@/components/vendors/vendors.module.css'
import h from './hiring.module.css'
import { rupeesMonth } from './HiringBits'

// The candidate page's Offer section (piece 4b): salary offered, joining date, offered / accepted / declined with a
// reason. Once accepted (or the person is Joined), an administrator gets Make staff: Control Center's Add member
// dialog opens with the name, phone and email filled in.

type Supabase = ReturnType<typeof createClient>

const fromCandidate = (c: Candidate): OfferInput => ({
  salary: c.offer_salary === null ? '' : String(c.offer_salary),
  joining_date: c.offer_joining_date ?? '',
  status: c.offer_status ?? 'offered',
  reason: c.offer_reason ?? '',
})

export function CandidateOffer({ supabase, candidate, canEdit, isAdmin }: { supabase: Supabase; candidate: Candidate; canEdit: boolean; isAdmin: boolean }) {
  const qc = useQueryClient()
  const router = useRouter()
  const c = candidate
  const [form, setForm] = useState<OfferInput | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const set = (patch: Partial<OfferInput>) => setForm(f => (f ? { ...f, ...patch } : f))
  const canMakeStaff = isAdmin && (c.offer_status === 'accepted' || c.stage === 'joined')

  async function save() {
    if (!form) return
    if (form.status === 'declined' && !form.reason.trim()) { setProblem('Write why they declined.'); return }
    setBusy(true)
    setProblem(null)
    try {
      await saveOffer(supabase, c.id, form)
      await qc.invalidateQueries({ queryKey: [HIRING_KEY] })
      setForm(null)
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Could not save. Try again.')
    } finally {
      setBusy(false)
    }
  }

  function makeStaff() {
    giveStaffPrefill({ full_name: c.full_name, phone: c.phone ?? '', email: c.email ?? '' })
    router.push('/admin/control-center/people?new=1')
  }

  if (!form) {
    // Nothing to show to someone who cannot make an offer.
    if (!c.offer_status && !canEdit) return null
    return (
      <section className={v.section}>
        <h2 className={v.sectionTitle}>Offer</h2>
        {c.offer_status ? (
          <dl className={v.facts}>
            <div className={v.fact}><dt>Status</dt><dd>{labelOf(OFFER_STATUSES, c.offer_status)}{c.offer_reason ? `: ${c.offer_reason}` : ''}</dd></div>
            <div className={v.fact}><dt>Salary offered</dt><dd>{rupeesMonth(c.offer_salary) || <span className={v.muted}>—</span>}</dd></div>
            <div className={v.fact}><dt>Joining date</dt><dd>{c.offer_joining_date ? formatDay(c.offer_joining_date) : <span className={v.muted}>—</span>}</dd></div>
          </dl>
        ) : <div className={v.muted}>No offer yet.</div>}
        <div className={h.quickBtns}>
          {canEdit && (
            <button type="button" className={v.secondary} onClick={() => { setForm(fromCandidate(c)); setProblem(null) }}>
              {c.offer_status ? 'Change offer' : 'Make an offer'}
            </button>
          )}
          {canMakeStaff && (
            <button type="button" className={v.primary} onClick={makeStaff}>
              <UserCheck size={15} aria-hidden="true" /> Make staff
            </button>
          )}
        </div>
        {canMakeStaff && <div className={v.hint}>Opens Add member in Control Center with the name, phone and email filled in. Choose the team and a temporary password there.</div>}
      </section>
    )
  }

  return (
    <section className={v.section}>
      <h2 className={v.sectionTitle}>Offer</h2>
      <div className={v.grid2}>
        <Field label="Salary offered a month (rupees)" htmlFor="of-sal">
          <input id="of-sal" className={v.input} inputMode="numeric" value={form.salary} onChange={e => set({ salary: e.target.value })} />
        </Field>
        <Field label="Joining date" htmlFor="of-date">
          <input id="of-date" className={v.input} type="date" value={form.joining_date} onChange={e => set({ joining_date: e.target.value })} />
        </Field>
        <Field label="Status" htmlFor="of-status">
          <select id="of-status" className={v.select} value={form.status} onChange={e => set({ status: e.target.value as OfferStatus })}>
            {OFFER_STATUSES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </Field>
        {form.status === 'declined' && (
          <Field label="Why they declined" required htmlFor="of-why">
            <input id="of-why" className={v.input} maxLength={300} value={form.reason} onChange={e => set({ reason: e.target.value })} />
          </Field>
        )}
      </div>
      {form.status === 'offered' && ['new', 'screening', 'shortlisted', 'interview'].includes(c.stage) && (
        <div className={v.hint}>Saving moves this person to Offer.</div>
      )}
      {problem && <div className={`${v.banner} ${v.bannerErr}`} role="alert">{problem}</div>}
      <div className={h.quickBtns}>
        <button type="button" className={v.primary} disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save offer'}</button>
        <button type="button" className={v.secondary} disabled={busy} onClick={() => setForm(null)}>Cancel</button>
      </div>
    </section>
  )
}
