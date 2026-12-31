// The client's fabric and finish approvals of an Order (owner, 25 Dec 2026, design version 2; 20271067000000). Pure: the words, whose turn
// each finish is, what the PI already says, the client's view and the A4 pages. The rules themselves are the database's (order_finish_*).

import { effectiveFinish, finishFamily, finishIsDone, type FabricFinishLine } from './fabricFinishCost'
import { formatOrderProductCode, formatPiLineCode } from './orderProductCodes'

export type Material = 'wood' | 'metal' | 'fabric' | 'marble' | 'rope' | 'wicker'
export type OptionSource = 'standard' | 'library' | 'stock' | 'custom' | 'client'
export type FinishState = 'draft' | 'ready' | 'ops_check' | 'with_client' | 'change' | 'sample' | 'ops_problem' | 'reopen' | 'approved'
/** How a standard shade feels, beside its colour (20271069000000). */
export type FinishType = 'gloss' | 'satin' | 'matt' | 'texture' | 'structure' | 'metallic'
export type FinishOption = { source: OptionSource; name: string; code?: string; finish?: FinishType; image_path?: string; ref?: string; ops_ok?: boolean }

export type FinishItem = {
  id: string; item_sequence: string; material: Material; part: string; options: FinishOption[]; picked: number | null; state: FinishState
  resume: 'ready' | 'approved'; sales_note: string | null; client_ok: boolean; client_note: string | null; client_photo: string | null
  ops_note: string | null; ops_option: FinishOption | null; previous: FinishOption | null
  approved_at: string | null; approved_name: string | null; proof_path: string | null; approved_qty: number | null
  received_at: string | null; received_metres: number | null; updated_at: string
  /** 20271087000000: the client buys and sends this material themselves. */
  client_supplies_at?: string | null
  /** 20271070000000: a client's question and its answer; a change asked after signing (and Sales' no); what the choice does to price or delivery. */
  question: string | null; answer: string | null; wish: string | null; wish_photo: string | null; wish_answer: string | null; terms: string | null
}
export type FinishProduct = { seq: string; name: string | null; code: string | null; qty: number | null }
export type FinishEvent = {
  item_id: string | null; who: 'sales' | 'client' | 'operations'; text: string; at: string; name: string | null
  /** What the words cannot show. Absent on events from before 20271070000000. */
  data?: { kind: string; options?: FinishOption[]; note?: string; photo?: string; terms?: string } | null
}
export type FinishSignature = { name: string; at: string; issue: number; proof_path: string | null; recorded_by: string | null }
export type FinishRead = {
  can_sales: boolean; can_ops: boolean; complete: boolean
  sheet: null | {
    token: string | null; link_on: boolean; issue: number; reply_by: string | null; sent_at: string | null; opened_at: string | null
    reminded_at: string | null; no_finish: string[]; accepted_at: string | null; accepted_by: string | null
  }
  order: { id: string | null; number: string | null; client: string | null; salesperson: string | null }
  products: FinishProduct[]; items: FinishItem[]; signatures: FinishSignature[]; events: FinishEvent[]
}

export const MATERIALS: readonly Material[] = ['wood', 'metal', 'fabric', 'marble', 'rope', 'wicker']
export const MATERIAL_LABEL: Record<Material, string> = { wood: 'Wood finish', metal: 'Metal finish', fabric: 'Fabric', marble: 'Marble', rope: 'Rope', wicker: 'Wicker' }
export const CLIENT_SENDS = 'Client is sending this'
/** The fabric is the client's to choose and send (20271093000000): it holds nothing up, and BOE neither buys nor charges for it. */
export const CLIENT_CHOOSES = 'Client will choose and send it'
export const clientChooses = (i: { material: Material; options: readonly FinishOption[]; client_supplies_at?: string | null; client_supplies?: boolean }): boolean =>
  i.material === 'fabric' && i.options.length === 0 && !!(i.client_supplies_at || i.client_supplies)
export const YOU_SEND = 'You are sending this material'
export const SOURCE_LABEL: Record<OptionSource, string> = {
  standard: 'BOE standard', library: 'BOE standard', stock: 'BOE fabric stock', custom: 'Custom', client: 'Client’s own fabric',
}
export const FINISH_TYPES: readonly FinishType[] = ['gloss', 'satin', 'matt', 'texture', 'structure', 'metallic']
export const FINISH_TYPE_LABEL: Record<FinishType, string> = { gloss: 'Gloss', satin: 'Satin', matt: 'Matt', texture: 'Textured', structure: 'Structure', metallic: 'Metallic' }
export const FINISH_TYPE_HINT: Record<FinishType, string> = {
  gloss: 'Shiny, with clear reflections', satin: 'Soft, low shine', matt: 'Flat, no shine', texture: 'Raised grain you can feel', structure: 'Fine grain', metallic: 'Metal flakes, antique or hammertone',
}
export const FULL = 'Full product'
/** The parts offered as buttons; any other part is typed. */
export const PARTS: Record<Material, readonly string[]> = {
  fabric: ['Seat', 'Back', 'Arms', 'Removable cushion', 'Piping'],
  wood: ['Frame', 'Legs', 'Top'], metal: ['Frame', 'Legs', 'Base'], marble: ['Top', 'Border'], rope: ['Seat', 'Back', 'Arms'], wicker: ['Seat', 'Back', 'Arms'],
}
export const ALL_APPROVED = 'All fabric and finish approvals have been given by the client'

export type Turn = 'sales' | 'client' | 'ops' | 'done'
const TURN: Record<FinishState, Turn> = {
  draft: 'sales', ready: 'sales', change: 'sales', sample: 'sales', ops_problem: 'sales', ops_check: 'ops', reopen: 'ops', with_client: 'client', approved: 'done',
}
export const turnOf = (i: Pick<FinishItem, 'state' | 'material' | 'options' | 'client_supplies_at'>): Turn => clientChooses(i) ? 'done' : TURN[i.state]

export function stateText(i: Pick<FinishItem, 'state' | 'material' | 'options' | 'client_ok' | 'client_supplies_at'>): string {
  if (clientChooses(i)) return CLIENT_CHOOSES
  switch (i.state) {
    case 'draft': return 'Not chosen yet'
    case 'ready': return 'Ready to send'
    case 'ops_check': return 'Operations is checking'
    case 'with_client': return i.client_ok ? 'Client agreed, not signed yet' : i.options.length > 1 ? `Client picks from ${i.options.length} options` : 'Client to approve'
    case 'change': return 'Client wants a change'
    case 'sample': return 'Client wants a real sample'
    case 'ops_problem': return 'Operations raised a problem'
    case 'reopen': return 'Operations to allow the change'
    case 'approved': return 'Approved'
  }
}

/** The shade a finish stands for now: the picked one, else the first. */
export const shownOption = (i: { options: FinishOption[]; picked: number | null }): FinishOption | undefined => i.options[i.picked ?? 0]
export const LETTERS = ['A', 'B', 'C'] as const
/** "Acacia Walnut", or "A Olive, or B Forest" while the client still picks. */
export const optionNames = (i: { options: FinishOption[]; picked: number | null }): string =>
  i.options.length > 1 && i.picked === null ? i.options.map((o, n) => `${LETTERS[n]}: ${o.name}`).join(' or ') : shownOption(i)?.name ?? 'Not chosen yet'
export const optionCodes = (i: { options: FinishOption[]; picked: number | null }): string =>
  (i.options.length > 1 && i.picked === null ? i.options : [shownOption(i)]).flatMap(o => (o?.code ? [o.code] : [])).join(', ')
/** "Satin finish"; each option's own while the client still picks between different ones. */
export const optionFinish = (i: { options: FinishOption[]; picked: number | null }): string => {
  const kinds = [...new Set((i.options.length > 1 && i.picked === null ? i.options : [shownOption(i)]).flatMap(o => (o?.finish ? [FINISH_TYPE_LABEL[o.finish]] : [])))]
  return kinds.length ? `${kinds.join(' or ')} finish` : ''
}
/** The shades that can be shown on a chair: BOE's own metal and rope, whose picture is only the shade. */
export const hasChair = (material: Material): boolean => material === 'metal' || material === 'rope'
export const onChair = (material: Material, o: FinishOption | undefined): boolean => hasChair(material) && o?.source === 'standard' && !!o.image_path

/** More pieces than the client approved for, on a fabric that can run out: Operations looks again. */
export const needsStockCheck = (i: FinishItem, qty: number | null): boolean =>
  i.state === 'approved' && i.approved_qty !== null && (qty ?? 0) > i.approved_qty && (i.client_supplies_at ? ['client'] : ['stock', 'client']).includes(shownOption(i)?.source ?? '')

/** Something here waits for Operations' answer. */
export const opsMustAnswer = (i: FinishItem, qty: number | null): boolean => i.state === 'ops_check' || i.state === 'reopen' || needsStockCheck(i, qty)
/** The client's own material, not at BOE yet. */
export const toReceive = (i: FinishItem): boolean =>
  !i.received_at && (!!i.client_supplies_at || i.options.some(o => o.source === 'client')) && (i.state === 'approved' || i.state === 'ops_check' || clientChooses(i))
/** Nothing to answer, only the client's material still to arrive (owner, 31 Dec 2026): listed on its own, never counted as an approval. */
export const onlyToReceive = (i: FinishItem, qty: number | null): boolean => toReceive(i) && !opsMustAnswer(i, qty)

/** The client waits for Sales' words on it: a question, or a change asked after signing. */
export const asksSales = (i: Pick<FinishItem, 'state' | 'question' | 'answer' | 'wish'>): boolean => (i.state === 'with_client' && !!i.question && !i.answer) || (i.state === 'approved' && !!i.wish)

/** The state in two or three words, for a narrow column. */
export function shortState(i: Pick<FinishItem, 'state' | 'material' | 'options' | 'client_ok' | 'question' | 'answer' | 'wish' | 'client_supplies_at'>): string {
  if (clientChooses(i)) return 'Client will choose'
  if (asksSales(i)) return i.state === 'approved' ? 'Asks to change' : 'Asks a question'
  switch (i.state) {
    case 'with_client': return i.client_ok ? 'Yes, not signed' : 'With client'
    case 'change': return 'Change asked'
    case 'sample': return 'Sample asked'
    case 'ops_check': case 'reopen': return 'With Operations'
    case 'ops_problem': return 'Problem raised'
    case 'draft': return 'To choose'
    default: return stateText(i)
  }
}

// ── Rounds ────────────────────────────────────────────────────────────────────

/** One time the client was shown this choice, and what was said after it. `options` is null for a round from before pictures were kept. */
export type Round = { n: number; at: string | null; options: FinishOption[] | null; name: string; note: string | null; terms: string | null; said: FinishEvent[] }
/** Newest first. Round 0 is what happened before anything was sent. */
export function roundsOf(events: readonly FinishEvent[], itemId: string): Round[] {
  const out: Round[] = []
  let chose = ''
  for (const e of events.filter(x => x.item_id === itemId).slice().reverse()) {
    if (e.data?.kind === 'sent' || e.text.startsWith('Sent to the client, issue ')) {
      const options = e.data?.options ?? null
      out.push({ n: out.filter(r => r.n).length + 1, at: e.at, options, name: options?.map(o => o.name).join(' or ') || chose, note: e.data?.note ?? null, terms: e.data?.terms ?? null, said: [] })
    } else {
      if (e.text.startsWith('Chose ')) chose = e.text.slice(6)
      if (!out.length) out.push({ n: 0, at: null, options: null, name: '', note: null, terms: null, said: [] })
      out[out.length - 1].said.push(e)
    }
  }
  return out.reverse()
}
export const roundNo = (events: readonly FinishEvent[], itemId: string): number => roundsOf(events, itemId)[0]?.n ?? 0

export type Counts = Record<Turn, number> & { total: number; ready: number; noneYet: FinishProduct[] }
export function countsOf(r: Pick<FinishRead, 'items' | 'products' | 'sheet'>): Counts {
  const c: Counts = { sales: 0, client: 0, ops: 0, done: 0, total: r.items.length, ready: 0, noneYet: [] }
  for (const i of r.items) { c[turnOf(i)] += 1; if (i.state === 'ready') c.ready += 1 }
  c.noneYet = r.products.filter(p => !r.sheet?.no_finish.includes(p.seq) && !r.items.some(i => i.item_sequence === p.seq))
  return c
}
/** Whom a product waits for, for finding it in a long Order. A product can wait for two at once: its fabric with the client, its metal with Sales. */
export const STAGES = ['none', 'sales', 'ops', 'client', 'approved'] as const
export type ProductStage = (typeof STAGES)[number]
export const STAGE_LABEL: Record<ProductStage, string> = { none: 'Still to choose', sales: 'With Sales', ops: 'With Operations', client: 'With client', approved: 'Approved' }
export function productStages(r: Pick<FinishRead, 'items' | 'sheet'>, seq: string): ProductStage[] {
  const items = r.items.filter(i => i.item_sequence === seq)
  if (!items.length) return [r.sheet?.no_finish.includes(seq) ? 'approved' : 'none']
  const waits = (t: Turn) => items.some(i => i.options.length > 0 && turnOf(i) === t)
  return STAGES.filter(x => x === 'none' ? items.some(i => !i.options.length && !clientChooses(i)) : x === 'approved' ? items.every(i => turnOf(i) === 'done') : waits(x) || (x === 'sales' && items.some(asksSales)))
}
export const isProduct = (p: FinishProduct, q: string) => `${p.name ?? ''} ${p.code ?? ''}`.toLowerCase().includes(q.trim().toLowerCase())

/** What the Approvals tab counts: finishes not approved, and products with nothing chosen. */
export const openCount = (r: FinishRead): number => { const c = countsOf(r); return c.total - c.done + c.noneYet.length + r.items.filter(i => i.state === 'approved' && i.wish).length }

// ── Saving ────────────────────────────────────────────────────────────────────

export type ItemDraft = { id?: string; material: Material; part: string; options: FinishOption[]; note: string; /** Only when it changes. */ client_sends?: boolean }
export type ProductDraft = { seq: string; items: ItemDraft[]; no_finish?: boolean }
export const draftsOf = (items: readonly FinishItem[], seq: string): ItemDraft[] =>
  items.filter(i => i.item_sequence === seq).map(i => ({ id: i.id, material: i.material, part: i.part, options: i.options, note: i.sales_note ?? '' }))

/** "Seat", "Fabric", "Marble/Rope": the material and the part a PI heading means, or null when it cannot be told. */
export function headingMeans(heading: string): { material: Material; part: string } | null {
  const h = heading.replace(/\s+/g, ' ').trim()
  const material: Material | null = /wicker|cane|rattan/i.test(h) ? 'wicker' : /rope/i.test(h) && !/marble/i.test(h) ? 'rope'
    : ({ fabric: 'fabric', wood: 'wood', metal: 'metal', marble: 'marble', other: null } as const)[finishFamily(h)]
  if (!material) return null
  const area = /\b(seat|back|arms?|piping|cushions?)\b/i.exec(h)?.[1]?.toLowerCase()
  const part = !area ? FULL : area.startsWith('arm') ? 'Arms' : area.startsWith('cushion') ? 'Removable cushion' : area[0].toUpperCase() + area.slice(1)
  return { material, part }
}

/**
 * The first fill, from what the PI's own sheet says: one finish per heading. A choice with a picture is ready to use; one that is only typed
 * comes in empty (the client approves from a picture), and its words are shown as a hint.
 */
export function draftsFromPi(lines: readonly FabricFinishLine[], seqs: ReadonlySet<string>): ProductDraft[] {
  return lines.filter(l => seqs.has(l.itemSequence)).flatMap(l => {
    const items: ItemDraft[] = []
    for (const { entry } of effectiveFinish(l)) {
      const m = headingMeans(entry.heading)
      if (!m || /^(n\/?a|not applicable)$/i.test(entry.value.trim()) || (!finishIsDone(entry.value) && !entry.imagePath)) continue
      if (items.some(i => i.material === m.material && i.part === m.part)) continue
      const source: OptionSource = m.material === 'fabric' && entry.source === 'stock' ? 'stock' : m.material === 'fabric' && entry.source === 'catalog' ? 'library'
        : m.material === 'fabric' && entry.source === 'client' ? 'client' : 'custom'
      const name = entry.value.replace(/\s+/g, ' ').trim()
      items.push({ ...m, note: '', options: entry.imagePath && finishIsDone(name) ? [{
        source, name: name.slice(0, 200), image_path: entry.imagePath,
        ...(entry.code ? { code: entry.code.slice(0, 80) } : {}), ...(source === 'stock' && entry.ref ? { ref: entry.ref } : {}),
      }] : [] })
    }
    return items.length ? [{ seq: l.itemSequence, items }] : []
  })
}
/** What the PI says in words about these materials: shown where they are chosen. */
export const piSays = (line: FabricFinishLine | undefined, materials: readonly Material[]): string =>
  line ? effectiveFinish(line).filter(f => { const m = headingMeans(f.entry.heading); return !!m && materials.includes(m.material) && finishIsDone(f.entry.value) }).map(f => f.entry.value.trim()).join(', ') : ''
/** What the PI says in words, per product: shown beside the choice. */
export const piWords = (line: FabricFinishLine | undefined): string =>
  line ? effectiveFinish(line).filter(f => finishIsDone(f.entry.value)).map(f => `${f.entry.heading}: ${f.entry.value.trim()}`).join(' · ') : ''

export function finishError(message: string): string {
  if (/FINISH_FORBIDDEN/.test(message)) return 'You do not have access to do this.'
  if (/FINISH_STALE/.test(message)) return 'Somebody changed this meanwhile. The latest is loaded now, please look again.'
  if (/FINISH_NOTHING_READY/.test(message)) return 'Nothing is ready to send yet.'
  if (/FINISH_NOT_COMPLETE/.test(message)) return 'Some choices are not approved yet.'
  if (/FINISH_PROOF_NEEDED/.test(message)) return 'Add the proof: a photo of the message, or the signed PDF.'
  if (/FINISH_NAME_NEEDED/.test(message)) return 'Write the full name of the person who approves.'
  if (/FINISH_NOTE_NEEDED/.test(message)) return 'Please write a few words, or add a photo.'
  if (/FINISH_LINK_OFF/.test(message)) return 'This link does not work any more. Please ask your salesperson for the new one.'
  if (/FINISH_NO_ORDER/.test(message)) return 'This PI is not a Confirmed Order yet.'
  const own = /FINISH_[A-Z_]+: (.+)$/.exec(message)
  return own ? own[1][0].toUpperCase() + own[1].slice(1) + '.' : 'That did not work. Please try again.'
}

// ── The same finish on many products ──────────────────────────────────────────

/** Groups finishes that are the same shade, for "By finish". A choice of options stays on its own. */
export function byFinish<T extends { material: Material; options: FinishOption[]; picked: number | null; id: string }>(items: readonly T[]): T[][] {
  const groups = new Map<string, T[]>()
  for (const i of items) {
    const o = i.options.length === 1 || i.picked !== null ? shownOption(i) : undefined
    const key = o ? [i.material, o.name, o.code ?? ''].join('|').toLowerCase() : i.id
    groups.set(key, [...(groups.get(key) ?? []), i])
  }
  return [...groups.values()]
}

// ── What the client sees ──────────────────────────────────────────────────────

export type ClientItem = {
  id: string; seq: string; material: Material; part: string; picked: number | null; client_ok: boolean; state: 'with_client' | 'approved' | 'with_boe'
  note: string | null; client_note: string | null; approved_at: string | null; previous: FinishOption | null; options: FinishOption[]
  /** Their request can still be corrected; how many times they were shown it; their words before this choice. */
  can_edit?: boolean; sample?: boolean; round?: number; asked?: string | null; terms?: string | null
  question?: string | null; answer?: string | null; wish?: string | null; wish_answer?: string | null
  client_supplies?: boolean
}
export type ClientSheet = {
  submission_id: string; issue: number; reply_by: string | null; sent_at: string | null; number: string | null; client: string | null; salesperson: string | null
  complete: boolean; signed: { name: string; at: string } | null; products: FinishProduct[]; items: ClientItem[]
}
/** The staff's copy of the client's sheet: everything chosen, with its answer. */
export function clientSheetOf(r: FinishRead, submissionId: string): ClientSheet {
  return {
    submission_id: submissionId, issue: r.sheet?.issue ?? 0, reply_by: r.sheet?.reply_by ?? null, sent_at: r.sheet?.sent_at ?? null, number: r.order.number, client: r.order.client,
    salesperson: r.order.salesperson, complete: r.complete, signed: r.signatures[0] ? { name: r.signatures[0].name, at: r.signatures[0].at } : null, products: r.products,
    items: r.products.flatMap(p => r.items.filter(i => i.item_sequence === p.seq && (i.options.length || clientChooses(i)))).map(i => ({
      id: i.id, seq: i.item_sequence, material: i.material, part: i.part, picked: i.picked, client_ok: i.client_ok, note: null, client_note: null, approved_at: i.approved_at,
      previous: null, options: i.options, client_supplies: !!i.client_supplies_at, state: i.state === 'approved' || i.state === 'reopen' ? 'approved' : i.state === 'with_client' ? 'with_client' : 'with_boe',
    })),
  }
}

/** Everything a sheet draws from storage. */
export const picturePaths = (items: readonly { options: FinishOption[]; previous?: FinishOption | null; ops_option?: FinishOption | null; client_photo?: string | null; wish_photo?: string | null }[]): string[] =>
  [...new Set(items.flatMap(i => [...i.options.map(o => o.image_path), i.previous?.image_path, i.ops_option?.image_path, i.client_photo, i.wish_photo]).filter((p): p is string => !!p))]

/** Other choices with the client that are the same shade: one request can cover them too. */
export const sameShade = (items: readonly ClientItem[], group: readonly ClientItem[]): ClientItem[] =>
  items.filter(i => i.state === 'with_client' && !i.client_ok && !group.some(g => g.id === i.id) && i.material === group[0].material && optionNames(i) === optionNames(group[0]) && optionCodes(i) === optionCodes(group[0]))

export type DocBlock = { product: FinishProduct; items: ClientItem[]; more: boolean }
/** Products onto A4 pages: a page holds 9 units, a product's head is 1 and each finish 1. A long product goes on with its head repeated. */
export function docPages(sheet: Pick<ClientSheet, 'products' | 'items'>, perPage = 9): DocBlock[][] {
  const pages: DocBlock[][] = [[]]
  let left = perPage
  for (const product of sheet.products) {
    let rest = sheet.items.filter(i => i.seq === product.seq)
    let more = false
    while (rest.length) {
      // Keep a short product whole when a new page would hold it.
      if (left < 2 || (left < rest.length + 1 && rest.length + 1 <= perPage && left < perPage)) { pages.push([]); left = perPage }
      const n = Math.min(rest.length, left - 1)
      pages[pages.length - 1].push({ product, items: rest.slice(0, n), more })
      rest = rest.slice(n); left -= n + 1; more = true
    }
  }
  return pages.filter(p => p.length)
}
export const chunk = <T,>(xs: readonly T[], first: number, then: number): T[][] => {
  const out: T[][] = []
  for (let i = 0; i < xs.length;) { const n = out.length ? then : first; out.push(xs.slice(i, i + n)); i += n }
  return out
}

/** The approved copy's order of materials, the same under every product. */
const APPROVED_ORDER: Material[] = ['wood', 'metal', 'fabric', 'rope', 'marble', 'wicker']
/** A product block's height on the approved copy, in the page's pixels. The sheet sets it, so the page sums below are exact. */
export const blockHeight = (rows: number): number => Math.max(262, 82 + 86 * rows)
/** Approved products onto A4 pages, each with its own approvals; the last page keeps room for the signature. */
export function approvedPages(sheet: Pick<ClientSheet, 'products' | 'items'>): DocBlock[][] {
  const pages: DocBlock[][] = [[]]
  let left = 872 // under the title; a later page has 940
  for (const product of sheet.products) {
    const items = sheet.items.filter(i => i.seq === product.seq && (i.state === 'approved' || clientChooses(i))).sort((a, b) => APPROVED_ORDER.indexOf(a.material) - APPROVED_ORDER.indexOf(b.material))
    for (let n = 0; n < items.length; n += 8) {
      const part = items.slice(n, n + 8), h = blockHeight(part.length) + 12
      if (h > left) { pages.push([]); left = 940 }
      pages[pages.length - 1].push({ product, items: part, more: n > 0 }); left -= h
    }
  }
  if (left < 112) pages.push([])
  return pages
}

/** Each product under the code the Order gave it (524-BE0001), which a revision can move away from the PI's line number. */
export const withOrderCodes = <S extends Pick<ClientSheet, 'number' | 'products'>>(sheet: S, boe: Readonly<Record<string, number>>): S =>
  ({ ...sheet, products: sheet.products.map(p => ({ ...p, code: (boe[p.seq] ? formatOrderProductCode(sheet.number, boe[p.seq]) : null) ?? formatPiLineCode(p.code) })) })

const IST = 'Asia/Kolkata'
export const day = (iso: string | null | undefined): string => iso ? new Date(iso.length === 10 ? `${iso}T06:00:00Z` : iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: IST }) : ''
export const dayTime = (iso: string | null | undefined): string => iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: IST }) : ''
export const pieces = (n: number | null): string => n === null ? '' : `${Number(n).toLocaleString('en-IN')} ${Number(n) === 1 ? 'piece' : 'pieces'}`
export const many = (n: number, one: string, more = `${one}s`): string => `${n} ${n === 1 ? one : more}`
/** "Chair, seat" · "Table" when it covers the whole product. */
export const where = (product: string | null | undefined, part: string): string => part === FULL ? product || 'Product' : `${product || 'Product'}, ${part[0].toLowerCase()}${part.slice(1)}`

export function clientMessage(o: { number: string; client: string | null; link: string; waiting: number; replyBy: string | null; reminder: boolean; again: boolean }): string {
  const what = o.waiting === 1 ? '1 fabric or finish' : `${o.waiting} fabrics and finishes`
  return [
    `Hello${o.client ? ` ${o.client}` : ''},`,
    o.reminder ? `A gentle reminder: ${what} for your order ${o.number} ${o.waiting === 1 ? 'is' : 'are'} waiting for your approval.`
      : o.again ? `Here ${o.waiting === 1 ? 'is' : 'are'} ${what} to check again for your order ${o.number}.`
        : `The fabrics and finishes for your order ${o.number} are ready for your approval.`,
    `Please open this page, look at each picture and tap Approve or Change:\n${o.link}`,
    ...(o.replyBy ? [`Please answer by ${day(o.replyBy)}, so we can start on time.`] : []),
    'Best of Exports',
  ].join('\n\n')
}

/** The Order's own row for a finish product. The database keys it by the PI's line number as stored (B001); the row carries the formatted one (BE0001). */
export function rowForSeq<R extends { id: string; itemSequence: string | null }>(rows: readonly R[], seq: string): R | undefined {
  return rows.find(r => r.id === seq) ?? rows.find(r => r.itemSequence?.trim() === formatPiLineCode(seq))
}

/** Other products' finishes of the same shade that do not carry this mark yet, or all carry it: one answer can cover them. */
export const sameSupply = (items: readonly FinishItem[], item: FinishItem): FinishItem[] =>
  items.filter(i => i.id !== item.id && i.material === item.material && i.options.length > 0 && !!i.client_supplies_at === !!item.client_supplies_at && !i.received_at && optionNames(i) === optionNames(item) && optionCodes(i) === optionCodes(item))
