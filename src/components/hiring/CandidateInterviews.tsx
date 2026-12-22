'use client'

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { MessageCircle } from 'lucide-react'
import { AppLink as Link } from '@/components/ui/AppLink'
import { Field } from '@/components/vendors/VendorBits'
import type { createClient } from '@/lib/supabase/client'
import {
  fetchCandidateInterviews, fetchOpenings, fetchPeople, savePrivateNote, saveInterview, setInterviewStatus,
  type InterviewInput,
} from '@/lib/hiring/api'
import { HIRING_KEY, INTERVIEW_STATUSES, PLACES, ROUNDS, fromIstInput, labelOf, openingName, toIstInput, type Interview, type InterviewStatus, type Place, type Round } from '@/lib/hiring/constants'
import v from '@/components/vendors/vendors.module.css'
import h from './hiring.module.css'
import { CardList, inviteHref, roundLine } from './InterviewBits'

// The candidate page's Interviews section: every round with its panel and the cards this reader may see, booking and
// changing a round (Contributor), its result and the WhatsApp invite. The reader's own private remark is its own card.

type Supabase = ReturnType<typeof createClient>
type Props = { supabase: Supabase; candidateId: string; name: string; phone: string | null; canEdit: boolean }

export function CandidateInterviews({ supabase, candidateId, name, phone, canEdit }: Props) {
  const qc = useQueryClient()
  const data = useQuery({ queryKey: [HIRING_KEY, 'interviews', candidateId], queryFn: () => fetchCandidateInterviews(supabase, candidateId) })
  const [editing, setEditing] = useState<Interview | 'new' | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)

  async function mark(i: Interview, status: InterviewStatus) {
    setBusy(i.id)
    setProblem(null)
    try {
      await setInterviewStatus(supabase, i.id, status)
      await qc.invalidateQueries({ queryKey: [HIRING_KEY] })
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Could not save. Try again.')
    } finally {
      setBusy(null)
    }
  }
  async function copyLink(i: Interview) {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/my-interviews/${i.id}`)
      setCopied(i.id)
    } catch {
      setProblem('Could not copy. Open the round and copy the address from the browser.')
    }
  }

  const rounds = data.data?.interviews ?? []
  return (
      <section className={v.section}>
        {data.error && <div className={`${v.banner} ${v.bannerErr}`} role="alert">{data.error instanceof Error ? data.error.message : 'Could not load the interviews.'}</div>}
        {!data.isLoading && rounds.length === 0 && <div className={v.muted}>No interview booked.</div>}
        {rounds.map(i => (
          <div key={i.id} className={v.card} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div>
              <strong>{roundLine(i)}</strong>{' '}
              <span className={`${v.tag} ${i.status === 'booked' ? v.tagPlain : i.status === 'done' ? v.tagFinish : v.tagRaw}`}>{labelOf(INTERVIEW_STATUSES, i.status)}</span>
            </div>
            {i.opening && <div className={v.muted}>For {i.opening.title || i.opening.role_name} #{i.opening.opening_no}</div>}
            <div className={v.muted}>
              Interviewers: {i.panel.map(p => `${p.full_name ?? 'Someone'}${p.submitted ? ' ✓' : ''}`).join(', ')}
            </div>
            {i.notes && <div style={{ whiteSpace: 'pre-wrap' }}>{i.notes}</div>}
            {i.on_panel && !i.my_card && i.cards.length === 0 && i.panel.some(p => p.submitted) && (
              <div className={v.muted}>You are on this panel: the other cards show once you submit yours.</div>
            )}
            <CardList cards={i.cards} />
            <div className={h.quickBtns}>
              <Link className={v.secondary} href={`/my-interviews/${i.id}`}>{i.on_panel && i.status !== 'cancelled' ? 'Open scorecard' : 'Open'}</Link>
              {canEdit && i.status === 'booked' && (
                <>
                  {phone && (
                    <a className={v.secondary} href={inviteHref(phone, name, i)} target="_blank" rel="noopener noreferrer">
                      <MessageCircle size={15} aria-hidden="true" /> Send invite
                    </a>
                  )}
                  <button type="button" className={v.secondary} onClick={() => void copyLink(i)}>{copied === i.id ? 'Link copied' : 'Copy link for interviewers'}</button>
                  <button type="button" className={v.secondary} disabled={busy === i.id} onClick={() => void mark(i, 'done')}>Came</button>
                  <button type="button" className={v.secondary} disabled={busy === i.id} onClick={() => void mark(i, 'no_show')}>Did not come</button>
                  <button type="button" className={v.secondary} disabled={busy === i.id} onClick={() => setEditing(i)}>Change or move</button>
                  <button type="button" className={v.secondary} disabled={busy === i.id} onClick={() => void mark(i, 'cancelled')}>Cancel</button>
                </>
              )}
              {canEdit && i.status !== 'booked' && (
                <button type="button" className={v.linkBtn} disabled={busy === i.id} onClick={() => void mark(i, 'booked')}>Undo: back to booked</button>
              )}
            </div>
          </div>
        ))}
        {problem && <div className={`${v.banner} ${v.bannerErr}`} role="alert">{problem}</div>}
        {canEdit && editing === null && (
          <button type="button" className={v.primary} style={{ alignSelf: 'flex-start' }} onClick={() => setEditing('new')}>Book interview</button>
        )}
        {canEdit && editing !== null && (
          <BookingForm key={editing === 'new' ? 'new' : editing.id} supabase={supabase} candidateId={candidateId}
                       existing={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />
        )}
      </section>
  )
}

export function MyRemarks({ supabase, candidateId }: { supabase: Supabase; candidateId: string }) {
  // The same query as the Interviews section, so it is fetched once.
  const data = useQuery({ queryKey: [HIRING_KEY, 'interviews', candidateId], queryFn: () => fetchCandidateInterviews(supabase, candidateId) })
  return (
    <PrivateNote key={data.data?.my_note?.updated_at ?? 'none'} supabase={supabase} candidateId={candidateId}
                 saved={data.data?.my_note?.body ?? ''} ready={data.isSuccess} />
  )
}

function BookingForm({ supabase, candidateId, existing, onDone }: {
  supabase: Supabase; candidateId: string; existing: Interview | null; onDone: () => void
}) {
  const qc = useQueryClient()
  const people = useQuery({ queryKey: [HIRING_KEY, 'people'], queryFn: () => fetchPeople(supabase), staleTime: 5 * 60_000 })
  const openings = useQuery({ queryKey: [HIRING_KEY, 'openings'], queryFn: () => fetchOpenings(supabase) })
  const [form, setForm] = useState<InterviewInput>(() => ({
    candidate_id: candidateId,
    opening_id: existing?.opening?.id ?? null,
    round: existing?.round ?? 'first_meeting',
    scheduled_at: existing ? toIstInput(existing.scheduled_at) : '',
    place: existing?.place ?? 'office',
    place_detail: existing?.place_detail ?? '',
    notes: existing?.notes ?? '',
    panel: existing?.panel.map(p => p.id) ?? [],
  }))
  const [find, setFind] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const set = (patch: Partial<InterviewInput>) => setForm(f => ({ ...f, ...patch }))
  const togglePerson = (id: string) => set({ panel: form.panel.includes(id) ? form.panel.filter(x => x !== id) : [...form.panel, id] })

  async function save() {
    if (!form.scheduled_at) { setProblem('Choose the date and time.'); return }
    if (form.panel.length === 0 || form.panel.length > 5) { setProblem('Choose one to five interviewers.'); return }
    setBusy(true)
    setProblem(null)
    try {
      await saveInterview(supabase, existing?.id ?? null, { ...form, scheduled_at: fromIstInput(form.scheduled_at) })
      await qc.invalidateQueries({ queryKey: [HIRING_KEY] })
      onDone()
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Could not save. Try again.')
      setBusy(false)
    }
  }

  const choices = (people.data ?? []).filter(p => form.panel.includes(p.id) || (p.full_name ?? '').toLowerCase().includes(find.trim().toLowerCase()))
  const open = (openings.data ?? []).filter(o => o.status !== 'closed' || o.id === form.opening_id)
  return (
    <div className={v.card} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <strong>{existing ? `Change round #${existing.interview_no}` : 'Book an interview'}</strong>
      <div className={v.grid2}>
        <Field label="Round" htmlFor="b-round">
          <select id="b-round" className={v.select} value={form.round} onChange={e => set({ round: e.target.value as Round })}>
            {ROUNDS.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </Field>
        <Field label="Date and time (India)" htmlFor="b-when">
          <input id="b-when" className={v.input} type="datetime-local" value={form.scheduled_at} onChange={e => set({ scheduled_at: e.target.value })} />
        </Field>
        <Field label="Where" htmlFor="b-place">
          <select id="b-place" className={v.select} value={form.place} onChange={e => set({ place: e.target.value as Place })}>
            {PLACES.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
        </Field>
        <Field label="Address, map or video link" htmlFor="b-detail">
          <input id="b-detail" className={v.input} maxLength={200} value={form.place_detail} onChange={e => set({ place_detail: e.target.value })} />
        </Field>
      </div>
      <Field label="For opening (optional)" htmlFor="b-opening">
        <select id="b-opening" className={v.select} value={form.opening_id ?? ''} onChange={e => set({ opening_id: e.target.value || null })}>
          <option value="">No opening</option>
          {open.map(o => <option key={o.id} value={o.id}>{openingName(o)} #{o.opening_no}</option>)}
        </select>
      </Field>
      <fieldset className={h.panelPick}>
        <legend>Interviewers ({form.panel.length} of up to 5)</legend>
        <input className={v.input} placeholder="Find a name" aria-label="Find an interviewer" value={find} onChange={e => setFind(e.target.value)} />
        <div className={h.panelList}>
          {people.isLoading && <span className={v.muted}>Loading staff…</span>}
          {choices.map(p => (
            <label key={p.id} className={h.panelPerson}>
              <input type="checkbox" checked={form.panel.includes(p.id)} onChange={() => togglePerson(p.id)} /> {p.full_name ?? 'No name'}
            </label>
          ))}
        </div>
        <div className={v.hint}>An interviewer needs no Hiring access: they see only this person, from the round.</div>
      </fieldset>
      <Field label="Notes for the interviewers" htmlFor="b-notes">
        <textarea id="b-notes" className={v.textarea} rows={2} maxLength={500} value={form.notes} onChange={e => set({ notes: e.target.value })} />
      </Field>
      {problem && <div className={`${v.banner} ${v.bannerErr}`} role="alert">{problem}</div>}
      <div className={h.quickBtns}>
        <button type="button" className={v.primary} disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : existing ? 'Save changes' : 'Book'}</button>
        <button type="button" className={v.secondary} disabled={busy} onClick={onDone}>Cancel</button>
      </div>
    </div>
  )
}

function PrivateNote({ supabase, candidateId, saved, ready }: { supabase: Supabase; candidateId: string; saved: string; ready: boolean }) {
  const qc = useQueryClient()
  const [text, setText] = useState(saved)
  const [busy, setBusy] = useState(false)
  const [state, setState] = useState<string | null>(null)

  async function save() {
    setBusy(true)
    setState(null)
    try {
      await savePrivateNote(supabase, candidateId, text)
      await qc.invalidateQueries({ queryKey: [HIRING_KEY, 'interviews', candidateId] })
      setState('Saved.')
    } catch (e) {
      setState(e instanceof Error ? e.message : 'Could not save. Try again.')
    } finally {
      setBusy(false)
    }
  }

  if (!ready) return null
  return (
    <section className={v.section}>
      <h2 className={v.sectionTitle}>My private remarks</h2>
      <div className={v.hint}>Only you can read this. It is not in the history.</div>
      <textarea className={v.textarea} rows={3} maxLength={4000} aria-label="My private remarks" value={text} onChange={e => setText(e.target.value)} />
      <div className={h.quickBtns}>
        <button type="button" className={v.secondary} disabled={busy || text === saved} onClick={() => void save()}>{busy ? 'Saving…' : 'Save remark'}</button>
        {state && <span className={v.muted} role="status">{state}</span>}
      </div>
    </section>
  )
}
