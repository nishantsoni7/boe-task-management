'use client'

// One point at a time, with what was said last: for use while standing with the person.
import { useEffect, useRef, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { daysOpen, shortDate, type FollowUpItem, type FollowUpNote, type FollowUpPerson } from '@/lib/followUps/followUps'
import { Sheet } from './Sheet'
import { Confetti } from './Confetti'
import styles from './followUps.module.css'

export type TalkAnswer = 'done' | 'keep' | 'later'
const ANSWERED: Record<TalkAnswer, string> = { done: 'Done', keep: 'Kept open', later: 'Hidden for 3 days' }

export function TalkMode({ person, queue, notes, tint, taskLabel, onAnswer, onClose }: {
  person: FollowUpPerson
  queue: FollowUpItem[]
  notes: FollowUpNote[]
  tint: React.CSSProperties
  taskLabel: (item: FollowUpItem) => React.ReactNode
  /** Resolves false when the save failed: the card stays, with what was typed. */
  onAnswer: (item: FollowUpItem, answer: TalkAnswer, note: string) => Promise<boolean>
  onClose: () => void
}) {
  const [step, setStep] = useState(0)
  /** What is typed but not saved, by point: moving to another point keeps it. */
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [answers, setAnswers] = useState<Record<string, TalkAnswer>>({})
  const [saved, setSaved] = useState(0)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [listOpen, setListOpen] = useState(false)
  const [asking, setAsking] = useState(false)
  const stage = useRef<HTMLDivElement>(null)
  const current = useRef<HTMLButtonElement>(null)
  const first = person.name.split(' ')[0]
  const item = queue[step]
  const note = drafts[item.id] ?? ''
  const answered = queue.filter(q => answers[q.id]).length
  const unsaved = queue.filter(q => drafts[q.id]?.trim()).length
  const many = queue.length > 1

  const go = (to: number) => {
    if (busy || !queue[to]) return
    setStep(to)
    setFailed(false)
    setListOpen(false)
    // The card is redrawn, so the keyboard focus would fall out of the dialog.
    stage.current?.focus()
  }

  const close = () => {
    if (unsaved) setAsking(true)
    else onClose()
  }

  const answer = async (how: TalkAnswer) => {
    if (busy) return
    setBusy(true)
    setFailed(false)
    const ok = await onAnswer(item, how, note)
    setBusy(false)
    if (!ok) { setFailed(true); return }
    if (note.trim()) setSaved(n => n + 1)
    setDrafts(all => ({ ...all, [item.id]: '' }))
    setAnswers(all => ({ ...all, [item.id]: how }))
    setAsking(false)
    // The next point not answered yet, then round to any that were skipped.
    const next = [...queue.slice(step + 1), ...queue.slice(0, step)].find(q => !answers[q.id])
    if (next) setStep(queue.indexOf(next))
    stage.current?.focus()
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
      if (!by || asking || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing) return
      // Inside a typed note the arrows move the cursor.
      if (e.target instanceof HTMLTextAreaElement && e.target.value) return
      e.preventDefault()
      go(step + by)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  useEffect(() => { current.current?.scrollIntoView?.({ block: 'nearest' }) }, [step, listOpen])

  const history = notes.filter(n => n.item_id === item.id)
  const how = answers[item.id]
  return (
    <Sheet label={`Talk with ${first}`} onClose={close} className={styles.stage} style={tint}>
      {answered === queue.length ? (
        <div className={styles.win}>
          <Confetti />
          <h2>That’s {first} done 🎉</h2>
          <p>{queue.length} {queue.length === 1 ? 'point' : 'points'} covered · {saved} {saved === 1 ? 'note' : 'notes'} saved</p>
          <button type="button" className={styles.go} onClick={onClose}>Back to the board</button>
        </div>
      ) : (
        <div className={styles.stageGrid} data-many={many || undefined} data-list={listOpen || undefined} ref={stage} tabIndex={-1}>
          <div className={styles.stageHead}>
            <div className={styles.stageBar}>
              <h2 aria-live="polite">With {first} · {step + 1} of {queue.length}</h2>
              {many && <>
                <button type="button" aria-label="Previous point" title="Previous (← key)" disabled={busy || step === 0} onClick={() => go(step - 1)}><ChevronLeft size={22} /></button>
                <button type="button" aria-label="Next point" title="Next (→ key)" disabled={busy || step === queue.length - 1} onClick={() => go(step + 1)}><ChevronRight size={22} /></button>
              </>}
              <button type="button" aria-label="Close" onClick={close}><X size={20} /></button>
            </div>
            <div className={styles.progress}>
              <div aria-hidden="true"><i style={{ width: `${answered / queue.length * 100}%` }} /></div>
              <span>{answered} of {queue.length} answered</span>
              {many && <button type="button" aria-expanded={listOpen} onClick={() => setListOpen(o => !o)}>{listOpen ? 'Back to the point' : 'All points'}</button>}
            </div>
            {asking && (
              <div className={styles.ask} role="alert">
                <p>{unsaved === 1 ? '1 note is' : `${unsaved} notes are`} typed but not saved. Close anyway?</p>
                <button type="button" autoFocus onClick={() => { setAsking(false); stage.current?.focus() }}>Keep talking</button>
                <button type="button" onClick={onClose}>Close without saving</button>
              </div>
            )}
          </div>
          {many && (
            <nav className={styles.points} aria-label="All points">
              <ol>
                {queue.map((q, i) => (
                  <li key={q.id}>
                    <button type="button" ref={i === step ? current : undefined} aria-current={i === step || undefined} disabled={busy} onClick={() => go(i)}>
                      <b>{answers[q.id] ? <Check size={15} aria-label={ANSWERED[answers[q.id]]} /> : i + 1}</b>
                      <span><em>{q.title}</em>{drafts[q.id]?.trim() && <small>Note not saved</small>}</span>
                    </button>
                  </li>
                ))}
              </ol>
            </nav>
          )}
          <div className={styles.point}>
            <div className={styles.big} key={item.id}>
              <h3>{item.title}</h3>
              <div className={styles.meta}>{taskLabel(item)}<span className={styles.chip}>{daysOpen(item) ? `${daysOpen(item)} days open` : 'New'}</span></div>
              {item.details && <p className={styles.details}>{item.details}</p>}
              <div className={styles.recap}>
                <b>{history[0] ? `LAST TIME · ${shortDate(history[0].created_at)}` : 'FIRST TIME'}</b>
                <p>{history[0]?.body ?? 'Not discussed yet.'}</p>
              </div>
              {history.length > 1 && (
                <details>
                  <summary>Older notes ({history.length - 1})</summary>
                  <div className={styles.log}>{history.slice(1).map(n => <p key={n.id}><b>{shortDate(n.created_at)}</b>{n.body}</p>)}</div>
                </details>
              )}
              {how ? <p className={styles.answered}><Check size={16} aria-hidden="true" /> Answered: {ANSWERED[how]}</p> : <>
                <label className={styles.label} htmlFor="talk-note">What was said today?</label>
                <textarea id="talk-note" className={styles.field} maxLength={2000} value={note} readOnly={busy}
                  onChange={e => setDrafts(all => ({ ...all, [item.id]: e.target.value }))}
                  placeholder="Type or use your keyboard’s mic" />
              </>}
              {failed && <p role="alert">That did not save. Check your connection and try again.</p>}
            </div>
            {!how && (
              <div className={styles.verbs}>
                <button type="button" data-main disabled={busy} onClick={() => void answer('done')}>✓ Done</button>
                <button type="button" disabled={busy} onClick={() => void answer('keep')}>Keep open →</button>
                <button type="button" disabled={busy} onClick={() => void answer('later')}>Hide 3 days</button>
              </div>
            )}
          </div>
        </div>
      )}
    </Sheet>
  )
}
