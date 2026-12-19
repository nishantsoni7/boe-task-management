'use client'

// DISPATCH PLAN (owner, 16 Dec 2026; mockup version 4 approved). Which orders
// the factory packs this month and next, in order, from Operations' pending
// sheet. One month per page; Not planned beside it; each month's buffer at the
// foot of its list (and in the next month's plan). Rules: lib/orders/dispatchPlan/model.
//
// Who may plan, and who may see the shared plan, upload the sheet and print the
// factory sheet, is the database's answer (dispatch_plan_* functions:
// orders.plan_dispatch / orders.view_dispatch_plan). Nothing here decides it.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Download, FileSpreadsheet, MoreHorizontal, Plus, Upload, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { usePermissionContext } from '@/hooks/queries/usePermissionContext'
import { OrdersLayout } from '@/components/layout/OrdersLayout'
import { istDateOf, istToday } from '@/lib/istDate'
import { addSheet, findOrders, readPlan, readSales, readSheetFile, savePlan, type PlanRead } from '@/lib/orders/dispatchPlan/api'
import type { SheetRead } from '@/lib/orders/dispatchPlan/sheet'
import { workState } from '@/lib/orders/dispatchPlan/sheet'
import {
  absorb, addedLinesOf, buildCatalogue, CLOSE_REASONS, closeMonth, decideList, describe, draftOf, leftOf, logChanges, money, monthEnded, monthName,
  monthShort, monthTotals, move, normalise, piecesOf, readinessOf, readinessWords, removeAdded, reorder, scopeOf, setPieces, sharedView, shareMonth, sheetPreview, suggest, sumsOf, sync,
  trackOf, windowOf, type Catalogue, type CloseReason, type Lane, type PlanState, type Sales, type TrackRow,
} from '@/lib/orders/dispatchPlan/model'
import { FairView } from './FairView'
import { FindDialog } from './FindDialog'
import s from './dispatchPlan.module.css'

type Menu = { x: number; y: number; items: { t: string; go: () => void }[] }
type Dialog =
  | { kind: 'upload' }
  | { kind: 'target' }
  | { kind: 'suggest'; picks: Record<string, boolean> }
  | { kind: 'promise'; id: string; codes: Record<string, boolean>; by: string; who: string; note: string }
  | { kind: 'aside'; id: string; reason: string }
  | { kind: 'share' }
  | { kind: 'changes' }
  | { kind: 'paper' }
  | { kind: 'close' }
  | { kind: 'find' }
  | null

const SOURCE = { confirmed: 'Confirmed Orders', clickup: 'Old Orders ClickUp' } as const

const when = (iso: string | null | undefined) => iso
  ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
  : ''
const many = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
const dayOf = (iso: string) => { const [, m, d] = iso.split('-').map(Number); return `${d} ${monthShort(`2000-${String(m).padStart(2, '0')}`)}` }
const weekdayOf = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'long', timeZone: 'UTC' })
const esc = (t: string) => t.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))
const rupees = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`
// One steady colour per salesperson, for the small initials beside the name.
const TONES = ['#335A86', '#7A4E8C', '#276247', '#B9472E', '#8A6A12', '#2F7C86', '#5B6470', '#9E3B25']
const toneOf = (name: string) => TONES[[...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % TONES.length]
const READY_COLOUR = { ready: '#276247', notAligned: '#805B0D', plain: '#686D6C' } as const
const WORK_COLOUR = { ready: '#276247', making: '#686D6C', not_aligned: '#805B0D', none: '#686D6C' } as const
type Tag = { t: string; c: 'r' | 'a' | 'b' | 'g' }
const TAG_CLASS = { r: s.tagR, a: s.tagA, b: s.tagB, g: s.tagG }

export default function DispatchPlanPage() {
  const router = useRouter()
  const supabase = useMemo(() => createClient(), [])
  const { profile } = usePermissionContext()
  const me = profile?.full_name?.split(' ')[0] || 'Someone'

  const [plan, setPlan] = useState<PlanRead | null>(null)
  const [doc, setDoc] = useState<PlanState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cm, setCm] = useState<0 | 1>(0)
  const [track, setTrack] = useState(false)
  const [fair, setFair] = useState(false)
  const [sales, setSales] = useState<Record<string, Sales | string>>({})
  const [closing, setClosing] = useState(false)
  const [mob, setMob] = useState<'m' | 'l'>('m')
  const [q, setQ] = useState('')
  const [showAside, setShowAside] = useState(false)
  const [onlyUrgent, setOnlyUrgent] = useState(false)
  // The row whose pending items are open under it: lane + order.
  const [openRow, setOpenRow] = useState<string | null>(null)
  const [menu, setMenu] = useState<Menu | null>(null)
  const [dlg, setDlg] = useState<Dialog>(null)
  const [drawer, setDrawer] = useState<string | null>(null)
  const [toast, setToast] = useState<{ t: string; before?: PlanState } | null>(null)
  const [flash, setFlash] = useState('')
  const [drag, setDrag] = useState('')
  const [over, setOver] = useState('')
  const [sheetOld, setSheetOld] = useState(false)
  const [excelBusy, setExcelBusy] = useState(false)

  const version = useRef(0)
  const gen = useRef(0)
  const queue = useRef<Promise<void>>(Promise.resolve())
  const docRef = useRef<PlanState | null>(null)
  const moved = useRef(false)
  useEffect(() => { docRef.current = doc }, [doc])

  const apply = useCallback((r: Awaited<ReturnType<typeof readPlan>>) => {
    if (!r.ok) { setError(r.error); return }
    setError(null)
    const st = normalise(r.plan.state, istToday())
    // The month starts when first planned; pieces packed from then on count as done in it.
    if (!st.openedAt) st.openedAt = `${st.open}-01T00:00:00+05:30`
    // A newer sheet may have fewer pieces left than were planned, or now list an order added by search:
    // fit the plan to it (saved with the next change).
    if (r.plan.canPlan) {
      const c = buildCatalogue(r.plan.sheet?.data ?? null, r.plan.gone, r.plan.startPacked, st.added)
      absorb(st, c, windowOf(st), new Date().toISOString())
      sync(st, c, windowOf(st))
    }
    version.current = r.plan.version
    gen.current++
    setPlan(r.plan)
    setDoc(st)
    setSheetOld(!!r.plan.sheet && Date.now() - new Date(r.plan.sheet.uploadedAt).getTime() > 7 * 864e5)
  }, [])
  const load = useCallback(async () => apply(await readPlan(supabase)), [apply, supabase])

  useEffect(() => {
    let live = true
    void readPlan(supabase).then(r => { if (live) apply(r) })
    return () => { live = false }
  }, [apply, supabase])

  const canPlan = !!plan?.canPlan
  const ms = useMemo(() => (doc ? windowOf(doc) : []), [doc])
  const added = doc?.added
  const cat = useMemo(() => plan ? buildCatalogue(plan.sheet?.data ?? null, plan.gone, plan.startPacked, added) : new Map() as Catalogue, [plan, added])
  const search = useCallback((q: string) => findOrders(supabase, q), [supabase])
  const sheetValue = useMemo(() => plan?.sheet ? plan.sheet.data.lines.reduce((t, l) => t + l.toPack * l.rate, 0) : 0, [plan])

  // Fair share: sales of the two months before each planned month (planners only; read again when the months move on).
  const [m0, m1] = ms
  useEffect(() => {
    if (!canPlan || !m0) return
    let live = true
    for (const m of [m0, m1]) void readSales(supabase, m).then(r => { if (live) setSales(x => ({ ...x, [m]: r.ok ? r.sales : r.error })) })
    return () => { live = false }
  }, [canPlan, m0, m1, supabase])

  // Every change is saved at once, one save after another; a refused save reloads the plan.
  const persist = (next: PlanState, shared: { changed: boolean; notice: string | null } = { changed: false, notice: null }) => {
    const g = gen.current
    queue.current = queue.current.then(async () => {
      if (g !== gen.current) return
      const r = await savePlan(supabase, version.current, next, shared)
      if (r.ok) { version.current = r.version; return }
      gen.current++
      setToast({ t: r.error })
      if (r.stale) await load()
    })
  }

  const act = (fn: (d: PlanState) => string | null, flashId = '') => {
    const cur = docRef.current
    if (!cur || !canPlan) return
    const d = draftOf(cur)
    const text = fn(d)
    if (text === null) return
    logChanges(cur, d, ms, text, new Date().toISOString(), me)
    docRef.current = d
    setDoc(d)
    setFlash(flashId)
    setMenu(null)
    setToast({ t: text, before: cur })
    persist(d)
  }

  const undo = () => {
    if (!toast?.before) return
    const b = toast.before
    docRef.current = b
    setDoc(b)
    setToast(null)
    persist(b)
  }

  const go = (id: string, src: Lane, dst: Lane, codes?: string[]) =>
    act(d => { move(d, cat, ms, id, src, dst, codes); return describe(d, ms, id, dst) }, id)
  // The expected dispatch date of an order in the month shown; not a change to share (Operations sees it at once).
  const setDate = (id: string, v: string) => act(d => {
    const m = d.months[ms[cm]], dates = { ...m.dates }
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) dates[id] = v; else delete dates[id]
    m.dates = dates
    return dates[id] ? `${id}: dispatch by ${dayOf(v)}` : `${id}: dispatch date cleared`
  }, id)
  const removeItem = (id: string) => ({ t: 'Remove from plan', go: () => act(d => { removeAdded(d, id); return `${id} removed from the plan` }) })

  const share = (i: 0 | 1) => {
    const cur = docRef.current
    if (!cur) return
    const d = draftOf(cur), was = !!d.months[ms[i]].sharedAt
    shareMonth(d, ms, i, new Date().toISOString(), me)
    docRef.current = d
    setDoc(d)
    setDlg(null)
    setToast({ t: `${monthName(ms[i])} ${was ? 'changes' : 'plan'} shared with Operations` })
    persist(d, { changed: true, notice: `${monthName(ms[i])} dispatch plan ${was ? 'changed' : 'shared'} by ${me}` })
  }

  // Closing a month opens the next one now; the plan is read again so packing counts from here.
  const close = async (carry: Record<string, CloseReason>) => {
    const cur = docRef.current
    if (!cur || !canPlan) return
    const d = draftOf(cur), m0 = ms[0]
    closeMonth(d, cat, ms, carry, new Date().toISOString(), me)
    setDlg(null)
    setClosing(true)
    docRef.current = d
    persist(d)
    await queue.current
    await load()
    setClosing(false)
    setCm(0)
    setTrack(false)
    setToast({ t: `${monthName(m0)} closed. ${monthName(ms[1])} is open.` })
  }

  // ── Drag: a copy of the row follows the pointer; drop on a list, a row, a month tab or Not planned ──
  const startDrag = (id: string, src: Lane, codes: string[] | undefined, ev: React.PointerEvent, touch = false) => {
    if (!canPlan || ev.button) return
    if (!touch && (ev.pointerType !== 'mouse' || (ev.target as HTMLElement).closest('[data-up]'))) return
    const cardEl = (ev.currentTarget as HTMLElement).closest('[data-card]') as HTMLElement | null
    if (!cardEl) return
    const box = cardEl.getBoundingClientRect(), x0 = ev.clientX, y0 = ev.clientY
    let ghost: HTMLElement | null = null, lastOver = ''
    moved.current = false
    const at = (e: PointerEvent) => {
      const el = document.elementFromPoint(e.clientX, e.clientY)
      const z = el?.closest('[data-lane]'), c = el?.closest('[data-drop]')
      return z ? { el: z as HTMLElement, lane: z.getAttribute('data-lane') as Lane, id: c?.getAttribute('data-drop') ?? '' } : null
    }
    const onMove = (e: PointerEvent) => {
      if (!ghost) {
        if (Math.hypot(e.clientX - x0, e.clientY - y0) < 6) return
        moved.current = true
        ghost = cardEl.cloneNode(true) as HTMLElement
        ghost.classList.add(s.ghost)
        ghost.style.width = `${Math.min(box.width, 380)}px`
        document.body.appendChild(ghost)
        setDrag(src + id)
      }
      ghost.style.left = `${e.clientX - Math.min(x0 - box.left, 200)}px`
      ghost.style.top = `${e.clientY - (y0 - box.top)}px`
      const t = at(e)
      if (t) {
        const l = (t.el.querySelector('[data-scroll]') as HTMLElement | null) ?? t.el, r = l.getBoundingClientRect()
        if (e.clientY > r.bottom - 30) l.scrollBy(0, 12); else if (e.clientY < r.top + 30) l.scrollBy(0, -12)
      }
      const o = t ? `${t.lane}:${t.lane === 'w' ? '' : t.id}` : ''
      if (o !== lastOver) { lastOver = o; setOver(o) }
    }
    const end = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', end)
      if (ghost) { ghost.remove(); setDrag(''); setOver('') }
      setTimeout(() => { moved.current = false }, 0)
    }
    const onUp = (e: PointerEvent) => {
      const t = ghost ? at(e) : null
      end()
      if (!t || (t.lane === src && (src === 'w' || t.id === id))) return
      act(d => {
        if (t.lane === 'w') { move(d, cat, ms, id, src, 'w'); return describe(d, ms, id, 'w') }
        if (src !== t.lane) move(d, cat, ms, id, src, t.lane, codes)
        const P = d.months[ms[Number(t.lane[0])]], key = t.lane[1] === 'p' ? 'pr' : 'bu'
        if (t.id && t.id !== id && P[key].includes(id)) {
          const list = P[key], below = src === t.lane && list.indexOf(id) < list.indexOf(t.id)
          const after = list[list.indexOf(t.id) + 1] ?? null
          reorder(d, ms, t.lane as Exclude<Lane, 'w'>, id, below ? after : t.id)
        }
        return describe(d, ms, id, t.lane)
      }, id)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', end)
  }

  const openMenu = (ev: React.MouseEvent, items: Menu['items']) => {
    ev.stopPropagation()
    const r = (ev.currentTarget as HTMLElement).getBoundingClientRect(), h = items.length * 36 + 12
    setMenu({ x: Math.max(8, r.right - 240), y: r.bottom + h > window.innerHeight ? Math.max(8, r.top - h) : r.bottom + 2, items })
  }
  useEffect(() => {
    if (!menu && !dlg && !drawer) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setMenu(null); setDlg(null); setDrawer(null) } }
    const onClick = () => setMenu(null)
    document.addEventListener('keydown', onKey)
    document.addEventListener('click', onClick)
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('click', onClick) }
  }, [menu, dlg, drawer])

  const handleSignOut = async () => { await supabase.auth.signOut(); router.replace('/login') }
  const frame = (body: React.ReactNode) => (
    <OrdersLayout profile={profile} title="Dispatch plan" onSignOut={handleSignOut} onRefresh={load}>
      <div className={s.screen}>{body}</div>
    </OrdersLayout>
  )

  if (error && !doc) return frame(<div className={`${s.notice} ${s.bad}`}>{error}</div>)
  if (!plan || !doc) return frame(<div className={s.mut}>Loading the plan…</div>)

  // A viewer sees each month as it was last shared.
  const view: PlanState = canPlan ? doc : { ...doc, months: Object.fromEntries(Object.entries(doc.months).map(([k, m]) => [k, sharedView(m)])) }
  const mk = ms[cm], P = view.months[mk]
  const ql = q.trim().toLowerCase()
  const orderOf = (id: string) => cat.get(id)
  const hit = (id: string) => {
    if (!ql) return true
    const o = orderOf(id)
    return !!o && `${id} ${o.client} ${o.agent} ${o.lines.map(l => l.item).join(' ')}`.toLowerCase().includes(ql)
  }
  const dec = canPlan ? decideList(view, cat, ms) : []
  const decIds = new Set(dec.map(x => x.id))
  const all = [...cat.values()]
  const restOf = (id: string) => sumsOf(view, ms, orderOf(id)!, cm).rest
  const wait = all.filter(o => !o.gone && !decIds.has(o.no) && !view.later[o.no] && restOf(o.no) > 0).sort((a, b) => restOf(b.no) - restOf(a.no))
  const aside = all.filter(o => view.later[o.no] && restOf(o.no) > 0)
  const waitShown = wait.filter(o => hit(o.no) && (!onlyUrgent || o.urgent))
  const totals = monthTotals(view, cat, ms, cm)
  const room = P.target - totals.planned

  // ── A row of a month's list or buffer: order, client and salesperson, readiness from the sheet, value ──
  const row = (id: string, w: 'p' | 'b') => {
    const o = orderOf(id)
    if (!o) return null
    const lane = `${cm}${w}` as Lane, c = sumsOf(view, ms, o, cm), v = w === 'p' ? c.p : c.b
    const L = o.lines.filter(l => piecesOf(view, ms, id, l)[w][cm] > 0)
    const sc = scopeOf(view, ms, o, cm, w)
    const pr = view.promises[id], from = w === 'p' ? P.from[id] : undefined
    // Small coloured words after the salesperson; urgency is the red box on the number.
    const notes: { t: string; c: string }[] = []
    if (from) notes.push({ t: `from ${from}`, c: '#805B0D' })
    if (pr && L.some(l => pr.codes.includes(l.code))) notes.push({ t: `promised by ${dayOf(pr.by)}`, c: '#335A86' })
    if (w === 'p' && cm === 1 && sumsOf(view, ms, o, 0).b > 0) notes.push({ t: `also in ${monthShort(ms[0])} buffer`, c: '#335A86' })
    if (o.added) notes.push({ t: 'not on the sheet', c: '#805B0D' })
    const rd = readinessOf(view, ms, o, cm, w), making = rd.items - rd.ready - rd.notAligned
    const words = readinessWords(rd, !!o.added)
    const say = { t: words.t, c: READY_COLOUR[words.tone] }
    const date = P.dates?.[id] ?? ''
    const left = v - (w === 'p' ? c.done : 0)
    const nx = (cm === 0 ? 1 : 0) as 0 | 1
    const key = w === 'p' ? 'pr' : 'bu'
    const items = { t: 'Choose items', go: () => { setMenu(null); setDrawer(id) } }
    const prom = { t: 'Note a promise', go: () => newPromise(id) }
    const shift = (to: (i: number, n: number) => number) => () => act(d => {
      const a = d.months[mk][key], i = a.indexOf(id)
      a.splice(i, 1); a.splice(to(i, a.length), 0, id)
      return describe(d, ms, id, lane)
    }, id)
    const menuItems = () => w === 'b'
      ? [
          { t: `Do it in ${monthName(mk)}`, go: () => go(id, lane, `${cm}p` as Lane) },
          { t: `Out of buffer, keep in ${monthName(ms[cm + 1])}`, go: () => act(d => {
            const a = d.months[mk].alloc[id]; if (a) d.months[mk].alloc[id] = { p: { ...a.p }, b: {} }
            sync(d, cat, ms)
            return `${id} is only in ${monthName(ms[cm + 1])} now`
          }, id) },
          items, prom,
        ]
      : [
          { t: `${c.done > 0 ? 'Move what is left to ' : 'Move to '}${monthName(ms[nx])}`, go: () => go(id, lane, `${nx}p` as Lane) },
          { t: `Move to ${monthName(mk)} buffer`, go: () => go(id, lane, `${cm}b` as Lane) },
          { t: 'Move to top', go: shift(() => 0) },
          { t: 'Move up', go: shift(i => Math.max(0, i - 1)) },
          { t: 'Move down', go: shift(i => i + 1) },
          items, prom,
          { t: 'Take out of plan', go: () => go(id, lane, 'w') },
          ...(o.added ? [removeItem(id)] : []),
        ]
    const isOpen = openRow === lane + id
    const cls = [s.pr, isOpen ? s.sel : '', drag === lane + id ? s.gone : flash === id ? s.fresh : '', over === `${lane}:${id}` && drag !== lane + id ? s.into : ''].join(' ')
    return (
      <div key={lane + id}>
        <div className={cls} data-card data-drop={id} onPointerDown={e => startDrag(id, lane, undefined, e)}>
          <span className={s.rk} title={canPlan ? 'Drag to move' : undefined} onPointerDown={e => { e.stopPropagation(); startDrag(id, lane, undefined, e, true) }}>
            {w === 'p' ? view.months[mk].pr.indexOf(id) + 1 : '–'}
          </span>
          <OrderNo id={id} urgent={o.urgent} />
          <div className={s.tx}>
            <button type="button" className={s.open} aria-expanded={isOpen} onClick={() => { if (!moved.current) setOpenRow(isOpen ? null : lane + id) }}>{o.client || id}</button>
            <div className={s.cs}>
              {o.agent && <><span className={s.av} style={{ background: toneOf(o.agent) }} aria-hidden="true" /><span>{o.agent}</span></>}
              {notes.map(g => <span key={g.t} className={s.note} style={{ color: g.c }}>· {g.t}</span>)}
            </div>
          </div>
          <div className={s.dcell}>
            {canPlan ? (
              <label className={`${s.dpick} ${s.up} ${date ? '' : s.dnone}`} data-up title={date ? 'Change the expected dispatch date' : 'Set the expected dispatch date'}>
                {date ? <><b>{dayOf(date)}</b><small>{weekdayOf(date)}</small></> : '+ Set date'}
                <input type="date" value={date} aria-label={`Expected dispatch of ${id}`}
                  onClick={e => { try { e.currentTarget.showPicker() } catch { /* the browser opens its own */ } }}
                  onChange={e => setDate(id, e.target.value)} />
              </label>
            ) : date ? <span className={s.dpick}><b>{dayOf(date)}</b><small>{weekdayOf(date)}</small></span> : <span className={s.mut}>–</span>}
          </div>
          <div className={s.scope}>
            <b style={{ color: sc.whole ? '#276247' : '#805B0D' }}>{sc.whole ? 'Full' : 'Partial'}</b>
            <small>{sc.whole ? many(sc.of, 'item') : `${money(sc.value)} of ${money(sc.total)}`}</small>
          </div>
          <div className={s.rcell}>
            {rd.items > 0 && !o.added && (
              <span className={s.rbar} aria-hidden="true">
                <span style={{ flexGrow: rd.ready, background: '#276247' }} />
                <span style={{ flexGrow: making, background: '#9A9E9C' }} />
                <span style={{ flexGrow: rd.notAligned, background: '#D9A934' }} />
              </span>
            )}
            <span className={s.rtx} style={{ color: say.c }}>{say.t}</span>
          </div>
          <span className={`${s.n} ${s.amt}`}>{w === 'p' && c.done > 0 && left < 1 ? <span style={{ color: '#276247' }}>Done</span> : money(v)}</span>
          {canPlan ? (
            <button type="button" className={`${s.ic} ${s.up}`} data-up aria-label={`Actions for ${id}`} onClick={e => openMenu(e, menuItems())}>
              <MoreHorizontal size={16} />
            </button>
          ) : <span />}
        </div>
        {isOpen && pendingItems(id, w)}
      </div>
    )
  }

  // ── Under an opened row: the order's pending items in this list, as the newest sheet gives them ──
  const pendingItems = (id: string, w: 'p' | 'b') => {
    const o = orderOf(id)!
    const L = o.lines.map(l => [l, piecesOf(view, ms, id, l)] as const).filter(([, x]) => x[w][cm] > 0)
    const pcs = L.reduce((t, [, x]) => t + x[w][cm], 0)
    return (
      <div className={s.items}>
        <div className={s.ih}>
          <b>Pending items of {id}</b>
          <span className={s.mut}>
            {o.added ? `added from ${SOURCE[o.added]}; packing not known` : `from the packing sheet of ${when(plan.sheet?.generatedAt ?? plan.sheet?.uploadedAt)}`} · {many(L.length, 'item')} · {many(pcs, 'piece')}
          </span>
          <span className={s.grow} />
          {canPlan && <button type="button" className={s.link} onClick={() => setDrawer(id)}>Change pieces</button>}
        </div>
        <div className={s.itBox}>
          <div className={`${s.it} ${s.itHead}`}><span>Code</span><span>Item</span><span className={s.n}>Pieces</span><span className={s.n}>Value</span><span>Wood / metal</span></div>
          {L.map(([l, x]) => {
            const n = x[w][cm], packed = w === 'p' && cm === 0 ? Math.min(n, x.k) : 0
            const wd = workState(l.wood), mt = workState(l.metal)
            return (
              <div key={l.code} className={s.it}>
                <span className={`${s.mut} ${s.el}`}>{l.code}</span>
                <span className={s.el} title={l.item}>{l.item}</span>
                <span className={s.n}>{n} of {l.t}</span>
                <span className={s.n}>{rupees(n * l.rate)}</span>
                <span className={s.st}>
                  {packed > 0 && <span style={{ color: '#276247' }}>{packed} packed</span>}
                  {wd.state !== 'none' && <span style={{ color: WORK_COLOUR[wd.state] }}>Wood {wd.say}</span>}
                  {mt.state !== 'none' && <span style={{ color: WORK_COLOUR[mt.state] }}>Metal {mt.say}</span>}
                  {wd.state === 'none' && mt.state === 'none' && !packed && <span className={s.mut}>{o.added ? 'not known' : 'nothing to make'}</span>}
                </span>
              </div>
            )
          })}
        </div>
      </div>
    )
  }

  // ── A card in Not planned: the order, client, salesperson and value only ──
  const card = (id: string, note: string, noteC: string, value: number, codes?: string[]) => {
    const o = orderOf(id)
    if (!o || !hit(id) || (onlyUrgent && !o.urgent)) return null
    const isAside = !!view.later[id]
    return (
      <div key={`w${id}`} className={`${s.c} ${drag === 'w' + id ? s.gone : ''}`} data-card onPointerDown={e => startDrag(id, 'w', codes, e)}>
        <OrderNo id={id} urgent={o.urgent} />
        <div className={s.tx}>
          <button type="button" className={s.open} onClick={() => { if (!moved.current) setDrawer(id) }}>{o.client || id}</button>
          <div className={`${s.sub} ${s.mut}`}><span>{o.agent}</span>{note && <span style={{ color: noteC }}>{note}</span>}</div>
        </div>
        <span className={`${s.n} ${s.amt} ${s.cv}`}>{money(value)}</span>
        <button type="button" className={`${s.ic} ${s.up} ${s.cmore}`} data-up aria-label={`More for ${id}`} onClick={e => openMenu(e, [
          { t: `Add to ${monthName(mk)} buffer`, go: () => go(id, 'w', `${cm}b` as Lane, codes) },
          { t: 'Note a promise', go: () => newPromise(id) },
          isAside
            ? { t: 'Bring back to Waiting', go: () => act(d => { delete d.later[id]; return `${id} is back in Waiting` }, id) }
            : { t: 'Set aside', go: () => { setMenu(null); setDlg({ kind: 'aside', id, reason: '' }) } },
          ...(o.added ? [removeItem(id)] : []),
        ])}>
          <MoreHorizontal size={16} />
        </button>
        <button type="button" className={`${s.plus} ${s.up}`} data-up onClick={() => go(id, 'w', `${cm}p` as Lane, codes)} aria-label={`Add ${id} to ${monthName(mk)}`}><Plus size={16} /></button>
      </div>
    )
  }

  const newPromise = (id: string) => {
    setMenu(null)
    const pr = view.promises[id]
    setDlg({ kind: 'promise', id, codes: Object.fromEntries((pr?.codes ?? []).map(c => [c, true])), by: pr?.by ?? `${ms[1]}-20`, who: pr?.who ?? orderOf(id)?.agent ?? '', note: pr?.note ?? '' })
  }

  const salesOf = (m: string) => { const x = sales[m]; return typeof x === 'object' ? x : null }
  const openSuggest = () => {
    setMenu(null)
    setDlg({ kind: 'suggest', picks: Object.fromEntries(suggest(view, cat, ms, cm, salesOf(mk)).map(id => [id, true])) })
  }

  const monthMenu = (e: React.MouseEvent) => openMenu(e, [
    ...(canPlan ? [{ t: 'Suggest orders', go: openSuggest }] : []),
    { t: 'Factory sheet', go: () => { setMenu(null); setDlg({ kind: 'paper' }) } },
    ...(canPlan ? [
      { t: 'Target and buffer', go: () => { setMenu(null); setDlg({ kind: 'target' }) } },
      { t: 'Changes since sharing', go: () => { setMenu(null); setDlg({ kind: 'changes' }) } },
    ] : []),
  ])

  const shareLabel = P.sharedAt ? 'Share changes' : 'Share plan'
  const canShare = P.sharedAt ? P.log.length > 0 : P.pr.length > 0
  const onShare = () => P.sharedAt ? setDlg({ kind: 'changes' }) : dec.length ? setDlg({ kind: 'share' }) : share(cm)
  const status: Tag | null = P.sharedAt
    ? (P.log.length ? { t: `${many(P.log.length, 'change')} not shared`, c: 'a' } : { t: `Shared ${when(P.sharedAt)}`, c: 'g' })
    : canPlan ? { t: 'Draft, not shared', c: 'a' } : null
  const zoneOver = (w: 'p' | 'b') => over.startsWith(`${cm}${w}:`) && !drag.startsWith(`${cm}${w}`) ? s.over : ''
  const prRows = P.pr.filter(hit)
  const buRows = P.bu.filter(hit)

  // The month band: what is ready to pack now, what is not aligned, and where the list passes the target.
  const ready = P.pr.reduce((a, id) => {
    const o = orderOf(id)
    if (!o) return a
    const r = readinessOf(view, ms, o, cm, 'p')
    return { value: a.value + r.readyValue, na: a.na + r.notAligned, done: a.done + sumsOf(view, ms, o, cm).done }
  }, { value: 0, na: 0, done: 0 })
  const scale = Math.max(totals.planned, P.target + P.buffer, 1) * 1.04
  const pc = (v: number) => `${Math.max(0, Math.min(100, (v / scale) * 100))}%`
  const isOver = totals.planned > P.target
  // Where the target is reached, in list order (not while searching): the order that crosses it, and the rupees before it.
  let cutAt = -1, beforeCut = 0
  if (isOver && !ql) {
    for (const [i, id] of P.pr.entries()) {
      const o = orderOf(id), v = o ? sumsOf(view, ms, o, cm).p : 0
      if (beforeCut + v > P.target) { cutAt = i; break }
      beforeCut += v
    }
  }
  const below = cutAt >= 0 ? P.pr.slice(cutAt + 1) : []
  const moveBelow = () => act(d => {
    below.forEach(id => move(d, cat, ms, id, `${cm}p` as Lane, cm === 0 ? '1p' : '1b'))
    return `${many(below.length, 'order')} moved to ${cm === 0 ? monthName(ms[1]) : `${monthName(mk)} buffer`}`
  })

  const noSheet = !plan.sheet
  const notShared = !canPlan && !P.sharedAt
  const ended = monthEnded(doc, istToday())
  const onMonth = !track && !fair && !noSheet && !notShared && !closing
  const sheetAt = when(plan.sheet?.generatedAt ?? plan.sheet?.uploadedAt)
  const downloadExcel = async () => {
    setExcelBusy(true)
    try {
      const { downloadPlanExcel } = await import('@/lib/orders/dispatchPlan/excel')
      await downloadPlanExcel({ s: view, cat, ms, i: cm, status: status?.t ?? 'Shared', sheet: plan.sheet ? `Packing sheet of ${sheetAt}` : 'No packing sheet', at: new Date() })
    } catch {
      setToast({ t: 'The Excel file could not be made. Try again.' })
    } finally {
      setExcelBusy(false)
    }
  }

  return frame(<>
    <div className={s.bar0}>
      <div className={s.seg} role="tablist" aria-label="Month">
        {[0, 1].map(i => (
          <button key={i} type="button" role="tab" aria-selected={!track && !fair && cm === i} data-lane={`${i}p`}
            className={!track && !fair && cm === i ? s.on : over.startsWith(`${i}p:`) && drag ? s.drop : ''}
            onClick={() => { setCm(i as 0 | 1); setTrack(false); setFair(false) }}>{monthName(ms[i])}</button>
        ))}
        {canPlan && <button type="button" role="tab" aria-selected={fair} className={fair ? s.on : ''} onClick={() => { setFair(true); setTrack(false) }}>Fair share</button>}
        <button type="button" role="tab" aria-selected={track} className={track ? s.on : ''} onClick={() => { setTrack(true); setFair(false) }}>Track</button>
      </div>
      {onMonth && status && <span className={`${s.tag} ${TAG_CLASS[status.c]} ${s.pill}`}>{status.t}</span>}
      <span className={s.grow} />
      {plan.sheet ? (
        <button type="button" className={s.sheetBtn} onClick={() => setDlg({ kind: 'upload' })}
          title={`Packing sheet of ${sheetAt}: ${many(plan.sheet.data.orders.length, 'order')}, ${money(sheetValue)} still to pack. Click to upload a newer one.`}
          aria-label={`Packing sheet of ${sheetAt}${sheetOld ? ', more than a week old' : ''}. Upload a newer one`}>
          <span className={s.dot} style={{ background: sheetOld ? '#A12438' : '#276247' }} aria-hidden="true" />
          <b style={sheetOld ? { color: '#A12438' } : undefined}>Sheet {dayOf(istDateOf(plan.sheet.generatedAt ?? plan.sheet.uploadedAt))}</b>
          <span className={s.wideOnly}>{sheetOld ? '· over a week old' : `· ${many(plan.sheet.data.orders.length, 'order')}`}</span>
          <Upload size={14} aria-hidden="true" />
        </button>
      ) : <button type="button" className={`${s.btn} ${s.sm}`} onClick={() => setDlg({ kind: 'upload' })}><Upload size={14} /> Upload sheet</button>}
      {onMonth && <>
        <span className={s.vr} aria-hidden="true" />
        {canPlan && <button type="button" className={`${s.btn} ${s.sm}`} onClick={openSuggest}>Suggest orders</button>}
        <button type="button" className={`${s.btn} ${s.sm}`} disabled={excelBusy} onClick={downloadExcel} aria-label={`Download ${monthName(mk)} as Excel`}>
          <Download size={14} aria-hidden="true" />{excelBusy ? 'Preparing…' : 'Excel'}
        </button>
        {canPlan && <button type="button" className={`${s.btn} ${s.sm} ${s.pri}`} disabled={!canShare} onClick={onShare}>{shareLabel}</button>}
        <button type="button" className={s.ic} aria-label={`More for ${monthName(mk)}`} onClick={monthMenu}><MoreHorizontal size={16} /></button>
      </>}
    </div>

    {error && <div className={`${s.notice} ${s.bad}`}>{error}</div>}
    {canPlan && ended && !track && !fair && !closing && (
      <div className={`${s.notice} ${s.mhRow}`}>
        <span className={s.grow}>{monthName(ms[0])} has ended. Close it to carry unfinished orders into {monthName(ms[1])}.</span>
        <button type="button" className={`${s.btn} ${s.sm}`} onClick={() => { setTrack(true); setFair(false) }}>Go to Track</button>
      </div>
    )}

    {closing ? (
      <div className={s.mut}>Closing {monthName(ms[0])}…</div>
    ) : noSheet ? (
      <div className={`${s.lane} ${s.empty}`}>
        <b>No pending sheet yet</b>
        <span className={s.mut}>Upload Operations’ “Pending project” Excel to see the orders that are still to pack.</span>
        <button type="button" className={`${s.btn} ${s.pri}`} onClick={() => setDlg({ kind: 'upload' })}><Upload size={15} /> Upload sheet</button>
      </div>
    ) : track ? (
      <TrackView view={view} cat={cat} ms={ms} canPlan={canPlan} ended={ended} sheetAt={plan.sheet?.generatedAt ?? plan.sheet?.uploadedAt ?? null}
        onOpen={id => { setCm(0); setDrawer(id) }} onClose={() => setDlg({ kind: 'close' })} />
    ) : fair && canPlan ? (
      <FairView view={view} cat={cat} ms={ms} cm={cm} sales={sales[mk]} onMonth={setCm}
        onOnly={a => { setQ(a); setFair(false); setMob('m') }}
        onAdd={id => act(d => { move(d, cat, ms, id, 'w', `${cm}p` as Lane); return `${id} added to ${monthName(mk)}` }, id)} />
    ) : (<>
      {!notShared && (
        <section className={s.sum} aria-label={`${monthName(mk)} at a glance`}>
          <span className={s.sv}><b>{money(totals.planned)}</b>planned of {canPlan
            ? <button type="button" className={s.tgt} onClick={() => setDlg({ kind: 'target' })} aria-label={`Target ${money(P.target)}, change it`}>{money(P.target)}</button>
            : money(P.target)}</span>
          <span className={s.sep} aria-hidden="true" />
          <span className={s.sv}><b style={{ color: isOver ? '#A12438' : '#276247' }}>{money(Math.abs(room))}</b>{isOver ? 'over' : 'room left'}</span>
          <span className={s.sep} aria-hidden="true" />
          <span className={s.sv}><b style={{ color: '#276247' }}>{money(ready.value)}</b>ready to pack</span>
          <span className={s.sep} aria-hidden="true" />
          <span className={s.sv}><b style={{ color: ready.na ? '#805B0D' : undefined }}>{ready.na}</b>{ready.na === 1 ? 'item' : 'items'} not aligned</span>
          <div className={s.meter} role="img"
            title={`Green: ${cm === 0 ? 'packed or ready to pack' : 'ready to pack'}. Dark: planned, not ready yet.${isOver ? ' Red: over the target.' : ''} Hatched: buffer ${money(P.buffer)} for ${monthName(ms[cm + 1])}. The line is the target, ${money(P.target)}.`}
            aria-label={`${money(totals.planned)} planned of ${money(P.target)}; ${money(ready.done + ready.value)} packed or ready to pack${isOver ? `; ${money(-room)} over the target` : ''}; buffer ${money(P.buffer)} for ${monthName(ms[cm + 1])}`}>
            <div className={s.meterRail}>
              <span style={{ left: 0, width: pc(Math.min(totals.planned, P.target)), background: '#303536' }} />
              <span style={{ left: 0, width: pc(Math.min(totals.planned, ready.done + ready.value)), background: '#276247' }} />
              {isOver && <span style={{ left: pc(P.target), width: pc(totals.planned - P.target), background: '#A12438' }} />}
              <span className={s.hatch} style={{ left: pc(Math.max(totals.planned, P.target)), width: pc(isOver ? Math.max(0, P.target + P.buffer - totals.planned) : P.buffer) }} />
            </div>
            <span className={s.tick} style={{ left: pc(P.target) }} />
          </div>
        </section>
      )}
      {canPlan && (
        <div className={s.phOnly}>
          <button type="button" className={`${s.btn} ${mob === 'm' ? s.pri : ''}`} onClick={() => setMob('m')}>{monthName(mk)}</button>
          <button type="button" className={`${s.btn} ${mob === 'l' ? s.pri : ''}`} onClick={() => setMob('l')}>Not planned</button>
        </div>
      )}
      <div className={`${s.lanes} ${canPlan ? '' : s.viewer}`}>
        {canPlan && (
          <section className={`${s.lane} ${s.side} ${mob === 'l' ? '' : s.hidePh} ${over.startsWith('w:') && !drag.startsWith('w') ? s.over : ''}`} data-lane="w" aria-label="Not planned">
            <div className={s.sideHead}>
              <h2>Not planned</h2>
              <span className={`${s.mut} ${s.wideOnly}`}>{dec.length + wait.length} · {money(dec.reduce((t, x) => t + x.value, 0) + wait.reduce((t, o) => t + restOf(o.no), 0))}</span>
              <span className={s.grow} />
              <button type="button" className={s.link} onClick={() => setDlg({ kind: 'find' })}>+ Add from Orders</button>
            </div>
            <div className={s.frow}>
              <input className={s.find} placeholder="Filter order, client, item" value={q} onChange={e => setQ(e.target.value)} aria-label="Filter the lists" />
              <div className={s.mini} role="group" aria-label="Show">
                <button type="button" className={onlyUrgent ? '' : s.on} aria-pressed={!onlyUrgent} onClick={() => setOnlyUrgent(false)}>All</button>
                <button type="button" className={onlyUrgent ? s.on : ''} aria-pressed={onlyUrgent} onClick={() => setOnlyUrgent(true)}>
                  <span className={s.sw} aria-hidden="true" />Urgent {wait.filter(o => o.urgent).length}
                </button>
              </div>
            </div>
            <div className={s.list} data-scroll>
              {dec.length > 0 && <>
                <div className={s.sec} style={{ color: '#A12438' }}>Decide first <span className={s.mut}>{dec.length}</span></div>
                {dec.map(x => card(x.id, x.why, x.kind === 'promise' ? '#335A86' : '#805B0D', x.value, x.codes))}
              </>}
              {wait.length > 0 && <>
                <div className={s.sec}>{onlyUrgent ? 'Urgent, waiting' : 'Waiting'} <span className={s.grow} /><span className={s.mut}>{waitShown.length} · {money(waitShown.reduce((t, o) => t + restOf(o.no), 0))}</span></div>
                {waitShown.map(o => card(o.no, '', '', restOf(o.no)))}
                {!waitShown.length && <div className={s.empty}><span className={s.mut}>{ql ? 'No waiting order matches.' : 'No urgent order is waiting.'}</span></div>}
              </>}
              {aside.length > 0 && <>
                <button type="button" className={s.sec} onClick={() => setShowAside(v => !v)}>
                  Set aside <span className={s.mut}>{aside.length}</span><span className={s.grow} /><span className={s.link}>{showAside || ql ? 'Hide' : 'Show'}</span>
                </button>
                {(showAside || ql) && aside.map(o => card(o.no, view.later[o.no]?.reason || 'set aside', '#686D6C', restOf(o.no)))}
              </>}
              {!dec.length && !wait.length && !aside.length && <div className={s.empty}><span className={s.mut}>Every order still to pack is planned.</span></div>}
            </div>
          </section>
        )}

        <section className={`${s.lane} ${s.main} ${mob === 'm' || !canPlan ? '' : s.hidePh}`} aria-label={monthName(mk)}>
          {notShared ? (
            <div className={s.empty}><span className={s.mut}>{monthName(mk)}’s plan has not been shared yet.</span></div>
          ) : (<>
            <div className={s.th} aria-hidden="true"><span>#</span><span>Order</span><span>Client</span><span>Dispatch by</span><span>Full / partial</span><span>Readiness</span><span className={s.n} style={{ textAlign: 'right' }}>To pack</span><span /></div>
            <div className={`${s.zone} ${s.pz} ${zoneOver('p')}`} data-lane={`${cm}p`}>
              <div className={s.list} data-scroll>
                {cutAt < 0 ? prRows.map(id => row(id, 'p')) : (<>
                  {P.pr.slice(0, cutAt).map(id => row(id, 'p'))}
                  <div className={s.cut} role="note">
                    <span>Target {money(P.target)} is reached {money(P.target - beforeCut)} into {P.pr[cutAt]}. Below this line is {money(-room)} over the target.</span>
                    {canPlan && below.length > 0 && <button type="button" className={`${s.btn} ${s.sm}`} onClick={moveBelow}>Move the {many(below.length, 'order')} below to {cm === 0 ? monthName(ms[1]) : 'the buffer'}</button>}
                  </div>
                  <div className={s.overz}>{P.pr.slice(cutAt).map(id => row(id, 'p'))}</div>
                </>)}
                {!prRows.length && (
                  <div className={s.empty}>
                    <span className={s.mut}>{P.pr.length ? `No matching order in ${monthName(mk)}.` : canPlan ? 'Nothing is planned yet. Drag orders here, or look at a suggested list.' : 'Nothing is planned.'}</span>
                    {canPlan && !P.pr.length && <button type="button" className={`${s.btn} ${s.pri}`} onClick={openSuggest}>Suggest orders</button>}
                  </div>
                )}
                {canPlan && room > 100000 && P.pr.length > 0 && !ql && (
                  <div className={s.room}>
                    <b className={s.n}>{money(room)}</b><span>of room left in {monthName(mk)}</span>
                    <span className={s.grow} />
                    <button type="button" className={`${s.btn} ${s.sm}`} onClick={openSuggest}>Suggest orders to fill it</button>
                  </div>
                )}
              </div>
            </div>
            <div className={`${s.zone} ${s.bz} ${zoneOver('b')}`} data-lane={`${cm}b`}>
              <div className={s.bh}>
                <b>Buffer</b>
                <span className={s.mut}>if {monthName(mk)} finishes early, otherwise {monthName(ms[cm + 1])}</span>
                <span className={s.grow} />
                <span style={{ color: totals.buffer > P.buffer ? '#A12438' : '#303536' }}>{money(totals.buffer)} of {money(P.buffer)}</span>
              </div>
              <div className={s.list} data-scroll>
                {buRows.map(id => row(id, 'b'))}
                {!buRows.length && <div className={s.dropHint}>{canPlan ? 'Drag orders here to do them if there is time.' : 'No buffer orders.'}</div>}
              </div>
            </div>
          </>)}
        </section>
      </div>
    </>)}

    {menu && (
      <div className={s.menu} style={{ left: menu.x, top: menu.y }} role="menu" onClick={e => e.stopPropagation()}>
        {menu.items.map(it => <button key={it.t} type="button" role="menuitem" className={s.mi} onClick={it.go}>{it.t}</button>)}
      </div>
    )}

    {toast && (
      <div className={s.toast} role="status">
        <span>{toast.t}</span>
        {toast.before && <button type="button" className={`${s.btn} ${s.sm}`} onClick={undo}>Undo</button>}
        <button type="button" className={s.ic} aria-label="Close" onClick={() => setToast(null)}><X size={15} /></button>
      </div>
    )}

    {drawer && orderOf(drawer) && (
      <OrderPanel
        key={drawer} id={drawer} view={view} cat={cat} ms={ms} cm={cm} canPlan={canPlan}
        onClose={() => setDrawer(null)}
        onSave={pieces => { act(d => { setPieces(d, cat, ms, drawer, cm, pieces); return `${drawer}: pieces in ${monthName(mk)} saved` }, drawer); setDrawer(null) }}
        onPromise={() => { setDrawer(null); newPromise(drawer) }}
      />
    )}

    {dlg && (
      <div className={`${s.veil} ${s.mid}`} onClick={() => setDlg(null)}>
        <div className={s.dlg} style={{ maxWidth: dlg.kind === 'paper' ? 880 : 520 }} role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
          {dlg.kind === 'upload' && <UploadDialog current={plan.sheet ? { at: plan.sheet.generatedAt ?? plan.sheet.uploadedAt, orders: plan.sheet.data.orders.length } : null} onClose={() => setDlg(null)} onSaved={async () => { setDlg(null); await load(); setToast({ t: 'Sheet saved. The plan now uses it.' }) }} save={(f, r) => addSheet(supabase, f, r.generatedAt, r.data)}
            preview={canPlan ? r => {
              const next = buildCatalogue(r.data, plan.gone, plan.startPacked, doc.added)
              const p = sheetPreview(doc, cat, next, ms, cm, new Date().toISOString())
              return { ...p, month: monthName(mk), target: P.target, changes: p.changes.map(x => ({ ...x, client: (next.get(x.id) ?? cat.get(x.id))?.client ?? '' })) }
            } : undefined} />}

          {dlg.kind === 'target' && <TargetDialog month={monthName(mk)} target={P.target} buffer={P.buffer} onClose={() => setDlg(null)}
            onSave={(t, b, later) => { setDlg(null); act(d => { d.months[mk].target = t; d.months[mk].buffer = b; if (later) d.defaults = { target: t, buffer: b }; return `${monthName(mk)}: target ${money(t)}, buffer ${money(b)}` }) }} />}

          {dlg.kind === 'suggest' && (<>
            <h3>Suggested for {monthName(mk)}</h3>
            <span className={`${s.s13} ${s.mut}`}>Whole orders that fit the {money(Math.max(0, room))} of room: promised first, then {salesOf(mk)?.people.length ? 'whoever is furthest below their fair share' : 'urgent, then the readiest'}.</span>
            {Object.keys(dlg.picks).length ? (
              <div className={s.box}>
                {Object.keys(dlg.picks).map(id => (
                  <label key={id} className={s.pick}>
                    <input type="checkbox" className={s.ck} checked={dlg.picks[id]} onChange={e => setDlg({ ...dlg, picks: { ...dlg.picks, [id]: e.target.checked } })} />
                    <b>{id}</b><span className={s.el}>{orderOf(id)?.client} <span className={s.mut}>{orderOf(id)?.agent}</span></span>
                    <span className={s.n}>{money(restOf(id))}</span>
                  </label>
                ))}
              </div>
            ) : <span className={s.mut}>No whole order fits the room left.</span>}
            <div className={s.dlgFoot}>
              <button type="button" className={s.btn} onClick={() => setDlg(null)}>Cancel</button>
              <button type="button" className={`${s.btn} ${s.pri}`} disabled={!Object.values(dlg.picks).some(Boolean)} onClick={() => {
                const ids = Object.keys(dlg.picks).filter(id => dlg.picks[id]); setDlg(null)
                act(d => { ids.forEach(id => move(d, cat, ms, id, 'w', `${cm}p` as Lane)); return `${many(ids.length, 'order')} added to ${monthName(mk)}` })
              }}>Add {many(Object.values(dlg.picks).filter(Boolean).length, 'order')}</button>
            </div>
          </>)}

          {dlg.kind === 'promise' && (() => { const o = orderOf(dlg.id)!; return (<>
            <h3>Promise for {dlg.id} {o.client}</h3>
            <span className={`${s.s13} ${s.mut}`}>Promised items stay in Decide first until they are planned.</span>
            <div className={s.box} style={{ maxHeight: 280 }}>
              {o.lines.filter(l => l.t > 0).map(l => (
                <label key={l.code} className={s.pick} style={{ gridTemplateColumns: '18px minmax(0,1fr) 60px' }}>
                  <input type="checkbox" className={s.ck} checked={!!dlg.codes[l.code]} onChange={e => setDlg({ ...dlg, codes: { ...dlg.codes, [l.code]: e.target.checked } })} />
                  <span className={s.el}>{l.item}</span><span className={`${s.n} ${s.mut}`}>{l.toPack} pcs</span>
                </label>
              ))}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <label className={s.lab}>Promised by<input type="date" className={s.f} value={dlg.by} onChange={e => setDlg({ ...dlg, by: e.target.value })} /></label>
              <label className={s.lab}>Promised by whom<input className={s.f} value={dlg.who} onChange={e => setDlg({ ...dlg, who: e.target.value })} /></label>
            </div>
            <label className={s.lab}>Note<input className={s.f} value={dlg.note} onChange={e => setDlg({ ...dlg, note: e.target.value })} placeholder="Optional" /></label>
            <div className={s.dlgFoot}>
              {view.promises[dlg.id] && <button type="button" className={`${s.btn} ${s.warn}`} style={{ marginRight: 'auto' }} onClick={() => { const id = dlg.id; setDlg(null); act(d => { delete d.promises[id]; return `Promise for ${id} removed` }, id) }}>Remove promise</button>}
              <button type="button" className={s.btn} onClick={() => setDlg(null)}>Cancel</button>
              <button type="button" className={`${s.btn} ${s.pri}`} disabled={!Object.values(dlg.codes).some(Boolean) || !/^\d{4}-\d{2}-\d{2}$/.test(dlg.by)} onClick={() => {
                const x = dlg; setDlg(null)
                act(d => { d.promises[x.id] = { codes: Object.keys(x.codes).filter(c => x.codes[c]), by: x.by, who: x.who.trim(), note: x.note.trim(), at: new Date().toISOString(), noted: me }; return `Promise for ${x.id} noted, due ${dayOf(x.by)}` }, x.id)
              }}>Save promise</button>
            </div>
          </>) })()}

          {dlg.kind === 'aside' && (<>
            <h3>Set aside {dlg.id}</h3>
            <span className={`${s.s13} ${s.mut}`}>It leaves Waiting until you bring it back.</span>
            <label className={s.lab}>Why<input className={s.f} value={dlg.reason} onChange={e => setDlg({ ...dlg, reason: e.target.value })} placeholder="Client not ready, payment pending…" autoFocus /></label>
            <div className={s.dlgFoot}>
              <button type="button" className={s.btn} onClick={() => setDlg(null)}>Cancel</button>
              <button type="button" className={`${s.btn} ${s.pri}`} onClick={() => { const x = dlg; setDlg(null); act(d => { d.later[x.id] = { reason: x.reason.trim(), at: new Date().toISOString() }; return `${x.id} set aside` }, x.id) }}>Set aside</button>
            </div>
          </>)}

          {dlg.kind === 'share' && (<>
            <h3>Share {monthName(mk)}’s plan?</h3>
            <span>These still need deciding:</span>
            <div className={s.box}>{dec.map(x => <div key={x.id} className={s.pick} style={{ gridTemplateColumns: '44px minmax(0,1fr)' }}><b>{x.id}</b><span className={s.el}>{orderOf(x.id)?.client} <span className={s.mut}>{x.why}</span></span></div>)}</div>
            <div className={s.dlgFoot}>
              <button type="button" className={s.btn} onClick={() => setDlg(null)}>Not yet</button>
              <button type="button" className={`${s.btn} ${s.pri}`} onClick={() => share(cm)}>Share anyway</button>
            </div>
          </>)}

          {dlg.kind === 'changes' && (<>
            <h3>Changes since sharing {monthName(mk)}</h3>
            {P.sharedAt ? (P.log.length
              ? <div className={s.box} style={{ maxHeight: 340 }}>{P.log.map((l, i) => <div key={i} className={s.pick} style={{ gridTemplateColumns: 'minmax(0,1fr) auto' }}><span>{l.t}</span><span className={`${s.s13} ${s.mut}`}>{l.by}, {when(l.at)}</span></div>)}</div>
              : <span className={s.mut}>No changes since it was shared {when(P.sharedAt)}.</span>)
              : <span className={s.mut}>{monthName(mk)} has not been shared yet.</span>}
            <div className={s.dlgFoot}>
              <button type="button" className={s.btn} onClick={() => setDlg(null)}>Close</button>
              {P.sharedAt && P.log.length > 0 && <button type="button" className={`${s.btn} ${s.pri}`} onClick={() => share(cm)}>Share changes</button>}
            </div>
          </>)}

          {dlg.kind === 'paper' && <FactorySheet view={view} cat={cat} ms={ms} cm={cm} onClose={() => setDlg(null)} />}

          {dlg.kind === 'find' && <FindDialog search={search} onClose={() => setDlg(null)}
            has={no => { const o = orderOf(no); return !o || o.gone ? null : o.added ? 'added' : 'sheet' }}
            onAdd={f => act(d => {
              d.added[f.no] = { source: f.source, client: f.client, agent: f.agent, at: new Date().toISOString(), by: me, lines: addedLinesOf(f) }
              return `${f.no} added to Waiting, from ${SOURCE[f.source]}`
            }, f.no)} />}

          {dlg.kind === 'close' && <CloseDialog doc={doc} cat={cat} ms={ms} ended={ended} onCancel={() => setDlg(null)} onClose={carry => void close(carry)} />}
        </div>
      </div>
    )}
  </>)
}

// ── The order panel: each item's pieces in this month ──
/** The order number; an urgent order (from the sheet) has a red box, so its client name keeps the room. */
function OrderNo({ id, urgent }: { id: string; urgent: boolean }) {
  return <span className={`${s.no} ${urgent ? s.urgent : ''}`}>{id}{urgent && <span className={s.srOnly}>, urgent</span>}</span>
}

function OrderPanel({ id, view, cat, ms, cm, canPlan, onClose, onSave, onPromise }: {
  id: string; view: PlanState; cat: Catalogue; ms: string[]; cm: 0 | 1; canPlan: boolean
  onClose: () => void; onSave: (pieces: Record<string, number>) => void; onPromise: () => void
}) {
  const o = cat.get(id)!
  const [n, setN] = useState<Record<string, string>>(() => Object.fromEntries(o.lines.map(l => [l.code, String(piecesOf(view, ms, id, l).p[cm])])))
  const [dq, setDq] = useState('')
  const lines = o.lines.filter(l => l.t > 0 && (!dq || `${l.code} ${l.item}`.toLowerCase().includes(dq.toLowerCase())))
  const pr = view.promises[id]
  return (
    <div className={s.veil} onClick={onClose}>
      <aside className={s.draw} role="dialog" aria-modal="true" aria-label={`${id} ${o.client}`} onClick={e => e.stopPropagation()}>
        <div className={s.drawHead}>
          <div className={s.mhRow}>
            <h2 style={{ margin: 0, fontSize: 18 }}>{id} {o.client}</h2>
            <span className={s.grow} />
            <button type="button" className={s.ic} aria-label="Close" onClick={onClose}><X size={16} /></button>
          </div>
          <span className={`${s.s13} ${s.mut}`}>
            {o.agent}{o.urgent ? ' · urgent' : ''}{o.packing ? ` · ${o.packing}` : ''}{o.gone ? ' · no longer on the sheet' : ''}
            {o.added ? ` · not on the sheet, added from ${SOURCE[o.added]}; packing not known` : ''}
            {pr ? ` · promised ${pr.by} by ${pr.who}` : ''}
          </span>
          {o.lines.length > 8 && <input className={s.find} placeholder="Find an item" value={dq} onChange={e => setDq(e.target.value)} aria-label="Find an item" />}
        </div>
        <div className={s.p} style={{ fontSize: 13, color: '#686D6C', borderBottom: '1px solid #E4DED7' }}>
          <span>Item</span><span className={s.n}>Left</span><span className={s.n}>{monthShort(ms[cm])}</span><span className={`${s.n} ${s.pv}`}>Value</span>
        </div>
        <div className={s.list}>
          {lines.map(l => {
            const x = piecesOf(view, ms, id, l), here = x.p[cm], max = here + x.free
            const w = workState(l.wood), m = workState(l.metal)
            const v = Math.max(0, Math.min(max, Math.round(Number(n[l.code]) || 0)))
            return (
              <div key={l.code} className={s.p}>
                <div style={{ minWidth: 0 }}>
                  <div className={s.el}>{l.urgent ? '● ' : ''}{l.item}</div>
                  <div className={`${s.sub} ${s.mut}`}>
                    <span>{l.code}</span>
                    {w.state !== 'none' && <span style={{ color: w.state === 'not_aligned' ? '#805B0D' : undefined }}>Wood: {w.say}</span>}
                    {m.state !== 'none' && <span style={{ color: m.state === 'not_aligned' ? '#805B0D' : undefined }}>Metal: {m.say}</span>}
                    {cm === 0 && x.k > 0 && <span style={{ color: '#276247' }}>{x.k} packed</span>}
                  </div>
                </div>
                <span className={`${s.n} ${s.mut}`}>{max}</span>
                <input className={s.q} inputMode="numeric" disabled={!canPlan} value={n[l.code]} aria-label={`Pieces of ${l.item} in ${monthName(ms[cm])}`}
                  onChange={e => setN({ ...n, [l.code]: e.target.value.replace(/\D/g, '') })} />
                <span className={`${s.n} ${s.pv} ${s.s13}`}>{money(v * l.rate)}</span>
              </div>
            )
          })}
        </div>
        {canPlan && (
          <div className={s.drawFoot}>
            <button type="button" className={s.link} onClick={() => setN(Object.fromEntries(o.lines.map(l => { const x = piecesOf(view, ms, id, l); return [l.code, String(x.p[cm] + x.free)] })))}>All that is left</button>
            <button type="button" className={s.link} onClick={() => setN(Object.fromEntries(o.lines.map(l => [l.code, cm === 0 ? String(l.k) : '0'])))}>None</button>
            <button type="button" className={s.link} onClick={onPromise}>Note a promise</button>
            <span className={s.grow} />
            <button type="button" className={s.btn} onClick={onClose}>Cancel</button>
            <button type="button" className={`${s.btn} ${s.pri}`} onClick={() => onSave(Object.fromEntries(o.lines.map(l => [l.code, Math.round(Number(n[l.code]) || 0)])))}>Save</button>
          </div>
        )}
      </aside>
    </div>
  )
}

function TargetDialog({ month, target, buffer, onClose, onSave }: {
  month: string; target: number; buffer: number; onClose: () => void; onSave: (t: number, b: number, later: boolean) => void
}) {
  const [t, setT] = useState(String(target / 1e5))
  const [b, setB] = useState(String(buffer / 1e5))
  const [later, setLater] = useState(false)
  const tv = Math.round(Number(t) * 1e5), bv = Math.round(Number(b) * 1e5)
  const ok = Number.isFinite(tv) && Number.isFinite(bv) && tv > 0 && bv >= 0
  return (<>
    <h3>Target and buffer for {month}</h3>
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
      <label className={s.lab}>Target, ₹ lakh<input className={s.f} inputMode="decimal" value={t} onChange={e => setT(e.target.value)} /></label>
      <label className={s.lab}>Buffer, ₹ lakh<input className={s.f} inputMode="decimal" value={b} onChange={e => setB(e.target.value)} /></label>
    </div>
    <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" className={s.ck} checked={later} onChange={e => setLater(e.target.checked)} /> Use these for later months too</label>
    <div className={s.dlgFoot}>
      <button type="button" className={s.btn} onClick={onClose}>Cancel</button>
      <button type="button" className={`${s.btn} ${s.pri}`} disabled={!ok} onClick={() => onSave(tv, bv, later)}>Save</button>
    </div>
  </>)
}

// ── Upload: one Excel file, dropped, pasted or chosen; a later file replaces the earlier one ──
type Preview = { month: string; target: number; before: number; after: number; changes: { id: string; client: string; before: number; after: number }[] }

function UploadDialog({ current, onClose, onSaved, save, preview }: {
  current: { at: string; orders: number } | null
  onClose: () => void; onSaved: () => Promise<void>; save: (fileName: string, r: SheetRead) => Promise<{ ok: true } | { ok: false; error: string }>
  /** Planners: what the file would do to the month on screen, worked out before saving. */
  preview?: (r: SheetRead) => Preview
}) {
  const [file, setFile] = useState<File | null>(null)
  const [read, setRead] = useState<SheetRead | null>(null)
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [hover, setHover] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  // A file read later wins over one still being read.
  const turn = useRef(0)

  const take = useCallback(async (files: FileList | File[] | null | undefined) => {
    const list = [...(files ?? [])]
    if (!list.length) return
    if (list.length > 1) { setErr('One Excel file at a time. Drop or paste only the pending sheet.'); return }
    const f = list[0]
    if (!/\.xlsx$/i.test(f.name)) { setErr(`“${f.name}” is not an Excel (.xlsx) file.`); return }
    const n = ++turn.current
    setFile(f); setRead(null); setErr(null); setBusy(true)
    try {
      const r = await readSheetFile(f)
      if (n === turn.current) setRead(r)
    } catch (e) {
      if (n === turn.current) { setFile(null); setErr(e instanceof Error ? e.message : 'This file could not be read.') }
    } finally {
      if (n === turn.current) setBusy(false)
    }
  }, [])

  // While the box is open: a file dropped anywhere on the screen, or pasted with Ctrl+V, is taken.
  useEffect(() => {
    const hasFiles = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files')
    const over = (e: DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'; setHover(true) }
    const leave = (e: DragEvent) => { if (!e.relatedTarget) setHover(false) }
    const drop = (e: DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); setHover(false); void take(e.dataTransfer?.files) }
    const paste = (e: ClipboardEvent) => {
      const files = e.clipboardData?.files
      if (files?.length) { e.preventDefault(); void take(files); return }
      if (e.clipboardData?.types.length) setErr('That is text, not a file. Copy the Excel file itself (in File Explorer), then paste here.')
    }
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    document.addEventListener('paste', paste)
    return () => {
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
      document.removeEventListener('paste', paste)
    }
  }, [take])

  const clear = () => { turn.current++; setFile(null); setRead(null); setBusy(false); setErr(null) }
  const value = read ? read.data.lines.reduce((t, l) => t + l.toPack * l.rate, 0) : 0
  const pv = read && preview ? preview(read) : null
  const pvRoom = pv ? pv.target - pv.after : 0
  return (<>
    <h3>Upload the pending sheet</h3>
    <span className={`${s.s13} ${s.mut}`}>Operations’ “Pending project” Excel, one file. It is read on this computer; only the rows are saved, not the pictures.</span>
    <div className={`${s.dropZone} ${hover ? s.dropOn : ''}`} role="button" tabIndex={0} aria-label="Choose the Excel file"
      onClick={() => inputRef.current?.click()}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inputRef.current?.click() } }}>
      {file ? (<>
        <div className={s.fileRow}>
          <FileSpreadsheet size={28} color="#276247" aria-hidden="true" />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className={s.el} style={{ fontWeight: 600 }}>{file.name}</div>
            <div className={`${s.s13} ${s.mut}`}>
              {busy ? 'Reading the sheet…' : read ? `${many(read.data.orders.length, 'order')}, ${many(read.data.lines.length, 'item')}, ${money(value)} still to pack` : ''}
            </div>
          </div>
          <button type="button" className={s.ic} aria-label="Remove this file" onClick={e => { e.stopPropagation(); clear() }}><X size={16} /></button>
        </div>
        <span className={`${s.s13} ${s.mut}`}>{hover ? 'Drop to use this file instead' : 'Drop, paste or choose another file to use it instead.'}</span>
      </>) : (<>
        <Upload size={24} color="#686D6C" aria-hidden="true" />
        <b>{hover ? 'Drop the Excel file' : 'Drag the Excel file here'}</b>
        <span className={`${s.s13} ${s.mut}`}>or paste it with Ctrl+V, or <span className={s.link}>choose a file</span></span>
      </>)}
    </div>
    <input ref={inputRef} type="file" hidden accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      onChange={e => { void take(e.target.files); e.target.value = '' }} />
    {read && (read.generatedAt || read.notes.length > 0) && (
      <div className={s.notice}>
        {read.generatedAt && <div className={s.s13}>Made {when(read.generatedAt)}</div>}
        {read.notes.map(n => <div key={n} className={s.s13}>{n}</div>)}
      </div>
    )}
    {pv && (
      <div className={s.cmp}>
        <div className={s.cmpHead}>
          <span>{pv.month} planned</span>
          {Math.abs(pv.before - pv.after) >= 1000 && <><span className={`${s.fv} ${s.was}`}>{money(pv.before)}</span><span className={s.mut} aria-hidden="true">→</span></>}
          <span className={`${s.fv}`}>{money(pv.after)}</span>
          <span style={{ color: pvRoom < 0 ? '#A12438' : '#276247', fontWeight: 600 }}>{money(Math.abs(pvRoom))} {pvRoom < 0 ? 'over the target' : 'room left'}</span>
        </div>
        {pv.changes.length ? <>
          {pv.changes.slice(0, 8).map(x => (
            <div key={x.id} className={s.cmpRow}>
              <b className={s.n}>{x.id}</b><span className={s.el}>{x.client}</span>
              <span className={`${s.n} ${s.was}`}>{money(x.before)}</span><span className={s.mut} aria-hidden="true">→</span>
              <span className={s.n} style={{ fontWeight: 700, color: x.after < x.before ? '#276247' : '#A12438' }}>{x.after ? money(x.after) : 'off the sheet'}</span>
            </div>
          ))}
          {pv.changes.length > 8 && <div className={`${s.cmpRow} ${s.mut}`} style={{ display: 'block' }}>and {many(pv.changes.length - 8, 'more order')}</div>}
        </> : <div className={`${s.cmpRow} ${s.mut}`} style={{ display: 'block' }}>No order in {pv.month} changes.</div>}
      </div>
    )}
    {err && <div className={`${s.notice} ${s.bad}`} role="alert">{err}</div>}
    {current && <span className={`${s.s13} ${s.mut}`}>Saving replaces the sheet of {when(current.at)} ({many(current.orders, 'order')}). The plan then works from the new one.</span>}
    <div className={s.dlgFoot}>
      <button type="button" className={s.btn} onClick={onClose}>Cancel</button>
      <button type="button" className={`${s.btn} ${s.pri}`} disabled={!read || busy || saving || !file} onClick={async () => {
        if (!read || !file) return
        setSaving(true); setErr(null)
        const r = await save(file.name, read)
        setSaving(false)
        if (!r.ok) { setErr(r.error); return }
        await onSaved()
      }}>{saving ? 'Saving…' : current ? 'Save and replace' : 'Save sheet'}</button>
    </div>
  </>)
}

// ── One page for the factory: the month's list, in order, with the pieces to pack ──
function FactorySheet({ view, cat, ms, cm, onClose }: { view: PlanState; cat: Catalogue; ms: string[]; cm: 0 | 1; onClose: () => void }) {
  const paperRef = useRef<HTMLDivElement>(null)
  const P = view.months[ms[cm]]
  const rows = (w: 'p' | 'b') => (w === 'p' ? P.pr : P.bu).map((id, i) => {
    const o = cat.get(id)
    if (!o) return null
    const L = o.lines.map(l => { const x = piecesOf(view, ms, id, l); return [w === 'p' ? x.p[cm] - (cm ? 0 : Math.min(x.p[0], x.k)) : x.b[cm], l] as const }).filter(x => x[0] > 0)
    if (!L.length) return null
    return { rank: w === 'p' ? String(i + 1) : '–', id, client: o.client, agent: o.agent, added: !!o.added, pcs: L.reduce((t, x) => t + x[0], 0), items: L.map(([n, l]) => `${n} × ${l.item}`).join('; ') }
  }).filter(Boolean) as { rank: string; id: string; client: string; agent: string; added: boolean; pcs: number; items: string }[]
  const pr = rows('p'), bu = rows('b')
  const print = () => {
    const w = window.open('', '_blank')
    if (!w || !paperRef.current) return
    w.document.write(`<!DOCTYPE html><html><head><title>${esc(`Factory sheet ${monthName(ms[cm])}`)}</title><style>body{font:12px Inter,system-ui,sans-serif;color:#303536;margin:24px}table{width:100%;border-collapse:collapse}td,th{padding:5px 6px;border-bottom:1px solid #ccc;text-align:left;vertical-align:top}h2{margin:0 0 4px}h3{margin:18px 0 6px}</style></head><body>${paperRef.current.innerHTML}</body></html>`)
    w.document.close()
    w.focus()
    w.print()
  }
  const table = (list: typeof pr) => (
    <table><thead><tr><th>#</th><th>Order</th><th>Client</th><th>Pieces</th><th>Items</th></tr></thead>
      <tbody>{list.map(r => <tr key={r.id}><td>{r.rank}</td><td><b>{r.id}</b></td><td>{r.client}<br /><span style={{ color: '#686D6C' }}>{r.agent}</span>{r.added && <><br /><i>Not on your sheet</i></>}</td><td>{r.pcs}</td><td>{r.items}</td></tr>)}</tbody>
    </table>
  )
  return (<>
    <div className={s.mhRow}><h3>Factory sheet</h3><span className={s.grow} /><span className={`${s.s13} ${s.mut}`}>One page to print or save as PDF.</span></div>
    <div className={s.paper} ref={paperRef}>
      <h2>{monthName(ms[cm])} {ms[cm].slice(0, 4)}: packing order</h2>
      <div style={{ color: '#686D6C', marginBottom: 10 }}>Pack from the top. Printed {when(new Date().toISOString())}.</div>
      {pr.length ? table(pr) : <p>Nothing is planned.</p>}
      {bu.length > 0 && <><h3>Buffer: only if the list above is done</h3>{table(bu)}</>}
    </div>
    <div className={s.dlgFoot}>
      <button type="button" className={s.btn} onClick={onClose}>Close</button>
      <button type="button" className={`${s.btn} ${s.pri}`} onClick={print}>Print</button>
    </div>
  </>)
}

// ── Track (piece 2): the open month so far, from the newest sheet ──
function TrackView({ view, cat, ms, canPlan, ended, sheetAt, onOpen, onClose }: {
  view: PlanState; cat: Catalogue; ms: string[]; canPlan: boolean; ended: boolean; sheetAt: string | null
  onOpen: (id: string) => void; onClose: () => void
}) {
  const P = view.months[ms[0]], t = trackOf(view, cat, ms), name = monthName(ms[0])
  const pct = (a: number, b: number) => (b > 0 ? Math.floor((a / b) * 100) : 0)
  const today = istToday(), [y, m] = ms[0].split('-').map(Number)
  const daysLeft = new Date(Date.UTC(y, m, 0)).getUTCDate() - Number(today.slice(8, 10)) + 1
  const row = (r: TrackRow, i: number | null) => {
    const o = cat.get(r.id)!, done = r.packed >= r.planned
    return (
      <div key={(i === null ? 'b' : 'p') + r.id} className={s.c}>
        <span className={s.rk}>{i === null ? '–' : i + 1}</span>
        <span className={s.id}>{r.id}</span>
        <div className={s.tx}>
          <button type="button" className={s.open} onClick={() => onOpen(r.id)}>{o.client || r.id}</button>
          <div className={`${s.sub} ${s.mut}`}>
            <span>{o.agent}</span>
            {o.added ? <span style={{ color: '#805B0D' }}>not on the sheet, packing not known</span>
              : done ? <span style={{ color: '#276247' }}>Done</span> : <span>{r.itemsDone} of {many(r.items, 'item')} packed</span>}
            {r.notAligned > 0 && <span style={{ color: '#805B0D' }}>{r.notAligned} not aligned</span>}
          </div>
        </div>
        <span className={s.tbar} aria-hidden="true"><span style={{ width: `${pct(r.packed, r.planned)}%` }} /></span>
        <span className={`${s.n} ${s.pct}`}>{pct(r.packed, r.planned)}%</span>
        <span className={s.n} title={`${money(r.packed)} packed of ${money(r.planned)}`}>{money(r.planned)}</span>
      </div>
    )
  }
  if (!canPlan && !P.sharedAt) return <div className={`${s.lane} ${s.empty}`}><span className={s.mut}>{name}’s plan has not been shared yet.</span></div>
  return (
    <section className={`${s.lane} ${s.main} ${s.trackLane}`} aria-label={`${name} so far`}>
      <div className={s.mh}>
        <div className={s.mhRow}>
          <h2>{name} so far</h2>
          <span className={`${s.s13} ${s.mut} ${s.el}`}>{ended ? `${name} has ended` : `${many(daysLeft, 'day')} left`}{sheetAt ? `, sheet of ${when(sheetAt)}` : ''}</span>
          <span className={s.grow} />
          {canPlan && <button type="button" className={`${s.btn} ${s.sm} ${ended ? s.pri : ''}`} onClick={onClose}>Close {name}</button>}
        </div>
        <div className={`${s.mhRow} ${s.s13}`} style={{ marginTop: 4, flexWrap: 'wrap' }}>
          <span><b>{money(t.packed)}</b> <span className={s.mut}>packed of</span> {money(t.planned)} <span className={s.mut}>planned ({pct(t.packed, t.planned)}%)</span></span>
          <span className={s.mut}>target {money(P.target)}</span>
          {t.bufferPacked > 0 && <span>{money(t.bufferPacked)} <span className={s.mut}>of the buffer packed early</span></span>}
          {t.outside > 0 && <span>{money(t.outside)} <span className={s.mut}>packed outside the plan</span></span>}
        </div>
        <div className={s.mbar} role="img" aria-label={`${pct(t.packed, t.planned)}% of the plan packed`}>
          <span style={{ flexGrow: t.packed, background: '#276247' }} />
          <span style={{ flexGrow: Math.max(0, t.planned - t.packed), background: 'transparent' }} />
        </div>
      </div>
      <div className={s.list}>
        {t.list.map((r, i) => row(r, P.pr.indexOf(r.id) >= 0 ? P.pr.indexOf(r.id) : i))}
        {!t.list.length && <div className={s.empty}><span className={s.mut}>Nothing is planned in {name}.</span></div>}
        {t.buffer.length > 0 && <>
          <div className={s.bh} style={{ background: '#FBF7EC', borderTop: '2px solid #E6D2A0' }}><b>Buffer</b><span className={s.mut}>done early counts here; the rest is in {monthName(ms[1])}</span></div>
          {t.buffer.map(r => row(r, null))}
        </>}
      </div>
      <div className={`${s.s13} ${s.mut}`} style={{ padding: '8px 14px', borderTop: '1px solid #E4DED7' }}>
        Packed counts come from the newest sheet. Upload a newer one to update them.
      </div>
    </section>
  )
}

// ── Close the month: each order not fully packed, carried on with a reason or sent back ──
function CloseDialog({ doc, cat, ms, ended, onCancel, onClose }: {
  doc: PlanState; cat: Catalogue; ms: string[]; ended: boolean
  onCancel: () => void; onClose: (carry: Record<string, CloseReason>) => void
}) {
  const left = leftOf(doc, cat, ms), t = trackOf(doc, cat, ms)
  const [picks, setPicks] = useState<Record<string, { on: boolean; why: CloseReason }>>(
    () => Object.fromEntries(left.map(x => [x.id, { on: true, why: 'No reason noted' as CloseReason }])))
  const on = left.filter(x => picks[x.id]?.on)
  const name = monthName(ms[0]), next = monthName(ms[1])
  return (<>
    <h3>Close {name}</h3>
    <span className={`${s.s13} ${s.mut}`}>
      {money(t.packed)} packed of {money(t.planned)} planned. Ticked orders go to the top of {next}, marked “from {monthShort(ms[0])}” with the reason.
      Unticked ones go back to Not planned, in Decide first.
    </span>
    {!ended && <div className={s.notice}>{name} has not ended yet. Packing after you close counts in {next}.</div>}
    {left.length ? (
      <div className={s.box} style={{ maxHeight: 360 }}>
        {left.map(x => {
          const o = cat.get(x.id), p = picks[x.id]
          return (
            <div key={x.id} className={s.pick} style={{ gridTemplateColumns: '18px 44px minmax(0,1fr) 72px 168px' }}>
              <input type="checkbox" className={s.ck} checked={p.on} aria-label={`Carry ${x.id} into ${next}`}
                onChange={e => setPicks({ ...picks, [x.id]: { ...p, on: e.target.checked } })} />
              <b>{x.id}</b>
              <span className={s.el}>{o?.client} <span className={s.mut}>{o?.agent}</span></span>
              <span className={`${s.n} ${s.s13}`}>{money(x.value)}</span>
              <select className={s.f} style={{ height: 32 }} value={p.why} disabled={!p.on} aria-label={`Why ${x.id} was not packed`}
                onChange={e => setPicks({ ...picks, [x.id]: { ...p, why: e.target.value as CloseReason } })}>
                {CLOSE_REASONS.map(r => <option key={r}>{r}</option>)}
              </select>
            </div>
          )
        })}
      </div>
    ) : <span>Every order in {name}’s list is packed.</span>}
    <span className={`${s.s13} ${s.mut}`}>This cannot be undone. {name}’s buffer is already in {next}’s plan and stays there.</span>
    <div className={s.dlgFoot}>
      <button type="button" className={s.btn} onClick={onCancel}>Cancel</button>
      <button type="button" className={`${s.btn} ${s.pri}`} onClick={() => onClose(Object.fromEntries(on.map(x => [x.id, picks[x.id].why])))}>
        Close {name}{left.length ? `, carry ${many(on.length, 'order')}` : ''}
      </button>
    </div>
  </>)
}
