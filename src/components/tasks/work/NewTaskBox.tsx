'use client'

// One line to write a task; the choices appear in a second line while it is being written. Clicking elsewhere folds it
// back to one line: what was typed stays, marked "Not added yet".

import { useEffect, useRef, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Paperclip, Plus } from 'lucide-react'
import { ACCEPTED_ATTACHMENT_TYPES, filterAcceptedFiles } from '@/lib/attachment-utils'
import { useDragAndPaste } from '@/hooks/useDragAndPaste'
import { createWorkTask, type NewTask } from '@/lib/tasks/work/newTask'
import type { WorkView } from '@/lib/tasks/work/workList'
import { Chip, DateField, SelectField } from './fields'
import { Pill } from './WorkTaskPanel'
import s from './work.module.css'

type Props = {
  me: string; view: WorkView; today: string; team: string; supabase: SupabaseClient
  people: { id: string; full_name: string }[]
  draft: NewTask; onDraft: (change: Partial<NewTask>) => void; onClear: () => void
  onCreated: (id: string, to: string, trouble: Promise<string | null>) => void
}

export function NewTaskBox({ me, view, today, team, supabase, people, draft, onDraft, onClear, onCreated }: Props) {
  const [touched, setTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [similar, setSimilar] = useState<string | null>(null)
  const guard = useRef(false)
  const box = useRef<HTMLDivElement>(null)
  const title = useRef<HTMLInputElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  const empty = !draft.title && !draft.note && draft.files.length === 0
  const on = touched
  const [details, setDetails] = useState(false)
  const to = draft.to ?? (view === 'my' ? me : '')

  // Closed on click, not on blur: the list must not move under a pointer that is half-way through a click.
  useEffect(() => {
    if (!touched) return
    // The path, not contains(): a button that removes itself (Clear, a file's cross) is no longer inside by now.
    const onClick = (e: MouseEvent) => { if (box.current && !e.composedPath().includes(box.current)) { setTouched(false); setDetails(false); setError(null); setSimilar(null) } }
    document.addEventListener('click', onClick)
    return () => document.removeEventListener('click', onClick)
  }, [touched])

  const addFiles = (files: File[]) => {
    if (files.length === 0) return
    const { accepted, rejectedNames } = filterAcceptedFiles(files)
    setError(rejectedNames.length ? `This kind of file cannot be added: ${rejectedNames.join(', ')}` : null)
    onDraft({ files: [...draft.files, ...accepted] })
  }
  const { dropActive, ...drop } = useDragAndPaste(addFiles)

  const add = async (evenIfSimilar: boolean) => {
    setTouched(true)
    if (!draft.title.trim()) { title.current?.focus(); return }
    if (!to) { setError('Choose who it is for.'); document.getElementById('work-new-person')?.focus(); return }
    setError(null)
    setSimilar(null)
    setBusy(true)
    const result = await createWorkTask(supabase, me, team, to, draft, { guard, evenIfSimilar })
      .catch(e => { console.error('[work] new task failed:', e); return { kind: 'failed' as const, message: 'The task was not saved. Please try again.' } })
    if (result.kind === 'busy') return
    setBusy(false)
    if (result.kind === 'similar') setSimilar(result.title)
    else if (result.kind === 'failed') setError(result.message)
    else {
      setDetails(false)
      onCreated(result.id, to, result.trouble)
      requestAnimationFrame(() => title.current?.focus())
    }
  }

  return (
    <div className={s.quick} ref={box}>
      <form className={s.write} data-on={on} data-drop={dropActive} onSubmit={e => { e.preventDefault(); void add(false) }} {...drop}>
        <Plus aria-hidden="true" />
        <input ref={title} id="work-new-title" type="text" aria-label="New task" placeholder={on ? 'For example: 547: send the fabric photo' : 'New task'} autoComplete="off" maxLength={300} readOnly={busy}
          value={draft.title} onFocus={() => setTouched(true)} onChange={e => { setTouched(true); setSimilar(null); onDraft({ title: e.target.value }) }} />
        {!on && !empty && <Pill>Not added yet</Pill>}
        {on && (
          <>
            {(details || draft.note) && <textarea rows={1} autoFocus={details} aria-label="Details" placeholder="Details (optional)" readOnly={busy} value={draft.note} onChange={e => onDraft({ note: e.target.value })} />}
            <div className={s.choices}>
              <SelectField id="work-new-person" label="Who it is for" value={to} onChange={v => { setError(null); onDraft({ to: v }) }}
                options={[...(to ? [] : [['', 'Choose person'] as const]), [me, 'To: me'], ...people.filter(p => p.id !== me).map(p => [p.id, `To: ${p.full_name}`] as const)]} />
              <DateField label="Due date" value={draft.due} today={today} onChange={due => onDraft({ due })} />
              <SelectField label="Priority" value={draft.high ? 'high' : 'medium'} onChange={v => onDraft({ high: v === 'high' })} options={[['medium', 'Medium priority'], ['high', 'High priority']]} />
              {!details && !draft.note && <button type="button" className={s.quiet} onClick={() => setDetails(true)}>Add details</button>}
              <button type="button" className={s.icon} aria-label="Attach photos or files" title="Attach photos or files" onClick={() => fileInput.current?.click()}><Paperclip aria-hidden="true" /></button>
              <input ref={fileInput} type="file" multiple hidden accept={ACCEPTED_ATTACHMENT_TYPES.join(',')} onChange={e => { addFiles([...e.target.files ?? []]); e.target.value = '' }} />
              {draft.files.map((f, i) => <Chip key={`${f.name}-${i}`} name={f.name} onRemove={() => onDraft({ files: draft.files.filter((_, n) => n !== i) })} />)}
              {!empty && <button type="button" className={`${s.quiet} ${s.end}`} onClick={() => { setDetails(false); setError(null); setSimilar(null); onClear(); title.current?.focus() }}>Clear</button>}
              <button type="submit" className={s.main} disabled={busy || !draft.title.trim()}>{busy ? 'Adding…' : 'Add'}</button>
            </div>
          </>
        )}
      </form>
      {error && <p className={s.trouble} role="alert">{error}</p>}
      {similar && (
        <p className={s.trouble} role="alert">
          A similar task is already open: “{similar}”
          <button type="button" className={s.button} onClick={() => void add(true)}>Add anyway</button>
          <button type="button" className={s.quiet} onClick={() => { setSimilar(null); title.current?.focus() }}>Change it</button>
        </p>
      )}
    </div>
  )
}
