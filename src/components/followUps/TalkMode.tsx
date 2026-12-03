'use client'

// One point at a time, with what was said last: for use while standing with the person.
import { useState } from 'react'
import { X } from 'lucide-react'
import { daysOpen, shortDate, type FollowUpItem, type FollowUpNote, type FollowUpPerson } from '@/lib/followUps/followUps'
import { Sheet } from './Sheet'
import { Confetti } from './Confetti'
import styles from './followUps.module.css'

export type TalkAnswer = 'done' | 'keep' | 'later'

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
  const [note, setNote] = useState('')
  const [saved, setSaved] = useState(0)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const first = person.name.split(' ')[0]
  const item = queue[step]

  const answer = async (how: TalkAnswer) => {
    if (busy) return
    setBusy(true)
    setFailed(false)
    const ok = await onAnswer(item, how, note)
    setBusy(false)
    if (!ok) { setFailed(true); return }
    if (note.trim()) setSaved(n => n + 1)
    setNote('')
    setStep(n => n + 1)
  }

  const history = item ? notes.filter(n => n.item_id === item.id) : []
  return (
    <Sheet label={`Talk with ${first}`} onClose={onClose} className={styles.stage} style={tint}>
      {!item ? (
        <div className={styles.win}>
          <Confetti />
          <h2>That’s {first} done 🎉</h2>
          <p>{queue.length} {queue.length === 1 ? 'point' : 'points'} covered · {saved} {saved === 1 ? 'note' : 'notes'} saved</p>
          <button type="button" className={styles.go} onClick={onClose}>Back to the board</button>
        </div>
      ) : (
        <>
          <div className={styles.stageBar}>
            <h2>With {first} · {step + 1} of {queue.length}</h2>
            <button type="button" aria-label="Close" onClick={onClose}><X size={20} /></button>
          </div>
          <div className={styles.dots} aria-hidden="true">{queue.map((q, i) => <i key={q.id} data-on={i <= step || undefined} />)}</div>
          <div className={styles.big} key={item.id}>
            <h3>{item.title}</h3>
            <div className={styles.meta}>{taskLabel(item)}<span className={styles.chip}>{daysOpen(item) ? `${daysOpen(item)} days open` : 'New'}</span></div>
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
            <label className={styles.label} htmlFor="talk-note">What was said today?</label>
            <textarea id="talk-note" className={styles.field} maxLength={2000} value={note} onChange={e => setNote(e.target.value)}
              placeholder="Type or use your keyboard’s mic" />
            {failed && <p role="alert">That did not save. Check your connection and try again.</p>}
          </div>
          <div className={styles.verbs}>
            <button type="button" data-main disabled={busy} onClick={() => void answer('done')}>✓ Done</button>
            <button type="button" disabled={busy} onClick={() => void answer('keep')}>Keep open →</button>
            <button type="button" disabled={busy} onClick={() => void answer('later')}>Hide 3 days</button>
          </div>
        </>
      )}
    </Sheet>
  )
}
