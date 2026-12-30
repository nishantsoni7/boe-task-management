// The approvals as an Excel file: one row per finish, with its picture. Loaded only when Excel is pressed.
import { ALL_APPROVED, CLIENT_CHOOSES, CLIENT_SENDS, MATERIAL_LABEL, SOURCE_LABEL, clientChooses, day, optionCodes, optionFinish, optionNames, shownOption, stateText, turnOf, type FinishRead } from './finishApprovals'

export type FinishRow = { product: string; code: string; qty: number | null; material: string; part: string; finish: string; finishCode: string; type: string; from: string; status: string; on: string; by: string; path: string | null }
export function finishRows(r: Pick<FinishRead, 'products' | 'items' | 'sheet'>): FinishRow[] {
  return r.products.flatMap(p => {
    const base = { product: p.name ?? '', code: p.code ?? '', qty: p.qty }
    const items = r.items.filter(i => i.item_sequence === p.seq)
    if (!items.length) return [{ ...base, material: '', part: '', finish: '', finishCode: '', type: '', from: '', status: r.sheet?.no_finish.includes(p.seq) ? 'No fabric or finish needed' : 'Not chosen yet', on: '', by: '', path: null }]
    return items.map(i => ({ ...base, material: MATERIAL_LABEL[i.material], part: i.part, finish: optionNames(i), finishCode: optionCodes(i), type: optionFinish(i).replace(/ finish$/, ''), from: [shownOption(i) ? SOURCE_LABEL[shownOption(i)!.source] : '', i.client_supplies_at ? CLIENT_SENDS : ''].filter(Boolean).join('. '),
      status: stateText(i), on: i.state === 'approved' ? day(i.approved_at) : '', by: i.state === 'approved' ? i.approved_name ?? '' : '', path: shownOption(i)?.image_path ?? null }))
  })
}

export async function finishWorkbook(r: FinishRead, urls: Readonly<Record<string, string>>, orderNumber: string): Promise<ArrayBuffer> {
  const { default: ExcelJS } = await import('exceljs')
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Approvals', { views: [{ state: 'frozen', ySplit: 4 }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 } })
  const heads: [string, number][] = [['Sample', 17], ['Product', 28], ['Product code', 16], ['Pieces', 9], ['Material', 15], ['Where', 20], ['Choice', 30], ['Code', 15], ['Finish type', 13], ['From', 19], ['Status', 24], ['Approved on', 14], ['Approved by', 22]]
  ws.columns = heads.map(([, width]) => ({ width }))
  ws.addRow([`Order ${orderNumber}: fabric and finish approvals`]).font = { bold: true, size: 15 }
  ws.addRow([[r.order.client, r.sheet?.issue ? `Issue ${r.sheet.issue}` : ''].filter(Boolean).join(' · ')])
  const open = r.items.filter(i => turnOf(i) !== 'done').length
  const say = ws.addRow([r.complete ? r.items.some(clientChooses) ? `Ready to make. Fabric marked “${CLIENT_CHOOSES}” is still to come.` : `${ALL_APPROVED}. Nothing is pending.` : `${open} of ${r.items.length} choices are not approved yet.`])
  say.font = { bold: true, color: { argb: r.complete ? 'FF276247' : 'FF805B0D' } }
  for (const n of [1, 2, 3]) ws.mergeCells(n, 1, n, heads.length)
  const head = ws.addRow(heads.map(h => h[0]))
  head.eachCell(c => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF303536' } }; c.alignment = { vertical: 'middle' } })
  const pictures = new Map<string, number | null>()
  for (const x of finishRows(r)) {
    const row = ws.addRow(['', x.product, x.code, x.qty, x.material, x.part, x.finish, x.finishCode, x.type, x.from, x.status, x.on, x.by])
    row.height = 58; row.alignment = { vertical: 'middle', wrapText: true }
    row.eachCell({ includeEmpty: true }, c => { c.border = { bottom: { style: 'thin', color: { argb: 'FFE4DED7' } } } })
    row.getCell(11).font = { bold: true, color: { argb: x.status === 'Approved' ? 'FF276247' : 'FF805B0D' } }
    if (!x.path || !urls[x.path]) continue
    if (!pictures.has(x.path)) {
      const extension = x.path.endsWith('.png') ? 'png' as const : x.path.endsWith('.jpg') ? 'jpeg' as const : null // Excel cannot show WebP
      const res = extension ? await fetch(urls[x.path]).catch(() => null) : null
      pictures.set(x.path, extension && res?.ok ? wb.addImage({ buffer: await res.arrayBuffer(), extension }) : null)
    }
    const id = pictures.get(x.path)
    if (id != null) ws.addImage(id, { tl: { col: 0.08, row: row.number - 1 + 0.08 }, ext: { width: 108, height: 66 } })
  }
  return wb.xlsx.writeBuffer() as unknown as Promise<ArrayBuffer>
}

export async function downloadFinishExcel(r: FinishRead, urls: Readonly<Record<string, string>>, orderNumber: string) {
  const url = URL.createObjectURL(new Blob([await finishWorkbook(r, urls, orderNumber)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  const a = document.createElement('a')
  a.href = url; a.download = `Order ${orderNumber} fabric and finish approvals.xlsx`; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
