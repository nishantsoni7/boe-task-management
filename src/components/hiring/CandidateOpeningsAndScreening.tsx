'use client'

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AppLink as Link } from '@/components/ui/AppLink'
import { Field } from '@/components/vendors/VendorBits'
import type { createClient } from '@/lib/supabase/client'
import { fetchCandidateOpenings, fetchFits, fetchOpenings, readResume, saveAssessment, saveScreening, setCandidateOpening, type ScreeningInput } from '@/lib/hiring/api'
import { HIRING_KEY, RELOCATE, fitLine, labelOf, openingName, type Candidate, type Relocate } from '@/lib/hiring/constants'
import v from '@/components/vendors/vendors.module.css'
import h from './hiring.module.css'
import { rupeesMonth, years } from './HiringBits'

// Three parts of the candidate page: strengths and weaknesses, the openings this person is put forward for, and the five answers of the first
// screening call (expected salary, notice period, furniture experience, will they relocate, why they are leaving).

type Supabase = ReturnType<typeof createClient>

export function CandidateOpenings({ supabase, candidateId, canEdit }: { supabase: Supabase; candidateId: string; canEdit: boolean }) {
  const qc = useQueryClient()
  const openings = useQuery({ queryKey: [HIRING_KEY, 'openings'], queryFn: () => fetchOpenings(supabase) })
  const mine = useQuery({ queryKey: [HIRING_KEY, 'candidate-openings', candidateId], queryFn: () => fetchCandidateOpenings(supabase, candidateId) })
  const fits = useQuery({ queryKey: [HIRING_KEY, 'fits', { candidateId }], queryFn: () => fetchFits(supabase, { candidateId }) })
  const [pick, setPick] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  const all = openings.data ?? []
  const on = all.filter(o => (mine.data ?? []).includes(o.id))
  const free = all.filter(o => o.status !== 'closed' && !(mine.data ?? []).includes(o.id))

  async function put(openingId: string, onIt: boolean) {
    setBusy(true)
    setProblem(null)
    try {
      await setCandidateOpening(supabase, candidateId, openingId, onIt)
      await qc.invalidateQueries({ queryKey: [HIRING_KEY] })
      setPick('')
      // Piece 5: check the resume against this opening's must-haves (a failure just leaves no "fits" line).
      if (onIt && all.find(o => o.id === openingId)?.must_haves.length) {
        void readResume(supabase, candidateId).then(() => qc.invalidateQueries({ queryKey: [HIRING_KEY] }))
      }
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Could not change this. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={v.section}>
      <h2 className={v.sectionTitle}>Openings</h2>
      {on.length === 0 && <div className={v.muted}>Not put forward for any opening.</div>}
      {on.map(o => (
        <div key={o.id} className={h.fileRow}>
          <span className={h.fileName}><Link className={v.linkBtn} href={`/hiring/openings/${o.id}`}>{openingName(o)} #{o.opening_no}</Link>
            {o.status !== 'open' && <span className={h.fileMeta}> {o.status === 'closed' ? 'closed' : 'on hold'}</span>}
            {(() => { const f = fitLine(fits.data?.find(x => x.opening_id === o.id), o.must_haves); return f && <div className={h.fileMeta}>{f}</div> })()}</span>
          {canEdit && <span className={h.fileBtns}><button type="button" className={v.linkBtn} disabled={busy} onClick={() => void put(o.id, false)}>Take off</button></span>}
        </div>
      ))}
      {canEdit && free.length > 0 && (
        <div className={h.setRow}>
          <select className={v.select} aria-label="Opening to put this person forward for" value={pick} disabled={busy} onChange={e => setPick(e.target.value)}>
            <option value="">Put forward for…</option>
            {free.map(o => <option key={o.id} value={o.id}>{openingName(o)} #{o.opening_no}</option>)}
          </select>
          <button type="button" className={v.secondary} disabled={busy || !pick} onClick={() => void put(pick, true)}>{busy ? 'Saving…' : 'Add'}</button>
        </div>
      )}
      {problem && <div className={`${v.banner} ${v.bannerErr}`} role="alert">{problem}</div>}
    </section>
  )
}

const answersOf = (c: Candidate): ScreeningInput => ({
  expected_salary: c.expected_salary === null ? '' : String(c.expected_salary),
  notice_period: c.notice_period ?? '',
  furniture_experience_years: c.furniture_experience_years === null ? '' : String(c.furniture_experience_years),
  will_relocate: c.will_relocate ?? '',
  leaving_reason: c.leaving_reason ?? '',
})

export function ScreeningCall({ supabase, candidate, canEdit }: { supabase: Supabase; candidate: Candidate; canEdit: boolean }) {
  const qc = useQueryClient()
  const [form, setForm] = useState<ScreeningInput | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const c = candidate

  if (!canEdit || !form) {
    return (
      <section className={v.section}>
        <h2 className={v.sectionTitle}>Screening call</h2>
        <dl className={v.facts}>
          <Answer label="Expected salary">{rupeesMonth(c.expected_salary)}</Answer>
          <Answer label="Notice period">{c.notice_period}</Answer>
          <Answer label="Furniture experience">{years(c.furniture_experience_years)}</Answer>
          <Answer label="Will relocate">{c.will_relocate ? labelOf(RELOCATE, c.will_relocate) : null}</Answer>
          <Answer label="Why leaving">{c.leaving_reason}</Answer>
        </dl>
        {saved && <div className={v.muted} role="status">Saved.</div>}
        {canEdit && (
          <button type="button" className={v.secondary} style={{ alignSelf: 'flex-start' }} onClick={() => { setForm(answersOf(c)); setSaved(false) }}>
            Fill in during the call
          </button>
        )}
      </section>
    )
  }

  const set = (patch: Partial<ScreeningInput>) => setForm(f => (f ? { ...f, ...patch } : f))
  async function save() {
    if (!form) return
    setBusy(true)
    setProblem(null)
    try {
      await saveScreening(supabase, c.id, form)
      await qc.invalidateQueries({ queryKey: [HIRING_KEY] })
      setForm(null)
      setSaved(true)
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Could not save. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={v.section}>
      <h2 className={v.sectionTitle}>Screening call</h2>
      <div className={v.grid2}>
        <Field label="Expected salary a month (rupees)" htmlFor="s-sal">
          <input id="s-sal" className={v.input} inputMode="numeric" value={form.expected_salary} onChange={e => set({ expected_salary: e.target.value })} />
        </Field>
        <Field label="Notice period" htmlFor="s-notice">
          <input id="s-notice" className={v.input} maxLength={60} placeholder="15 days" value={form.notice_period} onChange={e => set({ notice_period: e.target.value })} />
        </Field>
        <Field label="Furniture experience (years)" htmlFor="s-furn">
          <input id="s-furn" className={v.input} inputMode="decimal" value={form.furniture_experience_years} onChange={e => set({ furniture_experience_years: e.target.value })} />
        </Field>
        <Field label="Will they relocate?" htmlFor="s-reloc">
          <select id="s-reloc" className={v.select} value={form.will_relocate} onChange={e => set({ will_relocate: e.target.value as Relocate | '' })}>
            <option value="">Not asked</option>
            {RELOCATE.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
      </div>
      <Field label="Why are they leaving?" htmlFor="s-why">
        <input id="s-why" className={v.input} maxLength={300} value={form.leaving_reason} onChange={e => set({ leaving_reason: e.target.value })} />
      </Field>
      {problem && <div className={`${v.banner} ${v.bannerErr}`} role="alert">{problem}</div>}
      <div className={h.quickBtns}>
        <button type="button" className={v.primary} disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save answers'}</button>
        <button type="button" className={v.secondary} disabled={busy} onClick={() => setForm(null)}>Cancel</button>
      </div>
    </section>
  )
}

/** Our view of the person, kept for the next time we need someone like them. Search reads both boxes. */
export function Assessment({ supabase, candidate, canEdit }: { supabase: Supabase; candidate: Candidate; canEdit: boolean }) {
  const qc = useQueryClient()
  const [form, setForm] = useState<{ strengths: string; weaknesses: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const c = candidate

  async function save() {
    if (!form) return
    setBusy(true)
    setProblem(null)
    try {
      await saveAssessment(supabase, c.id, form)
      await qc.invalidateQueries({ queryKey: [HIRING_KEY] })
      setForm(null)
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Could not save. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={v.section}>
      <h2 className={v.sectionTitle}>Strengths and weaknesses</h2>
      {!form ? (
        <>
          <dl className={v.facts} style={{ whiteSpace: 'pre-wrap' }}>
            <Answer label="Strengths">{c.strengths}</Answer>
            <Answer label="Weaknesses">{c.weaknesses}</Answer>
          </dl>
          {canEdit && (
            <button type="button" className={v.secondary} style={{ alignSelf: 'flex-start' }}
                    onClick={() => { setForm({ strengths: c.strengths ?? '', weaknesses: c.weaknesses ?? '' }); setProblem(null) }}>
              {c.strengths || c.weaknesses ? 'Change' : 'Write them'}
            </button>
          )}
        </>
      ) : (
        <>
          <Field label="Strengths" htmlFor="a-plus">
            <textarea id="a-plus" className={v.textarea} rows={3} maxLength={1000} value={form.strengths} onChange={e => setForm({ ...form, strengths: e.target.value })} />
          </Field>
          <Field label="Weaknesses" htmlFor="a-minus">
            <textarea id="a-minus" className={v.textarea} rows={3} maxLength={1000} value={form.weaknesses} onChange={e => setForm({ ...form, weaknesses: e.target.value })} />
          </Field>
          {problem && <div className={`${v.banner} ${v.bannerErr}`} role="alert">{problem}</div>}
          <div className={h.quickBtns}>
            <button type="button" className={v.primary} disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button>
            <button type="button" className={v.secondary} disabled={busy} onClick={() => setForm(null)}>Cancel</button>
          </div>
        </>
      )}
    </section>
  )
}

function Answer({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className={v.fact}>
      <dt>{label}</dt>
      <dd>{children || <span className={v.muted}>—</span>}</dd>
    </div>
  )
}
