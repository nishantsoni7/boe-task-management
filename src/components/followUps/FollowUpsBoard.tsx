'use client'

import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Clock3, MoveRight, Play, Trash2 } from 'lucide-react'
import { AppLink } from '@/components/ui/AppLink'
import {
  OLD_AFTER_DAYS, daysOpen, isHidden, rankPeople, returnDate, shortDate,
  type FollowUpItem, type FollowUpPerson,
} from '@/lib/followUps/followUps'
import {
  addFollowUp, addFollowUpNote, loadFollowUps, updateFollowUp, type FollowUpBook, type ItemPatch,
} from '@/lib/followUps/followUpsData'
import { istToday } from '@/lib/istDate'
import { EMPTY_PICK, PersonPicker, toChoice, type PickerValue } from './PersonPicker'
import { Sheet } from './Sheet'
import { TalkMode, type TalkAnswer } from './TalkMode'
import { Confetti } from './Confetti'
import styles from './followUps.module.css'

const KEY = ['follow-ups']
const TINTS = [['#B9472E', '#F8E7E1'], ['#2F6B8A', '#E3EFF5'], ['#5B7A3A', '#EBF1E2'], ['#7A4E86', '#F1E8F4'], ['#8A6414', '#F8EFD9']]
/** A person keeps their colour wherever they rank. */
const tintOf = (id: string) => {
  const [c, bg] = TINTS[[...id].reduce((n, ch) => n + ch.charCodeAt(0), 0) % TINTS.length]
  return { '--c': c, '--bg': bg } as React.CSSProperties
}
const initials = (name: string) => name.split(/[\s·]+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase()

type Tab = 'open' | 'hidden' | 'done'
type Open = { kind: 'detail' | 'hide' | 'move'; id: string } | null
type Toast = { text: string; undo?: () => void } | null

export function FollowUpsBoard() {
  const queryClient = useQueryClient()
  const { data, isPending, isError, refetch } = useQuery({ queryKey: KEY, queryFn: loadFollowUps })
  const [tab, setTab] = useState<Tab>('open')
  const [sheet, setSheet] = useState<Open>(null)
  const [talk, setTalk] = useState<{ person: FollowUpPerson; queue: FollowUpItem[] } | null>(null)
  const [toast, setToast] = useState<Toast>(null)
  const [party, setParty] = useState(0)
  const [title, setTitle] = useState('')
  const [pick, setPick] = useState<PickerValue>(EMPTY_PICK)
  const [saving, setSaving] = useState(false)
  const [drag, setDrag] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const titleRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 6000)
    return () => clearTimeout(timer)
  }, [toast])
  useEffect(() => {
    if (!party) return
    const timer = setTimeout(() => setParty(0), 2500)
    return () => clearTimeout(timer)
  }, [party])

  if (isPending) return <p className={styles.state}>Loading your follow-ups…</p>
  if (isError || !data) {
    return (
      <div className={styles.wrap}>
        <p className={styles.state}>Follow-ups could not be loaded. <button type="button" className={styles.pill} onClick={() => void refetch()}>Try again</button></p>
      </div>
    )
  }

  const { people, items, notes, taskStatus, team } = data
  const today = istToday()
  const ranked = rankPeople(people, items, today)
  const open = ranked.flatMap(g => g.items)
  const hidden = items.filter(i => !i.done_at && isHidden(i, today)).sort((a, b) => a.hidden_until!.localeCompare(b.hidden_until!))
  const done = items.filter(i => i.done_at).sort((a, b) => b.done_at!.localeCompare(a.done_at!))
  const doneToday = done.filter(i => istToday(new Date(i.done_at!)) === today).length
  const percent = doneToday + open.length ? Math.round((doneToday / (doneToday + open.length)) * 100) : 100
  const top = ranked[0]?.items.length ? ranked[0] : null
  const nameOf = (id: string) => people.find(p => p.id === id)?.name ?? ''
  const noteOf = (id: string) => notes.find(n => n.item_id === id)
  const reload = () => queryClient.invalidateQueries({ queryKey: KEY })

  /** Runs a write; says so when it fails, so nothing is ever silently lost. */
  const run = async (write: () => Promise<unknown>): Promise<boolean> => {
    try {
      await write()
      await reload()
      return true
    } catch {
      setToast({ text: 'That did not save. Check your connection and try again.' })
      await reload()
      return false
    }
  }

  const change = async (item: FollowUpItem, patch: ItemPatch, text: string) => {
    setSheet(null)
    const before: ItemPatch = {
      person_id: item.person_id, hidden_until: item.hidden_until, done_at: item.done_at, deleted_at: null,
    }
    // Shown at once; the reload after the write is the truth either way.
    queryClient.setQueryData<FollowUpBook>(KEY, book => book && {
      ...book,
      items: patch.deleted_at ? book.items.filter(i => i.id !== item.id) : book.items.map(i => i.id === item.id ? { ...i, ...patch } : i),
    })
    if (!await run(() => updateFollowUp(item.id, patch))) return
    setToast({ text, undo: () => { setToast(null); void run(() => updateFollowUp(item.id, before)) } })
    if (patch.done_at && open.filter(i => i.person_id === item.person_id).length === 1) setParty(n => n + 1)
  }
  const markDone = (i: FollowUpItem) => void change(i, { done_at: new Date().toISOString() }, 'Done ✓')
  const remove = (i: FollowUpItem) => void change(i, { deleted_at: new Date().toISOString() }, 'Deleted')
  const hide = (i: FollowUpItem, days: number) => {
    const until = returnDate(days, today)
    void change(i, { hidden_until: until }, `Hidden until ${shortDate(until)}`)
  }
  const move = (i: FollowUpItem, personId: string) => {
    if (i.person_id === personId) setSheet(null)
    else void change(i, { person_id: personId }, `Moved to ${nameOf(personId)}`)
  }

  const add = async (e: React.FormEvent) => {
    e.preventDefault()
    const choice = toChoice(pick, team)
    if (!choice) { setToast({ text: 'Choose who it is with.' }); return }
    if (!title.trim() || saving) return
    setSaving(true)
    const ok = await run(() => addFollowUp(choice, title))
    setSaving(false)
    if (!ok) return
    setTitle('')
    if (pick.key !== 'new' && !pick.key.startsWith('u:')) setToast({ text: 'Added' })
    else { setPick(EMPTY_PICK); setToast({ text: 'Added' }) }
    titleRef.current?.focus()
  }
  const addFor = (personId: string) => {
    setPick({ key: `p:${personId}`, name: '' })
    titleRef.current?.focus()
    titleRef.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
  }

  const answer = (item: FollowUpItem, how: TalkAnswer, note: string) => run(async () => {
    if (note.trim()) await addFollowUpNote(item.id, note)
    if (how === 'done') await updateFollowUp(item.id, { done_at: new Date().toISOString() })
    if (how === 'later') await updateFollowUp(item.id, { hidden_until: returnDate(3) })
  })

  const taskChip = (item: FollowUpItem) => {
    const status = item.task_id ? taskStatus[item.task_id] : undefined
    return status
      ? <span className={styles.chip} data-tone={status === 'completed' ? 'ok' : undefined}>Task · {status.replace('_', ' ')}</span>
      : null
  }

  const drop = (target: string) => {
    const item = items.find(i => i.id === drag)
    setDrag(null); setOver(null)
    if (!item) return
    if (target === 'done') markDone(item)
    else if (target === 'delete') remove(item)
    else if (target === 'hide') setSheet({ kind: 'hide', id: item.id })
    else move(item, target)
  }
  const dropZone = (target: string) => ({
    'data-over': over === target || undefined,
    onDragOver: (e: React.DragEvent) => { if (drag) { e.preventDefault(); setOver(target) } },
    onDrop: (e: React.DragEvent) => { e.preventDefault(); drop(target) },
  })

  const selected = sheet ? items.find(i => i.id === sheet.id) : undefined

  return (
    <div className={styles.wrap}>
      <div className={styles.tabs} role="tablist">
        {([['open', 'To discuss', open.length], ['hidden', 'Hidden', hidden.length], ['done', 'Done', done.length]] as const).map(([key, label, count]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}>{label} {count}</button>
        ))}
      </div>

      {tab === 'open' && (
        <>
          <section className={styles.hero}>
            <div className={styles.ring} style={{ '--p': percent } as React.CSSProperties}>
              <span>{doneToday}/{doneToday + open.length}<small>done today</small></span>
            </div>
            <div className={styles.who}>
              {top ? (
                <>
                  <small>TALK TO FIRST</small>
                  <h2>{top.person.name}</h2>
                  <p>{top.items.length} {top.items.length === 1 ? 'point' : 'points'} waiting, oldest {daysOpen(top.items[0], today)} days</p>
                </>
              ) : (
                <>
                  <h2>{items.length ? 'All clear 🎉' : 'Start your list'}</h2>
                  <p>{items.length ? 'Nothing left to follow up.' : 'Add the first thing you want to raise with someone.'}</p>
                </>
              )}
            </div>
            {top && (
              <button type="button" className={styles.go} onClick={() => setTalk({ person: top.person, queue: top.items })}>
                <Play size={18} /> Start the talk
              </button>
            )}
          </section>

          <form className={styles.quick} onSubmit={add}>
            <input ref={titleRef} aria-label="What do you need to follow up?" placeholder="What do you need to follow up?"
              maxLength={300} value={title} onChange={e => setTitle(e.target.value)} />
            <PersonPicker value={pick} onChange={setPick} people={people} team={team} />
            <button type="submit" className={styles.solid} disabled={saving || !title.trim()}>Add</button>
          </form>

          <div className={styles.board}>
            {ranked.filter(g => g.items.length).map(({ person, items: mine }) => (
              <section key={person.id} className={styles.person} style={tintOf(person.id)} {...dropZone(person.id)}>
                <header>
                  <span className={styles.avatar}>{initials(person.name)}</span>
                  <h2>{person.name}</h2>
                  <button type="button" className={styles.talk} onClick={() => setTalk({ person, queue: mine })}
                    aria-label={`Talk to ${person.name}, ${mine.length} points`}>Talk <em>{mine.length}</em></button>
                </header>
                {mine.map(item => (
                  <Card key={item.id} item={item} note={noteOf(item.id)?.body} noteDate={noteOf(item.id)?.created_at}
                    chip={taskChip(item)} age={daysOpen(item, today)}
                    onOpen={() => setSheet({ kind: 'detail', id: item.id })}
                    onDone={() => markDone(item)} onDelete={() => remove(item)}
                    onHide={() => setSheet({ kind: 'hide', id: item.id })} onMove={() => setSheet({ kind: 'move', id: item.id })}
                    onDrag={on => { setDrag(on ? item.id : null); if (!on) setOver(null) }} />
                ))}
                <button type="button" className={styles.add} onClick={() => addFor(person.id)}>+ Add a point</button>
              </section>
            ))}
          </div>
          {ranked.some(g => !g.items.length) && (
            <div className={styles.clear}>All clear:
              {ranked.filter(g => !g.items.length).map(({ person }) => (
                <button key={person.id} type="button" className={styles.pill} {...dropZone(person.id)} onClick={() => addFor(person.id)}>{person.name} +</button>
              ))}
            </div>
          )}
        </>
      )}

      {tab !== 'open' && (
        <div>
          {(tab === 'hidden' ? hidden : done).map(item => (
            <div key={item.id} className={styles.row}>
              <span className={styles.avatar} style={tintOf(item.person_id)}>{initials(nameOf(item.person_id))}</span>
              <button type="button" className={styles.rowText} onClick={() => setSheet({ kind: 'detail', id: item.id })}>
                {item.title}
                <small>{nameOf(item.person_id)} · {tab === 'hidden' ? `returns ${shortDate(item.hidden_until!)}` : `done ${shortDate(item.done_at!)}`}</small>
              </button>
              <button type="button" className={styles.pill}
                onClick={() => void change(item, { done_at: null, hidden_until: null }, 'Back on the board')}>
                {tab === 'hidden' ? 'Bring back' : 'Reopen'}
              </button>
            </div>
          ))}
          {!(tab === 'hidden' ? hidden : done).length && <p className={styles.state}>Nothing here.</p>}
        </div>
      )}

      <div className={styles.dock} data-up={drag ? true : undefined} aria-hidden={!drag}>
        <div {...dropZone('done')}><Check size={18} /> Done</div>
        <div {...dropZone('hide')}><Clock3 size={18} /> Hide</div>
        <div {...dropZone('delete')}><Trash2 size={18} /> Delete</div>
      </div>

      {sheet?.kind === 'hide' && selected && (
        <Sheet label="Hide" onClose={() => setSheet(null)}><HideForm onHide={days => hide(selected, days)} /></Sheet>
      )}
      {sheet?.kind === 'move' && selected && (
        <Sheet label="Move" onClose={() => setSheet(null)}>
          <h2>Move to</h2>
          <div className={styles.chips}>
            {people.filter(p => p.id !== selected.person_id).map(p => (
              <button key={p.id} type="button" className={styles.pill} onClick={() => move(selected, p.id)}>{p.name}</button>
            ))}
            {people.length < 2 && <p>Add a second person first.</p>}
          </div>
        </Sheet>
      )}
      {sheet?.kind === 'detail' && selected && (
        <Sheet label={selected.title} onClose={() => setSheet(null)}>
          <h2>{selected.title}</h2>
          <div className={styles.meta}>
            <span>{nameOf(selected.person_id)}</span>{taskChip(selected)}
            {selected.task_id && <AppLink href={`/tasks/${selected.task_id}?returnTo=%2Ftasks%2Ffollow-ups`}>Open task</AppLink>}
          </div>
          <NoteForm onSave={note => run(() => addFollowUpNote(selected.id, note))} />
          <h3 className={styles.label}>Earlier</h3>
          <div className={styles.log}>
            {notes.filter(n => n.item_id === selected.id).map(n => <p key={n.id}><b>{shortDate(n.created_at)}</b>{n.body}</p>)}
            {!noteOf(selected.id) && <p>No discussion yet.</p>}
          </div>
          <div className={styles.chips}>
            {!selected.done_at && <button type="button" className={styles.pill} onClick={() => markDone(selected)}>Done</button>}
            <button type="button" className={styles.pill} onClick={() => setSheet({ kind: 'hide', id: selected.id })}>Hide</button>
            <button type="button" className={styles.pill} onClick={() => setSheet({ kind: 'move', id: selected.id })}>Move</button>
            <button type="button" className={styles.pill} onClick={() => remove(selected)}>Delete</button>
            <button type="button" className={styles.pill} onClick={() => setSheet(null)}>Close</button>
          </div>
        </Sheet>
      )}

      {talk && (
        <TalkMode person={talk.person} queue={talk.queue} notes={notes} tint={tintOf(talk.person.id)}
          taskLabel={taskChip} onAnswer={answer} onClose={() => setTalk(null)} />
      )}
      {party > 0 && <Confetti key={party} />}
      {toast && (
        <div className={styles.toast} role="status">
          {toast.text}
          {toast.undo && <button type="button" onClick={toast.undo}>Undo</button>}
        </div>
      )}
    </div>
  )
}

function Card({ item, note, noteDate, chip, age, onOpen, onDone, onDelete, onHide, onMove, onDrag }: {
  item: FollowUpItem; note?: string; noteDate?: string; chip: React.ReactNode; age: number
  onOpen: () => void; onDone: () => void; onDelete: () => void; onHide: () => void; onMove: () => void
  onDrag: (dragging: boolean) => void
}) {
  // Phone: swipe right = done, left = hide. Mouse: drag.
  const [mouse] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: fine)').matches)
  const [dx, setDx] = useState(0)
  const start = useRef<number | null>(null)
  const swiped = useRef(false)
  const end = (cancelled: boolean) => {
    if (start.current === null) return
    start.current = null
    setDx(0)
    if (cancelled || Math.abs(dx) < 90) return
    if (dx > 0) onDone()
    else onHide()
  }
  return (
    <article
      className={styles.card}
      data-old={age > OLD_AFTER_DAYS || undefined}
      data-swipe={dx > 90 ? 'done' : dx < -90 ? 'hide' : undefined}
      style={dx ? { transform: `translateX(${dx}px)` } : undefined}
      draggable={mouse}
      onDragStart={e => { e.dataTransfer.setData('text/plain', item.id); onDrag(true) }}
      onDragEnd={() => onDrag(false)}
      onPointerDown={e => { swiped.current = false; if (e.pointerType === 'touch') start.current = e.clientX }}
      onPointerMove={e => {
        if (start.current === null) return
        const next = e.clientX - start.current
        if (Math.abs(next) > 10) swiped.current = true
        setDx(next)
      }}
      onPointerUp={() => end(false)}
      onPointerCancel={() => end(true)}
    >
      <button type="button" className={styles.open} onClick={() => { if (!swiped.current) onOpen() }}>
        <strong>{item.title}</strong>
        {note && noteDate && <span className={styles.last}>{shortDate(noteDate)} · {note}</span>}
        <span className={styles.meta}>
          {chip}
          <span className={styles.chip} data-tone={age > OLD_AFTER_DAYS ? 'bad' : undefined}>{age ? `${age} ${age === 1 ? 'day' : 'days'}` : 'New'}</span>
        </span>
      </button>
      <div className={styles.hover}>
        <button type="button" title="Done" aria-label={`Done: ${item.title}`} onClick={onDone}><Check size={17} /></button>
        <button type="button" title="Hide" aria-label={`Hide: ${item.title}`} onClick={onHide}><Clock3 size={17} /></button>
        <button type="button" title="Move" aria-label={`Move: ${item.title}`} onClick={onMove}><MoveRight size={17} /></button>
        <button type="button" title="Delete" aria-label={`Delete: ${item.title}`} onClick={onDelete}><Trash2 size={17} /></button>
      </div>
    </article>
  )
}

function HideForm({ onHide }: { onHide: (days: number) => void }) {
  const [days, setDays] = useState('10')
  return (
    <>
      <h2>Bring it back after</h2>
      <div className={styles.chips}>
        {[1, 2, 3, 7, 15].map(n => <button key={n} type="button" className={styles.pill} onClick={() => onHide(n)}>{n} {n === 1 ? 'day' : 'days'}</button>)}
      </div>
      <form className={styles.chips} onSubmit={e => { e.preventDefault(); onHide(Number(days)) }}>
        <label className={styles.label} htmlFor="hide-days">Or any number of days</label>
        <input id="hide-days" className={styles.field} type="number" min={1} max={365} required value={days} onChange={e => setDays(e.target.value)} />
        <button type="submit" className={styles.solid}>Hide</button>
      </form>
    </>
  )
}

function NoteForm({ onSave }: { onSave: (note: string) => Promise<boolean> }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <form onSubmit={async e => {
      e.preventDefault()
      if (!note.trim() || busy) return
      setBusy(true)
      if (await onSave(note)) setNote('')
      setBusy(false)
    }}>
      <label className={styles.label} htmlFor="note">What was discussed?</label>
      <textarea id="note" className={styles.field} maxLength={2000} value={note} onChange={e => setNote(e.target.value)} />
      <button type="submit" className={styles.solid} disabled={busy || !note.trim()}>Save note</button>
    </form>
  )
}
