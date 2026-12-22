'use client'

import { useId, useState } from 'react'
import { X } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import type { createClient } from '@/lib/supabase/client'
import { stageProblem } from '@/lib/hiring/form'
import { setStage } from '@/lib/hiring/api'
import {
  EXIT_STAGES, HIRING_KEY, LINE_STAGES, NOT_SUITABLE_REASONS, STAGES, labelOf, type NotSuitableReason, type Stage,
} from '@/lib/hiring/constants'
import v from '@/components/vendors/vendors.module.css'
import h from './hiring.module.css'

// Where a candidate stands, and the two ways to move them: three quick buttons on a New card (Shortlist, Pool, Not
// suitable) and the stage bar on the candidate page. Not suitable always asks why.

type Supabase = ReturnType<typeof createClient>

const TONE: Record<Stage, string> = {
  new: v.tagRaw, screening: v.tagFinish, shortlisted: v.tagFinish, interview: v.tagFinish, offer: v.tagFinish,
  joined: v.tagFull, talent_pool: v.tagPlain, not_suitable: h.tagNo, withdrew: v.tagPlain,
}

export function StageTag({ stage, reason }: { stage: Stage; reason?: NotSuitableReason | null }) {
  const text = stage === 'not_suitable' && reason ? `Not suitable: ${labelOf(NOT_SUITABLE_REASONS, reason).replace(' (write why)', '')}` : labelOf(STAGES, stage)
  return <span className={`${v.tag} ${TONE[stage]}`}>{text}</span>
}

const POOL_HINT = 'Talent pool: good, but not needed now. Kept for a later opening.'

export function useMove(supabase: Supabase, candidateId: string) {
  const qc = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  async function move(stage: Stage, reason: NotSuitableReason | '' = '', note = ''): Promise<boolean> {
    const local = stageProblem(stage, reason, note)
    if (local) { setProblem(local); return false }
    setBusy(true)
    setProblem(null)
    try {
      await setStage(supabase, candidateId, stage, stage === 'not_suitable' ? reason || null : null, note.trim())
      await qc.invalidateQueries({ queryKey: [HIRING_KEY] })
      return true
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Could not move this person. Try again.')
      return false
    } finally {
      setBusy(false)
    }
  }
  return { busy, problem, move }
}

function ReasonFields({ reason, note, onReason, onNote, disabled }: {
  reason: NotSuitableReason | ''
  note: string
  onReason: (r: NotSuitableReason | '') => void
  onNote: (n: string) => void
  disabled?: boolean
}) {
  const id = useId()
  return (
    <>
      <label className={v.field} htmlFor={`${id}-r`}>
        <span className={v.label}>Why not suitable</span>
        <select id={`${id}-r`} className={v.select} value={reason} disabled={disabled}
                onChange={e => onReason(e.target.value as NotSuitableReason | '')}>
          <option value="">Choose a reason</option>
          {NOT_SUITABLE_REASONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </label>
      <label className={v.field} htmlFor={`${id}-n`}>
        <span className={v.label}>{reason === 'other' ? 'In a few words' : 'Note (optional)'}</span>
        <input id={`${id}-n`} className={v.input} value={note} maxLength={300} disabled={disabled}
               onChange={e => onNote(e.target.value)} />
      </label>
    </>
  )
}

/** The three buttons on a New card. */
export function QuickSort({ supabase, candidateId, name }: { supabase: Supabase; candidateId: string; name: string }) {
  const { busy, problem, move } = useMove(supabase, candidateId)
  const [asking, setAsking] = useState(false)
  const [reason, setReason] = useState<NotSuitableReason | ''>('')
  const [note, setNote] = useState('')
  return (
    <div className={h.quick} role="group" aria-label={`Sort ${name}`}>
      {!asking ? (
        <div className={h.quickBtns}>
          <button type="button" className={`${v.secondary} ${h.go}`} disabled={busy} onClick={() => void move('shortlisted')}>Shortlist</button>
          <button type="button" className={v.secondary} disabled={busy} title={POOL_HINT} onClick={() => void move('talent_pool')}>Pool</button>
          <button type="button" className={v.secondary} disabled={busy} title="Not suitable" onClick={() => setAsking(true)}>
            <X size={15} aria-hidden="true" /><span className={h.xLabel}>Not suitable</span>
          </button>
        </div>
      ) : (
        <div className={h.quickAsk}>
          <ReasonFields reason={reason} note={note} onReason={setReason} onNote={setNote} disabled={busy} />
          <div className={h.quickBtns}>
            <button type="button" className={v.primary} disabled={busy} onClick={() => void move('not_suitable', reason, note)}>
              {busy ? 'Saving…' : 'Mark not suitable'}
            </button>
            <button type="button" className={v.secondary} disabled={busy} onClick={() => { setAsking(false); setReason(''); setNote('') }}>Cancel</button>
          </div>
        </div>
      )}
      {problem && <div className={`${v.banner} ${v.bannerErr}`} role="alert">{problem}</div>}
    </div>
  )
}

/**
 * The candidate page's stage bar: the line New → Joined, then the three ways out. A click asks before moving (with an
 * optional note, or the reason for Not suitable), because it changes the record.
 */
export function StageBar({ supabase, candidateId, current, canEdit }: { supabase: Supabase; candidateId: string; current: Stage; canEdit: boolean }) {
  const { busy, problem, move } = useMove(supabase, candidateId)
  const [to, setTo] = useState<Stage | null>(null)
  const [reason, setReason] = useState<NotSuitableReason | ''>('')
  const [note, setNote] = useState('')
  const id = useId()
  const at = LINE_STAGES.findIndex(o => o.value === current)
  const reset = () => { setTo(null); setReason(''); setNote('') }
  async function save() {
    if (to && await move(to, reason, note)) reset()
  }
  const step = (o: { value: Stage; label: string }, className: string, done: boolean) => (
    <button key={o.value} type="button" className={`${className}${o.value === current ? ` ${h.stepOn}` : o.value === to ? ` ${h.stepPick}` : done ? ` ${h.stepDone}` : ''}`}
            aria-current={o.value === current ? 'step' : undefined} title={o.value === 'talent_pool' ? POOL_HINT : undefined}
            disabled={!canEdit || busy || (o.value === current && o.value !== 'not_suitable')}
            onClick={() => { reset(); setTo(o.value) }}>
      {done ? '✓ ' : ''}{o.value === 'withdrew' ? 'Withdrew' : o.label}
    </button>
  )
  return (
    <div className={h.card}>
      <div className={h.steps} role="group" aria-label="Stage">
        {LINE_STAGES.map((o, i) => step(o, h.step, i < at))}
        <span className={h.stepSep} />
        {EXIT_STAGES.map(o => step(o, h.stepOut, false))}
      </div>
      {to && (
        <div className={h.ask}>
          <strong>Move to {labelOf(STAGES, to)}?</strong>
          {to === 'not_suitable' ? <ReasonFields reason={reason} note={note} onReason={setReason} onNote={setNote} disabled={busy} /> : (
            <label className={v.field} htmlFor={id}>
              <span className={v.label}>Note (optional)</span>
              <input id={id} className={v.input} value={note} maxLength={300} disabled={busy} onChange={e => setNote(e.target.value)} />
            </label>
          )}
          <div className={h.quickBtns}>
            <button type="button" className={v.primary} disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Move'}</button>
            <button type="button" className={v.secondary} disabled={busy} onClick={reset}>Cancel</button>
          </div>
        </div>
      )}
      {problem && <div className={`${v.banner} ${v.bannerErr}`} role="alert">{problem}</div>}
    </div>
  )
}
