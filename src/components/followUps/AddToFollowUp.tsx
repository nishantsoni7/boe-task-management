'use client'

// "Add to follow-up" on Task Detail and the task preview drawer. Draws nothing without the grant.
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { MessagesSquare } from 'lucide-react'
import { useCanUseFollowUps } from '@/hooks/useCanUseFollowUps'
import { addFollowUp, loadFollowUps, type FollowUpBook } from '@/lib/followUps/followUpsData'
import { matchPeople, type PersonChoiceRow } from '@/lib/followUps/followUps'
import { PersonSearch, choiceOf } from './PersonSearch'
import { Sheet } from './Sheet'
import styles from './followUps.module.css'

type TaskRef = { id: string; title: string; assigned_to?: string | null; created_by?: string | null }

// `compact`: a cell of Task Detail's action row, icon above a short label (.boe-task-actions--compact sets its size).
export function AddToFollowUp({ task, userId, compact = false }: { task: TaskRef; userId: string | null | undefined; compact?: boolean }) {
  const allowed = useCanUseFollowUps()
  const queryClient = useQueryClient()
  const [book, setBook] = useState<FollowUpBook | null>(null)
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [pick, setPick] = useState<PersonChoiceRow | null>(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  if (!allowed) return null

  const start = async () => {
    setOpen(true); setBook(null); setMessage(''); setTitle(task.title)
    try {
      const loaded = await loadFollowUps()
      // The other person on the task: its assignee, or whoever created it when the task is mine.
      const other = task.assigned_to !== userId ? task.assigned_to : task.created_by
      setPick((other && other !== userId && matchPeople('', loaded.people, loaded.team).find(r => r.userId === other)) || null)
      if (loaded.items.some(i => i.task_id === task.id && !i.done_at)) setMessage('This task is already in your follow-ups.')
      setBook(loaded)
    } catch {
      setMessage('Follow-ups could not be loaded. Close and try again.')
    }
  }

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!pick) { setMessage('Choose who it is with.'); return }
    if (!title.trim() || busy) return
    setBusy(true)
    try {
      await addFollowUp(choiceOf(pick), title, task.id)
      await queryClient.invalidateQueries({ queryKey: ['follow-ups'] })
      setOpen(false)
    } catch {
      setMessage('That did not save. Try again.')
    }
    setBusy(false)
  }

  return (
    <>
      <button type="button" className={styles.taskButton} onClick={() => void start()} aria-label="Add to follow-up" title="Add to follow-up">
        {compact
          ? <><MessagesSquare size={17} strokeWidth={2.2} style={{ flexShrink: 0 }} aria-hidden="true" /><span className="boe-task-action-label">Follow-up</span></>
          : 'Add to follow-up'}
      </button>
      {open && (
        <Sheet label="Add to follow-up" onClose={() => setOpen(false)}>
          <h2>Add to follow-up</h2>
          {message && <p role="status">{message}</p>}
          <form onSubmit={save}>
            <label className={styles.label} htmlFor="fu-title">What to follow up</label>
            <textarea id="fu-title" className={styles.field} maxLength={300} value={title} onChange={e => setTitle(e.target.value)} />
            {book && !pick && <PersonSearch people={book.people} team={book.team} onPick={setPick} />}
            <div className={styles.chips}>
              {pick && <button type="button" className={styles.pill} onClick={() => setPick(null)}>With {pick.name} · change</button>}
              <button type="submit" className={styles.solid} disabled={!book || !pick || busy}>Add</button>
              <button type="button" className={styles.pill} onClick={() => setOpen(false)}>Cancel</button>
            </div>
          </form>
        </Sheet>
      )}
    </>
  )
}
