// Dispatch plan as an Excel file, one month (owner, 19 Dec 2026; mockup v3 approved).
// Sheet 1: the month's list in priority order, the target line, totals, then the
// buffer. Sheet 2: every planned item, order by order in the same order.
// The page loads this file (and exceljs) only when Download is pressed.

import type { Worksheet } from 'exceljs'
import { RUPEES } from '@/lib/quotations/clientWorkbook'
import { workState } from './sheet'
import {
  monthName, monthTotals, piecesOf, readinessOf, readinessWords, scopeOf, sumsOf,
  type Catalogue, type PlanState,
} from './model'

export type PlanExcelInput = {
  /** The plan as this person sees it (a viewer's copy for viewers). */
  s: PlanState
  cat: Catalogue
  ms: string[]
  i: 0 | 1
  /** "Draft, not shared", "Shared 18 Dec, 4:10 pm" … */
  status: string
  /** The packing sheet in use, as the page says it. */
  sheet: string
  at: Date
}

export type PlanRow = {
  rank: string
  no: string
  client: string
  agent: string
  date: string | null
  scope: 'Full' | 'Partial'
  items: string
  value: number
  total: number
  readiness: string
  urgent: boolean
  notes: string
  over: boolean
}

const indian = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`
const dayOf = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })

/** The rows of sheet 1, in priority order; `over` marks the order that crosses the target and those below it. */
export function planRows({ s, cat, ms, i }: Pick<PlanExcelInput, 's' | 'cat' | 'ms' | 'i'>): { list: PlanRow[]; buffer: PlanRow[] } {
  const P = s.months[ms[i]]
  let sum = 0
  const rowOf = (id: string, n: number, w: 'p' | 'b'): PlanRow | null => {
    const o = cat.get(id)
    if (!o) return null
    const sc = scopeOf(s, ms, o, i, w)
    const value = w === 'p' ? sumsOf(s, ms, o, i).p : sumsOf(s, ms, o, i).b
    if (w === 'p') sum += value
    const pr = s.promises[id]
    const notes = [
      w === 'p' && P.from[id] ? `From ${P.from[id]}` : '',
      pr ? `Promised by ${dayOf(pr.by)}${pr.who ? `, ${pr.who}` : ''}` : '',
      o.added ? 'Not on the packing sheet' : '',
    ].filter(Boolean).join('; ')
    return {
      rank: w === 'p' ? String(n + 1) : `B${n + 1}`,
      no: id,
      client: o.client || id,
      agent: o.agent,
      date: P.dates?.[id] ?? null,
      scope: sc.whole ? 'Full' : 'Partial',
      items: `${sc.items} of ${sc.of}`,
      value,
      total: sc.total,
      readiness: readinessWords(readinessOf(s, ms, o, i, w), !!o.added).t,
      urgent: o.urgent,
      notes,
      over: w === 'p' && sum > P.target,
    }
  }
  const list = P.pr.map((id, n) => rowOf(id, n, 'p')).filter((r): r is PlanRow => !!r)
  const buffer = P.bu.map((id, n) => rowOf(id, n, 'b')).filter((r): r is PlanRow => !!r)
  return { list, buffer }
}

const HEAD = ['Priority', 'Order', 'Client', 'Salesperson', 'Dispatch by', 'Full / Partial', 'Items', 'To pack', 'Left on order', 'Readiness', 'Urgent', 'Notes']
const WIDTH = [9, 9, 38, 14, 13, 13, 10, 15, 15, 18, 9, 36]
const DARK = 'FF303536', RED = 'FFA12438', RED_FILL = 'FFFCE8E8', STRIPE = 'FFF7F6F4', SAND = 'FFFBF7EC', LINE = 'FFDCD7D0'
const fill = (argb: string) => ({ type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb } })
const thin = { style: 'thin' as const, color: { argb: LINE } }

function header(ws: Worksheet, row: number, names: string[]) {
  const r = ws.getRow(row)
  names.forEach((t, c) => {
    const cell = r.getCell(c + 1)
    cell.value = t
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    cell.fill = fill(DARK)
    cell.alignment = { vertical: 'middle', horizontal: c >= 6 && c <= 8 ? 'right' : 'left' }
  })
  r.height = 20
}

/** The workbook's bytes. */
export async function buildPlanWorkbook(input: PlanExcelInput): Promise<Uint8Array> {
  const { s, cat, ms, i } = input
  const mod = await import('exceljs')
  const Excel = (mod as unknown as { default?: typeof mod }).default ?? mod
  const wb = new Excel.Workbook()
  wb.creator = 'BOE One'
  const month = `${monthName(ms[i])} ${ms[i].slice(0, 4)}`
  const P = s.months[ms[i]]
  const totals = monthTotals(s, cat, ms, i)
  const { list, buffer } = planRows(input)
  const ready = P.pr.reduce((t, id) => { const o = cat.get(id); return t + (o ? readinessOf(s, ms, o, i, 'p').readyValue : 0) }, 0)
  const downloaded = input.at.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })

  // ── Sheet 1: the plan ──
  const ws = wb.addWorksheet(`${monthName(ms[i])} plan`, {
    views: [{ state: 'frozen', ySplit: 5, showGridLines: false }],
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.2, footer: 0.3 } },
  })
  WIDTH.forEach((w, c) => { ws.getColumn(c + 1).width = w })
  ws.getCell('A1').value = `BOE · Dispatch plan, ${month}`
  ws.getCell('A1').font = { bold: true, size: 14 }
  ws.getCell('A2').value = `${input.status} · ${input.sheet} · Downloaded ${downloaded}`
  ws.getCell('A2').font = { color: { argb: 'FF595D5B' } }
  const over = totals.planned - P.target
  ws.getCell('A3').value = [
    `Target ${indian(P.target)}`, `Planned ${indian(totals.planned)}`,
    over > 0 ? `Over the target ${indian(over)}` : `Room left ${indian(-over)}`,
    `Ready to pack ${indian(ready)}`, `Buffer for ${monthName(ms[i + 1])} ${indian(P.buffer)}`,
  ].join('     ')
  ws.getCell('A3').font = { bold: true }
  header(ws, 5, HEAD)

  let r = 6
  const put = (x: PlanRow, n: number, tint: string | null) => {
    const row = ws.getRow(r++)
    row.values = [x.rank, x.no, x.client, x.agent, x.date ? new Date(`${x.date}T00:00:00Z`) : '', x.scope, x.items, x.value, x.total, x.readiness, x.urgent ? 'Urgent' : '', x.notes]
    row.getCell(5).numFmt = 'dd-mmm-yyyy'
    row.getCell(8).numFmt = RUPEES
    row.getCell(9).numFmt = RUPEES
    for (const c of [7, 8, 9]) row.getCell(c).alignment = { horizontal: 'right' }
    if (x.urgent) row.getCell(11).font = { bold: true, color: { argb: RED } }
    if (x.scope === 'Partial') row.getCell(6).font = { color: { argb: 'FF805B0D' } }
    const bg = tint ?? (n % 2 ? STRIPE : null)
    row.eachCell({ includeEmpty: true }, (cell, c) => {
      if (c > HEAD.length) return
      cell.border = { bottom: thin }
      if (bg) cell.fill = fill(bg)
    })
  }
  const cut = list.findIndex(x => x.over)
  list.forEach((x, n) => {
    if (n === cut) {
      const c = ws.getCell(r, 1)
      c.value = `Target ${indian(P.target)} is reached inside order ${x.no}. The rows below are over the target.`
      c.font = { bold: true, italic: true, color: { argb: RED } }
      for (let k = 1; k <= HEAD.length; k++) ws.getCell(r, k).border = { top: { style: 'medium', color: { argb: RED } } }
      r++
    }
    put(x, n, x.over ? RED_FILL : null)
  })
  if (list.length) ws.autoFilter = { from: { row: 5, column: 1 }, to: { row: r - 1, column: HEAD.length } }
  if (!list.length) { ws.getCell(r, 1).value = 'Nothing is planned for this month.'; r++ }

  const tot = ws.getRow(r++)
  tot.getCell(1).value = `Total, ${list.length} ${list.length === 1 ? 'order' : 'orders'}`
  tot.getCell(8).value = list.reduce((t, x) => t + x.value, 0)
  tot.getCell(9).value = list.reduce((t, x) => t + x.total, 0)
  for (let k = 1; k <= HEAD.length; k++) {
    const c = tot.getCell(k)
    c.font = { bold: true }
    c.fill = fill('FFF1EEE9')
    c.border = { top: { style: 'medium', color: { argb: DARK } } }
    if (k === 8 || k === 9) c.numFmt = RUPEES
  }

  if (buffer.length) {
    r++
    const b = ws.getRow(r++)
    b.getCell(1).value = `Buffer for ${monthName(ms[i + 1])}: packed in ${monthName(ms[i])} only if ${monthName(ms[i])} finishes early`
    for (let k = 1; k <= HEAD.length; k++) { b.getCell(k).font = { bold: true }; b.getCell(k).fill = fill(SAND) }
    header(ws, r++, HEAD)
    buffer.forEach((x, n) => put(x, n, null))
  }
  ws.pageSetup.printTitlesRow = '5:5'

  // ── Sheet 2: the items ──
  const it = wb.addWorksheet('Items', {
    views: [{ state: 'frozen', ySplit: 3, showGridLines: false }],
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.2, footer: 0.3 } },
  })
  const IH = ['Priority', 'Order', 'Client', 'Code', 'Item', 'Pieces', 'Of left', 'Rate', 'Value', 'Wood', 'Metal']
  ;[9, 9, 30, 16, 44, 9, 9, 13, 15, 16, 16].forEach((w, c) => { it.getColumn(c + 1).width = w })
  it.getCell('A1').value = `Items planned, ${month}`
  it.getCell('A1').font = { bold: true, size: 14 }
  header(it, 3, IH)
  let k = 4
  const items = (rows: PlanRow[], w: 'p' | 'b') => rows.forEach((x, n) => {
    const o = cat.get(x.no)!
    for (const l of o.lines) {
      const pc = piecesOf(s, ms, x.no, l), q = w === 'p' ? pc.p[i] : pc.b[i]
      if (!q) continue
      const wd = workState(l.wood), mt = workState(l.metal)
      const row = it.getRow(k++)
      row.values = [x.rank, x.no, x.client, l.code, l.item, q, w === 'p' && i === 0 ? l.t : l.t - l.k, l.rate, q * l.rate, wd.state === 'none' ? '' : wd.say, mt.state === 'none' ? '' : mt.say]
      row.getCell(8).numFmt = RUPEES
      row.getCell(9).numFmt = RUPEES
      row.eachCell({ includeEmpty: true }, (cell, c) => {
        if (c > IH.length) return
        cell.border = { bottom: thin }
        if (n % 2) cell.fill = fill(STRIPE)
      })
    }
  })
  items(list, 'p')
  items(buffer, 'b')
  if (k > 4) it.autoFilter = { from: { row: 3, column: 1 }, to: { row: k - 1, column: IH.length } }
  it.pageSetup.printTitlesRow = '3:3'

  return new Uint8Array(await wb.xlsx.writeBuffer())
}

/** Builds the file and starts the download. */
export async function downloadPlanExcel(input: PlanExcelInput): Promise<void> {
  const bytes = await buildPlanWorkbook(input)
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `Dispatch plan ${monthName(input.ms[input.i])} ${input.ms[input.i].slice(0, 4)}.xlsx`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
