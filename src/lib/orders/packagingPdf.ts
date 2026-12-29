// The printable packing list for the packaging team (owner, 2026-12-29): cartons first, readable in
// black and white, no money. Node only (pdfkit).

import PDFDocument from 'pdfkit'

import { toPdfText } from './confirmedPdf'
import { BCF_MEANS, orderTitle, packagingSummary, type Packaging, type PackagingData } from './packaging'

const M = 36
const W = 595.28 - M * 2
const BOTTOM = 841.89 - M
const COLS = [62, 170, 160, 55, W - 62 - 170 - 160 - 55]
const HEADS = ['Picture', 'Product', 'Size', 'Pieces', 'Packing']
const ROW = 54

export function renderPackagingPdf(data: PackagingData, pictures: ReadonlyMap<string, Buffer>, printedOn: string): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margins: { top: M, left: M, right: M, bottom: 0 } })
    const chunks: Buffer[] = []
    doc.on('data', (c: Buffer) => chunks.push(c))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)

    const sub = data.submission
    const sum = packagingSummary(data.lines)
    let y = M
    const text = (value: string, x: number, at: number, width: number, opts: { size?: number; bold?: boolean; align?: 'left' | 'right' | 'center'; height?: number } = {}) =>
      doc.font(opts.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(opts.size ?? 9).fillColor('#000')
        .text(toPdfText(value), x, at, { width, align: opts.align ?? 'left', height: opts.height, ellipsis: opts.height ? true : undefined })

    text(`Packing list - ${orderTitle(sub.order_number)}`, M, y, W - 130, { size: 18, bold: true })
    text(`Printed ${printedOn}`, M + W - 130, y + 6, 130, { align: 'right' })
    y += 26
    const due = sub.due_date ? ` - Dispatch due ${sub.due_date.split('-').reverse().join('-')}` : ''
    text(`${sub.client_name ?? ''}${due}`, M, y, W, { size: 10 })
    y += 18
    doc.moveTo(M, y).lineTo(M + W, y).lineWidth(2).stroke()
    y += 12

    const boxes = [['CARTON: order cartons', `${sum.carton} pieces`], ['BCF', `${sum.bcf} pieces`], ...(sum.pending ? [['NOT FILLED YET', `${sum.pending} pieces`]] : [])]
    const boxW = (W - (boxes.length - 1) * 10) / boxes.length
    boxes.forEach(([label, value], i) => {
      const x = M + i * (boxW + 10)
      doc.rect(x, y, boxW, 40).lineWidth(1.5).stroke()
      text(label, x + 10, y + 8, boxW - 20, { bold: true })
      text(value, x + 10, y + 21, boxW - 20, { size: 14, bold: true })
    })
    y += 52

    const cells = (at: number, height: number) => {
      let x = M
      for (const w of COLS) { doc.rect(x, at, w, height).lineWidth(0.6).stroke(); x += w }
    }
    const xOf = (i: number) => M + COLS.slice(0, i).reduce((a, b) => a + b, 0)
    const head = () => {
      cells(y, 18)
      HEADS.forEach((h, i) => text(h, xOf(i) + 5, y + 5, COLS[i] - 10, { size: 8, bold: true }))
      y += 18
    }
    const room = (needed: number) => {
      if (y + needed <= BOTTOM) return false
      doc.addPage()
      y = M
      return true
    }

    const groups: [Packaging | null, string, string][] = [['carton', 'Pack in CARTON', 'CARTON'], ['bcf', 'Pack in BCF', 'BCF'], [null, 'Waiting for Sales: do not pack yet', 'NOT SET']]
    for (const [type, title, tag] of groups) {
      const lines = data.lines.filter(l => l.packaging === type)
      if (!lines.length) continue
      room(18 + 18 + ROW)
      text(title, M, y, W, { size: 11.5, bold: true })
      y += 18
      head()
      for (const l of lines) {
        if (room(ROW)) head()
        cells(y, ROW)
        const picture = l.image_path ? pictures.get(l.image_path) : undefined
        if (picture) doc.image(picture, xOf(0) + 4, y + 4, { fit: [COLS[0] - 8, ROW - 8], align: 'center', valign: 'center' })
        text(l.name ?? '', xOf(1) + 5, y + 8, COLS[1] - 10, { bold: true, height: 24 })
        text(l.code ?? '', xOf(1) + 5, y + 36, COLS[1] - 10, { size: 8, height: 10 })
        text(l.dimensions ?? '-', xOf(2) + 5, y + 8, COLS[2] - 10, { height: ROW - 14 })
        text(String(Number(l.quantity)), xOf(3) + 5, y + 20, COLS[3] - 10, { size: 14, bold: true, align: 'right' })
        const tx = xOf(4) + 6
        const tw = COLS[4] - 12
        doc.rect(tx, y + 17, tw, 20).lineWidth(1.5)
        if (type === 'carton') doc.fillAndStroke('#000', '#000')
        else doc.stroke()
        doc.font('Helvetica-Bold').fontSize(9).fillColor(type === 'carton' ? '#fff' : '#000').text(tag, tx, y + 23, { width: tw, align: 'center' })
        y += ROW
      }
      y += 12
    }
    room(24)
    text(`${BCF_MEANS}. Sizes are product sizes, not carton sizes. Marble goes on wooden pallets as usual.`, M, y, W, { size: 8 })
    doc.end()
  })
}
