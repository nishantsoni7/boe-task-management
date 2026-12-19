// The Dispatch plan's rules (owner, 16 Dec 2026; mockup version 4 approved).
// Pure: the page edits a copy of PlanState with these functions and saves the
// whole of it (dispatch_plan_save, migration 20271027000000).
//
// Rules
//   * Pieces, not orders, are planned: a month can hold all of an order or part.
//   * A piece is planned once. Pieces packed since the open month began count
//     as done in it, and cannot be moved out of it.
//   * A month's buffer is part of the NEXT month's plan: shown in both, counted
//     once, in the next month, so an unfinished buffer needs no moving.
//   * The lists follow the pieces: an order with pieces in a month is in its
//     list, an order without is not.
//   * Changes to a shared month are logged; viewers see the copy taken when it
//     was last shared.

import type { SheetData, SheetLine, SheetOrder } from './sheet'
import { workState } from './sheet'

export type Alloc = { p: Record<string, number>; b: Record<string, number> }
export type LogEntry = { t: string; at: string; by: string }
export type SharedCopy = { pr: string[]; bu: string[]; alloc: Record<string, Alloc>; from: Record<string, string> }

export type MonthPlan = {
  target: number
  buffer: number
  sharedAt: string | null
  sharedBy: string | null
  /** What viewers see: the month as it was when last shared. */
  shared: SharedCopy | null
  pr: string[]
  bu: string[]
  alloc: Record<string, Alloc>
  /** Order → "Dec": moved here from a shared earlier month. */
  from: Record<string, string>
  /** Changes since it was last shared, newest first. */
  log: LogEntry[]
  /** Order → expected dispatch date ("2027-01-08"), set by the planner. Viewers see it at once; it is not a change to share. */
  dates?: Record<string, string>
  /** Set when the month was closed (piece 2): what was planned and packed, and what went on. */
  closed?: MonthClosed | null
}

export type MonthClosed = { at: string; by: string; planned: number; packed: number; carried: number; back: number }

export type PlanPromise = { codes: string[]; by: string; who: string; note: string; at: string; noted: string }

export type PlanState = {
  /** The open month, "2026-12". */
  open: string
  /** When the open month began, ISO; packed pieces count from here. */
  openedAt: string | null
  defaults: { target: number; buffer: number }
  months: Record<string, MonthPlan>
  promises: Record<string, PlanPromise>
  later: Record<string, { reason: string; at: string }>
  /** Taken out of a shared month: asked about again in Decide first. */
  took: Record<string, { from: string; at: string; why?: string }>
  /** Orders not on the sheet, added from Confirmed Orders or Old Orders ClickUp; the sheet takes over once it lists them. */
  added: Record<string, AddedOrder>
}

export type AddedLine = { code: string; item: string; ordered: number; rate: number }
export type AddedOrder = { source: 'confirmed' | 'clickup'; client: string; agent: string; at: string; by: string; lines: AddedLine[] }

export const DEFAULT_TARGET = 17_500_000
export const DEFAULT_BUFFER = 2_000_000

// ── Months ────────────────────────────────────────────────────────────────────

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

export const monthKey = (isoDate: string) => isoDate.slice(0, 7)
export function addMonths(key: string, n: number): string {
  const [y, m] = key.split('-').map(Number)
  const t = y * 12 + (m - 1) + n
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`
}
export const monthName = (key: string) => MONTHS[Number(key.slice(5, 7)) - 1] ?? key
export const monthShort = (key: string) => monthName(key).slice(0, 3)

/** The open month, the next, and the one after (which holds the next month's buffer). */
export const windowOf = (s: PlanState) => [s.open, addMonths(s.open, 1), addMonths(s.open, 2)]

export function emptyMonth(s: Pick<PlanState, 'defaults'>): MonthPlan {
  return { target: s.defaults.target, buffer: s.defaults.buffer, sharedAt: null, sharedBy: null, shared: null, pr: [], bu: [], alloc: {}, from: {}, log: [], dates: {} }
}

export function newState(openMonth: string, openedAt: string | null): PlanState {
  return { open: openMonth, openedAt, defaults: { target: DEFAULT_TARGET, buffer: DEFAULT_BUFFER }, months: {}, promises: {}, later: {}, took: {}, added: {} }
}

/** A stored state made whole: missing months and fields filled, the window present. */
export function normalise(raw: unknown, today: string): PlanState {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<PlanState>
  const s: PlanState = {
    open: typeof r.open === 'string' && /^\d{4}-\d{2}$/.test(r.open) ? r.open : monthKey(today),
    openedAt: typeof r.openedAt === 'string' ? r.openedAt : null,
    defaults: { target: r.defaults?.target ?? DEFAULT_TARGET, buffer: r.defaults?.buffer ?? DEFAULT_BUFFER },
    months: { ...(r.months ?? {}) },
    promises: { ...(r.promises ?? {}) },
    later: { ...(r.later ?? {}) },
    took: { ...(r.took ?? {}) },
    added: { ...(r.added ?? {}) },
  }
  for (const k of windowOf(s)) s.months[k] = { ...emptyMonth(s), ...(s.months[k] ?? {}) }
  return s
}

/** A deep enough copy to edit: months, their lists and allocations. */
export function draftOf(s: PlanState): PlanState {
  return {
    ...s,
    defaults: { ...s.defaults },
    promises: { ...s.promises },
    later: { ...s.later },
    took: { ...s.took },
    added: { ...s.added },
    months: Object.fromEntries(Object.entries(s.months).map(([k, m]) => [k, {
      ...m, pr: [...m.pr], bu: [...m.bu], from: { ...m.from }, log: [...m.log], dates: { ...m.dates },
      alloc: Object.fromEntries(Object.entries(m.alloc).map(([id, a]) => [id, { p: { ...a.p }, b: { ...a.b } }])),
    }])),
  }
}

// ── The catalogue: orders and products from the sheets ───────────────────────

export type Line = SheetLine & {
  /** Pieces packed since the open month began. */
  k: number
  /** Pieces in play: still to pack, plus those packed this month. */
  t: number
  ready: boolean
  notAligned: boolean
  gone: boolean
}
export type Order = SheetOrder & { lines: Line[]; gone: boolean; /** Not on the sheet: added by search, packing not known. */ added?: AddedOrder['source'] }
export type Catalogue = Map<string, Order>

/**
 * Orders from the newest sheet; then orders added by search that it does not
 * list (nothing packed as far as the plan knows); then those the sheet no longer
 * lists (as last seen: nothing left to pack). startPacked: pieces packed when the
 * open month began.
 */
export function buildCatalogue(sheet: SheetData | null, gone: SheetData | null, startPacked: Record<string, number>, added: Record<string, AddedOrder> = {}): Catalogue {
  const out: Catalogue = new Map()
  const take = new Set<string>()
  const add = (orders: SheetOrder[], lines: SheetLine[], isGone: boolean) => {
    for (const o of orders) if (!out.has(o.no)) out.set(o.no, { ...o, lines: [], gone: isGone })
    for (const l of lines) {
      if (take.has(l.no)) continue
      let o = out.get(l.no)
      if (!o) { o = { no: l.no, client: '', agent: '', urgent: false, packing: '', lines: [], gone: isGone }; out.set(l.no, o) }
      if (o.lines.some(x => x.code === l.code)) continue
      const packedNow = isGone ? Math.max(l.packed, l.ordered) : l.packed
      const toPack = isGone ? 0 : l.toPack
      const k = Math.max(0, packedNow - (startPacked[l.code] ?? packedNow))
      const w = workState(l.wood).state, m = workState(l.metal).state
      o.lines.push({ ...l, toPack, k, t: toPack + k, ready: w !== 'making' && w !== 'not_aligned' && m !== 'making' && m !== 'not_aligned', notAligned: w === 'not_aligned' || m === 'not_aligned', gone: isGone })
    }
  }
  if (sheet) add(sheet.orders, sheet.lines, false)
  for (const [no, a] of Object.entries(added)) {
    if (out.has(no)) continue
    take.add(no)
    out.set(no, {
      no, client: a.client, agent: agentOf(a.agent), urgent: false, packing: '', gone: false, added: a.source,
      lines: a.lines.map(l => ({ ...l, no, packed: 0, toPack: l.ordered, urgent: false, wood: '', metal: '', k: 0, t: l.ordered, ready: false, notAligned: false, gone: false })),
    })
  }
  if (gone) add(gone.orders, gone.lines, true)
  return out
}

/**
 * Once the sheet lists an order that was added by search, the sheet takes over:
 * the added copy goes, and if planned pieces had codes the sheet does not use
 * (so they drop out of the plan), the order is asked about again in Decide first.
 * Call before sync, with the catalogue built from this state.
 */
export function absorb(s: PlanState, cat: Catalogue, ms: string[], at: string) {
  for (const id of Object.keys(s.added)) {
    const o = cat.get(id)
    if (!o || o.added) continue
    const codes = new Set(o.lines.map(l => l.code))
    const lost = ms.find(k => Object.keys(s.months[k]?.alloc[id]?.p ?? {}).some(c => !codes.has(c)))
    if (lost) s.took[id] = { from: lost, at, why: 'Now on the sheet, items changed' }
    delete s.added[id]
  }
}

/** Takes an order added by search out of the plan altogether. */
export function removeAdded(s: PlanState, id: string) {
  for (const P of Object.values(s.months)) {
    delete P.alloc[id]
    delete P.from[id]
    P.pr = P.pr.filter(x => x !== id)
    P.bu = P.bu.filter(x => x !== id)
  }
  delete s.added[id]
  delete s.later[id]
  delete s.took[id]
  delete s.promises[id]
}

// ── Orders found by search (dispatch_plan_find_orders, migration 20271031000000) ──

export type FoundLine = { code: string; row: number; item: string; qty: number | null; rate: number | null; sent: number }
export type Found = { source: AddedOrder['source']; no: string; client: string; agent: string; status: string; state: string | null; lines: FoundLine[] }

/**
 * What a found order adds to the plan: each product with pieces left (ordered
 * less dispatched), its rate before GST and a code the sheet would use, so a
 * later sheet matches ("487-B001" and "B1" become "487-BE0001"; a code that is not
 * a B number, or used twice, becomes "487-R<row>"). Empty when nothing is left.
 */
export function addedLinesOf(f: Found): AddedLine[] {
  const out: AddedLine[] = [], seen = new Set<string>()
  for (const l of f.lines) {
    const left = Math.round((Number(l.qty) || 0) - (Number(l.sent) || 0))
    // No rate in the Excel: the pieces still need packing, counted at ₹0.
    const rate = l.rate == null ? 0 : Number(l.rate)
    if (left <= 0 || !Number.isFinite(rate) || rate < 0) continue
    const b = /B(?:E)?\s*0*(\d{1,6})\s*$/i.exec(l.code)
    let code = b ? `${f.no}-BE${b[1].padStart(4, '0')}` : `${f.no}-R${l.row}`
    if (seen.has(code)) code = `${f.no}-R${l.row}`
    if (seen.has(code)) continue
    seen.add(code)
    out.push({ code, item: (l.item || code).slice(0, 200), ordered: left, rate: Math.round(rate * 100) / 100 })
  }
  // shortcut: an order of more than 400 products is cut at 400; raise it if one ever needs more.
  return out.slice(0, 400)
}

// ── Pieces ────────────────────────────────────────────────────────────────────

/** Lane: 'w' = not planned; `${i}p` = month i's list; `${i}b` = month i's buffer (i is 0 or 1 in the window). */
export type Lane = 'w' | `${0 | 1}p` | `${0 | 1}b`

export type Pieces = { k: number; p: number[]; b: number[]; free: number }

export function piecesOf(s: PlanState, ms: string[], id: string, l: Line): Pieces {
  const at = (i: number, w: 'p' | 'b') => s.months[ms[i]]?.alloc[id]?.[w][l.code] ?? 0
  const p = ms.map((_, i) => at(i, 'p')), b = ms.map((_, i) => at(i, 'b'))
  return { k: l.k, p, b, free: Math.max(0, l.t - Math.max(l.k, p[0]) - p.slice(1).reduce((a, x) => a + x, 0)) }
}

export type Sums = {
  /** Value planned in the month (buffer of the month before included). */
  p: number
  /** Value in the month's buffer (counted in the next month). */
  b: number
  /** Value not planned anywhere. */
  rest: number
  /** Value packed this month (open month only). */
  done: number
  /** Items with pieces planned in the month. */
  items: number
  /** Items with pieces not planned, and of those, ready to pack. */
  restItems: number
  restReady: number
  restNotAligned: number
}

export function sumsOf(s: PlanState, ms: string[], o: Order, i: number): Sums {
  const r: Sums = { p: 0, b: 0, rest: 0, done: 0, items: 0, restItems: 0, restReady: 0, restNotAligned: 0 }
  for (const l of o.lines) {
    const x = piecesOf(s, ms, o.no, l)
    r.p += x.p[i] * l.rate
    r.b += x.b[i] * l.rate
    r.rest += x.free * l.rate
    if (i === 0) r.done += Math.min(x.p[0], x.k) * l.rate
    if (x.p[i]) r.items++
    if (x.free) { r.restItems++; if (l.ready) r.restReady++; if (l.notAligned) r.restNotAligned++ }
  }
  return r
}

const promiseRank = (s: PlanState, id: string) => s.promises[id]?.by ?? '9999'

/** Put an order into a list: a promised order before those promised later and all others. */
function place(s: PlanState, list: string[], id: string, promiseAware: boolean) {
  let i = list.length
  if (promiseAware && s.promises[id]) {
    i = 0
    list.forEach((x, j) => { if (promiseRank(s, x) <= promiseRank(s, id)) i = j + 1 })
  }
  list.splice(i, 0, id)
}

/**
 * Makes the rules true again after any edit: no piece planned twice, a buffer
 * never larger than the next month's plan of it, lists following pieces.
 */
export function sync(s: PlanState, cat: Catalogue, ms: string[]) {
  const ids = new Set<string>(cat.keys())
  for (const k of ms) for (const id of Object.keys(s.months[k].alloc)) ids.add(id)
  for (const id of ids) {
    const o = cat.get(id)
    const n = ms.map((): Alloc => ({ p: {}, b: {} }))
    const v = ms.map(() => 0), w = ms.map(() => 0)
    for (const l of o?.lines ?? []) {
      const x = piecesOf(s, ms, id, l)
      let left = l.t
      x.p.forEach((q, i) => { const y = Math.max(0, Math.min(Math.round(q), left)); x.p[i] = y; left -= i ? y : Math.max(l.k, y) })
      x.b = x.b.map((q, i) => Math.max(0, Math.min(Math.round(q), x.p[i + 1] ?? 0)))
      x.p.forEach((q, i) => { if (q) n[i].p[l.code] = q; if (x.b[i]) n[i].b[l.code] = x.b[i]; v[i] += q; w[i] += x.b[i] })
    }
    ms.forEach((k, i) => {
      const P = s.months[k]
      if (v[i] || w[i]) P.alloc[id] = n[i]; else delete P.alloc[id]
      for (const [key, t] of [['pr', v[i]], ['bu', w[i]]] as const) {
        const at = P[key].indexOf(id)
        if (t > 0 && at < 0) place(s, P[key], id, key === 'pr')
        if (t <= 0 && at >= 0) P[key].splice(at, 1)
      }
      if (!v[i]) delete P.from[id]
      if (!v[i] && !w[i] && P.dates) delete P.dates[id]
    })
  }
}

/**
 * Moves an order's pieces (or only `codes`) from one lane to another.
 * Packed pieces stay in the open month.
 */
export function move(s: PlanState, cat: Catalogue, ms: string[], id: string, src: Lane, dst: Lane, codes?: string[]) {
  const o = cat.get(id)
  if (!o || src === dst) return
  const A = ms.map(k => { const a = s.months[k].alloc[id] ?? { p: {}, b: {} }; return { p: { ...a.p }, b: { ...a.b } } })
  const sm = Number(src[0]), tm = Number(dst[0])
  for (const l of o.lines) {
    const c = l.code
    if (codes && !codes.includes(c)) continue
    const x = piecesOf(s, ms, id, l)
    let n = 0
    if (src === 'w') n = x.free
    else if (src[1] === 'p') { n = x.p[sm] - (sm ? 0 : Math.min(x.p[0], x.k)); A[sm].p[c] = x.p[sm] - n }
    else { n = x.b[sm]; A[sm].b[c] = 0; A[sm + 1].p[c] = x.p[sm + 1] - n }
    if (n <= 0 || dst === 'w') continue
    // Pieces already packed this month are December's whether planned or not, so new ones go on top of them.
    if (dst[1] === 'p') A[tm].p[c] = (tm ? A[tm].p[c] ?? 0 : Math.max(A[0].p[c] ?? 0, l.k)) + n
    else { A[tm + 1].p[c] = (A[tm + 1].p[c] ?? 0) + n; A[tm].b[c] = (A[tm].b[c] ?? 0) + n }
  }
  ms.forEach((k, i) => { s.months[k].alloc[id] = A[i] })
  if (dst !== 'w') { delete s.later[id]; delete s.took[id] }
  // Moved out of a shared month into a later one: it is marked where it came from.
  if (src !== 'w' && src[1] === 'p' && dst[1] === 'p' && tm > sm && s.months[ms[sm]].sharedAt) {
    s.months[ms[tm]].from[id] = s.months[ms[tm]].from[id] ?? monthShort(ms[sm])
  }
  // Taken out of a shared month altogether: asked about again.
  if (src !== 'w' && dst === 'w' && s.months[ms[sm]].sharedAt) s.took[id] = { from: ms[sm], at: new Date().toISOString() }
  sync(s, cat, ms)
}

/** Sets the pieces of each item planned in month i (the order panel). */
export function setPieces(s: PlanState, cat: Catalogue, ms: string[], id: string, i: 0 | 1, pieces: Record<string, number>) {
  const a = s.months[ms[i]].alloc[id] ?? { p: {}, b: {} }
  s.months[ms[i]].alloc[id] = { p: { ...a.p, ...pieces }, b: { ...a.b } }
  sync(s, cat, ms)
}

/** Reorders one list: `id` goes before `beforeId` (or to the end). */
export function reorder(s: PlanState, ms: string[], lane: Exclude<Lane, 'w'>, id: string, beforeId: string | null) {
  const P = s.months[ms[Number(lane[0])]], key = lane[1] === 'p' ? 'pr' : 'bu'
  if (!P[key].includes(id)) return
  const list = P[key].filter(x => x !== id)
  const at = beforeId ? list.indexOf(beforeId) : -1
  list.splice(at < 0 ? list.length : at, 0, id)
  P[key] = list
}

export function describe(s: PlanState, ms: string[], id: string, lane: Lane): string {
  if (lane === 'w') return `${id} taken out of the plan`
  const i = Number(lane[0])
  if (lane[1] === 'p') return `${id} is number ${s.months[ms[i]].pr.indexOf(id) + 1} in ${monthName(ms[i])}`
  return `${id} is in ${monthName(ms[i])}'s buffer, and in ${monthName(ms[i + 1])}'s plan`
}

const signature = (m: MonthPlan) => JSON.stringify([m.pr, m.bu, m.alloc])

/** After an edit: log it in every shared month it changed. */
export function logChanges(before: PlanState, after: PlanState, ms: string[], text: string, at: string, by: string) {
  for (const k of ms.slice(0, 2)) {
    const a = after.months[k], b = before.months[k]
    if (a?.sharedAt && b && signature(a) !== signature(b)) a.log = [{ t: text, at, by }, ...a.log].slice(0, 200)
  }
}

/** Shares month i: viewers now see this copy, and the change log starts again. */
export function shareMonth(s: PlanState, ms: string[], i: 0 | 1, at: string, by: string) {
  const P = s.months[ms[i]]
  P.sharedAt = at
  P.sharedBy = by
  P.shared = JSON.parse(JSON.stringify({ pr: P.pr, bu: P.bu, alloc: P.alloc, from: P.from })) as SharedCopy
  P.log = []
}

/** A viewer's copy of a month: what was last shared. */
export function sharedView(P: MonthPlan): MonthPlan {
  return P.shared ? { ...P, ...P.shared, log: [] } : { ...P, pr: [], bu: [], alloc: {}, from: {}, log: [] }
}

// ── What needs deciding, and a suggested list ────────────────────────────────

export type Decide = { id: string; value: number; why: string; note: string; kind: 'promise' | 'took'; codes?: string[] }

const dayLabel = (iso: string) => {
  const [, m, d] = iso.split('-').map(Number)
  return `${d} ${MONTHS[m - 1]?.slice(0, 3) ?? ''}`
}

/** Promised items not planned yet, and orders taken out of a shared month. Earliest promise first. */
export function decideList(s: PlanState, cat: Catalogue, ms: string[]): Decide[] {
  const out: (Decide & { r: string })[] = []
  for (const o of cat.values()) {
    if (s.later[o.no]) continue
    const pr = s.promises[o.no]
    if (pr) {
      const short = o.lines.filter(l => pr.codes.includes(l.code)).map(l => [l, piecesOf(s, ms, o.no, l).free] as const).filter(x => x[1] > 0)
      if (short.length) {
        out.push({ id: o.no, value: short.reduce((t, [l, n]) => t + n * l.rate, 0), why: `Promised ${dayLabel(pr.by)}, ${short.length} ${short.length === 1 ? 'item' : 'items'}, ${pr.who}`, note: `due ${dayLabel(pr.by)}`, kind: 'promise', codes: pr.codes, r: pr.by })
        continue
      }
    }
    const took = s.took[o.no]
    if (took) {
      const rest = sumsOf(s, ms, o, 0).rest
      if (rest > 0) out.push({ id: o.no, value: rest, why: took.why ?? `Taken out of ${monthName(took.from)}`, note: `from ${monthShort(took.from)}`, kind: 'took', r: '9999' })
    }
  }
  return out.sort((a, b) => a.r.localeCompare(b.r) || b.value - a.value).map(({ r: _r, ...x }) => x)
}

/**
 * A suggested list for month i, whole orders only, within its room: what needs
 * deciding first; then, with the sales of the two months before, whoever is
 * furthest below their fair share; without them, urgent orders, then the readiest.
 */
export function suggest(s: PlanState, cat: Catalogue, ms: string[], i: 0 | 1, sales?: Sales | null): string[] {
  const P = s.months[ms[i]]
  let room = P.target - P.pr.reduce((t, id) => t + (cat.get(id) ? sumsOf(s, ms, cat.get(id)!, i).p : 0), 0)
  const out: string[] = [], taken = new Map<string, number>()
  const take = (id: string, v: number) => { if (v > 0 && v <= room && !out.includes(id)) { out.push(id); taken.set(id, v); room -= v } }
  for (const d of decideList(s, cat, ms)) take(d.id, d.value)
  if (sales?.people.length) return [...out, ...fairPicks(s, cat, ms, i, sales, taken, room)]
  const rest = [...cat.values()].filter(o => !s.later[o.no] && !o.gone).map(o => ({ o, x: sumsOf(s, ms, o, i) })).filter(({ x }) => x.rest > 0)
  rest.sort((a, b) => Number(b.o.urgent) - Number(a.o.urgent)
    || (b.x.restReady / b.x.restItems) - (a.x.restReady / a.x.restItems)
    || b.x.rest - a.x.rest)
  for (const { o, x } of rest) take(o.no, x.rest)
  return out
}

/** The month's buffer total and planned total, in rupees. */
export function monthTotals(s: PlanState, cat: Catalogue, ms: string[], i: number) {
  const P = s.months[ms[i]]
  const val = (ids: string[], f: 'p' | 'b') => ids.reduce((t, id) => { const o = cat.get(id); return t + (o ? sumsOf(s, ms, o, i)[f] : 0) }, 0)
  return { planned: val(P.pr, 'p'), buffer: val(P.bu, 'b') }
}

/**
 * An order's items in month i's list (w 'p') or buffer ('b'), from the sheet: how many,
 * how many are ready to pack (wood and metal done or not needed), how many not aligned,
 * and the value ready to pack now (pieces packed this month left out).
 */
export function readinessOf(s: PlanState, ms: string[], o: Order, i: number, w: 'p' | 'b') {
  const r = { items: 0, ready: 0, notAligned: 0, readyValue: 0 }
  for (const l of o.lines) {
    const x = piecesOf(s, ms, o.no, l), n = w === 'p' ? x.p[i] : x.b[i]
    if (!n) continue
    r.items++
    if (l.notAligned) r.notAligned++
    else if (l.ready) { r.ready++; r.readyValue += (n - (w === 'p' && i === 0 ? Math.min(n, x.k) : 0)) * l.rate }
  }
  return r
}

/** readinessOf in words, for the page and the Excel file. */
export function readinessWords(r: ReturnType<typeof readinessOf>, added: boolean): { t: string; tone: 'ready' | 'notAligned' | 'plain' } {
  if (added) return { t: 'packing not known', tone: 'plain' }
  if (!r.items) return { t: '', tone: 'plain' }
  if (r.ready === r.items) return { t: `all ${r.items} ready`, tone: 'ready' }
  if (r.notAligned) return { t: `${r.notAligned} not aligned`, tone: 'notAligned' }
  return { t: `${r.ready} of ${r.items} ready`, tone: 'plain' }
}

/**
 * Whole or part of an order in month i's list (w 'p') or buffer ('b'): items and value
 * planned there against what is left of the order. Pieces packed this month belong to
 * the open month, so only month 0's list counts them in what is left.
 */
export function scopeOf(s: PlanState, ms: string[], o: Order, i: number, w: 'p' | 'b') {
  const r = { whole: true, items: 0, of: 0, value: 0, total: 0 }
  for (const l of o.lines) {
    const left = w === 'p' && i === 0 ? l.t : l.t - l.k
    if (left <= 0) continue
    const x = piecesOf(s, ms, o.no, l), n = w === 'p' ? x.p[i] : x.b[i]
    r.of++
    r.total += left * l.rate
    if (n) { r.items++; r.value += n * l.rate }
    if (n < left) r.whole = false
  }
  return r
}

/**
 * What a newly read sheet would do to month i before it is saved: the month's planned
 * value now and with the new sheet, and each order whose value changes by ₹1,000 or more
 * (largest drop first). `next` is the catalogue built from the new sheet; the same
 * fitting as on load (absorb, then sync) is done on a copy.
 */
export function sheetPreview(s: PlanState, cat: Catalogue, next: Catalogue, ms: string[], i: number, at: string) {
  const d = draftOf(s)
  absorb(d, next, ms, at)
  sync(d, next, ms)
  const val = (st: PlanState, c: Catalogue, id: string) => { const o = c.get(id); return o ? sumsOf(st, ms, o, i).p : 0 }
  const ids = [...new Set([...s.months[ms[i]].pr, ...d.months[ms[i]].pr])]
  const changes = ids.map(id => ({ id, before: val(s, cat, id), after: val(d, next, id) }))
    .filter(x => Math.abs(x.before - x.after) >= 1000)
    .sort((a, b) => (b.before - b.after) - (a.before - a.after))
  return { before: monthTotals(s, cat, ms, i).planned, after: monthTotals(d, next, ms, i).planned, changes }
}

// ── Track and Close month (piece 2) ──────────────────────────────────────────

export type TrackRow = { id: string; planned: number; packed: number; items: number; itemsDone: number; notAligned: number }
export type Track = { list: TrackRow[]; buffer: TrackRow[]; planned: number; packed: number; bufferPacked: number; outside: number }

/**
 * The open month so far, from the sheets: each order of its list and its buffer,
 * what is planned and what is packed. Packed pieces fill the list first, then the
 * buffer; the rest were packed outside the plan.
 */
export function trackOf(s: PlanState, cat: Catalogue, ms: string[]): Track {
  const P = s.months[ms[0]]
  const rows = (ids: string[], w: 'p' | 'b') => ids.flatMap(id => {
    const o = cat.get(id)
    if (!o) return []
    const r: TrackRow = { id, planned: 0, packed: 0, items: 0, itemsDone: 0, notAligned: 0 }
    for (const l of o.lines) {
      const x = piecesOf(s, ms, id, l), want = w === 'p' ? x.p[0] : x.b[0]
      if (!want) continue
      const got = w === 'p' ? Math.min(want, x.k) : Math.min(want, Math.max(0, x.k - x.p[0]))
      r.planned += want * l.rate
      r.packed += got * l.rate
      r.items++
      if (got >= want) r.itemsDone++
      else if (l.notAligned) r.notAligned++
    }
    return r.items ? [r] : []
  })
  const list = rows(P.pr, 'p'), buffer = rows(P.bu, 'b')
  let outside = 0
  for (const o of cat.values()) for (const l of o.lines) {
    const x = piecesOf(s, ms, o.no, l)
    outside += Math.max(0, x.k - x.p[0] - x.b[0]) * l.rate
  }
  const sum = (r: TrackRow[], f: 'planned' | 'packed') => r.reduce((t, x) => t + x[f], 0)
  return { list, buffer, planned: sum(list, 'planned'), packed: sum(list, 'packed'), bufferPacked: sum(buffer, 'packed'), outside }
}

export const CLOSE_REASONS = ['Material not ready', 'Factory was behind', 'Client not ready', 'Payment pending', 'No reason noted'] as const
export type CloseReason = (typeof CLOSE_REASONS)[number]

/** What is left of the open month's list: the pieces not packed, per order, in list order. */
export function leftOf(s: PlanState, cat: Catalogue, ms: string[]): { id: string; value: number; pieces: Record<string, number> }[] {
  return s.months[ms[0]].pr.flatMap(id => {
    const o = cat.get(id)
    if (!o) return []
    const pieces: Record<string, number> = {}
    let value = 0
    for (const l of o.lines) {
      const x = piecesOf(s, ms, id, l), n = x.p[0] - Math.min(x.p[0], x.k)
      if (n > 0) { pieces[l.code] = n; value += n * l.rate }
    }
    return value > 0 ? [{ id, value, pieces }] : []
  })
}

/**
 * Closes the open month. What is left of a carried order (one with a reason)
 * goes to the top of the next month, marked where it came from and why; the
 * rest goes back to Not planned and is asked about again in Decide first. The
 * next month opens now, so pieces packed from now on count in it.
 *
 * Does not sync: the catalogue's packed counts belong to the month just closed.
 * The caller saves and reads the plan again, which counts packing from `at`.
 */
export function closeMonth(s: PlanState, cat: Catalogue, ms: string[], carry: Record<string, CloseReason>, at: string, by: string) {
  const [m0, m1] = ms, P0 = s.months[m0], P1 = s.months[m1]
  const left = leftOf(s, cat, ms), t = trackOf(s, cat, ms)
  const carried: string[] = []
  for (const x of left) {
    if (!carry[x.id]) { s.took[x.id] = { from: m0, at }; continue }
    const a = P1.alloc[x.id] ?? { p: {}, b: {} }, p = { ...a.p }
    for (const [c, n] of Object.entries(x.pieces)) p[c] = (p[c] ?? 0) + n
    P1.alloc[x.id] = { p, b: { ...a.b } }
    delete s.took[x.id]
    P1.from[x.id] = carry[x.id] === 'No reason noted' ? monthShort(m0) : `${monthShort(m0)}, ${carry[x.id].toLowerCase()}`
    carried.push(x.id)
  }
  P1.pr = [...carried, ...P1.pr.filter(id => !carried.includes(id))]
  if (P1.sharedAt && carried.length) {
    P1.log = [{ t: `${carried.length} ${carried.length === 1 ? 'order' : 'orders'} carried from ${monthName(m0)}: ${carried.join(', ')}`, at, by }, ...P1.log].slice(0, 200)
  }
  P0.closed = { at, by, planned: t.planned, packed: t.packed, carried: carried.length, back: left.length - carried.length }
  P0.log = []
  P0.shared = null
  s.open = m1
  s.openedAt = at
  for (const k of windowOf(s)) s.months[k] = s.months[k] ?? emptyMonth(s)
}

/** The open month has ended (IST date `today`) and waits to be closed. */
export const monthEnded = (s: PlanState, today: string) => monthKey(today) > s.open

// ── Fair share (piece 3) ─────────────────────────────────────────────────────

/** dispatch_plan_sales: each salesperson's Confirmed Orders (Product Value) in the two months before a plan month. */
export type Sales = {
  from: string
  to: string
  people: { name: string; value: number; orders: number }[]
  unassigned: { value: number; orders: number }
  noValue: number
}

export type FairStatus = 'fair' | 'short' | 'over' | 'none'
export type Waiting = { id: string; value: number }
export type FairRow = {
  /** The sheet's word for them (a first name): how an order on the plan names its salesperson. */
  agent: string
  name: string
  sales: number
  fair: number
  planned: number
  /** Their orders in the month's list, and their whole orders waiting in Not planned. */
  os: Waiting[]
  wait: Waiting[]
  status: FairStatus
  /** The whole waiting order that brings them closest to their share. */
  add: Waiting | null
}
export type Fair = { rate: number; total: number; planned: number; rows: FairRow[] }

/** "Mohit Sharma" → "Mohit", the way the pending sheet writes a salesperson. */
export const agentOf = (name: string) => {
  const w = name.trim().split(/\s+/)[0] ?? ''
  return w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : ''
}

/** Below 90% of the share: the whole order that lands closest to it, unless every one overshoots by more than the gap. */
function nearest(fair: number, planned: number, wait: Waiting[]): Waiting | null {
  if (planned >= fair * 0.9) return null
  let best: Waiting | null = null, bestGap = Infinity
  for (const x of wait) {
    const g = Math.abs(fair - planned - x.value)
    if ((g < fair - planned || planned < 1) && g < bestGap) { best = x; bestGap = g }
  }
  return best
}

/**
 * Fair share of month i (owner, 16 Dec 2026): each salesperson's share of the
 * month's target is their share of all sales in the two months before; whole orders only.
 * Fair = within 10% of the share, or no whole order would bring them closer.
 * Each month stands alone: nothing is carried over (owner).
 */
export function fairShare(s: PlanState, cat: Catalogue, ms: string[], i: 0 | 1, sales: Sales): Fair {
  const P = s.months[ms[i]]
  const total = sales.people.reduce((t, p) => t + p.value, 0)
  const rate = total > 0 ? P.target / total : 0
  const by = new Map<string, FairRow>()
  const get = (agent: string, name: string) => {
    let r = by.get(agent)
    if (!r) { r = { agent, name, sales: 0, fair: 0, planned: 0, os: [], wait: [], status: 'fair', add: null }; by.set(agent, r) }
    return r
  }
  // shortcut: two salespeople with the same first name share one row, as the sheet cannot tell them apart.
  for (const p of sales.people) { const r = get(agentOf(p.name), p.name); r.sales += p.value; r.fair = r.sales * rate }
  let planned = 0
  for (const id of P.pr) {
    const o = cat.get(id)
    if (!o) continue
    const v = sumsOf(s, ms, o, i).p
    planned += v
    if (o.agent && v > 0) { const r = get(o.agent, o.agent); r.planned += v; r.os.push({ id, value: v }) }
  }
  for (const o of cat.values()) {
    const r = by.get(o.agent)
    if (!r || o.gone || s.later[o.no] || P.pr.includes(o.no)) continue
    const v = sumsOf(s, ms, o, i).rest
    if (v > 0) r.wait.push({ id: o.no, value: v })
  }
  const rows = [...by.values()]
  for (const r of rows) {
    const g = r.planned - r.fair
    r.add = nearest(r.fair, r.planned, r.wait)
    r.status = g > r.fair * 0.1 && r.os.some(x => Math.abs(g - x.value) < g - 1) ? 'over'
      : r.add ? 'short'
      : g < 0 && !r.wait.length && -g > r.fair * 0.15 ? 'none'
      : 'fair'
  }
  rows.sort((a, b) => b.sales - a.sales || b.planned - a.planned || a.agent.localeCompare(b.agent))
  return { rate, total, planned, rows }
}

/** After what must be decided: whoever is furthest below their share gets the whole order that brings them closest. */
function fairPicks(s: PlanState, cat: Catalogue, ms: string[], i: 0 | 1, sales: Sales, taken: Map<string, number>, room: number): string[] {
  const rows = fairShare(s, cat, ms, i, sales).rows.filter(r => r.fair > 0)
  for (const [id, v] of taken) { const r = rows.find(x => x.agent === cat.get(id)?.agent); if (r) r.planned += v }
  const out: string[] = []
  for (;;) {
    let best: { r: FairRow; c: Waiting; need: number } | null = null
    for (const r of rows) {
      const c = nearest(r.fair, r.planned, r.wait.filter(x => x.value <= room && !taken.has(x.id) && !out.includes(x.id)))
      const need = (r.fair - r.planned) / r.fair
      if (c && (!best || need > best.need)) best = { r, c, need }
    }
    if (!best) return out
    out.push(best.c.id); best.r.planned += best.c.value; room -= best.c.value
  }
}

// ── Checks the tests and the save path rely on ───────────────────────────────

/** Empty when every rule holds; otherwise what is wrong. */
export function problems(s: PlanState, cat: Catalogue, ms: string[]): string[] {
  const bad: string[] = []
  for (const o of cat.values()) {
    for (const l of o.lines) {
      const x = piecesOf(s, ms, o.no, l)
      const used = Math.max(x.k, x.p[0]) + x.p.slice(1).reduce((a, q) => a + q, 0) + x.free
      if (used !== l.t) bad.push(`${l.code}: ${used} of ${l.t} pieces accounted for`)
      x.p.forEach(q => { if (q < 0) bad.push(`${l.code}: negative`) })
      x.b.forEach((q, i) => { if (q > (x.p[i + 1] ?? 0)) bad.push(`${l.code}: buffer of ${ms[i]} larger than ${ms[i + 1]}`) })
    }
    ms.forEach((k, i) => {
      const P = s.months[k], has = (w: 'p' | 'b') => o.lines.some(l => (P.alloc[o.no]?.[w][l.code] ?? 0) > 0)
      if (P.pr.includes(o.no) !== has('p')) bad.push(`${o.no}: list of ${k}`)
      if (P.bu.includes(o.no) !== has('b')) bad.push(`${o.no}: buffer of ${k}`)
      if (new Set(P.pr).size !== P.pr.length) bad.push(`${k}: an order twice`)
      void i
    })
  }
  return bad
}

/** Indian money words the page uses: ₹83.7 L, ₹1.75 Cr. */
export function money(v: number): string {
  const a = Math.abs(v), sign = v < 0 ? '−' : ''
  if (a >= 1e7) return `${sign}₹${(a / 1e7).toFixed(2)} Cr`
  if (a >= 1e5) return `${sign}₹${(a / 1e5).toFixed(1)} L`
  if (a < 1) return '₹0'
  return `${sign}₹${Math.round(a).toLocaleString('en-IN')}`
}
