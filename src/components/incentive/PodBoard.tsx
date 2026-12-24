'use client'

// The Sales pods board: drag people between pods, start a new one, leave somebody out, then save it all together.
// Every drag has a button that does the same (the ⋯ menu), for phones and the keyboard. What a move means is in
// lib/incentive/podBoard.ts; the database saves everything or nothing.

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { GripVertical, MoreHorizontal, Plus } from 'lucide-react'
import { monthLabel, shiftMonth } from '@/lib/incentive/format'
import {
  accessEffect, boardChanges, boardProblem, boardSave, movePerson, newPod, placeLabel, placeOf, startDraft,
  type BoardDraft, type BoardPerson, type DraftPod, type PodBoard as Board, type Spot,
} from '@/lib/incentive/podBoard'
import { fetchBoard, incentiveBoardKey, saveBoardRequest } from './incentiveClient'
import s from './podBoard.module.css'

const TONES = ['#335A86', '#276247', '#7A4E8C', '#8A6A12', '#2F7C86']
const FACES = ['#335A86', '#7A4E8C', '#B9472E', '#276247', '#8A6A12', '#2F7C86', '#5B6470']
const toneOf = (pod: DraftPod) => TONES[pod.tone % TONES.length]
const orders = (n: number) => `${n}\u00a0open\u00a0${n === 1 ? 'order' : 'orders'}`
const spotKey = (spot: Spot) => ('pod' in spot ? `${spot.kind}:${spot.pod}` : spot.kind)
const readSpot = (key: string): Spot => {
  const at = key.indexOf(':')
  return at < 0 ? { kind: key as 'new' | 'free' | 'off' } : { kind: key.slice(0, at) as 'senior' | 'junior', pod: key.slice(at + 1) }
}

type Edit = { board: Board; draft: BoardDraft; past: BoardDraft[] }
type Drag = { id: string; x: number; y: number; dx: number; dy: number; width: number; over: string | null }

export function PodBoard() {
  const queryClient = useQueryClient()
  // '' is this month, as the database says it.
  const [month, setMonth] = useState('')
  const q = useQuery({ queryKey: incentiveBoardKey(month), queryFn: () => fetchBoard(month), staleTime: 15_000, retry: false })
  // The edit keeps the board it began from: a refresh underneath can neither wipe it nor slip into what is saved.
  const [edit, setEdit] = useState<Edit | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [menu, setMenu] = useState<string | null>(null)
  const [review, setReview] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const root = useRef<HTMLElement>(null)
  const stopDrag = useRef<(() => void) | null>(null)

  const board = edit?.board ?? q.data
  const draft = edit?.draft ?? (board && startDraft(board))
  const changes = board && draft ? boardChanges(board, draft) : []
  const dirty = changes.length > 0

  useGlide(root, draft)
  useEffect(() => () => stopDrag.current?.(), [])
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  useEffect(() => {
    if (!menu) return
    const away = (e: PointerEvent) => { if (!(e.target as Element).closest?.('[data-podmenu]')) setMenu(null) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [menu])

  if (!board || !draft) {
    return (
      <section className={s.board} aria-label="Sales pods" aria-busy={q.isLoading}>
        {q.isError
          ? <div className={s.state} role="alert">{q.error.message} <button className={s.btn} type="button" onClick={() => q.refetch()}>Try again</button></div>
          : <div className={s.state}>Loading the pods…</div>}
      </section>
    )
  }

  const change = (next: BoardDraft) => {
    if (next === draft) return
    setError(null); setNotice(null)
    setEdit({ board, draft: next, past: [...(edit?.past ?? []), draft] })
  }
  const discard = () => { setEdit(null); setError(null); void q.refetch() }
  const move = (id: string, to: Spot) => { setMenu(null); change(movePerson(draft, id, to)) }

  const person = (id: string): BoardPerson =>
    board.people.find(p => p.id === id) ?? { id, name: null, openOrders: 0, eligible: false, off: false, podRole: null }
  const nameOf = (id: string) => person(id).name ?? 'Somebody'
  const face = (id: string) => (
    <span className={s.face} style={{ background: FACES[Math.max(0, board.people.findIndex(p => p.id === id)) % FACES.length] }} aria-hidden="true">{nameOf(id).slice(0, 2)}</span>
  )
  const moved = new Set(changes.flatMap(c => (c.kind === 'person' ? [c.id] : [])))
  const free = board.people.filter(p => placeOf(draft, p.id).kind === 'free').map(p => p.id)
  const problem = boardProblem(board, draft)
  const offOrders = draft.off.reduce((n, id) => n + person(id).openOrders, 0)

  function startDrag(e: ReactPointerEvent<HTMLElement>, id: string) {
    const target = e.target as Element
    // A finger scrolls the page unless it starts on the grip.
    if (busy || e.button !== 0 || target.closest('button') || (e.pointerType !== 'mouse' && !target.closest('[data-grip]'))) return
    e.preventDefault()
    const box = e.currentTarget.getBoundingClientRect()
    const from = { x: e.clientX, y: e.clientY }
    let live: Drag | null = null
    const onMove = (ev: PointerEvent) => {
      if (!live && Math.hypot(ev.clientX - from.x, ev.clientY - from.y) < 5) return
      setMenu(null)
      if (ev.clientY < 70) window.scrollBy(0, -12)
      if (ev.clientY > window.innerHeight - 90) window.scrollBy(0, 12)
      const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('[data-drop]')?.dataset.drop ?? null
      live = { id, x: ev.clientX, y: ev.clientY, dx: from.x - box.left, dy: from.y - box.top, width: box.width, over }
      setDrag(live)
    }
    const stop = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', stop)
      window.removeEventListener('keydown', onKey)
      stopDrag.current = null
      setDrag(null)
    }
    const onUp = () => {
      const over = live?.over
      stop()
      if (over) move(id, readSpot(over))
    }
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') stop() }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', stop)
    window.addEventListener('keydown', onKey)
    stopDrag.current = stop
  }

  async function save() {
    if (!board || !draft) return
    setBusy(true); setError(null)
    try {
      await saveBoardRequest(boardSave(board, draft))
      // The board first, so the old arrangement never flashes back; the Orders screens read the pods too.
      await queryClient.refetchQueries({ queryKey: incentiveBoardKey(month) })
      setEdit(null)
      setNotice(`Saved. The pods below apply from ${monthLabel(board.month)}.`)
      void queryClient.invalidateQueries({ queryKey: ['incentive'] })
      void queryClient.invalidateQueries({ queryKey: ['orders'] })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That could not be saved. Please try again.')
    } finally {
      setBusy(false); setReview(false)
    }
  }

  const menuButton = (key: string, label: string, items: ReactNode) => (
    <span className={s.menuWrap} data-podmenu={menu === key ? '' : undefined}
      onKeyDown={e => {
        if (e.key === 'Escape' && menu === key) { setMenu(null); e.currentTarget.querySelector('button')?.focus() }
      }}>
      <button className={s.icon} type="button" aria-label={label} aria-expanded={menu === key} onClick={() => setMenu(menu === key ? null : key)}><MoreHorizontal size={18} /></button>
      {menu === key && <span className={s.menu}>{items}</span>}
    </span>
  )

  const card = (id: string) => {
    const at = placeOf(draft, id)
    const go = (to: Spot, label: string, colour: string) => (
      <button key={spotKey(to)} type="button" onClick={() => move(id, to)}><i style={{ background: colour }} />{label}</button>
    )
    return (
      <div key={id} data-card={id} className={`${s.card} ${drag?.id === id ? s.gone : ''}`} onPointerDown={e => startDrag(e, id)}>
        <span className={s.grip} data-grip aria-hidden="true"><GripVertical size={16} /></span>
        {face(id)}
        <span className={s.who}><b>{nameOf(id)}</b><span>{person(id).eligible ? orders(person(id).openOrders) : 'No longer in the sales team'}{moved.has(id) && <i className={s.tag}>Moved</i>}</span></span>
        {menuButton(id, `Move ${nameOf(id)}`, <>
          <em>Move {nameOf(id)} to</em>
          {draft.pods.flatMap(p => (['junior', 'senior'] as const)
            .filter(kind => !('pod' in at && at.pod.key === p.key && at.kind === kind))
            .map(kind => go({ kind, pod: p.key }, `${p.name}, as ${kind}`, toneOf(p))))}
          {go({ kind: 'new' }, 'A new pod, as senior', '#B9472E')}
          {at.kind !== 'free' && go({ kind: 'free' }, 'Not in a pod', '#CFC8BF')}
          {at.kind !== 'off' && go({ kind: 'off' }, 'Inactive', '#8F9392')}
        </>)}
      </div>
    )
  }
  const drop = (spot: Spot, className: string) => ({ 'data-drop': spotKey(spot), className: `${className} ${drag?.over === spotKey(spot) ? s.hot : ''}` })

  return (
    <section ref={root} className={`${s.board} ${drag ? s.dragging : ''}`} aria-label="Sales pods">
      <div className={s.head}>
        <div><h2>Sales pods</h2><p>Drag people between pods. Nothing changes until you save.</p></div>
        <div className={s.months} role="group" aria-label="Pods from">
          {[board.thisMonth, shiftMonth(board.thisMonth, 1)].map((m, i) => (
            <button key={m} type="button" aria-pressed={board.month === m} disabled={dirty && board.month !== m} title={dirty ? 'Save or discard your changes first' : undefined}
              onClick={() => { setNotice(null); setEdit(null); setMonth(i ? m : '') }}>{i ? `From ${monthLabel(m)}` : 'Now'}</button>
          ))}
        </div>
        <button className={`${s.btn} ${s.primary}`} type="button" disabled={busy} onClick={() => change(newPod(draft))}><Plus size={16} />New pod</button>
      </div>

      {notice && <div className={s.notice} role="status">{notice}</div>}
      {board.plannedLater && <div className={s.warn} role="note">Different pods are planned after {monthLabel(board.month)}. Saving here replaces that plan.</div>}

      <div className={s.columns}>
        <div className={s.pods}>
          {draft.pods.map(pod => {
            const all = [...(pod.senior ? [pod.senior] : []), ...pod.juniors]
            return (
              <article key={pod.key} className={s.pod} style={{ '--tone': toneOf(pod) } as CSSProperties} aria-label={pod.name}>
                <div className={s.podHead}>
                  <PodName key={pod.name} name={pod.name} onChange={name => change({ ...draft, pods: draft.pods.map(p => (p.key === pod.key ? { ...p, name } : p)) })} />
                  {menuButton(pod.key, `More for ${pod.name}`, (
                    <button type="button" className={s.danger} onClick={() => { setMenu(null); change({ ...draft, pods: draft.pods.filter(p => p.key !== pod.key) }) }}>{pod.id ? 'End this pod' : 'Remove this pod'}</button>
                  ))}
                </div>
                <div className={s.meta}>{all.length} {all.length === 1 ? 'person' : 'people'} · {orders(all.reduce((n, id) => n + person(id).openOrders, 0))}</div>
                <div {...drop({ kind: 'senior', pod: pod.key }, `${s.zone} ${s.senior}`)}>
                  <div className={s.label}>Senior</div>
                  {pod.senior ? card(pod.senior) : <div className={s.empty}>Drop the senior here</div>}
                </div>
                <div {...drop({ kind: 'junior', pod: pod.key }, `${s.zone} ${s.juniors}`)}>
                  <div className={s.label}>Juniors <span>{pod.juniors.length}</span></div>
                  {pod.juniors.map(card)}
                  {!pod.juniors.length && <div className={s.empty}>Drop juniors here</div>}
                </div>
              </article>
            )
          })}
          <button type="button" disabled={busy} {...drop({ kind: 'new' }, s.newPod)} onClick={() => change(newPod(draft))}>
            <i><Plus size={20} /></i><b>New pod</b><span>Click, or drop a senior here to start one</span>
          </button>
        </div>

        <aside className={s.side}>
          <div {...drop({ kind: 'free' }, s.tray)}>
            <h3>Not in a pod <span>{free.length}</span></h3>
            <p>Available. They see only their own orders.</p>
            {free.map(card)}
            {!free.length && <div className={s.empty}>Everyone has a place</div>}
          </div>
          <div {...drop({ kind: 'off' }, `${s.tray} ${s.off}`)}>
            <h3>Inactive <span>{draft.off.length}</span></h3>
            <p>Left out of pods. Their login still works.</p>
            {draft.off.map(card)}
            {!draft.off.length && <div className={s.empty}>Drop someone here to leave them out</div>}
            {offOrders > 0 && <div className={s.warn}>{orders(offOrders)} here {offOrders === 1 ? 'is' : 'are'} outside every pod. Give {offOrders === 1 ? 'it' : 'them'} to another salesperson.</div>}
          </div>
        </aside>
      </div>

      {error && <div className={s.error} role="alert">{error}</div>}
      {dirty && (
        <div className={s.dock}>
          <div><b>{changes.length} {changes.length === 1 ? 'change' : 'changes'} not saved</b> <span className={problem ? s.bad : undefined} role="status">{problem ?? 'Ready to save'}</span></div>
          <button className={s.btn} type="button" disabled={busy || !edit?.past.length}
            onClick={() => edit && setEdit({ ...edit, draft: edit.past[edit.past.length - 1], past: edit.past.slice(0, -1) })}>Undo</button>
          <button className={s.btn} type="button" disabled={busy} onClick={discard}>Discard</button>
          <button className={`${s.btn} ${s.primary}`} type="button" disabled={busy || !!problem} onClick={() => setReview(true)}>Review and save</button>
        </div>
      )}

      {drag && (
        <div className={`${s.card} ${s.ghost}`} style={{ left: drag.x - drag.dx, top: drag.y - drag.dy, width: drag.width }} aria-hidden="true">
          <span className={s.grip}><GripVertical size={16} /></span>{face(drag.id)}
          <span className={s.who}><b>{nameOf(drag.id)}</b><span>{orders(person(drag.id).openOrders)}</span></span>
        </div>
      )}

      {review && (
        <ReviewDialog onClose={() => { if (!busy) setReview(false) }}>
          <h2 id="pod-review">Save these changes?</h2>
          <p>They start in <b>{monthLabel(board.month)}</b>{board.month === board.thisMonth ? ', so order access changes as soon as you save' : ''}. Earlier months stay as they were.</p>
          <ul>
            {changes.map(c => c.kind === 'person' ? (
              <li key={c.id}>{face(c.id)}<div><b>{nameOf(c.id)}: {placeLabel(c.from)} → {placeLabel(c.to)}</b><p>{accessEffect(board, draft, c.id)}</p></div></li>
            ) : (
              <li key={c.key}><div><b>{c.kind === 'rename' ? `${c.was} is renamed ${c.name}` : c.kind === 'new' ? `New pod: ${c.name}` : `${c.name} ends`}</b></div></li>
            ))}
          </ul>
          <div className={s.actions}>
            <button className={s.btn} type="button" disabled={busy} onClick={() => setReview(false)}>Keep editing</button>
            <button className={`${s.btn} ${s.primary}`} type="button" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save changes'}</button>
          </div>
        </ReviewDialog>
      )}
    </section>
  )
}

function PodName({ name, onChange }: { name: string; onChange: (name: string) => void }) {
  const [value, setValue] = useState(name)
  return (
    <input className={s.name} value={value} maxLength={80} aria-label="Pod name" onChange={e => setValue(e.target.value)}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
      onBlur={() => { const next = value.trim(); if (!next) setValue(name); else if (next !== name) onChange(next) }} />
  )
}

/** The browser's own modal: it holds the focus and closes on Escape. */
function ReviewDialog({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return <dialog ref={ref} className={s.dialog} aria-labelledby="pod-review" onCancel={e => { e.preventDefault(); onClose() }}>{children}</dialog>
}

/** Cards slide from where they were to where they are after a move. */
function useGlide(root: React.RefObject<HTMLElement | null>, draft: BoardDraft | undefined) {
  const last = useRef(new Map<string, { x: number; y: number }>())
  const seen = useRef<{ draft?: BoardDraft; width?: number }>({})
  useLayoutEffect(() => {
    const now = new Map<string, { x: number; y: number }>()
    const box = root.current?.getBoundingClientRect()
    // Not after a resize: the old places belong to another layout.
    const glide = seen.current.draft !== draft && seen.current.width === box?.width && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    root.current?.querySelectorAll<HTMLElement>('[data-card]').forEach(el => {
      const r = el.getBoundingClientRect(), at = { x: r.left - box!.left, y: r.top - box!.top }, was = last.current.get(el.dataset.card!)
      now.set(el.dataset.card!, at)
      if (glide && was && (was.x !== at.x || was.y !== at.y)) {
        el.animate?.([{ transform: `translate(${was.x - at.x}px, ${was.y - at.y}px)` }, { transform: 'none' }], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' })
      }
    })
    last.current = now
    seen.current = { draft, width: box?.width }
  })
}
