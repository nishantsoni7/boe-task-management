// Operations' "Pending projects" workbook (made by their Base44 app), read into
// the shape the Dispatch plan stores (migration 20271027000000).
//
//   Summary tab   Urgent | Project | Client | Sales Agent | Packing | Items To Pack | Pieces To Pack | Value Not Packed
//   One tab per order, header row:
//                 Image | Item Code | Item | Ordered | Packed | To Pack | Rate | Value To Pack | Wood | Wood Photo | Metal | Metal Photo
//
// The browser reads the file (it is about 20 MB, mostly pictures, and a
// request body may be only 4.5 MB) and sends these rows; the route checks them
// again with checkSheetData before they are stored.

export type SheetOrder = {
  /** Project number as printed: "457", or "R004". */
  no: string
  client: string
  /** First name of the Sales Agent, as people say it: "Ashok". */
  agent: string
  urgent: boolean
  packing: string
}

export type SheetLine = {
  /** Order Product Code: "457-BE0001". */
  code: string
  no: string
  item: string
  ordered: number
  packed: number
  /** What is left to pack, as the sheet says it (not always ordered minus packed). */
  toPack: number
  /** Rupees per piece, before GST. */
  rate: number
  urgent: boolean
  wood: string
  metal: string
}

export type SheetData = { orders: SheetOrder[]; lines: SheetLine[] }

export type SheetRead = {
  data: SheetData
  /** The time printed on the Summary tab, ISO, or null. */
  generatedAt: string | null
  /** Things the owner should know: lines that do not add up, tabs not in the Summary. */
  notes: string[]
}

type Rows = unknown[][]

const text = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim()
const num = (v: unknown) => {
  const n = typeof v === 'number' ? v : Number(text(v).replace(/,/g, ''))
  return Number.isFinite(n) ? n : NaN
}
const firstName = (v: unknown) => {
  const w = text(v).split(' ')[0] ?? ''
  return w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : ''
}

/** "47 projects · values before GST · generated 4/12/2026, 3:21:51 am" (day first, India time) → ISO. */
export function sheetGeneratedAt(line: string): string | null {
  const m = /generated\s+(\d{1,2})\/(\d{1,2})\/(\d{4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?/i.exec(line)
  if (!m) return null
  let h = Number(m[4]) % 12
  if ((m[7] ?? '').toLowerCase() === 'pm') h += 12
  if (!m[7] && Number(m[4]) === 12) h = 12
  const pad = (n: number | string) => String(n).padStart(2, '0')
  const iso = `${m[3]}-${pad(m[2])}-${pad(m[1])}T${pad(h)}:${m[5]}:${pad(m[6] ?? 0)}+05:30`
  return Number.isNaN(Date.parse(iso)) ? null : new Date(iso).toISOString()
}

const findRow = (rows: Rows, cell: string) =>
  rows.findIndex(r => r.some(c => text(c).toLowerCase() === cell.toLowerCase()))

/**
 * Reads the workbook's tabs, given as rows of cells (`XLSX.utils.sheet_to_json(ws, { header: 1 })`).
 * Throws an Error with a sentence for the person when the file is not this sheet.
 */
export function readPendingSheet(tabs: Record<string, Rows>, tabOrder: string[]): SheetRead {
  const summary = tabs['Summary']
  if (!summary) throw new Error('This is not the Pending projects sheet: it has no Summary tab.')
  const head = findRow(summary, 'Project')
  if (head < 0) throw new Error('The Summary tab has no Project column.')
  const col = (name: string) => summary[head].findIndex(c => text(c).toLowerCase() === name.toLowerCase())
  const [cUrgent, cNo, cClient, cAgent, cPacking] = ['Urgent', 'Project', 'Client', 'Sales Agent', 'Packing'].map(col)
  if (cNo < 0 || cClient < 0 || cAgent < 0) throw new Error('The Summary tab is missing Project, Client or Sales Agent.')

  const generatedAt = summary.slice(0, head).map(r => sheetGeneratedAt(text(r[0]))).find(Boolean) ?? null
  const orders: SheetOrder[] = []
  const byNo = new Map<string, SheetOrder>()
  for (const r of summary.slice(head + 1)) {
    const no = text(r[cNo])
    if (!no || /^total$/i.test(text(r[0]))) continue
    const o = {
      no,
      client: text(r[cClient]),
      agent: firstName(r[cAgent]),
      urgent: cUrgent >= 0 && /urgent/i.test(text(r[cUrgent])),
      packing: cPacking >= 0 ? text(r[cPacking]) : '',
    }
    if (byNo.has(no)) continue
    byNo.set(no, o)
    orders.push(o)
  }
  if (!orders.length) throw new Error('The Summary tab lists no projects.')

  // An edited copy whose Summary was cut down (owner, 16 Dec: 35 tabs left out, the plan then counted
  // those orders at their full value). One or two stray tabs are only noted below.
  const leftOut = tabOrder.filter(n => n !== 'Summary' && !byNo.has(text(n).split(' ')[0]))
  if (leftOut.length >= 3) {
    const nos = leftOut.map(n => text(n).split(' ')[0])
    throw new Error(`This looks like an edited copy: ${leftOut.length} order tabs (${nos.slice(0, 5).join(', ')}${nos.length > 5 ? ` and ${nos.length - 5} more` : ''}) are not in its Summary, so they would be left out. Upload the sheet as it was downloaded.`)
  }

  const notes: string[] = []
  const lines: SheetLine[] = []
  const seen = new Set<string>()
  let wrongSums = 0
  for (const name of tabOrder) {
    if (name === 'Summary') continue
    const rows = tabs[name] ?? []
    const no = text(name).split(' ')[0]
    if (!byNo.has(no)) { notes.push(`Tab "${name}" is not in the Summary, so it was left out.`); continue }
    const h = findRow(rows, 'Item Code')
    if (h < 0) { notes.push(`Tab "${name}" has no Item Code column, so it was left out.`); continue }
    const at = (c: string) => rows[h].findIndex(x => text(x).toLowerCase() === c.toLowerCase())
    const k = { code: at('Item Code'), item: at('Item'), ordered: at('Ordered'), packed: at('Packed'), toPack: at('To Pack'), rate: at('Rate'), wood: at('Wood'), metal: at('Metal') }
    if (Object.values(k).some(i => i < 0)) { notes.push(`Tab "${name}" is missing a column, so it was left out.`); continue }
    for (const r of rows.slice(h + 1)) {
      const code = text(r[k.code])
      if (!code || /^total/i.test(code)) continue
      const [ordered, packed, toPack, rate] = [r[k.ordered], r[k.packed], r[k.toPack], r[k.rate]].map(num)
      if (![ordered, packed, toPack, rate].every(Number.isFinite)) { notes.push(`${code}: a number could not be read, so it was left out.`); continue }
      if (seen.has(code)) { notes.push(`${code} appears twice; the first was kept.`); continue }
      seen.add(code)
      if (Math.abs(ordered - packed - toPack) > 0.01) wrongSums++
      const rawItem = text(r[k.item])
      lines.push({
        code,
        no,
        item: rawItem.replace(/\s*\[URGENT\]\s*/gi, ' ').trim().slice(0, 300),
        ordered: Math.max(0, Math.round(ordered)),
        packed: Math.max(0, Math.round(packed)),
        toPack: Math.max(0, Math.round(toPack)),
        rate: Math.max(0, Math.round(rate * 100) / 100),
        urgent: /\[URGENT\]/i.test(rawItem),
        wood: text(r[k.wood]).slice(0, 200),
        metal: text(r[k.metal]).slice(0, 200),
      })
    }
  }
  if (!lines.length) throw new Error('No products could be read from the order tabs.')
  if (wrongSums) notes.push(`${wrongSums} ${wrongSums === 1 ? 'line does' : 'lines do'} not add up (ordered minus packed is not To Pack); To Pack was used.`)
  const withLines = new Set(lines.map(l => l.no))
  const kept = orders.filter(o => withLines.has(o.no))
  return { data: { orders: kept, lines }, generatedAt, notes }
}

/**
 * A new sheet only updates the orders it lists (owner, 29 Dec 2026): every other order of the sheet
 * before it is carried over as it was, so a partial upload removes nothing. A fully packed order is
 * never on a pending sheet, so the person names it in `packed` and it is left out (counted as packed).
 */
export function keepMissing(prev: SheetData | null, next: SheetData, packed: ReadonlySet<string> = new Set()): SheetData {
  if (!prev) return next
  const listed = new Set(next.orders.map(o => o.no))
  const orders = prev.orders.filter(o => !listed.has(o.no) && !packed.has(o.no))
  const kept = new Set(orders.map(o => o.no))
  return { orders: [...next.orders, ...orders], lines: [...next.lines, ...prev.lines.filter(l => kept.has(l.no))] }
}

const MAX_ORDERS = 2000
const MAX_LINES = 20000

/** The route's check of what a browser sends: the same limits as dispatch_plan_sheet_add. */
export function checkSheetData(v: unknown): SheetData | null {
  if (!v || typeof v !== 'object') return null
  const { orders, lines } = v as { orders?: unknown; lines?: unknown }
  if (!Array.isArray(orders) || !Array.isArray(lines) || !lines.length || orders.length > MAX_ORDERS || lines.length > MAX_LINES) return null
  const str = (x: unknown, max: number) => typeof x === 'string' && x.length <= max
  const whole = (x: unknown) => typeof x === 'number' && Number.isInteger(x) && x >= 0
  const okOrders = (orders as Record<string, unknown>[]).every(o => o && typeof o === 'object'
    && str(o.no, 20) && (o.no as string).length > 0 && str(o.client, 300) && str(o.agent, 80)
    && typeof o.urgent === 'boolean' && str(o.packing, 80))
  const okLines = (lines as Record<string, unknown>[]).every(l => l && typeof l === 'object'
    && str(l.code, 40) && (l.code as string).length > 0 && str(l.no, 20) && str(l.item, 300)
    && whole(l.ordered) && whole(l.packed) && whole(l.toPack)
    && typeof l.rate === 'number' && Number.isFinite(l.rate) && l.rate >= 0
    && typeof l.urgent === 'boolean' && str(l.wood, 200) && str(l.metal, 200))
  if (!okOrders || !okLines) return null
  const pick = <T extends object, K extends keyof T>(o: T, keys: K[]) => Object.fromEntries(keys.map(k => [k, o[k]])) as Pick<T, K>
  return {
    orders: (orders as SheetOrder[]).map(o => pick(o, ['no', 'client', 'agent', 'urgent', 'packing'])),
    lines: (lines as SheetLine[]).map(l => pick(l, ['code', 'no', 'item', 'ordered', 'packed', 'toPack', 'rate', 'urgent', 'wood', 'metal'])),
  }
}

/** Wood or metal status in a word: ready, being made, not aligned, or not needed. */
export type WorkState = 'ready' | 'making' | 'not_aligned' | 'none'

export function workState(v: string): { state: WorkState; say: string } {
  const t = text(v)
  if (!t || t === 'Not required') return { state: 'none', say: '' }
  if (t === 'Not aligned') return { state: 'not_aligned', say: 'not aligned' }
  if (['Completed', 'Fully received', 'Completed + Fully received'].includes(t)) return { state: 'ready', say: 'ready' }
  const all = [...t.matchAll(/(\d+) of (\d+)/g)]
  const last = all[all.length - 1]
  if (last) {
    const done = Number(last[1]) >= Number(last[2])
    return { state: done ? 'ready' : 'making', say: done ? 'ready' : `${last[1]} of ${last[2]} ${/received/i.test(t) ? 'received' : 'made'}` }
  }
  return { state: 'making', say: t.slice(0, 40) }
}
