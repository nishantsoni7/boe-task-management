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
// suitable) and the full "Move to" control on the candidate page. Not suitable always asks why.

type Supabase = ReturnType<typeof createClient>

const TONE: Record<Stage, string> = {
  new: v.tagRaw, screening: v.tagFinish, shortlisted: v.tagFinish, interview: v.tagFinish, offer: v.tagFinish,
  joined: v.tagFull, talent_pool: v.tagPlain, not_suitable: h.tagNo, withdrew: v.tagPlain,
}

export function StageTag({ stage, reason }: { stage: Stage; reason?: NotSuitableReason | null }) {
  const text = stage === 'not_suitable' && reason ? `Not suitable: ${labelOf(NOT_SUITABLE_REASONS, reason).replace(' (write why)', '')}` : labelOf(STAGES, stage)
  return <span className={`${v.tag} ${TONE[stage]}`}>{text}</span>
}

function useMove(supabase: Supabase, candidateId: string) {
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
          <button type="button" className={v.secondary} disabled={busy} onClick={() => void move('talent_pool')}>Pool</button>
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

/** "Move to" on the candidate page: any stage, with the reason when Not suitable. */
export function MoveStage({ supabase, candidateId, current }: { supabase: Supabase; candidateId: string; current: Stage }) {
  const { busy, problem, move } = useMove(supabase, candidateId)
  const [stage, setStageValue] = useState<Stage | ''>('')
  const [reason, setReason] = useState<NotSuitableReason | ''>('')
  const [note, setNote] = useState('')
  const id = useId()
  async function save() {
    if (!stage) return
    if (await move(stage, reason, note)) { setStageValue(''); setReason(''); setNote('') }
  }
  return (
    <div className={h.mover}>
      <label className={v.field} htmlFor={id}>
        <span className={v.label}>Move to</span>
        <select id={id} className={v.select} value={stage} disabled={busy} onChange={e => setStageValue(e.target.value as Stage | '')}>
          <option value="">Choose a stage</option>
          <optgroup label="In the line">
            {LINE_STAGES.filter(o => o.value !== current).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </optgroup>
          <optgroup label="Leave the line">
            {EXIT_STAGES.filter(o => o.value !== current || o.value === 'not_suitable').map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </optgroup>
        </select>
      </label>
      {stage === 'not_suitable' && <ReasonFields reason={reason} note={note} onReason={setReason} onNote={setNote} disabled={busy} />}
      {stage && stage !== 'not_suitable' && (
        <label className={v.field} htmlFor={`${id}-n`}>
          <span className={v.label}>Note (optional)</span>
          <input id={`${id}-n`} className={v.input} value={note} maxLength={300} disabled={busy} onChange={e => setNote(e.target.value)} />
        </label>
      )}
      {stage && (
        <button type="button" className={v.primary} style={{ alignSelf: 'flex-start' }} disabled={busy} onClick={() => void save()}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      )}
      {problem && <div className={`${v.banner} ${v.bannerErr}`} role="alert">{problem}</div>}
    </div>
  )
}
