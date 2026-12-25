'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Clock3, Play, Trash2 } from 'lucide-react'
import { AppLink } from '@/components/ui/AppLink'
import {
  daysOpen, isHidden, keepOrder, placeColumns, rankPeople, returnDate, shortDate,
  type FollowUpItem, type FollowUpPerson, type PersonChoiceRow,
} from '@/lib/followUps/followUps'
import {
  addFollowUp, addFollowUpNote, ensurePerson, loadFollowUps, updateFollowUp, type FollowUpBook, type ItemPatch,
} from '@/lib/followUps/followUpsData'
import { istToday } from '@/lib/istDate'
import { PersonSearch, choiceOf } from './PersonSearch'
import { initials, tintOf } from './look'
import { Sheet } from './Sheet'
import { TalkMode, type TalkAnswer } from './TalkMode'
import { Confetti } from './Confetti'
import styles from './followUps.module.css'

const KEY = ['follow-ups']
/** A box is never narrower than this; GAP matches .board's gap in the CSS. */
const BOX_MIN = 290
const GAP = 24

type Tab = 'open' | 'hidden' | 'done'
type Open = { kind: 'detail' | 'hide' | 'move'; id: string } | { kind: 'person' } | null
type Toast = { text: string; undo?: () => void } | null

export function FollowUpsBoard() {
  const queryClient = useQueryClient()
  // Staff names are read once per visit; a reload after a save reuses them (that read cost seconds a save, 15 Dec).
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: KEY,
    queryFn: () => {
      const team = queryClient.getQueryData<FollowUpBook>(KEY)?.team
      return loadFollowUps(team?.length ? team : undefined)
    },
  })
  const [tab, setTab] = useState<Tab>('open')
  const [sheet, setSheet] = useState<Open>(null)
  const [talk, setTalk] = useState<{ person: FollowUpPerson; queue: FollowUpItem[] } | null>(null)
  const [toast, setToast] = useState<Toast>(null)
  const [party, setParty] = useState(0)
  const [pending, setPending] = useState<FollowUpItem[]>([])
  const [drag, setDrag] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const [order, setOrder] = useState<string[]>([])
  const [focus, setFocus] = useState<string | null>(null)
  /** People being written to: their box stays although they have no points yet. */
  const [writing, setWriting] = useState<string[]>([])
  const [columns, setColumns] = useState(1)
  const [placed, setPlaced] = useState<string[][]>([])
  const adding = useRef(0)
  const watcher = useRef<ResizeObserver>(null)
  // The board's width decides how many columns fit.
  const boardRef = useCallback((el: HTMLDivElement | null) => {
    watcher.current?.disconnect()
    if (!el) return
    watcher.current = new ResizeObserver(([entry]) =>
      setColumns(Math.max(1, Math.floor((entry.contentRect.width + GAP) / (BOX_MIN + GAP)))))
    watcher.current.observe(el)
  }, [])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 6000)
    return () => clearTimeout(timer)
  }, [toast])
  const busy = !!sheet || !!talk
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (busy || e.key.toLowerCase() !== 'n' || e.ctrlKey || e.metaKey || e.altKey) return
      if (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return
      e.preventDefault()
      setSheet({ kind: 'person' })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy])
  useEffect(() => {
    if (!party) return
    const timer = setTimeout(() => setParty(0), 2500)
    return () => clearTimeout(timer)
  }, [party])

  const nextOrder = data ? keepOrder(order, rankPeople(data.people, data.items)
    .filter(g => g.items.length || writing.includes(g.person.id)).map(g => g.person.id)) : order
  if (nextOrder.join() !== order.join()) setOrder(nextOrder)

  if (isPending) return <p className={styles.state}>Loading your follow-ups…</p>
  if (isError || !data) {
    return (
      <div className={styles.wrap}>
        <p className={styles.state}>Follow-ups could not be loaded. <button type="button" className={styles.pill} onClick={() => void refetch()}>Try again</button></p>
      </div>
    )
  }

  const { people, notes, taskStatus, team } = data
  const items = [...data.items, ...pending]
  const today = istToday()
  const ranked = rankPeople(people, items, today)
  const open = ranked.flatMap(g => g.items)
  const hidden = items.filter(i => !i.done_at && isHidden(i, today)).sort((a, b) => a.hidden_until!.localeCompare(b.hidden_until!))
  const done = items.filter(i => i.done_at).sort((a, b) => b.done_at!.localeCompare(a.done_at!))
  const boxes = nextOrder.map(id => ranked.find(g => g.person.id === id)).filter(g => !!g)
  // A box's height in rows: the name and the add line, then one per point.
  const nextPlaced = placeColumns(placed, nextOrder, id => 2 + (ranked.find(g => g.person.id === id)?.items.length ?? 0), columns)
  if (JSON.stringify(nextPlaced) !== JSON.stringify(placed)) setPlaced(nextPlaced)
  const boxOf = (id: string) => boxes.find(g => g.person.id === id)
  const personTint = (p: FollowUpPerson) => tintOf(p.user_id ?? p.id)
  const nameOf = (id: string) => people.find(p => p.id === id)?.name ?? ''
  const noteOf = (id: string) => notes.find(n => n.item_id === id)
  const keepBox = (id: string) => setWriting(list => list.includes(id) ? list : [...list, id])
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
  const move = async (i: FollowUpItem, row: PersonChoiceRow) => {
    setSheet(null)
    if (row.boxId === i.person_id) return
    let personId = row.boxId
    if (!personId && !await run(async () => { personId = await ensurePerson(choiceOf(row)) })) return
    await change(i, { person_id: personId! }, `Moved to ${row.name}`)
  }
  const moveToBox = (i: FollowUpItem, personId: string) =>
    void move(i, { key: personId, boxId: personId, name: nameOf(personId) })

  /** A searched name: the box opens with the cursor in it. */
  const startBox = async (row: PersonChoiceRow) => {
    setSheet(null)
    setTab('open')
    let personId = row.boxId
    if (!personId) {
      // No full reload here: it waits on /api/tasks/people and cost 7-8 s (15 Dec). The new box goes straight in.
      try {
        const id = personId = await ensurePerson(choiceOf(row))
        queryClient.setQueryData<FollowUpBook>(KEY, book => book && (book.people.some(p => p.id === id) ? book : {
          ...book, people: [...book.people, { id, user_id: row.userId ?? null, name: row.name.trim() }],
        }))
      } catch {
        setToast({ text: 'That did not save. Check your connection and try again.' })
        await reload()
        return
      }
    }
    keepBox(personId)
    setFocus(personId)
  }

  /** The point shows at once; the line stays ready for the next one. */
  const add = async (personId: string, title: string, details: string): Promise<boolean> => {
    const temp: FollowUpItem = {
      id: `tmp:${++adding.current}`, person_id: personId, task_id: null, title, details: details || null,
      hidden_until: null, done_at: null, created_at: new Date().toISOString(),
    }
    setPending(list => [...list, temp])
    const ok = await run(async () => {
      // The saved point replaces the grey one at once, before the reload.
      const saved = await addFollowUp({ personId }, title, null, details)
      queryClient.setQueryData<FollowUpBook>(KEY, book => book && { ...book, items: [saved, ...book.items] })
      setPending(list => list.filter(i => i.id !== temp.id))
    })
    setPending(list => list.filter(i => i.id !== temp.id))
    if (ok) setWriting(list => list.filter(id => id !== personId))
    return ok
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
    else moveToBox(item, target)
  }
  const dropZone = (target: string) => ({
    'data-over': over === target || undefined,
    onDragOver: (e: React.DragEvent) => { if (drag) { e.preventDefault(); setOver(target) } },
    onDrop: (e: React.DragEvent) => { e.preventDefault(); drop(target) },
  })

  const selected = sheet && sheet.kind !== 'person' ? items.find(i => i.id === sheet.id) : undefined

  return (
    <div className={styles.wrap}>
      <div className={styles.top}>
        <div className={styles.tabs} role="tablist">
          {([['open', 'To discuss', open.length], ['hidden', 'Hidden', hidden.length], ['done', 'Done', done.length]] as const).map(([key, label, count]) => (
            <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}>{label} {count}</button>
          ))}
        </div>
        <button type="button" className={styles.solid} onClick={() => setSheet({ kind: 'person' })}>+ Person <kbd>N</kbd></button>
      </div>

      {tab === 'open' && (
        <>
          {!boxes.length && <p className={styles.state}>Who do you need to follow up with? Choose + Person.</p>}

          <div className={styles.board} ref={boardRef}>
            {nextPlaced.map((ids, at) => (
              <div key={at} className={styles.column}>
                {ids.map(boxOf).filter(g => !!g).map(({ person, items: mine }) => (
                  <section key={person.id} className={styles.person} aria-label={person.name} {...dropZone(person.id)}>
                    <header>
                      <span className={styles.avatar}>{initials(person.name)}</span>
                      <h2>{person.name}</h2>
                      {mine.length > 0 && (
                        <button type="button" className={styles.talk} onClick={() => setTalk({ person, queue: mine })}
                          title={`Talk to ${person.name}`} aria-label={`Talk to ${person.name}, ${mine.length} ${mine.length === 1 ? 'point' : 'points'}`}>
                          {mine.length}<span><Play size={14} fill="currentColor" /></span>
                        </button>
                      )}
                    </header>
                    <div>
                      {[...mine].reverse().map(item => (
                        <Card key={item.id} item={item} age={daysOpen(item, today)}
                          onOpen={() => setSheet({ kind: 'detail', id: item.id })}
                          onDone={() => markDone(item)} onDelete={() => remove(item)}
                          onHide={() => setSheet({ kind: 'hide', id: item.id })}
                          onDrag={on => { setDrag(on ? item.id : null); if (!on) setOver(null) }} />
                      ))}
                      <Composer name={person.name} focus={focus === person.id} onFocused={() => setFocus(null)} onTyping={() => keepBox(person.id)}
                        onAdd={(title, details) => add(person.id, title, details)} />
                    </div>
                  </section>
                ))}
              </div>
            ))}
          </div>
        </>
      )}

      {tab !== 'open' && (
        <div>
          {(tab === 'hidden' ? hidden : done).map(item => (
            <div key={item.id} className={styles.row}>
              <span className={styles.avatar}>{initials(nameOf(item.person_id))}</span>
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
      {sheet?.kind === 'person' && (
        <Sheet label="Who is it with?" onClose={() => setSheet(null)}>
          <h2>Who is it with?</h2>
          <PersonSearch people={people} team={team} onPick={row => void startBox(row)} />
        </Sheet>
      )}
      {sheet?.kind === 'move' && selected && (
        <Sheet label="Move" onClose={() => setSheet(null)}>
          <h2>Move to</h2>
          <PersonSearch people={people} team={team} exclude={selected.person_id} onPick={row => void move(selected, row)} />
        </Sheet>
      )}
      {sheet?.kind === 'detail' && selected && (
        <Sheet key={selected.id} label={selected.title} onClose={() => setSheet(null)}>
          <DetailForm title={selected.title} details={selected.details ?? ''} onSave={async (title, details, note) => {
            const ok = await run(async () => {
              if (title !== selected.title || details !== (selected.details ?? '')) await updateFollowUp(selected.id, { title, details: details || null })
              if (note) await addFollowUpNote(selected.id, note)
            })
            if (ok) setSheet(null)
          }} />
          <div className={styles.meta}>
            <span>{nameOf(selected.person_id)}</span>{taskChip(selected)}
            {selected.task_id && <AppLink href={`/tasks/${selected.task_id}?returnTo=%2Ftasks%2Ffollow-ups`}>Open task</AppLink>}
          </div>
          <div className={styles.chips}>
            {!selected.done_at && <button type="button" className={styles.pill} onClick={() => markDone(selected)}>Done</button>}
            <button type="button" className={styles.pill} onClick={() => setSheet({ kind: 'hide', id: selected.id })}>Hide</button>
            <button type="button" className={styles.pill} onClick={() => setSheet({ kind: 'move', id: selected.id })}>Move</button>
            <button type="button" className={styles.pill} onClick={() => remove(selected)}>Delete</button>
            <button type="button" className={styles.pill} onClick={() => setSheet(null)}>Close</button>
          </div>
          <h3 className={styles.label}>Earlier</h3>
          <div className={styles.log}>
            {notes.filter(n => n.item_id === selected.id).map(n => <p key={n.id}><b>{shortDate(n.created_at)}</b>{n.body}</p>)}
            {!noteOf(selected.id) && <p>No discussion yet.</p>}
          </div>
        </Sheet>
      )}

      {talk && (
        <TalkMode person={talk.person} queue={talk.queue} notes={notes} tint={personTint(talk.person)}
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

/** The line at the foot of every box. Enter adds and the cursor stays for the next point; details are optional. */
function Composer({ name, focus, onFocused, onTyping, onAdd }: {
  name: string; focus: boolean; onFocused: () => void; onTyping: () => void; onAdd: (title: string, details: string) => Promise<boolean>
}) {
  const [text, setText] = useState('')
  /** null: the details box is closed. */
  const [details, setDetails] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!focus) return
    input.current?.focus()
    input.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
    onFocused()
  }, [focus, onFocused])
  return (
    <form className={styles.compose} onSubmit={async e => {
      e.preventDefault()
      const title = text.trim()
      if (!title) return
      const more = details?.trim() ?? ''
      setText('')
      setDetails(null)
      input.current?.focus()
      // A failed save gives the words back, unless the next point is already being typed.
      if (await onAdd(title, more)) return
      setText(now => now || title)
      if (more) setDetails(now => now || more)
    }}>
      <div className={styles.composeLine}>
        <input ref={input} aria-label={`Add a point for ${name}`} placeholder="Add a point" maxLength={300}
          enterKeyHint="send" autoComplete="off" value={text} onChange={e => { setText(e.target.value); onTyping() }} />
        {details === null && <button type="submit" aria-label={`Add for ${name}`} disabled={!text.trim()}>↵</button>}
      </div>
      {details !== null
        ? <>
          <textarea className={styles.field} aria-label={`Details for ${name}`} placeholder="Details (optional)" maxLength={2000} autoFocus
            value={details} onChange={e => setDetails(e.target.value)} />
          <button type="submit" className={styles.solid} disabled={!text.trim()}>Add point</button>
        </>
        : text.trim() && <button type="button" className={styles.more} onClick={() => setDetails('')}>+ Add details</button>}
    </form>
  )
}

function Card({ item, age, onOpen, onDone, onDelete, onHide, onDrag }: {
  item: FollowUpItem; age: number
  onOpen: () => void; onDone: () => void; onDelete: () => void; onHide: () => void
  onDrag: (dragging: boolean) => void
}) {
  // Phone: swipe right = done, left = hide. Mouse: drag.
  const [mouse] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: fine)').matches)
  const [dx, setDx] = useState(0)
  const start = useRef<number | null>(null)
  const swiped = useRef(false)
  const saving = item.id.startsWith('tmp:')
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
      data-saving={saving || undefined}
      data-swipe={dx > 90 ? 'done' : dx < -90 ? 'hide' : undefined}
      style={dx ? { transform: `translateX(${dx}px)` } : undefined}
      draggable={mouse && !saving}
      onDragStart={e => { e.dataTransfer.setData('text/plain', item.id); onDrag(true) }}
      onDragEnd={() => onDrag(false)}
      onPointerDown={e => { swiped.current = false; if (e.pointerType === 'touch' && !saving) start.current = e.clientX }}
      onPointerMove={e => {
        if (start.current === null) return
        const next = e.clientX - start.current
        if (Math.abs(next) > 10) swiped.current = true
        setDx(next)
      }}
      onPointerUp={() => end(false)}
      onPointerCancel={() => end(true)}
    >
      <button type="button" className={styles.tick} disabled={saving} title="Done" aria-label={`Done: ${item.title}`} onClick={onDone}>
        <Check size={14} />
      </button>
      <button type="button" className={styles.open} disabled={saving} onClick={() => { if (!swiped.current) onOpen() }}>
        <strong>{item.title}</strong>
        {age > 0 && <span className={styles.age}>{age} {age === 1 ? 'day' : 'days'}</span>}
      </button>
      {!saving && (
        <div className={styles.hover}>
          <button type="button" title="Hide" aria-label={`Hide: ${item.title}`} onClick={onHide}><Clock3 size={16} /></button>
          <button type="button" title="Delete" aria-label={`Delete: ${item.title}`} data-delete onClick={onDelete}><Trash2 size={16} /></button>
        </div>
      )}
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

/** The wording, the details and today's note, saved together. */
function DetailForm({ title, details, onSave }: {
  title: string; details: string; onSave: (title: string, details: string, note: string) => Promise<void>
}) {
  const [text, setText] = useState(title)
  const [more, setMore] = useState(details)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <form onSubmit={async e => {
      e.preventDefault()
      if (!text.trim() || busy) return
      setBusy(true)
      await onSave(text.trim(), more.trim(), note.trim())
      setBusy(false)
    }}>
      <label className={styles.label} htmlFor="fu-point">Point</label>
      <textarea id="fu-point" className={styles.field} maxLength={300} value={text} onChange={e => setText(e.target.value)} />
      <label className={styles.label} htmlFor="fu-details">Details</label>
      <textarea id="fu-details" className={styles.field} maxLength={2000} value={more} onChange={e => setMore(e.target.value)} placeholder="Anything to remember about this point" />
      <label className={styles.label} htmlFor="note">What was discussed?</label>
      <textarea id="note" className={styles.field} maxLength={2000} value={note} onChange={e => setNote(e.target.value)} />
      <button type="submit" className={styles.solid}
        disabled={busy || !text.trim() || (text.trim() === title && more.trim() === details && !note.trim())}>Save</button>
    </form>
  )
}
