// Hotel Catalog, step 4: the catalog PDF to send to a hotel. SERVER ONLY (PDFKit, sharp).
//
// Pages, A4 landscape: a cover, one page per locked room picture, one page per locked piece with its sizes and
// materials, and a back page with BOE's address. No prices (owner decision, 3 Dec 2026: they change per order).
//
// WHY THE SIZE BUDGET: the PDF is sent on WhatsApp and email, and a Vercel function cannot answer with more than
// about 4.5 MB. So the pictures are put in at a print-friendly size first and made smaller only if the whole file
// would not fit (MAX_PDF_BYTES). The full 4K pictures are downloaded separately.

import sharp from 'sharp'
import type { Edition } from './catalog'
import { pieceOf, type Piece } from './pieces'
export { MAX_FINISH } from './catalog'
import { outerSize } from './sizeGuide'
import type { Sizes } from './sizes'

// PDFKit is a CJS module. Next.js may wrap it so the constructor lands on .default.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const PDFDocumentRaw = require('pdfkit')
const PDFDocument: typeof import('pdfkit') = PDFDocumentRaw.default ?? PDFDocumentRaw

export const MAX_PDF_BYTES = 4_200_000
export const MATERIALS = 'Solid wood and plywood with wood veneer'
/** The line under the title on the cover: which catalog this is, in the words sales uses. */
export const COVER_LINES: Record<Edition, string> = {
  resort: 'Resort edition: hotel guest room furniture',
  business: 'Business hotel edition: built-in furniture, made to size and installed on site',
}

/** The file's name: the title and the edition, so the two catalogs of one bed are never mixed up. */
export const catalogFileName = (title: string, edition: Edition): string =>
  `${title.replace(/[^\w .()-]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Hotel catalog'} - ${edition === 'business' ? 'Business hotel' : 'Resort'}.pdf`

/** Tried in order until the file fits: the long side of each picture in pixels, and the JPEG quality. */
export const PICTURE_STEPS: readonly (readonly [number, number])[] = [[1800, 82], [1500, 76], [1200, 70], [1000, 64]]

const ADDRESS = 'B-7, Trade World, Basni Phase-II, Jodhpur, Rajasthan 342005, India'
const CONTACT = '+91 80030 34966   |   info@bestofexports.com   |   bestofexports.com'
const RED = '#BC4B35'
const DARK = '#1F2937'
const GRAY = '#6B7280'

const cm = (inches: number) => Math.round(inches * 2.54)
const both = (...inches: number[]) => `${inches.join(' x ')} in (${inches.map(cm).join(' x ')} cm)`

/** What a piece's page says about it, as [label, value] rows. `sizes` = the sizes its picture was MADE at. */
export function specRows(piece: Piece, finish: string, sizes: Sizes, edition: Edition = 'resort'): [string, string][] {
  const rows: [string, string][] = []
  const z = sizes[piece.key]
  // Owner, 5 Dec 2026: the Business hotel edition sells the bed with the wall-hung bedside.
  const hung = sizes.bedside_wall
  const side = edition === 'business'
    ? `wall-hung, ${both(hung.w, hung.d, hung.h)}, top ${both(hung.top)} above the floor`
    : both(sizes.bedside.w, sizes.bedside.d, sizes.bedside.h)
  if (piece.key === 'bed_king') {
    rows.push(['Mattress', both(z.w, z.l)], ['Bedside tables', `One each side, ${side}`])
  } else if (piece.key === 'bed_twin') {
    rows.push(['Mattresses', `Two, each ${both(z.w, z.l)}`], ['Bedside table', `One between the beds, ${side}`])
  } else {
    const [w, d, h] = outerSize(piece.boxes('wide', sizes))
    rows.push(['Size (W x D x H)', both(w, d, h)])
    if (z.seat !== undefined) rows.push(['Seat height', both(z.seat)])
    if (z.top !== undefined) rows.push(['Top height', both(z.top)])
    if (piece.note) rows.push(['Details', piece.note])
    if (piece.builtIn) rows.push(['Installation', 'Made to size for the room and fixed to the wall on site'])
  }
  rows.push(['Materials', MATERIALS])
  const typed = finish.replace(/\s+/g, ' ').trim()
  if (typed) rows.push(['Finish', typed])
  return rows
}

export type CatalogPdfInput = {
  title: string
  /** Owner, 5 Dec 2026: each edition is its own catalog. */
  edition?: Edition
  /** The brief's plain sentence for sales (IN SHORT), or null. */
  summary?: string | null
  finish: string
  logo: Buffer | null
  /** The cover picture: the first room picture, or the bed. */
  cover: Buffer
  rooms: { label: string; image: Buffer }[]
  /** In catalog order; the key must be one of PIECES. `sizes` = the sizes the picture was made at. */
  pieces: { key: string; image: Buffer; sizes: Sizes }[]
}

/** One picture made small enough for the PDF. Same shape, never enlarged. */
const shrink = (image: Buffer, longSide: number, quality: number) =>
  sharp(image).rotate().resize(longSide, longSide, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality, mozjpeg: true }).toBuffer()

/** The PDF, made as large as fits MAX_PDF_BYTES. Null when even the smallest step does not fit. */
export async function buildCatalogPdf(input: CatalogPdfInput): Promise<Buffer | null> {
  for (const [longSide, quality] of PICTURE_STEPS) {
    const [cover, rooms, pieces] = await Promise.all([
      shrink(input.cover, longSide, quality),
      Promise.all(input.rooms.map(async r => ({ ...r, image: await shrink(r.image, longSide, quality) }))),
      Promise.all(input.pieces.map(async p => ({ ...p, image: await shrink(p.image, longSide, quality) }))),
    ])
    const pdf = await drawCatalog({ ...input, cover, rooms, pieces })
    if (pdf.byteLength <= MAX_PDF_BYTES) return pdf
  }
  return null
}

/** Draws the pages. The pictures go in as given. */
export function drawCatalog(input: CatalogPdfInput): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 0, info: { Title: input.title, Author: 'Best of Exports' } })
    const chunks: Buffer[] = []
    doc.on('data', (c: Buffer) => chunks.push(c))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)

    const W = doc.page.width   // 841.89
    const H = doc.page.height  // 595.28
    const M = 36
    let page = 1

    const footer = () => {
      const y = H - 30
      doc.moveTo(M, y - 8).lineTo(W - M, y - 8).strokeColor(RED).lineWidth(0.6).stroke()
      doc.font('Helvetica').fontSize(8).fillColor(GRAY)
        .text(input.title, M, y, { width: W / 2, lineBreak: false })
        .text(String(page), W / 2, y, { width: W / 2 - M, align: 'right', lineBreak: false })
    }
    const next = () => { doc.addPage({ size: 'A4', layout: 'landscape', margin: 0 }); page++ }
    const heading = (text: string) => doc.font('Helvetica-Bold').fontSize(18).fillColor(DARK).text(text, M, M, { width: W - 2 * M, lineBreak: false })

    // Cover: the picture across the top, the title and the logo below it.
    doc.image(input.cover, M, M, { fit: [W - 2 * M, 410], align: 'center', valign: 'center' })
    doc.font('Helvetica-Bold').fontSize(26).fillColor(DARK).text(input.title, M, 466, { width: W - 2 * M - 200 })
    doc.font('Helvetica').fontSize(12).fillColor(GRAY).text(COVER_LINES[input.edition ?? 'resort'], M, doc.y + 6, { width: W - 2 * M - 200 })
    // The sales sentence, cut to the room left above the contact line (a long title leaves less).
    const summaryY = doc.y + 6
    if (input.summary && summaryY + 12 <= H - 44) doc.font('Helvetica-Oblique').fontSize(10).fillColor(DARK).text(input.summary, M, summaryY, { width: W - 2 * M - 200, height: H - 44 - summaryY, ellipsis: true })
    if (input.logo) doc.image(input.logo, W - M - 180, 470, { fit: [180, 46], align: 'right' })
    doc.moveTo(M, H - 38).lineTo(W - M, H - 38).strokeColor(RED).lineWidth(0.6).stroke()
    doc.font('Helvetica').fontSize(8).fillColor(GRAY).text(CONTACT, M, H - 30, { width: W - 2 * M, align: 'right', lineBreak: false })

    // One page per room picture.
    for (const room of input.rooms) {
      next()
      heading(room.label)
      doc.image(room.image, M, 70, { fit: [W - 2 * M, H - 70 - 48], align: 'center', valign: 'center' })
      footer()
    }

    // One page per piece: the picture on the left, what it is on the right, both starting on the same line.
    const top = 84
    const panelX = M + 564
    for (const { key, image, sizes } of input.pieces) {
      const piece = pieceOf(key)
      if (!piece) continue
      next()
      heading(piece.label)
      doc.image(image, M, top, { fit: [540, 420], align: 'center' }) // no valign: the top is the default
      let y = top
      for (const [label, value] of specRows(piece, input.finish, sizes, input.edition)) {
        doc.font('Helvetica-Bold').fontSize(8).fillColor(GRAY).text(label.toUpperCase(), panelX, y, { width: W - M - panelX, characterSpacing: 0.5 })
        doc.font('Helvetica').fontSize(11.5).fillColor(DARK).text(value, panelX, doc.y + 3, { width: W - M - panelX })
        y = doc.y + 14
      }
      footer()
    }

    // Back page: who makes it.
    next()
    if (input.logo) doc.image(input.logo, M, 200, { fit: [260, 66] })
    doc.font('Helvetica-Bold').fontSize(16).fillColor(DARK).text('Best of Exports', M, 300)
    doc.font('Helvetica').fontSize(11).fillColor(GRAY).text(ADDRESS, M, doc.y + 8).text(CONTACT, M, doc.y + 6)
    footer()

    doc.end()
  })
}
